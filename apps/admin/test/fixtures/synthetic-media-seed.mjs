import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { canonicalStudioJson, validateStudioMedia, validateStudioScope } from '../../../../packages/studio-registry/server/document-contract.mjs';
import { assertStudioMediaStorageType } from '../../../../packages/studio-registry/server/stored-media-types.mjs';
import { isActiveDealerId } from '../../../../packages/presentation/contracts/dealer-identity.mjs';
import { assertLayerAssetsAvailable, lockLayerAssetScope } from '../../../../packages/studio-registry/server/layer-asset-lifecycle.mjs';
const gameRequire = createRequire(new URL('../../../../services/game/package.json', import.meta.url));

// Initial synthetic partner-test data only. This is deliberately outside the
// product repository: uploads, timing inspection, publication and lifecycle
// assertions continue through the real writers and their locks/checks.
export async function seedSyntheticMedia({ pool, scope, records }) {
  const { PGlite } = await import(pathToFileURL(gameRequire.resolve('@electric-sql/pglite')).href);
  assert.ok(pool?.pglite instanceof PGlite, 'Synthetic seed requires an isolated PGlite database');
  scope = validateStudioScope(scope);
  assert.equal(scope.workspaceId, 'isolated');
  assert.ok(scope.environment.startsWith('partner-actions-'), 'Synthetic partner fixture scope required');
  assert.ok(Array.isArray(records) && records.length > 0);
  const ids = new Set(), paths = new Set();
  const prepared = records.map(({ revision, updatedAt, ...input }) => {
    const record = validateStudioMedia(input);
    assertStudioMediaStorageType(record.contentType);
    assert.ok(record.mediaTiming, 'Synthetic records require validated measured timing');
    assert.ok(!record.retainedBank && !record.deletion && !record.classification.archived, 'Only new active synthetic records may be seeded');
    assert.ok(!record.classification.recordedSpeech || record.classification.recordedSpeech.schemaVersion === 1,
      'Embedded AV inspection must use the product writer');
    assert.ok(!ids.has(record.id) && !paths.has(record.pathname), 'Synthetic media identities must be unique');
    ids.add(record.id); paths.add(record.pathname);
    return { id: record.id, revision: `studio-${randomUUID()}`, registerRevision: `studio-${randomUUID()}`, record };
  });
  const client = await pool.connect();
  let begun = false;
  try {
    await client.query('BEGIN'); begun = true;
    const query = (sql, values) => client.query(sql, values);
    await lockLayerAssetScope(query, scope);
    const state = (await client.query(`/* fixture:media-seed-empty */ SELECT
      (SELECT count(*)::int FROM croupier_studio.media_records) AS media,
      (SELECT count(*)::int FROM croupier_studio.operator_packages) AS packages,
      (SELECT count(*)::int FROM croupier_studio.document_history) AS history,
      (SELECT count(*)::int FROM croupier_studio.documents) AS documents`)).rows[0];
    assert.deepEqual(state, { media: 0, packages: 0, history: 0, documents: 2 }, 'Synthetic seed requires a fresh fixture database');
    const documents = (await client.query(`SELECT kind,value FROM croupier_studio.documents
      WHERE environment_id=$1 AND workspace_id=$2`, [scope.environment, scope.workspaceId])).rows;
    assert.deepEqual(documents.map(row => row.kind).sort(), ['administration', 'project']);
    const project = documents.find(row => row.kind === 'project').value;
    for (const key of ['dealerTrash', 'layerAssetTrash', 'layerAssetDeletions']) {
      assert.ok(project[key] === undefined || Array.isArray(project[key]) && project[key].length === 0,
        'Synthetic seed cannot enter an existing lifecycle');
    }
    for (const { record } of prepared) {
      const dealer = record.classification.dealerId;
      assert.ok(isActiveDealerId(dealer) && project.dealers.some(row => row.id === dealer), 'Synthetic media owner must be active');
    }
    // Keep the product's actual global catalog/tombstone checks and object
    // fences, once for the whole batch under the same scope transaction.
    await assertLayerAssetsAvailable(query, scope, prepared.map(row => row.record));
    await client.query(`/* fixture:media-seed */ INSERT INTO croupier_studio.media_records
      (environment_id,workspace_id,id,revision,record)
      SELECT $1,$2,id::uuid,revision,record FROM jsonb_to_recordset($3::jsonb)
      AS seeded(id text,revision text,record jsonb)`,
    [scope.environment, scope.workspaceId, canonicalStudioJson(prepared.map(({ id, revision, record }) => ({ id, revision, record })))]);
    const audit = prepared.flatMap(row => [
      { eventId: randomUUID(), action: 'register_media', subject: row.id, revision: row.registerRevision },
      { eventId: randomUUID(), action: 'classify_media', subject: row.id, revision: row.revision },
    ]);
    await client.query(`/* fixture:media-seed-audit */ INSERT INTO croupier_studio.audit_events
      (environment_id,workspace_id,event_id,action,subject,revision,actor)
      SELECT $1,$2,"eventId"::uuid,action,subject,revision,'fixture'
      FROM jsonb_to_recordset($3::jsonb) AS seeded("eventId" text,action text,subject text,revision text)`,
    [scope.environment, scope.workspaceId, canonicalStudioJson(audit)]);
    await client.query('COMMIT'); begun = false;
  } catch (error) {
    if (begun) await client.query('ROLLBACK');
    throw error;
  } finally { await client.release(); }
}
