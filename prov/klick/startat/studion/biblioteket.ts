// Stegen i Dina dealrar, till gra-studion.test.ts: från menyn till listan, rutan som är låst av ett spel, ur listan och tillbaka,
// och raderingen, med bara tangentbordet och i två flikar. Inga egna prov. Stegen väntar på text och fokus, aldrig på en tid.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { STUDION } from '../../startprogram/matris.ts';
import { tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';

const LISTAN = `${STUDION}/bibliotek/dealrar`;
/** Ur startinnehållet. Scenen ur lagg-ut.ts har den, och Scouts spel visar scenen. */
const STANDARD = 'Standarddealern';
const SCENEN = 'Provscen A';
/** Ur laggInDealern i film-hand.ts: två filer, och ingen scen. */
const FILMDEALERN = 'Provdealer med klipp';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-/i;

/** Listan i en flik: korten, knapparna, rutan och raden om vad som hände. */
function dealrarna(sida: Page) {
  const innehall = sida.getByRole('main');
  const rutan = sida.getByRole('alertdialog');
  const harFokus = (en: Locator): Promise<void> => en.and(sida.locator(':focus')).waitFor();
  const tryck = async (mal: Locator, vad: string): Promise<void> => {
    await mal.and(sida.locator(':enabled')).waitFor();
    await tabbaTill(sida, mal, vad);
    await sida.keyboard.press('Enter');
  };
  const knapp = (gor: string, namn: string): Locator => innehall.getByRole('button', { name: `${gor} ${namn}`, exact: true });
  return {
    innehall, rutan, harFokus, tryck, knapp,
    avbryt: rutan.getByRole('button', { name: 'Avbryt', exact: true }),
    forGott: rutan.getByRole('button', { name: 'Radera för gott', exact: true }),
    kortet: (lista: string, namn: string): Locator => innehall.getByRole('list', { name: lista, exact: true }).getByRole('listitem')
      .filter({ has: sida.getByRole('heading', { name: namn, exact: true }) }),
    /** Kortet flyttar eller försvinner, och fokus följer med till raden som säger det. */
    beskedet: async (text: string): Promise<void> => {
      const raden = sida.locator('output:focus').filter({ hasText: text });
      await raden.waitFor();
      assert.equal(await raden.innerText(), text);
    },
    oppnaRutan: async (namn: string): Promise<void> => {
      await tryck(knapp('Radera dealern', namn), `Radera dealern för ${namn}`);
      await rutan.getByRole('heading', { name: `Radera ${namn}?`, exact: true }).waitFor();
    },
    smalt: async (vad: string): Promise<void> => {
      const { width, height } = sida.viewportSize()!;
      for (const bredd of [390, 320]) {
        await sida.setViewportSize({ width: bredd, height: 844 });
        assert.deepEqual(await brister(sida), [], `${vad} i ${bredd} punkter`);
      }
      await sida.setViewportSize({ width, height });
    },
    /** En enda rad, utan dealerns namn, tills filerna är borta. */
    raderas: async (): Promise<void> => {
      const rader = innehall.getByRole('list', { name: 'Raderas', exact: true }).getByRole('listitem');
      await rader.getByText('0 av 2 filer är borta.', { exact: true }).waitFor();
      assert.equal(await rader.count(), 1);
      assert.match(await rader.innerText(), /^Raderad filmdealer\s/);
    },
  };
}

/** Kräver en inloggad utvecklare, filmdealern ur film-hand.ts och scenen som lagg-ut.ts lade ut. Filmdealern är raderad efteråt. */
export async function provaDealrarna(sida: Page, adress: string): Promise<void> {
  const adresser: string[] = [];
  const skickat: string[] = [];
  const fel: string[] = [];
  const folj = (flik: Page): void => void flik.on('request', (fraga) => {
    adresser.push(decodeURIComponent(fraga.url()));
    if (fraga.method() === 'POST') skickat.push(new URL(fraga.url()).pathname.replace(/[0-9a-f-]{36}/, '…'));
  });
  folj(sida);
  const ett = dealrarna(sida);

  await sida.goto(`${adress}${STUDION}`);
  const lanken = sida.getByRole('banner').getByRole('link', { name: 'Dina dealrar', exact: true });
  await tabbaTill(sida, lanken, 'Dina dealrar');
  await sida.keyboard.press('Enter');
  await sida.waitForURL(`${adress}${LISTAN}`);
  await ett.kortet('Dealrar', FILMDEALERN).getByText('Filmdealer. Används inte.', { exact: true }).waitFor();

  // Ett spel visar Standarddealern: rutan säger vilket och vilken scen, och knappen är låst. Avbryt lämnar tillbaka fokus.
  await ett.oppnaRutan(STANDARD);
  await ett.rutan.getByText('Dealern går inte att radera, för den finns i utlagda scener.', { exact: true }).waitFor();
  const iRutan = (lista: string): Promise<string[]> => ett.rutan.getByRole('list', { name: lista, exact: true }).getByRole('listitem').allInnerTexts();
  assert.deepEqual([await iRutan('Spel'), await iRutan('Scener')], [[`${SCENEN}, Scout`], [SCENEN]]);
  assert.ok(await ett.forGott.isDisabled());
  await ett.smalt('rutan med låst knapp');
  await ett.harFokus(ett.avbryt);
  await sida.keyboard.press('Enter');
  await ett.rutan.waitFor({ state: 'detached' });
  await ett.harFokus(ett.knapp('Radera dealern', STANDARD));

  // Ingen scen har filmdealern, så Ta ur listan frågar inte.
  await ett.tryck(ett.knapp('Ta ur listan', FILMDEALERN), 'Ta ur listan');
  await ett.beskedet(`${FILMDEALERN} är ur listan.`);
  await ett.kortet('Ur listan', FILMDEALERN).getByText('Går inte att välja i nya spel.').waitFor();
  await ett.smalt('en dealer ur listan');
  await ett.tryck(ett.knapp('Ta tillbaka', FILMDEALERN), 'Ta tillbaka');
  await ett.beskedet(`${FILMDEALERN} är tillbaka.`);
  await ett.kortet('Dealrar', FILMDEALERN).waitFor();
  assert.deepEqual(skickat.splice(0), ['/studio/api/dealrar/…/lage', '/studio/api/dealrar/…/lage']);

  // En flik till, med kortet som det är före raderingen.
  const flik = await sida.context().newPage();
  flik.setDefaultTimeout(30_000);
  flik.on('pageerror', (handelse) => fel.push(handelse.message));
  folj(flik);
  const tva = dealrarna(flik);
  await flik.goto(`${adress}${LISTAN}`);
  await tva.kortet('Dealrar', FILMDEALERN).waitFor();

  // Dubbelt Enter är ett tryck. Svaret hålls tills båda är gjorda.
  const bada = Promise.withResolvers<void>();
  await sida.route('**/studio/api/dealrar/*/radera', async (fraga) => {
    await bada.promise;
    await fraga.continue();
  });
  await ett.oppnaRutan(FILMDEALERN);
  await ett.harFokus(ett.avbryt);
  await ett.rutan.getByText('Det går inte att ångra.', { exact: true }).waitFor();
  await ett.smalt('bekräftelsen');
  await ett.tryck(ett.forGott, 'Radera för gott');
  await sida.keyboard.press('Enter');
  bada.resolve();
  await ett.beskedet(`${FILMDEALERN} är raderad. 2 filer tas bort inom ett par dygn.`);
  assert.deepEqual(skickat.splice(0), ['/studio/api/dealrar/…/radera']);
  await ett.raderas();
  await ett.smalt('efter raderingen');
  await sida.reload();
  await ett.raderas();
  assert.doesNotMatch(await ett.innehall.innerText(), new RegExp(`${FILMDEALERN}|${UUID.source}`, 'i'));

  // Den andra fliken har kvar kortet. Samma tryck där ger samma läge, och inga filer till.
  await tva.oppnaRutan(FILMDEALERN);
  await tva.tryck(tva.forGott, 'Radera för gott');
  await tva.beskedet(`${FILMDEALERN} är raderad.`);
  assert.equal(await tva.kortet('Dealrar', FILMDEALERN).count(), 0);
  await tva.raderas();
  await flik.close();

  assert.deepEqual(fel, []);
  assert.deepEqual([sida.url(), adresser.filter((en) => /Provdealer|Provscen|Standarddealern/i.test(en))], [`${adress}${LISTAN}`, []]);
}
