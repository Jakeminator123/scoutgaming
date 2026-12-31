import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fyrhorning, KortId, Punkt } from '@scout/innehall-bord/format';
import { kortHorn } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Spelkort } from '@scout/innehall-rorelser/format';
import { kortIRuta, kortsparUr } from '../kortspar.ts';

const HALV = MATT.kort.tjocklek / 2;
/** Kortet på sin plats, som ett spår har det: mitten, och en långsida som får peka åt endera hållet. */
function ligger(id: KortId, hall: 1 | -1 = 1): Spelkort {
  const { mitt, vridning } = kortplats(id);
  const v = (vridning * Math.PI) / 180;
  return { c: [mitt[0], HALV, mitt[2]], l: [hall * Math.sin(v), 0, hall * Math.cos(v)], n: [0, 1, 0] };
}
/** Ett kort som glider 1 cm per ruta mot bildens höger. */
const glider = (rutor: number): Spelkort[] => Array.from({ length: rutor }, (_, n) => ({ c: [n / 100, HALV, -1], l: [0, 0, -1], n: [0, 1, 0] }));
const mitten = (horn: Fyrhorning): number => horn.reduce((summa, [x]) => summa + x, 0) / 4;
function nara(fick: readonly Punkt[] | null, vantat: readonly Punkt[]): void {
  assert.ok(fick);
  for (const [i, p] of vantat.entries()) assert.ok(Math.hypot(...p.map((x, j) => x - fick[i]![j]!)) < 1e-9, `hörn ${i}: ${fick[i]} i stället för ${p}`);
}

test('hörnen står i kortHorn:s ordning på varje plats, åt vilket håll spårets långsida än pekar', () => {
  for (const id of ['P1H1C1', 'P4H1C2', 'P7H2C3', 'DC1'] as const) {
    for (const hall of [1, -1] as const) {
      const spar = kortsparUr([ligger(id, hall), ligger(id, hall)], [{ filmruta: 0, rorelseruta: 0 }, { filmruta: 1, rorelseruta: 1 }], { rutor: 2, bilderPerSekund: 30 });
      nara(kortIRuta(spar, 1, 1), kortHorn(kortplats(id)));
    }
  }
});

test('24 bilder i sekunden mot rörelsens 30: första och sista rutan är exakta, och det går rakt emellan', () => {
  // Två sekunder: filmens ruta 0 till 48 är rörelsens ruta 0 till 60.
  const spar = kortsparUr(glider(61), [{ filmruta: 0, rorelseruta: 0 }, { filmruta: 48, rorelseruta: 60 }], { rutor: 49, bilderPerSekund: 24 });
  assert.equal(spar.bilderPerSekund, 24);
  assert.equal(spar.drag.length, 1);
  assert.equal(spar.drag[0]!.rutor.length, 49);
  for (const [ruta, x] of [[0, 0], [1, 0.0125], [24, 0.3], [47, 0.5875], [48, 0.6]] as const) {
    assert.ok(Math.abs(mitten(kortIRuta(spar, 1, ruta)!) - x) < 1e-9, `ruta ${ruta}`);
  }
});

test('utanför klippet, stödpunkterna och rörelsen finns inget kort', () => {
  const spar = kortsparUr(glider(20), [{ filmruta: 3, rorelseruta: 10 }, { filmruta: 10, rorelseruta: 17 }], { rutor: 15, bilderPerSekund: 30 });
  assert.deepEqual(spar.drag[0]!.rutor.flatMap((horn, n) => (horn ? [n] : [])), [3, 4, 5, 6, 7, 8, 9, 10]);
  for (const ruta of [-1, 2, 11, 15, 0.5]) assert.equal(kortIRuta(spar, 1, ruta), null, `ruta ${ruta}`);
  assert.equal(kortIRuta(spar, 2, 5), null);
  // Rörelsen tar slut före filmen.
  const kortare = kortsparUr(glider(5), [{ filmruta: 0, rorelseruta: 0 }, { filmruta: 9, rorelseruta: 9 }], { rutor: 10, bilderPerSekund: 30 });
  assert.deepEqual([kortIRuta(kortare, 1, 4) !== null, kortIRuta(kortare, 1, 5)], [true, null]);
  assert.throws(() => kortsparUr(glider(5), [{ filmruta: 2, rorelseruta: 0 }, { filmruta: 2, rorelseruta: 4 }], { rutor: 5, bilderPerSekund: 30 }), /senare i filmen/);
});

test('nästa kort ur skon är ett eget kort, och de två blandas aldrig', () => {
  const [ett, tva] = [ligger('P4H1C1'), ligger('P1H1C1')];
  const spar = kortsparUr([null, ett, ett, null, ett, tva, tva], [{ filmruta: 0, rorelseruta: 0 }, { filmruta: 12, rorelseruta: 6 }], { rutor: 13, bilderPerSekund: 60 });
  assert.deepEqual(spar.drag.map(({ nr }) => nr), [1, 2]);
  const [forst, sedan] = [kortHorn(kortplats('P4H1C1')), kortHorn(kortplats('P1H1C1'))];
  for (let ruta = 0; ruta < 13; ruta++) {
    const [a, b] = [kortIRuta(spar, 1, ruta), kortIRuta(spar, 2, ruta)];
    assert.ok(!(a && b), `ruta ${ruta} har två kort`);
    if (a) nara(a, forst);
    if (b) nara(b, sedan);
  }
  // Kortet var borta i rörelsens ruta 3, och är sedan samma kort.
  assert.deepEqual([4, 6, 8].map((ruta) => kortIRuta(spar, 1, ruta) !== null), [true, false, true]);
  assert.ok(kortIRuta(spar, 2, 12));
});

test('kortet är stelt, i full storlek och aldrig under filten', () => {
  const lutar: Spelkort = { c: [0, 0.001, -1], l: [0, -0.6, -0.8], n: [0, 0.8, -0.6] };
  const spar = kortsparUr([lutar, lutar], [{ filmruta: 0, rorelseruta: 0 }, { filmruta: 2, rorelseruta: 1 }], { rutor: 3, bilderPerSekund: 30 });
  const horn = kortIRuta(spar, 1, 1)!;
  const sida = (i: number): number => Math.hypot(...horn[i]!.map((x, j) => x - horn[(i + 1) % 4]![j]!));
  for (const i of [0, 2]) assert.ok(Math.abs(sida(i) - MATT.kort.bredd) < 1e-9);
  for (const i of [1, 3]) assert.ok(Math.abs(sida(i) - MATT.kort.hojd) < 1e-9);
  assert.ok(Math.abs(Math.min(...horn.map(([, y]) => y))) < 1e-12);
});
