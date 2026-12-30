// Öppnar en sida i datorns Chrome, utan fönster. Bara för webbläsarproven i startat/.
import { type Browser, chromium, type Page } from 'playwright-core';

export type OppenSida = { sida: Page; fel: readonly string[]; stang(): Promise<void> };

/** Grafiken räknas av processorn (SwiftShader). Bilden blir då lika på en dator med grafikkort och på en utan. */
const MJUKVARUGRAFIK = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

async function startaChrome(): Promise<Browser> {
  try {
    // Utan sandlåda, som redan är förvalet i playwright-core. Ubuntu 24.04 kan neka den, och då startar inte Chrome.
    // Det går bra här, eftersom proven bara öppnar våra egna sidor på 127.0.0.1.
    return await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: false, args: MJUKVARUGRAFIK });
  } catch (fel) {
    if (!/distribution 'chrome' is not found/.test(String(fel))) throw fel;
    throw new Error('Webbläsarproven behöver Google Chrome, och den finns inte på den här datorn. Installera Chrome och kör igen.', { cause: fel });
  }
}

/** Chrome säger så här varje gång någon läser en bildpunkt, som proven gör. Det är inget fel på sidan. */
const PUNKTLASNING = /GL Driver Message .*GPU stall due to ReadPixels/;

/**
 * `fel` fylls på så länge sidan är öppen: fel och varningar ur konsolen, fel som ingen fångar och hämtningar som
 * misslyckas. Öppna `about:blank` först när ett svar ska bytas ut innan sidan hämtas.
 */
export async function oppnaSida(adress: string, val: { bredd?: number; hojd?: number } = {}): Promise<OppenSida> {
  const chrome = await startaChrome();
  try {
    const sida = await chrome.newPage({ viewport: { width: val.bredd ?? 1280, height: val.hojd ?? 800 } });
    // Bilden räknas av processorn, så en dator som gör annat samtidigt behöver mer än de vanliga 30 sekunderna.
    sida.setDefaultTimeout(60_000);
    const fel: string[] = [];
    sida.on('console', (rad) => {
      if ((rad.type() === 'error' || rad.type() === 'warning') && !PUNKTLASNING.test(rad.text())) fel.push(`Konsolen: ${rad.text()}`);
    });
    sida.on('pageerror', (handelse) => fel.push(`Sidan: ${handelse.message}`));
    sida.on('requestfailed', (fraga) => fel.push(`Hämtningen av ${fraga.url()}: ${fraga.failure()?.errorText ?? 'avbröts'}`));
    sida.on('response', (svar) => {
      if (svar.status() >= 400) fel.push(`Hämtningen av ${svar.url()}: ${svar.status()}`);
    });
    await sida.goto(adress);
    return { sida, fel, stang: () => chrome.close() };
  } catch (handelse) {
    await chrome.close();
    throw handelse;
  }
}
