// En uppgift som får saknas på sidan, till exempel veckans pengar. Resten av sidan ritas ändå.
import { type Databaspool, SakertFel, saktDatabasfel, transaktion, type Tx } from '@scout/grund-databas';
import { pool } from '../miljo.ts';

/**
 * Läser i en egen läsande transaktion. null: det gick inte, och rutan säger det. Det är aldrig samma sak som 0.
 * Anropa den i rita, aldrig i las: där är sidans egen transaktion öppen, och ett fel här hade fällt den också.
 * las prövar rätten igen, eftersom transaktionen är ny. namn är källans ord i loggen.
 */
export async function lasKalla<T extends {}>(
  namn: string,
  las: (tx: Tx) => Promise<T>,
  hamtaPool: () => Promise<Databaspool> = pool,
): Promise<T | null> {
  try {
    return await transaktion(await hamtaPool(), las, { lage: 'las' });
  } catch (fel) {
    console.error(`${namn} kunde inte läsas: ${felkod(fel)}`);
    return null;
  }
}

/** Bara en fast kod. Felets egen text kan bära en adress eller uppgifter om ett bolag. */
function felkod(fel: unknown): string {
  if (fel instanceof SakertFel) return fel.kod;
  const { kod, cause } = saktDatabasfel(fel);
  return typeof cause === 'string' ? `${kod} ${cause}` : 'okant';
}
