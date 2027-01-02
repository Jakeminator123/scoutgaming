// Provrundorna: hela rundor som händelser vid bordet, och vad dealern ska göra vid var och en. Aldrig en lista av filmer.
import type { Kortfoljd, Mal } from '@scout/innehall-rorelser/paket/format';
import { SKON, VILAN } from '@scout/innehall-rorelser/paket/graf';
import type { Steg } from '@scout/innehall-rorelser/paket/graf';
import type { Handling } from '../kontrakt/handlingar.ts';

type Plats = NonNullable<Mal['plats']>;
type Hand = NonNullable<Mal['hand']>;
type Kallhand = NonNullable<Mal['franHand']>;
type Riktning = NonNullable<Mal['riktning']>;

export type Handelse =
  | { readonly typ: 'insatserna-stangs' | 'erbjuden-forsakring' | 'kontroll' | 'vandning' }
  /** Två kort till varje plats och två till dealern. */
  | { readonly typ: 'given'; readonly platser: readonly Plats[] }
  /** Ett kort som en spelare bad om. */
  | { readonly typ: 'kort'; readonly plats: Plats; readonly hand: Hand; readonly kort: number }
  /** Handen `ur` delas till den nya handen `till`, och båda får sitt andra kort. Steget säger `ur` bara när den inte är närmast före. */
  | { readonly typ: 'delning'; readonly plats: Plats; readonly ur: Hand; readonly till: Hand }
  | { readonly typ: 'dealerkort'; readonly kort: number }
  | { readonly typ: 'forsakring' | 'utbetalning'; readonly plats: Plats; readonly riktning: Riktning }
  | { readonly typ: 'insamling'; readonly platser: readonly Plats[] };

export type Runda = { readonly namn: string; readonly handelser: readonly Handelse[] };

const gor = (handling: Handling, ovrigt: Omit<Steg, 'handling'> = {}): Steg => ({ handling, ...ovrigt });
/** Dealern väntar på en spelare. Slingan räknas inte i tiden, och inte som ett steg i täckningen. */
const VANTAN = gor('vila', { fran: VILAN, till: VILAN, vantar: true });

const kort = (lagger: NonNullable<Kortfoljd['lagger']>, mal: Mal): Steg => gor('ge-kort', { mal, lagger });
const spelarkort = (plats: Plats, hand: Hand, nr: number): Steg => kort(`P${plats}H${hand}C${nr}`, { plats, hand, kort: nr });
const dealerkort = (nr: number): Steg => kort(`DC${nr}`, { kort: nr });
/** Efter ett osäkert kort går handen till skon. Efter ett säkert får kedjan dra nästa kort på vägen, vid handbytet. */
const osakert = (steg: Steg): Steg => ({ ...steg, sedan: SKON });

function stegFor(h: Handelse): Steg[] {
  switch (h.typ) {
    case 'insatserna-stangs': return [gor('svep')];
    case 'given': {
      const varv = (nr: number): Steg[] => h.platser.map((plats) => spelarkort(plats, 1, nr));
      return [...varv(1), dealerkort(1), ...varv(2), osakert(dealerkort(2)), VANTAN];
    }
    case 'kort': return [osakert(spelarkort(h.plats, h.hand, h.kort)), VANTAN];
    case 'delning': return [
      gor('dela', { mal: { plats: h.plats, hand: h.till, ...(h.ur !== h.till - 1 && { franHand: h.ur as Kallhand }) } }),
      spelarkort(h.plats, h.ur, 2), osakert(spelarkort(h.plats, h.till, 2)), VANTAN,
    ];
    case 'erbjuden-forsakring': return [gor('erbjud-forsakring'), VANTAN];
    case 'kontroll': return [gor('titta')];
    case 'forsakring': return [gor('forsakring', { mal: { plats: h.plats, riktning: h.riktning } })];
    case 'vandning': return [gor('vand-kort')];
    // Ingen spelare väljer mellan dealerns kort, så dealern väntar inte i vilan.
    case 'dealerkort': return [osakert(dealerkort(h.kort))];
    case 'utbetalning': return [gor('marker', { mal: { plats: h.plats, riktning: h.riktning } })];
    // Början går från vilan och slutet tillbaka dit. Båda saknar mål, så det är ställningarna som skiljer dem åt.
    case 'insamling': return [
      gor('samla-in', { fran: VILAN }), ...h.platser.map((plats) => gor('samla-in', { mal: { plats } })), gor('samla-in', { till: VILAN }),
    ];
  }
}

/** Det dealern ska göra i rundan, i ordning. */
export const steg = (handelser: readonly Handelse[]): Steg[] => handelser.flatMap(stegFor);

const PLATSER: readonly Plats[] = [1, 2, 3, 4, 5, 6, 7];
const EXTRAKORT: readonly number[] = [3, 4, 5, 6, 7];
const given = (...platser: Plats[]): Handelse => ({ typ: 'given', platser });
const ettKort = (plats: Plats, hand: Hand, nr: number): Handelse => ({ typ: 'kort', plats, hand, kort: nr });
const tillDealern = (nr: number): Handelse => ({ typ: 'dealerkort', kort: nr });
const delning = (plats: Plats, ur: Hand, till: Hand): Handelse => ({ typ: 'delning', plats, ur, till });
const insamling = (...platser: Plats[]): Handelse => ({ typ: 'insamling', platser });
const vandning: Handelse = { typ: 'vandning' };
const erbjuden: Handelse = { typ: 'erbjuden-forsakring' };
const kontroll: Handelse = { typ: 'kontroll' };

/** Det som varje dealer måste klara: alla platser, kort 1 till 7 till handen och till dealern. */
export const GRUNDRUNDOR: readonly Runda[] = [
  ...PLATSER.map((plats): Runda => ({
    namn: `Kort 1 till 7 till plats ${plats} och till dealern`,
    handelser: [given(plats), ...EXTRAKORT.map((nr) => ettKort(plats, 1, nr)), vandning, ...EXTRAKORT.map(tillDealern), insamling(plats)],
  })),
  {
    namn: 'Fullt bord, alla tar ett tredje kort',
    handelser: [given(...PLATSER), ...PLATSER.map((plats) => ettKort(plats, 1, 3)), vandning, insamling(...PLATSER.toReversed())],
  },
  { namn: 'En spelare som står direkt', handelser: [given(2), vandning, insamling(2)] },
];

/** Det som händer ibland. Markerna begärs bara i den sista, fast en riktig runda alltid har dem. */
export const OVRIGA: readonly Runda[] = [
  { namn: 'En spelare, ett dealerkort', handelser: [given(2), vandning, tillDealern(3), insamling(2)] },
  { namn: 'Delning, ett kort var', handelser: [given(4), delning(4, 1, 2), vandning, insamling(4)] },
  {
    namn: 'Delning, två kort var',
    handelser: [given(4), delning(4, 1, 2), ettKort(4, 2, 3), ettKort(4, 1, 3), vandning, insamling(4)],
  },
  { namn: 'Försäkring erbjuden', handelser: [given(2), erbjuden, kontroll, vandning, insamling(2)] },
  {
    namn: 'Försäkring tagen, tas in',
    handelser: [given(2), erbjuden, kontroll, { typ: 'forsakring', plats: 2, riktning: 'in' }, vandning, insamling(2)],
  },
  {
    namn: 'Försäkring tagen, betalas ut',
    handelser: [given(2), erbjuden, kontroll, vandning, { typ: 'forsakring', plats: 2, riktning: 'ut' }, insamling(2)],
  },
  { namn: 'Sju kort till samma hand', handelser: [given(2), ...EXTRAKORT.map((nr) => ettKort(2, 1, nr)), vandning, insamling(2)] },
  {
    namn: 'Omdelning till hand 3 och 4',
    handelser: [given(4), delning(4, 1, 2), delning(4, 2, 3), delning(4, 3, 4), ettKort(4, 4, 3), ettKort(4, 3, 3), vandning, insamling(4)],
  },
  { namn: 'Hand 1 delas två gånger', handelser: [given(4), delning(4, 1, 2), delning(4, 1, 3), vandning, insamling(4)] },
  {
    namn: 'Med svep och utbetalning',
    handelser: [
      { typ: 'insatserna-stangs' }, given(2), vandning, tillDealern(3), { typ: 'utbetalning', plats: 2, riktning: 'ut' }, insamling(2),
    ],
  },
];
