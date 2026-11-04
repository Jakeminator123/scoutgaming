// Display only. startPose/endPose on blackjack shoe clips are declared at
// import and are not verified against the frames.
import { isSceneTransitionEvent } from '../../../packages/presentation/contracts/scene-transitions.mjs';
const CHAIN_EVENT = /^(?:deal|reveal|transition)\./;
const POSES = new Set(['VILA', 'REDO']);

export function clipPoseChain(metadata) {
  // A whole-scene entry/exit clip (transition.scene) has no hand chain at all.
  if (!metadata || metadata.game === 'roulette' || metadata.mediaType || metadata.kind !== 'action' || isSceneTransitionEvent(metadata.eventId) || !CHAIN_EVENT.test(metadata.eventId ?? '')) return null;
  if (!POSES.has(metadata.startPose) || !POSES.has(metadata.endPose)) return { declared: false, text: 'Poskedja ej angiven' };
  return { declared: true, text: `${metadata.startPose} → ${metadata.endPose}` };
}
