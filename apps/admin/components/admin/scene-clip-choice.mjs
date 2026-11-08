// Klippval på scenens sida: hur spelet väljer dealerns klipp, för alla spelbord som använder scenen. Fältet är scenens
// `lane.openclaw` (studio-model.mjs OPENCLAW_MODES, kontraktet i presentation-layers.mjs), samma som gamla Admins
// rullistor under Avancerat: automatik. Ett val sätter de fyra klippfaserna på en gång; Mer visar varje fas för sig, Av
// och Bildgranskning (probe; scenens eget `lane.probe` när det finns). Sparas med scenens Spara (projektutkastet) och når
// spelet när spelbordet publiceras. Orden och läsningen ligger i scene-clip-choice-words.mjs.
import { LANE_PROBE_MODES, OPENCLAW_MODES, OPENCLAW_PHASES } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { CLIP_CHOICE_PHASES, CLIP_CHOICES, CLIP_PHASES, MODE_LABELS } from './scene-clip-choice-words.mjs';

export * from './scene-clip-choice-words.mjs';

const choiceIds = new Set(CLIP_CHOICES.map(row => row.id));
const hasProbeObject = lane => Boolean(lane?.probe && typeof lane.probe === 'object');
// Projektet kräver alla fem faser i lane.openclaw (studio-model.mjs OPENCLAW_PHASES). En fas som saknas är av, som i
// spelmotorn (phaseModeOf), så en scen utan openclaw-objekt får av i faserna som inte skrivs.
const phasesOf = lane => ({ ...Object.fromEntries(OPENCLAW_PHASES.map(phase => [phase, 'off'])), ...lane?.openclaw });

/** Scenen med ett av de fyra lägena i alla fyra klippfaser. Bildgranskning står kvar. Ett okänt läge ändrar inget. */
export function withClipChoice(lane, mode) {
  if (!choiceIds.has(mode)) return lane;
  const next = structuredClone(lane);
  next.openclaw = { ...phasesOf(next), ...Object.fromEntries(CLIP_CHOICE_PHASES.map(phase => [phase, mode])) };
  return next;
}

/**
 * Valen för en fas i Mer: [id, namn]. Bildgranskning har Av, skugga och styr (LANE_PROBE_MODES); utan scenens eget
 * probe-objekt står ett sparat annat läge kvar så att det syns.
 */
export function phaseOptions(phase, current, lane) {
  const ids = phase === 'probe' ? [...LANE_PROBE_MODES] : [...OPENCLAW_MODES];
  if (current && OPENCLAW_MODES.has(current) && !ids.includes(current) && !(phase === 'probe' && hasProbeObject(lane))) ids.push(current);
  return ids.map(id => [id, MODE_LABELS[id]]);
}

/**
 * Scenen med en fas ändrad (Mer). De andra faserna står kvar. Bildgranskning skrivs i `lane.probe.mode` när scenen har
 * ett eget probe-objekt (det är då det som gäller), annars i `openclaw.probe`. Ett okänt läge eller en okänd fas ändrar inget.
 */
export function withPhaseMode(lane, phase, mode) {
  if (!CLIP_PHASES.includes(phase) || !OPENCLAW_MODES.has(mode)) return lane;
  if (phase === 'probe' && hasProbeObject(lane)) {
    if (!LANE_PROBE_MODES.includes(mode)) return lane;
    const next = structuredClone(lane);
    next.probe = { ...next.probe, mode };
    return next;
  }
  const next = structuredClone(lane);
  next.openclaw = { ...phasesOf(next), [phase]: mode };
  return next;
}
