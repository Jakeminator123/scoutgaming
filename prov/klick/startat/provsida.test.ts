// Webbläsarproven av provsidan: node verktyg/prov.ts prov/klick
// Koden i evaluate körs i sidan och får inte nå något utanför sig själv, mer än det som skickas in.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import type { Page } from 'playwright-core';
import type { Sidansprov } from '../kontrakt.ts';
import { PROVSPAR, type Punkt } from '../provdocka/index.ts';
import { startaProvsida } from '../provsida.ts';
import { SCENER } from '../sida/lista.ts';
import { oppnaSida } from '../webblasare.ts';

type Sidan = { provsida: Sidansprov };

const server = await startaProvsida();
after(() => server.stang());

/** Öppnar sidan och stänger den efter provet, också när provet faller. */
async function oppna(t: TestContext, adress: string, val?: { bredd: number; hojd: number }): Promise<{ sida: Page; fel: readonly string[] }> {
  const { sida, fel, stang } = await oppnaSida(adress, val);
  t.after(stang);
  return { sida, fel };
}

/** Väntar tills sidan har startat scenen eller gett upp, och svarar med läget och felet som står på sidan. */
async function laget(sida: Page): Promise<{ lage: string | null; text: string }> {
  await sida.waitForSelector('body[data-lage="klar"], body[data-lage="fel"]');
  return { lage: await sida.getAttribute('body', 'data-lage'), text: await sida.innerText('#fel') };
}

const rorelsen = (id: string): string => `${server.adress}/?scen=provdockan&rorelse=${id}`;
/** Varje scen i listan, med varje svar på varje val. En scen utan val ger en adress. */
const ALLA = SCENER.flatMap(({ id: scen, val }) => [
  `${server.adress}/?scen=${scen}`,
  ...val.flatMap(({ id, svar }) => svar.map((ett) => `${server.adress}/?scen=${scen}&${id}=${ett.id}`)),
]);
const avstand = (a: Punkt, b: Punkt): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('handlederna följer spåret i första, mittersta och sista rutan av varje rörelse', async (t) => {
  const { sida, fel } = await oppna(t, 'about:blank');
  let langst = 0;
  for (const spar of Object.values(PROVSPAR)) {
    await sida.goto(rorelsen(spar.id));
    assert.equal((await laget(sida)).lage, 'klar', fel.join('\n'));
    const sista = spar.rutor.length - 1;
    const rutor = [0, Math.floor(sista / 2), sista];
    const svar = await sida.evaluate(async (valda) => {
      const scen = await (globalThis as unknown as Sidan).provsida.klar;
      const lagen = valda.map((ruta) => {
        scen.stall(ruta);
        return { hoger: scen.punkt('RightHand'), vanster: scen.punkt('LeftHand') };
      });
      return { antal: scen.rutor, lagen };
    }, rutor);
    assert.equal(svar.antal, spar.rutor.length, spar.id);
    for (const [i, ruta] of rutor.entries()) {
      for (const sidan of ['hoger', 'vanster'] as const) {
        const ratt = spar.rutor[ruta]![sidan].handled;
        const mm = avstand(svar.lagen[i]![sidan], ratt) * 1000;
        assert.ok(mm < 0.1, `${spar.id}, ruta ${ruta}, ${sidan}: handleden är ${mm.toFixed(2)} mm från spåret.`);
        langst = Math.max(langst, avstand(ratt, spar.rutor[0]![sidan].handled));
      }
    }
  }
  // Utan rörelse i facit hade en docka som står stilla också gått igenom.
  assert.ok(langst > 0.05, `Handlederna rör sig bara ${langst} m i rutorna som prövas.`);
});

test('rörelsen spelas av sig själv, men bilden står still för den som har valt mindre rörelse', async (t) => {
  const { sida } = await oppna(t, 'about:blank');
  /** Hur långt vänster handled hinner som längst från första läget. Slutar mäta när den har rört sig 1 cm. */
  const vagen = async (millisekunder: number): Promise<number> => {
    await sida.goto(rorelsen('ge-kort'));
    assert.equal((await laget(sida)).lage, 'klar');
    return sida.evaluate(async (tid) => {
      const scen = await (globalThis as unknown as Sidan).provsida.klar;
      const start = scen.punkt('LeftHand');
      const slut = performance.now() + tid;
      let langst = 0;
      while (langst < 0.01 && performance.now() < slut) {
        await new Promise((klar) => setTimeout(klar, 50));
        const nu = scen.punkt('LeftHand');
        langst = Math.max(langst, Math.hypot(nu[0] - start[0], nu[1] - start[1], nu[2] - start[2]));
      }
      return langst;
    }, millisekunder);
  };
  assert.ok((await vagen(10_000)) >= 0.01, 'Dockan står still.');
  assert.equal(await sida.isVisible('.stilla'), false);

  await sida.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await vagen(1500), 0);
  assert.ok(await sida.isVisible('.stilla'), 'Sidan säger inte varför bilden står still.');
});

test('kortet syns på filten från släppet och rörelsen ut', async (t) => {
  const { sida } = await oppna(t, rorelsen('ge-kort'));
  assert.equal((await laget(sida)).lage, 'klar');
  const { slapp, rutor } = PROVSPAR['ge-kort'];
  const farger = await sida.evaluate(async (valda) => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    return valda.map((ruta) => {
      scen.stall(ruta);
      // Kortets mitt i bilden. Flyttas kameran kan punkten behöva flyttas.
      return Math.min(...scen.farg(0.55, 0.69));
    });
  }, [0, slapp!, rutor.length - 1]);
  const [fore, vidSlappet, sist] = farger;
  assert.ok(fore! < 100 && vidSlappet! > 200 && sist! > 200, `Den mörkaste av de tre färgerna: ${farger}`);
});

test('filten, dockan och bakgrunden har var sin färg', async (t) => {
  const { sida } = await oppna(t, rorelsen('vila'));
  assert.equal((await laget(sida)).lage, 'klar');
  const farger = await sida.evaluate(async () => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    scen.stall(0);
    // Hörnet uppe till vänster, dockans bröst och filten framför dockan. Flyttas kameran kan punkterna behöva flyttas.
    return { bakgrunden: scen.farg(0.05, 0.05), dockan: scen.farg(0.5, 0.35), filten: scen.farg(0.3, 0.75) };
  });
  const { bakgrunden, dockan, filten } = farger;
  for (const [a, b] of [[bakgrunden, dockan], [bakgrunden, filten], [dockan, filten]] as const) {
    const skillnad = a.reduce((summa, varde, i) => summa + Math.abs(varde - b[i]!), 0);
    assert.ok(skillnad > 25, JSON.stringify(farger));
  }
  assert.ok(filten[1] > filten[0] && filten[1] > filten[2], `Filten är inte grön: ${filten}`);
});

test('en ändrad fönsterstorlek gäller från nästa ruta', async (t) => {
  const { sida, fel } = await oppna(t, rorelsen('vila'), { bredd: 390, hojd: 844 });
  assert.equal((await laget(sida)).lage, 'klar', fel.join('\n'));
  /** Ritytans bildpunkter efter en ritad ruta, och de som dess plats på sidan kräver. */
  const matt = (): Promise<{ ritad: number[]; ratt: number[] }> =>
    sida.evaluate(async () => {
      type Yta = { width: number; height: number; clientWidth: number; clientHeight: number };
      const { document, devicePixelRatio, provsida } = globalThis as unknown as Sidan & {
        devicePixelRatio: number;
        document: { getElementById(id: string): Yta };
      };
      (await provsida.klar).stall(0);
      const yta = document.getElementById('yta');
      const tathet = Math.min(devicePixelRatio, 2);
      return { ritad: [yta.width, yta.height], ratt: [Math.floor(yta.clientWidth * tathet), Math.floor(yta.clientHeight * tathet)] };
    });
  const smal = await matt();
  assert.deepEqual(smal.ritad, smal.ratt);
  await sida.setViewportSize({ width: 1280, height: 800 });
  const bred = await matt();
  assert.deepEqual(bred.ritad, bred.ratt);
  assert.ok(bred.ritad[0]! > smal.ritad[0]!, `Ritytan är lika bred som före: ${bred.ritad}`);
});

test('en trasig 3D-fil ger ett fel i klartext på sidan', async (t) => {
  const { sida } = await oppna(t, 'about:blank');
  let bytta = 0;
  await sida.route('**/provdocka.glb', (fraga) => {
    bytta += 1;
    return fraga.fulfill({ contentType: 'model/gltf-binary', body: 'det här är ingen 3D-fil' });
  });
  await sida.goto(rorelsen('vila'));
  const { lage, text } = await laget(sida);
  assert.equal(bytta, 1);
  assert.equal(lage, 'fel');
  assert.match(text, /^3D-filen för dockan är trasig\./);
  assert.ok(await sida.isVisible('#fel'));
  // En yta som redan har en ritare för 3D svarar null på 2d.
  const ledig = await sida.evaluate(() => {
    const { document } = globalThis as unknown as { document: { getElementById(id: string): { getContext(slag: string): object | null } } };
    return document.getElementById('yta').getContext('2d') !== null;
  });
  assert.ok(ledig, 'Ritaren är startad fast filen inte gick att läsa.');
});

test('ett fel medan scenen laddas står kvar när scenen är klar', async (t) => {
  const { sida } = await oppna(t, 'about:blank');
  await sida.route('**/provdocka.glb', async (fraga) => {
    await sida.evaluate(() => void setTimeout(() => { throw new Error('Fel under laddningen.'); }));
    await sida.waitForSelector('body[data-lage="fel"]');
    await fraga.continue();
  });
  await sida.goto(rorelsen('vila'));
  await sida.evaluate(async () => void (await (globalThis as unknown as Sidan).provsida.klar));
  assert.deepEqual(await laget(sida), { lage: 'fel', text: 'Fel under laddningen.' });
});

test('tar webbläsaren tillbaka grafiken säger sidan det', async (t) => {
  const { sida } = await oppna(t, rorelsen('vila'));
  assert.equal((await laget(sida)).lage, 'klar');
  await sida.evaluate(() => {
    type Yta = { getContext(slag: 'webgl2'): { getExtension(namn: string): { loseContext(): void } } };
    const { document } = globalThis as unknown as { document: { getElementById(id: string): Yta } };
    document.getElementById('yta').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
  });
  await sida.waitForSelector('body[data-lage="fel"]');
  assert.deepEqual(await laget(sida), { lage: 'fel', text: 'Bilden försvann. Ladda om sidan.' });
});

test('varje scen lämnar tillbaka allt den tar och går att starta igen', async (t) => {
  const { sida, fel } = await oppna(t, 'about:blank');
  for (const { id } of SCENER) {
    await sida.goto(`${server.adress}/?scen=${id}`);
    assert.equal((await laget(sida)).lage, 'klar', fel.join('\n'));
    const svar = await sida.evaluate(async () => {
      const { provsida } = globalThis as unknown as Sidan;
      const forsta = await provsida.klar;
      forsta.stall(0);
      const matt = [{ minne: forsta.minne(), farg: forsta.farg(0.5, 0.35) }];
      forsta.stang();
      const efter = [forsta.minne()];
      const andra = await provsida.starta();
      andra.stall(0);
      matt.push({ minne: andra.minne(), farg: andra.farg(0.5, 0.35) });
      andra.stang();
      efter.push(andra.minne());
      return { matt, efter };
    });
    assert.ok(svar.matt[0]!.minne > 0, id);
    assert.deepEqual(svar.matt[1], svar.matt[0], `${id}: den andra starten ser inte ut som den första`);
    assert.deepEqual(svar.efter, [0, 0], `${id}: något ligger kvar i grafikminnet`);
  }
  assert.deepEqual(fel, []);
});

test('varje scen och val i listan startar, med tom konsol och utan att rulla i sidled på 390 punkter', async (t) => {
  const { sida, fel } = await oppna(t, 'about:blank', { bredd: 390, hojd: 844 });
  for (const adress of [...ALLA, rorelsen('finns-inte')]) {
    await sida.goto(adress);
    assert.equal((await laget(sida)).lage, 'klar', fel.join('\n'));
    const matt = await sida.evaluate(async () => {
      type Del = { tagName: string; scrollWidth: number; getBoundingClientRect(): { left: number; right: number } };
      const { document, innerWidth, provsida } = globalThis as unknown as Sidan & {
        innerWidth: number;
        document: { documentElement: Del; querySelectorAll(vad: string): Iterable<Del> };
      };
      (await provsida.klar).stall(0);
      const utanfor = [...document.querySelectorAll('body *')].filter((del) => {
        const { left, right } = del.getBoundingClientRect();
        return left < 0 || right > innerWidth;
      });
      return { fonster: innerWidth, sidan: document.documentElement.scrollWidth, utanfor: utanfor.map((del) => del.tagName) };
    });
    assert.deepEqual(matt, { fonster: 390, sidan: 390, utanfor: [] }, adress);
  }
  assert.deepEqual(fel, []);
});

test('på en dator syns hela scenen utan att rulla, och den står kvar när valen rullas', async (t) => {
  const { sida } = await oppna(t, 'about:blank', { bredd: 1280, hojd: 800 });
  // Bara sidans form prövas, så scenerna behöver inte starta.
  await sida.route('**/kod.js', (fraga) => fraga.fulfill({ contentType: 'text/javascript', body: '' }));
  for (const { id } of SCENER) {
    await sida.goto(`${server.adress}/?scen=${id}`);
    const lagen = await sida.evaluate(() => {
      type Fonster = { scrollTo(x: number, y: number): void; document: { querySelector(vad: string): { getBoundingClientRect(): { top: number; bottom: number } } } };
      const fonster = globalThis as unknown as Fonster;
      return [0, 10_000].map((y) => {
        fonster.scrollTo(0, y);
        const { top, bottom } = fonster.document.querySelector('.scen').getBoundingClientRect();
        return { top, bottom };
      });
    });
    for (const { top, bottom } of lagen) assert.ok(top >= 0 && bottom <= 800, `${id}: scenen går från ${top} till ${bottom} i ett fönster på 800 punkter`);
  }
});
