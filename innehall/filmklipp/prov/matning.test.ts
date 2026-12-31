import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hoppMellan, upprepadeRutor } from '../matning.ts';

type Farg = readonly [number, number, number];
const punkter = (...farger: readonly Farg[]): Uint8Array => Uint8Array.from(farger.flat());

const GRONT: Farg = [10, 180, 60];
const HUD: Farg = [200, 130, 90];

/** Källans steg i en rörelse som börjar och slutar lugnt. */
const STEG = [0.1, 0.15, 0.2, 0.35, 0.6, 0.7, 0.95, 1.3, 1.5, 1.7, 2.2, 2, 1.8, 2.4, 1.6, 1.2, 0.8, 0.5, 0.3, 0.2, 0.12];
/** Samma rörelse där var tredje ruta är hållen, och nästa ruta tar båda stegen. */
const HALLEN = STEG.map((steg, i) => [0.004, steg + (STEG[i - 1] ?? 0), steg][i % 3]!);

test('hoppet: två gröna nyanser räknas för sig, en hand mot det gröna och ett mörkt tyg räknas i bilden', () => {
  assert.deepEqual(hoppMellan(punkter(GRONT), punkter([10, 171, 54])), { bild: 0, gront: 5 });
  assert.deepEqual(hoppMellan(punkter(GRONT), punkter(HUD)), { bild: 90, gront: null });
  assert.deepEqual(hoppMellan(punkter([30, 26, 40]), punkter([36, 32, 43])), { bild: 5, gront: null });
  // Bilden delas med alla fyra punkter, det gröna bara med de tre som är gröna i båda.
  const fyra = hoppMellan(punkter(GRONT, GRONT, GRONT, GRONT), punkter([10, 174, 57], HUD, GRONT, GRONT));
  assert.deepEqual(fyra, { bild: 22.5, gront: 1 });
});

test('hoppet: samma ruta ger 0, svaret är lika åt båda hållen, och rutor som inte går att jämföra nekas', () => {
  const [a, b] = [punkter(GRONT, HUD, [30, 26, 40]), punkter([12, 170, 66], [190, 140, 99], GRONT)];
  assert.deepEqual(hoppMellan(a, a), { bild: 0, gront: 0 });
  assert.deepEqual(hoppMellan(a, b), hoppMellan(b, a));
  assert.ok(hoppMellan(a, b).bild > 0);
  for (const [x, y] of [[a, punkter(HUD)], [punkter(), punkter()], [new Uint8Array(4), new Uint8Array(4)]] as const) {
    assert.throws(() => hoppMellan(x, y), /lika stora/);
  }
});

test('upprepade rutor: var tredje ruta hållen hittas, med rutornas nummer', () => {
  assert.deepEqual(upprepadeRutor(STEG, HALLEN), [1, 4, 7, 10, 13, 16, 19]);
});

test('upprepade rutor: ett klipp som följer källan är rent, också med mindre steg', () => {
  assert.deepEqual(upprepadeRutor(STEG, STEG), []);
  for (const del of [0.3, 0.05]) assert.deepEqual(upprepadeRutor(STEG, STEG.map((steg) => steg * del)), []);
  // Ett litet steg intill ett stort är ingen upprepning när källan gör likadant.
  assert.deepEqual(upprepadeRutor([1, 1, 20], [1, 1, 20]), []);
  assert.throws(() => upprepadeRutor(STEG, STEG.slice(1)), /lika många rutor/);
});

test('upprepade rutor: en stilla film och en paus som källan själv har räknas inte', () => {
  assert.deepEqual(upprepadeRutor(STEG.map(() => 0.005), STEG.map(() => 0)), []);
  // Pausen är över gränsen för stilla, men mycket mindre än stegen intill.
  const paus = STEG.map((steg, i) => (i === 9 ? 0.05 : steg));
  assert.deepEqual(upprepadeRutor(paus, paus.map((steg, i) => (i === 9 ? 0 : steg))), []);
});

test('brus i det gröna är ingen rörelse, men dealerns rörelse är det', () => {
  const [bredd, hojd] = [160, 90];
  let fro = 7;
  const brus = (): number => (fro = (fro * 1103515245 + 12345) % 2147483648) / 2147483648;
  /** Dealern är en mörk yta 40 punkter bred. Det gröna får nytt brus i varje ruta. */
  const rita = (vanster: number): Uint8Array =>
    punkter(
      ...Array.from({ length: bredd * hojd }, (_, p): Farg => {
        const [x, y] = [p % bredd, Math.floor(p / bredd)];
        return x >= vanster && x < vanster + 40 && y >= 20 && y < 70 ? [45, 40, 95] : [10, 165 + Math.round(20 * brus()), 60];
      }),
    );
  const rutor = [60, 60, 66, 72].map(rita);
  const hopp = rutor.slice(1).map((ruta, i) => hoppMellan(rutor[i]!, ruta));
  assert.equal(hopp[0]!.bild, 0);
  assert.ok(hopp[0]!.gront! > 1, `bruset syns i det gröna: ${hopp[0]!.gront}`);
  assert.ok(hopp[1]!.bild > 1, `dealerns rörelse syns: ${hopp[1]!.bild}`);
  // Klippet är frilagt och har inget brus. Rutan där dealern står stilla är alltså ingen upprepning.
  const kallan = hopp.map(({ bild }) => bild);
  assert.deepEqual(upprepadeRutor(kallan, [0, kallan[1]!, kallan[2]!]), []);
  assert.deepEqual(upprepadeRutor(kallan, [0, 0, kallan[2]!]), [2]);
});
