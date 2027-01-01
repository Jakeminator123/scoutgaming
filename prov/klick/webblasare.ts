// Öppnar en sida i datorns Chrome, utan fönster. För webbläsarproven i startat/ och för mätningarna bredvid.
import { type Browser, chromium, type Page } from 'playwright-core';

export type Fonsterval = {
  bredd?: number;
  hojd?: number;
  /** Bildpunkter per punkt. En telefon har ofta tre. */
  tathet?: number;
  /** Språket som webbläsaren ber om, till exempel sv-SE. */
  sprak?: string;
  /** false: som i en webbläsare där skripten är avstängda. */
  skript?: boolean;
};
/** Grafikkortet gäller hela Chrome, så det väljs när den startar och aldrig för ett fönster till. */
export type Sidval = Fonsterval & {
  /** Ritar med datorns grafikkort i stället för med processorn. */
  grafikkort?: boolean;
  /** Den som öppnar tar själv emot Ctrl+C och stänger Chrome. Annars avslutar Playwright hela processen, innan något annat har städats. */
  egetAvbrott?: boolean;
};
export type OppenSida = {
  sida: Page;
  fel: readonly string[];
  /** Ett fönster till i samma Chrome, med egna kakor och egna fel. En ny Chrome tar flera sekunder. */
  nytt(adress: string, val?: Fonsterval): Promise<OppenSida>;
  stang(): Promise<void>;
};

/** Grafiken räknas av processorn (SwiftShader). Bilden blir då lika på en dator med grafikkort och på en utan. */
const MJUKVARUGRAFIK = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
/** Datorns eget grafikkort. Bara för mätningar: proven ska ge samma bild på alla datorer. */
const GRAFIKKORT = ['--enable-gpu', '--ignore-gpu-blocklist'];

async function startaChrome({ grafikkort = false, egetAvbrott = false }: Sidval): Promise<Browser> {
  try {
    // Utan sandlåda, som redan är förvalet i playwright-core. Ubuntu 24.04 kan neka den, och då startar inte Chrome.
    // Det går bra här, eftersom proven bara öppnar våra egna sidor på 127.0.0.1.
    return await chromium.launch({
      channel: 'chrome', headless: true, chromiumSandbox: false, args: grafikkort ? GRAFIKKORT : MJUKVARUGRAFIK,
      handleSIGINT: !egetAvbrott, handleSIGTERM: !egetAvbrott, handleSIGHUP: !egetAvbrott,
    });
  } catch (fel) {
    if (!/distribution 'chrome' is not found/.test(String(fel))) throw fel;
    throw new Error('Webbläsarproven behöver Google Chrome, och den finns inte på den här datorn. Installera Chrome och kör igen.', { cause: fel });
  }
}

/** Chrome säger så här varje gång någon läser en bildpunkt, som proven gör. Det är inget fel på sidan. */
const PUNKTLASNING = /GL Driver Message .*GPU stall due to ReadPixels/;

/** Konsolens rad om en hämtning säger inte vilken, så adressen läggs till. Playwright berättar aldrig om /favicon.ico på annat sätt. */
const konsolrad = (text: string, adress: string): string =>
  `Konsolen${text.startsWith('Failed to load resource') ? ` om ${adress}` : ''}: ${text}`;

/**
 * Felen utan det som Chrome gör av sig själv när besökaren byter sida: hämtningar som avbryts, och frågan efter /favicon.ico.
 * Next byter ikonens länk i sidans huvud strax efter adressen. Hinner Chrome titta däremellan finns ingen länk, och då frågar den
 * efter filen som inte finns. Bara ett 404 på just den adressen räknas bort. Att sidorna har en ikon prövas i start.test.ts.
 */
export const utanSidbytet = (fel: readonly string[]): string[] =>
  fel.filter((rad) => !rad.endsWith(': net::ERR_ABORTED') && !/^Konsolen om https?:\/\/[^/\s]+\/favicon\.ico: .* 404\b/.test(rad));

/**
 * `fel` fylls på så länge sidan är öppen: fel och varningar ur konsolen, fel som ingen fångar och hämtningar som
 * misslyckas. Öppna `about:blank` först när ett svar ska bytas ut innan sidan hämtas.
 */
export async function oppnaSida(adress: string, val: Sidval = {}): Promise<OppenSida> {
  const chrome = await startaChrome(val);
  try {
    return { ...(await oppnaFonster(chrome, adress, val)), stang: () => chrome.close() };
  } catch (handelse) {
    await chrome.close();
    throw handelse;
  }
}

async function oppnaFonster(chrome: Browser, adress: string, val: Fonsterval = {}): Promise<OppenSida> {
  const fonster = await chrome.newContext({
    viewport: { width: val.bredd ?? 1280, height: val.hojd ?? 800 },
    deviceScaleFactor: val.tathet ?? 1,
    ...(val.sprak !== undefined && { locale: val.sprak }),
    javaScriptEnabled: val.skript ?? true,
  });
  try {
    const sida = await fonster.newPage();
    // Bilden räknas av processorn, så en dator som gör annat samtidigt behöver mer än de vanliga 30 sekunderna.
    sida.setDefaultTimeout(60_000);
    const fel: string[] = [];
    sida.on('console', (rad) => {
      if ((rad.type() === 'error' || rad.type() === 'warning') && !PUNKTLASNING.test(rad.text())) fel.push(konsolrad(rad.text(), rad.location().url));
    });
    sida.on('pageerror', (handelse) => fel.push(`Sidan: ${handelse.message}`));
    sida.on('requestfailed', (fraga) => fel.push(`Hämtningen av ${fraga.url()}: ${fraga.failure()?.errorText ?? 'avbröts'}`));
    sida.on('response', (svar) => {
      if (svar.status() >= 400) fel.push(`Hämtningen av ${svar.url()}: ${svar.status()}`);
    });
    await sida.goto(adress);
    return { sida, fel, nytt: (nasta, nastaVal) => oppnaFonster(chrome, nasta, nastaVal), stang: () => fonster.close() };
  } catch (handelse) {
    await fonster.close();
    throw handelse;
  }
}
