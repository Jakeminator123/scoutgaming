/** Panorering: an optional, exact part of a version 3 background profile (`experience.pan`).
 * Absent means no panning and no zoom; the normalizer never adds it to a profile that lacks it.
 * Geometry and the look itself live in compositor/geometry.js and runtime/background-pan.mjs. */
import { SCENE_STANDARD } from './scene-standard.mjs';
// Zoom sets how far the picture can move: 1.2 gives 9 % of the width on a computer, 1.14 gave 6 %.
// depth (v56, optional): the share of the background's move the table, dealer, details and cards follow (2.5D parallax);
// without it they follow all the way, as before v56. New pans start from the scene standard's 0.6.
export const BACKGROUND_PAN_DEFAULTS = SCENE_STANDARD.pan;
export const BACKGROUND_PAN_LIMITS = Object.freeze({
  rangeDesktop: Object.freeze([0, .2]), rangeMobile: Object.freeze([0, .8]), recenterMs: Object.freeze([1000, 30000]), zoom: Object.freeze([1, 1.3]),
  depth: Object.freeze([0, 1]),
});
const KEYS = Object.freeze(['enabled', 'rangeDesktop', 'rangeMobile', 'recenterMs', 'zoom']);
const check = (ok, message) => { if (!ok) throw new TypeError(message); };
const number = (n, [low, high]) => typeof n === 'number' && Number.isFinite(n) && n >= low && n <= high;

export function normalizeBackgroundPan(value) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === [...KEYS, ...(Object.hasOwn(value, 'depth') ? ['depth'] : [])].sort().join(','),
  'Panoreringen behöver på/av, räckvidd för dator och mobil, återcentrering och zoom.');
  check(typeof value.enabled === 'boolean', 'Panoreringen behöver ett tydligt på/av-val.');
  check(number(value.rangeDesktop, BACKGROUND_PAN_LIMITS.rangeDesktop), 'Räckvidden på dator ska vara 0–20 % av bredden.');
  check(number(value.rangeMobile, BACKGROUND_PAN_LIMITS.rangeMobile), 'Räckvidden i mobil ska vara 0–80 % av bredden.');
  check(Number.isInteger(value.recenterMs) && (value.recenterMs === 0 || number(value.recenterMs, BACKGROUND_PAN_LIMITS.recenterMs)),
    'Återcentreringen ska vara 0 eller 1–30 sekunder.');
  check(number(value.zoom, BACKGROUND_PAN_LIMITS.zoom), 'Panoreringens zoom ska vara 1–1,3.');
  if (Object.hasOwn(value, 'depth')) check(number(value.depth, BACKGROUND_PAN_LIMITS.depth), 'Bordets djup i panoreringen ska vara 0–1.');
  return { enabled: value.enabled, rangeDesktop: value.rangeDesktop, rangeMobile: value.rangeMobile, recenterMs: value.recenterMs, zoom: value.zoom,
    ...(Object.hasOwn(value, 'depth') ? { depth: value.depth } : {}) };
}

/** The pan that applies where `backgroundId` is drawn: an enabled pan of the experience bound to exactly that background. */
export function activeBackgroundPan(experience, backgroundId = experience?.backgroundId) {
  const pan = experience && experience.backgroundId === backgroundId ? experience.profile?.experience?.pan : undefined;
  return pan?.enabled ? pan : null;
}

/** Admin's three fields (percent and seconds) for a pan, or for a profile without one. */
export function backgroundPanFields(pan) {
  const value = pan ?? { ...BACKGROUND_PAN_DEFAULTS, enabled: false };
  const percent = n => Math.round(n * 1000) / 10;
  return { enabled: value.enabled, desktopPercent: percent(value.rangeDesktop), mobilePercent: percent(value.rangeMobile),
    recenterSeconds: value.recenterMs / 1000, zoom: value.zoom };
}

/** The pan for edited fields. Turning it on the first time starts from the defaults (depth included); zoom and depth are
 * kept, not edited, so a pan saved before v56 stays without depth. */
export function backgroundPanFromFields(previous, fields) {
  const base = previous ?? BACKGROUND_PAN_DEFAULTS;
  const next = { ...base, ...('enabled' in fields ? { enabled: Boolean(fields.enabled) } : {}) };
  if ('desktopPercent' in fields) next.rangeDesktop = Math.round(fields.desktopPercent * 10) / 1000;
  if ('mobilePercent' in fields) next.rangeMobile = Math.round(fields.mobilePercent * 10) / 1000;
  if ('recenterSeconds' in fields) next.recenterMs = Math.round(fields.recenterSeconds * 1000);
  return normalizeBackgroundPan(next);
}
