// Filmerna som kartan i steg 3 får spela, som rollen studio. De andra läsningarna, som steg 4 och spelarens bord har, svarar som förut.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Databaspool, Rad } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { klippId } from '../klippid.ts';
import {
  godkannFilmdealerversion, granskaFilmklipp, lasDealernsFilmklipp, lasDealernsKartfilmer, lasFilmdealrarnasKlipp, lasScenklipp, sparaFilmdealerversion,
} from '../lagring.ts';
import { KLIPP } from './provklipp.ts';
import {
  ANNAN, av, BESTALLNING, DEALER, DOCKA, gor, KAPAT, kapa, KAPSNITT, laggIn, laggInKapat, LED_1, nyFil, nyttId, OKAND, spar, varld,
} from './tagningsvarld.ts';

/** Ett klipp ur tagningens led 1, och allt annat som en kopia av det. */
async function start(t: TestContext) {
  const v = await varld(t);
  await laggInKapat(v.admin);
  const { id: tagning } = await v.tagning();
  await v.snitt(tagning, 1, KAPSNITT);
  const klipp = (led: number): string => klippId({ tagning, version: 1, led, generation: 'prov-1' });
  return {
    ...v, tagning, klipp, kapa: () => gor(v.arbetare, kapa(tagning)),
    granska: (klippId: string, svar: 'godkand' | 'underkand') =>
      gor(v.studio, (tx) => granskaFilmklipp(tx, { dealerId: DEALER, klippId, sag: 'ny', svar, av })),
    idn: async (dealerId = DEALER) => (await lasDealernsKartfilmer(v.studio, dealerId)).map(({ id }) => id),
    /** En kopia av klippet ur led 1, med egen film. Den säger inget om någon tagning. */
    kopia: async (nr: number, andrat: Rad = {}): Promise<string> => {
      const id = nyttId(nr);
      await v.admin.query('INSERT INTO studio.film_clips SELECT (jsonb_populate_record(c, $2::jsonb)).* FROM studio.film_clips c WHERE c.id = $1',
        [klipp(1), JSON.stringify({ id, take_id: null, cut_version: null, cut_position: null, ...andrat })]);
      return id;
    },
  };
}
const valet = (admin: Databaspool, id: string, andrat: Rad): Promise<void> => laggIn(admin, 'studio.clip_choices', {
  dealer_id: DEALER, clip_id: id, sha256: 'ab'.repeat(32), action: 'ge-kort', seat: 4, hand: 1, card: 1, start_anchor: 'A2.3', end_anchor: 'A1', choice: 'bortvald', ...andrat,
});

test('ogranskade och underkända klipp är med, med filernas plats, tagningen och snittversionen', async (t) => {
  const { studio, tagning, klipp, kapa: spara, granska, kopia, idn } = await start(t);
  await spara();
  await granska(klipp(3), 'underkand');
  const utanTagning = await kopia(751);
  const mallost = { plats: null, hand: null, kort: null };
  const gemensamt = {
    dealer: DEALER, riktning: null, till: { namn: 'A1', version: 'v1' }, bilderPerSekund: 24, bild: LED_1.bild, utsnitt: LED_1.utsnitt, genomskinlighet: 'mask',
  };
  const ettan = {
    ...gemensamt, handling: 'ge-kort', plats: 4, hand: 1, kort: 1, fran: { namn: 'A2.3', version: 'v1' }, rutor: 48, handbyte: 12, slappruta: 30,
    film: `prov/film/${KAPAT.film1}.mp4`, spar: `prov/film/${KAPAT.spar1}.json`,
  };
  const svepet = {
    ...gemensamt, ...mallost, handling: 'svep', fran: { namn: 'A1', version: 'v1' }, rutor: 40, handbyte: null, slappruta: null,
    film: `prov/film/${KAPAT.film3}.mp4`, spar: null,
  };
  const efterId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : 1);
  // Exakt lika: ett fält till, som person, rättighet eller metod, fäller provet.
  assert.deepEqual(await lasDealernsKartfilmer(studio, DEALER), [
    { ...ettan, id: klipp(1), tagning, version: 1 }, { ...svepet, id: klipp(3), tagning, version: 1 }, { ...ettan, id: utanTagning, tagning: null, version: null },
  ].sort(efterId));
  // Kartan har samma klipp.
  assert.deepEqual((await lasDealernsFilmklipp(studio, DEALER)).map((ett) => ett.klipp.id).sort(), await idn());
});

test('det som är privat, begärt bort, spärrat, raderat, tillbakadraget eller en annan dealers är aldrig med', async (t) => {
  const { admin, studio, klipp, kapa: spara, kopia, idn } = await start(t);
  await spara();
  const bort = { delete_requested_at: new Date() };
  const [privat, bortFilm, scenfil, privatSpar, bortSpar] = [771, 772, 773, 774, 775].map(nyttId) as [string, string, string, string, string];
  await nyFil(admin, privat);
  await nyFil(admin, bortFilm, { store: 'public', ...bort });
  await nyFil(admin, scenfil, { store: 'public', kind: 'scener' });
  await spar(admin, privatSpar, { store: 'blob' });
  await spar(admin, bortSpar, bort);
  const med = [klipp(1), klipp(3)].sort();
  for (const [nr, [vad, rad]] of ([
    ['en privat film', { film_asset_id: privat }], ['en film som är begärd bort', { film_asset_id: bortFilm }], ['en fil av ett annat slag', { film_asset_id: scenfil }],
    ['ett privat spår', { track_asset_id: privatSpar }], ['ett spår som är begärt bort', { track_asset_id: bortSpar }], ['ett spärrat klipp', { rights: 'blocked' }],
    ['en annan dealers beställning', { order_id: BESTALLNING.annans }], ['ett klipp utan utsnitt', { crop: {} }],
  ] as const).entries()) {
    await kopia(751 + nr, rad);
    assert.deepEqual(await idn(), med, vad);
  }
  const nu = new Date();
  await valet(admin, await kopia(781), { removed_at: nu, removed_by: av });
  await valet(admin, await kopia(782), { withdrawn_at: nu, withdrawn_by: av });
  assert.deepEqual(await idn(), med, 'raderat och tillbakadraget');
  await valet(admin, klipp(1), {});
  const annans = await kopia(783, { dealer_id: ANNAN });
  assert.deepEqual(await idn(), med, 'ett bortvalt klipp är kvar på kartan, och en annan dealers är inte med');
  assert.deepEqual(await idn(ANNAN), [annans]);

  // Filen begärs bort efter att klippet är sparat.
  await admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [KAPAT.film3]);
  assert.deepEqual(await idn(), [klipp(1)]);
  for (const okand of [OKAND, DOCKA, 'x', DEALER.toUpperCase()]) assert.deepEqual(await lasDealernsKartfilmer(studio, okand), [], okand);
});

test('en dealer vars person raderas eller är raderad har inga filmer', async (t) => {
  const { admin, kapa: spara, kopia, idn } = await start(t);
  await spara();
  const person = nyttId(731);
  await laggIn(admin, 'studio.persons', { id: person, slug: 'provperson-a', label: 'Provperson A', created_by: av });
  await admin.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [ANNAN, person]);
  const egen = nyttId(776);
  await nyFil(admin, egen, { store: 'public' });
  const id = await kopia(751, { dealer_id: ANNAN, film_asset_id: egen, track_asset_id: null, original_asset_id: null });
  assert.deepEqual(await idn(ANNAN), [id], 'personen är aktiv');
  await admin.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [person]);
  assert.deepEqual(await idn(ANNAN), [], 'personen raderas');
  await admin.query("UPDATE studio.persons SET status = 'erased', erased_at = now(), label = 'Raderad person' WHERE id = $1", [person]);
  assert.deepEqual(await idn(ANNAN), [], 'personen är raderad');
  assert.equal((await idn()).length, 2, 'den andra dealern är orörd');
});

test('steg 4 och en låst scen får samma klipp före och efter en sparning', async (t) => {
  const { admin, studio, som, klipp, kapa: spara, granska } = await start(t);
  const { rows: [schemat] } = await admin.query<{ id: string; version: number }>(
    'SELECT schedule_id AS id, schedule_version AS version FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [ID.scener.scen1]);
  await gor(studio, (tx) => sparaFilmdealerversion(tx, {
    dealerId: DEALER, version: 1, schema: schemat!,
    klipp: [{ klipp: { ...KLIPP, id: nyttId(784), dealer: DEALER, rorelse: null }, film: KAPAT.film, spar: KAPAT.spar }],
  }));
  await gor(studio, (tx) => godkannFilmdealerversion(tx, { dealerId: DEALER, version: 1, av }));
  await admin.query(
    'INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(s, $2::jsonb)).* FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1',
    [ID.scener.scen1, JSON.stringify({
      version: 11, dealer_kind: 'film', dealer_id: null, dealer_version: null, bake_version: null, film_dealer_id: DEALER, film_dealer_version: 1,
    })],
  );
  const svaren = async () => [
    await lasFilmdealrarnasKlipp(studio),
    await lasScenklipp(som('webb'), { sceneId: ID.scener.scen1, version: 11, filmdealer: DEALER, filmversion: 1 }, ({ path }) => path),
  ];
  const fore = await svaren();
  assert.deepEqual(fore.map((lista) => lista.length), [1, 1]);
  await spara();
  assert.deepEqual(await svaren(), fore, 'ogranskade');
  // Ett godkänt klipp når steg 4 och scenen först när en godkänd version har det med.
  await granska(klipp(1), 'godkand');
  assert.deepEqual(await svaren(), fore, 'godkänt');
  assert.equal((await lasDealernsKartfilmer(studio, DEALER)).length, 3);
});
