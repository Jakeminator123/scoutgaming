// Rörligt tal på och av för en dealer: kortet Tal på dealerns sida (components/admin/dealer-tal.tsx) och steget efter att
// talbanken sparats (talbank-route.mjs). Dealern talar rörligt när två saker står rätt, och båda sätts här:
//
//   1. Talprofilen påslagen med en rörlig referens i dealerns talbank, som förval bankens vila (dealers[].speechProfile;
//      motorn läser den i services/game/speech/dealer-speech-runtime.mjs). Samma spärrar som projektets sparning: rösten
//      ska finnas, vilan ska gå att tala över (dealerSpeechReferenceCheck) och motorn ska tjäna banken
//      (movingSpeechBanksAllowed), och sparningen går genom Admins egna kontroller (talbankRuntime.saveProject).
//   2. Driftläget Sparläge (moving_drift_control i Neon: en rad per miljö med ett fack per dealer) genom samma handlers, scope och produktlås som
//      POST /admin-app/api/admin/moving-drift (runtime.movingDrift). Sparläge tas emot först när motorn läst in dealerns
//      talbank (driften är då ansluten med bankens fingeravtryck, inom någon minut efter sparningen); till dess väntar läget.
//
//   GET  /admin-app/api/jobs/tal/<dealer>                       {rorligt: {lage, hinder, laddas}} (tal-route.mjs)
//   POST /admin-app/api/jobs/tal/<dealer>  {"rorligt": "pa"}    Slå på: talprofilen, sedan Sparläge
//                                          {"rorligt": "av"}    Stäng av: driftläget Av; talprofilen står kvar
//                                          {"rorligt": "auto"}  det automatiska steget; kortet skickar det medan läget är slas-pa
//
// REGELN OM AV: automatiken slår bara på en dealer vars driftläge aldrig har ställts (revision 0; en ny dealer står på Av
// från början). När driftläget väl har ställts, av Slå på, Stäng av eller någon annan, slår automatiken aldrig på
// driftläget eller talprofilen igen; då gäller bara knapparna. Ett undantag håller en dealer som redan talar igång: står
// driftläget på och finns talprofilens referens inte i en ny talbank, flyttas referensen till bankens vila. Står driftläget
// på för en profil som inte längre är dealerns (namnet byttes när platsen flyttades mellan raden och miljövariabeln, Vera 11
// november) är läget aldrig På: ingen har stängt av, så Slå på och det automatiska steget skriver om det för den nuvarande.
//
// En dealer utan GPU-plats (varken i dealerns rad eller i miljövariabeln; samma uppslag som talbankens bygge, talbankEndpoint) rörs aldrig, och
// kortet säger att hon saknar en GPU-plats; Sätt upp tal (tal-route.mjs) skapar platsen före talbanken.
import { randomUUID } from 'node:crypto';
import { applyStudioSpeechProfile } from '../../../../packages/presentation/contracts/studio-speech.mjs';
import { dealerSpeechReferenceCheck, movingSpeechBanksAllowed } from '../../../../packages/presentation/contracts/dealer-speech-profile.mjs';
import { movingSpeechServedDealerIds } from '../moving-speech-banks.mjs';
import { talbankEndpoint } from '../talbank-route.mjs';
import { talbankPlan } from './talbank-sources.mjs';

/** Lägena kortet visar: ingen GPU-plats, väntar på talbanken, läget gick inte att läsa, slås på, på, av. */
export const RORLIGT_LAGEN = Object.freeze(['ingen-plats', 'vantar-talbank', 'okant', 'slas-pa', 'pa', 'av']);
export const RORLIGT_VAL = Object.freeze(['pa', 'av', 'auto']);
/** Varför rörligt tal inte kan slås på, som en mening kortet kan visa (inga tekniska ord). */
export const RORLIGT_PROBLEMS = Object.freeze({
  dealer: 'Dealern finns inte i Admin.',
  val: 'Välj på eller av.',
  plats: 'Dealern har ingen GPU-plats än.',
  talbank: 'Dealern har ingen talbank än. Bygg tal först.',
  rost: 'Spara dealerns röst först.',
  vila: 'Dealerns vila går inte att tala över. Vilan behöver en grön bakgrund.',
  laddas: 'Talbanken laddas fortfarande. Försök igen om en minut.',
  okant: 'Läget för rörligt tal gick inte att läsa. Försök igen.',
  samtidigt: 'Något ändrades samtidigt. Försök igen.',
});
const DRIFT_ON = new Set(['saving', 'warm']);
const refused = (status, problem) => Object.assign(new Error(`studio_tal_${problem}`), { code: `studio_tal_${problem}`, statusCode: status, text: RORLIGT_PROBLEMS[problem] });

/**
 * Dealerns GPU-plats: samma uppslag som talbankens bygge (talbankEndpoint), med det sparade projektet så att platsen i dealerns
 * rad (dealers[].movingEndpoint) gäller före miljövariabeln. Flyttar uppslaget, följer detta med.
 */
export function harGpuPlats(env, dealerId, project) { return talbankEndpoint(env, dealerId, project ?? null) !== null; }

/** Driften tar emot Sparläge: motorn har läst in dealerns talbank och driften är ansluten. */
export const driftAnsluten = status => Boolean(status?.capabilities?.allowedModes?.includes?.('saving'));

/**
 * Driftläget står på (Sparläge) men för en annan profil än dealerns nuvarande: profilen bytte namn när platsen flyttades
 * mellan dealerns rad och miljövariabeln (Vera: vera i variabeln, vera-v1 i raden). Motorn tar då inte emot tal
 * (drift_profile_unavailable) fast läget säger på; det skrivs om med den nuvarande profilen (11 november 2026, Veras flytt).
 */
export function driftAnnanProfil(status) {
  const profiles = Array.isArray(status?.profiles) ? status.profiles : [];
  return DRIFT_ON.has(status?.desired?.mode) && profiles.length === 1 && typeof profiles[0]?.id === 'string' && status.desired.profileId !== profiles[0].id;
}

/** Klippen och vilan i dealerns talbank, ur jobbet som byggde den; null när jobbet inte går att läsa. */
async function bankSources(jobs, dealer) {
  const jobId = dealer?.movingSpeech?.jobId;
  if (typeof jobId !== 'string') return null;
  let job = null;
  try { job = await jobs.get(jobId); } catch { job = null; }
  const clips = job?.payload?.clips, rest = job?.payload?.rest;
  return job?.kind === 'talbank' && Array.isArray(clips) && typeof rest?.videoId === 'string' && Number.isSafeInteger(rest.frame) ? { clips, rest } : null;
}

/**
 * Referensen talprofilen ska ha för talbanken: den nuvarande när den är en rörlig referens i banken som går att tala över,
 * annars bankens vila. sources: {clips, rest} ur bankens jobb, eller null (då dealerns vila nu). {reference, same} eller
 * {problem: 'vila'}. Ren funktion.
 */
export function rorligReferens({ project, inventory, dealerId, sources = null }) {
  const dealer = project?.dealers?.find(row => row?.id === dealerId);
  const videos = new Map((inventory?.videos ?? []).map(video => [video?.id, video]));
  const usable = (videoId, sha256) => {
    const video = videos.get(videoId);
    return Boolean(video && (sha256 === undefined || video.sha256 === sha256) && (!sources || sources.clips.includes(videoId))
      && dealerSpeechReferenceCheck(video, dealerId).canEnable);
  };
  const current = dealer?.speechProfile?.reference;
  if (current?.kind === 'motion-video' && usable(current.videoId, current.sha256)) return { reference: current, same: true };
  const rest = sources?.rest ?? talbankPlan({ project, inventory, dealerId }).rest ?? null;
  const video = rest ? videos.get(rest.videoId) : null;
  if (!video || !usable(video.id)) return { problem: 'vila' };
  // Bildrutan i vilan som tid: motorn läser floor(offsetMs × 24 / 1000), som blir just den rutan.
  return { reference: { kind: 'motion-video', videoId: video.id, sha256: video.sha256, offsetMs: Math.ceil(rest.frame * 1000 / 24) }, same: false };
}

/**
 * Läget i ett ord ur det servern läst. drift: driftens publika läge, null när det inte gick att läsa. Ren funktion.
 * På kräver att driftläget står på för dealerns nuvarande profil: står det på för en annan (driftAnnanProfil) har ingen
 * stängt av, så läget är Slås på … och det automatiska steget skriver om det.
 */
export function rorligtLage({ plats, tjanas, drift = null, profilPa = false, problem = '' }) {
  if (!plats) return 'ingen-plats';
  if (!tjanas) return 'vantar-talbank';
  if (!drift) return 'okant';
  const annan = driftAnnanProfil(drift);
  if (DRIFT_ON.has(drift.desired?.mode) && profilPa && !annan) return 'pa';
  if (annan && !problem) return 'slas-pa';
  // Regeln om Av: bara ett driftläge som aldrig har ställts slås på av sig självt.
  if (drift.revision === 0 && !problem) return 'slas-pa';
  return 'av';
}

/**
 * runtime: talRuntime (loadProject, inventory, saveProject med Admins kontroller, movingDrift {status, command} eller null).
 * jobs: jobbkön (bankens jobb ger dess klipp och vila). Svarar status, set (pa, av, auto) och afterBank.
 */
export function createRorligtTal({ runtime, jobs, env = process.env, newId = randomUUID } = {}) {
  async function read(dealerId) {
    const project = await runtime.loadProject();
    const dealer = (project?.dealers ?? []).find(row => row.id === dealerId) ?? null;
    if (!dealer) throw refused(422, 'dealer');
    const plats = harGpuPlats(env, dealerId, project);
    // Tjänas: motorn tjänar dealerns talbank. Med projektet räknas platsen i raden som motorn läser den (moving-speech-banks.mjs).
    const tjanas = plats && movingSpeechServedDealerIds(env, project).includes(dealerId);
    if (!tjanas) return { dealerId, project, dealer, plats, tjanas, drift: null, lage: rorligtLage({ plats, tjanas }) };
    let drift = null;
    try { drift = (await runtime.movingDrift?.status(dealerId)) ?? null; } catch { drift = null; }
    const inventory = await runtime.inventory();
    const choice = rorligReferens({ project, inventory, dealerId, sources: await bankSources(jobs, dealer) });
    const problem = !dealer.speechProfile?.voice ? 'rost' : choice.problem ?? '';
    const profilPa = dealer.speechProfile?.state === 'enabled' && choice.same === true;
    return { dealerId, project, inventory, dealer, plats, tjanas, drift, choice, problem, profilPa, lage: rorligtLage({ plats, tjanas, drift, profilPa, problem }) };
  }
  const answer = s => Object.freeze({ lage: s.lage, hinder: s.lage === 'av' && s.problem ? RORLIGT_PROBLEMS[s.problem] : '',
    laddas: s.lage === 'slas-pa' && !driftAnsluten(s.drift) });

  async function saveProfile(s, actor) {
    const { project, inventory, dealer } = s;
    let next;
    try {
      next = applyStudioSpeechProfile(project, inventory, dealer.id, { schemaVersion: 2, state: 'enabled', voice: dealer.speechProfile.voice, reference: s.choice.reference });
    } catch { throw refused(422, 'vila'); }
    // Samma spärr som projektets PUT: en ny rörlig referens bara för en dealer vars talbank motorn tjänar.
    if (!movingSpeechBanksAllowed(next, project, movingSpeechServedDealerIds(env, project))) throw refused(422, 'talbank');
    await runtime.saveProject(next, { expectedRevision: project.revision, actor });
  }
  async function command(s, mode) {
    const profiles = Array.isArray(s.drift?.profiles) ? s.drift.profiles : [];
    if (mode !== 'off' && profiles.length !== 1) throw refused(409, 'laddas');
    try {
      await runtime.movingDrift.command(s.dealerId, { expectedRevision: s.drift.revision, commandId: newId(), mode, ...(mode === 'off' ? {} : { profileId: profiles[0].id }) });
    } catch (error) {
      // Motorn har inte läst in banken än (driften är inte ansluten, eller den kör en annan profil).
      if (['drift_runtime_unavailable', 'drift_profile_unavailable'].includes(error?.code)) throw refused(409, 'laddas');
      throw error;
    }
  }

  async function step(s, wanted, actor) {
    if (s.lage === 'okant') { if (wanted === 'auto') return false; throw refused(503, 'okant'); }
    if (wanted === 'av') {
      // Ingen GPU-plats eller ingen talbank: inget står på. Ett aldrig ställt Av ställs, så att automatiken inte slår på.
      if (!s.drift || (s.drift.desired?.mode === 'off' && s.drift.revision > 0)) return false;
      await command(s, 'off');
      return true;
    }
    if (wanted === 'auto') {
      if (s.lage === 'av' && DRIFT_ON.has(s.drift?.desired?.mode) && s.dealer.speechProfile?.state === 'enabled' && !s.profilPa && !s.problem) {
        // Undantaget: en dealer som redan talar behåller talet med en ny talbank.
        await saveProfile(s, actor);
        return true;
      }
      if (s.lage !== 'slas-pa') return false;
    } else {
      if (s.lage === 'pa') return false;
      if (s.lage === 'ingen-plats') throw refused(422, 'plats');
      if (s.lage === 'vantar-talbank') throw refused(422, 'talbank');
      if (s.problem) throw refused(422, s.problem);
    }
    // off: driftläget behöver skrivas, för att det står på Av eller för att det står på en annan profil än dealerns nuvarande.
    const off = !DRIFT_ON.has(s.drift.desired?.mode) || driftAnnanProfil(s.drift), ansluten = driftAnsluten(s.drift);
    // Slå på för en dealer som någon stängt av: utan motorns talbank ändras ingenting, och kortet säger varför.
    if (wanted === 'pa' && off && !ansluten && s.drift.revision > 0) throw refused(409, 'laddas');
    let changed = false;
    if (!s.profilPa) { await saveProfile(s, actor); changed = true; }
    if (off && ansluten) {
      try { await command(s, 'saving'); changed = true; }
      catch (error) { if (error?.code !== 'studio_tal_laddas' || wanted !== 'auto') throw error; }
    }
    // Ett aldrig ställt driftläge utan motorns talbank väntar; kortet tar steget igen.
    return changed;
  }

  // En samtidig ändring (projektets revision, driftens revision) läses om och prövas en gång till.
  async function apply(dealerId, wanted, actor) {
    for (let attempt = 1; ; attempt++) {
      const s = await read(dealerId);
      try { return answer((await step(s, wanted, actor)) ? await read(dealerId) : s); }
      catch (error) {
        const conflict = error?.statusCode === 409 && !String(error.code ?? '').startsWith('studio_tal_');
        if (!conflict) throw error;
        if (attempt >= 2) throw refused(409, 'samtidigt');
      }
    }
  }

  return Object.freeze({
    /** Läget för kortet; skriver ingenting. */
    async status(dealerId) { return answer(await read(dealerId)); },
    /** Slå på, Stäng av eller det automatiska steget. */
    async set(dealerId, wanted, actor) {
      if (!RORLIGT_VAL.includes(wanted)) throw refused(422, 'val');
      return apply(dealerId, wanted, actor);
    },
    /** Efter att en talbank sparats: det automatiska steget, utan GPU-plats ingenting. */
    async afterBank(dealerId, { actor }) {
      if (!harGpuPlats(env, dealerId, await runtime.loadProject())) return null;
      return apply(dealerId, 'auto', actor);
    },
  });
}
