import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Fragare, Rad } from '../typer.ts';
import { FILMDEALER, iVersion, laggInFilm, nyttKlipp, nyVersion, scenversion, somFilm } from './hjalp-film.ts';
import { SAMTYCKE } from './hjalp-person.ts';

const { scen1, scen2 } = ID.scener;
const av = ID.konton.scout;
const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
const nekas = (constraint: string, code = '23514'): { code: string; constraint: string } => ({ code, constraint });

async function medFixtur(t: TestContext) {
  const prov = await nyPglite(t);
  await laggInFixtur(prov.pool);
  return prov;
}
async function laggIn(fragare: Fragare, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  await fragare.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${kolumner.map((_, nr) => `$${nr + 1}`).join(', ')})`, Object.values(rad));
}

const jobb = (fragare: Fragare, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'studio.jobs', { id: nyttId(931), kind: 'prov-steg', payload: {}, max_attempts: 2, lease_seconds: 60, created_by: av, ...andrat });
const person = (fragare: Fragare, nr = 941): Promise<void> =>
  laggIn(fragare, 'studio.persons', { id: nyttId(nr), slug: `person-${nr}`, label: `Person ${nr}`, created_by: av });
const fil = (fragare: Fragare, nr: number, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'studio.assets', {
    id: nyttId(nr), kind: 'bakgrunder', store: 'blob', path: `prov/fil-${nr}.glb`, sha256: 'a'.repeat(64), bytes: 1, content_type: 'model/gltf-binary', ...andrat,
  });

test('ett jobb följer sina statusregler', async (t) => {
  const { pool } = await medFixtur(t);
  await jobb(pool);
  const andra = (sats: string): Promise<unknown> => pool.query(`UPDATE studio.jobs SET ${sats}`);
  const kors = "status = 'running', started_at = now(), heartbeat_at = now(), worker_id = 'worker-1', attempts = 1";

  await assert.rejects(andra("status = 'paused'"), nekas('jobs_status_check'));
  for (const utan of [kors.replace("worker_id = 'worker-1', ", ''), kors.replace('heartbeat_at = now(), ', ''), kors.replace('attempts = 1', 'attempts = 0')]) {
    await assert.rejects(andra(utan), nekas('jobs_running_has_worker'), utan);
  }
  await andra(kors);
  await assert.rejects(andra("status = 'succeeded'"), nekas('jobs_finished_at_when_done'));
  await assert.rejects(andra('finished_at = now()'), nekas('jobs_finished_at_when_done'), 'Ett jobb som körs är inte klart.');
  await assert.rejects(andra(`cancel_requested_by = '${av}'`), nekas('jobs_cancel_has_time'));
  await assert.rejects(andra('after_job_id = id'), nekas('jobs_not_after_itself'));
  await andra("status = 'succeeded', finished_at = now()");
});

test('ett jobb försöker aldrig fler gånger än sitt tak', async (t) => {
  const { pool } = await medFixtur(t);
  await jobb(pool);
  const andra = (sats: string): Promise<unknown> => pool.query(`UPDATE studio.jobs SET ${sats}`);
  await andra('attempts = 1');
  await assert.rejects(andra('attempts = 2'), nekas('jobs_queued_has_attempts_left'), 'Köat utan försök kvar hämtas aldrig.');
  await assert.rejects(andra("status = 'failed', finished_at = now(), attempts = 3"), nekas('jobs_attempts_within_max'));
  await andra("status = 'failed', finished_at = now(), attempts = 2");
  await assert.rejects(andra("status = 'queued', finished_at = NULL"), nekas('jobs_queued_has_attempts_left'));
  await assert.rejects(jobb(pool, { id: nyttId(932), max_attempts: 21 }), nekas('jobs_max_attempts_check'));
  await assert.rejects(jobb(pool, { id: nyttId(932), lease_seconds: 29 }), nekas('jobs_lease_seconds_check'));
});

test('samma steg köps en gång, och ett lyckat köp har ett belopp', async (t) => {
  const { pool } = await medFixtur(t);
  await jobb(pool);
  await jobb(pool, { id: nyttId(932) });
  await person(pool);
  await laggIn(pool, 'studio.dealers', { id: nyttId(961), slug: 'dealer-961', label: 'Dealer 961', kind: 'docka', person_id: nyttId(941) });
  const kop = (nr: number, andrat: Rad = {}): Promise<void> =>
    laggIn(pool, 'studio.purchases', {
      id: nyttId(nr), job_id: nyttId(931), step: 'steg-1', dealer_id: nyttId(961), person_id: nyttId(941), provider: 'leverantor-1', credits_max: 30,
      approved_by: av, ...andrat,
    });
  const andra = (nr: number, sats: string): Promise<unknown> => pool.query(`UPDATE studio.purchases SET ${sats} WHERE id = $1`, [nyttId(nr)]);

  await kop(951);
  await assert.rejects(kop(952), nekas('purchases_job_step', '23505'));
  await kop(952, { step: 'steg-2' });
  await kop(953, { job_id: nyttId(932) });
  await assert.rejects(kop(954, { step: 'steg-3', credits_max: 0 }), nekas('purchases_credits_max_check'));

  await andra(951, "state = 'submitted', provider_task_id = 'uppgift-1'");
  await assert.rejects(andra(952, "provider_task_id = 'uppgift-1'"), nekas('purchases_provider_task_id_key', '23505'));
  await assert.rejects(andra(951, "state = 'succeeded', finished_at = now()"), nekas('purchases_succeeded_has_amount'));
  await assert.rejects(andra(951, "state = 'succeeded', credits_charged = 30"), nekas('purchases_finished_at_when_done'));
  await andra(951, "state = 'succeeded', credits_charged = 0, finished_at = now()");
  // Okänt utfall är inte klart: det väntar på att någon läser av leverantören.
  await andra(952, "state = 'unknown'");
  await assert.rejects(andra(952, 'finished_at = now()'), nekas('purchases_finished_at_when_done'));
});

test('en scen pekar på en bakning som finns för just den dockan', async (t) => {
  const { pool } = await medFixtur(t);
  const nyVersion = (andrat: string): Promise<unknown> =>
    pool.query(
      `INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(s, '{"version": 3}'::jsonb || $2::jsonb)).*
       FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1`,
      [scen1, andrat],
    );
  await assert.rejects(nyVersion('{"bake_version": 2}'), nekas('scene_bake_exists'));
  await assert.rejects(nyVersion('{"dealer_version": 2}'), nekas('scene_bake_exists'));
  await assert.rejects(nyVersion('{"schedule_version": 2}'), nekas('scene_versions_schedule', '23503'));

  // En bakning för den andra dockan räknas inte.
  await pool.query(
    `INSERT INTO studio.motion_bakes SELECT (jsonb_populate_record(b, '{"bake_version": 2}')).* FROM studio.motion_bakes b
     WHERE b.dealer_id = (SELECT dealer_id FROM studio.scene_versions WHERE scene_id = $1 AND version = 1)`,
    [scen2],
  );
  await assert.rejects(nyVersion('{"bake_version": 2}'), nekas('scene_bake_exists'));
  await nyVersion('{}');
});

const iVyn = async (fragare: Fragare, scen: string, version = 1): Promise<string[]> =>
  (await fragare.query<{ rad: string }>(
    `SELECT part || ' ' || path AS rad FROM studio.scene_files WHERE scene_id = $1 AND scene_version = $2 ORDER BY 1`,
    [scen, version],
  )).rows.map(({ rad }) => rad);
const SCEN1 = [
  'background prov/bakgrund-1.webp',
  'chair prov/stol-1.glb',
  'dealer_desktop prov/dealer-1/dator.glb',
  'dealer_mobile prov/dealer-1/telefon.glb',
  'motion prov/dealer-1/kort-1.glb',
  'motion prov/dealer-1/vila.glb',
  'still prov/scen-1.webp',
];

test('vyn ger scenens filer och inget annat', async (t) => {
  const { pool } = await medFixtur(t);
  assert.deepEqual(await iVyn(pool, scen1), SCEN1);
  assert.deepEqual(await iVyn(pool, scen1, 2), SCEN1.map((rad) => rad.replace('bakgrund-1', 'bakgrund-2')));
  assert.deepEqual(await iVyn(pool, scen2), SCEN1.map((rad) => rad.replace('dealer-1', 'dealer-2').replace('scen-1', 'scen-2')));

  // En rörelse som är bakad men inte står i scenens schema följer inte med. Bakningen är en ny version, eftersom den
  // som en låst scen pekar på inte tar emot fler rader.
  await fil(pool, 961, { kind: 'rorelser', path: 'prov/extra.json' });
  await fil(pool, 962, { kind: 'rorelser', path: 'prov/dealer-1/extra.glb' });
  await laggIn(pool, 'studio.motions', { id: nyttId(963), slug: 'extra', label: 'Extra', action: 'extra' });
  await pool.query(
    `INSERT INTO studio.motion_versions SELECT (jsonb_populate_record(v, jsonb_build_object('motion_id', $1::uuid, 'asset_id', $2::uuid))).*
     FROM studio.motion_versions v LIMIT 1`,
    [nyttId(963), nyttId(961)],
  );
  const scenens = 'FROM studio.motion_bakes b JOIN studio.scene_versions s USING (dealer_id, dealer_version, bake_version) WHERE s.scene_id = $1 AND s.version = 1';
  await pool.query(`INSERT INTO studio.motion_bakes SELECT (jsonb_populate_record(b, '{"bake_version": 2}')).* ${scenens}`, [scen1]);
  await pool.query(
    `INSERT INTO studio.motion_bakes
     SELECT (jsonb_populate_record(b, jsonb_build_object('bake_version', 2, 'motion_id', $2::uuid, 'asset_id', $3::uuid))).* ${scenens} LIMIT 1`,
    [scen1, nyttId(963), nyttId(962)],
  );
  await pool.query(
    `INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(s, '{"version": 3, "bake_version": 2}')).*
     FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1`,
    [scen1],
  );
  assert.deepEqual(await iVyn(pool, scen1, 3), SCEN1);
});

/** Lägger in en kopia av den första raden i urvalet, med några värden utbytta. */
const kopiera = (fragare: Fragare, tabell: string, urval: string, andrat: Rad): Promise<unknown> =>
  fragare.query(`INSERT INTO ${tabell} SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM ${tabell} r WHERE ${urval} LIMIT 1`, [JSON.stringify(andrat)]);

/** En dealer pekar aldrig på en fil av de slagen (067). */
const DELADE = ['rigg', 'bord', 'bakgrunder'];

test('varje del av scenen visar bara sitt eget slag av fil', async (t) => {
  const { pool, som } = await medFixtur(t);
  await person(pool);
  const { rows: [scen] } = await pool.query<{ dealer_id: string }>('SELECT dealer_id FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [scen1]);
  const docka = `r.dealer_id = '${scen!.dealer_id}'`;
  const delar: Record<string, string[]> = {
    // En persons fil syns aldrig, inte heller innan den har en rad i person_inputs.
    personer: [],
    dockor: ['dealer_desktop', 'dealer_mobile'],
    rorelser: ['motion'],
    rigg: [],
    bord: ['chair', 'discard', 'shoe', 'table'],
    bakgrunder: ['background', 'background_mobile'],
    scener: ['still'],
    filmklipp: ['card_track', 'film'],
  };
  /** Filmscenen har filmens delar i stället för dockans. Rummets delar är desamma i båda. */
  const DOCKANS = ['dealer_desktop', 'dealer_mobile', 'motion'];
  const FILMENS = ['card_track', 'film'];
  await laggInFilm(pool);
  // Filerna är personens, och då är de två dealrarna det också, med allt som redan hör till dem.
  await pool.query('UPDATE studio.dealers SET person_id = $1 WHERE id IN ($2, $3)', [nyttId(941), scen!.dealer_id, FILMDEALER]);
  await pool.query(
    `UPDATE studio.assets SET person_id = $1 WHERE store = 'blob' AND id IN (SELECT asset_id FROM studio.dealer_files WHERE dealer_id IN ($2, $3))`,
    [nyttId(941), scen!.dealer_id, FILMDEALER]);
  for (const [nr, [kind, vantat]] of Object.entries(delar).entries()) {
    // Samma fil väljs till scenens alla delar. Ett delat slag nekas i dealerns delar. De får då en stillbildsfil: den får en
    // dealer peka på, och den är inte heller delarnas eget slag.
    const id = nyttId(910 + nr);
    await fil(pool, 910 + nr, { kind, person_id: nyttId(941) });
    const delad = DELADE.includes(kind);
    const dealerns = delad ? nyttId(990 + nr) : id;
    if (delad) await fil(pool, 990 + nr, { kind: 'scener', person_id: nyttId(941) });
    await kopiera(pool, 'studio.backgrounds', 'true', { id: nyttId(920 + nr), asset_id: id, mobile_asset_id: id });
    await kopiera(pool, 'studio.table_designs', 'true', { id: nyttId(930 + nr), asset_id: id });
    await kopiera(pool, 'studio.table_props', "r.kind = 'sko'", { id: nyttId(950 + nr), asset_id: id });
    await kopiera(pool, 'studio.table_props', "r.kind = 'slask'", { id: nyttId(960 + nr), asset_id: id });
    const dockversion = (asset: string): Promise<unknown> =>
      kopiera(pool, 'studio.dealer_versions', `${docka} AND r.version = 1`, { version: 10 + nr, play_desktop_asset_id: asset, play_mobile_asset_id: asset });
    const bakning = (asset: string): Promise<unknown> =>
      kopiera(pool, 'studio.motion_bakes', `${docka} AND r.dealer_version = 1`, { dealer_version: 10 + nr, asset_id: asset });
    const klipp = (asset: string): Promise<unknown> => nyttKlipp(pool, nyttId(980 + nr), { film_asset_id: asset, track_asset_id: asset });
    for (const skriv of [dockversion, bakning, klipp]) {
      if (delad) await assert.rejects(skriv(id), nekas('dealer_file_kind'), kind);
      await skriv(dealerns);
    }
    const rummet = {
      background_id: nyttId(920 + nr), table_design_id: nyttId(930 + nr), shoe_id: nyttId(950 + nr), discard_id: nyttId(960 + nr), chair_asset_id: id, still_asset_id: id,
    };
    await scenversion(pool, 10 + nr, { ...rummet, dealer_version: 10 + nr });
    await nyVersion(pool, 10 + nr);
    await iVersion(pool, 10 + nr, 1, nyttId(980 + nr));
    await scenversion(pool, 30 + nr, { ...rummet, ...somFilm(10 + nr) });
    for (const [version, utan] of [[10 + nr, FILMENS], [30 + nr, DOCKANS]] as const) {
      const syns = vantat.filter((del) => !utan.includes(del)).map((del) => `${del} prov/fil-${910 + nr}.glb`);
      assert.deepEqual(await iVyn(som('webb'), scen1, version), syns, `${kind} i version ${version}`);
    }
  }
});

test('vyn visar aldrig ett underlag, inte ens när en scen pekar på det', async (t) => {
  const { pool } = await medFixtur(t);
  await person(pool);
  // Filerna har stolens slag, så att bara deras rad som underlag kan dölja dem. De två sista hör till paketets rörelser.
  for (const nr of [970, 971, 972, 973, 974]) await fil(pool, nr, { kind: 'bord', person_id: nr < 973 ? nyttId(941) : null });
  // En dealer pekar aldrig på en fil av stolens slag (067). Dockans original har därför stillbildens slag.
  for (const nr of [975, 976]) await fil(pool, nr, { kind: 'scener' });
  await laggIn(pool, 'studio.person_inputs', { person_id: nyttId(941), kind: 'scan', asset_id: nyttId(971) });
  await laggIn(pool, 'studio.person_consents', { person_id: nyttId(941), scope: 'prov', document_asset_id: nyttId(972), given_at: '2026-01-01', recorded_by: av, ...SAMTYCKE });
  await kopiera(pool, 'studio.motion_versions', 'true', { version: 2, reference_asset_id: nyttId(973) });
  await kopiera(pool, 'studio.motion_versions', 'true', { version: 3, asset_id: nyttId(974) });
  await assert.rejects(kopiera(pool, 'studio.dealer_versions', 'true', { version: 2, source_asset_id: nyttId(970) }), nekas('dealer_file_kind'));
  await kopiera(pool, 'studio.dealer_versions', 'true', { version: 2, source_asset_id: nyttId(975) });

  for (const [del, kolumn, syns, underlag] of [
    ['chair', 'chair_asset_id', 970, [971, 972, 973, 974]],
    ['still', 'still_asset_id', 976, [975]],
  ] as const) {
    const utan = SCEN1.filter((rad) => !rad.startsWith(`${del} `));
    assert.equal(utan.length, SCEN1.length - 1);
    for (const nr of [syns, ...underlag]) {
      await kopiera(pool, 'studio.scene_versions', `r.scene_id = '${scen1}' AND r.version = 1`, { version: nr, [kolumn]: nyttId(nr) });
      // Den första filen är inget underlag och syns.
      const vantat = nr === syns ? [...utan, `${del} prov/fil-${nr}.glb`].sort() : utan;
      assert.deepEqual(await iVyn(pool, scen1, nr), vantat, String(nr));
    }
  }
});

test('webben läser vyn men aldrig filregistret eller personerna', async (t) => {
  const { som } = await medFixtur(t);
  const webb = som('webb');
  assert.deepEqual(await iVyn(webb, scen1), SCEN1);
  for (const tabell of ['assets', 'persons', 'person_inputs', 'person_consents', 'dealer_versions']) {
    await assert.rejects(webb.query(`SELECT * FROM studio.${tabell}`), { code: '42501' }, tabell);
  }
});

test('en fil begärs bort innan den är borta, och försvinner då ur vyn', async (t) => {
  const { pool } = await medFixtur(t);
  const stol = (sats: string): Promise<unknown> => pool.query(`UPDATE studio.assets SET ${sats} WHERE path = 'prov/stol-1.glb'`);
  await assert.rejects(stol('deleted_at = now()'), nekas('assets_delete_requested_first'));
  await stol('delete_requested_at = now()');
  assert.deepEqual(await iVyn(pool, scen1), SCEN1.filter((rad) => !rad.startsWith('chair')));
  await stol('deleted_at = now()');

  await assert.rejects(fil(pool, 981, { path: 'prov/stol-1.glb' }), nekas('assets_store_path_key', '23505'), 'En sökväg återanvänds aldrig.');
  await fil(pool, 981, { path: 'prov/stol-1.glb', store: 'repo' });
});

test('en fil har ett av de åtta slagen och ligger i ett av de tre lagren', async (t) => {
  const { pool } = await medFixtur(t);
  // Samma ord som typen Slag i grund/filer.
  const slag = ['personer', 'dockor', 'rorelser', 'rigg', 'bord', 'bakgrunder', 'scener', 'filmklipp'];
  for (const [nr, kind] of slag.entries()) await fil(pool, 910 + nr, { kind });
  for (const kind of ['rig', 'dealer_play', 'still', 'Bord', '']) await assert.rejects(fil(pool, 920, { kind }), nekas('assets_kind_check'), kind);

  for (const [nr, store] of ['repo', 'blob', 'public'].entries()) await fil(pool, 930 + nr, { store, path: 'prov/samma-sokvag.webp' });
  for (const store of ['privat', 'Public', '']) await assert.rejects(fil(pool, 940, { store }), nekas('assets_store_check'), store);
});

test('lobbyns stillbild i det publika lagret syns för webben genom vyn', async (t) => {
  const { pool, som } = await medFixtur(t);
  await fil(pool, 951, { kind: 'scener', store: 'public', path: 'prov/publik.webp', content_type: 'image/webp' });
  await pool.query(
    `INSERT INTO studio.scene_versions
     SELECT (jsonb_populate_record(s, jsonb_build_object('version', 3, 'still_asset_id', $2::uuid))).* FROM studio.scene_versions s
     WHERE s.scene_id = $1 AND s.version = 1`,
    [scen1, nyttId(951)],
  );
  const stillbild = 'SELECT kind, store, path FROM studio.scene_files WHERE scene_id = $1 AND scene_version = 3 AND part = $2';
  assert.deepEqual((await som('webb').query(stillbild, [scen1, 'still'])).rows, [{ kind: 'scener', store: 'public', path: 'prov/publik.webp' }]);
});

test('en persons radering går bara framåt', async (t) => {
  const { pool } = await medFixtur(t);
  await person(pool);
  // Ingen roll får sätta erased_at, se roller-person.test.ts. Spärren gäller också den som äger databasen.
  const andra = (sats: string): Promise<unknown> => pool.query(`UPDATE studio.persons SET ${sats}`);
  const nekad = nekas('person_erasure_forward');
  await assert.rejects(andra("status = 'erased', erased_at = now()"), nekad, 'Raderingen börjar alltid med erasing.');
  await andra("status = 'erasing'");
  await assert.rejects(andra("status = 'active'"), nekad);
  await andra("status = 'erased', erased_at = '2026-01-02'");
  for (const sats of ["status = 'active', erased_at = NULL", "status = 'erasing', erased_at = NULL", "erased_at = '2026-01-03'"]) {
    await assert.rejects(andra(sats), nekad, sats);
  }
  await andra('status = status, erased_at = erased_at');
  await assert.rejects(andra("label = 'Person 1'"), nekas('erased_is_final'), 'Namnet kommer inte tillbaka.');
});

test('ett återkallat samtycke förblir återkallat, och ett nytt är en ny rad', async (t) => {
  const { pool, som } = await medFixtur(t);
  await person(pool);
  const studio = som('studio');
  const samtycke = (): Promise<void> =>
    laggIn(studio, 'studio.person_consents', { person_id: nyttId(941), scope: 'prov', given_at: '2026-01-01', recorded_by: av, ...SAMTYCKE });
  const andra = (sats: string): Promise<unknown> => studio.query(`UPDATE studio.person_consents SET ${sats}`);
  await samtycke();
  await andra("withdrawn_at = '2026-01-02T00:00:00Z'");
  for (const sats of ['withdrawn_at = NULL', "withdrawn_at = '2026-01-03'"]) await assert.rejects(andra(sats), nekas('consent_withdrawn_is_final'), sats);
  await samtycke();
  const { rows } = await studio.query('SELECT withdrawn_at FROM studio.person_consents ORDER BY withdrawn_at');
  assert.deepEqual(rows, [{ withdrawn_at: new Date('2026-01-02T00:00:00Z') }, { withdrawn_at: null }]);
});

test('en begärd radering av en fil tas aldrig tillbaka', async (t) => {
  const { pool, som } = await medFixtur(t);
  const nekad = nekas('asset_deletion_is_final');
  for (const [nr, roll] of (['studio', 'dealerworker'] as const).entries()) {
    await fil(pool, 991 + nr);
    const andra = (sats: string): Promise<unknown> => som(roll).query(`UPDATE studio.assets SET ${sats} WHERE id = $1`, [nyttId(991 + nr)]);
    await andra("delete_requested_at = '2026-01-02'");
    for (const sats of ['delete_requested_at = NULL', "delete_requested_at = '2026-01-03'"]) await assert.rejects(andra(sats), nekad, `${roll}: ${sats}`);
    // En avbruten radering återupptas: begäran står kvar tills filen är borta.
    await andra("deleted_at = '2026-01-04'");
    for (const sats of ['deleted_at = NULL', 'delete_requested_at = NULL, deleted_at = NULL', "deleted_at = '2026-01-05'"]) {
      await assert.rejects(andra(sats), nekad, `${roll}: ${sats}`);
    }
  }
});

test('en raderad person har en tidpunkt, och en granskning har en granskare', async (t) => {
  const { pool } = await medFixtur(t);
  await person(pool);
  const andra = (sats: string): Promise<unknown> => pool.query(`UPDATE studio.persons SET ${sats}`);
  await andra("status = 'erasing'");
  await assert.rejects(andra("status = 'erased'"), nekas('persons_erased_at_when_erased'));
  await assert.rejects(andra('erased_at = now()'), nekas('persons_erased_at_when_erased'));
  await andra("status = 'erased', erased_at = now()");

  const granska = (sats: string): Promise<unknown> => pool.query(`UPDATE studio.dealer_versions SET ${sats}`);
  await granska("review = 'pending', reviewed_by = NULL, reviewed_at = NULL");
  await assert.rejects(granska("review = 'approved'"), nekas('dealer_versions_reviewer'));
  await granska(`review = 'approved', reviewed_by = '${av}', reviewed_at = now()`);
  await assert.rejects(granska('scene_height_mm = scene_height_mm + 1'), nekas('append_only'), 'Dockan själv är fast.');
});
