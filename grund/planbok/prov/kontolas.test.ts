// Samma administratör spärrar en spelare och byter spelarens lösenord, eller loggar ut, från två anslutningar. Ingen av
// dem får låsa fast den andra.
//
// Skyddet är ordningen: aktörens konto låses delat, och målkontot låses sist och ensamt, aldrig sorterade på id.
// Visa att provet faller: låt play.set_player_status låsa båda kontona ensamt i id-ordning.
//
// Aktören läses om före spärren. Då är kontots lås taget före kontots rad, som i utloggningen.
// Visa att provet faller: flytta sattSpelarstatus till före last.resolve() och lasOmAktor till efter den, i det andra provet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { lasOmAktor, loggaUt, oppen, sattSpelarlosenord, skapaApp } from '@scout/grund-konton';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { sattSpelarstatus, skapaSpelare } from '../konto.ts';

/** Lägre än administratörens id. Fixturens spelare har högre. */
const LAGRE = '00000000-0000-4000-8000-000000000011';

async function tillsVantar(admin: Databaspool, antal: number): Promise<void> {
  for (const slut = Date.now() + 20_000; Date.now() < slut;) {
    const { rows } = await admin.query<{ antal: number }>(
      "SELECT count(*) AS antal FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
    );
    if (rows[0]!.antal >= antal) return;
  }
  throw new Error(`Det blev aldrig ${antal} som väntade.`);
}

test('att spärra en spelare och byta spelarens lösenord samtidigt blir klart i båda ordningarna, vilket id som än är lägst', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const [ena, andra] = [db.som('webb'), db.som('webb')];
  const { aktor } = await provaktor(db, 'scout', { vy: 'chef' });
  assert.ok(aktor.slag === 'scout');
  assert.ok(LAGRE < aktor.kontoId && aktor.kontoId < ID.spelare.a1);
  await transaktion(ena, (tx) => skapaSpelare(tx, {
    spelarId: LAGRE, bolagId: ID.bolag.a, namnnyckel: 'spelare-lagre', epost: null, visningsnamn: 'Spelare lägre', sprak: 'sv',
    losenord: { salt: 'ab'.repeat(16), hash: 'cd'.repeat(64) }, aktorId: aktor.kontoId,
  }));

  let nr = 0;
  type Gor = (pool: Databaspool, spelarId: string) => Promise<void>;
  // Som ytans rutt: aktören läses om, och sedan ändringen i samma transaktion.
  const sparra: Gor = (pool, spelarId) => transaktion(pool, async (tx) => {
    await lasOmAktor(tx, aktor);
    await sattSpelarstatus(tx, { spelarId, status: 'blocked', aktorId: aktor.kontoId, skal: 'Provet' });
  });
  const byt: Gor = (pool, spelarId) => transaktion(pool, (tx) =>
    sattSpelarlosenord(tx, aktor, { kontoId: spelarId, losenord: `ett nytt provord ${++nr}`, skal: 'Provet' }, async () => {}));
  const konto = async (spelarId: string): Promise<{ status: string; hash: string }> => (await db.admin.query<{ status: string; hash: string }>(
    'SELECT status, password_hash AS hash FROM identity.accounts WHERE id = $1', [spelarId],
  )).rows[0]!;

  for (const spelarId of [LAGRE, ID.spelare.a1]) {
    for (const [om, forst, sedan] of [['spärren först', sparra, byt], ['lösenordet först', byt, sparra]] as const) {
      await transaktion(ena, (tx) => sattSpelarstatus(tx, { spelarId, status: 'active', aktorId: aktor.kontoId, skal: 'Provet' }));
      const fore = await konto(spelarId);
      // Spelarens konto hålls låst tills båda har tagit sina första lås och väntar. Sedan släpps de fram, den första först.
      const sparr = await db.admin.connect();
      await sparr.query('BEGIN');
      await sparr.query('SELECT 1 FROM identity.accounts WHERE id = $1 FOR UPDATE', [spelarId]);
      const bada = Promise.allSettled([forst(ena, spelarId), tillsVantar(db.admin, 1).then(() => sedan(andra, spelarId))]);
      await tillsVantar(db.admin, 2).finally(async () => { await sparr.query('COMMIT'); sparr.release(); });
      assert.deepEqual((await bada).map(({ status }) => status), ['fulfilled', 'fulfilled'], `${om}, ${spelarId}`);
      const efter = await konto(spelarId);
      assert.equal(efter.status, 'blocked', om);
      assert.notEqual(efter.hash, fore.hash, om);
    }
  }
});

test('administratören loggar ut medan samma konto spärrar en spelare: spärren går klart, och sedan utloggningen', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const [ena, andra] = [db.som('webb'), db.som('webb')];
  const { aktor, huvuden } = await provaktor(db, 'scout', { vy: 'chef' });
  const ursprung = 'https://prov.example';
  const app = skapaApp({
    ursprung, pool: async () => andra, mejl: null, lankvag: '/valj-losenord', sidor: [{ vag: '/valj-losenord', sok: ['t'] }],
    klientadress: () => '203.0.113.4', logg: () => {},
  });
  const loggaUtRutt = oppen(app, { slag: 'skriv' }, ({ begaran }) => loggaUt(app, { yta: 'scout', begaran }));
  huvuden.set('origin', ursprung);
  const spelarId = ID.spelare.a1;

  const [last, iKo] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const sparr = transaktion(ena, async (tx) => {
    await lasOmAktor(tx, aktor);
    last.resolve();
    await iKo.promise;
    await sattSpelarstatus(tx, { spelarId, status: 'blocked', aktorId: aktor.kontoId, skal: 'Provet' });
  });
  await last.promise;
  const ut = loggaUtRutt(new Request(`${ursprung}/api/prov`, { method: 'POST', headers: huvuden }), { params: Promise.resolve({}) });
  // Spärren fortsätter först när utloggningen står i kö.
  await tillsVantar(db.admin, 1).finally(iKo.resolve);
  await sparr;
  assert.equal((await ut).status, 200);
  const { rows } = await db.admin.query(
    `SELECT (SELECT status FROM play.players WHERE id = $1) AS spelaren,
            (SELECT count(*)::int FROM identity.sessions WHERE account_id = $2) AS sessioner`, [spelarId, aktor.kontoId]);
  assert.deepEqual(rows, [{ spelaren: 'blocked', sessioner: 0 }]);
});
