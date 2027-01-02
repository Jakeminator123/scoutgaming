// Stegen för Prova egen docka i den grå studion, till egna-filer.test.ts: med bara tangentbordet i 390 punkter. Dockan är provdockan, med
// händer som känns igen. Stegen väntar på det som sidan skriver ut, aldrig på en tid. Filen har inga egna prov.
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { DOCKFILER } from '../../startprogram/filerna.ts';
import { oppnaRaden, tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { HANDEN } from './hel-hand.ts';
import { oppnaEnkel } from './klicka-kort.ts';
import { gronDocka } from './ta-emot.ts';

/** Kräver en inloggad utvecklare. `fel` är det som har stått i konsolen. */
export async function provaEgenDocka(sida: Page, adress: string, fel: () => readonly string[]): Promise<void> {
  const skickat: string[] = [];
  const adresser: string[] = [];
  sida.on('request', (fraga) => {
    adresser.push(decodeURIComponent(fraga.url()));
    if (fraga.method() !== 'GET') skickat.push(new URL(fraga.url()).pathname);
  });
  // Som i provaTaEmot: lyssningen på filväljaren ska vara på före trycket.
  sida.on('filechooser', () => {});
  await oppnaEnkel(sida, adress);
  const lanken = sida.url();
  const innehall = sida.getByRole('main');
  const knappen = innehall.getByRole('button', { name: 'Prova egen docka', exact: true });
  /** Väljer en fil, och väntar på beskedet och på vem som står vid bordet. */
  const valj = async (name: string, buffer: Buffer, besked: string): Promise<void> => {
    await tabbaTill(sida, knappen, 'Prova egen docka');
    const valjaren = sida.waitForEvent('filechooser');
    await sida.keyboard.press('Enter');
    await (await valjaren).setFiles({ name, mimeType: '', buffer });
    await innehall.locator('[data-egen]:not([data-egen=""])[data-laser="false"]').and(innehall.locator(`[data-egen="${besked}"][data-framme="egen"]`)).waitFor();
  };
  const handen = innehall.locator('[data-hand]');

  await oppnaRaden(sida, 'Dealer');
  await innehall.getByText('Filen stannar på din dator. Den laddas inte upp, och den följer inte med när du sparar.').waitFor();
  assert.equal(await innehall.locator('[data-egen=""][data-framme="vanlig"]').count(), 1);
  // Den kortaste handen, så att provet hinner se den till slutet.
  await tabbaTill(sida, innehall.getByRole('button', { name: 'Visa mer', exact: true }), 'Visa mer');
  await sida.keyboard.press('Enter');
  await tabbaTill(sida, innehall.getByRole('combobox', { name: 'Välj hand' }), 'Välj hand');
  await sida.keyboard.press('Enter');
  await sida.getByRole('option', { name: HANDEN.namn, exact: true }).press('Enter');
  await innehall.getByText(`Vald hand: ${HANDEN.namn}.`).waitFor();
  await valj('pahittad.glb', gronDocka(), 'delar');
  const beskedet = innehall.locator('[data-egen] [aria-live="polite"]');
  await beskedet.getByText('Klar att dela kort', { exact: true }).waitFor();
  await beskedet.getByText('Dockan delar handen du har valt.').waitFor();
  // Handen börjar av sig själv, och den egna dockan delar den till slutet.
  await innehall.locator('[data-hand="klar"], [data-hand="stannade"]').waitFor({ timeout: 60_000 });
  assert.equal(await handen.getAttribute('data-hand'), 'klar');
  assert.equal(await handen.getAttribute('data-steg'), String(HANDEN.steg));
  assert.equal(await innehall.getByText('Dockan visas inte. Korten läggs ändå.').count(), 0);
  assert.equal(adresser.filter((en) => en.endsWith(`${DOCKFILER}docka.glb`)).length, 0, 'den vanliga dockan hämtades');

  await tabbaTill(sida, innehall.getByRole('button', { name: 'Mer om filen' }), 'Mer om filen');
  await sida.keyboard.press('Enter');
  await innehall.getByText('Trianglar', { exact: true }).waitFor();
  assert.deepEqual(await brister(sida), [], 'Mer om filen');

  // En trasig fil får sitt skäl, och dockan står kvar. Handen som är slut börjar inte om.
  await valj('trasig.glb', Buffer.from('ingen docka'), 'oppnas-inte');
  await beskedet.getByText('Filen går inte att öppna', { exact: true }).waitFor();
  await beskedet.getByText('Filen är trasig, för tung eller av fel sort. Spara dockan på nytt som en 3D-fil och välj den igen.').waitFor();
  await beskedet.getByText('Den förra dealern står kvar.').waitFor();
  assert.equal(await handen.getAttribute('data-hand'), 'klar');
  assert.deepEqual(await brister(sida), [], 'en trasig fil');

  // Ta bort lämnar fokus på knappen bredvid.
  await tabbaTill(sida, innehall.getByRole('button', { name: 'Ta bort', exact: true }), 'Ta bort');
  await sida.keyboard.press('Enter');
  await innehall.locator('[data-egen=""][data-framme="vanlig"]').waitFor();
  await knappen.and(sida.locator(':focus')).waitFor();

  // Inget laddas upp: servern får bara handens steg, och filen står inte i någon adress.
  assert.deepEqual([...new Set(skickat)], ['/studio/api/provrunda']);
  assert.deepEqual(adresser.filter((en) => /pahittad|trasig/.test(en)), []);
  assert.equal(sida.url(), lanken);
  // Provdockan har bara en del av rörelserna. Varje 404 är en av dem, och inget annat har gått fel.
  assert.deepEqual(fel().filter((rad) => !(rad.includes(DOCKFILER) && /\b404\b/.test(rad))), []);
}
