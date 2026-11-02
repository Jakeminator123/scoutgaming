import test from 'node:test';
import assert from 'node:assert/strict';
import { createPglitePool } from '../../fixtures/pglite-pool.mjs';
import { runUnsubmittedReservationSqlChecks } from '../../fixtures/unsubmitted-reservation-sql-checks.mjs';
import { applyStudioMigrations, planStudioMigrations, isStudioMigrationPlanReady } from '../../../ops/neon-studio/migrations.mjs';

test('optional retirement migration preserves old fingerprints and runs guarded SQL retirement', async t => {
  const pool = await createPglitePool(); t.after(() => pool.end());
  const initial = await planStudioMigrations({ pool });
  const old = await applyStudioMigrations({ pool, expectedTarget: initial.target, confirm: true, deferOptional: ['024'] });
  assert.equal(isStudioMigrationPlanReady(old), true);
  assert.deepEqual(old.optionalPending.map(row => row.version), ['024']);
  await runUnsubmittedReservationSqlChecks({ pool, schemaReady: false });
  const oldProofs = (await pool.query('SELECT * FROM croupier_studio.storage_migrations ORDER BY version')).rows;
  await applyStudioMigrations({ pool, expectedTarget: initial.target, confirm: true, expectedVersions: ['024'] });
  assert.deepEqual((await pool.query("SELECT * FROM croupier_studio.storage_migrations WHERE version <> '024' ORDER BY version")).rows, oldProofs);
  assert.equal(isStudioMigrationPlanReady(await planStudioMigrations({ pool })), true);
  const checks = await runUnsubmittedReservationSqlChecks({ pool,
    clonePool: async source => createPglitePool({ loadDataDir: await source.pglite.dumpDataDir('none') }) });
  assert.equal(checks.length, 12);
});
