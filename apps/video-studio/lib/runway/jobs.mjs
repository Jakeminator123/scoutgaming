// Runway jobs for the studio: plan → submit → poll → download → V3, plus link-task and "Använd"
// (coordinate draft). Server only. The flow is the same locally and on the web; where the journal,
// the media and the tools live is the "space" (space-local.mjs: workspace/ and ffmpeg; space-web.mjs:
// the private store and sharp/mediabunny).
//
// plan     writes request.json with every reference as {"$ref": {path, sha256, contentType, bytes}}; no network.
// submit   needs {confirm: true, requestSha256} for exactly that request.json; references are re-read,
//          re-hashed and only then turned into data URIs or uploads. One paid POST, never retried. On the
//          web the day's usage is journalled first (budget.mjs; 429 runway_daily_budget when a cap is set).
// poll     writes task.json; download (after SUCCEEDED) keeps the raw output, fits and masks it, publishes
//          the result as generated/<kind>/<sha>.<ext>, measures it and writes manifest.v3.json (checked
//          with checkMediaStandardV3 against that measurement) and download.json.
import { randomInt, timingSafeEqual } from 'node:crypto';
import { RunwayError, TASK_ID, createRunwayClient } from '../../../studio/lib/runway-client.mjs';
import { studioRoot } from '../env.mjs';
import { runsOnVercel } from '../platform.mjs';
import { getStorage } from '../storage/index.mjs';
import { buildManifestV3, checkManifestV3 } from '../v3/manifest.mjs';
import { EXTENSION, sha256Bytes, sniffContentType } from '../v3/measure.mjs';
import { createBudget } from './budget.mjs';
import { RESUBMITTABLE, STATUS_LABELS, TERMINAL, collectRefs, effectiveStatus, redactor } from './journal.mjs';
import { JOB_ID, StudioRunwayError, fail, jsonText, newJobId, workspaceLayout } from './paths.mjs';
import { COORDINATE_ID, DEALER_PLANE, RECIPES, buildPlan, derivationsFor, normalizePlanInput, recipeById } from './recipes.mjs';
import { readCoordinateRaw } from '../coordinates/store.mjs';
import { kindFromSegment } from '../coordinates/validate.mjs';
import { createLocalSpace } from './space-local.mjs';
import { createWebSpace } from './space-web.mjs';
import { submitTask } from './submit.mjs';

const MB = 1024 * 1024;
const MAX_REF_BYTES = Object.freeze({ image: 40 * MB, video: 512 * MB, audio: 64 * MB });
const MAX_LIST = 200;
// The web panel shows at most 40 jobs; each job is up to five reads in the store.
const MAX_LIST_WEB = 60;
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
const checkJobId = jobId => { if (typeof jobId !== 'string' || !JOB_ID.test(jobId)) fail('Ogiltigt jobb-id.', 400, 'studio_job_id_invalid'); return jobId; };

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

/**
 * The studio. Locally (default without VERCEL) the journal and media are files under workspace/ and the
 * tools are ffmpeg/ffprobe; with `storage` in blob mode (default on Vercel) they live in the private store.
 */
export function createRunwayStudio({
  root = studioRoot(), workspace, fetchImpl = globalThis.fetch, keyProvider, tools, now = () => new Date(), random = {}, timeoutMs = 90_000, minPollMs = 4000,
  env = process.env, storage = runsOnVercel(env) ? getStorage({ env }) : null,
} = {}) {
  const layout = workspaceLayout(root, workspace);
  const web = storage?.mode === 'blob';
  const space = web ? createWebSpace({ layout, storage, env, keyProvider, now }) : createLocalSpace({ layout, tools, keyProvider });
  const budget = web ? createBudget({ storage, env, now }) : null;
  const clientFor = key => createRunwayClient({ env: { RUNWAY_API_KEY: key }, fetchImpl, timeoutMs });
  const stamp = () => now().toISOString();
  const tooling = async promise => { try { return await promise; } catch (error) { throw space.toolFailure(error); } };

  // "Sending" is this process's lock; on the web also a fresh "sending" written by another instance.
  const isSending = (jobId, job) => LOCKS.get(jobId)?.kind === 'submit'
    || (space.sendingGraceMs > 0 && job?.submit?.status === 'sending' && now().getTime() - Date.parse(job.submit.startedAt ?? 0) < space.sendingGraceMs);

  // Samma lager som scenen (lib/coordinates/store.mjs): lokalt repots fil, på webben lagret först.
  async function readCoordinate(dir, id) {
    if (!COORDINATE_ID.test(id)) fail('Ogiltigt id för koordinatfil.', 400, 'plan_coordinate_id');
    const missing = () => fail(`Koordinatfilen finns inte: coordinates/${dir}/${id}.json`, 404, 'plan_coordinate_missing');
    let entry;
    try { entry = await readCoordinateRaw(kindFromSegment(dir), id, { root: layout.root, storage: space.storage }); }
    catch (error) { if (Number.isInteger(error?.statusCode) && error.statusCode < 500) missing(); throw error; }
    if (!entry) missing();
    if (entry.invalid) fail(`Koordinatfilen är inte giltig JSON: coordinates/${dir}/${id}.json`, 422, 'plan_coordinate_invalid');
    return dir === 'dealers' ? sanitizeDealer(entry.value, id) : sanitizeTable(entry.value, id);
  }

  async function resolveReference(path, rule, probe) {
    const found = await space.inspectReference(path);
    if (!rule.types.includes(found.contentType)) fail(`Fel filtyp för ${rule.label.toLowerCase()}: ${found.path}`, 422, 'plan_reference_type');
    if (found.size > MAX_REF_BYTES[found.contentType.split('/')[0]]) fail(`Referensen är för stor: ${found.path}`, 413, 'plan_reference_size');
    const ref = { $ref: { path: found.path, sha256: await found.sha256(), contentType: found.contentType, bytes: found.size } };
    const facts = probe ? await space.probe(found.handle, found.contentType) : null;
    return { ref, facts };
  }

  async function makeGuide(spec, original, ctx) {
    const source = spec.source ? original[spec.source]?.[0]?.$ref : null;
    if (spec.source && !source) fail('Bilden att rita kortmålet på saknas.', 422, 'plan_guide_source');
    const sourceHandle = source ? await space.refHandle(source) : null;
    let size = spec.canvas ? { width: spec.canvas.width, height: spec.canvas.height } : null;
    if (sourceHandle) {
      const facts = await space.probe(sourceHandle, source.contentType);
      size = { width: facts.width, height: facts.height };
    }
    if (!size?.width || !size?.height) fail('Bildens mått kunde inte mätas.', 422, 'plan_guide_size');
    const guide = await space.drawGuide(ctx, spec.as, { source: sourceHandle, size, canvas: spec.canvas ?? null, boxes: spec.boxes });
    const { sha256, size: bytes } = await space.hashOf(guide);
    const published = await space.publish('guides', guide, { sha256, contentType: 'image/png' });
    await space.finishPublish(published, { measured: { sha256, size: bytes, contentType: 'image/png', width: size.width, height: size.height }, measuredBy: 'sharp' });
    const path = published.path;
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
    const ctx = await space.beginPlan(jobId);
    try {
      const original = structuredClone(refs);
      const sources = { ...original, ...(coordinates.table?.mediaRef ? { table: [coordinates.table.mediaRef] } : {}) };
      const derived = [];
      for (const spec of derivationsFor(input, { refs: original, facts, coordinates })) {
        const guide = await makeGuide(spec, sources, ctx);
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
      await space.writeRequest(ctx, text);
      return { jobId, requestSha256: sha256Bytes(Buffer.from(text, 'utf8')), requestText: text, request, estimate: planned.estimate };
    } catch (error) {
      await space.abortPlan(ctx);
      throw error;
    }
  }

  async function activeCount(model, exceptJobId) {
    let count = 0;
    for (const { jobId, hint } of await space.listJobs()) {
      if (jobId === exceptJobId) continue;
      const job = await space.readJob(jobId, hint).catch(() => null);
      if (job?.request?.model === model && ACTIVE.has(effectiveStatus(job, { sending: isSending(jobId, job) }))) count += 1;
    }
    return count;
  }

  async function submit(jobId, body) {
    if (!plain(body) || body.confirm !== true) fail('Bekräfta kostnaden först.', 400, 'submit_unconfirmed');
    if (typeof body.requestSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(body.requestSha256)) fail('requestSha256 saknas eller är ogiltig.', 400, 'submit_sha_missing');
    checkJobId(jobId);
    return withJobLock(jobId, 'submit', async () => {
      const job = await space.readJob(jobId);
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
      for (const item of collectRefs(payload)) loaded.push({ ...item, bytes: await space.loadVerified(item.ref) });
      const { key } = space.key();
      if (!key) fail(space.keyMissingText, 503, 'runway_key_missing');
      const redact = redactor(key);
      const startedAt = stamp();
      // On the web: the day's usage first (429 runway_daily_budget over a set cap), released if the claim fails.
      const reservation = budget ? await budget.reserve(jobId, request.estimate?.credits) : null;
      let claim;
      try {
        claim = await space.claimSubmit(jobId, job, attempts => ({ status: 'sending', requestSha256: job.requestSha256, startedAt, attempts }), RESUBMITTABLE);
      } catch (error) {
        if (reservation) await budget.release(reservation).catch(() => {});
        throw error;
      }
      const base = { requestSha256: job.requestSha256, startedAt, attempts: claim.attempts };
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
      // Best effort: a reservation that is not settled keeps counting (the cautious side).
      if (reservation) await budget.settle(reservation, outcome).catch(() => {});
      try { await space.finishSubmit(jobId, claim, outcome); }
      catch {
        fail(outcome.taskId ? `Jobbet skickades (task ${outcome.taskId}) men journalen kunde inte skrivas. Koppla task-ID.` : 'Journalen kunde inte skrivas; jobbet räknas som osäkert.', 500, 'journal_write_failed');
      }
      return view(jobId, await space.readJob(jobId));
    });
  }

  async function downloadResult(jobId, job, task, runway) {
    const request = job.request, recipe = recipeById(request.recipe.id);
    const url = task.output?.[0];
    if (typeof url !== 'string') fail('Runway angav inget resultat.', 502, 'download_no_output');
    let raw = await space.readRawOutput(jobId, job);
    if (!raw) {
      if (!runway) fail('RUNWAY_API_KEY saknas; resultatet kan inte hämtas.', 503, 'runway_key_missing');
      const video = recipe.output.media === 'video';
      const bytes = await runway.download(url, { maxBytes: space.maxOutputBytes(video) });
      const contentType = sniffContentType(bytes);
      if (!contentType || !EXTENSION[contentType] || (video ? !contentType.startsWith('video/') : !contentType.startsWith('image/'))) fail('Runway levererade en oväntad filtyp.', 502, 'download_type');
      raw = await space.saveRawOutput(jobId, bytes, contentType);
    }
    const steps = [];
    let media = raw;
    if (recipe.output.fit) {
      const facts = await space.probe(raw, raw.contentType);
      const { width, height } = recipe.output.fit;
      if (facts.width !== width || facts.height !== height) {
        media = await space.fitImage(jobId, raw, { width, height });
        steps.push({ step: 'fit', file: 'output.fit.png', from: { width: facts.width, height: facts.height }, to: { width, height } });
      }
    }
    if (recipe.output.mask) {
      const masked = await space.maskImage(jobId, media, { color: request.output?.maskColor ?? '#FF00FF' });
      steps.push({ step: 'mask', file: 'output.masked.png', ...masked.result });
      media = masked.handle;
    }
    const kind = recipe.output.v3Kind;
    const { sha256: mediaSha, contentType: mediaType } = await space.hashOf(media);
    const published = await space.publish(kind, media, { sha256: mediaSha, contentType: mediaType });
    const { measured, facts, measuredBy } = await space.measure(published.handle);
    let manifest;
    try {
      manifest = buildManifestV3({ kind, measured, assetVersion: `${recipe.id}-${mediaSha.slice(0, 12)}`,
        provenance: { recipeId: recipe.id, recipeVersion: recipe.version, sourceSha256: job.requestSha256 } });
    } catch { fail('Resultatet kunde inte beskrivas som V3 (mått saknas eller är ogiltiga).', 422, 'v3_invalid'); }
    const check = checkManifestV3(manifest, measured, { requireSilent: Boolean(recipe.output.requireSilent) });
    await space.writeManifest(jobId, manifest);
    await space.finishPublish(published, { manifest, measured, facts, measuredBy, jobId });
    await space.writeDownload(jobId, {
      downloadedAt: stamp(), taskId: task.taskId, slot: request.slot ?? null, steps,
      raw: { file: raw.name, sha256: raw.sha256, bytes: raw.bytes, contentType: raw.contentType },
      media: { path: published.path, sha256: mediaSha, bytes: measured.size, contentType: measured.contentType, width: measured.width, height: measured.height, video: measured.video ?? null, seconds: facts.seconds,
        ...(web ? { measuredBy } : {}) },
      v3: { kind, status: check.status, checks: check.checks },
    });
  }

  /** Poll once when due, then download a finished result. Returns a poll error text or null. */
  async function refresh(jobId) {
    const job = await space.readJob(jobId);
    if (!job || job.download || job.submit?.status !== 'submitted' || !TASK_ID.test(job.submit.taskId ?? '')) return null;
    const { key } = space.key();
    const redact = redactor(key);
    try {
      let task = job.task, runway = key ? clientFor(key) : null;
      const due = !task || (!TERMINAL.has(task.status) && now().getTime() - Date.parse(task.polledAt ?? 0) >= minPollMs);
      if (due) {
        if (!runway) return 'RUNWAY_API_KEY saknas; status kan inte hämtas.';
        const fresh = await runway.task(job.submit.taskId);
        task = { taskId: fresh.id, status: fresh.status, progress: fresh.progress, output: [...fresh.output], failure: fresh.failure,
          failureCode: fresh.failureCode, credits: fresh.credits, createdAt: fresh.createdAt, polledAt: stamp() };
        await space.writeTask(jobId, job, task);
      }
      if (task.status === 'SUCCEEDED') await downloadResult(jobId, job, task, runway);
      return null;
    } catch (error) {
      return errorRecord(space.toolFailure(error), redact).message;
    }
  }

  function view(jobId, job, extra = {}) {
    const request = job.request ?? {};
    const recipe = RECIPES[request.recipe?.id] ?? null;
    const status = effectiveStatus(job, { sending: isSending(jobId, job) });
    return {
      jobId, journal: space.journalLabel(jobId), recipe: request.recipe ?? null, recipeLabel: recipe?.label ?? request.recipe?.id ?? '?',
      endpoint: request.endpoint ?? null, model: request.model ?? null, slot: request.slot ?? null, createdAt: request.createdAt ?? null,
      estimate: request.estimate ?? null, requestSha256: job.requestSha256, status, statusLabel: STATUS_LABELS[status] ?? status,
      canSubmit: ['planned', 'not_sent', 'rejected'].includes(status), canLink: status === 'unknown', canUse: status === 'done' && Boolean(recipe?.output?.use),
      submit: job.submit ? { status: job.submit.status, taskId: job.submit.taskId ?? null, error: job.submit.error ?? null, startedAt: job.submit.startedAt ?? null,
        finishedAt: job.submit.finishedAt ?? null, linkedAt: job.submit.linkedAt ?? null, estimatedCredits: job.submit.estimatedCredits ?? null, attempts: job.submit.attempts?.length ?? 0 } : null,
      task: job.task ? { status: job.task.status, progress: job.task.progress, failure: job.task.failure, failureCode: job.task.failureCode, credits: job.task.credits, polledAt: job.task.polledAt } : null,
      result: job.download ? { path: job.download.media.path, file: space.resultFile(job.download.media.path), contentType: job.download.media.contentType,
        width: job.download.media.width, height: job.download.media.height, video: job.download.media.video, v3: job.download.v3, steps: job.download.steps } : null,
      output: request.output ?? null, derived: request.derived ?? [],
      ...extra,
    };
  }

  async function get(jobId, { poll = true } = {}) {
    checkJobId(jobId);
    let pollError = null;
    // A job being submitted is not polled; the panel sees "Skickas".
    if (poll && !LOCKS.has(jobId)) {
      if (!(await space.readJob(jobId))) fail('Jobbet finns inte.', 404, 'job_missing');
      LOCKS.set(jobId, { kind: 'poll' });
      try { pollError = await refresh(jobId); } finally { LOCKS.delete(jobId); }
    }
    const job = await space.readJob(jobId);
    if (!job) fail('Jobbet finns inte.', 404, 'job_missing');
    return view(jobId, job, { requestText: job.requestText, pollError });
  }

  async function list() {
    const out = [];
    for (const { jobId, hint } of (await space.listJobs()).slice(0, web ? MAX_LIST_WEB : MAX_LIST)) {
      const job = await space.readJob(jobId, hint).catch(() => null);
      if (job) out.push(view(jobId, job));
    }
    return out;
  }

  async function linkTask(jobId, body) {
    const taskId = typeof body?.taskId === 'string' ? body.taskId.trim() : '';
    if (!plain(body) || !TASK_ID.test(taskId)) fail('Ogiltigt task-ID.', 400, 'link_task_invalid');
    checkJobId(jobId);
    return withJobLock(jobId, 'link', async () => {
      const job = await space.readJob(jobId);
      if (!job) fail('Jobbet finns inte.', 404, 'job_missing');
      if (effectiveStatus(job, { sending: isSending(jobId, job) }) !== 'unknown') fail(job.submit?.taskId ? 'Jobbet har redan ett task-ID.' : 'Bara jobb med okänt utfall kopplas till ett task-ID.', 409, 'link_task_state');
      await space.linkSubmit(jobId, current => {
        if (!current || !['unknown', 'sending'].includes(current.status)) fail('Jobbet ändrades under tiden. Ladda om.', 409, 'link_task_changed');
        return { ...current, status: 'submitted', taskId, linkedAt: stamp(), linkedFrom: current.status };
      });
      return view(jobId, await space.readJob(jobId));
    });
  }

  async function use(jobId, body = {}) {
    checkJobId(jobId);
    const job = await space.readJob(jobId);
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
      const facts = await tooling(space.probe(await space.refHandle(source), source.contentType));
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
    await space.writeDraft(folder, id, draft);
    return { id, file: `coordinates/${folder}/${id}.json`, draft };
  }

  async function status() {
    const { key, source } = space.key();
    return { mode: space.mode, configured: Boolean(key), source: key ? source : null, tools: space.tools(), budget: budget ? await budget.summary().catch(() => null) : null };
  }

  const references = () => space.references();
  return Object.freeze({ layout, mode: space.mode, plan, submit, get, list, linkTask, use, status, references });
}

let shared = null;
/** The studio for the route handlers (one per process). */
export function defaultStudio() {
  shared ??= createRunwayStudio();
  return shared;
}
