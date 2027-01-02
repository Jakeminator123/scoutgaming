// Typerna som tjänstens delar delar. Bara typer: kod ur speltypen når kanalen genom ett värde av typen Speltyp.
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { BolagsAktor, Kanal, SpelarAktor, Verk } from '@scout/grund-konton/kanal';
import type { Bokkontroll } from '@scout/grund-planbok/bokkontroll';
import type { synligPresentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { FELKODER, INTERNA_KODER, Kommandosvar, synligtSvar, tolkaKommando } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { synligtLage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Skobevissvar } from '@scout/spel-blackjack/kontrakt/skoredovisning';
import type { oversattPresentation, provaSkobevis, skapaKoordinator } from '@scout/spel-blackjack/spelbord';
import type { Glomskesvar } from './glomska/kommandot.ts';

/** Millisekunder sedan 1970. */
export type Klocka = { nu(): number };
/** Raderna som får skrivas står i logg.ts. Kastar aldrig. */
export type Logga = (handelse: Readonly<{ slag: string } & Record<string, string | number | boolean | null>>) => void;
/** klar är bordskörningens hälsa. commit och coreSha är frysta vid start. */
export type Halsa = Readonly<{ lever: boolean; klar: boolean; commit: string | null; coreSha: string | null }>;

/**
 * Vägen till Sprites. Nyckeln visar att det är spelservern som skickar. Referenshemligheten gör kontots id till spelarens
 * referens och används till inget annat. Ingen av dem skrivs någonsin ut.
 */
export type Spritesval = Readonly<{ adress: string; nyckel: string; referenshemlighet: string }>;

/** Tillträdet som är prövat. bolagId är spelets bolag, aldrig spelarens. */
export type Bindning = Readonly<{ aktor: SpelarAktor; bolagId: string; bordId: string; spelId: string }>;
/** Tvättade av provaIngress: värden är den publika, och inget x-scout-*, x-forwarded-* eller x-vercel-* är kvar. */
export type Huvuden = Readonly<Record<string, string>>;

/** verk är skapat med skyddad() eller oppen(). */
export type Rutt = Readonly<{ slag: 'halsa' | 'version' | 'kommando' | 'skobevis' | 'bolagsbevis' | 'bocker'; verk: Verk }>;

/** Bordens kanal: det processen och rutterna behöver av kanal/. */
export type Kanaltjanst = Readonly<{
  /** Kontonas kanal, med ursprunget ur ingressen. */
  kanal: Kanal;
  starta(): Promise<void>;
  stang(): Promise<void>;
  halsa(): Halsa;
  /** Tar över uttaget. Svarar alltid själv, också med ett nej, och kastar aldrig. */
  uppgradera(begaran: IncomingMessage, uttag: Duplex, borjan: Buffer, huvuden: Huvuden): void;
  /** Ett fel efter commit är också ett fel här. Samma commandId ger då det sparade svaret. */
  kommando(aktor: SpelarAktor, bordId: string, kropp: unknown, avbryt: AbortSignal): Promise<Kommandosvar>;
  /** Spelaren ber att bli glömd hos Sprites. Ett svar som inte är ett fel kommer först när begäran är skriven. */
  glom(aktor: SpelarAktor, bordId: string, kropp: unknown): Promise<Glomskesvar>;
  /** null: bordet eller den valda skon finns inte. */
  skobevis(bordId: string, skoId: string | null): Promise<Skobevissvar | null>;
  /** null: bordet eller den valda skon finns inte hos ett bolag där aktören är aktiv medlem. */
  bolagsbevis(aktor: BolagsAktor, bordId: string, skoId: string | null): Promise<Skobevissvar | null>;
  /** Den senaste kontrollen av bokföringen. Frågar aldrig databasen. */
  bokforing(): Bokkontroll;
}>;

/** Allt som kanalen behöver av en speltyp. spellista.ts har en post per speltyp. */
export type Speltyp = Readonly<{
  slag: 'blackjack';
  tolkaKommando: typeof tolkaKommando;
  synligtSvar: typeof synligtSvar;
  synligtLage: typeof synligtLage;
  synligPresentation: typeof synligPresentation;
  felkoder: typeof FELKODER;
  internaKoder: typeof INTERNA_KODER;
  skapaKoordinator: typeof skapaKoordinator;
  oversattPresentation: typeof oversattPresentation;
  provaSkobevis: typeof provaSkobevis;
}>;
