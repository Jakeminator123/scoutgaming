// Klippval på scenens sida: hur spelet väljer dealerns klipp, för alla spelbord som använder scenen. Fältet är scenens
// `lane.openclaw` (studio-model.mjs OPENCLAW_MODES, kontraktet i presentation-layers.mjs), samma som gamla Admins
// rullistor under Avancerat: automatik. Ett val sätter de fyra klippfaserna på en gång; Mer visar varje fas för sig, Av
// och Bildgranskning (probe). Sparas med scenens Spara (projektutkastet) och når spelet när spelbordet publiceras.
// Partnerportalens Dealer-flik läser namnet härifrån, så modulen importerar inte projektmodellen.

// Samma lägen som studio-model.mjs OPENCLAW_MODES och, för Bildgranskning, LANE_PROBE_MODES (provet jämför dem).
const MODES = Object.freeze(['off', 'rules', 'random', 'shadow', 'active']);
const PROBE_MODES = Object.freeze(['off', 'shadow', 'active']);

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

const choiceIds = new Set(CLIP_CHOICES.map(row => row.id));
// Ett saknat läge är av, som i spelmotorn (engine-signals.json selection.source).
const modeOf = (lane, phase) => lane?.openclaw?.[phase] ?? 'off';

/** Scenens klippval: ett av de fyra lägena, `off` när alla fyra faser är av, eller `mixed` när faserna skiljer sig åt. */
export function clipChoiceOf(lane) {
  const modes = new Set(CLIP_CHOICE_PHASES.map(phase => modeOf(lane, phase)));
  return modes.size === 1 ? [...modes][0] : MIXED;
}

/** Valets namn: Automatiskt, Slump, OpenClaw skugga, OpenClaw styr, Av eller Blandat. */
export const clipChoiceLabel = choice => choice === MIXED ? 'Blandat' : MODE_LABELS[choice] ?? 'Blandat';

/** Scenen med ett av de fyra lägena i alla fyra klippfaser. Bildgranskning står kvar. Ett okänt läge ändrar inget. */
export function withClipChoice(lane, mode) {
  if (!choiceIds.has(mode)) return lane;
  const next = structuredClone(lane);
  next.openclaw = { ...next.openclaw, ...Object.fromEntries(CLIP_CHOICE_PHASES.map(phase => [phase, mode])) };
  return next;
}

/** Valen för en fas i Mer: [id, namn]. Bildgranskning har Av, skugga och styr; ett sparat annat läge står kvar. */
export function phaseOptions(phase, current) {
  const ids = phase === 'probe' ? [...PROBE_MODES] : [...MODES];
  if (current && MODES.includes(current) && !ids.includes(current)) ids.push(current);
  return ids.map(id => [id, MODE_LABELS[id]]);
}

/** Scenen med en fas ändrad (Mer). De andra faserna står kvar. Ett okänt läge eller en okänd fas ändrar inget. */
export function withPhaseMode(lane, phase, mode) {
  if (!CLIP_PHASES.includes(phase) || !MODES.includes(mode)) return lane;
  const next = structuredClone(lane);
  next.openclaw = { ...next.openclaw, [phase]: mode };
  return next;
}

/** Faserna som en rad, till exempel "Vila: Automatiskt · Giv: OpenClaw styr", för Blandat. */
export const phaseSummary = lane => CLIP_CHOICE_PHASES.map(phase => `${PHASE_LABELS[phase]}: ${MODE_LABELS[modeOf(lane, phase)] ?? modeOf(lane, phase)}`).join(' · ');
