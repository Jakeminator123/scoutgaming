import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { MED_AGARENS_RATT } from '@scout/grund-databas/roller';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur, laggInRunda, NU } from '@scout/prov-fixtur';
import type { Databaspool, Rad } from '../typer.ts';
import { FILMDEALER, FILMFIL, KLIPP, laggIn, laggInFilm } from './hjalp-film.ts';

const EGNA = "n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'";
const HASH = 'a'.repeat(64);
const RUNDA = '00000000-0000-4000-8000-000000000901';
const SKO = '00000000-0000-4000-8000-000000000902';
const fast = { code: '23514', constraint: 'append_only' };

const las = async <R extends Rad>(pool: Databaspool, sql: string, varden?: readonly unknown[]): Promise<R[]> =>
  (await pool.query<R>(sql, varden)).rows;
const namn = async (pool: Databaspool, sql: string): Promise<string[]> =>
  (await las<{ namn: string }>(pool, sql)).map((rad) => rad.namn);

// Tabellerna räknas mot granser.json, aldrig mot ett tal, så att ett senare steg bara lägger till sin rad där.
const GRANSER = JSON.parse(await readFile(new URL('../../../granser.json', import.meta.url), 'utf8')) as {
  scheman: string[];
  tabeller: Record<string, { agare: string; lasare: string[] }>;
};
/** En vy har en ägare i samma lista som tabellerna men inga egna rader. */
const VYER = [
  'studio.dealer_files', 'studio.locked_scene_assets', 'studio.person_files', 'studio.person_games', 'studio.person_scenes', 'studio.scene_files',
];
const TABELLER = Object.keys(GRANSER.tabeller).filter((ett) => !VYER.includes(ett)).sort();

/**
 * Fasta tabeller, och de kolumner som ändå får ändras. Journalen, filmdealerns klipp och schemats rader har en egen spärr, som
 * släpper just det som raderingen av en person tömmer. Den provas i schema-person.test.ts och schema-klippval.test.ts.
 */
const FASTA: Readonly<Record<string, readonly string[]>> = {
  'identity.journal': [],
  'ops.schema_migrations': [],
  'play.ledger': [],
  'play.settlements': [],
  'play.table_audit': [],
  'play.table_receipts': [],
  'play.table_ticks': [],
  'publish.game_versions': [],
  'studio.backgrounds': ['licence'],
  'studio.dealer_version_checks': [],
  'studio.dealer_versions': ['review', 'reviewed_by', 'reviewed_at'],
  'studio.doll_build_files': ['chosen_at', 'chosen_by'],
  'studio.doll_builds': ['closed_at'],
  'studio.film_anchor_images': ['review', 'reviewed_by', 'reviewed_at'],
  'studio.film_clips': ['rights', 'remarks', 'review', 'reviewed_by', 'reviewed_at'],
  'studio.film_dealer_clips': [],
  'studio.film_dealer_versions': ['review', 'reviewed_by', 'reviewed_at'],
  'studio.film_take_cuts': [],
  'studio.film_take_stills': [],
  'studio.film_takes': ['removed_at', 'removed_by'],
  'studio.motion_bakes': [],
  'studio.motion_schedule_items': [],
  'studio.motion_schedules': [],
  'studio.motion_versions': ['rights', 'remarks'],
  'studio.orders': ['note'],
  'studio.rigs': [],
  'studio.scene_versions': [],
  'studio.table_designs': [],
  'studio.table_props': [],
  // De två har dessutom en egen spärr för det som skrivs en gång efteråt. Den provas i schema-bord.test.ts.
  'play.rounds': ['settled_at'],
  'play.shoes': ['closed_at', 'proof'],
};

/** Rader i de fasta tabeller som fixturen lämnar tomma. */
async function fyllResten(pool: Databaspool): Promise<void> {
  const nu = NU.toISOString();
  await laggInFilm(pool);
  await laggInRunda(pool, { bord: ID.bord.oppet, id: RUNDA });
  await pool.query('INSERT INTO play.shoes (id, table_id, commitment, opened_at) VALUES ($1, $2, $3, $4)', [SKO, ID.bord.oppet, HASH, nu]);
  await pool.query(
    `INSERT INTO play.settlements (round_id, player_id, game_operator_id, player_operator_id, game_id, table_id, currency,
       staked_minor, returned_minor, settled_at) VALUES ($1, $2, $3, $3, $4, $5, 'SEK', 1000, 2000, $6)`,
    [RUNDA, ID.spelare.a1, ID.bolag.a, ID.spel.oppet, ID.bord.oppet, nu],
  );
  await pool.query(
    'INSERT INTO play.table_receipts (table_id, player_id, command_id, input_fingerprint, response, at) VALUES ($1, $2, $3, $4, $5, $6)',
    [ID.bord.oppet, ID.spelare.a1, RUNDA, HASH, '{}', nu],
  );
  await pool.query("INSERT INTO play.table_ticks (tick_id, table_id, outcome, body, at) VALUES ('t1', $1, 'applied', '{}', $2)", [ID.bord.oppet, nu]);
  await pool.query(
    `INSERT INTO play.table_audit (table_id, seq, at_ms, type, payload, previous_hash, hash)
     VALUES ($1, 1, $2, 'shoe.opened', '{}', 'genesis', $3)`,
    [ID.bord.oppet, NU.getTime(), HASH],
  );
  await pool.query("INSERT INTO identity.journal (actor_id, action, subject_kind, subject_id) VALUES ($1, 'operator.create', 'operator', 'x')", [
    ID.konton.scout,
  ]);
  await pool.query(
    `INSERT INTO studio.dealer_version_checks (dealer_id, version, part, checked_by) SELECT dealer_id, version, 'ansikte', $1 FROM studio.dealer_versions`,
    [ID.konton.scout],
  );
  await pool.query(
    `INSERT INTO studio.orders (request_key, dealer_id, method, recipe, plan_hash, created_by)
     SELECT $1, id, 'prov-steg', '{}', $2, $3 FROM studio.dealers ORDER BY slug LIMIT 1`,
    [RUNDA, HASH, ID.konton.scout],
  );
  await pool.query("INSERT INTO studio.jobs (id, kind, payload, max_attempts, lease_seconds, created_by) VALUES ($1, 'prov-steg', '{}', 1, 60, $2)", [
    RUNDA, ID.konton.scout,
  ]);
  await pool.query(
    `INSERT INTO studio.film_anchor_images (dealer_id, anchor, anchor_version, camera, table_shape, light, motion_id, motion_version, motion_frame,
       dock_asset_id, image_asset_id, job_id)
     SELECT dealer_id, start_anchor, start_anchor_version, camera, table_shape, 'ljus-1', motion_id, motion_version, 0, $2, $3, $4
     FROM studio.film_clips WHERE id = $1`,
    [KLIPP.forsta, FILMFIL.referens.id, FILMFIL.bearbetad.id, RUNDA],
  );
  await laggIn(pool, 'studio.film_takes', {
    id: RUNDA, dealer_id: FILMDEALER, camera: 'kamera-1', table_shape: 'halvcirkel', method: 'docka-filmad', original_asset_id: FILMFIL.original.id,
    frames: 240, fps: 24, width: 1280, height: 720, cards: 'syns', created_by: ID.konton.scout,
  });
  await laggIn(pool, 'studio.film_take_stills', { take_id: RUNDA, dealer_id: FILMDEALER, frame: 0, asset_id: FILMFIL.referens.id });
  await laggIn(pool, 'studio.film_take_cuts', { take_id: RUNDA, dealer_id: FILMDEALER, version: 1, cuts: '{}', created_by: ID.konton.scout });
  await pool.query(
    `INSERT INTO studio.doll_builds (id, dealer_id, person_id, source, rig_id, hand_profile, created_by)
     SELECT $1, v.dealer_id, d.person_id, 'surface', v.rig_id, v.hand_profile, $2
     FROM studio.dealer_versions v JOIN studio.dealers d ON d.id = v.dealer_id ORDER BY v.dealer_id, v.version LIMIT 1`,
    [RUNDA, ID.konton.scout],
  );
  await pool.query(
    `INSERT INTO studio.doll_build_files (build_id, dealer_id, kind, asset_id) SELECT id, dealer_id, 'yta', $2 FROM studio.doll_builds WHERE id = $1`,
    [RUNDA, FILMFIL.referens.id],
  );
}

test('tabellerna och vyerna är precis de som granser.json ger en ägare', async (t) => {
  const { pool } = await nyPglite(t);
  const finns = (slag: string): Promise<string[]> =>
    namn(pool, `SELECT n.nspname || '.' || c.relname AS namn FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE ${EGNA} AND c.relkind IN (${slag})`);
  assert.deepEqual((await finns("'r', 'p', 'f'")).sort(), TABELLER);
  assert.deepEqual((await finns("'v', 'm'")).sort(), VYER);
  const scheman = await namn(pool, `SELECT n.nspname AS namn FROM pg_namespace n WHERE ${EGNA} AND n.nspname <> 'public'`);
  assert.deepEqual(scheman.sort(), [...GRANSER.scheman].sort());
});

test('konton, pengar och spel har inga läsare utom ägaren, och bara publiceringen och dockorna får läsa scenerna', () => {
  // Andra mappar går genom ägarens dörr, där rätten prövas. En läsare i listan hade fått läsa tabellen förbi den.
  for (const tabell of ['identity.accounts', 'play.players', 'play.wallet_reservations', 'publish.games', 'publish.game_versions']) {
    assert.deepEqual(GRANSER.tabeller[tabell]?.lasare, [], tabell);
  }
  assert.deepEqual(GRANSER.tabeller['identity.operators']?.lasare, ['grund/publicering']);
  // Dockorna läser scenerna av två skäl: vilka som har en dealer, för biblioteket och för att neka raderingen, och om en låst version
  // pekar på en bakning, så att den aldrig ändras. Scenernas dörr går inte att använda: den mappen läser dockorna. Utkastet och namnet
  // står i scenes, och de låsta versionerna i scene_versions.
  for (const tabell of ['studio.scenes', 'studio.scene_versions']) {
    assert.deepEqual(GRANSER.tabeller[tabell]?.lasare, ['grund/publicering', 'innehall/dockor'], tabell);
  }
  // Scenernas egen lagring läser också filerna, som bara går att läsa genom vyn. Filmklippen läser en låst scens filmer och
  // kortspår där, åt spelarens bord: vyn döljer det som är spärrat, och klippens egna tabeller äger filmklippen själva.
  assert.deepEqual(GRANSER.tabeller['studio.scene_files']?.lasare, ['grund/publicering', 'innehall/scener', 'innehall/filmklipp']);
  // Spärrens vy visar också det som scene_files döljer, så ingen annan mapp läser den.
  assert.deepEqual(GRANSER.tabeller['studio.locked_scene_assets'], { agare: 'grund/filer', lasare: [] });
  // Allt om en person läses bara av den mapp som raderar.
  assert.deepEqual(GRANSER.tabeller['studio.person_files'], { agare: 'grund/filer', lasare: ['innehall/personer'] });
  // Bolagens spelnamn kring en person går bara ut genom den mappens dörr.
  for (const vy of ['studio.person_scenes', 'studio.person_games']) assert.deepEqual(GRANSER.tabeller[vy], { agare: 'innehall/personer', lasare: [] }, vy);
});

test('Scout är den enda raden som grundschemat lägger in', async (t) => {
  const { pool } = await nyPglite(t);
  assert.deepEqual(await las(pool, 'SELECT id, slug, status, is_house, default_currency, revision FROM identity.operators'), [
    { id: ID.bolag.scout, slug: 'scout', status: 'active', is_house: true, default_currency: 'SEK', revision: 1 },
  ]);
  for (const tabell of TABELLER.filter((ett) => !['identity.operators', 'ops.schema_migrations'].includes(ett))) {
    assert.deepEqual(await las(pool, `SELECT * FROM ${tabell}`), [], `${tabell} ska vara tom`);
  }
});

test('bara Scout är huset, och Scout stängs aldrig av eller tas bort', async (t) => {
  const { pool } = await nyPglite(t);
  await assert.rejects(
    pool.query("INSERT INTO identity.operators (slug, name, is_house, default_currency) VALUES ('hus-2', 'Hus 2', true, 'SEK')"),
    { code: '23505', constraint: 'operators_one_house' },
  );
  for (const status of ['suspended', 'removed']) {
    await assert.rejects(pool.query('UPDATE identity.operators SET status = $1 WHERE is_house', [status]), {
      code: '23514',
      constraint: 'operators_house_is_active',
    });
  }
  await pool.query("INSERT INTO identity.operators (slug, name, default_currency) VALUES ('bolag-x', 'Bolag X', 'SEK')");
});

test('fasta tabeller nekar ändring, radering och tömning', async (t) => {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  await fyllResten(pool);
  const vaktade = await namn(pool, `SELECT DISTINCT tgrelid::regclass::text AS namn FROM pg_trigger WHERE tgname = 'append_only'`);
  assert.deepEqual(vaktade.sort(), Object.keys(FASTA).sort(), 'Listan i provet är inte densamma som i databasen.');
  const egna = await namn(pool, `SELECT tgrelid::regclass || ' ' || tgfoid::regproc AS namn FROM pg_trigger
    WHERE tgname = 'append_only' AND tgfoid <> 'ops.append_only'::regproc`);
  assert.deepEqual(egna.sort(), [
    'identity.journal identity.journal_is_fixed', 'studio.backgrounds studio.library_row_is_fixed',
    'studio.film_dealer_clips studio.frozen_texts_are_fixed', 'studio.motion_schedule_items studio.frozen_texts_are_fixed',
    'studio.table_designs studio.library_row_is_fixed',
  ]);

  for (const [tabell, undantag] of Object.entries(FASTA)) {
    const fore = await las(pool, `SELECT * FROM ${tabell}`);
    assert.ok(fore.length > 0, `${tabell} saknar rader, så provet visar ingenting`);
    const kolumner = await namn(pool, `SELECT attname AS namn FROM pg_attribute
      WHERE attrelid = '${tabell}'::regclass AND attnum > 0 AND NOT attisdropped AND attidentity = ''`);
    if (undantag.length === 0) {
      for (const kolumn of kolumner) {
        await assert.rejects(pool.query(`UPDATE ${tabell} SET ${kolumn} = ${kolumn}`), fast, `${tabell}.${kolumn}`);
      }
    }
    await assert.rejects(pool.query(`DELETE FROM ${tabell}`), fast, `DELETE ${tabell}`);
    await assert.rejects(pool.query(`TRUNCATE ${tabell} CASCADE`), fast, `TRUNCATE ${tabell}`);
    assert.deepEqual(await las(pool, `SELECT * FROM ${tabell}`), fore);
  }
  const mottomning = await namn(pool, `SELECT tgrelid::regclass::text AS namn FROM pg_trigger
    WHERE tgfoid = 'ops.append_only'::regproc AND tgname = 'append_only_truncate' AND tgtype & 32 = 32`);
  assert.deepEqual(mottomning.sort(), vaktade, 'Varje fast tabell har sin egen spärr mot tömning.');
});

test('där en kolumn får ändras är alla andra kolumner fasta', async (t) => {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  await laggInFilm(pool);
  await pool.query("UPDATE studio.film_clips SET rights = 'blocked', remarks = 'ingen källa'");
  for (const tabell of ['film_clips', 'film_dealer_versions']) {
    await pool.query(`UPDATE studio.${tabell} SET review = 'approved', reviewed_by = $1, reviewed_at = now()`, [ID.konton.scout]);
  }
  await pool.query("UPDATE studio.dealer_versions SET review = 'pending', reviewed_by = NULL, reviewed_at = NULL");
  await pool.query("UPDATE studio.motion_versions SET rights = 'blocked', remarks = 'ingen källa'");
  const andra = [
    ['studio.backgrounds', "label = 'Nytt namn'"],
    ['studio.backgrounds', 'asset_id = NULL, licence = NULL'],
    ['studio.dealer_versions', "scene_height_mm = 1600, review = 'rejected'"],
    ['studio.dealer_versions', 'play_mobile_asset_id = NULL'],
    ['studio.dealer_versions', "code_version = 'kod-2'"],
    ['studio.motion_versions', "frames = 91, rights = 'cleared'"],
    ['studio.motion_versions', 'reference_asset_id = asset_id'],
    ['studio.motion_versions', 'handover_frame = 0'],
    ['studio.film_clips', "film_asset_id = original_asset_id, rights = 'cleared'"],
    ['studio.film_clips', 'card = 7'],
    ['studio.film_dealer_versions', "camera = 'kamera-2', review = 'rejected'"],
  ];
  for (const [tabell, satt] of andra) await assert.rejects(pool.query(`UPDATE ${tabell} SET ${satt}`), fast, satt);
  assert.deepEqual(await las(pool, 'SELECT DISTINCT review, scene_height_mm FROM studio.dealer_versions'), [
    { review: 'pending', scene_height_mm: 1700 },
  ]);
});

// En främmande nyckel behöver ett index när raden den pekar på kan raderas eller när någon söker på den. Steget som
// lägger till en tabell skriver sina rader här, med ett skäl, för de nycklar som inte behöver något.
const ALDRIG_RADERAD = 'raden den pekar på raderas aldrig, och ingen söker på kolumnen';
const FILRAD = 'filens rad märks som raderad men ligger kvar';
const UTAN_INDEX: Readonly<Record<string, string>> = {
  account_tokens_created_by_fkey: ALDRIG_RADERAD,
  backgrounds_asset_id_fkey: FILRAD,
  backgrounds_created_by_fkey: ALDRIG_RADERAD,
  backgrounds_mobile_asset_id_fkey: FILRAD,
  backgrounds_replaces_id_fkey: ALDRIG_RADERAD,
  clip_choices_removed_by_fkey: ALDRIG_RADERAD,
  clip_choices_withdrawn_by_fkey: ALDRIG_RADERAD,
  dealer_version_checks_checked_by_fkey: ALDRIG_RADERAD,
  dealer_versions_dealer: 'primärnyckeln börjar med dealer_id',
  dealer_versions_play_desktop_asset_id_fkey: FILRAD,
  dealer_versions_play_mobile_asset_id_fkey: FILRAD,
  dealer_versions_reviewed_by_fkey: ALDRIG_RADERAD,
  dealer_versions_rig_id_fkey: ALDRIG_RADERAD,
  dealer_versions_source_asset_id_fkey: FILRAD,
  doll_build_files_asset_id_fkey: FILRAD,
  doll_build_files_build: 'doll_build_files_one_row börjar med build_id',
  doll_build_files_chosen_by_fkey: ALDRIG_RADERAD,
  doll_builds_created_by_fkey: ALDRIG_RADERAD,
  doll_builds_rig_id_fkey: ALDRIG_RADERAD,
  film_anchor_images_dock_asset_id_fkey: FILRAD,
  film_anchor_images_image_asset_id_fkey: FILRAD,
  film_anchor_images_motion_version: 'rörelseversioner är fasta',
  film_anchor_images_reviewed_by_fkey: ALDRIG_RADERAD,
  film_clips_derived: 'klipp raderas aldrig',
  film_clips_film_asset_id_fkey: FILRAD,
  film_clips_motion_version: 'rörelseversioner är fasta',
  film_clips_original_asset_id_fkey: FILRAD,
  film_clips_processed_asset_id_fkey: FILRAD,
  film_clips_reference_asset_id_fkey: FILRAD,
  film_clips_reviewed_by_fkey: ALDRIG_RADERAD,
  film_clips_track_asset_id_fkey: FILRAD,
  film_dealer_clips_clip: 'klipp raderas aldrig, och en versions klipp läses ur primärnyckeln',
  film_dealer_versions_dealer: 'primärnyckeln börjar med dealer_id',
  film_dealer_versions_reviewed_by_fkey: ALDRIG_RADERAD,
  film_dealer_versions_schedule: 'scheman är fasta',
  film_take_cuts_created_by_fkey: ALDRIG_RADERAD,
  film_take_cuts_take: 'primärnyckeln börjar med take_id',
  film_take_stills_asset_id_fkey: FILRAD,
  film_take_stills_take: 'primärnyckeln börjar med take_id',
  film_takes_created_by_fkey: ALDRIG_RADERAD,
  film_takes_processed_asset_id_fkey: FILRAD,
  film_takes_removed_by_fkey: ALDRIG_RADERAD,
  game_addresses_game: 'spel raderas aldrig, och ett bolags adresser läses ur primärnyckeln',
  game_versions_background_id_fkey: 'bakgrunder är fasta',
  game_versions_game: 'primärnyckeln börjar med game_id',
  game_versions_operator_scene: 'tilldelningar återkallas men raderas aldrig',
  game_versions_own_table_design_id_fkey: 'bordens utseenden är fasta',
  game_versions_published_by_fkey: ALDRIG_RADERAD,
  game_versions_scene_version: 'scenversioner är fasta',
  game_versions_table_design_id_fkey: 'bordens utseenden är fasta',
  games_current_version: 'primärnyckeln är id',
  journal_actor_id_fkey: ALDRIG_RADERAD,
  jobs_after_job_id_fkey: 'jobb raderas aldrig, och kön läses ur jobs_queue',
  jobs_cancel_requested_by_fkey: ALDRIG_RADERAD,
  jobs_created_by_fkey: ALDRIG_RADERAD,
  ledger_player_currency: 'ledger_player börjar med player_id',
  ledger_round: 'rundor raderas aldrig, och historiken läses per spelare',
  ledger_table_id_fkey: 'bord raderas aldrig, och historiken läses per spelare',
  motion_bakes_asset_id_fkey: FILRAD,
  motion_bakes_motion_version: 'rörelseversioner är fasta',
  motion_schedule_items_motion_version: 'rörelseversioner är fasta',
  motion_versions_asset_id_fkey: FILRAD,
  motion_versions_derived: 'rörelseversioner är fasta',
  motion_versions_reference_asset_id_fkey: FILRAD,
  operator_scenes_granted_by_fkey: ALDRIG_RADERAD,
  orders_created_by_fkey: ALDRIG_RADERAD,
  person_consents_document_asset_id_fkey: FILRAD,
  person_consents_recorded_by_fkey: ALDRIG_RADERAD,
  person_inputs_asset_id_fkey: FILRAD,
  persons_created_by_fkey: ALDRIG_RADERAD,
  purchase_limits_approver_id_fkey: 'tabellen har en rad per leverantör, och konton raderas aldrig',
  purchases_approved_by_fkey: ALDRIG_RADERAD,
  rigs_definition_asset_id_fkey: FILRAD,
  rigs_replaces_id_fkey: ALDRIG_RADERAD,
  rounds_game_version: 'spelversioner är fasta',
  rounds_shoe: 'skor raderas aldrig',
  rounds_table: 'rounds_table_started börjar med table_id',
  scene_versions_background_id_fkey: 'bakgrunder är fasta',
  scene_versions_chair_asset_id_fkey: FILRAD,
  scene_versions_created_by_fkey: ALDRIG_RADERAD,
  scene_versions_discard: 'tillbehören är fasta',
  scene_versions_shoe: 'tillbehören är fasta',
  scene_versions_still_asset_id_fkey: FILRAD,
  scene_versions_table_design_id_fkey: 'bordens utseenden är fasta',
  scenes_created_by_fkey: ALDRIG_RADERAD,
  settlements_game_currency: 'settlements_game_settled börjar med game_id',
  settlements_game_operator: 'spel raderas aldrig, och rapporten läses ur settlements_operator_settled',
  settlements_player_currency: 'settlements_player_settled börjar med player_id',
  settlements_player_operator: 'spelare raderas aldrig',
  settlements_round: 'primärnyckeln börjar med round_id',
  table_audit_round: 'rundor raderas aldrig',
  table_audit_shoe: 'skor raderas aldrig, och skons rader läses per bord',
  table_designs_asset_id_fkey: FILRAD,
  table_designs_created_by_fkey: ALDRIG_RADERAD,
  table_designs_replaces_id_fkey: ALDRIG_RADERAD,
  table_members_player_operator: 'spelare raderas aldrig, och aktiva platser läses ur table_members_active_player',
  table_members_table_operator: 'primärnyckeln börjar med table_id',
  table_presence_player_id_fkey: 'spelare raderas aldrig',
  table_props_asset_id_fkey: FILRAD,
  table_props_replaces_id_fkey: ALDRIG_RADERAD,
  table_receipts_player_id_fkey: 'spelare raderas aldrig',
  tables_game: 'tables_game_table_no börjar med game_id',
  tables_game_version: 'tables_game_table_no börjar med game_id',
  tables_open_round: 'primärnyckeln är id',
  upload_permits_created_by_fkey: ALDRIG_RADERAD,
};

test('varje främmande nyckel har ett index eller ett skrivet skäl', async (t) => {
  const { pool } = await nyPglite(t);
  // Ett index räknas om dess första kolumner är nyckelns kolumner, i valfri ordning. Ett delindex räknas inte.
  const saknar = await namn(pool, `SELECT k.conname AS namn FROM pg_constraint k JOIN pg_namespace n ON n.oid = k.connamespace
    WHERE ${EGNA} AND k.contype = 'f' AND NOT EXISTS (
      SELECT FROM pg_index i WHERE i.indrelid = k.conrelid AND i.indpred IS NULL
        AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey)`);
  assert.deepEqual(saknar.sort(), Object.keys(UTAN_INDEX).sort());
});

test('belopp, tider och hashat innehåll har rätt typ', async (t) => {
  const { pool } = await nyPglite(t);
  const kolumner = await las<{ namn: string; typ: string }>(pool, `SELECT c.oid::regclass || '.' || a.attname AS namn,
      format_type(a.atttypid, a.atttypmod) AS typ
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE ${EGNA} AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped`);
  const fel = (urval: RegExp, typ: RegExp): string[] =>
    kolumner.filter((kolumn) => urval.test(kolumn.namn) && !typ.test(kolumn.typ)).map((kolumn) => kolumn.namn);
  assert.equal(kolumner.filter((kolumn) => kolumn.namn.endsWith('_minor')).length, 11);
  assert.deepEqual(fel(/_minor$/, /^bigint(\[\])?$/), []);
  assert.deepEqual(fel(/(_at|\.at)$/, /^timestamp with time zone$/), []);
  assert.deepEqual(fel(/currency$/, /^character\(3\)$/), []);
  const medTyp = (typ: RegExp): string[] => kolumner.filter((kolumn) => typ.test(kolumn.typ)).map((kolumn) => kolumn.namn);
  // Bara bakgrundens mått får vara decimaltal, aldrig ett belopp.
  assert.deepEqual(medTyp(/^(numeric|double|real|money)/).sort(), ['blur', 'brightness', 'horizon', 'rotation'].map((namn) => `studio.backgrounds.${namn}`));
  // jsonb sorterar om fälten, och då stämmer inte det som är hashat.
  assert.deepEqual(medTyp(/^json$/).sort(), ['play.shoes.proof', 'play.table_receipts.response', 'play.tables.state']);
  assert.deepEqual(fel(/(table_audit\.payload|presentation_\w+\.body)$/, /^text$/), []);
});

test('varje funktion har fast search_path, och bara de i listan kör med ägarens rätt', async (t) => {
  const { pool } = await nyPglite(t);
  const funktioner = (villkor: string): Promise<string[]> =>
    namn(pool, `SELECT n.nspname || '.' || p.proname AS namn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE ${EGNA} AND ${villkor}`);
  assert.deepEqual(await funktioner("p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']"), []);
  assert.deepEqual((await funktioner('p.prosecdef')).sort(), [...MED_AGARENS_RATT].sort());
});
