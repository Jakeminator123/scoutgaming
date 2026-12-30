// Typerna som paketets filer och andra mappar delar. Belopp är alltid number i hela ören.

/** Databasens sex roller. Ägaren migrator används aldrig av en tjänst. */
export type Roll = 'migrator' | 'spelserver' | 'webb' | 'studio' | 'dealerworker' | 'lasning';

export type Rad = Record<string, unknown>;

export interface Svar<R extends Rad = Rad> {
  rows: R[];
  rowCount: number | null;
  command: string;
}

/** Det enda som SQL-kod får. En pool, en klient och en transaktion uppfyller det. */
export interface Fragare {
  query<R extends Rad = Rad>(sql: string, varden?: readonly unknown[]): Promise<Svar<R>>;
}

/** För en läsning som inte bryr sig om vad den går genom: pool, klient eller transaktion. */
export type Las = Fragare;

/**
 * En öppen transaktion. Bara transaktion() ger en. En funktion som tar ett lås tar ett Tx: genom en pool hade låset
 * släppts direkt, utan att något sagt ifrån.
 */
export interface Tx extends Fragare {
  /** Hur transaktionen öppnades. Nästlat arbete har alltid det yttres läge, också när det bad om 'las'. */
  readonly lage: 'skriv' | 'las';
}

export interface Klient extends Fragare {
  release(kasta?: boolean): void;
}

export interface Databaspool extends Fragare {
  connect(): Promise<Klient>;
  end(): Promise<void>;
  /** Saknas i PGlite. Då ger pooltrycket null. */
  readonly waitingCount?: number;
}

// Fel ------------------------------------------------------------------------------------------------------------

export type Lagringskod =
  /** 23505, 23503, 40001 och 40P01, ger 409 */
  | 'konflikt'
  /** 23514 och 22P02, ger 422 */
  | 'ogiltig_data'
  /** 55P03, ger 423 */
  | 'upptaget'
  /** 42P01, ger 503 */
  | 'saknar_tabell'
  /** kravSchema(), ger 503 */
  | 'saknar_schema'
  /** kravRoll(), ger 503 */
  | 'fel_roll'
  /** Stängd transaktion eller fel pool, ger 503 */
  | 'ogiltig_transaktion'
  /** Nästlat arbete vill ha mer än det yttre tog, ger 409 */
  | 'laseskalering'
  /** Allt annat, ger 503 */
  | 'otillganglig';

export type Lagringsstatus = 409 | 422 | 423 | 503;

// Pool och transaktion -------------------------------------------------------------------------------------------

export interface Poolval {
  adress: string;
  ca?: string;
  max?: number;
  namn?: string;
  /**
   * Så länge väntar datorn på svaret till en fråga. Sedan faller frågan, och anslutningen byts ut om den inte svarar på
   * ROLLBACK heller. Utan den väntar en fråga för alltid när svaret försvinner på vägen: rollens gränser gäller på servern.
   */
  svarMs?: number;
}

/** Delarna av en adress som får visas. Lösenordet finns aldrig med. */
export interface Adressdelar {
  vard: string;
  port: number;
  databas: string;
  roll: string;
}

export interface Tidsgranser {
  satsMs: number;
  lasMs: number;
  vilaMs?: number;
}

export interface Transaktionsval {
  /** 'las' är en skrivskyddad ögonblicksbild: REPEATABLE READ READ ONLY. Förval är 'skriv'. */
  lage?: Tx['lage'];
  /** Förval är SPELGRANSER. */
  granser?: Tidsgranser;
  /** Dagens globala lås, alltid i ordningen spel, studio. Tas bort i steg 8. */
  globalaLas?: readonly ('spel' | 'studio')[];
}

// Konton ---------------------------------------------------------------------------------------------------------

/** 32 och 128 hextecken. */
export interface Losenordshash {
  salt: string;
  hash: string;
}

export interface ForstaKonto {
  anvandarnamn: string;
  visningsnamn: string;
  losenord: string;
}

// Installationen -------------------------------------------------------------------------------------------------

export interface Schemafil {
  version: number;
  namn: string;
  /** sha256 med radslut som LF och utan BOM. */
  kontrollsumma: string;
  sql: string;
}

export interface Mal {
  vard: string;
  databas: string;
  roll: string;
}

export interface Plan {
  mal: Mal;
  korda: readonly { version: number; namn: string }[];
  attKora: readonly { version: number; namn: string; fyllerLucka: boolean }[];
  /** Okänd version, ändrad fil, fel ägare, avstängd eller saknad spärr, oprövad regel, trasigt index. Minst en rad betyder att inget får köras. */
  hinder: readonly string[];
  /** Skillnaden mellan matrisen och databasen, en rad per roll, objekt och rätt. */
  rattigheter: readonly string[];
  /** Inget att köra, inga hinder och inga skillnader. */
  klar: boolean;
}

export interface Planval {
  mal?: Mal;
  filer?: readonly Schemafil[];
}

export interface Korval {
  mal: Mal;
  bekrafta: true;
  commit: string;
  filer?: readonly Schemafil[];
}

// Rättigheterna --------------------------------------------------------------------------------------------------

export type Ratt = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';

/** Rollerna som får rättigheter. migrator äger allt och står inte med. */
export type Tjansteroll = Exclude<Roll, 'migrator'>;

/** true är hela tabellen, en lista är kolumner. */
export type Tabellratt = Partial<Record<Ratt, true | readonly string[]>>;

/** Nyckeln är tabellen med schema. En tabell utan rad är stängd för alla. */
export type Matris = Readonly<Record<string, Partial<Record<Tjansteroll, Tabellratt>>>>;

/** Nyckeln är funktionen med schema. Listan är rollerna som får köra den. */
export type Funktionsratter = Readonly<Record<string, readonly Tjansteroll[]>>;

export type Rollfil = '01-roller' | '02-overlamning' | '03-rattigheter' | '04-kontroll';
