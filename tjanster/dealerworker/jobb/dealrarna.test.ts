// Dealrarna i biblioteket mot databasen: ta ur listan, ta tillbaka, radera och läsa dem. Paketet innehall/dockor får inte ha prov med en
// databas, så proven ligger här. Dealrarna, personen och filerna är påhittade: raderna finns, men ingen fil. Två som gör något samtidigt
// prövas i dealrarna-samtidigt.test.ts.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { inspect } from 'node:util';
import { type Databaspool, type Rad, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { kvarAttRadera, markeraRaderad } from '@scout/grund-filer';
import { MATT } from '@scout/innehall-bord/matt';
import type { Dealerslag } from '@scout/innehall-dockor/format';
import {
  lasDealerposter, lasDealerrester, lasDealrarUtanPerson, lasDockor, lasFilmdealrar, raderaDealer, sattDealerlage, skapaDealer, sparaByggfil, startaBygge,
} from '@scout/innehall-dockor/lagring';
import { lasFilmdealers } from '@scout/innehall-filmklipp/lagring';
import { RADERAD_DEALER } from '@scout/innehall-personer/kontroll';
import { lasPublikScen, skapaUtkast } from '@scout/innehall-scener/lagring';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';

const av = ID.konton.scout;
/** Bokstaven gör att inget id är fixturens. */
const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000b${nr}`;

/** En neutral docka, ett misslyckat bygge, en påhittad filmdealer, en granne av varje slag och en docka av Provperson A. */
const [DOCKA, BYGGE, FILM, GRANNE, FILMGRANNE, PERSONDOCKA] = [101, 102, 103, 104, 105, 106].map(nyttId) as [string, string, string, string, string, string];
const PERSON = nyttId(110);
const NAMN = {
  [DOCKA]: 'Provdealer neutral', [BYGGE]: 'Provdealer bygget', [FILM]: 'Provdealer film', [GRANNE]: 'Provdealer granne', [FILMGRANNE]: 'Provdealer filmgranne',
  [PERSONDOCKA]: 'Provperson A',
};
const UTKAST = { dealer: 'docka', bakgrund: 'gron', bord: 'grafit', sko: 'sko-svart', slask: 'slask-svart' };
const KLIPPET = {
  action: 'vila', start_anchor: 'vila', start_anchor_version: 'vila-1', end_anchor: 'vila', end_anchor_version: 'vila-1', method: 'docka-filmad', frames: 24,
  fps: 24, crop: {}, transparency: 'mask', generation: 'prov-1',
};
const KAMERAN = { camera: 'kamera-1', table_shape: MATT.form };
const UTAN_DOCKA = { dealer_id: null, dealer_version: null, bake_version: null };

// Världen ----------------------------------------------------------------------------------------------------------------

async function start(t: TestContext) {
  const { pool: admin, som } = await nyPglite(t);
  await laggInFixtur(admin);
  const studio = som('studio');
  const gor = <T>(arbete: (tx: Tx) => Promise<T>, pool: Databaspool = studio): Promise<T> => transaktion(pool, arbete);
  const rader = async <R extends Rad>(sql: string, ...varden: unknown[]): Promise<R[]> => (await admin.query<R>(sql, varden)).rows;
  const laggIn = async (tabell: string, rad: Rad): Promise<void> => {
    const kolumner = Object.keys(rad);
    await rader(`INSERT INTO studio.${tabell} (${kolumner.join(', ')}) VALUES (${kolumner.map((_, nr) => `$${nr + 1}`).join(', ')})`, ...Object.values(rad));
  };
  /** Kopierar en rad, med några värden utbytta. */
  const kopiera = async (tabell: string, urval: string, andrat: Rad): Promise<void> => {
    const nya = await rader(
      `INSERT INTO studio.${tabell} SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM studio.${tabell} r WHERE ${urval} RETURNING 1 AS ny`, JSON.stringify(andrat));
    assert.equal(nya.length, 1, `${tabell} där ${urval}`);
  };
  const fil = async (nr: number, kind: string, andrat: Rad = {}): Promise<string> => {
    await laggIn('assets', {
      id: nyttId(nr), kind, store: 'blob', path: `prov/${nr}`, sha256: 'ab'.repeat(32), bytes: 1, content_type: kind === 'filmklipp' ? 'video/mp4' : 'model/gltf-binary', ...andrat,
    });
    return nyttId(nr);
  };

  await gor(async (tx) => {
    for (const [id, slag] of [[DOCKA, 'docka'], [BYGGE, 'docka'], [FILM, 'film'], [GRANNE, 'docka'], [FILMGRANNE, 'film']] as const) {
      await skapaDealer(tx, { id, namn: NAMN[id]!, slag, person: null, agare: 'scout' });
    }
  });
  const [fixturens] = await rader<{ d1: string; d2: string; rigg: string; schema: string }>(
    `SELECT (SELECT id FROM studio.dealers WHERE slug = 'dealer-1') AS d1, (SELECT id FROM studio.dealers WHERE slug = 'dealer-2') AS d2,
      (SELECT id FROM studio.rigs) AS rigg, (SELECT id FROM studio.motion_schedules) AS schema`);
  const { d1, d2, rigg, schema } = fixturens!;

  /** En version av dockan med de tre filerna. Den väntar på granskning om inget annat sägs. */
  const dockversion = (dealer_id: string, version: number, [source_asset_id, play_desktop_asset_id, play_mobile_asset_id]: readonly (string | null)[], review = 'pending') =>
    kopiera('dealer_versions', `r.dealer_id = '${d1}'`, {
      dealer_id, version, source_asset_id, play_desktop_asset_id, play_mobile_asset_id, review, ...(review === 'pending' ? { reviewed_by: null, reviewed_at: null } : {}),
    });
  const scenversion = (scen: string, version: number, andrat: Rad): Promise<void> =>
    kopiera('scene_versions', `r.scene_id = '${ID.scener.scen1}' AND r.version = 1`, { scene_id: scen, version, ...andrat });
  const nyScen = (id: string, label: string, andrat: Rad = {}): Promise<void> => laggIn('scenes', { id, label, created_by: av, ...andrat });
  const filmversion = async (dealer_id: string): Promise<void> => {
    await laggIn('film_dealer_versions', { dealer_id, version: 1, schedule_id: schema, schedule_version: 1, review: 'approved', reviewed_by: av, reviewed_at: NU, ...KAMERAN });
  };
  const klipp = (nr: number, dealer_id: string, filer: Rad): Promise<void> => laggIn('film_clips', { id: nyttId(nr), dealer_id, ...KLIPPET, ...KAMERAN, ...filer });
  const tagning = (nr: number, dealer_id: string, original_asset_id: string, processed_asset_id: string | null = null): Promise<void> => laggIn('film_takes', {
    id: nyttId(nr), dealer_id, method: 'docka-filmad', original_asset_id, processed_asset_id, frames: 24, fps: 24, width: 1280, height: 720, cards: 'syns-inte', created_by: av, ...KAMERAN,
  });
  const jobb = (kind: string, target_key: string, status: string, andrat: Rad = {}): Promise<void> => laggIn('jobs', {
    kind, payload: {}, target_key, status, max_attempts: 3, lease_seconds: 60, created_by: av,
    ...(status === 'running' ? { started_at: new Date(), heartbeat_at: new Date(), worker_id: 'prov', attempts: 1 } : {}),
    ...(['succeeded', 'failed', 'cancelled'].includes(status) ? { finished_at: new Date() } : {}), ...andrat,
  });

  return {
    admin, som, studio, gor, rader, laggIn, fil, d1, d2, rigg, dockversion, scenversion, nyScen, filmversion, klipp, tagning, jobb,
    satt: (dealerId: string, urListan: boolean) => gor((tx) => sattDealerlage(tx, { dealerId, urListan })),
    radera: (dealerId: string) => gor((tx) => raderaDealer(tx, { dealerId })),
    laget: async (id: string) => (await rader<{ status: string }>('SELECT status FROM studio.dealers WHERE id = $1', id))[0]!.status,
    /** Filerna som är begärda bort, i id-ordning. */
    begarda: async () => (await rader<{ id: string }>('SELECT id FROM studio.assets WHERE delete_requested_at IS NOT NULL ORDER BY id')).map(({ id }) => id),
    /** Id:na i alla listor att välja en dealer ur. */
    valbara: async () => new Set(
      (await Promise.all([lasDockor(studio), lasFilmdealrar(studio), lasDealrarUtanPerson(studio), lasFilmdealers(studio)])).flatMap((lista) => lista.map(({ id }) => id))),
    /** En person med en egen docka. */
    async person(status = 'active'): Promise<void> {
      await laggIn('persons', { id: PERSON, slug: 'provperson-a', label: NAMN[PERSONDOCKA]!, created_by: av });
      await laggIn('dealers', { id: PERSONDOCKA, slug: 'provdocka-a', label: NAMN[PERSONDOCKA]!, kind: 'docka', person_id: PERSON });
      await dockversion(PERSONDOCKA, 1, [null, await fil(191, 'dockor', { person_id: PERSON }), await fil(192, 'dockor', { person_id: PERSON })]);
      if (status !== 'active') await rader('UPDATE studio.persons SET status = $2 WHERE id = $1', PERSON, status);
    },
  };
}
type Varld = Awaited<ReturnType<typeof start>>;

/** Varje rad i studion och i spelen. Med `utan` lämnas en tabell utanför. */
async function allt({ rader }: Varld, utan = ''): Promise<Record<string, unknown[]>> {
  const svar: Record<string, unknown[]> = {};
  const tabeller = await rader<{ namn: string }>(
    `SELECT schemaname || '.' || tablename AS namn FROM pg_tables WHERE schemaname IN ('studio', 'publish') AND tablename <> $1 ORDER BY 1`, utan);
  for (const { namn } of tabeller) {
    svar[namn] = (await rader<{ rad: unknown }>(`SELECT to_jsonb(r) AS rad FROM ${namn} r ORDER BY to_jsonb(r)::text`)).map(({ rad }) => rad);
  }
  return svar;
}

/** Koden och statusen, och att felet inte bär något av provets namn, varken i texten, orsaken eller stacken. */
const nekas = (arbete: Promise<unknown>, kod: string, status: number, vad = kod): Promise<void> =>
  assert.rejects(arbete, (fel: unknown) => {
    assert.ok(fel instanceof SakertFel, `${vad}: ${String(fel)}`);
    assert.deepEqual([fel.kod, fel.status], [kod, status], vad);
    assert.doesNotMatch(inspect(fel, { depth: 9, showHidden: true }), /Prov(?:dealer|person|scen) /, vad);
    return true;
  });

const adress = ({ store, path }: { store: string; path: string }): string => `/${store}/${path}`;

// Ta ur listan och ta tillbaka -----------------------------------------------------------------------------------------------

test('en dealer ur listan går inte att välja, den låsta scenen är som förut, och vägen tillbaka godkänner inget nytt', async (t) => {
  const v = await start(t);
  const { studio, gor, satt, laget, valbara, d1 } = v;
  // Grannen väntar på granskning, och bygget har en underkänd version.
  await v.dockversion(GRANNE, 1, [null, await v.fil(201, 'dockor'), await v.fil(202, 'dockor')]);
  await v.dockversion(BYGGE, 1, [null, await v.fil(203, 'dockor'), await v.fil(204, 'dockor')], 'rejected');
  // Filmdealern står i en låst scen. Grannen har en godkänd version, men ingen scen.
  for (const id of [FILM, FILMGRANNE]) await v.filmversion(id);
  await v.nyScen(nyttId(120), 'Provscen film');
  await v.scenversion(nyttId(120), 1, { ...UTAN_DOCKA, dealer_kind: 'film', film_dealer_id: FILM, film_dealer_version: 1 });

  const scenen = () => lasPublikScen(v.som('webb'), ID.scener.scen1, 2, adress);
  const scenenFore = await scenen();
  assert.ok(scenenFore);
  const fore = await allt(v, 'dealers');
  const fall: readonly [string, string][] = [[d1, 'ready'], [GRANNE, 'draft'], [BYGGE, 'draft'], [DOCKA, 'draft'], [FILM, 'ready'], [FILMGRANNE, 'draft']];
  for (const [id, tillbaka] of fall) {
    const vad = NAMN[id] ?? 'fixturens docka';
    assert.ok((await valbara()).has(id), vad);
    assert.equal(await satt(id, false), 'oforandrat', vad);
    assert.deepEqual([await satt(id, true), await laget(id), await satt(id, true)], ['sparat', 'retired', 'oforandrat'], vad);
    assert.ok(!(await valbara()).has(id), vad);
    assert.equal((await lasDealerposter(studio)).find((en) => en.id === id)!.lage, 'ur-listan', vad);
    assert.deepEqual(await scenen(), scenenFore, vad);
    assert.deepEqual([await satt(id, false), await laget(id), await satt(id, false)], ['sparat', tillbaka, 'oforandrat'], vad);
  }
  // Ett läge som redan är klart sänks inte.
  await v.rader("UPDATE studio.dealers SET status = 'ready' WHERE id = $1", FILMGRANNE);
  assert.deepEqual([await satt(FILMGRANNE, false), await laget(FILMGRANNE)], ['oforandrat', 'ready']);
  assert.deepEqual(await allt(v, 'dealers'), fore, 'bara läget ändras');

  const valj = (nr: number) => gor((tx) => skapaUtkast(tx, { sceneId: nyttId(nr), namn: `Provscen ${nr}`, utkast: { ...UTKAST, dealer: FILMGRANNE }, skapadAv: av, nu: NU }));
  await satt(FILMGRANNE, true);
  await nekas(valj(121), 'ogiltigt', 422);
  await satt(FILMGRANNE, false);
  assert.equal((await valj(121)).utfall, 'sparat');
});

test('läget nekas för en okänd och en raderad dealer, för fel form och när personen raderas', async (t) => {
  const v = await start(t);
  await v.person();
  assert.deepEqual([await v.satt(PERSONDOCKA, true), await v.satt(PERSONDOCKA, false)], ['sparat', 'sparat'], 'en person som är kvar');
  await v.rader("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", PERSON);
  const fore = await allt(v);
  for (const urListan of [true, false]) {
    await nekas(v.satt(PERSONDOCKA, urListan), 'ogiltigt', 422, 'personen raderas');
    await nekas(v.satt(nyttId(999), urListan), 'saknas', 404, 'okänd');
    await nekas(v.satt('Provdealer film', urListan), 'ogiltigt', 422, 'inget id');
  }
  await nekas(v.satt(FILM, 'ja' as unknown as boolean), 'ogiltigt', 422, 'inget läge');
  assert.deepEqual(await allt(v), fore);
  // Som studio.erase_person lämnar dealern.
  await v.rader("UPDATE studio.dealers SET status = 'retired', label = $2 WHERE id = $1", PERSONDOCKA, RADERAD_DEALER);
  await v.rader("UPDATE studio.persons SET status = 'erased', erased_at = now(), label = 'Raderad person' WHERE id = $1", PERSON);
  for (const urListan of [true, false]) await nekas(v.satt(PERSONDOCKA, urListan), 'saknas', 404, 'raderad med personen');
  assert.deepEqual(await v.radera(PERSONDOCKA), { utfall: 'redan' });
});

// Raderingen -----------------------------------------------------------------------------------------------------------------

test('en låst version stoppar raderingen med scenens namn, också en äldre och en undanlagd, men ett utkast gör det inte', async (t) => {
  const v = await start(t);
  const { radera, rader, d1, d2, studio } = v;
  const scen = (id: string, namn: string, versioner: readonly number[], undanlagd = false) => ({ id, namn, undanlagd, versioner });
  assert.deepEqual(await radera(d1), { utfall: 'anvands', scener: [scen(ID.scener.scen1, 'scen-1', [1, 2])] });

  // Scenen har bytt dealer, och ett nytt namn väntar i utkastet. Spelen kan ha kvar den äldre versionen.
  await v.scenversion(ID.scener.scen1, 3, { dealer_id: d2 });
  await rader(`UPDATE studio.scenes SET draft = '{"namn":"Provscen ny"}', status = 'retired' WHERE id = $1`, ID.scener.scen1);
  // Utkastet räknas inte med, fast det har dealern.
  await v.nyScen(nyttId(130), 'Provscen utkast', { draft: { ...UTKAST, dealer: d1 } });
  await v.filmversion(FILM);
  await v.nyScen(nyttId(131), 'Provscen film', { saved_at: new Date(NU.getTime() + 1_000) });
  await v.scenversion(nyttId(131), 4, { ...UTAN_DOCKA, dealer_kind: 'film', film_dealer_id: FILM, film_dealer_version: 1 });
  const fore = await allt(v);
  assert.deepEqual(await radera(d1), { utfall: 'anvands', scener: [scen(ID.scener.scen1, 'Provscen ny', [1, 2], true)] });
  const hosD2 = await radera(d2);
  assert.ok(hosD2.utfall === 'anvands');
  assert.deepEqual(hosD2.scener.toSorted((a, b) => (a.id < b.id ? -1 : 1)), [scen(ID.scener.scen1, 'Provscen ny', [3], true), scen(ID.scener.scen2, 'scen-2', [1, 2])]);
  assert.deepEqual(await radera(FILM), { utfall: 'anvands', scener: [scen(nyttId(131), 'Provscen film', [4])] });
  assert.deepEqual(await allt(v), fore, 'inget är ändrat');

  await v.nyScen(nyttId(132), 'Provscen val', { draft: { ...UTKAST, dealer: FILMGRANNE.toUpperCase() } });
  assert.deepEqual((await lasDealerposter(studio)).find(({ id }) => id === FILMGRANNE)!.scener, [scen(nyttId(132), 'Provscen val', [])]);
  assert.deepEqual(await radera(FILMGRANNE), { utfall: 'raderad', filer: 0 });
  assert.deepEqual(await rader('SELECT draft, label FROM studio.scenes WHERE id = $1', nyttId(132)), [{ draft: { ...UTKAST, dealer: FILMGRANNE.toUpperCase() }, label: 'Provscen val' }]);
});

test('en neutral docka, ett misslyckat bygge och en filmdealer raderas med alla sina filer, och det andra har ligger kvar', async (t) => {
  const v = await start(t);
  const { fil, radera, begarda, rader, studio, rigg } = v;
  // Den neutrala dockan: två versioner, en bakning, en egen rörelse och en nekad fil. Grannen har den andra versionens filer.
  const dockans = [await fil(301, 'dockor'), await fil(302, 'dockor', { store: 'public' }), await fil(303, 'dockor', { store: 'public' })];
  const delade = [await fil(304, 'dockor'), await fil(305, 'dockor')];
  await v.dockversion(DOCKA, 1, dockans, 'approved');
  await v.dockversion(DOCKA, 2, [null, ...delade]);
  await v.dockversion(GRANNE, 1, [null, ...delade]);
  const [vila] = await rader<{ id: string }>("SELECT id FROM studio.motions WHERE slug = 'vila'");
  const [bakad, egen, nekad] = [await fil(306, 'rorelser'), await fil(307, 'rorelser'), await fil(308, 'dockor')];
  await rader(
    `INSERT INTO studio.motion_bakes SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM studio.motion_bakes r WHERE r.dealer_id = $2 AND r.motion_id = $3`,
    JSON.stringify({ dealer_id: DOCKA, asset_id: bakad }), v.d1, vila!.id);
  await v.laggIn('motions', { id: nyttId(309), slug: 'provrorelse', label: 'Provrörelse', action: 'vila', dealer_id: DOCKA });
  await rader(
    `INSERT INTO studio.motion_versions SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM studio.motion_versions r WHERE r.motion_id = $2`,
    JSON.stringify({ motion_id: nyttId(309), asset_id: egen }), vila!.id);
  await v.jobb('ta-emot-docka', `dealer/${DOCKA}/fil/${nekad}`, 'succeeded', { progress: { steg: 'olaslig', tal: {} } });

  // Bygget kom aldrig till en version. En av dess inlämnade filer är också inlämnad till grannen, som är tagen ur listan.
  const [yta, kropp] = [await fil(311, 'dockor'), await fil(312, 'dockor')];
  await v.gor(async (tx) => {
    const { id: byggId } = await startaBygge(tx, { dealerId: BYGGE, kalla: 'yta', riggId: rigg, handprofil: 'grund', av, nu: NU });
    for (const [slag, filId] of [['yta', yta], ['kropp', kropp]] as const) await sparaByggfil(tx, { byggId, slag, vy: null, filId, jobbId: null });
  });
  const [inlamnad, badas] = [await fil(313, 'dockor'), await fil(314, 'dockor')];
  await v.jobb('ta-emot-docka', `dealer/${BYGGE}/fil/${inlamnad}`, 'failed', { last_error: 'underlag' });
  for (const id of [BYGGE, GRANNE]) await v.jobb('ta-emot-docka', `dealer/${id}/fil/${badas}`, 'cancelled');
  assert.equal(await v.satt(GRANNE, true), 'sparat');

  // Filmdealern: en tagning med stillbild, ett klipp med kortspår och en film som aldrig gick att läsa.
  const [original, bearbetad, bild] = [await fil(321, 'filmklipp'), await fil(322, 'filmklipp'), await fil(323, 'filmklipp', { content_type: 'image/webp' })];
  await v.tagning(320, FILM, original, bearbetad);
  await v.laggIn('film_take_stills', { take_id: nyttId(320), dealer_id: FILM, frame: 0, asset_id: bild });
  const [film, spar, trasig] = [await fil(324, 'filmklipp', { store: 'public' }), await fil(325, 'filmklipp', { store: 'public' }), await fil(326, 'filmklipp')];
  await v.klipp(327, FILM, { film_asset_id: film, track_asset_id: spar });
  await v.jobb('las-tagning', `dealer/${FILM}/fil/${trasig}`, 'failed', { last_error: 'underlag' });
  // En fil som redan är begärd bort räknas inte en gång till, och behåller sin tid.
  const gammal = await fil(328, 'filmklipp', { delete_requested_at: NU });
  await v.klipp(329, FILM, { film_asset_id: gammal });
  const grannens = await fil(330, 'filmklipp');
  await v.tagning(331, FILMGRANNE, grannens);

  const antal = async (): Promise<unknown> => (await rader(
    `SELECT (SELECT count(*)::int FROM studio.dealer_versions) AS versioner, (SELECT count(*)::int FROM studio.motion_bakes) AS bakningar,
      (SELECT count(*)::int FROM studio.doll_build_files) AS byggfiler, (SELECT count(*)::int FROM studio.film_clips) AS klipp`))[0];
  const raderna = await antal();
  const borta = [gammal];
  for (const [id, filer] of [
    [DOCKA, [...dockans, bakad, egen, nekad]], [BYGGE, [yta, kropp, inlamnad]], [FILM, [original, bearbetad, bild, film, spar, trasig]],
  ] as [string, string[]][]) {
    borta.push(...filer);
    assert.deepEqual(await radera(id), { utfall: 'raderad', filer: filer.length }, NAMN[id]);
    assert.deepEqual(await begarda(), borta.toSorted(), NAMN[id]);
    assert.deepEqual(await rader('SELECT label, status FROM studio.dealers WHERE id = $1', id), [{ label: RADERAD_DEALER, status: 'retired' }]);
  }
  assert.deepEqual(await rader('SELECT delete_requested_at AS tid FROM studio.assets WHERE id = $1', gammal), [{ tid: NU }]);
  assert.deepEqual(await antal(), raderna, 'raderna ligger kvar');
  assert.deepEqual((await kvarAttRadera(studio)).map(({ id }) => id).toSorted(), borta.toSorted(), 'städningen ser dem');

  // När den sista dealern som har filerna raderas begärs de bort. Grannen på film har kvar sin.
  assert.deepEqual(await radera(GRANNE), { utfall: 'raderad', filer: 3 });
  assert.deepEqual(await begarda(), [...borta, ...delade, badas].toSorted());
  assert.ok(!(await begarda()).includes(grannens));
});

test('en verklig person och ett jobb som väntar eller går stoppar raderingen, men inte ett jobb som är slut', async (t) => {
  const v = await start(t);
  const { jobb, rader, radera } = v;
  await v.person();
  await nekas(radera(PERSONDOCKA), 'har_person', 409);
  await rader("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", PERSON);
  await nekas(radera(PERSONDOCKA), 'har_person', 409, 'personen raderas');

  const bestallning = nyttId(400);
  await v.laggIn('orders', { id: bestallning, request_key: nyttId(401), dealer_id: FILM, method: 'docka-filmad', recipe: {}, plan_hash: 'ab'.repeat(32), created_by: av });
  const fall: readonly [string, string, string, Rad][] = [
    ['målet, väntar', DOCKA, `dealer/${DOCKA}/1`, {}], ['målet, går', DOCKA, `dealer/${DOCKA}/2`, { status: 'running' }],
    ['målet med stora bokstäver', DOCKA, `dealer:${DOCKA.toUpperCase()}`, {}],
    ['beställningen, väntar', FILM, 'klipp/1', { order_id: bestallning }], ['beställningen, går', FILM, 'klipp/2', { order_id: bestallning, status: 'running' }],
  ];
  for (const [vad, dealer, mal, { status = 'queued', ...andrat }] of fall) {
    await jobb('baka-rorelser', mal, String(status), andrat);
    const fore = await allt(v);
    await nekas(radera(dealer), 'jobb_pagar', 409, vad);
    assert.deepEqual(await allt(v), fore, vad);
    // Listan väntar inte på jobbet.
    assert.deepEqual([await v.satt(dealer, true), await v.satt(dealer, false)], ['sparat', 'sparat'], vad);
    await rader("UPDATE studio.jobs SET status = 'succeeded', finished_at = now() WHERE target_key = $1", mal);
  }
  // En annan dealers jobb stoppar inget.
  await jobb('baka-rorelser', `dealer/${GRANNE}/1`, 'queued');
  for (const status of ['failed', 'cancelled']) await jobb('baka-rorelser', `dealer/${DOCKA}/${status}`, status);
  for (const id of [DOCKA, FILM]) assert.deepEqual(await radera(id), { utfall: 'raderad', filer: 0 }, NAMN[id]);
});

test('en gång till ger redan, och en raderad dealer går inte att ta tillbaka och finns i ingen lista', async (t) => {
  const v = await start(t);
  await v.dockversion(DOCKA, 1, [null, await v.fil(501, 'dockor'), await v.fil(502, 'dockor')], 'approved');
  for (const id of [DOCKA, FILM]) {
    assert.ok((await lasDealerposter(v.studio)).some((en) => en.id === id));
    assert.equal((await v.radera(id)).utfall, 'raderad');
    const fore = await allt(v);
    assert.deepEqual(await v.radera(id), { utfall: 'redan' });
    for (const urListan of [true, false]) await nekas(v.satt(id, urListan), 'saknas', 404);
    assert.deepEqual(await allt(v), fore);
    assert.ok(!(await valbaraOchPoster(v)).has(id));
  }
  await nekas(v.radera(nyttId(999)), 'saknas', 404);
  await nekas(v.radera('Provdealer film'), 'ogiltigt', 422);
  // Namnet är märket, så en levande dealer får det aldrig.
  const ny = (slag: Dealerslag) => v.gor((tx) => skapaDealer(tx, { namn: RADERAD_DEALER, slag, person: null, agare: 'scout' }));
  for (const slag of ['docka', 'film'] as const) await nekas(ny(slag), 'ogiltigt', 422);
});

const valbaraOchPoster = async (v: Varld): Promise<ReadonlySet<string>> => new Set([...await v.valbara(), ...(await lasDealerposter(v.studio)).map(({ id }) => id)]);

test('ett fel mitt i raderingen rullar tillbaka allt, bara studion får, och inget fel bär ett namn', async (t) => {
  const v = await start(t);
  const { gor, som, rader, radera } = v;
  const original = await v.fil(601, 'filmklipp');
  await v.tagning(602, FILM, original);
  // Databasens eget fel bär hela raden och namnet, sedan filen redan är begärd bort.
  await rader(`CREATE FUNCTION studio.provfel() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Raden %', OLD.label USING ERRCODE = '23514', DETAIL = to_jsonb(OLD)::text, CONSTRAINT = 'provfel'; END $$`);
  await rader('CREATE TRIGGER provfel BEFORE UPDATE ON studio.dealers FOR EACH ROW EXECUTE FUNCTION studio.provfel()');
  const fore = await allt(v);
  await nekas(radera(FILM), 'ogiltig_data', 422);
  await nekas(v.satt(FILM, true), 'ogiltig_data', 422);
  assert.deepEqual(await allt(v), fore);
  await rader('DROP TRIGGER provfel ON studio.dealers');

  for (const roll of ['webb', 'dealerworker'] as const) {
    const pool = som(roll);
    for (const gors of [
      () => gor((tx) => raderaDealer(tx, { dealerId: FILM }), pool), () => gor((tx) => sattDealerlage(tx, { dealerId: FILM, urListan: true }), pool), () => lasDealerposter(pool),
    ]) await assert.rejects(gors(), (fel: unknown) => fel instanceof SakertFel && fel.cause === '42501', `${roll}: ${String(gors)}`);
  }
  assert.deepEqual(await allt(v), fore);

  // En stillbildsscen visar en av filerna. Ingen låst scen har dealern, så det är filen som nekas.
  const delad = await v.fil(603, 'scener');
  await v.jobb('las-tagning', `dealer/${FILM}/fil/${delad}`, 'failed', { last_error: 'underlag' });
  await v.nyScen(nyttId(604), 'Provscen stilla');
  await v.scenversion(nyttId(604), 1, { ...UTAN_DOCKA, dealer_kind: 'stillbild', schedule_id: null, schedule_version: null, still_asset_id: delad });
  const sedan = await allt(v);
  await nekas(radera(FILM), 'anvands', 409);
  assert.deepEqual(await allt(v), sedan);
});

// Läsningen ------------------------------------------------------------------------------------------------------------------

test('biblioteket får dealrarna nyast först, med läge, person, scener och en bild som finns kvar', async (t) => {
  const v = await start(t);
  const { studio, rader, fil, d1, d2 } = v;
  await v.person();
  for (const [nr, id] of [d2, d1, DOCKA, BYGGE, FILM, GRANNE, FILMGRANNE, PERSONDOCKA].entries()) {
    await rader('UPDATE studio.dealers SET created_at = $2 WHERE id = $1', id, new Date(NU.getTime() + nr * 1_000));
  }
  await v.satt(GRANNE, true);
  const poster = await lasDealerposter(studio);
  assert.deepEqual(poster.map(({ id }) => id), [PERSONDOCKA, FILMGRANNE, GRANNE, FILM, BYGGE, DOCKA, d1, d2]);
  const posten = async (id: string) => (await lasDealerposter(studio)).find((en) => en.id === id);
  const [stillbild] = await rader<{ id: string; store: string; path: string }>("SELECT id, store, path FROM studio.assets WHERE path = 'prov/scen-1.webp'");
  assert.deepEqual(await posten(d1), {
    id: d1, namn: 'Dealer 1', slag: 'docka', lage: 'klar', medPerson: false, skapad: new Date(NU.getTime() + 1_000), bild: stillbild,
    scener: [{ id: ID.scener.scen1, namn: 'scen-1', undanlagd: false, versioner: [1, 2] }],
  });
  assert.deepEqual(await posten(PERSONDOCKA), {
    id: PERSONDOCKA, namn: NAMN[PERSONDOCKA], slag: 'docka', lage: 'utkast', medPerson: true, skapad: new Date(NU.getTime() + 7_000), bild: null, scener: [],
  });
  const { slag, lage } = (await posten(GRANNE))!;
  assert.deepEqual([slag, lage, (await posten(FILM))!.slag], ['docka', 'ur-listan', 'film']);

  // Filmdealern: tagningens bild, sedan scenens, den nyaste först. Är en begärd bort tas nästa.
  const [tagningens, aldre, nyare] = [
    await fil(711, 'filmklipp', { content_type: 'image/webp', created_at: new Date(NU.getTime() + 9_000) }),
    await fil(712, 'scener', { store: 'public', created_at: NU }), await fil(713, 'scener', { store: 'public', created_at: new Date(NU.getTime() + 1_000) }),
  ];
  await v.tagning(710, FILM, await fil(714, 'filmklipp'));
  await v.laggIn('film_take_stills', { take_id: nyttId(710), dealer_id: FILM, frame: 0, asset_id: tagningens });
  const bilden = async () => (await posten(FILM))!.bild;
  assert.deepEqual(await bilden(), { id: tagningens, store: 'blob', path: 'prov/711' });
  await v.filmversion(FILM);
  for (const [nr, namn, sparad, versioner] of [[721, 'Provscen äldst', 1, [[1, aldre]]], [722, 'Provscen nyast', 2, [[1, aldre], [2, nyare]]]] as const) {
    await v.nyScen(nyttId(nr), namn, { saved_at: new Date(NU.getTime() + sparad * 1_000) });
    for (const [version, still_asset_id] of versioner) {
      await v.scenversion(nyttId(nr), version, { ...UTAN_DOCKA, dealer_kind: 'film', film_dealer_id: FILM, film_dealer_version: 1, still_asset_id });
    }
  }
  assert.deepEqual((await posten(FILM))!.scener.map(({ namn, versioner }) => [namn, versioner]), [['Provscen nyast', [1, 2]], ['Provscen äldst', [1]]]);
  for (const [id, vad] of [[nyare, 'nyast'], [aldre, 'äldre'], [tagningens, 'tagningens']] as const) {
    assert.equal((await bilden())?.id, id, vad);
    await rader('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', id);
  }
  assert.equal(await bilden(), null);

  await rader("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", PERSON);
  assert.equal(await posten(PERSONDOCKA), undefined, 'personen raderas');
});

test('en raderad dealer syns med filerna som är kvar tills städningen har tagit dem, den senast raderade först', async (t) => {
  const v = await start(t);
  const { fil, studio, radera } = v;
  const resterna = () => lasDealerrester(studio);
  // Dockan delar en fil med grannen. Filmdealerns ena film blev aldrig en tagning. Bygget har inga filer alls.
  const dockans = [await fil(801, 'dockor'), await fil(802, 'dockor', { store: 'public' })];
  const delad = await fil(803, 'dockor');
  await v.dockversion(DOCKA, 1, [...dockans, delad]);
  await v.dockversion(GRANNE, 1, [null, null, delad]);
  const [film, olast] = [await fil(811, 'filmklipp'), await fil(812, 'filmklipp')];
  await v.tagning(810, FILM, film);
  for (const filId of [film, olast]) await v.jobb('las-tagning', `dealer/${FILM}/fil/${filId}`, filId === film ? 'succeeded' : 'failed');
  await v.person();
  // En dealer som finns är aldrig med, inte ens när en av dess filer redan är begärd bort.
  await v.klipp(821, FILMGRANNE, { film_asset_id: await fil(820, 'filmklipp', { delete_requested_at: NU }) });
  await v.satt(GRANNE, true);
  assert.deepEqual(await resterna(), []);

  for (const [id, filer] of [[DOCKA, 2], [BYGGE, 0], [FILM, 2]] as const) assert.deepEqual(await radera(id), { utfall: 'raderad', filer }, NAMN[id]);
  const dockan = { id: DOCKA, slag: 'docka', totalt: 2, kvar: 2 };
  const filmen = { id: FILM, slag: 'film', totalt: 2, kvar: 2 };
  assert.deepEqual(await resterna(), [filmen, dockan], 'bygget hade inga filer, och den delade är inte begärd');

  // Städningen tar en fil i taget. Den inlämnade räknas som de andra.
  const stada = (id: string) => v.gor((tx) => markeraRaderad(tx, id, new Date()), v.som('dealerworker'));
  assert.equal(await stada(olast), true);
  assert.deepEqual(await resterna(), [{ ...filmen, kvar: 1 }, dockan]);
  assert.equal(await stada(film), true);
  assert.deepEqual(await resterna(), [dockan], 'filmdealerns filer är borta');
  for (const id of dockans) await stada(id);
  assert.deepEqual(await resterna(), []);

  // Som studio.erase_person lämnar en persons dealer. Den har filer kvar, men följs på personens kort.
  await v.rader('UPDATE studio.assets SET delete_requested_at = now() WHERE person_id = $1', PERSON);
  await v.rader("UPDATE studio.dealers SET status = 'retired', label = $2 WHERE id = $1", PERSONDOCKA, RADERAD_DEALER);
  assert.deepEqual(await resterna(), []);
});
