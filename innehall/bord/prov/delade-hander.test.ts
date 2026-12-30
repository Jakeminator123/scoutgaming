import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MINSTA_SKALA, avstand, paFilten, sokDeladeHander, type Handrad } from '../delade-hander.ts';
import type { Bordsmatt, Plats, Punkt } from '../format.ts';
import { hinder, kortHorn, overlappar } from '../geometri.ts';
import { MATT } from '../matt.ts';
import { radkort, type Rad } from '../platser.ts';

/** Ett litet bord med rak kant i z = 0 och ringar på rad. Skon och det andra som står i vägen ligger långt bort. */
function bord(radie: number, ringar: readonly Punkt[]): Bordsmatt {
  const bort = (p: Punkt): Punkt => [p[0] + 50, 0, p[2]];
  const [a, b, c] = MATT.slask.fot;
  const { fot } = MATT.sko;
  return {
    ...MATT,
    filt: { ...MATT.filt, mitt: [0, 0, 0], radie, bakkant: 0 },
    ringar: { friRadie: 0.039, mitt: ringar },
    sko: { ...MATT.sko, fot: { motDealern: bort(fot.motDealern), motSpelarna: bort(fot.motSpelarna), bak: bort(fot.bak) } },
    glidplatta: { ...MATT.glidplatta, horn: MATT.glidplatta.horn.map(bort) as unknown as Bordsmatt['glidplatta']['horn'] },
    slask: { ...MATT.slask, fot: [bort(a), bort(b), bort(c)] },
    skarkort: { ...MATT.skarkort, mitt: bort(MATT.skarkort.mitt) },
  };
}
const rad = (x: number, z: number, antal = 7): Rad => ({
  vridning: 0, skala: 1, mitt: Array.from({ length: antal }, (_, i) => [x, z + i * 0.0125] as const),
});
const hand = (plats: Plats, nr: 1 | 2, x: number, z: number): Handrad => ({ plats, hand: nr, rad: rad(x, z) });
const former = (r: Rad, antal = 11) => Array.from({ length: antal }, (_, i) => kortHorn(radkort(r, i + 1)));

/** Prövar svaret mot bordet, utan att lita på sökningen. */
function godkand(m: Bordsmatt, fasta: readonly Handrad[], dealern: Rad, svar: readonly Handrad[]) {
  const alla = [...fasta, ...svar].map((h) => former(h.rad));
  alla.push(former(dealern, dealern.mitt.length));
  for (const [i, a] of alla.entries()) {
    for (const kort of a) {
      assert.ok(paFilten(kort, m), `rad ${i} ligger utanför filten`);
      assert.ok(m.ringar.mitt.every((r) => avstand(r, kort) >= m.ringar.friRadie), `rad ${i} ligger på en ring`);
      assert.ok(!hinder(m).some((h) => overlappar(kort, h.horn)), `rad ${i} ligger på ett hinder`);
      for (const b of alla.slice(i + 1)) assert.ok(!b.some((annat) => overlappar(kort, annat)), `rad ${i} krockar`);
    }
  }
}

test('på ett tomt bord får båda händerna full storlek och ligger tätt intill ringen', () => {
  const m = bord(1, [[0, 0, 0.5]]);
  const fasta = [hand(1, 1, 0.5, 0.2), hand(1, 2, -0.5, 0.2)];
  const dealern = rad(0, 0.05, 2);
  const svar = sokDeladeHander(m, fasta, dealern);
  assert.deepEqual(svar.map((h) => [h.plats, h.hand, h.rad.skala]), [[1, 3, 1], [1, 4, 1]]);
  // Halva kortbredden och ringens fria radie är 70,5 mm. Nästa ruta i sökningen är 75 mm bort.
  for (const { rad: r } of svar) assert.ok(Math.abs(Math.hypot(r.mitt[0]![0], r.mitt[0]![1] - 0.5) - 0.075) < 1e-9);
  godkand(m, fasta, dealern, svar);
});

test('på ett trångt bord blir korten mindre, och varje hand stannar hos sin ring', () => {
  const ringar: Punkt[] = [[0.13, 0, 0.21], [-0.13, 0, 0.21]];
  const m = bord(0.36, ringar);
  const fasta = [hand(1, 1, 0.25, 0.06), hand(1, 2, 0.07, 0.05), hand(2, 1, -0.25, 0.06), hand(2, 2, -0.07, 0.05)];
  const dealern = rad(0, 0.046, 1);
  const svar = sokDeladeHander(m, fasta, dealern);
  assert.equal(svar.length, 4);
  const [skala] = svar.map((h) => h.rad.skala);
  assert.ok(skala! < 1 && skala! >= MINSTA_SKALA, `skalan blev ${skala}`);
  for (const { plats, rad: r } of svar) {
    assert.equal(r.skala, skala);
    for (const [x, z] of r.mitt) {
      const till = ringar.map((p) => Math.hypot(p[0] - x, p[2] - z));
      assert.equal(till.indexOf(Math.min(...till)) + 1, plats);
    }
  }
  godkand(m, fasta, dealern, svar);
});

test('ryms inget säger sökningen ifrån', () => {
  const m = bord(0.1, [[0, 0, 0.06]]);
  assert.throws(() => sokDeladeHander(m, [hand(1, 1, 0, 0.05)], rad(0, 0.05, 1)), /ryms inte/);
});

test('en plats utan första hand säger ifrån', () => {
  assert.throws(() => sokDeladeHander(bord(1, [[0, 0, 0.5]]), [], rad(0, 0.05, 1)), /Plats 1 saknar hand 1/);
});

test('avståndet till ett kort räknas från kanten, hörnet och undersidan', () => {
  const kort = kortHorn({ mitt: [0, 0, 0], vridning: 0, skala: 1 });
  assert.ok(Math.abs(avstand([0.0815, 0, 0], kort) - 0.05) < 1e-12);
  assert.ok(Math.abs(avstand([0.0315 + 0.03, 0, 0.044 + 0.04], kort) - 0.05) < 1e-12);
  assert.equal(avstand([0.01, 0, 0.01], kort), 0);
});
