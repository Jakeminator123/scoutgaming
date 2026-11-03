// Which seed slots a saved project may lack, and the slot catalogue a clip map shows.
// Kept apart from studio-model.mjs so intake vocabularies can read it without a cycle.
import seed from './policies/project.seed.json' with { type: 'json' };

// Slots a saved project may lack. transition.shoe is appended on read. transition.scene
// (Dealer kommer in / går ut, capability v46) is deferred: the clip map shows it from the
// seed and ensureSeedEvent adds it to a project only when a clip is bound, so saved
// documents stay readable by older engines until the slot is actually used.
export const OPTIONAL_SEED_EVENT_IDS = new Set(['transition.shoe', 'transition.scene']);
export const DEFERRED_SEED_EVENT_IDS = new Set(['transition.scene']);
export function isOptionalSeedEvent(eventId) { return OPTIONAL_SEED_EVENT_IDS.has(eventId); }
export function isDeferredSeedEvent(eventId) { return DEFERRED_SEED_EVENT_IDS.has(eventId); }
/** The seed's events for a new project: every mandatory slot plus the optional slots that are appended on read. */
export function seedProjectEvents() { return seed.events.filter(event => !DEFERRED_SEED_EVENT_IDS.has(event.id)).map(event => structuredClone(event)); }
// The slot catalogue a clip map shows: the project's events plus the deferred seed slots it
// does not carry yet. Read-only; the project itself is unchanged until ensureSeedEvent.
export function catalogEvents(project) {
  const events = Array.isArray(project?.events) ? project.events : [];
  return [...events, ...seed.events.filter(event => DEFERRED_SEED_EVENT_IDS.has(event.id) && !events.some(row => row?.id === event.id)).map(event => structuredClone(event))];
}
