// Det en låst scenversion pekar på är fast, också mot nya rader: schemats rader och bakningens rader. Spärrarna står i
// schema/003-last-scen.sql. Nekandena provas i PGlite. Två anslutningar, rollerna och COPY kräver riktig PostgreSQL.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Databaspool, Fragare, Klient, Rad } from '../typer.ts';

const { scen1 } = ID.scener;
const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
/** En rörelse som varken står i schemat eller är bakad, så att en rad till går att lägga in. */
const EXTRA = nyttId(961);
const EXTRAFIL = nyttId(962);
const nekas = (constraint: string, code = '23514'): { code: string; constraint: string } => ({ code, constraint });
const LAST_SCHEMA = nekas('scene_locks_schedule');
const LAST_BAKNING = nekas('scene_locks_bake');
const OGONBLICKSBILD = nekas('scene_lock_read_committed');
/** Transaktionslåsens klasser i 003. */
const KLASS = { schema: 5, bakning: 6 };

const kopiera = (fragare: Fragare, tabell: string, urval: string, andrat: Rad): Promise<unknown> =>
  fragare.query(`INSERT INTO ${tabell} SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM ${tabell} r WHERE ${urval}`, [JSON.stringify(andrat)]);

/**
 * Skrivningarna mot det som scenens första version pekar på: schemat och dockans bakning, båda i version 1.
 * Lägger också in rörelsen EXTRA med en egen fil.
 */
async function innehall(admin: Fragare) {
  const [scen] = (await admin.query<{ schema: string; docka: string; forlaga: string }>(
    `SELECT s.schedule_id AS schema, s.dealer_id AS docka, i.motion_id AS forlaga
     FROM studio.scene_versions s JOIN studio.motion_schedule_items i USING (schedule_id, schedule_version)
     WHERE s.scene_id = $1 AND s.version = 1 AND i.position = 1`, [scen1])).rows;
  const { schema, docka, forlaga } = scen!;
  const schemat = `r.schedule_id = '${schema}' AND r.schedule_version = 1`;
  const bakningen = `r.dealer_id = '${docka}' AND r.dealer_version = 1 AND r.bake_version = 1`;
  await admin.query(`INSERT INTO studio.motions (id, slug, label, action) VALUES ($1, 'extra', 'Extra', 'extra')`, [EXTRA]);
  await admin.query(
    `INSERT INTO studio.assets (id, kind, store, path, sha256, bytes, content_type)
     VALUES ($1, 'rorelser', 'blob', 'prov/extra.glb', $2, 1, 'model/gltf-binary')`, [EXTRAFIL, 'a'.repeat(64)]);
  await kopiera(admin, 'studio.motion_versions', `r.motion_id = '${forlaga}'`, { motion_id: EXTRA });
  const antal = async (fragare: Fragare, sql: string, version: number): Promise<number> =>
    (await fragare.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, [version])).rows[0]!.n;
  const tomtSchema = (fragare: Fragare, version: number): Promise<unknown> =>
    kopiera(fragare, 'studio.motion_schedules', `r.id = '${schema}' AND r.version = 1`, { version });
  const schemarader = (fragare: Fragare, version: number): Promise<unknown> =>
    kopiera(fragare, 'studio.motion_schedule_items', schemat, { schedule_version: version });
  return {
    schema,
    forlaga,
    /** Schemat i en ny version, utan rader. */
    tomtSchema,
    /** Den första versionens rader i en annan version av schemat. */
    schemarader,
    /** Schemat med sina rader i en ny version. */
    async nyttSchema(fragare: Fragare, version: number): Promise<void> {
      await tomtSchema(fragare, version);
      await schemarader(fragare, version);
    },
    /** Bakningens rader i en ny version: alla, eller bara de som urvalet ger. */
    nyBakning: (fragare: Fragare, version: number, bara = 'true'): Promise<unknown> =>
      kopiera(fragare, 'studio.motion_bakes', `${bakningen} AND ${bara}`, { bake_version: version }),
    /** En rad till i schemat: rörelsen EXTRA som ett extra klipp. */
    rad: (fragare: Fragare, version: number, position: number, slut = ''): Promise<unknown> =>
      fragare.query(
        `INSERT INTO studio.motion_schedule_items (schedule_id, schedule_version, position, level, action, required, motion_id, motion_version)
         VALUES ($1, $2, $3, 4, 'extra', false, $4, 1) ${slut}`, [schema, version, position, EXTRA]),
    /** En bakad rörelse till: EXTRA. */
    bakad: (fragare: Fragare, version: number): Promise<unknown> =>
      kopiera(fragare, 'studio.motion_bakes', `${bakningen} AND r.motion_id = '${forlaga}'`, { bake_version: version, motion_id: EXTRA, asset_id: EXTRAFIL }),
    scenversion: (fragare: Fragare, version: number, pekar: Rad = {}): Promise<unknown> =>
      kopiera(fragare, 'studio.scene_versions', `r.scene_id = '${scen1}' AND r.version = 1`, { version, ...pekar }),
    rader: (fragare: Fragare, version: number): Promise<number> =>
      antal(fragare, `studio.motion_schedule_items WHERE schedule_id = '${schema}' AND schedule_version = $1`, version),
    bakade: (fragare: Fragare, version: number): Promise<number> =>
      antal(fragare, `studio.motion_bakes WHERE dealer_id = '${docka}' AND dealer_version = 1 AND bake_version = $1`, version),
  };
}

async function medFixtur(t: TestContext) {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  return { pool, ...(await innehall(pool)) };
}

const rorelser = async (fragare: Fragare, version: number): Promise<string[]> =>
  (await fragare.query<{ path: string }>(
    `SELECT path FROM studio.scene_files WHERE scene_id = $1 AND scene_version = $2 AND part = 'motion' ORDER BY 1`, [scen1, version])).rows.map(({ path }) => path);

// Nekandena ------------------------------------------------------------------------------------------------------

test('en rad till i ett schema som en låst scen pekar på nekas, hur den än skrivs', async (t) => {
  const { pool, schema, nyttSchema, rad, rader } = await medFixtur(t);
  await assert.rejects(rad(pool, 1, 3), LAST_SCHEMA);
  await assert.rejects(rad(pool, 1, 3, 'ON CONFLICT DO NOTHING'), LAST_SCHEMA);
  // Spärren går före krockprövningen, så också en rad som redan finns nekas.
  await assert.rejects(rad(pool, 1, 1, 'ON CONFLICT DO NOTHING'), LAST_SCHEMA);
  await assert.rejects(rad(pool, 1, 1, 'ON CONFLICT (schedule_id, schedule_version, position) DO UPDATE SET level = 4'), LAST_SCHEMA);
  await assert.rejects(
    pool.query(
      `MERGE INTO studio.motion_schedule_items i USING (SELECT $1::uuid AS id) n ON i.schedule_id = n.id AND i.schedule_version = 1 AND i.position = 3
       WHEN NOT MATCHED THEN INSERT (schedule_id, schedule_version, position, level, action, required, motion_id, motion_version)
         VALUES (n.id, 1, 3, 4, 'extra', false, $2, 1)`, [schema, EXTRA]),
    LAST_SCHEMA);

  // En sats med rader till både en öppen och en låst version sparar ingenting.
  await kopiera(pool, 'studio.motion_schedules', `r.id = '${schema}'`, { version: 2 });
  await assert.rejects(
    pool.query(
      `INSERT INTO studio.motion_schedule_items SELECT (jsonb_populate_record(i, jsonb_build_object('schedule_version', v, 'position', 3))).*
       FROM studio.motion_schedule_items i CROSS JOIN (VALUES (2), (1)) AS n (v) WHERE i.schedule_id = $1 AND i.position = 1`, [schema]),
    LAST_SCHEMA);
  assert.deepEqual([await rader(pool, 1), await rader(pool, 2)], [2, 0]);

  // Schemat som scenen låstes på är låst också för den som låste det.
  await nyttSchema(pool, 3);
  const klient = await pool.connect();
  try {
    await klient.query('BEGIN');
    await kopiera(klient, 'studio.scene_versions', `r.scene_id = '${scen1}' AND r.version = 1`, { version: 3, schedule_version: 3 });
    await assert.rejects(rad(klient, 3, 3), LAST_SCHEMA);
  } finally {
    klient.release();
  }
});

test('en bakning till i en bakningsversion som en låst scen pekar på nekas', async (t) => {
  const { pool, forlaga, bakad, bakade } = await medFixtur(t);
  await assert.rejects(bakad(pool, 1), LAST_BAKNING);
  assert.equal(await bakade(pool, 1), 2);
  // Den andra dockans scener pekar på en egen bakning, och den är lika låst.
  const andra = `r.dealer_id = (SELECT dealer_id FROM studio.scene_versions WHERE scene_id = '${ID.scener.scen2}' AND version = 1)`;
  await assert.rejects(kopiera(pool, 'studio.motion_bakes', `${andra} AND r.motion_id = '${forlaga}'`, { motion_id: EXTRA }), LAST_BAKNING);
});

test('schemat och bakningen växer genom en ny version, och den låsta scenen är densamma', async (t) => {
  const { pool, nyttSchema, nyBakning, rad, bakad, scenversion, rader, bakade } = await medFixtur(t);
  const fore = await rorelser(pool, 1);
  assert.equal(fore.length, 2);

  // En version som ingen scen pekar på tar emot rader, en i taget och i valfri ordning.
  await nyttSchema(pool, 2);
  await rad(pool, 2, 3);
  await rad(pool, 2, 4, 'ON CONFLICT DO NOTHING');
  await rad(pool, 2, 4, 'ON CONFLICT DO NOTHING');
  await bakad(pool, 2);
  await nyBakning(pool, 2);
  assert.deepEqual([await rader(pool, 2), await bakade(pool, 2)], [4, 3]);

  await scenversion(pool, 3, { schedule_version: 2, bake_version: 2 });
  assert.deepEqual(await rorelser(pool, 3), [...fore, 'prov/extra.glb'].sort());
  assert.deepEqual([await rorelser(pool, 1), await rorelser(pool, 2)], [fore, fore], 'De låsta versionerna är orörda.');

  // Nu är också de nya versionerna låsta, och nästa utökning är en version till.
  await assert.rejects(rad(pool, 2, 5), LAST_SCHEMA);
  await assert.rejects(bakad(pool, 2), LAST_BAKNING);
  await nyttSchema(pool, 3);
  await rad(pool, 3, 3);
  await bakad(pool, 3);
});

async function iNiva(pool: Databaspool, niva: string, arbete: (tx: Klient) => Promise<unknown>): Promise<void> {
  const klient = await pool.connect();
  try {
    await klient.query(`BEGIN ISOLATION LEVEL ${niva}`);
    await arbete(klient);
    await klient.query('COMMIT');
  } finally {
    klient.release();
  }
}

test('i en ögonblicksbild nekas raden och scenversionen alltid, också när ingen scen pekar på versionen', async (t) => {
  const { pool, nyttSchema, nyBakning, rad, bakad, scenversion, rader, bakade } = await medFixtur(t);
  await nyttSchema(pool, 2);
  await nyBakning(pool, 2);
  const lasning = (tx: Fragare): Promise<unknown> => scenversion(tx, 3, { schedule_version: 2, bake_version: 2 });
  for (const niva of ['REPEATABLE READ', 'SERIALIZABLE']) {
    await assert.rejects(iNiva(pool, niva, (tx) => rad(tx, 2, 3)), OGONBLICKSBILD, niva);
    await assert.rejects(iNiva(pool, niva, (tx) => bakad(tx, 2)), OGONBLICKSBILD, niva);
    // Den som låser hade inte sett rader som sparades efter att bilden togs, och hade låst något annat än den läste.
    await assert.rejects(iNiva(pool, niva, lasning), OGONBLICKSBILD, niva);
  }
  for (const [nr, niva] of ['READ COMMITTED', 'READ UNCOMMITTED'].entries()) await iNiva(pool, niva, (tx) => rad(tx, 2, 3 + nr));
  await iNiva(pool, 'READ COMMITTED', (tx) => bakad(tx, 2));
  assert.deepEqual([await rader(pool, 2), await bakade(pool, 2)], [4, 3]);
  await iNiva(pool, 'READ COMMITTED', lasning);
  await assert.rejects(rad(pool, 2, 5), LAST_SCHEMA);
});

test('spärrarna prövar inte innehållet: den som låser läser det i samma transaktion och rullar tillbaka om något saknas', async (t) => {
  const { pool, forlaga, tomtSchema, schemarader, nyBakning, scenversion } = await medFixtur(t);
  const hel = await rorelser(pool, 1);
  // Ett schema utan rader, och en bakning med bara den ena av schemats två rörelser.
  await tomtSchema(pool, 2);
  await nyBakning(pool, 2, `r.motion_id = '${forlaga}'`);

  const klient = await pool.connect();
  try {
    await klient.query('BEGIN');
    await scenversion(klient, 3, { schedule_version: 2, bake_version: 2 });
    assert.deepEqual(await rorelser(klient, 3), [], 'Scenen visar inga rörelser.');
    await klient.query('ROLLBACK');
  } finally {
    klient.release();
  }

  // Efter tillbakarullningen är versionerna öppna. Resten skrivs, och samma scenversion blir hel.
  await schemarader(pool, 2);
  await nyBakning(pool, 2, `r.motion_id <> '${forlaga}'`);
  await scenversion(pool, 3, { schedule_version: 2, bake_version: 2 });
  assert.deepEqual(await rorelser(pool, 3), hel);

  // Sparas en ofullständig scenversion är den låst som den är. Den rättas med en ny version.
  await tomtSchema(pool, 3);
  await scenversion(pool, 4, { schedule_version: 3 });
  await assert.rejects(schemarader(pool, 3), LAST_SCHEMA);
  assert.deepEqual(await rorelser(pool, 4), []);
});

// Två anslutningar -----------------------------------------------------------------------------------------------

/** Hur en skrivning slutade: sparad, eller databasens kod och regel. Löftet faller aldrig, så svaret kan läsas senare. */
const utfall = (skrivning: Promise<unknown>): Promise<unknown> =>
  skrivning.then(() => 'sparad', (fel: { code?: string; constraint?: string }) => ({ code: fel.code, constraint: fel.constraint }));

/** Väntar tills någon i den här databasen står i kö på ett lås i klassen. Klustret delas med andra prov. */
async function vantarPa(admin: Fragare, klass: number): Promise<void> {
  for (let forsok = 0; ; forsok += 1) {
    const { rows } = await admin.query(
      `SELECT FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND classid = $1::oid AND objsubid = 2
         AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`, [klass]);
    if (rows.length > 0) return;
    assert.ok(forsok < 1200, `ingen väntade på ett lås i klass ${klass}`);
    await vanta(25);
  }
}

/** Egna anslutningar med var sin öppna transaktion. De stängs när arbetet är slut, också om det faller. */
async function medOppna(pooler: readonly Databaspool[], arbete: (...tx: Klient[]) => Promise<void>): Promise<void> {
  const klienter: Klient[] = [];
  try {
    for (const pool of pooler) {
      klienter.push(await pool.connect());
      await klienter.at(-1)!.query('BEGIN');
    }
    await arbete(...klienter);
  } finally {
    for (const klient of klienter) klient.release(true);
  }
}

async function riktig(t: TestContext) {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  return { db, studio: db.som('studio'), worker: db.som('dealerworker'), ...(await innehall(db.admin)) };
}

test('en rad som kommer medan scenversionen skrivs väntar, och nekas när scenen är sparad', async (t) => {
  const { db, studio, worker, nyttSchema, nyBakning, rad, bakad, scenversion, rader, bakade } = await riktig(t);
  for (const version of [2, 3]) {
    await nyttSchema(studio, version);
    await nyBakning(worker, version);
  }

  // Scenversionen rullas tillbaka: raderna som väntade går in.
  await medOppna([studio], async (scen) => {
    await scenversion(scen, 3, { schedule_version: 2, bake_version: 2 });
    const [nyRad, nyBakad] = [utfall(rad(studio, 2, 3)), utfall(bakad(worker, 2))];
    await vantarPa(db.admin, KLASS.schema);
    await vantarPa(db.admin, KLASS.bakning);
    // Den som låser läser innehållet i sin transaktion: inget kommer emellan, och den kan ännu rulla tillbaka.
    assert.deepEqual([await rader(scen, 2), await bakade(scen, 2)], [2, 2]);
    assert.deepEqual([await rader(db.admin, 2), await bakade(db.admin, 2)], [2, 2]);
    await scen.query('ROLLBACK');
    assert.deepEqual([await nyRad, await nyBakad], ['sparad', 'sparad']);
  });

  // Scenversionen sparas: raderna som väntade nekas, av spärren och med rollernas egna rättigheter.
  await medOppna([studio, studio], async (scen, otalig) => {
    await scenversion(scen, 3, { schedule_version: 3, bake_version: 3 });
    const [nyRad, nyBakad] = [utfall(rad(studio, 3, 3)), utfall(bakad(worker, 3))];
    await vantarPa(db.admin, KLASS.schema);
    await vantarPa(db.admin, KLASS.bakning);
    // Väntan följer anroparens tidsgräns för lås.
    await otalig.query(`SET LOCAL lock_timeout = '100ms'`);
    await assert.rejects(rad(otalig, 3, 4), { code: '55P03' });
    await scen.query('COMMIT');
    assert.deepEqual([await nyRad, await nyBakad], [LAST_SCHEMA, LAST_BAKNING]);
  });
  assert.deepEqual([await rader(db.admin, 3), await bakade(db.admin, 3)], [2, 2]);
});

test('en scenversion som kommer medan rader skrivs väntar på dem, och får dem med sig', async (t) => {
  const { db, studio, worker, nyttSchema, nyBakning, rad, bakad, scenversion } = await riktig(t);
  await nyttSchema(studio, 2);
  await nyBakning(worker, 2);

  await medOppna([studio, worker], async (schemat, bakningen) => {
    await rad(schemat, 2, 3);
    await bakad(bakningen, 2);
    // Två som lägger till rader i samma version väntar inte på varandra.
    await rad(studio, 2, 4);

    let sparad = false;
    const scen = utfall(scenversion(studio, 3, { schedule_version: 2, bake_version: 2 })).then((svar) => ((sparad = true), svar));
    // Schemats lås tas först, sedan bakningens.
    await vantarPa(db.admin, KLASS.schema);
    await schemat.query('COMMIT');
    await vantarPa(db.admin, KLASS.bakning);
    assert.equal(sparad, false);
    await bakningen.query('COMMIT');
    assert.equal(await scen, 'sparad');
  });
  assert.deepEqual(await rorelser(db.admin, 3), ['prov/dealer-1/kort-1.glb', 'prov/dealer-1/vila.glb', 'prov/extra.glb']);
  assert.deepEqual([await utfall(rad(studio, 2, 5)), await utfall(bakad(worker, 2))], [LAST_SCHEMA, LAST_BAKNING]);
});

test('låsens ordning: schemats rader, sedan bakningar, sist scenversionen', async (t) => {
  // Delproven delar databas och har var sin version av schemat och bakningen.
  const { db, studio, nyttSchema, nyBakning, rad, bakad, scenversion, rader, bakade } = await riktig(t);
  const pekar = (version: number): Rad => ({ schedule_version: version, bake_version: version });
  /** Väntar ut båda skrivningarna. Den fällda håller sina lås tills den rullas tillbaka. Först då går den andra vidare. */
  const avsluta = (par: readonly (readonly [Promise<unknown>, Klient])[]): Promise<unknown[]> =>
    Promise.all(par.map(async ([skrivning, tx]) => {
      const slut = await skrivning;
      await tx.query(slut === 'sparad' ? 'COMMIT' : 'ROLLBACK');
      return slut;
    }));
  const DODLAGE = [{ code: '40P01', constraint: undefined }];

  await t.test('två som har lagt till rader och sedan båda låser en scen på versionen: databasen fäller den ena', async () => {
    await nyttSchema(studio, 2);
    await medOppna([studio, studio], async (forsta, andra) => {
      // Utan gräns för låset, så att det är databasens sökning efter dödlägen som avgör.
      for (const [nr, tx] of [forsta, andra].entries()) {
        await tx.query('SET LOCAL lock_timeout = 0');
        await rad(tx, 2, 3 + nr);
      }
      const lasning = utfall(scenversion(forsta, 3, { schedule_version: 2 }));
      await vantarPa(db.admin, KLASS.schema);
      const svar = await avsluta([[lasning, forsta], [utfall(scenversion(andra, 4, { schedule_version: 2 })), andra]]);
      assert.deepEqual(svar.filter((slut) => slut !== 'sparad'), DODLAGE);
      assert.equal(svar.length, 2);
    });
    // Den som blev kvar fick sin rad och sin scenversion sparade, och den andras rad är borta.
    assert.equal(await rader(db.admin, 2), 3);
    assert.deepEqual(await utfall(rad(studio, 2, 9)), LAST_SCHEMA);
  });

  await t.test('i låsens ordning går transaktionen klart, medan en annan låser en scen på samma versioner', async () => {
    await nyttSchema(studio, 4);
    await nyBakning(studio, 4);
    await medOppna([studio, studio], async (skrivare, annan) => {
      await annan.query('SET LOCAL lock_timeout = 0');
      await rad(skrivare, 4, 3);
      const lasning = utfall(scenversion(annan, 6, pekar(4)));
      await vantarPa(db.admin, KLASS.schema);
      await bakad(skrivare, 4);
      await scenversion(skrivare, 7, pekar(4));
      await skrivare.query('COMMIT');
      assert.equal(await lasning, 'sparad');
      await annan.query('COMMIT');
    });
    // Båda scenversionerna har raden och bakningen med sig.
    assert.deepEqual([await rorelser(db.admin, 6), await rorelser(db.admin, 7)].map((filer) => filer.length), [3, 3]);
  });

  await t.test('bakningen före schemats rad: scenversionen och raden väntar på varandra, och databasen fäller den ena', async () => {
    await nyttSchema(studio, 5);
    await nyBakning(studio, 5);
    let svar: unknown[] = [];
    await medOppna([studio, studio], async (skrivare, annan) => {
      for (const tx of [skrivare, annan]) await tx.query('SET LOCAL lock_timeout = 0');
      await bakad(skrivare, 5);
      // Scenversionen får schemats lås och väntar på bakningens. Raden väntar sedan på schemats.
      const lasning = utfall(scenversion(annan, 8, pekar(5)));
      await vantarPa(db.admin, KLASS.bakning);
      svar = await avsluta([[utfall(rad(skrivare, 5, 3)), skrivare], [lasning, annan]]);
    });
    const [nyRad] = svar;
    assert.deepEqual(svar.filter((slut) => slut !== 'sparad'), DODLAGE);
    assert.equal(svar.length, 2);
    // Antingen raderna eller scenversionen blev sparade, aldrig en scenversion som sedan fick en rad.
    assert.deepEqual([await rader(db.admin, 5), await bakade(db.admin, 5)], nyRad === 'sparad' ? [3, 3] : [2, 2]);
    assert.equal((await rorelser(db.admin, 8)).length, nyRad === 'sparad' ? 0 : 2);
  });
});

// Andra vägar in -------------------------------------------------------------------------------------------------

test('COPY går genom samma spärr', async (t) => {
  const { db, schema, nyttSchema, rader } = await riktig(t);
  await nyttSchema(db.admin, 2);
  const mapp = await mkdtemp(join(tmpdir(), 'scout-copy-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  const franFil = async (version: number): Promise<unknown> => {
    const fil = join(mapp, `rader-${version}.csv`).replaceAll('\\', '/');
    await writeFile(fil, `${schema},${version},3,4,extra,f,${EXTRA},1\n`);
    // Bara superanvändaren läser en fil på servern. Spärren är densamma för alla.
    return db.admin.query(`COPY studio.motion_schedule_items FROM '${fil.replaceAll("'", "''")}' WITH (FORMAT csv)`);
  };
  await assert.rejects(franFil(1), LAST_SCHEMA);
  await franFil(2);
  assert.deepEqual([await rader(db.admin, 1), await rader(db.admin, 2)], [2, 3]);
});

test('dealerworkern bakar med läsrätt på tre kolumner i scenversionen, och utan dem faller skrivningen', async (t) => {
  const { db, worker, nyBakning, bakad } = await riktig(t);
  await nyBakning(worker, 2);
  await assert.rejects(bakad(worker, 1), LAST_BAKNING);
  for (const kolumn of ['scene_id', 'schedule_id', '*']) {
    await assert.rejects(worker.query(`SELECT ${kolumn} FROM studio.scene_versions`), { code: '42501' }, kolumn);
  }
  await db.admin.query('REVOKE SELECT (dealer_id, dealer_version, bake_version) ON studio.scene_versions FROM dealerworker');
  await assert.rejects(bakad(worker, 2), { code: '42501' });
  await db.admin.query('GRANT SELECT (dealer_id, dealer_version, bake_version) ON studio.scene_versions TO dealerworker');
  await bakad(worker, 2);
});
