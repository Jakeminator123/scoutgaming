// Provens gemensamma bord: koordinatorn mot ett lager, med fast slump och en klocka som provet ställer. nyttBord() har
// minneslagret. Databasproven ger bordMot() lagret ur databashjalp.ts.
// Belopp är hela ören.
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { ID } from '@scout/prov-fixtur';
import { type Minneslagerval, type Provkontroll, skapaMinneslager } from '@scout/prov-fixtur/bordslager';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { type Bordskorning, skapaBordskorning } from '@scout/grund-spelbord';
import type { Bordslager, Koordinator } from '@scout/grund-spelbord/portar';
import type { RandomPort } from '@scout/grund-slump/kvitto';
import type { Bordskommando } from '../kontrakt/kommandon.ts';
import type { Atgard, Bordslage, Farg, Valor } from '../kontrakt/lage.ts';
import { skapaKoordinator } from '../spelbord/koordinator.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';

/** Bordet som proven använder när inget annat sägs, och fyra spelare i spelets valuta med 100 000 ören var. */
export const BORD = ID.bord.oppet;
export const SPELARE = { ett: ID.spelare.a1, tva: ID.spelare.a2, tre: ID.spelare.scout1, fyra: ID.spelare.scout2 } as const;

export type Kommandosvar = { result: unknown; replay: boolean; snapshot: Bordslage };
export type Klocksvar = Awaited<ReturnType<Koordinator['tick']>>;
type Vid = { bordId?: string };

export type Motval = {
  /**
   * Två bord mot samma databas delar port, också efter en omstart. En ny port med samma frö ger samma id:n en gång till,
   * och databasen nekar dem.
   */
  random?: RandomPort;
  /** Klockans start i millisekunder. */
  start?: number;
  /** Bordet när ett anrop inte säger något annat. Förval: BORD. */
  bordId?: string;
  /** Numret före det första egna commandId. Två bord mot samma databas behöver var sin serie. Förval: 0. */
  fran?: number;
  absentMs?: number;
  onlineMs?: number;
  maxLockAttempts?: number;
};
export type Bordsval = Minneslagerval & Motval;

const FARGER: readonly Farg[] = ['♠', '♦', '♥', '♣'];
/** Så många varv innan ett prov säger att bordet aldrig blir klart. */
const VARV = 100;

/** Ett commandId som provet kan skriva om igen: samma nummer ger samma id. */
export const kommandoId = (nr: number): string => `00000000-0000-4000-9000-${nr.toString(16).padStart(12, '0')}`;

/** Väntar ett nej med just den koden. */
export const nekas = (lofte: Promise<unknown>, kod: string): Promise<void> =>
  assert.rejects(lofte, (fel: Error & { code?: unknown }) => {
    assert.equal(fel.code, kod, fel.message);
    return true;
  });

/** Kvittots tre tal: rundan, det som drogs och det som kom tillbaka. Händerna och dealerns kort prövas i kvitto.test.ts. */
export const kvittotal = (kvitto: Bordslage['me']['lastSettlement']): { roundId: string; insats: number; ater: number } | null =>
  kvitto && { roundId: kvitto.roundId, insats: kvitto.insats, ater: kvitto.ater };

/** Lägger korten överst i skon, i den ordning de dras. Skobeviset för den skon faller sedan. */
export function laggOverst(tillstand: Bordstillstand | null | undefined, valorer: readonly Valor[]): void {
  const shoe = tillstand?.game.shoe;
  assert.ok(shoe, 'bordet har ingen sko');
  const kort = valorer.map((r, nr) => ({ r, s: FARGER[nr % FARGER.length]!, serial: 900 + nr }));
  shoe.cards.splice(-kort.length, kort.length, ...kort.reverse());
}

/** Bordet mot vilket lager som helst. tid och koordinator är get och set: sprid aldrig ut objektet, då stannar de. */
export function bordMot(lager: Bordslager, val: Motval = {}) {
  const forvalt = val.bordId ?? BORD;
  const random = val.random ?? deterministicRandom('bordet');
  let tid = val.start ?? 100_000;
  let nummer = val.fran ?? 0;
  const bygg = (): Koordinator =>
    skapaKoordinator({
      store: lager, clock: () => tid, random, absentMs: val.absentMs, onlineMs: val.onlineMs, maxLockAttempts: val.maxLockAttempts,
    });
  let koordinator = bygg();

  const bord = {
    lager,
    get koordinator(): Koordinator {
      return koordinator;
    },
    /** En ny process mot samma lager. */
    starta(): void {
      koordinator = bygg();
    },
    get tid(): number {
      return tid;
    },
    set tid(ny: number) {
      tid = ny;
    },
    /** Klockan går aldrig bakåt. */
    tidigast(vid: number | null | undefined): void {
      tid = Math.max(tid, vid ?? tid);
    },

    async lage(vem: string = SPELARE.ett, { bordId = forvalt }: Vid = {}): Promise<Bordslage> {
      return (await koordinator.snapshot(bordId, vem)) as Bordslage;
    },
    /** Skickar vad provet vill, också sådant som ska nekas. Utan commandId får varje kommando ett nytt. */
    async skicka(
      vem: string, op: Bordskommando['op'], falt: Record<string, unknown> = {},
      { bordId = forvalt, commandId = kommandoId(++nummer), authority }: Vid & { commandId?: string; authority?: unknown } = {},
    ): Promise<Kommandosvar> {
      const svar = await koordinator.command({ actorId: vem, authority }, { roomId: bordId, commandId, op, ...falt });
      return svar as Kommandosvar;
    },
    async anslut(vem: string, platser: readonly number[], vid: Vid = {}): Promise<Kommandosvar> {
      const { seatGen, me } = await bord.lage(vem, vid);
      const seatGens = Object.fromEntries(platser.map((plats) => [plats, seatGen[plats] ?? 0]));
      return bord.skicka(vem, 'join', { memberGen: me.memberGen, seats: platser, seatGens }, vid);
    },
    async satsa(vem: string, seat: number, chip: number, { field = 'main', ...vid }: Vid & { field?: 'main' | 'pp' | 'tp' } = {}): Promise<Kommandosvar> {
      const { windowId } = await bord.lage(vem, vid);
      return bord.skicka(vem, 'bet', { windowId, seat, field, chip }, vid);
    },
    async klar(vem: string, vid: Vid = {}): Promise<Kommandosvar> {
      const { windowId } = await bord.lage(vem, vid);
      return bord.skicka(vem, 'ready', { windowId }, vid);
    },
    /** Spelar handen som är i tur, tidigast när korten har delats klart. */
    async gor(vem: string, action: Atgard, vid: Vid = {}): Promise<Kommandosvar> {
      const { plan, round, roundId, turnSeq } = await bord.lage(vem, vid);
      const hand = round?.hands[round.active];
      assert.ok(round && hand, 'ingen hand är i tur');
      bord.tidigast(plan?.turnAt);
      return bord.skicka(vem, 'act', { roundId, turnSeq, box: hand.box, handIndex: round.active, action }, vid);
    },
    async forsakra(vem: string, take: boolean, vid: Vid = {}): Promise<Kommandosvar> {
      const { plan, roundId } = await bord.lage(vem, vid);
      bord.tidigast(plan?.turnAt);
      return bord.skicka(vem, 'insurance', { roundId, phase: 'insurance', take }, vid);
    },
    async nasta(vem: string, vid: Vid = {}): Promise<Kommandosvar> {
      return bord.skicka(vem, 'next', { roundId: (await bord.lage(vem, vid)).roundId }, vid);
    },

    /** Kör allt som är i tur just nu, tills inget är det. Klockan står still. */
    async tomKlockan(): Promise<readonly Klocksvar[]> {
      const svar: Klocksvar[] = [];
      for (let varv = 0; varv < VARV; varv++) {
        const iTur = await koordinator.dueTicks(tid, {
          onRoomError: (_, fel) => {
            throw fel;
          },
        });
        if (iTur.length === 0) return svar;
        for (const handelse of iTur) svar.push(await koordinator.tick(handelse));
      }
      throw new Error('Klockan blev aldrig tom.');
    },
    /** Alla tackar nej till försäkring och stannar, tills rundan är avräknad. */
    async spelaKlart(vid: Vid = {}): Promise<Bordslage> {
      for (let varv = 0; varv < VARV; varv++) {
        const lage = await bord.lage(SPELARE.ett, vid);
        if (lage.phase === 'settled') return lage;
        const hand = lage.round?.hands[lage.round.active];
        const agare = hand && lage.owners[hand.box];
        if (lage.phase === 'round' && lage.round?.phase === 'decisions' && agare) {
          await bord.gor(agare, 'stand', vid);
          continue;
        }
        if (lage.phase === 'round' && lage.round?.phase === 'insurance') {
          for (const vem of new Set(lage.owners)) {
            if (vem !== null && (await bord.lage(vem, vid)).me.insuranceDue) await bord.forsakra(vem, false, vid);
          }
          // Svarade alla går rundan vidare. Annars avgör klockan.
          if ((await bord.lage(SPELARE.ett, vid)).round?.phase !== 'insurance') continue;
        }
        bord.tidigast(lage.plan?.endAt);
        bord.tidigast(lage.actionDeadline);
        await bord.tomKlockan();
      }
      throw new Error('Rundan blev aldrig avräknad.');
    },
  };
  return bord;
}
export type Bordet = ReturnType<typeof bordMot>;

/** Bordet mot minneslagret, och det som bara minnet har: kontrollen, skons ordning och allt som är sparat. */
export function nyttBord(val: Bordsval = {}) {
  const lager: Bordslager & { provkontroll: Provkontroll } = skapaMinneslager(val);
  // På samma objekt, så att klockan och koordinatorn följer med.
  return Object.assign(bordMot(lager, val), {
    lager,
    kontroll: lager.provkontroll,

    /** Lägger korten överst i skon, i den ordning de dras. */
    laggSko(valorer: readonly Valor[], { bordId = val.bordId ?? BORD }: Vid = {}): void {
      lager.provkontroll.mutateRoom(bordId, (rad) => laggOverst(rad as unknown as Bordstillstand, valorer));
    },
    kedjetyper: (bordId?: string): string[] =>
      lager.provkontroll.audit().filter((rad) => bordId === undefined || rad.room === bordId).map((rad) => rad.type),
    /** Allt som är sparat. Jämförs före och efter ett kommando som nekas. */
    async helaLagret({ bordId = val.bordId ?? BORD }: Vid = {}): Promise<Record<string, unknown>> {
      const k = lager.provkontroll;
      return {
        bord: await lager.read.room(bordId), medlemmar: await lager.read.members(bordId), reservationer: k.reservations(),
        saldon: Object.fromEntries((val.spelare ?? Object.values(SPELARE).map((id) => ({ id }))).map(({ id }) => [id, k.balance(id)])),
        ledger: k.ledger(), avrakningar: k.settlements(), rundor: k.rundor(), skor: k.skor(), kedja: k.audit(), utkorg: k.outbox(),
        kvitton: k.receipts(), klockrader: k.ticks(),
      };
    },
  });
}
export type Provbord = ReturnType<typeof nyttBord>;

/**
 * Den riktiga bordskörningen mot provets lager och klocka. Utkorgen lämnas i fred, så ingen databas behövs. Två körningar
 * mot samma databas behöver var sin slump.
 */
export async function korningen(
  t: TestContext, bord: Bordet, lager: Bordslager = bord.lager, slump: RandomPort = deterministicRandom('körningen'),
): Promise<Bordskorning> {
  const korning = skapaBordskorning(
    {
      pool: {} as never, klocka: { nu: () => bord.tid }, slump,
      behorig: async () => true, skapaKoordinator, oversatt: () => null, harLyssnare: () => false, vidFel: () => {},
    },
    { store: { ...lager, outbox: { ...lager.outbox, pending: async () => [] } }, provaSchema: async () => {}, setTimer: () => 0, clearTimer: () => {} },
  );
  t.after(() => korning.stoppa());
  await korning.starta();
  return korning;
}
