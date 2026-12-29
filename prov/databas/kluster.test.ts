import assert from 'node:assert/strict';
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { startaBarn } from './barn.ts';
import { hittaBinarer } from './binarer.ts';
import { stadaDoda } from './kluster.ts';
import { egetKluster, nyProvdatabas } from './provdatabas.ts';

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const barnfil = (namn: string): string => fileURLToPath(new URL(`./barnfiler/${namn}.ts`, import.meta.url));

test('servern är PostgreSQL 18, lyssnar bara på den egna datorn och kräver TLS och lösenord av alla', async (t) => {
  const databas = await nyProvdatabas(t, { tom: true });
  const { rows: [lage] } = await databas.admin.query(`SELECT current_setting('server_version_num')::int / 10000 AS version,
    current_setting('listen_addresses') AS adresser, current_setting('unix_socket_directories') AS socket,
    current_setting('ssl') AS tls, current_setting('password_encryption') AS losenord, current_setting('jit') AS jit,
    current_setting('max_connections')::int AS anslutningar`);
  assert.deepEqual(lage, {
    version: 18, adresser: '127.0.0.1', socket: '', tls: 'on', losenord: 'scram-sha-256', jit: 'off', anslutningar: 200,
  });
  const { rows: regler } = await databas.admin.query('SELECT type, database, user_name, auth_method FROM pg_hba_file_rules');
  assert.deepEqual(regler, [{ type: 'hostssl', database: ['all'], user_name: ['all'], auth_method: 'scram-sha-256' }]);

  const { port, pathname, username, password } = new URL(databas.adress('webb'));
  const grund = { host: '127.0.0.1', port: Number(port), database: pathname.slice(1), user: username, password };
  const forsok = async (val: pg.ClientConfig): Promise<string> => {
    const klient = new pg.Client({ ...grund, ...val });
    klient.on('error', () => {});
    try {
      await klient.connect();
      return 'ansluten';
    } catch (fel) {
      return (fel as { code?: string }).code ?? 'okänt';
    } finally {
      await klient.end().catch(() => {});
    }
  };
  assert.equal(await forsok({ ssl: { ca: databas.ca } }), 'ansluten');
  assert.equal(await forsok({ ssl: false }), '28000', 'utan TLS');
  assert.equal(await forsok({ ssl: { ca: databas.ca }, password: 'fel' }), '28P01', 'fel lösenord');
});

test('omstart, snäll och hård, behåller det som är sparat och inget annat', async (t) => {
  const kluster = await egetKluster(t);
  const databas = await kluster.nyDatabas({ tom: true });
  const { admin } = databas;
  const { rows: [fsync] } = await admin.query('SHOW fsync');
  assert.deepEqual(fsync, { fsync: 'on' }, 'annars provar omstarten ingenting');
  await admin.query('CREATE TABLE public.prov (tal int); INSERT INTO public.prov VALUES (1)');
  const start = async (): Promise<unknown> =>
    (await admin.query('SELECT pg_postmaster_start_time()::text AS tid')).rows[0]?.tid;
  for (const satt of ['snallt', 'hart'] as const) {
    const fore = await start();
    const oppen = await admin.connect();
    await oppen.query('BEGIN');
    await oppen.query('INSERT INTO public.prov VALUES (99)');
    await kluster.startaOm(satt);
    await assert.rejects(oppen.query('COMMIT'), `${satt}: den öppna transaktionen är borta`);
    oppen.release(true);
    // Samma pool och samma adress fungerar igen. Det är så en tjänst möter en omstart.
    assert.deepEqual((await admin.query('SELECT tal FROM public.prov')).rows, [{ tal: 1 }], satt);
    assert.notEqual(await start(), fore, satt);
  }
});

test('en dödad process mitt i en transaktion lämnar varken en ändring eller ett lås', async (t) => {
  const databas = await nyProvdatabas(t, { tom: true });
  await databas.admin.query('CREATE TABLE public.prov (tal int); INSERT INTO public.prov VALUES (1); ALTER TABLE public.prov OWNER TO migrator');
  const barn = startaBarn(t, barnfil('oppen-transaktion'), { env: { ADRESS: databas.adress('migrator'), CA: databas.ca } });
  const pid = Number((await barn.rad(/^ändrat i anslutning \d+$/, 30_000)).match(/\d+/)?.[0]);
  const vantar = async (): Promise<unknown> => {
    const klient = await databas.som('migrator').connect();
    try {
      await klient.query(`SET lock_timeout = '300ms'`);
      await klient.query('UPDATE public.prov SET tal = tal + 10');
      return 'ändrad';
    } catch (fel) {
      return (fel as { code?: string }).code;
    } finally {
      klient.release(true);
    }
  };
  assert.equal(await vantar(), '55P03', 'barnet håller raden');
  await barn.doda();
  for (let forsok = 0; forsok < 200; forsok++) {
    if ((await databas.admin.query('SELECT 1 FROM pg_stat_activity WHERE pid = $1', [pid])).rows.length === 0) break;
    await new Promise((klar) => setTimeout(klar, 25));
  }
  assert.deepEqual((await databas.admin.query('SELECT tal FROM public.prov')).rows, [{ tal: 1 }]);
  assert.equal(await vantar(), 'ändrad');
});

test('flera anslutningar är öppna samtidigt, i samma pool och i två', async (t) => {
  const databas = await nyProvdatabas(t, { tom: true });
  const pooler = [databas.som('spelserver'), databas.som('spelserver'), databas.som('webb', { max: 1 })];
  const klienter = await Promise.all([pooler[0]!, pooler[0]!, pooler[0]!, pooler[1]!, pooler[1]!, pooler[2]!].map((pool) => pool.connect()));
  const pid = await Promise.all(klienter.map(async (klient) => (await klient.query('SELECT pg_backend_pid() AS pid')).rows[0]?.pid));
  assert.equal(new Set(pid).size, klienter.length);
  for (const klient of klienter) klient.release();
});

test('ett kvarlämnat kluster städas, och bara det', async (t) => {
  // En egen tillfällig mapp, så att ett annat prov som startar samtidigt inte hinner städa före.
  const rot = realpathSync(mkdtempSync(join(tmpdir(), 'scout-stadning-')));
  t.after(() => rmSync(rot, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const env = { TEMP: rot, TMP: rot, TMPDIR: rot };
  const mappen = async (barn: ReturnType<typeof startaBarn>): Promise<string> =>
    (await barn.rad(/^kluster /, 90_000)).slice('kluster '.length);

  const [dodat, avslutat] = [
    startaBarn(t, barnfil('eget-kluster'), { env }),
    startaBarn(t, barnfil('eget-kluster'), { env: { ...env, AVSLUTA: 'ja' } }),
  ];
  const kvar = await mappen(dodat);
  const borta = await mappen(avslutat);
  assert.match(relative(rot, kvar), /^scout-provkluster-/);
  assert.ok(relative(REPO, kvar).startsWith('..') || isAbsolute(relative(REPO, kvar)), 'utanför repot');

  const { pg_ctl } = hittaBinarer();
  assert.deepEqual(stadaDoda(pg_ctl, rot), [], 'ett kluster vars process lever rörs inte');
  await dodat.doda();
  assert.ok(existsSync(kvar), 'en dödad process hinner inte städa');

  const utanMarke = join(rot, 'scout-provkluster-utan-marke');
  const annatNamn = join(rot, 'nagon-annans-mapp');
  for (const mapp of [utanMarke, annatNamn]) mkdirSync(mapp);
  writeFileSync(join(annatNamn, '.scout-agare.json'), JSON.stringify({ pid: 2 ** 30 }));
  assert.deepEqual(stadaDoda(pg_ctl, rot), [kvar]);
  assert.ok(!existsSync(kvar));
  assert.ok(existsSync(utanMarke) && existsSync(annatNamn));

  // En process som avslutar sig själv städar på vägen ut.
  for (let forsok = 0; existsSync(borta) && forsok < 400; forsok++) await new Promise((klar) => setTimeout(klar, 50));
  assert.ok(!existsSync(borta), 'process.exit() lämnar inget kluster');
});

test('ingen nyckel, inget certifikat och inget databasprogram ligger bland riggens filer', () => {
  const har = fileURLToPath(new URL('.', import.meta.url));
  const filer = globSync('**/*', { cwd: har, exclude: ['node_modules'], withFileTypes: true }).filter((post) => post.isFile());
  assert.ok(filer.length > 15);
  for (const post of filer) {
    assert.match(post.name, /\.(?:ts|md|json)$/);
    assert.doesNotMatch(readFileSync(join(post.parentPath, post.name), 'utf8'), /-----BEGIN [A-Z ]+-----\s*[A-Za-z0-9+/]{40}/);
  }
});
