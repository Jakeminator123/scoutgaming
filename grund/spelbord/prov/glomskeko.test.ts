// Glömskans kö mot databasen: raden, omförsöken, två servrar och vem som når den.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Databaspool } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { FORSTA_VANTAN_MS, type Glomska, GLOMSKAN_SYNS_MS, LANGSTA_VANTAN_MS, skapaGlomskeko } from '../glomskeko.ts';
import { rigga, riggaRiktig } from './hjalp.ts';

const ETT = 'a1'.repeat(32);
const TVA = 'b2'.repeat(32);
const DEALERN = '6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d';
const hosDealern: Glomska = { spelare: ETT, hos: { bolag: ID.bolag.a, dealer: DEALERN } };
const helt = (spelare = ETT): Glomska => ({ spelare, hos: null });

const rader = async (admin: Databaspool) => (await admin.query<Record<string, unknown> & { vantan: number | null }>(
  `SELECT player_ref, kind, operator_id, dealer_id, attempts, extract(epoch FROM next_attempt_at - now())::float8 * 1000 AS vantan
   FROM play.forget_requests ORDER BY requested_at`)).rows;
/** Flyttar alla tider bakåt, som om så lång tid hade gått. */
const gar = (admin: Databaspool, ms: number) => admin.query(
  `UPDATE play.forget_requests SET requested_at = requested_at - $1::float8 * interval '1 millisecond', next_attempt_at = next_attempt_at - $1::float8 * interval '1 millisecond'`, [ms]);
const nekas = (pool: Databaspool, sql: string, code: string): Promise<void> => assert.rejects(pool.query(sql), { code }, sql);

async function riggen(t: TestContext) {
  const { admin, som } = await rigga(t, { bocker: false });
  return { admin, som, ko: skapaGlomskeko(som('spelserver')) };
}

test('raden bär referensen, slaget, bolaget och dealern, och samma begäran ger aldrig en rad till', async (t) => {
  const { admin, ko } = await riggen(t);
  const forsta = await ko.lagg(hosDealern);
  const andra = await ko.lagg(hosDealern);
  await ko.lagg(helt());
  await ko.lagg(helt());
  assert.ok(andra.skriven > forsta.skriven, 'en ny begäran är alltid nyare');
  assert.deepEqual((await rader(admin)).map(({ player_ref, kind, operator_id, dealer_id, attempts }) => [player_ref, kind, operator_id, dealer_id, attempts]), [
    [ETT, 'dealer', ID.bolag.a, DEALERN, 0], [ETT, 'player', null, null, 0],
  ]);
  // Kolumnerna är hela listan: inget konto, inget namn och ingen adress.
  const { rows } = await admin.query(`SELECT column_name::text AS namn FROM information_schema.columns WHERE table_name = 'forget_requests' ORDER BY ordinal_position`);
  assert.deepEqual(rows.map(({ namn }) => namn), ['player_ref', 'kind', 'operator_id', 'dealer_id', 'requested_at', 'attempts', 'next_attempt_at']);
});

test('tabellen nekar ett konto i stället för referensen, och ett slag som inte stämmer med bolaget och dealern', async (t) => {
  const { som } = await riggen(t);
  const lagg = (varden: string) =>
    nekas(som('spelserver'), `INSERT INTO play.forget_requests (player_ref, kind, operator_id, dealer_id, requested_at) VALUES (${varden}, now())`, '23514');
  await lagg(`'${ID.spelare.a1}', 'player', NULL, NULL`);
  await lagg(`'${ETT}', 'dealer', NULL, NULL`);
  await lagg(`'${ETT}', 'dealer', '${ID.bolag.a}', NULL`);
  await lagg(`'${ETT}', 'player', '${ID.bolag.a}', '${DEALERN}'`);
  await lagg(`'${ETT}', 'annat', NULL, NULL`);
});

test('den äldsta tas först, och väntan växer till taket utan att raden någonsin ges upp', async (t) => {
  const { admin, ko } = await riggen(t);
  await ko.lagg(helt(ETT));
  await gar(admin, 10);
  await ko.lagg(helt(TVA));
  assert.deepEqual([(await ko.ta())?.spelare, (await ko.ta())?.spelare, await ko.ta()], [ETT, TVA, null]);
  const vantan: number[] = [];
  for (let nr = 2; nr <= 40; nr++) {
    await gar(admin, LANGSTA_VANTAN_MS);
    const tagen = await ko.ta();
    assert.deepEqual([tagen?.spelare, tagen?.forsok], [ETT, nr]);
    vantan.push(Math.round((await rader(admin))[0]!.vantan! / 1_000) * 1_000);
    await ko.ta();
  }
  assert.deepEqual(vantan.slice(0, 7), [2, 4, 8, 16, 32, 50, 50].map((ganger) => ganger * FORSTA_VANTAN_MS));
  assert.equal(vantan.at(-1), LANGSTA_VANTAN_MS);
});

test('en klar rad skickas inte igen, och en begäran som kom under anropet står kvar', async (t) => {
  const { admin, ko } = await riggen(t);
  await ko.lagg(hosDealern);
  const tagen = (await ko.ta())!;
  await ko.lagg(hosDealern);
  await ko.klar(tagen);
  await gar(admin, FORSTA_VANTAN_MS);
  const igen = (await ko.ta())!;
  assert.deepEqual([igen.forsok, igen.skriven > tagen.skriven - FORSTA_VANTAN_MS], [2, true]);
  await ko.klar(igen);
  await gar(admin, LANGSTA_VANTAN_MS);
  assert.equal(await ko.ta(), null);
  // En klar rad som skjuts upp blir inte ogjord, och en ny begäran börjar om från noll.
  await ko.vanta(igen, 1);
  assert.equal((await rader(admin))[0]!.vantan, null);
  await ko.lagg(hosDealern);
  assert.equal((await ko.ta())?.forsok, 1);
});

test('en uppskjuten rad väntar så länge som det sägs', async (t) => {
  const { admin, ko } = await riggen(t);
  await ko.lagg(helt());
  await ko.vanta((await ko.ta())!, 1_800_000);
  await gar(admin, LANGSTA_VANTAN_MS);
  assert.equal(await ko.ta(), null);
  await gar(admin, 1_500_000);
  assert.equal((await ko.ta())?.forsok, 2);
});

test('alla servrar ser en glömska i tio minuter. Sedan städas den som är klar, och aldrig den som väntar', async (t) => {
  const { admin, ko } = await riggen(t);
  await ko.lagg(helt(ETT));
  await ko.klar((await ko.ta())!);
  await ko.lagg(hosDealern);
  await ko.stada();
  assert.deepEqual((await ko.nya()).map(({ spelare, hos }) => ({ spelare, hos })), [helt(ETT), hosDealern]);
  await gar(admin, GLOMSKAN_SYNS_MS);
  assert.deepEqual(await ko.nya(), []);
  await ko.stada();
  assert.deepEqual((await rader(admin)).map(({ kind }) => kind), ['dealer']);
});

test('bara spelservern når kön, och inte ens den byter vem raden gäller', async (t) => {
  const { som, ko } = await riggen(t);
  await ko.lagg(hosDealern);
  for (const roll of ['webb', 'studio', 'dealerworker', 'lasning'] as const) {
    for (const sats of [
      'SELECT player_ref FROM play.forget_requests', 'DELETE FROM play.forget_requests', 'UPDATE play.forget_requests SET attempts = 0',
      `INSERT INTO play.forget_requests (player_ref, kind, requested_at) VALUES ('${TVA}', 'player', now())`,
    ]) await nekas(som(roll), sats, '42501');
  }
  for (const kolumn of ['player_ref', 'kind', 'operator_id', 'dealer_id']) {
    await nekas(som('spelserver'), `UPDATE play.forget_requests SET ${kolumn} = NULL`, '42501');
  }
});

test('två servrar som tar samtidigt får aldrig samma rad, och ingen väntar på den andra', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  const [ena, andra] = [som('spelserver'), som('spelserver')];
  const koer = [skapaGlomskeko(ena), skapaGlomskeko(andra)];
  const alla = Array.from({ length: 12 }, (_, nr) => nr.toString(16).padStart(2, '0').repeat(32));
  for (const spelare of alla) await koer[0]!.lagg(helt(spelare));
  // En server som har låst den äldsta raden utan att bli klar stoppar inte den andra.
  const klient = await admin.connect();
  await klient.query('BEGIN');
  await klient.query('SELECT 1 FROM play.forget_requests WHERE player_ref = $1 FOR UPDATE', [alla[0]]);
  const tagna = (await Promise.all(alla.slice(1).map((_, nr) => koer[nr % 2]!.ta()))).map((tagen) => tagen?.spelare);
  assert.deepEqual(tagna.toSorted(), alla.slice(1));
  assert.equal(await koer[1]!.ta(), null);
  await klient.query('ROLLBACK');
  klient.release();
  assert.deepEqual([(await koer[1]!.ta())?.spelare, await koer[0]!.ta()], [alla[0], null]);
});
