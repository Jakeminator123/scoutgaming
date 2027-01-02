// Det Sprites får veta om en spelare: referensen, namnet och historiken i minnet. Utan bord och utan klocka.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LANGSTA_NAMN, liknarEpost } from '@scout/tjanster-sprites/kontrakt';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { namnet, skapaSpelarna } from '../bordsbild/spelarna.ts';

const HEMLIGHET = 'provhemlighet-'.repeat(3);
const ETT = '00000000-0000-4000-8000-0000000000e1';
const TVA = '00000000-0000-4000-8000-0000000000e2';
const BORDET = { bolag: 'bolag-a', bord: 'bord-1', dealer: 'dealer-1' };
const TOM = { senaste: [], sittning: { hander: 0, netto: 0 } };
type Kvitto = Bordslage['me']['lastSettlement'];

/** Ett kvitto med en hand per netto, alla med 1 000 satsat. */
const kvittot = (roundId: string, ...netton: readonly number[]): Kvitto => ({
  roundId, insats: 0, ater: 0, dealer: [],
  hands: netton.map((netto) => ({ stake: 1_000, pp: 0, tp: 0, insured: 0, result: 1_000 + netto, insuranceReturn: 0, sideReturn: 0 })) as never,
});

test('referensen är densamma överallt, olika för två konton och går inte att räkna fram utan hemligheten', () => {
  const spelarna = skapaSpelarna(HEMLIGHET);
  const referens = spelarna.referens(ETT);
  assert.match(referens, /^[0-9a-f]{64}$/);
  assert.equal(skapaSpelarna(HEMLIGHET).referens(ETT), referens, 'också efter en omstart');
  assert.notEqual(spelarna.referens(TVA), referens);
  assert.notEqual(skapaSpelarna(`${HEMLIGHET}2`).referens(ETT), referens);
});

test('ett namn som är en e-postadress maskeras utan domän, och ett namn som inte duger blir platsens nummer', () => {
  const fall: [string | undefined, string][] = [
    ['Provperson A', 'Provperson A'],
    ['  Provperson   B ', 'Provperson B'],
    ['provperson@example.test', 'p***'],
    ['Provperson@ example.test', 'P***'],
    ['provperson＠example．test', 'p***'],
    ['@example.test', 'Spelare 3'],
    ['Prov @ person', 'Prov @ person'],
    [undefined, 'Spelare 3'],
    ['', 'Spelare 3'],
    ['x'.repeat(200), 'Spelare 3'],
    ['Prov\u202Eperson', 'Spelare 3'],
  ];
  for (const [namn, vantat] of fall) {
    const visat = namnet(namn, 2);
    assert.equal(visat, vantat, JSON.stringify(namn));
    assert.ok(!liknarEpost(visat) && [...visat].length <= LANGSTA_NAMN);
  }
});

test('kvittot räknas en gång, aldrig det från före sittningen, och de tio nyaste händerna följer med', () => {
  const spelarna = skapaSpelarna(HEMLIGHET);
  const las = (kvitto: Kvitto) => spelarna.historik(BORDET, ETT, kvitto);
  spelarna.sitter(BORDET, [ETT]);
  assert.deepEqual(las(kvittot('r0', 500)), TOM, 'rundan före sittningen');
  assert.deepEqual(las(kvittot('r1', 1_000, -1_000)).sittning, { hander: 2, netto: 0 });
  assert.deepEqual(las(kvittot('r1', 1_000, -1_000)).sittning, { hander: 2, netto: 0 }, 'samma kvitto en gång till');
  for (let nr = 2; nr <= 11; nr++) las(kvittot(`r${nr}`, 1_000));
  const { senaste, sittning } = las(kvittot('r11', 1_000));
  assert.deepEqual([senaste.length, senaste[0]!.runda, senaste.at(-1)!.runda, sittning], [10, 'r11', 'r2', { hander: 12, netto: 10_000 }]);
});

test('två bolag delar aldrig historik, inte heller för samma spelare och dealer. Två bord i samma bolag gör det', () => {
  const spelarna = skapaSpelarna(HEMLIGHET);
  const annatBolag = { ...BORDET, bolag: 'bolag-b', bord: 'bord-2' };
  const annatBord = { ...BORDET, bord: 'bord-3' };
  const annanDealer = { ...BORDET, dealer: 'dealer-2', bord: 'bord-4' };
  const alla = [BORDET, annatBolag, annatBord, annanDealer];
  for (const bordet of alla) {
    spelarna.sitter(bordet, [ETT]);
    spelarna.historik(bordet, ETT, null);
  }
  spelarna.historik(BORDET, ETT, kvittot('r1', 1_000));
  const netton = alla.map((bordet) => spelarna.historik(bordet, ETT, bordet === BORDET ? kvittot('r1', 1_000) : null).sittning.netto);
  assert.deepEqual(netton, [1_000, 0, 1_000, 0]);
});

test('den som reser sig glöms, och börjar om tom när den sätter sig igen', () => {
  const spelarna = skapaSpelarna(HEMLIGHET);
  spelarna.heter(ETT, 'Provperson A');
  spelarna.sitter(BORDET, [ETT, TVA]);
  spelarna.historik(BORDET, ETT, null);
  spelarna.historik(BORDET, TVA, null);
  spelarna.historik(BORDET, ETT, kvittot('r1', 1_000));
  spelarna.sitter(BORDET, [TVA]);
  assert.deepEqual([spelarna.antal(), spelarna.namn(ETT, 0)], [{ namn: 0, sittningar: 1, bord: 1 }, 'Spelare 1']);
  spelarna.sitter(BORDET, [ETT, TVA]);
  assert.deepEqual(spelarna.historik(BORDET, ETT, kvittot('r1', 1_000)), TOM);
  // En ny dealer vid bordet är en ny sittning.
  spelarna.historik(BORDET, ETT, kvittot('r2', 1_000));
  const bytt = { ...BORDET, dealer: 'dealer-2' };
  spelarna.sitter(bytt, [ETT]);
  assert.deepEqual(spelarna.historik(bytt, ETT, kvittot('r2', 1_000)), TOM);
  spelarna.sitter(bytt, []);
  assert.deepEqual(spelarna.antal(), { namn: 0, sittningar: 0, bord: 0 });
});

test('minnet har ett tak: den som har varit tyst längst faller bort', () => {
  const spelarna = skapaSpelarna(HEMLIGHET, 3);
  const konton = Array.from({ length: 6 }, (_, nr) => `konto-${nr}`);
  for (const [nr, konto] of konton.entries()) {
    const bordet = { ...BORDET, bord: `bord-${nr}` };
    spelarna.heter(konto, `Provperson ${nr}`);
    spelarna.sitter(bordet, [konto]);
    spelarna.historik(bordet, konto, null);
  }
  const { namn, sittningar } = spelarna.antal();
  assert.deepEqual([namn, sittningar, spelarna.namn('konto-0', 0), spelarna.namn('konto-5', 0)], [3, 3, 'Spelare 1', 'Provperson 5']);
});
