/** Pure schema and playback decisions. No timers, storage, uploads or implied approval. */
import { normalizeSceneSchedule } from './background-scene-schedule.mjs';
import { normalizeBackgroundPan } from './background-pan.mjs';
const check = (ok, message) => { if (!ok) throw new TypeError(message); };
const number = (n, low, high) => typeof n === 'number' && Number.isFinite(n) && n >= low && n <= high;
const id = /^[a-z0-9][a-z0-9-]{0,63}$/;
const sha = /^[a-f0-9]{64}$/;
export function normalizeMask(value) {
  if (value == null) return null;
  check(Array.isArray(value.polygons) && value.polygons.length > 0 && value.polygons.length <= 12, 'Masken behöver 1–12 glasytor eller objektytor.');
  const polygons = value.polygons.map(points => {
    check(Array.isArray(points) && points.length >= 3 && points.length <= 40, 'Varje maskyta behöver 3–40 punkter.');
    check(points.every(p => Array.isArray(p) && p.length === 2 && p.every(n => number(n, 0, 1))), 'Maskpunkter ska ligga inom zonen.');
    const area = points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0);
    check(Math.abs(area) > .0001, 'Maskytan är för liten.');
    return points.map(p => [...p]);
  });
  return { polygons };
}
export function normalizeTrigger(value, kind, scheduled = false) {
  const trigger = value ?? { mode: kind === 'daylight' ? 'timeline' : 'loop', initialOn: true };
  check(['loop', 'toggle', 'once', 'timeline', ...(scheduled ? ['schedule'] : [])].includes(trigger.mode) && typeof trigger.initialOn === 'boolean', 'Välj slinga, av/på, engångshändelse eller tidsförlopp. Automatik behöver profilversion 3.');
  check((kind === 'daylight') === (trigger.mode === 'timeline'), 'Utomhusljus använder tidsförlopp; andra effekter använder slinga eller klick.');
  return { mode: trigger.mode, initialOn: trigger.initialOn, ...(trigger.mode === 'schedule' ? { schedule: normalizeSceneSchedule(trigger.schedule) } : {}) };
}
export function normalizeExperience(value, source, scheduled = false) {
  const timeline = value?.timeline ?? { durationSeconds: 120, start: 0, autoplay: false, loop: false };
  check(number(timeline.durationSeconds, 10, 86400) && number(timeline.start, 0, 1) && typeof timeline.autoplay === 'boolean' && typeof timeline.loop === 'boolean', 'Tidsförloppet behöver startläge och 10–86400 sekunders längd.');
  const tracks = value?.audio ?? [];
  check(Array.isArray(tracks) && tracks.length <= 4, 'Högst fyra egna ljudspår.');
  const used = new Set();
  const audio = tracks.map(track => {
    check(id.test(track.id) && !used.has(track.id), 'Varje ljudspår behöver ett unikt id.'); used.add(track.id);
    check(typeof track.label === 'string' && track.label.trim().length > 0 && track.label.length <= 60, 'Namnge ljudspåret.');
    check(sha.test(track.sha256) && track.name === `${track.sha256}.wav` && track.backgroundSha256 === source.sha256, 'Ljudspåret behöver WAV-hash och bindning till bakgrunden.');
    check(number(track.durationMs, 100, 600000) && number(track.volume, 0, 1) && typeof track.loop === 'boolean', 'Ljudspårets längd, volym eller slingval är ogiltigt.');
    check(!track.schedule || scheduled, 'Ljudautomatik behöver profilversion 3.');
    check(!track.schedule || !track.loop, 'Schemalagt ljud spelas en gång per tillfälle, utan slinga.');
    return { id: track.id, label: track.label.trim(), name: track.name, sha256: track.sha256, backgroundSha256: track.backgroundSha256, durationMs: track.durationMs, volume: track.volume, loop: track.loop,
      ...(track.schedule ? { schedule: normalizeSceneSchedule(track.schedule) } : {}) };
  });
  // Panorering is version 3 only and stays absent unless the profile sets it (older review keys are unchanged).
  check(value?.pan === undefined || scheduled, 'Panorering behöver profilversion 3.');
  return { timeline: { durationSeconds: timeline.durationSeconds, start: timeline.start, autoplay: timeline.autoplay, loop: timeline.loop }, audio,
    ...(value?.pan !== undefined ? { pan: normalizeBackgroundPan(value.pan) } : {}) };
}
export function advanceTimeline(position, elapsedSeconds, timeline, running) {
  if (!running) return position;
  const next = position + Math.max(0, elapsedSeconds) / timeline.durationSeconds;
  return timeline.loop ? next % 1 : Math.min(1, next);
}
export function triggerEffect(state, effect, nowMs) {
  if (!effect.enabled) return state;
  const mode = effect.trigger?.mode ?? 'loop';
  if (mode === 'toggle') return { ...state, on: !state.on };
  if (mode === 'once' || mode === 'schedule') return state.untilMs > nowMs ? state : { on: true, untilMs: nowMs + (effect.clip?.durationMs ?? effect.cycleSeconds * 1000), sequence: (state.sequence ?? 0) + 1 };
  return state;
}
export function effectIsOn(effect, state, nowMs) {
  if (!effect.enabled) return false;
  const mode = effect.trigger?.mode ?? 'loop';
  if (mode === 'once' || mode === 'schedule') return (state?.untilMs ?? 0) > nowMs;
  if (mode === 'toggle') return state?.on ?? effect.trigger.initialOn;
  return true;
}
export function daylightAt(position) {
  const t = Math.max(0, Math.min(1, position));
  const fade=Math.max(0,Math.min(1,(t-.3)/.6)),warm=[181,102,50],night=[8,21,44];
  const color='#'+warm.map((n,i)=>Math.round(n+(night[i]-n)*fade).toString(16).padStart(2,'0')).join('');
  return { opacity: .82 * t, color, label: t < .33 ? 'Dag' : t < .72 ? 'Skymning' : 'Natt' };
}
