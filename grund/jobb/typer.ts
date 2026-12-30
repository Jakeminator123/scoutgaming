// Dörren @scout/grund-jobb/typer: ren, och det enda i mappen som skärmen når. Den får inte läsa något annat.

/** De kostnadsfria typerna. En ny är ett ord här och en rad i jobbtyper.ts. */
export const JOBBTYPER = ['radera-person', 'ta-emot-docka', 'tvatta-bild', 'latta-varianter', 'baka-rorelser', 'filma-docka'] as const;
export type Jobbtyp = (typeof JOBBTYPER)[number];

/** Sätten att göra en beställning. */
export const SATT = ['gor-klar', 'rakna-fram', 'ladda-upp-rorelse', 'docka-filmad'] as const;
export type Satt = (typeof SATT)[number];

export const JOBBLAGEN = ['queued', 'running', 'succeeded', 'failed', 'cancelled'] as const;
export type Jobblage = (typeof JOBBLAGEN)[number];

/** Det enda som får stå i jobs.last_error. Skärmen gör en mening av koden. */
export const FELKODER = [
  /** Någon begärde avbrott. */
  'avbruten',
  /** Arbetaren slutade höra av sig, och försöken är slut eller jobbet betalt. */
  'forlorad',
  /** Jobbet före i kedjan lyckades inte. */
  'foregaende',
  /** Försöket tog längre tid än typen får. */
  'tidsgrans',
  /** Arbetaren stängdes mitt i jobbet. */
  'stoppad',
  /** Fillagret svarade inte. */
  'lagring',
  'databas',
  /** Filen eller valet som jobbet skulle använda duger inte. */
  'underlag',
  /** Personens ja saknas eller är återkallat. */
  'samtycke',
  'okant',
] as const;
export type Felkod = (typeof FELKODER)[number];

/** Payload och recept: bara id:n, avtryck, tal och koder. provaKoder prövar det. */
export type Koder = { readonly [falt: string]: null | boolean | number | string | Koder | readonly (number | string | Koder)[] };

export type Framsteg = { readonly steg: string; readonly tal: Readonly<Record<string, number>> };

export type Bestallning = {
  readonly id: string;
  /** Numret som människor säger. Det kan ha luckor. */
  readonly nummer: number;
  readonly dealerId: string;
  readonly personId: string | null;
  readonly metod: Satt;
  readonly recept: Koder;
  /** Den enda fria texten. Den kan bära ett namn, så den skrivs aldrig i en logg eller i ett jobb. */
  readonly notering: string | null;
  readonly skapadAv: string;
  readonly skapad: Date;
};

export type Jobb = {
  readonly id: string;
  /** string och inte Jobbtyp: raden kan vara skriven av en nyare version än den som läser. */
  readonly typ: string;
  readonly lage: Jobblage;
  readonly mal: string | null;
  readonly bestallningId: string | null;
  readonly personId: string | null;
  readonly forsok: number;
  readonly hogstForsok: number;
  readonly framsteg: Framsteg | null;
  readonly fel: Felkod | null;
  readonly avbrottBegart: Date | null;
  readonly skapadAv: string;
  readonly skapad: Date;
  readonly tidigast: Date;
  readonly startad: Date | null;
  readonly slut: Date | null;
};

/** Ett jobb som arbetaren har tagit. Id, arbetare, försök och starttid är tillsammans beviset för att jobbet är arbetarens. */
export type Hamtat = {
  readonly id: string;
  readonly typ: Jobbtyp;
  readonly payload: Koder;
  readonly mal: string | null;
  readonly bestallningId: string | null;
  readonly personId: string | null;
  readonly skapadAv: string;
  readonly arbetare: string;
  readonly forsok: number;
  readonly hogstForsok: number;
  readonly startad: Date;
  readonly tidsgransS: number;
};

export type Utfall =
  | { readonly lage: 'klart' }
  | { readonly lage: 'avbrutet' }
  | { readonly lage: 'misslyckat'; readonly kod: Felkod; readonly omtag: boolean };
