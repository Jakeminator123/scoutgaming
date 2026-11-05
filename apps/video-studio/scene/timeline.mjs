// Scenens tidslinje kommer från agent C:s lib/clipmap/timeline.mjs (klippkartans sekvens).
// Studion och exporten läser bara härifrån, så att källan kan bytas på ett ställe.
export { buildTimeline, clipAt, clipAtFrame, frameToMs, msToFrame, blendWeight, frameAt, frameAtMs, TRANSITION_BLEND_FRAMES, clipRole, idleRotation } from '../lib/clipmap/timeline.mjs';
