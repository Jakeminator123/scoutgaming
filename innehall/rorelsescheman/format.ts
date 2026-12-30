// Orden som en rörelse, ett filmklipp och ett moment delar. Bara typer.

/**
 * Namnet på ställningen där ett klipp börjar eller slutar: fri text på 1 till 40 tecken, samma regel som databasens
 * `start_anchor` och `end_anchor`. Namnen kommer med klippen, så ett nytt ankare kräver ingen ändring här. I dag finns
 * A1 vila, A1.2 avslappnad vila, A2.3 vid skon, A2M handbytet, S1 insamlingen och A3, handen vid ett lagt kort. Vilket
 * kort säger målet. Ställningens version står hos rörelsen, i `Ankare` i innehall/rorelser.
 */
export type Ankarnamn = string;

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
  readonly fran: Ankarnamn;
  readonly till: Ankarnamn;
  readonly tidigast: number;
  readonly klar: number;
  /** Kortet som rör sig. Bara dragnumret, så att ett dolt kort aldrig avslöjas. */
  readonly kort?: { readonly shoeDraw: number };
};
