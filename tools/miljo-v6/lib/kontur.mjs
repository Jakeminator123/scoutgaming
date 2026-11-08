// Bordets kontur ur alfan, som J3_RAIL mättes (table-standard.mjs): relingens överkant per kolumn = första raden med
// alfa >= 128, förenklad till en sammanhängande polyline (x strikt växande, högst 16 punkter som composition-settings.mjs
// TABLE_CONTOUR_POINTS) över bordets bredd. Rena funktioner på {data, width, height} (RGBA) eller en alfabuffert.
export const KONTUR_MAX = 16;
export const ALFA_GRANS = 128;

/** Översta raden med alfa >= gräns per kolumn, -1 där kolumnen saknar bord. alpha(x, y) → 0–255. */
export function overkant({ width, height, alpha }, grans = ALFA_GRANS) {
  const top = new Int32Array(width).fill(-1);
  for (let x = 0; x < width; x++) for (let y = 0; y < height; y++) if (alpha(x, y) >= grans) { top[x] = y; break; }
  return top;
}
export const alfaAv = img => (x, y) => img.data[(y * img.width + x) * 4 + 3];

// Ramer–Douglas–Peucker på (x, y) med vertikalt avstånd (konturen är en funktion av x).
function rdp(points, eps) {
  if (points.length < 3) return points.slice();
  const [ax, ay] = points[0], [bx, by] = points.at(-1);
  let worst = -1, at = -1;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i], line = ay + (by - ay) * (x - ax) / (bx - ax), d = Math.abs(y - line);
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= eps) return [points[0], points.at(-1)];
  return [...rdp(points.slice(0, at + 1), eps).slice(0, -1), ...rdp(points.slice(at), eps)];
}
/** Vertikal avvikelse (px) mellan polylinjen och överkanten, största och medel, över bordets kolumner. */
export function avvikelse(top, poly) {
  let max = 0, sum = 0, n = 0, i = 0;
  for (let x = 0; x < top.length; x++) {
    if (top[x] < 0 || x < poly[0][0] || x > poly.at(-1)[0]) continue;
    while (i < poly.length - 2 && x > poly[i + 1][0]) i++;
    const [ax, ay] = poly[i], [bx, by] = poly[i + 1], y = ay + (by - ay) * (x - ax) / Math.max(bx - ax, 1e-9);
    const d = Math.abs(top[x] - y); max = Math.max(max, d); sum += d; n++;
  }
  return { max, medel: n ? sum / n : 0, kolumner: n };
}
/**
 * Konturen i bildpx: [[x, y], …] med högst max punkter. Toleransen växer från 0,5 px tills punkterna räcker. Kolumner utan
 * bord (alfa < gräns hela vägen) i kanterna utelämnas; ett hål mitt i bordet stoppar mätningen (inte en sammanhängande kant).
 */
export function matKontur(img, { max = KONTUR_MAX, grans = ALFA_GRANS } = {}) {
  const top = overkant({ width: img.width, height: img.height, alpha: alfaAv(img) }, grans);
  const xs = [...top.keys()].filter(x => top[x] >= 0);
  if (!xs.length) throw new Error('ingen alfa över gränsen');
  const x0 = xs[0], x1 = xs.at(-1);
  for (let x = x0; x <= x1; x++) if (top[x] < 0) throw new Error(`kolumn ${x} saknar bord mellan ${x0} och ${x1}: konturen är inte sammanhängande`);
  const points = [];
  for (let x = x0; x <= x1; x++) points.push([x, top[x]]);
  let eps = .5, poly = rdp(points, eps);
  while (poly.length > max) { eps *= 1.25; poly = rdp(points, eps); }
  return { px: poly, tolerans: Math.round(eps * 100) / 100, ...avvikelse(top, poly), top };
}
/** Konturen som bråk av bilden (sex decimaler, som TABLE_STANDARD.contour). */
export const konturBrak = (poly, { width, height }) => poly.map(([x, y]) => [Math.round(x / width * 1e6) / 1e6, Math.round(y / height * 1e6) / 1e6]);
