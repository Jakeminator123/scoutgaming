import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kameraram } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import type { Givruta, Givsida } from '../kontrakt.ts';
import type { Punkt } from '../provdocka/typer.ts';
import { helaBordet, iBilden, kortetsHorn, mat, narmast, samkor, skiljer, utsnitt } from './avstand.ts';

const BORTA: Punkt = [9, 9, 9];
/** En hand där bara en fingertopp är i närheten. */
const hand = (topp: Punkt, nr = 8): Punkt[] => Array.from({ length: 21 }, (_, i) => (i === nr ? topp : BORTA));
/** Kortet ligger på filten med långsidan mot spelarna. */
const LIGGER = { mitt: [0, 0, -1], lang: [0, 0, 1], fram: [0, 1, 0] } as const satisfies Givruta['kort'];
const rutan = (hoger: Punkt, vanster: Punkt = BORTA, kort: Givruta['kort'] = LIGGER): Givruta => ({ hoger: hand(hoger), vanster: hand(vanster), kort });
const sidan = (rutor: readonly Givruta[], led = [rutor.length], bilderPerSekund = 30, landning = rutor.length - 1): Givsida => ({
  bilderPerSekund,
  kamera: { ...MATT.kamera, bakat: 0 },
  led: led.map((antal, nr) => ({ avtryck: `led-${nr}`, rutor: antal })),
  rutor,
  landning,
});
const tomma = (led: number[], takt = 30): Givsida => sidan(Array(led.reduce((a, b) => a + b - 1, 1)).fill(rutan([0, 0, -1])), led, takt);
const nara = (sant: number, vantat: number, mest = 1e-6): void => assert.ok(Math.abs(sant - vantat) <= mest, `${sant} i stället för ${vantat}`);

test('avståndet går till kortets yta, kant och hörn, också när kortet lutar', () => {
  const { bredd, hojd } = MATT.kort;
  const matt = (punkt: Punkt, kort: Givruta['kort'] = LIGGER): number => mat(sidan([rutan(punkt, BORTA, kort)]), 0).mm;
  nara(matt([0.01, 0.007, -1.02]), 7);
  nara(matt([bredd / 2 + 0.003, 0.004, -1]), 5);
  nara(matt([bredd / 2 + 0.002, 0.006, -1 + hojd / 2 + 0.003]), 7);
  // Kortet står på högkant med framsidan mot x: långsidan går uppåt.
  nara(matt([0.005, hojd / 2 + 0.012, -1], { mitt: [0, 0, -1], lang: [0, 1, 0], fram: [1, 0, 0] }), 13);
});

test('den närmaste fingertoppen på någon av händerna räknas, aldrig en knoge', () => {
  const givet = sidan([rutan([0, 0.02, -1], [0, 0.005, -1])]);
  assert.deepEqual(mat(givet, 0), { mm: 5, hand: 'vänster' });
  assert.deepEqual(narmast(givet, 0).kort, [0, 0, -1]);
  const knoge = { ...rutan([0, 0.02, -1]), vanster: hand([0, 0.001, -1], 7) };
  assert.equal(mat(sidan([knoge]), 0).hand, 'höger');
  nara(skiljer(rutan([0, 0, -1]), rutan([0.03, 0, -1.04])), 50);
});

test('efter landningen mäts det mot kortet där det ligger, fast spåret har bytt till nästa', () => {
  const nasta = { ...LIGGER, mitt: [0.4, 0, -1.4] as const };
  const topp: Punkt = [0, 0.1, -1];
  const givet = sidan([rutan([0, 0.006, -1]), rutan(topp, BORTA, nasta), rutan(topp, BORTA, null)], [3], 30, 0);
  nara(mat(givet, 1).mm, 100);
  nara(mat(givet, 2).mm, 100);
  const { bredd, hojd } = MATT.kort;
  const horn = kortetsHorn(givet, 2);
  assert.deepEqual([Math.max(...horn.map(([x]) => x)), Math.max(...horn.map(([, , z]) => z))], [bredd / 2, -1 + hojd / 2]);
  assert.throws(() => mat(sidan([rutan(topp, BORTA, null)]), 0), /inget kort/);
});

test('leden börjar samtidigt, och det kortare väntar i sin sista ruta', () => {
  const { rutor, takt, plats } = samkor({ gammal: tomma([3, 4]), ny: tomma([5, 2]) });
  assert.deepEqual([rutor, takt], [8, 30]);
  const alla = Array.from({ length: rutor }, (_, ruta) => plats(ruta));
  assert.deepEqual(alla.map(({ gammal }) => gammal.iGiven), [0, 1, 2, 2, 2, 3, 4, 5]);
  assert.deepEqual(alla.map(({ ny }) => ny.iGiven), [0, 1, 2, 3, 4, 5, 5, 5]);
  assert.deepEqual(alla.map(({ gammal, ny }) => [gammal.led, ny.led]), [0, 0, 0, 0, 1, 1, 1, 1].map((led) => [led, led]));
  assert.deepEqual(plats(4), { gammal: { led: 1, iFilmen: 0, iGiven: 2 }, ny: { led: 1, iFilmen: 0, iGiven: 4 } });
  assert.throws(() => plats(rutor), RangeError);
  assert.throws(() => samkor({ gammal: tomma([3]), ny: tomma([3, 4]) }), /olika många filmer/);
});

test('olika takt räknas om i tid, efter den högre', () => {
  const { rutor, takt, plats } = samkor({ gammal: tomma([4], 25), ny: tomma([7], 50) });
  assert.deepEqual([rutor, takt], [7, 50]);
  const alla = Array.from({ length: rutor }, (_, ruta) => plats(ruta));
  assert.deepEqual(alla.map(({ gammal }) => gammal.iFilmen), [0, 0, 1, 1, 2, 2, 3]);
  assert.deepEqual(alla.map(({ ny }) => ny.iFilmen), [0, 1, 2, 3, 4, 5, 6]);
});

test('en kamera längre bak visar lika många meter av bordet, runt samma punkt', () => {
  const mitt: Punkt = [0.05, 0, -1.2];
  const { hoger } = kameraram(MATT.kamera);
  const kant: Punkt = [mitt[0] + hoger[0] * 0.2, mitt[1] + hoger[1] * 0.2, mitt[2] + hoger[2] * 0.2];
  const bredder = [0, 0.4].map((bakat) => {
    const kamera = { ...MATT.kamera, bakat };
    const { x, y, bredd, hojd } = utsnitt(kamera, mitt, 0.4, 0.5);
    nara((iBilden(kamera, mitt).x - x) / bredd, 0.5);
    nara((iBilden(kamera, mitt).y - y) / hojd, 0.5);
    nara((iBilden(kamera, kant).x - x) / bredd, 1);
    nara(hojd, bredd / 2);
    return bredd;
  });
  assert.ok(bredder[1]! < bredder[0]! * 0.9, 'den bakre kameran behöver en mindre del av sin bild');
  const helt = utsnitt({ ...MATT.kamera, bakat: 0 }, [0.9, 0, -1.2], 0.4);
  nara(helt.x + helt.bredd, MATT.kamera.bild.bredd);
});

test('hela bordet: korten är lika stora i en kamera som står längre bak', () => {
  const ny = { ...MATT.kamera, bakat: 0 };
  const gammal = { ...MATT.kamera, brannvidd: MATT.kamera.brannvidd * 2.5, bakat: 3 };
  const { mitt, meter } = helaBordet(ny);
  nara(utsnitt(ny, mitt, meter).bredd, ny.bild.bredd);
  /** Hur stor del av den visade bredden som tio centimeter på filten tar. */
  const del = (kamera: Givsida['kamera'], z: number): number =>
    (iBilden(kamera, [0.05, 0, z]).x - iBilden(kamera, [-0.05, 0, z]).x) / utsnitt(kamera, mitt, meter).bredd;
  const { bakkant, framkant } = MATT.filt;
  nara(del(gammal, (bakkant + framkant) / 2) / del(ny, (bakkant + framkant) / 2), 1, 0.001);
  // Närmare och längre bort skiljer det lite, eftersom kamerorna står olika långt bort.
  for (const plats of MATT.ringar.mitt) nara(del(gammal, plats[2]) / del(ny, plats[2]), 1, 0.2);
});
