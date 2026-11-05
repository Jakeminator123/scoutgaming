// Runway jobs for the local studio: plan → submit → poll → download → V3, plus
// link-task and "Använd" (coordinate draft). Server only.
//
// plan     writes request.json with every reference as {"$ref": {path, sha256, contentType, bytes}}; no network.
// submit   needs {confirm: true, requestSha256} for exactly that request.json; references are re-read,
//          re-hashed and only then turned into data URIs or uploads. One paid POST, never retried.
// poll     writes task.json; download (after SUCCEEDED) writes output.<ext>, output.sha256,
//          copies to workspace/media/generated/<kind>/<sha>.<ext>, measures with ffprobe and writes
//          manifest.v3.json (checked with checkMediaStandardV3 against that measurement).
import { randomInt, timingSafeEqual } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { copyFile, mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { RunwayError, TASK_ID, createRunwayClient } from '../../../studio/lib/runway-client.mjs';
import { readRunwayKey, studioRoot } from '../env.mjs';
import { buildManifestV3, checkManifestV3 } from '../v3/manifest.mjs';
import { EXTENSION, factsFromProbe, ffprobeJson, measureFile, sha256Bytes, sha256File, sniffContentType } from '../v3/measure.mjs';
import { FILES, RESUBMITTABLE, STATUS_LABELS, TERMINAL, collectRefs, effectiveStatus, listJobDirs, readJob, redactor } from './journal.mjs';
import { StudioRunwayError, assertInside, ensureDir, fail, jobDir, jsonText, mediaPath, newJobId, readJson, workspaceLayout, writeAtomic } from './paths.mjs';
import { COORDINATE_ID, DEALER_PLANE, RECIPES, buildPlan, derivationsFor, normalizePlanInput, recipeById } from './recipes.mjs';
import { listCoordinateIds, listReferences } from './references.mjs';
import { readCoordinateRaw } from '../coordinates/store.mjs';
import { kindFromSegment } from '../coordinates/validate.mjs';
import { submitTask } from './submit.mjs';
import { drawGuide, fitImage, maskImage, readTools } from './tools.mjs';

const MB = 1024 * 1024;
const MAX_REF_BYTES = Object.freeze({ image: 40 * MB, video: 512 * MB, audio: 64 * MB });
const MAX_OUTPUT_BYTES = 1024 * MB;
const MAX_LIST = 200;
const ACTIVE = new Set(['sending', 'submitted', 'pending', 'throttled', 'running']);
// Errors thrown before submitTask touches the network: nothing was sent.
const NOT_SENT_CODES = new Set(['runway_bad_endpoint', 'runway_key_missing', 'runway_bad_body']);

// One in-flight operation per job in this process (Next may load this module per route bundle).
const LOCKS = (globalThis[Symbol.for('scoutgaming.video-studio.runway-locks')] ??= new Map());
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);

async function withJobLock(jobId, kind, fn) {
  if (LOCKS.has(jobId)) fail('Jobbet hanteras redan. Försök igen om en stund.', 409, 'job_busy');
  const entry = { kind, promise: null };
  LOCKS.set(jobId, entry);
  try { entry.promise = fn(); return await entry.promise; } finally { if (LOCKS.get(jobId) === entry) LOCKS.delete(jobId); }
}
const isSending = jobId => LOCKS.get(jobId)?.kind === 'submit';

// Cross-process claim for submit.json changes: an atomic mkdir, held only for local file work.
async function claim(dir, fn) {
  const lock = join(dir, 'submit.lock');
  try { await mkdir(lock); }
  catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    const info = await stat(lock).catch(() => null);
    if (!info || Date.now() - info.mtimeMs < 120_000) fail('Jobbet hanteras redan. Försök igen om en stund.', 409, 'job_busy');
    await rm(lock, { recursive: true, force: true });
    await mkdir(lock);
  }
  try { return await fn(); } finally { await rm(lock, { recursive: true, force: true }); }
}

async function copyIfAbsent(source, target, sha256) {
  try { await copyFile(source, target, fsConstants.COPYFILE_EXCL); }
  catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    if ((await sha256File(target)) !== sha256) fail('En fil med samma namn men annat innehåll finns redan.', 409, 'media_conflict');
  }
}

async function readHead(file) {
  const handle = await open(file, 'r');
  try { const buffer = Buffer.alloc(64); const { bytesRead } = await handle.read(buffer, 0, 64, 0); return buffer.subarray(0, bytesRead); }
  finally { await handle.close(); }
}

function toolFailure(error) {
  if (error instanceof StudioRunwayError || error instanceof RunwayError) return error;
  if (/_missing$/.test(error?.code ?? '')) return new StudioRunwayError(error.message, 503, error.code);
  if (error?.code === 'tool_failed') return new StudioRunwayError('ffmpeg eller ffprobe kunde inte behandla filen.', 422, 'tool_failed');
  return error;
}
const tooling = async promise => { try { return await promise; } catch (error) { throw toolFailure(error); } };

function errorRecord(error, redact) {
  const known = error instanceof RunwayError || error instanceof StudioRunwayError;
  return {
    code: typeof error?.code === 'string' ? error.code : 'error',
    message: redact(known ? error.message : 'Oväntat fel i studion.').slice(0, 1000),
    httpStatus: Number.isSafeInteger(error?.httpStatus) ? error.httpStatus : null,
  };
}

// --- Coordinate files (read only; owned by the scene editor) ----------------------
function sanitizeDealer(json, id) {
  const plane = json?.plane && Number.isFinite(json.plane.width) && Number.isFinite(json.plane.height) ? json.plane : DEALER_PLANE;
  const sx = DEALER_PLANE.width / plane.width, sy = DEALER_PLANE.height / plane.height;
  let positions = null;
  if (plain(json?.positions)) {
    positions = {};
    for (const key of ['1', '2', '3', '4', '5', '6', '7', 'dealer']) {
      const p = json.positions[key];
      if (p && Number.isFinite(p.cx) && Number.isFinite(p.cy) && p.cx >= 0 && p.cy >= 0 && p.cx <= plane.width && p.cy <= plane.height) positions[key] = { cx: Math.round(p.cx * sx), cy: Math.round(p.cy * sy) };
    }
  }
  const card = json?.card && [json.card.width, json.card.height].every(n => Number.isFinite(n) && n >= 8 && n <= 400) ? { width: Math.round(json.card.width * sx), height: Math.round(json.card.height * sy) } : null;
  return { id, positions, card };
}
function sanitizeTable(json, id) {
  const media = json?.media && typeof json.media.path === 'string'
    ? { path: json.media.path, sha256: typeof json.media.sha256 === 'string' ? json.media.sha256 : null,
      width: Number.isSafeInteger(json.media.width) ? json.media.width : null, height: Number.isSafeInteger(json.media.height) ? json.media.height : null }
    : null;
  const layouts = {};
  for (const view of ['desktop', 'mobile']) {
    const anchors = json?.layouts?.[view]?.anchors;
    if (!plain(anchors)) continue;
    const point = p => (p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null);
    layouts[view] = {
      placement: plain(json.layouts[view].placement) ? json.layouts[view].placement : null,
      anchors: { cardWidth: Number.isFinite(anchors.cardWidth) ? anchors.cardWidth : null, dealer: point(anchors.dealer),
        seats: Array.isArray(anchors.seats) ? anchors.seats.slice(0, 12).map(seat => ({ card: point(seat?.card), bet: point(seat?.bet) })) : [] },
    };
  }
  return { id, media, layouts };
}

export function createRunwayStudio({
  root = studioRoot(), workspace, fetchImpl = globalThis.fetch, keyProvider, tools, now = () => new Date(), random = {}, timeoutMs = 90_000, minPollMs = 4000,
} = {}) {
  const layout = workspaceLayout(root, workspace);
  const getTools = () => tools ?? readTools(layout.localConfig);
  const getKey = keyProvider ?? (() => readRunwayKey({ appDir: root }));
  const clientFor = key => createRunwayClient({ env: { RUNWAY_API_KEY: key }, fetchImpl, timeoutMs });
  const stamp = () => now().toISOString();

  // Samma lager som scenen (lib/coordinates/store.mjs): lokalt repots fil, på webben lagret först.
  async function readCoordinate(dir, id) {
    if (!COORDINATE_ID.test(id)) fail('Ogiltigt id för koordinatfil.', 400, 'plan_coordinate_id');
    const missing = () => fail(`Koordinatfilen finns inte: coordinates/${dir}/${id}.json`, 404, 'plan_coordinate_missing');
    let entry;
    try { entry = await readCoordinateRaw(kindFromSegment(dir), id, { root: layout.root }); }
    catch (error) { if (Number.isInteger(error?.statusCode) && error.statusCode < 500) missing(); throw error; }
    if (!entry) missing();
    if (entry.invalid) fail(`Koordinatfilen är inte giltig JSON: coordinates/${dir}/${id}.json`, 422, 'plan_coordinate_invalid');
    return dir === 'dealers' ? sanitizeDealer(entry.value, id) : sanitizeTable(entry.value, id);
  }

  async function resolveReference(path, rule, probe) {
    const { file, path: clean } = mediaPath(layout, path);
    const info = await stat(file);
    if (!info.isFile() || info.size < 16) fail(`Referensen är ingen giltig fil: ${clean}`, 422, 'plan_reference_file');
    const contentType = sniffContentType(await readHead(file));
    if (!rule.types.includes(contentType)) fail(`Fel filtyp för ${rule.label.toLowerCase()}: ${clean}`, 422, 'plan_reference_type');
    if (info.size > MAX_REF_BYTES[contentType.split('/')[0]]) fail(`Referensen är för stor: ${clean}`, 413, 'plan_reference_size');
    const ref = { $ref: { path: clean, sha256: await sha256File(file), contentType, bytes: info.size } };
    const facts = probe ? factsFromProbe(await tooling(ffprobeJson(file, getTools())), contentType) : null;
    return { ref, facts };
  }

  async function makeGuide(spec, original, dir) {
    const source = spec.source ? original[spec.source]?.[0]?.$ref : null;
    if (spec.source && !source) fail('Bilden att rita kortmålet på saknas.', 422, 'plan_guide_source');
    const sourceFile = source ? mediaPath(layout, source.path).file : null;
    const t = getTools();
    let size = spec.canvas ? { width: spec.canvas.width, height: spec.canvas.height } : null;
    if (sourceFile) {
      const facts = factsFromProbe(await tooling(ffprobeJson(sourceFile, t)), source.contentType);
      size = { width: facts.width, height: facts.height };
    }
    if (!size?.width || !size?.height) fail('Bildens mått kunde inte mätas.', 422, 'plan_guide_size');
    const local = join(dir, `guide-${spec.as}.png`);
    await tooling(drawGuide(t.ffmpeg, { source: sourceFile, size, canvas: spec.canvas ?? null, boxes: spec.boxes }, local));
    const sha256 = await sha256File(local), bytes = (await stat(local)).size;
    await ensureDir(join(layout.generated, 'guides'));
    await copyIfAbsent(local, join(layout.generated, 'guides', `${sha256}.png`), sha256);
    const path = `generated/guides/${sha256}.png`;
    return {
      ref: { $ref: { path, sha256, contentType: 'image/png', bytes } },
      record: { kind: spec.kind, as: spec.as, from: source ?? null, path, sha256, size, boxes: spec.boxes, note: spec.note, journalFile: `guide-${spec.as}.png` },
    };
  }

  async function plan(raw) {
    const input = normalizePlanInput(raw);
    const { recipe, model } = input;
    const seed = recipe.seed[model] ? (input.seed ?? (random.seed ? random.seed() : randomInt(0, 4294967296))) : null;
    const coordinates = {};
    for (const field of recipe.fields.filter(row => row.kind === 'coordinate')) {
      const id = input.fields[field.id];
      if (id) coordinates[field.dir === 'tables' ? 'table' : 'dealer'] = await readCoordinate(field.dir, id);
    }
    // The table's own graphic, when imported, is the natural base for its card targets.
    if (coordinates.table?.media?.path) {
      coordinates.table.mediaRef = await resolveReference(coordinates.table.media.path, { label: 'Bordsgrafik', types: ['image/png', 'image/jpeg', 'image/webp'] }, false)
        .then(resolved => resolved.ref).catch(() => null);
    }
    const refs = {}, facts = {};
    for (const rule of recipe.references) {
      refs[rule.id] = []; facts[rule.id] = [];
      for (const path of input.references[rule.id]) {
        const resolved = await resolveReference(path, rule, Boolean(rule.probe));
        refs[rule.id].push(resolved.ref); facts[rule.id].push(resolved.facts);
      }
    }
    const jobId = newJobId(recipe.id, now(), random.id);
    const dir = jobDir(layout, jobId);
    await ensureDir(dirname(dir));
    try { await mkdir(dir); } catch (error) { if (error?.code === 'EEXIST') fail('Jobb-id finns redan; försök igen.', 409, 'job_exists'); throw error; }
    try {
      const original = structuredClone(refs);
      const sources = { ...original, ...(coordinates.table?.mediaRef ? { table: [coordinates.table.mediaRef] } : {}) };
      const derived = [];
      for (const spec of derivationsFor(input, { refs: original, facts, coordinates })) {
        const guide = await makeGuide(spec, sources, dir);
        refs[spec.as] = [guide.ref];
        derived.push(guide.record);
      }
      const planned = buildPlan(input, { refs, facts, coordinates, seed });
      const request = {
        schemaVersion: 1, jobId, recipe: { id: recipe.id, version: recipe.version }, endpoint: planned.endpoint, model: planned.model,
        slot: input.slot ? { id: input.slot.id, label: input.slot.label } : null,
        input: { ratio: input.ratio, duration: input.duration, seed, fields: input.fields, references: input.references },
        coordinates, derived, body: planned.body, estimate: planned.estimate,
        output: { ...recipe.output, ...(recipe.output.mask ? { maskColor: input.fields[recipe.output.mask] } : {}) },
        createdAt: stamp(),
      };
      const text = jsonText(request);
      await writeFile(join(dir, FILES.request), text, { flag: 'wx' });
      return { jobId, requestSha256: sha256Bytes(Buffer.from(text, 'utf8')), requestText: text, request, estimate: planned.estimate };
    } catch (error) {
      await rm(dir, { recursive: true, force: true });
      throw error;
    }
  }

  async function loadVerified(ref) {
    const { file } = mediaPath(layout, ref.path);
    const bytes = await readFile(file);
    if (bytes.length !== ref.bytes || sha256Bytes(bytes) !== ref.sha256 || sniffContentType(bytes) !== ref.contentType) {
      fail(`Referensen ${ref.path} har ändrats sedan planeringen. Planera om.`, 409, 'submit_reference_changed');
    }
    return bytes;
  }

  async function activeCount(model, exceptJobId) {
    let count = 0;
    for (const { jobId, dir } of await listJobDirs(layout)) {
      if (jobId === exceptJobId) continue;
      const job = await readJob(dir).catch(() => null);
      if (job?.request?.model === model && ACTIVE.has(effectiveStatus(job, { sending: isSending(jobId) }))) count += 1;
    }
    return count;
  }

  async function submit(jobId, body) {
    if (!plain(body) || body.confirm !== true) fail('Bekräfta kostnaden först.', 400, 'submit_unconfirmed');
    if (typeof body.requestSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(body.requestSha256)) fail('requestSha256 saknas eller är ogiltig.', 400, 'submit_sha_missing');
    const dir = jobDir(layout, jobId);
    return withJobLock(jobId, 'submit', async () => {
      const job = await readJob(dir);
      if (!job) fail('Jobbet finns inte.', 404, 'job_missing');
      if (!timingSafeEqual(Buffer.from(job.requestSha256), Buffer.from(body.requestSha256))) fail('Godkännandet gäller inte exakt den här payloaden. Ladda om jobbet.', 409, 'submit_sha_mismatch');
      const request = job.request;
      if (!request) fail('request.json är skadad.', 500, 'journal_corrupt');
      if (job.submit && !RESUBMITTABLE.has(job.submit.status)) {
        fail(job.submit.taskId ? 'Jobbet är redan skickat och skickas aldrig igen.' : 'Utfallet är okänt och jobbet skickas inte igen. Kontrollera Runway-portalen och koppla task-ID.', 409, 'submit_locked');
      }
      const recipe = recipeById(request.recipe?.id);
      if (request.endpoint !== recipe.endpoint || !recipe.models.includes(request.model)) fail('request.json stämmer inte med receptet.', 409, 'submit_recipe_mismatch');
      if (recipe.limits?.parallel && (await activeCount(request.model, jobId)) >= recipe.limits.parallel) {
        fail(`Högst ${recipe.limits.parallel} ${request.model}-jobb samtidigt. Vänta tills ett är klart.`, 409, 'submit_parallel_limit');
      }
      const payload = structuredClone(request.body);
      const loaded = [];
      for (const item of collectRefs(payload)) loaded.push({ ...item, bytes: await loadVerified(item.ref) });
      const { key } = getKey();
      if (!key) fail('RUNWAY_API_KEY saknas (miljön, apps/video-studio/.env.local eller huvudcheckoutens .env.local).', 503, 'runway_key_missing');
      const redact = redactor(key);
      const submitFile = join(dir, FILES.submit);
      const startedAt = stamp();
      let attempts = [];
      await claim(dir, async () => {
        const current = await readJson(submitFile);
        if ((current?.status ?? null) !== (job.submit?.status ?? null) || (current && !RESUBMITTABLE.has(current.status))) fail('Jobbet ändrades under tiden. Ladda om.', 409, 'submit_changed');
        if (current) { const { attempts: older = [], ...last } = current; attempts = [...older, last]; }
        const sending = jsonText({ status: 'sending', requestSha256: job.requestSha256, startedAt, attempts });
        if (current) await writeAtomic(submitFile, sending); else await writeFile(submitFile, sending, { flag: 'wx' });
      });
      const base = { requestSha256: job.requestSha256, startedAt, attempts };
      let outcome;
      try {
        const runway = clientFor(key);
        for (const item of loaded) item.set(await runway.asset(item.bytes, item.ref.contentType, item.ref.path.split('/').pop()));
      } catch (error) {
        outcome = { ...base, status: 'not_sent', finishedAt: stamp(), error: errorRecord(error, redact) };
      }
      if (!outcome) {
        try {
          const result = await submitTask(request.endpoint, payload, { key, fetchImpl, timeoutMs });
          outcome = { ...base, status: 'submitted', taskId: result.taskId, estimatedCredits: result.estimatedCredits, finishedAt: stamp() };
        } catch (error) {
          const status = error instanceof RunwayError && NOT_SENT_CODES.has(error.code) ? 'not_sent'
            : error instanceof RunwayError && !error.submitUnknown ? 'rejected' : 'unknown';
          outcome = { ...base, status, finishedAt: stamp(), error: errorRecord(error, redact) };
        }
      }
      try { await writeAtomic(submitFile, jsonText(outcome)); }
      catch {
        fail(outcome.taskId ? `Jobbet skickades (task ${outcome.taskId}) men journalen kunde inte skrivas. Koppla task-ID.` : 'Journalen kunde inte skrivas; jobbet räknas som osäkert.', 500, 'journal_write_failed');
      }
      return view(jobId, await readJob(dir));
    });
  }

  async function existingRaw(dir) {
    let line;
    try { line = (await readFile(join(dir, FILES.outputSha), 'utf8')).trim(); } catch { return null; }
    const match = /^([a-f0-9]{64}) {2}(output\.(png|jpg|webp|mp4|webm))$/.exec(line);
    if (!match) return null;
    const file = join(dir, match[2]);
    try {
      const info = await stat(file);
      if ((await sha256File(file)) !== match[1]) return null;
      return { name: match[2], file, sha256: match[1], bytes: info.size, contentType: sniffContentType(await readHead(file)) };
    } catch { return null; }
  }

  async function downloadResult(job, dir, task, runway) {
    const request = job.request, recipe = recipeById(request.recipe.id), t = getTools();
    const url = task.output?.[0];
    if (typeof url !== 'string') fail('Runway angav inget resultat.', 502, 'download_no_output');
    let raw = await existingRaw(dir);
    if (!raw) {
      if (!runway) fail('RUNWAY_API_KEY saknas; resultatet kan inte hämtas.', 503, 'runway_key_missing');
      const bytes = await runway.download(url, { maxBytes: MAX_OUTPUT_BYTES });
      const contentType = sniffContentType(bytes);
      const video = recipe.output.media === 'video';
      if (!contentType || !EXTENSION[contentType] || (video ? !contentType.startsWith('video/') : !contentType.startsWith('image/'))) fail('Runway levererade en oväntad filtyp.', 502, 'download_type');
      const name = `output.${EXTENSION[contentType]}`, sha256 = sha256Bytes(bytes);
      await writeAtomic(join(dir, name), bytes);
      await writeAtomic(join(dir, FILES.outputSha), `${sha256}  ${name}\n`);
      raw = { name, file: join(dir, name), sha256, bytes: bytes.length, contentType };
    }
    const steps = [];
    let mediaFile = raw.file;
    if (recipe.output.fit) {
      const facts = factsFromProbe(await tooling(ffprobeJson(raw.file, t)), raw.contentType);
      const { width, height } = recipe.output.fit;
      if (facts.width !== width || facts.height !== height) {
        mediaFile = join(dir, 'output.fit.png');
        await tooling(fitImage(t.ffmpeg, raw.file, mediaFile, { width, height }));
        steps.push({ step: 'fit', file: 'output.fit.png', from: { width: facts.width, height: facts.height }, to: { width, height } });
      }
    }
    if (recipe.output.mask) {
      const masked = join(dir, 'output.masked.png');
      const result = await tooling(maskImage(t.ffmpeg, mediaFile, masked, { color: request.output?.maskColor ?? '#FF00FF' }));
      steps.push({ step: 'mask', file: 'output.masked.png', ...result });
      mediaFile = masked;
    }
    const mediaSha = await sha256File(mediaFile);
    const mediaType = sniffContentType(await readHead(mediaFile));
    const kind = recipe.output.v3Kind, ext = EXTENSION[mediaType];
    const path = `generated/${kind}/${mediaSha}.${ext}`;
    const target = join(layout.generated, kind, `${mediaSha}.${ext}`);
    await ensureDir(dirname(target));
    await copyIfAbsent(mediaFile, target, mediaSha);
    const { measured, facts } = await tooling(measureFile(target, t));
    let manifest;
    try {
      manifest = buildManifestV3({ kind, measured, assetVersion: `${recipe.id}-${mediaSha.slice(0, 12)}`,
        provenance: { recipeId: recipe.id, recipeVersion: recipe.version, sourceSha256: job.requestSha256 } });
    } catch { fail('Resultatet kunde inte beskrivas som V3 (mått saknas eller är ogiltiga).', 422, 'v3_invalid'); }
    const check = checkManifestV3(manifest, measured, { requireSilent: Boolean(recipe.output.requireSilent) });
    await writeAtomic(join(dir, FILES.manifest), jsonText(manifest));
    await writeAtomic(`${target}.v3.json`, jsonText(manifest));
    await writeAtomic(join(dir, FILES.download), jsonText({
      downloadedAt: stamp(), taskId: task.taskId, slot: request.slot ?? null, steps,
      raw: { file: raw.name, sha256: raw.sha256, bytes: raw.bytes, contentType: raw.contentType },
      media: { path, sha256: mediaSha, bytes: measured.size, contentType: measured.contentType, width: measured.width, height: measured.height, video: measured.video ?? null, seconds: facts.seconds },
      v3: { kind, status: check.status, checks: check.checks },
    }));
  }

  /** Poll once when due, then download a finished result. Returns a poll error text or null. */
  async function refresh(jobId, dir) {
    const job = await readJob(dir);
    if (!job || job.download || job.submit?.status !== 'submitted' || !TASK_ID.test(job.submit.taskId ?? '')) return null;
    const { key } = getKey();
    const redact = redactor(key);
    try {
      let task = job.task, runway = key ? clientFor(key) : null;
      const due = !task || (!TERMINAL.has(task.status) && now().getTime() - Date.parse(task.polledAt ?? 0) >= minPollMs);
      if (due) {
        if (!runway) return 'RUNWAY_API_KEY saknas; status kan inte hämtas.';
        const fresh = await runway.task(job.submit.taskId);
        task = { taskId: fresh.id, status: fresh.status, progress: fresh.progress, output: [...fresh.output], failure: fresh.failure,
          failureCode: fresh.failureCode, credits: fresh.credits, createdAt: fresh.createdAt, polledAt: stamp() };
        await writeAtomic(join(dir, FILES.task), jsonText(task));
      }
      if (task.status === 'SUCCEEDED') await downloadResult(job, dir, task, runway);
      return null;
    } catch (error) {
      return errorRecord(toolFailure(error), redact).message;
    }
  }

  function view(jobId, job, extra = {}) {
    const request = job.request ?? {};
    const recipe = RECIPES[request.recipe?.id] ?? null;
    const status = effectiveStatus(job, { sending: isSending(jobId) });
    const [, y, m, d] = /^(\d{4})(\d{2})(\d{2})/.exec(jobId);
    return {
      jobId, journal: `workspace/runway/${y}-${m}-${d}/${jobId}/`, recipe: request.recipe ?? null, recipeLabel: recipe?.label ?? request.recipe?.id ?? '?',
      endpoint: request.endpoint ?? null, model: request.model ?? null, slot: request.slot ?? null, createdAt: request.createdAt ?? null,
      estimate: request.estimate ?? null, requestSha256: job.requestSha256, status, statusLabel: STATUS_LABELS[status] ?? status,
      canSubmit: ['planned', 'not_sent', 'rejected'].includes(status), canLink: status === 'unknown', canUse: status === 'done' && Boolean(recipe?.output?.use),
      submit: job.submit ? { status: job.submit.status, taskId: job.submit.taskId ?? null, error: job.submit.error ?? null, startedAt: job.submit.startedAt ?? null,
        finishedAt: job.submit.finishedAt ?? null, linkedAt: job.submit.linkedAt ?? null, estimatedCredits: job.submit.estimatedCredits ?? null, attempts: job.submit.attempts?.length ?? 0 } : null,
      task: job.task ? { status: job.task.status, progress: job.task.progress, failure: job.task.failure, failureCode: job.task.failureCode, credits: job.task.credits, polledAt: job.task.polledAt } : null,
      result: job.download ? { path: job.download.media.path, file: `workspace/media/${job.download.media.path}`, contentType: job.download.media.contentType,
        width: job.download.media.width, height: job.download.media.height, video: job.download.media.video, v3: job.download.v3, steps: job.download.steps } : null,
      output: request.output ?? null, derived: request.derived ?? [],
      ...extra,
    };
  }

  async function get(jobId, { poll = true } = {}) {
    const dir = jobDir(layout, jobId);
    let pollError = null;
    // A job being submitted is not polled; the panel sees "Skickas".
    if (poll && !LOCKS.has(jobId)) {
      if (!(await readJob(dir))) fail('Jobbet finns inte.', 404, 'job_missing');
      LOCKS.set(jobId, { kind: 'poll' });
      try { pollError = await refresh(jobId, dir); } finally { LOCKS.delete(jobId); }
    }
    const job = await readJob(dir);
    if (!job) fail('Jobbet finns inte.', 404, 'job_missing');
    return view(jobId, job, { requestText: job.requestText, pollError });
  }

  async function list() {
    const out = [];
    for (const { jobId, dir } of (await listJobDirs(layout)).slice(0, MAX_LIST)) {
      const job = await readJob(dir).catch(() => null);
      if (job) out.push(view(jobId, job));
    }
    return out;
  }

  async function linkTask(jobId, body) {
    const taskId = typeof body?.taskId === 'string' ? body.taskId.trim() : '';
    if (!plain(body) || !TASK_ID.test(taskId)) fail('Ogiltigt task-ID.', 400, 'link_task_invalid');
    const dir = jobDir(layout, jobId);
    return withJobLock(jobId, 'link', async () => {
      const job = await readJob(dir);
      if (!job) fail('Jobbet finns inte.', 404, 'job_missing');
      if (effectiveStatus(job) !== 'unknown') fail(job.submit?.taskId ? 'Jobbet har redan ett task-ID.' : 'Bara jobb med okänt utfall kopplas till ett task-ID.', 409, 'link_task_state');
      const submitFile = join(dir, FILES.submit);
      await claim(dir, async () => {
        const current = await readJson(submitFile);
        if (!current || !['unknown', 'sending'].includes(current.status)) fail('Jobbet ändrades under tiden. Ladda om.', 409, 'link_task_changed');
        await writeAtomic(submitFile, jsonText({ ...current, status: 'submitted', taskId, linkedAt: stamp(), linkedFrom: current.status }));
      });
      return view(jobId, await readJob(dir));
    });
  }

  async function use(jobId, body = {}) {
    const dir = jobDir(layout, jobId);
    const job = await readJob(dir);
    if (!job) fail('Jobbet finns inte.', 404, 'job_missing');
    if (!job.download) fail('Resultatet är inte hämtat ännu.', 409, 'use_not_ready');
    const recipe = recipeById(job.request.recipe.id);
    const folder = recipe.output.use;
    if (!folder) fail('Bara bakgrunder, bordsgrafik, stolar och loopar blir koordinatutkast.', 409, 'use_kind');
    const label = typeof body?.label === 'string' && body.label.trim() ? body.label.replace(/\s+/g, ' ').trim() : `Runway · ${recipe.label} · ${job.request.createdAt.slice(0, 10)}`;
    if (label.length > 80 || /[\u0000-\u001f\u007f<>]/.test(label)) fail('Ogiltig etikett.', 400, 'use_label');
    const media = job.download.media;
    const prefix = { backgrounds: recipe.id === 'background-loop' ? 'rw-bg-loop' : 'rw-bg', tables: 'rw-table', chairs: 'rw-chair' }[folder];
    const id = `${prefix}-${media.sha256.slice(0, 10)}-v1`;
    let draft;
    if (folder === 'backgrounds' && recipe.id === 'background-loop') {
      const source = job.request.body?.promptImage?.[0]?.uri?.$ref;
      if (!source) fail('Loopens källbild saknas i request.json.', 409, 'use_loop_source');
      const { file } = mediaPath(layout, source.path);
      const facts = factsFromProbe(await tooling(ffprobeJson(file, getTools())), source.contentType);
      draft = { schemaVersion: 1, kind: 'background', id, label, renderer: 'image', media: { path: source.path, sha256: source.sha256 }, frame: { width: facts.width, height: facts.height },
        anchors: {}, events: [], loop: { path: media.path, sha256: media.sha256, width: media.width, height: media.height, ...(media.video ?? {}) } };
    } else if (folder === 'backgrounds') {
      draft = { schemaVersion: 1, kind: 'background', id, label, renderer: 'image', media: { path: media.path, sha256: media.sha256 }, frame: { width: media.width, height: media.height }, anchors: {}, events: [] };
    } else if (folder === 'tables') {
      const used = job.request.coordinates?.table?.layouts ?? null;
      const layoutOf = view => used?.[view] ? { placement: used[view].placement, anchors: used[view].anchors } : { placement: null, anchors: { cardWidth: null, dealer: null, seats: [] } };
      draft = { schemaVersion: 1, kind: 'table', id, media: { path: media.path, sha256: media.sha256, width: media.width, height: media.height }, pivot: { x: 0.5, y: 0 }, contactFraction: null,
        layouts: { desktop: layoutOf('desktop'), mobile: layoutOf('mobile') }, filmTemplate: null, calibration: { status: 'uncalibrated' } };
    } else {
      draft = { schemaVersion: 1, kind: 'chair', id, media: { path: media.path, sha256: media.sha256, width: media.width, height: media.height },
        layouts: { desktop: { x: 0.5, y: 0.42, width: 0.18 }, mobile: { x: 0.5, y: 0.47, width: 0.42 } }, transform: null, calibrationId: null };
    }
    const file = join(layout.coordinates, folder, `${id}.json`);
    assertInside(layout.coordinates, file);
    await ensureDir(dirname(file));
    try { await writeFile(file, jsonText(draft), { flag: 'wx' }); }
    catch (error) { if (error?.code === 'EEXIST') fail(`Utkastet finns redan: coordinates/${folder}/${id}.json`, 409, 'use_exists'); throw error; }
    return { id, file: `coordinates/${folder}/${id}.json`, draft };
  }

  function status() {
    const { key, source } = getKey();
    const t = getTools();
    return { configured: Boolean(key), source: key ? source : null, tools: { ffmpeg: Boolean(t.ffmpeg), ffprobe: Boolean(t.ffprobe) } };
  }

  const references = async () => ({ references: await listReferences(layout), coordinates: await listCoordinateIds(layout) });
  return Object.freeze({ layout, plan, submit, get, list, linkTask, use, status, references });
}

let shared = null;
/** The studio for the route handlers (one per process). */
export function defaultStudio() {
  shared ??= createRunwayStudio();
  return shared;
}
