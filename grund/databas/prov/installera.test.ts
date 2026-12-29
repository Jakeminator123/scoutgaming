import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { installera, lasSchemafiler, planera } from '../installera.ts';
import { lasSchemafil } from '../schemafiler.ts';
import type { Databaspool, Fragare, Korval, Mal, Schemafil } from '../typer.ts';

const COMMIT = 'c'.repeat(40);
// Grunden är hela den riktiga serien, inte bara 001 till 009: rollfilen ger rätt på det som alla filerna skapar och
// faller om en av dem saknas. De påhittade filerna har nummer från 900, så att de aldrig krockar med en riktig.
const grund = await lasSchemafiler();
const PAHITTADE = 900;
const nej = (kod: string, text?: RegExp) => ({ name: 'Installationsfel', kod, ...(text ? { message: text } : {}) });
const fil = (filnamn: string, sql: string): Schemafil => lasSchemafil(filnamn, Buffer.from(sql));

/** Allt som går att se i databasen: ägare, tabeller, kolumner, spärrar, index, triggrar, funktioner och rättigheter. */
async function struktur(admin: Fragare): Promise<unknown> {
  const { rows } = await admin.query(`
    WITH s AS (SELECT oid, nspname FROM pg_namespace WHERE nspname IN ('identity', 'play', 'publish', 'studio', 'ops', 'public')),
      t AS (SELECT c.*, s.nspname || '.' || relname AS namn FROM pg_class c JOIN s ON s.oid = relnamespace)
    SELECT 'schema' AS slag, nspname AS namn, concat_ws(' ', nspowner::regrole, nspacl) AS form FROM pg_namespace WHERE oid IN (SELECT oid FROM s)
    UNION ALL SELECT 'tabell', namn, concat_ws(' ', relkind, relowner::regrole, relacl) FROM t
    UNION ALL SELECT 'kolumn', namn || '.' || attname,
      concat_ws(' ', format_type(atttypid, atttypmod), attnotnull, attidentity, pg_get_expr(adbin, adrelid), attacl)
      FROM t JOIN pg_attribute ON attrelid = t.oid LEFT JOIN pg_attrdef ON adrelid = t.oid AND adnum = attnum WHERE attnum > 0
    UNION ALL SELECT 'regel', namn || '.' || conname, pg_get_constraintdef(k.oid) FROM t JOIN pg_constraint k ON conrelid = t.oid
    UNION ALL SELECT 'index', namn || '.' || indexrelid::regclass, pg_get_indexdef(indexrelid) FROM t JOIN pg_index ON indrelid = t.oid
    UNION ALL SELECT 'vy', namn, pg_get_viewdef(t.oid) FROM t WHERE relkind = 'v'
    UNION ALL SELECT 'trigger', namn || '.' || tgname, pg_get_triggerdef(g.oid)
      FROM t JOIN pg_trigger g ON tgrelid = t.oid WHERE NOT tgisinternal
    UNION ALL SELECT 'funktion', p.oid::regprocedure::text, concat_ws(' ', proowner::regrole, proacl, pg_get_functiondef(p.oid))
      FROM pg_proc p JOIN s ON s.oid = pronamespace
    ORDER BY 1, 2, 3`);
  return rows;
}

async function lista(admin: Fragare): Promise<Record<string, unknown>[]> {
  const { rows } = await admin.query<{ finns: boolean }>(`SELECT to_regclass('ops.schema_migrations') IS NOT NULL AS finns`);
  return rows[0]?.finns ? (await admin.query('SELECT * FROM ops.schema_migrations ORDER BY version')).rows : [];
}

/** Allt som en körning kan ändra: strukturen och listan över vad som är kört, med tider. */
const avbild = async (admin: Fragare): Promise<unknown> => [await struktur(admin), await lista(admin)];

/** En tom databas i processen: roller och ägare finns, men inget schema. */
async function tom(t: TestContext): Promise<{ admin: Databaspool; migrator: Databaspool; mal: Mal; som: (roll: 'lasning' | 'webb') => Databaspool }> {
  const prov = await nyPglite(t, { tom: true });
  const migrator = prov.som('migrator');
  return { admin: prov.pool, migrator, mal: { ...(await planera(migrator)).mal, vard: 'provet' }, som: (roll) => prov.som(roll) };
}

const med = (mal: Mal, filer?: readonly Schemafil[]): Korval => ({ mal, bekrafta: true, commit: COMMIT, ...(filer ? { filer } : {}) });

// Filerna --------------------------------------------------------------------------------------------------------

test('CRLF, LF och BOM ger samma summa, och en ändrad text ger en annan', () => {
  const rader = ['CREATE TABLE ops.a (b text);', "COMMENT ON TABLE ops.a IS 'åäö';", ''];
  const lf = fil('003-a.sql', rader.join('\n'));
  assert.deepEqual(fil('003-a.sql', rader.join('\r\n')), lf);
  assert.deepEqual(fil('003-a.sql', `\uFEFF${rader.join('\r\n')}`), lf);
  assert.notEqual(fil('003-a.sql', rader.join('\n').replace('text', 'json')).kontrollsumma, lf.kontrollsumma);
  // sha256 av texten "SELECT 1;\n", räknad med ett annat verktyg.
  assert.equal(
    fil('004-b.sql', 'SELECT 1;\r\n').kontrollsumma,
    'b4e0497804e46e0a0b0b8c31975b062152d551bac49c3c2e80932567b4085dcd',
  );
});

test('serien läses i nummerordning med luckor, och två filer med samma nummer nekas', async (t) => {
  assert.deepEqual(grund.map(({ version, namn }) => ({ version, namn })).slice(0, 2), [
    { version: 1, namn: 'baslinje' },
    { version: 2, namn: 'forsta-konto' },
  ]);
  assert.ok(grund.every(({ version }) => version < PAHITTADE), 'numren från 900 hör till proven');
  const mapp = await mkdtemp(join(tmpdir(), 'scout-schemafiler-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  await assert.rejects(lasSchemafiler(mapp), nej('ogiltig_fil', /inga filer/));
  await writeFile(join(mapp, 'LAS-MIG.md'), 'Inte en schemafil.');
  for (const namn of ['020-c.sql', '003-b.sql', '001-a.sql']) await writeFile(join(mapp, namn), 'SELECT 1;\n');
  assert.deepEqual((await lasSchemafiler(mapp)).map(({ version }) => version), [1, 3, 20]);
  await writeFile(join(mapp, '003-annan.sql'), 'SELECT 2;\n');
  await assert.rejects(lasSchemafiler(mapp), nej('ogiltig_fil', /003-annan och 003-b har samma nummer/));
});

test('en fil med fel namn eller fel innehåll nekas innan databasen är inblandad', () => {
  for (const namn of ['1-a.sql', '000-a.sql', '0001-a.sql', '001_a.sql', '001-A.sql', '001-å.sql', '001-.sql', '001-a.SQL']) {
    assert.throws(() => fil(namn, 'SELECT 1;'), nej('ogiltig_fil', /heter fel/), namn);
  }
  assert.throws(() => fil('001-a.sql', ' \n'), nej('ogiltig_fil', /är tom/));
  assert.throws(() => fil('001-a.sql', 'SELECT 1;\0'), nej('ogiltig_fil', /NUL/));
  assert.throws(() => fil('001-a.sql', `--${'x'.repeat(1024 * 1024)}`), nej('ogiltig_fil', /större än 1 MB/));
  assert.throws(() => lasSchemafil('001-a.sql', Buffer.from([0x2d, 0x2d, 0xff])), nej('ogiltig_fil', /UTF-8/));
});

// Planen ---------------------------------------------------------------------------------------------------------

test('planen skriver inget, varken i en tom eller en färdig databas', async (t) => {
  const db = await tom(t);
  const fore = await avbild(db.admin);
  const satser: string[] = [];
  const lyssnar: Databaspool = {
    ...db.migrator,
    query: () => Promise.reject(new Error('planen läser allt i en enda transaktion')),
    async connect() {
      const klient = await db.migrator.connect();
      return { query: (sql, varden) => (satser.push(sql), klient.query(sql, varden)), release: (kasta) => klient.release(kasta) };
    },
  };
  const plan = await planera(lyssnar);
  assert.deepEqual(plan.korda, []);
  assert.deepEqual(plan.attKora, grund.map(({ version, namn }) => ({ version, namn, fyllerLucka: false })));
  assert.deepEqual([plan.hinder, plan.rattigheter, plan.klar], [[], [], false]);
  assert.equal(satser[0], 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal(satser.filter((sats) => /^(BEGIN|COMMIT|ROLLBACK)/.test(sats)).length, 2, 'en enda ögonblicksbild');
  assert.deepEqual(await avbild(db.admin), fore);

  await installera(db.migrator, med(db.mal));
  const klar = await avbild(db.admin);
  assert.equal((await planera(db.migrator)).klar, true);
  // Den som bara får läsa kan också planera, men aldrig köra.
  assert.equal((await planera(db.som('lasning'))).klar, true);
  await assert.rejects(installera(db.som('lasning'), med({ ...db.mal, roll: 'lasning' })), nej('fel_mal', /bara som migrator/));
  await assert.rejects(installera(db.som('lasning'), med(db.mal)), nej('hinder', /ansluten som lasning/));
  assert.deepEqual(await avbild(db.admin), klar);
});

test('en ny databas blir klar, och en körning till ändrar ingenting', async (t) => {
  const db = await tom(t);
  const plan = await installera(db.migrator, med(db.mal));
  assert.deepEqual(plan, {
    mal: db.mal,
    korda: grund.map(({ version, namn }) => ({ version, namn })),
    attKora: [],
    hinder: [],
    rattigheter: [],
    klar: true,
  });
  assert.deepEqual(
    (await lista(db.admin)).map(({ applied_at, ...rad }) => ({ ...rad, tid: applied_at instanceof Date })),
    grund.map(({ version, namn, kontrollsumma }) => ({
      version, name: namn, checksum: kontrollsumma, applied_by: 'migrator', commit_sha: COMMIT, tid: true,
    })),
  );
  const fore = await avbild(db.admin);
  assert.equal((await installera(db.migrator, { ...med(db.mal), commit: 'd'.repeat(40) })).klar, true);
  assert.deepEqual(await avbild(db.admin), fore);
});

test('körningen kräver en bekräftelse, en commit och precis rätt mål', async (t) => {
  const db = await tom(t);
  const fore = await avbild(db.admin);
  for (const bekrafta of [undefined, false, 'ja', 1]) {
    await assert.rejects(installera(db.migrator, { ...med(db.mal), bekrafta } as unknown as Korval), nej('ogiltigt_val', /bekräftelse/));
  }
  for (const commit of ['', 'main', 'c'.repeat(39), 'C'.repeat(40)]) {
    await assert.rejects(installera(db.migrator, { ...med(db.mal), commit }), nej('ogiltigt_val', /commit/));
  }
  await assert.rejects(installera(db.migrator, med({ ...db.mal, databas: 'en_annan' })), nej('hinder', /Fel databas/));
  await assert.rejects(installera(db.admin, med(db.mal)), nej('hinder', /Fel roll/));
  assert.deepEqual((await planera(db.migrator, { mal: { ...db.mal, databas: 'en_annan' } })).hinder.length, 1);
  assert.deepEqual(await avbild(db.admin), fore);
});

// Luckor, dubbletter och ändrade filer -----------------------------------------------------------------------------

const TIO = fil('910-tio.sql', `CREATE TABLE ops.tio (id integer PRIMARY KEY, namn text NOT NULL);
  CREATE FUNCTION ops.tio_antal() RETURNS bigint LANGUAGE sql AS 'SELECT count(*) FROM ops.tio';`);
const TJUGO = fil('920-tjugo.sql', `CREATE TABLE ops.tjugo (id integer PRIMARY KEY CHECK (id > 0));
  ALTER TABLE play.rounds ADD COLUMN provkolumn text;`);

test('en lucka som fylls i efterhand ger samma schema som en ny installation', async (t) => {
  const [fylld, ny] = [await tom(t), await tom(t)];
  await installera(fylld.migrator, med(fylld.mal, [...grund, TJUGO]));
  const filer = [...grund, TJUGO, TIO];
  const plan = await planera(fylld.migrator, { filer });
  assert.deepEqual(plan.attKora, [{ version: 910, namn: 'tio', fyllerLucka: true }]);
  assert.deepEqual([plan.hinder, plan.klar], [[], false]);
  assert.equal((await installera(fylld.migrator, med(fylld.mal, filer))).klar, true);
  assert.equal((await installera(ny.migrator, med(ny.mal, filer))).klar, true);
  assert.deepEqual((await lista(ny.admin)).map(({ version }) => version), [...grund.map(({ version }) => version), 910, 920]);
  assert.deepEqual(await struktur(fylld.admin), await struktur(ny.admin));
});

test('dubbla nummer, en okänd version och en ändrad fil nekas utan att något skrivs', async (t) => {
  const db = await tom(t);
  await installera(db.migrator, med(db.mal, [...grund, TIO]));
  const fore = await avbild(db.admin);
  const fall: [RegExp, readonly Schemafil[]][] = [
    [/910-tio och 910-annan har samma nummer/, [...grund, TIO, fil('910-annan.sql', 'SELECT 1;'), TJUGO]],
    [/Okänd version: databasen har 910-tio/, [...grund, TJUGO]],
    [/Ändrad fil: 910-tio/, [...grund, fil('910-tio.sql', `${TIO.sql}\n-- en rad till`), TJUGO]],
  ];
  for (const [text, filer] of fall) {
    const plan = await planera(db.migrator, { filer });
    assert.equal(plan.hinder.length, 1);
    assert.match(plan.hinder[0]!, text);
    assert.equal(plan.klar, false);
    await assert.rejects(installera(db.migrator, med(db.mal, filer)), nej('hinder', text));
  }
  assert.deepEqual(await avbild(db.admin), fore);
});

test('en fil får inte styra transaktionen själv', async (t) => {
  const db = await tom(t);
  for (const sats of ['COMMIT', 'begin', 'START TRANSACTION', '/* x */ Rollback', '-- x\n END']) {
    const filer = [...grund, fil('910-tio.sql', `CREATE TABLE ops.tio (id integer);\n${sats};\nSELECT 1;`)];
    await assert.rejects(installera(db.migrator, med(db.mal, filer)), nej('hinder', /Installationen sköter transaktionen/), sats);
  }
  // Två texter som PostgreSQL läser annorlunda än en enkel sökning: en kommentar i en kommentar, och $$ mitt i ett namn.
  for (const [text, sql] of [
    [/har en kommentar i en kommentar/, '/* a /* b */ */ COMMIT;'],
    [/innehåller COMMIT/, 'SELECT 1 AS a$$; COMMIT; SELECT 1 AS b$$;'],
  ] as const) await assert.rejects(installera(db.migrator, med(db.mal, [...grund, fil('910-tio.sql', sql)])), nej('hinder', text), sql);
  assert.deepEqual(await lista(db.admin), []);
  // Orden får stå i en funktion, en text, ett namn eller en kommentar.
  const ofarlig = fil('910-tio.sql', `-- ; COMMIT;
    CREATE TABLE ops.tio (id integer, "; END" text DEFAULT '; it''s; ROLLBACK;', c text DEFAULT E'\\'; COMMIT;');
    /* ; ABORT; */ CREATE FUNCTION ops.f() RETURNS void LANGUAGE plpgsql AS $x$ BEGIN PERFORM 1; END; $x$;
    DO $$ BEGIN PERFORM ops.f(); END $$;`);
  assert.equal((await installera(db.migrator, med(db.mal, [...grund, ofarlig]))).klar, true);
});

// Fel mitt i -----------------------------------------------------------------------------------------------------

test('en fil som faller lämnar inget efter sig, och nästa körning fortsätter där', async (t) => {
  const db = await tom(t);
  const trasig = fil('915-trasig.sql', 'CREATE TABLE ops.femton (id integer);\n\nINSERT INTO ops.finns_inte VALUES (1);');
  const fel = await installera(db.migrator, med(db.mal, [...grund, TIO, trasig, TJUGO])).then(
    () => assert.fail('filen skulle falla'),
    (orsak: Error) => orsak,
  );
  assert.deepEqual([fel.name, (fel as { kod?: unknown }).kod], ['Installationsfel', 'avbruten']);
  assert.match(fel.message, /^915-trasig föll \(42P01, rad 3\): .*ops\.finns_inte/);
  const versioner = async (): Promise<unknown[]> => (await lista(db.admin)).map(({ version }) => version);
  assert.deepEqual(await versioner(), [...grund.map(({ version }) => version), 910]);
  const { rows } = await db.admin.query(`SELECT to_regclass('ops.femton') AS femton, to_regclass('ops.tjugo') AS tjugo`);
  assert.deepEqual(rows, [{ femton: null, tjugo: null }]);
  const lagad = fil('915-trasig.sql', 'CREATE TABLE ops.femton (id integer);');
  assert.equal((await installera(db.migrator, med(db.mal, [...grund, TIO, lagad, TJUGO]))).klar, true);
  assert.deepEqual(await versioner(), [...grund.map(({ version }) => version), 910, 915, 920]);
});

test('versionens rad och filen sparas tillsammans: går raden inte att skriva blir filen inte kvar', async (t) => {
  const db = await tom(t);
  const egenRad = fil('910-tio.sql', `CREATE TABLE ops.tio (id integer);
    INSERT INTO ops.schema_migrations (version, name, checksum, applied_by, commit_sha) SELECT 910, name, checksum, applied_by, commit_sha
      FROM ops.schema_migrations WHERE version = 1;`);
  await assert.rejects(installera(db.migrator, med(db.mal, [...grund, egenRad])), nej('avbruten', /^910-tio föll \(23505\)/));
  assert.deepEqual((await lista(db.admin)).map(({ version }) => version), grund.map(({ version }) => version));
  assert.deepEqual((await db.admin.query(`SELECT to_regclass('ops.tio') AS tio`)).rows, [{ tio: null }]);
});

test('en fil som lämnar en spärr avstängd, oprövad eller borta sparas inte, och den rättade går att köra', async (t) => {
  const db = await tom(t);
  const fall: [RegExp, string][] = [
    [/Oprövad regel: tio_prov på play\.ledger\./, 'ALTER TABLE play.ledger ADD CONSTRAINT tio_prov CHECK (id > 0) NOT VALID'],
    [/Avstängd spärr: player_guard på play\.players\./, 'ALTER TABLE play.players DISABLE TRIGGER player_guard'],
    [/Spärr för pengar saknas: ledger_source_key på play\.ledger\./, 'ALTER TABLE play.ledger DROP CONSTRAINT ledger_source_key'],
  ];
  for (const [text, sats] of fall) {
    await assert.rejects(installera(db.migrator, med(db.mal, [...grund, fil('910-tio.sql', sats)])), nej('avbruten', /^910-tio är inte sparad\./));
    await assert.rejects(installera(db.migrator, med(db.mal, [...grund, fil('910-tio.sql', sats)])), nej('avbruten', text));
    assert.deepEqual((await lista(db.admin)).map(({ version }) => version), grund.map(({ version }) => version));
  }
  const rattad = fil('910-tio.sql', `ALTER TABLE play.ledger ADD CONSTRAINT tio_prov CHECK (id > 0) NOT VALID;
    ALTER TABLE play.ledger VALIDATE CONSTRAINT tio_prov;`);
  assert.equal((await installera(db.migrator, med(db.mal, [...grund, rattad]))).klar, true);
});

test('ett värde ur en rad syns aldrig i felet', async (t) => {
  const db = await tom(t);
  const hemligt = 'hemligt-varde';
  for (const [nummer, sats] of [`SELECT '${hemligt}'::integer`, `INSERT INTO ops.tio VALUES (1, '${hemligt}'), (1, '${hemligt}')`].entries()) {
    const filer = [...grund, TIO, fil(`91${nummer + 1}-fel.sql`, sats)];
    await assert.rejects(installera(db.migrator, med(db.mal, filer)), (fel: Error) => {
      assert.match(fel.message, nummer === 0 ? /\(22P02, rad 1\)\. / : /\(23505\): tio_pkey\. /);
      assert.ok(!`${fel.stack}${JSON.stringify(fel)}`.includes(hemligt));
      return fel.cause === undefined;
    });
  }
});

test('ett förlorat lås stoppar körningen före nästa fil', async (t) => {
  const db = await tom(t);
  // Så ser det ut när adressen går genom en pooler: nästa transaktion hamnar i en annan session.
  const slapper = fil('910-slapper.sql', 'SELECT pg_catalog.pg_advisory_unlock_all();');
  await assert.rejects(installera(db.migrator, med(db.mal, [...grund, slapper, TJUGO])), nej('avbruten', /lås är borta/));
  assert.deepEqual((await lista(db.admin)).map(({ version }) => version), [...grund.map(({ version }) => version), 910]);
});

test('ett upptaget lås säger det, och en bruten anslutning kastas med det första felet kvar', async (t) => {
  const db = await tom(t);
  const slappta: (boolean | undefined)[] = [];
  /** Klienten faller på satsen med texten. Är anslutningen bruten faller allt efter den också. */
  const faller = (text: string, code: string, bruten: boolean): Databaspool => ({
    ...db.migrator,
    async connect() {
      const klient = await db.migrator.connect();
      let borta = false;
      return {
        query(sql, varden) {
          if (!borta && !sql.includes(text)) return klient.query(sql, varden);
          borta = bruten;
          return Promise.reject(Object.assign(new Error('drivrutinens text'), { code: borta && !sql.includes(text) ? 'EPIPE' : code }));
        },
        release: (kasta) => (slappta.push(kasta), klient.release(kasta)),
      };
    },
  });
  await assert.rejects(installera(faller('pg_advisory_lock', '55P03', false), med(db.mal)), nej('upptagen', /En annan installation pågår/));
  await assert.rejects(installera(faller('CREATE SCHEMA identity', '57P01', true), med(db.mal)), nej('avbruten', /^001-baslinje föll \(57P01\)\./));
  assert.deepEqual(slappta, [true, true]);
  assert.deepEqual(await lista(db.admin), []);
  assert.equal((await installera(db.migrator, med(db.mal))).klar, true);
});

// Spärrar, rättigheter och ägare -----------------------------------------------------------------------------------

/** Triggrarna som skyddar pengar, skrivna för sig: tabell och namn. */
const PENGATRIGGRAR = [
  ['play.players', 'player_guard'],
  ['play.wallet_reservations', 'wallet_reservation_guard'],
  ['play.wallet_reservations', 'wallet_generation'],
  ['play.wallet_hands', 'wallet_hand_guard'],
  ['play.ledger', 'append_only'],
  ['play.ledger', 'append_only_truncate'],
] as const;

test('en spärr för pengar som är avstängd eller borta är ett hinder, och inget körs', async (t) => {
  const db = await tom(t);
  await installera(db.migrator, med(db.mal));
  /** Skadar databasen, läser planen och lagar den. */
  const hinder = async (skada: string, laga: string): Promise<readonly string[]> => {
    await db.admin.query(skada);
    const plan = await planera(db.som('lasning'));
    assert.equal(plan.klar, false, skada);
    await assert.rejects(installera(db.migrator, med(db.mal, [...grund, TIO])), nej('hinder'), skada);
    await db.admin.query(laga);
    assert.equal((await planera(db.migrator)).klar, true, laga);
    return plan.hinder;
  };
  for (const [tabell, namn] of PENGATRIGGRAR) {
    const [rad] = (
      await db.admin.query<{ sats: string }>(
        'SELECT pg_get_triggerdef(oid) AS sats FROM pg_trigger WHERE tgrelid = $1::regclass AND tgname = $2', [tabell, namn],
      )
    ).rows;
    const pa = `ALTER TABLE ${tabell} ENABLE TRIGGER ${namn}`;
    const avstangd = [`Avstängd spärr: ${namn} på ${tabell}.`];
    assert.deepEqual(await hinder(`ALTER TABLE ${tabell} DISABLE TRIGGER ${namn}`, pa), avstangd);
    assert.deepEqual(await hinder(`ALTER TABLE ${tabell} ENABLE REPLICA TRIGGER ${namn}`, pa), avstangd);
    assert.deepEqual(await hinder(`DROP TRIGGER ${namn} ON ${tabell}`, rad!.sats), [`Spärr för pengar saknas: ${namn} på ${tabell}.`]);
  }
  const nyckel = 'ADD CONSTRAINT ledger_source_key UNIQUE';
  const utanNyckel = ['Spärr för pengar saknas: ledger_source_key på play.ledger.'];
  const bort = 'ALTER TABLE play.ledger DROP CONSTRAINT ledger_source_key';
  assert.deepEqual(await hinder(bort, `ALTER TABLE play.ledger ${nyckel} (source_key)`), utanNyckel);
  // Rätt namn räcker inte: spärren ska också göra samma sak.
  assert.deepEqual(await hinder(`${bort}, ${nyckel} (id, source_key)`, `${bort}, ${nyckel} (source_key)`), utanNyckel);
  assert.deepEqual(
    await hinder(
      'CREATE OR REPLACE TRIGGER player_guard BEFORE UPDATE ON play.players FOR EACH ROW EXECUTE FUNCTION ops.append_only()',
      'CREATE OR REPLACE TRIGGER player_guard BEFORE UPDATE ON play.players FOR EACH ROW EXECUTE FUNCTION play.player_guard()',
    ),
    ['Spärr för pengar saknas: player_guard på play.players.'],
  );
});

test('varje avstängd trigger, oprövad regel och trasigt index i de fem schemana är ett hinder', async (t) => {
  const db = await tom(t);
  await installera(db.migrator, med(db.mal));
  const index = (helt: boolean): string => `UPDATE pg_index SET indisvalid = ${helt} WHERE indexrelid = 'studio.assets_sha256'::regclass`;
  const fall: [skada: string, laga: string, hinder: string[]][] = [
    [
      'ALTER TABLE identity.journal DISABLE TRIGGER append_only', 'ALTER TABLE identity.journal ENABLE TRIGGER append_only',
      ['Avstängd spärr: append_only på identity.journal.'],
    ],
    // ALL stänger också databasens egna triggrar, och då prövas inte de främmande nycklarna.
    [
      'ALTER TABLE play.player_breaks DISABLE TRIGGER ALL', 'ALTER TABLE play.player_breaks ENABLE TRIGGER ALL',
      ['Avstängd spärr: player_break_extends på play.player_breaks.', 'Avstängd spärr: player_breaks_player_id_fkey på play.player_breaks.'],
    ],
    [
      'ALTER TABLE publish.games ADD CONSTRAINT games_prov CHECK (revision > 0) NOT VALID', 'ALTER TABLE publish.games DROP CONSTRAINT games_prov',
      ['Oprövad regel: games_prov på publish.games.'],
    ],
    [index(false), index(true), ['Trasigt index: assets_sha256 på studio.assets.']],
  ];
  for (const [skada, laga, vantat] of fall) {
    await db.admin.query(skada);
    const plan = await planera(db.migrator);
    assert.deepEqual([plan.hinder, plan.klar], [vantat, false]);
    await db.admin.query(laga);
    assert.equal((await planera(db.migrator)).klar, true, laga);
  }
});

test('planen namnger en rättighet som saknas eller är för mycket, och körningen rättar den', async (t) => {
  const db = await tom(t);
  await installera(db.migrator, med(db.mal));
  await db.migrator.query('REVOKE SELECT ON play.ledger FROM webb');
  await db.migrator.query('GRANT DELETE ON play.ledger TO spelserver');
  const plan = await planera(db.migrator);
  assert.equal(plan.klar, false);
  assert.equal(plan.rattigheter.length, 2);
  for (const ord of [['webb', 'SELECT', 'play.ledger'], ['spelserver', 'DELETE', 'play.ledger']]) {
    assert.ok(plan.rattigheter.some((rad) => ord.every((ett) => rad.includes(ett))), ord.join(' '));
  }
  assert.equal((await installera(db.migrator, med(db.mal))).klar, true);
});

test('en annan ägare, ett schema utan lista och en tom lista är hinder', async (t) => {
  const db = await tom(t);
  await db.migrator.query('CREATE SCHEMA play');
  await assert.rejects(installera(db.migrator, med(db.mal)), nej('hinder', /Schemat play finns, men listan/));
  await db.migrator.query('DROP SCHEMA play');
  await installera(db.migrator, med(db.mal));
  await db.admin.query('CREATE TABLE play.frammande (id integer)');
  await assert.rejects(installera(db.migrator, med(db.mal)), nej('hinder', /Fel ägare: play\.frammande ägs av/));
  await db.admin.query('DROP TABLE play.frammande');
  assert.deepEqual((await planera(db.migrator)).hinder, []);

  const halv = await tom(t);
  await halv.migrator.query('CREATE SCHEMA ops; CREATE TABLE ops.schema_migrations (version integer, name text, checksum text)');
  await assert.rejects(installera(halv.migrator, med(halv.mal)), nej('hinder', /finns men är tom/));
});

// Riktig PostgreSQL ----------------------------------------------------------------------------------------------

test('två körningar samtidigt: varje fil körs en gång, och båda blir klara', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const mal: Mal = { vard: new URL(db.adress('migrator')).hostname, databas: db.namn, roll: 'migrator' };
  // Utan låset hade båda läst samma plan medan den första filen väntade.
  const filer = [...grund, fil('910-trog.sql', 'SELECT pg_sleep(0.3);')];
  const planer = await Promise.all([1, 2].map(() => installera(db.som('migrator'), med(mal, filer))));
  assert.deepEqual(planer.map(({ klar }) => klar), [true, true]);
  assert.deepEqual((await lista(db.admin)).map(({ version }) => version), filer.map(({ version }) => version));
});

test('en körning väntar på den som har låset, och fel värd nekas', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const migrator = db.som('migrator');
  const { mal } = await planera(migrator);
  assert.equal(mal.vard, new URL(db.adress('migrator')).hostname);
  await assert.rejects(installera(migrator, med({ ...mal, vard: 'en.annan.example' })), nej('hinder', /Fel värd/));

  const annan = await db.som('migrator').connect();
  await annan.query('BEGIN');
  await annan.query('SELECT pg_advisory_xact_lock($1::integer, $2::integer)', [0x53435554, 0x494e5354]);
  let klar = false;
  const korning = installera(migrator, med(mal)).then((plan) => ((klar = true), plan));
  // Vänta tills körningen verkligen står i kö på låset.
  for (let forsok = 0; ; forsok += 1) {
    const { rows } = await db.admin.query(`SELECT FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
      AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`);
    if (rows.length > 0) break;
    assert.ok(forsok < 1200 && !klar, 'körningen frågade aldrig efter låset');
    await vanta(25);
  }
  assert.deepEqual(await lista(db.admin), []);
  await annan.query('COMMIT');
  annan.release();
  assert.equal((await korning).klar, true);
});
