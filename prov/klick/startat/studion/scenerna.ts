// Stegen för att spara en scen, till gra-studion.test.ts: spara i steg 4 med bara tangentbordet, omladdningen, Ångra, kortet i Dina
// scener, och krocken i två flikar. Inga egna prov. Stegen väntar på text och val, aldrig på 3D-scenen eller en tid.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from 'playwright-core';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { STUDION } from '../../startprogram/matris.ts';
import { GRA_STUDION, oppnaRaden, tabbaTill, valdI, valen } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';

const NAMN = 'Provscen A';
const SCENLISTAN = `${STUDION}/bibliotek/scener`;
const [FORST, NASTA, TREDJE] = [BORDEN[0]!.id, BORDEN[1]!.id, BORDEN[2]!.id];

/** Steg 4 i en flik, med fälten och knapparna i raden Spara. */
function steg4(sida: Page) {
  const innehall = sida.getByRole('main');
  const falt = innehall.getByLabel('Scenens namn');
  const spara = innehall.getByRole('button', { name: 'Spara', exact: true });
  const aktiv = (en: Locator): Promise<void> => en.and(sida.locator(':enabled')).waitFor();
  return {
    innehall, falt, spara, aktiv,
    sparat: () => innehall.getByText('Sparat', { exact: true }).waitFor(),
    /** Scenen är hämtad: namnet står i fältet, och Spara går att trycka på. */
    hamtad: async (): Promise<void> => {
      await falt.and(sida.locator(`[value="${NAMN}"]`)).waitFor();
      await aktiv(spara);
    },
    tryck: async (namn: string): Promise<void> => {
      const knapp = innehall.getByRole('button', { name: namn, exact: true });
      await aktiv(knapp);
      await tabbaTill(sida, knapp, namn);
      await sida.keyboard.press('Enter');
    },
    /** Bordet intill i listan, med piltangenten. */
    bytBord: async (till: string, pil = 'ArrowDown'): Promise<void> => {
      await oppnaRaden(sida, 'Bord');
      await tabbaTill(sida, valdI(sida, 'Välj bord'), 'Borden');
      await sida.keyboard.press(pil);
      await sida.waitForURL((nu) => nu.searchParams.get('bord') === till);
    },
    felfri: async (vad: string): Promise<void> => assert.deepEqual(await brister(sida), [], vad),
  };
}

const DELARNA = join(import.meta.dirname, '../../../../ytor/studio/.next/static/chunks');
/**
 * 3D-kodens filer i bygget. Stegen håller inne dem, och då står scenen kvar på Hämtar scenen. Den har egna prov, och att rita
 * den hade tagit mer tid än allt annat här.
 */
function tredimension(): string[] {
  const filer = readdirSync(DELARNA).filter((fil) => fil.endsWith('.js') && readFileSync(join(DELARNA, fil), 'utf8').includes('WebGLRenderer'));
  assert.ok(filer.length > 0, '3D-koden finns inte i bygget');
  return filer;
}

/** Kräver en inloggad utvecklare. Lämnar en sparad scen efter sig. */
export async function provaScenerna(sida: Page, adress: string): Promise<void> {
  const adresser: string[] = [];
  const skickat: string[] = [];
  const folj = (flik: Page): void => void flik.on('request', (fraga) => {
    adresser.push(decodeURIComponent(fraga.url()));
    if (fraga.method() !== 'GET') skickat.push(`${fraga.method()} ${new URL(fraga.url()).pathname.replace(/[0-9a-f-]{36}/, '…')}`);
  });
  folj(sida);
  const ett = steg4(sida);
  for (const fil of tredimension()) await sida.context().route(`**/${fil}`, () => {});

  // Namnet och ett bord, två tryck på Spara, och allt är kvar efter en omladdning.
  // Svaret hålls tills båda trycken är gjorda. Annars hade det andra kunnat bli en sparning till på en snabb dator.
  const bada = Promise.withResolvers<void>();
  await sida.route('**/studio/api/scener', async (fraga) => {
    await bada.promise;
    await fraga.continue();
  });
  // 3D-filerna hålls inne för alltid. Begärs de före load kommer load aldrig, så stegen väntar bara på sidans egen kod.
  await sida.goto(`${adress}${GRA_STUDION}?bord=${FORST}`, { waitUntil: 'domcontentloaded' });
  // Fältet går att skriva i när Spara går att trycka på.
  await ett.aktiv(ett.spara);
  assert.equal(await ett.falt.getAttribute('name'), null);
  await tabbaTill(sida, ett.falt, 'Scenens namn');
  await sida.keyboard.type(NAMN);
  await ett.bytBord(NASTA);
  await ett.tryck('Spara');
  await sida.keyboard.press('Enter');
  bada.resolve();
  await ett.sparat();
  await sida.waitForURL((nu) => nu.searchParams.has('scen'));
  assert.deepEqual(skickat, ['POST /studio/api/scener']);
  const sparad = valen(sida);
  await sida.reload({ waitUntil: 'domcontentloaded' });
  await ett.hamtad();
  assert.deepEqual(valen(sida), sparad);

  // Ett annat bord, och Ångra tar tillbaka det sparade.
  await ett.bytBord(TREDJE);
  await ett.tryck('Ångra');
  await sida.waitForURL((nu) => nu.searchParams.get('bord') === NASTA);
  assert.deepEqual(valen(sida), sparad);

  // En flik till, i en telefons bredd: kortet i Dina scener, och därifrån tillbaka till scenen.
  const flik = await sida.context().newPage();
  flik.setDefaultTimeout(30_000);
  await flik.setViewportSize({ width: 390, height: 844 });
  folj(flik);
  const fel: string[] = [];
  flik.on('pageerror', (handelse) => fel.push(handelse.message));
  const tva = steg4(flik);
  await flik.goto(`${adress}${SCENLISTAN}`);
  const kortet = (lista: string) => flik.getByRole('list', { name: lista, exact: true }).getByRole('listitem')
    .filter({ has: flik.getByRole('heading', { name: NAMN, exact: true }) });
  const oppna = kortet('Scener').getByRole('link', { name: 'Öppna' });
  await kortet('Scener').getByText('Utkast', { exact: true }).waitFor();
  await tva.felfri('Dina scener');
  // Kortet byter lista, och fokus följer med till raden som säger det.
  const beskedet = (text: string): Promise<void> => flik.locator('output:focus').filter({ hasText: text }).waitFor();
  await tva.tryck(`Lägg undan ${NAMN}`);
  await beskedet(`${NAMN} är undanlagd.`);
  await kortet('Undanlagda').waitFor();
  await tva.tryck(`Ta tillbaka ${NAMN}`);
  await beskedet(`${NAMN} är tillbaka.`);
  await tabbaTill(flik, oppna, 'Öppna');
  await flik.keyboard.press('Enter');
  await flik.waitForURL((nu) => nu.pathname === GRA_STUDION);
  await tva.hamtad();
  assert.deepEqual(valen(flik), sparad);
  await tva.felfri('steg 4');

  // Båda flikarna byter till var sitt bord och sparar, och den andra får krocken.
  await ett.bytBord(TREDJE);
  await ett.tryck('Spara');
  await ett.sparat();
  await tva.bytBord(FORST, 'ArrowUp');
  skickat.length = 0;
  await tva.tryck('Spara');
  await tva.innehall.getByRole('heading', { name: 'Scenen har ändrats i en annan flik' }).waitFor();
  assert.deepEqual(skickat, ['PUT /studio/api/scener/…']);
  // Utkastet ligger kvar, och Spara är låst tills man har valt.
  assert.equal(valen(flik).bord, FORST);
  assert.ok(await tva.spara.isDisabled());
  await tva.innehall.getByRole('radio', { name: 'Det sparade' }).waitFor();
  await tva.felfri('krocken');
  await tva.innehall.getByRole('radio', { name: 'Ditt' }).focus();
  await flik.keyboard.press('Space');
  await tva.tryck('Spara');
  await tva.sparat();

  // Listan har det som sparades sist. På en telefon ligger menyn bakom en knapp. Namnet stod aldrig i en adress.
  const huvudet = flik.getByRole('banner');
  await tabbaTill(flik, huvudet.getByRole('button', { name: 'Meny' }), 'Meny');
  await flik.keyboard.press('Enter');
  await tabbaTill(flik, huvudet.getByRole('link', { name: 'Dina scener' }), 'Dina scener');
  await flik.keyboard.press('Enter');
  await flik.waitForURL(`${adress}${SCENLISTAN}`);
  assert.match((await oppna.getAttribute('href'))!, new RegExp(`[?&]bord=${FORST}&.*[.]3$`));
  await flik.close();
  assert.deepEqual(fel, []);
  assert.deepEqual(adresser.filter((en) => en.includes('Provscen')), []);
}
