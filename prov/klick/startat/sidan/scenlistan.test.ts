// Webbläsarproven av varje scen och val i listan: node verktyg/prov.ts prov/klick
// En egen fil, eftersom varje nytt val på provsidan ger en start till. Filerna körs bredvid varandra.
// Koden i evaluate körs i sidan och får inte nå något utanför sig själv, mer än det som skickas in.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import type { Page } from 'playwright-core';
import type { Sidansprov } from '../../kontrakt.ts';
import { startaProvsida } from '../../provsida.ts';
import { SCENER } from '../../sida/lista.ts';
import { oppnaSida } from '../../webblasare.ts';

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
/**
 * Varje scen i listan, med varje svar på varje val. Det första svaret är förvalet, och det visar den första adressen.
 * Att länken till förvalet ger samma sak prövas utan webbläsare i provsida.test.ts bredvid provsida.ts.
 */
const ALLA = SCENER.flatMap(({ id: scen, val }) => [
  `${server.adress}/?scen=${scen}`,
  ...val.flatMap(({ id, svar }) => svar.slice(1).map((ett) => `${server.adress}/?scen=${scen}&${id}=${ett.id}`)),
]);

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
