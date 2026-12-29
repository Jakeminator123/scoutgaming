import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as steg } from 'node:timers/promises';
import { nyProvdatabas } from '@scout/prov-databas';
import { skapaPooltryck } from '../pooltryck.ts';
import type { Databaspool } from '../typer.ts';

test('fönstret ger flest frågor som väntade på en anslutning, inte de som en ledig klient tar direkt', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const pool = db.som('spelserver', { max: 2 });
  const vakt = await db.som('migrator', { max: 1 }).connect();
  const tryck = skapaPooltryck(pool);

  // Varje fråga väntar på låset tills provet släpper det, så båda anslutningarna är upptagna.
  await vakt.query('SELECT pg_advisory_lock(1)');
  const stang = tryck.oppna();
  const fragor = Array.from({ length: 5 }, () => pool.query('SELECT pg_advisory_xact_lock_shared(1)'));
  for (let i = 0; i < 5; i += 1) await steg();
  assert.equal(pool.waitingCount, 3);
  await vakt.query('SELECT pg_advisory_unlock(1)');
  vakt.release();
  await Promise.all(fragor);
  assert.equal(stang(), 3);

  // Lediga klienter: drivrutinen köar frågan och tar den i nästa steg. Det är ingen väntan.
  const andra = tryck.oppna();
  const snabba = [pool.query('SELECT 1'), pool.query('SELECT 1')];
  assert.equal(pool.waitingCount, 2, 'köade till nästa steg');
  await Promise.all(snabba);
  await steg();
  assert.equal(andra(), 0);
  // Ett stängt fönster räknar inte längre och ger samma svar igen.
  assert.equal(stang(), 3);
});

test('en pool som inte räknar sin kö lämnas orörd och ger null', () => {
  const pool = { connect: () => Promise.reject(new Error('används inte')) } as unknown as Databaspool;
  const { connect } = pool;
  assert.equal(skapaPooltryck(pool).oppna()(), null);
  assert.equal(pool.connect, connect);
});
