// Typerna som dealerworkerns filer delar. En jobbkod skrivs mot Jobbkod och når bara det som står där.
import type { Databaspool, Lagringskod, Tx } from '@scout/grund-databas';
import type { Fil, PrivatLager, PubliktLager } from '@scout/grund-filer';
import { FELKODER, type Felkod, type Framsteg, type Hamtat, type Jobblage, type Jobbtyp } from '@scout/grund-jobb/typer';

// Jobbkoden ------------------------------------------------------------------------------------------------------

/** Jobbets egen mapp. Koden får aldrig en sökväg som den själv har satt ihop. */
export type Jobbmapp = {
  /** Full sökväg till en fil i mappen, till exempel ut/variant.glb. Mapparna ovanför filen skapas. Leder namnet ut nekas det. */
  plats(namn: string): Promise<string>;
};

export type Resultat =
  | {
      readonly lage: 'klart';
      /** Låsen på person och dealer, i samma transaktion och före jobbets eget avslut. */
      las?(tx: Tx): Promise<void>;
      /** Resultatets rader, efter avslutet. Faller något här sparas inget, inte heller avslutet. */
      spara?(tx: Tx): Promise<void>;
    }
  /** Lämnar tillbaka jobbet till en viss tid. Försöket räknas inte. */
  | { readonly lage: 'vanta'; readonly till: Date };

/** Fillagret som koden får. Det slutar gälla när avbryt bryts. lamnaUt hör till en webbserver, och taBort får bara raderingen. */
export type Jobblager = Omit<PrivatLager, 'lamnaUt' | 'taBort'>;

/** Fillagret för jobbet radera-person, och inget annat jobb. Att ta bort går inte att ångra. Allt slutar gälla som resten. */
export type Raderingslager = Jobblager & Pick<PrivatLager, 'taBort'> & {
  readonly publikt: Pick<PubliktLager, 'taBort'>;
  /**
   * Sant när den publika adressen inte längre ger filen, och falskt när den ger den än. Går det inte att säga blir det FilFel
   * lagring. Lokalt: sant när filen är borta ur lagret.
   */
  adressenNekar(sokvag: string, avbryt?: AbortSignal): Promise<boolean>;
};

/**
 * Fillagret för jobbet kapa-tagning, och inget annat jobb: spelarens film och kortspår ska ligga publikt. Filens rad och klippets ska
 * vara sparade innan filen sparas. En publik fil bär inte personens märke, så raderingen av personen hittar den bara genom klippet.
 */
export type Klipplager = Jobblager & Pick<Raderingslager, 'adressenNekar'> & {
  /** Nekar varje annat slag än filmklipp, en privat fil och en fil med person. Skriver aldrig över. */
  sparaFilmklipp(fil: Fil, innehall: Uint8Array, avbryt?: AbortSignal): Promise<void>;
};

/** Allt som ett försök kan ge. Vad just det här jobbet får avgör bind i forsok.ts. */
export type Allalager = Raderingslager & Klipplager;

/** Det publika lagret, som programmet öppnar en gång. */
export type Offentligt = Pick<Raderingslager, 'adressenNekar'> & { readonly publikt: Pick<PubliktLager, 'taBort' | 'spara'> };

/** Gör jobbet i mappen. Rader i databasen skrivs bara i las och spara, aldrig genom db. Undantagen är radera-person, baka-rorelser som sparar rörelserna medan det går, kapa-tagning som sparar ett klipp i taget före dess filer, bygg-docka som skriver varje fils rad i bygget före filen, och filernas rader i las-tagning, kopa-vyer och kopa-yta, se LAS-MIG.md. */
export type Jobbkod<Lager extends Jobblager = Jobblager> = (val: {
  readonly hamtat: Hamtat;
  readonly db: Databaspool;
  readonly privat: Lager;
  readonly mapp: Jobbmapp;
  /** Bruten betyder sluta nu. Koden har 20 s på sig, sedan avslutas hela processen. Bryts också så snart koden har svarat eller fallit. */
  readonly avbryt: AbortSignal;
  /** Skickas med nästa livstecken. */
  framsteg(nytt: Framsteg): void;
}) => Promise<Resultat>;

/** Bara typer som har en kod här hämtas ur kön. En kod som vill ha taBort går bara in under radera-person, och en som vill ha sparaFilmklipp bara under kapa-tagning. */
export type Jobbkoder = Readonly<Partial<
  Record<Exclude<Jobbtyp, 'radera-person' | 'kapa-tagning'>, Jobbkod> & Record<'radera-person', Jobbkod<Raderingslager>> & Record<'kapa-tagning', Jobbkod<Klipplager>>
>>;

/** Så säger en jobbkod att försöket inte går vidare. Felet bär bara koden, aldrig en text. Utan omtag är jobbet slut. */
export class Jobbstopp extends Error {
  override readonly name = 'Jobbstopp';
  readonly kod: Felkod;
  readonly omtag: boolean;

  constructor(kod: Felkod, { omtag = false }: { omtag?: boolean } = {}) {
    super(kod);
    this.kod = kod;
    this.omtag = omtag;
  }
}

// Mapparna på disken ---------------------------------------------------------------------------------------------

/** Det slingan får. Jobbkoden får bara plats. */
export type Oppnad = Jobbmapp & {
  /** Hit hämtar fillagret sina filer. Den ligger i jobbets mapp och töms med den. plats leder aldrig hit. */
  readonly hamtat: string;
};

export type Mappar = {
  /** Namnet i kön. Det hör till mappen på disken, så en ny process svarar för den gamlas rader. */
  readonly arbetare: string;
  /** Alltid en tom mapp. Går det inte blir det Jobbstopp lagring med omtag. */
  oppna(jobbId: string): Promise<Oppnad>;
  /** Tömmer. Sant först när mappen är läst och borta, också när den aldrig har funnits. */
  tom(jobbId: string): Promise<boolean>;
  /** Jobben vars mappar ligger kvar på disken. */
  kvar(): Promise<readonly string[]>;
  /** När städningen senast började. null när det aldrig har hänt, eller när filen är trasig. */
  senastStadat(): Promise<Date | null>;
  /** Skriver hela tidpunkten eller ingenting. Går det inte blir det Jobbstopp lagring. */
  sparaStadat(nu: Date): Promise<void>;
  /** Släpper spärren mot en andra process. */
  slapp(): Promise<void>;
};

// Städningen ------------------------------------------------------------------------------------------------------

/** Det enda städningen når i fillagret. En begärd fil kan ligga i båda lagren. Jobbkoderna får aldrig det här. */
export type Stadlager = {
  readonly privat: Pick<PrivatLager, 'taBort'>;
  readonly publikt: Pick<PubliktLager, 'taBort'>;
} & Pick<Raderingslager, 'adressenNekar'>;

// Loggen ---------------------------------------------------------------------------------------------------------

export const HANDELSER = [
  /** Bara i produktionen, före startad: båda lagren i molnet är öppnade och prövade. */
  'lagren_provade',
  /** Bara i produktionen, efter lagren_provade: registret har för få filer för att visa att det privata lagret är rätt. Starten går vidare. */
  'lagret_obekraftat',
  'startad',
  /** Starten gick inte. kod säger varför. */
  'start_nekad',
  'jobb_hamtat',
  'mapp_oppnad',
  'jobb_klart',
  /** Försöket gick inte. lage säger om jobbet är köat igen eller slut. */
  'jobb_misslyckat',
  'jobb_avbrutet',
  /** Lämnat tillbaka utan att försöket räknas. */
  'jobb_lamnat',
  /** Jobbet är inte längre arbetarens. */
  'jobb_forlorat',
  'mapp_tom',
  /** Mappen gick inte att tömma. Raden står öppen, och tömningen görs om. */
  'mapp_kvar',
  /** Kön gick inte att nå. antal är felen i rad. */
  'ko_fel',
  /** Dygnets städning är slut. antal är filerna som togs bort. */
  'stadning_klar',
  /** Filer som inte gick att ta bort. kod säger varför och antal hur många. De tas nästa dygn. */
  'stadning_fel',
  /**
   * Fillagret och databasen hör inte ihop: lokala filer mot en databas på en annan dator, eller molnets lager mot en på den egna.
   * Då tas inget bort, och ingen person raderas.
   */
  'stadning_avstangd',
  /** Ett fel som ingen fångade i processen. */
  'krasch',
  /** Jobbkoden slutade inte när den ombads. Processen avslutas utan att svara för mappen. */
  'jobb_hanger',
  'stoppad',
] as const;
export type Handelse = (typeof HANDELSER)[number];

/** Skälen till att en start nekas, utöver databasens egna. */
const STARTKODER = ['miljo', 'klocka', 'mapp_upptagen', 'mapp_frammande'] as const;

/** Databasens koder. Saknas en här klagar typkontrollen. */
const LAGRINGSKODER = Object.keys({
  konflikt: true, ogiltig_data: true, upptaget: true, saknar_tabell: true, saknar_schema: true, fel_roll: true,
  ogiltig_transaktion: true, laseskalering: true, otillganglig: true,
} satisfies Record<Lagringskod, true>) as readonly Lagringskod[];

/** Det enda som får stå i fältet kod. Allt annat blir okant. */
export type Loggkod = Felkod | Lagringskod | (typeof STARTKODER)[number];
export const LOGGKODER: readonly Loggkod[] = [...FELKODER, ...LAGRINGSKODER, ...STARTKODER];

/** En rad per händelse. Tar aldrig emot ett fel eller en text: fälten prövas när den kör, inte bara av typen. */
export type Logg = (
  handelse: Handelse,
  falt?: {
    readonly jobb?: string;
    readonly typ?: Jobbtyp;
    readonly forsok?: number;
    readonly lage?: Jobblage;
    readonly kod?: Loggkod;
    readonly antal?: number;
  },
) => void;
