// Regeln om handen som en delning tar kortet från: tomt är handen närmast före, och tre slags rader nekas.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { arAlternativ, delningsbrister, kallhand, type Delad } from '../paket/delning.ts';
import { tolka } from '../paket/tolka.ts';

const dela = (plats: number, hand: number, franHand?: number): Delad =>
  ({ handling: 'dela', mal: { plats, hand, ...(franHand === undefined ? {} : { franHand }) } }) as Delad;
const LAGRE = 'handen som kortet tas från ska vara lägre än handen som får det.';
const BARA = 'bara en delning tar kortet från en annan hand.';
const SAMMA = 'en annan delning har samma plats, samma hand att ta från och samma hand att lägga till.';

test('utan källhand tas kortet från handen närmast före, och bara en annan hand är ett alternativ', () => {
  for (const [film, ur, alternativ] of [
    [dela(4, 2), 1, false], [dela(4, 3), 2, false], [dela(4, 4), 3, false],
    [dela(4, 2, 1), 1, false], [dela(4, 4, 3), 3, false],
    [dela(4, 3, 1), 1, true], [dela(4, 4, 2), 2, true], [dela(4, 4, 1), 1, true],
  ] as const) assert.deepEqual([kallhand(film), arAlternativ(film)], [ur, alternativ], JSON.stringify(film));
  // Ett kort till hand 2 är ingen delning, och en film utan handling eller mål har ingen källhand.
  for (const film of [{ handling: 'ge-kort', mal: { plats: 4, hand: 2, kort: 1 } }, { handling: 'dela' }, { mal: { plats: 4, hand: 2 } }, {}] as const) {
    assert.deepEqual([kallhand(film), arAlternativ(film)], [undefined, false]);
  }
});

test('varje väg en gång duger: alla källor till alla händer, på två platser', () => {
  const alla = [1, 2].flatMap((plats) => [dela(plats, 2), dela(plats, 3), dela(plats, 3, 1), dela(plats, 4), dela(plats, 4, 1), dela(plats, 4, 2)]);
  const andra = [{ handling: 'ge-kort', mal: { plats: 1, hand: 2, kort: 1 } }, { handling: 'ge-kort', mal: { plats: 1, hand: 2, kort: 1 } }, {}] as const;
  assert.deepEqual(delningsbrister([...alla, ...andra]), []);
  assert.deepEqual(delningsbrister([]), []);
});

test('en källhand som inte är lägre än målhanden nekas, också den som räknas fram', () => {
  for (const film of [dela(1, 2, 2), dela(1, 3, 3), dela(1, 2, 3), dela(1, 3, 0), dela(1, 4, 4), dela(1, 3, 1.5), dela(1, 1)]) {
    assert.deepEqual(delningsbrister([dela(1, 4), film]), [{ film, brist: LAGRE }], JSON.stringify(film));
  }
});

test('en källhand på något annat än en delning nekas', () => {
  for (const film of [{ handling: 'ge-kort', mal: { plats: 1, hand: 3, kort: 1, franHand: 1 } }, { mal: { plats: 1, hand: 3, franHand: 2 } }] as const) {
    assert.deepEqual(delningsbrister([film]), [{ film, brist: BARA }]);
  }
});

test('två delningar med samma plats, källhand och målhand nekas, hur källhanden än är skriven', () => {
  for (const [forst, film] of [[dela(5, 2), dela(5, 2)], [dela(5, 3), dela(5, 3, 2)], [dela(5, 3, 2), dela(5, 3)], [dela(5, 4, 1), dela(5, 4, 1)]] as const) {
    assert.deepEqual(delningsbrister([forst, film]), [{ film, brist: SAMMA }]);
    assert.equal(delningsbrister([forst, film])[0]!.film, film, 'den andra pekas ut');
  }
});

test('det som tolkningen ger ur ett id duger när källan är lägre, och nekas annars', () => {
  const bra = ['split-P3H2', 'split-P3H3', 'split-P3H3-fran-H1', 'split-P3H4', 'split-P3H4-fran-H1', 'split-P3H4-fran-H2'].map((id) => tolka(id)!);
  assert.deepEqual(delningsbrister(bra), []);
  assert.deepEqual(bra.map(kallhand), [1, 2, 1, 3, 1, 2]);
  for (const id of ['split-P3H2-fran-H2', 'split-P3H3-fran-H4', 'split-P3H3-fran-H0', 'split-P3H2-fran-H9', 'split-P3H1']) {
    assert.deepEqual(delningsbrister([tolka(id)!]).map(({ brist }) => brist), [LAGRE], id);
  }
});

test('regeln läser bara typer, så att den går att köra i webbläsaren', () => {
  const importer = readFileSync(new URL('../paket/delning.ts', import.meta.url), 'utf8').split('\n').filter((rad) => /\bimport\b|\bfrom '/.test(rad));
  assert.ok(importer.length > 0);
  assert.deepEqual(importer.filter((rad) => !rad.startsWith('import type ')), []);
});
