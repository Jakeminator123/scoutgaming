// Rörelseprovet på den egna datorn: spåren till provets filmer i studions fillager, och rörelsernas rader i databasen. Jobbet som
// tar emot en docka bakar provet, och utan dem faller det. Spåren är påhittade, ur provpaket.ts, och försvinner med fillagret.
import { transaktion } from '@scout/grund-databas';
import { registreraFil } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { sparfil } from '@scout/innehall-rorelser/paket/lagret';
import { laggInRader, PROVETS_RADER } from '@scout/tjanster-dealerworker/jobb/dockan';
import { provpaket } from '../provpaket.ts';
import { medPool } from './konton.ts';
import type { Databas } from './typer.ts';

/**
 * Rutan i den hela given där kortet byter hand. Talet är provdockans, ur dockmapp.ts, och inte spårens, där det är dragets sista
 * ruta: klickproven lägger in provdockans rörelser efteråt, och samma rad med ett annat handbyte nekas.
 */
const HANDBYTET = 17;

/**
 * Går att köra om. `filmapp` är studions fillager, som dealerworkern läser. Utan `medRader` läggs bara spåren in: med --med-spel
 * kommer raderna med Dealerbordet, och dockan i --docka kan ha ett annat handbyte.
 */
export async function laggInRorelseprovet(
  { studio, ca }: Pick<Databas, 'studio' | 'ca'>,
  { filmapp, medRader }: { filmapp: string; medRader: boolean },
): Promise<void> {
  const klient = skapaLokalKlient(filmapp);
  // Den lokala klienten har ingen nyckel, men gränssnittet frågar efter en.
  const val = { nyckel: 'lokal', abortSignal: AbortSignal.timeout(60_000) };
  await medPool(studio, ca, async (pool) => {
    for (const { film, innehall } of provpaket()) {
      const fil = sparfil(KVITTO, film, innehall);
      await transaktion(pool, (tx) => registreraFil(tx, fil));
      if (await klient.head(fil.path, val)) continue;
      await klient.put(fil.path, innehall, { ...val, access: 'private', contentType: fil.contentType });
    }
    if (!medRader) return;
    const rader = PROVETS_RADER.map((rad) => ({ rad, handbyte: rad.handling === 'ge-kort' ? HANDBYTET : null }));
    await transaktion(pool, async (tx) => void (await laggInRader(tx, rader)));
  });
}
