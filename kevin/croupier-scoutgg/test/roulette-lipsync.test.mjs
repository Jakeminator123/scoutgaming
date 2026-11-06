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
import { createRouletteLipsync, bordLead, forsprang, _koda, NIVAER, bedom, fonster, forbi, lucka, FRI, MIN_LUCKA } from '../server/roulette-lipsync.mjs';
import { createLandning } from '../server/roulette-landning.mjs';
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

test('the test line judges a new worker at once: a slow first piece, a long ping or no answer make it poor (Emil 3 Nov)', () => {
  const ok = { status: 'klar', forsta: 650, hela: 2100, rtt: 40 };
  assert.deepEqual(bedom({ dc: 'EUR-NO-1', ensam: true, prov: ok }).skal, []);
  assert.match(bedom({ dc: 'EUR-NO-1', ensam: true, prov: { ...ok, forsta: 2400 } }).skal.join(), /provet: första biten 2400 ms/);
  assert.match(bedom({ dc: 'EUR-NO-1', ensam: true, prov: { ...ok, rtt: 220 } }).skal.join(), /ping 220 ms/);
  assert.match(bedom({ dc: 'EUR-NO-1', ensam: true, prov: { status: 'klar', fel: 'timeout' } }).skal.join(), /provet: timeout/);
  assert.deepEqual(bedom({ dc: 'EUR-NO-1', ensam: true, prov: { status: 'pågår' } }).skal, []);   // not judged before it is done
});

test('No more bets and the landing are kept free, in the spinning round too; she may talk over the throw (Emil 3 Nov evening)', () => {
  const K = 100_000, t = K - 10_000;
  const oppen = { nr: 2, kastAt: K, beslutAt: K - 1500, spelas: null, sen: false };
  const f = fonster([oppen], t);
  assert.deepEqual(f, [[K + FRI.utropFran, K + FRI.utropTill], [K + FRI.landFran, K + FRI.landTill]]);
  // a reply over the throw itself that is over before "No more bets": said now
  assert.equal(forbi(f, K - 2000, 4.5), K - 2000);
  // one that would run into it: right after it (before the landing if it fits there), else after the landing
  assert.equal(forbi(f, K - 2000, 5.5), K + FRI.landTill);                // 5.5 s does not fit between them
  assert.equal(forbi(f, K + 4000, 0.8), K + FRI.utropTill);                 // 0.8 s does
  assert.equal(forbi(f, K + 7100, 0.8), K + 7100);
  // the round's own landing when it is known
  const L = { kontaktMs: 9300, vilaMs: 10_100 };
  assert.deepEqual(fonster([oppen], t, () => L)[1], [K + 9300 - FRI.foreKontakt, K + 10_100 + FRI.efterVila]);
  // the round that spins (decided, number drawn) still counts after the close; one that will not spin leaves it free
  const snurrar = { ...oppen, nr: 1, spelas: true, mal: 17 };
  assert.equal(fonster([snurrar, { ...oppen, nr: 3, kastAt: K + 38_000, beslutAt: K + 36_500 }], K + 6000).length, 4);
  assert.deepEqual(fonster([{ ...oppen, spelas: false }], t), []);
  // nobody bet before the decision: a throw no longer comes (a late one says sen)
  assert.deepEqual(fonster([oppen], K - 1000), []);
  assert.equal(fonster([{ ...oppen, kastAt: K + 6000, sen: true, spelas: true }], K).length, 2);
});

test('the brain gets the gap: a reply fits before the next span, a gap too short is skipped, a long one has no limit', () => {
  const K = 100_000, f = [[K + 3000, K + 7100], [K + 8700, K + 10_500]];
  assert.deepEqual(lucka(f, K - 5000), { startAt: K - 5000, maxMs: 8000 - 250 });       // 8 s before "No more bets"
  assert.deepEqual(lucka(f, K + 1500), { startAt: K + 10_500, maxMs: null });           // 1.5 s, then 1.6 s: after the landing
  assert.deepEqual(lucka(f, K + 4000), { startAt: K + 10_500, maxMs: null });           // during it: after the landing
  assert.equal(lucka([], K).maxMs, null);
  assert.ok(MIN_LUCKA >= 2000);
});

test('the server plans the landing as the page does, in a worker thread', async () => {
  const dir = path.dirname(fileURLToPath(import.meta.url)), pub = path.join(dir, '../public');
  const katalog = JSON.parse(readFileSync(path.join(pub, 'roulette/katalog.json'), 'utf8'));
  const kast = katalog.dealers[katalog.standard.dealer].kast.map((u) => JSON.parse(readFileSync(path.join(pub, u), 'utf8')));
  const landning = createLandning({ fysik: path.join(pub, 'roulette/3d/roulette-fysik.mjs'), kast });
  const U = { seed: 4242, forra: 17, kast: 0 };
  assert.equal(landning(U), null);                                      // planned now, the first call
  let L = null;
  for (let i = 0; i < 200 && !L; i++) { await new Promise((ok) => setTimeout(ok, 50)); L = landning(U); }
  assert.ok(L, 'planned');
  assert.ok(L.kontaktMs > 6000 && L.kontaktMs < 14_000 && L.vilaMs >= L.kontaktMs && L.vilaMs < 16_000, JSON.stringify(L));
});

test('"No more bets": only the short variant, and only where its mouth moves is kept free; a talk over the throw has its clip (Emil 3 Nov late)', async () => {
  const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
  const katalog = JSON.parse(readFileSync(path.join(PUBLIC, 'roulette', 'katalog.json'), 'utf8')), u = katalog.dealers.astrid2.utrop;
  assert.deepEqual(u.nomorebets, ['nomorebets-1']);
  const { talSpann } = await import('../public/roulette/js/utrop.mjs');
  const meta = JSON.parse(readFileSync(path.join(PUBLIC, u.mapp, 'nomorebets-1.json'), 'utf8'));
  assert.deepEqual(talSpann(meta), [1208, 3292]);                     // frames 29-78 of its clip
  const lip = createRouletteLipsync({ apiKey: 'k', endpointId: 'e', publicBase: () => 'https://x', publicDir: PUBLIC, katalog, voice: async () => Buffer.alloc(0), log: () => {}, fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
  const K = 1_000_000, U = { nr: 1, kastAt: K, beslutAt: K - 1500, spelas: true, kast: 0 };
  assert.deepEqual(lip._utropVid(U), [3400 + 1208, 3400 + 3292]);    // the voice ~5 s in, the mouth closed 6.7 s in
  const f = fonster([U], K - 5000, () => null, lip._utropVid);
  assert.deepEqual(f[0], [K + 4608 - FRI.foreUtrop, K + 6692 + FRI.efterUtrop]);
  // the table's chain over the throw (roulette-kropp.mjs): the throw clip until it glides over (3.4 s), then the clip of
  // "No more bets", then calm clips
  const m = lip._kropp.kedja('t1', [{ ...U, stangerAt: K + 5000 }], K - 5000).kedja, i = m.findIndex((k) => k.kast);
  assert.equal(m[i].startAt, K); assert.equal(m[i].endAt, K + 3400);
  assert.deepEqual([m[i + 1].fil, m[i + 1].startAt], [u.klipp, K + 3400]);
  for (let j = 1; j < m.length; j++) assert.equal(m[j].startAt, m[j - 1].endAt, 'gapless');
  assert.ok(m.at(-1).endAt >= K + 12_000 && m.slice(i + 2).every((k) => lugn(k.fil)));
});

test('a late bet: "No more bets" is said while she throws, in the throw clip, its words over before the ball leaves her hand (Emil 5 Nov)', async () => {
  const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
  const katalog = JSON.parse(readFileSync(path.join(PUBLIC, 'roulette', 'katalog.json'), 'utf8')), d = katalog.dealers.astrid2, u = d.utrop;
  const { talSpann } = await import('../public/roulette/js/utrop.mjs');
  const kast = d.kast.map((x) => JSON.parse(readFileSync(path.join(PUBLIC, x), 'utf8')));
  // one variant per throw clip, on that clip, the words ending just before the release
  for (const k of kast) {
    const take = k.klipp.replace(/\.mp4$/, ''), meta = JSON.parse(readFileSync(path.join(PUBLIC, u.mapp, `${u.sen[take]}.json`), 'utf8'));
    assert.equal(meta.klipp, take);
    const ord = (meta.ljudFore + meta.dur - 0.1) * 1000;
    assert.ok(ord <= k.kontrakt.ballReleaseMs && ord > k.kontrakt.ballReleaseMs - 200, `${take}: words end ${ord} ms, release ${k.kontrakt.ballReleaseMs}`);
    const sp = talSpann(meta); assert.ok(sp[0] < 500 && sp[1] < k.kontrakt.ballReleaseMs + 400, `${take}: mouth ${sp}`);
  }
  const lip = createRouletteLipsync({ apiKey: 'k', endpointId: 'e', publicBase: () => 'https://x', publicDir: PUBLIC, katalog, voice: async () => Buffer.alloc(0), log: () => {}, fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
  const K = 1_000_000, S = K - 1000, U = { nr: 1, kastAt: K, stangerAt: S, beslutAt: S - 6500, spelas: true, sen: true, kast: 1 };
  // the span kept free is in the throw itself (no glide into the calm clip), ~1-2 s after the close
  const sp = lip._utropVid(U);
  assert.ok(sp[0] < 500 && sp[1] < 2600, `late span ${sp}`);
  assert.ok(lip._utropVid({ ...U, sen: false })[0] > 4000, 'an ordinary round keeps the calm clip after the throw');
  // the table's chain over a late throw keeps the throw clip to its end: no clip of "No more bets" after it
  const m = lip._kropp.kedja('t2', [U], K - 3000).kedja, i = m.findIndex((k) => k.kast);
  assert.deepEqual([m[i].fil, m[i].startAt, m[i].endAt], [kast[1].klipp, K, K + kast[1].kontrakt.durationMs]);
  assert.ok(!m.some((k) => k.fil === u.klipp && k.startAt === K + 3400));
});

test('the warm worker gets more time while it runs (Emil 5 Nov): added to the end, capped at 4 h left, refused when off', async () => {
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 5_000_000 });
  try {
    const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
    const katalog = JSON.parse(readFileSync(path.join(PUBLIC, 'roulette', 'katalog.json'), 'utf8'));
    let min = 0;
    const fetchImpl = async (url, init) => {
      const q = String(init?.body ?? '');
      if (String(url).includes('graphql')) {
        const m = q.match(/workersMin: (\d+)/);
        if (m) { min = +m[1]; return { ok: true, json: async () => ({ data: { saveEndpoint: { id: 'e', workersMin: min } } }) }; }
        return { ok: true, json: async () => ({ data: { myself: { endpoints: [{ id: 'e', name: 'e', templateId: 't', gpuIds: 'x', workersMin: min, workersMax: 3, idleTimeout: 5, scalerType: 'QUEUE_DELAY', scalerValue: 4, executionTimeoutMs: 1 }] } } }) };
      }
      return { ok: true, json: async () => ({}) };
    };
    const lip = createRouletteLipsync({ apiKey: 'k', endpointId: 'e', publicBase: () => 'https://x', publicDir: PUBLIC, katalog, voice: async () => Buffer.alloc(0), log: () => {}, fetchImpl });
    assert.throws(() => lip.varmMer(30), (e) => e.status === 409);
    const v0 = await lip.varmStart(30);
    assert.equal(v0.kvarMs, 30 * 60_000); assert.equal(min, 1);
    mock.timers.tick(10 * 60_000);                                   // 20 min left
    const v1 = lip.varmMer(30);
    assert.equal(v1.kvarMs, 50 * 60_000); assert.equal(v1.lagt, 30); assert.equal(v1.tak, false); assert.equal(v1.totaltMs, 60 * 60_000);
    assert.equal(min, 1, 'the worker itself is not touched');
    const v2 = lip.varmMer(240);                                     // over the cap: 4 h left at most
    assert.equal(v2.kvarMs, 240 * 60_000); assert.equal(v2.tak, true); assert.equal(v2.lagt, 190);
    mock.timers.tick(240 * 60_000 + 6000);                           // the time runs out: off
    await Promise.resolve(); await Promise.resolve();
    assert.equal(lip.status().varm.pa, false);
  } finally { mock.timers.reset(); }
});

test("a reply is a line to the whole table, on the table's own clips; a round decided otherwise gives it a new map from there (Emil 5 Nov)", async () => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 2_000_000 });
  try {
    const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
    const katalog = JSON.parse(readFileSync(path.join(PUBLIC, 'roulette', 'katalog.json'), 'utf8'));
    const lip = createRouletteLipsync({ apiKey: 'k', endpointId: 'e', publicBase: () => 'https://x', publicDir: PUBLIC, katalog,
      voice: async () => Buffer.alloc(48000 * 3), log: () => {}, fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
    const sagt = [];
    lip._rorlig.ready = () => true; lip._rorlig.speak = async (...a) => { sagt.push(a); };
    const now = Date.now(), K = now + 5000;
    const U = { nr: 1, oppnarAt: K - 15_000, kastAt: K, beslutAt: K - 1500, stangerAt: K + 5000, spelas: null, sen: false, spelare: 1, kast: 0 };
    lip.setRundor(() => [U]);
    lip._kropp.kedja('demo', [U]);
    const t = await lip.tal({ key: 'demo', text: 'Emil, the zero just likes you.', kind: 'answer' });
    assert.ok(t.bord && t.kind === 'answer' && t.lapp, 'said to the whole table, with the mouth');
    assert.equal(t.startAt - now, bordLead(3, 0, true), 'as soon as every page can have the mouth');
    assert.deepEqual(t.kedja, lip._kropp.over('demo', t.kartaStart - 1000, t.endAt + 1500), "on the table's own clips");
    assert.ok(t.kedja.some((e) => e.kast && e.startAt === K), 'the throw (bets on the table) while she talks');
    assert.deepEqual(lip.bordTal('demo').map((x) => x.id), [t.id], 'in the round state for every page');
    assert.equal(sagt.length, 1);
    // the bet is taken back before the decision: no throw; the table's chain changes there and the talk gets a new map
    U.spelare = 0;
    const r = lip._kropp.kedja('demo', [U]);
    assert.ok(r.andrad !== null && r.andrad <= K + 1);
    lip.omkarta('demo', r.andrad);
    assert.equal(sagt.length, 2);
    assert.ok(!t.kedja.some((e) => e.kast), 'its chain without the throw');
    assert.equal(sagt[1][4].fran, Math.max(0, Math.floor(((r.andrad - t.kartaStart) * 24) / 1000) - 6));
    lip.omkarta('demo', r.andrad);
    assert.equal(sagt.length, 2, 'nothing new: no new map');
  } finally { mock.timers.reset(); }
});

test('the loading screen opens only on an approved worker (Emil 6 Nov): resting, ordered, connected, tested, replaced, ready', async () => {
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 9_000_000 });
  try {
    const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
    const katalog = JSON.parse(readFileSync(path.join(PUBLIC, 'roulette', 'katalog.json'), 'utf8'));
    let pa = true;
    const lip = createRouletteLipsync({ apiKey: 'k', endpointId: 'e', publicBase: () => 'https://x', publicDir: PUBLIC, katalog, voice: async () => Buffer.alloc(0),
      log: () => {}, on: () => pa, fetchImpl: async () => ({ ok: true, json: async () => ({ id: 'jobb' }) }) });
    const R = lip._rorlig, V = lip._vakt;
    assert.deepEqual(lip.gpu(), { redo: false, steg: 'vilar' }, 'nobody active: she rests (the page shows a button)');
    lip.warm();
    assert.equal(lip.gpu().steg, 'hyr', 'ordered from RunPod');
    R.s.get('astrid2r').workers.push({ ws: null, info: null, at: Date.now() });
    assert.equal(lip.gpu().steg, 'ansluter', 'a worker dialed in, measuring itself');
    R.ready = () => true;
    assert.equal(lip.gpu().steg, 'provar', 'connected, the vakt has not looked yet');
    assert.equal(lip.redo(), false);
    V.antal = 1; V.arbetare.set('w1', { id: 'w1', dc: 'EU-RO-1', prov: { status: 'pågår' }, betyg: 'ok' });
    assert.equal(lip.gpu().steg, 'provar', 'the test line is running (ok before the test does not count)');
    V.arbetare.get('w1').prov = { status: 'klar', forsta: 2400 }; V.arbetare.get('w1').betyg = 'provet: första biten 2400 ms';
    assert.equal(lip.gpu().steg, 'byter', 'a poor worker: replaced, the screen waits');
    V.arbetare.get('w1').behallen = true;
    assert.deepEqual(lip.gpu(), { redo: true, steg: 'redo', varm: false }, 'kept after two poor ones: open');
    V.arbetare.set('w1', { id: 'w1', dc: 'EU-RO-1', prov: { status: 'klar', forsta: 600 }, betyg: 'ok' });
    assert.equal(lip.redo(), true, 'tested and approved');
    V.antal = 2; V.arbetare.set('w2', { id: 'w2', dc: 'US-TX-3', betyg: 'utanför Europa (US-TX-3)' });
    assert.equal(lip.redo(), false, 'two running (no test possible): one outside Europe is not approved');
    V.arbetare.get('w2').dc = 'EUR-IS-1';
    assert.equal(lip.redo(), true, 'two in Europe');
    V.fel = 'rest.runpod.io: 503';
    V.arbetare.clear(); V.antal = 0;
    assert.equal(lip.redo(), true, 'the vakt cannot reach RunPod: connected is enough (never a screen that waits for ever)');
    V.fel = null;
    R.ready = () => false;
    assert.equal(lip.gpu(true).steg, 'ansluter');
    assert.ok(Date.now() - V.vantar < 1000, 'a waiting page marks it (the vakt looks every 3 s)');
    pa = false;
    assert.deepEqual(lip.gpu(), { redo: true, av: true }, 'lip sync off: no loading screen');
  } finally { mock.timers.reset(); }
});
