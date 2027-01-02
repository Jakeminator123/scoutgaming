// Klippen i en låst scen, som rollen webb läser dem åt spelarens bord, och prövningen av kortspåret som bordet hämtar.
// Raderna läggs in med superanvändaren.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, type Rad, transaktion } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Scenklipp } from '../format.ts';
import { provaKortspar } from '../kontroll.ts';
import { granskaFilmklipp, lasFilmdealrarnasKlipp, lasScenklipp } from '../lagring.ts';
import { KLIPP } from './provklipp.ts';

/** Bokstaven gör att inget id är fixturens. */
const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000b${nr}`;
const DEALER = nyttId(701);
const SCEN = { sceneId: ID.scener.scen1, version: 11, filmdealer: DEALER, filmversion: 1 } as const;
const adress = ({ store, path }: { store: string; path: string }): string | null => (store === 'public' ? `/lagret/${path}` : null);

async function laggIn(pool: Databaspool, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  await pool.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${kolumner.map((_, nr) => `$${nr + 1}`).join(', ')})`, Object.values(rad));
}

type Klippval = { klipp?: Rad; i?: Rad; film?: Rad; spar?: Rad | null };
/** Ett klipp med egen film och eget kortspår. Kortets nummer är klippets, så att svaret säger vilket det är. */
async function nyttKlipp(pool: Databaspool, nr: number, { klipp = {}, film = {}, spar = {} }: Klippval = {}): Promise<void> {
  const filen = async (id: string, path: string, content_type: string, andrat: Rad): Promise<string> => {
    await laggIn(pool, 'studio.assets', { id, kind: 'filmklipp', store: 'public', path, sha256: 'ab'.repeat(32), bytes: 1, content_type, ...andrat });
    return id;
  };
  await laggIn(pool, 'studio.film_clips', {
    id: nyttId(nr), dealer_id: DEALER, action: KLIPP.handling, seat: KLIPP.plats, hand: KLIPP.hand, card: nr, direction: KLIPP.riktning,
    start_anchor: KLIPP.fran.namn, start_anchor_version: KLIPP.fran.version, end_anchor: KLIPP.till.namn, end_anchor_version: KLIPP.till.version,
    method: 'filmad-person', frames: KLIPP.rutor, fps: KLIPP.bilderPerSekund, release_frame: KLIPP.slappruta, camera: KLIPP.kamera, table_shape: KLIPP.bordsform,
    crop: { bild: KLIPP.bild, utsnitt: KLIPP.utsnitt }, transparency: KLIPP.genomskinlighet, generation: KLIPP.generation, rights: KLIPP.rattighet,
    film_asset_id: await filen(nyttId(nr + 100), `klipp-${nr}.mp4`, 'video/mp4', film),
    track_asset_id: spar && (await filen(nyttId(nr + 200), `klipp-${nr}.json`, 'application/json', spar)), ...klipp,
  });
}

/** En version av dealern med klippen i den ordningen, och en låst scen på den. */
async function lasScen(pool: Databaspool, filmversion: number, scenversion: number, klippen: readonly (readonly [nr: number, i?: Rad])[]): Promise<void> {
  const { rows: [schema] } = await pool.query<{ id: string; nr: number }>('SELECT schedule_id AS id, schedule_version AS nr FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [SCEN.sceneId]);
  await laggIn(pool, 'studio.film_dealer_versions', {
    dealer_id: DEALER, version: filmversion, table_shape: KLIPP.bordsform, camera: KLIPP.kamera, schedule_id: schema!.id, schedule_version: schema!.nr,
    review: 'approved', reviewed_by: ID.konton.scout, reviewed_at: new Date(),
  });
  for (const [position, [nr, i = {}]] of klippen.entries()) {
    await laggIn(pool, 'studio.film_dealer_clips', { dealer_id: DEALER, dealer_version: filmversion, position, clip_id: nyttId(nr), ...i });
  }
  await pool.query(
    'INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(s, $2::jsonb)).* FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1',
    [SCEN.sceneId, JSON.stringify({
      version: scenversion, dealer_kind: 'film', dealer_id: null, dealer_version: null, bake_version: null, film_dealer_id: DEALER, film_dealer_version: filmversion,
    })],
  );
}

async function medDealer(t: TestContext): Promise<{ pool: Databaspool; studio: Databaspool; webb: Databaspool }> {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  await laggIn(pool, 'studio.dealers', { id: DEALER, kind: 'film', slug: 'filmdealer-b701', label: 'Filmdealer' });
  return { pool, studio: som('studio'), webb: som('webb') };
}
const korten = (klippen: readonly Scenklipp[]): readonly (number | null)[] => klippen.map(({ kort }) => kort);

test('scenen får klippen i sin egen låsta version, i ordning, också när dealern har en nyare', async (t) => {
  const { pool, webb } = await medDealer(t);
  for (const nr of [301, 302, 303]) await nyttKlipp(pool, nr);
  await lasScen(pool, 1, 11, [[302], [301, { choice: 'variant', frequency: 'ibland', suffix: 'titt', mood: 'glad', steerable: true }]]);
  await lasScen(pool, 2, 12, [[303], [302]]);
  const ankare = { namn: 'A2.3', version: '1' };
  const klippet = (nr: number): Scenklipp => ({
    handling: 'ge-kort', plats: 4, hand: 1, kort: nr, riktning: null, fran: ankare, till: ankare, rutor: 48, bilderPerSekund: 24,
    bild: { bredd: 1152, hojd: 960 }, utsnitt: { x: 288, y: 0, bredd: 1152, hojd: 960 }, genomskinlighet: 'mask', slappruta: 30,
    val: 'forval', hurOfta: null, slutord: null, stamning: null, styrs: false, film: `/lagret/klipp-${nr}.mp4`, spar: `/lagret/klipp-${nr}.json`,
  });
  // Exakt lika: ett fält till, som id, person, metod eller rättighet, fäller provet.
  assert.deepEqual(await lasScenklipp(webb, SCEN, adress), [
    klippet(302), { ...klippet(301), val: 'variant', hurOfta: 'ibland', slutord: '1', stamning: 'glad', styrs: true },
  ]);
  assert.deepEqual(korten(await lasScenklipp(webb, { ...SCEN, version: 12, filmversion: 2 }, adress)), [303, 302]);
});

test('en delning från en annan hand säger sin källa till spelaren och till steg 4, och ingen annan gör det', async (t) => {
  const { pool, studio, webb } = await medDealer(t);
  for (const [nr, source_hand] of [[301, null], [302, 1]] as const) await nyttKlipp(pool, nr, { klipp: { action: 'dela', hand: 3, card: null, source_hand } });
  await nyttKlipp(pool, 303);
  await lasScen(pool, 1, 11, [[301], [302], [303]]);
  for (const klippen of [await lasScenklipp(webb, SCEN, adress), await lasFilmdealrarnasKlipp(studio)]) {
    assert.deepEqual(klippen.map(({ handling, hand, franHand }) => [handling, hand, franHand]), [['dela', 3, undefined], ['dela', 3, 1], ['ge-kort', 1, undefined]]);
    assert.deepEqual(klippen.map((klipp) => Object.hasOwn(klipp, 'franHand')), [false, true, false]);
  }
});

test('det som är bortvalt, raderat, privat eller spärrat är aldrig med', async (t) => {
  const { pool, webb } = await medDealer(t);
  const raderad = { delete_requested_at: new Date() };
  const privat = { store: 'blob' };
  const fall: readonly (readonly [number, Klippval])[] = [
    [301, {}],
    [302, { i: { choice: 'bortvald' } }],
    [303, { film: raderad }],
    [304, { film: privat }],
    [305, { spar: privat }],
    [306, { klipp: { rights: 'blocked' } }],
    [308, { klipp: { crop: {} } }],
    [309, { klipp: { transparency: 'annat' } }],
    // Kortspåret är borta men filmen finns: klippet spelas utan kort i handen.
    [310, { spar: raderad }],
    [311, { spar: null }],
  ];
  for (const [nr, val] of fall) await nyttKlipp(pool, nr, val);
  await lasScen(pool, 1, 11, fall.map(([nr, { i }]) => [nr, i]));
  const klippen = await lasScenklipp(webb, SCEN, adress);
  assert.deepEqual(klippen.map(({ kort, spar }) => [kort, spar]), [[301, '/lagret/klipp-301.json'], [310, null], [311, null]]);
  assert.deepEqual(await lasScenklipp(webb, SCEN, () => null), [], 'utan lager når spelaren ingen fil');
});

test('en låst scen ändras aldrig av att ett klipp godkänns eller underkänns', async (t) => {
  const { pool, studio, webb } = await medDealer(t);
  for (const nr of [301, 302]) await nyttKlipp(pool, nr);
  await lasScen(pool, 1, 11, [[301], [302]]);
  const fore = await lasScenklipp(webb, SCEN, adress);
  assert.deepEqual(korten(fore), [301, 302]);
  for (const [sag, svar] of [['ny', 'underkand'], ['underkand', 'godkand'], ['godkand', 'underkand']] as const) {
    const svaret = await transaktion(studio, (tx) => granskaFilmklipp(tx, { dealerId: DEALER, klippId: nyttId(301), sag, svar, av: ID.konton.scout }));
    assert.deepEqual(svaret, { utfall: 'sparat', granskning: svar });
    assert.deepEqual(await lasScenklipp(webb, SCEN, adress), fore, svar);
  }
});

test('ingen text som någon har skrivit går ut: slutordet blir ett nummer, och en stämning utanför spelets lista null', async (t) => {
  const { pool, webb } = await medDealer(t);
  const variant = { choice: 'variant', frequency: 'ofta' };
  const valen: readonly Rad[] = [
    { ...variant, suffix: 'privat-ord', mood: 'lugn' }, { ...variant, suffix: 'privat-annat', mood: 'som privat person' },
    { ...variant, suffix: 'privat-ord', description: 'privat beskrivning' }, {},
  ];
  for (const nr of valen.keys()) await nyttKlipp(pool, 301 + nr);
  await lasScen(pool, 1, 11, valen.map((i, nr) => [301 + nr, i]));
  const klippen = await lasScenklipp(webb, SCEN, adress);
  assert.deepEqual(klippen.map(({ slutord, stamning }) => [slutord, stamning]), [['1', 'lugn'], ['2', null], ['1', null], [null, null]]);
  assert.doesNotMatch(JSON.stringify(klippen), /privat/);
});

test('ankarna får små nummer, och klipp ur två generationer möts aldrig', async (t) => {
  const { pool, webb } = await medDealer(t);
  await nyttKlipp(pool, 301, { klipp: { end_anchor: 'B1' } });
  await nyttKlipp(pool, 302, { klipp: { start_anchor: 'B1', end_anchor_version: 'v2' } });
  await nyttKlipp(pool, 303, { klipp: { generation: 'prov-2' } });
  await lasScen(pool, 1, 11, [[301], [302], [303]]);
  const klippen = await lasScenklipp(webb, SCEN, adress);
  assert.deepEqual(klippen.map(({ fran, till }) => [fran.version, till.version]), [['1', '2'], ['2', '3'], ['4', '4']]);
  assert.doesNotMatch(JSON.stringify(klippen), new RegExp(`v1|v2|prov-|b701|b30|${SCEN.sceneId}`));
});

test('en annan scen, en annan dealer eller ett värde med fel form ger inga klipp', async (t) => {
  const { pool, webb } = await medDealer(t);
  await nyttKlipp(pool, 301);
  await lasScen(pool, 1, 11, [[301]]);
  assert.equal((await lasScenklipp(webb, SCEN, adress)).length, 1);
  const fel: readonly Partial<Record<keyof typeof SCEN, string | number>>[] = [
    { sceneId: ID.scener.scen2 }, { version: 1 }, { filmdealer: nyttId(702) }, { filmversion: 2 },
    { sceneId: 'x' }, { filmdealer: 'x' }, { version: 1.5 }, { filmversion: 2 ** 31 },
  ];
  for (const ett of fel) assert.deepEqual(await lasScenklipp(webb, { ...SCEN, ...ett } as typeof SCEN, adress), [], JSON.stringify(ett));
});

test('ett kortspår som inte hör till klippet har brister', () => {
  const horn = [[0, 0.9, 0], [0.06, 0.9, 0], [0.06, 0.9, 0.09], [0, 0.9, 0.09]];
  const klipp = { rutor: 2, bilderPerSekund: 30 };
  const spar = { form: 1, bilderPerSekund: 30, drag: [{ nr: 1, rutor: [null, horn] }, { nr: 2, rutor: [horn, null] }] };
  assert.deepEqual(provaKortspar(spar, klipp), []);
  const trasiga: readonly unknown[] = [
    null, [], 'text', {}, { ...spar, form: 2 }, { ...spar, bilderPerSekund: 24 }, { ...spar, drag: null }, { ...spar, kort: 'ess' },
    ...[{ nr: 2, rutor: [null, null] }, { nr: 1, rutor: [null] }, { nr: 1, rutor: [null, horn.slice(1)] }, { nr: 1, rutor: [null, [...horn.slice(1), [0, null, 0]]] }, null]
      .map((drag) => ({ ...spar, drag: [drag] })),
  ];
  for (const ett of trasiga) assert.notDeepEqual(provaKortspar(ett, klipp), [], JSON.stringify(ett));
  assert.notDeepEqual(provaKortspar(spar, { ...klipp, rutor: 3 }), []);
});
