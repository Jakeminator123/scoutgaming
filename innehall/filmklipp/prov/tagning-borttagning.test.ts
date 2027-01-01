// Borttagningen av en tagning, som rollen studio. De fyra sista proven kör två anslutningar mot en riktig PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Databaspool, Las, Rad, Tx } from '@scout/grund-databas';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { lasSnitt, lasTagning, lasTagningensKlipp, sparaSnitt, sparaTagning, taBortTagning } from '../lagring.ts';
import { KLIPP } from './provklipp.ts';
import {
  ANNAN, av, BILD_1, BILD_2, BORTA, DEALER, DOCKA, DOCKFILM, FILM, FILM_2, gor, KOPT, laggIn, laggInVarld, nekas, NY, nyFil, nyttId, OKAND,
  samtidigt, snittet, varld,
} from './tagningsvarld.ts';

const taBort = (id: string, dealerId = DEALER) => (tx: Tx) => taBortTagning(tx, { id, dealerId, av });
/** Filerna som är begärda bort. En fil är det redan när världen läggs in, och den räknas inte. */
const begarda = async (admin: Databaspool): Promise<string[]> =>
  (await admin.query<{ id: string }>('SELECT id FROM studio.assets WHERE delete_requested_at IS NOT NULL AND id <> $1 ORDER BY id', [BORTA])).rows.map(({ id }) => id);
/** Allt som borttagningen kan ändra. */
const laget = async (admin: Databaspool): Promise<unknown> => [
  (await admin.query('SELECT id, removed_at, removed_by FROM studio.film_takes ORDER BY id')).rows,
  (await admin.query('SELECT id, delete_requested_at FROM studio.assets ORDER BY id')).rows,
];

const KLIPPFILM = nyttId(719);
/** Ett klipp gjort ur ett led i tagningen. */
const nyttKlipp = (admin: Las, nr: number, andrat: Rad): Promise<void> =>
  laggIn(admin, 'studio.film_clips', {
    id: nyttId(nr), dealer_id: DEALER, action: KLIPP.handling, seat: KLIPP.plats, hand: KLIPP.hand, card: KLIPP.kort, direction: KLIPP.riktning,
    start_anchor: KLIPP.fran.namn, start_anchor_version: KLIPP.fran.version, end_anchor: KLIPP.till.namn, end_anchor_version: KLIPP.till.version,
    method: KLIPP.metod, frames: KLIPP.rutor, fps: KLIPP.bilderPerSekund, camera: KLIPP.kamera, table_shape: KLIPP.bordsform, crop: '{}',
    transparency: KLIPP.genomskinlighet, generation: KLIPP.generation, film_asset_id: KLIPPFILM, ...andrat,
  });
const valet = (admin: Databaspool, nr: number, andrat: Rad): Promise<void> =>
  laggIn(admin, 'studio.clip_choices', {
    dealer_id: DEALER, clip_id: nyttId(nr), sha256: 'ab'.repeat(32), action: KLIPP.handling, start_anchor: KLIPP.fran.namn, end_anchor: KLIPP.till.namn,
    choice: 'bortvald', ...andrat,
  });

test('tagningen tas bort, och originalet, dockans film och stillbilderna begärs bort', async (t) => {
  const { admin, studio, tagning, bilder, snitt } = await varld(t);
  const { id } = await tagning({ bearbetad: DOCKFILM, uppgift: KOPT });
  const kvar = await tagning({ original: FILM_2 });
  await bilder(id, [0, BILD_1], [40, BILD_2]);
  await snitt(id, 1);
  assert.deepEqual(await gor(studio, taBort(id)), { utfall: 'borttagen' });
  assert.deepEqual(await begarda(admin), [FILM, DOCKFILM, BILD_1, BILD_2]);
  assert.ok((await lasTagning(studio, { id, dealerId: DEALER }))?.borttagen instanceof Date);
  assert.equal((await lasTagning(studio, { id: kvar.id, dealerId: DEALER }))?.borttagen, null);
  assert.deepEqual((await admin.query('SELECT removed_by FROM studio.film_takes WHERE id = $1', [id])).rows, [{ removed_by: av }]);

  const fore = await laget(admin);
  assert.deepEqual(await gor(studio, taBort(id)), { utfall: 'redan' });
  assert.deepEqual(await laget(admin), fore, 'den andra gången ändrar inget');
});

test('ett klipp som inte är raderat nekar med sitt namn, också när det är tillbakadraget', async (t) => {
  const { admin, studio, tagning, snitt } = await varld(t);
  const { id } = await tagning();
  await snitt(id, 1);
  await nyFil(admin, KLIPPFILM);
  const kapat = { take_id: id, cut_version: 1 };
  await nyttKlipp(admin, 751, { original_asset_id: FILM, seat: null, hand: null, card: null, direction: 'ut' });
  await nyttKlipp(admin, 752, { ...kapat, cut_position: 2 });
  await nyttKlipp(admin, 753, { ...kapat, cut_position: 1 });
  await nyttKlipp(admin, 754, { original_asset_id: FILM_2 });
  const namn = {
    utan: { id: nyttId(751), handling: 'ge-kort', led: null, riktning: 'ut' },
    andra: { id: nyttId(752), handling: 'ge-kort', led: 2, plats: 4, hand: 1, kort: 1 },
    forsta: { id: nyttId(753), handling: 'ge-kort', led: 1, plats: 4, hand: 1, kort: 1 },
  };
  const fore = await laget(admin);
  const nekar = async (...klipp: readonly unknown[]): Promise<void> => {
    assert.deepEqual(await gor(studio, taBort(id)), { utfall: 'anvands', klipp });
    assert.deepEqual(await lasTagningensKlipp(studio, { id, dealerId: DEALER }), klipp);
    assert.deepEqual(await laget(admin), fore, 'inget är ändrat');
  };
  await nekar(namn.forsta, namn.andra, namn.utan);

  const nu = new Date();
  await valet(admin, 752, { removed_at: nu, removed_by: av });
  await valet(admin, 753, { withdrawn_at: nu, withdrawn_by: av });
  await valet(admin, 751, {});
  await nekar(namn.forsta, namn.utan);

  await admin.query('UPDATE studio.clip_choices SET removed_at = $1, removed_by = $2 WHERE removed_at IS NULL', [nu, av]);
  assert.deepEqual(await gor(studio, taBort(id)), { utfall: 'borttagen' });
  assert.deepEqual(await begarda(admin), [FILM]);
});

test('ett klipp som har en av tagningens filer som underlag nekar, genom vilken kolumn och hos vilken dealer som helst', async (t) => {
  const { admin, studio, tagning, bilder } = await varld(t);
  const { id } = await tagning({ bearbetad: DOCKFILM, uppgift: KOPT });
  await bilder(id, [0, BILD_1], [40, BILD_2]);
  await nyFil(admin, KLIPPFILM);
  const fore = await laget(admin);
  const klipp = (nr: number) => ({ id: nyttId(nr), handling: 'ge-kort', led: null, plats: 4, hand: 1, kort: 1 });
  // Inget av klippen säger vilken tagning det kommer ur, och inget har tagningens film som original.
  const fallen: readonly (readonly [vad: string, nr: number, rad: Rad])[] = [
    ['dockans film som bearbetning', 771, { processed_asset_id: DOCKFILM }],
    ['originalet som referens', 772, { reference_asset_id: FILM }],
    ['dockans film som original', 773, { original_asset_id: DOCKFILM }],
    ['en stillbild som referens', 774, { original_asset_id: FILM_2, reference_asset_id: BILD_2 }],
    ['flera av filerna i samma klipp', 775, { reference_asset_id: FILM, processed_asset_id: DOCKFILM }],
    ['en annan dealers klipp', 776, { dealer_id: ANNAN, processed_asset_id: DOCKFILM }],
  ];
  for (const [vad, nr, rad] of fallen) {
    await nyttKlipp(admin, nr, rad);
    for (const gang of ['första', 'andra']) {
      assert.deepEqual(await gor(studio, taBort(id)), { utfall: 'anvands', klipp: [klipp(nr)] }, `${vad}, ${gang} gången`);
    }
    assert.deepEqual(await lasTagningensKlipp(studio, { id, dealerId: DEALER }), [klipp(nr)], vad);
    assert.deepEqual(await laget(admin), fore, `${vad}: ingen fil är begärd bort och tagningen står kvar`);
    await valet(admin, nr, { removed_at: new Date(), removed_by: av, dealer_id: rad.dealer_id ?? DEALER });
  }

  // Två klipp på samma fil är två rader, och ett klipp som pekar på två av filerna är en.
  await nyttKlipp(admin, 777, { processed_asset_id: DOCKFILM });
  await nyttKlipp(admin, 778, { dealer_id: ANNAN, reference_asset_id: FILM, processed_asset_id: DOCKFILM });
  assert.deepEqual(await gor(studio, taBort(id)), { utfall: 'anvands', klipp: [klipp(777), klipp(778)] });
  // Ett tillbakadraget klipp låser, och ett raderat gör det inte.
  const nu = new Date();
  await valet(admin, 777, { withdrawn_at: nu, withdrawn_by: av });
  await valet(admin, 778, { removed_at: nu, removed_by: av, dealer_id: ANNAN });
  assert.deepEqual(await gor(studio, taBort(id)), { utfall: 'anvands', klipp: [klipp(777)] });
  assert.deepEqual(await laget(admin), fore);
  await admin.query('UPDATE studio.clip_choices SET removed_at = $1, removed_by = $2 WHERE removed_at IS NULL', [nu, av]);
  assert.deepEqual(await gor(studio, taBort(id)), { utfall: 'borttagen' });
  assert.deepEqual(await begarda(admin), [FILM, DOCKFILM, BILD_1, BILD_2]);
});

test('en ankarbild och en rörelse som pekar på tagningens fil stoppar allt', async (t) => {
  const { admin, studio, tagning } = await varld(t);
  const jobb = nyttId(780);
  await laggIn(admin, 'studio.jobs', { id: jobb, kind: 'prov-steg', payload: '{}', max_attempts: 1, lease_seconds: 60, created_by: av });
  const ankarbild = (dockruta: string, bild: string): Promise<unknown> => admin.query(
    `INSERT INTO studio.film_anchor_images (dealer_id, anchor, anchor_version, camera, table_shape, light, motion_id, motion_version, motion_frame,
      dock_asset_id, image_asset_id, job_id)
    SELECT $1, 'A1', 'v1', 'kamera-1', 'halvcirkel', 'ljus-1', motion_id, version, 0, $2, $3, $4 FROM studio.motion_versions ORDER BY motion_id LIMIT 1`,
    [DEALER, dockruta, bild, jobb],
  );
  const rorelse = (version: number, fil: Rad): Promise<unknown> => admin.query(
    `INSERT INTO studio.motion_versions SELECT (jsonb_populate_record(m, $1::jsonb)).* FROM studio.motion_versions m ORDER BY motion_id LIMIT 1`,
    [JSON.stringify({ version, ...fil })],
  );
  const fallen: readonly (readonly [vad: string, peka: (fil: string) => Promise<unknown>])[] = [
    ['ankarbildens dockruta', (fil) => ankarbild(fil, BILD_2)],
    ['ankarbilden', (fil) => ankarbild(BILD_1, fil)],
    ['rörelsen', (fil) => rorelse(91, { asset_id: fil })],
    ['rörelsens referens', (fil) => rorelse(92, { reference_asset_id: fil })],
  ];
  for (const [nr, [vad, peka]] of fallen.entries()) {
    const original = nyttId(781 + nr);
    await nyFil(admin, original);
    const { id } = await tagning({ original });
    await peka(original);
    const fore = await laget(admin);
    await nekas(gor(studio, taBort(id)), 'anvands', vad);
    assert.deepEqual(await laget(admin), fore, vad);
  }
});

test('en fil som inte får tas bort stoppar allt', async (t) => {
  const { admin, studio, tagning, bilder } = await varld(t);
  const { id } = await tagning();
  await bilder(id, [0, BILD_1], [40, BILD_2]);
  // En låst scen visar den ena stillbilden.
  await admin.query(
    `INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM studio.scene_versions r WHERE r.scene_id = $2 AND r.version = 1`,
    [JSON.stringify({
      version: 11, dealer_kind: 'stillbild', dealer_id: null, dealer_version: null, bake_version: null, schedule_id: null, schedule_version: null,
      still_asset_id: BILD_2,
    }), ID.scener.scen1],
  );
  const fore = await laget(admin);
  await nekas(gor(studio, taBort(id)), 'anvands');
  assert.deepEqual(await laget(admin), fore);
});

test('en annan dealers tagning svarar precis som en okänd, och inget ändras', async (t) => {
  const { admin, studio, tagning } = await varld(t);
  const { id } = await tagning();
  const fore = await laget(admin);
  const felet = (sokt: string, dealerId: string): Promise<unknown> => gor(studio, taBort(sokt, dealerId)).then(() => assert.fail('godtogs'), (fel: unknown) => fel);
  const okand = await felet(OKAND, DEALER);
  await nekas(Promise.reject(okand as Error), 'saknas');
  for (const [vad, sokt, dealerId] of [
    ['en annan dealers', id, ANNAN], ['en okänd dealer', id, OKAND], ['en docka', id, DOCKA], ['ett trasigt id', 'x', DEALER], ['en trasig dealer', id, 'x'],
  ] as const) assert.deepEqual(await felet(sokt, dealerId), okand, vad);
  assert.deepEqual(await lasTagningensKlipp(studio, { id, dealerId: ANNAN }), []);
  assert.deepEqual(await lasTagningensKlipp(studio, { id: 'x', dealerId: DEALER }), []);
  await nekas(gor(studio, (tx) => taBortTagning(tx, { id, dealerId: DEALER, av: 'x' })), 'ogiltigt');
  assert.deepEqual(await laget(admin), fore);
});

test('en fil som en annan tagning har kvar tas bort först med den sista', async (t) => {
  const { admin, studio, tagning } = await varld(t);
  const ett = await tagning({ bearbetad: DOCKFILM, uppgift: KOPT });
  const tva = await tagning({ dealerId: ANNAN, original: FILM_2, bearbetad: DOCKFILM, uppgift: KOPT });
  // Dockans film är också en egen tagning.
  const dockan = await tagning({ original: DOCKFILM });
  await gor(studio, taBort(ett.id));
  assert.deepEqual(await begarda(admin), [FILM]);
  await gor(studio, taBort(dockan.id));
  assert.deepEqual(await begarda(admin), [FILM]);
  await gor(studio, taBort(tva.id, ANNAN));
  assert.deepEqual(await begarda(admin), [FILM, FILM_2, DOCKFILM]);
});

test('ett klipp på en delad dockfilm låser bara den tagning som tar filmen med sig', async (t) => {
  const { admin, studio, tagning } = await varld(t);
  const ett = await tagning({ bearbetad: DOCKFILM, uppgift: KOPT });
  const tva = await tagning({ dealerId: ANNAN, original: FILM_2, bearbetad: DOCKFILM, uppgift: KOPT });
  await nyFil(admin, KLIPPFILM);
  await nyttKlipp(admin, 751, { processed_asset_id: DOCKFILM });
  assert.deepEqual(await lasTagningensKlipp(studio, { id: ett.id, dealerId: DEALER }), []);
  assert.deepEqual(await gor(studio, taBort(ett.id)), { utfall: 'borttagen' });
  assert.deepEqual(await begarda(admin), [FILM]);

  const fore = await laget(admin);
  const klipp = [{ id: nyttId(751), handling: 'ge-kort', led: null, plats: 4, hand: 1, kort: 1 }];
  assert.deepEqual(await lasTagningensKlipp(studio, { id: tva.id, dealerId: ANNAN }), klipp);
  assert.deepEqual(await gor(studio, taBort(tva.id, ANNAN)), { utfall: 'anvands', klipp });
  assert.deepEqual(await laget(admin), fore);
  await valet(admin, 751, { removed_at: new Date(), removed_by: av });
  assert.deepEqual(await gor(studio, taBort(tva.id, ANNAN)), { utfall: 'borttagen' });
  assert.deepEqual(await begarda(admin), [FILM, FILM_2, DOCKFILM]);
});

test('en dealer med en person: samma väg, också när personen håller på att raderas', async (t) => {
  const { admin, studio, tagning, bilder } = await varld(t);
  const person = nyttId(731);
  await laggIn(admin, 'studio.persons', { id: person, slug: 'person-731', label: 'Provperson', created_by: av });
  await admin.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [ANNAN, person]);
  const egna = [741, 742, 743].map(nyttId) as [string, string, string];
  for (const id of egna) await nyFil(admin, id, { person_id: person });
  const ett = await tagning({ dealerId: ANNAN, original: egna[0] });
  const tva = await tagning({ dealerId: ANNAN, original: egna[1] });
  await bilder(ett.id, [0, egna[2]]);
  assert.deepEqual(await gor(studio, taBort(ett.id, ANNAN)), { utfall: 'borttagen' });
  assert.deepEqual(await begarda(admin), [egna[0], egna[2]]);

  // Raderingen av personen har redan begärt bort filen. Tiden står kvar.
  await admin.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [person]);
  await admin.query("UPDATE studio.assets SET delete_requested_at = now() + interval '1 hour' WHERE id = $1", [egna[1]]);
  const tiden = async () => (await admin.query('SELECT delete_requested_at FROM studio.assets WHERE id = $1', [egna[1]])).rows;
  const fore = await tiden();
  assert.deepEqual(await gor(studio, taBort(tva.id, ANNAN)), { utfall: 'borttagen' });
  assert.deepEqual(await tiden(), fore);
});

test('ett snitt som sparas medan tagningen tas bort väntar och får saknas', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInVarld(admin);
  const { id } = await gor(som('dealerworker'), (tx) => sparaTagning(tx, NY));
  const spara = (tx: Tx): Promise<unknown> => sparaSnitt(tx, { tagningId: id, version: 1, snitt: snittet(20), av });
  const [forsta, andra] = await samtidigt<unknown>(admin, som('studio'), taBort(id), spara);
  assert.deepEqual(forsta, { status: 'fulfilled', value: { utfall: 'borttagen' } });
  await nekas(andra.status === 'rejected' ? Promise.reject(andra.reason as Error) : Promise.resolve(), 'saknas');
  assert.equal(await lasSnitt(admin, { tagningId: id }), null);
});

test('två som tar bort samma tagning samtidigt: den ena gör det, och den andra får redan', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInVarld(admin);
  const { id } = await gor(som('dealerworker'), (tx) => sparaTagning(tx, NY));
  const svar = await samtidigt(admin, som('studio'), taBort(id), taBort(id));
  assert.deepEqual(svar.map((ett) => ett.status === 'fulfilled' && ett.value), [{ utfall: 'borttagen' }, { utfall: 'redan' }]);
  assert.deepEqual(await begarda(admin), [FILM]);
});

test('två dealrar som tar bort var sin tagning med samma dockfilm samtidigt: den sista tar filmen', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInVarld(admin);
  const spara = (dealerId: string, original: string) =>
    gor(som('dealerworker'), (tx) => sparaTagning(tx, { ...NY, dealerId, original, bearbetad: DOCKFILM, uppgift: KOPT }));
  const [ett, tva] = [await spara(DEALER, FILM), await spara(ANNAN, FILM_2)];
  const svar = await samtidigt(admin, som('studio'), taBort(ett.id), taBort(tva.id, ANNAN));
  assert.deepEqual(svar.map((en) => en.status === 'fulfilled' && en.value), [{ utfall: 'borttagen' }, { utfall: 'borttagen' }]);
  assert.deepEqual(await begarda(admin), [FILM, FILM_2, DOCKFILM]);
});

test('ett klipp hos en annan dealer som sparas medan tagningen tas bort: den som kommer sedan väntar och nekas', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInVarld(admin);
  await nyFil(admin, KLIPPFILM);
  const { id } = await gor(som('dealerworker'), (tx) => sparaTagning(tx, { ...NY, bearbetad: DOCKFILM, uppgift: KOPT }));
  const fore = await laget(admin);
  const klipp = (nr: number) => async (tx: Tx): Promise<void> => {
    await lasFilerForPekare(tx, [DOCKFILM, KLIPPFILM].map((fil) => ({ id: fil, slag: 'filmklipp' })));
    await nyttKlipp(tx, nr, { dealer_id: ANNAN, processed_asset_id: DOCKFILM });
  };
  const [, andra] = await samtidigt<unknown>(admin, som('studio'), klipp(751), taBort(id));
  const namn = { id: nyttId(751), handling: 'ge-kort', led: null, plats: 4, hand: 1, kort: 1 };
  assert.deepEqual(andra, { status: 'fulfilled', value: { utfall: 'anvands', klipp: [namn] } });
  assert.deepEqual(await laget(admin), fore);

  await valet(admin, 751, { removed_at: new Date(), removed_by: av, dealer_id: ANNAN });
  const [forsta, sen] = await samtidigt<unknown>(admin, som('studio'), taBort(id), klipp(752));
  assert.deepEqual(forsta, { status: 'fulfilled', value: { utfall: 'borttagen' } });
  await nekas(sen.status === 'rejected' ? Promise.reject(sen.reason as Error) : Promise.resolve(), 'saknas');
  assert.deepEqual((await admin.query('SELECT id FROM studio.film_clips WHERE id = $1', [nyttId(752)])).rows, []);
});
