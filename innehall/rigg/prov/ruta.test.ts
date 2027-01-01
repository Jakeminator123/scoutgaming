// En ruta i taget och mätningen på bakarens docka: samma ställning som i bakningen och samma tal som matJustering.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import { justera } from '@scout/innehall-rorelser/justera';
import type { Andring, Rorelse } from '@scout/innehall-rorelser/format';
import { helGiv, kallkort } from '@scout/innehall-rorelser/prov/provspar';
import { baknyckel, skapaBakare } from '../baka.ts';
import { packaBakning, stallningVid, type Stallning } from '../bakfil.ts';
import { dealerlage, forScen, fotstod, loadFigure, lyftkurva, planeraSarg } from '../figur/index.ts';
import { matJustering } from '../matjustering.ts';
import { docka, FILM, KORT_CM, LAGEN, overSargen, pose, rorelseUr, rutorUr, upp, vriden } from './provrorelse.ts';

function fryst<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(fryst);
    Object.freeze(v);
  }
  return v;
}
/** Bakningen kräver sin nyckel som id. `justera` nekar den, och vill ha ett vanligt id. */
const medNyckel = (rorelse: Rorelse): Rorelse => ({ ...rorelse, id: baknyckel(FILM, rorelse) });
/** En hel giv. På en person hamnar handen under filten i några rutor, och lyfts. */
const GIV = fryst({ ...helGiv(kallkort('P4H1C1')), handling: 'ge-kort' });
const SARGEN = fryst({ ...overSargen(), id: 'over-sargen' });
const person = docka('person', undefined, KORT_CM);

/** Det största felet i en led, ett ansikte eller kortet. En vridning och samma vridning med omvänt tecken är lika. */
function langstIfran(a: Stallning, b: Stallning): number {
  const ifran = (x: readonly number[], y: readonly number[], tecken = 1): number => Math.hypot(...x.map((tal, i) => tal - tecken * y[i]!));
  const leder = Object.entries(a.leder).flatMap(([namn, { vridning, lage, skala }]) => {
    const andra = b.leder[namn]!;
    return [
      vridning ? Math.min(ifran(vridning, andra.vridning!), ifran(vridning, andra.vridning!, -1)) : 0,
      lage ? ifran(lage, andra.lage!) : 0,
      skala ? ifran(skala, andra.skala!) : 0,
    ];
  });
  assert.equal(!!a.kort, !!b.kort);
  const kort = a.kort && b.kort ? [ifran([...a.kort.c, ...a.kort.l, ...a.kort.n], [...b.kort.c, ...b.kort.l, ...b.kort.n])] : [];
  return Math.max(...leder, ...kort, ...Object.entries(a.former).map(([form, vikt]) => Math.abs(vikt - b.former[form]!)));
}

for (const lage of LAGEN) {
  test(`${lage}: en ruta för sig ställs som i bakningen, i vilken ordning de än tas`, async () => {
    const d = lage === 'person' ? person : docka(lage);
    const [bakare, ensam] = [await skapaBakare(d), await skapaBakare(d)];
    let lyfta = 0;
    for (const rorelse of [GIV, SARGEN, fryst(rorelseUr(rutorUr('lag-hand')))].map(medNyckel)) {
      const { bakning, matt } = await bakare.bakad(rorelse);
      lyfta += matt.lyfta;
      for (const n of [...rorelse.spar.frames.keys()].reverse()) {
        const ifran = langstIfran(stallningVid(bakning, n), ensam.ruta(rorelse, n));
        assert.ok(ifran < 2e-5, `${rorelse.handling}, ruta ${n}: ${ifran}`);
      }
    }
    // Lyfts ingen hand prövar jämförelsen inte lyftet.
    if (lage === 'person') assert.ok(lyfta > 0);
  });
}

for (const lage of LAGEN) {
  test(`${lage}: en ruta minns inte den som visades före, inte ens när handen har vridits förbi ett halvt varv`, async () => {
    const d = docka(lage);
    const [bakare, ensam] = [await skapaBakare(d), await skapaBakare(d)];
    const luften = upp(pose('på väg från skon'));
    const varvet = rorelseUr(Array.from({ length: 19 }, (_, i) => vriden(luften, i * 20)));
    const nummer = [...varvet.spar.frames.keys()];
    const framat = nummer.map((n) => bakare.ruta(varvet, n));
    for (const n of nummer.reverse()) assert.ok(langstIfran(framat[n]!, ensam.ruta(varvet, n)) < 1e-9, `ruta ${n}`);
  });
}

test('en ruta kräver inget bakat id, men en ruta som finns och inga saker på bordet', async () => {
  const bakare = await skapaBakare(docka('docka'));
  await assert.rejects(bakare.bakad(GIV), /^Error: Nyckeln ska/);
  assert.deepEqual(bakare.ruta(GIV, 30), bakare.ruta(medNyckel(GIV), 30));
  const dold = { ...GIV, spar: { ...GIV.spar, synligt: GIV.spar.frames.map((_, n) => n !== 30) } };
  assert.deepEqual([bakare.ruta(dold, 30).kort, !!bakare.ruta(dold, 31).kort], [null, true]);
  for (const nr of [-1, 0.5, GIV.spar.frames.length]) assert.throws(() => bakare.ruta(GIV, nr), /har ingen ruta/);
  const medMarker = { ...GIV, spar: { ...GIV.spar, frames: GIV.spar.frames.map((ruta) => ({ ...ruta, bord: [{ slag: 'marker', antal: 1, c: [0, 0, -1] }] })) } };
  assert.throws(() => bakare.ruta(medMarker, 30), /saker på bordet/);
});

const NY = { id: 'justerad', version: 2, namn: 'Justerad' };
const andring = (sida: 'R' | 'L' | null, ruta: number, flytt: Andring['flytt']): Andring =>
  ({ del: sida ? 'hand' : 'blick', sida, tid: ruta / 30, varar: 0.3, flytt, huvud: !sida });

for (const lage of LAGEN) {
  test(`${lage}: mätningen svarar som matJustering med samma tillägg, och lämnar inga spår i nästa bakning`, async () => {
    const d = lage === 'person' ? person : docka(lage);
    const bakare = await skapaBakare(d);
    const fore = await packaBakning((await bakare.bakad(medNyckel(GIV))).bakning);
    for (const [kalla, recept] of [[GIV, [andring('R', 33, [0, 0.03, 0]), andring(null, 33, [0.1, 0, 0])]], [SARGEN, [andring('L', 5, [0, 0.03, 0.01])]]] as const) {
      const efter = fryst(justera(kalla, recept, NY, MATT));
      assert.notEqual(efter, kalla);
      // Samma tillägg, räknat här för sig på en egen docka.
      const figur = await loadFigure(forScen(d.fil), d.lage === 'person' ? { person: true, provLangdCm: d.langdCm } : {});
      const tillagg = ({ spar }: Rorelse) => {
        if (d.lage === 'docka') return () => ({});
        const [stod, lyft] = [fotstod(d.langdCm), lyftkurva(spar.frames, 30)];
        const sarg = planeraSarg(figur, (n) => ({ f: spar.frames[n]!, spar }), lyft, 30, stod);
        return (n: number) => ({ ...dealerlage(lyft, n, stod), sargRad: sarg[n]! });
      };
      const [vidFore, vidEfter] = [tillagg(kalla), tillagg(efter)];
      const facit = matJustering(figur, kalla, efter, (rorelse, n) => (rorelse === kalla ? vidFore(n) : vidEfter(n)));
      // En lyft hand i rutan före får inte följa med in i mätningen.
      bakare.ruta(GIV, 46);
      const utfall = bakare.mat(kalla, efter);
      assert.equal(utfall.length, recept.length);
      for (const [i, { begart, blev, andel, ...resten }] of utfall.entries()) {
        const { begart: begartFacit, blev: blevFacit, andel: andelFacit, ...restenFacit } = facit[i]!;
        assert.deepEqual(resten, restenFacit);
        const ifran = Math.hypot(...[...begart, ...blev].map((x, k) => x - [...begartFacit, ...blevFacit][k]!));
        assert.ok(ifran < 1e-6 && Math.abs(andel - andelFacit) < 1e-4, `${kalla.id}: ${blev} mot ${blevFacit}`);
      }
    }
    assert.deepEqual(bakare.mat(GIV, GIV), []);
    assert.deepEqual(await packaBakning((await bakare.bakad(medNyckel(GIV))).bakning), fore);
  });
}
