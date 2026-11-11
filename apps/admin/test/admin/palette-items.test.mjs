import test from 'node:test';
import assert from 'node:assert/strict';
import { adminMenu } from '../../components/admin/admin-menu.mjs';
import { adminPaletteGroups, adminPaletteStatic, foldText, paletteScore, partnerPaletteGroups } from '../../components/portal/palette-items.mjs';
import { overviewActions, tableBoard } from '../../components/admin/admin-overview-board.mjs';

// ⌘K-palettens urval (components/portal/palette-items.mjs) och Översiktens lägesbild (admin-overview-board.mjs).
const ids = groups => Object.fromEntries(groups.map(group => [group.id, group.items.map(item => item.id)]));
const all = groups => groups.flatMap(group => group.items);

test('sökningen är tolerant mot å/ä/ö, versaler och ett skrivfel, och namnet väger mer än sammanhanget', () => {
  assert.equal(foldText('Göran · Takvåningen'), 'goran takvaningen');
  const score = (search, label, ...rest) => paletteScore('id', search, [label, ...rest]);
  assert.ok(score('goran', 'Göran') > 0);
  assert.ok(score('GÖR', 'Göran') > 0);
  assert.ok(score('takvaningen', 'Takvåningen') > 0);
  assert.ok(score('vgas', 'Maud Vegas') > 0, 'bokstäverna i ordning i ett ord');
  assert.ok(score('blankurisu', 'Blankurius') > 0, 'två bytta tecken');
  assert.ok(score('maud veg', 'Maud Vegas') > score('maud veg', 'Maud', 'Vegas'), 'namnet före sammanhanget');
  assert.ok(score('vera', 'Vera') > score('vera', 'Vera · Nordisk'), 'hela namnet före början av namnet');
  assert.equal(score('maud', 'Vera', 'Jakobsspel'), 0);
  assert.equal(score('maud zz', 'Maud'), 0, 'varje sökord ska träffa');
  assert.equal(score('', 'Vad som helst'), 1);
});

const snapshot = {
  operator: { id: 'north', slug: 'north', name: 'North' },
  operators: [{ id: 'north', slug: 'north', name: 'North' }, { id: 'south', slug: 'south', name: 'South' }],
  tables: [
    { id: 'room-main', name: 'Main', operatorId: 'north', state: 'live', status: 'active', dealer: { id: 'astrid', label: 'Astrid' }, playUrl: '/game?game=blackjack&operator=north&table=room-main' },
    { id: 'room-quiet', name: 'Tyst', operatorId: 'north', state: 'pending', status: 'pending', dealer: { id: 'kevin', label: 'Kevin' }, playUrl: null },
    { id: 'room-old', name: 'Gammalt', operatorId: 'north', state: 'archived', status: 'archived', dealer: { id: 'astrid', label: 'Astrid' } },
    { id: 'room-south', name: 'Söder', operatorId: 'south', state: 'live', status: 'active', dealer: { id: 'astrid', label: 'Astrid' } },
  ],
  assignment: { dealers: [{ id: 'astrid', label: 'Astrid' }, { id: 'kevin', label: 'Kevin' }] },
  presentation: { assets: [{ id: 'still-a', role: 'portrait', contentType: 'image/png' }], registeredDealers: [{ id: 'astrid', lobby: { still: 'still-a' } }, { id: 'kevin', lobby: { still: 'missing' } }] },
};
const page = id => ({ id, label: id });

test('Partnerportalens palett visar bara bolagets egna spelbord och dealers, och bara sidor rollen har', () => {
  const groups = partnerPaletteGroups({ snapshot, navigation: ['overview', 'rooms', 'dealers'].map(page), origin: 'https://x.test' });
  assert.deepEqual(ids(groups), { pages: ['page:overview', 'page:rooms', 'page:dealers'], rooms: ['room:room-main', 'room:room-quiet', 'room:company'], dealers: ['dealer:astrid', 'dealer:kevin'] });
  const text = JSON.stringify(groups);
  assert.doesNotMatch(text, /South|Söder|room-south|Gammalt/, 'ett annat bolag och arkiverat kommer aldrig med');
  const main = all(groups).find(item => item.id === 'room:room-main'), quiet = all(groups).find(item => item.id === 'room:room-quiet');
  assert.deepEqual(main.target, { view: 'rooms', request: { roomId: 'room-main' } });
  assert.equal(main.copy, 'https://x.test/game?game=blackjack&operator=north&table=room-main');
  assert.match(main.image, /still-a/, 'lobbybilden när spelbordet är öppet');
  assert.equal(quiet.image, null); assert.equal(quiet.copy, undefined); assert.equal(quiet.state, 'paused');
  assert.equal(all(groups).find(item => item.id === 'dealer:kevin').image, null, 'ingen bild som lobbyn inte redan visar');
  for (const item of all(groups)) assert.equal(item.href, undefined, 'Partnerportalen byter vy, den laddar inga andra adresser');
});

test('utan Spelbord och Dealers i menyn har paletten bara sidorna', () => {
  const groups = partnerPaletteGroups({ snapshot, navigation: ['overview', 'help'].map(page) });
  assert.deepEqual(ids(groups), { pages: ['page:overview', 'page:help'] });
  assert.deepEqual(ids(partnerPaletteGroups({ snapshot: { ...snapshot, tables: undefined, assignment: undefined }, navigation: ['overview', 'rooms', 'dealers'].map(page) })).pages.length, 3);
});

const administration = {
  operators: [{ id: 'emil', name: 'Emils Spelbolag', status: 'active', archivedAt: null }, { id: 'gone', name: 'Borta', status: 'active', archivedAt: 1 }, { id: 'jakob', name: 'Jakobsspel', status: 'active', archivedAt: null }],
  rooms: [
    { id: 'r1', name: 'Robot', operatorId: 'emil', game: 'blackjack', state: 'live', compositionId: 'lane-1', dealers: [{ id: 'orbit', name: 'Orbit' }], playUrl: '/play/blackjack?operator=emil&table=r1' },
    { id: 'r2', name: 'Maud', operatorId: 'jakob', game: 'blackjack', state: 'pending', compositionId: 'lane-x', dealers: [{ id: 'maud', name: 'Maud' }], playUrl: null },
    { id: 'r3', name: 'Arkiv', operatorId: 'jakob', state: 'archived', compositionId: 'lane-1', dealers: [] },
    { id: 'r4', name: 'Borta bord', operatorId: 'gone', state: 'live', compositionId: 'lane-1', dealers: [] },
  ],
  dealers: [{ id: 'orbit', name: 'Orbit', archived: false }, { id: 'maud', name: 'Maud', archived: false }, { id: 'old', name: 'Gamla', archived: true }],
};
const project = {
  layerAssets: [{ id: 'bg-1', role: 'background', label: 'Loungen', contentType: 'image/webp' }, { id: 'bg-film', role: 'background', label: 'Loungen · fläkt', contentType: 'video/mp4' },
    { id: 'tbl', role: 'table', label: 'Bord A (V3, placering)', contentType: 'image/png' }, { id: 'still-orbit', role: 'portrait', label: 'Orbit · lobbybild v2', contentType: 'image/jpeg' }],
  lanes: [{ id: 'lane-1', label: 'Orbit V2 · Loungen', layers: { dealer: { default: 'orbit', allowed: ['orbit'] }, background: { default: 'bg-1', allowed: ['bg-1'] }, table: { default: 'tbl', allowed: ['tbl'] } } }],
  dealers: [{ id: 'orbit', lobby: { still: 'still-orbit' } }, { id: 'maud', lobby: { still: 'nothing' } }],
};

test('Admins palett: bolag, spelbord, dealers, scener och material, utan arkiverat och utan tekniska namn', () => {
  const groups = adminPaletteGroups({ administration, project, origin: 'https://www.test' });
  assert.deepEqual(ids(groups), {
    companies: ['company:emil', 'company:jakob'], rooms: ['room:r2', 'room:r1'], dealers: ['dealer:maud', 'dealer:orbit'], scenes: ['scene:lane-1'],
    material: ['material:tbl', 'material:bg-1'], 'new-table': ['new-table:emil', 'new-table:jakob'],
  });
  const find = id => all(groups).find(item => item.id === id);
  assert.equal(find('room:r1').href, '/admin/companies/emil');
  assert.equal(find('room:r1').copy, 'https://www.test/play/blackjack?operator=emil&table=r1', 'ett öppet spelbords länk i spelet');
  assert.equal(find('room:r2').copy, undefined);
  assert.match(find('room:r1').image, /layer-assets\/bg-1\/preview$/, 'scenens bakgrund');
  assert.match(find('dealer:orbit').image, /layer-assets\/still-orbit\/preview$/);
  assert.equal(find('dealer:maud').image, null);
  assert.equal(find('material:tbl').label, 'Bord A');
  assert.equal(find('scene:lane-1').label, 'Orbit · Loungen');
  assert.doesNotMatch(JSON.stringify(groups), /Borta|Gamla|Arkiv/);
  for (const item of all(groups)) assert.ok(item.href?.startsWith('/admin/'), `${item.id} navigerar inom Admin`);
});

test('Admins palett utan projekt: bolag, spelbord och dealers utan bilder; de fasta genvägarna navigerar bara', () => {
  const groups = adminPaletteGroups({ administration, project: null });
  assert.deepEqual(groups.map(group => group.id), ['companies', 'rooms', 'dealers', 'new-table']);
  assert.ok(all(groups).every(item => !item.image));
  const fixed = adminPaletteStatic(adminMenu);
  assert.deepEqual(fixed.map(group => group.id), ['actions', 'pages']);
  assert.deepEqual(all(fixed).map(item => item.href), ['/snabb', '/admin/companies', '/admin/material?filter=bakgrund', '/admin/companies/new', ...adminMenu.map(row => row.href)]);
});

test('Översikten: genvägarna och spelborden per bolag, öppna med länk i spelet', () => {
  const actions = overviewActions(administration.operators);
  assert.deepEqual(actions.map(row => [row.id, row.href]), [['dealer', '/snabb'], ['table', '/admin/companies'], ['background', '/admin/material?filter=bakgrund']]);
  assert.deepEqual(actions[1].companies.map(row => row.name), ['Emils Spelbolag', 'Jakobsspel']);
  assert.equal(overviewActions([administration.operators[0]])[1].href, '/admin/companies/emil', 'ett bolag: kortet leder dit');
  const board = tableBoard(administration, null, null);
  assert.deepEqual(board.map(row => [row.name, row.tables.map(table => [table.name, table.open, table.playUrl])]), [
    ['Emils Spelbolag', [['Robot', true, '/play/blackjack?operator=emil&table=r1']]], ['Jakobsspel', [['Maud', false, null]]]]);
  assert.equal(board[0].tables[0].cover, null, 'utan projekt ingen bild');
  assert.deepEqual(board.map(row => row.tables[0].dealer), ['Blackjack · Orbit', 'Blackjack'], 'dealern bara när spelbordet inte heter som den');
});
