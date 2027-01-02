// Det ett bolag får välja mellan: lasBolagsval, som rollen webb.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Databaspool, Rad } from '@scout/grund-databas';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import { MATT } from '@scout/innehall-bord/matt';
import { ID } from '@scout/prov-fixtur';
import type { Bolagsval, Dealerval } from '../format.ts';
import { lasBolagsval, lasPublikScen } from '../lagring.ts';
import { fastId } from '../rader.ts';
import {
  adress, aterkalla, BAKGRUND, baraPublikt, bordet, FILMDEALER, granska, kopiera, laggIn, laggInFilm, medScener, nyDockversion, nyFil, nyScen, nyScenversion, nyttId,
  raden, rorelsensRatt, SOM_STILLBILD, somFilm, taBortFil, tilldela,
} from './hjalp.ts';

const { a, b, avstangt, scout } = ID.bolag;
const { scen1, scen2 } = ID.scener;
/** Lägre än fixturens id:n, så att en ordning efter id syns. */
const FORE = '00000000-0000-4000-8000-000000000201';
const [SCEN3, SCEN4] = [nyttId(1303), nyttId(1304)];
const TOMT: Bolagsval = { dealers: [], bakgrunder: [], bord: [] };

const versionen = (pool: Databaspool, scen: string, version = 2): Promise<Rad> => raden(pool, 'studio.scene_versions', `scene_id = '${scen}' AND version = ${version}`);

/** Det fixturens scen ger ett bolag som bara har den. Den senaste versionen är 2, med bakgrund 2. */
async function vantat(pool: Databaspool, sceneId: string, nr: 1 | 2): Promise<Bolagsval> {
  const rad = await versionen(pool, sceneId);
  const [dealer, bakgrund, bord] = [rad.dealer_id, rad.background_id, rad.table_design_id].map(String) as [string, string, string];
  const bild = `/public/prov/scen-${nr}.webp`;
  const scenen = { sceneId, version: 2, form: MATT.form, forval: { bakgrund, bord } };
  return {
    dealers: [{ id: dealer, namn: `Dealer ${nr}`, slag: 'docka', bild, rattighet: 'cleared', ...scenen, scener: [sceneId], perScen: [scenen] }],
    bakgrunder: [{ id: bakgrund, namn: 'Bakgrund 2', bild: '/blob/prov/bakgrund-2.webp', visning: BAKGRUND[2] }],
    bord: [{ bild, bord: bordet(bord) }],
  };
}

/** En ny bakgrund och ett nytt bord. */
async function nyttRum(pool: Databaspool, nr: number): Promise<{ background_id: string; table_design_id: string }> {
  const [background_id, table_design_id] = [nyttId(1320 + nr), nyttId(1330 + nr)];
  await laggIn(pool, 'studio.backgrounds', { id: background_id, label: `Rum ${nr}`, kind: 'studio' });
  await kopiera(pool, 'studio.table_designs', "r.label = 'Bord 1'", { id: table_design_id, label: `Bord ${nr}` });
  return { background_id, table_design_id };
}

const namnen = ({ dealers, bakgrunder, bord }: Bolagsval): Record<keyof Bolagsval, string[]> => ({
  dealers: dealers.map(({ namn }) => namn),
  bakgrunder: bakgrunder.map(({ namn }) => namn),
  bord: bord.map((val) => val.bord.namn),
});

/** Läser valen, och prövar det som alltid gäller: varje förval finns i listorna, och inget står två gånger. */
async function valen(webb: Databaspool, bolag: string): Promise<Bolagsval> {
  const val = await lasBolagsval(webb, bolag, adress);
  const listor = { dealers: val.dealers.map(({ id }) => id), bakgrunder: val.bakgrunder.map(({ id }) => id), bord: val.bord.map(({ bord }) => bord.id) };
  for (const [vad, lista] of Object.entries(listor)) assert.equal(new Set(lista).size, lista.length, `${vad} har en dubblett`);
  for (const { namn, sceneId, version, form, forval, scener, perScen } of val.dealers) {
    for (const { forval: egna } of perScen) {
      assert.ok(listor.bakgrunder.includes(egna.bakgrund) && listor.bord.includes(egna.bord), `förvalet för ${namn} finns inte att välja`);
    }
    assert.deepEqual(perScen[0], { sceneId, version, form, forval });
    assert.deepEqual(perScen.map((scen) => scen.sceneId), scener);
  }
  return val;
}

test('Bolag A får bara scen 1:s val och Bolag B bara scen 2:s', async (t) => {
  const { pool, webb } = await medScener(t);
  assert.deepEqual(await valen(webb, a), await vantat(pool, scen1, 1));
  assert.deepEqual(await valen(webb, b), await vantat(pool, scen2, 2));
  assert.deepEqual(await valen(webb, scout), await vantat(pool, scen1, 1));
});

test('ett bolag utan tilldelning och ett okänt bolag får inget', async (t) => {
  const { webb } = await medScener(t);
  for (const bolag of [avstangt, nyttId(1300)]) assert.deepEqual(await valen(webb, bolag), TOMT);
});

test('en återkallad scen ger inga val, men bakgrunden är kvar om en annan scen har den', async (t) => {
  const { pool, webb } = await medScener(t);
  await nyScen(pool, SCEN3, 'scen-3', { ...SOM_STILLBILD, ...(await nyttRum(pool, 3)) });
  await tilldela(pool, a, SCEN3, 1);
  await tilldela(pool, a, scen2, 2);
  assert.deepEqual(namnen(await valen(webb, a)), { dealers: ['Dealer 2', 'scen-3', 'Dealer 1'], bakgrunder: ['Bakgrund 2', 'Rum 3'], bord: ['Bord 1', 'Bord 3'] });
  await aterkalla(pool, a, SCEN3);
  assert.deepEqual(namnen(await valen(webb, a)), { dealers: ['Dealer 2', 'Dealer 1'], bakgrunder: ['Bakgrund 2'], bord: ['Bord 1'] });
  await aterkalla(pool, a, scen1);
  assert.deepEqual(await valen(webb, a), await vantat(pool, scen2, 2));
  await aterkalla(pool, a, scen2);
  assert.deepEqual(await valen(webb, a), TOMT);
  assert.deepEqual(await valen(webb, scout), await vantat(pool, scen1, 1), 'ett annat bolag har kvar sin scen');
});

test('ett spel på den återkallade scenen läser fortfarande sin scen', async (t) => {
  const { pool, webb } = await medScener(t);
  const { rows } = await webb.query<{ scene_id: string; scene_version: number }>(
    'SELECT v.scene_id, v.scene_version FROM publish.games g JOIN publish.game_versions v ON v.game_id = g.id AND v.version = g.current_version WHERE g.id = $1',
    [ID.spel.oppet],
  );
  const { scene_id, scene_version } = rows[0]!;
  const innan = await lasPublikScen(webb, scene_id, scene_version, adress);
  await aterkalla(pool, a, scene_id);
  assert.deepEqual(await valen(webb, a), TOMT);
  assert.notEqual(innan, null);
  assert.deepEqual(await lasPublikScen(webb, scene_id, scene_version, adress), innan);
});

test('samma dealer i två scener är ett val, med förvalet ur scenen som bolaget fick senast', async (t) => {
  const { pool, webb } = await medScener(t);
  const rum = await nyttRum(pool, 3);
  // Både namnet och id:t kommer före den andra scenens.
  await nyScen(pool, FORE, 'a-scen', { ...rum, still_asset_id: null });
  await tilldela(pool, avstangt, scen1, 2);
  await tilldela(pool, avstangt, FORE, 1);
  const [dealer] = (await vantat(pool, scen1, 1)).dealers as [Dealerval];
  const val = await valen(webb, avstangt);
  const fores = { sceneId: FORE, version: 1, form: MATT.form, forval: { bakgrund: rum.background_id, bord: rum.table_design_id } };
  assert.deepEqual(val.dealers, [{ ...dealer, scener: [scen1, FORE], perScen: [...dealer.perScen, fores] }]);
  assert.deepEqual(namnen(val), { dealers: ['Dealer 1'], bakgrunder: ['Bakgrund 2', 'Rum 3'], bord: ['Bord 1', 'Bord 3'] });

  // Ett annat bolag fick scenerna i den andra ordningen. Den senaste saknar stillbild, så bilden kommer ur den förra.
  await tilldela(pool, a, FORE, 1);
  const omvant = await valen(webb, a);
  assert.deepEqual(omvant.dealers, [{ ...dealer, ...fores, scener: [FORE, scen1], perScen: [fores, ...dealer.perScen] }]);
  assert.deepEqual(namnen(omvant), { dealers: ['Dealer 1'], bakgrunder: ['Rum 3', 'Bakgrund 2'], bord: ['Bord 3', 'Bord 1'] });
});

test('scener som bolaget fick samtidigt ordnas efter id', async (t) => {
  const { pool, webb } = await medScener(t);
  await nyScen(pool, FORE, 'z-scen', SOM_STILLBILD);
  for (const scen of [scen2, scen1, FORE]) await tilldela(pool, avstangt, scen, 1);
  assert.deepEqual(namnen(await valen(webb, avstangt)).dealers, ['z-scen', 'Dealer 1', 'Dealer 2']);
});

test('bordets bild är stillbilden ur den senast tilldelade scenen med bordet', async (t) => {
  const { pool, webb } = await medScener(t);
  await tilldela(pool, b, scen1, 1);
  assert.deepEqual((await valen(webb, b)).bord, (await vantat(pool, scen1, 1)).bord);
});

test('en scen utan dealer är ett eget val med scenens namn, och en film är ett med filmdealerns', async (t) => {
  const { pool, webb } = await medScener(t);
  await laggInFilm(pool, 7);
  await nyScen(pool, SCEN3, 'scen-3', SOM_STILLBILD);
  await nyScen(pool, SCEN4, 'scen-4', SOM_STILLBILD);
  await nyScen(pool, FORE, 'scen-5', somFilm(7));
  for (const [nr, scen] of [FORE, SCEN4, SCEN3].entries()) await tilldela(pool, avstangt, scen, nr);
  const rad = await versionen(pool, scen1, 1);
  const gemensamt = { bild: '/public/prov/scen-1.webp', rattighet: 'cleared' } as const;
  const scenen = (sceneId: string) => {
    const egna = { sceneId, version: 1, form: MATT.form, forval: { bakgrund: String(rad.background_id), bord: String(rad.table_design_id) } };
    return { ...egna, scener: [sceneId], perScen: [egna] };
  };
  assert.deepEqual((await valen(webb, avstangt)).dealers, [
    { ...gemensamt, id: SCEN3, namn: 'scen-3', slag: 'stillbild', ...scenen(SCEN3) },
    { ...gemensamt, id: SCEN4, namn: 'scen-4', slag: 'stillbild', ...scenen(SCEN4) },
    { ...gemensamt, id: FILMDEALER, namn: 'Filmdealer 1', slag: 'film', ...scenen(FORE) },
  ]);
});

test('bakgrundens bild är telefonens när den finns, och tom för färg och studio', async (t) => {
  const { pool, webb } = await medScener(t);
  await nyFil(pool, nyttId(1311), 'bakgrunder', 'prov/bakgrund-telefon.webp');
  await kopiera(pool, 'studio.backgrounds', "r.label = 'Bakgrund 2'", { id: nyttId(1312), label: 'Bakgrund 3', mobile_asset_id: nyttId(1311) });
  await laggIn(pool, 'studio.backgrounds', { id: nyttId(1313), label: 'Bakgrund 4', kind: 'farg', colour: GRONT });
  await laggIn(pool, 'studio.backgrounds', { id: nyttId(1314), label: 'Bakgrund 5', kind: 'studio' });
  for (const nr of [1312, 1313, 1314]) {
    await nyScen(pool, nyttId(nr + 30), `scen-${nr}`, { ...SOM_STILLBILD, background_id: nyttId(nr) });
    await tilldela(pool, avstangt, nyttId(nr + 30), -nr);
  }
  assert.deepEqual((await valen(webb, avstangt)).bakgrunder, [
    {
      id: nyttId(1312), namn: 'Bakgrund 3', bild: '/blob/prov/bakgrund-telefon.webp',
      visning: { ...BAKGRUND[2], telefonbild: '/blob/prov/bakgrund-telefon.webp' },
    },
    { id: nyttId(1313), namn: 'Bakgrund 4', bild: null, visning: { slag: 'farg', farg: GRONT } },
    { id: nyttId(1314), namn: 'Bakgrund 5', bild: null, visning: { slag: 'studio' } },
  ]);
});

test('en spärrad dealer är inget val, men dess bakgrund och bord är kvar, utan bilden av dealern', async (t) => {
  const { pool, webb } = await medScener(t);
  const { bakgrunder, bord } = await vantat(pool, scen1, 1);
  await rorelsensRatt(pool, 'kort-1', 'unclear');
  assert.deepEqual((await valen(webb, a)).dealers.map(({ rattighet }) => rattighet), ['unclear'], 'en oklar dealer är ett val med ett märke');
  await rorelsensRatt(pool, 'kort-1', 'blocked');
  assert.deepEqual(await valen(webb, a), { dealers: [], bakgrunder, bord: bord.map((val) => ({ ...val, bild: null })) });
});

test('bara en dealer som är ready är ett val: bakgrund och bord är kvar utan bilden av dealern, och en stillbild går', async (t) => {
  const { pool, webb } = await medScener(t);
  await laggInFilm(pool, 7);
  await nyScen(pool, SCEN3, 'scen-3', { ...somFilm(7), ...(await nyttRum(pool, 3)) });
  await tilldela(pool, avstangt, SCEN3, 2);
  await nyScen(pool, SCEN4, 'scen-4', SOM_STILLBILD);
  await tilldela(pool, avstangt, SCEN4, 1);
  const { bakgrunder, bord } = await vantat(pool, scen1, 1);
  for (const status of ['draft', 'retired']) {
    await pool.query('UPDATE studio.dealers SET status = $1', [status]);
    assert.deepEqual(await valen(webb, a), { dealers: [], bakgrunder, bord: bord.map((val) => ({ ...val, bild: null })) }, status);
    assert.deepEqual(namnen(await valen(webb, avstangt)), { dealers: ['scen-4'], bakgrunder: ['Rum 3', 'Bakgrund 1'], bord: ['Bord 3', 'Bord 1'] }, status);
  }
  await pool.query("UPDATE studio.dealers SET status = 'ready'");
  assert.deepEqual(await valen(webb, a), await vantat(pool, scen1, 1));
  assert.deepEqual(namnen(await valen(webb, avstangt)).dealers, ['Filmdealer 1', 'scen-4']);
});

test('en pensionerad scen ger inga val', async (t) => {
  const { pool, webb } = await medScener(t);
  await tilldela(pool, a, scen2, 1);
  await pool.query("UPDATE studio.scenes SET status = 'retired' WHERE id = $1", [scen1]);
  assert.deepEqual(await valen(webb, a), await vantat(pool, scen2, 2));
});

test('en scen som inte går att visa ger inga val', async (t) => {
  const { pool, webb } = await medScener(t);
  await tilldela(pool, a, scen2, 1);
  const bara2 = await vantat(pool, scen2, 2);
  // Den senaste versionen är godkänd men saknar sko. Den förra tar inte över.
  await nyScenversion(pool, scen1, 3, { shoe_id: null });
  assert.deepEqual(await valen(webb, a), bara2);
  await nyScenversion(pool, scen1, 4, { background_id: (await versionen(pool, scen1)).background_id });
  assert.deepEqual(namnen(await valen(webb, a)).dealers, ['Dealer 2', 'Dealer 1']);
  await taBortFil(pool, 'prov/dealer-1/dator.glb');
  assert.deepEqual(await valen(webb, a), bara2);
  assert.deepEqual(await lasBolagsval(webb, a, baraPublikt), TOMT, 'alla rum och dockor är privata');
});

test('valen kommer ur den senaste godkända versionen', async (t) => {
  const { pool, webb } = await medScener(t);
  const { dealer_id } = await versionen(pool, scen1);
  const innan = await vantat(pool, scen1, 1);
  await nyDockversion(pool, dealer_id, 2);
  await nyScenversion(pool, scen1, 3, { dealer_version: 2, ...(await nyttRum(pool, 3)) });
  assert.deepEqual(await valen(webb, a), innan);
  await granska(pool, 'dealer_versions', dealer_id, 2, 'approved');
  const efter = await valen(webb, a);
  assert.deepEqual(namnen(efter), { dealers: ['Dealer 1'], bakgrunder: ['Rum 3'], bord: ['Bord 3'] });
  assert.equal(efter.dealers[0]?.version, 3);
});

test('den senast tilldelade scenen står först, också när bolaget får tillbaka en gammal', async (t) => {
  const { pool, webb } = await medScener(t);
  // Scen 3 och 4 har samma dealer, så de är ett enda val. Scen 2 har en annan.
  await nyScen(pool, SCEN3, 'scen-3', await nyttRum(pool, 3));
  await nyScen(pool, SCEN4, 'scen-4', await nyttRum(pool, 4));
  for (const [nr, scen] of [scen2, SCEN3, SCEN4].entries()) await tilldela(pool, avstangt, scen, nr);
  const ordningen = async () => {
    const { dealers, bakgrunder } = await valen(webb, avstangt);
    return { scener: dealers.map(({ scener }) => scener), forval: dealers[0]?.sceneId, bakgrunder: bakgrunder.map(({ namn }) => namn) };
  };
  assert.deepEqual(await ordningen(), { scener: [[SCEN4, SCEN3], [scen2]], forval: SCEN4, bakgrunder: ['Rum 4', 'Rum 3', 'Bakgrund 2'] });
  // Som tilldelaScen gör med en återkallad: samma rad får en ny tid.
  await aterkalla(pool, avstangt, SCEN3);
  await pool.query(
    "UPDATE publish.operator_scenes SET revoked_at = NULL, granted_at = granted_at + interval '1 day' WHERE operator_id = $1 AND scene_id = $2", [avstangt, SCEN3]);
  assert.deepEqual(await ordningen(), { scener: [[SCEN3, SCEN4], [scen2]], forval: SCEN3, bakgrunder: ['Rum 3', 'Rum 4', 'Bakgrund 2'] });
});

test('en rökig sko och slask når spelaren med koden som ritningen känner igen, och alla andra med sitt id', async (t) => {
  const { pool, webb } = await medScener(t);
  const { shoe_id, discard_id } = await versionen(pool, scen1);
  const rokig = { sko: fastId('tillbehor', 'sko-rokig'), slask: fastId('tillbehor', 'slask-rokig') };
  for (const [kind, id] of Object.entries(rokig)) await laggIn(pool, 'studio.table_props', { id, kind, label: 'Rökig', table_shape: MATT.form, cameras: ['kamera-1'] });
  const idn = async (version: number) => {
    const scen = await lasPublikScen(webb, scen1, version, adress);
    return [scen?.sko.id, scen?.slask.id];
  };
  await nyScenversion(pool, scen1, 3, { shoe_id: rokig.sko });
  await nyScenversion(pool, scen1, 4, { shoe_id: rokig.sko, discard_id: rokig.slask });
  assert.deepEqual([await idn(2), await idn(3), await idn(4)], [[shoe_id, discard_id], ['rokig', discard_id], ['rokig', 'rokig']]);
});
