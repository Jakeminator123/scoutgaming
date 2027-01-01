// Bilden av en sparad scen: vilken version som får den, och att den aldrig hindrar en utläggning.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { type Fil, filsokvag, registreraFil } from '@scout/grund-filer';
import { ID, NU } from '@scout/prov-fixtur';
import { harStillbild, kravStillbildsplats, lasPublikScen, lasScenposter, sparaScenversion, stillbildsId } from '../lagring.ts';
import { DEALERN, medUtkast, nyDocka, SCEN, sparaUtkastet, VALEN } from './hjalp-utlagt.ts';
import { baraPublikt, FILMDEALER, laggIn, laggInFilm, nyttId, taBortFil } from './hjalp.ts';

/** Bilden som rutten hade sparat den för sparningen. */
async function nyBild(studio: Databaspool, revision: number, tecken: string, andrat: Partial<Fil> = {}): Promise<Fil> {
  const [id, sha256] = [stillbildsId(SCEN, revision), tecken.repeat(64)];
  const fil: Fil = {
    id, slag: 'scener', store: 'public', path: filsokvag(andrat.slag ?? 'scener', id, sha256, 'image/jpeg'), sha256, bytes: 1, contentType: 'image/jpeg', personId: null, ...andrat,
  };
  return transaktion(studio, (tx) => registreraFil(tx, fil));
}
/** Utfallet, versionen och bristerna. */
async function lagg(studio: Databaspool, revision: number): Promise<unknown[]> {
  const svar = await transaktion(studio, (tx) => sparaScenversion(tx, { sceneId: SCEN, expectedRevision: revision, skapadAv: ID.konton.scout, nu: NU }));
  assert.ok(svar.utfall === 'ny' || svar.utfall === 'oforandrad', svar.utfall);
  assert.deepEqual([svar.underlag.raderade, svar.underlag.privata], [[], []]);
  return [svar.utfall, svar.version];
}
const bilderna = async (pool: Databaspool): Promise<unknown[]> =>
  (await pool.query<{ bild: string | null }>('SELECT still_asset_id AS bild FROM studio.scene_versions WHERE scene_id = $1 ORDER BY version', [SCEN])).rows.map(({ bild }) => bild);
const bildISenaste = async (studio: Databaspool): Promise<unknown> => (await lasScenposter(studio, [SCEN]))[0]?.last?.bild;
const medPerson = async (pool: Databaspool): Promise<void> => {
  await laggIn(pool, 'studio.persons', { id: nyttId(2301), slug: 'provperson-a', label: 'Provperson A', created_by: ID.konton.scout });
  await pool.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [DEALERN, nyttId(2301)]);
};

test('en ny version får sparningens bild, och den gamla versionens står kvar', async (t) => {
  const { pool, webb, studio } = await medUtkast(t);
  const ett = await nyBild(studio, 1, 'a');
  assert.deepEqual(await lagg(studio, 1), ['ny', 1]);
  assert.equal(await bildISenaste(studio), ett.path);
  assert.equal((await lasPublikScen(webb, SCEN, 1, baraPublikt))?.stillbild, `/public/${ett.path}`);

  await sparaUtkastet(studio, 1, { ...VALEN, bord: 'vinrod' });
  const tva = await nyBild(studio, 2, 'b');
  assert.deepEqual(await lagg(studio, 2), ['ny', 2]);
  assert.deepEqual(await bilderna(pool), [ett.id, tva.id]);
  assert.notEqual(ett.id, tva.id);
  assert.equal(await bildISenaste(studio), tva.path);
  assert.equal((await lasPublikScen(webb, SCEN, 1, baraPublikt))?.stillbild, `/public/${ett.path}`);
});

test('samma innehåll ger ingen ny version, vare sig bilden kom till efteråt eller sparningen bara bytte namn', async (t) => {
  const { pool, studio } = await medUtkast(t);
  assert.deepEqual(await lagg(studio, 1), ['ny', 1]);
  await nyBild(studio, 1, 'a');
  assert.deepEqual(await lagg(studio, 1), ['oforandrad', 1]);
  assert.deepEqual(await bilderna(pool), [null], 'en låst version ändras aldrig');
  assert.equal(await bildISenaste(studio), null);

  await sparaUtkastet(studio, 1, { ...VALEN, bord: 'vinrod' });
  const bild = await nyBild(studio, 2, 'b');
  assert.deepEqual(await lagg(studio, 2), ['ny', 2]);
  await sparaUtkastet(studio, 2, { ...VALEN, bord: 'vinrod' }, 'Nytt namn');
  await nyBild(studio, 3, 'c');
  assert.deepEqual(await lagg(studio, 3), ['oforandrad', 2]);
  assert.deepEqual(await bilderna(pool), [null, bild.id]);
});

test('en bild som är borttagen, privat eller av ett annat slag ger en version utan bild', async (t) => {
  const { pool, studio } = await medUtkast(t);
  const borta = await nyBild(studio, 1, 'a');
  assert.equal(await harStillbild(studio, { sceneId: SCEN, revision: 1 }), true);
  await taBortFil(pool, borta.path);
  assert.equal(await harStillbild(studio, { sceneId: SCEN, revision: 1 }), false);
  assert.deepEqual(await lagg(studio, 1), ['ny', 1]);
  for (const [nr, andrat] of ([{ store: 'blob' }, { slag: 'bord' }] as const).entries()) {
    const revision = nr + 2;
    await sparaUtkastet(studio, revision - 1, { ...VALEN, bord: ['vinrod', 'nattbla'][nr]! });
    await nyBild(studio, revision, 'b', andrat);
    assert.equal(await harStillbild(studio, { sceneId: SCEN, revision }), false);
    assert.deepEqual(await lagg(studio, revision), ['ny', revision]);
  }
  assert.deepEqual(await bilderna(pool), [null, null, null]);
});

test('får dealern en person efter att bilden togs låses versionen utan den', async (t) => {
  const { pool, studio } = await medUtkast(t);
  await nyBild(studio, 1, 'a');
  await kravStillbildsplats(studio, { sceneId: SCEN, revision: 1 });
  await medPerson(pool);
  await assert.rejects(kravStillbildsplats(studio, { sceneId: SCEN, revision: 1 }), { kod: 'nekad', status: 403 });
  assert.deepEqual(await lagg(studio, 1), ['ny', 1]);
  assert.deepEqual(await bilderna(pool), [null]);
  // Också en ny docka i samma sparning.
  await nyDocka(pool, 2010, 3);
  assert.deepEqual(await lagg(studio, 1), ['ny', 2]);
  assert.deepEqual(await bilderna(pool), [null, null]);
});

test('bara den sparning som gäller nu får en bild, och aldrig en film eller en tom scen', async (t) => {
  const { pool, studio } = await medUtkast(t);
  const krav = (sceneId: string, revision: number) => kravStillbildsplats(studio, { sceneId, revision });
  await krav(SCEN, 1);
  await assert.rejects(krav(SCEN, 2), { kod: 'inaktuell', status: 409 });
  await sparaUtkastet(studio, 1, { ...VALEN, bord: 'vinrod' });
  await assert.rejects(krav(SCEN, 1), { kod: 'inaktuell', status: 409 });
  // Fixturens scen låstes utanför studion och har inget utkast.
  for (const id of ['', 'x', nyttId(2390), ID.scener.scen1]) await assert.rejects(krav(id, 1), { kod: 'saknas', status: 404 }, id);

  await laggInFilm(pool, 1);
  for (const [nr, dealer] of ['film', FILMDEALER].entries()) {
    await sparaUtkastet(studio, nr + 2, { ...VALEN, dealer });
    await assert.rejects(krav(SCEN, nr + 3), { kod: 'nekad', status: 403 }, dealer);
  }
  await pool.query("UPDATE studio.scenes SET label = 'Raderad scen', draft = '{}', status = 'retired', erased_at = now() WHERE id = $1", [SCEN]);
  await assert.rejects(krav(SCEN, 4), { kod: 'saknas', status: 404 });
});
