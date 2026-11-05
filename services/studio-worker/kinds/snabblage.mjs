// Jobbtypen snabblage: en tunn adapter runt snabblägets bibliotek (pipelines/snabblage, källa i SOURCE.md).
// Ett jobb är ett steg (CLI:ts --steg): 'plan' skriver planen ur beskrivningarna, övriga steg kör mot en
// aktuell plan, och betalda steg skickar bara med send: true. Adaptern
//   1. kontrollerar stegets förutsättningar (verktyg, Python-moduler, Dealer Factory, videostudions
//      lib, repots kontrakt, material, banken) och nekar innan något körs eller betalas,
//   2. hämtar filmbanken ur croupier/bank/<bank>/ när steget behöver den (lib/bank.mjs),
//   3. kör steget i en egen Node-process (pipelines/snabblage/step.mjs) med en minimal miljö: workerns
//      databasadress, Blob-token och styrtoken når aldrig biblioteket, och RUNWAY_API_KEY bara med send,
//   4. för över bibliotekets PLAN- och BETALT-rader till jobbets journal och sparar plan, status och logg
//      som artefakter under croupier/jobs/<id>/artifacts/.
// Stegets tillstånd (bibliotekets ny-dealer/<namn>/snabblage/) ligger under STATE_ROOT, som behöver
// Render-disken (/var/data) för att överleva en omstart; utan den gäller det bara tills instansen byts.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHUTDOWN } from '../lib/config.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const STEP_SCRIPT = join(HERE, '..', 'pipelines', 'snabblage', 'step.mjs');
/** Render-disken när tjänsten har en (render.yaml), annars tmp (inte beständigt). */
export const STATE_ROOT = existsSync('/var/data') ? '/var/data/snabblage' : join(tmpdir(), 'studio-worker-snabblage');
const PAID = new Set(['portratt', 'bakgrund', 'stol', 'dealer', 'entre', 'loopar']);
const LABELS = Object.freeze({ plan: 'Plan', status: 'Status', portratt: 'Porträtt', bakgrund: 'Bakgrund', bord: 'Bord', stol: 'Stol', dealer: 'Dealer',
  placering: 'Placering', scen: 'Scen', entre: 'Entré och utgång', loopar: 'Zonloopar', lobbymedia: 'Lobbymedia', paket: 'Paket' });

// Vad varje steg kräver (bibliotekets README och KRAVER i lib/planera.mjs). runway läggs till när
// steget får skicka betalda jobb.
export const REQUIREMENTS = Object.freeze({
  plan: [], status: [],
  portratt: ['ffmpeg'],
  bakgrund: ['ffmpeg', 'studioApp', 'repo', 'material'],
  bord: ['ffmpeg', 'material'],
  stol: ['ffmpeg', 'python', 'studioApp', 'material'],
  dealer: ['ffmpeg', 'python', 'dealerFactory', 'repo', 'bank'],
  placering: ['ffmpeg', 'repo', 'material'],
  scen: ['ffprobe', 'studioApp', 'repo', 'git'],
  entre: ['ffmpeg', 'python', 'studioApp', 'chromium'],
  loopar: ['ffmpeg', 'studioApp', 'repo'],
  lobbymedia: ['ffmpeg', 'studioApp', 'chromium'],
  paket: ['ffprobe', 'repo', 'material'],
});
const REQUIREMENT_TEXT = Object.freeze({
  ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'Python 3 med numpy, Pillow och scipy', dealerFactory: 'Dealer Factory (cli.py och dess venv)',
  studioApp: 'videostudions lib (apps/video-studio)', repo: 'repots kontrakt (packages/presentation)', material: 'materialmapparna (36–39 och robotskripten)',
  bank: 'filmbanken croupier/bank/paow/', git: 'git', chromium: 'headless Chromium', runway: 'RUNWAY_API_KEY och Runway-klienten',
});

export function defaultRoots({ repo = resolve(HERE, '..', '..', '..'), state = STATE_ROOT } = {}) {
  return Object.freeze({
    nyDealer: state, repo, studioApp: join(repo, 'apps', 'video-studio'), dealerFactory: '/opt/dealer-factory',
    bank: join(state, 'bank', 'paow'), paowAndas: join(state, 'bank', 'paow', 'paow_andas.mp4'),
  });
}
const tool = (command, args) => { try { return spawnSync(command, args, { stdio: 'ignore', timeout: 20_000, windowsHide: true }).status === 0; } catch { return false; } };
export function defaultChecks(roots) {
  return Object.freeze({
    ffmpeg: () => tool('ffmpeg', ['-version']), ffprobe: () => tool('ffprobe', ['-version']), git: () => tool('git', ['--version']),
    python: () => tool('python3', ['-c', 'import numpy, PIL, scipy']), chromium: () => tool('chromium', ['--version']),
    dealerFactory: () => existsSync(join(roots.dealerFactory, 'cli.py')) && existsSync(join(roots.dealerFactory, '.venv', 'bin', 'python')),
    studioApp: () => existsSync(join(roots.studioApp, 'lib', 'runway', 'jobs.mjs')),
    repo: () => existsSync(join(roots.repo, 'packages', 'presentation', 'contracts', 'background-experience.mjs')),
    material: () => existsSync(join(roots.nyDealer, 'material', '37-nordiskt-bord')),
    runway: env => Boolean(env.RUNWAY_API_KEY) && existsSync(join(roots.repo, 'apps', 'studio', 'lib', 'runway-client.mjs')) && existsSync(join(roots.studioApp, 'lib', 'runway', 'submit.mjs')),
  });
}
const failure = (code, detail, extra = {}) => Object.assign(new Error(code), { code, detail: String(detail ?? '').slice(0, 300), ...extra });
// Bara det verktygen behöver för att starta; aldrig workerns hemligheter.
function childEnv(env, send) {
  const keep = ['PATH', 'HOME', 'LANG', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP'];
  const base = Object.fromEntries(keep.filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  return { ...base, TMPDIR: tmpdir(), NODE_ENV: 'production', ...(send && env.RUNWAY_API_KEY ? { RUNWAY_API_KEY: env.RUNWAY_API_KEY } : {}) };
}

export function createSnabblageKind({ roots = defaultRoots(), checks = defaultChecks(roots), bank = null, script = STEP_SCRIPT, killAfterMs = SHUTDOWN.stepKillMs } = {}) {
  return async function runSnabblage({ job, journal, signal, workDir, env = {} }) {
    const { namn, steg, send, indata, val, tvinga } = job.payload;
    const required = [...REQUIREMENTS[steg], ...(send && PAID.has(steg) ? ['runway'] : [])];
    await journal.step('krav', 'Kontrollera förutsättningar', async () => {
      const missing = required.filter(name => name !== 'bank' && !checks[name]?.(env));
      if (missing.length) throw failure('snabblage_requirements_missing', `saknas: ${missing.map(name => REQUIREMENT_TEXT[name]).join(', ')}`);
      if (required.includes('bank')) {
        // Läsaren byggs med lagrets token (createWorkerKinds i kinds/index.mjs), aldrig ur stegets
        // miljö: den bär bara RUNWAY_API_KEY och ska aldrig få Blob-token.
        if (typeof bank?.hydrate !== 'function') throw failure('studio_bank_storage_unavailable', 'filmbankens läsare saknas i workern');
        const hydrated = await bank.hydrate('paow', roots.bank);
        await journal.note(`Filmbanken paow: ${hydrated.files.length} filer, ${hydrated.fetched} hämtade ur Blob.`);
      }
    });
    if (PAID.has(steg) && !send) await journal.note(`${LABELS[steg]} är betalt: utan send planeras jobben bara (request.json), inget skickas.`);
    const lines = [], logs = [];
    const result = await journal.step(steg, LABELS[steg], () => new Promise((resolveRun, reject) => {
      const child = spawn(process.execPath, [script], { cwd: workDir, env: childEnv(env, send && PAID.has(steg)), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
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
        lines.push(message.type);
        const rad = message.rad ?? {};
        if (message.type === 'plan') record(() => journal.plan({ step: rad.steg, model: rad.modell, credits: rad.planerat, note: [rad.jobb, rad.endpoint].filter(Boolean).join(' ') }));
        else if (message.type === 'betalt') record(() => journal.paid({ step: rad.steg, model: rad.modell, credits: rad.faktiskt, taskId: rad.taskId, note: [rad.utfall, rad.jobb].filter(Boolean).join(' ') }));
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
      child.stdin.end(`${JSON.stringify({ namn, steg, send: send === true, indata: indata ?? null, val, tvinga, roots,
        tools: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', dealerFactoryPython: join(roots.dealerFactory, '.venv', 'bin', 'python') } })}\n`);
    }).finally(async () => {
      if (logs.length) await journal.artifact('snabblage-logg.txt', `${logs.join('\n').slice(-262_144)}\n`, { contentType: 'text/plain; charset=utf-8' }).catch(() => {});
    }));
    await journal.step('filer', 'Spara plan och status', async () => {
      for (const [name, path] of Object.entries(result.files ?? {})) {
        if (!existsSync(path) || (await stat(path)).size > 10 * 1024 * 1024) continue;
        await journal.artifact(steg === 'plan' ? basename(name) : `${steg}-${basename(name)}`, await readFile(path), {
          contentType: name.endsWith('.md') ? 'text/markdown; charset=utf-8' : 'application/json' });
      }
    });
    if (steg === 'plan') return { summary: `Plan för ${namn}: högst ${result.total?.ovre ?? '?'} credits (${result.total?.usdOvre ?? '?'} USD), förväntat ${result.total?.forvantat ?? '?'}. Inget är skickat.${result.varningar?.length ? ` ${result.varningar.length} varningar i planen.` : ''}` };
    if (steg === 'status') return { summary: `Status för ${namn}: ${Object.entries(result.status ?? {}).map(([id, row]) => `${id} ${row.status}`).join(', ') || 'inga steg körda'}.` };
    return { summary: `${LABELS[steg]} för ${namn}: ${result.steg?.status ?? 'klart'}${result.steg?.note ? ` (${String(result.steg.note).slice(0, 200)})` : ''}.` };
  };
}

export const runSnabblage = createSnabblageKind();
