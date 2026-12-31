// Ankarbilderna i schema/065-ankarbilder.sql: tabellens regler och personens gräns, i PGlite. Rollerna provas i
// roller-matris.test.ts och roller-nekas.test.ts, delade filer i filslag.test.ts och molnets ordning i raderingslista.test.ts.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Fragare, Rad } from '../typer.ts';
import { nekas } from './hjalp-bestallning.ts';
import { kopiera, laggIn } from './hjalp-film.ts';
import { A, B, iTransaktion, laggInPersoner, nyFil, type Person } from './hjalp-person.ts';

const av = ID.konton.scout;
const FAST = nekas('append_only');
const FEL_FIL = nekas('file_person_follows_dealer');
const FEL_KOPIA = nekas('motion_copy_follows_dealer');
const PAKETETS = nekas('file_has_one_person');
const FILERNA = ['dock_asset_id', 'image_asset_id'] as const;
const GRANSKAD: Rad = { review: 'approved', reviewed_by: av, reviewed_at: '2026-01-01T00:00:00Z' };

/** Person A och B med var sin ankarbild. Nya rader och filer får nummer från 401 i person A:s serie. */
async function medPersoner(t: TestContext) {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  await laggInPersoner(pool);
  let nr = 400;
  const nasta = (): string => A.id((nr += 1));
  /** Person A:s ankarbild en gång till, med några värden utbytta. */
  const bild = (andrat: Rad = {}): Promise<unknown> => kopiera(pool, 'studio.film_anchor_images', `r.id = '${A.ankarbild}'`, { id: nasta(), ...andrat });
  const fil = async (person_id: string | null, andrat: Rad = {}): Promise<string> => {
    const id = nasta();
    await nyFil(pool, id, 'filmklipp', person_id, andrat);
    return id;
  };
  const dealer = async (kind: 'docka' | 'film'): Promise<string> => {
    const id = nasta();
    await laggIn(pool, 'studio.dealers', { id, kind, slug: `dealer-${nr}`, label: 'Utan person' });
    return id;
  };
  /** Två omärkta filer, som en dealer utan person ska ha. */
  const omarkta = async (): Promise<Rad> => ({ dock_asset_id: await fil(null), image_asset_id: await fil(null) });
  return { pool, nasta, bild, fil, dealer, omarkta };
}
const las = async (fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await fragare.query(sql, varden)).rows;
const knyt = (fragare: Fragare, dealer: string, p: Person): Promise<unknown> =>
  fragare.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [p.person, dealer]);

// Tabellen --------------------------------------------------------------------------------------------------------

test('varje regel nekar för sig, och gränsvärdena och ett tomt mål går bra', async (t) => {
  const { bild } = await medPersoner(t);
  const UTANFOR: readonly (readonly [string, unknown])[] = [
    ['anchor', ''], ['anchor', 'x'.repeat(41)], ['anchor_version', ''], ['anchor_version', 'x'.repeat(101)], ['seat', 0], ['seat', 8],
    ['hand', 0], ['hand', 5], ['card', 0], ['direction', 'upp'], ['camera', ''], ['camera', 'x'.repeat(41)], ['table_shape', ''],
    ['table_shape', 'x'.repeat(41)], ['light', ''], ['light', 'x'.repeat(41)], ['motion_frame', -1], ['dealer_kind', 'docka'],
  ];
  for (const [falt, varde] of UTANFOR) {
    await assert.rejects(bild({ [falt]: varde }), nekas(`film_anchor_images_${falt}_check`), `${falt} ${String(varde).slice(0, 9)}`);
  }
  const granskare = nekas('film_anchor_images_reviewer');
  const REGLER = [
    ['samma fil två gånger', { image_asset_id: A.fil.dockruta }, nekas('film_anchor_images_two_files')],
    ['en docka som dealer', { dealer_id: A.dealer }, nekas('film_anchor_images_dealer', '23503')],
    ['en rörelseversion som inte finns', { motion_version: 9 }, nekas('film_anchor_images_motion_version', '23503')],
    ['ett jobb som inte finns', { job_id: A.id(999) }, nekas('film_anchor_images_job_id_fkey', '23503')],
    ['en granskning som inte finns', { ...GRANSKAD, review: 'kanske' }, nekas('film_anchor_images_review_check')],
    ['godkänd utan granskare', { ...GRANSKAD, reviewed_by: null }, granskare],
    ['underkänd utan tid', { ...GRANSKAD, review: 'rejected', reviewed_at: null }, granskare],
    ['ogranskad med granskare', { ...GRANSKAD, review: 'pending' }, granskare],
  ] satisfies [string, Rad, unknown][];
  for (const [vad, andrat, fel] of REGLER) await assert.rejects(bild(andrat), fel!, vad);
  for (const column of ['motion_id', 'motion_version', 'motion_frame', ...FILERNA, 'job_id']) await assert.rejects(bild({ [column]: null }), { code: '23502', column });

  await bild({ seat: null, hand: null, card: null, direction: null, motion_frame: 0 });
  await bild({
    anchor: 'x'.repeat(40), anchor_version: 'x'.repeat(100), seat: 7, hand: 4, card: 60, direction: 'in', camera: 'x'.repeat(40), table_shape: 'x'.repeat(40),
    light: 'x'.repeat(40), ...GRANSKAD,
  });
});

test('bara granskningen går att ändra, och raden går inte att ta bort', async (t) => {
  const { pool, omarkta } = await medPersoner(t);
  const andra = (rad: Rad): Promise<unknown> => pool.query(
    `UPDATE studio.film_anchor_images SET ${Object.keys(rad).map((falt, nr) => `${falt} = $${nr + 2}`).join(', ')} WHERE id = $1`, [A.ankarbild, ...Object.values(rad)]);
  const raden = async (): Promise<Rad> => (await las(pool, 'SELECT * FROM studio.film_anchor_images WHERE id = $1', [A.ankarbild]))[0]!;
  const fore = await raden();
  const annat: Rad = {
    id: A.id(999), dealer_id: B.filmdealer, dealer_kind: 'docka', anchor: 'A1', anchor_version: 'ankare-2', seat: 2, hand: 2, card: 2, direction: 'ut',
    camera: 'kamera-2', table_shape: 'annan', light: 'ljus-2', motion_id: A.rorelse, motion_version: 2, motion_frame: 13, ...(await omarkta()),
    job_id: B.jobb.bygge, created_at: '2026-01-01',
  };
  assert.deepEqual([...Object.keys(annat), ...Object.keys(GRANSKAD)].sort(), Object.keys(fore).sort(), 'Varje kolumn i tabellen prövas.');
  for (const [falt, varde] of Object.entries(annat)) {
    await assert.rejects(andra({ [falt]: varde }), FAST, falt);
    await assert.rejects(andra({ ...GRANSKAD, [falt]: varde }), FAST, `${falt} ihop med granskningen`);
  }
  await assert.rejects(pool.query('DELETE FROM studio.film_anchor_images WHERE id = $1', [A.ankarbild]), FAST);
  assert.deepEqual(await raden(), fore);
  await andra(GRANSKAD);
  assert.deepEqual(await raden(), { ...fore, ...GRANSKAD, reviewed_at: new Date(String(GRANSKAD['reviewed_at'])) });
});

// Filerna ---------------------------------------------------------------------------------------------------------

test('båda filerna ligger i det privata lagret, med eller utan person', async (t) => {
  const { bild, fil, dealer, omarkta } = await medPersoner(t);
  const utan = { dealer_id: await dealer('film'), ...(await omarkta()) };
  for (const kolumn of FILERNA) {
    const publik = await fil(null, { store: 'public' });
    await assert.rejects(bild({ [kolumn]: publik }), nekas('film_anchor_images_private'), kolumn);
    await assert.rejects(bild({ ...utan, [kolumn]: publik }), nekas('film_anchor_images_private'), `${kolumn}: dealern saknar person`);
  }
  await bild(utan);
});

test('båda filerna bär dealerns person, också när dealern saknar en', async (t) => {
  const { bild, fil, dealer, omarkta } = await medPersoner(t);
  const utan = { dealer_id: await dealer('film'), ...(await omarkta()) };
  for (const kolumn of FILERNA) {
    await assert.rejects(bild({ [kolumn]: await fil(B.person) }), FEL_FIL, `${kolumn}: fel person`);
    await assert.rejects(bild({ [kolumn]: await fil(null) }), FEL_FIL, `${kolumn}: glömd person`);
    await assert.rejects(bild({ ...utan, [kolumn]: await fil(A.person) }), FEL_FIL, `${kolumn}: dealern saknar person`);
    await bild({ [kolumn]: await fil(A.person) });
  }
});

// Dealern får sin person ------------------------------------------------------------------------------------------

test('en filmdealer vars ankarbild har en fil ur paketets rörelser får ingen person, vilken rad som än skrevs först', async (t) => {
  const { pool, bild, dealer, omarkta } = await medPersoner(t);
  let version = 1;
  for (const kolumn of FILERNA) {
    for (const del of ['asset_id', 'reference_asset_id']) {
      for (const forst of ['ankarbilden', 'paketet']) {
        const [dealer_id, filer] = [await dealer('film'), await omarkta()];
        const steg = [
          () => bild({ dealer_id, ...filer }),
          () => kopiera(pool, 'studio.motion_versions', "r.version = 1 AND r.motion_id = (SELECT m.id FROM studio.motions m WHERE m.slug = 'vila')",
            { version: (version += 1), [del]: filer[kolumn] }),
        ];
        for (const gor of forst === 'ankarbilden' ? steg : steg.toReversed()) await gor();
        await assert.rejects(knyt(pool, dealer_id, A), PAKETETS, `${kolumn} som ${del}, ${forst} först`);
      }
    }
  }
  // Utan paketets fil går det, så det är den som hindrar. De omärkta filerna är sedan personens.
  const [dealer_id, filer] = [await dealer('film'), await omarkta()];
  await bild({ dealer_id, ...filer });
  await knyt(pool, dealer_id, A);
  const personens = await las(pool, 'SELECT asset_id FROM studio.person_files WHERE person_id = $1 AND asset_id = ANY ($2::uuid[]) ORDER BY 1', [A.person, Object.values(filer)]);
  assert.deepEqual(personens.map(({ asset_id }) => asset_id), Object.values(filer).sort());
});

test('en ankarbild som är gjord ur en dealers rörelse hör till en dealer med samma person', async (t) => {
  const { pool, nasta, bild, fil, dealer, omarkta } = await medPersoner(t);
  /** En docka utan person med en egen rörelse, och en filmdealer utan person med en ankarbild ur den. */
  const par = async (): Promise<{ docka: string; film: string }> => {
    const [docka, film, motion_id] = [await dealer('docka'), await dealer('film'), nasta()];
    await laggIn(pool, 'studio.motions', { id: motion_id, slug: `egen-${motion_id}`, label: 'Egen', action: 'vinka', dealer_id: docka });
    await kopiera(pool, 'studio.motion_versions', "r.version = 1 AND r.motion_id = (SELECT m.id FROM studio.motions m WHERE m.slug = 'vila')", { motion_id, asset_id: await fil(null) });
    await bild({ dealer_id: film, motion_id, ...(await omarkta()) });
    return { docka, film };
  };
  const personer = async ({ docka, film }: { docka: string; film: string }): Promise<unknown[]> =>
    (await las(pool, 'SELECT person_id FROM studio.dealers WHERE id IN ($1, $2)', [docka, film])).map(({ person_id }) => person_id);

  // Ensam hade dockans person raderats med ankarbilden kvar hos den andra.
  const ett = await par();
  await assert.rejects(knyt(pool, ett.docka, A), FEL_KOPIA);
  await assert.rejects(iTransaktion(pool, async (tx) => {
    await knyt(tx, ett.docka, A);
    await knyt(tx, ett.film, B);
  }), FEL_KOPIA, 'två olika personer');
  assert.deepEqual(await personer(ett), [null, null]);
  // I samma transaktion är ordningen fri: dockan får sin person först.
  await iTransaktion(pool, async (tx) => {
    await knyt(tx, ett.docka, A);
    await knyt(tx, ett.film, A);
  });
  assert.deepEqual(await personer(ett), [A.person, A.person]);

  // En ny ankarbild ur en persons rörelse.
  const utan = { dealer_id: await dealer('film'), ...(await omarkta()) };
  await assert.rejects(bild({ ...utan, motion_id: A.rorelse }), FEL_KOPIA, 'dealern saknar person');
  await assert.rejects(bild({ motion_id: B.rorelse }), FEL_KOPIA, 'en annan person');
  await bild({ motion_id: A.rorelse });
});
