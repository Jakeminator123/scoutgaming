// Det inre av förarbetet i skyddad(): spärren vid start, formen på det som lämnas och städningen. Läses bara av skydd.ts.
import { SakertFel } from '@scout/grund-databas';
import { KontoFel } from './fel.ts';
import type { Forarbetat } from './typer.ts';

/**
 * En felkod ur PostgreSQL som säger att inget sparades. Klass 08 och 57 är en bruten anslutning eller en server som stängs,
 * och 40003 är databasens eget "okänt". Ingen klass börjar på E, men det gör nätets koder, till exempel EPIPE.
 */
const INGET_SPARAT = /^(?!E|08|57|40003)[0-9A-Z]{5}$/;
/** Samma form som fellogg.ts godtar. */
const FELKOD = /^[A-Z0-9_]{3,64}$/;

const felkod = (fel: unknown): unknown => (typeof fel === 'object' && fel !== null && 'code' in fel ? fel.code : undefined);

/** Kastar när rutten skapas. TypeScript säger samma sak, men ett krav kan vara byggt för sig. */
export function provaForarbetskrav(krav: object, dorr: 'skyddad' | 'oppen'): void {
  const { slag, forarbete, redan } = krav as { slag?: unknown; forarbete?: unknown; redan?: unknown };
  if (forarbete === undefined && redan === undefined) return;
  if (dorr !== 'skyddad' || slag !== 'skriv') throw new Error('Bara en skrivande rutt med skyddad() får ha ett förarbete.');
  if (typeof forarbete !== 'function') throw new Error('redan hör ihop med ett förarbete, och förarbetet är en funktion.');
  if (redan !== null && typeof redan !== 'function') {
    throw new Error('Ett förarbete kräver redan: en funktion som letar efter svaret, eller null.');
  }
}

/** Lämnar samma objekt vidare. Fel form är ett fel i koden, och då vet ingen hur det städas. */
export function provaForarbetat<F>(lamnat: Forarbetat<F>): Forarbetat<F> {
  const okant: unknown = lamnat;
  const ratt = typeof okant === 'object' && okant !== null && 'varde' in okant && 'stada' in okant
    && (okant.stada === null || typeof okant.stada === 'function');
  if (!ratt) throw new KontoFel('lagring');
  return lamnat;
}

/**
 * Sant bara när det är säkert att inget sparades. arbetetKlart: gor och alla prövningar i transaktionen gick igenom, så
 * COMMIT kan ha skickats. Ett SakertFel, till exempel Lagringsfel, kommer aldrig ur själva COMMIT utan ur vår egen kod.
 */
function ingetSparat(fel: unknown, arbetetKlart: boolean): boolean {
  if (!arbetetKlart || fel instanceof SakertFel) return true;
  const kod = felkod(fel);
  return typeof kod === 'string' && INGET_SPARAT.test(kod);
}

/**
 * Felet från en städning kan bära filens namn eller adress i texten. Med en kod skriver loggen koden och stacken, inte texten.
 * Ett SakertFel, till exempel FilFel, har bara sin kod som text och går som det är.
 */
function utanText(fel: unknown): unknown {
  if (fel instanceof SakertFel) return fel;
  if (!(fel instanceof Error)) return undefined;
  const kod = felkod(fel);
  return { name: fel.name, message: fel.message, stack: fel.stack, code: typeof kod === 'string' && FELKOD.test(kod) ? kod : 'OKAND' };
}

/**
 * Anropas när transaktionen är stängd utan svar. Kastar aldrig, så det första felet är det som anroparen får.
 * Är det okänt om det sparades städas inget: en fil för mycket är ofarligare än en rad som pekar på en fil som saknas.
 */
export async function stadaForarbetet(
  forarbetat: Forarbetat<unknown>,
  u: { fel: unknown; arbetetKlart: boolean; logga: (fel: unknown) => void },
): Promise<void> {
  if (forarbetat.stada === null) return;
  if (!ingetSparat(u.fel, u.arbetetKlart)) {
    u.logga(new Error('Förarbetet är ostädat: det är okänt om ändringen sparades.'));
    return;
  }
  try {
    await forarbetat.stada();
  } catch (fel) {
    u.logga(new Error('Städningen efter förarbetet föll.', { cause: utanText(fel) }));
  }
}
