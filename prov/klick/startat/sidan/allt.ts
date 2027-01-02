// Det som start.test.ts, spelaren.test.ts, spelarens-rundor.test.ts, studion.test.ts, gra-studion.test.ts, dealern.test.ts och
// egna-filer.test.ts har gemensamt: starten av allt, kontona, anropen genom fördelaren, fönstren i en enda Chrome, och det som ska vara
// borta efter stängningen. Var och en startar sitt eget. Filen har inga egna prov. Lösenorden finns bara i minnet. Inget fel får visa
// dem, inte heller ett fel från Playwright.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import process from 'node:process';
import { after, type TestContext } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import { skapaPool } from '@scout/grund-databas';
import type { Locator, Page } from 'playwright-core';
import { startaAllt } from '../../start.ts';
import { EXTRAKONTON, laggInExtra, type Slag } from '../../startprogram/matris.ts';
import type { Startat } from '../../startprogram/typer.ts';
import { type Fonsterval, type OppenSida, oppnaSida, utanSidbytet } from '../../webblasare.ts';

/**
 * Startar allt en gång för hela provfilen, med provets egna konton, och stänger det efter sista provet. Utan port tas
 * startprogrammets vanliga. Filer som kör samtidigt ska ha var sina portar.
 */
export async function startaProvet(val: { port?: readonly number[] } = {}) {
  const igang = await startaAllt(val);
  const { adress, konton, databas, spelserver, stang } = igang;
  after(stang);
  const [scout, bolagets] = konton;
  assert.ok(scout && bolagets);

  const pool = skapaPool({ adress: databas.migrator, ca: databas.ca, max: 2 });
  let poolOppen = true;
  const stangPool = async (): Promise<void> => {
    if (poolOppen) await pool.end();
    poolOppen = false;
  };
  after(stangPool);
  await laggInExtra(pool, scout.namn);

  /** Alla sju. Kontona som provet har lagt till har samma lösenord som Scouts. */
  const SLAG: readonly (Slag & { namn?: string; losenord?: string })[] = [
    { slag: 'ingen', roll: null },
    { slag: 'bolag', roll: 'operator', medlem: true, namn: bolagets.namn, losenord: bolagets.losenord },
    { slag: 'admin', roll: 'admin', namn: scout.namn, losenord: scout.losenord },
    ...EXTRAKONTON.map((konto) => ({ ...konto, losenord: scout.losenord })),
  ];

  // Över nätet, genom fördelaren ---------------------------------------------------------------------------------

  const skicka = (vag: string, kropp: object, huvuden: Record<string, string> = {}, metod = 'POST'): Promise<Response> =>
    fetch(`${adress}${vag}`, {
      method: metod,
      redirect: 'manual',
      headers: { origin: adress, 'content-type': 'application/json', ...huvuden },
      ...(metod !== 'GET' && { body: JSON.stringify(kropp) }),
    });
  const loggaInMed = (namn: string, losenord: string): Promise<Response> => skicka('/api/konto/logga-in', { namn, losenord });
  const kakaFor = async (namn: string, losenord: string): Promise<string> => {
    const inne = await loggaInMed(namn, losenord);
    assert.equal(inne.status, 200, `inloggningen av ${namn}`);
    return inne.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; ');
  };
  /** 200, 403, eller 307 och vart. En annan värd skrivs ut hel. */
  const oppna = async (vag: string, cookie = '', bas = adress): Promise<{ utfall: string; html: string; sparas: string | null }> => {
    const svaret = await fetch(`${bas}${vag}`, { redirect: 'manual', headers: { cookie } });
    const till = svaret.headers.get('location');
    const html = await svaret.text();
    return { utfall: till === null ? String(svaret.status) : `${svaret.status} ${new URL(till, bas).href.replace(bas, '')}`, html, sparas: svaret.headers.get('cache-control') };
  };
  const arKlar = async (): Promise<unknown> => ((await (await fetch(`${spelserver.adress}/halsa`)).json()) as { klar: unknown }).klar;

  // I Chrome, genom sidan ----------------------------------------------------------------------------------------

  let chrome: Promise<OppenSida> | undefined;
  after(async () => (await chrome)?.stang());
  /** Ett fönster på hela adressen, i provets enda Chrome. Den startas när det första fönstret öppnas. */
  const nyttFonster = async (hela: string, val: Fonsterval): Promise<OppenSida> => {
    // Startar den inte får nästa prov försöka igen.
    chrome ??= oppnaSida('about:blank').catch((fel: unknown) => {
      chrome = undefined;
      throw fel;
    });
    return (await chrome).nytt(hela, val);
  };
  /** Ett eget fönster per prov, i samma Chrome. */
  const fonster = async (vag: string, skript = true): Promise<OppenSida> => {
    const nytt = await nyttFonster(`${adress}${vag}`, { sprak: 'sv-SE', skript });
    // Här räknas ingen 3D-bild, så ett prov som väntar förgäves behöver inte ta en hel minut av jobbets fyra.
    nytt.sida.setDefaultTimeout(30_000);
    return nytt;
  };
  /** Ett eget fönster på startsidan, stängt efter provet. */
  const iChrome = async (t: TestContext): Promise<OppenSida> => {
    const oppen = await fonster('/');
    t.after(oppen.stang);
    return oppen;
  };
  /** Med eget fel: Playwright skriver ut hela adressen, och den kan ha fel innehåll. */
  const framme = async (sida: Page, vag: string, bas = adress): Promise<void> => {
    const gick = await sida.waitForURL(`${bas}${vag}`).then(() => true, () => false);
    if (!gick) throw new Error(`Sidan kom inte till ${vag}. Den blev kvar på ${new URL(sida.url()).pathname}.`);
  };
  const loggaUt = async (sida: Page, till = '/', bas = adress): Promise<void> => {
    await sida.getByRole('button', { name: 'Logga ut' }).click();
    await framme(sida, till, bas);
  };

  return {
    igang, adress, scout, bolagets, pool, stangPool, SLAG, skicka, loggaInMed, kakaFor, oppna, arKlar, nyttFonster, fonster, iChrome, framme, loggaUt,
  };
}

/** Namnet på ett av provets egna konton. */
export const extra = (slag: (typeof EXTRAKONTON)[number]['slag']): string => EXTRAKONTON.find((konto) => konto.slag === slag)!.namn;
/** Bordets sida finns först när ett spel är utlagt, och prövas därför för sig, efter laggUtSpelen. */
export const BORDSSIDAN = '/[bolag]/[spel]/[spelbord]';
export const kommandovag = (bord: string): string => `/api/shared-room/${bord}/command`;

/** Bara namnen på kakorna i ett svar: värdet är en hemlighet, och ett rött prov skriver ut det som jämförs. */
export const satta = (svaret: Response): string[] => svaret.headers.getSetCookie().map((kaka) => kaka.split('=')[0]!);
/** Bara namnen: värdet är en hemlighet. */
export const kaknamn = async (sida: Page): Promise<string[]> => (await sida.context().cookies()).map(({ name }) => name).sort();
/** Frågan i en adress skrivs aldrig ut. */
export const riktiga = (fel: readonly string[]): string[] => utanSidbytet(fel).map((rad) => rad.replace(/\?\S+/g, '?…'));

/** Playwright skriver ut det ifyllda när något går fel. Därför kastas ett eget fel, utan orsaken. */
export async function fyllHemligt(falt: Locator, varde: string): Promise<void> {
  const gick = await falt.fill(varde).then(() => true, () => false);
  if (!gick) throw new Error('Fältet för lösenordet gick inte att fylla i.');
}
export async function fyllOchSkicka(sida: Page, namn: string, losenord: string): Promise<void> {
  await sida.getByLabel('Användarnamn eller e-post').fill(namn);
  await fyllHemligt(sida.getByLabel('Lösenord'), losenord);
  await sida.getByRole('button', { name: 'Logga in' }).click();
}
export const sidrubrik = (sida: Page): Promise<string> => sida.getByRole('heading', { level: 1 }).innerText();
/** Den synliga texten på en rad. Beloppen har hårda mellanslag. */
export const enRad = async (del: Locator): Promise<string> => (await del.innerText()).replaceAll(/\s+/g, ' ');

// Stängningen ----------------------------------------------------------------------------------------------------

export const svarar = (port: number): Promise<boolean> =>
  new Promise((klar) => {
    const uttag = connect(port, '127.0.0.1', () => {
      uttag.destroy();
      klar(true);
    }).once('error', () => klar(false));
  });

/**
 * Vad som är igång av det som den här starten själv har startat. Bara det egna: en annan provfil, eller ett annat
 * startprogram på samma dator, kör samtidigt och kan ta en port direkt när den blir ledig.
 */
export async function igangNu({ ytor, dealerworker, spelserver, kanal, databas }: Startat) {
  const lever = ({ slut }: { slut: Promise<void> }): Promise<boolean> => Promise.race([slut.then(() => false), vila(500, true)]);
  return {
    fordelaren: process.getActiveResourcesInfo().includes('TCPServerWrap'),
    ytorna: await Promise.all(ytor.map(lever)),
    dealerworkern: await lever(dealerworker),
    spelservern: await lever(spelserver),
    kanalen: await svarar(kanal.port),
    databasen: await svarar(Number(new URL(databas.webb).port)),
    // Studions, webbens, dealerworkerns och spelserverns.
    mapparna: [...ytor, dealerworker, spelserver].map(({ mapp }) => existsSync(mapp)),
  };
}
type Lage = Awaited<ReturnType<typeof igangNu>>;
export const ALLT_IGANG: Lage = {
  fordelaren: true, ytorna: [true, true], dealerworkern: true, spelservern: true, kanalen: true, databasen: true,
  mapparna: [true, true, true, true],
};
export const ALLT_BORTA: Lage = {
  fordelaren: false, ytorna: [false, false], dealerworkern: false, spelservern: false, kanalen: false, databasen: false,
  mapparna: [false, false, false, false],
};
