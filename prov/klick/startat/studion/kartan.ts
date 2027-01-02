// Stegen på studions steg 3, till dealern.test.ts: kartan över klippen, med tangentbord och på en smal skärm. Filen har inga egna prov.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { STUDION } from '../../startprogram/matris.ts';
import { tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';

export const KARTSTEGET = `${STUDION}/3-rorelser`;
const RUTAN = 'ge-kort.p2.h1.k3';
/** Ett hål i listan som en runda klarar sig utan. */
const HALET = 'vanta-vid-skon';

type Tal = { finns: number; av: number };
const talen = (en: Locator): Promise<Tal[]> =>
  en.evaluateAll((alla) => alla.map((ett) => ({ finns: Number(ett.getAttribute('data-finns')), av: Number(ett.getAttribute('data-av')) })));

/** Överst står alltid summan av stadierna, i siffror och i text. */
async function provaSumman(sida: Page): Promise<Tal> {
  const [hela] = await talen(sida.locator('[data-summan]'));
  const stadierna = await talen(sida.locator('[data-stadium]'));
  const summan = stadierna.reduce((sum, { finns, av }) => ({ finns: sum.finns + finns, av: sum.av + av }), { finns: 0, av: 0 });
  assert.deepEqual(hela, summan);
  assert.ok(summan.finns > 0 && summan.finns <= summan.av, `${summan.finns} av ${summan.av}`);
  assert.ok((await sida.locator('[data-summan]').innerText()).startsWith(`${summan.finns} av ${summan.av}`));
  return summan;
}

const harFokus = (en: Locator): Promise<boolean> => en.evaluate((ett) => ett === ett.ownerDocument.activeElement);
/** Fokus flyttas i nästa bildruta, så provet frågar tills det är framme. */
async function vantaPaFokus(sida: Page, en: Locator, vad: string): Promise<void> {
  for (let forsok = 0; forsok < 100; forsok++) {
    if (await harFokus(en)) return;
    await sida.waitForTimeout(50);
  }
  assert.fail(`${vad} fick inte fokus.`);
}

/** Kräver en inloggad utvecklare. */
export async function provaKartan(sida: Page, adress: string): Promise<void> {
  const skrivande: string[] = [];
  sida.on('request', (fraga) => {
    if (!['GET', 'HEAD'].includes(fraga.method())) skrivande.push(`${fraga.method()} ${new URL(fraga.url()).pathname}`);
  });
  await sida.goto(`${adress}${KARTSTEGET}`);
  const stadiet = (id: string): Locator => sida.locator(`[data-stadium="${id}"]`);
  const klippkortet = (id: string): Locator => sida.locator(`[data-vald="${id}"]`);

  // Servern ritar hela kartan, så knapparna syns innan sidans kod är igång. Trycket upprepas tills det tar.
  for (let forsok = 0; (await stadiet('vila').getAttribute('aria-pressed')) !== 'true'; forsok++) {
    assert.ok(forsok < 100, 'Kartan svarar inte på ett tryck.');
    await stadiet('vila').click();
    await sida.waitForTimeout(50);
  }
  assert.equal(await klippkortet('').count(), 1);
  const kravs = await provaSumman(sida);

  // Bara tangentbordet: till Giv, in i rutnätet, två steg åt höger och ett ner.
  await tabbaTill(sida, stadiet('giv'), 'Giv');
  await sida.keyboard.press('Enter');
  await sida.locator('[data-stadium="giv"][aria-pressed="true"]').waitFor();
  const natet = sida.getByRole('main').locator('table');
  const [giv] = await talen(stadiet('giv'));
  const rutorna = await sida.getByRole('main').locator('[data-ruta]').evaluateAll((alla) => alla.map((en) => en.getAttribute('data-lage')));
  assert.deepEqual(giv, { finns: rutorna.filter((lage) => lage === 'finns').length, av: rutorna.length });
  await tabbaTill(sida, natet.locator('[data-ruta][tabindex="0"]'), 'Rutnätet');
  for (const tangent of ['ArrowRight', 'ArrowRight', 'ArrowDown']) await sida.keyboard.press(tangent);
  const rutan = natet.locator(`[data-ruta="${RUTAN}"]`);
  assert.ok(await harFokus(rutan));
  await sida.keyboard.press('Enter');
  await klippkortet(RUTAN).getByRole('heading', { name: 'Kort 3 till plats 2', exact: true }).waitFor();
  assert.equal(await rutan.getAttribute('aria-pressed'), 'true');
  // Utan utskrift av raden: den har ankarna ur listan.
  assert.equal(await klippkortet(RUTAN).getByText(/^GIV [\w.]+-P2H1C3-[\w.]+$/).count(), 1);

  // Hand 3 krävs inte och syns först under Allt. Hand 1 är vald. På nivå 1 har också de andra händerna hål i given, och då säger
  // Bara det som saknas det, fast deras rutor inte syns.
  await sida.getByRole('radio', { name: 'Allt', exact: true }).check();
  const valjNiva = async (namn: string): Promise<void> => {
    await sida.getByRole('combobox', { name: 'Nivå' }).click();
    await sida.getByRole('option', { name: namn, exact: true }).click();
  };
  await valjNiva('Upp till nivå 1');
  const baraSaknas = sida.getByRole('button', { name: 'Bara det som saknas', exact: true });
  await baraSaknas.click();
  await sida.getByText(/^Det saknas klipp på hand .*3/).waitFor();
  await baraSaknas.click();
  await valjNiva('Alla nivåer');

  // Ett hål som inte krävs syns också först under Allt, och säger varför det är ett hål.
  await stadiet('redo').click();
  const halet = sida.getByRole('main').locator(`[data-ruta="${HALET}"][data-lage="saknas"]`);
  assert.equal(await halet.getAttribute('aria-label'), 'Vänta vid skon, saknas');
  await halet.click();
  await klippkortet(HALET).getByText('Klippet saknas, men en runda går att spela ändå.').waitFor();
  assert.ok((await provaSumman(sida)).av > kravs.av);
  await stadiet('giv').click();
  await sida.getByRole('radio', { name: 'Hand 3', exact: true }).check();

  // Smal skärm: klippkortet ligger under kartan. Fokus går dit, och Till kartan går tillbaka till rutan.
  await sida.setViewportSize({ width: 320, height: 700 });
  assert.deepEqual(await brister(sida), []);
  const nasta = natet.locator('[data-ruta*=".h3."][aria-pressed="false"]').first();
  const nastaId = (await nasta.getAttribute('data-ruta'))!;
  await nasta.click();
  await vantaPaFokus(sida, klippkortet(nastaId), 'Klippkortet');
  await klippkortet(nastaId).getByRole('button', { name: 'Till kartan' }).click();
  await vantaPaFokus(sida, sida.locator(`[data-ruta="${nastaId}"]`), 'Rutan');
  assert.deepEqual(await brister(sida), []);
  assert.deepEqual(skrivande, []);
}

type Oppna = (vag: string, cookie?: string) => Promise<{ utfall: string; html: string }>;

/** Utloggad och ett bolags konto får inloggningen, och inget av kartan följer med i svaret. */
export async function provaKartansGrans(oppna: Oppna, bolagets: string): Promise<void> {
  for (const [vem, cookie] of [['utloggad', ''], ['bolagets konto', bolagets]] as const) {
    const { utfall, html } = await oppna(KARTSTEGET, cookie);
    assert.equal(utfall, `307 /logga-in?${new URLSearchParams({ till: KARTSTEGET })}`, vem);
    assert.ok(!html.includes('data-ruta') && !html.includes('ge-kort'), `${vem}: svaret bär en ruta`);
  }
}
