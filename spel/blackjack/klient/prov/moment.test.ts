import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Handelse } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage, Kort } from '@scout/spel-blackjack/kontrakt/lage';
import type { Bordskort } from '@scout/visning-klippvaljare';
import { korttider } from '../klocka.ts';
import { momentUr, sakerUr } from '../moment.ts';
import { giv, korten, nyHand, nyPresentation, nyttLage, rundlage, vandning } from './lage.ts';

const kort = (...dragna: number[]): Kort[] => dragna.map((shoeDraw) => ({ r: '8', s: '♥', shoeDraw }));
const tur = (box: number): Handelse => ({ type: 'turn', box, handIndex: 0, handNr: 1, legalActions: ['hit', 'stand'] });
const TITT: Handelse = { type: 'peek', dealerBlackjack: false };

/** Ett moment per rad: handlingen, vägen, och platsen, handen och kortet i målet. */
const rader = (...[plan, lage, ligger]: Parameters<typeof momentUr>): string[] =>
  momentUr(plan, lage, ligger).map(({ handling, fran, till, mal }) => [handling, `${fran}>${till}`, ...Object.values(mal)].join(' '));

// Ruta 3 och 2 är plats 4 och 5. Dealern får kort 4 öppet och 7 dolt.
const TVA = rundlage([nyHand(2, { cards: kort(3, 6) }), nyHand(3, { cards: kort(2, 5) })]);
const GIVEN = nyPresentation([giv(2, 3), giv(3, 2), giv(4, null), giv(5, 3), giv(6, 2), giv(7, null, true), TITT, tur(3)], { endAt: 19_700 });

test('given: svepet, ett kort i taget, och handen hem till handbytet bara när nästa sak är ett kort', () => {
  assert.deepEqual(rader(GIVEN, TVA), [
    'svep A1>A2.3', 'dra-kort A2.3>A2M',
    'ge-kort A2M>A3 4 1 1', 'hand-hem A3>A2M 4 1 1', 'ge-kort A2M>A3 5 1 1', 'hand-hem A3>A2M 5 1 1', 'ge-kort A2M>A3 1', 'hand-hem A3>A2M 1',
    'ge-kort A2M>A3 4 1 2', 'hand-hem A3>A2M 4 1 2', 'ge-kort A2M>A3 5 1 2', 'hand-hem A3>A2M 5 1 2', 'ge-kort A2M>A3 2', 'hand-hem A3>A2.3 2',
    'fran-skon A2.3>A1', 'titta A1>A1', 'peka A1>A1 4',
  ]);
});

test('dealerns tur: vändningen från vilan, och extrakortens nummer ur planen när läget inte bär dem. Inget nytt svep', () => {
  const plan = nyPresentation([vandning(7), giv(8, null), giv(9, null)], { endAt: 9_700 });
  assert.deepEqual(rader(plan, TVA), [
    'vand-kort A1>A1', 'till-skon A1>A2.3', 'dra-kort A2.3>A2M', 'ge-kort A2M>A3 3', 'hand-hem A3>A2M 3', 'ge-kort A2M>A3 4', 'hand-hem A3>A2.3 4', 'fran-skon A2.3>A1',
  ]);
  // Ett läge som redan bär hela raden: det dolda ligger ändå med baksidan upp tills planen vänder det.
  const bokford = rundlage(TVA.round!.hands, { runda: { dealer: [...korten(['10'], 4), ...korten(['9', '2', '3'], 7)] } });
  assert.deepEqual(sakerUr(plan, bokford).bord.slice(-2), [{ id: 'DC1', motiv: { r: '10', s: '♠' } }, { id: 'DC2', motiv: null }]);
});

test('försäkringen görs från vilan, och riktningen är serverns svar vid titten', () => {
  const avgjord: Handelse = { type: 'insurance', steg: 'avgjord', box: 3, tagen: true, insats: 1_250, ater: null };
  const svar: Handelse = { ...avgjord, steg: 'svar' };
  const erbjuden: Handelse = { type: 'insurance', steg: 'erbjuden', box: null, tagen: null, insats: null, ater: null };
  assert.deepEqual(rader(nyPresentation([erbjuden]), TVA), ['erbjud-forsakring A1>A1']);
  assert.deepEqual(rader(nyPresentation([svar, TITT, avgjord]), TVA), ['titta A1>A1', 'forsakring A1>A1 4 in']);
  assert.deepEqual(rader(nyPresentation([svar, { type: 'peek', dealerBlackjack: true }, vandning(7), avgjord]), TVA), ['titta A1>A1', 'vand-kort A1>A1', 'forsakring A1>A1 4 ut']);
});

test('ett moment bär bara dragnumret: inget moment säger vad ett kort är', () => {
  for (const ett of momentUr(GIVEN, TVA)) {
    assert.deepEqual(Object.keys(ett.kort ?? { shoeDraw: 0 }), ['shoeDraw']);
    assert.doesNotMatch(JSON.stringify(ett), /[♠♥♦♣]/);
  }
  const dolt = sakerUr(GIVEN, TVA).saker.filter(({ drag }) => drag === 7);
  assert.deepEqual(dolt.map(({ handling, lagger }) => [handling, lagger]), [['ge-kort', { id: 'DC2', motiv: null }], ['titta', { id: 'DC2', motiv: null }]]);
});

test('delning: bara det delade kortet flyttas, och alla andra ligger där de låg', () => {
  const [ett, tva, andra] = [korten(['8'], 2), korten(['8'], 5), kort(3, 6)];
  const fore = rundlage([nyHand(2, { cards: andra }), nyHand(3, { cards: [...ett, ...tva] })]);
  const efter = rundlage([nyHand(2, { cards: andra }), nyHand(3, { cards: [...ett, ...kort(8)] }), nyHand(3, { handNr: 2, cards: [...tva, ...kort(9)] })]);
  const plan = nyPresentation([{ type: 'split', box: 3, handNr: 1, nyttHandNr: 2, insats: 2_500 }, giv(8, 3), { ...giv(9, 3), handNr: 2 } as Handelse]);
  const { bord, saker } = sakerUr(plan, efter);
  const lagda = (kortlista: readonly Bordskort[]): Map<string, unknown> => new Map(kortlista.map(({ id, motiv }) => [id, motiv]));
  assert.deepEqual(lagda(bord), lagda(sakerUr(nyPresentation([]), fore).bord));
  assert.deepEqual([saker[0]!.tar, saker[0]!.lagger], [['P4H1C2'], { id: 'P4H2C1', motiv: { r: '8', s: '♠' } }]);
  assert.deepEqual(saker.flatMap(({ tar = [] }) => tar), ['P4H1C2']);
  assert.deepEqual(saker.map(({ lagger }) => lagger!.id), ['P4H2C1', 'P4H1C2', 'P4H2C2']);
});

test('delas hand 1 en gång till säger momentet källhanden, och kortet kommer ur den. Från handen närmast före är målet som förut', () => {
  const handerna = [1, 2, 3, 4].map((handNr) => nyHand(3, { handNr: handNr as 1 | 2 | 3 | 4, cards: kort(handNr * 10, handNr * 10 + 1) }));
  const delas = (handNr: 1 | 2 | 3, nyttHandNr: 2 | 3 | 4) => {
    const plan = nyPresentation([{ type: 'split', box: 3, handNr, nyttHandNr, insats: 2_500 }]);
    const { bord, saker: [sak] } = sakerUr(plan, rundlage(handerna));
    assert.ok(bord.some(({ id }) => id === `P4H${handNr}C2`) && !bord.some(({ id }) => id === `P4H${nyttHandNr}C1`), 'före planen låg kortet på källhanden');
    return { mal: momentUr(plan, rundlage(handerna))[0]!.mal, tar: sak!.tar, lagger: sak!.lagger!.id };
  };
  for (const [fran, till, mal] of [
    [1, 2, { plats: 4, hand: 2 }], [2, 3, { plats: 4, hand: 3 }], [3, 4, { plats: 4, hand: 4 }],
    [1, 3, { plats: 4, hand: 3, franHand: 1 }], [1, 4, { plats: 4, hand: 4, franHand: 1 }], [2, 4, { plats: 4, hand: 4, franHand: 2 }],
  ] as const) assert.deepEqual(delas(fran, till), { mal, tar: [`P4H${fran}C2`], lagger: `P4H${till}C1` }, `${fran} till ${till}`);
});

test('saknas rundan eller kortet blir det inget moment och inget fel', () => {
  const utan: Bordslage = { ...TVA, round: null };
  assert.deepEqual(momentUr(GIVEN, utan), []);
  const plan = nyPresentation([giv(8, 3), giv(2, 3), giv(3, 6), { type: 'split', box: 3, handNr: 1, nyttHandNr: 2, insats: 1 }]);
  assert.deepEqual(rader(plan, TVA), ['till-skon A1>A2.3', 'dra-kort A2.3>A2M', 'ge-kort A2M>A3 4 1 1', 'hand-hem A3>A2.3 4 1 1', 'fran-skon A2.3>A1']);
});

test('insamlingen kommer när nästa insatsfönster öppnas: plats 7 till 1 och sist dealern', () => {
  const ligger: Bordskort[] = (['DC1', 'P4H1C1', 'P5H1C1', 'P4H2C1', 'DC2'] as const).map((id) => ({ id, motiv: null }));
  const fonster = nyPresentation([{ type: 'idle' }], { kind: 'window', endAt: 0 });
  assert.deepEqual(rader(fonster, nyttLage(), ligger), ['samla-in A1>S1', 'samla-in S1>S1 5', 'samla-in S1>S1 4', 'samla-in S1>A1']);
  assert.deepEqual(sakerUr(fonster, nyttLage(), ligger).saker.map(({ tar }) => tar), [[], ['P5H1C1'], ['P4H1C1', 'P4H2C1'], ['DC1', 'DC2']]);
  assert.deepEqual(momentUr(fonster, nyttLage()), []);
  // Avräkningen tömmer ingenting: korten ligger kvar så länge utfallet visas.
  assert.deepEqual(sakerUr(nyPresentation([], { kind: 'collect' }), nyttLage(), ligger), { bord: ligger, saker: [] });
});

test('ett korts moment är över när summan får synas, och inget moment börjar före det förra kortet', () => {
  const tider = korttider(GIVEN);
  const moment = momentUr(GIVEN, TVA);
  for (const { handling, kort: draget, tidigast, klar } of moment.filter(({ handling: vad }) => vad === 'ge-kort')) {
    const nr = tider.findIndex(({ shoeDraw }) => shoeDraw === draget!.shoeDraw);
    assert.deepEqual([handling, tidigast, klar], ['ge-kort', tider[nr - 1]?.syns ?? GIVEN.startAt, tider[nr]!.syns]);
  }
  assert.deepEqual([moment[0]!.tidigast, moment.at(-1)!.klar], [GIVEN.startAt, GIVEN.endAt]);
  assert.ok(moment.every(({ nr, tidigast, klar }, i) => nr === i && tidigast < klar && klar >= (moment[i - 1]?.klar ?? 0)));
});
