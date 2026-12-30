// Delade händer. Först reglerna mot Round med lagd sko, sedan pengarna per hand genom hela kärnan.
// t.plan låser antalet kontroller per regel: 77 tillsammans, lika många som i det gamla provet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { seededRandom } from '@scout/prov-fixtur/slump';
import type { Effekt } from '../karna/regler.ts';
import type { Round } from '../karna/runda.ts';
import { handsumma } from '../kontrakt/hand.ts';
import type { Atgard, Hand, Kort } from '../kontrakt/lage.ts';
import { korDelningar, lagdRunda } from './delning.ts';
import { korttext } from './facit.ts';
import { aktivHand, drag, laggSko, nekas, oppenRunda, platser, skapaBord, skicka, spelaRunda } from './slumprundor.ts';
import type { Bord } from './slumprundor.ts';

const skriv = (kort: readonly Kort[]): string => kort.map(korttext).join(' ');
const summa = (kort: readonly Kort[]): number => handsumma(kort).total;
const kort = (r: Round): string[] => r.live().map((h) => skriv(h.cards));
const insatt = (r: Round): number => r.live().reduce((s, h) => s + h.stake, 0);
const pa = (r: Round, plats: number): Hand[] => r.live().filter((h) => h.box === plats);
/** Bara kärnans eget nej räknas. En tom sko eller ett TypeError är ett fel i provet. */
const nekar = (t: TestContext, r: Round, action: Atgard): void =>
  t.assert.throws(() => r.act(action), { message: `illegal action ${action}` });

test('regel 1: delning bara på de två första korten, samma valör eller två tiotal', (t: TestContext) => {
  t.plan(7);
  let r = lagdRunda([10], '8♠ 6♦ 8♥ 9♣ 3♦ 2♠');
  r.deal();
  t.assert.deepStrictEqual(r.legal(), ['hit', 'stand', 'double', 'split']);

  r = lagdRunda([10], '10♠ 6♦ K♦ 9♣');
  r.deal();
  t.assert.strictEqual(r.legal().includes('split'), true, '10 och K är båda tio');

  r = lagdRunda([10], '9♠ 6♦ 8♦ 9♣');
  r.deal();
  t.assert.strictEqual(r.legal().includes('split'), false, '9 och 8 är inget par');
  nekar(t, r, 'split');

  r = lagdRunda([10], '8♠ 6♦ 8♥ 9♣ 2♦');
  r.deal();
  r.act('hit');
  t.assert.deepStrictEqual(kort(r), ['8♠ 8♥ 2♦']);
  t.assert.deepStrictEqual(r.legal(), ['hit', 'stand']);
  nekar(t, r, 'split');
});

test('regel 2: den delade handen kostar en lika stor insats till', (t: TestContext) => {
  t.plan(9);
  const r = lagdRunda([10], '8♠ 6♦ 8♥ 9♣ 3♦ 2♠');
  r.deal();
  r.act('split');
  t.assert.deepStrictEqual(kort(r), ['8♠ 3♦', '8♥ 2♠']);
  t.assert.deepStrictEqual(r.live().map((h) => h.cards.length), [2, 2]);
  t.assert.deepStrictEqual(r.live().map((h) => h.stake), [10, 10]);
  t.assert.strictEqual(insatt(r), 20);
  t.assert.deepStrictEqual(r.live().map((h) => h.box), [0, 0]);
  t.assert.deepStrictEqual(r.live().map((h) => h.splitFrom), [0, 0]);
  t.assert.strictEqual(r.boxes[0] === r.live()[0], true, 'platsen är fortfarande sin första hand');
  const ny = r.live()[1];
  t.assert.deepStrictEqual([ny?.pp, ny?.tp, ny?.sideReturn, ny?.insured], [0, 0, 0, 0]);
  t.assert.strictEqual(r.active, 1, 'handen längst till höger spelar först');
});

test('regel 3: omdelning till fyra händer per plats, aldrig fem', (t: TestContext) => {
  t.plan(8);
  const r = lagdRunda([10], '8♠ 6♦ 8♥ 9♣ 8♦ 8♣ 8♠ 8♥ 8♦ 8♣');
  r.deal();
  const antal = [1, 2, 3].map(() => {
    r.act('split');
    return pa(r, 0).length;
  });
  t.assert.deepStrictEqual(antal, [2, 3, 4]);
  t.assert.deepStrictEqual(kort(r), ['8♠ 8♦', '8♥ 8♠', '8♣ 8♦', '8♥ 8♣']);
  t.assert.strictEqual(r.legal().includes('split'), false, 'fjärde handen är ett par men får inte delas');
  t.assert.deepStrictEqual(r.legal(), ['hit', 'stand', 'double']);
  nekar(t, r, 'split');
  t.assert.strictEqual(insatt(r), 40);
  const ordning: number[] = [];
  while (r.phase === 'decisions') {
    ordning.push(r.active);
    r.act('stand');
  }
  t.assert.deepStrictEqual(ordning, [3, 2, 1, 0]);
  t.assert.deepStrictEqual(r.live().map((h) => h.result), [0, 0, 0, 0]);
});

test('regel 4: delade ess får ett kort var och är sedan klara', (t: TestContext) => {
  t.plan(7);
  const r = lagdRunda([10], 'A♠ 6♦ A♥ 9♣ A♦ 7♣');
  r.deal();
  t.assert.strictEqual(r.legal().includes('split'), true);
  r.act('split');
  t.assert.deepStrictEqual(kort(r), ['A♠ A♦', 'A♥ 7♣']);
  t.assert.deepStrictEqual(r.live().map((h) => h.done), [true, true]);
  t.assert.strictEqual(r.phase, 'settled');
  t.assert.deepStrictEqual(r.legal(), []);
  nekar(t, r, 'hit');
  t.assert.strictEqual(pa(r, 0).length, 2, 'det nya essparet delas inte om');
});

test('regel 5: 21 på två kort efter delning är ingen blackjack', (t: TestContext) => {
  t.plan(10);
  let r = lagdRunda([10], 'A♠ 6♦ A♥ 9♣ K♦ Q♣');
  r.deal();
  r.act('split');
  t.assert.deepStrictEqual(r.live().map((h) => [skriv(h.cards), summa(h.cards)]), [['A♠ K♦', 21], ['A♥ Q♣', 21]]);
  t.assert.strictEqual(skriv(r.dealer), '6♦ 9♣ 5♣', 'dealern måste spela mot dem');
  t.assert.strictEqual(summa(r.dealer), 20);
  t.assert.deepStrictEqual(r.live().map((h) => h.result), [20, 20], '1:1, inte 3:2');

  r = lagdRunda([10], 'A♠ 6♦ K♦ 9♣');
  r.deal();
  t.assert.strictEqual(r.live()[0]?.result, 25, 'en odelad blackjack ger 3:2');
  t.assert.strictEqual(skriv(r.dealer), '6♦ 9♣');

  // Dealerns blackjack avgörs före spelarens val, så en delad hand möter den aldrig.
  r = lagdRunda([{ main: 10 }], '8♠ A♦ 8♥ K♣');
  r.deal();
  t.assert.strictEqual(r.phase, 'insurance');
  r.resolveInsurance([true]);
  t.assert.strictEqual(r.phase, 'settled');
  t.assert.strictEqual(r.live().length, 1);
  t.assert.strictEqual(r.live()[0]?.result, 15, 'insatsen 10 är förlorad, försäkringen 5 ger 15');
});

test('regel 6: dubbling efter delning gäller bara den handen', (t: TestContext) => {
  t.plan(8);
  const r = lagdRunda([10], '8♠ 6♦ 8♥ 9♣ 3♦ 2♠ 9♥ K♦');
  r.deal();
  r.act('split');
  t.assert.deepStrictEqual(r.legal(), ['hit', 'stand', 'double']);
  r.act('double');
  t.assert.strictEqual(kort(r)[1], '8♥ 2♠ 9♥');
  t.assert.deepStrictEqual(r.live().map((h) => h.doubled), [false, true]);
  t.assert.deepStrictEqual(r.live().map((h) => h.stake), [10, 20]);
  r.act('stand');
  t.assert.deepStrictEqual([skriv(r.dealer), summa(r.dealer)], ['6♦ 9♣ K♦', 25]);
  t.assert.deepStrictEqual(r.live().map((h) => h.result), [20, 40]);
  t.assert.strictEqual(insatt(r), 30);
  t.assert.strictEqual(r.live().reduce((s, h) => s + (h.result ?? 0), 0), 60);
});

test('regel 7: platsens alla händer spelas från höger, före platsen till vänster', (t: TestContext) => {
  t.plan(6);
  const r = lagdRunda([10, 20], '8♠ 9♠ 6♦ 8♥ 9♥ 5♥ 3♦ 4♠');
  r.deal();
  t.assert.strictEqual(kort(r)[0], '9♠ 9♥');
  t.assert.strictEqual(kort(r)[1], '8♠ 8♥');
  const plats = (): number | undefined => r.live()[r.active]?.box;
  t.assert.strictEqual(plats(), 1);
  const ordning = [plats()];
  r.act('split');
  while (r.phase === 'decisions') {
    ordning.push(plats());
    r.act('stand');
  }
  t.assert.deepStrictEqual(ordning, [1, 1, 1, 0]);
  t.assert.deepStrictEqual(r.live().map((h) => h.box), [0, 1, 1]);
  t.assert.deepStrictEqual(kort(r), ['9♠ 9♥', '8♠ 3♦', '8♥ 4♠']);
});

test('regel 8: sidoinsatser avgörs på de två första korten och betalas en gång', (t: TestContext) => {
  t.plan(6);
  const r = lagdRunda([{ main: 10, pp: 5, tp: 5 }], '8♥ 8♣ 8♦ 9♠ 3♦ 2♠');
  r.deal();
  t.assert.deepStrictEqual(r.live()[0]?.sideLabels, ['Colored Pair 12:1', 'Three of a Kind 30:1']);
  t.assert.strictEqual(r.live()[0]?.sideReturn, 220);
  r.act('split');
  t.assert.deepStrictEqual(r.live().map((h) => h.sideReturn), [220, 0]);
  t.assert.deepStrictEqual(r.live().map((h) => [h.pp, h.tp]), [[5, 5], [0, 0]]);
  t.assert.deepStrictEqual(r.live()[1]?.sideLabels, []);
  r.act('stand');
  r.act('stand');
  t.assert.strictEqual(r.live().reduce((s, h) => s + h.sideReturn, 0), 220);
});

test('regel 9: försäkringen är halva platsens första insats och betalas en gång', (t: TestContext) => {
  t.plan(8);
  const r = lagdRunda([{ main: 100 }], '8♠ A♦ 8♥ 6♣ Q♦ K♠');
  r.deal();
  t.assert.strictEqual(r.phase, 'insurance');
  r.resolveInsurance([true]);
  t.assert.strictEqual(r.live()[0]?.insured, 50);
  t.assert.strictEqual(r.phase, 'decisions');
  r.act('split');
  t.assert.deepStrictEqual(r.live().map((h) => h.insured), [50, 0]);
  t.assert.strictEqual(r.live().reduce((s, h) => s + h.insured, 0), 50);
  r.act('stand');
  r.act('stand');
  t.assert.deepStrictEqual([skriv(r.dealer), summa(r.dealer)], ['A♦ 6♣', 17], 'dealern stannar på mjuk 17');
  t.assert.deepStrictEqual(r.live().map((h) => h.result), [200, 200]);
  t.assert.strictEqual(insatt(r) + 50, 250);
});

test('regel 10: dealern spelar om någon hand på någon plats kan få betalt', (t: TestContext) => {
  t.plan(8);
  // Plats 1 spräcker båda sina händer, plats 0 stannar.
  let r = lagdRunda([10, 10], '9♠ 8♠ 6♦ 9♥ 8♥ 4♣ K♦ K♣ 5♦');
  r.deal();
  t.assert.strictEqual(kort(r)[1], '9♠ 9♥');
  r.act('split');
  r.act('hit');
  r.act('hit');
  t.assert.deepStrictEqual(pa(r, 1).map((h) => summa(h.cards)), [24, 24]);
  r.act('stand');
  t.assert.strictEqual(r.dealer.length > 2, true);
  t.assert.strictEqual(summa(r.dealer) >= 17, true);
  t.assert.deepStrictEqual(pa(r, 1).map((h) => h.result), [0, 0]);

  // Två 21 efter delning är inga blackjack, så dealern spelar mot dem.
  r = lagdRunda([10], 'A♠ 9♦ A♥ 6♣ K♦ Q♣');
  r.deal();
  r.act('split');
  t.assert.strictEqual(r.dealer.length > 2, true);
  t.assert.deepStrictEqual([skriv(r.dealer), summa(r.dealer)], ['9♦ 6♣ 5♣', 20]);
  t.assert.deepStrictEqual(r.live().map((h) => h.result), [20, 20]);
});

// Fröna 20260823 och 1–20 körs mot facit i facit-delning-*.test.ts. Här körs ett frö som facit saknar.
test('50 000 slumpade rundor med fria delningar bryter ingen regel', () => {
  assert.deepEqual(korDelningar(21, 50000).brott, []);
});

// ---- Genom kärnan, med pengar ----

const START = 1000;
const nyttBord = (): Bord => skapaBord(seededRandom('delade händer'), { saldo: START });
const effekter = (bord: Bord, kind: Effekt['kind']): (number | string | undefined)[][] =>
  bord.effekter.filter((e) => e.kind === kind).map((e) => ['source' in e ? e.source : e.direction, e.box, 'hand' in e ? e.hand : undefined, e.amount]);
const dela = (bord: Bord, ganger: number): void => {
  for (let i = 0; i < ganger; i++) skicka(bord, drag(bord, 'split'));
};

test('tre delningar ger fyra händer med egen insats och egen utbetalning', () => {
  const bord = nyttBord();
  const runda = spelaRunda(bord, {
    insatser: platser([{ box: 2, main: 50 }]),
    // Given: 8 8 mot 6 och 10. Sedan två kort per delning, 10 till dubblingen, K till hand 2 och 2 till dealern.
    lagg: '8♠ 6♦ 8♥ 10♣ A♠ 8♦ 10♦ 8♣ 6♥ 3♣ 10♥ K♦ 2♣',
    plan: ['split', 'split', 'split', 'double', 'hit', 'stand', 'stand'],
  });
  assert.equal(skriv(runda.dealer), '6♦ 10♣ 2♣');
  assert.deepEqual(runda.hands.map((h) => [skriv(h.cards), h.stake]),
    [['8♠ A♠', 50], ['8♥ 10♦', 50], ['8♦ 6♥ K♦', 50], ['8♣ 3♣ 10♥', 100]]);
  assert.deepEqual(effekter(bord, 'stake'), [['reservation', 2, undefined, 50]]);
  assert.deepEqual(effekter(bord, 'split'), [['available', 2, 0, 50], ['available', 2, 1, 50], ['available', 2, 2, 50]]);
  assert.deepEqual(effekter(bord, 'double'), [['available', 2, 3, 50]]);
  // Dealern har 18. 19 vinner 100, 18 får tillbaka 50, 24 är sprucken, dubblade 21 vinner 200.
  assert.deepEqual(effekter(bord, 'payout'), [['credit', 2, 0, 100], ['credit', 2, 1, 50], ['credit', 2, 2, 0], ['credit', 2, 3, 200]]);
  // Ut: 50 + 3 × 50 + 50 = 250. In: 100 + 50 + 0 + 200 = 350.
  assert.equal(bord.saldo, 1100);
});

test('en femte hand nekas på var och en av platsens fyra händer', () => {
  const bord = nyttBord();
  laggSko(bord, '8♠ 6♦ 8♥ 10♣ 8♦ 8♣ 8♠ 8♥ 8♦ 8♣');
  skicka(bord, { op: 'start', bets: platser([{ box: 2, main: 50 }]) });
  dela(bord, 3);
  assert.equal(bord.saldo, 800, '50 vid start och 50 per delning');
  const effekterFore = bord.effekter.length;
  for (const hand of [3, 2, 1, 0]) {
    const runda = oppenRunda(bord);
    assert.equal(runda.active, hand);
    const [k1, k2] = aktivHand(runda).cards;
    assert.equal(k1?.r, k2?.r, 'handen är ett par, så bara taket kan neka');
    assert.deepEqual(runda.legalActions, ['hit', 'stand', 'double']);
    nekas(bord, drag(bord, 'split'), 'ILLEGAL_ACTION');
    skicka(bord, drag(bord, 'stand'));
  }
  assert.equal(bord.effekter.length, effekterFore);
  assert.equal(bord.saldo, 800);
  assert.equal(oppenRunda(bord).hands.length, 4);
});

test('taket gäller per plats: båda platserna når fyra händer', () => {
  const bord = nyttBord();
  laggSko(bord, '8♠ 9♠ 6♦ 8♥ 9♥ 10♣ 8♦ 8♣ 8♠ 8♥ 8♦ 8♣ 9♦ 9♣ 9♠ 9♥ 9♦ 9♣ 5♦');
  skicka(bord, { op: 'start', bets: platser([{ box: 1, main: 20 }, { box: 5, main: 40 }]) });
  dela(bord, 3);
  nekas(bord, drag(bord, 'split'), 'ILLEGAL_ACTION');
  for (let i = 0; i < 4; i++) skicka(bord, drag(bord, 'stand'));
  assert.equal(aktivHand(oppenRunda(bord)).box, 1);
  assert.ok(oppenRunda(bord).legalActions.includes('split'), 'plats 5 har fyra händer men plats 1 har en');
  dela(bord, 3);
  nekas(bord, drag(bord, 'split'), 'ILLEGAL_ACTION');
  for (let i = 0; i < 4; i++) skicka(bord, drag(bord, 'stand'));
  skicka(bord, { op: 'collect', roundId: bord.state.roundId ?? '' });

  assert.deepEqual(bord.state.round?.hands.map((h) => h.box), [1, 1, 1, 1, 5, 5, 5, 5]);
  assert.deepEqual(effekter(bord, 'split').map(([, plats, , belopp]) => [plats, belopp]),
    [[5, 40], [5, 40], [5, 40], [1, 20], [1, 20], [1, 20]]);
  // Dealern får 6 + 10 + 5 = 21 och slår alla. Ut: 4 × 20 + 4 × 40 = 240.
  assert.deepEqual(effekter(bord, 'payout').map(([, , , belopp]) => belopp), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(bord.saldo, 760);
});

test('sidoinsats och försäkring betalas bara på platsens första hand', () => {
  const bord = nyttBord();
  // Plats 4 har 8♥ 8♦ mot A♦: färgat par. Dealern har A♦ 6♣, mjuk 17.
  laggSko(bord, '8♥ 10♠ A♦ 8♦ 9♠ 6♣ 10♥ 8♠ K♥ 2♠ 9♦');
  skicka(bord, { op: 'start', bets: platser([{ box: 0, main: 30 }, { box: 4, main: 100, pp: 10, tp: 10 }]) });
  skicka(bord, { op: 'insurance', roundId: bord.state.roundId ?? '', takeBoxes: [4] });
  assert.deepEqual(effekter(bord, 'insurance'), [['reservation', 4, 1, 50]], 'bara den plats som valde det');
  dela(bord, 2);
  assert.deepEqual(oppenRunda(bord).hands.map((h) => [h.box, skriv(h.cards), h.sideReturn, h.insured]),
    [[0, '10♠ 9♠', 0, 0], [4, '8♥ 10♥', 130, 50], [4, '8♦ K♥', 0, 0], [4, '8♠ 2♠', 0, 0]]);
  skicka(bord, drag(bord, 'double'));
  for (let i = 0; i < 3; i++) skicka(bord, drag(bord, 'stand'));
  skicka(bord, { op: 'collect', roundId: bord.state.roundId ?? '' });

  // Dealerns 17 förlorar mot 19, 18, 18 och dubblade 19. Färgat par ger 10 × 13 = 130. Försäkringen är förlorad.
  assert.deepEqual(effekter(bord, 'payout'), [['credit', 0, 0, 60], ['credit', 4, 1, 330], ['credit', 4, 2, 200], ['credit', 4, 3, 400]]);
  // Ut: 30 + 120 + 50 + 2 × 100 + 100 = 500. In: 60 + 330 + 200 + 400 = 990.
  assert.equal(bord.saldo, 1490);
});

test('delade ess delas inte om, fast platsen bara har två händer', () => {
  const bord = nyttBord();
  laggSko(bord, 'A♠ A♣ 6♦ A♥ A♦ 10♣ A♠ 9♣ K♠ 5♥ 7♦');
  skicka(bord, { op: 'start', bets: platser([{ box: 1, main: 20 }, { box: 5, main: 40 }]) });
  dela(bord, 1);
  const runda = oppenRunda(bord);
  assert.deepEqual(runda.hands.map((h) => [h.box, skriv(h.cards), h.done]),
    [[1, 'A♣ A♦', false], [5, 'A♠ A♠', true], [5, 'A♥ 9♣', true]]);
  assert.equal(runda.active, 0, 'turen gick förbi det nya essparet');
  nekas(bord, { ...drag(bord, 'split'), handIndex: 1, box: 5 }, 'STALE_COMMAND');
  dela(bord, 1);
  assert.equal(oppenRunda(bord).phase, 'settled');
  skicka(bord, { op: 'collect', roundId: bord.state.roundId ?? '' });

  // Dealern får 6 + 10 + 7 = 23 och spricker. Ess och K är 21 på två kort men betalar 1:1.
  assert.deepEqual(effekter(bord, 'payout'), [['credit', 1, 0, 40], ['credit', 1, 1, 40], ['credit', 5, 2, 80], ['credit', 5, 3, 80]]);
  // Ut: 2 × 20 + 2 × 40 = 120. In: 240.
  assert.equal(bord.saldo, 1120);
});

test('en delning som saldot inte täcker nekas', () => {
  const bord = skapaBord(seededRandom('för lite pengar'), { saldo: 149 });
  laggSko(bord, '8♠ 6♦ 8♥ 10♣ 2♠ 8♦');
  skicka(bord, { op: 'start', bets: platser([{ box: 2, main: 50 }]) });
  dela(bord, 1);
  assert.equal(bord.saldo, 49);
  assert.ok(oppenRunda(bord).legalActions.includes('split'), 'regeln tillåter delningen');
  nekas(bord, drag(bord, 'split'), 'INSUFFICIENT_BALANCE');
  assert.equal(oppenRunda(bord).hands.length, 2);
});
