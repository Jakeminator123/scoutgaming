import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSharedTable } from '../server/shared-table.mjs';
import { takeOf } from '../server/rorlig-lipsync.mjs';
import { betResults } from '../public/win-feedback.js';

// SV2-950: American rules. With an ace up the dealer checks her hole card for blackjack once every insurance decision is
// in; with a ten up, right after it is dealt. Before, nothing showed it: the game went straight to "Your turn".
const manifest = JSON.parse(readFileSync(new URL('../public/media/manifest.json', import.meta.url), 'utf8'));
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const take = { '-': 39, '-i': 60, '-u': 60, '-iu': 81, '-v': 39, '-iv': 60 };
const frames = Object.fromEntries(['1', '2', '3', '4', '5', '6', '7', 'dealer'].map(k => [k, take]));
frames.hole = { '-': 39, '-i': 60, '-u': 39, '-iu': 60 }; frames.flip = { '-': 56, '-i': 56, '-u': 56, '-iu': 56 };
const READY = { frames, restEnd: ['hole', 'flip'], restStart: ['flip'], kik: 39, dir: '/media/dealers/x/v2/' };

function rounds(ready, tempo, each) {
  const dir = mkdtempSync(join(tmpdir(), 'peek-')); let time = 100000;
  const s = createSharedTable(join(dir, 't.sqlite'), { manifest, now: () => time, readyFor: () => ready, tempoFor: () => tempo });
  const seen = { ace: 0, ten: 0, other: 0, natural: 0 };
  try {
    for (let i = 0; i < 400 && !(seen.ace > 3 && seen.ten > 3 && seen.other > 3 && seen.natural > 0); i++) {
      const room = `bord${i}`, st = () => s.run('kevin', { session: room, op: 'state' });
      const send = (op, extra = {}) => s.run('kevin', { session: room, op, version: st().version, requestId: crypto.randomUUID(), ...extra });
      send('join', { name: 'Kevin', seats: [3] }); send('bet', { seat: 3, field: 'main', chip: 5 }); send('ready');
      const opening = st(), up = opening.round.dealer[0].r, kind = up === 'A' ? 'ace' : ['10', 'J', 'Q', 'K'].includes(up) ? 'ten' : 'other';
      seen[kind]++;
      let after = null;
      if (kind === 'ace') { time = opening.plan.endAt + 10; send('insurance', { take: true }); after = st(); }
      if ((after ?? opening).round.dealer.length === 2) seen.natural++;
      each({ kind, opening, after, now: time });
    }
  } finally { s.close(); rmSync(dir, { recursive: true, force: true }); }
  return seen;
}
const peeks = plan => plan.steps.filter(x => x.kind === 'peek');

test('she checks her hole card on film: after the insurance decisions with an ace up, right after the deal with a ten up', () => {
  const seen = rounds(READY, 1, ({ kind, opening, after, now }) => {
    if (kind === 'other') return assert.equal(peeks(opening.plan).length, 0, 'no check with a low card up');
    if (kind === 'ace') {
      assert.equal(opening.round.phase, 'insurance');
      assert.equal(peeks(opening.plan).length, 0, 'not before the players have answered');
      const [p] = peeks(after.plan), clips = after.plan.steps.filter(x => x.clip);
      assert.ok(p, 'the check comes with the plan after the last answer');
      assert.equal(clips[0], p, 'and opens it');
      assert.ok(p.startAt >= now + 1500, 'the others learn of the plan on their next poll first');
    }
    const plan = (after ?? opening).plan, round = (after ?? opening).round, [p] = peeks(plan);
    assert.equal(peeks(plan).length, 1);
    assert.equal(p.clip.url, '/media/deal/kik.mp4'); assert.equal(p.track, 'kik'); assert.equal(p.shoeDraw, round.holeDraw);
    assert.equal(p.clip.sound, false);
    assert.equal(Math.round(p.endAt - p.startAt), Math.round(39 / 24 * 1000), 'timed on its own frames');
    assert.equal(takeOf(p), null, 'the lip-sync avatar has no frames of it: the map rests');
    const hole = plan.steps.find(x => x.track === 'hole'), flip = plan.steps.find(x => x.kind === 'reveal');
    if (hole) assert.ok(p.startAt >= hole.endAt, 'after the hole card has landed');
    if (round.dealer.length === 2) { assert.ok(flip && flip.startAt >= p.endAt, 'a blackjack is turned after the check'); assert.equal(flip.variant, ''); }
    else { assert.equal(flip, undefined); assert.ok(plan.turnAt >= p.endAt, 'no decision before the check has ended'); }
  });
  assert.ok(seen.ace > 3 && seen.ten > 3 && seen.other > 3 && seen.natural > 0, JSON.stringify(seen));
});

test('at a table tempo the check plays faster, like the deals; a dealer without that take never checks on film', () => {
  rounds(READY, 2, ({ opening, after }) => { for (const p of peeks((after ?? opening).plan)) { assert.equal(p.rate, 2); assert.equal(Math.round(p.endAt - p.startAt), Math.round(39 / 24 / 2 * 1000)); } });
  const { kik, ...without } = READY;
  rounds(without, 1, ({ opening, after }) => { assert.equal(peeks(opening.plan).length, 0); if (after) assert.equal(peeks(after.plan).length, 0); });
});

test('Astrid and Paow have the take in every format, with its frames in meta.json and on the page', async () => {
  const { DEALERS } = await import('../public/dealers.js');
  for (const id of ['astrid2', 'paow']) {
    for (const dir of ['v2', 'v2-av1', 'v2-hevc', 'v2-h264', 'v2-vp9']) {
      assert.equal(JSON.parse(read(`public/media/dealers/${id}/${dir}/meta.json`)).kik, 39, `${id} ${dir}`);
      assert.ok(readFileSync(new URL(`../public/media/dealers/${id}/${dir}/kik.mp4`, import.meta.url)).length > 20000, `${id} ${dir} kik.mp4`);
    }
    assert.equal(DEALERS[id].ready.kik, 39);
  }
});

test('the page: the game hides its own hole card under the filmed check, takes the insurance chip when it ends and says what it gave', () => {
  const p = read('public/shared-table.js'), c = read('public/game-cards.js'), t = read('public/texter.js');
  assert.ok(p.includes("currentDeal=step.kind==='deal'||((step.kind==='reveal'||step.kind==='peek')&&step.clip)?step:null;"));
  assert.ok(c.includes("const FILMED = new Set(['flip', 'kik']);"));
  assert.ok(c.includes("const turning = FILMED.has(pending?.track) && pending.draw === card.shoeDraw && entry.signature === 'hidden';"));
  assert.ok(p.includes("return {ins,insOutcome:natural?'won':(peek?time()<peek.endAt:shown<INS_SHOWN_MS)?'pending':'lost'};"));
  assert.ok(p.includes("return natural?txt(mine?'dealerBjInsPays':'dealerBj',{dealer:dealer.name}):txt(mine?'noBjInsLoses':'noBj');"));
  for (const key of ['dealerChecks', 'noBj', 'noBjInsLoses', 'dealerBj', 'dealerBjInsPays']) assert.equal(t.split(`${key}: '`).length, 3, `${key} in English and Swedish`);
  assert.ok(t.includes("noBjInsLoses: 'No blackjack. Insurance loses'") && t.includes("dealerBjInsPays: 'Dealer has blackjack. Insurance pays 2 to 1'"));
});

test('the round result shows insurance as a line of its own beside the main bet, and the lines add up to the net', () => {
  const c = (r, s = 'S') => ({ r, s });
  const hand = (cards, result, extra = {}) => ({ box: 3, stake: 10, insured: 5, result, cards, splitFrom: null, ...extra });
  const lines = (h, bj) => betResults({ hands: [h] }, bj).map(l => [l.bet, l.outcome, l.net]);
  // no blackjack: the insurance is lost, the main bet is what it is
  assert.deepEqual(lines(hand([c('10'), c('9')], 20), false), [['main', 'win', 10], ['ins', 'lose', -5]]);
  assert.deepEqual(lines(hand([c('10'), c('6'), c('K')], 0), false), [['main', 'bust', -10], ['ins', 'lose', -5]]);
  // dealer blackjack: the main bet loses and the insurance pays 2 to 1 (15 back on 5)
  assert.deepEqual(lines(hand([c('10'), c('9')], 15), true), [['main', 'lose', -10], ['ins', 'win', 10]]);
  // both have blackjack: a push and the insurance paid ("even money")
  assert.deepEqual(lines(hand([c('A'), c('K')], 25), true), [['main', 'push', 0], ['ins', 'win', 10]]);
  // a box without insurance reads as before
  assert.deepEqual(betResults({ hands: [{ box: 3, stake: 10, insured: 0, result: 20, cards: [c('10'), c('9')], splitFrom: null }] }).map(l => [l.bet, l.net, l.withSide]), [['main', 10, false]]);
});

// ---- Emil 25 Nov: she says nothing during her check of the hole card, and the insurance lines are always said first ----
import { scheduleTalks, clearOf } from '../server/rorlig-lipsync.mjs';

test('a talk is laid clear of her check of the hole card', () => {
  assert.equal(clearOf(1000, 500, [[1200, 2000]]), 2250);
  assert.equal(clearOf(0, 500, [[1200, 2000]]), 0);
  assert.equal(clearOf(1000, 500, [[1200, 2000], [2100, 3000]]), 3250);
  const steps = [{ kind: 'deal', clip: {}, startAt: 0, endAt: 1000 }, { kind: 'peek', clip: {}, startAt: 1080, endAt: 2700 }];
  const [t] = scheduleTalks([{ after: 1, dur: 1.5, event: 'blackjack' }], steps, { blocks: [[1080, 2700]] });
  assert.ok(t.startAt >= 2700 || t.endAt <= 1080, JSON.stringify(t));
});

// a table with a warm lip-sync worker: every line is a talk on the talk track
const LINES = { ...READY, variants: { peekclear: 3, insuranceloses: 3, insurancepays: 3 }, durs: {} };
const talker = () => ({ line: (clip, lang) => ({ url: `/media/dealers/x/repliker/${lang}/${clip.id}.mp4`, lang, dur: 2 }), idle: [] });
function table(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'peek-talk-')); const clock = { t: 100000 };
  const s = createSharedTable(join(dir, 't.sqlite'), { manifest, now: () => clock.t, readyFor: () => LINES, talk: talker });
  try { fn(s, clock); } finally { s.close(); rmSync(dir, { recursive: true, force: true }); }
}
const overlaps = (t, p) => t.startAt < p.endAt && t.endAt > p.startAt;

test('no talk over her check: not the round\'s lines, not an answer said meanwhile; what it gave is said after it', () => {
  table((s, clock) => {
    let seen = 0;
    for (let i = 0; i < 300 && seen < 6; i++) {
      const room = `rum${i}`, st = () => s.run('kevin', { session: room, op: 'state' });
      const send = (op, extra = {}) => s.run('kevin', { session: room, op, version: st().version, requestId: crypto.randomUUID(), ...extra });
      send('join', { name: 'Kevin', seats: [3] }); send('bet', { seat: 3, field: 'main', chip: 5 }); send('ready');
      if (st().round.phase === 'insurance') { clock.t = st().plan.endAt + 10; send('insurance', { take: true }); }
      const v = st(), p = v.plan.steps.find(x => x.kind === 'peek');
      if (!p) continue;
      seen++;
      // an answer asked for just before her check would start
      clock.t = p.startAt - 1700;
      s.addTalk(room, { text: 'An answer of four seconds.', lang: 'en', dur: 4 });
      const talk = st().talk;
      for (const t of talk) assert.ok(!overlaps(t, p), `${t.kind} ${t.event ?? ''} ${t.startAt}-${t.endAt} over the check ${p.startAt}-${p.endAt}`);
      const said = talk.find(t => ['peekclear', 'insuranceloses'].includes(t.event));
      if (v.round.dealer.length === 2) assert.equal(said, undefined);
      else {
        assert.ok(said && said.startAt >= p.endAt, 'what the check gave comes after it');
        assert.equal(said.event, v.round.dealer[0].r === 'A' ? 'insuranceloses' : 'peekclear', 'insurance taken: insurance loses');
        const answer = talk.find(t => t.kind === 'answer');
        assert.ok(answer.startAt >= said.endAt, 'the answer waits for it');
      }
      clock.t += 60000;
    }
    assert.ok(seen >= 6);
  });
});

test('the insurance question goes before an answer that is queued, and an answer asked for later goes after it', () => {
  table((s, clock) => {
    for (let i = 0; i < 400; i++) {
      const room = `ess${i}`, st = () => s.run('kevin', { session: room, op: 'state' });
      const send = (op, extra = {}) => s.run('kevin', { session: room, op, version: st().version, requestId: crypto.randomUUID(), ...extra });
      send('join', { name: 'Kevin', seats: [3] });
      // an answer queued for the coming seconds, before the round is dealt
      s.addTalk(room, { text: 'A long answer.', lang: 'en', dur: 9, notBefore: clock.t + 8000 });
      send('bet', { seat: 3, field: 'main', chip: 5 }); send('ready');
      const v = st();
      if (v.round.phase !== 'insurance') { clock.t += 60000; continue; }
      const q = v.talk.find(t => t.event === 'insurance'), answer = v.talk.find(t => t.kind === 'answer');
      assert.ok(q, 'the insurance question is said');
      assert.ok(answer.startAt >= q.endAt, `the queued answer moved after it (${answer.startAt} < ${q.endAt})`);
      clock.t = q.startAt - 2000;
      s.addTalk(room, { text: 'Another answer.', lang: 'en', dur: 3 });
      const again = st().talk, q2 = again.find(t => t.event === 'insurance');
      assert.equal(q2.startAt, q.startAt, 'the question keeps its time');
      for (const t of again.filter(t => t.kind === 'answer')) assert.ok(!overlaps(t, q2), 'no answer over it');
      return;
    }
    assert.fail('no ace in 400 rounds');
  });
});

test('dealer blackjack with insurance taken: she says that the insurance pays instead of the plain blackjack line', () => {
  const s = read('server/shared-table.mjs'), srv = read('server/server.mjs');
  assert.ok(s.includes("addClip(clipFor(ev==='dealerblackjack'&&r.round.hands.some(h=>h.insured>0)&&clipFor('insurancepays')?'insurancepays':ev));"));
  assert.ok(srv.includes("for (const ev of ['peekclear', 'insuranceloses', 'insurancepays'])"));
  for (const [id, langs] of [['astrid2', ['en']], ['paow', ['en', 'sv']]]) for (const l of langs) for (const ev of ['peekclear', 'insuranceloses', 'insurancepays']) for (const k of [1, 2, 3]) {
    for (const dir of ['repliker', 'repliker-av1', 'repliker-hevc', 'repliker-h264', 'repliker-vp9']) {
      assert.ok(readFileSync(new URL(`../public/media/dealers/${id}/${dir}/${l}/${ev}_${k}.mp4`, import.meta.url)).length > 5000, `${id} ${dir} ${l} ${ev}_${k}`);
      assert.ok(JSON.parse(read(`public/media/dealers/${id}/${dir}/${l}/texter.json`))[`${ev}_${k}`], `${id} ${dir} ${l} text ${ev}_${k}`);
    }
    assert.ok(readFileSync(new URL(`../public/media/dealers/${id}/repliker-ljud/${l}/${ev}_${k}.m4a`, import.meta.url)).length > 2000);
  }
});

test('the new lines have her mouth baked in (they play without the moving lip sync too) and the page fetches them anew', async (t) => {
  const { execFileSync, spawnSync } = await import('node:child_process');
  const dealers = read('public/dealers.js');
  assert.equal(dealers.split("linesV: '?v=20261125'").length, 3, 'Astrid and Paow: a new version of their lines');
  // the mouth is measured on the decoded frames: a machine without ffmpeg (the staging server) skips that part
  if (spawnSync('ffmpeg', ['-version']).status !== 0) { t.skip('no ffmpeg here'); return; }
  // her mouth moves: the mouth area differs from the first frame (a line on her still, as the first push had: 0.2; baked 2-4)
  for (const id of ['peekclear', 'insuranceloses', 'insurancepays']) for (const f of [`astrid2/repliker/en/${id}_1.mp4`, `paow/repliker/sv/${id}_1.mp4`, `paow/repliker/en/${id}_1.mp4`]) {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', fileURLToPath(new URL(`../public/media/dealers/${f}`, import.meta.url)), '-vf', 'crop=160:80:460:350,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 }), n = 160 * 80;
    let max = 0; for (let k = 1; k < raw.length / n; k++) { let s = 0; for (let i = 0; i < n; i++) s += Math.abs(raw[k * n + i] - raw[i]); max = Math.max(max, s / n); }
    assert.ok(max > 1.2, `${f}: the mouth area changes ${max.toFixed(2)}`);
  }
});
