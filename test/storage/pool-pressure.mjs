import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { createPoolPressure } from '../../services/game/storage/pool-pressure.mjs';

// The engine's own pg Pool (services/game's pg) with an in-process client: the real queue and waitingCount.
const { Pool } = createRequire(new URL('../../services/game/package.json', import.meta.url))('pg');
const gates = [];
class HeldClient extends EventEmitter {
  _queryable = true; // pg-pool keeps a released client idle only while it is queryable.
  connect(callback) { setImmediate(() => callback(null)); }
  // Each query waits until the test lets it finish, so connections stay taken.
  query(text, values, callback) {
    const done = typeof values === 'function' ? values : callback;
    const reply = () => (done ? done(null, { rows: [], command: 'SELECT', rowCount: 0 }) : undefined);
    if (done) { gates.push(reply); return undefined; }
    return new Promise(resolve => gates.push(() => resolve({ rows: [], command: 'SELECT', rowCount: 0 })));
  }
  end(callback) { setImmediate(() => callback?.()); }
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const finishAll = async () => { while (gates.length) { gates.shift()(); await tick(); } };

test('the window reports the most queries waiting for one of the pool\'s connections, not those an idle client serves', async t => {
  const pool = new Pool({ Client: HeldClient, max: 2 }); t.after(() => pool.end());
  const pressure = createPoolPressure(pool);
  const close = pressure.open();
  // Two connections, five queries: three wait.
  const queries = Array.from({ length: 5 }, () => pool.query('SELECT 1'));
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(pool.waitingCount, 3);
  await finishAll(); await Promise.all(queries);
  assert.equal(close(), 3);
  // Idle clients: pg queues the request and serves it on the next tick, which is no wait.
  assert.equal(pool.idleCount, 2);
  const second = pressure.open();
  const quick = [pool.query('SELECT 1'), pool.query('SELECT 1')];
  assert.equal(pool.waitingCount, 2, 'queued for the next tick');
  for (let i = 0; i < 3; i++) await tick();
  await finishAll(); await Promise.all(quick);
  assert.equal(second(), 0);
  // A closed window no longer counts; close() returns the same value again.
  assert.equal(close(), 3);
});

test('a pool without a waiting count (a test or QA pool) is left untouched and gives null', () => {
  const pool = { connect: async () => ({}), query: async () => ({ rows: [] }) }, connect = pool.connect;
  assert.equal(createPoolPressure(pool).open()(), null);
  assert.equal(pool.connect, connect);
  assert.equal(createPoolPressure(null).open()(), null);
});
