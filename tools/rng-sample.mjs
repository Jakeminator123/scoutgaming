#!/usr/bin/env node
// Raw RNG streams for external statistical suites and a built-in self-test.
// Lab procedure, file formats and thresholds: docs/games/RNG.md.
//
//   node tools/rng-sample.mjs --count <words> --out <file.bin> [--bits <file.txt>]
//                             [--ints <file.txt> --range <min>:<maxExclusive>]
//   node tools/rng-sample.mjs --self-test [--seed <text>] [--scale <factor>]
//
// --out   <words> 32-bit words from secure mode: the CSPRNG byte stream unchanged
//         (4 bytes per word). Metadata, SHA-256 and the package version go to <out>.json.
// --bits  the same bytes as ASCII 0/1, most significant bit of each byte first.
// --ints  <words> separate int(min, maxExclusive) draws, one decimal per line.
// --self-test runs chi-square, frequency, runs and shuffle tests; every test fails
//         at p < ALPHA. --seed makes the run deterministic (seeded mode, never production);
//         --scale multiplies every sample size (0.05..1000).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, openSync, writeSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng, MAX_RANGE, RNG_VERSION } from '../packages/game-rng/index.mjs';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ALPHA = 0.0001;
const CHUNK_WORDS = 1 << 18;

// ln Γ(z), Lanczos approximation (g = 7, n = 9).
const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
function lnGamma(z) {
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  const x = z - 1;
  let sum = LANCZOS[0];
  for (let i = 1; i < LANCZOS.length; i++) sum += LANCZOS[i] / (x + i);
  const t = x + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(sum);
}

// Regularized upper incomplete gamma Q(a, x): series below a + 1, continued fraction above.
export function upperGamma(a, x) {
  if (!(a > 0) || !(x >= 0)) throw new RangeError('upperGamma requires a > 0 and x >= 0');
  if (x === 0) return 1;
  const front = Math.exp(-x + a * Math.log(x) - lnGamma(a));
  if (x < a + 1) {
    let term = 1 / a, sum = term;
    for (let n = 1; n < 100000 && Math.abs(term) > Math.abs(sum) * 1e-16; n++) sum += (term *= x / (a + n));
    return Math.max(0, 1 - sum * front);
  }
  const tiny = 1e-300;
  let b = x + 1 - a, c = 1 / tiny, d = 1 / b, h = d;
  for (let i = 1; i < 100000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const step = d * c;
    h *= step;
    if (Math.abs(step - 1) < 1e-16) break;
  }
  return front * h;
}
export const chiSquareP = (statistic, degrees) => upperGamma(degrees / 2, statistic / 2);
export const erfc = x => x >= 0 ? upperGamma(0.5, x * x) : 2 - upperGamma(0.5, x * x);

export function chiSquare(counts, expected) {
  let statistic = 0;
  for (const observed of counts) statistic += (observed - expected) ** 2 / expected;
  return statistic;
}

function result(name, detail, statistic, p) {
  return Object.freeze({ name, detail, statistic: Number(statistic.toFixed(4)), p, threshold: ALPHA, pass: p >= ALPHA });
}

function intUniformity(rng, range, draws) {
  const counts = new Array(range).fill(0);
  for (let i = 0; i < draws; i++) counts[rng.int(0, range)] += 1;
  const statistic = chiSquare(counts, draws / range);
  return result(`int(0, ${range}) chi-square`, `${draws} draws, ${range - 1} df`, statistic, chiSquareP(statistic, range - 1));
}

function spinUniformity(rng, pockets, spins) {
  const wheel = Array.from({ length: pockets }, (_, pocket) => pocket);
  const counts = new Array(pockets).fill(0);
  for (let i = 0; i < spins; i++) counts[rng.rouletteSpin(wheel).index] += 1;
  const statistic = chiSquare(counts, spins / pockets);
  return result(`rouletteSpin(${pockets} pockets) chi-square`, `${spins} spins, ${pockets - 1} df`, statistic, chiSquareP(statistic, pockets - 1));
}

// Modulo reduction of a 32-bit word into 3 * 2^30 values returns [0, 2^30) twice as
// often (probability 1/2 instead of 1/3); rejection sampling keeps it at 1/3.
function rejectionBoundary(rng, draws) {
  const range = 3 * 2 ** 30;
  let low = 0;
  for (let i = 0; i < draws; i++) if (rng.int(0, range) < 2 ** 30) low += 1;
  const z = (low - draws / 3) / Math.sqrt(draws * (1 / 3) * (2 / 3));
  return result(`int(0, 3*2^30) share below 2^30`, `${draws} draws, ${(low / draws).toFixed(4)} observed, 1/3 expected`, Math.abs(z), erfc(Math.abs(z) / Math.SQRT2));
}

function floatUniformity(rng, draws, bins = 100) {
  const counts = new Array(bins).fill(0);
  for (let i = 0; i < draws; i++) counts[Math.floor(rng.float() * bins)] += 1;
  const statistic = chiSquare(counts, draws / bins);
  return result(`float() in ${bins} bins chi-square`, `${draws} draws, ${bins - 1} df`, statistic, chiSquareP(statistic, bins - 1));
}

function rawBits(rng, words) {
  const stream = rng.fillUint32(new Uint32Array(words));
  const bytes = new Uint8Array(stream.buffer);
  const bits = new Uint8Array(bytes.length * 8);
  for (let i = 0; i < bytes.length; i++) for (let k = 0; k < 8; k++) bits[i * 8 + k] = (bytes[i] >> (7 - k)) & 1;
  return bits;
}

// Same formulas as the frequency (monobit) and runs tests in NIST SP 800-22.
function bitTests(rng, words) {
  const bits = rawBits(rng, words), n = bits.length;
  let ones = 0, runs = 1;
  for (let i = 0; i < n; i++) { ones += bits[i]; if (i && bits[i] !== bits[i - 1]) runs += 1; }
  const sum = Math.abs(2 * ones - n) / Math.sqrt(n);
  const frequency = result('raw bits frequency (monobit)', `${n} bits, ${ones} ones`, sum, erfc(sum / Math.SQRT2));
  const pi = ones / n;
  const runsP = Math.abs(pi - 0.5) >= 2 / Math.sqrt(n) ? 0
    : erfc(Math.abs(runs - 2 * n * pi * (1 - pi)) / (2 * Math.sqrt(2 * n) * pi * (1 - pi)));
  return [frequency, result('raw bits runs', `${n} bits, ${runs} runs`, runs, runsP)];
}

// Every permutation of five items should come out equally often (120 cells).
function permutationEvenness(rng, shuffles) {
  const items = [0, 1, 2, 3, 4];
  const counts = new Map();
  for (let i = 0; i < shuffles; i++) {
    const key = rng.shuffle(items).join('');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const cells = [...counts.values()];
  while (cells.length < 120) cells.push(0);
  const statistic = chiSquare(cells, shuffles / 120);
  return result('shuffle(5) permutation chi-square', `${shuffles} shuffles, 119 df`, statistic, chiSquareP(statistic, 119));
}

// Every card of a 52-card deck should land in every position equally often.
function positionEvenness(rng, shuffles, size = 52) {
  const deck = Array.from({ length: size }, (_, card) => card);
  const counts = new Array(size * size).fill(0);
  for (let i = 0; i < shuffles; i++) rng.shuffle(deck).forEach((card, position) => { counts[card * size + position] += 1; });
  const statistic = chiSquare(counts, shuffles / size);
  const degrees = (size - 1) ** 2;
  return result(`shuffle(${size}) card-position chi-square`, `${shuffles} shuffles, ${degrees} df`, statistic, chiSquareP(statistic, degrees));
}

// scale multiplies every sample size (default sizes give at least 192 expected per cell).
export function runSelfTest(rng, { scale = 1 } = {}) {
  if (!(scale >= 0.05 && scale <= 1000)) throw new RangeError('scale must be 0.05..1000');
  const n = base => Math.round(base * scale);
  return [
    intUniformity(rng, 3, n(30000)),
    intUniformity(rng, 10, n(30000)),
    intUniformity(rng, 416, n(208000)),
    spinUniformity(rng, 37, n(37000)),
    rejectionBoundary(rng, n(30000)),
    floatUniformity(rng, n(50000)),
    ...bitTests(rng, n(31250)),
    permutationEvenness(rng, n(60000)),
    positionEvenness(rng, n(10000)),
  ];
}

function packageVersion() {
  const git = args => spawnSync('git', args, { cwd: repositoryRoot, encoding: 'utf8' });
  const tree = git(['rev-parse', 'HEAD:packages/game-rng']);
  const status = git(['status', '--porcelain', '--', 'packages/game-rng']);
  return {
    packageTree: tree.status === 0 ? tree.stdout.trim() : null,
    packageClean: status.status === 0 ? status.stdout.trim() === '' : null,
  };
}

class Output {
  constructor(path) { this.path = resolve(path); this.fd = openSync(this.path, 'w'); this.hash = createHash('sha256'); this.bytes = 0; }
  write(data) { writeSync(this.fd, data); this.hash.update(data); this.bytes += data.length; }
  close() { closeSync(this.fd); return { path: this.path, bytes: this.bytes, sha256: this.hash.digest('hex') }; }
}

const BIT_TEXT = Array.from({ length: 256 }, (_, byte) => byte.toString(2).padStart(8, '0'));

export function writeSample({ count, out, bits = null, ints = null, range = null }) {
  const rng = createRng({ mode: 'secure' });
  const files = {};
  const stream = new Output(out), bitText = bits ? new Output(bits) : null;
  try {
    for (let done = 0; done < count; done += CHUNK_WORDS) {
      const words = rng.fillUint32(new Uint32Array(Math.min(CHUNK_WORDS, count - done)));
      const bytes = new Uint8Array(words.buffer);
      stream.write(bytes);
      bitText?.write(Buffer.from(Array.from(bytes, byte => BIT_TEXT[byte]).join(''), 'ascii'));
    }
  } finally {
    files.stream = stream.close();
    if (bitText) files.bits = bitText.close();
  }
  if (ints) {
    const scaled = createRng({ mode: 'secure' }), text = new Output(ints);
    try {
      for (let done = 0; done < count; done += CHUNK_WORDS) {
        const lines = [];
        for (let i = 0; i < Math.min(CHUNK_WORDS, count - done); i++) lines.push(scaled.int(range[0], range[1]));
        text.write(Buffer.from(`${lines.join('\n')}\n`, 'ascii'));
      }
    } finally {
      files.ints = { ...text.close(), min: range[0], maxExclusive: range[1], draws: count, rejections: scaled.proof().rejections };
    }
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
  const metadataPath = `${stream.path}.json`;
  const json = new Output(metadataPath);
  json.write(Buffer.from(`${JSON.stringify(metadata, null, 2)}\n`, 'utf8'));
  json.close();
  return { metadata, metadataPath };
}

function parseArguments(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--self-test') { options.selfTest = true; continue; }
    if (!['--count', '--out', '--bits', '--ints', '--range', '--seed', '--scale'].includes(flag) || i + 1 >= argv.length) {
      throw new Error(`Unknown or incomplete argument ${flag}`);
    }
    options[flag.slice(2)] = argv[++i];
  }
  return options;
}

function main(argv) {
  const options = parseArguments(argv);
  if (options.selfTest) {
    const deterministic = options.seed !== undefined;
    const rng = deterministic ? createRng({ mode: 'seeded', seed: options.seed, allowDeterministic: true }) : createRng({ mode: 'secure' });
    const scale = options.scale === undefined ? 1 : Number(options.scale);
    console.log(`${RNG_VERSION} self-test, ${deterministic ? 'seeded (deterministic, never a production source)' : 'secure'}; a test fails at p < ${ALPHA}`);
    const results = runSelfTest(rng, { scale });
    for (const test of results) console.log(`${test.pass ? 'PASS' : 'FAIL'}  p=${test.p.toPrecision(4).padEnd(10)} ${test.name} (${test.detail}; statistic ${test.statistic})`);
    const failed = results.filter(test => !test.pass).length;
    console.log(failed ? `${failed} of ${results.length} tests failed. Run again; a repeated failure is a finding.` : `All ${results.length} tests passed.`);
    return failed ? 1 : 0;
  }
  const count = Number(options.count);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('--count must be a positive integer');
  if (!options.out) throw new Error('--out is required');
  let range = null;
  if (options.ints) {
    const match = /^(-?\d+):(-?\d+)$/.exec(options.range ?? '');
    range = match && [Number(match[1]), Number(match[2])];
    if (!range || !(range[1] - range[0] >= 1 && range[1] - range[0] <= MAX_RANGE)) throw new Error(`--range must be <min>:<maxExclusive> with 1..${MAX_RANGE} values`);
  } else if (options.range) throw new Error('--range requires --ints');
  const { metadata, metadataPath } = writeSample({ count, out: options.out, bits: options.bits ?? null, ints: options.ints ?? null, range });
  console.log(JSON.stringify({ metadata: metadataPath, ...metadata.files }, null, 2));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 2; }
}
