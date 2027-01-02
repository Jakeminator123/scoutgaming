// Det som bordet får utöver scenen: rörelserna med sina filer, bordets 3D-fil och bolagets val. lasPublikScen, som rollen webb.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, type Rad, transaktion } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import type { Scenbyte } from '../format.ts';
import { lasBolagsval, lasPublikScen, lasScenunderlag, lasScenval } from '../lagring.ts';
import {
  adress, baraPublikt, bordet, fixturdocka, kopiera, laggIn, medScener, nyFil, nyScen, nyttBord, nyttId, nyttRum, publikDocka, raden, SOM_STILLBILD, taBortFil,
} from './hjalp.ts';

const { scen1 } = ID.scener;
const SCEN = nyttId(1301);
const EGET: Scenbyte = { bakgrund: null, bord: null };

/** Schemats rad, rörelsens egna kolumner och var den bakade filen ligger. Utan `lager` är rörelsen inte bakad. */
type Provrorelse = { readonly rad: Rad; readonly rorelse?: Rad; readonly lager?: 'public' | 'blob' };
const ankare = (start: string, startversion: string, slut: string, slutversion: string): Rad => ({
  start_anchor: start, start_anchor_version: `privat-${startversion}`, end_anchor: slut, end_anchor_version: `privat-${slutversion}`,
});
const KORTET: Rad = { action: 'ge-kort', seat: 2, hand: 1, card: 3 };
const VAGEN: Rad = { ...ankare('A2.3', 'skon-a', 'A2M', 'byte'), frames: 31 };
const RORELSERNA: readonly Provrorelse[] = [
  { rad: { action: 'vila', required: true, description: 'privat-beskrivning', mood: 'privat-stamning' }, rorelse: { ...ankare('A1', 'vila', 'A1', 'vila'), frames: 61 }, lager: 'public' },
  { rad: { ...KORTET, required: true }, rorelse: VAGEN, lager: 'public' },
  { rad: { ...KORTET, choice: 'variant', frequency: 'ofta', suffix: 'privat-slutord', mood: 'glad', steerable: true }, rorelse: VAGEN, lager: 'public' },
  // Samma ställning som ovan i namnet, men en annan version. Där får de två rörelserna inte mötas.
  { rad: { action: 'samla-in', seat: 2, direction: 'in' }, rorelse: { ...ankare('A2.3', 'skon-b', 'A1', 'vila'), frames: 20 }, lager: 'public' },
  { rad: { action: 'bortvald', choice: 'bortvald' }, lager: 'public' },
  { rad: { action: 'privat-fil' }, lager: 'blob' },
  { rad: { action: 'raderad-fil' }, lager: 'public' },
  { rad: { action: 'obakad' } },
  ...['privat-slutord', 'privat-annat'].map((suffix): Provrorelse => ({ rad: { action: 'titta', choice: 'variant', suffix }, rorelse: VAGEN, lager: 'public' })),
];

/** En scen med en publik docka, ett bord med 3D-fil och rörelserna ovan. Rörelsernas id:n är nyttId(5000) och uppåt. */
async function medRorelser(pool: Databaspool, rorelserna: readonly Provrorelse[] = RORELSERNA): Promise<void> {
  const dealer = await fixturdocka(pool, 1);
  await publikDocka(pool, 2000, dealer, 2);
  const [{ schedule_id }, { id: mall }] = [
    await raden(pool, 'studio.scene_versions', `scene_id = '${scen1}' AND version = 1`), await raden(pool, 'studio.motions', "slug = 'vila'"),
  ];
  await kopiera(pool, 'studio.motion_schedules', `r.id = '${String(schedule_id)}' AND r.version = 1`, { version: 2 });
  // Den sista raden skrivs in först, så att ordningen måste komma ur position.
  for (const [nr, { rad, rorelse, lager }] of [...rorelserna.entries()].toReversed()) {
    const motion_id = nyttId(5000 + nr);
    await laggIn(pool, 'studio.motions', { id: motion_id, slug: `privat-slug-${nr}`, label: `privat-namn-${nr}`, action: rad.action });
    await kopiera(pool, 'studio.motion_versions', `r.motion_id = '${String(mall)}'`, { motion_id, remarks: 'privat-anmarkning', ...rorelse });
    if (lager) {
      await nyFil(pool, nyttId(5100 + nr), 'rorelser', `prov/bakad-${nr}.glb`, lager);
      await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${dealer}' AND r.dealer_version = 2 AND r.motion_id = '${String(mall)}'`, {
        motion_id, asset_id: nyttId(5100 + nr), code_version: 'privat-kod',
      });
    }
    await laggIn(pool, 'studio.motion_schedule_items', { schedule_id, schedule_version: 2, position: nr, level: 1, motion_id, motion_version: 1, required: false, ...rad });
  }
  await taBortFil(pool, 'prov/bakad-6.glb');
  await nyFil(pool, nyttId(1801), 'bord', 'prov/bord-1800.glb', 'public');
  await nyScen(pool, SCEN, 'Scen 3', {
    dealer_version: 2, schedule_version: 2, background_id: await nyttRum(pool, 1810), table_design_id: await nyttBord(pool, 1800, { asset_id: nyttId(1801) }),
  });
}

test('rörelserna står i schemats ordning med sin adress, och en bortvald, privat, raderad eller obakad är inte med', async (t) => {
  const { pool, webb } = await medScener(t);
  await medRorelser(pool);
  const scen = await lasPublikScen(webb, SCEN, 1, baraPublikt);
  assert.deepEqual(scen?.filer, { bord: '/public/prov/bord-1800.glb', dockaTelefon: '/public/prov/2000-telefon.glb' });
  const [vilan, skonA, bytet, skonB] = [['A1', '1'], ['A2.3', '2'], ['A2M', '3'], ['A2.3', '4']].map(([namn, version]) => ({ namn, version }));
  const vanlig = { kravs: false, val: 'forval', hurOfta: null, slutord: null, stamning: null, styrs: false };
  const kortet = { handling: 'ge-kort', mal: { plats: 2, hand: 1, kort: 3 }, fran: skonA, till: bytet, rutor: 31 };
  assert.deepEqual(scen.rorelser, [
    { ...vanlig, handling: 'vila', mal: {}, kravs: true, fran: vilan, till: vilan, rutor: 61, fil: '/public/prov/bakad-0.glb' },
    { ...vanlig, ...kortet, kravs: true, fil: '/public/prov/bakad-1.glb' },
    { ...kortet, kravs: false, val: 'variant', hurOfta: 'ofta', slutord: '1', stamning: 'glad', styrs: true, fil: '/public/prov/bakad-2.glb' },
    { ...vanlig, handling: 'samla-in', mal: { plats: 2, riktning: 'in' }, fran: skonB, till: vilan, rutor: 20, fil: '/public/prov/bakad-3.glb' },
    // Slutordet är fri text. Ut går ett nummer, samma för samma ord, så att bordet inte spelar två likadana i rad.
    ...['1', '2'].map((slutord, nr) => ({ ...vanlig, handling: 'titta', mal: {}, fran: skonA, till: bytet, rutor: 31, val: 'variant', slutord, fil: `/public/prov/bakad-${8 + nr}.glb` })),
  ]);
  // Med en adress till det privata lagret är den raden med, så det är lagret som stoppar den ovan.
  assert.deepEqual((await lasPublikScen(webb, SCEN, 1, adress))?.rorelser.map(({ handling }) => handling), ['vila', 'ge-kort', 'ge-kort', 'samla-in', 'privat-fil', 'titta', 'titta']);
});

test('en delning från en annan hand når bordet med sin källhand, och innan databasfilen är körd läses scenen som förut', async (t) => {
  const { pool, webb } = await medScener(t);
  const delningen: Rad = { action: 'dela', seat: 2, hand: 3 };
  await medRorelser(pool, [...RORELSERNA, { rad: delningen, rorelse: VAGEN, lager: 'public' }, { rad: { ...delningen, source_hand: 1 }, rorelse: VAGEN, lager: 'public' }]);
  const las = async () => (await lasPublikScen(webb, SCEN, 1, baraPublikt))!.rorelser;
  const delningarna = async () => (await las()).filter(({ handling }) => handling === 'dela').map(({ mal }) => mal);
  assert.deepEqual(await delningarna(), [{ plats: 2, hand: 3 }, { plats: 2, hand: 3, franHand: 1 }]);

  // Webben kan rullas ut före databasfilen. Då finns ingen sådan rad, och allt annat är detsamma.
  const ovriga = (await las()).filter(({ handling }) => handling !== 'dela');
  await pool.query('ALTER TABLE studio.motion_schedule_items DROP COLUMN source_hand');
  assert.deepEqual((await las()).filter(({ handling }) => handling !== 'dela'), ovriga);
  assert.deepEqual(await delningarna(), [{ plats: 2, hand: 3 }, { plats: 2, hand: 3 }]);
});

test('svaret bär inget privat om rörelserna eller om bakgrunden som bolaget valde', async (t) => {
  const { pool, webb } = await medScener(t);
  await medRorelser(pool);
  const rum = nyttId(1821);
  await kopiera(pool, 'studio.backgrounds', `r.id = '${nyttId(1810)}'`, { id: rum, label: 'privat-rum', source: 'privat-kalla', licence: 'privat-licens' });
  await nyScen(pool, nyttId(1302), 'privat-scen', { ...SOM_STILLBILD, background_id: rum });
  await laggIn(pool, 'studio.persons', { id: nyttId(1822), slug: 'privat-person', label: 'privat-person', created_by: ID.konton.scout });
  await pool.query("UPDATE studio.dealers SET person_id = $1, label = 'privat-dealer'", [nyttId(1822)]);

  const svar = JSON.stringify(await lasPublikScen(webb, SCEN, 1, baraPublikt, { ...EGET, bakgrund: rum }));
  assert.match(svar, /bakad-3\.glb/);
  assert.doesNotMatch(svar, /privat|cleared|drawn/);
  for (const nr of RORELSERNA.keys()) assert.ok(!svar.includes(nyttId(5000 + nr)), `id:t för rörelse ${nr}`);
  const { schedule_id } = await raden(pool, 'studio.scene_versions', `scene_id = '${SCEN}'`);
  assert.ok(!svar.includes(String(schedule_id)), 'schemats id');
});

test('bolagets val av bakgrund och bord ersätter scenens, med sina egna filer', async (t) => {
  const { pool, webb } = await medScener(t);
  await medRorelser(pool);
  // Ett annat bord och ett annat rum. De finns i en annan låst scen, och det är därifrån bolaget får välja dem.
  await nyFil(pool, nyttId(1831), 'bord', 'prov/bord-1830.glb', 'public');
  const [bord, bakgrund] = [await nyttBord(pool, 1830, { asset_id: nyttId(1831) }), await nyttRum(pool, 1840)];
  await nyScen(pool, nyttId(1302), 'Scen 4', { ...SOM_STILLBILD, table_design_id: bord, background_id: bakgrund });
  const las = (val?: Scenbyte) => lasPublikScen(webb, SCEN, 1, baraPublikt, val);
  const egen = await las();
  assert.ok(egen?.bakgrund.slag === 'rum' && egen.stillbild !== null);
  assert.deepEqual(await las({ bakgrund: nyttId(1810), bord: nyttId(1800) }), egen, 'scenens egna, valda');

  // Stillbilden visar scenens eget rum och bord. Den är inte med när något av dem är utbytt.
  const medBord = { ...egen, stillbild: null, bord: { ...bordet(bord), namn: 'Bord 1830' }, filer: { ...egen.filer, bord: '/public/prov/bord-1830.glb' } };
  const valtRum = { ...egen.bakgrund, bild: '/public/prov/1840-dator.webp', telefonbild: '/public/prov/1840-telefon.webp' };
  assert.deepEqual(await las({ ...EGET, bord }), medBord);
  assert.deepEqual(await las({ ...EGET, bakgrund }), { ...egen, stillbild: null, bakgrund: valtRum });
  assert.deepEqual(await las({ bakgrund, bord }), { ...medBord, bakgrund: valtRum });

  // Utan 3D-filen är bordet kvar. Utan bilden visas inget alls, och aldrig scenens eget rum.
  await taBortFil(pool, 'prov/bord-1830.glb');
  assert.deepEqual(await las({ ...EGET, bord }), { ...medBord, filer: { ...egen.filer, bord: null } });
  await taBortFil(pool, 'prov/1840-dator.webp');
  assert.equal(await las({ ...EGET, bakgrund }), null);
  assert.deepEqual(await las(), egen);
});

test('ett val som inte går att visa ger ingen scen, och fel form på ett id fäller inte transaktionen', async (t) => {
  const { pool, webb } = await medScener(t);
  const annanForm = await nyttBord(pool, 1850, { table_shape: 'annan-form' });
  const fall: Readonly<Record<string, Scenbyte>> = {
    'okänd bakgrund': { ...EGET, bakgrund: nyttId(1899) }, 'okänt bord': { ...EGET, bord: nyttId(1899) }, 'bord i en annan form': { ...EGET, bord: annanForm },
    'bakgrund med fel form på id:t': { ...EGET, bakgrund: 'rum' }, 'bord med fel form på id:t': { ...EGET, bord: '' },
  };
  await transaktion(webb, async (tx) => {
    for (const [vad, val] of Object.entries(fall)) assert.equal(await lasPublikScen(tx, scen1, 1, adress, val), null, vad);
    for (const [scen, version] of [['scen', 1], [scen1, 0], [scen1, 2 ** 31]] as const) assert.equal(await lasPublikScen(tx, scen, version, adress), null);
    assert.equal((await lasPublikScen(tx, scen1, 1, adress))?.version, 1);
  }, { lage: 'las' });
});

test('utan rätten till ankare och rutor fungerar allt utom scenen till bordet', async (t) => {
  const { pool, webb } = await medScener(t);
  const lasningar = async () => [
    await lasBolagsval(webb, ID.bolag.a, adress), await lasScenval(webb, [scen1], adress),
    await transaktion(webb, (tx) => lasScenunderlag(tx, scen1, 1, null), { lage: 'las' }),
  ];
  const innan = await lasningar();
  await pool.query('REVOKE SELECT (start_anchor, start_anchor_version, end_anchor, end_anchor_version, frames) ON studio.motion_versions FROM webb');
  await assert.rejects(lasPublikScen(webb, scen1, 1, adress), { code: '42501' });
  assert.deepEqual(await lasningar(), innan);
});
