// Dealerns GPU-plats i Admin: kön för jobbet som skapar eller tar över platsen, och mottagningen av den, som sparas i dealerns
// rad (dealers[].movingEndpoint).
//
//   GET  /admin-app/api/jobs/talplats/<dealer>  Admin-sessionen: läget (saknas, variabel, skapas, klar, misslyckades, tas-bort),
//                                               platsen och senaste jobbet, för kortet Tal; för en dealer utan plats också
//                                               hinder (varför Sätt upp tal inte går, uppsattPlan, eller ""), och för en dealer
//                                               med plats i raden borttagning {radera} (vad Ta bort GPU-plats gör hos RunPod)
//   POST /admin-app/api/jobs/talplats/<dealer>  Admin-sessionen (samma behörighet som Bygg tal), ingen kropp: köar jobbet
//                                               talplats (services/studio-worker/kinds/talplats.mjs). Servern väljer sättet:
//                                               har dealern en endpoint i miljövariabeln tas den över utan att något skapas
//                                               (Maud och Vera), annars skapas en ny som kopia av referensen (Mauds plats).
//                                               202 {dealerId, state: "skapas", mode: "skapa" | "overta", job}
//                                               404, 409, 422 eller 503 {error: "studio_talplats_<kod>", text: "<en svensk mening>"}
//                                               Sätt upp tal (platsen, talbanken och replikerna i ett klick) köas av tal-route.mjs.
//   POST /admin-app/api/jobs/talplats/<dealer>/bort  Admin-sessionen: Ta bort GPU-plats. Fältet tas bort ur dealerns rad (med
//                                               miljövariabelns profil kvar ställs driftläget först på Av), och bara när
//                                               talplatsRemoval tillåter det köas en borttagning hos RunPod (samma jobbtyp,
//                                               payload.bort). 200 {dealerId, state, radera, job}
//   POST /admin-app/api/jobs/<id>/talplats      bara jobbtjänsten (Bearer STUDIO_WORKER_ADMIN_TOKEN) för ett körande jobb av
//                                               typen talplats: {endpointId, templateId}. Admin kontrollerar platsen mot
//                                               projektet och miljövariabeln och sparar den i en sparning; samma endpoint
//                                               två gånger (ett tappat svar) sparar inget nytt
//   GET  /admin-app/api/jobs/<id>/talplats      bara jobbtjänsten, för en körande borttagning: Admin bekräftar att platsen inte
//                                               står i någon rad eller profil och att jobbet i payload.bort skapade just den
//                                               endpointen (talplatsRemoval). 200 {dealerId, endpointId, radera: true, namn}
//
// Kön nekar en dealer som redan har en plats i raden, håller ägarens tak (TALPLATS_MAX_DEALERS) och köar högst ett talplats-
// jobb åt gången i hela miljön och inget medan dealerns tal byggs (STUDIO_DEALER_TAL_KINDS). Mottagningen är fältets enda
// skrivväg (serverägt som talbanken, moving-speech-registration.mjs) och skapar aldrig en oenighet: den byter inte en dealers
// endpoint (varken radens eller miljövariabelns), tar inte en endpoint som en annan dealer har och går inte över motorns tak.
import { randomUUID } from 'node:crypto';
import { STUDIO_DEALER_TAL_KINDS, STUDIO_ENVIRONMENT_EXCLUSIVE_KINDS, STUDIO_TALPLATS_SKYDDADE, isStudioJobId, studioTalplatsCreatedStep, studioTalplatsMotor,
  validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { StudioStorageError } from '../../../packages/studio-registry/server/document-contract.mjs';
import { MOVING_ENDPOINT_ID, movingEndpointRegistration, withDealerMovingEndpoint, withoutDealerMovingEndpoint } from '../../../packages/studio-registry/server/moving-speech-registration.mjs';
import { MOVING_DRIFT_MAX_PROFILES, movingDriftConfiguration } from '../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import { movingEndpointProfile, movingSpeechDocumentEndpoints, movingSpeechEndpointId, movingSpeechProfiles } from '../../../packages/presentation/server/moving-speech-endpoints.mjs';
import { dealerRecordedVoice } from '../../../packages/presentation/contracts/recorded-take-voice.mjs';
import { sameWorkerToken } from './snabb-import-route.mjs';
import { logStudioServerFailure } from './studio-error-log.mjs';
import { talbankPlan } from './dealers/talbank-sources.mjs';

export const TALPLATS_KIND = 'talplats';
/** Endpointens namn hos RunPod för dealerns egen plats (samma som workerns talplatsName). */
export const talplatsName = dealerId => `scoutgaming-moving-${dealerId}`;
const ANTAL = Object.freeze(['Inga', 'En', 'Två', 'Tre', 'Fyra', 'Fem', 'Sex', 'Sju', 'Åtta']);
/** Ägarens tak (Jakob 11 november 2026): högst så många dealers med GPU-plats i miljön, räknat som rader, profiler i miljövariabeln
 * och dealers med ett köat eller körande talplats-jobb. Maud och Vera räknas in. Bara kön prövar det; mottagningen håller motorns
 * eget tak (MOVING_DRIFT_MAX_PROFILES), så ett höjt tak här är en ändring på den här raden. */
export const TALPLATS_MAX_DEALERS = 4;
/** Referensen: dealern vars GPU-plats (raden, annars miljövariabeln) en ny plats kopierar inställningarna från. */
export const TALPLATS_REFERENCE_DEALER = 'maud';
/** Varför platsen inte kan köas, som en mening kortet Tal kan visa. */
export const TALPLATS_PROBLEMS = Object.freeze({
  exists: 'Dealern har redan en GPU-plats.',
  limit: `${ANTAL[TALPLATS_MAX_DEALERS] ?? TALPLATS_MAX_DEALERS} dealers har redan GPU-plats. Ta bort en annan dealers plats först.`,
  unconfigured: 'Rörligt tal är inte påslaget i den här miljön.',
  motor_missing: 'Spelmotorns adress saknas i Admins inställningar.',
  reference_missing: 'Förlagan för en ny GPU-plats (Mauds plats) saknas.',
  busy: 'Dealerns tal eller GPU-plats byggs redan. Vänta tills det är klart.',
  // Också när en annan dealers plats tas bort: borttagningen är samma jobbtyp och räknas av miljöns lås.
  busy_environment: 'En annan dealers GPU-plats skapas eller tas bort just nu. Försök igen när det är klart.',
  ingen_rad: 'Dealern har ingen GPU-plats att ta bort.',
  tas_bort: 'GPU-platsen tas bort. Vänta tills det är klart.',
  av: 'Talet gick inte att stänga av. Försök igen.',
});
const STATUS = Object.freeze({ exists: 409, limit: 409, unconfigured: 503, motor_missing: 503, reference_missing: 422, busy: 409, busy_environment: 409,
  ingen_rad: 409, tas_bort: 409, av: 503 });
const DEALER = /^[a-z][a-z0-9-]{0,39}$/;
const headers = Object.freeze({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
const answer = (value, status = 200) => Response.json(value, { status, headers });
const refusal = (error, status, detail = null) => answer({ error, ...(detail ? { detail } : {}) }, status);
const deny = code => answer({ error: `studio_talplats_${code}`, text: TALPLATS_PROBLEMS[code] }, STATUS[code]);
const drift = env => { try { return movingDriftConfiguration(env); } catch { return null; } };

/**
 * Vad kön gör för dealern. Ren funktion.
 *   project        det sparade projektet; configuration movingDriftConfiguration(env) eller null
 *   activeDealers  dealerna med ett köat eller körande talplats-jobb (räknas mot taket)
 *   motor          spelmotorns ursprung (studioTalplatsMotor(CROUPIER_BACKEND_ORIGIN)) eller null
 * Ger { ok: true, mode: 'overta' | 'skapa', payload, notice? } eller { ok: false, code } (en nyckel i TALPLATS_PROBLEMS, eller
 * dealer_not_found). notice: en mening när övertagandet byter driftprofilens namn (talplatsProfileNotice).
 */
export function talplatsPlan({ project, configuration, dealerId, activeDealers = [], motor }) {
  const no = code => ({ ok: false, code });
  const dealer = (project?.dealers ?? []).find(row => row?.id === dealerId);
  if (!dealer) return no('dealer_not_found');
  // Utan driftstyrning läser varken motorn eller Admin raden, och mottagningen skulle neka platsen.
  if (!configuration) return no('unconfigured');
  if (!motor) return no('motor_missing');
  // Raden byts inte här: en dealer med en plats (också en som inte går att använda) behåller den tills den tas bort.
  if (dealer.movingEndpoint !== undefined && dealer.movingEndpoint !== null) return no('exists');
  const own = configuration.profiles.find(profile => profile.dealerId === dealerId);
  // Maud och Vera: endpointen i miljövariabeln tas över utan att något skapas (dealern räknas redan mot taket).
  if (own) {
    const notice = talplatsProfileNotice(own, dealerId);
    return { ok: true, mode: 'overta', payload: { dealerId, endpointId: own.endpointId, referens: null, motor }, ...(notice ? { notice } : {}) };
  }
  // Varje dealer som har eller får en plats: profilerna i variabeln, raderna (också en som inte går att använda) och jobben.
  const rows = movingSpeechDocumentEndpoints(project);
  const used = new Set([...configuration.profiles.map(profile => profile.dealerId), ...rows.endpoints.keys(), ...rows.invalid, ...activeDealers]);
  if (!used.has(dealerId) && used.size >= TALPLATS_MAX_DEALERS) return no('limit');
  const referens = movingSpeechEndpointId({ configuration, project, dealerId: TALPLATS_REFERENCE_DEALER });
  if (!referens) return no('reference_missing');
  return { ok: true, mode: 'skapa', payload: { dealerId, endpointId: null, referens, motor } };
}

/**
 * En mening när dealerns driftprofil i miljövariabeln inte heter som profilen ur raden (movingEndpointProfile: dealerns id),
 * annars null. Driftläget (Sparläge, Av) hör till profilen och följer inte med när platsen flyttas in i raden: Vera
 * ("vera" i variabeln, "vera-v1" i raden) står på Av tills det sätts igen.
 */
export function talplatsProfileNotice(envProfile, dealerId) {
  const rowProfile = movingEndpointProfile(dealerId, envProfile.endpointId).id;
  return envProfile.id === rowProfile ? null : `Driftprofilen heter ${envProfile.id} i miljövariabeln men ${rowProfile} i dealerns rad, och driftläget följer inte med: `
    + 'rörligt tal står på Av tills Sparläge sätts igen (Slå på på kortet Tal) direkt efter att platsen sparats.';
}

/** Kortets läge ur raden, miljövariabeln och dealerns senaste talplats-jobb (en borttagning har payload.bort). */
export function talplatsState({ row = null, envProfile = null, jobs = [] } = {}) {
  const latest = jobs[0] ?? null, bort = latest?.payload?.bort !== undefined;
  if (latest && ['queued', 'running'].includes(latest.status)) return bort ? 'tas-bort' : 'skapas';
  if (row) return 'klar';
  if (latest && !bort && ['failed', 'cancelled'].includes(latest.status)) return 'misslyckades';
  if (envProfile) return 'variabel';
  return 'saknas';
}

/**
 * Sätt upp tal för en dealer utan GPU-plats: det som hindrar, prövat i samma ordning som kön gör (tal-route.mjs, omfang allt).
 *   1. Rösten: talprofilens röst, från ElevenLabs, på svenska eller engelska (dealerRecordedVoice; replikerna kräver den).
 *   2. Klippen till talbanken: dealerns publicerade vila och minst ett givklipp (talbankPlan).
 *   3. GPU-platsen: driftstyrningen, motorns adress, ägarens tak (TALPLATS_MAX_DEALERS) och förlagan (talplatsPlan).
 * Ren funktion. Ger { ok: true, voice, bank, plats } eller { ok: false, status, code, text } (text är en mening för kortet).
 */
export function uppsattPlan({ project, inventory, configuration, dealerId, activeDealers = [], motor, klipp = 'alla' }) {
  const dealer = (project?.dealers ?? []).find(row => row?.id === dealerId) ?? null;
  const voice = dealerRecordedVoice(dealer);
  if (!voice.ok) return { ok: false, status: 422, code: voice.problem, text: voice.text };
  // klipp 'vila' (POST tal med {"klipp": "vila"}, tal-route.mjs): banken av bara vilan, utan krav på givklipp.
  const bank = talbankPlan({ project, inventory, dealerId, klipp });
  if (!bank.ok) return { ok: false, status: 422, code: 'underlag', text: bank.text };
  const plats = talplatsPlan({ project, configuration, dealerId, activeDealers, motor });
  if (!plats.ok) return { ok: false, status: STATUS[plats.code] ?? 404, code: `plats_${plats.code}`, text: TALPLATS_PROBLEMS[plats.code] ?? 'Dealern finns inte i Admin.' };
  return { ok: true, voice, bank, plats };
}

/**
 * Får dealerns endpoint raderas hos RunPod när hennes GPU-plats tas bort? Bara när allt detta håller; annars tas bara fältet
 * bort ur raden och endpointen lämnas orörd hos RunPod:
 *   - endpointen är inte skyddad (STUDIO_TALPLATS_SKYDDADE: Maud, Vera och två endpoints som gjordes för hand),
 *   - ingen profil i miljövariabeln och ingen annan dealers rad (aktiv eller i papperskorgen) har den,
 *   - creator är jobbet som radens jobId pekar på: ett lyckat talplats-jobb för samma dealer, köat för att skapa (referens,
 *     ingen endpointId), vars progress visar att det självt skapade just den endpointen (stegen skapa och
 *     skapad.<endpointId>, klara). Ett jobb som tog över en endpoint, ur variabeln eller med samma namn, har inga sådana steg.
 * Namnet hos RunPod, exakt scoutgaming-moving-<dealer>, prövar workern innan den raderar. Ren funktion.
 * Ger { radera: true } eller { radera: false, skal } (skal: varför endpointen lämnas, för journalen och kortet).
 */
export function talplatsRemoval({ project, configuration, dealerId, endpointId, jobId, creator }) {
  const keep = skal => ({ radera: false, skal });
  if (typeof endpointId !== 'string' || !MOVING_ENDPOINT_ID.test(endpointId)) return keep('platsen går inte att läsa');
  if (STUDIO_TALPLATS_SKYDDADE.includes(endpointId)) return keep('endpointen är skyddad');
  if ((configuration?.profiles ?? []).some(profile => profile?.endpointId === endpointId)) return keep('endpointen står i miljövariabeln');
  if ([...(project?.dealers ?? []), ...(project?.dealerTrash ?? []).map(entry => entry?.dealer)]
    .some(row => row && row.id !== dealerId && row.movingEndpoint?.endpointId === endpointId)) return keep('en annan dealer har endpointen');
  const steps = Array.isArray(creator?.progress?.steps) ? creator.progress.steps : [];
  const done = id => steps.some(step => step?.id === id && step.status === 'done');
  const payload = creator?.payload ?? {};
  const made = isStudioJobId(jobId ?? '') && creator?.id === jobId && creator.kind === TALPLATS_KIND && creator.status === 'succeeded'
    && payload.dealerId === dealerId && payload.bort === undefined && payload.endpointId === null && typeof payload.referens === 'string'
    && payload.referens !== endpointId && done('skapa') && done(studioTalplatsCreatedStep(endpointId));
  return made ? { radera: true } : keep('platsen skapades inte av ett jobb som självt skapade endpointen');
}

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
 *   loadProject() → projektet, inventory() → mediekatalogen, saveProject(next, {expectedRevision, actor}) sparar med Admins
 *   egna kontroller (också spelmotorns kapabilitet: fältet sparas först när motorn läser det, v59).
 * stangAv(dealerId, actor): Stäng av för dealerns rörliga tal (tal-route.mjs); Ta bort GPU-plats använder den när dealern
 * faller tillbaka på en profil i miljövariabeln.
 */
export function createTalplatsRoutes({ jobs, runtime, env = process.env, now = Date.now, newId = randomUUID, stangAv = null } = {}) {
  const motorOf = () => studioTalplatsMotor(env.CROUPIER_BACKEND_ORIGIN?.trim() ?? '');
  const creatorOf = async jobId => (isStudioJobId(jobId ?? '') ? jobs.get(jobId).catch(() => null) : null);

  async function status(dealerId) {
    // Jobben före projektet, som i kön (taket, queue nedan).
    const activeDealers = await jobs.activeDealers([TALPLATS_KIND]);
    const project = await runtime.loadProject();
    const dealer = (project?.dealers ?? []).find(row => row?.id === dealerId);
    if (!dealer) throw new StudioStorageError('studio_dealer_not_found', 404);
    const configuration = drift(env);
    const row = movingSpeechDocumentEndpoints(project).endpoints.get(dealerId) ?? null;
    const envProfile = configuration?.profiles.find(profile => profile.dealerId === dealerId) ?? null;
    const recent = await jobs.listForDealer(TALPLATS_KIND, dealerId, 5);
    const latest = recent[0] ?? null, state = talplatsState({ row, envProfile, jobs: recent });
    // Före ett övertagande: säger om driftläget följer med (Vera), så att det syns innan jobbet köas.
    const notice = !row && envProfile ? talplatsProfileNotice(envProfile, dealerId) : null;
    // Sätt upp tal: det som hindrar, prövat som kön prövar det (bara för en dealer utan plats och utan pågående jobb).
    let hinder = '';
    if (['saknas', 'misslyckades'].includes(state) && !envProfile) {
      const plan = uppsattPlan({ project, inventory: await runtime.inventory(), configuration, dealerId, activeDealers, motor: motorOf() });
      hinder = plan.ok ? '' : plan.text;
    } else if (state === 'tas-bort') hinder = TALPLATS_PROBLEMS.tas_bort;
    // Ta bort GPU-plats finns för en plats i dealerns rad (också en som inte går att använda): radera säger vad som händer hos
    // RunPod, reserv att dealern faller tillbaka på sin profil i miljövariabeln (och att talet då ställs på Av).
    const value = dealer.movingEndpoint ?? null;
    const borttagning = value === null ? null
      : { radera: talplatsRemoval({ project, configuration, dealerId, endpointId: value?.endpointId, jobId: value?.jobId, creator: await creatorOf(value?.jobId) }).radera,
        reserv: envProfile !== null };
    return answer({ dealerId, state, hinder, borttagning, ...(notice ? { notice } : {}),
      plats: row ? { endpointId: row.endpointId, source: 'rad', createdAtMs: row.createdAtMs } : envProfile ? { endpointId: envProfile.endpointId, source: 'variabel' } : null,
      job: latest ? { id: latest.id, status: latest.status, createdAt: latest.createdAt, finishedAt: latest.finishedAt, lastError: latest.lastError, bort: latest.payload?.bort !== undefined } : null });
  }

  // Ta bort GPU-plats: fältet ur dealerns rad, och endpointen hos RunPod bara när talplatsRemoval tillåter det.
  async function remove(dealerId, actor) {
    const project = await runtime.loadProject();
    const dealer = (project?.dealers ?? []).find(row => row?.id === dealerId);
    if (!dealer) throw new StudioStorageError('studio_dealer_not_found', 404);
    const value = dealer.movingEndpoint ?? null;
    if (value === null) return deny('ingen_rad');
    // Inget taljobb för dealern pågår: en talbank eller repliker kan bygga på platsen just nu.
    if ((await jobs.activeDealers([...STUDIO_DEALER_TAL_KINDS])).includes(dealerId)) return deny('busy');
    const configuration = drift(env);
    const decision = talplatsRemoval({ project, configuration, dealerId, endpointId: value?.endpointId, jobId: value?.jobId, creator: await creatorOf(value?.jobId) });
    // Talet av: med en profil i miljövariabeln faller dealern tillbaka på den, så driftläget ställs på Av (som Stäng av). Utan
    // profil har hon ingen plats kvar och kan inte tala; driftläget lämnas, så att Sätt upp tal senare räcker för att hon talar
    // igen. Det gäller när endpointen raderas: lämnas den kvar stannar nästa skapande vid dealerns namn tills den raderats för hand.
    const envProfile = configuration?.profiles.find(profile => profile.dealerId === dealerId) ?? null;
    if (envProfile) {
      if (typeof stangAv !== 'function') return deny('unconfigured');
      try { await stangAv(dealerId, actor); } catch { return deny('av'); }
    }
    await runtime.saveProject(withoutDealerMovingEndpoint(project, dealerId), { expectedRevision: project.revision, actor });
    const fallback = envProfile ? 'variabel' : 'saknas';
    if (!decision.radera) return answer({ dealerId, state: fallback, radera: false, job: null });
    // Raden är borta; workern frågar Admin igen innan den raderar något (worker GET nedan).
    let job;
    try {
      const request = validateStudioJobRequest({ kind: TALPLATS_KIND, payload: { dealerId, endpointId: value.endpointId, bort: value.jobId } });
      [job] = await jobs.enqueueDealerJobs([{ id: newId(), request }], { actor, dealerId, busyKinds: [...STUDIO_DEALER_TAL_KINDS] });
    } catch (error) {
      // Platsen är borttagen ur raden men endpointen ligger kvar hos RunPod (0 workers i vila kostar inget). En ny Sätt upp tal tar
      // inte över den: skapandet stannar vid dealerns namn (talplats_namn_finns) tills endpointen raderats för hand.
      if (!String(error?.code ?? '').startsWith('studio_job_busy')) { try { logStudioServerFailure(error, { method: 'POST', route: '/admin-app/api/jobs/talplats/bort' }); } catch { /* svaret går ändå */ } }
      return answer({ dealerId, state: fallback, radera: false, kvar: true, job: null });
    }
    return answer({ dealerId, state: 'tas-bort', radera: true, job: { id: job.id, status: job.status, createdAt: job.createdAt, finishedAt: null } });
  }

  // Workerns fråga före raderingen: platsen står inte längre i någon rad eller profil och jobbet i payload.bort skapade den.
  async function removalCheck(job) {
    const { dealerId, endpointId, bort } = job.payload;
    const project = await runtime.loadProject();
    // Dealerns egen rad har den kvar: Admin har inte sparat borttagningen (än). Inget raderas; workern försöker igen en stund.
    if ((project?.dealers ?? []).some(row => row?.id === dealerId && row.movingEndpoint?.endpointId === endpointId)) return answer({ error: 'studio_talplats_retry' }, 503);
    const decision = talplatsRemoval({ project, configuration: drift(env), dealerId, endpointId, jobId: bort, creator: await creatorOf(bort) });
    if (!decision.radera) return refusal('studio_talplats_radering_nekad', 409, `Endpointen raderas inte: ${decision.skal}.`);
    return answer({ dealerId, endpointId, radera: true, namn: talplatsName(dealerId) });
  }

  async function queue(dealerId, actor) {
    // Jobben läses före projektet. Ett talplats-jobb sparar raden innan det lämnar running, så ett jobb som blir klart mellan
    // läsningarna räknas ändå (i jobben eller i raden); i omvänd ordning kunde det falla mellan dem och taket överskridas.
    const activeDealers = await jobs.activeDealers([TALPLATS_KIND]);
    const project = await runtime.loadProject();
    const plan = talplatsPlan({ project, configuration: drift(env), dealerId, activeDealers, motor: motorOf() });
    if (!plan.ok) {
      if (plan.code === 'dealer_not_found') throw new StudioStorageError('studio_dealer_not_found', 404);
      return deny(plan.code);
    }
    const request = validateStudioJobRequest({ kind: TALPLATS_KIND, payload: plan.payload });
    let job;
    try {
      [job] = await jobs.enqueueDealerJobs([{ id: newId(), request }], { actor, dealerId, busyKinds: [...STUDIO_DEALER_TAL_KINDS],
        exclusiveKinds: [...STUDIO_ENVIRONMENT_EXCLUSIVE_KINDS] });
    } catch (error) {
      if (error?.code === 'studio_job_busy') return deny('busy');
      if (error?.code === 'studio_job_busy_environment') return deny('busy_environment');
      throw error;
    }
    return answer({ dealerId, state: 'skapas', mode: plan.mode, job: { id: job.id, status: job.status, createdAt: job.createdAt, finishedAt: null },
      ...(plan.notice ? { notice: plan.notice } : {}) }, 202);
  }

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
      // Flyttas variabelns endpoint in under ett annat profilnamn (Vera) säger svaret det; jobbet skriver det i sin sammanfattning.
      const envProfile = configuration.profiles.find(profile => profile.dealerId === dealerId && profile.endpointId === body.endpointId);
      const notice = envProfile ? talplatsProfileNotice(envProfile, dealerId) : null;
      const done = (endpointId, createdAtMs) => answer({ dealerId, done: true, endpointId, createdAtMs, ...(notice ? { notice } : {}) });
      // Samma endpoint igen (workern fick inget svar förra gången, eller platsen stod redan i raden): inget skrivs.
      if (checked.saved) return done(checked.saved.endpointId, checked.saved.createdAtMs);
      // Före skrivningen: jobbet körs fortfarande och ingen har bett om avbrytning.
      if (!running(await jobs.get(job.id))) return refusal('studio_talplats_not_running', 409, 'Jobbet avbröts.');
      const value = movingEndpointRegistration({ endpointId: body.endpointId, templateId: body.templateId, jobId: job.id, createdAtMs: now() });
      await runtime.saveProject(withDealerMovingEndpoint(project, dealerId, value), { expectedRevision: project.revision, actor: job.createdBy });
      return done(value.endpointId, value.createdAtMs);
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
    /** Jobbtjänstens vägar (ingen session): POST /admin-app/api/jobs/<id>/talplats, och GET för en borttagning. */
    async worker(request, id) {
      const denied = workerToken(request);
      if (denied) return denied;
      if (!isStudioJobId(id)) return refusal('studio_job_not_found', 404);
      if (!await jobs.ready()) return refusal('studio_migration_required', 503);
      const job = await jobs.get(id);
      if (!job || job.kind !== TALPLATS_KIND || !DEALER.test(job.payload?.dealerId ?? '')) return refusal('studio_job_not_found', 404);
      if (!running(job)) return refusal('studio_talplats_not_running', 409, 'Jobbet körs inte (avslutat eller avbrutet).');
      // En borttagning frågar bara (GET); den lämnar aldrig en plats till dealern.
      if (job.payload.bort !== undefined) {
        if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } });
        return removalCheck(job);
      }
      if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } });
      return bind(request, job);
    },
    /** Admin-sessionens vägar: GET och POST /admin-app/api/jobs/talplats/<dealer>, POST …/<dealer>/bort (studio-jobs-api.mjs prövar sessionen). */
    async session({ parts, read, actor }) {
      const dealerId = parts[0];
      if (!DEALER.test(dealerId ?? '')) throw new StudioStorageError('studio_job_not_found', 404);
      if (parts.length === 2 && parts[1] === 'bort' && !read) return remove(dealerId, actor);
      if (parts.length !== 1) throw new StudioStorageError('studio_job_not_found', 404);
      return read ? status(dealerId) : queue(dealerId, actor);
    },
  });
}
