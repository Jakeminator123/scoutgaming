// Portarna mellan spelbordets lager, körningen och speltypens koordinator. Bara typer.
// Belopp är hela ören och tider är millisekunder. Fält på engelska är de som redan finns sparade eller hashade.
import type { Tx } from '@scout/grund-databas';
import type { Planbok, Planbokslasning } from '@scout/grund-planbok/regler';
import type { Spelversion } from '@scout/grund-publicering';

// Bordets rad ----------------------------------------------------------------------------------------------------

export type Fas = 'open' | 'running' | 'settled';
/** oppenRundaId är satt i running och settled, och null bara i open. tillstand är null på ett bord som ingen har öppnat. */
export type Bordsrad = {
  tillstand: unknown;
  fas: Fas;
  oppenRundaId: string | null;
  version: number;
  spelversion: number;
  presentationVer: number;
};
/** iSpel är spelarna med en dragen insats i en öppen hand. */
export type Bordsskrivning = Bordsrad & { iSpel: readonly string[] };

// Enheten: allt som händer under samma lås och i samma transaktion ------------------------------------------------

/** Det globala låset tar lagret självt, till steg 8. */
export type Lasplan = { rooms: readonly string[]; players: readonly string[] };
export type Behorighetsfraga = Readonly<{
  spelareId: string;
  bordId: string;
  commandId: string;
  authority: unknown;
  lockedPlayers: readonly string[];
}>;

/** Lever bara under runLocked. Har varken kvitton eller nycklar av slaget command. */
export interface Klockenhet {
  rooms: {
    read(bordId: string): Promise<Bordsrad | null>;
    /** Anropar wallet.syncHands med iSpel innan bordets rad ändras. */
    write(bordId: string, rad: Bordsskrivning): Promise<void>;
  };
  rundor: {
    oppna(r: { rundaId: string; bordId: string; spelversion: number; skoId: string; vid: number }): Promise<void>;
    /** En gång, annars fel. */
    avgjord(r: { rundaId: string; vid: number }): Promise<void>;
  };
  /** Ur grund/planbok, bunden till enhetens lås. */
  wallet: Planbok;
  versioner: {
    fryst(bordId: string, version: number): Promise<Spelversion>;
    /** oppet: får klockan och next öppna ett nytt fönster, och får en ny runda börja. join och insatserna prövar det inte. */
    aktuell(bordId: string): Promise<{ version: Spelversion; oppet: boolean }>;
  };
  members: Medlemsport;
  presence: Narvaroport;
  ticks: Klockport;
  pause: Pausport;
  audit: Kedjeport;
  outbox: { put(rad: Utkorgsrad): Promise<void> };
  savepoint(): Promise<unknown>;
  rollbackTo(punkt: unknown): Promise<void>;
}

/** Före svaret true kastar varje skrivning, savepoint och receipts.get. Plånboken tar bara nycklar av slaget command. */
export interface Kommandoenhet extends Klockenhet {
  /** Före kvittot, också vid omförsök. */
  behorighet(fraga: Behorighetsfraga): Promise<boolean>;
  receipts: Kvittoport;
}

export interface Bordslager {
  runLocked<T>(plan: Lasplan, slag: 'kommando', gor: (enhet: Kommandoenhet) => Promise<T>): Promise<T>;
  runLocked<T>(plan: Lasplan, slag: 'klocka', gor: (enhet: Klockenhet) => Promise<T>): Promise<T>;
  read: Bordslasning;
  presence: { touch(bordId: string, spelarId: string, vid: number): Promise<void> };
  outbox: Utkorgslasning;
  audit: { verifyChain(): Promise<Kedjesvar> };
}

// De mindre portarna ---------------------------------------------------------------------------------------------

export type Medlem = { actorId: string; memberGen: number; active: boolean; joinedAt: number };
export interface Medlemsport {
  get(bordId: string, spelarId: string): Promise<Medlem | null>;
  list(bordId: string, val?: { activeOnly?: boolean }): Promise<readonly Medlem[]>;
  put(bordId: string, medlem: Medlem): Promise<void>;
  roomsOf(spelarId: string): Promise<readonly string[]>;
}
export interface Narvaroport {
  get(bordId: string, spelarId: string): Promise<number | null>;
}
export type Kvittonyckel = { roomId: string; actorId: string; commandId: string };
export type Kvitto = { fingerprint: string; result: unknown };
export interface Kvittoport {
  get(nyckel: Kvittonyckel): Promise<Kvitto | null>;
  put(nyckel: Kvittonyckel, kvitto: Kvitto): Promise<void>;
}
export interface Pausport {
  get(spelarId: string): Promise<number | null>;
  /** Kortar aldrig en paus. Svaret är den tid som gäller. */
  extend(spelarId: string, till: number): Promise<number>;
}

// Klockan --------------------------------------------------------------------------------------------------------

export type Klockslag =
  | 'window.close'
  | 'insurance.timeout'
  | 'turn.autostand'
  | 'round.settle'
  | 'round.next'
  | 'seat.absent'
  | 'seat.release'
  | 'seat.idle';
export type Klockutfall = 'applied' | 'superseded' | 'rejected' | 'blocked';
/** De tre sista fälten finns vid ett nytt försök efter blocked. */
export type Klockhandelse = Readonly<{
  tickId: string;
  kind: Klockslag;
  roomId: string;
  scheduledAt: number;
  playerId?: string;
  baseTickId?: string;
  retry?: number;
  blockedPlayers?: readonly string[];
}>;
export type Klockrad = {
  tickId: string;
  room: string;
  kind: Klockslag;
  outcome: Klockutfall;
  result: unknown;
  blockedOn: unknown;
  committedAt: number;
};
export interface Klockport {
  get(tickId: string): Promise<Klockrad | null>;
  put(rad: Klockrad): Promise<void>;
}

// Kedjan och skorna ----------------------------------------------------------------------------------------------

/** payload är texten som hashen räknas på. Ändra den aldrig, inte ens nycklarnas ordning. */
export type Kedjerad = {
  seq: number;
  room: string;
  roundId: string | null;
  at: number;
  parent: number | null;
  type: string;
  payload: string;
  previousHash: string;
  hash: string;
};
export type Kedjesvar = { ok: true; head: { seq: number; hash: string } | null } | { ok: false; seq: number; reason: string };
export type Skorad = {
  shoeId: string;
  room: string;
  commitment: string;
  openedAt: number;
  closedAt: number | null;
  proof: unknown;
};
export interface Kedjeport {
  /** shoeId blir kolumnen shoe_id och ingår inte i hashen. */
  append(rad: {
    room: string;
    roundId: string | null;
    shoeId: string | null;
    at: number;
    parent: number | null;
    type: string;
    payload: unknown;
  }): Promise<{ seq: number; hash: string }>;
  openShoe(rad: Pick<Skorad, 'shoeId' | 'room' | 'commitment' | 'openedAt'>): Promise<void>;
  closeShoe(rad: Pick<Skorad, 'shoeId' | 'room' | 'proof'> & { closedAt: number }): Promise<void>;
  shoe(skoId: string): Promise<Skorad | null>;
  /** Dragningarna ur kedjans rader av slaget engine.* för skon, i ordning. */
  engineDraws(bordId: string, skoId: string): Promise<readonly unknown[]>;
}
/**
 * kedja är stycket där den valda skon levde: från den tidigaste orsaken till skons rader, till och med den betalda starten
 * som stängde den, med alla bords rader. Högst 10 000 rader, och tom utan vald sko och för en öppen. rader är antalet som
 * stycket ska ha: är kedja kortare saknas en rad, eller så är stycket avkortat.
 */
export type Skounderlag = { skor: readonly Skorad[]; vald: Skorad | null; kedja: readonly Kedjerad[]; rader: number };

// Utkorgen, bort i steg 8 ----------------------------------------------------------------------------------------

export type Utkorgsrad = { roomId: string; auditSeq: number; talkId: string; ver: number; payload: unknown };
/** applied: raden är mottagen, också när just den redan var det. stale: en nyare är redan mottagen. */
export type Mottag = (rad: Utkorgsrad) => Promise<'applied' | 'stale'>;
export interface Utkorgslasning {
  pending(): Promise<readonly Utkorgsrad[]>;
  deliveredVer(bordId: string): Promise<number>;
  ack(rad: Utkorgsrad, status: 'delivered' | 'superseded'): Promise<void>;
}

// Läsningen utanför enheten --------------------------------------------------------------------------------------

/** Bordets rad, medlemmarna och spelarens pengar ur samma ögonblick. */
export type Lagesunderlag = {
  rad: Bordsrad;
  /** Tom vid ett bord som ingen har öppnat. */
  medlemmar: readonly Medlem[];
  /** null när ingen spelare angavs. */
  konto: (Awaited<ReturnType<Planbokslasning['funds']>> & { pausedUntil: number | null }) | null;
};

export interface Bordslasning extends Planbokslasning {
  room(bordId: string): Promise<Bordsrad | null>;
  /** Det enda som får visa insatser och saldo tillsammans: två frågor var för sig ser var sitt ögonblick. */
  lagesunderlag(bordId: string, spelarId: string | null): Promise<Lagesunderlag | null>;
  /** Utan version: den aktuella. */
  version(bordId: string, version?: number): Promise<Spelversion>;
  /** Läses av dueTicks bara när window.close eller round.next är i tur. */
  oppet(bordId: string): Promise<boolean>;
  members(bordId: string, val?: { activeOnly?: boolean }): Promise<readonly Medlem[]>;
  memberRooms(spelarId: string): Promise<readonly string[]>;
  presence(bordId: string, spelarId: string): Promise<number | null>;
  /** stamp är en ny text varje gång bordets rad har skrivits. occupied: bordet har en aktiv medlem. */
  schedulingRooms(): Promise<readonly { bordId: string; stamp: string; occupied: boolean }[]>;
  tick(tickId: string): Promise<Klockrad | null>;
  pausedUntil(spelarId: string): Promise<number | null>;
}

// Koordinatorn, som speltypen bygger -----------------------------------------------------------------------------

export interface Koordinator {
  command(
    ctx: { actorId: string; authority?: unknown; clientSnapshot?: boolean },
    input: unknown,
  ): Promise<{ result: unknown; replay: boolean; snapshot: unknown }>;
  /** not_due skrivs aldrig. */
  tick(
    handelse: Klockhandelse,
    val?: { captureActors?: (spelare: readonly string[]) => unknown },
  ): Promise<{ tickId: string; outcome: Klockutfall | 'not_due'; replay?: boolean; result?: unknown }>;
  dueTicks(
    vid: number,
    val: {
      onRoomError?: (bordId: string, fel: unknown) => void | Promise<void>;
      observeRoom?: (bordId: string, v: { version: number; presentationVer: number; spelversion: number }) => void;
      onIdle?: (alla: boolean) => void;
    },
  ): Promise<readonly Klockhandelse[]>;
  snapshot(bordId: string, spelarId: string | null, val?: { client?: boolean }): Promise<unknown>;
  seen(bordId: string, spelarId: string): Promise<void>;
  /** Bort i steg 8. */
  deliverOutbox(
    sink: Mottag,
    val?: { skipRoom?: (bordId: string) => boolean; onRoomError?: (bordId: string, fel: unknown) => void },
  ): Promise<{ delivered: number; superseded: number; failed: number }>;
}

// Bara serverns dörr. De här släpps inte ut ur portar.ts: Behorig bär Tx -------------------------------------------

/** Körs efter låsen och före allt annat i ett kommando. Bara exakt true släpper igenom. */
export type Behorig = (tx: Tx, fraga: Behorighetsfraga) => Promise<boolean>;

/** Bara prov: ett annat lager, en annan prövning av schemat och egna timrar. Ingen tjänst får använda det. */
export type Korningsdelar = {
  store?: Bordslager;
  provaSchema?: () => Promise<void>;
  setTimer?: (gor: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
};

export type Bordsfelsvy = Readonly<{ bordId: string; fel: number; sedan: number; nastaForsok: number; sparrat: boolean }>;
export type Korningshalsa = Readonly<{
  lage: 'stopped' | 'starting' | 'running' | 'stopping';
  failed: boolean;
  senastLyckad: number | null;
  senasteFel: number | null;
  /** När varvet som pågår började. null: inget varv pågår. Ett varv som aldrig blir klart syns bara här. */
  varvSedan: number | null;
  bord: readonly Bordsfelsvy[];
  utkorg: readonly Bordsfelsvy[];
  trangsel: number;
}>;
/** En rad i loggen, aldrig ett svar till spelaren. */
export type Korningskod =
  | 'shared_table_system_failed'
  | 'shared_table_room_failed'
  | 'shared_table_room_contention'
  | 'shared_table_outbox_failed'
  | 'shared_table_commit_observer_failed';

export type Bordskorning = {
  /** Prövar schemat men installerar aldrig något. */
  starta(): Promise<void>;
  stoppa(): Promise<void>;
  pumpa(): Promise<void>;
  vack(bordId?: string): void;
  /** Läge, senaste lyckade varv, bord och utkorg med fel, och trängsel. */
  halsa(): Korningshalsa;
  /** null: friskt. */
  bordshalsa(bordId: string): Bordsfelsvy | null;
  /** Nekar med BordskorningsFel bordet_vilar när bordet är spärrat, innan koordinatorn anropas. */
  kommando(
    ctx: { spelareId: string; authority: unknown },
    kommando: unknown,
  ): Promise<{ result: unknown; replay: boolean; snapshot: unknown }>;
  /** Rått. Urvalet av vad spelaren får se görs i steg 7. */
  lage(bordId: string, spelareId: string): Promise<unknown>;
  narvarande(bordId: string, spelareId: string): Promise<void>;
  /** Rått, som lage. */
  presentation(bordId: string): Promise<unknown | null>;
};
