export const RNG_VERSION: 'game-rng/1';
export const MAX_RANGE: 4294967295;
export type RngMode = 'secure' | 'seeded' | 'replay';
export type RngOperation = 'int' | 'float' | 'shuffle' | 'draw' | 'rouletteSpin';
export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export type RngIdentity = {
  readonly rngVersion: 'game-rng/1';
  readonly mode: RngMode;
  /** sha256 of the seed bytes; present only in seeded mode. */
  readonly seedHash?: string;
};

export type RngJournalEntry = RngIdentity & {
  readonly sequence: number;
  readonly op: RngOperation;
  readonly min?: number;
  readonly max?: number;
  readonly size?: number;
  readonly count?: number;
  /** 32-bit source words consumed, including rejected ones. */
  readonly words: number;
  readonly rejections: number;
  readonly outcome: JsonValue;
  /** sha256("game-rng/1\n<op>\n<canonical JSON outcome>") as hex. */
  readonly receipt: string;
  /** sha256("<previous chain>\n<receipt>"), starting from genesisOf(mode, seedHash). */
  readonly chain: string;
  /** Raw source words for replay; present only with recordSamples: true. */
  readonly samples?: readonly number[];
};

export type RngProof = RngIdentity & {
  readonly operations: number;
  readonly words: number;
  readonly rejections: number;
  /** The current chain value: a receipt over every journaled outcome in order. */
  readonly receipt: string;
};

export type CreateRngOptions = {
  mode: RngMode;
  seed?: string | Uint8Array;
  samples?: readonly number[];
  /** Required for seeded and replay; refused in secure mode. */
  allowDeterministic?: boolean;
  journal?: ((entry: RngJournalEntry) => void) | null;
  recordSamples?: boolean;
};

export type RouletteSpin<T> = { readonly index: number; readonly pocket: T };

export type GameRng = {
  readonly mode: RngMode;
  int(minInclusive: number, maxExclusive: number): number;
  float(): number;
  shuffle<T>(items: readonly T[]): T[];
  drawWithoutReplacement<T>(items: readonly T[], count: number): T[];
  rouletteSpin<T>(wheel: readonly T[]): RouletteSpin<T>;
  fillUint32(target: Uint32Array): Uint32Array;
  proof(): RngProof;
};

export type JournalVerification = {
  readonly verified: boolean;
  readonly entries: number;
  readonly receipt: string | null;
  readonly problems: readonly string[];
};

export function createRng(options: CreateRngOptions): GameRng;
export function canonicalJson(value: unknown): string;
export function receiptOf(op: string, outcome: unknown): string;
export function genesisOf(mode: RngMode, seedHash?: string | null): string;
export function chainOf(previous: string, receipt: string): string;
export function verifyJournal(entries: readonly RngJournalEntry[]): JournalVerification;
