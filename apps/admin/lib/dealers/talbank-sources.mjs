// Talbankens klipp för en dealer, valda av servern ur dealerns publicerade medier (ingen klient väljer dem):
//
//   vilan       dealerns standardvila (ownDealerIdle: grundloopen i facket idle.ready); vilorutan är dess första ruta
//   skon        dealerns sparade skoövergångar (till skon VILA → REDO, från skon REDO → VILA), samma val som bordet gör
//               (transitionClipsForDealer): öppningsrepliken sägs över bordets givning, som börjar med rörelsen mot skon
//   givklippen  dealerns egna givtagningar till ruta 1–7, till dealern, hålkortet och vändningen: filmprofilens tagningar
//               (dealers[].filmedProfile, bundna med sha256), annars dealerns registrerade givklipp (deal.player.*,
//               deal.dealer och reveal.dealer)
//
// Varje klipp ska klara motorns källkontroll (assertMovingSpeechSource: dealerns egen, tillgänglig mp4 i privat Blob, vila
// eller handling, inte inspelat tal). Högst 128 klipp i ordningen vilan, skon, givklippen. Bildformatet (1080×1920,
// 24 bilder/s, högst 600 rutor) mäter workern på filerna. Ren modul: projektet och mediekatalogen kommer från anroparen.
// Med klipp 'vila' (ett uttryckligt val, POST /admin-app/api/jobs/tal/<dealer> i tal-route.mjs) tar banken bara vilan och kräver
// varken skon eller givklipp: en dealer som bara talar över vilan (inspelade repliker, rörligt tal Av). Förvalet är alla.
// Rollen (vila, overgang, giv) är bara Admins egen; jobbet bär bara klippens id.
import { ownDealerIdle } from '../../../../packages/presentation/runtime/registered-idle.mjs';
import { expandStudioFilmedProfile } from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import { transitionClipsForDealer } from '../../../../packages/presentation/runtime/shoe-transitions.mjs';
import { assertMovingSpeechSource } from '../../../../services/game/speech/moving/moving-speech-bank.mjs';
import { STUDIO_TALBANK_MAX_CLIPS } from '../../../../packages/studio-registry/server/studio-jobs-contract.mjs';

/** Givtagningarnas mål: ruta 1–7, dealern, hålkortet och vändningen. */
const DEAL_TARGET = /^(?:[1-7]|dealer|hole|flip)$/;
const DEAL_EVENT = /^(?:deal\.(?:player\.[a-z0-9.]+|dealer)|reveal\.dealer)$/;

/** Klippen banken byggs av: alla (förvalet: vilan, skon och givklippen) eller bara vilan. */
export const TALBANK_KLIPP = Object.freeze(['alla', 'vila']);

/** Texterna som Admin visar när banken inte kan byggas (korta, utan tekniska ord). */
export const TALBANK_PROBLEMS = Object.freeze({
  klipp: 'Välj om talbanken ska byggas av alla klipp eller bara vilan.',
  dealer: 'Dealern finns inte i Admin.',
  vila: 'Dealern saknar en publicerad vila. Lägg till vilan först.',
  giv: 'Dealern saknar publicerade givklipp. Lägg till givklippen först.',
});

function usable(video, dealerId) {
  try { assertMovingSpeechSource(video, dealerId); return true; } catch { return false; }
}

/**
 * {ok: true, dealerId, rest: {videoId, frame}, clips: [{videoId, role: 'vila'|'overgang'|'giv', target}]} eller
 * {ok: false, problem: <kod i TALBANK_PROBLEMS>, text}. klipp (TALBANK_KLIPP): 'alla' som förval, 'vila' för bara vilan.
 */
export function talbankPlan({ project, inventory, dealerId, klipp = 'alla' } = {}) {
  const refuse = problem => Object.freeze({ ok: false, problem, text: TALBANK_PROBLEMS[problem] });
  if (!TALBANK_KLIPP.includes(klipp)) return refuse('klipp');
  const dealer = (project?.dealers ?? []).find(row => row?.id === dealerId);
  if (!dealer) return refuse('dealer');
  const videos = Array.isArray(inventory?.videos) ? inventory.videos : [];
  const idle = ownDealerIdle(project, inventory, dealerId);
  const rest = idle && videos.find(video => video?.id === idle.id);
  if (!rest || !usable(rest, dealerId)) return refuse('vila');
  // Bara vilan: inga skoövergångar och inga givklipp, och inget krav på dem.
  if (klipp === 'vila') {
    return Object.freeze({ ok: true, dealerId, rest: Object.freeze({ videoId: rest.id, frame: 0 }), clips: Object.freeze([{ videoId: rest.id, role: 'vila', target: null }]) });
  }
  const own = videos.filter(video => video?.id !== rest.id && usable(video, dealerId));
  const deals = [];
  if (Object.hasOwn(dealer, 'filmedProfile')) {
    let takes = [];
    try { takes = expandStudioFilmedProfile(dealer.filmedProfile, { dealerId }).takes; } catch { takes = []; }
    for (const take of takes) {
      if (!DEAL_TARGET.test(String(take.target))) continue;
      // Den äldsta av dealerns egna kopior av tagningen (samma bytes kan vara registrerad två gånger).
      const video = own.filter(row => row.sha256 === take.sha256).sort((a, b) => String(a.addedAt ?? '').localeCompare(String(b.addedAt ?? '')) || a.id.localeCompare(b.id))[0];
      if (video) deals.push({ videoId: video.id, role: 'giv', target: String(take.target) });
    }
  } else {
    for (const video of own) {
      const event = video.classification?.eventId ?? '';
      if (video.classification?.kind === 'action' && DEAL_EVENT.test(event)) {
        deals.push({ videoId: video.id, role: 'giv',
          target: event === 'deal.dealer' ? 'dealer' : event === 'reveal.dealer' ? 'flip' : event.slice('deal.player.'.length) });
      }
    }
  }
  // Skoövergångarna som bordet väljer dem (dealerns sparade standard i facken till och från skon), före givklippen.
  const shoe = transitionClipsForDealer(project, inventory, dealerId);
  const transitions = [['to-shoe', shoe.toShoe], ['from-shoe', shoe.fromShoe]]
    .filter(([, video]) => video && usable(video, dealerId)).map(([target, video]) => ({ videoId: video.id, role: 'overgang', target }));
  const seen = new Set([rest.id]), clips = [{ videoId: rest.id, role: 'vila', target: null }];
  for (const clip of [...transitions, ...deals.sort((a, b) => a.target.localeCompare(b.target) || a.videoId.localeCompare(b.videoId))]) {
    if (seen.has(clip.videoId) || clips.length >= STUDIO_TALBANK_MAX_CLIPS) continue;
    seen.add(clip.videoId); clips.push(clip);
  }
  if (!clips.some(clip => clip.role === 'giv')) return refuse('giv');
  return Object.freeze({ ok: true, dealerId, rest: Object.freeze({ videoId: rest.id, frame: 0 }), clips: Object.freeze(clips) });
}

/**
 * Jobbets indata (kontraktets talbank-typ) ur planen, dealerns GPU-plats när jobbet köas (null: ingen än; workern frågar Admin
 * när jobbet körs) och efter: jobbet som ska ha lyckats först (GPU-platsen i Sätt upp tal), annars null.
 */
export function talbankPayload(plan, endpointId = null, efter = null) {
  if (!plan?.ok) throw Object.assign(new Error('talbank_plan_refused'), { code: 'talbank_plan_refused' });
  return { dealerId: plan.dealerId, clips: plan.clips.map(clip => clip.videoId), rest: { ...plan.rest }, endpointId, ...(efter ? { efter } : {}) };
}
