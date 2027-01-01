// Stegen till dealern.test.ts: en mottagen docka öppnas ur listan på steg 2, får sina tre bockar och blir godkänd, med bara
// tangentbordet. Inga egna prov. Stegen läser data-docka och data-prov på ytan och väntar aldrig ut rörelserna. Minskad rörelse är på,
// så provet vilar tills någon trycker: att rita tre närbilder utan grafikkort medan man bockar fördubblade tiden.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { DOCKSTEGET } from './ta-emot.ts';

/** Dockan är redan mottagen, men dealerworkern kan göra annat innan den tar henne. */
const LANGST = 60_000;
const DELAR = [['ansikte', 'Ansiktet ser rätt ut'], ['ogon', 'Ögonen ser rätt ut'], ['hander', 'Händerna ser rätt ut']] as const;

/**
 * Kräver en inloggad utvecklare, provlistan och att dockan med det namnet är lämnad till dealerworkern. Lämnar henne godkänd, med ett
 * jobb som gör hennes rörelser klara.
 */
export async function provaRorelseprovet(sida: Page, adress: string, namn: string): Promise<void> {
  const skickat: unknown[] = [];
  const hamtat = new Set<string>();
  sida.on('request', (fraga) => {
    const fil = /\/studio\/api\/fil\/([0-9a-f-]{36})$/.exec(fraga.url())?.[1];
    if (fil !== undefined) hamtat.add(fil);
    if (fraga.method() === 'POST') skickat.push(fraga.postDataJSON());
  });
  const innehall = sida.getByRole('main');
  const aktiv = (en: Locator): Promise<void> => en.and(sida.locator(':not([aria-disabled="true"]):enabled')).waitFor();
  /** Båda trycken görs innan servern får frågan. Under tiden får inget stå som sparat. */
  const dubbelt = async (mal: Locator, vad: string, tangent: string, under: () => Promise<void>): Promise<void> => {
    await tabbaTill(sida, mal, vad);
    const bada = Promise.withResolvers<void>();
    await sida.route('**/studio/api/dockor/*/granska', async (fraga) => {
      await bada.promise;
      await fraga.continue();
    });
    for (let tryck = 0; tryck < 2; tryck++) await sida.keyboard.press(tangent);
    await under();
    bada.resolve();
  };

  await sida.emulateMedia({ reducedMotion: 'reduce' });
  await sida.goto(`${adress}${DOCKSTEGET}`);
  const iListan = innehall.getByRole('list', { name: 'Dockorna' }).getByRole('link', { name: namn });
  await tabbaTill(sida, iListan, namn);
  await sida.keyboard.press('Enter');
  await innehall.getByRole('heading', { name: namn, exact: true }).waitFor();
  // Är jobbet inte klart än läser sidan om sig själv när det blir det.
  const provet = innehall.locator('canvas[data-docka="klar"][data-prov]');
  await provet.waitFor({ timeout: LANGST });
  assert.equal(await provet.getAttribute('data-prov'), 'vilar', 'provet spelas av sig själv fast rörelser är avslagna');
  assert.equal(await innehall.locator('canvas').count(), 1, 'provet ersätter den stilla bilden');

  const godkann = innehall.getByRole('button', { name: 'Godkänn dealern', exact: true });
  const gorKlara = innehall.getByRole('button', { name: 'Gör klara rörelserna', exact: true });
  assert.ok(await gorKlara.isVisible(), 'rörelserna görs redan');
  const ruta = (bocken: string): Locator => innehall.getByRole('checkbox', { name: bocken, exact: true });
  for (const [nr, [, bocken]] of DELAR.entries()) {
    assert.ok(await godkann.isDisabled(), `Godkänn dealern går att trycka med ${nr} bockar`);
    await aktiv(ruta(bocken));
    if (nr > 0) {
      await tabbaTill(sida, ruta(bocken), bocken);
      await sida.keyboard.press('Space');
    } else {
      await dubbelt(ruta(bocken), bocken, 'Space', async () => assert.ok(!(await ruta(bocken).isChecked()), 'bocken syns innan servern har den'));
    }
    await ruta(bocken).and(sida.locator(':checked:focus')).waitFor();
  }

  const upplast = sida.getByText('Dealern är godkänd och upplåst.', { exact: true });
  await aktiv(godkann);
  await dubbelt(godkann, 'Godkänn dealern', 'Enter', async () => assert.equal(await upplast.count(), 0));
  await upplast.waitFor();
  // Knappen är borta, och raden som säger hur det gick har fokus.
  await sida.locator('output:focus').filter({ has: upplast }).waitFor();
  // Resten av rörelserna görs klara utan ett tryck till. Hur det jobbet går prövas inte här.
  await gorKlara.waitFor({ state: 'detached' });
  // Varje bock säger vilka filer som provet visade, och det är de som sidan hämtade.
  const { filer } = skickat[0] as { filer: string[] };
  assert.ok(filer.length > 0 && filer.every((fil) => hamtat.has(fil)), 'bocken bär andra filer än provets');
  assert.deepEqual(skickat, [...DELAR.map(([del]) => ({ version: 1, gor: 'bocka', del, filer })), { version: 1, gor: 'godkann' }]);

  const spela = innehall.getByRole('button', { name: 'Spela provet', exact: true });
  await tabbaTill(sida, spela, 'Spela provet');
  await sida.keyboard.press('Enter');
  await innehall.locator('canvas[data-prov="spelar"], canvas[data-prov="klar"]').waitFor();

  await sida.reload();
  await upplast.waitFor();
  assert.ok(await iListan.getByText('Godkänd', { exact: true }).isVisible(), 'listan säger inte att hon är godkänd');
  assert.ok(await innehall.getByRole('link', { name: 'Till steg 3, Rörelser' }).isVisible());
  assert.equal(await innehall.getByRole('checkbox').or(godkann).count(), 0);
  await sida.setViewportSize({ width: 390, height: 844 });
  assert.deepEqual(await brister(sida), []);
}
