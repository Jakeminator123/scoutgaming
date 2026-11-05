// Reproducible game-rng ports for tests only: { rng(options), nonce(), uuid() }, the shape
// of the production port services/game/games/secure-random.mjs. Their generators run in
// packages/game-rng's seeded or replay mode with allowDeterministic, and every journal
// entry names that mode, so a deterministic outcome never passes as a secure one.
import { createHash } from 'node:crypto';
import { createRng } from '../../packages/game-rng/index.mjs';

// The most words one draw may use: the shoe transcript limit of replayShuffle.
export const REPLAY_WINDOW = 10000;

export const uuidOf = hex => `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) & 3]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
const counterIds = label => {
  let n = 0;
  const hex = kind => createHash('sha256').update(`${label}:${kind}:${++n}`).digest('hex');
  return { nonce: () => hex('nonce'), uuid: () => uuidOf(hex('uuid')) };
};

// A replay generator over a test word stream. peek(n) returns the next n words without
// consuming them; each journaled operation then consumes exactly the words it drew.
export function streamRng(peek, consume) {
  return ({ journal = null, recordSamples = false } = {}) => createRng({ mode: 'replay', samples: peek(REPLAY_WINDOW),
    allowDeterministic: true, recordSamples, journal: entry => { consume(entry.words); journal?.(entry); } });
}

// Seeded mode: generator n uses the seed "<seed>/<n>", so the same seed and call order
// give the same shoes and pockets, and different generators never repeat each other.
export function seededRandom(seed) {
  let generators = 0;
  return {
    ...counterIds(`seeded:${seed}`),
    rng: ({ journal = null, recordSamples = false } = {}) => createRng({ mode: 'seeded', seed: `${seed}/${++generators}`,
      allowDeterministic: true, journal, recordSamples }),
  };
}

// Replay mode: each generator replays next() (an array of 32-bit words), for example a
// forced roulette pocket ([number]) or a recorded shoe transcript.
export function replayRandom(next, label = 'replay') {
  return {
    ...counterIds(label),
    rng: ({ journal = null, recordSamples = false } = {}) => createRng({ mode: 'replay', samples: next(),
      allowDeterministic: true, journal, recordSamples }),
  };
}
