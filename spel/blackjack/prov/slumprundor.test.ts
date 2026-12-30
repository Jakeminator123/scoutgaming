// Slumpade rundor, färdiga rundor med lagd sko och nekade kommandon, alla genom kärnans dörr.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { seededRandom } from '@scout/prov-fixtur/slump';
import type { Rundlage } from '../karna/regler.ts';
import { handsumma as kontraktets } from '../kontrakt/hand.ts';
import type { Insats, Rundvy } from '../kontrakt/lage.ts';
import { GRANSKAT_FRO, facitdel, facitfiler, facitrader, handsumma, kort } from './facit.ts';
import { korSlumprundor, nekadeForsok, nekas, platser, skapaBord, spelaRunda } from './slumprundor.ts';
import type { Bord, Drag } from './slumprundor.ts';

test('handsumman räknas lika av provet och av kärnan', () => {
  for (const [hand, total, soft] of [
    ['A A 9', 21, true], ['A A', 12, true], ['A K', 21, true], ['K Q A', 21, false], ['A A A 9', 12, false],
    ['A A A A A A A A A A A', 21, true], ['K Q J', 30, false], ['10 9 2', 21, false], ['A 6', 17, true], ['A 6 K', 17, false],
  ] as const) {
    const kortlista = hand.split(' ').map((r) => kort(`${r}♠`));
    assert.deepEqual(handsumma(kortlista), { total, soft }, hand);
    assert.deepEqual(kontraktets(kortlista), { total, soft }, hand);
  }
});

test('nekade kommandon ändrar inget läge och drar ingen slump, i varje fas', () => {
  const bord = skapaBord(seededRandom('nekade kommandon'));
  const provaAlla = (b: Bord): void => {
    for (const { kommando, kod, ...mer } of nekadeForsok(b)) nekas(b, kommando, kod, mer);
  };
  provaAlla(bord);
  const start = (bets: unknown): object => ({ op: 'start', bets });
  for (const lista of [
    [{ box: 0, main: 5 }, { box: 1, main: -5 }],
    [{ box: 0, main: 2001 }],
    [{ box: 0, main: 5, pp: 2001 }],
    [{ box: 0, main: 5.001 }],
    [{ box: 0, main: 4 }],
    [{ box: 0, main: 5 }, { box: 1, main: 0, pp: 5 }],
  ]) nekas(bord, start(platser(lista)), 'INVALID_STAKE');
  nekas(bord, start([{ main: 5, pp: 0, tp: 0 }]), 'INVALID_BETS');
  nekas(bord, start(undefined), 'INVALID_BETS');

  const faser: Rundvy['phase'][] = [];
  spelaRunda(bord, {
    insatser: platser([{ box: 3, main: 10 }]),
    lagg: '10♠ A♥ 6♦ 9♣',
    plan: ['avsta', 'stand'],
    netto: -10,
    fore(b, fas) {
      faser.push(fas);
      provaAlla(b);
    },
    avgjord(b) {
      faser.push('settled');
      provaAlla(b);
    },
  });
  assert.deepEqual(faser, ['insurance', 'decisions', 'settled']);
  provaAlla(bord);
});

type Ankare = {
  namn: string; insatser?: Insats[]; lagg: string; plan: Drag[]; netto: number; mer?: (runda: Rundlage) => void;
};
const tio = platser([{ box: 3, main: 10 }]);
const ANKARE: Ankare[] = [
  { namn: 'försäkring mot blackjack går jämnt ut', lagg: '9♠ A♦ 7♣ K♥', plan: ['forsakra'], netto: 0 },
  {
    namn: 'dealern stannar på mjuk 17', lagg: '10♠ A♥ 9♠ 6♦', plan: ['avsta', 'stand'], netto: 10,
    mer: ({ dealer }) => assert.deepEqual([dealer.length, handsumma(dealer)], [2, { total: 17, soft: true }]),
  },
  {
    namn: 'blackjack betalar 3:2', lagg: 'A♠ 9♥ K♠ 8♦', plan: [], netto: 15,
    mer: ({ hands }) => assert.deepEqual(hands.map((h) => h.result), [25]),
  },
  { namn: 'dubbling', lagg: '5♠ 6♦ 6♥ 9♣ 10♠ 7♥', plan: ['double'], netto: 20 },
  {
    namn: '21 efter delning betalar 1:1', lagg: '10♠ 7♥ K♥ 10♦ A♠ 9♣', plan: ['split', 'stand'], netto: 20,
    mer: ({ hands }) => assert.deepEqual(hands.map((h) => [handsumma(h.cards).total, h.splitFrom, h.result]), [[21, 3, 20], [19, 3, 20]]),
  },
  {
    namn: 'delade ess får ett kort var', lagg: 'A♠ 9♥ A♥ 8♦ K♠ 7♣', plan: ['split'], netto: 20,
    mer: ({ hands }) => assert.deepEqual(hands.map((h) => h.cards.length), [2, 2]),
  },
  { namn: 'färgat par 12:1', insatser: platser([{ box: 3, main: 10, pp: 10 }]), lagg: 'K♥ 5♠ K♦ 9♣ 3♠', plan: ['stand'], netto: 130 },
  { namn: 'färgstege 40:1', insatser: platser([{ box: 3, main: 10, tp: 5 }]), lagg: 'A♠ 3♠ 2♠ 9♥ 6♦', plan: ['stand'], netto: 190 },
  { namn: 'K A 2 är ingen stege', insatser: platser([{ box: 3, main: 10, tp: 5 }]), lagg: 'K♠ A♦ 2♥ 6♣', plan: ['avsta', 'stand'], netto: -15 },
  { namn: 'färg 5:1', insatser: platser([{ box: 3, main: 10, tp: 5 }]), lagg: '2♠ K♠ 9♠ 8♥', plan: ['stand'], netto: 15 },
  {
    namn: 'två platser, den högra först', insatser: platser([{ box: 1, main: 5 }, { box: 4, main: 5 }]),
    lagg: '9♥ 10♠ 6♦ 8♥ 7♠ K♣ 2♣', plan: ['stand', 'stand'], netto: -10,
  },
];
for (const { namn, insatser = tio, lagg, plan, netto, mer } of ANKARE) {
  test(`lagd sko: ${namn}`, () => {
    const bord = skapaBord(seededRandom(`lagd sko: ${namn}`));
    const runda = spelaRunda(bord, { insatser, lagg, plan, netto });
    mer?.(runda);
  });
}

test(`3 000 slumpade rundor, granskade efter varje kommando, frö ${GRANSKAT_FRO}`, () => {
  const rad = facitrader('slumprundor').find(({ fro }) => fro === GRANSKAT_FRO) ?? assert.fail('fröet saknas i facit');
  const { gront: _, ...facit } = rad.utfall;
  assert.deepEqual(korSlumprundor(rad.fro, 3000, { granska: true }), facit);
});

for (const sort of ['regler', 'slumprundor', 'delning'] as const) {
  test(`varje frö i facit för ${sort} körs i exakt en provfil`, () => {
    const filer = facitfiler(sort);
    const adress = (fil: string): string => new URL(fil, import.meta.url).href;
    for (const fil of filer) {
      assert.ok(readFileSync(new URL(fil, import.meta.url), 'utf8').includes(`of facitdel('${sort}', import.meta.url)) {\n  test(`), `${fil} kör inte sin del`);
    }
    // Fröet med full granskning körs i provet ovanför. Blir filerna fler eller färre ska alla frön ändå köras.
    const alla = facitrader(sort).map(({ fro }) => fro).filter((fro) => sort !== 'slumprundor' || fro !== GRANSKAT_FRO).sort();
    for (const lista of [filer, [...filer, `facit-${sort}-ny.test.ts`]]) {
      const korda = lista.map((fil) => facitdel(sort, adress(fil), lista).map(({ fro }) => fro));
      assert.ok(korda.every((fron) => fron.length > 0), 'en fil blev utan frön');
      assert.deepEqual(korda.flat().sort(), alla);
    }
    assert.throws(() => facitdel(sort, adress(`facit-${sort}-99.test.ts`)), /är ingen av filerna/);
  });
}
