// Where every card of a ready dealer's table lies (Emil 16 Oct, "diagonal A + split D", reviewed as mockups drawn with
// this same arithmetic). Pure: no DOM, video pixels (the 1080 x 1920 plate), cards never scaled.
//  - Width by need: every occupied box asks for a preferred and a minimum width; the boxes are laid along the table, each
//    hand at most MAX_SHIFT from its own ring, so a box with small hands gives a neighbour the room it does not use.
//  - One hand = diagonal A: calm steps up to four cards, the whole width from the fifth, closer steps after that;
//    each card newer than the last lies up and to the right, on top.
//  - A split box = full-size ladders kept compact around its own ring (newest card BEHIND, a little higher); two rows,
//    the hand in play in front, only when even the minimum width is not there.
//  - Height: her hands and the shoe stand on the table edge, her own cards lie lower in the middle, elsewhere the felt
//    goes up to the rail (measured on the plate's rest frame).
//  - Her cards: the upcard steps aside for the hole card (Emil #7); later cards spread right only as far as no player
//    card lies in her row.

export const TABLE_LAYOUT = Object.freeze({
  gap: 6,                       // px between two boxes' areas
  maxShift: 36,                 // a hand stays over its own ring
  table: [20, 1060],
  // Kevin 21 Nov (his screenshot of how the cards should lie): her upcard beside the hole card, so her row reaches 45 px further left
  // ... and Kevin 21 Nov ("lite större"): her cards up to 1.2 times as big (dealers.js cardScale), the row a little wider again
  zone: [390, 645], zoneLow: 956,                 // her first three cards (x 390-645, down to y 948): players keep below (Emil 26 Nov: her third card a little further right, its "10" readable)
  dealerTotal: [255, 395], dealerTotalLow: 921,   // her total, left of her cards (it grows leftwards with a soft total)
  hands: [365, 705], shoe: [740, 910], edgeTop: 862,
  rail: 778,
  strip: 24,                    // a visible strip that holds an index
  minStep: 18,
  colMin: 42,                   // ladders side by side: "10♥" in the top corner needs 41 px
  splitGap: { 2: 82, more: 48 },
  pill: { h: 48, dy: 60, splitDy: 72 },   // a hand's total: height, its centre below the first card's; a split box's row
});
const L = TABLE_LAYOUT;

const overlaps = (a, b, x, w, tol = 0) => a + tol < x + w / 2 && x - w / 2 < b - tol;
/** The highest a card's top edge may reach with its centre at x. */
export function topLimit(x, w) {
  let top = L.rail;
  if (overlaps(...L.hands, x, w) || overlaps(...L.shoe, x, w)) top = L.edgeTop;
  if (overlaps(...L.dealerTotal, x, w)) top = Math.max(top, L.dealerTotalLow);
  if (overlaps(...L.zone, x, w)) top = Math.max(top, L.zoneLow);
  return top;
}

/** The ladders' spacing a split box needs for its totals (pill widths left to right): every other total sits on the same
 *  line, so two totals two hands apart must not meet. */
export function totalsGap(widths = []) {
  let g = 0;
  for (let i = 0; i + 2 < widths.length; i++) g = Math.max(g, (3 + (widths[i] + widths[i + 2]) / 2) / 2);
  return g;
}
const splitGap = (m, widths) => Math.max(m === 2 ? L.splitGap[2] : L.splitGap.more, totalsGap(widths));

/** (preferred, minimum) width of a box's cards. boxHands: [count, …] left to right. */
export function need(counts, w, twoRows = false, widths) {
  if (counts.length === 1) {
    const n = counts[0];
    return [w + Math.round(w * (n <= 4 ? .56 : .38)) * (n - 1), w + 10 * (n - 1)];   // Kevin 21 Nov: about half a card per step (was 18/24)
  }
  const m = counts.length;
  if (twoRows && m >= 3) return [w + (w + 8), w + L.colMin];
  return [w + splitGap(m, widths) * (m - 1), w + L.colMin * (m - 1)];   // the totals' spacing is wished for, not required
}

/** {seat: [lo, hi]} card-edge range per occupied box, and whether split boxes go to two rows. */
export function pack(boxes, anchors, w, widths = {}) {
  const ks = Object.keys(boxes).sort((a, b) => anchors[a].cx - anchors[b].cx);
  for (const twoRows of [false, true]) {
    const needs = ks.map(k => need(boxes[k], w, twoRows, widths[k]));
    const place = t => {
      const width = needs.map(([pf, mn]) => mn + t * (pf - mn)), cx = ks.map(k => anchors[k].cx);
      const lo = [], hi = [];
      for (let i = 0; i < ks.length; i++)
        lo[i] = Math.max(cx[i] - L.maxShift, L.table[0] + width[i] / 2, i ? lo[i - 1] + width[i - 1] / 2 + L.gap + width[i] / 2 : -Infinity);
      for (let i = ks.length - 1; i >= 0; i--)
        hi[i] = Math.min(cx[i] + L.maxShift, L.table[1] - width[i] / 2, i < ks.length - 1 ? hi[i + 1] - width[i + 1] / 2 - L.gap - width[i] / 2 : Infinity);
      if (ks.some((_, i) => lo[i] > hi[i] + 1e-6)) return null;
      const at = [];
      for (let i = 0; i < ks.length; i++) {
        const min = Math.max(lo[i], i ? at[i - 1] + width[i - 1] / 2 + L.gap + width[i] / 2 : -Infinity);
        at.push(Math.min(Math.max(cx[i], min), hi[i]));
      }
      return Object.fromEntries(ks.map((k, i) => [k, [at[i] - width[i] / 2, at[i] + width[i] / 2]]));
    };
    if (!place(0)) continue;
    if (place(1)) return { areas: place(1), twoRows };
    let a = 0, b = 1;
    for (let i = 0; i < 30; i++) { const mid = (a + b) / 2; if (place(mid)) a = mid; else b = mid; }
    return { areas: place(a), twoRows };
  }
  // Nothing fits even at the minimum (every box full of long hands and a split): each box keeps its own lane.
  const areas = {};
  for (const k of ks) areas[k] = [anchors[k].cx - 71 + L.gap / 2, anchors[k].cx + 71 - L.gap / 2];
  return { areas, twoRows: true };
}

/** Diagonal A: offsets from the box's anchor for n cards in area [lo, hi]. */
export function diagonal(anchor, n, area, [w, h]) {
  const lo = area[0] + w / 2 - anchor.cx, hi = area[1] - w / 2 - anchor.cx;      // where a card centre may go
  if (n <= 1) return [{ x: Math.min(Math.max(0, lo), Math.max(lo, hi)), y: 0 }];
  const span = Math.max(0, hi - lo);
  let sx, sy;
  // Kevin 21 Nov (his screenshot): each newer card about half a card up and to the right, both indices clear (was 18 x 28)
  // the height step is half a card as it lies (h: its height on the felt, flat or upright); the same for long hands, so a
  // fifth card closes the width and the hand never jumps
  if (n <= 4) { sx = Math.min(Math.round(w * .56), span / (n - 1)); sy = Math.round(h * .47); }
  else { sx = Math.min(Math.round(w * .38), span / (n - 1)); sy = Math.round(h * .47); }
  const x0 = Math.min(Math.max(-sx * (n - 1) / 2, lo), hi - sx * (n - 1));
  const xs = Array.from({ length: n }, (_, i) => x0 + sx * i);
  for (let i = 1; i < n; i++) sy = Math.min(sy, (anchor.cy - h / 2 - topLimit(anchor.cx + xs[i], w)) / i);
  sy = Math.max(sy, L.minStep);
  return xs.map((x, i) => ({ x, y: -sy * i }));
}

/** Split ladders: per hand {x (offset), y (offset of its first card), step, row}. */
export function ladders(anchor, counts, area, [w, h], active, twoRows, widths) {
  const lo = area[0] + w / 2 - anchor.cx, hi = area[1] - w / 2 - anchor.cx, m = counts.length;
  const step = (n, x, base = 0) => n <= 1 ? 26 : Math.max(L.minStep, Math.min(26, (anchor.cy + base - h / 2 - topLimit(anchor.cx + x, w)) / (n - 1)));
  const oneRow = () => {
    const g = Math.min(splitGap(m, widths), (hi - lo) / (m - 1));
    const x0 = Math.min(Math.max(-g * (m - 1) / 2, lo), hi - g * (m - 1));
    return counts.map((n, j) => { const x = x0 + g * j; return { x, y: 0, step: step(n, x), row: 0 }; });
  };
  let gap = Math.min(splitGap(m, widths), (hi - lo) / (m - 1));
  if (!twoRows || m <= 2 || gap >= L.colMin) return oneRow();
  let [front, back] = [[0, 1], counts.map((_, j) => j).slice(2)];
  if (active != null && active >= 2) [front, back] = [back, front];             // the hand in play stands in front
  gap = Math.min(w + 8, hi - lo);
  const x0 = Math.min(Math.max(-gap / 2, lo), hi - gap), xs = {};
  front.forEach((j, c) => { xs[j] = x0 + gap * c; }); back.forEach((j, c) => { xs[j] = x0 + gap * c; });
  const nf = Math.max(...front.map(j => counts[j])), nb = Math.max(...back.map(j => counts[j]));
  const room = Math.min(...Object.values(xs).map(x => anchor.cy - h / 2 - topLimit(anchor.cx + x, w)));
  const s = Math.min(26, (room - L.strip - 4) / Math.max(1, nf - 1 + nb - 1));
  if (s < 14) return oneRow();          // no height for a second row (under her cards): one row, closer together
  const backY = -s * (nf - 1) - L.strip - 4;
  return counts.map((_, j) => ({ x: xs[j], y: front.includes(j) ? 0 : backY, step: s, row: front.includes(j) ? 0 : 1 }));
}

/**
 * The whole players' side. boxes: {seat: [count, …]} (a seat's hands left to right; empty hands left out),
 * anchors: {seat: {cx, cy}}, active: {seat: hand index in play}, widths: {seat: [a split hand's total pill width, …]}.
 * -> {seat: [{cards: [{x, y}] offsets from the anchor, ladder: bool, row}]}
 */
export function layoutPlayers(boxes, anchors, size, active = {}, widths = {}) {
  const occupied = Object.fromEntries(Object.entries(boxes).filter(([, c]) => c.length && c.some(n => n > 0)));
  const { areas, twoRows } = pack(occupied, anchors, size[0], widths);
  const out = {};
  for (const [k, counts] of Object.entries(occupied)) {
    const anchor = anchors[k];
    if (counts.length === 1) { out[k] = [{ cards: diagonal(anchor, counts[0], areas[k], size), ladder: false, row: 0 }]; continue; }
    out[k] = ladders(anchor, counts, areas[k], size, active[k], twoRows, widths[k]).map((l, j) => ({
      ladder: true, row: l.row, cards: Array.from({ length: counts[j] }, (_, i) => ({ x: l.x, y: l.y - l.step * i })),
    }));
  }
  return out;
}

const DEALER_STEP_X = [40, 30, 24, 18, 14, 10];
/** Her cards: offsets from her landing spot; the row ends before the first player card that lies in it (rects: absolute
 *  card rectangles [left, right, top] of the players' cards). */
export function dealerRow(n, anchor, [w, h], rects = []) {
  if (n <= 1) return [{ x: 0, y: 0 }];
  const natural = [-(w + 6), 0];   // Kevin 21 Nov: the upcard lies beside the hole card, a 6 px gap (was 40 px, half over it)
  for (let i = 2, x = 0; i < n; i++) natural.push(x += DEALER_STEP_X[Math.min(i - 2, DEALER_STEP_X.length - 1)]);
  const bottom = anchor.cy + h / 2, right = anchor.cx + natural.at(-1) + w / 2;
  let limit = right;
  for (const [l, r, t] of rects) if (t < bottom && r > anchor.cx + w / 2 && l - 2 < limit) limit = l - 2;
  limit = Math.max(limit, anchor.cx + w / 2 + 20 * (n - 2));       // never closer than 20 px a card: her index still shows
  const f = natural.at(-1) > 0 && limit < right ? (limit - w / 2 - anchor.cx) / natural.at(-1) : 1;
  return natural.map((x, i) => ({ x: i >= 2 ? x * f : x, y: 0 }));
}

/** Split totals at full size: on one line under the hands, a total that would meet its neighbour lifted onto its own
 *  cards' bottom edge (staggered), lowest first. pills: [{x, w}] left to right; taken: pills already placed [{x, y, w}].
 *  -> [y] per pill. Two pills meet where their rounded shapes do: their straight middles closer than one pill height. */
export function placeTotals(pills, baseY, taken = []) {
  const r = L.pill.h / 2, placed = [...taken], ys = [];
  // how far two pills' outlines are apart (negative: they overlap)
  const apart = (x, w, y) => Math.min(Infinity, ...placed.map(p => (Math.max(0, Math.abs(x - p.x) - (w / 2 - r) - (p.w / 2 - r)) ** 2 + (y - p.y) ** 2) ** .5 - L.pill.h));
  for (const { x, w } of pills) {
    // the lowest place that touches nothing; on a crowded split (four hands with soft totals) up over the cards, and if
    // even that is taken, the place where it overlaps least
    let best = baseY, room = -Infinity;
    for (let dy = 0; dy <= 160; dy += 2) {
      const gap = apart(x, w, baseY - dy);
      if (gap >= 3) { best = baseY - dy; break; }
      if (gap > room) { room = gap; best = baseY - dy; }
    }
    placed.push({ x, y: best, w }); ys.push(best);
  }
  return ys;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Cards that lie flat and lean toward the dealer (Kevin 21-24 Nov: feltDepth, cardScale, a box's lean and turn). Emil 26 Nov
// ("(a) längs sin egen lutning, symmetriskt på båda sidor"): the table above was made for upright cards and the lean was laid
// on afterwards, so a long hand at an outer box ran flat into the middle on one side and climbed into the shoe on the other,
// split ladders lay on each other and totals on a neighbour's cards. Here every box is laid out in its own card's frame M
// (the face's matrix: card units -> screen px), so the whole hand leans with its cards, the boxes left and right of the
// middle are mirror images, and neighbours are kept apart by their real outlines, row by row.
//  - One hand: Kevin's (half a card up and to the right per card, leaned with its box), only kept off everything else. Short of height the steps close up; under `strip` the newer card
//    also moves half a card sideways, so the top index shows instead.
//  - A split box: full-size ladders side by side along the card's own width, newest card behind and up its lean.
export const FLAT_LAYOUT = Object.freeze({
  step: .47,          // a newer card, card heights up its lean
  minStep: 18,
  ladder: 38,         // a split ladder's step: the top strip that holds a newer card's top index
  ladderMin: 26,
  colMin: 44,         // ladders side by side: "10" in the top corner, card units
  colSqueeze: 32,     // ... and when nothing else fits (a split of four at the table's edge): a single-figure index
  splitGap: { 2: 84, more: 50 },
  gap: 6,
  maxShift: 36,
  table: [50, 1030],  // what the phone shows of the table (its 1.1 zoom), the desktop a little more
  // her total (left of her upcard): the players' cards may reach as high there as beside the shoe (both sides alike), and
  // her total moves up out of their way (game-cards.js placeBadges; free up to her left hand at x 406)
  dealerTotal: [300, 395], dealerTotalLow: 862,
});
const F = FLAT_LAYOUT;
const mul = (M, x, y) => [M[0] * x + M[2] * y, M[1] * x + M[3] * y];
/** A card's corners on screen: centre (x, y), frame M (a b c d of its face matrix), card size [w, h] in card units. */
export function cardCorners(M, [w, h], x = 0, y = 0) {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => { const [a, b] = mul(M, sx * w / 2, sy * h / 2); return [x + a, y + b]; });
}
/** The highest a card may reach at x (the table's edge, her hands and shoe, her total, her cards). */
export function feltTop(x) { return limitAt(x); }
function limitAt(x) {
  const inside = ([a, b]) => x > a && x < b;
  let top = L.rail;
  if (inside(L.hands) || inside(L.shoe)) top = L.edgeTop;
  if (inside(F.dealerTotal)) top = Math.max(top, F.dealerTotalLow);
  if (inside(L.zone)) top = Math.max(top, L.zoneLow);
  return top;
}
/** How far a card (its corners) lies below every limit it passes (negative: it reaches over one by that much). */
function clearance(poly) {
  const xs = poly.map(p => p[0]), x0 = Math.min(...xs), x1 = Math.max(...xs);
  let c = Infinity;
  for (let i = 0; i <= 16; i++) {
    const x = x0 + (x1 - x0) * i / 16;
    let top = Infinity;   // the card's highest point on the column x
    for (let j = 0; j < poly.length; j++) {
      const [ax, ay] = poly[j], [bx, by] = poly[(j + 1) % poly.length];
      if ((x < ax && x < bx) || (x > ax && x > bx)) continue;
      top = Math.min(top, ax === bx ? Math.min(ay, by) : ay + (by - ay) * (x - ax) / (bx - ax));
    }
    if (top < Infinity) c = Math.min(c, top - limitAt(x));
  }
  return c;
}

/** The x range of a convex polygon on the row y, or null. */
function rowRange(poly, y) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    if ((y < y1 && y < y2) || (y > y1 && y > y2)) continue;
    const xs = y1 === y2 ? [x1, x2] : [x1 + (x2 - x1) * (y - y1) / (y2 - y1)];
    for (const v of xs) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  }
  return lo <= hi ? [lo, hi] : null;
}
/** How far right of `left`'s cards `right`'s must start on every row they share: max(left's right edge - right's left edge). */
function separation(left, right) {
  const span = ps => [Math.min(...ps.flatMap(p => p.map(q => q[1]))), Math.max(...ps.flatMap(p => p.map(q => q[1])))];
  const [a0, a1] = span(left), [b0, b1] = span(right), y0 = Math.max(a0, b0), y1 = Math.min(a1, b1);
  let need = -Infinity;
  const rows = [...left, ...right].flatMap(p => p.map(q => q[1])).filter(y => y >= y0 && y <= y1);
  for (let y = y0; y <= y1 + 1e-6; y += Math.max(1, (y1 - y0) / 40)) rows.push(y);
  for (const y of rows) {
    let r = -Infinity, l = Infinity;
    for (const p of left) { const g = rowRange(p, y); if (g) r = Math.max(r, g[1]); }
    for (const p of right) { const g = rowRange(p, y); if (g) l = Math.min(l, g[0]); }
    if (r > -Infinity && l < Infinity) need = Math.max(need, r - l);
  }
  return need;
}

/** One hand of n cards: centres (offsets from the anchor, screen px) at compression t (1: as wished, 0: as close as allowed);
 *  dx is where the hand will lie, for the heights.
 *  Emil 26 Nov ("gör som det var i Kevins första version men att den inte överlappar andra kort"): Kevin's hand of 21-23 Nov
 *  as it was, half a card up and to the right per card (diagonal() above, in the card's size as it lies, `size`), then leaned
 *  with its box (x + y·lean); only the room is new: the steps close up as the table needs, never over a neighbour's cards,
 *  her hands, the shoe, her cards or the phone's edge. */
function oneHand(n, anchor, M, card, size, lean, t, dx = 0) {
  if (n <= 1) return [[0, 0]];
  const [W, H] = size, wide = Math.round(W * (n <= 4 ? .56 : .38)), tall = Math.round(H * .47);
  const sxMax = 10 + (wide - 10) * Math.min(1, Math.max(0, (t - .5) * 2));   // closes up first when the table is full (as Kevin's need())
  const raw = (i, sx, sy) => [sx * i - sy * i * lean - sx * (n - 1) / 2, -sy * i];   // centred as his (on the unleaned steps)
  // ... and moved in from the table's edge by the hand itself, so its heights are worked out where it will lie
  const edge = (sx, sy) => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const [px, py] = raw(i, sx, sy); for (const [x] of cardCorners(M, card, anchor.cx + px, anchor.cy + py)) { lo = Math.min(lo, x); hi = Math.max(hi, x); } }
    return lo < F.table[0] ? F.table[0] - lo : hi > F.table[1] ? F.table[1] - hi : 0;
  };
  const at = (i, sx, sy, e = edge(sx, sy)) => { const [x, y] = raw(i, sx, sy); return [x + e, y]; };
  const dxs = [].concat(dx);   // every place the hand may come to lie (layoutFlat's rounds): it must fit at all of them
  const fits = (sx, sy) => { const e = edge(sx, sy); for (let i = 1; i < n; i++) { const [px, py] = at(i, sx, sy, e); for (const d of dxs) if (clearance(cardCorners(M, card, anchor.cx + d + px, anchor.cy + py)) < 1) return false; } return true; };
  // the steps as his where they fit; where a card would reach over her cards, under her hands or the shoe, the pair of steps
  // (sideways, up) nearest his that fits, both closing up as little as they can together
  let sx = sxMax, sy = tall;
  if (!fits(sx, sy)) {
    let best = null;
    for (let y = tall; y >= L.minStep - 1e-6; y -= 2) for (let x = sxMax; x >= 10 - 1e-6; x -= Math.max(2, (sxMax - 10) / 10)) {
      const cost = (1 - y / tall) ** 2 + (1 - x / Math.max(1, sxMax)) ** 2;
      if (best && cost >= best.cost) continue;
      if (fits(x, y)) best = { x, y, cost };
    }
    ({ x: sx, y: sy } = best ?? { x: 10, y: L.minStep });
  }
  const P = i => at(i, sx, sy);
  return Array.from({ length: n }, (_, i) => P(i));
}

/** A split box: per hand its card centres (offsets from the anchor). widths: its totals' widths (screen px). */
function splitHands(counts, anchor, M, card, t, widths = [], dx = 0) {
  const m = counts.length;
  const wish = Math.max(m === 2 ? F.splitGap[2] : F.splitGap.more, totalsGap(widths) / Math.max(.2, Math.abs(M[0])));
  // the ladders keep their width while the single hands give up their drift (t from 1 to .5), then close up; t < 0: squeezed
  const g = t >= 0 ? F.colMin + (wish - F.colMin) * Math.min(1, t * 2) : F.colMin + (F.colMin - F.colSqueeze) * t;
  return counts.map((n, j) => {
    const x = (j - (m - 1) / 2) * g;
    let s = F.ladder;
    for (let pass = 0; pass < 4; pass++) {
      let next = s;
      for (let i = 1; i < n; i++) for (const d of [].concat(dx)) {
        const [px, py] = mul(M, x, -i * s), c = clearance(cardCorners(M, card, anchor.cx + d + px, anchor.cy + py));
        if (c < 1) next = Math.min(next, s + (c - 1) / (i * M[3]));
      }
      if (next >= s - 1e-3) break;
      s = Math.max(F.ladderMin, next);
    }
    return Array.from({ length: n }, (_, i) => mul(M, x, -i * s));
  });
}

const flatMemo = new Map(), planMemo = new Map(), sepMemo = new Map();
function remember(memo, key, make) {
  if (memo.has(key)) return memo.get(key);
  if (memo.size > 4000) memo.clear();
  const v = make(); memo.set(key, v); return v;
}
/**
 * The players' side for flat leaning cards. boxes: {seat: [count, …]}, anchors: {seat: {cx, cy}}, card: [w, h] in card
 * units, frames: {seat: [a, b, c, d]} (the face's matrix), leans: {seat: x per y of its lean}, widths: {seat: [split total
 * widths]}, size: a card as it lies on screen [w, h] (a single hand's steps, as Kevin's).
 * -> {seat: [{cards: [{x, y}] offsets from the anchor in screen px (lean included), ladder, row}]}
 */
export function layoutFlat(boxes, anchors, card, frames, leans = {}, widths = {}, size = card) {
  const occupied = Object.fromEntries(Object.entries(boxes).filter(([, c]) => c.length && c.some(n => n > 0)));
  const ks = Object.keys(occupied).sort((a, b) => anchors[a].cx - anchors[b].cx);
  const key = JSON.stringify([occupied, card, ks.map(k => [frames[k], leans[k], widths[k], anchors[k]]), size]);
  if (flatMemo.has(key)) return flatMemo.get(key);
  // a box's plan, its cards' outlines and two neighbours' distance are remembered (the search tries many compressions, and
  // the table while a card is dealt differs from the one before it in one box only)
  const boxKey = Object.fromEntries(ks.map(k => [k, JSON.stringify([k, occupied[k], anchors[k], frames[k], leans[k], widths[k], card, size])]));
  const plan = (k, t, dx = 0) => {
    const key = `${boxKey[k]}|${t}|${[].concat(dx).map(v => Math.round(v * 10) / 10)}`;
    const hands = remember(planMemo, key, () => {
      const c = occupied[k].map(n => Math.max(0, n));
      return c.length === 1 ? [oneHand(c[0], anchors[k], frames[k], card, size, leans[k] ?? 0, t, dx)] : splitHands(c, anchors[k], frames[k], card, t, widths[k], dx);
    });
    planKey.set(hands, key);
    return hands;
  };
  const planKey = new Map();
  const outlines = new Map();
  const polys = (k, hands) => { let o = outlines.get(hands); if (!o) outlines.set(hands, o = hands.flat().map(([x, y]) => cardCorners(frames[k], card, anchors[k].cx + x, anchors[k].cy + y))); return o; };
  const apart = (i, hands) => remember(sepMemo, `${planKey.get(hands[i])}#${planKey.get(hands[i + 1])}`,
    () => separation(polys(ks[i], hands[i]), polys(ks[i + 1], hands[i + 1])));
  // shifts s (screen x) per box: neighbours apart by their outlines, each over its ring, all on the table
  const shifts = (hands, give = 0, ms = F.maxShift) => {
    const ps = ks.map((k, i) => polys(k, hands[i])), xs = ps.map(p => p.flat().map(q => q[0]));
    const D = ks.slice(1).map((_, i) => apart(i, hands) + F.gap - give);
    // over its ring (maxShift) unless the table's edge says otherwise: the edge is hard, the ring soft
    const own = xs.map(x => {
      const tLo = F.table[0] - Math.min(...x), tHi = F.table[1] - Math.max(...x);
      if (tLo > tHi) return [tLo, tLo];                                           // wider than the table: from its left edge
      if (tHi < -ms) return [Math.max(tLo, tHi - 2 * ms), tHi];   // the right edge pushes it further in
      if (tLo > ms) return [tLo, Math.min(tHi, tLo + 2 * ms)];    // the left edge
      return [Math.max(-ms, tLo), Math.min(ms, tHi)];
    });
    const lo = [], hi = [];
    for (let i = 0; i < ks.length; i++) lo[i] = Math.max(own[i][0], i ? lo[i - 1] + D[i - 1] : -Infinity);
    for (let i = ks.length - 1; i >= 0; i--) hi[i] = Math.min(own[i][1], i < ks.length - 1 ? hi[i + 1] - D[i] : Infinity);
    return ks.some((_, i) => lo[i] > hi[i] + 1e-6) ? null : greedy(lo, hi, D);
  };
  // left to right: each box as near its ring as its window and its left neighbour allow
  // packed from the left and from the right, each box as near its ring as allowed, and the two averaged: both are within
  // the (convex) limits, so their mean is too, and a table that is the same on both sides is packed the same on both sides
  const greedy = (lo, hi, D) => {
    const a = [], b = [];
    for (let i = 0; i < lo.length; i++) a.push(Math.min(Math.max(0, lo[i], i ? a[i - 1] + D[i - 1] : -Infinity), hi[i]));
    for (let i = lo.length - 1; i >= 0; i--) b[i] = Math.max(Math.min(0, hi[i], i < lo.length - 1 ? b[i + 1] - D[i] : Infinity), lo[i]);
    return a.map((v, i) => (v + b[i]) / 2);
  };
  // nothing fits even at the closest: first the neighbours move further from their rings (a split of four at the table's
  // edge pushes its neighbour along), then every pair may overlap by the same few px, as few as the table needs
  const loose = () => {
    for (const t of [0, -.5, -1]) {
      const hands = ks.map(k => plan(k, t));
      for (const ms of [F.maxShift, 48, 64, 80]) { const s = shifts(hands, 0, ms); if (s) return { hands, s, t }; }
    }
    const hands = ks.map(k => plan(k, -1));
    return { hands, s: overlapping(hands), t: -1 };
  };
  // the closest that still holds the table's edge: every pair of neighbours overlapping by the same few px
  const overlapping = hands => {
    let a = 0, b = 400;
    if (!shifts(hands, b, 80)) return ks.map(() => 0);
    for (let i = 0; i < 10; i++) { const mid = (a + b) / 2; if (shifts(hands, mid, 80)) b = mid; else a = mid; }
    return shifts(hands, b, 80);
  };
  const at = t => { const hands = ks.map(k => plan(k, t)); const s = shifts(hands); return s && { hands, s, t }; };
  let best = at(1);
  if (!best) {
    if (at(0)) { let a = 0, b = 1; for (let i = 0; i < 7; i++) { const mid = (a + b) / 2; if (at(mid)) a = mid; else b = mid; } best = at(a); }
    else best = loose();   // nothing fits: squeezed, neighbours further along, at last overlapping evenly
  }
  // the heights again where each hand finally lies (the table's edge is higher or lower beside her hands and the shoe)
  // (until the heights and the places agree: a hand moved by its neighbours may come under her hands or cards there)
  // a hand is planned where it lies; one that swings back to a place it had (a cycle) must fit at every place it has had, so
  // its plan only gets more careful and the rounds end
  let hands = best.hands;
  const seen = ks.map(() => []), cyc = ks.map(() => false);
  let agreed = false;
  for (let round = 0; round < 8 && !agreed; round++) {
    if (round === 5) cyc.fill(true);   // still swinging: every hand must fit at every place it has had
    best.s.forEach((v, i) => { if (seen[i].slice(0, -1).some(d => Math.abs(d - v) < .5)) cyc[i] = true; if (!seen[i].some(d => Math.abs(d - v) < .5)) seen[i].push(v); });
    const next = ks.map((k, i) => plan(k, best.t, cyc[i] ? [...seen[i]].sort((a, b) => a - b) : best.s[i]));
    if (next.every((h, i) => h === hands[i] || JSON.stringify(h) === JSON.stringify(hands[i]))) { agreed = true; break; }
    hands = next;
    best.s = shifts(hands) ?? shifts(hands, 0, 64) ?? shifts(hands, 0, 80) ?? overlapping(hands);
  }
  const out = {};
  ks.forEach((k, i) => {
    const ladder = hands[i].length > 1;
    out[k] = hands[i].map(cs => ({ ladder, row: 0, cards: cs.map(([x, y]) => ({ x: x + best.s[i], y })) }));
  });
  if (flatMemo.size > 64) flatMemo.clear();
  flatMemo.set(key, out);
  return out;
}

/** Her cards when they lie flat and bigger (k: the card scale): steps that keep a "10" readable, closing up before a
 *  player's card in her row. rects: the players' cards [left, right, top] on screen. */
export function dealerRowFlat(n, anchor, [w, h], rects = [], k = 1) {
  if (n <= 1) return [{ x: 0, y: 0 }];
  const steps = [46, 46, 46, 44, 42, 40].map(s => s * k), least = 26 * k;   // a "10" needs 45 card units
  const natural = [-(w + 6), 0];
  for (let i = 2, x = 0; i < n; i++) natural.push(x += steps[Math.min(i - 2, steps.length - 1)]);
  const bottom = anchor.cy + h / 2, right = anchor.cx + natural.at(-1) + w / 2;
  let limit = right;
  for (const [l, r, t] of rects) if (t < bottom && r > anchor.cx + w / 2 && l - 2 < limit) limit = l - 2;
  limit = Math.max(limit, anchor.cx + w / 2 + least * (n - 2));
  const f = natural.at(-1) > 0 && limit < right ? (limit - w / 2 - anchor.cx) / natural.at(-1) : 1;
  return natural.map((x, i) => ({ x: i >= 2 ? x * f : x, y: 0 }));
}
