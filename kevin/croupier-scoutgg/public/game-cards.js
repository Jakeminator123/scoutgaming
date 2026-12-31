import {suitColor} from './game-presentation.js';
import { t as txt } from './texter.js';
import { svgNode } from './table-boxes.js';
import { total, totalLabel } from './game-events.js';
import { backAtTime, hasBack, faceAtTime, faceTriangles, firstFaceTime, flipFace, glideAtTime, hasGlide, triangleMatrices } from './card-face-projection.js';
// Takes where the hole card itself is on film from rest to rest: her turn of it (flip) and her check of it (kik, SV2-950)
const FILMED = new Set(['flip', 'kik']);
import { DEAL_CONTACT, FIXED_LAYOUT, cardPose, feltMatrix, feltDepth, cardScale, dealerFanOffset, splitHandAnchor, trackLean } from './card-table-layout.js';
import { TABLE_LAYOUT, FLAT_LAYOUT, cardCorners, dealerRow, dealerRowFlat, feltTop, layoutFlat, layoutPlayers, placeTotals } from './table-layout.js';
import { dealerHandClip } from './dealer-hand-occlusion.js';
import { dealer as chosenDealer } from './dealers.js';

// One stable SVG node per server-issued draw. Motion is driven by source frames.
export function createGameCards(svg, manifest, { fixed = FIXED_LAYOUT } = {}) {
  const positions = new Map(manifest.deal.map(d => [d.id.replace('deal_pos', ''), d.kort]));
  const { bredd: width, hojd: height } = manifest.kort_storlek;
  const prefix = `${svg.id || 'cards'}-felt`;
  const defs = svgNode('defs');
  const faceClip = svgNode('clipPath', {id: `${prefix}-face`, clipPathUnits:'userSpaceOnUse'});
  faceClip.append(svgNode('rect', {x:-width/2+1,y:-height/2+1,width:width-2,height:height-2,rx:3}));
  defs.append(faceClip);
  // Local triangle clips (the corner-pin mesh) are shared; per-card visible-paper clips exclude fingers.
  const triangles = faceTriangles(width, height);
  for (const [i, points] of triangles.entries()) {
    const clip = svgNode('clipPath', {id: `${prefix}-triangle-${i}`, clipPathUnits:'userSpaceOnUse'});
    clip.append(svgNode('polygon', {points: points.map(p=>p.join(',')).join(' ')})); defs.append(clip);
  }
  const handClip = svgNode('clipPath', {id:`${prefix}-hands`,clipPathUnits:'userSpaceOnUse'});
  const handPath = svgNode('path', {'clip-rule':'evenodd',d:dealerHandClip()});
  handClip.append(handPath);defs.append(handClip);
  const cardLayer = svgNode('g', { class: 'card-layer', 'clip-path':`url(#${prefix}-hands)` }), badges = svgNode('g', { class: 'card-totals' });
  svg.replaceChildren(defs, cardLayer, badges);
  const nodes = new Map();
  const linkLayer = svgNode('g', { class: 'split-links' }), links = new Map();   // the lines tying a split box's totals to its ring
  let hands = [], pending = null;
  let handClipPath = dealerHandClip();

  function face(card, inkOnly = false) {
    const group = svgNode('g', { class: 'card-face' });
    if (!card.r) {
      // Match Emil's filmed back at the hole/flip handoff, in every brand.
      group.append(svgNode('rect',{x:-width/2,y:-height/2,width,height,rx:3,fill:'#050404',stroke:'#050404','stroke-width':1}));
      group.append(svgNode('image',{href:'/media/cards/back-scout.png',x:-width/2,y:-height/2,width,height,'aria-label':txt('cardBack')}));
      return group;
    }
    // cardStyle 'clean' (the local live dealers, Kevin 24 Nov "they have frames where they look so wierd"): white paper, no outline
    const clean = chosenDealer.cardStyle === 'clean';
    if (!inkOnly) group.append(svgNode('rect', { x: -width/2, y: -height/2, width, height, rx: clean ? 5 : 4,
      fill: clean ? '#f7f7f4' : '#eaf1f2', stroke: clean ? 'none' : '#c9c3af', 'stroke-width': clean ? 0 : .8 }));
    const color = suitColor(card.s);
    const ink = svgNode('g', {'clip-path': `url(#${prefix}-face)`});
    if (fixed) {
      // Emil 16 Oct: the index tight in the corners, rank and suit on one line, upright both top left and bottom right (a
      // card turned half a turn reads a 6 as a 9): in a hand only a strip of each card shows, and the strip holds its index.
      const font = { fill: color, 'font-family': '"Roboto Condensed", "Arial Narrow", sans-serif-condensed, Arial, sans-serif', 'font-weight': 700, 'letter-spacing': -.3 };
      const index = (x, y, anchor, rank, suit) => {
        const t = svgNode('text', { ...font, x, y, 'text-anchor': anchor, 'font-size': rank });
        t.append(svgNode('tspan', {}, card.r), svgNode('tspan', { 'font-size': suit, dx: 1.5 }, card.s));
        return t;
      };
      // Emil 16 Oct: the rank 15 % bigger (23 -> 26.5 top, 21 -> 24 bottom), the suit as it was.
      // Kevin 22 Nov (his example, screenshot 15.21.04: "siffrorna är större och ikonen större"): the index about a third of
      // the card high, rank and suit nearly the same size, the same in both corners; the middle suit a little smaller so the
      // two never crowd it
      // Kevin 23 Nov: the cards lie flatter now (as on his example), so the print is a tenth bigger and reads as high on screen as
      // it did (38/31/28 -> 42/34/30); "10" still fits the strip a card shows under the next one.
      ink.append(index(-width / 2 + 3, -height / 2 + 35, 'start', 42, 34), index(width / 2 - 3, height / 2 - 5, 'end', 42, 34),
        svgNode('text', { y: 11, 'text-anchor': 'middle', fill: color, 'font-family': 'Georgia', 'font-size': 30 }, card.s));
      group.append(ink);
      return group;
    }
    const corner = svgNode('g', { fill: color, 'text-anchor': 'middle', 'font-family': 'Arial', 'font-weight': '700' });
    corner.append(svgNode('text', { x: -18, y: -19, 'font-size': 25 }, card.r), svgNode('text', { x: -18, y: 2, 'font-size': 22 }, card.s));   // Kevin 22 Nov: bigger, as his example
    ink.append(corner);
    const inverted = corner.cloneNode(true); inverted.setAttribute('transform', 'rotate(180)'); ink.append(inverted);
    ink.append(svgNode('text', { y: 9, 'text-anchor': 'middle', fill: color, 'font-family': 'Georgia', 'font-size': 24 }, card.s));
    group.append(ink);
    return group;
  }
  // A ready dealer's table (table-layout.js): every card's place from the whole table at once. While a card is dealt the
  // rest of the table goes from the layout without it to the layout with it: the players' cards glide over half a second
  // from just before it touches down (its face shows only for the last few frames of the throw, too short a move to read
  // as a glide), her upcard moves aside as far as her hole card has travelled (Emil #7); the incoming card leans from
  // her fingers into its place, as before.
  const size = [width * cardScale(), height * feltDepth() * cardScale()], GLIDE_LEAD = .25, GLIDE_SECONDS = .5;   // a card as big and as high as it lies
  // Kevin 22 Nov ("för sneda ... peka mot dealern men normalt som exemplet", screenshot 15.21.04): a box's cards lean their long
  // sides toward a vanishing point above the dealer: about 33 degrees at boxes 1 and 7 (as measured on his example), upright
  // at box 4. Kevin 23 Nov (the same example, "så korten sitter perfekt i bordet"): part of that lean is a slight turn of the
  // card on the table, as on his example, so its short edges slope too (feltMatrix, FELT_TURN): 8-9 degrees at boxes 1 and 7.
  const LEAN_OUTER = Math.tan(33 * Math.PI / 180);   // 23 Nov: his six cards measured again lean 23-41 degrees, 33 on average (was 30)
  let vanish = null;
  function seatShear(seat) {
    const p = positions.get(seat);
    if (seat === 'dealer' || feltDepth() === 1 || !p) return 0;
    if (!vanish) { const a = positions.get('1'), m = positions.get('4'); vanish = a && m ? { x: m.cx, y: a.cy - (m.cx - a.cx) / LEAN_OUTER } : { x: 540, y: 280 }; }
    return (p.cx - vanish.x) / (p.cy - vanish.y);
  }
  // an offset on the table, leaning the same way (a newer card lies further up its own leaning column)
  const turn = (o, sh) => (sh ? { x: o.x + o.y * sh, y: o.y } : o);
  const anchorOf = seat => { const p = positions.get(seat); return { cx: p.cx, cy: p.cy }; };
  const frameOf = seat => feltMatrix(seat === 'dealer' ? 0 : seatShear(seat)).slice(0, 4);   // a card's face matrix (a b c d)
  const polyOf = (seat, p) => cardCorners(frameOf(seat), [width, height], p.x, p.y);
  function fixedLayout() {
    const deal = pending && !FILMED.has(pending.track) ? pending : null;
    const lean = deal ? trackLean(deal.track, deal.time) : 1;
    // Kevin 21 Nov ("under delandet följer de inte med"): a flat dealer's incoming card stays exactly on his filmed card while he
    // carries it, and slides to its own place in the hand only while it lies down (layDown's last FLAT_LEAD s)
    const settle = deal && chosenDealer.faceTracks?.[deal.track] ? landing(deal) : lean;   // every dealer with a track for this card
    const dealHand = deal ? hands.find(h => h.seat === deal.seat && h.draws.has(deal.draw)) : null;
    const reserve = dealHand && !dealHand.cards.some(c => c.shoeDraw === deal.draw) ? 1 : 0;
    const count = (h, without = false) => h.cards.length + (h === dealHand ? reserve - (without ? 1 : 0) : 0);
    const seats = {};
    for (const h of hands) if (h.seat !== 'dealer') (seats[h.seat] ??= []).push(h);
    const anchors = Object.fromEntries(Object.keys(seats).map(k => [k, anchorOf(k)]));
    const active = Object.fromEntries(Object.entries(seats).map(([k, hs]) => [k, hs.findIndex(h => h.active)]).filter(([, i]) => i >= 0));
    const boxes = without => Object.fromEntries(Object.entries(seats).map(([k, hs]) => [k, hs.map(h => Math.max(0, count(h, without)))]));
    const widths = Object.fromEntries(Object.entries(seats).filter(([, hs]) => hs.length > 1).map(([k, hs]) => [k, hs.map(h => h.badge?.width ?? 58)]));
    // Emil 26 Nov: flat cards that lean toward the dealer are laid out in their own frame (table-layout.js layoutFlat), the
    // lean already in the offsets; upright cards (feltDepth 1) as before
    const flat = feltDepth() !== 1, frames = {}, leans = {};
    if (flat) for (const k of Object.keys(seats)) { frames[k] = frameOf(k); leans[k] = seatShear(k); }
    const lay = b => flat ? layoutFlat(b, anchors, [width, height], frames, leans, widths, size) : layoutPlayers(b, anchors, size, active, widths);
    const now = lay(boxes(false));
    const before = deal && dealHand && dealHand.seat !== 'dealer' ? lay(boxes(true)) : now;
    const poses = new Map(), rects = [];
    const ease = t => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;
    // Kevin 21 Nov: half-card steps make room in bigger moves, so the glide starts and ends softly (smoothstep, never more than
    // an eighth of the way in one frame) instead of the quick-start cubic: the hand still never jumps
    const smooth = t => { const p = Math.max(0, Math.min(1, t)); return p * p * (3 - 2 * p); };
    // Kevin 23 Nov: with a track the hand has made room when the new card is put down (it used to go on for a quarter of a second after)
    const glideEnd = chosenDealer.faceTracks?.[deal?.track] ? downOf(deal) : (deal?.contact ?? 0) + GLIDE_LEAD;
    // a longer way to its new place takes longer (Emil 26 Nov: Kevin's half-card steps close up from four cards to five, ~70 px):
    // never more than about 5 px a frame, from half a second up to one
    let far = 0;
    if (deal) for (const [k, hs] of Object.entries(now)) hs.forEach((h, j) => h.cards.forEach((c, i) => { const b = before[k]?.[j]?.cards?.[i]; if (b) far = Math.max(far, Math.hypot(c.x - b.x, c.y - b.y)); }));
    const glideFor = Math.min(1, Math.max(GLIDE_SECONDS, far * 1.5 / 5 / 24));
    const glide = !deal ? 1 : dealHand?.seat === 'dealer' ? lean : smooth((deal.time - glideEnd + glideFor) / glideFor);
    const lerp = (b, n) => ({ x: b.x + (n.x - b.x) * glide, y: b.y + (n.y - b.y) * glide });
    const place = (h, offsNow, offsBefore, a) => h.cards.forEach((c, i) => {
      const n = offsNow[i] ?? { x: 0, y: 0 };
      const raw = !deal ? n : c.shoeDraw === deal.draw ? { x: n.x * settle, y: n.y * settle } : lerp(offsBefore?.[i] ?? n, n);
      const o = flat || h.seat === 'dealer' ? raw : turn(raw, seatShear(h.seat));
      poses.set(c.shoeDraw, { x: a.cx + o.x, y: a.cy + o.y });
    });
    // a hand turned toward the dealer reaches further out with its corners: moved in so its outermost card stays on the table
    const keepOnTable = h => {
      const sh = seatShear(h.seat); if (!sh) return;
      const [m0, , m2] = feltMatrix(sh), reach = Math.abs(m0) * width / 2 + Math.abs(m2) * height / 2;
      const xs = h.cards.map(c => poses.get(c.shoeDraw)?.x).filter(x => x != null); if (!xs.length) return;
      const lo = Math.min(...xs) - reach, hi = Math.max(...xs) + reach, [left, right] = TABLE_LAYOUT.table.map((x, i) => x + (i ? -28 : 28));   // a margin: the phone shows a little less than the table
      const dx = lo < left ? left - lo : hi > right ? right - hi : 0;
      if (dx) for (const c of h.cards) { const p = poses.get(c.shoeDraw); if (p) p.x += dx * (deal && c.shoeDraw === deal.draw ? settle : 1); }   // the carried card stays on his
    };
    for (const [k, hs] of Object.entries(seats)) hs.forEach((h, j) => {
      const a = anchors[k], n = now[k]?.[j]?.cards ?? [];
      for (const o of n) {
        if (!flat) { rects.push([a.cx + o.x - width / 2, a.cx + o.x + width / 2, a.cy + o.y - height / 2]); continue; }
        const q = cardCorners(frames[k], [width, height], a.cx + o.x, a.cy + o.y), xs = q.map(p => p[0]);
        rects.push([Math.min(...xs), Math.max(...xs), Math.min(...q.map(p => p[1]))]);
      }
      place(h, n, before[k]?.[j]?.cards, a);
      if (!flat) keepOnTable(h);
    });
    const dealer = hands.find(h => h.seat === 'dealer');
    if (dealer) {
      const a = anchorOf('dealer'), n = count(dealer);
      const row = m => flat ? dealerRowFlat(m, a, size, rects, cardScale()) : dealerRow(m, a, size, rects);
      place(dealer, row(n), dealHand === dealer ? row(n - 1) : null, a);
    }
    return { poses, dealing: Boolean(deal), seats, now };
  }

  // The totals (Emil 16 Oct): a hand's total under its first card; a split box's totals all at full size on one line
  // tied to its ring, a total that would meet its neighbour lifted onto its own cards' bottom edge.
  function placeBadges({ poses, seats, now }) {
    const { dy, splitDy, h: pillH } = TABLE_LAYOUT.pill, taken = [];
    const at = (b, x, y) => { b.x = x; b.y = y; b.node.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`); };
    const first = h => poses.get(h.cards[0]?.shoeDraw);
    // Emil 26 Nov: a total never lies on another hand's cards or another total, and stays on what the phone shows
    const flat = feltDepth() !== 1, [tl, tr] = FLAT_LAYOUT.table;
    const others = seat => hands.filter(h => h.seat !== seat).flatMap(h => h.cards.map(c => poses.get(c.shoeDraw)).filter(Boolean).map(p => polyOf(h.seat, p)));
    const inPoly = ([x, y], q) => { let r = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i][1] > y) !== (q[j][1] > y) && x < (q[j][0] - q[i][0]) * (y - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) r = !r; return r; };
    // how much of a total (its rounded outline, sampled) lies on those cards or on a total already placed
    const r = pillH / 2, inPill = ([px, py], t) => Math.hypot(Math.max(0, Math.abs(px - t.x) - (t.w / 2 - r)), py - t.y) < r;
    const clash = (x, y, w, polys) => {   // 2 px around it, every 4 px
      let n = 0;
      const W = w + 4, H = pillH + 4, bigger = ([px, py]) => Math.hypot(Math.max(0, Math.abs(px - x) - (W / 2 - H / 2)), py - y) < H / 2;
      for (let i = 0; i <= Math.ceil(W / 4); i++) for (let j = 0; j <= 13; j++) {
        const p = [x - W / 2 + W * i / Math.ceil(W / 4), y - H / 2 + H * j / 13];
        if (!bigger(p)) continue;
        if (polys.some(q => inPoly(p, q)) || taken.some(t => inPill(p, t))) n++;
      }
      return n;
    };
    // Emil 26 Nov: with flat cards the split totals (the least free) are placed before the single hands' totals, which move
    // aside for them; upright cards as before
    const singles = which => { for (const hand of hands) {
      if (!hand.badge || !first(hand)) continue;
      if ((which === 'dealer') !== (hand.seat === 'dealer')) continue;
      const { cx, cy } = anchorOf(hand.seat);
      // hers stays where it always was, left of her upcard's slot (table-layout keeps the players' cards below it)
      if (hand.seat === 'dealer') {
        // left of her upcard; when a player's long hand reaches up there (flat cards, Emil 26 Nov) it moves up out of its way
        const x = cx + dealerRow(2, { cx, cy }, size)[0].x - 73 * cardScale() - (hand.badge.width - 76) / 2, polys = flat ? others('dealer') : [];
        let best = { y: cy, n: Infinity };
        for (let dy = 0; dy <= 90; dy += 4) { const n = clash(x, cy - dy, hand.badge.width, polys); if (n < best.n) best = { y: cy - dy, n }; if (!n) break; }
        at(hand.badge, x, best.y); taken.push({ x: hand.badge.x, y: hand.badge.y, w: hand.badge.width }); continue;
      }
      if (hand.splitCount > 1) continue;
      // Kevin 23 Nov (his example of how the cards lie, screenshot 15.21.04: nothing lies on the cards): a flat card is lower
      // than an upright one, so the total at its old height lay over the card's lower index. Now it sits just under the first
      // card's lower edge, wherever that edge is under the total (a card that leans and turns has a sloping lower edge).
      const p0 = first(hand), x = Math.min(Math.max(cx, p0.x - 10), p0.x + 30);
      if (feltDepth() === 1) { at(hand.badge, x, cy + dy); taken.push({ x: hand.badge.x, y: hand.badge.y, w: hand.badge.width }); continue; }
      const m = feltMatrix(seatShear(hand.seat)), end = sx => [p0.x + m[0] * sx * width / 2 + m[2] * height / 2, p0.y + m[1] * sx * width / 2 + m[3] * height / 2];
      const [lx, ly] = end(-1), [rx, ry] = end(1), edge = px => ly + (ry - ly) * Math.min(1, Math.max(0, (px - lx) / (rx - lx)));
      const straight = hand.badge.width / 2 - pillH / 2;   // the total's straight top; its rounded ends fall away from a sloping edge
      const under = px => Math.max(edge(px - straight), edge(px + straight)) + 1 + pillH / 2;
      // directly under its first card; if that lies on someone else's cards or total (or off the phone), the nearest place
      // that does not: sideways along the card's edge first, then lower
      const bw = hand.badge.width, inside = px => Math.min(Math.max(px, tl + bw / 2), tr - bw / 2), polys = others(hand.seat);
      let best = null;
      for (let dy = 0; dy <= 48 && !(best && best.n === 0); dy += 4)
        for (const dx of [0, -6, 6, -12, 12, -18, 18, -24, 24, -32, 32, -40, 40, -50, 50, -60, 60]) {
          const px = inside(x + dx), py = under(px) + dy, n = clash(px, py, bw, polys);
          if (!best || n < best.n) best = { x: px, y: py, n };
          if (n === 0) break;
        }
      at(hand.badge, best.x, best.y);
      taken.push({ x: hand.badge.x, y: hand.badge.y, w: hand.badge.width });
    } };
    const splits = () => { for (const [k, hs] of Object.entries(seats)) {
      const link = links.get(k);
      if (hs.length < 2) continue;
      const front = hs.filter((h, j) => h.badge && first(h) && (now[k]?.[j]?.row ?? 0) === 0);
      const { cx, cy } = anchorOf(k);
      const low = flat ? Math.max(...front.map(h => Math.max(...polyOf(k, first(h)).map(p => p[1])))) + 1 + pillH / 2 : -Infinity;
      const base = Math.max(cy + splitDy, low);
      const px = h => flat ? Math.min(Math.max(first(h).x, tl + h.badge.width / 2), tr - h.badge.width / 2) : first(h).x;
      const ys = placeTotals(front.map(h => ({ x: px(h), w: h.badge.width })), base, taken);
      // a total on a neighbour's cards goes a little lower (never up into its own hands' indices)
      const near = flat ? others(k) : [], pills = front.map((h, i) => ({ x: px(h), y: ys[i], w: h.badge.width }));
      // two totals meet where their rounded outlines do (placeTotals keeps 3 px between them)
      const meets = (p, y) => [...pills, ...taken].some(q => q !== p && Math.hypot(Math.max(0, Math.abs(p.x - q.x) - (p.w / 2 - pillH / 2) - (q.w / 2 - pillH / 2)), y - q.y) < pillH + 3);
      // Emil 26 Nov: a total that placeTotals lifts onto the cards (three or four hands, wide totals) hides their indices; with
      // flat cards it goes above its own hand's newest card instead, where the felt is free (never up into her hands, the
      // shoe or her cards, never onto anything else)
      if (flat) pills.forEach((p, i) => {
        if (p.y >= base - 1) return;
        const h = front[i], top = Math.min(...h.cards.map(c => poses.get(c.shoeDraw)).filter(Boolean).flatMap(q => polyOf(k, q).map(v => v[1])));
        const mine = hs.filter(o => o !== h).flatMap(o => o.cards.map(c => poses.get(c.shoeDraw)).filter(Boolean).map(q => polyOf(k, q)));
        for (let y = top - pillH / 2 - 4; y >= top - pillH / 2 - 64; y -= 4) {
          if (![p.x - p.w / 2 + 6, p.x, p.x + p.w / 2 - 6].every(x => y - pillH / 2 >= feltTop(x))) break;   // no higher than the felt
          if (!meets(p, y) && !clash(p.x, y, p.w, [...near, ...mine])) { p.y = y; break; }
        }
      });
      pills.forEach(p => {
        if (!flat || !clash(p.x, p.y, p.w, near)) return;
        // lower first, then sideways toward its own ring, then up onto its own hands (split D lifts totals so), on the phone,
        // never onto the others of its box
        let best = null;
        for (const dy of [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, -12, -24, -36, -48, -54, -60]) for (const dx of [0, -6, 6, -12, 12, -18, 18, -24, 24, -30, 30]) {
          const x = Math.min(Math.max(p.x + dx, tl + p.w / 2), tr - p.w / 2), y = p.y + dy, q = { ...p, x };
          if (meets(q, y)) continue;
          const n = clash(x, y, p.w, near), cost = n * 1000 + Math.abs(dy) * (dy < 0 ? 4 : 1) + Math.abs(x - cx) * .2;
          if (!best || cost < best.cost) best = { x, y, cost };
          if (!n) break;
        }
        if (best) { p.x = best.x; p.y = best.y; }
      });
      front.forEach((h, i) => { at(h.badge, pills[i].x, pills[i].y); taken.push({ x: h.badge.x, y: pills[i].y, w: h.badge.width }); });
      hs.forEach(h => {
        if (!h.badge || !first(h) || front.includes(h)) return;
        const top = poses.get(h.cards.at(-1).shoeDraw);
        at(h.badge, top.x, top.y - height / 2 - pillH / 2 - 2);
      });
      if (!link || !front.length) continue;
      const xs = front.map(h => h.badge.x), lo = Math.min(...xs), hi = Math.max(...xs);
      link.setAttribute('d', `M${lo.toFixed(1)} ${base}H${hi.toFixed(1)}M${Math.min(Math.max(cx, lo), hi).toFixed(1)} ${base}L${cx} ${cy + 78}`
        + front.filter(h => h.badge.y < base).map(h => `M${h.badge.x.toFixed(1)} ${base}V${h.badge.y.toFixed(1)}`).join(''));
    } };
    singles('dealer');
    if (flat) { splits(); singles('players'); } else { singles('players'); splits(); }
  }

  // Kevin 24 Nov ("when he takes the card from the shoe its wierd redner its breaks"): the card he carries before it shows its
  // face is drawn too, its back on the filmed card (backAtTime), the size it will lie at (layDown) so nothing jumps when its face
  // comes; under the dealer layer like every card, so his fingers stay on it. Gone the frame its face track takes over.
  let carried = null;
  function drawCarried() {
    // the turned hole card too (track 'flip', Kevin 24 Nov: "the last card in black ... its half"): his filmed card is smaller than
    // the game's, so while he lifts and turns it the game's own back stays, on his card, until its face shows
    // Kevin 24 Nov ("twitching in utdelning ... card size sticks"): with a glide the back is the game's one rigid card on its
    // smoothed way from the shoe (glideAtTime), not the outline of whatever was seen of his; nothing while it is in the shoe
    const before = fixed && pending && pending.time + 1e-6 < firstFaceTime(pending.track);
    const rigid = before && pending.track !== 'flip' ? glideAtTime(pending.track, pending.time) : undefined;
    const t = !before ? null : rigid !== undefined ? rigid : backAtTime(pending.track, pending.time);
    // the turn: the hole card already lies flat where the game laid it (its slot beside the upcard), so the game's back starts
    // there, exactly the resting card's size, and follows his lift from it (never flattened a second time: it was half as high)
    const flip = t && pending.track === 'flip', rest = flip ? nodes.get(pending.draw)?.pose : null;
    const at = flip ? (rest && { cx: rest.x, cy: rest.y }) : t && positions.get(pending.seat);
    if (!at) { carried?.group.setAttribute('display', 'none'); return; }
    if (!carried) {
      const group = svgNode('g', { class: 'playing-card card-carried' }), ink = svgNode('g');
      const body = svgNode('polygon', { class: 'card-paper', fill: '#050404', stroke: '#050404', 'stroke-width': 1, 'stroke-linejoin': 'round' });
      const pieces = triangles.map((_, i) => { const piece = svgNode('g'), local = svgNode('g', { 'clip-path': `url(#${prefix}-triangle-${i})` }); local.append(face({}, true)); piece.append(local); return piece; });
      // what is seen of it: all of it, or while it leaves the shoe only what has come out of the mouth (rigid.mouth)
      const clip = svgNode('clipPath', { id: `${prefix}-carried`, clipPathUnits: 'userSpaceOnUse' }), seen = svgNode('polygon');
      clip.append(seen); defs.append(clip); ink.setAttribute('clip-path', `url(#${prefix}-carried)`);
      ink.append(...pieces); group.append(body, ink); carried = { group, body, pieces, seen };
    }
    if (carried.group.parentNode !== cardLayer || cardLayer.lastChild !== carried.group) cardLayer.append(carried.group);
    let laid;
    if (flip && exact('flip')) laid = layDown(t, pending, pending.seat);   // filmed at the game's size, lying where the game's card lies
    else if (flip) {
      const q0 = chosenDealer.faceTracks.flip.back[0].q, xs = q0.map(p => p[0]), ys = q0.map(p => p[1]);
      const c0 = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      const sx = size[0] / Math.max(1, Math.max(...xs) - Math.min(...xs)), sy = size[1] / Math.max(1, Math.max(...ys) - Math.min(...ys));
      const map = qs => qs.map(([x, y]) => [(x - c0[0]) * sx, (y - c0[1]) * sy]);
      laid = { ...t, q: map(t.q), p: map(t.p), body: map(t.body) };
    } else laid = layDown(t, pending, pending.seat);
    carried.group.setAttribute('display', 'inline');
    carried.group.setAttribute('transform', `translate(${at.cx} ${at.cy})`);
    // leaving the shoe: only what is past the mouth is seen (the half of the table beyond glide.mouth, the way it travels), so the
    // card comes out of the shoe instead of appearing on it
    const out = t.mouth ? pastMouth(laid.body, t.mouth) : laid.body;
    if (out.length < 3) { carried.group.setAttribute('display', 'none'); return; }
    const pts = out.map(p => p.join(',')).join(' ');
    carried.body.setAttribute('points', pts); carried.seen.setAttribute('points', pts);
    triangleMatrices(laid.q, width, height).forEach((m, i) => carried.pieces[i].setAttribute('transform', `matrix(${m.join(' ')})`));
  }
  // a polygon cut by the shoe's mouth: what lies on the far side of the line through m across u (Sutherland-Hodgman, one edge)
  function pastMouth(poly, { m, u }) {
    const side = p => (p[0] - m[0]) * u[0] + (p[1] - m[1]) * u[1], kept = [];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length], da = side(a), db = side(b);
      if (da >= 0) kept.push(a);
      if ((da >= 0) !== (db >= 0)) { const k = da / (da - db); kept.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); }
    });
    return kept;
  }
  function move() {
    drawCarried();
    // Mask the complete layer in source coordinates, including already dealt
    // cards. A mask on only the incoming face leaves old cards over her fingers.
    // Keep tracking past face release until the filmed hand has withdrawn.
    const path = dealerHandClip(pending?.track, pending?.time);
    if (path !== handClipPath) { handPath.setAttribute('d', path); handClipPath = path; }
    const table = fixed ? fixedLayout() : null;
    for (const hand of hands) {
      const anchor = hand.anchor;
      const deal = !FILMED.has(pending?.track) && pending?.seat === hand.seat && hand.draws.has(pending.draw) ? pending : null;
      const incoming = deal ? hand.cards.findIndex(c => c.shoeDraw === deal.draw) : -1;
      // Before the incoming card becomes visible, reserve its eventual last slot.
      const count = hand.cards.length + (deal && incoming < 0 ? 1 : 0);
      hand.cards.forEach((card, index) => {
        const pose = table ? table.poses.get(card.shoeDraw) : cardPose({ index, count, anchor, width,
          incomingIndex: deal ? (incoming < 0 ? count - 1 : incoming) : -1,
          time: deal?.time, contact: deal?.contact, lean: deal ? trackLean(deal.track, deal.time) : 1, splitCount: hand.splitCount, seat: hand.seat });
        const entry = nodes.get(card.shoeDraw);
        const layoutKey = `${anchor.cx}:${anchor.cy}:${hand.splitCount}`;
        // A ready dealer's card that moves while nothing is dealt (a split, a hand settling) glides to its new place.
        if (table && !table.dealing && entry.pose && Math.hypot(entry.pose.x - pose.x, entry.pose.y - pose.y) > .5) {
          entry.shift?.cancel();
          entry.shift = entry.group.animate?.([
            { transform: `translate(${entry.pose.x}px, ${entry.pose.y}px)` },
            { transform: `translate(${pose.x}px, ${pose.y}px)` },
          ], { duration: 260, easing: 'ease-out' });
        } else if (!table && entry.pose && entry.layoutKey !== layoutKey) {
          entry.shift?.cancel();
          entry.shift = entry.group.animate?.([
            {transform:`translate(${entry.pose.x}px, ${entry.pose.y}px)`},
            {transform:`translate(${pose.x}px, ${pose.y}px)`},
          ], {duration:220,easing:'ease-out'});
        }
        entry.pose = pose; entry.layoutKey = layoutKey;

        // The prop is stationary once the fingers release it. Stop thresholding
        // its paper then: the dealer clip's neutral final frame has a broken
        // white mask, which otherwise punches flashing holes in the black back.
        // Emil turns the hole card on film (every dealer's flip is filmed now), so the game hides its own meanwhile.
        // SV2-950: and while she checks it for blackjack (kik: the filmed card lifts under her fingers and lies down again).
        const turning = FILMED.has(pending?.track) && pending.draw === card.shoeDraw && entry.signature === 'hidden';
        // #9: once face-up on film, the face takes the filmed card's tracked shape as it settles (filmed flips only)
        const flipping = !chosenDealer.ready && pending?.track === 'flip' && pending.draw === card.shoeDraw && !turning
          ? flipFace(pending.time ?? 0, width, height) : null;
        // A ready dealer's turned card is corner-pinned on its filmed track until it rests, like a dealt one.
        // The table may show the card a frame before the video presents its first face-up frame (wall clock vs
        // video): it is pinned to that first pose then, never drawn at rest beside his hand.
        const turned = chosenDealer.ready && pending?.track === 'flip' && pending.draw === card.shoeDraw && !turning && pending.time + 1e-6 < pending.clear
          ? faceAtTime('flip', Math.max(pending.time, firstFaceTime('flip'))) : null;
        const filmed = deal?.draw === card.shoeDraw && deal.time + 1e-6 < downOf(deal)   // on his card until he puts it down
          ? (glideAtTime(deal.track, Math.max(deal.time, firstFaceTime(deal.track))) ?? faceAtTime(deal.track, Math.max(deal.time, firstFaceTime(deal.track)))) : flipping ?? turned;   // the rigid card (glide) where the track has one
        // Kevin 21 Nov (cards lie flat, like the chips): over its last FLAT_LEAD s the filmed card lies down onto the felt, its
        // height easing to feltDepth about its centre, so it meets the flat card at rest without a jump. The dealer layer still
        // hides the filmed prop by its own, unflattened track.
        const tracked = filmed && layDown(filmed, pending, hand.seat);
        const px = pose.x, py = pose.y;
        // a card he still carries face down (its back drawn by drawCarried) is not drawn here as well, frozen where it lands
        const carriedNow = (deal?.draw === card.shoeDraw && (hasBack(deal.track) || hasGlide(deal.track)) && deal.time + 1e-6 < firstFaceTime(deal.track))
          || (pending?.track === 'flip' && pending.draw === card.shoeDraw && hasBack('flip') && pending.time + 1e-6 < firstFaceTime('flip'));
        const motionKey=`${turning || carriedNow}:${px.toFixed(3)}:${py.toFixed(3)}:${flipping ? 'flip' + flipping.frame : tracked ? Math.floor(pending.time*24+1e-5) : 'rest'}:${entry.signature}`;
        if(entry.motionKey===motionKey)return;
        entry.motionKey=motionKey;
        entry.group.setAttribute('display', turning || carriedNow ? 'none' : 'inline');
        entry.group.setAttribute('transform', `translate(${px.toFixed(3)} ${py.toFixed(3)})`);
        entry.face.setAttribute('visibility', tracked ? 'hidden' : 'visible');
        entry.projected.setAttribute('visibility', tracked ? 'visible' : 'hidden');
        entry.group.style.filter = tracked ? 'none' : '';
        // The mesh's artwork copies exist only while the card is pinned to the film (one card at a time).
        if (!tracked && entry.pieces) { entry.ink.replaceChildren(); entry.pieces = null; }
        if (tracked && !entry.pieces) {
          entry.pieces = triangles.map((_, i)=>{
            const piece=svgNode('g'), local=svgNode('g',{'clip-path':`url(#${prefix}-triangle-${i})`});
            local.append(face(card,true));piece.append(local);return piece;
          });
          entry.ink.replaceChildren(...entry.pieces);
        }
        if (tracked) {
          // Source video lies below ALL game cards. Opaque visible paper must
          // cover older card ink, while its contour leaves the filmed fingers intact.
          entry.body.setAttribute('points', tracked.body.map(p=>p.join(',')).join(' '));
          // a rigid card (glide) is the card that will lie there: its own paper, not the film's light on his prop
          const paperColor = card.r ? (tracked.glide ? (chosenDealer.cardStyle === 'clean' ? '#f7f7f4' : '#eaf1f2') : `rgb(${tracked.paper.join(' ')})`) : '#050404';
          entry.body.setAttribute('fill', paperColor);
          // Cover the subpixel white fringe of the source prop, especially
          // visible against the black back. Artwork/finger contours stay sharp.
          entry.body.setAttribute('stroke', paperColor);
          entry.body.setAttribute('stroke-width', card.r ? .5 : 1);
          entry.paper.setAttribute('points', tracked.p.map(p=>p.join(',')).join(' '));
          triangleMatrices(tracked.q, width, height).forEach((m, i) => entry.pieces[i].setAttribute('transform', `matrix(${m.join(' ')})`));
        }
      });
    }
    if (table) placeBadges(table);
  }
  const FLAT_LEAD = .3;
  // Kevin 23 Nov ("fixa motion trackingen så korten sitter perfekt i bordet"): when the card is DOWN, the first frame from
  // which its tracked corners stay within 6 px of where they end. On the film that is the frame the dealer puts it down and
  // lets go (checked on Paow's box 7 take: the card lies still from frame 24, her fingers leave it between 24 and 25). The
  // lay-down and the slide to its place in the hand ended at the take's landing frame instead (dealer.land: 28 for that
  // box, 37 against 25 for her own upcard): the card went on leaning and sliding by itself for up to half a second after
  // she had let go, and shook with the track's last pixels of noise until then. Now everything is done as she puts the
  // card down: from that frame it lies still in its place (the dealer layer hides her filmed prop for the rest of the take).
  const downAt = new Map();
  function downOf(p) {
    const t = fixed ? chosenDealer.faceTracks?.[p.track] : null;
    if (!t?.frames?.length) return p.clear;   // a filmed table's card stays on its prop until the fingers are off it
    if (downAt.has(p.track)) return downAt.get(p.track);
    const end = t.frames.at(-1).q; let i = t.frames.length - 1;
    while (i > 0 && t.frames[i - 1].q.every(([x, y], j) => Math.hypot(x - end[j][0], y - end[j][1]) <= 6)) i--;
    const at = Math.min(p.clear, (t.firstFrame + i) / 24);
    downAt.set(p.track, at); return at;
  }
  // the filmed card lies down onto the felt over the FLAT_LEAD s before it is down: foreshortened, grown to the card's size,
  // leaning and turning toward the dealer about its centre, so it meets the card at rest (feltMatrix) without a jump
  // how far the carried card has lain down: 0 in his hand, 1 as he puts it down (smoothstep over those FLAT_LEAD s)
  function landing(p) {
    if (!p || !(p.clear > 0)) return 1;
    const u = Math.max(0, Math.min(1, (p.time - (downOf(p) - FLAT_LEAD)) / FLAT_LEAD)); return u * u * (3 - 2 * u);
  }
  // the card being dealt is not down yet: its hand's total waits for it (it was said while the card was still at the shoe)
  const inTheAir = c => Boolean(pending && pending.track !== 'flip' && c.shoeDraw === pending.draw && chosenDealer.faceTracks?.[pending.track] && pending.time < downOf(pending));
  // Kevin 24 Nov ("WE NEED TO REGENERATE ... MAKE SURE THE SHOE AND THE CARDS ARE SAME SIZE"): a take filmed with the card at the
  // game's own size (track.exact: script/live_exact.py, its card blue and pink and followed by colour, live_exact_track.py)
  // needs nothing done to it: the film's card IS the game's card, in his hand and where he lays it (the quad the page draws
  // at rest), so the game's card is drawn on the filmed outline as it is.
  const exact = track => Boolean(fixed && chosenDealer.faceTracks?.[track]?.exact);
  // (the film's card is the dealer's own card scale; a view that lays the cards at another scale, the Live view, takes the
  // filmed outline that much smaller or larger about its centre, so it still meets the card at rest)
  const viewScale = () => cardScale() / (chosenDealer.cardScale ?? 1);
  const scaled = (t, r) => { const cx = t.q.reduce((a, [x]) => a + x, 0) / 4, cy = t.q.reduce((a, [, y]) => a + y, 0) / 4, f = qs => qs.map(([x, y]) => [cx + (x - cx) * r, cy + (y - cy) * r]); return { ...t, q: f(t.q), p: f(t.p), body: f(t.body) }; };
  function layDown(t, p, seat) {
    if (exact(p?.track)) { const r = viewScale(); return Math.abs(r - 1) < .005 ? t : scaled(t, r); }
    const d = feltDepth(), k = cardScale(), sh = seatShear(seat);
    if (d === 1 && k === 1 && !sh) return t;
    // Kevin 21 Nov ("card cant change size during dealing, needs to look like that from the beginning"): the card is its own size
    // and lies flat from the first frame it is painted on his; only its turn toward the dealer comes in as it lies down
    const [a, b, c, e] = feltMatrix(sh * landing(p));   // only the lean and turn toward the dealer come in as it lies down
    const cx = t.q.reduce((acc, [x]) => acc + x, 0) / 4, cy = t.q.reduce((acc, [, y]) => acc + y, 0) / 4;
    const lay = qs => qs.map(([x, y]) => { const vx = x - cx, vy = y - cy; return [cx + a * vx + c * vy, cy + b * vx + e * vy]; });
    return { ...t, q: lay(t.q), p: lay(t.p), body: lay(t.body) };
  }
  function sync() {
    drawCarried();
    const keep = new Set(), owner = new Map(); let ordered = []; badges.replaceChildren(); links.clear();
    if (fixed) badges.append(linkLayer);
    linkLayer.replaceChildren();
    for (const hand of hands) {
      const { cx, cy } = hand.anchor;
      // a split hand is a ladder: its newest card lies behind the older ones (Emil 16 Oct, split D)
      (fixed && hand.splitCount > 1 ? [...hand.cards].reverse() : hand.cards).forEach(card => {
        keep.add(card.shoeDraw);
        const signature = card.r ? card.r + card.s : 'hidden';
        let entry = nodes.get(card.shoeDraw);
        if (!entry) {
          const group = svgNode('g', { class: 'playing-card', 'data-draw': card.shoeDraw });
          const clip = svgNode('clipPath', {id:`${prefix}-paper-${card.shoeDraw}`,clipPathUnits:'userSpaceOnUse'});
          const paper = svgNode('polygon');clip.append(paper);defs.append(clip);
          const projected = svgNode('g', {visibility:'hidden'});
          const body = svgNode('polygon', {class:'card-paper','stroke-linejoin':'round'});
          const ink = svgNode('g', {'clip-path':`url(#${prefix}-paper-${card.shoeDraw})`});
          projected.append(body, ink);
          entry = { group, clip, paper, projected, body, ink }; nodes.set(card.shoeDraw, entry);
        }
        if (entry.signature !== signature) {
          entry.face = face(card); entry.signature = signature;
          entry.pieces = null; entry.ink.replaceChildren(); entry.motionKey = null;
          entry.group.replaceChildren(entry.face,entry.projected);
          entry.group.setAttribute('data-card', signature);
        }
        entry.group.setAttribute('data-seat', hand.seat);
        entry.group.setAttribute('data-hand', hand.index ?? 'dealer');
        entry.face.setAttribute('transform', `matrix(${feltMatrix(seatShear(hand.seat)).join(' ')})`);
        ordered.push(entry.group); owner.set(entry.group, hand);
      });
      if (!hand.cards.length) continue;
      const dealer = hand.seat === 'dealer';
      if (fixed) {
        // full-size totals for every hand, split or not; placeBadges puts them where the layout has room
        const shown = hand.cards.filter(c => c.r && !inTheAir(c));   // Kevin 23 Nov: a card counts when it lies on the table
        if (!shown.length) { hand.badge = null; continue; }
        const value = total(shown), label = totalLabel(shown, hand.final), text = `${label}${value > 21 ? ' ×' : ''}`;
        // a split hand's total: the same type and height, its width fitted to the number so the totals fit side by side
        const w = hand.splitCount > 1 ? Math.max(58, Math.ceil(text.length * 34 * .6) + 20) : Math.max(76, Math.ceil(text.length * 34 * .6) + 28);
        const node = svgNode('g', { 'data-hand': hand.index ?? 'dealer', 'data-active': Boolean(hand.active),
          'aria-label': `${dealer ? chosenDealer.name : `Box ${hand.seat}${hand.splitCount > 1 ? ` hand ${hand.number}` : ''}`}: ${label}${hand.active ? ', active hand' : ''}` });
        node.append(svgNode('rect', { x: -w / 2, y: -24, width: w, height: 48, rx: 24, fill: hand.active ? '#dec68e' : '#17231fe0' }),
          svgNode('text', { y: 11, 'text-anchor': 'middle', fill: hand.active ? '#17231f' : '#faf4e4', 'font-size': 34, 'font-family': 'JetBrains Mono', 'font-weight': 500 }, text));
        badges.append(node);
        hand.badge = { node, width: w, x: cx, y: cy };
        if (hand.splitCount > 1 && !links.has(hand.seat)) {
          const link = svgNode('path', { class: 'split-link', fill: 'none', stroke: '#dec68e', 'stroke-opacity': .6, 'stroke-width': 2, d: '' });
          linkLayer.append(link); links.set(hand.seat, link);
        }
        continue;
      }
      const x = dealer ? cx + dealerFanOffset(0, hand.cards.length).x - 73 : cx;
      const split = hand.splitCount > 1;
      const y = dealer ? cy : cy + (split && hand.splitCount > 2 ? 32 : 60);
      const shown = hand.cards.filter(c => c.r), value = total(shown), label = totalLabel(shown, hand.final);
      const text = `${split ? `${hand.number} · ` : ''}${label}${value > 21 ? ' ×' : ''}`;
      // A soft total ("7/17") is wider than a plain one: grow the pill to fit (mono glyph ≈ 0.6 em); the dealer's grows leftwards, away from its fan.
      const width = Math.max(split ? 72 : 76, Math.ceil(text.length * (split ? 20 : 34) * .6) + (split ? 20 : 28)), grow = width - (split ? 72 : 76);
      const badge = svgNode('g', { transform: `translate(${dealer ? x - grow / 2 : x} ${y})`, 'data-hand':hand.index ?? 'dealer', 'data-active':Boolean(hand.active),
        'aria-label': `${dealer ? chosenDealer.name : `Box ${hand.seat}${split ? ` hand ${hand.number}` : ''}`}: ${label}${hand.active ? ', active hand' : ''}` });
      badge.append(svgNode('rect', { x: -width / 2, y: split ? -16 : -24, width, height: split ? 32 : 48, rx: split ? 16 : 24, fill: hand.active ? '#dec68e' : '#17231fe0' }),
        svgNode('text', { y: split ? 6 : 11, 'text-anchor': 'middle', fill: hand.active ? '#17231f' : '#faf4e4', 'font-size': split ? 20 : 34, 'font-family':'JetBrains Mono', 'font-weight': 500 }, text));
      badges.append(badge);
    }
    for (const [draw, entry] of nodes) if (!keep.has(draw)) { entry.group.remove(); entry.clip.remove(); nodes.delete(draw); }
    if (fixed) {
      // a split box in two rows (the rare fallback): its back row lies under the front one
      const { now, seats } = fixedLayout(), row = h => h.seat === 'dealer' ? 0 : now[h.seat]?.[seats[h.seat].indexOf(h)]?.row ?? 0;
      const runs = [];
      for (const g of ordered) { const h = owner.get(g); if (runs.at(-1)?.h !== h) runs.push({ h, gs: [] }); runs.at(-1).gs.push(g); }
      const blocks = [];   // a seat's hands lie next to each other: sort each seat's hands, back row first (stable)
      for (const run of runs) { if (blocks.at(-1)?.[0].h.seat !== run.h.seat) blocks.push([]); blocks.at(-1).push(run); }
      ordered = blocks.flatMap(b => b.map((run, i) => [run, i]).sort(([x, i], [y, j]) => row(y.h) - row(x.h) || i - j)).flatMap(([run]) => run.gs);
    }
    // Insert only a new/out-of-order draw. Re-appending every existing SVG group
    // on each reveal invalidates its image/filter layer during the opening deal.
    ordered.forEach((group, index) => {
      if (cardLayer.children[index] !== group) cardLayer.insertBefore(group, cardLayer.children[index] ?? null);
    });
    move();
  }
  return {
    sourceStarted() { pending = null; move(); },
    beginDeal(seat, draw, track = seat) {
      seat = String(seat);
      pending = { seat, draw, track: String(track), time: 0, ...DEAL_CONTACT[track] };
      if (fixed) { pending.down = false; sync(); } else move();   // the totals are drawn again without the card in the air
    },
    advanceDeal(time) {
      if (!pending) return;
      // the moment the card lies down its hand's total is said (sync draws the totals; every other frame only moves the cards)
      const was = pending.down; pending.time = time; pending.down = !(fixed && inTheAir({ shoeDraw: pending.draw }));
      if (pending.down && was === false) sync(); else move();
    },
    endDeal() { const air = fixed && pending && pending.down === false; pending = null; if (air) sync(); else move(); },   // a take cut short: its card counts now
    render(round, visible, revealed, focusHand) {
      hands = [];
      if (!round) {
        pending = null; sync(); return;
      }
      const dealerCards = round.dealer.filter(c => visible.has(c.shoeDraw) && (c.shoeDraw !== round.holeDraw || revealed));
      if (visible.has(round.holeDraw) && !revealed) dealerCards.push({ shoeDraw: round.holeDraw });
      // SV2-770: once the round is settled and every card of a hand is on the table, its total is final ("19", not "9/19").
      const settled = round.phase === 'settled';
      hands.push({ cards: dealerCards, draws: new Set([...round.dealer.map(c=>c.shoeDraw),round.holeDraw]), seat: 'dealer', anchor: positions.get('dealer'), splitCount:1,
        final: settled && revealed && round.dealer.every(c => visible.has(c.shoeDraw)) });
      for (let seat = 0; seat < 7; seat++) {
        const indices = round.hands.map((h,i) => h.box === seat ? i : -1).filter(i => i >= 0);
        const chosen = indices.includes(focusHand) ? focusHand : indices.includes(round.active) ? round.active : indices.at(-1);
        if (chosen == null) continue;
        const slots = [chosen, ...indices.filter(i=>i!==chosen)];
        for (const [number,index] of indices.entries()) {
          const h = round.hands[index], seatId = String(seat + 1);
          hands.push({ cards: h.cards.filter(c => visible.has(c.shoeDraw)), draws: new Set(h.cards.map(c=>c.shoeDraw)),
            seat: seatId, index, number:number+1, splitCount:indices.length,
            anchor:fixed?positions.get(seatId):splitHandAnchor(positions.get(seatId),slots.indexOf(index)),
            active:index === round.active && round.phase === 'decisions', final: settled && h.cards.every(c => visible.has(c.shoeDraw)) });
        }
      }
      sync();
    },
  };
}
