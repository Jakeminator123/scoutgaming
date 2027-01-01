// Att skapa en scen och låsa en version av slaget stillbild, som rollen studio.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, SakertFel, transaktion } from '@scout/grund-databas';
import { ID, NU } from '@scout/prov-fixtur';
import { frysStillbild, lasPublikScen, lasScenposter, skapaScen, sparaUtkast } from '../lagring.ts';
import { STARTSCEN } from '../startscen.ts';
import { baraPublikt, laggIn, laggInDelar, medScener, nyFil, nyttBord, nyttId, nyttRum, nyttTillbehor, PLACERING, raden, taBortFil } from './hjalp.ts';

type Scen = Parameters<typeof frysStillbild>[1];
const { sceneId, version, namn } = STARTSCEN;
const skapadAv = ID.konton.scout;

const skapa = (pool: Databaspool, scen = { id: sceneId, namn, skapadAv }) => transaktion(pool, (tx) => skapaScen(tx, scen));
const frys = (pool: Databaspool, scen: Scen) => transaktion(pool, (tx) => frysStillbild(tx, scen));
const nej = (kod: string, status: number) => (fel: unknown): boolean => fel instanceof SakertFel && fel.kod === kod && fel.status === status;
const antal = async (pool: Databaspool, tabell: string): Promise<unknown> =>
  (await pool.query(`SELECT count(*)::integer AS antal FROM ${tabell}`)).rows[0]?.antal;

/** Startscenen med provets delar, redan skapad men inte låst. */
async function medScen(pool: Databaspool, studio: Databaspool): Promise<Scen> {
  const delar = await laggInDelar(pool);
  await skapa(studio);
  return { sceneId, version, ...delar, stol: null, stillbild: null, skapadAv };
}

test('en scen skapas en gång, och ett annat namn på samma id nekas', async (t) => {
  const { pool, studio } = await medScener(t);
  assert.deepEqual([await skapa(studio), await skapa(studio)], ['ny', 'fanns']);
  assert.equal(await skapa(studio, { id: sceneId, namn, skapadAv: ID.konton.aAdmin }), 'fanns', 'vem som skapade den spelar ingen roll');
  await assert.rejects(skapa(studio, { id: sceneId, namn: 'Ett annat', skapadAv }), nej('inaktuell', 409));
  for (const fel of ['', ' ', 'a'.repeat(121)]) await assert.rejects(skapa(studio, { id: nyttId(1601), namn: fel, skapadAv }), nej('ogiltigt', 422));
  const { label, created_by, status } = await raden(pool, 'studio.scenes', `id = '${sceneId}'`);
  assert.deepEqual([label, created_by, status], [namn, skapadAv, 'active']);
});

test('en stillbild låses med rätt rad, går att visa, och igen ger fanns', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const scen = await medScen(pool, studio);
  const { still_asset_id } = await raden(pool, 'studio.scene_versions', `scene_id = '${ID.scener.scen1}' AND version = 1`);
  const { fil: chair_asset_id } = await nyttTillbehor(pool, 1615, 'stol');
  const hel: Scen = { ...scen, bakgrund: await nyttRum(pool, 1610), stol: chair_asset_id, stillbild: String(still_asset_id) };
  const fore = await antal(pool, 'studio.scene_versions');
  assert.deepEqual([await frys(studio, hel), await frys(studio, { ...hel, skapadAv: ID.konton.aAdmin })], ['ny', 'fanns']);
  assert.equal(await antal(pool, 'studio.scene_versions'), Number(fore) + 1);

  const { created_at, ...rad } = await raden(pool, 'studio.scene_versions', `scene_id = '${sceneId}'`);
  assert.ok(created_at instanceof Date);
  assert.deepEqual(rad, {
    scene_id: sceneId, version, dealer_kind: 'stillbild', dealer_id: null, dealer_version: null, bake_version: null, film_dealer_id: null,
    film_dealer_version: null, schedule_id: null, schedule_version: null, table_design_id: hel.bord, background_id: hel.bakgrund,
    shoe_id: hel.sko, shoe_kind: 'sko', discard_id: hel.slask, discard_kind: 'slask', chair_asset_id, still_asset_id, placement: PLACERING,
    created_by: skapadAv,
  });
  const visad = await lasPublikScen(webb, sceneId, version, baraPublikt);
  assert.deepEqual([visad?.dealer, visad?.stillbild, visad?.stol?.namn], [{ slag: 'stillbild' }, '/public/prov/scen-1.webp', 'Tillbehör 1615']);
});

test('startscenen går att lägga in igen när den har fått ett nytt namn i studion', async (t) => {
  const { pool, studio } = await medScener(t);
  const scen = await medScen(pool, studio);
  await frys(studio, scen);
  const utkast = { dealer: 'docka', bakgrund: 'gron', bord: 'grafit', sko: 'sko-svart', slask: 'slask-svart' };
  await transaktion(studio, (tx) => sparaUtkast(tx, { sceneId, namn: 'Nytt namn', utkast, expectedRevision: 1, nu: NU }));
  const sparad = await lasScenposter(studio, [sceneId]);
  assert.equal(sparad[0]?.namn, 'Nytt namn');
  assert.deepEqual([await skapa(studio), await frys(studio, scen)], ['fanns', 'fanns']);
  assert.deepEqual(await lasScenposter(studio, [sceneId]), sparad);
});

test('annat innehåll på samma version nekas, vilket fält som än skiljer', async (t) => {
  const { pool, studio } = await medScener(t);
  const scen = await medScen(pool, studio);
  const { chair_asset_id, still_asset_id } = await raden(pool, 'studio.scene_versions', `scene_id = '${ID.scener.scen1}' AND version = 1`);
  await frys(studio, scen);
  const tillbehor = async (nr: number, kind: string): Promise<string> => {
    await laggIn(pool, 'studio.table_props', { id: nyttId(nr), kind, label: `Tillbehör ${nr}`, table_shape: 'halvcirkel', cameras: ['kamera-1'] });
    return nyttId(nr);
  };
  const andra: Readonly<Record<string, Partial<Scen>>> = {
    bord: { bord: await nyttBord(pool, 1620) },
    bakgrund: { bakgrund: await nyttRum(pool, 1630) },
    sko: { sko: await tillbehor(1621, 'sko') },
    slask: { slask: await tillbehor(1622, 'slask') },
    stol: { stol: String(chair_asset_id) },
    stillbild: { stillbild: String(still_asset_id) },
  };
  for (const [falt, andrat] of Object.entries(andra)) await assert.rejects(frys(studio, { ...scen, ...andrat }), nej('inaktuell', 409), falt);
  // En scen som låstes mot andra mått är inte heller samma scen.
  const [gammal, fraga] = [nyttId(1640), `scene_id = '${sceneId}'`];
  await skapa(studio, { id: gammal, namn: 'Gammal', skapadAv });
  await pool.query(
    `INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM studio.scene_versions r WHERE ${fraga}`,
    [JSON.stringify({ scene_id: gammal, placement: { ...PLACERING, mattversion: 'bord-0' } })],
  );
  await assert.rejects(frys(studio, { ...scen, sceneId: gammal }), nej('inaktuell', 409), 'mått');
});

test('en raderad, okänd eller felplacerad fil nekas, och inget sparas', async (t) => {
  const { pool, studio } = await medScener(t);
  const scen = await medScen(pool, studio);
  const [stol, stillbild] = [nyttId(1651), nyttId(1652)];
  await nyFil(pool, stol, 'bord', 'prov/raderad-stol.glb', 'public');
  await nyFil(pool, stillbild, 'scener', 'prov/raderad-bild.webp', 'public');
  const fel: readonly Partial<Scen>[] = [{ stol: nyttId(1699) }, { stillbild: nyttId(1699) }, { stol: stillbild }, { stillbild: stol }];
  for (const andrat of fel) await assert.rejects(frys(studio, { ...scen, ...andrat }), nej('saknas', 404), JSON.stringify(andrat));
  await taBortFil(pool, 'prov/raderad-stol.glb');
  await taBortFil(pool, 'prov/raderad-bild.webp');
  for (const andrat of [{ stol }, { stillbild }]) await assert.rejects(frys(studio, { ...scen, ...andrat }), nej('saknas', 404));
  assert.equal(await antal(pool, `studio.scene_versions WHERE scene_id = '${sceneId}'`), 0);
});

test('en scen med en brist låses aldrig, och inget sparas', async (t) => {
  const { pool, studio } = await medScener(t);
  const scen = await medScen(pool, studio);
  const bakgrund = await nyttRum(pool, 1660);
  const [lost, privatBord, privatBild] = [nyttId(1670), nyttId(1672), nyttId(1673)];
  await nyFil(pool, privatBord, 'bord', 'prov/privat-bord.glb', 'blob');
  await nyFil(pool, privatBild, 'scener', 'prov/privat-bild.webp', 'blob');
  await nyFil(pool, lost, 'bord', 'prov/los-stol.glb', 'public');
  await taBortFil(pool, 'prov/1660-telefon.webp');
  const fall: Readonly<Record<string, Partial<Scen>>> = {
    'raderad bakgrund': { bakgrund },
    'bord med annan form': { bord: await nyttBord(pool, 1671, { table_shape: 'form-2' }) },
    'bakgrund i det privata lagret': { bakgrund: await nyttRum(pool, 1680, 'blob') },
    'bordets 3D-fil i det privata lagret': { bord: await nyttBord(pool, 1674, { asset_id: privatBord }) },
    'stillbild i det privata lagret': { stillbild: privatBild },
    'stol utan tillbehör': { stol: lost },
  };
  for (const [vad, andrat] of Object.entries(fall)) await assert.rejects(frys(studio, { ...scen, ...andrat }), nej('ogiltigt', 422), vad);
  assert.equal(await antal(pool, `studio.scene_versions WHERE scene_id = '${sceneId}'`), 0);
});

test('en låst scen vars bakgrund har raderats svarar inte att den finns', async (t) => {
  const { pool, studio } = await medScener(t);
  const scen: Scen = { ...(await medScen(pool, studio)), bakgrund: await nyttRum(pool, 1690) };
  assert.equal(await frys(studio, scen), 'ny');
  await taBortFil(pool, 'prov/1690-dator.webp');
  await assert.rejects(frys(studio, scen), nej('ogiltigt', 422));
});

test('webben får inte låsa en scen', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const scen = await medScen(pool, studio);
  await assert.rejects(transaktion(webb, (tx) => frysStillbild(tx, scen)));
  assert.equal(await antal(pool, `studio.scene_versions WHERE scene_id = '${sceneId}'`), 0);
});
