import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStudioTables, sweepPlayTables, playDealers, playLangs, PLAY_TTL_MS, TEMP_MAX } from '../server/studio-tables.mjs';

// John's AI Casino link (Kevin/Support 24 Nov): GET /play gives every visitor a Studio table of their own, in memory only.
const PLAY = { name: 'Play', dealer: 'paow', room: 'azure', felt: 'prive', lang: 'en', limit: 'prive', logoPos: 'both', layout: 'desk', tempo: 1.5 };

test('temp tables: unguessable play- slug, seen by get/limits/tempo/gameUrl, never saved or listed, capped', () => {
  const dir = mkdtempSync(join(tmpdir(), 'play-')), file = join(dir, 't.json');
  try {
    const tables = createStudioTables(file, { reserved: s => s === 'astrid' });
    const a = tables.createTemp(PLAY), b = tables.createTemp(PLAY);
    assert.match(a.slug, /^play-[a-f0-9]{8}$/); assert.notEqual(a.slug, b.slug);
    assert.equal(tables.get(a.slug), a);
    assert.equal(tables.limitsFor(a.slug).preset, 'prive'); assert.equal(tables.tempoFor(a.slug), 1.5);
    assert.equal(tables.gameUrl(a), `/?dealer=paow&room=azure&lang=en&session=${a.slug}&table=${a.slug}`);
    assert.equal(existsSync(file), false, 'never persisted');
    tables.create({ ...PLAY, name: 'Saved' }, 'acc');
    assert.ok(!tables.ownedBy('acc').some(t => t.temp), 'not listed for any account');
    assert.equal(createStudioTables(file).get(a.slug), null, 'gone after a restart');
    assert.deepEqual(tables.tempTables().map(t => t.slug).sort(), [a.slug, b.slug].sort());
    assert.equal(tables.forgetTemp(a.slug), true); assert.equal(tables.get(a.slug), null);
    assert.throws(() => tables.createTemp({ ...PLAY, dealer: 'astrid2', lang: 'sv' }), /Invalid lang/);
    while (tables.tempTables().length < TEMP_MAX) assert.ok(tables.createTemp(PLAY));
    assert.equal(tables.createTemp(PLAY), null, 'the cap: the server answers 503');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('sweep: a temp table is forgotten after 15 min without a seated player, counted from the last time one sat', () => {
  const tables = createStudioTables(join(mkdtempSync(join(tmpdir(), 'play-')), 't.json'));
  const empty = tables.createTemp(PLAY), seated = tables.createTemp(PLAY);
  const later = Date.parse(empty.created) + 16 * 60000;
  assert.ok(16 * 60000 > PLAY_TTL_MS);
  sweepPlayTables(tables, [seated.slug], later);
  assert.equal(tables.get(empty.slug), null);
  assert.ok(tables.get(seated.slug));
  const fresh = tables.createTemp(PLAY);
  sweepPlayTables(tables, [], Date.parse(fresh.created) + 60000);
  assert.ok(tables.get(fresh.slug), 'a new table is kept');
  // played until minute 14, then everyone left: kept at minute 20, gone at minute 30
  const played = tables.createTemp(PLAY), t0 = Date.parse(played.created), min = m => t0 + m * 60000;
  sweepPlayTables(tables, [played.slug], min(14));
  assert.equal(tables.tempTables().find(t => t.slug === played.slug).seen, min(14));
  sweepPlayTables(tables, [], min(20)); assert.ok(tables.get(played.slug), 'active at minute 14, empty at 20: kept');
  sweepPlayTables(tables, [], min(30)); assert.equal(tables.get(played.slug), null, 'empty since minute 14: gone at 30');
});

test('server: GET /play opens an own desktop table per visitor; layout flag, 405, 20 a minute per address', { timeout: 20000 }, async () => {
  const socket = createServer(); await new Promise(r => socket.listen(0, '127.0.0.1', r)); const port = socket.address().port; await new Promise(r => socket.close(r));
  const dir = mkdtempSync(join(tmpdir(), 'play-http-')), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server/server.mjs'], { cwd: new URL('..', import.meta.url), stdio: 'ignore', env: { ...process.env, PORT: String(port), BIND_HOST: '127.0.0.1', TABLE_DB: join(dir, 'test.db'), DESKTOP_LAYOUT: 'tables', API_TOKEN: 'test-only-token', DEALER_LLM_PROVIDER: 'gemini', RUNPOD_API_KEY: 'local-qa-disabled', RUNPOD_ENDPOINT_ID: 'disabled', CARTESIA_API_KEY: 'disabled', GEMINI_API_KEY: 'disabled', SESSION_URL: '', DEMO_PASSWORD: '', DEMO_GATE_STRICT: '' } });
  try {
    let ready = false; for (let i = 0; i < 100; i++) { try { ready = (await fetch(base + '/api/health')).ok; } catch {} if (ready) break; await new Promise(r => setTimeout(r, 50)); } assert.ok(ready);
    const play = (h = {}, q = '') => fetch(base + '/play' + q, { redirect: 'manual', headers: { 'X-Forwarded-For': '203.0.113.1', ...h } });
    const r1 = await play(), r2 = await play();
    assert.equal(r1.status, 302); assert.equal(r1.headers.get('cache-control'), 'no-store');
    const l1 = new URL(r1.headers.get('location'), base).searchParams, l2 = new URL(r2.headers.get('location'), base).searchParams;
    assert.match(l1.get('table'), /^play-[a-f0-9]{8}$/); assert.notEqual(l1.get('table'), l2.get('table')); assert.notEqual(l1.get('session'), l2.get('session'));
    assert.equal(l1.get('session'), l1.get('table')); assert.equal(l1.get('dealer'), 'paow'); assert.equal(l1.get('lang'), 'en'); assert.equal(l1.get('layout'), null);
    const sv = new URL((await play({}, '?lang=sv')).headers.get('location'), base).searchParams; assert.equal(sv.get('lang'), 'sv');
    const as = new URL((await play({}, '?dealer=astrid2&lang=sv')).headers.get('location'), base).searchParams; assert.equal(as.get('dealer'), 'astrid2'); assert.equal(as.get('lang'), 'en');
    const odd = new URL((await play({}, '?dealer=adebayor')).headers.get('location'), base).searchParams; assert.equal(odd.get('dealer'), 'paow', 'a dealer not in the list: Paow');
    const flag = await (await fetch(base + '/layout-flag.js', { headers: { Referer: base + r1.headers.get('location') } })).text();
    assert.equal(flag, 'globalThis.DESKTOP_LAYOUT=true;');
    const conf = await (await fetch(base + '/api/studio/table?slug=' + l1.get('table'))).json(); assert.equal(conf.room, 'azure'); assert.equal(conf.felt, 'prive');
    assert.equal((await fetch(base + '/play', { method: 'POST', redirect: 'manual' })).status, 405);
    for (let i = 5; i < 20; i++) assert.equal((await play()).status, 302);
    assert.equal((await play()).status, 429, 'the 21st in a minute from one address');
    assert.equal((await play({ 'X-Forwarded-For': '203.0.113.2' })).status, 302, 'another address is not limited');
  } finally { child.kill('SIGTERM'); await new Promise(r => { if (child.exitCode != null) r(); else child.once('exit', r); }); rmSync(dir, { recursive: true, force: true }); }
});

test('play dealers (Support 25 Nov): the game\'s own plus LOCAL_DEALERS, each in the languages he speaks', () => {
  const env = process.env.LOCAL_DEALERS, live = globalThis.LOCAL_LIVE;
  const dir = mkdtempSync(join(tmpdir(), 'play-ld-'));
  try {
    delete process.env.LOCAL_DEALERS; delete globalThis.LOCAL_LIVE;
    assert.deepEqual(playDealers().sort(), ['astrid2', 'paow'], 'no local dealers: only the game\'s two');
    process.env.LOCAL_DEALERS = 'skorpionlive, betssondam';
    globalThis.LOCAL_LIVE = { skorpionlive: { lines: ['en', 'es'] }, betssondam: { lines: ['en', 'es'] } };
    assert.deepEqual(playDealers().sort(), ['astrid2', 'betssondam', 'paow', 'skorpionlive']);
    assert.deepEqual(playLangs('skorpionlive'), ['en', 'es']); assert.deepEqual(playLangs('paow'), ['sv', 'en']); assert.deepEqual(playLangs('nobody'), ['en']);
    const tables = createStudioTables(join(dir, 't.json'));
    const s = tables.createTemp({ ...PLAY, dealer: 'skorpionlive', lang: 'es' });
    assert.equal(s.dealer, 'skorpionlive'); assert.equal(s.lang, 'es'); assert.equal(s.temp, true); assert.equal(s.name, 'Play');
    assert.match(tables.gameUrl(s), /dealer=skorpionlive&room=azure&lang=es/);
    assert.throws(() => tables.createTemp({ ...PLAY, dealer: 'betssondam', lang: 'sv' }), /Invalid lang/, 'no Swedish on these two');
    assert.throws(() => tables.createTemp({ ...PLAY, dealer: 'adebayor' }), /Invalid dealer/, 'not in LOCAL_DEALERS: refused');
    assert.equal(existsSync(join(dir, 't.json')), false, 'a local dealer\'s play table is not saved either');
  } finally {
    if (env === undefined) delete process.env.LOCAL_DEALERS; else process.env.LOCAL_DEALERS = env;
    if (live === undefined) delete globalThis.LOCAL_LIVE; else globalThis.LOCAL_LIVE = live;
    rmSync(dir, { recursive: true, force: true });
  }
});
