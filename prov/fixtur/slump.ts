// Förutsägbara slumpportar. Får bara läsas av prov.
// Portarna har samma form som secureRandom() i grund/slump/kalla.ts, men deras generatorer går i läget seeded eller
// replay. Varje journalpost namnger läget, så ett förutsägbart utfall ser aldrig ut som ett säkert.
// allowDeterministic: true på porten krävs av journaledDraw. Ingen port utanför prov får sätta den.
import { createHash } from 'node:crypto';
import { createRng } from '@scout/grund-slump/generator';
import type { RandomPort } from '@scout/grund-slump/kvitto';

/** Så många ord en dragning får använda. Samma tak som replayShuffle. */
export const REPLAY_WINDOW = 10000;

export function uuidOf(hex: string): string {
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex.slice(16, 17), 16) & 3]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function counterIds(label: string): Pick<RandomPort, 'nonce' | 'uuid'> {
  let n = 0;
  const hex = (kind: string): string => createHash('sha256').update(`${label}:${kind}:${++n}`).digest('hex');
  return { nonce: () => hex('nonce'), uuid: () => uuidOf(hex('uuid')) };
}

/**
 * En återspelning över en ström av ord. peek(n) ger de n nästa orden utan att förbruka dem.
 * Varje journalförd dragning förbrukar sedan exakt de ord den drog.
 * Porten som får generatorn måste själv sätta allowDeterministic: true.
 */
export function streamRng(peek: (words: number) => number[], consume: (words: number) => void): RandomPort['rng'] {
  return ({ journal = null, recordSamples = false } = {}) => createRng({
    mode: 'replay', samples: peek(REPLAY_WINDOW), allowDeterministic: true, recordSamples,
    journal: (entry) => {
      consume(entry.words);
      journal?.(entry);
    },
  });
}

/**
 * Generator n får fröet "<seed>/<n>". Samma frö och samma anropsföljd ger samma skor,
 * och olika generatorer upprepar aldrig varandra.
 */
export function seededRandom(seed: string): RandomPort {
  let generators = 0;
  return {
    ...counterIds(`seeded:${seed}`),
    allowDeterministic: true,
    rng: ({ journal = null, recordSamples = false } = {}) => createRng({
      mode: 'seeded', seed: `${seed}/${++generators}`, allowDeterministic: true, journal, recordSamples,
    }),
  };
}

/** Varje generator spelar upp next(), en lista med 32-bitarsord, till exempel orden ur en inspelad sko. */
export function replayRandom(next: () => number[], label = 'replay'): RandomPort {
  return {
    ...counterIds(label),
    allowDeterministic: true,
    rng: ({ journal = null, recordSamples = false } = {}) => createRng({
      mode: 'replay', samples: next(), allowDeterministic: true, journal, recordSamples,
    }),
  };
}

/**
 * En ström av sha256("<seed>:<n>"). De gamla utfallen bygger på den: ord, nonce och id tas ur samma ström,
 * i den ordning de efterfrågas.
 */
export function deterministicRandom(seed: string): RandomPort & { uint32(): number } {
  let counter = 0;
  let pool = Buffer.alloc(0);
  const fill = (bytes: number): void => {
    if (pool.length >= bytes) return;
    const blocks = [pool];
    for (let have = pool.length; have < bytes; have += 32) {
      blocks.push(Buffer.from(createHash('sha256').update(`${seed}:${counter++}`).digest()));
    }
    pool = Buffer.concat(blocks);
  };
  const take = (n: number): Buffer => {
    fill(n);
    const out = Buffer.from(pool.subarray(0, n));
    pool = pool.subarray(n);
    return out;
  };
  const peek = (words: number): number[] => {
    fill(4 * words);
    return Array.from({ length: words }, (_, i) => pool.readUInt32BE(4 * i));
  };
  return {
    allowDeterministic: true,
    rng: streamRng(peek, (words) => { take(4 * words); }),
    uint32: () => take(4).readUInt32BE(0),
    nonce: () => take(32).toString('hex'),
    uuid: () => {
      const b = take(16);
      b[6] = (b[6]! & 0x0f) | 0x40;
      b[8] = (b[8]! & 0x3f) | 0x80;
      const h = b.toString('hex');
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    },
  };
}
