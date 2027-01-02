// Rörelsernas format: spåret ruta för ruta, och rörelsen som bär det. Bara typer.
//
// Allt mäts i meter i bordets riktningar (se @scout/innehall-bord/format). Rutorna räknas från 0.
//
// Spårets fältnamn är desamma som i innehall/rigg/figur, eftersom figurmodellen läser dem. Listorna är med flit inte
// readonly: då går ett spår att lämna till figurmodellen som det är. Ändra ändå aldrig ett spår, gör ett nytt.
import type { HandNr, Plats } from '@scout/innehall-bord/format';

/** Handen som en delning tar kortet från. Den är alltid lägre än handen som får kortet. */
export type Kallhand = 1 | 2 | 3;

/**
 * En arm: axel, armbåge, handled och handens 21 punkter. Punkt 0 är handleden, 4 tummens topp och 8, 12, 16 och 20 fingrarnas.
 * `kantstod` är pekfingrets stöd mot kortets kant. Finns det i rutan är stoppet förberett, också när talet är 0.
 */
export type Arm = { s: number[]; e: number[]; w: number[]; p: number[][]; kantstod?: number };

/**
 * Kortet som hör till rutan: mitt, långsidans riktning och framsidans riktning. `oppningsgrepp` är greppet när kortet vänds
 * upp. `tumgrepp` och `langgrepp` är tummens och långfingrets egna tal i samma grepp, och gäller före det när de finns.
 */
export type Spelkort = {
  c: number[];
  l: number[];
  n: number[];
  b?: number[];
  tumfas?: number;
  stack?: number;
  pinch?: number;
  oppningsgrepp?: number;
  tumgrepp?: number;
  langgrepp?: number;
};

/** En sak på bordet eller i handen, till exempel en marker. `c` är mitten av undersidan. */
export type Sak = { slag: string; plats?: string; yaw?: number; antal: number; c: number[]; tumgrepp?: number };

/**
 * En ruta: höger och vänster arm, huvudet (`h`), punkten blicken går mot (`g`), ansiktet (`a`), kortet och sakerna på bordet.
 * `mjukOppning` är paketets uppgift om hur handen öppnas. Styrkoden i riggen läser den bara för en docka med handprofilen m1.
 */
export type Ruta = {
  R: Arm;
  L: Arm;
  h: number[];
  g: number[];
  hv?: number[];
  hvSen?: number[];
  ht?: number;
  a?: Record<string, number> | null;
  card?: Spelkort | null;
  bord?: Sak[];
  mjukOppning?: boolean;
};

/** `rests` är samma ruta som rörelsens `landning`, eller saknas. */
export type Spar = { hip: number[]; frames: Ruta[]; rests?: number; leavesShoe?: number; synligt?: boolean[] };

/** Ställningen som rörelsen börjar eller slutar i, till exempel A2.3. Två klipp i följd ska ha samma namn och samma version. */
export type Ankare = { readonly namn: string; readonly version: string };

/** En ändring i ett recept. Helt just vid tiden, och mjukt in och ut så länge som `varar` säger, åt varje håll. */
export type Andring = {
  readonly del: 'hand' | 'armbage' | 'blick';
  /** Null för blicken. */
  readonly sida: 'R' | 'L' | null;
  /** Sekunder in i rörelsen. */
  readonly tid: number;
  /** Sekunder. */
  readonly varar: number;
  /** Meter i bordets riktningar. */
  readonly flytt: readonly [number, number, number];
  /** Blicken: vrid också huvudet. */
  readonly huvud: boolean;
};

/** Vad en framräknad rörelse är gjord ur. En justerad bär sitt recept, så att den går att räkna om från källan. */
export type GjordUr =
  | { readonly rorelse: string; readonly version: number; readonly satt: 'flyttat kort' | 'baklänges' }
  | { readonly rorelse: string; readonly version: number; readonly satt: 'justerad'; readonly andringar: readonly Andring[] };

export type Rorelse = {
  /** Kommer alltid från den som anropar, aldrig ur spåret eller ett filnamn: i källan kan de bära ett personnamn. */
  readonly id: string;
  readonly version: number;
  readonly namn: string;
  /** Vad dealern gör. Listan över handlingar är spelets. */
  readonly handling: string;
  /** Null när rörelsen inte hör till någon plats. Dealerns kort har varken plats eller hand. */
  readonly plats: Plats | null;
  readonly hand: HandNr | null;
  /** Bara på en delning som tar kortet från en annan hand än den närmast före `hand`. Saknas fältet är det den närmaste. */
  readonly franHand?: Kallhand;
  readonly kort: number | null;
  readonly riktning: 'ut' | 'in' | null;
  /** Samma form som `Bordsmatt.form`. */
  readonly bordsform: string;
  readonly fran: Ankare;
  readonly till: Ankare;
  readonly bilderPerSekund: number;
  /**
   * Rutan där det ligger på bordet. För ett kort och för `ut` är det den första, och därefter ligger det helt stilla till
   * slutet, eller tills kortet byts mot nästa kort ur skon. För `in` är det den sista, och det ligger stilla fram till dess.
   */
  readonly landning: number | null;
  /** Rutan där kortet går över till andra handen. Bara i en hel giv: där börjar klippet efter ett överlapp. Dealerns kort 2 byter aldrig hand. */
  readonly handbyte: number | null;
  /** Null betyder att ursprunget inte är angivet. Paketet säger inte vilka av dess rörelser som är framräknade. */
  readonly gjordUr: GjordUr | null;
  readonly spar: Spar;
};
