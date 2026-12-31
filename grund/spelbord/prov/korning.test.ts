// Körningen med en påhittad koordinator: felklasserna, vilan, väckningen och stoppet. Fallen ur den gamla koden och de med
// den riktiga koordinatorn ligger i spel/blackjack/prov/korning.test.ts.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { type TestContext, test } from 'node:test';
import { type Databaspool, Lagringsfel, transaktion } from '@scout/grund-databas';
import { PubliceringsFel } from '@scout/grund-publicering';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { arDriftfel, arTrangsel } from '../felklass.ts';
import { skapaBordskorning } from '../korning.ts';
import type { Bordslager, Klockhandelse, Koordinator, Korningskod } from '../typer.ts';

const { oppet: A, bOppet: B, pausat: C, borttaget: D } = ID.bord;
const SPELARE = ID.spelare.a1;
const START = 100_000;

const kodat = (code: string): Error => Object.assign(new Error(`fel ${code}`), { code });
const handelse = (roomId: string): Klockhandelse => ({ tickId: `${roomId}:prov`, kind: 'window.close', roomId, scheduledAt: START });
const andas = (): Promise<void> => new Promise((klar) => setImmediate(klar));

type Timer = { gor: () => void; ms: number };
type Val = Omit<Partial<Parameters<typeof skapaBordskorning>[0]>, 'skapaKoordinator'>;
/** pool och lager finns inte: en körning med en påhittad koordinator får aldrig röra dem. */
function rigg(t: TestContext, koordinator: Partial<Koordinator> = {}, val: Val = {}) {
  const timrar = new Map<number, Timer>();
  const larm: [Korningskod, string | null][] = [];
  const larmfel: unknown[] = [];
  let nummer = 0;
  const r = {
    vid: START,
    larm,
    /** Felet i varje larm, i samma ordning som larm. */
    larmfel,
    timrar,
    vantan: (): number | undefined => [...timrar.values()][0]?.ms,
    async fyr(): Promise<void> {
      assert.equal(timrar.size, 1, 'precis en timer');
      const { gor } = [...timrar.values()][0]!;
      timrar.clear();
      gor();
      await andas();
    },
    korning: skapaBordskorning(
      {
        pool: {} as Databaspool,
        klocka: { nu: (): number => r.vid },
        slump: deterministicRandom('körningen'),
        behorig: async () => true,
        skapaKoordinator: () => ({
          command: async () => ({ result: null, replay: false, snapshot: null }),
          tick: async ({ tickId }) => ({ tickId, outcome: 'superseded' }),
          dueTicks: async () => [],
          snapshot: async () => null,
          seen: async () => {},
          deliverOutbox: async () => ({ delivered: 0, superseded: 0, failed: 0 }),
          ...koordinator,
        }),
        oversatt: () => null,
        harLyssnare: () => false,
        vidFel: ({ kod, bordId, fel }) => {
          larm.push([kod, bordId]);
          larmfel.push(fel);
        },
        ...val,
      },
      {
        store: {} as Bordslager,
        provaSchema: async () => {},
        setTimer: (gor, ms) => {
          timrar.set(++nummer, { gor, ms });
          return nummer;
        },
        clearTimer: (id) => timrar.delete(id as number),
      },
    ),
  };
  t.after(() => r.korning.stoppa());
  return r;
}
const skicka = (r: ReturnType<typeof rigg>, roomId: string): Promise<unknown> =>
  r.korning.kommando({ spelareId: SPELARE, authority: null }, { roomId, commandId: 'ett' });

test('felklasserna: driftfel går före trängsel, och resten hör till bordet eller utkorgen', () => {
  const samlat = new AggregateError([new Error('eget'), kodat('55P03'), kodat('ECONNRESET')]);
  const drift = [
    kodat('57P01'), kodat('42P01'), kodat('53300'), kodat('XX000'), kodat('ECONNREFUSED'), new Error('Connection terminated unexpectedly'),
    new Error('Cannot use a pool after calling end on the pool'), new Error('Client was closed and is not queryable'),
    // Poolens svarMs gick ut: svaret kom aldrig. Drivrutinen ger felet utan kod.
    new Error('Query read timeout'), new Error('inslaget', { cause: new Error('Query read timeout') }),
    new Error('inslaget', { cause: kodat('28P01') }), samlat, new Lagringsfel('saknar_schema'), new Lagringsfel('saknar_tabell'),
    new Lagringsfel('otillganglig'), new Lagringsfel('otillganglig', { orsak: kodat('08006') }),
  ];
  const trangsel = [
    kodat('55P03'), kodat('57014'), kodat('40001'), kodat('40P01'), new Error('inslaget', { cause: kodat('57014') }),
    new Lagringsfel('upptaget'), new Lagringsfel('konflikt', { orsak: kodat('40P01') }), new Lagringsfel('otillganglig', { orsak: kodat('57014') }),
  ];
  // Bordet läser sin version genom publiceringen, som bara lämnar databasens kod. Klassen är ändå densamma som direkt.
  const genom = (orsak: unknown): Error => new PubliceringsFel('lagring', { orsak });
  // Drivrutinen har ingen kod på de fem första.
  drift.push(
    ...[
      'Connection terminated unexpectedly', 'Client was closed and is not queryable', 'timeout exceeded when trying to connect',
      'Cannot use a pool after calling end on the pool', 'Query read timeout',
    ].map((text) => genom(new Error(text))),
    ...['08006', '42703', 'ECONNRESET', '57P01'].map((kod) => genom(kodat(kod))),
    new Error('inslaget', { cause: genom(undefined) }),
  );
  trangsel.push(...['55P03', '40P01', '57014'].map((kod) => genom(kodat(kod))));
  const kretsen = new Error('krets');
  kretsen.cause = kretsen;
  const bordets = [
    new Error('trasigt läge'), new TypeError('fel form'), kodat('23514'), kodat('LIMITS'), kretsen, 'text', null, undefined,
    new Lagringsfel('ogiltig_data'), new Lagringsfel('konflikt', { orsak: kodat('23505') }), new Lagringsfel('ogiltig_transaktion'),
    new Lagringsfel('otillganglig', { orsak: kodat('22003') }), new PubliceringsFel('saknas'), genom(kodat('22003')),
  ];
  for (const [vantat, felen] of [['drift', drift], ['trangsel', trangsel], ['bordets', bordets]] as const) {
    for (const fel of felen) {
      assert.equal(arDriftfel(fel) ? 'drift' : arTrangsel(fel) ? 'trangsel' : 'bordets', vantat, String(fel));
    }
  }
});

test('ett varv med alla fyra slagen: varje bord får sitt, det friska går vidare, och driftfelet fäller varvet', async (t) => {
  const korda: string[] = [];
  const r = rigg(t, {
    dueTicks: async () => [A, B, C, D].map(handelse),
    async tick({ roomId, tickId }) {
      korda.push(roomId);
      if (roomId === A) throw new Error('trasigt läge');
      if (roomId === B) throw kodat('55P03');
      if (roomId === C) throw kodat('08006');
      return { tickId, outcome: 'superseded' };
    },
    async deliverOutbox(_, val) {
      val?.onRoomError?.(D, new Error('översättaren föll'));
      return { delivered: 0, superseded: 0, failed: 1 };
    },
  });
  await r.korning.starta();
  await assert.rejects(r.korning.pumpa(), { code: '08006' });
  assert.deepEqual(korda, [A, B, C, D]);
  const vila = { fel: 1, sedan: START, nastaForsok: START + 250, sparrat: false };
  assert.deepEqual(r.korning.halsa(), {
    lage: 'running', failed: true, senastLyckad: null, senasteFel: START, varvSedan: null, trangsel: 1,
    bord: [{ bordId: A, ...vila }], utkorg: [{ bordId: D, ...vila }],
  });
  assert.deepEqual(r.larm, [
    ['shared_table_room_failed', A], ['shared_table_outbox_failed', D], ['shared_table_room_contention', B],
  ]);
  // Driftfelet når den som pumpar. I bakgrunden blir det ett larm utan bord, och klockan fortsätter.
  r.vid += 250;
  await r.fyr();
  assert.deepEqual(r.larm.at(-1), ['shared_table_system_failed', null]);
  assert.equal(r.vantan(), 250);
});

test('larmet bär felet som låg bakom, och bordets första under varvet. Hälsan och förvalet skriver aldrig ut det', async (t) => {
  const [forsta, trangt, utkorgens, lyssnarens, driften] = [
    new Error('hemligt läge'), kodat('55P03'), new Error('hemlig rad'), new Error('lyssnaren föll'), kodat('08006'),
  ];
  let trasig = false;
  const koordinator: Partial<Koordinator> = {
    async dueTicks(_, { onRoomError }) {
      if (trasig) throw driften;
      await onRoomError?.(A, forsta);
      await onRoomError?.(A, new Error('ett senare fel'));
      return [handelse(B), handelse(C)];
    },
    async tick({ roomId, tickId }, val) {
      if (roomId === B) throw trangt;
      val?.captureActors?.([SPELARE]);
      return { tickId, outcome: 'applied' };
    },
    async deliverOutbox(_, val) {
      val?.onRoomError?.(D, utkorgens);
      val?.onRoomError?.(D, new Error('ett senare fel'));
      return { delivered: 0, superseded: 0, failed: 2 };
    },
  };
  const vidCommit = (): never => {
    throw lyssnarens;
  };
  const r = rigg(t, koordinator, { vidCommit });
  await r.korning.starta();
  await r.fyr();
  trasig = true;
  await r.fyr();
  assert.deepEqual(r.larm, [
    ['shared_table_commit_observer_failed', C], ['shared_table_room_failed', A], ['shared_table_outbox_failed', D],
    ['shared_table_room_contention', B], ['shared_table_system_failed', null],
  ]);
  for (const [nr, fel] of [lyssnarens, forsta, utkorgens, trangt, driften].entries()) assert.equal(r.larmfel[nr], fel, r.larm[nr]![0]);
  assert.doesNotMatch(JSON.stringify(r.korning.halsa()), /hemlig|föll/);

  // Utan vidFel blir larmet en varning med koden och bordet, och inget mer.
  const varningar = t.mock.method(process, 'emitWarning', () => {});
  trasig = false;
  const utan = rigg(t, koordinator, { vidCommit, vidFel: undefined });
  await utan.korning.starta();
  await utan.fyr();
  assert.deepEqual(varningar.mock.calls.map((ett) => ett.arguments), [
    [`shared_table_commit_observer_failed: ${C}`], [`shared_table_room_failed: ${A}`], [`shared_table_outbox_failed: ${D}`],
    [`shared_table_room_contention: ${B}`],
  ]);
});

test('vilan fördubblas från 250 ms till 30 s, och ett spärrat bord nekar kommandon tills ett varv lyckas', async (t) => {
  let trasigt = true;
  const kommandon: unknown[] = [];
  const r = rigg(t, {
    async dueTicks(_, { onRoomError }) {
      if (trasigt) await onRoomError?.(A, new Error('trasigt läge'));
      return [];
    },
    async command(_, input) {
      kommandon.push((input as { roomId: string }).roomId);
      return { result: null, replay: true, snapshot: null };
    },
  });
  await r.korning.starta();
  const vilor: number[] = [];
  for (let fel = 1; fel <= 9; fel++) {
    await r.korning.pumpa();
    const halsa = r.korning.bordshalsa(A);
    assert.ok(halsa);
    assert.deepEqual([halsa.fel, halsa.sparrat, halsa.sedan], [fel, fel >= 3, START]);
    if (halsa.sparrat) await assert.rejects(skicka(r, A), { name: 'BordskorningsFel', kod: 'bordet_vilar' });
    else await skicka(r, A);
    vilor.push(halsa.nastaForsok - r.vid);
    // Ett varv under vilan upprepar bara det kända felet.
    r.vid = halsa.nastaForsok - 1;
    await r.korning.pumpa();
    assert.equal(r.korning.bordshalsa(A)?.fel, fel);
    r.vid = halsa.nastaForsok;
  }
  assert.deepEqual(vilor, [250, 500, 1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]);
  await skicka(r, B);
  assert.deepEqual(kommandon, [A, A, B], 'koordinatorn får aldrig se ett kommando till ett spärrat bord');
  assert.equal(r.korning.halsa().failed, false);
  assert.equal(r.larm.length, 9);

  trasigt = false;
  await r.korning.pumpa();
  assert.equal(r.korning.bordshalsa(A), null);
  await skicka(r, A);
  assert.equal(kommandon.length, 4);
});

test('ett svar som aldrig kommer är ett driftfel: bordet spärras aldrig, och klockan kommer igen när databasen svarar', async (t) => {
  let tyst = true;
  const r = rigg(t, {
    dueTicks: async () => [handelse(A)],
    async tick({ tickId }) {
      // Det som drivrutinen kastar när poolens svarMs går ut.
      if (tyst) throw new Error('Query read timeout');
      return { tickId, outcome: 'superseded' };
    },
  });
  await r.korning.starta();
  for (let nr = 0; nr < 4; nr++) {
    await assert.rejects(r.korning.pumpa(), /Query read timeout/);
    r.vid += 30_000;
  }
  const { failed, bord } = r.korning.halsa();
  assert.deepEqual([failed, bord, r.larm], [true, [], []], 'felet säger inget om bordet');
  await skicka(r, A);

  tyst = false;
  await r.korning.pumpa();
  assert.deepEqual([r.korning.halsa().failed, r.korning.halsa().senastLyckad], [false, r.vid]);
});

test('hälsan visar när varvet som pågår började: ett varv som hänger syns innan det har fallit', async (t) => {
  const svaret = Promise.withResolvers<readonly Klockhandelse[]>();
  const r = rigg(t, { dueTicks: () => svaret.promise });
  await r.korning.starta();
  assert.equal(r.korning.halsa().varvSedan, null);
  const varvet = r.korning.pumpa();
  r.vid += 60_000;
  await andas();
  const { failed, varvSedan, senastLyckad } = r.korning.halsa();
  assert.deepEqual([failed, varvSedan, senastLyckad], [false, START, null], 'varvet har varken lyckats eller fallit');
  // Den som pumpar under tiden får samma varv, inte ett nytt.
  assert.equal(r.korning.pumpa(), varvet);
  assert.equal(r.korning.halsa().varvSedan, START);

  svaret.resolve([]);
  await varvet;
  assert.deepEqual([r.korning.halsa().varvSedan, r.korning.halsa().senastLyckad], [null, START + 60_000]);

  // Också ett varv som har fallit är slut.
  const fallen = rigg(t, { dueTicks: () => Promise.reject(kodat('08006')) });
  await fallen.korning.starta();
  await assert.rejects(fallen.korning.pumpa(), { code: '08006' });
  assert.deepEqual([fallen.korning.halsa().failed, fallen.korning.halsa().varvSedan], [true, null]);
});

test('ett nytt kommando väcker klockan, men inte en upprepning eller ett nej, och en lyssnare håller den igång', async (t) => {
  let svar: 'nytt' | 'upprepat' | 'nej' = 'upprepat';
  let lyssnar: string | null = null;
  const r = rigg(
    t,
    {
      async dueTicks(_, { observeRoom, onIdle }) {
        observeRoom?.(A, { version: 1, presentationVer: 0, spelversion: 1 });
        onIdle?.(true);
        return [];
      },
      async command() {
        if (svar === 'nej') throw new Error('nej');
        return { result: 'svaret', replay: svar === 'upprepat', snapshot: 'läget' };
      },
    },
    { harLyssnare: (bordId) => bordId === lyssnar },
  );
  await r.korning.starta();
  await r.fyr();
  assert.equal(r.vantan(), 5_000);
  assert.deepEqual(await skicka(r, A), { result: 'svaret', replay: true, snapshot: 'läget' });
  svar = 'nej';
  await assert.rejects(skicka(r, A), /nej/);
  assert.equal(r.vantan(), 5_000);
  svar = 'nytt';
  await skicka(r, A);
  assert.equal(r.vantan(), 0);

  lyssnar = B; // Ett bord som inte finns i varvet.
  await r.fyr();
  assert.equal(r.vantan(), 5_000);
  lyssnar = A;
  r.korning.vack(A);
  await r.fyr();
  assert.equal(r.vantan(), 250);
});

test('ett stopp mitt i ett varv väntar in det, och tar under tiden varken emot kommandon eller nya varv', async (t) => {
  const grind = Promise.withResolvers<void>();
  const korda: string[] = [];
  let anslag = 0;
  const r = rigg(t, {
    dueTicks: async () => [handelse(A), handelse(B)],
    async tick({ roomId, tickId }) {
      if (roomId === A) await grind.promise;
      korda.push(roomId);
      return { tickId, outcome: 'superseded' };
    },
    async command() {
      anslag += 1;
      return { result: null, replay: false, snapshot: null };
    },
  });
  await assert.rejects(skicka(r, A), { kod: 'inte_igang' });
  await r.korning.starta();
  await r.fyr();
  let stoppad = false;
  const stopp = r.korning.stoppa().then(() => {
    stoppad = true;
  });
  await andas();
  assert.deepEqual([stoppad, r.korning.halsa().lage], [false, 'stopping']);
  await assert.rejects(skicka(r, A), { name: 'BordskorningsFel', kod: 'inte_igang' });
  await assert.rejects(r.korning.pumpa(), { kod: 'inte_igang' });
  await assert.rejects(r.korning.starta(), /stoppa/);
  r.korning.vack();
  grind.resolve();
  await stopp;
  assert.deepEqual(korda, [A, B], 'varvet görs klart');
  assert.deepEqual([anslag, r.timrar.size, r.korning.halsa().lage], [0, 0, 'stopped']);
});

test('ett utkorgsfel vilar bara leveransen, och en trasig rad hindrar inte nästa rad för samma bord', async (t) => {
  const provade: string[] = [];
  const r = rigg(t, {
    dueTicks: async () => [handelse(A)],
    async tick({ tickId }) {
      provade.push('klockan');
      return { tickId, outcome: 'superseded' };
    },
    async deliverOutbox(_, val) {
      for (const ver of [1, 2]) {
        if (val?.skipRoom?.(A)) continue;
        provade.push(`rad ${ver}`);
        if (ver === 1) val?.onRoomError?.(A, new Error('går inte att översätta'));
      }
      return { delivered: 1, superseded: 0, failed: 1 };
    },
  });
  await r.korning.starta();
  for (const _ of [1, 2, 3]) {
    await r.korning.pumpa();
    r.vid = r.korning.halsa().utkorg[0]!.nastaForsok;
  }
  assert.deepEqual(provade, Array.from({ length: 3 }, () => ['klockan', 'rad 1', 'rad 2']).flat());
  r.vid -= 1;
  await r.korning.pumpa();
  assert.equal(provade.at(-1), 'klockan');
  assert.deepEqual(r.korning.halsa().utkorg.map(({ fel, sparrat }) => [fel, sparrat]), [[3, false]]);
  assert.equal(r.korning.bordshalsa(A), null);
  await skicka(r, A);
});

test('ett fel i vidFel, vidCommit, vidObservation eller harLyssnare ändrar inget utfall', async (t) => {
  for (const satt of ['kastar', 'avvisar'] as const) {
    let anrop = 0;
    const trasig = (): never => {
      anrop += 1;
      if (satt === 'avvisar') return Promise.reject(new Error('lyssnaren föll')) as never;
      throw new Error('lyssnaren föll');
    };
    let korda = 0;
    const r = rigg(
      t,
      {
        async dueTicks(_, { observeRoom, onIdle }) {
          observeRoom?.(A, { version: 1, presentationVer: 0, spelversion: 1 });
          onIdle?.(true);
          return [handelse(A), handelse(B)];
        },
        async tick({ tickId }, val) {
          korda += 1;
          val?.captureActors?.([SPELARE]);
          return { tickId, outcome: 'applied' };
        },
      },
      {
        vidFel: trasig,
        vidCommit: trasig,
        vidObservation: trasig,
        harLyssnare: () => {
          throw new Error('kanalen föll');
        },
      },
    );
    await r.korning.starta();
    await r.fyr();
    assert.deepEqual([korda, anrop], [2, 5], satt);
    assert.deepEqual([r.korning.halsa().failed, r.korning.halsa().senastLyckad], [false, START]);
    assert.equal(r.vantan(), 250, 'klockan går vidare, i snabb takt');
  }
});

test('varvet och stoppet väntar på vidCommit och vidFel, för alla bord, men aldrig på vidObservation', async (t) => {
  for (const vem of ['vidCommit', 'vidFel'] as const) {
    const [grind, observerad] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    // Före riggens krok, så att ett rött prov inte hänger i stoppet.
    t.after(() => {
      grind.resolve();
      observerad.resolve();
    });
    const vantar = (): never => grind.promise as never;
    const trasig = (): never => {
      throw new Error('lyssnaren föll');
    };
    const korda: string[] = [];
    const r = rigg(
      t,
      {
        async dueTicks(_, { observeRoom }) {
          observeRoom?.(A, { version: 1, presentationVer: 0, spelversion: 1 });
          return [handelse(A), handelse(B)];
        },
        async tick({ roomId, tickId }, val) {
          korda.push(roomId);
          val?.captureActors?.([SPELARE]);
          return { tickId, outcome: 'applied' };
        },
      },
      {
        vidObservation: () => observerad.promise as never,
        ...(vem === 'vidCommit' ? { vidCommit: vantar } : { vidCommit: trasig, vidFel: vantar }),
      },
    );
    await r.korning.starta();
    await r.fyr();
    // Det andra bordet får vänta, och hälsan säger inget om det.
    const { lage, failed, senastLyckad } = r.korning.halsa();
    assert.deepEqual([korda, lage, failed, senastLyckad], [[A], 'running', false, null], vem);
    let stoppad = false;
    void r.korning.stoppa().then(() => {
      stoppad = true;
    });
    await andas();
    assert.equal(stoppad, false, vem);
    grind.resolve();
    await andas();
    assert.deepEqual([stoppad, korda, r.korning.halsa().senastLyckad], [true, [A, B], START], vem);
  }
});

test('klockan ärver aldrig sammanhanget hos den som väcker den', async (t) => {
  // transaktion() bär sin öppna transaktion på samma sätt. Ett varv som ärvde den hade fallit, och alla varv efter det.
  // harLyssnare frågas efter varvet, där nästa timer läggs.
  const pagaende = new AsyncLocalStorage<string>();
  const sedda: unknown[] = [];
  const r = rigg(
    t,
    {
      async dueTicks(_, { observeRoom, onIdle }) {
        sedda.push(['varvet', pagaende.getStore()]);
        observeRoom?.(A, { version: 1, presentationVer: 0, spelversion: 1 });
        onIdle?.(true);
        return [];
      },
    },
    {
      harLyssnare: () => {
        sedda.push(['efter', pagaende.getStore()]);
        return false;
      },
    },
  );
  await r.korning.starta();
  // Som en riktig timer: den kör i sammanhanget där den lades.
  const lagg = r.timrar.set.bind(r.timrar);
  r.timrar.set = (id: number, { gor, ms }: Timer) => lagg(id, { gor: AsyncLocalStorage.bind(gor), ms });
  pagaende.run('en transaktion', () => r.korning.vack());
  await r.fyr();
  await r.fyr();
  const varv = [['varvet', undefined], ['efter', undefined]];
  assert.deepEqual(sedda, [...varv, ...varv]);
});

test('pumpa i en yttre transaktion sparar för sig: vidCommit kommer efter händelsens egen COMMIT, och händelsen står kvar', async (t) => {
  const ordning: string[] = [];
  let klienter = 0;
  const pool = {
    async connect() {
      const nummer = ++klienter;
      return {
        async query(sql: string) {
          const command = sql.split(/[\s;]/)[0]!;
          ordning.push(`${nummer} ${command}`);
          return { rows: [], rowCount: null, command };
        },
        release() {},
      };
    },
  } as unknown as Databaspool;
  const r = rigg(
    t,
    {
      dueTicks: async () => [handelse(A)],
      tick: ({ tickId }, val) =>
        transaktion(pool, async (tx) => {
          await tx.query('INSERT');
          val?.captureActors?.([SPELARE]);
          return { tickId, outcome: 'applied' };
        }),
    },
    { vidCommit: () => void ordning.push('vidCommit') },
  );
  await r.korning.starta();
  const yttre = transaktion(pool, async () => {
    await r.korning.pumpa();
    throw new Error('den yttre föll');
  });
  await assert.rejects(yttre, /den yttre föll/);
  assert.deepEqual(ordning, ['1 BEGIN', '2 BEGIN', '2 INSERT', '2 COMMIT', 'vidCommit', '1 ROLLBACK']);
  assert.deepEqual([r.korning.halsa().failed, r.korning.halsa().senastLyckad], [false, START]);
});

test('starta kräver databasfilerna 001, 032 och 040, och installerar aldrig något', async (t) => {
  const starta = async (pool: Databaspool): Promise<void> => {
    const korning = skapaBordskorning(
      {
        pool,
        klocka: { nu: () => START },
        slump: deterministicRandom('schemat'),
        behorig: async () => true,
        skapaKoordinator: () => ({}) as Koordinator,
        oversatt: () => null,
        harLyssnare: () => false,
      },
      { store: {} as Bordslager, setTimer: () => 1, clearTimer: () => {} },
    );
    t.after(() => korning.stoppa());
    await korning.starta();
    assert.equal(korning.halsa().lage, 'running');
  };
  for (const nummer of [32, 40]) {
    const fardig = await nyPglite(t);
    await starta(fardig.som('spelserver'));
    // Raderna är fasta, så spärren tas bort i provets egen databas.
    await fardig.pool.query('ALTER TABLE ops.schema_migrations DISABLE TRIGGER USER');
    await fardig.pool.query('DELETE FROM ops.schema_migrations WHERE version = $1', [nummer]);
    await assert.rejects(starta(fardig.som('spelserver')), { kod: 'saknar_schema', message: new RegExp(`0${nummer}`) });
  }

  const tom = await nyPglite(t, { tom: true });
  await assert.rejects(starta(tom.som('spelserver')), { kod: 'saknar_schema' });
  const { rows } = await tom.pool.query("SELECT FROM pg_namespace WHERE nspname = 'ops'");
  assert.equal(rows.length, 0);
});
