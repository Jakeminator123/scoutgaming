// Avräkningen: utbetalningen i ledgern och raden i settlements följs alltid åt.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { ID, laggInRunda, NU } from '@scout/prov-fixtur';
import { type Avrakning, hamtaSpelare, type Planbok } from '../index.ts';
import { bokslut, medPlanbok, nyckel, type Provbas, rigga } from './hjalp.ts';

const { a1, a2, scout1 } = ID.spelare;
const { oppet } = ID.bord;
const RUNDA = '00000000-0000-4000-8000-000000000901';
const INSATS = 10_000;

const avrakning = (p: string, ater: number, val: Partial<Avrakning> = {}): Avrakning => ({
  rundaId: RUNDA,
  bordId: oppet,
  spelId: ID.spel.oppet,
  spelbolagId: ID.bolag.a,
  insats: INSATS,
  ater,
  vid: NU,
  key: nyckel(p, 'payout'),
  ...val,
});

/** En runda där spelarna har dragit sin insats. */
async function dragen(t: TestContext, ...spelare: string[]): Promise<Provbas & { med<T>(gor: (planbok: Planbok) => Promise<T>): Promise<T> }> {
  const bas = await rigga(t);
  await laggInRunda(bas.admin, { bord: oppet, id: RUNDA });
  const med = <T>(gor: (planbok: Planbok) => Promise<T>): Promise<T> => medPlanbok(bas.som('spelserver'), { spelare, bord: [oppet] }, gor);
  await med(async (planbok) => {
    for (const p of spelare) {
      await planbok.reserve(p, { reservationId: `insats:${p}`, roomId: oppet, kind: 'stake', amount: INSATS });
      await planbok.consume(p, { reservationId: `insats:${p}`, key: nyckel(p, 'consume:stake'), rundaId: RUNDA });
    }
  });
  return { ...bas, med };
}

const utbetalningar = async ({ admin }: Provbas) =>
  (await admin.query("SELECT id::text, player_id, amount_minor, balance_after_minor, table_id, round_id FROM play.ledger WHERE kind = 'payout' ORDER BY id")).rows;
const saldo = async ({ admin }: Provbas, p: string) => (await hamtaSpelare(admin, p))?.saldo;

const avraknad = (player_id: string, returned_minor: number) => ({
  round_id: RUNDA,
  player_id,
  game_operator_id: ID.bolag.a,
  player_operator_id: ID.bolag.a,
  game_id: ID.spel.oppet,
  table_id: oppet,
  currency: 'SEK',
  staked_minor: INSATS,
  returned_minor,
  settled_at: NU,
});

test('en vinst betalas ut och avräknas i samma steg', async (t) => {
  const bas = await dragen(t, a1);
  const svar = await bas.med((planbok) => planbok.avrakna(a1, avrakning(a1, 25_000)));
  const [rad, ...fler] = await utbetalningar(bas);
  assert.deepEqual(fler, []);
  assert.deepEqual(svar, { ledgerId: rad?.id, valuta: 'SEK' });
  assert.deepEqual(rad, { id: svar.ledgerId, player_id: a1, amount_minor: 25_000, balance_after_minor: 115_000, table_id: oppet, round_id: RUNDA });
  assert.deepEqual((await bokslut(bas.admin)).settlements, [avraknad(a1, 25_000)]);
  assert.equal(await saldo(bas, a1), 115_000);
});

test('en förlust avräknas utan rad i ledgern', async (t) => {
  const bas = await dragen(t, a1);
  const fore = await bokslut(bas.admin);
  assert.deepEqual(await bas.med((planbok) => planbok.avrakna(a1, avrakning(a1, 0))), { ledgerId: null, valuta: 'SEK' });
  const efter = await bokslut(bas.admin);
  assert.deepEqual(efter, { ...fore, settlements: [avraknad(a1, 0)] });
  // En upprepning ändrar inget, och andra tal nekas också här.
  assert.deepEqual(await bas.med((planbok) => planbok.avrakna(a1, avrakning(a1, 0))), { ledgerId: null, valuta: 'SEK' });
  await assert.rejects(bas.med((planbok) => planbok.avrakna(a1, avrakning(a1, 1))), { code: 'AVRAKNING_KROCKAR' });
  assert.deepEqual(await bokslut(bas.admin), efter);
});

test('lika ger tillbaka insatsen, och två spelare i samma runda får var sin rad', async (t) => {
  const bas = await dragen(t, a1, a2);
  await bas.med(async (planbok) => {
    await planbok.avrakna(a1, avrakning(a1, INSATS));
    await planbok.avrakna(a2, avrakning(a2, 15_000));
  });
  assert.equal(await saldo(bas, a1), 100_000);
  assert.equal(await saldo(bas, a2), 105_000);
  assert.deepEqual((await bokslut(bas.admin)).settlements, [avraknad(a1, INSATS), avraknad(a2, 15_000)]);
});

test('en blockerad spelare får sin utbetalning', async (t) => {
  const bas = await dragen(t, a1);
  await bas.admin.query("UPDATE play.players SET status = 'blocked' WHERE id = $1", [a1]);
  await bas.med((planbok) => planbok.avrakna(a1, avrakning(a1, 20_000)));
  assert.equal(await saldo(bas, a1), 110_000);
  assert.deepEqual((await bokslut(bas.admin)).settlements, [avraknad(a1, 20_000)]);
});

test('en upprepad avräkning ger samma svar och betalar en gång', async (t) => {
  const bas = await dragen(t, a1);
  const [forsta, direkt] = await bas.med(async (planbok) => [
    await planbok.avrakna(a1, avrakning(a1, 20_000)),
    await planbok.avrakna(a1, avrakning(a1, 20_000)),
  ]);
  assert.deepEqual(direkt, forsta);
  const fore = await bokslut(bas.admin);
  // Tiden jämförs inte: ett omförsök har en ny klocka, och den första tiden ligger fast.
  const senare = avrakning(a1, 20_000, { vid: new Date(NU.getTime() + 5_000) });
  assert.deepEqual(await bas.med((planbok) => planbok.avrakna(a1, senare)), forsta);
  assert.deepEqual(await bokslut(bas.admin), fore);
  assert.equal((await utbetalningar(bas)).length, 1);
  // Det som redan är betalt svarar likadant också när spelaren har stängts.
  await bas.admin.query("UPDATE play.players SET status = 'closed' WHERE id = $1", [a1]);
  assert.deepEqual(await bas.med((planbok) => planbok.avrakna(a1, senare)), forsta);
});

test('ett fel efter krediten rullar tillbaka både utbetalningen och avräkningen', async (t) => {
  const bas = await dragen(t, a1);
  const fore = await bokslut(bas.admin);
  // Fel bolag för spelet: raden i settlements nekas av databasen, efter att krediten är skriven.
  await assert.rejects(bas.med((planbok) => planbok.avrakna(a1, avrakning(a1, 20_000, { spelbolagId: ID.bolag.b }))), {
    constraint: 'settlements_game_operator',
  });
  assert.deepEqual(await bokslut(bas.admin), fore);
  // En runda som aldrig skrivs hittas först vid commit.
  const utanRunda = avrakning(a1, 20_000, { rundaId: '00000000-0000-4000-8000-000000000902' });
  await assert.rejects(bas.med((planbok) => planbok.avrakna(a1, utanRunda)), { code: '23503' });
  assert.deepEqual(await bokslut(bas.admin), fore);
});

test('Scouts spelare vid ett annat bolags bord får rätt bolag i var sin kolumn', async (t) => {
  const bas = await dragen(t, scout1);
  const svar = await bas.med((planbok) => planbok.avrakna(scout1, avrakning(scout1, 12_000)));
  assert.equal(svar.valuta, 'SEK');
  assert.deepEqual((await bokslut(bas.admin)).settlements, [
    { ...avraknad(scout1, 12_000), game_operator_id: ID.bolag.a, player_operator_id: ID.bolag.scout },
  ]);
});
