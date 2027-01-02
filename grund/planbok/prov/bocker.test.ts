// Bokföringskontrollen: en riktig runda ger en tom lista, och fem avsiktliga fel hittas, ett per slag.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { transaktion, type Databaspool, type Las, type Roll } from '@scout/grund-databas';
import { ID, laggInRunda, NU } from '@scout/prov-fixtur';
import { type Bokforingsfel, kontrolleraBocker, kontrolleraNastaSpelare } from '../bocker.ts';
import { avraknad, medPlanbok, nyckel, rigga } from './hjalp.ts';

const { a1, scout1, b1 } = ID.spelare;
const BORD = ID.bord.oppet;
const AVTRYCK = 'a'.repeat(64);
const START = 100_000;

/** En rad direkt i ledgern, med saldot. saldoEfter anges bara när raden ska vara fel. Bordet är det öppna om inget annat sägs. */
const bokfor = (
  admin: Databaspool,
  rad: { slag: string; belopp: number; spelare?: string; runda?: string; bord?: string; saldoEfter?: number; vid?: Date },
): Promise<void> =>
  transaktion(admin, async (tx) => {
    const spelare = rad.spelare ?? a1;
    const { rows } = await tx.query<{ saldo: number }>(
      'UPDATE play.players SET balance_minor = balance_minor + $2 WHERE id = $1 RETURNING balance_minor AS saldo',
      [spelare, rad.belopp],
    );
    await tx.query(
      `INSERT INTO play.ledger (player_id, table_id, round_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint, at)
       SELECT id, $2, $3, $4, $5, $6, currency, $7, $8, coalesce($9::timestamptz, now()) FROM play.players WHERE id = $1`,
      [
        spelare,
        rad.bord ?? (rad.runda ? BORD : null),
        rad.runda ?? null,
        rad.slag,
        rad.belopp,
        rad.saldoEfter ?? rows[0]!.saldo,
        `prov:${randomUUID()}`,
        AVTRYCK,
        rad.vid?.toISOString() ?? null,
      ],
    );
  });

const nyRunda = async (admin: Databaspool, bord: string = BORD): Promise<string> => {
  const id = randomUUID();
  await laggInRunda(admin, { bord, id });
  return id;
};

const fel = (slag: Bokforingsfel['slag'], vantat: number, fanns: number, rundaId: string | null = null, spelarId = a1): Bokforingsfel => ({
  slag,
  spelarId,
  rundaId,
  vantat,
  fanns,
});

test('en hel runda med dubbling, delning och försäkring stämmer', async (t) => {
  const { admin, som } = await rigga(t);
  const spelserver = som('spelserver');
  assert.deepEqual(await kontrolleraBocker(admin), [], 'Startkrediterna är bokförda.');

  const rundaId = await nyRunda(admin);
  const val = { spelare: [a1, scout1], bord: [BORD] };
  await medPlanbok(spelserver, val, async (planbok) => {
    for (const p of [a1, scout1]) {
      await planbok.reserve(p, { reservationId: `${p}:insats`, roomId: BORD, kind: 'stake', amount: 1_000 });
      await planbok.consume(p, { reservationId: `${p}:insats`, key: nyckel(p, 'consume:stake'), rundaId });
    }
    await planbok.reserve(a1, { reservationId: 'forsakring', roomId: BORD, kind: 'insurance', amount: 500 });
  });
  // En runda som pågår är inget fel, inte heller med en reservation som inte är dragen.
  assert.deepEqual(await kontrolleraBocker(spelserver), []);

  await medPlanbok(spelserver, val, async (planbok) => {
    await planbok.consume(a1, { reservationId: 'forsakring', key: nyckel(a1, 'consume:insurance'), rundaId });
    await planbok.debit(a1, { amount: 1_000, kind: 'split', key: nyckel(a1, 'debit:split'), rundaId });
    await planbok.debit(a1, { amount: 1_000, kind: 'double', key: nyckel(a1, 'debit:double'), rundaId });
    const avrakning = { rundaId, bordId: BORD, spelId: ID.spel.oppet, spelbolagId: ID.bolag.a, vid: NU };
    await planbok.avrakna(a1, { ...avrakning, insats: 3_500, ater: 4_000, key: nyckel(a1, 'payout') });
    // Den andra spelaren förlorar allt och får ingen rad i ledgern.
    await planbok.avrakna(scout1, { ...avrakning, insats: 1_000, ater: 0, key: nyckel(scout1, 'payout') });
    await planbok.credit(a1, { amount: 5_000, kind: 'refill', key: nyckel(a1, 'refill') });
  });

  // Rundan finns verkligen i böckerna, med varje slag. Annars hade en tom lista inte sagt något.
  const { rows } = await admin.query(
    'SELECT kind, amount_minor AS belopp, balance_after_minor AS efter FROM play.ledger WHERE player_id = $1 ORDER BY id',
    [a1],
  );
  assert.deepEqual(rows, [
    { kind: 'start_credit', belopp: START, efter: START },
    { kind: 'stake', belopp: -1_000, efter: 99_000 },
    { kind: 'insurance', belopp: -500, efter: 98_500 },
    { kind: 'split', belopp: -1_000, efter: 97_500 },
    { kind: 'double', belopp: -1_000, efter: 96_500 },
    { kind: 'payout', belopp: 4_000, efter: 100_500 },
    { kind: 'refill', belopp: 5_000, efter: 105_500 },
  ]);
  for (const roll of ['spelserver', 'webb'] satisfies Roll[]) assert.deepEqual(await kontrolleraBocker(som(roll)), [], roll);
  assert.deepEqual(await kontrolleraBocker(spelserver, { spelarId: a1 }), []);
});

test('ett saldo som inte är summan av ledgern hittas', async (t) => {
  const { admin } = await rigga(t);
  await admin.query('UPDATE play.players SET balance_minor = balance_minor + 1 WHERE id = $1', [a1]);
  assert.deepEqual(await kontrolleraBocker(admin), [fel('saldo', START, START + 1)]);
  // Utan en enda rad i ledgern är summan noll, inte okänd.
  await admin.query('ALTER TABLE play.ledger DISABLE TRIGGER append_only');
  await admin.query('DELETE FROM play.ledger WHERE player_id = $1', [a1]);
  assert.deepEqual(await kontrolleraBocker(admin), [fel('saldo', 0, START + 1)]);
});

test('ett löpande saldo som inte stämmer hittas vid den första raden', async (t) => {
  const { admin } = await rigga(t);
  const rundaId = await nyRunda(admin);
  await bokfor(admin, { slag: 'refill', belopp: 100 });
  await bokfor(admin, { slag: 'stake', belopp: -600, runda: rundaId, saldoEfter: 99_400 });
  await bokfor(admin, { slag: 'refill', belopp: 50, saldoEfter: 1 });
  await bokfor(admin, { slag: 'refill', belopp: 50 });
  // Den andra spelarens rader ligger emellan och räknas för sig.
  await bokfor(admin, { slag: 'refill', belopp: 700, spelare: b1 });
  assert.deepEqual(await kontrolleraBocker(admin), [fel('lopande_saldo', 99_500, 99_400, rundaId)]);
});

test('en avräkning som inte stämmer med ledgern hittas, med en rad per belopp', async (t) => {
  const { admin } = await rigga(t);
  const avrakna = (rundaId: string, insats: number, ater: number): Promise<string> =>
    avraknad(admin, { bord: BORD, spelare: a1, insats, ater, vid: NU, rundaId });
  const runda = async (dragningar: readonly [slag: string, belopp: number][]): Promise<string> => {
    const rundaId = await nyRunda(admin);
    for (const [slag, belopp] of dragningar) await bokfor(admin, { slag, belopp, runda: rundaId });
    return rundaId;
  };

  const ratt = await runda([['stake', -1_000], ['double', -1_000], ['payout', 4_000]]);
  await avrakna(ratt, 2_000, 4_000);
  assert.deepEqual(await kontrolleraBocker(admin), []);

  // Dubblingen glömdes bort i avräkningen.
  const insatsen = await runda([['stake', -1_000], ['double', -1_000]]);
  await avrakna(insatsen, 1_000, 0);
  const forsta = fel('avrakning', 2_000, 1_000, insatsen);
  assert.deepEqual(await kontrolleraBocker(admin), [forsta]);

  // Varken insats eller utbetalning är bokförd. Insatsen kommer först.
  const inget = await runda([]);
  await avrakna(inget, 700, 300);
  const hittade = await kontrolleraBocker(admin);
  assert.deepEqual(hittade.filter((rad) => rad.rundaId === inget), [fel('avrakning', 0, 700, inget), fel('avrakning', 0, 300, inget)]);
  assert.deepEqual(hittade.filter((rad) => rad.rundaId !== inget), [forsta]);
});

test('en utbetalning utan avräkning hittas', async (t) => {
  const { admin } = await rigga(t);
  const rundaId = await nyRunda(admin);
  await bokfor(admin, { slag: 'stake', belopp: -1_000, runda: rundaId });
  assert.deepEqual(await kontrolleraBocker(admin), [], 'En dragen insats utan avräkning är en runda som pågår.');
  await bokfor(admin, { slag: 'payout', belopp: 2_000, runda: rundaId });
  assert.deepEqual(await kontrolleraBocker(admin), [fel('utbetalning_utan_avrakning', 0, 2_000, rundaId)]);

  // En annan spelares avräkning i samma runda räknas inte.
  await avraknad(admin, { bord: BORD, spelare: scout1, insats: 0, ater: 0, vid: NU, rundaId });
  assert.deepEqual(await kontrolleraBocker(admin), [fel('utbetalning_utan_avrakning', 0, 2_000, rundaId)]);
  // En utbetalning som inte pekar på någon runda går aldrig att avräkna.
  await bokfor(admin, { slag: 'payout', belopp: 300, spelare: b1 });
  assert.deepEqual(await kontrolleraBocker(admin, { spelarId: b1 }), [fel('utbetalning_utan_avrakning', 0, 300, null, b1)]);
});

test('en dragen insats hittas när en annan i rundan är avräknad men inte den här spelaren', async (t) => {
  const { admin, som } = await rigga(t);
  const spelserver = som('spelserver');
  const rundaId = await nyRunda(admin);
  const val = { spelare: [a1, scout1], bord: [BORD] };
  const avrakning = { rundaId, bordId: BORD, spelId: ID.spel.oppet, spelbolagId: ID.bolag.a, insats: 10_000, ater: 0, vid: NU };
  await medPlanbok(spelserver, val, async (planbok) => {
    for (const p of [a1, scout1]) {
      await planbok.reserve(p, { reservationId: `${p}:insats`, roomId: BORD, kind: 'stake', amount: 10_000 });
      await planbok.consume(p, { reservationId: `${p}:insats`, key: nyckel(p, 'consume:stake'), rundaId });
    }
    await planbok.syncHands(BORD, [a1, scout1]);
  });
  assert.deepEqual(await kontrolleraBocker(spelserver), [], 'Rundan pågår.');

  await medPlanbok(spelserver, val, async (planbok) => {
    await planbok.avrakna(a1, { ...avrakning, key: nyckel(a1, 'payout') });
    await planbok.syncHands(BORD, []);
  });
  const glomd = [fel('insats_utan_avrakning', 0, 10_000, rundaId, scout1)];
  // Driftkontrollen körs av spelservern. Webben har samma läsrätt men anropar den aldrig.
  for (const roll of ['spelserver', 'webb'] satisfies Roll[]) assert.deepEqual(await kontrolleraBocker(som(roll)), glomd, roll);
  assert.deepEqual(await kontrolleraBocker(spelserver, { spelarId: scout1 }), glomd);
  assert.deepEqual(await kontrolleraBocker(spelserver, { spelarId: a1 }), []);

  await medPlanbok(spelserver, val, (planbok) => planbok.avrakna(scout1, { ...avrakning, key: nyckel(scout1, 'payout') }));
  assert.deepEqual(await kontrolleraBocker(spelserver), []);
});

test('en ensam spelares insats hittas när bordet drar i nästa runda, och inte förr', async (t) => {
  const { admin } = await rigga(t);
  const glomd = await nyRunda(admin);
  await bokfor(admin, { slag: 'stake', belopp: -1_000, runda: glomd });
  await bokfor(admin, { slag: 'double', belopp: -1_000, runda: glomd });
  // En påfyllning vid bordet och en runda vid ett annat bord säger inget om rundan.
  await bokfor(admin, { slag: 'refill', belopp: 100, bord: BORD });
  const annatBord = await nyRunda(admin, ID.bord.bOppet);
  await bokfor(admin, { slag: 'stake', belopp: -300, spelare: b1, runda: annatBord, bord: ID.bord.bOppet });
  assert.deepEqual(await kontrolleraBocker(admin), [], 'Båda rundorna pågår.');

  // Nästa runda dras av en annan spelare. Den syns också när bara den första prövas.
  const nasta = await nyRunda(admin);
  await bokfor(admin, { slag: 'stake', belopp: -500, spelare: scout1, runda: nasta });
  const vantat = [fel('insats_utan_avrakning', 0, 2_000, glomd)];
  assert.deepEqual(await kontrolleraBocker(admin), vantat);
  assert.deepEqual(await kontrolleraBocker(admin, { spelarId: a1 }), vantat);
  assert.deepEqual(await kontrolleraBocker(admin, { spelarId: scout1 }), [], 'Bordets senaste runda pågår.');
});

test('en insats som är ett dygn gammal eller saknar runda hittas alltid', async (t) => {
  const { admin } = await rigga(t);
  const sedan = (minuter: number): Date => new Date(Date.now() - minuter * 60_000);
  const dygn = 24 * 60;
  const ung = await nyRunda(admin);
  await bokfor(admin, { slag: 'stake', belopp: -1_000, runda: ung, vid: sedan(dygn - 5) });
  assert.deepEqual(await kontrolleraBocker(admin), []);
  const gammal = await nyRunda(admin, ID.bord.bOppet);
  await bokfor(admin, { slag: 'stake', belopp: -700, spelare: b1, runda: gammal, bord: ID.bord.bOppet, vid: sedan(dygn + 5) });
  assert.deepEqual(await kontrolleraBocker(admin), [fel('insats_utan_avrakning', 0, 700, gammal, b1)]);
  // En dragning som inte pekar på någon runda går aldrig att avräkna.
  await bokfor(admin, { slag: 'stake', belopp: -300, spelare: scout1 });
  assert.deepEqual(await kontrolleraBocker(admin, { spelarId: scout1 }), [fel('insats_utan_avrakning', 0, 300, null, scout1)]);
});

test('med en spelare prövas bara den spelaren, och utan prövas alla', async (t) => {
  const { admin } = await rigga(t);
  await admin.query('UPDATE play.players SET balance_minor = balance_minor - 5 WHERE id = ANY ($1::uuid[])', [[a1, b1]]);
  for (const [spelare, bord] of [[a1, BORD], [b1, ID.bord.bOppet]] as const) {
    await bokfor(admin, { slag: 'refill', belopp: 10, spelare, saldoEfter: START + 10 });
    await avraknad(admin, { bord, spelare, insats: 0, ater: 40, vid: NU });
  }
  const alla = await kontrolleraBocker(admin);
  assert.deepEqual(alla.map((rad) => [rad.spelarId, rad.slag]), [
    [a1, 'saldo'], [a1, 'avrakning'],
    [b1, 'saldo'], [b1, 'avrakning'],
  ]);
  for (const spelarId of [a1, b1]) {
    assert.deepEqual(await kontrolleraBocker(admin, { spelarId }), alla.filter((rad) => rad.spelarId === spelarId));
  }
  assert.deepEqual(await kontrolleraBocker(admin, { spelarId: scout1 }), []);
});

/** Går genom alla, som driftkontrollen gör. */
async function enITaget(las: Las): Promise<{ provade: string[]; fel: Bokforingsfel[] }> {
  const provade: string[] = [];
  const fel: Bokforingsfel[] = [];
  for (let efter: string | null = null; ;) {
    const svar = await kontrolleraNastaSpelare(las, efter);
    if (svar === null) return { provade, fel };
    provade.push((efter = svar.spelarId));
    fel.push(...svar.fel);
  }
}

test('en spelare i taget når alla spelare en gång och hittar samma fel som alla på en gång', async (t) => {
  const { admin, som } = await rigga(t);
  const glomd = await nyRunda(admin);
  await bokfor(admin, { slag: 'stake', belopp: -1_000, runda: glomd });
  await bokfor(admin, { slag: 'stake', belopp: -500, spelare: scout1, runda: await nyRunda(admin) });
  await admin.query('UPDATE play.players SET balance_minor = balance_minor + 3 WHERE id = $1', [b1]);
  const alla = await kontrolleraBocker(admin);
  assert.deepEqual(alla.map(({ slag }) => slag).sort(), ['insats_utan_avrakning', 'saldo']);

  const { provade, fel: hittade } = await enITaget(som('spelserver'));
  const { rows } = await admin.query<{ id: string }>('SELECT id FROM play.players ORDER BY id');
  assert.deepEqual(provade, rows.map(({ id }) => id));
  assert.deepEqual(hittade, alla);
});

test('en spelares kontroll läser inte de andras rader, hur många de än är', async (t) => {
  const { admin } = await rigga(t);
  const ANDRAS = 5_000;
  // En runda som pågår, så att också frågan om bordets senaste insats ställs. Bordet står sedan stilla.
  await bokfor(admin, { slag: 'stake', belopp: -1_000, runda: await nyRunda(admin) });
  // De andras rader kommer efter insatsen, vid ett annat bord. Den som söker bordets senaste insats bakifrån i hela
  // ledgern läser då alla. Också de är insatser i en runda som pågår, så att inget av dem är ett fel.
  await admin.query(
    `INSERT INTO play.ledger (player_id, table_id, round_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint)
     SELECT p.id, $2, $3, 'stake', -1, p.balance_minor - n, p.currency, 'prov:' || n, $4
     FROM play.players p, generate_series(1, $5::int) n WHERE p.id = $1 ORDER BY n`,
    [b1, ID.bord.bOppet, await nyRunda(admin, ID.bord.bOppet), AVTRYCK, ANDRAS],
  );
  await admin.query('UPDATE play.players SET balance_minor = balance_minor - $2 WHERE id = $1', [b1, ANDRAS]);
  await admin.query('ANALYZE play.ledger');

  const lasta = (spelarId: string): Promise<number> => transaktion(admin, async (tx) => {
    const raknade = async (): Promise<number> => (await tx.query<{ antal: number }>(
      `SELECT (coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0))::int AS antal FROM pg_stat_xact_user_tables
       WHERE schemaname = 'play' AND relname = 'ledger'`,
    )).rows[0]!.antal;
    const fore = await raknade();
    assert.deepEqual(await kontrolleraBocker(tx, { spelarId }), []);
    return (await raknade()) - fore;
  }, { lage: 'las' });
  assert.ok((await lasta(b1)) >= ANDRAS, 'mätningen ser rader som läses');
  const antal = await lasta(a1);
  assert.ok(antal > 0 && antal < 100, `${antal} rader lästes`);
});
