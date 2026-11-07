#!/usr/bin/env node
// Ny dealer från en Dealer Factory-leverans (ny-dealer/<källa>, förval robot) till produktionen, enbart via Admins HTTP-API
// (www.scoutgaming.tech) med en Admin-session. Bygger på vera-import.mjs: samma steg, kvitton, dry-run och sessionscache.
// Nytt jämfört med vera-import.mjs:
//   - vila: klippkartans beteendeklipp (clips med behaviour: true, filen i vila/) blir vanliga idle.ready-varianter i dealerns
//     vilopolicy (dealerIdlePolicies[].policy.variants, use "automatic" = Admins "Ibland · intervall"); klippkartans vila[0]
//     (grundvilan, bara andning) blir grundloop (base). vila/vila.json (valfri) sätter schema och beskrivning per fil.
//   - material: <källa>/material.json väljer bakgrund, loop, bord (och alternativa bord) med studions Använd-id
//     (material/koordinatutkast/<id>.json); filen hittas i material/<mapp>/ på manifestets sha256.
//   - bord: bordsgrafiken (roll table) blir miljöns enda tillåtna bord; placeringen (composition + blackjackTables-raden) läses ur
//     <källa>/placering-v3.json, annars ur bordets koordinatutkast (filmTemplate.mustSet + layouts), annars PAOW-mallen.
//   - bakgrund: bakgrund + loop blir miljöns bakgrund och bakgrundshändelse (background-animation-profile v3, zon = hela bilden).
//   - passning: --fit identity (förval) sparar fits [1,0,0]; --fit measure mäter som vera.
//   - spelbord: förval "Orbit" under bolaget jakobsspel (casual, sv).
//   - --validate: leveransen kontrolleras och simuleras utan nätverk och utan inloggning.
//
//   node robot-import.mjs --validate                       # inget nätverk: filer, manifest, sha256, mått, MP4-läsaren,
//                                                          #   klippkartans täckning mot kontraktet, simulering mot tomt projekt
//   node robot-import.mjs --validate --source vera --compare "receipts/2026-11-05T10-1*-apply.jsonl"   # regressionsprov
//   node robot-import.mjs                                  # = --dry-run utan inloggning: som --validate + motorns kapabilitet
//   node robot-import.mjs --dry-run --state-file <json>    # simulera mot ett sparat {project, videos, catalog?, forge?}
//   node robot-import.mjs --dry-run --prod --session-cache # EN inloggning (eller sparad session): läser produktionen, skriver inget
//   node robot-import.mjs --apply --steps dealers,clips,timing --session-cache
//   node robot-import.mjs --apply --all --session-cache    # alla skrivsteg i ordning (stannar vid första fel)
//
// Steg (ordning): dealers clips timing bindings fit materials lanes forge lobby operator rooms verify
//   bindings = landningar (PUT /admin-app/api/dealers/<id>/filmed-profile) + en projekt-PUT med grundloop och vilovarianter,
//              skoövergångar, givbanken och de tio tysta gesterna.
// Flaggor:
//   --source robot                              (mappen under ny-dealer; "vera" ger vera-import.mjs:s förval för regressionsprov)
//   --dealer-id robot --dealer-label Robot --lane robot-prov --lane-label "Robot · Orbit" --room Orbit
//   --operator-slug jakobsspel --operator-name Jakobsspel --language sv --limit casual
//   --bakgrund <id|mapp> --loop <id|mapp> --bord <id|mapp> --stol <id|mapp>   (ersätter valet i <källa>/material.json)
//   --placement <fil>|paow  --placement-variant <namn>    (placering-v3.json eller en bordskoordinatfil; paow = inbyggd mall)
//   --table <material-id>                       (ett befintligt bord i produktionen i stället för material.json:s bord)
//   --fit identity|measure --source-dir <mapp>  (leveransen på annan plats, för provkörning)
//   --template-lane <id>                        (miljö vars OpenClaw-läge och operatorAdjustable kopieras; förval: produktens förval)
//   --no-motion --no-forge-version --replace-lane --refit --max N
//   --session-cache --forget-session --state-file <json> --prod --no-network --compare <jsonl,…|glob>
//   --package-lanes a,b --login jakob|bootstrap --ffprobe <sökväg> --repo <sökväg>
// Hemligheter läses ur repots .env.local bara när en inloggning behövs och skrivs aldrig ut. Kvitton skrivs till receipts/.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const opt = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback; };
const ROOT = path.resolve(opt('repo', path.resolve(HERE, '../../../scoutgaming')));
const ORIGIN = 'https://www.scoutgaming.tech';
const ENGINE = 'https://croupier-v3.onrender.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 scoutgaming-robot-import';
const STEPS = ['dealers', 'clips', 'timing', 'bindings', 'fit', 'materials', 'lanes', 'forge', 'lobby', 'operator', 'rooms', 'verify'];
const SOURCE = opt('source', 'robot');
if (!/^[a-z][a-z0-9-]{0,39}$/.test(SOURCE)) die(`ogiltig --source ${SOURCE}`);
// Fröet för deterministiska id (requestId, idempotencyKey, versionId). För vera = vera-import.mjs:s frö.
const SCRIPT = `${SOURCE}-import`;
// --source-dir: leveransen på annan plats (provkörning); material/ och receipts/ ligger alltid bredvid skriptet.
const SRC = path.resolve(opt('source-dir', path.join(HERE, SOURCE)));
const EXPORT = path.join(SRC, 'admin_export');
const KLIPP = path.join(EXPORT, 'klipp');
const VILA_DIR = path.join(SRC, 'vila');
// Importens egna vilaval (schema och beskrivning per beteendeklipp): <källa>/vila.json, annars <källa>/vila/vila.json.
const VILA_FILE = path.resolve(opt('vila-file', fs.existsSync(path.join(SRC, 'vila.json')) ? path.join(SRC, 'vila.json') : path.join(VILA_DIR, 'vila.json')));
const GEST_DIR = path.join(SRC, 'gest');
const MATERIAL = path.join(HERE, 'material');
const FFPROBE = opt('ffprobe', process.env.FFPROBE ?? path.join(os.homedir(), 'AppData/Local/Programs/CroupierTestTools/ffmpeg-9.0.1-essentials_build/bin/ffprobe.exe'));
// Läses bara: Studios lokala material i repot (--repo; apps/studio/workspace/media/generated, gitignorerat), om filen
// med manifestets sha256 inte finns i material/.
const STUDIO_APP = path.join(ROOT, 'apps/studio');
const STUDIO_WORKSPACE = path.join(STUDIO_APP, 'workspace/media/generated');
// Samma sessionsfil som vera-import.mjs: en sparad Admin-session räcker för båda skripten (färre inloggningar, spärr 429).
const SESSION_FILE = path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), 'scoutgaming-vera-import', 'session.json');

// ---------- källor och förval ----------
const titleCase = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const SOURCES = {
  // vera-import.mjs:s förval och materialmappar, för regressionsprovet (--source vera).
  vera: { dealerId: 'vera-v1', label: 'Vera', lane: 'vera-prov', laneLabel: 'Vera · Lounge', room: 'Vera', fit: 'measure',
    materials: {
      bg: { dir: '07-bakgrund-vera-lounge-v2-tomt-golv-seed3322', label: 'Vera · Lounge v2 (V3, tomt golv)' },
      loop: { dir: '08-loop-vera-lounge-v2', label: 'Vera · Lounge v2 · rörelseklipp' },
      chair: { dir: '02-stol-vera-chair-v1', label: 'Vera · stol v1 (V3)' },
    } },
};
const PRESET = SOURCES[SOURCE] ?? { dealerId: SOURCE, label: titleCase(SOURCE), lane: `${SOURCE}-prov`, laneLabel: `${titleCase(SOURCE)} · Orbit`, room: 'Orbit', materialPrefix: '1x' };

// ---------- argument ----------
const steps = argv.flatMap((a, i) => (a === '--step' ? [argv[i + 1]] : a === '--steps' ? String(argv[i + 1] ?? '').split(',') : [])).filter(Boolean);
const VALIDATE = flag('validate') || flag('offline');
const APPLY = flag('apply') && !flag('dry-run') && !VALIDATE;
const MODE = VALIDATE ? 'validate' : APPLY ? 'apply' : 'dry-run';
if (flag('forget-session')) { fs.rmSync(SESSION_FILE, { force: true }); console.log('Sparad session raderad (om den fanns).'); process.exit(0); }
if (flag('apply') && VALIDATE) die('--apply och --validate går inte att kombinera');
if (flag('apply') && !flag('all') && !steps.length) die('--apply kräver --step <namn>, --steps a,b eller --all');
for (const s of steps) if (!STEPS.includes(s)) die(`okänt steg ${s}; finns: ${STEPS.join(' ')}`);
const RUN_STEPS = APPLY ? (flag('all') ? STEPS : STEPS.filter((s) => steps.includes(s))) : [];
const MAX = Number(opt('max', 'Infinity'));
const D = { id: opt('dealer-id', PRESET.dealerId), label: opt('dealer-label', PRESET.label), lane: opt('lane', PRESET.lane), laneLabel: opt('lane-label', PRESET.laneLabel), room: opt('room', PRESET.room) };
const CFG = {
  operatorSlug: opt('operator-slug', 'jakobsspel'), operatorName: opt('operator-name', 'Jakobsspel'),
  gameConfig: { language: opt('language', 'sv'), limitPreset: opt('limit', 'casual') },
  templateLane: opt('template-lane', null), table: opt('table', null),
  placement: opt('placement', null), placementVariant: opt('placement-variant', null),
  motion: !flag('no-motion'), forgeVersion: !flag('no-forge-version'),
};

// ---------- repots kontrakt (samma kod som servern och spelklienten kör) ----------
const repo = (p) => pathToFileURL(path.join(ROOT, p)).href;
const { canonicalStudioJson } = await import(repo('packages/studio-registry/server/document-contract.mjs'));
const { addDealer, validateProject, createEmptyProject, defaultPresentationLane } = await import(repo('packages/presentation/contracts/studio-model.mjs'));
const { isActiveDealerId } = await import(repo('packages/presentation/contracts/dealer-identity.mjs'));
const { validateVideoMetadata } = await import(repo('packages/presentation/contracts/video-intake.mjs'));
const { DEFAULT_DEALER_COMPOSITING } = await import(repo('packages/presentation/contracts/dealer-compositing.mjs'));
const { clipFitEligible } = await import(repo('packages/presentation/contracts/clip-fit-status.mjs'));
const { validateDealerSourceFit } = await import(repo('packages/presentation/contracts/dealer-source-fit.mjs'));
const { ownDealerIdle } = await import(repo('packages/presentation/runtime/registered-idle.mjs'));
const { createRegisteredIdlePolicy, registeredIdleInventory } = await import(repo('packages/presentation/runtime/registered-idle-policy.mjs'));
const { validateIdlePolicy, idleShareEstimate, MAX_IDLE_VARIANTS } = await import(repo('packages/presentation/runtime/idle-policy.mjs'));
const { createLiveIdleController } = await import(repo('packages/presentation/runtime/live-idle.mjs'));
const { bindNativeFilmedBank, nativeFilmedBankState, filmedTakePlacement } = await import(repo('packages/presentation/contracts/filmed-bank-bindings.mjs'));
const { bindSpeechSlotStandard, speechSlotStandard } = await import(repo('packages/presentation/contracts/speech-slot-bindings.mjs'));
const { NATIVE_ROOM_SPEECH_SLOTS } = await import(repo('packages/presentation/contracts/native-room-game-budget.mjs'));
const { importedFilmedProfile } = await import(repo('apps/admin/lib/dealers/dealer-filmed-profile.mjs'));
const { dealerClipMap } = await import(repo('apps/admin/lib/dealers/dealer-clip-map.mjs'));
const { LAYER_INSPECTION_LIMITS } = await import(repo('apps/admin/lib/layer-media-inspection.mjs'));
const { normalizeMediaTiming } = await import(repo('packages/presentation/contracts/media-timing.mjs'));
const { mediaHeaderMatches } = await import(repo('packages/shared/media-file-types.mjs'));
const { parseClipFilename } = await import(repo('packages/presentation/contracts/clip-naming.mjs'));
const { validateMediaStandardV3, checkMediaStandardV3 } = await import(repo('packages/presentation/contracts/media-standard-v3.mjs'));
const { validateLayerAsset, layerAssetPath, MAX_LAYER_ASSET_BYTES } = await import(repo('packages/presentation/contracts/layer-asset-contract.mjs'));
const { validateBackgroundExperience } = await import(repo('packages/presentation/contracts/background-experience.mjs'));
const { normalizeBackgroundAnimationProfile, BACKGROUND_ANIMATION_PROFILE_VERSION } = await import(repo('packages/presentation/contracts/background-animation-profile.mjs'));
const { validateCompositionSettings } = await import(repo('packages/presentation/contracts/composition-settings.mjs'));
const { validateRoomGameConfig } = await import(repo('packages/presentation/contracts/room-game-config.mjs'));
const { validateStudioMaterial } = await import(repo('apps/admin/lib/dealers/studio-material-versions.mjs'));
const { DEFERRED_SEED_EVENT_IDS } = await import(repo('packages/presentation/contracts/seed-events.mjs'));
const { SCENE_TRANSITION_COMPOSITING, SCENE_TRANSITION_PLANE, isSceneTransitionEvent } = await import(repo('packages/presentation/contracts/scene-transitions.mjs'));
const PACKAGE = { ...(await import(repo('packages/presentation/server/frozen-presentation-capture.mjs'))), ...(await import(repo('packages/presentation/server/presentation-package.mjs'))) };
const studioRequire = createRequire(path.join(ROOT, 'apps/admin/package.json'));
const sharp = studioRequire('sharp');
const INSPECTION_WORKER = path.join(ROOT, 'apps/admin/lib/layer-media-inspection-worker.mjs');

// Inloggningen läses först när den behövs (aldrig i --validate eller en dry-run utan --prod).
function credentials() {
  const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split(/\r?\n/)
    .map((l) => l.match(/^([A-Za-z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^"|"$/g, '')]));
  return opt('login', 'jakob') === 'bootstrap'
    ? { user: env.CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER, pass: env.CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD }
    : { user: env.JAKOB_ADMIN_LOGIN_UN, pass: env.JAKOB_ADMIN_LOGIN_PW };
}

// ---------- hjälp ----------
function die(msg, code = 2) { console.error(`STOPP: ${msg}`); process.exit(code); }
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const same = (a, b) => canonicalStudioJson(a ?? null) === canonicalStudioJson(b ?? null);
const clone = (v) => structuredClone(v);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const SHA = /^[a-f0-9]{64}$/;
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
fs.mkdirSync(path.join(HERE, 'receipts'), { recursive: true });
const RECEIPT = path.join(HERE, 'receipts', `${stamp}-${SOURCE}-${MODE}.jsonl`);
const receipt = (row) => fs.appendFileSync(RECEIPT, `${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`);
const log = (...a) => console.log(...a);
// Deterministiska UUID (version 5, variant 8): samma underlag ger samma id vid omkörning (requestId, idempotencyKey).
const uuidFrom = (seed) => { const h = sha256(seed); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const withoutMediaId = (t) => { if (!t) return t; const { mediaId, ...rest } = t; return rest; };
const rel = (file) => path.relative(HERE, file).replaceAll('\\', '/');
const round6 = (n) => Math.round(n * 1e6) / 1e6;

class HttpError extends Error {
  constructor(method, url, status, body) { super(`${method} ${new URL(url).pathname} → ${status} ${body?.code ?? body?.error ?? ''}`); this.status = status; this.body = body; this.code = body?.code ?? body?.error ?? null; }
}

// ---------- Admin-klient (webbläsarlika headers; kakan hålls i minnet, sparas bara med --session-cache) ----------
class Admin {
  constructor(origin) { this.origin = origin; this.jar = new Map(); }
  headers(extra = {}) {
    const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    return { origin: this.origin, referer: `${this.origin}/admin`, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors',
      'user-agent': UA, accept: 'application/json', ...(cookie ? { cookie } : {}), ...extra };
  }
  keep(res) { for (const c of res.headers.getSetCookie?.() ?? []) { const [pair] = c.split(';'); const i = pair.indexOf('='); const k = pair.slice(0, i).trim(); const v = pair.slice(i + 1); if (v) this.jar.set(k, v); else this.jar.delete(k); } }
  async request(method, p, { json, form, ok = [200] } = {}) {
    const url = p.startsWith('http') ? p : `${this.origin}${p}`;
    const init = { method, redirect: 'manual', headers: this.headers(json !== undefined ? { 'content-type': 'application/json' } : {}) };
    if (json !== undefined) init.body = JSON.stringify(json);
    if (form) init.body = form;
    const res = await fetch(url, init);
    this.keep(res);
    const text = await res.text();
    let body = null; try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 200) }; }
    if (!ok.includes(res.status)) throw new HttpError(method, url, res.status, body);
    return body;
  }
  get(p, o) { return this.request('GET', p, o); }
  post(p, json, o) { return this.request('POST', p, { ...o, json }); }
  put(p, json, o) { return this.request('PUT', p, { ...o, json }); }
  async login({ user, pass }) {
    if (!user || !pass) die('Admin-inloggningen saknas i .env.local');
    let body;
    try { body = await this.post('/admin-app/api/auth/login', { user, pass, returnTo: '/admin' }); }
    catch (e) { if (e.status === 429) die('inloggningen är spärrad (429, Retry-After 900 s). Vänta 15 minuter och kör igen; --session-cache sparar inloggningar.', 3); throw e; }
    if (!body?.ok || !this.jar.has('bo_jwt')) die('inloggningen gav ingen bo_jwt');
    return { username: body.username, role: body.role };
  }
}
const admin = new Admin(ORIGIN);
const jwtExpiry = (token) => { try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).exp * 1000; } catch { return 0; } };
async function signIn() {
  if (flag('session-cache') && fs.existsSync(SESSION_FILE)) {
    try {
      const saved = readJson(SESSION_FILE);
      if (saved.origin === ORIGIN && jwtExpiry(saved.bo_jwt) > Date.now() + 3600_000) {
        admin.jar.set('bo_jwt', saved.bo_jwt);
        await admin.get('/admin-app/api/project');
        return { username: saved.username, role: saved.role, cached: true };
      }
    } catch { admin.jar.clear(); }
  }
  const who = await admin.login(credentials());
  if (flag('session-cache')) {
    fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
    fs.writeFileSync(SESSION_FILE, JSON.stringify({ origin: ORIGIN, bo_jwt: admin.jar.get('bo_jwt'), username: who.username, role: who.role }), { mode: 0o600 });
  }
  return who;
}

// ---------- leveransens underlag ----------
const LOCAL = { problems: [], warnings: [], files: new Map(), materials: new Map(), profile: null, experience: null, placement: null, coverage: null, vila: null };
const problem = (area, message) => LOCAL.problems.push({ area, message });
const warning = (area, message) => LOCAL.warnings.push({ area, message });
function readDelivery(file, area) {
  if (!fs.existsSync(file)) { problem(area, `${rel(file)} saknas`); return null; }
  try { return readJson(file); } catch (e) { problem(area, `${rel(file)} är inte giltig JSON (${e.message.slice(0, 120)})`); return null; }
}
function printProblems() {
  log(`\nLokalt: ${LOCAL.problems.length} problem, ${LOCAL.warnings.length} varningar.`);
  for (const p of LOCAL.problems) log(`  PROBLEM [${p.area}] ${p.message}`);
  for (const w of LOCAL.warnings) log(`  varning [${w.area}] ${w.message}`);
}

log(`${SCRIPT} ${APPLY ? `APPLY ${RUN_STEPS.join(',')}` : MODE.toUpperCase()} · källa ${rel(SRC)} · dealer ${D.id} · kvitto ${rel(RECEIPT)}`);
if (!fs.existsSync(SRC)) problem('dealer', `leveransmappen ${rel(SRC)} saknas`);
const PROFILE_FILE = path.join(EXPORT, 'filmed_profile.json');
const KK_READ = readDelivery(path.join(SRC, 'klippkarta.json'), 'clips');
const PROFILE_READ = readDelivery(PROFILE_FILE, 'profile');
// Utan klippkarta och profil (dealern ännu inte levererad) kontrolleras bara material och placering.
const DELIVERY = Boolean(KK_READ && PROFILE_READ);
const KK = KK_READ ?? { dealer: SOURCE, adminDealerId: SOURCE, profileId: null, derivedFrom: null, clips: [], speechSlots: [], gesture: null };
const FACTORY_PROFILE = PROFILE_READ ?? { id: null, plane: { width: 1080, height: 1920, fps: 24 }, positions: {}, takes: [] };
const DEALER_MANIFEST = fs.existsSync(path.join(SRC, 'dealer_manifest.json')) ? readDelivery(path.join(SRC, 'dealer_manifest.json'), 'clips') : null;
const FACTORY_VERSION = String(DEALER_MANIFEST?.tool ?? '').match(/(\d+\.\d+\.\d+)/)?.[1] ?? '?';
const NOTES = `Dealer Factory v${FACTORY_VERSION}, profil ${KK.profileId}. Ingen visuell acceptans.`;
const FACTORY_PREFIX = new RegExp(`^${String(KK.dealer ?? SOURCE).replace(/[^a-z0-9-]/gi, '')}_`);
const clipName = (file) => file.replace(FACTORY_PREFIX, '').replace(/\.mp4$/, '');
function clipClassification(c) {
  const kind = c.kind === 'transition' ? 'action' : c.kind;
  // Dealer kommer in / går ut (v46, transition.scene) är ett helscensklipp: alltid opakt och utan poskedja
  // (video-intake.mjs). Klippkartans TOM → VILA / VILA → TOM är ingen pose i produkten och skickas inte med.
  const scene = isSceneTransitionEvent(c.eventId);
  return { label: `${D.label} · ${clipName(c.file)} · ${c.sha256.slice(0, 8)}`, notes: NOTES, dealerId: D.id, kind, eventId: c.eventId,
    situation: c.situation ?? '', role: ['i', 'v', 'iv'].includes(c.variant) ? 'alternative' : 'standard', playback: 'once',
    compositing: scene ? { ...SCENE_TRANSITION_COMPOSITING } : { ...DEFAULT_DEALER_COMPOSITING }, ...(kind === 'action' && !scene ? { startPose: c.startPose, endPose: c.endPose } : {}) };
}

// Vila. Grundloopen = klippkartans vila[0] (Dealer Factory: VILA-loopen, bara andning). Beteendeklippen = klippkartans clips med
// behaviour: true (filen i <folder>/, V3-manifestet i v3Manifest, listade i behaviours) och blir vanliga idle.ready-varianter.
// vila/vila.json (valfri) sätter per fil description, use och automatic, kan peka ut en annan grundloop (base) och lägga till klipp
// som inte står i klippkartan (då med sha256, size och frames).
// Admins förval för "Ibland · intervall" (studio-policy-panel.tsx): i snitt var 25:e s ± 5 s, minst 15 s paus, högst 3 per minut.
const ADMIN_AUTOMATIC = Object.freeze({ averageEveryMs: 25000, jitterMs: 5000, cooldownMs: 15000, maxPerMinute: 3 });
const VILA_USES = ['automatic', 'manual', 'openclaw'];
const isBehaviour = (c) => c?.behaviour === true;
const clipFile = (c) => path.join(c.folder ? path.join(SRC, c.folder) : KLIPP, c.file);
// "robot_vila_kliar-huvud_01.mp4" → "kliar huvud": beteendets ord som beskrivning när vila.json inte anger någon.
const behaviourWords = (file) => clipName(file).replace(/^(?:vila|idle)_/, '').replace(/_\d+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 80);
function vilaItem({ file, fullPath, sha256, size, frames, role, row = {}, at, v3Manifest = null }) {
  const use = role === 'variant' ? (row.use ?? 'automatic') : null;
  if (role === 'variant' && !VILA_USES.includes(use)) problem('vila', `${at}: use ${use}; skriptet binder automatic, manual eller openclaw ("rules" kräver villkor, sätt det i Admin)`);
  const description = String(row.description ?? (role === 'variant' ? behaviourWords(file) : '')).trim();
  if (description.length > 80 || /[\u0000-\u001f\u007f-\u009f]/.test(description)) problem('vila', `${at}: description högst 80 tecken utan kontrolltecken`);
  if (role === 'variant' && use === 'openclaw' && !description) problem('vila', `${at}: OpenClaw kräver en description`);
  const automatic = use === 'automatic' ? { ...ADMIN_AUTOMATIC, ...(row.automatic ?? {}) } : null;
  if (row.automatic !== undefined && use !== 'automatic') warning('vila', `${at}: automatic gäller bara use "automatic" och läses inte`);
  for (const key of ['startPose', 'endPose']) if (row[key] !== undefined && row[key] !== 'VILA') problem('vila', `${at}: ${key} ska vara VILA (klippet börjar och slutar i grundvilan)`);
  const parsed = parseClipFilename(file);
  if (parsed.slotId !== 'idle.ready/') warning('vila', `${file}: filnamnet föreslår ${parsed.slotId ?? (parsed.slotIds.join('|') || 'inget fack')} i Admin; använd <dealer>_vila_<beteende>_NN.mp4`);
  const sha = SHA.test(sha256 ?? '') ? sha256 : '0'.repeat(64);
  return { key: `vila:${file}`, file: fullPath, sha256: sha, size, frames, fps: 24, slotId: 'idle.ready/', variant: null, vila: role, use, automatic, description, v3Manifest,
    classification: { label: `${D.label} · ${clipName(file)} · ${sha.slice(0, 8)}`.slice(0, 120),
      notes: `${NOTES}${description ? ` Vila: ${description}` : ''}`.slice(0, 1500), dealerId: D.id, kind: 'idle', eventId: 'idle.ready',
      situation: '', role: role === 'base' ? 'standard' : 'alternative', playback: 'once', compositing: { ...DEFAULT_DEALER_COMPOSITING } } };
}
function readVila() {
  const files = fs.existsSync(VILA_DIR) ? fs.readdirSync(VILA_DIR).filter((f) => f.toLowerCase().endsWith('.mp4')) : [];
  const out = { manifest: null, base: [], overrides: new Map(), extra: [], files };
  if (!fs.existsSync(VILA_FILE)) return out;
  const doc = readDelivery(VILA_FILE, 'vila');
  if (!doc) return out;
  out.manifest = doc;
  if (doc.schemaVersion !== 1) problem('vila', 'vila.json: schemaVersion ska vara 1');
  for (const key of Object.keys(doc)) if (!['schemaVersion', 'dealer', 'base', 'variants', 'note'].includes(key)) warning('vila', `vila.json: okänt fält ${key} läses inte`);
  if (doc.dealer !== undefined && doc.dealer !== KK.dealer) warning('vila', `vila.json: dealer "${doc.dealer}", klippkartans "${KK.dealer}"`);
  if (doc.variants !== undefined && !Array.isArray(doc.variants)) { problem('vila', 'vila.json: variants ska vara en lista'); return out; }
  const allowed = ['file', 'weight', 'sha256', 'size', 'frames', 'fps', 'width', 'height', 'hasAudio', 'startPose', 'endPose', 'description', 'use', 'automatic'];
  const inKK = new Map(KK.clips.map((c) => [c.file, c]));
  const check = (row, at) => {
    if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.file !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.mp4$/.test(row.file)) { problem('vila', `vila.json ${at}: ett objekt med file (MP4-filnamn utan mappar)`); return false; }
    for (const key of Object.keys(row)) if (!allowed.includes(key)) warning('vila', `vila.json ${at}: okänt fält ${key} läses inte`);
    if (row.fps !== undefined && row.fps !== 24) problem('vila', `vila.json ${at}: fps ${row.fps}, kräver 24`);
    if (row.hasAudio !== undefined && row.hasAudio !== false) problem('vila', `vila.json ${at}: hasAudio ska vara false`);
    const clip = inKK.get(row.file);
    if (clip) {
      if (clip.eventId !== 'idle.ready') { problem('vila', `vila.json ${at}: ${row.file} är inget idle.ready-klipp i klippkartan`); return false; }
      for (const key of ['sha256', 'size', 'frames']) if (row[key] !== undefined && row[key] !== clip[key]) problem('vila', `vila.json ${at}: ${key} avviker från klippkartan`);
    } else {
      if (!SHA.test(row.sha256 ?? '')) problem('vila', `vila.json ${at}: sha256 saknas (${row.file} står inte i klippkartan)`);
      if (!Number.isSafeInteger(row.size) || row.size < 16) problem('vila', `vila.json ${at}: size (byte) saknas`);
      if (!Number.isSafeInteger(row.frames) || row.frames < 5) problem('vila', `vila.json ${at}: frames saknas (minst 5 rutor = 0,2 s)`);
    }
    return true;
  };
  // base: ett objekt eller en lista med 1–4 grundloopar {file, weight}; den första är fackets standard (line.baselineVariantId).
  const baseRows = Array.isArray(doc.base) ? doc.base : doc.base ? [doc.base] : [];
  out.base = baseRows.filter((row, i) => check(row, `base[${i}]`));
  if (out.base.length > 4) problem('vila', 'vila.json: base tar 1–4 grundloopar (idle-policy.mjs)');
  const weights = out.base.map((row) => row.weight);
  if (weights.some((w) => w !== undefined && (!Number.isInteger(w) || w < 1 || w > 100))) problem('vila', 'vila.json: base[].weight ska vara ett heltal 1–100');
  if (weights.every((w) => w !== undefined) && weights.length && weights.reduce((a, b) => a + b, 0) !== 100) problem('vila', 'vila.json: base[].weight ska summera till 100');
  for (const [i, row] of (doc.variants ?? []).entries()) {
    if (!check(row, `variants[${i}]`)) continue;
    if (out.base.some((b) => b.file === row.file)) { problem('vila', `vila.json: ${row.file} står både i base och variants`); continue; }
    if (inKK.has(row.file)) out.overrides.set(row.file, row); else out.extra.push(row);
  }
  return out;
}
const VILA = readVila();
LOCAL.vila = VILA;
// Klippkartans roll (VIDEO-sessionen, bekräftad mot produkten): "standard" = grundloop (policy.base[]), "variant" = idle-variant
// (policy.variants[]). Utan role räknas behaviour: true som variant.
const isVariantClip = (c) => c.role === 'variant' || (c.role === undefined && isBehaviour(c));
const IDLE_CLIPS = KK.clips.filter((c) => c.eventId === 'idle.ready');
const BEHAVIOURS = IDLE_CLIPS.filter(isVariantClip);
for (const listed of Array.isArray(KK.behaviours) ? KK.behaviours : []) if (!KK.clips.some((c) => `${c.folder ?? 'admin_export/klipp'}/${c.file}` === listed && isBehaviour(c))) problem('vila', `klippkartans behaviours nämner ${listed}, men inget clips-objekt med behaviour: true har den filen`);
for (const c of IDLE_CLIPS) {
  if (c.kind !== 'idle' || (c.situation ?? '') !== '') problem('vila', `${c.file}: idle.ready-klipp ska vara kind idle utan situation`);
  if (c.role !== undefined && !['standard', 'variant'].includes(c.role)) problem('vila', `${c.file}: role ${c.role}, väntat standard eller variant`);
  if (c.startPose !== 'VILA' || c.endPose !== 'VILA') problem('vila', `${c.file}: vilo-klippet ska börja och sluta i VILA (står ${c.startPose} → ${c.endPose})`);
}

// Planerade klipp: grundlooparna först (den första ger dealerns ram), sedan klippkartan, vilovarianterna och gesterna.
const kkPlan = (c) => ({ key: `clip:${c.file}`, file: clipFile(c), sha256: c.sha256, size: c.size, frames: c.frames, fps: c.fps,
  slotId: c.slotId, variant: c.variant ?? null, v3Manifest: c.v3Manifest ?? null, classification: clipClassification(c),
  ...(isSceneTransitionEvent(c.eventId) ? { fullScene: true } : {}) });
// Helscen (v46) binds bara som det opaka helscensklippet 1920×1080 med inbakad miljö. Klippkartans dealerplansversion
// (fullScene: false, 1080×1920 grön) är källan till det; laddas den upp ritas den grön över hela spelbilden. Den hoppas över.
const fullSceneClip = (c) => c.fullScene === true && c.width === SCENE_TRANSITION_PLANE.width && c.height === SCENE_TRANSITION_PLANE.height;
for (const c of KK.clips) if (isSceneTransitionEvent(c.eventId) && !fullSceneClip(c)) warning('clips', `${c.file}: dealerplansversion (${c.width}×${c.height}, fullScene ${c.fullScene}); facket ${c.slotId} tar bara helscensklippet ${SCENE_TRANSITION_PLANE.width}×${SCENE_TRANSITION_PLANE.height} med inbakad miljö och laddas inte upp`);
const KK_PLANNED = KK.clips.filter((c) => c.eventId !== 'idle.ready' && (!isSceneTransitionEvent(c.eventId) || fullSceneClip(c))).map(kkPlan);
const basePlan = (c, row = {}, weight) => ({ ...(c && !c.folder ? kkPlan(c) : vilaItem({ file: row.file ?? c.file, fullPath: c ? clipFile(c) : path.join(VILA_DIR, row.file),
  sha256: c?.sha256 ?? row.sha256, size: c?.size ?? row.size, frames: c?.frames ?? row.frames, role: 'base', row, at: `base ${row.file ?? c.file}`, v3Manifest: c?.v3Manifest ?? null })), vila: 'base', weight });
let BASES = [];
if (VILA.base.length) {
  const given = VILA.base.map((row) => row.weight), split = Math.floor(100 / VILA.base.length);
  BASES = VILA.base.map((row, i) => basePlan(KK.clips.find((c) => c.file === row.file) ?? null, row,
    given.every((w) => w !== undefined) ? row.weight : i === 0 ? 100 - split * (VILA.base.length - 1) : split));
} else {
  const standard = IDLE_CLIPS.filter((c) => !isVariantClip(c));
  const named = Array.isArray(KK.vila) && KK.vila[0] ? standard.find((c) => c.file === KK.vila[0]) : null;
  if (DELIVERY && Array.isArray(KK.vila) && KK.vila[0] && !named) problem('clips', `klippkartans vila[0] ${KK.vila[0]} finns inte bland grundloopskandidaterna (role standard)`);
  if (DELIVERY && !named && standard.length !== 1) problem('clips', `klippkartan har ${standard.length} grundloopskandidater; ange vila[0] eller base i vila.json`);
  const chosen = named ?? (standard.length === 1 ? standard[0] : null);
  if (chosen) BASES = [basePlan(chosen, {}, 100)];
}
const IDLE = BASES[0] ?? null;
const baseFiles = new Set(BASES.map((p) => path.basename(p.file)));
const VARIANT_ITEMS = [
  ...BEHAVIOURS.filter((c) => !baseFiles.has(c.file)).map((c) => vilaItem({ file: c.file, fullPath: clipFile(c), sha256: c.sha256, size: c.size, frames: c.frames, role: 'variant',
    row: VILA.overrides.get(c.file) ?? {}, at: c.file, v3Manifest: c.v3Manifest ?? null })),
  ...VILA.extra.map((row) => vilaItem({ file: row.file, fullPath: path.join(VILA_DIR, row.file), sha256: row.sha256, size: row.size, frames: row.frames, role: 'variant', row, at: `vila.json ${row.file}` })),
];
for (const c of IDLE_CLIPS) if (!baseFiles.has(c.file) && !isVariantClip(c)) warning('vila', `${c.file} (role standard) är inte vald som grundloop; det laddas inte upp`);
for (const [file, row] of VILA.overrides) if (baseFiles.has(file) || !BEHAVIOURS.some((c) => c.file === file)) warning('vila', `vila.json variants: ${file} är ingen variant i klippkartan; raden läses inte${row ? '' : ''}`);
{
  const seen = new Map();
  for (const p of [...BASES, ...VARIANT_ITEMS]) {
    if (seen.has(p.sha256)) problem('vila', `${path.basename(p.file)} har samma sha256 som ${seen.get(p.sha256)}`);
    seen.set(p.sha256, path.basename(p.file));
  }
  if (VARIANT_ITEMS.length > MAX_IDLE_VARIANTS) problem('vila', `högst ${MAX_IDLE_VARIANTS} beteendeklipp i en vilopolicy (idle-policy.mjs)`);
  const planned = new Set([...BASES, ...VARIANT_ITEMS].map((p) => path.resolve(p.file)));
  for (const f of VILA.files) if (!planned.has(path.resolve(VILA_DIR, f))) warning('vila', `vila/${f} står varken i klippkartan eller i vila.json och laddas inte upp`);
}
const PLANNED = [
  ...BASES,
  ...KK_PLANNED,
  ...VARIANT_ITEMS,
  ...KK.speechSlots.map((s) => ({ key: `speech:${s.slotId}`, file: path.join(GEST_DIR, s.file), sha256: s.sha256, size: KK.gesture.size, frames: KK.gesture.frames, fps: KK.gesture.fps,
    slotId: s.slotId, gesture: true, source: s, classification: { label: `${D.label} · tyst gest · ${s.situation}`, notes: (s.classification?.notes ?? '').slice(0, 300), dealerId: D.id,
      kind: 'speech', eventId: s.eventId, situation: s.situation, role: 'standard', playback: 'once', silentGesture: true, compositing: { ...DEFAULT_DEALER_COMPOSITING } } })),
];
const VARIANTS = PLANNED.filter((p) => p.vila === 'variant');
const SHOE = Object.fromEntries(['to-shoe', 'from-shoe'].map((s) => [s, PLANNED.find((p) => p.classification.eventId === 'transition.shoe' && p.classification.situation === s)]));
const SPEECH = PLANNED.filter((p) => p.gesture);
// Klippassning: "identity" skriver fits [1,0,0] (ingen förskjutning) på varje vilo-, hand- och gestklipp; "measure" låter spelmotorn
// mäta som för vera (POST /api/studio-clip-fit). Förval: identitet för nya källor, mätning för vera (regressionsprovet).
const FIT_MODE = opt('fit', PRESET.fit ?? 'identity');
if (!['identity', 'measure'].includes(FIT_MODE)) die(`--fit ${FIT_MODE}: välj identity eller measure`);
const IDENTITY_FIT = Object.freeze({ schemaVersion: 1, plane: { width: FACTORY_PROFILE.plane.width, height: FACTORY_PROFILE.plane.height, fps: FACTORY_PROFILE.plane.fps }, lead: 0, cuts: [], fits: [[1, 0, 0]] });

// Material: manifestet är källan; filen hittas på sin sha256 (material/<mapp>/, annars VIDEO-sessionens arbetsyta).
// Valet står i <källa>/material.json som studions Använd-id (material/koordinatutkast/<id>.json) eller mappnamn.
// Kopior av studions Använd-utkast: id → bildens sha256 (media.sha256), loopens (loop.sha256) och bordets geometri.
function coordinateDrafts() {
  const dir = path.join(MATERIAL, 'koordinatutkast'), out = new Map();
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    try { const doc = readJson(path.join(dir, f)); if (doc?.id) out.set(doc.id, { file: path.join(dir, f), doc }); } catch { warning('materials', `koordinatutkast/${f} är inte giltig JSON`); }
  }
  return out;
}
const DRAFTS = coordinateDrafts();
// En materialmapp kan ha flera V3-manifest: manifest.v3.json (Runways fil) och <sha256>.<ext>.v3.json (t.ex. en anpassad fil).
const candidateCache = new Map();
function manifestCandidates(dir) {
  if (candidateCache.has(dir)) return candidateCache.get(dir);
  const full = path.join(MATERIAL, dir), bySha = new Map();
  const files = fs.existsSync(full) ? fs.readdirSync(full).filter((x) => x.endsWith('.v3.json')) : [];
  for (const f of files.sort((a, b) => Number(b === 'manifest.v3.json') - Number(a === 'manifest.v3.json'))) {
    try { const m = validateMediaStandardV3(readJson(path.join(full, f))); if (!bySha.has(m.sha256)) bySha.set(m.sha256, { file: f, manifest: m }); } catch {}
  }
  const out = [...bySha.values()];
  candidateCache.set(dir, out);
  return out;
}
const materialDirs = () => (fs.existsSync(MATERIAL) ? fs.readdirSync(MATERIAL, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'koordinatutkast').map((d) => d.name).sort() : []);
function resolveMaterial(key, ref, { role, kind, use, suffix = ' (V3)' }) {
  if (!ref) return null;
  const r = typeof ref === 'string' ? { ref } : ref;
  const name = r.dir ?? r.coordinate ?? r.ref;
  let dir = null, sha = null, draft = null;
  if (typeof name === 'string' && materialDirs().includes(name)) {
    dir = name;
    // En mapp kan ha flera manifest (t.ex. grönt och burgundy bord): sha256 väljer manifestet.
    if (r.sha256 !== undefined) {
      if (!SHA.test(r.sha256) || !manifestCandidates(dir).some((c) => c.manifest.sha256 === r.sha256)) { problem('materials', `${key}: material/${dir} har inget V3-manifest med sha256 ${String(r.sha256).slice(0, 12)}`); return null; }
      sha = r.sha256;
    }
  } else {
    draft = DRAFTS.get(name)?.doc ?? null;
    if (!draft) { problem('materials', `${key}: "${name}" är varken en mapp i material/ eller ett koordinatutkast i material/koordinatutkast/`); return null; }
    sha = key === 'loop' ? draft.loop?.sha256 : draft.media?.sha256;
    if (!SHA.test(sha ?? '')) { problem('materials', `koordinatutkastet ${name} saknar ${key === 'loop' ? 'loop.sha256' : 'media.sha256'}`); return null; }
    const hits = materialDirs().filter((d) => manifestCandidates(d).some((c) => c.manifest.sha256 === sha));
    if (!hits.length) { problem('materials', `${key}: ingen mapp i material/ har ett V3-manifest med ${name}:s sha256 ${sha.slice(0, 12)}`); return null; }
    if (hits.length > 1) warning('materials', `${key}: flera mappar har sha256 ${sha.slice(0, 12)} (${hits.join(', ')}); ${hits[0]} används`);
    dir = hits[0];
  }
  const label = String(r.label ?? `${D.label} · ${draft?.label ?? dir}${suffix}`).replace(/[<>\u0000-\u001f]/g, '').slice(0, 80).trim();
  return { key, dir, sha, coordinate: draft ? name : null, draft, role, kind, label, use };
}
function materialSpecs() {
  if (PRESET.materials) {
    const m = PRESET.materials;
    const spec = (key, role, kind, use) => (m[key] ? { key, role, kind, use, ...m[key] } : null);
    return { bg: spec('bg', 'background', 'background', 'miljöns bakgrund'), loop: spec('loop', 'background', 'background', CFG.motion ? 'bakgrundens rörelseklipp' : 'bara biblioteket (--no-motion)'),
      table: spec('table', 'table', 'table', 'miljöns enda bord'), chair: spec('chair', 'chair', 'chair', 'Dealer Studio'), alternatives: [] };
  }
  const file = path.join(SRC, 'material.json');
  const doc = fs.existsSync(file) ? readDelivery(file, 'materials') : null;
  if (doc && doc.schemaVersion !== 1) problem('materials', `${rel(file)}: schemaVersion ska vara 1`);
  const pick = (key, flagName, required) => {
    const value = opt(flagName, null) ?? doc?.[key] ?? null;
    if (!value && required) problem('materials', `${key} saknas: ange det i ${rel(file)} (studions Använd-id eller mappnamn) eller med --${flagName}`);
    return value;
  };
  const bg = resolveMaterial('bg', pick('background', 'bakgrund', true), { role: 'background', kind: 'background', use: 'miljöns bakgrund' });
  const loop = resolveMaterial('loop', pick('loop', 'loop', true), { role: 'background', kind: 'background', suffix: '', use: CFG.motion ? 'bakgrundens rörelseklipp' : 'bara biblioteket (--no-motion)' });
  const table = CFG.table ? null : resolveMaterial('table', pick('table', 'bord', true), { role: 'table', kind: 'table', use: 'miljöns enda bord' });
  const chair = resolveMaterial('chair', pick('chair', 'stol', false), { role: 'chair', kind: 'chair', use: 'Dealer Studio' });
  const alternatives = (Array.isArray(doc?.tableAlternatives) ? doc.tableAlternatives : [])
    .map((ref, i) => resolveMaterial(`tableAlt${i + 1}`, ref, { role: 'table', kind: 'table', use: 'bara biblioteket (alternativt bord, inte i miljön)' })).filter(Boolean);
  return { bg, loop, table, chair, alternatives };
}
const SPECS = materialSpecs();
const LAYER_SPECS = [SPECS.bg, SPECS.loop, SPECS.table, ...SPECS.alternatives].filter(Boolean);
const CHAIR = SPECS.chair;

// PAOW-mallens placering (paow-gron-filt-v1, bordsmatt-paow.json mustSet; samma tal som paow-varianten i vera/placering-v3.json).
// Bordet med markerbricka är ritat i PAOW-bordets pixlar (1920×1404), så mallen är reserven när placering-v3.json saknas.
const PAOW_SEATS = [[0.248047, 0.282856, 0.376603], [0.331839, 0.32292, 0.416667], [0.415625, 0.346959, 0.440705], [0.5, 0.354972, 0.448718],
  [0.584375, 0.346959, 0.440705], [0.668167, 0.32292, 0.416667], [0.751953, 0.282856, 0.376603]].map(([x, card, bet]) => ({ card: { x, y: card }, bet: { x, y: bet } }));
const PAOW_GEOMETRY = (seats) => ({ cardWidth: 0.045703, dealer: { x: 0.5, y: 0.178689 }, seats, autoScale: { landing: true, cardSize: true, chips: true } });
const PAOW_COMPOSITION = Object.freeze({
  desktop: { dealer: { scale: 1, x: 0, y: 0 }, background: { scale: 1, x: 0, y: 0 }, table: { width: 0.5, x: 0, y: 0.35 } },
  mobile: { dealer: { scale: 1, x: 0, y: 0 }, background: { scale: 1, x: 0, y: 0 }, table: { width: 1.58, x: 0, y: 0.35 } },
  tableFront: false,
  blackjackTables: [{ tableId: 'ERSATT-MED-BORDETS-MATERIAL-ID', desktop: PAOW_GEOMETRY(PAOW_SEATS), mobile: PAOW_GEOMETRY(PAOW_SEATS) }],
});
// Bordets egen koordinatfil (studions bordsutkast, t.ex. rw-table-…-v1.json eller coordinates/tables/paow-gron-filt-v1.json):
// filmTemplate.composition.mustSet ger miljöns placering, layouts.<läge>.anchors blackjackTables-raden (autoScale på, som mallen kräver).
function placementFromTable(doc, source) {
  const must = doc.filmTemplate?.composition?.mustSet ?? {}, L = doc.layouts ?? {};
  if (!L.desktop?.anchors || !L.mobile?.anchors) { problem('placement', `${source}: layouts.desktop/mobile.anchors saknas`); return null; }
  const plane = { scale: 1, x: 0, y: 0 };
  const layout = (name) => ({ dealer: clone(must[name]?.dealer ?? plane), background: clone(plane), table: clone(must[name]?.table ?? L[name].placement) });
  const geometry = (name) => ({ cardWidth: L[name].anchors.cardWidth, dealer: clone(L[name].anchors.dealer), seats: clone(L[name].anchors.seats), autoScale: { landing: true, cardSize: true, chips: true } });
  return { source, name: doc.id ?? 'bord', fallback: false, fromTable: true, filmTemplate: doc.filmTemplate ?? null, studioVersion: null, externalTableId: null,
    composition: { desktop: layout('desktop'), mobile: layout('mobile'), tableFront: must.tableFront ?? false,
      blackjackTables: [{ tableId: 'ERSATT-MED-BORDETS-MATERIAL-ID', desktop: geometry('desktop'), mobile: geometry('mobile') }] } };
}
// Bordsmallens boxar (filmTemplate.boxes[n].film) mot dealerns filmade landningar (filmed_profile.positions), i filmpixlar.
function landingDeviation(template) {
  if (!DELIVERY || !template?.boxes) return null;
  const rows = Object.entries(template.boxes).map(([k, b]) => [k, FACTORY_PROFILE.positions?.[k], b.film]).filter(([, p, f]) => p && f)
    .map(([k, p, f]) => ({ position: k, px: round6(Math.hypot(p.cx - f.cx, p.cy - f.cy)) }));
  return { template: template.filmedProfile ?? null, profile: FACTORY_PROFILE.id, derivedFrom: FACTORY_PROFILE.derivedFrom ?? null, maxPx: Math.max(0, ...rows.map((r) => r.px)), rows };
}
function loadPlacement() {
  const forced = CFG.placement;
  const file = forced && forced !== 'paow' ? path.resolve(forced) : path.join(SRC, 'placering-v3.json');
  if (forced === 'paow') return { source: 'PAOW-mallen (inbyggd, paow-gron-filt-v1)', name: 'paow', fallback: true, composition: clone(PAOW_COMPOSITION), studioVersion: null, externalTableId: null };
  if (!fs.existsSync(file)) {
    if (forced) { problem('placement', `placeringsfilen ${forced} finns inte`); return null; }
    if (SPECS.table?.draft?.layouts) return placementFromTable(SPECS.table.draft, `bordets koordinatutkast ${SPECS.table.coordinate} (placering-v3.json saknas)`);
    // Bord ritat på PAOW-geometrin utan eget utkast: PAOW-bordets koordinatfil i Studios lokala koordinater (läses bara).
    const paowFile = path.join(STUDIO_APP, 'coordinates/tables/paow-gron-filt-v1.json');
    if (fs.existsSync(paowFile)) { try { return placementFromTable(readJson(paowFile), `PAOW-filen ${path.relative(ROOT, paowFile).replaceAll('\\', '/')} (placering-v3.json och bordsutkast saknas)`); } catch {} }
    warning('placement', `${rel(file)} saknas och bordet har inget koordinatutkast: PAOW-mallens placering används (dator bord 50 %/0/35 %, mobil 158 %/0/35 %, dealer 100 %/0/0, autoScale på).`);
    return { source: 'PAOW-mallen (inbyggd, paow-gron-filt-v1)', name: 'paow', fallback: true, composition: clone(PAOW_COMPOSITION), studioVersion: null, externalTableId: null };
  }
  const doc = readDelivery(file, 'placement');
  if (!doc) return null;
  if (doc.kind === 'table') return placementFromTable(doc, rel(file));
  const variants = doc.variants && typeof doc.variants === 'object' ? doc.variants : {};
  const names = Object.keys(variants);
  const name = CFG.placementVariant ?? names.find((k) => variants[k]?.default === true) ?? (names.length === 1 ? names[0] : null);
  if (!name || !variants[name]) { problem('placement', `${rel(file)}: välj variant med --placement-variant (${names.join(', ') || 'inga varianter'})`); return null; }
  const v = variants[name];
  if (!v.composition || typeof v.composition !== 'object') { problem('placement', `${rel(file)} variants.${name}: composition saknas`); return null; }
  const composition = clone(v.composition);
  if (!composition.blackjackTables && v.blackjackTablesRad) composition.blackjackTables = [clone(v.blackjackTablesRad)];
  if (doc.dealer !== undefined && doc.dealer !== KK.dealer) warning('placement', `${rel(file)}: dealer "${doc.dealer}", klippkartans "${KK.dealer}"`);
  if (doc.filmedProfile !== undefined && doc.filmedProfile !== KK.profileId) problem('placement', `${rel(file)} är räknad för landningsprofilen ${doc.filmedProfile}; leveransen har ${KK.profileId}`);
  const externalTableId = (composition.blackjackTables ?? []).map((r) => r?.tableId).find((id) => UUID.test(id ?? '')) ?? null;
  return { source: `${rel(file)} variants.${name}`, name, fallback: false, composition, studioVersion: v.studioVersion ?? null, externalTableId, label: v.label ?? null };
}
// Miljöns composition för exakt ett bord: blackjackTables får bara ha raden för det tillåtna bordet
// (composition-settings.mjs retainBlackjackTableGeometry). En platshållare (inte UUID) byts mot bordets material-id.
function compositionFor(tableId, { material }) {
  const pl = LOCAL.placement;
  if (!pl?.composition) throw new Error('placeringen saknas (se problems)');
  const c = clone(pl.composition), rows = Array.isArray(c.blackjackTables) ? c.blackjackTables : [];
  const row = material ? (rows.find((r) => !UUID.test(r?.tableId ?? '')) ?? (rows.length === 1 ? rows[0] : null)) : rows.find((r) => r?.tableId === tableId);
  if (!row) throw new Error(`placeringen (${pl.source}) har ingen blackjackTables-rad för bordet ${tableId}`);
  c.blackjackTables = [{ ...clone(row), tableId }];
  return validateCompositionSettings(c, { tableIds: [tableId] });
}

// ---------- lokala mätningar ----------
const hashCache = new Map();
function fileSha(file) { if (!hashCache.has(file)) hashCache.set(file, sha256(fs.readFileSync(file))); return hashCache.get(file); }
function readVerified(file, expected) {
  const bytes = fs.readFileSync(file);
  if (bytes.length !== expected.size || sha256(bytes) !== expected.sha256) throw new Error(`filen avviker från underlaget: ${rel(file)}`);
  return bytes;
}
// Samma arbetstråd som Admins intag och speltidsmätning (apps/admin/lib/layer-media-inspection-worker.mjs).
function inspectLocal(file, contentType, { timing = false, studio = false } = {}) {
  const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size;
  return new Promise((resolve, reject) => {
    const worker = new Worker(INSPECTION_WORKER, { workerData: { fd, size, contentType, limits: LAYER_INSPECTION_LIMITS, timing, studio },
      stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 } });
    worker.stdout.resume(); worker.stderr.resume();
    let message = null;
    const timer = setTimeout(() => void worker.terminate(), 20_000);
    worker.once('message', (m) => { message = m; });
    worker.once('error', (e) => { message ??= { ok: false, code: `worker: ${e.message}` }; });
    worker.once('exit', () => { clearTimeout(timer); fs.closeSync(fd); message?.ok ? resolve(message.value) : reject(Object.assign(new Error(message?.code ?? 'inspection_failed'), { code: message?.code ?? 'inspection_failed' })); });
  });
}
const rate = (r) => { const [n, d] = String(r ?? '').split('/').map(Number); return d ? n / d : n; };
function probe(file) {
  try {
    const j = JSON.parse(execFileSync(FFPROBE, ['-v', 'error', '-count_packets', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8', maxBuffer: 16e6 }));
    const video = j.streams.filter((s) => s.codec_type === 'video'), audio = j.streams.filter((s) => s.codec_type === 'audio'), v = video[0];
    return { format: j.format?.format_name, videoStreams: video.length, audioStreams: audio.length, codec: v?.codec_name, profile: v?.profile, width: v?.width, height: v?.height,
      fps: rate(v?.r_frame_rate), avgFps: rate(v?.avg_frame_rate), frames: Number(v?.nb_read_packets ?? v?.nb_frames), pixFmt: v?.pix_fmt, bFrames: v?.has_b_frames ?? null, duration: Number(j.format?.duration) };
  } catch (e) { return { error: String(e.message).split('\n')[0].slice(0, 160) }; }
}
// Alfa ur bildens egna pixlar (sharp, samma bibliotek som Admins intag): finns kanalen och är någon pixel genomskinlig?
async function alphaFacts(file) {
  try {
    const meta = await sharp(file).metadata();
    if (!meta.hasAlpha) return { hasAlpha: false };
    const stats = await sharp(file).stats(), a = stats.channels.at(-1);
    return { hasAlpha: true, alphaMin: a.min, alphaMax: a.max };
  } catch (e) { return { error: e.message.slice(0, 120) }; }
}

const STEP_AREAS = { dealers: ['dealer', 'engine'], clips: ['dealer', 'clips', 'vila', 'gesture', 'engine'], timing: ['clips', 'vila', 'gesture'], bindings: ['clips', 'vila', 'gesture', 'profile'],
  fit: ['clips', 'vila', 'gesture'], materials: ['materials'], lanes: ['materials', 'placement', ...(CFG.motion ? ['experience'] : [])], forge: ['chair', 'materials', 'placement'],
  lobby: [], operator: [], rooms: ['dealer', 'clips', 'vila', 'gesture', 'profile', 'materials', 'placement', 'engine', ...(CFG.motion ? ['experience'] : [])], verify: [] };

async function measureVideoFile(file, expected, { area = 'clips', strictAudio = false } = {}) {
  if (LOCAL.files.has(file)) return LOCAL.files.get(file);
  const out = { file: rel(file) };
  LOCAL.files.set(file, out);
  if (!fs.existsSync(file)) { problem(area, `${out.file}: filen saknas`); return out; }
  const bytes = fs.readFileSync(file);
  out.size = bytes.length; out.sha256 = sha256(bytes); hashCache.set(file, out.sha256);
  if (out.size !== expected.size || out.sha256 !== expected.sha256) problem(area, `${out.file}: sha256/storlek avviker från underlaget (${out.sha256.slice(0, 12)}, ${out.size} B)`);
  if (out.size < 16 || out.size > 128 * 1024 * 1024) problem(area, `${out.file}: intaget tar 16 B–128 MiB`);
  if (!mediaHeaderMatches('video/mp4', bytes.subarray(0, 32))) problem(area, `${out.file}: MP4-huvudet (ftyp) känns inte igen av intaget`);
  out.probe = probe(file);
  if (out.probe.error) warning(area, `${out.file}: ffprobe gick inte att köra (${out.probe.error})`);
  else {
    const p = out.probe;
    if (p.codec !== 'h264') problem(area, `${out.file}: kodek ${p.codec}; speltidsmätningen läser bara H.264 (avc1) i MP4`);
    const plane = expected.fullScene ? SCENE_TRANSITION_PLANE : FACTORY_PROFILE.plane;
    if (p.width !== plane.width || p.height !== plane.height) problem(area, `${out.file}: ${p.width}×${p.height}, ${expected.fullScene ? 'helscenen' : 'profilens plan'} är ${plane.width}×${plane.height}`);
    if (Math.abs(p.fps - 24) > 1e-6) problem(area, `${out.file}: ${p.fps} fps, profilen och V3 kräver 24`);
    if (p.audioStreams) (strictAudio ? problem : warning)(area, `${out.file}: ${p.audioStreams} ljudspår${area === 'gesture' ? ' (tyst gest nekas vid publicering: native_material_gesture_audio)' : ''}`);
    if (p.pixFmt !== 'yuv420p') warning(area, `${out.file}: pix_fmt ${p.pixFmt}`);
  }
  try {
    const timing = await inspectLocal(file, 'video/mp4', { timing: true });
    const mediaId = uuidFrom(`local:${out.sha256}`);
    out.mediaTiming = normalizeMediaTiming({ schemaVersion: 1, mediaId, sha256: out.sha256, size: out.size, recordedSpeechIdentitySha256: null, ...timing },
      { mediaId, sha256: out.sha256, size: out.size, recordedSpeechIdentitySha256: null });
    const v = out.mediaTiming.video;
    if (v.frameCount !== expected.frames) problem(area, `${out.file}: repots MP4-läsare räknar ${v.frameCount} rutor, underlaget ${expected.frames}`);
    if (v.fps !== 24) problem(area, `${out.file}: repots MP4-läsare ger ${v.fps} fps`);
    if (out.mediaTiming.audio.length) (strictAudio ? problem : warning)(area, `${out.file}: ljudspår i tidslinjen`);
  } catch (e) { problem(area, `${out.file}: speltidsmätningen skulle nekas (${e.code ?? e.message}); progressiv MP4 med H.264, fast bildfrekvens och entydig edit-lista krävs`); }
  return out;
}

function findMaterialFile(spec, manifest) {
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm' }[manifest.contentType];
  const dir = path.join(MATERIAL, spec.dir);
  const local = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(`.${ext}`)).map((f) => path.join(dir, f)) : [];
  const workspace = ['background', 'chair', 'table'].map((folder) => path.join(STUDIO_WORKSPACE, folder, `${manifest.sha256}.${ext}`));
  const seen = [];
  for (const file of [...local, ...workspace]) {
    if (!fs.existsSync(file)) continue;
    const size = fs.statSync(file).size, sha = size === manifest.size ? fileSha(file) : null;
    seen.push({ file: rel(file), size, sha256: sha ?? '(annan storlek)' });
    if (sha === manifest.sha256) return { file, fromWorkspace: !file.startsWith(dir), seen };
  }
  return { file: null, seen };
}

async function measureMaterial(spec) {
  const area = spec.role === 'chair' ? 'chair' : 'materials';
  const out = { key: spec.key, dir: spec.dir, coordinate: spec.coordinate ?? null, label: spec.label, role: spec.role, use: spec.use };
  LOCAL.materials.set(spec.key, out);
  if (!fs.existsSync(path.join(MATERIAL, spec.dir))) { problem(area, `material/${spec.dir} saknas`); return out; }
  // Manifestet: koordinatutkastets sha256, annars (bord) det med bordsmallens mått 1920×1404, annars manifest.v3.json.
  const candidates = manifestCandidates(spec.dir);
  const chosen = (spec.sha ? candidates.find((c) => c.manifest.sha256 === spec.sha) : null)
    ?? (spec.role === 'table' && candidates.length > 1 ? candidates.find((c) => c.manifest.width === 1920 && c.manifest.height === 1404) : null)
    ?? candidates.find((c) => c.file === 'manifest.v3.json') ?? candidates[0];
  if (!chosen) { problem(area, `${spec.dir}: inget giltigt V3-manifest (manifest.v3.json eller <sha256>.<ext>.v3.json enligt media-standard-v3.mjs)`); return out; }
  out.manifest = chosen.manifest; out.manifestFile = chosen.file;
  if (candidates.length > 1) out.otherManifests = candidates.filter((c) => c !== chosen).map((c) => `${c.file} (${c.manifest.width}×${c.manifest.height})`);
  const m = out.manifest;
  if (m.kind !== spec.kind) problem(area, `${spec.dir}: manifestets kind ${m.kind}, väntat ${spec.kind}`);
  if (spec.label.length > 80 || /[<>\u0000-\u001f]/.test(spec.label)) problem(area, `${spec.dir}: etiketten är för lång eller har otillåtna tecken`);
  const found = findMaterialFile(spec, m);
  out.seen = found.seen;
  if (!found.file) {
    const raw = found.seen.find((row) => /output\./.test(row.file));
    problem(area, `${spec.dir}: ingen fil med manifestets sha256 ${m.sha256.slice(0, 12)} (${m.size} B, ${m.width}×${m.height})${raw ? `; ${raw.file} är ${raw.size} B` : ''}`);
    return out;
  }
  out.file = found.file; out.sha256 = m.sha256; out.size = m.size; out.contentType = m.contentType;
  if (found.fromWorkspace) warning(area, `${spec.dir}: filen lästes ur VIDEO-sessionens arbetsyta (${rel(found.file)}); kopiera den till material/${spec.dir}/ före --apply`);
  const raw = path.join(MATERIAL, spec.dir, `output.${m.contentType.split('/')[1]}`);
  if (fs.existsSync(raw) && path.resolve(raw) !== path.resolve(found.file)) {
    const facts = await inspectLocal(raw, m.contentType, {}).catch(() => null);
    if (facts && (facts.width !== m.width || facts.height !== m.height)) warning(area, `${spec.dir}: ${rel(raw)} är ${facts.width}×${facts.height} och hör inte till manifestet; den laddas inte upp`);
  }
  try {
    const facts = await inspectLocal(found.file, m.contentType, { studio: m.contentType.startsWith('video/') });
    out.measured = { sha256: m.sha256, size: m.size, contentType: facts.contentType, width: facts.width, height: facts.height, ...(facts.video ? { video: facts.video } : {}) };
  } catch (e) { problem(area, `${spec.dir}: servern skulle neka filen vid commit (${e.code ?? e.message})`); return out; }
  out.v3 = checkMediaStandardV3(m, out.measured, { requireSilent: Boolean(m.video) });
  for (const c of out.v3.checks.filter((row) => row.status === 'failed')) {
    const cosmetic = c.id === 'video.durationMs' && Math.abs(m.video.durationMs - out.measured.video.durationMs) < 0.001;
    (cosmetic ? warning : problem)(area, `${spec.dir}: V3 ${c.id}: ${c.detail}${cosmetic ? ` (manifest ${m.video.durationMs}, uppmätt ${out.measured.video.durationMs}; manifestet för loopen lagras inte, så det stoppar inget)` : ''}`);
  }
  if (['chair', 'table'].includes(spec.role)) {
    out.alpha = await alphaFacts(found.file);
    if (out.alpha.error) problem(area, `${spec.dir}: alfakanalen gick inte att läsa (${out.alpha.error})`);
    else if (!out.alpha.hasAlpha) (spec.role === 'table' ? problem : warning)(area, `${spec.dir}: bilden saknar alfakanal`);
    else if (out.alpha.alphaMin === 255) (spec.role === 'table' ? problem : warning)(area, `${spec.dir}: alfakanalen är helt opak (inga genomskinliga pixlar)`);
  }
  if (spec.role === 'chair') {
    if (m.size > 4 * 1024 * 1024) problem(area, `${spec.dir}: Dealer Studio tar högst 4 MB per material`);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(m.contentType)) problem(area, `${spec.dir}: Dealer Studio tar bara PNG, JPEG eller WebP`);
    if (!m.binding.tableId) warning(area, `${spec.dir}: manifestet saknar binding.tableId; V3-kontrollen av stolens bord blir "ej verifierad"`);
    try { validateStudioMaterial({ kind: 'studio-material', id: uuidFrom('sim:chair'), role: 'chair', label: spec.label, pathname: `croupier/media/dealers/${D.id}/source/studio-material/${uuidFrom('sim:chair')}/${m.sha256}.png`,
      sha256: m.sha256, size: m.size, contentType: m.contentType, width: out.measured.width, height: out.measured.height, manifest: m, createdAt: 1, requestHash: sha256('sim') }); }
    catch { problem(area, `${spec.dir}: Dealer Studio skulle neka materialet (studio-material-versions.mjs)`); }
    return out;
  }
  if (m.size > MAX_LAYER_ASSET_BYTES) problem(area, `${spec.dir}: över 128 MiB`);
  try { validateLayerAsset(simAsset(spec, out)); } catch { problem(area, `${spec.dir}: materialposten skulle nekas (layer-asset-contract.mjs)`); }
  if (spec.key === 'bg') {
    if (!m.contentType.startsWith('image/')) problem(area, `${spec.dir}: bakgrunden ska vara en bild (rörelsen kommer ur loopen)`);
    if (m.width !== 1920 || m.height !== 1080) problem(area, `${spec.dir}: bakgrunden är ${m.width}×${m.height}; scenplanet är 1920×1080`);
  }
  if (spec.key === 'loop') {
    if (m.contentType !== 'video/mp4') problem(area, `${spec.dir}: loopen ska vara MP4 (motion-clip läser <sha256>.mp4)`);
    if (out.measured.video && (out.measured.video.durationMs < 100 || out.measured.video.durationMs > 60000)) problem(area, `${spec.dir}: loopen är ${out.measured.video.durationMs} ms; rörelseklippet tar 0,1–60 s`);
  }
  if (spec.role === 'table') {
    if (!m.contentType.startsWith('image/')) problem(area, `${spec.dir}: bordsgrafiken ska vara en bild`);
    if (m.width !== 1920 || m.height !== 1404) (LOCAL.placement?.fallback ? problem : warning)(area, `${spec.dir}: bordet är ${m.width}×${m.height}, väntat 1920×1404${LOCAL.placement?.fallback ? ' (PAOW-mallens placering förutsätter PAOW-bordets mått)' : ''}`);
  }
  return out;
}
function simAsset(spec, out, id = uuidFrom(`sim:asset:${spec.key}`)) {
  const draft = { schemaVersion: 1, id, sha256: out.sha256, size: out.size, contentType: out.contentType, role: spec.role, label: spec.label,
    width: out.measured.width, height: out.measured.height, ...(spec.role === 'table' ? { game: 'blackjack' } : {}), ...(out.measured.video ? { video: out.measured.video } : {}) };
  return { ...draft, pathname: layerAssetPath(draft) };
}
// Ett befintligt produktionsbord (vera: olivbordet) i ett simulerat tomt projekt: en stand-in med samma id, bara för valideringen.
function stubTable(id) {
  const draft = { schemaVersion: 1, id, sha256: sha256(`stub:${id}`), size: 16, contentType: 'image/webp', role: 'table', label: 'Befintligt bord (simulerat)', width: 2048, height: 768 };
  return { ...draft, pathname: layerAssetPath(draft) };
}

// Bakgrundshändelse: hela bilden är en zon och loopen dess rörelseklipp (backgroundExperience v40, profil v3).
function buildExperience({ bgId, loopId }) {
  const bg = LOCAL.materials.get('bg'), loop = LOCAL.materials.get('loop'), rect = [0, 0, 1, 1], m = bg.manifest;
  const profile = normalizeBackgroundAnimationProfile({ schemaVersion: BACKGROUND_ANIMATION_PROFILE_VERSION,
    source: { assetVersion: m.assetVersion, sha256: m.sha256, width: m.width, height: m.height },
    quality: { target: 'high' }, playback: { enabled: true },
    zones: [{ id: 'room', label: 'Hela rummet', rect, anchor: [0.5, 0.5], mask: { polygons: [[[0, 0], [1, 0], [1, 1], [0, 1]]] }, description: '' }],
    effects: [{ id: 'room', zoneId: 'room', kind: 'motion-clip', enabled: true, intensity: 1, cycleSeconds: 20, color: '#ffd8a1',
      clip: { name: `${loop.sha256}.mp4`, sha256: loop.sha256, backgroundSha256: m.sha256, width: loop.measured.width, height: loop.measured.height,
        fps: loop.measured.video.fps, durationMs: loop.measured.video.durationMs, zoneRect: rect },
      trigger: { mode: 'loop', initialOn: true } }],
    experience: { audio: [], timeline: { durationSeconds: 120, start: 0, autoplay: false, loop: false } } });
  return { schemaVersion: 1, versionId: uuidFrom(`${SCRIPT}:experience:v${profile.schemaVersion}:${m.sha256}:${loop.sha256}`), backgroundId: bgId, sourceManifest: clone(m), profile,
    media: [{ sha256: loop.sha256, assetId: loopId }] };
}

// Klippkartans täckning mot kontraktet: givbankens tagningar (landningsprofilen), skoövergångar, grundloop och spelbordets tio talfack.
function coverage() {
  const out = { slots: {}, missing: [], speech: { required: NATIVE_ROOM_SPEECH_SLOTS.length, covered: 0, missing: [] } };
  const bySlot = new Map();
  for (const c of KK.clips) {
    const slot = `${c.eventId}/${c.situation ?? ''}`;
    if (c.slotId !== slot) problem('clips', `${c.file}: slotId ${c.slotId} stämmer inte med ${slot}`);
    bySlot.set(slot, [...(bySlot.get(slot) ?? []), c]);
  }
  const required = new Map([['idle.ready/', 'grundloop'], ['transition.shoe/to-shoe', 'till skon'], ['transition.shoe/from-shoe', 'från skon']]);
  for (const take of FACTORY_PROFILE.takes ?? []) {
    const p = filmedTakePlacement(take), slot = `${p.eventId}/${p.situation}`;
    required.set(slot, required.get(slot) ?? `givbanken (${take.target})`);
    const clip = KK.clips.find((c) => c.sha256 === take.sha256);
    if (!clip) problem('profile', `tagningen ${take.key} (${take.sha256.slice(0, 12)}) har inget klipp i klippkartan`);
    else if (clip.slotId !== slot) problem('profile', `tagningen ${take.key}: profilen lägger den i ${slot}, klippkartan i ${clip.slotId}`);
    else if (clip.frames !== take.frames) problem('profile', `tagningen ${take.key}: profilen ${take.frames} rutor, klippkartan ${clip.frames}`);
  }
  for (const [slot, why] of required) {
    const n = slot === 'idle.ready/' ? (IDLE ? 1 : 0) : (bySlot.get(slot) ?? []).length;
    out.slots[slot] = n;
    if (!n) { out.missing.push(slot); problem('clips', `facket ${slot} (${why}) saknar klipp`); }
  }
  // Helscensfacken (v46) varnas ovan vid planeringen; ett helscensklipp binds som fackets standard i Admin.
  for (const [slot] of bySlot) if (!required.has(slot) && !isSceneTransitionEvent(slot.split('/')[0])) warning('clips', `klippkartans fack ${slot} används inte av givbanken; klippet laddas upp men binds inte`);
  for (const lineId of NATIVE_ROOM_SPEECH_SLOTS) {
    if (KK.speechSlots.some((s) => s.situation === lineId)) out.speech.covered += 1;
    else { out.speech.missing.push(lineId); problem('gesture', `talfacket ${lineId} saknas i klippkartan (spelbordet kräver alla ${NATIVE_ROOM_SPEECH_SLOTS.length})`); }
  }
  for (const s of KK.speechSlots) {
    if (!NATIVE_ROOM_SPEECH_SLOTS.includes(s.situation)) warning('gesture', `talfacket ${s.situation} krävs inte av spelbordet`);
    if (s.sha256 !== KK.gesture?.sha256) warning('gesture', `${s.slotId}: annan fil än klippkartans gest (${s.file})`);
  }
  if (KK.counts && KK.counts.clips !== KK.clips.length) problem('clips', `klippkartans counts.clips ${KK.counts.clips} ≠ ${KK.clips.length} klipp`);
  return out;
}

async function offlineChecks() {
  const out = { repo: ROOT, source: rel(SRC), dealer: D, delivery: DELIVERY ? 'klippkarta och profil finns' : 'dealern inte levererad: bara material och placering kontrolleras' };
  LOCAL.placement = loadPlacement();
  if (DELIVERY) await deliveryChecks(out);
  await materialChecks(out);
  out.files = [...LOCAL.files.values()].map((f) => ({ file: f.file, sha256: f.sha256?.slice(0, 12), size: f.size, codec: f.probe?.codec, size2d: f.probe?.width ? `${f.probe.width}×${f.probe.height}` : null,
    fps: f.probe?.fps, frames: f.mediaTiming?.video.frameCount ?? null, audio: f.probe?.audioStreams ?? null, bFrames: f.probe?.bFrames ?? null }));
  out.materials = [...LOCAL.materials.values()].map((m) => ({ key: m.key, dir: m.dir, coordinate: m.coordinate ?? null, manifest: m.manifestFile ?? null, ...(m.otherManifests ? { otherManifests: m.otherManifests } : {}),
    label: m.label, use: m.use, file: m.file ? rel(m.file) : null,
    measured: m.measured ? `${m.measured.contentType} ${m.measured.width}×${m.measured.height}${m.measured.video ? ` ${m.measured.video.frames} rutor ${m.measured.video.fps} fps ljud ${m.measured.video.hasAudio}` : ''}` : null,
    v3: m.v3?.status ?? null, ...(m.alpha ? { alpha: m.alpha } : {}) }));
  out.problems = LOCAL.problems; out.warnings = LOCAL.warnings;
  return out;
}

async function deliveryChecks(out) {
  out.klippkarta = { profileId: KK.profileId, derivedFrom: KK.derivedFrom, clips: KK.clips.length, speechSlots: KK.speechSlots.length };
  out.vila = { base: BASES.map((p) => ({ file: rel(p.file), weight: p.weight, source: VILA.base.length ? 'vila.json base' : 'klippkartan (role standard, vila[0])' })), overrides: VILA.manifest ? rel(VILA_FILE) : null,
    variants: VARIANTS.map((p) => ({ file: rel(p.file), use: p.use, automatic: p.automatic, description: p.description })) };
  if (!isActiveDealerId(D.id)) problem('dealer', `dealer-id "${D.id}" godtas inte: pensionerade id (vera, mei, amira, johanna) nekas av addDealer (studio-model.mjs) och projekt-PUT`);
  if (!isActiveDealerId(KK.adminDealerId)) warning('dealer', `exportens Admin-id "${KK.adminDealerId}" är pensionerat (packages/presentation/contracts/dealer-identity.mjs); skriptet använder "${D.id}"`);
  try { validateRoomGameConfig(CFG.gameConfig); } catch { problem('dealer', `spelinställningarna ${JSON.stringify(CFG.gameConfig)} nekas (room-game-config.mjs)`); }
  if (!D.room.trim() || D.room.length > 100) problem('dealer', 'spelbordets namn ska vara 1–100 tecken');
  // Klippkartan mot exportmappen och profilen
  const listed = new Set(KK.clips.map((c) => c.file)), onDisk = fs.existsSync(KLIPP) ? fs.readdirSync(KLIPP).filter((f) => f.endsWith('.mp4')) : [];
  if (!fs.existsSync(KLIPP)) problem('clips', `${rel(KLIPP)} saknas`);
  for (const f of onDisk) if (!listed.has(f) && !VILA.base.some((row) => row.file === f)) warning('clips', `admin_export/klipp/${f} finns inte i klippkartan och laddas inte upp`);
  const factoryCount = KK.clips.filter((c) => !isBehaviour(c) && !isSceneTransitionEvent(c.eventId)).length;
  if (factoryCount !== 38) warning('clips', `klippkartan har ${factoryCount} fabriksklipp (utan beteende- och helscensklippen), väntat 38`);
  if (KK.counts?.behaviours !== undefined && KK.counts.behaviours !== BEHAVIOURS.length) problem('vila', `klippkartans counts.behaviours ${KK.counts.behaviours} ≠ ${BEHAVIOURS.length} klipp med behaviour: true`);
  const vf = path.join(SRC, 'filmed_profile.json');
  if (fs.existsSync(vf) && fileSha(vf) !== fileSha(PROFILE_FILE)) warning('profile', `${rel(vf)} och admin_export/filmed_profile.json skiljer sig; skriptet använder exportens`);
  if (FACTORY_PROFILE.derivedFrom !== KK.derivedFrom) problem('profile', `profilens derivedFrom ${FACTORY_PROFILE.derivedFrom} ≠ klippkartans ${KK.derivedFrom}`);
  if (FACTORY_PROFILE.id !== KK.profileId) problem('profile', `profilens id ${FACTORY_PROFILE.id} ≠ klippkartans profileId ${KK.profileId}`);
  if (!KK.gesture?.file || !fs.existsSync(path.join(GEST_DIR, KK.gesture.file))) problem('gesture', `gestklippet gest/${KK.gesture?.file ?? '?'} saknas`);
  LOCAL.coverage = coverage();
  out.coverage = LOCAL.coverage;
  for (const p of PLANNED) {
    // Klassningen som intaget skriver (video-intake.mjs, forWrite), och med identitetspassningen som fit-steget sparar
    try { p.written = validateVideoMetadata(clone(p.classification), { forWrite: true }); }
    catch (e) { problem(p.gesture ? 'gesture' : p.vila ? 'vila' : 'clips', `${p.key}: klassningen nekas av intaget (${e.message})`); }
    if (p.written && FIT_MODE === 'identity' && clipFitEligible(p.written)) {
      try { validateVideoMetadata({ ...clone(p.written), sourceFit: clone(IDENTITY_FIT) }, { forWrite: true }); }
      catch (e) { problem(p.gesture ? 'gesture' : p.vila ? 'vila' : 'clips', `${p.key}: identitetspassningen nekas (${e.message})`); }
    }
    if (p.gesture) {
      const c = p.source.classification ?? {};
      for (const key of ['kind', 'eventId', 'situation', 'role', 'playback', 'silentGesture']) if (c[key] !== p.classification[key]) problem('gesture', `${p.key}: klippkartans ${key}=${c[key]} avviker från ${p.classification[key]}`);
      if (Object.hasOwn(c, 'recordedSpeech')) problem('gesture', `${p.key}: en tyst gest får inte bära recordedSpeech`);
    } else if (!p.vila) {
      // Admins filnamnsregler (clip-naming.mjs) ska föreslå samma fack och poser som klippkartan
      const parsed = parseClipFilename(path.basename(p.file));
      const poses = p.classification.startPose ? `${p.classification.startPose}-${p.classification.endPose}` : null;
      const parsedPoses = parsed.poses ? `${parsed.poses.start}-${parsed.poses.end}` : null;
      if (parsed.slotId && parsed.slotId !== p.slotId) warning('clips', `${path.basename(p.file)}: filnamnet föreslår ${parsed.slotId}, klippkartan ${p.slotId} (klippkartan gäller)`);
      if (poses && parsedPoses && poses !== parsedPoses) warning('clips', `${path.basename(p.file)}: filnamnet föreslår ${parsedPoses}, klippkartan ${poses}`);
    }
    p.local = await measureVideoFile(p.file, p, { area: p.gesture ? 'gesture' : p.vila ? 'vila' : 'clips', strictAudio: Boolean(p.gesture || p.vila || p.fullScene) });
    // Klippets eget V3-manifest (klippkartans v3Manifest, annars <fil>.v3.json bredvid filen) mot den lokala mätningen.
    const v3File = p.v3Manifest ? path.join(SRC, p.v3Manifest) : `${p.file}.v3.json`;
    if (fs.existsSync(v3File) && p.local?.sha256 && !p.local.v3) {
      const area = p.gesture ? 'gesture' : p.vila ? 'vila' : 'clips';
      try {
        const m = validateMediaStandardV3(readJson(v3File)), t = p.local.mediaTiming?.video;
        const measured = { sha256: p.local.sha256, size: p.local.size, contentType: 'video/mp4', width: p.local.probe?.width, height: p.local.probe?.height,
          ...(t ? { video: { fps: t.fps, frames: t.frameCount, durationMs: t.frameCount / t.fps * 1000, hasAudio: Boolean(p.local.probe?.audioStreams) } } : {}) };
        p.local.v3 = checkMediaStandardV3(m, measured, { requireSilent: true });
        if (m.kind !== 'dealer-video') problem(area, `${rel(v3File)}: kind ${m.kind}, väntat dealer-video`);
        for (const c of p.local.v3.checks.filter((row) => row.status === 'failed')) {
          const cosmetic = c.id === 'video.durationMs' && Math.abs(m.video.durationMs - measured.video.durationMs) < 0.001;
          if (!cosmetic) problem(area, `${rel(v3File)}: V3 ${c.id}: ${c.detail}`);
        }
      } catch { problem(area, `${rel(v3File)} följer inte V3-kontraktet (media-standard-v3.mjs)`); }
    } else if (p.v3Manifest && !fs.existsSync(v3File)) problem(p.vila ? 'vila' : 'clips', `${p.v3Manifest} saknas`);
  }
  // Vilopolicyn med lokala längder: samma validering som Admin och spelklienten (idle-policy.mjs)
  if (IDLE?.local?.mediaTiming) {
    try {
      const fake = (p) => ({ id: uuidFrom(`sim:${p.key}`), mediaTiming: p.local?.mediaTiming });
      const policy = buildIdlePolicy(null, BASES.filter((p) => p.local?.mediaTiming).map((p) => [p, fake(p)]), VARIANTS.filter((p) => p.local?.mediaTiming).map((p) => [p, fake(p)]));
      const estimate = idleShareEstimate(policy);
      out.idlePolicy = { base: policy.base.map((r) => r.durationMs), variants: policy.variants.map((r) => ({ durationMs: r.durationMs, use: r.use, automatic: r.automatic, description: r.description ?? '' })),
        sharePercent: Object.fromEntries(Object.entries(estimate.shares).map(([id, share]) => [`${policy.base.some((b) => b.videoId === id) ? 'base ' : 'variant '}${path.basename([...BASES, ...VARIANTS].find((p) => uuidFrom(`sim:${p.key}`) === id)?.file ?? id)}`, Math.round(share * 1000) / 10])) };
      if (estimate.automaticShare > 0.5) warning('vila', `beteendeklippen tar ${Math.round(estimate.automaticShare * 100)} % av vilotiden; glesa ut automatic i vila.json`);
    } catch (e) { problem('vila', `vilopolicyn nekas (idle-policy.mjs): ${e.message}`); }
  }
  // Landningsprofilen genom serverns egen import (dealer-filmed-profile.mjs importedFilmedProfile) mot lokalt mätta klipp
  try {
    LOCAL.profile = importedFilmedProfile({ dealerId: D.id, profile: clone(FACTORY_PROFILE), records: simulatedRecords([]) });
    out.profile = { id: LOCAL.profile.id, kind: LOCAL.profile.kind, base: LOCAL.profile.base, takes: Object.keys(LOCAL.profile.takes).length };
  } catch (e) { problem('profile', `landningsimporten skulle nekas: ${e.code ?? e.message} ${JSON.stringify(e.filmedProfileDetails ?? {}).slice(0, 400)}`); }
}

async function materialChecks(out) {
  // Material och stol
  for (const spec of [...LAYER_SPECS, CHAIR].filter(Boolean)) await measureMaterial(spec);
  const bg = LOCAL.materials.get('bg'), loop = LOCAL.materials.get('loop');
  const loopBackground = SPECS.loop?.draft?.media?.sha256;
  if (bg?.sha256 && loopBackground && loopBackground !== bg.sha256) problem('experience', `loopens koordinatutkast ${SPECS.loop.coordinate} hör till bakgrunden ${loopBackground.slice(0, 12)}, inte den valda ${bg.sha256.slice(0, 12)}`);
  if (bg?.measured && loop?.measured) {
    const ratio = (loop.measured.width / loop.measured.height) / (bg.measured.width / bg.measured.height);
    if (Math.abs(ratio - 1) > 0.02) problem('experience', `loopen ${loop.measured.width}×${loop.measured.height} har inte bakgrundens bildformat (${bg.measured.width}×${bg.measured.height}); zonen är hela bilden`);
    const request = path.join(MATERIAL, SPECS.loop.dir, 'request.json');
    if (fs.existsSync(request) && !fs.readFileSync(request, 'utf8').includes(bg.sha256)) warning('experience', `${SPECS.loop.dir}/request.json nämner inte bakgrundens sha256 ${bg.sha256.slice(0, 12)}; är loopen gjord på just den bilden?`);
  }
  if (CFG.motion) {
    if (bg?.measured && loop?.measured) {
      try {
        const assets = [simAsset(SPECS.bg, bg), simAsset(SPECS.loop, loop)];
        LOCAL.experience = validateBackgroundExperience(buildExperience({ bgId: assets[0].id, loopId: assets[1].id }), { assets, allowed: [assets[0].id] });
        out.experienceBytes = canonicalStudioJson(LOCAL.experience).length;
      } catch (e) { problem('experience', `bakgrundshändelsen nekas (background-experience.mjs): ${e.message}`); }
    } else problem('experience', 'bakgrundshändelsen kan inte byggas utan bakgrund och loop');
  }
  // Placeringen mot kompositionskontraktet (composition-settings.mjs), med bordets id simulerat
  if (LOCAL.placement) {
    const table = LOCAL.materials.get('table');
    const tableId = table ? uuidFrom('sim:asset:table') : CFG.table ?? LOCAL.placement.externalTableId;
    try {
      if (!tableId) throw new Error('inget bord: varken material/1x-bord-*, --table eller ett bord-id i placeringen');
      const c = compositionFor(tableId, { material: Boolean(table) });
      const row = c.blackjackTables[0];
      out.placement = { source: LOCAL.placement.source, desktop: c.desktop, mobile: c.mobile, tableFront: c.tableFront,
        blackjackTablesRow: { cardWidth: [row.desktop.cardWidth, row.mobile.cardWidth], dealer: [row.desktop.dealer, row.mobile.dealer], autoScale: row.desktop.autoScale ?? null,
          seats: `${row.desktop.seats.length} dator + ${row.mobile.seats.length} mobil` } };
      // Bordsmallen är räknad mot en filmad profil; dealerns egna landningar ska ligga på mallens boxar.
      const deviation = landingDeviation(LOCAL.placement.filmTemplate);
      if (deviation) {
        out.placement.landings = deviation;
        if (deviation.maxPx > 8) warning('placement', `dealerns landningar ligger upp till ${deviation.maxPx} filmpx från bordsmallens boxar (mallen: ${deviation.template}); leverera placering-v3.json`);
      } else if (LOCAL.placement.filmTemplate) out.placement.landings = `kontrolleras när klippkartan och profilen finns (mallen är räknad för ${LOCAL.placement.filmTemplate.filmedProfile})`;
    } catch (e) { problem('placement', `${LOCAL.placement.source}: ${e.message}`); }
  }
}

// Inventariet som produktionen skulle ha efter clips + timing: befintliga poster, och de som saknas med lokala mätningar.
function simulatedVideos(videos) {
  const result = videos.filter((v) => !(v.classification?.dealerId === D.id && PLANNED.some((p) => prodKeyOf(p) === prodKey(v.classification, v.sha256)) && !v.mediaTiming));
  for (const p of PLANNED) {
    const existing = prodFor(p, videos);
    if (existing?.mediaTiming) continue;
    const id = existing?.id ?? uuidFrom(`sim:${p.key}`), local = p.local?.mediaTiming;
    const mediaTiming = local ? normalizeMediaTiming({ ...withoutMediaId(local), mediaId: id }, { mediaId: id, sha256: p.sha256, size: p.size, recordedSpeechIdentitySha256: null }) : undefined;
    result.push({ ...(existing ?? {}), id, label: p.classification.label, dealer: D.id, bytes: p.size, sha256: p.sha256, available: true, contentType: 'video/mp4', integrity: 'verified',
      classification: existing?.classification ?? p.written ?? p.classification, revision: existing?.revision ?? 'studio-sim', ...(mediaTiming ? { mediaTiming } : {}) });
  }
  return result;
}
const simulatedRecords = (videos) => simulatedVideos(videos).map((v) => ({ id: v.id, sha256: v.sha256, size: v.bytes, contentType: v.contentType, classification: v.classification, mediaTiming: v.mediaTiming, deletion: v.deletion }));
const recordsOf = (videos) => videos.map((v) => ({ id: v.id, sha256: v.sha256, size: v.bytes, contentType: v.contentType, classification: v.classification, mediaTiming: v.mediaTiming, deletion: v.deletion }));

// ---------- produktionens läge ----------
const prodKey = (c, sha) => canonicalStudioJson([c?.dealerId ?? null, sha, c?.eventId ?? null, c?.situation ?? '', c?.kind ?? null]);
const prodKeyOf = (p) => prodKey(p.classification, p.sha256);
function prodFor(p, videos) {
  const hits = videos.filter((v) => !v.deletion && !v.classification?.archived && prodKey(v.classification, v.sha256) === prodKeyOf(p));
  return hits.sort((a, b) => String(a.addedAt ?? '').localeCompare(String(b.addedAt ?? '')) || a.id.localeCompare(b.id))[0] ?? null;
}
const assetFor = (key, project) => { const m = LOCAL.materials.get(key); return m?.sha256 ? (project.layerAssets ?? []).find((a) => a.role === m.role && a.sha256 === m.sha256 && a.size === m.size && a.contentType === m.contentType) ?? null : null; };
const externalTableId = (project) => CFG.table ?? LOCAL.placement?.externalTableId
  ?? (CFG.templateLane ? project.lanes.find((l) => l.id === CFG.templateLane)?.layers.table.default ?? null : null);
const tableIdFor = (project) => (SPECS.table ? assetFor('table', project)?.id ?? null : externalTableId(project));
async function prodState() {
  const project = (await admin.get('/admin-app/api/project')).project;
  const inventory = await admin.get('/admin-app/api/videos');
  const videos = inventory.videos ?? [];
  let catalog = null; try { catalog = await admin.get('/admin/_data/catalog'); } catch (e) { catalog = { error: e.message }; }
  let forge = null;
  if (project.dealers.some((d) => d.id === D.id)) { try { forge = await admin.get(`/admin-app/api/forge/${D.id}/studio`); } catch (e) { forge = { error: e.message }; } }
  return { project, inventory: { ...inventory, videos }, videos, catalog, forge };
}
// Utan inloggning: produktens tomma projekt (createEmptyProject), utan media, bolag eller spelbord.
const emptyState = () => ({ project: { ...createEmptyProject(), revision: 'studio-sim-empty' }, videos: [], inventory: { families: [], videos: [] },
  catalog: { error: 'ingen inloggning: simulerat mot ett tomt projekt' }, forge: null, synthetic: true });
const operatorsOf = (s) => s.catalog?.administration?.operators ?? [];
const roomsOf = (s) => (s.catalog?.administration?.rooms ?? []).filter((r) => r.operatorId === CFG.operatorSlug && r.presentationLaneId === D.lane && r.state !== 'archived');

// ---------- byggare av projektändringar ----------
const durationOf = (v) => Math.round(v.mediaTiming.video.frameCount / v.mediaTiming.video.fps * 1000);
// Vilopolicyn: grundlooparna som base (1–4 med vikter som summerar till 100; den första är fackets standard), beteendeklippen som
// vanliga varianter (idle-policy.mjs). Befintliga varianter som inte är skriptets behålls; en vilosekvens (rotation) ändras inte härifrån.
function buildIdlePolicy(old, baseVideos, variantVideos) {
  if (old?.rotation) throw new Error('dealern har en vilosekvens (rotation); ändra viloklippen i Admin');
  const [[, primary]] = baseVideos;
  const policy = createRegisteredIdlePolicy({ dealerId: D.id, baselineVideoId: primary.id, durationMs: durationOf(primary) });
  policy.base = baseVideos.map(([p, v]) => ({ videoId: v.id, weight: p.weight ?? 100, durationMs: durationOf(v) }));
  const ours = new Set(variantVideos.map(([, v]) => v.id)), bases = new Set(baseVideos.map(([, v]) => v.id));
  const kept = (old?.variants ?? []).filter((row) => !ours.has(row.videoId) && !bases.has(row.videoId));
  policy.variants = [...clone(kept), ...variantVideos.map(([p, v]) => ({ videoId: v.id, durationMs: durationOf(v), use: p.use, automatic: p.use === 'automatic' ? { ...p.automatic } : null,
    ...(p.description ? { description: p.description } : {}) }))];
  return validateIdlePolicy(policy);
}
// Samma ändringar som Admins klippkarta gör (connected-studio.mjs bindClip, studio-policy.mjs addStudioIdleClip): grundloopen som
// standard och vilopolicy med beteendeklippen, skoövergångarna som fackstandarder, givbanken och varje gest som talfackets standard.
function buildBindings(project, inventory) {
  const need = (p) => { const v = prodFor(p, inventory.videos); if (!v) throw new Error(`klippet ${p.key} saknas i produktionen (kör clips)`); return v; };
  let next = clone(project);
  const lineOf = (eventId) => { const rows = next.lines.filter((l) => l.dealerId === D.id && l.eventId === eventId); if (rows.length !== 1) throw new Error(`linjen ${eventId} saknas`); return rows[0]; };
  const timed = (p) => { const v = need(p); if (!v.mediaTiming?.video) throw new Error(`${p.key} saknar speltid (kör timing)`); return [p, v]; };
  const bases = BASES.map(timed), [[, idle]] = bases;
  const variants = VARIANTS.map(timed);
  const old = (next.dealerIdlePolicies ?? []).find((r) => r.dealerId === D.id)?.policy;
  const policy = buildIdlePolicy(old, bases, variants);
  next.dealerIdlePolicies = [...(next.dealerIdlePolicies ?? []).filter((r) => r.dealerId !== D.id), { dealerId: D.id, policy }];
  const idleLine = lineOf('idle.ready');
  idleLine.variants.find((v) => v.id === idleLine.baselineVariantId).videoGenerationId = idle.id;
  const shoe = lineOf('transition.shoe'), shoeBase = shoe.variants.find((v) => v.id === shoe.baselineVariantId);
  for (const [situation, label] of [['to-shoe', 'Till skon'], ['from-shoe', 'Från skon']]) {
    const video = need(SHOE[situation]), id = `${D.id}.transition.shoe.slot.${situation}`, existing = shoe.variants.find((v) => v.id === id);
    if (existing) existing.videoGenerationId = video.id;
    else shoe.variants.push({ id, label, priority: 0, triggerIds: [], assetId: shoeBase.assetId, videoGenerationId: video.id, selection: { rules: false, model: false, random: false } });
  }
  next = bindNativeFilmedBank(validateProject(next), inventory, D.id);
  for (const p of SPEECH) next = bindSpeechSlotStandard(next, { dealerId: D.id, eventId: p.classification.eventId, situation: p.classification.situation, videoId: need(p).id });
  return validateProject(next);
}
function buildLane(project, { bgId, loopId, tableId }) {
  const base = defaultPresentationLane(D.id);
  const tpl = CFG.templateLane ? project.lanes.find((l) => l.id === CFG.templateLane) : null;
  if (CFG.templateLane && !tpl) throw new Error(`mallmiljön ${CFG.templateLane} saknas (--template-lane)`);
  if (!tableId || !(project.layerAssets ?? []).some((a) => a.id === tableId && a.role === 'table')) throw new Error(`bordet ${tableId ?? '(inget)'} saknas i biblioteket (kör materials)`);
  const lane = { id: D.lane, label: D.laneLabel, renderer: tpl?.renderer ?? base.renderer, dealers: [D.id],
    layers: { background: { enabled: true, mode: 'image', default: bgId, allowed: [bgId] },
      dealer: { enabled: true, default: D.id, allowed: [D.id] },
      table: { enabled: true, default: tableId, allowed: [tableId] } },
    openclaw: clone(tpl?.openclaw ?? base.openclaw), operatorAdjustable: clone(tpl?.operatorAdjustable ?? base.operatorAdjustable),
    composition: compositionFor(tableId, { material: Boolean(SPECS.table) }) };
  if (CFG.motion) { if (!loopId) throw new Error('loopen saknas i biblioteket (kör materials)'); lane.backgroundExperience = buildExperience({ bgId, loopId }); }
  return lane;
}
const mergeLane = (project, lane) => { const next = clone(project), i = next.lanes.findIndex((l) => l.id === lane.id); if (i >= 0) next.lanes[i] = lane; else next.lanes.push(lane); return next; };
// presentation-room-api.mjs roomEnvironment: ett spelbord kräver exakt en tillåten bakgrund lika med förvalet.
function fixedEnvironment(project, laneId) {
  const lane = project.lanes.find((l) => l.id === laneId), bg = lane?.layers.background;
  return Boolean(bg && bg.enabled && ['image', 'video'].includes(bg.mode) && bg.allowed.length === 1 && bg.allowed[0] === bg.default
    && project.layerAssets?.some((a) => a.id === bg.default && a.role === 'background') && (lane.backgroundPlayback?.rules ?? []).every((r) => r.assetId === bg.default));
}
// Dealer Studio-versionens V3-manifest: placeringens (platshållaren bytt mot materialets id) eller materialets eget; för bordet
// med bindningen tableId/calibrationId/transform ur miljöns datorplacering (ny assetVersion, eftersom bindningen ändras).
function replacePlaceholders(value, ids) {
  if (typeof value === 'string' && value.startsWith('ERSATT-MED-')) return /STOL/.test(value) ? ids.chairId ?? value : /BAKGRUND/.test(value) ? ids.bgId ?? value : ids.tableId ?? value;
  if (Array.isArray(value)) return value.map((v) => replacePlaceholders(v, ids));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, replacePlaceholders(v, ids)]));
  return value;
}
function studioManifest(role, ids, composition) {
  const material = LOCAL.materials.get(role === 'background' ? 'bg' : role);
  if (!material?.manifest) return null;
  const given = LOCAL.placement?.studioVersion?.body?.manifests?.[role];
  if (given) {
    const m = replacePlaceholders(clone(given), ids);
    if (['sha256', 'size', 'contentType', 'width', 'height'].every((k) => m[k] === material.manifest[k])) {
      try { return validateMediaStandardV3(m); } catch { warning('placement', `placeringens ${role}-manifest följer inte V3; materialets eget används`); }
    } else warning('placement', `placeringens ${role}-manifest hör till andra bytes än material/${material.dir}; materialets eget används`);
  }
  if (role !== 'table' || !composition) return clone(material.manifest);
  const m = clone(material.manifest), t = composition.desktop.table, W = t.width * 1920, s = W / m.width;
  return validateMediaStandardV3({ ...m, assetVersion: `${m.assetVersion}-${D.id}`.slice(0, 120),
    binding: { ...m.binding, sceneCanvas: { width: 1920, height: 1080 }, tableId: ids.tableId, calibrationId: KK.profileId,
      transform: [s, 0, 0, s, (1920 - W) / 2 + t.x * 1920, t.y * 1080].map(round6) } });
}

// Grundloop och varianter som spelklienten faktiskt kör dem: live-idle.mjs (läget "own", utan vilosekvens) med
// registeredIdleInventory, samma som spelbordets publicerade version (frozen-dealer-presentation.mjs). 180 s utan avbrott.
function idlePreview(project, inventory) {
  const policy = project.dealerIdlePolicies?.find((r) => r.dealerId === D.id)?.policy;
  if (!policy) return null;
  const idleInventory = registeredIdleInventory(inventory, { dealerId: D.id, policy });
  let t = 0;
  const ctl = createLiveIdleController({ policy, inventory: idleInventory, dealerId: D.id, seed: 1, now: () => t,
    initialScene: { active: true, visible: true, identity: D.id, revision: '1' } });
  const durations = new Map([...policy.base, ...policy.variants].map((r) => [r.videoId, r.durationMs]));
  const nameOf = (id) => { const p = PLANNED.find((x) => prodFor(x, inventory.videos)?.id === id); return p ? clipName(path.basename(p.file)) : id.slice(0, 8); };
  const plays = [];
  let snap = ctl.snapshot();
  while (snap.clip && t < 180_000 && plays.length < 1000) {
    const clip = snap.clip;
    plays.push({ at: t, name: nameOf(clip.videoId), kind: clip.kind, reason: clip.reason });
    ctl.presented(clip.playId); t += durations.get(clip.videoId); snap = ctl.completed(clip.playId);
  }
  const counts = {};
  for (const p of plays) counts[p.name] = (counts[p.name] ?? 0) + 1;
  return { seconds: Math.round(t / 1000), counts, variants: plays.filter((p) => p.kind === 'variant').map((p) => `${(p.at / 1000).toFixed(1)} s ${p.name}`),
    allowedVariants: idleInventory.families[0]?.variantIds.length ?? 0 };
}

// Offline mot ett projekt (produktionens, ett sparat eller ett tomt): addDealer, landningar, bindningar, material och miljö.
function simulate(s) {
  try {
    let sim = clone(s.project);
    if (!sim.dealers.some((d) => d.id === D.id)) sim = addDealer(sim, D.id, D.label);
    const videos = simulatedVideos(s.videos), inventory = { ...s.inventory, videos };
    const fp = importedFilmedProfile({ dealerId: D.id, profile: clone(FACTORY_PROFILE), records: recordsOf(videos) });
    sim.dealers = sim.dealers.map((d) => (d.id === D.id ? { ...d, label: D.label, filmedProfile: fp } : d));
    sim = buildBindings(validateProject(sim, { allowIncompatibleAnimations: true }), inventory);
    const ids = {};
    for (const spec of LAYER_SPECS) {
      const m = LOCAL.materials.get(spec.key), existing = assetFor(spec.key, sim);
      if (existing) { ids[spec.key] = existing.id; continue; }
      if (!m?.measured) continue;
      const asset = simAsset(spec, m); sim.layerAssets = [...(sim.layerAssets ?? []), asset]; ids[spec.key] = asset.id;
    }
    let stub = false;
    const tableId = SPECS.table ? ids.table : externalTableId(sim);
    if (!tableId) throw new Error(SPECS.table ? 'bordet kan inte simuleras (se problems)' : 'inget bord: --table eller ett bord-id i placeringen');
    if (!SPECS.table && !(sim.layerAssets ?? []).some((a) => a.id === tableId && a.role === 'table')) {
      if (!s.synthetic) throw new Error(`bordet ${tableId} saknas i produktionens bibliotek`);
      sim.layerAssets = [...(sim.layerAssets ?? []), stubTable(tableId)]; stub = true;
    }
    if (!ids.bg) throw new Error('bakgrunden kan inte simuleras (se problems)');
    sim = mergeLane(sim, buildLane(sim, { bgId: ids.bg, loopId: ids.loop, tableId }));
    validateProject(sim);
    const lane = sim.lanes.find((l) => l.id === D.lane);
    if (lane.backgroundExperience) validateBackgroundExperience(lane.backgroundExperience, { assets: sim.layerAssets, allowed: lane.layers.background.allowed });
    const bank = nativeFilmedBankState(sim, inventory, D.id);
    const speech = SPEECH.filter((p) => speechSlotStandard(sim, D.id, p.classification.eventId, p.classification.situation)?.videoGenerationId === prodFor(p, videos)?.id).length;
    const policy = sim.dealerIdlePolicies.find((r) => r.dealerId === D.id).policy;
    const variantsBound = VARIANTS.filter((p) => policy.variants.some((v) => v.videoId === prodFor(p, videos)?.id)).length;
    const clipMap = dealerClipMap(sim, recordsOf(videos), { dealerId: D.id }).clips.filter((r) => r.rule)
      .map((r) => ({ name: r.name, use: r.use, tags: r.tags, rule: r.rule, description: r.description, durationMs: r.durationMs }));
    // Kuvertets storlek: bolagets miljöer + den nya infångade ur samma projekt som publiceringen gör (413 över 30 KiB).
    const packageLanes = [...new Set([...(s.catalog?.administration?.rooms ?? []).filter((r) => r.operatorId === CFG.operatorSlug && r.state !== 'archived').map((r) => r.presentationLaneId),
      ...opt('package-lanes', 'kevin-v3-prov,mannen-i-blatt-prov,vera-prov').split(',').filter(Boolean), D.lane])].filter((id) => sim.lanes.some((l) => l.id === id));
    const envelope = (laneIds, project = sim) => {
      try {
        const mediaRows = videos.filter((v) => !v.deletion).map((v) => ({ id: v.id, sha256: v.sha256, size: v.bytes, contentType: v.contentType ?? 'video/mp4', classification: v.classification,
          pathname: `croupier/media/dealers/${v.dealer ?? v.classification?.dealerId}/review/uploads/${v.id}/${v.sha256}.mp4`, ...(v.revision ? { revision: v.revision } : {}), ...(v.mediaTiming ? { mediaTiming: v.mediaTiming } : {}) }));
        const value = { ...project, revision: project.revision ?? 'studio-sim' };
        const captured = PACKAGE.captureFrozenPresentation({ snapshot: { projectDocument: { kind: 'project', revision: value.revision, value }, administrationDocument: { kind: 'administration', revision: 'studio-sim', value: {} }, mediaRows },
          selectedLaneIds: laneIds, inventory, requiredIdleDealerIds: PACKAGE.selectedRegisteredIdleDefaults(value, laneIds) });
        const env = PACKAGE.encodePresentationPackage(captured.presentation, { allowExtended: true });
        return { lanes: laneIds, format: env.format, chars: env.data.length, limit: 30 * 1024 };
      } catch (e) { return { lanes: laneIds, error: `${e.code ?? ''} ${e.statusCode === 413 ? '413 för stort' : e.message}`.trim() }; }
    };
    const withoutMotion = (() => { const p = clone(sim), l = p.lanes.find((x) => x.id === D.lane); delete l.backgroundExperience; return p; })();
    return { ok: true, synthetic: Boolean(s.synthetic), profile: { id: fp.id, base: fp.base, takes: Object.keys(fp.takes).length },
      envelope: { withMotion: envelope(packageLanes), withoutMotion: lane.backgroundExperience ? envelope(packageLanes, withoutMotion) : null, laneOnly: envelope([D.lane]) },
      idleBound: ownDealerIdle(sim, inventory, D.id)?.id === prodFor(IDLE, videos)?.id,
      idle: { base: policy.base.map((r) => r.durationMs), variants: `${variantsBound}/${VARIANTS.length}`, policyVariants: policy.variants.length,
        automaticSharePercent: Math.round(idleShareEstimate(policy).automaticShare * 1000) / 10, preview: idlePreview(sim, inventory), clipMap },
      bank: { complete: bank?.complete ?? false, bound: bank?.entries?.length ?? 0, missing: bank?.missing ?? null, reason: bank?.reason ?? null },
      speechSlots: `${speech}/${SPEECH.length}`, lines: sim.lines.filter((l) => l.dealerId === D.id).length,
      // Fack som ett projekt först får när något binds dit (seed-events.mjs DEFERRED_SEED_EVENT_IDS, i dag transition.scene).
      deferredEventsAbsent: [...DEFERRED_SEED_EVENT_IDS].filter((id) => !sim.events.some((e) => e.id === id)), fixedEnvironment: fixedEnvironment(sim, D.lane),
      lane: { id: lane.id, label: lane.label, background: lane.layers.background.allowed, table: lane.layers.table.allowed, tableStub: stub, placement: LOCAL.placement?.source ?? null,
        composition: { desktop: lane.composition.desktop, mobile: lane.composition.mobile, tableFront: lane.composition.tableFront, blackjackTables: lane.composition.blackjackTables.map((r) => r.tableId) },
        experienceBytes: lane.backgroundExperience ? canonicalStudioJson(lane.backgroundExperience).length : 0, profileVersion: lane.backgroundExperience?.profile.schemaVersion ?? null },
      forge: { tableManifestBinding: SPECS.table ? studioManifest('table', { tableId, bgId: ids.bg }, lane.composition)?.binding ?? null : null } };
  } catch (e) { return { ok: false, error: e?.errors?.join(' | ') ?? `${e.code ?? ''} ${e.message} ${e.filmedProfileDetails ? JSON.stringify(e.filmedProfileDetails).slice(0, 400) : ''}`.trim() }; }
}

// ---------- regressionsprov mot äldre kvitton (--compare) ----------
function expandReceipts(spec) {
  return spec.split(',').filter(Boolean).flatMap((item) => {
    const full = path.resolve(HERE, item);
    if (!item.includes('*')) return [full];
    const dir = path.dirname(full), re = new RegExp(`^${path.basename(full).replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`);
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => re.test(f)).sort().map((f) => path.join(dir, f)) : [];
  });
}
function compareReceipts(sim) {
  const files = expandReceipts(opt('compare', ''));
  const rows = files.flatMap((f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)));
  const byKey = new Map(PLANNED.map((p) => [p.key, p]));
  const clipRows = rows.filter((r) => r.step === 'clips' && r.key);
  const clips = { receipts: clipRows.length, planned: PLANNED.length, same: 0, shaMismatch: [], labelMismatch: [], notPlanned: [], notInReceipts: [] };
  for (const r of clipRows) {
    const p = byKey.get(r.key);
    if (!p) { clips.notPlanned.push(r.key); continue; }
    if (p.sha256 !== r.sha256) clips.shaMismatch.push(r.key);
    else if (p.classification.label !== r.label) clips.labelMismatch.push(`${r.key}: ${r.label} ≠ ${p.classification.label}`);
    else clips.same += 1;
  }
  const inReceipts = new Set(clipRows.map((r) => r.key));
  clips.notInReceipts = PLANNED.filter((p) => !inReceipts.has(p.key)).map((p) => p.key);
  const timingRows = rows.filter((r) => r.step === 'timing' && r.key);
  const timing = { receipts: timingRows.length, same: 0, mismatch: [] };
  for (const r of timingRows) { const f = byKey.get(r.key)?.local?.mediaTiming?.video.frameCount; if (f === r.frames) timing.same += 1; else timing.mismatch.push(`${r.key}: kvitto ${r.frames}, lokalt ${f}`); }
  const fitKeys = new Set(rows.filter((r) => r.step === 'fit' && r.key).map((r) => r.key));
  const eligible = PLANNED.filter((p) => clipFitEligible(p.written ?? p.classification));
  const fit = { receipts: fitKeys.size, plannedEligible: eligible.length, missing: eligible.filter((p) => !fitKeys.has(p.key)).map((p) => p.key) };
  const profileRow = rows.findLast((r) => r.step === 'bindings' && r.filmedProfile), linesRow = rows.findLast((r) => r.step === 'bindings' && r.lines !== undefined);
  const verify = rows.findLast((r) => r.step === 'verify' && r.checks?.bank);
  const laneRow = rows.findLast((r) => r.step === 'lanes' && r.table);
  const eq = (a, b) => ({ receipt: a ?? null, simulated: b ?? null, same: a !== undefined && a !== null && same(a, b) });
  const result = { files: files.map(rel), clips, timing, fit,
    filmedProfile: eq(profileRow?.filmedProfile, sim.profile?.id),
    lines: (() => {
      const row = eq(linesRow?.lines, sim.lines), absent = sim.deferredEventsAbsent ?? [];
      if (!row.same && sim.synthetic && row.receipt === sim.lines + absent.length) Object.assign(row, { same: true, note: `förklarat: produktionen hade facket ${absent.join(', ')}; det tomma projektet får det först när något binds dit` });
      return row;
    })(),
    bank: eq(verify?.checks?.bank && { complete: verify.checks.bank.complete, bound: verify.checks.bank.bound }, { complete: sim.bank?.complete, bound: sim.bank?.bound }),
    speechSlots: eq(verify?.checks?.speechSlots, sim.speechSlots),
    laneTable: eq(laneRow?.table, sim.lane?.table?.[0]) };
  result.ok = clips.shaMismatch.length + clips.labelMismatch.length + clips.notPlanned.length + clips.notInReceipts.length + timing.mismatch.length + fit.missing.length === 0
    && ['filmedProfile', 'lines', 'bank', 'speechSlots', 'laneTable'].every((k) => result[k].receipt === null || result[k].same);
  return result;
}

// ---------- skrivsteg ----------
let budget = MAX;
const spend = () => { if (budget <= 0) return false; budget -= 1; return true; };
const blobPut = async (pathname, bytes, { token, contentType }) => {
  const { put } = studioRequire('@vercel/blob/client');
  const stored = await put(pathname, bytes, { access: 'private', token, contentType, multipart: bytes.length > 5 * 1024 * 1024 });
  if (stored.pathname !== pathname) throw new Error(`Blob-målet avviker: ${stored.pathname}`);
};
async function retrying(work, { attempts = 10, wait = 3000, when = (e) => e.status === 503 && /busy/.test(e.code ?? '') } = {}) {
  for (let attempt = 1; ; attempt += 1) { try { return await work(); } catch (e) { if (attempt < attempts && when(e)) { await sleep(wait); continue; } throw e; } }
}

const step = {
  async dealers(s) {
    if (s.project.dealers.some((x) => x.id === D.id)) { log(`  finns: dealer ${D.id}`); return; }
    if ((s.project.dealerTrash ?? []).some((x) => x.dealer?.id === D.id)) throw new Error(`${D.id} ligger i papperskorgen`);
    if (!spend()) return;
    const r = await admin.post('/admin-app/api/forge/dealers', { dealerId: D.id, label: D.label });
    receipt({ step: 'dealers', dealerId: D.id, revision: r.revision }); log(`  skapad: dealer ${D.id} "${D.label}"`);
  },
  async clips(s) {
    if (!s.project.dealers.some((x) => x.id === D.id)) throw new Error(`dealern ${D.id} saknas (kör dealers)`);
    for (const p of PLANNED) {
      if (prodFor(p, s.videos)) continue;
      if (!spend()) return;
      const bytes = readVerified(p.file, p);
      const grant = await admin.post('/admin-app/api/videos/upload', { operation: 'prepare', sha256: p.sha256, size: p.size, contentType: 'video/mp4', classification: clone(p.classification) });
      if (grant.pathname !== `croupier/media/dealers/${D.id}/review/uploads/${grant.id}/${p.sha256}.mp4`) throw new Error('oväntad grant-sökväg');
      await blobPut(grant.pathname, bytes, { token: grant.clientToken, contentType: 'video/mp4' });
      const done = await admin.post('/admin-app/api/videos/upload', { operation: 'commit', ticket: grant.ticket });
      if (done.id !== grant.id) throw new Error('commit-svaret avviker');
      receipt({ step: 'clips', key: p.key, id: done.id, sha256: p.sha256, label: p.classification.label, duplicate: done.duplicate });
      log(`  uppladdad: ${p.classification.label} → ${done.id}`);
    }
  },
  async timing(s) {
    for (const p of PLANNED) {
      const v = prodFor(p, s.videos);
      if (!v) throw new Error(`klippet ${p.key} saknas (kör clips)`);
      const local = p.local?.mediaTiming;
      if (v.mediaTiming) { if (local && !same(withoutMediaId(v.mediaTiming), withoutMediaId(local))) log(`  AVVIKER (redan mätt): ${p.classification.label}`); continue; }
      if (!spend()) return;
      const res = await retrying(() => admin.post('/admin-app/api/videos/measure-timing', { id: v.id, sha256: v.sha256, expectedRevision: v.revision }));
      const match = Boolean(local) && same(withoutMediaId(res.media?.mediaTiming), withoutMediaId(local));
      receipt({ step: 'timing', id: v.id, key: p.key, frames: res.media?.mediaTiming?.video?.frameCount, matchesLocal: match });
      log(`  speltid: ${p.classification.label} ${res.media?.mediaTiming?.video?.frameCount} rutor ${match ? '= lokal mätning' : 'AVVIKER från lokal mätning'}`);
    }
  },
  async bindings(s) {
    const dealer = s.project.dealers.find((x) => x.id === D.id);
    if (!dealer) throw new Error(`dealern ${D.id} saknas`);
    const missing = PLANNED.filter((p) => !prodFor(p, s.videos)?.mediaTiming).map((p) => p.key);
    if (missing.length) throw new Error(`klipp saknas eller saknar speltid: ${missing.join(', ')}`);
    // 1. Landningar: Admins "Importera profil" (dealer-filmed-profile.mjs), servern binder varje sha256 till dealerns klipp.
    let wanted;
    try { wanted = importedFilmedProfile({ dealerId: D.id, profile: clone(FACTORY_PROFILE), records: recordsOf(s.videos) }); }
    catch (e) { throw new Error(`landningsimporten skulle nekas: ${e.code ?? e.message} ${JSON.stringify(e.filmedProfileDetails ?? {}).slice(0, 400)}`); }
    let project = s.project;
    if (!same(dealer.filmedProfile, wanted)) {
      if (!spend()) return;
      await admin.put(`/admin-app/api/dealers/${D.id}/filmed-profile`, { expectedRevision: project.revision, profile: clone(FACTORY_PROFILE) });
      project = (await admin.get('/admin-app/api/project')).project;
      receipt({ step: 'bindings', filmedProfile: project.dealers.find((x) => x.id === D.id)?.filmedProfile?.id, revision: project.revision });
      log(`  landningar: ${wanted.id} (${Object.keys(wanted.takes).length} tagningar)`);
    } else log(`  oförändrat: landningar ${wanted.id}`);
    // 2. Klippkarta: grundloop + vilovarianter, skon, givbanken, tio tysta gester.
    const next = buildBindings(project, s.inventory);
    if (same(next, project)) { log('  oförändrat: klippkarta, vila, gester'); return; }
    if (!spend()) return;
    const r = await admin.put('/admin-app/api/project', { project: next, expectedRevision: project.revision });
    const policy = next.dealerIdlePolicies.find((row) => row.dealerId === D.id).policy;
    receipt({ step: 'bindings', revision: r.project?.revision, lines: next.lines.filter((l) => l.dealerId === D.id).length,
      idle: { base: policy.base, variants: policy.variants.map((v) => ({ videoId: v.videoId, durationMs: v.durationMs, use: v.use, automatic: v.automatic, description: v.description ?? null })) } });
    log(`  sparat utkast (projekt ${r.project?.revision}): grundloop + ${policy.variants.length} vilovarianter`);
    const fp = await admin.get(`/admin-app/api/dealers/${D.id}/filmed-profile`);
    const unbound = (fp.takes ?? []).filter((t) => t.status !== 'bound').map((t) => t.key);
    log(`  landningar i produktionen: ${fp.source} ${fp.profile?.id ?? ''}, ${(fp.takes ?? []).length} tagningar${unbound.length ? `, obundna: ${unbound.join(',')}` : ', alla bundna'}`);
  },
  async fit(s) {
    let videos = s.videos;
    const base = ownDealerIdle(s.project, s.inventory, D.id);
    if (!base || base.id !== prodFor(IDLE, videos)?.id) throw new Error('grundloopen är inte kopplad som dealerns basloop (kör bindings)');
    if (FIT_MODE === 'identity') {
      // Identitet utan mätning: samma klassningsväg som Admins klippassning sparar (POST /admin-app/api/videos/classify, v44).
      for (const p of PLANNED) {
        const v = prodFor(p, videos);
        if (!v) throw new Error(`klippet ${p.key} saknas`);
        if (!clipFitEligible(v.classification)) continue;
        if (v.classification.sourceFit && !flag('refit')) continue;
        if (!spend()) return;
        const saved = await admin.post('/admin-app/api/videos/classify', { id: v.id, sha256: v.sha256, previous: v.classification, metadata: { ...v.classification, sourceFit: clone(IDENTITY_FIT) } });
        videos = saved.videos ?? (await admin.get('/admin-app/api/videos')).videos;
        receipt({ step: 'fit', mode: 'identity', id: v.id, key: p.key, lead: 0, cuts: [], fits: IDENTITY_FIT.fits, saved: true });
        log(`  passning (identitet): ${p.classification.label}`);
      }
      return;
    }
    for (const p of PLANNED) {
      const v = prodFor(p, videos);
      if (!v) throw new Error(`klippet ${p.key} saknas`);
      if (!clipFitEligible(v.classification)) continue;
      if (!v.mediaTiming) throw new Error(`${p.key} saknar speltid (kör timing)`);
      if (v.classification.sourceFit && !flag('refit')) continue;
      if (p !== IDLE && !prodFor(IDLE, videos)?.classification?.sourceFit) throw new Error('grundloopen ska mätas först (den ger dealerns ram)');
      if (!spend()) return;
      const res = await retrying(() => admin.post('/api/studio-clip-fit', { id: v.id, sha256: v.sha256, expectedRevision: v.revision }),
        { attempts: 30, wait: 6000, when: (e) => /busy/.test(e.code ?? '') || [502, 504].includes(e.status) });
      if (res.media?.id !== v.id || res.media.sha256 !== v.sha256) throw new Error('mätningens identitet avviker');
      const sourceFit = validateDealerSourceFit(res.sourceFit);
      const stored = same(sourceFit, v.classification.sourceFit);
      if (!stored) {
        const saved = await admin.post('/admin-app/api/videos/classify', { id: v.id, sha256: v.sha256, previous: v.classification, metadata: { ...v.classification, sourceFit } });
        videos = saved.videos ?? (await admin.get('/admin-app/api/videos')).videos;
      }
      const identity = same(sourceFit.fits, [[1, 0, 0]]);
      receipt({ step: 'fit', id: v.id, key: p.key, frame: res.frame, isReference: res.reference?.isReference, lead: sourceFit.lead, cuts: sourceFit.cuts, fits: sourceFit.fits, warnings: res.warnings ?? [], saved: !stored });
      log(`  passning: ${p.classification.label} lead ${sourceFit.lead} cuts ${JSON.stringify(sourceFit.cuts)} fits ${JSON.stringify(sourceFit.fits)}${p === IDLE ? (identity ? ' (ram = identitet)' : ' OBS: grundloopens ram är inte identitet') : ''}${(res.warnings ?? []).length ? ` varningar: ${JSON.stringify(res.warnings).slice(0, 200)}` : ''}`);
    }
  },
  async materials(s) {
    let project = s.project;
    for (const spec of LAYER_SPECS) {
      const m = LOCAL.materials.get(spec.key);
      if (assetFor(spec.key, project)) { log(`  finns: ${spec.label}`); continue; }
      if (!m?.measured) throw new Error(`${spec.dir}: materialet är inte kontrollerat (se problems)`);
      if (!spend()) return;
      const bytes = readVerified(m.file, m);
      const body = { operation: 'prepare', sha256: m.sha256, size: m.size, contentType: m.contentType, role: spec.role, label: spec.label,
        width: m.measured.width, height: m.measured.height, ...(spec.role === 'table' ? { game: 'blackjack' } : {}), ...(m.measured.video ? { video: m.measured.video } : {}) };
      const grant = await admin.post('/admin-app/api/layer-assets/upload', body);
      await blobPut(grant.pathname, bytes, { token: grant.clientToken, contentType: m.contentType });
      const done = await retrying(() => admin.post('/admin-app/api/layer-assets/upload', { operation: 'commit', ticket: grant.ticket }),
        { attempts: 4, when: (e) => e.status === 409 || /busy/.test(e.code ?? '') });
      project = done.project ?? (await admin.get('/admin-app/api/project')).project;
      receipt({ step: 'materials', key: spec.key, id: done.id, role: spec.role, sha256: m.sha256, label: spec.label, duplicate: done.duplicate ?? false });
      log(`  material: ${spec.label} → ${done.id}`);
    }
  },
  async lanes(s) {
    const bg = assetFor('bg', s.project), loop = assetFor('loop', s.project), tableId = tableIdFor(s.project);
    if (!bg) throw new Error('bakgrunden saknas i biblioteket (kör materials)');
    if (!tableId) throw new Error('bordet saknas i biblioteket (kör materials) eller ange --table');
    const lane = buildLane(s.project, { bgId: bg.id, loopId: loop?.id, tableId });
    const existing = s.project.lanes.find((l) => l.id === D.lane);
    if (existing && same(existing, lane)) { log(`  oförändrat: miljö ${D.lane}`); return; }
    if (existing && !flag('replace-lane')) { log(`  finns: miljö ${D.lane} (avviker från den byggda; --replace-lane skriver över)`); return; }
    const next = validateProject(mergeLane(s.project, lane));
    if (!fixedEnvironment(next, D.lane)) throw new Error('miljön är inte fast (exakt en tillåten bakgrund)');
    if (lane.backgroundExperience) validateBackgroundExperience(lane.backgroundExperience, { assets: next.layerAssets, allowed: lane.layers.background.allowed });
    if (!spend()) return;
    const r = await admin.put('/admin-app/api/project', { project: next, expectedRevision: s.project.revision });
    receipt({ step: 'lanes', revision: r.project?.revision, lane: D.lane, background: bg.id, table: tableId, placement: LOCAL.placement?.source, composition: lane.composition,
      experience: lane.backgroundExperience ? { versionId: lane.backgroundExperience.versionId, profileSchemaVersion: lane.backgroundExperience.profile.schemaVersion, loop: loop?.id } : null });
    log(`  miljö: ${D.lane} "${D.laneLabel}" (projekt ${r.project?.revision}; bord ${tableId}; placering ${LOCAL.placement?.source}${lane.backgroundExperience ? '; med rörelseklipp' : ''})`);
  },
  async forge(s) {
    const base = `/admin-app/api/forge/${D.id}/studio`;
    let state = await admin.get(base);
    const idle = prodFor(IDLE, s.videos), bg = assetFor('bg', s.project), tableId = tableIdFor(s.project);
    const table = (s.project.layerAssets ?? []).find((a) => a.id === tableId && a.role === 'table') ?? null;
    let chairId = null;
    const chair = CHAIR ? LOCAL.materials.get('chair') : null;
    if (CHAIR) {
      if (!chair?.measured) throw new Error('stolen är inte kontrollerad (se problems)');
      const manifest = studioManifest('chair', { tableId, bgId: bg?.id }, null) ?? chair.manifest;
      chairId = uuidFrom(`${SCRIPT}:chair:${D.id}:${chair.sha256}:${manifest.assetVersion}`);
      if ((state.materials ?? []).some((x) => x.id === chairId)) log(`  finns: ${CHAIR.label}`);
      else {
        if (!spend()) return;
        const form = new FormData();
        form.append('file', new Blob([readVerified(chair.file, chair)], { type: chair.contentType }), path.basename(chair.file));
        form.append('metadata', JSON.stringify({ requestId: chairId, expectedRevision: state.revision ?? null, label: CHAIR.label, role: 'chair', manifest }));
        const r = await admin.request('POST', `${base}/materials`, { form });
        if (r.material?.sha256 !== chair.sha256 || !same(r.material.manifest, manifest)) throw new Error('studiomaterialet avviker');
        receipt({ step: 'forge', material: chairId, revision: r.revision }); log(`  studiomaterial: ${CHAIR.label}`);
        state = await admin.get(base);
      }
    }
    if (!CFG.forgeVersion) return;
    if (!idle || !bg || !table) throw new Error('versionen kräver grundloopen, bakgrunden och bordet i produktionen');
    const composition = compositionFor(tableId, { material: Boolean(SPECS.table) });
    const given = LOCAL.placement?.studioVersion?.body ?? {};
    const manifests = { background: studioManifest('background', { tableId, bgId: bg.id, chairId }, composition),
      ...(SPECS.table ? { table: studioManifest('table', { tableId, bgId: bg.id, chairId }, composition) } : {}) };
    const versionId = uuidFrom(`${SCRIPT}:version:${D.id}:${idle.sha256}:${bg.sha256}:${table.sha256}:${chair?.sha256 ?? '-'}`);
    if ((state.versions ?? []).some((x) => x.id === versionId)) { log('  finns: Dealer Studio-version'); return; }
    if (!spend()) return;
    const r = await admin.post(base, { requestId: versionId, expectedRevision: state.revision ?? null,
      title: String(given.title ?? `${D.label} · ${D.room} (vila)`).slice(0, 120),
      description: String(given.description ?? `Grundloopen, bakgrund ${SPECS.bg.dir}, bord ${SPECS.table?.dir ?? tableId}${CHAIR ? `, stol ${CHAIR.dir}` : ''}. Placering: ${LOCAL.placement?.source}. Kandidat, inget godkännande.`).slice(0, 2000),
      framing: clone(given.framing ?? { fit: 'contain', zoom: 1, x: 0, y: 0 }),
      sourceMediaId: idle.id, backgroundId: bg.id, tableId: table.id, ...(chairId ? { chairId } : {}), manifests });
    if (r.version?.source?.sha256 !== idle.sha256 || r.version.background?.id !== bg.id || r.version.table?.id !== table.id || (chairId && r.version.chair?.id !== chairId)) throw new Error('versionen avviker');
    receipt({ step: 'forge', version: versionId, sequence: r.version.sequence, revision: r.revision, table: table.id, manifests: Object.fromEntries(Object.entries(manifests).map(([k, m]) => [k, { assetVersion: m.assetVersion, binding: m.binding }])) });
    log(`  version ${r.version.sequence}: ${r.version.title}`);
  },
  async lobby(s) {
    // Lobbymedia (v47) härleds av spelmotorn ur grundloopen och lagras via Admin (dealer-lobby-media-api.mjs); webbläsaren bär bytes.
    const base = ownDealerIdle(s.project, s.inventory, D.id);
    receipt({ step: 'lobby', skipped: true, reason: 'lobbymedia görs i Admin (klippkartan, lobbybild/lobbyloop ur grundloopen)', source: base ? { id: base.id, sha256: base.sha256 } : null });
    log(`  HOPPAR ÖVER lobby: gör lobbybild och lobbyloop i Admin. Grundloopen ${base ? `(${base.id}) godtas av ownDealerIdle` : 'saknas ännu'}.`);
  },
  async operator(s) {
    if (s.catalog?.error) throw new Error(`katalogen kunde inte läsas: ${s.catalog.error}`);
    if (operatorsOf(s).some((o) => o.slug === CFG.operatorSlug || o.id === CFG.operatorSlug)) { log(`  finns: bolag ${CFG.operatorSlug}`); return; }
    if (!spend()) return;
    try {
      const r = await admin.post('/admin-app/api/admin/operator-create', { slug: CFG.operatorSlug, name: CFG.operatorName });
      receipt({ step: 'operator', operatorId: r.operator?.id, missingRoles: r.missingRoles ?? [] }); log(`  bolag: ${r.operator?.id}`);
    } catch (e) { if (e.status === 409) log(`  finns: bolag ${CFG.operatorSlug} (409)`); else throw e; }
  },
  async rooms(s) {
    if (roomsOf(s).length) { log(`  finns: spelbord ${roomsOf(s).map((r) => r.name).join(', ')}`); return; }
    const q = new URLSearchParams({ operatorId: CFG.operatorSlug, presentationLaneId: D.lane });
    const pre = await admin.get(`/admin-app/api/admin/presentation-room?${q}`);
    if (pre.rooms?.length) { log(`  finns: spelbord ${pre.rooms.map((r) => r.name).join(', ')}`); return; }
    if (!pre.ready) {
      const hint = pre.reason === 'presentation_package_too_large' ? (CFG.motion ? ' Kör --apply --step lanes --replace-lane --no-motion och sedan rooms igen (loopen stannar i biblioteket), eller välj ett eget bolag.' : ' Välj ett eget bolag (--operator-slug).') : '';
      throw new Error(`spelbordet ${D.room} är inte redo: ${pre.reason ?? '?'} ${pre.conflictCode ?? ''}.${hint}`);
    }
    if (!spend()) return;
    const body = { operatorId: CFG.operatorSlug, presentationLaneId: D.lane, name: D.room, idempotencyKey: uuidFrom(`${SCRIPT}:${CFG.operatorSlug}:${D.lane}`),
      expectedProjectRevision: pre.projectRevision, expectedAdministrationRevision: pre.administrationRevision, expectedPackageRevision: pre.packageRevision ?? null, gameConfig: CFG.gameConfig };
    const r = await admin.post('/admin-app/api/admin/presentation-room', body);
    receipt({ step: 'rooms', room: r.room?.id, name: D.room, idempotencyKey: body.idempotencyKey, packageRevision: r.packageRevision, configVersion: r.published?.configVersion, duplicate: r.duplicate, playUrl: r.playUrl });
    log(`  spelbord: ${D.room} → ${r.room?.id} (version ${r.packageRevision}, ${r.room?.state}) ${r.playUrl ?? ''}`);
  },
  async verify() { await report(await prodState(), { final: true }); },
};

// ---------- rapport ----------
async function report(s, { final = false } = {}) {
  const dealer = s.project.dealers.find((d) => d.id === D.id);
  const mapped = PLANNED.map((p) => [p, prodFor(p, s.videos)]);
  const registered = mapped.filter(([, v]) => v);
  const lane = s.project.lanes.find((l) => l.id === D.lane);
  const policy = s.project.dealerIdlePolicies?.find((r) => r.dealerId === D.id)?.policy ?? null;
  let bank = null; try { bank = dealer ? nativeFilmedBankState(s.project, s.inventory, D.id) : null; } catch { bank = null; }
  const out = {
    production: s.synthetic ? { synthetic: 'tomt projekt (createEmptyProject), ingen inloggning' } : { projectRevision: s.project.revision, dealers: s.project.dealers.map((d) => d.id), lanes: s.project.lanes.map((l) => l.id), layerAssets: (s.project.layerAssets ?? []).length,
      videos: s.videos.length, operators: operatorsOf(s).map((o) => o.slug), rooms: roomsOf(s).map((r) => ({ name: r.name, state: r.state, published: r.published, playable: r.playable })),
      ...(s.catalog?.error ? { catalogError: s.catalog.error } : {}) },
    toCreate: {
      dealer: dealer ? null : D.id,
      clips: PLANNED.length - registered.length,
      timing: PLANNED.filter((p) => !prodFor(p, s.videos)?.mediaTiming).length,
      filmedProfile: dealer?.filmedProfile ? null : 'saknas',
      bindings: !dealer ? 'dealer saknas' : !ownDealerIdle(s.project, s.inventory, D.id) ? 'grundloop ej kopplad' : !bank?.complete ? 'givbanken ofullständig'
        : VARIANTS.some((p) => !policy?.variants.some((v) => v.videoId === prodFor(p, s.videos)?.id)) ? 'vilovarianter ej kopplade'
        : BASES.some((p) => !policy?.base.some((v) => v.videoId === prodFor(p, s.videos)?.id)) ? 'grundloopar ej kopplade' : null,
      fit: registered.filter(([, v]) => clipFitEligible(v.classification) && !v.classification.sourceFit).length + (PLANNED.length - registered.length),
      materials: LAYER_SPECS.filter((m) => !assetFor(m.key, s.project)).map((m) => m.label),
      lane: lane ? null : D.lane,
      forge: !s.forge || s.forge.error ? 'okänt (dealern saknas)' : CHAIR && !(s.forge.materials ?? []).some((m) => m.role === 'chair' && m.sha256 === LOCAL.materials.get('chair')?.sha256) ? 'stol'
        : CFG.forgeVersion && !(s.forge.versions ?? []).length ? 'version' : null,
      operator: s.synthetic ? 'okänt (ingen inloggning)' : operatorsOf(s).some((o) => o.slug === CFG.operatorSlug) ? null : CFG.operatorSlug,
      room: roomsOf(s).length ? null : D.room,
    },
    checks: {
      clipsRegistered: `${registered.length}/${PLANNED.length}`,
      timingEqualsLocal: registered.filter(([p, v]) => v.mediaTiming && p.local?.mediaTiming && same(withoutMediaId(v.mediaTiming), withoutMediaId(p.local.mediaTiming))).length,
      fitMeasured: registered.filter(([, v]) => v.classification.sourceFit).length,
      baseFit: prodFor(IDLE, s.videos)?.classification?.sourceFit?.fits ?? null,
      bank: bank ? { complete: bank.complete, bound: bank.entries?.length ?? 0, missing: bank.missing } : null,
      idleVariants: `${VARIANTS.filter((p) => policy?.variants.some((v) => v.videoId === prodFor(p, s.videos)?.id)).length}/${VARIANTS.length}`,
      speechSlots: `${SPEECH.filter((p) => { try { return speechSlotStandard(s.project, D.id, p.classification.eventId, p.classification.situation)?.videoGenerationId === prodFor(p, s.videos)?.id && prodFor(p, s.videos); } catch { return false; } }).length}/${SPEECH.length}`,
      laneFixed: lane ? fixedEnvironment(s.project, D.lane) : null,
      laneTable: lane ? lane.layers.table.allowed : null,
      duplicates: PLANNED.filter((p) => s.videos.filter((v) => !v.deletion && prodKey(v.classification, v.sha256) === prodKeyOf(p)).length > 1).map((p) => p.key),
    },
  };
  if (final) {
    out.final = true;
    try { out.publicRooms = await (await fetch(`${ORIGIN}/api/operators/${CFG.operatorSlug}/rooms`, { headers: { accept: 'application/json', 'user-agent': UA } })).json(); } catch (e) { out.publicRooms = { error: e.message }; }
  } else out.simulation = simulate(s);
  log(JSON.stringify(out, null, 1));
  receipt({ step: final ? 'verify' : 'plan', ...out });
  return out;
}

// ---------- körning ----------
const offline = await offlineChecks();
receipt({ step: 'offline', ...offline });
log(JSON.stringify({ ...offline, files: `${offline.files.length} filer (se kvittot)` }, null, 1));
printProblems();
if (VALIDATE) {
  if (DELIVERY) {
    const sim = simulate(emptyState());
    receipt({ step: 'simulation', ...sim });
    log(`\nSimulering mot ett tomt projekt (ingen inloggning, inget nätverk):\n${JSON.stringify(sim, null, 1)}`);
    if (!sim.ok) problem('simulation', sim.error);
    if (opt('compare', null)) {
      const cmp = compareReceipts(sim);
      receipt({ step: 'compare', ...cmp });
      log(`\nJämförelse med kvitton:\n${JSON.stringify(cmp, null, 1)}`);
      if (!cmp.ok) problem('compare', 'avvikelse mot kvittona (se ovan)');
    }
  } else log('\nIngen simulering: dealern är inte levererad (klippkarta.json och admin_export/filmed_profile.json saknas). Material och placering är kontrollerade ovan.');
  log(`\nVALIDATE klart: ${LOCAL.problems.length} problem, ${LOCAL.warnings.length} varningar. Ingen inloggning, inget nätverk, inget skrivet.`);
  process.exit(LOCAL.problems.length ? 1 : 0);
}
// Utan dealern går bara materialsteget att köra (bakgrund, loop och bord till biblioteket).
if (!DELIVERY && !(APPLY && RUN_STEPS.length && RUN_STEPS.every((s) => s === 'materials'))) die(`dealern är inte levererad (${rel(path.join(SRC, 'klippkarta.json'))}); kör --validate för materialen, eller --apply --step materials`);

if (!flag('no-network')) {
  let version = null, capability = null;
  try { version = await (await fetch(`${ENGINE}/__cloud/version`)).json(); } catch {}
  try {
    const r = await fetch(`${ENGINE}/api/presentation/capabilities`, { headers: { 'x-presentation-capability-version': '47' } });
    const text = await r.text(); let body = null; try { body = JSON.parse(text); } catch {}
    capability = { status: r.status, schemaVersion: body?.schemaVersion ?? null, silentGesture: body?.silentGesture ?? null, dealerSourceFit: body?.dealerSourceFit ?? null,
      backgroundExperience: body?.backgroundExperience ?? null, filmedTakeSources: body?.filmedTakeSources ?? null };
  } catch (e) { capability = { error: e.message }; }
  log(`motor: ${version?.commitSha?.slice(0, 9) ?? '?'} · kapabilitet: ${JSON.stringify(capability)}`);
  receipt({ step: 'engine', commitSha: version?.commitSha ?? null, capability });
  if (capability?.silentGesture !== 'speech-slot-gesture-v1' || capability?.dealerSourceFit !== 'reference-plane-v1' || capability?.backgroundExperience !== 'source-bound-profile-v3' || capability?.filmedTakeSources !== 'registered-take-source-v1') {
    problem('engine', 'spelmotorn annonserar inte v35/v40/v44/v45 (tagningskällor, bakgrundshändelse, klippassning, tyst gest)');
    log('  PROBLEM [engine] spelmotorn annonserar inte v35/v40/v44/v45');
  }
} else if (APPLY) die('--apply kräver motorns kapabilitetskontroll (ta bort --no-network)');

// Läget: --state-file (sparat), --prod eller --apply (inloggning), annars produktens tomma projekt (ingen inloggning).
const STATE_FILE = opt('state-file', null);
if (STATE_FILE && APPLY) die('--state-file gäller bara dry-run');
let state;
if (STATE_FILE) {
  const saved = readJson(path.resolve(STATE_FILE));
  state = { project: saved.project, videos: saved.videos ?? [], inventory: { families: [], videos: saved.videos ?? [] }, catalog: saved.catalog ?? { error: 'ingen katalog i state-filen' }, forge: saved.forge ?? null };
  log(`läge ur ${STATE_FILE} (ingen inloggning)`);
} else if (APPLY || flag('prod')) {
  const who = await signIn();
  log(`inloggad som ${who.username} (${who.role})${who.cached ? ' · sparad session' : ''}`);
  state = await prodState();
} else {
  state = emptyState();
  log('ingen inloggning: simulerar mot produktens tomma projekt (--prod läser produktionen, --state-file ett sparat läge)');
}
if (!APPLY) {
  await report(state);
  if (opt('compare', null)) { const cmp = compareReceipts(simulate(state)); receipt({ step: 'compare', ...cmp }); log(`\nJämförelse med kvitton:\n${JSON.stringify(cmp, null, 1)}`); }
  log(`\nDRY-RUN klart: inget skrevs i produktionen. Lokala problem: ${LOCAL.problems.length}.`);
  process.exit(0);
}
for (const name of RUN_STEPS) {
  log(`\n== ${name}`);
  const blocking = LOCAL.problems.filter((p) => STEP_AREAS[name].includes(p.area));
  if (blocking.length) { receipt({ step: name, blocked: blocking }); console.error(`STOPP i ${name}: ${blocking.length} lokala problem (${[...new Set(blocking.map((p) => p.area))].join(', ')}), se ovan.`); process.exit(1); }
  budget = MAX;
  try { await step[name](state); }
  catch (e) { receipt({ step: name, error: e.message, status: e.status ?? null, code: e.code ?? null }); console.error(`FEL i ${name}: ${e.message}`); process.exit(1); }
  state = await prodState();
}
if (!RUN_STEPS.includes('verify') && DELIVERY) await report(state, { final: true });
