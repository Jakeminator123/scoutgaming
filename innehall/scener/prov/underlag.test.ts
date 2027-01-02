// Får en låst scen läggas ut? lasScenunderlag som rollerna webb och studio, och provaScen på det den läste.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, type Rad, SakertFel, transaktion } from '@scout/grund-databas';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import { MATT } from '@scout/innehall-bord/matt';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { uppgifter } from '@scout/innehall-rorelsescheman/kontroll';
import { ID } from '@scout/prov-fixtur';
import { provaScen } from '../kontroll.ts';
import { frysDocka, lasScenunderlag, lasScenval } from '../lagring.ts';
import {
  adress, bordet, type Delar, dockscenen, fixturdocka, granska, kopiera, laggIn, laggInDelar, laggInFilm, medScener, nyFil, nyScen, nyScenversion, nyttBord, nyttId, nyttRum,
  nyttTillbehor, PLACERING, publikDocka, raden, rorelsensRatt, SOM_STILLBILD, somFilm, taBortFil,
} from './hjalp.ts';

const { scen1 } = ID.scener;
const SCEN = nyttId(1301);
const FORM_2 = 'form-2';
/** Fixturens schema har vila och ett enda kort, så täckningen av korten provas för sig. */
const KRAV = { handlingar: ['vila'], tider: { insatsMs: 15_000, beslutMs: 15_000, ledMs: 0, kortMs: 500 } };
const medKrav = (...handlingar: readonly string[]) => ({ ...KRAV, handlingar });
const FARG = { slag: 'farg', farg: GRONT };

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
    docka: null, nyare: null,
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

test('en film nekas tills vidare, men slaget och rätten kommer ur raderna', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  await laggInFilm(pool, 7);
  await nyScenversion(pool, scen1, 3, somFilm(7));
  for (const pooler of [webb, studio]) {
    assert.equal((await las(pooler, 3, null, scen1)).docka, null);
    const film = await provad(pooler, 3, null, scen1);
    assert.deepEqual([film.dealer, film.godkand, film.rattighet], ['film', false, 'cleared']);
    assert.ok(film.brister.includes('En scen med en filmad dealer går inte att lägga ut än.'));
  }
});

// Dockan ---------------------------------------------------------------------------------------------------------------

/** Scenversionens rad: dockans version med provets delar, utan stol och bild. Schemat är fixturens: vila och ge-kort. */
const medDocka = (d: Delar, dealer_id: string, dealer_version: number, andrat: Rad = {}): Rad => ({
  dealer_id, dealer_version, table_design_id: d.bord, background_id: d.bakgrund, shoe_id: d.sko, discard_id: d.slask, chair_asset_id: null,
  still_asset_id: null, ...andrat,
});
const [VILA, KORT_1] = [{ handling: 'vila', mal: {} }, { handling: 'ge-kort', mal: { plats: 1, hand: 1, kort: 1 } }];
const KLARA = [{ ...VILA, lage: 'klar' }, { ...KORT_1, lage: 'klar' }];
const UPPGIFTER = uppgifter(STANDARD_1);
/** Korten i standard-1, i schemats ordning. */
const KORTEN = UPPGIFTER.filter(({ handling }) => handling === 'ge-kort');
const SAKNAR_VILA = 'Dockan saknar en rörelse: vila.';

test('en hel docka går att lägga ut, och slaget, rätten och båda bordens form kommer ur raderna', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const [delar, dealer] = [await laggInDelar(pool), await fixturdocka(pool, 1)];
  await publikDocka(pool, 2000, dealer, 2);
  await nyScen(pool, SCEN, 'Scen 3', medDocka(delar, dealer, 2));
  const valt = await nyttBord(pool, 2010, { table_shape: FORM_2 });
  for (const pooler of [webb, studio]) {
    const { scen, ...underlag } = await las(pooler, 1, valt);
    assert.deepEqual(underlag, {
      sceneId: SCEN, version: 1, slag: 'docka', rattighet: 'cleared', bordsform: MATT.form, valtBordsform: FORM_2, raderade: [], privata: [],
      docka: { godkand: true, rorelser: KLARA, uppgifter: UPPGIFTER }, nyare: null,
    });
    assert.deepEqual((scen as { dealer: unknown }).dealer, {
      slag: 'docka', docka: dealer, version: 2, riggversion: 'rigg-1', fil: '/prov/2000-dator.glb',
    });
    assert.deepEqual(await provad(pooler, 1, valt), {
      sceneId: SCEN, sceneVersion: 1, godkand: true, rattighet: 'cleared', dealer: 'docka', bordsform: MATT.form, valtBordsform: FORM_2, brister: [],
    });
  }
  await rorelsensRatt(pool, 'kort-1', 'blocked');
  assert.equal((await provad(webb, 1)).rattighet, 'blocked');
});

test('en raderad docka, telefondocka eller rörelse nekas', async (t) => {
  const { pool, webb } = await medScener(t);
  const [delar, dealer] = [await laggInDelar(pool), await fixturdocka(pool, 1)];
  const fall = [
    ['telefon', ['Filen till dockan för telefon är borta.']],
    ['vila', ['Filen till en rörelse är borta.', SAKNAR_VILA]],
    ['dator', ['Filen till dockan är borta.', 'Dealern: dockans fil saknar en adress som går att använda.']],
  ] as const;
  await laggIn(pool, 'studio.scenes', { id: SCEN, label: 'Scen 3', created_by: ID.konton.scout });
  for (const [nr, [del, brister]] of fall.entries()) {
    await publikDocka(pool, 2000 + nr * 10, dealer, 2 + nr);
    await kopieraScen(pool, nr + 1, medDocka(delar, dealer, 2 + nr));
    assert.deepEqual((await provad(webb, nr + 1)).brister, [], `${del} finns`);
    await taBortFil(pool, `prov/${2000 + nr * 10}-${del}.glb`);
    const svar = await provad(webb, nr + 1);
    assert.deepEqual([svar.godkand, svar.brister], [false, brister], del);
  }
  // En rad utan telefonens fil har aldrig haft någon. Webben ser inte skillnaden, och spelaren får den inte heller.
  await kopiera(pool, 'studio.dealer_versions', `r.dealer_id = '${dealer}' AND r.version = 2`, { version: 9, play_mobile_asset_id: null });
  await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${dealer}' AND r.dealer_version = 2`, { dealer_version: 9 });
  await kopieraScen(pool, 4, medDocka(delar, dealer, 9));
  assert.deepEqual((await las(webb, 4)).raderade, ['dockan för telefon']);
});

test('en rörelse som inte är bakad, och en docka eller rörelse i det privata lagret, nekas', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const [delar, dealer] = [await laggInDelar(pool), await fixturdocka(pool, 1)];
  const privat = (vad: string): string => `Filen till ${vad} ligger inte där spelaren kan hämta den.`;
  const fall: readonly (readonly [Parameters<typeof publikDocka>[4], readonly string[], readonly string[]])[] = [
    [{ bakade: ['kort-1'] }, [], ['En rörelse är inte gjord för dockan än.', SAKNAR_VILA]],
    [{ privat: 'vila' }, [], [privat('en rörelse'), SAKNAR_VILA]],
    [{ privat: 'telefon' }, ['dockan för telefon'], [privat('dockan för telefon')]],
    [{ privat: 'dator' }, ['dockan'], [privat('dockan'), 'Dealern: dockans fil saknar en adress som går att använda.']],
  ];
  await laggIn(pool, 'studio.scenes', { id: SCEN, label: 'Scen 3', created_by: ID.konton.scout });
  for (const [nr, [val, privata, brister]] of fall.entries()) {
    await publikDocka(pool, 2000 + nr * 10, dealer, 2 + nr, val);
    await kopieraScen(pool, nr + 1, medDocka(delar, dealer, 2 + nr));
    for (const pooler of [webb, studio]) {
      assert.deepEqual((await las(pooler, nr + 1)).privata, privata);
      const svar = await provad(pooler, nr + 1);
      assert.deepEqual([svar.godkand, svar.brister], [false, brister], brister[0]);
    }
  }
});

test('en bortvald rörelse behöver ingen fil men räknas inte heller, och ett schema utan rader nekas', async (t) => {
  const { pool, webb } = await medScener(t);
  const [delar, dealer] = [await laggInDelar(pool), await fixturdocka(pool, 1)];
  await publikDocka(pool, 2000, dealer, 2, { bakade: ['vila'] });
  const { schedule_id } = await raden(pool, 'studio.scene_versions', `scene_id = '${scen1}' AND version = 1`);
  const rader = `r.schedule_id = '${String(schedule_id)}' AND r.schedule_version = 1`;
  for (const version of [2, 3]) {
    await kopiera(pool, 'studio.motion_schedules', `r.id = '${String(schedule_id)}' AND r.version = 1`, { version });
  }
  await kopiera(pool, 'studio.motion_schedule_items', `${rader} AND r.action = 'vila'`, { schedule_version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', `${rader} AND r.action = 'ge-kort'`, { schedule_version: 2, choice: 'bortvald' });
  await nyScen(pool, SCEN, 'Scen 3', medDocka(delar, dealer, 2, { schedule_version: 2 }));
  const underlag = await las(webb, 1);
  assert.deepEqual(underlag.docka?.rorelser, [{ ...VILA, lage: 'klar' }]);
  assert.deepEqual(provaScen(underlag, medKrav('ge-kort')).brister, [`Dockan saknar ${KORTEN.length} rörelser: ge kort 1 till plats 1, och ${KORTEN.length - 1} till.`]);
  assert.equal(provaScen(underlag, KRAV).godkand, true);
  await kopieraScen(pool, 2, medDocka(delar, dealer, 2, { schedule_version: 3 }));
  assert.deepEqual((await provad(webb, 2)).brister, ['Dockan har inga rörelser.', SAKNAR_VILA]);
});

test('täckningen prövas mot varje kort i standard-1, och ett bakat men bortvalt kort räknas inte', async (t) => {
  const { pool, webb } = await medScener(t);
  const [delar, dealer] = [await laggInDelar(pool), await fixturdocka(pool, 1)];
  await publikDocka(pool, 2000, dealer, 2);
  await nyScen(pool, SCEN, 'Scen 3', medDocka(delar, dealer, 2));
  const { schedule_id } = await raden(pool, 'studio.scene_versions', `scene_id = '${scen1}' AND version = 1`);
  const rader = `r.schedule_id = '${String(schedule_id)}' AND r.schedule_version = 1`;
  await kopiera(pool, 'studio.motion_schedules', `r.id = '${String(schedule_id)}' AND r.version = 1`, { version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', `${rader} AND r.action = 'vila'`, { schedule_version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', `${rader} AND r.action = 'ge-kort'`, { schedule_version: 2, choice: 'bortvald' });
  // Läses innan nästa version finns, för den gör den första inaktuell.
  const med = await las(webb, 1);
  await kopieraScen(pool, 2, medDocka(delar, dealer, 2, { schedule_version: 2 }));
  const utan = await las(webb, 2);

  // Fixturens docka kan ett enda kort. Resten av korten i standard-1 är luckor.
  const [forst] = KORTEN.filter(({ mal }) => !(mal.plats === 1 && mal.kort === 1));
  assert.ok(forst?.mal.kort && KORTEN.length > 2);
  const vart = forst.mal.plats ? `plats ${forst.mal.plats}` : 'dealern';
  assert.deepEqual(provaScen(med, medKrav('ge-kort')).brister, [`Dockan saknar ${KORTEN.length - 1} rörelser: ge kort ${forst.mal.kort} till ${vart}, och ${KORTEN.length - 2} till.`]);
  // När bara det kortet behövs räcker det, men inte när det är bortvalt.
  const baraKortet = (underlag: typeof med) => provaScen({ ...underlag, docka: { ...underlag.docka!, uppgifter: [KORT_1] } }, medKrav('ge-kort')).brister;
  assert.deepEqual([baraKortet(med), baraKortet(utan)], [[], ['Dockan saknar en rörelse: ge kort 1 till plats 1.']]);
});

test('rörelsens mål kommer ur schemats rad, och ett tomt fält är inte med', async (t) => {
  const { pool, webb } = await medScener(t);
  const [delar, dealer] = [await laggInDelar(pool), await fixturdocka(pool, 1)];
  await publikDocka(pool, 2000, dealer, 2);
  const { schedule_id } = await raden(pool, 'studio.scene_versions', `scene_id = '${scen1}' AND version = 1`);
  await kopiera(pool, 'studio.motion_schedules', `r.id = '${String(schedule_id)}' AND r.version = 1`, { version: 2 });
  const malen: readonly (readonly [Rad, object])[] = [
    [{ seat: 7, hand: 4, card: 11, direction: null }, { plats: 7, hand: 4, kort: 11 }],
    [{ seat: null, hand: null, card: 3, direction: null }, { kort: 3 }],
    [{ seat: 2, hand: null, card: null, direction: 'in' }, { plats: 2, riktning: 'in' }],
  ];
  for (const [position, [rad]] of malen.entries()) {
    await kopiera(pool, 'studio.motion_schedule_items', `r.schedule_id = '${String(schedule_id)}' AND r.schedule_version = 1 AND r.action = 'ge-kort'`, { schedule_version: 2, position, ...rad });
  }
  await nyScen(pool, SCEN, 'Scen 3', medDocka(delar, dealer, 2, { schedule_version: 2 }));
  assert.deepEqual((await las(webb, 1)).docka?.rorelser, malen.map(([, mal]) => ({ handling: 'ge-kort', mal, lage: 'klar' })));
});

test('en docka som väntar på granskning nekas, och räknas som scenens nyare version först när den är godkänd', async (t) => {
  const { pool, webb } = await medScener(t);
  const [delar, dealer] = [await laggInDelar(pool), await fixturdocka(pool, 1)];
  await publikDocka(pool, 2000, dealer, 2);
  await nyScen(pool, SCEN, 'Scen 3', medDocka(delar, dealer, 2));
  const ogranskad = { review: 'pending', reviewed_by: null, reviewed_at: null };
  await kopiera(pool, 'studio.dealer_versions', `r.dealer_id = '${dealer}' AND r.version = 2`, { version: 3, ...ogranskad });
  await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${dealer}' AND r.dealer_version = 2`, { dealer_version: 3 });
  await kopieraScen(pool, 2, medDocka(delar, dealer, 3));
  assert.deepEqual([(await provad(webb, 1)).brister, (await provad(webb, 2)).brister], [[], ['Dockan är inte godkänd.']]);
  await granska(pool, 'dealer_versions', dealer, 3, 'rejected');
  assert.deepEqual([(await provad(webb, 1)).brister, (await provad(webb, 2)).brister], [[], ['Dockan är inte godkänd.']], 'underkänd');
  await granska(pool, 'dealer_versions', dealer, 3, 'approved');
  // En stillbild har ingen dealer att godkänna och räknas direkt. Numret är den högstas.
  assert.equal((await las(webb, 1)).nyare, 2);
  await kopieraScen(pool, 3, stillbild(delar));
  assert.deepEqual([(await las(webb, 1)).nyare, (await las(webb, 2)).nyare, (await las(webb, 3)).nyare], [3, 3, null]);
  const gammal = await provad(webb, 1);
  assert.deepEqual([gammal.godkand, gammal.brister], [false, ['Scenen har fått en nyare version. Välj den igen.']]);
});

test('spärras en rörelse i den nya versionen går den förra att lägga ut igen, och listan visar den', async (t) => {
  const { pool, webb, studio } = await medScener(t);
  const [delar, dealer] = [await laggInDelar(pool), await fixturdocka(pool, 1)];
  await publikDocka(pool, 2000, dealer, 2);
  const forst = await dockscenen(pool, SCEN, 1, delar, dealer, 2);
  // Rörelsen kort-1 i en version till, bakad för samma docka, och ett schema som spelar den i stället för den förra.
  const { id: kort } = await raden(pool, 'studio.motions', "slug = 'kort-1'");
  const [detta, schemat] = [`r.motion_id = '${String(kort)}'`, `r.schedule_id = '${forst.schema.id}' AND r.schedule_version = 1`];
  await kopiera(pool, 'studio.motion_versions', `${detta} AND r.version = 1`, { version: 2 });
  await kopiera(pool, 'studio.motion_bakes', `${detta} AND r.dealer_id = '${dealer}' AND r.dealer_version = 2`, { motion_version: 2 });
  await kopiera(pool, 'studio.motion_schedules', `r.id = '${forst.schema.id}' AND r.version = 1`, { version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', `${schemat} AND ${detta}`, { schedule_version: 2, motion_version: 2 });
  await kopiera(pool, 'studio.motion_schedule_items', `${schemat} AND NOT ${detta}`, { schedule_version: 2 });
  await laggIn(pool, 'studio.scenes', { id: SCEN, label: 'Scen 3', created_by: ID.konton.scout });
  await transaktion(studio, async (tx) => {
    await frysDocka(tx, forst);
    await frysDocka(tx, { ...forst, version: 2, schema: { ...forst.schema, version: 2 } });
  });
  const ratten = (version: number, rights: string) =>
    pool.query('UPDATE studio.motion_versions SET rights = $3 WHERE motion_id = $1 AND version = $2', [kort, version, rights]);
  /** Vad prövningen säger om de två versionerna, och vilken version listan visar. */
  const laget = async () => {
    const provade = [await provad(webb, 1), await provad(webb, 2)].map(({ godkand, rattighet }) => [godkand, rattighet]);
    const [listad] = await lasScenval(webb, [SCEN], adress);
    return [...provade, [listad?.version, listad?.rattighet]];
  };
  const NYAST = [[false, 'cleared'], [true, 'cleared'], [2, 'cleared']];
  assert.deepEqual(await laget(), NYAST);
  await ratten(2, 'blocked');
  assert.deepEqual(await laget(), [[true, 'cleared'], [true, 'blocked'], [1, 'cleared']], 'den förra gäller igen');
  await ratten(2, 'cleared');
  assert.deepEqual(await laget(), NYAST, 'spärren är hävd');
  for (const version of [1, 2]) await ratten(version, 'blocked');
  assert.deepEqual(await laget(), [[true, 'blocked'], [true, 'blocked'], [2, 'blocked']], 'allt är spärrat, och den senaste visas med märket');
});

test('dealerns lås tas delat bara när transaktionen skriver, och en stillbild tar inget', async (t) => {
  const { pool, webb } = await medScener(t);
  await laggInFilm(pool, 7);
  await nyScenversion(pool, scen1, 3, somFilm(7));
  await nyScenversion(pool, scen1, 4, SOM_STILLBILD);
  const { film_dealer_id } = await raden(pool, 'studio.scene_versions', `scene_id = '${scen1}' AND version = 3`);
  const dockan = await fixturdocka(pool, 1);
  const lasen = (version: number, lage: 'las' | 'skriv') => transaktion(webb, async (tx) => {
    await lasScenunderlag(tx, scen1, version, null);
    // Klass 11 är dealern, och numret är hashen av id:t.
    const { rows } = await tx.query(
      `SELECT classid::integer AS klass, objid::bigint = hashtext($1)::bigint & 4294967295 AS ratt, mode AS lage
      FROM pg_locks WHERE locktype = 'advisory' AND granted`,
      [version === 3 ? film_dealer_id : dockan],
    );
    return rows;
  }, { lage });
  const delat = [{ klass: 11, ratt: true, lage: 'ShareLock' }];
  assert.deepEqual([await lasen(1, 'skriv'), await lasen(3, 'skriv'), await lasen(4, 'skriv')], [delat, delat, []]);
  for (const version of [1, 3, 4]) assert.deepEqual(await lasen(version, 'las'), [], `version ${version} i läsläge`);
});

test('i en skrivande transaktion ger en okänd scenversion och ett okänt bord också saknas', async (t) => {
  const { webb } = await medScener(t);
  await transaktion(webb, async (tx) => {
    for (const [scen, version, bord] of [[scen1, 99, null], [nyttId(1599), 1, null], [scen1, 1, nyttId(1599)]] as const) {
      await assert.rejects(lasScenunderlag(tx, scen, version, bord), { kod: 'saknas', status: 404 }, `${scen} ${version} ${bord}`);
    }
    assert.equal((await lasScenunderlag(tx, scen1, 1, null)).version, 1);
  });
});

/** En version till av provets scen, med fixturens första scen som mall. */
const kopieraScen = (pool: Databaspool, version: number, rad: Rad): Promise<void> => nyScenversion(pool, scen1, version, { scene_id: SCEN, ...rad });
