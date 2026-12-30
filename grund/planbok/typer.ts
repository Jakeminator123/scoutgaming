// Typerna i paketets dörrar. Filen nås från ./regler och är därför ren: den läser aldrig grund/databas.

/** Ett helt, säkert heltal. */
export type Oren = number;
/** Tre versaler, prövad av databasen. */
export type Valuta = string;
export type Spelarstatus = 'active' | 'blocked' | 'closed';
export type Reservationsslag = 'stake' | 'insurance';
/** command i ett kommando, tick i klockan. Plånboken nekar en nyckel av det andra slaget. */
export type Namnrymd = 'command' | 'tick';

// Plånboken ------------------------------------------------------------------------------------------------------

export type Spelare = { id: string; bolagId: string; valuta: Valuta; saldo: Oren; status: Spelarstatus; gen: string };
export type Reservation = { playerId: string; roomId: string; kind: Reservationsslag; amount: Oren; gen: string };
export type Rorelse = { ledgerId: string };

export type Avrakning = {
  rundaId: string;
  bordId: string;
  spelId: string;
  spelbolagId: string;
  /** Allt som dragits i rundan: insats, sidoinsats, dubbling, delning och försäkring. */
  insats: Oren;
  /** 0 när spelaren förlorade allt. */
  ater: Oren;
  /** Samma tid för alla spelare i rundan. */
  vid: Date;
  /** ledgerKey med effekten payout. */
  key: string;
};

/** bolag och valuta läses ur players, aldrig ur anropet. ledgerId är null när inget betalades ut. */
export type Avraknat = { ledgerId: string | null; valuta: Valuta };

export interface Planbokslasning {
  funds(p: string): Promise<{ available: Oren; currency: Valuta }>;
  available(p: string): Promise<Oren>;
  currency(p: string): Promise<Valuta>;
  gen(p: string): Promise<string>;
  reservation(id: string): Promise<Reservation | null>;
}

export interface Planbok extends Planbokslasning {
  /** amount är det nya hela beloppet. 0 släpper reservationen. */
  reserve(p: string, i: { reservationId: string; roomId: string; kind: Reservationsslag; amount: Oren }): Promise<void>;
  release(p: string, i: { reservationId: string }): Promise<void>;
  consume(p: string, i: { reservationId: string; key: string; rundaId: string }): Promise<Rorelse & { amount: Oren }>;
  debit(p: string, i: { amount: Oren; kind: 'double' | 'split'; key: string; rundaId: string }): Promise<Rorelse>;
  /** Bara påfyllning. En utbetalning går genom avrakna. */
  credit(p: string, i: { amount: Oren; kind: 'refill'; key: string }): Promise<Rorelse>;
  avrakna(p: string, i: Avrakning): Promise<Avraknat>;
  syncHands(roomId: string, playerIds: readonly string[]): Promise<void>;
}

export type Planbokskrav = {
  /** Kastar om spelaren inte är låst. */
  assertPlayer: (p: string) => void;
  /** Kastar om bordet inte är låst. */
  assertRoom: (bordId: string) => void;
  namnrymd: Namnrymd;
};

// Felen ----------------------------------------------------------------------------------------------------------

export type Nekandeskal =
  | 'player account is inactive'
  | 'insufficient available'
  | 'insufficient balance'
  | 'no reservation'
  // De två sista kastas av spelbordet.
  | 'reservation does not cover the stake'
  | 'reservation does not cover the insurance';

export type Planbokskod =
  | 'PLAYER_UNAVAILABLE'
  | 'RESERVATION_OWNER'
  | 'RESERVATION_ROOM'
  | 'LEDGER_KEY_REUSED'
  | 'AVRAKNING_KROCKAR';

export type SpelarkontoKod =
  /** 409: namnet eller e-posten finns. */
  | 'upptaget'
  /** 409: id:t finns med annat innehåll. */
  | 'finns'
  /** 404: bolaget är okänt eller inte aktivt, eller så finns inte spelaren. */
  | 'saknas'
  /** 409: ett stängt konto öppnas aldrig. */
  | 'stangt'
  /** 409: spelaren har en reservation eller en öppen hand. */
  | 'pagaende_spel'
  /** 403: aktören är inte ett aktivt Scoutkonto med rollen admin eller chief. */
  | 'nekad';

// Kontot ---------------------------------------------------------------------------------------------------------

export type NySpelare = {
  /** En uuid som anroparen väljer. Den gör ett omförsök ofarligt. */
  spelarId: string;
  bolagId: string;
  namnnyckel: string;
  epost: string | null;
  visningsnamn: string;
  sprak: string;
  losenord: { salt: string; hash: string };
  /** null: spelaren registrerar sig själv. */
  aktorId: string | null;
};

/** skapad är false när samma spelare redan fanns. Ytan får inte logga in någon på det svaret. */
export type SkapadSpelare = { spelarId: string; valuta: Valuta; skapad: boolean };

export type Statusbyte = { spelarId: string; status: Spelarstatus; aktorId: string; skal: string | null };

// Rapporten ------------------------------------------------------------------------------------------------------

/** Från och med fran, till men inte med till. Högst 366 dygn. */
export type Period = { fran: Date; till: Date };

/** netto är ater - insats, spelarens håll. vunna och forlorade är antal rundor. */
export type Spelarhistorik = {
  valuta: Valuta;
  rundor: number;
  vunna: number;
  forlorade: number;
  insats: Oren;
  ater: Oren;
  netto: Oren;
  senaste: { insats: Oren; ater: Oren; netto: Oren; utfall: 'win' | 'loss' | 'push'; vid: Date } | null;
};
/** netto är ater - insats, spelarens håll. */
export type Spelarrunda = { rundaId: string; spelId: string; insats: Oren; ater: Oren; netto: Oren; valuta: Valuta; vid: Date };
export type Spelarkonto = { id: string; bolagId: string; valuta: Valuta; saldo: Oren; status: Spelarstatus };

/** netto är insats - ater, bolagets håll. rundor är olika rundor, inte rader. */
export type Ekonomirad = { valuta: Valuta; rundor: number; insats: Oren; ater: Oren; netto: Oren };
/** Den del av raden som kommer från Scouts egna spelare. */
export type Scoutdel = { rundor: number; insats: Oren; ater: Oren };
/** dag är YYYY-MM-DD i UTC. */
export type Bolagsrad = Ekonomirad & { spelId: string; dag: string; varavScout: Scoutdel };
/** aktiva är olika spelare med minst en runda. Siffran läggs aldrig ihop över bolag. */
export type Chefsrad = Ekonomirad & { bolagId: string; aktiva: number; varavScout: Scoutdel };

/** fler är sant när listan är avkortad. */
export type Lista<Rad> = { rader: Rad[]; fler: boolean };
export type Spelarrad = { id: string; bolagId: string; valuta: Valuta; saldo: Oren; status: Spelarstatus; skapad: Date };
export type Journalrad = { spelarId: string; slag: string; belopp: Oren; saldoEfter: Oren; valuta: Valuta; vid: Date };
