// Filerna som försvinner med ett filmklipp, som rollen studio. De två sista proven kör två anslutningar mot en riktig PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Databaspool, Rad, Tx } from '@scout/grund-databas';
import { begarRadering } from '@scout/grund-filer';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import { RADERAD_DEALER } from '@scout/innehall-personer/kontroll';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { lasTagning, taFilmklippfiler } from '../lagring.ts';
import {
  ANNAN, av, BESTALLNING, BILD_1, BILD_2, DEALER, DOCKA, DOCKFILM, FILM, FILM_2, gor, KLIPPFILM, KOPT, laggIn, laggInVarld, nekas, nyAnkarbild, nyFil,
  nyRorelse, nyttId, nyttKlipp, OKAND, samtidigt, valet, varld,
} from './tagningsvarld.ts';

const SPAR = nyttId(720);
const [ETT, TVA, TRE] = [751, 752, 753] as const;
const RADERAT = { removed_at: new Date(), removed_by: av };
const ta = (nummer: readonly number[], dealerId = DEALER) => (tx: Tx) => taFilmklippfiler(tx, { dealerId, klipp: nummer.map(nyttId) });
/** Som ytan gör det: filerna, klippets rad och sist begäran. */
const radera = (nr: number, dealerId = DEALER) => async (tx: Tx): Promise<readonly string[]> => {
  const filer = await ta([nr], dealerId)(tx);
  await valet(tx, nr, { ...RADERAT, dealer_id: dealerId });
  await begarRadering(tx, { ids: filer });
  return filer;
};
const begarda = async (admin: Databaspool): Promise<string[]> =>
  (await admin.query<{ id: string }>('SELECT id FROM studio.assets WHERE delete_requested_at IS NOT NULL ORDER BY id')).rows.map(({ id }) => id);

test('filmen och kortspåret är med, men aldrig tagningens original, dockans film, stillbilden eller referensen', async (t) => {
  const { admin, studio, tagning, bilder, snitt } = await varld(t);
  for (const id of [KLIPPFILM, SPAR]) await nyFil(admin, id);
  const { id } = await tagning({ bearbetad: DOCKFILM, uppgift: KOPT });
  await bilder(id, [0, BILD_1]);
  await snitt(id, 1);
  await nyttKlipp(admin, ETT, {
    track_asset_id: SPAR, take_id: id, cut_version: 1, cut_position: 1, original_asset_id: FILM, processed_asset_id: DOCKFILM, reference_asset_id: BILD_2,
  });
  await nyttKlipp(admin, TVA, { film_asset_id: FILM_2 });
  assert.deepEqual(await gor(studio, ta([TVA, ETT, ETT])), [FILM_2, KLIPPFILM, SPAR], 'flera klipp, och samma två gånger');
  const fore = await begarda(admin);
  assert.deepEqual(await gor(studio, radera(ETT)), [KLIPPFILM, SPAR]);
  assert.deepEqual((await begarda(admin)).filter((fil) => !fore.includes(fil)), [KLIPPFILM, SPAR]);
  assert.equal((await lasTagning(studio, { id, dealerId: DEALER }))?.borttagen, null, 'tagningen går att kapa om');
});

test('en fil som något annat har hålls kvar, vad det än är och hos vilken dealer det än är', async (t) => {
  const { admin, studio } = await varld(t);
  await nyFil(admin, KLIPPFILM);
  const fallen: readonly (readonly [vad: string, hall: (fil: string, nr: number) => Promise<unknown>, dealerId?: string])[] = [
    ['ankarbildens dockruta', (fil) => nyAnkarbild(admin, fil, BILD_2)],
    ['ankarbilden', (fil) => nyAnkarbild(admin, BILD_1, fil)],
    ['rörelsen', (fil) => nyRorelse(admin, 91, { asset_id: fil })],
    ['rörelsens referens', (fil) => nyRorelse(admin, 92, { reference_asset_id: fil })],
    ...['film_asset_id', 'track_asset_id'].flatMap((kolumn) => [DEALER, ANNAN].map((dealer_id) => [
      `${kolumn} hos ${dealer_id === DEALER ? 'samma' : 'en annan'} dealer`,
      (fil: string, nr: number) => nyttKlipp(admin, nr, { dealer_id, [kolumn]: fil }), dealer_id,
    ] as const)),
  ];
  for (const [plats, [vad, hall, dealer_id]] of fallen.entries()) {
    const [film, spar, nr, annat] = [nyttId(800 + plats), nyttId(830 + plats), 860 + plats, 900 + plats];
    for (const id of [film, spar]) await nyFil(admin, id);
    await nyttKlipp(admin, nr, { film_asset_id: film, track_asset_id: spar });
    await hall(film, annat);
    assert.deepEqual(await gor(studio, ta([nr])), [spar], vad);
    if (!dealer_id) continue;
    await valet(admin, annat, { ...RADERAT, dealer_id });
    assert.deepEqual(await gor(studio, ta([nr])), [film, spar], `${vad}, raderat`);
  }
});

test('en delad film följer med det sista klippet som raderas, och en gång till ger inga filer', async (t) => {
  const { admin, studio } = await varld(t);
  for (const id of [KLIPPFILM, SPAR]) await nyFil(admin, id);
  await nyttKlipp(admin, ETT, { track_asset_id: SPAR });
  await nyttKlipp(admin, TVA, { dealer_id: ANNAN });
  await nyttKlipp(admin, TRE, {});
  await valet(admin, TVA, { dealer_id: ANNAN, withdrawn_at: new Date(), withdrawn_by: av });
  assert.deepEqual(await gor(studio, radera(ETT)), [SPAR]);
  assert.deepEqual(await gor(studio, ta([TRE])), [], 'den andra dealerns klipp är tillbakadraget, inte raderat');

  await admin.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [ANNAN]);
  assert.deepEqual(await gor(studio, ta([TRE])), [], 'en dealer ur bruk har sina klipp kvar');
  await admin.query('UPDATE studio.dealers SET label = $2 WHERE id = $1', [ANNAN, RADERAD_DEALER]);
  assert.deepEqual(await gor(studio, radera(TRE)), [KLIPPFILM], 'en raderad dealer har inga');

  assert.deepEqual(await gor(studio, ta([ETT, TRE])), [], 'filerna är redan begärda');
});

test('ett okänt klipp och en annan dealers ger samma saknas, också bland egna klipp', async (t) => {
  const { admin, studio } = await varld(t);
  await nyFil(admin, KLIPPFILM);
  await nyttKlipp(admin, ETT, {});
  await nyttKlipp(admin, TVA, { dealer_id: ANNAN });
  await nyttKlipp(admin, TRE, { order_id: BESTALLNING.annans });
  for (const [vad, nummer, dealerId] of [
    ['okänt', [ETT, 799], DEALER], ['en annan dealers', [ETT, TVA], DEALER], ['en annan dealers beställning', [TRE], DEALER],
    ['fel dealer', [ETT], ANNAN], ['en okänd dealer', [ETT], OKAND], ['en docka', [ETT], DOCKA],
  ] as const) await nekas(gor(studio, ta(nummer, dealerId)), 'saknas', vad);
  await nekas(gor(studio, ta([ETT], 'x')), 'ogiltigt');
  await nekas(gor(studio, (tx) => taFilmklippfiler(tx, { dealerId: DEALER, klipp: ['x'] })), 'ogiltigt');
});

test('klippets filer går att begära bort först när varje låst scen med klippet är fri, och scenen är oförändrad', async (t) => {
  const { admin, studio } = await varld(t);
  for (const id of [KLIPPFILM, SPAR]) await nyFil(admin, id);
  await nyttKlipp(admin, ETT, { track_asset_id: SPAR });
  const { rows: [schema] } = await admin.query('SELECT schedule_id, schedule_version FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [ID.scener.scen1]);
  await laggIn(admin, 'studio.film_dealer_versions', { dealer_id: DEALER, version: 1, table_shape: 'halvcirkel', camera: 'kamera-1', ...schema });
  await laggIn(admin, 'studio.film_dealer_clips', { dealer_id: DEALER, dealer_version: 1, position: 0, clip_id: nyttId(ETT) });
  for (const version of [11, 12]) {
    const film: Rad = {
      version, dealer_kind: 'film', dealer_id: null, dealer_version: null, bake_version: null, film_dealer_id: DEALER, film_dealer_version: 1,
    };
    await admin.query(
      'INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(s, $2::jsonb)).* FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1',
      [ID.scener.scen1, JSON.stringify(film)],
    );
  }
  const lasta = async (): Promise<unknown> => Promise.all(
    ['scene_versions', 'film_dealer_versions', 'film_dealer_clips', 'film_clips'].map(async (tabell) => (await admin.query(`SELECT * FROM studio.${tabell} ORDER BY 1, 2`)).rows));
  const begar = (...versioner: readonly number[]) => gor(studio, async (tx) => {
    const ids = await ta([ETT])(tx);
    await begarRadering(tx, { ids, friaVersioner: versioner.map((sceneVersion) => ({ sceneId: ID.scener.scen1, sceneVersion })) });
    return ids;
  });
  const [fore, scenerna] = [await begarda(admin), await lasta()];
  for (const versioner of [[], [11], [12]]) await nekas(begar(...versioner), 'anvands', String(versioner));
  assert.deepEqual(await begarda(admin), fore);
  assert.deepEqual(await begar(11, 12), [KLIPPFILM, SPAR]);
  assert.deepEqual((await begarda(admin)).filter((fil) => !fore.includes(fil)), [KLIPPFILM, SPAR]);
  assert.deepEqual(await lasta(), scenerna);
});

test('ett klipp hos en annan dealer som sparas medan klippet raderas: den som kommer sedan väntar och ser den första', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInVarld(admin);
  await nyFil(admin, KLIPPFILM);
  for (const nr of [ETT, TVA]) await nyttKlipp(admin, nr, {});
  await valet(admin, TVA, RADERAT);
  const spara = (nr: number) => async (tx: Tx): Promise<void> => {
    await lasFilerForPekare(tx, [{ id: KLIPPFILM, slag: 'filmklipp' }]);
    await nyttKlipp(tx, nr, { dealer_id: ANNAN });
  };
  const [, filer] = await samtidigt<unknown>(admin, som('studio'), spara(761), ta([ETT]));
  assert.deepEqual(filer, { status: 'fulfilled', value: [] });

  await valet(admin, 761, { ...RADERAT, dealer_id: ANNAN });
  const [raderat, sparat] = await samtidigt<unknown>(admin, som('studio'), radera(ETT), spara(762));
  assert.deepEqual(raderat, { status: 'fulfilled', value: [KLIPPFILM] });
  await nekas(sparat.status === 'rejected' ? Promise.reject(sparat.reason as Error) : Promise.resolve(), 'saknas');
});

test('två dealrar som raderar var sitt klipp med samma film samtidigt: den sista tar filmen', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInVarld(admin);
  await nyFil(admin, KLIPPFILM);
  await nyttKlipp(admin, ETT, {});
  await nyttKlipp(admin, TVA, { dealer_id: ANNAN });
  const svar = await samtidigt(admin, som('studio'), radera(ETT), radera(TVA, ANNAN));
  assert.deepEqual(svar.map((ett) => ett.status === 'fulfilled' && ett.value), [[], [KLIPPFILM]]);
});
