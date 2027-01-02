// Rollfilerna, matrisen och jämförelsen mot PGlite (PostgreSQL 18). Provet visar att filerna och matrisen säger samma
// sak, att filerna går att köra om av en roll utan superrättigheter, vad de nekar och att en skillnad får ett namn.
// Inloggning, lösenord och lås mellan två anslutningar provas i roller-nekas.test.ts.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Databaspool, Rad, Roll, Svar } from '@scout/grund-databas';
import { FUNKTIONER, jamforRattigheter, lasRollfil, MATRIS, ROLLER, type Rollfil } from '@scout/grund-databas/roller';
import { nyPglite } from '@scout/prov-databas';

const SCHEMAN = ['identity', 'play', 'publish', 'studio', 'ops'];
const TJANSTER = ROLLER.filter((roll) => roll !== 'migrator');
const FILER: readonly Rollfil[] = ['01-roller', '02-overlamning', '03-rattigheter', '04-kontroll'];

/** Kör texten som en roll som provet har skapat själv. som() känner bara de sex rollerna. */
const korSom = (superanvandare: Databaspool, roll: string, sql: string): Promise<Svar> =>
  superanvandare.query(`SET SESSION AUTHORIZATION ${roll};\n${sql}`);

/** Alla rättigheter som de står i katalogen: scheman, tabeller, kolumner, funktioner, databasen, förval och medlemskap. */
async function ogonblicksbild(pool: Databaspool): Promise<Rad[]> {
  const { rows } = await pool.query(
    `SELECT 'schema ' || nspname AS vad, nspacl::text AS ratt FROM pg_namespace WHERE nspname !~ '^pg_'
     UNION ALL SELECT 'tabell ' || c.oid::regclass::text, relacl::text FROM pg_class c JOIN pg_namespace n ON n.oid = relnamespace WHERE nspname = ANY ($1::text[])
     UNION ALL SELECT 'kolumn ' || a.attrelid::regclass::text || '.' || attname, attacl::text FROM pg_attribute a WHERE attacl IS NOT NULL
     UNION ALL SELECT 'funktion ' || p.oid::regprocedure::text, proacl::text FROM pg_proc p JOIN pg_namespace n ON n.oid = pronamespace WHERE nspname = ANY ($1::text[])
     UNION ALL SELECT 'databasen ' || datname, datacl::text FROM pg_database
     UNION ALL SELECT 'förval ' || defaclrole::regrole::text || defaclobjtype::text, defaclacl::text FROM pg_default_acl
     UNION ALL SELECT 'medlem ' || member::regrole::text || ' i ' || roleid::regrole::text, concat(admin_option, inherit_option, set_option) FROM pg_auth_members
     UNION ALL SELECT 'roll ' || rolname, concat_ws(' ', rolsuper, rolcreatedb, rolcreaterole, rolcanlogin, rolconfig::text) FROM pg_roles
     ORDER BY 1, 2`,
    [SCHEMAN],
  );
  return rows;
}

/** En databas där de sex rollerna inte finns än, ägd av en roll som bara får skapa roller och databaser. */
async function utanRoller(t: TestContext): Promise<Databaspool> {
  const { pool } = await nyPglite(t, { tom: true });
  const [rad] = (await pool.query<{ databas: string }>('SELECT current_database()::text AS databas')).rows;
  await pool.query(`ALTER DATABASE ${rad!.databas} OWNER TO CURRENT_USER; DROP OWNED BY ${ROLLER.join(', ')}; DROP ROLE ${ROLLER.join(', ')};
    CREATE ROLE skaparen LOGIN CREATEROLE CREATEDB; ALTER DATABASE ${rad!.databas} OWNER TO skaparen`);
  return pool;
}

test('SQL-filen ger precis matrisen, läst på två sätt', async (t) => {
  const { pool, som } = await nyPglite(t);
  assert.deepEqual(await jamforRattigheter(som('lasning')), []);

  // Facit utan jamfor.ts: PostgreSQL:s egna vyer över det som är utdelat. En kolumnlista står bara i den andra vyn.
  const { rows } = await pool.query<{ rad: string }>(
    `SELECT DISTINCT grantee || ' ' || privilege_type || ' ' || table_schema || '.' || table_name AS rad
       FROM information_schema.table_privileges WHERE table_schema = ANY ($1::text[]) AND grantee <> 'migrator'
     UNION SELECT DISTINCT c.grantee || ' ' || c.privilege_type || ' ' || c.table_schema || '.' || c.table_name || '.' || c.column_name
       FROM information_schema.column_privileges c WHERE c.table_schema = ANY ($1::text[]) AND c.grantee <> 'migrator'
         AND NOT EXISTS (SELECT FROM information_schema.table_privileges h WHERE h.grantee = c.grantee
           AND h.privilege_type = c.privilege_type AND h.table_schema = c.table_schema AND h.table_name = c.table_name)`,
    [SCHEMAN],
  );
  const matrisen = Object.entries(MATRIS).flatMap(([tabell, perRoll]) =>
    Object.entries(perRoll).flatMap(([roll, ratter]) =>
      Object.entries(ratter).flatMap(([ratt, omfang]) =>
        omfang === true ? [`${roll} ${ratt} ${tabell}`] : omfang.map((kolumn) => `${roll} ${ratt} ${tabell}.${kolumn}`))));
  assert.deepEqual(rows.map(({ rad }) => rad).sort(), matrisen.sort());
});

test('de hårda gränserna gäller även om SQL-filen och matrisen ändras tillsammans', async (t) => {
  const { pool } = await nyPglite(t);
  // Vilka tjänster som når minst en kolumn. DELETE finns bara för hela tabellen.
  const vilka = async (ratter: string, villkor: string): Promise<string[]> =>
    (
      await pool.query<{ roll: string }>(
        `SELECT DISTINCT r.rolname::text AS roll FROM pg_roles r CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
         WHERE r.rolname = ANY ($1::text[]) AND n.nspname = ANY ($2::text[]) AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND (${villkor})
           AND (has_column_privilege(r.oid, c.oid, a.attnum, $3) OR ($4 AND has_table_privilege(r.oid, c.oid, 'DELETE'))) ORDER BY 1`,
        [TJANSTER, SCHEMAN, ratter, ratter !== 'SELECT'],
      )
    ).rows.map(({ roll }) => roll);
  const LASA = 'SELECT';
  const SKRIVA = 'INSERT, UPDATE';
  const ALLT = 'SELECT, INSERT, UPDATE';

  assert.deepEqual(await vilka(SKRIVA, "n.nspname = 'play'"), ['spelserver'], 'Bara spelservern ändrar pengar, bord och rundor.');
  assert.deepEqual(await vilka(LASA, "(n.nspname, c.relname) = ('play', 'tables') AND a.attname IN ('state', 'presentation')"), ['spelserver'],
    'Den oöppnade skon ligger i state.');
  assert.deepEqual(await vilka(ALLT, "n.nspname = 'identity' AND (a.attname LIKE 'password%' OR c.relname IN ('account_logins', 'account_tokens'))"),
    ['webb'], 'Lösenord, inloggningsnamn och engångslänkar.');
  assert.deepEqual(await vilka(ALLT, "n.nspname = 'studio' AND c.relname LIKE 'person%'"), ['dealerworker', 'studio'], 'Personerna.');
  assert.deepEqual(await vilka(SKRIVA, "(n.nspname, c.relname) = ('studio', 'dealer_versions') AND a.attname LIKE 'review%'"), ['studio'],
    'En person godkänner dockan i studion. Dealerworkern lägger till den utan att röra granskningen.');
  assert.deepEqual(await vilka(ALLT, "(n.nspname, c.relname) = ('publish', 'game_addresses')"), ['lasning', 'studio', 'webb'],
    'Adressen når aldrig spelservern.');
  assert.deepEqual((await vilka(ALLT, "n.nspname IN ('identity', 'play', 'publish')")).filter((roll) => roll === 'dealerworker'), [],
    'Dealerworkern når varken konton, pengar eller spel.');
  const DEALERN = "c.relname = 'scene_versions' AND a.attname IN ('scene_id', 'version', 'dealer_id', 'film_dealer_id')";
  assert.deepEqual((await vilka(ALLT, `n.nspname = 'studio' AND NOT (${DEALERN})`)).filter((roll) => roll === 'spelserver'), [],
    'Spelservern läser vilken dealer en scenversion visar, och inget annat i studion.');
  assert.deepEqual(await vilka(SKRIVA, "n.nspname = 'studio'"), ['dealerworker', 'studio'], 'Varken spelservern eller webben skriver i studion.');
  assert.deepEqual((await vilka(SKRIVA, 'true')).filter((roll) => roll === 'lasning'), [], 'lasning skriver aldrig.');
  assert.deepEqual(await vilka(ALLT, "(n.nspname, c.relname) IN (('studio', 'dealer_files'), ('studio', 'dealer_version_checks'))"), ['dealerworker', 'studio'],
    'Allt som hör till en dealer, också det som ingen spelare får se.');
  assert.deepEqual(await vilka(SKRIVA, "(n.nspname, c.relname) = ('studio', 'persons')"), ['studio'], 'Bara studion börjar en radering.');
  assert.deepEqual(await vilka('UPDATE', "(n.nspname, c.relname, a.attname) = ('studio', 'persons', 'erased_at')"), [], 'Ingen roll avslutar den för hand.');

  assert.deepEqual(await vilka(ALLT, "n.nspname = 'studio' AND c.relname IN ('clip_cards', 'clip_choices')"), ['studio'],
    'Klippkorten och klippvalen är bara studions.');
  assert.deepEqual(await vilka('UPDATE', "n.nspname = 'studio' AND c.relname = 'clip_choices' AND a.attname IN ('dealer_id', 'motion_id', 'motion_version', 'clip_id', 'sha256')"),
    [], 'Valet byter aldrig klipp, avtryck eller dealer.');

  const ANKARBILD = "(n.nspname, c.relname) = ('studio', 'film_anchor_images')";
  assert.deepEqual(await vilka(ALLT, ANKARBILD), ['dealerworker', 'studio'], 'Ankarbilderna når aldrig webben eller spelservern.');
  assert.deepEqual(await vilka(SKRIVA, `${ANKARBILD} AND a.attname LIKE 'review%'`), ['studio'], 'En person granskar bilden i studion.');
  assert.deepEqual(await vilka('INSERT', ANKARBILD), ['dealerworker'], 'Bara dealerworkern lägger till en ankarbild.');

  const TAGNING = "n.nspname = 'studio' AND c.relname LIKE 'film\\_take%'";
  const SNITTET = "(n.nspname, c.relname) = ('studio', 'film_clips') AND a.attname IN ('take_id', 'cut_version', 'cut_position')";
  assert.deepEqual(await vilka(ALLT, `${TAGNING} OR ${SNITTET}`), ['dealerworker', 'studio'],
    'Tagningarna, stillbilderna, snitten och klippets pekare når aldrig webben eller spelservern.');
  assert.deepEqual(await vilka('INSERT', `${TAGNING} AND c.relname <> 'film_take_cuts'`), ['dealerworker'], 'Bara dealerworkern lägger till filerna.');
  assert.deepEqual(await vilka('INSERT', SNITTET), ['dealerworker', 'studio'], 'Jobbet säger vilket snitt klippet är kapat ur.');
  assert.deepEqual(await vilka('UPDATE', SNITTET), [], 'Klippet byter aldrig snitt.');
  assert.deepEqual(await vilka(SKRIVA, "(n.nspname, c.relname) = ('studio', 'film_clips') AND (a.attname IN ('rights', 'remarks') OR a.attname LIKE 'review%')"), ['studio'],
    'En person avgör rättigheten och granskar klippet i studion.');
  assert.deepEqual(await vilka('UPDATE', TAGNING), ['studio'], 'En person tar bort tagningen i studion.');
  assert.deepEqual(await vilka('UPDATE', `${TAGNING} AND a.attname NOT IN ('removed_at', 'removed_by')`), [], 'Resten är fast.');

  const BYGGE = "n.nspname = 'studio' AND c.relname LIKE 'doll\\_build%'";
  assert.deepEqual(await vilka(ALLT, BYGGE), ['dealerworker', 'studio'], 'Byggena och deras filer når aldrig webben eller spelservern.');
  assert.deepEqual(await vilka(SKRIVA, `${BYGGE} AND c.relname = 'doll_builds'`), ['studio'], 'Bara studion startar och stänger ett bygge.');
  assert.deepEqual(await vilka(SKRIVA, `${BYGGE} AND a.attname LIKE 'chosen%'`), ['studio'], 'En person väljer filen i studion.');
  assert.deepEqual(await vilka('UPDATE', BYGGE), ['studio'], 'Dealerworkern lägger till filer men ändrar inga.');
  assert.deepEqual(await vilka('UPDATE', `${BYGGE} AND a.attname NOT IN ('closed_at', 'chosen_at', 'chosen_by')`), [], 'Resten är fast.');
  assert.deepEqual(await vilka(SKRIVA, "(n.nspname, c.relname, a.attname) = ('studio', 'person_inputs', 'selected')"), ['studio'],
    'En person väljer underlaget i studion.');

  // Två funktioner som kör med ägarens rätt. Raderingen går inte att ångra: bara arbetaren får köra den, och aldrig den som
  // begär den. Den andra läser bord och rundor åt studion, som inte når play.
  const farKora = async (funktion: string): Promise<string[]> =>
    (
      await pool.query<{ roll: string }>(
        `SELECT rolname::text AS roll FROM pg_roles WHERE rolname = ANY ($1::text[]) AND has_function_privilege(oid, $2, 'EXECUTE') ORDER BY 1`,
        [TJANSTER, funktion],
      )
    ).rows.map(({ roll }) => roll);
  assert.deepEqual(await farKora('studio.erase_person(uuid, uuid)'), ['dealerworker']);
  assert.deepEqual(await farKora('publish.older_versions_in_use(uuid[])'), ['studio']);
});

test('varje tabell och vy har en rad i matrisen, och matrisen nämner inget som inte finns', async (t) => {
  const { pool } = await nyPglite(t);
  const { rows } = await pool.query<{ namn: string }>(
    `SELECT n.nspname || '.' || c.relname AS namn FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = ANY ($1::text[]) AND c.relkind IN ('r', 'p', 'v', 'm', 'f')`,
    [SCHEMAN],
  );
  assert.deepEqual(rows.map(({ namn }) => namn).sort(), Object.keys(MATRIS).sort());

  const funktioner = await pool.query<{ namn: string }>(
    `SELECT DISTINCT n.nspname || '.' || p.proname AS namn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = ANY ($1::text[]) AND p.prorettype <> 'trigger'::regtype`,
    [SCHEMAN],
  );
  assert.deepEqual(funktioner.rows.map(({ namn }) => namn).sort(), Object.keys(FUNKTIONER).sort());
});

test('filerna går att köra om och ändrar då ingenting', async (t) => {
  const { pool, som } = await nyPglite(t);
  // Rollen som byggde provdatabasen är den enda som får dela ut rollerna.
  const [byggare] = (await pool.query<{ roll: string }>(
    `SELECT DISTINCT member::regrole::text AS roll FROM pg_auth_members WHERE roleid = 'migrator'::regrole`)).rows;
  const fore = await ogonblicksbild(pool);
  for (let varv = 0; varv < 2; varv += 1) {
    await korSom(pool, byggare!.roll, await lasRollfil('01-roller'));
    await korSom(pool, byggare!.roll, await lasRollfil('02-overlamning'));
    await som('migrator').query(await lasRollfil('03-rattigheter'));
  }
  assert.deepEqual(await ogonblicksbild(pool), fore);
  assert.deepEqual(await jamforRattigheter(som('lasning')), []);
});

test('kontrollfilen läser bara, går att köra som lasning och visar inga avvikelser', async (t) => {
  const { som } = await nyPglite(t);
  const fragor = (await lasRollfil('04-kontroll')).split(/;\n/).filter((del) => /^\s*[A-Z]/m.test(del));
  assert.equal(fragor.length, 9);
  const klient = await som('lasning').connect();
  const svar: Svar[] = [];
  try {
    await klient.query('BEGIN READ ONLY');
    for (const fraga of fragor) svar.push(await klient.query(fraga));
  } finally {
    klient.release();
  }
  assert.deepEqual(svar.map(({ command }) => command), fragor.map(() => 'SELECT'));

  const [, roller, medlemmar, agare, scheman, tabeller, avvikelser, funktioner, forval] = svar.map(({ rows }) => rows);
  assert.deepEqual(roller, ROLLER.map((roll) => ({
    roll, finns: true, login: true, utokade: '', medlem_i: null,
    installningar: roll === 'migrator' ? null
      : `statement_timeout=15s, lock_timeout=5s${roll === 'lasning' ? ', default_transaction_read_only=on' : ''}`,
  })));
  assert.equal(medlemmar!.length, ROLLER.length);
  for (const rad of medlemmar!) assert.deepEqual([rad['delar_ut'], rad['arver'], rad['kan_bli']], [true, false, false]);
  assert.deepEqual([...new Set(agare!.map((rad) => rad['agare']))], ['migrator']);
  assert.deepEqual(scheman, [
    ['PUBLIC', false, null],
    ['dealerworker', true, 'ops, studio'],
    ['lasning', true, 'identity, ops, play, publish'],
    ['spelserver', true, 'identity, ops, play, publish, studio'],
    ['studio', true, 'identity, ops, publish, studio'],
    ['webb', true, 'identity, ops, play, publish, studio'],
  ].map(([roll, ansluta, anvander]) => ({ roll, ansluta, skapa: false, tillfalliga: false, anvander, skapa_i_scheman: null })));
  assert.ok(tabeller!.some((rad) => rad['tabell'] === 'play.tables' && rad['roll'] === 'webb'
    && rad['rattigheter'] === 'SELECT (id, operator_id, game_id, table_no, game_version, phase, updated_at)'));
  assert.deepEqual(avvikelser, []);
  // Triggrarnas funktioner står inte i FUNKTIONER och får inte köras av någon.
  assert.ok(funktioner!.length > Object.keys(FUNKTIONER).length);
  for (const { funktion, far_kora, installningar } of funktioner!) {
    const roller = FUNKTIONER[String(funktion).replace(/\(.*/, '')] ?? [];
    assert.deepEqual([far_kora, installningar !== null], [[...roller].sort().join(', ') || null, true], String(funktion));
  }
  assert.deepEqual(forval, [{ skapare: 'migrator', schema: null, slag: 'f', rattigheter: '{migrator=X/migrator}' }]);
});

test('samma sex roller och fem scheman i alla filer', async () => {
  const listor = (text: string): string[][] =>
    [...text.matchAll(/(?:ARRAY\[|IN \()((?:'[a-z]+'(?:, )?)+)[\])]/g)].map(([, lista]) => lista!.replaceAll("'", '').split(', '));
  const sorterad = (lista: readonly string[]): string => [...lista].sort().join(' ');
  const kanda = new Set([ROLLER, TJANSTER, SCHEMAN].map(sorterad));
  for (const fil of FILER) {
    const roll = listor(await lasRollfil(fil)).filter((lista) => lista.some((namn) => [...ROLLER, ...SCHEMAN].includes(namn)));
    assert.ok(roll.length > 0, `${fil} räknar upp rollerna`);
    for (const lista of roll) assert.ok(kanda.has(sorterad(lista)), `${fil}: ${lista.join(', ')}`);
  }
});

test('rollerna skapas i ett tomt kluster, och rättigheterna väntar på överlämningen och schemat', async (t) => {
  const pool = await utanRoller(t);
  const [databas] = (await pool.query<{ namn: string }>('SELECT current_database()::text AS namn')).rows;
  await assert.rejects(korSom(pool, 'skaparen', await lasRollfil('02-overlamning')), /overlamning_roll_saknas: dealerworker, lasning, migrator/);
  await korSom(pool, 'skaparen', await lasRollfil('01-roller'));

  const { rows } = await pool.query(
    `SELECT rolname::text AS roll, rolcanlogin AS login, rolpassword AS losenord,
       rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls AS utokad
     FROM pg_authid WHERE rolname = ANY ($1::text[]) ORDER BY 1`,
    [ROLLER],
  );
  assert.deepEqual(rows, [...ROLLER].sort().map((roll) => ({ roll, login: true, losenord: null, utokad: false })));

  // Före överlämningen: rättigheterna nekas, och CREATEROLE räcker inte för att byta ägare.
  await assert.rejects(korSom(pool, 'migrator', await lasRollfil('03-rattigheter')), /rattigheter_fel_databas: .* ägs av skaparen/);
  await assert.rejects(korSom(pool, 'skaparen', `ALTER DATABASE ${databas!.namn} OWNER TO migrator`), /must be able to SET ROLE/);

  const medlemmar = async (): Promise<Rad[]> => (await pool.query('SELECT * FROM pg_auth_members ORDER BY oid')).rows;
  const fore = await medlemmar();
  await korSom(pool, 'skaparen', await lasRollfil('02-overlamning'));
  assert.deepEqual(await medlemmar(), fore, 'överlämningen lämnar tillbaka rätten den tog');
  const [agare] = (await pool.query(
    `SELECT datdba::regrole::text AS agare, datacl::text AS ratt FROM pg_database WHERE datname = current_database()`)).rows;
  assert.equal(agare!['agare'], 'migrator');
  assert.match(String(agare!['ratt']), /skaparen=c\/migrator/, 'den som lämnade över kan fortfarande ansluta');
  assert.doesNotMatch(String(agare!['ratt']), /[{,]=/, 'PUBLIC har inget');

  // Före schemat.
  await assert.rejects(korSom(pool, 'migrator', await lasRollfil('03-rattigheter')), /rattigheter_schema_saknas: identity, ops, play, publish, studio/);
  assert.deepEqual((await jamforRattigheter(pool)).filter((rad) => rad.startsWith('saknas')), SCHEMAN.map((schema) => `saknas: schemat ${schema}`));
});

test('fel databas, fel roll och en roll med för höga rättigheter nekas', async (t) => {
  await t.test('fel databas', async (t) => {
    const pool = await utanRoller(t);
    await korSom(pool, 'skaparen', await lasRollfil('01-roller'));
    await pool.query('CREATE ROLE annan LOGIN CREATEROLE CREATEDB');
    await assert.rejects(korSom(pool, 'annan', await lasRollfil('02-overlamning')), /overlamning_fel_databas: .* ägs av skaparen, inte av annan/);
    // En äldre databas i samma kluster: skaparen äger den, men tabellerna är någon annans.
    await pool.query('CREATE SCHEMA gammalt; CREATE TABLE gammalt.saldon (id int)');
    await assert.rejects(korSom(pool, 'skaparen', await lasRollfil('02-overlamning')), /overlamning_fel_databas: .* migrators: gammalt\.saldon/);
  });

  await t.test('fel roll', async (t) => {
    const { pool, som } = await nyPglite(t);
    await assert.rejects(som('webb').query(await lasRollfil('01-roller')), /roller_kraver_createrole: webb/);
    await assert.rejects(som('migrator').query(await lasRollfil('02-overlamning')), /overlamning_kraver_createrole: migrator/);
    await assert.rejects(som('webb').query(await lasRollfil('03-rattigheter')), /rattigheter_kor_som_migrator: .* inte webb/);
    await assert.rejects(pool.query(await lasRollfil('03-rattigheter')), /rattigheter_kor_som_migrator/, 'inte ens superanvändaren');
  });

  for (const [vad, sql, fel] of [
    ['medlem i en roll som läser allt', 'GRANT pg_read_all_data TO lasning', /roller_osaker_roll: lasning är medlem i en annan roll/],
    ['medlem i en av de andra', 'GRANT migrator TO webb', /roller_osaker_roll: webb är medlem i en annan roll/],
    ['CREATEROLE', 'ALTER ROLE studio CREATEROLE', /roller_osaker_roll: studio har ett utökat attribut/],
    ['migrator som superanvändare', 'ALTER ROLE migrator SUPERUSER', /roller_osaker_roll: migrator har ett utökat attribut/],
    ['äger en tabell', 'ALTER TABLE studio.jobs OWNER TO dealerworker', /roller_osaker_roll: dealerworker äger objekt/],
    ['utan inloggning', 'ALTER ROLE spelserver NOLOGIN', /roller_osaker_roll: spelserver saknar LOGIN/],
  ] as const) {
    await t.test(vad, async (t) => {
      const { pool } = await nyPglite(t);
      await pool.query(sql);
      await assert.rejects(pool.query(await lasRollfil('01-roller')), fel);
    });
  }

  await t.test('ett objekt som någon annan äger', async (t) => {
    const { pool, som } = await nyPglite(t);
    await pool.query('CREATE TABLE play.frammande (id int)');
    await assert.rejects(som('migrator').query(await lasRollfil('03-rattigheter')), /rattigheter_fel_agare: play\.frammande/);
    assert.match((await jamforRattigheter(som('lasning'))).join('\n'), /^fel ägare: play\.frammande ägs av /m);
  });
});

test('en tabell utan rad i matrisen är stängd för alla', async (t) => {
  const { som } = await nyPglite(t);
  const nekad = (roll: Roll, sql: string): Promise<void> => assert.rejects(som(roll).query(sql), { code: '42501' }, `${roll}: ${sql}`);
  await som('migrator').query(`CREATE TABLE play.framtida (id bigserial PRIMARY KEY, text text);
    CREATE FUNCTION play.framtida_funktion() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'`);
  const stangd = async (): Promise<void> => {
    for (const roll of TJANSTER) {
      await nekad(roll, 'SELECT text FROM play.framtida');
      await nekad(roll, `INSERT INTO play.framtida (text) VALUES ('x')`);
      await nekad(roll, `SELECT nextval('play.framtida_id_seq')`);
      await nekad(roll, 'SELECT play.framtida_funktion()');
    }
    assert.deepEqual(await jamforRattigheter(som('lasning')), []);
  };
  await stangd();

  // Någon öppnar den för hand, och ber dessutom om att allt nytt ska vara öppet. Nästa körning stänger igen.
  await som('migrator').query(`GRANT ALL ON play.framtida TO PUBLIC; GRANT SELECT (text) ON play.framtida TO webb;
    GRANT ALL ON FUNCTION play.framtida_funktion() TO spelserver;
    ALTER DEFAULT PRIVILEGES IN SCHEMA play GRANT SELECT ON TABLES TO webb;
    ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO PUBLIC`);
  const oppen = await jamforRattigheter(som('lasning'));
  assert.ok(oppen.includes('för mycket: webb får SELECT på nya play.tabeller'));
  assert.ok(oppen.includes('för mycket: PUBLIC får EXECUTE på nya funktioner'));
  assert.ok(oppen.includes('för mycket: PUBLIC DELETE på play.framtida'));
  assert.ok(oppen.includes('för mycket: spelserver EXECUTE på funktionen play.framtida_funktion()'));
  await som('migrator').query(await lasRollfil('03-rattigheter'));
  await som('migrator').query('CREATE TABLE play.annu_en (id int)');
  await nekad('webb', 'SELECT id FROM play.annu_en');
  await stangd();
});

test('en rättighet som saknas eller är för mycket får ett namn, och nästa körning lagar den', async (t) => {
  const { pool, som } = await nyPglite(t);
  await pool.query('CREATE ROLE granskaren LOGIN');
  const fall: readonly (readonly [string, readonly string[]])[] = [
    ['REVOKE SELECT ON play.players FROM webb', ['saknas: webb SELECT på play.players']],
    ['REVOKE UPDATE (last_seen_at) ON identity.accounts FROM spelserver', ['saknas: spelserver UPDATE på identity.accounts (last_seen_at)']],
    ['REVOKE USAGE ON SCHEMA studio FROM dealerworker', ['saknas: dealerworker USAGE på schemat studio']],
    // En extra rättighet per roll.
    ['GRANT INSERT ON publish.games TO spelserver', ['för mycket: spelserver INSERT på publish.games']],
    ['GRANT UPDATE (balance_minor) ON play.players TO webb', ['för mycket: webb UPDATE på play.players (balance_minor)']],
    ['GRANT SELECT (password_hash) ON identity.accounts TO studio', ['för mycket: studio SELECT på identity.accounts (password_hash)']],
    ['GRANT INSERT ON studio.jobs TO dealerworker', ['för mycket: dealerworker INSERT på studio.jobs']],
    ['GRANT SELECT ON play.tables TO lasning', ['för mycket: lasning SELECT på play.tables']],
    // Från kolumner till hela tabellen, och tvärtom.
    ['GRANT SELECT ON studio.scenes TO webb', ['för mycket: webb SELECT på studio.scenes']],
    ['REVOKE SELECT ON play.ledger FROM webb; GRANT SELECT (id) ON play.ledger TO webb', ['saknas: webb SELECT på play.ledger']],
    // Rättigheter som inte finns i matrisen, och mottagare utanför de sex.
    ['GRANT TRUNCATE, TRIGGER ON play.ledger TO spelserver', ['för mycket: spelserver TRIGGER på play.ledger', 'för mycket: spelserver TRUNCATE på play.ledger']],
    ['GRANT CREATE ON SCHEMA play TO spelserver', ['för mycket: spelserver CREATE på schemat play']],
    ['GRANT EXECUTE ON FUNCTION identity.create_first_scout_account TO webb',
      ['för mycket: webb EXECUTE på funktionen identity.create_first_scout_account(p_name_key text, p_display_name text, p_password_salt text, p_password_hash text)']],
    // Namnet med argumenten är längre än 63 tecken, som är gränsen för PostgreSQL:s typ name.
    ['REVOKE EXECUTE ON FUNCTION play.create_player FROM webb',
      ['saknas: webb EXECUTE på funktionen play.create_player(p_id uuid, p_operator_id uuid, p_name_key text, p_email text, p_display_name text, p_locale text, p_password_salt text, p_password_hash text, p_actor_id uuid)']],
    ['GRANT USAGE ON SCHEMA studio TO granskaren; GRANT SELECT (label) ON studio.persons TO granskaren',
      ['för mycket: granskaren SELECT på studio.persons (label)', 'för mycket: granskaren USAGE på schemat studio']],
    // Kolumnen fick sitt värde ur en egen sekvens. INSERT nekas utan rätt på den.
    ['CREATE SEQUENCE play.prov_seq OWNED BY play.table_ticks.tick_id', ['saknas: spelserver USAGE på sekvensen play.prov_seq']],
  ];
  for (const [sql, vantat] of fall) {
    await som('migrator').query(sql);
    assert.deepEqual(await jamforRattigheter(som('lasning')), vantat, sql);
    if (sql.startsWith('CREATE SEQUENCE')) await som('migrator').query('DROP SEQUENCE play.prov_seq');
    await som('migrator').query(await lasRollfil('03-rattigheter'));
    assert.deepEqual(await jamforRattigheter(som('lasning')), [], `lagad efter: ${sql}`);
  }

  // Det som rollfil 3 inte lagar: attribut, medlemskap och en tabell eller roll som är borta.
  await pool.query('ALTER ROLE studio CREATEDB; GRANT granskaren TO webb');
  assert.deepEqual(await jamforRattigheter(som('lasning')), ['för mycket: studio har CREATEDB', 'för mycket: webb är medlem i granskaren']);
  await pool.query('ALTER ROLE studio NOCREATEDB; REVOKE granskaren FROM webb; DROP TABLE play.player_breaks; DROP OWNED BY lasning; DROP ROLE lasning');
  assert.deepEqual(await jamforRattigheter(som('webb')), ['saknas: rollen lasning', 'saknas: tabellen play.player_breaks']);
});
