// Dörrens typer, delarnas signaturer, och de få av webbläsarens typer som koden behöver. Bara typer, och en rad för webbläsaren.
//
// Allt mäts i meter i bordets koordinater (innehall/bord/format.ts), och skärmen i CSS-punkter från ytans övre vänstra hörn.
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord, Plats } from '@scout/innehall-bord/format';
import type { Bordsscen } from '@scout/innehall-scener/format';
import type { Scene, WebGLRenderer } from 'three';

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

export type Uppspelare = {
  /** Bordet och bakgrunden syns. Nekas om bordets fil inte går att läsa, eller om scenen stängs innan den är klar. */
  readonly klar: Promise<void>;
  /** Kastar ett fel om bordet har en annan form än måtten. Det förra bordet är då kvar. */
  bytBord(bord: Bord): void;
  /** Kastar ett fel om slaget inte går att visa. Den förra bakgrunden är då kvar. */
  bytBakgrund(bakgrund: Bakgrundsvisning): void;
  /** Ringarna nu, och varje gång ytan ändrar storlek. Svaret avslutar. */
  vidPlatser(cb: (platser: readonly Platspunkt[]) => void): () => void;
  /** Ritar en gång till, genast. För den som läser en bildpunkt direkt efteråt. */
  rita(): void;
  /** Nät, bilder och program i grafikminnet. Noll efter stang(). */
  minne(): number;
  stang(): void;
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

// Webbläsaren. Rotens tsconfig har inte dess typer. Det här kan tas bort när mappen har en egen tsconfig.

/** Det som trycket använder av en ritad bild. */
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
  beginPath(): void;
  arc(x: number, y: number, radie: number, fran: number, till: number): void;
  stroke(): void;
  fillRect(x: number, y: number, bredd: number, hojd: number): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { readonly width: number };
};

export type Ritduk = { width: number; height: number; getContext(slag: '2d'): Pensel | null };

export type Webblasare = {
  readonly devicePixelRatio: number;
  readonly document: { createElement(namn: 'canvas'): Ritduk };
  readonly ResizeObserver: new (svara: () => void) => { observe(del: Rityta): void; disconnect(): void };
  addEventListener(namn: 'resize', svara: () => void): void;
  removeEventListener(namn: 'resize', svara: () => void): void;
};

/** Webbläsarens fönster. Läs det först när något ska ritas, aldrig när filen läses in: Node har det inte. */
export const webb = globalThis as unknown as Webblasare;
