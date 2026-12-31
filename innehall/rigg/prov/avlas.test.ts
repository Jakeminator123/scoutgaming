// Avläsningen av en ställd figur: lägger man den på en ny figur av samma docka står den likadant.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROVSPAR } from '@scout/prov-klick/provdocka';
import type { Object3D, SkinnedMesh } from 'three';
import type { Stallning } from '../bakfil.ts';
import { avlasare, dealerlage, forScen, loadFigure, poseOfFrame, type Figure } from '../figur/index.ts';
import { PERSON, rutaUr } from './gor-facit.ts';
import { docka, LAGEN } from './provrorelse.ts';

const KORT: Stallning['kort'] = { c: [0.1, 0.8, 0.2], l: [1, 0, 0], n: [0, 1, 0] };
const FORMER = { jawOpen: 0.5, eyeBlinkLeft: 0.25 };

const nyFigur = (lage: (typeof LAGEN)[number]): Promise<Figure> => loadFigure(forScen(docka(lage).fil), lage === 'person' ? PERSON : {});
const stall = (figur: Figure, lage: (typeof LAGEN)[number], ruta: number): void =>
  figur.pose({ ...poseOfFrame({ ...rutaUr('vila', ruta), a: FORMER }, [...PROVSPAR.vila.hoft]), ...(lage === 'person' ? dealerlage([0.02], 0, 8) : {}) });

/** Lederna med namnen ur dockans 3D-fil. Skrivet här för sig, så att provet inte lånar avläsningens egen lista. */
function lederI({ root }: Figure): Map<string, Object3D> {
  const leder = new Map<string, Object3D>([['', root]]);
  root.traverse((o) => {
    if ((o as Object3D & { isBone?: boolean }).isBone) leder.set((o.userData as { name?: string }).name ?? o.name, o);
  });
  return leder;
}
const hud = ({ root }: Figure): SkinnedMesh => root.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
const platser = (figur: Figure): Map<string, number[]> => {
  figur.root.updateMatrixWorld(true);
  return new Map([...lederI(figur)].map(([namn, led]) => [namn, led.matrixWorld.toArray()]));
};

for (const lage of LAGEN) {
  test(`${lage}: den avlästa ställningen ger samma plats för varje led på en ny figur, och formerna följer med`, async () => {
    const figur = await nyFigur(lage);
    const avlas = avlasare(figur);
    stall(figur, lage, 0);
    const stallning = avlas(KORT);
    const facit = platser(figur);

    const ny = await nyFigur(lage);
    const nyaLeder = lederI(ny);
    assert.deepEqual(Object.keys(stallning.leder).sort(), [...nyaLeder.keys()].sort());
    for (const [namn, { vridning, lage: plats, skala }] of Object.entries(stallning.leder)) {
      const led = nyaLeder.get(namn)!;
      led.quaternion.fromArray(vridning!);
      led.position.fromArray(plats!);
      led.scale.fromArray(skala!);
    }
    for (const [namn, matris] of platser(ny)) {
      const skillnad = Math.max(...matris.map((tal, i) => Math.abs(tal - facit.get(namn)![i]!)));
      assert.ok(skillnad < 1e-9, `Leden "${namn}" hamnar ${skillnad} fel.`);
    }

    assert.deepEqual(stallning.kort, KORT);
    assert.deepEqual(Object.keys(stallning.former).sort(), Object.keys(hud(ny).morphTargetDictionary!).sort());
    for (const [form, vikt] of Object.entries(stallning.former)) assert.equal(vikt, (FORMER as Record<string, number>)[form] ?? 0, form);
  });
}

test('varje avläsning är figuren just då, och en gammal avläsning ändras inte', async () => {
  const figur = await nyFigur('docka');
  const avlas = avlasare(figur);
  const forst = avlas(null);
  const kopia = structuredClone(forst);
  stall(figur, 'docka', 0);
  const sedan = avlas(null);
  assert.deepEqual(forst, kopia);
  assert.notDeepEqual(sedan.leder, forst.leder);
  assert.notDeepEqual(sedan.former, forst.former);
  assert.equal(sedan.kort, null);
});
