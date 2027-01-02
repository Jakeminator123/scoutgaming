// Kroppen till rutten för klippval: exakt fälten i klippvalsrutter.ts, med databasens längder och spelets stämningar. Ett nej
// säger aldrig vad som stod i dem. Om klippet, kortet och dealern finns avgör lagringen.
import { arPost, text } from '@scout/innehall-bord/kontroll';
import type { Aterstalld, Klippkort, Klippmal, Klippref, Klippval, Overflytt, Valfalt, Visatforval } from '@scout/innehall-rorelsescheman/format';
import { HOGST_FORSLAG } from '@scout/innehall-rorelsescheman/lagring';
import { SLUTORD } from '@scout/innehall-rorelsescheman/lasbar-rad';
import { STAMNINGAR } from '@scout/spel-blackjack/kontrakt/onskan';
import type { Klippvalsbegaran, Overflyttsbegaran } from '../../../klippvalsrutter.ts';

type Prov = (v: unknown) => boolean;
type Falt = Readonly<Record<string, Prov>>;

/** Alla fält i `ska`, kanske några i `kan` och inga andra. */
const harForm = (ra: unknown, ska: Falt, kan: Falt = {}): ra is Readonly<Record<string, unknown>> =>
  arPost(ra) && Object.keys(ska).every((namn) => Object.hasOwn(ra, namn)) &&
  Object.entries(ra).every(([namn, v]) => (Object.hasOwn(ska, namn) ? ska[namn]!(v) : Object.hasOwn(kan, namn) && kan[namn]!(v)));

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const arId: Prov = (v) => typeof v === 'string' && UUID.test(v);
const heltal = (minst: number, hogst: number): Prov => (v) => Number.isInteger(v) && (v as number) >= minst && (v as number) <= hogst;
/** Databasens integer. */
const arVersion = heltal(1, 2_147_483_647);
/** Samma mått som i databasen. Ett nolltecken går inte att spara. */
const arText = (hogst: number): Prov => {
  const prov = text(hogst);
  return (v) => prov(v) === null && !(v as string).includes('\0');
};
const ellerNull = (prov: Prov): Prov => (v) => v === null || prov(v);
const nagotAv = <T extends string>(...ord: readonly T[]): Prov => (v) => ord.includes(v as T);
const arJaNej: Prov = (v) => typeof v === 'boolean';
const arVal = nagotAv<Klippval>('forval', 'variant', 'bortvald');

/** `franHand` är handen som en delning tar kortet från. Att den passar handlingen och handen avgör servern, som allt annat om kortet. */
const MAL: Falt = {
  plats: heltal(1, 7), hand: heltal(1, 4), kort: arVersion, riktning: nagotAv<NonNullable<Klippmal['riktning']>>('ut', 'in'), franHand: heltal(1, 3),
} satisfies Record<keyof Klippmal, Prov>;
/** En hand kräver en plats, som i `provaSchema`. */
const arMal: Prov = (v) => harForm(v, {}, MAL) && (!Object.hasOwn(v, 'hand') || Object.hasOwn(v, 'plats'));
const KORT = { handling: arText(80), mal: arMal, fran: arText(40), till: arText(40) } satisfies Record<keyof Klippkort, Prov>;
const arKort: Prov = (v) => harForm(v, KORT);

const RORELSE = { slag: nagotAv('rorelse'), id: arId, version: arVersion } satisfies Record<keyof Extract<Klippref, { slag: 'rorelse' }>, Prov>;
const FILM = { slag: nagotAv('film'), id: arId } satisfies Record<keyof Extract<Klippref, { slag: 'film' }>, Prov>;
const arKlipp: Prov = (v) => harForm(v, RORELSE) || harForm(v, FILM);

const TEXTER = { beskrivning: ellerNull(arText(500)), stamning: ellerNull(nagotAv(...STAMNINGAR)) };
const VALFALT = {
  hurOfta: ellerNull(nagotAv<NonNullable<Valfalt['hurOfta']>>('sallan', 'ibland', 'ofta')), slutord: ellerNull((v) => typeof v === 'string' && SLUTORD.test(v)), styrs: arJaNej, ...TEXTER,
} satisfies Record<keyof Valfalt, Prov>;

const arRevision = heltal(1, Number.MAX_SAFE_INTEGER);
const VISAD = { klipp: arKlipp, revision: ellerNull(arRevision) } satisfies Record<keyof Visatforval, Prov>;
/** Det som ett val och en flytt kan ha med. */
const KAN: Falt = { ...VALFALT, visatForval: ellerNull((v) => harForm(v, VISAD)) };
const VAL: Falt = { slag: nagotAv('val'), dealerId: arId, ...VISAD, val: ellerNull(arVal) };
const FLYTT: Falt = { slag: nagotAv('flytt'), dealerId: arId, ...VISAD, kort: arKort, val: arVal };
const DIREKTIV: Falt = { slag: nagotAv('direktiv'), dealerId: arId, revision: ellerNull(arRevision), kort: arKort, ...TEXTER, lugn: arJaNej };

/** Bara en variant spelas ibland och har ett slutord. */
const baraVariant = ({ val, hurOfta, slutord }: Readonly<Record<string, unknown>>): boolean =>
  val === 'variant' || ((hurOfta ?? null) === null && (slutord ?? null) === null);

/** En återställd rad har varje fält utskrivet. Vilande, läget och avtrycket går aldrig att skicka. */
const ATERSTALLD = { klipp: arKlipp, revision: arRevision, kort: arKort, val: arVal, ...VALFALT } satisfies Record<keyof Aterstalld, Prov>;
/** Ett tryck ändrar en eller två rader. */
const arRader: Prov = (v) => Array.isArray(v) && (v.length === 1 || v.length === 2) && v.every((rad) => harForm(rad, ATERSTALLD) && baraVariant(rad));
const ATERSTALL: Falt = { slag: nagotAv('aterstall'), dealerId: arId, rader: arRader };

/** Bara paketets rörelser byts ut, så ett filmklipp är aldrig ett förslag. */
const arRorelse: Prov = (v) => harForm(v, RORELSE);
const TILL = { klipp: arRorelse, revision: ellerNull(arRevision) } satisfies Record<keyof Visatforval, Prov>;
const FORSLAG = { klipp: arRorelse, revision: arRevision, till: (v) => harForm(v, TILL) } satisfies Record<keyof Overflytt, Prov>;
/** Ett förslag är högst 251 byte med sitt komma. */
export const STORSTA_VALKROPP = (HOGST_FORSLAG + 1) * 256;
const OVERFLYTT: Falt = {
  slag: nagotAv('flytta-over'), dealerId: arId,
  forslag: (v) => Array.isArray(v) && v.length > 0 && v.length <= HOGST_FORSLAG && v.every((ett) => harForm(ett, FORSLAG)),
} satisfies Record<keyof Overflyttsbegaran, Prov>;

export function lasKlippvalsbegaran(ra: unknown): Klippvalsbegaran | Overflyttsbegaran | null {
  const godkand = ((harForm(ra, VAL, KAN) || harForm(ra, FLYTT, KAN)) && baraVariant(ra)) || harForm(ra, ATERSTALL) || harForm(ra, DIREKTIV) || harForm(ra, OVERFLYTT);
  return godkand ? (ra as Klippvalsbegaran | Overflyttsbegaran) : null;
}
