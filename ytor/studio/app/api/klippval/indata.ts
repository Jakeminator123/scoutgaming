// Kroppen till rutten för klippval: exakt fälten i klippvalsrutter.ts, med databasens längder och spelets stämningar. Ett nej
// säger aldrig vad som stod i dem. Om klippet, kortet och dealern finns avgör lagringen.
import { arPost, text } from '@scout/innehall-bord/kontroll';
import type { Klippkort, Klippmal, Klippref, Klippval, Valfalt } from '@scout/innehall-rorelsescheman/format';
import { SLUTORD } from '@scout/innehall-rorelsescheman/lasbar-rad';
import { STAMNINGAR } from '@scout/spel-blackjack/kontrakt/onskan';
import type { Klippvalsbegaran } from '../../../klippvalsrutter.ts';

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

const MAL: Falt = { plats: heltal(1, 7), hand: heltal(1, 4), kort: arVersion, riktning: nagotAv<NonNullable<Klippmal['riktning']>>('ut', 'in') } satisfies Record<keyof Klippmal, Prov>;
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

const ALLA = { dealerId: arId, revision: ellerNull(heltal(1, Number.MAX_SAFE_INTEGER)) };
const VAL: Falt = { slag: nagotAv('val'), ...ALLA, klipp: arKlipp, val: ellerNull(arVal) };
/** Bara ett val kan nöja sig med en ledig plats. */
const VALETS: Falt = { ...VALFALT, baraLedigt: arJaNej };
const FLYTT: Falt = { slag: nagotAv('flytt'), ...ALLA, klipp: arKlipp, kort: arKort, val: arVal };
const DIREKTIV: Falt = { slag: nagotAv('direktiv'), ...ALLA, kort: arKort, ...TEXTER, lugn: arJaNej };

/** Bara en variant spelas ibland och har ett slutord. */
const baraVariant = ({ val, hurOfta, slutord }: Readonly<Record<string, unknown>>): boolean =>
  val === 'variant' || ((hurOfta ?? null) === null && (slutord ?? null) === null);

export function lasKlippvalsbegaran(ra: unknown): Klippvalsbegaran | null {
  const godkand = ((harForm(ra, VAL, VALETS) || harForm(ra, FLYTT, VALFALT)) && baraVariant(ra)) || harForm(ra, DIREKTIV);
  return godkand ? (ra as Klippvalsbegaran) : null;
}
