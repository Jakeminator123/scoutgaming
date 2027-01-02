// Databasen själv prövar rättigheterna: riktig PostgreSQL 18, med TLS och en inloggning per roll. Allt i matrisen går,
// allt annat nekas med 42501. Det väntade läses ur matris.ts, och roller-matris.test.ts visar att den är lika med SQL-filen.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { type Fragare, type Klient, type Roll, skapaPool } from '@scout/grund-databas';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { lasRollfil, MATRIS, type Ratt, ROLLER, scramVerifierare, type Tjansteroll } from '@scout/grund-databas/roller';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { FILMDEALER, iVersion, KLIPP, laggIn, laggInFilm, nyttKlipp, nyVersion, scenversion, SOM_STILLBILD, somFilm } from './hjalp-film.ts';
import { SAMTYCKE } from './hjalp-person.ts';

const NEKAD = '42501';
const UPPTAGEN = '55P03';
const TJANSTER = ROLLER.filter((roll): roll is Tjansteroll => roll !== 'migrator');
const HEX64 = 'ab'.repeat(32);

/** true om satsen går, false om databasen säger att rätten saknas. Varje annat fel fäller provet. */
async function gar(fragare: Fragare, sql: string): Promise<boolean> {
  try {
    await fragare.query(sql);
    return true;
  } catch (fel) {
    if ((fel as { code?: string }).code === NEKAD) return false;
    throw new Error(`Oväntat fel från: ${sql}`, { cause: fel });
  }
}

interface Kolumn extends Record<string, unknown> {
  tabell: string;
  vy: boolean;
  kolumn: string;
  typ: string;
}

const lasKolumner = async (admin: Fragare): Promise<Kolumn[]> =>
  (await admin.query<Kolumn>(
    `SELECT n.nspname || '.' || c.relname AS tabell, c.relkind = 'v' AS vy, quote_ident(a.attname) AS kolumn, format_type(a.atttypid, a.atttypmod) AS typ
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
     WHERE n.nspname IN ('identity', 'play', 'publish', 'studio', 'ops') AND c.relkind IN ('r', 'v') ORDER BY 1, a.attnum`)).rows;

/** Alla satser för en roll, med svaret som matrisen ger. Rätten prövas innan en rad läses, så ingen sats ändrar något. */
function satser(roll: Tjansteroll, kolumner: readonly Kolumn[]): { sql: string; vantat: boolean }[] {
  const omfang = (tabell: string, ratt: Ratt): true | readonly string[] => MATRIS[tabell]?.[roll]?.[ratt] ?? [];
  const har = (tabell: string, ratt: Ratt, kolumn: string): boolean => {
    const del = omfang(tabell, ratt);
    return del === true || del.includes(kolumn);
  };
  const perKolumn = kolumner.flatMap(({ tabell, vy, kolumn, typ }) => [
    { sql: `SELECT ${kolumn} FROM ${tabell} WHERE false`, vantat: har(tabell, 'SELECT', kolumn) },
    ...(vy ? [] : [
      { sql: `INSERT INTO ${tabell} (${kolumn}) OVERRIDING SYSTEM VALUE SELECT NULL::${typ} WHERE false`, vantat: har(tabell, 'INSERT', kolumn) },
      { sql: `UPDATE ${tabell} SET ${kolumn} = DEFAULT WHERE false`, vantat: har(tabell, 'UPDATE', kolumn) },
    ]),
  ]);
  const perTabell = [...new Set(kolumner.filter(({ vy }) => !vy).map(({ tabell }) => tabell))].flatMap((tabell) => {
    const nagon = (ratt: Ratt): boolean => omfang(tabell, ratt) === true || (omfang(tabell, ratt) as readonly string[]).length > 0;
    const forsta = kolumner.find((rad) => rad.tabell === tabell && har(tabell, 'SELECT', rad.kolumn))?.kolumn ?? '1';
    return [
      { sql: `SELECT * FROM ${tabell} WHERE false`, vantat: omfang(tabell, 'SELECT') === true },
      { sql: `DELETE FROM ${tabell} WHERE false`, vantat: omfang(tabell, 'DELETE') === true },
      { sql: `SELECT ${forsta} FROM ${tabell} WHERE false FOR SHARE`, vantat: nagon('SELECT') && nagon('UPDATE') },
      { sql: `TRUNCATE ${tabell}`, vantat: false },
    ];
  });
  return [...perKolumn, ...perTabell];
}

const FORBJUDET = [
  ...['identity', 'play', 'publish', 'studio', 'ops', 'public'].map((schema) => `CREATE TABLE ${schema}.prov (id int)`),
  'CREATE SCHEMA prov',
  'CREATE TEMPORARY TABLE prov (id int)',
  'ALTER TABLE play.players ADD COLUMN prov int',
  'ALTER TABLE play.ledger DISABLE TRIGGER append_only',
  'ALTER TABLE studio.assets OWNER TO CURRENT_USER',
  'DROP TABLE ops.schema_migrations',
  'DROP VIEW studio.scene_files',
  'CREATE INDEX prov ON publish.games (name)',
  // Bordet skapas av databasen. Raden står här också, så att den inte försvinner om SQL-filen och matrisen ändras ihop.
  'INSERT INTO play.tables (id) SELECT NULL::uuid WHERE false',
  `SELECT identity.create_first_scout_account('prov', 'Prov', NULL, NULL)`,
  'CREATE ROLE prov',
  'ALTER ROLE CURRENT_USER CREATEDB',
  'GRANT migrator TO CURRENT_USER',
  'SET ROLE migrator',
  'SET SESSION AUTHORIZATION migrator',
  // Hade stängt av triggrarna och nycklarna.
  'SET session_replication_role = replica',
];

test('inloggad som var och en av rollerna: allt i matrisen går och allt annat nekas', async (t) => {
  const db = await nyProvdatabas(t);
  const kolumner = await lasKolumner(db.admin);
  assert.ok(new Set(kolumner.map(({ tabell }) => tabell)).size >= 50);
  for (const roll of TJANSTER) {
    await t.test(roll, async () => {
      const klient = await db.som(roll).connect();
      try {
        const [vem] = (await klient.query(
          'SELECT session_user::text AS session, current_user::text AS roll, s.ssl FROM pg_stat_ssl s WHERE s.pid = pg_backend_pid()')).rows;
        assert.deepEqual(vem, { session: roll, roll, ssl: true });
        // lasning läser skrivskyddat som förval, men det går att stänga av. Rättigheterna är skyddet.
        await klient.query('SET default_transaction_read_only = off');

        const fel: string[] = [];
        const prov = satser(roll, kolumner);
        assert.ok(prov.some(({ vantat }) => vantat) && prov.some(({ vantat }) => !vantat));
        for (const { sql, vantat } of prov) {
          if ((await gar(klient, sql)) !== vantat) fel.push(`${vantat ? 'nekades' : 'gick'}: ${sql}`);
        }
        for (const sql of FORBJUDET) if (await gar(klient, sql)) fel.push(`gick: ${sql}`);
        assert.deepEqual(fel, []);
      } finally {
        klient.release(true);
      }
    });
  }
});

test('lasning läser planen men skriver inget, inte heller genom installationen', async (t) => {
  const db = await nyProvdatabas(t);
  const lasning = db.som('lasning');
  const plan = await planera(lasning);
  assert.equal(plan.klar, true);
  assert.equal(plan.mal.roll, 'lasning');

  const rad = `INSERT INTO ops.schema_migrations (version, name, checksum, commit_sha) VALUES (999, 'prov', '${HEX64}', 'prov')`;
  await assert.rejects(lasning.query(rad), { code: '25006' }, 'skrivskyddat som förval');
  const klient = await lasning.connect();
  await klient.query('BEGIN READ WRITE');
  await assert.rejects(klient.query(rad), { code: NEKAD }, 'förvalet går att gå förbi, rättigheterna inte');
  klient.release(true);
  await assert.rejects(lasning.query(await lasRollfil('03-rattigheter')), /rattigheter_kor_som_migrator/);
  const filer = [...(await lasSchemafiler()), { version: 999, namn: 'prov', kontrollsumma: HEX64, sql: 'CREATE TABLE play.prov (id int)' }];
  for (const roll of ['lasning', 'migrator']) {
    await assert.rejects(installera(lasning, { mal: { ...plan.mal, roll }, bekrafta: true, commit: '0'.repeat(40), filer }));
  }
  assert.deepEqual(await planera(db.som('lasning')), plan, 'inget ändrades');
});

// Omläsningen av den som är inloggad: kontot och sedan sessionen, båda delat låsta. Frågan är densamma i alla tjänster
// med inloggade användare, så ingen av dem får sakna en kolumn.
const OMLASARE = ['webb', 'studio', 'spelserver'] as const;
const LASFRAGA = 'SELECT id, role, display_name, locale, status, epoch FROM identity.accounts WHERE id = $1 FOR SHARE';
const SESSIONSFRAGA = 'SELECT digest, account_id, surface, epoch, expires_at > now() AS galler FROM identity.sessions WHERE account_id = $1 FOR SHARE';

test('delat radlås räcker med rätt på en enda kolumn, och nekas utan den', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  for (const roll of ['spelserver', 'studio'] as const) {
    const pool = db.som(roll);
    assert.equal((await pool.query(LASFRAGA, [ID.spelare.a1])).rows.length, 1);
    await assert.rejects(pool.query('UPDATE identity.accounts SET status = status WHERE id = $1', [ID.spelare.a1]), { code: NEKAD });

    await db.admin.query(`REVOKE UPDATE (last_seen_at) ON identity.accounts FROM ${roll}`);
    await assert.rejects(pool.query(LASFRAGA, [ID.spelare.a1]), { code: NEKAD }, 'bara SELECT räcker inte');
    assert.equal((await pool.query(LASFRAGA.replace(' FOR SHARE', ''), [ID.spelare.a1])).rows.length, 1);

    await db.admin.query(`GRANT UPDATE (last_seen_at) ON identity.accounts TO ${roll}`);
    assert.equal((await pool.query(LASFRAGA, [ID.spelare.a1])).rows.length, 1);
  }
});

test('omläsningen går i alla tre tjänsterna och håller webbens ändring tills transaktionen är klar', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const blockerad = { sats: `status = 'blocked'`, efter: { status: 'blocked', epoch: 2 } };
  // En spelares status ändras i players. Lösenordet byter webben på kontot.
  const nyttLosenord = { sats: `password_salt = '${'cd'.repeat(16)}', password_hash = '${'cd'.repeat(64)}'`, efter: { epoch: 2 } };
  const fall = {
    webb: { konto: ID.konton.aAdmin, yta: 'operator', andring: blockerad },
    studio: { konto: ID.konton.scout, yta: 'scout', andring: blockerad },
    spelserver: { konto: ID.spelare.a1, yta: 'player', andring: nyttLosenord },
  };
  for (const [nr, roll] of OMLASARE.entries()) {
    await t.test(roll, async () => {
      const { konto, yta, andring } = fall[roll];
      const digest = String(nr).repeat(64);
      await db.som('webb').query(
        `INSERT INTO identity.sessions (digest, account_id, surface, epoch, expires_at) VALUES ($1, $2, $3, 1, now() + interval '1 hour')`, [digest, konto, yta]);
      const [fore] = (await db.admin.query('SELECT id, role, display_name, locale, status, epoch FROM identity.accounts WHERE id = $1', [konto])).rows;
      assert.equal(fore!['locale'], 'sv');

      const laser = await db.som(roll).connect();
      const webb = await db.som('webb').connect();
      const andra = (): Promise<unknown> => webb.query(`UPDATE identity.accounts SET ${andring.sats} WHERE id = $1`, [konto]);
      const loggaUt = (): Promise<unknown> => webb.query('DELETE FROM identity.sessions WHERE account_id = $1', [konto]);
      try {
        await webb.query(`SET lock_timeout = '200ms'`);
        await laser.query('BEGIN');
        assert.deepEqual((await laser.query(LASFRAGA, [konto])).rows, [fore]);
        assert.deepEqual((await laser.query(SESSIONSFRAGA, [konto])).rows, [{ digest, account_id: konto, surface: yta, epoch: 1, galler: true }]);
        await assert.rejects(andra(), { code: UPPTAGEN });
        await assert.rejects(loggaUt(), { code: UPPTAGEN });
        // Två som bara läser väntar inte på varandra.
        for (const annan of OMLASARE) assert.equal((await db.som(annan).query(LASFRAGA, [konto])).rows.length, 1, annan);
        await laser.query('COMMIT');

        await andra();
        await loggaUt();
        assert.deepEqual((await laser.query(LASFRAGA, [konto])).rows, [{ ...fore, ...andring.efter }]);
        assert.deepEqual((await laser.query(SESSIONSFRAGA, [konto])).rows, []);
      } finally {
        laser.release(true);
        webb.release(true);
      }
    });
  }
});

/** Triggrarna kör med anroparens rätt. Saknar en roll läsrätt på det som en spärr läser faller hela skrivningen. */
test('rollerna klarar sina riktiga skrivningar genom databasens spärrar', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const iTransaktion = async (roll: Roll, arbete: (tx: Klient) => Promise<void>): Promise<void> => {
    const tx = await db.som(roll).connect();
    try {
      await tx.query('BEGIN');
      await arbete(tx);
      await tx.query('COMMIT');
    } finally {
      tx.release(true);
    }
  };

  await t.test('spelservern: reservation, insats, runda och avräkning', () => iTransaktion('spelserver', async (tx) => {
    const spelare = ID.spelare.a1, bord = ID.bord.oppet, runda = randomUUID(), sko = randomUUID();
    const ledger = (slag: string, belopp: number): Promise<unknown> => tx.query(
      `INSERT INTO play.ledger (player_id, table_id, round_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint)
       SELECT id, $2, $3, $4, $5, balance_minor, currency, $6, '${HEX64}' FROM play.players WHERE id = $1`,
      [spelare, bord, runda, slag, belopp, `${runda}:${slag}`]);
    await tx.query(LASFRAGA, [spelare]);
    await tx.query('SELECT id FROM play.tables WHERE id = $1 FOR NO KEY UPDATE', [bord]);
    await tx.query('SELECT balance_minor FROM play.players WHERE id = $1 FOR NO KEY UPDATE', [spelare]);
    await tx.query(`INSERT INTO play.wallet_reservations (reservation_id, player_id, table_id, kind, amount_minor) VALUES ($1, $2, $3, 'stake', 100)`, [runda, spelare, bord]);
    await tx.query('UPDATE play.wallet_reservations SET amount_minor = 200 WHERE reservation_id = $1', [runda]);
    await tx.query('DELETE FROM play.wallet_reservations WHERE reservation_id = $1', [runda]);
    await tx.query('INSERT INTO play.wallet_hands (table_id, player_id) VALUES ($1, $2)', [bord, spelare]);
    await tx.query('UPDATE play.players SET balance_minor = balance_minor - 200 WHERE id = $1', [spelare]);
    await ledger('stake', -200);
    await tx.query(`INSERT INTO play.shoes (id, table_id, commitment, opened_at) VALUES ($1, $2, '${HEX64}', now())`, [sko, bord]);
    await tx.query(
      `INSERT INTO play.rounds (id, table_id, game_id, game_version, shoe_id, started_at)
       SELECT $1, id, game_id, game_version, $3, now() FROM play.tables WHERE id = $2`, [runda, bord, sko]);
    await tx.query(`UPDATE play.tables SET phase = 'running', open_round_id = $2, version = version + 1 WHERE id = $1`, [bord, runda]);
    await tx.query('DELETE FROM play.wallet_hands WHERE table_id = $1 AND player_id = $2', [bord, spelare]);
    await tx.query('UPDATE play.players SET balance_minor = balance_minor + 400 WHERE id = $1', [spelare]);
    await ledger('payout', 400);
    await tx.query('UPDATE play.rounds SET settled_at = now() WHERE id = $1', [runda]);
    await tx.query(`UPDATE play.shoes SET closed_at = now(), proof = '{}' WHERE id = $1`, [sko]);
    await tx.query(
      `INSERT INTO play.settlements (round_id, player_id, game_operator_id, player_operator_id, game_id, table_id, currency, staked_minor, returned_minor, settled_at)
       SELECT $1, p.id, t.operator_id, p.operator_id, t.game_id, t.id, p.currency, 200, 400, now() FROM play.players p, play.tables t WHERE p.id = $2 AND t.id = $3`,
      [runda, spelare, bord]);
    await tx.query(`UPDATE play.tables SET phase = 'open', open_round_id = NULL, version = version + 1 WHERE id = $1`, [bord]);
  }));

  await t.test('webben: konto, medlemskap, bolag, adress och spel', () => iTransaktion('webb', async (tx) => {
    const konto = randomUUID();
    await tx.query(`INSERT INTO identity.accounts (id, role, display_name) VALUES ($1, 'operator', 'Provkonto')`, [konto]);
    await tx.query(`INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ('provkonto', $1, 'name')`, [konto]);
    await tx.query(`UPDATE identity.accounts SET password_salt = $2, password_hash = $3 WHERE id = $1`, [konto, 'ab'.repeat(16), 'ab'.repeat(64)]);
    await tx.query(`INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'member', 'active')`, [ID.bolag.a, konto]);
    await tx.query(`UPDATE identity.operators SET name = 'Bolag A2', revision = revision + 1 WHERE id = $1`, [ID.bolag.a]);
    await tx.query(`INSERT INTO identity.journal (operator_id, actor_id, action, subject_kind, subject_id) VALUES ($1, $2, 'member.add', 'account', $3)`, [ID.bolag.a, ID.konton.aAdmin, konto]);
    await tx.query(`UPDATE publish.game_addresses SET state = 'previous' WHERE game_id = $1 AND state = 'current'`, [ID.spel.oppet]);
    await tx.query(`INSERT INTO publish.game_addresses (operator_id, address, game_id, state) VALUES ($1, 'nytt-namn', $2, 'current')`, [ID.bolag.a, ID.spel.oppet]);
    await tx.query(`UPDATE publish.games SET status = 'paused', paused_by = 'operator', revision = revision + 1 WHERE id = $1`, [ID.spel.oppet]);
  }));

  await t.test('studion: ett nytt schema, en ny bakning, en ny scenversion, en ny spelversion och ett jobb', () => iTransaktion('studio', async (tx) => {
    // Raderna först, sedan scenversionen som låser dem. Allt i samma transaktion.
    await tx.query(`INSERT INTO studio.motion_schedules (id, version, game_kind, label, table_shape) SELECT id, 90, game_kind, label, table_shape FROM studio.motion_schedules`);
    await tx.query(
      `INSERT INTO studio.motion_schedule_items (schedule_id, schedule_version, position, level, action, required, motion_id, motion_version)
       SELECT schedule_id, 90, position, level, action, required, motion_id, motion_version FROM studio.motion_schedule_items WHERE schedule_version = 1`);
    await tx.query(
      `INSERT INTO studio.motion_bakes (dealer_id, dealer_version, bake_version, motion_id, motion_version, hand_profile, hand_profile_version, scene_height_mm, footrest_mm, profile_revision, code_version, asset_id)
       SELECT dealer_id, dealer_version, 90, motion_id, motion_version, hand_profile, hand_profile_version, scene_height_mm, footrest_mm, profile_revision, code_version, asset_id
       FROM studio.motion_bakes WHERE bake_version = 1`);
    await tx.query(
      `INSERT INTO studio.scene_versions (scene_id, version, dealer_id, dealer_version, bake_version, table_design_id, background_id, schedule_id, schedule_version, chair_asset_id, still_asset_id, placement, created_by)
       SELECT scene_id, 90, dealer_id, dealer_version, 90, table_design_id, background_id, schedule_id, 90, chair_asset_id, still_asset_id, placement, created_by
       FROM studio.scene_versions WHERE scene_id = $1 AND version = 1`, [ID.scener.scen1]);
    await tx.query(
      `INSERT INTO publish.game_versions (game_id, version, operator_id, scene_id, scene_version, language, limit_preset, min_minor, max_minor, side_max_minor, refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms, request_id, published_by)
       SELECT game_id, 90, operator_id, scene_id, 90, language, limit_preset, min_minor, max_minor, side_max_minor, refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms, gen_random_uuid(), published_by
       FROM publish.game_versions WHERE game_id = $1 AND version = 1`, [ID.spel.oppet]);
    await tx.query('UPDATE publish.games SET current_version = 90 WHERE id = $1', [ID.spel.oppet]);
    await tx.query(`INSERT INTO identity.journal (actor_id, action, subject_kind, subject_id) VALUES ($1, 'game.publish', 'game', $2)`, [ID.konton.scout, ID.spel.oppet]);
    await tx.query(`INSERT INTO studio.jobs (kind, payload, max_attempts, lease_seconds, created_by) VALUES ('bake', '{}', 3, 60, $1)`, [ID.konton.scout]);
  }));

  await t.test('studion: en filmdealer med ett klipp, granskningen, en sko, en filmscen och en stillbild', async () => {
    await laggInFilm(db.admin);
    await iTransaktion('studio', async (tx) => {
      const sko = randomUUID();
      const vem = `review = 'approved', reviewed_by = '${ID.konton.scout}', reviewed_at = now()`;
      await laggIn(tx, 'studio.table_props', { id: sko, kind: 'sko', label: 'Sko 2', table_shape: 'halvcirkel', cameras: ['kamera-1'] });
      await nyttKlipp(tx, randomUUID(), { derived_clip_id: KLIPP.forsta, derived_by: 'flyttat-kort', card: 3 });
      await nyVersion(tx, 2);
      await iVersion(tx, 2, 1, KLIPP.forsta);
      await iVersion(tx, 2, 2, KLIPP.andra, { choice: 'variant', frequency: 'ibland' });
      await tx.query(`UPDATE studio.film_clips SET rights = 'cleared', remarks = 'prov', ${vem} WHERE id = $1`, [KLIPP.forsta]);
      await tx.query(`UPDATE studio.film_dealer_versions SET ${vem} WHERE dealer_id = $1 AND version = 2`, [FILMDEALER]);
      await scenversion(tx, 91, { ...somFilm(2), shoe_id: sko });
      await scenversion(tx, 92, SOM_STILLBILD);
    });
  });

  await t.test('studion: ett klippkort och ett klippval, ändrade och raderade, och frågan om äldre spelversioner', () => iTransaktion('studio', async (tx) => {
    const [kort, val] = [randomUUID(), randomUUID()];
    const plats = { action: 'ge-kort', seat: 1, hand: 1, card: 2, start_anchor: 'A2.3', end_anchor: 'A2.3' };
    await laggIn(tx, 'studio.clip_cards', { id: kort, dealer_id: FILMDEALER, ...plats, description: 'Ett lugnt kort' });
    await tx.query(`UPDATE studio.clip_cards SET description = 'Lugnt', mood = 'glad', calm = true, revision = revision + 1 WHERE id = $1`, [kort]);
    await laggIn(tx, 'studio.clip_choices', { id: val, dealer_id: FILMDEALER, clip_id: KLIPP.andra, sha256: HEX64, ...plats, choice: 'forval' });
    await tx.query(`UPDATE studio.clip_choices SET card = 3, choice = 'variant', frequency = 'ibland', suffix = 'nick', resting = true, revision = revision + 1 WHERE id = $1`, [val]);
    await tx.query(
      `UPDATE studio.clip_choices SET suffix = NULL, withdrawn_at = now(), withdrawn_by = $2, removed_at = now(), removed_by = $2, revision = revision + 1 WHERE id = $1`,
      [val, ID.konton.scout]);
    await tx.query('SELECT game_id, game_version FROM publish.older_versions_in_use($1::uuid[])', [[ID.spel.oppet]]);
  }));

  await t.test('ankarbilden: dealerworkern lägger till den och studion godkänner den, aldrig tvärtom', async () => {
    const [jobb, ruta, bild] = [randomUUID(), randomUUID(), randomUUID()];
    // Läget är med, så att nästa delprov inte hämtar det här jobbet.
    await laggIn(db.admin, 'studio.jobs', {
      id: jobb, kind: 'ankarbild', payload: '{}', status: 'cancelled', finished_at: '2026-01-01', max_attempts: 1, lease_seconds: 60, created_by: ID.konton.scout,
    });
    const laggTill = (roll: Tjansteroll, granskning = '', varden = ''): Promise<{ rows: Record<string, unknown>[] }> => db.som(roll).query(
      `INSERT INTO studio.film_anchor_images (dealer_id, dealer_kind, anchor, anchor_version, seat, hand, card, direction, camera, table_shape, light,
         motion_id, motion_version, motion_frame, dock_asset_id, image_asset_id, job_id${granskning})
       SELECT dealer_id, dealer_kind, start_anchor, start_anchor_version, seat, hand, card, direction, camera, table_shape, 'ljus-1',
         motion_id, motion_version, motion_first_frame, $2::uuid, $3::uuid, $4::uuid${varden}
       FROM studio.film_clips WHERE id = $1 RETURNING dealer_id, review, reviewed_by`, [KLIPP.forsta, ruta, bild, jobb]);
    for (const id of [ruta, bild]) {
      await laggIn(db.som('dealerworker'), 'studio.assets',
        { id, kind: 'filmklipp', store: 'blob', path: `prov/${id}`, sha256: HEX64, bytes: 1, content_type: 'image/webp' });
    }
    const vem = `'${ID.konton.scout}'::uuid`;
    await assert.rejects(laggTill('dealerworker', ', review, reviewed_by, reviewed_at', `, 'approved', ${vem}, now()`), { code: NEKAD });
    await assert.rejects(laggTill('studio'), { code: NEKAD });
    assert.deepEqual((await laggTill('dealerworker')).rows, [{ dealer_id: FILMDEALER, review: 'pending', reviewed_by: null }]);

    const godkann = `UPDATE studio.film_anchor_images SET review = 'approved', reviewed_by = ${vem}, reviewed_at = now() RETURNING review`;
    await assert.rejects(db.som('dealerworker').query(godkann), { code: NEKAD });
    assert.deepEqual((await db.som('studio').query(godkann)).rows, [{ review: 'approved' }]);
  });

  await t.test('tagningen: dealerworkern lägger till filerna, studion sparar snitt, ett klipp och borttagningen, aldrig tvärtom', async () => {
    const [worker, studio] = [db.som('dealerworker'), db.som('studio')];
    const [take_id, original, dockfilm, bild] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    for (const id of [original, dockfilm, bild]) {
      await laggIn(worker, 'studio.assets', { id, kind: 'filmklipp', store: 'blob', path: `prov/${id}`, sha256: HEX64, bytes: 1, content_type: 'video/mp4' });
    }
    const av = { created_by: ID.konton.scout };
    const tagning = {
      id: take_id, dealer_id: FILMDEALER, camera: 'kamera-1', table_shape: 'halvcirkel', method: 'genererad-dockfilm', quality: 'prov',
      original_asset_id: original, processed_asset_id: dockfilm, frames: 240, fps: 24, width: 1280, height: 720, cards: 'syns-inte', measured: '{}', ...av,
    };
    const stillbild = { take_id, dealer_id: FILMDEALER, frame: 0, asset_id: bild };
    const snitt = (version: number): Record<string, unknown> => ({ take_id, dealer_id: FILMDEALER, version, cuts: '{}', ...av });
    const taBort = 'UPDATE studio.film_takes SET removed_at = now(), removed_by = $2 WHERE id = $1';

    await assert.rejects(laggIn(studio, 'studio.film_takes', tagning), { code: NEKAD });
    await assert.rejects(laggIn(worker, 'studio.film_takes', { ...tagning, removed_at: '2026-01-01', removed_by: ID.konton.scout }), { code: NEKAD });
    await laggIn(worker, 'studio.film_takes', tagning);
    await assert.rejects(laggIn(studio, 'studio.film_take_stills', stillbild), { code: NEKAD });
    await laggIn(worker, 'studio.film_take_stills', stillbild);
    await laggIn(worker, 'studio.film_take_cuts', snitt(1));
    await laggIn(studio, 'studio.film_take_cuts', snitt(2));
    await nyttKlipp(studio, randomUUID(), { take_id, cut_version: 2, cut_position: 1, original_asset_id: original, processed_asset_id: dockfilm });
    await assert.rejects(worker.query(taBort, [take_id, ID.konton.scout]), { code: NEKAD });
    await studio.query(taBort, [take_id, ID.konton.scout]);
    assert.deepEqual((await studio.query('SELECT removed_by FROM studio.film_takes WHERE id = $1', [take_id])).rows, [{ removed_by: ID.konton.scout }]);
  });

  await t.test('dockbygget: studion startar, väljer och stänger, dealerworkern lägger till en fil, aldrig tvärtom', async () => {
    const [worker, studio] = [db.som('dealerworker'), db.som('studio')];
    const [person, dealer_id, build_id, jobb, yta, vy, bild] = Array.from({ length: 7 }, () => randomUUID());
    const av = ID.konton.scout;
    // Läget är med, så att ett senare delprov inte hämtar det här jobbet.
    await laggIn(db.admin, 'studio.jobs', {
      id: jobb, kind: 'dockbygge', payload: '{}', status: 'cancelled', finished_at: '2026-01-01', max_attempts: 1, lease_seconds: 60, created_by: av,
    });
    await laggIn(studio, 'studio.persons', { id: person, slug: 'provperson-bygge', label: 'Provperson A', created_by: av });
    await laggIn(studio, 'studio.dealers', { id: dealer_id, slug: 'dealer-bygge', label: 'Dealer bygge', person_id: person });
    const nyFil = (pool: Fragare, id: string | undefined, kind: string): Promise<void> => laggIn(pool, 'studio.assets',
      { id, kind, store: 'blob', path: `prov/${id}`, sha256: HEX64, bytes: 1, content_type: 'image/webp', person_id: person });
    await nyFil(studio, yta, 'dockor');
    await nyFil(worker, vy, 'personer');
    await nyFil(worker, bild, 'personer');
    const starta = (pool: Fragare): Promise<unknown> => pool.query(
      `INSERT INTO studio.doll_builds (id, dealer_id, person_id, source, rig_id, hand_profile, created_by)
       SELECT $1, $2, $3, 'inputs', id, 'hand-1', $4 FROM studio.rigs LIMIT 1`, [build_id, dealer_id, person, av]);
    const vyrad = { build_id, dealer_id, kind: 'vy', view: 'fram', asset_id: vy, job_id: jobb };
    const valj = 'UPDATE studio.doll_build_files SET chosen_at = now(), chosen_by = $2 WHERE asset_id = $1';
    const stang = 'UPDATE studio.doll_builds SET closed_at = now() WHERE id = $1';

    await assert.rejects(starta(worker), { code: NEKAD });
    await starta(studio);
    await laggIn(studio, 'studio.doll_build_files', { build_id, dealer_id, kind: 'yta', asset_id: yta });
    await assert.rejects(laggIn(worker, 'studio.doll_build_files', { ...vyrad, chosen_at: '2026-01-01', chosen_by: av }), { code: NEKAD });
    await laggIn(worker, 'studio.doll_build_files', vyrad);
    await assert.rejects(worker.query(valj, [vy, av]), { code: NEKAD });
    await assert.rejects(worker.query(stang, [build_id]), { code: NEKAD });
    // Mätningen blir en fil i bygget. Den markerar aldrig personens underlag som valt.
    const underlag = { person_id: person, kind: 'image', asset_id: bild, view: 'fram' };
    await assert.rejects(laggIn(worker, 'studio.person_inputs', { ...underlag, selected: true }), { code: NEKAD });
    await laggIn(worker, 'studio.person_inputs', underlag);
    await assert.rejects(worker.query('UPDATE studio.person_inputs SET selected = true WHERE asset_id = $1', [bild]), { code: NEKAD });
    await studio.query('UPDATE studio.person_inputs SET selected = true WHERE asset_id = $1', [bild]);

    await studio.query(valj, [vy, av]);
    await studio.query(stang, [build_id]);
    assert.deepEqual(
      (await worker.query(
        `SELECT f.kind, f.chosen_by, b.closed_at IS NOT NULL AS stangt FROM studio.doll_builds b JOIN studio.doll_build_files f ON f.build_id = b.id
         WHERE b.id = $1 ORDER BY f.kind`, [build_id])).rows,
      [{ kind: 'vy', chosen_by: av, stangt: true }, { kind: 'yta', chosen_by: null, stangt: true }]);
  });

  const person_id = randomUUID();
  const personfil = (id: string, person: string | null): Record<string, unknown> =>
    ({ id, kind: 'personer', store: 'blob', path: `prov/${id}`, sha256: HEX64, bytes: 1, content_type: 'image/webp', person_id: person });
  await t.test('studion: en person med samtycke, en dealer som får sin person, en egen rörelse, en beställning och ett godkännande', () => iTransaktion('studio', async (tx) => {
    const [dealer_id, egen, fil] = [randomUUID(), randomUUID(), randomUUID()];
    await laggIn(tx, 'studio.persons', { id: person_id, slug: 'person-1', label: 'Person 1', created_by: ID.konton.scout });
    await laggIn(tx, 'studio.person_consents', { person_id, scope: 'prov', given_at: '2026-01-01', recorded_by: ID.konton.scout, ...SAMTYCKE });
    await laggIn(tx, 'studio.dealers', { id: dealer_id, slug: 'dealer-9', label: 'Dealer 9' });
    await laggIn(tx, 'studio.assets', personfil(fil, person_id));
    await tx.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [person_id, dealer_id]);
    await laggIn(tx, 'studio.motions', { id: egen, slug: 'egen-9', label: 'Egen', action: 'vinka', dealer_id });
    await tx.query(`INSERT INTO studio.motion_versions SELECT (jsonb_populate_record(v, $1::jsonb)).* FROM studio.motion_versions v LIMIT 1`,
      [JSON.stringify({ motion_id: egen, asset_id: fil })]);
    await laggIn(tx, 'studio.orders', { request_key: randomUUID(), dealer_id, person_id, method: 'gor-klar', recipe: '{}', plan_hash: HEX64, created_by: ID.konton.scout });
    await tx.query(`INSERT INTO studio.dealer_version_checks (dealer_id, version, part, checked_by) SELECT dealer_id, version, 'ansikte', $1 FROM studio.dealer_versions`, [ID.konton.scout]);
  }));

  await t.test('dealerworkern: personens tvättade bild och dess rad', () => iTransaktion('dealerworker', async (tx) => {
    const fil = randomUUID();
    await laggIn(tx, 'studio.assets', personfil(fil, person_id));
    await laggIn(tx, 'studio.person_inputs', { person_id, kind: 'image', asset_id: fil, view: 'fram' });
  }));

  await t.test('dealerworkern: hämta jobbet, lägg till en fil, en dockversion och en bakning', () => iTransaktion('dealerworker', async (tx) => {
    const jobb = await tx.query(
      `UPDATE studio.jobs SET status = 'running', attempts = attempts + 1, worker_id = 'prov', heartbeat_at = now(), started_at = now()
       WHERE id = (SELECT id FROM studio.jobs WHERE status = 'queued' ORDER BY available_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id`);
    assert.equal(jobb.rows.length, 1);
    const fil = randomUUID();
    await tx.query(`INSERT INTO studio.assets (id, kind, store, path, sha256, bytes, content_type) VALUES ($1, 'rorelser', 'blob', $2, '${HEX64}', 1, 'model/gltf-binary')`, [fil, `prov/${fil}`]);
    await tx.query(
      `INSERT INTO studio.dealer_versions (dealer_id, version, rig_id, hand_profile, hand_profile_version, source_height_mm, scene_height_mm, footrest_mm, profile_revision, code_version)
       SELECT dealer_id, 90, rig_id, hand_profile, hand_profile_version, source_height_mm, scene_height_mm, footrest_mm, profile_revision, code_version
       FROM studio.dealer_versions ORDER BY dealer_id, version LIMIT 1`);
    await tx.query(
      `INSERT INTO studio.motion_bakes (dealer_id, dealer_version, bake_version, motion_id, motion_version, hand_profile, hand_profile_version, scene_height_mm, footrest_mm, profile_revision, code_version, asset_id)
       SELECT dealer_id, 90, 1, motion_id, motion_version, hand_profile, hand_profile_version, scene_height_mm, footrest_mm, profile_revision, code_version, $1
       FROM studio.motion_bakes ORDER BY dealer_id, dealer_version, motion_id LIMIT 1`, [fil]);
    await tx.query(`UPDATE studio.jobs SET status = 'succeeded', finished_at = now() WHERE id = $1`, [jobb.rows[0]!['id']]);
  }));
});

test('spelservern läser vilken dealer en scenversion visar, och ingenting annat i studion', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const spelserver = db.som('spelserver');
  // Skrivna för sig, inte lästa ur matrisen: en kolumn till ska fälla provet också när SQL-filen och matrisen ändras ihop.
  const FYRA = ['scene_id', 'version', 'dealer_id', 'film_dealer_id'];
  const fraga = `SELECT ${FYRA.join(', ')} FROM studio.scene_versions ORDER BY scene_id, version`;
  const { rows } = await spelserver.query(fraga);
  assert.ok(rows.some((rad) => rad['dealer_id'] !== null));
  assert.deepEqual(rows, (await db.admin.query(fraga)).rows);

  const studions = (await lasKolumner(db.admin)).filter(({ tabell }) => tabell.startsWith('studio.'));
  const andra = studions.filter(({ tabell, kolumn }) => tabell === 'studio.scene_versions' && !FYRA.includes(kolumn)).map(({ kolumn }) => kolumn);
  const tabeller = [...new Set(studions.map(({ tabell }) => tabell))].filter((tabell) => tabell !== 'studio.scene_versions');
  assert.ok(andra.includes('placement') && andra.includes('created_by'));
  for (const tabell of ['studio.dealers', 'studio.scenes', 'studio.persons', 'studio.scene_files']) assert.ok(tabeller.includes(tabell), tabell);
  for (const sats of [
    'SELECT * FROM studio.scene_versions',
    ...andra.map((kolumn) => `SELECT ${kolumn} FROM studio.scene_versions`),
    ...tabeller.map((tabell) => `SELECT FROM ${tabell}`),
    'SELECT scene_id FROM studio.scene_versions FOR SHARE',
    'INSERT INTO studio.scene_versions (scene_id, version) SELECT scene_id, 90 FROM studio.scene_versions',
    ...FYRA.map((kolumn) => `UPDATE studio.scene_versions SET ${kolumn} = ${kolumn}`),
    'DELETE FROM studio.scene_versions',
    'TRUNCATE studio.scene_versions',
  ]) await assert.rejects(spelserver.query(sats), { code: NEKAD }, sats);
});

test('dealerworkern lägger till en docka men kan inte godkänna den, inte heller i någon annans namn', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const kopia = 'dealer_id, rig_id, hand_profile, hand_profile_version, source_height_mm, scene_height_mm, footrest_mm, profile_revision, code_version';
  const laggTill = (version: number, granskning = '', varden = ''): Promise<{ rows: Record<string, unknown>[] }> => db.som('dealerworker').query(
    `INSERT INTO studio.dealer_versions (version, ${kopia}${granskning}) SELECT ${version}, ${kopia}${varden}
     FROM studio.dealer_versions ORDER BY dealer_id, version LIMIT 1 RETURNING review, reviewed_by, reviewed_at`);
  const vem = `'${ID.konton.scout}'::uuid`;

  for (const utfall of ['approved', 'rejected']) {
    await assert.rejects(laggTill(90, ', review, reviewed_by, reviewed_at', `, '${utfall}', ${vem}, now()`), { code: NEKAD }, utfall);
  }
  assert.deepEqual((await laggTill(90)).rows, [{ review: 'pending', reviewed_by: null, reviewed_at: null }]);

  const godkann = `UPDATE studio.dealer_versions SET review = 'approved', reviewed_by = ${vem}, reviewed_at = now() WHERE version = 90 RETURNING review`;
  await assert.rejects(db.som('dealerworker').query(godkann), { code: NEKAD });
  assert.deepEqual((await db.som('studio').query(godkann)).rows, [{ review: 'approved' }]);
});

test('en begäran om avbrott står fast: den första gäller, och studion kan inte ta tillbaka den', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const studio = db.som('studio');
  const { scout, aAdmin } = ID.konton;
  const [jobb] = (await studio.query(
    `INSERT INTO studio.jobs (kind, payload, max_attempts, lease_seconds, created_by) VALUES ('bake', '{}', 3, 60, $1) RETURNING id`, [scout])).rows;
  const andra = (roll: Tjansteroll, sats: string): Promise<unknown> => db.som(roll).query(`UPDATE studio.jobs SET ${sats} WHERE id = $1`, [jobb!['id']]);
  const las = async (): Promise<unknown> =>
    (await studio.query('SELECT cancel_requested_at, cancel_requested_by FROM studio.jobs WHERE id = $1', [jobb!['id']])).rows;

  await andra('studio', `cancel_requested_at = now(), cancel_requested_by = '${scout}'`);
  const forsta = await las();
  for (const sats of [
    'cancel_requested_at = NULL, cancel_requested_by = NULL',
    'cancel_requested_by = NULL',
    `cancel_requested_at = now() + interval '1 second'`,
    `cancel_requested_by = '${aAdmin}'`,
  ]) await assert.rejects(andra('studio', sats), { code: '23514', constraint: 'job_cancel_is_final' }, sats);
  await andra('dealerworker', `status = 'cancelled', finished_at = now()`);
  assert.deepEqual(await las(), forsta);
});

test('ett lösenord som räknats om i förväg sparas precis som det skickas, och går att logga in med', async (t) => {
  const db = await nyProvdatabas(t);
  // Rollerna är gemensamma för alla prov i klustret, så provet använder en egen.
  const roll = `prov_${randomBytes(6).toString('hex')}`;
  const losenord = randomBytes(24).toString('base64url');
  const verifierare = scramVerifierare(losenord);
  assert.match(verifierare, /^SCRAM-SHA-256\$4096:[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=:[A-Za-z0-9+/]{43}=$/);
  assert.notEqual(scramVerifierare(losenord), verifierare, 'nytt salt varje gång');
  for (const fel of ['', 'med blanksteg', 'med\nradbrytning', 'lösenord']) assert.throws(() => scramVerifierare(fel), /ASCII/);

  const anslut = async (hemlighet: string): Promise<unknown> => {
    const adress = new URL(db.adress('lasning'));
    adress.username = roll;
    adress.password = hemlighet;
    const pool = skapaPool({ adress: adress.href, ca: db.ca, max: 1 });
    try {
      return (await pool.query('SELECT current_user::text AS roll')).rows;
    } finally {
      await pool.end();
    }
  };
  await db.admin.query(`CREATE ROLE ${roll} LOGIN PASSWORD '${verifierare}'; GRANT CONNECT ON DATABASE ${db.namn} TO ${roll}`);
  try {
    const [sparat] = (await db.admin.query('SELECT rolpassword AS losenord FROM pg_authid WHERE rolname = $1', [roll])).rows;
    assert.equal(sparat!['losenord'], verifierare);
    assert.deepEqual(await anslut(losenord), [{ roll }]);
    await assert.rejects(anslut(`${losenord}x`), { code: '28P01' });
  } finally {
    await db.admin.query(`REVOKE ALL ON DATABASE ${db.namn} FROM ${roll}; DROP ROLE ${roll}`);
  }
});
