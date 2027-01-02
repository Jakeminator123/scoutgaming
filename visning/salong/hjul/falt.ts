// Dukens fält: var varje satsning ligger och vad en stråle träffar. Trycket, ljuset under pekaren och markernas platser kommer alla
// härifrån, så att de aldrig kan säga olika saker. Meter i bordets koordinater. Ren räkning, utan webbläsare.
import type { Ray } from 'three';
import type { Punkt, Satsning } from '../typer.ts';
import { farg } from './ordning.ts';
import { SKALKANT } from './profil.ts';

/** Hjulets mitt, och mitten av bordets runda ände. Filten ligger på höjden 0, som på spelbordet. */
export const HJULMITT: Punkt = [2.75, 0, -1.1];

/**
 * Dukens rutnät. Numren står i tolv spalter bort från hjulet, med 3 i raden närmast dealern och 1 närmast spelaren. `x` och `z` är
 * hörnet där den första spalten börjar. Nollan ligger till vänster om den, mot hjulet.
 */
export const RUTNAT = { x: 3.348, z: -1.246, spalt: 0.078, rad: 0.094, nolla: 0.078, kolumn: 0.086, dussin: 0.072, nedre: 0.084 } as const;
const { x: X, z: Z, spalt: SPALT, rad: RAD } = RUTNAT;
const KOLUMN_X = X + 12 * SPALT;
const DUSSIN_Z = Z + 3 * RAD;
const NEDRE_Z = DUSSIN_Z + RUTNAT.dussin;
/** Nollans runda hörn mot hjulet. Halva bredden är det mesta som går jämnt ihop med den raka sidan. */
export const NOLLANS_HORN = RUTNAT.nolla / 2;

export type Falt = { readonly satsning: Satsning; readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number };

const NEDRE = ['lag', 'jamnt', 'rod', 'svart', 'udda', 'hog'] as const;

const falt = (satsning: Satsning, x0: number, z0: number, bredd: number, djup: number): Falt => ({ satsning, x0, x1: x0 + bredd, z0, z1: z0 + djup });

/** Alla 49 fält: nollan, numren 1 till 36, kolumnerna, dussinen och raden under. De ligger kant i kant, och inget går in över ett annat. */
export const FALTEN: readonly Falt[] = [
  falt({ slag: 'nummer', tal: 0 }, X - RUTNAT.nolla, Z, RUTNAT.nolla, 3 * RAD),
  ...Array.from({ length: 36 }, (_, i) => falt({ slag: 'nummer', tal: i + 1 }, X + Math.floor(i / 3) * SPALT, Z + (2 - (i % 3)) * RAD, SPALT, RAD)),
  ...[1, 2, 3].map((tal) => falt({ slag: 'kolumn', tal }, KOLUMN_X, Z + (3 - tal) * RAD, RUTNAT.kolumn, RAD)),
  ...[1, 2, 3].map((tal) => falt({ slag: 'dussin', tal }, X + (tal - 1) * 4 * SPALT, DUSSIN_Z, 4 * SPALT, RUTNAT.dussin)),
  ...NEDRE.map((slag, i) => falt({ slag }, X + i * 2 * SPALT, NEDRE_Z, 2 * SPALT, RUTNAT.nedre)),
];

/** Dukens yttre mått. */
export const DUKEN = { x0: X - RUTNAT.nolla, x1: KOLUMN_X + RUTNAT.kolumn, z0: Z, z1: NEDRE_Z + RUTNAT.nedre } as const;

const RUNT = 0.012;
/** Dukens ytterlinje som hörn med radier, med början mitt på den bortre sidan. Mot hjulet är nollan rund. */
export const KONTUR: readonly (readonly [x: number, z: number, rund?: number])[] = [
  [X, Z], [DUKEN.x1, Z, RUNT], [DUKEN.x1, DUSSIN_Z, RUNT], [KOLUMN_X, DUSSIN_Z], [KOLUMN_X, DUKEN.z1, RUNT],
  [X, DUKEN.z1, RUNT], [X, DUSSIN_Z], [DUKEN.x0, DUSSIN_Z, NOLLANS_HORN], [DUKEN.x0, Z, NOLLANS_HORN], [X, Z],
];

/** Talet räknas bara för de slag som har ett. En satsning som har bytt slag kan ha sitt gamla tal kvar. */
const talet = (en: Satsning): number => (en.slag === 'nummer' || en.slag === 'dussin' || en.slag === 'kolumn' ? en.tal : 0);
const sammaSatsning = (a: Satsning, b: Satsning): boolean => a.slag === b.slag && talet(a) === talet(b);

/** Platsen i FALTEN. Kastar för en satsning som inte finns på duken. */
export function faltnummer(satsning: Satsning): number {
  const nr = FALTEN.findIndex((ett) => sammaSatsning(ett.satsning, satsning));
  if (nr < 0) throw new RangeError(`Satsningen ${satsning.slag} ${'tal' in satsning ? satsning.tal : ''} finns inte på duken.`);
  return nr;
}

/** Satsningen vars ruta punkten ligger i. En punkt mitt på en linje hör till rutan till höger om den eller närmare spelaren. */
export const faltVid = (x: number, z: number): Satsning | null =>
  FALTEN.find(({ x0, x1, z0, z1 }) => x >= x0 && x < x1 && z >= z0 && z < z1)?.satsning ?? null;

/** Om strålen går in genom kanten eller ovansidan av hjulets skål. Underifrån skymmer bordet. */
export function traffarSkalen({ origin, direction }: Ray): boolean {
  const [x, y, z] = [origin.x - HJULMITT[0], origin.y - HJULMITT[1], origin.z - HJULMITT[2]];
  const { x: dx, y: dy, z: dz } = direction;
  const ovan = (SKALKANT.hojd - y) / dy;
  if (ovan > 0 && Math.hypot(x + dx * ovan, z + dz * ovan) <= SKALKANT.radie) return true;
  const [a, b, c] = [dx * dx + dz * dz, x * dx + z * dz, x * x + z * z - SKALKANT.radie ** 2];
  const rot = b * b - a * c;
  if (a === 0 || rot < 0) return false;
  const sida = (-b - Math.sqrt(rot)) / a;
  const hojd = y + dy * sida;
  return sida > 0 && hojd >= 0 && hojd <= SKALKANT.hojd;
}

/** Satsningen som strålen träffar på duken. Ingen om hjulet står i vägen. */
export function traffaDuken(strale: Ray): Satsning | null {
  const { origin, direction } = strale;
  const t = (HJULMITT[1] - origin.y) / direction.y;
  if (!(t > 0) || traffarSkalen(strale)) return null;
  return faltVid(origin.x + direction.x * t, origin.z + direction.z * t);
}

/** Där markerna ska ligga: mitt i rutan. */
export function markplats(satsning: Satsning): Punkt {
  const { x0, x1, z0, z1 } = FALTEN[faltnummer(satsning)]!;
  return [(x0 + x1) / 2, HJULMITT[1], (z0 + z1) / 2];
}

/** Om numret vinner på satsningen. Duken lyser svagt upp numren som ett fält täcker. */
export function tacker(satsning: Satsning, nummer: number): boolean {
  if (satsning.slag === 'nummer') return satsning.tal === nummer;
  if (nummer === 0) return false;
  switch (satsning.slag) {
    case 'dussin':
      return Math.ceil(nummer / 12) === satsning.tal;
    case 'kolumn':
      return ((nummer - 1) % 3) + 1 === satsning.tal;
    case 'lag':
      return nummer <= 18;
    case 'hog':
      return nummer > 18;
    case 'udda':
      return nummer % 2 === 1;
    case 'jamnt':
      return nummer % 2 === 0;
    default:
      return farg(nummer) === satsning.slag;
  }
}
