// Bordskörningen genom sin dörr: fallen ur den gamla koden. De flesta kör en påhittad koordinator, fyra den riktiga mot
// minneslagret. Körningens egna nya regler provas i grund/spelbord/prov/korning.test.ts.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import {
  type Bordslager, type Klockhandelse, type Koordinator, type Korningsdelar, skapaBordskorning,
} from '@scout/grund-spelbord';
import { ID } from '@scout/prov-fixtur';
import { type Provkontroll, provversion, skapaMinneslager } from '@scout/prov-fixtur/bordslager';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Bordslage } from '../kontrakt/lage.ts';
import { skapaKoordinator } from '../spelbord/index.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { BORD, kommandoId, nyttBord, SPELARE } from './bordshjalp.ts';

type Korningsval = Parameters<typeof skapaBordskorning>[0];
type Pool = Korningsval['pool'];
type Larm = Parameters<NonNullable<Korningsval['vidFel']>>[0];
type Commit = Parameters<NonNullable<Korningsval['vidCommit']>>[0];
type Observation = Parameters<NonNullable<Korningsval['vidObservation']>>[0];

const A = BORD;
const B = ID.bord.bOppet;
const START = 100_000;
const FRISK = { lage: 'running', failed: false, senastLyckad: null, senasteFel: null, varvSedan: null, bord: [], utkorg: [], trangsel: 0 } as const;

const andas = (): Promise<void> => new Promise((klar) => setImmediate(klar));
const kodat = (code: string, text = `fel ${code}`): Error => Object.assign(new Error(text), { code });
const iTur = (roomId: string, tickId = roomId): Klockhandelse => ({ tickId, kind: 'window.close', roomId, scheduledAt: 0 });

function timrar() {
  let nummer = 0;
  const vantar = new Map<unknown, { gor: () => void; ms: number }>();
  return {
    vantar,
    delar: {
      setTimer: (gor, ms) => {
        vantar.set(++nummer, { gor, ms });
        return nummer;
      },
      clearTimer: (id) => {
        vantar.delete(id);
      },
    } satisfies Korningsdelar,
    ms: (): number | undefined => [...vantar.values()][0]?.ms,
    async fyr(): Promise<void> {
      assert.equal(vantar.size, 1, 'precis en timer');
      const { gor } = [...vantar.values()][0]!;
      vantar.clear();
      gor();
      await andas();
    },
  };
}

type Val = { koordinator?: Partial<Koordinator>; val?: Partial<Korningsval>; provaSchema?: () => Promise<void> };
/** En körning med en påhittad koordinator. Den har varken databas eller lager. */
function stall(t: TestContext, { koordinator = {}, val = {}, provaSchema = async () => {} }: Val = {}) {
  const timer = timrar();
  const anrop = { iTur: 0, handelser: [] as string[], leveranser: 0 };
  const larm: Larm[] = [];
  const korning = skapaBordskorning(
    {
      pool: {} as Pool,
      klocka: { nu: () => START },
      slump: deterministicRandom('körningen'),
      behorig: async () => true,
      skapaKoordinator: () => ({
        command: () => assert.fail('inget kommando'),
        snapshot: async () => null,
        seen: async () => {},
        async dueTicks() {
          anrop.iTur += 1;
          return [];
        },
        async tick({ tickId }, tillval) {
          anrop.handelser.push(tickId);
          tillval?.captureActors?.([SPELARE.ett]);
          return { tickId, outcome: 'applied' };
        },
        async deliverOutbox() {
          anrop.leveranser += 1;
          return { delivered: 0, superseded: 0, failed: 0 };
        },
        ...koordinator,
      }),
      oversatt: () => null,
      harLyssnare: () => false,
      vidFel: (h) => {
        larm.push(h);
      },
      ...val,
    },
    { store: {} as Bordslager, provaSchema, ...timer.delar },
  );
  t.after(() => korning.stoppa());
  return { korning, timer, anrop, larm };
}

/** En pool som bara kan det mottagaren frågar om. Provet mot PostgreSQL ligger i grund/spelbord/prov/mottagare.test.ts. */
function mottagarpool(vidSkrivning: (bordId: string, ver: number) => void): Pool {
  const rader = new Map<unknown, { ver: number; fingerprint: string; body: string }>();
  const query = async (sql: string, varden: readonly unknown[] = []) => {
    if (sql.startsWith('INSERT INTO play.presentation_receiver')) {
      const [bordId, ver, fingerprint, body] = varden as [string, number, string, string];
      vidSkrivning(bordId, ver);
      rader.set(bordId, { ver, fingerprint, body });
    }
    const rad = sql.includes('FROM play.presentation_receiver') ? rader.get(varden[0]) : undefined;
    return { rows: rad ? [rad] : [], rowCount: null, command: sql.split(/[\s;]/)[0]! };
  };
  return { query, connect: async () => ({ query, release() {} }), async end() {} } as Pool;
}

/** Den riktiga koordinatorn mot minneslagret. */
function riktig(
  t: TestContext, lager: Bordslager & { provkontroll: Provkontroll }, val: Partial<Korningsval> & Pick<Korningsval, 'klocka'>,
) {
  const timer = timrar();
  const larm: Larm[] = [];
  const levererat: [string, number][] = [];
  const pool = mottagarpool((bordId, ver) => {
    assert.ok(lager.provkontroll.outbox().some((rad) => rad.roomId === bordId && rad.ver === ver), 'bara en sparad rad levereras');
    levererat.push([bordId, ver]);
  });
  const korning = skapaBordskorning(
    {
      pool,
      slump: deterministicRandom('riktig'),
      behorig: async () => true,
      skapaKoordinator,
      oversatt: () => null,
      harLyssnare: () => false,
      vidFel: (h) => {
        larm.push(h);
      },
      ...val,
    },
    { store: lager, provaSchema: async () => {}, ...timer.delar },
  );
  t.after(() => korning.stoppa());
  const lage = async (bordId: string, vem: string): Promise<Bordslage> => (await korning.lage(bordId, vem)) as Bordslage;
  let nummer = 0;
  const skicka = (bordId: string, vem: string, op: string, falt: object): Promise<unknown> =>
    korning.kommando({ spelareId: vem, authority: null }, { roomId: bordId, commandId: kommandoId(++nummer), op, ...falt });
  return {
    korning, timer, larm, levererat, lage,
    async satsa(bordId: string, vem: string): Promise<void> {
      await skicka(bordId, vem, 'join', { seats: [0], seatGens: { 0: 0 }, memberGen: 0 });
      const { windowId } = await lage(bordId, vem);
      await skicka(bordId, vem, 'bet', { seat: 0, field: 'main', chip: 500, windowId });
    },
  };
}

/** Ett öppnat bord som ingen sitter vid, som en rad provet kan ändra i. */
async function tomtBord(start: number) {
  const bord = nyttBord({ start });
  await bord.anslut(SPELARE.ett, [0]);
  await bord.skicka(SPELARE.ett, 'leave', { memberGen: (await bord.lage(SPELARE.ett)).me.memberGen });
  const rad = await bord.lager.read.room(BORD);
  assert.ok(rad);
  return { lager: bord.lager, rad, tillstand: rad.tillstand as Bordstillstand };
}

test('vidCommit väntar på commit och hoppar över återrullning, upprepning och ett nej', async (t) => {
  const grind = Promise.withResolvers<void>();
  const fangat = Promise.withResolvers<void>();
  const signaler: Commit[] = [];
  let satt: 'vantar' | 'faller' | 'upprepat' | 'nej' = 'vantar';
  const { korning } = stall(t, {
    koordinator: {
      dueTicks: async () => [iTur(A)],
      async tick({ tickId }, val) {
        val?.captureActors?.(Object.freeze([SPELARE.ett, SPELARE.tva]));
        fangat.resolve();
        if (satt === 'vantar') await grind.promise;
        if (satt === 'faller') throw kodat('08006', 'commit föll');
        return { tickId, outcome: satt === 'nej' ? 'blocked' : 'applied', replay: satt === 'upprepat' };
      },
    },
    val: { vidCommit: (h) => void signaler.push(h) },
  });
  await korning.starta();
  const varv = korning.pumpa();
  await fangat.promise;
  assert.deepEqual(signaler, []);
  grind.resolve();
  await varv;
  assert.deepEqual(signaler, [{ bordId: A, spelare: [SPELARE.ett, SPELARE.tva] }]);
  satt = 'faller';
  await assert.rejects(korning.pumpa(), /commit föll/);
  for (satt of ['upprepat', 'nej'] as const) await korning.pumpa();
  assert.equal(signaler.length, 1);
});

test('ett fel i vidCommit larmas för sig, fäller aldrig hälsan och gör aldrig om en sparad händelse', async (t) => {
  for (const asynkront of [false, true]) {
    for (const trasigtLarm of [false, true]) {
      const larm: Larm[] = [];
      const upprepat: boolean[] = [];
      let sparad = false;
      let effekter = 0;
      let signaler = 0;
      const { korning } = stall(t, {
        koordinator: {
          dueTicks: async () => [iTur(A)],
          async tick({ tickId }, val) {
            upprepat.push(sparad);
            if (sparad) return { tickId, outcome: 'applied', replay: true };
            effekter += 1;
            sparad = true;
            val?.captureActors?.([SPELARE.ett]);
            return { tickId, outcome: 'applied', replay: false };
          },
        },
        val: {
          vidCommit: () => {
            signaler += 1;
            if (asynkront) return Promise.reject(new Error('kanalen är nere')) as never;
            throw new Error('kanalen är nere');
          },
          vidFel: (h) => {
            larm.push(h);
            if (trasigtLarm) return Promise.reject(new Error('larmet är nere')) as never;
          },
        },
      });
      await korning.starta();
      await korning.pumpa();
      assert.deepEqual([korning.halsa().failed, korning.halsa().senasteFel], [false, null]);
      assert.deepEqual(larm, [{ kod: 'shared_table_commit_observer_failed', bordId: A, fel: new Error('kanalen är nere') }]);
      await korning.pumpa();
      assert.deepEqual(upprepat, [false, true]);
      assert.deepEqual([effekter, signaler, larm.length, korning.halsa().failed], [1, 1, 1, false]);
    }
  }
});

test('vilande bord läses inte om, och medlemmar, tider och lyssnare gör varven täta igen', async (t) => {
  const { lager, rad, tillstand } = await tomtBord(100);
  let stamp = '51';
  let occupied = false;
  let lyssnar = false;
  let lasta = 0;
  let medlemslasningar = 0;
  const observerat: number[] = [];
  lager.read.schedulingRooms = async () => [{ bordId: BORD, stamp, occupied }];
  lager.read.room = async () => {
    lasta += 1;
    return rad;
  };
  lager.read.members = async () => {
    medlemslasningar += 1;
    return [];
  };
  const { korning, timer } = riktig(t, lager, {
    klocka: { nu: () => 100 }, harLyssnare: () => lyssnar, vidObservation: ({ version }) => void observerat.push(version),
  });
  await korning.starta();
  await timer.fyr();
  await timer.fyr();
  assert.deepEqual([lasta, medlemslasningar, timer.ms()], [1, 1, 5_000]);
  assert.deepEqual(observerat, [rad.version, rad.version]);
  lyssnar = true;
  korning.vack();
  korning.vack();
  assert.equal(timer.ms(), 0);
  await timer.fyr();
  assert.deepEqual([timer.ms(), lasta], [250, 1]);
  lyssnar = false;
  occupied = true;
  await timer.fyr();
  assert.deepEqual([lasta, medlemslasningar, timer.ms()], [2, 2, 250]);
  occupied = false;
  await timer.fyr();
  assert.equal(timer.ms(), 5_000);
  stamp = '52';
  rad.version += 1;
  tillstand.deadline = 500;
  await timer.fyr();
  assert.deepEqual([timer.ms(), observerat.at(-1)], [250, rad.version]);
  await timer.fyr();
  assert.deepEqual([lasta, timer.ms()], [3, 250], 'en tid längre fram prövas igen mot den rad som redan är läst');
});

test('ett bord med spelare läser raden en gång, men medlemmar, närvaro och tider varje varv', async () => {
  const { lager, rad, tillstand } = await tomtBord(100);
  let stamp = '51';
  let spelare: string = SPELARE.ett;
  let sedd = 100;
  let lasta = 0;
  let medlemslasningar = 0;
  lager.read.schedulingRooms = async () => [{ bordId: BORD, stamp, occupied: true }];
  lager.read.room = async () => {
    lasta += 1;
    return structuredClone(rad);
  };
  lager.read.members = async () => {
    medlemslasningar += 1;
    return [{ actorId: spelare, active: true, memberGen: 1, joinedAt: 0 }];
  };
  lager.read.presence = async () => sedd;
  const koordinator = skapaKoordinator({ store: lager, clock: () => 100, random: deterministicRandom('bebott') });
  const prova = (vid: number): Promise<readonly Klockhandelse[]> =>
    koordinator.dueTicks(vid, { onIdle: (alla) => assert.equal(alla, false) });

  for (let varv = 0; varv < 100; varv++) assert.deepEqual(await prova(100), []);
  assert.deepEqual([lasta, medlemslasningar], [1, 100]);
  assert.deepEqual((await prova(120_100)).map(({ playerId }) => playerId), [SPELARE.ett]);
  sedd = 120_100;
  assert.deepEqual(await prova(120_101), []);
  spelare = SPELARE.tva;
  sedd = 0;
  assert.deepEqual((await prova(120_101)).map(({ playerId }) => playerId), [SPELARE.tva]);
  assert.equal(lasta, 1);
  stamp = '52';
  rad.version += 1;
  tillstand.deadline = 110;
  sedd = 120_101;
  assert.deepEqual((await prova(120_101)).map(({ kind }) => kind), ['window.close']);
  assert.equal(lasta, 2);
});

test('en väckning under ett vilande varv ger ett nytt varv direkt', async (t) => {
  const grind = Promise.withResolvers<void>();
  const { korning, timer } = stall(t, {
    koordinator: {
      async dueTicks(_, { onIdle }) {
        await grind.promise;
        onIdle?.(true);
        return [];
      },
    },
  });
  await korning.starta();
  await timer.fyr();
  korning.vack();
  korning.vack();
  grind.resolve();
  await andas();
  assert.equal(timer.ms(), 0);
  await timer.fyr();
  assert.equal(timer.ms(), 5_000);
});

test('ordningen är commit, vidCommit och leverans, och ett misslyckat commit ger ingen signal', async (t) => {
  const ordning: string[] = [];
  let commitFaller = false;
  const { korning } = stall(t, {
    koordinator: {
      dueTicks: async () => [iTur(A)],
      async tick({ tickId }, val) {
        ordning.push('händelsen');
        val?.captureActors?.([SPELARE.ett]);
        await andas();
        if (commitFaller) throw kodat('08006', 'commit föll');
        ordning.push('commit');
        return { tickId, outcome: 'applied', replay: false };
      },
      async deliverOutbox() {
        ordning.push('leverans');
        return { delivered: 0, superseded: 0, failed: 0 };
      },
    },
    val: { vidCommit: () => void ordning.push('signal') },
  });
  await korning.starta();
  await korning.pumpa();
  assert.deepEqual(ordning.splice(0), ['händelsen', 'commit', 'signal', 'leverans']);
  commitFaller = true;
  await assert.rejects(korning.pumpa(), /commit föll/);
  assert.deepEqual(ordning, ['händelsen', 'leverans']);
});

test('hälsan visar fel och återhämtning utan felets text, och gör inget arbete', async (t) => {
  let vid = 10;
  let klocklasningar = 0;
  let fel: Error | null = null;
  const { korning, timer, anrop } = stall(t, {
    koordinator: {
      async dueTicks() {
        if (fel) throw fel;
        return [];
      },
    },
    val: {
      klocka: {
        nu() {
          klocklasningar += 1;
          return vid;
        },
      },
    },
  });
  assert.deepEqual(korning.halsa(), { ...FRISK, lage: 'stopped' });
  assert.equal(klocklasningar, 0);
  await korning.starta();
  vid = 20;
  await korning.pumpa();
  assert.deepEqual(korning.halsa(), { ...FRISK, senastLyckad: 20 });
  fel = new Error('hemlig adress som inte får synas');
  vid = 30;
  await assert.rejects(korning.pumpa(), (kastat) => kastat === fel);
  assert.deepEqual(korning.halsa(), { ...FRISK, failed: true, senastLyckad: 20, senasteFel: 30 });
  fel = null;
  vid = 40;
  await timer.fyr();
  const frisk = korning.halsa();
  assert.deepEqual(frisk, { ...FRISK, senastLyckad: 40, senasteFel: 30 });
  const fore = [structuredClone(anrop), klocklasningar, [...timer.vantar]];
  assert.ok(Object.isFrozen(frisk) && Object.isFrozen(frisk.bord));
  assert.throws(() => Object.assign(frisk, { lage: 'stopped' }), TypeError);
  assert.deepEqual(korning.halsa(), frisk);
  assert.deepEqual([anrop, klocklasningar, [...timer.vantar]], fore);
});

test('starten görs en gång åt gången, och ett underkänt schema startar aldrig något', async (t) => {
  const saknas = new Error('schemat saknas');
  const grind = Promise.withResolvers<void>();
  let prova = (): Promise<void> => grind.promise;
  let forsok = 0;
  const { korning, timer, anrop } = stall(t, {
    provaSchema: () => {
      forsok += 1;
      return prova();
    },
  });
  const forst = korning.starta();
  assert.equal(korning.starta(), forst);
  assert.equal(korning.halsa().lage, 'starting');
  assert.deepEqual([forsok, timer.vantar.size], [1, 0]);
  await assert.rejects(korning.pumpa(), { kod: 'inte_igang' });
  grind.reject(saknas);
  await assert.rejects(forst, (fel) => fel === saknas);
  assert.deepEqual(korning.halsa(), { ...FRISK, lage: 'stopped', failed: true, senasteFel: START });
  assert.deepEqual([anrop.iTur, timer.vantar.size], [0, 0]);
  prova = async () => {};
  await korning.starta();
  assert.equal(timer.ms(), 0);
  assert.equal(korning.halsa().failed, true, 'ett godkänt schema bevisar inte att varven går');
  await korning.pumpa();
  assert.equal(korning.halsa().failed, false);
});

test('timern och samtidiga anrop delar ett varv, och händelser går aldrig om varandra', async (t) => {
  const grind = Promise.withResolvers<void>();
  const korda: string[] = [];
  const { korning, timer, anrop } = stall(t, {
    koordinator: {
      dueTicks: async () => [iTur(A), iTur(B)],
      async tick({ tickId }) {
        korda.push(tickId);
        if (tickId === A) await grind.promise;
        return { tickId, outcome: 'superseded' };
      },
    },
    val: { intervallMs: 75 },
  });
  await korning.starta();
  await timer.fyr();
  const ett = korning.pumpa();
  assert.equal(korning.pumpa(), ett);
  assert.deepEqual([korda, timer.vantar.size], [[A], 0]);
  grind.resolve();
  await ett;
  await andas();
  assert.deepEqual([korda, anrop.leveranser, timer.ms()], [[A, B], 1, 75]);
});

test('ett stopp väntar in varvet, tar bort timern och lämnar poolen öppen', async (t) => {
  const grind = Promise.withResolvers<void>();
  const korda: string[] = [];
  const { korning, timer } = stall(t, {
    koordinator: {
      dueTicks: async () => [iTur(A)],
      async tick({ tickId }) {
        await grind.promise;
        korda.push(tickId);
        return { tickId, outcome: 'superseded' };
      },
    },
    val: { pool: { end: () => assert.fail('poolen hör till den som startade körningen') } as unknown as Pool },
  });
  await korning.starta();
  await timer.fyr();
  let stoppad = false;
  const stopp = korning.stoppa().then(() => {
    stoppad = true;
  });
  await andas();
  assert.equal(stoppad, false);
  // Varvet som stoppet väntar på pågår än.
  assert.deepEqual(korning.halsa(), { ...FRISK, lage: 'stopping', varvSedan: START });
  await assert.rejects(korning.pumpa(), { kod: 'inte_igang' });
  await assert.rejects(korning.starta(), /stoppa/);
  grind.resolve();
  await stopp;
  assert.deepEqual(korning.halsa(), { ...FRISK, lage: 'stopped', senastLyckad: START });
  assert.deepEqual([korda.length, timer.vantar.size], [1, 0]);
  await korning.starta();
  assert.equal(timer.vantar.size, 1);
  await korning.stoppa();
  assert.equal(timer.vantar.size, 0);
});

test('ett stopp medan schemat prövas väntar, och klockan startar inte efteråt', async (t) => {
  const grind = Promise.withResolvers<void>();
  const { korning, timer, anrop } = stall(t, { provaSchema: () => grind.promise });
  const start = korning.starta();
  let stoppad = false;
  const stopp = korning.stoppa().then(() => {
    stoppad = true;
  });
  await andas();
  assert.deepEqual([stoppad, korning.halsa().lage], [false, 'stopping']);
  await assert.rejects(korning.starta(), /stoppa/);
  grind.resolve();
  await Promise.all([start, stopp]);
  assert.deepEqual(korning.halsa(), { ...FRISK, lage: 'stopped' });
  assert.deepEqual([timer.vantar.size, anrop.iTur], [0, 0]);
});

test('driftfel i klockan och leveransen fäller varvet tillsammans, och bara ett senare varv försöker igen', async (t) => {
  const klockan = kodat('57P03');
  const leveransen = kodat('ECONNRESET');
  let nere = true;
  const forsok: string[] = [];
  let leveranser = 0;
  const { korning } = stall(t, {
    koordinator: {
      dueTicks: async () => [iTur(A), ...(forsok.length > 0 ? [] : [iTur(B)])],
      async tick({ tickId }) {
        forsok.push(tickId);
        if (nere && tickId === A) throw klockan;
        return { tickId, outcome: 'superseded' };
      },
      async deliverOutbox(_, val) {
        leveranser += 1;
        if (nere) val?.onRoomError?.(A, leveransen);
        return { delivered: 0, superseded: 0, failed: nere ? 1 : 0 };
      },
    },
  });
  await korning.starta();
  await assert.rejects(korning.pumpa(), (fel) => {
    assert.ok(fel instanceof AggregateError);
    assert.deepEqual(fel.errors, [klockan, leveransen]);
    return true;
  });
  await andas();
  assert.deepEqual([forsok, leveranser], [[A, B], 1], 'inget nytt försök i samma varv');
  nere = false;
  await korning.pumpa();
  assert.deepEqual(forsok, [A, B, A]);
  assert.equal(korning.halsa().failed, false);
});

test('ett fel i ett schemalagt varv når vidFel, och stoppet väntar in larmet', async (t) => {
  const grind = Promise.withResolvers<void>();
  const larm: Larm[] = [];
  const { korning, timer } = stall(t, {
    koordinator: { dueTicks: () => Promise.reject(new Error('läsningen föll')) },
    val: {
      vidFel: (h) => {
        larm.push(h);
        return grind.promise as never;
      },
    },
  });
  await korning.starta();
  await timer.fyr();
  assert.deepEqual(larm, [{ kod: 'shared_table_system_failed', bordId: null, fel: new Error('läsningen föll') }]);
  assert.deepEqual([timer.vantar.size, korning.halsa().failed], [0, true]);
  let stoppad = false;
  const stopp = korning.stoppa().then(() => {
    stoppad = true;
  });
  await andas();
  assert.equal(stoppad, false);
  grind.resolve();
  await stopp;
  assert.equal(timer.vantar.size, 0);
});

test('en ogiltig klocka når aldrig händelserna eller leveransen', async (t) => {
  let vid = Number.NaN;
  const { korning, anrop } = stall(t, { val: { klocka: { nu: () => vid } } });
  await korning.starta();
  for (vid of [Number.NaN, -1, 1.5]) await assert.rejects(korning.pumpa(), /Klockan gav ingen giltig tid/);
  assert.deepEqual(korning.halsa(), { ...FRISK, failed: true });
  assert.deepEqual([anrop.iTur, anrop.leveranser], [0, 0]);
  vid = START;
  await korning.pumpa();
  assert.deepEqual(korning.halsa(), { ...FRISK, senastLyckad: START });
  assert.deepEqual([anrop.iTur, anrop.leveranser], [1, 1]);
});

test('bygget rör inte databasen, och ett intervall som en timer inte klarar nekas', (t) => {
  const pool = { query: () => assert.fail('bygget frågar inget'), connect: () => assert.fail('bygget ansluter inte') } as unknown as Pool;
  for (const intervallMs of [0, -1, 0.5, Number.POSITIVE_INFINITY, 2_147_483_648]) {
    assert.throws(() => stall(t, { val: { pool, intervallMs } }), /intervallMs/);
  }
  assert.doesNotThrow(() => stall(t, { val: { pool } }));
});

test('riktig koordinator: ett bord i tur går vidare utan skrivningar från läsare, och bara sparade rader levereras', async (t) => {
  const lager = skapaMinneslager();
  let vid = START;
  const { korning, timer, larm, levererat, lage, satsa } = riktig(t, lager, { klocka: { nu: () => vid } });
  const kontroll = lager.provkontroll;
  const saldo = kontroll.balance(SPELARE.ett);
  await korning.starta();
  await satsa(BORD, SPELARE.ett);
  vid = (await lage(BORD, SPELARE.ett)).deadline!;
  const enheter = kontroll.stats.units;
  for (const _ of [1, 2]) assert.equal((await lage(BORD, SPELARE.ett)).phase, 'bets');
  assert.equal(kontroll.stats.units, enheter, 'en läsning kör ingen transaktion');
  assert.equal(kontroll.balance(SPELARE.ett), saldo);
  await timer.fyr();
  assert.deepEqual(larm, []);
  assert.equal((await lage(BORD, SPELARE.ett)).phase, 'round');
  assert.equal(kontroll.balance(SPELARE.ett), saldo - 500);
  assert.equal(kontroll.ledger().length, 1);
  assert.ok(levererat.length > 0);
  assert.equal((await lager.outbox.pending()).length, 0);
  assert.equal(timer.vantar.size, 1);
});

test('ett fel vid ett bord stannar där: de andra går vidare, och bordet vilar allt längre och spärras', async (t) => {
  let trasigt = true;
  let vid = 1_000;
  const forsok: string[] = [];
  const klara: string[] = [];
  const { korning, larm } = stall(t, {
    koordinator: {
      dueTicks: async () => [iTur(A), iTur(B)],
      async tick({ roomId, tickId }) {
        forsok.push(roomId);
        if (roomId === A && trasigt) throw new Error('bordets hemliga läge');
        klara.push(roomId);
        return { tickId, outcome: 'superseded' };
      },
    },
    val: { klocka: { nu: () => vid }, intervallMs: 100 },
  });
  await korning.starta();
  await korning.pumpa();
  assert.deepEqual(klara, [B]);
  const halsa = korning.halsa();
  assert.deepEqual(halsa, {
    ...FRISK, senastLyckad: 1_000, bord: [{ bordId: A, fel: 1, sedan: 1_000, nastaForsok: 1_100, sparrat: false }],
  });
  assert.doesNotMatch(JSON.stringify(halsa), /hemliga/);
  assert.deepEqual(larm, [{ kod: 'shared_table_room_failed', bordId: A, fel: new Error('bordets hemliga läge') }]);
  // Bordet som vilar försöks inte, och det friska går vidare.
  vid = 1_050;
  await korning.pumpa();
  assert.deepEqual(forsok, [A, B, B]);
  assert.equal(larm.length, 1);
  for (const [nar, fel, nastaForsok] of [[1_100, 2, 1_300], [1_300, 3, 1_700], [1_700, 4, 2_500]] as const) {
    vid = nar;
    await korning.pumpa();
    assert.deepEqual(korning.bordshalsa(A), { bordId: A, fel, sedan: 1_000, nastaForsok, sparrat: fel >= 3 });
  }
  assert.equal(korning.bordshalsa(B), null);
  assert.equal(korning.halsa().failed, false);
  assert.equal(klara.filter((bordId) => bordId === B).length, 5);
  trasigt = false;
  vid = 2_500;
  await korning.pumpa();
  assert.deepEqual([korning.halsa().bord, korning.bordshalsa(A), klara.at(-2)], [[], null, A]);
});

test('ett driftfel fäller hela varvet och hälsan, och ett fel utan bord är ett driftfel', async (t) => {
  const inslaget = new Error('inslaget', { cause: kodat('28P01') });
  const utanBord = new Error('ingen vet vilket bord');
  for (const fel of [
    kodat('57P01'), kodat('ECONNREFUSED'), kodat('42P01'), new Error('Connection terminated unexpectedly'), inslaget, utanBord,
  ]) {
    const { korning } = stall(t, {
      koordinator: {
        dueTicks: async () => [iTur(fel === utanBord ? '' : A, 'faller'), iTur(B)],
        async tick({ tickId }) {
          if (tickId === 'faller') throw fel;
          return { tickId, outcome: 'superseded' };
        },
      },
    });
    await korning.starta();
    await assert.rejects(korning.pumpa(), (kastat) => kastat === fel);
    assert.deepEqual(korning.halsa(), { ...FRISK, failed: true, senasteFel: START }, fel.message);
  }
  for (const fel of [new Error('trasig rad'), new TypeError('fel form'), kodat('55P03'), kodat('57014')]) {
    const { korning } = stall(t, { koordinator: { dueTicks: async () => [iTur(A)], tick: () => Promise.reject(fel) } });
    await korning.starta();
    await korning.pumpa();
    assert.equal(korning.halsa().failed, false, fel.message);
  }
});

test('ett fel när bordet läses märker bordet, och ett utkorgsfel skjuter bara upp leveransen', async (t) => {
  let vid = 1_000;
  let mottagarenFaller = true;
  const C = ID.bord.pausat;
  const levererade: string[] = [];
  const korda: string[] = [];
  const { korning, larm } = stall(t, {
    koordinator: {
      async dueTicks(_, { onRoomError }) {
        if (vid === 1_000) await onRoomError?.(A, new Error('trasig rad'));
        return [iTur(B), iTur(C)];
      },
      async tick({ roomId, tickId }) {
        korda.push(roomId);
        return { tickId, outcome: 'superseded' };
      },
      async deliverOutbox(_, val) {
        for (const bordId of [A, C, B]) {
          if (val?.skipRoom?.(bordId)) continue;
          levererade.push(bordId);
          if (bordId === C && mottagarenFaller) val?.onRoomError?.(C, new Error('mottagaren sa nej'));
        }
        return { delivered: 0, superseded: 0, failed: 0 };
      },
    },
    val: { klocka: { nu: () => vid }, intervallMs: 100 },
  });
  await korning.starta();
  await korning.pumpa();
  assert.deepEqual(korda, [B, C], 'ett fel i visningen pausar inte spelet');
  assert.deepEqual(korning.halsa().bord.map(({ bordId }) => bordId), [A]);
  assert.deepEqual(korning.halsa().utkorg, [{ bordId: C, fel: 1, sedan: 1_000, nastaForsok: 1_100, sparrat: false }]);
  assert.equal(korning.bordshalsa(C), null, 'leveransen spärrar aldrig ett kommando');
  assert.deepEqual(larm, [
    { kod: 'shared_table_room_failed', bordId: A, fel: new Error('trasig rad') },
    { kod: 'shared_table_outbox_failed', bordId: C, fel: new Error('mottagaren sa nej') },
  ]);
  assert.equal(korning.halsa().failed, false);
  for (const [nar, fel] of [[1_050, 1], [1_100, 2], [1_300, 3], [1_700, 4]] as const) {
    vid = nar;
    await korning.pumpa();
    assert.deepEqual([korning.halsa().utkorg[0]?.fel, korning.bordshalsa(C)], [fel, null]);
  }
  assert.equal(levererade.filter((bordId) => bordId === C).length, 4, 'ingen leverans medan bordet vilar');
  assert.equal(korda.filter((bordId) => bordId === C).length, 5);
  mottagarenFaller = false;
  vid = 2_500;
  await korning.pumpa();
  assert.deepEqual([korning.halsa().utkorg, korning.halsa().bord], [[], []]);

  const drift = stall(t, {
    koordinator: {
      async dueTicks(_, { onRoomError }) {
        await onRoomError?.(A, kodat('08006', 'databasen är borta'));
        return [];
      },
    },
  });
  await drift.korning.starta();
  await assert.rejects(drift.korning.pumpa(), /databasen är borta/);
  assert.equal(drift.korning.halsa().failed, true);
});

test('väntan på lås, satsens tid, krockar och dödlägen räknas men spärrar aldrig', async (t) => {
  let vid = 1_000;
  let trangt = 0;
  const koder = ['55P03', '57014', '40001', '40P01'];
  const forsok: string[] = [];
  const { korning, larm } = stall(t, {
    koordinator: {
      dueTicks: async () => [iTur(A, 'a1'), iTur(A, 'a2'), iTur(B, 'b')],
      async tick({ roomId, tickId }) {
        forsok.push(tickId);
        if (roomId === A && trangt < 6) throw new Error('inslaget', { cause: kodat(koder[trangt++ % 4]!) });
        return { tickId, outcome: 'superseded' };
      },
    },
    val: { klocka: { nu: () => vid }, intervallMs: 100 },
  });
  await korning.starta();
  for (let varv = 1; varv <= 6; varv++) {
    await korning.pumpa();
    vid += 1;
    assert.deepEqual([korning.halsa().trangsel, korning.halsa().bord, korning.halsa().failed], [varv, [], false]);
    assert.equal(korning.bordshalsa(A), null);
  }
  assert.equal(forsok.filter((id) => id === 'a2').length, 0, 'resten av bordet väntar till nästa varv');
  assert.equal(forsok.filter((id) => id === 'b').length, 6);
  assert.deepEqual(larm, [{ kod: 'shared_table_room_contention', bordId: A, fel: new Error('inslaget', { cause: kodat('55P03') }) }]);
  // Nästa varv försöker direkt, utan vila.
  await korning.pumpa();
  assert.deepEqual(forsok.slice(-3), ['a1', 'a2', 'b']);
});

test('riktig koordinator: ett bord som inte går att läsa hindrar inte ett annat från att börja sin runda', async (t) => {
  const andra = provversion({ gameId: ID.spel.bOppet, operatorId: ID.bolag.b });
  const lager = skapaMinneslager({ bord: [{ id: A, versioner: [provversion()] }, { id: B, versioner: [andra] }] });
  let vid = START;
  const { korning, larm, lage, satsa } = riktig(t, lager, { klocka: { nu: () => vid } });
  await korning.starta();
  await satsa(A, SPELARE.ett);
  await satsa(B, SPELARE.tva);
  vid = Math.max((await lage(A, SPELARE.ett)).deadline!, (await lage(B, SPELARE.tva)).deadline!);
  const las = lager.read.room;
  lager.read.room = async (bordId) => {
    if (bordId === B) throw new Error('trasig rad');
    return las(bordId);
  };
  await korning.pumpa();
  lager.read.room = las;
  assert.equal((await lage(A, SPELARE.ett)).phase, 'round');
  assert.equal((await lage(B, SPELARE.tva)).phase, 'bets');
  assert.equal(korning.halsa().failed, false);
  assert.deepEqual(korning.halsa().bord.map(({ bordId }) => bordId), [B]);
  assert.deepEqual(larm, [{ kod: 'shared_table_room_failed', bordId: B, fel: new Error('trasig rad') }]);
  vid += 250;
  await korning.pumpa();
  assert.equal((await lage(B, SPELARE.tva)).phase, 'round');
  assert.deepEqual(korning.halsa().bord, []);
});

test('trängsel räknas varje gång men larmas högst en gång per bord och tio sekunder', async (t) => {
  let vid = 1_000;
  const { korning, larm } = stall(t, {
    koordinator: { dueTicks: async () => [iTur(A), iTur(B)], tick: () => Promise.reject(kodat('55P03')) },
    val: { klocka: { nu: () => vid } },
  });
  await korning.starta();
  for (; vid <= 10_000; vid += 1_000) await korning.pumpa();
  assert.equal(korning.halsa().trangsel, 20);
  const bada = [A, B].map((bordId) => ({ kod: 'shared_table_room_contention', bordId, fel: kodat('55P03') }));
  assert.deepEqual(larm, bada);
  assert.equal(vid, 11_000);
  await korning.pumpa();
  assert.deepEqual(larm, [...bada, ...bada]);
});

test('varje varv lämnar bordens versioner efter sina egna händelser och leveranser, och ett fel där ändrar inget', async (t) => {
  const observerat: Observation[] = [];
  const ordning: string[] = [];
  let trasig: 'nej' | 'kastar' | 'avvisar' = 'nej';
  const { korning, larm } = stall(t, {
    koordinator: {
      async dueTicks(_, { observeRoom }) {
        observeRoom?.(A, { version: 4, presentationVer: 2, spelversion: 3 });
        observeRoom?.(B, { version: 9, presentationVer: 9, spelversion: 1 });
        return [iTur(A)];
      },
      async tick({ tickId }) {
        ordning.push('händelsen');
        return { tickId, outcome: 'superseded' };
      },
      async deliverOutbox() {
        ordning.push('leverans');
        return { delivered: 0, superseded: 0, failed: 0 };
      },
    },
    val: {
      vidObservation: (h) => {
        ordning.push('observation');
        if (trasig === 'kastar') throw new Error('kanalen är nere');
        if (trasig === 'avvisar') return Promise.reject(new Error('kanalen är nere')) as never;
        assert.ok(Object.isFrozen(h));
        observerat.push(h);
      },
    },
  });
  await korning.starta();
  await korning.pumpa();
  assert.deepEqual(observerat, [
    { bordId: A, version: 4, presentationVer: 2, spelversion: 3 }, { bordId: B, version: 9, presentationVer: 9, spelversion: 1 },
  ]);
  const varv = ['händelsen', 'leverans', 'observation', 'observation'];
  assert.deepEqual(ordning.splice(0), varv);
  for (trasig of ['kastar', 'avvisar'] as const) {
    await korning.pumpa();
    assert.deepEqual(ordning.splice(0), varv);
  }
  await andas();
  assert.deepEqual([korning.halsa().failed, larm], [false, []]);
});
