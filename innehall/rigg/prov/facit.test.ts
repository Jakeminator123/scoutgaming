// Provdockans leder hamnar där facit säger, i fyra lägen. Är ändringen menad: kör gor-facit.ts och höj kodversionen, se LAS-MIG.md.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FACIT } from './facit.ts';
import { LAGEN, provlage, raknaLage } from './gor-facit.ts';

const NARA = 0.000_01;
/** Så många leder och poser har varje läge. Rubriken säger det, och provet håller rubriken vid det. */
const ANTAL = {
  docka: ['tretton', 13, 'åtta', 8], person: ['tretton', 13, 'åtta', 8], grundperson: ['sexton', 16, 'tio', 10], m1: ['nitton', 19, 'tio', 10],
} as const;

for (const lage of LAGEN) {
  const [ledord, ledantal, posord, posantal] = ANTAL[lage];
  test(`${lage}: ${ledord} leder i ${posord} poser hamnar inom 0,01 mm från facit`, async () => {
    const { poser, leder } = provlage(lage);
    assert.deepEqual([leder.length, poser.length], [ledantal, posantal]);
    assert.deepEqual(Object.keys(FACIT[lage]), poser.map((p) => p.namn));
    const fel: string[] = [];
    for (const [namn, har] of Object.entries(await raknaLage(lage))) {
      const facit = FACIT[lage][namn]!;
      assert.deepEqual(Object.keys(facit), [...leder]);
      for (const [led, p] of Object.entries(har)) {
        const langt = Math.hypot(...p.map((v, i) => v - facit[led]![i]!));
        if (!(langt <= NARA)) fel.push(`${namn}, ${led}: ${(langt * 1000).toFixed(3)} mm`);
      }
    }
    assert.deepEqual(fel, []);
  });
}
