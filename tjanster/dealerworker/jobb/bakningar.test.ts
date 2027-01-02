// Dörrarna som jobbet baka-rorelser sparar med, i innehall/dockor mot databasen, som rollen dealerworker. Paketet får inte ha prov med
// en databas, så proven ligger här, hos den som kör jobbet. Fixturens docka har en bakning som en låst scen pekar på. Resten är
// påhittat: raderna finns, men ingen fil. Det sista provet kör tre anslutningar mot en riktig PostgreSQL.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Rad, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { bakmal } from '@scout/innehall-dockor/bakjobb';
import { type Bakad, laggTillBakad, lasBakade, lasRorelselage, oppenBakning } from '@scout/innehall-dockor/lagring';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';

type Ny = Parameters<typeof laggTillBakad>[1];

/** Bokstaven gör att inget id är fixturens. */
const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000b${nr}`;
/** Fixturens första docka och dess två rörelser, med sina bakade filer. Båda scenens versioner pekar på bakning 1. */
const LAST = { dealerId: '00000000-0000-4000-8000-000000000702', version: 1 };
const FIXTURENS_RORELSER = ['00000000-0000-4000-8000-000000000704', '00000000-0000-4000-8000-000000000705'] as const;
const FIXTURENS_MATT = { hand_profile: 'hand-1', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: 'kod-1' };
const fixturens = (nr: 0 | 1): Bakad =>
  ({ id: FIXTURENS_RORELSER[nr], version: 1, filId: `00000000-0000-4000-8000-00000000061${nr}`, rad: FIXTURENS_MATT });

/** En påhittad docka utan scen och utan bakning, och en av Provperson A. */
const [DOCKA, PERSONDOCKA, FILM, PERSON, OKAND] = [nyttId(101), nyttId(102), nyttId(103), nyttId(111), nyttId(199)];
const TUNG = nyttId(121);
const MIN = { dealerId: DOCKA, version: 1 };
/** Tre rörelser, var och en med en fil, och en andra fil till den första. */
const RORELSER = [nyttId(201), nyttId(202), nyttId(203)] as const;
const ANDRA_FILEN = nyttId(304);
const MATTEN = { hand_profile: 'grund', hand_profile_version: 1, scene_height_mm: 1720, footrest_mm: 40, profile_revision: 2, code_version: 'prov-1' };
const bakad = (nr: 0 | 1 | 2, andrat: Partial<Bakad> = {}): Bakad => ({ id: RORELSER[nr], version: 1, filId: nyttId(301 + nr), rad: MATTEN, ...andrat });

async function laggIn(pool: Databaspool, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  await pool.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${kolumner.map((_, nr) => `$${nr + 1}`).join(', ')})`, Object.values(rad));
}

/** En vanlig transaktion med gott om tid, så att en lastad dator inte ger ett falskt fel. */
const gor = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });

async function laggInVarld(admin: Databaspool): Promise<void> {
  await laggInFixtur(admin);
  const fil = (id: string, kind: string, andrat: Rad = {}): Promise<void> => laggIn(admin, 'studio.assets', {
    id, kind, store: 'blob', path: `prov/bakning/${id}`, sha256: 'ab'.repeat(32), bytes: 1, content_type: 'model/gltf-binary', ...andrat,
  });
  await laggIn(admin, 'studio.persons', { id: PERSON, slug: 'person-b111', label: 'Provperson A', created_by: ID.konton.scout });
  for (const id of [TUNG, nyttId(122)]) await fil(id, 'dockor');
  for (const id of [nyttId(123), nyttId(124)]) await fil(id, 'dockor', { person_id: PERSON });
  for (const nr of [301, 302, 303, 304]) await fil(nyttId(nr), 'rorelser');
  for (const [id, kind, person_id] of [[DOCKA, 'docka', null], [PERSONDOCKA, 'docka', PERSON], [FILM, 'film', null]] as const) {
    await laggIn(admin, 'studio.dealers', { id, kind, slug: `provdealer-${id.slice(-3)}`, label: 'Provdealer', person_id });
  }
  const { rows: [rigg] } = await admin.query<{ id: string }>('SELECT id FROM studio.rigs LIMIT 1');
  const version = (dealer_id: string, nr: number, source_asset_id: string | null, latt: string): Promise<void> => laggIn(admin, 'studio.dealer_versions', {
    dealer_id, version: nr, rig_id: rigg!.id, source_asset_id, play_desktop_asset_id: latt, play_mobile_asset_id: latt, source_height_mm: 1750, ...MATTEN,
  });
  await version(DOCKA, 1, TUNG, nyttId(122));
  await version(DOCKA, 2, null, nyttId(122));
  await version(PERSONDOCKA, 1, nyttId(123), nyttId(124));
  for (const [nr, id] of RORELSER.entries()) {
    await laggIn(admin, 'studio.motions', { id, slug: `provrorelse-${nr + 1}`, label: 'Provrörelse', action: 'vila' });
    await admin.query(
      `INSERT INTO studio.motion_versions SELECT (jsonb_populate_record(v, jsonb_build_object('motion_id', $1::text))).* FROM studio.motion_versions v WHERE v.motion_id = $2`,
      [id, FIXTURENS_RORELSER[0]],
    );
  }
}

/** Dörrarna som rollen dealerworker, och facit som admin. */
function dorrarna(admin: Databaspool, arbetare: Databaspool) {
  return {
    lagg: ({ rorelse, ...ny }: Partial<Ny> & { rorelse: Bakad }) => gor(arbetare, (tx) => laggTillBakad(tx, { ...MIN, rorelser: [rorelse], ...ny })),
    oppen: (val = MIN) => gor(arbetare, (tx) => oppenBakning(tx, val)),
    /** Varje rad i en bakning, med alla fält och tiden då den skrevs. */
    raderna: async (val: { dealerId: string }, nummer?: number) => (await admin.query<{ rad: Rad }>(
      `SELECT to_jsonb(k) AS rad FROM studio.motion_bakes k WHERE k.dealer_id = $1 AND k.bake_version = coalesce($2, k.bake_version)
       ORDER BY k.bake_version, k.motion_id, k.motion_version`, [val.dealerId, nummer ?? null])).rows.map(({ rad }) => rad),
    /** Låser en scen mot en bakning, som när scenen läggs ut. */
    lasScen: (val: { dealerId: string; version: number }, nummer: number) => admin.query(
      `INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(s, jsonb_build_object('version', $4::integer, 'dealer_id', $1::text, 'dealer_version', $2::integer,
         'bake_version', $3::integer))).* FROM studio.scene_versions s WHERE s.scene_id = $5 AND s.version = 1`,
      [val.dealerId, val.version, nummer, 10 + nummer, ID.scener.scen1],
    ),
  };
}

async function varld(t: TestContext) {
  const { pool: admin, som } = await nyPglite(t);
  await laggInVarld(admin);
  const arbetare = som('dealerworker');
  return { admin, studio: som('studio'), arbetare, ...dorrarna(admin, arbetare) };
}

const nekas = (arbete: Promise<unknown>, kod: string, vad: string): Promise<void> =>
  assert.rejects(arbete, (fel: unknown) => {
    assert.ok(fel instanceof SakertFel, `${vad} ${String(fel)}`);
    assert.equal(fel.kod, kod, vad);
    return true;
  }, vad);

test('den första rörelsen öppnar nummer 1, nästa hamnar i samma, och samma rad igen ger fanns', async (t) => {
  const { arbetare, lagg, oppen, raderna } = await varld(t);
  assert.deepEqual([await oppen(), await lasBakade(arbetare, MIN)], [1, { bakning: null, rader: [] }]);
  assert.deepEqual(await lagg({ rorelse: bakad(1) }), { bakning: 1, utfall: 'ny' });
  assert.deepEqual(await lagg({ rorelse: bakad(0) }), { bakning: 1, utfall: 'ny' });
  const fore = await raderna(MIN);
  for (const nr of [0, 1] as const) assert.deepEqual(await lagg({ rorelse: bakad(nr) }), { bakning: 1, utfall: 'fanns' });
  assert.deepEqual(await raderna(MIN), fore);
  assert.deepEqual([await oppen(), await lasBakade(arbetare, MIN)], [1, { bakning: 1, rader: [bakad(0), bakad(1)] }]);
});

test('en bakning som en låst scen pekar på är orörd, och nästa nummer får kopior av raderna', async (t) => {
  const { arbetare, lagg, oppen, raderna, lasScen } = await varld(t);
  const last = await raderna(LAST, 1);
  assert.equal(last.length, 2);
  assert.deepEqual(await lagg({ ...LAST, rorelse: fixturens(0) }), { bakning: 1, utfall: 'fanns' }, 'också i en låst bakning');
  assert.deepEqual([await oppen(LAST), (await raderna(LAST)).length], [2, 2]);

  assert.deepEqual(await lagg({ ...LAST, rorelse: bakad(0) }), { bakning: 2, utfall: 'ny' });
  assert.deepEqual(await lagg({ ...LAST, rorelse: bakad(1) }), { bakning: 2, utfall: 'ny' }, 'nästa rörelse öppnar inget nytt nummer');
  assert.deepEqual(await lasBakade(arbetare, LAST), { bakning: 2, rader: [fixturens(0), fixturens(1), bakad(0), bakad(1)] });
  assert.deepEqual(await raderna(LAST, 1), last, 'den låsta bakningen är oförändrad rad för rad');

  // Scenen läggs ut igen, med den nya bakningen. Nummer 1 är fortfarande låst, och inget av dem får en rad till.
  await lasScen(LAST, 2);
  const [fore, nasta] = [await raderna(LAST), await oppen(LAST)];
  assert.equal(nasta, 3);
  assert.deepEqual(await lagg({ ...LAST, rorelse: bakad(2) }), { bakning: 3, utfall: 'ny' });
  assert.deepEqual([...(await raderna(LAST, 1)), ...(await raderna(LAST, 2))], fore);
  assert.equal((await raderna(LAST, 3)).length, 5);
});

test('de som görs om får ett enda nytt nummer, och de andra raderna följer med', async (t) => {
  const { admin, studio, arbetare, lagg, raderna } = await varld(t);
  for (const nr of [0, 1, 2] as const) await lagg({ rorelse: bakad(nr) });
  const fore = await raderna(MIN, 1);
  const ny = bakad(0, { filId: ANDRA_FILEN });
  // Samma fil med andra mått är också en annan rad.
  const andraMatt = bakad(1, { rad: { ...MATTEN, code_version: 'prov-2' } });
  assert.deepEqual(await lagg({ rorelse: ny, rorelser: [ny, andraMatt] }), { bakning: 2, utfall: 'ny' });
  assert.deepEqual(await lasBakade(arbetare, MIN), { bakning: 2, rader: [ny, andraMatt, bakad(2)] });
  assert.deepEqual(await lagg({ rorelse: ny, rorelser: [andraMatt, ny] }), { bakning: 2, utfall: 'fanns' });
  assert.deepEqual(await raderna(MIN, 1), fore, 'nummer 1 är oförändrat');

  // En fil som är begärd bort räknas som saknad, följer inte med och stoppar inte de andra.
  await admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [bakad(2).filId]);
  assert.deepEqual((await lasBakade(arbetare, MIN)).rader, [ny, andraMatt]);
  await nekas(lagg({ rorelse: bakad(2) }), 'saknas', 'filen är borta');
  assert.deepEqual(await lagg({ rorelse: bakad(0) }), { bakning: 3, utfall: 'ny' });
  assert.deepEqual(await lasBakade(studio, MIN), { bakning: 3, rader: [bakad(0), andraMatt] });
});

test('det som inte går att göra nekas, och inget skrivs', async (t) => {
  const { admin, studio, lagg, oppen, raderna } = await varld(t);
  await lagg({ rorelse: bakad(0) });
  const fore = await raderna(MIN);
  for (const [kod, vad, ny] of [
    ['ogiltigt', 'fel dealer', { dealerId: 'dealer-1' }], ['ogiltigt', 'fel version', { version: 0 }], ['ogiltigt', 'ingen rörelse', { rorelser: [] }],
    ['ogiltigt', 'samma rörelse två gånger', { rorelser: [bakad(1), bakad(1)] }], ['saknas', 'en av två är okänd', { rorelser: [bakad(1), bakad(2, { id: OKAND })] }],
    ['ogiltigt', 'fel mått', { rorelse: bakad(1, { rad: { ...MATTEN, scene_height_mm: 0 } }) }], ['ogiltigt', 'en filmdealer', { dealerId: FILM }],
    ['saknas', 'okänd dealer', { dealerId: OKAND }], ['saknas', 'okänd version', { version: 9 }], ['saknas', 'okänd fil', { rorelse: bakad(1, { filId: OKAND }) }],
    ['saknas', 'en docka som fil', { rorelse: bakad(1, { filId: TUNG }) }], ['saknas', 'okänd rörelse', { rorelse: bakad(1, { id: OKAND }) }],
    ['saknas', 'okänd version av rörelsen', { rorelse: bakad(1, { version: 2 }) }],
    ['saknas', 'okänd rörelse i ett nytt nummer', { ...LAST, rorelse: bakad(1, { id: OKAND }) }],
  ] as const) await nekas(lagg({ rorelse: bakad(1), ...ny }), kod, vad);
  await nekas(oppen({ ...MIN, version: 9 }), 'saknas', 'okänd version');

  await admin.query("UPDATE studio.dealer_versions SET review = 'rejected', reviewed_by = $2, reviewed_at = now() WHERE dealer_id = $1 AND version = 1", [DOCKA, ID.konton.scout]);
  await nekas(lagg({ rorelse: bakad(1) }), 'inaktuell', 'en underkänd version');
  await nekas(oppen(), 'inaktuell', 'en underkänd version');
  await admin.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [DOCKA]);
  await nekas(lagg({ version: 2, rorelse: bakad(1) }), 'inaktuell', 'en dealer ur bruk');
  assert.deepEqual(await raderna(MIN), fore);
  assert.equal((await raderna(LAST)).length, 2);

  const personens = { dealerId: PERSONDOCKA, version: 1 };
  assert.equal(await oppen(personens), 1);
  await admin.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [PERSON]);
  await nekas(lagg({ ...personens, rorelse: bakad(1) }), 'ogiltigt', 'en person som raderas');
  await nekas(oppen(personens), 'ogiltigt', 'en person som raderas');
  assert.deepEqual([await raderna(personens), (await lasRorelselage(studio, { ...personens, lista: [] }))?.kanGoras], [[], false]);
});

test('läget säger vad som är klart, vad som saknas, om det går att göra och vilket jobb som är senast', async (t) => {
  const { admin, studio, lagg } = await varld(t);
  const lista = [RORELSER[2], RORELSER[0], RORELSER[1]].map((id) => ({ id, version: 1 }));
  const laget = (val: { dealerId: string; version: number } = MIN) => lasRorelselage(studio, { ...val, lista });
  const alla = lista.map(({ id }) => id);
  assert.deepEqual(await laget(), { bakning: null, klara: [], saknas: alla, kanGoras: true, jobb: null });
  assert.equal(await laget({ ...MIN, version: 9 }), null);
  assert.equal((await laget({ ...MIN, version: 2 }))?.kanGoras, false, 'en version utan tung fil');

  for (const nr of [0, 2] as const) await lagg({ rorelse: bakad(nr) });
  const jobb = (nr: number, status: string, minut: number, mal = bakmal({ dealer: DOCKA, version: 1 })): Promise<void> => laggIn(admin, 'studio.jobs', {
    id: nyttId(nr), kind: 'baka-rorelser', payload: '{}', target_key: mal, max_attempts: 3, lease_seconds: 60, created_by: ID.konton.scout, status,
    created_at: new Date(Date.UTC(2026, 0, 1, 0, minut)), ...(status === 'queued' ? {} : { finished_at: new Date() }),
  });
  await jobb(401, 'cancelled', 1);
  await jobb(402, 'queued', 9, bakmal({ dealer: DOCKA, version: 2 }));
  assert.deepEqual(await laget(), { bakning: 1, klara: [RORELSER[2], RORELSER[0]], saknas: [RORELSER[1]], kanGoras: true, jobb: { id: nyttId(401), gar: false } });
  await jobb(403, 'queued', 2);
  assert.deepEqual((await laget())?.jobb, { id: nyttId(403), gar: true });
  assert.deepEqual((await lasRorelselage(studio, { ...MIN, lista: [{ id: RORELSER[0], version: 2 }] }))?.saknas, [RORELSER[0]], 'en annan version av rörelsen');

  await admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [bakad(2).filId]);
  assert.deepEqual((await laget())?.saknas, [RORELSER[2], RORELSER[1]], 'en fil som är begärd bort');
  await admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [TUNG]);
  assert.equal((await laget())?.kanGoras, false, 'den tunga filen är begärd bort');
});

test('en rörelse som dealern har raderat saknas aldrig, men en annan version, en tillbakadragen och en annan dealers gör det', async (t) => {
  const { admin, studio, lagg } = await varld(t);
  const lista = RORELSER.map((id) => ({ id, version: 1 }));
  const laget = async (rorelser = lista) => {
    const svar = await lasRorelselage(studio, { ...MIN, lista: rorelser });
    return [svar?.klara, svar?.saknas];
  };
  const valet = (dealer_id: string, nr: 0 | 1 | 2, andrat: Rad): Promise<void> => laggIn(admin, 'studio.clip_choices', {
    dealer_id, motion_id: RORELSER[nr], motion_version: 1, sha256: 'ab'.repeat(32), choice: 'bortvald', ...andrat,
  });
  const raderad = { removed_at: new Date(), removed_by: ID.konton.scout };
  for (const nr of [0, 1] as const) await lagg({ rorelse: bakad(nr) });
  await admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [bakad(1).filId]);
  await valet(LAST.dealerId, 1, raderad);
  await valet(DOCKA, 2, { withdrawn_at: new Date(), withdrawn_by: ID.konton.scout });
  assert.deepEqual(await laget(), [[RORELSER[0]], [RORELSER[1], RORELSER[2]]]);

  await valet(DOCKA, 1, raderad);
  assert.deepEqual(await laget(), [[RORELSER[0], RORELSER[1]], [RORELSER[2]]]);
  assert.deepEqual(await laget([{ id: RORELSER[1], version: 2 }]), [[], [RORELSER[1]]], 'en annan version av rörelsen');
  await lagg({ rorelse: bakad(2) });
  assert.deepEqual(await laget(), [RORELSER, []], 'allt utom den raderade är gjort');
});

test('tre som sparar samtidigt över en låst bakning ger ett nytt nummer, och samma rörelse en rad', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInVarld(admin);
  const arbetare = som('dealerworker', { max: 3 });
  const { raderna } = dorrarna(admin, arbetare);
  const last = await raderna(LAST, 1);
  const lagg = (nr: 0 | 1) => (tx: Tx) => laggTillBakad(tx, { ...LAST, rorelser: [bakad(nr)] });

  const [gjort, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const forsta = gor(arbetare, async (tx) => {
    const svar = await lagg(0)(tx);
    gjort.resolve();
    await grind.promise;
    return svar;
  });
  await Promise.race([gjort.promise, forsta]);
  const andra = Promise.all([gor(arbetare, lagg(0)), gor(arbetare, lagg(1))]);
  andra.catch(() => {});
  // Väntan läses i databasens låskö, aldrig som en fast paus.
  const iKo = async () => (await admin.query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).rows.length;
  for (const slut = Date.now() + 30_000; (await iKo()) < 2; await vanta(10)) assert.ok(Date.now() < slut, 'de två andra väntade inte');
  grind.resolve();

  assert.deepEqual([await forsta, ...(await andra)], [{ bakning: 2, utfall: 'ny' }, { bakning: 2, utfall: 'fanns' }, { bakning: 2, utfall: 'ny' }]);
  assert.deepEqual(await lasBakade(admin, LAST), { bakning: 2, rader: [fixturens(0), fixturens(1), bakad(0), bakad(1)] });
  assert.deepEqual([(await raderna(LAST)).length, await raderna(LAST, 1)], [6, last]);
});
