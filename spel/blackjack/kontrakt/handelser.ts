// Det som har hänt vid bordet, i den ordning dealern visar det.
// Räknas bara ur de två vyerna som sparades före och efter steget, så att ett fel här aldrig når rundan.
import { arBlackjack, handsumma } from './hand.ts';
import { type Atgard, type Bordshand, type Bordsrunda, type Bordsvy, type HandNr, type Kort, lasare } from './lage.ts';

export type Handelse =
  /** card är null när kortet ligger med baksidan upp. */
  | {
      type: 'deal'; to: 'player' | 'dealer'; box: number | null; handIndex: number | null; handNr: HandNr | null;
      card: Kort | null; faceDown: boolean; shoeDraw: number;
    }
  /** Kommer en gång, efter kortet som utlöste den och före dealerns extrakort. */
  | { type: 'reveal'; to: 'dealer'; card: Kort; shoeDraw: number }
  | {
      type: 'settle'; dealerTotal: number; dealerBlackjack: boolean;
      hands: readonly { box: number; handIndex: number; handNr: HandNr; stake: number; returned: number; outcome: string }[];
    }
  | { type: 'turn'; box: number; handIndex: number; handNr: HandNr; legalActions: readonly Atgard[] }
  | { type: 'split'; box: number; handNr: HandNr; nyttHandNr: HandNr; insats: number }
  | { type: 'double'; box: number; handNr: HandNr; insats: number }
  /** erbjuden har box null. svar och avgjord har en box var. */
  | {
      type: 'insurance'; steg: 'erbjuden' | 'svar' | 'avgjord'; box: number | null; tagen: boolean | null;
      insats: number | null; ater: number | null;
    }
  /** Säger bara om dealern har blackjack, aldrig vilket kort. */
  | { type: 'peek'; dealerBlackjack: boolean }
  | { type: 'idle' };

export type Presentation = {
  roomId: string; ver: number; kind: 'plan' | 'collect' | 'window'; windowId: string;
  configVersion: number; startAt: number; endAt: number; events: readonly Handelse[];
};

type Kortgiv = Extract<Handelse, { type: 'deal' }>;

const summa = (kort: readonly Kort[]): number => handsumma(kort).total;
const vardTio = (kort: Kort): boolean => summa([kort]) === 10;
const oppetKort = ({ r, s }: Kort): Kort => ({ r, s });

/** ater är det handen fick tillbaka, insatsen inräknad. Två kort som blir 21 efter en delning är ingen blackjack. */
function utfall(hand: Bordshand, ater: number): 'lose' | 'push' | 'win' | 'blackjack' {
  if (hand.busted || ater <= 0) return 'lose';
  if (ater <= hand.stake) return 'push';
  return hand.splitFrom === null && arBlackjack(hand.cards) ? 'blackjack' : 'win';
}
/** Försäkringen betalar 2:1, så den ger tillbaka tre gånger sitt belopp när dealern har blackjack. */
const forsakringAter = (hand: Bordshand, dealerBlackjack: boolean): number => (dealerBlackjack ? hand.insured * 3 : 0);

/**
 * Tar hela vyn med handNr satt, inte bara rundan. Ett fönster räknas ur null och null. Räknar aldrig fram ett handNr.
 *
 * Ordningen: delningen eller dubblingen, korten i den ordning de drogs, försäkringen, dealerns titt, det dolda kortet,
 * dealerns extrakort, resultatet och sist vems tur det är.
 * insats i split och double är det som lades till. avgjord kommer bara för en plats som tog försäkringen.
 */
export function presentationEvents(
  fore: Bordsvy | null, efter: Bordsvy | null, op: string, extra: { action?: Atgard } = {},
): readonly Handelse[] {
  if (op === 'collect') return [{ type: 'idle' }];
  const runda = efter?.round;
  if (!runda) return [];
  const innan = fore?.round ?? null;
  const { holeDraw, dealer } = runda;
  const dealerBlackjack = arBlackjack(dealer);
  const avgjord = runda.phase === 'settled' && innan?.phase !== 'settled';
  const svarat = innan?.phase === 'insurance' && runda.phase !== 'insurance';
  const ut: Handelse[] = [];

  const iTur = innan?.hands[innan.active];
  if (op === 'act' && iTur) {
    const { box, handNr, stake: insats } = iTur;
    if (extra.action === 'double') ut.push({ type: 'double', box, handNr, insats });
    const ny = runda.hands.find((h) => h.box === box && !innan.hands.some((f) => f.box === box && f.handNr === h.handNr));
    if (extra.action === 'split' && ny) ut.push({ type: 'split', box, handNr, nyttHandNr: ny.handNr, insats });
  }

  const lagda = new Set([...(innan?.hands.flatMap((h) => h.cards) ?? []), ...(innan?.dealer ?? [])].map((k) => k.shoeDraw));
  const nytt = (kort: Kort): boolean => !lagda.has(kort.shoeDraw);
  const tillDealern = (card: Kort | null, shoeDraw: number): Kortgiv =>
    ({ type: 'deal', to: 'dealer', box: null, handIndex: null, handNr: null, card, faceDown: card === null, shoeDraw });
  const givna: Kortgiv[] = runda.hands.flatMap((hand, handIndex) => hand.cards.filter(nytt).map((kort): Kortgiv => ({
    type: 'deal', to: 'player', box: hand.box, handIndex, handNr: hand.handNr, card: oppetKort(kort), faceDown: false, shoeDraw: kort.shoeDraw!,
  })));
  // Det dolda kortet ges med baksidan upp och vänds sedan. Det ges aldrig öppet, vad vyn än bär.
  for (const kort of dealer) if (nytt(kort) && kort.shoeDraw !== holeDraw) givna.push(tillDealern(oppetKort(kort), kort.shoeDraw!));
  if (op === 'start' && holeDraw !== undefined) givna.push(tillDealern(null, holeDraw));
  givna.sort((a, b) => a.shoeDraw - b.shoeDraw);
  const arExtrakort = (h: Kortgiv): boolean => h.to === 'dealer' && holeDraw !== undefined && h.shoeDraw > holeDraw;
  ut.push(...givna.filter((h) => !arExtrakort(h)));

  if (runda.phase === 'insurance' && innan?.phase !== 'insurance') {
    ut.push({ type: 'insurance', steg: 'erbjuden', box: null, tagen: null, insats: null, ater: null });
  }
  if (svarat) {
    for (const { box, insured } of runda.hands) {
      ut.push({ type: 'insurance', steg: 'svar', box, tagen: insured > 0, insats: insured > 0 ? insured : null, ater: null });
    }
  }
  // Med ess tittar dealern först när försäkringen är besvarad.
  if (svarat || (op === 'start' && dealer[0] && vardTio(dealer[0]))) ut.push({ type: 'peek', dealerBlackjack });
  const forsakringar = !svarat ? [] : runda.hands.filter((h) => h.insured > 0).map((h): Handelse =>
    ({ type: 'insurance', steg: 'avgjord', box: h.box, tagen: true, insats: h.insured, ater: forsakringAter(h, dealerBlackjack) }));
  // En förlorad försäkring tas in efter titten. En vunnen betalas när kortet syns.
  if (!dealerBlackjack) ut.push(...forsakringar);
  const dolt = avgjord ? dealer.find((k) => k.shoeDraw === holeDraw && nytt(k)) : undefined;
  if (dolt) ut.push({ type: 'reveal', to: 'dealer', card: oppetKort(dolt), shoeDraw: dolt.shoeDraw! });
  if (dealerBlackjack) ut.push(...forsakringar);
  ut.push(...givna.filter(arExtrakort));

  if (avgjord) {
    const hands = runda.hands.map((h, handIndex) => ({
      box: h.box, handIndex, handNr: h.handNr, stake: h.stake, returned: h.result ?? 0, outcome: utfall(h, h.result ?? 0),
    }));
    ut.push({ type: 'settle', dealerTotal: summa(dealer), dealerBlackjack, hands: hands.filter((h) => h.stake > 0) });
  }
  const nasta = runda.phase === 'decisions' ? runda.hands[runda.active] : undefined;
  if (nasta) ut.push({ type: 'turn', box: nasta.box, handIndex: runda.active, handNr: nasta.handNr, legalActions: runda.legalActions });
  return ut;
}

/**
 * Ett ord för hela bordet, och null hellre än ett ord som är falskt för de flesta händerna.
 * En hand över 21 var förlorad redan när kortet kom och räknas inte med, utom när alla är det. I den här ordningen:
 * 1. Dealerns eget utfall: dealerblackjack när ingen fick tillbaka insatsen på en egen blackjack, och dealerbust när
 *    ingen spelare sprack.
 * 2. Det som mer än hälften av händerna fick. Blackjack räknas som vinst och nämns när någon har det.
 * Försäkringen räknas inte: den som förlorade handen men fick försäkringen har inte vunnit.
 */
export function settlementLine(
  runda: Bordsrunda | null,
): 'lose' | 'dealerblackjack' | 'dealerbust' | 'blackjack' | 'win' | 'push' | null {
  const hander = (runda?.hands ?? []).filter((h) => h.stake > 0);
  if (!runda || hander.length === 0) return null;
  const kvar = hander.filter((h) => !h.busted && summa(h.cards) <= 21);
  if (kvar.length === 0) return 'lose';
  const dealerBlackjack = arBlackjack(runda.dealer);
  const alla = kvar.map((h) => utfall(h, (h.result ?? 0) - forsakringAter(h, dealerBlackjack)));
  const antal = (...ord: readonly string[]): number => alla.filter((u) => ord.includes(u)).length;
  const vinster = antal('win', 'blackjack');
  if (dealerBlackjack && antal('push') === 0) return 'dealerblackjack';
  if (summa(runda.dealer) > 21 && kvar.length === hander.length && vinster === alla.length) return 'dealerbust';
  if (vinster * 2 > alla.length) return antal('blackjack') > 0 ? 'blackjack' : 'win';
  for (const ord of ['push', 'lose'] as const) if (antal(ord) * 2 > alla.length) return ord;
  return null;
}

// Urvalet --------------------------------------------------------------------------------------------------------

const { fel, ett, post, id, ja, tal, kanske, lista, plats, handNr, handIndex, valor, farg, atgard } = lasare('lage_ogiltigt');
const FLEST_HANDELSER = 128;
const slaget = ett<Presentation['kind']>('plan', 'collect', 'window');
const typen = ett<Handelse['type']>('deal', 'reveal', 'settle', 'turn', 'split', 'double', 'insurance', 'peek', 'idle');
const till = ett('player', 'dealer');
const steget = ett('erbjuden', 'svar', 'avgjord');
const belopp = (varde: unknown): number => tal(varde);

function kortet(varde: unknown): Kort {
  const { r, s } = post(varde);
  return { r: valor(r), s: farg(s) };
}
/** null för resultatet: pengarna är inte bokförda när rörelsen börjar. */
function synligHandelse(varde: unknown): Handelse | null {
  const h = post(varde);
  const type = typen(h.type);
  switch (type) {
    case 'deal': {
      const card = kanske(h.card, kortet);
      const faceDown = ja(h.faceDown);
      if (faceDown !== (card === null)) fel();
      return {
        type, to: till(h.to), box: kanske(h.box, plats), handIndex: kanske(h.handIndex, handIndex), handNr: kanske(h.handNr, handNr),
        card, faceDown, shoeDraw: tal(h.shoeDraw, 1),
      };
    }
    case 'reveal':
      return h.to === 'dealer' ? { type, to: 'dealer', card: kortet(h.card), shoeDraw: tal(h.shoeDraw, 1) } : fel();
    case 'settle':
      return null;
    case 'turn':
      return { type, box: plats(h.box), handIndex: handIndex(h.handIndex), handNr: handNr(h.handNr), legalActions: lista(h.legalActions, atgard, 4) };
    case 'split':
      return { type, box: plats(h.box), handNr: handNr(h.handNr), nyttHandNr: handNr(h.nyttHandNr), insats: tal(h.insats) };
    case 'double':
      return { type, box: plats(h.box), handNr: handNr(h.handNr), insats: tal(h.insats) };
    case 'insurance':
      return { type, steg: steget(h.steg), box: kanske(h.box, plats), tagen: kanske(h.tagen, ja), insats: kanske(h.insats, belopp), ater: null };
    case 'peek':
      return { type, dealerBlackjack: ja(h.dealerBlackjack) };
    case 'idle':
      return { type };
  }
}

/**
 * null för null. Bara fälten i listan, och bara för det bordet. Resultatet och försäkringens belopp tillbaka följer aldrig
 * med: klienten läser det ur me.lastSettlement i läget när phase är 'settled'. Då är pengarna bokförda och round är null.
 * Det vända kortet och dealerns extrakort står kvar, för rörelsen behöver dem, och de säger kort, inte belopp.
 * Urvalet av ett urval är samma värde.
 */
export function synligPresentation(ratt: unknown, bordId: string): Presentation | null {
  if (ratt === null) return null;
  const p = post(ratt);
  if (p.roomId !== bordId) fel();
  const [startAt, endAt] = [tal(p.startAt), tal(p.endAt)];
  if (endAt < startAt) fel();
  return {
    roomId: id(p.roomId), ver: tal(p.ver), kind: slaget(p.kind), windowId: id(p.windowId), configVersion: tal(p.configVersion), startAt, endAt,
    events: lista(p.events, synligHandelse, FLEST_HANDELSER).filter((h) => h !== null),
  };
}
