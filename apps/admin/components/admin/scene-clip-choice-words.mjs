// Klippvalets ord och läsning: namnet på scenens läge och adressen till scenens sida. Partnerportalens Dealer-flik
// läser härifrån, så modulen importerar inte projektmodellen; ändringarna ligger i scene-clip-choice.mjs.
import { ADMIN_BASE } from './admin-menu.mjs';

/** Faserna som valet sätter på en gång. Bildgranskning (probe) ingår inte; den står bara under Mer. */
export const CLIP_CHOICE_PHASES = Object.freeze(['idle', 'deal', 'reveal', 'speak']);
/** Alla faser i Mer, i den ordning de står. */
export const CLIP_PHASES = Object.freeze([...CLIP_CHOICE_PHASES, 'probe']);
export const PHASE_LABELS = Object.freeze({ idle: 'Vila', deal: 'Giv', reveal: 'Visa kort', speak: 'Tal', probe: 'Bildgranskning' });

/** De fyra lägena i valet, med en mening om vad de gör. */
export const CLIP_CHOICES = Object.freeze([
  Object.freeze({ id: 'rules', label: 'Automatiskt', about: 'Klippen spelas när deras villkor stämmer.' }),
  Object.freeze({ id: 'random', label: 'Slump', about: 'Spelet väljer ett tillåtet klipp på måfå.' }),
  Object.freeze({ id: 'shadow', label: 'OpenClaw skugga', about: 'Som Automatiskt. OpenClaw föreslår klipp, men förslagen loggas bara och spelas aldrig.' }),
  Object.freeze({ id: 'active', label: 'OpenClaw styr', about: 'Som Automatiskt, och OpenClaw väljer bland klippen som är märkta för OpenClaw.' }),
]);
export const MODE_LABELS = Object.freeze({ off: 'Av', ...Object.fromEntries(CLIP_CHOICES.map(row => [row.id, row.label])) });
export const MIXED = 'mixed';

/**
 * Fasens läge som spelet använder. Ett saknat läge är av, som i spelmotorn (engine-signals.json selection.source).
 * Bildgranskning: scenens eget `probe`-objekt gäller när det finns, annars `openclaw.probe` (studio.schema.json laneProbe).
 */
export function phaseModeOf(lane, phase) {
  if (phase === 'probe' && lane?.probe && typeof lane.probe === 'object' && typeof lane.probe.mode === 'string') return lane.probe.mode;
  return lane?.openclaw?.[phase] ?? 'off';
}

/** Scenens klippval: ett av de fyra lägena, `off` när alla fyra faser är av, eller `mixed` när faserna skiljer sig åt. */
export function clipChoiceOf(lane) {
  const modes = new Set(CLIP_CHOICE_PHASES.map(phase => phaseModeOf(lane, phase)));
  return modes.size === 1 ? [...modes][0] : MIXED;
}

/** Valets namn: Automatiskt, Slump, OpenClaw skugga, OpenClaw styr, Av eller Blandat. */
export const clipChoiceLabel = choice => choice === MIXED ? 'Blandat' : MODE_LABELS[choice] ?? 'Blandat';

/** Faserna som en rad, till exempel "Vila: Automatiskt · Giv: OpenClaw styr", för Blandat. */
export const phaseSummary = lane => CLIP_CHOICE_PHASES.map(phase => `${PHASE_LABELS[phase]}: ${MODE_LABELS[phaseModeOf(lane, phase)] ?? phaseModeOf(lane, phase)}`).join(' · ');

/** Scenens sida i Admin, där klippvalet ändras (samma adress som scene-edit.mjs sceneHref). */
export const clipChoiceHref = laneId => `${ADMIN_BASE}/scenes/${encodeURIComponent(laneId)}`;
