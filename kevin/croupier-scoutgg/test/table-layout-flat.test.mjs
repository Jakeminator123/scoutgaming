import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TABLE_LAYOUT as L, FLAT_LAYOUT as F, cardCorners, dealerRowFlat, layoutFlat } from '../public/table-layout.js';

// Emil 26 Nov ("(a) längs sin egen lutning, symmetriskt på båda sidor"): flat cards that lean toward the dealer (Kevin 21-24
// Nov) are laid out in their own frame. Measured on 20 edge cases in the game itself (croupier-consult/kortprov): no card of
// one box on another's, every index readable, nothing past the phone's edge or up into her hands, the shoe or her cards.
const manifest = JSON.parse(readFileSync(new URL('../public/media/manifest.json', import.meta.url)));
const pos = Object.fromEntries(manifest.deal.map(d => [d.id.replace('deal_pos', ''), d.kort]));
const card = [79, 106];
// the face's matrix as game-cards.js draws it (card-table-layout.js feltMatrix: FLAT .535, card scale 1.2, turn .8, 33 degrees)
const d = .535, k = 1.2, TURN = .8, LEAN = Math.tan(33 * Math.PI / 180);
const vanish = { x: pos['4'].cx, y: pos['1'].cy - (pos['4'].cx - pos['1'].cx) / LEAN };
const shear = s => (pos[s].cx - vanish.x) / (pos[s].cy - vanish.y);
const felt = sh => { const t = Math.atan(-TURN * d * sh), s = (1 - TURN) * sh, c = Math.cos(t), n = Math.sin(t); return [k * (c + s * d * n) + 0, k * d * n + 0, k * (-n + s * d * c) + 0, k * d * c + 0]; };
const seats = ['1', '2', '3', '4', '5', '6', '7'];
const anchors = Object.fromEntries(seats.map(s => [s, { cx: pos[s].cx, cy: pos[s].cy }]));
const frames = Object.fromEntries(seats.map(s => [s, felt(shear(s))]));
const leans = Object.fromEntries(seats.map(s => [s, shear(s)]));
const size = [79 * k, 106 * d * k];   // a card as it lies on screen
const lay = boxes => layoutFlat(boxes, anchors, card, frames, leans, {}, size);
const polys = (boxes, out = lay(boxes)) => Object.entries(out).flatMap(([s, hs]) => hs.flatMap((h, j) => h.cards.map((c, i) => ({ s, j, i, q: cardCorners(frames[s], card, anchors[s].cx + c.x, anchors[s].cy + c.y) }))));
// two convex quads overlap (separating axis), with a pixel's tolerance
function overlap(a, b) {
  for (const q of [a, b]) for (let i = 0; i < 4; i++) {
    const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % 4], nx = y1 - y2, ny = x2 - x1, len = Math.hypot(nx, ny);
    const pa = a.map(([x, y]) => (x * nx + y * ny) / len), pb = b.map(([x, y]) => (x * nx + y * ny) / len);
    if (Math.max(...pa) < Math.min(...pb) + 1 || Math.max(...pb) < Math.min(...pa) + 1) return false;
  }
  return true;
}

const CASES = {
  full2: Object.fromEntries(seats.map(s => [s, [2]])),
  full5: Object.fromEntries(seats.map(s => [s, [5]])),
  outer6: { 1: [6], 7: [6] },
  neighbours7: { 3: [7], 4: [7] },
  apart7: { 2: [7], 6: [7] },
  eight: { 4: [8] },
  split2: { 3: [3], 4: [3, 2], 5: [3] },
  split3: { 3: [2], 4: [3, 2, 3], 5: [2] },
  split4: { 3: [4], 4: [2, 3, 2, 3], 5: [4] },
  splitEdge: { 1: [3, 2], 2: [4] },
  splits: { 1: [3, 3], 2: [3], 3: [3], 4: [3, 3, 3], 5: [3], 6: [3], 7: [3] },
};

test('flat cards: no card of one box lies on another box\'s, and every card stays on what the phone shows', () => {
  for (const [name, boxes] of Object.entries(CASES)) {
    const ps = polys(boxes);
    for (const a of ps) {
      const xs = a.q.map(p => p[0]);
      assert.ok(Math.min(...xs) >= F.table[0] - .5 && Math.max(...xs) <= F.table[1] + .5, `${name}: box ${a.s} card ${a.i} on the table (${Math.min(...xs).toFixed(0)}-${Math.max(...xs).toFixed(0)})`);
      for (const b of ps) if (a.s < b.s) assert.ok(!overlap(a.q, b.q), `${name}: box ${a.s} card ${a.i} and box ${b.s} card ${b.i}`);
    }
  }
});

test('flat cards: no card reaches into her hands, the shoe, her total or her own cards', () => {
  // the highest each corner may lie at its x (table-layout.js limitAt)
  const inside = (x, [a, b]) => x > a && x < b;
  const side = x => Math.max(inside(x, L.hands) || inside(x, L.shoe) ? L.edgeTop : L.rail, inside(x, F.dealerTotal) ? F.dealerTotalLow : 0, inside(x, L.zone) ? L.zoneLow : 0);
  const limit = side;
  for (const [name, boxes] of Object.entries(CASES)) for (const { s, i, q } of polys(boxes))
    for (let e = 0; e < 4; e++) for (let t = 0; t <= 1; t += .125) {
      const [x1, y1] = q[e], [x2, y2] = q[(e + 1) % 4], x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
      assert.ok(y >= limit(x) - 1.5, `${name}: box ${s} card ${i} reaches y ${y.toFixed(0)} at x ${x.toFixed(0)} (limit ${limit(x)})`);
    }
});

test("flat cards: a single hand is Kevin's (half a card up and to the right per card, leaned with its box) where there is room", () => {
  for (const s of ['1', '4', '7']) {
    const c = lay({ [s]: [3] })[s][0].cards, W = size[0], H = size[1];
    for (let i = 1; i < 3; i++) {
      assert.ok(Math.abs(c[i - 1].y - c[i].y - Math.round(H * .47)) < .5, `box ${s}: half a card up`);
      assert.ok(Math.abs(c[i].x - c[i - 1].x - (Math.round(W * .56) + Math.round(H * .47) * -leans[s])) < .5, `box ${s}: half a card right, leaned`);
    }
  }
});

test('flat cards: every older card keeps a strip that holds its index', () => {
  for (const boxes of [CASES.full5, CASES.eight, CASES.neighbours7, CASES.outer6]) for (const [s, hs] of Object.entries(lay(boxes))) {
    const cs = hs[0].cards;
    for (let i = 1; i < cs.length; i++) assert.ok(cs[i - 1].y - cs[i].y >= L.minStep - 1e-6, `box ${s} card ${i}`);
  }
});

test('flat cards: a split is full-size ladders along the card\'s width, newest card up its lean (behind)', () => {
  for (const name of ['split2', 'split3', 'split4', 'splitEdge', 'splits']) for (const hs of Object.values(lay(CASES[name]))) {
    if (hs.length < 2) continue;
    assert.ok(hs.every(h => h.ladder && h.row === 0));
    for (const h of hs) for (let i = 1; i < h.cards.length; i++) assert.ok(h.cards[i].y < h.cards[i - 1].y, `${name}: a newer card higher`);
  }
});

test("her cards lie flat and bigger: steps that keep a \"10\" readable, closing up before a player's card", () => {
  const a = { cx: 540, cy: 895 }, size = [79 * k, 106 * d * k];
  const free = dealerRowFlat(6, a, size, [], k).map(c => c.x);
  assert.deepEqual(free.slice(0, 2), [-(size[0] + 6), 0]);
  for (let i = 3; i < free.length; i++) assert.ok(free[i] - free[i - 1] >= 26 * k - 1e-6);
  assert.ok(free[2] >= 46 * k - 1e-6, 'the first card after the hole card shows a "10"');
  const blocked = dealerRowFlat(6, a, size, [[740, 830, 880]], k);
  assert.ok(a.cx + blocked.at(-1).x + size[0] / 2 <= 738 + 1e-6, "her row ends before the player's card");
  assert.ok(blocked.slice(3).every((c, i) => c.x - blocked[i + 2].x >= 26 * k - 1e-6), 'and never closer than a readable index');
});
