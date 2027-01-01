// Kamerorna i rörelseprovet med påhittade leder: var de står, vad de ser på och att båda händerna ryms.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Punkt } from '@scout/innehall-bord/format';
import { DOCKDELAR, type Dockdel } from '@scout/innehall-dockor/format';
import type { Narbild } from '@scout/visning-scen3d';
import { narbilder, type Ruta } from '../narbilder.ts';

const RUTA: Ruta = { x: 10, y: 20, bredd: 400, hojd: 300 };
const HUVUD: Punkt = [0.02, 0.42, -1.7];
const OGON = { 'eye.L': [0.05, 0.5, -1.62], 'eye.R': [-0.01, 0.52, -1.62] } satisfies Record<string, Punkt>;
const HANDER = { RightHand: [-0.2, 0.05, -1.4], LeftHand: [0.2, 0.05, -1.4] } satisfies Record<string, Punkt>;

const bilden = (del: Dockdel, leder: Record<string, Punkt>, ruta = RUTA): Narbild | undefined => narbilder((led) => leder[led] ?? null, [{ del, ruta }])[0];
const nara = (fick: readonly number[], vantat: readonly number[]): void =>
  fick.forEach((tal, i) => assert.ok(Math.abs(tal - vantat[i]!) < 1e-9, `${fick.join(', ')} skulle vara ${vantat.join(', ')}`));

/** Var i rutan en punkt syns: -1 till 1 på bredden och på höjden. Kameran står alltid rätt upp och är vänd mot bordets bakkant. */
function iRutan({ ruta, fran, mot, synfalt }: Narbild, [x, y, z]: Punkt): [number, number] {
  const bort = Math.hypot(mot[1] - fran[1], mot[2] - fran[2]);
  const [ner, in_] = [(fran[1] - mot[1]) / bort, (fran[2] - mot[2]) / bort];
  const [dx, dy, dz] = [x - fran[0], y - fran[1], z - fran[2]];
  const halva = Math.tan((synfalt * Math.PI) / 360) * (-dy * ner - dz * in_);
  return [dx / (halva * (ruta.bredd / ruta.hojd)), (dy * in_ - dz * ner) / halva];
}

test('ansiktet följer huvudet och ögonen sina leder, och utan dem följer ögonen också huvudet', () => {
  const leder = { Head: HUVUD, ...OGON, ...HANDER };
  const ansikte = bilden('ansikte', leder)!;
  nara(ansikte.mot, [0.02, 0.48, -1.7]);
  nara(ansikte.fran, [0.02, 0.48 + 0.06 * 0.75, -0.95]);
  assert.deepEqual([ansikte.synfalt, ansikte.ruta], [36, RUTA]);
  nara(bilden('ogon', leder)!.mot, [0.02, 0.51, -1.62]);

  const utan = bilden('ogon', { Head: HUVUD, 'eye.L': OGON['eye.L'] })!;
  nara(utan.mot, ansikte.mot);
  assert.ok(utan.fran[2] < ansikte.fran[2], 'ögonen syns inte närmare än ansiktet');

  // En smal ruta visar lika mycket på bredden, så kameran backar.
  nara([bilden('ansikte', leder, { ...RUTA, bredd: 150 })!.fran[2]], [-1.7 + 1.5]);
  // Kameran följer leden när hon rör sig, och en led som saknas ger ingen bild i stället för ett fel.
  nara(bilden('ansikte', { Head: [0.12, 0.42, -1.7] })!.mot, [0.12, 0.48, -1.7]);
  assert.deepEqual(narbilder((led) => (led === 'Head' ? HUVUD : null), DOCKDELAR.map((del) => ({ del, ruta: RUTA }))).length, 2);
});

test('båda händerna ryms med luft i rutan, var de än är och vilken form rutan än har', () => {
  const lagen: readonly [Punkt, Punkt][] = [
    [HANDER.RightHand, HANDER.LeftHand],
    [[-0.05, 0.02, -1.3], [0.05, 0.02, -1.3]],
    // Den ena vid skon, den andra långt fram över bordet.
    [[0, 0.1, -0.95], [0.5, 0.1, -1.45]],
    [[-0.5, 0.3, -1], [0.45, 0, -1.5]],
  ];
  for (const [RightHand, LeftHand] of lagen) {
    for (const bredd of [150, 400, 900]) {
      const bild = bilden('hander', { RightHand, LeftHand }, { ...RUTA, bredd })!;
      assert.ok(bild.fran[1] > bild.mot[1] + 0.3, 'kameran ser inte ner på händerna');
      const kanter = [RightHand, LeftHand].flatMap(([x, y, z]) => [-0.1, 0.1].flatMap((ut) => [iRutan(bild, [x + ut, y, z]), iRutan(bild, [x, y, z + ut])]));
      const ytterst = Math.max(...kanter.flat().map(Math.abs));
      assert.ok(ytterst < 1, `en hand är utanför rutan: ${ytterst}`);
      assert.ok(ytterst > 0.3, `händerna syns för smått: ${ytterst}`);
    }
  }
  // Handens mitt är nästan vid knogarna, när dockan har dem.
  const knogar = bilden('hander', { ...HANDER, RightHandMiddle1: [-0.2, 0.05, -1.3], LeftHandMiddle1: [0.2, 0.05, -1.3] })!;
  nara(knogar.mot, [0, 0.05, -1.31]);
  assert.equal(bilden('hander', { RightHand: HANDER.RightHand }), undefined);
});
