// Rutorna ritas i minnet, med bilden överst och masken under. Allt är påhittat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyttaHanden } from '../flytta-hand.ts';
import type { Storlek } from '../frilagg.ts';
import type { Bildpunkt, Handlage } from '../kortfoljd.ts';

type Tal = (x: number, y: number) => number;

const BILD: Storlek = { bredd: 640, hojd: 400 };
const MITT: Bildpunkt = [400, 200];
const ARMBAGE: Bildpunkt = [180, 120];
/** Fem fingertoppar och handleden, med mitten i MITT och radien 30. */
const HAND: readonly Bildpunkt[] = [[370, 200], [430, 200], [400, 170], [400, 230], [420, 215], [385, 190]];
const lage = (flytt: Bildpunkt, hand = HAND, armbage = ARMBAGE): Handlage => ({ hand, armbage, flytt });

/** `farg` ger rött, grönt och blått i var sitt tal, och `mask` är maskens värde. */
function rita(farg: readonly [Tal, Tal, Tal], mask: Tal = () => 255, { bredd, hojd }: Storlek = BILD): Uint8Array {
  const ruta = new Uint8Array(bredd * hojd * 6);
  for (let y = 0, i = 0; y < hojd; y++) {
    for (let x = 0; x < bredd; x++, i += 3) {
      for (const k of [0, 1, 2] as const) ruta[i + k] = farg[k](x, y);
      ruta.fill(mask(x, y), bredd * hojd * 3 + i, bredd * hojd * 3 + i + 3);
    }
  }
  return ruta;
}
const vid = (x: number, y: number, { bredd }: Storlek = BILD): number => (y * bredd + x) * 3;
const UNDER = BILD.bredd * BILD.hojd * 3;
/** Avskrift av medMask i visning/scen3d/filmyta.ts, som innehall inte får läsa. Ändras kurvan där ändras den här. */
function tackning(mask: number): number {
  const t = Math.min(1, Math.max(0, (mask / 255 - 0.02) / 0.96));
  return t * t * (3 - 2 * t);
}
/** Brus som alltid är lika, så att varje ändrad punkt syns. */
const brus: Tal = (x, y) => (x * 7919 + y * 104729 + x * y * 31) % 251;
const svart: Tal = () => 0;
/** assert.deepEqual skriver ut hela rutan när den faller, och det tar minuter. */
const lika = (a: Uint8Array, b: Uint8Array): boolean => Buffer.compare(a, b) === 0;

/** Mitten och styrkan hos den enda märkta punkten i en svart bild, efter flytten. */
function market([mx, my]: Bildpunkt, flytt: Bildpunkt): { readonly plats: Bildpunkt; readonly summa: number } {
  const ut = flyttaHanden(rita([(x, y) => (x === mx && y === my ? 240 : 0), svart, svart]), BILD, lage(flytt));
  let [summa, sx, sy] = [0, 0, 0];
  for (let y = 0; y < BILD.hojd; y++) {
    for (let x = 0; x < BILD.bredd; x++) {
      const v = ut[vid(x, y)]!;
      if (v === 0) continue;
      summa += v;
      sx += v * x;
      sy += v * y;
    }
  }
  return { plats: [sx / summa, sy / summa], summa };
}

test('en märkt punkt i handen hamnar flytten bort, också med decimaler', () => {
  for (const flytt of [[30, -20], [12.5, 7.25], [-41.3, 18.8]] as const) {
    for (const [mx, my] of HAND) {
      const { plats, summa } = market([mx, my], flytt);
      const fel = Math.hypot(plats[0] - mx - flytt[0], plats[1] - my - flytt[1]);
      assert.ok(fel < 0.02, `punkten ${mx}, ${my} flyttad ${flytt}: ${fel.toFixed(3)} punkter fel`);
      assert.ok(Math.abs(summa - 240) <= 2, `punkten ska vara lika stark: ${summa}`);
    }
  }
});

test('underarmen följer med, hälften halvvägs och mindre närmare armbågen', () => {
  // Punkterna ligger på linjen mellan handen och armbågen, utanför handens egen avtoning. Kurvan är mjuk: 0,5 och 0,15625.
  for (const [andel, del] of [[0.5, 0.5], [0.75, 0.15625]] as const) {
    const punkt: Bildpunkt = [MITT[0] + andel * (ARMBAGE[0] - MITT[0]), MITT[1] + andel * (ARMBAGE[1] - MITT[1])];
    for (const flytt of [[12, -24], [-10, 20], [15, 8]] as const) {
      const { plats } = market(punkt, flytt);
      const fel = Math.hypot(plats[0] - punkt[0] - del * flytt[0], plats[1] - punkt[1] - del * flytt[1]);
      assert.ok(fel < 0.2, `punkten ${andel} av vägen till armbågen, flyttad ${flytt}: ${fel.toFixed(3)} punkter fel`);
    }
  }
});

test('armbågen och allt långt från handen och underarmen är exakt orört', () => {
  const ruta = rita([brus, brus, brus], (x, y) => 5 + (brus(x, y) % 250));
  for (const flytt of [[14, 9], [0.4, 0], [60, -35]] as const) {
    const ut = flyttaHanden(ruta, BILD, lage(flytt));
    // Avtoningen är 66 punkter, eller dubbla flytten när den är längre. Handen är hel 36 punkter ut.
    const langst = 36 + Math.max(66, 2 * Math.hypot(...flytt)) + 1;
    const [ax, ay] = [ARMBAGE[0] - MITT[0], ARMBAGE[1] - MITT[1]];
    let [ororda, andrade] = [0, 0];
    for (let y = 0; y < BILD.hojd; y++) {
      for (let x = 0; x < BILD.bredd; x++) {
        const [dx, dy] = [x - MITT[0], y - MITT[1]];
        const langs = (dx * ax + dy * ay) / (ax * ax + ay * ay);
        const t = Math.min(1, Math.max(0, langs));
        const samma = [0, 1, 2].every((k) => ut[vid(x, y) + k] === ruta[vid(x, y) + k] && ut[UNDER + vid(x, y) + k] === ruta[UNDER + vid(x, y) + k]);
        if (Math.hypot(dx - ax * t, dy - ay * t) <= langst && langs < 1) andrade += Number(!samma);
        else {
          ororda++;
          assert.ok(samma, `punkten ${x}, ${y} ändrades av flytten ${flytt}`);
        }
      }
    }
    assert.ok(ororda > 50_000 && andrade > 5_000, `${ororda} orörda och ${andrade} ändrade`);
  }
});

test('flytten 0 ger en likadan ny ruta', () => {
  const ruta = rita([brus, brus, brus], brus);
  const ut = flyttaHanden(ruta, BILD, lage([0, 0]));
  assert.notEqual(ut, ruta);
  assert.notEqual(ut.buffer, ruta.buffer);
  assert.ok(lika(ut, ruta), 'varje punkt är densamma');
});

test('bilden viks inte vid 30, 70 och 140 punkter: en skala åt höger och en nedåt behåller sin ordning', () => {
  // Längs underarmen åt båda hållen och tvärs den, med en lång underarm och en som är kortare än avtoningen.
  const skala = rita([(x) => Math.floor((x * 255) / 639), (_, y) => Math.floor((y * 255) / 399), svart]);
  const kort: readonly Bildpunkt[] = [ARMBAGE, [340, 180]];
  for (const armbage of kort) {
    for (const langd of [30, 70, 140]) {
      for (let varv = 0; varv < 4; varv++) {
        const vinkel = Math.atan2(ARMBAGE[1] - MITT[1], ARMBAGE[0] - MITT[0]) + (varv * Math.PI) / 2;
        const flytt: Bildpunkt = [langd * Math.cos(vinkel), langd * Math.sin(vinkel)];
        const ut = flyttaHanden(skala, BILD, lage(flytt, HAND, armbage));
        let bakat = 0;
        for (let y = 1; y < BILD.hojd; y++) {
          for (let x = 1; x < BILD.bredd; x++) {
            bakat = Math.max(bakat, ut[vid(x - 1, y)]! - ut[vid(x, y)]!, ut[vid(x, y - 1) + 1]! - ut[vid(x, y) + 1]!);
          }
        }
        assert.ok(bakat <= 1, `flytten ${langd} åt håll ${varv} viker bilden: ${bakat} steg bakåt`);
        const [hx, hy] = [Math.round(MITT[0] + flytt[0]), Math.round(MITT[1] + flytt[1])];
        assert.ok(Math.abs(ut[vid(hx, hy)]! - (400 * 255) / 639) <= 1.5, 'handen ska ha flyttats hela vägen');
      }
    }
  }
});

test('bilden och masken blandas aldrig, inte heller när handen ligger intill skarven', () => {
  // Svart bild och vit mask: varje punkt som lästs ur fel halva syns.
  const ruta = rita([svart, svart, svart]);
  const vid_ = (y: number): readonly Bildpunkt[] => HAND.map(([x, hy]) => [x, hy - 200 + y]);
  for (const [y, flytt] of [[370, [5.5, -40.5]], [370, [0, 25.5]], [30, [5.5, 40.5]], [30, [0, -25.5]]] as const) {
    const ut = flyttaHanden(ruta, BILD, lage(flytt, vid_(y), [180, y]));
    assert.ok(ut.subarray(0, UNDER).every((tal) => tal === 0), `masken kom in i bilden, handen vid ${y} och flytten ${flytt}`);
    assert.ok(ut.subarray(UNDER).every((tal) => tal === 255), `bilden kom in i masken, handen vid ${y} och flytten ${flytt}`);
  }
});

test('täckningen flyttas som ytan läser den, färgen är aldrig ljusare än den, och indata ändras aldrig', () => {
  // Handen är vit med hel täckning till höger om 400 och ingen till vänster.
  const kant = rita([(x) => (x >= 400 ? 255 : 0), svart, svart], (x) => (x >= 400 ? 255 : 0));
  const skarp = flyttaHanden(kant, BILD, lage([10.75, 0]));
  assert.ok(Math.abs(tackning(skarp[UNDER + vid(410, 200)]!) - 0.25) < 0.01, 'en fjärdedel av punkten är täckt');
  for (const mask of [14, 64, 128, 240]) {
    const jamn = rita([svart, svart, svart], () => mask);
    assert.ok(lika(flyttaHanden(jamn, BILD, lage([10.75, 0])), jamn), `en jämn mask på ${mask} är lika tät efter flytten`);
  }

  // Så ljus färg som ryms i varje täckning, med alla maskens värden.
  const ruta = rita([(x, y) => Math.floor(tackning(brus(x, y) + 4) * 255), svart, (x, y) => Math.floor(tackning(brus(x, y) + 4) * 255)], (x, y) => brus(x, y) + 4);
  const fore = Uint8Array.from(ruta);
  const plats = lage([17.3, -9.6]);
  const platsFore = structuredClone(plats);
  const ut = flyttaHanden(ruta, BILD, plats);
  assert.ok(lika(ruta, fore), 'rutan som kom in är orörd');
  assert.deepEqual(plats, platsFore);
  assert.ok(!lika(ut, ruta), 'handen ska ha flyttats');
  for (let i = 0; i < UNDER; i += 3) {
    const mask = ut[UNDER + i]!;
    assert.ok(ut[UNDER + i + 1] === mask && ut[UNDER + i + 2] === mask, 'masken är grå');
    const mest = tackning(mask) * 255 + 1e-6;
    assert.ok(ut[i]! <= mest && ut[i + 1]! <= mest && ut[i + 2]! <= mest, `färgen ${ut[i]} är ljusare än täckningen ${mest.toFixed(1)}`);
  }
});

test('fel storlek och ett läge som inte går att räkna med nekas', () => {
  const ruta = rita([svart, svart, svart]);
  const nekas = (r: Uint8Array, bild: Storlek, l: Handlage, mening: RegExp): void => assert.throws(() => flyttaHanden(r, bild, l), mening);
  nekas(ruta.subarray(0, UNDER), BILD, lage([5, 5]), /dubbelt så hög/);
  nekas(ruta.subarray(0, UNDER), BILD, lage([0, 0]), /dubbelt så hög/);
  nekas(ruta, { bredd: 640, hojd: 200.5 }, lage([5, 5]), /hela tal/);
  nekas(ruta, BILD, lage([5, 5], []), /saknar punkter/);
  nekas(ruta, BILD, lage([Number.NaN, 5]), /går inte att räkna med/);
});
