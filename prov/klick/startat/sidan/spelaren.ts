// Hjälpen till klickprovet av spelarens egna sidor i spelarens-rundor.test.ts. Filen har inga egna prov. Kräver en spelare hos Provbolaget
// som har vunnit en enda hand, med 50 kronor i insats.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { PROVSPEL } from '../../startprogram/spelen.ts';
import { brister } from './lobbyn.ts';

const LOBBYN = `/${PROVBOLAG.slug}`;
/** Smal telefon, telefon och dator. Den sista är den som provet fortsätter i. */
const BREDDER = [320, 390, 1280] as const;

/** Den synliga texten på en rad. Beloppen har hårda mellanslag. */
const enRad = async (del: Locator): Promise<string> => (await del.innerText()).replaceAll(/\s+/g, ' ').trim();
const huvudet = (sida: Page): Promise<string> => enRad(sida.getByRole('banner'));
const rubriken = (sida: Page, namn: string): Promise<void> => sida.getByRole('heading', { level: 1, name: namn, exact: true }).waitFor();
const spraket = (sida: Page): Promise<string> => sida.evaluate<string>('document.documentElement.lang');

/** Valen i spelarens meny, med vart de leder. */
export const menyn = (sida: Page): Promise<string[]> => sida.getByRole('banner').getByRole('navigation').getByRole('link')
  .evaluateAll((alla) => alla.map((en) => `${en.textContent} ${en.getAttribute('href')}`));
const iMenyn = (sida: Page, namn: string): Locator => sida.getByRole('banner').getByRole('navigation').getByRole('link', { name: namn, exact: true });

async function felfri(sida: Page): Promise<void> {
  for (const width of BREDDER) {
    await sida.setViewportSize({ width, height: 844 });
    assert.deepEqual(await brister(sida), [], `${sida.url()} i ${width}`);
  }
}

/**
 * På en telefon syns den senaste rundan med sitt resultat utan att man bläddrar, och resten av talen ligger bakom Visa mer.
 * 664 är ungefär det som syns i en telefons webbläsare, med adressfältet framme.
 */
async function provaTelefonen(sida: Page): Promise<void> {
  const innehall = sida.getByRole('main');
  const skarmen = { width: 390, height: 664 };
  await sida.setViewportSize(skarmen);
  const resultatet = (await innehall.getByRole('listitem').first().getByText(/^Vinst 50,00\skr$/).boundingBox())!;
  assert.ok(resultatet.y > 0 && resultatet.y + resultatet.height <= skarmen.height, `resultatet slutar på ${resultatet.y + resultatet.height}`);
  const vunna = innehall.getByText('Vunna', { exact: true }).filter({ visible: true });
  assert.equal(await vunna.count(), 0);
  const mer = innehall.locator('summary', { hasText: 'Visa mer' });
  await mer.click();
  await vunna.waitFor();
  assert.match(await enRad(innehall), /Spelade rundor 1 Resultat 50,00 kr Visa mer Vunna 1 Förlorade 0 Insats 50,00 kr Tillbaka 100,00 kr Rundor/);
  await mer.click();
}

/** Handen med rätt belopp, samma saldo överallt, och vägen från lobbyn tillbaka hit. */
export async function provaHistoriken(sida: Page, adress: string): Promise<void> {
  const innehall = sida.getByRole('main');
  await rubriken(sida, 'Historik');
  const rundor = innehall.getByRole('list', { name: 'Rundor' }).getByRole('listitem');
  assert.equal(await rundor.count(), 1, 'en hand spelad, en rad');
  const raden = await enRad(rundor);
  assert.ok(raden.startsWith(`${PROVSPEL[0].namn} `) && raden.endsWith(' Insats 50,00 kr Tillbaka 100,00 kr Vinst 50,00 kr'), raden);
  assert.match(await enRad(innehall), /Totalt Spelade rundor 1 Vunna 1 Förlorade 0 Insats 50,00 kr Tillbaka 100,00 kr Resultat 50,00 kr Rundor/);
  assert.match(await huvudet(sida), /1 050,00 kr/);
  await provaTelefonen(sida);
  await felfri(sida);

  await innehall.getByRole('link', { name: 'Till lobbyn' }).click();
  await sida.waitForURL(`${adress}${LOBBYN}`);
  await felfri(sida);
  await iMenyn(sida, 'Historik').click();
  await sida.waitForURL(`${adress}/historik`);
  assert.equal(await iMenyn(sida, 'Historik').getAttribute('aria-current'), 'page');
}

/** Från historiken till profilen: frågan om osparat, nytt namn och språk utan omladdning, kvar efter en, i lobbyn och ut. */
export async function provaProfilen(sida: Page, adress: string): Promise<void> {
  const innehall = sida.getByRole('main');
  await iMenyn(sida, 'Profil').click();
  await sida.waitForURL(`${adress}/profil`);
  await rubriken(sida, 'Profil');
  await felfri(sida);

  // Knappen går att trycka på när skripten är igång. Först då följer sidan med i det som skrivs.
  await innehall.getByRole('button', { name: 'Spara', exact: true }).and(sida.locator(':enabled')).waitFor();
  await innehall.getByLabel('Visningsnamn').fill('Kvällens vinnare');
  await innehall.getByRole('radio', { name: 'English' }).check();
  await innehall.getByRole('link', { name: 'Till lobbyn' }).click();
  await sida.getByRole('alertdialog', { name: 'Lämna utan att spara?' }).getByRole('button', { name: 'Stanna kvar' }).click();
  assert.doesNotMatch(await huvudet(sida), /Kvällens vinnare/);
  await innehall.getByRole('button', { name: 'Spara', exact: true }).click();

  const paEngelska = async (): Promise<void> => {
    await rubriken(sida, 'Profile');
    assert.match(await huvudet(sida), /Kvällens vinnare .*Profile History Log out/);
    assert.equal(await spraket(sida), 'en');
  };
  await innehall.getByRole('status').getByText('Saved', { exact: true }).waitFor();
  await paEngelska();
  await sida.reload();
  await paEngelska();
  assert.equal(await innehall.getByLabel('Display name').inputValue(), 'Kvällens vinnare');
  assert.ok(await innehall.getByRole('radio', { name: 'English' }).isChecked());

  // Allt är sparat, så ingen fråga kommer.
  await innehall.getByRole('link', { name: 'To the lobby' }).click();
  await sida.waitForURL(`${adress}${LOBBYN}`);
  assert.deepEqual(await menyn(sida), ['Profile /profil', 'History /historik']);
  assert.equal(await spraket(sida), 'en');
  await sida.getByRole('banner').getByRole('button', { name: 'Log out' }).click();
  // Utan konto gäller webbläsarens språk igen.
  await sida.getByRole('banner').getByRole('link', { name: 'Logga in' }).waitFor();
  assert.equal(sida.url(), `${adress}${LOBBYN}`);
}
