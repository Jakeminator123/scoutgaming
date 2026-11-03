import { videoFitsLine } from '../contracts/video-intake.mjs';
import { SCENE_TRANSITION_EVENT_ID, SCENE_TRANSITION_SITUATIONS, sceneTransitionVariantId } from '../contracts/scene-transitions.mjs';

// Mirrors shoe-transitions.mjs for Dealer kommer in / går ut: the exact saved
// slot standard per direction, or null. An uploaded but unbound clip is never
// chosen, and a bound clip that no longer fits its slot yields null.
function sceneVideo(project, inventory, dealerId, situation) {
  const line = project.lines?.find(row => row.dealerId === dealerId && row.eventId === SCENE_TRANSITION_EVENT_ID);
  const variant = line?.variants.find(row => row.id === sceneTransitionVariantId(dealerId, situation));
  if (!variant?.videoGenerationId) return null;
  const video = inventory?.videos?.find(row => row.id === variant.videoGenerationId);
  const metadata = video?.classification;
  if (!metadata || video.available !== true || metadata.archived === true || metadata.mediaType
    || metadata.dealerId !== dealerId || metadata.eventId !== SCENE_TRANSITION_EVENT_ID || metadata.situation !== situation
    || !videoFitsLine(video, dealerId, SCENE_TRANSITION_EVENT_ID)) return null;
  return video;
}

/** {enter, exit}: the dealer's saved full-scene clips, each a video row or null. */
export function sceneTransitionClipsForDealer(project, inventory, dealerId) {
  const result = { enter: null, exit: null };
  if (!project || typeof dealerId !== 'string' || !dealerId) return result;
  for (const situation of SCENE_TRANSITION_SITUATIONS) result[situation] = sceneVideo(project, inventory, dealerId, situation);
  return result;
}

/** Compact projection for the player's configuration: {enter:{id,sha256}|null, exit:...}. */
export function sceneTransitionReferences(project, inventory, dealerId) {
  const clips = sceneTransitionClipsForDealer(project, inventory, dealerId);
  return Object.fromEntries(SCENE_TRANSITION_SITUATIONS.map(situation => [situation,
    clips[situation] ? { id: clips[situation].id, sha256: clips[situation].sha256 } : null]));
}
