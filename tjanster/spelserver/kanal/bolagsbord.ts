// Gränsen för bolagets egen läsning: står bordet hos ett bolag där den inloggade är aktiv medlem?
import { BolagsFel, kravBehorighet } from '@scout/grund-bolag';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import type { BolagsAktor } from '@scout/grund-konton/kanal';
import { lasBord } from '@scout/grund-spelbord';

/**
 * Bolaget kommer bara ur bordets rad, aldrig ur anropet. false för ett okänt bord, ett annat bolags bord, en avstängd medlem
 * och ett avstängt bolag: den som frågar får inte veta vilket. En återkallad session och ett databasfel kastas.
 */
export function arBolagetsBord(pool: Databaspool, aktor: BolagsAktor, bordId: string): Promise<boolean> {
  return transaktion(pool, async (tx) => {
    const bord = await lasBord(tx, bordId);
    if (!bord) return false;
    try {
      await kravBehorighet(tx, aktor, bord.bolagId, 'skobevis.lasa');
      return true;
    } catch (fel) {
      if (fel instanceof BolagsFel && fel.kod === 'saknas') return false;
      throw fel;
    }
  }, { lage: 'las' });
}
