// Stegen på att klicka ett kort i den grå studion, till gra-studion.test.ts: tre kort med tangentbordet, en rörelse som saknas, och hand
// 4, med provdockan. Filen har inga egna prov.
import assert from 'node:assert/strict';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Page } from 'playwright-core';
import { DOCKFILER } from '../../startprogram/filerna.ts';
import { bilden, GRA_STUDION, nyBild, sparaBilden, tabbaTill, valen, vantaPaScenen } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';

const rutan = (plats: number): string => `ge-kort.p${plats}.h1.k1`;
const given = (plats: number): string => `${rutan(plats)}.A2.3-A2.3`;
/** Så mycket ska någon ruta i bilden skilja från det tomma bordet. Samma gräns som i gra-studio.ts. */
const ANNAN = 30;

/** Bildernas klocka går fyra gånger fortare, av samma skäl som i spela-pa-kartan.ts. Rörelserna spelas ändå från början till slut. */
const spolaFram = (sida: Page): Promise<unknown> =>
  sida.addInitScript(() => {
    type Bildruta = (nu: number) => void;
    const fonstret = globalThis as unknown as { requestAnimationFrame(svara: Bildruta): number };
    const vanlig = fonstret.requestAnimationFrame.bind(globalThis);
    fonstret.requestAnimationFrame = (svara) => vanlig((nu) => svara(nu * 4));
  });

type Spelat = { readonly spelade: string; readonly bild: readonly number[] };

/** Väntar tills tryck nummer `varv` är klart. Vad som spelades och bilden läses i samma anrop, utan gräns i tid för dockan. */
async function spelatKlart(sida: Page, varv: number): Promise<Spelat> {
  const klart = await sida.waitForFunction((nr) => {
    type Penna = { drawImage(...allt: unknown[]): void; getImageData(...matt: number[]): { data: Iterable<number> }; imageSmoothingQuality: string };
    type Del = { dataset: Record<string, string | undefined>; width: number; height: number; getContext(vad: '2d'): Penna };
    const { document } = globalThis as unknown as { document: { querySelector(vad: string): Del | null; createElement(vad: 'canvas'): Del } };
    const scenen = document.querySelector('canvas[data-scen]');
    const { spelning, spelade = '', varv: nu } = document.querySelector('[data-varv]')?.dataset ?? {};
    // Ett fel blir aldrig klart. Det sägs direkt, i stället för att provet väntar ut sin tid.
    if (scenen?.dataset.scen === 'fel' || spelning === 'fel') return { spelade: 'Dockan eller scenen gick inte att visa.', bild: [] };
    if (!scenen || spelning !== 'klar' || Number(nu) !== nr) return null;
    const liten = document.createElement('canvas');
    [liten.width, liten.height] = [48, 27];
    const penna = liten.getContext('2d');
    penna.imageSmoothingQuality = 'high';
    penna.drawImage(scenen, 0, 0, 48, 27);
    return { spelade, bild: [...penna.getImageData(0, 0, 48, 27).data] };
  }, varv);
  return (await klart.jsonValue())!;
}

/**
 * Öppnar steg 4 på en smal skärm och nivån Enkel, och väntar på scenen. Kräver en inloggad utvecklare. Bildernas klocka går fyra
 * gånger fortare, och *Visa som* har fokus efteråt.
 */
export async function oppnaEnkel(sida: Page, adress: string): Promise<void> {
  await spolaFram(sida);
  await sida.setViewportSize({ width: 390, height: 844 });
  const sidan = `${adress}${GRA_STUDION}`;
  // Datorn i CI har inget grafikkort. Koden som sidan hämtar efteråt, 3D-koden, väntar tills Enkel är vald. Annars byggs scenen
  // två gånger, först med skuggor, och det tar fyra sekunder till.
  const html = sida.waitForResponse(sidan).then((svar) => svar.text());
  const { promise: valt, resolve: slapp3d } = Promise.withResolvers<void>();
  await sida.route('**/_next/static/chunks/*.js', async (hamtning) => {
    if (!(await html).includes(new URL(hamtning.request().url()).pathname)) await valt;
    await hamtning.continue();
  });
  await sida.goto(sidan);
  // Visa som står efter Visa mer på en smal skärm först när sidans kod är igång, så trycket tar.
  const visaSom = sida.locator('xpath=//button[normalize-space()="Visa mer"]/following::fieldset[legend="Visa som"]');
  await visaSom.getByRole('radio', { name: 'Enkel', exact: true }).check();
  slapp3d();
  await vantaPaScenen(sida, FASTA[0].id);
}

/** Kräver en inloggad utvecklare. `fel` är det som har stått i konsolen. */
export async function provaKlickaKort(sida: Page, adress: string, fel: () => readonly string[]): Promise<void> {
  const hamtade: string[] = [];
  sida.on('request', (fraga) => {
    const { pathname } = new URL(fraga.url());
    if (pathname.startsWith(DOCKFILER)) hamtade.push(pathname.slice(DOCKFILER.length));
  });
  await sparaBilden(sida);
  await oppnaEnkel(sida, adress);
  const tomt = await bilden(sida);

  // Bara tangentbordet: ett steg bakåt till Visa mer, in i rutnätet, och nedåt mellan platserna.
  const visaMer = sida.getByRole('button', { name: 'Visa mer', exact: true });
  await sida.keyboard.press('Shift+Tab');
  assert.ok(await visaMer.evaluate((en) => en === en.ownerDocument.activeElement), 'Visa mer har inte fokus');
  await sida.keyboard.press('Enter');
  const forsta = sida.locator(`[data-ruta="${rutan(1)}"]`);
  await forsta.waitFor();
  assert.equal(await forsta.getAttribute('aria-label'), 'Kort 1 till plats 1, finns');
  await tabbaTill(sida, forsta, 'Rutnätet');
  assert.deepEqual(hamtade, [], 'något av dockan hämtades före trycket');

  for (const [nr, plats] of [1, 4, 7].entries()) {
    if (nr > 0) for (let steg = 0; steg < 3; steg++) await sida.keyboard.press('ArrowDown');
    await sida.keyboard.press('Enter');
    const { spelade, bild } = await spelatKlart(sida, nr + 1);
    assert.equal(spelade, given(plats));
    if (nr > 0) continue;
    const storst = Math.max(...bild.map((varde, i) => Math.abs(varde - tomt[i]!)));
    assert.ok(storst >= ANNAN, `Bilden är som det tomma bordet. Den största skillnaden är ${storst}.`);
  }
  assert.equal(hamtade.filter((fil) => fil === 'docka.glb').length, 1, 'dockan hämtas en gång');
  assert.equal(await sida.getByText(/gick inte att hämta/).count(), 0);
  // Före nästa steg: Chrome skriver en egen rad om varje 404.
  assert.deepEqual(fel(), []);

  // Hand 2 finns i listan, men provdockan har ingen sådan rörelse.
  await sida.getByRole('radio', { name: 'Hand 2', exact: true }).check();
  const utan = sida.locator('[data-ruta^="ge-kort."][data-ruta*=".h2."][data-lage="finns"]').first();
  const [id, upplast] = [(await utan.getAttribute('data-ruta'))!, (await utan.getAttribute('aria-label'))!];
  await utan.click();
  const { spelade } = await spelatKlart(sida, 4);
  assert.ok(spelade.startsWith(`${id}.`), spelade);
  // Raden säger vilken rörelse det gäller, och att kortet ligger där ändå.
  await sida.getByText(`Rörelsen gick inte att hämta: ${upplast.replace(/, finns$/, '')}`).filter({ hasText: 'Kortet läggs ändå.' }).waitFor();
  const nya = fel();
  assert.ok(nya.length > 0 && nya.every((rad) => rad.includes(DOCKFILER + id) && /\b404\b/.test(rad)), nya.join('\n'));

  // Den sista handen har egna kort på alla platser, och delningen som skapar den.
  await sida.getByRole('radio', { name: 'Hand 4', exact: true }).check();
  for (const ruta of ['ge-kort.p1.h4.k2', 'ge-kort.p7.h4.k2', 'dela.p7.h4']) await sida.locator(`[data-ruta="${ruta}"][data-lage="finns"]`).waitFor();
  assert.equal(await sida.locator('[data-ruta*=".h2"]').count(), 0);

  // Resten av sidan fungerar, och allt ryms med Visa mer öppet.
  const fore = await bilden(sida);
  await sida.getByRole('group', { name: 'Välj bord' }).getByRole('radio').nth(1).check();
  await nyBild(sida, fore, 'Bord');
  assert.equal(valen(sida).bord, BORDEN[1]!.id);
  for (const width of [390, 320]) {
    await sida.setViewportSize({ width, height: 844 });
    assert.equal(await visaMer.getAttribute('aria-expanded'), 'true');
    assert.deepEqual(await brister(sida), [], `${width} punkter`);
  }

  // Listan över det som saknas är dockans. Under Film får den inte se ut att gälla filmdealern.
  const dockansLista = sida.getByText('En runda går att spela utan det här:');
  assert.equal(await dockansLista.count(), 1);
  await sida.getByRole('radio', { name: 'Film', exact: true }).check();
  await sida.getByText('Vad som saknas bland filmklippen visas inte här än.').waitFor();
  assert.equal(await dockansLista.count(), 0);
}
