import test from 'node:test';
import assert from 'node:assert/strict';
import { createPglitePool } from '../../../../test/fixtures/pglite-pool.mjs';
import { planStudioMigrations, applyStudioMigrations } from '../../../../ops/neon-studio/migrations.mjs';
import { createStudioRepository } from '../../../../packages/studio-registry/server/document-repository.mjs';
import { nativeRoomMaterialChoicesFixture } from '../../../../test/fixtures/native-room-game-material.mjs';
import { seedSyntheticMedia } from '../fixtures/synthetic-media-seed.mjs';
import { retiredCatalog, retiredObject } from '../../../../test/fixtures/runtime-object-retirement.mjs';
import { runtimeCatalogJson } from '../../../../packages/studio-registry/server/runtime-catalog.mjs';

async function open(t, source) {
  const pool = await createPglitePool(); t.after(() => pool.end());
  const plan = await planStudioMigrations({ pool });
  await applyStudioMigrations({ pool, expectedTarget: plan.target, confirm: true });
  const scope = { environment: 'partner-actions-seed-contract', workspaceId: 'isolated' };
  const repository = createStudioRepository({ pool, scope });
  await repository.initializeDocument('project', { value: source.project, revision: source.project.revision, actor: 'fixture' });
  await repository.initializeDocument('administration', { value: { rooms: [] }, revision: 'admin-initial', actor: 'fixture' });
  return { pool, scope, repository, records: source.records };
}
const comparable = rows => rows.map(({ revision, updatedAt, ...record }) => record);
const count = async (pool, table) => (await pool.query(`SELECT count(*)::int AS n FROM croupier_studio.${table}`)).rows[0].n;

test('synthetic bulk seed matches real registration and timing, with fresh row and audit isolation', async t => {
  const source = nativeRoomMaterialChoicesFixture();
  const direct = await open(t, source), bulk = await open(t, source);
  for (const { revision, updatedAt, mediaTiming, ...record } of structuredClone(source.records)) {
    const { media } = await direct.repository.registerMedia(record, { actor: 'fixture' });
    await direct.repository.saveMediaTiming(record.id, { sha256: record.sha256, expectedRevision: media.revision, mediaTiming, actor: 'fixture' });
  }
  await seedSyntheticMedia(bulk);
  const expected = await direct.repository.listMedia();
  assert.deepEqual(comparable(await bulk.repository.listMedia()), comparable(expected));
  const audit = async pool => (await pool.query(`SELECT action,subject,actor FROM croupier_studio.audit_events
    WHERE action IN ('register_media','classify_media') ORDER BY action,subject`)).rows;
  assert.deepEqual(await audit(bulk.pool), await audit(direct.pool));
  assert.equal(await count(bulk.pool, 'audit_events'), source.records.length * 2 + 2);
  for (const media of await bulk.repository.listMedia()) {
    const event = (await bulk.pool.query(`SELECT revision FROM croupier_studio.audit_events
      WHERE action='classify_media' AND subject=$1`, [media.id])).rows[0];
    assert.equal(event.revision, media.revision);
  }
  await bulk.pool.query('DELETE FROM croupier_studio.media_records');
  assert.deepEqual(await direct.repository.listMedia(), expected, 'the other database and its revisions stay untouched');
});

test('synthetic seed rejects invalid records, external pools and existing fixture data without partial writes', async t => {
  const source = nativeRoomMaterialChoicesFixture();
  const context = await open(t, source);
  await assert.rejects(seedSyntheticMedia({ ...context, pool: {} }), /isolated PGlite/);
  await assert.rejects(seedSyntheticMedia({ ...context, pool: { pglite: { dumpDataDir() {} } } }), /isolated PGlite/);
  const invalid = structuredClone(source.records.slice(0, 2));
  invalid[1].mediaTiming.size++;
  await assert.rejects(seedSyntheticMedia({ ...context, records: invalid }));
  assert.equal(await count(context.pool, 'media_records'), 0);
  assert.equal(await count(context.pool, 'audit_events'), 2);
  await seedSyntheticMedia(context);
  const expected = await context.repository.listMedia();
  await assert.rejects(seedSyntheticMedia(context), /fresh fixture database/);
  assert.deepEqual(await context.repository.listMedia(), expected);
});

test('synthetic media and audit batch rolls back together on a real SQL failure', async t => {
  const source = nativeRoomMaterialChoicesFixture();
  const context = await open(t, source);
  await context.pool.query(`ALTER TABLE croupier_studio.audit_events ADD CONSTRAINT fixture_reject_seed CHECK(action<>'register_media')`);
  await assert.rejects(seedSyntheticMedia(context), error => error.code === '23514');
  assert.equal(await count(context.pool, 'media_records'), 0);
  assert.equal(await count(context.pool, 'audit_events'), 2);
});

test('synthetic batch retains the product global runtime-catalog retirement fence and fails closed on corrupt proof', async t => {
  const source = nativeRoomMaterialChoicesFixture();
  const fresh = await open(t, source), measured = await open(t, source);
  const { revision, updatedAt, mediaTiming, ...record } = source.records[0];
  const { media } = await measured.repository.registerMedia(record, { actor: 'fixture' });
  const catalog = retiredCatalog([retiredObject({ aliases: [record.id] })]);
  for (const { pool } of [fresh, measured]) {
    // A fence in another scope is intentionally global, like the product guard.
    await pool.query(`INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value)
      VALUES ('foreign-catalog','isolated',$1,$2::jsonb)`, [catalog.revision, runtimeCatalogJson(catalog.value)]);
  }
  const retired = error => error.code === 'studio_runtime_object_retired';
  await assert.rejects(fresh.repository.registerMedia(record, { actor: 'fixture' }), retired);
  await assert.rejects(seedSyntheticMedia(fresh), retired);
  await assert.rejects(measured.repository.saveMediaTiming(record.id,
    { sha256: record.sha256, expectedRevision: media.revision, mediaTiming, actor: 'fixture' }), retired);
  assert.equal(await count(fresh.pool, 'media_records'), 0);
  assert.equal(await count(fresh.pool, 'audit_events'), 2);
  assert.deepEqual(await measured.repository.getMedia(record.id), media);
  await fresh.pool.query('UPDATE croupier_studio.runtime_media_catalogs SET revision=$1', ['0'.repeat(64)]);
  const incomplete = error => error.code === 'studio_media_delete_coverage_incomplete';
  await assert.rejects(fresh.repository.registerMedia(record, { actor: 'fixture' }), incomplete);
  await assert.rejects(seedSyntheticMedia(fresh), incomplete);
  assert.equal(await count(fresh.pool, 'media_records'), 0);
});
