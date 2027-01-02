// Det som mappens två kommandon delar: migrators adress ur miljön, och ett fel som går att visa.
import { Lagringsfel } from './fel.ts';
import { provaAdress } from './pool.ts';
import { Installationsfel } from './schemafiler.ts';
import type { Adressdelar } from './typer.ts';

/** Installationens eget lås: SCUT och INST i ASCII. Ögonblicksbilden tar det delat. */
export const INSTALLATIONSLAS = [0x53435554, 0x494e5354];

/** Adressen skrivs aldrig ut. Delarna har inget lösenord och går att visa. */
export function lasMigratoradress(): { adress: string; delar: Adressdelar } {
  const adress = process.env['SCOUT_MIGRATOR_ADRESS'];
  if (!adress) throw new Installationsfel('ogiltigt_val', 'Miljövariabeln SCOUT_MIGRATOR_ADRESS saknas.');
  try {
    return { adress, delar: provaAdress(adress) };
  } catch (fel) {
    // Texten säger vilken del av adressen som är fel, aldrig vad den innehåller.
    throw new Installationsfel('ogiltigt_val', (fel as Error).message);
  }
}

/** Drivrutinens egen text kan bära adressen eller ett värde, så bara koden visas. */
export function felrad(fel: unknown): string {
  if (fel instanceof Installationsfel) return fel.message;
  if (fel instanceof Lagringsfel) return `Databasen svarade nej (${[fel.kod, fel.regel].filter(Boolean).join(', ')}).`;
  const { code } = (fel ?? {}) as { code?: unknown };
  return `Kommandot avbröts (${typeof code === 'string' && /^[0-9A-Z_]{5,40}$/.test(code) ? code : 'okänt fel'}).`;
}
