// Det som räknas som kärnans beteende när ett utfall jämförs med facit: kort, val, utfall och effekter på plånboken.
// Filen väljer fält ett och ett och läser inga regler. Loggar, texter, extra fält och nycklarnas ordning är inte beteende.
// Här ligger också gränserna som facit spelades med, och det som plockar ut kärnans händelser.
import assert from 'node:assert/strict';
import type { Atgard, Fas, Hand, Kort, Sidoresultat } from '../kontrakt/lage.ts';
import type { Handelse, Kommando, Spelinstallning, Utfall } from '../karna/regler.ts';
import type { Skobevis } from '../karna/skobevis.ts';

/** Den gamla kärnans förval. Kärnan har inget eget längre, så varje prov skickar gränserna. */
export const FACITGRANSER: Spelinstallning = { limits: { min: 5, max: 2000, sideMax: 2000 } };

export type Steghandelse = Extract<Handelse, { type: `engine.${Kommando['op']}` }>;
export const isEngine = (e: Handelse): e is Steghandelse => e.type.startsWith('engine.');
export function openedPayload(e: Handelse | undefined) {
  assert.ok(e?.type === 'shoe.opened');
  return e.payload;
}
export function closedProof(e: Handelse | undefined): Skobevis {
  assert.ok(e?.type === 'shoe.closed');
  return e.payload.proof;
}

type Rund = {
  phase: Fas; active: number; boxes: Hand[]; hands: Hand[]; dealer: Kort[];
  holeCard?: Kort; holeDraw?: number; legalActions?: Atgard[];
};

const card = (c: Kort | undefined) => c == null ? null : { rank: c.r, suit: c.s, serial: c.serial, draw: c.shoeDraw ?? null };
const sideBet = (s: Sidoresultat | undefined) => s == null ? null : { stake: s.stake, returned: s.returned, profit: s.profit, draws: s.draws };
const hand = (h: Hand) => ({
  box: h.box, splitFrom: h.splitFrom, stake: h.stake, pp: h.pp, tp: h.tp,
  cards: h.cards.map(card), done: h.done, doubled: h.doubled, busted: h.busted === true,
  insured: h.insured, result: h.result, sideReturn: h.sideReturn,
  sideResults: { pp: sideBet(h.sideResults?.pp), tp: sideBet(h.sideResults?.tp) },
});
const round = (r: Rund | null) => r == null ? null : ({
  phase: r.phase, active: r.active, boxes: r.boxes.map(hand), hands: r.hands.map(hand),
  dealer: r.dealer.map(card), holeCard: card(r.holeCard), holeDraw: r.holeDraw ?? null,
  legalActions: r.legalActions == null ? null : [...r.legalActions].sort(),
});

export function behaviorObservation({ state, view }: Pick<Utfall, 'state' | 'view'>) {
  const shoe = state.shoe!;
  return {
    round: round(state.round), visibleRound: round(view.round), paid: state.paid,
    shoe: { cards: shoe.cards.map(card), dealt: shoe.dealt, cutReached: shoe.cutReached },
  };
}

export function moneyObservation({ effects }: Pick<Utfall, 'effects'>) {
  // Varje mottagare och källa är med, inte bara bordets netto: en utbetalning som byter plats kan lämna summan orörd.
  return effects.map((e) => ({
    kind: e.kind, direction: e.direction, source: 'source' in e ? e.source : null,
    box: e.box, hand: 'hand' in e ? e.hand : null, amount: e.amount,
  }));
}
