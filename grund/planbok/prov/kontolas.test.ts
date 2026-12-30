// Samma administratör spärrar en spelare och byter spelarens lösenord från två anslutningar. Ingen av dem får låsa fast den andra.
//
// Skyddet är ordningen: aktörens konto låses delat, och målkontot låses sist och ensamt, aldrig sorterade på id.
// Visa att provet faller: låt play.set_player_status låsa båda kontona ensamt i id-ordning.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { lasOmAktor, sattSpelarlosenord } from '@scout/grund-konton';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { sattSpelarstatus, skapaSpelare } from '../konto.ts';

/** Lägre än administratörens id. Fixturens spelare har högre. */
const LAGRE = '00000000-0000-4000-8000-000000000011';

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
  // Som ytans rutt: ändringen, och aktören läses om i samma transaktion.
  const sparra: Gor = (pool, spelarId) => transaktion(pool, async (tx) => {
    await sattSpelarstatus(tx, { spelarId, status: 'blocked', aktorId: aktor.kontoId, skal: 'Provet' });
    await lasOmAktor(tx, aktor);
  });
  const byt: Gor = (pool, spelarId) => transaktion(pool, (tx) =>
    sattSpelarlosenord(tx, aktor, { kontoId: spelarId, losenord: `ett nytt provord ${++nr}`, skal: 'Provet' }, async () => {}));
  const konto = async (spelarId: string): Promise<{ status: string; hash: string }> => (await db.admin.query<{ status: string; hash: string }>(
    'SELECT status, password_hash AS hash FROM identity.accounts WHERE id = $1', [spelarId],
  )).rows[0]!;
  const tillsVantar = async (antal: number): Promise<void> => {
    for (const slut = Date.now() + 20_000; Date.now() < slut;) {
      const { rows } = await db.admin.query<{ antal: number }>(
        "SELECT count(*) AS antal FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
      );
      if (rows[0]!.antal >= antal) return;
    }
    throw new Error(`Det blev aldrig ${antal} som väntade.`);
  };

  for (const spelarId of [LAGRE, ID.spelare.a1]) {
    for (const [om, forst, sedan] of [['spärren först', sparra, byt], ['lösenordet först', byt, sparra]] as const) {
      await transaktion(ena, (tx) => sattSpelarstatus(tx, { spelarId, status: 'active', aktorId: aktor.kontoId, skal: 'Provet' }));
      const fore = await konto(spelarId);
      // Spelarens konto hålls låst tills båda har tagit sina första lås och väntar. Sedan släpps de fram, den första först.
      const sparr = await db.admin.connect();
      await sparr.query('BEGIN');
      await sparr.query('SELECT 1 FROM identity.accounts WHERE id = $1 FOR UPDATE', [spelarId]);
      const bada = Promise.allSettled([forst(ena, spelarId), tillsVantar(1).then(() => sedan(andra, spelarId))]);
      await tillsVantar(2).finally(async () => { await sparr.query('COMMIT'); sparr.release(); });
      assert.deepEqual((await bada).map(({ status }) => status), ['fulfilled', 'fulfilled'], `${om}, ${spelarId}`);
      const efter = await konto(spelarId);
      assert.equal(efter.status, 'blocked', om);
      assert.notEqual(efter.hash, fore.hash, om);
    }
  }
});
