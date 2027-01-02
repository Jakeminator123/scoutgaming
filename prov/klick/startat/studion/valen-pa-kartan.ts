// Stegen på valen: ett korts klipp på kartan i steg 3, det man skriver på ett hål där, och samma val under Rundan i steg 4. Dockans steg,
// till studion.test.ts, går med bara tangentbordet. Filmklippets, till dealern.test.ts, går efter handen med film. Filen har inga egna prov.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { DOCKFILER } from '../../startprogram/filerna.ts';
import { PROVKORTET } from '../../startprogram/provklipp.ts';
import { tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { HANDEN } from './hel-hand.ts';
import { KARTSTEGET } from './kartan.ts';
import { oppnaEnkel } from './klicka-kort.ts';

const { handling, plats, hand, kort } = PROVKORTET;
const RUTAN = `${handling}.p${plats}.h${hand}.k${kort}`;
/** Ett hål hos dockan, som bara syns när allt visas. Det finns i Redo, som är en rad med knappar. */
const HALET = 'vanta-vid-skon';
const KORTETS_RAD = new RegExp(`^Kort ${kort} till plats ${plats}`);

/**
 * Ett filmklipp som är godkänt av misstag går att underkänna under Mer, och sedan godkänna igen. Kräver en inloggad utvecklare och
 * filmdealern ur film-hand.ts, med sitt enda klipp som variant på samma kort som provklippen. Lämnar det så.
 */
export async function provaFilmklippet(sida: Page, adress: string, dealern: string): Promise<void> {
  const innehall = sida.getByRole('main');
  const klippet = (lage: string): Locator => innehall.locator(`[data-klipp="Klipp 1"][data-klipplage="${lage}"]`);
  await sida.goto(`${adress}${KARTSTEGET}`);
  await innehall.getByRole('link', { name: dealern, exact: true }).click();
  await sida.waitForURL((nu) => nu.searchParams.has('dealer'));
  // Servern ritar kartan, så trycket upprepas tills sidans kod är igång.
  for (let forsok = 0; (await innehall.locator('[data-vald]').getAttribute('data-vald')) !== RUTAN; forsok++) {
    assert.ok(forsok < 100, 'Kartan svarar inte på ett tryck.');
    await innehall.locator(`[data-ruta="${RUTAN}"]`).click();
    await sida.waitForTimeout(50);
  }
  await klippet('variant').waitFor();
  await innehall.locator('summary').filter({ hasText: 'Mer' }).click();
  await innehall.getByRole('button', { name: 'Underkänn Klipp 1', exact: true }).click();
  await klippet('underkant').getByRole('button', { name: 'Godkänn', exact: true }).click();
  await klippet('variant').waitFor();
}

/** Det som stegen på dockans klipp delar, på en sida: trycken med tangentbordet och klippens lägen. */
function medTangenterna(sida: Page) {
  const innehall = sida.getByRole('main');
  const tryck = async (mal: Locator, vad: string): Promise<void> => {
    await tabbaTill(sida, mal, vad);
    await sida.keyboard.press('Enter');
  };
  /** Med Shift+Tab, till det som står före. Framåt hade gått runt hela sidan. */
  const tryckFore = async (mal: Locator, vad: string): Promise<void> => {
    for (let steg = 0; !(await mal.evaluate((en) => en === en.ownerDocument.activeElement)); steg++) {
      assert.ok(steg < 40, `${vad} går inte att nå med Shift+Tab.`);
      await sida.keyboard.press('Shift+Tab');
    }
    await sida.keyboard.press('Enter');
  };
  const klippet = (nr: number): Locator => innehall.locator(`[data-klipp="Klipp ${nr}"]`);
  const knappen = (nr: number, namn: string): Locator => klippet(nr).getByRole('button', { name: namn, exact: true });
  /** Fokus sätts strax efter att raden har ritats, så provet väntar på det. */
  const vantaPaFokus = (en: Locator, vad: string): Promise<void> =>
    en.and(sida.locator(':focus')).waitFor().catch(async () => assert.fail(`${vad}: fokus är på ${await sida.evaluate('document.activeElement.textContent.slice(0, 40)')}.`));
  /** Lägena på kortets klipp, i ordning. Under ett försök är det ena `sparar`, så väntan räcker också när svaret dröjer. */
  const vantaPa = async (...lagen: readonly string[]): Promise<void> => {
    for (const [i, lage] of lagen.entries()) {
      await klippet(i + 1).and(innehall.locator(`[data-klipplage="${lage}"]`)).waitFor()
        .catch(async () => assert.fail(`Klipp ${i + 1} är ${await klippet(i + 1).getAttribute('data-klipplage')}, inte ${lage}.`));
    }
    assert.equal(await innehall.locator('[data-klipp]').count(), lagen.length);
  };
  return { innehall, tryck, tryckFore, knappen, vantaPaFokus, vantaPa };
}

/**
 * Steg 3. Kräver en inloggad utvecklare, startinnehållet och provklippen, som ingen har granskat. `fel` är det som har stått i konsolen.
 * Lämnar det andra klippet som förval och listans som variant, till provaRundansVal, och en text på hålet.
 */
export async function provaValen(sida: Page, adress: string, fel: () => readonly string[]): Promise<void> {
  const { innehall, tryck, tryckFore, knappen, vantaPaFokus, vantaPa } = medTangenterna(sida);

  /** Kortets ruta, ett steg ned från den första. Servern ritar kartan, så det första trycket upprepas tills sidans kod är igång. */
  const oppnaRutan = async (): Promise<void> => {
    await tabbaTill(sida, innehall.locator('table [data-ruta][tabindex="0"]'), 'Rutnätet');
    for (let forsok = 0; (await innehall.locator('[data-vald]').getAttribute('data-vald')) === ''; forsok++) {
      assert.ok(forsok < 100, 'Kartan svarar inte på ett tryck.');
      await sida.keyboard.press('Enter');
      await sida.waitForTimeout(50);
    }
    await sida.keyboard.press('ArrowDown');
    await sida.keyboard.press('Enter');
    await innehall.locator(`[data-vald="${RUTAN}"]`).waitFor();
  };

  // Dockan är förvald.
  await sida.goto(`${adress}${KARTSTEGET}`);
  await oppnaRutan();
  await vantaPa('forval', 'nytt', 'nytt');

  // Godkänt blir variant, för listans är förval. Klippet hade inget val förut, så det finns inget att ångra till.
  await tryck(knappen(2, 'Godkänn'), 'Godkänn');
  await vantaPa('forval', 'variant', 'nytt');
  assert.equal(await innehall.getByRole('button', { name: 'Ångra', exact: true }).count(), 0, 'Ångra efter Godkänn har inget att gå tillbaka till');
  // Utan nät står sidan kvar med raden om det. Samma tryck igen går när nätet är tillbaka.
  await sida.context().setOffline(true);
  await tryckFore(knappen(2, 'Förval'), 'Förval utan nät');
  await innehall.getByText('Vi fick inget svar, så raden här kan vara gammal.').waitFor();
  await vantaPa('forval', 'variant', 'nytt');
  await sida.context().setOffline(false);
  // Ett nytt förval gör listans till variant, och Ångra tar tillbaka det som valdes bort.
  await sida.keyboard.press('Enter');
  await vantaPa('variant', 'forval', 'nytt');
  await tryckFore(knappen(1, 'Välj bort'), 'Välj bort');
  await vantaPa('bortvald', 'forval', 'nytt');
  await tryck(knappen(1, 'Ångra'), 'Ångra');
  await vantaPa('variant', 'forval', 'nytt');
  // Ångra försvinner med trycket, och fokus går till valet som gäller.
  await vantaPaFokus(knappen(1, 'Variant'), 'Ångra');
  for (const width of [390, 320]) {
    await sida.setViewportSize({ width, height: 844 });
    assert.deepEqual(await brister(sida), [], `kartan i ${width} punkter`);
  }

  // Ett hål går att skriva på. Laddas sidan om medan man skriver står texten kvar och blir sparad. Annars sparas den när fältet lämnas.
  const text = innehall.getByRole('textbox', { name: 'Så här gör dealern', exact: true });
  const oppnaHalet = async (): Promise<void> => {
    const redo = innehall.locator('[data-stadium="redo"]');
    await tabbaTill(sida, redo, 'Redo');
    for (let forsok = 0; (await redo.getAttribute('aria-pressed')) !== 'true'; forsok++) {
      assert.ok(forsok < 100, 'Kartan svarar inte på ett tryck.');
      await sida.keyboard.press('Enter');
      await sida.waitForTimeout(50);
    }
    await tabbaTill(sida, innehall.getByRole('radio', { name: 'Det som krävs', exact: true }), 'Det som krävs');
    await sida.keyboard.press('ArrowRight');
    await tryck(innehall.locator(`[data-ruta="${HALET}"][data-lage="saknas"]`), 'Hålet');
    // På en smal skärm tar klippkortet fokus strax efter trycket. Skriver man innan dess hamnar texten ingenstans.
    await vantaPaFokus(innehall.locator(`[data-vald="${HALET}"]`), 'Klippkortet');
    await tabbaTill(sida, text, 'Så här gör dealern');
  };
  await sida.reload();
  await oppnaHalet();
  await sida.keyboard.type('Ser på spelaren');
  await sida.reload();
  await oppnaHalet();
  assert.equal(await text.inputValue(), 'Ser på spelaren');
  await innehall.getByRole('button', { name: 'Ångra', exact: true }).waitFor();
  const svaret = sida.waitForResponse((svar) => svar.request().method() === 'PUT');
  await sida.keyboard.press('End');
  await sida.keyboard.type(' och ler');
  await sida.keyboard.press('Tab');
  assert.equal((await svaret).status(), 200);

  // Trycket utan nät ger ett fel. Inget annat har gått fel.
  assert.deepEqual(fel().filter((rad) => !rad.includes('ERR_INTERNET_DISCONNECTED')), []);
}

/** Steg 4. Kräver en inloggad utvecklare och klippen som provaValen lämnar dem. Lämnar dockans kort utan förval. */
export async function provaRundansVal(sida: Page, adress: string, fel: () => readonly string[]): Promise<void> {
  const { innehall, tryck, tryckFore, knappen, vantaPaFokus, vantaPa } = medTangenterna(sida);
  /** Ur en rullista. Fokus flyttas strax efter trycket, så provet väntar på nästa namn. Annars går det förbi det rätta. */
  const valj = async (lista: string, namn: string): Promise<void> => {
    await tryck(innehall.getByRole('combobox', { name: lista }), lista);
    const medFokus = sida.locator('[role="option"]:focus');
    for (let nu = await medFokus.innerText(); nu !== namn; nu = await medFokus.innerText()) {
      await sida.keyboard.press('ArrowDown');
      await medFokus.and(sida.getByRole('option', { name: nu, exact: true })).waitFor({ state: 'detached' });
    }
    await sida.keyboard.press('Enter');
  };

  // I 390 punkter: handen delas till det första stoppet, och kortets rad under Rundan har samma val.
  await oppnaEnkel(sida, adress);
  assert.ok(!(await sida.content()).includes('kallor'), 'det som bara servern ska läsa följde med till sidan');
  await tryckFore(innehall.getByRole('button', { name: 'Visa mer', exact: true }), 'Visa mer');
  await valj('Välj hand', HANDEN.namn);
  await innehall.getByText(`Vald hand: ${HANDEN.namn}.`).waitFor();
  await tryck(innehall.getByRole('button', { name: 'Stega', exact: true }), 'Stega');
  const stoppet = innehall.locator(`[data-hand="vantar"][data-steg="1"][data-kort="${HANDEN.kort}"]`);
  const raden = innehall.getByRole('listitem').getByRole('button', { name: KORTETS_RAD });
  // Given lägger alla sina rader när den börjar spelas, och bara de nyaste syns.
  await tryck(innehall.getByRole('button', { name: 'Nästa steg', exact: true }), 'Nästa steg');
  await tryck(innehall.getByRole('button', { name: /^Visa alla \d+ rader$/ }), 'Visa alla');
  await tryckFore(raden, 'Kortets rad');
  await stoppet.waitFor();
  await vantaPa('variant', 'forval', 'nytt');
  const lanken = innehall.getByRole('link', { name: 'Godkänn på kartan', exact: true });
  assert.match((await lanken.getAttribute('href'))!, new RegExp(`^${KARTSTEGET}\\?dealer=[0-9a-f-]{36}$`));

  // Ett val här läser om sidan. Handen står kvar där den var, och raden är öppen. Nu är inget klipp förval, och rutan i Korten säger det.
  const iKorten = innehall.locator(`[data-ruta="${RUTAN}"]`);
  assert.equal(await iKorten.getAttribute('data-lage'), 'finns');
  await tryck(knappen(2, 'Variant'), 'Variant');
  await vantaPa('variant', 'variant', 'nytt');
  await vantaPaFokus(knappen(2, 'Variant'), 'Variant under Rundan');
  assert.deepEqual([await stoppet.count(), await raden.getAttribute('aria-expanded')], [1, 'true'], 'handen eller raden började om');
  assert.equal(await iKorten.getAttribute('data-lage'), 'saknas', 'Korten visar listans lista, inte dealerns val');
  assert.deepEqual(await brister(sida), [], 'Rundan i 390 punkter');
  // Provdockan har bara en del av rörelserna, och varje 404 är en av dem. Inget annat har gått fel.
  assert.deepEqual(fel().filter((rad) => !(rad.includes(DOCKFILER) && /\b404\b/.test(rad))), []);
}
