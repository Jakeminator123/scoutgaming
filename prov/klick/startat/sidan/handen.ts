// Hjälpen till klickprovet av den första handen i spelarens-rundor.test.ts: tryck och tangenter i konsolen, nätet som bryts, måtten,
// när utfallet syns och det databasen har sparat. Filen har inga egna prov.
import assert from 'node:assert/strict';
import type { Databaspool } from '@scout/grund-databas';
import type { Locator, Page, WebSocketRoute } from 'playwright-core';
import { tabbaTill } from './gra-studio.ts';

// Konsolen --------------------------------------------------------------------------------------------------------

/** En knapp i konsolen som tar tryck just nu. Den som väntar på ett svar finns kvar men är märkt. */
export const knappen = (sida: Page, namn: string): Locator =>
  sida.locator('[data-konsol]').getByRole('button', { name: namn, exact: true }).and(sida.locator(':not([aria-disabled="true"])'));
/** Ett val under Mer, när dialogen är öppen. Den stängs när ett nytt insatsfönster öppnar, så öppna den aldrig strax före. */
export const iMer = (sida: Page, namn: string): Locator => sida.getByRole('dialog', { name: 'Mer' }).getByRole('button', { name: namn, exact: true });
/** Raden för den som inte sitter vid bordet när det finns en ledig ruta. Mer ligger kvar för den som bara tittar. */
export const harLamnat = (sida: Page): Promise<void> => raden(sida).getByText('Tryck på en ruta').waitFor();
/** Knappen i rutan, bara när rutan går att trycka på. ruta är numret i data-ruta, inte det som står i rutan. */
export const rutan = (sida: Page, ruta: number): Locator => sida.locator(`[data-ruta="${ruta}"] button`);
export const raden = (sida: Page): Locator => sida.getByRole('status');

/** En knapp som hamnar där en annan stod tar inget pektryck den första stunden. Den som läser knappen hinner alltid det. */
const SPARREN_MS = 450;
export async function peka(sida: Page, knapp: Locator, dubbelt = false): Promise<void> {
  await knapp.waitFor();
  await sida.waitForTimeout(SPARREN_MS);
  await (dubbelt ? knapp.dblclick() : knapp.click());
}
/**
 * Pekar på samma punkt gång på gång, som den som inte tittar efter vad som ligger där nu. Varje steg är det som ska ha hänt
 * före nästa tryck. Tiden emellan är längre än spärren, så inget tryck stoppas.
 */
export async function sammaPunkt(sida: Page, knapp: Locator, steg: readonly (() => Promise<unknown>)[]): Promise<void> {
  await knapp.waitFor();
  const { x, y, width, height } = (await knapp.boundingBox())!;
  for (const hant of steg) {
    await sida.waitForTimeout(SPARREN_MS);
    await sida.mouse.click(x + width / 2, y + height / 2);
    await hant();
  }
}
/** Går till knappen med Tab och trycker Enter. */
export async function enter(sida: Page, knapp: Locator, vad: string): Promise<void> {
  await knapp.waitFor();
  await tabbaTill(sida, knapp, vad);
  await sida.keyboard.press('Enter');
}
/** Vad i konsolen som har fokus: knappens märke, konsolen själv, eller null när fokus ligger någon annanstans. */
export const fokus = (sida: Page): Promise<string | null> => sida.evaluate(() => {
  type Del = { getAttribute(namn: string): string | null; hasAttribute(namn: string): boolean };
  const { activeElement: del } = (globalThis as unknown as { document: { activeElement: Del | null } }).document;
  return del?.getAttribute('data-knapp') ?? (del?.hasAttribute('data-konsol') ? 'konsolen' : null);
});

// Nätet -----------------------------------------------------------------------------------------------------------

export type Nat = {
  bryt(): Promise<void>;
  tillbaka(): Promise<void>;
  /** Bordets anslutningar från sidan: alla försök, och de som provet har brutit. */
  readonly forsok: number;
  readonly brutna: number;
};
/**
 * Nätet för en sida. Ropa före sidan öppnas. Utan nät nekar Chrome allt nytt, men en öppen anslutning till bordet står kvar
 * och är tyst. Därför går den genom provet, som bryter den i båda ändar.
 */
export async function styrNatet(sida: Page): Promise<Nat> {
  const oppna = new Set<readonly [sidans: WebSocketRoute, serverns: WebSocketRoute]>();
  let [forsok, brutna] = [0, 0];
  await sida.routeWebSocket(/\/shared-room\//, (sidans) => {
    forsok++;
    oppna.add([sidans, sidans.connectToServer()]);
  });
  return {
    async bryt() {
      await sida.context().setOffline(true);
      for (const [sidans, serverns] of oppna) {
        await sidans.close({ code: 4000 });
        await serverns.close({ code: 4000 });
        brutna++;
      }
      oppna.clear();
    },
    tillbaka: () => sida.context().setOffline(false),
    get forsok() { return forsok; },
    get brutna() { return brutna; },
  };
}
/** Det Chrome skriver när en sida utan nät försöker ansluta. Allt annat är ett fel. */
export const utanNat = (fel: readonly string[]): string[] => fel.filter((rad) => !/shared-room\/.*ERR_INTERNET_DISCONNECTED/.test(rad));

// Utfallet --------------------------------------------------------------------------------------------------------

type Sett = { sedda: Record<string, number> };
/** Noterar när ett utfall först står i sidan, på handen och på raden, också om det är gömt. Ropa före sidan öppnas. */
export const noteraUtfall = (sida: Page): Promise<unknown> => sida.addInitScript(() => {
  type Del = { textContent: string | null; getAttribute(namn: string): string | null };
  const { document, MutationObserver } = globalThis as unknown as {
    document: { querySelectorAll(vad: string): Iterable<Del> };
    MutationObserver: new (gor: () => void) => { observe(vad: object, val: object): void };
  };
  const sedda: Record<string, number> = ((globalThis as unknown as { utfallen: Sett }).utfallen = { sedda: {} }).sedda;
  new MutationObserver(() => {
    const nu = Date.now();
    for (const en of document.querySelectorAll('[data-utfall]')) sedda[`handen ${en.getAttribute('data-utfall')}`] ??= nu;
    for (const en of document.querySelectorAll('output')) if (/^(?:Du vann|Du förlorade|Lika)/.test(en.textContent ?? '')) sedda.raden ??= nu;
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
});
/** Första gången varje utfall stod i sidan, i millisekunder på datorns klocka, som servern också har. */
export const utfallen = (sida: Page): Promise<Readonly<Record<string, number>>> =>
  sida.evaluate(() => (globalThis as unknown as { utfallen: Sett }).utfallen.sedda);

// Måtten ----------------------------------------------------------------------------------------------------------

/**
 * Det som är fel med bordets knappar i den bredd sidan har: för små, utanför sidan, på varandra eller på ett kort. Tomt är bra.
 * minst är namnen på knapparna som måste finnas, så att en tom konsol aldrig ser bra ut.
 */
export async function matKonsolen(sida: Page, minst: readonly string[]): Promise<string[]> {
  const { knappar, fel } = await sida.evaluate(() => {
    type Yta = { x: number; y: number; width: number; height: number };
    type Del = { textContent: string | null; getAttribute(namn: string): string | null; getBoundingClientRect(): Yta; checkVisibility(val: object): boolean };
    const { document } = globalThis as unknown as {
      document: { documentElement: { scrollWidth: number; clientWidth: number }; querySelectorAll(vad: string): Iterable<Del> };
    };
    const { scrollWidth, clientWidth } = document.documentElement;
    const synliga = (vad: string) => [...document.querySelectorAll(vad)].filter((en) => en.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map((en) => ({ namn: (en.getAttribute('aria-label') ?? en.textContent ?? '').replace(/\s+/g, ' ').trim(), ...(({ x, y, width, height }) => ({ x, y, width, height }))(en.getBoundingClientRect()) }));
    const [tryckbara, kort] = [synliga('[data-bord] button, [data-bord] a[href]'), synliga('[data-bord] [data-kort]')];
    const mots = (a: Yta, b: Yta): boolean =>
      Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.5;
    const ut = scrollWidth > clientWidth ? [`Sidan är ${scrollWidth} bred i ett fönster på ${clientWidth}`] : [];
    for (const [nr, a] of tryckbara.entries()) {
      if (Math.min(a.width, a.height) < 43.99) ut.push(`${a.namn} är ${a.width} x ${a.height}`);
      if (a.x < 0 || a.x + a.width > clientWidth) ut.push(`${a.namn} sticker ut`);
      for (const b of [...tryckbara.slice(nr + 1), ...kort]) if (mots(a, b)) ut.push(`${a.namn} och ${b.namn} ligger på varandra`);
    }
    return { knappar: tryckbara.map(({ namn }) => namn), fel: ut };
  });
  return [...fel, ...minst.filter((namn) => !knappar.includes(namn)).map((namn) => `${namn} syns inte`)];
}

// Databasen -------------------------------------------------------------------------------------------------------

export type Bokfort = { saldo: number; kvitton: number; reserverat: number; rorelser: [slag: string, belopp: number][] };
/** Det som är sparat om en spelare: saldot, och vid bordet antalet kommandon, det som är reserverat och varje rörelse. */
export async function bokfort(pool: Databaspool, bordId: string, namn: string): Promise<Bokfort> {
  const { rows } = await pool.query<Bokfort>(
    `SELECT p.balance_minor::int AS saldo,
       (SELECT count(*)::int FROM play.table_receipts r WHERE r.table_id = $1 AND r.player_id = p.id) AS kvitton,
       (SELECT coalesce(sum(w.amount_minor), 0)::int FROM play.wallet_reservations w WHERE w.table_id = $1 AND w.player_id = p.id) AS reserverat,
       (SELECT coalesce(json_agg(json_build_array(l.kind, l.amount_minor) ORDER BY l.id), '[]') FROM play.ledger l
        WHERE l.table_id = $1 AND l.player_id = p.id) AS rorelser
     FROM play.players p JOIN identity.account_logins n ON n.account_id = p.id WHERE n.name_key = $2`,
    [bordId, namn],
  );
  assert.equal(rows.length, 1, `${namn} finns inte`);
  return rows[0]!;
}
/** När rundan som ligger på bordet är slut, på serverns klocka. */
export async function rundansSlut(pool: Databaspool, bordId: string): Promise<number> {
  const { rows: [bord] } = await pool.query<{ slut: number }>(`SELECT (state->'plan'->>'endAt')::float8 AS slut FROM play.tables WHERE id = $1`, [bordId]);
  return bord!.slut;
}
/** Vilka rutor som någon sitter vid. */
export async function upptagna(pool: Databaspool, bordId: string): Promise<number[]> {
  const { rows: [bord] } = await pool.query<{ owners: (string | null)[] }>(`SELECT state->'owners' AS owners FROM play.tables WHERE id = $1`, [bordId]);
  return bord!.owners.flatMap((vem, ruta) => (vem === null ? [] : ruta));
}
