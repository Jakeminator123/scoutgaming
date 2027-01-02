// Scenytan i schema/060-scenytan.sql: filmdealern och det låsta, tre slags scener, bakgrundens slag och klippens fält.
// Nekandena provas i PGlite. Två anslutningar kräver riktig PostgreSQL.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Fragare, Rad } from '../typer.ts';
import {
  FILMDEALER, FILMFIL, iVersion, KLIPP, kopiera, laggIn, laggInFilm, nyttKlipp, nyVersion, scenversion, SOM_STILLBILD, somFilm, UTAN_DOCKA,
} from './hjalp-film.ts';
import { medOppna, utfall, vantarPa } from './hjalp-las.ts';

const { scen1 } = ID.scener;
const av = ID.konton.scout;
const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
const nekas = (constraint: string, code = '23514'): { code: string; constraint: string } => ({ code, constraint });
/** Ett värde som måste finnas saknas. Databasen nämner kolumnen, inte en regel. */
const saknas = (column: string): { code: string; column: string } => ({ code: '23502', column });
const NEKAD = { code: '42501' };
const UNDERLAG = ['original_asset_id', 'reference_asset_id', 'processed_asset_id'] as const;
const LAST_FILM = nekas('scene_locks_film');
const OGONBLICKSBILD = nekas('scene_lock_read_committed');

async function medFixtur(t: TestContext) {
  const prov = await nyPglite(t);
  await laggInFixtur(prov.pool);
  return prov;
}
async function medFilm(t: TestContext) {
  const prov = await medFixtur(t);
  await laggInFilm(prov.pool);
  return prov;
}
const las = async (fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await fragare.query(sql, varden)).rows;
const klippen = async (fragare: Fragare, version: number): Promise<unknown[]> =>
  (await las(fragare, 'SELECT clip_id FROM studio.film_dealer_clips WHERE dealer_id = $1 AND dealer_version = $2 ORDER BY position', [FILMDEALER, version]))
    .map((rad) => rad['clip_id']);
const iVyn = async (fragare: Fragare, version: number): Promise<string[]> =>
  (await las(fragare, `SELECT part || ' ' || path AS rad FROM studio.scene_files WHERE scene_id = $1 AND scene_version = $2 ORDER BY 1`, [scen1, version]))
    .map((rad) => String(rad['rad']));
const fil = (fragare: Fragare, nr: number, kind: string): Promise<void> =>
  laggIn(fragare, 'studio.assets', {
    id: nyttId(nr), kind, store: 'blob', path: `prov/fil-${nr}`, sha256: 'a'.repeat(64), bytes: 1, content_type: 'application/json',
  });

// Installationen --------------------------------------------------------------------------------------------------

/** En rad i varje tabell som filen ändrar, skriven som före filen. */
const GAMLA_RADER = `
  INSERT INTO identity.accounts (id, role, display_name) VALUES ('${nyttId(901)}', 'admin', 'Konto 1');
  INSERT INTO studio.assets (id, kind, store, path, sha256, bytes, content_type)
    SELECT ('00000000-0000-4000-8000-0000000009' || nr)::uuid, kind, 'blob', 'gammal/' || nr, repeat('a', 64), 1, 'application/json'
    FROM (VALUES (11, 'rigg'), (12, 'rorelser'), (13, 'rorelser'), (14, 'bakgrunder'), (15, 'bord'), (16, 'scener')) AS f (nr, kind);
  INSERT INTO studio.rigs (id, name, joints, morphs, definition_asset_id) VALUES ('${nyttId(921)}', 'rigg-1', 1, 0, '${nyttId(911)}');
  INSERT INTO studio.dealers (id, slug, label) VALUES ('${nyttId(922)}', 'dealer-1', 'Dealer 1');
  INSERT INTO studio.dealer_versions (dealer_id, version, rig_id, hand_profile, hand_profile_version, source_height_mm, scene_height_mm, footrest_mm, profile_revision, code_version)
    VALUES ('${nyttId(922)}', 1, '${nyttId(921)}', 'hand-1', 1, 1, 1, 0, 1, 'kod-1');
  INSERT INTO studio.motions (id, slug, label, action) VALUES ('${nyttId(923)}', 'kort-1', 'Kort 1', 'kort-1');
  INSERT INTO studio.motion_versions (motion_id, version, asset_id, fps, frames, start_anchor, start_anchor_version, end_anchor, end_anchor_version, table_shape, source)
    VALUES ('${nyttId(923)}', 1, '${nyttId(912)}', 30, 45, 'vila', 'v1', 'vila', 'v1', 'form-1', 'drawn');
  INSERT INTO studio.motion_schedules (id, version, game_kind, label, table_shape) VALUES ('${nyttId(924)}', 1, 'blackjack', 'Schema 1', 'form-1');
  INSERT INTO studio.motion_schedule_items (schedule_id, schedule_version, position, level, action, required, motion_id, motion_version)
    VALUES ('${nyttId(924)}', 1, 1, 1, 'kort-1', true, '${nyttId(923)}', 1);
  INSERT INTO studio.motion_bakes (dealer_id, dealer_version, bake_version, motion_id, motion_version, hand_profile, hand_profile_version, scene_height_mm, footrest_mm, profile_revision, code_version, asset_id)
    VALUES ('${nyttId(922)}', 1, 1, '${nyttId(923)}', 1, 'hand-1', 1, 1, 0, 1, 'kod-1', '${nyttId(913)}');
  INSERT INTO studio.table_designs (id, label, table_shape, felt, surface, shoe, drawer, measures)
    VALUES ('${nyttId(925)}', 'Bord 1', 'form-1', 'filt-1', 'yta-1', 'sko-1', 'lada-1', '{}');
  INSERT INTO studio.backgrounds (id, label, asset_id, licence, source, light, horizon) VALUES
    ('${nyttId(926)}', 'Bakgrund 1', '${nyttId(914)}', 'licens-1', 'källa-1', '{}', NULL),
    ('${nyttId(927)}', 'Bakgrund 2', '${nyttId(914)}', 'licens-1', 'källa-1', '{"niva": 2}', -12.5);
  INSERT INTO studio.scenes (id, label, created_by) VALUES ('${nyttId(928)}', 'scen-1', '${nyttId(901)}');
  INSERT INTO studio.scene_versions (scene_id, version, dealer_id, dealer_version, bake_version, table_design_id, background_id, schedule_id, schedule_version, chair_asset_id, still_asset_id, placement, created_by)
    VALUES ('${nyttId(928)}', 1, '${nyttId(922)}', 1, 1, '${nyttId(925)}', '${nyttId(926)}', '${nyttId(924)}', 1, '${nyttId(915)}', '${nyttId(916)}', '{}', '${nyttId(901)}');
`;
const ANDRADE = ['dealers', 'dealer_versions', 'table_designs', 'backgrounds', 'motions', 'motion_versions', 'motion_schedule_items', 'scene_versions'];

test('filen går in i en databas som har rader sedan tidigare: varje rad är kvar, och de nya fälten får rätt värde', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  for (const { version, namn, kontrollsumma, sql } of (await lasSchemafiler()).filter((ett) => ett.version < 60)) {
    await migrator.query(`BEGIN; SET LOCAL search_path = pg_catalog; ${sql};
      INSERT INTO ops.schema_migrations (version, name, checksum, commit_sha) VALUES (${version}, '${namn}', '${kontrollsumma}', '${'0'.repeat(40)}'); COMMIT`);
  }
  await pool.query(GAMLA_RADER);
  const alla = async (): Promise<Record<string, Rad[]>> => {
    const svar: Record<string, Rad[]> = {};
    for (const tabell of ANDRADE) svar[tabell] = await las(pool, `SELECT * FROM studio.${tabell} ORDER BY 1`);
    return svar;
  };
  const fore = await alla();

  const { mal, attKora } = await planera(migrator);
  assert.deepEqual(attKora.filter(({ version }) => version <= 60).map(({ version }) => version), [60]);
  // Installationen säger ifrån om en spärr lämnas avstängd eller en regel oprövad.
  assert.equal((await installera(migrator, { mal, bekrafta: true, commit: '0'.repeat(40) })).klar, true);

  // source_hand kom med 077.
  const MAL = { seat: null, hand: null, card: null, direction: null, source_hand: null };
  const nytt: Record<string, Rad> = {
    dealers: { kind: 'docka' },
    dealer_versions: { dealer_kind: 'docka' },
    // created_by kom med 073, i båda.
    table_designs: { asset_id: null, print: '#ffffff', created_by: null },
    backgrounds: { kind: 'rum', colour: null, mobile_asset_id: null, rotation: 0, mirrored: false, blur: 0, brightness: 1, created_by: null },
    // dealer_id kom med 062. En gammal rörelse är paketets.
    motions: { ...MAL, dealer_id: null },
    motion_versions: { derived_motion_id: null, derived_motion_version: null, derived_by: null, handover_frame: null },
    // calm kom med 064.
    motion_schedule_items: { ...MAL, choice: 'forval', frequency: null, description: null, mood: null, steerable: false, suffix: null, calm: false },
    scene_versions: { dealer_kind: 'docka', film_dealer_id: null, film_dealer_version: null, shoe_id: null, shoe_kind: 'sko', discard_id: null, discard_kind: 'slask' },
  };
  const vantat = Object.fromEntries(ANDRADE.map((tabell) => [tabell, fore[tabell]!.map((rad) => ({ ...rad, ...nytt[tabell] }))]));
  for (const bord of vantat['table_designs']!) for (const borta of ['shoe', 'drawer']) delete bord[borta];
  // Det tomma ljuset är studions, och en horisont som saknades är 0. Den andra bakgrundens värden är orörda.
  Object.assign(vantat['backgrounds']![0]!, { light: null, horizon: 0 });
  assert.deepEqual(await alla(), vantat);

  // De gamla raderna är lika fasta som förut, och den gamla scenen har kvar sina filer.
  await assert.rejects(pool.query('UPDATE studio.backgrounds SET blur = 1'), nekas('append_only'));
  assert.deepEqual((await las(pool, 'SELECT part FROM studio.scene_files ORDER BY 1')).map((rad) => rad['part']), ['background', 'chair', 'motion', 'still']);
});

// Det låsta -------------------------------------------------------------------------------------------------------

test('ett nytt klipp i en filmdealers version som en låst scen pekar på nekas, och en ny version går', async (t) => {
  const { pool } = await medFilm(t);
  // Så länge ingen scen pekar på versionen tar den emot klipp.
  await nyVersion(pool, 2);
  await iVersion(pool, 2, 1, KLIPP.forsta);
  await scenversion(pool, 3, somFilm(1));

  await assert.rejects(iVersion(pool, 1, 2, KLIPP.andra), LAST_FILM);
  await assert.rejects(iVersion(pool, 1, 2, KLIPP.andra, { choice: 'variant', frequency: 'ibland' }), LAST_FILM, 'En variant är också ett nytt klipp.');
  await assert.rejects(iVersion(pool, 1, 2, KLIPP.andra, { choice: 'bortvald' }), LAST_FILM);
  await assert.rejects(
    pool.query(`INSERT INTO studio.film_dealer_clips (dealer_id, dealer_version, position, clip_id) VALUES ($1, 1, 1, $2) ON CONFLICT DO NOTHING`, [FILMDEALER, KLIPP.andra]),
    LAST_FILM, 'Spärren går före krockprövningen.');
  // En sats med rader till både en öppen och en låst version sparar ingenting.
  await assert.rejects(
    pool.query(`INSERT INTO studio.film_dealer_clips (dealer_id, dealer_version, position, clip_id) VALUES ($1, 2, 2, $2), ($1, 1, 2, $2)`, [FILMDEALER, KLIPP.andra]),
    LAST_FILM);
  for (const sats of ["UPDATE studio.film_dealer_clips SET choice = 'bortvald'", 'DELETE FROM studio.film_dealer_clips', 'UPDATE studio.film_clips SET film_asset_id = original_asset_id']) {
    await assert.rejects(pool.query(sats), nekas('append_only'), sats);
  }
  assert.deepEqual([await klippen(pool, 1), await klippen(pool, 2)], [[KLIPP.forsta], [KLIPP.forsta]]);

  // Den nya versionen får klippet och en egen scenversion. Den låsta scenen är densamma.
  const fore = await iVyn(pool, 3);
  await iVersion(pool, 2, 2, KLIPP.andra, { choice: 'variant', frequency: 'ibland' });
  await scenversion(pool, 4, somFilm(2));
  await assert.rejects(iVersion(pool, 2, 3, KLIPP.andra), LAST_FILM);
  assert.deepEqual(await iVyn(pool, 3), fore);
  assert.equal((await las(pool, `SELECT FROM studio.scene_files WHERE scene_version = 4 AND part = 'film'`)).length, 2);
});

test('i en ögonblicksbild nekas klippet och filmscenen alltid, också när ingen scen pekar på versionen', async (t) => {
  const { pool } = await medFilm(t);
  const iNiva = async (niva: string, arbete: (tx: Fragare) => Promise<unknown>): Promise<void> => {
    const klient = await pool.connect();
    try {
      await klient.query(`BEGIN ISOLATION LEVEL ${niva}`);
      await arbete(klient);
      await klient.query('COMMIT');
    } finally {
      klient.release();
    }
  };
  for (const niva of ['REPEATABLE READ', 'SERIALIZABLE']) {
    await assert.rejects(iNiva(niva, (tx) => iVersion(tx, 1, 2, KLIPP.andra)), OGONBLICKSBILD, niva);
    await assert.rejects(iNiva(niva, (tx) => nyttKlipp(tx, nyttId(951))), OGONBLICKSBILD, niva);
    await assert.rejects(iNiva(niva, (tx) => scenversion(tx, 3, somFilm(1))), OGONBLICKSBILD, niva);
    await assert.rejects(iNiva(niva, (tx) => scenversion(tx, 3, SOM_STILLBILD)), OGONBLICKSBILD, niva);
  }
  await iNiva('READ COMMITTED', (tx) => iVersion(tx, 1, 2, KLIPP.andra));
  await iNiva('READ COMMITTED', (tx) => scenversion(tx, 3, somFilm(1)));
});

test('två anslutningar: klippet och scenversionen väntar på varandra, och scenen får precis det som var sparat', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await laggInFilm(db.admin);
  const studio = db.som('studio');
  const KLASS = 7;
  const tredje = nyttId(979);
  await nyttKlipp(studio, tredje, { card: 3 });
  for (const version of [2, 3]) {
    await nyVersion(studio, version);
    await iVersion(studio, version, 1, KLIPP.forsta);
  }

  await t.test('klippet kommer medan scenversionen skrivs', async () => {
    await medOppna([studio], async (scen) => {
      await scenversion(scen, 3, somFilm(2));
      const nytt = utfall(iVersion(studio, 2, 2, KLIPP.andra));
      await vantarPa(db.admin, KLASS);
      // Ett klipp i en annan version väntar inte.
      await iVersion(studio, 3, 2, KLIPP.andra);
      await scen.query('ROLLBACK');
      assert.equal(await nytt, 'sparad', 'Scenen blev inte av, så versionen är öppen.');
    });
    await medOppna([studio], async (scen) => {
      await scenversion(scen, 3, somFilm(2));
      const nytt = utfall(iVersion(studio, 2, 3, tredje));
      await vantarPa(db.admin, KLASS);
      await scen.query('COMMIT');
      assert.deepEqual(await nytt, LAST_FILM);
    });
    assert.deepEqual(await klippen(db.admin, 2), [KLIPP.forsta, KLIPP.andra]);
  });

  await t.test('scenversionen kommer medan klippet skrivs', async () => {
    await medOppna([studio], async (skrivare) => {
      await iVersion(skrivare, 3, 3, tredje);
      const scen = utfall(scenversion(studio, 4, somFilm(3)));
      await vantarPa(db.admin, KLASS);
      await skrivare.query('COMMIT');
      assert.equal(await scen, 'sparad');
    });
    assert.equal((await las(db.admin, `SELECT FROM studio.scene_files WHERE scene_version = 4 AND part = 'film'`)).length, 3);
    assert.deepEqual(await utfall(iVersion(studio, 3, 4, tredje)), LAST_FILM);
  });

  await t.test('en äldre ögonblicksbild, tagen före scenversionen, får inte in ett klipp', async () => {
    await nyVersion(studio, 4);
    await medOppna([studio], async (gammal) => {
      await gammal.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await gammal.query('SELECT FROM studio.scene_versions');
      await scenversion(studio, 5, somFilm(4));
      assert.deepEqual(await utfall(iVersion(gammal, 4, 1, KLIPP.forsta)), OGONBLICKSBILD);
    });
    assert.deepEqual(await klippen(db.admin, 4), []);
  });
});

test('två anslutningar: samma fil blir aldrig både film och underlag', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await laggInFilm(db.admin);
  const studio = db.som('studio');
  const APART = nekas('film_clip_files_apart');
  for (const nr of [951, 952]) await fil(db.admin, nr, 'filmklipp');
  const film = (fragare: Fragare, nr: number, id: number): Promise<unknown> => nyttKlipp(fragare, nyttId(id), { film_asset_id: nyttId(nr) });
  const underlag = (fragare: Fragare, nr: number, id: number): Promise<unknown> => nyttKlipp(fragare, nyttId(id), { processed_asset_id: nyttId(nr) });

  for (const [nr, [forst, sedan]] of [[film, underlag], [underlag, film]].entries()) {
    await medOppna([studio], async (tx) => {
      await forst!(tx, 951 + nr, 961 + 2 * nr);
      const andra = utfall(sedan!(studio, 951 + nr, 962 + 2 * nr));
      await vantarPa(db.admin, 9);
      await tx.query('COMMIT');
      assert.deepEqual(await andra, APART);
    });
  }
});

// Scenens slag ----------------------------------------------------------------------------------------------------

test('en scen har exakt ett dealerslag, och en filmscen har samma schema som sin filmdealer', async (t) => {
  const { pool } = await medFilm(t);
  const ett = nekas('scene_versions_one_dealer');
  const scen = (andrat: Rad) => scenversion(pool, 3, andrat);
  const film = { film_dealer_id: FILMDEALER, film_dealer_version: 1 };
  const utanSchema = { schedule_id: null, schedule_version: null };

  await assert.rejects(scen(film), ett, 'Både docka och film.');
  await assert.rejects(scen({ ...film, dealer_kind: 'film' }), ett, 'Dockan är kvar i en filmscen.');
  await assert.rejects(scen({ dealer_kind: 'stillbild' }), ett, 'Dockan är kvar i en stillbild.');
  await assert.rejects(scen({ ...somFilm(1), dealer_kind: 'stillbild', ...utanSchema }), ett, 'En film i en stillbild.');
  await assert.rejects(scen({ ...SOM_STILLBILD, schedule_id: undefined, schedule_version: undefined }), ett, 'Ett schema i en stillbild.');
  // Inget alls. En docka utan bakning stoppas redan av den spärren.
  await assert.rejects(scen({ ...UTAN_DOCKA, ...utanSchema }), nekas('scene_bake_exists'));
  await assert.rejects(scen({ ...UTAN_DOCKA, dealer_kind: 'film' }), ett, 'En film utan filmdealer.');
  await assert.rejects(scen({ ...somFilm(1), film_dealer_version: null }), ett);
  await assert.rejects(scen({ ...somFilm(1), ...utanSchema }), ett, 'En film utan schema.');
  await assert.rejects(scen(utanSchema), ett, 'En docka utan schema.');
  await assert.rejects(scen({ dealer_kind: 'dans' }), (fel: { code?: string }) => fel.code === '23514');
  await assert.rejects(scen({ dealer_kind: null }), saknas('dealer_kind'));

  // Ett annat schema än filmdealerns, och en version som inte finns.
  await kopiera(pool, 'studio.motion_schedules', 'r.version = 1', { version: 2 });
  await assert.rejects(scen({ ...somFilm(1), schedule_version: 2 }), nekas('scene_versions_film_dealer', '23503'));
  await assert.rejects(scen(somFilm(9)), nekas('scene_versions_film_dealer', '23503'));
  await scen(somFilm(1));
  // Filmscenen låser schemat också.
  await assert.rejects(kopiera(pool, 'studio.motion_schedule_items', 'r.position = 1', { position: 9 }), nekas('scene_locks_schedule'));
});

test('en stillbild har varken dealer, bakning eller schema, och dockans lås gäller som förut', async (t) => {
  const { pool } = await medFixtur(t);
  // Utan stol och utan bild, som före den första bilden är tagen.
  await scenversion(pool, 3, { ...SOM_STILLBILD, chair_asset_id: null, still_asset_id: null });
  await scenversion(pool, 4, SOM_STILLBILD);
  assert.deepEqual(await iVyn(pool, 3), ['background prov/bakgrund-1.webp']);
  assert.deepEqual(await iVyn(pool, 4), ['background prov/bakgrund-1.webp', 'chair prov/stol-1.glb', 'still prov/scen-1.webp']);

  // Dockan kräver fortfarande en bakning som finns, och det den pekar på är fast.
  await assert.rejects(scenversion(pool, 5, { bake_version: 2 }), nekas('scene_bake_exists'));
  await assert.rejects(scenversion(pool, 5, { bake_version: null }), nekas('scene_bake_exists'));
  await kopiera(pool, 'studio.motion_schedules', 'r.version = 1', { version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', 'r.schedule_version = 1 AND r.position = 1', { schedule_version: 2 });
  await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = (SELECT dealer_id FROM studio.scene_versions WHERE scene_id = '${scen1}' AND version = 1)`, { bake_version: 2 });
  await scenversion(pool, 5, { schedule_version: 2, bake_version: 2 });
  await assert.rejects(kopiera(pool, 'studio.motion_schedule_items', 'r.schedule_version = 1 AND r.position = 2', { schedule_version: 2 }), nekas('scene_locks_schedule'));
  await assert.rejects(
    pool.query(`INSERT INTO studio.motion_bakes SELECT * FROM studio.motion_bakes WHERE bake_version = 2 LIMIT 1 ON CONFLICT DO NOTHING`), nekas('scene_locks_bake'));
});

test('en sko är en sko och en slask är en slask', async (t) => {
  const { pool } = await medFixtur(t);
  const tillbehor = (nr: number, kind: unknown, andrat: Rad = {}): Promise<void> =>
    laggIn(pool, 'studio.table_props', { id: nyttId(nr), kind, label: 'Tillbehör', table_shape: 'halvcirkel', cameras: ['kamera-1'], ...andrat });
  await tillbehor(951, 'sko');
  await tillbehor(952, 'slask', { cameras: ['kamera-1', 'kamera-2'] });
  await tillbehor(953, 'stol');
  for (const kind of ['lada', 'Sko', '']) await assert.rejects(tillbehor(954, kind), nekas('table_props_kind_check'), kind);
  for (const cameras of [[], [''], [null], Array.from({ length: 13 }, () => 'kamera-1')]) {
    await assert.rejects(tillbehor(954, 'sko', { cameras }), nekas('table_props_cameras_check'), JSON.stringify(cameras));
  }

  await scenversion(pool, 3, { shoe_id: nyttId(951), discard_id: nyttId(952) });
  await scenversion(pool, 4, { shoe_id: null, discard_id: null });
  for (const nr of [952, 953]) await assert.rejects(scenversion(pool, 5, { shoe_id: nyttId(nr) }), nekas('scene_versions_shoe', '23503'));
  for (const nr of [951, 953]) await assert.rejects(scenversion(pool, 5, { discard_id: nyttId(nr) }), nekas('scene_versions_discard', '23503'));
  await assert.rejects(scenversion(pool, 5, { shoe_id: nyttId(953), shoe_kind: 'stol' }), nekas('scene_versions_shoe_kind_check'));
  await assert.rejects(scenversion(pool, 5, { discard_id: nyttId(953), discard_kind: 'stol' }), nekas('scene_versions_discard_kind_check'));
});

// Bakgrunden ------------------------------------------------------------------------------------------------------

test('bakgrundens fyra slag: rätt fält går in, och ett som saknas eller är för mycket nekas', async (t) => {
  const { pool } = await medFixtur(t);
  await fil(pool, 951, 'bakgrunder');
  const bild = { asset_id: nyttId(951), source: 'källa-1', horizon: 0, blur: 0, brightness: 1 };
  const ALLA: Rad = { colour: '#1A7f4b', mobile_asset_id: nyttId(951), licence: 'licens-1', light: { niva: 1 }, rotation: 0, mirrored: false, ...bild };
  // licence får saknas sedan 073. En låst scen kräver den, se schema-biblioteket.test.ts.
  const SLAG: Record<string, { kravs: readonly string[]; far: readonly string[] }> = {
    farg: { kravs: ['colour'], far: [] },
    studio: { kravs: [], far: [] },
    rum: { kravs: [...Object.keys(bild), 'rotation', 'mirrored'], far: ['mobile_asset_id', 'licence', 'light'] },
    platt: { kravs: Object.keys(bild), far: ['mobile_asset_id', 'licence', 'light'] },
  };
  const bakgrund = (kind: string, falt: Rad): Promise<void> => laggIn(pool, 'studio.backgrounds', { label: 'Bakgrund', kind, ...falt });
  const ur = (falt: readonly string[]): Rad => Object.fromEntries(falt.map((namn) => [namn, ALLA[namn]]));

  for (const [kind, { kravs, far }] of Object.entries(SLAG)) {
    await bakgrund(kind, ur(kravs));
    await bakgrund(kind, ur([...kravs, ...far]));
    for (const falt of Object.keys(ALLA)) {
      if (kravs.includes(falt)) await assert.rejects(bakgrund(kind, ur(kravs.filter((ett) => ett !== falt))), nekas(`backgrounds_${kind}`), `${kind} utan ${falt}`);
      else if (!far.includes(falt)) await assert.rejects(bakgrund(kind, ur([...kravs, falt])), nekas(`backgrounds_${kind}`), `${kind} med ${falt}`);
    }
  }

  // Ett slag sägs alltid rent ut. Förvalet var bara till för de gamla raderna.
  await assert.rejects(laggIn(pool, 'studio.backgrounds', { label: 'Bakgrund', ...ur(SLAG['rum']!.kravs) }), saknas('kind'));
  await assert.rejects(bakgrund('panorama', {}), nekas('backgrounds_kind_check'));
  for (const colour of ['#1a7f4', '#1a7f4bb', '1a7f4b', '#1a7f4g', 'red', '#1a7f4b\n']) {
    await assert.rejects(bakgrund('farg', { colour }), nekas('backgrounds_colour_check'), colour);
  }
});

test('bakgrundens tal har samma gränser som formatet', async (t) => {
  const { pool } = await medFixtur(t);
  const rum = (andrat: Rad): Promise<unknown> =>
    kopiera(pool, 'studio.backgrounds', `r.id = (SELECT background_id FROM studio.scene_versions WHERE scene_id = '${scen1}' AND version = 1)`, { id: crypto.randomUUID(), ...andrat });
  const GRANSER: Record<string, readonly [minst: number, hogst: number, steg: number]> = {
    horizon: [-45, 45, 0.1], rotation: [-180, 180, 0.1], blur: [0, 30, 0.1], brightness: [0.05, 4, 0.01],
  };
  for (const [falt, [minst, hogst, steg]] of Object.entries(GRANSER)) {
    for (const varde of [minst, hogst]) await rum({ [falt]: varde });
    for (const varde of [minst - steg, hogst + steg, 'NaN']) await assert.rejects(rum({ [falt]: varde }), nekas(`backgrounds_${falt}_check`), `${falt} ${varde}`);
  }
  await assert.rejects(rum({ light: {} }), nekas('backgrounds_light_not_empty'), 'Ljuset är helt eller saknas.');
  await assert.rejects(rum({ light: [1] }), nekas('backgrounds_light_check'));
});

// Klippens fält ---------------------------------------------------------------------------------------------------

test('klippets mål, val, slutord och ursprung har samma regler i alla tabeller', async (t) => {
  const { pool } = await medFilm(t);
  await kopiera(pool, 'studio.motion_schedules', 'r.version = 1', { version: 2 });
  let nr = 100;
  const rorelse = (andrat: Rad): Promise<void> => laggIn(pool, 'studio.motions', { slug: `rorelse-${(nr += 1)}`, label: 'Rörelse', action: 'ge-kort', ...andrat });
  const schemarad = (andrat: Rad): Promise<unknown> =>
    kopiera(pool, 'studio.motion_schedule_items', 'r.schedule_version = 1 AND r.position = 1', { schedule_version: 2, position: (nr += 1), ...andrat });
  const klipp = (andrat: Rad): Promise<unknown> => nyttKlipp(pool, crypto.randomUUID(), andrat);
  /** Ett klipp ligger en gång i en version, så varje försök får en egen version. */
  const iFilmen = async (andrat: Rad): Promise<void> => {
    await nyVersion(pool, (nr += 1));
    await iVersion(pool, nr, 1, KLIPP.forsta, andrat);
  };

  for (const [tabell, skriv] of Object.entries({ motions: rorelse, motion_schedule_items: schemarad, film_clips: klipp })) {
    await skriv({ seat: 7, hand: 4, card: 12, direction: 'in' });
    await skriv({ seat: null, hand: null, card: 1, direction: 'ut' });
    for (const [falt, varden] of Object.entries({ seat: [0, 8], hand: [0, 5], card: [0], direction: ['', 'upp'] })) {
      for (const varde of varden) await assert.rejects(skriv({ [falt]: varde }), nekas(`${tabell}_${falt}_check`), `${tabell} ${falt} ${varde}`);
    }
  }

  for (const [tabell, skriv] of Object.entries({ motion_schedule_items: schemarad, film_dealer_clips: iFilmen })) {
    await skriv({ choice: 'variant', frequency: 'sallan', suffix: 'tappa-kort-2', description: 'ler', mood: 'glad', steerable: true });
    await skriv({ choice: 'bortvald', description: 'ler', mood: 'glad' });
    // Slutordet och hur ofta hör bara till en variant.
    for (const choice of ['forval', 'bortvald']) {
      for (const falt of [{ suffix: 'tappa-kort' }, { frequency: 'ofta' }]) {
        await assert.rejects(skriv({ choice, ...falt }), nekas(`${tabell}_only_variant`), `${tabell} ${choice}`);
      }
    }
    await assert.rejects(skriv({ choice: 'kanske' }), nekas(`${tabell}_choice_check`));
    await assert.rejects(skriv({ choice: 'variant', frequency: 'alltid' }), nekas(`${tabell}_frequency_check`));
    for (const suffix of ['', 'Tappa', 'tappa kort', 'släpp']) await assert.rejects(skriv({ choice: 'variant', suffix }), nekas(`${tabell}_suffix_check`), suffix);
  }
  // Utan annat besked är raden förvalet, och ingen utifrån får styra den.
  await laggIn(pool, 'studio.film_dealer_clips', { dealer_id: FILMDEALER, dealer_version: 1, position: 2, clip_id: KLIPP.andra });
  assert.deepEqual(await las(pool, 'SELECT choice, steerable, calm FROM studio.film_dealer_clips WHERE dealer_version = 1 AND position = 2'), [
    { choice: 'forval', steerable: false, calm: false },
  ]);

  // Gjord ur: källan och sättet, eller inget. Handbytets ruta ligger i klippet.
  const [kalla] = await las(pool, 'SELECT motion_id, frames FROM studio.motion_versions WHERE motion_id = (SELECT id FROM studio.motions WHERE slug = $1)', ['kort-1']);
  const { motion_id, frames } = kalla as { motion_id: string; frames: number };
  const version = (andrat: Rad): Promise<unknown> => kopiera(pool, 'studio.motion_versions', `r.motion_id = '${motion_id}' AND r.version = 1`, { version: (nr += 1), ...andrat });
  const ur = { derived_motion_id: motion_id, derived_motion_version: 1, derived_by: 'baklanges' };
  await version({ ...ur, handover_frame: frames - 1 });
  await version({ ...ur, derived_by: 'flyttat-kort', handover_frame: 0 });
  // En justerad rörelse hör alltid till en dealer (062), och får då vara gjord ur paketets.
  await assert.rejects(version({ ...ur, derived_by: 'justerad' }), nekas('motion_copy_follows_dealer'));
  const egen = nyttId(989);
  await pool.query(`INSERT INTO studio.motions (id, slug, label, action, dealer_id) VALUES ($1, 'egen-1', 'Egen', 'ge-kort', $2)`, [egen, FILMDEALER]);
  await version({ ...ur, derived_by: 'justerad', motion_id: egen });
  for (const falt of Object.keys(ur)) await assert.rejects(version({ ...ur, [falt]: null }), nekas('motion_versions_derived_whole'), falt);
  await assert.rejects(version({ ...ur, derived_by: 'ritad' }), nekas('motion_versions_derived_by_check'));
  await assert.rejects(version({ ...ur, derived_motion_version: 999 }), nekas('motion_versions_derived', '23503'));
  await assert.rejects(version({ ...ur, version: 998, derived_motion_version: 998 }), nekas('motion_versions_not_from_itself'));
  for (const handover_frame of [-1, frames]) await assert.rejects(version({ handover_frame }), nekas('motion_versions_handover_inside'));
});

test('en dockversion hör till en docka, så en dockscen får aldrig en filmdealer', async (t) => {
  const { pool } = await medFilm(t);
  const [docka] = await las(pool, 'SELECT dealer_id FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [scen1]);
  const version = (andrat: Rad): Promise<unknown> =>
    kopiera(pool, 'studio.dealer_versions', `r.dealer_id = '${docka!['dealer_id']}' AND r.version = 1`, { version: 2, ...andrat });
  await version({});
  await assert.rejects(version({ dealer_id: FILMDEALER }), nekas('dealer_versions_dealer', '23503'));
  await assert.rejects(version({ dealer_id: FILMDEALER, dealer_kind: 'film' }), nekas('dealer_versions_dealer_kind_check'));
  // En docka med en version blir aldrig en film, och utan dockversion kan scenen inte peka på filmdealern som en docka.
  await assert.rejects(pool.query("UPDATE studio.dealers SET kind = 'film' WHERE id = $1", [docka!['dealer_id']]), { code: '23503' });
  await assert.rejects(scenversion(pool, 3, { dealer_id: FILMDEALER }), nekas('scene_bake_exists'));
});

test('en filmdealers version tar bara klipp för sin egen kamera och bordsform', async (t) => {
  const { pool } = await medFilm(t);
  const FEL = nekas('film_clip_fits_version');
  for (const [nr, andrat] of [{ camera: 'kamera-9' }, { table_shape: 'rund' }].entries()) {
    const klipp = nyttId(951 + nr);
    await nyttKlipp(pool, klipp, andrat);
    await assert.rejects(iVersion(pool, 1, 2, klipp), FEL, JSON.stringify(andrat));
    await assert.rejects(iVersion(pool, 1, 2, klipp, { choice: 'bortvald' }), FEL);
    // I en version för samma kamera och bord går det in.
    await nyVersion(pool, 2 + nr, andrat);
    await iVersion(pool, 2 + nr, 1, klipp);
  }
  assert.deepEqual(await klippen(pool, 1), [KLIPP.forsta]);
});

test('ett filmklipp har hela sitt ursprung, och hör till en enda filmdealer', async (t) => {
  const { pool } = await medFilm(t);
  const klipp = (andrat: Rad): Promise<unknown> => nyttKlipp(pool, crypto.randomUUID(), andrat);
  await klipp({ derived_clip_id: KLIPP.forsta, derived_by: 'flyttat-kort', card: 3 });
  // Utan kort, rörelse och underlag.
  await klipp({
    motion_id: null, motion_version: null, motion_first_frame: null, motion_last_frame: null, original_asset_id: null, first_frame: null, last_frame: null,
    reference_asset_id: null, processed_asset_id: null, track_asset_id: null, release_frame: null, handover_frame: null, method: 'filmad-person',
  });
  for (const method of ['genererad-dockfilm', 'genererad-ankarbild']) {
    for (const quality of ['prov', 'slutlig']) await klipp({ method, quality });
    await assert.rejects(klipp({ method }), nekas('film_clips_quality_of_method'), 'En genererad film har en kvalitet.');
  }
  const FEL: readonly (readonly [Rad, string])[] = [
    [{ quality: 'slutlig' }, 'film_clips_quality_of_method'],
    [{ method: 'okand' }, 'film_clips_method_check'],
    [{ derived_by: 'baklanges' }, 'film_clips_derived_whole'],
    [{ derived_clip_id: KLIPP.forsta }, 'film_clips_derived_whole'],
    [{ first_frame: null }, 'film_clips_take_frames'],
    [{ first_frame: 58 }, 'film_clips_take_frames'],
    [{ motion_last_frame: null }, 'film_clips_motion_frames'],
    [{ motion_first_frame: 45 }, 'film_clips_motion_frames'],
    [{ release_frame: 48 }, 'film_clips_frames_inside'],
    [{ handover_frame: -1 }, 'film_clips_frames_inside'],
    [{ review: 'approved' }, 'film_clips_reviewer'],
    [{ rights: 'okej' }, 'film_clips_rights_check'],
    [{ derived_clip_id: KLIPP.forsta, derived_by: 'justerad' }, 'film_clips_derived_by_check'],
  ];
  for (const [andrat, regel] of FEL) await assert.rejects(klipp(andrat), nekas(regel), JSON.stringify(andrat));
  await assert.rejects(klipp({ film_asset_id: null }), saknas('film_asset_id'));
  await assert.rejects(nyttKlipp(pool, nyttId(951), { derived_clip_id: nyttId(951), derived_by: 'baklanges' }), nekas('film_clips_not_from_itself'));

  // En docka blir aldrig en filmdealer, och en annan dealers klipp går inte att låna.
  const [docka] = await las(pool, `SELECT id FROM studio.dealers WHERE kind = 'docka' LIMIT 1`);
  await assert.rejects(nyVersion(pool, 2, { dealer_id: docka!['id'] }), nekas('film_dealer_versions_dealer', '23503'));
  await assert.rejects(nyVersion(pool, 2, { dealer_id: docka!['id'], dealer_kind: 'docka' }), nekas('film_dealer_versions_dealer_kind_check'));
  await assert.rejects(klipp({ dealer_id: docka!['id'] }), nekas('film_clips_dealer', '23503'));
  await assert.rejects(pool.query(`UPDATE studio.dealers SET kind = 'docka' WHERE id = $1`, [FILMDEALER]), { code: '23503' });
  const annan = nyttId(952);
  await laggIn(pool, 'studio.dealers', { id: annan, kind: 'film', slug: 'filmdealer-2', label: 'Filmdealer 2' });
  await nyVersion(pool, 1, { dealer_id: annan });
  await assert.rejects(iVersion(pool, 1, 1, KLIPP.forsta, { dealer_id: annan }), nekas('film_dealer_clips_clip', '23503'));
  await assert.rejects(klipp({ dealer_id: annan, derived_clip_id: KLIPP.forsta, derived_by: 'baklanges' }), nekas('film_clips_derived', '23503'));
  await assert.rejects(iVersion(pool, 1, 2, KLIPP.forsta), nekas('film_dealer_clips_once', '23505'), 'Ett klipp ligger en gång i en version.');

  // Kortets valör är serverns hemlighet. Ingen kolumn i filmens tabeller får kunna bära den.
  const kolumner = (await las(pool, `SELECT attname::text AS namn FROM pg_attribute WHERE attnum > 0 AND attrelid IN
    ('studio.film_clips'::regclass, 'studio.film_dealer_clips'::regclass, 'studio.film_dealer_versions'::regclass)`)).map((rad) => String(rad['namn']));
  assert.ok(kolumner.includes('card'));
  assert.deepEqual(kolumner.filter((namn) => /value|rank|suit|valor|face|cards/.test(namn)), []);
});

// Filerna och rollerna --------------------------------------------------------------------------------------------

test('filmscenens filer: film och kortspår för varje klipp som inte är bortvalt, och aldrig ett underlag', async (t) => {
  const { pool, som } = await medFilm(t);
  const RUMMET = ['background prov/bakgrund-1.webp', 'chair prov/stol-1.glb', 'still prov/scen-1.webp'];
  await fil(pool, 951, 'filmklipp');
  await nyttKlipp(pool, nyttId(961), { card: 3, film_asset_id: nyttId(951), track_asset_id: null });
  await nyVersion(pool, 2);
  await iVersion(pool, 2, 1, KLIPP.forsta);
  await iVersion(pool, 2, 2, nyttId(961), { choice: 'bortvald' });
  await nyVersion(pool, 3);
  await iVersion(pool, 3, 1, KLIPP.forsta);
  await iVersion(pool, 3, 2, nyttId(961), { choice: 'variant', frequency: 'ofta' });
  for (const version of [2, 3]) await scenversion(pool, version + 1, somFilm(version));

  const FORSTA = [`card_track ${FILMFIL.spar.path}`, `film ${FILMFIL.film.path}`];
  const webb = som('webb');
  assert.deepEqual(await iVyn(webb, 3), [...RUMMET, ...FORSTA].sort(), 'Det bortvalda klippet visas inte.');
  assert.deepEqual(await iVyn(webb, 4), [...RUMMET, ...FORSTA, 'film prov/fil-951'].sort());
  // Klippets id följer med, och bara på filmens delar.
  assert.deepEqual(
    await las(webb, `SELECT part, film_clip_id FROM studio.scene_files WHERE scene_id = $1 AND scene_version = 4 AND film_clip_id IS NOT NULL ORDER BY 1, 2`, [scen1]),
    [
      { part: 'card_track', film_clip_id: KLIPP.forsta },
      { part: 'film', film_clip_id: nyttId(961) },
      { part: 'film', film_clip_id: KLIPP.forsta },
    ].sort((a, b) => `${a.part} ${a.film_clip_id}`.localeCompare(`${b.part} ${b.film_clip_id}`)));

  // En fil som är underlag till något klipp visas inte, inte ens som stillbild.
  for (const [nr, falt] of UNDERLAG.entries()) {
    await fil(pool, 952 + nr, 'scener');
    await scenversion(pool, 10 + nr, { ...somFilm(2), still_asset_id: nyttId(952 + nr) });
    const utan = [...RUMMET.slice(0, 2), ...FORSTA].sort();
    assert.deepEqual(await iVyn(webb, 10 + nr), [...utan, `still prov/fil-${952 + nr}`].sort());
    await nyttKlipp(pool, nyttId(962 + nr), { [falt]: nyttId(952 + nr) });
    assert.deepEqual(await iVyn(webb, 10 + nr), utan, falt);
  }
});

test('ett nytt klipp kan inte släcka filmen i en låst scen: en fil är underlag eller film, aldrig båda', async (t) => {
  const { pool, som } = await medFilm(t);
  const APART = nekas('film_clip_files_apart');
  const VISAS = { film_asset_id: FILMFIL.film.id, track_asset_id: FILMFIL.spar.id };
  await fil(pool, 951, 'filmklipp');
  await scenversion(pool, 3, somFilm(1));
  const fore = await iVyn(som('webb'), 3);
  assert.ok(fore.includes(`film ${FILMFIL.film.path}`) && fore.includes(`card_track ${FILMFIL.spar.path}`));

  let nr = 960;
  const klipp = (andrat: Rad): Promise<unknown> => nyttKlipp(som('studio'), nyttId((nr += 1)), andrat);
  for (const underlag of UNDERLAG) {
    for (const [falt, id] of Object.entries(VISAS)) {
      // Den låsta scenens film eller kortspår som underlag, i ett klipp med en egen film.
      await assert.rejects(klipp({ film_asset_id: nyttId(951), track_asset_id: null, [underlag]: id }), APART, `${falt} som ${underlag}`);
      // Ett underlag som film eller kortspår, i ett klipp utan egna underlag.
      const utanUnderlag = { original_asset_id: null, first_frame: null, last_frame: null, reference_asset_id: null, processed_asset_id: null };
      const [bakom] = await las(pool, `SELECT ${underlag} AS id FROM studio.film_clips WHERE id = $1`, [KLIPP.forsta]);
      await assert.rejects(klipp({ ...utanUnderlag, [falt]: bakom!['id'] }), APART, `${underlag} som ${falt}`);
      // Samma fil två gånger i ett och samma klipp.
      await assert.rejects(klipp({ [falt]: nyttId(951), [underlag]: nyttId(951) }), APART, `${falt} och ${underlag} i samma klipp`);
    }
  }
  assert.deepEqual(await iVyn(som('webb'), 3), fore);

  // Klipp ur samma tagning går bra, och samma film i två klipp också.
  await klipp({ card: 3 });
  await klipp({ film_asset_id: nyttId(951), card: 4 });
});

test('en rörelse som är bortvald i schemat följer inte med scenen', async (t) => {
  const { pool } = await medFixtur(t);
  await kopiera(pool, 'studio.motion_schedules', 'r.version = 1', { version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', 'r.schedule_version = 1 AND r.position = 1', { schedule_version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', 'r.schedule_version = 1 AND r.position = 2', { schedule_version: 2, choice: 'bortvald' });
  await scenversion(pool, 3, { schedule_version: 2 });
  const rorelser = async (version: number): Promise<string[]> => (await iVyn(pool, version)).filter((rad) => rad.startsWith('motion '));
  assert.deepEqual([(await rorelser(1)).length, await rorelser(3)], [2, ['motion prov/dealer-1/vila.glb']]);
});

test('webben läser klippen men aldrig original, förlagor, anmärkning eller granskare, och spelservern läser inget av det nya', async (t) => {
  const { som } = await medFilm(t);
  const NYA = ['table_props', 'film_dealer_versions', 'film_clips', 'film_dealer_clips'];
  const webb = som('webb');
  for (const tabell of ['table_props', 'film_dealer_clips']) await webb.query(`SELECT * FROM studio.${tabell}`);
  // Raderna syns också utan scen. Det är filerna som är stängda: ingen låst scen använder klippet, så vyn är tom på film.
  assert.equal((await las(webb, 'SELECT id, action, seat, hand, card, direction, frames, fps, crop, rights FROM studio.film_clips')).length, 2);
  assert.deepEqual(await las(webb, 'SELECT FROM studio.scene_files WHERE film_clip_id IS NOT NULL'), []);
  await webb.query('SELECT dealer_id, version, camera, table_shape, review FROM studio.film_dealer_versions');
  for (const [tabell, kolumner] of Object.entries({
    film_clips: ['*', 'original_asset_id', 'reference_asset_id', 'processed_asset_id', 'film_asset_id', 'remarks', 'reviewed_by', 'reviewed_at', 'motion_id', 'method'],
    film_dealer_versions: ['*', 'reviewed_by', 'reviewed_at'],
  })) {
    for (const kolumn of kolumner) await assert.rejects(webb.query(`SELECT ${kolumn} FROM studio.${tabell}`), NEKAD, `${tabell}.${kolumn}`);
  }
  for (const roll of ['spelserver', 'lasning'] as const) {
    for (const tabell of NYA) await assert.rejects(som(roll).query(`SELECT FROM studio.${tabell}`), NEKAD, `${roll} ${tabell}`);
  }

  // Studion granskar. Dealerworkern läser, men lägger inte in och godkänner inte.
  const godkann = `UPDATE studio.film_clips SET review = 'approved', reviewed_by = '${av}', reviewed_at = now(), rights = 'cleared' WHERE id = '${KLIPP.forsta}'`;
  const worker = som('dealerworker');
  for (const tabell of NYA) await worker.query(`SELECT * FROM studio.${tabell}`);
  await assert.rejects(worker.query(godkann), NEKAD);
  await assert.rejects(iVersion(worker, 1, 2, KLIPP.andra), NEKAD);
  await som('studio').query(godkann);
  assert.deepEqual(await las(webb, 'SELECT review, rights FROM studio.film_clips WHERE id = $1', [KLIPP.forsta]), [{ review: 'approved', rights: 'cleared' }]);
});
