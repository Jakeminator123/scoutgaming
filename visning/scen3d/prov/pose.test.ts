// En färdig pose hela vägen: en ruta genom figurmodellen, avläsningen och scenens docka, som studion gör. Bara prov får läsa
// figurmodellen härifrån. Scenens egen kod når den aldrig, det fäller granser.json.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { avlasare, forScen, loadFigure, poseOfFrame, type Spar } from '@scout/innehall-rigg/figur';
import { provdocka, PROVSPAR, type Provhand, type SparId } from '@scout/prov-klick/provdocka';
import { Scene, Vector3 } from 'three';
import { laddaDocka } from '../docka.ts';

const LEDER = ['RightHand', 'LeftHand', 'RightForeArm', 'LeftForeArm'];

const arm = ({ axel, armbage, handled, punkter }: Provhand) => ({ s: [...axel], e: [...armbage], w: [...handled], p: punkter.map((p) => [...p]) });

function rutan(id: SparId, nr: number): Spar['frames'][number] {
  const { hoger, vanster, huvud, blick } = PROVSPAR[id].rutor[nr]!;
  return { R: arm(hoger), L: arm(vanster), h: [...huvud], g: [...blick], card: null };
}

test('händer och armbågar hamnar där figurmodellen ställde dem', async () => {
  const figur = await loadFigure(forScen(provdocka()));
  const las = avlasare(figur);
  const docka = await laddaDocka(new Scene(), URL.createObjectURL(new Blob([provdocka()])));
  const platser: number[][] = [];
  // Hopp mellan rörelserna, så att inget kan ligga kvar från rutan före.
  for (const [id, nr] of [['vila', 0], ['ge-kort', 15], ['lag-hand', 15], ['ge-kort', 24]] as const) {
    figur.pose(poseOfFrame(rutan(id, nr), [...PROVSPAR[id].hoft]));
    figur.root.updateMatrixWorld(true);
    docka.stall(las(null));
    for (const led of LEDER) {
      const vantat = figur.root.getObjectByName(led)!.getWorldPosition(new Vector3()).toArray();
      const fick = docka.punkt(led)!;
      const mm = Math.hypot(...fick.map((x, i) => x - vantat[i]!)) * 1000;
      assert.ok(mm < 0.1, `${id} ruta ${nr}: ${led} är ${mm.toFixed(2)} mm från figuren`);
      platser.push([...fick]);
    }
  }
  assert.ok(Math.hypot(...platser[1]!.map((x, i) => x - platser[5]![i]!)) > 0.1, 'vänster hand rörde sig inte, så provet visar inget');
});
