import { slotStandardVideo } from './shoe-transitions.mjs';
import { SCENE_TRANSITION_EVENT_ID, SCENE_TRANSITION_SITUATIONS } from '../contracts/scene-transitions.mjs';

// Dealer kommer in / går ut: the exact saved slot standard per direction, resolved
// the same way as the shoe transitions (slotStandardVideo). An uploaded but
// unbound clip is never chosen; a bound clip that no longer fits yields null.

/** {enter, exit}: the dealer's saved full-scene clips, each a video row or null. */
export function sceneTransitionClipsForDealer(project, inventory, dealerId) {
  const result = { enter: null, exit: null };
  if (!project || typeof dealerId !== 'string' || !dealerId) return result;
  for (const situation of SCENE_TRANSITION_SITUATIONS) result[situation] = slotStandardVideo(project, inventory, dealerId, SCENE_TRANSITION_EVENT_ID, situation);
  return result;
}

/** Compact projection for the player's configuration: {enter:{id,sha256}|null, exit:...}. */
export function sceneTransitionReferences(project, inventory, dealerId) {
  const clips = sceneTransitionClipsForDealer(project, inventory, dealerId);
  return Object.fromEntries(SCENE_TRANSITION_SITUATIONS.map(situation => [situation,
    clips[situation] ? { id: clips[situation].id, sha256: clips[situation].sha256 } : null]));
}
