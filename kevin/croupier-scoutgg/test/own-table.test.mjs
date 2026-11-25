import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Kevin 23 Nov ("with customazations options i added more backgrounds", "we need to improve the table"): a dealer at a table
// of his own may carry that table in LAYERS (table/ in his build folder: the felt's light, what lies on it, a wall per room),
// so the room behind him and the felt's colour are the table's choices as for every other dealer. He has rooms of his own,
// never the game's four.

function build(dir, { plate = true, table }) {
  mkdirSync(join(dir, 'live-1', 'table'), { recursive: true });
  writeFileSync(join(dir, 'current.json'), JSON.stringify({ dir: 'live-1', v: 9, chosen: ['in'] }));
  writeFileSync(join(dir, 'live-1', 'meta.json'), JSON.stringify({ in: 33, land: { 1: 24 } }));
  if (plate) { writeFileSync(join(dir, 'live-1', 'plate.png'), ''); writeFileSync(join(dir, 'live-1', 'plate-wide.jpg'), ''); }
  if (table !== undefined) writeFileSync(join(dir, 'live-1', 'table', 'table.json'), typeof table === 'string' ? table : JSON.stringify(table));
}
const ROOMS = [{ id: 'redstage', name: 'Red Stage', felt: '#7C1D2B' }, { id: 'hall', name: 'Dark Hall', felt: '#1e7a54' }];

test('the server passes a build\'s layered table: its rooms with their own felt, and where the rail starts', async () => {
  const pub = mkdtempSync(join(tmpdir(), 'own-table-'));
  try {
    const at = id => join(pub, 'media', 'dealers', id);
    build(at('layers'), { table: { railTop: 610, wideTop: 520, rooms: [...ROOMS, { id: 'Bad Id!', name: 'x', felt: '#000000' }, { id: 'nofelt', name: 'x', felt: 'red' }] } });
    build(at('flat'), {});                                             // a table picture, no layers
    build(at('broken'), { table: '{not json' });
    build(at('norooms'), { table: { railTop: 610, wideTop: 520, rooms: [] } });
    build(at('noplate'), { plate: false, table: { railTop: 610, wideTop: 520, rooms: ROOMS } });
    const { liveDealers } = await import('../server/local-dealers.mjs');
    const live = liveDealers(['layers', 'flat', 'broken', 'norooms', 'noplate'], pub);
    assert.deepEqual(live.layers.table, { railTop: 610, wideTop: 520, rooms: [{ id: 'redstage', name: 'Red Stage', felt: '#7c1d2b' }, { id: 'hall', name: 'Dark Hall', felt: '#1e7a54' }] });
    for (const id of ['flat', 'broken', 'norooms', 'noplate']) assert.equal(live[id].table, undefined, `${id}: no layered table`);
    assert.equal(live.flat.plate, true);
  } finally { rmSync(pub, { recursive: true, force: true }); }
});

test('the page gives him his own rooms: the link\'s room when it is one of his, else his last pick, else his first', async () => {
  const before = { d: globalThis.LOCAL_DEALERS, l: globalThis.LOCAL_LIVE, loc: globalThis.location, ls: globalThis.localStorage };
  globalThis.LOCAL_DEALERS = ['skorpionlive', 'skorpionbetsson'];
  globalThis.LOCAL_LIVE = {
    skorpionlive: { dir: 'live-9', v: 42, land: { 1: 24 }, tracks: null, plate: true, wide: true, table: { railTop: 610, wideTop: 520, rooms: ROOMS.map(r => ({ ...r, felt: r.felt.toLowerCase() })) }, in: 33, restStart: [], restEnd: [], idles: ['andas'] },
    skorpionbetsson: { dir: 'live-8', v: 41, land: { 1: 23 }, tracks: null, plate: false, in: 39, restStart: [], restEnd: [], idles: ['andas'] },
  };
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  try {
    const { DEALERS, ownRoom, chooseOwnRoom, savedRoom } = await import('../public/dealers.js?own-table-layers');
    const s = DEALERS.skorpionlive;
    assert.deepEqual(s.ownTable, { dir: '/media/dealers/skorpionlive/live-9/table/', v: 42, railTop: 610, wideTop: 520, rooms: globalThis.LOCAL_LIVE.skorpionlive.table.rooms });
    assert.equal(s.plate, '/media/dealers/skorpionlive/live-9/plate.png?v=42', 'the flat picture stays for the first paint');
    assert.equal(DEALERS.skorpionbetsson.ownTable, undefined);
    assert.equal(ownRoom(DEALERS.skorpionbetsson), null);
    globalThis.location = { search: '?dealer=skorpionlive&room=darkhall' };   // the default in every table link: not one of his
    assert.equal(ownRoom(s).id, 'redstage');
    assert.equal(store.get('room:skorpionlive'), undefined, 'a room that is not his is not remembered');
    assert.equal(savedRoom().id, 'darkhall', 'the game\'s own rooms are untouched');
    globalThis.location = { search: '?dealer=skorpionlive&room=hall' };
    assert.equal(ownRoom(s).id, 'hall'); assert.equal(store.get('room:skorpionlive'), 'hall');
    globalThis.location = { search: '?dealer=skorpionlive' };
    assert.equal(ownRoom(s).id, 'hall', 'his last pick');
    chooseOwnRoom(s, 'redstage'); assert.equal(ownRoom(s).id, 'redstage');
    assert.notEqual(store.get('room'), 'redstage', 'his pick never becomes the game\'s room');
  } finally { globalThis.LOCAL_DEALERS = before.d; globalThis.LOCAL_LIVE = before.l; globalThis.location = before.loc; globalThis.localStorage = before.ls; }
});

test('a Klippstudio table of his may name one of his rooms; nobody else\'s table may', async () => {
  const before = { env: process.env.LOCAL_DEALERS, l: globalThis.LOCAL_LIVE };
  const dir = mkdtempSync(join(tmpdir(), 'own-table-studio-'));
  process.env.LOCAL_DEALERS = 'skorpionlive,skorpionbetsson';
  globalThis.LOCAL_LIVE = { skorpionlive: { table: { rooms: ROOMS } }, skorpionbetsson: {} };
  try {
    const { createStudioTables } = await import('../server/studio-tables.mjs');
    const tables = createStudioTables(join(dir, 'tables.json'));
    const input = { name: 'Klippstudio Skorpion Live', dealer: 'skorpionlive', room: 'redstage', felt: 'prive', lang: 'sv', limit: 'prive', logoPos: 'felt', tempo: 1 };
    const t = tables.put('ks-skorpionlive', input);
    assert.equal(t.room, 'redstage'); assert.match(tables.gameUrl(t), /room=redstage/);
    assert.equal(tables.put('ks-skorpionlive', { ...input, room: 'darkhall' }).room, 'darkhall', 'one of the game\'s four still goes (the page shows his first)');
    assert.throws(() => tables.put('ks-skorpionlive', { ...input, room: 'nosuch' }), /Invalid room/);
    assert.throws(() => tables.put('ks-skorpionbetsson', { ...input, dealer: 'skorpionbetsson' }), /Invalid room/, 'another local dealer has no such room');
    assert.throws(() => tables.put('ks-paow', { ...input, dealer: 'paow' }), /Invalid room/);
  } finally { process.env.LOCAL_DEALERS = before.env ?? ''; if (before.env === undefined) delete process.env.LOCAL_DEALERS; globalThis.LOCAL_LIVE = before.l; rmSync(dir, { recursive: true, force: true }); }
});
