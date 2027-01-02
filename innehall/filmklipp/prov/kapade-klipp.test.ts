// Klippen som är kapade ur en tagning, med rollernas riktiga rättigheter. De två sista proven kör två anslutningar mot en riktig
// PostgreSQL.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Databaspool, Rad, Tx } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { motas, type Motesklipp } from '../foljd.ts';
import { klippId } from '../klippid.ts';
import {
  granskaFilmklipp, type Kapatklipp, lasDealernsFilmklipp, lasFilmuppgift, lasGjordaKlipp, lasKapadeKlipp, lasTagningensKlipp, sparaFilmdealerversion,
  sparaSnitt, sparaTagning,
  taBortTagning,
} from '../lagring.ts';
import { KLIPP } from './provklipp.ts';
import {
  ANNAN, av, BESTALLNING, BILD_1, DEALER, DOCKA, DOCKFILM, FILM, FILM_2, gor, KAPAT, kapa, KAPSNITT, KOPT, laggIn, laggInKapat, laggInVarld, LED_1,
  LED_3, nekas, NY, nyFil, nyttId, OKAND, samtidigt, spar, varld,
} from './tagningsvarld.ts';

/** En tagning med snittet, hos den första dealern. */
async function start(t: TestContext, andrat: Partial<typeof NY> = {}) {
  const v = await varld(t);
  await laggInKapat(v.admin);
  const { id } = await v.tagning(andrat);
  await v.snitt(id, 1, KAPSNITT);
  return { ...v, id, spara: (val?: Parameters<typeof kapa>[1], tagningId = id) => gor(v.arbetare, kapa(tagningId, val)) };
}
const idFor = (tagning: string, led: number, generation = 'prov-1', version = 1): string => klippId({ tagning, version, led, generation });
const klippen = async (admin: Databaspool): Promise<Rad[]> =>
  (await admin.query('SELECT * FROM studio.film_clips WHERE take_id IS NOT NULL ORDER BY take_id, generation, cut_position')).rows;
/** En rörelse ur fixturen. */
const enRorelse = async (admin: Databaspool): Promise<NonNullable<Kapatklipp['rorelse']>> => {
  const { rows: [rad] } = await admin.query<{ id: string; version: number }>('SELECT motion_id AS id, version FROM studio.motion_versions ORDER BY motion_id LIMIT 1');
  return { ...rad!, forsta: 0, sista: 29 };
};
const avslaget = (utfall: PromiseSettledResult<unknown>): Promise<unknown> =>
  (utfall.status === 'rejected' ? Promise.reject(utfall.reason as Error) : Promise.resolve(utfall.value));

test('klippen får allt utom filerna ur tagningen och snittet, och väntar alltid på granskning', async (t) => {
  const { admin, id, spara } = await start(t, { original: FILM_2, bearbetad: DOCKFILM, bestallningId: BESTALLNING.egen, uppgift: KOPT });
  const rorelse = await enRorelse(admin);
  assert.deepEqual(await spara({ klipp: [LED_3, { ...LED_1, rorelse }] }), { utfall: 'ny', klipp: [idFor(id, 3), idFor(id, 1)] });
  const rader = await klippen(admin);
  const gemensamt = {
    dealer_id: DEALER, dealer_kind: 'film', direction: null, method: 'genererad-dockfilm', quality: 'prov', camera: 'kamera-1', table_shape: 'halvcirkel', fps: 24,
    original_asset_id: FILM_2, processed_asset_id: DOCKFILM, reference_asset_id: null, order_id: BESTALLNING.egen, derived_clip_id: null, derived_by: null,
    crop: { bild: LED_1.bild, utsnitt: LED_1.utsnitt }, transparency: 'mask', generation: 'prov-1', take_id: id, cut_version: 1,
    end_anchor: 'A1', start_anchor_version: 'v1', end_anchor_version: 'v1',
    rights: 'unclear', remarks: null, review: 'pending', reviewed_by: null, reviewed_at: null, source_hand: null,
  };
  // Exakt lika: en kolumn som dörren glömmer, eller fyller i onödan, fäller provet.
  assert.deepEqual(rader, [
    {
      ...gemensamt, id: idFor(id, 1), cut_position: 1, action: 'ge-kort', seat: 4, hand: 1, card: 1, start_anchor: 'A2.3', first_frame: 0, last_frame: 47,
      frames: 48, motion_id: rorelse.id, motion_version: rorelse.version, motion_first_frame: 0, motion_last_frame: 29, handover_frame: 12, release_frame: 30,
      film_asset_id: KAPAT.film1, track_asset_id: KAPAT.spar1, created_at: rader[0]!.created_at,
    },
    {
      ...gemensamt, id: idFor(id, 3), cut_position: 3, action: 'svep', seat: null, hand: null, card: null, start_anchor: 'A1', first_frame: 60, last_frame: 99,
      frames: 40, motion_id: null, motion_version: null, motion_first_frame: null, motion_last_frame: null, handover_frame: null, release_frame: null,
      film_asset_id: KAPAT.film3, track_asset_id: null, created_at: rader[1]!.created_at,
    },
  ]);
});

test('en delning bär handen som kortet tas från, från ledet till klippet på kartan', async (t) => {
  const { admin, studio, id, snitt, spara } = await start(t);
  const sista = KAPSNITT.led[2]!;
  const fallen = [[2, 1, 1], [3, 2, undefined], [4, undefined, undefined]] as const;
  for (const [version, franHand, sparad] of fallen) {
    const led = { ...sista, handling: 'dela', plats: 2, hand: 3, ...(franHand && { franHand }) } as const;
    await snitt(id, version, { ...KAPSNITT, led: [...KAPSNITT.led.slice(0, 2), led] });
    const val = { version, klipp: [LED_3] };
    assert.equal((await spara(val)).utfall, 'ny');
    assert.equal((await spara(val)).utfall, 'fanns', 'samma klipp igen');
    const klippet = idFor(id, 3, 'prov-1', version);
    const { rows: [rad] } = await admin.query('SELECT source_hand FROM studio.film_clips WHERE id = $1', [klippet]);
    assert.deepEqual(rad, { source_hand: sparad ?? null }, 'handen närmast före skrivs aldrig ut');
    const mal = { plats: 2, hand: 3, ...(sparad && { franHand: sparad }) };
    assert.deepEqual((await lasFilmuppgift(studio, { id: klippet, dealerId: DEALER }))?.uppgift.mal, mal);
    const pa = (await lasDealernsFilmklipp(studio, DEALER)).find(({ klipp }) => klipp.id === klippet);
    assert.deepEqual([pa?.uppgift.mal, pa?.kort?.mal], [mal, mal]);
    const { handling: _handling, led: _led, id: _id, ...namnet } = (await lasTagningensKlipp(studio, { id, dealerId: DEALER })).find((ett) => ett.id === klippet)!;
    assert.deepEqual(namnet, mal);
  }
});

test('samma anrop igen ger fanns, och ett annat innehåll är inaktuellt', async (t) => {
  const { admin, id, spara } = await start(t, { bestallningId: BESTALLNING.egen });
  assert.equal((await spara({ klipp: [LED_1] })).utfall, 'ny');
  // Ett omförsök som också har det som saknades.
  assert.deepEqual(await spara(), { utfall: 'ny', klipp: [idFor(id, 1), idFor(id, 3)] });
  const fore = await klippen(admin);
  assert.deepEqual(await spara({ klipp: structuredClone([LED_3, LED_1]) }), { utfall: 'fanns', klipp: [idFor(id, 3), idFor(id, 1)] });

  const rorelse = await enRorelse(admin);
  for (const andrat of [
    { film: KAPAT.film }, { spar: KAPAT.spar }, { rorelse }, { handbyte: 13 }, { slappruta: null }, { bild: { bredd: 1150, hojd: 960 } },
    { utsnitt: { ...LED_1.utsnitt, x: 287.5 } }, { genomskinlighet: 'gron' },
  ] satisfies readonly Partial<Kapatklipp>[]) await nekas(spara({ klipp: [{ ...LED_1, ...andrat }, LED_3] }), 'inaktuell', JSON.stringify(andrat));
  assert.deepEqual(await klippen(admin), fore);

  // Kolumnerna som säger var klippet kommer ifrån jämförs också. Raderna läggs in under id:t som dörren räknar fram.
  await gor(admin, (tx) => sparaSnitt(tx, { tagningId: id, version: 2, snitt: KAPSNITT, av }));
  for (const [nr, andrat] of [
    {}, { original_asset_id: FILM_2 }, { processed_asset_id: DOCKFILM }, { order_id: null }, { take_id: null, cut_version: null, cut_position: null },
    { cut_version: 2 }, { cut_position: 3 },
  ].entries()) {
    const generation = `kopia-${nr}`;
    await admin.query('INSERT INTO studio.film_clips SELECT (jsonb_populate_record(c, $2::jsonb)).* FROM studio.film_clips c WHERE c.id = $1',
      [idFor(id, 1), JSON.stringify({ id: idFor(id, 1, generation), generation, ...andrat })]);
    const igen = spara({ generation, klipp: [LED_1] });
    if (nr === 0) assert.equal((await igen).utfall, 'fanns');
    else await nekas(igen, 'inaktuell', JSON.stringify(andrat));
  }
});

test('det som inte finns, inte hör ihop eller inte får visas sparas aldrig', async (t) => {
  const { admin, id, spara, tagning, snitt, bilder } = await start(t);
  const annans = (await tagning({ dealerId: ANNAN, original: FILM_2 })).id;
  await snitt(annans, 1, KAPSNITT);
  await bilder(id, [0, BILD_1]);
  const [bortFilm, bortSpar, privatSpar, scenfil] = [nyttId(766), nyttId(767), nyttId(768), nyttId(769)] as [string, string, string, string];
  await nyFil(admin, bortFilm, { store: 'public', delete_requested_at: new Date() });
  await spar(admin, bortSpar, { delete_requested_at: new Date() });
  await spar(admin, privatSpar, { store: 'blob' });
  await nyFil(admin, scenfil, { store: 'public', kind: 'scener' });
  const ett = (andrat: Partial<Kapatklipp>) => ({ klipp: [{ ...LED_1, ...andrat }] });
  const rorelse = await enRorelse(admin);

  for (const [vad, val, tagningId] of [
    ['en annan dealers tagning', {}, annans], ['en annan dealer', { dealerId: ANNAN }], ['en okänd tagning', {}, OKAND], ['en okänd dealer', { dealerId: OKAND }],
    ['en okänd snittversion', { version: 2 }], ['ett led som inte finns', ett({ led: 4 })],
    ['en film som är begärd bort', ett({ film: bortFilm })], ['ett spår som är begärt bort', ett({ spar: bortSpar })], ['en okänd film', ett({ film: OKAND })],
    ['en fil av ett annat slag', ett({ film: scenfil })], ['en okänd rörelse', ett({ rorelse: { ...rorelse, id: OKAND } })],
    ['en okänd version av rörelsen', ett({ rorelse: { ...rorelse, version: 99 } })],
  ] as const) await nekas(spara(val, tagningId), 'saknas', vad);

  for (const [vad, val] of [
    ['ett led utan handling', ett({ led: 2, spar: null })], ['ett led med kort utan kortspår', ett({ spar: null })],
    ['en privat film', ett({ film: DOCKFILM })], ['tagningens original som film', ett({ film: FILM })], ['en stillbild som film', ett({ film: BILD_1 })],
    ['ett privat spår', ett({ spar: privatSpar })], ['ett spår som film', ett({ film: KAPAT.spar })], ['en film som spår', ett({ spar: KAPAT.film })],
    ['en generation på 41 tecken', { generation: 'a'.repeat(41) }], ['en tom generation', { generation: '' }], ['ett id som generation', { generation: id }],
    ['en generation med versaler', { generation: 'Prov-1' }], ['ett led 0', ett({ led: 0 })], ['inga klipp', { klipp: [] }],
    ['samma led två gånger', { klipp: [LED_1, { ...LED_1, film: KAPAT.film }] }], ['samma film två gånger', { klipp: [LED_1, { ...LED_3, film: LED_1.film }] }],
    ['en släppruta efter ledets sista', ett({ slappruta: 48 })], ['ett utsnitt utan bredd', ett({ utsnitt: { ...LED_1.utsnitt, bredd: 0 } })],
    ['en docka', { dealerId: DOCKA }], ['ett trasigt id', ett({ film: 'x' })],
  ] as const) await nekas(spara(val), 'ogiltigt', vad);
  assert.deepEqual(await klippen(admin), [], 'inget av det halva sparas');

  // Det som just går: den längsta generationen och ledets sista ruta.
  assert.equal((await spara({ generation: 'a'.repeat(40), ...ett({ slappruta: 47 }) })).utfall, 'ny');
  await admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [FILM]);
  await nekas(spara(), 'saknas', 'originalet är begärt bort');
});

test('en ögonblicksbild nekas av databasen', async (t) => {
  const { admin, id, arbetare } = await start(t);
  const iBild = gor(arbetare, async (tx) => {
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    return kapa(id)(tx);
  });
  await nekas(iBild, 'ogiltig_data');
  assert.deepEqual(await klippen(admin), []);
});

test('en dealer vars person raderas får inga klipp, och databasen nekar', async (t) => {
  const { admin, tagning, snitt, spara } = await start(t);
  const [person, film] = [nyttId(731), nyttId(741)];
  await laggIn(admin, 'studio.persons', { id: person, slug: 'provperson-a', label: 'Provperson A', created_by: av });
  await admin.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [ANNAN, person]);
  await nyFil(admin, film, { person_id: person });
  const { id } = await tagning({ dealerId: ANNAN, original: film });
  await snitt(id, 1, KAPSNITT);
  assert.equal((await spara({ dealerId: ANNAN, klipp: [LED_1] }, id)).utfall, 'ny');
  await admin.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [person]);
  await nekas(spara({ dealerId: ANNAN, klipp: [LED_3] }, id), 'ogiltig_data');
  assert.equal((await klippen(admin)).length, 1);
});

test('två generationer av samma snitt ger två klipp per led, och de möts aldrig', async (t) => {
  const { admin, id, spara } = await start(t);
  await spara();
  await spara({ generation: 'prov-2' });
  const alla = (await klippen(admin)).map((rad): Motesklipp & { nr: string } => ({
    nr: `${String(rad.generation)} ${String(rad.cut_position)}`, dealer: String(rad.dealer_id), generation: String(rad.generation), kamera: String(rad.camera),
    bordsform: String(rad.table_shape), plats: null, hand: null, kort: null,
    fran: { namn: String(rad.start_anchor), version: String(rad.start_anchor_version) }, till: { namn: String(rad.end_anchor), version: String(rad.end_anchor_version) },
  }));
  assert.deepEqual(alla.map(({ nr }) => nr), ['prov-1 1', 'prov-1 3', 'prov-2 1', 'prov-2 3']);
  assert.equal(new Set((await klippen(admin)).map((rad) => rad.id)).size, 4);
  const moten = alla.flatMap((a) => alla.filter((b) => motas(a, b)).map((b) => `${a.nr} > ${b.nr}`));
  assert.deepEqual(moten, ['prov-1 1 > prov-1 3', 'prov-1 3 > prov-1 3', 'prov-2 1 > prov-2 3', 'prov-2 3 > prov-2 3']);
  assert.deepEqual((await lasGjordaKlipp(admin, { tagningId: id, dealerId: DEALER, version: 1, generation: 'prov-2' })).map(({ led }) => led), [1, 3]);
});

test('sparningen rör inga versioner och inga val, och en ny snittversion lämnar de gamla klippen som de är', async (t) => {
  const { admin, studio, id, spara, snitt } = await start(t);
  const schema = nyttId(781);
  await laggIn(admin, 'studio.motion_schedules', { id: schema, version: 1, game_kind: 'blackjack', label: 'Provschema', table_shape: KLIPP.bordsform });
  await gor(studio, (tx) => sparaFilmdealerversion(tx, {
    dealerId: DEALER, version: 1, schema: { id: schema, version: 1 },
    klipp: [{ klipp: { ...KLIPP, id: nyttId(782), dealer: DEALER, rorelse: null }, film: KAPAT.film, spar: KAPAT.spar }],
  }));
  await laggIn(admin, 'studio.clip_choices', {
    dealer_id: DEALER, clip_id: nyttId(782), sha256: 'ab'.repeat(32), action: KLIPP.handling, seat: 4, hand: 1, card: 1, start_anchor: 'A2.3', end_anchor: 'A2.3',
    choice: 'forval',
  });
  const laget = () => Promise.all(['film_dealer_versions', 'film_dealer_clips', 'clip_choices'].map(async (tabell) =>
    (await admin.query(`SELECT to_jsonb(r) AS rad FROM studio.${tabell} r ORDER BY 1`)).rows));
  const fore = await laget();
  assert.deepEqual(fore.map((rader) => rader.length), [1, 1, 1]);
  await spara();
  const gamla = await klippen(admin);
  await snitt(id, 2, { ...KAPSNITT, led: [{ ...KAPSNITT.led[0]!, sista: 46 }, ...KAPSNITT.led.slice(1)] });
  await spara({ version: 2, klipp: [LED_1] });
  assert.deepEqual(await laget(), fore);
  const nu = await klippen(admin);
  assert.equal(nu.length, 3);
  for (const rad of gamla) assert.deepEqual(nu.find((en) => en.id === rad.id), rad);
});

test('läsningarna ger klippen i ordning, också underkända och raderade, och inget ur en annan tagning', async (t) => {
  const { admin, studio, arbetare, id, spara, tagning, snitt } = await start(t);
  const annans = (await tagning({ dealerId: ANNAN, original: FILM_2 })).id;
  await snitt(annans, 1, KAPSNITT);
  await snitt(id, 2, KAPSNITT);
  await spara({ version: 2, klipp: [LED_1] });
  await spara({ klipp: [LED_3, LED_1] });
  await spara({ dealerId: ANNAN, klipp: [LED_1] }, annans);
  await gor(studio, (tx) => granskaFilmklipp(tx, { dealerId: DEALER, klippId: idFor(id, 1), sag: 'ny', svar: 'underkand', av }));
  await laggIn(admin, 'studio.clip_choices', {
    dealer_id: DEALER, clip_id: idFor(id, 3), sha256: 'ab'.repeat(32), action: 'svep', start_anchor: 'A1', end_anchor: 'A1', choice: 'bortvald',
    removed_at: new Date(), removed_by: av,
  });

  const sokt = { tagningId: id, dealerId: DEALER, version: 1, generation: 'prov-1' };
  assert.deepEqual(await lasGjordaKlipp(arbetare, sokt), [
    { id: idFor(id, 1), led: 1, film: KAPAT.film1, spar: KAPAT.spar1 }, { id: idFor(id, 3), led: 3, film: KAPAT.film3, spar: null },
  ]);
  for (const andrat of [{ generation: 'prov-2' }, { version: 3 }, { dealerId: ANNAN }, { tagningId: OKAND }, { tagningId: 'x' }, { version: 0 }]) {
    assert.deepEqual(await lasGjordaKlipp(arbetare, { ...sokt, ...andrat }), [], JSON.stringify(andrat));
  }
  const [version, generation] = [1, 'prov-1'];
  assert.deepEqual(await lasKapadeKlipp(studio, { id, dealerId: DEALER }), [
    { id: idFor(id, 1), led: 1, version, generation, granskning: 'underkand' }, { id: idFor(id, 3), led: 3, version, generation, granskning: 'ny' },
    { id: idFor(id, 1, 'prov-1', 2), led: 1, version: 2, generation, granskning: 'ny' },
  ]);
  for (const fel of [{ id, dealerId: ANNAN }, { id: OKAND, dealerId: DEALER }, { id: 'x', dealerId: DEALER }]) assert.deepEqual(await lasKapadeKlipp(studio, fel), []);
  // Det raderade låser inte tagningen längre, och den dörren svarar som förut.
  assert.deepEqual((await lasTagningensKlipp(studio, { id, dealerId: DEALER })).map((ett) => ett.id).sort(), [idFor(id, 1), idFor(id, 1, 'prov-1', 2)].sort());
});

test('rollerna webb och spelserver nekas av databasen', async (t) => {
  const { admin, som, id } = await start(t);
  for (const roll of ['webb', 'spelserver'] as const) {
    const nekad = (arbete: Promise<unknown>): Promise<void> =>
      assert.rejects(arbete, (fel: Error & { code?: string }) => fel.code === '42501' || fel.cause === '42501', roll);
    await nekad(gor(som(roll), kapa(id)));
    await nekad(som(roll).query('INSERT INTO studio.film_clips (id, take_id, cut_version, cut_position) VALUES ($1, $2, 1, 1)', [OKAND, id]));
    await nekad(lasGjordaKlipp(som(roll), { tagningId: id, dealerId: DEALER, version: 1, generation: 'prov-1' }));
    await nekad(lasKapadeKlipp(som(roll), { id, dealerId: DEALER }));
  }
  assert.deepEqual(await klippen(admin), []);
});

// Två samtidigt -----------------------------------------------------------------------------------------------------------

async function startRiktig(t: TestContext) {
  const { admin, som } = await nyProvdatabas(t);
  await laggInVarld(admin);
  await laggInKapat(admin);
  const [studio, arbetare] = [som('studio'), som('dealerworker')];
  const nyTagning = (andrat: Partial<typeof NY>): Promise<string> => gor(arbetare, async (tx) => {
    const { id } = await sparaTagning(tx, { ...NY, ...andrat });
    await sparaSnitt(tx, { tagningId: id, version: 1, snitt: KAPSNITT, av });
    return id;
  });
  return { admin, studio, arbetare, nyTagning };
}

test('två samtidiga sparningar av samma tagning ger ett klipp per led', async (t) => {
  const { admin, arbetare, nyTagning } = await startRiktig(t);
  const id = await nyTagning({});
  const idn = [idFor(id, 1), idFor(id, 3)];
  const svar = await samtidigt(admin, arbetare, kapa(id), kapa(id));
  assert.deepEqual(svar.map((ett) => ett.status === 'fulfilled' && ett.value), [{ utfall: 'ny', klipp: idn }, { utfall: 'fanns', klipp: idn }]);
  assert.deepEqual((await klippen(admin)).map((rad) => rad.id), idn);

  // Två försök som har laddat upp var sin film: det andra får inget eget klipp.
  const generation = 'prov-2';
  const [forsta, andra] = await samtidigt(admin, arbetare, kapa(id, { generation }), kapa(id, { generation, klipp: [{ ...LED_1, film: KAPAT.film }, LED_3] }));
  assert.equal(forsta.status, 'fulfilled');
  await nekas(avslaget(andra), 'inaktuell');
  const nya = (await klippen(admin)).filter((rad) => rad.generation === generation);
  assert.deepEqual(nya.map((rad) => rad.film_asset_id), [KAPAT.film1, KAPAT.film3]);
});

test('klippen sparas medan tagningen tas bort, åt båda hållen: den som kommer sist nekas', async (t) => {
  const { admin, studio, arbetare, nyTagning } = await startRiktig(t);
  const [ett, tva] = [await nyTagning({}), await nyTagning({ original: FILM_2 })];
  // Filmen blir kvar när tagningen tas bort, för en annan tagning har den. Då är det bara dealerns lås som stoppar klippet.
  await nyTagning({ dealerId: ANNAN, original: DOCKFILM, bearbetad: FILM_2, uppgift: KOPT });
  const taBort = (id: string) => (tx: Tx) => taBortTagning(tx, { id, dealerId: DEALER, av });
  const borttagna = async (): Promise<unknown[]> => (await admin.query('SELECT id FROM studio.film_takes WHERE removed_at IS NOT NULL')).rows.map(({ id }) => id);

  const [sparad, nekad] = await samtidigt<unknown>(admin, arbetare, kapa(ett), taBort(ett), studio);
  assert.equal(sparad.status, 'fulfilled');
  assert.deepEqual(nekad, {
    status: 'fulfilled',
    value: {
      utfall: 'anvands',
      klipp: [{ id: idFor(ett, 1), handling: 'ge-kort', led: 1, plats: 4, hand: 1, kort: 1 }, { id: idFor(ett, 3), handling: 'svep', led: 3 }],
    },
  });
  assert.deepEqual(await borttagna(), []);

  const [borta, sen] = await samtidigt<unknown>(admin, studio, taBort(tva), kapa(tva), arbetare);
  assert.deepEqual(borta, { status: 'fulfilled', value: { utfall: 'borttagen' } });
  await nekas(avslaget(sen), 'saknas');
  assert.deepEqual(await borttagna(), [tva]);
  assert.deepEqual((await admin.query(
    'SELECT FROM studio.film_clips c JOIN studio.film_takes t ON t.id = c.take_id OR t.original_asset_id = c.original_asset_id WHERE t.removed_at IS NOT NULL',
  )).rows, [], 'inget klipp pekar på en borttagen tagning');
});
