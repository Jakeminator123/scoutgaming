import test from 'node:test';
import assert from 'node:assert/strict';
import { sideBetWin, sideCardsShown, roundWin, announceRound } from '../../services/game/public/blackjack-feedback.mjs';

const hand = overrides => ({ stake: 10, result: 20, pp: 0, tp: 0, sideReturn: 0,
  insured: 0, splitFrom: null, cards: [{ r: '10' }, { r: '9' }], ...overrides });

// Exercise the same announcement controller used after server settlement.
function announce(hands, dealer = [{r:'10'}, {r:'8'}], bustHeard = false) {
  const speech = [], sounds = [], flashes = [];
  const net = h => h.result + h.sideReturn - h.stake - h.pp - h.tp - (h.insured ?? 0);
  announceRound({
    live: hands, dealer,
    anyPush: hands.some(h => net(h) === 0), anyLose: hands.some(h => net(h) < 0),
    voice: {say: line => speech.push(line)}, sfx: {play: sound => sounds.push(sound)}, bjFlash: value => flashes.push(value), bustHeard,
  });
  return {speech, sounds, flashes};
}

test('actual settlement audio and speech never celebrate a net-losing multi-box or side-bet round', () => {
  const before = [hand({cards:[{r:'A'},{r:'K'}],result:25}), hand({stake:100,result:0})];
  const snapshot = structuredClone(before);
  for (const hands of [before, [hand({pp:20})], [hand(), hand({result:0,insured:5})]]) {
    for (const dealer of [[{r:'10'},{r:'8'}], [{r:'10'},{r:'8'},{r:'5'}]])
      assert.deepEqual(announce(hands,dealer), {speech:['lose'], sounds:[], flashes:[]});
  }
  assert.deepEqual(before, snapshot, 'announcements never change the server settlement');
  assert.deepEqual(announce([hand({cards:[{r:'A'},{r:'K'}],result:25})]),
    {speech:['blackjack'], sounds:['bigwin'], flashes:['BLACKJACK']});
});

test('a returned stake, a loss, and mixed boxes with no net profit do not celebrate', () => {
  assert.equal(roundWin([hand({ result: 10 })]), null);
  assert.equal(roundWin([hand({ result: 0 })]), null);
  assert.equal(roundWin([hand(), hand({ result: 0 })]), null);
  assert.equal(roundWin([hand({ stake: 100, result: 0 }), hand()]), null);
  assert.equal(roundWin([]), null);
});

test('round feedback reports profit after all main, side and insurance stakes', () => {
  assert.deepEqual(roundWin([hand()]), { profit: 10, blackjack: false });
  assert.deepEqual(roundWin([hand({ stake: 20, result: 40, insured: 5 })]), { profit: 15, blackjack: false });
  // A winning main hand can still lose overall because of side bets.
  assert.equal(roundWin([hand({ pp: 10, tp: 5 })]), null);
  assert.deepEqual(roundWin([hand({ result: 0, pp: 5, sideReturn: 130 })]), { profit: 115, blackjack: false });
});

test('split hands account for each stake and carry side returns only on the original hand', () => {
  const hands = [hand({ splitFrom: 3, pp: 5, tp: 5, sideReturn: 130 }), hand({ splitFrom: 3, result: 0 })];
  const original = structuredClone(hands);
  assert.deepEqual(roundWin(hands), { profit: 120, blackjack: false });
  assert.deepEqual(hands, original, 'presentation must not change the server receipt');
});

test('natural blackjack is highlighted only when its own main return beats its stake', () => {
  const cards = [{ r: 'A' }, { r: 'K' }];
  assert.deepEqual(roundWin([hand({ cards, result: 25 })]), { profit: 15, blackjack: true });
  assert.deepEqual(roundWin([hand({ cards, splitFrom: 3 })]), { profit: 10, blackjack: false });
  assert.deepEqual(roundWin([hand({ cards, result: 10, pp: 5, sideReturn: 130 })]), { profit: 125, blackjack: false });
});

test('side notification subtracts both side stakes and suppresses zero or negative net returns', () => {
  assert.deepEqual(sideBetWin(hand({ pp: 5, sideReturn: 130 })), { profit: 125 });
  assert.deepEqual(sideBetWin(hand({ pp: 5, tp: 5, sideReturn: 130 })), { profit: 120 });
  assert.equal(sideBetWin(hand({ pp: 5, tp: 200, sideReturn: 130 })), null);
  assert.equal(sideBetWin(hand({ pp: 5, tp: 125, sideReturn: 130 })), null);
  assert.equal(sideBetWin(hand({ pp: 5 })), null);
  assert.equal(sideBetWin(hand()), null);
});

test('a side bet result waits for the cards it was read from (Kevin win-feedback.js visibleSideResults)', () => {
  const won = hand({ pp: 5, tp: 5, sideReturn: 35, cards: [{ r: '9', shoeDraw: 1 }, { r: '9', shoeDraw: 3 }] });
  const shown = draws => draw => draws.includes(draw);
  assert.deepEqual(sideBetWin(won), { profit: 25 }, 'a caller that already waited reads the result at once');
  assert.equal(sideBetWin(won, { shown: shown([1]), upDraw: 2 }), null, 'the second card is still in flight');
  assert.equal(sideBetWin(won, { shown: shown([1, 3]), upDraw: 2 }), null, '21+3 also waits for the dealer up card');
  assert.deepEqual(sideBetWin(won, { shown: shown([1, 2, 3]), upDraw: 2 }), { profit: 25 });
  // The server names the draws of each side result; those decide.
  const named = { ...won, sideResults: { pp: { stake: 5, returned: 35, draws: [1, 3] } } };
  assert.equal(sideCardsShown(named, shown([1, 3])), true);
  assert.equal(sideCardsShown(named, shown([1])), false);
});

// Solo reserves (docs/games/SIGNALER.md#resultatrepliken): a bank of ten lines has no bust, so a round where every
// hand busted ended in silence. lose is bust's reserve at settlement; a bust that was heard is not repeated.
test('solo: every hand busted says lose unless a bust line was heard, and side-bet profit stays silent', () => {
  const busted = hand({ result: 0, busted: true, cards: [{ r: '10' }, { r: '6' }, { r: '9' }] });
  assert.deepEqual(announce([busted]).speech, ['lose'], 'the bank had no bust: lose at settlement');
  assert.deepEqual(announce([busted, { ...busted, box: 4 }]).speech, ['lose']);
  assert.deepEqual(announce([busted], undefined, true).speech, [], 'bust was heard on the card');
  assert.deepEqual(announce([{ ...busted, pp: 5, sideReturn: 130 }]), { speech: [], sounds: [], flashes: [] }, 'a winning side bet is never followed by lose');
});

test('solo: the dealer blackjack line is not said when the player pushes on her own blackjack', () => {
  const dealerBJ = [{ r: 'A' }, { r: 'K' }];
  assert.deepEqual(announce([hand({ result: 0 })], dealerBJ).speech, ['dealerblackjack']);
  assert.deepEqual(announce([hand({ cards: [{ r: 'A' }, { r: 'Q' }], result: 10 })], dealerBJ).speech, ['push']);
  assert.deepEqual(announce([hand({ cards: [{ r: 'A' }, { r: 'Q' }], result: 10 }), hand({ result: 0 })], dealerBJ).speech, ['lose'], 'a push and a loss net to a loss');
});
