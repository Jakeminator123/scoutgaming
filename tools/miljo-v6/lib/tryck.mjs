// Gröna bordets sju svaga platsmarkeringar: en tunn rundad ram på filten runt varje spelarplats kort, där korten landar på
// datorn. Landningen är spelets (game-overlay-layout.mjs med autoScale.landing och adjust.spread): filmbankens position i
// dealerplanet, utspridd från dealerns mitt med standardens spridning 1,7, genom placeringens dealer- och bordsplan.
import { ASTRID2_KEVIN_PROFILE } from '../../../packages/presentation/contracts/filmed-profiles/kevin-astrid2-99d6447b.mjs';
import { TABLE_STANDARD } from '../../../packages/presentation/contracts/table-standard.mjs';
import { planer } from './kontroll.mjs';
import { BORD } from './bord.mjs';

/** Spelarplatsernas kortmitt (1–7) och kortets storlek i bordets px, för datorns placering. */
export function kortrutor(placement, { profile = ASTRID2_KEVIN_PROFILE, spread = TABLE_STANDARD.spread } = {}) {
  const spridning = placement.geometry?.desktop?.autoScale?.adjust?.spread ?? spread;
  const p = planer(placement, 'desktop', BORD), [dx, dy, dw] = p.dealer, s = dw / 1080, mitt = dx + 540 * s, [tx, ty, tw, th] = p.table;
  const k = BORD.width / tw;
  return ['1', '2', '3', '4', '5', '6', '7'].map(id => {
    const { cx, cy } = profile.positions[id], x = mitt + (dx + cx * s - mitt) * spridning, y = dy + cy * s;
    return { plats: Number(id), x: (x - tx) * k, y: (y - ty) / th * BORD.height, b: profile.card.width * s * k, h: profile.card.height * s * BORD.height / th };
  });
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Avstånd till en rundad rektangels kant (negativt inuti).
function sdRundad(px, py, cx, cy, hb, hh, r) {
  const qx = Math.abs(px - cx) - hb + r, qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
/**
 * Ritar ramarna i bilden (RGBA, ändras på plats), bara på filten (filt.mask). Ramen är 1,25 × kortet, linjen ~2,4 px,
 * filtens egen färg ljusad 22 % med täckning 0,55: syns som ett svagt tryck. Returnerar ramarnas mitt och storlek.
 */
export function platsmarkeringar(bild, filt, placement, { marginal = 1.25, linje = 2.4, ljus = .22, tackning = .55 } = {}) {
  const rutor = kortrutor(placement);
  for (const r of rutor) {
    const hb = r.b * marginal / 2, hh = r.h * marginal / 2, rad = Math.min(hb, hh) * .28;
    for (let y = Math.floor(r.y - hh - 4); y <= Math.ceil(r.y + hh + 4); y++) for (let x = Math.floor(r.x - hb - 4); x <= Math.ceil(r.x + hb + 4); x++) {
      if (x < 0 || y < 0 || x >= bild.width || y >= bild.height || !filt.mask[y * bild.width + x]) continue;
      const d = Math.abs(sdRundad(x + .5, y + .5, r.x, r.y, hb, hh, rad)), a = (1 - smooth(linje / 2 - .6, linje / 2 + .6, d)) * tackning;
      if (a <= 0) continue;
      const i = (y * bild.width + x) * 4;
      for (let c = 0; c < 3; c++) bild.data[i + c] = Math.round(bild.data[i + c] * (1 - a) + Math.min(255, bild.data[i + c] * (1 + ljus) + 6) * a);
    }
  }
  return rutor.map(r => ({ plats: r.plats, x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, b: Math.round(r.b * marginal * 10) / 10, h: Math.round(r.h * marginal * 10) / 10 }));
}
