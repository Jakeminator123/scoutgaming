// Dealerbyte i en scen: sekvensens klippsökvägar mappas om per fack till den nya dealern. Ren och
// webbläsarsäker; tidslinjen (buildTimeline) läser resultatet som vanligt.
//
//   switchDealerSequence(sequence, fromDealer, toDealer) → { sequence, missingSlots, warning }
//
// Regler per steg med `clip` eller `variant`:
// - Det gamla klippet slås upp hos `fromDealer` (index i facket eller sökväg). Hos `toDealer` väljs
//   ett klipp i samma fack med samma poser (posvarianten base/i/v/iv), standardrollen först; en
//   variant bara om steget uttryckligen var en variant (`variant`, `behaviour: true` eller ett
//   variantklipp). Talfack: samma läge (tal eller tyst gest) och samma tagning i ordningen när det går.
// - `clip` och `variant` skrivs om till den nya dealerns klippsökväg. Steg utan dem lämnas orörda.
// - Ett fack som saknas hos nya dealern lämnas orört (tidslinjen faller tillbaka som förut) och
//   samlas i en enda varning, inte en per steg.
import { clipPoses, clipMode } from './slots.mjs';
import { clipRole } from './timeline.mjs';

const hasValue = value => value !== undefined && value !== null;
const slotRows = (dealer, slot) => (dealer?.clips ?? []).filter(clip => clip?.slot === slot);
const byRef = (clips, ref) => typeof ref === 'string' ? clips.find(clip => clip.path === ref)
  : Number.isInteger(ref) && ref >= 0 ? clips[ref] : undefined;
const samePoses = (a, b) => { const p = clipPoses(a), q = clipPoses(b); return Boolean(p && q && p.start === q.start && p.end === q.end) || (!p && !q); };

/** Det gamla stegets klipp hos dealern det skrevs för: `clip` först, sedan `variant` bland fackets varianter. */
function oldClip(entry, clips) {
  if (hasValue(entry.clip)) { const clip = byRef(clips, entry.clip); if (clip) return clip; }
  if (hasValue(entry.variant)) return byRef(clips.filter(clip => clipRole(clip) === 'variant'), entry.variant);
  return undefined;
}

/** Bästa klippet hos nya dealern: samma poser, önskad roll, samma läge, samma plats i ordningen. */
function match(old, oldClips, newClips, wantVariant) {
  const role = wantVariant ? 'variant' : 'standard';
  const peers = clips => clips.filter(clip => clipRole(clip) === clipRole(old) && samePoses(clip, old) && clipMode(clip) === clipMode(old));
  const ordinal = peers(oldClips).indexOf(old);
  let top = null, topScore = -Infinity;
  for (const clip of newClips) {
    const score = (samePoses(clip, old) ? 8 : 0) + (clipRole(clip) === role ? 4 : 0) + (clipMode(clip) === clipMode(old) ? 2 : 0)
      + (ordinal >= 0 && peers(newClips).indexOf(clip) === ordinal ? 1 : 0);
    if (score > topScore) { top = clip; topScore = score; }
  }
  return top;
}

const dealerName = dealer => dealer?.label ?? dealer?.id ?? 'nya dealern';

/**
 * Mappar om scenens sekvens från `fromDealer` till `toDealer` per fack.
 * @returns {{ sequence: object[], missingSlots: string[], warning: { code: string, index: null, slot: null, message: string } | null }}
 */
export function switchDealerSequence(sequence, fromDealer, toDealer) {
  const steps = Array.isArray(sequence) ? sequence : [];
  if (!toDealer || !Array.isArray(toDealer.clips) || fromDealer?.id === toDealer.id) return { sequence: steps, missingSlots: [], warning: null };
  const missing = new Set();
  const next = steps.map(entry => {
    if (!entry || typeof entry.slot !== 'string') return entry;
    const newClips = slotRows(toDealer, entry.slot);
    if (!newClips.length) { missing.add(entry.slot); return entry; }
    if (!hasValue(entry.clip) && !hasValue(entry.variant)) return entry;
    const oldClips = slotRows(fromDealer, entry.slot), old = oldClip(entry, oldClips);
    const wantVariant = hasValue(entry.variant) || entry.behaviour === true || (old ? clipRole(old) === 'variant' : false);
    // Okänt gammalt klipp: välj ändå i rätt roll, så att tidslinjen inte letar efter en främmande sökväg.
    const chosen = old ? match(old, oldClips, newClips, wantVariant)
      : newClips.find(clip => clipRole(clip) === (wantVariant ? 'variant' : 'standard')) ?? newClips[0];
    const out = { ...entry };
    if (hasValue(entry.clip)) out.clip = chosen.path;
    if (hasValue(entry.variant)) { if (clipRole(chosen) === 'variant') out.variant = chosen.path; else delete out.variant; }
    return out;
  });
  const missingSlots = [...missing];
  const warning = missingSlots.length ? {
    code: 'dealer-switch-missing', index: null, slot: null,
    message: `Dealern byttes: ${missingSlots.length} fack saknas hos ${dealerName(toDealer)}: ${missingSlots.join(', ')}. Stegen hoppas över.`,
  } : null;
  return { sequence: next, missingSlots, warning };
}
