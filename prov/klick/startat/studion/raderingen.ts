// Raderingen av en person på studions steg 1, till studion.test.ts: rutan, namnet, förloppet och kortet efteråt. Inga egna prov.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { brister } from '../sidan/lobbyn.ts';
import { INPUTSTEGET } from './personerna.ts';

/** Aldrig en verklig persons namn. Den ena raderas, och den andra finns kvar efteråt. */
const RADERAS = 'Provperson R';
const BLIR_KVAR = 'Provperson K';
/** Dealerworkern vilar upp till 15 sekunder mellan två frågor till kön, och kortet frågar var tredje. */
const LANGSTA_VANTAN = 45_000;

/** Kräver en inloggad utvecklare. Svaret är millisekunderna från trycket tills kortet är Raderad. */
export async function provaRaderingen(sida: Page, adress: string): Promise<number> {
  const adresser: string[] = [];
  const skickat: string[] = [];
  sida.on('request', (fraga) => {
    adresser.push(decodeURIComponent(fraga.url()));
    if (fraga.method() === 'POST') skickat.push(new URL(fraga.url()).pathname.replace(/[0-9a-f-]{36}/, '…'));
  });
  await sida.goto(`${adress}${INPUTSTEGET}`);
  const korten = sida.getByRole('main').getByRole('list', { name: 'Personer' }).getByRole('listitem');
  const kortet = (namn: string) => korten.filter({ has: sida.getByRole('heading', { name: namn, exact: true }) });
  const raderade = await kortet('Raderad person').count();
  for (const namn of [RADERAS, BLIR_KVAR]) {
    await sida.getByRole('button', { name: 'Ny person' }).click();
    await sida.getByRole('dialog').getByLabel('Namn').fill(namn);
    await sida.getByRole('dialog').getByRole('button', { name: 'Spara' }).click();
    await kortet(namn).waitFor();
  }
  const rutan = sida.getByRole('alertdialog');
  // Rutan flyttar fokus strax efter att den har öppnats eller stängts. Kommer det aldrig faller provet på tiden.
  const harFokus = (en: Locator): Promise<void> => en.and(sida.locator(':focus')).waitFor();
  const forGott = rutan.getByRole('button', { name: 'Radera för gott' });
  const falt = rutan.getByLabel('Skriv personens namn');

  // Tidigt och med dubbelklick, så att dealerworkern hinner vila medan resten prövas.
  await kortet(RADERAS).getByRole('button', { name: 'Radera allt om personen' }).click();
  for (const rad of ['Personen har inga filer.', 'Personen har ingen dealer.', 'Inget spel pausas.', 'Inget spel byter namn.', 'Det går inte att ångra.']) {
    await rutan.getByText(rad, { exact: true }).waitFor();
  }
  assert.ok(await forGott.isDisabled());
  await falt.fill(RADERAS);
  await forGott.dblclick();
  const tryckt = performance.now();
  await kortet(RADERAS).or(kortet('Raderad person').nth(raderade)).getByText(/^Allt om personen (?:ska bort|är borttaget)\./).waitFor();
  assert.equal(await rutan.count(), 0);

  // Samma ruta på ett annat kort. Ett annat namn låser knappen, och Enter raderar inget.
  await sida.setViewportSize({ width: 320, height: 700 });
  const taTillbaka = kortet(BLIR_KVAR).getByRole('button', { name: 'Ta tillbaka samtycket' });
  await taTillbaka.click();
  assert.match(await rutan.innerText(), /^Ta tillbaka samtycket för Provperson K\?\s+Tar du tillbaka samtycket raderas allt om personen\./);
  await harFokus(rutan.getByRole('button', { name: 'Avbryt' }));
  assert.equal(await falt.getAttribute('name'), null);
  await falt.fill(RADERAS);
  assert.ok(await forGott.isDisabled());
  await falt.press('Enter');
  await rutan.getByText('Det är inte personens namn. Skriv det så som det står i rubriken.').waitFor();
  assert.deepEqual(await brister(sida), []);
  await rutan.getByRole('button', { name: 'Avbryt' }).click();
  await rutan.waitFor({ state: 'detached' });
  await harFokus(taTillbaka);

  // Mitt i, eller strax efter om dealerworkern var snabb. Förloppet finns kvar.
  await sida.reload();
  assert.match(await korten.nth(1).innerText(), /^(?:Provperson R[^]*Raderas[^]*Raderingen|Raderad person[^]*Raderad)/);
  await kortet('Raderad person').nth(raderade).getByText('Allt om personen är borttaget.').waitFor({ timeout: LANGSTA_VANTAN });
  const tog = performance.now() - tryckt;
  assert.equal(await kortet(RADERAS).count(), 0);
  assert.equal(await kortet('Raderad person').getByRole('button').count(), 0);
  await kortet(BLIR_KVAR).getByText('Samtycke saknas', { exact: true }).waitFor();
  assert.deepEqual(await brister(sida), []);

  assert.deepEqual(skickat, ['/studio/api/personer', '/studio/api/personer', '/studio/api/personer/…/radera']);
  assert.equal(sida.url(), `${adress}${INPUTSTEGET}`);
  assert.deepEqual(adresser.filter((en) => en.includes('Provperson')), []);
  return tog;
}
