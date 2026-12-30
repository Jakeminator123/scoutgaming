// Talen i matt.ts står en gång till här, för hand. Ett tal som ändras av misstag fäller provet, och en avsiktlig ändring
// görs på båda ställena tillsammans med en ny version.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Punkt } from '../format.ts';
import { MATT } from '../matt.ts';

const paFilten = (a: Punkt, b: Punkt) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const nara = (varde: number, facit: number, grans: number, vad: string) =>
  assert.ok(Math.abs(varde - facit) <= grans, `${vad}: ${varde} mot ${facit}`);

test('måtten har rätt version och form, och innehåller bara det som hör till bordet och kameran', () => {
  assert.equal(MATT.version, 'bord-1');
  assert.equal(MATT.form, 'halvcirkel');
  assert.deepEqual(Object.keys(MATT).toSorted(), [
    'filt', 'form', 'forsakring', 'glidplatta', 'golv', 'hylla', 'kamera', 'kort', 'marker', 'ringar', 'sarg',
    'skarkort', 'sko', 'slask', 'version',
  ]);
});

test('kamerans tal', () => {
  assert.deepEqual(MATT.kamera, {
    brannvidd: 1290.3, lutning: 18.13, roll: -0.16, hojd: 0.6175,
    mitt: { x: 863.5, y: 485.5 }, bild: { bredd: 1728, hojd: 972 },
  });
});

test('kortets, markerns, filtens, sargens, hyllans och golvets tal', () => {
  assert.deepEqual(MATT.kort, { bredd: 0.063, hojd: 0.088, tjocklek: 0.0003, horn: 0.0035 });
  assert.deepEqual(MATT.marker, { radie: 0.0195, hojd: 0.003145 });
  assert.deepEqual(MATT.filt, {
    mitt: [0.002, 0, -1.5531], radie: 0.7295, bakkant: -1.5375, framkant: -0.824, djup: 0.714, bredd: 1.459,
  });
  assert.deepEqual(MATT.sarg, { bredd: 0.065, over: 0.021, under: 0.015 });
  assert.deepEqual(MATT.hylla, { kant: -0.403, djup: 0.332 });
  assert.deepEqual(MATT.golv, { underFilten: 1.05, osakerhet: 0.1 });
});

test('skons och glidplattans tal', () => {
  assert.deepEqual(MATT.sko, {
    fot: { motDealern: [0.427, 0, -1.4842], motSpelarna: [0.4521, 0, -1.3844], bak: [0.7162, 0, -1.4577] },
    langd: 0.274, bredd: 0.103, hojdBak: 0.117, hojdFram: 0.061,
    framlutning: 56.6, mynningshojd: 0.003, baddlutning: 13.4, leklangd: 0.18,
    framsida: [[0.427, 0, -1.4842], [0.4521, 0, -1.3844], [0.4907, 0.0617, -1.3941], [0.4663, 0.0601, -1.4941]],
  });
  assert.deepEqual(MATT.glidplatta, {
    horn: [[0.3652, 0, -1.446], [0.4017, 0, -1.4618], [0.4311, 0, -1.3674], [0.3977, 0, -1.3589]],
    mitt: [0.3989, 0, -1.4085],
  });
});

test('slaskens och skärkortets tal', () => {
  assert.deepEqual(MATT.slask, {
    fot: [[-0.6481, 0, -1.4543], [-0.5725, 0, -1.458], [-0.5749, 0, -1.5506]],
    bredd: 0.076, djup: 0.093, hojd: 0.1575, vagg: 0.0015, korthog: 0.03,
  });
  assert.deepEqual(MATT.skarkort, { mitt: [-0.5737, 0, -1.4042], bredd: 0.0479, djup: 0.0863 });
});

test('insatsringarnas och försäkringens tal', () => {
  assert.deepEqual(MATT.ringar, {
    friRadie: 0.039,
    mitt: [
      [0.4991, 0, -1.1392], [0.3363, 0, -1.0013], [0.173, 0, -0.9295], [0.0004, 0, -0.9074],
      [-0.1711, 0, -0.9279], [-0.3347, 0, -0.9978], [-0.4967, 0, -1.1335],
    ],
  });
  assert.deepEqual(MATT.forsakring, {
    radie: 0.4,
    platser: [
      [0.3094, 0, -1.2972], [0.2093, 0, -1.211], [0.1078, 0, -1.1673], [0.001, 0, -1.1531],
      [-0.1047, 0, -1.1676], [-0.2054, 0, -1.2111], [-0.3041, 0, -1.2956],
    ],
  });
});

test('talen säger inte emot varandra', () => {
  const { filt, sko, slask } = MATT;
  nara(filt.bakkant + filt.djup, filt.framkant, 0.001, 'filtens djup');
  nara(filt.mitt[2] + filt.radie, filt.framkant, 0.001, 'filtens framkant');
  nara(2 * filt.radie, filt.bredd, 0.001, 'filtens bredd');
  nara(paFilten(sko.fot.motDealern, sko.fot.motSpelarna), sko.bredd, 0.001, 'skons bredd');
  nara(paFilten(sko.fot.motSpelarna, sko.fot.bak), sko.langd, 0.001, 'skons längd');
  nara((sko.framsida[2][1] + sko.framsida[3][1]) / 2, sko.hojdFram, 0.001, 'skons höjd fram');
  nara(paFilten(slask.fot[0], slask.fot[1]), slask.bredd, 0.001, 'slaskens bredd');
  nara(paFilten(slask.fot[1], slask.fot[2]), slask.djup, 0.001, 'slaskens djup');
});

test('varje plats lägger sin försäkring på linjen, rakt mellan filtens mitt och den egna ringen', () => {
  const { filt, ringar, forsakring } = MATT;
  assert.equal(ringar.mitt.length, 7);
  assert.equal(forsakring.platser.length, 7);
  for (const [i, plats] of forsakring.platser.entries()) {
    const ring = ringar.mitt[i]!;
    const langd = paFilten(ring, filt.mitt);
    nara(paFilten(plats, filt.mitt), forsakring.radie, 2e-4, `plats ${i + 1} på linjen`);
    nara(plats[0], filt.mitt[0] + ((ring[0] - filt.mitt[0]) / langd) * forsakring.radie, 2e-4, `plats ${i + 1} i sidled`);
    nara(plats[2], filt.mitt[2] + ((ring[2] - filt.mitt[2]) / langd) * forsakring.radie, 2e-4, `plats ${i + 1} i djupled`);
  }
});
