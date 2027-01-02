// schema/073-biblioteket.sql: en bakgrund utan licens sparas men låses aldrig i en scen, licensen fylls i en gång, och bara studion
// gör det. PGlite. Varje roll mot varje kolumn prövas i roller-nekas.test.ts.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Fragare, Rad, Schemafil } from '../typer.ts';
import { nekas, nyttId } from './hjalp-bestallning.ts';
import { laggIn, scenversion, SOM_STILLBILD } from './hjalp-film.ts';
import { bild, skillnad } from './hjalp-person.ts';

const av = ID.konton.scout;
const FIL = { bild: nyttId(801), annan: nyttId(802) };
const [RUM, PLATT, FARG, STUDIO] = [nyttId(811), nyttId(812), nyttId(813), nyttId(814)];
const FAST = nekas('append_only');
const SLUTLIG = nekas('background_licence_is_final');
const SAKNAR_LICENS = nekas('scene_background_has_licence');

const nyBakgrund = (fragare: Fragare, id: string, kind: string, falt: Rad = {}): Promise<void> =>
  laggIn(fragare, 'studio.backgrounds', { id, label: `Bakgrund ${kind}`, kind, ...falt });
const bildfalt = (andrat: Rad = {}): Rad => ({ asset_id: FIL.bild, source: 'källa-1', horizon: 0, blur: 0, brightness: 1, ...andrat });
const rumsfalt = (andrat: Rad = {}): Rad => bildfalt({ rotation: 0, mirrored: false, ...andrat });
const sattLicens = (fragare: Fragare, id: string, licence: string | null): Promise<unknown> =>
  fragare.query('UPDATE studio.backgrounds SET licence = $2 WHERE id = $1', [id, licence]);
const licensen = async (fragare: Fragare, id: string): Promise<unknown> =>
  (await fragare.query('SELECT licence FROM studio.backgrounds WHERE id = $1', [id])).rows[0]?.['licence'];
const filerna = async (fragare: Fragare): Promise<void> => {
  for (const id of Object.values(FIL)) {
    await laggIn(fragare, 'studio.assets', { id, kind: 'bakgrunder', store: 'public', path: `prov/${id}`, sha256: 'a'.repeat(64), bytes: 1, content_type: 'image/webp' });
  }
};

/** Fixturen, och fyra egna bakgrunder som studion har sparat. De två bilderna saknar licens. */
async function medBiblioteket(t: TestContext) {
  const prov = await nyPglite(t);
  await laggInFixtur(prov.pool);
  const studio = prov.som('studio');
  await filerna(studio);
  await nyBakgrund(studio, RUM, 'rum', rumsfalt({ created_by: av }));
  await nyBakgrund(studio, PLATT, 'platt', bildfalt({ created_by: av }));
  await nyBakgrund(studio, FARG, 'farg', { colour: '#1a7f4b', created_by: av });
  await nyBakgrund(studio, STUDIO, 'studio');
  return { ...prov, studio };
}

test('filen går in i en databas med rader, och bara den tomma kolumnen created_by är ny', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  const filer = await lasSchemafiler();
  const kor = async (dessa: readonly Schemafil[]) => installera(migrator, { mal: (await planera(migrator)).mal, bekrafta: true, commit: '0'.repeat(40), filer: dessa });
  // Filerna sparas var för sig. Rättigheterna nämner inget som 073 och 074 skapar, så de läggs i varje körning. De nämner
  // däremot kön i 076, så den är med från början. 074 prövas i schema-bibliotekets-namn.test.ts.
  await kor(filer.filter(({ version }) => version !== 73 && version !== 74));
  await laggInFixtur(pool);
  await filerna(pool);
  await nyBakgrund(pool, PLATT, 'platt', bildfalt({ licence: 'licens-1' }));
  await nyBakgrund(pool, FARG, 'farg', { colour: '#1a7f4b' });
  await nyBakgrund(pool, STUDIO, 'studio');
  // Före filen kräver databasen licensen.
  await assert.rejects(nyBakgrund(pool, RUM, 'rum', rumsfalt()), nekas('backgrounds_rum'));
  const fore = await bild(pool);
  const vantat = [...fore.keys()].filter((namn) => /^studio\.(backgrounds|table_designs) /.test(namn));
  assert.deepEqual([...new Set(vantat.map((namn) => namn.split(' ')[0]))].sort(), ['studio.backgrounds', 'studio.table_designs']);

  await kor(filer.filter(({ version }) => version !== 74));
  const efter = await bild(pool);
  assert.deepEqual(skillnad(fore, efter), { 'ops.schema_migrations 73': 'ny', ...Object.fromEntries(vantat.map((namn) => [namn, 'created_by'])) });
  for (const namn of vantat) assert.equal(efter.get(namn)?.['created_by'], null, namn);
  // De gamla raderna är lika fasta som förut, och en licens som redan finns byts inte.
  await assert.rejects(pool.query("UPDATE studio.backgrounds SET label = 'Nytt namn'"), FAST);
  await assert.rejects(sattLicens(pool, PLATT, 'licens-2'), SLUTLIG);
});

test('studion fyller i en licens som saknas en gång, och den byts eller töms aldrig', async (t) => {
  const { studio } = await medBiblioteket(t);
  for (const id of [RUM, PLATT]) {
    assert.equal(await licensen(studio, id), null);
    for (const tom of ['', 'x'.repeat(201)]) await assert.rejects(sattLicens(studio, id, tom), nekas('backgrounds_licence_check'));
    await sattLicens(studio, id, 'licens-1');
    // Samma licens igen ändrar inget.
    await sattLicens(studio, id, 'licens-1');
    for (const annan of ['licens-2', 'Licens-1', null]) await assert.rejects(sattLicens(studio, id, annan), SLUTLIG, String(annan));
    assert.equal(await licensen(studio, id), 'licens-1');
  }
  await assert.rejects(sattLicens(studio, FARG, 'licens-1'), nekas('backgrounds_farg'));
  await assert.rejects(sattLicens(studio, STUDIO, 'licens-1'), nekas('backgrounds_studio'));
  // En bild får ha licensen från början, men aldrig sakna källan.
  await nyBakgrund(studio, nyttId(815), 'rum', rumsfalt({ licence: 'licens-1' }));
  await assert.rejects(nyBakgrund(studio, nyttId(816), 'rum', rumsfalt({ source: null })), nekas('backgrounds_rum'));
  await assert.rejects(nyBakgrund(studio, nyttId(816), 'platt', bildfalt({ source: null })), nekas('backgrounds_platt'));
});

test('alla andra kolumner i en egen bakgrund och ett eget bord är fasta, också i samma ändring som licensen', async (t) => {
  const { pool, studio } = await medBiblioteket(t);
  const BORD = nyttId(821);
  await laggIn(studio, 'studio.table_designs', {
    id: BORD, label: 'Eget bord', table_shape: 'halvcirkel', felt: '#0f5540', print: '#e9dcb4', surface: '#5a5f63', measures: '{}', asset_id: FIL.bild, created_by: av,
  });
  // Ett annat värde i varje kolumn. Som ägaren, så att spärren svarar och inte rättigheten.
  const gemensamt = { id: `'${nyttId(899)}'`, label: "'Nytt namn'", created_at: "'2026-01-01'", created_by: 'NULL', asset_id: `'${FIL.annan}'` };
  const ANDRA: Readonly<Record<string, readonly [id: string, varden: Readonly<Record<string, string>>]>> = {
    'studio.backgrounds': [RUM, {
      ...gemensamt, replaces_id: `'${PLATT}'`, kind: "'platt'", source: "'källa-2'", mobile_asset_id: `'${FIL.annan}'`, light: `'{"niva": 1}'`, colour: "'#1a7f4b'",
      horizon: '1', rotation: '1', mirrored: 'true', blur: '1', brightness: '2',
    }],
    'studio.table_designs': [BORD, {
      ...gemensamt, replaces_id: `'${BORD}'`, table_shape: "'rund'", felt: "'#000000'", print: "'#000000'", surface: "'#000000'", measures: `'{"a": 1}'`,
    }],
  };
  const fore = await bild(pool);
  for (const [tabell, [id, varden]] of Object.entries(ANDRA)) {
    const kolumner = (await pool.query<{ namn: string }>(
      'SELECT attname AS namn FROM pg_attribute WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped ORDER BY 1', [tabell])).rows.map(({ namn }) => namn);
    assert.deepEqual(kolumner.filter((namn) => namn !== 'licence'), Object.keys(varden).sort(), `${tabell}: en kolumn saknar ett värde i provet`);
    for (const [kolumn, varde] of Object.entries(varden)) {
      await assert.rejects(pool.query(`UPDATE ${tabell} SET ${kolumn} = ${varde} WHERE id = $1`, [id]), FAST, `${tabell}.${kolumn}`);
      if (tabell !== 'studio.backgrounds') continue;
      await assert.rejects(pool.query(`UPDATE ${tabell} SET licence = 'licens-1', ${kolumn} = ${varde} WHERE id = $1`, [id]), FAST, `licence och ${kolumn}`);
    }
    await assert.rejects(pool.query(`DELETE FROM ${tabell} WHERE id = $1`, [id]), FAST, `DELETE ${tabell}`);
  }
  assert.deepEqual(skillnad(fore, await bild(pool)), {});
});

test('en scen med en bild utan licens går inte att låsa, och samma scen går när licensen finns', async (t) => {
  const { pool, studio } = await medBiblioteket(t);
  const fore = await bild(pool);
  for (const background_id of [RUM, PLATT]) {
    await assert.rejects(scenversion(studio, 3, { background_id }), SAKNAR_LICENS);
    await assert.rejects(scenversion(studio, 3, { background_id, ...SOM_STILLBILD }), SAKNAR_LICENS, 'En stillbild har också en bakgrund.');
  }
  await assert.rejects(scenversion(studio, 3, { background_id: nyttId(899) }), nekas('scene_versions_background_id_fkey', '23503'));
  assert.deepEqual(skillnad(fore, await bild(pool)), {});

  // Färgen och studion har ingen bild och behöver ingen licens.
  await scenversion(studio, 3, { background_id: FARG });
  await scenversion(studio, 4, { background_id: STUDIO });
  for (const [nr, background_id] of [[5, RUM], [6, PLATT]] as const) {
    await sattLicens(studio, background_id, 'licens-1');
    await scenversion(studio, nr, { background_id });
  }
  assert.deepEqual(
    (await pool.query('SELECT version, background_id FROM studio.scene_versions WHERE scene_id = $1 AND version > 2 ORDER BY version', [ID.scener.scen1])).rows,
    [[3, FARG], [4, STUDIO], [5, RUM], [6, PLATT]].map(([version, background_id]) => ({ version, background_id })),
  );
});

test('bara studion lägger till en rad och fyller i licensen, och created_by är ett konto som finns', async (t) => {
  const { pool, som, studio } = await medBiblioteket(t);
  const bord = { label: 'Eget bord', table_shape: 'halvcirkel', felt: '#0f5540', print: '#e9dcb4', surface: '#5a5f63', measures: '{}', created_by: av };
  const fore = await bild(pool);
  const NEKAD = { code: '42501' };
  for (const roll of ['webb', 'dealerworker', 'spelserver', 'lasning'] as const) {
    const fragare = som(roll);
    await assert.rejects(nyBakgrund(fragare, nyttId(815), 'rum', rumsfalt({ created_by: av })), NEKAD, `${roll} lägger till en bakgrund`);
    await assert.rejects(laggIn(fragare, 'studio.table_designs', bord), NEKAD, `${roll} lägger till ett bord`);
    await assert.rejects(sattLicens(fragare, RUM, 'licens-1'), NEKAD, `${roll} sätter licensen`);
  }
  for (const [tabell, sats] of [['backgrounds', "label = 'Nytt namn'"], ['backgrounds', 'created_by = NULL'], ['table_designs', 'created_by = NULL']]) {
    await assert.rejects(studio.query(`UPDATE studio.${tabell} SET ${sats}`), NEKAD, `studion ändrar ${tabell}: ${sats}`);
  }
  const okant = { created_by: nyttId(899) };
  await assert.rejects(nyBakgrund(studio, nyttId(815), 'rum', rumsfalt(okant)), nekas('backgrounds_created_by_fkey', '23503'));
  await assert.rejects(laggIn(studio, 'studio.table_designs', { ...bord, ...okant }), nekas('table_designs_created_by_fkey', '23503'));
  assert.deepEqual(skillnad(fore, await bild(pool)), {});
});
