import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Punkt } from '@scout/innehall-bord/format';
import { kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import type { Spar, Spelkort } from '@scout/innehall-rorelser/format';
import { helGiv, kallkort, overlapp } from '@scout/innehall-rorelser/prov/provspar';
import { kortIRuta, kortsparUr, kortsparUrKnutar, type Knutled } from '../kortspar.ts';

const KALLKORT = kallkort('P4H1C1');
const GIV = helGiv(KALLKORT);
const LANDAR = GIV.landning!;
const SISTA = GIV.spar.frames.length - 1;
const lagen = (fram: readonly (readonly [number, number])[]): Knutled => ({
  forsta: fram[0]![0],
  sista: fram.at(-1)![0],
  knutar: fram.map(([filmruta, rorelseruta]) => ({ filmruta, rorelseruta })),
});

/** Kortets hörn, räknade på nytt här: nära till vänster, nära till höger, borta till höger, borta till vänster, på undersidan. */
function facit(spar: Spar, tid: number): readonly Punkt[] {
  const [a, b] = [spar.frames[Math.floor(tid)]!.card!, spar.frames[Math.ceil(tid)]!.card!];
  const lerp = (falt: 'c' | 'l' | 'n'): number[] => a[falt].map((x, i) => x * (1 - (tid % 1)) + b[falt][i]! * (tid % 1));
  const [c, l, n] = [lerp('c'), lerp('l'), lerp('n')];
  // Kortet ligger rättvänt på bordet, så långsidan som där pekar bort från spelarna (mindre z) är överkanten.
  const bort = spar.frames[LANDAR]!.card!.l[2]! < 0 ? 1 : -1;
  const upp = l.map((x) => (bort * x) / Math.hypot(...l));
  const hoger = [upp[1]! * n[2]! - upp[2]! * n[1]!, upp[2]! * n[0]! - upp[0]! * n[2]!, upp[0]! * n[1]! - upp[1]! * n[0]!];
  const langd = Math.hypot(...hoger);
  const horn = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([h, u]) =>
    c.map((x, i) => x + (h! * 0.0315 * hoger[i]!) / langd + u! * 0.044 * upp[i]! - (i === 1 ? 0.00015 : 0)),
  );
  const under = Math.min(0, ...horn.map((p) => p[1]!));
  return horn.map(([x, y, z]) => [x!, y! - under, z!]);
}

test('genom kameran ligger varje hörn där rörelsen har kortet, med tre knutar och i två takter', () => {
  // Tre knutar som inte ligger på en rak linje: filmen är långsammare än rörelsen före landningen och fortare efter.
  for (const [takt, led] of [[24, lagen([[100, 0], [140, LANDAR], [157, SISTA]])], [60, lagen([[31, 0], [125, LANDAR], [170, SISTA]])]] as const) {
    const spar = kortsparUrKnutar(GIV.spar, led, takt);
    assert.equal(spar.bilderPerSekund, takt);
    assert.equal(spar.drag.length, 1);
    assert.equal(spar.drag[0]!.rutor.length, led.sista - led.forsta + 1);
    const slapp = led.knutar[1]!.filmruta;
    for (let filmruta = led.forsta; filmruta <= led.sista; filmruta++) {
      const tid =
        filmruta <= slapp
          ? (LANDAR * (filmruta - led.forsta)) / (slapp - led.forsta)
          : LANDAR + ((SISTA - LANDAR) * (filmruta - slapp)) / (led.sista - slapp);
      const horn = kortIRuta(spar, 1, filmruta - led.forsta)!;
      for (const [i, vantat] of facit(GIV.spar, tid).entries()) {
        const [fick, ska] = [tillBild(horn[i]!, MATT.kamera)!, tillBild(vantat, MATT.kamera)!];
        assert.ok(Math.hypot(fick.x - ska.x, fick.y - ska.y) < 1e-6, `${takt} bilder i sekunden, ruta ${filmruta}, hörn ${i}`);
      }
    }
    // I knuten ligger kortet på sin plats på bordet.
    for (const [i, p] of kortHorn(KALLKORT.lage).entries()) {
      assert.ok(Math.hypot(...p.map((x, j) => x - kortIRuta(spar, 1, slapp - led.forsta)![i]![j]!)) < 1e-5, `hörn ${i} i landningen`);
    }
  }
});

test('två knutar ger exakt samma spår som kortsparUr', () => {
  for (const { spar } of [GIV, overlapp(KALLKORT)]) {
    const sista = spar.frames.length - 1;
    const slut = Math.round(sista * 0.8);
    const gammalt = kortsparUr(
      spar.frames.map(({ card }) => card ?? null),
      [{ filmruta: 0, rorelseruta: 0 }, { filmruta: slut, rorelseruta: sista }],
      { rutor: slut + 1, bilderPerSekund: 24 },
    );
    assert.deepEqual(kortsparUrKnutar(spar, lagen([[0, 0], [slut, sista]]), 24), gammalt);
  }
});

test('klippets ruta 0 är ledets första ruta, också mitt i en tagning och mitt i en rörelse', () => {
  const forst = kortsparUrKnutar(GIV.spar, lagen([[0, 10], [40, LANDAR], [50, 60]]), 30);
  assert.deepEqual(kortsparUrKnutar(GIV.spar, lagen([[900, 10], [940, LANDAR], [950, 60]]), 30), forst);
  assert.equal(forst.drag[0]!.rutor.length, 51);
  for (const [ruta, tid] of [[0, 10], [50, 60]] as const) {
    for (const [i, p] of facit(GIV.spar, tid).entries()) assert.ok(Math.hypot(...p.map((x, j) => x - kortIRuta(forst, 1, ruta)![i]![j]!)) < 1e-9);
  }
});

test('varje brist ger ett nej och aldrig en gissad plats', () => {
  const nekas = (led: Knutled, mening: RegExp, spar: Pick<Spar, 'frames' | 'synligt'> = GIV.spar): void =>
    assert.throws(() => kortsparUrKnutar(spar, led, 30), mening);
  const hela = lagen([[0, 0], [LANDAR, LANDAR], [SISTA, SISTA]]);
  assert.doesNotThrow(() => kortsparUrKnutar(GIV.spar, hela, 30));
  nekas({ forsta: 0, sista: 10, knutar: [] }, /färre än två knutar/);
  nekas({ forsta: 0, sista: 0, knutar: [{ filmruta: 0, rorelseruta: 0 }] }, /färre än två knutar/);
  for (const trasig of [0.5, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    nekas(lagen([[trasig, 0], [10, 10]]), /hela rutor/);
    nekas(lagen([[0, trasig], [10, 10]]), /hela rutor/);
  }
  nekas(lagen([[0, 0], [5, 9], [5, 10], [10, 20]]), /öka i både film och rörelse/);
  nekas(lagen([[0, 0], [5, 9], [7, 9], [10, 20]]), /öka i både film och rörelse/);
  nekas(lagen([[0, 20], [10, 0]]), /öka i både film och rörelse/);
  nekas({ ...hela, sista: SISTA + 1 }, /ledets ändar/);
  nekas({ ...lagen([[5, 0], [20, 20]]), forsta: 4 }, /ledets ändar/);
  assert.doesNotThrow(() => kortsparUrKnutar(GIV.spar, lagen([[0, 0], [10, SISTA]]), 30));
  nekas(lagen([[0, 0], [10, SISTA + 1]]), /utanför rörelsen/);

  const fel: readonly Partial<Spelkort>[] = [{ c: [0, Number.NaN, -1] }, { c: [0, 0] }, { l: [0, 0, 0] }, { n: [0, 0, 0] }, { l: [0, 2, 0], n: [0, 1, 0] }];
  for (const trasigt of fel) {
    const frames = GIV.spar.frames.map((ruta, n) => (n === 30 ? { ...ruta, card: { ...ruta.card!, ...trasigt } } : ruta));
    nekas(hela, /rörelsens ruta 30 har ett läge/, { frames });
    // Ett dolt kort ritas aldrig, så dess läge spelar ingen roll.
    assert.doesNotThrow(() => kortsparUrKnutar({ frames, synligt: frames.map((_, n) => n !== 30) }, hela, 30));
  }
});

test('ett kort som rörelsen säger är dolt finns inte i spåret', () => {
  const synligt = GIV.spar.frames.map((_, n) => n >= 20 && n !== 30 && n <= LANDAR);
  const spar = kortsparUrKnutar({ ...GIV.spar, synligt }, lagen([[0, 0], [SISTA, SISTA]]), 30);
  assert.equal(spar.drag.length, 1);
  assert.deepEqual(spar.drag[0]!.rutor.map((horn) => horn !== null), synligt);
  const inget = kortsparUrKnutar({ ...GIV.spar, synligt: synligt.map(() => false) }, lagen([[0, 0], [SISTA, SISTA]]), 30);
  assert.deepEqual(inget.drag, []);
});
