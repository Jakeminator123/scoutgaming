// Behaviour of packages/game-rng: scaling without modulo bias, Fisher–Yates evenness,
// seeded reproducibility, secure non-repetition, receipts, replay and the source boundary.
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { canonicalJson, chainOf, createRng, genesisOf, MAX_RANGE, receiptOf, RNG_VERSION, verifyJournal } from '../../../packages/game-rng/index.mjs';
import { chiSquare, chiSquareP } from '../../../tools/rng-sample.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const packageDir = join(root, 'packages/game-rng');
const ALPHA = 0.0001;
const sha256 = text => createHash('sha256').update(text).digest('hex');
const seeded = (seed, extra = {}) => createRng({ mode: 'seeded', seed, allowDeterministic: true, ...extra });
const replay = (samples, extra = {}) => createRng({ mode: 'replay', samples, allowDeterministic: true, ...extra });

test('seeded and replay modes require the explicit deterministic flag; secure refuses seeds', () => {
  assert.throws(() => createRng({ mode: 'seeded', seed: 'x' }), /allowDeterministic/);
  assert.throws(() => createRng({ mode: 'replay', samples: [1] }), /allowDeterministic/);
  assert.throws(() => createRng({ mode: 'secure', seed: 'x' }), /Secure mode/);
  assert.throws(() => createRng({ mode: 'secure', allowDeterministic: true }), /Secure mode/);
  assert.throws(() => createRng({ mode: 'secure', forcedResult: 7 }), /Unknown RNG option/);
  assert.throws(() => createRng({ mode: 'insecure' }), /mode/);
  assert.throws(() => seeded(''), /non-empty/);
  assert.throws(() => replay([2 ** 32]), /32-bit/);
  assert.equal(createRng({ mode: 'secure' }).mode, 'secure');
});

test('arguments outside the documented ranges are refused', () => {
  const rng = seeded('ranges');
  assert.throws(() => rng.int(5, 5), RangeError);
  assert.throws(() => rng.int(0, MAX_RANGE + 1), RangeError);
  assert.throws(() => rng.int(0.5, 3), TypeError);
  assert.throws(() => rng.shuffle('abc'), TypeError);
  assert.throws(() => rng.drawWithoutReplacement([1, 2], 3), RangeError);
  assert.throws(() => rng.rouletteSpin([0]), RangeError);
  assert.throws(() => rng.fillUint32([0]), TypeError);
  assert.equal(rng.int(-3, -2), -3);
  assert.equal(rng.int(0, MAX_RANGE) < MAX_RANGE, true);
});

test('the seeded source is HMAC-SHA256 in counter mode exactly as documented', () => {
  for (const seed of ['lab-seed', 'x'.repeat(100)]) {
    const words = seeded(seed).fillUint32(new Uint32Array(24));
    for (let block = 0; block < 3; block++) {
      const message = Buffer.alloc(RNG_VERSION.length + '/seeded'.length + 8);
      message.write(`${RNG_VERSION}/seeded`);
      message.writeBigUInt64BE(BigInt(block), message.length - 8);
      const expected = createHmac('sha256', seed).update(message).digest();
      for (let i = 0; i < 8; i++) assert.equal(words[block * 8 + i], expected.readUInt32BE(4 * i));
    }
  }
});

test('the same seed gives the same sequence, journal and proof; another seed does not', () => {
  const run = seed => {
    const journal = [];
    const rng = seeded(seed, { journal: entry => journal.push(entry) });
    const deck = Array.from({ length: 52 }, (_, card) => card);
    const values = [rng.int(0, 37), rng.float(), rng.shuffle(deck), rng.drawWithoutReplacement(deck, 5), rng.rouletteSpin(deck)];
    return { values, journal, proof: rng.proof() };
  };
  const first = run('replay-me'), second = run('replay-me'), other = run('replay-me-2');
  assert.deepEqual(second, first);
  assert.notDeepEqual(other.values, first.values);
  assert.notEqual(other.proof.receipt, first.proof.receipt);
  assert.equal(first.proof.seedHash, sha256('replay-me'));
  assert.deepEqual(first.journal.map(entry => entry.sequence), [1, 2, 3, 4, 5]);
  assert.deepEqual(first.journal.map(entry => entry.op), ['int', 'float', 'shuffle', 'draw', 'rouletteSpin']);
});

test('secure mode never repeats a sequence and names no seed', () => {
  const a = createRng({ mode: 'secure' }), b = createRng({ mode: 'secure' });
  const wordsA = a.fillUint32(new Uint32Array(16)), wordsB = b.fillUint32(new Uint32Array(16));
  assert.notDeepEqual(wordsA, wordsB);
  assert.notDeepEqual(a.fillUint32(new Uint32Array(16)), wordsA);
  const deck = Array.from({ length: 52 }, (_, card) => card);
  assert.notDeepEqual(a.shuffle(deck), b.shuffle(deck));
  const proof = a.proof();
  assert.equal(proof.mode, 'secure');
  assert.equal('seedHash' in proof, false);
  assert.equal(proof.operations, 1, 'raw words are counted but not journaled');
  assert.ok(proof.words >= 32 + 51);
});

test('rejection sampling discards exactly the words at or above range * floor((2^32 - 1) / range)', () => {
  for (const range of [2, 37, 416, 3 * 2 ** 30]) {
    const limit = range * Math.floor(0xFFFFFFFF / range);
    const journal = [];
    const rng = replay([0xFFFFFFFF, limit, limit - 1], { journal: entry => journal.push(entry) });
    assert.equal(rng.int(0, range), (limit - 1) % range);
    assert.equal(journal[0].words, 3);
    assert.equal(journal[0].rejections, 2);
  }
  assert.throws(() => replay([0xFFFFFFFF]).int(0, 2), /exhausted/);
});

test('int is unbiased over ranges that are not powers of two (fixed seed)', () => {
  const rng = seeded('uniform-int');
  for (const range of [3, 10, 37, 416]) {
    const draws = Math.max(15000, 200 * range);
    const counts = new Array(range).fill(0);
    for (let i = 0; i < draws; i++) counts[rng.int(0, range)] += 1;
    const p = chiSquareP(chiSquare(counts, draws / range), range - 1);
    assert.ok(p >= ALPHA, `int(0, ${range}): chi-square p = ${p}`);
  }
});

test('no modulo bias at the rejection boundary: values below 2^30 of 3*2^30 stay at 1/3', () => {
  const rng = seeded('boundary');
  const draws = 20000;
  let low = 0;
  for (let i = 0; i < draws; i++) if (rng.int(0, 3 * 2 ** 30) < 2 ** 30) low += 1;
  // Modulo reduction gives 1/2 here; 0.02 is six standard deviations from 1/3.
  assert.ok(Math.abs(low / draws - 1 / 3) < 0.02, `share ${low / draws}`);
  const { words, rejections } = rng.proof();
  assert.ok(Math.abs(rejections / words - 0.25) < 0.02, `rejection rate ${rejections / words}`);
});

test('shuffle reaches every permutation equally often; a naive shuffle fails the same test', () => {
  const rng = seeded('permutations');
  const items = ['a', 'b', 'c', 'd'];
  const evenness = shuffle => {
    const counts = new Map();
    for (let i = 0; i < 24000; i++) {
      const key = shuffle().join('');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const cells = [...counts.values()];
    while (cells.length < 24) cells.push(0);
    return chiSquareP(chiSquare(cells, 1000), 23);
  };
  assert.ok(evenness(() => rng.shuffle(items)) >= ALPHA);
  assert.deepEqual(items, ['a', 'b', 'c', 'd'], 'the input is not changed');
  // Swapping with any position (j over 0..n-1) gives 4^4 equally likely paths onto 24 orders.
  const naive = () => {
    const order = [...items];
    for (let i = 0; i < order.length; i++) {
      const j = rng.int(0, order.length);
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  };
  assert.ok(evenness(naive) < ALPHA);
});

test('drawWithoutReplacement and rouletteSpin return distinct, in-range outcomes', () => {
  const rng = seeded('draws');
  const deck = Array.from({ length: 52 }, (_, card) => card);
  const hand = rng.drawWithoutReplacement(deck, 7);
  assert.equal(hand.length, 7);
  assert.equal(new Set(hand).size, 7);
  assert.deepEqual(rng.drawWithoutReplacement(deck, 0), []);
  assert.deepEqual([...rng.drawWithoutReplacement(deck, 52)].sort((a, b) => a - b), deck);
  const spin = rng.rouletteSpin(['zero', 'one', 'two']);
  assert.equal(spin.pocket, ['zero', 'one', 'two'][spin.index]);
});

test('receipts and the chain are sha256 over the canonical outcome sequence', () => {
  const journal = [];
  const rng = seeded('receipts', { journal: entry => journal.push(entry) });
  rng.shuffle([{ s: '♠', r: 'A' }, { s: '♥', r: '10' }, { s: '♦', r: 'K' }]);
  rng.rouletteSpin([0, 32, 15]);
  rng.int(1, 7);
  let chain = sha256(`${RNG_VERSION}\nseeded\n${sha256('receipts')}`);
  assert.equal(chain, genesisOf('seeded', sha256('receipts')));
  for (const entry of journal) {
    assert.equal(entry.receipt, sha256(`${RNG_VERSION}\n${entry.op}\n${canonicalJson(entry.outcome)}`));
    chain = sha256(`${chain}\n${entry.receipt}`);
    assert.equal(entry.chain, chain);
    assert.equal(entry.rngVersion, RNG_VERSION);
    assert.equal(entry.mode, 'seeded');
    assert.ok(entry.words >= 1);
  }
  assert.equal(rng.proof().receipt, chain);
  assert.equal(canonicalJson({ s: '♠', r: 'A' }), '{"r":"A","s":"♠"}');
  assert.equal(receiptOf('int', 4), sha256(`${RNG_VERSION}\nint\n4`));
  assert.equal(chainOf('a', 'b'), sha256('a\nb'));
  assert.throws(() => canonicalJson({ at: new Date(0) }), /JSON data/);
  assert.throws(() => canonicalJson([Number.NaN]), /finite/);
});

test('verifyJournal accepts an intact journal and finds edits, gaps and reordering', () => {
  const journal = [];
  const rng = createRng({ mode: 'secure', journal: entry => journal.push(entry) });
  for (let i = 0; i < 4; i++) rng.rouletteSpin(Array.from({ length: 37 }, (_, pocket) => pocket));
  const result = verifyJournal(journal);
  assert.equal(result.verified, true);
  assert.equal(result.receipt, rng.proof().receipt);
  const other = (journal[2].outcome.index + 1) % 37;
  const edited = journal.map((entry, index) => index === 2 ? { ...entry, outcome: { index: other, pocket: other } } : entry);
  assert.match(verifyJournal(edited).problems.join(), /entry 3: receipt/);
  assert.match(verifyJournal([journal[0], journal[2], journal[3]]).problems.join(), /sequence 3, expected 2/);
  assert.equal(verifyJournal([journal[1], journal[0], ...journal.slice(2)]).verified, false);
  assert.equal(verifyJournal([]).verified, false);
});

test('a throwing journal fails the operation closed and leaves a sequence gap', () => {
  let calls = 0;
  const rng = seeded('closed', { journal: () => { calls += 1; if (calls === 1) throw Error('log unavailable'); } });
  assert.throws(() => rng.int(0, 37), /log unavailable/);
  rng.int(0, 37);
  assert.equal(rng.proof().operations, 2);
});

test('recorded secure samples replay to the same outcome and the existing shoe transcript order', () => {
  const journal = [];
  const rng = createRng({ mode: 'secure', recordSamples: true, journal: entry => journal.push(entry) });
  const shoe = Array.from({ length: 416 }, (_, serial) => serial + 1);
  const order = rng.shuffle(shoe);
  const [entry] = journal;
  assert.equal(entry.samples.length, entry.words);
  const replayed = [];
  assert.deepEqual(replay(entry.samples, { journal: item => replayed.push(item) }).shuffle(shoe), order);
  assert.equal(replayed[0].receipt, entry.receipt);
  // The shoe proof (games/blackjack/shoe-proof.mjs replayShuffle) reads the same samples
  // with this threshold and swap order, so recorded shoes keep verifying after integration.
  const transcript = [...shoe];
  let cursor = 0;
  for (let i = transcript.length - 1; i > 0; i--) {
    const n = i + 1, max = Math.floor(0xFFFFFFFF / n) * n;
    let value;
    do value = entry.samples[cursor++]; while (value >= max);
    const j = value % n;
    [transcript[i], transcript[j]] = [transcript[j], transcript[i]];
  }
  assert.equal(cursor, entry.samples.length);
  assert.deepEqual(transcript, order);
});

test('the package uses only node:crypto and never Math.random', () => {
  const files = readdirSync(packageDir, { recursive: true }).filter(name => /\.m?[jt]s$/.test(name));
  assert.ok(files.includes('index.mjs') && files.includes('index.d.mts'));
  for (const name of files) {
    const source = readFileSync(join(packageDir, name), 'utf8');
    assert.ok(!/Math\s*\.\s*random|Math\s*\[\s*['"`]random/.test(source), `${name} mentions Math.random`);
    const imports = [...source.matchAll(/\bfrom\s+['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g)].map(match => match[1] ?? match[2]);
    assert.deepEqual([...new Set(imports)].filter(specifier => specifier !== 'node:crypto'), [], `${name} imports more than node:crypto`);
  }
  assert.ok(!/Math\s*\.\s*random/.test(readFileSync(join(root, 'tools/rng-sample.mjs'), 'utf8')), 'tools/rng-sample.mjs mentions Math.random');
});
