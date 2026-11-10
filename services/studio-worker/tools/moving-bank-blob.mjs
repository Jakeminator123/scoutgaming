#!/usr/bin/env node
// Dealer Factorys Blob-steg för bankförberedelsen på RunPod (`cli.py speech-bank --endpoint`, dealer_factory/bank_runpod.py).
// Körs av Python med ett JSON-objekt på stdin och svarar med ett JSON-objekt på stdout; inget värde ur nyckeln skrivs ut.
//
//   stage    CPU-poolen (tar) läggs privat under croupier/media/dealers/<dealer>/runtime/moving-bank-input/<uuid>/ och
//            tre kortlivade, presignerade kapabiliteter görs: GET för exakt poolen och PUT för exakt två namn under
//            .../runtime/moving-bank-prep/<uuid>/ (archive.bin, receipt.json; ingen överskrivning, inget slumpat suffix,
//            fast innehållstyp och storlek). Workern får bara de tre adresserna, aldrig BLOB_READ_WRITE_TOKEN.
//   finish   Läser tillbaka det workern lagt upp, kontrollerar sha256 och storlek mot jobbets kvitto (arkivet strömmas
//            till archiveFile medan det hashas, aldrig hela i minnet), kopierar till
//            croupier/media/dealers/<dealer>/runtime/moving-bank/<uuid>/<sha256>.bin|.json (samma form som de handbyggda
//            bankerna 6–8 nov), skriver manifestet efter motorns egen validateMovingBankArtifacts och raderar in- och
//            mellanfilerna. Svaret är bankposten för CROUPIER_MOVING_SPEECH_BANK_RECORDS. Den lokala banken skrivs av
//            Python först efter svaret (bank_runpod.py), så en avbruten finish lämnar aldrig en bank som ser färdig ut.
//            Misslyckas bara den sista raderingen räknas banken ändå som klar (leftovers i svaret).
//   cleanup  Raderar in- och mellanfiler efter ett misslyckat jobb (bara under moving-bank-input/ och moving-bank-prep/).
//   verify   Torrkörning före bindningen: kontrollerar en färdig bank (manifestpost, manifest, kvitto, arkivets bytes och att
//            källorna är dealerns publicerade medier i katalogen inventoryFile) med samma kod som Admins rutt
//            (apps/admin/lib/dealers/talbank-bank.mjs) och svarar med värdet för dealers[].movingSpeech som kvitto. Skriver
//            ingenting; bindningen görs av Admin (POST /admin-app/api/jobs/<id>/talbank, jobbet talbank).
//
// Jobbtypen talbank (kinds/talbank.mjs) kör stage, finish och cleanup i workerns egen process med lagrets token ur blobEnv.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, readFileSync, rmSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Transform } from 'node:stream';
import { parseEnv } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const IDENTITY = /^[a-z][a-z0-9-]{0,39}$/;
const SHA = /^[a-f0-9]{64}$/;
const MAX_ARCHIVE_BYTES = 1024 ** 3;
const MAX_RECEIPT_BYTES = 128 * 1024;
const MULTIPART_FROM = 5 * 1024 * 1024;

const fail = (code) => { throw Object.assign(new Error(code), { code }); };
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function storeIdOf(token) {
  const match = /^vercel_blob_rw_([A-Za-z0-9]+)_[A-Za-z0-9]+$/.exec(token ?? '');
  if (!match) fail('blob_token_invalid');
  return match[1];
}

// env: en miljö i processen (workerns blobEnv, kinds/talbank.mjs) i stället för processens egen; aldrig ur stdin.
export function readToken({ envFile, tokenEnv = 'BLOB_READ_WRITE_TOKEN', expectStore, env: given = null } = {}) {
  const env = envFile ? parseEnv(readFileSync(envFile, 'utf8')) : given ?? process.env;
  const token = env[tokenEnv] ?? '';
  const storeId = storeIdOf(token);
  if (expectStore && `store_${storeId}` !== expectStore && storeId !== expectStore) fail('blob_store_unexpected');
  return { token, storeId };
}

export const paths = Object.freeze({
  runtime: (dealer) => `croupier/media/dealers/${dealer}/runtime/`,
  input: (dealer, id, poolSha) => `croupier/media/dealers/${dealer}/runtime/moving-bank-input/${id}/${poolSha}.tar`,
  staging: (dealer, id) => `croupier/media/dealers/${dealer}/runtime/moving-bank-prep/${id}/`,
  bank: (dealer, id) => `croupier/media/dealers/${dealer}/runtime/moving-bank/${id}/`,
});

function temporaryPath(dealer, pathname) {
  return typeof pathname === 'string' && !pathname.includes('..') && (
    pathname.startsWith(`${paths.runtime(dealer)}moving-bank-input/`) || pathname.startsWith(`${paths.runtime(dealer)}moving-bank-prep/`));
}

function loadBlob() {
  // The studio worker's own dependency (package.json: @vercel/blob 2.8.0); run `npm ci` in services/studio-worker first.
  return createRequire(join(HERE, '..', 'package.json'))('@vercel/blob');
}

async function readChunks(blob, pathname, token, limit, onChunk) {
  const result = await blob.get(pathname, { access: 'private', token, useCache: false, headers: { 'Accept-Encoding': 'identity' } });
  if (!result || result.statusCode !== 200 || !result.stream) fail('blob_read_failed');
  let size = 0;
  for await (const chunk of result.stream) {
    size += chunk.length;
    if (size > limit) fail('blob_read_too_large');
    await onChunk(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
  }
  return size;
}

async function readAll(blob, pathname, token, limit) {
  const chunks = [];
  await readChunks(blob, pathname, token, limit, (chunk) => { chunks.push(chunk); });
  return Buffer.concat(chunks);
}

// Streams a blob into a new file (never overwritten) while hashing; memory stays at one chunk.
async function readToFile(blob, pathname, token, limit, file) {
  const handle = await open(file, 'wx');
  const hash = createHash('sha256');
  let size;
  try {
    size = await readChunks(blob, pathname, token, limit, async (chunk) => {
      hash.update(chunk);
      await handle.write(chunk);
    });
  } catch (error) {
    await handle.close();
    rmSync(file, { force: true });
    throw error;
  }
  await handle.close();
  return { size, sha256: hash.digest('hex') };
}

async function hashFile(file) {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of createReadStream(file)) { size += chunk.length; hash.update(chunk); }
  return { size, sha256: hash.digest('hex') };
}

// The upload body for a large pool: the file streamed through a hash, so what was sent is checked after the put.
function hashingStream(file) {
  const hash = createHash('sha256');
  const seen = { size: 0, sha256: null };
  const through = new Transform({
    transform(chunk, _encoding, done) { seen.size += chunk.length; hash.update(chunk); done(null, chunk); },
    flush(done) { seen.sha256 = hash.digest('hex'); done(); },
  });
  createReadStream(file).on('error', (error) => through.destroy(error)).pipe(through);
  return { body: through, seen };
}

async function bestEffortDelete(blob, pathnames, token) {
  try {
    if (pathnames.length) await blob.del(pathnames, { token });
    return [];
  } catch {
    return pathnames;
  }
}

export async function stage(input, { blob = loadBlob(), now = Date.now, uuid = randomUUID } = {}) {
  const { token, storeId } = readToken(input);
  const { dealerId, poolTar, poolSha256, poolBytes } = input;
  const ttlSeconds = Number(input.ttlSeconds);
  if (!IDENTITY.test(dealerId ?? '') || !SHA.test(poolSha256 ?? '') || !Number.isSafeInteger(poolBytes)
    || !Number.isSafeInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 1800) fail('stage_input_invalid');
  const checked = await hashFile(poolTar);
  if (checked.size !== poolBytes || checked.sha256 !== poolSha256) fail('pool_bytes_changed');
  const id = uuid();
  const inputPath = paths.input(dealerId, id, poolSha256);
  const folder = paths.staging(dealerId, id);
  const multipart = poolBytes > MULTIPART_FROM;
  // Small pools go as one buffer; a large one is streamed (multipart) and its bytes are hashed again on the way out.
  const sent = multipart ? hashingStream(poolTar) : null;
  const body = multipart ? sent.body : readFileSync(poolTar);
  try {
    const put = await blob.put(inputPath, body, { access: 'private', token, addRandomSuffix: false, allowOverwrite: false,
      contentType: 'application/x-tar', multipart });
    if (put.pathname !== inputPath) fail('blob_pathname_changed');
    const sentCheck = sent ? sent.seen : { size: body.length, sha256: sha256(body) };
    if (sentCheck.size !== poolBytes || sentCheck.sha256 !== poolSha256) fail('pool_bytes_changed');
    return await presignStage({ blob, token, storeId, now, ttlSeconds, inputPath, folder, poolSha256, poolBytes });
  } catch (error) {
    // Nothing is handed to the worker yet: a (possibly) uploaded pool goes again (only the temporary input prefix).
    sent?.body.destroy();
    await bestEffortDelete(blob, [inputPath], token);
    throw error;
  }
}

async function presignStage({ blob, token, storeId, now, ttlSeconds, inputPath, folder, poolSha256, poolBytes }) {
  // Queue time and a cold start come before the job's own lifetime; the capabilities end soon after.
  const validUntil = now() + (ttlSeconds + 3600) * 1000;
  const read = await blob.issueSignedToken({ token, pathname: inputPath, operations: ['get'], validUntil });
  const pool = (await blob.presignUrl(read, { operation: 'get', pathname: inputPath, access: 'private' })).presignedUrl;
  const upload = { storeId };
  for (const [kind, name, contentType, maximumSizeInBytes] of [
    ['archive', 'archive.bin', 'application/octet-stream', MAX_ARCHIVE_BYTES],
    ['receipt', 'receipt.json', 'application/json', MAX_RECEIPT_BYTES]]) {
    const pathname = folder + name;
    const signed = await blob.issueSignedToken({ token, pathname, operations: ['put'], validUntil,
      allowedContentTypes: [contentType], maximumSizeInBytes });
    const { presignedUrl } = await blob.presignUrl(signed, { operation: 'put', pathname, access: 'private',
      allowedContentTypes: [contentType], maximumSizeInBytes, allowOverwrite: false, addRandomSuffix: false });
    upload[kind] = { url: presignedUrl, pathname, contentType };
  }
  return { pool: { url: pool, sha256: poolSha256, bytes: poolBytes }, upload, validUntil,
    staged: { input: inputPath, archive: upload.archive.pathname, receipt: upload.receipt.pathname } };
}

/**
 * Kortlivade läsadresser för en färdig banks arkiv och kvitto: bakjobbets bankDownload (services/moving-gpu-worker/bake.py,
 * jobbtypen repliker). En presignerad GET per fil, bara för exakt de två filerna i dealerns egen moving-bank-mapp; endpointen
 * får adresserna, aldrig lagrets token, och kontrollerar bytes mot sha256 och storlek.
 */
export async function presignBankDownload(input, { blob = loadBlob(), now = Date.now } = {}) {
  const { token } = readToken(input);
  const { dealerId, archive, receipt } = input;
  const ttlSeconds = Number(input.ttlSeconds);
  const folder = IDENTITY.test(dealerId ?? '') ? `${paths.runtime(dealerId)}moving-bank/` : null;
  const file = (record, limit) => typeof record?.pathname === 'string' && record.pathname.startsWith(folder) && !record.pathname.includes('..')
    && SHA.test(record.sha256 ?? '') && Number.isSafeInteger(record.size) && record.size >= 1 && record.size <= limit;
  if (!folder || !file(archive, MAX_ARCHIVE_BYTES) || !file(receipt, MAX_RECEIPT_BYTES)
    || !Number.isSafeInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 1800) fail('bank_download_input_invalid');
  // Queue time and a cold start come before the job's own lifetime, as for the pool (presignStage).
  const validUntil = now() + (ttlSeconds + 3600) * 1000;
  const item = async record => {
    const read = await blob.issueSignedToken({ token, pathname: record.pathname, operations: ['get'], validUntil });
    const { presignedUrl } = await blob.presignUrl(read, { operation: 'get', pathname: record.pathname, access: 'private' });
    return { url: presignedUrl, sha256: record.sha256, bytes: record.size };
  };
  return { schemaVersion: 1, archive: await item(archive), receipt: await item(receipt) };
}

async function engineValidators() {
  const url = (rel) => pathToFileURL(join(ROOT, rel)).href;
  const { validateMovingBankArtifacts } = await import(url('services/game/speech/moving/moving-speech-bank-artifacts.mjs'));
  const { validateMovingSpeechSourceSet } = await import(url('services/game/speech/moving/moving-speech-bank.mjs'));
  return { validateMovingBankArtifacts, validateMovingSpeechSourceSet };
}

export async function finish(input, { blob = loadBlob(), uuid = randomUUID, validators = null } = {}) {
  const { token } = readToken(input);
  const { dealerId, staged, archiveSha256, archiveBytes, receiptSha256, receiptBytes, sourceSet, archiveFile } = input;
  if (typeof archiveFile !== 'string' || !archiveFile
    || !IDENTITY.test(dealerId ?? '') || !SHA.test(archiveSha256 ?? '') || !SHA.test(receiptSha256 ?? '')
    || !Number.isSafeInteger(archiveBytes) || archiveBytes < 1 || archiveBytes > MAX_ARCHIVE_BYTES
    || !Number.isSafeInteger(receiptBytes) || receiptBytes < 1 || receiptBytes > MAX_RECEIPT_BYTES
    || !temporaryPath(dealerId, staged?.archive) || !temporaryPath(dealerId, staged?.receipt)
    || !temporaryPath(dealerId, staged?.input)) fail('finish_input_invalid');
  const { validateMovingBankArtifacts, validateMovingSpeechSourceSet } = validators ?? await engineValidators();
  const checkedSources = validateMovingSpeechSourceSet(sourceSet);
  // Read back exactly what the worker stored; nothing is trusted from the job's word alone.
  const receiptData = await readAll(blob, staged.receipt, token, MAX_RECEIPT_BYTES);
  if (receiptData.length !== receiptBytes || sha256(receiptData) !== receiptSha256) fail('uploaded_receipt_changed');
  const receipt = JSON.parse(receiptData.toString('utf8'));
  if (receipt.status !== 'prepared' || receipt.dealerId !== dealerId || receipt.avatarSha256 !== archiveSha256
    || receipt.sourceSetSha256 !== checkedSources.sourceSetSha256 || checkedSources.dealerId !== dealerId) fail('uploaded_receipt_invalid');
  const folder = paths.bank(dealerId, uuid());
  const archiveRecord = { provider: 'vercel-blob', pathname: `${folder}${archiveSha256}.bin`, contentType: 'application/octet-stream', size: archiveBytes, sha256: archiveSha256 };
  const receiptRecord = { provider: 'vercel-blob', pathname: `${folder}${receiptSha256}.json`, contentType: 'application/json', size: receiptBytes, sha256: receiptSha256 };
  const manifest = validateMovingBankArtifacts({ schemaVersion: 1, sourceSet, archive: archiveRecord, receipt: receiptRecord });
  const archive = await readToFile(blob, staged.archive, token, MAX_ARCHIVE_BYTES, archiveFile);
  if (archive.size !== archiveBytes || archive.sha256 !== archiveSha256) {
    rmSync(archiveFile, { force: true });
    fail('uploaded_archive_changed');
  }
  const manifestBytes = Buffer.from(JSON.stringify(manifest));
  const manifestSha = sha256(manifestBytes);
  const manifestRecord = { provider: 'vercel-blob', pathname: `${folder}${manifestSha}.json`, contentType: 'application/json', size: manifestBytes.length, sha256: manifestSha };
  const copiedPaths = [];
  try {
    for (const [from, record] of [[staged.archive, archiveRecord], [staged.receipt, receiptRecord]]) {
      const copied = await blob.copy(from, record.pathname, { access: 'private', token, addRandomSuffix: false,
        allowOverwrite: false, contentType: record.contentType });
      copiedPaths.push(record.pathname);
      if (copied.pathname !== record.pathname) fail('blob_pathname_changed');
      const head = await blob.head(record.pathname, { token });
      if (head.size !== record.size) fail('copied_size_changed');
    }
  } catch (error) {
    // No manifest names these copies yet, so they go with the failed attempt; the archive file too.
    await bestEffortDelete(blob, copiedPaths, token);
    rmSync(archiveFile, { force: true });
    throw error;
  }
  const written = await blob.put(manifestRecord.pathname, manifestBytes, { access: 'private', token, addRandomSuffix: false,
    allowOverwrite: false, contentType: 'application/json' });
  if (written.pathname !== manifestRecord.pathname) fail('blob_pathname_changed');
  // The bank is complete once the manifest is stored: a failed delete of the temporary files is only reported.
  const leftovers = await bestEffortDelete(blob, [staged.archive, staged.receipt, staged.input], token);
  return { record: manifestRecord, bankHash: archiveSha256, receiptSha256, manifestSha256: manifestSha, folder,
    frames: receipt.poolFrames, bytes: archiveBytes, workerAvatar: receipt.workerAvatar, leftovers };
}

export async function cleanup(input, { blob = loadBlob() } = {}) {
  const { token } = readToken(input);
  if (!IDENTITY.test(input.dealerId ?? '')) fail('cleanup_input_invalid');
  const pathnames = (input.pathnames ?? []).filter((pathname) => temporaryPath(input.dealerId, pathname));
  if (pathnames.length) await blob.del(pathnames, { token });
  return { deleted: pathnames.length };
}

export async function verify(input, { blob = loadBlob() } = {}) {
  const { token } = readToken(input);
  if (!IDENTITY.test(input.dealerId ?? '') || typeof input.inventoryFile !== 'string') fail('verify_input_invalid');
  const url = rel => pathToFileURL(join(ROOT, rel)).href;
  const { verifyTalbankBank, createTalbankBlobReaders } = await import(url('apps/admin/lib/dealers/talbank-bank.mjs'));
  const { movingSpeechRegistration } = await import(url('packages/studio-registry/server/moving-speech-registration.mjs'));
  const inventory = JSON.parse(readFileSync(input.inventoryFile, 'utf8'));
  const checked = await verifyTalbankBank({ dealerId: input.dealerId, result: input, inventory,
    ...createTalbankBlobReaders({ token, client: blob }) });
  const movingSpeech = movingSpeechRegistration({ record: checked.record, bankHash: checked.bankHash, sourceSetSha256: checked.sourceSetSha256,
    enabled: input.enabled !== false, jobId: null, builtAtMs: Number.isSafeInteger(input.builtAtMs) ? input.builtAtMs : Date.now() }, { dealerId: input.dealerId });
  return { dryRun: true, dealerId: input.dealerId, clips: checked.clips, frames: checked.frames, movingSpeech };
}

const COMMANDS = { stage, finish, cleanup, verify };

async function main() {
  const command = COMMANDS[process.argv[2]];
  if (!command) {
    process.stdout.write(JSON.stringify({ ok: false, code: 'unknown_command' }) + '\n');
    return 2;
  }
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    const result = await command(input);
    process.stdout.write(JSON.stringify({ ok: true, ...result }) + '\n');
    return 0;
  } catch (error) {
    // A code or a class name only: SDK messages can echo request details.
    process.stdout.write(JSON.stringify({ ok: false, code: error?.code ?? error?.name ?? 'failed' }) + '\n');
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
