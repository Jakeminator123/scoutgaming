// Typerna mellan startprogrammets delar.

export type Provkonto = { namn: string; losenord: string; /** Vem kontot är, som det skrivs ut: "Scout, chef och utvecklare". */ vad: string };

/** Adresserna till den egna databasen och certifikatet som hör till. De skrivs aldrig ut. */
export type Databas = {
  migrator: string;
  webb: string;
  ca: string;
  /** Blir klar när processen har avslutats, vem som än avslutade den. */
  slut: Promise<void>;
  stang(): Promise<void>;
};

export type Adresser = Pick<Databas, 'migrator' | 'webb' | 'ca'>;

export type Webb = {
  port: number;
  /** Processens egen tillfälliga mapp. Borta när den är stängd. */
  mapp: string;
  /** Blir klar när processen har avslutats, vem som än avslutade den. */
  slut: Promise<void>;
  stang(): Promise<void>;
};

export type Startat = {
  adress: string;
  konton: readonly Provkonto[];
  databas: Adresser;
  webb: Pick<Webb, 'mapp' | 'slut'>;
  /** Blir klar när webben eller databasen har avslutats. */
  slut: Promise<void>;
  stang(): Promise<void>;
};
