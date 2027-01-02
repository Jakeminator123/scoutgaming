// Dörren @scout/grund-jobb/typer: ren, och det enda i mappen som skärmen når. Den får inte läsa något annat.

/** En ny typ är ett ord här och en rad i jobbtyper.ts. Där står också vilka som är betalda. */
export const JOBBTYPER = [
  'radera-person', 'ta-emot-docka', 'tvatta-bild', 'latta-varianter', 'baka-rorelser', 'filma-docka', 'red-ut-kop', 'las-tagning', 'kopa-vyer', 'kopa-yta',
  'kapa-tagning', 'rakna-kort', 'bygg-docka',
] as const;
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
  /** Leverantören sa nej, köpen har stängts, eller så är det oklart om köpet gick fram. */
  'leverantor',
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

// Köpen -----------------------------------------------------------------------------------------------------------

/** Det som sidan visar före ett köp. Krediterna är hela. Centen är hela, avrundade uppåt. */
export type Plan = {
  readonly leverantor: string;
  readonly typ: Jobbtyp;
  readonly vantat: number;
  /** Det som köpet högst får kosta, och det som räknas mot taket tills beloppet är känt. */
  readonly hogst: number;
  readonly vantatCent: number;
  readonly hogstCent: number;
  /** Dagen då priset lästes hos leverantören, till exempel 2027-02-01. */
  readonly prislista: string;
  /** Avtrycket av allt ovanför och receptet. Sidan skickar tillbaka det, och godkannKop jämför. */
  readonly avtryck: string;
};

/**
 * approved: godkänt, inte skickat. submitted: sparat precis före anropet. unknown: ingen vet om det gick fram.
 * succeeded och failed är slut.
 */
export const KOPLAGEN = ['approved', 'submitted', 'unknown', 'succeeded', 'failed'] as const;
export type Koplage = (typeof KOPLAGEN)[number];

export type Kop = {
  readonly id: string;
  readonly jobbId: string;
  readonly dealerId: string;
  readonly personId: string | null;
  readonly leverantor: string;
  /** Krediter. */
  readonly hogst: number;
  /** null tills köpet är slut. På ett misslyckat köp med nummer betyder null att beloppet är okänt, aldrig 0. */
  readonly debiterat: number | null;
  readonly lage: Koplage;
  /** Leverantörens nummer på köpet. null tills svaret är sparat. */
  readonly uppgift: string | null;
  readonly godkandAv: string;
  readonly godkand: Date;
  readonly slut: Date | null;
};

/** Så slutade köpet. krediter är null bara när leverantören säger misslyckat utan ett belopp som går att läsa. aldrig_skickat gäller bara ett köp utan nummer. */
export type Koputfall =
  | { readonly lage: 'lyckat'; readonly krediter: number }
  | { readonly lage: 'misslyckat'; readonly krediter: number | null }
  | { readonly lage: 'aldrig_skickat' };

/** Det som sökningen hos leverantören behöver om ett oklart köp utan nummer, och inget mer. */
export type Letuppgift = {
  /** Köpets id, som följde med beställningen. */
  readonly referens: string;
  readonly leverantor: string;
  /** Jobbtypen som köpte. string som i Jobb. */
  readonly typ: string;
  /** När köpets jobb startade. Köpet skickades aldrig tidigare. */
  readonly skickatEfter: Date;
};

/**
 * nekad är ett säkert nej: inget är köpt, och ingetKvar säger att leverantören inte har kvar något av det som skickades.
 * Raderingen av personen räknar köpet som aldrig skickat och ber inte leverantören om något. Är något av det osäkert kastas
 * ett fel, och då är köpet oklart.
 */
export type Leverantorssvar = { readonly svar: 'mottagen'; readonly uppgift: string } | { readonly svar: 'nekad'; readonly ingetKvar: true };
