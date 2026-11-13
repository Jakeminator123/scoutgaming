// Emil 6 Nov, the blackjack as alive as the roulette (Astrid 2.0): her voice never without her mouth (lip-layer.js hinner),
// the page's measure of slow internet (lip-layer.js measure), her own talk at the table (blackjack-prat.mjs) and the lead
// for the slowest page (shared-table.mjs addTalk). WebCodecs is stubbed: a piece of n access units decodes to n frames.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSharedTable } from '../server/shared-table.mjs';
import { createBlackjackPrat, AKTIV_MS } from '../server/blackjack-prat.mjs';

globalThis.VideoDecoder = class { constructor({ output }) { this.output = output; } configure() {} decode() { this.output({ close() {} }); } async flush() {} close() {} };
globalThis.EncodedVideoChunk = class { constructor(o) { Object.assign(this, o); } };
globalThis.createImageBitmap = async () => ({ close() {} });
globalThis.fetch = async () => ({ ok: true, json: async () => ({ klar: true, delar: [] }) });   // catchUp: nothing more to fetch
const { createLipTracks } = await import('../public/lip-layer.js');

// n frames of H.264 as access units (a delimiter, then an IDR slice): what splitAccessUnits cuts and the stub decodes
const piece = (n) => new Uint8Array(Array.from({ length: n }, () => [0, 0, 0, 1, 0x09, 0xf0, 0, 0, 0, 1, 0x65, 0x88]).flat());
const tags = (from, n) => Array.from({ length: n }, (_, i) => ({ tagning: 'vila', ruta: from + i, rect: [0, 0, 10, 10] }));
const settle = () => new Promise((r) => setTimeout(r, 10));

test('her voice starts only with her mouth: half a second ahead, and the pieces coming as fast as she speaks', async () => {
  let now = 0;
  const lips = createLipTracks(); lips.setClock(() => now);
  const t = { id: 'a', kartaStart: 0, startAt: 220, endAt: 4220 };   // 4 s of talk, 101 frames
  lips.talk(t);
  now = 220;
  assert.equal(lips.hinner('a'), false, 'no mouth yet');
  lips.push({ talk: 'a', del: 0, fran: 0, rutor: tags(0, 12) }, piece(12)); await settle();
  assert.equal(lips.hinner('a'), false, 'frames 0-11 at frame 5: under half a second ahead');
  assert.equal(lips.hinner('a', undefined, 1), true, 'a recorded call on its card: its mouth has begun, that is enough');
  lips.push({ talk: 'a', del: 1, fran: 12, rutor: tags(12, 12) }, piece(12)); await settle();
  assert.equal(lips.hinner('a'), true, '19 frames ahead, the pieces came at once (a worker ahead of her voice)');

  const slow = createLipTracks(); now = 0; slow.setClock(() => now);
  slow.talk({ ...t, id: 'b' });
  slow.push({ talk: 'b', del: 0, fran: 0, rutor: tags(0, 12) }, piece(12)); await settle();
  now = 1000; slow.push({ talk: 'b', del: 1, fran: 12, rutor: tags(12, 12) }, piece(12)); await settle();
  now = 2000; slow.push({ talk: 'b', del: 2, fran: 24, rutor: tags(24, 12) }, piece(12)); await settle();
  now = 220;   // asked at her start: 30 frames ahead, but the pieces come at 12 a second: she would outrun her mouth
  assert.equal(slow.hinner('b'), false);
  for (let d = 3; d * 12 <= 100; d++) { slow.push({ talk: 'b', del: d, fran: d * 12, rutor: tags(d * 12, 12) }, piece(12)); await settle(); }
  assert.equal(slow.hinner('b'), true, 'all of it is here');
  assert.equal(createLipTracks().hinner('nope'), false, 'an unknown talk');
});

test('the page measures how long a piece takes and asks for a lower level at once, a higher one only after a calm while', async () => {
  let now = 10_000;
  const lips = createLipTracks(); lips.setClock(() => now);
  const seen = []; lips.onNat((n) => seen.push(n));
  lips.talk({ id: 'c', kartaStart: 0, startAt: 220, endAt: 30_000 });
  // q: the level the server coded the piece in (the page's level when it was sent; a piece in flight keeps the old one)
  const send = async (del, ms, q = lips.natet().q) => { lips.push({ talk: 'c', del, fran: del * 12, rutor: tags(del * 12, 12), sent: now - ms, q }, piece(12)); await settle(); };
  await send(0, 120); await send(1, 140);
  assert.equal(lips.natet().q, 0, 'a quick page keeps the worker\'s own pieces');
  await send(2, 700); await send(3, 720); await send(4, 750, 0);
  assert.equal(lips.natet().q, 1, 'slow: level 1 (a full piece still in flight is not read as a slow level-1 piece)');
  assert.ok(seen.some((n) => n.q === 1));
  for (let d = 5; d < 10; d++) await send(d, 360);
  assert.equal(lips.natet().q, 2, '360 ms at level 1 is ~970 ms a full piece: level 2');
  for (let d = 10; d < 16; d++) await send(d, 60);
  assert.equal(lips.natet().q, 2, 'quick again, but not yet for long');
  now += 21_000;
  for (let d = 16; d < 20; d++) await send(d, 60);
  assert.ok(lips.natet().q < 2, 'after a calm while it climbs back');
});

// the director is named here: a question when there is someone to ask and nobody decides, else a comment
const valj = (o) => { valj.sist = o; return o.beslut || !o.namngivna ? { inslag: 'kommentar', ord: 11 } : { inslag: 'fraga', ord: 18 }; };
function prat({ phase = 'bets', plan = null, round = null, worker = true } = {}) {
  let now = 1_000_000;
  const said = [], asked = [];
  const p = createBlackjackPrat({ valj, now: () => now, random: () => 0.1, sleep: async () => { now += 2000; },
    chat: { prat: async (o) => { asked.push(o); return { text: `line ${asked.length}` }; } },
    speak: async (room, text) => { said.push(text); return { id: 'x' }; }, worker: () => worker, ledig: () => 0,
    view: () => ({ phase, plan, round, players: [{ id: 'p', name: 'Marco' }], owners: [] }) });
  return { p, said, asked, at: (ms) => { now += ms; }, now: () => now };
}

test('her own talk: only for active players, after a quiet while, never while she deals, and only with a warm worker', async () => {
  const g = 'g'.repeat(64);
  let x = prat();
  x.p.sedd('t', g); x.at(31_000); x.p.tick('t'); await settle();
  assert.equal(x.said.length, 0, 'a page left open is not a player');
  x.p.aktiv('t', g, 'Marco'); x.p.tick('t'); await settle();
  assert.equal(x.asked.at(-1).kind, 'smaprat');
  assert.match(x.asked.at(-1).facts.bord, /between rounds/);
  assert.equal(x.asked.at(-1).facts.fraga, 'Marco', 'a question to a player by name');
  assert.deepEqual(x.said, ['line 1']);
  x.p.tick('t'); await settle();
  assert.equal(x.said.length, 1, 'not on top of the line she just said: a breath first');
  // Emil 13 Nov (the show): her next line comes a breath after the last one, not 45-80 s later
  x.at(5_000); x.p.sedd('t', g); x.p.tick('t'); await settle();
  assert.equal(x.said.length, 2, 'five seconds later she is talking again');
  x.at(50_000); x.p.chattat('t'); x.at(5_000); x.p.sedd('t', g); x.p.tick('t'); await settle();
  assert.equal(x.said.length, 2, 'quiet within 8 s of a chat message (her answer to it comes then)');
  x.at(4_000); x.p.sedd('t', g); x.p.tick('t'); await settle();
  assert.equal(x.said.length, 3, 'then she talks again');
  x.at(AKTIV_MS); x.p.sedd('t', g); x.p.tick('t'); await settle();
  assert.equal(x.said.length, 3, 'five minutes without a move: not active any more');

  x = prat({ plan: { endAt: Infinity } }); x.p.sedd('t', g); x.at(31_000); x.p.aktiv('t', g, 'Marco'); x.p.tick('t'); await settle();
  assert.equal(x.asked.length, 0, 'never while she deals');
  x = prat({ worker: false }); x.p.sedd('t', g); x.at(31_000); x.p.aktiv('t', g, 'Marco'); x.p.tick('t'); await settle();
  assert.equal(x.asked.length, 0, 'no worker: no tokens, no text');
  x = prat({ phase: 'round', round: { phase: 'decisions', hands: [], dealer: [] } }); x.p.sedd('t', g); x.at(31_000); x.p.aktiv('t', g, 'Marco'); x.p.tick('t'); await settle();
  assert.equal(x.asked.length, 1, 'while someone decides she may talk');
  assert.equal(x.asked[0].facts.fraga, null, 'but never a question that hurries them');
  assert.deepEqual([valj.sist.beslut, valj.sist.kort, x.asked[0].facts.inslag, x.asked[0].facts.ord], [true, true, 'kommentar', 11], 'the director is told someone decides: a short line, nothing that asks');
  x = prat({ phase: 'round', round: { phase: 'dealer', hands: [], dealer: [] } }); x.p.sedd('t', g); x.at(31_000); x.p.aktiv('t', g, 'Marco'); x.p.tick('t'); await settle();
  assert.equal(x.asked.length, 0, 'not while she plays her own hand');
});

test('a player who sits down is welcomed by name once, from her memory, as soon as a worker is up', async () => {
  const g = 'h'.repeat(64), x = prat();
  await x.p.valkommen('t', g, 'Lina');
  assert.equal(x.asked[0].kind, 'valkommen');
  assert.deepEqual([x.asked[0].facts.namn, x.asked[0].facts.fragaGast], ['Lina', g]);
  assert.deepEqual(x.said, ['line 1']);
  await x.p.valkommen('t', g, 'Lina');
  assert.equal(x.asked.length, 1, 'a reload or a new box is not a new guest');
});

// Beta report sv2-770 (11 Nov): the dealer greeted twice when you sat down (only with the voice): her small talk asked the
// new player something while the welcome still waited for a cold worker, then the welcome came too.
test('while a welcome waits for the worker she makes no small talk; her show goes on a breath after it', async () => {
  const g = 'k'.repeat(64);
  let worker = false, now = 1_000_000, wake = null;
  const said = [], asked = [];
  const p = createBlackjackPrat({ now: () => now, random: () => 0.1, sleep: () => new Promise((r) => { wake = r; }),
    chat: { prat: async (o) => { asked.push(o); return { text: `line ${asked.length}` }; } },
    speak: async (room, text) => { said.push(text); return { id: 'x' }; }, worker: () => worker, ledig: () => 0,
    view: () => ({ phase: 'bets', plan: null, round: null, players: [{ id: 'p', name: 'Lina' }], owners: [] }) });
  p.sedd('t', g);
  const v = p.valkommen('t', g, 'Lina');           // waits for a worker (cold GPU)
  now += 31_000; worker = true; p.sedd('t', g); p.tick('t'); await settle();
  assert.equal(asked.length, 0, 'no small talk while her welcome is on its way');
  now += 2000; wake(); await v; await settle();
  assert.deepEqual(asked.map((a) => a.kind), ['valkommen'], 'one greeting');
  p.sedd('t', g); p.tick('t'); await settle();
  assert.equal(asked.length, 1, 'no small talk right on top of it');
  now += 6_000; p.sedd('t', g); p.tick('t'); await settle();
  assert.deepEqual(asked.map((a) => a.kind), ['valkommen', 'smaprat'], 'then her show goes on');
});

test('an answer starts late enough for the slowest page (lead), never before the table\'s own lead', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lead-'));
  const s = createSharedTable(join(dir, 't.sqlite'), { manifest: { deal: [], repliker: [], idle: [] }, now: () => 100_000 });
  try {
    s.run('kevin', { session: 'bord', op: 'state' });
    assert.equal(s.addTalk('bord', { text: 'a', dur: 1, lead: 0 }).talk.startAt, 101_600, 'the table\'s own lead (1.6 s)');
    assert.equal(s.addTalk('bord2', { text: 'b', dur: 1, lead: 4200 }).talk.startAt, 104_200);
    assert.equal(s.addTalk('bord2', { text: 'b', dur: 1, lead: 4200 }).talk.lead, undefined, 'the lead is not kept on the talk');
    assert.equal(s.talkUntil('bord2'), 104_200 + 1000 + 250 + 1000);
  } finally { s.close(); rmSync(dir, { recursive: true, force: true }); }
});

// Emil 12 Nov: "very low quality lip sync" on a fast line, and a reply that came as text. Measured on staging
// (croupier-consult/tempo-prov/webbprov/prov-chatt-mun.mjs): one slow piece as the page started put it on level 1, and
// there every piece took 213 ms where level 0 took 65 (the server's own coding counted as the line), so it never came back.
test('one slow piece as the page starts is no slow line; and a page whose pieces arrive quickly climbs back, on trial', async () => {
  let now = 10_000;
  const lips = createLipTracks(); lips.setClock(() => now);
  lips.talk({ id: 'd', kartaStart: 0, startAt: 220, endAt: 600_000 });
  let del = 0;
  const send = async (ms, q = lips.natet().q) => { lips.push({ talk: 'd', del, fran: del * 12, rutor: tags(del * 12, 12), sent: now - ms, q }, piece(12)); del++; await settle(); };
  await send(445);
  assert.equal(lips.natet().q, 0, 'one piece is no measure of a line');
  await send(233); await send(70); await send(65);
  assert.equal(lips.natet().q, 0);
  // a line that is slow for real: down at once (three pieces or more)
  for (let i = 0; i < 6; i++) await send(500, 0);
  assert.equal(lips.natet().q, 1);
  // level-1 pieces that arrive in 150 ms: reckoned as 405 ms a full piece (level 1 by the reckoning), but quick at this
  // level: after a calm while the page tries level 0
  for (let i = 0; i < 8; i++) await send(150);
  assert.equal(lips.natet().q, 1, 'not before a calm while');
  now += 21_000; await send(150);
  assert.equal(lips.natet().q, 0, 'tries the level above');
  // a level-1 piece still on its way says nothing of level 0
  await send(150, 1);
  assert.equal(lips.natet().q, 0);
  // the trial holds: quick at level 0 too
  for (let i = 0; i < 4; i++) await send(70);
  assert.equal(lips.natet().q, 0);
});

test('a trial that fails comes back at once, and the next one waits twice as long', async () => {
  let now = 10_000;
  const lips = createLipTracks(); lips.setClock(() => now);
  lips.talk({ id: 'e', kartaStart: 0, startAt: 220, endAt: 600_000 });
  let del = 0;
  const send = async (ms, q = lips.natet().q) => { lips.push({ talk: 'e', del, fran: del * 12, rutor: tags(del * 12, 12), sent: now - ms, q }, piece(12)); del++; await settle(); };
  for (let i = 0; i < 4; i++) await send(500, 0);
  assert.equal(lips.natet().q, 1);
  for (let i = 0; i < 8; i++) await send(180);   // quick enough at level 1 ...
  now += 21_000; await send(180);
  assert.equal(lips.natet().q, 0, 'on trial');
  for (let i = 0; i < 3; i++) { now += 500; await send(480); }   // ... but a full piece is not
  assert.equal(lips.natet().q, 1, 'back at once');
  for (let i = 0; i < 8; i++) await send(180);
  now += 21_000; await send(180);
  assert.equal(lips.natet().q, 1, 'the next trial waits 40 s, not 20');
  now += 21_000; await send(180);
  assert.equal(lips.natet().q, 0);
});

test('a piece coded again for a lower level is stamped when it leaves, not before the coding', () => {
  const server = readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /pieceAt\(talk, meta, bytes, c\.niva\)\.then\(b => \{ if \(c\.readyState === WebSocket\.OPEN\) \{ c\.send\(JSON\.stringify\(\{ \.\.\.m, sent: Date\.now\(\), q: b \? c\.niva : 0 \}\)\);/);
});

test('pieces that arrive while the page is still starting are not measured', async () => {
  let now = 10_000;
  const lips = createLipTracks({ settleMs: 60_000 }); lips.setClock(() => now);
  lips.talk({ id: 'f', kartaStart: 0, startAt: 220, endAt: 600_000 });
  for (let del = 0; del < 5; del++) { lips.push({ talk: 'f', del, fran: del * 12, rutor: tags(del * 12, 12), sent: now - 600, q: 0 }, piece(12)); await settle(); }
  assert.deepEqual(lips.natet(), { q: 0, styck: 0 });
  assert.match(readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), /createLipTracks\(\{ settleMs: 10000 \}\)/);
});

test('a piece that waited for its talk to be known is measured from when it arrived, not from when it was decoded', async () => {
  let now = 10_000;
  const lips = createLipTracks(); lips.setClock(() => now);
  // five pieces arrive 80 ms after they were sent, before the page knows their talk
  for (let del = 0; del < 5; del++) { lips.push({ talk: 'g', del, fran: del * 12, rutor: tags(del * 12, 12), sent: now - 80, q: 0 }, piece(12)); now += 200; }
  now += 400;   // the talk comes with the next state: the pieces are decoded now, 0.6-1.4 s after they were sent
  lips.talk({ id: 'g', kartaStart: 0, startAt: 220, endAt: 600_000 });
  await settle();
  assert.equal(lips.natet().q, 0);
  assert.ok(lips.natet().styck <= 180, `${lips.natet().styck} ms a piece`);
});

// Emil 13 Nov: "the first thing she says to a player who comes to the table is not said properly with lip sync". A studio
// link seats the player as the page opens; the welcome then went out behind the loading screen.
function pratInne() {
  let now = 1_000_000;
  const said = [], asked = [];
  const p = createBlackjackPrat({ vantaInne: true, now: () => now, random: () => 0.1, sleep: async (ms) => { now += ms; p.sedd('t', G); if (now >= inneVid) p.inne('t', G); },
    chat: { prat: async (o) => { asked.push(o); return { text: `line ${asked.length}` }; } },
    speak: async (room, text) => { said.push([now, text]); return { id: 'x' }; }, worker: () => true, ledig: () => 0,
    view: () => ({ phase: 'bets', plan: null, round: null, players: [{ id: 'p', name: 'Rickard' }], owners: [] }) });
  let inneVid = Infinity;
  return { p, said, asked, start: () => 1_000_000, inneEfter: (ms) => { inneVid = 1_000_000 + ms; } };
}
const G = 'h'.repeat(64);

test('the welcome waits until the page says the player is at the table for real', async () => {
  const x = pratInne();
  x.inneEfter(14_000);   // the loading screen, the clips, the first tap: 14 s after sitting down
  await x.p.valkommen('t', G, 'Rickard');
  assert.equal(x.said.length, 1);
  assert.equal(x.asked[0].kind, 'valkommen');
  const after = x.said[0][0] - x.start();
  assert.ok(after >= 14_000 && after <= 15_000, `welcomed ${after} ms after sitting down (inside at 14 000)`);
});

test('a page that never says it is inside is not welcomed, and is the next time it sits down', async () => {
  const x = pratInne();
  await x.p.valkommen('t', G, 'Rickard');   // 3 min, never inside
  assert.equal(x.said.length, 0);
  x.inneEfter(0);
  await x.p.valkommen('t', G, 'Rickard');
  assert.equal(x.said.length, 1, 'the next visit is welcomed (not held back by the 10 min rule)');
});

test('the page says it is inside with its state question, only when the loading screen is gone, the clips down and the sound unlocked', () => {
  const pub = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  assert.match(pub('app.js'), /const playerInside = \(\) => \(grind\?\.oppet\(\) \?\? true\) && tableMediaReady && unlocked && !document\.hidden && Boolean\(document\.querySelector\('\.app'\)\?\.classList\.contains\('seated'\)\);/);
  assert.match(pub('shared-table.js'), /\.\.\.\(inside\(\)\?\{inne:true\}:\{\}\)/);
  assert.match(pub('gpu-grind.js'), /return \{ oppet: \(\) => borttagen \|\| \(lage === "spel" && performance\.now\(\) - oppnad > 800\) \};/);
  const server = readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /if \(b\.inne === true\) bjPrat\.inne\(roomId, guest\);/);
  assert.match(server, /createBlackjackPrat\(\{ vantaInne: true,/);
});
