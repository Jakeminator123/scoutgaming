// Hjälpen till klickproven i spelaren.test.ts och start.test.ts: loggar in en spelare och mäter sidan. Filen har inga egna prov.
import type { Page } from 'playwright-core';
import { INLOGGNING, PROVLOSENORD } from '@scout/prov-fixtur';
import { medPool } from '../../startprogram/konton.ts';
import { type Igang, loggaInMed, provapp } from '../../startprogram/spelen.ts';

/**
 * Loggar in en spelare i Chrome, förbi formuläret, som har egna prov. Utan vem är det fixturens första hos Bolag A. Inloggningen
 * körs i provet, mot samma databas, och Chrome får svarets kakor som om de kom från webben. Kräver laggUtSpelen.
 */
export async function loggaInSpelaren(sida: Page, { adress, databas }: Igang, vem = { namn: INLOGGNING.a1, losenord: PROVLOSENORD }): Promise<void> {
  await medPool(databas.webb, databas.ca, async (pool) => {
    const inne = await loggaInMed(provapp(adress, pool), vem, 'player');
    const vag = `${adress}/provets-inloggning`;
    const headers = { 'content-type': 'text/html', 'set-cookie': inne.headers.getSetCookie().join('\n') };
    // Med en egen ikon frågar Chrome inte webben efter en, som inte finns.
    await sida.route(vag, (fraga) => fraga.fulfill({ headers, body: '<link rel="icon" href="data:,">' }));
    await sida.goto(vag);
    await sida.unroute(vag);
  });
}

/** Det som gör sidan svår att använda i den bredd den har nu: sidrullning, och tryckytor under 44 punkter. Tomt är bra. */
export function brister(sida: Page): Promise<readonly string[]> {
  return sida.evaluate(() => {
    type Ruta = { width: number; height: number };
    type Del = { textContent: string | null; getBoundingClientRect(): Ruta; checkVisibility(val: object): boolean };
    const { document } = globalThis as unknown as {
      document: { documentElement: { scrollWidth: number; clientWidth: number }; querySelectorAll(vad: string): Iterable<Del> };
    };
    const { scrollWidth, clientWidth } = document.documentElement;
    const smatt = [...document.querySelectorAll('a[href], button, summary, input, select, [role="button"], [role="menuitem"]')]
      .filter((en) => en.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map((en) => ({ namn: (en.textContent ?? '').trim(), ruta: en.getBoundingClientRect() }))
      // En dold länk för skärmläsare är en punkt stor tills den får fokus.
      .filter(({ ruta }) => ruta.width > 1 && ruta.height > 1 && Math.min(ruta.width, ruta.height) < 43.5)
      .map(({ namn, ruta }) => `${namn}: ${Math.round(ruta.width)} x ${Math.round(ruta.height)}`);
    return scrollWidth > clientWidth ? [`Sidan är ${scrollWidth} bred i ett fönster på ${clientWidth}`, ...smatt] : smatt;
  });
}
