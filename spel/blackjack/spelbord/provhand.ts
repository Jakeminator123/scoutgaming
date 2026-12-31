// Dörren @scout/spel-blackjack/spelbord/provhand: tolv fasta händer genom de riktiga reglerna, ett steg i taget. För studion och
// provsidan, som då varken når koordinatorn eller planboken. Inga pengar, ingen databas, ingen slump och ingen klocka.
//
// Svaret byggs bara av synligtLage och synligPresentation, som för en spelare. Dealerns dolda kort finns därför inte i något svar
// före steget där det vänds. Alla händer har samma id:n, så inget i ett svar säger vilken hand det är.
import { type Handelse, type Presentation, presentationEvents, synligPresentation } from '../kontrakt/handelser.ts';
import { ROOM_LIMIT_PRESETS, spelgranser } from '../kontrakt/granser.ts';
import { type Atgard, type Bordslage, type Bordsvy, type Farg, type HandNr, type Insats, type Kort, synligtLage, type Valor } from '../kontrakt/lage.ts';
import { RORELSETIDER, ROOM_GAME_TIMERS } from '../kontrakt/tider.ts';
import { type Kortkalla, Round } from '../karna/runda.ts';
import { avrakningsrader } from './avrakning.ts';

/** ja och nej är svaret på försäkringen, för alla platser. */
type Drag = Atgard | 'ja' | 'nej';
type Provhand = {
  readonly id: string; readonly namn: string;
  /** Platserna 1 till 7 med en insats. Plats 1 är närmast skon, så den lägsta får kort först. */
  readonly platser: readonly number[];
  /** Korten i den ordning de dras. Det dolda är det sista i given, det enda klöver, och ingen annan har dess valör. */
  readonly kort: string;
  readonly drag: readonly Drag[];
};

const HANDER: readonly Provhand[] = [
  { id: 'vinst', namn: 'Vanlig vinst', platser: [4], kort: '10♠ 7♥ 5♦ K♣ 4♦', drag: ['hit', 'stand'] },
  { id: 'extrakort', namn: 'Dealern tar tre kort till', platser: [3], kort: '10♠ 5♥ 8♦ 2♣ 3♦ 4♠ 6♥', drag: ['stand'] },
  { id: 'blackjack', namn: 'Blackjack', platser: [2, 5], kort: '10♠ A♠ 9♥ 6♦ K♦ 8♣ 3♦', drag: ['hit', 'stand'] },
  { id: 'dubbling', namn: 'Dubbling', platser: [6], kort: '6♠ 6♥ 5♦ 9♣ 10♥ 10♦', drag: ['double'] },
  { id: 'delning', namn: 'Delning', platser: [3], kort: '8♠ 6♥ 8♦ K♣ 3♥ 10♠ 9♦ 2♦', drag: ['split', 'stand', 'hit', 'stand'] },
  {
    id: 'grannar', namn: 'Två grannar delar till fyra', platser: [3, 4],
    kort: '8♠ 9♠ 7♦ 8♥ 9♥ K♣ 8♦ 8♠ 3♦ 10♥ 10♦ 2♥ 9♦ 10♠ 9♦ 9♠ 2♦ 8♦ 7♥ 10♥ 3♥ 6♠',
    drag: [
      'split', 'split', 'stand', 'hit', 'split', 'stand', 'hit', 'stand',
      'split', 'split', 'stand', 'hit', 'stand', 'split', 'hit', 'stand', 'stand',
    ],
  },
  { id: 'forsakring-ja', namn: 'Försäkring, och dealern har blackjack', platser: [5], kort: '10♠ A♥ 9♦ K♣', drag: ['ja'] },
  { id: 'forsakring-nej', namn: 'Ingen försäkring', platser: [1], kort: '10♠ A♥ 10♦ 7♣', drag: ['nej', 'stand'] },
  { id: 'dealerns-blackjack', namn: 'Dealern har blackjack', platser: [2], kort: '10♠ K♥ 9♦ A♣', drag: [] },
  { id: 'sju-kort', namn: 'Sju kort på handen', platser: [6], kort: '2♠ 10♥ 2♦ 9♣ 2♥ 3♠ 3♥ 3♦ 4♠', drag: ['hit', 'hit', 'hit', 'hit', 'hit', 'stand'] },
  {
    id: 'fullt-bord', namn: 'Fullt bord', platser: [1, 2, 3, 4, 5, 6, 7],
    kort: '10♠ 9♠ 8♠ 7♠ 6♠ 5♠ 4♠ 5♥ 10♥ 8♦ 9♥ 10♦ 10♠ 6♥ 7♥ J♣ 10♥ 9♦ 4♦',
    drag: ['stand', 'stand', 'stand', 'stand', 'stand', 'hit', 'double'],
  },
  // Som den första, men med ett annat dolt kort. Fram till vändningen är svaren lika, tecken för tecken.
  { id: 'annat-dolt-kort', namn: 'Samma hand, ett annat dolt kort', platser: [4], kort: '10♠ 7♥ 5♦ 8♣ 4♦ 5♥', drag: ['hit', 'stand'] },
];

/** Given, varje drag, avräkningen och nästa insatsfönster. */
const antalSteg = ({ drag }: Provhand): number => drag.length + 3;

/** Händerna som går att spela. Stegen räknas från 1: först given, sist avräkningen och insatsfönstret där korten samlas in. */
export const PROVHANDER: readonly { readonly id: string; readonly namn: string; readonly antalSteg: number }[] =
  HANDER.map((hand) => ({ id: hand.id, namn: hand.namn, antalSteg: antalSteg(hand) }));

const BORD = 'provbordet';
const SPELARE = 'provspelaren';
const RUNDA = 'provrundan';
const NIVA = 'casual';
const { minMinor, maxMinor, sidoMaxMinor, markerMinor, pafyllningMinor } = spelgranser(NIVA);
/** 50 marker på varje plats, i ören. Försäkringen, halva insatsen, är då hela ören. */
const INSATS = 50 * (minMinor / ROOM_LIMIT_PRESETS[NIVA].min);
/** Ett påhittat saldo som aldrig ändras: provhanden har inga pengar. */
const SALDO = 100_000;
/** Ruta 6 i läget är plats 1, som i klienten. */
const rutan = (plats: number): number => 7 - plats;
/** Skons första kort bränns, så det första kortet i given är nummer två. */
const FORSTA_DRAGET = 2;

/** Korten ur listan i tur och ordning, med sina nummer i skon. */
function kalla(kort: string): Kortkalla & { dragna(): number } {
  const lista = kort.split(' ').map((ett, i): Kort => ({ r: ett.slice(0, -1) as Valor, s: ett.slice(-1) as Farg, shoeDraw: FORSTA_DRAGET + i }));
  let nasta = 0;
  return {
    draw() {
      const ett = lista[nasta++];
      if (!ett) throw new Error('Provhanden har för få kort.');
      return ett;
    },
    dragna: () => nasta,
  };
}

type Lage = { readonly vy: Bordsvy; readonly handNr: readonly HandNr[] };
/** Det som får lämna rundan: aldrig holeCard, korten som är kvar eller rundans egen logg. En egen kopia, för rundan ändras på plats. */
function vyn(runda: Round, handNr: readonly HandNr[], turnSeq: number): Bordsvy {
  const { boxes, hands, dealer, phase, active, holeCard } = runda;
  const round = {
    boxes: boxes.map((hand) => ({ ...hand, handNr: 1 })), hands: hands.map((hand, i) => ({ ...hand, handNr: handNr[i] })),
    dealer, phase, active, holeDraw: holeCard?.shoeDraw, legalActions: phase === 'decisions' ? runda.legal() : [],
  };
  return JSON.parse(JSON.stringify({ version: turnSeq, roundId: RUNDA, turnSeq, shoe: null, round })) as Bordsvy;
}

/** Den nya handen ligger direkt till höger om sin förälder och får platsens nästa nummer, som i koordinatorn. */
function efterDelning(handNr: readonly HandNr[], { hands, active }: Round): readonly HandNr[] {
  const paPlatsen = hands.filter(({ box }) => box === hands[active]!.box).length;
  return handNr.toSpliced(active + 1, 0, (paPlatsen + 1) as HandNr);
}

function utfor(runda: Round, drag: Drag): void {
  if (drag !== 'ja' && drag !== 'nej') return runda.act(drag);
  if (runda.phase !== 'insurance') throw new Error('Provhanden svarar på en försäkring som inte är erbjuden.');
  runda.resolveInsurance(runda.live().map(() => drag === 'ja'));
}

/** Rundan fram till steget: vyn före och efter, vad som hände, och hur många kort som drogs. */
function spela({ platser, kort, drag }: Provhand, steg: number): { fore: Bordsvy | null; efter: Bordsvy; handelser: readonly Handelse[]; dragna: number } {
  const kortkallan = kalla(kort);
  const runda = new Round(Array.from({ length: 7 }, (_, box) => (platser.map(rutan).includes(box) ? INSATS : 0)), kortkallan);
  runda.deal();
  let nu: Lage = { vy: vyn(runda, runda.live().map(() => 1), 1), handNr: runda.live().map(() => 1) };
  let svar = { fore: null as Bordsvy | null, efter: nu.vy, handelser: presentationEvents(null, nu.vy, 'start'), dragna: kortkallan.dragna() };
  for (const ett of drag.slice(0, steg - 1)) {
    const [fore, innan] = [nu.vy, kortkallan.dragna()];
    const handNr = ett === 'split' ? efterDelning(nu.handNr, runda) : nu.handNr;
    utfor(runda, ett);
    nu = { vy: vyn(runda, handNr, fore.turnSeq + 1), handNr };
    const forsakring = ett === 'ja' || ett === 'nej';
    const handelser = forsakring ? presentationEvents(fore, nu.vy, 'insurance') : presentationEvents(fore, nu.vy, 'act', { action: ett });
    svar = { fore, efter: nu.vy, handelser, dragna: kortkallan.dragna() - innan };
  }
  return svar;
}

/** Kvittot som spelaren får när rundan är avräknad. Beloppen är de som rundan redan har räknat fram. */
function kvittot({ round }: Bordsvy, agare: readonly (string | null)[]): Bordslage['me']['lastSettlement'] {
  if (round?.phase !== 'settled') throw new Error('Provhanden är inte färdigspelad.');
  const utbetalningar = round.hands.map(({ box, result, sideReturn }) => ({ box, amount: (result ?? 0) + sideReturn }));
  const [rad] = avrakningsrader({ hander: round.hands, agare, utbetalningar });
  return rad ? { roundId: RUNDA, insats: rad.insats, ater: rad.ater, hands: rad.hander, dealer: round.dealer } : null;
}

const tidenFor = (dragna: number): number => RORELSETIDER.leadMs + dragna * RORELSETIDER.cardMs;

/**
 * Läget och presentationen efter ett steg, som en spelare med alla platserna hade fått dem. startAt är när steget börjar, på
 * serverns klocka. Kastar RangeError för ett okänt id eller steg.
 */
export function provhand({ id, steg, startAt }: { id: string; steg: number; startAt: number }): { lage: Bordslage; presentation: Presentation } {
  const hand = HANDER.find((en) => en.id === id);
  if (!hand) throw new RangeError('Provhanden finns inte.');
  if (!Number.isInteger(steg) || steg < 1 || steg > antalSteg(hand)) throw new RangeError('Provhanden har inte det steget.');
  const { efter, handelser, dragna } = spela(hand, steg);
  const kvar = antalSteg(hand) - steg;
  const phase = kvar === 0 ? 'bets' : kvar === 1 ? 'settled' : 'round';
  const [spelas, fas] = [phase === 'round', efter.round!.phase];
  const vantar = spelas && (fas === 'decisions' || fas === 'insurance');
  const seats = hand.platser.map(rutan).sort((a, b) => a - b);
  const owners = Array.from({ length: 7 }, (_, box) => (seats.includes(box) ? SPELARE : null));
  const windowId = kvar === 0 ? 'provfonster-2' : 'provfonster-1';
  // Avräkningen kommer när det sista dragets kort ligger, så den planen är då precis slut.
  const borjan = spelas ? startAt : Math.max(0, startAt - tidenFor(dragna));
  const slutet = spelas ? startAt + tidenFor(dragna) : startAt;
  const insats = (box: number): Insats => ({ main: phase !== 'bets' && seats.includes(box) ? INSATS : 0, pp: 0, tp: 0 });
  const ratt = {
    contract: 'blackjack-table/1', roomId: BORD, version: steg, configVersion: 1, windowId, phase, roundId: RUNDA, turnSeq: efter.turnSeq,
    unopened: false, owners, seatGen: owners.map(() => 1), bets: owners.map((_, box) => insats(box)),
    deadline: null, actionDeadline: vantar ? slutet + ROOM_GAME_TIMERS.actionMs : null,
    plan: phase === 'bets' ? null : { id: `plan-${efter.turnSeq}`, startAt: borjan, endAt: slutet, turnAt: slutet },
    round: spelas ? efter.round : null, shoe: null, presentationVer: steg, serverNow: startAt,
    players: [{ id: SPELARE, seats, ready: false, leaving: false, online: true }],
    settings: {
      configVersion: 1, language: 'sv', betMs: ROOM_GAME_TIMERS.betMs, actionMs: ROOM_GAME_TIMERS.actionMs,
      limits: { min: minMinor, max: maxMinor, sideMax: sidoMaxMinor }, chips: markerMinor, refill: pafyllningMinor,
    },
    me: {
      id: SPELARE, seats, memberGen: 1, active: true, available: SALDO, currency: 'SEK', pausedUntil: null, insuranceDue: vantar && fas === 'insurance',
      lastSettlement: spelas ? null : kvittot(efter, owners),
    },
  };
  const presentation = {
    roomId: BORD, ver: steg, kind: phase === 'bets' ? 'window' : spelas ? 'plan' : 'collect', windowId, configVersion: 1, startAt, endAt: slutet,
    events: phase === 'bets' ? presentationEvents(null, null, 'collect') : spelas ? handelser : [],
  };
  return { lage: synligtLage(ratt, { bordId: BORD, spelareId: SPELARE }), presentation: synligPresentation(presentation, BORD)! };
}
