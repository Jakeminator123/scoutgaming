// Riggens format: vilka leder en docka har, vilka ansiktsformer den kan visa, och händernas mått. Bara typer och de tre
// speglade JSON-filerna, så att det går att läsa i webbläsaren.
//
// Talen hör till dockan och inte till bordet. JSON-filerna skrivs av ta-in.ts och ändras aldrig för hand.
import handprofiler from './handprofiler.json' with { type: 'json' };
import leder from './leder.json' with { type: 'json' };
import mimik from './mimik.json' with { type: 'json' };

export type Ledlista = {
  readonly version: number;
  /** Leder som varje docka måste ha, utan prefix. */
  readonly leder: readonly string[];
  /** De namn som halsens led får ha. Ett av dem krävs. */
  readonly hals: readonly string[];
  /** `handled` är handledens nummer bland handens punkter. Varje finger har `styrleder`, och kan ha en led som slutar på `spets`. */
  readonly hand: {
    readonly handled: number;
    readonly fingrar: readonly string[];
    readonly styrleder: readonly number[];
    readonly spets: string;
  };
};

export type Mimiklista = {
  readonly version: number;
  /** Former som alla dockor kan ha. */
  readonly gemensam: readonly string[];
  /** Former som en docka kan ha därutöver. */
  readonly personextra: readonly string[];
  /** Ett kort prov av blick, blinkning och mun. `tider` är i sekunder, och varje kurva har ett värde från 0 till 1 per tid. */
  readonly blickprov: {
    readonly namn: string;
    readonly tider: readonly number[];
    readonly ner: readonly number[];
    readonly upp: readonly number[];
    readonly blink: readonly number[];
    readonly mun: readonly number[];
  };
};

/** En hands mått i millimeter, för en person som är `referensMm` lång. */
export type Handprofil = {
  readonly langd: number;
  readonly handrygg: number;
  readonly bredd: number;
  readonly tjocklek: number;
  readonly fingerbredd: number;
};

export type Handprofiler = {
  readonly version: number;
  readonly referensMm: number;
  readonly profiler: Readonly<Record<string, Handprofil>>;
};

export const LEDLISTA: Ledlista = leder;
export const MIMIK: Mimiklista = mimik;
export const HANDPROFILER: Handprofiler = handprofiler;

/** Riggens namn i databasen. Bär ledlistans version, så att en ny ledlista blir en ny rigg. */
export const RIGGNAMN = `standardrigg-${LEDLISTA.version}`;
