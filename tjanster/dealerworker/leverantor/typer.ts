// Det dealerworkern behöver av en yttre leverantör. Ingen riktig finns än: film.ts och modell.ts är klienter utan väg ut på nätet.
import type { Koder, Leverantorssvar } from '@scout/grund-jobb';

/** En fil som följer med ett köp, läst ur det privata lagret innan köpet görs. En bild är omskriven utan sina uppgifter. typ är filens innehållstyp. */
export type Underlagsfil = { readonly id: string; readonly typ: string; readonly innehall: Uint8Array };

/**
 * Varje anrop följer signalen. Inget svar och inget fel får bära en nyckel, ett namn, leverantörens text eller köpets nummer.
 */
export interface Leverantor {
  /** Filerna som skicka tar med. Anropas innan köpet sparas. Kastar Jobbstopp underlag när payloaden eller en fil inte duger. */
  filer(payload: Koder): readonly string[];
  /**
   * Kostar pengar. referens är köpets id, och den följer med så att köpet går att leta efter. Anropas bara av skicka.ts, aldrig
   * direkt av en jobbkod, och beställer en enda gång. nekad svaras bara när det är säkert att inget är köpt och att
   * leverantören inte har kvar något av underlaget: den har sagt nej, och svarat att den inte har vår referens. Annars kastar
   * anropet, och köpet blir oklart.
   */
  skicka(payload: Koder, signal: AbortSignal, referens: string): Promise<Leverantorssvar>;
  /** Frågar på vår referens. saknas betyder bara att tjänsten inte har den nu, aldrig att inget är köpt. Får göras om. */
  leta(referens: string, signal: AbortSignal): Promise<{ readonly lage: 'finns'; readonly uppgift: string } | { readonly lage: 'saknas' }>;
  /** Hur det går med ett jobb hos leverantören. Krediterna är hela tal. null är ett misslyckat utan ett belopp som går att läsa, aldrig 0. Får göras om. */
  hamta(uppgift: string, signal: AbortSignal): Promise<
    | { readonly lage: 'pagar' }
    | { readonly lage: 'klart'; readonly krediter: number }
    | { readonly lage: 'misslyckat'; readonly krediter: number | null }
  >;
  /** Tar bort det som leverantören har kvar. Svaret sparas på köpet som bevis. Får göras om. */
  radera(uppgift: string, signal: AbortSignal): Promise<Koder>;
}
