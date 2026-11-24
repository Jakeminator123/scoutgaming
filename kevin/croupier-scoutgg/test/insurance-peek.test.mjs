import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    for (const dir of ['v2', 'v2-av1', 'v2-hevc', 'v2-h264']) {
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
