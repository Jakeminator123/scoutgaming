// Tjänstens roll vid start, mot riktig PostgreSQL med riktiga inloggningar.
import assert from 'node:assert/strict';
import test from 'node:test';
import { nyProvdatabas } from '@scout/prov-databas';
import { databasensNamn, databasensTid, kravRoll } from '../rollkrav.ts';

const NEKAD = { name: 'Lagringsfel', kod: 'fel_roll', status: 503, message: 'Tjänsten ska vara inloggad som rollen dealerworker.' };

test('rätt inloggning godtas, och varje annan roll nekas', async (t) => {
  const db = await nyProvdatabas(t);
  await kravRoll(db.som('dealerworker'), 'dealerworker');
  await kravRoll(db.som('studio'), 'studio');
  for (const roll of ['studio', 'migrator', 'spelserver', 'webb', 'lasning'] as const) {
    await assert.rejects(kravRoll(db.som(roll), 'dealerworker'), NEKAD, roll);
  }
  await assert.rejects(kravRoll(db.admin, 'dealerworker'), NEKAD, 'superanvändaren');
});

test('en roll som är bytt med SET ROLE nekas, åt båda hållen', async (t) => {
  const db = await nyProvdatabas(t);
  const klient = await db.admin.connect();
  try {
    // Rättigheterna är dealerworkerns, men inloggningen kan gå tillbaka till sina egna.
    await klient.query('SET ROLE dealerworker');
    assert.deepEqual((await klient.query('SELECT current_user::text AS nu')).rows, [{ nu: 'dealerworker' }]);
    await assert.rejects(kravRoll(klient, 'dealerworker'), NEKAD);
    // Inloggningen är dealerworkerns, men rättigheterna är någon annans.
    await klient.query('RESET ROLE; SET SESSION AUTHORIZATION dealerworker');
    await kravRoll(klient, 'dealerworker');
    await klient.query('RESET SESSION AUTHORIZATION; GRANT studio TO dealerworker; SET SESSION AUTHORIZATION dealerworker; SET ROLE studio');
    await assert.rejects(kravRoll(klient, 'dealerworker'), NEKAD);
  } finally {
    // Rollerna delas av hela klustret, så medlemskapet får inte bli kvar.
    await klient.query('RESET SESSION AUTHORIZATION; RESET ROLE; REVOKE studio FROM dealerworker');
    klient.release(true);
  }
});

test('databasens namn är det som databasen själv svarar', async (t) => {
  const db = await nyProvdatabas(t);
  assert.equal(await databasensNamn(db.som('studio')), db.namn);
});

test('databasens tid är klockan just nu, också inne i en transaktion', async (t) => {
  const klient = await (await nyProvdatabas(t)).som('dealerworker').connect();
  try {
    await klient.query('BEGIN');
    const forst = await databasensTid(klient);
    await klient.query('SELECT pg_sleep(0.05)');
    const sedan = await databasensTid(klient);
    assert.ok(forst instanceof Date);
    assert.ok(sedan.getTime() - forst.getTime() >= 40, 'klockan stod still i transaktionen');
    // Provdatabasen kör på samma dator.
    assert.ok(Math.abs(sedan.getTime() - Date.now()) < 60_000);
    await klient.query('ROLLBACK');
  } finally {
    klient.release();
  }
});
