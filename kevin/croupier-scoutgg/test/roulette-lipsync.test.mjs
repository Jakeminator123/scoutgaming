// Lip sync for the roulette dealer's chat replies (Emil 2 Nov): the chain of clips she shows while she talks, laid the
// same way by the server (the worker's map) and the page (what it plays). (Copied into kevin-staging as
// test/roulette-lipsync.test.mjs.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { laggKedja, kartaAv, rutaVid, langd } from '../public/roulette/js/kedja.mjs';
import { readFileSync } from 'node:fs';
import { mock } from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRouletteLipsync, forsprang, _koda, NIVAER, bedom } from '../server/roulette-lipsync.mjs';
import { spawnSync } from 'node:child_process';
import { splitAccessUnits } from '../public/roulette/js/lappar.mjs';

test('GPU only for active players: an open page orders nothing, a bet does, released 5 min after it or 3 min after the last poll', async () => {
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 1_000_000 });
  try {
    const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
    const katalog = JSON.parse(readFileSync(path.join(PUBLIC, 'roulette', 'katalog.json'), 'utf8'));
    const anrop = [];
    const fetchImpl = async (url) => { anrop.push(String(url).replace(/^.*\/v2\/[^/]+\//, '')); return { ok: true, json: async () => ({ id: `jobb${anrop.length}` }) }; };
    const lip = createRouletteLipsync({ apiKey: 'k', endpointId: 'e', publicBase: () => 'https://x', publicDir: PUBLIC, katalog, voice: async () => Buffer.alloc(0), log: () => {}, fetchImpl });
    const vila = () => new Promise((r) => setImmediate(r));          // the fake RunPod's answers settle between ticks
    const gaa = async (ms) => { for (let t = 0; t < ms; t += 5000) { lip.narvaro(); mock.timers.tick(5000); await vila(); await vila(); } };
    const tyst = async (ms) => { for (let t = 0; t < ms; t += 5000) { mock.timers.tick(5000); await vila(); await vila(); } };
    // a page open for an hour, polling, no bet, no chat: no worker ordered
    await gaa(3_600_000);
    assert.equal(anrop.filter((a) => a === 'run').length, 0, 'an open page alone');
    // a bet: a worker is ordered; 5 min later (the page still open, nobody active) the order is cancelled
    lip.warm(); await gaa(10_000);
    assert.equal(anrop.filter((a) => a === 'run').length, 1, 'a bet orders a worker');
    await gaa(300_000);
    assert.ok(anrop.some((a) => a.startsWith('cancel/')), 'released 5 min after the last activity');
    // a chat message, then nobody has the game open: released after 3 min, not 5
    const n = anrop.length; lip.warm(); await gaa(10_000);
    await tyst(200_000);
    assert.ok(anrop.slice(n).some((a) => a.startsWith('cancel/')), 'released 3 min after the last poll');
    assert.equal(lip._rorlig.s.get('astrid2r').active, 0);
  } finally { mock.timers.reset(); }
});

const idle = ['idle_vantar_f141_s36003_gron.mp4', 'idle_vantar_f90_s31001_gron.mp4', 'idle_lugn_f141_s33001_gron.mp4',
  'idle_stol_f141_s35001_gron.mp4', 'idle_haret_f124_s31001_gron.mp4', 'idle_kollar_f107_s31002_gron.mp4'];
const kast = 'kast_v13_s13104_gron.mp4';
const lugn = (f) => /_(vantar|lugn)_/.test(f);

test('the same seed lays the same chain, gapless, starting with the clip on screen', () => {
  const a = laggKedja({ idle, forst: { fil: idle[3], startAt: 1000 }, till: 20000, seed: 'x' });
  assert.deepEqual(a, laggKedja({ idle, forst: { fil: idle[3], startAt: 1000 }, till: 20000, seed: 'x' }));
  assert.equal(a[0].fil, idle[3]); assert.equal(a[0].startAt, 1000);
  for (let i = 1; i < a.length; i++) { assert.equal(a[i].startAt, a[i - 1].endAt); assert.notEqual(a[i].fil, a[i - 1].fil); }
  assert.ok(a.at(-1).endAt >= 20000);
});

test('a calm clip is cut at the throw; a gesture plays to its end and the throw waits; after it only calm clips', () => {
  const c = laggKedja({ idle, forst: { fil: idle[0], startAt: 0 }, till: 12000, kast: { at: 2500, fil: kast }, seed: 'y' });
  assert.deepEqual([c[0].endAt, c[1].fil, c[1].startAt], [2500, kast, 2500]);
  assert.ok(c.slice(2).every((k) => lugn(k.fil)));
  const g = laggKedja({ idle, forst: { fil: idle[3], startAt: 0 }, till: 12000, kast: { at: 2500, fil: kast }, seed: 'y' });
  assert.deepEqual([g[0].endAt, g[1].fil, g[1].startAt], [langd(idle[3]), kast, langd(idle[3])]);
  // a throw later on: the clips before it end by the throw (or a calm one is cut), never a gesture over it
  for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
    const k = laggKedja({ idle, forst: { fil: idle[1], startAt: 0 }, till: 25000, kast: { at: 13000, fil: kast }, seed });
    const i = k.findIndex((x) => x.fil === kast);
    assert.equal(k[i].startAt, 13000, seed);
    assert.ok(k.slice(1, i).every((x) => x.endAt <= 13000 + 1 && (x.endAt === x.startAt + langd(x.fil) || lugn(x.fil))), seed);
  }
});

test('the worker map covers exactly the frames on screen', () => {
  const k = laggKedja({ idle, forst: { fil: idle[0], startAt: 0 }, till: 8000, kast: { at: 3000, fil: kast }, seed: 'z' });
  const karta = kartaAv(k, 1000, 24 * 5);
  assert.equal(karta.reduce((a, s) => a + s[2], 0), 120);
  assert.deepEqual(karta[0], ['idle_vantar_f141_s36003_gron', 24, 48]);   // 1000 ms → frame 24, until the throw at 3000
  assert.deepEqual(karta[1], ['kast_v13_s13104_gron', 0, 72]);
  assert.deepEqual(rutaVid(k, 3000 + 1000 * 10 / 24 + 1), ['kast_v13_s13104_gron', 10]);
});

test('the lead is laid for the slowest page: a fast one gets the short lead, a slow one more for a longer line (Emil 3 Nov)', () => {
  assert.ok(forsprang(4, 0) < 2400, 'a fast page: within the minimum lead');
  assert.equal(forsprang(2, 400), forsprang(8, 400), 'a page faster than the talk: the line length does not matter');
  assert.ok(forsprang(8, 900) > forsprang(2, 900) + 5000, 'slower than the talk: every piece adds');
  assert.ok(forsprang(3, 900) > 2400 && forsprang(3, 900) < 6000);
  assert.equal(forsprang(3, 'x'), forsprang(3, 0));
});

test('a mouth piece in a lower quality keeps its frames and format, and is smaller (slow internet, Emil 3 Nov)', async (t) => {
  // a piece like the worker's: 12 frames 256x512, baseline, an access unit delimiter before every frame
  const g = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=256x512:rate=24', '-frames:v', '12', '-c:v', 'libx264', '-profile:v', 'baseline',
    '-crf', '20', '-pix_fmt', 'yuv420p', '-g', '12', '-x264-params', 'aud=1:keyint=12:min-keyint=12:scenecut=0:repeat-headers=1', '-f', 'h264', 'pipe:1'], { maxBuffer: 1 << 24 });
  if (g.error || g.status !== 0) { t.skip('no ffmpeg with libx264 here'); return; }
  const orig = new Uint8Array(g.stdout);
  assert.equal(NIVAER.length, 3);
  for (const q of [1, 2]) {
    const b = await _koda(Buffer.from(orig), q);
    assert.ok(b && b.length < orig.length, `level ${q} is smaller`);
    const units = splitAccessUnits(new Uint8Array(b));
    assert.equal(units.length, 12, `level ${q}: 12 frames`);
    assert.ok(units[0].key, `level ${q}: a key frame first`);
  }
  assert.equal(await _koda(Buffer.from(orig), 0), null, 'level 0 is the original');
});

test('the workers are tested: outside Europe, slow frames, a slow first piece or a timeout make one poor (Emil 3 Nov)', () => {
  assert.deepEqual(bedom({ dc: 'EUR-IS-2' }).skal, []);
  assert.match(bedom({ dc: 'US-TX-3' }).skal[0], /utanför Europa/);
  const ok = { first: 700 }, sen = { first: 2600 }, gammal = { first: 9000 };
  // only its own lines count (those after the newest one before it came), and only when it is alone
  assert.deepEqual(bedom({ dc: 'EUR-IS-2', ensam: true, recent: [ok, ok, ok, gammal, gammal, gammal], fore: gammal, info: { rutor_per_s: 60 } }).skal, []);
  assert.match(bedom({ dc: 'EUR-IS-2', ensam: true, recent: [sen, sen, ok], info: { rutor_per_s: 60 } }).skal.join(), /första biten 2600 ms/);
  assert.match(bedom({ dc: 'EUR-IS-2', ensam: true, recent: [], info: { rutor_per_s: 20 } }).skal.join(), /20 rutor\/s/);
  assert.match(bedom({ dc: 'EU-RO-1', ensam: true, recent: [{ first: null, error: 'timeout' }] }).skal.join(), /1 timeout/);
  assert.deepEqual(bedom({ dc: 'EU-RO-1', ensam: false, recent: [sen, sen, sen] }).skal, []);   // two up: the timings are not one's
});
