// Typerna mellan startprogrammets delar.
import type { LokalaFiler } from './filerna.ts';

export type Provkonto = { namn: string; losenord: string; /** Vem kontot är, som det skrivs ut: "Scout, chef och utvecklare". */ vad: string };

/** Adresserna till den egna databasen och certifikatet som hör till. De skrivs aldrig ut. */
export type Databas = {
  migrator: string;
  webb: string;
  studio: string;
  dealerworker: string;
  ca: string;
  /** Blir klar när processen har avslutats, vem som än avslutade den. */
  slut: Promise<void>;
  stang(): Promise<void>;
};

export type Adresser = Pick<Databas, 'migrator' | 'webb' | 'studio' | 'ca'>;

/** Webben eller studion, som egen process. */
export type Webb = {
  port: number;
  /** Processens egen tillfälliga mapp. Borta när den är stängd. */
  mapp: string;
  /** Blir klar när processen har avslutats, vem som än avslutade den. */
  slut: Promise<void>;
  stang(): Promise<void>;
};

export type Dealerworker = {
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
  filer: LokalaFiler;
  /** Studion och webben, i den ordning de startades. */
  ytor: readonly Webb[];
  dealerworker: Dealerworker;
  /** Blir klar när webben, studion, dealerworkern eller databasen har avslutats. */
  slut: Promise<void>;
  stang(): Promise<void>;
};
