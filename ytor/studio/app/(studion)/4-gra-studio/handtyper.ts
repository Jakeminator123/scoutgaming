// Det som delarna i en hel hand delar. Bara typer.
import type { Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import type { Klipprad, Trappsteg } from '@scout/visning-klippvaljare';

/** En rad som valet läser, och namnet på rörelsens fil. */
export type Handrad = Klipprad & { readonly fil: string };

/** En av serverns provhänder. Stegen räknas från 1 till `antalSteg`. */
export type Provhandval = { readonly id: string; readonly namn: string; readonly antalSteg: number };

export type Handval = {
  readonly stega: boolean;
  readonly halvFart: boolean;
  readonly ljud: boolean;
  /** Filnamnen på rörelserna som handen går utan, ur `bortvalda`. */
  readonly bort: ReadonlySet<string>;
};

/** Ett led i steget. `fil` är null när ingen rörelse spelades. */
export type Handled = { readonly handling: Handling; readonly mal: Handrad['mal']; readonly satt: Trappsteg; readonly fil: string | null };

export type Handlage = {
  readonly slag: 'tom' | 'hamtar' | 'spelar' | 'vantar' | 'klar' | 'stannade';
  readonly hand: string | null;
  /** Antalet steg som ligger färdiga på bordet. Nästa att hämta är ett till. */
  readonly steg: number;
  /** Antalet kort på bordet. */
  readonly kort: number;
  readonly led: readonly Handled[];
  readonly utanDocka: boolean;
  /** Ur serverns kvitto. Tomt tills rundan är avräknad. */
  readonly utfall: readonly { readonly plats: number; readonly utfall: 'vinst' | 'lika' | 'forlust' }[];
};

export type Handhallare = {
  readonly lage: Handlage;
  /** Null utan scen, och under Film utan en filmdealer som har klipp. */
  readonly spela: ((hand: Provhandval) => void) | null;
  readonly nasta: () => void;
  readonly stoppa: () => void;
};
