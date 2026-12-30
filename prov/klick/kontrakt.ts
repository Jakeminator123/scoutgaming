// Typerna mellan provsidan, scenerna och webbläsarproven. Bara inne i paketet.
import type { Uppspelare } from '@scout/visning-scen3d';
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

/**
 * Startar en scen på sidans rityta. Sidan lägger `Sidansprov` på `globalThis.provsida` och sätter `data-lage`
 * på body till `laddar`, `klar` eller `fel`. Ett fel står kvar tills sidan laddas om.
 */
export type StartaScen = (yta: unknown, val: Readonly<Record<string, string>>) => Promise<Provsida>;

/** Det proven når på sidan. `starta` startar scenen en gång till på samma yta, efter stang(). */
export type Sidansprov = { klar: Promise<Provsida>; starta(): Promise<Provsida> };
