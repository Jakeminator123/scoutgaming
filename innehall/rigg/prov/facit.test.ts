// Speglingen mot games egen kod: samma docka, samma poser, samma leder. Facit skrivs av gor-facit.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { forScen, loadFigure, poseOfFrame } from '../figur/index.ts';
import { FACIT } from './facit.ts';
import { LAGEN, PERSON, provlage, UTANFOR } from './gor-facit.ts';

const NARA = 0.000_01;
/** Så många leder och poser har varje läge. Rubriken säger det, och provet håller rubriken vid det. */
const ANTAL = {
  docka: ['tretton', 13, 'åtta', 8], person: ['tretton', 13, 'åtta', 8], grundperson: ['sexton', 16, 'tio', 10], m1: ['nitton', 19, 'tio', 10],
} as const;

for (const lage of LAGEN) {
  const [ledord, ledantal, posord, posantal] = ANTAL[lage];
  test(`${lage}: ${ledord} leder i ${posord} poser hamnar inom 0,01 mm från games`, async () => {
    const { fil, person, poser, leder } = provlage(lage);
    assert.deepEqual([leder.length, poser.length], [ledantal, posantal]);
    const figur = await loadFigure(forScen(fil), person ? PERSON : {});
    assert.deepEqual(Object.keys(FACIT[lage]), poser.map((p) => p.namn));
    const fel: string[] = [];
    for (const p of poser) {
      figur.pose({ ...poseOfFrame(p.ruta, p.hoft), ...(person ? p.lage : {}) });
      figur.root.updateMatrixWorld(true);
      const facit = FACIT[lage][p.namn]!;
      assert.deepEqual(Object.keys(facit), [...leder]);
      for (const led of leder) {
        const har = figur.root.getObjectByName(led)!.localToWorld(new Vector3(...UTANFOR));
        const langt = har.distanceTo(new Vector3().fromArray(facit[led]!));
        if (!(langt <= NARA)) fel.push(`${p.namn}, ${led}: ${(langt * 1000).toFixed(3)} mm`);
      }
    }
    assert.deepEqual(fel, []);
  });
}
