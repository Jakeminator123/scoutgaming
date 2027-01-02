// Stegen på flytten av ett klipp i steg 3, till studion.test.ts: dra med musen, dra med fingret, Flytta till … med bara tangentbordet,
// och Ångra efter varje. Filen har inga egna prov.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { PROVKORTET } from '../../startprogram/provklipp.ts';
import { tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { KARTSTEGET } from './kartan.ts';

const { handling, plats, hand, kort } = PROVKORTET;
const RUTAN = `${handling}.p${plats}.h${hand}.k${kort}`;
/** Det enda andra kortet där provklippet passar: vägen hem för samma kort. Det krävs inte, och står i ett annat stadium. */
const HEM = `hand-hem.p${plats}.h${hand}.k${kort}`;
const HEMS_NAMN = `Hem från kort ${kort} på plats ${plats}`;
/** Samma plats i rutnätet, för en annan plats vid bordet. Där passar klippet inte. */
const GRANNEN = `${handling}.p${plats + 1}.h${hand}.k${kort}`;
const GRANNENS_NAMN = `Kort ${kort} till plats ${plats + 1}`;

type Punkt = { readonly x: number; readonly y: number };
const mitten = async (en: Locator): Promise<Punkt> => {
  await en.scrollIntoViewIfNeeded();
  const ruta = await en.boundingBox();
  assert.ok(ruta, 'Det som ska dras syns inte.');
  return { x: ruta.x + ruta.width / 2, y: ruta.y + ruta.height / 2 };
};

/**
 * Kräver en inloggad utvecklare och klippen som provaRundansVal lämnar dem: listans och det andra som variant, och det tredje nytt.
 * Lämnar dem så, på samma kort. `fel` är det som har stått i konsolen.
 */
export async function provaFlytten(sida: Page, adress: string, fel: () => readonly string[]): Promise<void> {
  const innehall = sida.getByRole('main');
  const skickat: string[] = [];
  sida.on('response', (svar) => {
    if (svar.request().method() === 'PUT') skickat.push(`${new URL(svar.url()).pathname} ${svar.status()}`);
  });
  const klippet = (nr: number): Locator => innehall.locator(`[data-klipp="Klipp ${nr}"]`);
  const handtaget = innehall.locator('[data-klipplage="variant"][data-klipp="Klipp 2"] [data-handtag]');
  const lyftraden = sida.locator('[data-lyftrad]');
  const vald = (id: string): Locator => innehall.locator(`[data-vald="${id}"]`);
  /** Klippet är ensamt på sitt nya kort, och heter därför Klipp 1 där. Kartan har följt med dit. */
  const framme = async (): Promise<void> => {
    await vald(HEM).locator('[data-klipp="Klipp 1"][data-klipplage="forval"]').waitFor();
    await vald(HEM).getByText('Klippet ligger nu på det här kortet.').waitFor();
  };
  /** Allt är som före flytten, och kartan är tillbaka på kortet. */
  const hemma = async (): Promise<void> => {
    await vald(RUTAN).waitFor();
    for (const [nr, lage] of ['variant', 'variant', 'nytt'].entries()) await klippet(nr + 1).and(innehall.locator(`[data-klipplage="${lage}"]`)).waitFor();
  };

  await sida.setViewportSize({ width: 1280, height: 900 });
  await sida.goto(`${adress}${KARTSTEGET}`);
  // Servern ritar kartan, så trycket upprepas tills sidans kod är igång.
  for (let forsok = 0; (await innehall.locator('[data-vald]').getAttribute('data-vald')) !== RUTAN; forsok++) {
    assert.ok(forsok < 100, 'Kartan svarar inte på ett tryck.');
    await innehall.locator(`[data-ruta="${RUTAN}"]`).click();
    await sida.waitForTimeout(50);
  }
  await hemma();

  // Med musen. Kortet som passar syns inte på kartan, för det krävs inte, så raden som följer med säger det och har det.
  const lyft = async (): Promise<void> => {
    const fran = await mitten(handtaget);
    await sida.mouse.move(fran.x, fran.y);
    await sida.mouse.down();
    await sida.mouse.move(fran.x - 30, fran.y + 10, { steps: 4 });
    await lyftraden.getByText('Klipp 2: ett kort passar och lyser.').waitFor();
  };
  const dra = async (till: Locator): Promise<void> => {
    const mal = await mitten(till);
    await sida.mouse.move(mal.x, mal.y, { steps: 6 });
  };
  await lyft();
  await lyftraden.getByText('Det syns inte på kartan nu. Släpp klippet här:').waitFor();
  assert.deepEqual([await innehall.locator('[data-ruta][data-passar="ja"]').count(), (await innehall.locator('[data-ruta][data-passar="nej"]').count()) > 0], [0, true]);
  // Ett kort som inte passar: klippet ligger kvar, och raden säger varför. Inget skickas.
  await dra(innehall.locator(`[data-ruta="${GRANNEN}"]`));
  await lyftraden.getByText(`Passar inte på ${GRANNENS_NAMN}, för det hör till en annan plats eller ett annat kort.`).waitFor();
  await sida.mouse.up();
  await klippet(2).getByText(`Klippet passar inte på ${GRANNENS_NAMN}, för det hör till en annan plats eller ett annat kort. Inget är ändrat.`).waitFor();
  // Escape släpper klippet där det låg, och släppet efteråt gör inget.
  await lyft();
  await sida.keyboard.press('Escape');
  await lyftraden.waitFor({ state: 'detached' });
  await sida.mouse.up();
  assert.deepEqual([skickat, await innehall.locator('[data-ruta][data-passar]').count()], [[], 0]);
  // På kortet som passar. Kartan byter till stadiet där det ligger, och fokus står på klippet.
  await lyft();
  await dra(lyftraden.locator(`[data-slapp="${HEM}"]`));
  await lyftraden.getByText(`Släpp för att lägga klippet på ${HEMS_NAMN}. Klippet blir förval där.`).waitFor();
  await sida.mouse.up();
  await framme();
  await innehall.locator('[data-stadium="tillbaka"][aria-pressed="true"]').waitFor();
  await vald(HEM).locator('[data-klipp="Klipp 1"]:focus-within').waitFor();
  await vald(HEM).getByRole('button', { name: 'Ångra', exact: true }).click();
  await hemma();

  // Med fingret, som Chrome själv gör pekhändelser av. Kartan visar allt nu, men kortet står i ett annat stadium.
  const chrome = await sida.context().newCDPSession(sida);
  const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', punkter: readonly Punkt[]): Promise<unknown> =>
    chrome.send('Input.dispatchTouchEvent', { type, touchPoints: punkter.map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) })) });
  const fran = await mitten(handtaget);
  await finger('touchStart', [fran]);
  await finger('touchMove', [{ x: fran.x - 12, y: fran.y + 12 }]);
  await finger('touchMove', [{ x: fran.x - 30, y: fran.y + 30 }]);
  await lyftraden.waitFor();
  const slapp = await mitten(lyftraden.locator(`[data-slapp="${HEM}"]`));
  await finger('touchMove', [{ x: (fran.x + slapp.x) / 2, y: (fran.y + slapp.y) / 2 }]);
  await finger('touchMove', [slapp]);
  await lyftraden.getByText(`Släpp för att lägga klippet på ${HEMS_NAMN}.`, { exact: false }).waitFor();
  await finger('touchEnd', []);
  await chrome.detach();
  await framme();
  await vald(HEM).getByRole('button', { name: 'Ångra', exact: true }).click();
  await hemma();

  // Med bara tangentbordet, i 390 punkter: handtaget öppnar listan under Mer, och kortet där gör samma sak som släppet.
  await sida.setViewportSize({ width: 390, height: 844 });
  // Efter Ångra står fokus på klippets val, och handtaget är ett par steg bakåt. Ett varv framåt genom hela sidan hade tagit sekunder.
  await klippet(2).locator(':focus').waitFor();
  for (let steg = 0; !(await handtaget.evaluate((en) => en === en.ownerDocument.activeElement)); steg++) {
    assert.ok(steg < 6, 'Handtaget går inte att nå med Skift och Tab.');
    await sida.keyboard.press('Shift+Tab');
  }
  await sida.keyboard.press('Enter');
  const listan = innehall.getByRole('button', { name: 'Flytta Klipp 2 …', exact: true });
  await listan.and(sida.locator('[aria-expanded="true"]:focus')).waitFor();
  await innehall.getByText('Klippet blir förval där. Syns inte på kartan nu.').waitFor();
  await innehall.getByText(/^\d+ andra kort passar inte\.$/).waitFor();
  assert.deepEqual(await brister(sida), [], 'Flytta till … i 390 punkter');
  await tabbaTill(sida, innehall.locator(`[data-flyttmal="${HEM}"]`), HEMS_NAMN);
  await sida.keyboard.press('Enter');
  await framme();
  await tabbaTill(sida, vald(HEM).getByRole('button', { name: 'Ångra', exact: true }), 'Ångra');
  await sida.keyboard.press('Enter');
  await hemma();

  // Tre flyttar och tre Ångra, och inget annat: varje släpp som inte passade, och Escape, skickade ingenting.
  assert.deepEqual(skickat, Array.from({ length: 6 }, () => '/studio/api/klippval 200'));
  assert.deepEqual(fel(), []);
}
