// Dealerns tal i Admin, byggt som Jobb: GPU-platsen (jobbtypen talplats), talbanken (rörlig läppsynk, jobbtypen talbank) och de
// inspelade replikerna (talfackens talklipp, jobbtypen repliker, services/studio-worker/kinds/repliker.mjs) från en knapp.
//
//   POST /admin-app/api/jobs/tal/<dealer>      Admin-sessionen, JSON {"omfang": "allt" | "repliker"} och med allt valfritt
//                                              "klipp": "alla" (förvalet) | "vila" (talbanken av bara vilan, utan givklipp och
//                                              skon: en dealer som bara talar över vilan, talbank-sources.mjs).
//                                              allt: talbanken (samma plan som Bygg talbank) och sedan replikerna, som väntar
//                                              på talbanken (payload.efter, köns egen ordning). Har dealern ingen GPU-plats
//                                              (Sätt upp tal) köas platsen först i samma anrop och talbanken väntar på den;
//                                              samma förkrav som talplats-route.mjs uppsattPlan. repliker: bara replikerna, och
//                                              då ska dealern ha en GPU-plats och en talbank som är på.
//                                              202 {"jobs": [{"id", "kind": "talplats" | "talbank" | "repliker"}]}
//                                              409 eller 422 {"error": "studio_tal_<kod>", "text": "<en svensk mening>"}
//   GET  /admin-app/api/jobs/tal/<dealer>      Admin-sessionen: rörligt tal på eller av, {"rorligt": {lage, hinder, laddas}}
//   POST /admin-app/api/jobs/tal/<dealer>      Admin-sessionen, JSON {"rorligt": "pa" | "av" | "auto"}: Slå på, Stäng av eller
//                                              det automatiska steget (dealers/rorligt-tal.mjs, där regeln om Av står)
//                                              200 {"rorligt": {…}}; 409, 422 eller 503 {"error": "studio_tal_<kod>", "text"}
//   GET  /admin-app/api/jobs/<id>/repliker     bara jobbtjänsten (Bearer STUDIO_WORKER_ADMIN_TOKEN): underlaget för ett körande
//                                              replikjobb: dealerns röst ur talprofilen, språket, replikerna, talbankens post och
//                                              dealerns GPU-plats som den är nu (endpointId; utan plats nekas underlaget)
//   POST /admin-app/api/jobs/<id>/repliker     bara jobbtjänsten: listan med färdiga klipp (repliker-contract.mjs); Admin
//                                              registrerar, mäter, godkänner och kopplar dem (dealers/repliker-intake.mjs)
//
// Rösten är bara talprofilens (dealers[].speechProfile.voice): ingen röst tas emot, och saknas den nekas köningen och
// underlaget med en mening innan något betalt görs. Högst ett tal-jobb (talbank eller repliker) per dealer är köat eller körs.
import { randomUUID } from 'node:crypto';
import { STUDIO_DEALER_TAL_KINDS, STUDIO_ENVIRONMENT_EXCLUSIVE_KINDS, STUDIO_JOB_KINDS, isStudioJobId, studioTalplatsMotor,
  validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { movingDriftConfiguration } from '../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import { StudioStorageError } from '../../../packages/studio-registry/server/document-contract.mjs';
import { validateReplikerDelivery } from '../../../packages/studio-registry/server/repliker-contract.mjs';
import { movingSpeechDocumentBank } from '../../../packages/presentation/server/moving-speech-bank-record.mjs';
import { RECORDED_LINE_IDS, RECORDED_LINE_TEXTS } from '../../../packages/presentation/contracts/recorded-line-texts.mjs';
import { BUDGET_LINE_ID } from '../../../packages/presentation/contracts/budget-line.mjs';
import { dealerRecordedVoice, standardsWithOtherVoice } from '../../../packages/presentation/contracts/recorded-take-voice.mjs';
import { sameWorkerToken } from './snabb-import-route.mjs';
import { logStudioServerFailure } from './studio-error-log.mjs';
import { measureMediaTiming } from './studio-media-api.mjs';
import { TALBANK_NO_PLACE, talbankEndpoint, talbankRuntime } from './talbank-route.mjs';
import { TALPLATS_KIND, uppsattPlan } from './talplats-route.mjs';
import { TALBANK_KLIPP, talbankPayload, talbankPlan } from './dealers/talbank-sources.mjs';
import { createReplikerIntake } from './dealers/repliker-intake.mjs';
import { createRorligtTal } from './dealers/rorligt-tal.mjs';

export const REPLIKER_KIND = 'repliker', TALBANK_KIND = 'talbank';
export const TAL_SCOPES = Object.freeze(['allt', 'repliker']);
const DEALER = /^[a-z][a-z0-9-]{0,39}$/;
const headers = Object.freeze({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
const answer = (value, status = 200) => Response.json(value, { status, headers });
const refusal = (error, status, detail = null) => answer({ error, ...(detail ? { detail } : {}) }, status);

/** Varför talet inte kan byggas, som en mening knappen kan visa (inga tekniska ord). Rösten: RECORDED_VOICE_PROBLEMS. */
export const TAL_PROBLEMS = Object.freeze({
  omfang: 'Välj om allt eller bara replikerna ska byggas.',
  klipp: 'Välj alla klipp eller bara vilan, och bara när allt ska byggas.',
  talbank_saknas: 'Dealern har ingen talbank. Bygg allt i stället.',
  talbank_av: 'Dealerns talbank är avstängd. Slå på den eller bygg allt.',
  upptagen: 'Dealerns tal byggs redan. Vänta tills det är klart.',
  plats: 'Dealern har ingen GPU-plats. Tryck Sätt upp tal.',
  plats_upptagen: 'En annan dealers GPU-plats skapas eller tas bort just nu. Försök igen när det är klart.',
});
const deny = (status, code, text = TAL_PROBLEMS[code]) => answer({ error: `studio_tal_${code}`, text }, status);

/** Dealerns sparade talbank (dealers[].movingSpeech) när den validerar, annars null. */
function savedBank(dealer) {
  try { return dealer?.movingSpeech ? movingSpeechDocumentBank(dealer.id, dealer.movingSpeech) : null; } catch { return null; }
}

/**
 * jobs är jobbkön (studio-jobs-store.mjs). runtime (talRuntime) ger projektet, mediekatalogen, sparningen och Admins egna
 * registrering och mätning; proven ersätter dem.
 */
export function createTalRoutes({ jobs, runtime, env = process.env, newId = randomUUID } = {}) {
  let intake = null;
  const rorligt = createRorligtTal({ runtime, jobs, env, newId });
  // Rörligt tals vägran som en mening; ett annat fel går till Studios vanliga felsvar.
  async function moving(work) {
    try { return answer({ rorligt: await work() }); }
    catch (error) {
      if (typeof error?.text === 'string' && /^studio_tal_[a-z_]+$/.test(error.code ?? '')) return answer({ error: error.code, text: error.text }, error.statusCode);
      throw error;
    }
  }

  async function queue(dealerId, body, actor) {
    const keys = body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body) : [];
    if (!keys.includes('omfang') || keys.some(key => key !== 'omfang' && key !== 'klipp') || !TAL_SCOPES.includes(body.omfang)) return deny(422, 'omfang');
    // Talbankens klipp: alla som förval, eller bara vilan som ett uttryckligt val; bara när talbanken byggs (allt).
    const klipp = body.klipp ?? 'alla';
    if (keys.includes('klipp') && (body.omfang !== 'allt' || !TALBANK_KLIPP.includes(body.klipp))) return deny(422, 'klipp');
    // GPU-platsens tak: jobben läses före projektet, som i platsens egen kö (talplats-route.mjs queue).
    const activeDealers = body.omfang === 'allt' ? await jobs.activeDealers([TALPLATS_KIND]) : [];
    const project = await runtime.loadProject();
    const dealer = (project?.dealers ?? []).find(row => row.id === dealerId);
    // Rösten först: utan dealerns egen röst köas ingenting, inte heller talbanken.
    const voice = dealerRecordedVoice(dealer ?? null);
    if (!voice.ok) return deny(422, voice.problem, voice.text);
    // Dealerns GPU-plats: raden före miljövariabeln (talbankEndpoint med projektet). Jobben frågar Admin igen när de körs.
    const endpointId = talbankEndpoint(env, dealerId, project), entries = [];
    let efter = null, plats = null;
    if (body.omfang === 'allt') {
      if (endpointId) {
        const plan = talbankPlan({ project, inventory: await runtime.inventory(), dealerId, klipp });
        if (!plan.ok) return deny(422, 'underlag', plan.text);
        efter = newId();
        entries.push({ id: efter, request: validateStudioJobRequest({ kind: TALBANK_KIND, payload: talbankPayload(plan, endpointId) }) });
      } else {
        // Sätt upp tal: GPU-platsen först, sedan talbanken (efter platsen) och replikerna (efter talbanken), i en kö-transaktion.
        let configuration = null;
        try { configuration = movingDriftConfiguration(env); } catch { configuration = null; }
        const setup = uppsattPlan({ project, inventory: await runtime.inventory(), configuration, dealerId, activeDealers, klipp,
          motor: studioTalplatsMotor(env.CROUPIER_BACKEND_ORIGIN?.trim() ?? '') });
        if (!setup.ok) return deny(setup.status, setup.code, setup.text);
        plats = newId(); efter = newId();
        entries.push({ id: plats, request: validateStudioJobRequest({ kind: TALPLATS_KIND, payload: setup.plats.payload }) });
        entries.push({ id: efter, request: validateStudioJobRequest({ kind: TALBANK_KIND, payload: talbankPayload(setup.bank, null, plats) }) });
      }
    } else {
      if (!endpointId) return deny(422, 'plats');
      const bank = savedBank(dealer);
      if (!bank) return deny(422, 'talbank_saknas');
      if (!bank.enabled) return deny(422, 'talbank_av');
    }
    entries.push({ id: newId(), request: validateStudioJobRequest({ kind: REPLIKER_KIND, payload: { dealerId, sprak: voice.language, endpointId, efter } }) });
    let queued;
    try {
      queued = await jobs.enqueueDealerJobs(entries, { actor, dealerId, busyKinds: [...STUDIO_DEALER_TAL_KINDS],
        ...(plats ? { exclusiveKinds: [...STUDIO_ENVIRONMENT_EXCLUSIVE_KINDS] } : {}) });
    } catch (error) {
      if (error?.code === 'studio_job_busy') return deny(409, 'upptagen');
      if (error?.code === 'studio_job_busy_environment') return deny(409, 'plats_upptagen');
      throw error;
    }
    return answer({ jobs: queued.map(job => ({ id: job.id, kind: job.kind })) }, 202);
  }

  // Underlaget för workern, läst ur projektet nu: rösten och banken kan ha ändrats sedan jobbet köades.
  async function underlag(job) {
    const { dealerId, sprak, efter } = job.payload;
    const nekad = text => refusal('studio_repliker_nekad', 409, text);
    const project = await runtime.loadProject();
    const dealer = (project?.dealers ?? []).find(row => row.id === dealerId);
    const voice = dealerRecordedVoice(dealer ?? null);
    if (!voice.ok) return nekad(voice.text);
    if (voice.language !== sprak) return nekad('Dealerns språk ändrades efter att replikerna köades. Bygg replikerna igen.');
    const bank = savedBank(dealer);
    if (!bank) return nekad(TAL_PROBLEMS.talbank_saknas);
    // Köat efter en talbank: replikerna bakas bara på just den bankens kropp.
    if (efter && bank.jobId !== efter) return nekad('Talbanken som byggdes före replikerna är inte längre dealerns talbank. Bygg allt igen.');
    // Bakningen görs på dealerns egen GPU-plats som den är nu, aldrig på en annan dealers.
    const endpointId = talbankEndpoint(env, dealerId, project);
    if (!endpointId) return nekad(TALBANK_NO_PLACE);
    // De tio replikerna och repliken för slut budget (budget-line.mjs), och dessutom varje annat talfack vars standard redan är
    // en inspelad tagning på språket med en annan röst: annars kunde språkets standarder aldrig få en och samma röst
    // (mixedVoiceStandards), och de nya stod aldrig som standard.
    const base = [...RECORDED_LINE_IDS, BUDGET_LINE_ID];
    const videos = ((await runtime.inventory())?.videos ?? []).filter(row => row && !row.deletion && !row.classification?.archived);
    const extra = standardsWithOtherVoice({ dealerId, project, videos, language: sprak, rost: voice.voice }).map(row => row.replik)
      .filter(id => !base.includes(id) && typeof RECORDED_LINE_TEXTS[sprak]?.[id] === 'string');
    return answer({ dealerId, namn: dealer.label ?? dealerId, sprak, rost: voice.voice, repliker: [...base, ...extra], endpointId,
      bank: { record: bank.record, bankHash: bank.bankHash, sourceSetSha256: bank.sourceSetSha256 } });
  }

  async function deliver(request, job) {
    let delivery;
    try { delivery = validateReplikerDelivery(await request.json()); } catch { return refusal('studio_repliker_invalid', 422, 'Leveransen ska vara {rost, tagningar}.'); }
    // Före varje skrivning: jobbet körs fortfarande och ingen har bett om avbrytning.
    const stillAuthorized = async () => { const current = await jobs.get(job.id); return current?.status === 'running' && !current.cancelRequestedAt; };
    try {
      intake ??= createReplikerIntake({ runtime });
      return answer(await intake.run({ job, delivery, request, signal: request.signal, stillAuthorized }));
    } catch (error) {
      const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(error.code) ? error.code : 'studio_repliker_failed';
      const retry = [409, 423].includes(error?.statusCode) || /(?:_busy|_timeout|_unavailable)$/.test(code);
      const status = retry ? 503 : [400, 403, 404, 408, 422].includes(error?.statusCode) ? error.statusCode : 503;
      if (status === 503 && !retry) { try { logStudioServerFailure(error, { method: 'POST', route: '/admin-app/api/jobs/repliker' }); } catch { /* svaret går ändå */ } }
      return answer({ error: retry ? 'studio_repliker_retry' : code }, status);
    }
  }

  return Object.freeze({
    /** Jobbtjänstens vägar (ingen session): GET och POST /admin-app/api/jobs/<id>/repliker. */
    async worker(request, id) {
      const expected = env.STUDIO_WORKER_ADMIN_TOKEN?.trim() ?? '';
      if (expected.length < 32) return refusal('studio_repliker_unconfigured', 503, 'STUDIO_WORKER_ADMIN_TOKEN saknas i Admin.');
      const header = request.headers.get('authorization') ?? '';
      if (!sameWorkerToken(header.startsWith('Bearer ') ? header.slice(7).trim() : '', expected)) return refusal('studio_request_rejected', 401);
      if (!isStudioJobId(id)) return refusal('studio_job_not_found', 404);
      if (!await jobs.ready()) return refusal('studio_migration_required', 503);
      const job = await jobs.get(id);
      if (!job || job.kind !== REPLIKER_KIND || !STUDIO_JOB_KINDS[REPLIKER_KIND] || !DEALER.test(job.payload?.dealerId ?? '')) return refusal('studio_job_not_found', 404);
      if (job.status !== 'running' || job.cancelRequestedAt) return refusal('studio_repliker_not_running', 409, 'Replikjobbet körs inte (avslutat eller avbrutet).');
      if (request.method === 'GET') return underlag(job);
      if (request.method === 'POST') return deliver(request, job);
      return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, POST' } });
    },
    /** Admin-sessionens väg: GET /admin-app/api/jobs/tal/<dealer> (rörligt tal), POST med {omfang} eller {rorligt}. */
    async session({ parts, body, actor, read = false }) {
      const dealerId = parts[0];
      if (parts.length !== 1 || !DEALER.test(dealerId ?? '')) throw new StudioStorageError('studio_job_not_found', 404);
      if (read) return moving(() => rorligt.status(dealerId));
      if (body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).join() === 'rorligt') return moving(() => rorligt.set(dealerId, body.rorligt, actor));
      return queue(dealerId, body, actor);
    },
    /** Efter att talbanken sparats (talbank-route.mjs): rörligt tal slås på när regeln tillåter, aldrig utan GPU-plats. */
    afterBank: (dealerId, context) => rorligt.afterBank(dealerId, context),
    /** Stäng av (driftläget Av) för Ta bort GPU-plats (talplats-route.mjs); kastar när läget inte går att läsa. */
    stangAv: (dealerId, actor) => rorligt.set(dealerId, 'av', actor),
  });
}

/** Runtime-delen ur Admins native runtime: talbankens (projektet, katalogen, sparningen) och Admins registrering och mätning. */
export function talRuntime(native, options = {}) {
  const base = talbankRuntime(native, options), { repository, uploads, mutationTransaction, inspectMediaTiming } = native;
  return Object.freeze({
    loadProject: base.loadProject, inventory: base.inventory, saveProject: base.saveProject,
    // Taldriften per dealer för rörligt tal (studio-native-runtime.mjs, movingDriftControl); null utan driftkonfiguration.
    movingDrift: native.movingDrift ?? null,
    getMedia: id => repository.getMedia(id),
    // Uppladdningens egen kontrollerade registrering (bytes ur privat Blob, sedan posten under mutationslåset).
    registerStored: (record, context) => {
      if (typeof uploads?.registerStored !== 'function') throw new StudioStorageError('studio_media_upload_not_ready', 503);
      return uploads.registerStored(record, { ...context, mutationTransaction });
    },
    // Admins Mät speltid, där servern godkänner en bakad tagning i samma transaktion.
    measure: input => measureMediaTiming({ repository, inspectMediaTiming, mutationTransaction, ...input }),
  });
}
