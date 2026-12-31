// Vägen från en docka och ett schema till tre låsta scener. Dockan, rörelserna och filerna är påhittade: raderna finns, men
// ingen fil. Rörelserna läggs in av superanvändaren, eftersom ingen dörr sparar dem än. Allt annat går genom dörrarna.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { databasensNamn, type Databaspool, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { begarRadering, type Fil, filsokvag, registreraFil } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { sparaBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { MATT } from '@scout/innehall-bord/matt';
import { dockanKlar, godkannDockversion, sparaBakning, sparaDockversion } from '@scout/innehall-dockor/lagring';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import { frysSchema } from '@scout/innehall-rorelsescheman/lagring';
import { provaScen } from '@scout/innehall-scener/kontroll';
import { lasPublikScen, lasScenunderlag } from '@scout/innehall-scener/lagring';
import { STARTSCEN } from '@scout/innehall-scener/startscen';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { laggInBord } from './startinnehall/bord.ts';
import { DEALERN, laggInDealern, RIGG } from './startinnehall/dealern.ts';
import { DOCKAN, DOCKSCENER, laggInDockscener, SCHEMAT } from './startinnehall/dockscener.ts';
import { laggInIDatabasen, laggInStartinnehall } from './startinnehall.ts';

type Schema = Parameters<typeof frysSchema>[1];
type En = Schema['rader'][number];
type Dockversion = Parameters<typeof sparaDockversion>[1];
type Bakning = Parameters<typeof sparaBakning>[1];

const skapadAv = ID.konton.scout;
const TIDER = { insatsMs: 20_000, beslutMs: 15_000, ledMs: 2_000, kortMs: 1_500 };
const TAKT = 30;
/** Fyra siffror, så att inget id är fixturens. */
const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000${nr}`;
const avtryck = (text: string): string => createHash('sha256').update(text).digest('hex');

const medKod = (kod: string, status: number) => (fel: unknown): boolean => fel instanceof SakertFel && fel.kod === kod && fel.status === status;
const INAKTUELL = medKod('inaktuell', 409);
const OGILTIGT = medKod('ogiltigt', 422);
const SAKNAS = medKod('saknas', 404);
/** Databasens kod för en rätt som saknas. */
const NEKAD = { code: '42501' };

function fil(nr: number, slag: 'dockor' | 'rorelser' | 'bakgrunder', store: 'public' | 'blob' = 'public'): Fil {
  const [id, sha256, contentType] = [nyttId(nr), avtryck(`fil ${nr}`), slag === 'bakgrunder' ? 'image/webp' : 'model/gltf-binary'];
  return { id, slag, store, path: filsokvag(slag, id, sha256, contentType), sha256, bytes: 1024, contentType, personId: null };
}

// Schemat och rörelserna ----------------------------------------------------------------------------------------------

const VILA = { namn: 'A1', version: 'A1-1' };
const SKON = { namn: 'A2.3', version: 'A2.3-1' };
const KORTLAGET = { namn: 'A3', version: 'A3-1' };
const rad = (andrat: Partial<Schemarad> & Pick<Schemarad, 'handling' | 'mal' | 'kedja' | 'rutor'>): Schemarad => ({
  niva: 1, kravs: true, fran: SKON, till: SKON, val: 'forval', hurOfta: null, slutord: null, beskrivning: null, stamning: null, styrs: false, ...andrat,
});
const bit = (film: string, rutor: number, fran = SKON, till = SKON, start = 0): Schemarad['kedja'][number] =>
  ({ avtryck: avtryck(film), start, rutor, fran, till });
const kort = (plats: number, rutor: number): Schemarad =>
  rad({ handling: 'ge-kort', mal: { plats, hand: 1, kort: 1 }, kedja: [bit(`kort ${plats}`, rutor)], rutor });

const VILAN = rad({ handling: 'vila', mal: {}, fran: VILA, till: VILA, kedja: [bit('vila', 60, VILA, VILA)], rutor: 60 });
/** Från skon till skon i två delar. Skarvrutan räknas en gång, och kedjan är exakt så lång som kortets tid. */
const KORTET: Schemarad = { ...kort(1, 45), kedja: [bit('ut', 20, SKON, KORTLAGET), bit('hem', 26, KORTLAGET, SKON, 4)] };
/** Vägen till skon och hem igen. Utan dem går kortet inte att spela, och schemat går inte att låsa. */
const TILL_SKON = rad({ handling: 'till-skon', mal: {}, fran: VILA, kedja: [bit('till skon', 30, VILA)], rutor: 30 });
const FRAN_SKON = rad({ handling: 'fran-skon', mal: {}, kravs: false, till: VILA, kedja: [bit('från skon', 30, SKON, VILA)], rutor: 30 });
/** En till, för det som läggs till efteråt, och en som är en ruta längre än kortets tid. */
const [TILL, FOR_LANG] = [kort(2, 40), kort(3, 46)];

const RORELSER = [VILAN, KORTET, TILL, FOR_LANG, TILL_SKON, FRAN_SKON].map((en, nr) => ({ rad: en, rorelse: { id: nyttId(4001 + nr), version: 1 } }));
const [vilan, kortet, till, forLang, tillSkon, franSkon] = RORELSER as [En, En, En, En, En, En];
const SCHEMA: Schema = {
  ...SCHEMAT, namn: 'Standard 1', bordsform: MATT.form, tider: { ledMs: TIDER.ledMs, kortMs: TIDER.kortMs }, rader: [vilan, kortet, tillSkon, franSkon],
};

/** Det som en dörr i innehall/rorelser ska göra: rörelsen, dess version och spårets fil. */
async function laggInRorelser(pool: Databaspool): Promise<void> {
  for (const [nr, { rad: { handling, mal, fran, till: slut, rutor }, rorelse }] of RORELSER.entries()) {
    const spar = fil(4101 + nr, 'rorelser', 'blob');
    await pool.query(
      'INSERT INTO studio.assets (id, kind, store, path, sha256, bytes, content_type) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [spar.id, spar.slag, spar.store, spar.path, spar.sha256, spar.bytes, spar.contentType],
    );
    await pool.query(
      'INSERT INTO studio.motions (id, slug, label, action, seat, hand, card) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [rorelse.id, `prov-rorelse-${nr + 1}`, `Provrörelse ${nr + 1}`, handling, mal.plats ?? null, mal.hand ?? null, mal.kort ?? null],
    );
    await pool.query(
      `INSERT INTO studio.motion_versions (motion_id, version, asset_id, fps, frames, start_anchor, start_anchor_version, end_anchor,
        end_anchor_version, table_shape, source, rights) VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, 'drawn', 'cleared')`,
      [rorelse.id, spar.id, TAKT, rutor, fran.namn, fran.version, slut.namn, slut.version, MATT.form],
    );
  }
}

// Dockan och rummen ----------------------------------------------------------------------------------------------------

const MATTEN = { hand_profile: 'grund', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: 'prov-1' };
const [DATOR, TELEFON] = [fil(4201, 'dockor'), fil(4202, 'dockor')];
const DOCKVERSION: Dockversion = {
  dealerId: DEALERN.id, version: DOCKAN.version, riggId: RIGG.id, kalla: null, dator: DATOR.id, telefon: TELEFON.id, kallhojdMm: 1750, rad: MATTEN,
};
const BAKADE = RORELSER.map((_, nr) => fil(4301 + nr, 'rorelser'));
const bakad = (nr: number): Bakning['rorelser'][number] => ({ ...RORELSER[nr]!.rorelse, filId: BAKADE[nr]!.id, rad: MATTEN });
const BAKNING: Bakning = { dealerId: DEALERN.id, version: DOCKAN.version, bakning: DOCKAN.bakning, rorelser: [0, 1, 4, 5].map(bakad) };
const GODKANN = { dealerId: DEALERN.id, version: DOCKAN.version, av: skapadAv };
const KLAR = { dealerId: DEALERN.id, version: DOCKAN.version, bakning: DOCKAN.bakning };

const RUM = ['takvaning', 'brasrum', 'akvarium'].map((id) => RUMMEN.find((ett) => ett.id === id)!);

/** Borden, riggen, dealern, rörelserna och alla filer finns. Rummen, schemat och dockan läggs in av provet. */
async function start(t: TestContext, databas?: Pick<Awaited<ReturnType<typeof nyPglite>>, 'pool' | 'som'>) {
  const { pool, som } = databas ?? await nyPglite(t);
  await laggInFixtur(pool);
  const studio = som('studio');
  const gor = <T>(arbete: (tx: Tx) => Promise<T>, roll: 'studio' | 'webb' | 'dealerworker' = 'studio'): Promise<T> => transaktion(som(roll), arbete);
  await gor(async (tx) => {
    await laggInBord(tx);
    await laggInDealern(tx);
    for (const en of [DATOR, TELEFON, ...BAKADE]) await registreraFil(tx, en);
  });
  await laggInRorelser(pool);
  const rum = (nr: number) => gor(async (tx) => {
    const { namn, ursprung, visning } = RUM[nr]!;
    const bild = await registreraFil(tx, fil(4401 + nr, 'bakgrunder'));
    await sparaBakgrund(tx, { id: DOCKSCENER[nr]!.bakgrund, namn, ursprung, visning, filer: { bild: bild.id, telefonbild: null } });
  });
  const docka = async () => {
    await gor((tx) => sparaDockversion(tx, DOCKVERSION));
    await gor((tx) => sparaBakning(tx, BAKNING));
  };
  const allt = async () => {
    for (const nr of RUM.keys()) await rum(nr);
    await gor((tx) => frysSchema(tx, SCHEMA));
    await docka();
    await gor((tx) => godkannDockversion(tx, GODKANN));
  };
  return { pool, som, studio, gor, rum, docka, allt, scenerna: () => gor((tx) => laggInDockscener(tx, skapadAv)) };
}

const TABELLER = [
  'assets', 'rigs', 'dealers', 'dealer_versions', 'motions', 'motion_versions', 'motion_bakes', 'motion_schedules', 'motion_schedule_items',
  'table_designs', 'table_props', 'backgrounds', 'scenes', 'scene_versions',
];
/** Varje rad i studion. */
async function raderna(pool: Databaspool): Promise<Record<string, unknown[]>> {
  const svar: Record<string, unknown[]> = {};
  for (const tabell of TABELLER) {
    svar[tabell] = (await pool.query<{ rad: unknown }>(`SELECT to_jsonb(r) AS rad FROM studio.${tabell} r ORDER BY to_jsonb(r)::text`)).rows.map((en) => en.rad);
  }
  return svar;
}

const svaren = (svar: string): string[] => DOCKSCENER.map(({ namn }) => `Scenen ${namn}: ${svar}`);

// Dörrarna var för sig ---------------------------------------------------------------------------------------------------

test('schemat låses en gång, och samma igen är ingen ny rad', async (t) => {
  const { pool, gor } = await start(t);
  const frys = (andrat: Partial<Schema> = {}, roll?: 'webb' | 'dealerworker') => gor((tx) => frysSchema(tx, { ...SCHEMA, ...andrat }), roll);
  for (const roll of ['webb', 'dealerworker'] as const) await assert.rejects(frys({}, roll), NEKAD, roll);
  assert.equal(await frys(), 'ny');
  const fore = await raderna(pool);
  assert.equal(await frys(), 'fanns');
  const andra: Readonly<Record<string, Partial<Schema>>> = {
    namnet: { namn: 'Ett annat' },
    'en rad till': { rader: [...SCHEMA.rader, till] },
    'en rad mindre': { rader: [vilan, tillSkon, franSkon] },
    'en annan rörelse': { rader: [vilan, till, tillSkon, franSkon] },
    'ett annat val': { rader: [vilan, { ...kortet, rad: { ...KORTET, val: 'bortvald' } }, tillSkon, franSkon] },
  };
  for (const [vad, andrat] of Object.entries(andra)) await assert.rejects(frys(andrat), INAKTUELL, vad);
  assert.deepEqual(await raderna(pool), fore);
  const { rows } = await pool.query(
    'SELECT level, action, required, seat, hand, card, choice, motion_id FROM studio.motion_schedule_items WHERE schedule_id = $1 ORDER BY position',
    [SCHEMAT.id],
  );
  assert.deepEqual(rows, [
    { level: 1, action: 'vila', required: true, seat: null, hand: null, card: null, choice: 'forval', motion_id: vilan.rorelse.id },
    { level: 1, action: 'ge-kort', required: true, seat: 1, hand: 1, card: 1, choice: 'forval', motion_id: kortet.rorelse.id },
    { level: 1, action: 'till-skon', required: true, seat: null, hand: null, card: null, choice: 'forval', motion_id: tillSkon.rorelse.id },
    { level: 1, action: 'fran-skon', required: false, seat: null, hand: null, card: null, choice: 'forval', motion_id: franSkon.rorelse.id },
  ]);
  assert.equal(await frys({ version: 2, rader: [...SCHEMA.rader, till] }), 'ny');
});

test('ett klipp som är för långt, eller en rad som inte stämmer med rörelsen, nekar hela schemat', async (t) => {
  const { pool, gor } = await start(t);
  const fore = await raderna(pool);
  const NY_SKO = { ...SKON, version: 'A2.3-2' };
  const utanKrav = (en: En): En => ({ ...en, rad: { ...en.rad, kravs: false } });
  const med = (en: Schemarad, rorelse = kortet.rorelse): Partial<Schema> => ({ rader: [vilan, { rad: en, rorelse }, tillSkon, franSkon] });
  const fall: Readonly<Record<string, Partial<Schema>>> = {
    'en ruta för långt': { rader: [...SCHEMA.rader, forLang] },
    'för kort tid för kortet': { tider: { ledMs: TIDER.ledMs, kortMs: 1_400 } },
    'antalet rutor': med(kort(1, 44)),
    'ankarets version': med({ ...kort(1, 45), till: NY_SKO, kedja: [bit('ut', 45, SKON, NY_SKO)] }),
    'en brist i raden': med({ ...KORTET, hurOfta: 'ofta' }),
    'ingen väg hem från skon': { rader: [vilan, kortet, tillSkon] },
    'ingen väg till skon': { rader: [vilan, kortet, franSkon] },
    'nollställda krav': { rader: SCHEMA.rader.map(utanKrav) },
    'ingen väg hem från skon, och nollställda krav': { rader: [vilan, kortet, tillSkon].map(utanKrav) },
  };
  for (const [vad, andrat] of Object.entries(fall)) await assert.rejects(gor((tx) => frysSchema(tx, { ...SCHEMA, ...andrat })), OGILTIGT, vad);
  assert.deepEqual(await raderna(pool), fore);
});

test('dockans version sparas en gång och väntar på granskning', async (t) => {
  const { pool, gor } = await start(t);
  const spara = (andrat: Partial<Dockversion> = {}, roll?: 'webb') => gor((tx) => sparaDockversion(tx, { ...DOCKVERSION, ...andrat }), roll);
  await assert.rejects(spara({}, 'webb'), NEKAD);
  assert.deepEqual([await spara(), await spara()], ['ny', 'fanns']);
  for (const [vad, andrat] of Object.entries<Partial<Dockversion>>({
    filen: { dator: TELEFON.id, telefon: DATOR.id }, höjden: { kallhojdMm: 1751 }, måtten: { rad: { ...MATTEN, scene_height_mm: 1701 } },
  })) await assert.rejects(spara(andrat), INAKTUELL, vad);
  const { rows } = await pool.query(
    'SELECT v.version, v.review, v.reviewed_by, d.status FROM studio.dealer_versions v JOIN studio.dealers d ON d.id = v.dealer_id WHERE d.id = $1',
    [DEALERN.id],
  );
  assert.deepEqual(rows, [{ version: 1, review: 'pending', reviewed_by: null, status: 'draft' }]);
});

test('bakningen sparas hel en gång, och tar inte emot en rörelse till', async (t) => {
  const { pool, gor } = await start(t);
  const spara = (andrat: Partial<Bakning> = {}, roll?: 'webb') => gor((tx) => sparaBakning(tx, { ...BAKNING, ...andrat }), roll);
  await gor((tx) => sparaDockversion(tx, DOCKVERSION));
  await assert.rejects(spara({}, 'webb'), NEKAD);
  assert.deepEqual([await spara(), await spara()], ['ny', 'fanns']);
  const fore = await raderna(pool);
  for (const [vad, rorelser] of Object.entries({
    'en till': [...BAKNING.rorelser, bakad(2)], 'en mindre': BAKNING.rorelser.slice(1), 'en annan fil': [{ ...bakad(0), filId: BAKADE[2]!.id }, ...BAKNING.rorelser.slice(1)],
  })) await assert.rejects(spara({ rorelser }), INAKTUELL, vad);
  assert.deepEqual(await raderna(pool), fore);
});

test('en fil på väg bort nekas både i dockan och i bakningen', async (t) => {
  const { pool, gor } = await start(t);
  await gor((tx) => begarRadering(tx, { ids: [TELEFON.id, BAKADE[1]!.id] }));
  await assert.rejects(gor((tx) => sparaDockversion(tx, DOCKVERSION)), SAKNAS);
  const hel = fil(4203, 'dockor');
  await gor((tx) => registreraFil(tx, hel));
  await gor((tx) => sparaDockversion(tx, { ...DOCKVERSION, telefon: hel.id }));
  await assert.rejects(gor((tx) => sparaBakning(tx, BAKNING)), SAKNAS);
  assert.equal((await pool.query('SELECT FROM studio.motion_bakes WHERE dealer_id = $1', [DEALERN.id])).rows.length, 0);
});

test('bara studion godkänner dockan, och först då är den klar och dealern redo', async (t) => {
  const { pool, gor, docka } = await start(t);
  const klar = () => gor((tx) => dockanKlar(tx, KLAR));
  assert.equal(await klar(), false);
  await docka();
  assert.equal(await klar(), false, 'väntar på granskning');
  for (const roll of ['webb', 'dealerworker'] as const) await assert.rejects(gor((tx) => godkannDockversion(tx, GODKANN), roll), NEKAD, roll);
  await assert.rejects(gor((tx) => godkannDockversion(tx, { ...GODKANN, version: 2 })), SAKNAS);
  await gor((tx) => godkannDockversion(tx, GODKANN));
  assert.equal(await klar(), true);
  assert.equal(await gor((tx) => dockanKlar(tx, { ...KLAR, bakning: 2 })), false, 'en annan bakning');
  const { rows } = await pool.query(
    'SELECT v.review, v.reviewed_by, d.status FROM studio.dealer_versions v JOIN studio.dealers d ON d.id = v.dealer_id WHERE d.id = $1',
    [DEALERN.id],
  );
  assert.deepEqual(rows, [{ review: 'approved', reviewed_by: skapadAv, status: 'ready' }]);
});

test('dockans version och bakningen nekar det som inte finns och det som inte hör ihop, och inget sparas', async (t) => {
  const { pool, gor } = await start(t);
  const kalla = fil(4204, 'dockor');
  await gor((tx) => registreraFil(tx, kalla));
  const spara = (andrat: Partial<Dockversion>) => gor((tx) => sparaDockversion(tx, { ...DOCKVERSION, ...andrat }));
  const baka = (rorelser: Bakning['rorelser'], version = 1) => gor((tx) => sparaBakning(tx, { ...BAKNING, version, rorelser }));
  await assert.rejects(spara({ riggId: nyttId(4999) }), SAKNAS, 'okänd rigg');
  await assert.rejects(spara({ dealerId: nyttId(4999) }), SAKNAS, 'okänd dealer');
  await assert.rejects(spara({ kalla: DATOR.id }), OGILTIGT, 'källan är versionens egen lätta fil');
  assert.equal(await spara({ kalla: kalla.id }), 'ny');
  const fore = await raderna(pool);
  // Vyn över scenernas filer döljer varje källa, så en låst scen hade tappat sin docka.
  await assert.rejects(spara({ version: 2, kalla: DATOR.id, dator: TELEFON.id }), OGILTIGT, 'källan är lätt i en annan version');
  await assert.rejects(spara({ version: 2, dator: kalla.id }), OGILTIGT, 'den lätta filen är källa i en annan version');
  await assert.rejects(baka([]), OGILTIGT, 'tom bakning');
  await assert.rejects(baka([bakad(0), bakad(0)]), OGILTIGT, 'samma rörelse två gånger');
  await assert.rejects(baka([bakad(0), { ...bakad(1), id: nyttId(4999) }]), SAKNAS, 'okänd rörelse');
  await assert.rejects(baka([bakad(0)], 2), SAKNAS, 'okänd version');
  assert.deepEqual(await raderna(pool), fore);
});

test('ett godkännande till ändrar inget, och en underkänd version, en dealer ur bruk och en person på väg bort nekas', async (t) => {
  const { pool, gor, docka } = await start(t);
  const godkann = (version = 1, av: string = skapadAv) => gor((tx) => godkannDockversion(tx, { ...GODKANN, version, av }));
  await docka();
  await godkann();
  const fore = await raderna(pool);
  await godkann(1, ID.konton.aAdmin);
  assert.deepEqual(await raderna(pool), fore, 'samma vem och när');

  await gor((tx) => sparaDockversion(tx, { ...DOCKVERSION, version: 2 }));
  await pool.query(`UPDATE studio.dealer_versions SET review = 'rejected', reviewed_by = $2, reviewed_at = now() WHERE dealer_id = $1 AND version = 2`, [DEALERN.id, skapadAv]);
  await assert.rejects(godkann(2), INAKTUELL, 'underkänd');
  await gor((tx) => sparaDockversion(tx, { ...DOCKVERSION, version: 3 }));
  await pool.query(`UPDATE studio.dealers SET status = 'retired' WHERE id = $1`, [DEALERN.id]);
  await assert.rejects(godkann(3), INAKTUELL, 'ur bruk');

  const person = nyttId(4501);
  await pool.query(`INSERT INTO studio.persons (id, slug, label, created_by) VALUES ($1, 'provperson', 'Provperson', $2)`, [person, skapadAv]);
  await pool.query(`UPDATE studio.dealers SET status = 'draft', person_id = $2 WHERE id = $1`, [DEALERN.id, person]);
  await pool.query(`UPDATE studio.persons SET status = 'erasing' WHERE id = $1`, [person]);
  await assert.rejects(godkann(3), OGILTIGT, 'personen raderas');
  await assert.rejects(gor((tx) => sparaDockversion(tx, { ...DOCKVERSION, version: 4 })), OGILTIGT, 'ny version, personen raderas');
});

test('den som godkänner en docka och den som prövar en scen med den väntar på varandra', async (t) => {
  const databas = await nyProvdatabas(t);
  const [studio, webb] = [databas.som('studio', { max: 2 }), databas.som('webb', { max: 2 })];
  const { gor, allt, scenerna } = await start(t, { pool: databas.admin, som: (roll) => (roll === 'studio' ? studio : webb) });
  await allt();
  await scenerna();
  for (const version of [2, 3]) await gor((tx) => sparaDockversion(tx, { ...DOCKVERSION, version }));
  const godkann = (version: number) => (tx: Tx) => godkannDockversion(tx, { ...GODKANN, version });
  const prova = (tx: Tx) => lasScenunderlag(tx, DOCKSCENER[0]!.sceneId, 1, null);
  const lang = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>) => transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });

  for (const [vad, forst, sedan] of [
    ['scenen först', [webb, prova], [studio, godkann(2)]], ['godkännandet först', [studio, godkann(3)], [webb, prova]],
  ] as const) {
    const [gjort, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const forsta = lang<unknown>(forst[0], async (tx) => {
      await forst[1](tx);
      gjort.resolve();
      await grind.promise;
    });
    await Promise.race([gjort.promise, forsta]);
    let klar = false;
    const andra = lang<unknown>(sedan[0], sedan[1]).finally(() => { klar = true; });
    // Väntan läses i databasens låskö, aldrig som en fast paus.
    const iKo = async () => (await databas.admin.query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).rows.length;
    for (const slut = Date.now() + 30_000; !klar && (await iKo()) === 0; await vanta(10)) assert.ok(Date.now() < slut, `${vad}: ingen väntade`);
    assert.equal(klar, false, vad);
    grind.resolve();
    await Promise.all([forsta, andra]);
  }
});

// Scenerna ---------------------------------------------------------------------------------------------------------------

test('tre scener låses med samma docka men var sitt rum och bord, och en körning till ändrar inget', async (t) => {
  const { pool, som, gor, allt, scenerna } = await start(t);
  await allt();
  assert.deepEqual(await scenerna(), svaren('inlagd'));

  const filt = (id: string): string => BORDEN.find((bord) => bord.id === id)!.filt;
  const facit = [['Takvåningen', filt('casinogron')], ['Brasrummet', filt('vinrod')], ['Akvariet', filt('nattbla')]];
  for (const [nr, { sceneId, namn }] of DOCKSCENER.entries()) {
    const visad = await lasPublikScen(som('webb'), sceneId, 1, ({ store, path }) => (store === 'public' ? `/${path}` : null));
    assert.ok(visad?.bakgrund.slag === 'rum');
    assert.deepEqual([namn, visad.bord.filt], facit[nr]);
    assert.equal(visad.bakgrund.bild, `/${fil(4401 + nr, 'bakgrunder').path}`);
    assert.ok(visad.dealer.slag === 'docka');
    assert.deepEqual([visad.dealer.docka, visad.dealer.version, visad.dealer.fil], [DEALERN.id, 1, `/${DATOR.path}`]);
    assert.deepEqual([visad.stol, visad.stillbild], [null, null]);
    const underlag = await gor((tx) => lasScenunderlag(tx, sceneId, 1, null), 'webb');
    assert.deepEqual(provaScen(underlag, { handlingar: ['vila'], tider: TIDER }).brister, [], namn);
    // Dockan i provet har ett enda kort. Scenen går att låsa men inte att lägga ut.
    assert.equal(provaScen(underlag, { handlingar: ['vila', 'ge-kort'], tider: TIDER }).godkand, false, namn);
  }

  const fore = await raderna(pool);
  assert.deepEqual(await scenerna(), svaren('fanns redan'));
  assert.deepEqual(await raderna(pool), fore);
});

test('en nyare docka och ett nyare schema byter inte ut scenerna, och det låsta tar inget till', async (t) => {
  const { pool, gor, allt, scenerna } = await start(t);
  await allt();
  await scenerna();
  // Dörrarna nekar, och databasen gör det också för den som går förbi dem.
  await assert.rejects(gor((tx) => frysSchema(tx, { ...SCHEMA, rader: [...SCHEMA.rader, till] })), INAKTUELL);
  await assert.rejects(gor((tx) => sparaBakning(tx, { ...BAKNING, rorelser: [...BAKNING.rorelser, bakad(2)] })), INAKTUELL);
  await assert.rejects(pool.query(
    `INSERT INTO studio.motion_schedule_items (schedule_id, schedule_version, position, level, action, required, motion_id, motion_version)
     VALUES ($1, 1, 99, 1, 'ge-kort', false, $2, 1)`,
    [SCHEMAT.id, till.rorelse.id],
  ), { constraint: 'scene_locks_schedule' });
  await assert.rejects(pool.query(
    `INSERT INTO studio.motion_bakes SELECT (jsonb_populate_record(b, jsonb_build_object('motion_id', $2::text))).*
     FROM studio.motion_bakes b WHERE b.dealer_id = $1 AND b.motion_id = $3`,
    [DEALERN.id, till.rorelse.id, kortet.rorelse.id],
  ), { constraint: 'scene_locks_bake' });

  await gor((tx) => frysSchema(tx, { ...SCHEMA, version: 2, rader: [...SCHEMA.rader, till] }));
  await gor((tx) => sparaBakning(tx, { ...BAKNING, bakning: 2, rorelser: [...BAKNING.rorelser, bakad(2)] }));
  await gor((tx) => sparaDockversion(tx, { ...DOCKVERSION, version: 2 }));
  const fore = await raderna(pool);
  assert.deepEqual(await scenerna(), svaren('fanns redan'));
  assert.deepEqual(await raderna(pool), fore);
});

test('det som saknas blir en rad per scen, och inget låses', async (t) => {
  const { pool, gor, rum, docka, scenerna } = await start(t);
  const vantar = async (rader: readonly string[], vad: string): Promise<void> => {
    const fore = await raderna(pool);
    assert.deepEqual(await scenerna(), rader, vad);
    assert.deepEqual(await raderna(pool), fore, vad);
  };
  await vantar(svaren('väntar, rummet är inte inlagt'), 'tom databas');
  for (const nr of RUM.keys()) await rum(nr);
  await vantar(svaren('väntar, dockan är inte klar'), 'ingen docka');
  await docka();
  // Kommandot godkänner aldrig dockan själv.
  await vantar(svaren('väntar, dockan är inte klar'), 'ogranskad docka');
  await gor((tx) => godkannDockversion(tx, GODKANN));
  await vantar(svaren('väntar, rörelseschemat är inte inlagt'), 'inget schema');
  await gor((tx) => frysSchema(tx, { ...SCHEMA, rader: [...SCHEMA.rader, till] }));
  await vantar(svaren('väntar, dockan kan inte spela allt i rörelseschemat'), 'en rörelse som inte är bakad');
});

test('ett rum som saknas eller har en borttagen bild stoppar bara sin egen scen, och en fil på väg bort stoppar alla', async (t) => {
  const { pool, gor, allt, scenerna } = await start(t);
  await allt();
  await gor((tx) => begarRadering(tx, { ids: [nyttId(4402)] }));
  const [forst, , sist] = svaren('inlagd');
  assert.deepEqual(await scenerna(), [forst, 'Scenen Brasrummet: väntar, rummets bild är borttagen', sist]);
  const { rows } = await pool.query('SELECT id FROM studio.scenes WHERE id = $1', [DOCKSCENER[1]!.sceneId]);
  assert.deepEqual(rows, []);

  const annan = await start(t);
  await annan.allt();
  await annan.gor((tx) => begarRadering(tx, { ids: [BAKADE[1]!.id] }));
  const fore = await raderna(annan.pool);
  const svar = await annan.scenerna();
  for (const [nr, en] of svar.entries()) assert.match(en, new RegExp(`^Scenen ${DOCKSCENER[nr]!.namn}: väntar, `));
  assert.deepEqual(await raderna(annan.pool), fore);
});

test('annat innehåll på en låst scen stoppar kommandot', async (t) => {
  const { pool, allt, scenerna } = await start(t);
  await allt();
  await scenerna();
  await pool.query(`ALTER TABLE studio.scene_versions DISABLE TRIGGER USER`);
  await pool.query('UPDATE studio.scene_versions SET table_design_id = $2 WHERE scene_id = $1', [DOCKSCENER[0]!.sceneId, DOCKSCENER[1]!.bord]);
  await pool.query(`ALTER TABLE studio.scene_versions ENABLE TRIGGER USER`);
  await assert.rejects(scenerna(), { name: 'Stopp', message: 'Scenen Takvåningen: finns redan med annat innehåll. Det ändrades inte.' });
});

test('startinnehållet låser scenerna sist, både på den egna datorn och i en databas som redan finns', async (t) => {
  const { pool, studio, allt } = await start(t);
  // Klienten skriver ingen fil: listan över rum är tom.
  const klient = skapaLokalKlient(join(tmpdir(), 'scout-finns-inte'));
  const hemma = async () => (await laggInStartinnehall({ pool: studio, klient, bilder: null, skapadAv, rum: [] })).slice(-DOCKSCENER.length);
  const mal = { vard: 'databas.example', databas: await databasensNamn(pool) };
  const borta = async () => (await laggInIDatabasen({ pool: studio, mal, skapadAv })).slice(-DOCKSCENER.length);

  const vantar = svaren('väntar, rummet är inte inlagt');
  assert.deepEqual(await borta(), vantar);
  const fore = await raderna(pool);
  assert.deepEqual([await hemma(), await borta()], [vantar, vantar]);
  assert.deepEqual(await raderna(pool), fore);

  await allt();
  assert.deepEqual([await hemma(), await borta()], [svaren('inlagd'), svaren('fanns redan')]);
});

test('i en databas som redan finns stoppar en väntande scen aldrig resten, men ett verkligt fel stoppar allt', async (t) => {
  const { pool, studio, gor, rum, docka } = await start(t);
  const mal = { vard: 'databas.example', databas: await databasensNamn(pool) };
  const kor = async () => (await laggInIDatabasen({ pool: studio, mal, skapadAv })).slice(-DOCKSCENER.length);
  const scenerna = async () => (await pool.query<{ id: string }>(
    'SELECT id FROM studio.scenes WHERE id = ANY ($1::uuid[]) ORDER BY label', [[STARTSCEN.sceneId, ...DOCKSCENER.map(({ sceneId }) => sceneId)]],
  )).rows.map(({ id }) => id);
  for (const nr of RUM.keys()) await rum(nr);
  await docka();
  await gor((tx) => godkannDockversion(tx, GODKANN));

  assert.deepEqual(await kor(), svaren('väntar, rörelseschemat är inte inlagt'));
  assert.deepEqual(await scenerna(), [STARTSCEN.sceneId], 'resten är inlagt');
  // De här skälen syns först när scenen är skriven. Den tas bort igen, och resten ligger kvar.
  await gor((tx) => frysSchema(tx, { ...SCHEMA, rader: [...SCHEMA.rader, till] }));
  const utanScener = await raderna(pool);
  assert.deepEqual(await kor(), svaren('väntar, dockan kan inte spela allt i rörelseschemat'));
  assert.deepEqual(await raderna(pool), utanScener);

  const annan = await start(t);
  await annan.allt();
  const iAnnan = async () => laggInIDatabasen({ pool: annan.studio, mal: { ...mal, databas: await databasensNamn(annan.pool) }, skapadAv });
  // Den sista scenens namn är upptaget. Då sparas varken startscenen eller de två första.
  await annan.pool.query(`INSERT INTO studio.scenes (id, label, created_by) VALUES ($1, 'En annan', $2)`, [DOCKSCENER[2]!.sceneId, skapadAv]);
  const fore = await raderna(annan.pool);
  await assert.rejects(iAnnan(), { name: 'Stopp', message: 'Scenen Akvariet: finns redan med annat innehåll. Det ändrades inte.' });
  assert.deepEqual(await raderna(annan.pool), fore);
});
