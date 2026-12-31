// Typerna mellan provsidan, scenerna och webbläsarproven. Bara inne i paketet.
import type { Kamera, KortId } from '@scout/innehall-bord/format';
import type { Bordskort, Docka, Gronmatt, Uppspelare } from '@scout/visning-scen3d';
import type { Punkt } from './provdocka/typer.ts';

/** Ett val på sidan. Det första svaret är förvalet. */
export type Provval = {
  id: string;
  namn: string;
  svar: readonly { id: string; namn: string }[];
  /** Texten på knappen för en egen färg. Med den kan svaret också vara en färg, skriven som #1a7f4b i adressen. */
  egenFarg?: string;
};

export type Provscenrad = { id: string; namn: string; text: string; val: readonly Provval[] };

export type Provsida = {
  rutor: number;
  /** Stannar på en ruta och ritar om. */
  stall(ruta: number): void;
  /** Ledens plats i världen. Lednamnet är GLB-filens, till exempel `eye.L`. */
  punkt(led: string): Punkt;
  /** Bildpunktens färg, 0 till 255 per färg. x och y går från 0 till 1, räknat från övre vänstra hörnet. */
  farg(x: number, y: number): readonly [number, number, number];
  /** Nät, bilder och program som ligger kvar i grafikminnet. Noll efter stang(). */
  minne(): number;
  /** Stannar scenen och lämnar tillbaka allt den har tagit. */
  stang(): void;
};

/** Scenen Bordet. Proven byter bord och bakgrund utan att starta om, och frågar var ringarna syns på ytan. */
export type Bordssida = Provsida & Pick<Uppspelare, 'bytBord' | 'bytBakgrund' | 'vidPlatser'>;

/** Scenen Korten. `lagg` stannar rörelsen, så att proven kan lägga egna kort utan att starta om. */
export type Kortsida = Bordssida & Pick<Uppspelare, 'lagg'>;

/** Rundan som filmbitar. `start` är rundans ruta där bitens första ruta visas. Den är också den förra bitens sista. */
export type Spelplan = {
  readonly led: readonly { readonly avtryck: string; readonly forsta: number; readonly sista: number; readonly start: number }[];
  readonly rutor: number;
  /** Rutan där varje kort ligger på bordet, i ordning. Ett kort som vänds landar två gånger. */
  readonly landar: readonly { readonly id: KortId; readonly ruta: number }[];
};

/** En färdig pose, och var den syns på ytan. `punkt` är redan ledens plats i världen. */
type Posesida = Pick<Uppspelare, 'visaPose'> & { skarmpunkt: Uppspelare['punkt'] };

/** Det tomma bordet, som de andra scenerna med ett bord bygger på. */
export type Bordsstart = Kortsida & Pick<Uppspelare, 'film' | 'docka' | 'ritning'> & Posesida;

/** Scenen Paketfilmen. `stall` räknar rutor över hela rundan och är klar genast när filmerna är ritade. */
export type Filmsida = Omit<Kortsida, 'stall'> & {
  stall(ruta: number): void | Promise<void>;
  readonly plan: Spelplan;
  /** Hur grön filmens första bild är. Filmen pekas ut med de tolv första tecknen i sitt avtryck. */
  gront(avtryck: string): Promise<Gronmatt | null>;
};

/** Scenen Dealern. `rutor` gäller rörelsen som är vald, och vilan har en enda ruta. */
export type Dealersida = Provsida &
  Pick<Docka, 'handhojd' | 'ruta'> &
  Pick<Uppspelare, 'ritning' | 'vidPlatser'> &
  Posesida & {
    /** Spelar en rad i listan, räknat från 0. Klar när rörelsen har startat, eller när sidan har sagt varför den inte gick. */
    spela(rad: number): Promise<void>;
  };

/** Scenen En hand. `rutor` och `stall` gäller den plan som spelas. */
export type Handsida = Provsida &
  Pick<Uppspelare, 'ritning' | 'vidPlatser'> & {
    /** Spelar en hand ur listan från början. Klar när den är slut, eller när en senare `spela` har tagit över. */
    spela(id: string, val?: { readonly utanKlipp?: boolean }): Promise<void>;
    /** Korten som ligger efter de planer som har spelats klart. */
    ligger(): readonly Bordskort[];
  };

/**
 * Startar en scen på sidans rityta. Sidan lägger `Sidansprov` på `globalThis.provsida` och sätter `data-lage`
 * på body till `laddar`, `klar` eller `fel`. Ett fel står kvar tills sidan laddas om.
 */
export type StartaScen = (yta: unknown, val: Readonly<Record<string, string>>) => Promise<Provsida>;

/** Det proven når på sidan. `starta` startar scenen en gång till på samma yta, efter stang(). */
export type Sidansprov = { klar: Promise<Provsida>; starta(): Promise<Provsida> };

/** En ruta i ett spår: båda händernas 21 punkter, handleden först, och kortet på väg. `lang` och `fram` är kortets långsida och framsida. */
export type Givruta = {
  readonly hoger: readonly Punkt[];
  readonly vanster: readonly Punkt[];
  readonly kort: { readonly mitt: Punkt; readonly lang: Punkt; readonly fram: Punkt } | null;
};

/** En giv ur en av de två mapparna. */
export type Givsida = {
  readonly bilderPerSekund: number;
  /** `bakat` är hur många meter kameran är flyttad bakåt längs siktlinjen. */
  readonly kamera: Kamera & { readonly bakat: number };
  /** Filmerna i följd, med de tolv första tecknen i avtrycket. */
  readonly led: readonly { readonly avtryck: string; readonly rutor: number }[];
  /** Ledens rutor i följd. Rutan där två led möts står en gång. */
  readonly rutor: readonly Givruta[];
  /** Rutan där kortet ligger på sin plats. */
  readonly landning: number;
};

export type Givpar = { readonly gammal: Givsida; readonly ny: Givsida };

export type Matning = { readonly mm: number; readonly hand: 'höger' | 'vänster' };

/** Scenen Gammalt och nytt. `stall` är klar genast när bilderna är ritade. */
export type Jamforsida = Omit<Provsida, 'stall'> & {
  stall(ruta: number): void | Promise<void>;
  spela(): void;
  pausa(): void;
  /** En per ruta på sidan. `skiljer` är hur långt händerna är från varandra, i mm. */
  readonly matt: readonly { readonly gammal: Matning; readonly ny: Matning; readonly skiljer: number }[];
  /** Rutan i given som varje sida visar nu. */
  visar(): { readonly gammal: number; readonly ny: number };
};
