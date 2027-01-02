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
  /** 1 till 3: handen som en delning tar kortet från, bara när det inte är den närmast före `hand`. Inget schema har en sådan rad än. */
  readonly franHand?: number;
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
  /** Från 1 och uppåt, lägst först. I standardlistan är 4 parkerad. */
  readonly niva: number;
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
  /** Får spelas medan en spelare väljer. Utelämnat är nej. */
  readonly lugn?: boolean;
};

/** Så länge bordet väntar, i millisekunder: vägen till skon, och ett kort från skon till skon. */
export type Klipptider = { readonly ledMs: number; readonly kortMs: number };

/** En plats på kartan: handling, mål, från och till. Ankarna står med bara namnet, som i `vagen`. */
export type Klippkort = Uppgift & { readonly fran: Ankarnamn; readonly till: Ankarnamn };

/** Klippet som ett val gäller: en rörelses version eller ett filmklipp. */
export type Klippref =
  | { readonly slag: 'rorelse'; readonly id: string; readonly version: number }
  | { readonly slag: 'film'; readonly id: string };

/** Det som ett klipp är gjort för. `kamera` är null för en rörelse. */
export type Klippuppgift = Uppgift & {
  readonly slag: Klippref['slag'];
  readonly fran: Ankare;
  readonly till: Ankare;
  readonly rutor: number;
  readonly bilderPerSekund: number;
  readonly bordsform: string;
  readonly kamera: string | null;
  readonly rattighet: 'unclear' | 'cleared' | 'blocked';
};

/** Det som ett kort kräver av ett klipp. Null betyder att kortet inte ställer det kravet. */
export type Kortkrav = Klippkort & {
  readonly versioner: { readonly fran: string; readonly till: string } | null;
  readonly bordsform: string;
  readonly kamera: string | null;
  readonly hogstMs: number | null;
};

/** Varför ett klipp inte passar på ett kort. */
export type Besked =
  | 'fel_handling' | 'fel_mal' | 'fel_ankare' | 'fel_ankarversion' | 'for_langt' | 'fel_bordsform' | 'fel_kamera' | 'sparrad';

/** Fälten som ägaren skriver på ett val. */
export type Valfalt = Pick<Schemarad, 'hurOfta' | 'slutord' | 'styrs' | 'beskrivning' | 'stamning'>;

/** Ett sparat val hos en dealer. `kort` är null när klippet saknar plats. */
export type Valrad = Valfalt & {
  readonly klipp: Klippref;
  /** Källans SHA-256 när valet sparades. */
  readonly avtryck: string;
  readonly kort: Klippkort | null;
  readonly val: Klippval;
  readonly vilande: boolean;
  readonly lage: 'kvar' | 'tillbakadragen' | 'raderad';
  readonly revision: number;
};

/** Förvalet som skärmen visade på ett kort. `revision` är radens, och null när klippet inte har någon rad: då är förvalet listans. */
export type Visatforval = { readonly klipp: Klippref; readonly revision: number | null };

/** En rad som ska bli som den var, med alla fält utskrivna. `revision` är den som raden fick av trycket. */
export type Aterstalld = Valfalt & { readonly klipp: Klippref; readonly revision: number; readonly kort: Klippkort; readonly val: Klippval };

/** Ägarens direktiv för ett kort hos en dealer. Det står kvar när klippen byts. */
export type Kortrad = {
  readonly kort: Klippkort;
  readonly beskrivning: string | null;
  readonly stamning: string | null;
  readonly lugn: boolean;
  readonly revision: number;
};

/** En rad som den var och som den blev. `fore` är null när raden är ny. */
export type Andrad<R> = { readonly fore: R | null; readonly efter: R };

export type Valsvar =
  | { readonly utfall: 'sparat' | 'oforandrat'; readonly andrade: readonly Andrad<Valrad>[] }
  | { readonly utfall: 'passar_inte'; readonly besked: readonly Besked[] };

export type Direktivsvar = { readonly utfall: 'sparat' | 'oforandrat'; readonly andrad: Andrad<Kortrad> };

/** Har någon tagit ställning till klippet? */
export type Granskning = 'ny' | 'godkand' | 'underkand';

/** Ett klipp på kartan, med det som gäller hos dealern just nu. */
export type Kartklipp = {
  readonly klipp: Klippref;
  readonly uppgift: Klippuppgift;
  /** Null när klippet saknar plats. */
  readonly kort: Klippkort | null;
  readonly granskning: Granskning;
  /** Det som gäller nu. Ett klipp som aldrig spelas är bortvalt här, också när raden säger något annat. */
  readonly val: Klippval;
  /** Null när klippet inte står i listan. För en filmdealer är det valet i den senaste versionen, som låser ett förval som viker som variant. */
  readonly listans: Klippval | null;
  /** Sant när klippet är variant bara för att dealern har ett eget förval på kortet. När det försvinner blir klippet förval igen, utan rad. */
  readonly viker: boolean;
  /** Dealerns egen rad, med revisionen till nästa ändring. */
  readonly rad: Valrad | null;
  /** Låses vid nästa Lägg ut. */
  readonly foljerMed: boolean;
  /**
   * Falskt när servern nekar förval och variant på varje kort: raden är tillbakadragen eller raderad, källan är utbytt eller
   * filmklippet är underkänt. Ett sådant klipp ska inte lysa upp något kort.
   */
  readonly garAttValja: boolean;
};

/**
 * Det som händer med förvalet när ett klipp dras tillbaka eller raderas. `inget`: klippet är inte förval. `tar-over`: klippet blir
 * nytt förval på kortet. `hal`: kortet får inget förval.
 */
export type Klippfoljd = { readonly slag: 'inget' } | { readonly slag: 'tar-over'; readonly klipp: Klippref } | { readonly slag: 'hal' };

/** Ett klipp som ska dras tillbaka eller raderas. `vantad` är följden som skärmen visade före trycket. */
export type Borttagning = {
  readonly dealerId: string; readonly klipp: Klippref;
  /** Revisionen som skärmen visade, och null när klippet inte har någon rad. */
  readonly revision: number | null;
  readonly lage: 'tillbakadragen' | 'raderad';
  /** Kontot som tryckte. */
  readonly av: string;
  readonly vantad?: Klippfoljd;
};
/** Varje ändrad rad som den var och som den blev, klippet först. */
export type Borttagen = { readonly utfall: 'sparat' | 'oforandrat'; readonly andrade: readonly Andrad<Valrad>[]; readonly foljd: Klippfoljd };

/**
 * Klippet som ett utbytt val läggs på. `till` bär revisionen på dealerns rad, och null när hon inte har någon. `nytt`: dealern har
 * aldrig haft ett val på klippet. `vacks`: hon har ett bortval som vilar, och det skrivs över. `valt`: klippet har redan ett val, ägarens eller
 * ett annat förslags. Det ändras inte, och bara det gamla läggs i vila.
 */
export type Flyttforslag = { readonly till: Visatforval; readonly lage: 'nytt' | 'vacks' | 'valt' };

/** Ett val som inte spelas längre, fast ägaren inte har tagit bort det. */
export type Vilandeval = {
  /** Dealerns egen rad: kortet och det som ägaren valde. */
  readonly rad: Valrad;
  /** Klippet som låg där. */
  readonly uppgift: Klippuppgift;
  /** `utbytt`: dagens lista har inte klippets film. `vilar`: klippet finns kvar, men någon har lagt valet i vila. */
  readonly orsak: 'utbytt' | 'vilar';
  /** Klippen som ligger på kortet i dag, i kartans ordning. */
  readonly nu: readonly Kartklipp[];
  /** Null när kortet inte har fått något nytt klipp, och alltid för ett som `vilar`. */
  readonly forslag: Flyttforslag | null;
};
/** Ett förslag som skärmen visade: valet med sin revision, och klippet som det läggs på. */
export type Overflytt = { readonly klipp: Klippref; readonly revision: number; readonly till: Visatforval };
/** Varje ändrad rad som den var och som den blev, det nya klippet före det gamla. `nya` är klippen som dealern aldrig har haft ett val på. */
export type Overflyttsvar = { readonly utfall: 'sparat' | 'oforandrat'; readonly andrade: readonly Andrad<Valrad>[]; readonly nya: readonly Klippref[] };

/** Varför dealerns val inte går att låsa, ett kort i taget. `vag` står med när uppgiften har klipp på en annan väg: då gäller bristen bara den. */
export type Kortbrist = {
  readonly slag: 'utan-klipp' | 'utan-forval' | 'gar-inte-hem' | 'for-langt'; readonly uppgift: Uppgift; readonly vag?: Pick<Klippkort, 'fran' | 'till'>;
};

/** `tomma` är frivilliga uppgifter där inget klipp är valt. De stoppar inte. */
export type Schemasvar =
  | { readonly utfall: 'klar'; readonly schema: { readonly id: string; readonly version: number }; readonly tomma: readonly Uppgift[] }
  | { readonly utfall: 'brister'; readonly brister: readonly Kortbrist[] };
