import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Kortlage, Punkt } from '../format.ts';
import {
  hinder, kameraram, kortHorn, mittlinje, overlappar, skomynning, slaskmitt, tillBild, tillFilt,
} from '../geometri.ts';
import { MATT } from '../matt.ts';

const nara = (varde: number, facit: number, grans: number, vad: string) =>
  assert.ok(Math.abs(varde - facit) <= grans, `${vad}: ${varde} mot ${facit}`);
const naraPunkt = (varde: Punkt, facit: Punkt, grans: number, vad: string) => {
  for (const i of [0, 1, 2] as const) nara(varde[i], facit[i], grans, `${vad}, ${'xyz'[i]}`);
};
const skalar = (a: Punkt, b: Punkt) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const kort = (x: number, z: number, vridning = 0, skala = 1): Kortlage => ({ mitt: [x, 0, z], vridning, skala });

test('kortets hörn står i ordning och följer vridning, skala och luft', () => {
  const rakt = kortHorn(kort(0.1, -1));
  const facit: Punkt[] = [[0.0685, 0, -0.956], [0.1315, 0, -0.956], [0.1315, 0, -1.044], [0.0685, 0, -1.044]];
  assert.equal(rakt.length, 4);
  for (const [i, p] of facit.entries()) naraPunkt(rakt[i]!, p, 1e-12, `hörn ${i + 1}`);

  // 90 grader: långsidan pekar mot bildens höger.
  naraPunkt(kortHorn(kort(0, 0, 90))[1]!, [0.044, 0, -0.0315], 1e-12, 'vridet kort');
  // 30 grader: långsidan går ut mot spelarna och åt höger, så att kortändans mitt hamnar där.
  const [a, b] = kortHorn(kort(0, 0, 30));
  naraPunkt([(a![0] + b![0]) / 2, 0, (a![2] + b![2]) / 2], [0.022, 0, 0.0381051], 1e-6, 'kortändan');

  naraPunkt(kortHorn(kort(0, 0, 0, 0.5))[1]!, [0.01575, 0, 0.022], 1e-12, 'halva storleken');
  naraPunkt(kortHorn(kort(0, 0, 0, 0.5), 0.003)[1]!, [0.01875, 0, 0.025], 1e-12, 'luften följer inte skalan');
  assert.equal(kortHorn({ mitt: [0, 0.02, 0], vridning: 20, skala: 1 })[2]![1], 0.02);
});

test('två kort överlappar när de ligger på varandra, men inte när de bara rör varandra', () => {
  const fyrkant = (x: number, z: number, sida = 1): Punkt[] => [[x, 0, z], [x + sida, 0, z], [x + sida, 0, z + sida], [x, 0, z + sida]];
  assert.equal(overlappar(fyrkant(0, 0), fyrkant(0.9, 0.9)), true);
  assert.equal(overlappar(fyrkant(0, 0), fyrkant(1, 0)), false);
  assert.equal(overlappar(fyrkant(0, 0, 4), fyrkant(1, 1)), true, 'den ena helt inuti den andra');
  // Hörnen har varandra i både x och z, men det vridna kortet går fri på snedden.
  const snett = kortHorn(kort(0, 0, 45));
  assert.equal(overlappar(snett, fyrkant(0.045, 0.045, 0.03)), false);
  assert.equal(overlappar(fyrkant(0.045, 0.045, 0.03), snett), false);
  assert.equal(overlappar(snett, fyrkant(0.03, 0.03, 0.03)), true);
});

test('hindren är skon, glidplattan, slasken och skärkortet, och de står där måtten säger', () => {
  const alla = hinder(MATT);
  assert.deepEqual(alla.map((h) => h.namn), ['skon', 'glidplattan', 'slasken', 'skärkortet']);
  const [sko, platta, slask, skarkort] = alla.map((h) => h.horn);
  naraPunkt(sko![3]!, [0.6911, 0, -1.5575], 1e-9, 'skons fjärde hörn');
  assert.deepEqual(platta, MATT.glidplatta.horn);
  naraPunkt(slask![3]!, [-0.6505, 0, -1.5469], 1e-9, 'slaskens fjärde hörn');
  naraPunkt(skarkort![0]!, [-0.59765, 0, -1.36105], 1e-9, 'skärkortets första hörn');
  for (const { namn, horn } of alla) {
    assert.equal(horn.length, 4, namn);
    const mitt = horn.reduce((m, p) => [m[0] + p[0] / 4, 0, m[2] + p[2] / 4] as Punkt, [0, 0, 0] as Punkt);
    assert.equal(overlappar(kortHorn({ mitt, vridning: 0, skala: 1 }), horn), true, `ett kort mitt på ${namn}`);
    assert.equal(overlappar(kortHorn(kort(0, -1.2)), horn), false, `ett kort mitt på bordet mot ${namn}`);
  }
});

test('nästa kort sitter i skons mynning och lutar som framsidan', () => {
  const { mitt, lang, kort: upp, ut } = skomynning(MATT);
  naraPunkt(mitt, [0.457746, 0.028747, -1.439414], 1e-6, 'kortets mitt');
  naraPunkt(lang, [-0.267437, 0, -0.963575], 1e-6, 'långsidan');
  naraPunkt(ut, [-0.804439, 0.550481, 0.223269], 1e-6, 'ut ur skon');
  for (const r of [lang, upp, ut]) nara(skalar(r, r), 1, 1e-12, 'längden');
  for (const [a, b] of [[lang, upp], [upp, ut], [ut, lang]] as const) nara(skalar(a, b), 0, 1e-12, 'rät vinkel');
  nara((Math.asin(upp[1]) * 180) / Math.PI, MATT.sko.framlutning, 1e-9, 'lutningen');
  // Nederkanten står på mynningens höjd, en millimeter innanför framsidan.
  nara(mitt[1] - (upp[1] * MATT.kort.bredd) / 2 + ut[1] * 0.001, MATT.sko.mynningshojd, 1e-12, 'nederkanten');
});

test('slaskens mitt ligger mitt i foten, och vridningen är dess egen', () => {
  const { mitt, vridning } = slaskmitt(MATT);
  naraPunkt(mitt, [-0.6115, 0, -1.50245], 1e-9, 'mitten');
  nara(vridning, 2.143289, 1e-6, 'vridningen');
});

test('ringarna speglar varandra över mittlinjen inom 3 mm', () => {
  const { genom, tvars } = mittlinje(MATT);
  naraPunkt(genom, [0.0008375, 0, -0.993], 1e-9, 'punkten på linjen');
  nara(Math.hypot(tvars[0], tvars[2]), 1, 1e-12, 'längden');
  assert.ok(tvars[0] > 0.999, 'riktningen går från plats 7 mot plats 1');
  const ringar = MATT.ringar.mitt;
  for (const [i, p] of ringar.entries()) {
    const fran = 2 * ((p[0] - genom[0]) * tvars[0] + (p[2] - genom[2]) * tvars[2]);
    const motsatt = ringar[6 - i]!;
    const fel = Math.hypot(p[0] - fran * tvars[0] - motsatt[0], p[2] - fran * tvars[2] - motsatt[2]);
    assert.ok(fel < 0.003, `ring ${i + 1} mot ring ${7 - i}: ${(fel * 1000).toFixed(1)} mm`);
  }
});

test('kameran står över filtens nollpunkt, tittar nedåt och har räta vinklar', () => {
  const { lage, fram, hoger, upp } = kameraram(MATT.kamera);
  assert.deepEqual(lage, [0, 0.6175, 0]);
  naraPunkt(fram, [0, -0.311174, -0.950353], 1e-6, 'framåt');
  assert.ok(hoger[0] > 0.999 && upp[1] > 0.9);
  for (const r of [fram, hoger, upp]) nara(skalar(r, r), 1, 1e-12, 'längden');
  for (const [a, b] of [[fram, hoger], [hoger, upp], [upp, fram]] as const) nara(skalar(a, b), 0, 1e-12, 'rät vinkel');
});

test('en punkt på bordet hamnar rätt i bilden, och kommer tillbaka till samma ställe', () => {
  const { kamera } = MATT;
  const facit: [Punkt, number, number][] = [
    [[0, 0, -1.5], 863.232532, 581.279776],
    [[0.32, 0.42, -1.68], 1113.252292, 225.437785],
    [[-0.44, 0.07, -1.05], 376.932088, 697.954009],
  ];
  for (const [p, x, y] of facit) {
    const bild = tillBild(p, kamera)!;
    nara(bild.x, x, 1e-5, 'x i bilden');
    nara(bild.y, y, 1e-5, 'y i bilden');
  }
  for (const x of [690, 864, 1040]) {
    const p = tillFilt({ x, y: 971 }, kamera)!;
    assert.equal(p[1], 0);
    assert.ok(Math.hypot(p[0] - MATT.filt.mitt[0], p[2] - MATT.filt.mitt[2]) < MATT.filt.radie + MATT.sarg.bredd, 'på bordet');
    const bild = tillBild(p, kamera)!;
    nara(bild.x, x, 1e-8, 'x tillbaka');
    nara(bild.y, 971, 1e-8, 'y tillbaka');
  }
  for (const ring of MATT.ringar.mitt) naraPunkt(tillFilt(tillBild(ring, kamera)!, kamera)!, ring, 1e-12, 'ringen');
});

test('det närmaste ser störst ut', () => {
  const bredd = (z: number) => tillBild([0.1, 0, z], MATT.kamera)!.x - tillBild([0, 0, z], MATT.kamera)!.x;
  assert.ok(bredd(-1) / bredd(-1.5) > 1.3);
});

test('det som kameran inte ser ger inget svar', () => {
  assert.equal(tillBild([0, 0, 1], MATT.kamera), null, 'bakom kameran');
  assert.equal(tillFilt({ x: 864, y: 0 }, MATT.kamera), null, 'ovanför horisonten');
  assert.notEqual(tillFilt({ x: 864, y: 100 }, MATT.kamera), null, 'strax under horisonten');
});
