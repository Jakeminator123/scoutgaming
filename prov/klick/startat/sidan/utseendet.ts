// Hjälpen till klickprovet av spelarens val av bakgrund och bord i spelaren.test.ts: ett annat bolags bakgrund i webbläsarens lagring
// ger förvalet, ett byte mitt i given syns i bilden och rör inga kort, och valet ligger kvar efter en omladdning. Vad som går att
// välja, och allt som kan vara trasigt, prövas i klientens och webbens egna prov. Filen har inga egna prov. Kräver laggUtDealerbordet.
import assert from 'node:assert/strict';
import type { Databaspool } from '@scout/grund-databas';
import { NYCKEL } from '@scout/spel-blackjack-klient/utseendeval';
import type { Locator, Page } from 'playwright-core';
import { BORDETS_NAMN, DEALERBORDET } from '../../startprogram/dealerbordet.ts';
import { geEgnaScener } from '../../startprogram/egna-scener.ts';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { ANNAT_BOLAG } from '../../startprogram/matris.ts';
import { ANNATS_BAKGRUND, geRumsscener } from '../../startprogram/rumsscener.ts';
import type { Startat } from '../../startprogram/typer.ts';
import { type OppenSida, utanSidbytet } from '../../webblasare.ts';
import { korten, LIGGER, nySpelare, styrGiven } from './dealern.ts';
import { sparaBilden } from './gra-studio.ts';
import { bokfort, knappen, peka } from './handen.ts';
import { STARTKREDIT } from './registreringen.ts';
import { bordetFor } from './spelet.ts';

/** Fältet under scenen på telefon har det valda bordets färg. */
const faltet = (sida: Page): Promise<string> => sida.locator('[data-falt]').evaluate((falt) =>
  (globalThis as unknown as { getComputedStyle(vad: unknown): { backgroundColor: string } }).getComputedStyle(falt).backgroundColor);
const BLATT_FALT = 'rgb(26, 50, 102)';

const NAMN = 'bytte.rummet';
/** Bakgrunden är en färg, för den syns i bilden exakt som den är skriven. */
const [BAKGRUNDEN, FARGEN, BORDET] = ['Kvällsblå', '#14213d', 'Nattblå'];
const VALT: Bilden = { hornet: FARGEN, blaFilt: true };

type Bilden = { readonly hornet: string; readonly blaFilt: boolean };
/**
 * Väntar tills ytans egen bild visar det sökta, och ger det den visar: färgen högst upp till höger, där bara bakgrunden ligger, och
 * om filten nere till vänster är mer blå än grön, hur ljuset än faller. null tar det som syns nu. Kräver sparaBilden.
 */
async function bilden(sida: Page, sokt: Bilden | null): Promise<Bilden> {
  const visar = await sida.waitForFunction((vill) => {
    type Yta = { width: number; height: number; getContext(slag: '2d'): { drawImage(...allt: unknown[]): void; getImageData(...matt: number[]): { data: ArrayLike<number> } } };
    const { document } = globalThis as unknown as { document: { querySelector(vad: string): Yta; createElement(vad: 'canvas'): Yta } };
    const scenen = document.querySelector('[data-bord] canvas'), liten = document.createElement('canvas');
    [liten.width, liten.height] = [2, 1];
    const penna = liten.getContext('2d');
    for (const [nr, [x, y]] of ([[0.98, 0.04], [0.26, 0.94]] as const).entries()) penna.drawImage(scenen, Math.floor(scenen.width * x), Math.floor(scenen.height * y), 1, 1, nr, 0, 1, 1);
    const { data } = penna.getImageData(0, 0, 2, 1);
    const nu = { hornet: `#${[0, 1, 2].map((kanal) => data[kanal]!.toString(16).padStart(2, '0')).join('')}`, blaFilt: data[6]! > data[5]! };
    return vill === null || (nu.hornet === vill.hornet && nu.blaFilt === vill.blaFilt) ? nu : null;
  }, sokt);
  return (await visar.jsonValue())!;
}

const dialogen = (sida: Page): Locator => sida.getByRole('dialog', { name: 'Mer' });
const val = (sida: Page, rad: 'Bakgrund' | 'Bord', namn: string): Locator =>
  dialogen(sida).getByRole('radiogroup', { name: rad, exact: true }).getByRole('radio', { name: namn, exact: true });
/** Ett pektryck, eller mellanslag på det som har fått fokus. Bara pektrycket väntar ut spärren. */
type Sattet = 'finger' | 'tangent';
const tryck = (sida: Page, vad: Locator, satt: Sattet): Promise<void> => (satt === 'finger' ? peka(sida, vad) : vad.press('Space'));
/** Öppnar Mer, där de två är markerade. */
async function oppnaMer(sida: Page, satt: Sattet, bakgrund: string, bord: string): Promise<void> {
  await tryck(sida, knappen(sida, 'Mer'), satt);
  await val(sida, 'Bakgrund', bakgrund).waitFor();
  assert.deepEqual([await val(sida, 'Bakgrund', bakgrund).isChecked(), await val(sida, 'Bord', bord).isChecked()], [true, true], `${bakgrund} och ${bord}`);
}
async function valj(sida: Page, satt: Sattet, rad: 'Bakgrund' | 'Bord', namn: string): Promise<void> {
  await tryck(sida, val(sida, rad, namn), satt);
  await dialogen(sida).waitFor({ state: 'hidden' });
}

export async function provaUtseendet({ sida, fel }: OppenSida, igang: Startat, pool: Databaspool): Promise<void> {
  await Promise.all([
    geEgnaScener({ databas: igang.databas, bolag: PROVBOLAG.slug }).then(() => geRumsscener(igang, { slug: PROVBOLAG.slug, annat: ANNAT_BOLAG })),
    nySpelare(sida, igang, NAMN),
  ]);
  await sida.setViewportSize({ width: 390, height: 844 });
  await sparaBilden(sida);
  const given = await styrGiven(sida), scenen = sida.locator('[data-bord][data-scen="dealer"]');

  // Webbläsaren bär det andra bolagets bakgrund. Den står inte i listan, så förvalet gäller, och servern nämner den aldrig.
  await sida.evaluate(([nyckel, text]) => {
    (globalThis as unknown as { localStorage: { setItem(nyckel: string, text: string): void } }).localStorage.setItem(nyckel!, text!);
  }, [NYCKEL, JSON.stringify({ bakgrund: ANNATS_BAKGRUND.id, bord: null })]);
  const html = await (await sida.goto(`${igang.adress}/${PROVBOLAG.slug}/blackjack/${DEALERBORDET.adress}`))!.text();
  assert.deepEqual([BAKGRUNDEN, ANNATS_BAKGRUND.id, ANNATS_BAKGRUND.namn].map((ord) => html.includes(ord)), [true, false, false]);
  await scenen.waitFor();
  const { hornet, blaFilt } = await bilden(sida, null);
  assert.ok(hornet !== ANNATS_BAKGRUND.visning.farg && hornet !== FARGEN && !blaFilt, `förvalet är den grå studion och den gröna filten, inte ${hornet}`);

  // Mitt i given, en gång med fingret och en med tangentbordet. Inget nytt kort kommer på flera minuter.
  given.borja();
  await sida.locator(`[data-bord]${LIGGER.map((kort) => `[data-scenkort~="${kort}"]`).join('')}`).waitFor();
  await oppnaMer(sida, 'finger', 'Studio', BORDETS_NAMN);
  await valj(sida, 'finger', 'Bakgrund', BAKGRUNDEN);
  await oppnaMer(sida, 'tangent', BAKGRUNDEN, BORDETS_NAMN);
  await valj(sida, 'tangent', 'Bord', BORDET);
  await bilden(sida, VALT);
  assert.deepEqual(await korten(sida), { scenen: LIGGER, sidans: LIGGER });

  assert.equal(await faltet(sida), BLATT_FALT);

  await sida.reload();
  await scenen.waitFor();
  await bilden(sida, VALT);
  assert.equal(await faltet(sida), BLATT_FALT);
  assert.deepEqual(await korten(sida), { scenen: LIGGER, sidans: LIGGER });
  await oppnaMer(sida, 'tangent', BAKGRUNDEN, BORDET);
  const bord = await bordetFor(pool, PROVBOLAG.slug, DEALERBORDET.adress);
  assert.deepEqual(await bokfort(pool, bord, NAMN), { saldo: STARTKREDIT, kvitton: 0, reserverat: 0, rorelser: [] }, 'valen skickar inget till bordet');
  assert.deepEqual(utanSidbytet(fel), []);
}
