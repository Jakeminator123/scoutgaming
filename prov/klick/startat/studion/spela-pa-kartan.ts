// Stegen till dealern.test.ts: spela det valda klippet och dess grannar på kartan i steg 3, med provdockan. Filen har inga egna prov.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { KARTSTEGET } from './kartan.ts';
import { brister } from '../sidan/lobbyn.ts';

const GIVEN = 'ge-kort.p4.h1.k1';
const given = (plats: number): string => `ge-kort.p${plats}.h1.k1.A2.3-A2.3`;
/** Provdockan har ingen egen rörelse för det, så startprogrammet svarar 404. */
const SAKNAS = { id: 'dra-kort', namn: 'Dra ett kort ur skon' };

/**
 * Sidans bilder får en klocka som går fyra gånger fortare, så att fyra rörelser inte tar åtta sekunder av klickjobbet. Varje
 * rörelse spelas ändå från början till slut, i samma ordning. Dockans riktiga fart prövas i visning/scen3d.
 */
const spolaFram = (sida: Page): Promise<unknown> =>
  sida.addInitScript(() => {
    type Bildruta = (nu: number) => void;
    const fonstret = globalThis as unknown as { requestAnimationFrame(svara: Bildruta): number };
    const vanlig = fonstret.requestAnimationFrame.bind(globalThis);
    fonstret.requestAnimationFrame = (svara) => vanlig((nu) => svara(nu * 4));
  });

/** Vad som har spelats när följd nummer `varv` är klar. Attributen läses i samma stund, och en långsam dator får ta tid på sig. */
async function spelatKlart(sida: Page, varv: number): Promise<string> {
  const klart = await sida.waitForFunction((nr) => {
    const { document } = globalThis as unknown as { document: { querySelector(vad: string): { dataset: Record<string, string> } | null } };
    const { scen, spelning, varv: nu, spelade } = document.querySelector('canvas[data-varv]')?.dataset ?? {};
    if (scen === 'fel') return 'Scenen gick inte att visa.';
    return spelning === 'klar' && Number(nu) === nr ? spelade : null;
  }, varv);
  return (await klart.jsonValue())!;
}

/** Kräver en inloggad utvecklare. `fel` är det som har stått i konsolen. */
export async function provaSpelaPaKartan(sida: Page, adress: string, fel: () => readonly string[]): Promise<void> {
  const hamtade: string[] = [];
  sida.on('request', (fraga) => {
    const { pathname } = new URL(fraga.url());
    if (pathname.startsWith('/lokala-filer/')) hamtade.push(pathname);
  });
  await spolaFram(sida);
  await sida.goto(`${adress}${KARTSTEGET}`);
  const klippkortet = (id: string): Locator => sida.locator(`[data-vald="${id}"]`);
  const valj = async (id: string): Promise<void> => {
    // Servern ritar rutorna, så de syns innan sidans kod är igång. Trycket upprepas tills det tar.
    for (let forsok = 0; (await klippkortet(id).count()) === 0; forsok++) {
      assert.ok(forsok < 100, 'Kartan svarar inte på ett tryck.');
      await sida.locator(`[data-ruta="${id}"]`).click();
      await sida.waitForTimeout(50);
    }
  };
  const tryck = (namn: string): Promise<void> => sida.getByRole('button', { name: namn, exact: true }).click();

  await valj(GIVEN);
  await klippkortet(GIVEN).getByRole('button', { name: 'Spela med grannarna', exact: true }).waitFor();
  assert.deepEqual(hamtade, [], 'något hämtades före trycket');

  await tryck('Spela');
  assert.equal(await spelatKlart(sida, 1), given(4));
  await sida.getByText('Klart: Kort 1 till plats 4', { exact: true }).waitFor();
  await tryck('Spela med grannarna');
  assert.equal(await spelatKlart(sida, 2), [3, 4, 5].map(given).join(' '));
  assert.equal(await sida.getByText(/gick inte att hämta/).count(), 0);
  // Före nästa steg: Chrome skriver en egen rad om varje 404.
  assert.deepEqual(fel(), []);

  await valj(SAKNAS.id);
  await tryck('Spela');
  assert.match(await spelatKlart(sida, 3), /^dra-kort\.[\w.-]+$/);
  const raden = sida.getByText(`Rörelsen gick inte att hämta: ${SAKNAS.namn}`, { exact: true });
  await raden.waitFor();
  assert.equal(await sida.getByText(/^Klart:/).count(), 0, 'en rörelse som inte spelades står som klar');
  const nya = fel();
  assert.ok(nya.length > 0 && nya.every((rad) => rad.includes('/lokala-filer/docka/dra-kort.') && /\b404\b/.test(rad)), nya.join('\n'));
  await valj(GIVEN);
  await klippkortet(GIVEN).getByRole('heading', { name: 'Kort 1 till plats 4', exact: true }).waitFor();
  // Bilden och raden hörde till den förra rutan. Ytan är kvar i sidan, så att scenen inte byggs om.
  await sida.locator('canvas[data-varv="3"]').waitFor({ state: 'hidden' });
  assert.deepEqual([await raden.count(), await sida.locator('canvas[data-varv="3"]').count()], [0, 1]);

  await sida.setViewportSize({ width: 320, height: 700 });
  assert.deepEqual(await brister(sida), []);
}
