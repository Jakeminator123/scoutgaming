import {createHash} from 'node:crypto';

// A frozen package freezes media without editorial notes (frozen-dealer-idle.mjs), so a fixture that must be
// large makes its own takes incompressible through fields the package keeps: the label and the green-screen and
// framing numbers. `seed` keeps each fixture's bytes distinct and stable.
/** An incompressible spoken line of `length` characters (nativeRoomMaterialFixture's speechText). */
export const incompressibleText = (seed, length = 1000) => lineId => Array.from({length: Math.ceil(length / 43)},
  (_, part) => createHash('sha256').update(`${seed}:${lineId}:${part}`).digest('base64url')).join('').slice(0, length);
export function incompressibleTake(row, seed) {
  const hash = value => createHash('sha256').update(`${seed}:${value}`).digest();
  const fraction = value => hash(value).readUIntBE(0, 6) / 2 ** 48;
  const label = [0, 1, 2].map(part => hash(`label:${part}`).toString('base64url')).join('').slice(0, 120);
  const classification = {...row.classification, label};
  // Framing belongs to a dealer action clip, never to speech or a full-scene clip.
  if (classification.kind === 'action' && classification.compositing?.mode !== 'opaque')
    classification.framing = {scale: 1 + fraction('scale'), x: fraction('x') - .5, y: fraction('y') - .5};
  if (classification.kind === 'action' && classification.compositing?.mode === 'green-screen')
    classification.compositing = {mode: 'green-screen', threshold: fraction('threshold'), softness: fraction('softness'), despill: fraction('despill')};
  row.classification = classification;
  return row;
}
