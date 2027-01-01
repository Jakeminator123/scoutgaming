// Dockbyggena i schema/070-dockbyggen.sql: tabellernas regler, byggets person och raderingen, i PGlite. Rollerna provas i
// roller-matris.test.ts och roller-nekas.test.ts, delade filer i filslag.test.ts, en person som raderas i schema-person.test.ts,
// och slagen och valet i tjanster/dealerworker/jobb/dockbyggen.test.ts.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Fragare, Rad } from '../typer.ts';
import { nekas } from './hjalp-bestallning.ts';
import { kopiera, laggIn } from './hjalp-film.ts';
import { A, B, bild, borjaRadera, laggInPersoner, nyFil, radera, skillnad, taBortFilerna } from './hjalp-person.ts';

const av = ID.konton.scout;
const FAST = nekas('append_only');
const FEL_FIL = nekas('file_person_follows_dealer');
const PAKETETS = nekas('file_has_one_person');
const INTE_PRIVAT = nekas('doll_build_files_private');
const FEL_PERSON = nekas('build_person_follows_dealer');
const ETT_OPPET = nekas('doll_builds_one_open', '23505');
const ETT_VAL = nekas('doll_build_files_one_chosen', '23505');
const INTE_VALD: Rad = { chosen_at: null, chosen_by: null };
const VALD: Rad = { chosen_at: '2026-01-01T00:00:00Z', chosen_by: av };

interface Agare {
  dealer: string;
  bygge: string;
}
const MED_A: Agare = { dealer: A.dealer, bygge: A.dockbygge };

/** Person A och B med var sitt stängt bygge. Nya rader och filer får nummer från 401 i person A:s serie. */
async function medPersoner(t: TestContext) {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  await laggInPersoner(pool);
  let nr = 400;
  const nasta = (): string => A.id((nr += 1));
  const fil = async (person_id: string | null, andrat: Rad = {}): Promise<string> => {
    const id = nasta();
    await nyFil(pool, id, 'personer', person_id, andrat);
    return id;
  };
  /** Person A:s bygge en gång till, med några värden utbytta. Det är stängt om inget annat sägs. */
  const bygge = async (andrat: Rad = {}): Promise<string> => {
    const id = nasta();
    await kopiera(pool, 'studio.doll_builds', `r.id = '${A.dockbygge}'`, { id, ...andrat });
    return id;
  };
  /** Den köpta vyn en gång till hos ägaren, med en egen fil om inget annat sägs. */
  const byggfil = async (andrat: Rad = {}, { dealer, bygge: build_id }: Agare = MED_A): Promise<string> => {
    const id = nasta();
    await kopiera(pool, 'studio.doll_build_files', `r.id = '${A.byggrad.vy}'`, {
      id, build_id, dealer_id: dealer, ...('asset_id' in andrat ? {} : { asset_id: await fil(A.person) }), ...andrat,
    });
    return id;
  };
  /** En docka till med ett eget bygge. */
  const nyAgare = async (person: string | null = null): Promise<Agare> => {
    const dealer = nasta();
    await laggIn(pool, 'studio.dealers', { id: dealer, kind: 'docka', slug: `dealer-${nr}`, label: 'Ny', person_id: person });
    return { dealer, bygge: await bygge({ dealer_id: dealer, person_id: person, source: 'surface' }) };
  };
  return { pool, som, fil, bygge, byggfil, nyAgare };
}
const las = async (fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await fragare.query(sql, varden)).rows;
const andra = (fragare: Fragare, tabell: string, id: string, rad: Rad): Promise<unknown> =>
  fragare.query(`UPDATE studio.${tabell} SET ${Object.keys(rad).map((falt, nr) => `${falt} = $${nr + 2}`).join(', ')} WHERE id = $1`, [id, ...Object.values(rad)]);
const knyt = (fragare: Fragare, dealer: string): Promise<unknown> => andra(fragare, 'dealers', dealer, { person_id: A.person });

// Tabellerna ------------------------------------------------------------------------------------------------------

test('varje regel i tabellerna nekar för sig, och gränsvärdena går bra', async (t) => {
  const { bygge, byggfil, nyAgare } = await medPersoner(t);
  const lang = 'x'.repeat(41);
  const UTANFOR = [
    ['doll_builds', bygge, [['dealer_kind', 'film'], ['source', 'annan'], ['hand_profile', ''], ['hand_profile', 'Stor'], ['hand_profile', lang]]],
    ['doll_build_files', byggfil, [['kind', ''], ['kind', 'En Vy'], ['kind', lang], ['view', ''], ['view', 'Från sidan'], ['view', lang]]],
  ] as const;
  for (const [tabell, skriv, falten] of UTANFOR) {
    for (const [falt, varde] of falten) await assert.rejects(skriv({ [falt]: varde }), nekas(`${tabell}_${falt}_check`), `${tabell}.${falt} ${varde.slice(0, 12)}`);
  }
  const [annan, utan] = [await nyAgare(A.person), await nyAgare()];
  const helt = nekas('doll_build_files_chosen_whole');
  const REGLER = [
    ['en filmdealer', () => bygge({ dealer_id: A.filmdealer }), nekas('doll_builds_dealer', '23503')],
    ['en rigg som inte finns', () => bygge({ rig_id: A.id(999) }), nekas('doll_builds_rig_id_fkey', '23503')],
    ['personens underlag utan person', () => bygge({ dealer_id: utan.dealer, person_id: null }), nekas('doll_builds_inputs_has_person')],
    ['samma fil i samma bygge', () => byggfil({ asset_id: A.fil.byggvy, kind: 'yta', view: null }), nekas('doll_build_files_one_row', '23505')],
    // Båda dockorna är person A, så det är nyckeln som nekar.
    ['en fil hos fel dealer', () => byggfil({ dealer_id: annan.dealer }), nekas('doll_build_files_build', '23503')],
    ['ett jobb som inte finns', () => byggfil({ job_id: A.id(999) }), nekas('doll_build_files_job_id_fkey', '23503')],
    ['vald utan vem', () => byggfil({ ...VALD, chosen_by: null }), helt],
    ['vald utan tid', () => byggfil({ ...VALD, chosen_at: null }), helt],
  ] satisfies [string, () => Promise<unknown>, unknown][];
  for (const [vad, skriv, fel] of REGLER) await assert.rejects(skriv(), fel!, vad);
  for (const column of ['source', 'rig_id', 'hand_profile', 'created_by']) await assert.rejects(bygge({ [column]: null }), { code: '23502', column });
  for (const column of ['kind', 'asset_id']) await assert.rejects(byggfil({ [column]: null }), { code: '23502', column });

  for (const kod of ['x', 'x'.repeat(40)]) {
    await bygge({ hand_profile: kod });
    await byggfil({ kind: kod, view: kod });
  }
  await byggfil({ view: '3-4' });
  // Samma fil i två av dealerns byggen går bra.
  await byggfil({ asset_id: A.fil.byggvy }, { dealer: A.dealer, bygge: await bygge() });
});

test('en docka har ett öppet bygge åt gången, och bara stängningen går att fylla, en gång', async (t) => {
  const { pool, bygge } = await medPersoner(t);
  const oppet = await bygge({ closed_at: null });
  await assert.rejects(bygge({ closed_at: null }), ETT_OPPET);
  await bygge();
  await bygge({ closed_at: null, dealer_id: B.dealer, person_id: B.person });

  const raden = async (): Promise<Rad> => (await las(pool, 'SELECT * FROM studio.doll_builds WHERE id = $1', [oppet]))[0]!;
  const fore = await raden();
  const STANGT: Rad = { closed_at: '2026-01-01T00:00:00Z' };
  const annat: Rad = {
    id: A.id(999), dealer_id: B.dealer, dealer_kind: 'film', person_id: null, source: 'surface', rig_id: A.id(999), hand_profile: 'annan', created_by: ID.konton.aAdmin,
    created_at: '2026-01-01',
  };
  assert.deepEqual([...Object.keys(annat), ...Object.keys(STANGT)].sort(), Object.keys(fore).sort(), 'Varje kolumn i tabellen prövas.');
  for (const [falt, varde] of Object.entries(annat)) {
    await assert.rejects(andra(pool, 'doll_builds', oppet, { [falt]: varde }), FAST, falt);
    await assert.rejects(andra(pool, 'doll_builds', oppet, { ...STANGT, [falt]: varde }), FAST, `${falt} ihop med stängningen`);
  }
  assert.deepEqual(await raden(), fore);

  await andra(pool, 'doll_builds', oppet, STANGT);
  for (const closed_at of ['2026-01-02', null]) await assert.rejects(andra(pool, 'doll_builds', oppet, { closed_at }), nekas('doll_build_close_is_final'), String(closed_at));
  await assert.rejects(pool.query('DELETE FROM studio.doll_builds WHERE id = $1', [oppet]), FAST);
  await assert.rejects(pool.query('TRUNCATE studio.doll_builds CASCADE'), FAST);
  assert.deepEqual(await raden(), { ...fore, closed_at: new Date(String(STANGT['closed_at'])) });
  await bygge({ closed_at: null });
});

test('bara valet går att ändra på en fil, och det är ett per bygge, slag och vinkel, också utan vinkel', async (t) => {
  const { pool, fil, bygge, byggfil } = await medPersoner(t);
  const id = A.byggrad.vy;
  const raden = async (): Promise<Rad> => (await las(pool, 'SELECT * FROM studio.doll_build_files WHERE id = $1', [id]))[0]!;
  const fore = await raden();
  const annat: Rad = {
    id: A.id(999), build_id: B.dockbygge, dealer_id: B.dealer, kind: 'yta', view: 'bak', asset_id: await fil(A.person), job_id: A.jobb.bygge, created_at: '2026-01-01',
  };
  assert.deepEqual([...Object.keys(annat), ...Object.keys(VALD)].sort(), Object.keys(fore).sort(), 'Varje kolumn i tabellen prövas.');
  for (const [falt, varde] of Object.entries(annat)) {
    await assert.rejects(andra(pool, 'doll_build_files', id, { [falt]: varde }), FAST, falt);
    await assert.rejects(andra(pool, 'doll_build_files', id, { ...VALD, [falt]: varde }), FAST, `${falt} ihop med valet`);
  }
  await assert.rejects(pool.query('DELETE FROM studio.doll_build_files WHERE id = $1', [id]), FAST);
  await assert.rejects(pool.query('TRUNCATE studio.doll_build_files'), FAST);
  assert.deepEqual(await raden(), fore);

  const annatBygge = { dealer: A.dealer, bygge: await bygge() };
  for (const [kind, view] of [['vy', 'fram'], ['yta', null]] as const) {
    const [ett, tva] = [await byggfil({ kind, view }), await byggfil({ kind, view })];
    await andra(pool, 'doll_build_files', ett, VALD);
    await assert.rejects(andra(pool, 'doll_build_files', tva, VALD), ETT_VAL, `${kind}: ett val till`);
    await assert.rejects(byggfil({ kind, view, ...VALD }), ETT_VAL, `${kind}: en ny rad som är vald`);
    // En annan vinkel, ett annat slag och ett annat bygge har sitt eget val.
    await byggfil({ kind, view: 'bak', ...VALD });
    await byggfil({ kind: `${kind}-2`, view, ...VALD });
    await byggfil({ kind, view, ...VALD }, annatBygge);
    // Valet går att flytta, och att flytta tillbaka.
    for (const [fran, till] of [[ett, tva], [tva, ett]] as const) {
      await andra(pool, 'doll_build_files', fran, INTE_VALD);
      await andra(pool, 'doll_build_files', till, VALD);
    }
  }
});

// Personen --------------------------------------------------------------------------------------------------------

test('byggets person är dealerns, också när dealern saknar en', async (t) => {
  const { bygge, nyAgare } = await medPersoner(t);
  const utan = await nyAgare();
  for (const source of ['surface', 'inputs']) {
    await assert.rejects(bygge({ source, person_id: null }), FEL_PERSON, `${source}: glömd person`);
    await assert.rejects(bygge({ source, person_id: B.person }), FEL_PERSON, `${source}: fel person`);
    await assert.rejects(bygge({ source, dealer_id: utan.dealer }), FEL_PERSON, `${source}: dealern saknar person`);
    await bygge({ source });
  }
  await bygge({ source: 'surface', dealer_id: utan.dealer, person_id: null });
});

test('varje fil ligger i det privata lagret och bär dealerns person, också när dealern saknar en', async (t) => {
  const { fil, byggfil, nyAgare } = await medPersoner(t);
  const utan = await nyAgare();
  // Slaget personer går aldrig att lägga i det publika lagret, så en publik fil är av ett annat slag.
  for (const agare of [MED_A, utan]) await assert.rejects(byggfil({ asset_id: await fil(null, { kind: 'dockor', store: 'public' }) }, agare), INTE_PRIVAT, 'publik');
  await assert.rejects(byggfil({ asset_id: await fil(B.person) }), FEL_FIL, 'fel person');
  await assert.rejects(byggfil({ asset_id: await fil(null) }), FEL_FIL, 'glömd person');
  await assert.rejects(byggfil({ asset_id: await fil(A.person) }, utan), FEL_FIL, 'dealern saknar person');
  await byggfil({ asset_id: await fil(A.person) });
  await byggfil({ asset_id: await fil(null) }, utan);
});

test('en docka vars bygge har en fil ur paketets rörelser får ingen person, vilken rad som än skrevs först', async (t) => {
  const { pool, fil, byggfil, nyAgare } = await medPersoner(t);
  let version = 1;
  for (const del of ['asset_id', 'reference_asset_id']) {
    for (const forst of ['bygget', 'paketet']) {
      const [agare, delad] = [await nyAgare(), await fil(null)];
      const steg = [
        () => byggfil({ asset_id: delad }, agare),
        () => kopiera(pool, 'studio.motion_versions', "r.version = 1 AND r.motion_id = (SELECT m.id FROM studio.motions m WHERE m.slug = 'vila')", { version: (version += 1), [del]: delad }),
      ];
      for (const gor of forst === 'bygget' ? steg : steg.toReversed()) await gor();
      await assert.rejects(knyt(pool, agare.dealer), PAKETETS, `${del}, ${forst} först`);
    }
  }
});

test('köpt vy, yta och mätning stoppar raderingen en i taget tills de är borta, också omärkta, och grannens är orörda', async (t) => {
  const { pool, som, fil, byggfil, nyAgare } = await medPersoner(t);
  // En docka som fick sin person efter bygget. Varken bygget eller filerna bär personen.
  const sen = await nyAgare();
  const omarkta: string[] = [];
  for (const [kind, view] of [['vy', 'fram'], ['yta', null], ['matning', null]] as const) {
    const asset_id = await fil(null);
    await byggfil({ kind, view, asset_id }, sen);
    omarkta.push(asset_id);
  }
  await knyt(pool, sen.dealer);
  // Läst ur tabellerna, inte ur vyn.
  const filerna = (person: string): Promise<Rad[]> => las(pool, `SELECT f.asset_id AS id, f.kind, a.person_id AS mark, a.deleted_at IS NOT NULL AS borta
    FROM studio.doll_build_files f JOIN studio.dealers d ON d.id = f.dealer_id JOIN studio.assets a ON a.id = f.asset_id WHERE d.person_id = $1 ORDER BY 1`, [person]);
  const mina = await filerna(A.person);
  assert.deepEqual(mina.filter(({ mark }) => mark === null).map(({ id }) => id), omarkta.toSorted());
  assert.deepEqual(mina.map(({ kind }) => kind).sort(), ['matning', 'matning', 'vy', 'vy', 'yta', 'yta']);

  const worker = som('dealerworker');
  await borjaRadera(pool, A);
  await radera(worker, A);
  await taBortFilerna(pool, A, ['byggvy', 'byggyta', 'matning']);
  const byggena = async (): Promise<Rad[][]> => [await las(pool, 'SELECT * FROM studio.doll_builds ORDER BY id'), await las(pool, 'SELECT * FROM studio.doll_build_files ORDER BY id')];
  const [rader, grannens] = [await byggena(), await filerna(B.person)];
  for (const [nr, { id }] of mina.entries()) {
    const { done, files_left } = await radera(worker, A);
    assert.deepEqual({ done, files_left }, { done: false, files_left: mina.length - nr });
    await pool.query('UPDATE studio.assets SET delete_requested_at = now(), deleted_at = now() WHERE id = $1', [id]);
  }
  assert.equal((await radera(worker, A)).done, true);
  assert.deepEqual(await filerna(A.person), mina.map((rad) => ({ ...rad, borta: true })), 'Varje fil som ett bygge pekar på är borta.');
  assert.deepEqual(await filerna(B.person), grannens);
  assert.deepEqual(grannens.map(({ borta }) => borta), [false, false, false]);
  assert.deepEqual(await byggena(), rader, 'Raderna bär bara koder och ligger kvar.');
});

// Installationen --------------------------------------------------------------------------------------------------

test('filen går in i en databas med rader, ändrar ingen av dem, och vyn svarar som förut', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  const { mal } = await planera(migrator);
  const filer = await lasSchemafiler();
  const kor = (dessa: typeof filer) => installera(migrator, { mal, bekrafta: true, commit: '0'.repeat(40), filer: dessa });
  // Filerna till och med 069 sparas var för sig. Rättigheterna i dag nämner byggena och läggs när alla är inne.
  await assert.rejects(kor(filer.filter(({ version }) => version < 70)), /Rättigheterna föll \(42P01\): relation "studio\.doll_build/);
  await laggInFixtur(pool);
  await laggInPersoner(pool, { byggen: false });
  const vyn = (): Promise<Rad[]> => las(pool, 'SELECT * FROM studio.dealer_files ORDER BY dealer_id, part, asset_id');
  const [fore, filerna] = [await bild(pool), await vyn()];
  assert.ok(fore.has('ops.schema_migrations 69') && !fore.has('ops.schema_migrations 70'));
  assert.ok(filerna.length >= 40);

  await kor(filer);
  const nya = filer.filter(({ version }) => version >= 70).map(({ version }) => [`ops.schema_migrations ${version}`, 'ny']);
  assert.deepEqual(skillnad(fore, await bild(pool)), Object.fromEntries(nya));
  assert.deepEqual(await vyn(), filerna);
});
