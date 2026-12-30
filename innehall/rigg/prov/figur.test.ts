// Det som alltid ska gälla när en docka ställs, vilken docka det än är.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { provdocka, PROVSPAR, type SparId } from '@scout/prov-klick/provdocka';
import { Vector3, type Object3D, type SkinnedMesh } from 'three';
import { dealerlage, forScen, loadFigure, lyftkurva, poseOfFrame, type Figure } from '../figur/index.ts';
import { PERSON, provperson, provposer, rutaUr, type Ruta } from './gor-facit.ts';

const led = (figur: Figure, namn: string): Vector3 => figur.root.getObjectByName(namn)!.getWorldPosition(new Vector3());

/** Varje rörligt ben: armarnas, benens och fingrarnas delar. */
const BEN = ['Left', 'Right'].flatMap((s) => [
  [`${s}Arm`, `${s}ForeArm`], [`${s}ForeArm`, `${s}Hand`], [`${s}UpLeg`, `${s}Leg`], [`${s}Leg`, `${s}Foot`],
  ...['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].flatMap((f) => [
    [`${s}Hand`, `${s}Hand${f}1`], [`${s}Hand${f}1`, `${s}Hand${f}2`], [`${s}Hand${f}2`, `${s}Hand${f}3`],
  ]),
]) as [string, string][];
const langder = (figur: Figure) => BEN.map(([a, b]) => led(figur, a).distanceTo(led(figur, b)));

for (const lage of ['docka', 'person'] as const) {
  test(`${lage}: varje ben har samma längd och handleden når sitt mål i alla rutor`, async () => {
    const person = lage === 'person';
    const figur = await loadFigure(forScen(person ? provperson() : provdocka()), person ? PERSON : {});
    const fore = langder(figur);
    for (const id of Object.keys(PROVSPAR) as SparId[]) {
      const rutor = PROVSPAR[id].rutor.map((_, i) => rutaUr(id, i));
      const lyft = lyftkurva(rutor, PROVSPAR[id].bilderPerSekund);
      for (const [n, ruta] of rutor.entries()) {
        figur.pose({ ...poseOfFrame(ruta, [...PROVSPAR[id].hoft]), ...(person ? dealerlage(lyft, n, 8) : {}) });
        figur.root.updateMatrixWorld(true);
        for (const [i, langd] of langder(figur).entries()) {
          assert.ok(Math.abs(langd - fore[i]!) < 1e-6, `${id} ruta ${n}: benet från ${BEN[i]!.join(' till ')} har ändrat längd`);
        }
        const { wristTargets } = figur.measure();
        for (const [i, namn] of ['RightHand', 'LeftHand'].entries()) {
          const langt = led(figur, namn).distanceTo(new Vector3(...wristTargets[i]!));
          assert.ok(langt < 0.0001, `${id} ruta ${n}: ${namn} är ${(langt * 1000).toFixed(2)} mm från målet`);
        }
      }
    }
  });
}

/** Rutan med båda händerna vridna runt sina underarmar. */
function vriden(ruta: Ruta, grader: number): Ruta {
  const vrid = (arm: Ruta['L']): Ruta['L'] => {
    const handled = new Vector3().fromArray(arm.w);
    const langs = handled.clone().sub(new Vector3().fromArray(arm.e)).normalize();
    const punkt = (p: number[]) => new Vector3().fromArray(p).sub(handled).applyAxisAngle(langs, (grader * Math.PI) / 180).add(handled).toArray();
    return { ...arm, p: arm.p.map(punkt) };
  };
  return { ...ruta, R: vrid(ruta.R), L: vrid(ruta.L) };
}

test('samma pose kommer tillbaka efter ett hopp i tiden', async () => {
  const poser = provposer();
  // En hand som vrids ett helt varv: spelas rutorna i ordning går det att vrida förbi ett halvt varv, men inte efter ett hopp.
  const { ruta, ...ovrigt } = poser[0]!;
  for (let grader = 0; grader < 360; grader += 20) poser.push({ ...ovrigt, namn: `vriden ${grader} grader`, ruta: vriden(ruta, grader) });
  const stall = (figur: Figure, n: number) => {
    const p = poser[n]!;
    figur.pose({ ...poseOfFrame(p.ruta, p.hoft), ...p.lage });
    figur.root.updateMatrixWorld(true);
    const alla: number[][] = [];
    figur.root.traverse((o: Object3D) => alla.push(o.matrixWorld.toArray()));
    return alla;
  };
  const figur = await loadFigure(forScen(provperson()), PERSON);
  const fram = poser.map((_, n) => stall(figur, n));
  assert.notDeepEqual(fram[0], fram[2]);
  for (const n of poser.keys()) {
    const hopp = (n * 11 + 5) % poser.length;
    assert.deepEqual(stall(figur, hopp), fram[hopp], poser[hopp]!.namn);
  }
});

test('ansiktet visar rutans former och inget från rutan före', async () => {
  const figur = await loadFigure(forScen(provdocka()));
  const hud = figur.root.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
  const stall = (a: Record<string, number>) => {
    figur.pose(poseOfFrame({ ...rutaUr('vila', 0), a }, [...PROVSPAR.vila.hoft]));
    return Object.fromEntries(Object.entries(hud.morphTargetDictionary!).map(([namn, i]) => [namn, hud.morphTargetInfluences![i]]));
  };
  const stilla = { jawOpen: 0, eyeBlinkLeft: 0, eyeBlinkRight: 0, mouthSmileLeft: 0, mouthSmileRight: 0 };
  assert.deepEqual(stall({ jawOpen: 0.5, eyeBlinkLeft: 2, finnsInte: 1 }), { ...stilla, jawOpen: 0.5, eyeBlinkLeft: 1 });
  assert.deepEqual(stall({ mouthSmileRight: 0.25 }), { ...stilla, mouthSmileRight: 0.25 });
});
