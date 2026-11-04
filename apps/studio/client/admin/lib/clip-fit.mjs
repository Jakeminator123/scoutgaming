// Klippassning from Admin: the engine measures the clip against the dealer's base loop (POST /api/studio-clip-fit,
// ffmpeg on Render) and Admin saves the fit through its ordinary classify write with CAS on the clip's revision.
// Missing or deviating fits are warnings; nothing here blocks a clip. Measurement is no visual approval.
import {describeClipFit, clipFitEligible, clipsNeedingFit} from '../../../../../packages/presentation/contracts/clip-fit-status.mjs';
import {validateDealerSourceFit} from '../../../../../packages/presentation/contracts/dealer-source-fit.mjs';
import {ownDealerIdle} from '../../../../../packages/presentation/runtime/registered-idle.mjs';
import {measureClipTiming, timingMeasurable, timingMeasured} from './media-timing.mjs';

const FIT_URL = '/api/studio-clip-fit', CLASSIFY_URL = '/studio/api/videos/classify';
const SHA256 = /^[a-f0-9]{64}$/;

/** A clip the engine can measure: the dealer's own saved MP4 clip of a measurable kind, with a revision. */
export function fitMeasurable(video) {
  return Boolean(video && typeof video.id === 'string' && typeof video.revision === 'string' && SHA256.test(video.sha256 ?? '')
    && video.contentType === 'video/mp4' && clipFitEligible(video.classification) && !video.retainedBank && !video.familyId && !video.deletion);
}
/** The dealer's base loop (its fit is the frame every other fit is expressed in) from the saved project and inventory. */
export function dealerBase(project, inventory, dealerId) {
  const base = project && inventory ? ownDealerIdle(project, inventory, dealerId) : null;
  return {baseId: base?.id ?? null, baseFit: base?.classification?.sourceFit ?? null};
}
export const describeFit = (video, {baseId = null} = {}) => describeClipFit(video, {isBase: Boolean(video && baseId && video.id === baseId)});
/** The dealer's clips with a missing or stale fit, measurable here. */
export function clipsToFit(inventory, dealerId) {
  return clipsNeedingFit(inventory?.videos, dealerId).filter(fitMeasurable);
}
/** Every measurable clip of the dealer, for a full re-measurement after the base loop changed. */
export function clipsToRefit(inventory, dealerId) {
  return (inventory?.videos ?? []).filter(video => video.classification?.dealerId === dealerId && fitMeasurable(video));
}

export function fitErrorMessage(status, code) {
  const known = {
    studio_clip_fit_timing_required: 'Mät speltiden först; passningen mäts på klippets servermätta rutor.',
    studio_clip_fit_reference_missing: 'Dealern saknar en sparad basloop att mäta mot. Välj grundloopen i Vila och spara utkastet.',
    studio_clip_fit_not_applicable: 'Klippet mäts inte: bara blackjackens vilo-, handlings- och tysta gestklipp har passning.',
    studio_clip_fit_unsupported: 'Bara MP4-klipp kan mätas.',
    studio_clip_fit_busy: 'Spelmotorn mäter redan ett klipp. Vänta en stund och försök igen.',
    studio_clip_fit_unavailable: 'Mätningen är inte tillgänglig på spelmotorn just nu.',
    clip_fit_plane_mismatch: 'Klippet har ett annat bildformat än basloopen och kan inte passas in.',
    clip_fit_reference_unmeasurable: 'Dealern hittades inte i basloopens första ruta; passningen kan inte mätas.',
    clip_fit_frame_mismatch: 'Klippets avkodade rutor stämmer inte med speltidsmätningen. Mät speltiden igen.',
    clip_fit_decoder_unavailable: 'Spelmotorn saknar ffmpeg; passningen kan inte mätas där.',
    clip_fit_timeout: 'Mätningen tog för lång tid och avbröts.',
  };
  if (typeof code === 'string' && known[code]) return known[code];
  if (status === 409) return 'Klippet har ändrats sedan registret lästes in. Läs om registret och mät igen.';
  if (status === 404) return 'Klippet eller dealern finns inte längre i registret.';
  if (status === 401 || status === 403) return 'Logga in igen för att mäta passning.';
  if (status === 408) return 'Mätningen avbröts innan den blev klar.';
  return 'Passningen kunde inte mätas' + (status ? ' (' + status + ')' : '') + '. Klippet spelas utan korrigering tills den mäts om.';
}
export class FitError extends Error {
  /** `video`: the clip as the registry last confirmed it (a new revision after a saved speltid), so a caller never keeps a stale one. */
  constructor(message, status = 0, video = null) { super(message); this.name = 'FitError'; this.status = status; this.video = video; }
}

async function post(fetchImpl, url, body, signal) {
  let response;
  try {
    response = await fetchImpl(url, {method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
      headers: {'Content-Type': 'application/json', accept: 'application/json'}, body: JSON.stringify(body)});
  } catch {
    if (signal?.aborted) throw new FitError('Mätningen avbröts innan den blev klar.', 408);
    throw new FitError(fitErrorMessage(0));
  }
  const result = await response.json().catch(() => null);
  return {response, result};
}

/**
 * Measures one clip and saves its fit. The speltid is measured first when it is missing (the engine measures on
 * that frame grid); `onTiming` gets that saved clip at once, and a later failure carries it as `error.video`, so
 * the caller's registry copy never keeps the revision before the speltid. Returns the saved clip, the engine's
 * measurement and its plain reading.
 */
export async function measureClipFit(video, {fetchImpl = fetch, signal, baseId = null, onTiming} = {}) {
  if (!fitMeasurable(video)) throw new FitError(fitErrorMessage(0, 'studio_clip_fit_not_applicable'), 422);
  let current = video;
  if (!timingMeasured(current) && timingMeasurable(current)) { current = await measureClipTiming(current, {fetchImpl, signal}); onTiming?.(current); }
  const timed = current === video ? null : current;
  const measured = await post(fetchImpl, FIT_URL, {id: current.id, sha256: current.sha256, expectedRevision: current.revision}, signal);
  if (!measured.response.ok) throw new FitError(fitErrorMessage(measured.response.status, measured.result?.error), measured.response.status, timed);
  const measurement = measured.result;
  let sourceFit;
  try {
    if (measurement?.media?.id !== current.id || measurement.media.sha256 !== current.sha256) throw Error('identity');
    sourceFit = validateDealerSourceFit(measurement.sourceFit);
  } catch { throw new FitError('Spelmotorn gav en mätning som inte kunde verifieras. Inget sparades.', 0, timed); }
  const previous = current.classification, metadata = {...previous, sourceFit};
  const saved = await post(fetchImpl, CLASSIFY_URL, {id: current.id, sha256: current.sha256, previous, metadata}, signal);
  if (!saved.response.ok) throw new FitError(saved.response.status === 409 ? fitErrorMessage(409) : 'Passningen mättes men kunde inte sparas' + (saved.response.status ? ' (' + saved.response.status + ')' : '') + '. Mät om.', saved.response.status, timed);
  const entry = saved.result?.videos?.find(row => row.id === current.id);
  if (!entry || entry.sha256 !== current.sha256 || JSON.stringify(entry.classification?.sourceFit) !== JSON.stringify(sourceFit)) throw new FitError('Den sparade passningen kunde inte verifieras. Läs om registret.', 0, timed);
  const next = {...current, ...entry};
  return {video: next, inventory: saved.result, measurement, description: describeFit(next, {baseId})};
}

/**
 * Measures clips one at a time. A failure is listed and the rest continue; `onProgress` gets the counter after each
 * clip. `timed` lists clips whose speltid was saved although their fit was not, so the caller can refresh them.
 */
export async function measureClipsFit(videos, {fetchImpl = fetch, signal, onProgress, baseId = null} = {}) {
  const measured = [], failed = [], timed = [];
  let inventory = null;
  for (const video of videos) {
    if (signal?.aborted) break;
    try {
      const result = await measureClipFit(video, {fetchImpl, signal, baseId});
      measured.push(result); inventory = result.inventory ?? inventory;
    } catch (cause) {
      failed.push({id: video.id, label: video.label ?? video.id, message: cause instanceof Error ? cause.message : fitErrorMessage(0)});
      if (cause instanceof FitError && cause.video) timed.push(cause.video);
    }
    onProgress?.({done: measured.length + failed.length, total: videos.length, failed: failed.length});
  }
  return {measured, failed, timed, inventory};
}
