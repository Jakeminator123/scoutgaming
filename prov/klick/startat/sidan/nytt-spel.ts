// Hjälpen till klickprovet av Nytt spel i start.test.ts. Filen har inga egna prov. Kräver laggUtSpelen och geEgnaScener.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from 'playwright-core';
import { EGNA_SCENER } from '../../startprogram/egna-scener.ts';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { enRad } from './allt.ts';
import { tabbaTill, valdI } from './gra-studio.ts';
import { brister } from './lobbyn.ts';

type Ord = {
  rubrik: string; dealer: { rubrik: string; utan: string }; bakgrund: string; bord: string; namn: { etikett: string; brist: string }; sprak: string;
  publicera: string; lamna: { rubrik: string; stanna: string };
};
/** Webben är inget paket som andra läser, så orden laddas ur filerna, som i matris.ts. */
const NYTTORD = join(import.meta.dirname, '../../../../ytor/webb/texter/spelbolag/nytt.ts');
const STARTORD = join(import.meta.dirname, '../../../../ytor/webb/texter/spelbolag/start.ts');
const { nytt: ord } = (await import(pathToFileURL(NYTTORD).href)) as { nytt: Ord };
const { start: { utlagt } } = (await import(pathToFileURL(STARTORD).href)) as { start: { utlagt: { rad(namn: string): string; lank: string } } };

const SPELET = { namn: 'Fredagsspelet', kort: `/${PROVBOLAG.slug}?bord=fredagsspelet` } as const;
const BREDDER = [[390, 844], [1280, 800]] as const;

/** Från Era spel till Publicera med bara tangentbordet, och sedan kortet hos bolaget och i lobbyn. Kontot är inne på Era spel. */
export async function provaNyttSpel(sida: Page, adress: string): Promise<void> {
  const innehall = sida.getByRole('main');
  const eraSpel = `${adress}/spelbolag/${PROVBOLAG.slug}`;
  const tryck = async (...tangenter: string[]): Promise<void> => {
    for (const tangent of tangenter) await sida.keyboard.press(tangent);
  };
  await tabbaTill(sida, innehall.getByRole('link', { name: ord.rubrik }), ord.rubrik);
  await tryck('Enter');
  await sida.waitForURL(`${eraSpel}/nytt`);
  await innehall.locator('button[type="submit"]:enabled').waitFor();
  for (const [width, height] of BREDDER) {
    await sida.setViewportSize({ width, height });
    assert.deepEqual(await brister(sida), [], `${ord.rubrik} i ${width}`);
  }

  const namn = innehall.getByLabel(ord.namn.etikett);
  const [dealern, bakgrunden, bordet] = [valdI(sida, ord.dealer.rubrik), valdI(sida, ord.bakgrund), valdI(sida, ord.bord)];
  const valt = async (dealer: string, bakgrund: string, bord: string, spelet: string): Promise<void> => {
    for (const [del, vantat] of [[dealern, `${dealer} ${ord.dealer.utan}`], [bakgrunden, bakgrund], [bordet, bord]] as const) {
      await del.and(sida.getByRole('radio', { name: vantat, exact: true })).waitFor();
    }
    assert.equal(await namn.inputValue(), spelet);
  };
  const [, andra, senaste] = EGNA_SCENER.map((scen) => scen.namn);
  // Den senast tilldelade scenen står först och är förvald. Borden har samma ordning.
  await valt(senaste!, 'Kvällsblå', 'Vinröd', senaste!);
  await tabbaTill(sida, dealern, ord.dealer.rubrik);
  await tryck('ArrowDown');
  await valt(andra!, 'Studio', 'Casinogrön', andra!);
  await tabbaTill(sida, bordet, ord.bord);
  await tryck('ArrowUp');
  await valt(andra!, 'Studio', 'Vinröd', andra!);

  // Ett tomt namn stoppas i fältet, och fokus är kvar där.
  await tabbaTill(sida, namn, ord.namn.etikett);
  await tryck('ControlOrMeta+A', 'Backspace', 'Enter');
  await innehall.getByRole('alert').getByText(ord.namn.brist).waitFor();
  await sida.keyboard.type(SPELET.namn);
  // Språket är ifyllt som i bolagets senaste spel, Nattbordet, som är på engelska.
  await tabbaTill(sida, valdI(sida, ord.sprak).and(sida.getByRole('radio', { name: 'Engelska' })), ord.sprak);
  await tryck('ArrowRight');
  await tabbaTill(sida, valdI(sida, 'Gräns'), 'Gräns');
  await tryck('ArrowRight');
  const kortet = innehall.getByRole('complementary').getByRole('article');
  assert.match(await enRad(kortet), /^Fredagsspelet 100,00 kr till 25 000,00 kr · Svenska$/);

  await sida.getByRole('navigation').first().getByRole('link', { name: 'Team' }).press('Enter');
  const fragan = sida.getByRole('alertdialog', { name: ord.lamna.rubrik });
  await fragan.getByRole('button', { name: ord.lamna.stanna }).press('Enter');
  await fragan.waitFor({ state: 'detached' });
  await valt(andra!, 'Studio', 'Vinröd', SPELET.namn);

  await tabbaTill(sida, innehall.getByRole('button', { name: ord.publicera }), ord.publicera);
  await tryck('Enter');
  await sida.waitForURL(`${eraSpel}?utlagt=fredagsspelet`);
  // Raden med lobbyadressen har en egen statusruta.
  const beskedet = innehall.getByRole('status').filter({ hasText: utlagt.rad(SPELET.namn) });
  assert.equal(await enRad(beskedet), `${utlagt.rad(SPELET.namn)} ${utlagt.lank}`);
  assert.equal(await beskedet.getByRole('link', { name: utlagt.lank }).getAttribute('href'), SPELET.kort);
  for (const [width, height] of BREDDER) {
    await sida.setViewportSize({ width, height });
    assert.deepEqual(await brister(sida), [], `beskedet i ${width}`);
  }
  // Bakåt leder till listan, och inte till ett formulär som lägger ut spelet en gång till.
  await sida.goBack();
  assert.equal(sida.url(), eraSpel);

  const hela = innehall.getByRole('list', { name: 'Era spel' }).getByRole('listitem').filter({ hasText: SPELET.namn });
  const raden = hela.getByRole('link', { name: SPELET.namn, exact: true });
  assert.equal(await raden.getAttribute('href'), SPELET.kort);
  for (const [width, height] of BREDDER) {
    await sida.setViewportSize({ width, height });
    assert.match(await enRad(hela), /^Fredagsspelet 100,00 kr till 25 000,00 kr · Svenska · Rundor 7 dagar: 0 · Senast publicerat: .+ Öppet Ändra Pausa /, String(width));
  }
  await tabbaTill(sida, raden, SPELET.namn);
  await tryck('Enter');
  await sida.waitForURL(`${adress}${SPELET.kort}`);
  for (const [width, height] of BREDDER) {
    await sida.setViewportSize({ width, height });
    await sida.getByRole('region', { name: 'Ditt val' }).getByText(SPELET.namn).waitFor();
    assert.deepEqual(await brister(sida), [], `lobbyn i ${width}`);
  }
}
