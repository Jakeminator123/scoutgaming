#!/usr/bin/env node
// Bakade talklipp (MP4 med bild och ljud, Dealer Factory `cli.py speech-series`) till en dealer i Admin, enbart via
// Admins HTTP-API. Flyttat hit från återställningsmappens tal-runpod/skript/tal-upload.mjs (Veras, Kevins och fotodealerns
// tagningar 6 november) och används också av talköraren (tal-korare.mjs). Torrkörning är förval: läser Admin, skriver inget.
//
//   node services/studio-worker/tools/tal-upload.mjs --clip <mp4> [--decl <speech_declarations.json>] [--dealer <id>]
//   node services/studio-worker/tools/tal-upload.mjs --dir <dealer>/generated/speech-runpod [--dealer <id>]
//   … --apply                       skarpt: ladda upp och mät speltid
//   … --origin https://…            Admins ursprung (förval produktionen)
//   … --session-cache               spara inloggningen mellan körningar (%LOCALAPPDATA%\scoutgaming-vera-import\session.json)
//   node services/studio-worker/tools/tal-upload.mjs --forget-session
//
// Skarp körning gör per tagning exakt: POST /admin-app/api/videos/upload (prepare → privat Blob
// croupier/media/dealers/<dealer>/review/uploads/<id>/<sha256>.mp4 → commit) med klassningen
//   {dealerId, kind speech, eventId speak.<replik>|speak.other, situation <replik>, role alternative, recordedSpeech},
// sedan POST /admin-app/api/videos/measure-timing (Admins Mät speltid, som sätter källan verified-embedded-av). Servern
// godkänner då tagningen automatiskt (talkedjans automatik, Jakob 7 nov 2026; granskaren "Talkedjan",
// packages/presentation/contracts/recorded-speech.mjs), och verktyget gör den till talfackets standard enligt regeln i
// speech-slot-bindings.mjs (recordedTakeTakesSpeechSlot: tomt fack, tyst gest eller en äldre körnings tagning på samma
// språk) med en projektsparning för alla tagningar (PUT /admin-app/api/project, samma som Sätt som standard; varje sparning
// avbryter pågående rörligt tal, så aldrig en per tagning). Spelborden får tagningen när
// spelbordet publiceras. Deklarationen ska ha source och review "pending"; något annat stoppas. Samma bytes som redan
// finns hos dealern laddas aldrig upp igen; en ny körnings tagning med ett takeId som redan finns för repliken och språket
// får nästa lediga nummer (take-2, take-3 …).
//
// Inloggningen läses ur repots .env.local (JAKOB_ADMIN_LOGIN_UN/_PW; i en worktree huvudcheckoutens) bara när ingen
// sparad session finns; inga värden skrivs ut. Kvitto per tagning: <kvitton>/tal-upload-<tid>-<dealer>-<replik>-<läge>.jsonl.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '../../..');
export const PRODUCTION_ORIGIN = 'https://www.scoutgaming.tech';
export const SESSION_FILE = path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), 'scoutgaming-vera-import', 'session.json');
export const TAL_HOME = path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), 'scoutgaming-tal');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 scoutgaming-tal-upload';

export class TalError extends Error {
  constructor(code, message) { super(message ?? code); this.name = 'TalError'; this.code = code; }
}
const stop = (code, message) => { throw new TalError(code, message); };

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
/**
 * --origin som exakt ett ursprung (som tools/lobby-media-auto.mjs): https, eller http bara mot den egna datorn (localhost,
 * 127.0.0.1, [::1]) för prov mot en lokal Admin. Inloggningen och bo_jwt skickas aldrig okrypterat över nätet; användarnamn,
 * lösenord, sökväg, fråga eller avslutande snedstreck nekas.
 */
export function httpsOrigin(value) {
  const usage = () => stop('usage', '--origin måste vara exakt ett https-ursprung (http bara för localhost, 127.0.0.1 och [::1]) utan användarnamn och lösenord');
  let url; try { url = new URL(value); } catch { usage(); }
  const secure = url.protocol === 'https:' || url.protocol === 'http:' && LOOPBACK.has(url.hostname);
  if (!secure || url.username || url.password || url.origin !== value) usage();
  return url.origin;
}
export const sha256 = buf => createHash('sha256').update(buf).digest('hex');
const short = s => (typeof s === 'string' ? s.slice(0, 8) : String(s));
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** .env.local i den här checkouten eller, i en worktree, huvudcheckoutens. Bara nycklar → värden; inget skrivs ut. */
export function readEnvLocal(root = ROOT) {
  const candidates = [path.join(root, '.env.local')];
  try { candidates.push(path.join(path.dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim()), '.env.local')); } catch { /* ingen git */ }
  const file = candidates.find(candidate => fs.existsSync(candidate));
  if (!file) return {};
  return Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/).map(line => line.match(/^([A-Za-z0-9_]+)=(.*)$/)).filter(Boolean)
    .map(m => [m[1], m[2].replace(/^"|"$/g, '')]));
}

/** Repots kontrakt (samma kod som Admin-servern kör) och den lokala inspektionen av klippet. */
export async function loadUploadContracts(root = ROOT) {
  const repo = p => pathToFileURL(path.join(root, p)).href;
  if (!fs.existsSync(path.join(root, 'packages/presentation/contracts/video-intake.mjs'))) stop('tal_repo_saknas', `hittar inte repot i ${root}`);
  const { validateVideoMetadata, situationsForEvent } = await import(repo('packages/presentation/contracts/video-intake.mjs'));
  const { normalizeRecordedSpeech } = await import(repo('packages/presentation/contracts/recorded-speech.mjs'));
  const { normalizeMediaTiming, mediaTimingSpeechIdentity } = await import(repo('packages/presentation/contracts/media-timing.mjs'));
  const { mediaHeaderMatches } = await import(repo('packages/shared/media-file-types.mjs'));
  const { DEFAULT_DEALER_COMPOSITING } = await import(repo('packages/presentation/contracts/dealer-compositing.mjs'));
  const { SPEECH_SLOT_IDS, bindSpeechSlotStandard, recordedTakeTakesSpeechSlot, speechSlotEventId, speechSlotStandard } = await import(repo('packages/presentation/contracts/speech-slot-bindings.mjs'));
  const { LAYER_INSPECTION_LIMITS } = await import(repo('apps/admin/lib/layer-media-inspection.mjs'));
  const studioRequire = createRequire(path.join(root, 'apps/admin/package.json'));
  const worker = path.join(root, 'apps/admin/lib/layer-media-inspection-worker.mjs');
  function inspectLocal(file, contentType, { timing = false, studio = false } = {}) {
    const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size;
    return new Promise((resolve, reject) => {
      const w = new Worker(worker, { workerData: { fd, size, contentType, limits: LAYER_INSPECTION_LIMITS, timing, studio },
        stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 } });
      w.stdout.resume(); w.stderr.resume();
      let message = null;
      const timer = setTimeout(() => void w.terminate(), 20_000);
      w.once('message', m => { message = m; });
      w.once('error', e => { message ??= { ok: false, code: `worker: ${e.message}` }; });
      w.once('exit', () => { clearTimeout(timer); fs.closeSync(fd); message?.ok ? resolve(message.value) : reject(new TalError(message?.code ?? 'inspection_failed')); });
    });
  }
  return { validateVideoMetadata, situationsForEvent, normalizeRecordedSpeech, normalizeMediaTiming, mediaTimingSpeechIdentity, mediaHeaderMatches,
    DEFAULT_DEALER_COMPOSITING, SPEECH_SLOT_IDS, bindSpeechSlotStandard, recordedTakeTakesSpeechSlot, speechSlotEventId, speechSlotStandard, inspectLocal,
    blobClient: () => studioRequire('@vercel/blob/client') };
}

/**
 * Rösten som gjorde tagningen: bakjournalens (bake_journal.json) senaste rad för filen med deklarationens sha256,
 * {provider, voiceId, modelId, language?, settings}, annars null.
 */
export function takeVoice(dir, name, videoSha256) {
  const file = path.join(dir, 'bake_journal.json');
  let rows = [];
  try { rows = fs.existsSync(file) ? readJson(file) : []; } catch { rows = []; }
  const row = Array.isArray(rows) ? rows.findLast(r => r?.file === name && r?.sha256 === videoSha256) : null;
  const v = row?.voice;
  return v && typeof v.voiceId === 'string' ? v : null;
}

/** Tagningarna i en speech-runpod-mapp: varje post i speech_declarations.json vars fil finns, med tagningens röst. */
export function takesInDir(dir) {
  const declFile = path.join(dir, 'speech_declarations.json');
  if (!fs.existsSync(declFile)) return [];
  return Object.entries(readJson(declFile)).filter(([name]) => fs.existsSync(path.join(dir, name)))
    .map(([name, declaration]) => ({ file: path.join(dir, name), declaration, voice: takeVoice(dir, name, declaration?.videoSha256) }));
}

/** Rösterna i bakjournalen per tagningens sha256 (senaste raden vinner), också för tagningar vars fil har skrivits över. */
export function journalVoices(dir) {
  let rows = [];
  try { rows = readJson(path.join(dir, 'bake_journal.json')); } catch { rows = []; }
  return new Map((Array.isArray(rows) ? rows : []).filter(r => typeof r?.sha256 === 'string' && typeof r.voice?.voiceId === 'string').map(r => [r.sha256, r.voice]));
}

/** Postens anteckning: talets text och, när den är känd, rösten (leverantör, röst-id och modell) som ursprungsuppgift. */
export function takeNotes(exactText, voice = null) {
  const rost = voice?.voiceId ? ` · röst ${voice.provider ?? 'elevenlabs'} ${voice.voiceId}${voice.modelId ? ` ${voice.modelId}` : ''}` : '';
  return `Bakat tal (ElevenLabs + MuseTalk, moving-gpu-worker)${rost}: "${exactText}"`.slice(0, 400);
}

/** Rösten i en anteckning som takeNotes skrev ({provider, voiceId, modelId?}); en äldre anteckning utan röst ger null. */
export function notesVoice(notes) {
  const m = /^Bakat tal \(ElevenLabs \+ MuseTalk, moving-gpu-worker\) · röst ([a-z0-9-]+) ([A-Za-z0-9_-]+)(?: ([A-Za-z0-9_.-]+))?: "/.exec(typeof notes === 'string' ? notes : '');
  return m ? { provider: m[1], voiceId: m[2], ...(m[3] ? { modelId: m[3] } : {}) } : null;
}

const uuidFrom = seed => { const h = sha256(seed); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };

/**
 * Lokala kontroller av en tagning (gratis, inget nät): MP4-huvudet, deklarationens sha256 och pending-status,
 * recorded-speech-kontraktet, mått, rutor, ljud och att Admins Mät speltid skulle godta spåren.
 */
export async function checkTake({ contracts: C, file, declaration, dealerId = declaration?.dealerId, voice = null }) {
  const bytes = fs.readFileSync(file), fileSha = sha256(bytes);
  if (!declaration) stop('tal_deklaration_saknas', `${path.basename(file)} har ingen deklaration`);
  if (dealerId !== declaration.dealerId) stop('tal_fel_dealer', `deklarationen gäller ${declaration.dealerId}, inte ${dealerId}`);
  if (!C.mediaHeaderMatches('video/mp4', bytes.subarray(0, 32))) stop('tal_inte_mp4', 'filhuvudet är inte MP4');
  if (declaration.videoSha256 !== fileSha) stop('tal_sha_avviker', `deklarationens videoSha256 ${short(declaration.videoSha256)} ≠ filens ${short(fileSha)}`);
  if (declaration.source?.status !== 'pending' || declaration.review?.status !== 'pending') stop('tal_inte_pending', 'deklarationen ska ha source och review "pending" (Admin godkänner tagningen vid Mät speltid)');
  const lineId = declaration.lineId;
  let speech;
  try { speech = C.normalizeRecordedSpeech(declaration, { dealerId, lineId, videoSha256: fileSha }); }
  catch (e) { stop('tal_deklaration_ogiltig', `deklarationen följer inte recorded-speech.mjs (${e.code ?? e.message})`); }
  if (speech.schemaVersion !== 2 || speech.sourceKind !== 'embedded-mp4-av') stop('tal_inte_bakad', 'bara bakade klipp (schemaVersion 2, embedded-mp4-av)');
  const eventId = [`speak.${lineId}`, 'speak.other'].find(id => C.situationsForEvent({ id }).includes(lineId));
  if (!eventId) stop('tal_inget_fack', `repliken ${lineId} har inget talfack`);
  const studioFacts = await C.inspectLocal(file, 'video/mp4', { studio: true }).catch(e => stop('tal_servern_nekar', `servern skulle neka filen (${e.code})`));
  const timing = await C.inspectLocal(file, 'video/mp4', { timing: true }).catch(e => stop('tal_speltid', `speltiden kan inte mätas (${e.code})`));
  const v = studioFacts.video ?? {};
  const local = { width: studioFacts.width, height: studioFacts.height, fps: v.fps, frames: v.frames, hasAudio: v.hasAudio, durationMs: v.durationMs };
  const problems = [];
  if (local.width !== 1080 || local.height !== 1920) problems.push(`${local.width}×${local.height}; dealerplanet är 1080×1920`);
  if (local.hasAudio !== true) problems.push('klippet saknar ljudspår');
  if (local.frames !== speech.frameCount || Math.abs((local.fps ?? 0) - speech.fps) > 1e-9) problems.push(`klippet har ${local.frames} rutor i ${local.fps} fps, deklarationen ${speech.frameCount} i ${speech.fps}`);
  // Samma beräkning som servern gör vid Mät speltid (inspectMediaTiming): spåren ska stämma med deklarationen.
  const identityHash = sha256(C.mediaTimingSpeechIdentity(speech));
  const simId = uuidFrom(`tal-upload-sim:${dealerId}:${fileSha}`);
  try {
    C.normalizeMediaTiming({ schemaVersion: 1, mediaId: simId, sha256: fileSha, size: bytes.length, recordedSpeechIdentitySha256: identityHash, ...timing },
      { mediaId: simId, sha256: fileSha, size: bytes.length, recordedSpeechIdentitySha256: identityHash, recordedSpeech: { ...speech } });
  } catch (e) { problems.push(`Mät speltid skulle neka klippet: spåren stämmer inte med deklarationen (${e.message.slice(0, 120)})`); }
  if (problems.length) stop('tal_lokala_kontroller', problems.join('; '));
  return { file, bytes, sha256: fileSha, declaration, speech, dealerId, lineId, eventId, local, identityHash, voice };
}

/** Admin-klienten: samma origin-, cookie- och sessionsregler som Admin i webbläsaren. Skriver bara med apply. */
export function createAdminClient({ origin = PRODUCTION_ORIGIN, apply = false, sessionCache = false, env = null, root = ROOT } = {}) {
  const jar = new Map();
  class HttpError extends Error {
    constructor(method, url, status, body) { super(`${method} ${new URL(url).pathname} → ${status} ${body?.code ?? body?.error ?? ''}`); this.status = status; this.body = body; this.code = body?.code ?? body?.error ?? null; }
  }
  // Admins API ligger på monteringen /admin-app/api sedan 2026-11-07. Före Vercel-deployen av adressbytet finns den
  // inte (webbens 404 utan JSON); då går klienten över till den gamla adressen /studio/api, som vercel.json fortsätter
  // att skriva om till Admin efter deployen (ingen omdirigering, så redirect: 'manual' håller). Adressen väljs en gång
  // per process med en sond på exakt /admin-app/api/health; ingen annan 404 byter adress.
  const API = '/admin-app/api', LEGACY_API = '/studio/api';
  let apiBase = null;
  async function resolveApiBase() {
    if (apiBase) return apiBase;
    const res = await fetch(`${origin}${API}/health`, { method: 'GET', redirect: 'manual', headers: { 'user-agent': UA, accept: 'application/json' } });
    const text = await res.text();
    let json = true; try { JSON.parse(text); } catch { json = false; }
    return (apiBase = res.status === 404 && !json ? LEGACY_API : API);
  }
  const address = (base, p) => (base !== API && p.startsWith(`${API}/`) ? base + p.slice(API.length) : p);
  async function request(method, p, json) {
    if (!apply && method !== 'GET' && p !== '/admin-app/api/auth/login') throw new TalError('tal_torrkorning', `intern spärr: ${method} ${p} i torrkörning`);
    const cookie = [...jar].map(([k, val]) => `${k}=${val}`).join('; ');
    const headers = { origin, referer: `${origin}/admin`, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'user-agent': UA, accept: 'application/json',
      ...(cookie ? { cookie } : {}), ...(json !== undefined ? { 'content-type': 'application/json' } : {}) };
    const url = `${origin}${address(await resolveApiBase(), p)}`;
    const res = await fetch(url, { method, redirect: 'manual', headers, ...(json !== undefined ? { body: JSON.stringify(json) } : {}) });
    for (const c of res.headers.getSetCookie?.() ?? []) { const [pair] = c.split(';'); const i = pair.indexOf('='); const k = pair.slice(0, i).trim(); const val = pair.slice(i + 1); if (val) jar.set(k, val); else jar.delete(k); }
    const text = await res.text();
    let body = null; try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 200) }; }
    if (res.status < 200 || res.status > 299) throw new HttpError(method, url, res.status, body);
    return body;
  }
  const get = p => request('GET', p);
  const post = (p, json) => request('POST', p, json);
  const put = (p, json) => request('PUT', p, json);
  const jwtExpiry = token => { try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).exp * 1000; } catch { return 0; } };
  let who = null;
  async function signIn() {
    if (who) return who;
    if (sessionCache && fs.existsSync(SESSION_FILE)) {
      try {
        const saved = readJson(SESSION_FILE);
        if (saved.origin === origin && jwtExpiry(saved.bo_jwt) > Date.now() + 3600_000) {
          jar.set('bo_jwt', saved.bo_jwt);
          await get('/admin-app/api/project');
          return (who = { username: saved.username, role: saved.role, cached: true });
        }
      } catch { jar.clear(); }
    }
    const values = env ?? readEnvLocal(root);
    if (!values.JAKOB_ADMIN_LOGIN_UN || !values.JAKOB_ADMIN_LOGIN_PW) stop('tal_inloggning_saknas', 'Admin-inloggningen (JAKOB_ADMIN_LOGIN_UN/_PW) saknas i .env.local');
    let body;
    try { body = await post('/admin-app/api/auth/login', { user: values.JAKOB_ADMIN_LOGIN_UN, pass: values.JAKOB_ADMIN_LOGIN_PW, returnTo: '/admin' }); }
    catch (e) { if (e.status === 429) stop('tal_inloggning_sparrad', 'inloggningen är spärrad (429). Vänta 15 minuter; --session-cache sparar inloggningen.'); throw e; }
    if (!body?.ok || !jar.has('bo_jwt')) stop('tal_inloggning_misslyckades', 'inloggningen gav ingen bo_jwt');
    if (sessionCache) {
      fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
      fs.writeFileSync(SESSION_FILE, JSON.stringify({ origin, bo_jwt: jar.get('bo_jwt'), username: body.username, role: body.role }), { mode: 0o600 });
    }
    return (who = { username: body.username, role: body.role, cached: false });
  }
  const live = list => list.filter(x => !x.deletion && !x.classification?.archived);
  return Object.freeze({ origin, apply, signIn, get, post, put, async videos() { return live((await get('/admin-app/api/videos')).videos ?? []); },
    async dealer(id) {
      const project = await get('/admin-app/api/project');
      return (project?.value?.dealers ?? project?.project?.dealers ?? project?.dealers ?? []).find(d => d.id === id) ?? null;
    } });
}

/** Nästa lediga takeId för repliken och språket när det deklarerade redan används: take-1 → take-<högsta + 1>. */
export function nextTakeId(takeId, used) {
  if (!used.includes(takeId)) return takeId;
  const n = Math.max(0, ...used.map(id => Number(/(\d+)$/.exec(id)?.[1] ?? 0))) + 1;
  return `${takeId.replace(/[-_]?\d+$/, '') || 'take'}-${n}`;
}

/**
 * Talfackens standard för godkända tagningar enligt talkedjans regel (speech-slot-bindings.mjs recordedTakeTakesSpeechSlot),
 * alla i en enda projektsparning: varje sparning byter projektets revision, och en ny revision avbryter pågående rörligt
 * tal för alla dealers (moving_speech_context_changed; granskningen av #1267). Läser projektet och registret, viker in
 * tagningarna i ordning (regeln prövas på projektet med de tidigare kopplingarna), sparar en gång med samma koppling som
 * Sätt som standard (PUT /admin-app/api/project, expectedRevision) och gör om alltihop om någon annan sparade samtidigt.
 * hold({ project, next, videos, outcome }) får hålla tillbaka kopplingar (tal-jobbet: ett språk vars standarder annars
 * skulle blanda röster); de svarar 'hålls'. Svarar Map videoId → 'satt' | 'redan' | 'behölls' | 'hålls'. Utan någon ny
 * koppling sparas inget.
 */
export async function bindTakeStandards({ client, contracts: C, dealerId, videoIds, hold = () => [], log = () => {}, receipt = () => {} }) {
  for (let attempt = 1; ; attempt += 1) {
    const project = (await client.get('/admin-app/api/project'))?.project;
    const videos = await client.videos();
    if (!project?.revision) stop('tal_standard_olasbar', 'projektet kunde inte läsas för standarden');
    const slot = videoId => {
      const take = videos.find(x => x.id === videoId);
      if (!take) stop('tal_standard_olasbar', `tagningen ${videoId} syns inte i registret`);
      return take.classification;
    };
    const fold = (held = new Set()) => {
      let next = project;
      const outcome = new Map();
      for (const videoId of videoIds) {
        const { eventId, situation } = slot(videoId);
        if (C.speechSlotStandard(next, dealerId, eventId, situation)?.videoGenerationId === videoId) outcome.set(videoId, 'redan');
        else if (!C.recordedTakeTakesSpeechSlot(next, videos, { dealerId, videoId })) outcome.set(videoId, 'behölls');
        else if (held.has(videoId)) outcome.set(videoId, 'hålls');
        else { next = C.bindSpeechSlotStandard(next, { dealerId, eventId, situation, videoId }); outcome.set(videoId, 'satt'); }
      }
      return { next, outcome };
    };
    let { next, outcome } = fold();
    const held = new Set(hold({ project, next, videos, outcome }) ?? []);
    if (held.size) ({ next, outcome } = fold(held));
    for (const [videoId, result] of outcome) {
      if (result === 'behölls') log(`  standarden i talfacket ${slot(videoId).situation} står kvar (en nyare tagning, ett annat språk eller ett klipp valt för hand)`);
    }
    const bound = [...outcome].filter(([, result]) => result === 'satt').map(([videoId]) => videoId);
    if (!bound.length) return outcome;
    try { await client.put('/admin-app/api/project', { project: next, expectedRevision: project.revision }); }
    catch (e) { if (e.status === 409 && attempt < 3) continue; throw e; }
    for (const videoId of bound) receipt('standard', { id: videoId, situation: slot(videoId).situation, projectRevision: project.revision, together: bound.length });
    log(`  → standard i talfacken ${bound.map(videoId => slot(videoId).situation).join(', ')} (en projektsparning)`);
    return outcome;
  }
}

/** En tagnings standard (bindTakeStandards med en tagning). Svarar 'satt', 'redan' eller 'behölls'. */
export async function bindTakeStandard({ client, contracts, dealerId, videoId, log = () => {}, receipt = () => {} }) {
  return (await bindTakeStandards({ client, contracts, dealerId, videoIds: [videoId], log, receipt })).get(videoId);
}

/**
 * En tagning till dealern: uppladdning (bara om samma bytes inte redan finns hos dealern), Mät speltid (servern godkänner
 * en ny bakad tagning automatiskt) och, med bind, talfackets standard (bindTakeStandard). Flera tagningar laddas upp med
 * bind false och kopplas sedan i en sparning (bindTakeStandards). Svarar
 * {id, status: 'uppladdad'|'fanns'|'torr', frames, source, review, standard: 'satt'|'redan'|'behölls'|'fel'|null}.
 */
export async function uploadTake({ client, contracts: C, take, bind = true, log = () => {}, receipt = () => {} }) {
  const { dealerId, lineId, eventId, sha256: fileSha, bytes, local } = take;
  let { speech, declaration } = take;
  const act = text => log(`  ${client.apply ? '→' : '→ skulle'} ${text}`);
  const dealer = await client.dealer(dealerId);
  if (!dealer) stop('tal_dealer_saknas', `dealern ${dealerId} finns inte i projektet`);
  let videos = await client.videos();
  const mine = videos.filter(x => x.classification?.dealerId === dealerId);
  const slot = mine.filter(x => x.classification?.eventId === eventId && (x.classification?.situation ?? '') === lineId);
  const takes = slot.filter(x => x.classification?.recordedSpeech?.language === speech.language);
  let record = videos.find(x => x.sha256 === fileSha && x.classification?.dealerId === dealerId && x.classification?.eventId === eventId) ?? null;
  const elsewhere = videos.find(x => x.sha256 === fileSha && x !== record);
  if (elsewhere) stop('tal_bytes_finns', `samma bytes finns redan som ${elsewhere.id} (${elsewhere.classification?.dealerId}/${elsewhere.classification?.eventId}); en video kan bara ha en användning`);
  // En ny körnings tagning (nya bytes) med ett takeId som redan används för repliken och språket får nästa nummer.
  const takeId = record ? speech.takeId : nextTakeId(speech.takeId, takes.map(x => x.classification.recordedSpeech.takeId));
  if (takeId !== speech.takeId) {
    log(`  ${speech.takeId} finns redan för ${lineId} på ${speech.language}; den nya tagningen heter ${takeId}`);
    declaration = { ...declaration, takeId };
    speech = C.normalizeRecordedSpeech(declaration, { dealerId, lineId, videoSha256: fileSha });
  }
  // Friläggningen följer dealerns befintliga klipp i samma fack (den tysta gesten), annars vilan.
  const sibling = slot.find(x => x.classification?.compositing) ?? mine.find(x => x.classification?.eventId === 'idle.ready' && x.classification?.compositing) ?? null;
  const classification = C.validateVideoMetadata({
    label: `${dealer.name ?? 'Dealer'} · ${lineId} ${speech.language} · ${speech.takeId} · ${short(fileSha)}`.slice(0, 120),
    notes: takeNotes(speech.exactText, take.voice),
    dealerId, kind: 'speech', eventId, situation: lineId, role: 'alternative', playback: 'once',
    compositing: structuredClone(sibling?.classification.compositing ?? C.DEFAULT_DEALER_COMPOSITING), recordedSpeech: declaration,
  }, { forWrite: true });
  receipt('remote', { dealerName: dealer.name ?? null, slotClips: slot.map(x => ({ id: x.id, sha256: x.sha256, silentGesture: Boolean(x.classification?.silentGesture) })), existing: record?.id ?? null, local });
  let status = record ? 'fanns' : client.apply ? 'uppladdad' : 'torr';
  if (record) log(`  finns redan: ${record.id} (ingen ny uppladdning)`);
  else {
    act(`ladda upp ${path.basename(take.file)} → croupier/media/dealers/${dealerId}/review/uploads/<id>/${short(fileSha)}….mp4 (alternativ, granskning pending)`);
    if (client.apply) {
      const grant = await client.post('/admin-app/api/videos/upload', { operation: 'prepare', sha256: fileSha, size: bytes.length, contentType: 'video/mp4', classification });
      if (grant.pathname !== `croupier/media/dealers/${dealerId}/review/uploads/${grant.id}/${fileSha}.mp4`) stop('tal_grant_sokvag', 'oväntad grant-sökväg');
      const { put } = C.blobClient();
      const stored = await put(grant.pathname, bytes, { access: 'private', token: grant.clientToken, contentType: 'video/mp4', multipart: bytes.length > 5 * 1024 * 1024 });
      if (stored.pathname !== grant.pathname) stop('tal_blob_mal', `Blob-målet avviker: ${stored.pathname}`);
      const done = await client.post('/admin-app/api/videos/upload', { operation: 'commit', ticket: grant.ticket });
      receipt('upload', { id: done.id, sha256: fileSha, duplicate: done.duplicate ?? false });
      videos = await client.videos();
      record = videos.find(x => x.id === done.id) ?? null;
      if (!record) stop('tal_syns_inte', 'klippet syns inte i inventariet efter commit');
    }
  }
  let frames = record?.mediaTiming?.video?.frameCount ?? null;
  if (record && !record.mediaTiming) {
    act('Mät speltid (källan blir verified-embedded-av och servern godkänner tagningen)');
    if (client.apply) {
      let res;
      for (let attempt = 1; ; attempt += 1) {
        try { res = await client.post('/admin-app/api/videos/measure-timing', { id: record.id, sha256: record.sha256, expectedRevision: record.revision }); break; }
        catch (e) { if (attempt < 10 && e.status === 503 && /busy/.test(e.code ?? '')) { await sleep(3000); continue; } throw e; }
      }
      frames = res.media?.mediaTiming?.video?.frameCount ?? null;
      receipt('timing', { id: record.id, frames, matchesLocal: frames === local.frames, source: res.media?.classification?.recordedSpeech?.source?.status ?? null });
      record = res.media ?? record;
    }
  }
  if (frames !== null && frames !== local.frames) stop('tal_speltid_avviker', `Admins speltid ${frames} rutor ≠ lokal mätning ${local.frames}`);
  const review = record?.classification?.recordedSpeech?.review?.status ?? 'pending';
  // Bara en godkänd tagning kan bli standard (publiceringen nekar en väntande). Före Admins deploy av automatiken väntar den.
  // En nekad projektsparning lämnar tagningen godkänd i Admin: standard 'fel', och den sätts för hand (Sätt som standard).
  let standard = null;
  if (bind && client.apply && record && review === 'approved') {
    try { standard = await bindTakeStandard({ client, contracts: C, dealerId, videoId: record.id, log, receipt }); }
    catch (e) { standard = 'fel'; log(`  standarden kunde inte sättas: ${e.code ?? e.status ?? ''} ${e.message}`); receipt('standard', { id: record.id, error: String(e.code ?? e.message).slice(0, 200) }); }
  }
  return { id: record?.id ?? null, status, frames, source: record?.classification?.recordedSpeech?.source?.status ?? null, review, standard };
}

/** Kvittot per tagning (jsonl) i kvittomappen. */
export function receiptWriter({ dir, mode, dealerId, lineId }) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `tal-upload-${stamp}-${dealerId}-${lineId}-${mode}.jsonl`);
  const write = (step, row) => fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), mode, step, dealerId, lineId, ...row })}\n`);
  write.file = file;
  return write;
}

async function main() {
  const { parseArgs } = await import('node:util');
  const { values } = parseArgs({ options: { apply: { type: 'boolean' }, 'dry-run': { type: 'boolean' }, clip: { type: 'string' }, decl: { type: 'string' }, dir: { type: 'string' },
    dealer: { type: 'string' }, origin: { type: 'string' }, 'session-cache': { type: 'boolean' }, 'forget-session': { type: 'boolean' }, kvitton: { type: 'string' } } });
  if (values['forget-session']) { fs.rmSync(SESSION_FILE, { force: true }); console.log('Sparad session raderad (om den fanns).'); return; }
  if (values.apply && values['dry-run']) stop('usage', 'välj --apply eller --dry-run');
  if (!values.clip === !values.dir) stop('usage', 'tal-upload.mjs --clip <mp4> [--decl <json>] | --dir <speech-runpod-mapp> [--dealer <id>] [--apply] [--session-cache] [--origin <https://…>]');
  const mode = values.apply ? 'apply' : 'dry-run';
  let entries;
  if (values.dir) entries = takesInDir(path.resolve(values.dir));
  else {
    const clip = path.resolve(values.clip), declFile = path.resolve(values.decl ?? path.join(path.dirname(clip), 'speech_declarations.json'));
    if (!fs.existsSync(clip)) stop('tal_klipp_saknas', `klippet saknas: ${clip}`);
    if (!fs.existsSync(declFile)) stop('tal_deklaration_saknas', `deklarationen saknas: ${declFile}`);
    const declaration = readJson(declFile)[path.basename(clip)];
    entries = [{ file: clip, declaration, voice: takeVoice(path.dirname(clip), path.basename(clip), declaration?.videoSha256) }];
  }
  if (!entries.length) stop('tal_inga_tagningar', 'inga tagningar med deklaration i mappen');
  // Bara https och inga uppgifter i adressen: inloggningen och bo_jwt får aldrig gå okrypterat (som tools/lobby-media-auto.mjs).
  const origin = values.origin ? httpsOrigin(values.origin) : PRODUCTION_ORIGIN;
  const contracts = await loadUploadContracts();
  const client = createAdminClient({ origin, apply: Boolean(values.apply), sessionCache: Boolean(values['session-cache']) });
  const me = await client.signIn();
  console.log(`Admin ${origin}: ${me.username} (${me.role})${me.cached ? ' · sparad session' : ''} · ${mode}`);
  let failed = 0;
  // Godkända tagningar per dealer; standarden kopplas efter uppladdningen, för alla i en projektsparning (bindTakeStandards).
  const approved = new Map();
  for (const entry of entries) {
    const dealerId = values.dealer ?? entry.declaration?.dealerId;
    try {
      const take = await checkTake({ contracts, file: entry.file, declaration: entry.declaration, dealerId, voice: entry.voice ?? null });
      const receipt = receiptWriter({ dir: path.resolve(values.kvitton ?? path.join(TAL_HOME, 'kvitton')), mode, dealerId, lineId: take.lineId });
      receipt('local', { file: take.file, sha256: take.sha256, size: take.bytes.length, local: take.local, eventId: take.eventId, language: take.speech.language, takeId: take.speech.takeId, exactText: take.speech.exactText });
      console.log(`${path.basename(take.file)} · ${take.speech.language} · ${take.lineId} · ${take.local.frames} rutor · sha ${short(take.sha256)}`);
      const result = await uploadTake({ client, contracts, take, bind: false, log: line => console.log(line), receipt });
      console.log(`  ${result.status}${result.id ? ` ${result.id}` : ''}; speltid ${result.frames ?? '–'} rutor; källa ${result.source ?? '–'}; granskning ${result.review}. Kvitto: ${receipt.file}`);
      if (client.apply && result.id && result.review === 'approved') approved.set(dealerId, [...(approved.get(dealerId) ?? []), { id: result.id, receipt }]);
    } catch (error) {
      failed += 1;
      console.error(`${path.basename(entry.file)}: FEL ${error.code ?? ''} ${error.message}`);
    }
  }
  for (const [dealerId, takes] of approved) {
    const receipts = new Map(takes.map(take => [take.id, take.receipt]));
    try {
      const outcome = await bindTakeStandards({ client, contracts, dealerId, videoIds: takes.map(take => take.id), log: line => console.log(line),
        receipt: (step, row) => receipts.get(row.id)?.(step, row) });
      console.log(`Standard för ${dealerId}: ${[...outcome].map(([id, result]) => `${id.slice(0, 8)} ${result}`).join(', ')}`);
    } catch (error) {
      failed += 1;
      console.error(`Standarden för ${dealerId} kunde inte sättas: ${error.code ?? error.status ?? ''} ${error.message}. Sätt som standard i Admin.`);
    }
  }
  console.log(`\n${values.apply ? 'KLART' : 'TORRKÖRNING KLAR (inget skrivet)'}: ${entries.length - failed} av ${entries.length}. Tagningarna godkänns automatiskt och blir standard`
    + ' i talfacken enligt talkedjans regel; spelborden får dem när spelbordet publiceras. Byt eller underkänn en tagning i Admin (dealerns Klipp → talfacket).');
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(`STOPP: ${error.code ?? ''} ${error.message}`); process.exit(2); });
}
