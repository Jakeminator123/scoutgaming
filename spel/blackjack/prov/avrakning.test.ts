// Raden som sparas per spelare: vad rundan drog och vad som gick tillbaka. Händerna kommer ur kärnan med kort som provet
// har lagt, och varje belopp är räknat för hand i hela ören.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { newGame, step, type Kommando, type Tackning } from '../karna/regler.ts';
import type { Atgard, Insats, Valor } from '../kontrakt/lage.ts';
import { avrakningsrader } from '../spelbord/avrakning.ts';

const FORSTA = '00000000-0000-4000-8000-0000000000a1';
const ANDRA = '00000000-0000-4000-8000-0000000000b1';
const limits = { min: 500, max: 200_000, sideMax: 200_000 };

type Spel = { agare: Record<number, string>; insatser: Record<number, Partial<Insats>>; kort: readonly Valor[]; drag?: readonly Atgard[]; forsakrade?: readonly number[] };
/** Korten kommer i den ordning de dras: platserna från höger, dealerns öppna, platserna igen, dealerns dolda, sedan dragen. */
function spela({ agare, insatser, kort, drag = [], forsakrade = [] }: Spel) {
  const random = deterministicRandom('avräkningen');
  const platser = Array.from({ length: 7 }, (_, plats) => plats);
  const bets = platser.map((plats): Insats => ({ main: 0, pp: 0, tp: 0, ...insatser[plats] }));
  const stake = Object.fromEntries(bets.map(({ main, pp, tp }, plats) => [plats, main + pp + tp]));
  const insurance = Object.fromEntries(bets.map(({ main }, plats) => [plats, main / 2]));
  const funding: Tackning = { available: 100_000, reserved: { stake, insurance } };
  let { state } = newGame({ random });
  // Samma färg på alla kort. Ett par är då alltid ett perfekt par, och tre kort alltid minst en färg.
  state.shoe!.cards.splice(-kort.length, kort.length, ...kort.map((r) => ({ r, s: '♠' as const })).reverse());
  const kor = (kommando: Kommando) => {
    const ut = step(state, kommando, { limits }, { random, funding });
    ({ state } = ut);
    return ut;
  };
  let { view } = kor({ op: 'start', bets });
  const roundId = state.roundId!;
  if (view.round!.phase === 'insurance') ({ view } = kor({ op: 'insurance', roundId, takeBoxes: [...forsakrade] }));
  for (const action of drag) {
    const { active, hands } = view.round!;
    ({ view } = kor({ op: 'act', action, roundId, turnSeq: view.turnSeq, box: hands[active]!.box, handIndex: active }));
  }
  assert.equal(view.round!.phase, 'settled', 'provets drag räckte inte');
  const { hands } = view.round!;
  const { effects } = kor({ op: 'collect', roundId });
  const rader = avrakningsrader({
    hander: hands, agare: platser.map((plats) => agare[plats] ?? null), utbetalningar: effects.filter(({ kind }) => kind === 'payout'),
  });
  // Händerna följer med som de är. Provet jämför platserna och beloppen.
  return rader.map(({ hander, ...rad }) => ({ ...rad, platser: hander.map(({ box }) => box) }));
}

test('sidoinsatsen räknas in i det som drogs, och dess vinst i det som går tillbaka', () => {
  // Perfekt par på 500 ger 25:1, alltså 13 000. Samma färg på tre kort ger 5:1 på 500: 3 000. Handen 16 förlorar mot 20.
  const rader = spela({ agare: { 3: FORSTA }, insatser: { 3: { main: 1000, pp: 500, tp: 500 } }, kort: ['8', '10', '8', 'K'], drag: ['stand'] });
  assert.deepEqual(rader, [{ spelarId: FORSTA, insats: 2000, ater: 16_000, platser: [3] }]);
});

test('försäkringen är en del av insatsen, och betalar två till ett mot blackjack', () => {
  const insatser = { 3: { main: 1000 }, 4: { main: 1000 } };
  const rader = spela({ agare: { 3: FORSTA, 4: ANDRA }, insatser, kort: ['10', '10', 'A', '9', '9', 'K'], forsakrade: [3] });
  assert.deepEqual(rader, [
    { spelarId: FORSTA, insats: 1500, ater: 1500, platser: [3] },
    { spelarId: ANDRA, insats: 1000, ater: 0, platser: [4] },
  ]);
});

test('en dubbling räknas en gång, och hela insatsen betalas ut dubbelt', () => {
  // 11 och en tia är 21. Dealern har 16 och drar en tia.
  const rader = spela({ agare: { 3: FORSTA }, insatser: { 3: { main: 1000 } }, kort: ['6', '6', '5', '10', '10', 'K'], drag: ['double'] });
  assert.deepEqual(rader, [{ spelarId: FORSTA, insats: 2000, ater: 4000, platser: [3] }]);
});

test('en delad hand ger en rad med båda händerna, också när den ena dubblas', () => {
  // 8 och 8 delas. Den nya handen spelas först: 8 och 3 dubblas med en nia till 20. Den gamla stannar på 18. Dealern har 19.
  const kort: Valor[] = ['8', '9', '8', '10', '10', '3', '9'];
  const rader = spela({ agare: { 3: FORSTA }, insatser: { 3: { main: 1000 } }, kort, drag: ['split', 'double', 'stand'] });
  assert.deepEqual(rader, [{ spelarId: FORSTA, insats: 3000, ater: 4000, platser: [3, 3] }]);
});

test('två platser för samma spelare blir en rad, och en annan spelares hand räknas aldrig in', () => {
  // Från höger: plats 5 har 20, plats 3 har 17 och plats 1 blackjack. Dealern har 17.
  const insatser = { 1: { main: 1000 }, 3: { main: 2000 }, 5: { main: 500 } };
  const rader = spela({ agare: { 1: ANDRA, 3: FORSTA, 5: ANDRA }, insatser, kort: ['10', '10', 'A', '9', 'K', '7', 'K', '8'], drag: ['stand', 'stand'] });
  assert.deepEqual(rader, [
    { spelarId: FORSTA, insats: 2000, ater: 2000, platser: [3] },
    { spelarId: ANDRA, insats: 1500, ater: 3500, platser: [1, 5] },
  ]);
});

test('den som förlorar allt får också en rad, och den som bara sitter får ingen', () => {
  const rader = spela({
    agare: { 2: ANDRA, 3: FORSTA, 4: FORSTA }, insatser: { 3: { main: 1000 }, 4: { main: 1000, pp: 500 } }, kort: ['10', '10', '9', '6', '8', '10', 'K'],
    drag: ['hit', 'stand'],
  });
  assert.deepEqual(rader, [{ spelarId: FORSTA, insats: 2500, ater: 0, platser: [3, 4] }]);
});
