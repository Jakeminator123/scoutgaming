// Roulette: hjulet, fälten på duken, utbetalningen och slumpen. Allt går att räkna ut exakt, eftersom det bara finns 37 fack.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { betala, froslump, lagg, nyPase, type Slump } from '../motor/index.ts';
import { betalar, farg, FORDEL, nyckel, ORDNING, satsa, type Satsning, snurra, type Stapel, traffar } from '../roulette/index.ts';
import { fryst } from './hjalp.ts';

// Ett fält som spelaren pekar på i rummet skickas rakt in i spelet, så Satsning ska ha samma form här som i salongens kontrakt.
// Det prövar tsc: får typen en annan form går raden med SAMMA_FORM inte att kompilera.
type Lika<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type SalongensForm =
  | { readonly slag: 'nummer' | 'dussin' | 'kolumn'; readonly tal: number }
  | { readonly slag: 'rod' | 'svart' | 'udda' | 'jamnt' | 'lag' | 'hog' };
const SAMMA_FORM: Lika<Satsning, SalongensForm> = true;

test('Satsning har samma form som i salongens kontrakt', () => assert.ok(SAMMA_FORM));

const NUMREN = Array.from({ length: 37 }, (_, nr) => nr);
const UTAN_TAL: readonly Satsning[] = (['rod', 'svart', 'udda', 'jamnt', 'lag', 'hog'] as const).map((slag) => ({ slag }));
const ALLA: readonly Satsning[] = [
  ...NUMREN.map((tal) => ({ slag: 'nummer', tal }) as const),
  ...[1, 2, 3].flatMap((tal) => [{ slag: 'dussin', tal }, { slag: 'kolumn', tal }] as const),
  ...UTAN_TAL,
];
/** Slump som låter kulan landa i just det numrets fack. */
const landarPa = (nummer: number): Slump => () => (ORDNING.indexOf(nummer) + 0.5) / 37;
const traffas = (satsning: Satsning): readonly number[] => NUMREN.filter((nummer) => traffar(satsning, nummer));

test('hjulet har 37 fack, och runt om hela hjulet är varannat rött och varannat svart', () => {
  assert.deepEqual([...ORDNING].sort((a, b) => a - b), NUMREN);
  assert.equal(ORDNING[0], 0);
  const farger = ORDNING.map(farg);
  assert.equal(farger[0], 'noll');
  farger.slice(1).forEach((ett, nr) => assert.equal(ett, nr % 2 === 0 ? 'rod' : 'svart', `fack ${nr + 1}`));
  // Nollans grannar på ett europeiskt hjul.
  assert.deepEqual([ORDNING.at(-1), ORDNING[1]], [26, 32]);
});

test('varje fält träffar precis sina nummer', () => {
  assert.deepEqual(traffas({ slag: 'rod' }), [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  assert.deepEqual(traffas({ slag: 'svart' }), [2, 4, 6, 8, 10, 11, 13, 15, 17, 20, 22, 24, 26, 28, 29, 31, 33, 35]);
  assert.deepEqual(traffas({ slag: 'udda' }), NUMREN.filter((nr) => nr % 2 === 1));
  assert.deepEqual(traffas({ slag: 'jamnt' }), NUMREN.filter((nr) => nr % 2 === 0 && nr !== 0));
  assert.deepEqual(traffas({ slag: 'lag' }), NUMREN.slice(1, 19));
  assert.deepEqual(traffas({ slag: 'hog' }), NUMREN.slice(19));
  assert.deepEqual(traffas({ slag: 'dussin', tal: 1 }), NUMREN.slice(1, 13));
  assert.deepEqual(traffas({ slag: 'dussin', tal: 2 }), NUMREN.slice(13, 25));
  assert.deepEqual(traffas({ slag: 'dussin', tal: 3 }), NUMREN.slice(25));
  assert.deepEqual(traffas({ slag: 'kolumn', tal: 1 }), [1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34]);
  assert.deepEqual(traffas({ slag: 'kolumn', tal: 2 }), [2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35]);
  assert.deepEqual(traffas({ slag: 'kolumn', tal: 3 }), [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36]);
  for (const nummer of NUMREN) assert.deepEqual(traffas({ slag: 'nummer', tal: nummer }), [nummer]);
});

test('nollan träffar bara den som har satsat på nollan', () => {
  assert.deepEqual(ALLA.filter((satsning) => traffar(satsning, 0)), [{ slag: 'nummer', tal: 0 }]);
});

test('vinsten är 35, 2 eller 1 gånger insatsen', () => {
  for (const satsning of ALLA) assert.equal(betalar(satsning), { 1: 35, 12: 2, 18: 1 }[traffas(satsning).length], nyckel(satsning));
});

test('alla satsningar ger exakt samma fördel till huset: ett fack av 37', () => {
  for (const satsning of ALLA) {
    // En stapel på 100 i vart och ett av de 37 utfallen. Precis 3 600 av 3 700 kommer tillbaka.
    const tillbaka = NUMREN.reduce((summa, nummer) => summa + snurra([{ satsning, belopp: 100 }], landarPa(nummer)).utbetalt, 0);
    assert.equal(tillbaka, 3600, nyckel(satsning));
  }
  assert.ok(Math.abs(FORDEL - 100 / 37) < 0.005);
});

test('kulan kan landa i alla 37 fack, och varje fack får lika stor del av slumpen', () => {
  const landade = NUMREN.map((fack) => snurra([], () => (fack + 0.5) / 37).nummer);
  assert.deepEqual([...landade].sort((a, b) => a - b), NUMREN);
  // Fackens gränser ligger exakt på jämna 37-delar.
  for (const fack of NUMREN) {
    assert.equal(snurra([], () => fack / 37 + 1e-9).nummer, landade[fack]);
    assert.equal(snurra([], () => (fack + 1) / 37 - 1e-9).nummer, landade[fack]);
  }
});

test('flera staplar: bara de som träffar betalas, med insatsen tillbaka, och resten är förlorat', () => {
  const staplar: readonly Stapel[] = fryst([
    { satsning: { slag: 'nummer', tal: 17 }, belopp: 25 },
    { satsning: { slag: 'svart' }, belopp: 100 },
    { satsning: { slag: 'rod' }, belopp: 500 },
    { satsning: { slag: 'dussin', tal: 2 }, belopp: 50 },
    { satsning: { slag: 'kolumn', tal: 2 }, belopp: 75 },
  ]);
  const { nummer, farg: fargen, utbetalt, vinnare } = snurra(staplar, landarPa(17));
  assert.deepEqual({ nummer, fargen }, { nummer: 17, fargen: 'svart' });
  assert.deepEqual(vinnare, [staplar[0], staplar[1], staplar[3], staplar[4]]);
  assert.equal(utbetalt, 25 * 36 + 100 * 2 + 50 * 3 + 75 * 3);
  assert.deepEqual(snurra(staplar, landarPa(0)), { nummer: 0, farg: 'noll', utbetalt: 0, vinnare: [] });
  assert.deepEqual(snurra([], landarPa(32)), { nummer: 32, farg: 'rod', utbetalt: 0, vinnare: [] });
});

test('satsa: samma fält blir en högre stapel, ett annat fält en ny', () => {
  let staplar: readonly Stapel[] = fryst([]);
  const laggs: readonly [Satsning, number][] = [
    [{ slag: 'rod' }, 25], [{ slag: 'nummer', tal: 7 }, 100], [{ slag: 'rod' }, 500], [{ slag: 'dussin', tal: 1 }, 25],
  ];
  for (const [satsning, belopp] of laggs) staplar = fryst(satsa(staplar, satsning, belopp));
  assert.deepEqual(staplar, [
    { satsning: { slag: 'rod' }, belopp: 525 },
    { satsning: { slag: 'nummer', tal: 7 }, belopp: 100 },
    { satsning: { slag: 'dussin', tal: 1 }, belopp: 25 },
  ]);
  assert.equal(new Set(ALLA.map(nyckel)).size, ALLA.length, 'varje fält har en egen nyckel');
  assert.equal(nyckel({ slag: 'nummer', tal: 17 }), 'nummer-17');
  assert.equal(nyckel({ slag: 'rod' }), 'rod');
});

test('bara nummer, dussin och kolumn har ett tal: ett som följde med när satsningen bytte slag betyder inget', () => {
  // Så här byter en sida slag på en satsning. Det gamla talet ligger kvar, och typen säger inget om det.
  const dussinet: Satsning = { slag: 'dussin', tal: 2 };
  const numret: Satsning = { slag: 'nummer', tal: 17 };
  const rod: Satsning = { ...dussinet, slag: 'rod' };
  const svart: Satsning = { ...numret, slag: 'svart' };
  assert.deepEqual([nyckel(rod), nyckel(svart)], ['rod', 'svart']);
  assert.deepEqual(satsa([{ satsning: { slag: 'rod' }, belopp: 25 }], rod, 100), [{ satsning: { slag: 'rod' }, belopp: 125 }]);
  assert.equal(snurra([{ satsning: svart, belopp: 25 }], landarPa(17)).utbetalt, 50);
});

test('ett fält som inte finns och ett belopp som inte är hela marker ger ett fel', () => {
  const fel: readonly Satsning[] = [
    { slag: 'nummer', tal: 37 }, { slag: 'nummer', tal: -1 }, { slag: 'nummer', tal: 1.5 }, { slag: 'dussin', tal: 0 }, { slag: 'kolumn', tal: 4 },
  ];
  for (const satsning of fel) {
    assert.throws(() => snurra([{ satsning, belopp: 25 }], froslump(1)), /finns inte/);
    assert.throws(() => satsa([], satsning, 25), /finns inte/);
  }
  for (const belopp of [0, -25, 12.5, NaN]) {
    assert.throws(() => snurra([{ satsning: { slag: 'rod' }, belopp }], froslump(1)), /hela marker/);
    assert.throws(() => satsa([], { slag: 'rod' }, belopp), /hela marker/);
  }
});

test('samma frö ger samma snurrar, och markerna går jämnt ut', () => {
  const nummer = (fro: number): number[] => {
    const slump = froslump(fro);
    return Array.from({ length: 50 }, () => snurra([], slump).nummer);
  };
  assert.deepEqual(nummer(9), nummer(9));
  assert.notDeepEqual(nummer(9), nummer(10));

  const slump = froslump(11);
  let pase = nyPase();
  for (let gang = 0; gang < 40; gang++) {
    const fore = pase.marker;
    let staplar: readonly Stapel[] = [];
    for (const satsning of [{ slag: 'jamnt' }, { slag: 'kolumn', tal: 3 }, { slag: 'nummer', tal: 20 }] as const) {
      pase = lagg(pase, 25);
      staplar = satsa(staplar, satsning, 25);
    }
    const { utbetalt, vinnare } = snurra(staplar, slump);
    pase = betala(pase, utbetalt);
    assert.equal(pase.marker, fore - 75 + utbetalt);
    assert.equal(utbetalt, vinnare.reduce((summa, { satsning, belopp }) => summa + belopp + belopp * betalar(satsning), 0));
  }
});
