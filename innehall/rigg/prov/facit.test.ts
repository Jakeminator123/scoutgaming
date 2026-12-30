// Speglingen mot games egen kod: samma docka, samma poser, samma leder. Facit skrivs av gor-facit.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { provdocka } from '@scout/prov-klick/provdocka';
import { Vector3 } from 'three';
import { forScen, loadFigure, poseOfFrame } from '../figur/index.ts';
import { FACIT } from './facit.ts';
import { FACITLEDER, LAGEN, PERSON, provperson, provposer, UTANFOR } from './gor-facit.ts';

const NARA = 0.000_01;

for (const lage of LAGEN) {
  test(`${lage}: tretton leder i åtta poser hamnar inom 0,01 mm från games`, async () => {
    const person = lage === 'person';
    const figur = await loadFigure(forScen(person ? provperson() : provdocka()), person ? PERSON : {});
    const poser = provposer();
    assert.deepEqual(Object.keys(FACIT[lage]), poser.map((p) => p.namn));
    const fel: string[] = [];
    for (const p of poser) {
      figur.pose({ ...poseOfFrame(p.ruta, p.hoft), ...(person ? p.lage : {}) });
      figur.root.updateMatrixWorld(true);
      const facit = FACIT[lage][p.namn]!;
      assert.deepEqual(Object.keys(facit), [...FACITLEDER]);
      for (const led of FACITLEDER) {
        const har = figur.root.getObjectByName(led)!.localToWorld(new Vector3(...UTANFOR));
        const langt = har.distanceTo(new Vector3().fromArray(facit[led]!));
        if (!(langt <= NARA)) fel.push(`${p.namn}, ${led}: ${(langt * 1000).toFixed(3)} mm`);
      }
    }
    assert.deepEqual(fel, []);
  });
}
