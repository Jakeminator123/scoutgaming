// Baccarat: poängen, hela tabellen för det tredje kortet, utbetalningen och den exakta fördelen för åtta lekar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORDEL, LEKAR, poang, spela, type Val } from '../baccarat/index.ts';
import { spelaMed } from '../baccarat/runda.ts';
import { bokfor, froslump, type Kort, lagg, nyPase, oppnaKort } from '../motor/index.ts';
import { berattelse, fryst, korten, provaAllaKort } from './hjalp.ts';

const VALEN: readonly Val[] = ['spelare', 'bank', 'lika'];
/** Ett kort för varje poäng. Nollan är en kung. */
const MED_POANG: readonly Kort[] = korten('K A 2 3 4 5 6 7 8 9');
const berattat = (sko: string, val: Val = 'spelare'): readonly string[] => berattelse(spelaMed(val, 100, korten(sko)).handelser);

test('bara den sista siffran räknas, och tior och klädda kort är noll', () => {
  const facit: readonly [string, number][] = [
    ['A', 1], ['9', 9], ['10', 0], ['J Q K', 0], ['7 8', 5], ['9 9', 8], ['5 5', 0], ['A 2 3', 6], ['9 9 9', 7],
  ];
  for (const [kort, vantad] of facit) assert.equal(poang(korten(kort)), vantad, kort);
});

test('korten kommer i ordningen spelare, bank, spelare, bank, och sedan de tredje korten', () => {
  assert.deepEqual(berattat('2 3 K K 4 5'), [
    'spelare 0: 2', 'bank 0: 3', 'spelare 1: K', 'bank 1: K', 'spelare 2: 4', 'bank 2: 5', 'bank ger 0',
  ]);
});

test('åtta eller nio på två kort hos någon av dem avslutar rundan direkt', () => {
  for (const naturlig of ['8', '9']) {
    for (let andras = 0; andras <= 9; andras++) {
      const annan = MED_POANG[andras]!.r;
      assert.equal(berattat(`${naturlig} ${annan} K K 2 3`).length, 5, `spelaren ${naturlig}, banken ${andras}`);
      assert.equal(berattat(`${annan} ${naturlig} K K 2 3`).length, 5, `banken ${naturlig}, spelaren ${andras}`);
    }
  }
});

// Tabellen som den står på korten vid bordet. En rad för varje poäng banken har, och en spalt för spelarens tredje kort: 0 till 9.
// T är att banken tar ett kort och S att den stannar.
const BANKENS_TABELL = [
  'TTTTTTTTTT',
  'TTTTTTTTTT',
  'TTTTTTTTTT',
  'TTTTTTTTST',
  'SSTTTTTTSS',
  'SSSSTTTTSS',
  'SSSSSSTTSS',
  'SSSSSSSSSS',
];

test('det tredje kortet: varje ruta i tabellen', () => {
  for (let bankens = 0; bankens <= 7; bankens++) {
    for (let spelarens = 0; spelarens <= 7; spelarens++) {
      for (let tredje = 0; tredje <= 9; tredje++) {
        const sko = [MED_POANG[spelarens]!, MED_POANG[bankens]!, MED_POANG[0]!, MED_POANG[0]!, MED_POANG[tredje]!, MED_POANG[3]!];
        const { kort } = spelaMed('bank', 100, sko).lage;
        const spelarenTog = spelarens <= 5;
        // Stannar spelaren på 6 eller 7 tar banken på 0 till 5, vilket kort som än ligger överst.
        const bankenTog = spelarenTog ? BANKENS_TABELL[bankens]![tredje] === 'T' : bankens <= 5;
        const ruta = `banken ${bankens}, spelaren ${spelarens}, tredje kortet ${tredje}`;
        assert.equal(kort.spelare.length, spelarenTog ? 3 : 2, ruta);
        assert.equal(kort.bank.length, bankenTog ? 3 : 2, ruta);
        if (spelarenTog) assert.equal(kort.spelare[2], MED_POANG[tredje], ruta);
      }
    }
  }
});

test('utbetalningen för varje val och varje utfall', () => {
  const sko = { spelare: korten('9 7 K K'), bank: korten('7 9 K K'), lika: korten('7 7 K K') };
  const facit = {
    spelare: { spelare: 200, bank: 0, lika: 100 },
    bank: { spelare: 0, bank: 195, lika: 100 },
    lika: { spelare: 0, bank: 0, lika: 900 },
  };
  for (const val of VALEN) {
    for (const utfall of VALEN) {
      const { lage, handelser } = spelaMed(val, 100, sko[utfall]);
      assert.deepEqual([lage.fas, lage.utfall, lage.utbetalt, lage.insats], ['slut', utfall, facit[val][utfall], 100]);
      assert.deepEqual(handelser.at(-1), { slag: 'utfall', utfall, utbetalt: facit[val][utfall] });
    }
  }
});

test('banken ger 0,95 till 1 i hela marker, avrundat neråt', () => {
  const ger = (insats: number): number => spelaMed('bank', insats, korten('7 9 K K')).lage.utbetalt - insats;
  assert.deepEqual([1, 20, 25, 100, 125, 500, 625, 5000].map(ger), [0, 19, 23, 95, 118, 475, 593, 4750]);
});

test('husets fördel, exakt: varje hand som går att få ur åtta lekar, genom spelet självt', () => {
  // Bara poängen spelar roll, så korten slås ihop till tio slag. Nollorna är tior, knektar, damer och kungar.
  const kvar = Array.from({ length: 10 }, (_, poangen) => (poangen === 0 ? 16 * LEKAR : 4 * LEKAR));
  const antal = { spelare: 0, bank: 0, lika: 0 };
  const sko: Kort[] = [];
  /** Lägger till ett kort i taget och håller reda på hur många olika skor som börjar så. */
  const fortsatt = (skor: number): void => {
    if (sko.length === 6) {
      antal[spelaMed('spelare', 1, sko).lage.utfall!] += skor;
      return;
    }
    // Plats 2 och 3 är det andra kortet i varsin hand. De två korten i en hand kan komma i vilken ordning som helst, så här
    // kommer det högsta alltid först, och räknas dubbelt.
    const arAndra = sko.length === 2 || sko.length === 3;
    const forstaPoang = arAndra ? poang(sko.slice(-2, -1)) : 9;
    for (let poangen = 0; poangen <= forstaPoang; poangen++) {
      const har = kvar[poangen]!;
      kvar[poangen] = har - 1;
      sko.push(MED_POANG[poangen]!);
      fortsatt(skor * har * (arAndra && poangen < forstaPoang ? 2 : 1));
      sko.pop();
      kvar[poangen] = har;
    }
  };
  fortsatt(1);
  const alla = antal.spelare + antal.bank + antal.lika;
  const [s, b, l] = [antal.spelare / alla, antal.bank / alla, antal.lika / alla];
  assert.equal(alla, 416 * 415 * 414 * 413 * 412 * 411);
  const exakt = { spelare: 100 * (b - s), bank: 100 * (s - 0.95 * b), lika: 100 * (1 - 9 * l) };
  for (const val of VALEN) assert.ok(Math.abs(exakt[val] - FORDEL[val]) < 0.005, `${val} blev ${exakt[val].toFixed(4)} procent`);
});

test('tusen slumpade rundor: samma frö ger samma runda, inga kort försvinner, och markerna går jämnt ut', () => {
  assert.deepEqual(spela('bank', 100, froslump(3)), spela('bank', 100, froslump(3)));
  let pase = nyPase();
  for (let fro = 0; fro < 1000; fro++) {
    const val = VALEN[fro % 3]!;
    const fore = pase.marker;
    pase = lagg(pase, 25);
    const { lage, handelser } = fryst(spela(val, pase.insats, froslump(fro)));
    provaAllaKort(lage, LEKAR);
    assert.deepEqual(oppnaKort(handelser, 'spelare'), lage.kort.spelare);
    assert.deepEqual(oppnaKort(handelser, 'bank'), lage.kort.bank);
    pase = handelser.reduce(bokfor, pase);
    assert.deepEqual(pase, { marker: fore - 25 + lage.utbetalt, insats: 0 });
    if (pase.marker < 25) pase = nyPase();
  }
  for (const insats of [0, 12.5, -25]) assert.throws(() => spela('lika', insats, froslump(1)), /hela marker/);
});
