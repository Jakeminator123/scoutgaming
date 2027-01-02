// Kontraktet mellan webbläsaren och rutterna som beställer ett klipp från kartan. Bara typer.
//
// Direktivet skickas aldrig härifrån. Servern läser det ur kortet och sparar det bara som beställningens notering.
import type { Skal, Vag } from '@scout/innehall-rorelser/vagar';
import type { Klippkort } from '@scout/innehall-rorelsescheman/format';

/** Sätten som går att beställa i dag. Ett nytt sätt läggs till här, i `SATTEN` i bestall-klipp.ts och i skärmens ord. */
export type Bestallsatt = Extract<Vag, 'gor-klar' | 'rakna-fram'>;
/** En rörelses id och version i databasen. */
export type Rorelseref = { readonly id: string; readonly version: number };

/** Kroppen till POST /studio/api/bestallningar/plan. Kortet är det som kartan visar, med ankarnas namn. */
export type Planfraga = { readonly dealerId: string; readonly kort: Klippkort };

/**
 * 200. Inget är skrivet. `vagar` är sätten som ger något just nu, med rörelsen de utgår från: den som görs klar, eller den som
 * kortet räknas ur. `stangda` är de andra, med skälet som en kod. `version` är dockans, och null när hon inte har någon. `gors` är
 * sant medan ett annat klipp görs för samma docka: då får en beställning svaret pagar_redan, och går att göra om efteråt.
 */
export type Plansvar = {
  readonly version: number | null;
  readonly vagar: readonly { readonly satt: Bestallsatt; readonly ur: Rorelseref }[];
  readonly stangda: readonly { readonly vag: Vag; readonly skal: Skal }[];
  readonly gors: boolean;
};

/**
 * Kroppen till POST /studio/api/bestallningar. `nyckel` skapas när rutan öppnas och följer med varje tryck, så att två tryck blir en
 * beställning. `version` och `ur` är de som planen visade. Servern räknar om allt, och gäller något annat nu blir svaret inaktuell.
 */
export type Bestallfraga = Planfraga & { readonly nyckel: string; readonly satt: Bestallsatt; readonly version: number; readonly ur: Rorelseref };

/**
 * 200. `bestalld`: klippet görs av jobbet, och samma nyckel en gång till ger samma svar. `klar`: rörelsen var redan färdig, så
 * inget är beställt. Varje nej bär bara `kod` och `begaran`: saknas för en dealer eller en rörelse som inte finns eller inte är
 * hennes, inaktuell när kortet eller dockan har ändrats, pagar_redan när ett annat klipp görs, och annan_bestallning när nyckeln
 * redan har använts till något annat.
 */
export type Bestallsvar =
  | { readonly utfall: 'bestalld'; readonly nummer: number; readonly jobb: { readonly id: string } }
  | { readonly utfall: 'klar' };
