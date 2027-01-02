// Kropparna till rutterna som beställer ett klipp: exakt fälten i bestallningsrutter.ts. Ett nej säger aldrig vad som stod i dem.
// Om dealern, kortet och rörelsen finns avgör servern efteråt.
import { arPost, text } from '@scout/innehall-bord/kontroll';
import type { Klippkort, Klippmal } from '@scout/innehall-rorelsescheman/format';
import { SATTEN } from '../../../bestall-klipp.ts';
import type { Bestallfraga, Planfraga, Rorelseref } from '../../../bestallningsrutter.ts';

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
const arText = (hogst: number): Prov => (v) => text(hogst)(v) === null && !(v as string).includes('\0');

/** Samma mått som i rutten för klippval. En hand kräver en plats, och `franHand` går inte att beställa än. */
const MAL: Falt = { plats: heltal(1, 7), hand: heltal(1, 4), kort: arVersion, riktning: (v) => v === 'ut' || v === 'in' } satisfies Record<Exclude<keyof Klippmal, 'franHand'>, Prov>;
const arMal: Prov = (v) => harForm(v, {}, MAL) && (!Object.hasOwn(v, 'hand') || Object.hasOwn(v, 'plats'));
const KORT = { handling: arText(80), mal: arMal, fran: arText(40), till: arText(40) } satisfies Record<keyof Klippkort, Prov>;
const PLAN = { dealerId: arId, kort: (v) => harForm(v, KORT) } satisfies Record<keyof Planfraga, Prov>;
const REF = { id: arId, version: arVersion } satisfies Record<keyof Rorelseref, Prov>;
const BESTALLNING = {
  ...PLAN, nyckel: arId, satt: (v) => SATTEN.some((ett) => ett === v), version: arVersion, ur: (v) => harForm(v, REF),
} satisfies Record<keyof Bestallfraga, Prov>;

export const lasPlanfraga = (ra: unknown): Planfraga | null => (harForm(ra, PLAN) ? (ra as Planfraga) : null);
export const lasBestallfraga = (ra: unknown): Bestallfraga | null => (harForm(ra, BESTALLNING) ? (ra as Bestallfraga) : null);
