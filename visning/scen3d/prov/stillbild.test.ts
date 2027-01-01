// Stillbilden med en påhittad ritare. Att bilden föreställer scenen prövas i Chrome, i det sista fallet av prov/klick/startat/studion/gra-studion.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import { arTom } from '@scout/visning-scen3d';
import type { PerspectiveCamera, Vector2 } from 'three';
import type { Grund } from '../scen.ts';
import { taStillbild } from '../stillbild.ts';

/** En ritad bild på 40 gånger 20 punkter, RGBA. `punkt` ger färgen i x och y. */
const bild = (punkt: (x: number, y: number) => readonly [number, number, number, number]): Uint8ClampedArray =>
  Uint8ClampedArray.from(Array.from({ length: 800 }, (_, i) => punkt(i % 40, Math.floor(i / 40))).flat());

const SVART = bild(() => [0, 0, 0, 255]);
const SCENEN = bild((x, y) => (y > 10 ? [20, 90, 50, 255] : [40 + x, 30, 30, 255]));

test('en svart eller genomskinlig bild är tom, men inte en mörk bild med något ljust i', () => {
  assert.ok(arTom(SVART));
  assert.ok(arTom(bild(() => [0, 0, 0, 0])));
  assert.ok(arTom(bild(() => [255, 255, 255, 0])), 'det som är genomskinligt syns inte, vilken färg det än har');
  assert.ok(arTom(bild((x) => [x % 3, 0, 2, 255])), 'brus som ser svart ut');
  assert.ok(!arTom(bild((x, y) => (x === 39 && y === 19 ? [0, 0, 120, 255] : [0, 0, 0, 255]))), 'en enda ljus punkt, sist');
  assert.ok(!arTom(SCENEN));
});

/** Ytan är 300 gånger 200 med två bildpunkter per punkt. `hant` är allt som görs med den, i ordning. */
function rigga(ritat: Uint8ClampedArray, { render = (): void => {} } = {}) {
  const hant: string[] = [];
  let satt = [300, 200, 2];
  const duk = {
    width: 0, height: 0,
    getContext: () => ({
      drawImage: (fran: unknown) => void hant.push(`kopierar ${String(fran)}`),
      getImageData: () => ({ data: ritat }),
    }),
    toBlob: (svara: (den: Blob) => void, typ: string) => svara(new Blob([`${duk.width}x${duk.height}`], { type: typ })),
  };
  Object.assign(globalThis, { document: { createElement: () => duk } });
  const ritare = {
    domElement: 'ytan',
    getSize: (mal: Vector2) => mal.set(satt[0]!, satt[1]!),
    getPixelRatio: () => satt[2],
    setDrawingBufferSize(...nya: [number, number, number]) {
      satt = nya;
      hant.push(nya.join(' '));
    },
    render(_scen: unknown, { aspect }: PerspectiveCamera) {
      hant.push(`ritar ${aspect.toFixed(2)}`);
      render();
    },
  };
  return { grund: { ritare, scen: {}, rita: () => void hant.push('sidans bild') } as unknown as Grund, hant };
}
const MATTET = { bredd: 1280, hojd: 720 };
const ATERSTALLD = ['300 200 2', 'sidans bild'];

test('bilden ritas i det begärda måttet, kopieras i samma anrop, och ytan är sedan som förut', async () => {
  const { grund, hant } = rigga(SCENEN);
  const vantar = taStillbild(grund, MATT.kamera, MATTET);
  // Före första await: annars hade webbläsaren hunnit tömma ytan, eller visa den i fel storlek.
  assert.deepEqual(hant, ['1280 720 1', 'ritar 1.78', 'kopierar ytan', ...ATERSTALLD]);
  const tagen = await vantar;
  assert.deepEqual([tagen?.type, await tagen?.text()], ['image/jpeg', '1280x720']);
});

test('en tom bild och ett fel mitt i ger ingen bild, och ytan är ändå som förut', async () => {
  const tom = rigga(SVART);
  assert.equal(await taStillbild(tom.grund, MATT.kamera, MATTET), null);
  assert.deepEqual(tom.hant.slice(-2), ATERSTALLD);

  const trasig = rigga(SCENEN, { render: () => assert.fail('grafiken tappades') });
  assert.equal(await taStillbild(trasig.grund, MATT.kamera, MATTET), null);
  assert.deepEqual(trasig.hant, ['1280 720 1', 'ritar 1.78', ...ATERSTALLD]);
});
