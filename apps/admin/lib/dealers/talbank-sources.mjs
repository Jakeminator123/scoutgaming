// Talbankens klipp för en dealer, valda av servern ur dealerns publicerade medier (ingen klient väljer dem):
//
//   vilan       dealerns standardvila (ownDealerIdle: grundloopen i facket idle.ready); vilorutan är dess första ruta
//   givklippen  dealerns egna givtagningar till ruta 1–7 och till dealern: filmprofilens tagningar (dealers[].filmedProfile,
//               bundna med sha256), annars dealerns registrerade givklipp (deal.player.* och deal.dealer)
//
// Varje klipp ska klara motorns källkontroll (assertMovingSpeechSource: dealerns egen, tillgänglig mp4 i privat Blob, vila
// eller handling, inte inspelat tal). Högst 128 klipp, vilan först. Bildformatet (1080×1920, 24 bilder/s, högst 600 rutor)
// mäter workern på filerna. Ren modul: projektet och mediekatalogen kommer från anroparen.
import { ownDealerIdle } from '../../../../packages/presentation/runtime/registered-idle.mjs';
import { expandStudioFilmedProfile } from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import { assertMovingSpeechSource } from '../../../../services/game/speech/moving/moving-speech-bank.mjs';
import { STUDIO_TALBANK_MAX_CLIPS } from '../../../../packages/studio-registry/server/studio-jobs-contract.mjs';

/** Givtagningarnas mål: ruta 1–7 och dealern (inte hålkortet eller vändningen). */
const DEAL_TARGET = /^(?:[1-7]|dealer)$/;
const DEAL_EVENT = /^deal\.(?:player\.[a-z0-9.]+|dealer)$/;

/** Texterna som Admin visar när banken inte kan byggas (korta, utan tekniska ord). */
export const TALBANK_PROBLEMS = Object.freeze({
  dealer: 'Dealern finns inte i Admin.',
  vila: 'Dealern saknar en publicerad vila. Lägg till vilan först.',
  giv: 'Dealern saknar publicerade givklipp. Lägg till givklippen först.',
});

function usable(video, dealerId) {
  try { assertMovingSpeechSource(video, dealerId); return true; } catch { return false; }
}

/**
 * {ok: true, dealerId, rest: {videoId, frame}, clips: [{videoId, role: 'vila'|'giv', target}]} eller
 * {ok: false, problem: <kod i TALBANK_PROBLEMS>, text}.
 */
export function talbankPlan({ project, inventory, dealerId } = {}) {
  const refuse = problem => Object.freeze({ ok: false, problem, text: TALBANK_PROBLEMS[problem] });
  const dealer = (project?.dealers ?? []).find(row => row?.id === dealerId);
  if (!dealer) return refuse('dealer');
  const videos = Array.isArray(inventory?.videos) ? inventory.videos : [];
  const idle = ownDealerIdle(project, inventory, dealerId);
  const rest = idle && videos.find(video => video?.id === idle.id);
  if (!rest || !usable(rest, dealerId)) return refuse('vila');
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
        deals.push({ videoId: video.id, role: 'giv', target: event === 'deal.dealer' ? 'dealer' : event.slice('deal.player.'.length) });
      }
    }
  }
  const seen = new Set([rest.id]), clips = [{ videoId: rest.id, role: 'vila', target: null }];
  for (const clip of deals.sort((a, b) => a.target.localeCompare(b.target) || a.videoId.localeCompare(b.videoId))) {
    if (seen.has(clip.videoId) || clips.length >= STUDIO_TALBANK_MAX_CLIPS) continue;
    seen.add(clip.videoId); clips.push(clip);
  }
  if (clips.length < 2) return refuse('giv');
  return Object.freeze({ ok: true, dealerId, rest: Object.freeze({ videoId: rest.id, frame: 0 }), clips: Object.freeze(clips) });
}

/** Jobbets indata (kontraktets talbank-typ) ur planen och endpointen (null: workerns förval). */
export function talbankPayload(plan, endpointId = null) {
  if (!plan?.ok) throw Object.assign(new Error('talbank_plan_refused'), { code: 'talbank_plan_refused' });
  return { dealerId: plan.dealerId, clips: plan.clips.map(clip => clip.videoId), rest: { ...plan.rest }, endpointId };
}
