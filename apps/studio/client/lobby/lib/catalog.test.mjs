import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLobbyCatalog, loadLobbyCatalog, lobbySelection, lobbyQuerySelection, playUrlFor, roomIllustration } from './catalog.mjs';

function publication(slug, dealerId, label) {
  return { schemaVersion: 1, operator: { slug, name: `Bolag ${slug}` }, packageRevision: 2, rooms: [{
    id: 'shared-table', name: `Rum ${slug}`, laneId: 'test-composition',
    presentation: { id: 'test-composition', label: 'Publicerad miljö' }, dealerDefault: dealerId,
    dealers: [{ id: dealerId, label, presentation: 'original', independentLayers: false,
      table: { enabled: false, default: null, allowed: [] },
      background: { enabled: false, default: null, allowed: [], mode: 'baked' } }],
    playUrl: `/play/blackjack?operator=${slug}&table=shared-table`,
  }] };
}
const payload = catalogs => ({ schemaVersion: 1, source: 'registered', administration: { operators: [{ name: 'Must never become lobby data' }] }, lobby: { catalogs } });

test('published names and parent-scoped choices survive colliding room IDs without template data', () => {
  const catalog = parseLobbyCatalog(payload([publication('alpha', 'nora', 'Nora Studio'), publication('beta', 'elin', 'Elin')]));
  assert.deepEqual(catalog.operators.map(row => row.id), ['alpha', 'beta']);
  assert.deepEqual(catalog.rooms.map(row => row.key), ['alpha:shared-table', 'beta:shared-table']);
  const selection = lobbySelection(catalog, { operatorId: 'alpha', roomKey: 'alpha:shared-table', dealerId: 'nora' });
  assert.equal(selection.dealer.name, 'Nora Studio');
  assert.equal(playUrlFor(selection), '/game?game=blackjack&operator=alpha&table=shared-table&dealer=nora');
  assert.equal('image' in selection.dealer, false);
  assert.equal('limits' in selection.room, false);
});

test('roulette rooms preserve their game and launch endpoint alongside blackjack', () => {
  const original = publication('alpha', 'anna', 'Anna');
  const roulette = {
    ...original.rooms[0], id: 'roulette-room', name: 'Rouletterummet', game: 'roulette',
    playUrl: '/play/roulette?operator=alpha&table=roulette-room',
  };
  const catalog = parseLobbyCatalog(payload([{ ...original, rooms: [...original.rooms, roulette] }]));
  const selection = lobbySelection(catalog, { operatorId: 'alpha', roomKey: 'alpha:roulette-room', dealerId: 'anna' });
  assert.equal(selection.room.game, 'roulette');
  assert.equal(playUrlFor(selection), '/game?game=roulette&operator=alpha&table=roulette-room&dealer=anna');
  assert.equal(catalog.rooms[0].game, 'blackjack');
  assert.equal(portraitFor(selection.dealer).id, 'anna');
  assert.equal('clips' in selection.dealer, false, 'lobby video never becomes gameplay configuration');
  assert.equal(playUrlFor({ ...selection, room: { ...selection.room, game: 'blackjack' } }), undefined,
    'the same dealer cannot change a roulette room into a blackjack launch');
  assert.equal(playUrlFor(lobbySelection(catalog, { operatorId: 'alpha', roomKey: 'alpha:shared-table', dealerId: 'anna' })), '/game?game=blackjack&operator=alpha&table=shared-table&dealer=anna');
});

test('room artwork comes from the published background the game starts with, never a draft or admin image', () => {
  const source = publication('alpha', 'nora', 'Nora Studio');
  const background = { id: '11111111-1111-1111-1111-111111111111', label: 'Salongen' };
  Object.assign(source.rooms[0].dealers[0], { presentation: 'layered', independentLayers: true,
    background: { enabled: true, default: background.id, allowed: [background], mode: 'image' } });
  const first = parseLobbyCatalog(payload([source])).rooms[0];
  assert.equal(first.environmentFixed, true);
  assert.equal(first.environmentLabel, 'Salongen');
  assert.equal(first.image, '/api/presentation/layers/alpha/' + background.id);
  const lounge = { id: '22222222-2222-2222-2222-222222222222', label: 'Lounge' };
  source.rooms[0].dealers[0].background.allowed.push(lounge);
  const multiple = parseLobbyCatalog(payload([source])).rooms[0];
  assert.equal(multiple.environmentFixed, false);
  assert.equal(multiple.environmentKind, 'variable');
  assert.equal(multiple.environmentLabel, 'Flera bakgrunder');
  assert.equal(multiple.image, '/api/presentation/layers/alpha/' + background.id, "several choices show the default dealer's default");
  source.rooms[0].dealers[0].background.default = lounge.id;
  assert.equal(parseLobbyCatalog(payload([source])).rooms[0].image, '/api/presentation/layers/alpha/' + lounge.id);
  // A second, baked dealer that is not the room default leaves the card on the default background.
  source.rooms[0].dealers.push({ ...publication('alpha', 'elin', 'Elin').rooms[0].dealers[0] });
  assert.equal(parseLobbyCatalog(payload([source])).rooms[0].image, '/api/presentation/layers/alpha/' + lounge.id);
  // Without a published default background the card keeps the design illustration.
  source.rooms[0].dealerDefault = 'elin';
  const baked = parseLobbyCatalog(payload([source])).rooms[0];
  assert.equal(baked.image, undefined); assert.equal(baked.environmentLabel, 'Flera bakgrunder');
  source.rooms[0].dealerDefault = 'nora'; source.rooms[0].dealers[0].background.default = null;
  assert.equal(parseLobbyCatalog(payload([source])).rooms[0].image, undefined);
});

test('the room picture is the miljöbild, then the published background, then the design illustration; the bet profile picks none', async () => {
  const lobby = '/admin/_assets/lobby/images/lobby/';
  const fallback = { image: lobby + 'room-salongen.png', alt: 'Klassiskt blackjackrum i valnöt och mässing' };
  assert.deepEqual(roomIllustration(), fallback);
  const source = publication('alpha', 'nora', 'Nora Studio'), template = source.rooms[0];
  // Every profile, an unknown one and none: the same design illustration, never a per-profile picture.
  source.rooms = ['casual', 'prive', 'high', 'vip', null].map((limitPreset, i) => ({ ...template, id: `room-${i}`,
    playUrl: `/play/blackjack?operator=alpha&table=room-${i}`, ...(limitPreset ? { limitPreset } : {}) }));
  const loaded = await loadLobbyCatalog({ fetchImpl: async () => Response.json(payload([source])) });
  assert.deepEqual(loaded.rooms.map(room => [room.limitPreset, room.illustration.image]),
    [['casual', fallback.image], ['prive', fallback.image], ['high', fallback.image], ['vip', fallback.image], [undefined, fallback.image]]);
  assert.equal(loaded.rooms.every(room => room.image === undefined), true, 'the illustration never becomes a published background');
  // The published background comes before the design illustration, and the miljöbild before both.
  const background = { id: '11111111-1111-1111-1111-111111111111', label: 'Salongen' };
  const layered = publication('alpha', 'nora', 'Nora Studio');
  Object.assign(layered.rooms[0].dealers[0], { presentation: 'layered', independentLayers: true,
    background: { enabled: true, default: background.id, allowed: [background], mode: 'image' } });
  assert.equal(parseLobbyCatalog(payload([layered])).rooms[0].image, '/api/presentation/layers/alpha/' + background.id);
  const illustration = '33333333-3333-3333-3333-333333333333';
  layered.rooms[0].illustration = illustration;
  const pictured = parseLobbyCatalog(payload([layered])).rooms[0];
  assert.equal(pictured.image, '/api/presentation/layers/alpha/' + illustration);
  assert.equal(pictured.environmentLabel, 'Salongen', 'the miljöbild changes the picture only, never the background facts');
  // The public contract carries only a profile key and an illustration id; anything else closes the catalog.
  for (const limitPreset of ['', 'High', 'https://example.invalid/x.png', 7, null]) {
    assert.throws(() => parseLobbyCatalog(payload([{ ...source, rooms: [{ ...template, limitPreset }] }])));
  }
  for (const bad of ['', 'https://example.invalid/x.png', '../x', 7, null]) {
    assert.throws(() => parseLobbyCatalog(payload([{ ...layered, rooms: [{ ...layered.rooms[0], illustration: bad }] }])));
  }
});

// A room without published game settings (status 'preparing') is listed but offers no game start.
test('a room being prepared is shown without a game start; an unknown status means no game start, a malformed one closes the catalog', () => {
  const source = publication('alpha', 'nora', 'Nora Studio'), template = source.rooms[0];
  const ready = parseLobbyCatalog(payload([source])), preparing = parseLobbyCatalog(payload([{ ...source, rooms: [{ ...template, status: 'preparing' }] }]));
  const pick = catalog => lobbySelection(catalog, { operatorId: 'alpha', roomKey: catalog.rooms[0].key, dealerId: catalog.dealers[0].id });
  assert.equal(ready.rooms[0].preparing, undefined); assert.equal(typeof playUrlFor(pick(ready)), 'string');
  assert.equal(preparing.rooms[0].preparing, true); assert.equal(playUrlFor(pick(preparing)), undefined);
  // Granskning PR #642: a status a newer engine sends that this build does not know never takes the company's
  // catalogue down (ROOM_OPTIONAL forward compatibility); it is treated as no game start.
  for (const status of ['live', 'paused', 'closed-for-maintenance']) {
    const unknown = parseLobbyCatalog(payload([{ ...source, rooms: [{ ...template, status }] }]));
    assert.equal(unknown.rooms.length, 1, status); assert.equal(unknown.rooms[0].preparing, true, status);
    assert.equal(playUrlFor(pick(unknown)), undefined, status);
  }
  for (const status of ['Preparing', '', null, true, 7, 'x'.repeat(40)]) assert.throws(() => parseLobbyCatalog(payload([{ ...source, rooms: [{ ...template, status }] }])));
});

test('a changed tenant or room revokes stale downstream selections and cross-room launch links', () => {
  const catalog = parseLobbyCatalog(payload([publication('alpha', 'nora', 'Nora Studio'), publication('beta', 'elin', 'Elin')]));
  const wrongTenant = lobbySelection(catalog, { operatorId: 'beta', roomKey: 'alpha:shared-table', dealerId: 'nora' });
  assert.equal(wrongTenant.room, null); assert.equal(wrongTenant.dealer, null);
  assert.deepEqual(wrongTenant.availableDealers, []);
  const wrongDealer = lobbySelection(catalog, { operatorId: 'beta', roomKey: 'beta:shared-table', dealerId: 'nora' });
  assert.equal(wrongDealer.dealer, null);
  assert.equal(playUrlFor({ operator: catalog.operators[0], room: catalog.rooms[1], dealer: catalog.dealers[1] }), undefined);
  assert.equal(playUrlFor({ operator: catalog.operators[0], room: catalog.rooms[0], dealer: catalog.dealers[1] }), undefined);
});

test('malformed, duplicate, draft and injected external launch catalogs fail closed', () => {
  const original = publication('alpha', 'nora', 'Nora Studio');
  for (const candidate of [
    { ...payload([original]), source: 'fixture' },
    { schemaVersion: 1, source: 'registered', administration: { rooms: [original.rooms[0]] } },
    payload([original, original]),
    payload([{ ...original, packageRevision: null }]),
    payload([{ ...original, rooms: [{ ...original.rooms[0], playUrl: 'https://example.invalid/play' }] }]),
  ]) assert.throws(() => parseLobbyCatalog(candidate));
});

test('empty registered directories and unpublished operator catalogs stay empty', () => {
  assert.deepEqual(parseLobbyCatalog(payload([])), { operators: [], rooms: [], dealers: [] });
  const original = publication('alpha', 'nora', 'Nora Studio');
  const catalog = parseLobbyCatalog(payload([{ ...original, packageRevision: null, rooms: [] }]));
  assert.equal(catalog.operators[0].status, 'empty');
  assert.deepEqual(catalog.rooms, []); assert.deepEqual(catalog.dealers, []);
});

test('catalog read carries session and cancellation, disables cache, and rejects auth/backend failure', async () => {
  const signal = new AbortController().signal;
  const loaded = await loadLobbyCatalog({ signal, fetchImpl: async (path, options) => {
    assert.equal(path, '/admin/_data/catalog');
    assert.equal(options.credentials, 'same-origin'); assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error'); assert.equal(options.signal, signal);
    return Response.json(payload([publication('alpha', 'nora', 'Nora Studio')]));
  } });
  assert.equal(loaded.dealers[0].name, 'Nora Studio');
  for (const status of [401, 403, 503]) await assert.rejects(loadLobbyCatalog({ fetchImpl: async () => new Response('private details', { status }) }), error => !error.message.includes('private details'));
  await assert.rejects(loadLobbyCatalog({ fetchImpl: async () => Response.json({}) }));
});

// Artwork may show locked teasers, but never becomes a source of playable IDs.
import { dealerCards, dealerPortraits, portraitFor } from './dealer-portraits.mjs';

// Every lobby portrait, in artwork order; the list itself is artwork, not a rule.
const TEASERS = dealerPortraits.map(portrait => portrait.id);

test('locked portrait teasers fill an empty or unavailable catalog without granting access', () => {
  const cards = dealerCards();
  assert.ok(TEASERS.length > 0);
  assert.equal(new Set(TEASERS).size, TEASERS.length);
  assert.deepEqual(cards.map(row => row.id), TEASERS);
  assert.ok(cards.every(row => row.available === false));
  const catalog = parseLobbyCatalog(payload([]));
  assert.deepEqual(dealerCards(catalog.dealers), cards);
  for (const dealerId of TEASERS) assert.equal(lobbySelection(catalog, { dealerId }).dealer, null);
  assert.equal(portraitFor({ id: 'unknown', name: 'Astrid' }), undefined);
});

test('a teaser cannot become a choice or launch link in a room that does not publish it', () => {
  const catalog = parseLobbyCatalog(payload([publication('alpha', 'nora', 'Nora')]));
  const room = { operatorId: 'alpha', roomKey: 'alpha:shared-table' };
  const cards = dealerCards(lobbySelection(catalog, room).availableDealers);
  assert.deepEqual(cards.map(row => [row.id, row.available]), [['nora', true], ...TEASERS.map(id => [id, false])]);
  for (const dealerId of TEASERS) {
    const selection = lobbySelection(catalog, { ...room, dealerId });
    assert.equal(selection.dealer, null);
    assert.equal(playUrlFor({ ...selection, dealer: { id: dealerId, name: dealerId } }), undefined);
  }
});

test('retired artwork adds no teaser or portrait while publication remains authoritative', () => {
  const catalog = parseLobbyCatalog(payload([publication('alpha', 'dragan', 'Dragan')]));
  const chosen = lobbySelection(catalog, { operatorId: 'alpha', roomKey: 'alpha:shared-table', dealerId: 'dragan' });
  assert.equal(portraitFor(chosen.dealer), undefined);
  assert.equal(playUrlFor(chosen), '/game?game=blackjack&operator=alpha&table=shared-table&dealer=dragan');
  assert.deepEqual(dealerCards(chosen.availableDealers).map(row => [row.id, row.available]),
    [['dragan', true], ['marten', false], ['anna', false], ['paow', false]], 'no second, locked Dragge card');
  assert.equal(portraitFor({ id: 'dragge', name: 'Dragge' }), undefined);
  assert.equal(portraitFor({ id: 'dragan-2', name: 'Dragan' }), undefined);
  assert.equal(portraitFor({ id: 'nora', name: 'Dragge' }), undefined);
  assert.equal(lobbySelection(catalog, { operatorId: 'alpha', roomKey: 'alpha:shared-table', dealerId: 'dragge' }).dealer, null);
});

test('PAOW keeps her published ID paow-v2 with her portrait and cannot be unlocked in another room', () => {
  const catalog = parseLobbyCatalog(payload([publication('alpha', 'paow-v2', 'PAOW'), publication('beta', 'nora', 'Nora')]));
  const chosen = lobbySelection(catalog, { operatorId: 'alpha', roomKey: 'alpha:shared-table', dealerId: 'paow-v2' });
  assert.deepEqual(dealerCards(chosen.availableDealers).filter(row => row.available).map(row => row.id), ['paow-v2']);
  assert.ok(!dealerCards(chosen.availableDealers).some(row => row.id === 'paow'), 'no second, locked Paow card');
  assert.equal(portraitFor(chosen.dealer).id, 'paow');
  assert.equal(portraitFor({ id: 'paow-v3', name: 'PAOW' }), undefined);
  assert.equal(playUrlFor(chosen), '/game?game=blackjack&operator=alpha&table=shared-table&dealer=paow-v2');
  assert.equal(lobbySelection(catalog, { operatorId: 'alpha', roomKey: 'alpha:shared-table', dealerId: 'paow' }).dealer, null);
  const other = lobbySelection(catalog, { operatorId: 'beta', roomKey: 'beta:shared-table', dealerId: 'paow-v2' });
  assert.equal(other.dealer, null);
  assert.deepEqual(dealerCards(other.availableDealers).map(row => [row.id, row.available]),
    [['nora', true], ...TEASERS.map(id => [id, false])]);
  assert.equal(portraitFor({ id: 'nora', name: 'PAOW' }), undefined);
});

test('registered choices come first in publication order, then only the unpublished teasers', () => {
  const registered = [{ id: 'new-dealer', name: 'New' }, { id: 'anna', name: 'Anna' }, { id: 'paow', name: 'Paow' }, { id: 'dragge', name: 'Dragge' }, { id: 'dragan', name: 'Dragan' }];
  const cards = dealerCards(registered);
  assert.deepEqual(cards.map(row => [row.id, row.available]), [
    ...registered.map(row => [row.id, true]), ['marten', false],
  ]);
  assert.equal(portraitFor(cards[0]), undefined);
  assert.equal(portraitFor(cards[1]).id, 'anna');
  assert.equal(portraitFor(cards[2]).id, 'paow');
  assert.equal(portraitFor(cards[3]), undefined, 'a registered identity without artwork keeps the generic presentation');
  assert.equal(portraitFor(cards[4]), undefined);
  assert.equal(new Set(cards.map(row => row.id)).size, cards.length);
});

test('a dealer card reads only published dealer fields: its own portrait by exact ID, otherwise the name placeholder', () => {
  // The public dealer has no Lobbybild or Lobbyvideo; these are the contract's keys plus the lobby's display name.
  const room = { operatorId: 'alpha', roomKey: 'alpha:shared-table' };
  const source = publication('alpha', 'nora', 'Mårten');
  source.rooms[0].illustration = '33333333-3333-3333-3333-333333333333';
  const catalog = parseLobbyCatalog(payload([source]));
  const named = lobbySelection(catalog, { ...room, dealerId: 'nora' }).dealer;
  assert.deepEqual(Object.keys(named).sort(), ['background', 'id', 'independentLayers', 'label', 'name', 'presentation', 'table']);
  assert.deepEqual(catalog.dealers, [{ id: 'nora', name: 'Mårten' }]);
  // No media of its own: the placeholder, never the portrait of the dealer whose name it shares,
  // and never the room's Lobbybild, which belongs to the environment.
  assert.equal(portraitFor(named), undefined);
  assert.equal(catalog.rooms[0].image, '/api/presentation/layers/alpha/33333333-3333-3333-3333-333333333333');
  // A media field the contract does not define is refused, so no unverified picture can reach the card.
  for (const key of ['lobbyImage', 'lobbyVideo', 'illustration', 'image', 'portrait', 'posterUrl', 'previewUrl', 'clips']) {
    const extra = publication('alpha', 'nora', 'Nora');
    extra.rooms[0].dealers[0][key] = '/admin/_assets/lobby/images/dealers/marten.jpg';
    assert.throws(() => parseLobbyCatalog(payload([extra])), /Invalid operator rooms/, key);
  }
  // The dealer's own portrait wins over the placeholder, and each portrait depicts only its own ID.
  const own = lobbySelection(parseLobbyCatalog(payload([publication('alpha', 'marten', 'Mårten')])), { ...room, dealerId: 'marten' }).dealer;
  assert.match(portraitFor(own).image, /\/images\/dealers\/marten\.jpg$/);
  assert.equal(new Set(dealerPortraits.map(portrait => portrait.image)).size, dealerPortraits.length);
  for (const portrait of dealerPortraits) {
    assert.equal(portraitFor({ id: portrait.id, name: 'Annat namn' }), portrait);
    for (const other of dealerPortraits) if (other !== portrait) assert.equal(portraitFor({ id: 'nora', name: other.name }), undefined);
  }
});

test('room URL context resolves exact published ownership without accepting table design IDs as rooms', () => {
  const catalog = parseLobbyCatalog(payload([publication('alpha', 'nora', 'Nora'), publication('beta', 'elin', 'Elin')]));
  assert.deepEqual(lobbyQuerySelection(catalog, '?operator=beta&room=shared-table'),
    { operatorId: 'beta', roomKey: 'beta:shared-table', dealerId: null, unavailable: false });
  assert.deepEqual(lobbyQuerySelection(catalog, '?operator=alpha&table=shared-table'),
    { operatorId: 'alpha', roomKey: 'alpha:shared-table', dealerId: null, unavailable: false });
  assert.deepEqual(lobbyQuerySelection(catalog, '?operator=alpha'),
    { operatorId: 'alpha', roomKey: null, dealerId: null, unavailable: false });
  assert.deepEqual(lobbyQuerySelection(catalog),
    { operatorId: null, roomKey: null, dealerId: null, unavailable: false });
  for (const query of ['operator=alpha&room=', 'operator=alpha&room=11111111-1111-4111-8111-111111111111',
    'operator=alpha&room=../shared-table', 'room=shared-table', 'operator=missing&room=shared-table',
    'operator=alpha&operator=beta&room=shared-table', 'operator=alpha&room=shared-table&room=shared-table']) {
    const selected = lobbyQuerySelection(catalog, query);
    assert.equal(selected.roomKey, null, query); assert.equal(selected.unavailable, true, query);
  }
});

test('a foreign or removed room URL never chooses an available room for its operator', () => {
  const foreign = publication('beta', 'elin', 'Elin');
  foreign.rooms[0].id = 'beta-only';
  foreign.rooms[0].playUrl = '/play/blackjack?operator=beta&table=beta-only';
  const catalog = parseLobbyCatalog(payload([publication('alpha', 'nora', 'Nora'), foreign]));
  assert.deepEqual(lobbyQuerySelection(catalog, '?operator=alpha&room=beta-only'),
    { operatorId: 'alpha', roomKey: null, dealerId: null, unavailable: true });
  assert.equal(lobbyQuerySelection(catalog, '?operator=alpha&room=shared-table').roomKey, 'alpha:shared-table');
  const updated = parseLobbyCatalog(payload([{ ...publication('alpha', 'nora', 'Nora'), rooms: [] }, foreign]));
  assert.deepEqual(lobbyQuerySelection(updated, '?operator=alpha&room=shared-table'),
    { operatorId: 'alpha', roomKey: null, dealerId: null, unavailable: true });
});

// Lobbymedia (capability v47): a room's `portraits` rows become `dealer.portrait`, only through roomDealerPortrait.
import { validatePublicOperatorRooms } from '../../../../../packages/presentation/contracts/operator-rooms-contract.mjs';
import { suppliedPortraitFor } from './dealer-portraits.mjs';

const STILL = '44444444-4444-4444-8444-444444444444', LOOP = '55555555-5555-4555-8555-555555555555';
const OTHER_STILL = '66666666-6666-4666-8666-666666666666';
function withPortraits(slug, dealers, portraits) {
  const source = publication(slug, dealers[0][0], dealers[0][1]);
  const template = source.rooms[0].dealers[0];
  source.rooms[0].dealers = dealers.map(([id, label]) => ({ ...structuredClone(template), id, label }));
  source.rooms[0].portraits = portraits;
  return source;
}

test('a published portrait row gives exactly its dealer the lobby still and loop from the room package', () => {
  const source = withPortraits('alpha', [['kevin-v3', 'Kevin'], ['nora', 'Nora'], ['elin', 'Elin']],
    [{ id: 'kevin-v3', still: STILL, loop: LOOP }, { id: 'nora', still: OTHER_STILL, loop: null }]);
  assert.doesNotThrow(() => validatePublicOperatorRooms(source));
  const catalog = parseLobbyCatalog(payload([source]));
  const [kevin, nora, elin] = catalog.rooms[0].dealers;
  assert.deepEqual(kevin.portrait, { image: `/api/presentation/layers/alpha/${STILL}`, clip: `/api/presentation/layers/alpha/${LOOP}` });
  assert.deepEqual(nora.portrait, { image: `/api/presentation/layers/alpha/${OTHER_STILL}` }, 'loop null gives no clip');
  assert.equal('portrait' in elin, false, 'a dealer without a row gets no portrait field');
  assert.deepEqual(catalog.dealers, [
    { id: 'kevin-v3', name: 'Kevin', portrait: kevin.portrait }, { id: 'nora', name: 'Nora', portrait: nora.portrait },
    { id: 'elin', name: 'Elin' },
  ]);
  // An unknown dealer id with catalogue media shows that media; one without keeps the name placeholder.
  assert.deepEqual(portraitFor(kevin), { id: 'kevin-v3', name: 'Kevin', image: kevin.portrait.image, clips: [kevin.portrait.clip] });
  assert.equal(portraitFor(kevin), portraitFor(kevin), 'the same portrait object across renders');
  assert.deepEqual(portraitFor(nora).clips, []);
  assert.equal(portraitFor(elin), undefined);
  assert.equal(suppliedPortraitFor(kevin), undefined);
  // Lobby artwork only: the launch link is unchanged.
  const selection = lobbySelection(catalog, { operatorId: 'alpha', roomKey: 'alpha:shared-table', dealerId: 'kevin-v3' });
  assert.equal(playUrlFor(selection), '/game?game=blackjack&operator=alpha&table=shared-table&dealer=kevin-v3');
  // The contract refuses a row for a dealer outside the room or a non-UUID material id.
  for (const portraits of [[{ id: 'marten', still: STILL, loop: null }], [{ id: 'nora', still: 'marten.jpg', loop: null }],
    [{ id: 'nora', still: STILL, loop: '/admin/_assets/lobby/videos/dealers/marten-look.mp4' }], [{ id: 'nora', still: STILL }]]) {
    assert.throws(() => parseLobbyCatalog(payload([withPortraits('alpha', [['nora', 'Nora']], portraits)])), /Invalid operator rooms/);
  }
});

test('the dealer list keeps the first room name and takes a portrait from a later room when the first has none', () => {
  const plain = withPortraits('alpha', [['nora', 'Nora Studio']], []);
  const pictured = withPortraits('alpha', [['nora', 'Nora']], [{ id: 'nora', still: STILL, loop: LOOP }]);
  pictured.rooms[0] = { ...pictured.rooms[0], id: 'second', playUrl: '/play/blackjack?operator=alpha&table=second' };
  const catalog = parseLobbyCatalog(payload([{ ...plain, rooms: [plain.rooms[0], pictured.rooms[0]] }]));
  assert.equal('portrait' in catalog.rooms[0].dealers[0], false, 'each room keeps only its own media');
  assert.equal(catalog.rooms[1].dealers[0].portrait.image, `/api/presentation/layers/alpha/${STILL}`);
  assert.deepEqual(catalog.dealers, [{ id: 'nora', name: 'Nora Studio', portrait: catalog.rooms[1].dealers[0].portrait }]);
});

test('PAOW as paow-v2 with catalogue media shows that media and still adds no locked Paow card', () => {
  const catalog = parseLobbyCatalog(payload([withPortraits('alpha', [['paow-v2', 'PAOW']], [{ id: 'paow-v2', still: STILL, loop: null }])]));
  const chosen = lobbySelection(catalog, { operatorId: 'alpha', roomKey: 'alpha:shared-table', dealerId: 'paow-v2' });
  assert.equal(portraitFor(chosen.dealer).image, `/api/presentation/layers/alpha/${STILL}`);
  assert.equal(portraitFor(chosen.dealer).id, 'paow-v2');
  assert.equal(suppliedPortraitFor(chosen.dealer).id, 'paow');
  const cards = dealerCards(chosen.availableDealers);
  assert.deepEqual(cards.map(row => [row.id, row.available]), [['paow-v2', true], ['marten', false], ['anna', false]]);
  assert.equal(cards[0].portrait.image, `/api/presentation/layers/alpha/${STILL}`, 'the card carries the media to the artwork');
});
