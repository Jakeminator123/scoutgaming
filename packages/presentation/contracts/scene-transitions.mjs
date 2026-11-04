// Dealer kommer in / Dealer går ut (capability v46): two slots on the dealer's
// transition.scene line, enter and exit. The clips are whole scenes in 16:9 with
// the environment baked in (Jakob, 4 Nov 2026), so they are drawn over the entire
// scene and never through the dealer plane: no green key, autoScale, framing,
// sourceFit or pose chain. They are saved presentation choices like the shoe
// transitions, not game events, and an empty slot never blocks play or publication.
// Browser-safe constants and predicates only; clip resolution lives in
// ../runtime/scene-transitions.mjs.
export const SCENE_TRANSITION_EVENT_ID = 'transition.scene';
export const SCENE_TRANSITION_SITUATIONS = Object.freeze(['enter', 'exit']);
export const SCENE_TRANSITION_COMPOSITING = Object.freeze({ mode: 'opaque' });
export const SCENE_TRANSITION_CAPTIONS = Object.freeze({ enter: 'Dealer kommer in', exit: 'Dealer går ut' });
export const SCENE_TRANSITION_PLANE = Object.freeze({ width: 1920, height: 1080 });

export function isSceneTransitionEvent(eventId) { return eventId === SCENE_TRANSITION_EVENT_ID; }
export function isSceneTransitionSituation(situation) { return SCENE_TRANSITION_SITUATIONS.includes(situation); }
/** The saved slot standard's variant id, one per direction on the dealer's line. */
export function sceneTransitionVariantId(dealerId, situation) {
  if (!isSceneTransitionSituation(situation)) throw Error('Okänd riktning för entré/utgång.');
  return `${dealerId}.${SCENE_TRANSITION_EVENT_ID}.slot.${situation}`;
}
/** True when a classification's compositing is the whole-scene (baked) kind these clips carry. */
export function isSceneTransitionCompositing(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === 1 && value.mode === SCENE_TRANSITION_COMPOSITING.mode;
}
