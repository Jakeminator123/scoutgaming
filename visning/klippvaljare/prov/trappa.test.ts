// Reservtrappans steg, och kortets bana när det kastas.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { KortId, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, skomynning } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { KAST_MS, kastbana, trappsteg } from '../trappa.ts';
import type { Klipprad, Valt } from '../valjare.ts';

const RAD: Klipprad = {
  handling: 'ge-kort', mal: {}, kravs: true, fran: { namn: 'A2.3', version: '1' }, till: { namn: 'A2.3', version: '1' }, rutor: 60,
  val: 'forval', hurOfta: null, slutord: null, stamning: null, styrs: false,
};
const valt = (klipp: Klipprad | null, variant = false): Valt<Klipprad> => ({ moment: [], klipp, variant });
const avstand = (a: Punkt, b: Punkt): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mitten = (horn: readonly Punkt[]): Punkt => [0, 1, 2].map((i) => horn.reduce((summa, punkt) => summa + punkt[i]! / 4, 0)) as unknown as Punkt;

test('trappan: klippet, varianten, kastet när det hinner fram, och annars direkt', () => {
  assert.equal(trappsteg(valt(RAD), 0), 'klipp');
  assert.equal(trappsteg(valt(RAD, true), 0), 'variant');
  assert.equal(trappsteg(valt(null), KAST_MS), 'kast');
  assert.equal(trappsteg(valt(null), KAST_MS - 1), 'direkt');
});

test('kastet börjar i skons mynning och slutar exakt på platsen, och kortet är stelt och över filten hela vägen', () => {
  const sko = skomynning(MATT);
  for (const id of ['P1H1C1', 'P7H2C5', 'P4H4C3', 'DC2'] satisfies KortId[]) {
    const plats = kortplats(id);
    assert.deepEqual(kastbana(id, 1), kortHorn(plats));
    const start = kastbana(id, 0);
    assert.ok(avstand(mitten(start), sko.mitt) < 1e-9, `${id} börjar inte i mynningen`);
    // Hela kortet ligger i framsidans plan.
    for (const horn of start) assert.ok(Math.abs(sko.ut.reduce((summa, x, i) => summa + x * (horn[i]! - sko.mitt[i]!), 0)) < 1e-9);
    let forra = start;
    for (let steg = 1; steg <= 100; steg++) {
      const nu = kastbana(id, steg / 100);
      const [a, b, c, d] = nu;
      const [bredd, hojd] = [avstand(a, b), avstand(b, c)];
      assert.ok(Math.abs(bredd / hojd - MATT.kort.bredd / MATT.kort.hojd) < 1e-9 && Math.abs(avstand(a, c) - Math.hypot(bredd, hojd)) < 1e-9 && Math.abs(avstand(a, d) - hojd) < 1e-9, `${id} är inte stelt vid ${steg}`);
      assert.ok(Math.min(...nu.map(([, y]) => y)) > -1e-9, `${id} går under filten vid ${steg}`);
      assert.ok(avstand(mitten(nu), mitten(forra)) < 0.05, `${id} hoppar vid ${steg}`);
      forra = nu;
    }
  }
});
