// Skjortkragen: en ståndare runt halsen som viker sig utåt till två spetsar. En enda yta, från insidan, över vecket och ner till kanten.
// Bladet faller som tyg gör: neråt och lite utåt tills det når skjortan, och sedan längs den.
import { kropp } from './kropp.ts';
import { kurva, mjukmax, steg } from './rakning.ts';
import { nyttRutnat, raknaNormaler, type Rutnat } from './yta.ts';

/** Halsens mitt i höjd med kragen. */
const MITT_Z = -1.7;
const GRAD = Math.PI / 180;
// Ståndaren: fotens och vikets höjd och radie, från mitt fram (0) till mitt bak (180).
const FOT_HOJD = kurva([0, 0.277], [50, 0.288], [90, 0.31], [140, 0.324], [180, 0.329]);
const VIK_HOJD = kurva([0, 0.3085], [12, 0.3105], [40, 0.321], [90, 0.3435], [140, 0.357], [180, 0.361]);
const FOT_RADIE = kurva([0, 0.056], [30, 0.0575], [90, 0.054], [180, 0.057]);
const VIK_RADIE = kurva([0, 0.0525], [30, 0.0545], [60, 0.0525], [90, 0.0495], [180, 0.0495]);
// Bladet: var runt halsen kanten hamnar, och hur långt det är. Spetsen först och mitt bak sist.
const KANT_VINKEL = kurva([0, 39], [0.1, 47], [0.3, 70], [0.6, 112], [1, 180]);
const LANGD = kurva([0, 0.079], [0.07, 0.069], [0.2, 0.0505], [0.45, 0.0345], [0.75, 0.035], [1, 0.0375]);
/** Spetsen ligger på skjortan och resten ovanpå västens slag. */
const LUFT = kurva([0, 0.004], [0.12, 0.006], [0.28, 0.0102], [0.45, 0.0138], [0.62, 0.0138], [1, 0.0115]);
/** Sömmen som löper längs kanten, och raden och kolumnen den ligger i. */
const SOM = 0.005;
const SOMKOLUMN = 3;

/** Halva kragen, på figurens vänstra sida. */
export function byggKrage(tathet: number): Rutnat {
  // Tre täta kolumner och tre täta rader håller sömmen smal.
  const fina = [0, 0.012, 0.025, 0.03, 0.035];
  const grova = Math.round(32 * tathet);
  const kolumner = fina.length + grova;
  const fall = Math.round(9 * tathet);
  const rader = 6 + fall + 4 + 3;
  const yta = nyttRutnat(rader, kolumner, { vand: true });
  for (let k = 0; k < kolumner; k++) {
    const s = fina[k] ?? 0.035 + 0.965 * Math.pow((k - fina.length + 1) / grova, 1.15);
    const vinkel = 3.5 + 176.5 * s;
    const fot = FOT_HOJD(vinkel), topp = VIK_HOJD(vinkel);
    const rf = FOT_RADIE(vinkel), rv = VIK_RADIE(vinkel);
    const skriv = (rad: number, grader: number, radie: number, hojd: number): void => {
      const i = (rad * kolumner + k) * 3;
      yta.lagen[i] = Math.sin(grader * GRAD) * radie;
      yta.lagen[i + 1] = hojd;
      yta.lagen[i + 2] = MITT_Z + Math.cos(grader * GRAD) * radie;
    };
    // Insidan av ståndaren och rundningen över vecket.
    skriv(0, vinkel, rf - 0.002, fot);
    skriv(1, vinkel, (rf + rv) / 2 - 0.002, (fot + topp) / 2);
    skriv(2, vinkel, rv - 0.0009, topp - 0.003);
    skriv(3, vinkel, rv - 0.0002, topp - 0.0002);
    skriv(4, vinkel, rv + 0.0011, topp + 0.0007);
    // Bladet, i små steg längs tyget. Luften under det är ståndaren och skjortans tyg.
    let r = rv + 0.0024, y = topp - 0.0002;
    skriv(5, vinkel, r, y);
    const langd = LANGD(s), luft = LUFT(s);
    let gr = 0, gy = 0, gatt = 0;
    for (let i = 1; i <= fall + 4; i++) {
      // Var längs bladet raden ligger. De fyra sista är sömmen och kanten.
      const t = i <= fall ? ((langd - SOM - 0.0016) / langd) * (i / fall) : 1 - [SOM, SOM - 0.0009, 0.0012, 0][i - fall - 1]! / langd;
      const varv = i <= fall ? 4 : 1;
      const grader = vinkel + (KANT_VINKEL(s) - vinkel) * Math.pow(t, 0.92);
      const sin = Math.sin(grader * GRAD), cos = Math.cos(grader * GRAD);
      // Spetsarna sveper i sidled, och den delen av vägen räknas också.
      const steget = (t - gatt) * langd;
      const sidled = Math.abs(KANT_VINKEL(s) - vinkel) * GRAD * r * (t - gatt);
      const kvar = Math.sqrt(Math.max(steget * steget - sidled * sidled, steget * steget * 0.3)) / varv;
      const lutning = 0.13 - 0.05 * t;
      gatt = t;
      for (let n = 0; n < varv; n++) {
        r += Math.sin(lutning) * kvar;
        y -= Math.cos(lutning) * kvar;
        const d = kropp(r * sin, y, MITT_Z + r * cos, false);
        const in_ = mjukmax(0.002 + (luft - 0.002) * steg(0, 0.55, t) - d, 0, 0.005);
        if (in_ <= 0) continue;
        const e = 0.001;
        gr = (kropp((r + e) * sin, y, MITT_Z + (r + e) * cos, false) - d) / e;
        gy = (kropp(r * sin, y + e, MITT_Z + r * cos, false) - d) / e;
        const l = Math.max(gr * gr + gy * gy, 0.3);
        r += (gr * in_) / l;
        y += (gy * in_) / l;
      }
      skriv(5 + i, grader, r, y);
      if (i === fall + 1 || (k === SOMKOLUMN && i <= fall)) yta.farger.fill(0.7, ((5 + i) * kolumner + k) * 3, ((5 + i) * kolumner + k) * 3 + 3);
      if (i < fall + 4) continue;
      // Kanten är två lager tyg tjock och viker in under sig själv.
      const l = Math.hypot(gr, gy) || 1;
      skriv(6 + i, grader, r - (gr / l) * 0.0014, y - (gy / l) * 0.0014 - 0.0003);
      skriv(7 + i, grader, r - (gr / l) * 0.0028, y - (gy / l) * 0.0028 + 0.0006);
      skriv(8 + i, grader, r - (gr / l) * 0.0034, y - (gy / l) * 0.0034 + 0.009);
    }
  }
  raknaNormaler(yta);
  return yta;
}
