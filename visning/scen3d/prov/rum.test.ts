// Rummet: åt vilket håll bilden ligger, hur den hämtas, och vilket val som gäller när bilder kommer sent eller är trasiga.
// Riktningen prövas med strålar från kameran, så att proven ser samma sida av klotet som spelaren.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import { kameraram } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { Color, Mesh, MeshBasicMaterial, Raycaster, Scene, Texture, Vector3 } from 'three';
import { skapaBakgrund } from '../bakgrund.ts';
import { LANGSTA_HAMTNING } from '../modell.ts';
import { hamtaRumsbild, laggRum, rumsbredd, type Rumsvisning } from '../rum.ts';
import { laggStudio } from '../studio.ts';
import { webb } from '../typer.ts';

const RUM: Rumsvisning = {
  slag: 'rum', bild: 'fil-1', telefonbild: null, horisont: 0, ljusstyrka: 1, oskarpa: 0, ljus: null, vridning: 0, speglad: false,
};
const STUDIO: Bakgrundsvisning = { slag: 'studio' };
const GRON: Bakgrundsvisning = { slag: 'farg', farg: GRONT };
const GRAD = Math.PI / 180;

function rummetI(scen: Scene): Mesh<never, MeshBasicMaterial> {
  const nat = scen.getObjectByName('rummet');
  assert.ok(nat instanceof Mesh && nat.material instanceof MeshBasicMaterial);
  return nat as unknown as Mesh<never, MeshBasicMaterial>;
}

/** Punkten i bilden, från övre vänstra hörnet, som syns så många grader till höger om och över rakt fram. */
function synlig(visning: Partial<Rumsvisning>, hoger: number, upp = 0): { u: number; v: number } {
  const scen = new Scene();
  laggRum(scen, new Texture(), { ...RUM, ...visning });
  scen.updateMatrixWorld(true);
  const [h, u] = [hoger * GRAD, upp * GRAD];
  const mot = new Vector3(Math.sin(h) * Math.cos(u), Math.sin(u), -Math.cos(h) * Math.cos(u));
  const traff = new Raycaster(new Vector3(...kameraram(MATT.kamera).lage), mot).intersectObject(rummetI(scen))[0];
  assert.ok(traff?.uv, 'Klotet syns inte inifrån.');
  return { u: traff.uv.x, v: traff.uv.y };
}

function nara({ u, v }: { u: number; v: number }, vantatU: number, vantatV: number, om: string): void {
  // En halv grad på varvet är knappt två punkter per tusen.
  assert.ok(Math.abs(u - vantatU) < 0.0014 && Math.abs(v - vantatV) < 0.0028, `${om}: ${u}, ${v} i stället för ${vantatU}, ${vantatV}`);
}

test('bildens mitt är rakt bakom dealern, och bildens höger är till höger', () => {
  nara(synlig({}, 0), 0.5, 0.5, 'mitten');
  nara(synlig({}, 90), 0.75, 0.5, 'höger');
  nara(synlig({}, 0, 30), 0.5, 1 / 3, 'uppåt');
});

test('plus vrider in det som är till höger, och speglingen kommer före vridningen', () => {
  nara(synlig({ vridning: 36 }, 0), 0.6, 0.5, 'vriden');
  nara(synlig({ vridning: -36 }, 0), 0.4, 0.5, 'vriden åt andra hållet');
  nara(synlig({ speglad: true }, 90), 0.25, 0.5, 'speglad');
  nara(synlig({ speglad: true, vridning: 36 }, 0), 0.4, 0.5, 'speglad och vriden');
});

test('horisonten höjs med så många grader, också i ett vridet rum', () => {
  for (const vridning of [0, 90]) {
    const u = 0.5 + vridning / 360;
    nara(synlig({ horisont: 10, vridning }, 0, 10), u, 0.5, 'höjd');
    nara(synlig({ horisont: -10, vridning }, 0, -10), u, 0.5, 'sänkt');
  }
});

test('bilden visas utan tonkurva, bakom allt och med sin ljusstyrka', () => {
  const scen = new Scene();
  laggRum(scen, new Texture(), { ...RUM, ljusstyrka: 0.55 });
  const { material, renderOrder } = rummetI(scen);
  assert.deepEqual([material.toneMapped, material.depthWrite, material.depthTest], [false, false, false]);
  assert.deepEqual(material.color.toArray(), [0.55, 0.55, 0.55]);
  assert.ok(renderOrder < 0);
});

test('mer oskärpa ger en mindre bild, som aldrig blir större än filen', () => {
  assert.equal(rumsbredd(4096, 0), 4096);
  assert.equal(rumsbredd(4096, 1), 4096);
  // Ett varv är 2π gånger brännvidden, alltså 8 107 av kamerabildens punkter.
  assert.equal(rumsbredd(4096, 6), 1351);
  assert.equal(rumsbredd(4096, 12), 676);
});

/** En webbläsare utan nät: svaret på hämtningen, och bilderna som packas upp. */
function webblasare(t: TestContext, svar: () => Promise<Response>, packaUpp?: () => never) {
  const oppna = new Set<string>();
  t.mock.method(globalThis, 'fetch', svar);
  const forra = webb.createImageBitmap;
  Object.assign(webb, {
    createImageBitmap(_: unknown, val?: { resizeWidth: number; resizeHeight: number }) {
      packaUpp?.();
      const [width, height] = val ? [val.resizeWidth, val.resizeHeight] : [4096, 2048];
      const namn = `${width}x${height}`;
      oppna.add(namn);
      return Promise.resolve({ width, height, close: () => oppna.delete(namn) });
    },
  });
  t.after(() => Object.assign(webb, { createImageBitmap: forra }));
  return oppna;
}

test('bilden görs mindre i webbläsaren, och den stora stängs', async (t) => {
  const oppna = webblasare(t, () => Promise.resolve(new Response('bild')));
  const { signal } = new AbortController();
  const bild = await hamtaRumsbild('/rum.jpg', 6, signal);
  assert.deepEqual([...oppna], ['1351x676']);
  assert.deepEqual([bild.flipY, bild.colorSpace], [false, 'srgb']);
  oppna.clear();
  await hamtaRumsbild('/rum.jpg', 0, signal);
  assert.deepEqual([...oppna], ['4096x2048']);
});

test('en bild som inte går att visa nekas med en mening', async (t) => {
  const { signal } = new AbortController();
  webblasare(t, () => Promise.reject(new TypeError('fetch failed')));
  await assert.rejects(hamtaRumsbild('/rum.jpg', 0, signal), { message: /gick inte att hämta. Kontrollera nätet/ });
  t.mock.restoreAll();
  webblasare(t, () => Promise.resolve(new Response('', { status: 404 })));
  await assert.rejects(hamtaRumsbild('/rum.jpg', 0, signal), { message: /Servern svarade 404/ });
  t.mock.restoreAll();
  webblasare(t, () => Promise.resolve(new Response('text')), () => { throw new Error('InvalidStateError'); });
  await assert.rejects(hamtaRumsbild('/rum.jpg', 0, signal), { message: 'Rummets bild är trasig.' });
});

test('en bild som hänger nekas när tiden är ute, och genast när valet avbryts', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  /** Som nätet när det hänger: inget händer förrän den som frågade avbryter. */
  const avbrott = (signal: AbortSignal | null | undefined) =>
    new Promise<never>((_, neka) => signal?.addEventListener('abort', () => neka(new DOMException('avbruten', 'AbortError'))));
  const hanger: Record<string, typeof fetch> = {
    'inget svar': (_, val) => avbrott(val?.signal),
    'svar utan innehåll': async (_, val) => new Response(new ReadableStream({ start: (strom) => void avbrott(val?.signal).catch((fel) => strom.error(fel)) })),
  };
  const vanta = (): Promise<void> => new Promise((klart) => setImmediate(klart));
  for (const [hur, svara] of Object.entries(hanger)) {
    const oppna = webblasare(t, svara as () => Promise<Response>);
    let svaret = 'väntar';
    const folj = (bild: Promise<unknown>): void => void bild.then(() => (svaret = 'klar'), (fel: Error) => (svaret = fel.message));
    folj(hamtaRumsbild('/rum.jpg', 0, new AbortController().signal));
    await vanta();
    t.mock.timers.tick(LANGSTA_HAMTNING - 1);
    await vanta();
    assert.equal(svaret, 'väntar', hur);
    t.mock.timers.tick(1);
    await vanta();
    assert.equal(svaret, 'Rummets bild tog för lång tid att hämta. Kontrollera nätet och försök igen.', hur);

    svaret = 'väntar';
    const valet = new AbortController();
    folj(hamtaRumsbild('/rum.jpg', 0, valet.signal));
    await vanta();
    valet.abort(new Error('Ett annat rum valdes.'));
    await vanta();
    assert.equal(svaret, 'Ett annat rum valdes.', hur);
    assert.deepEqual([...oppna], [], hur);
    t.mock.restoreAll();
  }
});

/** Bakgrunden med bilder som provet lämnar när det vill. `kvar` är bilderna som inte är lämnade tillbaka. */
function uppstallning() {
  const scen = new Scene();
  const studio = laggStudio(scen, 0);
  const kvar = new Set<string>();
  const vantar = new Map<string, { kom(): void; trasig(): void; avbryt: AbortSignal }>();
  const bakgrund = skapaBakgrund(scen, studio, (adress, _oskarpa, avbryt) =>
    new Promise((klart, nekat) => {
      const kom = (): void => {
        kvar.add(adress);
        const bild = new Texture({ close: () => kvar.delete(adress) } as never);
        bild.name = adress;
        klart(bild);
      };
      vantar.set(adress, { kom, trasig: () => nekat(new Error('Rummets bild är trasig.')), avbryt });
    }));
  const syns = (): string | null => {
    const rum = scen.getObjectByName('rummet') as Mesh<never, MeshBasicMaterial> | undefined;
    if (rum) return rum.material.map!.name;
    if (scen.getObjectByName('golv')!.visible) return 'studion';
    return scen.background instanceof Color ? `#${scen.background.getHexString()}` : null;
  };
  return { scen, studio, bakgrund, vantar, kvar, syns };
}

test('den förra bakgrunden ligger kvar medan rummets bild laddas', async () => {
  const { scen, bakgrund, vantar, syns } = uppstallning();
  await bakgrund.byt(STUDIO);
  const ett = bakgrund.byt(RUM, '/ett');
  assert.equal(syns(), 'studion');
  vantar.get('/ett')!.kom();
  assert.equal(await ett, true);
  assert.equal(syns(), '/ett');
  assert.equal(scen.getObjectByName('golv')!.visible, false);
  const tva = bakgrund.byt(RUM, '/tva');
  assert.equal(syns(), '/ett');
  vantar.get('/tva')!.kom();
  await tva;
  assert.equal(syns(), '/tva');
});

test('en sen bild ersätter aldrig ett senare val', async () => {
  const { bakgrund, vantar, kvar, syns } = uppstallning();
  const ett = bakgrund.byt(RUM, '/ett');
  const tva = bakgrund.byt(RUM, '/tva');
  assert.ok(vantar.get('/ett')!.avbryt.aborted, 'Hämtningen avbröts inte.');
  vantar.get('/tva')!.kom();
  await tva;
  vantar.get('/ett')!.kom();
  assert.equal(await ett, false);
  assert.equal(syns(), '/tva');
  assert.deepEqual([...kvar], ['/tva']);

  const tre = bakgrund.byt(RUM, '/tre');
  void bakgrund.byt(GRON);
  assert.equal(syns(), GRONT);
  vantar.get('/tre')!.kom();
  assert.equal(await tre, false);
  assert.equal(syns(), GRONT);
  assert.deepEqual([...kvar], []);
});

test('en trasig bild lämnar den förra kvar, och ett bortvalt rum klagar inte', async () => {
  const { bakgrund, vantar, syns } = uppstallning();
  const ett = bakgrund.byt(RUM, '/ett');
  vantar.get('/ett')!.kom();
  await ett;
  const trasigt = bakgrund.byt(RUM, '/trasig');
  vantar.get('/trasig')!.trasig();
  await assert.rejects(trasigt, { message: 'Rummets bild är trasig.' });
  assert.equal(syns(), '/ett');
  await assert.rejects(bakgrund.byt(RUM), { message: 'Rummets bild saknas. Välj ett annat rum.' });
  assert.equal(syns(), '/ett');

  const bortvalt = bakgrund.byt(RUM, '/bortvald');
  void bakgrund.byt(STUDIO);
  vantar.get('/bortvald')!.trasig();
  assert.equal(await bortvalt, false);
  assert.equal(syns(), 'studion');
});

test('en stängd scen lämnar allt minne, också när en bild var på väg', async () => {
  const { scen, studio, bakgrund, vantar, kvar } = uppstallning();
  const ett = bakgrund.byt(RUM, '/ett');
  vantar.get('/ett')!.kom();
  await ett;
  const { geometry, material } = rummetI(scen) as unknown as { geometry: Texture; material: MeshBasicMaterial };
  const slappta: string[] = [];
  geometry.addEventListener('dispose', () => slappta.push('nät'));
  material.addEventListener('dispose', () => slappta.push('yta'));
  material.map!.addEventListener('dispose', () => slappta.push('bild'));
  const tva = bakgrund.byt(RUM, '/tva');
  bakgrund.slapp();
  studio.slapp();
  vantar.get('/tva')!.kom();
  assert.equal(await tva, false);
  assert.deepEqual(slappta.sort(), ['bild', 'nät', 'yta']);
  assert.deepEqual([...kvar], []);
  assert.equal(scen.children.length, 0);
});
