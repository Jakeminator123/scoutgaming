// Dukens fält: markernas plats och träffen under pekaren ska säga samma sak för varje satsning.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ray, Vector3 } from 'three';
import { DUKEN, FALTEN, faltnummer, faltVid, HJULMITT, markplats, tacker, traffaDuken, traffarSkalen } from '../hjul/falt.ts';
import { SMALA, VYER } from '../kamera/vyer.ts';
import type { Punkt, Satsning } from '../typer.ts';

const namn = (satsning: Satsning): string => `${satsning.slag} ${'tal' in satsning ? satsning.tal : ''}`;
const stralen = (fran: Punkt, till: Punkt): Ray => new Ray(new Vector3(...fran), new Vector3(...till).sub(new Vector3(...fran)).normalize());

test('duken har alla satsningar en gång', () => {
  assert.equal(FALTEN.length, 49);
  assert.equal(new Set(FALTEN.map(({ satsning }) => namn(satsning))).size, 49);
  for (const [nr, { satsning }] of FALTEN.entries()) assert.equal(faltnummer({ ...satsning }), nr);
  assert.throws(() => faltnummer({ slag: 'nummer', tal: 37 }), RangeError);
  assert.throws(() => faltnummer({ slag: 'dussin', tal: 0 }), RangeError);
});

test('markernas plats och träffen säger samma sak för varje satsning, från kameran vid duken', () => {
  for (const { satsning, x0, x1, z0, z1 } of FALTEN) {
    const mitt = markplats(satsning);
    assert.deepEqual(traffaDuken(stralen(VYER.roulette.fran, mitt)), satsning);
    // Hela rutan går att träffa, nästan ända ut i hörnen.
    for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) {
      const nara: Punkt = [mitt[0] + (x - mitt[0]) * 0.98, 0, mitt[2] + (z - mitt[2]) * 0.98];
      assert.deepEqual(traffaDuken(stralen(VYER.roulette.fran, nara)), satsning, `${namn(satsning)} vid ${nara}`);
    }
  }
});

test('rutorna ligger kant i kant utan att gå in över varandra', () => {
  for (let x = DUKEN.x0 - 0.02; x < DUKEN.x1 + 0.02; x += 0.0037) {
    for (let z = DUKEN.z0 - 0.02; z < DUKEN.z1 + 0.02; z += 0.0037) {
      const under = FALTEN.filter((falt) => x >= falt.x0 && x < falt.x1 && z >= falt.z0 && z < falt.z1);
      assert.ok(under.length <= 1);
      assert.deepEqual(faltVid(x, z), under[0]?.satsning ?? null);
    }
  }
  const yta = FALTEN.reduce((summa, { x0, x1, z0, z1 }) => summa + (x1 - x0) * (z1 - z0), 0);
  // Fälten fyller hela duken utom hörnen under nollan och under kolumnerna.
  const nummer = FALTEN[1]!;
  const dussin = FALTEN[40]!;
  const hornen = (nummer.x0 - DUKEN.x0 + DUKEN.x1 - FALTEN[37]!.x0) * (DUKEN.z1 - dussin.z0);
  assert.ok(Math.abs(yta - ((DUKEN.x1 - DUKEN.x0) * (DUKEN.z1 - DUKEN.z0) - hornen)) < 1e-9);
});

test('hjulet skymmer duken, och bredvid duken finns ingen satsning', () => {
  const { fran } = VYER.hjul;
  for (const mal of [HJULMITT, [2.75, 0.1, -0.7], [2.4, 0.05, -1.1]] as const) {
    assert.ok(traffarSkalen(stralen(fran, mal)));
    assert.equal(traffaDuken(stralen(fran, mal)), null);
  }
  assert.ok(traffarSkalen(stralen(SMALA.hjul!.fran, HJULMITT)));
  assert.ok(!traffarSkalen(stralen(fran, [2.75, 0, -0.55])), 'filten framför hjulet');
  assert.equal(traffaDuken(stralen(VYER.roulette.fran, [3.8, 0, -0.7])), null, 'filten nedanför duken');
  assert.equal(traffaDuken(new Ray(new Vector3(3.8, 1, -1.1), new Vector3(0, 1, 0))), null, 'rakt upp');
  assert.equal(traffaDuken(new Ray(new Vector3(3.8, 1, -1.1), new Vector3(1, 0, 0))), null, 'längs med bordet');
});

test('en satsning täcker rätt nummer', () => {
  const antal = (satsning: Satsning): number => Array.from({ length: 37 }, (_, nummer) => tacker(satsning, nummer)).filter(Boolean).length;
  for (const { satsning } of FALTEN) {
    const tolv = satsning.slag === 'dussin' || satsning.slag === 'kolumn';
    assert.equal(antal(satsning), satsning.slag === 'nummer' ? 1 : tolv ? 12 : 18, namn(satsning));
    assert.equal(tacker(satsning, 0), satsning.slag === 'nummer' && satsning.tal === 0);
  }
  assert.ok(tacker({ slag: 'rod' }, 1) && tacker({ slag: 'svart' }, 2) && tacker({ slag: 'hog' }, 19) && tacker({ slag: 'udda' }, 35));
  assert.ok(tacker({ slag: 'kolumn', tal: 3 }, 36) && tacker({ slag: 'dussin', tal: 2 }, 13));
});
