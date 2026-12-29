import assert from 'node:assert/strict';
import test from 'node:test';
import { innehallshash, kanoniskJson, klonaJson, provaRevision } from '../kanonisk.ts';

const ogiltig = { name: 'Lagringsfel', kod: 'ogiltig_data', status: 422 };

test('samma innehåll ger samma text oavsett nycklarnas ordning', () => {
  const a = { bord: { id: 'b1', platser: [3, 1, 2] }, aktiv: true, insats: 2_500 };
  const b = { insats: 2_500, aktiv: true, bord: { platser: [3, 1, 2], id: 'b1' } };
  assert.equal(kanoniskJson(a), '{"aktiv":true,"bord":{"id":"b1","platser":[3,1,2]},"insats":2500}');
  assert.equal(kanoniskJson(b), kanoniskJson(a));
  assert.equal(innehallshash(b), innehallshash(a));
  // En listas ordning är innehåll.
  assert.notEqual(innehallshash({ ...a, bord: { id: 'b1', platser: [1, 2, 3] } }), innehallshash(a));
});

test('hashen är densamma som i den gamla koden för tre fasta värden', () => {
  // Räknade med studioContentHash i packages/studio-registry/server/storage-contract.mjs på 09a3002b.
  const facit: readonly (readonly [unknown, string])[] = [
    [{ b: 2, a: [1, 'två', null, true], å: { z: -1.5, y: '' } }, 'fc84986238d9a53f81a7bfe9127811f367ee517e2ecf88497af2ed85ff0981a1'],
    [[], '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
    [
      { bord: 'bord-1', insats: 2500, spelare: ['a1', 'b1'], text: 'rad\nett "citat" \u2028 😀' },
      'a787351487f8387a5deabb8ca1cc4cb3454e3e4f12c235a29ae95edd0b751b33',
    ],
  ];
  for (const [varde, hash] of facit) assert.equal(innehallshash(varde), hash);
});

test('det som JSON inte kan bära troget nekas', () => {
  const cykel: Record<string, unknown> = {};
  cykel.sig = cykel;
  const hal = [1, 2, 3];
  delete hal[1];
  const nekas: readonly (readonly [string, unknown])[] = [
    ['NUL i text', 'a\0b'],
    ['NUL i en nyckel', { 'a\0b': 1 }],
    ['trasig text', '\ud800'],
    ['en cykel', cykel],
    ['__proto__', JSON.parse('{"__proto__":{"admin":true}}')],
    ['constructor', { constructor: 1 }],
    ['för lång nyckel', { ['n'.repeat(129)]: 1 }],
    ['NaN', { n: Number.NaN }],
    ['oändligt', [Number.POSITIVE_INFINITY]],
    ['undefined', { n: undefined }],
    ['en funktion', { toJSON: () => 1 }],
    ['ett bigint', 1n],
    ['ett datum', new Date(0)],
    ['en symbol', { [Symbol('dold')]: 1 }],
    ['ett dolt fält', Object.defineProperty({}, 'dold', { value: 1 })],
    ['ett uträknat fält', Object.defineProperty({}, 'n', { get: () => 1, enumerable: true })],
    ['ett hål i en lista', hal],
  ];
  for (const [namn, varde] of nekas) {
    assert.throws(() => kanoniskJson(varde), ogiltig, namn);
    assert.throws(() => klonaJson(varde), ogiltig, namn);
  }
});

test('för djupt, för stort och för många värden nekas', () => {
  const djup = (nivaer: number): unknown => (nivaer === 0 ? 1 : [djup(nivaer - 1)]);
  assert.equal(kanoniskJson(djup(24)), `${'['.repeat(24)}1${']'.repeat(24)}`);
  assert.throws(() => kanoniskJson(djup(25)), ogiltig);

  // Gränsen är byte i UTF-8, inte tecken. De två citattecknen räknas med.
  const mib = 1024 * 1024;
  assert.equal(kanoniskJson('a'.repeat(mib - 2)).length, mib);
  assert.throws(() => kanoniskJson('a'.repeat(mib - 1)), ogiltig);
  assert.throws(() => kanoniskJson('å'.repeat(mib / 2)), ogiltig);

  const lista = (antal: number) => Array.from({ length: antal }, () => 0);
  assert.equal(klonaJson(lista(19_999)).length, 19_999);
  assert.throws(() => klonaJson(lista(20_000)), ogiltig);
  assert.equal(kanoniskJson(lista(99_999)).length, 99_999 * 2 + 1);
  assert.throws(() => kanoniskJson(lista(100_000)), ogiltig);
});

test('klonen är en egen kopia med sorterade nycklar', () => {
  const delad = { x: 1 };
  const original = { b: delad, a: delad };
  const klon = klonaJson(original);
  assert.deepEqual(klon, original, 'samma del på två ställen är ingen cykel');
  assert.deepEqual(Object.keys(klon), ['a', 'b']);
  klon.a.x = 2;
  assert.equal(original.a.x, 1);
  assert.equal(klon.b.x, 1);
});

test('en revision är ett heltal från 1', () => {
  assert.equal(provaRevision(1), 1);
  assert.equal(provaRevision(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
  for (const varde of [0, -1, 1.5, Number.NaN, 2 ** 53, '1', null, undefined, 1n]) {
    assert.throws(() => provaRevision(varde), ogiltig, String(varde));
  }
});
