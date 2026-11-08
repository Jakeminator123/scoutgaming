#!/usr/bin/env node
// Dealer Factorys Blob-steg för bankförberedelsen på RunPod (`cli.py speech-bank --endpoint`, dealer_factory/bank_runpod.py).
// Körs av Python med ett JSON-objekt på stdin och svarar med ett JSON-objekt på stdout; inget värde ur nyckeln skrivs ut.
//
//   stage    CPU-poolen (tar) läggs privat under croupier/media/dealers/<dealer>/runtime/moving-bank-input/<uuid>/ och
//            tre kortlivade, presignerade kapabiliteter görs: GET för exakt poolen och PUT för exakt två namn under
//            .../runtime/moving-bank-prep/<uuid>/ (archive.bin, receipt.json; ingen överskrivning, inget slumpat suffix,
//            fast innehållstyp och storlek). Workern får bara de tre adresserna, aldrig BLOB_READ_WRITE_TOKEN.
//   finish   Läser tillbaka det workern lagt upp, kontrollerar sha256 och storlek mot jobbets kvitto, sparar banken lokalt,
//            kopierar till croupier/media/dealers/<dealer>/runtime/moving-bank/<uuid>/<sha256>.bin|.json (samma form som
//            de handbyggda bankerna 6–8 nov), skriver manifestet efter motorns egen validateMovingBankArtifacts och raderar
//            in- och mellanfilerna. Svaret är bankposten för CROUPIER_MOVING_SPEECH_BANK_RECORDS.
//   cleanup  Raderar in- och mellanfiler efter ett misslyckat jobb (bara under moving-bank-input/ och moving-bank-prep/).
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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

export function readToken({ envFile, tokenEnv = 'BLOB_READ_WRITE_TOKEN', expectStore } = {}) {
  const env = envFile ? parseEnv(readFileSync(envFile, 'utf8')) : process.env;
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

async function readAll(blob, pathname, token, limit) {
  const result = await blob.get(pathname, { access: 'private', token, useCache: false, headers: { 'Accept-Encoding': 'identity' } });
  if (!result || result.statusCode !== 200 || !result.stream) fail('blob_read_failed');
  const chunks = [];
  let size = 0;
  for await (const chunk of result.stream) {
    size += chunk.length;
    if (size > limit) fail('blob_read_too_large');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function stage(input, { blob = loadBlob(), now = Date.now, uuid = randomUUID } = {}) {
  const { token, storeId } = readToken(input);
  const { dealerId, poolTar, poolSha256, poolBytes } = input;
  const ttlSeconds = Number(input.ttlSeconds);
  if (!IDENTITY.test(dealerId ?? '') || !SHA.test(poolSha256 ?? '') || !Number.isSafeInteger(poolBytes)
    || !Number.isSafeInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 1800) fail('stage_input_invalid');
  const bytes = readFileSync(poolTar);
  if (bytes.length !== poolBytes || sha256(bytes) !== poolSha256) fail('pool_bytes_changed');
  const id = uuid();
  const inputPath = paths.input(dealerId, id, poolSha256);
  const folder = paths.staging(dealerId, id);
  const put = await blob.put(inputPath, bytes, { access: 'private', token, addRandomSuffix: false, allowOverwrite: false,
    contentType: 'application/x-tar', multipart: bytes.length > MULTIPART_FROM });
  if (put.pathname !== inputPath) fail('blob_pathname_changed');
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

async function engineValidators() {
  const url = (rel) => pathToFileURL(join(ROOT, rel)).href;
  const { validateMovingBankArtifacts } = await import(url('services/game/speech/moving/moving-speech-bank-artifacts.mjs'));
  const { validateMovingSpeechSourceSet } = await import(url('services/game/speech/moving/moving-speech-bank.mjs'));
  return { validateMovingBankArtifacts, validateMovingSpeechSourceSet };
}

export async function finish(input, { blob = loadBlob(), uuid = randomUUID, validators = null } = {}) {
  const { token } = readToken(input);
  const { dealerId, staged, archiveSha256, archiveBytes, receiptSha256, receiptBytes, sourceSet, localDir } = input;
  if (!IDENTITY.test(dealerId ?? '') || !SHA.test(archiveSha256 ?? '') || !SHA.test(receiptSha256 ?? '')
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
  const archive = await readAll(blob, staged.archive, token, MAX_ARCHIVE_BYTES);
  if (archive.length !== archiveBytes || sha256(archive) !== archiveSha256) fail('uploaded_archive_changed');
  if (localDir) {
    mkdirSync(localDir, { recursive: false });
    writeFileSync(join(localDir, `${receipt.workerAvatar}.tar`), archive, { flag: 'wx' });
    writeFileSync(join(localDir, 'bank-receipt.json'), receiptData, { flag: 'wx' });
  }
  const folder = paths.bank(dealerId, uuid());
  const archiveRecord = { provider: 'vercel-blob', pathname: `${folder}${archiveSha256}.bin`, contentType: 'application/octet-stream', size: archiveBytes, sha256: archiveSha256 };
  const receiptRecord = { provider: 'vercel-blob', pathname: `${folder}${receiptSha256}.json`, contentType: 'application/json', size: receiptBytes, sha256: receiptSha256 };
  const manifest = validateMovingBankArtifacts({ schemaVersion: 1, sourceSet, archive: archiveRecord, receipt: receiptRecord });
  for (const [from, record] of [[staged.archive, archiveRecord], [staged.receipt, receiptRecord]]) {
    const copied = await blob.copy(from, record.pathname, { access: 'private', token, addRandomSuffix: false,
      allowOverwrite: false, contentType: record.contentType });
    if (copied.pathname !== record.pathname) fail('blob_pathname_changed');
    const head = await blob.head(record.pathname, { token });
    if (head.size !== record.size) fail('copied_size_changed');
  }
  const manifestBytes = Buffer.from(JSON.stringify(manifest));
  const manifestSha = sha256(manifestBytes);
  const manifestRecord = { provider: 'vercel-blob', pathname: `${folder}${manifestSha}.json`, contentType: 'application/json', size: manifestBytes.length, sha256: manifestSha };
  const written = await blob.put(manifestRecord.pathname, manifestBytes, { access: 'private', token, addRandomSuffix: false,
    allowOverwrite: false, contentType: 'application/json' });
  if (written.pathname !== manifestRecord.pathname) fail('blob_pathname_changed');
  await blob.del([staged.archive, staged.receipt, staged.input], { token });
  return { record: manifestRecord, bankHash: archiveSha256, receiptSha256, manifestSha256: manifestSha, folder,
    frames: receipt.poolFrames, bytes: archiveBytes };
}

export async function cleanup(input, { blob = loadBlob() } = {}) {
  const { token } = readToken(input);
  const pathnames = (input.pathnames ?? []).filter((pathname) => temporaryPath(input.dealerId, pathname));
  if (pathnames.length) await blob.del(pathnames, { token });
  return { deleted: pathnames.length };
}

const COMMANDS = { stage, finish, cleanup };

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
