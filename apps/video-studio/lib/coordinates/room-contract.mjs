// Port av Palma Lounges lounge-room-contract.mjs (slutversion 08), generaliserad för studion:
// ankarna är frivilliga per effekt, men namn och form följer Palmas kontrakt exakt.
// Bildankare är pixlar i bakgrundsramen; blanda dem aldrig med scenpixlar eller meter.

export const POINT_ANCHORS = Object.freeze(['lamp', 'lampPool', 'music', 'record', 'mirror', 'dust', 'guestOrigin']);
export const RECT_ANCHORS = Object.freeze(['lampHit', 'musicHit', 'curtainLeft', 'curtainRight', 'leaves', 'chair']);
export const ANCHOR_NAMES = Object.freeze([...POINT_ANCHORS, ...RECT_ANCHORS, 'guestQuad', 'guestScale', 'projector']);

// Vilka ankare en händelsetyp (lounge-events.mjs `kind`) behöver i fotoscenen.
export const ANCHORS_FOR_KIND = Object.freeze({
  person: ['guestQuad', 'guestOrigin', 'guestScale'],
  lamp: ['lamp', 'lampPool'],
  window: ['lamp'],
  curtain: ['curtainLeft', 'curtainRight'],
  plant: ['leaves'],
  jukebox: ['music'],
  sign: ['music'],
  record: ['record', 'music'],
  clock: ['mirror'],
  dust: ['dust'],
});

const fail = message => { throw Object.assign(new Error(message), { statusCode: 422 }); };

export function validateFrame(frame) {
  const { width, height } = frame ?? {};
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) fail('Ogiltig bildram');
  return { width, height };
}

/** Validerar ankarna mot ramen. Okända namn avvisas; saknade ankare stänger bara av sin effekt. */
export function validateRoomAnchors(anchors, frame) {
  if (anchors == null) return {};
  if (typeof anchors !== 'object' || Array.isArray(anchors)) fail('Ogiltiga ankare');
  const { width, height } = validateFrame(frame);
  const point = (p, name) => {
    if (!Array.isArray(p) || p.length !== 2 || p.some(n => !Number.isFinite(n)) || p[0] < 0 || p[0] > width || p[1] < 0 || p[1] > height) fail(`Ogiltig punkt: ${name}`);
  };
  const rect = (r, name) => {
    if (!Array.isArray(r) || r.length !== 4 || r.some(n => !Number.isFinite(n)) || r[2] <= 0 || r[3] <= 0) fail(`Ogiltig rektangel: ${name}`);
    point(r.slice(0, 2), name); point([r[0] + r[2], r[1] + r[3]], name);
  };
  for (const key of Object.keys(anchors)) if (!ANCHOR_NAMES.includes(key)) fail(`Okänt ankare: ${key}`);
  for (const key of POINT_ANCHORS) if (anchors[key] !== undefined) point(anchors[key], key);
  for (const key of RECT_ANCHORS) if (anchors[key] !== undefined) rect(anchors[key], key);
  if (anchors.guestQuad !== undefined) {
    if (!Array.isArray(anchors.guestQuad) || anchors.guestQuad.length !== 4) fail('Ogiltigt gästplan');
    anchors.guestQuad.forEach((p, i) => point(p, `guestQuad[${i}]`));
  }
  if (anchors.guestScale !== undefined && !(anchors.guestScale > 0 && anchors.guestScale <= 2)) fail('Ogiltig gästskala');
  if (anchors.projector !== undefined) {
    const projector = anchors.projector;
    if (!projector || typeof projector !== 'object') fail('Ogiltig projektor');
    for (const key of Object.keys(projector)) if (!['hit', 'screen', 'lens'].includes(key)) fail(`Okänt projektorankare: ${key}`);
    rect(projector.hit, 'projector.hit'); rect(projector.screen, 'projector.screen'); point(projector.lens, 'projector.lens');
  }
  // Gästplanet kräver alla tre delarna, som i Palma.
  const guest = ['guestQuad', 'guestOrigin', 'guestScale'].filter(key => anchors[key] !== undefined);
  if (guest.length && guest.length !== 3) fail('Gästplanet kräver guestQuad, guestOrigin och guestScale');
  return anchors;
}

/** Palmas fullständiga rumskontrakt (alla basankare krävs). */
export function validateRoomLayout(value) {
  if (!value || value.schemaVersion !== 1 || !['image', 'three'].includes(value.renderer)) fail('Unsupported room layout');
  validateFrame(value.frame);
  if (!value.id || !value.label || !value.anchors) fail('Missing room identity or anchors');
  for (const key of [...POINT_ANCHORS, 'lampHit', 'musicHit', 'curtainLeft', 'curtainRight', 'leaves', 'guestQuad', 'guestScale']) {
    if (value.anchors[key] === undefined) fail(`Saknat ankare: ${key}`);
  }
  validateRoomAnchors(value.anchors, value.frame);
  return value;
}

/** Händelser en bakgrund kan visa: varje händelses typ måste ha sina ankare (fotoscenen). */
export function missingAnchorsForKind(anchors, kind) {
  return (ANCHORS_FOR_KIND[kind] ?? []).filter(key => anchors?.[key] === undefined);
}

export function imagePointToStage(point, frame, roomRect) {
  return [roomRect[0] + point[0] / frame.width * roomRect[2], roomRect[1] + point[1] / frame.height * roomRect[3]];
}
export function normaliseImagePoint(point, frame) { return [point[0] / frame.width, point[1] / frame.height]; }
