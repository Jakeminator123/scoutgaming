// Stegen för chefens kontroll, till ett fall i start.test.ts: pausa, öppna och ta bort ett spel, stänga och öppna bolaget, och
// journalen. Filen har inga egna prov. Kräver laggUtSpelen. Efteråt är Provbolaget öppet och heter något annat, och Nattbordet
// är borta för gott.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { PROVSPEL } from '../../startprogram/spelen.ts';
import { enRad } from './allt.ts';
import { provaSidan } from './bolagen.ts';

const [KVALL, NATT] = [PROVSPEL[0].namn, PROVSPEL[1].namn];
/** Namnet som bolaget får här och behåller. */
const NYTT_NAMN = `${PROVBOLAG.namn} Nord`;
const BOLAGET = `/chef/bolag/${PROVBOLAG.slug}`;

/** Från /chef, inloggad som Scout. */
export async function provaKontrollen(sida: Page, adress: string): Promise<void> {
  const innehall = sida.getByRole('main');
  const knapp = (namn: string): Locator => innehall.getByRole('button', { name: namn, exact: true });
  /** Svaret till en besökare utan konto. */
  const lobbyn = async (): Promise<{ status: number; spelen: string[] }> => {
    const svaret = await fetch(`${adress}/${PROVBOLAG.slug}`);
    const html = await svaret.text();
    return { status: svaret.status, spelen: [KVALL, NATT].filter((namn) => html.includes(namn)) };
  };
  /** Trycker, läser frågan och svarar ja. Sidan läser om sig, och då finns nästa knapp. */
  const tryck = async (namn: string, fraga: { rubrik: string; ja: string; text: string }, sedan: string): Promise<void> => {
    await knapp(namn).click();
    const rutan = sida.getByRole('alertdialog', { name: fraga.rubrik });
    assert.ok((await enRad(rutan)).includes(fraga.text), `${fraga.rubrik} ${await enRad(rutan)}`);
    await rutan.getByRole('button', { name: fraga.ja, exact: true }).click();
    await knapp(sedan).waitFor();
  };

  await sida.goto(`${adress}${BOLAGET}`);
  assert.deepEqual(await lobbyn(), { status: 200, spelen: [KVALL, NATT] });
  await tryck(`Pausa ${KVALL}`, { rubrik: `Pausa ${KVALL}?`, ja: 'Pausa', text: 'Spelaren kan inte dra fler kort.' }, `Öppna ${KVALL}`);
  const raden = innehall.getByRole('list', { name: 'Spel', exact: true }).getByRole('listitem').filter({ hasText: KVALL });
  assert.match(await enRad(raden), /Pausat av Scout/);
  assert.deepEqual(await lobbyn(), { status: 200, spelen: [NATT] });
  await tryck(`Öppna ${KVALL}`, { rubrik: `Öppna ${KVALL}?`, ja: 'Öppna', text: 'spela direkt' }, `Pausa ${KVALL}`);
  assert.deepEqual(await lobbyn(), { status: 200, spelen: [KVALL, NATT] });

  await knapp(`Ta bort ${NATT}`).click();
  const rutan = sida.getByRole('alertdialog', { name: `Ta bort ${NATT}?` });
  await rutan.getByText('Det går inte att ångra.').waitFor();
  await rutan.getByText('Spelet är öppet nu.').waitFor();
  const [namnet, ja] = [rutan.getByLabel('Spelets namn'), rutan.getByRole('button', { name: 'Ta bort', exact: true })];
  await namnet.fill(KVALL);
  await ja.click();
  await rutan.getByText('Namnet stämmer inte.').waitFor();
  assert.deepEqual((await lobbyn()).spelen, [KVALL, NATT]);
  await namnet.fill(NATT);
  await ja.click();
  // Bakom rutan syns ingen knapp för provet, så den här väntar på den nya sidan.
  await knapp(`Pausa ${KVALL}`).waitFor();
  assert.equal(await knapp(`Ta bort ${NATT}`).count(), 0);
  assert.deepEqual((await lobbyn()).spelen, [KVALL]);

  await innehall.getByRole('link', { name: 'Inställningar', exact: true }).click();
  await sida.waitForURL(`${adress}${BOLAGET}/installningar`);
  await tryck('Stäng bolaget', { rubrik: 'Stänga bolaget?', ja: 'Stäng bolaget', text: 'Spelarnas saldo är kvar.' }, 'Öppna bolaget');
  assert.deepEqual(await lobbyn(), { status: 404, spelen: [] });
  // Bara ett stängt bolag går att ta bort.
  await provaSidan(sida, ['Spara', 'Öppna bolaget', 'Ta bort bolaget'], ['Bolagets namn']);
  // Provbolaget har spelare, så rutan säger varför det inte går och vilka de är, och det finns inget namn att skriva.
  await knapp('Ta bort bolaget').click();
  const nej = sida.getByRole('alertdialog', { name: `Ta bort ${PROVBOLAG.namn}?` });
  await nej.getByText('Bolaget har spelare').waitFor();
  assert.ok(await nej.getByRole('button', { name: 'Ta bort bolaget' }).isDisabled());
  assert.equal(await nej.getByRole('textbox').count(), 0);
  const lankarna = nej.getByRole('list', { name: 'Spelare kvar' }).getByRole('link');
  assert.match(await lankarna.first().getAttribute('href') ?? '', /^\/chef\/konton\/[0-9a-f-]{36}$/);
  await nej.getByText(`${await lankarna.count()} spelare kvar.`).waitFor();
  await nej.getByRole('button', { name: 'Avbryt' }).click();

  const faltet = innehall.getByLabel('Bolagets namn');
  await faltet.fill(' ');
  await knapp('Spara').click();
  await innehall.getByRole('alert').getByText('Skriv bolagets namn').waitFor();
  await faltet.fill(NYTT_NAMN);
  await knapp('Spara').click();
  // Vägen tillbaka heter som bolaget.
  await innehall.getByRole('link', { name: NYTT_NAMN, exact: true }).waitFor();
  await tryck('Öppna bolaget', { rubrik: 'Öppna bolaget?', ja: 'Öppna bolaget', text: 'fortfarande pausat' }, 'Stäng bolaget');
  assert.deepEqual(await lobbyn(), { status: 200, spelen: [KVALL] });

  // Samma rader i bolagets egen journal och i den för alla bolag, nyast först.
  const raderna = innehall.getByRole('list', { name: 'Journal' }).getByRole('listitem');
  const senaste = async (): Promise<string[]> => Promise.all([0, 1, 2, 3, 4, 5].map((nr) => enRad(raderna.nth(nr))));
  const vantat = [['Bolaget öppnades'], ['Bolaget bytte namn'], ['Bolaget stängdes'], ['Spelet togs bort', NATT], ['Spelet öppnades', KVALL], ['Spelet pausades', KVALL]] as const;
  for (const [nr, rad] of (await senaste()).entries()) assert.match(rad, new RegExp(`^${vantat[nr]!.join(' ')} .*\\d · Scout prov\\s*$`));
  await sida.goto(`${adress}/chef/bolag`);
  await innehall.getByRole('link', { name: 'Journal', exact: true }).click();
  await sida.waitForURL(`${adress}/chef/bolag/journal`);
  for (const [nr, rad] of (await senaste()).entries()) {
    const [vad, spelet] = vantat[nr]!;
    assert.match(rad, new RegExp(`^${vad} ${spelet ? `${spelet} · ` : ''}${NYTT_NAMN} .*\\d · Scout prov\\s*$`));
  }
}
