// Från adress till spel och från spel till version. Allt som saknas ser likadant ut utifrån.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import type { Las } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { lasSpeladress } from '../adress.ts';
import { PubliceringsFel } from '../fel.ts';
import { lasAktuellVersion, lasSpelstart, lasSpelversion, lasVersionensDealer, slaUppAdress } from '../lagring/uppslag.ts';
import type { Spelversion } from '../typer.ts';
import { egenScen, sparatBord, utfall, varld, type Varld } from './hjalp.ts';

const { a: A, b: B } = ID.bolag;
const { oppet, pausat, borttaget, bOppet } = ID.spel;
const { scen1 } = ID.scener;
const OKANT = '00000000-0000-4000-8000-0000000000ff';
const ADRESS = '/bolag-a/blackjack/spel-a1';
const GAMMAL = '/bolag-a/blackjack/gammalt-namn';
const SAKNAS = { name: 'PubliceringsFel', kod: 'saknas', status: 404, message: 'saknas' };
const LAGRING = { name: 'PubliceringsFel', kod: 'lagring', status: 503, message: 'lagring' };

const TIDER = { insatsMs: 20_000, beslutMs: 15_000, ledMs: 2_000, kortMs: 1_500 };
const CASUAL = {
  forval: 'casual', minMinor: 100, maxMinor: 50_000, sidoMaxMinor: 5_000, pafyllningMinor: 50_000,
  markerMinor: [100, 500, 1_000, 2_500, 5_000, 10_000],
};
const VERSION_1: Spelversion = {
  gameId: oppet, operatorId: A, spel: 'blackjack', valuta: 'SEK', version: 1, sprak: 'sv', sceneId: scen1, sceneVersion: 1,
  backgroundId: null, tableDesignId: null, ownTableDesignId: null, granser: CASUAL, tider: TIDER,
};
const VERSION_2: Spelversion = {
  ...VERSION_1, version: 2, sceneVersion: 2,
  granser: {
    forval: 'prive', minMinor: 500, maxMinor: 200_000, sidoMaxMinor: 20_000, pafyllningMinor: 100_000,
    markerMinor: [500, 1_000, 2_500, 5_000, 10_000, 50_000],
  },
};

/** Fixturen, med ett gammalt namn på det öppna spelet. */
async function medGammaltNamn(t: TestContext): Promise<Varld> {
  const ny = await varld(t);
  await ny.admin.query("INSERT INTO publish.game_addresses (operator_id, address, game_id, state) VALUES ($1, 'gammalt-namn', $2, 'previous')", [A, oppet]);
  return ny;
}
// Proven som ändrar något får en egen värld. Den här delas av dem som bara läser.
const v = await medGammaltNamn({ after } as unknown as TestContext);

/** Samma databas, med varje fråga räknad. */
function raknad(db: Las): { db: Las; antal(): number } {
  let antal = 0;
  return {
    db: { query: (sql, varden) => { antal += 1; return db.query(sql, varden); } },
    antal: () => antal,
  };
}
const faller = (fel: unknown): Las => ({ query: () => Promise.reject(fel) });
const lage = (varlden: Varld, gameId: string, till: string) => varlden.admin.query(
  `UPDATE publish.games SET status = $2::text, paused_by = CASE WHEN $2::text = 'paused' THEN 'scout' END,
     removed_at = CASE WHEN $2::text = 'removed' THEN now() END WHERE id = $1`, [gameId, till]);
const bolagslage = (varlden: Varld, bolag: string, till: string) =>
  varlden.admin.query('UPDATE identity.operators SET status = $2 WHERE id = $1', [bolag, till]);

/** Former som inte är en adress till ett spelbord. */
const FEL_FORM = [
  '', '/', '/bolag-a', '/bolag-a/blackjack', '/bolag-a/poker/spel-a1', '/bolag-a/blackjack/Spel-A1', '/bolag-a/blackjack/s',
  `${ADRESS}/`, `/${ADRESS}`, '/bolag-a/blackjack/spel%2Da1', `${ADRESS}?bolag=bolag-b`, `${ADRESS}#a`, `${ADRESS}\n`, ADRESS.slice(1),
  '/bolag-a/blackjack/original', `https://annan.example${ADRESS}`, '/\\annan.example/blackjack/spel-a1', `/bolag-a/blackjack/${'x'.repeat(200)}`,
  // Sidornas egna första led.
  ...['chef', 'spelbolag', 'logga-in', 'studio', 'lobby', 'api', 'profil', 'historik', '_next'].map((led) => `/${led}/blackjack/spel-a1`),
];

// Ur test/operators/table-address-api.mjs. Omdirigeringen, adressens frågor och metoderna är ytans.

test('det nuvarande namnet ger spelet ur databasen', async () => { // rad 43
  assert.deepEqual(await slaUppAdress(v.webb, ADRESS), { traff: 'spel', gameId: oppet });
  assert.deepEqual(await slaUppAdress(v.som('studio'), '/bolag-b/blackjack/spel-b1'), { traff: 'spel', gameId: bOppet });
});

test('målet är alltid en egen adress byggd av delarna, aldrig något ur det som skickades in', async () => { // rad 63
  const svar = await slaUppAdress(v.webb, GAMMAL);
  assert.ok(svar.traff === 'flyttad');
  assert.ok(svar.adress.startsWith('/') && !svar.adress.startsWith('//') && !svar.adress.includes('\\'), svar.adress);
  assert.deepEqual(lasSpeladress(svar.adress), { bolag: 'bolag-a', spel: 'blackjack', bord: 'spel-a1' });
  for (const fientlig of [
    `${GAMMAL}?till=https://annan.example`, `${GAMMAL}//annan.example`, `//annan.example${GAMMAL}`, `https://annan.example${GAMMAL}`,
    '/bolag-a/blackjack/..', '/bolag-a/blackjack/%2f%2fannan.example',
  ]) await assert.rejects(slaUppAdress(v.webb, fientlig), SAKNAS, fientlig);
  // Ett nuvarande namn som inte får stå i en adress blir inget mål.
  const trasig = { query: async () => ({ rows: [{ gameId: oppet, spel: 'blackjack', bord: '/annan.example' }] }) } as unknown as Las;
  await assert.rejects(slaUppAdress(trasig, GAMMAL), SAKNAS);
});

test('ett gammalt namn leder till hela den nuvarande adressen, och följer med om namnet byts igen', async (t) => { // rad 79
  const egen = await medGammaltNamn(t);
  assert.deepEqual(await slaUppAdress(egen.webb, GAMMAL), { traff: 'flyttad', adress: ADRESS });
  // Målet är självt en träff, så det blir aldrig en kedja.
  assert.deepEqual(await slaUppAdress(egen.webb, ADRESS), { traff: 'spel', gameId: oppet });
  // Spelet tar tillbaka sitt gamla namn. Därför får svaret inte sparas för alltid.
  await egen.admin.query("UPDATE publish.game_addresses SET state = 'previous' WHERE game_id = $1", [oppet]);
  await egen.admin.query("UPDATE publish.game_addresses SET state = 'current' WHERE game_id = $1 AND address = 'gammalt-namn'", [oppet]);
  assert.deepEqual(await slaUppAdress(egen.webb, GAMMAL), { traff: 'spel', gameId: oppet });
  assert.deepEqual(await slaUppAdress(egen.webb, ADRESS), { traff: 'flyttad', adress: GAMMAL });
});

/** Allt som anroparen ser av ett nej. */
async function nej(db: Las, sokvag: string): Promise<unknown> {
  const fel = await slaUppAdress(db, sokvag).then(() => assert.fail(`${sokvag} gav en träff`), (ett: unknown) => ett);
  assert.ok(fel instanceof PubliceringsFel);
  return { namn: fel.name, kod: fel.kod, status: fel.status, text: fel.message, falt: JSON.stringify(fel) };
}

test('alla sätt att saknas ger exakt samma svar', async (t) => { // rad 93, och O5
  const egen = await medGammaltNamn(t);
  const okant = await nej(egen.webb, '/bolag-x/blackjack/spel-a1');
  assert.deepEqual(okant, { namn: 'PubliceringsFel', kod: 'saknas', status: 404, text: 'saknas', falt: '{"name":"PubliceringsFel","kod":"saknas","status":404}' });
  const samma = async (vad: string, sokvag: string, db: Las = egen.webb) => assert.deepEqual(await nej(db, sokvag), okant, vad);

  await samma('okänt spel', '/bolag-a/blackjack/finns-inte');
  await samma('ett annat bolags spel', '/bolag-b/blackjack/spel-a1');
  await samma('pausat spel', '/bolag-a/blackjack/spel-a2');
  await samma('borttaget spel utan nuvarande namn', '/bolag-a/blackjack/spel-a3');
  await samma('avstängt bolag', '/bolag-c/blackjack/spel-a1');
  await samma('ogiltig adress', '/bolag-a/blackjack/Spel');
  await samma('lagringsfel', ADRESS, faller(Object.assign(new Error('hemligt'), { code: '08006' })));

  await lage(egen, oppet, 'removed');
  await samma('borttaget spel med nuvarande namn', ADRESS);
  await samma('borttaget spels gamla namn', GAMMAL);
  for (const till of ['suspended', 'removed']) {
    await bolagslage(egen, B, till);
    await samma(`öppet spel i ett bolag som är ${till}`, '/bolag-b/blackjack/spel-b1');
  }
});

test('en adress med fel form frågar aldrig databasen', async () => { // rad 110
  const orord: Las = { query: () => assert.fail('databasen fick en fråga') };
  for (const sokvag of [...FEL_FORM, null, undefined, 7, [ADRESS]]) await assert.rejects(slaUppAdress(orord, sokvag as string), SAKNAS, String(sokvag));
});

test('ett lagringsfel är samma saknas utåt, och bara felets orsak säger varför', async () => { // rad 136
  const db = faller(Object.assign(new Error('hemlig adress till databasen'), { code: '08006' }));
  await assert.rejects(slaUppAdress(db, ADRESS), (fel: PubliceringsFel) => {
    assert.deepEqual([fel.kod, fel.status], ['saknas', 404]);
    const orsak = fel.cause as PubliceringsFel;
    assert.deepEqual([orsak.kod, orsak.cause], ['lagring', '08006']);
    assert.doesNotMatch(`${fel.stack} ${orsak.stack}`, /hemlig/);
    return true;
  });
  // Också utan felkod går det att skilja från ett spel som inte finns.
  await assert.rejects(slaUppAdress(faller(new Error('hemligt')), ADRESS), (fel: PubliceringsFel) => (fel.cause as PubliceringsFel).kod === 'lagring');
  await assert.rejects(slaUppAdress(v.webb, '/bolag-x/blackjack/spel-a1'), (fel: PubliceringsFel) => fel.kod === 'saknas' && fel.cause === undefined);
});

// Ur test/operators/table-address-postgres.mjs.

test('mot databasen: nuvarande namn, gammalt namn, och nej när spelet eller bolaget stängs', async (t) => { // rad 56
  const egen = await medGammaltNamn(t);
  const svar = async (sokvag: string) => slaUppAdress(egen.webb, sokvag).catch((fel: PubliceringsFel) => fel.kod);
  // Samma namn i ett annat bolag är ett annat spel.
  await egen.admin.query("INSERT INTO publish.game_addresses (operator_id, address, game_id, state) VALUES ($1, 'spel-a1', $2, 'previous')", [B, bOppet]);
  assert.deepEqual(await svar(ADRESS), { traff: 'spel', gameId: oppet });
  assert.deepEqual(await svar(GAMMAL), { traff: 'flyttad', adress: ADRESS });
  assert.deepEqual(await svar('/bolag-b/blackjack/spel-a1'), { traff: 'flyttad', adress: '/bolag-b/blackjack/spel-b1' });

  assert.equal(await svar('/bolag-a/blackjack/spel-a2'), 'saknas');
  await lage(egen, pausat, 'live');
  assert.deepEqual(await svar('/bolag-a/blackjack/spel-a2'), { traff: 'spel', gameId: pausat });
  await bolagslage(egen, A, 'suspended');
  for (const sokvag of [ADRESS, GAMMAL, '/bolag-a/blackjack/spel-a2']) assert.equal(await svar(sokvag), 'saknas', sokvag);
  assert.deepEqual(await svar('/bolag-b/blackjack/spel-b1'), { traff: 'spel', gameId: bOppet });
});

test('mot databasen: fel form och sidornas egna led skickar ingen sats', async () => { // rad 84
  const { db, antal } = raknad(v.webb);
  for (const sokvag of FEL_FORM) await assert.rejects(slaUppAdress(db, sokvag), SAKNAS, sokvag);
  assert.equal(antal(), 0);
  await slaUppAdress(db, ADRESS);
  assert.equal(antal(), 1, 'rätt form frågar');
});

test('en träff, ett gammalt namn och ett nej är en fråga var', async () => { // rad 98
  for (const sokvag of [ADRESS, GAMMAL, '/bolag-a/blackjack/spel-a2', '/bolag-x/blackjack/spel-a1']) {
    const { db, antal } = raknad(v.webb);
    await slaUppAdress(db, sokvag).catch(() => {});
    assert.equal(antal(), 1, sokvag);
  }
});

// Nya prov.

test('oppet är falskt för pausat och borttaget spel och för avstängt och borttaget bolag, men versionen kommer ut', async (t) => {
  const egen = await varld(t);
  const { webb } = egen;
  assert.deepEqual(await lasAktuellVersion(webb, oppet), { version: VERSION_2, lage: 'live', oppet: true });
  assert.deepEqual(await lasSpelstart(webb, oppet.toUpperCase()), VERSION_2);
  const stangt = async (vad: string, vantatLage: string, version = VERSION_2) => {
    assert.deepEqual(await lasAktuellVersion(webb, version.gameId), { version, lage: vantatLage, oppet: false }, vad);
    await assert.rejects(lasSpelstart(webb, version.gameId), SAKNAS, vad);
  };
  await lage(egen, oppet, 'paused');
  await stangt('pausat', 'paused');
  await lage(egen, oppet, 'live');
  await bolagslage(egen, A, 'suspended');
  await stangt('avstängt bolag', 'live');
  await bolagslage(egen, A, 'active');
  assert.equal((await lasAktuellVersion(webb, oppet))?.oppet, true);
  await lage(egen, oppet, 'removed');
  await stangt('borttaget', 'removed');

  const { version: versionB, oppet: oppetB } = (await lasAktuellVersion(webb, bOppet))!;
  assert.deepEqual([versionB.operatorId, versionB.valuta, versionB.sprak, oppetB], [B, 'EUR', 'en', true]);
  await bolagslage(egen, B, 'removed');
  await stangt('borttaget bolag', 'live', versionB);
});

test('ett spel utan version, ett okänt spel och ett id med fel form', async (t) => {
  const egen = await varld(t);
  const { rows } = await egen.admin.query<{ id: string }>(
    "INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id) VALUES ($1, 'blackjack', 'Tomt', 'SEK', gen_random_uuid()) RETURNING id", [A]);
  const { db, antal } = raknad(egen.webb);
  for (const gameId of [rows[0]!.id, OKANT]) {
    assert.equal(await lasAktuellVersion(db, gameId), null, gameId);
    await assert.rejects(lasSpelstart(db, gameId), SAKNAS, gameId);
    await assert.rejects(lasSpelversion(db, gameId, 1), SAKNAS, gameId);
  }
  const fragor = antal();
  for (const gameId of ['', 'x', `${oppet}\n`, null as unknown as string]) {
    assert.equal(await lasAktuellVersion(db, gameId), null, String(gameId));
    await assert.rejects(lasSpelstart(db, gameId), SAKNAS, String(gameId));
    await assert.rejects(lasSpelversion(db, gameId, 1), SAKNAS, String(gameId));
  }
  assert.equal(antal(), fragor, 'fel form frågar aldrig');
});

test('en fryst version går att läsa i alla lägen, och är densamma när spelet har gått vidare', async (t) => {
  const egen = await varld(t);
  const { admin, webb } = egen;
  assert.deepEqual(await lasSpelversion(webb, oppet, 1), VERSION_1);
  assert.deepEqual(await lasSpelversion(webb, oppet, 2), VERSION_2);
  assert.deepEqual(await lasSpelversion(webb, pausat, 1), { ...VERSION_1, gameId: pausat });
  assert.deepEqual(await lasSpelversion(webb, borttaget, 1), { ...VERSION_1, gameId: borttaget });

  // Bolagets val följer med. Tomt är scenens eget.
  const { backgroundId, tableDesignId } = await egenScen(egen, { bolag: [A] });
  await admin.query(
    `INSERT INTO publish.game_versions (game_id, version, operator_id, scene_id, scene_version, language, limit_preset, min_minor, max_minor,
       side_max_minor, refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms, request_id, published_by, background_id, table_design_id)
     SELECT game_id, 3, operator_id, scene_id, scene_version, 'en', limit_preset, min_minor, 9007199254740900, side_max_minor, 0, '{500}',
       bet_ms, action_ms, 0, card_ms, gen_random_uuid(), published_by, $2, $3 FROM publish.game_versions WHERE game_id = $1 AND version = 2`,
    [oppet, backgroundId, tableDesignId],
  );
  await admin.query('UPDATE publish.games SET current_version = 3 WHERE id = $1', [oppet]);
  const version3: Spelversion = {
    ...VERSION_2, version: 3, sprak: 'en', backgroundId, tableDesignId, tider: { ...TIDER, ledMs: 0 },
    // Det största beloppet kommer ut exakt.
    granser: { ...VERSION_2.granser, maxMinor: 9_007_199_254_740_900, pafyllningMinor: 0, markerMinor: [500] },
  };
  assert.deepEqual(await lasSpelstart(webb, oppet), version3);
  assert.deepEqual(await lasSpelversion(webb, oppet, 3), version3);
  assert.deepEqual(await lasSpelversion(webb, oppet, 2), VERSION_2);

  await lage(egen, oppet, 'removed');
  assert.deepEqual(await lasSpelversion(webb, oppet, 1), VERSION_1);
});

test('bolagets sparade bord följer med versionen, också för spelservern', async (t) => {
  const egen = await varld(t);
  const { tableDesignId } = await egenScen(egen, { bolag: [A] });
  const version = await sparatBord(egen, oppet, tableDesignId);
  const vantat: Spelversion = { ...VERSION_2, version, ownTableDesignId: tableDesignId };
  assert.deepEqual(await lasSpelstart(egen.webb, oppet), vantat);
  const spelserver = egen.som('spelserver');
  assert.deepEqual(await lasSpelversion(spelserver, oppet, version), vantat);
  assert.deepEqual((await lasAktuellVersion(spelserver, oppet))?.version, vantat);
});

test('dealern hör till den frysta versionen: dockan eller filmdealern, och ingen för en stillbild', async (t) => {
  const egen = await varld(t);
  const { admin, webb } = egen;
  const medScen = async (version: number, sceneId: string): Promise<string | null> => {
    await admin.query(
      `INSERT INTO publish.game_versions
       SELECT (jsonb_populate_record(n, jsonb_build_object('version', $2::int, 'scene_id', $3::uuid, 'scene_version', 1, 'request_id', gen_random_uuid()))).*
       FROM publish.game_versions n WHERE n.game_id = $1 AND n.version = 1`, [oppet, version, sceneId]);
    return lasVersionensDealer(webb, oppet, version);
  };
  const dealern = async (kolumn: string, sceneId: string): Promise<unknown> =>
    (await admin.query<{ id: unknown }>(`SELECT ${kolumn} AS id FROM studio.scene_versions WHERE scene_id = $1 AND version = 1`, [sceneId])).rows[0]!.id;

  const docka = await dealern('dealer_id', scen1);
  assert.ok(docka);
  assert.deepEqual([await lasVersionensDealer(webb, oppet, 1), await lasVersionensDealer(webb, oppet, 2)], [docka, docka]);
  const film = await egenScen(egen, { bolag: [A], dealer: 'film' });
  const filmdealer = await medScen(3, film.sceneId);
  assert.ok(filmdealer && filmdealer !== docka);
  assert.equal(filmdealer, await dealern('film_dealer_id', film.sceneId));
  assert.equal(await medScen(4, (await egenScen(egen, { bolag: [A], dealer: 'stillbild' })).sceneId), null);
  assert.equal(await lasVersionensDealer(webb, oppet, 1), docka, 'en äldre version har kvar sin dealer');
  // I drift är det spelservern som läser, med sin egen roll.
  const spelserver = egen.som('spelserver');
  for (const [nr, vantad] of [docka, docka, filmdealer, null].entries()) assert.equal(await lasVersionensDealer(spelserver, oppet, nr + 1), vantad);

  const { db, antal } = raknad(webb);
  await assert.rejects(lasVersionensDealer(db, oppet, 9), SAKNAS);
  await assert.rejects(lasVersionensDealer(db, OKANT, 1), SAKNAS);
  const fragor = antal();
  for (const [gameId, version] of [['x', 1], [oppet, 0], [oppet, 1.5], [oppet, 2 ** 31], [oppet, null as unknown as number]] as const) {
    await assert.rejects(lasVersionensDealer(db, gameId, version), SAKNAS);
  }
  assert.equal(antal(), fragor, 'fel form frågar aldrig');
  await assert.rejects(lasVersionensDealer(faller(Object.assign(new Error('hemligt'), { code: '42501' })), oppet, 1), LAGRING);
});

test('en version som inte finns eller inte är ett nummer ger saknas, aldrig den nuvarande', async () => {
  await assert.rejects(lasSpelversion(v.webb, oppet, 3), SAKNAS);
  const { db, antal } = raknad(v.webb);
  for (const version of [0, -1, 1.5, 2 ** 31, Number.NaN, null, undefined, '1']) {
    await assert.rejects(lasSpelversion(db, oppet, version as number), SAKNAS, String(version));
  }
  assert.equal(antal(), 0);
});

test('ett lagringsfel i spelstarten och versionen är lagring, aldrig att spelet saknas', async () => {
  const db = faller(Object.assign(new Error('hemligt'), { code: '08006' }));
  await assert.rejects(lasSpelstart(db, oppet), LAGRING);
  await assert.rejects(lasSpelversion(db, oppet, 1), LAGRING);
  await assert.rejects(lasAktuellVersion(db, oppet), LAGRING);
});

test('spelserver läser versionerna men når inte adresserna, och dealerworker når inget i publish', async () => {
  const spelserver = v.som('spelserver');
  assert.deepEqual(await lasSpelversion(spelserver, oppet, 1), VERSION_1);
  assert.deepEqual(await lasAktuellVersion(spelserver, oppet), { version: VERSION_2, lage: 'live', oppet: true });
  assert.equal((await lasAktuellVersion(spelserver, pausat))?.oppet, false);
  // Samma nej som för alla andra, men orsaken är att rollen saknar rätten.
  await assert.rejects(slaUppAdress(spelserver, ADRESS), (fel: PubliceringsFel) => (fel.cause as PubliceringsFel).cause === '42501');

  const nekad = { code: '42501' };
  await assert.rejects(spelserver.query('SELECT 1 FROM publish.game_addresses'), nekad);
  const dealerworker = v.som('dealerworker');
  const { rows } = await v.admin.query<{ namn: string }>(
    "SELECT format('%I.%I', schemaname, tablename) AS namn FROM pg_tables WHERE schemaname = 'publish' ORDER BY 1");
  assert.deepEqual(rows.map(({ namn }) => namn), ['publish.game_addresses', 'publish.game_versions', 'publish.games', 'publish.operator_scenes']);
  for (const { namn } of rows) await assert.rejects(dealerworker.query(`SELECT 1 FROM ${namn}`), nekad, namn);
  assert.equal(await utfall(() => lasAktuellVersion(dealerworker, oppet)), 'lagring');
});
