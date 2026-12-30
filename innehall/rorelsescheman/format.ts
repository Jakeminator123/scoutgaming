// Orden som en rörelse, ett filmklipp och ett moment delar. Bara typer.

/**
 * Ställningen där ett klipp får börja eller sluta: A1 vila, A1.2 avslappnad vila, A2.3 vid skon, A2M handbytet och
 * S1 insamlingen. A3 är handen vid ett lagt kort, och vilket kort säger målet. A3 står kvar tills ägaren har svarat på
 * fråga 7 i målbilden.
 */
export type Ankare = 'A1' | 'A1.2' | 'A2.3' | 'A2M' | 'S1' | 'A3';

/** Vad handlingen gäller. Vilka fält som ska finnas avgör speltypen i sitt `kontrakt/handlingar.ts`. */
export type Klippmal = {
  readonly plats?: number; readonly hand?: number; readonly kort?: number; readonly riktning?: 'ut' | 'in';
};

/**
 * En sak dealern ska göra, i ordning. Speltypen fyller i sina handlingar som `H`, för `innehall` läser aldrig `spel`.
 * Tiderna är millisekunder på serverns klocka: momentet börjar tidigast vid `tidigast` och är över vid `klar`.
 */
export type Moment<H extends string = string> = {
  readonly nr: number;
  readonly handling: H;
  readonly mal: Klippmal;
  readonly fran: Ankare;
  readonly till: Ankare;
  readonly tidigast: number;
  readonly klar: number;
  /** Kortet som rör sig. Bara dragnumret, så att ett dolt kort aldrig avslöjas. */
  readonly kort?: { readonly shoeDraw: number };
};
