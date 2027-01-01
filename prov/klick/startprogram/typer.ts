// Typerna mellan startprogrammets delar.
import type { Brevlada } from './brevladan.ts';
import type { LokalaFiler } from './filerna.ts';

export type Provkonto = { namn: string; losenord: string; /** Vem kontot är, som det skrivs ut: "Scout, chef och utvecklare". */ vad: string };

/** Adresserna till den egna databasen och certifikatet som hör till. De skrivs aldrig ut. */
export type Databas = {
  migrator: string;
  webb: string;
  studio: string;
  dealerworker: string;
  spelserver: string;
  ca: string;
  /** Blir klar när processen har avslutats, vem som än avslutade den. */
  slut: Promise<void>;
  stang(): Promise<void>;
};

export type Adresser = Pick<Databas, 'migrator' | 'webb' | 'studio' | 'spelserver' | 'ca'>;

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

/** Det som webben, kanalen och spelservern ska ha lika. hemlighet är ny vid varje start. Skrivs aldrig ut. */
export type Koppling = { publik: string; spelserver: string; hemlighet: string };

export type Spelserver = {
  /** Spelserverns egen adress, http://127.0.0.1:<port>. */
  adress: string;
  /** Processens egen tillfälliga mapp. Borta när den är stängd. */
  mapp: string;
  /** Blir klar när processen har avslutats, vem som än avslutade den. */
  slut: Promise<void>;
  stang(): Promise<void>;
};

/** Realtidskanalen, i startprogrammets egen process. */
export type Kanal = { port: number; stang(): Promise<void> };

export type Startat = {
  adress: string;
  konton: readonly Provkonto[];
  databas: Adresser;
  filer: LokalaFiler;
  /** Studion och webben, i den ordning de startades. */
  ytor: readonly Webb[];
  dealerworker: Dealerworker;
  spelserver: Spelserver;
  kanal: Kanal;
  /** Länkarna som webben hade mejlat, i ordning. De skrivs aldrig ut av ett prov. */
  breven: Brevlada['breven'];
  /** Blir klar när webben, studion, spelservern, dealerworkern eller databasen har avslutats. */
  slut: Promise<void>;
  stang(): Promise<void>;
};
