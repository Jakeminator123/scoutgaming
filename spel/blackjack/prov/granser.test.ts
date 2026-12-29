// Insatsnivåerna, prövningen av spelets val och bordets tider.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { newGame, step } from '../karna/regler.ts';
import { ROOM_LIMIT_PRESETS, validateRoomGameConfig } from '../kontrakt/granser.ts';
import type { Insatsgranser } from '../kontrakt/granser.ts';
import * as nivamodulen from '../kontrakt/gransnivaer.ts';
import type { Farg, Valor } from '../kontrakt/lage.ts';
import { ROOM_GAME_TIMERS, RORELSETIDER } from '../kontrakt/tider.ts';

const { formatAmount, roomLimitProfileNote, roomLimitProfiles } = nivamodulen;
const NIVAER = Object.entries(ROOM_LIMIT_PRESETS);
const NEKAD = { message: 'studio_invalid_room_game_config', code: 'studio_invalid_room_game_config', statusCode: 422 };

test('de tre nivåerna har exakt de här talen, i den här ordningen', () => {
  // Talen skrivs ut för hand. En ändrad gräns ska kräva en ändrad rad här.
  const facit: [string, Insatsgranser][] = [
    ['casual', { min: 1, max: 500, sideMax: 50, chips: [1, 5, 10, 25, 50, 100], refill: 500 }],
    ['prive', { min: 5, max: 2000, sideMax: 200, chips: [5, 10, 25, 50, 100, 500], refill: 1000 }],
    ['high', { min: 100, max: 25000, sideMax: 1000, chips: [100, 500, 1000, 5000, 10000, 25000], refill: 50000 }],
  ];
  assert.deepEqual(NIVAER, facit);
});

test('nivåerna och tiderna går inte att ändra i minnet', () => {
  for (const del of [ROOM_LIMIT_PRESETS, ...NIVAER.flatMap(([, niva]) => [niva, niva.chips]), ROOM_GAME_TIMERS, RORELSETIDER]) {
    assert.ok(Object.isFrozen(del), JSON.stringify(del));
  }
});

for (const [namn, { min, max, sideMax, chips, refill }] of NIVAER) {
  test(`${namn}: gränserna går ihop och varje marker går att satsa`, () => {
    for (const tal of [min, max, sideMax, refill, ...chips]) assert.ok(Number.isSafeInteger(tal) && tal > 0, `${tal} är ingen hel marker`);
    assert.ok(min <= max, 'min är över max');
    assert.ok(sideMax <= max, 'sideMax är över max');
    assert.deepEqual([...new Set(chips)].sort((a, b) => a - b), chips, 'markerna står inte i stigande ordning');
    // Den minsta markern ska räcka som insats ensam, och den ska också gå att lägga som sidoinsats.
    assert.ok(chips[0]! >= min, 'den minsta markern når inte min');
    assert.ok(chips[0]! <= sideMax, 'ingen marker ryms i en sidoinsats');
    assert.ok(chips.at(-1)! <= max, 'den största markern är över max');
    assert.ok(refill >= min, 'en påfyllning räcker inte till en insats');
  });
}

// Kärnans belopp för en insats på plats 0: insatsen, försäkringen om den erbjuds, och utbetalningen.
// Korten ges i ordningen spelaren, dealerns öppna, spelaren, dealerns dolda, och rundan ska vara avgjord utan något val.
function belopp(limits: { min: number; max: number; sideMax: number }, main: number, kort: readonly [Valor, Farg][]): number[] {
  const random = deterministicRandom('enheten'), config = { limits };
  const { state } = newGame({ random });
  state.shoe!.cards.splice(-kort.length, kort.length, ...kort.map(([r, s]) => ({ r, s })).reverse());
  const bets = Array.from({ length: 7 }, (_, plats) => ({ main: plats === 0 ? main : 0, pp: 0, tp: 0 }));
  const funding = { available: 0, reserved: { stake: { 0: main }, insurance: { 0: main / 2 } } };
  const steg = [step(state, { op: 'start', bets }, config, { random, funding })];
  const roundId = steg[0]!.state.roundId!;
  if (steg[0]!.state.round!.phase === 'insurance') steg.push(step(steg[0]!.state, { op: 'insurance', take: true, roundId }, config, { random, funding }));
  steg.push(step(steg.at(-1)!.state, { op: 'collect', roundId }, config, { random }));
  return steg.flatMap((utfall) => utfall.effects.map((effekt) => effekt.amount));
}

test('nivåerna och kärnan räknar i marker: en udda insats ger halva marker, som är hela ören först efter gånger 100', () => {
  const FORSAKRING: [Valor, Farg][] = [['9', '♠'], ['A', '♦'], ['8', '♣'], ['K', '♥']];
  const BLACKJACK: [Valor, Farg][] = [['A', '♠'], ['9', '♦'], ['K', '♣'], ['8', '♥']];
  for (const [namn, { min, max, sideMax }] of NIVAER) {
    const udda = min % 2 ? min : min + 1;
    const marker = [...belopp({ min, max, sideMax }, udda, FORSAKRING), ...belopp({ min, max, sideMax }, udda, BLACKJACK)];
    assert.deepEqual(marker, [udda, udda * 0.5, udda * 1.5, udda, udda * 2.5], namn);
    for (const tal of marker) assert.ok(Number.isSafeInteger(tal * 100), `${namn}: ${tal} marker är inte hela ören`);
    // Spelversionens gränser är i ören. Skickas de in som de är blir samma rundor halva ören, och dem nekar plånboken.
    const oren = { min: min * 100, max: max * 100, sideMax: sideMax * 100 };
    const fel = [...belopp(oren, oren.min + 1, FORSAKRING), ...belopp(oren, oren.min + 1, BLACKJACK)];
    assert.equal(fel.filter((tal) => !Number.isInteger(tal)).length, 3, `${namn}: försäkringen och båda utbetalningarna`);
  }
});

test('varje språk och nivå godtas, och svaret är ett eget objekt med bara de två fälten', () => {
  for (const language of ['en', 'sv']) {
    for (const [limitPreset] of NIVAER) {
      const val = { limitPreset, language };
      const svar = validateRoomGameConfig(val);
      assert.deepEqual(svar, { language, limitPreset });
      assert.notEqual(svar, val);
    }
  }
});

test('ett val som inte är exakt språk och nivå nekas med 422', () => {
  const ratt = { language: 'sv', limitPreset: 'prive' };
  const fel: [string, unknown][] = [
    ['inget värde', undefined],
    ['null', null],
    ['text', 'prive'],
    ['lista', ['sv', 'prive']],
    ['tomt objekt', {}],
    ['okänt språk', { ...ratt, language: 'de' }],
    ['språk med fel skiftläge', { ...ratt, language: 'SV' }],
    ['språk i en lista', { ...ratt, language: ['sv'] }],
    ['okänd nivå', { ...ratt, limitPreset: 'custom' }],
    ['tom nivå', { ...ratt, limitPreset: '' }],
    ['nivå i en lista', { ...ratt, limitPreset: ['prive'] }],
    ['egna gränser i stället för nivå', { ...ratt, limitPreset: { min: 1, max: 1_000_000 } }],
    ['nivån __proto__', { ...ratt, limitPreset: '__proto__' }],
    ['nivån constructor', { ...ratt, limitPreset: 'constructor' }],
    ['utan språk', { limitPreset: 'prive' }],
    ['utan nivå', { language: 'sv' }],
    ['extra fält', { ...ratt, betMs: 1 }],
    ['extra fält i stället för nivå', { language: 'sv', max: 1 }],
    // JSON.parse gör __proto__ till ett eget fält. Det är så det kommer över nätet.
    ['__proto__ som extra fält', JSON.parse('{"language":"sv","limitPreset":"prive","__proto__":{"max":1}}')],
    ['__proto__ i stället för nivå', JSON.parse('{"language":"sv","__proto__":{"limitPreset":"prive"}}')],
    ['ärvda fält', Object.create(ratt)],
    ['ärvd nivå bredvid ett extra fält', Object.assign(Object.create({ limitPreset: 'prive' }), { language: 'sv', max: 1 })],
    ['en lista med rätt fält', Object.assign([], ratt)],
  ];
  for (const [namn, val] of fel) assert.throws(() => validateRoomGameConfig(val), NEKAD, namn);
});

// Det gamla fallet ur room-limit-profiles.test.mjs.
test('de tre nivåerna visar kontraktets tal och bara insatser: ingen plats och ingen bild', () => {
  const nivaer = roomLimitProfiles();
  assert.deepEqual(nivaer.map((rad) => [rad.id, rad.label]), [['casual', 'Casual'], ['prive', 'Privé'], ['high', 'High']]);
  for (const rad of nivaer) {
    const niva = ROOM_LIMIT_PRESETS[rad.id];
    assert.deepEqual([rad.min, rad.max, rad.sideMax, rad.chips, rad.refill], [niva.min, niva.max, niva.sideMax, [...niva.chips], niva.refill]);
    assert.deepEqual(Object.keys(rad).filter((nyckel) => ['place', 'image', 'alt'].includes(nyckel)), [], 'en nivå är bara insatser');
  }
  assert.equal(nivaer[1]!.stakes, `${(5).toLocaleString('sv-SE')}–${(2000).toLocaleString('sv-SE')}`);
  assert.match(roomLimitProfileNote, /Samma spel och regler/);
  assert.equal('roomLimitProfileImage' in nivamodulen, false);
});

test('insatserna skrivs på svenska, och en ändrad kopia når aldrig kontraktet', () => {
  assert.deepEqual(roomLimitProfiles().map((rad) => rad.stakes), ['1–500', '5–2\u00a0000', '100–25\u00a0000']);
  assert.equal(formatAmount(1_000_000), '1\u00a0000\u00a0000');
  const kopia = roomLimitProfiles()[0]!;
  kopia.chips.push(1_000_000);
  kopia.max = 1_000_000;
  assert.deepEqual(roomLimitProfiles()[0]!.chips, [1, 5, 10, 25, 50, 100]);
  assert.equal(roomLimitProfiles()[0]!.max, 500);
});

test('spelaren har 20 sekunder att satsa och 15 att välja', () => {
  assert.deepEqual(ROOM_GAME_TIMERS, { betMs: 20000, actionMs: 15000 });
});

test('rörelsernas tider rymmer vändningen och det längsta givklippet, och är märkta som provtal', () => {
  assert.deepEqual(Object.keys(RORELSETIDER), ['leadMs', 'cardMs']);
  for (const [namn, tid] of Object.entries(RORELSETIDER)) assert.ok(Number.isSafeInteger(tid), `${namn} är inget heltal`);
  assert.ok(RORELSETIDER.leadMs >= 3800, 'vändningen tar 3,8 s');
  assert.ok(RORELSETIDER.cardMs >= 2930, 'det längsta givklippet tar 2,93 s');
  // Etapp 5 mäter talen, stryker ordet i tider.ts och byter raden nedan mot de mätta talen.
  const kalla = readFileSync(new URL('../kontrakt/tider.ts', import.meta.url), 'utf8');
  assert.match(kalla, /\/\*\*(?:(?!\*\/)[^])*\bPROVTAL\b(?:(?!\*\/)[^])*\*\/\s*export const RORELSETIDER\b/);
});
