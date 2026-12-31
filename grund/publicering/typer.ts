// Typerna i dörren @scout/grund-publicering. Belopp är hela ören, och varje belopp är delbart med 100.
import type { Speltyp } from './adress.ts';

export type FelKod =
  /** 404, samma för okänt, fel bolag, stängt och borttaget */
  | 'saknas'
  /** 403 */
  | 'nekad'
  /** 409, någon annan har ändrat */
  | 'inaktuell'
  /** 409, samma begäransnyckel med annat innehåll */
  | 'nyckel_anvand'
  | 'scout_paus' | 'radering_paus' | 'opublicerat' | 'borttaget' | 'adress_upptagen' | 'fel_namn' // 409
  | 'scen_ej_tilldelad' | 'scen_ej_godkand' | 'for_manga_namn' | 'ogiltigt' // 422
  | 'lagring'; // 503

export type Spellage = 'draft' | 'live' | 'paused' | 'removed';
export type Spel = {
  id: string;
  operatorId: string;
  spel: Speltyp;
  namn: string;
  adress: string;
  valuta: string;
  lage: Spellage;
  /** Samma ord som i databasen. */
  pausadAv: 'scout' | 'operator' | 'erasure' | null;
  version: number | null;
  revision: number;
};

export type Granser = {
  forval: string;
  minMinor: number;
  maxMinor: number;
  sidoMaxMinor: number;
  pafyllningMinor: number;
  markerMinor: readonly number[];
};
export type Tider = { insatsMs: number; beslutMs: number; ledMs: number; kortMs: number };

export type Scenprov = {
  sceneId: string;
  sceneVersion: number;
  godkand: boolean;
  rattighet: 'cleared' | 'unclear' | 'blocked';
  /** Scenens dealerslag. Dörren prövar det mot scenens rad. */
  dealer: 'docka' | 'film' | 'stillbild';
  /** Formen på scenens eget bord. */
  bordsform: string;
  /** Formen på bordet som bolaget valde. null när tableDesignId är null. */
  valtBordsform: string | null;
};

declare const regelprov: unique symbol;
/** Beviset att talen kommer ur speltypens egna tabeller. Byggs bara av provaRegler i spel/<typ>/spelbord. */
export type Regelprov = {
  readonly [regelprov]: true;
  readonly spel: Speltyp;
  readonly sprak: 'en' | 'sv';
  readonly granser: Granser;
  readonly tider: Tider;
};

export type Tilldelning = { sceneId: string; namn: string; tilldelad: Date; aterkallad: Date | null };
export type ScenBegaran = { operatorId: string; sceneId: string; requestId: string };

/**
 * Listorna bär fasta ord som ytan översätter. paverkar är ['oppet'] för ett spel som är öppet för spelare, och namnen på
 * spelen som försvinner för ett bolag.
 */
export type Forkontroll = {
  namn: string;
  tillaten: boolean;
  kraver: readonly string[];
  paverkar: readonly string[];
  tarBort: readonly string[];
  behaller: readonly string[];
  kvitto: string;
};

/** En fryst version. backgroundId och tableDesignId är bolagets val, och null är scenens egen. */
export type Spelversion = {
  gameId: string;
  operatorId: string;
  spel: Speltyp;
  valuta: string;
  version: number;
  sprak: 'en' | 'sv';
  sceneId: string;
  sceneVersion: number;
  backgroundId: string | null;
  tableDesignId: string | null;
  /** Bolagets eget bord när scenens används i stället. Annars null, och alltid null när tableDesignId är satt. */
  ownTableDesignId: string | null;
  granser: Granser;
  tider: Tider;
};

/** Ett spel vars nuvarande version visar scenen. Borden står som i versionen. */
export type SpelMedScen = {
  bolag: { id: string; slug: string; namn: string };
  spel: Spel;
  sceneVersion: number;
  tableDesignId: string | null;
  ownTableDesignId: string | null;
};
/** Formen per bord-id i gemener. Bär varje spels ownTableDesignId ?? tableDesignId. Läses bara när dealern är film. */
export type Bordsformer = Readonly<Record<string, string>>;
/** bordBytt: scenens bord används, och bolagets eget är sparat. */
export type Foljt = { spel: Spel; version: number; bordBytt: boolean };

export type Scenversion = { sceneId: string; sceneVersion: number };
/** Ett spel som använder någon av scenversionerna i frågan. Säger aldrig något om bord, spelare eller pengar. */
export type Spelanvandning = {
  bolag: { id: string; slug: string; namn: string };
  spel: Spel;
  /** Spelets versioner med någon av dem, äldst först. visas: spelet visar den nu. Annars spelas den bara klart. */
  versioner: readonly (Scenversion & { version: number; visas: boolean })[];
};
