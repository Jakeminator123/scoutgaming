// Insatsnivåerna, prövningen av spelets val och bordets tider.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { newGame, step } from '../karna/regler.ts';
import { ROOM_LIMIT_PRESETS, spelgranser, validateRoomGameConfig } from '../kontrakt/granser.ts';
import type { Gransniva, Insatsgranser, Spelgranser } from '../kontrakt/granser.ts';
import * as nivamodulen from '../kontrakt/gransnivaer.ts';
import type { Farg, Valor } from '../kontrakt/lage.ts';
import { ROOM_GAME_TIMERS, RORELSETIDER, speltider } from '../kontrakt/tider.ts';

const { formatAmount, roomLimitProfileNote, roomLimitProfiles } = nivamodulen;
const NIVAER = Object.entries(ROOM_LIMIT_PRESETS);
const NIVANAMN = Object.keys(ROOM_LIMIT_PRESETS) as Gransniva[];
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

test('spelgranser ger varje nivå i hela ören, med spelversionens namn', () => {
  // Skrivet för hand, aldrig räknat ur ROOM_LIMIT_PRESETS: en faktor hundra åt något håll ska fälla en rad här.
  const facit: Spelgranser[] = [
    { forval: 'casual', minMinor: 100, maxMinor: 50_000, sidoMaxMinor: 5_000, pafyllningMinor: 50_000, markerMinor: [100, 500, 1_000, 2_500, 5_000, 10_000] },
    { forval: 'prive', minMinor: 500, maxMinor: 200_000, sidoMaxMinor: 20_000, pafyllningMinor: 100_000, markerMinor: [500, 1_000, 2_500, 5_000, 10_000, 50_000] },
    { forval: 'high', minMinor: 10_000, maxMinor: 2_500_000, sidoMaxMinor: 100_000, pafyllningMinor: 5_000_000, markerMinor: [10_000, 50_000, 100_000, 500_000, 1_000_000, 2_500_000] },
  ];
  assert.deepEqual(NIVANAMN.map(spelgranser), facit);
});

test('spelgranser nekar en okänd nivå, och en ändrad kopia når aldrig kontraktet', () => {
  for (const niva of ['custom', '', '__proto__', 'constructor', 'Låg', ['prive'], null, undefined]) {
    assert.throws(() => spelgranser(niva as never), NEKAD, String(niva));
  }
  (spelgranser('casual').markerMinor as number[]).push(1);
  assert.equal(spelgranser('casual').markerMinor.length, 6);
  assert.equal(ROOM_LIMIT_PRESETS.casual.chips.length, 6);
});

test('marker räknas om till ören på exakt ett ställe', () => {
  const rot = new URL('../', import.meta.url);
  const OMRAKNING = /[*/]\s*(?:100n?|1e2|0\.01)\b|\b(?:100n?|1e2|0\.01)\s*[*/]/g;
  const stallen = ['kontrakt', 'karna', 'spelbord'].flatMap((mapp) => {
    const plats = new URL(`${mapp}/`, rot);
    if (!existsSync(plats)) return [];
    return readdirSync(plats, { recursive: true, encoding: 'utf8' }).filter((namn) => namn.endsWith('.ts')).flatMap((namn) => {
      const kod = readFileSync(new URL(namn.replaceAll('\\', '/'), plats), 'utf8').replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, '');
      return (kod.match(OMRAKNING) ?? []).map(() => `${mapp}/${namn}`);
    });
  });
  assert.deepEqual(stallen, ['kontrakt/granser.ts']);
});

test('kärnan i ören: varje marker ger hela ören i försäkring och blackjack', () => {
  const FORSAKRING: [Valor, Farg][] = [['9', '♠'], ['A', '♦'], ['8', '♣'], ['K', '♥']];
  const BLACKJACK: [Valor, Farg][] = [['A', '♠'], ['9', '♦'], ['K', '♣'], ['8', '♥']];
  for (const niva of NIVANAMN) {
    const { minMinor, maxMinor, sidoMaxMinor, markerMinor } = spelgranser(niva);
    const limits = { min: minMinor, max: maxMinor, sideMax: sidoMaxMinor };
    for (const insats of new Set([minMinor, ...markerMinor, maxMinor])) {
      const oren = [...belopp(limits, insats, FORSAKRING), ...belopp(limits, insats, BLACKJACK)];
      assert.deepEqual(oren, [insats, insats * 0.5, insats * 1.5, insats, insats * 2.5], niva);
      for (const tal of oren) assert.ok(Number.isSafeInteger(tal), `${niva}: ${tal} är inte hela ören`);
    }
    // En insats som någon räknat i marker når inte gränsen, och en som räknats om två gånger går över den.
    for (const fel of [minMinor / 100, maxMinor * 100]) {
      assert.throws(() => belopp(limits, fel, BLACKJACK), { code: 'INVALID_STAKE' }, `${niva}: ${fel}`);
    }
    // Kärnan nekar inte ett udda antal ören, fast försäkringen och utbetalningarna då blir halva. Det gör spelbordet.
    const udda = [...belopp(limits, minMinor + 1, FORSAKRING), ...belopp(limits, minMinor + 1, BLACKJACK)];
    assert.equal(udda.filter((tal) => !Number.isInteger(tal)).length, 3, `${niva}: försäkringen och båda utbetalningarna`);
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
  assert.deepEqual(nivaer.map((rad) => [rad.id, rad.label]), [['casual', 'Låg'], ['prive', 'Mellan'], ['high', 'Hög']]);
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

test('speltider ger spelversionens fyra tider, var och en ur sitt eget tal', () => {
  assert.deepEqual(speltider(), { insatsMs: 20000, beslutMs: 15000, ledMs: RORELSETIDER.leadMs, kortMs: RORELSETIDER.cardMs });
  assert.notEqual(RORELSETIDER.leadMs, RORELSETIDER.cardMs, 'är talen lika syns inte om de byter plats');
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
