// The random port of every game in services/game/games. All game-deciding draws (shoe
// shuffles, roulette pockets) come from packages/game-rng in secure mode: Node's CSPRNG,
// one crypto.randomFillSync call per 32-bit word, no seed, no buffer and no fallback.
// Seeded and replay generators require allowDeterministic and exist only in tests.
// Nonces and ids are not outcomes; they come directly from node:crypto (docs/games/RNG.md).
import { randomBytes, randomUUID } from 'node:crypto';
import { RNG_VERSION, createRng, receiptOf, verifyJournal } from '../../../packages/game-rng/index.mjs';

const MODES = new Set(['secure', 'seeded', 'replay']);

// Production port: { rng(options), nonce(), uuid() }. It refuses every seed or option.
export function secureRandom(options) {
  if (options !== undefined) throw new TypeError('The production random port takes no seed or options');
  return Object.freeze({
    rng(settings = {}) {
      const { journal = null, recordSamples = false, ...other } = settings ?? {};
      if (Object.keys(other).length) throw new TypeError('The production generator takes only journal and recordSamples');
      return createRng({ mode: 'secure', journal, recordSamples });
    },
    nonce() { return randomBytes(32).toString('hex'); },
    uuid() { return randomUUID(); },
  });
}

// A port or generator that cannot prove its draw. A failing secure source is not this
// error: entropy failures propagate unchanged and the caller's transaction rolls back.
export class RandomPortError extends Error {
  constructor(message) { super(message); this.name = 'RandomPortError'; }
}

// Runs exactly one game-rng operation on a fresh generator and returns the outcome with
// its journal entry (receipt, chain and every drawn word). One generator per draw keeps
// each journal complete from genesis (sequence 1). The chain therefore covers one draw,
// not a table's sequence: a draw in a rolled-back transaction leaves no entry anywhere.
// The engine image runs with NODE_ENV=production (ops/cloud/Dockerfile.game), where a
// seeded or replay generator is refused even if one were wired in; tests never set it.
export function journaledDraw(random, operation) {
  if (typeof random?.rng !== 'function') throw new RandomPortError('A game-rng random port is required');
  const entries = [];
  const rng = random.rng({ recordSamples: true, journal: entry => { entries.push(entry); } });
  if (!rng || !MODES.has(rng.mode)) throw new RandomPortError('The random port did not return a game-rng generator');
  if (rng.mode !== 'secure' && process.env.NODE_ENV === 'production') throw new RandomPortError('Deterministic game-rng modes are refused in production');
  let result;
  try { result = operation(rng); }
  catch (error) {
    // A deterministic test source that runs out of recorded words is invalid input.
    if (error instanceof RangeError && rng.mode !== 'secure') throw new RandomPortError(error.message);
    throw error;
  }
  const [entry] = entries;
  if (entries.length !== 1 || !verifyJournal(entries).verified || entry.rngVersion !== RNG_VERSION || entry.mode !== rng.mode
    || !Array.isArray(entry.samples) || entry.samples.length !== entry.words || receiptOf(entry.op, result) !== entry.receipt) {
    throw new RandomPortError('The draw has no verifiable game-rng journal entry');
  }
  return { result, entry };
}

// The receipt stored beside a private outcome: version, source, sequence, counts, receipt
// and chain. The outcome and the words stay private until the outcome is public.
export function rngReceipt(entry) {
  const { outcome, samples, ...receipt } = entry;
  return receipt;
}
