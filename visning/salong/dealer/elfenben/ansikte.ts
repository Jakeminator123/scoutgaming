// Huvudets form som ett avståndsfält: hur långt en punkt är från huden, minus inuti. Allt i millimeter från huvudets mitt, med
// x åt sidan, y uppåt och z framåt. Ögonlinjen ligger på y = 0, hakan på -115 och hjässan på 112. Ansiktet är en idealiserad
// skyltdocka och ingen person.
import { ellips, kulle, kurva, mjukmax, mjukmin, stav, steg } from './rakning.ts';

// Masken: pannan, kinderna och käken utan näsa och läppar. Framkanten, halva bredden, djupet där den är bredast, och hur fyrkantig den är.
const FRAM = kurva([-130, 72], [-113, 80], [-102, 83.5], [-94, 81.4], [-86, 78.9], [-76, 81.3], [-66, 83.4], [-56, 83.6], [-46, 82.4], [-34, 80], [-20, 78], [-6, 78], [5, 81], [16, 84.6], [32, 84.6], [60, 85], [110, 85]);
const BREDD = kurva([-130, 32], [-112, 36], [-100, 41.5], [-88, 47.5], [-76, 53.3], [-62, 59.2], [-46, 63.8], [-28, 67.2], [-10, 69.2], [8, 70.5], [26, 71.5], [48, 72], [110, 72]);
const DJUP = kurva([-130, 0], [-90, 2], [-40, 6], [10, 9], [70, 6]);
const FYRKANT = kurva([-130, 1.85], [-100, 1.9], [-66, 2], [-30, 2.2], [0, 2.3], [25, 2.35], [70, 2.2]);

// Läpparna: överkant, munspringa och underkant, mätt från mitten och utåt.
const LAPP_UPP = kurva([0, -58.6], [5.5, -57], [13, -59.8], [22, -66]);
export const MUN = kurva([0, -69.4], [6, -68], [13.5, -68.5], [22, -66.9]);
const LAPP_NER = kurva([0, -80.6], [8, -80], [15, -76], [22, -67.6]);
export const MUNBREDD = 22;

// Ögat: klotets mitt och den slutna ögonspringan, från den inre ögonvrån till den yttre.
const OGA = { x: 31.5, y: -1.5, z: 55.8, r: 19.4 } as const;
export const springa = kurva([10, -2.6], [15.5, -5], [22, -8.2], [31, -9.9], [41, -8.2], [49, -4.4], [55, -2]);

/** Hur mycket läpparna lyfter huden. Noll utanför munnen. */
function lappar(x: number, y: number): number {
  if (x > MUNBREDD + 8 || y > -50 || y < -92) return 0;
  const ut = steg(MUNBREDD + 1, 6, x);
  const upp = LAPP_UPP(x), mitt = MUN(x), ner = LAPP_NER(x);
  let lyft: number;
  if (y > mitt) {
    const t = (upp - y) / (upp - mitt + 0.01);
    lyft = 4.9 * ut * steg(-0.14, 0.62, t) * (1 - 0.22 * steg(0.6, 1, t));
  } else {
    const t = (mitt - y) / (mitt - ner + 0.01);
    lyft = 5.9 * ut * steg(1.2, 0.42, t) * (1 - 0.24 * steg(0.34, 0, t));
  }
  // Springan, som slutar i en liten grop i mungipan.
  const springan = kulle(y - mitt, 1.3) * steg(MUNBREDD + 3, MUNBREDD - 7, x);
  return lyft - 2.3 * springan - 1.1 * kulle(x - MUNBREDD - 1, 3) * kulle(y - mitt, 3);
}

/** Avståndet till huden i millimeter. Huvudet och halsen är en enda form. */
export function ansikte(px: number, y: number, z: number): number {
  const x = Math.abs(px);
  // Nära mitten rundas beloppet av, annars blir det en skarp veck rakt genom ansiktet.
  const xm = Math.sqrt(px * px + 9);

  // Kraniet och masken.
  const kranium = ellips(px, y - 30, z + 12, 75, 82, 86);
  let d: number;
  if (z > -45 && y > -135) {
    const w = BREDD(y), c = DJUP(y), f = FRAM(y) - c, n = FYRKANT(y);
    const zz = z - c;
    let mask: number;
    if (zz > 0) {
      const g = Math.pow(Math.pow(x / w, n) + Math.pow(zz / f, n), 1 / n);
      mask = Math.sqrt(x * x + zz * zz) * (1 - 1 / Math.max(g, 0.05));
    } else mask = x - w;
    // Käkens underkant: nästan vågrät under hakan, och brant upp mot örat längs käklinjen.
    const bak = 62 - z;
    const kant = -115.5 + bak * (bak > 0 ? 0.14 + 0.5 * steg(0, 50, x) : -0.35);
    mask = mjukmax(mask, (kant - y) * 0.87, 15);
    // Pannans rundning upp mot hjässan, och bakkanten som går in under örat. Under pannan är den nästan ett rör.
    mask = mjukmax(mask, ellips(px, y > 12 ? y - 12 : (y - 12) * 0.2, z - 4, 80, 92, 86), 14);
    mask = mjukmax(mask, -4 - z, 30);
    d = mjukmin(kranium, mask, 30);
  } else d = kranium;

  // Skallens bas bakom örat.
  if (z < 20 && y < 40) d = mjukmin(d, ellips(x - 45, y + 20, z + 26, 17, 34, 24), 22);

  // Halsen, med musklerna som går från örat ner mot nyckelbenen.
  if (y < 20) {
    let hals = stav(px, y, z, 0, -60, -22, 0, -210, -42, 44, 51);
    hals = mjukmin(hals, stav(xm, y, z, 52, -22, -32, 12, -200, 8, 9, 9), 24);
    d = mjukmin(d, hals, 15);
  }
  if (z < 10) return d;

  // Kindbenen, och planet under dem som går in mot käken.
  d = mjukmin(d, ellips(x - 44.5, y + 17.5, z - 43.5, 20.5, 12.5, 17.5), 19);
  if (y > -95 && y < -12) d += 1.3 * kulle(x - 49, 12) * kulle(y + 52, 16) * steg(10, 30, z);
  // Ögonhålan är bred och stiger utåt, så att brynet blir lugnt och går ihop med näsryggen.
  const brynhall = ellips(xm - 33, y - 0.6 - 0.13 * (xm - 33), z - 91, 25, 14.6, 21.5);
  d = mjukmax(d, -brynhall, 8);

  // Ögat under det slutna ögonlocket. Det övre locket ligger utanpå det nedre.
  if (z > 40 && y > -26 && y < 22) {
    const ox = x - OGA.x, oy = y - OGA.y, oz = z - OGA.z;
    const under = y - springa(x);
    const klot = Math.sqrt(ox * ox + oy * oy + oz * oz) - OGA.r + 1.2 * steg(0.5, -0.9, under) + 1.1 * kulle(under + 0.4, 0.9) * steg(19, 14, Math.abs(ox));
    d = mjukmin(d, klot, 3.6);
  }

  // Näsan: en kil med rak rygg, en liten tipp och två vingar som sitter ihop med den.
  if (z > 50 && x < 40 && y < 28 && y > -62) {
    const rygg = 0.49 * (y - 4) + 0.872 * (z - 82.6);
    const sida = (xm - 3 - (82.6 - z + (4 - y) * 0.56) * 0.39) * 0.92;
    // Undersidan stiger ut mot vingarna, så att näsan framifrån får en mjuk båge nertill.
    const under = -0.94 * (y + 40.6 - 0.42 * xm) + 0.34 * (z - 99);
    const topp = 0.9 * (y - 20) + 0.43 * (z - 82);
    let nasa = mjukmax(mjukmax(rygg, sida, 6.5), mjukmax(under, topp, 8), 6);
    nasa = mjukmin(nasa, ellips(px, y + 34, z - 95, 6.4, 6.3, 7), 9);
    nasa = mjukmin(nasa, ellips(x - 9.2, y + 34.6, z - 84.5, 4.5, 5.2, 8), 6.5);
    nasa = mjukmax(nasa, -ellips(x - 5, y + 43.6, z - 89, 2.3, 2.8, 4.4), 3);
    // Ryggen glider mjukt ner i kinden, och vingen har en tydlig fåra.
    d = mjukmin(d, nasa, 4.5 + 6 * steg(-35, -20, y));
  }

  // Läpparna och fåran under näsan.
  if (z > 45) {
    d -= lappar(x, y) * steg(45, 62, z);
    d += 1.1 * kulle(px, 3.8) * steg(-60, -53, y) * steg(-43, -50, y);
  }
  return d;
}
