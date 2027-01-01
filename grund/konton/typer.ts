// Typerna som paketets filer delar. De inre längst ner går aldrig ut genom en dörr.
import type { Databaspool, Losenordshash, Tx } from '@scout/grund-databas';
import type { Ratt, Roll, Sprak, Vy, Yta } from './roller.ts';

export type KontoFelKod =
  | 'felformad' // 400
  | 'ej_inloggad' // 401
  | 'nekad' // 403
  | 'saknas' // 404
  | 'fel_metod' // 405
  | 'inaktuell' | 'upptaget' | 'sista_admin' | 'stangt' // 409
  | 'for_stor' // 413
  | 'fel_typ' // 415
  | 'ogiltigt' // 422
  | 'for_manga' // 429, med Retry-After
  | 'lagring'; // 503

// Aktören --------------------------------------------------------------------------------------------------------

type Grund = {
  readonly kontoId: string;
  /** Kontots visningsnamn. */
  readonly namn: string;
  /** Sessionens avtryck, aldrig nyckeln ur kakan. */
  readonly session: string;
  readonly epok: number;
  readonly gallerTill: Date;
  readonly begaran: string;
};
export type ScoutAktor = Grund & { readonly slag: 'scout'; readonly roll: Roll; readonly vy: Vy };
export type BolagsAktor = Grund & { readonly slag: 'operator' };
export type SpelarAktor = Grund & { readonly slag: 'player' };
export type Aktor = ScoutAktor | BolagsAktor | SpelarAktor;
/** Den gren av Aktor som hör till ytan. */
export type AktorFor<Y extends Yta> = Extract<Aktor, { slag: Y }>;
/** Den som väljer lösenord med en länk har ingen session. Kan bara stå i journalen. */
export type Lankaktor = { readonly slag: 'lank'; readonly kontoId: string; readonly begaran: string };

// Mejlet ---------------------------------------------------------------------------------------------------------

export type Mejl = { skicka(brev: Brev): Promise<{ skickat: boolean }> };
/** lank är länkens nyckel. Brevet går bara till Mejl, aldrig till ett svar eller en logg. */
export type Brev = {
  till: string;
  slag: 'invite' | 'reset';
  lank: string;
  mottagare: 'scout' | 'operator';
  bolag?: string;
  roll?: string;
};
export type Mejlval = { nyckel: string; avsandare: string; ursprung: string; lankvag: string; hamta?: typeof fetch };

// Appen och skyddet ----------------------------------------------------------------------------------------------

/** Resten av appen syns inte utanför paketet. */
export type App = { readonly ursprung: string };
/** En platshållare i vägen är ett helt led: /spelbolag/[bolag]/spel/[spel] */
export type Sida = { readonly vag: string; readonly sok: readonly string[] };
export type Appval = {
  ursprung: string;
  pool: () => Promise<Databaspool>;
  mejl: Mejl | null;
  lankvag: string;
  sidor: readonly Sida[];
  klientadress: (begaran: Request) => string | null;
  /**
   * Appen nås genom `ursprung` men körs på en annan värd, och plattformen bygger begäran ur den. I en rutt prövas då varken
   * begärans egen adress, host eller x-forwarded-*. Allt annat prövas som vanligt, också origin mot `ursprung`.
   * Gäller inte provaSida: den får huvudena av sidan, som själv säger besökarens adress.
   */
  annanVard?: true;
  klocka?: () => Date;
  logg?: (rad: string) => void;
};

/** Scouts rutter och sidor måste säga vy och rätt. valfri är kontots första vy. */
type Ytkrav<Y extends Yta> = Y extends 'scout' ? { yta: Y; vy: Vy | 'valfri'; ratt: Ratt } : { yta: Y };
export type Oppetkrav<I> = {
  slag: 'las' | 'skriv';
  /** Tillåtna sökfrågor. Allt annat nekas. */
  sok?: readonly string[];
  /** Saknas den nekas en kropp. null ger 422. */
  indata?: (ra: unknown) => I | null;
  /** Byte. 64 KB om inget sägs. */
  storst?: number;
};
/**
 * Bara oppen() tar valet, och bara för en läsande rutt. Rutten svarar då på varje värd: värd och ursprung prövas inte.
 * Det är till för hälsan, som ska svara också när appens egen adress saknas eller är fel. En sådan rutt läser ingen kaka
 * och svarar aldrig med något hemligt.
 */
export type Oppenval = { varjeVard?: true };
/** Taket räknas innan transaktionen öppnas. */
export type Krav<Y extends Yta, I> = Oppetkrav<I> & { tak?: 'inbjudan' } & Ytkrav<Y>;
export type Sidkrav<Y extends Yta> = Ytkrav<Y>;
export type Anrop<A, I> = {
  aktor: A;
  indata: I;
  sok: URLSearchParams;
  delar: Readonly<Record<string, string>>;
  tx: Tx;
  nu: Date;
  begaran: string;
};
export type Oppetanrop<I> = {
  indata: I;
  sok: URLSearchParams;
  delar: Readonly<Record<string, string>>;
  begaran: Request;
  nu: Date;
};
/** Byggs bara av svar() och filsvar(). */
export type Svar = { readonly status: number };
export type Rutt = (begaran: Request, sammanhang: { params: Promise<Record<string, string>> }) => Promise<Response>;
export type Sidutfall<Y extends Yta, T> = { aktor: AktorFor<Y>; data: T } | { nej: 'logga_in' | 'nekad' | 'fel' };

// Förarbetet: det som körs före transaktionen --------------------------------------------------------------------

/** stada tar bort det som förarbetet lade upp. null: det lade inte upp något. */
export type Forarbetat<F> = { readonly varde: F; readonly stada: (() => Promise<void>) | null };
/** Samma anrop som gor får, utan transaktion. */
export type Forarbetsanrop<A, I> = Omit<Anrop<A, I>, 'tx'>;
/** Bara skyddad() tar det, och bara för en skrivande rutt. Reglerna står vid skyddad(). */
export type KravMedForarbete<Y extends Yta, I, F> = Krav<Y, I> & {
  slag: 'skriv';
  /** Letar i en läsande transaktion efter svaret på samma begäran. null som värde: rutten har inget att leta efter. */
  redan: ((a: Anrop<AktorFor<Y>, I>) => Promise<Svar | null>) | null;
  forarbete: (a: Forarbetsanrop<AktorFor<Y>, I>) => Promise<Forarbetat<F>>;
};

// Konton och journalen -------------------------------------------------------------------------------------------

/** klart: personen har valt ett lösenord. */
export type Konto = {
  id: string;
  roll: Roll;
  status: 'active' | 'blocked' | 'closed';
  visningsnamn: string;
  klart: boolean;
};
export type Profil = { visningsnamn: string; sprak: Sprak };

/** Passar skapaSpelare i @scout/grund-planbok/konto. Ytan skickar in den, eftersom konton inte får läsa plånboken. */
export type SkapaSpelare = (
  tx: Tx,
  ny: {
    spelarId: string;
    bolagId: string;
    namnnyckel: string;
    epost: string | null;
    visningsnamn: string;
    sprak: string;
    losenord: Losenordshash;
    aktorId: string | null;
  },
) => Promise<{ spelarId: string; skapad: boolean }>;

/** grund/bolag har den enda: skrivJournal. */
export type Journalskrivare = (tx: Tx, rad: Journalrad) => Promise<void>;
export type Journalrad = {
  operatorId: string | null;
  aktor: Aktor | Lankaktor;
  handling: string;
  slag: string;
  id: string;
  fore: number | null;
  efter: number | null;
  detalj: object;
  requestId: string;
};

// Spelserverns kanal ---------------------------------------------------------------------------------------------

export type Kanal = { pool: Databaspool; ursprung: string; klocka?: () => Date; logg?: (rad: string) => void };
/** operator bär varken rätt eller bolag: rutten prövar bolaget själv, som i Krav. */
export type Kanalkrav = { yta: 'player' } | { yta: 'operator' } | { yta: 'scout'; vy: Vy; ratt: Ratt };
export type Verk = (begaran: Request) => Promise<Response>;

// Inre: bara mellan paketets filer -------------------------------------------------------------------------------

export type Appinre = {
  readonly ursprung: string;
  readonly annanVard: boolean;
  readonly mejl: Mejl | null;
  readonly sidor: readonly Sida[];
  pool(): Promise<Databaspool>;
  klientadress(begaran: Request): string | null;
  nu(): Date;
  logg(rad: string): void;
};
export type Begaranskrav = {
  ursprung: string;
  slag: 'las' | 'skriv';
  sok?: readonly string[];
  /** Kräver eget origin också för en läsning. */
  egetUrsprung?: boolean;
  /** Begärans egen värd prövas inte, men origin gör det. Se Appval. */
  annanVard?: boolean;
  /** Värd och ursprung prövas inte. Bara för en läsning, se Oppenval. */
  varjeVard?: boolean;
};
export type Inloggningskonto = {
  readonly id: string;
  readonly roll: Roll;
  readonly status: Konto['status'];
  /** null: en öppen inbjudan. Den loggar aldrig in någon. */
  readonly sparat: Losenordshash | null;
};
export type Taknamn =
  | 'inloggning.konto' | 'inloggning.kontonat' | 'inloggning.nat'
  | 'lank.begaran' | 'lank.val' | 'lank.nat'
  | 'registrering.skapade' | 'registrering.forsok'
  | 'inbjudan.person';
export type Raknat = { readonly tak: Taknamn; readonly avtryck: string };

