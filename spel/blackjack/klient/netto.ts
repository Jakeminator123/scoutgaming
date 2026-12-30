// Rundans resultat för spelaren: det servern säger att rundan drog och gav tillbaka, med sidoinsatser och försäkring.
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { utfallSyns } from './klocka.ts';
import { arBelopp, jamfor, type Utfall } from './regler.ts';

/**
 * Bara ur me.lastSettlement, och bara för rundan på bordet när utfallet får synas. Händerna räknas aldrig ihop här.
 * null när servern inte har sagt något som gäller. Det är aldrig samma sak som 0.
 */
export function rundansNetto(
  lage: Bordslage, nu: number,
): { roundId: string; insats: number; ater: number; netto: number; utfall: Utfall } | null {
  const senast = lage.me.lastSettlement;
  if (!senast || senast.roundId !== lage.roundId || !utfallSyns(lage, nu)) return null;
  const { roundId, insats, ater } = senast;
  if (!arBelopp(insats) || !arBelopp(ater)) return null;
  return { roundId, insats, ater, netto: ater - insats, utfall: jamfor(insats, ater) };
}
