// Jobbtypen talbank: dealerns förberedelse för rörligt tal (läppsynk) ur vilan, skoövergångarna och givklippen, byggd utan GPU hos oss.
// Admin köar jobbet (POST /admin-app/api/jobs/talbank/<dealer>, apps/admin/lib/talbank-route.mjs) med klippen den valt ur
// dealerns publicerade medier. Stegen, i workerns egen process:
//
//   underlag  Admin svarar med klippens privata sökvägar, sha256 och storlek (GET /admin-app/api/jobs/<id>/talbank, Bearer
//             STUDIO_WORKER_ADMIN_TOKEN); de ska vara exakt jobbets klipp. Samma svar bär dealerns GPU-plats som den är nu
//             (endpointId, ur dealerns rad eller driftprofil): banken byggs bara där. Utan plats nekar Admin, och jobbet faller
//             med talbank_ingen_plats innan något betalt görs; inget förval och ingen annan dealers plats används
//   klipp     varje klipp hämtas ur privat Blob och kontrolleras (sha256, storlek, 1080×1920, 24 bilder/s, högst 600 rutor);
//             källmängden görs med motorns createMovingSpeechSourceSet
//   pool      CPU-poolen med repots tools/build-moving-speech-bank.py (python3 och ffmpeg i imagen) och en tar med exakt
//             bank-receipt.json och <dealer>/{pool.mp4,takes.json,sources.json}, som Dealer Factorys bank_runpod.pack_pool
//   prep      poolen läggs privat i Blob med kortlivade kapabiliteter (tools/moving-bank-blob.mjs stage), endpointen kör
//             op "prep" (services/moving-gpu-worker/prep.py; RunPod, betalt, nyckeln STUDIO_WORKER_RUNPOD_API_KEY), svaret
//             kontrolleras mot jobbet. PLAN före /run och BETALT efter (RunPod-sekunder × pris, en uppskattning)
//   bank      finish läser tillbaka arkiv och kvitto, kopierar dem till croupier/media/dealers/<dealer>/runtime/moving-bank/<uuid>/
//             och skriver manifestet efter motorns validateMovingBankArtifacts
//   admin     banken lämnas till Admin (POST /admin-app/api/jobs/<id>/talbank), som kontrollerar den och sparar dealers[].movingSpeech
//
// Ett försök (kontraktet): ett misslyckat eller avbrutet jobb raderar mellanfilerna i Blob och lämnar dealern oförändrad. När
// manifestet finns raderas inget mer; en bank som Admin inte tog emot står i journalen (sökvägen) och binds aldrig av sig själv.
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, readFileSync } from 'node:fs';
import { mkdir, open, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { createMovingSpeechSourceSet, validateMovingSpeechSourceSet } from '../../game/speech/moving/moving-speech-bank.mjs';
import { validateMovingBankArtifacts } from '../../game/speech/moving/moving-speech-bank-artifacts.mjs';
import { STUDIO_TALBANK_ENDPOINT } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import * as bankBlob from '../tools/moving-bank-blob.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
/** Repots filer som steget läser med sökväg (Dockerfilen kopierar dem; test/image.test.mjs jämför). */
export const TALBANK_REPO_FILES = Object.freeze(['tools/build-moving-speech-bank.py', 'services/moving-gpu-worker/release.json']);
/** Ungefärligt pris per GPU-sekund på endpointen (USD), för PLAN och BETALT; RunPods faktura är facit. */
export const TALBANK_RUNPOD_USD_PER_SECOND = 0.0004;
/** Bankjobbets egen livslängd på endpointen (op "prep" ttlSeconds); RunPod-policyn får ttl + 120 s körtid. 1500 s sedan
 * banken också bär skoövergångarna, hålkortet och vändningen (Veras 1917 rutor tog omkring 840 s); endpointens prep.py och
 * moving-bank-blob.mjs stage tillåter högst 1800. */
export const TALBANK_TTL_SECONDS = 1500;
export const RUNPOD_API = 'https://api.runpod.ai/v2';
const FRAME_BYTES = 1080 * 1920 * 3 / 2;
const ADMIN_CALL_MS = 150_000, ADMIN_RETRIES = 5, POLL_MS = 5_000;
const ATTESTATION_KEYS = ['schemaVersion', 'releaseSha256', 'dealerId', 'workerAvatar', 'sourceSetSha256', 'poolReceiptSha256', 'requestId',
  'jobId', 'avatarSha256', 'bankReceiptSha256', 'archiveBytes', 'receiptBytes', 'poolFrames'].sort();
const SOURCE_KEYS = ['videoId', 'pathname', 'sha256', 'size', 'contentType'];

export const failure = (code, detail) => Object.assign(new Error(code), { code, detail: String(detail ?? '').slice(0, 300) });
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const talbankAdminUrl = (origin, jobId) => `${origin}/admin-app/api/jobs/${jobId}/talbank`;

/** Releasen som endpointens image är byggd av (repots release.json); bindningen ska vara exakt den. */
export function talbankRelease(root = ROOT) {
  const value = JSON.parse(readFileSync(join(root, 'services/moving-gpu-worker/release.json'), 'utf8')).releaseSha256;
  if (!/^[a-f0-9]{64}$/.test(value ?? '')) throw failure('talbank_release_saknas', 'services/moving-gpu-worker/release.json saknar releaseSha256');
  return value;
}

/** Ungefärlig GPU-tid för en pool (Maud: 120 rutor ≈ 1 minut på en RTX 3060), inom bankjobbets livslängd. */
export const talbankEstimateSeconds = poolFrames => Math.min(TALBANK_TTL_SECONDS + 120, Math.ceil(60 + poolFrames * 0.5));
export const talbankUsd = seconds => Math.round(seconds * TALBANK_RUNPOD_USD_PER_SECOND * 1000) / 1000;

// --- Klippen -----------------------------------------------------------------------------------------------------------------

/** Bildformatet ur ffprobe: bredd, höjd, bilder/s och antal rutor (paketräkning, ingen avkodning). */
export function ffprobeVideo(file, { ffprobe = 'ffprobe', run = execFile } = {}) {
  return new Promise((resolveProbe, reject) => {
    run(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=width,height,r_frame_rate,nb_frames,nb_read_packets',
      '-of', 'json', file], { timeout: 60_000, maxBuffer: 1024 * 1024 }, (error, stdout) => {
      if (error) { reject(failure('talbank_klipp_oläsbart', 'ffprobe kunde inte läsa klippet')); return; }
      try {
        const stream = JSON.parse(stdout).streams?.[0] ?? {};
        const [num, den] = String(stream.r_frame_rate ?? '0/1').split('/').map(Number);
        resolveProbe({ width: stream.width, height: stream.height, fps: den ? num / den : 0, frameCount: Number(stream.nb_read_packets ?? stream.nb_frames) });
      } catch { reject(failure('talbank_klipp_oläsbart', 'ffprobe svarade inte med JSON')); }
    });
  });
}

async function download(blob, token, source, file, signal) {
  const found = await blob.get(source.pathname, { access: 'private', token, useCache: false, headers: { 'Accept-Encoding': 'identity' }, abortSignal: signal });
  if (!found || found.statusCode !== 200 || !found.stream) throw failure('talbank_klipp_saknas', `klippet ${source.videoId} finns inte i lagret`);
  const hash = createHash('sha256'); let size = 0;
  const handle = await open(file, 'wx');
  try {
    for await (const chunk of found.stream) {
      signal.throwIfAborted();
      size += chunk.byteLength;
      if (size > source.size) throw failure('talbank_klipp_andrat', `klippet ${source.videoId} är större än i Admin`);
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      hash.update(bytes); await handle.write(bytes);
    }
  } finally { await handle.close(); }
  if (size !== source.size || hash.digest('hex') !== source.sha256) throw failure('talbank_klipp_andrat', `klippet ${source.videoId} har andra bytes än i Admin`);
}

// --- Poolen ------------------------------------------------------------------------------------------------------------------

/** CPU-poolen med repots byggare: python3 tools/build-moving-speech-bank.py --sources <dir> --output <dir> (bara stdlib och ffmpeg). */
export function buildPool({ sourcesDir, poolDir, signal, python = process.platform === 'win32' ? 'python' : 'python3', ffmpeg = 'ffmpeg', root = ROOT, run = execFile }) {
  const env = Object.fromEntries(['PATH', 'HOME', 'LANG', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP'].filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  return new Promise((resolvePool, reject) => {
    run(python, [join(root, 'tools/build-moving-speech-bank.py'), '--sources', sourcesDir, '--output', poolDir, '--ffmpeg', ffmpeg],
      { env, signal, timeout: 40 * 60_000, maxBuffer: 4 * 1024 * 1024, killSignal: 'SIGKILL' }, (error, stdout, stderr) => {
        if (error) { reject(failure('talbank_pool_misslyckades', String(stderr || error.code || '').trim().split('\n').pop())); return; }
        try { resolvePool(JSON.parse(String(stdout).trim().split('\n').pop())); } catch { reject(failure('talbank_pool_misslyckades', 'byggaren svarade inte med kvittot')); }
      });
  });
}

const octal = (value, width) => value.toString(8).padStart(width - 1, '0') + '\0';
function tarHeader(name, size) {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  header.write(octal(0o644, 8), 100); header.write(octal(0, 8), 108); header.write(octal(0, 8), 116);
  header.write(octal(size, 12), 124); header.write(octal(0, 12), 136);
  header.fill(' ', 148, 156); header.write('0', 156);
  header.write('ustar\0', 257); header.write('00', 263);
  let sum = 0; for (const byte of header) sum += byte;
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return header;
}
/** Deterministisk tar (ustar, mtime 0, uid 0, inga kataloger) med exakt de fyra filer som endpointen tar emot. */
export async function packPool(poolDir, tarFile) {
  const receipt = JSON.parse(await readFile(join(poolDir, 'bank-receipt.json'), 'utf8'));
  if (receipt.status !== 'pool-only' || !/^[a-z][a-z0-9-]{0,39}$/.test(receipt.workerAvatar ?? '')) throw failure('talbank_pool_misslyckades', 'poolens kvitto ska ha status pool-only');
  const names = ['bank-receipt.json', ...['pool.mp4', 'takes.json', 'sources.json'].map(name => `${receipt.workerAvatar}/${name}`)];
  for (const name of names.slice(1)) {
    const hash = createHash('sha256');
    await pipeline(createReadStream(join(poolDir, name)), hash);
    if (hash.digest('hex') !== receipt.files?.[name.split('/')[1]]) throw failure('talbank_pool_misslyckades', `poolens ${name} stämmer inte med kvittot`);
  }
  const out = createWriteStream(tarFile, { flags: 'wx' });
  const write = bytes => new Promise((ok, bad) => out.write(bytes, error => (error ? bad(error) : ok())));
  for (const name of names) {
    const file = join(poolDir, name), length = (await stat(file)).size;
    await write(tarHeader(name, length));
    for await (const chunk of createReadStream(file)) await write(chunk);
    if (length % 512) await write(Buffer.alloc(512 - (length % 512)));
  }
  await write(Buffer.alloc(1024));
  await new Promise((ok, bad) => out.end(error => (error ? bad(error) : ok())));
  const hash = createHash('sha256'); let bytes = 0;
  for await (const chunk of createReadStream(tarFile)) { bytes += chunk.length; hash.update(chunk); }
  return { poolSha256: hash.digest('hex'), poolBytes: bytes, receipt, receiptSha256: sha256(await readFile(join(poolDir, 'bank-receipt.json'))) };
}

// --- Endpointens svar --------------------------------------------------------------------------------------------------------

/** Workerns svar mot jobbet (samma kontroll som Dealer Factorys bank_runpod.verify_prep_result). Svarar {att, receiptBytes}. */
export function verifyPrepResult(output, binding, staged, jobId) {
  if (output?.status !== 'complete') throw failure('talbank_prep_misslyckades', `endpointen svarade ${output?.code ?? output?.status ?? 'inget färdigt svar'}`);
  const att = output.attestation;
  if (!att || typeof att !== 'object' || JSON.stringify(Object.keys(att).sort()) !== JSON.stringify(ATTESTATION_KEYS) || att.jobId !== jobId
    || Object.entries(binding).some(([key, value]) => att[key] !== value)) throw failure('talbank_prep_ogiltigt', 'prep_attestation_mismatch');
  const part = output.receipt ?? {};
  const receiptBytes = typeof part.base64 === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(part.base64) ? Buffer.from(part.base64, 'base64') : null;
  if (!receiptBytes || sha256(receiptBytes) !== att.bankReceiptSha256 || sha256(receiptBytes) !== part.sha256
    || receiptBytes.length !== att.receiptBytes || receiptBytes.length !== part.bytes) throw failure('talbank_prep_ogiltigt', 'prep_receipt_changed');
  let receipt;
  try { receipt = JSON.parse(receiptBytes.toString('utf8')); } catch { throw failure('talbank_prep_ogiltigt', 'prep_receipt_invalid'); }
  if (receipt.status !== 'prepared' || receipt.avatarSha256 !== att.avatarSha256 || receipt.inputReceiptSha256 !== binding.poolReceiptSha256
    || receipt.visualApproval !== false || ['dealerId', 'workerAvatar', 'sourceSetSha256'].some(key => receipt[key] !== binding[key])) throw failure('talbank_prep_ogiltigt', 'prep_receipt_invalid');
  const uploads = output.uploads ?? {};
  if (uploads.archive?.pathname !== staged.archive || uploads.receipt?.pathname !== staged.receipt
    || uploads.archive?.bytes !== att.archiveBytes || uploads.receipt?.bytes !== att.receiptBytes) throw failure('talbank_prep_ogiltigt', 'prep_uploads_mismatch');
  return { att, receiptBytes };
}

// --- Jobbtypen ---------------------------------------------------------------------------------------------------------------

/**
 * blobEnv är lagrets token (config.blobEnv), client workerns @vercel/blob-laddare. Proven byter ut nätet (fetchImpl),
 * lagret (client), verktygen (probe, pool) och väntan (sleep).
 */
export function createTalbankKind({ blobEnv = null, client = null, fetchImpl = fetch, probe = ffprobeVideo, pool = buildPool, pack = packPool,
  helper = bankBlob, validators = { validateMovingBankArtifacts, validateMovingSpeechSourceSet }, release = talbankRelease,
  workRoot = existsSync('/var/data/snabblage') ? '/var/data/snabblage/talbank' : null, sleep = wait, pollMs = POLL_MS, retryMs = 15_000,
  freeBytes = async dir => { const info = await statfs(dir); return info.bavail * info.bsize; } } = {}) {
  return async function runTalbank({ job, journal, signal, workDir, env = {} }) {
    const p = job.payload, origin = env.CROUPIER_PUBLIC_ORIGIN, adminToken = env.STUDIO_WORKER_ADMIN_TOKEN;
    const runpodKey = env.STUDIO_WORKER_RUNPOD_API_KEY;
    const missing = [!blobEnv?.BLOB_READ_WRITE_TOKEN || !client ? 'lagret (BLOB_READ_WRITE_TOKEN)' : null, !origin || !adminToken ? 'Admin (STUDIO_WORKER_ADMIN_TOKEN och CROUPIER_PUBLIC_ORIGIN)' : null,
      !runpodKey ? 'RunPod-nyckeln (STUDIO_WORKER_RUNPOD_API_KEY)' : null].filter(Boolean);
    if (missing.length) throw failure('talbank_nyckel_saknas', `saknas i jobbtjänsten: ${missing.join(', ')}`);
    // Dealerns GPU-plats, ur Admins svar när jobbet körs (underlaget nedan); aldrig ett förval.
    let endpointId = null;
    const token = blobEnv.BLOB_READ_WRITE_TOKEN, blob = await client(), blobInput = { env: blobEnv };
    const admin = talbankAdminUrl(origin, job.id), releaseSha256 = release();
    const root = workRoot ? join(workRoot, job.id) : join(workDir, 'talbank');
    let staged = null, finished = false;
    try {
      await mkdir(root, { recursive: true });
      // 1. Underlaget: Admin svarar med exakt jobbets klipp och dealerns GPU-plats som den är nu.
      const underlag = await journal.step('underlag', 'Klippen och GPU-platsen från Admin', async () => {
        const body = await callAdmin({ method: 'GET' });
        const sources = Array.isArray(body?.sources) ? body.sources : [];
        if (!STUDIO_TALBANK_ENDPOINT.test(body?.endpointId ?? '')) throw failure('talbank_underlag_ogiltigt', 'Admin svarade utan dealerns GPU-plats');
        if (body?.dealerId !== p.dealerId || JSON.stringify(sources.map(row => row?.videoId).sort()) !== JSON.stringify([...p.clips].sort())
          || body.rest?.videoId !== p.rest.videoId || body.rest?.frame !== p.rest.frame
          || sources.some(row => !row || Object.keys(row).sort().join() !== [...SOURCE_KEYS].sort().join() || row.contentType !== 'video/mp4'
            || !/^[a-f0-9]{64}$/.test(row.sha256 ?? '') || !Number.isSafeInteger(row.size) || !row.pathname?.startsWith(`croupier/media/dealers/${p.dealerId}/`))) {
          throw failure('talbank_underlag_ogiltigt', 'Admins klipp stämmer inte med jobbet');
        }
        endpointId = body.endpointId;
        await journal.note(p.endpointId && p.endpointId !== endpointId
          ? `Dealerns GPU-plats är ${endpointId} (vid köningen ${p.endpointId}); banken byggs på platsen som gäller nu.`
          : `Dealerns GPU-plats: ${endpointId}.`);
        return sources;
      });
      // 2. Klippen: hämtade, kontrollerade och mätta; källmängden som motorn räknar den.
      const sourcesDir = join(root, 'sources');
      const sourceSet = await journal.step('klipp', `Hämta ${underlag.length} klipp`, async () => {
        await mkdir(join(sourcesDir, 'sources'), { recursive: true });
        const clips = [];
        for (const source of underlag) {
          signal.throwIfAborted();
          const file = join(sourcesDir, 'sources', `${source.videoId}.mp4`);
          await download(blob, token, source, file, signal);
          const shape = await probe(file);
          if (shape.width !== 1080 || shape.height !== 1920 || Math.abs(shape.fps - 24) > 1e-6 || !Number.isSafeInteger(shape.frameCount) || shape.frameCount < 1 || shape.frameCount > 600) {
            throw failure('talbank_klipp_format', `klippet ${source.videoId} är ${shape.width}×${shape.height}, ${Math.round(shape.fps * 100) / 100} bilder/s och ${shape.frameCount} rutor (krävs 1080×1920, 24 bilder/s, högst 600 rutor)`);
          }
          clips.push({ videoId: source.videoId, sha256: source.sha256, bytes: source.size, fps: 24, frameCount: shape.frameCount, width: 1080, height: 1920 });
        }
        let set;
        try { set = createMovingSpeechSourceSet({ dealerId: p.dealerId, clips, rest: p.rest }); }
        catch (error) { throw failure('talbank_klipp_format', error.message); }
        await writeFile(join(sourcesDir, 'sources.json'), JSON.stringify(set));
        return set;
      });
      // 3. CPU-poolen och tar-filen; den råa poolen kräver plats för varje unik ruta (1080×1920 yuv420p).
      const packed = await journal.step('pool', 'Bygg poolen', async () => {
        const frames = sourceSet.clips.reduce((sum, clip) => sum + clip.frameCount, 0);
        const need = frames * FRAME_BYTES * 1.5;
        const free = await freeBytes(root).catch(() => Infinity);
        if (free < need) throw failure('talbank_disk_full', `poolen behöver upp till ${Math.ceil(need / 1e9)} GB, ${Math.floor(free / 1e9)} GB ledigt`);
        const poolDir = join(root, 'pool');
        await pool({ sourcesDir, poolDir, signal });
        await rm(join(sourcesDir, 'sources'), { recursive: true, force: true });
        return pack(poolDir, join(root, 'pool.tar'));
      });
      if (packed.receipt.sourceSetSha256 !== sourceSet.sourceSetSha256 || packed.receipt.dealerId !== p.dealerId) throw failure('talbank_pool_misslyckades', 'poolen gäller andra klipp');
      // 4. Endpointen: poolen in, arkiv och kvitto ut. Betalt från /run.
      const binding = { schemaVersion: 1, releaseSha256, dealerId: p.dealerId, workerAvatar: packed.receipt.workerAvatar, sourceSetSha256: sourceSet.sourceSetSha256,
        poolReceiptSha256: packed.receiptSha256, requestId: `${p.dealerId.slice(0, 30)}-talbank-${randomBytes(4).toString('hex')}` };
      const stage = await journal.step('lager', 'Poolen till lagret', () => helper.stage({ ...blobInput, dealerId: p.dealerId, poolTar: join(root, 'pool.tar'),
        poolSha256: packed.poolSha256, poolBytes: packed.poolBytes, ttlSeconds: TALBANK_TTL_SECONDS }, { blob }));
      staged = stage.staged;
      const estimate = talbankEstimateSeconds(packed.receipt.poolFrames ?? 0);
      const { output, runpodJob, executionMs } = await journal.step('prep', 'Förbered banken', async () => {
        await journal.plan({ step: 'prep', model: 'runpod-prep', credits: talbankUsd(estimate),
          note: `USD, uppskattning: ${packed.receipt.poolFrames} rutor, omkring ${estimate} s GPU på endpointen ${endpointId}; högst ${TALBANK_TTL_SECONDS + 120} s` });
        const job = { schemaVersion: 1, op: 'prep', ttlSeconds: TALBANK_TTL_SECONDS, binding, pool: stage.pool, upload: stage.upload };
        return runPrep({ job, endpointId, runpodKey, signal });
      });
      const usd = talbankUsd(Math.ceil((executionMs ?? estimate * 1000) / 1000));
      await journal.paid({ step: 'prep', model: 'runpod-prep', credits: usd, taskId: runpodJob, note: `USD, uppskattning: ${executionMs === null ? 'körtiden saknas i svaret' : `${Math.round(executionMs / 1000)} s GPU`}` });
      const { att } = verifyPrepResult(output, binding, staged, runpodJob);
      // 5. Banken på sin plats; från manifestet raderas ingenting mer.
      const bank = await journal.step('bank', 'Banken till lagret', async () => {
        const archiveFile = join(root, `${binding.workerAvatar}.tar`);
        const result = await helper.finish({ ...blobInput, dealerId: p.dealerId, staged, archiveSha256: att.avatarSha256, archiveBytes: att.archiveBytes,
          receiptSha256: att.bankReceiptSha256, receiptBytes: att.receiptBytes, sourceSet, archiveFile }, { blob, validators });
        finished = true;
        await rm(archiveFile, { force: true });
        if (result.bankHash !== att.avatarSha256 || result.receiptSha256 !== att.bankReceiptSha256) throw failure('talbank_bank_ogiltig', 'finish_result_mismatch');
        if (result.leftovers?.length) await journal.note(`Banken är klar, men ${result.leftovers.length} mellanfiler i lagret kunde inte raderas.`);
        await journal.note(`Banken i lagret: ${result.record.pathname} (${result.frames} rutor).`);
        return result;
      });
      // 6. Admin kontrollerar banken och binder den till dealern.
      const bound = await journal.step('admin', 'Till dealern i Admin', () => callAdmin({ method: 'POST',
        body: { record: bank.record, bankHash: bank.bankHash, sourceSetSha256: sourceSet.sourceSetSha256 } }));
      if (bound?.done !== true) throw failure('talbank_admin_misslyckades', 'Admin svarade utan done');
      return { summary: `Talbanken för ${p.dealerId} är klar: ${sourceSet.clips.length} klipp (vilan, skoövergångarna och givklippen), ${bank.frames} rutor. Ungefärlig kostnad ${usd} USD.` };
    } catch (error) {
      // Utan manifest: mellanfilerna i lagret går (bara moving-bank-input/ och moving-bank-prep/). Dealern är oförändrad.
      if (staged && !finished) await helper.cleanup({ ...blobInput, dealerId: p.dealerId, pathnames: Object.values(staged) }, { blob }).catch(() => {});
      throw error;
    } finally {
      await rm(root, { recursive: true, force: true }).catch(() => {});
    }

    // Admins talbankväg med servernyckeln; ett tillfälligt fel (nätet, 502–504, studio_talbank_retry) försöks igen.
    async function callAdmin({ method, body = null }) {
      for (let attempt = 0; ; attempt += 1) {
        signal.throwIfAborted();
        let response = null, data = null;
        try {
          response = await fetchImpl(admin, { method, redirect: 'error', headers: { authorization: `Bearer ${adminToken}`, accept: 'application/json',
            ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.any([signal, AbortSignal.timeout(ADMIN_CALL_MS)]) });
          data = await response.json().catch(() => null);
        } catch (error) { if (signal.aborted) throw error; }
        const transient = !response || [502, 503, 504].includes(response.status) && data?.error !== 'studio_talbank_unconfigured';
        if (transient && attempt < ADMIN_RETRIES) { await sleep(retryMs, undefined, { signal }); continue; }
        if (!response?.ok) throw failure(data?.error === 'studio_talbank_unconfigured' ? 'talbank_nyckel_saknas' : data?.error === 'studio_talbank_ingen_plats' ? 'talbank_ingen_plats' : 'talbank_admin_misslyckades',
          `${data?.detail ?? data?.error ?? `Admin svarade ${response?.status ?? 'inte'}`}`);
        return data;
      }
    }

    // op "prep" på endpointen: /run med jobbets egen körtid, /status tills det är klart; ett avbrott avbryter jobbet där.
    async function runPrep({ job, endpointId: endpoint, runpodKey: key, signal: abort }) {
      const base = `${RUNPOD_API}/${endpoint}`, headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json' };
      const policy = { executionTimeout: (job.ttlSeconds + 120) * 1000, ttl: (job.ttlSeconds + 3600) * 1000 };
      let response;
      try { response = await fetchImpl(`${base}/run`, { method: 'POST', headers, body: JSON.stringify({ input: job, policy }), redirect: 'error', signal: AbortSignal.any([abort, AbortSignal.timeout(60_000)]) }); }
      catch (error) { if (abort.aborted) throw error; throw failure('talbank_runpod_osakert', 'RunPod svarade inte på /run; jobbet kan ha startat'); }
      const started = await response.json().catch(() => null);
      if (!response.ok || typeof started?.id !== 'string' || !/^[A-Za-z0-9-]{1,128}$/.test(started.id)) throw failure('talbank_runpod_nekade', `RunPod tog inte emot jobbet: HTTP ${response.status}`);
      const id = started.id;
      await journal.note(`RunPod-jobbet ${id} på endpointen ${endpoint} är skickat.`);
      const deadline = Date.now() + (job.ttlSeconds + 3600) * 1000;
      try {
        while (true) {
          await sleep(pollMs, undefined, { signal: abort });
          let status = null;
          try {
            const reply = await fetchImpl(`${base}/status/${id}`, { headers, redirect: 'error', signal: AbortSignal.any([abort, AbortSignal.timeout(60_000)]) });
            status = reply.ok ? await reply.json().catch(() => null) : null;
          } catch (error) { if (abort.aborted) throw error; }
          if (status?.status === 'COMPLETED') return { output: status.output, runpodJob: id, executionMs: Number.isFinite(status.executionTime) ? status.executionTime : null };
          if (['FAILED', 'CANCELLED', 'TIMED_OUT'].includes(status?.status)) {
            throw failure('talbank_prep_misslyckades', `RunPod-jobbet ${id} slutade med ${status.status}: ${status.output?.code ?? status.error ?? 'ingen kod'}`.slice(0, 280));
          }
          if (Date.now() > deadline) throw failure('talbank_runpod_osakert', `RunPod-jobbet ${id} blev inte klart i tid`);
        }
      } catch (error) {
        // Ett avbrott eller en tidsgräns stoppar jobbet på endpointen (bästa försök), så att det inte laddar upp efter oss.
        if (error?.code !== 'talbank_prep_misslyckades') await fetchImpl(`${base}/cancel/${id}`, { method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(15_000) }).catch(() => {});
        throw error;
      }
    }
  };
}
