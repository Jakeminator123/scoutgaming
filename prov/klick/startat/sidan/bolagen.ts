// Hjälpen till klickprovet av bolagets och chefens sidor i start.test.ts. Filen har inga egna prov. Kräver laggUtSpelen.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Databaspool } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import type { Locator, Page } from 'playwright-core';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { ANNAT_BOLAG } from '../../startprogram/matris.ts';
import { FIXTURBOLAG, PROVSPEL } from '../../startprogram/spelen.ts';
import { brister } from './lobbyn.ts';

const LOBBYN = `/${PROVBOLAG.slug}`;
/** Fixturens avstängda bolag. */
const AVSTANGT = { slug: 'bolag-c', namn: 'Bolag C' } as const;
/** Bolaget som chefen skapar i provet. */
const NYTT = { slug: 'norra-kasinot', namn: 'Norra Kasinot' } as const;

type Teamord = {
  team: { rubrik: string; lista: string; roll: { admin: string; member: string }; lage: { invited: string; suspended: string } };
  andra: { dra_tillbaka: { knapp: string; fraga: string; klart: string }; slapp_in: { knapp: string } };
  bjudIn: { epost: string; roll: string; rollrad: { admin: string; member: string }; knapp: string; igen: string } & Record<'mejletAv' | 'inbjuden' | 'finns', (epost: string) => string>;
  osparat: { rubrik: string; stanna: string };
};
/** Webben är inget paket som andra läser, så orden laddas ur filen, som i matris.ts. */
const TEAMORD = join(import.meta.dirname, '../../../../ytor/webb/texter/team.ts');
const { team, andra, bjudIn, osparat } = (await import(pathToFileURL(TEAMORD).href)) as Teamord;

/** Från listan över kontots bolag. Lobbyadressen, Kopiera och de två spelen, och vägen till spelets kort i lobbyn. */
export async function provaEraSpel(sida: Page, adress: string): Promise<void> {
  const innehall = sida.getByRole('main');
  await innehall.getByRole('link', { name: PROVBOLAG.namn }).click();
  await sida.waitForURL(`${adress}/spelbolag/${PROVBOLAG.slug}`);
  assert.equal(await sida.getByRole('heading', { level: 1 }).innerText(), 'Era spel');
  assert.match(await enRad(innehall), /Allt spel är med demokrediter\./);

  const korten = innehall.getByRole('list', { name: 'Era spel' });
  assert.equal(await korten.getByRole('listitem').count(), PROVSPEL.length);
  for (const [{ namn, adress: bord }, grans, sprak] of [
    [PROVSPEL[0], '20,00 kr till 700,00 kr', 'Svenska'], [PROVSPEL[1], '50,00 kr till 3 000,00 kr', 'Engelska'],
  ] as const) {
    const kortet = korten.getByRole('listitem').filter({ hasText: namn });
    assert.equal(await kortet.getByRole('link', { name: namn, exact: true }).getAttribute('href'), `${LOBBYN}?bord=${bord}`);
    const text = await enRad(kortet);
    assert.match(text, / Öppet Ändra Pausa /);
    assert.ok(text.startsWith(`${namn} ${grans} · ${sprak} · Rundor 7 dagar: 0 · Senast publicerat: `), text);
  }
  await provaKopiera(sida, adress);
  await provaSidan(sida, ['Kopiera', 'Pausa', 'Pausa']);

  await korten.getByRole('link', { name: PROVSPEL[0].namn }).click();
  await sida.waitForURL(`${adress}${LOBBYN}?bord=${PROVSPEL[0].adress}`);
  await sida.getByRole('region', { name: 'Ditt val' }).getByText(PROVSPEL[0].namn).waitFor();

  await sida.goto(`${adress}/spelbolag/scout`);
  await provaScoutsLobby(sida, adress);
}

/** Någon annans bolag, ett avstängt och ett som inte finns: samma sida, utan ett ord om bolaget. under är sidan i bolaget. */
export async function provaNekade(sida: Page, adress: string, under: '' | '/team' = ''): Promise<void> {
  const svaren: string[] = [];
  // Sidans egen titel kommer när skripten är igång, så den väntas in. hasText ser inte det som står i head.
  const titeln = sida.locator(`xpath=//title[.="${under ? team.rubrik : 'Era spel'}"]`);
  for (const slug of ['bolag-a', AVSTANGT.slug, ANNAT_BOLAG, NYTT.slug, 'finns-inte']) {
    const svaret = await sida.goto(`${adress}/spelbolag/${slug}${under}`);
    await titeln.waitFor({ state: 'attached' });
    svaren.push(`${svaret?.status()} ${await sida.title()} ${await enRad(sida.locator('body'))}`);
    const html = await sida.content();
    for (const ord of [...FIXTURBOLAG.flatMap(({ namn, spel }) => [namn, spel]), AVSTANGT.namn, NYTT.namn, 'Annat bolag']) {
      assert.ok(!html.includes(ord), `${ord} står i svaret för ${slug}`);
    }
  }
  assert.match(svaren[0]!, /^403 .*Du har inte tillgång/);
  assert.deepEqual(new Set(svaren).size, 1, svaren.join('\n'));
}

/** Från /chef: menyn, listan med de riktiga bolagen, och Provbolagets sida. */
export async function provaChefensBolag(sida: Page, adress: string): Promise<void> {
  const innehall = sida.getByRole('main');
  await sida.getByRole('navigation').first().getByRole('link', { name: 'Bolag' }).click();
  await sida.waitForURL(`${adress}/chef/bolag`);
  assert.equal(await sida.getByRole('heading', { level: 1 }).innerText(), 'Bolag');
  // Provets webbläsare räknar grafiken på processorn. Då byggs inget rum bakom chefens sidor, så de går fort.
  assert.equal(await sida.locator('.rummet canvas').count(), 0);
  assert.match(await enRad(sida.getByRole('contentinfo')), /Allt spel är med demokrediter\./);

  const rad = (namn: string) => innehall.getByRole('listitem').filter({ has: sida.getByRole('link', { name: namn, exact: true }) });
  const raden = async (namn: string): Promise<string> => enRad(rad(namn));
  for (const namn of ['Scout', ...FIXTURBOLAG.map((bolag) => bolag.namn)]) assert.match(await raden(namn), /Aktivt$/, namn);
  assert.match(await raden(AVSTANGT.namn), /Avstängt$/);
  // Ingen har spelat hos Provbolaget. Det är noll, och inte samma sak som att talen inte gick att läsa.
  assert.match(await raden(PROVBOLAG.namn), / 2 öppna spel · Resultat 0,00 kr Aktivt$/);
  await provaSidan(sida, []);

  // Långt från namnet: hela raden är länken, också medan den är under pekaren och namnet har glidit åt sidan.
  const { width, height } = (await rad(PROVBOLAG.namn).boundingBox())!;
  const langst = { position: { x: width - 8, y: height / 2 } };
  await rad(PROVBOLAG.namn).hover(langst);
  await rad(PROVBOLAG.namn).click(langst);
  await sida.waitForURL(`${adress}/chef/bolag/${PROVBOLAG.slug}`);
  assert.equal(await sida.getByRole('heading', { level: 1 }).innerText(), PROVBOLAG.namn);
  assert.equal(await sida.getByRole('navigation').first().locator('[aria-current="page"]').innerText(), 'Bolag');
  assert.equal(await innehall.getByRole('link', { name: `${adress}${LOBBYN}`, exact: true }).count(), 1);
  for (const { namn } of PROVSPEL) assert.match(await enRad(innehall.getByRole('listitem').filter({ hasText: namn })), /Öppet/, namn);
  assert.doesNotMatch(await enRad(innehall), /Kunde inte läsas|Inga scener än/);
  // En scen, och bara Ta bort på den: en ny läggs ut i studion.
  await provaSidan(sida, ['Kopiera', ...PROVSPEL.flatMap(() => ['Pausa', 'Ta bort']), 'Ta bort']);

  await sida.goto(`${adress}/chef/bolag/scout`);
  await provaScoutsLobby(sida, adress);

  await sida.goto(`${adress}/chef/bolag/${AVSTANGT.slug}`);
  assert.match(await enRad(innehall), /Bolaget är avstängt/);
  assert.equal(await innehall.getByRole('button').count(), 0, 'ett avstängt bolag går inte att ändra');
}

/** Från /chef/bolag: formuläret, scenerna och teamet. Scenen läggs in och tas bort bara hos det nya bolaget. pool är migratorn. */
export async function provaNyttBolag(sida: Page, adress: string, pool: Databaspool): Promise<void> {
  const innehall = sida.getByRole('main');
  await innehall.getByRole('link', { name: 'Nytt bolag' }).click();
  await sida.waitForURL(`${adress}/chef/bolag/nytt`);
  await provaSidan(sida, ['Skapa bolag'], ['Namn', 'Adress']);

  const [namn, adressen] = [innehall.getByLabel('Namn'), innehall.getByLabel('Adress')];
  const skapa = innehall.getByRole('button', { name: 'Skapa bolag' });
  await namn.fill(NYTT.namn);
  assert.equal(await adressen.inputValue(), NYTT.slug);
  assert.match(await enRad(innehall), new RegExp(`${adress}/${NYTT.slug} .*går inte att ändra`));
  await provaOsparat(sida, adress, namn);

  // En adress som en sida har stoppas i fältet, och en som ett bolag har av servern. Meningen är samma.
  const nekade = raknaAnrop(sida, '/api/chef/bolag');
  for (const [upptagen, antal] of [['lobby', 0], ['nytt', 0], [PROVBOLAG.slug, 1]] as const) {
    await adressen.fill(upptagen);
    await skapa.click();
    await innehall.getByRole('alert').getByText('Adressen är upptagen.').waitFor();
    assert.equal(nekade.length, antal, upptagen);
    await harFokus(adressen);
  }

  await adressen.fill(NYTT.slug);
  await skapa.click();
  await sida.waitForURL(`${adress}/chef/bolag/${NYTT.slug}`);
  assert.equal(await sida.getByRole('heading', { level: 1 }).innerText(), NYTT.namn);
  await innehall.getByText('Inga scener än').waitFor();
  // Bakåt leder till listan, och inte till ett formulär som skapar bolaget en gång till.
  await sida.goBack();
  await sida.waitForURL(`${adress}/chef/bolag`);
  await innehall.getByRole('link', { name: NYTT.namn, exact: true }).click();
  await sida.waitForURL(`${adress}/chef/bolag/${NYTT.slug}`);

  await provaScenerna(sida, adress, pool);
  await provaChefensTeam(sida, adress);
}

/** Bolagets administratör: ingen roll att välja, och en inbjudan som går att dra tillbaka. Webbläsaren är en äldre, som inte säger hur långt bakåt det gick. */
export async function provaErtTeam(sida: Page, adress: string): Promise<void> {
  const innehall = sida.getByRole('main');
  await sida.addInitScript('delete globalThis.navigation;');
  await sida.goto(`${adress}/spelbolag/${PROVBOLAG.slug}`);
  await sida.getByRole('navigation').first().getByRole('link', { name: team.rubrik }).click();
  await sida.waitForURL(`${adress}/spelbolag/${PROVBOLAG.slug}/team`);
  await provaSidan(sida, [bjudIn.knapp], [bjudIn.epost]);

  const epost = 'lasare@provbolaget.test';
  const bjud = async (): Promise<void> => {
    await innehall.getByLabel(bjudIn.epost).fill(epost);
    await innehall.getByRole('button', { name: bjudIn.knapp, exact: true }).click();
  };
  await innehall.getByLabel(bjudIn.epost).fill(epost);
  // Frågan kommer före utloggningen. Annars hade nästa steg hamnat på inloggningen.
  await sida.getByRole('button', { name: 'Logga ut' }).click();
  const fragan = sida.getByRole('alertdialog', { name: osparat.rubrik });
  const stanna = async (): Promise<void> => {
    await fragan.getByRole('button', { name: osparat.stanna }).click();
    await fragan.waitFor({ state: 'detached' });
    assert.deepEqual([sida.url(), await innehall.getByLabel(bjudIn.epost).inputValue()], [`${adress}/spelbolag/${PROVBOLAG.slug}/team`, epost]);
  };
  await stanna();
  await provaMenynMedOsparat(sida, fragan, stanna);
  // Två gånger: den andra frågan får inte vänta på något från den första.
  for (const varv of [1, 2]) {
    await sida.evaluate('history.back()');
    await stanna();
    assert.ok(await innehall.getByRole('button', { name: bjudIn.knapp, exact: true }).isEnabled(), `varv ${varv}`);
  }
  await innehall.getByRole('button', { name: bjudIn.knapp, exact: true }).click();
  await innehall.getByText(bjudIn.mejletAv(epost)).waitFor();
  // Kontot som provar är administratör, så den enda läsaren är den som bjöds in.
  const raden = innehall.getByRole('list', { name: team.lista }).getByRole('listitem').filter({ hasText: team.roll.member });
  await raden.getByText(team.lage.invited, { exact: true }).waitFor();
  assert.match(await enRad(raden), new RegExp(`^l\\*\\*\\*@provbolaget\\.test ${team.roll.member}`));

  const { knapp, fraga, klart } = andra.dra_tillbaka;
  await provaFragan(sida, raden.getByRole('button', { name: knapp }), { ja: knapp, text: fraga, rutt: `/api/spelbolag/${PROVBOLAG.slug}/team/medlem` });
  await innehall.getByText(klart).waitFor();
  await raden.getByText(team.lage.suspended, { exact: true }).waitFor();
  assert.equal(await raden.getByRole('button').innerText(), andra.slapp_in.knapp);

  // En avstängd går inte att bjuda in. Beskedet säger vägen, och Skicka igen finns inte.
  await bjud();
  await innehall.getByText(bjudIn.finns(epost)).waitFor();
  assert.equal(await innehall.getByRole('button', { name: bjudIn.igen }).count(), 0);
}

/** Chefen får veta att bolaget inte finns. Där finns inget att dölja. */
export async function provaOkantBolag(sida: Page, adress: string): Promise<void> {
  const svaret = await sida.goto(`${adress}/chef/bolag/finns-inte`);
  assert.equal(svaret?.status(), 404);
  assert.match(await enRad(sida.getByRole('main')), /Bolaget finns inte/);
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Den synliga texten på en rad. Beloppen har hårda mellanslag. */
const enRad = async (del: Locator): Promise<string> => (await del.innerText()).replaceAll(/\s+/g, ' ').trim();
/** Väntar tills delen har fokus. Rutan lämnar tillbaka det strax efter att den är borta. Kommer det aldrig faller provet. */
const harFokus = (del: Locator): Promise<void> => del.and(del.page().locator(':focus')).waitFor({ timeout: 5000 });

/** Fylls på med varje anrop till rutten, från och med nu. */
function raknaAnrop(sida: Page, rutt: `/api/${string}`): readonly string[] {
  const anrop: string[] = [];
  sida.on('request', (fraga) => {
    if (new URL(fraga.url()).pathname === rutt) anrop.push(fraga.method());
  });
  return anrop;
}

/** På en telefon ligger menyn bakom en knapp. Att öppna den lämnar inte sidan, men Logga ut i den gör det. */
async function provaMenynMedOsparat(sida: Page, fragan: Locator, stanna: () => Promise<void>): Promise<void> {
  const fore = sida.viewportSize()!;
  await sida.setViewportSize({ width: 390, height: 844 });
  const ut = sida.getByRole('banner').getByRole('button', { name: 'Logga ut' });
  await ut.waitFor({ state: 'hidden' });
  await sida.getByRole('banner').getByRole('button', { name: 'Meny' }).click();
  await ut.waitFor();
  assert.equal(await fragan.count(), 0, 'menyn ska gå att öppna utan en fråga');
  await ut.click();
  await stanna();
  await sida.setViewportSize(fore);
}

/** Något är skrivet i faltet. En länk, Logga ut och bakåt ger sidans egen fråga, och en omladdning ger webbläsarens. */
async function provaOsparat(sida: Page, adress: string, falt: Locator): Promise<void> {
  const [har, skrivet] = [sida.url(), await falt.inputValue()];
  const fragan = sida.getByRole('alertdialog', { name: 'Lämna utan att skapa bolaget?' });
  const kvar = async (): Promise<void> => assert.deepEqual([sida.url(), await falt.inputValue()], [har, skrivet]);
  const utloggningar = raknaAnrop(sida, '/api/konto/logga-ut');
  const lanken = sida.getByRole('navigation').first().getByRole('link', { name: 'Översikt' });
  const vagar = [() => lanken.click(), () => sida.getByRole('button', { name: 'Logga ut' }).click(), () => sida.evaluate('history.back()')];
  for (const lamna of vagar) {
    await lamna();
    await fragan.getByRole('button', { name: 'Stanna kvar' }).click();
    await fragan.waitFor({ state: 'detached' });
    await kvar();
  }
  assert.deepEqual(utloggningar, [], 'frågan kom efter utloggningen');

  const [webblasarens] = await Promise.all([sida.waitForEvent('dialog'), sida.evaluate('setTimeout(() => location.reload())')]);
  assert.equal(webblasarens.type(), 'beforeunload');
  await webblasarens.dismiss();
  await kvar();

  // Lämna går dit länken ledde. Tillbaka från listan är formuläret tomt.
  await lanken.click();
  await fragan.getByRole('button', { name: 'Lämna' }).click();
  await sida.waitForURL(`${adress}/chef`);
  await sida.goto(`${adress}/chef/bolag`);
  await sida.getByRole('main').getByRole('link', { name: 'Nytt bolag' }).click();
  await sida.waitForURL(har);
  await sida.locator('main:not(:has(button:disabled))').waitFor();
  assert.equal(await falt.inputValue(), '');
  await falt.fill(skrivet);
}

/**
 * Frågan före en ändring. Den börjar på Avbryt, som ger fokus tillbaka till knappen. Medan ändringen körs går rutan varken att
 * stänga eller att svara på en gång till.
 */
export async function provaFragan(sida: Page, knapp: Locator, { ja, text, rutt }: { ja: string; text: string; rutt: `/api/${string}` }): Promise<void> {
  const rutan = sida.getByRole('alertdialog');
  await knapp.click();
  assert.ok((await enRad(rutan)).includes(text), text);
  await harFokus(rutan.getByRole('button', { name: 'Avbryt' }));
  await sida.keyboard.press('Enter');
  await rutan.waitFor({ state: 'detached' });
  await harFokus(knapp);

  const anrop = raknaAnrop(sida, rutt);
  let slapp = (): void => {};
  const fritt = new Promise<void>((klar) => {
    slapp = klar;
  });
  await sida.route(`**${rutt}`, async (fraga) => {
    await fritt;
    await fraga.continue();
  });
  await knapp.click();
  await rutan.getByRole('button', { name: ja }).click();
  await sida.locator('[role="alertdialog"][aria-busy="true"]').waitFor();
  // Fokus är kvar på knappen, så Enter är ett tryck till.
  for (const tangent of ['Enter', 'Escape']) await sida.keyboard.press(tangent);
  await rutan.getByRole('button', { name: 'Avbryt' }).dispatchEvent('click');
  assert.ok(await rutan.isVisible(), 'rutan stängdes medan ändringen kördes');
  slapp();
  await rutan.waitFor({ state: 'detached' });
  await sida.unroute(`**${rutt}`);
  assert.equal(anrop.length, 1, `${ja} skickades ${anrop.length} gånger`);
}

/** Ta bort en scen och svara på frågan. Scenen läggs in direkt: på riktigt gör studions Lägg ut det. Efteråt har bolaget ingen, som före. */
async function provaScenerna(sida: Page, adress: string, pool: Databaspool): Promise<void> {
  const innehall = sida.getByRole('main');
  await innehall.getByText('Den läggs ut i studion.').waitFor();
  const { rows: [scen] } = await pool.query<{ namn: string }>(
    `WITH ny AS (
       INSERT INTO publish.operator_scenes (operator_id, scene_id, granted_by)
       SELECT o.id, $2, $3 FROM identity.operators o WHERE o.slug = $1 RETURNING scene_id
     ) SELECT s.label AS namn FROM ny JOIN studio.scenes s ON s.id = ny.scene_id`, [NYTT.slug, ID.scener.scen1, ID.konton.scout]);
  assert.ok(scen, 'scenen är inte inlagd');
  await sida.reload();

  const har = innehall.getByRole('list', { name: 'Scener', exact: true });
  const taBort = har.getByRole('button', { name: `Ta bort ${scen.namn}` });
  await taBort.waitFor();
  assert.equal(await har.getByRole('listitem').count(), 1);
  assert.equal(await innehall.getByRole('button', { name: /^Lägg till/ }).count(), 0);

  await provaFragan(sida, taBort, {
    ja: 'Ta bort', text: 'Spel som redan använder scenen fortsätter som vanligt.', rutt: `/api/chef/bolag/${NYTT.slug}/scener`,
  });
  await innehall.getByText('Inga scener än').waitFor();
  assert.equal(sida.url(), `${adress}/chef/bolag/${NYTT.slug}`);
}

/** Den första blir administratör. Samma person en gång till är ett nej, också när rollvalet har bytt till läsare av sig självt. */
async function provaChefensTeam(sida: Page, adress: string): Promise<void> {
  const innehall = sida.getByRole('main');
  await innehall.getByRole('link', { name: team.rubrik, exact: true }).click();
  await sida.waitForURL(`${adress}/chef/bolag/${NYTT.slug}/team`);
  await provaSidan(sida, [bjudIn.knapp], [
    bjudIn.epost, `${team.roll.admin} ${bjudIn.rollrad.admin}`, `${team.roll.member} ${bjudIn.rollrad.member}`,
  ]);

  const administrator = innehall.getByRole('radio', { name: new RegExp(`^${team.roll.admin}`) });
  assert.ok(await administrator.isChecked(), 'den första ska bli administratör');
  const raden = innehall.getByRole('list', { name: team.lista }).getByRole('listitem');
  const epost = 'chef@norra.test';
  const bjud = async (): Promise<void> => {
    await innehall.getByLabel(bjudIn.epost).fill(epost);
    await innehall.getByRole('button', { name: bjudIn.knapp, exact: true }).click();
  };
  await bjud();
  await innehall.getByText(bjudIn.mejletAv(epost)).waitFor();
  await raden.getByText(team.lage.invited, { exact: true }).waitFor();
  assert.match(await enRad(raden), new RegExp(`^c\\*\\*\\*@norra\\.test ${team.roll.admin}`));

  // Rollvalet rörs inte: en har redan rollen, så nu föreslås läsare. Utan mejl hjälper det inte att skicka igen.
  assert.ok(await innehall.getByRole('radio', { name: new RegExp(`^${team.roll.member}`) }).isChecked());
  await bjud();
  await innehall.getByText(bjudIn.inbjuden(epost), { exact: true }).waitFor();
  assert.equal(await innehall.getByRole('button', { name: bjudIn.igen }).count(), 0);
  assert.equal(await raden.count(), 1);
  assert.match(await enRad(raden), new RegExp(team.roll.admin));
}

/** Scouts lobby är den gemensamma. /scout finns också, men där står bara Scouts egna spel. */
async function provaScoutsLobby(sida: Page, adress: string): Promise<void> {
  assert.equal(await sida.getByRole('main').getByRole('link', { name: `${adress}/lobby`, exact: true }).count(), 1);
}

/** Hela adressen hamnar i urklipp. Säger webbläsaren nej, eller saknar den urklipp, står det på sidan med adressen i ett fält. */
async function provaKopiera(sida: Page, adress: string): Promise<void> {
  const innehall = sida.getByRole('main');
  const lobbyn = `${adress}${LOBBYN}`;
  assert.equal(await innehall.getByRole('link', { name: lobbyn, exact: true }).getAttribute('href'), lobbyn);
  await sida.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: adress });
  await innehall.getByRole('button', { name: 'Kopiera', exact: true }).click();
  await innehall.getByRole('button', { name: 'Kopierad', exact: true }).waitFor();
  assert.equal(await sida.evaluate<string>('navigator.clipboard.readText()'), lobbyn);

  const faltet = innehall.getByRole('textbox', { name: 'Kopiera adressen härifrån' });
  const NEKAR = "navigator.clipboard.writeText = () => Promise.reject(new Error('nej'))";
  const SAKNAS = "Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })";
  for (const [gorOm, tillbaka] of [[SAKNAS, 'delete navigator.clipboard'], [NEKAR, 'delete navigator.clipboard.writeText']] as const) {
    await sida.evaluate(gorOm);
    await innehall.getByRole('button', { name: 'Kopierad', exact: true }).click();
    await innehall.getByText('Det gick inte att kopiera.').waitFor();
    assert.equal(await faltet.inputValue(), lobbyn);
    // Går det igen försvinner fältet.
    await sida.evaluate(tillbaka);
    await innehall.getByRole('button', { name: 'Kopiera', exact: true }).click();
    await innehall.getByRole('button', { name: 'Kopierad', exact: true }).waitFor();
    assert.equal(await faltet.count(), 0);
  }
}

type Fokus = { plats: number; antal: number; syns: boolean };
/** Var fokus är, räknat bland allt som syns och går att trycka på eller skriva i, och om det har en ram. Ett rollval är ett enda stopp. */
const FOKUS = `(() => {
  const alla = [...document.querySelectorAll('a[href], button, input, select, textarea')]
    .filter((en) => en.checkVisibility({ visibilityProperty: true }) && (en.type !== 'radio' || en.checked));
  const { outlineStyle, outlineWidth } = getComputedStyle(document.activeElement);
  return { plats: alla.indexOf(document.activeElement), antal: alla.length, syns: outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2 };
})()`;
/** Länkarna i en lista där hela raden är tryckytan. */
const RADLANKAR = `[...document.querySelectorAll('li a')].filter((en) =>
  getComputedStyle(en, '::after').position === 'absolute' && en.closest('li').getBoundingClientRect().height >= 44).map((en) => en.textContent.trim())`;
/** Det i innehållet som går att trycka på men varken har ram, understrykning eller en rad med ram runt sig. */
const UTAN_KANT = `[...document.querySelectorAll('main a, main button')].filter((en) =>
  ![en, en.closest('li') ?? en].some((del) => getComputedStyle(del).borderLeftWidth !== '0px')
  && !getComputedStyle(en).textDecorationLine.includes('underline')).map((en) => en.textContent.trim())`;

/** Etiketten till varje fält på sidan, på en rad. */
const FALTEN = `[...document.querySelectorAll('main :is(input, select, textarea)')].map((en) => (en.labels[0]?.innerText ?? '').replaceAll(/\\s+/g, ' ').trim())`;

/**
 * Det som gäller varje sida här: bara de knappar och fält som provet räknar upp går att ändra något med, och sidan går att använda
 * på telefon, med tangenter och med tvingade färger.
 */
export async function provaSidan(sida: Page, knappar: readonly string[], falt: readonly string[] = []): Promise<void> {
  const vag = new URL(sida.url()).pathname;
  const innehall = sida.getByRole('main');
  // Från början: fokus överst, och Kopiera som den var. En knapp som skickar är avstängd tills skripten är igång.
  await sida.reload();
  await sida.locator('main:not(:has(button:disabled))').waitFor();
  assert.deepEqual(await innehall.getByRole('button').allInnerTexts(), knappar, `${vag} har andra knappar`);
  assert.deepEqual(await sida.evaluate<string[]>(FALTEN), falt, `${vag} har andra fält`);
  assert.equal(await innehall.locator('form').count(), falt.length > 0 ? 1 : 0, vag);

  const { antal } = await sida.evaluate<Fokus>(FOKUS);
  for (let plats = 0; plats < antal; plats += 1) {
    await sida.keyboard.press('Tab');
    assert.deepEqual(await sida.evaluate<Fokus>(FOKUS), { plats, antal, syns: true }, `${vag}: fokus`);
  }
  for (const [width, height] of [[390, 844], [1280, 800]] as const) {
    await sida.setViewportSize({ width, height });
    const hela = await sida.evaluate<string[]>(RADLANKAR);
    const kvar = (await brister(sida)).filter((rad) => !hela.some((namn) => rad.startsWith(`${namn}: `)));
    assert.deepEqual(kvar, [], `${vag} i ${width}`);
  }
  await sida.emulateMedia({ forcedColors: 'active' });
  assert.deepEqual(await sida.evaluate<string[]>(UTAN_KANT), [], `${vag} med tvingade färger`);
  await sida.emulateMedia({ forcedColors: 'none' });
}
