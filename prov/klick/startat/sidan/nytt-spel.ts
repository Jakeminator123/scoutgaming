// Hjälpen till klickprovet av Nytt spel i start.test.ts. Filen har inga egna prov. Kräver laggUtSpelen och geEgnaScener.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Locator, Page } from 'playwright-core';
import { EGNA_SCENER } from '../../startprogram/egna-scener.ts';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { enRad } from './allt.ts';
import { tabbaTill, valdI } from './gra-studio.ts';
import { brister } from './lobbyn.ts';

type Ord = {
  rubrik: string; dealer: { rubrik: string; utan: string }; bakgrund: string; bord: string; namn: { etikett: string; brist: string }; sprak: string;
  steg: Record<'rad' | 'dealer' | 'bord' | 'namn' | 'grans', string> & { nasta(namn: string): string }; publicera: string; lamna: { rubrik: string; stanna: string };
};
/** Webben är inget paket som andra läser, så orden laddas ur filerna, som i matris.ts. */
const NYTTORD = join(import.meta.dirname, '../../../../ytor/webb/texter/spelbolag/nytt.ts');
const STARTORD = join(import.meta.dirname, '../../../../ytor/webb/texter/spelbolag/start.ts');
const { nytt: ord } = (await import(pathToFileURL(NYTTORD).href)) as { nytt: Ord };
const { start: { utlagt } } = (await import(pathToFileURL(STARTORD).href)) as { start: { utlagt: { rad(namn: string): string; lank: string } } };

const SPELET = { namn: 'Fredagsspelet', kort: `/${PROVBOLAG.slug}?bord=fredagsspelet` } as const;
const BREDDER = [[390, 844], [1280, 800]] as const;
/** Stegen i formuläret, i ordning. */
const STEGEN = ['dealer', 'bord', 'namn', 'grans'] as const;
type Steg = (typeof STEGEN)[number];

/** Ett steg i raden överst i Nytt spel och Ändra spel, med det som är ifyllt under namnet. */
export const steget = (sida: Page, steg: Steg): Locator =>
  sida.getByRole('navigation', { name: ord.steg.rad }).getByRole('button', { name: new RegExp(`^${ord.steg[steg]} `) });
/** Steget som är öppet, och det enda vars fält syns. */
export const oppetSteg = (sida: Page, steg: Steg): Promise<void> => steget(sida, steg).and(sida.locator('[aria-current="step"]')).waitFor();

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
  await innehall.locator('button[type="submit"]:enabled').first().waitFor();
  /** Med tangentbordet, från raden med stegen. Fokus följer med till steget. */
  const oppna = async (steg: Steg): Promise<void> => {
    await steget(sida, steg).focus();
    await tryck('Enter');
    await oppetSteg(sida, steg);
    await sida.getByRole('region', { name: ord.steg[steg] }).and(sida.locator(':focus')).waitFor();
  };
  for (const [nr, steg] of STEGEN.entries()) {
    await oppetSteg(sida, steg);
    for (const [width, height] of BREDDER) {
      await sida.setViewportSize({ width, height });
      assert.deepEqual(await brister(sida), [], `${ord.steg[steg]} i ${width}`);
    }
    // Nästa går hela vägen, och i det sista steget finns bara Publicera.
    const till = STEGEN[nr + 1];
    const nasta = innehall.getByRole('button', { name: ord.steg.nasta(till ? ord.steg[till] : ''), exact: till !== undefined });
    if (till) await nasta.press('Enter');
    else assert.equal(await nasta.count(), 0);
  }
  await oppna('dealer');

  const namn = innehall.getByLabel(ord.namn.etikett);
  const [dealern, bakgrunden, bordet] = [valdI(sida, ord.dealer.rubrik), valdI(sida, ord.bakgrund), valdI(sida, ord.bord)];
  const valt = async (dealer: string, bakgrund: string, bord: string, spelet: string): Promise<void> => {
    for (const [steg, del, vantat] of [['dealer', dealern, `${dealer} ${ord.dealer.utan}`], ['bord', bakgrunden, bakgrund], ['bord', bordet, bord]] as const) {
      await steget(sida, steg).click();
      await del.and(sida.getByRole('radio', { name: vantat, exact: true })).waitFor();
    }
    await steget(sida, 'namn').click();
    await namn.waitFor();
    assert.equal(await namn.inputValue(), spelet);
  };
  const [, andra, senaste] = EGNA_SCENER.map((scen) => scen.namn);
  // Den senast tilldelade scenen står först och är förvald. Borden har samma ordning.
  await valt(senaste!, 'Kvällsblå', 'Vinröd', senaste!);
  await oppna('dealer');
  await tabbaTill(sida, dealern, ord.dealer.rubrik);
  await tryck('ArrowDown');
  await valt(andra!, 'Studio', 'Casinogrön', andra!);
  await oppna('bord');
  await tabbaTill(sida, bordet, ord.bord);
  await tryck('ArrowUp');
  await valt(andra!, 'Studio', 'Vinröd', andra!);

  // Ett tomt namn stoppas i fältet, och fokus är kvar där. Det stoppas också från ett annat steg, och då öppnas det här.
  await tabbaTill(sida, namn, ord.namn.etikett);
  await tryck('ControlOrMeta+A', 'Backspace', 'Enter');
  const bristen = innehall.getByRole('alert').getByText(ord.namn.brist);
  await bristen.waitFor();
  await oppna('grans');
  await innehall.getByRole('button', { name: ord.publicera }).press('Enter');
  await bristen.waitFor();
  await oppetSteg(sida, 'namn');
  await namn.and(sida.locator(':focus')).waitFor();
  await sida.keyboard.type(SPELET.namn);
  // Språket är ifyllt som i bolagets senaste spel, Nattbordet, som är på engelska.
  await tabbaTill(sida, valdI(sida, ord.sprak).and(sida.getByRole('radio', { name: 'Engelska' })), ord.sprak);
  await tryck('ArrowRight');
  // Enter i fältet går vidare, och lägger inte ut spelet.
  await namn.press('Enter');
  await oppetSteg(sida, 'grans');
  await tabbaTill(sida, valdI(sida, 'Gräns'), 'Gräns');
  await tryck('ArrowRight');
  const kortet = innehall.getByRole('complementary').getByRole('article');
  assert.match(await enRad(kortet), /^Fredagsspelet 100,00 kr till 25 000,00 kr · Svenska$/);

  await sida.getByRole('navigation').first().getByRole('link', { name: 'Team' }).press('Enter');
  const fragan = sida.getByRole('alertdialog', { name: ord.lamna.rubrik });
  await fragan.getByRole('button', { name: ord.lamna.stanna }).press('Enter');
  await fragan.waitFor({ state: 'detached' });
  await valt(andra!, 'Studio', 'Vinröd', SPELET.namn);
  await oppna('grans');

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
