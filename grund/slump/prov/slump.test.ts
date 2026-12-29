// Generatorns beteende: skalning utan modulo-fel, jämn Fisher–Yates, återspelning ur frö, säkra dragningar som
// aldrig upprepas, kvitton, kedja och vad filerna importerar. Provnamnen är de gamla, så att de går att jämföra med facit.
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { createRng, MAX_RANGE } from '../generator.ts';
import type { CreateRngOptions } from '../generator.ts';
import { canonicalJson, chainOf, genesisOf, receiptOf, RNG_VERSION, verifyJournal } from '../kvitto.ts';
import type { GameRng, RngJournalEntry } from '../kvitto.ts';
import { chiSquare, chiSquareP } from '../stickprov.ts';

const ALPHA = 0.0001;
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const seeded = (seed: string, extra: Partial<CreateRngOptions> = {}): GameRng =>
  createRng({ mode: 'seeded', seed, allowDeterministic: true, ...extra });
const replay = (samples: readonly number[], extra: Partial<CreateRngOptions> = {}): GameRng =>
  createRng({ mode: 'replay', samples, allowDeterministic: true, ...extra });
/** Indata som typerna redan nekar. */
const felaktig = (varde: unknown): never => varde as never;
const lek = (): number[] => Array.from({ length: 52 }, (_, card) => card);

test('seeded and replay modes require the explicit deterministic flag; secure refuses seeds', () => {
  assert.throws(() => createRng({ mode: 'seeded', seed: 'x' }), /allowDeterministic/);
  assert.throws(() => createRng({ mode: 'replay', samples: [1] }), /allowDeterministic/);
  assert.throws(() => createRng({ mode: 'secure', seed: 'x' }), /Secure mode/);
  assert.throws(() => createRng({ mode: 'secure', allowDeterministic: true }), /Secure mode/);
  assert.throws(() => createRng(felaktig({ mode: 'secure', forcedResult: 7 })), /Unknown RNG option/);
  assert.throws(() => createRng(felaktig({ mode: 'insecure' })), /mode/);
  assert.throws(() => seeded(''), /non-empty/);
  assert.throws(() => replay([2 ** 32]), /32-bit/);
  assert.equal(createRng({ mode: 'secure' }).mode, 'secure');
});

test('arguments outside the documented ranges are refused', () => {
  const rng = seeded('ranges');
  assert.throws(() => rng.int(5, 5), RangeError);
  assert.throws(() => rng.int(0, MAX_RANGE + 1), RangeError);
  assert.throws(() => rng.int(0.5, 3), TypeError);
  assert.throws(() => rng.shuffle(felaktig('abc')), TypeError);
  assert.throws(() => rng.drawWithoutReplacement([1, 2], 3), RangeError);
  assert.throws(() => rng.fillUint32(felaktig([0])), TypeError);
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
  const run = (seed: string) => {
    const journal: RngJournalEntry[] = [];
    const rng = seeded(seed, { journal: (entry) => { journal.push(entry); } });
    const values = [rng.int(0, 37), rng.float(), rng.shuffle(lek()), rng.drawWithoutReplacement(lek(), 5), rng.int(0, 52)];
    return { values, journal, proof: rng.proof() };
  };
  const first = run('replay-me');
  const second = run('replay-me');
  const other = run('replay-me-2');
  assert.deepEqual(second, first);
  assert.notDeepEqual(other.values, first.values);
  assert.notEqual(other.proof.receipt, first.proof.receipt);
  assert.equal(first.proof.seedHash, sha256('replay-me'));
  assert.deepEqual(first.journal.map((entry) => entry.sequence), [1, 2, 3, 4, 5]);
  assert.deepEqual(first.journal.map((entry) => entry.op), ['int', 'float', 'shuffle', 'draw', 'int']);
});

test('secure mode never repeats a sequence and names no seed', () => {
  const a = createRng({ mode: 'secure' });
  const b = createRng({ mode: 'secure' });
  const wordsA = a.fillUint32(new Uint32Array(16));
  const wordsB = b.fillUint32(new Uint32Array(16));
  assert.notDeepEqual(wordsA, wordsB);
  assert.notDeepEqual(a.fillUint32(new Uint32Array(16)), wordsA);
  assert.notDeepEqual(a.shuffle(lek()), b.shuffle(lek()));
  const proof = a.proof();
  assert.equal(proof.mode, 'secure');
  assert.equal('seedHash' in proof, false);
  assert.equal(proof.operations, 1, 'råa ord räknas men journalförs inte');
  assert.ok(proof.words >= 32 + 51);
});

test('rejection sampling discards exactly the words at or above range * floor((2^32 - 1) / range)', () => {
  for (const range of [2, 37, 416, 3 * 2 ** 30]) {
    const limit = range * Math.floor(0xffffffff / range);
    const journal: RngJournalEntry[] = [];
    const rng = replay([0xffffffff, limit, limit - 1], { journal: (entry) => { journal.push(entry); } });
    assert.equal(rng.int(0, range), (limit - 1) % range);
    assert.equal(journal[0]?.words, 3);
    assert.equal(journal[0]?.rejections, 2);
  }
  assert.throws(() => replay([0xffffffff]).int(0, 2), /exhausted/);
});

test('int is unbiased over ranges that are not powers of two (fixed seed)', () => {
  const rng = seeded('uniform-int');
  for (const range of [3, 10, 37, 416]) {
    const draws = Math.max(15000, 200 * range);
    const counts = Array.from({ length: range }, () => 0);
    for (let i = 0; i < draws; i++) counts[rng.int(0, range)]! += 1;
    const p = chiSquareP(chiSquare(counts, draws / range), range - 1);
    assert.ok(p >= ALPHA, `int(0, ${range}): chi-square p = ${p}`);
  }
});

test('no modulo bias at the rejection boundary: values below 2^30 of 3*2^30 stay at 1/3', () => {
  const rng = seeded('boundary');
  const draws = 20000;
  let low = 0;
  for (let i = 0; i < draws; i++) if (rng.int(0, 3 * 2 ** 30) < 2 ** 30) low += 1;
  // Med modulo blir andelen 1/2. 0,02 är sex standardavvikelser från 1/3.
  assert.ok(Math.abs(low / draws - 1 / 3) < 0.02, `share ${low / draws}`);
  const { words, rejections } = rng.proof();
  assert.ok(Math.abs(rejections / words - 0.25) < 0.02, `rejection rate ${rejections / words}`);
});

test('shuffle reaches every permutation equally often; a naive shuffle fails the same test', () => {
  const rng = seeded('permutations');
  const items = ['a', 'b', 'c', 'd'];
  const evenness = (shuffle: () => string[]): number => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 24000; i++) {
      const key = shuffle().join('');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const cells = [...counts.values()];
    while (cells.length < 24) cells.push(0);
    return chiSquareP(chiSquare(cells, 1000), 23);
  };
  assert.ok(evenness(() => rng.shuffle(items)) >= ALPHA);
  assert.deepEqual(items, ['a', 'b', 'c', 'd'], 'listan som skickas in ändras inte');
  // Byts varje plats mot en godtycklig (j över 0..n-1) finns 4^4 lika troliga vägar till 24 ordningar.
  const naive = (): string[] => {
    const order = [...items];
    for (let i = 0; i < order.length; i++) {
      const j = rng.int(0, order.length);
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    return order;
  };
  assert.ok(evenness(naive) < ALPHA);
});

test('drawWithoutReplacement returns distinct, in-range outcomes', () => {
  const rng = seeded('draws');
  const hand = rng.drawWithoutReplacement(lek(), 7);
  assert.equal(hand.length, 7);
  assert.equal(new Set(hand).size, 7);
  assert.deepEqual(rng.drawWithoutReplacement(lek(), 0), []);
  assert.deepEqual([...rng.drawWithoutReplacement(lek(), 52)].sort((a, b) => a - b), lek());
});

test('receipts and the chain are sha256 over the canonical outcome sequence', () => {
  const journal: RngJournalEntry[] = [];
  const rng = seeded('receipts', { journal: (entry) => { journal.push(entry); } });
  rng.shuffle([{ s: '♠', r: 'A' }, { s: '♥', r: '10' }, { s: '♦', r: 'K' }]);
  rng.drawWithoutReplacement([0, 32, 15], 1);
  rng.int(1, 7);
  let chain = sha256(`${RNG_VERSION}\nseeded\n${sha256('receipts')}`);
  assert.equal(chain, genesisOf('seeded', sha256('receipts')));
  assert.equal(journal.length, 3);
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
  const journal: RngJournalEntry[] = [];
  const rng = createRng({ mode: 'secure', journal: (entry) => { journal.push(entry); } });
  // Blandade lekar på 52 kort: två lika utfall är i praktiken omöjliga, så en omkastad ordning syns alltid.
  for (let i = 0; i < 4; i++) rng.shuffle(lek());
  const result = verifyJournal(journal);
  assert.equal(result.verified, true);
  assert.equal(result.receipt, rng.proof().receipt);
  const other = [...(journal[2]!.outcome as number[])].reverse();
  const edited = journal.map((entry, index) => (index === 2 ? { ...entry, outcome: other } : entry));
  assert.match(verifyJournal(edited).problems.join(), /entry 3: receipt/);
  assert.match(verifyJournal([journal[0]!, journal[2]!, journal[3]!]).problems.join(), /sequence 3, expected 2/);
  assert.equal(verifyJournal([journal[1]!, journal[0]!, ...journal.slice(2)]).verified, false);
  assert.equal(verifyJournal([]).verified, false);
});

test('a throwing journal fails the operation closed and leaves a sequence gap', () => {
  let calls = 0;
  const rng = seeded('closed', {
    journal: () => {
      calls += 1;
      if (calls === 1) throw Error('log unavailable');
    },
  });
  assert.throws(() => rng.int(0, 37), /log unavailable/);
  rng.int(0, 37);
  assert.equal(rng.proof().operations, 2);
});

test('recorded secure samples replay to the same outcome and the existing shoe transcript order', () => {
  const journal: RngJournalEntry[] = [];
  const rng = createRng({ mode: 'secure', recordSamples: true, journal: (entry) => { journal.push(entry); } });
  const shoe = Array.from({ length: 416 }, (_, serial) => serial + 1);
  const order = rng.shuffle(shoe);
  const entry = journal[0]!;
  const samples = entry.samples!;
  assert.equal(samples.length, entry.words);
  const replayed: RngJournalEntry[] = [];
  assert.deepEqual(replay(samples, { journal: (item) => { replayed.push(item); } }).shuffle(shoe), order);
  assert.equal(replayed[0]?.receipt, entry.receipt);
  // Skobeviset (replayShuffle i spel/blackjack/karna/skobevis.ts) läser samma ord med den här tröskeln och
  // bytesordningen, så inspelade skor går att räkna om.
  const transcript = [...shoe];
  let cursor = 0;
  for (let i = transcript.length - 1; i > 0; i--) {
    const n = i + 1;
    const max = Math.floor(0xffffffff / n) * n;
    let value: number;
    do value = samples[cursor++]!; while (value >= max);
    const j = value % n;
    [transcript[i], transcript[j]] = [transcript[j]!, transcript[i]!];
  }
  assert.equal(cursor, samples.length);
  assert.deepEqual(transcript, order);
});

// Namnet är det gamla och gäller paketets dörr. Labbets verktyg läser också filer och startar git.
test('the package uses only node:crypto and never Math.random', () => {
  const mapp = resolve(import.meta.dirname, '..');
  const las = (fil: string): string => readFileSync(resolve(mapp, fil), 'utf8');
  const filer = readdirSync(mapp).filter((fil) => /\.[cm]?[jt]s$/.test(fil)).sort();
  assert.deepEqual(filer, ['generator.ts', 'kalla.ts', 'kvitto.ts', 'stickprov.ts'], 'en ny fil ska in i det här provet');
  for (const fil of filer) assert.ok(!/Math\s*\??\.\s*random|Math\s*(?:\?\.)?\[/.test(las(fil)), `${fil} nämner Math.random`);
  // Alla import … from, export … from, import '…' och import('…').
  const importer = (fil: string): string[] => [...new Set(
    [...las(fil).matchAll(/\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(?\s*['"]([^'"]+)['"]/g)].map((traff) => (traff[1] ?? traff[2])!),
  )].sort();
  assert.deepEqual(importer('kvitto.ts'), ['node:crypto']);
  assert.deepEqual(importer('generator.ts'), ['./kvitto.ts', 'node:crypto']);
  assert.deepEqual(importer('kalla.ts'), ['./generator.ts', './kvitto.ts', 'node:crypto']);
  assert.deepEqual(importer('stickprov.ts'),
    ['./generator.ts', './kvitto.ts', 'node:child_process', 'node:crypto', 'node:fs', 'node:path'], 'labbets verktyg, utanför dörren');
  assert.match(las('kvitto.ts'), /^import \{ createHash \} from 'node:crypto';$/m, 'kvitto.ts är ren: bara createHash');
  assert.ok(!/\b(?:process|globalThis)\b/.test(las('kvitto.ts')), 'kvitto.ts läser aldrig miljön');
});
