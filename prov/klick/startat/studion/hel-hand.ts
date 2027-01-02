// Stegen på en hel hand i den grå studion, till gra-studion.test.ts: i samma öppna sida direkt efter klicka-kort.ts, med provdockan.
// Filen har inga egna prov.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import { DOCKFILER } from '../../startprogram/filerna.ts';
import { bilden, tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';

/** Den kortaste av serverns händer: given, avräkningen där dealern vänder, och insamlingen. En hand på plats 2. */
export const HANDEN = { namn: 'Dealern har blackjack', steg: 3, kort: 4, utfall: 'Plats 2: förlust', plats: 2 } as const;
/** Så mycket ska någon ruta i bilden skilja när korten ligger på bordet. Samma gräns som i gra-studio.ts. */
const ANNAN = 30;
/** Rutan, av de 48 gånger 27, där bordet närmast spelarna börjar i en telefons bredd. Där syns korten på plats 2 men aldrig dockan. */
const SPELARNAS = 19 * 48;

type Laget = { readonly hand: string; readonly steg: number; readonly kort: number };

/**
 * Väntar på nästa läge efter `fore`, och ger det. Ligger handen still ska bilden visa det som sidan säger: korten på plats 2, eller
 * ett tomt bord. Attributen och bilden läses i samma anrop, och inget beror på klockan.
 */
async function nastaLaget(sida: Page, fore: Laget, tomt: readonly number[]): Promise<Laget> {
  const klart = await sida.waitForFunction(({ fore: forra, tomt: utan, spelarnas, annan }) => {
    type Penna = { drawImage(...allt: unknown[]): void; getImageData(...matt: number[]): { data: readonly number[] }; imageSmoothingQuality: string };
    type Del = { dataset: Record<string, string | undefined>; width: number; height: number; getContext(vad: '2d'): Penna };
    const { document } = globalThis as unknown as { document: { querySelector(vad: string): Del | null; createElement(vad: 'canvas'): Del } };
    const scenen = document.querySelector('canvas[data-scen]');
    const { hand = '', ...tal } = document.querySelector('[data-hand]')?.dataset ?? {};
    const nu = { hand, steg: Number(tal.steg), kort: Number(tal.kort) };
    // Ett fel blir aldrig klart. Det sägs direkt, i stället för att provet väntar ut sin tid.
    if (!scenen || scenen.dataset.scen === 'fel' || hand === 'stannade') return { ...nu, hand: 'stannade' };
    if (hand === 'hamtar' || (hand === forra.hand && nu.steg === forra.steg)) return null;
    if (hand === 'spelar') return nu;
    const liten = document.createElement('canvas');
    [liten.width, liten.height] = [48, 27];
    const penna = liten.getContext('2d');
    penna.imageSmoothingQuality = 'high';
    penna.drawImage(scenen, 0, 0, 48, 27);
    const { data } = penna.getImageData(0, 0, 48, 27);
    let storst = 0;
    for (let i = spelarnas * 4; i < data.length; i++) storst = Math.max(storst, Math.abs(data[i]! - utan[i]!));
    return storst >= annan === nu.kort > 0 ? nu : null;
  }, { fore, tomt, spelarnas: SPELARNAS, annan: ANNAN }).catch(async () => {
    const nu = await sida.locator('[data-hand]').evaluate((en) => JSON.stringify((en as unknown as { dataset: object }).dataset));
    return assert.fail(`Handen kom inte vidare från ${JSON.stringify(fore)}, eller så stämmer inte bilden med korten. Nu: ${nu}`);
  });
  return (await klart.jsonValue())!;
}

/** Väljer handen, och Stega. Kräver att Visa mer är öppet. */
export async function valjHanden(sida: Page): Promise<void> {
  await sida.getByRole('button', { name: 'Stega', exact: true }).click();
  await sida.getByRole('combobox', { name: 'Välj hand' }).click();
  await sida.getByRole('option', { name: HANDEN.namn, exact: true }).click();
  await sida.getByText(`Vald hand: ${HANDEN.namn}.`).waitFor();
}

/** Kräver att provaKlickaKort är klar: Visa mer är öppet, Film är valt och bildernas klocka går fyra gånger fortare. */
export async function provaHelHand(sida: Page, fel: () => readonly string[]): Promise<void> {
  const fore = fel().length;
  await sida.setViewportSize({ width: 390, height: 844 });
  const stora = sida.getByRole('button', { name: 'Spela en hel hand', exact: true });
  assert.ok(await stora.isDisabled(), 'under Film går handen inte att spela');
  await sida.getByText('Välj Docka för att spela en hand.').waitFor();
  await sida.getByRole('radio', { name: 'Docka', exact: true }).check();

  await valjHanden(sida);
  const tomt = await bilden(sida);

  // Den stora knappen börjar. Sedan hoppar Nästa steg till slutet av det som spelas, eller hämtar nästa. Hinner ett steg bli klart
  // före trycket går handen vidare ändå, så här krävs ingen viss följd. På en hand som är slut gör trycket inget.
  await tabbaTill(sida, stora, 'Spela en hel hand');
  await sida.keyboard.press('Enter');
  const nasta = sida.getByRole('button', { name: 'Nästa steg', exact: true });
  const sedda: Laget[] = [await nastaLaget(sida, { hand: 'tom', steg: 0, kort: 0 }, tomt)];
  // Den äldsta raden som syns i given öppnas nu. När handen är slut är den inte längre bland de nyaste.
  const ledraden = (namn: string): Locator => sida.getByRole('listitem').getByRole('button', { name: new RegExp(`^${namn}`) });
  const oppnad = ledraden('Kort 1 till dealern');
  await oppnad.click();
  while (!['klar', 'stannade'].includes(sedda.at(-1)!.hand)) {
    assert.ok(sedda.length <= 2 * HANDEN.steg, JSON.stringify(sedda));
    await nasta.press('Enter');
    sedda.push(await nastaLaget(sida, sedda.at(-1)!, tomt));
  }
  assert.deepEqual(sedda.at(-1), { hand: 'klar', steg: HANDEN.steg, kort: 0 }, JSON.stringify(sedda));
  assert.ok(sedda.some(({ hand, kort }) => hand === 'vantar' && kort === HANDEN.kort), `korten syntes aldrig på bordet: ${JSON.stringify(sedda)}`);
  // Det sista trycket på Nästa steg lämnar fokus där det var, fast knappen inte gör något mer.
  const harFokus = (knappen: Locator): Promise<boolean> => knappen.evaluate((en) => en === en.ownerDocument.activeElement);
  assert.deepEqual([await nasta.getAttribute('aria-disabled'), await harFokus(nasta)], ['true', true], 'Nästa steg tappade fokus när handen blev klar');

  // Utfallet är serverns, per plats och utan belopp. En rad i rundan visar rörelserna som passar.
  await sida.getByText(HANDEN.utfall, { exact: true }).waitFor();
  const allaRader = sida.getByRole('button', { name: /^Visa alla \d+ rader$/ });
  await allaRader.waitFor();
  assert.equal(await oppnad.count(), 1, 'den öppna raden försvann när nyare kom');
  for (const utfalld of ['false', 'true']) {
    await oppnad.press('Enter');
    assert.deepEqual([await oppnad.getAttribute('aria-expanded'), await harFokus(oppnad)], [utfalld, true], 'raden försvann när den stängdes');
  }
  await allaRader.click();
  await ledraden('Kort 1 till plats 2').click();
  // Här är startinnehållet inte inlagt, så dockan finns inte som dealer än. Då finns inget att spara på, och raden säger det.
  await sida.getByText('Dealern är inte inlagd än, så det går inte att välja bland klippen.', { exact: true }).waitFor();
  assert.equal(await sida.getByRole('button', { name: /^(Förval|Variant|Välj bort)/ }).count(), 0, 'ett val går att trycka på fast det inte går att spara');
  for (const width of [390, 320]) {
    await sida.setViewportSize({ width, height: 844 });
    assert.deepEqual(await brister(sida), [], `${width} punkter`);
  }
  // Provdockan har bara en del av rörelserna. Varje 404 är en av dem, och inget annat har gått fel.
  const nya = fel().slice(fore);
  assert.deepEqual(nya.filter((rad) => !(rad.includes(DOCKFILER) && /\b404\b/.test(rad))), []);
}
