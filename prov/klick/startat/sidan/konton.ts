// Stegen på chefens sida Konton, till ett fall i start.test.ts. Filen har inga egna prov. Spelaren är spelare-prov ur
// startprogram/matris.ts: hon har aldrig spelat, så startkrediten är hennes enda händelse. Efteråt är hennes konto öppet igen.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { SPELAREN } from '../../startprogram/matris.ts';
import { enRad, extra } from './allt.ts';
import { brister } from './lobbyn.ts';

const NAMN = 'Spelare prov';

/** Länkarna i en lista där hela raden är tryckytan, som i bolagen.ts. */
const RADLANKAR = `[...document.querySelectorAll('li a')].filter((en) =>
  getComputedStyle(en, '::after').position === 'absolute' && en.closest('li').getBoundingClientRect().height >= 44).map((en) => en.textContent.trim())`;
/** Telefon och dator. Den sista är den som provet fortsätter i. */
async function felfri(sida: Page, vad: string): Promise<void> {
  for (const [width, height] of [[390, 844], [1280, 800]] as const) {
    await sida.setViewportSize({ width, height });
    const hela = await sida.evaluate<string[]>(RADLANKAR);
    assert.deepEqual((await brister(sida)).filter((rad) => !hela.some((namn) => rad.startsWith(`${namn}: `))), [], `${vad} i ${width}`);
  }
}

/** Från /chef: menyn, sökningen, händelserna, Spärra, Öppna och Personal. */
export async function provaKonton(sida: Page, adress: string): Promise<void> {
  const innehall = sida.getByRole('main');
  const knapp = (namn: string): Locator => innehall.getByRole('button', { name: namn, exact: true });
  const rubriken = (namn: string): Promise<void> => sida.getByRole('heading', { level: 1, name: namn, exact: true }).waitFor();

  await sida.getByRole('navigation').first().getByRole('link', { name: 'Konton' }).click();
  await sida.waitForURL(`${adress}/chef/konton`);
  await rubriken('Konton');
  await innehall.getByLabel('Sök på namn').fill(extra('spelare'));
  await knapp('Sök').click();
  await sida.waitForURL(`${adress}/chef/konton?sok=${extra('spelare')}`);
  const traffen = innehall.getByRole('list', { name: 'Spelare' }).getByRole('listitem');
  await innehall.getByText(`Sökning på ”${extra('spelare')}”.`).waitFor();
  assert.equal(await traffen.count(), 1);
  assert.equal(await enRad(traffen), `${NAMN} Användarnamn ${extra('spelare')} Bolag ${PROVBOLAG.namn} Saldo 1 000,00 kr Läge Aktivt`);
  await felfri(sida, 'listan');

  await traffen.getByRole('link', { name: NAMN }).click();
  await sida.waitForURL(`${adress}/chef/konton/${SPELAREN}`);
  await rubriken(NAMN);
  /** Läget, och att saldot och händelserna är desamma: en spärr rör inga pengar. */
  const provaLaget = async (lage: string): Promise<void> => {
    assert.ok((await enRad(innehall)).includes(`Saldo 1 000,00 kr Läge ${lage} Bolag ${PROVBOLAG.namn}`), await enRad(innehall));
    const handelserna = innehall.getByRole('list', { name: 'Händelser' }).getByRole('listitem');
    assert.equal(await handelserna.count(), 1, lage);
    assert.match(await enRad(handelserna), /^Startkredit .* Saldo efter 1 000,00 kr 1 000,00 kr$/);
  };
  await provaLaget('Aktivt');
  await felfri(sida, 'spelarens sida');

  /** Frågan, orsaken och ja. Sidan läser om sig, och då har knappen bytt namn. */
  const andra = async (namn: string, rubrik: string, sedan: string): Promise<void> => {
    const rutan = sida.getByRole('alertdialog', { name: rubrik });
    await knapp(namn).click();
    const [orsaken, ja] = [rutan.getByLabel('Orsak'), rutan.getByRole('button', { name: namn, exact: true })];
    // Utan orsak stannar frågan kvar.
    await ja.click();
    await rutan.getByText('Skriv en orsak på högst 500 tecken.').waitFor();
    await felfri(sida, rubrik);
    await orsaken.fill('Klickprovet');
    await ja.click();
    await knapp(sedan).waitFor();
  };
  await andra('Spärra', 'Spärra spelaren?', 'Öppna');
  await provaLaget('Spärrat');
  await andra('Öppna', 'Öppna kontot igen?', 'Spärra');
  await provaLaget('Aktivt');

  await innehall.getByRole('link', { name: 'Till Konton' }).click();
  await sida.waitForURL(`${adress}/chef/konton`);
  await innehall.getByRole('navigation', { name: 'Konton' }).getByRole('link', { name: 'Personal' }).click();
  await sida.waitForURL(`${adress}/chef/konton/personal`);
  await rubriken('Konton');
  assert.equal(await innehall.getByRole('navigation', { name: 'Konton' }).locator('[aria-current="page"]').innerText(), 'Personal');
  assert.doesNotMatch(await enRad(innehall), /Kunde inte läsas/, 'Personal');
  // Du står bara vid det egna kontot, som inte går att ta bort här.
  const jag = innehall.getByRole('list', { name: 'Personer' }).getByRole('listitem').filter({ has: sida.getByText('Du', { exact: true }) });
  assert.equal(await jag.count(), 1);
  assert.match(await enRad(jag), /^Scout prov Du\b/);
  assert.equal(await jag.getByRole('button').count(), 0);
  await felfri(sida, 'Personal');
}
