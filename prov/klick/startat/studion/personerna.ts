// Stegen på studions steg 1, till studion.test.ts: en ny person, texten och samtycket. Filen har inga egna prov.
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { STUDION } from '../../startprogram/matris.ts';
import { brister } from '../sidan/lobbyn.ts';

export const INPUTSTEGET = `${STUDION}/1-input`;
/** Aldrig en verklig persons namn. */
const NAMN = 'Provperson A';

/** Kräver en inloggad utvecklare, och att ingen person finns. */
export async function provaPersonerna(sida: Page, adress: string): Promise<void> {
  const adresser: string[] = [];
  const skickat: string[] = [];
  sida.on('request', (fraga) => {
    adresser.push(decodeURIComponent(fraga.url()));
    if (fraga.method() === 'POST') skickat.push(new URL(fraga.url()).pathname.replace(/[0-9a-f-]{36}/, '…'));
  });
  await sida.goto(`${adress}${INPUTSTEGET}`);
  const innehall = sida.getByRole('main');
  const korten = innehall.getByRole('list', { name: 'Personer' }).getByRole('listitem');
  await innehall.getByText('Inga personer än').waitFor();

  await innehall.getByRole('button', { name: 'Ny person' }).click();
  const rutan = sida.getByRole('dialog');
  // Enter i ett tomt fält sparar inget, och fokus stannar i fältet.
  const falt = rutan.getByLabel('Namn');
  await falt.press('Enter');
  await rutan.getByText('Skriv ett namn på högst 120 tecken.').waitFor();
  assert.ok(await falt.evaluate((en) => en === en.ownerDocument.activeElement));
  assert.equal(await falt.getAttribute('name'), null);
  await falt.fill(NAMN);
  await rutan.getByRole('button', { name: 'Spara' }).dblclick();

  const kortet = korten.filter({ has: sida.getByRole('heading', { name: NAMN, exact: true }) });
  await kortet.getByText('Samtycke saknas', { exact: true }).waitFor();
  assert.equal(await korten.count(), 1);
  const taEmot = kortet.getByRole('button', { name: 'Ta emot' });
  assert.ok(await taEmot.isDisabled());
  const skalet = (await taEmot.getAttribute('aria-describedby'))!.split(' ').at(-1)!;
  assert.equal(await sida.locator(`[id="${skalet}"]`).innerText(), 'Låst tills personen har sagt ja till en godkänd text.');

  await kortet.getByRole('button', { name: 'Läs texten' }).click();
  await rutan.getByText(/^Scout vill göra en dealer/).waitFor();
  // Rutan börjar inte på ett ja.
  assert.equal(await sida.evaluate('document.activeElement.textContent'), 'Avbryt');
  await sida.setViewportSize({ width: 320, height: 700 });
  assert.deepEqual(await brister(sida), []);
  await rutan.getByRole('button', { name: 'Samtycket är lämnat' }).dblclick();
  await kortet.getByText('Samtycket är sparat. Texten är ett utkast, så det räknas inte än.').waitFor();
  assert.equal(await rutan.count(), 0);
  assert.deepEqual(skickat, ['/studio/api/personer', '/studio/api/personer/…/samtycke']);

  await sida.reload();
  await kortet.getByText('Samtycke saknas', { exact: true }).waitFor();
  assert.equal(await korten.count(), 1);
  assert.deepEqual(await brister(sida), []);
  assert.equal(sida.url(), `${adress}${INPUTSTEGET}`);
  assert.deepEqual(adresser.filter((en) => en.includes('Provperson')), []);
}
