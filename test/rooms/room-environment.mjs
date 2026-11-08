import test from 'node:test';
import assert from 'node:assert/strict';
import { CARD_IMAGE, cardImageVersion, roomCardImage, roomEnvironment, roomPictureId } from '../../packages/presentation/contracts/room-environment.mjs';
import { roomCardImageVersion } from '../../packages/operators/server/public-rooms.mjs';
import { validatePublicOperatorRooms } from '../../packages/presentation/contracts/operator-rooms-contract.mjs';
import { backendPlatformPath } from '../../packages/navigation/server/platform-routing.mjs';
import { parseLobbyCatalog } from '../../apps/admin/client/lobby/lib/catalog.mjs';

const a = { id: '11111111-1111-1111-1111-111111111111', label: 'Salongen' };
const b = { id: '22222222-2222-2222-2222-222222222222', label: 'Studion' };
const dealer = (allowed = [a], mode = 'image') => ({ independentLayers: true,
  background: { enabled: true, default: allowed[0]?.id ?? null, allowed, mode } });

test('all dealers must share a sole published background before it becomes the room image', () => {
  const value = roomEnvironment({ dealers: [dealer(), dealer()] }, 'nordic-bet');
  assert.deepEqual(value, { kind: 'image', fixed: true, label: 'Salongen',
    image: '/api/presentation/layers/nordic-bet/' + a.id });
  for (const dealers of [[dealer([a, b])], [dealer(), dealer([b])], [dealer(), dealer([a], 'video')]]) {
    assert.deepEqual(roomEnvironment({ dealers }, 'north'), { kind: 'variable', fixed: false, label: 'Flera bakgrunder' });
  }
});

test('video and baked environments never masquerade as background photographs', () => {
  const video = roomEnvironment({ dealers: [dealer([a], 'video')] }, 'north');
  assert.deepEqual(video, { kind: 'video', fixed: true, label: 'Salongen' });
  const baked = { independentLayers: false, background: { enabled: false, default: null, allowed: [], mode: 'baked' } };
  assert.deepEqual(roomEnvironment({ dealers: [baked] }, 'north'), { kind: 'baked', fixed: true, label: 'Bakgrund i dealerfilmen' });
  assert.deepEqual(roomEnvironment({ dealers: [baked, baked] }, 'north'), { kind: 'baked', fixed: false, label: 'Bakgrunden följer vald dealer' });
  assert.equal(roomEnvironment({ dealers: [baked, dealer()] }, 'north').fixed, false);
});

test('a missing or selectable default cannot be advertised as a fixed environment', () => {
  const source = dealer(); source.background.default = null;
  assert.equal(roomEnvironment({ dealers: [source] }, 'north').fixed, false);
  assert.equal(roomEnvironment({ dealers: [dealer([])] }, 'north').fixed, false);
  const disabled = dealer([]); disabled.background.enabled = false;
  assert.deepEqual(roomEnvironment({ dealers: [disabled] }, 'north'), {
    kind: 'variable', fixed: false, label: 'Bakgrund saknas för minst en dealer',
  });
});

test("several choices show the room default dealer's published default background, the one the game starts with", () => {
  const room = (dealers, dealerDefault = 'nora') => ({ dealerDefault, dealers });
  const named = (id, source) => ({ id, ...source });
  const choices = named('nora', dealer([a, b])); choices.background.default = b.id;
  assert.deepEqual(roomEnvironment(room([choices]), 'nordic bet'), { kind: 'variable', fixed: false, label: 'Flera bakgrunder',
    image: '/api/presentation/layers/nordic%20bet/' + b.id });
  // Different sole backgrounds per dealer: the room default dealer decides.
  assert.equal(roomEnvironment(room([named('nora', dealer([a])), named('elin', dealer([b]))], 'elin'), 'north').image,
    '/api/presentation/layers/north/' + b.id);
  // No published photograph to start with: the card keeps its design illustration.
  const baked = { id: 'elin', independentLayers: false, background: { enabled: false, default: null, allowed: [], mode: 'baked' } };
  const noDefault = named('nora', dealer([a, b])); noDefault.background.default = null;
  const foreign = named('nora', dealer([a, b])); foreign.background.default = '33333333-3333-3333-3333-333333333333';
  for (const value of [room([named('nora', dealer([a, b], 'video'))]), room([baked, named('nora', dealer([a]))], 'elin'),
    room([noDefault]), room([foreign]), room([named('nora', dealer([a, b]))], 'missing'), { dealers: [dealer([a, b])] }]) {
    assert.deepEqual(roomEnvironment(value, 'north'), { kind: 'variable', fixed: false, label: 'Flera bakgrunder' });
  }
});

// The lobby card's small picture: which material the card shows, the version the catalogue names for it, the
// address the lobby builds, and the routing that lets exactly that address reach the engine.
const cardA = { id: '11111111-1111-4111-8111-111111111111', label: 'Salongen' };
const cardB = { id: '22222222-2222-4222-8222-222222222222', label: 'Studion' };
const cardIll = '33333333-3333-4333-8333-333333333333';
const cardSha = n => n.repeat(64);
const cardDealer = (id, allowed, preferred = allowed[0]?.id ?? null, mode = 'image') => ({ id, label: id, presentation: 'layered', independentLayers: true,
  table: { enabled: false, default: null, allowed: [] }, background: { enabled: true, default: preferred, allowed, mode } });
const cardRoom = (extra = {}) => ({ id: 'room-one', name: 'Ett', laneId: 'lane-one', presentation: { id: 'lane-one', label: 'Ett' },
  dealerDefault: 'nora', dealers: [cardDealer('nora', [cardA, cardB], cardB.id)], playUrl: '/play/blackjack?operator=north&table=room-one', ...extra });

test('the card picture is the miljöbild, else the published background the card already shows', () => {
  assert.equal(roomPictureId(cardRoom()), cardB.id);
  assert.equal(roomPictureId(cardRoom({ illustration: cardIll })), cardIll);
  assert.equal(roomPictureId(cardRoom({ dealers: [cardDealer('nora', [cardA])] })), cardA.id, 'fixed environment');
  assert.equal(roomPictureId(cardRoom({ dealers: [cardDealer('nora', [cardA], cardA.id, 'video')] })), undefined, 'a video is never a card picture');
  // Same choice as the address roomEnvironment already gives the card.
  assert.equal(roomEnvironment(cardRoom(), 'north').image, `/api/presentation/layers/north/${cardB.id}`);
});

test('the catalogue names the version of a drawable picture only, and the lobby builds its address', () => {
  const assets = [{ id: cardB.id, contentType: 'image/png', sha256: cardSha('c'), size: 4096 }, { id: cardA.id, contentType: 'video/mp4', sha256: cardSha('d'), size: 4096 }];
  assert.deepEqual(roomCardImageVersion(cardRoom(), assets), { id: cardB.id, version: cardImageVersion(cardSha('c')) });
  assert.equal(cardImageVersion(cardSha('c')), 'c'.repeat(12) + '0001', 'sha256 prefix and the drawing settings version');
  // An original the engine will not draw (past maxSourceBytes, the same contract constant) gets no small copy, so the
  // lobby shows the original at once instead of a 404 first.
  const sized = size => roomCardImageVersion(cardRoom(), [{ ...assets[0], size }]);
  assert.deepEqual(sized(CARD_IMAGE.maxSourceBytes), { id: cardB.id, version: cardImageVersion(cardSha('c')) });
  for (const size of [CARD_IMAGE.maxSourceBytes + 1, undefined, -1, 1.5]) assert.equal(sized(size), null, String(size));
  assert.equal(roomCardImageVersion(cardRoom({ dealers: [cardDealer('nora', [cardA])] }), assets), null, 'video file');
  assert.equal(roomCardImageVersion(cardRoom(), []), null, 'not in the package');
  assert.equal(roomCardImageVersion(cardRoom({ illustration: cardIll }), assets), null, 'the miljöbild has no drawable file here');
  const card = roomCardImageVersion(cardRoom(), assets);
  // The lobby uses the catalogue's id and version as given: the small copy and the full file it falls back to.
  assert.deepEqual(roomCardImage(cardRoom({ cardImage: card }), 'north'), {
    image: `/api/presentation/layers/north/${cardB.id}/card-${cardImageVersion(cardSha('c'))}.webp`, fullImage: `/api/presentation/layers/north/${cardB.id}` });
  assert.equal(roomCardImage(cardRoom({ cardImage: card }), 'north').fullImage, roomEnvironment(cardRoom(), 'north').image, 'the same file the card would show');
  assert.equal(roomCardImage(cardRoom(), 'north'), undefined);
});

test('the public contract carries cardImage exactly and an older engine without it stays valid', () => {
  const catalogue = rooms => ({ schemaVersion: 1, operator: { slug: 'north', name: 'North' }, packageRevision: 4, rooms });
  const card = { id: cardB.id, version: 'c'.repeat(16) };
  assert.deepEqual(validatePublicOperatorRooms(catalogue([cardRoom({ cardImage: card })])).rooms[0].cardImage, card);
  assert.equal(Object.hasOwn(validatePublicOperatorRooms(catalogue([cardRoom()])).rooms[0], 'cardImage'), false);
  for (const bad of [{ id: cardB.id }, { id: 'x', version: card.version }, { id: cardB.id, version: 'C'.repeat(16) },
    { id: cardB.id, version: 'c'.repeat(64) }, { ...card, src: '/x' }, 'c'.repeat(16)])
    assert.throws(() => validatePublicOperatorRooms(catalogue([cardRoom({ cardImage: bad })])), /Invalid operator rooms/, JSON.stringify(bad));
});

test('the lobby shows the small copy and keeps the full file as its fallback, for rooms and the company card', () => {
  const card = { id: cardB.id, version: 'c'.repeat(16) }, full = `/api/presentation/layers/north/${cardB.id}`;
  const parsed = parseLobbyCatalog({ schemaVersion: 1, source: 'registered', lobby: { catalogs: [
    { schemaVersion: 1, operator: { slug: 'north', name: 'North' }, packageRevision: 4, rooms: [cardRoom({ cardImage: card })] }] } });
  assert.equal(parsed.rooms[0].image, `${full}/card-${card.version}.webp`);
  assert.equal(parsed.rooms[0].fullImage, full);
  assert.equal(parsed.operators[0].image, parsed.rooms[0].image);
  assert.equal(parsed.operators[0].fullImage, full);
  const plain = parseLobbyCatalog({ schemaVersion: 1, source: 'registered', lobby: { catalogs: [
    { schemaVersion: 1, operator: { slug: 'north', name: 'North' }, packageRevision: 4, rooms: [cardRoom()] }] } });
  assert.equal(plain.rooms[0].image, full);
  assert.equal(Object.hasOwn(plain.rooms[0], 'fullImage'), false);
  assert.equal(Object.hasOwn(plain.operators[0], 'fullImage'), false);
});

test('only the exact card address of a layer is routed to the engine', () => {
  const base = `/api/presentation/layers/north/${cardB.id}`;
  assert.equal(backendPlatformPath(base), true);
  assert.equal(backendPlatformPath(`${base}/card-${'c'.repeat(16)}.webp`), true);
  for (const path of [`${base}/card-${'c'.repeat(15)}.webp`, `${base}/card-${'c'.repeat(16)}.png`, `${base}/card`, `${base}/preview`,
    `${base}/card-${'C'.repeat(16)}.webp`, `${base}/card-${'c'.repeat(16)}.webp/x`])
    assert.equal(backendPlatformPath(path), false, path);
});
