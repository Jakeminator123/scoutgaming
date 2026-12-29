// Labbets verktyg: rå ström till fil och ett inbyggt självtest. Står inte i paketets dörr.
// Filformat, gränser och hur ett labb kör dem: LAS-MIG.md.
//
//   node grund/slump/stickprov.ts --count <ord> --out <fil.bin> [--bits <fil.txt>]
//                                 [--ints <fil.txt> --range <min>:<maxExclusive>]
//   node grund/slump/stickprov.ts --self-test [--seed <text>] [--scale <faktor>]
//
// --out        <ord> 32-bitarsord ur läget secure: källans byteström oförändrad, 4 byte per ord.
//              Metadata, SHA-256 och paketets version hamnar i <out>.json.
// --bits       samma bytes som tecknen 0 och 1, mest signifikant bit först i varje byte.
// --ints       <ord> separata int(min, maxExclusive), ett decimaltal per rad.
// --self-test  chi-två, frekvens, runs och blandning. Varje prov underkänns vid p < ALPHA.
//              --seed gör körningen förutsägbar (läget seeded, aldrig drift).
//              --scale multiplicerar varje stickprovs storlek (0.05..1000).
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, openSync, rmSync, writeSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRng, MAX_RANGE } from './generator.ts';
import { RNG_VERSION } from './kvitto.ts';
import type { GameRng } from './kvitto.ts';

const repositoryRoot = resolve(import.meta.dirname, '../..');
export const ALPHA = 0.0001;
const CHUNK_WORDS = 1 << 18;

export type Testresultat = {
  readonly name: string; readonly detail: string; readonly statistic: number;
  readonly p: number; readonly threshold: number; readonly pass: boolean;
};

// ln Γ(z), Lanczos approximation (g = 7, n = 9).
const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
function lnGamma(z: number): number {
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  const x = z - 1;
  let sum = LANCZOS[0]!;
  for (let i = 1; i < LANCZOS.length; i++) sum += LANCZOS[i]! / (x + i);
  const t = x + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(sum);
}

/** Regulariserad övre ofullständig gammafunktion Q(a, x): serie under a + 1, kedjebråk över. */
export function upperGamma(a: number, x: number): number {
  if (!(a > 0) || !(x >= 0)) throw new RangeError('upperGamma requires a > 0 and x >= 0');
  if (x === 0) return 1;
  const front = Math.exp(-x + a * Math.log(x) - lnGamma(a));
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n < 100000 && Math.abs(term) > Math.abs(sum) * 1e-16; n++) sum += (term *= x / (a + n));
    return Math.max(0, 1 - sum * front);
  }
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 100000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const step = d * c;
    h *= step;
    if (Math.abs(step - 1) < 1e-16) break;
  }
  return front * h;
}
export const chiSquareP = (statistic: number, degrees: number): number => upperGamma(degrees / 2, statistic / 2);
export const erfc = (x: number): number => (x >= 0 ? upperGamma(0.5, x * x) : 2 - upperGamma(0.5, x * x));

const zeros = (length: number): number[] => Array.from({ length }, () => 0);

export function chiSquare(counts: readonly number[], expected: number): number {
  let statistic = 0;
  for (const observed of counts) statistic += (observed - expected) ** 2 / expected;
  return statistic;
}

function result(name: string, detail: string, statistic: number, p: number): Testresultat {
  return Object.freeze({ name, detail, statistic: Number(statistic.toFixed(4)), p, threshold: ALPHA, pass: p >= ALPHA });
}

function intUniformity(rng: GameRng, range: number, draws: number): Testresultat {
  const counts = zeros(range);
  for (let i = 0; i < draws; i++) counts[rng.int(0, range)]! += 1;
  const statistic = chiSquare(counts, draws / range);
  return result(`int(0, ${range}) chi-square`, `${draws} draws, ${range - 1} df`, statistic, chiSquareP(statistic, range - 1));
}

// Räknas ett 32-bitarsord om med modulo till 3 * 2^30 värden blir [0, 2^30) dubbelt så vanligt
// (sannolikhet 1/2 i stället för 1/3). Förkastning håller andelen på 1/3.
function rejectionBoundary(rng: GameRng, draws: number): Testresultat {
  const range = 3 * 2 ** 30;
  let low = 0;
  for (let i = 0; i < draws; i++) if (rng.int(0, range) < 2 ** 30) low += 1;
  const z = (low - draws / 3) / Math.sqrt(draws * (1 / 3) * (2 / 3));
  return result('int(0, 3*2^30) share below 2^30', `${draws} draws, ${(low / draws).toFixed(4)} observed, 1/3 expected`,
    Math.abs(z), erfc(Math.abs(z) / Math.SQRT2));
}

function floatUniformity(rng: GameRng, draws: number, bins = 100): Testresultat {
  const counts = zeros(bins);
  for (let i = 0; i < draws; i++) counts[Math.floor(rng.float() * bins)]! += 1;
  const statistic = chiSquare(counts, draws / bins);
  return result(`float() in ${bins} bins chi-square`, `${draws} draws, ${bins - 1} df`, statistic, chiSquareP(statistic, bins - 1));
}

function rawBits(rng: GameRng, words: number): Uint8Array {
  const stream = rng.fillUint32(new Uint32Array(words));
  const bytes = new Uint8Array(stream.buffer);
  const bits = new Uint8Array(bytes.length * 8);
  for (let i = 0; i < bytes.length; i++) for (let k = 0; k < 8; k++) bits[i * 8 + k] = (bytes[i]! >> (7 - k)) & 1;
  return bits;
}

// Samma formler som frekvensprovet (monobit) och runs-provet i NIST SP 800-22.
function bitTests(rng: GameRng, words: number): Testresultat[] {
  const bits = rawBits(rng, words);
  const n = bits.length;
  let ones = 0;
  let runs = 1;
  for (let i = 0; i < n; i++) {
    ones += bits[i]!;
    if (i && bits[i] !== bits[i - 1]) runs += 1;
  }
  const sum = Math.abs(2 * ones - n) / Math.sqrt(n);
  const frequency = result('raw bits frequency (monobit)', `${n} bits, ${ones} ones`, sum, erfc(sum / Math.SQRT2));
  const pi = ones / n;
  const runsP = Math.abs(pi - 0.5) >= 2 / Math.sqrt(n) ? 0
    : erfc(Math.abs(runs - 2 * n * pi * (1 - pi)) / (2 * Math.sqrt(2 * n) * pi * (1 - pi)));
  return [frequency, result('raw bits runs', `${n} bits, ${runs} runs`, runs, runsP)];
}

// Varje ordning av fem element ska komma lika ofta (120 rutor).
function permutationEvenness(rng: GameRng, shuffles: number): Testresultat {
  const items = [0, 1, 2, 3, 4];
  const counts = new Map<string, number>();
  for (let i = 0; i < shuffles; i++) {
    const key = rng.shuffle(items).join('');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const cells = [...counts.values()];
  while (cells.length < 120) cells.push(0);
  const statistic = chiSquare(cells, shuffles / 120);
  return result('shuffle(5) permutation chi-square', `${shuffles} shuffles, 119 df`, statistic, chiSquareP(statistic, 119));
}

// Varje kort i en lek på 52 ska hamna lika ofta på varje plats.
function positionEvenness(rng: GameRng, shuffles: number, size = 52): Testresultat {
  const deck = Array.from({ length: size }, (_, card) => card);
  const counts = zeros(size * size);
  for (let i = 0; i < shuffles; i++) rng.shuffle(deck).forEach((card, position) => { counts[card * size + position]! += 1; });
  const statistic = chiSquare(counts, shuffles / size);
  const degrees = (size - 1) ** 2;
  return result(`shuffle(${size}) card-position chi-square`, `${shuffles} shuffles, ${degrees} df`, statistic, chiSquareP(statistic, degrees));
}

/** scale multiplicerar varje stickprovs storlek. Med scale 1 väntas minst 192 träffar per ruta. */
export function runSelfTest(rng: GameRng, { scale = 1 }: { scale?: number } = {}): Testresultat[] {
  if (!(scale >= 0.05 && scale <= 1000)) throw new RangeError('scale must be 0.05..1000');
  const n = (base: number): number => Math.round(base * scale);
  return [
    intUniformity(rng, 3, n(30000)),
    intUniformity(rng, 10, n(30000)),
    intUniformity(rng, 416, n(208000)),
    // Rad 4 var förr ett snurr på 37 fickor. Samma ord dras, så facit i prov/facit.json gäller.
    intUniformity(rng, 37, n(37000)),
    rejectionBoundary(rng, n(30000)),
    floatUniformity(rng, n(50000)),
    ...bitTests(rng, n(31250)),
    permutationEvenness(rng, n(60000)),
    positionEvenness(rng, n(10000)),
  ];
}

/** Självtestets första rad. Skrivs innan proven börjar, eftersom en stor --scale tar tid. */
export function selfTestHeader(deterministic: boolean): string {
  return `${RNG_VERSION} self-test, ${deterministic ? 'seeded (deterministic, never a production source)' : 'secure'}; a test fails at p < ${ALPHA}`;
}

/** Självtestets övriga rader: en per prov och sist en sammanfattning. */
export function selfTestReport(results: readonly Testresultat[]): string[] {
  const failed = results.filter((test) => !test.pass).length;
  return [
    ...results.map((test) => `${test.pass ? 'PASS' : 'FAIL'}  p=${test.p.toPrecision(4).padEnd(10)} ${test.name} (${test.detail}; statistic ${test.statistic})`),
    failed ? `${failed} of ${results.length} tests failed. Run again; a repeated failure is a finding.` : `All ${results.length} tests passed.`,
  ];
}

function packageVersion(): { packageTree: string | null; packageClean: boolean | null } {
  const git = (args: string[]): SpawnSyncReturns<string> => spawnSync('git', args, { cwd: repositoryRoot, encoding: 'utf8' });
  const tree = git(['rev-parse', 'HEAD:grund/slump']);
  const status = git(['status', '--porcelain', '--', 'grund/slump']);
  return {
    packageTree: tree.status === 0 ? tree.stdout.trim() : null,
    packageClean: status.status === 0 ? status.stdout.trim() === '' : null,
  };
}

type Filuppgift = { path: string; bytes: number; sha256: string };
type Skalad = Filuppgift & { min: number; maxExclusive: number; draws: number; rejections: number };

class Output {
  readonly path: string;
  readonly #fd: number;
  readonly #hash = createHash('sha256');
  #bytes = 0;
  #stangd = false;
  constructor(path: string) {
    this.path = resolve(path);
    this.#fd = openSync(this.path, 'w');
  }
  write(data: Uint8Array): void {
    writeSync(this.#fd, data);
    this.#hash.update(data);
    this.#bytes += data.length;
  }
  close(): Filuppgift {
    this.#stang();
    return { path: this.path, bytes: this.#bytes, sha256: this.#hash.digest('hex') };
  }
  /** Stänger filen om den är öppen och tar bort den. */
  discard(): void {
    this.#stang();
    rmSync(this.path, { force: true });
  }
  #stang(): void {
    if (this.#stangd) return;
    this.#stangd = true;
    closeSync(this.#fd);
  }
}

const BIT_TEXT = Array.from({ length: 256 }, (_, byte) => byte.toString(2).padStart(8, '0'));

export type Stickprov = {
  count: number; out: string; bits?: string | null; ints?: string | null; range?: readonly [number, number] | null;
};

/** Alla filer öppnas innan något dras. Ett fel på vägen tar bort dem, så att ett halvt stickprov aldrig ser helt ut. */
export function writeSample({ count, out, bits = null, ints = null, range = null }: Stickprov) {
  if (ints && !range) throw new Error('--ints requires --range');
  const rng = createRng({ mode: 'secure' });
  const files: { stream?: Filuppgift; bits?: Filuppgift; ints?: Skalad } = {};
  const opened: Output[] = [];
  const open = (path: string): Output => {
    const output = new Output(path);
    opened.push(output);
    return output;
  };
  try {
    const stream = open(out);
    const bitText = bits ? open(bits) : null;
    const text = ints ? open(ints) : null;
    for (let done = 0; done < count; done += CHUNK_WORDS) {
      const words = rng.fillUint32(new Uint32Array(Math.min(CHUNK_WORDS, count - done)));
      const bytes = new Uint8Array(words.buffer);
      stream.write(bytes);
      bitText?.write(Buffer.from(Array.from(bytes, (byte) => BIT_TEXT[byte]).join(''), 'ascii'));
    }
    files.stream = stream.close();
    if (bitText) files.bits = bitText.close();
    if (text && range) {
      const scaled = createRng({ mode: 'secure' });
      for (let done = 0; done < count; done += CHUNK_WORDS) {
        const lines: number[] = [];
        for (let i = 0; i < Math.min(CHUNK_WORDS, count - done); i++) lines.push(scaled.int(range[0], range[1]));
        text.write(Buffer.from(`${lines.join('\n')}\n`, 'ascii'));
      }
      files.ints = { ...text.close(), min: range[0], maxExclusive: range[1], draws: count, rejections: scaled.proof().rejections };
    }
  } catch (error) {
    for (const output of opened) output.discard();
    throw error;
  }
  const metadata = {
    rngVersion: RNG_VERSION, mode: 'secure', words: count,
    byteOrder: 'CSPRNG bytes unchanged; read as 32-bit integers they are little-endian on x86-64 and arm64',
    bitOrder: 'ASCII file: most significant bit of each byte first',
    ...packageVersion(),
    node: process.versions.node, openssl: process.versions.openssl,
    createdAt: new Date().toISOString(),
    files,
  };
  const metadataPath = `${resolve(out)}.json`;
  const json = new Output(metadataPath);
  json.write(Buffer.from(`${JSON.stringify(metadata, null, 2)}\n`, 'utf8'));
  json.close();
  return { metadata, metadataPath };
}

type Val = Partial<Record<'count' | 'out' | 'bits' | 'ints' | 'range' | 'seed' | 'scale', string>> & { selfTest?: boolean };

function parseArguments(argv: readonly string[]): Val {
  const options: Val = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]!;
    if (flag === '--self-test') {
      options.selfTest = true;
      continue;
    }
    if (!['--count', '--out', '--bits', '--ints', '--range', '--seed', '--scale'].includes(flag) || i + 1 >= argv.length) {
      throw new Error(`Unknown or incomplete argument ${flag}`);
    }
    options[flag.slice(2) as Exclude<keyof Val, 'selfTest'>] = argv[++i]!;
  }
  return options;
}

function main(argv: readonly string[]): number {
  const options = parseArguments(argv);
  if (options.selfTest) {
    const deterministic = options.seed !== undefined;
    const rng = options.seed === undefined ? createRng({ mode: 'secure' })
      : createRng({ mode: 'seeded', seed: options.seed, allowDeterministic: true });
    console.log(selfTestHeader(deterministic));
    const results = runSelfTest(rng, { scale: options.scale === undefined ? 1 : Number(options.scale) });
    console.log(selfTestReport(results).join('\n'));
    return results.every((test) => test.pass) ? 0 : 1;
  }
  const count = Number(options.count);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('--count must be a positive integer');
  if (!options.out) throw new Error('--out is required');
  let range: [number, number] | null = null;
  if (options.ints) {
    const match = /^(-?\d+):(-?\d+)$/.exec(options.range ?? '');
    range = match && [Number(match[1]), Number(match[2])];
    if (!range || !(range[1] - range[0] >= 1 && range[1] - range[0] <= MAX_RANGE)) {
      throw new Error(`--range must be <min>:<maxExclusive> with 1..${MAX_RANGE} values`);
    }
  } else if (options.range) throw new Error('--range requires --ints');
  const { metadata, metadataPath } = writeSample({
    count, out: options.out, bits: options.bits ?? null, ints: options.ints ?? null, range,
  });
  console.log(JSON.stringify({ metadata: metadataPath, ...metadata.files }, null, 2));
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 2;
  }
}
