// Dörrens typer, delarnas signaturer, och de få av webbläsarens typer som koden behöver. Bara typer, och en rad för webbläsaren.
//
// Allt mäts i meter i bordets koordinater (innehall/bord/format.ts), och skärmen i CSS-punkter från ytans övre vänstra hörn.
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord, Fyrhorning, Kamera, KortId, Kortlage, Plats } from '@scout/innehall-bord/format';
import type { Bordsscen } from '@scout/innehall-scener/format';
import type { Scene, Texture, WebGLRenderer } from 'three';

/** `dator` och `telefon` har skugga och högst två bildpunkter per punkt. `enkel` har ingen skugga och en bildpunkt per punkt. */
export type Niva = 'dator' | 'telefon' | 'enkel';

/** Det scenen använder av ett `canvas`. Sidan bestämmer ytans storlek med sin stil, aldrig scenen. */
export type Rityta = {
  readonly clientWidth: number;
  readonly clientHeight: number;
  addEventListener(namn: string, svara: () => void): void;
  removeEventListener(namn: string, svara: () => void): void;
};

export type Platspunkt = { readonly plats: Plats; readonly x: number; readonly y: number };

export type Uppspelarval = {
  readonly yta: Rityta;
  readonly scen: Bordsscen;
  /** Adressen till bordets 3D-fil. */
  readonly filer: { readonly bord: string };
  readonly niva: Niva;
  /** Något gick sönder efter starten, till exempel att grafiken tappades. Texten går att visa. Stäng scenen och börja om. */
  fel(orsak: string): void;
};

/** Samma r och s som speltypens Kort, som scenen inte får läsa. */
export type Kortmotiv = {
  readonly r: 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';
  readonly s: '♠' | '♥' | '♦' | '♣';
};

/** Ett kort på sin plats. Med motiv ligger det med framsidan upp, utan med baksidan upp. */
export type Bordskort = { readonly id: KortId; readonly motiv: Kortmotiv | null };

/**
 * Ett kort i rörelse, i meter i bordets koordinater. Hörnen står i kortHorn:s ordning, sett på framsidan. Utan motiv har det
 * baksida på båda sidor.
 */
export type Lostkort = { readonly horn: Fyrhorning; readonly motiv: Kortmotiv | null };

export type Bordsbild = { readonly kort: readonly Bordskort[]; readonly losa?: readonly Lostkort[] };

export type Uppspelare = {
  /** Bordet och bakgrunden syns. Nekas om bordets fil inte går att läsa, eller om scenen stängs innan den är klar. */
  readonly klar: Promise<void>;
  /** Kastar ett fel om bordet har en annan form än måtten. Det förra bordet är då kvar. */
  bytBord(bord: Bord): void;
  /** Kastar ett fel om slaget inte går att visa. Den förra bakgrunden är då kvar. */
  bytBakgrund(bakgrund: Bakgrundsvisning): void;
  /**
   * Allt som ska ligga på bordet, direkt på plats. Ersätter den förra bilden. Före `klar` sparas bilden och visas med bordet.
   * Kastar ett fel vid en okänd plats, samma plats två gånger eller för många kort. Den förra bilden är då kvar.
   */
  lagg(bild: Bordsbild): void;
  /** Ringarna nu, och varje gång ytan ändrar storlek. Svaret avslutar. */
  vidPlatser(cb: (platser: readonly Platspunkt[]) => void): () => void;
  /** Ritar en gång till, genast. För den som läser en bildpunkt direkt efteråt. */
  rita(): void;
  /** Nät, bilder och program i grafikminnet. Noll efter stang(). */
  minne(): number;
  stang(): void;
  /** Spelar filmer i samma bild som bordet och korten. Kör den efter `klar`. En ny film stänger den förra. */
  film(val: Filmval): Film;
};

/** En del av scenen. `slapp` tar bort den ur scenen och lämnar tillbaka allt grafikminne den har tagit. */
export type Scendel = { slapp(): void };

// Delarnas signaturer. index.ts sätter ihop dem och ritar om efter varje anrop, så delarna ritar aldrig själva.

/**
 * bord.ts. Löftet nekas med en mening som går att visa om filen inte går att hämta eller läsa. Bordet läggs i scenen när
 * det är helt klart. Nät som ska ge skugga har `castShadow` satt innan löftet är klart.
 */
export type LaddaBord = (scen: Scene, adress: string, bord: Bord) => Promise<Scendel & { byt(bord: Bord): void }>;

/**
 * studio.ts. Lamporna och omgivningsljuset gäller alltid. `visa` slår bara av och på fonden och golvet. `skugga` är
 * skuggbildens sida i punkter, och 0 är ingen skugga. scen.ts har redan ställt in tonkurvan och skuggans sort.
 */
export type SkapaStudio = (ritare: WebGLRenderer, scen: Scene, skugga: number) => Scendel & { visa(pa: boolean): void };

/** bakgrund.ts. `byt` kastar ett fel i klartext för ett slag som inte går att visa, innan något har ändrats. */
export type SkapaBakgrund = (scen: Scene, studio: { visa(pa: boolean): void }) => { byt(visning: Bakgrundsvisning): void };

/** kortlager.ts. `lagg` kastar innan något har ändrats. `slapp` tar inte bilden, den lämnar den tillbaka som ritade den. */
export type SkapaKortlager = (scen: Scene, bild: Texture) => Scendel & { lagg(bild: Bordsbild): void };

/** En rektangel i kortens bild, i andelar av bilden. `v0` är nederkanten. */
export type Ruta = { readonly u0: number; readonly v0: number; readonly u1: number; readonly v1: number };

/** kortbild.ts. Var i bilden motivet står. `null` är baksidan och `kant` är papperet i kortets kant. */
export type LasRuta = (motiv: Kortmotiv | null | 'kant') => Ruta;

/** kortbild.ts. Kastar i klartext om webbläsaren inte kan rita. */
export type RitaKortbild = () => Texture;

/** kortbana.ts. Andel 0 är baksidan upp, 1 är framsidan upp, precis på `lage`. */
export type Vandning = (lage: Kortlage, andel: number) => Fyrhorning;

/** kortbana.ts. Andel 0 är `kort` som de ligger, 1 är ett tomt bord. */
export type Insamling = (kort: readonly Bordskort[], andel: number) => Bordsbild;

// Webbläsaren. Rotens tsconfig har inte dess typer. Det här kan tas bort när mappen har en egen tsconfig.

/** Det som trycket och kortens bilder använder av en ritad bild. */
export type Pensel = {
  font: string;
  textAlign: 'center';
  textBaseline: 'middle';
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  globalAlpha: number;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(vinkel: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void;
  closePath(): void;
  rect(x: number, y: number, bredd: number, hojd: number): void;
  arc(x: number, y: number, radie: number, fran: number, till: number): void;
  stroke(): void;
  fill(): void;
  clip(): void;
  fillRect(x: number, y: number, bredd: number, hojd: number): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { readonly width: number };
};

export type Ritduk = { width: number; height: number; getContext(slag: '2d'): Pensel | null };

export type Webblasare = {
  readonly devicePixelRatio: number;
  readonly document: { createElement(namn: 'canvas'): Ritduk };
  requestAnimationFrame(svara: (nu: number) => void): number;
  cancelAnimationFrame(nr: number): void;
  readonly ResizeObserver: new (svara: () => void) => { observe(del: Rityta): void; disconnect(): void };
  addEventListener(namn: 'resize', svara: () => void): void;
  removeEventListener(namn: 'resize', svara: () => void): void;
};

/** Webbläsarens fönster. Läs det först när något ska ritas, aldrig när filen läses in: Node har det inte. */
export const webb = globalThis as unknown as Webblasare;

// Filmen. En ruta räknas från 0 i filmens egen bildfrekvens.

export type Filmklipp = {
  readonly adress: string;
  readonly bilderPerSekund: number;
  /** Filmens egna punkter. */
  readonly bild: { readonly bredd: number; readonly hojd: number };
  /** Var i kamerans bild filmen ligger, i kamerans punkter. */
  readonly utsnitt: { readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number };
  readonly genomskinlighet: 'gron';
};

/** Rutorna i filmen, båda med. Ett led börjar i den bild där det förra slutade. */
export type Filmled = { readonly klipp: Filmklipp; readonly forsta: number; readonly sista: number };

export type Filmhuvud = {
  /** Det som ritas: ett videoelement eller ett canvas. */
  readonly bild: unknown;
  /** Börjar hämta en film som snart ska visas. Bilden ändras inte. Ett huvud som inte hämtar något saknar den. */
  hamta?(klipp: Filmklipp): void;
  /** Bilden står stilla på rutan när det är klart. Nekas om filmen inte går att läsa. Utan löfte är det klart genast. */
  ladda(klipp: Filmklipp, ruta: number): void | Promise<void>;
  spela(): void;
  stanna(): void;
  /** Rutan som syns, eller null när ingen har visats än. */
  ruta(): number | null;
  slapp(): void;
};

export type Filmval = {
  readonly led: readonly Filmled[];
  /** Körs två gånger: huvudena turas om. */
  readonly huvud: () => Filmhuvud;
  /** Korten i rutan. Samma objekt när inget har ändrats. */
  kort(led: number, ruta: number): Bordsbild;
  /** Sista rutan i sista ledet har visats. */
  klar?(): void;
};

export type Film = {
  /** Allt är ritat en gång, och filmen kan starta utan att hacka. */
  readonly redo: Promise<void>;
  /** Från början. */
  spela(): void;
  /** Stannar på rutan. Klart genast när huvudet laddar genast, annars när löftet är klart. */
  stall(led: number, ruta: number): void | Promise<void>;
  stang(): void;
};

/** Hur grön bakgrunden är: grönt minus det största av rött och blått, 0 till 1. `andel` är hur mycket av bilden som är grönt. */
export type Gronmatt = { readonly niva: number; readonly spridning: number; readonly andel: number };

/** filmyta.ts. `forbered` laddar upp bilden utan att visa den. `visa` tar huvudets bild som den är nu. */
export type SkapaFilmyta = (scen: Scene, kamera: Kamera) => Scendel & {
  forbered(huvud: 0 | 1, bild: unknown, klipp: Filmklipp, gront: Gronmatt): void;
  visa(huvud: 0 | 1): void;
};
