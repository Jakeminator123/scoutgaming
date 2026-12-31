// Handen flyttas i en frilagd ruta, och underarmen böjs med. Ren räkning på rgb24, en ruta i taget.
//
// Vikten är 1 över handen och avtar mjukt mot armbågen och ut från handen. En punkt i källan hamnar vikten gånger flytten bort.
// Kartan löses baklänges: för varje punkt i den nya rutan söks stället i källan som hamnar där.
import type { Storlek } from './frilagg.ts';
import type { Handlage } from './kortfoljd.ts';
import { ljusastFarg, maskUr, tackningUr } from './maskkurva.ts';

/** Måtten i handens radie: hur långt ut handen är hel och sedan avtar, och detsamma tvärs underarmen. */
const [HAND_HEL, HAND_AVTAR] = [1.2, 2.2];
const [ARM_HEL, ARM_AVTAR] = [0.9, 2.1];
/** Varje avtoning är minst så många gånger flytten. Den mjuka kurvan lutar högst 1,5, så under 1,5 viks bilden. */
const MINST_AVTONING = 2;
/** Varje varv tar bort minst en fjärdedel av felet. Taket nås aldrig av en flytt som ryms i en bild. */
const FLEST_VARV = 60;
/** Så nära, i punkter, är stället i källan funnet. En punkt som skulle flyttas kortare än så står still. */
const NARA = 1e-3;

type Plats = { x: number; y: number };

/** Math.hypot är många gånger långsammare, och det här räknas flera gånger per punkt. */
const avstand = (x: number, y: number): number => Math.sqrt(x * x + y * y);

function mjuk(tal: number): number {
  const t = Math.min(1, Math.max(0, tal));
  return t * t * (3 - 2 * t);
}

/** Vikten i varje punkt av källan, och hur långt från linjen mellan handen och armbågen den når. */
function skapaVikt({ hand, armbage, flytt }: Handlage) {
  const [xled, yled] = [hand.map(([x]) => x), hand.map(([, y]) => y)];
  const mitt: Plats = { x: (Math.min(...xled) + Math.max(...xled)) / 2, y: (Math.min(...yled) + Math.max(...yled)) / 2 };
  const radie = Math.max(1, ...hand.map(([x, y]) => avstand(x - mitt.x, y - mitt.y)));
  const minst = MINST_AVTONING * avstand(...flytt);
  const [handAvtar, armAvtar] = [Math.max(HAND_AVTAR * radie, minst), Math.max(ARM_AVTAR * radie, minst)];

  const armen = avstand(armbage[0] - mitt.x, armbage[1] - mitt.y);
  const at: Plats = armen > 0 ? { x: (armbage[0] - mitt.x) / armen, y: (armbage[1] - mitt.y) / armen } : { x: 0, y: 0 };
  // Är underarmen kort i bilden når avtoningen förbi armbågen.
  const langd = Math.max(armen, minst, 1);
  const vikt = (x: number, y: number): number => {
    const [dx, dy] = [x - mitt.x, y - mitt.y];
    const langs = Math.min(langd, Math.max(0, dx * at.x + dy * at.y));
    const tvars = avstand(dx - at.x * langs, dy - at.y * langs);
    return Math.max(
      mjuk((HAND_HEL * radie + handAvtar - avstand(dx, dy)) / handAvtar),
      mjuk(1 - langs / langd) * mjuk((ARM_HEL * radie + armAvtar - tvars) / armAvtar),
    );
  };
  const slut: Plats = { x: mitt.x + at.x * langd, y: mitt.y + at.y * langd };
  return { vikt, mitt, slut, ut: Math.max(HAND_HEL * radie + handAvtar, ARM_HEL * radie + armAvtar) };
}

function prova(ruta: Uint8Array, { bredd, hojd }: Storlek, { hand, armbage, flytt }: Handlage): void {
  if (!Number.isSafeInteger(bredd) || !Number.isSafeInteger(hojd) || bredd < 1 || hojd < 1) throw new Error('Bildens bredd och höjd ska vara hela tal över 0.');
  if (ruta.length !== bredd * hojd * 6) throw new Error('Rutan ska vara lika bred som bilden och dubbelt så hög, med masken under.');
  if (hand.length === 0) throw new Error('Handen saknar punkter.');
  if (![...hand, armbage, flytt].flat().every(Number.isFinite)) throw new Error('Handens läge går inte att räkna med.');
}

/**
 * `ruta` kommer ur skapaFrilaggning: bilden på svart överst, masken under. Svarar med en ny ruta. Lägets punkter räknas från
 * mitten av bildens första punkt. Utanför bilden fortsätter kantens färg och täckning.
 */
export function flyttaHanden(ruta: Uint8Array, bild: Storlek, lage: Handlage): Uint8Array {
  prova(ruta, bild, lage);
  const ut = Uint8Array.from(ruta);
  const [fx, fy] = lage.flytt;
  if (fx === 0 && fy === 0) return ut;

  const { bredd, hojd } = bild;
  const langt = avstand(fx, fy);
  const masken = bredd * hojd * 3;
  const omrade = skapaVikt(lage);
  const { vikt, mitt, slut } = omrade;
  const tackning = Float64Array.from({ length: 256 }, (_, i) => tackningUr(i));

  /** Stället i källan som hamnar i punkten. */
  const kallan = (x: number, y: number, forst: number): Plats => {
    let v = forst;
    for (let varv = 0; varv < FLEST_VARV; varv++) {
      const nasta = vikt(x - fx * v, y - fy * v);
      const fel = Math.abs(nasta - v) * langt;
      v = nasta;
      if (fel < NARA) break;
    }
    return { x: Math.min(bredd - 1, Math.max(0, x - fx * v)), y: Math.min(hojd - 1, Math.max(0, y - fy * v)) };
  };

  const [x0, x1] = [Math.max(0, Math.floor(Math.min(mitt.x, slut.x) - omrade.ut)), Math.min(bredd - 1, Math.ceil(Math.max(mitt.x, slut.x) + omrade.ut))];
  const [y0, y1] = [Math.max(0, Math.floor(Math.min(mitt.y, slut.y) - omrade.ut)), Math.min(hojd - 1, Math.ceil(Math.max(mitt.y, slut.y) + omrade.ut))];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const har = vikt(x, y);
      // Kartan viks aldrig, så en punkt som själv står still får inte heller något annat över sig.
      if (har * langt < NARA) continue;
      const fran = kallan(x, y, har);
      const [vx, vy] = [Math.floor(fran.x), Math.floor(fran.y)];
      const [u, v] = [fran.x - vx, fran.y - vy];
      // De fyra punkterna runt stället, alltid inne i bilden: då läses masken aldrig som färg eller tvärtom.
      const [hx, ny] = [Math.min(bredd - 1, vx + 1), Math.min(hojd - 1, vy + 1)];
      const [a, b, c, d] = [(vy * bredd + vx) * 3, (vy * bredd + hx) * 3, (ny * bredd + vx) * 3, (ny * bredd + hx) * 3];
      const mellan = (va: number, vb: number, vc: number, vd: number): number => (va * (1 - u) + vb * u) * (1 - v) + (vc * (1 - u) + vd * u) * v;

      const i = (y * bredd + x) * 3;
      const dit = masken + i;
      const las = (q: number): number => tackning[ruta[masken + q + 1]!]!;
      const mask = maskUr(mellan(las(a), las(b), las(c), las(d)));
      ut[dit] = ut[dit + 1] = ut[dit + 2] = mask;
      const mest = ljusastFarg(mask);
      for (let k = 0; k < 3; k++) ut[i + k] = Math.min(mest, Math.round(mellan(ruta[a + k]!, ruta[b + k]!, ruta[c + k]!, ruta[d + k]!)));
    }
  }
  return ut;
}
