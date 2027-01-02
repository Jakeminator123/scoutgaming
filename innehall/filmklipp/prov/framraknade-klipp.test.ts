// Kort som är framräknade ur ett klipp, med rollernas riktiga rättigheter. De tre sista proven kör två anslutningar mot en riktig
// PostgreSQL.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Databaspool, Rad, Tx } from '@scout/grund-databas';
import { PersonFel } from '@scout/innehall-personer/fel';
import { dealerbevis, lamnaSamtycke } from '@scout/innehall-personer/lagring';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { nyProvdatabas } from '@scout/prov-databas';
import { framraknade, type Listrad, type Spelarkort, spelarkort } from '../framrakning.ts';
import { kapgeneration } from '../generation.ts';
import { framraknatId } from '../klippid.ts';
import {
  granskaFilmklipp, type Kapatklipp, lasDealernsKartfilmer, lasFramraknadeKlipp, lasGjordaKlipp, lasKapadeKlipp, lasTagningensKlipp, sparaFramraknatKlipp,
  sparaSnitt, sparaTagning, sparaTagningensKlipp, taBortTagning, taFilmklippfiler,
} from '../lagring.ts';
import type { Snitt } from '../tagning.ts';
import {
  ANNAN, av, BESTALLNING, DEALER, DOCKFILM, FILM, FILM_2, gor, KAPAT, KOPT, laggIn, laggInKapat, laggInVarld, LED_1, nekas, NY, nyFil, nyttId, nyttKlipp, OKAND,
  samtidigt, spar, varld,
} from './tagningsvarld.ts';

// Källans kort och vägar söks i spelets lista, så att ett nytt paket inte fäller provet.
const KALLANS: Spelarkort = { plats: 4, hand: 1, kort: 1 };
const MAL: Spelarkort = { ...KALLANS, kort: 2 };
const LANGT: Spelarkort = { plats: 4, hand: 2, kort: 2 };
const radFor = (kort: Spelarkort, duger: (rad: Listrad) => boolean): Listrad =>
  STANDARD_1.find((rad) => { const en = spelarkort(rad); return en !== null && JSON.stringify(en) === JSON.stringify(kort) && duger(rad); })!;
const sammaVag = (en: Listrad) => (rad: Listrad): boolean => rad.handling === en.handling && rad.fran.namn === en.fran.namn && rad.till.namn === en.till.namn;
/** Hela given, och vägen till handen vid kortet: dess sista ställning är en för varje kort. */
const GIV = radFor(KALLANS, ({ fran, till }) => fran.namn === till.namn);
const VID = radFor(KALLANS, (rad) => rad.handling === GIV.handling && radFor(MAL, sammaVag(rad)).till.version !== rad.till.version);

const ledet = (rad: Listrad, forsta: number, sista: number): Snitt['led'][number] =>
  ({ ...KALLANS, handling: rad.handling, riktning: null, forsta, sista, fran: rad.fran, till: rad.till, rorelse: null, knutar: [] });
/** Led 1 är given, led 2 visar inget som någon känner igen och led 3 slutar med handen vid kortet. */
const SNITT: Snitt = {
  form: 1,
  led: [
    ledet(GIV, 0, 47),
    { handling: null, plats: null, hand: null, kort: null, riktning: null, forsta: 47, sista: 60, fran: GIV.till, till: VID.fran, rorelse: null, knutar: [] },
    ledet(VID, 60, 99),
  ],
};
const LED_3: Kapatklipp = { ...LED_1, led: 3, film: KAPAT.film3, spar: KAPAT.spar };
/** Filerna som jobbet har räknat fram. */
const NYA = { film: nyttId(771), spar: nyttId(772), film2: nyttId(773), spar2: nyttId(774) };
type Nytt = Parameters<typeof sparaFramraknatKlipp>[1];

async function laggInFiler(admin: Databaspool): Promise<void> {
  await laggInKapat(admin);
  for (const id of [NYA.film, NYA.film2]) await nyFil(admin, id, { store: 'public' });
  for (const id of [NYA.spar, NYA.spar2]) await spar(admin, id);
}
const kallorUr = (tagningId: string, andrat: Partial<Parameters<typeof sparaTagningensKlipp>[1]> = {}) => async (tx: Tx): Promise<readonly string[]> =>
  (await sparaTagningensKlipp(tx, { tagningId, dealerId: DEALER, version: 1, generation: kapgeneration(tagningId), klipp: [LED_1, LED_3], ...andrat })).klipp;
const rakna = (kalla: string, andrat: Partial<Nytt> = {}) => (tx: Tx) =>
  sparaFramraknatKlipp(tx, { dealerId: DEALER, kalla, mal: MAL, film: NYA.film, spar: NYA.spar, ...andrat });
const idFor = (kalla: string, tagning: string, mal = MAL): string => framraknatId({ klipp: kalla, mal, generation: kapgeneration(tagning) });
const raden = async (db: Databaspool, id: string): Promise<Rad> => (await db.query('SELECT * FROM studio.film_clips WHERE id = $1', [id])).rows[0]!;
const framraknadeRader = async (db: Databaspool): Promise<Rad[]> =>
  (await db.query('SELECT * FROM studio.film_clips WHERE derived_clip_id IS NOT NULL ORDER BY derived_clip_id, seat, hand, card')).rows;
const granska = (klippId: string, svar: 'godkand' | 'underkand', dealerId = DEALER) => (tx: Tx) => granskaFilmklipp(tx, { dealerId, klippId, sag: 'ny', svar, av });
/** Ägaren raderar klippet på kartan. */
const raderatVal = (admin: Databaspool, klipp: string): Promise<void> => laggIn(admin, 'studio.clip_choices', {
  dealer_id: DEALER, clip_id: klipp, sha256: 'ab'.repeat(32), action: GIV.handling, seat: 4, hand: 1, card: 1, start_anchor: GIV.fran.namn, end_anchor: GIV.till.namn,
  choice: 'bortvald', removed_at: new Date(), removed_by: av,
});

/** En tagning hos den första dealern med två kapade klipp av samma kort. Det första följer en av fixturens rörelser om `foljer`. */
async function start(t: TestContext, andrat: Partial<typeof NY> = {}, foljer = false) {
  const v = await varld(t);
  await laggInFiler(v.admin);
  const { rows: [en] } = await v.admin.query<{ id: string; version: number }>('SELECT motion_id AS id, version FROM studio.motion_versions ORDER BY motion_id LIMIT 1');
  const klipp: readonly Kapatklipp[] = [{ ...LED_1, rorelse: foljer ? { ...en!, forsta: 0, sista: 29 } : null }, LED_3];
  const { id } = await v.tagning(andrat);
  await v.snitt(id, 1, SNITT);
  const [giv, vid] = await gor(v.arbetare, kallorUr(id, { klipp })) as [string, string];
  return { ...v, id, giv, vid, rakna: (val?: Partial<Nytt>, kalla = giv) => gor(v.arbetare, rakna(kalla, val)) };
}

test('klippet är källans i allt utom kortet och filerna, väntar alltid på granskning, och källan är orörd', async (t) => {
  const v = await start(t, { original: FILM_2, bearbetad: DOCKFILM, bestallningId: BESTALLNING.egen, uppgift: KOPT }, true);
  const { admin, studio, id, giv, vid } = v;
  // Källan följer en rörelse, är godkänd av ägaren och har klar rättighet. Inget av det följer med.
  await gor(studio, granska(giv, 'godkand'));
  await admin.query("UPDATE studio.film_clips SET rights = 'cleared' WHERE id = $1", [giv]);
  const [kalla, kallan3] = [await raden(admin, giv), await raden(admin, vid)];
  assert.deepEqual([kalla.review, kalla.rights, kalla.motion_last_frame, kalla.order_id], ['approved', 'cleared', 29, BESTALLNING.egen]);

  assert.deepEqual(await v.rakna(), { utfall: 'ny', klipp: idFor(giv, id) });
  const nytt = {
    card: 2, motion_id: null, motion_version: null, motion_first_frame: null, motion_last_frame: null, take_id: null, cut_version: null, cut_position: null,
    derived_by: 'flyttat-kort', rights: 'unclear', review: 'pending', reviewed_by: null, reviewed_at: null, remarks: null,
  };
  const ett = await raden(admin, idFor(giv, id));
  // Exakt lika: en kolumn som dörren glömmer, eller tar med i onödan, fäller provet.
  assert.deepEqual(ett, { ...kalla, ...nytt, id: idFor(giv, id), derived_clip_id: giv, film_asset_id: NYA.film, track_asset_id: NYA.spar, created_at: ett.created_at });
  assert.deepEqual([kalla.original_asset_id, kalla.processed_asset_id, kalla.generation], [FILM_2, DOCKFILM, kapgeneration(id)]);

  // Handen vid kortet flyttar med kortet, så klippet slutar i det nya kortets ställning.
  await v.rakna({ film: NYA.film2, spar: NYA.spar2 }, vid);
  const tva = await raden(admin, idFor(vid, id));
  const slutet = radFor(MAL, sammaVag(VID)).till.version;
  assert.notEqual(slutet, kallan3.end_anchor_version);
  assert.deepEqual(tva, {
    ...kallan3, ...nytt, id: idFor(vid, id), derived_clip_id: vid, end_anchor_version: slutet, film_asset_id: NYA.film2, track_asset_id: NYA.spar2, created_at: tva.created_at,
  });
  assert.deepEqual([await raden(admin, giv), await raden(admin, vid)], [kalla, kallan3], 'källorna är orörda');
});

test('samma anrop igen ger fanns, en annan film till samma kort är inaktuell, och ett annat kort är ett annat klipp', async (t) => {
  const v = await start(t);
  const { admin, giv, id } = v;
  await v.rakna();
  const fore = await framraknadeRader(admin);
  assert.deepEqual(await v.rakna({ mal: { kort: 2, hand: 1, plats: 4 } }), { utfall: 'fanns', klipp: idFor(giv, id) });
  for (const andrat of [{ film: NYA.film2 }, { spar: NYA.spar2 }]) await nekas(v.rakna(andrat), 'inaktuell', JSON.stringify(andrat));
  assert.deepEqual(await framraknadeRader(admin), fore);

  const mal = { ...MAL, kort: 7 };
  assert.deepEqual(await v.rakna({ mal, film: NYA.film2, spar: NYA.spar2 }), { utfall: 'ny', klipp: idFor(giv, id, mal) });
  assert.equal((await framraknadeRader(admin)).length, 2);
});

test('fel kort, fel filer och fel källa nekas, och inget sparas', async (t) => {
  const v = await start(t);
  const { admin, arbetare, giv, id, tagning, snitt } = v;
  const [bortFilm, bortSpar, privatSpar, utanTagning] = [nyttId(775), nyttId(776), nyttId(777), nyttId(778)] as [string, string, string, string];
  await nyFil(admin, bortFilm, { store: 'public', delete_requested_at: new Date() });
  await spar(admin, bortSpar, { delete_requested_at: new Date() });
  await spar(admin, privatSpar, { store: 'blob' });
  // Ett uppladdat klipp, som inte är kapat ur någon tagning men i övrigt duger.
  await admin.query(
    `INSERT INTO studio.film_clips SELECT (jsonb_populate_record(c, $2::jsonb)).* FROM studio.film_clips c WHERE c.id = $1`,
    [giv, JSON.stringify({ id: utanTagning, take_id: null, cut_version: null, cut_position: null })],
  );
  // Den andra dealerns klipp, och ett med ett annat räknesätt.
  const annans = (await tagning({ dealerId: ANNAN, original: FILM_2 })).id;
  await snitt(annans, 1, SNITT);
  const [annansKlipp] = await gor(arbetare, kallorUr(annans, { dealerId: ANNAN, klipp: [LED_1] }));
  const [gammalt] = await gor(arbetare, kallorUr(id, { generation: 'kapad-0-gammal', klipp: [LED_1] }));

  assert.equal(framraknade({ ...KALLANS, handling: GIV.handling, riktning: null, fran: GIV.fran, till: GIV.till, bordsform: NY.uppgift.bordsform }, STANDARD_1)
    .find(({ mal }) => JSON.stringify(mal) === JSON.stringify(LANGT))?.utfall, 'for-langt');
  for (const [vad, val, kalla] of [
    ['ett kort för långt bort', { mal: LANGT }], ['källans eget kort', { mal: KALLANS }], ['en annan plats', { mal: { ...MAL, plats: 5 } }], ['ett kort som listan inte har', { mal: { ...MAL, kort: 9 } }],
    ['dealerns kort', { mal: { plats: null, hand: null, kort: 2 } as unknown as Spelarkort }], ['källans egen film', { film: KAPAT.film1 }], ['källans eget spår', { spar: KAPAT.spar1 }],
    ['tagningens film', { film: FILM }], ['en privat film', { film: DOCKFILM }], ['ett privat spår', { spar: privatSpar }], ['ett spår som film', { film: NYA.spar2 }],
    ['en film som spår', { spar: NYA.film2 }], ['samma fil två gånger', { spar: NYA.film }], ['ett trasigt id', { film: 'x' }], ['ett trasigt id till källan', {}, 'x'],
    ['en källa utan tagning', {}, utanTagning], ['en källa med ett äldre räknesätt', {}, gammalt],
  ] as const) await nekas(v.rakna(val, kalla), 'ogiltigt', vad);
  for (const [vad, val, kalla] of [
    ['en okänd källa', {}, OKAND], ['en annan dealers källa', {}, annansKlipp], ['en annan dealer', { dealerId: ANNAN }], ['en okänd dealer', { dealerId: OKAND }],
    ['en film som är begärd bort', { film: bortFilm }], ['ett spår som är begärt bort', { spar: bortSpar }], ['en okänd film', { film: OKAND }],
  ] as const) await nekas(v.rakna(val, kalla), 'saknas', vad);
  assert.deepEqual(await framraknadeRader(admin), []);

  // Ett framräknat klipp är aldrig en källa, hur nära nästa kort än ligger.
  const { klipp } = await v.rakna();
  await nekas(v.rakna({ mal: { ...MAL, kort: 3 }, film: NYA.film2, spar: NYA.spar2 }, klipp), 'ogiltigt', 'ett framräknat klipp som källa');
  assert.equal((await framraknadeRader(admin)).length, 1);
});

test('en källa som är underkänd eller spärrad, eller vars filer är begärda bort, ger inget nytt', async (t) => {
  const v = await start(t);
  const { admin, studio, giv, vid } = v;
  // En fil begärs bort en enda gång, så varje fall rullas tillbaka.
  const ANGRA = new Error('ångra');
  const nekasEfter = (sql: string, id: string, vad: string): Promise<void> => assert.rejects(gor(admin, async (tx) => {
    await tx.query(sql, [id]);
    await nekas(rakna(giv)(tx), 'saknas', vad);
    throw ANGRA;
  }), ANGRA);
  await nekasEfter("UPDATE studio.film_clips SET rights = 'blocked' WHERE id = $1", giv, 'spärrad');
  for (const [vad, fil] of [['filmen', KAPAT.film1], ['spåret', KAPAT.spar1], ['originalet', FILM]] as const) {
    await nekasEfter('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', fil, vad);
  }
  await gor(studio, granska(giv, 'underkand'));
  await nekas(v.rakna(), 'saknas', 'underkänd');
  assert.deepEqual(await framraknadeRader(admin), []);
  assert.equal((await v.rakna({}, vid)).utfall, 'ny', 'den andra källan är som förut');
});

test('dras personens ja tillbaka sparas inget mer, och filmen och spåret hittas som personens', async (t) => {
  const v = await start(t);
  const { admin, studio, arbetare, tagning, snitt } = v;
  const [person, film, bevisfil, klippfilm, klippspar, nu] = [nyttId(731), nyttId(741), nyttId(742), nyttId(743), nyttId(744), new Date()] as const;
  await laggIn(admin, 'studio.persons', { id: person, slug: 'provperson-a', label: 'Provperson A', created_by: av });
  await admin.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [ANNAN, person]);
  await nyFil(admin, film, { person_id: person });
  await nyFil(admin, bevisfil, { kind: 'personer', person_id: person, content_type: 'image/jpeg' });
  await gor(studio, (tx) => lamnaSamtycke(tx, {
    personId: person, samtycke: 'bygga-och-visa', textversion: 'text-1', satt: 'papper', bevisFilId: bevisfil, kontoId: av, nu: new Date(nu.getTime() - 60_000),
  }));
  await nyFil(admin, klippfilm, { store: 'public' });
  await spar(admin, klippspar);
  const { id } = await tagning({ dealerId: ANNAN, original: film });
  await snitt(id, 1, SNITT);
  const [kalla] = await gor(arbetare, kallorUr(id, { dealerId: ANNAN, klipp: [{ ...LED_1, film: klippfilm, spar: klippspar }] })) as [string];
  // Som jobbet gör det: ja:et prövas i samma transaktion som klippet sparas.
  const jobbet = (val: Partial<Nytt>) => gor(arbetare, async (tx) => {
    await dealerbevis(tx, { dealerId: ANNAN, andamal: 'bygga', nu });
    return rakna(kalla, { dealerId: ANNAN, ...val })(tx);
  });
  assert.equal((await jobbet({})).utfall, 'ny');
  const personens = (await admin.query<{ id: string }>('SELECT asset_id AS id FROM studio.person_files WHERE person_id = $1', [person])).rows.map((rad) => rad.id);
  for (const fil of [NYA.film, NYA.spar]) assert.ok(personens.includes(fil), 'raderingen av personen hittar filen');

  const nasta = { mal: { ...MAL, kort: 3 }, film: NYA.film2, spar: NYA.spar2 };
  await admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [person]);
  await assert.rejects(jobbet(nasta), (fel: unknown) => fel instanceof PersonFel && fel.kod === 'samtycke_saknas');
  // Också utan den prövningen nekar databasen när personen raderas.
  await admin.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [person]);
  await nekas(v.rakna({ dealerId: ANNAN, ...nasta }, kalla), 'ogiltig_data');
  assert.equal((await framraknadeRader(admin)).length, 1);
});

test('det framräknade räknas inte som kapat, men låser tagningen också när källan är raderad', async (t) => {
  const v = await start(t);
  const { admin, studio, arbetare, id, giv, vid } = v;
  const sokt = { tagningId: id, dealerId: DEALER, version: 1, generation: kapgeneration(id) };
  const laget = async () => [await lasGjordaKlipp(arbetare, sokt), await lasKapadeKlipp(studio, { id, dealerId: DEALER })];
  const fore = await laget();
  const { klipp } = await v.rakna();
  await v.rakna({ mal: { ...MAL, kort: 3 }, film: NYA.film2, spar: NYA.spar2 });
  assert.deepEqual(await laget(), fore, 'läsningarna av kapade klipp är oförändrade');

  await gor(studio, granska(klipp, 'underkand'));
  const generation = kapgeneration(id);
  const facit = [
    { id: klipp, mal: MAL, generation, granskning: 'underkand', film: NYA.film, spar: NYA.spar },
    { id: idFor(giv, id, { ...MAL, kort: 3 }), mal: { ...MAL, kort: 3 }, generation, granskning: 'ny', film: NYA.film2, spar: NYA.spar2 },
  ];
  for (const roll of [studio, arbetare]) assert.deepEqual(await lasFramraknadeKlipp(roll, { kalla: giv, dealerId: DEALER }), facit);
  for (const fel of [{ kalla: vid, dealerId: DEALER }, { kalla: giv, dealerId: ANNAN }, { kalla: 'x', dealerId: DEALER }]) assert.deepEqual(await lasFramraknadeKlipp(studio, fel), []);
  assert.deepEqual((await lasDealernsKartfilmer(studio, DEALER)).filter((ett) => ett.id === klipp).map(({ kort, tagning, version }) => [kort, tagning, version]), [[2, null, null]]);

  // Raderas källan försvinner bara dess egna filer.
  assert.deepEqual([...await gor(studio, (tx) => taFilmklippfiler(tx, { dealerId: DEALER, klipp: [giv] }))].sort(), [KAPAT.film1, KAPAT.spar1].sort());
  for (const ett of [giv, vid]) await raderatVal(admin, ett);
  const lasande = [klipp, facit[1]!.id].sort().map((ett) => ({ id: ett, handling: GIV.handling, led: null, plats: 4, hand: 1, kort: ett === klipp ? 2 : 3 }));
  assert.deepEqual(await lasTagningensKlipp(studio, { id, dealerId: DEALER }), lasande);
  assert.deepEqual(await gor(studio, (tx) => taBortTagning(tx, { id, dealerId: DEALER, av })), { utfall: 'anvands', klipp: lasande });
});

test('rollerna webb och spelserver nekas av databasen', async (t) => {
  const { admin, som, giv } = await start(t);
  await nyttKlipp(admin, 779, { film_asset_id: NYA.film2 });
  for (const roll of ['webb', 'spelserver'] as const) {
    const nekad = (arbete: Promise<unknown>): Promise<void> =>
      assert.rejects(arbete, (fel: Error & { code?: string }) => fel.code === '42501' || fel.cause === '42501', roll);
    await nekad(gor(som(roll), rakna(giv)));
    await nekad(lasFramraknadeKlipp(som(roll), { kalla: giv, dealerId: DEALER }));
  }
  assert.deepEqual(await framraknadeRader(admin), []);
});

// Två samtidigt -----------------------------------------------------------------------------------------------------------

async function startRiktig(t: TestContext) {
  const { admin, som } = await nyProvdatabas(t);
  await laggInVarld(admin);
  await laggInFiler(admin);
  const [studio, arbetare] = [som('studio'), som('dealerworker')];
  const nyKalla = (original: string, klipp: Kapatklipp): Promise<{ id: string; giv: string }> => gor(arbetare, async (tx) => {
    const { id } = await sparaTagning(tx, { ...NY, original });
    await sparaSnitt(tx, { tagningId: id, version: 1, snitt: SNITT, av });
    return { id, giv: (await kallorUr(id, { klipp: [klipp] })(tx))[0]! };
  });
  return { admin, studio, arbetare, nyKalla };
}
const avslaget = (utfall: PromiseSettledResult<unknown>): Promise<unknown> =>
  (utfall.status === 'rejected' ? Promise.reject(utfall.reason as Error) : Promise.resolve(utfall.value));
const gick = (utfall: PromiseSettledResult<unknown>): unknown => (utfall.status === 'fulfilled' ? utfall.value : utfall.reason);

test('två samtidiga jobb för samma kort ger ett klipp', async (t) => {
  const { admin, arbetare, nyKalla } = await startRiktig(t);
  const { id, giv } = await nyKalla(FILM, LED_1);
  const svar = await samtidigt(admin, arbetare, rakna(giv), rakna(giv));
  assert.deepEqual(svar.map(gick), [{ utfall: 'ny', klipp: idFor(giv, id) }, { utfall: 'fanns', klipp: idFor(giv, id) }]);

  // Två försök som har laddat upp var sin film: det andra får inget eget klipp.
  const mal = { ...MAL, kort: 3 };
  const [forsta, andra] = await samtidigt(admin, arbetare, rakna(giv, { mal, film: NYA.film2, spar: NYA.spar2 }), rakna(giv, { mal }));
  assert.deepEqual(gick(forsta), { utfall: 'ny', klipp: idFor(giv, id, mal) });
  await nekas(avslaget(andra), 'inaktuell');
  assert.deepEqual((await framraknadeRader(admin)).map((rad) => [rad.card, rad.film_asset_id]), [[2, NYA.film], [3, NYA.film2]]);
});

test('källan underkänns medan jobbet går, åt båda hållen', async (t) => {
  const { admin, studio, arbetare, nyKalla } = await startRiktig(t);
  const [ett, tva] = [await nyKalla(FILM, LED_1), await nyKalla(FILM_2, { ...LED_1, film: KAPAT.film3, spar: KAPAT.spar })];
  const svar = await samtidigt<unknown>(admin, arbetare, rakna(ett.giv), granska(ett.giv, 'underkand'), studio);
  assert.deepEqual(svar.map(gick), [{ utfall: 'ny', klipp: idFor(ett.giv, ett.id) }, { utfall: 'sparat', granskning: 'underkand' }]);
  assert.equal((await raden(admin, idFor(ett.giv, ett.id))).review, 'pending', 'det framräknade väntar på sitt eget svar');

  const [underkand, sen] = await samtidigt<unknown>(admin, studio, granska(tva.giv, 'underkand'), rakna(tva.giv, { film: NYA.film2, spar: NYA.spar2 }), arbetare);
  assert.deepEqual(gick(underkand), { utfall: 'sparat', granskning: 'underkand' });
  await nekas(avslaget(sen), 'saknas');
  assert.equal((await framraknadeRader(admin)).length, 1);
});

test('tagningen tas bort medan jobbet går, åt båda hållen', async (t) => {
  const { admin, studio, arbetare, nyKalla } = await startRiktig(t);
  const [ett, tva] = [await nyKalla(FILM, LED_1), await nyKalla(FILM_2, { ...LED_1, film: KAPAT.film3, spar: KAPAT.spar })];
  // Den andra tagningens film blir kvar, för en annan tagning har den. Då är det bara dealerns lås som stoppar klippet.
  await gor(arbetare, (tx) => sparaTagning(tx, { ...NY, dealerId: ANNAN, original: DOCKFILM, bearbetad: FILM_2, uppgift: KOPT }));
  for (const { giv } of [ett, tva]) await raderatVal(admin, giv);
  const taBort = (id: string) => (tx: Tx) => taBortTagning(tx, { id, dealerId: DEALER, av });

  const svar = await samtidigt<unknown>(admin, arbetare, rakna(ett.giv), taBort(ett.id), studio);
  const klipp = idFor(ett.giv, ett.id);
  assert.deepEqual(svar.map(gick), [{ utfall: 'ny', klipp }, { utfall: 'anvands', klipp: [{ id: klipp, handling: GIV.handling, led: null, ...MAL }] }]);

  const [borta, sen] = await samtidigt<unknown>(admin, studio, taBort(tva.id), rakna(tva.giv, { film: NYA.film2, spar: NYA.spar2 }), arbetare);
  assert.deepEqual(gick(borta), { utfall: 'borttagen' });
  await nekas(avslaget(sen), 'saknas');
  assert.deepEqual((await framraknadeRader(admin)).map((rad) => rad.id), [klipp]);
});
