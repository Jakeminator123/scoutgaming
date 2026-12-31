// Orden som en rörelse, ett filmklipp och ett moment delar. Bara typer.
import type { Ankare } from '@scout/innehall-rorelser/format';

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

/** Förvalet spelas först, en variant ibland, och en bortvald aldrig. */
export type Klippval = 'forval' | 'variant' | 'bortvald';

/** Något dealern ska kunna göra: en handling och vad den gäller. */
export type Uppgift = { readonly handling: string; readonly mal: Klippmal };

/** En film, eller en bit av den: från rutan `start`, så många rutor. `avtryck` är filens SHA-256. */
export type Kedjebit = {
  readonly avtryck: string; readonly start: number; readonly rutor: number; readonly fran: Ankare; readonly till: Ankare;
};

/** En rad i ett rörelseschema: ett klipp på en väg. En väg är handling, mål, från och till. */
export type Schemarad = Uppgift & {
  /** Lägst först. 4 är parkerad. */
  readonly niva: 1 | 2 | 3 | 4;
  /** Utan klippet går en runda inte att spela. Kommer ur speltypens kontrakt. */
  readonly kravs: boolean;
  readonly fran: Ankare;
  readonly till: Ankare;
  /** Filmerna efter varandra. Den sista rutan i en bit är samma som den första i nästa. */
  readonly kedja: readonly Kedjebit[];
  /** Hela kedjan. En skarvruta räknas en gång. */
  readonly rutor: number;
  readonly val: Klippval;
  /** Bara på en variant. */
  readonly hurOfta: 'sallan' | 'ibland' | 'ofta' | null;
  /** Bara på en variant: små bokstäver, siffror och bindestreck. */
  readonly slutord: string | null;
  readonly beskrivning: string | null;
  readonly stamning: string | null;
  /** Regissören utifrån får välja klippet. Av från början. */
  readonly styrs: boolean;
};

/** Så länge bordet väntar, i millisekunder: vägen till skon, och ett kort från skon till skon. */
export type Klipptider = { readonly ledMs: number; readonly kortMs: number };
