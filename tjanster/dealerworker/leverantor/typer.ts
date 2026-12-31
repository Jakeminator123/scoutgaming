// Det dealerworkern behöver av en yttre leverantör. Ingen riktig finns än: den första kommer i en egen leverans.
import type { Koder, Leverantorssvar } from '@scout/grund-jobb';

/**
 * Varje anrop görs en gång och följer signalen. Inget svar och inget fel får bära en nyckel eller ett namn.
 */
export interface Leverantor {
  /**
   * Kostar pengar. Anropas bara av skicka.ts, aldrig direkt av en jobbkod. nekad svaras bara när det är säkert att inget är
   * köpt och att leverantören inte har kvar något av underlaget. Annars kastar anropet, och köpet blir oklart.
   */
  skicka(payload: Koder, signal: AbortSignal): Promise<Leverantorssvar>;
  /** Hur det går med ett jobb hos leverantören. Krediterna är hela tal. Får göras om. */
  hamta(uppgift: string, signal: AbortSignal): Promise<{ readonly lage: 'pagar' } | { readonly lage: 'klart' | 'misslyckat'; readonly krediter: number }>;
  /** Tar bort det som leverantören har kvar. Svaret sparas på köpet som bevis. Får göras om. */
  radera(uppgift: string, signal: AbortSignal): Promise<Koder>;
}
