// Listorna med scener: lasScenval och lasAllaScener, som rollen webb.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Databaspool, Rad } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import type { Scenval } from '../format.ts';
import { lasAllaScener, lasScenval } from '../lagring.ts';
import {
  adress, baraPublikt, granska, KLIPP, klippetsRatt, kopiera, laggIn, laggInFilm, medScener, nyDockversion, nyFilmversion, nyScen, nyScenversion, nyttId, FILMDEALER,
  raden, rorelsensRatt, SOM_STILLBILD, somFilm, taBortFil,
} from './hjalp.ts';

const { scen1, scen2 } = ID.scener;
const [SCEN3, SCEN4] = [nyttId(1203), nyttId(1204)];

const val1: Scenval = { sceneId: scen1, version: 2, namn: 'scen-1', slag: 'docka', stillbild: '/public/prov/scen-1.webp', rattighet: 'cleared' };
const val2: Scenval = { ...val1, sceneId: scen2, namn: 'scen-2', stillbild: '/public/prov/scen-2.webp' };

const dealern = async (pool: Databaspool): Promise<unknown> => (await raden(pool, 'studio.scene_versions', `scene_id = '${scen1}' AND version = 1`)).dealer_id;

test('en tom lista ger ett tomt svar, och ett id ger bara den scenen', async (t) => {
  const { webb } = await medScener(t);
  assert.deepEqual(await lasScenval(webb, [], adress), []);
  assert.deepEqual(await lasScenval(webb, [scen2], adress), [val2]);
  assert.deepEqual(await lasScenval(webb, [nyttId(1200), scen1], adress), [val1], 'ett okänt id ger inget');
});

test('scenerna ordnas efter namn, och lika namn efter id', async (t) => {
  const { pool, webb } = await medScener(t);
  await nyScen(pool, SCEN4, 'a-scen');
  await nyScen(pool, SCEN3, 'scen-1');
  const ordnade = [SCEN4, scen1, SCEN3, scen2];
  assert.deepEqual((await lasScenval(webb, ordnade.toReversed(), adress)).map(({ sceneId }) => sceneId), ordnade);
  assert.deepEqual((await lasAllaScener(webb, adress)).map(({ sceneId }) => sceneId), ordnade);
});

test('en pensionerad scen är inte med bland alla, men svarar på sitt id', async (t) => {
  const { pool, webb } = await medScener(t);
  assert.deepEqual(await lasAllaScener(webb, adress), [val1, val2]);
  await pool.query("UPDATE studio.scenes SET status = 'retired' WHERE id = $1", [scen1]);
  assert.deepEqual(await lasAllaScener(webb, adress), [val2]);
  assert.deepEqual(await lasScenval(webb, [scen1, scen2], adress), [val1, val2]);
});

test('en stillbild som saknas eller inte får visas blir tom', async (t) => {
  const { pool, webb } = await medScener(t);
  assert.deepEqual(await lasScenval(webb, [scen1], baraPublikt), [val1]);
  assert.deepEqual(await lasScenval(webb, [scen1], () => null), [{ ...val1, stillbild: null }]);
  await taBortFil(pool, 'prov/scen-1.webp');
  assert.deepEqual(await lasScenval(webb, [scen1], adress), [{ ...val1, stillbild: null }]);
});

test('en ny version av dockan syns först när den är godkänd', async (t) => {
  const { pool, webb } = await medScener(t);
  const docka = await dealern(pool);
  await nyDockversion(pool, docka, 2);
  await nyScenversion(pool, scen1, 3, { dealer_version: 2 });
  assert.deepEqual(await lasScenval(webb, [scen1], adress), [val1], 'väntar på granskning');
  await granska(pool, 'dealer_versions', docka, 2, 'rejected');
  assert.deepEqual(await lasScenval(webb, [scen1], adress), [val1], 'underkänd');
  await granska(pool, 'dealer_versions', docka, 2, 'approved');
  assert.deepEqual(await lasScenval(webb, [scen1], adress), [{ ...val1, version: 3 }]);
  for (const version of [1, 2]) await granska(pool, 'dealer_versions', docka, version, 'rejected');
  assert.deepEqual(await lasScenval(webb, [scen1, scen2], adress), [val2], 'ingen version är godkänd');
  assert.deepEqual(await lasAllaScener(webb, adress), [val2]);
});

test('en ny version av filmdealern syns först när den är godkänd, och aldrig i chefens lista', async (t) => {
  const { pool, webb } = await medScener(t);
  await laggInFilm(pool, 1);
  await nyFilmversion(pool, 2, [{ clip_id: KLIPP.iVersionen }], 'pending');
  await nyScen(pool, SCEN3, 'scen-3', somFilm(1));
  await nyScenversion(pool, SCEN3, 2, somFilm(2));
  const film: Scenval = { ...val1, sceneId: SCEN3, version: 1, namn: 'scen-3', slag: 'film' };
  assert.deepEqual(await lasScenval(webb, [SCEN3], adress), [film]);
  await granska(pool, 'film_dealer_versions', FILMDEALER, 2, 'approved');
  assert.deepEqual(await lasScenval(webb, [SCEN3], adress), [{ ...film, version: 2 }]);
  assert.deepEqual(await lasAllaScener(webb, adress), [val1, val2], 'chefen kan ge ett bolag en scen som inte går att lägga ut');
  for (const version of [1, 2]) await granska(pool, 'film_dealer_versions', FILMDEALER, version, 'rejected');
  assert.deepEqual(await lasScenval(webb, [SCEN3], adress), []);
});

const ratten = async (webb: Databaspool, scen: string): Promise<string | undefined> => (await lasScenval(webb, [scen], adress))[0]?.rattighet;

test('dockans rättighet är den sämsta bland rörelserna i schemat, utan de bortvalda', async (t) => {
  const { pool, webb } = await medScener(t);
  await rorelsensRatt(pool, 'kort-1', 'unclear');
  assert.equal(await ratten(webb, scen1), 'unclear');
  await rorelsensRatt(pool, 'vila', 'blocked');
  assert.equal(await ratten(webb, scen1), 'blocked');

  // Ett nytt schema där den spärrade rörelsen är bortvald, och ett helt utan rader.
  const { schedule_id } = await raden(pool, 'studio.scene_versions', `scene_id = '${scen1}' AND version = 1`);
  for (const version of [2, 3]) await kopiera(pool, 'studio.motion_schedules', `r.id = '${String(schedule_id)}' AND r.version = 1`, { version });
  const rader = (vilka: string, andrat: Rad): Promise<void> =>
    kopiera(pool, 'studio.motion_schedule_items', `r.schedule_version = 1 AND r.action ${vilka} 'vila'`, { schedule_version: 2, ...andrat });
  await rader('=', { choice: 'bortvald' });
  await rader('<>', {});
  await nyScenversion(pool, scen1, 3, { schedule_version: 2 });
  assert.equal(await ratten(webb, scen1), 'unclear', 'den bortvalda räknas inte');
  await rorelsensRatt(pool, 'kort-1', 'cleared');
  assert.equal(await ratten(webb, scen1), 'cleared');
  await nyScenversion(pool, scen1, 4, { schedule_version: 3 });
  assert.equal(await ratten(webb, scen1), 'unclear', 'ett schema utan rader');
});

test('filmens rättighet är den sämsta bland klippen i scenens version, utan de bortvalda', async (t) => {
  const { pool, webb } = await medScener(t);
  await laggInFilm(pool, 1);
  // Version 2 av filmdealern har klippet som ligger utanför scenens version. Version 3 har inga klipp.
  await nyFilmversion(pool, 2, [{ clip_id: KLIPP.utanfor }]);
  await nyFilmversion(pool, 3, []);
  await nyScen(pool, SCEN3, 'scen-3', somFilm(1));
  for (const id of [KLIPP.bortvalt, KLIPP.utanfor]) await klippetsRatt(pool, id, 'blocked');
  assert.equal(await ratten(webb, SCEN3), 'cleared');
  await klippetsRatt(pool, KLIPP.iVersionen, 'unclear');
  assert.equal(await ratten(webb, SCEN3), 'unclear');
  // Version 2 har bara klippet utanför. Är det spärrat visas den förra versionen, och är båda spärrade visas märket.
  await nyScenversion(pool, SCEN3, 2, somFilm(2));
  assert.equal(await ratten(webb, SCEN3), 'unclear', 'den spärrade versionen hoppas över');
  await klippetsRatt(pool, KLIPP.iVersionen, 'blocked');
  assert.equal(await ratten(webb, SCEN3), 'blocked');
  await klippetsRatt(pool, KLIPP.utanfor, 'cleared');
  assert.equal(await ratten(webb, SCEN3), 'cleared', 'version 2 har sitt eget klipps rätt');
  await nyScenversion(pool, SCEN3, 3, somFilm(3));
  assert.equal(await ratten(webb, SCEN3), 'unclear', 'en version utan klipp');
});

test('en stillbild har ingen dealer att godkänna, och är klar', async (t) => {
  const { pool, webb } = await medScener(t);
  for (const slug of ['vila', 'kort-1']) await rorelsensRatt(pool, slug, 'blocked');
  await laggIn(pool, 'studio.scenes', { id: SCEN3, label: 'scen-3', created_by: ID.konton.scout });
  await nyScenversion(pool, scen1, 1, { scene_id: SCEN3, ...SOM_STILLBILD });
  assert.deepEqual(await lasScenval(webb, [SCEN3], adress), [{ ...val1, sceneId: SCEN3, version: 1, namn: 'scen-3', slag: 'stillbild' }]);
});
