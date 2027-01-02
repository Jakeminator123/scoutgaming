// En scen som spelaren får se: lasPublikScen, som rollen webb.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Databaspool, Rad } from '@scout/grund-databas';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import { MATT } from '@scout/innehall-bord/matt';
import { ID, NU } from '@scout/prov-fixtur';
import type { Scenrorelse, Spelscen } from '../format.ts';
import { lasAllaScener, lasBolagsval, lasPublikScen, lasScenval } from '../lagring.ts';
import {
  adress, BAKGRUND, baraPublikt, bordet, FILMDEALER, granska, kopiera, laggIn, laggInFilm, medScener, nyFil, nyScen, nyScenversion, nyttId, PLACERING, raden,
  SOM_STILLBILD, somFilm, taBortFil,
} from './hjalp.ts';

const { scen1, scen2 } = ID.scener;

/** Fixturens två rörelser, bakade för dockan. Alla ankare har samma namn och version, så de får samma nummer. */
function rorelserna(nr: 1 | 2): readonly Scenrorelse[] {
  const vila = { namn: 'vila', version: '1' };
  const lika = { kravs: true, fran: vila, till: vila, val: 'forval', hurOfta: null, slutord: null, stamning: null, styrs: false } as const;
  return [
    { ...lika, handling: 'vila', mal: {}, rutor: 90, fil: `/blob/prov/dealer-${nr}/vila.glb` },
    { ...lika, handling: 'ge-kort', mal: { plats: 1, hand: 1, kort: 1 }, rutor: 45, fil: `/blob/prov/dealer-${nr}/kort-1.glb` },
  ];
}
/** Det som en film och en stillbild har i stället för dockans filer och rörelser. */
const UTAN_DOCKA = { filer: { bord: null, dockaTelefon: null }, rorelser: [] };

/** Det en version av fixturens scen ska ge. Id:na läses ur raden, och allt annat står här. */
async function vantad(pool: Databaspool, sceneId: string, version: number, nr: 1 | 2, bakgrund: 1 | 2): Promise<Spelscen> {
  const rad = await raden(pool, 'studio.scene_versions', `scene_id = '${sceneId}' AND version = ${version}`);
  const stol = await raden(pool, 'studio.table_props', "kind = 'stol'");
  return {
    sceneId,
    version,
    dealer: { slag: 'docka', docka: String(rad.dealer_id), version: 1, riggversion: 'rigg-1', fil: `/blob/prov/dealer-${nr}/dator.glb` },
    bord: bordet(rad.table_design_id),
    ...PLACERING,
    bakgrund: BAKGRUND[bakgrund],
    sko: { id: String(rad.shoe_id), namn: 'Sko 1', slag: 'sko', form: MATT.form },
    slask: { id: String(rad.discard_id), namn: 'Slask 1', slag: 'slask', form: MATT.form },
    stol: { id: String(stol.id), namn: 'Stol 1', slag: 'stol', form: MATT.form },
    stillbild: `/public/prov/scen-${nr}.webp`,
    filer: { bord: null, dockaTelefon: `/blob/prov/dealer-${nr}/telefon.glb` },
    rorelser: rorelserna(nr),
  };
}

test('fixturens två scener ger exakt det som ska synas, i båda versionerna', async (t) => {
  const { pool, webb } = await medScener(t);
  for (const [nr, scen] of [[1, scen1], [2, scen2]] as const) {
    for (const version of [1, 2] as const) {
      assert.deepEqual(await lasPublikScen(webb, scen, version, adress), await vantad(pool, scen, version, nr, version), `scen ${nr}, version ${version}`);
    }
  }
});

test('en stillbild och en film går att läsa, och bär inget av dockan', async (t) => {
  const { pool, webb } = await medScener(t);
  const fixturens = await vantad(pool, scen1, 1, 1, 1);
  await laggInFilm(pool, 7);
  await nyScenversion(pool, scen1, 3, SOM_STILLBILD);
  // En riggversion som ligger kvar på en film följer inte med ut.
  await nyScenversion(pool, scen1, 4, { ...somFilm(7), placement: { ...PLACERING, riggversion: 'rigg-1' } });
  assert.deepEqual(await lasPublikScen(webb, scen1, 3, adress), { ...fixturens, ...UTAN_DOCKA, version: 3, dealer: { slag: 'stillbild' } });
  assert.deepEqual(await lasPublikScen(webb, scen1, 4, adress), {
    ...fixturens, ...UTAN_DOCKA, version: 4, dealer: { slag: 'film', filmdealer: FILMDEALER, version: 7 },
  });
});

test('varje slag av bakgrund följer med hel', async (t) => {
  const { pool, webb } = await medScener(t);
  await nyFil(pool, nyttId(1101), 'bakgrunder', 'prov/bakgrund-telefon.webp');
  const { asset_id } = await raden(pool, 'studio.backgrounds', "label = 'Bakgrund 1'");
  const ljus = { riktning: [0, 0.6, 0.8], andel: 0.4, bakom: 1.5, niva: 0.9 };
  const bild = {
    bild: '/blob/prov/bakgrund-1.webp', telefonbild: '/blob/prov/bakgrund-telefon.webp', horisont: 3.5, ljusstyrka: 0.35, oskarpa: 1.25, ljus,
  };
  const bildrad = { asset_id, mobile_asset_id: nyttId(1101), licence: 'licens-1', source: 'källa-1', horizon: 3.5, brightness: 0.35, blur: 1.25, light: ljus };
  const fall: readonly (readonly [Rad, unknown])[] = [
    [{ kind: 'farg', colour: GRONT }, { slag: 'farg', farg: GRONT }],
    [{ kind: 'studio' }, { slag: 'studio' }],
    [{ kind: 'platt', ...bildrad }, { slag: 'platt', ...bild }],
    [{ kind: 'rum', ...bildrad, rotation: -12.5, mirrored: true }, { slag: 'rum', ...bild, vridning: -12.5, speglad: true }],
  ];
  for (const [nr, [rad, visning]] of fall.entries()) {
    const id = nyttId(1110 + nr);
    await laggIn(pool, 'studio.backgrounds', { id, label: `Bakgrund ${nr + 3}`, ...rad });
    await nyScenversion(pool, scen1, 10 + nr, { background_id: id });
    assert.deepEqual((await lasPublikScen(webb, scen1, 10 + nr, adress))?.bakgrund, visning, String(rad.kind));
  }
});

test('en scen som inte går att visa ger null', async (t) => {
  const { pool, webb } = await medScener(t);
  assert.equal(await lasPublikScen(webb, scen1, 99, adress), null, 'en okänd version');
  assert.equal(await lasPublikScen(webb, nyttId(1100), 1, adress), null, 'en okänd scen');

  const annan = { sko: nyttId(1121), slask: nyttId(1122) };
  for (const [slag, id] of Object.entries(annan)) await kopiera(pool, 'studio.table_props', `r.kind = '${slag}'`, { id, table_shape: 'annan-form' });
  const hel = { ...PLACERING, riggversion: 'rigg-1' };
  const fall: Readonly<Record<string, Rad>> = {
    'utan sko': { shoe_id: null },
    'utan slask': { discard_id: null },
    'sko i annan form': { shoe_id: annan.sko },
    'slask i annan form': { discard_id: annan.slask },
    'tom placement': { placement: {} },
    'utan riggversion': { placement: PLACERING },
    'utan mattversion': { placement: { ...hel, mattversion: undefined } },
    'utan platsversion': { placement: { ...hel, platsversion: undefined } },
    'mattversion som inte är text': { placement: { ...hel, mattversion: 1 } },
  };
  // Samma scen utan felet går att läsa, så att det är felet som provas.
  await nyScenversion(pool, scen1, 10, { placement: hel });
  assert.notEqual(await lasPublikScen(webb, scen1, 10, adress), null);
  assert.equal(await lasPublikScen(webb, scen1, 9, adress), null, 'en okänd version före den senaste');
  for (const [nr, [vad, andrat]] of Object.entries(fall).entries()) {
    await nyScenversion(pool, scen1, 11 + nr, andrat);
    assert.equal(await lasPublikScen(webb, scen1, 11 + nr, adress), null, vad);
  }
});

test('ett rum eller en docka utan fil ger null, och bara för scenerna som har filen', async (t) => {
  const { pool, webb } = await medScener(t);
  const gar = async (): Promise<boolean[]> => {
    const svar = [];
    for (const [scen, version] of [[scen1, 1], [scen1, 2], [scen2, 1], [scen2, 2]] as const) svar.push((await lasPublikScen(webb, scen, version, adress)) !== null);
    return svar;
  };
  assert.deepEqual(await gar(), [true, true, true, true]);
  await taBortFil(pool, 'prov/bakgrund-1.webp');
  assert.deepEqual(await gar(), [false, true, false, true]);
  await taBortFil(pool, 'prov/dealer-1/dator.glb');
  assert.deepEqual(await gar(), [false, false, false, true]);
});

test('en fil i det privata lagret har ingen adress: rummet och dockan ger null, och en scen utan dem går att läsa', async (t) => {
  const { pool, webb } = await medScener(t);
  await laggIn(pool, 'studio.backgrounds', { id: nyttId(1131), label: 'Bakgrund 3', kind: 'studio' });
  await nyScenversion(pool, scen1, 3, SOM_STILLBILD);
  await nyScenversion(pool, scen1, 4, { background_id: nyttId(1131) });
  await nyScenversion(pool, scen1, 5, { ...SOM_STILLBILD, background_id: nyttId(1131) });
  assert.equal(await lasPublikScen(webb, scen1, 3, baraPublikt), null, 'rummet är privat');
  assert.equal(await lasPublikScen(webb, scen1, 4, baraPublikt), null, 'dockan är privat');
  assert.equal((await lasPublikScen(webb, scen1, 5, baraPublikt))?.stillbild, '/public/prov/scen-1.webp');
});

test('en stillbild, en telefonbild eller en stol som saknas blir ett tomt fält', async (t) => {
  const { pool, webb } = await medScener(t);
  const fixturens = await vantad(pool, scen1, 1, 1, 1);
  const rum = await raden(pool, 'studio.backgrounds', "label = 'Bakgrund 1'");
  await nyFil(pool, nyttId(1141), 'bakgrunder', 'prov/bakgrund-telefon.webp');
  await nyFil(pool, nyttId(1142), 'bord', 'prov/stol-utan-rad.glb');
  await kopiera(pool, 'studio.backgrounds', `r.id = '${String(rum.id)}'`, { id: nyttId(1143), mobile_asset_id: nyttId(1141) });

  await nyScenversion(pool, scen1, 3, { still_asset_id: null, chair_asset_id: null });
  assert.deepEqual(await lasPublikScen(webb, scen1, 3, adress), { ...fixturens, version: 3, stillbild: null, stol: null });
  // Stolens fil finns, men inget tillbehör har den.
  await nyScenversion(pool, scen1, 4, { chair_asset_id: nyttId(1142), background_id: nyttId(1143) });
  const medTelefonbild = { ...fixturens, version: 4, stol: null, bakgrund: { ...fixturens.bakgrund, telefonbild: '/blob/prov/bakgrund-telefon.webp' } };
  assert.deepEqual(await lasPublikScen(webb, scen1, 4, adress), medTelefonbild);

  await taBortFil(pool, 'prov/bakgrund-telefon.webp');
  await taBortFil(pool, 'prov/scen-1.webp');
  assert.deepEqual(await lasPublikScen(webb, scen1, 4, adress), { ...medTelefonbild, stillbild: null, bakgrund: fixturens.bakgrund });
});

test('stolen är den äldsta stolen med scenens fil, också när en äldre sko har samma fil', async (t) => {
  const { pool, webb } = await medScener(t);
  const vantar = await vantad(pool, scen1, 1, 1, 1);
  const { id, asset_id } = await raden(pool, 'studio.table_props', "kind = 'stol'");
  const dygn = (antal: number): Date => new Date(NU.getTime() + antal * 86_400_000);
  await kopiera(pool, 'studio.table_props', "r.kind = 'sko'", { id: nyttId(1161), asset_id, created_at: dygn(-100) });
  await kopiera(pool, 'studio.table_props', `r.id = '${String(id)}'`, { id: nyttId(1162), label: 'Stol 2', created_at: dygn(100) });
  assert.deepEqual(await lasPublikScen(webb, scen1, 1, adress), vantar);
});

test('en scen läses också när den är pensionerad och dess docka har underkänts', async (t) => {
  const { pool, webb } = await medScener(t);
  const innan = await vantad(pool, scen1, 1, 1, 1);
  await pool.query("UPDATE studio.scenes SET status = 'retired' WHERE id = $1", [scen1]);
  if (innan.dealer.slag === 'docka') await granska(pool, 'dealer_versions', innan.dealer.docka, 1, 'rejected');
  assert.deepEqual(await lasPublikScen(webb, scen1, 1, adress), innan);
});

test('inget svar bär person, källa, licens, underlag, anmärkning eller en extra nyckel ur placement', async (t) => {
  const { pool, webb } = await medScener(t);
  await laggInFilm(pool, 1);
  // Allt privat heter privat- något. Fixturens egna underlag prövas också.
  await laggIn(pool, 'studio.persons', { id: nyttId(1151), slug: 'privat-person', label: 'privat-person', created_by: ID.konton.scout });
  await pool.query('UPDATE studio.dealers SET person_id = $1', [nyttId(1151)]);
  await pool.query("UPDATE studio.motion_versions SET remarks = 'privat-anmarkning'");
  const rum = await raden(pool, 'studio.backgrounds', "label = 'Bakgrund 1'");
  await kopiera(pool, 'studio.backgrounds', `r.id = '${String(rum.id)}'`, { id: nyttId(1152), source: 'privat-kalla', licence: 'privat-licens' });
  const extra = { background_id: nyttId(1152), placement: { ...PLACERING, riggversion: 'rigg-1', extra: 'privat-nyckel' } };
  await nyScenversion(pool, scen1, 3, extra);
  await nyScen(pool, nyttId(1153), 'scen-3', { ...somFilm(1), ...extra });
  await pool.query('UPDATE publish.operator_scenes SET operator_id = $1 WHERE scene_id = $2', [ID.bolag.b, scen2]);
  await laggIn(pool, 'publish.operator_scenes', { operator_id: ID.bolag.a, scene_id: nyttId(1153), granted_by: ID.konton.scout });

  const val = await lasBolagsval(webb, ID.bolag.a, adress);
  assert.equal(val.dealers.length, 2);
  const svar = [
    await lasPublikScen(webb, scen1, 3, adress), await lasPublikScen(webb, nyttId(1153), 1, adress),
    await lasScenval(webb, [scen1, nyttId(1153)], adress), await lasAllaScener(webb, adress), val,
  ];
  for (const ett of svar) {
    assert.ok(ett !== null && (!Array.isArray(ett) || ett.length > 0));
    assert.doesNotMatch(JSON.stringify(ett), /privat-|källa-1|licens-1|tung\.glb|rigg-1\.json|prov\/(?:vila|kort-1)\.json/);
  }
});
