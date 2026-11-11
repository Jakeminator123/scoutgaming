// Pure layout rules of the shared table: which own seat carries the full bet controls, where a seat sits
// without Admin geometry, and the name of the room's stake profile. Every format shows all seven boxes
// (Bordsstandarden, packages/presentation/contracts/table-standard.mjs); a phone only makes them smaller.
// Nothing here reads or writes game state; every input is the server's snapshot or the dealer's film.
import { calibration } from '../../../packages/presentation/contracts/calibration.mjs';
import { ROOM_LIMIT_PRESETS } from '../../../packages/presentation/contracts/room-game-config.mjs';
import { cardViewDepth } from '../../../packages/presentation/contracts/card-view.mjs';
import { BLACKJACK_SEATS } from '../../../packages/presentation/contracts/composition-settings.mjs';

export const SEAT_COUNT = BLACKJACK_SEATS;
/** The boxes every format shows: all seven. */
export const SEAT_BOXES = Object.freeze(Array.from({ length: SEAT_COUNT }, (_, box) => box));
// The seat circle ("Du" or the seat number) is 44 px tall at every scale (styles.css .seat-shared-join),
// so its place below the box's hand total is measured from its fixed half height.
export const SEAT_HALF_PX = 22;
// A phone's seven touch targets keep 44 px each: the side margin gives way first (12 px, down to 6 px at 320 px wide).
export function rowMargin(width, count = SEAT_COUNT) { return Math.max(0, Math.min(12, (width - count * 2 * SEAT_HALF_PX) / 2)); }
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const seat = value => Number.isInteger(value) && value >= 0 && value < SEAT_COUNT;

// G6: a leaving player's hands stand on the server; the status line and a LEAVING refusal say so.
export const LEAVING_TEXT = 'Dina händer står; du lämnar efter rundan.';

export function availableBettingSeat(snapshot, index) {
  return Boolean(snapshot && seat(index) && (snapshot.owners[index] === snapshot.me.id
    || snapshot.phase === 'bets' && ['main', 'pp', 'tp'].every(field => snapshot.bets[index]?.[field] === 0)));
}

// Resolve the betting target independently of camera browsing. The controller also focuses explicit choices.
// A free box stays free until the server accepts a main bet on it.
export function bettingSeat(snapshot, selected) {
  const own = snapshot?.me?.seats ?? [];
  if (!snapshot?.me?.active) return null;
  if (availableBettingSeat(snapshot, selected)) return selected;
  const fallback = own[0] ?? snapshot.owners.findIndex((_, index) => availableBettingSeat(snapshot, index));
  return fallback < 0 ? null : fallback;
}

// The own seat whose Par, 21+3 and Lämna show: the chosen one, else the first one on screen, else the first.
// Other own seats keep their main bet.
export function primarySeat(snapshot, focusSeat, visible = null) {
  const own = snapshot?.me?.seats ?? [];
  if (own.includes(focusSeat)) return focusSeat;
  return own.find(box => !visible || visible.includes(box)) ?? own[0] ?? null;
}

// What the betting window's buttons would do right now (Jakob 11 Nov 2026: a button shows only when it does something).
// Read from the snapshot alone, so a button stays in place while a command is on its way; whether it can be pressed
// this instant (connection, a pending command, the deadline) stays the controller's `can`. Ångra, Dubbla and Rensa
// need a stake to act on, Alla egna a second own box, Upprepa a previous round on a box still owned and nothing laid
// yet, and Redo a main bet. A ready player keeps only Rensa, which also withdraws ready (coordinator.mjs BET_OPS).
export function bettingOptions(snapshot, serverNow = snapshot?.serverNow) {
  const none = { undo: false, clear: false, doubleBets: false, allSeats: false, repeat: false, ready: false };
  const s = snapshot, own = s?.me?.seats ?? [];
  if (s?.phase !== 'bets' || !own.length) return none;
  const player = s.players?.find(p => p.id === s.me.id);
  if (player?.leaving === true) return none;
  const staked = own.some(i => ['main', 'pp', 'tp'].some(field => s.bets[i]?.[field] > 0));
  const open = player?.ready !== true && !(s.me.pausedUntil > serverNow);
  const previous = Array.isArray(s.me.lastSettlement?.hands) && s.me.lastSettlement.hands.some(hand => own.includes(hand?.box));
  return { undo: open && staked, clear: staked, doubleBets: open && staked, allSeats: open && own.length > 1,
    repeat: open && !staked && previous, ready: open && own.some(i => s.bets[i]?.main > 0) };
}

// The decision console names the hand against the dealer's card: "14", a soft hand as "7/17", and the dealer's open
// card by its value ("10" for a ten or a face card, "ess"). Display only: the server decides every total and outcome.
const cardValue = card => card?.r === 'A' ? 11 : ['K', 'Q', 'J'].includes(card?.r) ? 10 : Number(card?.r);
export function handTotalText(cards) {
  if (!Array.isArray(cards) || !cards.length || cards.some(card => !Number.isFinite(cardValue(card)))) return '';
  let total = cards.reduce((sum, card) => sum + cardValue(card), 0), soft = cards.filter(card => card.r === 'A').length;
  while (total > 21 && soft) { total -= 10; soft--; }
  return soft && total < 21 ? `${total - 10}/${total}` : String(total);
}
export function dealerShowsText(dealer) {
  const card = Array.isArray(dealer) ? dealer[0] : null, value = cardValue(card);
  return !Number.isFinite(value) ? '' : card.r === 'A' ? 'ess' : String(value);
}

// A standing phone moves its betting spots towards the player (Jakob 11 Nov 2026): chips lie behind the cards at a
// real table, so the cards stay on the film's landings and only the spots move down, about 80 px at 390 px width and
// in proportion at other widths, never closer to the console than `room` allows.
export const PHONE_RING_REACH = 80 / 390;
export function phoneRingReach(width, room) {
  return Math.max(0, Math.min(Math.round(width * PHONE_RING_REACH), Math.floor(room)));
}

// Without Admin table geometry the seats stand on the landings of the room dealer's filmed profile:
// the place where the dealer's film lays each card. A dealer without a profile keeps the calibrated row.
// The seat's circle sits just below its landed card and hand total, as under-cards bets do on a table
// (game-overlay-layout.mjs betGap), so it never covers the player's own cards.
// On a phone the seven boxes spread over the width with their cards, as on a composition plane without table
// geometry (game-overlay-layout.mjs, compact), so each keeps its touch target.
export function fallbackSeatLayout({ width, height, boxes, filmedProfile = null, compact = false }) {
  const positions = filmedProfile?.positions ?? calibration.positions;
  const scale = Math.min(width / 1080, height / 1920), x = (width - 1080 * scale) / 2, y = (height - 1920 * scale) / 2;
  // A phone draws its cards larger than the film's prop card, so its circle keeps a whole card height clear.
  const card = filmedProfile?.card?.height ?? calibration.height, controlScale = Math.max(.65, scale);
  const below = Math.max((calibration.height / 2 * cardViewDepth('table') + 38) * scale + SEAT_HALF_PX + 6, compact ? card * scale + 34 : 0);
  const seats = boxes.map(box => ({ box, x: x + positions[String(box + 1)].cx * scale, y: y + positions[String(box + 1)].cy * scale + below }));
  const offsets = {};
  if (compact && seats.length > 1) {
    // Each touch target takes the row's share of the width, at least 44 px (game-overlay-layout.mjs MIN_TOUCH_PX).
    const edge = rowMargin(width, seats.length), half = Math.max(22, Math.min(49, (width - 2 * edge) / seats.length / 2)), left = edge + half, right = width - edge - half;
    seats.forEach((seat, i) => { seat.x = left + (right - left) * i / (seats.length - 1); offsets[String(seat.box + 1)] = (seat.x - x) / scale - positions[String(seat.box + 1)].cx; });
  }
  return { x, y, scale, positions, offsets, cardView: 'table', followCards: true, boxes, source: filmedProfile ? 'filmed-profile' : 'calibration',
    ...(compact && seats.length > 1 ? { adjusted: true } : {}), seats,
    dealer: { x: x + positions.dealer.cx * scale, y: y + positions.dealer.cy * scale }, controlScale };
}

// G7: each box has one marker, on the layout's seat point. Its height is fixed (SEAT_HALF_PX, a 44 px touch target) and
// it takes the width the row leaves, so it lies flat on the felt like a printed box and two never touch.
export const SEAT_SPOT_WIDTH = Object.freeze({ min: 44, max: 76, gap: 8 });
export function seatSpotWidth(projected) {
  const xs = (projected?.seats ?? []).map(seat => seat.x).filter(Number.isFinite).sort((a, b) => a - b);
  const closest = Math.min(...xs.slice(1).map((x, i) => x - xs[i]));
  if (!Number.isFinite(closest)) return SEAT_SPOT_WIDTH.max;
  // Never wider than the pitch: a computer's crowded 16:9 row can draw its boxes closer than 44 px, and overlapping
  // 44 px boxes steal clicks, so two markers at most touch. A phone spreads first (layoutGameOverlay: a standing
  // phone to the width's share, at least MIN_TOUCH_PX; a lying phone to TOUCH_ROW_PITCH_PX), so there closest ≥ 44.
  return clamp(closest - SEAT_SPOT_WIDTH.gap, Math.min(SEAT_SPOT_WIDTH.min, closest), SEAT_SPOT_WIDTH.max);
}

// A stake on the felt is a stack of the rack's chips, the largest at the bottom. Only the top layers show: the stack
// stays inside its marker and the amount on the top chip says the rest. A stake below the rack's smallest chip is one chip.
export const STACK_LAYERS = 5;
export function chipStack(amount, rack) {
  const values = [...rack].filter(value => value > 0).sort((a, b) => b - a), chips = [];
  let rest = amount;
  for (const value of values) {
    const count = Math.floor(rest / value + 1e-9);
    rest = Math.round((rest - count * value) * 100) / 100;
    chips.push(...Array(Math.min(count, STACK_LAYERS)).fill(value));
  }
  if (!chips.length && values.length && amount > 0) chips.push(values.at(-1));
  return chips.slice(-STACK_LAYERS);
}

// The outcome on the felt (Kevin's table-boxes.js payoutStack, written for the rack): a win's profit is a stack of its
// own beside the stake, in the stake's denomination (the smallest chip of the stake's stack), so a 3:2 blackjack on two
// 25s pays 25s and the half that does not fill one comes from the rack below it. At most PAYOUT_LAYERS show; the amount
// stands on the top chip. The server's `returned` is the only input: nothing here computes a payout.
export const PAYOUT_LAYERS = 8;
export function payoutStack(stake, returned, rack) {
  const profit = Math.round((returned - stake) * 100) / 100;
  if (!(stake > 0) || !(profit > 0)) return null;
  const unit = Math.min(...chipStack(stake, rack));
  if (!(unit > 0)) return null;
  const whole = Math.floor(profit / unit + 1e-9), rest = Math.round((profit - whole * unit) * 100) / 100;
  const chips = [...Array(Math.min(whole, PAYOUT_LAYERS)).fill(unit), ...(rest > 0 ? chipStack(rest, rack) : [])];
  return { profit, unit, chips: chips.slice(-PAYOUT_LAYERS) };
}

// One verdict per box from the server's settled hands (Kevin's win-feedback.js mainResults): what the box staked on its
// main bet, split hands summed, and what came back. Insurance is a separate bet and stays out. A box without a main
// stake has no verdict.
// A hand's `result` also carries a taken insurance's return (round.mjs settle: three times the insurance when the dealer
// has blackjack), so that part is set aside: the stack shows the main bet only.
const TEN = new Set(['10', 'J', 'Q', 'K']);
const dealerBlackjack = dealer => Array.isArray(dealer) && dealer.length === 2 && dealer.some(card => card?.r === 'A') && dealer.some(card => TEN.has(card?.r));
export function boxOutcomes(round) {
  const by = new Map(), blackjack = dealerBlackjack(round?.dealer);
  for (const hand of round?.hands ?? []) {
    if (!seat(hand?.box) || !Number.isFinite(hand.stake)) continue;
    const row = by.get(hand.box) ?? { box: hand.box, stake: 0, returned: 0 };
    const insurance = blackjack && hand.insured > 0 ? hand.insured * 3 : 0;
    row.stake += hand.stake; row.returned += Number.isFinite(hand.result) ? Math.max(0, hand.result - insurance) : 0; by.set(hand.box, row);
  }
  return [...by.values()].filter(row => row.stake > 0).sort((a, b) => a.box - b.box)
    .map(row => ({ ...row, outcome: row.returned > row.stake ? 'win' : row.returned === row.stake ? 'push' : 'lose' }));
}

// The side bets' results ride the box's first hand (round.mjs sideResults): stake, returned and the shoe draws the
// result was read from. Each is shown once all its cards are (Kevin's win-feedback.js visibleSideResults).
export function sideOutcomes(round) {
  const rows = [];
  for (const hand of round?.hands ?? []) {
    if (!seat(hand?.box) || hand.splitFrom != null) continue;
    for (const field of ['pp', 'tp']) {
      const result = hand.sideResults?.[field];
      if (!result || !(result.stake > 0) || !Number.isFinite(result.returned)) continue;
      rows.push({ box: hand.box, field, stake: result.stake, returned: result.returned, draws: Array.isArray(result.draws) ? [...result.draws] : [],
        outcome: result.returned > result.stake ? 'win' : result.returned === result.stake ? 'push' : 'lose' });
    }
  }
  return rows;
}

// When the felt may show a result: the main bet once the round is settled and its last plan is over on the table clock
// (every dealer card is on the felt by then, R2a), a side bet once the cards it was read from show. The server's clock
// decides; a plan still playing keeps the result back, so the felt never tells what the film has not dealt yet.
export function outcomeShown(snapshot, serverNow) {
  return Boolean(snapshot?.phase === 'settled' && Number.isFinite(serverNow) && serverNow >= (snapshot.plan?.endAt ?? 0));
}
export function sideShown(snapshot, serverNow, visibleDraws = null) {
  if (!snapshot || !Number.isFinite(serverNow)) return () => false;
  if (visibleDraws) return row => row.draws.length > 0 && row.draws.every(draw => visibleDraws.has(draw));
  // Without the card cursor: the round's open plan has dealt all its cards by its turnAt (endAt when it has none).
  const plan = snapshot.plan, due = plan ? plan.turnAt ?? plan.endAt ?? 0 : 0;
  const open = snapshot.phase === 'settled' || snapshot.phase === 'round' && serverNow >= due;
  return () => open;
}

// The heading names the room's stake profile (Admin: Casual, Privé, High): its `limitPreset` when the snapshot
// carries one, else the preset whose limits, chips and refill the snapshot's settings match exactly.
const PROFILE_NAMES = Object.freeze({ casual: 'Casual', prive: 'Privé', high: 'High' });
export function tableProfileName(settings) {
  if (Object.hasOwn(PROFILE_NAMES, settings?.limitPreset ?? '')) return `${PROFILE_NAMES[settings.limitPreset]} Blackjack`;
  const limits = settings?.limits, chips = settings?.chips;
  const match = Object.entries(ROOM_LIMIT_PRESETS).find(([, preset]) => limits && Array.isArray(chips)
    && preset.min === limits.min && preset.max === limits.max && preset.sideMax === limits.sideMax && preset.refill === settings.refill
    && preset.chips.length === chips.length && preset.chips.every((chip, i) => chip === chips[i]));
  return match ? `${PROFILE_NAMES[match[0]]} Blackjack` : 'Blackjack';
}
