// Jobbtypen repliker: dealerns inspelade repliker (talfackens talklipp med förinspelat ljud och bakad läppsynk) byggda i
// molnet, alltid med dealerns egen röst ur talprofilen. Admin köar jobbet (POST /admin-app/api/jobs/tal/<dealer>,
// apps/admin/lib/tal-route.mjs), ensamt eller efter talbankjobbet (payload.efter: kön hämtar det först när talbanken lyckats).
// Stegen, i workerns egen process:
//
//   underlag  Admin svarar med dealerns röst ur talprofilen, språket, replikerna, talbankens post och dealerns GPU-plats som
//             den är nu (GET /admin-app/api/jobs/<id>/repliker, Bearer STUDIO_WORKER_ADMIN_TOKEN). Saknas rösten, banken eller
//             platsen nekar Admin med en svensk mening, och jobbet slutar innan något betalt görs. Ingen röst och ingen endpoint
//             står i jobbet, och inget förval finns.
//   bank      bankens manifest läses ur privat Blob och kontrolleras (sha256, storlek, motorns validateMovingBankArtifacts);
//             källmängden ger viloklippet som kroppen görs av
//   replik-…  per replik: ElevenLabs-ljudet (PCM 24 kHz, ett anrop; betalt per tecken), tystnaden i ändarna bort, talbasen
//             (lib/talbas.mjs: viloklippet fram och tillbaka), endpointens op "bake" med kortlivade läsadresser för bankens
//             arkiv och kvitto (RunPod /run och /status; betalt per GPU-sekund), svaret kontrollerat mot exakt det som
//             skickades, behållaren omskriven så att Admins Mät speltid godtar den, klippet privat i dealerns mediamapp
//   admin     listan lämnas till Admin (POST /admin-app/api/jobs/<id>/repliker), som kontrollerar bytes, registrerar, mäter,
//             godkänner och kopplar tagningarna i talfacken när språkets standarder då alla har dealerns röst
//
// Pengar: PLAN före första betalda anropet, BETALT efter varje. Ett betalt anrop med okänt utfall (nätfel efter att begäran
// gått iväg, tidsgräns, 5xx) skickas aldrig om: repliken lämnas, jobbet säger vilken. Ett svar som väntar varje replik
// (leverantören nekar nyckeln eller rösten, endpointen nekar releasen, bindningen eller banken) stoppar resten efter första
// repliken, och efter två betalda anrop i rad utan klipp görs inga fler. Ett försök (kontraktet). Klipp som aldrig lämnats
// till Admin raderas ur lagret när jobbet avbryts.
import { createHash, randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { validateMovingBankArtifacts } from '../../game/speech/moving/moving-speech-bank-manifest.mjs';
import { STUDIO_TALBANK_ENDPOINT } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { REPLIKER_MAX_BYTES, REPLIKER_MAX_TAKES, replikMediaPath } from '../../../packages/studio-registry/server/repliker-contract.mjs';
import { RECORDED_LINE_TEXTS } from '../../../packages/presentation/contracts/recorded-line-texts.mjs';
import { MOVING_BANK_RECORD_MAX_BYTES, movingBankRecord } from '../../../packages/presentation/server/moving-speech-bank-record.mjs';
import * as bankBlob from '../tools/moving-bank-blob.mjs';
import { FPS, MAX_PCM_BYTES, PCM_RATE, pcmFrames, talbasRows } from '../lib/talbas.mjs';
import { RUNPOD_API, TALBANK_RUNPOD_USD_PER_SECOND, failure, ffprobeVideo, talbankRelease } from './talbank.mjs';

export const ELEVENLABS_API = 'https://api.elevenlabs.io';
/** Bakjobbets egen livslängd på endpointen (op "bake" ttlSeconds, högst 900); RunPod-policyn får ttl + 120 s körtid. */
export const REPLIKER_TTL_SECONDS = 600;
/** Ungefärlig GPU-tid per replik (modellen laddas i varje bakning, sedan några sekunders rendering); RunPods faktura är facit. */
export const REPLIKER_SECONDS_PER_LINE = 60;
const ADMIN_CALL_MS = 110_000, ADMIN_RETRIES = 5, ADMIN_ROUNDS = 40, POLL_MS = 5_000;
const VOICE_ID = /^[A-Za-z0-9]{8,64}$/, MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const VIDEO = Object.freeze({ schemaVersion: 1, fps: FPS, width: 1080, height: 1920, videoTrackId: 1, audioTrackId: 2, audioSampleRate: 48000 });

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const replikerAdminUrl = (origin, jobId) => `${origin}/admin-app/api/jobs/${jobId}/repliker`;
export const replikerUsd = seconds => Math.round(seconds * TALBANK_RUNPOD_USD_PER_SECOND * 1000) / 1000;
/**
 * En repliks fel: jobbet går vidare med nästa replik. uncertain: ett betalt anrop med okänt utfall, som aldrig skickas om.
 * stop: leverantören nekar nyckeln, kontot eller rösten, så inga fler anrop görs; det som redan är klart lämnas ändå till Admin.
 */
const lineFailure = (code, detail, { uncertain = false, stop = false, endpoint = false } = {}) => Object.assign(failure(code, detail), { replik: true, uncertain, stop, endpoint });
/**
 * Endpointens felkoder som hör till en enda replik (dess ljud eller rendering): nästa replik kan ändå bakas. Varje annan kod
 * (release, bindning, bank, modeller, jobbets form, eller ett svar som inte gäller det skickade jobbet) kommer av jobbet
 * eller banken, så samma svar väntar varje replik: inga fler betalda anrop görs (stop). endpoint: ett betalt bakjobb utan
 * klipp; två sådana i rad stoppar också resten.
 */
const LINE_BAKE_CODES = new Set(['bake_render_failed', 'bake_output_invalid', 'bake_output_too_large', 'moving_worker_timeout', 'moving_worker_io_failed', 'moving_worker_failed', 'worker_busy']);
const bakeFailure = (detail, code) => lineFailure('repliker_bakning_misslyckades', detail, { endpoint: true, stop: !LINE_BAKE_CODES.has(code) });

// ffmpeg gets a minimal environment (as the pool builder in talbank.mjs): never the worker's keys.
function ffmpegRun(args, { ffmpeg = 'ffmpeg', signal, run = execFile } = {}) {
  const env = Object.fromEntries(['PATH', 'HOME', 'LANG', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP'].filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  return new Promise((resolve, reject) => {
    run(ffmpeg, ['-y', '-v', 'error', '-nostdin', ...args], { env, signal, timeout: 120_000, maxBuffer: 1024 * 1024, killSignal: 'SIGKILL' },
      error => (error ? reject(error) : resolve()));
  });
}

/** Tystnadens gräns (−60 dB av full skala, s16le) och det som behålls i var ände (20 ms), som Dealer Factorys trim_and_convert. */
export const TRIM_THRESHOLD = 32768 * 10 ** (-60 / 20), TRIM_KEEP_SAMPLES = Math.round(PCM_RATE * 0.02);

/**
 * ElevenLabs-ljudet (s16le mono) utan inledande och avslutande tystnad: allt före det första och efter det sista samplet
 * över −60 dB går bort, utom 20 ms i var ände. Räknas på samplen här i processen, utan ffmpeg: jobbtjänstens ffmpeg 5.1 gav
 * tomt ljud ur filtret silenceremove+areverse för sex av Mauds tio repliker (produktionen 10 november 2026; lokalt med
 * ffmpeg 9 gick samma ljud igenom), efter att ElevenLabs redan fått betalt. Ett ljud utan något sampel över gränsen ger en
 * tom buffert.
 */
export function trimPcm({ pcm }) {
  const samples = Math.floor(pcm.length / 2);
  let first = 0; while (first < samples && Math.abs(pcm.readInt16LE(first * 2)) <= TRIM_THRESHOLD) first += 1;
  if (first === samples) return Buffer.alloc(0);
  let last = samples - 1; while (last > first && Math.abs(pcm.readInt16LE(last * 2)) <= TRIM_THRESHOLD) last -= 1;
  const start = Math.max(0, first - TRIM_KEEP_SAMPLES), end = Math.min(samples, last + 1 + TRIM_KEEP_SAMPLES);
  return Buffer.from(pcm.subarray(start * 2, end * 2));
}

/** Ljudets högsta nivå (0–32768), för felmeddelandet när det är tyst. */
const pcmPeak = pcm => { let peak = 0; for (let i = 0, n = Math.floor(pcm.length / 2); i < n; i += 1) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i * 2))); return peak; };

/**
 * Endpointens MP4 med samma spår (stream copy) men filmklockan 48 000, som Dealer Factorys normalize_container: annars nekar
 * Admins Mät speltid klippet (ljudspårets längd avrundad en tick fel). Bytes ändras, så klippets sha256 är den nya filens.
 */
export async function normalizeTake({ bytes, dir, signal, ffmpeg = 'ffmpeg', run = execFile }) {
  const src = join(dir, 'worker-take.mp4'), dst = join(dir, 'take.mp4');
  await writeFile(src, bytes);
  await ffmpegRun(['-i', src, '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy', '-movie_timescale', '48000', '-movflags', '+faststart', dst], { ffmpeg, signal, run });
  return { file: dst, bytes: await readFile(dst) };
}

/** Endpointens svar mot exakt det som skickades (Dealer Factorys verify_result). Svarar klippets bytes. */
export function verifyBakeResult(output, input, jobId) {
  if (output?.status !== 'complete') throw bakeFailure(`endpointen svarade ${output?.code ?? output?.status ?? 'inget färdigt svar'}`, output?.code);
  const total = input.karta.reduce((sum, row) => sum + row[2], 0);
  const expected = { ...input.binding, jobId, pcmSha256: input.audio.sha256, planSha256: sha256(JSON.stringify(input.karta)), frameCount: total };
  const att = output.attestation;
  // Ett svar som inte gäller exakt det skickade jobbet är en avvikelse mellan workern och endpointen: den gäller varje replik.
  const mismatch = detail => lineFailure('repliker_bakning_ogiltig', detail, { endpoint: true, stop: true });
  if (!att || typeof att !== 'object' || Object.keys(att).length !== Object.keys(expected).length
    || Object.entries(expected).some(([key, value]) => att[key] !== value)) throw mismatch('bake_attestation_mismatch');
  const { base64, ...video } = output.video ?? {};
  const data = typeof base64 === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(base64) ? Buffer.from(base64, 'base64') : null;
  const want = { ...VIDEO, frameCount: total, sha256: data ? sha256(data) : null, bytes: data?.length ?? 0 };
  if (!data || !data.length || data.length > REPLIKER_MAX_BYTES || Object.keys(video).length !== Object.keys(want).length
    || Object.entries(want).some(([key, value]) => video[key] !== value)) throw mismatch('bake_video_mismatch');
  return data;
}

const voiceSettings = value => value === undefined || (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0
  && Object.entries(value).every(([key, field]) => (['stability', 'similarity_boost', 'style'].includes(key) ? Number.isFinite(field) && field >= 0 && field <= 1
    : key === 'use_speaker_boost' && typeof field === 'boolean')));

/**
 * blobEnv är lagrets token (config.blobEnv), client workerns @vercel/blob-laddare. Proven byter ut nätet (fetchImpl), lagret
 * (client), ffmpeg-stegen (trim, normalize, probe) och väntan (sleep).
 */
export function createReplikerKind({ blobEnv = null, client = null, fetchImpl = fetch, helper = bankBlob, release = talbankRelease,
  trim = trimPcm, normalize = normalizeTake, probe = ffprobeVideo, workRoot = existsSync('/var/data/snabblage') ? '/var/data/snabblage/repliker' : null,
  sleep = wait, pollMs = POLL_MS, retryMs = 15_000 } = {}) {
  return async function runRepliker({ job, journal, signal, workDir, env = {} }) {
    const p = job.payload, dealerId = p.dealerId, origin = env.CROUPIER_PUBLIC_ORIGIN, adminToken = env.STUDIO_WORKER_ADMIN_TOKEN;
    const runpodKey = env.STUDIO_WORKER_RUNPOD_API_KEY, elevenKey = env.ELEVENLABS_API_KEY;
    const missing = [!blobEnv?.BLOB_READ_WRITE_TOKEN || !client ? 'lagret (BLOB_READ_WRITE_TOKEN)' : null, !origin || !adminToken ? 'Admin (STUDIO_WORKER_ADMIN_TOKEN och CROUPIER_PUBLIC_ORIGIN)' : null,
      !elevenKey ? 'röstnyckeln (ELEVENLABS_API_KEY)' : null, !runpodKey ? 'RunPod-nyckeln (STUDIO_WORKER_RUNPOD_API_KEY)' : null].filter(Boolean);
    if (missing.length) throw failure('repliker_nyckel_saknas', `saknas i jobbtjänsten: ${missing.join(', ')}`);
    // Dealerns GPU-plats, ur Admins underlag när jobbet körs; aldrig ett förval eller en annan dealers plats.
    let endpointId = null;
    const token = blobEnv.BLOB_READ_WRITE_TOKEN, blob = await client(), blobInput = { env: blobEnv };
    const admin = replikerAdminUrl(origin, job.id), releaseSha256 = release();
    const root = workRoot ? join(workRoot, job.id) : join(workDir, 'repliker');
    // uploaded: klippen i lagret som jobbet lagt dit; handed: listan har lämnats (eller kan ha lämnats) till Admin.
    const uploaded = [];
    let handed = false;
    try {
      await mkdir(root, { recursive: true });
      // 1. Underlaget: rösten är bara talprofilens, och Admin nekar med en mening när den eller banken saknas.
      const underlag = await journal.step('underlag', 'Dealerns röst och talbank från Admin', async () => {
        const body = await callAdmin({ method: 'GET' });
        const rost = body?.rost, texts = RECORDED_LINE_TEXTS[p.sprak] ?? {}, ids = Array.isArray(body?.repliker) ? body.repliker : [];
        if (body?.dealerId !== dealerId || body.sprak !== p.sprak || rost?.provider !== 'elevenlabs' || !VOICE_ID.test(rost.voiceId ?? '') || !MODEL_ID.test(rost.modelId ?? '')
          || !voiceSettings(rost.settings) || (rost.language !== undefined && rost.language !== p.sprak)
          || !ids.length || ids.length > REPLIKER_MAX_TAKES || new Set(ids).size !== ids.length || ids.some(id => typeof texts[id] !== 'string')
          || !/^[a-f0-9]{64}$/.test(body.bank?.bankHash ?? '') || !/^[a-f0-9]{64}$/.test(body.bank?.sourceSetSha256 ?? '')) throw failure('repliker_underlag_ogiltigt', 'Admins underlag stämmer inte med jobbet');
        if (!STUDIO_TALBANK_ENDPOINT.test(body.endpointId ?? '')) throw failure('repliker_underlag_ogiltigt', 'Admin svarade utan dealerns GPU-plats');
        endpointId = body.endpointId;
        await journal.note(`Röst: elevenlabs ${rost.voiceId} · ${rost.modelId} · språk ${p.sprak} · ur dealerns talprofil i Admin; GPU-platsen ${endpointId}`);
        return { rost, bank: body.bank, lines: ids.map(id => ({ id, text: texts[id] })) };
      });
      const { rost, lines } = underlag;
      // 2. Banken: manifestet ur lagret, kontrollerat; källmängden bär viloklippet och vilorutan.
      const bank = await journal.step('bank', 'Talbankens manifest', async () => {
        let record;
        try { record = movingBankRecord(dealerId, underlag.bank.record); } catch { throw failure('repliker_bank_ogiltig', 'bankens post hör inte till dealern'); }
        const found = await blob.get(record.pathname, { access: 'private', token, useCache: false, headers: { 'Accept-Encoding': 'identity' }, abortSignal: signal });
        if (!found || found.statusCode !== 200 || !found.stream) throw failure('repliker_bank_saknas', 'bankens manifest finns inte i lagret');
        const parts = []; let size = 0;
        for await (const chunk of found.stream) { size += chunk.byteLength; if (size > MOVING_BANK_RECORD_MAX_BYTES) throw failure('repliker_bank_ogiltig', 'bankens manifest är för stort'); parts.push(Buffer.from(chunk)); }
        const bytes = Buffer.concat(parts);
        if (bytes.length !== record.size || sha256(bytes) !== record.sha256) throw failure('repliker_bank_ogiltig', 'bankens manifest har andra bytes än i Admin');
        let manifest;
        try { manifest = validateMovingBankArtifacts(JSON.parse(bytes.toString('utf8'))); } catch { throw failure('repliker_bank_ogiltig', 'bankens manifest följer inte kontraktet'); }
        if (manifest.sourceSet.dealerId !== dealerId || manifest.sourceSet.sourceSetSha256 !== underlag.bank.sourceSetSha256
          || manifest.archive.sha256 !== underlag.bank.bankHash) throw failure('repliker_bank_ogiltig', 'bankens manifest gäller en annan bank');
        return manifest;
      });
      const binding = { schemaVersion: 1, releaseSha256, dealerId, workerAvatar: bank.sourceSet.workerAvatar, sourceSetSha256: bank.sourceSet.sourceSetSha256,
        avatarSha256: bank.archive.sha256, bankReceiptSha256: bank.receipt.sha256 };
      // 3. PLAN före första betalda anropet: tecken hos ElevenLabs och GPU-sekunder på endpointen.
      const characters = lines.reduce((sum, line) => sum + line.text.length, 0), estimate = lines.length * REPLIKER_SECONDS_PER_LINE;
      await journal.plan({ step: 'repliker', model: 'elevenlabs', note: `${characters} ElevenLabs-tecken för ${lines.length} repliker på ${p.sprak} (röst ${rost.voiceId} ${rost.modelId}, dealerns talprofil); ett anrop per replik, aldrig om` });
      await journal.plan({ step: 'repliker', model: 'runpod-bake', credits: replikerUsd(estimate),
        note: `USD, uppskattning: ${lines.length} bakningar, omkring ${estimate} s GPU på endpointen ${endpointId}; högst ${REPLIKER_TTL_SECONDS + 120} s per replik` });
      // 4. Replikerna, en i taget. En repliks fel stoppar inte de andra; ett fel som väntar varje replik (stop) och två betalda
      // anrop i rad utan klipp (okänt utfall eller ett bakjobb som inte gav något) stoppar resten.
      const results = [];
      let streak = 0, stopped = null;
      for (const line of lines) {
        signal.throwIfAborted();
        if (stopped) { results.push({ replik: line.id, status: 'ej-gjord', fel: stopped }); continue; }
        try {
          results.push(await journal.step(`replik-${line.id}`, `Replik ${line.id}`, () => makeLine(line)));
          streak = 0;
        } catch (error) {
          if (signal.aborted || error?.replik !== true) throw error;
          results.push({ replik: line.id, status: error.uncertain ? 'osaker' : 'fel', fel: `${error.code}: ${error.detail}`.slice(0, 300) });
          streak = error.uncertain || error.endpoint ? streak + 1 : 0;
          if (error.stop) stopped = `inga fler anrop efter ${line.id}: ${error.detail}`.slice(0, 200);
          else if (streak >= 2) stopped = 'två betalda anrop i rad gav inget klipp; inga fler skickades';
        }
      }
      // 5. Admin registrerar, mäter, godkänner och kopplar; anropet upprepas tills allt är gjort.
      const klara = results.filter(row => row.status === 'klar');
      let admitted = null;
      if (klara.length) {
        handed = true;
        admitted = await journal.step('admin', 'Tagningarna till dealern i Admin', async () => {
          const body = { rost: { provider: 'elevenlabs', voiceId: rost.voiceId, modelId: rost.modelId },
            tagningar: klara.map(row => ({ replik: row.replik, text: row.text, sha256: row.sha256, size: row.size, rutor: row.rutor })) };
          for (let round = 0; round < ADMIN_ROUNDS; round += 1) {
            const answer = await callAdmin({ method: 'POST', body });
            if (answer?.done === true && Array.isArray(answer.tagningar)) return answer;
            if (answer?.done !== false) break;
          }
          throw failure('repliker_admin_misslyckades', 'Admin blev inte klar med tagningarna');
        });
      }
      const byLine = new Map((admitted?.tagningar ?? []).map(row => [row.replik, row]));
      const repliker = results.map(row => ({ ...row, ...(byLine.has(row.replik) ? { admin: byLine.get(row.replik) } : {}) }));
      const halls = admitted?.halls ?? {};
      await journal.artifact?.('repliker-resultat.json', `${JSON.stringify({ schema: 'repliker-resultat/1', dealerId, sprak: p.sprak, endpointId,
        rost: { provider: 'elevenlabs', voiceId: rost.voiceId, modelId: rost.modelId, kalla: 'talprofilen' },
        bank: { bankHash: bank.archive.sha256, sourceSetSha256: bank.sourceSet.sourceSetSha256 }, repliker, standardHalls: halls }, null, 2)}\n`, { contentType: 'application/json' });
      // 6. Sammanfattningen säger vad som ligger i Admin och exakt vilka repliker som lämnades.
      const inne = repliker.filter(row => row.admin && row.admin.status !== 'fel'), standard = inne.filter(row => ['satt', 'redan'].includes(row.admin.standard)).length;
      const lamnade = repliker.filter(row => row.status !== 'klar'), nekade = repliker.filter(row => row.admin?.status === 'fel');
      const hallsText = Object.entries(halls).map(([sprak, andra]) => `standarden på ${sprak} står kvar tills ${andra.map(row => `${row.replik} (${row.rost ?? 'okänd röst'})`).join(', ')} också har dealerns röst`);
      const summary = `${inne.length} av ${lines.length} repliker för ${dealerId} ligger i Admin med dealerns röst (${rost.voiceId}): ${inne.filter(row => row.admin.granskning === 'approved').length} godkända, ${standard} standard i talfacken.`
        + (hallsText.length ? ` De nya tagningarna är inte standard: ${hallsText.join('; ')}.` : '')
        + (lamnade.length ? ` Inte gjorda: ${lamnade.map(row => `${row.replik} (${row.status === 'osaker' ? 'betalt anrop med okänt utfall, skickas inte om' : row.fel})`).join('; ')}.` : '')
        + ' Spelborden får replikerna när spelbordet publiceras.';
      if (lamnade.length || nekade.length) {
        await journal.note(summary);
        throw failure('repliker_delvis', [lamnade.length ? `inte gjorda: ${lamnade.map(row => `${row.replik} ${row.fel}`).join('; ')}` : null,
          nekade.length ? `Admin nekade: ${nekade.map(row => `${row.replik} ${row.admin.fel ?? ''}`).join('; ')}` : null].filter(Boolean).join('. ').slice(0, 900));
      }
      return { summary };

      // En replik: ljudet, talbasen, bakningen och klippet i lagret.
      async function makeLine(line) {
        const dir = join(root, line.id), step = `replik-${line.id}`;
        await mkdir(dir, { recursive: true });
        try {
          // Lagret före det första betalda anropet: läsadresserna för bankens arkiv och kvitto, giltiga bakjobbets livslängd
          // plus kötid. Ett fel i lagret är replikens eget, så det som redan är gjort lämnas ändå till Admin.
          let bankDownload;
          try { bankDownload = await helper.presignBankDownload({ ...blobInput, dealerId, archive: bank.archive, receipt: bank.receipt, ttlSeconds: REPLIKER_TTL_SECONDS }, { blob }); }
          catch (error) { if (signal.aborted) throw error; throw lineFailure('repliker_lager', 'lagret gav inga läsadresser för banken'); }
          const raw = await speak(line, step);
          let pcm;
          try { pcm = await trim({ pcm: raw.length % 2 ? raw.subarray(0, raw.length - 1) : raw, dir, signal }); }
          catch (error) { if (signal.aborted) throw error; throw lineFailure('repliker_ljud_olasbart', 'ljudet gick inte att göra om till PCM'); }
          if (!pcm.length || pcm.length % 2) throw lineFailure('repliker_ljud_tomt', `ljudet från ElevenLabs var tyst (${raw.length} byte, högsta nivå ${pcmPeak(raw)} av 32768)`);
          if (pcm.length > MAX_PCM_BYTES) throw lineFailure('repliker_for_lang', `talet är ${Math.round(pcm.length / 2 / PCM_RATE)} s, högst 25 s`);
          const total = pcmFrames(pcm.length);
          let rows;
          try { rows = talbasRows(bank.sourceSet, total); }
          catch (error) { throw lineFailure('repliker_talbas', error?.code === 'talbas_too_short' ? `repliken är ${total} rutor och viloklippet räcker inte åt något håll` : String(error?.code ?? error?.message)); }
          const input = { schemaVersion: 1, op: 'bake', ttlSeconds: REPLIKER_TTL_SECONDS,
            binding: { ...binding, requestId: `${dealerId.slice(0, 30)}-${line.id}-${randomBytes(4).toString('hex')}` }, karta: rows,
            audio: { encoding: 's16le', rate: PCM_RATE, channels: 1, sha256: sha256(pcm), base64: pcm.toString('base64') }, bankDownload };
          const { output, runpodJob } = await bake(input, step);
          const data = verifyBakeResult(output, input, runpodJob);
          let take;
          try { take = await normalize({ bytes: data, dir, signal }); }
          catch (error) { if (signal.aborted) throw error; throw lineFailure('repliker_klipp_olasbart', 'klippets behållare gick inte att skriva om'); }
          const shape = await probe(take.file).catch(() => null);
          if (!shape || shape.width !== 1080 || shape.height !== 1920 || Math.abs(shape.fps - FPS) > 1e-6 || shape.frameCount !== total
            || !take.bytes.length || take.bytes.length > REPLIKER_MAX_BYTES) throw lineFailure('repliker_klipp_format', `klippet mäter inte ${total} rutor i 1080×1920 och 24 bilder/s`);
          const fileSha = sha256(take.bytes), pathname = replikMediaPath(dealerId, fileSha);
          // Ett fel i lagret här kostar bara den här repliken; de klipp som redan ligger i lagret lämnas ändå till Admin.
          let stored;
          try { stored = await blob.put(pathname, take.bytes, { access: 'private', token, addRandomSuffix: false, allowOverwrite: false, contentType: 'video/mp4' }); }
          catch (error) { if (signal.aborted) throw error; throw lineFailure('repliker_lager', 'lagret tog inte emot klippet'); }
          if (stored?.pathname !== pathname) throw lineFailure('repliker_lager', 'lagret gav klippet en annan sökväg');
          uploaded.push(pathname);
          await journal.note(`Repliken ${line.id}: ${total} rutor, ${take.bytes.length} byte, ${pathname}`);
          return { replik: line.id, status: 'klar', text: line.text, sha256: fileSha, size: take.bytes.length, rutor: total };
        } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}); }
      }

      // ElevenLabs: ett anrop, aldrig om. Fullständig text in, rå PCM 24 kHz mono ut (som motorns röst, elevenlabs-source.mjs).
      async function speak(line, step) {
        const chars = line.text.length, entry = { step, model: 'elevenlabs', job: line.id };
        const body = { text: line.text, model_id: rost.modelId, ...(rost.settings ? { voice_settings: rost.settings } : {}),
          // multilingual_v2 and v3 take no language_code; the language stays the profile's explicit intent (elevenlabs-source.mjs).
          ...(rost.language && !['eleven_v3', 'eleven_multilingual_v2'].includes(rost.modelId) ? { language_code: rost.language } : {}) };
        let response = null, bytes = null;
        try {
          response = await fetchImpl(`${ELEVENLABS_API}/v1/text-to-speech/${encodeURIComponent(rost.voiceId)}?output_format=pcm_24000`, { method: 'POST', redirect: 'error',
            headers: { 'content-type': 'application/json', 'xi-api-key': elevenKey, accept: 'audio/pcm' }, body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]) });
          if (response.ok) bytes = Buffer.from(await response.arrayBuffer());
        } catch (error) {
          await journal.paid({ ...entry, note: `${chars} tecken skickade; utfallet är okänt och anropet skickas inte om`, error: signal.aborted ? 'avbrutet under anropet' : 'ElevenLabs svarade inte' }).catch(() => {});
          if (signal.aborted) throw error;
          throw lineFailure('repliker_elevenlabs_osakert', 'ElevenLabs svarade inte; anropet kan ha debiterats och skickas inte om', { uncertain: true });
        }
        if (response.ok && bytes.length) { await journal.paid({ ...entry, note: `${chars} ElevenLabs-tecken` }); return bytes; }
        if (response.ok || response.status >= 500 || response.status === 408) {
          await journal.paid({ ...entry, note: `${chars} tecken skickade; utfallet är okänt och anropet skickas inte om`, error: response.ok ? 'tomt svar' : `HTTP ${response.status}` });
          throw lineFailure('repliker_elevenlabs_osakert', `ElevenLabs svarade ${response.ok ? 'utan ljud' : `HTTP ${response.status}`}; anropet kan ha debiterats och skickas inte om`, { uncertain: true });
        }
        await journal.paid({ ...entry, credits: 0, note: 'nekat av ElevenLabs, inget ljud levererat', error: `HTTP ${response.status}` });
        // Nyckeln, kontot eller rösten nekas: samma svar väntar varje replik, så inga fler anrop görs (stop).
        throw lineFailure('repliker_elevenlabs_nekade', [401, 402, 403, 404].includes(response.status)
          ? `ElevenLabs nekade rösten ${rost.voiceId} eller nyckeln (HTTP ${response.status}); dealerns röst ska finnas i jobbtjänstens ElevenLabs-konto`
          : `ElevenLabs nekade repliken (HTTP ${response.status})`, { stop: [401, 402, 403, 404].includes(response.status) });
      }

      // op "bake" på endpointen: /run en gång, /status tills det är klart; ett avbrott avbryter jobbet där.
      async function bake(input, step) {
        const base = `${RUNPOD_API}/${endpointId}`, headers = { authorization: `Bearer ${runpodKey}`, 'content-type': 'application/json', accept: 'application/json' };
        const policy = { executionTimeout: (input.ttlSeconds + 120) * 1000, ttl: (input.ttlSeconds + 3600) * 1000 };
        const entry = { step, model: 'runpod-bake', job: input.binding.requestId };
        const unknown = async (text, taskId) => {
          await journal.paid({ ...entry, ...(taskId ? { taskId } : {}), note: 'utfallet är okänt; bakningen skickas inte om', error: text }).catch(() => {});
          return lineFailure('repliker_runpod_osakert', `${text}; bakningen kan ha körts och skickas inte om`, { uncertain: true });
        };
        let response;
        try { response = await fetchImpl(`${base}/run`, { method: 'POST', headers, body: JSON.stringify({ input, policy }), redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]) }); }
        catch (error) { const lost = await unknown('RunPod svarade inte på /run'); if (signal.aborted) throw error; throw lost; }
        const started = await response.json().catch(() => null);
        const id = response.ok && typeof started?.id === 'string' && /^[A-Za-z0-9-]{1,128}$/.test(started.id) ? started.id : null;
        if (!id) {
          if (response.ok || response.status >= 500 || response.status === 408) throw await unknown(`RunPod svarade ${response.ok ? 'utan jobb-id' : `HTTP ${response.status}`} på /run`);
          await journal.paid({ ...entry, credits: 0, note: 'nekat av RunPod, inget jobb startat', error: `HTTP ${response.status}` });
          throw lineFailure('repliker_runpod_nekade', `RunPod tog inte emot bakningen på endpointen ${endpointId}: HTTP ${response.status}`, { stop: [401, 403, 404].includes(response.status) });
        }
        const deadline = Date.now() + (input.ttlSeconds + 3600) * 1000;
        const usd = ms => (Number.isFinite(ms) ? { credits: replikerUsd(Math.ceil(ms / 1000)), note: `USD, uppskattning: ${Math.round(ms / 1000)} s GPU` } : { note: 'körtiden saknas i svaret' });
        try {
          while (true) {
            await sleep(pollMs, undefined, { signal });
            let status = null;
            try {
              const reply = await fetchImpl(`${base}/status/${id}`, { headers, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]) });
              status = reply.ok ? await reply.json().catch(() => null) : null;
            } catch (error) { if (signal.aborted) throw error; }
            if (status?.status === 'COMPLETED') {
              await journal.paid({ ...entry, taskId: id, ...usd(status.executionTime) });
              return { output: status.output, runpodJob: id };
            }
            if (['FAILED', 'CANCELLED', 'TIMED_OUT'].includes(status?.status)) {
              await journal.paid({ ...entry, taskId: id, ...usd(status.executionTime), error: `${status.status}: ${status.output?.code ?? status.error ?? 'ingen kod'}`.slice(0, 280) });
              // Bara en replikkod (LINE_BAKE_CODES) låter nästa replik bakas; en tidsgräns eller ett okänt slut stoppar resten.
              throw bakeFailure(`RunPod-jobbet ${id} slutade med ${status.status}: ${status.output?.code ?? status.error ?? 'ingen kod'}`.slice(0, 280), status.output?.code);
            }
            if (Date.now() > deadline) throw await unknown(`RunPod-jobbet ${id} blev inte klart i tid`, id);
          }
        } catch (error) {
          // Ett avbrott eller en tidsgräns stoppar jobbet på endpointen (bästa försök).
          if (error?.code !== 'repliker_bakning_misslyckades') {
            if (signal.aborted) await journal.paid({ ...entry, taskId: id, note: 'avbrutet; körtiden är okänd', error: 'avbrutet under bakningen' }).catch(() => {});
            await fetchImpl(`${base}/cancel/${id}`, { method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(15_000) }).catch(() => {});
          }
          throw error;
        }
      }
    } catch (error) {
      // Klipp som aldrig lämnats till Admin är ingens material: de raderas. Efter inlämningen raderas ingenting härifrån,
      // eftersom Admin kan ha registrerat dem även när svaret uteblev.
      if (uploaded.length && !handed) await blob.del(uploaded, { token }).catch(() => {});
      throw error;
    } finally {
      await rm(root, { recursive: true, force: true }).catch(() => {});
    }

    // Admins replikväg med servernyckeln; ett tillfälligt fel (nätet, 502–504, studio_repliker_retry) försöks igen. En
    // nekad begäran bär Admins mening (detail), som blir jobbets fel.
    async function callAdmin({ method, body = null }) {
      for (let attempt = 0; ; attempt += 1) {
        signal.throwIfAborted();
        let response = null, data = null;
        try {
          response = await fetchImpl(admin, { method, redirect: 'error', headers: { authorization: `Bearer ${adminToken}`, accept: 'application/json',
            ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.any([signal, AbortSignal.timeout(ADMIN_CALL_MS)]) });
          data = await response.json().catch(() => null);
        } catch (error) { if (signal.aborted) throw error; }
        const transient = !response || ([502, 503, 504].includes(response.status) && data?.error !== 'studio_repliker_unconfigured');
        if (transient && attempt < ADMIN_RETRIES) { await sleep(retryMs, undefined, { signal }); continue; }
        if (!response?.ok) throw failure(data?.error === 'studio_repliker_unconfigured' ? 'repliker_nyckel_saknas' : data?.error === 'studio_repliker_nekad' ? 'repliker_nekad' : 'repliker_admin_misslyckades',
          `${data?.detail ?? data?.error ?? `Admin svarade ${response?.status ?? 'inte'}`}`);
        return data;
      }
    }
  };
}
