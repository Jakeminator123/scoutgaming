// Hjälpen till klickprovet av bolagets och chefens sidor i start.test.ts. Filen har inga egna prov. Kräver laggUtSpelen.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { ANNAT_BOLAG } from '../../startprogram/matris.ts';
import { FIXTURBOLAG, PROVSPEL } from '../../startprogram/spelen.ts';
import { brister } from './lobbyn.ts';

const LOBBYN = `/${PROVBOLAG.slug}`;
/** Fixturens avstängda bolag. */
const AVSTANGT = { slug: 'bolag-c', namn: 'Bolag C' } as const;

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
    const kortet = korten.getByRole('link', { name: namn });
    assert.equal(await kortet.getAttribute('href'), `${LOBBYN}?bord=${bord}`);
    const text = await enRad(kortet);
    assert.ok(text.startsWith(`${namn} Öppet Gräns ${grans} Språk ${sprak} Rundor 7 dagar 0 Senast publicerat `), text);
  }
  await provaKopiera(sida, adress);
  await provaSidan(sida, ['Kopiera']);

  await korten.getByRole('link', { name: PROVSPEL[0].namn }).click();
  await sida.waitForURL(`${adress}${LOBBYN}?bord=${PROVSPEL[0].adress}`);
  await sida.getByRole('region', { name: 'Ditt val' }).getByText(PROVSPEL[0].namn).waitFor();

  await sida.goto(`${adress}/spelbolag/scout`);
  await provaScoutsLobby(sida, adress);
}

/** Någon annans bolag, ett avstängt och ett som inte finns: samma sida, utan ett ord om bolaget. */
export async function provaNekade(sida: Page, adress: string): Promise<void> {
  const svaren: string[] = [];
  for (const slug of ['bolag-a', AVSTANGT.slug, ANNAT_BOLAG, 'finns-inte']) {
    const svaret = await sida.goto(`${adress}/spelbolag/${slug}`);
    svaren.push(`${svaret?.status()} ${await sida.title()} ${await enRad(sida.locator('body'))}`);
    const html = await sida.content();
    for (const ord of [...FIXTURBOLAG.flatMap(({ namn, spel }) => [namn, spel]), AVSTANGT.namn, 'Annat bolag']) {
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
  assert.match(await enRad(innehall), /Allt spel är med demokrediter\./);

  const raden = async (namn: string): Promise<string> =>
    enRad(innehall.getByRole('listitem').filter({ has: sida.getByRole('link', { name: namn, exact: true }) }));
  for (const namn of ['Scout', ...FIXTURBOLAG.map((bolag) => bolag.namn)]) assert.match(await raden(namn), /Läge Aktivt/, namn);
  assert.match(await raden(AVSTANGT.namn), /Läge Avstängt/);
  // Ingen har spelat hos Provbolaget. Det är noll, och inte samma sak som att talen inte gick att läsa.
  assert.match(await raden(PROVBOLAG.namn), /Läge Aktivt Öppna spel 2 Resultat 7 dagar 0,00 kr$/);
  await provaSidan(sida, []);

  await innehall.getByRole('link', { name: PROVBOLAG.namn, exact: true }).click();
  await sida.waitForURL(`${adress}/chef/bolag/${PROVBOLAG.slug}`);
  assert.equal(await sida.getByRole('heading', { level: 1 }).innerText(), PROVBOLAG.namn);
  assert.equal(await sida.getByRole('navigation').first().locator('[aria-current="page"]').innerText(), 'Bolag');
  assert.equal(await innehall.getByRole('link', { name: `${adress}${LOBBYN}`, exact: true }).count(), 1);
  for (const { namn } of PROVSPEL) assert.match(await enRad(innehall.getByRole('listitem').filter({ hasText: namn })), /Öppet/, namn);
  assert.doesNotMatch(await enRad(innehall), /Kunde inte läsas|Inga scener än/);
  await provaSidan(sida, ['Kopiera']);

  await sida.goto(`${adress}/chef/bolag/scout`);
  await provaScoutsLobby(sida, adress);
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
/** Var fokus är, räknat bland allt som syns och går att trycka på, och om det har en ram. */
const FOKUS = `(() => {
  const alla = [...document.querySelectorAll('a[href], button')].filter((en) => en.checkVisibility({ visibilityProperty: true }));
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

/** Det som gäller varje sida här: inget går att ändra, och den går att använda på telefon, med tangenter och med tvingade färger. */
async function provaSidan(sida: Page, knappar: readonly string[]): Promise<void> {
  const vag = new URL(sida.url()).pathname;
  const innehall = sida.getByRole('main');
  // Från början: fokus överst, och Kopiera som den var.
  await sida.reload();
  assert.deepEqual(await innehall.getByRole('button').allInnerTexts(), knappar, `${vag} har andra knappar`);
  assert.equal(await innehall.locator('form, input, select, textarea').count(), 0, vag);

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
