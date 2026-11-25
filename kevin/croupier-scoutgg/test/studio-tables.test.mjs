import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStudioTables } from '../server/studio-tables.mjs';
import { sessionName } from '../server/shared-table.mjs';

const table = { name: 'Privé Blackjack', dealer: 'paow', room: 'azure', felt: 'emerald', lang: 'sv', limit: 'prive', logoPos: 'both' };

test('Table Studio saves a table under a unique slug that is a valid table session and survives a restart (John)', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 'tables.json');
  const tables = createStudioTables(file);
  const a = tables.create(table), b = tables.create(table);
  assert.equal(a.slug, 'prive-blackjack');
  assert.equal(b.slug, 'prive-blackjack-2');
  assert.equal(sessionName(a.slug), a.slug);
  assert.equal(tables.gameUrl(a), '/?dealer=paow&room=azure&lang=sv&session=prive-blackjack&table=prive-blackjack');
  assert.deepEqual(createStudioTables(file).get('prive-blackjack-2'), b);
  assert.equal(tables.get('__proto__'), null);
});

test('Table Studio rejects unknown choices and bad names', () => {
  const tables = createStudioTables(path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 't.json'));
  assert.throws(() => tables.create({ ...table, dealer: 'bob' }), /Invalid dealer/);
  assert.throws(() => tables.create({ ...table, room: '../x' }), /Invalid room/);
  assert.throws(() => tables.create({ ...table, name: '' }), /Invalid table name/);
  assert.throws(() => tables.create({ ...table, name: 'x'.repeat(29) }), /Invalid table name/);
  assert.equal(tables.create({ ...table, felt: 'custom', custom: 'red;}' }).custom, null);
});

test('Table Studio limits: each preset is the table a room plays with; other rooms keep the demo limits', async () => {
  const { LIMIT_PRESETS, DEFAULT_LIMITS } = await import('../server/studio-tables.mjs');
  const tables = createStudioTables(path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 't.json'));
  const high = tables.create({ ...table, name: 'Whales', limit: 'high' });
  assert.deepEqual(tables.limitsFor(high.slug), { ...LIMIT_PRESETS.high, preset: 'high', tableName: 'Whales' });
  assert.deepEqual(LIMIT_PRESETS.casual.chips, [1, 5, 10, 25, 50, 100]);
  assert.equal(LIMIT_PRESETS.high.max, 25000);
  assert.equal(tables.limitsFor('astrid'), DEFAULT_LIMITS);
  assert.equal(DEFAULT_LIMITS.sideMax, 2000);
});

test('Table Studio stores a raster logo and refuses SVG, remote URLs and oversize data', () => {
  const tables = createStudioTables(path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 't.json'));
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const t = tables.create({ ...table, logo: png, logoName: 'acme.svg' });
  assert.equal(t.logo, png);
  assert.equal(t.logoName, 'acme.svg');
  assert.equal(tables.create(table).logo, null);
  for (const logo of ['data:image/svg+xml;base64,PHN2Zz4=', 'https://example.com/logo.png', 'javascript:alert(1)', 'data:image/png;base64,' + 'A'.repeat(400000)])
    assert.throws(() => tables.create({ ...table, logo }), /Logo must be/);
});

test('Table Studio never takes a slug that is already a room people play at', () => {
  const tables = createStudioTables(path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 't.json'), { reserved: s => s === 'astrid' || s === 'party' });
  assert.equal(tables.create({ ...table, name: 'Astrid' }).slug, 'astrid-2');
  assert.equal(tables.create({ ...table, name: 'Party' }).slug, 'party-2');
});

test('each back office account sees only the tables it built (Kevin 12 Oct: aggregators see their own account)', () => {
  const tables = createStudioTables(path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 't.json'));
  const a = tables.create(table, 'agg@one.com'), b = tables.create({ ...table, name: 'Other' }, 'agg@two.com');
  tables.create({ ...table, name: 'Nobody' });
  assert.deepEqual(tables.ownedBy('agg@one.com').map(t => t.slug), [a.slug]);
  assert.deepEqual(tables.ownedBy('agg@two.com').map(t => t.slug), [b.slug]);
  assert.deepEqual(tables.ownedBy(null), []);
});

test('a table can open in the mobile view on a computer (Kevin 20 Oct); the desktop table stays the default', () => {
  const tables = createStudioTables(path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 't.json'));
  const desk = tables.create(table), mobile = tables.create({ ...table, name: 'Phone', layout: 'mobile' }), odd = tables.create({ ...table, name: 'Odd', layout: 'x' });
  assert.equal(desk.layout, 'desk'); assert.equal(odd.layout, 'desk');
  assert.equal(new URL(tables.gameUrl(desk), 'http://x').searchParams.get('layout'), null);
  assert.equal(new URL(tables.gameUrl(mobile), 'http://x').searchParams.get('layout'), 'mobile');
});

test('a table keeps its deal tempo, Normal 1x, Fast 1.5x or Turbo 2x (Kevin 22 Nov: Normal is the clips\' own speed); none or an odd one is Normal', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 't.json');
  const tables = createStudioTables(file);
  const none = tables.create(table), fast = tables.create({ ...table, name: 'Fast', tempo: '1.5' }), turbo = tables.create({ ...table, name: 'Turbo', tempo: '2' }), odd = tables.create({ ...table, name: 'Odd', tempo: 'x' });
  assert.equal(none.tempo, 1); assert.equal(fast.tempo, 1.5); assert.equal(turbo.tempo, 2); assert.equal(odd.tempo, 1);
  assert.equal(createStudioTables(file).tempoFor('turbo'), 2);
  assert.equal(tables.tempoFor('no-such-table'), 1, 'a room that is no studio table deals at Normal (1x) too');
});

test('saved tables open at their tempo or the nearest one: 1x (old Slow) at Normal, an old Turbo 2.5x at Turbo 2x, none at Normal', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 't.json');
  writeFileSync(file, JSON.stringify({ slow: { ...table, slug: 'slow', tempo: 1 }, fast: { ...table, slug: 'fast', tempo: 1.5 }, turbo: { ...table, slug: 'turbo', tempo: 2.5 }, old: { ...table, slug: 'old' } }));
  const tables = createStudioTables(file);
  assert.equal(tables.tempoFor('slow'), 1); assert.equal(tables.tempoFor('fast'), 1.5); assert.equal(tables.tempoFor('turbo'), 2); assert.equal(tables.tempoFor('old'), 1);
  assert.equal(tables.create({ ...table, name: 'Turbo', tempo: 2.5 }).tempo, 2);
  assert.equal(tables.create({ ...table, name: 'Slow', tempo: 1 }).tempo, 1);
});

test('Klippstudio keeps one table per dealer, changed in place (put, ks-<dealer>), with the same checks as a new table', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 't.json');
  const tables = createStudioTables(file);
  const a = tables.put('ks-paow', { ...table, tempo: 1 }, 'klippstudio'), b = tables.put('ks-paow', { ...table, room: 'golden', tempo: 1.5 }, 'klippstudio');
  assert.equal(a.slug, 'ks-paow'); assert.equal(b.slug, 'ks-paow'); assert.equal(b.room, 'golden'); assert.equal(b.created, a.created);
  assert.equal(createStudioTables(file).tempoFor('ks-paow'), 1.5);
  assert.throws(() => tables.put('paow', table), /Invalid table/, 'only ks- slugs');
  assert.throws(() => tables.put('ks-paow', { ...table, room: 'nowhere' }), /Invalid room/);
});

test('Mårten is not in prod (Kevin 16 Oct): no new table gets him, and his saved tables open with Paow', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 'tables.json');
  const old = { ...table, dealer: 'marten', lang: 'sv', slug: 'prive-blackjack-19', created: '2026-10-10T16:38:32.179Z' };
  writeFileSync(file, JSON.stringify({ 'prive-blackjack-19': old }));
  const tables = createStudioTables(file);
  assert.throws(() => tables.create({ ...table, dealer: 'marten' }), /Invalid dealer/);
  assert.equal(tables.get('prive-blackjack-19').dealer, 'paow');
  assert.equal(tables.gameUrl(tables.get('prive-blackjack-19')), '/?dealer=paow&room=azure&lang=sv&session=prive-blackjack-19&table=prive-blackjack-19');
});

// Emil 10 Nov: Astrid in English, Paow in Swedish and English; Dragan's tables open with Paow, the classic Astrid's and
// Adebayor's with Astrid 2.0, and a language the dealer no longer speaks becomes English
test('a table speaks only the languages of its dealer, and saved tables of a dealer or language no longer in the game move over', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 'tables.json');
  writeFileSync(file, JSON.stringify({
    d: { ...table, slug: 'd', dealer: 'dragge', lang: 'ko' }, c: { ...table, slug: 'c', dealer: 'astrid', lang: 'es' },
    a: { ...table, slug: 'a', dealer: 'astrid2', lang: 'pt' }, p: { ...table, slug: 'p', dealer: 'paow', lang: 'sv' } }));
  const tables = createStudioTables(file);
  assert.deepEqual(['d', 'c', 'a', 'p'].map(k => [tables.get(k).dealer, tables.get(k).lang]), [['paow', 'en'], ['astrid2', 'en'], ['astrid2', 'en'], ['paow', 'sv']]);
  assert.throws(() => tables.create({ ...table, dealer: 'astrid2', lang: 'sv' }), /Invalid lang/);
  for (const lang of ['pt', 'ko', 'es', 'fr', 'zh']) assert.throws(() => tables.create({ ...table, lang }), /Invalid lang/, lang);
  for (const dealer of ['dragge', 'astrid', 'adebayor', 'marten']) assert.throws(() => tables.create({ ...table, dealer }), /Invalid dealer/, dealer);
  assert.equal(tables.create({ ...table, dealer: 'astrid2', lang: 'en' }).dealer, 'astrid2');
  assert.equal(tables.create({ ...table, dealer: 'paow', lang: 'en' }).lang, 'en');
});

// Kevin 24 Nov ("no swedish on these dealers english and spanish", "she speaks spanish"): a local live dealer with calls of his
// own (server/local-dealers.mjs lines) gets a table in exactly those languages, Spanish too, never Swedish; others as before.
test('a live dealer\'s studio table speaks his own languages: Spanish yes, Swedish no', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { createStudioTables } = await import('../server/studio-tables.mjs');
  const before = { d: process.env.LOCAL_DEALERS, l: globalThis.LOCAL_LIVE };
  process.env.LOCAL_DEALERS = 'betssondam'; globalThis.LOCAL_LIVE = { betssondam: { lines: ['en', 'es'], table: null } };
  const dir = mkdtempSync(join(tmpdir(), 'studio-langs-'));
  try {
    const st = createStudioTables(join(dir, 'studio.json'));
    const base = { dealer: 'betssondam', room: 'darkhall', felt: 'prive', limit: 'high', logoPos: 'felt', name: 'Betsson-dam', tempo: 1 };
    assert.equal(st.put('ks-betssondam', { ...base, lang: 'es' }).lang, 'es');
    assert.throws(() => st.put('ks-betssondam', { ...base, lang: 'sv' }), /Invalid lang/);
    assert.equal(createStudioTables(join(dir, 'studio.json')).get('ks-betssondam').lang, 'es', 'still Spanish after a restart');
    assert.equal(st.put('ks-paow', { ...base, dealer: 'paow', lang: 'sv' }).lang, 'sv', 'Paow keeps her Swedish');
  } finally { rmSync(dir, { recursive: true, force: true }); process.env.LOCAL_DEALERS = before.d; globalThis.LOCAL_LIVE = before.l; }
});

test("a studio table keeps its own chips inside the preset's range; the server bets in them (Kevin 20 Nov: chips must be editable)", () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'studio-')), 'tables.json');
  const tables = createStudioTables(file);
  const own = tables.create({ ...table, name: 'Own chips', chips: [250, 5, 75, 10, 1000] });
  assert.deepEqual([...own.chips], [5, 10, 75, 250, 1000]);                       // sorted
  assert.deepEqual([...tables.limitsFor(own.slug).chips], [5, 10, 75, 250, 1000]);
  assert.equal(tables.limitsFor(own.slug).max, 2000);                             // the preset's limits stay
  assert.deepEqual([...createStudioTables(file).limitsFor(own.slug).chips], [5, 10, 75, 250, 1000]);   // after a restart
  // the preset's own chips, or none: no override
  assert.equal(tables.create({ ...table, name: 'Preset chips', chips: [5, 10, 25, 50, 100, 500] }).chips, null);
  assert.equal(tables.create({ ...table, name: 'No chips' }).chips, null);
  assert.deepEqual([...tables.limitsFor('no-chips').chips], [5, 10, 25, 50, 100, 500]);
  // outside the range, too few, too many, not whole, not a list
  for (const chips of [[1, 5, 10], [5, 10], [5, 10, 25, 50, 75, 100, 250, 500], [5, 7.5, 10], [5, 10, 2001], '5,10,25'])
    assert.throws(() => tables.create({ ...table, name: 'Bad', chips }), /chips/i);
});
