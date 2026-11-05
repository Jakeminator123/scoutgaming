// Server-only roulette outcome generator. Room lifecycle, persistence and
// transport belong to the caller; this module never starts a timer or server.
// The pocket is one journaled packages/game-rng draw from the random port
// (../secure-random.mjs in production); the event carries its journal entry.
import { journaledDraw, secureRandom } from '../secure-random.mjs';

export const ROULETTE_RULES = Object.freeze({
  variant: 'european-single-zero',
  minNumber: 0,
  maxNumber: 36,
  pocketCount: 37,
});

// The draw's pockets in number order, so the journal's outcome index equals the number.
export const ROULETTE_POCKETS = Object.freeze(Array.from({ length: ROULETTE_RULES.pocketCount }, (_, number) => number));

const redNumbers = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const contextFields = ['operatorId', 'roomId', 'roundId'];
const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(value);

/** Describe a pocket, without drawing or evaluating any bets. */
export function describePocket(number) {
  if (!Number.isInteger(number) || Object.is(number, -0) || number < 0 || number > 36) {
    throw new RangeError('Roulette number must be an integer from 0 to 36');
  }
  return Object.freeze({ number, color: number === 0 ? 'green' : redNumbers.has(number) ? 'red' : 'black' });
}

/**
 * Draw one independent outcome for a NEW round whose bets are already closed.
 * Context must come from the authenticated server, never directly from a client.
 * Every call draws again: persist once under (operatorId, roomId, roundId), then
 * replay the stored event for retries. Call under the room's transaction/lock.
 * `random` is the game-rng port; only tests pass a seeded or replay port.
 */
export function createSpinResult(context, { random = secureRandom() } = {}) {
  if (!context || typeof context !== 'object' || Array.isArray(context)) {
    throw new TypeError('Roulette context is required');
  }
  if (typeof random?.rng !== 'function' || typeof random.uuid !== 'function') throw new TypeError('A game-rng random port is required');
  const { operatorId, roomId, roundId } = context;
  const scope = { operatorId, roomId, roundId };
  for (const field of contextFields) {
    if (!validId(scope[field])) throw new TypeError(`Invalid roulette ${field}`);
  }
  // Reject seed, forced result, weights, variant and other accidental controls.
  if (Object.keys(context).some(key => !contextFields.includes(key))) {
    throw new TypeError('Unknown roulette context field');
  }
  // game-rng's rouletteSpin: index = int(0, 37) by rejection sampling, without modulo bias.
  // Entropy failures propagate; there is no Math.random or cached-outcome fallback.
  const { result, entry } = journaledDraw(random, rng => rng.rouletteSpin(ROULETTE_POCKETS));
  const outcome = describePocket(result.pocket);
  return Object.freeze({
    schemaVersion: 1,
    type: 'roulette.spin.resolved',
    eventId: random.uuid(),
    game: 'roulette',
    variant: ROULETTE_RULES.variant,
    ...scope,
    occurredAt: new Date().toISOString(),
    outcome,
    // The outcome receipt, bound to this round by the fields above: rngVersion, mode,
    // receipt, chain and the drawn words, so a lab can replay and verify the pocket.
    rng: entry,
  });
}
