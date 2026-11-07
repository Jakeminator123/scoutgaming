import {handValue} from './blackjack.mjs';
// Presentation only: consume server-issued returns, never calculate payouts.
// Adapted from Kevin's positive-profit feedback at f15b2af.
// A side bet's result waits for the cards it was read from (Kevin's win-feedback.js visibleSideResults): the box's
// first two cards and, for 21+3, the dealer's up card. shown(draw) tells whether a shoe draw is on the felt; without it
// the caller has already waited. The server's sideResults name their draws; a native hand without them uses its cards.
export function sideCardsShown(hand, shown, upDraw) {
  if (typeof shown !== 'function') return true;
  const named = Object.values(hand.sideResults ?? {}).flatMap(row => row?.draws ?? []);
  const draws = named.length ? named : [...(hand.cards ?? []).slice(0, 2).map(card => card?.shoeDraw), ...(hand.tp > 0 ? [upDraw] : [])];
  return draws.length > 0 && draws.every(draw => Number.isFinite(draw) && shown(draw));
}
export function sideBetWin(hand, { shown, upDraw } = {}) {
  if (!sideCardsShown(hand, shown, upDraw)) return null;
  const staked = hand.pp + hand.tp;
  const profit = hand.sideReturn - staked;
  return staked > 0 && profit > 0 ? { profit } : null;
}

export function roundWin(hands) {
  const profit = hands.reduce((sum, hand) => sum + hand.result + hand.sideReturn
    - hand.stake - hand.pp - hand.tp - (hand.insured ?? 0), 0);
  if (!(profit > 0)) return null;
  const blackjack = hands.some(hand => hand.splitFrom === null && hand.cards.length === 2
    && hand.cards.some(card => card.r === 'A')
    && hand.cards.some(card => ['10', 'J', 'Q', 'K'].includes(card.r))
    && hand.result > hand.stake + (hand.insured ?? 0));
  return { profit, blackjack };
}

// The solo settlement line (docs/games/SIGNALER.md#resultatrepliken). The player's net result decides, side bets and
// insurance included. A dealer's blackjack is not announced when a hand pushes on its own blackjack. When every hand
// busted, lose is said unless a bust line was heard this round: lose is bust's reserve in a bank of ten lines, said
// here because the dealer then stands on the hand without drawing; a round whose side bets still won stays silent.
export function announceRound({live,dealer,anyPush,anyLose,voice,sfx,bjFlash,bustHeard=false}) {
  const win=roundWin(live);
  const dealerTotal = handValue(dealer).total;
  const dealerBJ = dealer.length === 2 && dealerTotal === 21;
  const allBusted = live.length > 0 && live.every(h => h.busted || handValue(h.cards).total > 21);
  const pushedOnDealerBJ = dealerBJ && live.some(h => h.splitFrom === null && h.cards.length === 2 && handValue(h.cards).total === 21);
  if (dealerBJ && !pushedOnDealerBJ) voice.say('dealerblackjack', { force: true });
  else if (win?.blackjack) { sfx.play('bigwin'); bjFlash('BLACKJACK'); voice.say('blackjack', { force: true }); }
  else if (allBusted) { if (!bustHeard && !win) voice.say('lose', { force: true }); /* never celebrate a dealer bust the player didn't beat */ }
  else if (dealerTotal > 21 && win) { sfx.play('win'); voice.say('dealerbust', { force: true }); }
  else if (win) { sfx.play('win'); voice.say('win', { force: true }); }
  else if (anyPush && !anyLose) voice.say('push', { force: true });
  else voice.say('lose', { force: true });
}
