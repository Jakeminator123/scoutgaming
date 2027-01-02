// Raderingen med två anslutningar. Den som sparar en pekare och den som begär bort möts i filens rad: en av dem väntar, och
// filen är aldrig både använd och begärd.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, NU } from '@scout/prov-fixtur';
import { lasFilerForPekare, lasScenensFiler } from '../pekare.ts';
import { begarPersonensRadering, begarRadering, markeraRaderad, skrivGravsten } from '../radering.ts';
import { lasFil } from '../register.ts';
import { lasTillstand, provaUppladdning, slutforUppladdning } from '../tillstand.ts';
import type { Fil } from '../typer.ts';
import { bestall, efter, laggInUnderlag, medKod, MINUT, pahittatLager, PERSON, SKAPARE } from './hjalp-register.ts';
import { dealrarna, iKo, knyt, lagen, laggInFil, lasScen, nyBakgrund, nyDockversion, oppen } from './hjalp-radering.ts';

const SCEN = { sceneId: ID.scener.scen1, version: 3 };
const SENT = efter(NU, 60 * MINUT);

async function tvaSidor(t: TestContext) {
  const db = await nyProvdatabas(t);
  await laggInUnderlag(db.admin);
  const [ena, andra] = [db.som('studio', { max: 1 }), db.som('studio', { max: 1 })];
  // Den högsta skrivs först, så att tabellens egen ordning är en annan än id-ordningen.
  const [hog, lag] = [await laggInFil(ena, 912), await laggInFil(ena, 911)];
  return { admin: db.admin, ena, andra, worker: db.som('dealerworker', { max: 1 }), lag, hog, vantar: () => iKo(db.admin, 1) };
}
const begar = (tx: Tx, ...filer: Fil[]): Promise<void> => begarRadering(tx, { ids: filer.map(({ id }) => id) });
const antalVersioner = async (pool: Databaspool): Promise<number> =>
  (await pool.query('SELECT 1 FROM studio.scene_versions WHERE scene_id = $1 AND version = $2', [SCEN.sceneId, SCEN.version])).rows.length;

/** Sparar en ny bakgrund i en ny scenversion, så som den som skriver pekare ska göra: lås först. */
async function sparaPekare(tx: Tx, fil: Fil): Promise<void> {
  await lasFilerForPekare(tx, [fil]);
  await lasScen(tx, { ...SCEN, bakgrund: await nyBakgrund(tx, fil.id) });
}
/** Låser en scen vars bakgrund redan finns: raden först, sedan filerna. */
async function lasMedBakgrund(tx: Tx, bakgrund: string): Promise<void> {
  await lasScen(tx, { ...SCEN, bakgrund });
  await lasScenensFiler(tx, SCEN);
}

test('begäran väntar på den som sparar en pekare, ser den och nekas', async (t) => {
  const { admin, ena, andra, lag, hog, vantar } = await tvaSidor(t);
  const sparar = await oppen(ena, (tx) => sparaPekare(tx, lag));
  const nekas = assert.rejects(transaktion(andra, (tx) => begar(tx, hog, lag)), medKod('anvands'));
  await vantar();
  sparar.slapp();
  await sparar.klar;
  await nekas;
  for (const { id } of [lag, hog]) assert.equal((await lagen(admin)).get(id)?.begard, null);
});

test('den som sparar en pekare väntar på begäran och nekas', async (t) => {
  const { admin, ena, andra, lag, vantar } = await tvaSidor(t);
  const begaran = await oppen(ena, (tx) => begar(tx, lag));
  const nekas = assert.rejects(transaktion(andra, (tx) => sparaPekare(tx, lag)), medKod('saknas'));
  await vantar();
  begaran.slapp();
  await begaran.klar;
  await nekas;
  assert.equal(await antalVersioner(admin), 0);
});

test('begäran väntar på den som låser en scen, också när bakgrunden fanns sedan tidigare', async (t) => {
  const { admin, ena, andra, lag, vantar } = await tvaSidor(t);
  const bakgrund = await nyBakgrund(ena, lag.id);
  const laser = await oppen(ena, (tx) => lasMedBakgrund(tx, bakgrund));
  const nekas = assert.rejects(transaktion(andra, (tx) => begar(tx, lag)), medKod('anvands'));
  await vantar();
  laser.slapp();
  await laser.klar;
  await nekas;
  assert.equal((await lagen(admin)).get(lag.id)?.begard, null);
  assert.equal(await antalVersioner(admin), 1);
});

test('en scen som låses under väntan nekar, fast alla versioner som fanns när listan gjordes är fria', async (t) => {
  const { admin, ena, andra, lag, vantar } = await tvaSidor(t);
  const bakgrund = await nyBakgrund(ena, lag.id);
  await lasScen(ena, { sceneId: SCEN.sceneId, version: 5, bakgrund });
  const friaVersioner = [{ sceneId: SCEN.sceneId, sceneVersion: 5 }];
  const begarFri = (): Promise<void> => transaktion(andra, (tx) => begarRadering(tx, { ids: [lag.id], friaVersioner }));
  const laser = await oppen(ena, (tx) => lasMedBakgrund(tx, bakgrund));
  const nekas = assert.rejects(begarFri(), medKod('anvands'));
  await vantar();
  laser.slapp();
  await laser.klar;
  await nekas;
  assert.equal((await lagen(admin)).get(lag.id)?.begard, null);

  // Med den nya versionen i listan går samma begäran igenom.
  friaVersioner.push({ sceneId: SCEN.sceneId, sceneVersion: SCEN.version });
  await begarFri();
  assert.ok((await lagen(admin)).get(lag.id)?.begard);
});

test('den som låser en scen väntar på begäran och nekas, och ingen scenversion sparas', async (t) => {
  const { admin, ena, andra, lag, vantar } = await tvaSidor(t);
  const bakgrund = await nyBakgrund(ena, lag.id);
  const begaran = await oppen(ena, (tx) => begar(tx, lag));
  const nekas = assert.rejects(transaktion(andra, (tx) => lasMedBakgrund(tx, bakgrund)), medKod('saknas'));
  await vantar();
  begaran.slapp();
  await begaran.klar;
  await nekas;
  assert.equal(await antalVersioner(admin), 0);
});

test('två som begär samma fil går båda igenom, och den första tiden gäller', async (t) => {
  const { admin, ena, andra, lag, hog, vantar } = await tvaSidor(t);
  const forst = await oppen(ena, async (tx) => {
    await begar(tx, lag, hog);
    return (await lagen(tx)).get(lag.id)?.begard;
  });
  const sedan = transaktion(andra, (tx) => begar(tx, hog, lag));
  await vantar();
  forst.slapp();
  const tid = await forst.klar;
  await sedan;
  assert.ok(tid);
  for (const { id } of [lag, hog]) assert.deepEqual((await lagen(admin)).get(id), { begard: tid, borta: null });
});

test('begäran låser i id-ordning, så att två om samma filer aldrig fastnar i en ring', async (t) => {
  const { admin, ena, andra, lag, hog, vantar } = await tvaSidor(t);
  const haller = await oppen(
    ena,
    (tx) => begar(tx, lag),
    (tx) => begar(tx, hog),
  );
  const sedan = transaktion(andra, (tx) => begar(tx, hog, lag));
  // Den andra står på den lägsta raden och håller inte den högsta.
  await vantar();
  haller.slapp();
  await haller.klar;
  await sedan;
  for (const { id } of [lag, hog]) assert.ok((await lagen(admin)).get(id)?.begard);
});

test('personens filer låses också i id-ordning, både när de begärs bort och när de märks', async (t) => {
  const { admin, ena, andra, worker, vantar } = await tvaSidor(t);
  const [dealer] = await dealrarna(admin);
  assert.ok(dealer);
  // Den högsta skrivs först här också.
  const docka = { slag: 'dockor', contentType: 'model/gltf-binary' } as const;
  const [hog, lag] = [await laggInFil(ena, 922, docka), await laggInFil(ena, 921, docka)];
  await nyDockversion(ena, dealer.id, { source_asset_id: hog.id, play_desktop_asset_id: lag.id });
  /** Håller den lägsta och tar sedan den högsta, medan den andra kör. Utan ordningen avbryter databasen en av dem. */
  const motas = async <T>(gor: () => Promise<T>): Promise<T> => {
    const las = (fil: Fil) => (tx: Tx) => tx.query('SELECT 1 FROM studio.assets WHERE id = $1 FOR UPDATE', [fil.id]);
    const haller = await oppen(ena, las(lag), las(hog));
    const sedan = gor();
    await vantar();
    haller.slapp();
    await haller.klar;
    return sedan;
  };
  assert.equal(await motas(() => knyt(andra, [dealer.id], PERSON)), 7);
  await ena.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [PERSON]);
  assert.equal(await motas(() => transaktion(worker, (tx) => begarPersonensRadering(tx, { personId: PERSON }))), 8);
});

test('två som markerar samma fil: en gör det, och den andra får false', async (t) => {
  const { admin, ena, worker, lag, vantar } = await tvaSidor(t);
  await transaktion(ena, (tx) => begar(tx, lag));
  const forst = await oppen(ena, (tx) => markeraRaderad(tx, lag.id, NU));
  const sedan = transaktion(worker, (tx) => markeraRaderad(tx, lag.id, SENT));
  await vantar();
  forst.slapp();
  assert.deepEqual([await forst.klar, await sedan], [true, false]);
  assert.deepEqual((await lagen(admin)).get(lag.id)?.borta, NU);
});

test('två gravstenar för samma uppladdning ger en rad', async (t) => {
  const { admin, ena, worker, vantar } = await tvaSidor(t);
  const { id: tillstandId } = await bestall(ena, 'bild', NU);
  const fore = (await lagen(admin)).size;
  const forst = await oppen(ena, (tx) => skrivGravsten(tx, { tillstandId, nu: SENT }));
  const sedan = transaktion(worker, (tx) => skrivGravsten(tx, { tillstandId, nu: efter(SENT, MINUT) }));
  await vantar();
  forst.slapp();
  assert.deepEqual([await forst.klar, await sedan], [true, false]);
  const efterat = await lagen(admin);
  assert.equal(efterat.size, fore + 1);
  assert.deepEqual(efterat.get(tillstandId), { begard: SENT, borta: null });
});

test('en gravsten och ett sent slutanrop: den som kommer först vinner, åt båda hållen', async (t) => {
  const { admin, ena, worker, vantar } = await tvaSidor(t);
  const { lager, laggUpp } = pahittatLager();
  /** Slutanropet kom in medan tillståndet gällde, men läsningen av filen drog ut på tiden. */
  const uppladdad = async (): Promise<{ id: string; slutfor(tx: Tx): Promise<Fil> }> => {
    const rad = await bestall(ena, 'bild', NU);
    laggUpp(rad.path, 'bild');
    const begaran = { tillstandId: rad.id, skapadAv: SKAPARE, nu: NU };
    const prov = await provaUppladdning(lager, await lasTillstand(ena, begaran));
    return { id: rad.id, slutfor: (tx) => slutforUppladdning(tx, { ...begaran, prov }) };
  };

  const ett = await uppladdad();
  const registrerar = await oppen(ena, ett.slutfor);
  const forSen = transaktion(worker, (tx) => skrivGravsten(tx, { tillstandId: ett.id, nu: SENT }));
  await vantar();
  registrerar.slapp();
  const fil = await registrerar.klar;
  assert.equal(await forSen, false);
  assert.deepEqual(await lasFil(ena, ett.id), fil);

  const tva = await uppladdad();
  const gravsten = await oppen(worker, (tx) => skrivGravsten(tx, { tillstandId: tva.id, nu: SENT }));
  const nekas = assert.rejects(transaktion(ena, tva.slutfor), medKod('saknas'));
  await vantar();
  gravsten.slapp();
  assert.equal(await gravsten.klar, true);
  await nekas;
  assert.deepEqual((await lagen(admin)).get(tva.id), { begard: SENT, borta: null });
});
