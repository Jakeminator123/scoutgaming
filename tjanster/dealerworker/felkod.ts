// Ett fel blir en kod ur en fast lista och ett ja eller nej till omtag. Felets text följer aldrig med: den kan bära ett
// namn, en adress eller en sökväg.
import { type Databaspool, Lagringsfel, saktDatabasfel } from '@scout/grund-databas';
import { FilFel, type FilFelKod } from '@scout/grund-filer';
import { FELKODER, type Felkod } from '@scout/grund-jobb/typer';
import { Jobbstopp, type Loggkod } from './typer.ts';

/** Felen som har kommit ur databasen. En bruten anslutning har ingen egen kod, så det går inte att se på felet självt. */
const UR_DATABASEN = new WeakSet<object>();

async function fanga<T>(fraga: Promise<T>): Promise<T> {
  try {
    return await fraga;
  } catch (fel) {
    if (typeof fel === 'object' && fel !== null) UR_DATABASEN.add(fel);
    throw fel;
  }
}

/** Samma pool, men felen ur den känns igen av felkodFor. Hela dealerworkern och jobbkoden använder den. */
export function markDatabasen(pool: Databaspool): Databaspool {
  return {
    query: (sql, varden) => fanga(pool.query(sql, varden)),
    async connect() {
      const klient = await fanga(pool.connect());
      // Drivrutinens svar på om en transaktion pågår. transaktion() frågar efter det, och PGlite saknar det.
      const { getTransactionStatus } = klient as { getTransactionStatus?: () => unknown };
      return {
        query: (sql, varden) => fanga(klient.query(sql, varden)),
        release: (kasta) => klient.release(kasta),
        ...(getTransactionStatus && { getTransactionStatus: () => getTransactionStatus.call(klient) }),
      };
    },
    end: () => pool.end(),
  };
}

const arDatabasfel = (fel: unknown): boolean =>
  fel instanceof Lagringsfel || (typeof fel === 'object' && fel !== null && UR_DATABASEN.has(fel));

/** Det som skrivs i jobbet. Databasen och fillagret säger inget om jobbet självt, så då får det ett försök till. */
export function felkodFor(fel: unknown): { kod: Felkod; omtag: boolean } {
  if (fel instanceof Jobbstopp && FELKODER.includes(fel.kod)) return { kod: fel.kod, omtag: fel.omtag };
  if (arDatabasfel(fel)) return { kod: 'databas', omtag: true };
  if (fel instanceof FilFel) return { kod: 'lagring', omtag: true };
  return { kod: 'okant', omtag: false };
}

/** Felen som säger något om filen. Resten säger att lagret inte svarar eller att jobbet ska sluta, och går ut som de är. */
const FILENS: ReadonlySet<FilFelKod> = new Set<FilFelKod>(['felformad', 'saknas', 'inaktuell', 'for_stor', 'fel_typ', 'ogiltigt']);

/** För den som läser en fil som jobbet ska använda: en fil som är borta eller trasig blir underlag. */
export const somUnderlag = (fel: unknown): unknown => (fel instanceof FilFel && FILENS.has(fel.kod) ? new Jobbstopp('underlag') : fel);

/** Det som skrivs i loggen när kön inte svarar: databasens egen kod när det finns en. */
export const loggkodFor = (fel: unknown): Loggkod => (arDatabasfel(fel) ? saktDatabasfel(fel).kod : felkodFor(fel).kod);
