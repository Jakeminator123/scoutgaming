/** Metadata for one exact background asset. This module neither stores assets nor approves them. */
import { normalizeMask, normalizeTrigger, normalizeExperience } from './background-scene-experience.mjs';
export const BACKGROUND_ANIMATION_PROFILE_VERSION = 3;
export const BACKGROUND_ANIMATION_EFFECTS = Object.freeze([
  { kind: 'light-glow', label: 'Mjukt ljus', maxIntensity: .3, intensity: .18, cycleSeconds: 12, minCycle: 6, maxCycle: 60, needsClip: false },
  { kind: 'light-variation', label: 'Lugn ljusvariation', maxIntensity: .25, intensity: .12, cycleSeconds: 16, minCycle: 8, maxCycle: 90, needsClip: false },
  { kind: 'dust', label: 'Svävande damm', maxIntensity: .4, intensity: .22, cycleSeconds: 28, minCycle: 12, maxCycle: 90, needsClip: false },
  { kind: 'motion-clip', label: 'Egen rörelse · videoklipp', maxIntensity: 1, intensity: 1, cycleSeconds: 20, minCycle: 8, maxCycle: 120, needsClip: true },
  { kind: 'daylight', label: 'Dag → skymning → natt', maxIntensity: 1, intensity: 1, cycleSeconds: 120, minCycle: 10, maxCycle: 86400, needsClip: false },
].map(Object.freeze));
const catalog = new Map(BACKGROUND_ANIMATION_EFFECTS.map(effect => [effect.kind, effect]));
const sha = /^[a-f0-9]{64}$/;
const identifier = /^[a-z0-9][a-z0-9-]{0,63}$/;
const assert = (condition, message) => { if (!condition) throw new TypeError(message); };
const number = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
const bounded = (value, min, max, message) => { assert(number(value, min, max), message); return value; };

function sourceIdentity(value) {
  assert(value && text(value.assetVersion, 128) && sha.test(value.sha256), 'Bakgrunden behöver versions-id och exakt SHA256.');
  assert(Number.isInteger(value.width) && Number.isInteger(value.height) && number(value.width, 1, 16384) && number(value.height, 1, 16384), 'Bakgrundens uppmätta bildstorlek saknas.');
  return { assetVersion: value.assetVersion.trim(), sha256: value.sha256, width: value.width, height: value.height };
}

function rectangle(value) {
  assert(Array.isArray(value) && value.length === 4 && value.every(n => number(n, 0, 1)), 'En zon behöver x, y, bredd och höjd mellan 0 och 1.');
  const [x, y, width, height] = value;
  assert(width >= .01 && height >= .01 && x + width <= 1 + 1e-9 && y + height <= 1 + 1e-9, 'Zonen måste ligga helt i bilden och vara minst en procent stor.');
  return [...value];
}

function clipIdentity(value) {
  if (value == null) return null;
  assert(sha.test(value.sha256) && sha.test(value.backgroundSha256) && value.name === `${value.sha256}.mp4`, 'Klippet behöver ett innehållsadresserat MP4-filnamn, egen SHA256 och bakgrundens SHA256.');
  assert(Number.isInteger(value.width) && Number.isInteger(value.height) && number(value.width, 1, 16384) && number(value.height, 1, 16384), 'Klippets uppmätta bildstorlek saknas.');
  return {
    name: value.name, sha256: value.sha256, backgroundSha256: value.backgroundSha256,
    width: value.width, height: value.height,
    fps: bounded(value.fps, 1, 120, 'Klippets uppmätta bildfrekvens saknas.'),
    durationMs: bounded(value.durationMs, 100, 60000, 'Klippet behöver uppmätt längd, högst 60 sekunder.'),
    zoneRect: rectangle(value.zoneRect),
  };
}

/** All fields are whitelisted. In particular, a writable profile cannot carry an approval. */
export function normalizeBackgroundAnimationProfile(value) {
  assert([1, 2, 3].includes(value?.schemaVersion), 'Okänd version av bakgrundens animationsprofil.');
  const v2 = value.schemaVersion >= 2, v3 = value.schemaVersion === 3;
  const source = sourceIdentity(value.source);
  assert(Array.isArray(value.zones) && value.zones.length <= 12, 'Högst tolv namngivna zoner.');
  const zoneIds = new Set();
  const zones = value.zones.map(zone => {
    assert(zone && identifier.test(zone.id) && !zoneIds.has(zone.id) && text(zone.label, 60), 'Varje zon behöver unikt id och ett namn.');
    zoneIds.add(zone.id);
    const rect = rectangle(zone.rect), [x, y, width, height] = rect;
    const anchor = zone.anchor ?? [x + width / 2, y + height / 2];
    assert(Array.isArray(anchor) && anchor.length === 2 && number(anchor[0], x, x + width + 1e-9) && number(anchor[1], y, y + height + 1e-9), 'Zonens ankare måste ligga i zonen.');
    assert(!v3 || zone.description == null || typeof zone.description === 'string' && zone.description.length <= 2000, 'Händelsebeskrivningen får vara högst 2000 tecken.');
    return { id: zone.id, label: zone.label.trim(), rect, anchor: [...anchor], ...(v2 ? { mask: normalizeMask(zone.mask) } : {}), ...(v3 ? { description: zone.description?.trim() ?? '' } : {}) };
  });
  assert(Array.isArray(value.effects) && value.effects.length <= 12, 'Högst tolv effekter.');
  const effectIds = new Set(), assigned = new Set();
  const effects = value.effects.map(effect => {
    const definition = catalog.get(effect?.kind);
    assert(v2 || effect?.kind !== 'daylight', 'Utomhusljus behöver profilversion 2.');
    assert(definition && identifier.test(effect.id) && !effectIds.has(effect.id) && zoneIds.has(effect.zoneId) && !assigned.has(effect.zoneId), 'Varje effekt behöver ett unikt id och en egen befintlig zon.');
    effectIds.add(effect.id); assigned.add(effect.zoneId);
    assert(typeof effect.enabled === 'boolean', 'Effekten behöver ett tydligt på/av-val.');
    assert(/^#[a-f0-9]{6}$/i.test(effect.color), 'Välj en giltig ljusfärg.');
    assert(!definition.needsClip || effect.intensity === 1, 'Ett videoklipps intensitet ska vara 1 så att klippet återges utan genomskinliga rörelsespår.');
    return {
      id: effect.id, zoneId: effect.zoneId, kind: effect.kind, enabled: effect.enabled,
      intensity: bounded(effect.intensity, 0, definition.maxIntensity, 'Effektens intensitet överskrider den tillåtna gränsen.'),
      cycleSeconds: bounded(effect.cycleSeconds, definition.minCycle, definition.maxCycle, 'Effektens rytm ligger utanför den tillåtna gränsen.'),
      color: effect.color.toLowerCase(), clip: definition.needsClip ? clipIdentity(effect.clip) : null,
      ...(v2 ? { trigger: normalizeTrigger(effect.trigger, effect.kind, v3) } : {}),
    };
  });
  assert(['balanced', 'high'].includes(value.quality?.target), 'Välj balanserat eller högt kvalitetsmål.');
  assert(typeof value.playback?.enabled === 'boolean', 'Profilen behöver ett tydligt på/av-val.');
  return { schemaVersion: value.schemaVersion, source, quality: { target: value.quality.target }, playback: { enabled: value.playback.enabled }, zones, effects, ...(v2 ? { experience: normalizeExperience(value.experience, source, v3) } : {}) };
}

export function createBackgroundAnimationProfile(source, { qualityTarget = 'high' } = {}) {
  return normalizeBackgroundAnimationProfile({ schemaVersion: 1, source, quality: { target: qualityTarget }, playback: { enabled: true }, zones: [], effects: [] });
}

export function createBackgroundAnimationEffect(kind, zoneId, id = zoneId) {
  const definition = catalog.get(kind);
  assert(definition && identifier.test(zoneId) && identifier.test(id), 'Välj en känd effekt och giltig zon.');
  return { id, zoneId, kind, enabled: true, intensity: definition.intensity, cycleSeconds: definition.cycleSeconds, color: '#ffd8a1', clip: null };
}

const sameSource = (left, right) => ['assetVersion', 'sha256', 'width', 'height'].every(key => left[key] === right[key]);

/** Null means legacy, not an instruction to add the booth's effects to another photograph. */
export function resolveBackgroundAnimationProfile(value, currentSource, { active = true, paused = false, reducedMotion = false } = {}) {
  if (value == null) return { status: 'legacy', profile: null, effects: [], motionAllowed: false, warnings: [] };
  let profile, source;
  try { profile = normalizeBackgroundAnimationProfile(value); source = sourceIdentity(currentSource); }
  catch (error) { return { status: 'invalid', profile: null, effects: [], motionAllowed: false, warnings: [error.message] }; }
  if (!sameSource(profile.source, source)) return { status: 'source-mismatch', profile, effects: [], motionAllowed: false, warnings: ['Bakgrundens bytes eller version har ändrats. Zonplacering och animation behöver granskas på den nya bilden.'] };
  const motionAllowed = active && !paused && !reducedMotion && profile.playback.enabled;
  const warnings = profile.quality.target === 'high' && (source.width < 1920 || source.height < 1080)
    ? ['Bilden är mindre än målet 1920 × 1080. Förstoring bevisar inte mer bilddetalj.'] : [];
  const effects = profile.effects.map(effect => {
    const zone = profile.zones.find(item => item.id === effect.zoneId);
    let status = effect.kind === 'daylight' && !zone.mask ? 'missing-mask' : 'ready';
    if (effect.kind === 'motion-clip') {
      if (!effect.clip) status = 'missing-clip';
      else if (effect.clip.backgroundSha256 !== source.sha256) status = 'clip-source-mismatch';
      else if (effect.clip.zoneRect.some((n, index) => Math.abs(n - zone.rect[index]) > 1e-9)) status = 'clip-zone-mismatch';
      else if (Math.abs((effect.clip.width / effect.clip.height) / (zone.rect[2] * source.width / (zone.rect[3] * source.height)) - 1) > .02) status = 'clip-aspect-mismatch';
    }
    return { effect, zone, status, visible: effect.enabled && profile.playback.enabled && status === 'ready' && !(reducedMotion && ['dust', 'motion-clip'].includes(effect.kind)) };
  });
  return { status: 'ready', profile, effects, motionAllowed, warnings };
}

/** The server may SHA256 this key for a separate, authorized review record. Never accept client approval fields. */
export function backgroundAnimationReviewKey(value) {
  return JSON.stringify(normalizeBackgroundAnimationProfile(value));
}

export function exportBackgroundAnimationMetadata(value, currentSource) {
  const state = resolveBackgroundAnimationProfile(value, currentSource);
  assert(state.status === 'ready', state.warnings[0] ?? 'Ingen animationsprofil att exportera.');
  return { backgroundAnimationProfile: state.profile };
}
