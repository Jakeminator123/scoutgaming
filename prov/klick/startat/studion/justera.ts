// Stegen till dealern.test.ts: läget Justera på kartan i steg 3, med provdockan och bara tangentbordet. Filen har inga egna prov.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { KARTSTEGET } from './kartan.ts';

const GIVEN = 'ge-kort.p4.h1.k1';
/** Provdockan har varken rörelsen eller dess spår. */
const UTAN_SPAR = 'dra-kort';
/** Dockan och bordet ritas av processorn, och maskinen kan göra annat samtidigt. */
const LANGST = 60_000;

const harFokus = (en: Locator): Promise<boolean> => en.evaluate((ett) => ett === ett.ownerDocument.activeElement);

/** Trycker tills det som väntas har hänt. Sidan svarar inte innan dess kod är igång, och inget här beror på en viss tid. */
async function tryckTills(sida: Page, tangent: string, hant: () => Promise<boolean>, vad: string): Promise<void> {
  for (let forsok = 0; !(await hant()); forsok++) {
    assert.ok(forsok < 100, vad);
    await sida.keyboard.press(tangent);
    await sida.waitForTimeout(50);
  }
}

/** Kräver en inloggad utvecklare. */
export async function provaJustera(sida: Page, adress: string): Promise<void> {
  const fragor: string[] = [];
  sida.on('request', (fraga) => fragor.push(`${fraga.method()} ${new URL(fraga.url()).pathname}`));
  await sida.goto(`${adress}${KARTSTEGET}`);
  const klippkortet = sida.locator(`[data-vald="${GIVEN}"]`);
  const laget = klippkortet.locator('[data-justera]');
  const knappen = (namn: string): Locator => klippkortet.getByRole('button', { name: namn, exact: true });
  const raden = laget.locator('output');

  const rutan = sida.locator(`[data-ruta="${GIVEN}"]`);
  await tabbaTill(sida, sida.getByRole('main').locator('table [data-ruta][tabindex="0"]'), 'Rutnätet');
  await tryckTills(sida, 'ArrowDown', () => harFokus(rutan), 'Pilen ner kom aldrig till plats 4.');
  await tryckTills(sida, 'Enter', async () => (await klippkortet.count()) > 0, 'Kartan svarar inte på Enter.');

  // Knappen ligger under Mer, som är hopfällt.
  const mer = klippkortet.locator('details > summary');
  assert.equal(await knappen('Justera').isVisible(), false);
  await tabbaTill(sida, mer, 'Mer');
  await sida.keyboard.press('Enter');
  await tabbaTill(sida, knappen('Justera'), 'Justera');
  await sida.keyboard.press('Enter');
  await klippkortet.locator('[data-justera="klar"], [data-justera="saknas"], [data-justera="fel"]').waitFor({ timeout: LANGST });
  assert.equal(await laget.getAttribute('data-justera'), 'klar');
  assert.ok(await harFokus(laget.getByRole('heading', { name: 'Justera' })), 'Rubriken fick inte fokus när läget öppnades.');
  assert.equal(await raden.innerText(), 'Inget är ändrat.');
  await laget.getByText(/^Inget sparas\./).waitFor();
  assert.ok(await knappen('Spara som ny variant Kommer').isDisabled());

  // I början är händerna låsta. Knappen går till närmaste tid där en av dem är fri, och flyttar fokus till den.
  const handen = laget.locator('[data-handtag="R"]');
  const last = async (): Promise<boolean> => (await handen.getAttribute('aria-disabled')) === 'true';
  await tabbaTill(sida, laget.getByRole('slider'), 'Tidslinjen');
  await tryckTills(sida, 'Home', last, 'Högra handen är fri i den första rutan.');
  await laget.getByText('Händerna är låsta här, så att kort och skarvar stämmer.', { exact: true }).waitFor();
  await tryckTills(sida, 'Shift+Tab', () => harFokus(knappen('Till närmaste fria tid')), 'Knappen till en fri tid går inte att nå med Tab.');
  await tryckTills(sida, 'Enter', async () => !(await last()), 'Knappen gick inte till en tid där handen är fri.');
  assert.ok(await harFokus(handen), 'Fokus gick inte till handen.');
  await sida.keyboard.press('ArrowUp');
  await laget.getByText(/^Handen flyttades \d+(,\d)?( av \d+(,\d)?)? cm\.$/).waitFor();
  const blev = Number(/\d+(,\d)?/.exec(await raden.innerText())![0].replace(',', '.'));
  assert.ok(blev > 0, `Handen flyttades ${blev} cm.`);
  assert.ok(await harFokus(handen), 'Handen tappade fokus.');

  await tabbaTill(sida, knappen('Ångra'), 'Ångra');
  await sida.keyboard.press('Enter');
  await laget.getByText('Inget är ändrat.', { exact: true }).waitFor();
  assert.ok(await harFokus(knappen('Ångra')), 'Ångra tappade fokus.');

  // På en telefon går det bara att titta.
  const { width, height } = sida.viewportSize()!;
  await sida.setViewportSize({ width: 390, height: 844 });
  await laget.getByText('Öppna på en dator', { exact: true }).waitFor();
  const synliga = await laget.getByRole('button').filter({ visible: true }).allInnerTexts();
  assert.deepEqual([synliga, await laget.getByRole('slider').count()], [['Spela', 'Jämför med förut', 'Klar'], 0]);
  assert.deepEqual(await brister(sida), []);
  await sida.setViewportSize({ width, height });

  await tabbaTill(sida, knappen('Klar'), 'Klar');
  await sida.keyboard.press('Enter');
  await laget.waitFor({ state: 'detached' });
  // Mer är öppen, annars hade fokus inte kunnat stå där.
  assert.ok(await harFokus(knappen('Justera')), 'Fokus kom inte tillbaka till Justera.');
  // Utan spår finns inget att räkna ur. Då går läget inte att öppna.
  await sida.locator(`[data-ruta="${UTAN_SPAR}"]`).click();
  const utanSpar = sida.locator(`[data-vald="${UTAN_SPAR}"]`);
  await utanSpar.locator('details > summary').click();
  assert.ok(await utanSpar.getByRole('button', { name: 'Justera Kommer', exact: true }).isDisabled());

  // Bara sidan och dess filer: inget sparas, och läget har ingen egen rutt.
  assert.deepEqual(fragor.filter((fraga) => !fraga.startsWith('GET ') || fraga.includes('/api/')), []);
}
