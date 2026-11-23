import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGameCards } from '../public/game-cards.js';
import { dealer } from '../public/dealers.js';
import { DEAL_CONTACT } from '../public/card-table-layout.js';

// A ready dealer's card layer (Emil 16 Oct: diagonal A + split D), on a minimal SVG tree.
class Node {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.style = {}; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  append(...nodes) { for (const n of nodes) this.insertBefore(n, null); }
  insertBefore(n, next) { if (n.parent) n.remove(); const i = next ? this.children.indexOf(next) : this.children.length; this.children.splice(i, 0, n); n.parent = this; }
  remove() { if (this.parent) { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; } }
  replaceChildren(...nodes) { for (const n of [...this.children]) n.remove(); this.append(...nodes); }
  cloneNode(deep) { const n = new Node(this.tag); n.attrs = { ...this.attrs }; n.textContent = this.textContent; if (deep) n.append(...this.children.map(c => c.cloneNode(true))); return n; }
}
globalThis.document = { createElementNS: (_ns, tag) => new Node(tag) };
const all = n => [n, ...n.children.flatMap(all)];
const manifest = { ...JSON.parse(readFileSync(new URL('../public/media/manifest.json', import.meta.url))), kort_storlek: { bredd: 79, hojd: 106 } };
let draw = 1;
const c = s => ({ r: s.slice(0, -1), s: s.slice(-1), shoeDraw: draw++ });
const setup = () => { const svg = new Node('svg'); svg.id = 't'; return { svg, cards: createGameCards(svg, manifest, { fixed: true }) }; };
const at = (svg, d) => { const g = all(svg).find(n => n.attrs['data-draw'] === String(d)); const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(g.attrs.transform); return { x: +m[1], y: +m[2] }; };
const show = (cards, round) => cards.render(round, new Set([...round.dealer, ...round.hands.flatMap(h => h.cards)].map(x => x.shoeDraw)), true, null);

test('every split total has the size of an ordinary one, without a hand number in front', () => {
  draw = 1;
  const { svg, cards } = setup();
  const round = { phase: 'decisions', active: 2, dealer: [c('3♣')], hands: [{ box: 2, cards: [c('8♠'), c('3♥')] }, { box: 2, cards: [c('8♦'), c('2♣')] }, { box: 2, cards: [c('8♣'), c('10♥')] }, { box: 4, cards: [c('9♠'), c('9♥')] }] };
  show(cards, round);
  const pills = all(svg).find(n => n.attrs.class === 'card-totals').children.filter(n => n.tag === 'g' && n.attrs['data-hand'] !== undefined && n.attrs.class !== 'split-links');
  assert.equal(pills.length, 5);
  for (const p of pills) {
    assert.equal(p.children[0].attrs.height, '48');
    assert.equal(p.children[1].attrs['font-size'], '34');
    assert.doesNotMatch(p.children[1].textContent, /·/);
  }
  assert.ok(all(svg).some(n => n.attrs.class === 'split-link' && n.attrs.d.startsWith('M')), 'the totals are tied to their ring');
});

test("a split hand is a ladder: its newest card lies behind (drawn first), a single hand's newest on top", () => {
  draw = 1;
  const { svg, cards } = setup();
  const round = { phase: 'decisions', active: 0, dealer: [c('3♣')], hands: [{ box: 2, cards: [c('8♠'), c('3♥'), c('5♦')] }, { box: 2, cards: [c('8♦'), c('2♣')] }, { box: 5, cards: [c('2♠'), c('3♠'), c('4♠')] }] };
  show(cards, round);
  const layer = all(svg).find(n => n.attrs.class === 'card-layer').children.map(n => +n.attrs['data-draw']);
  assert.ok(layer.indexOf(4) < layer.indexOf(3) && layer.indexOf(3) < layer.indexOf(2), 'ladder: newest first');
  assert.ok(layer.indexOf(7) < layer.indexOf(8) && layer.indexOf(8) < layer.indexOf(9), 'diagonal: newest last');
  assert.ok(at(svg, 4).y < at(svg, 3).y && at(svg, 3).y < at(svg, 2).y, 'ladder climbs');
  assert.ok(at(svg, 9).x > at(svg, 7).x && at(svg, 9).y < at(svg, 7).y, 'diagonal: up and to the right');
});

test('while a fifth card is dealt the hand makes room in one gliding movement and rests where the layout says', () => {
  draw = 1;
  const { svg, cards } = setup();
  const hand = [c('A♠'), c('2♦'), c('5♦'), c('3♣')], fifth = c('2♠');
  // the server's round already holds the card being dealt; the table shows it once its face lands
  const round = { phase: 'decisions', active: 1, dealer: [c('3♣')], hands: [{ box: 1, cards: [c('10♣'), c('7♦')] }, { box: 2, cards: [...hand, fifth] }, { box: 3, cards: [c('9♠'), c('9♥')] }] };
  const shown = [...round.dealer, ...round.hands.flatMap(h => h.cards)].map(x => x.shoeDraw);
  cards.render(round, new Set(shown.filter(d => d !== fifth.shoeDraw)), true, null);
  const rest4 = hand.map(x => at(svg, x.shoeDraw));
  cards.beginDeal('3', fifth.shoeDraw);
  const track = [];
  for (let f = 0; f <= 72; f++) {
    if (f === 30) cards.render(round, new Set(shown), true, null);   // its face lands
    cards.advanceDeal(f / 24); track.push(hand.map(x => at(svg, x.shoeDraw)));
  }
  cards.endDeal();
  const rest5 = hand.map(x => at(svg, x.shoeDraw));
  assert.deepEqual(track[0], rest4, 'nothing moves before the card comes');
  // half-card steps (Kevin 21 Nov) already fill the width at four cards: the fifth closes the steps up instead
  assert.ok(rest5.some((p, k) => Math.hypot(p.x - rest4[k].x, p.y - rest4[k].y) > 1), 'the hand makes room');
  for (let i = 1; i < track.length; i++) for (let k = 0; k < hand.length; k++)
    assert.ok(Math.hypot(track[i][k].x - track[i - 1][k].x, track[i][k].y - track[i - 1][k].y) < 6, `no jump at frame ${i}`);
  assert.deepEqual(track.at(-1), rest5, 'it ends exactly at rest');
});

// Kevin 23 Nov ("fixa motion trackingen så korten sitter perfekt i bordet ... så de matchar perfekt", his screenshot 15.21.04).
// A ready dealer's card is DOWN at the first frame from which its tracked corners stay within 6 px of where they end (the
// frame the dealer puts it down and lets go), at the latest its landing frame.
const downFrame = seat => {
  const t = dealer.faceTracks[seat], end = t.frames.at(-1).q; let i = t.frames.length - 1;
  while (i > 0 && t.frames[i - 1].q.every(([x, y], j) => Math.hypot(x - end[j][0], y - end[j][1]) <= 6)) i--;
  return Math.min(DEAL_CONTACT[seat].clearFrame, t.firstFrame + i);
};
const pillOf = (svg, hand = '0') => all(svg).find(n => n.attrs.class === 'card-totals').children.find(n => n.attrs['data-hand'] === hand);

test('when the dealer puts a card down the hand has made room, its total counts the card, and nothing moves after that', () => {
  draw = 1;
  const { svg, cards } = setup();
  const up = c('3♣'), first = c('9♦'), second = c('4♣');
  const round = { phase: 'decisions', active: 0, dealer: [up], hands: [{ box: 6, cards: [first, second] }] };
  cards.render(round, new Set([up.shoeDraw, first.shoeDraw]), true, null);
  assert.equal(pillOf(svg).children[1].textContent, '9');
  const alone = at(svg, first.shoeDraw);
  cards.beginDeal('7', second.shoeDraw);
  cards.render(round, new Set([up.shoeDraw, first.shoeDraw, second.shoeDraw]), true, null);   // revealed while it is still at the shoe
  const down = downFrame('7'), where = () => [at(svg, first.shoeDraw), at(svg, second.shoeDraw)];
  cards.advanceDeal((down - 1) / 24);
  assert.equal(pillOf(svg).children[1].textContent, '9', 'he still carries it: the total does not count it yet');
  cards.advanceDeal(down / 24);
  assert.equal(pillOf(svg).children[1].textContent, '13', 'it is down: the total counts it');
  const rest = where();
  assert.ok(Math.hypot(rest[0].x - alone.x, rest[0].y - alone.y) > 10, 'the first card has made room');
  for (let f = down + 1; f <= 60; f++) { cards.advanceDeal(f / 24); assert.deepEqual(where(), rest, `nothing moves after it is down (frame ${f})`); }
  cards.endDeal();
  assert.deepEqual(where(), rest);
  assert.equal(pillOf(svg).children[1].textContent, '13');
});

test("a hand's total sits directly under its first card and never lies on it, at every box", () => {
  for (let box = 0; box < 7; box++) {
    draw = 1;
    const { svg, cards } = setup();
    const a = c('K♠'), b = c('8♥');
    show(cards, { phase: 'decisions', active: 0, dealer: [c('3♣')], hands: [{ box, cards: [a, b] }] });
    const g = all(svg).find(n => n.attrs['data-draw'] === String(a.shoeDraw)), face = g.children.find(n => n.attrs.class === 'card-face');
    const m = /matrix\(([^)]+)\)/.exec(face.attrs.transform)[1].split(' ').map(Number), p = at(svg, a.shoeDraw);
    const pill = pillOf(svg), [, px, py] = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(pill.attrs.transform).map(Number), w = +pill.children[0].attrs.width;
    // the first card's lower edge between its two lower corners
    const corner = sx => [p.x + m[0] * sx * 79 / 2 + m[2] * 106 / 2, p.y + m[1] * sx * 79 / 2 + m[3] * 106 / 2];
    const [lx, ly] = corner(-1), [rx, ry] = corner(1), edge = x => ly + (ry - ly) * Math.min(1, Math.max(0, (x - lx) / (rx - lx)));
    const flat = w / 2 - 24, top = py - 24, low = Math.max(edge(px - flat), edge(px + flat));
    assert.ok(top >= low - .06, `box ${box + 1}: the total's straight top is not on the card (${top.toFixed(1)} against ${low.toFixed(1)})`);
    assert.ok(top - low < 2, `box ${box + 1}: and it sits directly under it`);
    if (box !== 3) assert.ok(Math.abs(ly - ry) > 3, `box ${box + 1}: a leaning card is turned, its lower edge slopes`);
    else assert.ok(Math.abs(ly - ry) < 1e-6, 'box 4 lies straight');
  }
});
