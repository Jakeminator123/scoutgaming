// Spelbordets lager i minnet, med samma portar som lagret mot PostgreSQL. Bara prov läser det.
//
// Lagret är med flit lika strängt som databasen där speltypens koordinator kan göra fel. Varje enhet arbetar på en egen
// kopia som blir lagrets innehåll först när enheten lyckas. Rader byts ut, de ändras aldrig. Belopp är hela ören.
import { createHash } from 'node:crypto';
import {
  ledgerKey, PlanbokFel, WalletDenied, type Nekandeskal, type Oren, type Planbok, type Planbokslasning, type Reservation,
  type Spelarstatus, type Valuta,
} from '@scout/grund-planbok/regler';
import {
  chainRow, GENESIS, LockSetExceeded, TICK_OUTCOMES, verifyChain, type Behorighetsfraga, type Bordslager, type Bordsrad,
  type Kedjerad, type Klockenhet, type Klockrad, type Kommandoenhet, type Kvittonyckel, type Lasplan, type Medlem,
  type Skorad, type Spelversion, type Utkorgsrad,
} from '@scout/grund-spelbord/portar';
import { ID } from './id.ts';

// Dörrens typer --------------------------------------------------------------------------------------------------

export type Minneslagerval = {
  /** Den sista versionen är den aktuella. Förval: det öppna bordet med provversion(). */
  bord?: readonly { id: string; versioner: readonly Spelversion[]; oppet?: boolean }[];
  /** Förval: Scouts och bolag A:s spelare med 100 000 ören var. */
  spelare?: readonly { id: string; saldo: Oren; valuta?: Valuta; status?: Spelarstatus }[];
  /** Förval: alltid true. */
  behorig?: (fraga: Behorighetsfraga) => Promise<boolean>;
};

const FELPUNKTER = [
  'rooms.write', 'receipts.put', 'ticks.put', 'wallet.reservation', 'wallet.credit', 'wallet.avrakna', 'audit.append', 'outbox.put',
  'rundor.oppna',
] as const;
export type Felpunkt = (typeof FELPUNKTER)[number];

/** slag är plånbokens, eller annan_skrivare för en dragning som provet gör vid sidan av. */
export type Ledgerrad = {
  ledgerId: string; spelarId: string; bordId: string | null; rundaId: string | null; slag: string; belopp: Oren; saldoEfter: Oren;
  valuta: Valuta; key: string; avtryck: string;
};
export type Avrakningsrad = {
  rundaId: string; spelarId: string; bordId: string; spelId: string; spelbolagId: string; valuta: Valuta; insats: Oren; ater: Oren;
  vid: number;
};
export type Rundrad = { rundaId: string; bordId: string; spelId: string; spelversion: number; skoId: string; startad: number; avgjord: number | null };
export type Kvittorad = Kvittonyckel & { fingerprint: string; result: unknown };

/** Det provet får ordna och läsa vid sidan av portarna. Ändringarna nekas medan en enhet är öppen. */
export interface Provkontroll {
  stats: { units: number; lockRetries: number };
  /** Fäller nästa anrop en gång, som ett fel i databasen. hoppaOver är antalet anrop som först får lyckas. */
  failOnce(namn: Felpunkt, hoppaOver?: number): void;
  /** Lägger till nästa version: den förra med det som är ändrat. */
  publish(bordId: string, andrat?: Partial<Spelversion>): Spelversion;
  sattOppet(bordId: string, oppet: boolean): void;
  /** Lägger beloppet till saldot, utan rad i ledgern. En okänd spelare skapas, aktiv och med SEK. */
  fund(spelarId: string, saldo: Oren): void;
  sattStatus(spelarId: string, status: Spelarstatus): void;
  /** En annan skrivare som respekterar reservationerna. Kastar när dragningen inte ryms. */
  otherWriterDebit(spelarId: string, belopp: Oren): void;
  /** En dragning som lämnar reservationer utan täckning. */
  uncoveredDebit(spelarId: string, belopp: Oren): void;
  mutateRoom(bordId: string, andra: (tillstand: Record<string, unknown>) => void): void;
  mutateReservations(andra: (rader: Map<string, Reservation>) => void): void;
  tamperAudit(seq: number, andra: (rad: Kedjerad) => void): void;
  balance(spelarId: string): Oren;
  ledger(): readonly Ledgerrad[];
  settlements(): readonly Avrakningsrad[];
  rundor(): readonly Rundrad[];
  skor(): readonly Skorad[];
  audit(): readonly (Kedjerad & { shoeId: string | null })[];
  ticks(): readonly Klockrad[];
  receipts(): readonly Kvittorad[];
  reservations(): readonly (Reservation & { reservationId: string })[];
  outbox(): readonly (Utkorgsrad & { status: 'pending' | 'delivered' | 'superseded' })[];
}

/**
 * En version som går att spela: 5 till 2 000 marker, given 700 ms och 500 ms per kort. Den går aldrig att lägga i databasen:
 * markern 100 är mindre än minsta insatsen, och det nekar game_versions_smallest_chip. Proven i minnet räknar med den.
 */
export function provversion(andrat: Partial<Spelversion> = {}): Spelversion {
  return structuredClone({
    gameId: ID.spel.oppet, operatorId: ID.bolag.a, spel: 'blackjack', valuta: 'SEK', version: 1, sprak: 'en',
    sceneId: ID.scener.scen1, sceneVersion: 1, backgroundId: null, tableDesignId: null, ownTableDesignId: null,
    granser: {
      forval: 'prive', minMinor: 500, maxMinor: 200_000, sidoMaxMinor: 200_000, pafyllningMinor: 100_000,
      markerMinor: [100, 500, 1000, 2500, 10_000, 20_000, 50_000],
    },
    tider: { insatsMs: 20_000, beslutMs: 15_000, ledMs: 700, kortMs: 500 },
    ...andrat,
  } satisfies Spelversion);
}

// Innehållet -----------------------------------------------------------------------------------------------------

/** tillstand är JSON-text, som i databasen. stamp är ny varje gång raden skrivs. */
type Bordspost = Readonly<Omit<Bordsrad, 'tillstand'> & { tillstand: string; stamp: string }>;
type Konto = Readonly<{ saldo: Oren; valuta: Valuta; status: Spelarstatus; gen: number }>;
type Innehall = {
  bord: Map<string, Bordspost>;
  medlemmar: Map<string, Medlem & { bordId: string }>;
  kvitton: Map<string, Kvittonyckel & { fingerprint: string; result: string }>;
  klockrader: Map<string, Klockrad>;
  pauser: Map<string, number>;
  konton: Map<string, Konto>;
  reservationer: Map<string, Reservation>;
  hander: Map<string, { bordId: string; spelarId: string }>;
  ledger: Ledgerrad[];
  avrakningar: Map<string, Avrakningsrad>;
  rundor: Map<string, Rundrad>;
  skor: Map<string, Skorad>;
  kedja: (Kedjerad & { shoeId: string | null })[];
  utkorg: Map<string, Utkorgsrad>;
};

const tomt = (): Innehall => ({
  bord: new Map(), medlemmar: new Map(), kvitton: new Map(), klockrader: new Map(), pauser: new Map(), konton: new Map(),
  reservationer: new Map(), hander: new Map(), ledger: [], avrakningar: new Map(), rundor: new Map(), skor: new Map(), kedja: [],
  utkorg: new Map(),
});
/** Raderna är fasta, så det räcker att kopiera listorna. */
const kopia = (i: Innehall): Innehall =>
  Object.fromEntries(Object.entries(i).map(([namn, rader]) => [namn, rader instanceof Map ? new Map<unknown, unknown>(rader) : [...rader]])) as Innehall;

const nyckel = (...delar: readonly (string | number)[]): string => JSON.stringify(delar);

/** Ett fel som databasen hade gett. Det fäller hela enheten, också efter en sparpunkt. */
class Databasfel extends Error {
  override readonly name = 'Databasfel';
  readonly code: string;

  constructor(code: string, text: string) {
    super(text);
    this.code = code;
  }
}
const sparr = (text: string): Databasfel => new Databasfel('23514', text);
const saknas = (text: string): Databasfel => new Databasfel('23503', text);
const dubblett = (text: string): Databasfel => new Databasfel('23505', text);

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
function kravId(varde: unknown, vad: string): void {
  if (typeof varde !== 'string' || !UUID.test(varde)) throw new TypeError(`Ogiltigt id för ${vad}.`);
}
function kravBelopp(varde: unknown, minst: 0 | 1): void {
  if (!Number.isSafeInteger(varde) || (varde as number) < minst) throw new TypeError(`Beloppet är inte hela ören från ${minst}.`);
}
/** Årtalet 9999 är det sista som databasen tar emot som text. */
const SISTA_TID = 253_402_300_799_999;
function kravTid(varde: unknown): void {
  if (!Number.isSafeInteger(varde) || (varde as number) < 0 || (varde as number) > SISTA_TID) throw new TypeError('Tiden är inte hela millisekunder.');
}
/** Det som databasen sparar: utan undefined, och aldrig ett delat objekt. */
function somJson(varde: unknown): string {
  const text = JSON.stringify(varde) as string | undefined;
  if (text === undefined) throw new TypeError('Värdet går inte att spara som JSON.');
  return text;
}
const omJson = (varde: unknown): unknown => JSON.parse(somJson(varde));

const bordsrad = ({ tillstand, fas, oppenRundaId, version, spelversion, presentationVer }: Bordspost): Bordsrad => ({
  tillstand: JSON.parse(tillstand) as unknown, fas, oppenRundaId, version, spelversion, presentationVer,
});
const medlemsrad = ({ actorId, memberGen, active, joinedAt }: Medlem): Medlem => ({ actorId, memberGen, active, joinedAt });

type Lascheck = { spelare(p: string): void; bord(bordId: string): void };

// Läsningar som enheten och read delar ---------------------------------------------------------------------------

function medlemmarVid(i: Innehall, bordId: string, activeOnly = false): Medlem[] {
  const rader = [...i.medlemmar.values()].filter((m) => m.bordId === bordId && (!activeOnly || m.active));
  return rader.map(medlemsrad).sort((a, b) => (a.actorId < b.actorId ? -1 : 1));
}
const bordFor = (i: Innehall, spelarId: string): string[] =>
  [...i.medlemmar.values()].filter((m) => m.actorId === spelarId && m.active).map((m) => m.bordId).sort();

function kontot(i: Innehall, p: string): Konto & { id: string; tillgangligt: Oren } {
  const konto = i.konton.get(p);
  if (!konto) throw new PlanbokFel('PLAYER_UNAVAILABLE', 'Spelaren finns inte.');
  let last = 0;
  for (const r of i.reservationer.values()) if (r.playerId === p) last += r.amount;
  return { id: p, ...konto, tillgangligt: konto.saldo - last };
}

function planbokslasning(innehall: () => Innehall, last: Lascheck): Planbokslasning {
  const konto = (p: string) => {
    kravId(p, 'spelaren');
    last.spelare(p);
    return kontot(innehall(), p);
  };
  return {
    async funds(p) {
      const { tillgangligt, valuta } = konto(p);
      return { available: tillgangligt, currency: valuta };
    },
    available: async (p) => konto(p).tillgangligt,
    currency: async (p) => konto(p).valuta,
    gen: async (p) => String(konto(p).gen),
    async reservation(id) {
      kravReservationsId(id);
      const rad = innehall().reservationer.get(id);
      if (!rad) return null;
      last.spelare(rad.playerId);
      last.bord(rad.roomId);
      return { ...rad };
    },
  };
}

function kravReservationsId(varde: unknown): void {
  if (typeof varde !== 'string' || varde === '' || varde.length > 1024) throw new TypeError('Ogiltigt id för reservationen.');
}

// Plånboken i enheten: samma regler och samma ordning som i grund/planbok ------------------------------------------

function nyttKonto(i: Innehall, p: string, andrat: Partial<Konto>): void {
  const konto = kontot(i, p);
  i.konton.set(p, { saldo: konto.saldo, valuta: konto.valuta, status: konto.status, ...andrat, gen: konto.gen + 1 });
}

function bokfor(i: Innehall, rad: Omit<Ledgerrad, 'ledgerId' | 'saldoEfter' | 'valuta'>): string {
  const konto = kontot(i, rad.spelarId);
  const saldoEfter = konto.saldo + rad.belopp;
  if (!Number.isSafeInteger(saldoEfter)) throw new RangeError('Saldot går inte att räkna exakt.');
  if (saldoEfter < 0) throw sparr('Saldot får inte bli under 0.');
  nyttKonto(i, rad.spelarId, { saldo: saldoEfter });
  const ledgerId = String(i.ledger.length + 1);
  i.ledger.push({ ledgerId, ...rad, saldoEfter, valuta: konto.valuta });
  return ledgerId;
}

function planboken(
  innehall: () => Innehall, last: Lascheck, namnrymd: 'command' | 'tick', spelet: (bordId: string) => Spelversion,
): Planbok {
  const las = planbokslasning(innehall, last);
  const konto = (p: string) => kontot(innehall(), p);
  type K = ReturnType<typeof konto>;
  const spelare = (p: string): void => {
    kravId(p, 'spelaren');
    last.spelare(p);
  };
  const bord = (bordId: string): void => {
    kravId(bordId, 'bordet');
    last.bord(bordId);
  };
  const nekat = (k: K, reason: Nekandeskal, reservationId: string | null = null): WalletDenied =>
    new WalletDenied({ playerId: k.id, reservationId, walletGen: String(k.gen), reason });
  const kravLage = (k: K, val: { reservationId?: string; lovat?: boolean } = {}): void => {
    if (k.status === 'active' || (val.lovat && k.status === 'blocked')) return;
    throw nekat(k, 'player account is inactive', val.reservationId);
  };
  const bordUr = (key: string, p: string): string => {
    let delar: unknown;
    try {
      delar = JSON.parse(key);
    } catch {
      delar = null;
    }
    const giltig =
      Array.isArray(delar) && delar.length === 6 && delar.every((del) => typeof del === 'string' && del !== '') &&
      key.length <= 1024 && delar[0] === namnrymd && delar[4] === p;
    if (!giltig) throw new TypeError('Nyckeln till ledgern är ogiltig.');
    const [, roomId, actorId, identity, playerId, effect] = delar as [string, string, string, string, string, string];
    if (ledgerKey({ namespace: namnrymd, roomId, actorId, identity, playerId, effect }) !== key) {
      throw new TypeError('Nyckeln till ledgern är ogiltig.');
    }
    bord(roomId);
    return roomId;
  };
  const avtryckAv = (varde: readonly (string | number | null)[]): string => createHash('sha256').update(JSON.stringify(varde)).digest('hex');
  const tidigare = (key: string, avtryck: string): { ledgerId: string; amount: Oren } | null => {
    const rad = innehall().ledger.find((r) => r.key === key);
    if (!rad) return null;
    if (rad.avtryck !== avtryck) throw new PlanbokFel('LEDGER_KEY_REUSED', 'Nyckeln är redan använd för en annan rörelse.');
    return { ledgerId: rad.ledgerId, amount: Math.abs(rad.belopp) };
  };
  const taBort = (reservationId: string, p: string): void => {
    innehall().reservationer.delete(reservationId);
    nyttKonto(innehall(), p, {});
  };
  const annanAgare = (): PlanbokFel =>
    new PlanbokFel('RESERVATION_OWNER', 'Reservationen hör till en annan spelare, ett annat bord eller ett annat slag.');

  return {
    ...las,

    async reserve(p, { reservationId, roomId, kind, amount }) {
      spelare(p);
      bord(roomId);
      if (!['stake', 'insurance'].includes(kind)) throw new TypeError('Okänt slag av rörelse.');
      kravBelopp(amount, 0);
      const nu = await las.reservation(reservationId);
      if (nu && (nu.playerId !== p || nu.roomId !== roomId || nu.kind !== kind)) throw annanAgare();
      if (amount === 0) {
        if (nu) taBort(reservationId, p);
        return;
      }
      const k = konto(p);
      kravLage(k, { reservationId });
      if (amount - (nu?.amount ?? 0) > k.tillgangligt) throw nekat(k, 'insufficient available', reservationId);
      if (nu?.amount === amount) return;
      innehall().reservationer.set(reservationId, { playerId: p, roomId, kind, amount, gen: String(k.gen + 1) });
      nyttKonto(innehall(), p, {});
    },

    async release(p, { reservationId }) {
      spelare(p);
      const nu = await las.reservation(reservationId);
      if (!nu) return;
      if (nu.playerId !== p) throw annanAgare();
      taBort(reservationId, p);
    },

    async consume(p, { reservationId, key, rundaId }) {
      spelare(p);
      const bordId = bordUr(key, p);
      kravReservationsId(reservationId);
      kravId(rundaId, 'rundan');
      const avtryck = avtryckAv(['consume', p, reservationId, rundaId]);
      const gjord = tidigare(key, avtryck);
      if (gjord) return gjord;
      const k = konto(p);
      kravLage(k, { reservationId, lovat: true });
      const nu = await las.reservation(reservationId);
      if (!nu || nu.playerId !== p) throw nekat(k, 'no reservation', reservationId);
      if (nu.roomId !== bordId) throw new PlanbokFel('RESERVATION_ROOM', 'Reservationen hör till ett annat bord.');
      if (k.tillgangligt < 0) throw nekat(k, 'insufficient balance', reservationId);
      taBort(reservationId, p);
      const ledgerId = bokfor(innehall(), { spelarId: p, bordId, rundaId, slag: nu.kind, belopp: -nu.amount, key, avtryck });
      return { ledgerId, amount: nu.amount };
    },

    async debit(p, { amount, kind, key, rundaId }) {
      spelare(p);
      const bordId = bordUr(key, p);
      kravBelopp(amount, 1);
      if (!['double', 'split'].includes(kind)) throw new TypeError('Okänt slag av rörelse.');
      kravId(rundaId, 'rundan');
      const avtryck = avtryckAv(['debit', p, kind, amount, rundaId]);
      const gjord = tidigare(key, avtryck);
      if (gjord) return { ledgerId: gjord.ledgerId };
      const k = konto(p);
      kravLage(k);
      if (amount > k.tillgangligt) throw nekat(k, 'insufficient available');
      return { ledgerId: bokfor(innehall(), { spelarId: p, bordId, rundaId, slag: kind, belopp: -amount, key, avtryck }) };
    },

    async credit(p, { amount, kind, key }) {
      spelare(p);
      const bordId = bordUr(key, p);
      kravBelopp(amount, 1);
      if (kind !== 'refill') throw new TypeError('Okänt slag av rörelse.');
      const avtryck = avtryckAv(['credit', p, kind, amount, null]);
      const gjord = tidigare(key, avtryck);
      if (gjord) return { ledgerId: gjord.ledgerId };
      kravLage(konto(p));
      return { ledgerId: bokfor(innehall(), { spelarId: p, bordId, rundaId: null, slag: kind, belopp: amount, key, avtryck }) };
    },

    async avrakna(p, i) {
      spelare(p);
      bord(i.bordId);
      if (bordUr(i.key, p) !== i.bordId) throw new TypeError('Nyckeln gäller ett annat bord än avräkningen.');
      kravBelopp(i.insats, 0);
      kravBelopp(i.ater, 0);
      kravId(i.rundaId, 'rundan');
      kravId(i.spelId, 'spelet');
      kravId(i.spelbolagId, 'spelets bolag');
      if (!(i.vid instanceof Date) || Number.isNaN(i.vid.getTime())) throw new TypeError('Avräkningens tid är ogiltig.');
      const id = nyckel(i.rundaId, p);
      const fore = innehall().avrakningar.get(id);
      if (fore) {
        const betald = innehall().ledger.find((r) => r.key === i.key && r.spelarId === p && r.rundaId === i.rundaId && r.slag === 'payout');
        const samma =
          fore.insats === i.insats && fore.ater === i.ater && fore.bordId === i.bordId && fore.spelId === i.spelId &&
          fore.spelbolagId === i.spelbolagId && (i.ater === 0 || betald !== undefined);
        if (!samma) throw new PlanbokFel('AVRAKNING_KROCKAR', 'Rundan är redan avräknad på ett annat sätt.');
        return { ledgerId: betald?.ledgerId ?? null, valuta: fore.valuta };
      }
      const k = konto(p);
      kravLage(k, { lovat: true });
      let ledgerId: string | null = null;
      if (i.ater > 0) {
        const avtryck = avtryckAv(['credit', p, 'payout', i.ater, i.rundaId]);
        const rad = { spelarId: p, bordId: i.bordId, rundaId: i.rundaId, slag: 'payout', belopp: i.ater, key: i.key, avtryck };
        ledgerId = tidigare(i.key, avtryck)?.ledgerId ?? bokfor(innehall(), rad);
      }
      const spel = spelet(i.bordId);
      if (i.spelId !== spel.gameId || i.spelbolagId !== spel.operatorId || k.valuta !== spel.valuta) {
        throw saknas('Avräkningen stämmer inte med spelet: fel spel, bolag eller valuta.');
      }
      innehall().avrakningar.set(id, {
        rundaId: i.rundaId, spelarId: p, bordId: i.bordId, spelId: i.spelId, spelbolagId: i.spelbolagId, valuta: k.valuta,
        insats: i.insats, ater: i.ater, vid: i.vid.getTime(),
      });
      return { ledgerId, valuta: k.valuta };
    },

    async syncHands(roomId, playerIds) {
      bord(roomId);
      if (!Array.isArray(playerIds)) throw new TypeError('Händernas spelare är ingen lista.');
      for (const p of playerIds) kravId(p, 'spelaren');
      const { hander, konton } = innehall();
      const fore = new Set([...hander.values()].filter((h) => h.bordId === roomId).map((h) => h.spelarId));
      const efter = new Set(playerIds);
      const bort = [...fore].filter((p) => !efter.has(p));
      const nya = [...efter].filter((p) => !fore.has(p));
      for (const p of [...bort, ...nya]) last.spelare(p);
      for (const p of bort) hander.delete(nyckel(roomId, p));
      for (const p of nya) {
        if (konton.get(p)?.status === 'closed') throw sparr('Spelaren är stängd.');
        hander.set(nyckel(roomId, p), { bordId: roomId, spelarId: p });
      }
    },
  };
}

// Det databasen prövar först när transaktionen sparas ---------------------------------------------------------------

function provaVidSlutet(fore: Innehall, i: Innehall): void {
  const rundaVid = (rundaId: string | null, bordId: string | null, vad: string): Rundrad | null => {
    if (rundaId === null) return null;
    const runda = i.rundor.get(rundaId);
    if (!runda || runda.bordId !== bordId) throw saknas(`${vad} hör till en runda som inte finns vid bordet.`);
    return runda;
  };
  const skoVid = (skoId: string | null, bordId: string, vad: string): void => {
    if (skoId !== null && i.skor.get(skoId)?.room !== bordId) throw saknas(`${vad} hör till en sko som inte finns vid bordet.`);
  };
  for (const rad of i.ledger.slice(fore.ledger.length)) rundaVid(rad.rundaId, rad.bordId, 'Rörelsen');
  for (const [id, rad] of i.avrakningar) if (!fore.avrakningar.has(id)) rundaVid(rad.rundaId, rad.bordId, 'Avräkningen');
  for (const [id, runda] of i.rundor) if (!fore.rundor.has(id)) skoVid(runda.skoId, runda.bordId, 'Rundan');
  for (const rad of i.kedja.slice(fore.kedja.length)) {
    rundaVid(rad.roundId, rad.room, 'Raden i kedjan');
    skoVid(rad.shoeId, rad.room, 'Raden i kedjan');
  }
  for (const [bordId, rad] of i.bord) {
    if (fore.bord.get(bordId) === rad) continue;
    const runda = rundaVid(rad.oppenRundaId, bordId, 'Bordet');
    if (runda && runda.spelversion !== rad.spelversion) throw saknas('Bordets öppna runda har en annan spelversion.');
  }
}

// Lagret ---------------------------------------------------------------------------------------------------------

/** Portar som kräver att behörigheten har svarat true. rollbackTo behöver en sparpunkt, och står därför inte med. */
const EFTER_BEHORIGHET = new Set([
  'savepoint', 'rooms.write', 'rundor.oppna', 'rundor.avgjord', 'members.put', 'receipts.get', 'receipts.put', 'ticks.put',
  'pause.extend', 'audit.append', 'audit.openShoe', 'audit.closeShoe', 'outbox.put', 'wallet.reserve', 'wallet.release',
  'wallet.consume', 'wallet.debit', 'wallet.credit', 'wallet.avrakna', 'wallet.syncHands',
]);

export function skapaMinneslager(val: Minneslagerval = {}): Bordslager & { provkontroll: Provkontroll } {
  let db = tomt();
  // Publiceringen, närvaron och leveransen skrivs aldrig i en enhet, och ligger därför utanför kopian.
  const spel = new Map<string, { versioner: Spelversion[]; oppet: boolean }>();
  const narvaro = new Map<string, number>();
  const leverans = new Map<string, 'delivered' | 'superseded'>();
  const mottagen = new Map<string, number>();
  const felpunkter = new Map<string, number>();
  const stats = { units: 0, lockRetries: 0 };
  let skrivningar = 0;
  let oppnaEnheter = 0;
  let sist: Promise<void> = Promise.resolve();
  const nyStamp = (): string => String(++skrivningar);

  for (const { id, versioner, oppet = true } of val.bord ?? [{ id: ID.bord.oppet, versioner: [provversion()] }]) {
    kravId(id, 'bordet');
    const aktuell = versioner.at(-1);
    if (!aktuell) throw new TypeError('Ett bord behöver minst en spelversion.');
    spel.set(id, { versioner: structuredClone([...versioner]), oppet });
    db.bord.set(id, {
      tillstand: 'null', fas: 'open', oppenRundaId: null, version: 0, spelversion: aktuell.version, presentationVer: 0, stamp: nyStamp(),
    });
  }
  const { a1, a2, scout1, scout2 } = ID.spelare;
  for (const s of val.spelare ?? [a1, a2, scout1, scout2].map((id) => ({ id, saldo: 100_000 }))) {
    nySpelare(s);
  }

  function nySpelare({ id, saldo, valuta = 'SEK', status = 'active' }: NonNullable<Minneslagerval['spelare']>[number]): void {
    kravId(id, 'spelaren');
    kravBelopp(saldo, 0);
    db.konton.set(id, { saldo, valuta, status, gen: 0 });
  }
  function speletVid(bordId: string): { versioner: Spelversion[]; oppet: boolean } {
    kravId(bordId, 'bordet');
    const rad = spel.get(bordId);
    if (!rad) throw new Error('Bordet har inget spel.');
    return rad;
  }
  function versionen(bordId: string, version?: number): Spelversion {
    const { versioner } = speletVid(bordId);
    const rad = version === undefined ? versioner.at(-1) : versioner.find((v) => v.version === version);
    // Samma kod som publiceringens fel. Minneslagret läser aldrig det paketet.
    if (!rad) throw Object.assign(new Error('Spelversionen finns inte.'), { kod: 'saknas' });
    return structuredClone(rad);
  }

  /** Alla portar i en enhet, bundna till dess kopia och låsplan. */
  function byggEnhet(slag: 'kommando' | 'klocka', plan: Lasplan) {
    let i = kopia(db);
    let oppen = true;
    let tillaten = slag === 'klocka';
    let forstaFelet: Databasfel | null = null;
    let tagna = 0;
    const punkter: { punkt: object; innehall: Innehall }[] = [];
    const last: Lascheck = {
      spelare(p) {
        if (!plan.players.includes(p)) throw new LockSetExceeded({ players: [p] });
      },
      bord(bordId) {
        if (!plan.rooms.includes(bordId)) throw new LockSetExceeded({ rooms: [bordId] });
      },
    };
    const bord = (bordId: string): void => {
      kravId(bordId, 'bordet');
      last.bord(bordId);
    };
    const spelare = (p: string): void => {
      kravId(p, 'spelaren');
      last.spelare(p);
    };
    /** Bordets rad för en skrivning. */
    const post = (bordId: string): Bordspost => {
      bord(bordId);
      const rad = i.bord.get(bordId);
      if (!rad) throw saknas('Bordet finns inte.');
      return rad;
    };

    function fore(namn: string): void {
      if (!oppen) throw new Error(`Enheten är stängd: ${namn}.`);
      if (forstaFelet) throw new Databasfel('25P02', `Enheten är redan fälld av ett fel i databasen: ${forstaFelet.message}`);
      if (!tillaten && EFTER_BEHORIGHET.has(namn)) throw new Error(`Behörigheten har inte svarat: ${namn}.`);
      const kvar = felpunkter.get(namn);
      if (kvar === undefined) return;
      if (kvar > 0) {
        felpunkter.set(namn, kvar - 1);
        return;
      }
      felpunkter.delete(namn);
      throw new Databasfel('XX000', `Provets fel: ${namn}`);
    }
    /** Samma prövning före varje metod. Ett fel från databasen fäller enheten, ett nej gör det inte. */
    function vakta<P extends object>(namn: string, port: P): P {
      const metoder = Object.entries(port) as [string, (...arg: unknown[]) => Promise<unknown>][];
      return Object.fromEntries(
        metoder.map(([metod, gor]) => [
          metod,
          async (...arg: unknown[]): Promise<unknown> => {
            try {
              fore(namn === '' ? metod : `${namn}.${metod}`);
              return await gor(...arg);
            } catch (fel) {
              if (fel instanceof Databasfel) forstaFelet ??= fel;
              throw fel;
            }
          },
        ]),
      ) as P;
    }

    const wallet = planboken(() => i, last, slag === 'klocka' ? 'tick' : 'command', (bordId) => versionen(bordId, post(bordId).spelversion));

    const enhet: Klockenhet = {
      rooms: vakta<Klockenhet['rooms']>('rooms', {
        async read(bordId) {
          bord(bordId);
          const rad = i.bord.get(bordId);
          return rad ? bordsrad(rad) : null;
        },
        async write(bordId, { iSpel, tillstand, fas, oppenRundaId, version, spelversion, presentationVer }) {
          const nu = post(bordId);
          const text = somJson(tillstand);
          if (oppenRundaId !== null) kravId(oppenRundaId, 'rundan');
          for (const tal of [version, spelversion, presentationVer]) kravBelopp(tal, 0);
          await wallet.syncHands(bordId, iSpel);
          if (!['open', 'running', 'settled'].includes(fas) || (fas === 'open') !== (oppenRundaId === null)) {
            throw sparr('Fasen och den öppna rundan hör inte ihop.');
          }
          if (spelversion !== nu.spelversion) {
            const lagda = [...i.reservationer.values()].some((r) => r.roomId === bordId);
            if (fas !== 'open' || lagda || [...i.hander.values()].some((h) => h.bordId === bordId)) {
              throw sparr('Bordet byter version först när rundan är klar.');
            }
            if (!speletVid(bordId).versioner.some((v) => v.version === spelversion)) throw saknas('Spelversionen finns inte.');
          }
          i.bord.set(bordId, { tillstand: text, fas, oppenRundaId, version, spelversion, presentationVer, stamp: nyStamp() });
        },
      }),
      rundor: vakta<Klockenhet['rundor']>('rundor', {
        async oppna({ rundaId, bordId, spelversion, skoId, vid }) {
          const nu = post(bordId);
          kravId(rundaId, 'rundan');
          kravId(skoId, 'skon');
          kravTid(vid);
          if (i.rundor.has(rundaId)) throw dubblett('Rundan finns redan.');
          if (nu.spelversion !== spelversion) throw sparr('Rundan har inte bordets spelversion.');
          const spelId = versionen(bordId, spelversion).gameId;
          i.rundor.set(rundaId, { rundaId, bordId, spelId, spelversion, skoId, startad: vid, avgjord: null });
        },
        async avgjord({ rundaId, vid }) {
          kravId(rundaId, 'rundan');
          kravTid(vid);
          const runda = i.rundor.get(rundaId);
          if (!runda) throw saknas('Rundan finns inte.');
          bord(runda.bordId);
          if (runda.avgjord !== null) throw sparr('Rundan avslutas en gång.');
          i.rundor.set(rundaId, { ...runda, avgjord: vid });
        },
      }),
      wallet: vakta('wallet', wallet),
      versioner: vakta<Klockenhet['versioner']>('versioner', {
        async fryst(bordId, version) {
          bord(bordId);
          return versionen(bordId, version);
        },
        async aktuell(bordId) {
          bord(bordId);
          return { version: versionen(bordId), oppet: speletVid(bordId).oppet };
        },
      }),
      members: vakta<Klockenhet['members']>('members', {
        async get(bordId, spelarId) {
          bord(bordId);
          kravId(spelarId, 'spelaren');
          const rad = i.medlemmar.get(nyckel(bordId, spelarId));
          return rad ? medlemsrad(rad) : null;
        },
        async list(bordId, { activeOnly } = {}) {
          bord(bordId);
          return medlemmarVid(i, bordId, activeOnly);
        },
        async put(bordId, { actorId, memberGen, active, joinedAt }) {
          post(bordId);
          spelare(actorId);
          kravBelopp(memberGen, 0);
          kravTid(joinedAt);
          i.medlemmar.set(nyckel(bordId, actorId), { bordId, actorId, memberGen, active, joinedAt });
        },
        async roomsOf(spelarId) {
          spelare(spelarId);
          return bordFor(i, spelarId);
        },
      }),
      presence: vakta<Klockenhet['presence']>('presence', {
        async get(bordId, spelarId) {
          bord(bordId);
          kravId(spelarId, 'spelaren');
          return narvaro.get(nyckel(bordId, spelarId)) ?? null;
        },
      }),
      ticks: vakta<Klockenhet['ticks']>('ticks', {
        async get(tickId) {
          const rad = i.klockrader.get(tickId);
          if (rad) bord(rad.room);
          return rad ? structuredClone(rad) : null;
        },
        async put(rad) {
          post(rad.room);
          kravTid(rad.committedAt);
          if (typeof rad.tickId !== 'string' || rad.tickId === '' || rad.tickId.length > 1024) throw sparr('Klockhändelsens id är ogiltigt.');
          if (!TICK_OUTCOMES.includes(rad.outcome)) throw sparr('Klockhändelsens utfall är okänt.');
          if (i.klockrader.has(rad.tickId)) throw dubblett('Klockhändelsen finns redan.');
          i.klockrader.set(rad.tickId, omJson(rad) as Klockrad);
        },
      }),
      pause: vakta<Klockenhet['pause']>('pause', {
        async get(spelarId) {
          spelare(spelarId);
          return i.pauser.get(spelarId) ?? null;
        },
        async extend(spelarId, till) {
          spelare(spelarId);
          kravTid(till);
          const galler = Math.max(i.pauser.get(spelarId) ?? 0, till);
          i.pauser.set(spelarId, galler);
          return galler;
        },
      }),
      audit: vakta<Klockenhet['audit']>('audit', {
        async append({ room, roundId, shoeId, at, parent, type, payload }) {
          post(room);
          if (roundId !== null) kravId(roundId, 'rundan');
          if (shoeId !== null) kravId(shoeId, 'skon');
          kravTid(at);
          if (parent !== null) kravBelopp(parent, 1);
          if (typeof type !== 'string' || type === '' || type.length > 80) throw sparr('Radens slag är ogiltigt.');
          somJson(payload);
          const seq = i.kedja.length + 1;
          const rad = chainRow(i.kedja.at(-1)?.hash ?? GENESIS, { room, roundId, at, parent, type, payload });
          i.kedja.push({ seq, room, roundId, at, parent, type, ...rad, shoeId });
          return { seq, hash: rad.hash };
        },
        async openShoe({ shoeId, room, commitment, openedAt }) {
          post(room);
          kravId(shoeId, 'skon');
          kravTid(openedAt);
          if (!HASH.test(commitment)) throw sparr('Skons åtagande är ogiltigt.');
          if (i.skor.has(shoeId)) throw dubblett('Skon finns redan.');
          i.skor.set(shoeId, { shoeId, room, commitment, openedAt, closedAt: null, proof: null });
        },
        async closeShoe({ shoeId, room, proof, closedAt }) {
          post(room);
          kravId(shoeId, 'skon');
          kravTid(closedAt);
          const sko = i.skor.get(shoeId);
          if (!sko || sko.room !== room) throw saknas('Skon finns inte vid bordet.');
          if (sko.closedAt !== null) throw sparr('Skon stängs en gång.');
          if (proof === null || proof === undefined) throw sparr('En stängd sko har ett bevis.');
          i.skor.set(shoeId, { ...sko, closedAt, proof: omJson(proof) });
        },
        async shoe(skoId) {
          kravId(skoId, 'skon');
          const sko = i.skor.get(skoId);
          if (sko) bord(sko.room);
          return sko ? structuredClone(sko) : null;
        },
        async engineDraws(bordId, skoId) {
          bord(bordId);
          kravId(skoId, 'skon');
          return i.kedja
            .filter((rad) => rad.room === bordId && rad.shoeId === skoId && rad.type.startsWith('engine.'))
            .flatMap((rad) => (JSON.parse(rad.payload) as { draws?: unknown[] }).draws ?? []);
        },
      }),
      outbox: vakta<Klockenhet['outbox']>('outbox', {
        async put(rad) {
          post(rad.roomId);
          kravBelopp(rad.ver, 1);
          const id = nyckel(rad.roomId, rad.ver);
          if (i.utkorg.has(id)) throw dubblett('Utkorgen har redan versionen.');
          i.utkorg.set(id, omJson(rad) as Utkorgsrad);
        },
      }),
      ...vakta<Pick<Klockenhet, 'savepoint' | 'rollbackTo'>>('', {
        async savepoint() {
          const punkt = Object.freeze({ nr: ++tagna });
          punkter.push({ punkt, innehall: kopia(i) });
          return punkt;
        },
        async rollbackTo(punkt) {
          const nr = punkter.findIndex((p) => p.punkt === punkt);
          if (nr < 0) throw new Error('Sparpunkten finns inte i enheten.');
          // De senare punkterna försvinner, som i databasen. Den här går att använda igen.
          punkter.length = nr + 1;
          i = kopia(punkter[nr]!.innehall);
        },
      }),
    };

    const kommando: Pick<Kommandoenhet, 'behorighet' | 'receipts'> = {
      ...vakta<Pick<Kommandoenhet, 'behorighet'>>('', {
        async behorighet(fraga) {
          if (tagna > 0) throw new Error('Behörigheten prövas före den första sparpunkten.');
          tillaten = false;
          tillaten = (await (val.behorig ?? (async () => true))(fraga)) === true;
          return tillaten;
        },
      }),
      receipts: vakta<Kommandoenhet['receipts']>('receipts', {
        async get(k) {
          bord(k.roomId);
          kravId(k.actorId, 'spelaren');
          kravId(k.commandId, 'kommandot');
          const rad = i.kvitton.get(nyckel(k.roomId, k.actorId, k.commandId));
          return rad ? { fingerprint: rad.fingerprint, result: JSON.parse(rad.result) as unknown } : null;
        },
        async put({ roomId, actorId, commandId }, { fingerprint, result }) {
          post(roomId);
          spelare(actorId);
          kravId(commandId, 'kommandot');
          const id = nyckel(roomId, actorId, commandId);
          if (!HASH.test(fingerprint)) throw sparr('Kvittots avtryck är ogiltigt.');
          if (i.kvitton.has(id)) throw dubblett('Kvittot finns redan.');
          i.kvitton.set(id, { roomId, actorId, commandId, fingerprint, result: somJson(result) });
        },
      }),
    };

    return {
      enhet: slag === 'kommando' ? { ...enhet, ...kommando } : enhet,
      stang(): void {
        oppen = false;
      },
      /** Innehållet som ska sparas. Kastar när databasen hade nekat. */
      klart(): Innehall {
        if (forstaFelet) throw forstaFelet;
        provaVidSlutet(db, i);
        return i;
      },
    };
  }

  async function iEnhet<T>(plan: Lasplan, slag: 'kommando' | 'klocka', gor: (enhet: never) => Promise<T>): Promise<T> {
    for (const id of plan.rooms) kravId(id, 'bordet');
    for (const id of plan.players) kravId(id, 'spelaren');
    const fore = sist;
    let slapp = (): void => {};
    sist = new Promise((klar) => {
      slapp = klar;
    });
    await fore;
    oppnaEnheter++;
    stats.units++;
    try {
      for (const p of plan.players) kontot(db, p);
      const arbete = byggEnhet(slag, plan);
      try {
        const svar = await gor(arbete.enhet as never);
        db = arbete.klart();
        return svar;
      } finally {
        arbete.stang();
      }
    } catch (fel) {
      if (fel instanceof LockSetExceeded) stats.lockRetries++;
      throw fel;
    } finally {
      oppnaEnheter--;
      slapp();
    }
  }

  /** Provet får inte ändra något som en öppen enhet sedan skriver över. */
  function kravVila(): void {
    if (oppnaEnheter > 0) throw new Error('Provet ändrar lagret medan en enhet är öppen.');
  }
  function dra(spelarId: string, belopp: Oren): void {
    kravVila();
    kravBelopp(belopp, 1);
    const key = nyckel('annan_skrivare', db.ledger.length + 1);
    bokfor(db, { spelarId, bordId: null, rundaId: null, slag: 'annan_skrivare', belopp: -belopp, key, avtryck: createHash('sha256').update(key).digest('hex') });
  }

  const provkontroll: Provkontroll = {
    stats,
    failOnce(namn, hoppaOver = 0) {
      if (!FELPUNKTER.includes(namn)) throw new TypeError(`Okänd felpunkt: ${namn}`);
      felpunkter.set(namn, hoppaOver);
    },
    publish(bordId, andrat = {}) {
      const { versioner } = speletVid(bordId);
      const nu = versionen(bordId);
      const ny = structuredClone({ ...nu, version: nu.version + 1, ...andrat });
      if (versioner.some((v) => v.version === ny.version)) throw new Error('Spelversionen finns redan.');
      versioner.push(ny);
      return structuredClone(ny);
    },
    sattOppet(bordId, oppet) {
      speletVid(bordId).oppet = oppet;
    },
    fund(spelarId, saldo) {
      kravVila();
      if (!db.konton.has(spelarId)) return nySpelare({ id: spelarId, saldo });
      kravBelopp(saldo, 0);
      nyttKonto(db, spelarId, { saldo: kontot(db, spelarId).saldo + saldo });
    },
    sattStatus(spelarId, status) {
      kravVila();
      const konto = kontot(db, spelarId);
      if (konto.status === status) return;
      if (konto.status === 'closed') throw new Error('Ett stängt konto öppnas aldrig.');
      const iSpel = [...db.hander.values(), ...db.reservationer.values()].some((r) => ('spelarId' in r ? r.spelarId : r.playerId) === spelarId);
      if (status === 'closed' && iSpel) throw new Error('Spelaren har en öppen hand eller en reservation.');
      nyttKonto(db, spelarId, { status });
    },
    otherWriterDebit(spelarId, belopp) {
      if (belopp > kontot(db, spelarId).tillgangligt) throw new Error('Saldot får inte understiga det reserverade.');
      dra(spelarId, belopp);
    },
    uncoveredDebit: dra,
    mutateRoom(bordId, andra) {
      kravVila();
      const rad = db.bord.get(bordId);
      const tillstand = rad && (JSON.parse(rad.tillstand) as Record<string, unknown> | null);
      if (!rad || !tillstand) throw new Error('Bordet är inte öppnat.');
      andra(tillstand);
      db.bord.set(bordId, { ...rad, tillstand: somJson(tillstand), stamp: nyStamp() });
    },
    mutateReservations(andra) {
      kravVila();
      const fore = db.reservationer;
      const efter = structuredClone(fore);
      andra(efter);
      const rorda = [...new Set([...fore.keys(), ...efter.keys()])].filter((id) => JSON.stringify(fore.get(id)) !== JSON.stringify(efter.get(id)));
      const spelare = new Set(rorda.flatMap((id) => [fore.get(id)?.playerId, efter.get(id)?.playerId]).filter((p) => p !== undefined));
      db.reservationer = efter;
      for (const p of spelare) nyttKonto(db, p, {});
    },
    tamperAudit(seq, andra) {
      kravVila();
      const rad = db.kedja[seq - 1];
      if (!rad) throw new Error('Raden finns inte i kedjan.');
      const ny = { ...rad };
      andra(ny);
      db.kedja[seq - 1] = ny;
    },
    balance: (spelarId) => kontot(db, spelarId).saldo,
    ledger: () => structuredClone(db.ledger),
    settlements: () => structuredClone([...db.avrakningar.values()]),
    rundor: () => structuredClone([...db.rundor.values()]),
    skor: () => structuredClone([...db.skor.values()]),
    audit: () => structuredClone(db.kedja),
    ticks: () => structuredClone([...db.klockrader.values()]),
    receipts: () => [...db.kvitton.values()].map((k) => ({ ...k, result: JSON.parse(k.result) as unknown })),
    reservations: () => [...db.reservationer].map(([reservationId, rad]) => ({ reservationId, ...rad })),
    outbox: () => [...db.utkorg].map(([id, rad]) => ({ ...structuredClone(rad), status: leverans.get(id) ?? 'pending' })),
  };

  const utanLas: Lascheck = { spelare() {}, bord() {} };
  return {
    runLocked: iEnhet as Bordslager['runLocked'],
    read: {
      ...planbokslasning(() => db, utanLas),
      async room(bordId) {
        kravId(bordId, 'bordet');
        const rad = db.bord.get(bordId);
        return rad ? bordsrad(rad) : null;
      },
      async lagesunderlag(bordId, spelarId) {
        kravId(bordId, 'bordet');
        if (spelarId !== null) kravId(spelarId, 'spelaren');
        // Ett enda steg: ingen enhet sparar något förrän svaret är klart.
        const post = db.bord.get(bordId);
        if (!post) return null;
        const rad = bordsrad(post);
        const medlemmar = rad.tillstand === null ? [] : medlemmarVid(db, bordId);
        if (spelarId === null) return { rad, medlemmar, konto: null };
        const { tillgangligt, valuta } = kontot(db, spelarId);
        return { rad, medlemmar, konto: { available: tillgangligt, currency: valuta, pausedUntil: db.pauser.get(spelarId) ?? null } };
      },
      version: async (bordId, version) => versionen(bordId, version),
      oppet: async (bordId) => speletVid(bordId).oppet,
      async members(bordId, { activeOnly } = {}) {
        kravId(bordId, 'bordet');
        return medlemmarVid(db, bordId, activeOnly);
      },
      async memberRooms(spelarId) {
        kravId(spelarId, 'spelaren');
        return bordFor(db, spelarId);
      },
      presence: async (bordId, spelarId) => narvaro.get(nyckel(bordId, spelarId)) ?? null,
      schedulingRooms: async () =>
        [...db.bord]
          .map(([bordId, { stamp }]) => ({ bordId, stamp, occupied: medlemmarVid(db, bordId, true).length > 0 }))
          .sort((a, b) => (a.bordId < b.bordId ? -1 : 1)),
      tick: async (tickId) => structuredClone(db.klockrader.get(tickId) ?? null),
      async pausedUntil(spelarId) {
        kravId(spelarId, 'spelaren');
        return db.pauser.get(spelarId) ?? null;
      },
    },
    presence: {
      async touch(bordId, spelarId, vid) {
        kravId(bordId, 'bordet');
        kravId(spelarId, 'spelaren');
        kravTid(vid);
        if (!db.bord.has(bordId) || !db.konton.has(spelarId)) throw saknas('Bordet eller spelaren finns inte.');
        const id = nyckel(bordId, spelarId);
        narvaro.set(id, Math.max(narvaro.get(id) ?? 0, vid));
      },
    },
    outbox: {
      pending: async () =>
        [...db.utkorg]
          .filter(([id]) => !leverans.has(id))
          .map(([, rad]) => structuredClone(rad))
          .sort((a, b) => (a.roomId === b.roomId ? a.ver - b.ver : a.roomId < b.roomId ? -1 : 1)),
      deliveredVer: async (bordId) => mottagen.get(bordId) ?? 0,
      async ack({ roomId, ver }, status) {
        if (!['delivered', 'superseded'].includes(status)) throw new TypeError('Okänt läge i utkorgen.');
        const id = nyckel(roomId, ver);
        // Som i databasen: bara en rad som väntar byter läge.
        if (!db.utkorg.has(id) || leverans.has(id)) return;
        leverans.set(id, status);
        if (status === 'delivered') mottagen.set(roomId, Math.max(mottagen.get(roomId) ?? 0, ver));
      },
    },
    audit: { verifyChain: async () => verifyChain(db.kedja) },
    provkontroll,
  };
}
