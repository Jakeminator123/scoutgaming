// Scenens kamera och räkningen av platserna ska vara samma sak, annars ligger knapparna bredvid ringarna.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Punkt } from '@scout/innehall-bord/format';
import { kameraram, kortHorn } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { HANDER, radkort } from '@scout/innehall-bord/platser';
import { PerspectiveCamera, Vector3 } from 'three';
import { skarmpunkt, tillSkarm, utsnitt } from '../platser.ts';
import { stallKamera } from '../scen.ts';

const { kamera: KAMERA, ringar } = MATT;
const TELEFON = { bredd: 390, hojd: 844 };
const HALV_TELEFON = { bredd: 390, hojd: 430 };
// Provsidans yta på två små telefoner, när webbläsarens egna rader syns. Den är bredare än hög.
const LAG_TELEFON = { bredd: 341, hojd: 308 };
const LITEN_TELEFON = { bredd: 326, hojd: 312 };
const SURFPLATTA = { bredd: 768, hojd: 573 };
const DATOR = { bredd: 1280, hojd: 800 };

/** Hörnen på alla kort som kan ligga hos spelarna: elva kort i var och en av de 28 händerna. */
const KORTHORN = Object.entries(HANDER).flatMap(([hand, rad]) =>
  Array.from({ length: 11 }, (_, i) => ({ id: `${hand}C${i + 1}`, horn: kortHorn(radkort(rad, i + 1)) })),
);

for (const yta of [TELEFON, HALV_TELEFON, LAG_TELEFON, LITEN_TELEFON, SURFPLATTA, DATOR]) {
  const namn = `${yta.bredd} x ${yta.hojd}`;

  test(`${namn}: three-kameran ser varje ring där tillSkarm säger`, () => {
    const kamera = new PerspectiveCamera();
    stallKamera(kamera, yta, KAMERA);
    assert.equal(ringar.mitt.length, 7);
    // En punkt högt över filten är med, så att ett fel i höjdled inte göms av att ringarna ligger i samma plan.
    for (const punkt of [...ringar.mitt, [0.2, 0.4, -1.7] as Punkt]) {
      const sedd = new Vector3(...punkt).project(kamera);
      const raknad = tillSkarm(punkt, yta, KAMERA);
      assert.ok(raknad);
      const dx = ((sedd.x + 1) / 2) * yta.bredd - raknad.x;
      const dy = ((1 - sedd.y) / 2) * yta.hojd - raknad.y;
      assert.ok(Math.hypot(dx, dy) < 0.01, `${punkt.join(', ')} ligger ${dx} och ${dy} punkter fel`);
    }
  });

  test(`${namn}: alla sju ringar syns hela`, () => {
    const r = ringar.friRadie;
    for (const [i, [x, y, z]] of ringar.mitt.entries()) {
      for (const [dx, dz] of [[-r, 0], [r, 0], [0, -r], [0, r]] as const) {
        const punkt = tillSkarm([x + dx, y, z + dz], yta, KAMERA);
        assert.ok(punkt && punkt.x >= 0 && punkt.x <= yta.bredd && punkt.y >= 0 && punkt.y <= yta.hojd, `plats ${i + 1} är beskuren`);
      }
    }
  });

  test(`${namn}: varje kort i alla 28 händer syns helt`, () => {
    assert.equal(KORTHORN.length, 28 * 11);
    for (const { id, horn } of KORTHORN) {
      for (const hornet of horn) {
        const punkt = tillSkarm(hornet, yta, KAMERA);
        assert.ok(punkt && punkt.x >= 0 && punkt.x <= yta.bredd && punkt.y >= 0 && punkt.y <= yta.hojd, `${id} är beskuret`);
      }
    }
  });
}

test('en bred yta visar hela kamerabilden så stor som den ryms', () => {
  const { bredd, hojd } = KAMERA.bild;
  for (const yta of [DATOR, { bredd: 948, hojd: 835 }, { bredd: 1920, hojd: 1080 }, { bredd: 844, hojd: 390 }]) {
    const { skala } = utsnitt(yta, KAMERA);
    const fyllnad = Math.max((bredd * skala) / yta.bredd, (hojd * skala) / yta.hojd);
    assert.ok(Math.abs(fyllnad - 1) < 1e-9, `${yta.bredd} x ${yta.hojd}: bilden fyller ${fyllnad}`);
  }
});

test('på en telefon fyller platserna med sina kort bredden, också när ytan är lägre än bred', () => {
  for (const yta of [TELEFON, HALV_TELEFON, LAG_TELEFON, LITEN_TELEFON]) {
    const x = KORTHORN.flatMap(({ horn }) => horn.map((hornet) => tillSkarm(hornet, yta, KAMERA)!.x));
    const tar = Math.max(...x) - Math.min(...x);
    assert.ok(tar > yta.bredd * 0.95, `${yta.bredd} x ${yta.hojd}: platserna tar bara ${tar} punkter`);
  }
});

test('en punkt större yta gör aldrig bordet mindre, och ändrar det högst en halv procent', () => {
  for (let bredd = 280; bredd <= 1400; bredd += 5) {
    for (let hojd = 260; hojd <= 1100; hojd += 5) {
      const { skala } = utsnitt({ bredd, hojd }, KAMERA);
      for (const storre of [{ bredd, hojd: hojd + 1 }, { bredd: bredd + 1, hojd }]) {
        const vaxer = utsnitt(storre, KAMERA).skala / skala - 1;
        assert.ok(vaxer > -1e-9 && vaxer < 0.005, `${bredd} x ${hojd} till ${storre.bredd} x ${storre.hojd}: ${vaxer * 100} procent`);
      }
    }
  }
});

test('en punkt bakom kameran har ingen plats på skärmen', () => {
  assert.equal(tillSkarm([0, 0, 2], DATOR, KAMERA), null);
});

test('en flytt på meter längs bilden flyttar punkten en CSS-punkt, nära och långt bort', () => {
  const { hoger, upp } = kameraram(KAMERA);
  for (const yta of [TELEFON, LAG_TELEFON, DATOR]) {
    const langder = ([[0.14, 0.06, -1.4], [-0.3, 0.25, -1.7], [0.1, 0, -0.8]] as const).map((p) => {
      const { x, y, meter } = skarmpunkt(p, yta, KAMERA)!;
      assert.deepEqual({ x, y }, tillSkarm(p, yta, KAMERA));
      for (const [vag, dx, dy] of [[hoger, 1, 0], [upp, 0, -1]] as const) {
        const ny = tillSkarm([p[0] + vag[0] * meter, p[1] + vag[1] * meter, p[2] + vag[2] * meter], yta, KAMERA)!;
        assert.ok(Math.hypot(ny.x - x - dx, ny.y - y - dy) < 1e-6, `${p}: flytten blev ${ny.x - x}, ${ny.y - y}`);
      }
      return meter;
    });
    assert.ok(langder[1]! > langder[0]! && langder[0]! > langder[2]!, 'en CSS-punkt ska vara längre längre bort');
  }
  assert.equal(skarmpunkt([0, 0, 2], DATOR, KAMERA), null);
});
