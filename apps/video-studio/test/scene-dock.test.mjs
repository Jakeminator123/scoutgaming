// Genereringens förval i studion (scene/dock-context.mjs): valt lager, block och plats → panelens props.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dealerSlotFor, dockContext, seatTarget } from '../scene/dock-context.mjs';
import { normalizePlanInput } from '../lib/runway/recipes.mjs';

const read = path => JSON.parse(readFileSync(fileURLToPath(new URL(`../coordinates/${path}.json`, import.meta.url)), 'utf8'));
const palma = read('dealers/palma-man'), kevin = read('dealers/kevin-v3'), olive = read('tables/olive-blackjack-v1');
const background = read('backgrounds/palma-photo-front-v1'), chair = read('chairs/lounge-chair-v1');

test('bakgrund: bild med nuvarande bakgrund som stil, eller loop ur bilden', () => {
  const image = dockContext({ selection: 'background', background });
  assert.equal(image.props.recipeId, 'background-image');
  assert.deepEqual(image.props.references, { style: [background.media.path] });
  const loop = dockContext({ selection: 'background', background, bgMode: 'loop' });
  assert.equal(loop.props.recipeId, 'background-loop');
  assert.deepEqual(loop.props.references, { image: [background.media.path] });
  const room = dockContext({ selection: 'background', background: { ...background, renderer: 'three', media: undefined } });
  assert.deepEqual(room.props.references, {});
  assert.equal(room.notes[0].tone, 'warn');
});

test('bord och stol: bordets id och vy, stolens bild som referens', () => {
  const table = dockContext({ selection: 'table', table: olive, layout: 'mobile' });
  assert.deepEqual([table.props.recipeId, table.props.tableId, table.props.view], ['table-image', 'olive-blackjack-v1', 'mobile']);
  const seat = dockContext({ selection: 'chair', chair });
  assert.deepEqual([seat.props.recipeId, seat.props.references], ['chair-image', { chair: [chair.media.path] }]);
  // Förvalen klarar receptets egen validering (inga okända fält eller referenser).
  for (const context of [table, seat, dockContext({ selection: 'background', background, bgMode: 'loop' })]) {
    const { recipeId, references, view, tableId } = context.props;
    assert.doesNotThrow(() => normalizePlanInput({ recipe: recipeId, references, ...(recipeId === 'background-loop' ? { model: 'kling3.0_standard' } : {}),
      ...(recipeId === 'table-image' ? { fields: { table: tableId, view } } : {}) }), recipeId);
  }
});

test('dealer: facket från blocket, platsen från vald rad', () => {
  assert.equal(seatTarget(2, 7), '3');
  assert.equal(seatTarget(0, 3), '3');
  assert.equal(seatTarget(3, 3), null);
  // Bara block.
  assert.deepEqual(dealerSlotFor({ block: { slot: 'deal.player.right/box5' } }), { slot: 'deal.player.right/box5', target: '6', source: 'block' });
  assert.deepEqual(dealerSlotFor({ block: { slot: 'deal.dealer/dealer-hole' } }), { slot: 'deal.dealer/dealer-hole', target: 'dealer', source: 'block' });
  assert.deepEqual(dealerSlotFor({ block: { slot: 'idle.ready/' }, seat: 2, seatCount: 7 }), { slot: 'idle.ready/', target: null, source: 'block' });
  // Givblock + vald plats: samma giv till vald plats.
  assert.deepEqual(dealerSlotFor({ block: { slot: 'deal.player.right/box5' }, seat: 2, seatCount: 7 }), { slot: 'deal.player.centre/box2', target: '3', source: 'block-and-seat' });
  // Bara plats (mobil: tre platser runt position 4).
  assert.deepEqual(dealerSlotFor({ seat: 0, seatCount: 3 }), { slot: 'deal.player.centre/box2', target: '3', source: 'seat' });
  assert.deepEqual(dealerSlotFor({}), { slot: null, target: null, source: null });
});

test('dealer: variant ur blocket och nyckelbilder efter poskedjan', () => {
  const block = { slot: 'deal.player.centre/box2', variant: 'iv', label: 'Ge kort · Spelarplats 3' };
  const v2v = dockContext({ selection: 'dealer', dealer: palma, table: olive, block });
  assert.deepEqual([v2v.props.recipeId, v2v.props.slot, v2v.props.target, v2v.props.variant, v2v.props.dealerId], ['dealer-clip-v2v', 'deal.player.centre/box2', '3', 'iv', 'palma-man']);
  assert.deepEqual(v2v.props.references, { keyframe: [palma.reference.path] });
  assert.match(v2v.detail, /-iv · VILA→VILA · från tidslinjen/);
  const i2v = dockContext({ selection: 'dealer', dealer: palma, table: olive, block: { ...block, variant: 'i' }, dealerMethod: 'i2v' });
  assert.deepEqual(i2v.props.references, { first: [palma.reference.path], last: [palma.redoReference.path] });
  assert.deepEqual(i2v.props.poseImages, { VILA: palma.reference.path, REDO: palma.redoReference.path });
  // Dolt kort i bas: REDO → VILA.
  const hole = dockContext({ selection: 'dealer', dealer: palma, block: { slot: 'deal.dealer/dealer-hole', variant: 'base' }, dealerMethod: 'i2v' });
  assert.deepEqual(hole.props.references, { first: [palma.redoReference.path], last: [palma.reference.path] });
  // Kevin saknar REDO-bild: det märks tydligt och fältet lämnas tomt.
  const missing = dockContext({ selection: 'dealer', dealer: kevin, block: { slot: 'deal.player.centre/box2', variant: 'base' }, dealerMethod: 'i2v' });
  assert.deepEqual(missing.props.references, { first: [], last: [] });
  assert.deepEqual(missing.keyframes.missing, ['REDO']);
  assert.ok(missing.notes.some(note => note.tone === 'warn' && /REDO-bild saknas: coordinates\/dealers\/kevin-v3\.json har ingen redoReference/.test(note.text)));
  // Utan block: helt block för aleph2, vila för bild till video.
  assert.equal(dockContext({ selection: 'dealer', dealer: palma }).props.slot, 'block');
  assert.equal(dockContext({ selection: 'dealer', dealer: palma, dealerMethod: 'i2v' }).props.slot, 'idle.ready/');
  // Förvalen går igenom receptets validering.
  const raw = { recipe: i2v.props.recipeId, model: 'wan3', ratio: 'auto_720p', duration: 5, slot: i2v.props.slot, fields: { variant: i2v.props.variant, dealer: i2v.props.dealerId }, references: i2v.props.references };
  assert.doesNotThrow(() => normalizePlanInput(raw));
});
