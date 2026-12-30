// frysStillbild med två anslutningar. Den som låser en scen och den som begär bort en av dess filer möts i filens rad: en av
// dem väntar, och en fil är aldrig både begärd och del av en låst scen.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { begarRadering } from '@scout/grund-filer';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { frysStillbild, skapaScen } from '../lagring.ts';
import { STARTSCEN } from '../startscen.ts';
import { nyFil, nyttBord, nyttId, nyttRum, nyttTillbehor } from './hjalp.ts';

const { sceneId, version, namn } = STARTSCEN;
const skapadAv = ID.konton.scout;
const nej = (kod: string, status: number) => (fel: unknown): boolean => fel instanceof SakertFel && fel.kod === kod && fel.status === status;

/** En scen där varje del har en egen fil som fanns sedan tidigare. Stolen har det högsta id:t. Scenen är inte låst än. */
async function medScen(t: TestContext) {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await nyFil(db.admin, nyttId(1701), 'bord', 'prov/1701-bord.glb', 'public');
  const bord = await nyttBord(db.admin, 1700, { asset_id: nyttId(1701) });
  const bakgrund = await nyttRum(db.admin, 1710);
  const [sko, slask, stol] = [
    await nyttTillbehor(db.admin, 1720, 'sko'), await nyttTillbehor(db.admin, 1730, 'slask'), await nyttTillbehor(db.admin, 1740, 'stol'),
  ];
  const studio = db.som('studio', { max: 7 });
  await transaktion(studio, (tx) => skapaScen(tx, { id: sceneId, namn, skapadAv }));
  const lasScen = (tx: Tx) => frysStillbild(tx, { sceneId, version, bord, bakgrund, sko: sko.id, slask: slask.id, stol: stol.fil, stillbild: null, skapadAv });
  const filer = { bakgrund: nyttId(1711), telefonbild: nyttId(1712), bord: nyttId(1701), sko: sko.fil, slask: slask.fil, stol: stol.fil };
  const begarda = async (): Promise<unknown[]> =>
    (await db.admin.query('SELECT id FROM studio.assets WHERE delete_requested_at IS NOT NULL ORDER BY id')).rows.map(({ id }) => id);
  const sparad = async (): Promise<boolean> =>
    (await db.admin.query('SELECT 1 FROM studio.scene_versions WHERE scene_id = $1 AND version = $2', [sceneId, version])).rows.length === 1;
  return { admin: db.admin, studio, lasScen, filer, begarda, sparad };
}

/** En transaktion som får vänta länge på ett lås, så att en lastad dator aldrig hinner före den som ska släppa det. */
const utfor = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });

/** Arbetet är gjort men sparas först när slapp() anropas. */
async function osparad(pool: Databaspool, arbete: (tx: Tx) => Promise<unknown>): Promise<{ klar: Promise<void>; slapp(): void }> {
  const [gjort, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const klar = utfor(pool, async (tx) => {
    await arbete(tx);
    gjort.resolve();
    await grind.promise;
  });
  await Promise.race([gjort.promise, klar]);
  return { klar, slapp: grind.resolve };
}

/** Väntar tills så många anslutningar står i kö på ett lås. */
async function iKo(admin: Databaspool, antal: number): Promise<void> {
  const sql = "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'";
  for (const slut = Date.now() + 30_000; (await admin.query(sql)).rows.length !== antal; await vanta(10)) {
    assert.ok(Date.now() < slut, `${antal} skulle vänta på ett lås`);
  }
}

test('den som begär bort en fil väntar på scenen som låses och nekas, vilken del filen än hör till', async (t) => {
  const { admin, studio, lasScen, filer, begarda, sparad } = await medScen(t);
  const scenen = await osparad(studio, lasScen);
  const nekas = Promise.all(Object.entries(filer).map(([del, id]) =>
    assert.rejects(utfor(studio, (tx) => begarRadering(tx, { ids: [id] })), nej('anvands', 409), del)));
  await Promise.race([iKo(admin, Object.keys(filer).length), nekas]);
  scenen.slapp();
  await scenen.klar;
  await nekas;
  assert.deepEqual([await sparad(), await begarda()], [true, []]);
});

test('den som låser en scen väntar på begäran om dess bakgrund och nekas, och ingen version sparas', async (t) => {
  const { admin, studio, lasScen, filer, begarda, sparad } = await medScen(t);
  const begaran = await osparad(studio, (tx) => begarRadering(tx, { ids: [filer.bakgrund] }));
  const nekas = assert.rejects(utfor(studio, lasScen), nej('saknas', 404));
  await Promise.race([iKo(admin, 1), nekas]);
  begaran.slapp();
  await begaran.klar;
  await nekas;
  assert.deepEqual([await sparad(), await begarda()], [false, [filer.bakgrund]]);
});

test('fastnar de i varandra avbryter databasen en av dem, och den andra går igenom hel', async (t) => {
  const { admin, studio, lasScen, filer, begarda, sparad } = await medScen(t);
  // Scenens rad hålls, så att den som låser stannar mellan sina två omgångar: stolen är låst, men inte bakgrunden.
  const haller = await osparad(admin, (tx) => tx.query('SELECT 1 FROM studio.scenes WHERE id = $1 FOR UPDATE', [sceneId]));
  const scenen = utfor(studio, lasScen);
  await Promise.race([iKo(admin, 1), scenen]);
  const begaran = utfor(studio, (tx) => begarRadering(tx, { ids: [filer.bakgrund, filer.stol] }));
  const utfall = Promise.allSettled([scenen, begaran]);
  await iKo(admin, 2);
  haller.slapp();
  await haller.klar;
  const [scen, bort] = await utfall;
  const [forlorare] = [scen, bort].filter((ett) => ett.status === 'rejected');
  assert.equal((forlorare?.reason as { code?: string } | undefined)?.code, '40P01');
  assert.notEqual(scen.status, bort.status, 'bara en av dem avbryts');
  assert.deepEqual([await sparad(), await begarda()], scen.status === 'fulfilled' ? [true, []] : [false, [filer.bakgrund, filer.stol]]);
});
