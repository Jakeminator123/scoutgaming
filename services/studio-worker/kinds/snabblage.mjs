// Jobbtypen snabblage: en tunn adapter runt snabblägets bibliotek (pipelines/snabblage, källa i SOURCE.md).
// Ett jobb är ett steg (CLI:ts --steg): 'plan' skriver planen ur beskrivningarna, övriga steg kör mot en
// aktuell plan, och betalda steg skickar bara med send: true. Adaptern
//   1. kontrollerar stegets förutsättningar (verktyg, Python-moduler, Dealer Factory, videostudions
//      lib, repots kontrakt, ny-dealers skript) och nekar innan något körs eller betalas,
//   2. hämtar filmbanken och materialbanken ur croupier/bank/<bank>/ när steget behöver dem (lib/bank.mjs),
//   3. speglar ny-dealers skript och Dealer Factorys kod till tillståndet (prepareState),
//   4. kör steget i en egen Node-process (pipelines/snabblage/step.mjs) med en minimal miljö: workerns
//      databasadress, Blob-token och styrtoken når aldrig biblioteket, och RUNWAY_API_KEY bara med send,
//   5. för över bibliotekets PLAN- och BETALT-rader till jobbets journal och sparar plan, status och logg
//      som artefakter under croupier/jobs/<id>/artifacts/.
// Stegets tillstånd (bibliotekets ny-dealer/<namn>/snabblage/, fabrikens dealer_outputs/, banker och skript)
// ligger under STATE_ROOT, som behöver Render-disken (/var/data) för att överleva en omstart; utan den gäller
// det bara tills instansen byts.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, readlink, rename, rm, stat, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHUTDOWN } from '../lib/config.mjs';
import { FILMBANKER, STANDARD_FILMBANK } from '../pipelines/snabblage/lib/kostnad.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PIPELINE = join(HERE, '..', 'pipelines', 'snabblage');
const STEP_SCRIPT = join(PIPELINE, 'step.mjs');
/** ny-dealers återanvända skript (källa: pipelines/snabblage/skript/SOURCE.md), speglade till tillståndets rot före steget. */
export const SKRIPT_ROOT = join(PIPELINE, 'skript');
/** Render-disken när tjänsten har en (render.yaml), annars tmp (inte beständigt). */
export const STATE_ROOT = existsSync('/var/data') ? '/var/data/snabblage' : join(tmpdir(), 'studio-worker-snabblage');
/** Det imagen installerar (Dockerfile): Dealer Factorys kod och venv, och Python med numpy, Pillow och scipy. */
export const IMAGE = Object.freeze({ dealerFactory: '/opt/dealer-factory', dealerFactoryPython: '/opt/dealer-factory/.venv/bin/python', python: '/opt/snabblage-py/bin/python' });
/**
 * Filmbanken (Dealer Factorys indata) och materialbanken (ny-dealers material 31, 36, 37 och 38) i Blob. bank är kravet
 * utan kedjans eget val: PAOW (paow-v1 och paow_andas.mp4), som en kedja från före Standard 2 har. Vilken filmbank en
 * kedja använder står i dess indata (filmbankFor); nya planer får STANDARD_FILMBANK (Standard 2, astrid2-v1).
 */
export const BANKS = Object.freeze({ bank: 'paow', material: 'snabblage-material' });
/** Filmbankerna som workern kan hämta (bibliotekets kostnad.mjs FILMBANKER): paow och astrid2. */
export const FILMBANKS = Object.freeze(Object.keys(FILMBANKER));
export { STANDARD_FILMBANK };
/** Rötterna för en kedjas filmbank: filmbanken hämtas till <tillstånd>/bank/<bank>/ (PAOW som förut i bank/paow/). */
export function bankRoots(roots, filmbank = BANKS.bank) {
  if (!FILMBANKS.includes(filmbank)) throw failure('snabblage_filmbank_okand', `okänd filmbank ${String(filmbank).slice(0, 40)}`);
  return filmbank === BANKS.bank ? roots : Object.freeze({ ...roots, bank: join(dirname(roots.bank), filmbank) });
}
export const PAID = new Set(['portratt', 'bakgrund', 'stol', 'dealer', 'omgor', 'entre', 'loopar']);
export const LABELS = Object.freeze({ plan: 'Plan', status: 'Status', portratt: 'Porträtt', bakgrund: 'Bakgrund', bord: 'Bord', stol: 'Stol', dealer: 'Dealer', omgor: 'Gör om klipp',
  placering: 'Placering', scen: 'Scen', entre: 'Entré och utgång', loopar: 'Zonloopar', lobbymedia: 'Lobbymedia', paket: 'Paket' });

// Vad varje steg kräver: bibliotekets README, KRAVER i lib/planera.mjs och det stegets kod faktiskt laddar och startar.
// runway läggs till när steget får skicka betalda jobb; bank och material hämtas ur Blob när allt annat finns.
// scen bygger koordinatfilerna (07-scen/koordinater) men skapar aldrig worktreen med studions server, så entre och
// lobbymedia (stillbilder och export ur en körande videostudio med headless Chromium) nekas i workern.
export const REQUIREMENTS = Object.freeze({
  plan: [], status: [],
  portratt: ['ffmpeg'],
  bakgrund: ['ffmpeg', 'ffprobe', 'studioApp', 'repo', 'material'],
  bord: ['ffmpeg', 'ffprobe', 'studioApp', 'material'],
  stol: ['ffmpeg', 'ffprobe', 'python', 'studioApp', 'material'],
  dealer: ['ffmpeg', 'ffprobe', 'python', 'dealerFactory', 'studioApp', 'repo', 'skript', 'bank'],
  omgor: ['ffmpeg', 'ffprobe', 'python', 'dealerFactory', 'studioApp', 'repo', 'skript', 'bank'],
  placering: ['ffmpeg', 'repo'],
  scen: ['ffprobe', 'studioApp', 'repo', 'skript'],
  entre: ['ffmpeg', 'python', 'studioApp', 'skript', 'studioServer', 'chromium'],
  loopar: ['ffmpeg', 'ffprobe', 'studioApp', 'repo'],
  lobbymedia: ['ffmpeg', 'studioServer', 'chromium'],
  paket: ['ffprobe', 'repo', 'skript'],
});
export const REQUIREMENT_TEXT = Object.freeze({
  ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'Python med numpy, Pillow, scipy',
  dealerFactory: 'Dealer Factory (cli.py, venv)', studioApp: 'videostudions lib',
  repo: 'repots kontrakt och Studios lib (med sharp)', skript: 'ny-dealers skript',
  material: `materialbanken croupier/bank/${BANKS.material}/`, bank: 'filmbanken croupier/bank/<kedjans filmbank>/',
  studioServer: 'videostudions server (next start i en worktree)',
  chromium: 'headless Chromium', runway: 'RUNWAY_API_KEY och Runway-klienten',
});
export const HYDRATED = new Set(['bank', 'material']);

export function defaultRoots({ repo = resolve(HERE, '..', '..', '..'), state = STATE_ROOT, image = IMAGE } = {}) {
  return Object.freeze({
    nyDealer: state, repo, studioApp: join(repo, 'apps', 'video-studio'), dealerFactory: join(state, 'dealer-factory'), dealerFactoryImage: image.dealerFactory,
    bank: join(state, 'bank', BANKS.bank), material: join(state, 'material'),
  });
}
export function defaultTools(image = IMAGE) {
  return Object.freeze({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: image.python, dealerFactoryPython: image.dealerFactoryPython });
}
// Kontrollerna startar verktygen med samma minimala miljö som steget (childEnv): aldrig workerns hemligheter.
const tool = (command, args) => { try { return spawnSync(command, args, { stdio: 'ignore', timeout: 20_000, windowsHide: true, env: childEnv({}, false) }).status === 0; } catch { return false; } };
const resolvable = (from, name) => { try { createRequire(from).resolve(name); return true; } catch { return false; } };
const STUDIO_APP_FILES = ['lib/runway/jobs.mjs', 'lib/v3/manifest.mjs', 'lib/coordinates/validate.mjs', 'lib/clipmap/timeline.mjs', 'scene/geometry.mjs'];
const REPO_FILES = ['packages/presentation/contracts/background-experience.mjs', 'packages/presentation/compositor/geometry.js',
  'apps/studio/lib/dealers/dealer-filmed-profile.mjs', 'apps/studio/lib/mp4-media-timing.mjs'];
export function defaultChecks(roots, tools = defaultTools()) {
  return Object.freeze({
    ffmpeg: () => tool(tools.ffmpeg, ['-version']), ffprobe: () => tool(tools.ffprobe, ['-version']),
    python: () => tool(tools.python, ['-I', '-c', 'import numpy, PIL, scipy']), chromium: () => tool('chromium', ['--version']),
    dealerFactory: () => existsSync(join(roots.dealerFactoryImage, 'cli.py')) && existsSync(join(roots.dealerFactoryImage, 'dealer_factory', 'pipeline.py'))
      && tool(tools.dealerFactoryPython, ['-c', 'import requests, dotenv, imageio_ffmpeg']),
    studioApp: () => STUDIO_APP_FILES.every(file => existsSync(join(roots.studioApp, file))),
    // robot-import.mjs laddar sharp ur apps/studio (createRequire); imagen länkar /app/node_modules till workerns beroenden.
    repo: () => REPO_FILES.every(file => existsSync(join(roots.repo, file))) && resolvable(join(roots.repo, 'apps', 'studio', 'package.json'), 'sharp'),
    skript: () => existsSync(join(SKRIPT_ROOT, 'robot-import.mjs')) && existsSync(join(SKRIPT_ROOT, 'robot', 'skript', 'build_klippkarta_robot.mjs')),
    // Stillbilder och export kräver en körande videostudio i en worktree med alla dess beroenden; den finns aldrig i workern.
    studioServer: () => false,
    runway: env => Boolean(env.RUNWAY_API_KEY) && existsSync(join(roots.repo, 'apps', 'studio', 'lib', 'runway-client.mjs')) && existsSync(join(roots.studioApp, 'lib', 'runway', 'submit.mjs')),
  });
}

const digest = async path => createHash('sha256').update(await readFile(path)).digest('hex');
async function sameFile(a, b) {
  try { return (await stat(a)).size === (await stat(b)).size && await digest(a) === await digest(b); } catch { return false; }
}
const filesUnder = dir => readdirSync(dir, { withFileTypes: true })
  .flatMap(entry => (entry.isDirectory() ? filesUnder(join(dir, entry.name)).map(file => `${entry.name}/${file}`) : [entry.name]));
async function mirror(from, to, files) {
  let copied = 0;
  for (const file of files) {
    const source = join(from, ...file.split('/')), target = join(to, ...file.split('/'));
    if (await sameFile(source, target)) continue;
    await mkdir(dirname(target), { recursive: true });
    const temporary = `${target}.${process.pid}.tmp`;
    try { await copyFile(source, temporary); await rename(temporary, target); } finally { await rm(temporary, { force: true }); }
    copied += 1;
  }
  return copied;
}
/**
 * Lägger det steget startar på tillståndets disk. ny-dealers skript speglas till tillståndets rot (biblioteket hittar dem
 * under roots.nyDealer, och robot-import.mjs läser <namn>/ och material/ bredvid sig). Dealer Factorys kod kopieras till
 * roots.dealerFactory med bank/paow-v1 som länk till den hämtade filmbanken och dealer_outputs/ bredvid: fabriken räknar sin
 * rot ur sin egen fils upplösta sökväg, så en länkad kod skulle skriva i imagen. Imagen är källan; en ändrad fil skrivs över.
 */
export async function prepareState(roots, { skript = SKRIPT_ROOT, dealerFactory = false } = {}) {
  const done = { skript: 0, dealerFactory: 0 };
  if (existsSync(skript)) done.skript = await mirror(skript, roots.nyDealer, filesUnder(skript).filter(file => file !== 'SOURCE.md'));
  if (dealerFactory && existsSync(join(roots.dealerFactoryImage, 'cli.py'))) {
    const code = ['cli.py', ...readdirSync(join(roots.dealerFactoryImage, 'dealer_factory')).filter(name => name.endsWith('.py')).map(name => `dealer_factory/${name}`)];
    done.dealerFactory = await mirror(roots.dealerFactoryImage, roots.dealerFactory, code);
    await mkdir(join(roots.dealerFactory, 'dealer_outputs'), { recursive: true });
    await mkdir(join(roots.dealerFactory, 'bank'), { recursive: true });
    // Varje filmbank får sin fabriksmapp: bank/paow-v1 → <tillstånd>/bank/paow, bank/astrid2-v1 → <tillstånd>/bank/astrid2. Kedjans
    // bank ges dessutom med --bank och DEALER_FACTORY_BANK (dealer.mjs), så fabrikens förval bank/paow-v1 används aldrig för
    // en annan bank.
    for (const [namn, bank] of Object.entries(FILMBANKER)) {
      const target = bankRoots(roots, namn).bank;
      await mkdir(target, { recursive: true });
      const link = join(roots.dealerFactory, 'bank', bank.dir);
      const current = await lstat(link).then(info => (info.isSymbolicLink() ? readlink(link) : ''), () => null);
      const right = typeof current === 'string' && current !== '' && resolve(dirname(link), current) === resolve(target);
      if (!right) {
        if (current !== null) await rm(link, { recursive: true, force: true });
        await symlink(target, link, 'junction');
      }
    }
  }
  return done;
}

/** "0-3,8" (Linux Cpus_allowed_list) → [0, 1, 2, 3, 8]. */
export function cpuList(text) {
  const out = [];
  for (const part of String(text ?? '').trim().split(',').filter(Boolean)) {
    const [a, b = a] = part.split('-').map(Number);
    if (Number.isInteger(a) && Number.isInteger(b)) for (let c = a; c <= b && out.length < 4096; c++) out.push(c);
  }
  return out;
}
/**
 * Trådarna steget får (Render 2026-11-07, Empas gest): ffmpeg (x264, avkodaren, filtren), Pythons bildprocesser och Dealer
 * Factory räknar trådar ur de kärnor processen ser, inte ur containerns CPU-kvot. På Renders Standard (1 CPU, 2 GB) ser
 * processen värdens alla kärnor; en 1080×1920-omkodning tog då ~0,9 GB i x264:s trådar och grön enhet (avkodare, kodare och
 * bildprocesser samtidigt) ~1,8 GB, så containern dog utan ett ord (minnet slut) mitt i steget och jobbet blev stale.
 * Trådarna begränsas därför till kvotens kärnor (avrundat uppåt) och högst en per GiB av containerns minne (utan kvot gäller
 * minnet ensamt): samma beräkningstid som kvoten ger, en bråkdel av minnet (x264 på 1–2 trådar ~0,4 GB). null = varken
 * kvot eller minnesgräns, eller inte färre än de kärnor processen ser: steget körs som förut.
 */
export function stepThreads({ cpuMax = null, memoryMax = null, visible = availableParallelism() } = {}) {
  const [quota, period] = String(cpuMax ?? '').trim().split(/\s+/);
  const kvot = Number(quota) / Number(period), minne = Number(String(memoryMax ?? '').trim());
  const granser = [...(Number.isFinite(kvot) && kvot > 0 ? [Math.ceil(kvot - 1e-9)] : []),
    // En v1-gräns utan tak är ett enormt tal (≈ 2^63); allt över 1 TiB räknas som ingen gräns.
    ...(Number.isFinite(minne) && minne > 0 && minne < 2 ** 40 ? [Math.floor(minne / 2 ** 30)] : [])];
  if (!granser.length) return null;
  const n = Math.max(1, Math.min(...granser));
  return n < visible ? n : null;
}
/**
 * Miljön som begränsar verktygens trådar till n: SNABBLAGE_TRADAR läses av bibliotekets ffmpeg-anrop (util.mjs run,
 * -threads och -filter_threads), grön enhets processer och ffmpeg (gron_enhet.py) och Dealer Factorys ffmpeg (media.py);
 * de övriga är numpy/scipy:s (OpenMP, OpenBLAS, MKL, numexpr) och Nodes trådpool.
 */
export const threadEnv = n => (n ? Object.fromEntries(['SNABBLAGE_TRADAR', 'OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS', 'NUMEXPR_NUM_THREADS', 'UV_THREADPOOL_SIZE']
  .map(key => [key, String(n)])) : {});
/**
 * Kärnorna för ett låst steg (tillval, STUDIO_STEP_PIN=1): n av de tillåtna med början i en förskjutning (processens pid),
 * så att containrar på samma värd inte alla trängs på de lägsta kärnorna.
 */
export function stepCpus({ threads, allowed = [], offset = 0 } = {}) {
  if (!threads || !allowed.length || threads >= allowed.length) return null;
  const start = ((Math.trunc(offset) % allowed.length) + allowed.length) % allowed.length;
  return Array.from({ length: threads }, (_, i) => allowed[(start + i) % allowed.length]);
}
const readText = path => { try { return readFileSync(path, 'utf8'); } catch { return null; } };
/** Containerns CPU-kvot ("kvot period") och minnesgräns (byte) ur cgroup v2, annars v1; null där ingen finns. */
export function cgroupLimits(read = readText) {
  const v1 = read('/sys/fs/cgroup/cpu/cpu.cfs_quota_us'), v1p = read('/sys/fs/cgroup/cpu/cpu.cfs_period_us');
  return { cpuMax: read('/sys/fs/cgroup/cpu.max') ?? (v1 && v1p && Number(v1) > 0 ? `${v1.trim()} ${v1p.trim()}` : null),
    memoryMax: read('/sys/fs/cgroup/memory.max') ?? read('/sys/fs/cgroup/memory/memory.limit_in_bytes') };
}
/**
 * Stegets kommando och trådmiljö: node step.mjs med threadEnv(stepThreads). Med STUDIO_STEP_PIN=1 (tillval) dessutom låst
 * med taskset till stepCpus på Linux.
 */
export function stepCommand(script, { platform = process.platform, read = readText, taskset = '/usr/bin/taskset', exists = existsSync,
  pin = process.env.STUDIO_STEP_PIN === '1', pid = process.pid } = {}) {
  const allowed = platform === 'linux' ? cpuList(/^Cpus_allowed_list:\s*(.+)$/m.exec(read('/proc/self/status') ?? '')?.[1]) : [];
  const threads = platform === 'linux' ? stepThreads({ ...cgroupLimits(read), visible: allowed.length || availableParallelism() }) : null;
  const cpus = pin && exists(taskset) ? stepCpus({ threads, allowed, offset: pid }) : null;
  const env = threadEnv(threads);
  return cpus ? { command: taskset, args: ['-c', cpus.join(','), process.execPath, script], threads, cpus, env } : { command: process.execPath, args: [script], threads, cpus: null, env };
}

export const failure = (code, detail, extra = {}) => Object.assign(new Error(code), { code, detail: String(detail ?? '').slice(0, 300), ...extra });
// Bara det verktygen behöver för att starta; aldrig workerns hemligheter.
function childEnv(env, send) {
  const keep = ['PATH', 'HOME', 'LANG', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP'];
  const base = Object.fromEntries(keep.filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  return { ...base, TMPDIR: tmpdir(), NODE_ENV: 'production', ...(send && env.RUNWAY_API_KEY ? { RUNWAY_API_KEY: env.RUNWAY_API_KEY } : {}) };
}

/**
 * Kör bibliotekets steg åt en jobbtyp (snabblage här, snabb i kinds/snabb.mjs): förutsättningarna i journalens
 * steg krav (nekar innan något körs eller betalas, hämtar banker, förbereder tillståndet) och själva steget i en
 * egen Node-process med en minimal miljö. Bibliotekets PLAN och BETALT går till jobbets journal.
 */
export function createStepRunner({ roots = defaultRoots(), tools = defaultTools(), checks = defaultChecks(roots, tools), bank = null, prepare = prepareState,
  script = STEP_SCRIPT, killAfterMs = SHUTDOWN.stepKillMs, command = stepCommand } = {}) {
  // Banken i Blob för ett krav: filmbanken är kedjans (filmbank), materialbanken alltid densamma.
  const blobBank = (name, filmbank) => (name === 'bank' ? filmbank ?? BANKS.bank : BANKS[name]);
  /** Kraven som inte är uppfyllda, utan att hämta något (bankerna kontrolleras med bank.exists). */
  async function missing(names, env = {}, { filmbank } = {}) {
    const result = [];
    for (const name of [...new Set(names)]) {
      if (HYDRATED.has(name)) {
        const present = typeof bank?.exists === 'function' ? await bank.exists(blobBank(name, filmbank)).catch(() => false) : false;
        if (!present) result.push(name);
      } else if (!checks[name]?.(env)) result.push(name);
    }
    return result;
  }
  /**
   * Kedjans filmbank ur bibliotekets sparade indata (<namn>/snabblage/indata.json, fältet filmbank). En kedja vars plan
   * gjordes före Standard 2 saknar fältet och är PAOW; så byter ett påbörjat jobb aldrig bank (dealersteget kontrollerar
   * dessutom fabrikens state.json). Utan sparad indata: PAOW (steget nekar ändå utan plan).
   */
  async function filmbankFor(namn) {
    return (await savedFilmbank(namn)) ?? BANKS.bank;
  }
  /** Den bank som dealerns sparade indata har (PAOW när fältet saknas), eller null när ingen plan är gjord. */
  async function savedFilmbank(namn) {
    const indata = await readFile(join(roots.nyDealer, String(namn), 'snabblage', 'indata.json'), 'utf8').then(JSON.parse, () => null);
    if (!indata) return null;
    const value = indata.filmbank ?? BANKS.bank;
    bankRoots(roots, value);
    return value;
  }
  /**
   * Banken en ny plan görs på: den angivna (indata.filmbank), annars den som en tidigare plan för samma dealer sparade (en
   * omplanering byter aldrig bank), annars standardbanken.
   */
  async function planFilmbank(namn, angiven) {
    if (angiven !== undefined) { bankRoots(roots, angiven); return angiven; }
    return (await savedFilmbank(namn)) ?? STANDARD_FILMBANK;
  }
  async function require(required, { journal, env = {}, filmbank }) {
    await journal.step('krav', 'Kontrollera förutsättningar', async () => {
      const lacking = required.filter(name => !HYDRATED.has(name) && !checks[name]?.(env));
      if (lacking.length) throw failure('snabblage_requirements_missing', `saknas: ${lacking.map(name => REQUIREMENT_TEXT[name]).join(', ')}`);
      const banks = required.filter(name => HYDRATED.has(name));
      if (banks.length) {
        // Läsaren byggs med lagrets token (createWorkerKinds i kinds/index.mjs), aldrig ur stegets
        // miljö: den bär bara RUNWAY_API_KEY och ska aldrig få Blob-token.
        if (typeof bank?.hydrate !== 'function') throw failure('studio_bank_storage_unavailable', 'filmbankens läsare saknas i workern');
        const own = bankRoots(roots, filmbank);
        for (const name of banks) {
          const hydrated = await bank.hydrate(blobBank(name, filmbank), own[name]);
          await journal.note(`${name === 'bank' ? 'Filmbanken' : 'Materialbanken'} ${blobBank(name, filmbank)}: ${hydrated.files.length} filer, ${hydrated.fetched} hämtade ur Blob.`);
        }
      }
      if (required.includes('skript') || required.includes('dealerFactory')) {
        try { await prepare(roots, { dealerFactory: required.includes('dealerFactory') }); }
        catch (error) { throw failure('snabblage_state_unavailable', `tillståndet ${roots.nyDealer} kunde inte förberedas: ${error?.code ?? error?.message ?? error}`); }
      }
    });
  }
  /**
   * Ett steg i bibliotekets process; svarar med processens resultat ({files, steg, …}). hoppa är frivilliga delar som
   * steget hoppar över (['tillbord'] när snabbjobbets kostnadstak inte rymmer till och från bord, kinds/snabb.mjs).
   */
  function run({ namn, steg, send = false, indata = null, val = {}, tvinga = [], klipp = [], hoppa = [] }, { journal, signal, workDir, env = {}, stepId = steg, label = LABELS[steg] ?? steg, filmbank }) {
    const stepRoots = bankRoots(roots, filmbank);
    const logs = [];
    const paid = send === true && PAID.has(steg);
    return journal.step(stepId, label, () => new Promise((resolveRun, reject) => {
      // Verktygens trådar, och därmed minnet, följer containerns CPU-kvot (stepCommand; worker_started loggar dem).
      const start = command(script);
      const child = spawn(start.command, start.args, { cwd: workDir, env: { ...childEnv(env, paid), ...(start.env ?? {}) }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      let buffer = '', stderr = '', outcome = null, chain = Promise.resolve(), killer = null, journalError = null;
      const abort = () => { if (killer) return; child.kill('SIGTERM'); killer = setTimeout(() => child.kill('SIGKILL'), killAfterMs); killer.unref?.(); };
      if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
      // Journalens PLAN och BETALT skrivs i ordning. Ett skrivfel fångas här (aldrig ett ohanterat
      // avslag), stoppar steget innan fler betalda anrop görs och avslutar försöket som lagringsfel.
      const record = write => {
        chain = chain.then(() => (journalError ? undefined : write())).catch(error => {
          journalError ??= error; abort();
        });
      };
      const handle = line => {
        let message; try { message = JSON.parse(line); } catch { logs.push(line); return; }
        const rad = message.rad ?? {};
        // Bibliotekets jobb-id går i ett eget fält (job): kostnadstaket läser det, aldrig anteckningen.
        if (message.type === 'plan') record(() => journal.plan({ step: rad.steg, model: rad.modell, credits: rad.planerat, job: rad.jobb, note: [rad.jobb, rad.endpoint].filter(Boolean).join(' ') }));
        // Leverantörens svar vid en avvisning eller ett osäkert utfall (HTTP-status och meddelande, aldrig nycklar) går
        // med i raden: i anteckningen (kortas till 300 tecken) och helt i fältet error.
        else if (message.type === 'betalt') {
          const fallback = typeof rad.fel === 'string' ? rad.fel : typeof rad.fel?.message === 'string' ? [rad.fel.http ? `HTTP ${rad.fel.http}` : '', rad.fel.message].filter(Boolean).join(': ') : '';
          const error = (typeof rad.felText === 'string' && rad.felText) || fallback.replace(/data:[^\s"',\]}]{16,}/g, 'data:…') || null;
          record(() => journal.paid({ step: rad.steg, model: rad.modell, credits: rad.faktiskt, taskId: rad.taskId, job: rad.jobb, note: [rad.jobb, rad.utfall, error].filter(Boolean).join(' '), ...(error ? { error } : {}) }));
        }
        else if (message.type === 'rad' || message.type === 'log') logs.push(String(message.text ?? ''));
        else if (message.type === 'result' || message.type === 'error') outcome = message;
      };
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', chunk => { buffer += chunk; let index; while ((index = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, index).trim(); buffer = buffer.slice(index + 1); if (line) handle(line); } });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', chunk => { if (stderr.length < 65_536) stderr += chunk; });
      child.on('error', error => reject(failure('snabblage_step_crashed', error.message)));
      child.on('close', async exit => {
        clearTimeout(killer); signal.removeEventListener('abort', abort);
        if (buffer.trim()) handle(buffer.trim());
        if (stderr) logs.push(...stderr.split('\n').slice(-40));
        await chain;
        if (journalError) reject(failure('studio_job_storage_failed', 'journalen kunde inte skrivas; steget stoppades (se bibliotekets jobbmappar för vad som skickades)'));
        else if (signal.aborted) reject(failure('studio_job_aborted', 'steget avbröts'));
        else if (outcome?.type === 'result' && exit === 0) resolveRun(outcome);
        else if (outcome?.type === 'error') reject(failure('snabblage_step_failed', outcome.message));
        else reject(failure('snabblage_step_crashed', `processen slutade med ${exit}`));
      });
      child.stdin.end(`${JSON.stringify({ namn, steg, send: send === true, indata: indata ?? null, val, tvinga, klipp, hoppa, roots: stepRoots, tools })}\n`);
    }).finally(async () => {
      if (logs.length) await journal.artifact(`${stepId === steg ? 'snabblage' : stepId}-logg.txt`, `${logs.join('\n').slice(-262_144)}\n`, { contentType: 'text/plain; charset=utf-8' }).catch(() => {});
    }));
  }
  /** Det steget kräver: REQUIREMENTS, och runway när ett betalt steg får skicka. */
  const requirementsFor = (steg, send) => [...(REQUIREMENTS[steg] ?? []), ...(send && PAID.has(steg) ? ['runway'] : [])];
  return Object.freeze({ roots, tools, missing, require, run, requirementsFor, filmbankFor, planFilmbank });
}

export function createSnabblageKind(options = {}) {
  const runner = createStepRunner(options);
  return async function runSnabblage({ job, journal, signal, workDir, env = {} }) {
    const { namn, steg, send, val, tvinga, klipp = [] } = job.payload;
    // En plan görs på den bank indata anger, annars dealerns sparade (en omplanering byter aldrig bank), annars standardbanken;
    // övriga steg på den bank kedjans plan sparade.
    const filmbank = steg === 'plan' ? await runner.planFilmbank(namn, job.payload.indata?.filmbank) : await runner.filmbankFor(namn);
    const indata = steg === 'plan' && job.payload.indata ? { ...job.payload.indata, filmbank } : job.payload.indata;
    // En omgörning bär den bank som Admin prövade klippen mot (utan fältet PAOW); kedjans sparade bank gäller, och en annan nekas.
    if (steg === 'omgor' && (job.payload.filmbank ?? BANKS.bank) !== filmbank) throw failure('snabblage_filmbank_avviker', `omgörningen gäller filmbanken ${job.payload.filmbank ?? BANKS.bank}, men kedjans plan har ${filmbank}`);
    await runner.require(runner.requirementsFor(steg, send), { journal, env, filmbank });
    if (PAID.has(steg) && !send) await journal.note(`${LABELS[steg]} är betalt: utan send planeras jobben bara (request.json), inget skickas.`);
    const result = await runner.run({ namn, steg, send, indata, val, tvinga, klipp }, { journal, signal, workDir, env, filmbank });
    await journal.step('filer', 'Spara plan och status', async () => {
      for (const [name, path] of Object.entries(result.files ?? {})) {
        if (!existsSync(path) || (await stat(path)).size > 10 * 1024 * 1024) continue;
        await journal.artifact(steg === 'plan' ? basename(name) : `${steg}-${basename(name)}`, await readFile(path), {
          contentType: name.endsWith('.md') ? 'text/markdown; charset=utf-8' : name.endsWith('.mp4') ? 'video/mp4' : 'application/json' });
      }
    });
    if (steg === 'plan') return { summary: `Plan för ${namn}: högst ${result.total?.ovre ?? '?'} credits (${result.total?.usdOvre ?? '?'} USD), förväntat ${result.total?.forvantat ?? '?'}. Inget är skickat.${result.varningar?.length ? ` ${result.varningar.length} varningar i planen.` : ''}` };
    if (steg === 'status') return { summary: `Status för ${namn}: ${Object.entries(result.status ?? {}).map(([id, row]) => `${id} ${row.status}`).join(', ') || 'inga steg körda'}.` };
    return { summary: `${LABELS[steg]} för ${namn}: ${result.steg?.status ?? 'klart'}${result.steg?.note ? ` (${String(result.steg.note).slice(0, 200)})` : ''}.` };
  };
}

export const runSnabblage = createSnabblageKind();
