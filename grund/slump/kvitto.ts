// Slumpens kvitton: vad som drogs, i vilken ordning och hur det räknas om. Ren kod, läses av spelkärnan.
// Slumpen dras i generator.ts. Algoritm, kvitto, kedja och versionslås: LAS-MIG.md.
import { createHash } from 'node:crypto';

export const RNG_VERSION = 'game-rng/1';
export type RngMode = 'secure' | 'seeded' | 'replay';
export type RngOperation = 'int' | 'float' | 'shuffle' | 'draw';
export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/** seedHash är sha256 av fröets bytes och finns bara i läget seeded. */
export type RngIdentity = { readonly rngVersion: 'game-rng/1'; readonly mode: RngMode; readonly seedHash?: string };
export type RngJournalEntry = RngIdentity & {
  readonly sequence: number;
  readonly op: RngOperation;
  readonly min?: number;
  readonly max?: number;
  readonly size?: number;
  readonly count?: number;
  /** Dragna 32-bitarsord, de kastade inräknade. */
  readonly words: number;
  readonly rejections: number;
  readonly outcome: JsonValue;
  /** sha256("game-rng/1\n<op>\n<kanonisk JSON av utfallet>") som hex. */
  readonly receipt: string;
  /** sha256("<föregående kedja>\n<kvitto>"). Börjar i genesisOf(mode, seedHash). */
  readonly chain: string;
  /** Orden, för återspelning. Finns bara med recordSamples: true. */
  readonly samples?: readonly number[];
};
/** Det som får stå bredvid ett hemligt utfall: allt utom utfallet och orden. */
export type RngReceipt = Omit<RngJournalEntry, 'outcome' | 'samples'>;
export type RngProof = RngIdentity & {
  readonly operations: number; readonly words: number; readonly rejections: number; readonly receipt: string;
};

export type GameRng = {
  readonly mode: RngMode;
  int(minInclusive: number, maxExclusive: number): number;
  float(): number;
  shuffle<T>(items: readonly T[]): T[];
  drawWithoutReplacement<T>(items: readonly T[], count: number): T[];
  fillUint32(target: Uint32Array): Uint32Array;
  proof(): RngProof;
};
export type RngSettings = { journal?: ((entry: RngJournalEntry) => void) | null; recordSamples?: boolean };
/** Slumpen som skickas in i spelkärnan. I drift: secureRandom() ur kalla.ts. */
export type RandomPort = {
  rng(settings?: RngSettings): GameRng; nonce(): string; uuid(): string;
  /** Släpper fram lägena seeded och replay. Sätts bara av prov, aldrig av porten i drift. */
  readonly allowDeterministic?: true;
};

export type JournalVerification = {
  readonly verified: boolean; readonly entries: number; readonly receipt: string | null; readonly problems: readonly string[];
};
export type JournaledDraw<T> = { result: T; entry: RngJournalEntry & { readonly samples: readonly number[] } };

const MODES: ReadonlySet<RngMode> = new Set<RngMode>(['secure', 'seeded', 'replay']);

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * En port eller generator som inte kan bevisa sin dragning. En säker källa som fallerar är inte det här felet:
 * källans fel kastas vidare oförändrat, och anroparens transaktion rullas tillbaka.
 */
export class RandomPortError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RandomPortError';
  }
}

/** JSON med objektens nycklar sorterade, så att ett kvitto bara beror på värdena. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Receipt values must be finite numbers');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const prototype: unknown = typeof value === 'object' ? Object.getPrototypeOf(value) : undefined;
  if (prototype === Object.prototype || prototype === null) {
    const object = value as Record<string, unknown>;
    const keys = Object.keys(object).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(',')}}`;
  }
  throw new TypeError('Receipt values must be JSON data: null, booleans, finite numbers, strings, arrays or plain objects');
}

/** Kvittot på ett utfall: sha256("game-rng/1\n<op>\n<kanonisk JSON av utfallet>"). */
export function receiptOf(op: string, outcome: unknown): string {
  return sha256(`${RNG_VERSION}\n${op}\n${canonicalJson(outcome)}`);
}

/** Kedjans startvärde är källans identitet. Sedan läggs varje kvitto till i ordning med chainOf. */
export function genesisOf(mode: RngMode, seedHash: string | null = null): string {
  return sha256(`${RNG_VERSION}\n${mode}\n${seedHash ?? ''}`);
}
export function chainOf(previous: string, receipt: string): string {
  return sha256(`${previous}\n${receipt}`);
}

/** Räknar om varje kvitto och hela kedjan i en komplett journal, löpnummer 1 till n. */
export function verifyJournal(entries: readonly RngJournalEntry[]): JournalVerification {
  const problems: string[] = [];
  const lista: unknown = entries;
  if (!Array.isArray(lista) || !entries.length) {
    return Object.freeze({ verified: false, entries: 0, receipt: null, problems: ['Empty journal'] });
  }
  const { mode, seedHash = null } = entries[0]!;
  let chain = genesisOf(mode, seedHash);
  entries.forEach((entry, index) => {
    const at = `entry ${index + 1}`;
    if (entry.rngVersion !== RNG_VERSION) problems.push(`${at}: rngVersion ${String(entry.rngVersion)}`);
    if (entry.mode !== mode || (entry.seedHash ?? null) !== seedHash) problems.push(`${at}: source changed`);
    if (entry.sequence !== index + 1) problems.push(`${at}: sequence ${entry.sequence}, expected ${index + 1}`);
    let receipt: string;
    try {
      receipt = receiptOf(entry.op, entry.outcome);
    } catch (error) {
      problems.push(`${at}: ${(error as Error).message}`);
      return;
    }
    if (receipt !== entry.receipt) problems.push(`${at}: receipt does not match outcome`);
    chain = chainOf(chain, receipt);
    if (chain !== entry.chain) problems.push(`${at}: chain does not match`);
  });
  return Object.freeze({
    verified: problems.length === 0, entries: entries.length, receipt: chain, problems: Object.freeze(problems),
  });
}

/**
 * sha256 av JSON.stringify(value). Nycklarnas ordning räknas. Läses av skobeviset här och av revisionskedjan i steg 6.
 * Får inte slås ihop med canonicalJson, som sorterar nycklarna: då går sparade skobevis inte att räkna om.
 */
export function digest(value: unknown): string {
  return sha256(JSON.stringify(value));
}

const harOrd = (entry: RngJournalEntry): entry is JournaledDraw<unknown>['entry'] => Array.isArray(entry.samples);

/**
 * Kör exakt en dragning på en ny generator och kräver ett kvitto som går att räkna om.
 * Utfallet lämnas ut först när journalposten finns, med kvitto, kedja och varje draget ord.
 * Kedjan täcker alltså en dragning, inte ett bords hela följd: en dragning i en transaktion som rullas tillbaka
 * lämnar ingen post.
 * En generator som inte är secure nekas om porten inte bär allowDeterministic: true. Spärren läser inte miljön och
 * gäller därför överallt. En generator som ljuger om sitt läge syns inte här: LAS-MIG.md, "Spärren mot förutsägbar slump".
 */
export function journaledDraw<T>(random: RandomPort, operation: (rng: GameRng) => T): JournaledDraw<T> {
  if (typeof random?.rng !== 'function') throw new RandomPortError('A game-rng random port is required');
  const entries: RngJournalEntry[] = [];
  const rng = random.rng({ recordSamples: true, journal: (entry) => { entries.push(entry); } });
  if (!rng || !MODES.has(rng.mode)) throw new RandomPortError('The random port did not return a game-rng generator');
  if (rng.mode !== 'secure' && random.allowDeterministic !== true) {
    throw new RandomPortError('Deterministic game-rng modes require allowDeterministic: true on the random port');
  }
  let result: T;
  try {
    result = operation(rng);
  } catch (error) {
    // En förutsägbar provkälla som får slut på inspelade ord är ogiltig indata.
    if (error instanceof RangeError && rng.mode !== 'secure') throw new RandomPortError(error.message);
    throw error;
  }
  const [entry] = entries;
  if (entries.length !== 1 || !entry || !verifyJournal(entries).verified || entry.rngVersion !== RNG_VERSION || entry.mode !== rng.mode
    || !harOrd(entry) || entry.samples.length !== entry.words || receiptOf(entry.op, result) !== entry.receipt) {
    throw new RandomPortError('The draw has no verifiable game-rng journal entry');
  }
  return { result, entry };
}

/**
 * Kvittot som sparas bredvid ett hemligt utfall: version, källa, löpnummer, antal, kvitto och kedja.
 * Utfallet och orden förblir hemliga tills utfallet är offentligt.
 */
export function rngReceipt(entry: RngJournalEntry): RngReceipt {
  const { outcome: _outcome, samples: _samples, ...receipt } = entry;
  return receipt;
}
