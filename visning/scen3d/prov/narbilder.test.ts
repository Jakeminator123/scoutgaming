// Flera rutor på samma yta: var och en med sin kamera, och bordets bild tillbaka efteråt. Grafiken är påhittad, så här prövas vad
// ritaren får göra. Hur det ser ut syns bara i en webbläsare.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import type { Narbild, Rityta } from '@scout/visning-scen3d';
import { type PerspectiveCamera, Vector3, Vector4 } from 'three';
import { skapaGrund } from '../scen.ts';
import { medYta, yta } from './grafik.ts';

const [BREDD, HOJD] = [1000, 600];
const ANSIKTET: Narbild = { ruta: { x: 0, y: 40, bredd: 320, hojd: 240 }, fran: [0, 0.5, -0.8], mot: [0, 0.45, -1.6], synfalt: 36 };
const HANDERNA: Narbild = { ruta: { x: 340, y: 300, bredd: 200, hojd: 250 }, fran: [0.1, 0.7, -0.6], mot: [0.1, 0, -1.3], synfalt: 20 };
const OSYNLIG: Narbild = { ...HANDERNA, ruta: { x: 0, y: 0, bredd: 0, hojd: 0 } };

/** En scen där varje tömning och varje bild skrivs upp i stället för att ritas, med det som ritaren är inställd på just då. */
function starta(t: TestContext) {
  const grund = skapaGrund({ yta: yta as Rityta, niva: 'enkel', kamera: MATT.kamera, fel: (orsak) => assert.fail(orsak), vidStorlek() {} });
  const { ritare } = grund;
  const gjort: unknown[] = [];
  const grans = () => (ritare.getScissorTest() ? ritare.getScissor(new Vector4()).toArray() : null);
  t.mock.method(ritare, 'clear', () => void gjort.push({ tomd: ritare.getClearAlpha(), grans: grans() }));
  t.mock.method(ritare, 'render', (_: unknown, kamera: PerspectiveCamera) => {
    const at = kamera.getWorldDirection(new Vector3());
    gjort.push({ vy: ritare.getViewport(new Vector4()).toArray(), grans: grans(), fran: kamera.position.toArray(), at, synfalt: kamera.fov, form: kamera.aspect });
  });
  /** Det som `gor` lät ritaren göra, medan ytan syns. */
  const under = (gor: () => void): unknown[] => {
    gjort.length = 0;
    medYta(BREDD, HOJD, gor);
    return [...gjort];
  };
  return { grund, under };
}

/** Så ska rutan ritas. three räknar höjden från ytans nederkant. */
const ritad = ({ ruta, fran, mot, synfalt }: Narbild, nederkant: number) => {
  const plats = [ruta.x, nederkant, ruta.bredd, ruta.hojd];
  return { vy: plats, grans: plats, fran, at: new Vector3(...mot).sub(new Vector3(...fran)).normalize(), synfalt, form: ruta.bredd / ruta.hojd };
};
/** Avrundat, så att en riktning som har räknats på två sätt är densamma. */
const jamna = (vad: unknown): unknown => JSON.parse(JSON.stringify(vad, (_, v: unknown) => (typeof v === 'number' ? Number(v.toFixed(6)) + 0 : v)));

test('varje ruta ritas med sin egen kamera innanför sin egen gräns, och ytan mellan dem är genomskinlig', (t) => {
  const { grund, under } = starta(t);
  let bilder: readonly Narbild[] = [ANSIKTET, OSYNLIG, HANDERNA];
  const tomd = { tomd: 0, grans: null };
  assert.deepEqual(jamna(under(() => grund.narbilder(() => bilder))), jamna([tomd, ritad(ANSIKTET, 320), ritad(HANDERNA, 50)]));

  // Rutorna läses om för varje bild, så kameran får följa dockan.
  const flyttad = { ...ANSIKTET, fran: [0.2, 0.5, -0.8] } as const;
  bilder = [flyttad];
  assert.deepEqual(jamna(under(grund.rita)), jamna([tomd, ritad(flyttad, 320)]));
  bilder = [];
  assert.deepEqual(under(grund.rita), [tomd]);
  grund.stang();
});

test('null ger bordets kamera och hela ytan tillbaka, och inget ritas efter stang', (t) => {
  const { grund, under } = starta(t);
  const bordets = under(grund.rita);
  assert.deepEqual(bordets.length, 1);

  const { ritare } = grund;
  const tackning = ritare.getClearAlpha();
  let last = 0;
  const las = () => (last++, [ANSIKTET, HANDERNA]);
  assert.equal(under(() => grund.narbilder(las)).length, 3);
  assert.equal(ritare.getClearAlpha(), tackning, 'nästa bild hade fått en genomskinlig bakgrund');
  assert.deepEqual(under(() => grund.narbilder(null)), bordets);
  assert.deepEqual([under(grund.rita), last], [bordets, 1]);

  under(() => grund.narbilder(las));
  assert.deepEqual([ritare.getScissorTest(), ritare.getViewport(new Vector4()).toArray()], [false, [0, 0, BREDD, HOJD]]);
  grund.stang();
  assert.deepEqual(under(grund.rita), []);
  assert.deepEqual(under(() => grund.narbilder(las)), []);
  assert.equal(last, 2);
});
