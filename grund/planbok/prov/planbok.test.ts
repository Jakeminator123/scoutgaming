// Plånbokens vanliga vägar, som rollen spelserver. De nekade fallen står i nekat.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ID, laggInRunda, NU } from '@scout/prov-fixtur';
import { transaktion } from '@scout/grund-databas';
import { WalletDenied } from '../fel.ts';
import { hamtaSpelare, lasPlanbok, type Planbok, taSpelarlas } from '../index.ts';
import { bokslut, medPlanbok, nyckel, rigga, UtanforLas } from './hjalp.ts';

const { a1, a2, b1, scout1 } = ID.spelare;
const { oppet, pausat } = ID.bord;
const RUNDA = '00000000-0000-4000-8000-000000000901';
const START = 100_000;

const reservera = (planbok: Planbok, reservationId: string, amount: number, val: { p?: string; bord?: string; kind?: 'stake' | 'insurance' } = {}) =>
  planbok.reserve(val.p ?? a1, { reservationId, roomId: val.bord ?? oppet, kind: val.kind ?? 'stake', amount });

test('en reservation anges som hela beloppet, och noll släpper den', async (t) => {
  const { som } = await rigga(t);
  await medPlanbok(som('spelserver'), { spelare: [a1], bord: [oppet, pausat] }, async (planbok) => {
    await reservera(planbok, 'r1', 30_000);
    const fore = await planbok.reservation('r1');
    assert.deepEqual(fore, { playerId: a1, roomId: oppet, kind: 'stake', amount: 30_000, gen: fore?.gen });
    await reservera(planbok, 'r1', 80_000);
    const efter = await planbok.reservation('r1');
    assert.ok(BigInt(efter!.gen) > BigInt(fore!.gen));
    assert.equal(await planbok.available(a1), 20_000);
    assert.deepEqual(await planbok.funds(a1), { available: 20_000, currency: 'SEK' });
    // Pengarna är desamma vid alla bord.
    await assert.rejects(reservera(planbok, 'r2', 30_000, { bord: pausat }), WalletDenied);
    await assert.rejects(reservera(planbok, 'r1', 80_000, { kind: 'insurance' }), { code: 'RESERVATION_OWNER' });

    // Samma belopp igen skriver ingenting.
    const gen = await planbok.gen(a1);
    await reservera(planbok, 'r1', 80_000);
    assert.equal(await planbok.gen(a1), gen);
    assert.deepEqual(await planbok.reservation('r1'), efter);

    // Precis allt går att reservera, och en sänkning går alltid.
    await reservera(planbok, 'r1', START);
    assert.equal(await planbok.available(a1), 0);
    await reservera(planbok, 'r1', 1);
    assert.equal(await planbok.available(a1), START - 1);

    await reservera(planbok, 'r1', 0);
    assert.equal(await planbok.reservation('r1'), null);
    assert.equal(await planbok.available(a1), START);
    // Att släppa det som inte finns är tyst.
    await reservera(planbok, 'r1', 0);
    await planbok.release(a1, { reservationId: 'r1' });
  });
});

test('en förbrukning som spelas om ger samma rad i ledgern och drar inget igen', async (t) => {
  const { admin, som } = await rigga(t);
  await laggInRunda(admin, { bord: oppet, id: RUNDA });
  const spelserver = som('spelserver');
  const anrop = { reservationId: 'r1', key: nyckel(a1, 'consume:stake'), rundaId: RUNDA };
  const forsta = await medPlanbok(spelserver, { spelare: [a1], bord: [oppet] }, async (planbok) => {
    await reservera(planbok, 'r1', 40_000);
    const svar = await planbok.consume(a1, anrop);
    await planbok.syncHands(oppet, [a1]);
    return svar;
  });
  assert.equal(forsta.amount, 40_000);
  const fore = await bokslut(admin);
  assert.deepEqual(fore.wallet_reservations, []);
  assert.deepEqual(fore.wallet_hands, [{ table_id: oppet, player_id: a1 }]);
  assert.equal((await hamtaSpelare(admin, a1))?.saldo, 60_000);
  const rader = fore.ledger!.filter((rad) => rad.player_id === a1 && rad.kind !== 'start_credit');
  assert.deepEqual(rader.map((rad) => [rad.kind, rad.amount_minor]), [['stake', -40_000]]);

  const igen = await medPlanbok(spelserver, { spelare: [a1], bord: [oppet] }, (planbok) => planbok.consume(a1, anrop));
  assert.deepEqual(igen, forsta);
  // Omspelningen prövas före kontots läge: ett svar som redan är givet ändras inte av att spelaren stängs.
  await medPlanbok(spelserver, { spelare: [a1], bord: [oppet] }, (planbok) => planbok.syncHands(oppet, []));
  await admin.query("UPDATE play.players SET status = 'closed' WHERE id = $1", [a1]);
  assert.deepEqual(await medPlanbok(spelserver, { spelare: [a1], bord: [oppet] }, (planbok) => planbok.consume(a1, anrop)), forsta);
  assert.deepEqual((await bokslut(admin)).ledger, fore.ledger);
  await assert.rejects(
    medPlanbok(spelserver, { spelare: [a1], bord: [oppet] }, (planbok) => planbok.consume(a1, { ...anrop, reservationId: 'r2' })),
    { code: 'LEDGER_KEY_REUSED' },
  );
});

test('en debitering tar bara det som inte är reserverat, och en påfyllning ligger fast', async (t) => {
  const { admin, som } = await rigga(t);
  await laggInRunda(admin, { bord: oppet, id: RUNDA });
  await medPlanbok(som('spelserver'), { spelare: [a1], bord: [oppet] }, async (planbok) => {
    await reservera(planbok, 'r1', 80_000);
    const dubbla = (amount: number, identitet: string) =>
      planbok.debit(a1, { amount, kind: 'double', key: nyckel(a1, 'debit:double', { identitet }), rundaId: RUNDA });
    await assert.rejects(dubbla(20_001, 'for-mycket'), WalletDenied);
    const dragen = await dubbla(20_000, 'k-1');
    assert.equal(await planbok.available(a1), 0);
    // Omspelningen svarar också när pengarna är slut.
    assert.deepEqual(await dubbla(20_000, 'k-1'), dragen);

    const pafyllning = { amount: 15_000, kind: 'refill', key: nyckel(a1, 'refill') } as const;
    const forsta = await planbok.credit(a1, pafyllning);
    assert.deepEqual(await planbok.credit(a1, pafyllning), forsta);
    await assert.rejects(planbok.credit(a1, { ...pafyllning, amount: 15_001 }), { code: 'LEDGER_KEY_REUSED' });
    assert.equal(await planbok.available(a1), 15_000);
    // Hur ofta någon fyller på prövas inte: en ny nyckel är en ny påfyllning.
    await planbok.credit(a1, { ...pafyllning, key: nyckel(a1, 'refill', { identitet: 'k-2' }) });
    assert.equal(await planbok.available(a1), 30_000);
  });
  assert.equal((await bokslut(admin)).ledger!.filter((rad) => rad.player_id === a1).length, 4);
});

test('ett fel rullar tillbaka saldo, reservationer, generationer, ledger och händer', async (t) => {
  const { admin, som } = await rigga(t);
  await laggInRunda(admin, { bord: oppet, id: RUNDA });
  const val = { spelare: [a1], bord: [oppet] };
  await medPlanbok(som('spelserver'), val, (planbok) => reservera(planbok, 'r1', 25_000));
  const fore = await bokslut(admin);
  await assert.rejects(
    medPlanbok(som('spelserver'), val, async (planbok, tx) => {
      await planbok.consume(a1, { reservationId: 'r1', key: nyckel(a1, 'consume:stake'), rundaId: RUNDA });
      await planbok.syncHands(oppet, [a1]);
      assert.notDeepEqual(await bokslut(tx), fore);
      throw new Error('provets avbrott');
    }),
    /provets avbrott/,
  );
  assert.deepEqual(await bokslut(admin), fore);
});

test('efter ett nej går det att gå tillbaka till sparpunkten och skriva ett kvitto', async (t) => {
  const { admin, som } = await rigga(t);
  await laggInRunda(admin, { bord: oppet, id: RUNDA });
  const val = { spelare: [a1, a2], bord: [oppet] };
  await medPlanbok(som('spelserver'), val, (planbok) => reservera(planbok, 'r1', 25_000));
  const fore = await bokslut(admin);
  await medPlanbok(som('spelserver'), val, async (planbok, tx) => {
    await tx.query('SAVEPOINT start');
    await planbok.consume(a1, { reservationId: 'r1', key: nyckel(a1, 'consume:stake'), rundaId: RUNDA });
    await planbok.syncHands(oppet, [a1]);
    // Den andra spelaren har ingen reservation. Rundan startar inte för någon.
    const nej = await planbok.consume(a2, { reservationId: 'r2', key: nyckel(a2, 'consume:stake'), rundaId: RUNDA }).catch((fel: unknown) => fel);
    assert.ok(nej instanceof WalletDenied);
    await tx.query('ROLLBACK TO SAVEPOINT start');
    assert.equal((await planbok.reservation('r1'))?.amount, 25_000);
    assert.equal(nej.walletGen, await planbok.gen(a2));
    await tx.query("INSERT INTO play.table_ticks (tick_id, table_id, outcome, body, at) VALUES ('start-1', $1, 'blocked', $2, $3)", [
      oppet,
      JSON.stringify({ spelare: nej.playerId, walletGen: nej.walletGen }),
      NU,
    ]);
  });
  assert.deepEqual(await bokslut(admin), fore);
  const { rows } = await admin.query("SELECT outcome, body FROM play.table_ticks WHERE tick_id = 'start-1'");
  assert.deepEqual(rows, [{ outcome: 'blocked', body: { spelare: a2, walletGen: '0' } }]);
});

test('en blockerad spelare får det som redan är lovat men inget nytt', async (t) => {
  const { admin, som } = await rigga(t);
  await laggInRunda(admin, { bord: oppet, id: RUNDA });
  const val = { spelare: [a1], bord: [oppet] };
  await medPlanbok(som('spelserver'), val, async (planbok) => {
    await reservera(planbok, 'insats', 20_000);
    await reservera(planbok, 'forsakring', 10_000, { kind: 'insurance' });
    await reservera(planbok, 'angrad', 1_000);
  });
  await admin.query("UPDATE play.players SET status = 'blocked' WHERE id = $1", [a1]);
  await medPlanbok(som('spelserver'), val, async (planbok) => {
    await planbok.consume(a1, { reservationId: 'insats', key: nyckel(a1, 'consume:stake'), rundaId: RUNDA });
    await planbok.syncHands(oppet, [a1]);
    const forsakring = await planbok.consume(a1, { reservationId: 'forsakring', key: nyckel(a1, 'consume:insurance'), rundaId: RUNDA });
    assert.equal(forsakring.amount, 10_000);
    await planbok.release(a1, { reservationId: 'angrad' });
    await planbok.avrakna(a1, {
      rundaId: RUNDA,
      bordId: oppet,
      spelId: ID.spel.oppet,
      spelbolagId: ID.bolag.a,
      insats: 30_000,
      ater: 5_000,
      vid: NU,
      key: nyckel(a1, 'payout'),
    });
    await assert.rejects(reservera(planbok, 'ny', 5_000), WalletDenied);
    await assert.rejects(planbok.credit(a1, { amount: 5_000, kind: 'refill', key: nyckel(a1, 'refill') }), WalletDenied);
    await assert.rejects(planbok.debit(a1, { amount: 5_000, kind: 'double', key: nyckel(a1, 'debit:double'), rundaId: RUNDA }), WalletDenied);
  });
  const efter = await bokslut(admin);
  assert.equal((await hamtaSpelare(admin, a1))?.saldo, 75_000);
  assert.deepEqual(efter.wallet_reservations, []);
  assert.deepEqual(efter.wallet_hands, [{ table_id: oppet, player_id: a1 }]);
});

test('varje rad i ledgern bär slag, bord, runda och saldot efter', async (t) => {
  const { admin, som } = await rigga(t);
  await laggInRunda(admin, { bord: pausat, id: RUNDA });
  await medPlanbok(som('spelserver'), { spelare: [b1], bord: [pausat] }, async (planbok) => {
    const key = (effekt: string) => nyckel(b1, effekt, { bord: pausat });
    await reservera(planbok, 'insats', 10_000, { p: b1, bord: pausat });
    await reservera(planbok, 'forsakring', 5_000, { p: b1, bord: pausat, kind: 'insurance' });
    await planbok.consume(b1, { reservationId: 'insats', key: key('consume:stake'), rundaId: RUNDA });
    await planbok.consume(b1, { reservationId: 'forsakring', key: key('consume:insurance'), rundaId: RUNDA });
    await planbok.debit(b1, { amount: 9_999, kind: 'split', key: key('debit:split'), rundaId: RUNDA });
    await planbok.debit(b1, { amount: 1, kind: 'double', key: key('debit:double'), rundaId: RUNDA });
    await planbok.credit(b1, { amount: 500, kind: 'refill', key: key('refill') });
  });
  const { rows } = await admin.query(
    `SELECT kind, amount_minor, balance_after_minor, table_id, round_id, currency, source_key FROM play.ledger
     WHERE player_id = $1 AND kind <> 'start_credit' ORDER BY id`,
    [b1],
  );
  const rad = (kind: string, amount_minor: number, balance_after_minor: number, effekt: string, round_id: string | null = RUNDA) => ({
    kind,
    amount_minor,
    balance_after_minor,
    table_id: pausat,
    round_id,
    currency: 'EUR',
    source_key: nyckel(b1, effekt, { bord: pausat }),
  });
  assert.deepEqual(rows, [
    rad('stake', -10_000, 90_000, 'consume:stake'),
    rad('insurance', -5_000, 85_000, 'consume:insurance'),
    rad('split', -9_999, 75_001, 'debit:split'),
    rad('double', -1, 75_000, 'debit:double'),
    rad('refill', 500, 75_500, 'refill', null),
  ]);
  assert.equal((await hamtaSpelare(admin, b1))?.saldo, 75_500);
});

test('öppna händer: bara skillnaden skrivs, och bara den kräver spelarens lås', async (t) => {
  const { admin, som } = await rigga(t);
  const hander = async () => (await bokslut(admin)).wallet_hands!.map((rad) => rad.player_id);
  await medPlanbok(som('spelserver'), { spelare: [a1, a2], bord: [oppet] }, (planbok) => planbok.syncHands(oppet, [a2, a1, a1]));
  assert.deepEqual(await hander(), [a1, a2]);
  // a1 är oförändrad och olåst.
  await medPlanbok(som('spelserver'), { spelare: [a2, scout1], bord: [oppet] }, (planbok) => planbok.syncHands(oppet, [a1, scout1]));
  assert.deepEqual(await hander(), [scout1, a1]);
  // En hand som ska bort kräver låset, och då skrivs inte heller den nya.
  await assert.rejects(
    medPlanbok(som('spelserver'), { spelare: [a2], bord: [oppet] }, (planbok) => planbok.syncHands(oppet, [scout1, a2])),
    UtanforLas,
  );
  assert.deepEqual(await hander(), [scout1, a1]);
});

test('spelarlåset ger varje spelare en gång, sorterade på id', async (t) => {
  const { admin, som } = await rigga(t);
  const spelare = await transaktion(som('spelserver'), (tx) => taSpelarlas(tx, [b1, a1, scout1, a1]));
  assert.deepEqual(spelare.map(({ id }) => id), [scout1, a1, b1]);
  assert.deepEqual(spelare[2], { id: b1, bolagId: ID.bolag.b, valuta: 'EUR', saldo: START, status: 'active', gen: '0' });
  assert.deepEqual(await transaktion(som('spelserver'), (tx) => taSpelarlas(tx, [])), []);
  assert.deepEqual(await hamtaSpelare(som('spelserver'), a1), spelare[1]);

  // Utan transaktion går det att läsa, utan krav på lås.
  await admin.query('INSERT INTO play.wallet_reservations (reservation_id, player_id, table_id, kind, amount_minor) VALUES ($1, $2, $3, $4, $5)', [
    'r1',
    a1,
    oppet,
    'stake',
    700,
  ]);
  const las = lasPlanbok(som('spelserver'));
  assert.deepEqual(await las.funds(a1), { available: START - 700, currency: 'SEK' });
  assert.equal(await las.available(a1), START - 700);
  assert.equal(await las.currency(b1), 'EUR');
  assert.equal(await las.gen(a1), '1');
  assert.deepEqual(await las.reservation('r1'), { playerId: a1, roomId: oppet, kind: 'stake', amount: 700, gen: '1' });
});
