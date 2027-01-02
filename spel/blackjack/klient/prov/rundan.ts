// En hel inspelad runda, och bordet som spelar upp den med eller utan en scen.
import type { Bordskort } from '@scout/visning-klippvaljare';
import type { Handelse, Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage, HandNr, Kort } from '@scout/spel-blackjack/kontrakt/lage';
import type { Bordsbild } from '../bordsvy.ts';
import type { Oppning } from '../uppstart.ts';
import { avgjortLage, BORD, giv, korten, nyHand, nyPresentation, nyttLage, RUNDA, rundlage, vandning } from './lage.ts';
import { oppnat } from './oppnat.ts';

/** Tiden när ramen kommer, läget och presentationen. */
export type Ram = readonly [number, Bordslage, Presentation?];
export const min = (valorer: Parameters<typeof korten>[0]) => nyHand(3, { cards: korten(valorer, 2) });
const planen = (nr: number, startAt: number, endAt: number) => ({ id: `plan-${nr}`, startAt, endAt, turnAt: endAt });
/** Kortet så som läget bär det. */
const givet = ({ r, s, shoeDraw }: Kort, box: number | null = 3, handNr: HandNr = 1): Handelse =>
  ({ ...giv(shoeDraw!, box), card: { r, s }, ...(box === null ? {} : { handNr }) }) as Handelse;

const [HANDEN, UPPE, DOLT] = [korten(['5', '7', '8']), ...korten(['10'], 4), ...korten(['9'], 7)] as unknown as [Kort[], Kort, Kort];
// Kortet som tas drogs efter dealerns två.
HANDEN[2] = { ...HANDEN[2]!, shoeDraw: 8 };
const handen = (antal: number) => nyHand(3, { cards: HANDEN.slice(0, antal) });
/** Kvittot: 20 mot dealerns 19. */
const KVITTOT = { roundId: RUNDA, insats: 2_500, ater: 5_000, hands: [{ ...handen(3), done: true, result: 5_000 }], dealer: [UPPE, DOLT] };
/** En hel runda: insatsen, given, ett kort till, dealerns tur, kvittot och insamlingen. */
export const RUNDAN: readonly Ram[] = [
  [0, nyttLage({ mina: [3], serverNow: 0, insatser: { 3: { main: 2_500 } } })],
  [0, rundlage([handen(2)], { mina: [3], version: 2, serverNow: 0 }), nyPresentation([givet(HANDEN[0]!), givet(HANDEN[1]!), givet(UPPE, null), giv(7, null, true)])],
  [6_500, rundlage([handen(3)], { mina: [3], version: 4, serverNow: 6_500, actionDeadline: null, plan: planen(2, 6_500, 9_000), runda: { phase: 'dealer' } }),
    nyPresentation([givet(HANDEN[2]!), { ...vandning(7), card: { r: DOLT.r, s: DOLT.s } } as Handelse], { ver: 2, startAt: 6_500, endAt: 9_000 })],
  [9_000, { ...avgjortLage([], { mina: [3], version: 5, serverNow: 9_000, plan: planen(2, 6_500, 9_000), me: { available: 102_500, lastSettlement: KVITTOT } }), round: null },
    nyPresentation([{ type: 'idle' }], { ver: 3, kind: 'collect', startAt: 9_000, endAt: 9_000 })],
  [14_000, nyttLage({ mina: [3], version: 6, serverNow: 14_000, windowId: 'fonster-2', me: { available: 102_500 } }),
    nyPresentation([{ type: 'idle' }], { ver: 4, kind: 'window', windowId: 'fonster-2', startAt: 14_000, endAt: 14_000 })],
];

const PAR = korten(['8', '8']), NYA = korten(['3', 'K'], 8);
/** Två åttor som delas. Den första handen får kort 8 och den nya kort 9. */
export const DELNINGEN: readonly Ram[] = [
  [0, rundlage([nyHand(3, { cards: PAR })], { mina: [3], version: 2, serverNow: 0 }), nyPresentation([givet(PAR[0]!), givet(PAR[1]!), givet(UPPE, null), giv(7, null, true)])],
  [6_500, rundlage([nyHand(3, { splitFrom: 3, cards: [PAR[0]!, NYA[0]!] }), nyHand(3, { splitFrom: 3, handNr: 2, cards: [PAR[1]!, NYA[1]!] })],
    { mina: [3], version: 4, serverNow: 6_500, plan: planen(2, 6_500, 11_500), actionDeadline: 26_500 }),
    nyPresentation([{ type: 'split', box: 3, handNr: 1, nyttHandNr: 2, insats: 2_500 }, givet(NYA[0]!), givet(NYA[1]!, 3, 2)], { ver: 2, startAt: 6_500, endAt: 11_500 })],
];

const VALORER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const, FARGER = ['♠', '♥', '♦', '♣'] as const;
/**
 * Två grannar, plats 4 och 3, som delar till fyra händer var: hand 1, hand 2, och sist hand 1 igen fast hand 3 är närmast den nya.
 * Inget kort är likt ett annat, så ett kort ur fel hand syns. Klienten prövar aldrig att det som delas är ett par.
 */
export const GRANNARNA: readonly Ram[] = (() => {
  let dragna = 9;
  const nytt = (): Kort => { dragna += 1; return { r: VALORER[dragna % 13]!, s: FARGER[dragna % 4]!, shoeDraw: dragna }; };
  let hander = [3, 4].map((box) => nyHand(box, { cards: [nytt(), nytt()] }));
  const ramar: Ram[] = [];
  const ram = (events: readonly Handelse[], langd: number): void => {
    const ver = ramar.length + 1, startAt = ramar.length * 20_000, endAt = startAt + langd;
    const lage = rundlage(hander, { mina: [3, 4], version: ver, serverNow: startAt, plan: planen(ver, startAt, endAt), actionDeadline: startAt + 20_000 });
    ramar.push([startAt, lage, nyPresentation(events, { ver, startAt, endAt })]);
  };
  ram([...hander.map(({ cards, box }) => givet(cards[0]!, box)), givet(UPPE, null), ...hander.map(({ cards, box }) => givet(cards[1]!, box)), giv(7, null, true)], 15_000);
  for (const box of [3, 4]) {
    for (const [ur, till] of [[1, 2], [2, 3], [1, 4]] as const) {
      const [forst, sist] = [nytt(), nytt()];
      hander = hander.flatMap((hand) => {
        if (hand.box !== box || hand.handNr !== ur) return [hand];
        const [kvar, flyttat] = hand.cards as [Kort, Kort];
        return [{ ...hand, splitFrom: box, cards: [kvar, forst] }, nyHand(box, { splitFrom: box, handNr: till, cards: [flyttat, sist] })];
      });
      ram([{ type: 'split', box, handNr: ur, nyttHandNr: till, insats: 2_500 }, givet(forst, box, ur), givet(sist, box, till)], 9_700);
    }
  }
  return ramar;
})();

/** Korten på bordets egen bild, skrivna som scenens och i samma ordning varje gång. */
export function bildensKort(bild: Bordsbild | null): readonly Bordskort[] {
  const rad = (forst: string, kort: Bordsbild['dealer']['kort']): Bordskort[] => kort.map(({ kort: motiv }, i) => ({ id: `${forst}C${i + 1}`, motiv }) as Bordskort);
  return ordnade([...(bild?.rutor ?? []).flatMap(({ ruta, hander }) => hander.flatMap(({ handNr, kort }) => rad(`P${7 - ruta}H${handNr}`, kort))), ...rad('D', bild?.dealer.kort ?? [])]);
}
export const ordnade = (kort: readonly Bordskort[]): readonly Bordskort[] =>
  kort.map(({ id, motiv }) => ({ id, motiv: motiv && { r: motiv.r, s: motiv.s } })).sort((a, b) => a.id.localeCompare(b.id));

export type Uppspelat = Pick<ReturnType<typeof oppnat>, 'bord' | 'tid' | 'gaLugnt'>;
/**
 * Allt som bordet visar genom rundan, när, och vad som skickas. Ett kort begärs vid 6 000 och bordet lämnas vid 20 000. `titta`
 * körs var tionde ms.
 */
export async function spela(scen: ((uppspelat: Uppspelat) => void | Promise<void>) | null, titta?: (nu: number) => void) {
  const h = oppnat((_, { kropp }) => Response.json({ result: { op: JSON.parse(kropp).op, version: 4 }, replay: false, snapshot: { roomId: BORD } }));
  const sett: [number, Oppning][] = [];
  let nu = 0;
  const ga = async (till: number): Promise<void> => {
    for (; titta && nu + 10 < till; nu += 10) {
      await h.gaLugnt(10);
      titta(nu + 10);
    }
    await h.gaLugnt(till - nu);
    nu = till;
    titta?.(nu);
  };
  h.bord.lyssna(() => sett.push([h.bord.scenen.nu(), h.bord.las()]));
  await scen?.(h);
  for (const [vid, lage, presentation] of RUNDAN) {
    if (vid > 6_000 && nu < 6_000) {
      await ga(6_000);
      h.bord.tryck({ slag: 'drag', drag: 'hit' });
    }
    await ga(vid);
    h.lage(lage, presentation);
  }
  await ga(20_000);
  h.bord.tryck({ slag: 'lamna' });
  await ga(20_100);
  return { sett, skickat: h.anrop.map(({ kropp }) => kropp) };
}
