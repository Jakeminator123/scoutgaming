// Bygger ett giltigt läge och en presentation till proven. Provet skriver bara det som skiljer.
// Belopp är hela ören och tider millisekunder på serverns klocka.
import type { Handelse, Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordshand, Bordslage, Bordsrunda, Insats, Kort, Valor } from '@scout/spel-blackjack/kontrakt/lage';
import type { Lagesram } from '../anslutning.ts';

export const BORD = 'provbordet';
export const JAG = 'spelare-jag';
export const ANNAN = 'spelare-annan';
export const RUNDA = 'runda-1';

type Overskrivning = Partial<Omit<Bordslage, 'me' | 'settings' | 'bets'>> & {
  me?: Partial<Bordslage['me']>;
  settings?: Partial<Bordslage['settings']>;
  /** Mina platser. Styr owners, me.seats, me.active och raden i players. Förval: inga, och då är spelaren inte aktiv. */
  mina?: readonly number[];
  /** En annan spelares platser. */
  andras?: readonly number[];
  /** Insatsen per plats. Det som inte skrivs är 0. */
  insatser?: Readonly<Record<number, Partial<Insats>>>;
  /** Min rad i players. */
  jag?: { ready?: boolean; leaving?: boolean };
};

/** Ett öppet insatsfönster där ingen har satsat, vid tiden 1 000. */
export function nyttLage({ me, settings, mina = [], andras = [], insatser = {}, jag, ...ovrigt }: Overskrivning = {}): Bordslage {
  const platser = [0, 1, 2, 3, 4, 5, 6];
  const spelare = [{ id: JAG, seats: mina, ready: false, leaving: false, online: true, ...jag }, { id: ANNAN, seats: andras, ready: false, leaving: false, online: true }];
  return {
    contract: 'blackjack-table/1', roomId: BORD, version: 1, configVersion: 1, windowId: 'fonster-1', phase: 'bets', roundId: null, turnSeq: 0,
    unopened: false, owners: platser.map((i) => (mina.includes(i) ? JAG : andras.includes(i) ? ANNAN : null)), seatGen: platser.map(() => 0),
    bets: platser.map((i) => ({ main: 0, pp: 0, tp: 0, ...insatser[i] })), deadline: null, actionDeadline: null, plan: null, round: null, shoe: null,
    presentationVer: 0, serverNow: 1_000, players: spelare.filter(({ seats }) => seats.length > 0), ...ovrigt,
    settings: {
      configVersion: 1, language: 'sv', betMs: 20_000, actionMs: 15_000, limits: { min: 500, max: 200_000, sideMax: 20_000 },
      chips: [500, 1_000, 2_500, 5_000, 10_000, 50_000], refill: 100_000, ...settings,
    },
    me: {
      id: JAG, seats: mina, memberGen: mina.length > 0 ? 1 : 0, active: mina.length > 0, available: 100_000, currency: 'SEK', pausedUntil: null,
      insuranceDue: false, lastSettlement: null, ...me,
    },
  };
}

/** Kort i ordning. shoeDraw räknas upp från forsta. */
export const korten = (valorer: readonly Valor[], forsta = 2): Kort[] => valorer.map((r, i) => ({ r, s: '♠', shoeDraw: forsta + i }));

export const nyHand = (box: number, over: Partial<Bordshand> = {}): Bordshand => ({
  box, splitFrom: null, stake: 2_500, pp: 0, tp: 0, cards: korten(['10', '9']), done: false, doubled: false, insured: 0, result: null,
  sideReturn: 0, sideLabels: [], handNr: 1, ...over,
});

/** En runda där första handen är i tur. */
export const nyRunda = (hands: readonly Bordshand[], over: Partial<Bordsrunda> = {}): Bordsrunda => ({
  boxes: hands.filter(({ handNr }) => handNr === 1), hands, dealer: korten(['10'], 4), phase: 'decisions', active: 0, holeDraw: 7,
  legalActions: ['hit', 'stand'], ...over,
});

/** Ett läge mitt i en runda: turen öppnar vid 5 000 och stänger vid 20 000. */
export const rundlage = (hands: readonly Bordshand[], { runda, ...over }: Overskrivning & { runda?: Partial<Bordsrunda> } = {}): Bordslage =>
  nyttLage({
    phase: 'round', roundId: RUNDA, turnSeq: 1, round: nyRunda(hands, runda), plan: { id: 'plan-1', startAt: 0, endAt: 5_000, turnAt: 5_000 },
    actionDeadline: 20_000, ...over,
  });

/** Ett avgjort läge. Utfallet får synas från 5 000. */
export const avgjortLage = (hands: readonly Bordshand[], { runda, ...over }: Overskrivning & { runda?: Partial<Bordsrunda> } = {}): Bordslage =>
  rundlage(hands, { phase: 'settled', actionDeadline: null, runda: { phase: 'settled', legalActions: [], dealer: korten(['10', '9'], 6), ...runda }, ...over });

export const nyPresentation = (events: readonly Handelse[], over: Partial<Presentation> = {}): Presentation => ({
  roomId: BORD, ver: 1, kind: 'plan', windowId: 'fonster-1', configVersion: 1, startAt: 0, endAt: 5_000, events, ...over,
});

/** Ett kort till en spelare, eller till dealern när box är null. dolt ger det med baksidan upp. */
export const giv = (shoeDraw: number, box: number | null = 3, dolt = false): Handelse => ({
  type: 'deal', to: box === null ? 'dealer' : 'player', box, handIndex: box === null ? null : 0, handNr: box === null ? null : 1,
  card: dolt ? null : { r: '8', s: '♥' }, faceDown: dolt, shoeDraw,
});
export const vandning = (shoeDraw: number): Handelse => ({ type: 'reveal', to: 'dealer', card: { r: '9', s: '♦' }, shoeDraw });

/** En ram från anslutningen, mottagen utan fördröjning. Presentationen är med när läget säger dess nummer. */
export const nyRam = (lage: Bordslage, presentation: Presentation | null = null, over: Partial<Lagesram> = {}): Lagesram => ({
  lage: { ...lage, presentationVer: presentation?.ver ?? lage.presentationVer }, presentation, ny: presentation !== null, forsta: false,
  mottaget: lage.serverNow, ...over,
});
