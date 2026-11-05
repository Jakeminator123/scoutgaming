// Scenens klocka. Allt som rör sig härleds ur en tid i ms: händelsernas förlopp, stolens svaj,
// projektorns våg, skivans varv och 3D-rummets shadertid. Samma tid ger alltid samma bild.
import { LOUNGE_EVENTS, PACE_GAPS, cleanEventIds, eventById, nextAmbientEvent } from './events.mjs';
import { smooth } from './motion.mjs';

/** Liten deterministisk slumpgenerator (mulberry32). */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hashSeed(text) {
  let h = 2166136261;
  for (const char of String(text)) { h ^= char.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Automatikens schema: Palmas påse och tempo, dragna med ett frö. Första händelsen börjar efter
 * `firstAtMs` (förval 1 s, så att även korta exporter visar rörelse), därefter Palmas pauser. */
export function buildEventSchedule({ ids, pace = 'calm', seed = 1, durationMs = 60000, firstAtMs = 1000 } = {}) {
  const allowed = cleanEventIds(ids ?? LOUNGE_EVENTS.map(event => event.id));
  if (!allowed.length || !(durationMs > 0)) return [];
  const random = seededRandom(seed), [low, high] = PACE_GAPS[pace] ?? PACE_GAPS.calm;
  const schedule = [];
  let at = firstAtMs, bag = [], last = '', run = 0;
  while (at < durationMs && schedule.length < 10000) {
    const next = nextAmbientEvent(allowed, bag, last, random);
    bag = next.remaining;
    if (!next.id) break;
    const entry = eventById(next.id);
    schedule.push({ id: entry.id, kind: entry.kind, startMs: at, durationMs: entry.durationMs, seed: ++run });
    last = entry.id;
    at += entry.durationMs + low + (high - low) * random();
  }
  return schedule;
}

/** En manuellt startad händelse (Prova en händelse) läggs in i schemat vid en tid. */
export function withManualEvent(schedule, id, startMs, seed) {
  const entry = eventById(id);
  if (!entry) return schedule;
  const manual = { id, kind: entry.kind, startMs, durationMs: entry.durationMs, seed, manual: true };
  // En manuell händelse avbryter den som pågår, som i Palma.
  return [...schedule.filter(item => item.startMs + item.durationMs <= startMs || item.startMs >= startMs + entry.durationMs), manual]
    .sort((a, b) => a.startMs - b.startMs);
}

/** Händelsen vid en tid: {id, kind, progress 0–1, seed} eller null. */
export function eventAt(schedule, ms) {
  let found = null;
  for (const item of schedule) {
    if (item.startMs > ms) break;
    if (ms < item.startMs + item.durationMs) found = item;
  }
  return found ? { id: found.id, kind: found.kind, seed: found.seed, progress: Math.min(1, Math.max(0, (ms - found.startMs) / found.durationMs)) } : null;
}

/** Klockans visare: varje avslutad klockhändelse flyttar den sex grader (Palma). */
export function clockAngle(schedule, ms) {
  let angle = 0;
  for (const item of schedule) {
    if (item.kind !== 'clock' || item.startMs > ms) continue;
    const p = Math.min(1, (ms - item.startMs) / item.durationMs);
    angle += smooth(p) * 6;
  }
  return angle % 360;
}

const SWING_MS = 3600;
const latestSwing = (swings, ms) => {
  let start = null;
  for (const at of swings ?? []) if (at <= ms && ms - at < SWING_MS && (start === null || at > start)) start = at;
  return start;
};
/** Fotots stolsgungning (Palmas keyframes 0 %, 28 % −0,7°, 65 % +0,45°, 100 %, ease-in-out). */
export function chairSwayDegrees(swings, ms) {
  const start = latestSwing(swings, ms);
  if (start === null) return 0;
  const p = (ms - start) / SWING_MS, keys = [[0, 0], [.28, -.7], [.65, .45], [1, 0]];
  for (let i = 1; i < keys.length; i++) {
    const [p0, v0] = keys[i - 1], [p1, v1] = keys[i];
    if (p <= p1) return v0 + (v1 - v0) * smooth((p - p0) / (p1 - p0));
  }
  return 0;
}
/** 3D-stolens snurr: ett varv på 3,6 s med utmattning (1 − (1 − p)³), viloläge 0,6 rad. */
export function chairSpinAngle(swings, ms) {
  const start = latestSwing(swings, ms);
  if (start === null) return .6;
  const p = (ms - start) / SWING_MS;
  return .6 + (1 - Math.pow(1 - p, 3)) * Math.PI * 2;
}
export const chairMoving = (swings, ms) => latestSwing(swings, ms) !== null;

/** Projektorns våg i fotot: en full bredd på 12 s. */
export const projectorPhase = ms => ((ms % 12000) + 12000) % 12000 / 12000;
/** Skivspelaren i 3D: 2,4 rad/s medan musiken är på. */
export const recordAngle = (ms, musicOn) => musicOn ? ms / 1000 * 2.4 : 0;

export const DEFAULT_INTERACTIVE = Object.freeze({ lampOn: true, musicOn: false, projectorOn: false, curtainsOpen: false, neon: 0, chairSwings: Object.freeze([]) });
export function interactiveState(value) {
  const v = value ?? {};
  return {
    lampOn: v.lampOn !== false, musicOn: v.musicOn === true, projectorOn: v.projectorOn === true, curtainsOpen: v.curtainsOpen === true,
    neon: Number.isSafeInteger(v.neon) ? ((v.neon % 3) + 3) % 3 : 0,
    chairSwings: Array.isArray(v.chairSwings) ? v.chairSwings.filter(Number.isFinite) : [],
  };
}

/** Behöver scenen nya bilder vid den här tiden (live)? Annars står allt still och inget ritas om. */
export function sceneIsMoving(schedule, interactive, ms) {
  return Boolean(eventAt(schedule, ms) || interactive.projectorOn || interactive.musicOn || chairMoving(interactive.chairSwings, ms));
}
