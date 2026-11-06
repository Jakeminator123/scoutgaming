// Exportjobb för /api/export: ett jobb åt gången, som barnprocess (scripts/export-video.mjs med
// --json-progress) mot samma lokala studio. Förloppet hålls i minnet och skrivs till
// workspace/exports/jobs/<jobb>.json, så att en omladdad server fortfarande kan svara. Server only;
// importerar aldrig playwright-core (det gör bara barnprocessen).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { MANIFEST_SCHEMA, VIEWS, dateFolder, clockStamp, parseTimeArg } from './plan.mjs';

export const JOB_ID = /^exp-\d{8}-\d{6}-[a-f0-9]{6}$/;
const ID = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
const BODY_KEYS = new Set(['scene', 'view', 'from', 'to', 'half', 'lobbyMedia', 'environmentStill']);
const fail = (message, statusCode = 400, code = 'export_invalid') => { throw Object.assign(new Error(message), { statusCode, code }); };

/** Kontrollerar POST-kroppen: {scene, view, from?, to?, half?, lobbyMedia?, environmentStill?}. */
export function validateExportRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Kroppen ska vara ett JSON-objekt.');
  for (const key of Object.keys(body)) if (!BODY_KEYS.has(key)) fail(`Okänt fält ${key}.`);
  if (typeof body.scene !== 'string' || !ID.test(body.scene)) fail('scene ska vara ett scen-id.');
  const view = body.view ?? null;
  if (view !== null && !VIEWS.includes(view)) fail(`view ska vara ${VIEWS.join(' eller ')}.`);
  const time = (name, value) => {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'number' && typeof value !== 'string') fail(`${name} ska vara sekunder eller "<n>f".`);
    try { parseTimeArg(value); } catch (error) { fail(`${name}: ${error.message}`); }
    return String(value);
  };
  const from = time('from', body.from), to = time('to', body.to);
  for (const key of ['half', 'lobbyMedia']) if (body[key] !== undefined && typeof body[key] !== 'boolean') fail(`${key} ska vara true eller false.`);
  let environmentStill = null;
  if (body.environmentStill !== undefined && body.environmentStill !== null) {
    if (typeof body.environmentStill !== 'number' || !Number.isFinite(body.environmentStill) || body.environmentStill < 0) fail('environmentStill ska vara sekunder ≥ 0.');
    environmentStill = body.environmentStill;
  }
  return { scene: body.scene, view, from, to, half: body.half === true, lobbyMedia: body.lobbyMedia === true, environmentStill };
}

/** Argumenten till scripts/export-video.mjs för en kontrollerad begäran. */
export function exportCommand(request, { port }) {
  const args = ['--scene', request.scene, '--port', String(port), '--json-progress'];
  if (request.view) args.push('--view', request.view);
  if (request.from !== null) args.push('--from', request.from);
  if (request.to !== null) args.push('--to', request.to);
  if (request.half) args.push('--half');
  if (request.lobbyMedia) args.push('--lobby-media');
  if (request.environmentStill !== null) args.push('--env-still', String(request.environmentStill));
  return args;
}

export function newExportJobId(now = new Date(), random = () => randomBytes(3).toString('hex')) {
  const id = `exp-${dateFolder(now).replaceAll('-', '')}-${clockStamp(now)}-${random()}`;
  if (!JOB_ID.test(id)) fail('Kunde inte skapa jobb-id.', 500, 'export_job_id');
  return id;
}

const registry = () => (globalThis.__videoStudioExportJobs ??= { current: null, jobs: new Map() });
const jobsDir = root => join(resolve(root), 'workspace', 'exports', 'jobs');
const publicJob = job => job && ({
  id: job.id, status: job.status, request: job.request, startedAt: job.startedAt, finishedAt: job.finishedAt,
  phase: job.phase, frame: job.frame, frames: job.frames, etaMs: job.etaMs, elapsedMs: job.elapsedMs,
  result: job.result, error: job.error, log: job.log.slice(-20),
});

async function persist(root, job) {
  const dir = jobsDir(root);
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${job.id}.json`), temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(publicJob(job), null, 2)}\n`, 'utf8');
  await rename(temp, file);
}

/** Sökvägar i resultatet görs relativa till workspace/exports (för /api/export/files/…). */
function relativeResult(root, result) {
  const base = join(resolve(root), 'workspace', 'exports');
  const rel = file => typeof file === 'string' && file.startsWith(base) ? file.slice(base.length + 1).split(/[\\/]/).join('/') : null;
  return {
    video: result.video && { mp4: rel(result.video.mp4), json: rel(result.video.json), frames: result.video.frames, probe: result.video.probe, timing: result.video.timing, warnings: result.video.warnings },
    lobbyMedia: result.lobbyMedia && { still: rel(result.lobbyMedia.files?.still), loop: rel(result.lobbyMedia.files?.loop), record: rel(result.lobbyMedia.files?.record), crop: result.lobbyMedia.crop, measure: result.lobbyMedia.measure, warnings: result.lobbyMedia.warnings },
    environment: result.environment && { files: result.environment.files, atMs: result.environment.atMs, contract: result.environment.contract },
  };
}

/**
 * Startar ett exportjobb (409 om ett redan kör). `port` är den lokala studions port, som barnprocessen
 * öppnar exportläget på. `spawnImpl` kan bytas i prov.
 */
export async function startExportJob({ root, request, port, now = new Date(), spawnImpl = spawn, script = null }) {
  root = resolve(root);
  const state = registry();
  if (state.current && state.current.status === 'running') fail(`Exporten ${state.current.id} kör redan; vänta tills den är klar.`, 409, 'export_busy');
  if (!Number.isSafeInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535) fail('Okänd port för studion.', 500, 'export_port');
  const id = newExportJobId(now);
  const args = [script ?? join(root, 'scripts', 'export-video.mjs'), ...exportCommand(request, { port })];
  const job = { id, status: 'running', request, startedAt: now.toISOString(), finishedAt: null, phase: 'start', frame: 0, frames: null, etaMs: null, elapsedMs: 0, result: null, error: null, log: [], child: null };
  state.current = job; state.jobs.set(id, job);
  const child = spawnImpl(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });
  job.child = child;
  let lastWrite = 0;
  const save = (force = false) => { const t = Date.now(); if (!force && t - lastWrite < 1000) return; lastWrite = t; persist(root, job).catch(() => {}); };
  createInterface({ input: child.stdout }).on('line', line => {
    let event; try { event = JSON.parse(line); } catch { job.log.push(line.slice(0, 400)); return; }
    if (event.type === 'progress') Object.assign(job, { phase: event.phase, frame: event.frame ?? job.frame, frames: event.frames ?? job.frames, etaMs: event.etaMs ?? null, elapsedMs: event.elapsedMs ?? job.elapsedMs });
    else if (event.type === 'result') job.result = relativeResult(root, event);
    else if (event.type === 'error') job.error = String(event.message).slice(0, 1000);
    else if (event.type === 'log') job.log.push(String(event.text).slice(0, 400));
    save();
  });
  createInterface({ input: child.stderr }).on('line', line => { job.log.push(line.slice(0, 400)); });
  child.on('error', error => { job.error ??= `Barnprocessen kunde inte starta: ${error.message}`; });
  child.on('close', code => {
    job.status = code === 0 && !job.error ? 'done' : 'failed';
    if (job.status === 'failed' && !job.error) job.error = `Exporten avslutades med kod ${code}.`;
    job.finishedAt = new Date().toISOString(); job.child = null;
    save(true);
  });
  save(true);
  return publicJob(job);
}

/** Ett jobb ur minnet eller ur workspace/exports/jobs. */
export async function getExportJob(root, id) {
  if (typeof id !== 'string' || !JOB_ID.test(id)) fail('Ogiltigt jobb-id.', 400, 'export_job_id');
  const live = registry().jobs.get(id);
  if (live) return publicJob(live);
  try { return JSON.parse(await readFile(join(jobsDir(root), `${id}.json`), 'utf8')); }
  catch { fail('Jobbet finns inte.', 404, 'export_job_missing'); }
}

export function currentExportJob() { return publicJob(registry().current); }

/** Tidigare exporter (manifesten i workspace/exports/<datum>/), nyast först. */
export async function listExports(root, { limit = 100 } = {}) {
  const base = join(resolve(root), 'workspace', 'exports');
  let days = [];
  try { days = (await readdir(base)).filter(name => /^\d{4}-\d{2}-\d{2}$/.test(name)).sort().reverse(); } catch { return []; }
  const out = [];
  for (const day of days) {
    let names = [];
    try { names = (await readdir(join(base, day))).filter(name => name.endsWith('.json')); } catch { continue; }
    for (const name of names) {
      try {
        const manifest = JSON.parse(await readFile(join(base, day, name), 'utf8'));
        if (manifest?.schema !== MANIFEST_SCHEMA) continue;
        const mp4 = `${day}/${name.replace(/\.json$/, '.mp4')}`;
        const size = await stat(join(base, ...mp4.split('/'))).then(info => info.size).catch(() => null);
        if (size === null) continue;
        out.push({
          id: `${day}/${name.replace(/\.json$/, '')}`, mp4, json: `${day}/${name}`, size,
          scene: manifest.scene?.id ?? null, label: manifest.scene?.label ?? null, view: manifest.view ?? null,
          frames: manifest.frames?.count ?? null, from: manifest.frames?.from ?? null, to: manifest.frames?.to ?? null, total: manifest.frames?.total ?? null,
          partial: manifest.frames?.partial ?? false, half: manifest.frames?.half ?? false,
          width: manifest.probe?.video?.width ?? manifest.frames?.width ?? null, height: manifest.probe?.video?.height ?? manifest.frames?.height ?? null,
          durationMs: manifest.frames?.durationMs ?? null, hasAudio: Boolean(manifest.probe?.audio), createdAt: manifest.createdAt ?? null,
          totalMs: manifest.timing?.totalMs ?? null, head: manifest.git?.head ?? null, warnings: manifest.warnings?.length ?? 0,
        });
      } catch {}
    }
  }
  out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return out.slice(0, limit);
}

/** Lobbymedia per dealer (workspace/exports/lobbymedia/<dealer>/lobbymedia.json). */
export async function listLobbyMedia(root) {
  const base = join(resolve(root), 'workspace', 'exports', 'lobbymedia');
  let dealers = [];
  try { dealers = (await readdir(base)).filter(name => ID.test(name)).sort(); } catch { return []; }
  const out = [];
  for (const dealerId of dealers) {
    try {
      const record = JSON.parse(await readFile(join(base, dealerId, 'lobbymedia.json'), 'utf8'));
      out.push({
        dealerId, createdAt: record.createdAt ?? null, still: `lobbymedia/${dealerId}/${record.still?.file ?? 'lobbybild.png'}`, loop: `lobbymedia/${dealerId}/${record.loop?.file ?? 'lobbyloop.mp4'}`,
        record: `lobbymedia/${dealerId}/lobbymedia.json`, source: record.source ?? null, crop: record.crop ?? null, measure: record.measure ?? null,
        loopVideo: record.loop?.video ?? null, warnings: record.warnings ?? [],
      });
    } catch {}
  }
  return out;
}
