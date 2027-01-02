// Rutorna ritas i minnet: tagningens egna i rgb24, och de frilagda med bilden överst och masken under. Allt är påhittat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Kortlage, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import type { Rorelse } from '@scout/innehall-rorelser/format';
import { helGiv, kallkort, overlapp } from '@scout/innehall-rorelser/prov/provspar';
import type { Filmklipp, Kortspar } from '../format.ts';
import { provaKlipp, provaKortspar } from '../kontroll.ts';
import { kortIRuta, kortsparUrKnutar } from '../kortspar.ts';
import { ankarvikt, kortskydd, MATBREDD, provaAnden, skapaToning, skarvandar } from '../mjuk-skarv.ts';
import { hoppfarg } from '../strecken.ts';
import { foreslaSnitt, type Snitt } from '../tagning.ts';
import { KLIPP } from './provklipp.ts';
import { avtryck, HELA, KAPADE } from './smalistor.ts';

/** Hela kamerans bild i liten storlek. */
const BILD = { bredd: 320, hojd: 180 };
const ANTAL = BILD.bredd * BILD.hojd;
const FRITT = new Float32Array(ANTAL).fill(1);

/** assert.deepEqual skriver ut hela rutan när den faller, och det tar minuter. */
const lika = (a: Uint8Array, b: Uint8Array): boolean => Buffer.compare(a, b) === 0;
/** Om punkten har samma färg och mask i båda rutorna. */
const sammaPunkt = (a: Uint8Array, b: Uint8Array, q: number): boolean =>
  [0, 1, 2].every((k) => a[q * 3 + k] === b[q * 3 + k] && a[a.length / 2 + q * 3 + k] === b[b.length / 2 + q * 3 + k]);

/** Avskrift av medMask i visning/scen3d/filmyta.ts, som innehall inte får läsa. Ändras kurvan där ändras den här. */
function tackning(mask: number): number {
  const t = Math.min(1, Math.max(0, (mask / 255 - 0.02) / 0.96));
  return t * t * (3 - 2 * t);
}
/** En frilagd ruta av punkter: färgen gånger täckningen, och maskens värde. */
function frilagd(punkter: readonly (readonly [number, number, number, number])[]): Uint8Array {
  const ruta = new Uint8Array(punkter.length * 6);
  for (const [q, [r, g, b, mask]] of punkter.entries()) {
    ruta.set([r, g, b], q * 3);
    ruta.fill(mask, (punkter.length + q) * 3, (punkter.length + q) * 3 + 3);
  }
  return ruta;
}
const LJUSAST = Uint8Array.from({ length: 256 }, (_, mask) => Math.floor(tackning(mask) * 255));
/** En egen ruta för varje nummer. Varje punkt har sin egen mask, med så ljus färg som ryms i den. */
function brusruta(nr: number): Uint8Array {
  const ruta = new Uint8Array(ANTAL * 6);
  for (let q = 0; q < ANTAL; q++) {
    const mask = (q * 7919 + nr * 104729 + (q >> 3) * nr) % 250;
    for (let k = 0; k < 3; k++) {
      ruta[q * 3 + k] = LJUSAST[mask]! >> k;
      ruta[(ANTAL + q) * 3 + k] = mask;
    }
  }
  return ruta;
}
/** En hand som täcker hela bilden, alltså också kortets plats. */
const handen = (ljus: number): Uint8Array => frilagd(Array.from({ length: ANTAL }, () => [ljus, 140, 110, 255]));

test('vikten är 1 i ändarna, sjunker varje ruta, är speglad och når aldrig två ändar i samma ruta', () => {
  for (const rutor of [2, 3, 15, 16, 17, 40]) {
    const vikter = Array.from({ length: rutor }, (_, n) => ankarvikt(n, rutor));
    const langd = Math.min(8, Math.floor(rutor / 2));
    assert.deepEqual([vikter[0], vikter.at(-1)], [{ ande: 'fran', vikt: 1 }, { ande: 'till', vikt: 1 }], `${rutor} rutor`);
    for (const [n, ett] of vikter.entries()) {
      const spegel = vikter[rutor - 1 - n];
      assert.equal(ett?.vikt, spegel?.vikt, `${rutor} rutor, ruta ${n}`);
      if (n >= langd && n < rutor - langd) assert.equal(ett, null, `${rutor} rutor: ruta ${n} är utanför toningen`);
      else assert.equal(ett?.ande, n < langd ? 'fran' : 'till', `${rutor} rutor, ruta ${n}`);
      if (n > 0 && n < langd) assert.ok(ett!.vikt > 0 && ett!.vikt < vikter[n - 1]!.vikt, `${rutor} rutor: vikten sjunker till ruta ${n}`);
    }
  }
  assert.equal(ankarvikt(4, 40)!.vikt, 0.5);
  for (const [ruta, rutor] of [[0, 1], [0, 0], [-1, 20], [20, 20], [0.5, 20], [Number.NaN, 20], [0, 20.5]] as const) {
    assert.throws(() => ankarvikt(ruta, rutor), /minst två rutor|finns inte i klippet/, `ruta ${ruta} av ${rutor}`);
  }
});

test('ruta 0 och den sista är ankarets bild, och varje ruta utanför toningen är sin egen', () => {
  const klipp = { rutor: 20, bild: BILD };
  const ankare = { fran: brusruta(101), till: brusruta(102) };
  const bada = skapaToning(klipp, ankare, FRITT);
  const baraTill = skapaToning(klipp, { ...ankare, fran: null }, FRITT);
  const baraFran = skapaToning(klipp, { ...ankare, till: null }, FRITT);
  for (let n = 0; n < klipp.rutor; n++) {
    const ruta = brusruta(n);
    const ut = bada(ruta, n);
    assert.notEqual(ut, ruta, 'svaret är alltid en ny ruta');
    if (n === 0) assert.ok(lika(ut, ankare.fran), 'ruta 0 är ankaret');
    else if (n === 19) assert.ok(lika(ut, ankare.till), 'den sista rutan är ankaret');
    else if (n >= 8 && n < 12) assert.ok(lika(ut, ruta), `ruta ${n} är orörd`);
    else assert.ok(!lika(ut, ruta) && !lika(ut, n < 8 ? ankare.fran : ankare.till), `ruta ${n} är mitt emellan`);
    // En ände utan ankare är redan lika.
    assert.ok(lika(baraTill(ruta, n), n < 10 ? ruta : ut), `början är orörd, ruta ${n}`);
    assert.ok(lika(baraFran(ruta, n), n < 10 ? ut : ruta), `slutet är orört, ruta ${n}`);
  }
});

test('en arm som bara finns i den ena bilden tonar i täckning och behåller sin färg, åt båda hållen', () => {
  // Armen är hel, halv och svag, och den fjärde punkten är täckt i båda bilderna.
  const ARM = [0.9, 0.55, 0.4] as const;
  const arm = (mask: number): readonly [number, number, number, number] => {
    const [r, g, b] = ARM.map((tal) => Math.round(tal * tackning(mask) * 255));
    return [r!, g!, b!, mask];
  };
  const tomt = [0, 0, 0, 0] as const;
  const med = frilagd([arm(255), arm(128), arm(60), [200, 100, 50, 250]]);
  const utan = frilagd([tomt, tomt, tomt, [100, 60, 150, 250]]);
  const klipp = { rutor: 40, bild: { bredd: 4, hojd: 1 } };
  for (const [ruta, ankaret, iAnkaret] of [[med, utan, false], [utan, med, true]] as const) {
    const tona = skapaToning(klipp, { fran: ankaret, till: ankaret }, new Float32Array(4).fill(1));
    for (let d = 1; d < 8; d++) {
      const t = 1 - d / 8;
      const vikt = t * t * (3 - 2 * t);
      for (const n of [d, 39 - d]) {
        const ut = tona(ruta, n);
        const plats = `${iAnkaret ? 'armen i ankaret' : 'armen i klippet'}, ruta ${n}`;
        for (const [q, mask] of [255, 128, 60].entries()) {
          const tackt = tackning(ut[12 + q * 3]!);
          assert.ok(Math.abs(tackt - (iAnkaret ? vikt : 1 - vikt) * tackning(mask)) < 0.004, `${plats}, punkt ${q}: täckningen ${tackt}`);
          for (const [k, tal] of ARM.entries()) {
            assert.equal(ut[12 + q * 3 + k], ut[12 + q * 3], `${plats}: masken är grå`);
            assert.ok(ut[q * 3 + k]! <= tackt * 255 + 1e-6, `${plats}, punkt ${q}: färgen är ljusare än täckningen`);
            assert.ok(Math.abs(ut[q * 3 + k]! - tal * tackt * 255) < 2, `${plats}, punkt ${q}: färgen ${ut[q * 3 + k]} är inte armens`);
          }
        }
        // Lika täckt i båda: masken står kvar på 250, och bara färgen blandas.
        assert.deepEqual([...ut.subarray(21)], [250, 250, 250], plats);
        for (const k of [9, 10, 11]) assert.ok(Math.abs(ut[k]! - ruta[k]! * (1 - vikt) - ankaret[k]! * vikt) <= 0.5 + 1e-9, plats);
      }
    }
  }
});

const KALLKORT = kallkort('P4H1C1');
const [GIV, OVERLAPP] = [helGiv(KALLKORT), overlapp(KALLKORT)];

/** Klippet och kortspåret för en rörelse. Varje par är filmens och rörelsens ruta. */
function klippUr({ spar }: Rorelse, knutar: readonly (readonly [number, number])[], slappruta: number | null): { readonly klipp: Filmklipp; readonly spar: Kortspar } {
  const rutor = knutar.at(-1)![0] + 1;
  const led = { forsta: 0, sista: rutor - 1, knutar: knutar.map(([filmruta, rorelseruta]) => ({ filmruta, rorelseruta })) };
  const klipp: Filmklipp = { ...KLIPP, rutor, slappruta, handbyte: null, bild: BILD, utsnitt: { x: 0, y: 0, ...MATT.kamera.bild } };
  return { klipp, spar: kortsparUrKnutar(spar, led, klipp.bilderPerSekund) };
}
const HEL_GIV = klippUr(GIV, [[0, 0], [30, GIV.landning!], [48, 70]], 30);
const FALLEN = {
  'en hel giv': HEL_GIV,
  'ett överlapp': klippUr(OVERLAPP, [[0, 0], [OVERLAPP.landning!, OVERLAPP.landning!], [46, 46]], OVERLAPP.landning),
  'ett kort som ligger från ruta 0': klippUr(GIV, [[0, GIV.landning!], [26, 70]], null),
  'ett kort klipp som landar inne i toningen': klippUr(GIV, [[0, 30], [5, GIV.landning!], [12, 70]], 5),
};

/** Avståndet från varje punkt till fyrhörningen, i kortets längsta sida, och Infinity långt bort. Räknat på nytt här, med täta prov längs kanterna. */
function avstandTillKortet(horn: readonly Punkt[]): Float64Array {
  const p = horn.map((ett) => {
    const { x, y } = tillBild(ett, MATT.kamera)!;
    const skala = BILD.bredd / MATT.kamera.bild.bredd;
    return [(x + 0.5) * skala - 0.5, (y + 0.5) * skala - 0.5] as const;
  });
  const sidor = p.map(([x, y], i) => [x, y, p[(i + 1) % 4]![0] - x, p[(i + 1) % 4]![1] - y] as const);
  const langst = Math.max(...sidor.map(([, , dx, dy]) => Math.hypot(dx, dy)));
  const nara = (tal: number, k: 0 | 1): boolean => tal > Math.min(...p.map((ett) => ett[k])) - langst && tal < Math.max(...p.map((ett) => ett[k])) + langst;
  const kanten = sidor.flatMap(([x, y, dx, dy]) => Array.from({ length: 200 }, (_, i) => [x + (dx * i) / 200, y + (dy * i) / 200] as const));
  return Float64Array.from({ length: ANTAL }, (_, q) => {
    const [px, py] = [q % BILD.bredd, Math.floor(q / BILD.bredd)];
    if (!nara(px, 0) || !nara(py, 1)) return Infinity;
    const at = sidor.map(([x, y, dx, dy]) => Math.sign(dx * (py - y) - dy * (px - x)));
    if (at.every((tal) => tal === at[0])) return 0;
    return Math.sqrt(Math.min(...kanten.map(([x, y]) => (px - x) ** 2 + (py - y) ** 2))) / langst;
  });
}
const avstandTillLaget = (lage: Kortlage): Float64Array => avstandTillKortet(kortHorn(lage));
const LANDAT = avstandTillLaget(KALLKORT.lage);
/** Kortet med en marginal som är större än hålets, 9 %. */
const KORTETS_YTA = [...LANDAT.keys()].filter((q) => LANDAT[q]! <= 0.11);

/** Hela klippet genom toningen, med en hand över allt i båda ankarna. */
function tona({ klipp, spar }: { readonly klipp: Filmklipp; readonly spar: Kortspar }): { readonly fore: readonly Uint8Array[]; readonly efter: readonly Uint8Array[] } {
  const toning = skapaToning(klipp, { fran: handen(200), till: handen(220) }, kortskydd(spar, klipp, MATT.kamera));
  const fore = Array.from({ length: klipp.rutor }, (_, n) => brusruta(n));
  return { fore, efter: fore.map(toning) };
}

test('kortets yta är klippets egen i varje ruta, fast ankaret har en hand över den', () => {
  assert.ok(KORTETS_YTA.length > 150, `kortet är ${KORTETS_YTA.length} punkter`);
  for (const [vad, fall] of Object.entries(FALLEN)) {
    const { fore, efter } = tona(fall);
    for (const [n, ut] of efter.entries()) {
      const fel = KORTETS_YTA.filter((q) => !sammaPunkt(ut, fore[n]!, q)).length;
      assert.equal(fel, 0, `${vad}, ruta ${n}: ${fel} punkter av kortets yta är tonade`);
      // Utanför skyddet är ändarna ankarets, så provet ovan går inte igenom för att inget tonas.
      const ande = n === 0 ? handen(200) : n === efter.length - 1 ? handen(220) : null;
      if (ande) assert.ok([0, ANTAL - 1, ANTAL >> 1].every((q) => sammaPunkt(ut, ande, q)), `${vad}, ruta ${n}: resten är ankaret`);
    }
  }
});

test('skyddet är mjukt runt det landade kortet, och runt kortet i handen tonas det', () => {
  const { klipp, spar } = FALLEN['ett kort som ligger från ruta 0'];
  const skydd = kortskydd(spar, klipp, MATT.kamera);
  for (const [q, langt] of LANDAT.entries()) {
    const vantat = langt < 0.115 ? skydd[q] === 0 : langt > 0.245 ? skydd[q] === 1 : skydd[q]! >= 0 && skydd[q]! <= 1;
    assert.ok(vantat, `${langt.toFixed(3)} av kortets sida bort är skyddet ${skydd[q]}`);
  }
  assert.ok(skydd.some((tal) => tal > 0.2 && tal < 0.8), 'kanten är mjuk');

  const over = FALLEN['ett överlapp'];
  const { fore, efter } = tona(over);
  const sista = over.klipp.rutor - 1;
  for (const [nr, n] of [[1, 2], [2, sista - 2]] as const) {
    const buret = avstandTillKortet(kortIRuta(over.spar, nr, n)!);
    const runt = [...buret.keys()].filter((q) => buret[q]! <= 0.3);
    assert.ok(runt.length > 150 && runt.every((q) => !sammaPunkt(efter[n]!, fore[n]!, q)), `kort ${nr} i handen, ruta ${n}: allt runt det tonas`);
  }
  const bars: Kortspar = { ...over.spar, drag: over.spar.drag.slice(1) };
  for (const utan of [null, bars, { ...spar, drag: [] }]) assert.ok(kortskydd(utan, over.klipp, MATT.kamera).every((tal) => tal === 1), 'inget kort ligger');
  // Ett spår till ett annat klipp säger inte var kortet landar här.
  assert.throws(() => kortskydd(spar, over.klipp, MATT.kamera), /en plats för varje ruta/);
});

/** Fryser allt i ett vanligt objekt, så att en ändring kastar. */
function frys<T>(v: T): T {
  if (typeof v === 'object' && v !== null) for (const ett of Object.values(Object.freeze(v))) frys(ett);
  return v;
}

test('toningen ändrar aldrig utfallet: lika många rutor, samma kortspår och släppruta, och kortet orört', () => {
  const { klipp, spar } = frys(structuredClone(HEL_GIV));
  const { fore, efter } = tona({ klipp, spar });
  assert.equal(efter.length, klipp.rutor);
  assert.ok(efter.every(({ length }, n) => length === ANTAL * 6 && length === fore[n]!.length), 'varje ruta är lika stor');
  assert.deepEqual({ klipp, spar }, HEL_GIV);
  assert.deepEqual([provaKlipp(klipp), provaKortspar(spar, klipp)], [[], []]);
  assert.equal(klipp.slappruta, 30);
  // I släpprutan ligger kortet på sin plats, och där är bilden klippets egen.
  for (const [i, horn] of kortHorn(KALLKORT.lage).entries()) {
    assert.ok(Math.hypot(...horn.map((x, k) => x - kortIRuta(spar, 1, 30)![i]![k]!)) < 1e-5, `hörn ${i}`);
  }
  assert.ok(lika(efter[30]!, fore[30]!), 'släpprutan är orörd');
  assert.ok(efter.every((ut, n) => KORTETS_YTA.every((q) => sammaPunkt(ut, fore[n]!, q))), 'kortets yta är klippets egen i varje ruta');
  assert.ok(!lika(efter[0]!, fore[0]!) && !lika(efter[48]!, fore[48]!), 'och ändarna är tonade');
});

const LITEN = { bredd: MATBREDD, hojd: 20 };
const ANDEN = { ruta: 60, ankarruta: 10 };
type Farg = readonly [number, number, number];
const [GRONT, HUD]: readonly [Farg, Farg] = [[10, 180, 60], [200, 130, 90]];
/** En av tagningens egna rutor: dealern är 80 punkter bred och står `vanster` punkter in. */
const tagningsruta = (vanster: number, { bredd, hojd } = LITEN): Uint8Array =>
  Uint8Array.from(Array.from({ length: bredd * hojd }, (_, q) => (q % bredd >= vanster && q % bredd < vanster + 80 ? HUD : GRONT)).flat());

test('hoppet: till och med gränsen tonas, minsta steg över den nekas, och två lika rutor tonas', () => {
  const ankaret = tagningsruta(40);
  const dealern = [...ankaret.keys()].filter((i) => Math.floor(i / 3) % MATBREDD >= 40 && Math.floor(i / 3) % MATBREDD < 120);
  /** Samma ruta med så stor skillnad i dealerns färger tillsammans. */
  const med = (summa: number): Uint8Array => {
    const ruta = Uint8Array.from(ankaret);
    for (const [nr, i] of dealern.entries()) ruta[i]! += Math.floor(summa / dealern.length) + Number(nr < summa % dealern.length);
    return ruta;
  };
  const alla = ankaret.length;
  for (const [summa, lage] of [[0, 'tonas'], [1.5 * alla, 'tonas'], [1.5 * alla + 1, 'tonas'], [3 * alla, 'tonas'], [3 * alla + 1, 'nekas']] as const) {
    const svar = provaAnden(ANDEN, { anden: med(summa), ankaret }, LITEN);
    assert.deepEqual(svar, { lage, hopp: summa / alla });
    assert.equal(svar.lage === 'nekas', hoppfarg(summa / alla) === 'rott', 'samma gräns som strecken har på skärmen');
  }
});

test('en annan pose nekas, ankarets egen ruta är redan lika, och en bild som inte går att mäta på kastar', () => {
  const ankaret = tagningsruta(40);
  const nekad = provaAnden(ANDEN, { anden: tagningsruta(50), ankaret }, LITEN);
  assert.ok(nekad.lage === 'nekas' && nekad.hopp > 3);
  assert.deepEqual(provaAnden(ANDEN, { anden: tagningsruta(40), ankaret }, LITEN), { lage: 'tonas', hopp: 0 });
  const inget = new Uint8Array(0);
  assert.deepEqual(provaAnden({ ruta: 10, ankarruta: 10 }, { anden: inget, ankaret: inget }, LITEN), { lage: 'lika' });

  const stor = { bredd: 320, hojd: 40 };
  assert.throws(() => provaAnden(ANDEN, { anden: tagningsruta(40, stor), ankaret: tagningsruta(40, stor) }, stor), /160 punkter bred/);
  assert.throws(() => provaAnden(ANDEN, { anden: ankaret.subarray(3), ankaret }, LITEN), /lika stora/);
  assert.throws(() => provaAnden(ANDEN, { anden: ankaret, ankaret: ankaret.subarray(3) }, LITEN), /lika stora/);
  // Frilagd är bilden på svart, med eller utan masken under.
  const fri = frilagd(Array.from({ length: LITEN.bredd * LITEN.hojd }, (_, q) => (q % MATBREDD < 80 ? [...HUD, 255] : [0, 0, 0, 0])));
  assert.throws(() => provaAnden(ANDEN, { anden: fri, ankaret: fri }, { ...LITEN, hojd: 2 * LITEN.hojd }), /inte vara frilagda/);
  const utanMask = fri.subarray(0, fri.length / 2);
  assert.throws(() => provaAnden(ANDEN, { anden: utanMask, ankaret: utanMask }, LITEN), /inte vara frilagda/);
});

test('ankarrutan är den första med samma namn och version, i två listor med egna namn', () => {
  const snittet = (lista: typeof HELA, nr: number, sista: number): Snitt => foreslaSnitt(lista, [avtryck(nr)], { forsta: 0, sista }).snitt!;
  const par = (snitt: Snitt): number[][] => skarvandar(snitt).map(({ fran, till }) => [fran.ruta, fran.ankarruta, till.ruta, till.ankarruta]);
  assert.deepEqual(par(snittet(HELA, 6, 90)), [[0, 0, 10, 10], [10, 10, 16, 16], [16, 16, 36, 16], [36, 16, 60, 16], [60, 16, 90, 0]]);
  // Led 3 och led 5 slutar i samma ankarnamn i två versioner: ruta 30 och 50. Det sista ledet har ingen handling men är med.
  const kapat = snittet(KAPADE, 24, 66);
  assert.equal(kapat.led[6]!.handling, null);
  assert.equal(kapat.led[2]!.till.namn, kapat.led[4]!.till.namn);
  const vantat = [[0, 0, 8, 8], [8, 8, 13, 13], [17, 13, 30, 30], [30, 30, 37, 13], [37, 13, 50, 50], [50, 50, 57, 13], [57, 13, 66, 0]];
  assert.deepEqual(par(frys(kapat)), vantat);
  assert.deepEqual(par(structuredClone(kapat)), vantat, 'samma snitt ger samma svar');
});

test('samma indata ger samma byte, det som kom in är orört, och fel storlek kastar', () => {
  const { klipp, spar } = HEL_GIV;
  const skydd = kortskydd(spar, klipp, MATT.kamera);
  const [ruta, fran, till] = [brusruta(3), brusruta(101), brusruta(102)];
  const fore = [ruta, fran, till].map((ett) => Uint8Array.from(ett));
  const [en, tva] = [skapaToning(klipp, { fran, till }, skydd), skapaToning(klipp, { fran, till }, kortskydd(spar, klipp, MATT.kamera))];
  const svar = en(ruta, 3);
  en(ruta, 46);
  assert.ok(lika(svar, en(ruta, 3)) && lika(svar, tva(ruta, 3)), 'inget minns rutan före');
  assert.ok([ruta, fran, till].every((ett, i) => lika(ett, fore[i]!)), 'rutan och ankarna är orörda');

  const halv = ruta.subarray(0, ANTAL * 3);
  assert.throws(() => en(halv, 3), /dubbelt så höga/);
  assert.throws(() => en(halv, 20), /dubbelt så höga/, 'också utanför toningen');
  assert.throws(() => en(ruta, klipp.rutor), /finns inte i klippet/);
  assert.throws(() => skapaToning(klipp, { fran: halv, till }, skydd), /dubbelt så höga/);
  assert.throws(() => skapaToning(klipp, { fran: null, till: halv }, skydd), /dubbelt så höga/);
  assert.throws(() => skapaToning(klipp, { fran, till }, skydd.subarray(1)), /varje punkt i bilden/);
});
