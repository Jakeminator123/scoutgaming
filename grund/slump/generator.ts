// Generatorn: den enda filen som drar spelutfall. Läses av kalla.ts, labbets verktyg och prov, aldrig av annan kod.
// Porten i drift, secureRandom(), står i kalla.ts och når bara läget secure.
//   secure  drar ur Nodes kryptografiska källa (randomFillSync). Fel kastas vidare, och det finns ingen reservkälla.
//   seeded  HMAC-SHA256 i räknarläge, bara för prov, återspelning och labbets kontroll.
//   replay  matar tillbaka inspelade 32-bitarsord genom samma skalning och blandning.
// seeded och replay kräver allowDeterministic: true, nekas i produktion och namnges i varje journalpost.
import { createHash, randomFillSync } from 'node:crypto';
import { chainOf, genesisOf, RandomPortError, receiptOf, RNG_VERSION } from './kvitto.ts';
import type { GameRng, JsonValue, RngIdentity, RngJournalEntry, RngMode, RngOperation, RngSettings } from './kvitto.ts';

/**
 * Största intervallet int() tar. Gränsen för godkända ord räknas på 2^32 - 1, samma tröskel som i de inspelade
 * skorna, så ett intervall på 2^32 har ingen giltig gräns.
 */
export const MAX_RANGE = 0xffffffff;
export type CreateRngOptions = RngSettings & {
  mode: RngMode;
  seed?: string | Uint8Array;
  samples?: readonly number[];
  /** Krävs för seeded och replay, nekas för secure. */
  allowDeterministic?: boolean;
};

type Ordkalla = { next(): number; fill?(target: Uint32Array): void };

const SEEDED_LABEL = Buffer.from(`${RNG_VERSION}/seeded`, 'utf8');
const MODES: ReadonlySet<unknown> = new Set<RngMode>(['secure', 'seeded', 'replay']);
const OPTION_KEYS: ReadonlySet<string> = new Set(['mode', 'seed', 'samples', 'allowDeterministic', 'journal', 'recordSamples']);

const isWord = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 0xffffffff;

function seedBytes(seed: unknown): Buffer {
  if (typeof seed === 'string' && seed.length) return Buffer.from(seed, 'utf8');
  if (seed instanceof Uint8Array && seed.length) return Buffer.from(seed);
  throw new TypeError('Seeded mode requires a non-empty string or Uint8Array seed');
}

function secureSource(): Ordkalla {
  const word = new Uint32Array(1);
  // Ett anrop per ord: inga framtida utfall ligger och väntar i processens minne.
  return {
    next() {
      randomFillSync(word);
      return word[0]!;
    },
    fill(target) {
      randomFillSync(target);
    },
  };
}

// HMAC-SHA256 (RFC 2104) där nyckelns utfyllnad hashas en gång. createHmac per block kostar ungefär sex gånger mer.
// Provet jämför varje block med createHmac.
function hmacSha256(key: Buffer): (message: Buffer) => Buffer {
  const padded = Buffer.alloc(64);
  (key.length > 64 ? createHash('sha256').update(key).digest() : key).copy(padded);
  const inner = createHash('sha256').update(padded.map((byte) => byte ^ 0x36));
  const outer = createHash('sha256').update(padded.map((byte) => byte ^ 0x5c));
  return (message) => outer.copy().update(inner.copy().update(message).digest()).digest();
}

// Block i = HMAC-SHA256(nyckel = fröet, "game-rng/1/seeded" || uint64be(i)), i = 0, 1, …
// Varje block på 32 byte ger åtta 32-bitarsord, big-endian, i ordning.
function seededSource(key: Buffer): Ordkalla {
  const hmac = hmacSha256(key);
  const message = Buffer.alloc(SEEDED_LABEL.length + 8);
  SEEDED_LABEL.copy(message);
  let counter = 0n;
  let block = Buffer.alloc(0);
  let index = 8;
  return {
    next() {
      if (index === 8) {
        message.writeBigUInt64BE(counter++, SEEDED_LABEL.length);
        block = Buffer.from(hmac(message));
        index = 0;
      }
      return block.readUInt32BE(4 * index++);
    },
  };
}

function replaySource(samples: readonly number[]): Ordkalla {
  let cursor = 0;
  return {
    next() {
      if (cursor >= samples.length) throw new RangeError('Replay samples exhausted');
      return samples[cursor++]!;
    },
  };
}

function checkItems(items: unknown, name: string): void {
  if (!Array.isArray(items)) throw new TypeError(`${name} requires an array`);
  if (items.length > MAX_RANGE) throw new RangeError(`${name} supports at most ${MAX_RANGE} items`);
}

/** Kastar RandomPortError för seeded och replay när NODE_ENV är production. */
export function createRng(options: CreateRngOptions): GameRng {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new TypeError('createRng requires options');
  for (const key of Object.keys(options)) if (!OPTION_KEYS.has(key)) throw new TypeError(`Unknown RNG option ${key}`);
  const { mode, seed, samples, allowDeterministic = false, journal = null, recordSamples = false } = options;
  if (!MODES.has(mode)) throw new TypeError('RNG mode must be secure, seeded or replay');
  // Före alla andra val: i drift hjälper ingen flagga och ingen port en förutsägbar källa.
  if (mode !== 'secure' && process.env.NODE_ENV === 'production') {
    throw new RandomPortError('Deterministic game-rng modes are refused in production');
  }
  if (journal !== null && typeof journal !== 'function') throw new TypeError('journal must be a function');
  if (typeof recordSamples !== 'boolean' || typeof allowDeterministic !== 'boolean') throw new TypeError('RNG flags must be booleans');
  if (mode === 'secure' && (seed !== undefined || samples !== undefined || allowDeterministic)) {
    throw new TypeError('Secure mode takes no seed, samples or deterministic flag');
  }
  if (mode !== 'secure' && allowDeterministic !== true) {
    throw new Error(`${mode} mode is deterministic; pass allowDeterministic: true (tests, replay and lab only)`);
  }
  if (mode === 'seeded' && samples !== undefined) throw new TypeError('Seeded mode takes no samples');

  let source: Ordkalla;
  let seedHash: string | null = null;
  if (mode === 'secure') source = secureSource();
  else if (mode === 'seeded') {
    const key = seedBytes(seed);
    seedHash = createHash('sha256').update(key).digest('hex');
    source = seededSource(key);
  } else {
    if (seed !== undefined || !samples || !Array.isArray(samples) || !samples.every(isWord)) {
      throw new TypeError('Replay mode requires samples: an array of 32-bit unsigned integers');
    }
    source = replaySource([...samples]);
  }

  let sequence = 0;
  let words = 0;
  let rejections = 0;
  let chain = genesisOf(mode, seedHash);
  let capture: number[] | null = null;
  const identity: RngIdentity = seedHash ? { rngVersion: RNG_VERSION, mode, seedHash } : { rngVersion: RNG_VERSION, mode };

  function next(): number {
    const word = source.next();
    words += 1;
    if (capture) capture.push(word);
    return word;
  }

  // Skalning med förkastning: ett ord godkänns under range * floor((2^32 - 1) / range), en multipel av range.
  // Varje rest har då exakt lika många godkända ord.
  function uniform(range: number): number {
    const limit = range * Math.floor(MAX_RANGE / range);
    for (;;) {
      const word = next();
      if (word < limit) return word % range;
      rejections += 1;
    }
  }

  type Storlek = Pick<RngJournalEntry, 'min' | 'max' | 'size' | 'count'>;
  function record<R>(op: RngOperation, details: Storlek, run: () => R): R {
    const start = { words, rejections };
    const drawn: number[] | null = recordSamples ? [] : null;
    capture = drawn;
    let result: R;
    try {
      result = run();
    } finally {
      capture = null;
    }
    const outcome: unknown = Array.isArray(result) ? Object.freeze([...result]) : result;
    const receipt = receiptOf(op, outcome);
    chain = chainOf(chain, receipt);
    sequence += 1;
    const entry: RngJournalEntry = Object.freeze({
      ...identity, sequence, op, ...details,
      words: words - start.words, rejections: rejections - start.rejections,
      outcome: outcome as JsonValue, receipt, chain,
      ...(drawn ? { samples: Object.freeze(drawn) } : {}),
    });
    // En journal som kastar stoppar dragningen, och luckan i löpnumren syns.
    if (journal) journal(entry);
    return result;
  }

  return Object.freeze<GameRng>({
    mode,
    int(minInclusive, maxExclusive) {
      if (!Number.isSafeInteger(minInclusive) || !Number.isSafeInteger(maxExclusive)) throw new TypeError('int bounds must be safe integers');
      const range = maxExclusive - minInclusive;
      if (!(range >= 1 && range <= MAX_RANGE)) throw new RangeError(`int range must be 1..${MAX_RANGE}`);
      return record('int', { min: minInclusive, max: maxExclusive }, () => minInclusive + uniform(range));
    },
    // 53 slumpbitar: 27 ur det första ordet och 26 ur det andra, delat med 2^53.
    float() {
      return record('float', {}, () => ((next() >>> 5) * 67108864 + (next() >>> 6)) / 9007199254740992);
    },
    // Fisher–Yates från sista platsen på en kopia. Listan som skickas in ändras inte.
    shuffle<T>(items: readonly T[]): T[] {
      checkItems(items, 'shuffle');
      return record('shuffle', { size: items.length }, () => {
        const order = [...items];
        for (let i = order.length - 1; i > 0; i--) {
          const j = uniform(i + 1);
          [order[i], order[j]] = [order[j]!, order[i]!];
        }
        return order;
      });
    },
    // Partiell Fisher–Yates från början: count olika element i dragordning.
    drawWithoutReplacement<T>(items: readonly T[], count: number): T[] {
      checkItems(items, 'drawWithoutReplacement');
      if (!Number.isInteger(count) || count < 0 || count > items.length) throw new RangeError('count must be 0..items.length');
      return record('draw', { size: items.length, count }, () => {
        const pool = [...items];
        for (let i = 0; i < count; i++) {
          const j = i + uniform(pool.length - i);
          [pool[i], pool[j]] = [pool[j]!, pool[i]!];
        }
        return pool.slice(0, count);
      });
    },
    // Råa ord för labbets filer och självtestet. Aldrig ett spelutfall: de räknas i proof().words men journalförs inte.
    fillUint32(target) {
      if (!(target instanceof Uint32Array)) throw new TypeError('fillUint32 requires a Uint32Array');
      if (source.fill) source.fill(target);
      else for (let i = 0; i < target.length; i++) target[i] = source.next();
      words += target.length;
      return target;
    },
    proof() {
      return Object.freeze({ ...identity, operations: sequence, words, rejections, receipt: chain });
    },
  });
}
