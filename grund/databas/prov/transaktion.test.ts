import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { setImmediate as steg, setTimeout as vanta } from 'node:timers/promises';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { saktDatabasfel } from '../fel.ts';
import { pagar, SPELGRANSER, STUDIOGRANSER, transaktion } from '../transaktion.ts';
import type { Databaspool, Fragare, Klient, Las, Rad, Transaktionsval, Tx } from '../typer.ts';

const ogiltig = { name: 'Lagringsfel', kod: 'ogiltig_transaktion' };
const eskalering = { name: 'Lagringsfel', kod: 'laseskalering' };

/** Skriver ned vad som når databasen. Frågorna körs på riktigt. foreCommit körs innan COMMIT skickas vidare. */
function avlyssna(pool: Databaspool, foreCommit?: () => Promise<void>): { pool: Databaspool; satser: string[]; anslutningar: () => number } {
  const satser: string[] = [];
  let anslutningar = 0;
  return {
    satser,
    anslutningar: () => anslutningar,
    pool: {
      query: () => Promise.reject(new Error('ingen fråga får gå förbi transaktionen')),
      async connect(): Promise<Klient> {
        anslutningar += 1;
        const klient = await pool.connect();
        return {
          async query<R extends Rad>(sql: string, varden?: readonly unknown[]) {
            satser.push(sql);
            if (sql === 'COMMIT') await foreCommit?.();
            return klient.query<R>(sql, varden);
          },
          release(kasta) {
            satser.push(kasta ? 'kastad' : 'tillbaka');
            klient.release(kasta);
          },
        };
      },
      end: () => pool.end(),
    },
  };
}

/** PGlite med en tom tabell. rader() läser det som faktiskt blev sparat. */
async function bord(t: TestContext, foreCommit?: () => Promise<void>) {
  const { pool } = await nyPglite(t, { tom: true });
  await pool.query('CREATE SCHEMA prov; CREATE TABLE prov.rad (n integer PRIMARY KEY, text text)');
  const rader = async (): Promise<unknown[]> => (await pool.query('SELECT n FROM prov.rad ORDER BY n')).rows.map((rad) => rad.n);
  return { ...avlyssna(pool, foreCommit), rader };
}
const satt = (tx: Fragare, n: number) => tx.query('INSERT INTO prov.rad (n) VALUES ($1)', [n]);

test('värden binds och blir aldrig SQL, och bara transaktionen styr sin start och sitt slut', async (t) => {
  const { pool, rader, satser } = await bord(t);
  const text = "a'?b'); DELETE FROM prov.rad; --";
  const svar = await transaktion(pool, async (tx) => {
    await tx.query('INSERT INTO prov.rad (n, text) VALUES ($1, $2)', [1, text]);
    return (await tx.query("SELECT '?' AS tecken, text FROM prov.rad WHERE n = $1", [1])).rows;
  });
  assert.deepEqual(svar, [{ tecken: '?', text }]);

  for (const sats of [
    'BEGIN',
    'start transaction',
    ' commit',
    'END',
    'ROLLBACK',
    'rollback and chain',
    'ABORT',
    "PREPARE TRANSACTION 'x'",
    '-- slut\nCOMMIT',
    '/* slut */ COMMIT;',
    // Utan värden får en text ha flera satser. Styrsatsen kan stå i vilken som helst av dem.
    'SELECT 1; COMMIT',
    '; COMMIT',
    'SELECT 1; ROLLBACK',
    'INSERT INTO prov.rad (n) VALUES (3); COMMIT',
    'INSERT INTO prov.rad (n) VALUES (3); /* slut */ end; SELECT 1',
    // PostgreSQL läser alla de här som en styrsats: vid CR, efter en nästlad kommentar och efter en text eller ett namn.
    '-- slut\rCOMMIT',
    'SELECT 1 /* a /* b */ c */; COMMIT',
    "SELECT 1 /* /* */ ' */; COMMIT; -- '",
    'SELECT 1 AS a$$; COMMIT; SELECT 1 AS b$$',
    "SELECT ''''; COMMIT; SELECT ''",
    "SELECT '\\'; COMMIT; SELECT ''",
  ]) {
    satser.length = 0;
    await assert.rejects(
      transaktion(pool, async (tx) => {
        await satt(tx, 2);
        await tx.query(sats).catch(() => {});
      }),
      ogiltig,
      sats,
    );
    assert.deepEqual(satser.slice(2), ['ROLLBACK', 'tillbaka'], `${sats} når aldrig databasen`);
  }
  assert.deepEqual(await rader(), [1]);
});

test('ett styrord i en text, en kommentar, ett namn eller en funktion är ingen styrsats', async (t) => {
  const { pool, rader } = await bord(t);
  await transaktion(pool, async (tx) => {
    await satt(tx, 1);
    for (const sats of [
      "SELECT 'a; COMMIT' AS a, $$; COMMIT;$$ AS b, $x$ $$; ROLLBACK $x$ AS c",
      "SELECT E'\\'; COMMIT; --' AS a, 'it''s; COMMIT' AS b",
      'SELECT 1 AS "a; COMMIT" -- ; COMMIT\n /* ; COMMIT */',
      'SELECT CASE WHEN true THEN 1 END; SELECT 1 AS commit;',
      'DO $$ BEGIN PERFORM 1; END; $$;',
      'SAVEPOINT a; ROLLBACK WORK TO a; RELEASE a',
    ]) {
      await tx.query(sats);
    }
    await satt(tx, 2);
  });
  assert.deepEqual(await rader(), [1, 2]);
});

test('avslutar en fråga ändå transaktionen fälls den direkt, och nästa fråga körs inte utanför den', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const [lasare, riktig] = [db.som('migrator'), db.som('migrator')];
  await lasare.query('CREATE SCHEMA prov; CREATE TABLE prov.rad (n integer PRIMARY KEY)');
  // Klienten lägger till en styrsats som spärren aldrig såg.
  const pool: Databaspool = {
    query: () => Promise.reject(new Error('används inte')),
    end: () => Promise.resolve(),
    async connect() {
      const klient = await riktig.connect();
      const fraga = klient.query.bind(klient);
      klient.query = <R extends Rad>(sql: string, varden?: readonly unknown[]) =>
        fraga<R>(sql === 'SELECT 1' ? 'SELECT 1; COMMIT' : sql, varden);
      return klient;
    },
  };
  await assert.rejects(
    transaktion(pool, async (tx) => {
      await satt(tx, 1);
      await tx.query('SELECT 1').catch(() => {});
      await satt(tx, 2).catch(() => {});
    }),
    ogiltig,
  );
  assert.deepEqual((await lasare.query('SELECT n FROM prov.rad')).rows, [{ n: 1 }]);
});

test('tx säger hur transaktionen öppnades, också i nästlat arbete', async (t) => {
  const { pool } = await bord(t);
  const lage = async (tx: Tx) => tx.lage;
  const las: Transaktionsval = { lage: 'las' };
  assert.equal(await transaktion(pool, lage), 'skriv');
  assert.equal(await transaktion(pool, lage, { lage: 'skriv' }), 'skriv');
  assert.equal(await transaktion(pool, lage, las), 'las');
  assert.equal(await transaktion(pool, () => transaktion(pool, lage, las), las), 'las');
  // En nästlad 'las' är ingen ögonblicksbild, och den som frågar tx ska inte tro det.
  assert.equal(await transaktion(pool, () => transaktion(pool, lage, las)), 'skriv');
  await transaktion(pool, async (tx) => assert.ok(Object.isFrozen(tx)));
});

test('en pool eller en klient går inte att skicka där en transaktion krävs', async (t) => {
  const { pool } = await bord(t);
  const tarLas = async (tx: Tx) => tx.lage;
  const laser = async (las: Las) => (await las.query('SELECT 1 AS n')).rows;
  const klient = await pool.connect();
  // Det är typkontrollen som nekar. Raderna faller i npm run typer om Tx blir ett annat namn på Fragare.
  // @ts-expect-error en pool är ingen transaktion
  assert.equal(await tarLas(pool), undefined);
  // @ts-expect-error en klient är ingen transaktion
  assert.equal(await tarLas(klient), undefined);
  // En läsning tar däremot allt som går att fråga.
  assert.deepEqual(await laser(klient), [{ n: 1 }]);
  klient.release();
  assert.deepEqual(await transaktion(pool, laser), [{ n: 1 }]);
});

test('nästlat arbete delar klient, och ett fel rullar tillbaka allt', async (t) => {
  const { pool, satser, rader, anslutningar } = await bord(t);
  const inre = () => transaktion(pool, (tx) => satt(tx, 2));
  await transaktion(pool, async (tx) => {
    await satt(tx, 1);
    await inre();
  });
  assert.deepEqual(await rader(), [1, 2]);
  assert.equal(anslutningar(), 1);
  assert.equal(satser.filter((sats) => sats.startsWith('BEGIN')).length, 1);
  assert.deepEqual(satser.slice(-2), ['COMMIT', 'tillbaka']);

  satser.length = 0;
  const felet = new Error('fel i det yttre');
  await assert.rejects(
    transaktion(pool, async (tx) => {
      await tx.query('DELETE FROM prov.rad');
      await inre();
      throw felet;
    }),
    (fel) => fel === felet,
  );
  assert.deepEqual(await rader(), [1, 2]);
  assert.deepEqual(satser.slice(-2), ['ROLLBACK', 'tillbaka']);
  assert.equal(satser.filter((sats) => sats.startsWith('BEGIN')).length, 1);
});

test('ett nästlat fel som fångas rullar ändå tillbaka allt, och originalfelet når anroparen', async (t) => {
  const { pool, satser, rader } = await bord(t);
  const felet = new Error('fel i det nästlade');
  const nekat = (): Promise<never> =>
    transaktion(pool, async (tx) => {
      await satt(tx, 2);
      throw felet;
    });
  await assert.rejects(
    transaktion(pool, async (tx) => {
      await satt(tx, 1);
      await nekat().catch(() => {});
    }),
    (fel) => fel === felet,
  );
  // Efter felet går inget mer till databasen, och mer nästlat arbete startar inte.
  await assert.rejects(
    transaktion(pool, async (tx) => {
      await nekat().catch(() => {});
      await assert.rejects(satt(tx, 3), (fel) => fel === felet);
      await transaktion(pool, () => assert.fail('får inte köras')).catch(() => {});
    }),
    (fel) => fel === felet,
  );
  assert.ok(!satser.includes('COMMIT'));
  assert.deepEqual(await rader(), []);
});

test('ett fel ur databasen som fångas rullar tillbaka allt, och felet är databasens eget', async (t) => {
  const { pool, rader } = await bord(t);
  await assert.rejects(
    transaktion(pool, async (tx) => {
      await satt(tx, 1);
      await satt(tx, 1).catch(() => {});
    }),
    (fel) => {
      assert.equal((fel as { code?: unknown }).code, '23505');
      assert.equal(saktDatabasfel(fel).kod, 'konflikt');
      assert.equal(saktDatabasfel(fel).regel, 'rad_pkey');
      return true;
    },
  );
  assert.deepEqual(await rader(), []);
});

test('en annan pool inne i transaktionen nekas och fäller den', async (t) => {
  const { pool, rader } = await bord(t);
  const annan = avlyssna(pool);
  await assert.rejects(
    transaktion(pool, async (tx) => {
      await satt(tx, 1);
      await transaktion(annan.pool, () => assert.fail('får inte köras')).catch(() => {});
    }),
    ogiltig,
  );
  assert.equal(annan.anslutningar(), 0);
  assert.deepEqual(await rader(), []);
});

test('pagar är sant bara i arbetet, också nästlat, i en ögonblicksbild och efter en väntan', async (t) => {
  const { pool, satser } = await bord(t);
  assert.equal(pagar(pool), false);
  const lofte = transaktion(pool, async (tx) => {
    assert.equal(pagar(pool), true);
    await satt(tx, 1);
    await steg();
    assert.equal(pagar(pool), true);
    await transaktion(pool, async () => assert.equal(pagar(pool), true));
    assert.equal(pagar(pool), true, 'det nästlade är klart, men inte det yttre');
  });
  assert.equal(pagar(pool), false, 'den som anropar står inte i arbetet');
  await lofte;
  assert.equal(pagar(pool), false);
  assert.deepEqual(satser.slice(1), ['INSERT INTO prov.rad (n) VALUES ($1)', 'COMMIT', 'tillbaka'], 'inget av svaren frågar databasen');
  await transaktion(pool, async () => assert.equal(pagar(pool), true), { lage: 'las' });
});

test('pagar är falskt för en annan pool, och frågan fäller inte transaktionen', async (t) => {
  const { pool, rader } = await bord(t);
  const annan = avlyssna(pool);
  await transaktion(pool, async (tx) => {
    assert.equal(pagar(annan.pool), false);
    await satt(tx, 1);
  });
  assert.equal(annan.anslutningar(), 0);
  assert.deepEqual(await rader(), [1]);
});

test('pagar är sant efter ett fångat fel: transaktionen är öppen men kan bara rullas tillbaka', async (t) => {
  const { pool, rader } = await bord(t);
  const felet = new Error('fel i det nästlade');
  await assert.rejects(
    transaktion(pool, async (tx) => {
      await satt(tx, 1);
      await transaktion(pool, () => Promise.reject(felet)).catch(() => {});
      assert.equal(pagar(pool), true);
      assert.equal(pagar(avlyssna(pool).pool), false);
    }),
    (fel) => fel === felet,
  );
  assert.equal(pagar(pool), false);
  assert.deepEqual(await rader(), []);
});

test('pagar är falskt i arbete som lever kvar efter transaktionen, både medan den sparar och efteråt', async (t) => {
  const sparar = Promise.withResolvers<void>();
  const slut = Promise.withResolvers<void>();
  let medan: Promise<boolean> | undefined;
  let efter: Promise<boolean> | undefined;
  const { pool, rader } = await bord(t, async () => {
    sparar.resolve();
    assert.equal(await medan, false);
  });
  await transaktion(pool, async (tx) => {
    await satt(tx, 1);
    medan = sparar.promise.then(() => pagar(pool));
    efter = slut.promise.then(() => pagar(pool));
  });
  slut.resolve();
  assert.equal(await efter, false);
  assert.deepEqual(await rader(), [1]);

  const tillbaka = Promise.withResolvers<void>();
  await assert.rejects(
    transaktion(pool, async () => {
      efter = tillbaka.promise.then(() => pagar(pool));
      throw new Error('avbryt');
    }),
    /avbryt/,
  );
  tillbaka.resolve();
  assert.equal(await efter, false);
});

test('nästlat arbete får inte vilja ha mer än det yttre tog', async (t) => {
  const { pool, rader, satser } = await bord(t);
  const nekas: readonly (readonly [Transaktionsval, Transaktionsval])[] = [
    [{}, { globalaLas: ['spel'] }],
    [{ globalaLas: ['spel'] }, { globalaLas: ['studio'] }],
    [{ globalaLas: ['studio'] }, { globalaLas: ['spel', 'studio'] }],
    [{ lage: 'las' }, {}],
    [{ lage: 'las' }, { lage: 'skriv' }],
    [{ lage: 'las' }, { lage: 'las', globalaLas: ['spel'] }],
  ];
  for (const [yttre, inre] of nekas) {
    satser.length = 0;
    await assert.rejects(
      transaktion(
        pool,
        async (tx) => {
          if (yttre.lage !== 'las') await satt(tx, 1);
          await transaktion(pool, () => assert.fail('får inte köras'), inre).catch(() => {});
        },
        yttre,
      ),
      eskalering,
    );
    assert.deepEqual(satser.slice(-2), ['ROLLBACK', 'tillbaka']);
  }
  assert.deepEqual(await rader(), []);

  const allt: Transaktionsval = { globalaLas: ['spel', 'studio'] };
  for (const inre of [{}, { lage: 'las' }, { globalaLas: ['studio'] }, allt] as const) {
    await transaktion(pool, () => transaktion(pool, (tx) => tx.query('SELECT 1'), inre), allt);
  }
});

test('en ögonblicksbild nekar skrivning och tar inga globala lås', async (t) => {
  const { pool, rader, anslutningar } = await bord(t);
  await assert.rejects(
    transaktion(pool, async (tx) => void (await satt(tx, 1).catch(() => {})), { lage: 'las' }),
    (fel) => (fel as { code?: unknown }).code === '25006',
  );
  assert.deepEqual(await rader(), []);
  const innan = anslutningar();
  await assert.rejects(transaktion(pool, () => assert.fail('får inte köras'), { lage: 'las', globalaLas: ['spel'] }), ogiltig);
  assert.equal(anslutningar(), innan);
});

test('de globala låsen tas i ordningen spel, studio, och tidsgränserna gäller bara transaktionen', async (t) => {
  const { pool, satser } = await bord(t);
  const las = (tx: Fragare) =>
    tx.query(`SELECT current_setting('statement_timeout') AS sats, current_setting('lock_timeout') AS las,
      current_setting('idle_in_transaction_session_timeout') AS vila,
      (SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND granted) AS globala`);

  const spel = await transaktion(pool, las, { globalaLas: ['studio', 'spel'] });
  assert.deepEqual(spel.rows, [{ sats: '15s', las: '5s', vila: '0', globala: 2 }]);
  const start = satser[0] ?? '';
  assert.ok(start.startsWith('BEGIN; '), 'allt i ett anrop');
  assert.ok(start.indexOf('1129467984') > 0 && start.indexOf('1129467984') < start.indexOf('1129467985'));

  const studio = await transaktion(pool, las, { granser: STUDIOGRANSER });
  assert.deepEqual(studio.rows, [{ sats: '5s', las: '3s', vila: '10s', globala: 0 }]);
  // PGlite har en enda session, så en gräns som hade blivit kvar syns i nästa transaktion.
  const sedan = await transaktion(pool, las, { granser: SPELGRANSER });
  assert.deepEqual(sedan.rows, [{ sats: '15s', las: '5s', vila: '0', globala: 0 }]);

  for (const satsMs of [0, -1, 1.5, Number.NaN, 2 ** 31]) {
    await assert.rejects(transaktion(pool, las, { granser: { satsMs, lasMs: 1 } }), RangeError);
  }
});

test('en stängd transaktion svarar inte, varken för tx eller för nytt nästlat arbete', async (t) => {
  const { pool, rader, satser } = await bord(t);
  const slut = Promise.withResolvers<void>();
  let kvar: Fragare | undefined;
  let forrymd: Promise<unknown> | undefined;
  await transaktion(pool, async (tx) => {
    kvar = tx;
    // Arbete som ingen väntar på och som vaknar när transaktionen är slut.
    forrymd = slut.promise.then(() => transaktion(pool, () => assert.fail('får inte köras')));
    await satt(tx, 1);
  });
  slut.resolve();
  await assert.rejects(forrymd!, ogiltig);
  await assert.rejects(satt(kvar!, 2), ogiltig);

  // Också efter en återrullning: annars hade frågan körts för sig och blivit sparad.
  await assert.rejects(
    transaktion(pool, async (tx) => {
      kvar = tx;
      throw new Error('avbryt');
    }),
    /avbryt/,
  );
  await assert.rejects(satt(kvar!, 3), ogiltig);
  assert.equal(satser.at(-1), 'tillbaka');
  assert.deepEqual(await rader(), [1]);
});

test('arbete som har lämnat transaktionen når inte databasen medan den sparar', async (t) => {
  const sparar = Promise.withResolvers<void>();
  let forrymd: Promise<unknown> | undefined;
  const { pool, rader } = await bord(t, async () => {
    sparar.resolve();
    await forrymd;
  });
  await transaktion(pool, async (tx) => {
    await satt(tx, 1);
    forrymd = sparar.promise.then(() => satt(tx, 2)).catch((fel: unknown) => fel);
  });
  assert.equal(saktDatabasfel(await forrymd).kod, 'ogiltig_transaktion');
  assert.deepEqual(await rader(), [1]);
});

test('tx som används i en annan transaktion nekas och fäller den transaktion den hör till', async (t) => {
  const forsta = await bord(t);
  const andra = await bord(t);
  const tagen = Promise.withResolvers<Fragare>();
  const slapp = Promise.withResolvers<void>();
  const yttre = transaktion(forsta.pool, async (tx) => {
    await satt(tx, 1);
    tagen.resolve(tx);
    await slapp.promise;
  });
  const lanad = await tagen.promise;
  await assert.rejects(
    transaktion(andra.pool, () => satt(lanad, 2)),
    ogiltig,
  );
  slapp.resolve();
  await assert.rejects(yttre, ogiltig);
  assert.deepEqual(await forsta.rader(), []);
});

test('ett commit som databasen gör om till rollback är ett fel', async (t) => {
  const { pool, rader, satser } = await bord(t);
  await assert.rejects(
    transaktion(pool, async (tx) => {
      await satt(tx, 1);
      // Ingen väntar på frågan, så felet kommer först när COMMIT redan är på väg.
      satt(tx, 1).catch(() => {});
    }),
    ogiltig,
  );
  assert.ok(satser.includes('COMMIT'));
  assert.deepEqual(await rader(), []);
});

test('nästlat arbete som ingen väntar på sparas inte till hälften', async (t) => {
  const { pool, rader } = await bord(t);
  let glomt: Promise<unknown> | undefined;
  await assert.rejects(
    transaktion(pool, async (tx) => {
      await satt(tx, 1);
      glomt = transaktion(pool, async (inre) => {
        await satt(inre, 2);
        await vanta(50);
        await satt(inre, 3);
      });
      glomt.catch(() => {});
      await steg();
    }),
    ogiltig,
  );
  await assert.rejects(glomt!, ogiltig);
  assert.deepEqual(await rader(), []);
});

test('en sparpunkt tar tillbaka ett nekat steg utan att fälla resten', async (t) => {
  const { pool, rader } = await bord(t);
  await transaktion(pool, async (tx) => {
    await satt(tx, 1);
    await tx.query('SAVEPOINT steget');
    await satt(tx, 2);
    await tx.query('ROLLBACK TO SAVEPOINT steget');
    await tx.query('RELEASE SAVEPOINT steget');
    await satt(tx, 3);
  });
  assert.deepEqual(await rader(), [1, 3]);
});

test('ögonblicksbilden ser en och samma version medan en annan anslutning skriver', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const [laser, skriver] = [db.som('migrator'), db.som('migrator')];
  await skriver.query('CREATE SCHEMA prov; CREATE TABLE prov.rad (n integer PRIMARY KEY)');
  const antal = async (tx: Fragare): Promise<unknown> => (await tx.query('SELECT count(*) AS n FROM prov.rad')).rows[0]?.n;

  // Skrivningen startar utanför läsningens transaktion, som en annan begäran hade gjort.
  const skriv = Promise.withResolvers<void>();
  const skrivet = skriv.promise;
  const klart = Promise.withResolvers<void>();
  const skrivning = (async () => {
    await skrivet;
    await transaktion(skriver, (tx) => satt(tx, 1));
    klart.resolve();
  })();
  const sett = await transaktion(
    laser,
    async (tx) => {
      const forst = await antal(tx);
      skriv.resolve();
      await klart.promise;
      return [forst, await antal(tx), await transaktion(laser, antal, { lage: 'las' })];
    },
    { lage: 'las' },
  );
  await skrivning;
  assert.deepEqual(sett, [0, 0, 0]);
  assert.equal(await transaktion(laser, antal, { lage: 'las' }), 1);
});

test('två anslutningar och samma lås: den andra väntar, och tidsgränsen ger upptaget', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const [forsta, andra] = [db.som('migrator'), db.som('migrator')];
  await forsta.query('CREATE SCHEMA prov; CREATE TABLE prov.rad (n integer PRIMARY KEY)');
  const spel: Transaktionsval = { globalaLas: ['spel'] };
  // Klustret delas med andra prov, så bara den egna databasens lås räknas.
  const vantande = async (): Promise<unknown> =>
    (
      await db.admin.query(`SELECT count(*) AS n FROM pg_locks JOIN pg_database d ON d.oid = database
        WHERE locktype = 'advisory' AND NOT granted AND datname = current_database()`)
    ).rows[0]?.n;

  const taget = Promise.withResolvers<void>();
  const slapp = Promise.withResolvers<void>();
  const haller = transaktion(
    forsta,
    async (tx) => {
      await satt(tx, 1);
      taget.resolve();
      await slapp.promise;
    },
    spel,
  );
  await taget.promise;

  const borjan = performance.now();
  await assert.rejects(
    transaktion(andra, () => assert.fail('får inte köras'), { ...spel, granser: { satsMs: 5_000, lasMs: 250 } }),
    (fel) => saktDatabasfel(fel).kod === 'upptaget',
  );
  assert.ok(performance.now() - borjan >= 240, 'den väntade i 250 ms');
  // Ett annat globalt lås är ledigt.
  await transaktion(andra, (tx) => tx.query('SELECT 1'), { globalaLas: ['studio'] });

  const sedd = transaktion(andra, async (tx) => (await tx.query('SELECT n FROM prov.rad')).rows, {
    ...spel,
    granser: { satsMs: 60_000, lasMs: 60_000 },
  });
  let iKo: unknown;
  for (let i = 0; i < 500 && (iKo = await vantande()) !== 1; i += 1) await vanta(20);
  slapp.resolve();
  assert.equal(iKo, 1, 'den andra står i kö');
  await haller;
  assert.deepEqual(await sedd, [{ n: 1 }], 'den andra fick låset först när den första hade sparat');
});

test('en anslutning som bryts mitt i transaktionen kastas, och inget är sparat', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const lasare = db.som('migrator');
  await lasare.query('CREATE SCHEMA prov; CREATE TABLE prov.rad (n integer PRIMARY KEY)');
  const { pool, satser } = avlyssna(db.som('migrator', { max: 1 }));
  await assert.rejects(
    transaktion(pool, async (tx) => {
      await satt(tx, 1);
      const pid = (await tx.query('SELECT pg_backend_pid() AS pid')).rows[0]?.pid;
      await db.admin.query('SELECT pg_terminate_backend($1, 5000)', [pid]);
      await satt(tx, 2);
    }),
  );
  assert.equal(satser.at(-1), 'kastad');
  assert.deepEqual((await lasare.query('SELECT n FROM prov.rad')).rows, []);
  await transaktion(pool, (tx) => satt(tx, 3));
  assert.deepEqual((await lasare.query('SELECT n FROM prov.rad')).rows, [{ n: 3 }]);
});
