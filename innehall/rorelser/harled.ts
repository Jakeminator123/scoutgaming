// Räknar fram nya rörelser ur inspelade: kort 2 till 7 ur platsens kort 1, och marker in som marker ut baklänges.
//
// Bara plus och minus på punkter, så filen går att köra i webbläsaren, i bakningen och i proven. Källan ändras aldrig.
// Regeln är skriven efter games 4819a13, studio/level-1/giv.ts och rorelser/rack.ts. Vägen hem till skon finns inte där.
import type { Bordsmatt, HandNr, Kortlage, Plats } from '@scout/innehall-bord/format';
import type { Arm, Rorelse, Ruta, Spelkort } from './format.ts';
import { kvarHem, sokHemvag } from './hemvag.ts';
import { mjuk, sokOmvag } from './omvag.ts';

export type NyRorelse = { readonly id: string; readonly version: number; readonly namn: string };
export type Kortmal = NyRorelse & {
  readonly plats: Plats | null;
  readonly hand: HandNr | null;
  readonly kort: number;
  readonly lage: Kortlage;
};

type Tre = [x: number, y: number, z: number];

/** Kortet följer källans vridning, så målet får inte vara vridet mer än så här åt ett annat håll. */
const MEST_VRIDET = 0.5;
/** Flytten är borta senast så här många rutor före slutet. */
const HEMMA_FORE_SLUTET = 2;
/** Så långt hoppar kortet i rutan när nästa kort ur skon tar över. Samma gräns som i kontroll.ts. */
const NASTA_KORT = 0.05;

const plus = (p: readonly number[], d: Tre, andel = 1): Tre => [p[0]! + d[0] * andel, p[1]! + d[1] * andel, p[2]! + d[2] * andel];
const mellan = (a: readonly number[], b: readonly number[]): Tre => [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
const avstand = (a: readonly number[], b: readonly number[]): number => Math.hypot(...mellan(a, b));

/** Landningens ruta i en källa som går att räkna ur: en inspelad, och en justerad när den som anropar tar en sådan. */
function inspelad(kalla: Rorelse, tarJusterad = false): number {
  const duger = !kalla.gjordUr || (tarJusterad && kalla.gjordUr.satt === 'justerad');
  if (!duger) throw Error(`${kalla.namn} är själv framräknad. Välj den inspelade rörelsen.`);
  if (kalla.landning === null) throw Error(`${kalla.namn} säger inte i vilken ruta det ligger på bordet.`);
  return kalla.landning;
}

const ur = (kalla: Rorelse, satt: 'flyttat kort' | 'baklänges') => ({ rorelse: kalla.id, version: kalla.version, satt });

/** Hur många grader två kort är vridna från varandra. Ett kort ser likadant ut efter ett halvt varv. */
function skevt({ l }: Spelkort, vridning: number): number {
  const grader = Math.abs((Math.atan2(l[0]!, l[2]!) * 180) / Math.PI - vridning) % 180;
  return Math.min(grader, 180 - grader);
}

/**
 * Rutan med höger hand och kortet flyttade. Armbågen följer med halva vägen. Når armen längre än i källan följer axeln med
 * åt handledens håll och drar med sig den andra axeln, så att bredden mellan dem står kvar.
 */
function flyttad(ruta: Ruta, d: Tre): Ruta {
  const { R, L, card } = ruta;
  const w = plus(R.w, d);
  const arm: Arm = { ...R, w, p: R.p.map((p) => plus(p, d)), e: plus(R.e, d, 0.5) };
  const ny: Ruta = { ...ruta, R: arm, ...(card ? { card: { ...card, c: plus(card.c, d) } } : {}) };
  const nar = avstand(R.s, w);
  const mer = nar - avstand(R.s, R.w);
  if (mer <= 1e-8) return ny;
  const steg = mellan(R.s, w).map((x) => (x / nar) * mer) as Tre;
  const s = plus(R.s, steg);
  const bredd = avstand(R.s, L.s);
  return {
    ...ny,
    R: { ...arm, s, e: plus(arm.e, steg, 0.5) },
    L: { ...L, s: plus(s, mellan(s, L.s), bredd / avstand(s, L.s)) },
  };
}

/**
 * Samma giv till en annan plats på filten. Källan är en hel giv, från skon till skon, eller ett överlapp, från ett handbyte
 * till nästa, och den är inspelad eller justerad. Kastar med en mening när kortet inte kan nå målet: hellre stopp än en hand
 * som släpper fel.
 */
export function flyttaKort(kalla: Rorelse, mal: Kortmal, matt: Bordsmatt): Rorelse {
  const landning = inspelad(kalla, true);
  const spar = structuredClone(kalla.spar);
  const { frames } = spar;
  const landat = frames[landning]?.card;
  if (kalla.kort === null || !landat) throw Error(`${kalla.namn} ger inget kort.`);
  if (kalla.bordsform !== matt.form) throw Error(`${kalla.namn} är gjord för ett bord med en annan form.`);
  const vridet = skevt(landat, mal.lage.vridning);
  if (vridet > MEST_VRIDET) {
    throw Error(`${mal.namn} ligger vridet ${vridet.toFixed(1)} grader från kortet i ${kalla.namn}. Välj en giv till samma plats.`);
  }
  // I ett överlapp lämnar nästa kort skon efter landningen. Annars är det en hel giv, och där håller vänster hand kortet först.
  if (kalla.handbyte === null && !(spar.leavesShoe !== undefined && spar.leavesShoe > landning)) {
    throw Error(`${kalla.namn} säger inte i vilken ruta kortet går över till höger hand. Ett kort som vänster hand lägger går inte att flytta.`);
  }
  const start = kalla.handbyte ?? 0;
  const senast = frames.length - 1 - HEMMA_FORE_SLUTET;
  if (landning <= start || senast <= landning + 1) throw Error(`${kalla.namn} har för få rutor före eller efter landningen.`);

  // Platsen räknas från filten. Kortets mitt ligger en halv tjocklek över den, och den höjden är källans.
  const [x, y, z] = mal.lage.mitt;
  const ligger: Tre = [x, y + landat.c[1]!, z];
  const flytt = mellan(landat.c, ligger);
  const hemma = sokHemvag(frames, flytt, landning, senast, matt);
  if (hemma === null) throw Error(`${mal.namn} går inte att nå utan att höger hand går för nära skon eller vänster hand på vägen hem.`);
  const vikt = (n: number): number => (n <= landning ? mjuk(n, start, landning) : kvarHem(n, landning, hemma));
  const nya = frames.map((ruta, n) => (vikt(n) ? flyttad(ruta, flytt.map((d) => d * vikt(n)) as Tre) : ruta));

  const omvag = sokOmvag(
    nya.slice(0, landning + 1).map(({ card, R }) => ({ kort: card, handled: R.w })),
    { start, skala: mal.lage.skala, egen: mal.plats === null ? null : mal.plats - 1, matt },
  );
  if (!omvag) throw Error(`${mal.namn} går inte att nå utan att kortet går över en insats.`);
  for (const [n, [dx, dz]] of omvag.entries()) {
    if (dx || dz) nya[n] = flyttad(frames[n]!, [flytt[0] * vikt(n) + dx, flytt[1] * vikt(n), flytt[2] * vikt(n) + dz]);
  }

  // Kortet ligger kvar medan handen går hem, till slutet eller tills nästa kort ur skon tar över. Det kortet är källans.
  let bytt = false;
  for (let n = landning; n < frames.length; n++) {
    const kort = frames[n]!.card;
    if (!kort) continue;
    bytt ||= avstand(kort.c, landat.c) > NASTA_KORT;
    nya[n] = { ...nya[n]!, card: bytt ? kort : { ...kort, c: [...ligger] } };
  }

  const { id, version, namn, plats, hand, kort } = mal;
  return { ...kalla, id, version, namn, plats, hand, kort, gjordUr: ur(kalla, 'flyttat kort'), spar: { ...spar, frames: nya } };
}

/** Marker eller försäkring in, som samma rörelse ut baklänges. Rutan där det ligger blir den sista i stället för den första. */
export function baklanges(kalla: Rorelse, ny: NyRorelse): Rorelse {
  const landning = inspelad(kalla);
  if (kalla.riktning !== 'ut') throw Error(`${kalla.namn} går inte ut från dealern och kan inte spelas baklänges.`);
  const { hip, frames, synligt } = structuredClone(kalla.spar);
  const { id, version, namn } = ny;
  return {
    ...kalla,
    id,
    version,
    namn,
    riktning: 'in',
    fran: kalla.till,
    till: kalla.fran,
    landning: frames.length - 1 - landning,
    gjordUr: ur(kalla, 'baklänges'),
    // Spårets egna rutnummer hör till kort och följer inte med.
    spar: { hip, frames: frames.reverse(), ...(synligt ? { synligt: synligt.reverse() } : {}) },
  };
}
