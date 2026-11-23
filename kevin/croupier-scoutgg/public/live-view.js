// The Live view's table (Kevin 23 Nov: "more like a live casino ... angle and table is not live casino"), a first trial with
// the clips the game has. Loaded only with ?view=live (live-view-flag.js); the phone and desktop views never run this file.
//
// What it draws: ONE felt, in one canvas under the boxes, the cards and the dealer, in place of the room's dark table top:
//  - the felt's colour (?felt=green|blue|red or six hex digits), lit from above the middle, with the cloth's grain, the
//    shade the room's own picture has on its felt (under the rail, round the shoe and the tray) kept;
//  - the table's printing, lying ON the felt as the cards do: the three rule lines on an arc, the arc line, and the seven
//    betting spots with their two side-bet wings (PP, 21+3). Everything printed goes through one table plane (below), the
//    same camera the cards already lie in (card-table-layout.js feltDepth .535, about 32 degrees above the table);
//  - on the phone's deep table, Scout's own wordmark low on the felt.
// Our own colours and type (the page's fonts, Scout's ink and gold): the layout follows what every live blackjack table
// has, no provider's lettering, logo or artwork is copied.
//
// Where it lies: in the frame (phone, or a desktop room that is not widened) it is a layer of the stage, placed and scaled
// like the others; on the desktop's widened room it lies over that room (desk.css .app::before/::after), drawn the way
// desk.css shows it (below the felt cut the room is stretched 1.9 times downward).
const html = globalThis.document?.documentElement ?? null, stage = html && document.querySelector('#stage'), app = html && document.querySelector('.app');
const LIVE = globalThis.LIVE_VIEW ?? {};

// ---- colours ----
export const FELTS = { green: '#1c7a55', blue: '#1f4f96', red: '#8c2b45' };
const rgb = c => c.match(/[0-9a-f]{2}/gi).map(v => parseInt(v, 16) / 255);
const feltOf = name => rgb(FELTS[name] ?? (/^[0-9a-f]{6}$/.test(name ?? '') ? name : FELTS.green));
const INK = '244,238,220', GOLD = '236,203,128';

// ---- the table plane ----
// A point of the table top is (U, W): U across the table, W toward the player, in frame pixels as they measure on the row
// Y_REF (where a card is DEPTH times as high as it is long, like the game's cards). Rows nearer the dealer are a little
// smaller, rows nearer the player a little larger: lines running away from the player meet on the row HORIZON, far above
// the frame, so the convergence is mild (the cards themselves are all drawn one size).
const HORIZON = -900, Y_REF = 1090, DEPTH = .535;
const PH = Y_REF - HORIZON, PF = PH / DEPTH;
let X0 = 538.6;
export const toFrame = (U, W) => { const k = PF / (PF - W); return [X0 + U * k, HORIZON + PH * k]; };
export const toPlane = (x, y) => { const k = (y - HORIZON) / PH; return [(x - X0) / k, PF - PF / k]; };
// how a small step on the table shows in the frame at (U, W): [dx/dU, dy/dU, dx/dW, dy/dW]
const jac = (U, W) => { const k = PF / (PF - W); return [k, 0, U * k / (PF - W), k * k * PH / PF]; };

// the seven betting spots as table-boxes.js places them (the card's landing point + 108 px), read from the page; these are
// Paow's until the boxes are there
const RINGS_DEFAULT = [[108.6, 1132.6], [252.5, 1182.5], [394.6, 1212.5], [538.6, 1222.5], [682.6, 1212.5], [826.6, 1182.5], [968.5, 1132.5]];
function ringsOnPage() {
  const out = [];
  for (const g of document.querySelectorAll('#tableBoxes g.table-box')) {
    const m = /translate\(\s*([-\d.]+)[\s,]+([-\d.]+)\s*\)/.exec(g.getAttribute('transform') ?? '');
    if (m) out.push([Number(m[1]), Number(m[2])]);
  }
  return out.length === 7 ? out.sort((a, b) => a[0] - b[0]) : RINGS_DEFAULT;
}

// ---- the printing ----
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function trace(g, pts, close = false) { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (close) g.closePath(); }
// points of a circle's arc on the table: centre (Uc, Wc), radius R, angle a from the direction toward the player, clockwise
const arc = (Uc, Wc, R, a0, a1, n = 40) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return toFrame(Uc + R * Math.sin(a), Wc + R * Math.cos(a)); });
// One glyph (or a short word) lying on the table at (U, W): its baseline along (tU, tW), its foot toward (nU, nW).
function lay(g, text, U, W, tU, tW, nU, nW, tall = 1) {
  const [a, b, c, d] = jac(U, W), [x, y] = toFrame(U, W);
  g.save();
  g.transform(a * tU + c * tW, b * tU + d * tW, (a * nU + c * nW) * tall, (b * nU + d * nW) * tall, x, y);
  g.fillText(text, 0, 0);
  g.restore();
}
// A line of lettering along an arc whose middle lies at depth W on the table's centre line. The arc's centre is R further
// from the player, so the line bends like the rows of a table seen from a seat: its ends nearer the dealer.
function arcText(g, text, { W, R, size, face, track = 0, tall = 1, colour }) {
  g.font = `${face.weight} ${size}px ${face.family}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = colour;
  const widths = [...text].map(ch => g.measureText(ch).width), total = widths.reduce((n, w) => n + w + track, -track);
  const Wc = W - R; let a = -total / 2 / R;
  [...text].forEach((ch, i) => {
    const mid = a + widths[i] / 2 / R, s = Math.sin(mid), c = Math.cos(mid);
    if (ch !== ' ') lay(g, ch, R * s, Wc + R * c, c, -s, s, c, tall);
    a += (widths[i] + track) / R;
  });
  return total;
}
// the page's own faces (index.html loads them): the condensed bold for the table's lettering, Scout's wordmark face
const HEAD = { weight: 700, family: '"Roboto Condensed", "Arial Narrow", Arial, sans-serif' }, MARK = { weight: 600, family: '"Space Grotesk", Figtree, sans-serif' };

/** The table's printing, in frame coordinates (g maps frame px to its canvas). deep: the phone's table, with the wordmark. */
export function drawPrint(g, rings, { deep = false, cards = 1.3 } = {}) {
  X0 = rings[3][0];
  const ink = a => `rgba(${INK},${a})`, gold = a => `rgba(${GOLD},${a})`;
  const head = HEAD, mark = MARK;
  g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
  // the rule lines, between her cards and the players' (a card's landing point is 108 px above its spot)
  const cardY = rings[3][1] - 108, half = 106 * DEPTH * cards / 2, dealerFoot = cardY - 220 + half;
  const R = 1500, depth = y => toPlane(X0, y)[1];
  const w1 = depth(dealerFoot + 27), w2 = depth(dealerFoot + 46), w3 = depth(dealerFoot + 75), w4 = depth(dealerFoot + 87);
  arcText(g, 'BLACKJACK PAYS 3 TO 2', { W: w1, R, size: 50, face: head, track: 5, tall: 1.18, colour: ink(.9) });
  arcText(g, 'DEALER STANDS ON ALL 17s', { W: w2, R: R + (w2 - w1), size: 30, face: head, track: 4.5, tall: 1.15, colour: ink(.72) });
  arcText(g, 'INSURANCE PAYS 2 TO 1', { W: w3, R: R + (w3 - w1), size: 50, face: head, track: 5, tall: 1.18, colour: gold(.95) });
  // the arc line under them, out to the outer boxes
  const Rl = R + (w4 - w1), reach = Math.asin(Math.min(.95, 440 / Rl));
  trace(g, arc(0, w4 - Rl, Rl, -reach, reach, 64)); g.strokeStyle = gold(.7); g.lineWidth = 2.2; g.stroke();
  // the seven spots: a ring for the stake and two wings for the side bets, toward the dealer
  for (const [x, y] of rings) {
    const [U, W] = toPlane(x, y), k = PF / (PF - W);
    const circle = r => arc(U, W, r, 0, Math.PI * 2, 56);
    trace(g, circle(54), true); g.fillStyle = 'rgba(0,0,0,.10)'; g.fill(); g.strokeStyle = ink(.85); g.lineWidth = 2.6 * k; g.stroke();
    trace(g, circle(46), true); g.strokeStyle = ink(.3); g.lineWidth = 1.1 * k; g.stroke();
    for (const side of [-1, 1]) {
      // from "toward the dealer" (angle pi) by 9 to 48 degrees to this side, between 60 and 88 from the spot's middle
      const b0 = Math.PI - side * 9 * Math.PI / 180, b1 = Math.PI - side * 48 * Math.PI / 180;
      trace(g, [...arc(U, W, 88, b0, b1, 14), ...arc(U, W, 60, b1, b0, 14)], true);
      g.fillStyle = 'rgba(0,0,0,.12)'; g.fill(); g.strokeStyle = ink(.7); g.lineWidth = 1.8 * k; g.stroke();
      const mid = (b0 + b1) / 2, label = side < 0 ? 'PP' : '21+3';
      g.font = `${head.weight} ${side < 0 ? 25 : 20}px ${head.family}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink(.82);
      lay(g, label, U + 74 * Math.sin(mid), W + 74 * Math.cos(mid) + 1, 1, 0, 0, 1, 1.3);
    }
  }
  if (deep) {
    // the phone's table is deep: Scout's wordmark lies low on the felt, where the room's table has only cloth
    const wm = depth(rings[3][1] + 262);
    arcText(g, 'scout/gaming', { W: wm, R: R + (wm - w1), size: 78, face: mark, track: -1, tall: 1.05, colour: ink(.2) });
  }
  g.restore();
}

// ---- the felt itself ----
// the desktop's widened room (desk.css): frame px = room px - (740, -90); below the felt cut the room is drawn a second
// time, stretched downward. room row r shows at frame row:
const CUT = 964.8, STRETCH = 1.9, ROOM_DX = 740, ROOM_DY = 90;
const shown = r => (r <= CUT ? r : CUT + (r - CUT) * STRETCH) + ROOM_DY;
// the wide table's far rail (its bright line, fitted on the wide rooms: they share the table) and its front, as room rows
const farRail = u => { const u2 = u * u; return 626 - 21.45 * u2 + 268.6 * u2 * u2 - 123.1 * u2 * u2 * u2; };
const front = u => { const u2 = u * u; return 1138.5 - 16 * u2 - 90.8 * u2 * u2; };   // desk-felt.js
const FELT_LUM = .165;   // the rooms' own felt

/**
 * The felt without its printing: a canvas in frame geometry, `scale` px per frame px, covering `rect` [x, y, w, h].
 * mode 'plate': the frame's own table (the phone's room still). mode 'wide': the desktop's widened room.
 * room: the picture the table is in (an image, or null when it cannot be read: a plain felt is drawn).
 */
export function feltBase(room, mode, tint, scale) {
  const wide = mode === 'wide', rect = wide ? [-ROOM_DX, ROOM_DY, 2560, 1440] : [0, 0, 1080, 1920];
  const cw = Math.round(rect[2] * scale), ch = Math.round(rect[3] * scale);
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const g = cv.getContext('2d', { willReadFrequently: true });
  let src = null;
  if (room) {
    try {
      if (wide) {
        g.drawImage(room, 0, 0, room.naturalWidth, room.naturalHeight * CUT / 1440, 0, 0, cw, CUT * scale);
        const rows = Math.min(1440, CUT + (1440 + ROOM_DY - shown(CUT)) / STRETCH) - CUT;   // room rows that fit below the cut
        g.drawImage(room, 0, room.naturalHeight * CUT / 1440, room.naturalWidth, room.naturalHeight * rows / 1440, 0, CUT * scale, cw, rows * STRETCH * scale);
      } else g.drawImage(room, 0, 0, cw, ch);
      src = g.getImageData(0, 0, cw, ch).data;
    } catch { src = null; }
  }
  const out = g.createImageData(cw, ch), d = out.data;
  // each column's far and near edge of the cloth, as frame rows
  const top = new Float32Array(cw), bottom = new Float32Array(cw);
  for (let px = 0; px < cw; px++) {
    const x = rect[0] + px / scale;
    if (wide) { const u = (x + ROOM_DX - 1280) / 1280; top[px] = Math.max(733, farRail(u) + ROOM_DY + 7); bottom[px] = shown(front(u)) - 6; }
    else { top[px] = 733; bottom[px] = 1694 - 420 * Math.abs((x - 540) / 540) ** 2.25; }
  }
  for (let py = 0; py < ch; py++) {
    const y = rect[1] + py / scale;
    if (y < 725 || y > 1700) continue;
    for (let px = 0, i = py * cw * 4; px < cw; px++, i += 4) {
      const mask = ss(top[px], top[px] + 11, y) * (1 - ss(bottom[px] - (wide ? 15 : 7), bottom[px], y));
      if (mask <= 0) continue;
      const x = rect[0] + px / scale;
      // what the room has here: its dark, warm cloth (table-style.js and desk-felt.js key it the same way), or something
      // lying on it. On the frame's own table everything is cloth to us (the still's shoe and its printing: the dealer's
      // plate draws the shoe, and the printing is ours now); on the wide table the shoe, the tray and the rail are kept,
      // and only the room's printing is covered.
      let key = 1, lum = FELT_LUM;
      if (src) {
        const r = src[i] / 255, gg = src[i + 1] / 255, b = src[i + 2] / 255, hi = Math.max(r, gg, b), lo = Math.min(r, gg, b);
        key = ss(.055, .10, hi) * (1 - ss(.25, .34, hi)) * (1 - ss(.042, .09, hi - lo)) * ss(-.008, .012, r - gg);
        lum = .3 * r + .59 * gg + .11 * b;
      }
      const printed = ss(150, 172, x) * (1 - ss(945, 967, x)) * ss(828, 842, y) * (1 - ss(992, 1006, y));
      const cover = wide ? Math.max(key, printed) : 1;
      // the room's own shade on its cloth, the light from above the middle of the table, the rail's shadow, the grain
      // (where the room's printing was, a plain cloth: the letters' soft edges would show through as a relief)
      const own = key * Math.min(1.45, Math.max(.5, lum / FELT_LUM)) + (1 - key), shade = own + (1 - own) * printed;
      const dx = (x - 540) / 980, dy = Math.max(0, (y - 1180) / 620);
      const light = (1.08 - .2 * dx * dx - .12 * dy * dy) * (1 - .3 * (1 - ss(top[px], top[px] + 52, y)));
      const grain = 1 + ((((px * 73856093) ^ (py * 19349663)) >>> 0) % 255 / 255 - .5) * .055;
      const k = shade * light * grain, a = mask * cover;
      d[i] = Math.min(255, tint[0] * k * 255); d[i + 1] = Math.min(255, tint[1] * k * 255); d[i + 2] = Math.min(255, tint[2] * k * 255); d[i + 3] = a * 255;
    }
  }
  // The wide room is a JPEG: round its acrylic shoe and tray the key flips block by block. The cloth's edge there is
  // softened (two frames either way), so the blocks do not show against a bright felt.
  if (wide && src) {
    const n = cw * ch, a = new Float32Array(n), t = new Float32Array(n), r = 2;
    for (let p = 0; p < n; p++) a[p] = d[p * 4 + 3];
    for (let y = 0; y < ch; y++) for (let x = 0, o = y * cw; x < cw; x++) { let sum = 0, c = 0; for (let k = Math.max(0, x - r); k <= Math.min(cw - 1, x + r); k++) { sum += a[o + k]; c++; } t[o + x] = sum / c; }
    for (let x = 0; x < cw; x++) for (let y = 0; y < ch; y++) { let sum = 0, c = 0; for (let k = Math.max(0, y - r); k <= Math.min(ch - 1, y + r); k++) { sum += t[k * cw + x]; c++; } d[(y * cw + x) * 4 + 3] = sum / c; }
  }
  g.putImageData(out, 0, 0);
  return { canvas: cv, rect };
}

// ---- the layer on the page ----
// Only for a dealer filmed on green (dealers.js keyed: Paow, Astrid 2.0, the local ones): her table is the room's, under her
// layer. A dealer filmed at her own table (Astrid) has her hands and her cards in that table's picture: the view steps aside.
// Started when the page is parsed and its own modules have run: dealers.js must be read by the page first (it takes the
// local dealers from a script at the foot of the page), and the boxes' layer must be there.
async function start() {
  if (!stage || !html.classList.contains('live')) return;
  let keyed = true, own = false;
  try { const d = (await import('./dealers.js')).dealer; keyed = Boolean(d?.keyed); own = Boolean(d?.plate); } catch {}
  if (!keyed) { html.classList.remove('live'); return; }
  if (own) return;   // a dealer with a table picture of his own (dealers.js plate): its felt and print are his, nothing to paint over them
  const canvas = document.createElement('canvas'); canvas.className = 'live-felt'; canvas.setAttribute('aria-hidden', 'true');
  const tint = feltOf(LIVE.felt);
  let job = 0, queued = 0, drawn = '';
  const modeNow = () => (html.classList.contains('desk') && html.classList.contains('room-wide') && html.dataset.roomWide ? 'wide' : 'plate');
  const picture = async mode => {
    const img = mode === 'wide' ? Object.assign(new Image(), { decoding: 'async', src: html.dataset.roomWide }) : stage.querySelector('.still');
    if (!img) return null;
    try { if (!img.complete || !img.naturalWidth) await img.decode(); } catch { return null; }
    return img.naturalWidth ? img : null;
  };
  function place(mode) {
    canvas.classList.toggle('wide', mode === 'wide');
    if (mode === 'wide') { if (canvas.parentElement !== app) app.prepend(canvas); canvas.removeAttribute('style'); return html.clientHeight ? parseFloat(getComputedStyle(canvas).width) / 2560 : 1; }
    const before = stage.querySelector('#tableBoxes');
    if (canvas.parentElement !== stage || canvas.nextElementSibling !== before) stage.insertBefore(canvas, before);
    // the frame in the stage, as the other layers lie (object-fit: contain, top; the svg layers' xMidYMin meet)
    const w = stage.clientWidth, hgt = stage.clientHeight, s = Math.min(w / 1080, hgt / 1920);
    Object.assign(canvas.style, { left: `${(w - 1080 * s) / 2}px`, top: '0px', width: `${1080 * s}px`, height: `${1920 * s}px` });
    const zoom = innerWidth <= 820 && html.classList.contains('rd') ? Number(getComputedStyle(html).getPropertyValue('--rd-s')) || 1 : 1;
    return s * zoom;
  }
  async function render() {
    const mode = modeNow(), shownScale = place(mode), rings = ringsOnPage();
    // drawn again only when what it is drawn from changed: the view's size and sharpness, the room, the spots
    // an operator's own table (Table Studio) prints its own brand on the felt (#feltBrand, studio-table.js): no Scout wordmark there
    const ownBrand = stage.querySelector('#feltBrand')?.hidden === false;
    const want = [mode, stage.clientWidth, stage.clientHeight, Math.round(shownScale * (devicePixelRatio || 1) * 20), mode === 'wide' ? html.dataset.roomWide : stage.querySelector('.still')?.currentSrc, rings.join(';'), ownBrand].join('|');
    if (want === drawn) return;
    const mine = ++job;
    const room = await picture(mode);
    if (mine !== job) return;
    for (const f of [`700 50px "Roboto Condensed"`, `600 78px "Space Grotesk"`]) { try { await Promise.race([document.fonts.load(f), new Promise(r => setTimeout(r, 2500))]); } catch {} }
    if (mine !== job) return;
    const t0 = performance.now();
    const base = feltBase(room, mode, tint, mode === 'wide' ? .75 : 1);
    // the printing is drawn as sharp as the screen shows it (at most 2.5 px a frame px, 9 megapixels)
    let S = Math.min(2.5, Math.max(1, shownScale * (devicePixelRatio || 1)));
    S = Math.min(S, Math.sqrt(9e6 / (base.rect[2] * base.rect[3])));
    canvas.width = Math.round(base.rect[2] * S); canvas.height = Math.round(base.rect[3] * S);
    const g = canvas.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(base.canvas, 0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = 'source-atop';   // the printing only where there is cloth: never over the shoe, the tray or the rail
    g.setTransform(S, 0, 0, S, -base.rect[0] * S, -base.rect[1] * S);
    drawPrint(g, rings, { deep: mode === 'plate' && !ownBrand, cards: LIVE.cardScale ?? 1.3 });
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over';
    canvas.dataset.mode = mode; canvas.dataset.ready = '1'; canvas.dataset.ms = String(Math.round(performance.now() - t0)); drawn = want;
  }
  const again = () => { cancelAnimationFrame(queued); queued = requestAnimationFrame(() => render().catch(() => {})); };
  new ResizeObserver(again).observe(stage);
  addEventListener('resize', again); addEventListener('deskchange', again);
  new MutationObserver(again).observe(html, { attributes: true, attributeFilter: ['class', 'data-room-wide'] });
  stage.querySelector('.still')?.addEventListener('load', again);
  const brand = stage.querySelector('#feltBrand');
  if (brand) new MutationObserver(again).observe(brand, { attributes: true, attributeFilter: ['hidden'] });
  const boxes = stage.querySelector('#tableBoxes');
  if (boxes) new MutationObserver(again).observe(boxes, { childList: true });
  again();
}
if (html) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => start().catch(() => {}), { once: true }); else start().catch(() => {}); }
