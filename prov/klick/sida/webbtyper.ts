// De få av webbläsarens typer som sidan behöver. Rotens tsconfig har dem inte.
// Filen kan tas bort när prov/klick/sida har en egen tsconfig med webbläsarens typer.

export type Rityta = {
  readonly clientWidth: number;
  readonly clientHeight: number;
};

/** Det farg() behöver av WebGL. */
export type Ritkontext = {
  readonly drawingBufferWidth: number;
  readonly drawingBufferHeight: number;
  readonly RGBA: number;
  readonly UNSIGNED_BYTE: number;
  readPixels(x: number, y: number, bredd: number, hojd: number, form: number, typ: number, till: Uint8Array): void;
};

/** Det som den ritade filmen och mätningen av det gröna behöver av ett canvas. */
export type Pensel = {
  fillStyle: string;
  fillRect(x: number, y: number, bredd: number, hojd: number): void;
  drawImage(bild: unknown, x: number, y: number, bredd: number, hojd: number): void;
  getImageData(x: number, y: number, bredd: number, hojd: number): { readonly data: Uint8ClampedArray };
};
export type Duk = { width: number; height: number; getContext(slag: '2d', val: { willReadFrequently: boolean }): Pensel | null };

/** Det Gammalt och nytt ritar med utöver det. */
export type Ritpenna = Pensel & {
  strokeStyle: string;
  lineWidth: number;
  font: string;
  textBaseline: 'top';
  save(): void;
  restore(): void;
  beginPath(): void;
  rect(x: number, y: number, bredd: number, hojd: number): void;
  clip(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  stroke(): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { readonly width: number };
};

type Del = {
  textContent: string | null;
  addEventListener(namn: string, svara: () => void): void;
  removeEventListener(namn: string, svara: () => void): void;
};

/** En knapp, eller listan över rörelser. `value` är det som är valt i listan. */
export type Reglage = { onclick: (() => void) | null; readonly value: string };

export type Webbfonster = {
  readonly devicePixelRatio: number;
  matchMedia(fraga: string): { readonly matches: boolean };
  readonly document: {
    readonly body: { readonly dataset: Record<string, string | undefined> };
    getElementById(id: string): Del | null;
    createElement(namn: 'canvas'): Duk;
  };
  addEventListener(namn: string, svara: (handelse: { error?: unknown; reason?: unknown }) => void): void;
  removeEventListener(namn: string, svara: () => void): void;
  /** Kör `svara` strax innan nästa bild visas. `nu` är tiden i millisekunder. */
  requestAnimationFrame(svara: (nu: number) => void): number;
  cancelAnimationFrame(nr: number): void;
  /** Skickar ett fel till fönstret, som om ingen hade fångat det. */
  reportError(fel: unknown): void;
};

export const fonster = globalThis as unknown as Webbfonster;
