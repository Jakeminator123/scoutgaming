// Stegen för Prova eget bord i den grå studion, till egna-filer.test.ts: med bara tangentbordet i 390 punkter. Bordet är provbordet, som
// också är det vanliga bordet här. Så går det att se i bilden var det egna står. Filen har inga egna prov.
import assert from 'node:assert/strict';
import { medDokument } from '@scout/innehall-rigg/baka';
import type { Page } from 'playwright-core';
import { provbord } from '../../provdocka/index.ts';
import { DOCKFILER } from '../../startprogram/filerna.ts';
import { bilden, nyBild, oppnaRaden, sammaBild, sparaBilden, tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { HANDEN } from './hel-hand.ts';
import { oppnaEnkel } from './klicka-kort.ts';

type Dokument = { nodes: { mesh?: number; translation?: number[] }[]; materials: { name: string; pbrMetallicRoughness: { baseColorFactor: number[] } }[] };

/** Provbordet en halv meter för högt, i en egen färg som valet av bord inte ändrar. */
const forHogt = (): Uint8Array =>
  medDokument(provbord(), (dok) => {
    const { nodes, materials } = dok as Dokument;
    nodes.find(({ mesh }) => mesh !== undefined)!.translation = [0, 0.5, 0];
    Object.assign(materials.find(({ name }) => name === 'filt')!, { name: 'duk', pbrMetallicRoughness: { baseColorFactor: [0.8, 0.1, 0.1, 1] } });
  });

/** Kräver en inloggad utvecklare. `fel` är det som har stått i konsolen. */
export async function provaEgetBord(sida: Page, adress: string, fel: () => readonly string[]): Promise<void> {
  const skickat: string[] = [];
  const adresser: string[] = [];
  sida.on('request', (fraga) => {
    adresser.push(decodeURIComponent(fraga.url()));
    if (fraga.method() !== 'GET') skickat.push(new URL(fraga.url()).pathname);
  });
  // Som i provaTaEmot: lyssningen på filväljaren ska vara på före trycket.
  sida.on('filechooser', () => {});
  await sparaBilden(sida);
  await oppnaEnkel(sida, adress);
  const lanken = sida.url();
  const vanliga = await bilden(sida);
  const innehall = sida.getByRole('main');
  const knappen = innehall.getByRole('button', { name: 'Prova eget bord', exact: true });
  const beskedet = innehall.locator('[data-eget-bord] [aria-live="polite"]');
  /** Väljer en fil, och väntar på beskedet. Ett eget bord står kvar också efter en fil som inte går att öppna. */
  const valj = async (name: string, innehallet: Uint8Array, besked: string): Promise<void> => {
    await tabbaTill(sida, knappen, 'Prova eget bord');
    const valjaren = sida.waitForEvent('filechooser');
    await sida.keyboard.press('Enter');
    await (await valjaren).setFiles({ name, mimeType: '', buffer: Buffer.from(innehallet) });
    await innehall.locator(`[data-eget-bord="${besked}"][data-bordet="eget"][data-laser="false"]`).waitFor();
  };

  await oppnaRaden(sida, 'Bord');
  await innehall.getByText('Bordet stannar på din dator. Det laddas inte upp, och det följer inte med när du sparar.').waitFor();
  assert.equal(await innehall.locator('[data-eget-bord=""][data-bordet="vanligt"]').count(), 1);

  // Ett bord på fel höjd visas ändå, på sin plats i bilden, och skälet har måttet ur filen.
  await valj('pahittat-hogt.glb', forHogt(), 'korten-fel');
  await beskedet.getByText('Korten hamnar fel på bordet', { exact: true }).waitFor();
  await beskedet.getByText('Ytan ligger 500 mm för högt i filen. Den ska ligga på höjden 0.').waitFor();
  await beskedet.getByText('I bilden är bordet flyttat eller ändrat i storlek, så att det syns. Filen är inte ändrad.').waitFor();
  await beskedet.getByText('Bordet har sina egna färger. Valet ovanför ändrar dem inte.').waitFor();
  const egna = await nyBild(sida, vanliga, 'Det egna bordet');
  assert.deepEqual(await brister(sida), [], 'ett bord på fel höjd');

  // Nästa fil ersätter det. Den är lika stor som det vanliga bordet och får samma färg, så bilden blir som från början.
  await valj('pahittat-bord.glb', provbord(), 'passar');
  await beskedet.getByText('Korten ligger rätt på bordet', { exact: true }).waitFor();
  const passar = await nyBild(sida, egna, 'Bordet som passar');
  sammaBild(passar, vanliga, 'Ett eget bord med samma mått');

  // En trasig fil får sitt skäl, och bordet står kvar.
  await valj('trasig.glb', Buffer.from('inget bord'), 'oppnas-inte');
  await beskedet.getByText('Filen går inte att öppna', { exact: true }).waitFor();
  await beskedet.getByText('Det förra bordet står kvar.').waitFor();

  // Den kortaste handen delas på det egna bordet, och utfallet är serverns som på det vanliga. Att knapparna nås med Tab prövas i
  // egen-docka.ts och hel-hand.ts.
  await innehall.getByRole('button', { name: 'Visa mer', exact: true }).press('Enter');
  await innehall.getByRole('combobox', { name: 'Välj hand' }).press('Enter');
  await sida.getByRole('option', { name: HANDEN.namn, exact: true }).press('Enter');
  await innehall.getByText(`Vald hand: ${HANDEN.namn}.`).waitFor();
  await innehall.getByRole('button', { name: 'Spela en hel hand', exact: true }).press('Enter');
  const handen = innehall.locator('[data-hand="klar"], [data-hand="stannade"]');
  await handen.waitFor({ timeout: 60_000 });
  assert.deepEqual([await handen.getAttribute('data-hand'), await handen.getAttribute('data-steg')], ['klar', String(HANDEN.steg)]);
  await innehall.getByText(HANDEN.utfall, { exact: true }).waitFor();

  // Ta bort lämnar fokus på knappen bredvid.
  await tabbaTill(sida, innehall.getByRole('button', { name: 'Ta bort bordet', exact: true }), 'Ta bort bordet');
  await sida.keyboard.press('Enter');
  await innehall.locator('[data-eget-bord=""][data-bordet="vanligt"]').waitFor();
  await knappen.and(sida.locator(':focus')).waitFor();

  // Inget laddas upp: servern får bara handens steg, och filen står inte i någon adress.
  assert.deepEqual([...new Set(skickat)], ['/studio/api/provrunda']);
  assert.deepEqual(adresser.filter((en) => /pahittat|trasig/.test(en)), []);
  assert.equal(sida.url(), lanken);
  // Provdockan har bara en del av rörelserna. Varje 404 är en av dem, och inget annat har gått fel.
  assert.deepEqual(fel().filter((rad) => !(rad.includes(DOCKFILER) && /\b404\b/.test(rad))), []);
}
