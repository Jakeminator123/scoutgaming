// Klockans enhet inne i en yttre transaktion: en klient, ett commit, låsen i ordning, och ett fel fäller allt även om det
// fångas. Ett kommando nekas där.
// Bara LockSetExceeded går att ta om, och då tillbaka till sparpunkten. Studios lås är påhittat här: ingen tar båda.
// Fallen om det globala låset, det första och det sjätte, skrivs om i steg 8.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { type Databaspool, Lagringsfel, transaktion, type Tx } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { LockSetExceeded, TableError } from '../fel.ts';
import type { Bordslager, Klockenhet } from '../typer.ts';
import { BORD, borjaRunda, lagret, rigga, SPELARE, uuid } from './hjalp.ts';

const ANNAT = ID.bord.bOppet;
const TREDJE = ID.bord.pausat;
const ANNAN = ID.spelare.a2;
const PLAN = { rooms: [ANNAT, BORD], players: [ANNAN, SPELARE] };
const BADA = { globalaLas: ['spel', 'studio'] as const };
const RUNDA = { rundaId: uuid(10), skoId: uuid(20), vid: Date.now(), namnrymd: 'tick' as const };

type Fel = {
  commit?: Error;
  /** Databasen svarar ROLLBACK på COMMIT, utan fel. */
  commitBlevRollback?: boolean;
  sparpunkt?: Error;
  /** Väntar efter att databasen har sparat men innan svaret når koden. */
  grind?: { sparat: PromiseWithResolvers<void>; vidare: PromiseWithResolvers<void> };
};
type Inspelad = Databaspool & { anrop: { klient: number; sql: string; varden: readonly unknown[] }[]; slappta: boolean[] };

/** En riktig databas bakom en klient som spelar in varje sats och kan fallera där en riktig anslutning gör det. */
function inspelad(pool: Databaspool, fel: Fel = {}): Inspelad {
  const anrop: Inspelad['anrop'] = [];
  const slappta: boolean[] = [];
  return {
    anrop,
    slappta,
    query: () => assert.fail('ingen fråga får gå vid sidan av transaktionen'),
    async connect() {
      const klient = await pool.connect();
      const nr = slappta.push(false);
      return {
        async query(sql, varden = []) {
          anrop.push({ klient: nr, sql, varden });
          if (sql === 'COMMIT' && fel.commit) throw fel.commit;
          if (sql === 'COMMIT' && fel.commitBlevRollback) return klient.query('ROLLBACK');
          if (sql.startsWith('ROLLBACK TO') && fel.sparpunkt) throw fel.sparpunkt;
          const svar = await klient.query(sql, varden);
          if (sql === 'COMMIT' && fel.grind) {
            fel.grind.sparat.resolve();
            await fel.grind.vidare.promise;
          }
          return svar as never;
        },
        release() {
          assert.equal(slappta[nr - 1], false, 'klienten lämnas tillbaka en gång');
          slappta[nr - 1] = true;
          klient.release();
        },
      };
    },
    async end() {},
  };
}

type Stall = {
  pool: Inspelad;
  lager: Bordslager;
  /** Samma runda som klockans händelse och som ett kommando. */
  runda(): Promise<void>;
  kommando(): Promise<void>;
  sparat(): Promise<{ versioner: number; rader: number }>;
};
/** Provbasen delas av varven i ett prov. Varje varv har en egen inspelning. */
async function bas(t: TestContext): Promise<(fel?: Fel) => Stall> {
  const { admin, som } = await rigga(t);
  return (fel) => {
    const pool = inspelad(som('spelserver'), fel);
    const lager = lagret(pool);
    return {
      pool,
      lager,
      runda: () => lager.runLocked(PLAN, 'klocka', (enhet) => borjaRunda(enhet, RUNDA)),
      kommando: () => lager.runLocked(PLAN, 'kommando', async (enhet) => {
        await enhet.behorighet({ spelareId: SPELARE, bordId: BORD, commandId: uuid(1), authority: null, lockedPlayers: PLAN.players });
        await borjaRunda(enhet, { ...RUNDA, namnrymd: 'command' });
      }),
      async sparat() {
        const { rows } = await admin.query<{ versioner: number; rader: number }>(
          `SELECT (SELECT sum(version) FROM play.tables)::int AS versioner,
             (SELECT count(*) FROM play.table_audit) + (SELECT count(*) FROM play.ledger WHERE kind <> 'start_credit') AS rader`,
        );
        return rows[0]!;
      },
    };
  };
}
const INGET = { versioner: 0, rader: 0 };
const satser = (pool: Inspelad): string[] => pool.anrop.map(({ sql }) => sql);
const antal = (pool: Inspelad, monster: RegExp): number => satser(pool).filter((sql) => monster.test(sql)).length;
const sista = (pool: Inspelad): string | undefined => satser(pool).at(-1);
const kod = (vad: Lagringsfel['kod']) => (fel: unknown): boolean => fel instanceof Lagringsfel && fel.kod === vad;
const tyst = async (gor: () => Promise<unknown>): Promise<void> => void (await gor().catch(() => {}));

test('en yttre transaktion har en klient och ett commit, och låsen tas en gång: globala, bord, spelare och kedjan', async (t) => {
  const { pool, lager, runda, sparat } = (await bas(t))();
  const svar = await transaktion(
    pool,
    async (tx) => {
      await runda();
      const { rows } = await tx.query<{ antal: number }>('SELECT count(*) AS antal FROM play.table_audit');
      // En del av låsen räcker för enheten efteråt.
      const fas = await lager.runLocked({ rooms: [BORD], players: [] }, 'klocka', async (enhet) => (await enhet.rooms.read(BORD))?.fas);
      return { fas, rader: rows[0]!.antal };
    },
    BADA,
  );
  assert.deepEqual(svar, { fas: 'running', rader: 1 });
  assert.deepEqual(await sparat(), { versioner: 1, rader: 2 });
  assert.deepEqual(pool.slappta, [true]);
  assert.deepEqual([antal(pool, /^BEGIN/), antal(pool, /^COMMIT$/)], [1, 1]);
  const las = pool.anrop.filter(({ sql }) => /advisory_xact_lock|FOR NO KEY UPDATE/.test(sql));
  assert.match(las[0]!.sql, /^BEGIN.*lock\(1129467984\).*lock\(1129467985\)$/);
  assert.match(las[1]!.sql, /play\.tables .*ORDER BY t\.id FOR NO KEY UPDATE/);
  assert.match(las[2]!.sql, /play\.players .*ORDER BY p\.id FOR NO KEY UPDATE/);
  assert.equal(las[3]!.sql, 'SELECT pg_advisory_xact_lock(3, 0)');
  // Planen kom i omvänd ordning.
  assert.deepEqual(las.slice(1).map(({ varden }) => varden), [[[BORD, ANNAT]], [[SPELARE, ANNAN]], []]);
});

test('ett nej från bordet och ett fel i svaret når fram som de var, och bordets ändringar rullas tillbaka', async (t) => {
  const ny = await bas(t);
  for (const fel of [new TableError('STALE_COMMAND', 'för gammalt'), new TypeError('svaret går inte att bygga')]) {
    const { pool, runda, sparat } = ny();
    await assert.rejects(
      transaktion(pool, async () => {
        await runda();
        throw fel;
      }, BADA),
      (kastat) => kastat === fel,
    );
    assert.deepEqual(await sparat(), INGET);
    assert.equal(sista(pool), 'ROLLBACK');
    assert.equal(pool.slappta.length, 1);
  }
});

test('ett fel som fångas fäller ändå hela den yttre transaktionen', async (t) => {
  const ny = await bas(t);
  const fall: ((s: Stall, tx: Tx) => Promise<unknown>)[] = [
    (_s, tx) => tx.query('SELECT finns_inte FROM play.tables'),
    (_s, tx) => tx.query('SELECT password_hash FROM identity.accounts'),
    ({ pool }) => transaktion(pool, async () => assert.fail('kastar själv')),
    (_s, tx) => tx.query('COMMIT'),
    ({ lager }) => lager.runLocked({ rooms: [BORD], players: [uuid(98)] }, 'klocka', async () => {}),
    ({ lager }) => lager.runLocked({ rooms: [], players: [null as never] }, 'klocka', async () => {}),
    ({ lager }) => lager.runLocked(PLAN, 'klocka', async (enhet) => void (await enhet.rooms.write(BORD, { fas: 'running' } as never))),
  ];
  for (const gor of fall) {
    const stall = ny();
    await assert.rejects(
      transaktion(stall.pool, async (tx) => {
        await stall.runda();
        await tyst(() => gor(stall, tx));
      }, BADA),
      Error,
      String(gor),
    );
    assert.deepEqual(await stall.sparat(), INGET, String(gor));
    assert.equal(sista(stall.pool), 'ROLLBACK', String(gor));
  }
});

test('en sparpunkt som inte går att rulla tillbaka är ett driftfel, inte ett nytt försök', async (t) => {
  const sparpunkt = Object.assign(new Error('anslutningen bröts'), { code: '08006' });
  const { pool, lager, sparat } = (await bas(t))({ sparpunkt });
  await assert.rejects(
    transaktion(pool, () => lager.runLocked(PLAN, 'klocka', async () => {
      throw new LockSetExceeded({ rooms: [TREDJE] });
    }), BADA),
    (kastat) => kastat === sparpunkt,
  );
  assert.equal(sista(pool), 'ROLLBACK');
  assert.deepEqual([pool.slappta, await sparat()], [[true], INGET]);
});

test('en annan pool ger aldrig en andra transaktion bredvid', async (t) => {
  const ny = await bas(t);
  const [har, annan] = [ny(), ny()];
  await assert.rejects(
    transaktion(har.pool, async () => {
      await har.runda();
      await tyst(() => annan.lager.runLocked(PLAN, 'klocka', async () => assert.fail('ska inte nås')));
    }, BADA),
    kod('ogiltig_transaktion'),
  );
  assert.deepEqual([har.pool.slappta.length, annan.pool.slappta.length, sista(har.pool)], [1, 0, 'ROLLBACK']);
  assert.deepEqual(await har.sparat(), INGET);
});

test('det globala låset, skrivrätten och låsplanen går inte att utöka inne i en transaktion', async (t) => {
  const ny = await bas(t);
  for (const val of [{}, { globalaLas: ['studio'] as const }, { lage: 'las' as const }]) {
    const { pool, lager } = ny();
    await assert.rejects(
      transaktion(pool, () => tyst(() => lager.runLocked(PLAN, 'klocka', async () => assert.fail('ska inte nås'))), val),
      kod('laseskalering'),
    );
    assert.deepEqual([pool.slappta, sista(pool)], [[true], 'ROLLBACK']);
  }
  for (const storre of [{ ...PLAN, rooms: [TREDJE] }, { ...PLAN, players: [...PLAN.players, ID.spelare.scout1] }]) {
    const { pool, lager, runda, sparat } = ny();
    await assert.rejects(
      transaktion(pool, async () => {
        await runda();
        await tyst(() => lager.runLocked(storre, 'klocka', async () => assert.fail('ska inte nås')));
      }, BADA),
      kod('laseskalering'),
    );
    assert.deepEqual(await sparat(), INGET);
  }
});

test('en enhet får varken en ny enhet eller ett globalt lås till inne i sig', async (t) => {
  const ny = await bas(t);
  for (const inre of [
    ({ pool }: Stall) => transaktion(pool, async () => {}, BADA),
    ({ lager }: Stall) => lager.runLocked(PLAN, 'klocka', async () => {}),
  ]) {
    const stall = ny();
    await assert.rejects(stall.lager.runLocked(PLAN, 'klocka', () => tyst(() => inre(stall))), kod('laseskalering'), String(inre));
    assert.deepEqual([stall.pool.slappta, sista(stall.pool)], [[true], 'ROLLBACK']);
  }
});

test('ett kommando i en yttre transaktion nekas innan något lås tas, och felet fäller det yttre även om det fångas', async (t) => {
  const ny = await bas(t);
  const fall: ((s: Stall, nekat: () => Promise<void>) => Promise<unknown>)[] = [
    ({ pool }, nekat) => transaktion(pool, nekat, BADA),
    // Också när en enhet före har tagit alla lås som kommandot vill ha.
    ({ pool, runda }, nekat) => transaktion(pool, async () => {
      await runda();
      await nekat();
    }, BADA),
    ({ lager }, nekat) => lager.runLocked(PLAN, 'klocka', nekat),
  ];
  for (const gor of fall) {
    const stall = ny();
    let fore = 0;
    const nekat = (): Promise<void> => {
      fore = stall.pool.anrop.length;
      return tyst(stall.kommando);
    };
    await assert.rejects(gor(stall, nekat), /Ett kommando körs aldrig i en yttre transaktion/, String(gor));
    // Varken sparpunkt, lås eller behörighet.
    assert.deepEqual(satser(stall.pool).slice(fore), ['ROLLBACK'], String(gor));
    assert.deepEqual([await stall.sparat(), stall.pool.slappta], [INGET, [true]], String(gor));
  }
});

test('räcker inte låsen rullas enheten tillbaka till sin sparpunkt, och nästa tar låsen på nytt med samma klient', async (t) => {
  const { pool, lager, runda, sparat } = (await bas(t))();
  await transaktion(pool, async () => {
    await assert.rejects(
      lager.runLocked(PLAN, 'klocka', async (enhet) => {
        await borjaRunda(enhet, { ...RUNDA, rundaId: uuid(11), skoId: uuid(21) });
        await enhet.rooms.read(TREDJE);
      }),
      (fel) => fel instanceof LockSetExceeded && fel.need.rooms?.[0] === TREDJE,
    );
    await runda();
  }, BADA);
  // Bara den andra rundan finns: en rad i kedjan och en dragning.
  assert.deepEqual(await sparat(), { versioner: 1, rader: 2 });
  assert.equal(pool.slappta.length, 1);
  assert.equal(antal(pool, /^ROLLBACK TO/), 1);
  assert.deepEqual([antal(pool, /play\.tables .*FOR NO KEY UPDATE/), antal(pool, /lock\(3, 0\)/)], [2, 2]);
});

test('det som smiter ut ur en enhet eller en transaktion når varken klienten eller en ny', async (t) => {
  const { pool, lager } = (await bas(t))();
  const slut = Promise.withResolvers<void>();
  let senare: Promise<unknown[]> | undefined;
  await transaktion(pool, async (tx) => {
    const { enhet } = await lager.runLocked(PLAN, 'klocka', async (inne) => ({ enhet: inne }));
    senare = slut.promise.then(() =>
      Promise.all(
        [tx.query('SELECT 1'), enhet.versioner.aktuell(BORD), lager.runLocked(PLAN, 'klocka', async () => {})].map((lofte) =>
          lofte.then(() => null, (fel: unknown) => fel),
        ),
      ),
    );
  }, BADA);
  const fore = pool.anrop.length;
  slut.resolve();
  const [fraga, port, enhet] = (await senare)!;
  assert.ok(kod('ogiltig_transaktion')(fraga));
  assert.match(String(port), /Enheten är stängd/);
  assert.ok(kod('ogiltig_transaktion')(enhet));
  assert.deepEqual([pool.anrop.length, pool.slappta], [fore, [true]]);
});

test('ett commit som faller ger aldrig ett lyckat svar', async (t) => {
  const ny = await bas(t);
  const commit = new Error('commit föll');
  for (const [fel, vantat] of [[{ commit }, (kastat: unknown) => kastat === commit], [{ commitBlevRollback: true }, kod('ogiltig_transaktion')]] as const) {
    for (const yttre of [true, false]) {
      const { pool, runda, kommando, sparat } = ny(fel);
      await assert.rejects(yttre ? transaktion(pool, runda, BADA) : kommando(), vantat);
      assert.deepEqual([await sparat(), pool.slappta], [INGET, [true]]);
    }
  }
});

test('utan en yttre transaktion har varje enhet sin egen, och ingen sparpunkt tas', async (t) => {
  const { pool, lager, kommando } = (await bas(t))();
  await kommando();
  await Promise.all([1, 2].map(() => lager.runLocked(PLAN, 'klocka', async (enhet) => enhet.rooms.read(BORD))));
  assert.deepEqual(pool.slappta, [true, true, true]);
  assert.equal(antal(pool, /^COMMIT$/), 3);
  // Behörigheten får inte prövas efter en sparpunkt, så ett kommando har aldrig någon före.
  assert.equal(antal(pool, /SAVEPOINT/), 0);
});

test('en vanlig transaktion kan inte bli en med globala lås', async (t) => {
  const { pool } = (await bas(t))();
  await assert.rejects(transaktion(pool, () => tyst(() => transaktion(pool, async () => {}, BADA))), kod('laseskalering'));
  assert.deepEqual([pool.slappta, sista(pool)], [[true], 'ROLLBACK']);
});

test('medan databasen sparar är transaktionen och enheten redan stängda', async (t) => {
  const grind = { sparat: Promise.withResolvers<void>(), vidare: Promise.withResolvers<void>() };
  const { pool, lager } = (await bas(t))({ grind });
  let smitare: Promise<unknown[]> | undefined;
  const pagar = transaktion(pool, async (tx) => {
    const enheten = await lager.runLocked(PLAN, 'klocka', async (enhet) => ({ enhet }));
    smitare = grind.sparat.promise.then(() =>
      Promise.all([tx.query('SELECT 1'), enheten.enhet.rooms.read(BORD)].map((lofte) => lofte.catch((fel: unknown) => fel))),
    );
  }, BADA);
  await grind.sparat.promise;
  try {
    const [fraga, port] = (await smitare) as [unknown, unknown];
    assert.ok(kod('ogiltig_transaktion')(fraga));
    assert.match(String(port), /Enheten är stängd/);
    assert.deepEqual([pool.slappta, sista(pool)], [[false], 'COMMIT']);
  } finally {
    grind.vidare.resolve();
  }
  await pagar;
});

test('en port från ett försök som rullades tillbaka kan inte skriva efter ett lyckat, och försöket fäller allt', async (t) => {
  const { pool, lager, runda, sparat } = (await bas(t))();
  let gammal: Klockenhet | undefined;
  await assert.rejects(
    transaktion(pool, async () => {
      await tyst(() => lager.runLocked(PLAN, 'klocka', async (enhet) => {
        gammal = enhet;
        throw new LockSetExceeded({ rooms: [TREDJE] });
      }));
      await runda();
      await tyst(() => gammal!.outbox.put({ roomId: BORD, auditSeq: 1, talkId: 'lacker', ver: 1, payload: {} }));
    }, BADA),
    kod('ogiltig_transaktion'),
  );
  assert.ok(!pool.anrop.some(({ varden }) => JSON.stringify(varden).includes('lacker')));
  assert.deepEqual(await sparat(), INGET);
});
