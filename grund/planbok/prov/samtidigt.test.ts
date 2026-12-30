// Plånboken med flera anslutningar mot riktig PostgreSQL. Varje kapplöpning är styrd: den första transaktionen står
// öppen tills den andra syns i databasens kö. Annars kan ett prov bli grönt utan att något lås har provats.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Svar, transaktion } from '@scout/grund-databas';
import { ID, laggInRunda } from '@scout/prov-fixtur';
import { kontrolleraBocker } from '../bocker.ts';
import { WalletDenied } from '../fel.ts';
import { sattSpelarstatus, SpelarkontoFel } from '../konto.ts';
import { lasPlanbok } from '../planbok.ts';
import { taSpelarlas } from '../spelare.ts';
import type { Planbok, Spelarstatus } from '../typer.ts';
import { bokslut, medPlanbok, nyckel, riggaRiktig, UtanforLas } from './hjalp.ts';

const { a1, scout1 } = ID.spelare;
const { oppet, pausat } = ID.bord;
const nekas = (constraint: string): { code: string; constraint: string } => ({ code: '23514', constraint });
const nekad = (reason: WalletDenied['reason']) => (fel: unknown): boolean => fel instanceof WalletDenied && fel.reason === reason;

const reservera = (planbok: Planbok, bord: string, amount: number): Promise<void> =>
  planbok.reserve(a1, { reservationId: `insats:${bord}`, roomId: bord, kind: 'stake', amount });

/**
 * Kör under medan en transaktion står öppen med sina lås. starta anropar stanna när arbetet är gjort. slapp sparar
 * transaktionen och ger dess svar. Den släpps alltid, också när under faller.
 */
async function medanOppen<T>(
  starta: (stanna: () => Promise<void>) => Promise<T>,
  under: (slapp: () => Promise<T>) => Promise<void>,
): Promise<void> {
  const star = Promise.withResolvers<void>();
  const slappt = Promise.withResolvers<void>();
  const klar = starta(() => {
    star.resolve();
    return slappt.promise;
  });
  await Promise.race([star.promise, klar]);
  try {
    await under(() => {
      slappt.resolve();
      return klar;
    });
  } finally {
    slappt.resolve();
    await klar;
  }
}

/** Väntar tills så många anslutningar står i kö bakom någon annans lås. */
async function vantaPaKo(admin: Databaspool, antal: number): Promise<void> {
  for (let forsok = 0; ; forsok++) {
    const { rows } = await admin.query<{ antal: number }>(
      'SELECT count(*) AS antal FROM pg_stat_activity WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0',
    );
    if (rows[0]!.antal === antal) return;
    assert.ok(forsok < 150, `${rows[0]!.antal} av ${antal} anslutningar väntar på ett lås.`);
    await vanta(25);
  }
}

test('två bord kan inte reservera samma pengar', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  const [forst, sedan] = [som('spelserver'), som('spelserver')];
  await medanOppen(
    (stanna) =>
      medPlanbok(forst, { spelare: [a1], bord: [oppet] }, async (planbok) => {
        await reservera(planbok, oppet, 60_000);
        await stanna();
      }),
    async (slapp) => {
      const andra = assert.rejects(
        medPlanbok(sedan, { spelare: [a1], bord: [pausat] }, (planbok) => reservera(planbok, pausat, 60_000)),
        nekad('insufficient available'),
      );
      await vantaPaKo(admin, 1);
      await slapp();
      await andra;
    },
  );
  assert.equal(await lasPlanbok(sedan).available(a1), 40_000);
  const { rows } = await admin.query('SELECT reservation_id, amount_minor FROM play.wallet_reservations');
  assert.deepEqual(rows, [{ reservation_id: `insats:${oppet}`, amount_minor: 60_000 }]);
  // Det som är kvar går att reservera vid det andra bordet.
  await medPlanbok(sedan, { spelare: [a1], bord: [pausat] }, (planbok) => reservera(planbok, pausat, 40_000));
  assert.equal(await lasPlanbok(forst).available(a1), 0);
});

test('den som skriver saldot utanför plånboken kan inte ta reserverade pengar, och ledgerraden följer inte med', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  await medPlanbok(som('spelserver'), { spelare: [a1], bord: [oppet] }, (planbok) => reservera(planbok, oppet, 60_000));
  const fore = await bokslut(admin);
  await assert.rejects(
    transaktion(som('spelserver'), async (tx) => {
      await tx.query(
        `INSERT INTO play.ledger (player_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint)
         SELECT id, 'stake', -50000, balance_minor - 50000, currency, 'prov:utanfor', $2 FROM play.players WHERE id = $1`,
        [a1, 'a'.repeat(64)],
      );
      await tx.query('UPDATE play.players SET balance_minor = balance_minor - 50000 WHERE id = $1', [a1]);
    }),
    nekas('wallet_balance_guard'),
  );
  const andra = (sats: string): Promise<Svar> => admin.query(`UPDATE play.players SET ${sats} WHERE id = $1`, [a1]);
  await assert.rejects(andra("currency = 'EUR'"), nekas('player_identity_guard'));
  await assert.rejects(andra("status = 'closed'"), nekas('wallet_account_guard'));
  assert.deepEqual(await bokslut(admin), fore);
});

test('en dragen insats i en öppen hand stoppar stängning, och en hand utan låst spelare ändras inte', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  const spelserver = som('spelserver');
  const rundaId = randomUUID();
  await laggInRunda(admin, { bord: oppet, id: rundaId });
  await medPlanbok(spelserver, { spelare: [a1], bord: [oppet] }, async (planbok) => {
    await reservera(planbok, oppet, 40_000);
    await planbok.consume(a1, { reservationId: `insats:${oppet}`, key: nyckel(a1, 'consume:stake'), rundaId });
    await planbok.syncHands(oppet, [a1]);
  });
  const fore = await bokslut(admin);
  assert.deepEqual([fore.wallet_reservations, fore.wallet_hands], [[], [{ table_id: oppet, player_id: a1 }]]);

  const andra = (sats: string): Promise<Svar> => admin.query(`UPDATE play.players SET ${sats} WHERE id = $1`, [a1]);
  await assert.rejects(andra("status = 'closed'"), nekas('wallet_account_guard'));
  const tomHanden = (spelare: readonly string[]): Promise<void> =>
    medPlanbok(spelserver, { spelare, bord: [oppet] }, (planbok) => planbok.syncHands(oppet, []));
  await assert.rejects(tomHanden([]), UtanforLas);
  assert.deepEqual(await bokslut(admin), fore);

  await tomHanden([a1]);
  await assert.rejects(andra("currency = 'EUR', status = 'closed'"), nekas('player_identity_guard'), 'Valutan är fast.');
  assert.equal((await andra("status = 'closed'")).rowCount, 1);
  assert.deepEqual(await kontrolleraBocker(admin), [], 'Rundan är bordets senaste och räknas som pågående.');
});

test('blockering och reservation samtidigt: den som kom först gäller, i båda ordningarna', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  const [spelserver, webb] = [som('spelserver'), som('webb')];
  const satt = (status: Spelarstatus, stanna = async (): Promise<void> => {}): Promise<boolean> =>
    transaktion(webb, async (tx) => {
      const { andrad } = await sattSpelarstatus(tx, { spelarId: a1, status, aktorId: ID.konton.scout, skal: null });
      await stanna();
      return andrad;
    });
  const lagg = (bord: string, stanna = async (): Promise<void> => {}): Promise<void> =>
    medPlanbok(spelserver, { spelare: [a1], bord: [bord] }, async (planbok) => {
      await reservera(planbok, bord, 1_000);
      await stanna();
    });
  const reservationer = async (): Promise<unknown[]> =>
    (await admin.query<{ id: string }>('SELECT reservation_id AS id FROM play.wallet_reservations ORDER BY 1')).rows.map((rad) => rad.id);

  // Reservationen först: stängningen väntar och ser den sedan.
  await medanOppen((stanna) => lagg(oppet, stanna), async (slapp) => {
    const stangning = assert.rejects(satt('closed'), (fel) => fel instanceof SpelarkontoFel && fel.kod === 'pagaende_spel');
    await vantaPaKo(admin, 1);
    await slapp();
    await stangning;
  });
  // Blockeringen går igenom, och det som redan är lagt ligger kvar.
  await medanOppen((stanna) => lagg(pausat, stanna), async (slapp) => {
    const blockering = satt('blocked');
    await vantaPaKo(admin, 1);
    await slapp();
    assert.equal(await blockering, true);
  });
  assert.deepEqual(await reservationer(), [`insats:${oppet}`, `insats:${pausat}`]);

  // Blockeringen först: reservationen väntar och nekas av det nya läget.
  await medPlanbok(spelserver, { spelare: [a1], bord: [oppet, pausat] }, async (planbok) => {
    for (const bord of [oppet, pausat]) await planbok.release(a1, { reservationId: `insats:${bord}` });
  });
  await satt('active');
  await medanOppen((stanna) => satt('blocked', stanna), async (slapp) => {
    const reservation = assert.rejects(lagg(oppet), nekad('player account is inactive'));
    await vantaPaKo(admin, 1);
    await slapp();
    await reservation;
  });
  assert.deepEqual(await reservationer(), []);
});

test('två transaktioner som ber om samma spelare i omvänd ordning låser inte varandra', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  const [lag, hog] = [scout1, a1].sort() as [string, string];
  // Den lägsta raden flyttas sist på disken, och frågan får inte använda något index. Utan ORDER BY hade den högsta då
  // låsts först.
  await admin.query('UPDATE play.players SET wallet_gen = wallet_gen + 1 WHERE id = $1', [lag]);
  const { rows } = await admin.query<{ id: string }>('SELECT id FROM play.players WHERE id = ANY ($1::uuid[]) ORDER BY ctid', [[lag, hog]]);
  assert.deepEqual(rows.map((rad) => rad.id), [hog, lag]);

  const las = (pool: Databaspool, ider: string[]): Promise<string[]> =>
    transaktion(pool, async (tx) => {
      await tx.query("SELECT set_config('enable_indexscan', 'off', true), set_config('enable_bitmapscan', 'off', true)");
      return (await taSpelarlas(tx, ider)).map((spelare) => spelare.id);
    });
  await medanOppen(
    (stanna) =>
      transaktion(admin, async (tx) => {
        await tx.query('SELECT FROM play.players WHERE id = $1 FOR NO KEY UPDATE', [lag]);
        await stanna();
      }),
    async (slapp) => {
      const forst = las(som('spelserver'), [lag, hog]);
      await vantaPaKo(admin, 1);
      const sedan = las(som('spelserver'), [hog, lag]);
      await vantaPaKo(admin, 2);
      // Båda väntar på den lägsta och ingen håller den högsta. Annars hade de väntat på varandra.
      await admin.query('SELECT FROM play.players WHERE id = $1 FOR NO KEY UPDATE NOWAIT', [hog]);
      await slapp();
      assert.deepEqual(await Promise.all([forst, sedan]), [[lag, hog], [lag, hog]]);
    },
  );
});

test('en ny rad som pekar på en låst spelare väntar inte', async (t) => {
  const { som } = await riggaRiktig(t);
  const [haller, skriver] = [som('spelserver'), som('spelserver')];
  const narvaro = (bord: string): Promise<Svar> =>
    transaktion(
      skriver,
      (tx) => tx.query('INSERT INTO play.table_presence (table_id, player_id, seen_at) VALUES ($1, $2, now())', [bord, a1]),
      { granser: { satsMs: 5_000, lasMs: 300 } },
    );
  await medanOppen(
    (stanna) => medPlanbok(haller, { spelare: [a1], bord: [oppet] }, stanna),
    async () => assert.equal((await narvaro(oppet)).rowCount, 1),
  );
  // Med ett hårdare lås på samma rad hade den väntat. Då mäter provet rätt sak.
  await medanOppen(
    (stanna) =>
      transaktion(haller, async (tx) => {
        await tx.query('SELECT FROM play.players WHERE id = $1 FOR UPDATE', [a1]);
        await stanna();
      }),
    () => assert.rejects(narvaro(pausat), { code: '55P03' }),
  );
});
