// Får en låst scen läggas ut? lasScenunderlag som rollerna webb och studio, och provaScen på det den läste.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, type Rad, SakertFel, transaktion } from '@scout/grund-databas';
import { MATT } from '@scout/innehall-bord/matt';
import { ID } from '@scout/prov-fixtur';
import { provaScen } from '../kontroll.ts';
import { lasScenunderlag } from '../lagring.ts';
import {
  bordet, type Delar, kopiera, laggIn, laggInDelar, laggInFilm, medScener, nyFil, nyScen, nyScenversion, nyttBord, nyttId, nyttRum, nyttTillbehor, PLACERING,
  SOM_STILLBILD, somFilm, taBortFil,
} from './hjalp.ts';

const { scen1 } = ID.scener;
const SCEN = nyttId(1301);
const FORM_2 = 'form-2';
const KRAV = { handlingar: ['ge-kort'], tider: { insatsMs: 15_000, beslutMs: 15_000, ledMs: 0, kortMs: 500 } };
const FARG = { slag: 'farg', farg: '#00b140' };

const las = (pool: Databaspool, version: number, valtBord: string | null = null, sceneId = SCEN) =>
  transaktion(pool, (tx) => lasScenunderlag(tx, sceneId, version, valtBord), { lage: 'las' });
const provad = async (pool: Databaspool, version: number, valtBord: string | null = null, sceneId = SCEN) =>
  provaScen(await las(pool, version, valtBord, sceneId), KRAV);

/** Scenversionens rad: en stillbild utan stol och bild. */
const stillbild = (d: Delar, andrat: Rad = {}): Rad => ({
  ...SOM_STILLBILD, table_design_id: d.bord, background_id: d.bakgrund, shoe_id: d.sko, discard_id: d.slask, chair_asset_id: null,
  still_asset_id: null, ...andrat,
});

test('en hel stillbild går att lägga ut, och både webb och studio läser samma underlag', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const delar = await laggInDelar(pool);
  await nyScen(pool, SCEN, 'Scen 3', stillbild(delar));
  const underlag = await las(webb, 1);
  assert.deepEqual(underlag, {
    sceneId: SCEN, version: 1, slag: 'stillbild', rattighet: 'cleared', bordsform: MATT.form, valtBordsform: null, raderade: [], privata: [],
    scen: {
      sceneId: SCEN, version: 1, dealer: { slag: 'stillbild' }, bord: bordet(delar.bord), ...PLACERING, bakgrund: FARG,
      sko: { id: delar.sko, namn: 'Sko 1', slag: 'sko', form: MATT.form }, slask: { id: delar.slask, namn: 'Slask 1', slag: 'slask', form: MATT.form },
      stol: null, stillbild: null,
    },
  });
  assert.deepEqual(await las(studio, 1), underlag);
  assert.deepEqual(provaScen(underlag, KRAV), {
    sceneId: SCEN, sceneVersion: 1, godkand: true, rattighet: 'cleared', dealer: 'stillbild', bordsform: MATT.form, valtBordsform: null, brister: [],
  });
});

test('varje brist i en scen nekas', async (t) => {
  const { pool, webb } = await medScener(t);
  const delar = await laggInDelar(pool);
  await laggIn(pool, 'studio.scenes', { id: SCEN, label: 'Scen 3', created_by: ID.konton.scout });
  const sko2 = nyttId(1310);
  await laggIn(pool, 'studio.table_props', { id: sko2, kind: 'sko', label: 'Sko 2', table_shape: FORM_2, cameras: ['kamera-1'] });
  const losStol = nyttId(1311);
  await nyFil(pool, losStol, 'bord', 'prov/los-stol.glb', 'public');
  const fall: readonly (readonly [Rad, readonly string[]])[] = [
    [{ shoe_id: null }, ['Skon saknas eller har fel form.']],
    [{ discard_id: null }, ['Slasken saknas eller har fel form.']],
    [{ shoe_id: sko2 }, ['Skon passar inte bordet: de har olika form.']],
    [{ table_design_id: await nyttBord(pool, 1312, { felt: 'grön' }) }, ['Bordet: färgen på filten ska skrivas som #1a7f4b.']],
    [{ placement: { platsversion: PLACERING.platsversion } }, ['Scenen: versionen av måtten ska vara 1 till 80 små bokstäver a till z, siffror och bindestreck.']],
    [{ chair_asset_id: losStol }, ['Stolen saknas eller har fel form.']],
  ];
  for (const [nr, [andrat, brister]] of fall.entries()) {
    await kopieraScen(pool, nr + 1, stillbild(delar, andrat));
    const svar = await provad(webb, nr + 1);
    assert.deepEqual([svar.godkand, svar.brister], [false, brister]);
  }
});

test('en raderad fil nekas i varje del', async (t) => {
  const { pool, webb } = await medScener(t);
  const delar = await laggInDelar(pool);
  const [bord, still] = [nyttId(1401), nyttId(1402)];
  await nyFil(pool, bord, 'bord', 'prov/bord.glb', 'public');
  await nyFil(pool, still, 'scener', 'prov/still.webp', 'public');
  await nyScen(pool, SCEN, 'Scen 3', stillbild(delar, {
    table_design_id: await nyttBord(pool, 1410, { asset_id: bord }), background_id: await nyttRum(pool, 1420),
    shoe_id: (await nyttTillbehor(pool, 1430, 'sko')).id, discard_id: (await nyttTillbehor(pool, 1440, 'slask')).id,
    chair_asset_id: (await nyttTillbehor(pool, 1450, 'stol')).fil, still_asset_id: still,
  }));
  const hel = await provad(webb, 1);
  assert.deepEqual([hel.godkand, hel.brister], [true, []]);

  // En fil i taget. Raderade filer kommer aldrig tillbaka, så listan växer.
  const delarna = [
    ['prov/still.webp', 'stillbilden'], ['prov/1450-stol.glb', 'stolen'], ['prov/1440-slask.glb', 'slasken'],
    ['prov/1430-sko.glb', 'skon'], ['prov/bord.glb', 'bordet'], ['prov/1420-telefon.webp', 'telefonens bakgrund'],
    ['prov/1420-dator.webp', 'bakgrunden'],
  ] as const;
  const vantat: string[] = [];
  for (const [path, del] of delarna) {
    await taBortFil(pool, path);
    vantat.unshift(del);
    assert.deepEqual((await las(webb, 1)).raderade, vantat, del);
    const svar = await provad(webb, 1);
    assert.equal(svar.godkand, false, del);
    assert.ok(svar.brister.includes(`Filen till ${del} är borta.`), del);
  }
});

test('en fil utanför det publika lagret nekas i varje del', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const delar = await laggInDelar(pool);
  await laggIn(pool, 'studio.scenes', { id: SCEN, label: 'Scen 3', created_by: ID.konton.scout });
  const [bord, still, telefon] = [nyttId(1701), nyttId(1702), nyttId(1712)];
  await nyFil(pool, bord, 'bord', 'prov/privat-bord.glb', 'blob');
  await nyFil(pool, still, 'scener', 'prov/privat-still.webp', 'blob');
  await nyFil(pool, telefon, 'bakgrunder', 'prov/privat-telefon.webp', 'blob');
  const valt = await nyttBord(pool, 1703, { asset_id: bord });
  const halvprivat = nyttId(1715);
  await kopiera(pool, 'studio.backgrounds', `r.id = '${await nyttRum(pool, 1720)}'`, { id: halvprivat, label: 'Rum 1715', mobile_asset_id: telefon });
  const fall: readonly (readonly [Rad, readonly string[]])[] = [
    [{ background_id: await nyttRum(pool, 1730, 'blob') }, ['bakgrunden', 'telefonens bakgrund']],
    [{ background_id: halvprivat }, ['telefonens bakgrund']],
    [{ table_design_id: valt }, ['bordet']],
    [{ shoe_id: (await nyttTillbehor(pool, 1740, 'sko', 'blob')).id }, ['skon']],
    [{ discard_id: (await nyttTillbehor(pool, 1750, 'slask', 'blob')).id }, ['slasken']],
    [{ chair_asset_id: (await nyttTillbehor(pool, 1760, 'stol', 'blob')).fil }, ['stolen']],
    [{ still_asset_id: still }, ['stillbilden']],
  ];
  const nekas = async (version: number, vantat: readonly string[], valtBord: string | null = null): Promise<void> => {
    for (const pooler of [webb, studio]) {
      const { privata, raderade } = await las(pooler, version, valtBord);
      assert.deepEqual([privata, raderade], [vantat, []]);
      const svar = await provad(pooler, version, valtBord);
      assert.equal(svar.godkand, false, vantat.join());
      for (const del of vantat) assert.ok(svar.brister.includes(`Filen till ${del} ligger inte där spelaren kan hämta den.`), del);
    }
  };
  for (const [nr, [andrat, vantat]] of fall.entries()) {
    await kopieraScen(pool, nr + 1, stillbild(delar, andrat));
    await nekas(nr + 1, vantat);
  }
  // En hel scen, men med ett valt bord vars 3D-fil är privat.
  const hel = fall.length + 1;
  await kopieraScen(pool, hel, stillbild(delar));
  assert.equal((await provad(webb, hel)).godkand, true);
  await nekas(hel, ['det valda bordet'], valt);
});

test('bordet som bolaget valde ger sin form, och en raderad fil i det nekas', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const delar = await laggInDelar(pool);
  await nyScen(pool, SCEN, 'Scen 3', stillbild(delar));
  await nyFil(pool, nyttId(1501), 'bord', 'prov/valt-bord.glb', 'public');
  const valt = await nyttBord(pool, 1502, { asset_id: nyttId(1501), table_shape: FORM_2 });
  // Bordet står i en annan låst scen. Det är därifrån bolaget får välja det.
  await nyScen(pool, nyttId(1503), 'Scen 4', stillbild(delar, { table_design_id: valt }));
  for (const pooler of [webb, studio]) {
    const svar = await provad(pooler, 1, valt);
    assert.deepEqual([svar.godkand, svar.bordsform, svar.valtBordsform, svar.brister], [true, MATT.form, FORM_2, []]);
  }
  assert.equal((await provad(webb, 1, delar.bord)).valtBordsform, MATT.form, 'scenens eget bord, valt');
  await taBortFil(pool, 'prov/valt-bord.glb');
  const nekad = await provad(webb, 1, valt);
  assert.deepEqual([nekad.godkand, nekad.brister], [false, ['Filen till det valda bordet är borta.']]);
  assert.equal((await provad(webb, 1)).godkand, true, 'utan valet är scenen hel');
});

test('ett bord vars fil ingen låst scen visar går inte att välja', async (t) => {
  const { pool, webb } = await medScener(t);
  await nyScen(pool, SCEN, 'Scen 3', stillbild(await laggInDelar(pool)));
  await nyFil(pool, nyttId(1511), 'bord', 'prov/ovisat-bord.glb', 'public');
  const { brister } = await provad(webb, 1, await nyttBord(pool, 1512, { asset_id: nyttId(1511) }));
  assert.deepEqual(brister, ['Filen till det valda bordet är borta.']);
});

test('en okänd scenversion, ett okänt bord och fel form ger saknas, och transaktionen lever vidare', async (t) => {
  const { pool, webb } = await medScener(t);
  await nyScen(pool, SCEN, 'Scen 3', stillbild(await laggInDelar(pool)));
  const fall: readonly (readonly [string, number, string | null])[] = [
    [SCEN, 2, null], [nyttId(1599), 1, null], [SCEN, 1, nyttId(1599)],
    ['scen', 1, null], [SCEN, 1, ''], [SCEN, 0, null], [SCEN, 1.5, null], [SCEN, 2 ** 31, null],
  ];
  await transaktion(webb, async (tx) => {
    for (const [scen, version, bord] of fall) {
      await assert.rejects(lasScenunderlag(tx, scen, version, bord), (fel) => fel instanceof SakertFel && fel.kod === 'saknas' && fel.status === 404, `${scen} ${version} ${bord}`);
    }
    assert.equal((await lasScenunderlag(tx, SCEN, 1, null)).version, 1);
  }, { lage: 'las' });
});

test('en docka och en film nekas tills vidare, men slaget och rätten kommer ur raderna', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  await laggInFilm(pool, 7);
  await nyScenversion(pool, scen1, 3, somFilm(7));
  for (const pooler of [webb, studio]) {
    const [docka, film] = [await provad(pooler, 1, null, scen1), await provad(pooler, 3, null, scen1)];
    assert.deepEqual([docka.dealer, docka.godkand, docka.rattighet], ['docka', false, 'cleared']);
    assert.deepEqual([film.dealer, film.godkand, film.rattighet], ['film', false, 'cleared']);
    assert.ok(docka.brister.includes('En scen med en docka går inte att lägga ut än.'));
    assert.ok(film.brister.includes('En scen med en filmad dealer går inte att lägga ut än.'));
  }
});

/** En version till av provets scen, med fixturens första scen som mall. */
const kopieraScen = (pool: Databaspool, version: number, rad: Rad): Promise<void> => nyScenversion(pool, scen1, version, { scene_id: SCEN, ...rad });
