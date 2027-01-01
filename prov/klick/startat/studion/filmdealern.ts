// Stegen för en ny filmdealer, till studion.test.ts: från studions steg 1 till listan i steg 4, med bara tangentbordet. Inga egna
// prov. Stegen väntar på text och val, aldrig på scenen i steg 4.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { GRA_STUDION, tabbaTill, valdI, valen } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { INPUTSTEGET } from './personerna.ts';

/** Aldrig en verklig persons namn. */
const NAMN = 'Provdealer A';

/** Kräver en inloggad utvecklare. */
export async function provaFilmdealern(sida: Page, adress: string): Promise<void> {
  const adresser: string[] = [];
  const skickat: string[] = [];
  sida.on('request', (fraga) => {
    adresser.push(decodeURIComponent(fraga.url()));
    if (fraga.method() === 'POST') skickat.push(new URL(fraga.url()).pathname);
  });
  const innehall = sida.getByRole('main');
  const tryck = async (...tangenter: string[]): Promise<void> => {
    for (const tangent of tangenter) await sida.keyboard.press(tangent);
  };
  /** Rutan och listan flyttar fokus strax efter att de har öppnats eller stängts. Kommer det aldrig faller provet på tiden. */
  const harFokus = (en: Locator): Promise<void> => en.and(sida.locator(':focus')).waitFor();
  const felfri = async (vad: string): Promise<void> => {
    for (const width of [320, 390]) {
      await sida.setViewportSize({ width, height: 844 });
      assert.deepEqual(await brister(sida), [], `${vad} i ${width}`);
    }
  };

  await sida.goto(`${adress}${INPUTSTEGET}`);
  const knappen = innehall.getByRole('button', { name: 'Ny filmdealer' });
  await knappen.and(sida.locator(':enabled')).waitFor();
  await tabbaTill(sida, knappen, 'Ny filmdealer');
  await tryck('Enter');
  const rutan = sida.getByRole('dialog', { name: 'Ny filmdealer' });
  const falt = rutan.getByLabel('Namn');
  await harFokus(falt);
  await rutan.getByText('Namnet syns för spelarna. Skriv inte en verklig persons namn.').waitFor();
  assert.equal(await falt.getAttribute('name'), null);
  // Ett tomt namn sparar inget, och fokus stannar i fältet.
  await tryck('Enter');
  await rutan.getByText('Skriv ett namn på högst 120 tecken.').waitFor();
  await harFokus(falt);
  assert.deepEqual(skickat, []);
  await felfri('rutan');

  // Svaret hålls tills båda trycken är gjorda. Annars hade det andra kunnat öppna rutan igen på en snabb dator.
  const bada = Promise.withResolvers<void>();
  await sida.route('**/studio/api/dealrar', async (fraga) => {
    await bada.promise;
    await fraga.continue();
  });
  await sida.keyboard.type(NAMN);
  await tryck('Enter', 'Enter');
  bada.resolve();
  await innehall.getByText('Filmdealern är sparad. Den har inga klipp än.').waitFor();
  await rutan.waitFor({ state: 'detached' });
  await harFokus(knappen);
  assert.deepEqual(skickat, ['/studio/api/dealrar']);
  await felfri('raden');

  await tabbaTill(sida, innehall.getByRole('link', { name: 'Visa i Grå studio' }), 'Visa i Grå studio');
  await tryck('Enter');
  await sida.waitForURL((nu) => nu.pathname === GRA_STUDION);
  const { dealer, ...resten } = valen(sida);
  assert.match(dealer ?? '', /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.deepEqual(resten, {});
  const listan = innehall.getByRole('combobox', { name: 'Filmdealer' });
  /** Slaget är Film, och listan visar valet. Listan ritar valets namn först när sidans kod är igång, så sedan svarar den på tangenterna. */
  const visar = async (namn: string): Promise<void> => {
    await valdI(sida, 'Välj dealer').and(sida.getByRole('radio', { name: 'Film', exact: true })).waitFor();
    await listan.filter({ hasText: namn }).waitFor();
  };
  await visar(NAMN);
  await innehall.getByText(/^Dealerns klipp visas här senare\./).waitFor();
  await felfri('steg 4');

  // Upp till raden utan dealer och tillbaka. Adressen följer valet.
  for (const [pilen, namn, valt] of [['ArrowUp', 'Ingen, bara egna klipp', 'film'], ['ArrowDown', NAMN, dealer!]] as const) {
    await tabbaTill(sida, listan, 'Filmdealer');
    await tryck('Enter');
    await harFokus(sida.getByRole('option', { selected: true }));
    await tryck(pilen);
    await harFokus(sida.getByRole('option', { name: namn, exact: true }));
    await tryck('Enter');
    await sida.waitForURL((nu) => nu.searchParams.get('dealer') === valt);
    await visar(namn);
  }

  await sida.reload();
  await visar(NAMN);
  assert.equal(valen(sida).dealer, dealer);
  assert.deepEqual(adresser.filter((en) => en.includes('Provdealer')), []);
  assert.ok(!sida.url().includes('Provdealer'));
}
