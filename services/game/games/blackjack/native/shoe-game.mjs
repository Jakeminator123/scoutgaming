// Native/partner table and Admin's rehearsal (Provspel): the server owns shoe, wallet
// delta and outcome. Hands follow the same rules as V3 (round.mjs). Every shuffle is one
// journaled packages/game-rng draw from the random port (../../secure-random.mjs in
// production); its receipt and recorded words stay with the shoe for replay, and the
// outcome log below makes them durable per round and per shoe.
import { Round as RuleRound, RANKS, SUITS } from '../round.mjs';
import { replayShuffle } from '../shoe-proof.mjs';
import { journaledDraw, rngReceipt, secureRandom } from '../../secure-random.mjs';
import { SHOE_RULES, SHOE_RESERVE_POLICY, roundCardReserve } from '../../../../../packages/shared/blackjack-shoe-rules.mjs';

// Native saved hands and API responses predate V3's per-side-bet audit details. The rules
// are RuleRound's; only that serialized shape differs. A shoe is always explicit.
export class NativeRound extends RuleRound {
  settleSideBets() {
    super.settleSideBets();
    for (const hand of this.live()) delete hand.sideResults;
  }
}

// The outcome log (docs/games/RNG.md#spelvägarna). command() returns these rows and every
// caller writes them to the ledger (transactions, amount 0, meta = JSON) in the same
// database transaction as the money and the table state:
// - blackjack_round when a round settles: its id, its shoe, that shoe's game-rng receipt,
//   every card it drew with its position in the shoe, and the hands and dealer cards;
// - blackjack_shoe when a shoe is replaced: the receipt and the recorded words. They stay
//   private while the shoe is open and become durable once nobody can draw from it again.
// replayShuffle(samples)[position - 1] is the card at that position, so a lab can replay
// every settled round from the ledger alone. A round's id is `<shoe id>:<first position>`:
// unique, since each shoe id is a fresh UUID, and readable from any view of the round.
export const OUTCOME_LOG = Object.freeze({ round: 'blackjack_round', shoe: 'blackjack_shoe', schema: 'native-blackjack-log/1' });
const shoeClosed = s => ({ type: OUTCOME_LOG.shoe, meta: { log: OUTCOME_LOG.schema, game: 'blackjack', shoeId: s.id,
  dealt: s.dealt, rng: s.rng ?? null, samples: s.samples ?? null } });
function roundSettled(g, r) {
  const cards = new Map();
  for (const card of [...r.hands.flatMap(hand => hand.cards), ...r.dealer, ...(r.holeCard ? [r.holeCard] : [])]) cards.set(card.shoeDraw, card);
  const draws = [...cards.values()].sort((a, b) => a.shoeDraw - b.shoeDraw).map(card => ({ position: card.shoeDraw, r: card.r, s: card.s }));
  const positions = list => list.map(card => card.shoeDraw);
  return { type: OUTCOME_LOG.round, meta: { log: OUTCOME_LOG.schema, game: 'blackjack', roundId: `${g.shoe.id}:${draws[0].position}`,
    shoeId: g.shoe.id, rng: g.shoe.rng ?? null, draws,
    hands: r.hands.map(hand => ({ box: hand.box, cards: positions(hand.cards), stake: hand.stake, insured: hand.insured,
      result: hand.result, sideReturn: hand.sideReturn })),
    dealer: positions(r.dealer) } };
}

export function newGame() { return { version: 0, shoe: null, round: null, paid: false, last: null }; }
function shuffle(g, random) {
  // The same physical deck as V3 and replayShuffle ({ r, s, serial }), so the receipt covers
  // exactly the order a lab replays: verifyJournal([{ ...rng, outcome: replayShuffle(samples).reverse() }]).
  const deck = [];
  for (let d = 0; d < SHOE_RULES.decks; d++) for (const s of SUITS) for (const r of RANKS) deck.push({ r, s, serial: deck.length + 1 });
  const { result: shuffled, entry } = journaledDraw(random, rng => rng.shuffle(deck));
  // The shoe proof's independent replay rebuilds the same order from the recorded words.
  const replayed = replayShuffle(entry.samples).reverse();
  if (replayed.some((card, i) => card.r !== shuffled[i].r || card.s !== shuffled[i].s || card.serial !== shuffled[i].serial)) {
    throw new Error('Shuffle does not replay from its samples');
  }
  // Native saved hands and views keep their { r, s } cards; the serial is
  // replayShuffle(samples)[position - 1].serial for any logged position.
  const cards = shuffled.map(({ r, s }) => ({ r, s }));
  cards.pop(); // one face-down burn, excluded from playable cards
  g.shoe = { id: random.uuid(), cards, dealt: 1, cutReached: false, policy: SHOE_RESERVE_POLICY,
    rng: rngReceipt(entry), samples: [...entry.samples] };
}
export function shoeView(g) {
  const s = g.shoe;
  return s && { id: s.id, total: SHOE_RULES.total, remaining: s.cards.length,
    dealt: s.dealt, cutAfter: SHOE_RULES.cutAfter, cutReached: s.cutReached,
    shufflePending: s.cutReached, decks: SHOE_RULES.decks, burn: SHOE_RULES.burn };
}
function restoreRound(g) {
  const r = Object.assign(Object.create(NativeRound.prototype), g.round);
  r.boxes = r.boxes.map(b => r.hands.find(h => h.box === b.box) ?? b);
  r.shoe = { draw() {
    if (!g.shoe.cards.length) throw new Error('Shoe exhausted; round paused. No mid-round shuffle.');
    const card = g.shoe.cards.pop(); g.shoe.dealt++;
    if (g.shoe.dealt >= SHOE_RULES.cutAfter) g.shoe.cutReached = true;
    return { ...card, shoeDraw: g.shoe.dealt };
  } };
  return r;
}
export function gameView(g) {
  let round = null;
  if (g.round && !g.paid) {
    const r = restoreRound(g);
    round = { boxes: r.boxes, hands: r.hands, dealer: r.dealer, phase: r.phase,
      active: r.active, holeDraw: r.holeCard?.shoeDraw, legalActions: r.phase === 'decisions' ? r.legal() : [] };
  }
  // Never send shoe order, burn, private holeCard or internal event payloads.
  return { version: g.version, shoe: shoeView(g), round };
}
// `random` is the game-rng port; tests inject a seeded one, production uses the secure port.
// `log` holds the outcome-log rows this command produced (see OUTCOME_LOG).
export function command(g, req, balance, { random = secureRandom() } = {}) {
  if (!g.shoe) shuffle(g, random);
  if (req.op === 'state') return { delta: 0, view: gameView(g), log: [] };
  if (typeof req.requestId !== 'string' || req.requestId.length > 100) throw new Error('Request ID required');
  if (g.last?.id === req.requestId) {
    if (g.last.input !== JSON.stringify(req)) throw new Error('Request ID reused with different input');
    return { delta: 0, view: g.last.view, log: [] };
  }
  if (req.version !== g.version) throw new Error('Table changed; reload to resume');
  let delta = 0, shuffled = false;
  const log = [];
  if (req.op === 'start') {
    if (g.round && !g.paid) throw new Error('Finish the current round first');
    const b = req.bets;
    if (!Array.isArray(b) || b.length !== 7 || !b.some(x => x?.main > 0)) throw new Error('Place a main bet');
    for (const x of b) {
      // Match the shared table's whole-chip stakes; keep fractional returns and insurance.
      for (const key of ['main','pp','tp']) if (!Number.isInteger(x?.[key]) || x[key] < 0 || x[key] > 2000) throw new Error('Invalid stake');
      if ((x.main > 0 && x.main < 5) || (!x.main && (x.pp || x.tp))) throw new Error('Side bets require a main bet of at least 5');
    }
    delta = -b.reduce((n,x) => n+x.main+x.pp+x.tp, 0);
    if (balance + delta < 0) throw new Error('Insufficient balance');
    if (g.shoe.cutReached || g.shoe.cards.length < roundCardReserve(b.filter(bet => bet.main > 0).length)) {
      log.push(shoeClosed(g.shoe)); shuffle(g, random); shuffled = true;
    }
    const r = new NativeRound(b, []); g.round = r; g.paid = false;
    const live = restoreRound(g); live.deal(); g.round = live;
    if (live.phase === 'settled') log.push(roundSettled(g, live));
  } else {
    if (!g.round || g.paid) throw new Error('No active round');
    const r = restoreRound(g);
    if (req.op === 'act') {
      if (r.phase !== 'decisions' || !r.legal().includes(req.action)) throw new Error('Illegal action');
      if (['double','split'].includes(req.action)) delta = -r.live()[r.active].stake;
      if (balance + delta < 0) throw new Error('Insufficient balance');
      r.act(req.action);
      if (r.phase === 'settled') log.push(roundSettled(g, r));
    } else if (req.op === 'insurance') {
      if (r.phase !== 'insurance' || typeof req.take !== 'boolean') throw new Error('Insurance is not available');
      if (req.take) delta = -r.live().reduce((n,h)=>n+h.stake/2,0);
      if (balance + delta < 0) throw new Error('Insufficient balance');
      r.resolveInsurance(r.live().map(()=>req.take));
      if (r.phase === 'settled') log.push(roundSettled(g, r));
    } else if (req.op === 'collect') {
      if (r.phase !== 'settled') throw new Error('Round is not settled');
      delta = r.live().reduce((n,h)=>n+h.result+h.sideReturn,0); g.paid = true;
    } else throw new Error('Unknown table command');
    g.round = r;
  }
  // The draw adapter is reconstructed server-side on every command.
  if (g.round) delete g.round.shoe;
  g.version++;
  const view = { ...gameView(g), shuffled };
  g.last = { id: req.requestId, input: JSON.stringify(req), view };
  return { delta, view, log };
}
