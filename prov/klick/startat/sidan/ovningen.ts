// Hjälpen till klickprovet av startsidans övningsbord i start.test.ts: en hand blackjack och ett snurr på hjulet går att spela till
// slutet, markerna stämmer med det som står på raden, och inget av det når servern. Reglerna prövas i visning/ovningsspel.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import type { OppenSida } from '../../webblasare.ts';
import { enRad, riktiga } from './allt.ts';
import { brister } from './lobbyn.ts';

/** Det som man börjar med. */
const PASEN = 5000;

const talet = (text: string): number => Number(text.replaceAll(/\D/g, ''));
/** Markerna man har och insatsen på bordet, så som de står i rutan. Ordgränsen skiljer raden Insats från utfallet «Insatsen tillbaka». */
async function markerna(bord: Locator): Promise<{ marker: number; insats: number }> {
  const [marker, insats] = await Promise.all([/^Övningsmarker\b/, /^Insats\b/].map(async (namn) => talet(await enRad(bord.getByRole('paragraph').filter({ hasText: namn })))));
  return { marker: marker!, insats: insats! };
}
/** Vad rundan gav enligt raden, som också skärmläsaren läser. */
async function gav(bord: Locator): Promise<number> {
  const rad = await enRad(bord.getByRole('status'));
  const [, vinst] = /Du vinner ([\d\s]+)\./.exec(rad) ?? [];
  const [, forlust] = /([\d\s]+) till huset\./.exec(rad) ?? [];
  assert.ok(vinst || forlust || rad.includes('Insatsen tillbaka'), rad);
  return vinst ? talet(vinst) : forlust ? -talet(forlust) : 0;
}
const knappen = (bord: Locator, namn: string): Locator => bord.getByRole('button', { name: namn, exact: true });

/** Allt som sidan frågar servern om. Filerna som Next hämtar är sidans egna. */
function lyssna(sida: Page): readonly string[] {
  const fragor: string[] = [];
  sida.on('request', (fraga) => {
    const { pathname } = new URL(fraga.url());
    if (/^\/(?:api|shared-room)\//.test(pathname) || fraga.method() !== 'GET') fragor.push(`${fraga.method()} ${pathname}`);
  });
  sida.on('websocket', (kanal) => fragor.push(`kanal ${new URL(kanal.url()).pathname}`));
  return fragor;
}

export async function provaOvningen({ sida, fel }: OppenSida): Promise<void> {
  const fragor = lyssna(sida);
  for (const [width, height] of [[320, 640], [390, 844], [1280, 800]] as const) {
    await sida.setViewportSize({ width, height });
    assert.deepEqual(await brister(sida), [], `startsidan i ${width}`);
  }

  // Länken sätter en vid bordet och delar den första handen.
  const bord = sida.locator('#blackjack');
  await sida.getByRole('link', { name: 'Sätt dig vid bordet' }).click();
  const [stanna, ny] = [knappen(bord, 'Stanna'), knappen(bord, 'Ny hand')];
  await stanna.or(ny).waitFor();
  // Har någon blackjack är handen redan slut.
  if (await stanna.isVisible()) await stanna.press('Enter');
  await ny.waitFor();
  const efter = await markerna(bord);
  assert.equal(efter.marker + efter.insats, PASEN + (await gav(bord)));

  const hjulet = sida.locator('#roulette');
  await hjulet.scrollIntoViewIfNeeded();
  await knappen(hjulet, 'Röd').click();
  await hjulet.getByRole('combobox', { name: 'Nummer' }).selectOption('17');
  assert.deepEqual(await markerna(hjulet), { marker: PASEN - 200, insats: 200 });
  await knappen(hjulet, 'Snurra').press('Enter');
  await knappen(hjulet, 'Snurra igen').waitFor();
  const sedan = await markerna(hjulet);
  assert.equal(sedan.marker + sedan.insats, PASEN + (await gav(hjulet)));
  assert.equal(await hjulet.getByRole('list').getByRole('listitem').count(), 1, 'numret står i listan');

  await provaUpplastaKort(sida);

  assert.deepEqual(fragor, [], 'övningen frågar aldrig servern');
  assert.deepEqual(riktiga(fel), []);
}

/** När rummet är framme ligger korten på bordet där, och sidans egna syns inte. Skärmläsaren ser inte rummet, så den läser dem på sidan. */
async function provaUpplastaKort(sida: Page): Promise<void> {
  // Provets webbläsare bygger inget rum. Det här är märket som sidan får när det är framme.
  await sida.evaluate("document.querySelector('.rummet').dataset.rum = 'redo'");
  const bord = sida.locator('#trekort');
  await bord.scrollIntoViewIfNeeded();
  await bord.locator('[data-varde="100"]').click();
  await knappen(bord, 'Dela ut').click();
  await knappen(bord, 'Lägg dig').waitFor();
  const [mina, dealerns] = [bord.getByRole('list').nth(0).getByRole('listitem'), bord.getByRole('list').nth(1).getByRole('listitem')];
  const korten = await mina.allInnerTexts();
  assert.equal(korten.length, 3);
  for (const kort of korten) assert.match(kort, /^[\dA-Z]+[♠♥♦♣]$/);
  assert.deepEqual(await dealerns.allInnerTexts(), Array(3).fill('kort med baksidan upp'));
  assert.ok((await bord.locator('.korten-pa-sidan').boundingBox())!.width <= 1, 'korten syns inte två gånger');
}
