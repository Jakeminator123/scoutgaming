// Dealerns GPU-plats i Admin: mottagningen av en skapad endpoint, som sparas i dealerns rad (dealers[].movingEndpoint).
//
//   POST /admin-app/api/jobs/<id>/talplats   bara jobbtjänsten (Bearer STUDIO_WORKER_ADMIN_TOKEN) för ett körande jobb av
//                                            typen talplats: {endpointId, templateId}. Admin kontrollerar platsen mot
//                                            projektet och miljövariabeln och sparar den i en sparning; samma endpoint
//                                            två gånger (ett tappat svar) sparar inget nytt
//
// Detta är fältets enda skrivväg (serverägt som talbanken, moving-speech-registration.mjs). Jobbtypen talplats, som skapar
// endpointen hos RunPod, och knappen som köar den finns inte ännu: tills typen står i jobbkontraktet kan inget sådant jobb
// köas, så rutten svarar 404 för varje jobb som finns. Rutten skapar aldrig en oenighet: den byter inte en dealers endpoint
// (varken radens eller miljövariabelns), tar inte en endpoint som en annan dealer har och går inte över taket.
import { isStudioJobId } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { MOVING_ENDPOINT_ID, movingEndpointRegistration, withDealerMovingEndpoint } from '../../../packages/studio-registry/server/moving-speech-registration.mjs';
import { MOVING_DRIFT_MAX_PROFILES, movingDriftConfiguration } from '../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import { movingSpeechDocumentEndpoints, movingSpeechProfiles } from '../../../packages/presentation/server/moving-speech-endpoints.mjs';
import { sameWorkerToken } from './snabb-import-route.mjs';
import { logStudioServerFailure } from './studio-error-log.mjs';

export const TALPLATS_KIND = 'talplats';
const DEALER = /^[a-z][a-z0-9-]{0,39}$/;
const headers = Object.freeze({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
const answer = (value, status = 200) => Response.json(value, { status, headers });
const refusal = (error, status, detail = null) => answer({ error, ...(detail ? { detail } : {}) }, status);

/**
 * Prövar en plats mot det sparade projektet och miljövariabelns profiler. Ren funktion.
 * Ger { ok: true, saved } (saved: radens värde när samma endpoint redan står där, annars null) eller { ok: false, error, status, detail }.
 */
export function talplatsCheck({ project, configuration, dealerId, endpointId, templateId }) {
  const no = (error, status, detail) => ({ ok: false, error, status, detail });
  if (typeof endpointId !== 'string' || !MOVING_ENDPOINT_ID.test(endpointId)
    || !(templateId === null || typeof templateId === 'string' && MOVING_ENDPOINT_ID.test(templateId))) return no('studio_talplats_invalid', 422, 'endpointId och templateId ska vara id:n hos RunPod (templateId får vara null).');
  // Utan driftstyrning i den här miljön läser varken motorn eller Admin raden: då sparas ingen plats.
  if (!configuration) return no('studio_talplats_unconfigured', 503, 'Driftstyrningen för rörligt tal är inte påslagen i Admin (CROUPIER_STUDIO_MOVING_DRIFT_API och profilerna).');
  const dealer = (project?.dealers ?? []).find(row => row?.id === dealerId);
  if (!dealer) return no('studio_dealer_not_found', 404, 'Dealern finns inte längre i Admin.');
  const current = dealer.movingEndpoint ?? null;
  if (current) {
    // Radens endpoint byts inte här: ett byte måste först stänga den gamla, och det är ett eget steg.
    return current.endpointId === endpointId ? { ok: true, saved: current }
      : no('studio_talplats_exists', 409, 'Dealern har redan en annan GPU-plats i sin rad.');
  }
  const envProfile = configuration.profiles.find(profile => profile.dealerId === dealerId) ?? null;
  if (envProfile && envProfile.endpointId !== endpointId) return no('studio_talplats_env_differs', 409, 'Dealern har en annan endpoint i miljövariabeln CROUPIER_STUDIO_MOVING_DRIFT_PROFILES. Lämna samma endpoint, eller ta bort dealerns rad i variabeln först.');
  // En endpoint hör till en dealer: aktiva dealers rader, papperskorgens rader och de andra dealernas profiler i variabeln.
  const taken = [...(project.dealers ?? []), ...(project.dealerTrash ?? []).map(entry => entry?.dealer)]
    .some(row => row && row.id !== dealerId && row.movingEndpoint?.endpointId === endpointId)
    || configuration.profiles.some(profile => profile.dealerId !== dealerId && profile.endpointId === endpointId);
  if (taken) return no('studio_talplats_endpoint_taken', 409, 'Endpointen tillhör redan en annan dealer.');
  // Taket gäller summan: radernas platser och variabelns profiler för dealers utan rad. En dealer som redan har en profil
  // i variabeln tar ingen ny plats när samma endpoint flyttas in i raden.
  const { configuration: effective } = movingSpeechProfiles({ configuration, project });
  const rows = movingSpeechDocumentEndpoints(project);
  const used = new Set([...effective.profiles.map(profile => profile.dealerId), ...rows.endpoints.keys(), ...rows.invalid]);
  if (!used.has(dealerId) && used.size >= MOVING_DRIFT_MAX_PROFILES) return no('studio_talplats_limit', 409, `Högst ${MOVING_DRIFT_MAX_PROFILES} dealers kan ha rörligt tal i den här miljön.`);
  return { ok: true, saved: null };
}

/**
 * jobs är jobbkön (studio-jobs-store.mjs). runtime är talbankens (talbankRuntime i talbank-route.mjs):
 *   loadProject() → projektet, saveProject(next, {expectedRevision, actor}) sparar med Admins egna kontroller
 *   (också spelmotorns kapabilitet: fältet sparas först när motorn läser det, v59).
 */
export function createTalplatsRoutes({ jobs, runtime, env = process.env, now = Date.now } = {}) {
  const workerToken = request => {
    const expected = env.STUDIO_WORKER_ADMIN_TOKEN?.trim() ?? '';
    if (expected.length < 32) return refusal('studio_talplats_unconfigured', 503, 'STUDIO_WORKER_ADMIN_TOKEN saknas i Admin.');
    const header = request.headers.get('authorization') ?? '';
    return sameWorkerToken(header.startsWith('Bearer ') ? header.slice(7).trim() : '', expected) ? null : refusal('studio_request_rejected', 401);
  };
  const running = job => job?.kind === TALPLATS_KIND && job.status === 'running' && !job.cancelRequestedAt;

  async function bind(request, job) {
    let body;
    try { body = await request.json(); } catch { return refusal('studio_invalid_request', 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).sort().join(',') !== 'endpointId,templateId') return refusal('studio_invalid_request', 400);
    const dealerId = job.payload.dealerId;
    try {
      let configuration = null;
      try { configuration = movingDriftConfiguration(env); } catch { configuration = null; }
      const project = await runtime.loadProject();
      const checked = talplatsCheck({ project, configuration, dealerId, endpointId: body.endpointId, templateId: body.templateId });
      if (!checked.ok) return refusal(checked.error, checked.status, checked.detail);
      // Samma endpoint igen (workern fick inget svar förra gången, eller platsen stod redan i raden): inget skrivs.
      if (checked.saved) return answer({ dealerId, done: true, endpointId: checked.saved.endpointId, createdAtMs: checked.saved.createdAtMs });
      // Före skrivningen: jobbet körs fortfarande och ingen har bett om avbrytning.
      if (!running(await jobs.get(job.id))) return refusal('studio_talplats_not_running', 409, 'Jobbet avbröts.');
      const value = movingEndpointRegistration({ endpointId: body.endpointId, templateId: body.templateId, jobId: job.id, createdAtMs: now() });
      await runtime.saveProject(withDealerMovingEndpoint(project, dealerId, value), { expectedRevision: project.revision, actor: job.createdBy });
      return answer({ dealerId, done: true, endpointId: value.endpointId, createdAtMs: value.createdAtMs });
    } catch (error) {
      // Samma indelning som talbankens mottagning: en samtidig sparning eller ett lås går över av sig självt (503
      // studio_talplats_retry, workern försöker igen); annat visas med sin kod. En spelmotor som inte läser fältet ännu
      // (studio_presentation_runtime_update_required, före v59) är ett väntat svar tills motorn är deployad, inget serverfel.
      const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(error.code) ? error.code : 'studio_talplats_failed';
      const retry = error?.statusCode === 409 || error?.statusCode === 423 || /(?:_busy|_timeout|_unavailable)$/.test(code);
      const status = retry ? 503 : [400, 404, 422].includes(error?.statusCode) ? error.statusCode : 503;
      if (status === 503 && !retry && code !== 'studio_presentation_runtime_update_required') {
        try { logStudioServerFailure(error, { method: 'POST', route: '/admin-app/api/jobs/talplats' }); } catch { /* svaret går ändå */ }
      }
      return answer({ error: retry ? 'studio_talplats_retry' : code }, status);
    }
  }

  return Object.freeze({
    /** Jobbtjänstens väg (ingen session): POST /admin-app/api/jobs/<id>/talplats. */
    async worker(request, id) {
      const denied = workerToken(request);
      if (denied) return denied;
      if (!isStudioJobId(id)) return refusal('studio_job_not_found', 404);
      if (!await jobs.ready()) return refusal('studio_migration_required', 503);
      const job = await jobs.get(id);
      if (!job || job.kind !== TALPLATS_KIND || !DEALER.test(job.payload?.dealerId ?? '')) return refusal('studio_job_not_found', 404);
      if (!running(job)) return refusal('studio_talplats_not_running', 409, 'Jobbet körs inte (avslutat eller avbrutet).');
      if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } });
      return bind(request, job);
    },
  });
}
