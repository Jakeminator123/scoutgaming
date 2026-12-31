// Det första Scout-kontot, lösenordets hash och kommandot. Att kontot går att logga in med provas där inloggningen finns.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { nyPglite, nyProvdatabas, provadress } from '@scout/prov-databas';
import { skapaForstaScoutkonto } from '../installera.ts';
import { hashaLosenord, stammerLosenord } from '../losenord.ts';
import type { ForstaKonto, Fragare, Rad } from '../typer.ts';

const losenord = randomBytes(32).toString('base64url');
const konto: ForstaKonto = { anvandarnamn: 'scout-chef', visningsnamn: 'Scouts chef', losenord };

/** Kontot, inloggningsnamnet och journalen, med hash, epok och tider. */
async function konton(admin: Fragare): Promise<[konton: Rad[], inloggningar: Rad[], journal: Rad[]]> {
  return [
    (await admin.query('SELECT * FROM identity.accounts ORDER BY id')).rows,
    (await admin.query('SELECT * FROM identity.account_logins ORDER BY name_key')).rows,
    (await admin.query('SELECT * FROM identity.journal ORDER BY id')).rows,
  ];
}

test('hashen är densamma som i den gamla koden, och bara rätt lösenord stämmer', async () => {
  const sparat = await hashaLosenord(losenord);
  assert.match(sparat.salt, /^[0-9a-f]{32}$/);
  assert.equal(sparat.hash, scryptSync(losenord, sparat.salt, 64).toString('hex'));
  assert.deepEqual(await hashaLosenord(losenord, sparat.salt), sparat);
  assert.notEqual((await hashaLosenord(losenord)).salt, sparat.salt);
  assert.equal(await stammerLosenord(losenord, sparat), true);
  for (const fel of [`${losenord} `, losenord.slice(1), '', 'x'.repeat(257)]) assert.equal(await stammerLosenord(fel, sparat), false);
  for (const trasigt of [{ ...sparat, hash: '' }, { ...sparat, hash: sparat.hash.slice(2) }, { ...sparat, salt: '' }]) {
    assert.equal(await stammerLosenord(losenord, trasigt), false);
  }
  for (const fel of ['', 'x'.repeat(257)]) await assert.rejects(hashaLosenord(fel), RangeError);
  await assert.rejects(hashaLosenord(losenord, 'kort'), RangeError);
});

test('ett svagt eller saknat lösenord och ett ogiltigt namn nekas, och inget konto skapas', async (t) => {
  const { pool, som } = await nyPglite(t);
  const fall: [RegExp, Partial<ForstaKonto>][] = [
    ...['', 'kort', 'x'.repeat(7), 'x'.repeat(257), `${losenord}\n`, `\0${losenord}`].map(
      (ett): [RegExp, Partial<ForstaKonto>] => [/^Lösenordet ska ha 8 till 256 tecken/, { losenord: ett }],
    ),
    // Versaler hade gett ett namn som inloggningen aldrig hittar.
    ...['', 'ab', 'Scout-chef', 'SCOUT', '1scout', 'scout chef', 'scout@bolag', 'x'.repeat(65)].map(
      (ett): [RegExp, Partial<ForstaKonto>] => [/^Användarnamnet ska ha 3 till 64 tecken/, { anvandarnamn: ett }],
    ),
    ...['', 'S', ' Scout', 'Sco\tut', 'x'.repeat(41)].map(
      (ett): [RegExp, Partial<ForstaKonto>] => [/^Visningsnamnet ska ha 2 till 40 tecken/, { visningsnamn: ett }],
    ),
  ];
  for (const [text, del] of fall) {
    await assert.rejects(skapaForstaScoutkonto(som('migrator'), { ...konto, ...del }), { name: 'Installationsfel', kod: 'ogiltigt_val', message: text });
  }
  assert.deepEqual(await konton(pool), [[], [], []]);
});

test('det kortaste lösenordet har åtta tecken, som för annan personal, och det längsta 256', async (t) => {
  for (const ett of ['x'.repeat(8), 'x'.repeat(256)]) {
    const { pool, som } = await nyPglite(t);
    assert.deepEqual(await skapaForstaScoutkonto(som('migrator'), { ...konto, losenord: ett }), { skapat: true });
    assert.equal((await konton(pool))[0].length, 1);
  }
});

test('kontot skapas en gång, och en körning till ändrar inget konto', async (t) => {
  const { pool, som } = await nyPglite(t);
  const migrator = som('migrator');
  assert.deepEqual(await skapaForstaScoutkonto(migrator, konto), { skapat: true });
  const [[rad], [inloggning], journal] = await konton(pool);
  assert.deepEqual(
    { role: rad?.['role'], status: rad?.['status'], namn: rad?.['display_name'] },
    { role: 'admin', status: 'active', namn: konto.visningsnamn },
  );
  assert.equal(rad?.['password_hash'], scryptSync(losenord, String(rad?.['password_salt']), 64).toString('hex'));
  assert.deepEqual([inloggning?.['name_key'], inloggning?.['account_id'], inloggning?.['kind']], [konto.anvandarnamn, rad?.['id'], 'name']);
  assert.equal(journal.length, 1);

  // Någon har bytt roll på kontot och lagt till ett annat. Inget av det får skrivas över.
  await pool.query(`UPDATE identity.accounts SET role = 'chief'`);
  await pool.query(`INSERT INTO identity.accounts (role, display_name) VALUES ('developer', 'En annan')`);
  const fore = await konton(pool);
  for (const anvandarnamn of [konto.anvandarnamn, 'nagon-annan']) {
    const nytt = { ...konto, anvandarnamn, losenord: randomBytes(32).toString('base64url') };
    assert.deepEqual(await skapaForstaScoutkonto(migrator, nytt), { skapat: false });
  }
  assert.deepEqual(await konton(pool), fore);
});

test('bara migrator får skapa kontot', async (t) => {
  const { pool, som } = await nyPglite(t);
  for (const roll of ['webb', 'studio', 'spelserver', 'dealerworker', 'lasning'] as const) {
    await assert.rejects(skapaForstaScoutkonto(som(roll), konto), { name: 'Lagringsfel', kod: 'otillganglig' }, roll);
  }
  assert.deepEqual(await konton(pool), [[], [], []]);
});

test('ett fel ur databasen bär varken lösenord, salt eller hash', async () => {
  let varden: readonly unknown[] = [];
  const nekar: Fragare = {
    query(_sql: string, med: readonly unknown[] = []) {
      varden = med;
      // Så ser databasens fel ut när en spärr nekar raden: hela raden står i detaljen.
      return Promise.reject(Object.assign(new Error(`nekad ${med.join(' ')}`), { code: '23514', detail: `Failing row (${med.join(', ')})`, constraint: 'accounts_password_pair' }));
    },
  };
  await assert.rejects(skapaForstaScoutkonto(nekar, konto), (fel: Error) => {
    const allt = `${inspect(fel, { depth: 9, showHidden: true })}${fel.stack}${JSON.stringify(fel)}`;
    assert.equal(varden.length, 4);
    for (const hemligt of [losenord, varden[2], varden[3]]) assert.ok(!allt.includes(String(hemligt)));
    return fel.name === 'Lagringsfel';
  });
  assert.ok(!varden.includes(losenord), 'lösenordet når aldrig databasen');
});

// Riktig PostgreSQL och kommandot ----------------------------------------------------------------------------------

test('två samtidiga körningar ger ett konto', async (t) => {
  const db = await nyProvdatabas(t);
  // Den första har skapat kontot men inte sparat än. Då ser den andra inget konto och måste vänta.
  const forsta = await db.som('migrator').connect();
  await forsta.query('BEGIN');
  assert.deepEqual(await skapaForstaScoutkonto(forsta, konto), { skapat: true });
  let klar = false;
  const andra = skapaForstaScoutkonto(db.som('migrator'), { ...konto, anvandarnamn: 'nagon-annan' }).finally(() => (klar = true));
  for (let forsok = 0; !klar; forsok += 1) {
    const { rows } = await db.admin.query(`SELECT FROM pg_locks WHERE NOT granted AND relation = 'identity.accounts'::regclass`);
    if (rows.length > 0) break;
    assert.ok(forsok < 1200, 'den andra körningen blev varken klar eller ställd i kö');
    await vanta(25);
  }
  await forsta.query('COMMIT');
  forsta.release();
  assert.deepEqual(await andra, { skapat: false });
  assert.deepEqual((await konton(db.admin)).map((rader) => rader.length), [1, 1, 1]);
});

const DATABASMAPPEN = fileURLToPath(new URL('../', import.meta.url));

/**
 * Kör kommandot som en människa gör, i en miljö med bara det som behövs. Ingen utdata får bära något hemligt.
 * Kommandot läser commiten ur ett eget Git-register i en tillfällig mapp, där allt i mappen är committat. Annars vore
 * provet rött så fort någon har en ändring på gång. Med andrat() skiljer sig registret från filerna på disken.
 */
async function kommandot(t: TestContext, db: { ca: string; adress: string }) {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-kommando-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  const ca = join(mapp, 'ca.pem');
  await writeFile(ca, db.ca);
  const { adress } = db;
  const { PATH, Path, SystemRoot } = process.env;
  const miljo = {
    ...(PATH ? { PATH } : {}), ...(Path ? { Path } : {}), ...(SystemRoot ? { SystemRoot } : {}),
    GIT_DIR: join(mapp, 'git'), GIT_WORK_TREE: join(DATABASMAPPEN, '..', '..'),
  };
  const git = (args: string[], input = ''): string => {
    const { status, stdout, stderr } = spawnSync('git', args, { cwd: DATABASMAPPEN, env: miljo, input, encoding: 'utf8' });
    assert.equal(status, 0, `git ${args[0]}: ${stderr}`);
    return stdout.trim();
  };
  const committa = (): string => {
    git(['-c', 'user.name=prov', '-c', 'user.email=prov@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'prov']);
    return git(['rev-parse', 'HEAD']);
  };
  git(['init', '-q']);
  git(['add', '--', '.']);
  const kor = (args: string[], val: { in?: string; adress?: string } = {}) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(DATABASMAPPEN, 'installera.ts'), ...args], {
      encoding: 'utf8',
      input: val.in ?? '',
      timeout: 60_000,
      env: { ...miljo, SCOUT_MIGRATOR_ADRESS: val.adress ?? adress, NODE_EXTRA_CA_CERTS: ca },
    });
    const ut = `${stdout}${stderr}`;
    for (const hemligt of [losenord, new URL(adress).password, 'postgresql://']) assert.ok(!ut.includes(hemligt), 'utdata bär en hemlighet');
    return { kod: status, ut };
  };
  return { kor, commit: committa(), git, committa };
}

test('kommandot visar planen, kör den och skapar kontot bara när det begärs', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const { kor, commit } = await kommandot(t, { ca: db.ca, adress: db.adress('migrator') });
  const mal = ['--vard', new URL(db.adress('migrator')).hostname, '--databas', db.namn, '--roll', 'migrator'];
  const begaran = ['--forsta-konto', konto.anvandarnamn, '--visningsnamn', konto.visningsnamn, ...mal];
  const scheman = async () => (await db.admin.query(`SELECT FROM pg_namespace WHERE nspname = 'identity'`)).rows.length;

  const plan = kor([]);
  assert.equal(plan.kod, 1);
  assert.match(plan.ut, /Att köra:\n {2}001-baslinje\n {2}002-forsta-konto\n/);
  assert.match(plan.ut, /Klar: nej/);
  const tidig = kor(begaran, { in: losenord });
  assert.deepEqual([tidig.kod, /Kör installationen först/.test(tidig.ut)], [2, true]);
  assert.equal(await scheman(), 0);

  const korning = kor(['--kor', ...mal]);
  assert.deepEqual([korning.kod, /Klar: ja/.test(korning.ut)], [0, true], korning.ut);
  assert.equal(kor([]).kod, 0);
  const { rows } = await db.admin.query('SELECT DISTINCT commit_sha FROM ops.schema_migrations');
  assert.deepEqual(rows, [{ commit_sha: commit }]);
  assert.deepEqual(await konton(db.admin), [[], [], []], 'installationen skapar inget konto');

  for (const [svagt, text] of [['', /8 till 256/], ['kort\n', /8 till 256/]] as const) {
    const nekad = kor(begaran, { in: svagt });
    assert.equal(nekad.kod, 2);
    assert.match(nekad.ut, text);
  }
  assert.deepEqual(await konton(db.admin), [[], [], []]);

  // PowerShell avslutar det som skickas genom ett rör med CRLF.
  const forsta = kor(begaran, { in: `${losenord}\r\n` });
  assert.deepEqual([forsta.kod, forsta.ut.trim()], [0, 'Det första kontot är skapat.']);
  const fore = await konton(db.admin);
  const [[rad]] = fore;
  assert.equal(await stammerLosenord(losenord, { salt: String(rad?.['password_salt']), hash: String(rad?.['password_hash']) }), true);
  assert.ok(!forsta.ut.includes(String(rad?.['password_salt'])));
  const andra = kor(begaran, { in: losenord });
  assert.deepEqual([andra.kod, andra.ut.trim()], [0, 'Databasen har redan ett Scout-konto. Inget är ändrat.']);
  assert.deepEqual(await konton(db.admin), fore);
});

test('det första kontot väntar inte utan slut på ett lås', async (t) => {
  const db = await nyProvdatabas(t);
  const { kor } = await kommandot(t, { ca: db.ca, adress: db.adress('migrator') });
  const mal = ['--vard', new URL(db.adress('migrator')).hostname, '--databas', db.namn, '--roll', 'migrator'];
  const haller = await db.admin.connect();
  try {
    await haller.query('BEGIN; LOCK TABLE identity.accounts IN ROW EXCLUSIVE MODE');
    const svar = kor(['--forsta-konto', konto.anvandarnamn, '--visningsnamn', konto.visningsnamn, ...mal], { in: losenord });
    assert.deepEqual([svar.kod, svar.ut.trim()], [2, 'Databasen svarade nej (upptaget).']);
  } finally {
    await haller.query('ROLLBACK');
    haller.release();
  }
  assert.deepEqual(await konton(db.admin), [[], [], []]);
});

test('kommandot nekar fel mål, halva val och okända flaggor utan att upprepa dem', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const { kor } = await kommandot(t, { ca: db.ca, adress: db.adress('migrator') });
  const vard = new URL(db.adress('migrator')).hostname;
  const mal = ['--vard', vard, '--databas', db.namn, '--roll', 'migrator'];
  const konto1 = ['--forsta-konto', 'scout-chef', '--visningsnamn', 'Chef'];
  const fall: [RegExp, string[], { adress?: string }?][] = [
    [/alla tre: --vard, --databas och --roll/, ['--kor']],
    [/alla tre/, ['--kor', ...mal.slice(0, 4)]],
    [/alla tre/, konto1],
    [/anges tillsammans/, [...konto1.slice(0, 2), ...mal]],
    [/i två kommandon/, ['--kor', ...konto1, ...mal]],
    [/Okänd flagga/, ['--losenord', losenord]],
    [/Okänd flagga/, [losenord]],
    [/Fel databas/, ['--kor', '--vard', vard, '--databas', 'en_annan', '--roll', 'migrator']],
    [/Fel värd/, [...konto1, '--vard', 'en.annan.example', ...mal.slice(2)]],
    [/bara som migrator/, ['--kor', ...mal.slice(0, 5), 'webb']],
    [/SCOUT_MIGRATOR_ADRESS saknas/, [], { adress: '' }],
    [/kräva TLS/, [], { adress: db.adress('migrator').replace(/\?.*/, '') }],
    [/^Kommandot avbröts \(28P01\)\.\s*$/, [], { adress: db.adress('migrator').replace(/:[0-9a-f]+@/, ':fel@') }],
  ];
  for (const [text, args, val] of fall) {
    const svar = kor(args, { ...val, in: losenord });
    assert.equal(svar.kod, 2, `${args.join(' ')}: ${svar.ut}`);
    assert.match(svar.ut, text);
  }
  assert.deepEqual((await db.admin.query(`SELECT FROM pg_namespace WHERE nspname IN ('identity', 'ops')`)).rows, []);
});

test('kommandot kör inget när mappen har en ändring som inte är committad', async (t) => {
  // Ingen databas svarar på porten: kommandot ska säga nej innan det ansluter.
  const adress = provadress('postgresql://localhost:1/prov?sslmode=verify-full', 'migrator');
  const { kor, git, committa } = await kommandot(t, { ca: '', adress });
  const mal = ['--kor', '--vard', 'localhost', '--databas', 'prov', '--roll', 'migrator'];
  const fil = 'schema/001-baslinje.sql';
  const nekas = (rad: RegExp): void => {
    const svar = kor(mal);
    assert.equal(svar.kod, 2, svar.ut);
    assert.match(svar.ut, /inte är committade\. Inget är kört\./);
    assert.match(svar.ut, rad);
  };
  // I commiten har filen en annan text än på disken.
  const annan = git(['hash-object', '-w', '--stdin'], 'SELECT 1;\n');
  git(['update-index', '--cacheinfo', `100644,${annan},grund/databas/${fil}`]);
  committa();
  nekas(/^ M .*001-baslinje\.sql/m);
  // Commiten har inte filen alls.
  git(['rm', '-q', '--cached', '--', fil]);
  committa();
  nekas(/^\?\? .*001-baslinje\.sql/m);
  // Är allt committat igen går kommandot vidare till databasen, som inte finns.
  git(['add', '--', '.']);
  committa();
  assert.match(kor(mal).ut, /Kommandot avbröts \(ECONNREFUSED\)/);
});
