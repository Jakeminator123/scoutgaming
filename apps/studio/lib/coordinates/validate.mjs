// Validering av koordinatfilerna (README §6). Webbläsarsäker: inga fs-anrop här.
// Bakgrunder följer Palmas rumskontrakt, bord Palmas bordsgeometri, och dealer och scen
// README:s scheman. Okända extrafält tillåts (framåtkompatibelt), kända fält kontrolleras strikt.
import { validateFrame, validateRoomAnchors, missingAnchorsForKind } from './room-contract.mjs';
import { validateTableDefinition } from './table-geometry.mjs';
import { validateDealerSourceFit } from '../../../../packages/presentation/contracts/dealer-source-fit.mjs';
import { normalizeBackgroundPan } from '../../../../packages/presentation/contracts/background-pan.mjs';
import { EVENT_IDS, eventById, PACE_GAPS } from '../../scene/events.mjs';
// Klippets roll i facket (klippkartans role); utan fält är klippet standard. En källa: tidslinjen.
import { CLIP_ROLES } from '../clipmap/timeline.mjs';
export { CLIP_ROLES };

export const KINDS = Object.freeze({ background: 'backgrounds', table: 'tables', chair: 'chairs', dealer: 'dealers', scene: 'scenes' });
export const KIND_NAMES = Object.freeze(Object.keys(KINDS));
/** Gemener, siffror och bindestreck; börjar och slutar med bokstav eller siffra. */
export const ID_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
export const SHA256_PATTERN = /^[0-9a-f]{64}$/;
export const SOURCE_PATTERN = /^([a-z][a-z0-9-]{0,31}):(.+)$/;
/** Klippkartans fack, eventId/situation (README §5), t.ex. idle.ready/ eller deal.player.left/box0-1. */
export const SLOT_PATTERN = /^[a-z][a-z0-9-]*(?:\.[A-Za-z0-9_-]+)*(?:\/[A-Za-z0-9._-]*)?$/;
const MEDIA_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._@+-]*$/;

const fail = message => { throw Object.assign(new Error(message), { statusCode: 422 }); };
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = Number.isFinite;

/** 'tables' eller 'table' → 'table'. Okänt → null. */
export function kindFromSegment(segment) {
  if (typeof segment !== 'string') return null;
  if (Object.hasOwn(KINDS, segment)) return segment;
  return KIND_NAMES.find(kind => KINDS[kind] === segment) ?? null;
}
export function isValidId(id) { return typeof id === 'string' && ID_PATTERN.test(id); }

/** Sökväg relativ till workspace/media/: framåtsnedstreck, inga tomma, dolda eller '..'-delar. */
export function isSafeMediaPath(path) {
  if (typeof path !== 'string' || !path || path.length > 400 || path.includes('\\') || path.includes('\0')) return false;
  const segments = path.split('/');
  return segments.every(segment => MEDIA_SEGMENT.test(segment) && segment !== '.' && segment !== '..');
}
/** "<rot>:<relativ sökväg>" utan '..' och utan absolut sökväg efter kolon. */
export function parseSource(source) {
  const match = typeof source === 'string' ? SOURCE_PATTERN.exec(source) : null;
  if (!match) return null;
  const [, root, relative] = match;
  if (relative.includes('\\') || relative.includes('\0') || relative.startsWith('/') || /^[A-Za-z]:/.test(relative)) return null;
  if (relative.split('/').some(segment => !segment || segment === '.' || segment === '..')) return null;
  return { root, relative };
}

export function validateMedia(media, name, { dimensions = false, optional = false } = {}) {
  if (media == null && optional) return null;
  if (!plain(media)) fail(`${name}: media saknas`);
  if (!isSafeMediaPath(media.path)) fail(`${name}: ogiltig sökväg i workspace/media`);
  if (!SHA256_PATTERN.test(media.sha256 ?? '')) fail(`${name}: sha256 ska vara 64 hextecken`);
  if (media.source !== undefined && media.source !== null && !parseSource(media.source)) fail(`${name}: ogiltig källa (rot:sökväg)`);
  if (dimensions && !['width', 'height'].every(key => Number.isSafeInteger(media[key]) && media[key] > 0)) fail(`${name}: bredd och höjd krävs`);
  return media;
}

function common(doc, kind) {
  if (!plain(doc)) fail('Filen ska vara ett JSON-objekt');
  if (doc.schemaVersion !== 1) fail('schemaVersion ska vara 1');
  if (doc.kind !== kind) fail(`kind ska vara ${kind}`);
  if (!isValidId(doc.id)) fail('Ogiltigt id');
  if (doc.label !== undefined && typeof doc.label !== 'string') fail('label ska vara text');
}
const idList = (values, name) => {
  if (!Array.isArray(values) || values.some(id => !EVENT_IDS.includes(id))) fail(`${name}: okänd händelse`);
  if (new Set(values).size !== values.length) fail(`${name}: dubblett`);
};

export function validateBackground(doc) {
  common(doc, 'background');
  if (!['image', 'three'].includes(doc.renderer)) fail('renderer ska vara image eller three');
  const frame = validateFrame(doc.frame);
  if (doc.renderer === 'image') validateMedia(doc.media, 'media', { dimensions: false });
  if (doc.renderer === 'three') {
    if (!isValidId(doc.model)) fail('model ska vara rumsmodellens id');
    const room = doc.roomModel;
    if (!plain(room) || room.units !== 'metres' || !plain(room.camera) || !plain(room.objects)) fail('roomModel saknas eller är ofullständig');
    const vector = (value, name) => { if (!Array.isArray(value) || value.length !== 3 || !value.every(finite)) fail(`roomModel: ${name}`); };
    vector(room.camera.position, 'camera.position'); vector(room.camera.target, 'camera.target');
    if (!finite(room.camera.fov) || room.camera.fov <= 0 || room.camera.fov >= 180) fail('roomModel: camera.fov');
    for (const [name, value] of Object.entries(room.objects)) vector(value, `objects.${name}`);
    if (!plain(doc.assets)) fail('assets saknas för 3D-rummet');
    for (const [name, value] of Object.entries(doc.assets)) validateMedia(value, `assets.${name}`);
  }
  validateRoomAnchors(doc.anchors, frame);
  if (doc.events !== undefined) {
    idList(doc.events, 'events');
    if (doc.renderer === 'image') for (const id of doc.events) {
      const missing = missingAnchorsForKind(doc.anchors, eventById(id).kind);
      if (missing.length) fail(`Händelsen ${id} kräver ankarna ${missing.join(', ')}`);
    }
  }
  if (doc.eventLabels !== undefined) {
    if (!plain(doc.eventLabels) || Object.entries(doc.eventLabels).some(([id, label]) => !EVENT_IDS.includes(id) || typeof label !== 'string')) fail('eventLabels: okänd händelse eller text');
  }
  if (doc.camera !== undefined && (!plain(doc.camera) || Object.values(doc.camera).some(value => !finite(value)))) fail('camera ska vara tal');
  if (doc.loop !== undefined && doc.loop !== null) {
    if (doc.renderer !== 'image') fail('loop gäller bara renderer image');
    validateBackgroundLoop(doc.loop);
  }
  // Panorering: exakt spelets experience.pan, så att en exporterad profil kan bära fältet oförändrat.
  if (doc.pan !== undefined) {
    if (doc.renderer !== 'image') fail('pan gäller bara renderer image');
    try { normalizeBackgroundPan(doc.pan); } catch (error) { fail(`pan: ${error.message}`); }
  }
  return doc;
}

/** Bakgrundsloopen: {path, sha256, width, height, fps, frames, durationMs, hasAudio: false}. */
export function validateBackgroundLoop(loop) {
  if (!plain(loop)) fail('loop ska vara ett objekt');
  validateMedia(loop, 'loop', { dimensions: true });
  if (!/\.(mp4|webm)$/i.test(loop.path)) fail('loop: videon ska vara .mp4 eller .webm');
  if (!finite(loop.fps) || loop.fps <= 0 || loop.fps > 120) fail('loop: fps ska vara ett tal över 0 och högst 120');
  if (!Number.isSafeInteger(loop.frames) || loop.frames <= 0) fail('loop: frames ska vara ett positivt heltal');
  if (!finite(loop.durationMs) || loop.durationMs <= 0) fail('loop: durationMs ska vara över 0');
  if (Math.abs(loop.frames * 1000 / loop.fps - loop.durationMs) > 1000 / loop.fps) fail('loop: frames, fps och durationMs stämmer inte överens');
  if (loop.hasAudio !== false) fail('loop: hasAudio ska vara false (bakgrundsloopen spelas utan ljud)');
  return loop;
}

export function validateTable(doc) {
  common(doc, 'table');
  validateMedia(doc.media, 'media', { dimensions: true });
  validateTableDefinition(doc);
  return doc;
}

function chairLayout(value, name) {
  if (!plain(value) || !finite(value.x) || !finite(value.y) || !finite(value.width)
    || value.x < -1 || value.x > 2 || value.y < -1 || value.y > 2 || value.width <= 0 || value.width > 4) fail(`Ogiltig stolslayout: ${name}`);
}
export function validateChair(doc) {
  common(doc, 'chair');
  validateMedia(doc.media, 'media', { dimensions: true });
  if (doc.model !== undefined && doc.model !== null) validateMedia(doc.model, 'model');
  if (!plain(doc.layouts)) fail('layouts saknas');
  chairLayout(doc.layouts.desktop, 'desktop'); chairLayout(doc.layouts.mobile, 'mobile');
  if (doc.transform !== null && doc.transform !== undefined && (!Array.isArray(doc.transform) || doc.transform.length !== 6 || !doc.transform.every(finite))) fail('transform ska vara null eller [a, b, c, d, e, f]');
  if (doc.calibrationId !== null && doc.calibrationId !== undefined && typeof doc.calibrationId !== 'string') fail('calibrationId ska vara null eller text');
  return doc;
}

export function validateDealer(doc) {
  common(doc, 'dealer');
  const plane = doc.plane;
  if (!plain(plane) || !Number.isSafeInteger(plane.width) || !Number.isSafeInteger(plane.height) || plane.width <= 0 || plane.height <= 0
    || !finite(plane.fps) || plane.fps <= 0 || plane.fps > 240) fail('Ogiltigt dealerplan');
  const chroma = doc.chroma;
  if (!plain(chroma) || !/^#[0-9a-fA-F]{6}$/.test(chroma.color ?? '') || !finite(chroma.threshold) || !finite(chroma.softness)
    || chroma.threshold < 0 || chroma.threshold > 1 || chroma.softness < 0 || chroma.softness > 1) fail('Ogiltig grönnyckel');
  const body = doc.body;
  if (!plain(body)) fail('body saknas');
  for (const key of ['crownY', 'handY', 'waistY', 'cropHeight']) if (!finite(body[key]) || body[key] < 0 || body[key] > plane.height) fail(`body.${key} ska ligga i planet`);
  if (!(body.crownY < body.waistY)) fail('body: huvudet ska ligga över midjan');
  if (!plain(doc.card) || !finite(doc.card.width) || !finite(doc.card.height) || doc.card.width <= 0 || doc.card.height <= 0) fail('Ogiltig kortstorlek');
  if (doc.positions !== undefined) {
    if (!plain(doc.positions)) fail('positions ska vara ett objekt');
    for (const [name, value] of Object.entries(doc.positions)) {
      if (!plain(value) || !finite(value.cx) || !finite(value.cy)) fail(`positions.${name} ska ha cx och cy`);
    }
  }
  validateMedia(doc.reference, 'reference', { optional: true });
  if (!Array.isArray(doc.clips)) fail('clips ska vara en lista');
  doc.clips.forEach((clip, index) => {
    const name = `clips[${index}]`;
    if (!plain(clip) || typeof clip.slot !== 'string' || !SLOT_PATTERN.test(clip.slot)) fail(`${name}: ogiltigt fack`);
    validateMedia(clip, name);
    if (clip.frames !== undefined && clip.frames !== null && (!Number.isSafeInteger(clip.frames) || clip.frames <= 0)) fail(`${name}: frames`);
    if (clip.role !== undefined && clip.role !== null && !CLIP_ROLES.includes(clip.role)) fail(`${name}: role ska vara standard eller variant`);
    if (clip.behaviour !== undefined && typeof clip.behaviour !== 'boolean') fail(`${name}: behaviour ska vara sant eller falskt`);
    if (clip.sourceFit !== undefined && clip.sourceFit !== null) {
      try { validateDealerSourceFit(clip.sourceFit); } catch { fail(`${name}: ogiltig klippassning`); }
    }
  });
  return doc;
}

export function validateScene(doc, { exists } = {}) {
  common(doc, 'scene');
  const ref = (key, kind, nullable) => {
    const value = doc[key];
    if ((value === null || value === undefined) && nullable) return;
    if (!isValidId(value)) fail(`${key} ska vara ett id`);
    if (exists && !exists(kind, value)) fail(`${key}: ${value} finns inte i coordinates/${KINDS[kind]}`);
  };
  ref('background', 'background', false); ref('table', 'table', false);
  ref('chair', 'chair', true); ref('dealer', 'dealer', true);
  if (doc.view !== undefined && !['desktop', 'mobile'].includes(doc.view)) fail('view ska vara desktop eller mobile');
  if (doc.tableFront !== undefined && typeof doc.tableFront !== 'boolean') fail('tableFront ska vara sant eller falskt');
  if (doc.events !== undefined) {
    const events = doc.events;
    if (!plain(events) || typeof events.auto !== 'boolean' || !Object.hasOwn(PACE_GAPS, events.pace)) fail('events: auto och pace (calm, normal, demo) krävs');
    idList(events.ids ?? [], 'events.ids');
  }
  if (doc.sequence !== undefined) {
    if (!Array.isArray(doc.sequence)) fail('sequence ska vara en lista');
    const clipRef = value => (Number.isSafeInteger(value) && value >= 0) || (typeof value === 'string' && isSafeMediaPath(value));
    doc.sequence.forEach((step, index) => {
      if (!plain(step) || !SLOT_PATTERN.test(step.slot ?? '')) fail(`sequence[${index}]: fack krävs`);
      if (step.holdMs !== undefined && (!Number.isSafeInteger(step.holdMs) || step.holdMs < 0 || step.holdMs > 600000)) fail(`sequence[${index}]: holdMs`);
      if (step.variant !== undefined && step.variant !== null && !clipRef(step.variant)) fail(`sequence[${index}]: variant ska vara ett index (≥ 0) eller klippets sökväg`);
      if (step.behaviour !== undefined && typeof step.behaviour !== 'boolean') fail(`sequence[${index}]: behaviour ska vara sant eller falskt`);
    });
  }
  if (doc.idle !== undefined && doc.idle !== null) {
    if (!plain(doc.idle) || (doc.idle.variants !== undefined && typeof doc.idle.variants !== 'boolean')) fail('idle: variants ska vara sant eller falskt');
  }
  if (doc.export !== undefined) {
    const out = doc.export;
    if (!plain(out) || !Number.isSafeInteger(out.width) || !Number.isSafeInteger(out.height) || out.width < 16 || out.height < 16
      || out.width > 7680 || out.height > 7680 || !finite(out.fps) || out.fps <= 0 || out.fps > 120) fail('export: width, height och fps');
  }
  return doc;
}

const VALIDATORS = { background: validateBackground, table: validateTable, chair: validateChair, dealer: validateDealer, scene: validateScene };
export function validateCoordinate(kind, doc, options) {
  const validator = VALIDATORS[kind];
  if (!validator) fail('Okänd typ');
  return validator(doc, options);
}

/** Alla mediaposter i en fil: varje objekt med path och sha256, på valfritt djup. */
export function mediaEntries(doc, prefix = '') {
  const out = [];
  const walk = (value, at) => {
    if (Array.isArray(value)) { value.forEach((item, index) => walk(item, `${at}[${index}]`)); return; }
    if (!plain(value)) return;
    if (typeof value.path === 'string' && typeof value.sha256 === 'string') out.push({ at: at || '.', entry: value });
    for (const [key, item] of Object.entries(value)) if (key !== 'filmTemplate') walk(item, at ? `${at}.${key}` : key);
  };
  walk(doc, prefix);
  return out;
}
