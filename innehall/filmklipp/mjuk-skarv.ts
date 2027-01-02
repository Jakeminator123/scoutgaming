// Den mjuka skarven: klippets ändar tonas mot ankarets bild, så att klippen ur en tagning möts i samma bild. Ren räkning.
//
// Ankarets bild är tagningens egen ruta där snittet först är i ankaret. Är hoppet dit för stort nekas änden: toningen döljer
// aldrig en annan pose. Där ett kort landar eller ligger tonas inget. Antalet rutor, kortspåret och släpprutan ändras aldrig.
import type { Kamera } from '@scout/innehall-bord/format';
import { kortomraden } from './filmkort.ts';
import { avstandTill } from './filmpunkt.ts';
import type { Filmklipp, Kortspar } from './format.ts';
import type { Storlek } from './frilagg.ts';
import { ljusastFarg, maskUr, tackningUr } from './maskkurva.ts';
import { hoppMellan } from './matning.ts';
import { hoppfarg } from './strecken.ts';
import type { Snitt } from './tagning.ts';

/** Ledets ände och rutan vars bild är ankaret, båda räknade i tagningen. */
export type Skarvande = { readonly ruta: number; readonly ankarruta: number };
/** `hopp` är `bild` ur `hoppMellan`, och `hoppfarg` ger dess färg. */
export type Skarvlage = { readonly lage: 'lika' } | { readonly lage: 'tonas' | 'nekas'; readonly hopp: number };

/** Så bred är bilden som hoppet mäts på. Gränserna i strecken.ts är mätta så. */
export const MATBREDD = 160;

/** Så många rutor in från änden är klippet sitt eget igen. */
const LANGST = 8;
/** Ligger alla kortets hörn så nära filten har det landat, i meter. I handen och i skon är det högre upp. */
const LIGGER = 0.01;
/** Skyddet runt kortet, och sedan kanten ut till full toning, i andelar av kortets längsta sida. Mer än hålets MARGINAL i filmkort.ts. */
const [SKYDD, KANT] = [0.12, 0.12];

/** Från 0 till 1, mjukt i båda ändar. Ett polynom ger samma tal på alla datorer. */
function mjuk(tal: number): number {
  const t = Math.min(1, Math.max(0, tal));
  return t * t * (3 - 2 * t);
}

/** En post per led, i ledens ordning. Också för ett led som inte blir något klipp: dess ändar kan vara där ankaret först syns. */
export function skarvandar({ led }: Snitt): readonly { readonly fran: Skarvande; readonly till: Skarvande }[] {
  const forst = new Map<string, number>();
  const anden = ({ namn, version }: Filmklipp['fran'], ruta: number): Skarvande => {
    const ankaret = JSON.stringify([namn, version]);
    // Leden går framåt i filmen, så den första träffen är den lägsta rutan.
    const ankarruta = forst.get(ankaret) ?? ruta;
    forst.set(ankaret, ankarruta);
    return { ruta, ankarruta };
  };
  return led.map(({ forsta, sista, fran, till }) => ({ fran: anden(fran, forsta), till: anden(till, sista) }));
}

/**
 * Om änden får tonas. Bilderna är tagningens egna rutor i rgb24, 160 punkter breda och aldrig frilagda. `lika` betyder att änden är
 * ankarets ruta, och då läses de inte. Ett litet hopp är aldrig `lika`, för två rutor är ändå inte samma bild.
 */
export function provaAnden(
  { ruta, ankarruta }: Skarvande,
  { anden, ankaret }: { readonly anden: Uint8Array; readonly ankaret: Uint8Array },
  { bredd, hojd }: Storlek,
): Skarvlage {
  if (ruta === ankarruta) return { lage: 'lika' };
  if (bredd !== MATBREDD) throw new Error(`Hoppet ska mätas på en bild som är ${MATBREDD} punkter bred.`);
  if ([anden, ankaret].some(({ length }) => length !== bredd * hojd * 3)) throw new Error('Rutorna ska vara lika stora som bilden, utan mask.');
  const { bild: hopp, gront } = hoppMellan(anden, ankaret);
  if (gront === null) throw new Error('Rutorna har inget grönt gemensamt. De ska komma ur tagningen och inte vara frilagda.');
  return { lage: hoppfarg(hopp) === 'rott' ? 'nekas' : 'tonas', hopp };
}

/**
 * Mot vilken ände rutan tonas, och ankarets del, över 0 till och med 1. Null när rutan inte tonas. `ruta` räknas i klippet. I ett kort
 * klipp är toningen halva klippet, så att ingen ruta tonas mot två bilder.
 */
export function ankarvikt(ruta: number, rutor: number): { readonly ande: 'fran' | 'till'; readonly vikt: number } | null {
  if (!Number.isSafeInteger(rutor) || rutor < 2) throw new Error('Klippet ska ha minst två rutor.');
  if (!Number.isSafeInteger(ruta) || ruta < 0 || ruta >= rutor) throw new Error(`Ruta ${ruta} finns inte i klippet.`);
  const langd = Math.min(LANGST, Math.floor(rutor / 2));
  const franSlutet = rutor - 1 - ruta;
  const [ande, avstand] = ruta <= franSlutet ? (['fran', ruta] as const) : (['till', franSlutet] as const);
  return avstand < langd ? { ande, vikt: mjuk(1 - avstand / langd) } : null;
}

/**
 * Ett tal per punkt i filmen: 0 där ett kort landar eller ligger, 1 där toningen är fri. Det gäller varje ruta i klippet, också före
 * landningen. Läget läses ur kortspåret, så ingen kan glömma att säga var kortet landar. Ett kort som bärs skyddas inte.
 */
export function kortskydd(spar: Kortspar | null, klipp: Pick<Filmklipp, 'rutor' | 'bild' | 'utsnitt'>, kamera: Kamera): Float32Array {
  const { bredd, hojd } = klipp.bild;
  const skydd = new Float32Array(bredd * hojd).fill(1);
  if (!spar) return skydd;
  if (spar.drag.some(({ rutor }) => rutor.length !== klipp.rutor)) throw new Error('Kortspåret ska ha en plats för varje ruta i klippet.');
  const liggande: Kortspar = {
    ...spar,
    drag: spar.drag.map(({ nr, rutor }) => ({ nr, rutor: rutor.map((horn) => (horn?.every(([, y]) => y <= LIGGER) ? horn : null)) })),
  };
  const klara = new Set<string>();
  for (const horn of kortomraden(liggande, klipp, kamera, []).flat()) {
    // Ett kort som ligger still har samma hörn i ruta efter ruta.
    if (!horn || klara.has(horn.join())) continue;
    klara.add(horn.join());
    const sida = Math.max(...horn.map(([x, y], i) => Math.hypot(x - horn[(i + 1) % 4]![0], y - horn[(i + 1) % 4]![1])));
    const ut = (SKYDD + KANT) * sida;
    const [xled, yled] = [horn.map(([x]) => x), horn.map(([, y]) => y)];
    for (let y = Math.max(0, Math.ceil(Math.min(...yled) - ut)); y <= Math.min(hojd - 1, Math.max(...yled) + ut); y++) {
      for (let x = Math.max(0, Math.ceil(Math.min(...xled) - ut)); x <= Math.min(bredd - 1, Math.max(...xled) + ut); x++) {
        const q = y * bredd + x;
        skydd[q] = Math.min(skydd[q]!, mjuk((avstandTill(horn, x, y) - SKYDD * sida) / (KANT * sida)));
      }
    }
  }
  return skydd;
}

/**
 * Ankarna är frilagda rutor, bilden på svart överst och masken under, och null för en ände som redan är lika. En ruta in ger en ny
 * ruta ut, lika stor. `n` räknas i klippet.
 */
export function skapaToning(
  { rutor, bild: { bredd, hojd } }: Pick<Filmklipp, 'rutor' | 'bild'>,
  ankare: { readonly fran: Uint8Array | null; readonly till: Uint8Array | null },
  skydd: Float32Array,
): (ruta: Uint8Array, n: number) => Uint8Array {
  const antal = bredd * hojd;
  const masken = antal * 3;
  const provaStorleken = (ruta: Uint8Array): void => {
    if (ruta.length !== masken * 2) throw new Error('Rutan och ankaret ska vara lika breda som bilden och dubbelt så höga, med masken under.');
  };
  for (const ett of [ankare.fran, ankare.till]) if (ett) provaStorleken(ett);
  if (skydd.length !== antal) throw new Error('Skyddet ska ha ett tal för varje punkt i bilden.');
  const tackning = Float64Array.from({ length: 256 }, (_, i) => tackningUr(i));
  const lika = (a: Uint8Array, b: Uint8Array, i: number): boolean => a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2];

  return (ruta, n) => {
    provaStorleken(ruta);
    const ut = Uint8Array.from(ruta);
    const nu = ankarvikt(n, rutor);
    const mot = nu && ankare[nu.ande];
    if (!mot) return ut;
    for (let q = 0; q < antal; q++) {
      const vikt = nu.vikt * skydd[q]!;
      const [i, under] = [q * 3, masken + q * 3];
      if (vikt <= 0 || (lika(ruta, mot, i) && lika(ruta, mot, under))) continue;
      if (vikt >= 1) {
        ut.set(mot.subarray(i, i + 3), i);
        ut.set(mot.subarray(under, under + 3), under);
        continue;
      }
      const [egen, ankarets] = [ruta[under + 1]!, mot[under + 1]!];
      // Kurvan fram och tillbaka kan flytta maskens värde, så en lika mask står kvar som den är.
      const mask = egen === ankarets ? egen : maskUr(tackning[egen]! * (1 - vikt) + tackning[ankarets]! * vikt);
      const mest = ljusastFarg(mask);
      // Färgen är redan gånger täckningen. Båda blandas med samma vikt, så armen behåller sin egen färg när den tonar bort.
      for (let k = 0; k < 3; k++) ut[i + k] = Math.min(mest, Math.round(ruta[i + k]! * (1 - vikt) + mot[i + k]! * vikt));
      ut.fill(mask, under, under + 3);
    }
    return ut;
  };
}
