// Hjälpen till klickprovet av den grå studion i ../studion/gra-studion.test.ts, och till några andra: väntar på scenen, läser bilden och går med tangentbordet.
// Filen har inga egna prov.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';

export const GRA_STUDION = '/studio/4-gra-studio';
/** Raden som visas när ett värde i länken inte går att använda. */
export const OKANT = 'Något i länken finns inte. Du ser det vanliga i stället.';

/** Bordet ritas av processorn, och maskinen kan göra annat samtidigt. */
const LANGST = 60_000;
/** Så mycket får en ruta i bilden skilja när det är samma scen, och så mycket måste någon ruta skilja när den är en annan. */
const SAMMA = 1;
const ANNAN = 30;

const duken = (sida: Page): Locator => sida.locator('canvas[data-scen]');

/** Väntar tills scenen är klar och just den bakgrunden syns. */
export async function vantaPaScenen(sida: Page, bakgrund: string): Promise<void> {
  const lage = async (): Promise<string> => `${await duken(sida).getAttribute('data-scen')} med ${await duken(sida).getAttribute('data-bakgrund')}`;
  await sida.locator(`canvas[data-scen="klar"][data-bakgrund="${bakgrund}"], canvas[data-scen="fel"]`).waitFor({ timeout: LANGST })
    .catch(async () => assert.fail(`Scenen blev inte klar med ${bakgrund}. Den är ${await lage()}.`));
  assert.equal(await lage(), `klar med ${bakgrund}`);
}

type Yta = {
  width: number;
  height: number;
  getContext(vad: string, val?: object): { drawImage(...allt: unknown[]): void; getImageData(...matt: number[]): { data: Iterable<number> } };
};

/** Körs innan sidan öppnas. Webbläsaren tömmer annars ytan när bilden är visad, och då finns inget att läsa. */
export const sparaBilden = (sida: Page): Promise<unknown> =>
  sida.addInitScript(() => {
    const { prototype } = (globalThis as unknown as { HTMLCanvasElement: { prototype: Yta } }).HTMLCanvasElement;
    const { getContext } = prototype;
    prototype.getContext = function (this: Yta, vad, val) {
      return getContext.call(this, vad, vad.startsWith('webgl') ? { ...val, preserveDrawingBuffer: true } : val);
    };
  });

/** Ytans egen bild som medelfärgen i 48 gånger 27 rutor. */
export const bilden = (sida: Page): Promise<readonly number[]> =>
  sida.evaluate(() => {
    const { document } = globalThis as unknown as { document: { createElement(vad: 'canvas'): Yta; querySelector(vad: string): Yta } };
    const liten = document.createElement('canvas');
    [liten.width, liten.height] = [48, 27];
    const penna = liten.getContext('2d');
    Object.assign(penna, { imageSmoothingQuality: 'high' });
    penna.drawImage(document.querySelector('canvas[data-scen]'), 0, 0, 48, 27);
    return [...penna.getImageData(0, 0, 48, 27).data];
  });

const skillnad = (a: readonly number[], b: readonly number[]): number => Math.max(...a.map((varde, plats) => Math.abs(varde - b[plats]!)));

/** Väntar tills bilden är en annan än den förra, och ger den nya. */
export async function nyBild(sida: Page, forra: readonly number[], vad: string): Promise<readonly number[]> {
  const sist = Date.now() + LANGST / 2;
  let storst = 0;
  while (Date.now() < sist) {
    const nu = await bilden(sida);
    storst = skillnad(nu, forra);
    if (storst >= ANNAN) return nu;
    await sida.waitForTimeout(250);
  }
  return assert.fail(`${vad}: bilden ändrades inte. Den största skillnaden är ${storst}.`);
}

export const sammaBild = (nu: readonly number[], vantad: readonly number[], vad: string): void =>
  assert.ok(skillnad(nu, vantad) <= SAMMA, `${vad}: bilden skiljer sig med ${skillnad(nu, vantad)}`);

/** Går med Tab tills det som söks har fokus, som den som inte använder mus. */
export async function tabbaTill(sida: Page, mal: Locator, vad: string): Promise<void> {
  for (let steg = 0; steg < 80; steg++) {
    if (await mal.evaluate((en) => en === en.ownerDocument.activeElement)) return;
    await sida.keyboard.press('Tab');
  }
  assert.fail(`${vad} går inte att nå med Tab.`);
}

/** Öppnar en av raderna med val bredvid scenen: Dealer, Bakgrund, Bord eller Sko och slask. En är öppen i taget. */
export async function oppnaRaden(sida: Page, namn: string): Promise<void> {
  const raden = sida.getByRole('main').getByRole('button', { name: namn, exact: true });
  if ((await raden.getAttribute('aria-expanded')) === 'true') return;
  await tabbaTill(sida, raden, namn);
  await sida.keyboard.press('Enter');
  await raden.and(sida.locator('[aria-expanded="true"]')).waitFor();
}

/** Det valda i en grupp av radioknappar, efter gruppens namn. */
export const valdI = (sida: Page, grupp: string): Locator => sida.getByRole('group', { name: grupp }).getByRole('radio', { checked: true });

/** Valen i adressen. */
export const valen = (sida: Page): Record<string, string> => Object.fromEntries(new URL(sida.url()).searchParams);
