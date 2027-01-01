// Tagningarna i schema/069-tagningar.sql: tabellernas regler, vakten mellan underlag och film, och personens gräns, i PGlite.
// Rollerna provas i roller-matris.test.ts och roller-nekas.test.ts, delade filer i filslag.test.ts, en person som raderas i
// schema-person.test.ts och snittens form i innehall/filmklipp.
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
const UNDERLAG = nekas('film_clip_files_apart');
const INTE_PRIVAT = nekas('film_take_files_private');
/** Varje kolumn med en fil. */
const FILERNA = [['film_takes', 'original_asset_id'], ['film_takes', 'processed_asset_id'], ['film_take_stills', 'asset_id']] as const;
type Filkolumn = (typeof FILERNA)[number];
const UTAN_PEKARE: Rad = { take_id: null, cut_version: null, cut_position: null };

interface Agare {
  dealer: string;
  /** En tagning att lägga stillbilder till. */
  tagning: string;
  person: string | null;
}
const MED_A: Agare = { dealer: A.filmdealer, tagning: A.tagning, person: A.person };

/** Person A och B med var sin tagning. Nya rader och filer får nummer från 401 i person A:s serie. */
async function medPersoner(t: TestContext) {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  await laggInPersoner(pool);
  let nr = 400;
  const nasta = (): string => A.id((nr += 1));
  const fil = async (person_id: string | null, andrat: Rad = {}): Promise<string> => {
    const id = nasta();
    await nyFil(pool, id, 'filmklipp', person_id, andrat);
    return id;
  };
  /** Person A:s rader en gång till, med några värden utbytta. Tagningen får ett eget original. */
  const tagning = async (andrat: Rad = {}): Promise<unknown> =>
    kopiera(pool, 'studio.film_takes', `r.id = '${A.tagning}'`, {
      id: nasta(), ...('original_asset_id' in andrat ? {} : { original_asset_id: await fil(A.person) }), ...andrat,
    });
  const stillbild = (andrat: Rad = {}): Promise<unknown> => kopiera(pool, 'studio.film_take_stills', `r.take_id = '${A.tagning}' AND r.frame = 10`, { frame: (nr += 1), ...andrat });
  const snitt = (andrat: Rad = {}): Promise<unknown> => kopiera(pool, 'studio.film_take_cuts', `r.take_id = '${A.tagning}' AND r.version = 1`, { version: (nr += 1), ...andrat });
  const klipp = (andrat: Rad = {}): Promise<unknown> => kopiera(pool, 'studio.film_clips', `r.id = '${A.klipp}'`, { id: nasta(), ...andrat });
  /** En filmdealer till med en egen tagning. Utan person är filerna omärkta. */
  const nyAgare = async (person: string | null = null): Promise<Agare> => {
    const ny = { dealer: nasta(), tagning: nasta(), person };
    await laggIn(pool, 'studio.dealers', { id: ny.dealer, kind: 'film', slug: `dealer-${nr}`, label: 'Ny', person_id: person });
    await tagning({ id: ny.tagning, dealer_id: ny.dealer, order_id: null, original_asset_id: await fil(person), processed_asset_id: null });
    return ny;
  };
  /** En ny tagning eller en ny stillbild hos ägaren, med filen i kolumnen. */
  const medFil = async ({ dealer, tagning: id, person }: Agare, [tabell, kolumn]: Filkolumn, asset: string): Promise<unknown> => {
    if (tabell === 'film_take_stills') return stillbild({ take_id: id, dealer_id: dealer, asset_id: asset });
    const original = kolumn === 'original_asset_id' ? asset : await fil(person);
    return tagning({ dealer_id: dealer, order_id: null, original_asset_id: original, processed_asset_id: null, [kolumn]: asset });
  };
  return { pool, som, nasta, fil, tagning, stillbild, snitt, klipp, nyAgare, medFil };
}
const las = async (fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await fragare.query(sql, varden)).rows;
const andra = (fragare: Fragare, tabell: string, urval: string, rad: Rad): Promise<unknown> =>
  fragare.query(`UPDATE studio.${tabell} SET ${Object.keys(rad).map((falt, nr) => `${falt} = $${nr + 1}`).join(', ')} WHERE ${urval}`, Object.values(rad));
const knyt = (fragare: Fragare, dealer: string): Promise<unknown> => fragare.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [A.person, dealer]);

// Tabellerna ------------------------------------------------------------------------------------------------------

test('varje regel i tabellerna nekar för sig, och gränsvärdena går bra', async (t) => {
  const { nasta, tagning, stillbild, snitt, nyAgare } = await medPersoner(t);
  const UTANFOR: readonly (readonly [string, unknown])[] = [
    ['dealer_kind', 'docka'], ['camera', ''], ['camera', 'x'.repeat(41)], ['table_shape', ''], ['table_shape', 'x'.repeat(41)], ['method', 'annan'],
    ['quality', 'bra'], ['frames', 0], ['fps', 0], ['width', 0], ['height', 0], ['cards', 'kanske'], ['measured', [1]], ['measured', { tal: '1'.repeat(65536) }],
  ];
  for (const [falt, varde] of UTANFOR) {
    await assert.rejects(tagning({ [falt]: varde }), nekas(`film_takes_${falt}_check`), `${falt} ${JSON.stringify(varde).slice(0, 12)}`);
  }
  const annan = await nyAgare(A.person);
  const [hel, kvalitet] = [nekas('film_takes_removed_whole'), nekas('film_takes_quality_of_method')];
  const REGLER = [
    ['samma film en gång till', () => tagning({ original_asset_id: A.fil.tagning }), nekas('film_takes_original', '23505')],
    ['dockans film är originalet', () => tagning({ original_asset_id: A.fil.bearbetad }), nekas('film_takes_two_files')],
    ['en docka som dealer', () => tagning({ dealer_id: A.dealer }), nekas('film_takes_dealer', '23503')],
    ['en beställning som inte finns', () => tagning({ order_id: A.id(999) }), nekas('film_takes_order_id_fkey', '23503')],
    ['en köpt film utan kvalitet', () => tagning({ method: 'genererad-dockfilm' }), kvalitet],
    ['en filmad med kvalitet', () => tagning({ quality: 'prov' }), kvalitet],
    ['borttagen utan vem', () => tagning({ removed_at: '2026-01-01' }), hel],
    ['borttagen utan tid', () => tagning({ removed_by: av }), hel],
    ['en ruta före filmen', () => stillbild({ frame: -1 }), nekas('film_take_stills_frame_check')],
    ['samma ruta en gång till', () => stillbild({ frame: 10 }), nekas('film_take_stills_pkey', '23505')],
    // Båda dealrarna är person A, så det är nyckeln som nekar.
    ['en stillbild hos fel dealer', () => stillbild({ dealer_id: annan.dealer }), nekas('film_take_stills_take', '23503')],
    ['ett snitt hos fel dealer', () => snitt({ dealer_id: annan.dealer }), nekas('film_take_cuts_take', '23503')],
    ['version noll', () => snitt({ version: 0 }), nekas('film_take_cuts_version_check')],
    ['samma version en gång till', () => snitt({ version: 1 }), nekas('film_take_cuts_pkey', '23505')],
    ['snitt som är en lista', () => snitt({ cuts: [] }), nekas('film_take_cuts_cuts_check')],
    ['för långa snitt', () => snitt({ cuts: { a: 'x'.repeat(199_992) } }), nekas('film_take_cuts_cuts_check')],
  ] satisfies [string, () => Promise<unknown>, unknown][];
  for (const [vad, skriv, fel] of REGLER) await assert.rejects(skriv(), fel!, vad);
  for (const column of ['original_asset_id', 'frames', 'fps', 'width', 'height', 'cards', 'created_by']) await assert.rejects(tagning({ [column]: null }), { code: '23502', column });
  await assert.rejects(stillbild({ asset_id: null }), { code: '23502', column: 'asset_id' });
  for (const column of ['cuts', 'created_by']) await assert.rejects(snitt({ [column]: null }), { code: '23502', column });

  await tagning({ id: nasta(), order_id: null, processed_asset_id: null, measured: null, frames: 1, fps: 1, width: 1, height: 1, cards: 'syns' });
  await tagning({ camera: 'x'.repeat(40), table_shape: 'x'.repeat(40), method: 'genererad-ankarbild', quality: 'slutlig' });
  await stillbild({ frame: 0 });
  await snitt({ cuts: { a: 'x'.repeat(199_991) } });
});

test('bara borttagningen går att fylla på en tagning, hel och en gång', async (t) => {
  const { pool, fil } = await medPersoner(t);
  const urval = `id = '${A.tagning}'`;
  const raden = async (): Promise<Rad> => (await las(pool, `SELECT * FROM studio.film_takes WHERE ${urval}`))[0]!;
  const fore = await raden();
  const BORTTAGEN: Rad = { removed_at: '2026-01-01T00:00:00Z', removed_by: av };
  const annat: Rad = {
    id: A.id(999), dealer_id: B.filmdealer, dealer_kind: 'docka', order_id: null, camera: 'kamera-2', table_shape: 'annan', method: 'filmad-person', quality: 'prov',
    original_asset_id: await fil(A.person), processed_asset_id: null, frames: 1, fps: 25, width: 1, height: 1, cards: 'syns', measured: null, created_by: ID.konton.aAdmin,
    created_at: '2026-01-01',
  };
  assert.deepEqual([...Object.keys(annat), ...Object.keys(BORTTAGEN)].sort(), Object.keys(fore).sort(), 'Varje kolumn i tabellen prövas.');
  for (const [falt, varde] of Object.entries(annat)) {
    await assert.rejects(andra(pool, 'film_takes', urval, { [falt]: varde }), FAST, falt);
    await assert.rejects(andra(pool, 'film_takes', urval, { ...BORTTAGEN, [falt]: varde }), FAST, `${falt} ihop med borttagningen`);
  }
  for (const [falt, varde] of Object.entries(BORTTAGEN)) await assert.rejects(andra(pool, 'film_takes', urval, { [falt]: varde }), nekas('film_takes_removed_whole'), falt);
  assert.deepEqual(await raden(), fore);

  await andra(pool, 'film_takes', urval, BORTTAGEN);
  const borttagen = { ...fore, removed_at: new Date(String(BORTTAGEN['removed_at'])), removed_by: av };
  for (const rad of [{ removed_at: '2026-01-02' }, { removed_by: ID.konton.aAdmin }, { removed_at: null, removed_by: null }]) {
    await assert.rejects(andra(pool, 'film_takes', urval, rad), nekas('film_take_removal_is_final'), JSON.stringify(rad));
  }
  await assert.rejects(pool.query(`DELETE FROM studio.film_takes WHERE ${urval}`), FAST);
  await assert.rejects(pool.query('TRUNCATE studio.film_takes CASCADE'), FAST);
  assert.deepEqual(await raden(), borttagen);
});

test('stillbilder och snitt är helt fasta', async (t) => {
  const { pool, fil } = await medPersoner(t);
  const TABELLER: Readonly<Record<string, Rad>> = {
    film_take_stills: { take_id: B.tagning, dealer_id: B.filmdealer, frame: 11, asset_id: await fil(A.person) },
    film_take_cuts: { take_id: B.tagning, dealer_id: B.filmdealer, version: 2, cuts: '{}', created_by: ID.konton.aAdmin, created_at: '2026-01-01' },
  };
  for (const [tabell, annat] of Object.entries(TABELLER)) {
    const raden = (): Promise<Rad[]> => las(pool, `SELECT * FROM studio.${tabell} ORDER BY take_id`);
    const fore = await raden();
    assert.deepEqual(Object.keys(annat).sort(), Object.keys(fore[0]!).sort(), `Varje kolumn i ${tabell} prövas.`);
    for (const [falt, varde] of Object.entries(annat)) await assert.rejects(andra(pool, tabell, `take_id = '${A.tagning}'`, { [falt]: varde }), FAST, `${tabell}.${falt}`);
    await assert.rejects(pool.query(`DELETE FROM studio.${tabell}`), FAST, tabell);
    await assert.rejects(pool.query(`TRUNCATE studio.${tabell} CASCADE`), FAST, tabell);
    assert.deepEqual(await raden(), fore);
  }
});

// Filerna ---------------------------------------------------------------------------------------------------------

test('originalet, dockans film och stillbilden blir aldrig ett klipps film eller kortspår, vilken rad som än skrevs först', async (t) => {
  const { fil, klipp, medFil } = await medPersoner(t);
  // Klippen här är inte kapade ur någon tagning, och ingen av de nya tagningarna har ett klipp.
  for (const plats of FILERNA) {
    for (const kolumn of ['film_asset_id', 'track_asset_id']) {
      const vad = `${plats.join('.')} som ${kolumn}`;
      const [forst, sist] = [await fil(A.person), await fil(A.person)];
      await medFil(MED_A, plats, forst);
      await assert.rejects(klipp({ ...UTAN_PEKARE, [kolumn]: forst }), UNDERLAG, `${vad}, tagningen först`);
      await klipp({ ...UTAN_PEKARE, [kolumn]: sist });
      await assert.rejects(medFil(MED_A, plats, sist), UNDERLAG, `${vad}, klippet först`);
    }
    // Som klippets underlag går samma fil bra, åt båda hållen.
    for (const kolumn of ['original_asset_id', 'reference_asset_id', 'processed_asset_id']) {
      const [forst, sist] = [await fil(A.person), await fil(A.person)];
      await medFil(MED_A, plats, forst);
      await klipp({ ...UTAN_PEKARE, [kolumn]: forst });
      await klipp({ ...UTAN_PEKARE, [kolumn]: sist });
      await medFil(MED_A, plats, sist);
    }
  }
});

test('varje fil ligger i det privata lagret och bär dealerns person, också när dealern saknar en', async (t) => {
  const { fil, nyAgare, medFil } = await medPersoner(t);
  const utan = await nyAgare();
  for (const plats of FILERNA) {
    const vad = plats.join('.');
    for (const agare of [MED_A, utan]) await assert.rejects(medFil(agare, plats, await fil(null, { store: 'public' })), INTE_PRIVAT, `${vad}: publik`);
    await assert.rejects(medFil(MED_A, plats, await fil(B.person)), FEL_FIL, `${vad}: fel person`);
    await assert.rejects(medFil(MED_A, plats, await fil(null)), FEL_FIL, `${vad}: glömd person`);
    await assert.rejects(medFil(utan, plats, await fil(A.person)), FEL_FIL, `${vad}: dealern saknar person`);
    await medFil(MED_A, plats, await fil(A.person));
    await medFil(utan, plats, await fil(null));
  }
});

// Klippets pekare -------------------------------------------------------------------------------------------------

test('klippets pekare är hel eller tom, fast, och går bara till ett snitt som finns hos samma dealer', async (t) => {
  const { pool, klipp, snitt, nyAgare } = await medPersoner(t);
  for (const tomma of [['take_id'], ['cut_version'], ['cut_position'], ['take_id', 'cut_version'], ['take_id', 'cut_position'], ['cut_version', 'cut_position']]) {
    await assert.rejects(klipp(Object.fromEntries(tomma.map((falt) => [falt, null]))), nekas('film_clips_cut_whole'), `utan ${tomma.join(' och ')}`);
  }
  await assert.rejects(klipp({ cut_position: 0 }), nekas('film_clips_cut_position_check'));

  const INGEN = nekas('film_clips_cut', '23503');
  await assert.rejects(klipp({ cut_version: 2 }), INGEN, 'en version som inte finns');
  await assert.rejects(klipp({ take_id: B.tagning }), INGEN, 'en annan persons tagning');
  // Samma person, men en annan av hennes dealrar.
  const annan = await nyAgare(A.person);
  await snitt({ take_id: annan.tagning, dealer_id: annan.dealer, version: 1 });
  await assert.rejects(klipp({ take_id: annan.tagning }), INGEN, 'en annan dealers tagning');
  await klipp({ take_id: annan.tagning, dealer_id: annan.dealer, order_id: null });
  await snitt({ version: 2 });
  await klipp({ cut_version: 2, cut_position: 150 });
  await klipp(UTAN_PEKARE);
  for (const rad of [UTAN_PEKARE, { cut_version: 2 }, { cut_position: 2 }]) await assert.rejects(andra(pool, 'film_clips', `id = '${A.klipp}'`, rad), FAST, JSON.stringify(rad));
});

// Dealern får sin person ------------------------------------------------------------------------------------------

test('en dealer vars tagning har en fil ur paketets rörelser får ingen person, vilken rad som än skrevs först', async (t) => {
  const { pool, fil, nyAgare, medFil } = await medPersoner(t);
  let version = 1;
  for (const plats of FILERNA) {
    for (const del of ['asset_id', 'reference_asset_id']) {
      for (const forst of ['tagningen', 'paketet']) {
        const [agare, delad] = [await nyAgare(), await fil(null)];
        const steg = [
          () => medFil(agare, plats, delad),
          () => kopiera(pool, 'studio.motion_versions', "r.version = 1 AND r.motion_id = (SELECT m.id FROM studio.motions m WHERE m.slug = 'vila')", { version: (version += 1), [del]: delad }),
        ];
        for (const gor of forst === 'tagningen' ? steg : steg.toReversed()) await gor();
        await assert.rejects(knyt(pool, agare.dealer), PAKETETS, `${plats.join('.')} som ${del}, ${forst} först`);
      }
    }
  }
});

test('omärkta filer i en okapad tagning blir personens, och stoppar raderingen tills de är borta', async (t) => {
  const { pool, som, fil, nyAgare, medFil } = await medPersoner(t);
  const agare = await nyAgare();
  for (const plats of FILERNA) await medFil(agare, plats, await fil(null));
  await knyt(pool, agare.dealer);
  const filerna = (await las(pool, `SELECT original_asset_id AS id FROM studio.film_takes WHERE dealer_id = $1
    UNION SELECT processed_asset_id FROM studio.film_takes WHERE dealer_id = $1 AND processed_asset_id IS NOT NULL
    UNION SELECT asset_id FROM studio.film_take_stills WHERE dealer_id = $1`, [agare.dealer])).map(({ id }) => id);
  // Tre tagningars original, en dockfilm och en stillbild.
  assert.equal(filerna.length, 5);
  assert.deepEqual(await las(pool, 'SELECT FROM studio.assets WHERE id = ANY ($1::uuid[]) AND person_id IS NOT NULL', [filerna]), [], 'Ingen av dem bär ett märke.');

  const worker = som('dealerworker');
  await borjaRadera(pool, A);
  await radera(worker, A);
  await taBortFilerna(pool, A);
  for (const [nr, id] of filerna.entries()) {
    const { done, files_left } = await radera(worker, A);
    assert.deepEqual({ done, files_left }, { done: false, files_left: filerna.length - nr });
    await pool.query('UPDATE studio.assets SET delete_requested_at = now(), deleted_at = now() WHERE id = $1', [id]);
  }
  assert.equal((await radera(worker, A)).done, true);
});

// Installationen --------------------------------------------------------------------------------------------------

test('filen går in i en databas med rader, och ändrar ingen av dem utom tre tomma kolumner', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  const { mal } = await planera(migrator);
  const filer = await lasSchemafiler();
  const kor = (dessa: typeof filer) => installera(migrator, { mal, bekrafta: true, commit: '0'.repeat(40), filer: dessa });
  // Filerna till och med 068 sparas var för sig. Rättigheterna i dag nämner tagningarna och det som kom efter, och läggs när alla är inne.
  await assert.rejects(kor(filer.filter(({ version }) => version < 69)), /Rättigheterna föll \(42P01\): relation "studio\.film_take/);
  await laggInFixtur(pool);
  await laggInPersoner(pool, { tagningar: false });
  const fore = await bild(pool);
  assert.ok(fore.has('ops.schema_migrations 68') && !fore.has('ops.schema_migrations 69'));

  await kor(filer);
  const klippen = await las(pool, 'SELECT id, take_id, cut_version, cut_position FROM studio.film_clips ORDER BY id');
  assert.ok(klippen.length >= 4);
  for (const { id, ...pekaren } of klippen) assert.deepEqual(pekaren, UTAN_PEKARE, String(id));
  const nya = filer.filter(({ version }) => version >= 69).map(({ version }) => [`ops.schema_migrations ${version}`, 'ny']);
  assert.deepEqual(skillnad(fore, await bild(pool)), {
    ...Object.fromEntries(nya), ...Object.fromEntries(klippen.map(({ id }) => [`studio.film_clips ${String(id)}`, 'cut_position cut_version take_id'])),
  });
});
