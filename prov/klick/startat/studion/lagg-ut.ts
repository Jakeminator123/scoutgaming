// Stegen för att lägga ut en scen, till gra-studion.test.ts: från steg 4 till Scouts lobby med bara tangentbordet. Inga egna prov.
// 3D-scenen visas först i steg 5, där bilden av den tas. Stegen väntar på text, val och scenens läge, aldrig på en tid.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Databaspool } from '@scout/grund-databas';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import type { Locator, Page } from 'playwright-core';
import { laggInStartinnehallet } from '../../demo/startinnehall.ts';
import { skrivDockmapp } from '../../startprogram/dockmapp.ts';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { STUDION } from '../../startprogram/matris.ts';
import type { Startat } from '../../startprogram/typer.ts';
import { GRA_STUDION, tabbaTill, valdI } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';

const NAMN = 'Provscen A';
const STEG_5 = `${STUDION}/5-lagg-ut`;
const SCOUTS_LOBBY = '/lobby?bolag=scout';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-/i;
const DELARNA = join(import.meta.dirname, '../../../../ytor/studio/.next/static/chunks');

/** Startinnehållet med provdockan, som en scen behöver för att gå att lägga ut. Filerna sparas inte: studion visar startprogrammets egna. */
export async function laggInProvdockan({ databas, konton: [scout] }: Pick<Startat, 'databas' | 'konton'>, pool: Databaspool): Promise<void> {
  const { rows: [konto] } = await pool.query<{ id: string }>('SELECT account_id AS id FROM identity.account_logins WHERE name_key = $1', [scout!.namn]);
  const docka = await mkdtemp(join(tmpdir(), 'scout-provdocka-'));
  try {
    await skrivDockmapp(docka);
    await laggInStartinnehallet({ databas, kontoId: konto!.id, docka });
  } finally {
    await rm(docka, { recursive: true, force: true });
  }
}

/** 3D-kodens filer i bygget hålls inne, som i scenerna.ts, tills svaret körs. Scenen i steg 4 har egna prov, och står här kvar på Hämtar scenen. */
async function hallInne3d(sida: Page): Promise<() => Promise<void>> {
  const filer = (await readdir(DELARNA)).filter((fil) => fil.endsWith('.js'));
  const tunga: string[] = [];
  for (const fil of filer) if ((await readFile(join(DELARNA, fil), 'utf8')).includes('WebGLRenderer')) tunga.push(fil);
  assert.ok(tunga.length > 0, '3D-koden finns inte i bygget');
  for (const fil of tunga) await sida.context().route(`**/${fil}`, () => {});
  return async () => {
    for (const fil of tunga) await sida.context().unroute(`**/${fil}`);
  };
}

/** Spelets kort i lobbyn har scenens egen bild, i måttet som studion tog den i. En bild som inte laddar har bredden 0. */
async function bildenPaKortet(sida: Page): Promise<void> {
  const bilden = sida.getByRole('main').getByRole('listitem').filter({ hasText: NAMN }).locator('img');
  await bilden.scrollIntoViewIfNeeded();
  const matt = await bilden.evaluate(async (en) => {
    const bild = en as unknown as { decode(): Promise<void>; naturalWidth: number; naturalHeight: number };
    await bild.decode().catch(() => {});
    return [bild.naturalWidth, bild.naturalHeight];
  });
  assert.deepEqual(matt, [1280, 720], 'scenens bild i lobbyn');
}

/** Kräver en inloggad utvecklare och provdockan ur laggInProvdockan. Lämnar en utlagd scen och ett öppet spel hos Scout efter sig. */
export async function provaLaggUt(sida: Page, adress: string): Promise<void> {
  const adresser: string[] = [];
  const skickat: string[] = [];
  sida.on('request', (fraga) => {
    adresser.push(decodeURIComponent(fraga.url()));
    if (fraga.method() === 'POST' && /\/(?:stillbild|lagg-ut)$/.test(fraga.url())) skickat.push(new URL(fraga.url()).pathname.replace(/[0-9a-f-]{36}/, '…'));
  });
  const slapp3d = await hallInne3d(sida);
  const innehall = sida.getByRole('main');
  const tryck = async (mal: Locator, vad: string, tangent = 'Enter'): Promise<void> => {
    await tabbaTill(sida, mal, vad);
    await sida.keyboard.press(tangent);
  };
  const aktiv = (en: Locator): Promise<void> => en.and(sida.locator(':enabled')).waitFor();

  // Steg 4: ett namn och en annan färg bakom bordet, och Spara.
  const spara = innehall.getByRole('button', { name: 'Spara', exact: true });
  // 3D-filerna hålls inne så länge sidan finns. Begärs de före load kommer load aldrig, så inget steg här väntar på den.
  await sida.goto(`${adress}${GRA_STUDION}?bakgrund=${FASTA[0].id}`, { waitUntil: 'domcontentloaded' });
  await aktiv(spara);
  await tabbaTill(sida, innehall.getByLabel('Scenens namn'), 'Scenens namn');
  await sida.keyboard.type(NAMN);
  await tryck(valdI(sida, 'Välj bakgrund'), 'Bakgrunderna', 'ArrowDown');
  await sida.waitForURL((nu) => nu.searchParams.get('bakgrund') === FASTA[1]!.id, { waitUntil: 'commit' });
  await tryck(spara, 'Spara');
  await innehall.getByText('Sparat', { exact: true }).waitFor();

  // Härifrån får 3D-koden komma: steg 5 är en egen sida, och den ska få visa scenen med en tom konsol.
  await slapp3d();
  // Steg 5 känner scenen ur fliken. Scout är förvalt, och ett bolag till väljs med mellanslag.
  await tryck(innehall.getByRole('link', { name: 'Nästa: Lägg ut' }), 'Nästa: Lägg ut');
  await sida.waitForURL(`${adress}${STEG_5}`, { waitUntil: 'commit' });
  await innehall.getByRole('heading', { level: 2, name: NAMN, exact: true }).waitFor();
  const bolaget = (namn: string): Locator => innehall.getByRole('checkbox', { name: namn, exact: true });
  assert.ok(await bolaget('Scout').isChecked());
  assert.equal(await bolaget(PROVBOLAG.namn).isChecked(), false);
  await innehall.getByText('Scout får ett nytt spel med scenens namn. Det öppnas direkt.').waitFor();
  await tryck(bolaget(PROVBOLAG.namn), PROVBOLAG.namn, 'Space');
  await innehall.getByText(`${PROVBOLAG.namn} får scenen bland sina val i Nytt spel.`).waitFor();

  const { width, height } = sida.viewportSize()!;
  const smalt = async (vad: string): Promise<void> => {
    for (const bredd of [390, 320]) {
      await sida.setViewportSize({ width: bredd, height: 844 });
      assert.deepEqual(await brister(sida), [], `${vad} i ${bredd} punkter`);
    }
    await sida.setViewportSize({ width, height });
  };
  await smalt('före trycket');

  // Bilden tas bara när dealern, bordet och bakgrunden syns.
  const scenen = innehall.locator('canvas[data-scen="klar"], canvas[data-scen="ingen"]');
  await scenen.waitFor();
  assert.equal(await scenen.getAttribute('data-scen'), 'klar', 'scenen i steg 5');
  assert.equal(await innehall.getByText('Scenen läggs ut utan egen bild.').count(), 0);

  // Dubbelt Enter är ett tryck. Rubriken tar över fokus från knappen, och kvittot säger utläggningens nummer.
  await tryck(innehall.getByRole('button', { name: 'Lägg ut', exact: true }), 'Lägg ut');
  await sida.keyboard.press('Enter');
  await innehall.locator('h2:focus').filter({ hasText: 'Scenen är utlagd' }).waitFor();
  await innehall.getByText('Utläggning 1', { exact: true }).waitFor();
  await innehall.getByText(`Scout har ett nytt spel, ${NAMN}. Det är öppet nu.`).waitFor();
  assert.deepEqual(await innehall.getByRole('heading', { name: 'De här bolagen har scenen' }).locator('xpath=..').getByRole('listitem').allInnerTexts(), ['Scout', PROVBOLAG.namn]);
  assert.deepEqual(skickat, ['/studio/api/scener/…/stillbild', '/studio/api/scener/…/lagg-ut']);
  const texten = await innehall.innerText();
  assert.doesNotMatch(texten, UUID);
  assert.doesNotMatch(texten, /version/i);
  await smalt('kvittot');

  // Spelet är öppet i Scouts lobby. Scenens namn stod aldrig i en adress från studion.
  await tryck(innehall.getByRole('link', { name: 'Till Scouts lobby', exact: true }), 'Till Scouts lobby');
  await sida.waitForURL(`${adress}${SCOUTS_LOBBY}`, { waitUntil: 'commit' });
  await sida.getByRole('main').getByText(NAMN, { exact: true }).first().waitFor();
  await bildenPaKortet(sida);
  assert.deepEqual(adresser.filter((en) => en.includes('Provscen')), []);
}
