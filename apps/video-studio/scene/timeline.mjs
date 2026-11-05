// Scenens tidslinje kommer från agent C:s lib/clipmap/timeline.mjs (klippkartans sekvens).
// Studion och exporten läser bara härifrån, så att källan kan bytas på ett ställe.
export { buildTimeline, clipAt, clipAtFrame, frameToMs, msToFrame } from '../lib/clipmap/timeline.mjs';
