// Talbanken i Admin: dealerns förberedelse för rörligt tal, byggd som ett Jobb (typen talbank, services/studio-worker/kinds/talbank.mjs).
//
//   GET  /admin-app/api/jobs/talbank/<dealer>   Admin-sessionen: läget (saknas, byggs, klar, misslyckades) och vad som skulle ingå
//   POST /admin-app/api/jobs/talbank/<dealer>   Admin-sessionen: köar jobbet. Servern väljer klippen (talbank-sources.mjs);
//                                               klienten skickar inget
//   GET  /admin-app/api/jobs/<id>/talbank       bara jobbtjänsten (Bearer STUDIO_WORKER_ADMIN_TOKEN): klippens privata
//                                               sökvägar, sha256 och storlek för ett körande talbankjobb (exakt de klipp som
//                                               köades: med klipp "vila" i tal-route.mjs bara vilan), och dealerns GPU-plats
//                                               (endpointId) som den är nu: raden, annars driftprofilen i miljövariabeln. Utan
//                                               plats 409 studio_talbank_ingen_plats, och jobbet faller utan att något byggs
//   POST /admin-app/api/jobs/<id>/talbank       bara jobbtjänsten: den färdiga banken {record, bankHash, sourceSetSha256}.
//                                               Admin kontrollerar den (talbank-bank.mjs) och sparar dealers[].movingSpeech i en
//                                               sparning; samma bank två gånger (ett tappat svar) sparar inget nytt
//
// dealers[].movingSpeech är serverägt (moving-speech-registration.mjs): detta är enda skrivvägen. Ett misslyckat eller avbrutet
// jobb når aldrig hit med en bank, så dealern lämnas som den var.
import { STUDIO_DEALER_TAL_KINDS, STUDIO_JOB_KINDS, validateStudioJobRequest, isStudioJobId } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { StudioStorageError } from '../../../packages/studio-registry/server/document-contract.mjs';
import { movingSpeechRegistration, withDealerMovingSpeech } from '../../../packages/studio-registry/server/moving-speech-registration.mjs';
import { movingDriftConfiguration } from '../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import { movingSpeechEndpointId } from '../../../packages/presentation/server/moving-speech-endpoints.mjs';
import { assertMovingSpeechSource } from '../../../services/game/speech/moving/moving-speech-bank.mjs';
import { sameWorkerToken } from './snabb-import-route.mjs';
import { logStudioServerFailure } from './studio-error-log.mjs';
import { talbankPayload, talbankPlan } from './dealers/talbank-sources.mjs';
import { createTalbankBlobReaders, verifyTalbankBank } from './dealers/talbank-bank.mjs';

export const TALBANK_KIND = 'talbank';
const DEALER = /^[a-z][a-z0-9-]{0,39}$/;
const headers = Object.freeze({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
const answer = (value, status = 200) => Response.json(value, { status, headers });
const refusal = (error, status, detail = null) => answer({ error, ...(detail ? { detail } : {}) }, status);
const fail = (code, status) => { throw new StudioStorageError(code, status); };

/** Talbankjobbets fel när dealern saknar GPU-plats när jobbet körs (kortet Tal visar meningen). */
export const TALBANK_NO_PLACE = 'Dealern har ingen GPU-plats. Tryck Sätt upp tal på kortet Tal.';

/** Texterna som Admins kort visar för talbankens egna koder (studio-jobs-api.mjs). */
export const TALBANK_MESSAGES = Object.freeze({
  studio_talbank_refused: 'Talbanken kan inte byggas för den här dealern ännu.',
  studio_job_busy: 'Talbanken byggs redan. Vänta tills den är klar.',
  studio_dealer_not_found: 'Dealern finns inte i Admin.',
});

/**
 * Dealerns GPU-plats (endpointen för bankjobbet och replikerna), annars null. Med project (det sparade projektet) gäller dealerns rad
 * först (dealers[].movingEndpoint) och miljövariabeln CROUPIER_STUDIO_MOVING_DRIFT_PROFILES som reserv, med samma regel
 * som motorn (moving-speech-endpoints.mjs): en rad som inte går att använda ger ingen endpoint. Utan project läses bara
 * miljövariabeln, som förut.
 */
export function talbankEndpoint(env, dealerId, project = null) {
  try { return movingSpeechEndpointId({ configuration: movingDriftConfiguration(env), project, dealerId }); } catch { return null; }
}

/** Kortets läge ur det sparade fältet och dealerns senaste jobb. */
export function talbankState({ movingSpeech = null, jobs = [] } = {}) {
  const latest = jobs[0] ?? null;
  if (latest && ['queued', 'running'].includes(latest.status)) return 'byggs';
  if (movingSpeech) return 'klar';
  if (latest && ['failed', 'cancelled'].includes(latest.status)) return 'misslyckades';
  return 'saknas';
}

/**
 * jobs är jobbkön (studio-jobs-store.mjs). runtime ger projektet och mediekatalogen och sparar:
 *   loadProject() → projektet, inventory() → {videos}, mediaRecords(ids) → [{id, record}],
 *   saveProject(next, {expectedRevision, actor}) sparar med Admins egna kontroller, readers ({read, digest}) läser privat Blob.
 * afterBank(dealerId, {actor}) körs efter att en ny bank sparats: rörligt tal slås på när regeln tillåter (dealers/rorligt-tal.mjs).
 */
export function createTalbankRoutes({ jobs, runtime, env = process.env, now = Date.now, afterBank = null } = {}) {
  const workerToken = request => {
    const expected = env.STUDIO_WORKER_ADMIN_TOKEN?.trim() ?? '';
    if (expected.length < 32) return refusal('studio_talbank_unconfigured', 503, 'STUDIO_WORKER_ADMIN_TOKEN saknas i Admin.');
    const header = request.headers.get('authorization') ?? '';
    return sameWorkerToken(header.startsWith('Bearer ') ? header.slice(7).trim() : '', expected) ? null : refusal('studio_request_rejected', 401);
  };
  async function runningJob(id) {
    if (!isStudioJobId(id)) return [null, refusal('studio_job_not_found', 404)];
    if (!await jobs.ready()) return [null, refusal('studio_migration_required', 503)];
    const job = await jobs.get(id);
    if (!job || job.kind !== TALBANK_KIND) return [null, refusal('studio_job_not_found', 404)];
    if (job.status !== 'running' || job.cancelRequestedAt) return [null, refusal('studio_talbank_not_running', 409, 'Talbankjobbet körs inte (avslutat eller avbrutet).')];
    return [job, null];
  }

  // Klippens privata sökvägar för workern: varje klipp är fortfarande dealerns egen publicerade media med samma id. Dealerns
  // GPU-plats slås upp nu, när jobbet körs (platsen kan ha skapats efter köningen, i Sätt upp tal); utan plats byggs ingen bank,
  // och ingen annan dealers plats används.
  async function sources(job) {
    const { dealerId, clips, rest } = job.payload;
    const endpointId = talbankEndpoint(env, dealerId, await runtime.loadProject());
    if (!endpointId) return refusal('studio_talbank_ingen_plats', 409, TALBANK_NO_PLACE);
    const inventory = await runtime.inventory();
    const videos = new Map((inventory?.videos ?? []).map(video => [video.id, video]));
    const rows = new Map((await runtime.mediaRecords(clips)).map(row => [row.id, row.record]));
    const list = [];
    for (const videoId of clips) {
      const record = rows.get(videoId), video = videos.get(videoId);
      try { assertMovingSpeechSource(video, dealerId); } catch { return refusal('studio_talbank_source_unpublished', 409, `Klippet ${videoId} är inte längre dealerns publicerade media.`); }
      if (!record || record.classification?.dealerId !== dealerId || record.sha256 !== video.sha256 || record.size !== video.bytes || record.contentType !== 'video/mp4') {
        return refusal('studio_talbank_source_unpublished', 409, `Klippet ${videoId} är inte längre dealerns publicerade media.`);
      }
      list.push({ videoId, pathname: record.pathname, sha256: record.sha256, size: record.size, contentType: record.contentType });
    }
    return answer({ dealerId, rest, endpointId, sources: list });
  }

  async function bind(request, job) {
    let body;
    try { body = await request.json(); } catch { return refusal('studio_invalid_request', 400); }
    const { dealerId, clips, rest } = job.payload;
    try {
      const project = await runtime.loadProject();
      const dealer = (project?.dealers ?? []).find(row => row.id === dealerId);
      if (!dealer) return refusal('studio_dealer_not_found', 404, 'Dealern finns inte längre i Admin.');
      const checked = await verifyTalbankBank({ dealerId, result: body, ...runtime.readers(), inventory: await runtime.inventory(), expected: { clips, rest } });
      // Samma bank igen (workern fick inget svar förra gången): redan sparad, inget skrivs.
      if (dealer.movingSpeech?.jobId === job.id && dealer.movingSpeech.record.sha256 === checked.record.sha256) {
        return answer({ dealerId, done: true, builtAtMs: dealer.movingSpeech.builtAtMs, clips: checked.clips, frames: checked.frames });
      }
      // Före skrivningen: jobbet körs fortfarande och ingen har bett om avbrytning.
      const current = await jobs.get(job.id);
      if (current?.status !== 'running' || current.cancelRequestedAt) return refusal('studio_talbank_not_running', 409, 'Talbankjobbet avbröts.');
      const value = movingSpeechRegistration({ record: checked.record, bankHash: checked.bankHash, sourceSetSha256: checked.sourceSetSha256,
        enabled: dealer.movingSpeech?.enabled ?? true, jobId: job.id, builtAtMs: now() }, { dealerId });
      await runtime.saveProject(withDealerMovingSpeech(project, dealerId, value), { expectedRevision: project.revision, actor: job.createdBy });
      // Banken är sparad; ett fel i nästa steg fäller den aldrig (kortet Tal tar steget igen).
      if (typeof afterBank === 'function') {
        try { await afterBank(dealerId, { actor: job.createdBy }); }
        catch (error) {
          if (!String(error?.code ?? '').startsWith('studio_tal_')) { try { logStudioServerFailure(error, { method: 'POST', route: '/admin-app/api/jobs/talbank/rorligt' }); } catch { /* svaret går ändå */ } }
        }
      }
      return answer({ dealerId, done: true, builtAtMs: value.builtAtMs, clips: checked.clips, frames: checked.frames });
    } catch (error) {
      const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(error.code) ? error.code : 'studio_talbank_failed';
      const retry = error?.statusCode === 409 || error?.statusCode === 423 || /(?:_busy|_timeout|_unavailable)$/.test(code);
      const status = retry ? 503 : [400, 404, 409, 422].includes(error?.statusCode) ? error.statusCode : 503;
      if (status === 503 && !retry) { try { logStudioServerFailure(error, { method: 'POST', route: '/admin-app/api/jobs/talbank' }); } catch { /* svaret går ändå */ } }
      return answer({ error: retry ? 'studio_talbank_retry' : code, ...(typeof error?.detail === 'string' ? { detail: error.detail } : {}) }, status);
    }
  }

  async function status(dealerId) {
    const project = await runtime.loadProject();
    const dealer = (project?.dealers ?? []).find(row => row.id === dealerId);
    if (!dealer) fail('studio_dealer_not_found', 404);
    const recent = await jobs.listForDealer(TALBANK_KIND, dealerId, 5);
    const plan = talbankPlan({ project, inventory: await runtime.inventory(), dealerId });
    const saved = dealer.movingSpeech ?? null;
    const built = saved?.jobId ? (recent.find(row => row.id === saved.jobId) ?? await jobs.get(saved.jobId).catch(() => null)) : null;
    const latest = recent[0] ?? null;
    // En sparad bank av bara vilan (klipp "vila", tal-route.mjs) är ett val: kortet varnar då inte för givklipp hon inte ska ha.
    const onlyRest = Array.isArray(built?.payload?.clips) && built.payload.clips.length === 1 && built.payload.clips[0] === built.payload.rest?.videoId;
    return answer({
      dealerId, state: talbankState({ movingSpeech: saved, jobs: recent }),
      bank: saved ? { builtAtMs: saved.builtAtMs, enabled: saved.enabled, clips: Array.isArray(built?.payload?.clips) ? built.payload.clips.length : null } : null,
      job: latest ? { id: latest.id, status: latest.status, createdAt: latest.createdAt, finishedAt: latest.finishedAt } : null,
      plan: plan.ok ? { ok: true, clips: plan.clips.length, deals: plan.clips.filter(clip => clip.role === 'giv').length }
        : { ok: false, text: onlyRest && plan.problem === 'giv' ? '' : plan.text },
    });
  }

  async function queue(dealerId, actor) {
    const project = await runtime.loadProject();
    if (!(project?.dealers ?? []).some(row => row.id === dealerId)) fail('studio_dealer_not_found', 404);
    const plan = talbankPlan({ project, inventory: await runtime.inventory(), dealerId });
    if (!plan.ok) return answer({ error: 'studio_talbank_refused', message: plan.text }, 422);
    // Utan GPU-plats byggs ingen bank (jobbet skulle falla när det körs); Sätt upp tal skapar platsen först.
    const endpointId = talbankEndpoint(env, dealerId, project);
    if (!endpointId) return answer({ error: 'studio_talbank_refused', message: TALBANK_NO_PLACE }, 422);
    const request = validateStudioJobRequest({ kind: TALBANK_KIND, payload: talbankPayload(plan, endpointId) });
    // Upptaget också medan dealerns repliker byggs (de bakas på banken som finns när de startar).
    const job = await jobs.enqueueExclusive(request, { actor, dealerId, busyKinds: [...STUDIO_DEALER_TAL_KINDS] });
    return answer({ dealerId, state: 'byggs', job: { id: job.id, status: job.status, createdAt: job.createdAt, finishedAt: null } }, 201);
  }

  return Object.freeze({
    /** Jobbtjänstens vägar (ingen session): GET och POST /admin-app/api/jobs/<id>/talbank. */
    async worker(request, id) {
      const denied = workerToken(request);
      if (denied) return denied;
      const [job, refused] = await runningJob(id);
      if (refused) return refused;
      if (!STUDIO_JOB_KINDS[TALBANK_KIND] || !DEALER.test(job.payload?.dealerId ?? '')) return refusal('studio_job_not_found', 404);
      if (request.method === 'GET') return sources(job);
      if (request.method === 'POST') return bind(request, job);
      return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, POST' } });
    },
    /** Admin-sessionens vägar: GET och POST /admin-app/api/jobs/talbank/<dealer>. */
    async session({ parts, read, actor }) {
      const dealerId = parts[0];
      if (parts.length !== 1 || !DEALER.test(dealerId ?? '')) fail('studio_job_not_found', 404);
      return read ? status(dealerId) : queue(dealerId, actor);
    },
  });
}

/** Runtime-delen ur Admins native runtime: projektet, katalogen, medieposterna, sparningen och Blob-läsarna. */
export function talbankRuntime(native, { env = process.env, client = () => import('@vercel/blob') } = {}) {
  const { repository, gamePolicy, mutationTransaction, validateProjectBindings, videoRegistry } = native;
  return Object.freeze({
    loadProject: async () => (await gamePolicy.readSaved()).project,
    inventory: () => videoRegistry(),
    mediaRecords: async ids => (await repository.getMediaMany(ids)).map(row => ({ id: row.id, record: row })),
    async saveProject(next, { expectedRevision, actor }) {
      // Samma kontroller som projektets PUT (studio-document-api.mjs); revisionen nekar en samtidig ändring (409, nytt försök).
      await validateProjectBindings(next);
      const store = gamePolicy.projectStore({ actor });
      return mutationTransaction(async () => store.save(next, expectedRevision), { presentationMutation: { kind: 'project', value: next } });
    },
    readers: () => createTalbankBlobReaders({ token: env.BLOB_READ_WRITE_TOKEN?.trim() ?? '', client }),
  });
}
