// Miljö v5: bordets mått, den neutrala kameran och dealerplanets placering, utan beroenden (Node och webbläsaren läser
// samma fil). Världen är i meter: x åt höger sett från spelarna, y uppåt, z mot spelarna (kameran står på +z). Bordets raka
// sida mot dealern ligger på z < 0. Bildpunkter är bandets (1920 × 1080, scenstandardens 16:9-band); ramen 1920 × 1440
// har bandet längst ned, alltså ramrad = bandrad + 360.
export const BAND = Object.freeze({ width: 1920, height: 1080 });
export const FRAME = Object.freeze({ width: 1920, height: 1440, headroom: 360 });
// Dealerplanet (filmbankerna PAOW och Standard 2): 1080 × 1920, relingens överkant på rad 737.
export const PLANE = Object.freeze({ width: 1080, height: 1920, railRow: 737 });
// PAOW:s mätta landningar i dealerplanet (services/studio-worker/pipelines/snabblage/lib/placering.mjs PAOW, lika för
// Standard 2): plats 1–7 = box 0–6 och dealerns kort, kortet 78 × 106 px.
export const LANDINGS = Object.freeze({
  positions: Object.freeze({ 1: [110, 1025], 2: [253, 1075], 3: [396, 1105], 4: [540, 1115], 5: [684, 1105], 6: [827, 1075], 7: [970, 1025], dealer: [540, 895] }),
  card: Object.freeze([78, 106]),
});

// Bordet (förebildens nature-table-v1): 297,0 × 141,8 × 84,5 cm, filten 80,9 cm, läderkantens topp 84,5 cm. Konturen är
// rak mot dealern och en bred båge mot spelarna, i formens koordinater (x, s) där s blir världens z. Varje del är en
// extrudering av konturen i en skala: y är delens överkant utan avfasning, depth dess tjocklek, bevel avfasningen
// (three.js ExtrudeGeometry: avfasningen lägger bevel till överkanten och skjuter sidorna bevel utåt).
export const TABLE = Object.freeze({
  id: 'miljo-v5-bord-1', size: Object.freeze([2.970, 1.418, .845]), railTop: .845, feltTop: .809, handHeight: .815, boxes: 7,
  outline: Object.freeze([
    ['M', -1.27, -.48], ['L', 1.27, -.48],
    ['C', 1.47, -.48, 1.49, -.24, 1.38, .03], ['C', 1.18, .60, .61, .88, 0, .88],
    ['C', -.61, .88, -1.18, .60, -1.38, .03], ['C', -1.49, -.24, -1.47, -.48, -1.27, -.48],
  ]),
  top: Object.freeze({ scale: 1, y: .79, depth: .065, bevel: .018 }),
  rail: Object.freeze({ outer: 1.012, inner: .905, y: .824, depth: .044, bevel: .021 }),
  felt: Object.freeze({ scale: .906, y: .803, depth: .014, bevel: .006 }),
  apron: Object.freeze({ outer: .94, inner: .89, y: .728, depth: .12, bevel: .009 }),
  legs: Object.freeze({ x: Object.freeze([-.85, .85]), z: .12, top: .12, bottom: .17, height: .67, y: .375, depthScale: 1.65 }),
  feet: Object.freeze({ top: .18, bottom: .20, height: .04, y: .02, depthScale: 1.45 }),
  brace: Object.freeze({ size: Object.freeze([1.75, .085, .11]), y: .23, z: .12 }),
  print: Object.freeze({ y: .8105, center: Object.freeze([0, .18]), size: Object.freeze([2.52, 1.26]) }),
});
/** Relingens raka sida (läderringens yttre övre kant) mot dealern, z i meter. */
export const RAIL_Z = TABLE.outline[0][2] * TABLE.rail.outer;
/** Filtens synliga kant: ringens inre kontur, minus avfasningen som buktar in över filten. */
export const FELT_EDGE = Object.freeze({ scale: TABLE.rail.inner, inset: TABLE.rail.bevel });

const cubic = (a, b, c, d, t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
/** Konturen som sluten polyline [[x, s], …] i skala scale, steps punkter per kurva (första punkten upprepas inte). */
export function outlinePoints(scale = 1, steps = 64) {
  const out = []; let at = null;
  for (const [op, ...v] of TABLE.outline) {
    if (op === 'M') { at = [v[0], v[1]]; out.push([at[0] * scale, at[1] * scale]); continue; }
    if (op === 'L') { for (let i = 1; i <= steps; i++) out.push([(at[0] + (v[0] - at[0]) * i / steps) * scale, (at[1] + (v[1] - at[1]) * i / steps) * scale]); at = [v[0], v[1]]; continue; }
    for (let i = 1; i <= steps; i++) { const t = i / steps; out.push([cubic(at[0], v[0], v[2], v[4], t) * scale, cubic(at[1], v[1], v[3], v[5], t) * scale]); }
    at = [v[4], v[5]];
  }
  out.pop();
  return out;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const rad = deg => deg * Math.PI / 180;
const r6 = v => Math.round(v * 1e6) / 1e6;

/** Den neutrala kameran (förebildens cameraView vid 100 % zoom, 16:9). */
export const NEUTRAL_CAMERA = Object.freeze({ radius: 2.9, centerZ: .08, eyeHeight: 1.48, lookAt: Object.freeze([0, .55, .05]), fovDeg: 48, zoom: 100, orbit: 0, yaw: 0, pitch: 0 });
/**
 * Kameran ur receptets kamera (saknade värden = den neutrala): ögat på radien runt (0, eyeHeight, centerZ), riktad mot
 * lookAt som three.js lookAt, sedan vriden yaw kring sin egen y och pitch kring sin egen x (förebildens rotateY(−yaw),
 * rotateX(pitch)). Synfältet är vertikalt över bandets 1080 rader; zoom delar dess tangent.
 */
export function camera(input = {}) {
  const c = { ...NEUTRAL_CAMERA, ...input }, o = rad(c.orbit);
  const eye = [Math.sin(o) * c.radius, c.eyeHeight, Math.cos(o) * c.radius + c.centerZ];
  let z = norm(sub(eye, c.lookAt)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
  const turn = (a, b, angle) => [a.map((v, i) => v * Math.cos(angle) - b[i] * Math.sin(angle)), a.map((v, i) => v * Math.sin(angle) + b[i] * Math.cos(angle))];
  [x, z] = turn(x, z, rad(-c.yaw)); // Object3D.rotateY(−yaw): R·Ry
  [z, y] = turn(z, y, rad(c.pitch)); // Object3D.rotateX(pitch): R·Rx
  const half = Math.atan(Math.tan(rad(c.fovDeg / 2)) * 100 / c.zoom);
  return Object.freeze({ settings: Object.freeze({ ...c }), eye, x, y, z, fovDeg: 2 * half * 180 / Math.PI, focal: BAND.height / 2 / Math.tan(half) });
}
/** Världspunkt → bandets px och djupet längs kamerans axel. */
export function project(cam, p) {
  const d = sub(p, cam.eye), depth = -dot(d, cam.z);
  return { x: BAND.width / 2 + cam.focal * dot(d, cam.x) / depth, y: BAND.height / 2 - cam.focal * dot(d, cam.y) / depth, depth };
}
/** Bandets px → strålens riktning i världen (längd 1 längs kamerans axel). */
export function rayDirection(cam, px, py) {
  const a = (px - BAND.width / 2) / cam.focal, b = (BAND.height / 2 - py) / cam.focal;
  return [0, 1, 2].map(i => cam.x[i] * a + cam.y[i] * b - cam.z[i]);
}
/** Bandets px → världspunkten på det vågräta planet y = height. */
export function onHeight(cam, px, py, height) {
  const d = rayDirection(cam, px, py), t = (height - cam.eye[1]) / d[1];
  return [cam.eye[0] + d[0] * t, height, cam.eye[2] + d[2] * t];
}
/** Bandets px → världspunkten på djupet depth längs kamerans axel (ett kameravänt plan). */
export function atDepth(cam, px, py, depth) {
  const d = rayDirection(cam, px, py);
  return [0, 1, 2].map(i => cam.eye[i] + d[i] * depth);
}

/**
 * Relingens överkant sedd från kameran: läderringens yttre övre kant (konturen i ringens skala på höjden railTop)
 * projicerad, och för varje bildkolumn den översta punkten (kanten som skymmer dealern). [[x, y], …] i bandets px, en
 * punkt per hel kolumn från ringens vänstra till högra ände.
 */
export function railEnvelope(cam, steps = 400) {
  const pts = outlinePoints(TABLE.rail.outer, steps).map(([x, s]) => project(cam, [x, TABLE.railTop, s]));
  const left = Math.ceil(Math.min(...pts.map(p => p.x))), right = Math.floor(Math.max(...pts.map(p => p.x)));
  const top = new Float64Array(right - left + 1).fill(Infinity);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], lo = Math.max(left, Math.ceil(Math.min(a.x, b.x))), hi = Math.min(right, Math.floor(Math.max(a.x, b.x)));
    for (let col = lo; col <= hi; col++) {
      const t = b.x === a.x ? 0 : (col - a.x) / (b.x - a.x), y = a.y + (b.y - a.y) * t;
      if (y < top[col - left]) top[col - left] = y;
    }
  }
  return Array.from(top, (y, i) => [left + i, y]);
}
/** Konturens rad vid kolumnen x (linjär mellan punkterna, ändarna håller), som compositorns contourRow. */
export function rowAt(points, x) {
  let y = points[0][1];
  for (let i = 1; i < points.length; i++) { const [ax, ay] = points[i - 1], [bx, by] = points[i]; if (x >= ax) y = x >= bx ? by : ay + (by - ay) * (x - ax) / Math.max(bx - ax, 1e-9); }
  return y;
}
/** Douglas–Peucker till högst max punkter: toleransen höjs tills polylinjen ryms. Ändpunkterna behålls. */
export function simplify(points, max = 16) {
  const keep = tol => {
    const flags = new Uint8Array(points.length); flags[0] = flags[points.length - 1] = 1;
    const stack = [[0, points.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); let worst = -1, at = -1;
      for (let i = a + 1; i < b; i++) { const e = Math.abs(points[i][1] - rowAt([points[a], points[b]], points[i][0])); if (e > worst) { worst = e; at = i; } }
      if (worst > tol) { flags[at] = 1; stack.push([a, at], [at, b]); }
    }
    return points.filter((_, i) => flags[i]);
  };
  let tol = .05, out = keep(tol);
  while (out.length > max) { tol *= 1.25; out = keep(tol); }
  return out;
}
/** Största lodräta avvikelse i px mellan en kontur och kuvertet. */
export function contourError(envelope, contour) {
  return Math.max(...envelope.map(([x, y]) => Math.abs(rowAt(contour, x) - y)));
}

/**
 * Dealerplanets placering i bandet: rad railRow (737) i planets mittkolumn på relingens överkant mitt bakom bordet, och
 * fingertoppsraden på punkten där händerna vilar (handHeight 0,815 m på djupet handDepth, förebildens WIDE_PLACEMENT
 * depth −0,2). Skalan k (bandets px per planets px) följer av de två. Planet står kameravänt på djupet bodyDepth
 * (förebildens depth − reach = −0,66), där dess höjd i meter är 1920·k·djup/fokal.
 */
export function dealerPlacement(cam, { fingertipRow, railRow = PLANE.railRow, handHeight = TABLE.handHeight, handDepth = -.2, bodyDepth = -.66 } = {}) {
  if (!(fingertipRow > railRow)) throw new Error('dealerPlacement: fingertoppsraden måste ligga under relingens rad.');
  const rail = project(cam, [0, TABLE.railTop, RAIL_Z]), hand = project(cam, [0, handHeight, handDepth]);
  const k = (hand.y - rail.y) / (fingertipRow - railRow);
  if (!(k > 0)) throw new Error('dealerPlacement: händerna hamnar inte under relingen i bild.');
  const rect = [rail.x - PLANE.width / 2 * k, rail.y - railRow * k, PLANE.width * k, PLANE.height * k];
  const body = project(cam, [0, TABLE.railTop, bodyDepth]).depth;
  const corners = [[rect[0], rect[1]], [rect[0] + rect[2], rect[1]], [rect[0] + rect[2], rect[1] + rect[3]], [rect[0], rect[1] + rect[3]]].map(([px, py]) => atDepth(cam, px, py, body).map(r6));
  return { k, rect, rail, hand, fingertipRow, railRow, handHeight, handDepth, bodyDepth, world: { depth: body, heightM: PLANE.height * k * body / cam.focal, widthM: PLANE.width * k * body / cam.focal, corners } };
}
/** Scoutgamings dealerplan i datorlayouten (compositor/geometry.js stageGeometry): s = 0,5625·scale. */
export function desktopDealer(rect) {
  const s = rect[2] / PLANE.width, scale = s / .5625;
  return { scale: r6(scale), x: r6((rect[0] - (BAND.width - PLANE.width * s) / 2) / BAND.width), y: r6((rect[1] - (BAND.height - PLANE.height * s) / 2) / BAND.height) };
}
/** Bordsbildens rektangel i bandet → datorlayoutens bordsplan (geometry.js tableRect: centrerad + x, y från bandets topp). */
export function desktopTable(rect) {
  return { width: r6(rect[2] / BAND.width), x: r6((rect[0] - (BAND.width - rect[2]) / 2) / BAND.width), y: r6(rect[1] / BAND.height) };
}
/**
 * Mobilen härledd som snabblägets placering.mjs gör med stolen: bandets px → dealerplanets px (genom datorns dealerplan)
 * → telefonens band, där dealerplanet fyller bandet (scale 1, x 0, y 0). Dealern och bordet behåller sitt inbördes läge.
 */
export function mobileFromDesktop(dealerRect, tableRectPx) {
  const k = dealerRect[2] / PLANE.width, u = x => (x - dealerRect[0]) / k, v = y => (y - dealerRect[1]) / k;
  const width = tableRectPx[2] / k, center = u(tableRectPx[0] + tableRectPx[2] / 2);
  return { dealer: { scale: 1, x: 0, y: 0 }, table: { width: r6(width / PLANE.width), x: r6((center - PLANE.width / 2) / PLANE.width), y: r6(v(tableRectPx[1]) / PLANE.height) } };
}

/** Punkten i polygonen (jämn–udda). */
export function inside(poly, x, s) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, si] = poly[i], [xj, sj] = poly[j];
    if ((si > s) !== (sj > s) && x < (xj - xi) * (s - si) / (sj - si) + xi) hit = !hit;
  }
  return hit;
}
/** Kortaste avstånd från punkten till polygonens kant. */
export function edgeDistance(poly, x, s) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, as] = poly[j], [bx, bs] = poly[i], dx = bx - ax, ds = bs - as, t = Math.max(0, Math.min(1, ((x - ax) * dx + (s - as) * ds) / (dx * dx + ds * ds || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, s - as - t * ds));
  }
  return best;
}
const FELT_POLY = outlinePoints(FELT_EDGE.scale, 96);
/** Hur långt in på den synliga filten punkten (x, z) ligger, i meter; negativt utanför. */
export function feltMargin(x, z) {
  const d = edgeDistance(FELT_POLY, x, z);
  return inside(FELT_POLY, x, z) ? d - FELT_EDGE.inset : -d - FELT_EDGE.inset;
}

/**
 * Bankens landningar genom kameran ned på filten (y = feltTop): kortets mitt och fyra hörn per plats, och hur långt in på
 * filten kortet ligger (minsta marginal av hörnen, meter). Dealerns kort heter 'dealer'.
 */
export function landingsOnFelt(cam, dealerRect, { positions = LANDINGS.positions, card = LANDINGS.card } = {}) {
  const k = dealerRect[2] / PLANE.width, out = {};
  const at = (px, py) => onHeight(cam, dealerRect[0] + px * k, dealerRect[1] + py * k, TABLE.feltTop);
  for (const [id, [cx, cy]] of Object.entries(positions)) {
    const center = at(cx, cy);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => at(cx + a * card[0] / 2, cy + b * card[1] / 2));
    const margin = Math.min(...corners.map(p => feltMargin(p[0], p[2])));
    out[id] = { screen: [r6(dealerRect[0] + cx * k), r6(dealerRect[1] + cy * k)], world: center.map(r6), corners: corners.map(p => p.map(r6)),
      cardM: [r6(Math.hypot(corners[1][0] - corners[0][0], corners[1][2] - corners[0][2])), r6(Math.hypot(corners[3][0] - corners[0][0], corners[3][2] - corners[0][2]))],
      feltMarginM: r6(margin), onFelt: margin > 0 };
  }
  return out;
}

/**
 * Raden där den närmre relingen skymmer filten, per bildkolumn: ringens inre övre kant (konturen i inre skala på höjden
 * railTop) på spelarsidan, projicerad; den översta punkten per kolumn. Filten syns ovanför den raden.
 */
export function nearRailRow(cam, steps = 400) {
  const pts = outlinePoints(TABLE.rail.inner, steps).filter(([, s]) => s > 0).map(([x, s]) => project(cam, [x, TABLE.railTop, s]));
  return x => {
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; if ((x - a.x) * (x - b.x) <= 0 && a.x !== b.x) best = Math.min(best, a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x)); }
    return best;
  };
}
/**
 * Syns varje landning (kortet med trycket runt, ring × kortets mått) på filten från kameran? Kortets hörn ska ligga på den
 * synliga filten i världen och ringens nederkant minst margin px ovanför den närmre relingens skymningsrad.
 */
export function landingsVisible(cam, dealerRect, { positions = LANDINGS.positions, card = LANDINGS.card, ring = [1.45, 1.15], margin = 3 } = {}) {
  const k = dealerRect[2] / PLANE.width, near = nearRailRow(cam), felt = landingsOnFelt(cam, dealerRect, { positions, card });
  return Object.fromEntries(Object.entries(positions).map(([id, [cx, cy]]) => {
    const x = dealerRect[0] + cx * k, bottom = dealerRect[1] + (cy + card[1] / 2 * ring[1]) * k, rx = card[0] / 2 * ring[0] * k;
    const clearance = Math.min(...[x - rx, x, x + rx].map(col => near(col) - margin - bottom));
    return [id, { clearancePx: clearance, feltMarginM: felt[id].feltMarginM, visible: clearance >= 0 && felt[id].onFelt }];
  }));
}
/**
 * Placeringen med receptets handdjup, eller, när någon landning då hamnar under den närmre relingen i bild, det handdjup
 * närmast receptets (mot relingen, mindre dealer) där alla syns. fitted säger om djupet ändrades.
 */
export function fitDealerPlacement(cam, opts = {}, visibility = {}) {
  const wanted = opts.handDepth ?? -.2, ok = depth => Object.values(landingsVisible(cam, dealerPlacement(cam, { ...opts, handDepth: depth }).rect, visibility)).every(v => v.visible);
  if (ok(wanted)) return { ...dealerPlacement(cam, { ...opts, handDepth: wanted }), fitted: false, wantedHandDepth: wanted };
  // Mot relingen krymper skalan och landningarna stiger i bild: gå i centimetersteg tills alla syns, halvera sedan
  // intervallet. För långt in hamnar dealerns kort bakom den bortre relingen, så sökningen stannar vid första synliga.
  const limit = RAIL_Z * TABLE.rail.inner / TABLE.rail.outer + TABLE.rail.bevel;
  let hi = wanted, lo = null;
  for (let depth = wanted - .01; depth > limit; depth -= .01) { if (ok(depth)) { lo = depth; break; } hi = depth; }
  if (lo === null) throw new Error('fitDealerPlacement: landningarna syns inte på filten för något handdjup.');
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
  return { ...dealerPlacement(cam, { ...opts, handDepth: Math.floor(lo * 1e4) / 1e4 }), fitted: true, wantedHandDepth: wanted };
}
