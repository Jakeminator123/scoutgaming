// Ögonblicksbilden av databasen: att den stämmer, att den bara läser, och att ingen rad lämnar databasen.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { lasSchemafiler } from '../installera.ts';
import { INSTALLATIONSLAS } from '../kommando.ts';
import { jamforBilder, taBild, type Bild } from '../ogonblicksbild.ts';
import { ROLLER } from '../roller/index.ts';
import type { Databaspool, Klient } from '../typer.ts';

const filer = (await lasSchemafiler()).map(({ version, namn, kontrollsumma }) => ({ version, namn, kontrollsumma }));

/** Samma pool, med ett ingrepp före varje fråga som går genom en klient. */
const medIngrepp = (pool: Databaspool, ingrepp: (klient: Klient, sql: string) => Promise<unknown>): Databaspool => ({
  ...pool,
  query: () => Promise.reject(new Error('bilden läses i en enda transaktion')),
  async connect() {
    const klient = await pool.connect();
    return {
      async query(sql, varden) {
        await ingrepp(klient, sql);
        return klient.query(sql, varden);
      },
      release: (kasta) => klient.release(kasta),
    };
  },
});

test('bilden stämmer med databasen: filerna, rollerna, varje tabell och antalet rader', async (t) => {
  const { pool, som } = await nyPglite(t);
  const tom = await taBild(som('migrator'));
  assert.deepEqual([tom.databas, tom.roll], ['scoutprov', 'migrator']);
  assert.deepEqual(tom.filer, filer);
  assert.deepEqual(tom.roller.map(({ namn }) => namn), [...ROLLER].sort());
  const { rows } = await pool.query<{ namn: string }>(
    `SELECT table_schema || '.' || table_name AS namn FROM information_schema.tables
       WHERE table_type = 'BASE TABLE' AND table_schema IN ('identity', 'play', 'publish', 'studio', 'ops')`,
  );
  assert.deepEqual(Object.keys(tom.tabeller), rows.map(({ namn }) => namn).sort());
  // En ny databas har bara husets bolag och listan över körda filer.
  const fyllda = Object.entries(tom.tabeller).filter(([, { rader }]) => rader > 0).map(([namn, { rader }]) => [namn, rader]);
  assert.deepEqual(fyllda, [['identity.operators', 1], ['ops.schema_migrations', filer.length]]);

  await laggInFixtur(pool);
  const bild = await taBild(som('migrator'));
  const konton = Object.keys(ID.konton).length;
  const spelare = Object.keys(ID.spelare).length;
  assert.deepEqual([bild.tabeller['identity.accounts']?.rader, bild.tabeller['play.players']?.rader], [konton + spelare, spelare]);
  assert.ok(jamforBilder(tom, bild).includes(`Tabellen play.players: 0 rader före, ${spelare} efter.`));
});

test('två bilder av samma databas är lika, också när anslutningarna har olika inställningar', async (t) => {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  const forsta = await taBild(som('migrator'));
  const annan = medIngrepp(som('migrator'), async (klient, sql) => {
    if (sql.startsWith('BEGIN')) await klient.query(`SET TimeZone = 'Asia/Tokyo'; SET extra_float_digits = -3`);
  });
  const andra = await taBild(annan);
  assert.deepEqual({ ...andra, tid: '' }, { ...forsta, tid: '' });
  assert.deepEqual(jamforBilder(forsta, andra), []);
});

test('en ny, en borttagen och en ändrad rad syns, och inget annat', async (t) => {
  const { pool, som } = await nyPglite(t);
  await pool.query('CREATE TABLE ops.prov (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, belopp integer); ALTER TABLE ops.prov OWNER TO migrator');
  const ta = (): Promise<Bild> => taBild(som('migrator'));
  const bilder = [await ta()];
  for (const sats of [
    'INSERT INTO ops.prov (belopp) VALUES (1), (2)',
    'UPDATE ops.prov SET belopp = 3 WHERE id = 1',
    // Raden flyttar sig i tabellen, men innehållet är detsamma som före.
    'UPDATE ops.prov SET belopp = belopp WHERE id = 1',
    'DELETE FROM ops.prov WHERE id = 2',
  ]) {
    await pool.query(sats);
    bilder.push(await ta());
  }
  const steg = bilder.slice(1).map((bild, nr) => jamforBilder(bilder[nr]!, bild));
  assert.deepEqual(steg, [
    ['Tabellen ops.prov: 0 rader före, 2 efter.', 'Serien ops.prov_id_seq: oanvänd före, 2 efter.'],
    ['Tabellen ops.prov: 2 rader både före och efter, men innehållet skiljer.'],
    [],
    ['Tabellen ops.prov: 2 rader före, 1 efter.'],
  ]);
});

test('jämförelsen namnger filer, roller och tabeller som saknas eller skiljer', async (t) => {
  const bild = await taBild((await nyPglite(t)).som('migrator'));
  const [forsta, ...resten] = bild.filer;
  const { 'play.ledger': _, ...tabeller } = bild.tabeller;
  const roller = bild.roller.filter(({ namn }) => namn !== 'webb').map((roll) => (roll.namn === 'studio' ? { ...roll, inloggning: !roll.inloggning } : roll));
  const annan: Bild = { ...bild, tid: '', databas: 'en_annan', filer: [{ ...forsta!, kontrollsumma: '0' }, ...resten.slice(1)], roller, tabeller };
  const studio = bild.roller.find(({ namn }) => namn === 'studio')!.inloggning;
  assert.deepEqual(jamforBilder(bild, annan), [
    'Databasfilen 001-baslinje: kördes från olika texter.',
    'Databasfilen 002-forsta-konto finns bara före.',
    studio ? 'Rollen studio: får inte logga in efter, men fick före.' : 'Rollen studio: får logga in efter, men fick inte före.',
    'Rollen webb finns bara före.',
    'Tabellen play.ledger finns bara före.',
  ]);
  assert.ok(jamforBilder(annan, bild).includes('Tabellen play.ledger finns bara efter.'));
});

test('en tom databas ger en tom bild', async (t) => {
  const bild = await taBild((await nyPglite(t, { tom: true })).som('migrator'));
  assert.deepEqual([bild.filer, bild.tabeller, bild.serier], [[], {}, {}]);
});

test('bilden läses i en enda skrivskyddad transaktion, och en skrivning i samma anslutning nekas', async (t) => {
  const { som } = await nyPglite(t);
  const satser: string[] = [];
  const nekade: unknown[] = [];
  const skrivningar = [
    `UPDATE identity.operators SET name = 'Annat'`,
    `INSERT INTO ops.schema_migrations (version, name, checksum, applied_by, commit_sha)
       SELECT 999, name, checksum, applied_by, commit_sha FROM ops.schema_migrations WHERE version = 1`,
    'DELETE FROM identity.operators',
    'CREATE TABLE ops.prov (id integer)',
  ];
  const pool = medIngrepp(som('migrator'), async (klient, sql) => {
    satser.push(sql);
    // Mitt i bilden, på den anslutning som verktyget självt använder.
    if (!sql.startsWith('SELECT count(*)') || nekade.length > 0) return;
    for (const skrivning of skrivningar) {
      await klient.query('SAVEPOINT prov');
      nekade.push(await klient.query(skrivning).then(() => 'skrevs', (fel: { code?: unknown }) => fel.code));
      await klient.query('ROLLBACK TO prov');
    }
  });
  const bild = await taBild(pool);
  assert.deepEqual(nekade, skrivningar.map(() => '25006'), 'read_only_sql_transaction');
  assert.match(satser[0]!, /^BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;/);
  assert.equal(satser.filter((sats) => /^(BEGIN|COMMIT|ROLLBACK)/.test(sats)).length, 2, 'en enda transaktion');
  assert.deepEqual(jamforBilder(bild, await taBild(som('migrator'))), []);
});

// PostgreSQL visar en tabell som har skrivits om som tom för den som läser i en äldre ögonblicksbild.
test('en tabell som skrivs om medan bilden tas ger hela bilden eller ett nej, aldrig noll rader', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const tabell = 'studio.backgrounds';
  const rader = (await taBild(db.som('migrator'))).tabeller[tabell]?.rader;
  assert.ok(rader);
  const raknar = (sql: string) => sql.startsWith('SELECT count(*)');
  const arTabellen = (sql: string) => raknar(sql) && sql.includes(tabell);
  for (const [nar, typ, skrivs, svar, platsen] of [
    ['före bilden', 'double precision', true, rader, (sql) => sql.startsWith('BEGIN')],
    ['när listan över tabeller är läst', 'numeric', true, 'upptagen', raknar],
    ['precis före tabellen', 'double precision', true, 'upptagen', arTabellen],
    ['efter tabellen', 'numeric', false, rader, (sql, forra) => arTabellen(forra)],
  ] as [string, string, boolean, number | string, (sql: string, forra: string) => boolean][]) {
    let forra = '';
    let skrevs: boolean | undefined;
    const pool = medIngrepp(db.som('migrator'), async (_, sql) => {
      const nu = skrevs === undefined && platsen(sql, forra);
      forra = sql;
      if (!nu) return;
      skrevs = await db.admin.query(`SET lock_timeout = '300ms'; ALTER TABLE ${tabell} ALTER COLUMN horizon TYPE ${typ}`).then(
        () => true,
        (fel: { code?: unknown }) => {
          assert.equal(fel.code, '55P03');
          return false;
        },
      );
    });
    const fick = await taBild(pool).then((bild) => bild.tabeller[tabell]?.rader, (fel: { kod?: unknown }) => fel.kod ?? fel);
    assert.deepEqual([skrevs, fick], [skrivs, svar], nar);
  }
});

test('bilden väntar på en omskrivning som pågår och säger sedan nej, och den tas aldrig under en installation', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const nej = { name: 'Installationsfel', kod: 'upptagen' };
  const annan = await db.admin.connect();
  try {
    await annan.query('BEGIN; ALTER TABLE studio.backgrounds ALTER COLUMN horizon TYPE double precision');
    const bild = assert.rejects(taBild(db.som('migrator')), nej);
    const vantar = async () =>
      (await annan.query(`SELECT FROM pg_locks WHERE NOT granted AND relation = 'studio.backgrounds'::regclass`)).rows.length > 0;
    for (const slut = Date.now() + 8_000; !(await vantar()); await setTimeout(20)) assert.ok(Date.now() < slut, 'bilden väntar inte');
    await annan.query('COMMIT');
    await bild;

    await annan.query('SELECT pg_advisory_lock($1::integer, $2::integer)', INSTALLATIONSLAS);
    await assert.rejects(taBild(db.som('migrator')), nej);
    await annan.query('SELECT pg_advisory_unlock($1::integer, $2::integer)', INSTALLATIONSLAS);
    await taBild(db.som('migrator'));
  } finally {
    annan.release(true);
  }
});

test('kommandot visar och sparar bilden utan en enda rad, och jämför två sparade', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const mapp = await mkdtemp(join(tmpdir(), 'scout-bild-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  const ca = join(mapp, 'ca.pem');
  await writeFile(ca, db.ca);
  const { PATH, Path, SystemRoot } = process.env;
  const miljo = { ...(PATH ? { PATH } : {}), ...(Path ? { Path } : {}), ...(SystemRoot ? { SystemRoot } : {}) };
  const kor = (args: string[], adress = db.adress('migrator')) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL('../ogonblicksbild.ts', import.meta.url)), ...args], {
      encoding: 'utf8', timeout: 60_000, env: { ...miljo, SCOUT_MIGRATOR_ADRESS: adress, NODE_EXTRA_CA_CERTS: ca },
    });
    return { kod: status, ut: `${stdout}${stderr}` };
  };
  const [fore, efter] = [join(mapp, 'fore.json'), join(mapp, 'efter.json')];

  const forsta = kor(['--ut', fore]);
  assert.equal(forsta.kod, 0, forsta.ut);
  const vard = new URL(db.adress('migrator')).hostname;
  assert.ok(forsta.ut.startsWith(`Databasen: värd ${vard}, databas ${db.namn}, roll migrator\n`));
  assert.match(forsta.ut, /^ {2}001-baslinje$/m);
  const sparad = await readFile(fore, 'utf8');
  // Varje text på minst fyra tecken ur kontona, bolagen, spelarna och journalen, och adressens lösenord.
  const texter = new Set<string>([new URL(db.adress('migrator')).password, 'postgresql://']);
  for (const fraga of [
    'SELECT to_jsonb(r) AS rad FROM identity.accounts r', 'SELECT to_jsonb(r) AS rad FROM identity.account_logins r',
    'SELECT to_jsonb(r) AS rad FROM identity.operators r', 'SELECT to_jsonb(r) AS rad FROM play.players r',
    'SELECT to_jsonb(r) AS rad FROM publish.games r',
  ]) {
    const { rows } = await db.admin.query<{ rad: Record<string, unknown> }>(fraga);
    assert.ok(rows.length > 0, fraga);
    for (const { rad } of rows) for (const varde of Object.values(rad)) if (typeof varde === 'string' && varde.length >= 4) texter.add(varde);
  }
  const ord = new Set(`${forsta.ut}${sparad}`.split(/[^\p{L}\p{N}_:+/.-]+/u));
  // Som hela ord: ett läge som heter studio står också i tabellernas namn. Långa värden söks i hela texten.
  for (const text of texter) {
    assert.ok(text.length >= 16 ? !`${forsta.ut}${sparad}`.includes(text) : !ord.has(text) || ROLLER.some((roll) => roll === text), 'bilden bär ett värde ur en rad');
  }
  assert.ok(!sparad.includes(vard), 'värden sparas inte i filen');

  assert.deepEqual(kor(['--ut', fore]).kod, 2, 'en sparad bild skrivs aldrig över');
  assert.equal(await readFile(fore, 'utf8'), sparad);
  assert.equal(kor(['--ut', efter]).kod, 0);
  const lika = kor(['--jamfor', fore, efter], '');
  assert.deepEqual([lika.kod, lika.ut.trim()], [0, 'Bilderna är lika.']);

  const bild = JSON.parse(sparad) as Bild;
  await writeFile(efter, JSON.stringify({ ...bild, filer: bild.filer.slice(1) }));
  const olika = kor(['--jamfor', fore, efter], '');
  assert.deepEqual([olika.kod, olika.ut.trim()], [1, 'Databasfilen 001-baslinje finns bara före.']);

  await writeFile(efter, '{}');
  for (const [text, args, adress] of [
    [/Filen efter är ingen ögonblicksbild/, ['--jamfor', fore, efter]],
    [/Bilden före går inte att läsa/, ['--jamfor', join(mapp, 'hemlig-fil'), fore]],
    [/^Skriv inget, --ut/, ['--jamfor', fore]],
    [/^Skriv inget, --ut/, ['--adress', 'hemlig-fil']],
    [/SCOUT_MIGRATOR_ADRESS saknas/, [], ''],
    [/^Kommandot avbröts \(28P01\)\.\s*$/, [], db.adress('migrator').replace(/:[0-9a-f]+@/, ':fel@')],
    // En roll som inte får läsa allt ger ett nej, aldrig en halv bild.
    [/^Kommandot avbröts \(42501\)\.\s*$/, [], db.adress('webb')],
  ] as [RegExp, string[], string?][]) {
    const svar = kor(args, adress);
    assert.equal(svar.kod, 2, svar.ut);
    assert.match(svar.ut, text);
    assert.ok(!svar.ut.includes('hemlig-fil'));
  }
});
