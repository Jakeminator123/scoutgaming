// Vyn i schema/066-raderingens-sparr.sql: alla filer som låsta scener pekar på, också dem som studio.scene_files döljer.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Databaspool, Rad } from '../typer.ts';
import { SAMTYCKE } from './hjalp-person.ts';
import { FILMFIL, iVersion, kopiera, laggIn, laggInFilm, nyttKlipp, nyVersion, scenversion, SOM_STILLBILD, somFilm } from './hjalp-film.ts';

const { scen1 } = ID.scener;
const av = ID.konton.scout;
const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;

async function medFilm(t: TestContext): Promise<Databaspool> {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  await laggInFilm(pool);
  return pool;
}
const fil = (pool: Databaspool, nr: number, kind: string): Promise<void> =>
  laggIn(pool, 'studio.assets', {
    id: nyttId(nr), kind, store: 'blob', path: `prov/fil-${nr}`, sha256: 'a'.repeat(64), bytes: 1, content_type: 'application/octet-stream',
  });
/** Filerna i en version av scenen, eller i alla låsta scener, som `scen version fil`. */
async function filerna(pool: Databaspool, vy: 'scene_files' | 'locked_scene_assets', version: number | null = null): Promise<string[]> {
  const { rows } = await pool.query<{ rad: string }>(
    `SELECT DISTINCT concat_ws(' ', scene_id, scene_version, asset_id) AS rad FROM studio.${vy}
     WHERE $1::integer IS NULL OR (scene_version = $1 AND scene_id = $2) ORDER BY 1`, [version, scen1]);
  return rows.map(({ rad }) => rad);
}

test('när inget är dolt har de två vyerna samma filer, i varje del, och det bortvalda finns i ingen av dem', async (t) => {
  const pool = await medFilm(t);
  for (const [nr, kind] of ['bakgrunder', 'bakgrunder', 'bord', 'bord', 'bord', 'filmklipp'].entries()) await fil(pool, 911 + nr, kind);
  await kopiera(pool, 'studio.backgrounds', "r.label = 'Bakgrund 1'", { id: nyttId(921), asset_id: nyttId(911), mobile_asset_id: nyttId(912) });
  await kopiera(pool, 'studio.table_designs', 'true', { id: nyttId(922), asset_id: nyttId(913) });
  await kopiera(pool, 'studio.table_props', "r.kind = 'sko'", { id: nyttId(923), asset_id: nyttId(914) });
  await kopiera(pool, 'studio.table_props', "r.kind = 'slask'", { id: nyttId(924), asset_id: nyttId(915) });
  await scenversion(pool, 3, { background_id: nyttId(921), table_design_id: nyttId(922), shoe_id: nyttId(923), discard_id: nyttId(924) });
  // En film med ett bortvalt klipp, och en docka med en bortvald rörelse.
  await nyttKlipp(pool, nyttId(961), { card: 3, film_asset_id: nyttId(916), track_asset_id: null });
  await iVersion(pool, 1, 2, nyttId(961), { choice: 'bortvald' });
  await scenversion(pool, 4, somFilm(1));
  await kopiera(pool, 'studio.motion_schedules', 'r.version = 1', { version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', 'r.schedule_version = 1 AND r.position = 1', { schedule_version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', 'r.schedule_version = 1 AND r.position = 2', { schedule_version: 2, choice: 'bortvald' });
  await scenversion(pool, 5, { schedule_version: 2 });

  // Delarna läses ur vyn själv. Får den en ny del faller provet tills raderna ovan har den, och då prövas den här vyn också.
  const { rows: [vyn] } = await pool.query<{ text: string }>("SELECT pg_get_viewdef('studio.scene_files'::regclass) AS text");
  const delar = [...new Set([...vyn!.text.matchAll(/WHEN '([a-z_]+)'::text THEN/g)].map((traff) => traff[1]))].sort();
  assert.ok(delar.length >= 12);
  const { rows: provade } = await pool.query<{ part: string }>('SELECT DISTINCT part FROM studio.scene_files ORDER BY 1');
  assert.deepEqual(provade.map(({ part }) => part), delar);

  assert.deepEqual(await filerna(pool, 'locked_scene_assets'), await filerna(pool, 'scene_files'));
  assert.ok(!(await filerna(pool, 'locked_scene_assets')).some((rad) => rad.endsWith(nyttId(916))), 'det bortvalda klippets film');
});

test('en fil som är begärd bort, har fel slag eller är underlag döljs i scenernas vy men finns kvar i spärren', async (t) => {
  const pool = await medFilm(t);
  await laggIn(pool, 'studio.persons', { id: nyttId(941), slug: 'person-941', label: 'Person 941', created_by: av });
  const version2 = (tabell: string, andrat: Rad) => (asset: string): Promise<unknown> => pool.query(
    `INSERT INTO studio.${tabell} SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM studio.${tabell} r WHERE r.version = 1 LIMIT 1`,
    [JSON.stringify(Object.fromEntries(Object.entries(andrat).map(([falt, varde]) => [falt, varde ?? asset])))]);
  const klipp = (nr: number, falt: string) => (asset: string): Promise<unknown> => nyttKlipp(pool, nyttId(nr), { [falt]: asset });
  const satt = [
    ['begärd bort', (id) => pool.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [id])],
    ['personens underlag', (id) => laggIn(pool, 'studio.person_inputs', { person_id: nyttId(941), kind: 'image', asset_id: id })],
    ['samtyckets dokument', (id) => laggIn(pool, 'studio.person_consents', {
      person_id: nyttId(941), scope: 'prov', document_asset_id: id, given_at: '2026-01-01', recorded_by: av, ...SAMTYCKE,
    })],
    ['dockans original', version2('dealer_versions', { version: 2, source_asset_id: null })],
    ['rörelsens källspår', version2('motion_versions', { version: 2, asset_id: null })],
    ['rörelsens referens', version2('motion_versions', { version: 3, reference_asset_id: null })],
    ['klippets original', klipp(961, 'original_asset_id')],
    ['klippets referens', klipp(962, 'reference_asset_id')],
    ['klippets bearbetning', klipp(963, 'processed_asset_id')],
  ] satisfies [string, (id: string) => Promise<unknown>][];

  for (const [nr, [vad, gor]] of satt.entries()) {
    const [version, id] = [10 + nr, nyttId(910 + nr)];
    await fil(pool, 910 + nr, 'scener');
    await scenversion(pool, version, { ...SOM_STILLBILD, still_asset_id: id });
    const rad = `${scen1} ${version} ${id}`;
    const fore = await filerna(pool, 'locked_scene_assets', version);
    assert.ok(fore.includes(rad) && (await filerna(pool, 'scene_files', version)).includes(rad), vad);
    await gor(id);
    assert.ok(!(await filerna(pool, 'scene_files', version)).includes(rad), vad);
    assert.deepEqual(await filerna(pool, 'locked_scene_assets', version), fore, vad);
  }

  // En bakgrundsfil vald som stillbild visas aldrig, men scenen pekar på den.
  await fil(pool, 930, 'bakgrunder');
  await scenversion(pool, 30, { ...SOM_STILLBILD, still_asset_id: nyttId(930) });
  const rad = `${scen1} 30 ${nyttId(930)}`;
  assert.deepEqual([(await filerna(pool, 'scene_files', 30)).includes(rad), (await filerna(pool, 'locked_scene_assets', 30)).includes(rad)], [false, true]);
});

test('ett underlag som ingen låst scen pekar på finns inte i spärren', async (t) => {
  const pool = await medFilm(t);
  await scenversion(pool, 3, somFilm(1));
  await nyVersion(pool, 2);
  const alla = await filerna(pool, 'locked_scene_assets');
  const finns = (id: string): boolean => alla.some((rad) => rad.endsWith(id));
  assert.deepEqual(Object.values(FILMFIL).map(({ id }) => finns(id)), [false, false, false, true, true]);
  const { rows } = await pool.query<{ id: string }>(
    'SELECT source_asset_id AS id FROM studio.dealer_versions UNION SELECT asset_id FROM studio.motion_versions');
  assert.ok(rows.length >= 4);
  assert.deepEqual(rows.filter(({ id }) => finns(id)), []);
});
