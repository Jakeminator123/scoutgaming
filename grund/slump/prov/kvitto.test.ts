// journaledDraw lämnar bara ut ett utfall vars kvitto går att räkna om, och digest håller nycklarnas ordning.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createRng } from '../generator.ts';
import {
  canonicalJson, chainOf, digest, genesisOf, journaledDraw, RandomPortError, receiptOf, RNG_VERSION, rngReceipt, verifyJournal,
} from '../kvitto.ts';
import type { GameRng, RandomPort, RngJournalEntry, RngMode, RngSettings } from '../kvitto.ts';

const OBEVISAD = { name: 'RandomPortError', message: 'The draw has no verifiable game-rng journal entry' };
const FORUTSAGBAR = { name: 'RandomPortError', message: 'Deterministic game-rng modes require allowDeterministic: true on the random port' };
const omarkt = (rng: RandomPort['rng']): RandomPort => ({ rng, nonce: () => '', uuid: () => '' });
const portMed = (rng: RandomPort['rng']): RandomPort => ({ ...omarkt(rng), allowDeterministic: true });
const seedad = (settings: RngSettings = {}): GameRng => createRng({ mode: 'seeded', seed: 'kvitto', allowDeterministic: true, ...settings });
const port = portMed(seedad);
/** En port som ändrar posten innan den når journalen. */
const forfalskad = (andra: (entry: RngJournalEntry) => object): RandomPort => portMed((settings = {}) =>
  seedad({ ...settings, journal: (entry) => settings.journal?.(andra(entry) as RngJournalEntry) }));

test('en dragning ger utfallet, posten med orden och ett kvitto som går att räkna om', () => {
  const { result, entry } = journaledDraw(port, (rng) => rng.shuffle(['a', 'b', 'c', 'd']));
  assert.deepEqual(entry.outcome, result);
  assert.equal(entry.samples.length, entry.words);
  assert.equal(entry.sequence, 1);
  assert.equal(verifyJournal([entry]).verified, true);
  const igen = createRng({ mode: 'replay', samples: entry.samples, allowDeterministic: true });
  assert.deepEqual(igen.shuffle(['a', 'b', 'c', 'd']), result);
});

test('ingen dragning, två dragningar och ett annat utfall än det dragna nekas', () => {
  assert.throws(() => journaledDraw(port, () => 7), OBEVISAD);
  assert.throws(() => journaledDraw(port, (rng) => [rng.int(0, 9), rng.int(0, 9)]), OBEVISAD);
  assert.throws(() => journaledDraw(port, (rng) => rng.int(0, 9) + 1), OBEVISAD);
  // En extra dragning som inte lämnas ut är ett utfall som kastats i tysthet.
  const forstAvTva = (rng: GameRng): number => {
    const forst = rng.int(0, 9);
    rng.int(0, 9);
    return forst;
  };
  assert.throws(() => journaledDraw(port, forstAvTva), OBEVISAD);
  assert.throws(() => journaledDraw(port, (rng) => rng.fillUint32(new Uint32Array(1))[0]), OBEVISAD);
});

test('en ändrad journalpost nekas', () => {
  const dra = (rng: GameRng): number => rng.int(0, 1000);
  assert.equal(typeof journaledDraw(forfalskad((entry) => entry), dra).result, 'number');
  const andringar: ((entry: RngJournalEntry) => object)[] = [
    (entry) => ({ ...entry, outcome: 1000 }),
    (entry) => ({ ...entry, receipt: 'f'.repeat(64) }),
    (entry) => ({ ...entry, chain: 'f'.repeat(64) }),
    (entry) => ({ ...entry, sequence: 2 }),
    (entry) => ({ ...entry, mode: 'secure' }),
    (entry) => ({ ...entry, rngVersion: 'game-rng/2' }),
    (entry) => ({ ...entry, samples: undefined }),
    (entry) => ({ ...entry, samples: [...entry.samples!, 1] }),
  ];
  const utkladd = portMed((settings) => ({ ...seedad(settings), mode: 'secure' }));
  assert.throws(() => journaledDraw(utkladd, dra), OBEVISAD, 'en generator med frö kan inte utge sig för att vara säker');
  andringar.forEach((andra, nummer) => assert.throws(() => journaledDraw(forfalskad(andra), dra), OBEVISAD, `ändring ${nummer}`));
});

// Skydd S2: createRng nekar bara det den själv skapar. Den här generatorn är skriven för hand, och kvittot går att räkna om.
test('en förutsägbar generator nekas om porten inte är märkt, också utan createRng och i alla miljöer', (t) => {
  let dragna = 0;
  const egen = (mode: RngMode): RandomPort['rng'] => ({ journal } = {}) => ({
    mode,
    int() {
      dragna += 1;
      const receipt = receiptOf('int', 4);
      journal?.({
        rngVersion: RNG_VERSION, mode, sequence: 1, op: 'int', min: 0, max: 9, words: 1, rejections: 0,
        outcome: 4, receipt, chain: chainOf(genesisOf(mode), receipt), samples: [4],
      });
      return 4;
    },
  }) as Partial<GameRng> as GameRng;
  const dra = (rng: GameRng): number => rng.int(0, 9);
  const forut = process.env.NODE_ENV;
  t.after(() => { if (forut === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = forut; });
  for (const miljo of ['production', 'test']) {
    process.env.NODE_ENV = miljo;
    for (const mode of ['seeded', 'replay'] as const) {
      dragna = 0;
      assert.throws(() => journaledDraw(omarkt(egen(mode)), dra), FORUTSAGBAR, `${mode} i ${miljo}`);
      for (const annat of [false, 1, 'true']) {
        assert.throws(() => journaledDraw({ ...omarkt(egen(mode)), allowDeterministic: annat as never }, dra), FORUTSAGBAR);
      }
      assert.equal(dragna, 0, 'nekas före dragningen');
      assert.equal(journaledDraw(portMed(egen(mode)), dra).entry.mode, mode, 'bara märkningen skiljer');
    }
  }
  assert.throws(() => journaledDraw(omarkt(seedad), dra), FORUTSAGBAR);
  assert.equal(journaledDraw(port, dra).entry.mode, 'seeded');
});

test('en port utan generator nekas, och en återspelning som tar slut är ogiltig indata', () => {
  assert.throws(() => journaledDraw(undefined as never, () => 0), { name: 'RandomPortError', message: 'A game-rng random port is required' });
  assert.throws(() => journaledDraw({} as never, () => 0), RandomPortError);
  for (const annat of [null, {}, { mode: 'egen' }]) {
    assert.throws(() => journaledDraw(portMed(() => annat as never), () => 0),
      { name: 'RandomPortError', message: 'The random port did not return a game-rng generator' });
  }
  const kort = portMed((settings) => createRng({ mode: 'replay', samples: [5], allowDeterministic: true, ...settings }));
  assert.throws(() => journaledDraw(kort, (rng) => rng.shuffle([1, 2, 3])), { name: 'RandomPortError', message: 'Replay samples exhausted' });
});

test('verifyJournal finner byte av källa och version mitt i en journal', () => {
  const journal: RngJournalEntry[] = [];
  const rng = seedad({ journal: (entry) => { journal.push(entry); } });
  for (let i = 0; i < 3; i++) rng.int(0, 1000);
  const med = (andring: object): string => verifyJournal(journal.map((entry, i) => (i === 1 ? { ...entry, ...andring } : entry))).problems.join();
  assert.equal(med({}), '');
  assert.equal(med({ mode: 'secure' }), 'entry 2: source changed');
  assert.equal(med({ seedHash: 'f'.repeat(64) }), 'entry 2: source changed');
  assert.equal(med({ rngVersion: 'game-rng/2' }), 'entry 2: rngVersion game-rng/2');
  assert.match(med({ outcome: Number.NaN }), /^entry 2: Receipt values must be finite numbers/);
});

test('kvittot bär varken utfallet eller orden, och fälten står i samma ordning som i posten', () => {
  const { entry } = journaledDraw(port, (rng) => rng.shuffle([1, 2, 3]));
  assert.deepEqual(Object.keys(rngReceipt(entry)),
    ['rngVersion', 'mode', 'seedHash', 'sequence', 'op', 'size', 'words', 'rejections', 'receipt', 'chain']);
});

test('digest räknar med nycklarnas ordning och canonicalJson gör det inte', () => {
  const ab = { a: 1, b: [2, { d: '♠', c: null }] };
  const ba = { b: [2, { c: null, d: '♠' }], a: 1 };
  assert.equal(digest(ab), createHash('sha256').update('{"a":1,"b":[2,{"d":"♠","c":null}]}').digest('hex'));
  assert.notEqual(digest(ab), digest(ba));
  assert.equal(canonicalJson(ab), canonicalJson(ba));
});
