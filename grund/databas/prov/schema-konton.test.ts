import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { transaktion } from '../transaktion.ts';
import type { Databaspool, Fragare, Rad } from '../typer.ts';

const SALT = '0a'.repeat(16);
const HASH = '0b'.repeat(64);
const nekas = (constraint: string, code = '23514'): { code: string; constraint: string } => ({ code, constraint });

async function medFixtur(t: TestContext): Promise<Databaspool> {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  return pool;
}
async function las(fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<Rad | undefined> {
  return (await fragare.query(sql, varden)).rows[0];
}
const epok = async (pool: Databaspool, id: string): Promise<number> =>
  (await las(pool, 'SELECT epoch FROM identity.accounts WHERE id = $1', [id]))!.epoch as number;

test('epoken höjs när roll, lösenord eller status ändras, och bara då', async (t) => {
  const pool = await medFixtur(t);
  const konto = ID.konton.aAdmin;
  const satt = async (sats: string): Promise<number> => {
    await pool.query(`UPDATE identity.accounts SET ${sats} WHERE id = $1`, [konto]);
    return epok(pool, konto);
  };
  assert.equal(await epok(pool, konto), 1);
  assert.equal(await satt("role = 'chief'"), 2);
  assert.equal(await satt(`password_salt = '${SALT}'`), 3);
  assert.equal(await satt(`password_hash = '${HASH}'`), 4);
  assert.equal(await satt("status = 'blocked'"), 5);
  assert.equal(await satt("status = 'active', role = 'operator'"), 6, 'En ändring av två saker höjer ett steg.');
  assert.equal(await satt("display_name = 'Nytt namn', locale = 'en', last_seen_at = now()"), 6);
  assert.equal(await satt("status = 'active', role = 'operator'"), 6, 'Samma värden igen är ingen ändring.');
  assert.equal(await epok(pool, ID.konton.bAdmin), 1, 'Andra konton rörs inte.');
});

test('ingen kan sätta epoken själv', async (t) => {
  const pool = await medFixtur(t);
  const konto = ID.konton.aAdmin;
  await pool.query("UPDATE identity.accounts SET status = 'blocked' WHERE id = $1", [konto]);
  for (const sats of ['epoch = 1', 'epoch = epoch + 1', 'epoch = 0', "epoch = 1, status = 'active'"]) {
    await assert.rejects(pool.query(`UPDATE identity.accounts SET ${sats} WHERE id = $1`, [konto]), nekas('account_epoch'), sats);
  }
  await assert.rejects(pool.query("INSERT INTO identity.accounts (role, display_name, epoch) VALUES ('admin', 'Konto X', 7)"), nekas('account_epoch'));
  assert.equal(await epok(pool, konto), 2);
});

test('ett stängt konto öppnas aldrig', async (t) => {
  const pool = await medFixtur(t);
  const konto = ID.konton.aAdmin;
  const andra = (sats: string): Promise<unknown> => pool.query(`UPDATE identity.accounts SET ${sats} WHERE id = $1`, [konto]);
  // Tiden för stängningen finns precis när kontot är stängt.
  await assert.rejects(andra("status = 'closed'"), nekas('accounts_closed_at_when_closed'));
  await assert.rejects(andra('closed_at = now()'), nekas('accounts_closed_at_when_closed'));
  await andra("status = 'closed', closed_at = now()");
  const stangt = await las(pool, 'SELECT * FROM identity.accounts WHERE id = $1', [konto]);
  for (const sats of ["status = 'active', closed_at = NULL", "status = 'blocked', closed_at = NULL", "closed_at = now() + interval '1 day'"]) {
    await assert.rejects(andra(sats), nekas('account_closed_is_final'), sats);
  }
  assert.deepEqual(await las(pool, 'SELECT * FROM identity.accounts WHERE id = $1', [konto]), stangt);
});

test('en stängd spelare öppnas aldrig, varken som spelare eller som konto', async (t) => {
  const pool = await medFixtur(t);
  const spelare = ID.spelare.a1;
  await pool.query("UPDATE play.players SET status = 'closed' WHERE id = $1", [spelare]);
  assert.deepEqual(
    await las(pool, `SELECT a.status AS konto, a.closed_at IS NOT NULL AS tid, a.epoch, p.status AS spelare
      FROM identity.accounts a JOIN play.players p ON p.id = a.id WHERE a.id = $1`, [spelare]),
    { konto: 'closed', tid: true, epoch: 2, spelare: 'closed' },
  );
  for (const status of ['active', 'blocked']) {
    await assert.rejects(pool.query('UPDATE play.players SET status = $2 WHERE id = $1', [spelare, status]), nekas('account_closed_is_final'));
    await assert.rejects(
      pool.query('UPDATE identity.accounts SET status = $2, closed_at = NULL WHERE id = $1', [spelare, status]),
      nekas('account_closed_is_final'),
    );
  }
  // Spelarens egen spärr håller också utan kontots.
  await pool.query('ALTER TABLE play.players DISABLE TRIGGER player_status_to_account');
  await assert.rejects(pool.query("UPDATE play.players SET status = 'active' WHERE id = $1", [spelare]), nekas('account_closed_is_final'));
});

test('spelarens status ändras i players och följer med till kontot', async (t) => {
  const pool = await medFixtur(t);
  const spelare = ID.spelare.a1;
  const status = (): Promise<Rad | undefined> => las(pool, 'SELECT status, epoch FROM identity.accounts WHERE id = $1', [spelare]);
  await pool.query("UPDATE play.players SET status = 'blocked' WHERE id = $1", [spelare]);
  assert.deepEqual(await status(), { status: 'blocked', epoch: 2 }, 'Spelarens sessioner slutar gälla.');
  await pool.query("UPDATE play.players SET status = 'active' WHERE id = $1", [spelare]);
  assert.deepEqual(await status(), { status: 'active', epoch: 3 });
  await assert.rejects(pool.query("UPDATE identity.accounts SET status = 'blocked' WHERE id = $1", [spelare]), nekas('account_player_link'));
  await assert.rejects(
    pool.query("UPDATE identity.accounts SET status = 'closed', closed_at = now() WHERE id = $1", [spelare]),
    nekas('account_player_link'),
  );
  assert.deepEqual(await status(), { status: 'active', epoch: 3 });
});

test('ett spelarkonto har alltid en spelare, och inget annat konto har en', async (t) => {
  const pool = await medFixtur(t);
  const konto = (tx: Fragare, role: string): Promise<Rad | undefined> =>
    las(tx, 'INSERT INTO identity.accounts (role, display_name) VALUES ($1, $2) RETURNING id', [role, 'Konto X']);
  const spelare = (tx: Fragare, id: unknown, bolag: string | null): Promise<unknown> =>
    tx.query("INSERT INTO play.players (id, operator_id, currency) VALUES ($1, $2, 'SEK')", [id, bolag]);

  await assert.rejects(konto(pool, 'player'), nekas('account_player_link'));
  await assert.rejects(transaktion(pool, async (tx) => spelare(tx, (await konto(tx, 'admin'))!.id, ID.bolag.a)), nekas('account_player_link'));
  await assert.rejects(spelare(pool, ID.konton.aAdmin, ID.bolag.a), nekas('account_player_link'));
  await assert.rejects(transaktion(pool, async (tx) => spelare(tx, (await konto(tx, 'player'))!.id, null)), {
    code: '23502',
    column: 'operator_id',
  });
  await assert.rejects(spelare(pool, '00000000-0000-4000-8000-000000000999', ID.bolag.a), nekas('players_id_fkey', '23503'));
  await transaktion(pool, async (tx) => spelare(tx, (await konto(tx, 'player'))!.id, ID.bolag.a));

  await assert.rejects(pool.query("UPDATE identity.accounts SET role = 'player' WHERE id = $1", [ID.konton.aAdmin]), nekas('account_player_link'));
  await assert.rejects(pool.query("UPDATE identity.accounts SET role = 'admin' WHERE id = $1", [ID.spelare.a1]), nekas('account_player_link'));
  const lost = await las(pool, `SELECT count(*) AS antal FROM identity.accounts a FULL JOIN play.players p ON p.id = a.id
    WHERE (a.role = 'player') IS DISTINCT FROM (p.id IS NOT NULL)`);
  assert.equal(lost!.antal, 0);
});

test('namn och e-post är unika över alla slags konton', async (t) => {
  const pool = await medFixtur(t);
  const logga = (namn: string, id: string, slag: string): Promise<unknown> =>
    pool.query('INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, $3)', [namn, id, slag]);
  const upptaget = nekas('account_logins_pkey', '23505');
  await logga('spelare@a.example', ID.spelare.a1, 'email');
  await assert.rejects(logga('spelare@a.example', ID.konton.aAdmin, 'email'), upptaget);
  await assert.rejects(logga('spelare-a1', ID.konton.aAdmin, 'name'), upptaget, 'En administratör tar inte en spelares namn.');
  await assert.rejects(logga('a-admin', ID.spelare.b1, 'name'), upptaget, 'En spelare tar inte en administratörs namn.');
  for (const namn of ['A-Admin', 'a admin', ' a-admin', 'a\u0001admin', '']) {
    await assert.rejects(logga(namn, ID.spelare.b1, 'name'), nekas('account_logins_name_key_check'), JSON.stringify(namn));
  }
  await assert.rejects(logga('ingen-adress', ID.spelare.b1, 'email'), nekas('account_logins_email_form'));
});

test('visningsnamn och språk har samma gränser som i dag', async (t) => {
  const pool = await medFixtur(t);
  const satt = (kolumn: string, varde: string | null): Promise<unknown> =>
    pool.query(`UPDATE identity.accounts SET ${kolumn} = $2 WHERE id = $1`, [ID.spelare.a1, varde]);
  for (const namn of ['Åö', 'x'.repeat(40)]) await satt('display_name', namn);
  for (const namn of ['x', 'x'.repeat(41), ' Namn', 'Namn ', 'Na\tmn', '']) {
    await assert.rejects(satt('display_name', namn), nekas('accounts_display_name_check'), JSON.stringify(namn));
  }
  for (const sprak of ['sv', 'en', null]) await satt('locale', sprak);
  await assert.rejects(satt('locale', 'de'), nekas('accounts_locale_check'));
});

test('ett bolags namn i adressen är unikt, och ett borttaget bolag kommer inte tillbaka', async (t) => {
  const pool = await medFixtur(t);
  const nytt = (slug: string): Promise<unknown> =>
    pool.query("INSERT INTO identity.operators (slug, name, default_currency) VALUES ($1, 'Bolag X', 'SEK')", [slug]);
  await assert.rejects(nytt('bolag-a'), nekas('operators_slug_key', '23505'));
  for (const slug of ['Bolag', '1-bolag', 'bolag--x', 'bolag-', 'x'.repeat(64)]) {
    await assert.rejects(nytt(slug), nekas('operators_slug_check'), slug);
  }
  const satt = (status: string): Promise<unknown> =>
    pool.query('UPDATE identity.operators SET status = $2 WHERE id = $1', [ID.bolag.avstangt, status]);
  await satt('active');
  await satt('removed');
  for (const status of ['active', 'suspended']) await assert.rejects(satt(status), nekas('operator_removed_is_final'));
  await assert.rejects(nytt('bolag-c'), nekas('operators_slug_key', '23505'), 'Ett borttaget bolags namn är fortfarande upptaget.');
});

const FORSTA_KONTOT = 'SELECT identity.create_first_scout_account($1, $2, $3, $4) AS skapat';

test('funktionen för det första kontot körs bara av migrator och bara en gång', async (t) => {
  const { pool, som } = await nyPglite(t);
  const sql = FORSTA_KONTOT;
  const varden = ['forsta', 'Första kontot', SALT, HASH];
  for (const roll of ['spelserver', 'webb', 'studio', 'dealerworker', 'lasning'] as const) {
    await assert.rejects(som(roll).query(sql, varden), { code: '42501' }, roll);
  }
  const migrator = som('migrator');
  await assert.rejects(migrator.query(sql, ['forsta', 'Första kontot', null, null]), nekas('first_account_password'));
  await assert.rejects(migrator.query(sql, ['Forsta', 'Första kontot', SALT, HASH]), nekas('account_logins_name_key_check'));
  assert.deepEqual(await las(migrator, sql, varden), { skapat: true });
  assert.deepEqual(await las(migrator, sql, ['andra', 'Andra kontot', HASH.slice(0, 32), HASH]), { skapat: false });
  assert.deepEqual(
    (await pool.query(`SELECT l.name_key, a.role, a.status, a.password_salt, j.action, j.operator_id, j.subject_id = a.id::text AS eget
      FROM identity.accounts a LEFT JOIN identity.account_logins l ON l.account_id = a.id LEFT JOIN identity.journal j ON j.actor_id = a.id`)).rows,
    [{ name_key: 'forsta', role: 'admin', status: 'active', password_salt: SALT, action: 'account.create', operator_id: null, eget: true }],
  );
});

test('bara ett Scout-konto hindrar det första kontot, aldrig en spelares eller ett bolags', async (t) => {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  const skapa = (namn: string): Promise<Rad | undefined> => las(som('migrator'), FORSTA_KONTOT, [namn, 'Första kontot', SALT, HASH]);
  const scouts = (sats: string): Promise<unknown> => pool.query(`UPDATE identity.accounts SET ${sats} WHERE id = $1`, [ID.konton.scout]);
  for (const sats of ["role = 'admin'", "role = 'chief'", "role = 'developer'", "status = 'blocked'", "status = 'closed', closed_at = now()"]) {
    await scouts(sats);
    assert.deepEqual(await skapa('forsta'), { skapat: false }, sats);
  }
  await scouts("role = 'operator'");
  const kvar = await pool.query('SELECT DISTINCT role FROM identity.accounts ORDER BY role');
  assert.deepEqual(kvar.rows, [{ role: 'operator' }, { role: 'player' }]);
  assert.deepEqual(await skapa('forsta'), { skapat: true });
  assert.deepEqual(await skapa('andra'), { skapat: false });
});
