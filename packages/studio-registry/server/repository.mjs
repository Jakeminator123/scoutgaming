import { AsyncLocalStorage } from 'node:async_hooks';
import { runSharedPostgresTransaction, runPostgresTransactionOwner, assertSharedPostgresOwner } from '../../storage/server/postgres-transaction-context.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { StudioStorageError } from '../../studio-access/studio-scope.mjs';
import { normalizeMediaTiming, mediaTimingSpeechIdentity } from '../../presentation/contracts/media-timing.mjs';
import { normalizeRecordedSpeech, RECORDED_SPEECH_AUTO_REVIEWER, recordedSpeechIdentity } from '../../presentation/contracts/recorded-speech.mjs';
import {assertLayerAssetsAvailable,lockLayerAssets,lockLayerAssetWriter} from './layer-asset-lifecycle.mjs';
import {runtimeCatalogBindings} from './runtime-object-contract.mjs';
import {readReachablePackageReferences} from './reachable-package-references.mjs';
import {assertPresentationAvailable} from './presentation-availability.mjs';
import {layerMeasurementAuthority} from './layer-measurement-authority.mjs';

function requiredAdapter(name, value, functions) {
  if (!value || functions.some(key => typeof value[key] !== 'function')) {
    throw new TypeError(`Explicit ${name} adapter required`);
  }
  return value;
}

const context = new AsyncLocalStorage();
const fail = (code, status = 409) => { throw new StudioStorageError(code, status); };
const newRevision = kind => `${kind === 'social-policy' ? 'social' : 'studio'}-${randomUUID()}`;
const timestamp = value => {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) fail('studio_corrupt_document', 503);
  return date.toISOString();
};

// Caller owns the pool and authenticated scope. Construction does no I/O.
// No provider/HTTP calls may be performed inside transaction(callback).
export function createStudioRepository({ pool, scope, contract, policy, runtimeCatalog, dealerSets, administrationRooms } = {}) {
  const {
    studioStorageFailure, validateStudioScope, validateDocumentKind, validateDocumentValue,
    validateRevision, validateActor, validateStudioMedia, validateMediaId, validateSnapshot,
    canonicalStudioJson, studioContentHash, STUDIO_SNAPSHOT_FORMAT,
  } = requiredAdapter('contract', contract, [
    'studioStorageFailure', 'validateStudioScope', 'validateDocumentKind', 'validateDocumentValue',
    'validateRevision', 'validateActor', 'validateStudioMedia', 'validateMediaId', 'validateSnapshot',
    'canonicalStudioJson', 'studioContentHash',
  ]);
  if (typeof STUDIO_SNAPSHOT_FORMAT !== 'string' || !STUDIO_SNAPSHOT_FORMAT) throw new TypeError('Explicit contract snapshot format required');
  const { isActiveDealerId, assertStudioMediaStorageType } = requiredAdapter('policy', policy, ['isActiveDealerId', 'assertStudioMediaStorageType']);
  const { validateRuntimeCatalogRecord } = requiredAdapter('runtimeCatalog', runtimeCatalog, ['validateRuntimeCatalogRecord']);
  const { validateDealerSetRecordOwners, dealerSetsForClip } = requiredAdapter('dealerSets', dealerSets, ['validateDealerSetRecordOwners', 'dealerSetsForClip']);
  if (administrationRooms) requiredAdapter('administration rooms', administrationRooms, ['read', 'store', 'same']);
  if (!pool || typeof pool.connect !== 'function') fail('studio_invalid_configuration', 503);
  scope = validateStudioScope(scope);
  const scopeKey = canonicalStudioJson(scope);
  const lifecycleAuthority = Symbol('dealer-lifecycle');
  const layerDeletionAuthority = Symbol('layer-deletion');
  const standardAppearanceAuthority = Symbol('standard-appearance');
  const layerQuery=(sql,values)=>query(sql,values.slice(2));
  const contains = (value, id) => value === id || value && typeof value === 'object' && Object.values(value).some(item => contains(item,id));
  const parameters = [scope.environment, scope.workspaceId];
  // One scope lock before any row lock: a stable, ordered scope tuple avoids
  // opposite document/media lock order across concurrent editors.
  const digest = createHash('sha256').update(`croupier-studio\0${scopeKey}`).digest();
  const lockKeys = [digest.readInt32BE(0), digest.readInt32BE(4)];
  function poison(error) {
    const active = context.getStore(), safe = active?.shared ? error : studioStorageFailure(error);
    if (active && !active.closed && !active.failed) active.failed = safe;
    return safe;
  }
  // A shared snapshot unit (sharedTransaction snapshot:true) is the read side of the shared unit: one
  // REPEATABLE READ READ ONLY snapshot without G or the scope lock. Every read in it sees one committed
  // state; PostgreSQL refuses every write in it, and no serialized unit may nest inside it.
  async function transaction(work, { readOnly = false, shared = false, serialize = false, snapshot = false } = {}) {
    if (typeof work !== 'function') throw poison(new StudioStorageError('studio_invalid_data', 422));
    if (shared && (readOnly || typeof serialize !== 'boolean' || typeof snapshot !== 'boolean' || serialize && snapshot)
      || !shared && snapshot !== false) throw poison(new StudioStorageError('studio_invalid_transaction', 503));
    const active = context.getStore();
    if (active) {
      if (active.closed) throw poison(new StudioStorageError('studio_invalid_transaction', 503));
      if (active.pool !== pool || active.scopeKey !== scopeKey || active.readOnly && !readOnly) throw poison(new StudioStorageError('studio_scope_mismatch', 409));
      if (active.failed) throw active.failed;
      if (shared && !active.shared) throw poison(new StudioStorageError('studio_lock_escalation', 409));
      if (shared && serialize && !active.serialize) throw poison(new StudioStorageError('studio_lock_escalation', 409));
      if (shared && !snapshot && active.snapshot) throw poison(new StudioStorageError('studio_lock_escalation', 409));
      try { return await (shared ? runSharedPostgresTransaction(active, () => work(api)) : work(api)); } catch (error) { throw poison(error); }
    }
    if (shared) assertSharedPostgresOwner();
    let client, current, begun = false;
    try {
      client = await pool.connect();
      if (!client || typeof client.query !== 'function' || typeof client.release !== 'function') fail('studio_invalid_configuration', 503);
      await client.query(readOnly || snapshot ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN'); begun = true;
      await client.query("SET LOCAL statement_timeout = '5000ms'; SET LOCAL lock_timeout = '3000ms'; SET LOCAL idle_in_transaction_session_timeout = '10000ms'");
      if (shared && serialize) await client.query('SELECT pg_advisory_xact_lock(1129467984)');
      if (!readOnly && !snapshot) await client.query('SELECT pg_advisory_xact_lock($1::integer, $2::integer)', lockKeys);
      current = { pool, client, scopeKey, readOnly, shared, serialize: shared && serialize, snapshot: shared && snapshot, failed: null, closed: false };
      const result = await runPostgresTransactionOwner(current, () => context.run(current, () => shared ? runSharedPostgresTransaction(current, () => work(api)) : work(api)));
      if (current.failed) throw current.failed;
      if (current.expectedRooms && !administrationRooms.same(current.expectedRooms, await context.run(current, () => administrationRooms.read(query)))) fail('studio_room_publication_required');
      if (shared) current.closed = true; // No escaped work may query while COMMIT is pending.
      const committed = await client.query('COMMIT'); begun = false; current.closed = true;
      if (committed?.command === 'ROLLBACK') fail('studio_transaction_rolled_back', 503);
      return result;
    } catch (error) {
      if (begun) try { await client.query('ROLLBACK'); } catch { /* Never expose the secondary database error. */ }
      throw shared ? error : studioStorageFailure(error);
    } finally {
      if (current) current.closed = true;
      // Release failures cannot reveal driver messages or invalidate a committed result.
      try { client?.release?.(); } catch { /* Caller owns pool health/replacement. */ }
    }
  }
  async function query(sql, values = []) {
    const current = context.getStore();
    if (!current || current.closed || current.pool !== pool || current.scopeKey !== scopeKey) fail('studio_invalid_transaction', 503);
    if (current.failed) throw current.failed;
    try { return await current.client.query(sql, [...parameters, ...values]); }
    catch (error) { throw poison(error); }
  }
  async function operation(prepare, work, readOnly = false) {
    let prepared;
    try { prepared = prepare(); } catch (error) { throw poison(error); }
    return transaction(() => work(prepared), { readOnly });
  }
  function document(row) {
    if (!row) return null;
    try {
      if (row.kind !== 'administration' && row.value?.revision !== row.revision) fail('studio_corrupt_document', 503);
      const value = validateDocumentValue(row.kind, row.value, row.revision, { allowLegacyRead: true });
      if (canonicalStudioJson(value) !== canonicalStudioJson(row.value)) fail('studio_corrupt_document', 503);
      return { kind: row.kind, revision: row.revision, value, updatedAt: timestamp(row.updated_at) };
    } catch { fail('studio_corrupt_document', 503); }
  }
  async function projectDocument(saved) {
    if (saved?.kind !== 'administration' || !administrationRooms) return saved;
    return { ...saved, value: { ...administrationRooms.store(saved.value), rooms: await administrationRooms.read(query) } };
  }
  async function loadDocument(kind, { raw = false } = {}) {
    const saved = document((await query(`/* studio:read-document */
      SELECT kind, revision, value, updated_at FROM croupier_studio.documents
      WHERE environment_id=$1 AND workspace_id=$2 AND kind=$3`, [kind])).rows[0]);
    return raw ? saved : projectDocument(saved);
  }
  async function loadRuntimeCatalog() {
    const row=(await query(`/* studio:read-runtime-catalog */ SELECT revision,value FROM croupier_studio.runtime_media_catalogs
      WHERE environment_id=$1 AND workspace_id=$2`)).rows[0];
    if(!row)fail('studio_runtime_catalog_missing',503);
    return validateRuntimeCatalogRecord(row);
  }
  async function audit(action, subject, revision, actor) {
    await query(`/* studio:audit */ INSERT INTO croupier_studio.audit_events
      (environment_id,workspace_id,event_id,action,subject,revision,actor) VALUES ($1,$2,$3::uuid,$4,$5,$6,$7)`,
    [randomUUID(), action, subject, revision, actor]);
  }
  async function insertDocument(kind, { value, revision, actor, updatedAt }, action = 'initialize_document') {
    if(kind==='project'&&value.layerAssetDeletions?.length)fail('studio_layer_asset_lifecycle_required');
    const {dealerTrash,layerAssetTrash,...active}=value;
    await assertPresentationAvailable(layerQuery,scope,{document:active},{allowMissingMedia:action==='initialize_document'});
    const row = (await query(`/* studio:insert-document */ INSERT INTO croupier_studio.documents
      (environment_id,workspace_id,kind,revision,value,updated_at) VALUES ($1,$2,$3,$4,$5::jsonb,COALESCE($6::timestamptz,now()))
      ON CONFLICT (environment_id,workspace_id,kind) DO NOTHING RETURNING kind,revision,value,updated_at`,
    [kind, revision, canonicalStudioJson(kind === 'administration' && administrationRooms ? administrationRooms.store(value) : value), updatedAt ?? null])).rows[0];
    if (!row) fail('studio_conflict');
    await audit(action, kind, revision, actor);
    if (kind === 'administration' && administrationRooms && value.rooms?.length) context.getStore().expectedRooms = value.rooms;
    return projectDocument(document(row));
  }
  const media = row => {
    if (!row) return null;
    try {
      const record = validateStudioMedia(row.record);
      if (record.id !== row.id) fail('studio_corrupt_media', 503);
      return { ...record, revision: validateRevision(row.revision), updatedAt: timestamp(row.updated_at) };
    } catch { fail('studio_corrupt_media', 503); }
  };
  async function lockMediaObject(pathname) {
    // Every managed-object owner, including standalone video deletion, takes
    // the same writer fence before a pathname; later project saves are reentrant.
    await lockLayerAssetWriter(layerQuery,scope);
    // Scope lock is always first; object lock second; neither path takes another
    // scope lock. Imports/register/purge share this pathname lock across scopes.
    await query(`/* studio:media-object-lock */ SELECT pg_advisory_xact_lock(hashtextextended($3::text,0))
      WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`, ['croupier:managed-media:' + pathname]);
  }
  async function mediaAliases(record) {
    return (await query(`/* studio:media-aliases */ SELECT environment_id,workspace_id,id,record
      FROM croupier_studio.media_records WHERE NOT(environment_id=$1 AND workspace_id=$2 AND id=$3::uuid)
      AND (id=$3::uuid OR record->>'pathname'=$4) LIMIT 2`,[record.id,record.pathname])).rows;
  }
  async function loadMedia(id) {
    return media((await query(`/* studio:read-media */ SELECT id,revision,record,updated_at FROM croupier_studio.media_records
      WHERE environment_id=$1 AND workspace_id=$2 AND id=$3::uuid`, [id])).rows[0]);
  }
  const api = {
    async withTransactionClient(work) {
      const active = context.getStore();
      if (typeof work !== 'function' || !active || active.closed || active.readOnly
        || active.pool !== pool || active.scopeKey !== scopeKey || active.failed) {
        throw poison(new StudioStorageError('studio_invalid_transaction', 503));
      }
      const client = Object.freeze({ query: async (text, values = []) => {
        if (context.getStore() !== active || active.closed || active.failed) throw poison(new StudioStorageError('studio_invalid_transaction', 503));
        // Shared SQL follows the repository's scope-first parameter convention.
        // Trusted adapters own SQL structure; callers cannot substitute a tenant.
        if (typeof text !== 'string' || !Array.isArray(values) || values.length < 2
          || values[0] !== scope.environment || values[1] !== scope.workspaceId) {
          throw poison(new StudioStorageError('studio_scope_mismatch', 409));
        }
        try { return await active.client.query(text, [...values]); } catch (error) { throw poison(error); }
      } });
      try { return await work(client); } catch (error) { throw poison(error); }
    },
    scope, transaction,
    sharedTransaction(work, { serialize = false, snapshot = false } = {}) {
      return transaction(work, { shared: true, serialize, snapshot });
    },
    readRuntimeCatalog() {
      return operation(()=>null,loadRuntimeCatalog,true);
    },
    readPresentationSnapshot() {
      // A single MVCC snapshot binds dealer registration, selected UUIDs and
      // classification. Nested reads reuse the current scoped write client.
      return operation(() => null, async () => {
        const projectDocument = await loadDocument('project');
        const administrationDocument = await loadDocument('administration');
        if (!projectDocument || !administrationDocument) fail('studio_document_missing', 503);
        const rows = (await query(`/* studio:list-media */ SELECT id,revision,record,updated_at FROM croupier_studio.media_records
          WHERE environment_id=$1 AND workspace_id=$2 ORDER BY id LIMIT $3`, [5001])).rows;
        if (rows.length > 5000) fail('studio_media_limit_exceeded', 503);
        const mediaRows = rows.map(row => media(row));
        const runtimeCatalog = await loadRuntimeCatalog();
        const freeze = value => {
          if (value && typeof value === 'object') { for (const child of Object.values(value)) freeze(child); Object.freeze(value); }
          return value;
        };
        return freeze({scope, projectDocument, administrationDocument, mediaRows, runtimeCatalog});
      }, true);
    },
    readDocument(kind) {
      return operation(() => validateDocumentKind(kind), checked => loadDocument(checked), true);
    },
    initializeDocument(kind, options = {}) {
      return operation(() => {
        validateDocumentKind(kind);
        const revision = options.revision === undefined ? newRevision(kind) : validateRevision(options.revision);
        return { revision, value: validateDocumentValue(kind, options.value, revision), actor: validateActor(options.actor) };
      }, prepared => insertDocument(kind, prepared));
    },
    saveDocument(kind, options = {}) {
      return operation(() => {
        validateDocumentKind(kind); const revision = newRevision(kind);
        return { expectedRevision: validateRevision(options.expectedRevision), revision,
          value: validateDocumentValue(kind, options.value, revision, {allowLegacyRead:options.lifecycleAuthority === lifecycleAuthority}), actor: validateActor(options.actor) };
      }, async prepared => {
        const previous = await loadDocument(kind, { raw: true });
        if (!previous) fail('studio_document_missing', 404);
        if (previous.revision !== prepared.expectedRevision) fail('studio_conflict');
        if (kind === 'administration' && administrationRooms) {
          if (Array.isArray(prepared.value.rooms)) context.getStore().expectedRooms = prepared.value.rooms;
          prepared.value = administrationRooms.store(prepared.value);
        }
        if (kind === 'project') {
          if(options.standardAppearanceAuthority!==standardAppearanceAuthority
            &&canonicalStudioJson(previous.value.standardAppearance??null)!==canonicalStudioJson(prepared.value.standardAppearance??null))
            fail('studio_standard_appearance_action_required');
          const before=previous.value.layerAssetDeletions??[],after=prepared.value.layerAssetDeletions??[];
          if(options.layerDeletionAuthority!==layerDeletionAuthority&&canonicalStudioJson(before)!==canonicalStudioJson(after))fail('studio_layer_asset_lifecycle_required');
          // Retired profiles stay readable, but project PUT cannot register or restore one as new.
          if (prepared.value.dealers.some(dealer => !isActiveDealerId(dealer.id)
            && !previous.value.dealers.some(existing => existing.id === dealer.id))) fail('studio_dealer_inactive');
          const lifecycle = options.lifecycleAuthority === lifecycleAuthority;
          if (!lifecycle && canonicalStudioJson(previous.value.dealerTrash ?? []) !== canonicalStudioJson(prepared.value.dealerTrash ?? [])) fail('studio_dealer_lifecycle_required');
          if (!lifecycle && canonicalStudioJson(previous.value.layerAssetTrash ?? []) !== canonicalStudioJson(prepared.value.layerAssetTrash ?? [])) fail('studio_material_lifecycle_required');
          if (!lifecycle && (previous.value.layerAssets??[]).some(asset=>!(prepared.value.layerAssets??[]).some(next=>next.id===asset.id))) fail('studio_material_lifecycle_required');
          const priorLayers=[...(previous.value.layerAssets??[]),...(previous.value.layerAssetTrash??[]).map(row=>row.asset)];
          const nextLayers=new Map([...(prepared.value.layerAssets??[]),...(prepared.value.layerAssetTrash??[]).map(row=>row.asset)].map(asset=>[asset.id,asset]));
          const priorIds=new Set(priorLayers.map(asset=>asset.id));
          // Source images need the same byte-verified registration as motion/audio.
          // Otherwise a project PUT could invent both a V3 manifest and its source.
          if(options.layerMeasurementAuthority!==layerMeasurementAuthority&&[...nextLayers.values()].some(asset=>
            !priorIds.has(asset.id)))fail('studio_layer_measurement_required');
          for(const asset of priorLayers){
            const next=nextLayers.get(asset.id);
            if(next&&(['schemaVersion','role','game','sha256','size','contentType','pathname','width','height'].some(key=>next[key]!==asset[key])
              || ['video','audio'].some(key=>canonicalStudioJson(next[key]??null)!==canonicalStudioJson(asset[key]??null))))fail('studio_layer_asset_immutable');
          }
          const removed = previous.value.dealers.filter(dealer => !prepared.value.dealers.some(next => next.id === dealer.id));
          const rows = await api.listMedia({limit:5000});
          // Validate authoring membership against the current transactional
          // media rows, not the earlier HTTP inventory snapshot.
          try { validateDealerSetRecordOwners(prepared.value, rows); }
          catch { fail('studio_media_in_use'); }
          if (!lifecycle && removed.some(dealer => rows.some(row => row.classification.dealerId === dealer.id))) fail('studio_dealer_lifecycle_required');
          const {dealerTrash, ...activeProject} = prepared.value;
          for (const row of rows) if ((row.deletion || row.classification.archived) && contains(activeProject,row.id)) fail('studio_media_in_use');
        }
        if(kind!=='project')for(const row of await api.listMedia({limit:5000}))if(row.deletion&&contains(prepared.value,row.id))fail('studio_media_in_use');
        const {layerAssetDeletions,...playable}=prepared.value;
        await assertLayerAssetsAvailable(layerQuery,scope,playable);
        await query(`/* studio:history */ INSERT INTO croupier_studio.document_history
          (environment_id,workspace_id,kind,revision,value,original_updated_at,replaced_by,actor)
          VALUES ($1,$2,$3,$4,$5::jsonb,$6::timestamptz,$7,$8)`,
        [kind, previous.revision, canonicalStudioJson(previous.value), previous.updatedAt, prepared.revision, prepared.actor]);
        const row = (await query(`/* studio:save-document */ UPDATE croupier_studio.documents SET revision=$4,value=$5::jsonb,updated_at=now()
          WHERE environment_id=$1 AND workspace_id=$2 AND kind=$3 AND revision=$6 RETURNING kind,revision,value,updated_at`,
        [kind, prepared.revision, canonicalStudioJson(prepared.value), prepared.expectedRevision])).rows[0];
        if (!row) fail('studio_conflict');
        await audit('save_document', kind, prepared.revision, prepared.actor);
        return projectDocument(document(row));
      });
    },
    // Server-only lifecycle entry point. HTTP project PUT cannot mint this authority.
    saveDealerLifecycle(value, {expectedRevision,actor,layerMeasurementAuthority} = {}) {
      return api.saveDocument('project', {value,expectedRevision,actor,lifecycleAuthority,layerMeasurementAuthority});
    },
    // The planned retirement alone can move a standard-room pointer to the
    // exact package/config it just published in this same transaction.
    saveDealerRetirement(value, {expectedRevision,actor} = {}) {
      return api.saveDocument('project', {value,expectedRevision,actor,lifecycleAuthority,standardAppearanceAuthority});
    },
    async saveStandardAppearance(reference,{expectedRevision,actor}={}) {
      const previous=await api.readDocument('project');
      if(!previous||previous.revision!==expectedRevision)fail('studio_conflict');
      return api.saveDocument('project',{value:{...previous.value,standardAppearance:reference},expectedRevision,actor,standardAppearanceAuthority});
    },
    saveLayerAssetDeletion(value,{expectedRevision,actor}={}){
      return api.saveDocument('project',{value,expectedRevision,actor,lifecycleAuthority,layerDeletionAuthority});
    },
    withLayerAssetLock(asset,work){
      return transaction(async()=>{await lockLayerAssets(layerQuery,scope,asset);return work();});
    },
    assertLayerAssetsAvailable(value){return transaction(()=>assertLayerAssetsAvailable(layerQuery,scope,value));},
    listDocumentHistory(kind, { limit = 100 } = {}) {
      return operation(() => {
        validateDocumentKind(kind);
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) fail('studio_invalid_data', 422);
        return limit;
      }, async checked => (await query(`/* studio:list-history */
        SELECT kind,revision,value,original_updated_at AS updated_at,replaced_at,replaced_by,actor
        FROM croupier_studio.document_history WHERE environment_id=$1 AND workspace_id=$2 AND kind=$3
        ORDER BY replaced_at DESC,revision LIMIT $4`, [kind, checked])).rows.map(row => ({ ...document(row),
        replacedAt: timestamp(row.replaced_at), replacedBy: row.replaced_by, actor: row.actor })), true);
    },
    getMedia(id) {
      return operation(() => validateMediaId(id), checked => loadMedia(checked), true);
    },
    // The same rows as getMedia, for many ids in one read: a publication rechecks every frozen
    // clip under its lock, and one query per clip grew with the package. Missing ids are absent.
    getMediaMany(ids) {
      return operation(() => {
        if (!Array.isArray(ids) || ids.length > 5000) fail('studio_invalid_data', 422);
        return [...new Set(ids.map(id => validateMediaId(id)))];
      }, async checked => checked.length ? (await query(`/* studio:read-media-many */ SELECT id,revision,record,updated_at
        FROM croupier_studio.media_records WHERE environment_id=$1 AND workspace_id=$2 AND id=ANY($3::uuid[])`, [checked])).rows.map(row => media(row)) : [], true);
    },
    listMedia({ limit = 1000 } = {}) {
      return operation(() => {
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 5000) fail('studio_invalid_data', 422);
        return limit;
      }, async checked => {
        const rows = (await query(`/* studio:list-media */ SELECT id,revision,record,updated_at FROM croupier_studio.media_records
          WHERE environment_id=$1 AND workspace_id=$2 ORDER BY id LIMIT $3`, [checked + 1])).rows;
        // An incomplete library can hide a saved binding. Fail explicitly
        // rather than silently truncate or fill it from a legacy disk index.
        if (rows.length > checked) fail('studio_media_limit_exceeded', 503);
        return rows.map(row => media(row));
      }, true);
    },
    // Bara klippen vars radering väntar (Admins städning när en sida öppnas, apps/admin/lib/studio-media-deletion.mjs
    // drain): samma rader som listMedia ger, utan att läsa och validera hela registret varje gång.
    listPendingMediaDeletions() {
      return operation(() => null, async () => (await query(`/* studio:list-pending-media-deletions */ SELECT id,revision,record,updated_at
        FROM croupier_studio.media_records WHERE environment_id=$1 AND workspace_id=$2 AND record->'deletion'->>'state'='pending'
        ORDER BY id LIMIT 5000`, [])).rows.map(row => media(row)), true);
    },
    registerMedia(record, { actor } = {}) {
      return operation(() => {
        // Upload/forge registration cannot mint an inspection receipt. The
        // server inspection writer binds it to an already registered revision.
        if (record && Object.hasOwn(record, 'mediaTiming')) fail('studio_invalid_media', 422);
        const validated=validateStudioMedia(record);
        assertStudioMediaStorageType(validated.contentType);
        return {record:validated,actor:validateActor(actor)};
      }, async prepared => {
        if (prepared.record.deletion) fail('studio_media_deletion_pending');
        await assertLayerAssetsAvailable(layerQuery,scope,prepared.record);
        await lockMediaObject(prepared.record.pathname);
        const aliases = await mediaAliases(prepared.record);
        // No scope may import an object another scope owns or has fenced for deletion.
        if (aliases.length) fail('studio_media_owned_elsewhere');
        const project = await loadDocument('project');
        if (project?.value.dealerTrash?.some(entry => entry.dealer.id === prepared.record.classification.dealerId)) fail('studio_dealer_archived');
        if (project && !project.value.dealers?.some(dealer => dealer.id === prepared.record.classification.dealerId)) fail('studio_dealer_inactive');
        const existing = await loadMedia(prepared.record.id);
        if (existing?.deletion) fail('studio_media_deletion_pending');
        if (existing) {
          const { revision, updatedAt, ...stored } = existing;
          if (canonicalStudioJson(stored) !== canonicalStudioJson(prepared.record)) fail('studio_conflict');
          return { media: existing, duplicate: true };
        }
        const revision = newRevision('media');
        const row = (await query(`/* studio:insert-media */ INSERT INTO croupier_studio.media_records
          (environment_id,workspace_id,id,revision,record) VALUES ($1,$2,$3::uuid,$4,$5::jsonb)
          RETURNING id,revision,record,updated_at`, [prepared.record.id, revision, canonicalStudioJson(prepared.record)])).rows[0];
        await audit('register_media', prepared.record.id, revision, prepared.actor);
        return { media: media(row), duplicate: false };
      });
    },
    classifyMedia(id, { sha256, expectedRevision, metadata, actor } = {}) {
      return operation(() => {
        const checked = { id: validateMediaId(id), expectedRevision: validateRevision(expectedRevision), actor: validateActor(actor) };
        try { return { ...checked, metadata: JSON.parse(canonicalStudioJson(metadata)) }; }
        catch { fail('studio_invalid_media', 422); }
      }, async prepared => {
        const metadata = prepared.metadata;
        const previous = await loadMedia(prepared.id);
        if (!previous) fail('studio_media_missing', 404);
        if (previous.deletion) fail('studio_media_deletion_pending');
        if (previous.revision !== prepared.expectedRevision || previous.sha256 !== sha256) fail('studio_conflict');
        const { revision: oldRevision, updatedAt, ...record } = previous;
        const project = await loadDocument('project');
        if (project && dealerSetsForClip(project.value, prepared.id).some(set => set.dealerId !== metadata?.dealerId || metadata?.archived)) fail('studio_media_in_use');
        // The atomic archive/restore cascade classifies media while its own
        // identity is in trash. Permanent absence must still fence every write.
        const retainedOwner = previous.classification.dealerId === metadata?.dealerId
          && project?.value.dealerTrash?.some(entry => entry.dealer.id === metadata?.dealerId);
        if (project && !retainedOwner && !project.value.dealers?.some(dealer => dealer.id === metadata?.dealerId)) fail('studio_dealer_inactive');
        const { mediaTiming, ...withoutTiming } = record;
        const beforeSpeech = record.classification.recordedSpeech;
        let afterSpeech;
        try { afterSpeech = metadata?.recordedSpeech === undefined ? undefined : normalizeRecordedSpeech(metadata.recordedSpeech); }
        catch { fail('studio_invalid_media', 422); }
        // Metadata may preserve the exact server proof, never mint or reattribute
        // one. A changed identity must return to pending and be measured again.
        if (afterSpeech?.schemaVersion === 2 && afterSpeech.source.status === 'verified-embedded-av'
          && (beforeSpeech?.schemaVersion !== 2 || beforeSpeech.source.status !== 'verified-embedded-av'
            || canonicalStudioJson(afterSpeech.source) !== canonicalStudioJson(beforeSpeech.source))) {
          fail('studio_invalid_media', 422);
        }
        // The same rule binds the v2 human AV review: metadata may keep it or
        // clear it, while reviewRecordedSpeech alone attributes a new verdict.
        if (afterSpeech?.schemaVersion === 2 && afterSpeech.review.status !== 'pending'
          && (beforeSpeech?.schemaVersion !== 2 || canonicalStudioJson(afterSpeech.review) !== canonicalStudioJson(beforeSpeech.review))) {
          fail('studio_invalid_media', 422);
        }
        const keepTiming = mediaTiming && (beforeSpeech ? afterSpeech && mediaTimingSpeechIdentity(beforeSpeech) === mediaTimingSpeechIdentity(afterSpeech) : !afterSpeech);
        // A verified v2 record must keep its measurement during final validation,
        // including harmless label/review updates to the same speech identity.
        const next = validateStudioMedia({ ...withoutTiming, classification: metadata, ...(keepTiming ? { mediaTiming } : {}) });
        await assertLayerAssetsAvailable(layerQuery,scope,next);
        const revision = newRevision('media');
        const row = (await query(`/* studio:classify-media */ UPDATE croupier_studio.media_records SET revision=$4,record=$5::jsonb,updated_at=now()
          WHERE environment_id=$1 AND workspace_id=$2 AND id=$3::uuid AND revision=$6 RETURNING id,revision,record,updated_at`,
        [prepared.id, revision, canonicalStudioJson(next), oldRevision])).rows[0];
        if (!row) fail('studio_conflict');
        await audit('classify_media', prepared.id, revision, prepared.actor);
        return media(row);
      });
    },
    // Only the trusted server inspector supplies mediaTiming. No Blob/provider
    // I/O belongs here: the current row and dealer are rechecked under the same
    // scope lock used by classification and lifecycle writes.
    saveMediaTiming(id, { sha256, expectedRevision, mediaTiming, actor } = {}) {
      return operation(() => {
        const checked = { id: validateMediaId(id), expectedRevision: validateRevision(expectedRevision), actor: validateActor(actor) };
        if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)) fail('studio_invalid_media', 422);
        try { return { ...checked, sha256, mediaTiming: normalizeMediaTiming(mediaTiming, { mediaId: checked.id, sha256 }) }; }
        catch { fail('studio_invalid_media', 422); }
      }, async prepared => {
        const previous = await loadMedia(prepared.id);
        if (!previous) fail('studio_media_missing', 404);
        if (previous.deletion) fail('studio_media_deletion_pending');
        if (previous.classification.archived) fail('studio_media_archived');
        if (previous.revision !== prepared.expectedRevision || previous.sha256 !== prepared.sha256) fail('studio_conflict');
        const project = await loadDocument('project');
        const dealerId = previous.classification.dealerId;
        if (project?.value.dealerTrash?.some(entry => entry.dealer.id === dealerId)) fail('studio_dealer_archived');
        if (!isActiveDealerId(dealerId) || !project?.value.dealers?.some(dealer => dealer.id === dealerId)) fail('studio_dealer_inactive');
        const { revision: oldRevision, updatedAt, ...record } = previous;
        // Server contract checks exact size/hash and recomputes the speech
        // identity digest. Embedded AV source verification is distinct from the
        // human review; v1 recording attestations retain their existing behavior.
        let next = validateStudioMedia({ ...record, mediaTiming: prepared.mediaTiming });
        const speech = next.classification.recordedSpeech;
        if (speech?.schemaVersion === 2) {
          const source = { status: 'verified-embedded-av', by: prepared.actor, at: new Date().toISOString(), identity: recordedSpeechIdentity(speech) };
          next = validateStudioMedia({ ...next, classification: { ...next.classification, recordedSpeech: { ...speech, source } } });
        }
        await assertLayerAssetsAvailable(layerQuery,scope,next);
        const revision = newRevision('media');
        const row = (await query(`/* studio:save-media-timing */ UPDATE croupier_studio.media_records SET revision=$4,record=$5::jsonb,updated_at=now()
          WHERE environment_id=$1 AND workspace_id=$2 AND id=$3::uuid AND revision=$6 RETURNING id,revision,record,updated_at`,
        [prepared.id, revision, canonicalStudioJson(next), oldRevision])).rows[0];
        if (!row) fail('studio_conflict');
        // Existing immutable audit vocabulary; the revision identifies the
        // measured metadata row without requiring a schema migration.
        await audit('classify_media', prepared.id, revision, prepared.actor);
        return media(row);
      });
    },
    // A human AV verdict for one exact take. It changes only review: bytes,
    // hashes, source proof and measured timing stay as stored. verdict null
    // returns the take to the pending state that new takes start in.
    // automatic: talkedjans godkännande (recorded-speech.mjs recordedSpeechAutoApproves), bara approved av en
    // bakad tagning vars bedömning väntar; granskaren blir RECORDED_SPEECH_AUTO_REVIEWER, auditraden actor.
    reviewRecordedSpeech(id, { sha256, expectedRevision, expectedIdentity, verdict, actor, automatic = false } = {}) {
      return operation(() => {
        const checked = { id: validateMediaId(id), expectedRevision: validateRevision(expectedRevision), actor: validateActor(actor) };
        if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256) || !['approved', 'rejected', null].includes(verdict)
          || typeof automatic !== 'boolean' || automatic && verdict !== 'approved') fail('studio_invalid_request', 400);
        try { return { ...checked, sha256, verdict, automatic, expectedIdentity: JSON.parse(canonicalStudioJson(expectedIdentity)) }; }
        catch { fail('studio_invalid_request', 400); }
      }, async prepared => {
        const previous = await loadMedia(prepared.id);
        if (!previous) fail('studio_media_missing', 404);
        if (previous.deletion) fail('studio_media_deletion_pending');
        if (previous.classification.archived) fail('studio_media_archived');
        if (previous.revision !== prepared.expectedRevision || previous.sha256 !== prepared.sha256) fail('studio_conflict');
        const speech = previous.classification.recordedSpeech;
        if (!speech) fail('studio_speech_take_missing', 404);
        const project = await loadDocument('project'), dealerId = previous.classification.dealerId;
        if (project?.value.dealerTrash?.some(entry => entry.dealer.id === dealerId)) fail('studio_dealer_archived');
        if (!isActiveDealerId(dealerId) || !project?.value.dealers?.some(dealer => dealer.id === dealerId)) fail('studio_dealer_inactive');
        const identity = recordedSpeechIdentity(speech);
        if (canonicalStudioJson(identity) !== canonicalStudioJson(prepared.expectedIdentity)) fail('studio_speech_identity_changed');
        const verified = speech.schemaVersion === 2 ? speech.source.status === 'verified-embedded-av' : speech.recording.status === 'verified-recording';
        if (prepared.verdict === 'approved' && !verified) fail('studio_speech_source_unverified');
        if (prepared.automatic && (speech.schemaVersion !== 2 || speech.review.status !== 'pending')) fail('studio_conflict');
        const review = prepared.verdict === null ? { status: 'pending' }
          : { status: prepared.verdict, by: prepared.automatic ? RECORDED_SPEECH_AUTO_REVIEWER : prepared.actor, at: new Date().toISOString(), identity };
        const { revision: oldRevision, updatedAt, ...record } = previous;
        const next = validateStudioMedia({ ...record, classification: { ...record.classification, recordedSpeech: { ...speech, review } } });
        await assertLayerAssetsAvailable(layerQuery,scope,next);
        const revision = newRevision('media');
        const row = (await query(`/* studio:review-recorded-speech */ UPDATE croupier_studio.media_records SET revision=$4,record=$5::jsonb,updated_at=now()
          WHERE environment_id=$1 AND workspace_id=$2 AND id=$3::uuid AND revision=$6 RETURNING id,revision,record,updated_at`,
        [prepared.id, revision, canonicalStudioJson(next), oldRevision])).rows[0];
        if (!row) fail('studio_conflict');
        // Existing immutable audit vocabulary (no DDL); the revision and actor
        // identify this review write in the media row history.
        await audit('classify_media', prepared.id, revision, prepared.actor);
        return media(row);
      });
    },
    withMediaObjectLock(id, work) {
      return operation(() => validateMediaId(id), async checked => {
        const record = await loadMedia(checked);
        if (!record) fail('studio_media_missing',404);
        await lockMediaObject(record.pathname);
        return work(record);
      });
    },
    mediaRegisteredAt(id) {
      return operation(()=>validateMediaId(id),async checked=>{
        const row=(await query(`/* studio:media-registered-at */ SELECT min(at) AS registered_at FROM croupier_studio.audit_events
          WHERE environment_id=$1 AND workspace_id=$2 AND subject=$3 AND action='register_media'`,[checked])).rows[0];
        return row?.registered_at?timestamp(row.registered_at):null;
      },true);
    },
    inspectMediaDeletion(record) {
      return operation(() => validateMediaId(record?.id), async () => {
        // Lock order: Studio scope, managed object, speech environment. The
        // speech journal never calls Studio while holding its own lock. Hold
        // this fence until the pending tombstone transaction commits.
        await query(`/* studio:media-speech-lock */ SELECT pg_advisory_xact_lock(hashtextextended('croupier:speech:' || $1::text,0))
          WHERE $2::text IS NOT NULL`);
        const documents = (await query(`/* studio:media-current-owners */ SELECT environment_id,workspace_id,kind,revision,value
          FROM croupier_studio.documents WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL
          AND (jsonb_path_exists(value,'$.** ? (@ == $id)',jsonb_build_object('id',$3::text)) OR position($4::text in value::text)>0)
          LIMIT 101`, [record.id,record.pathname])).rows;
        // Bytes can be shared across workspaces. Enumerate scopes, then perform
        // the same explicitly scoped reachability proof in each one. An old,
        // unbound revision cannot acquire deletion authority merely by existing.
        const scopes=(await query(`/* studio:media-package-scopes */ SELECT DISTINCT environment_id,workspace_id
          FROM (SELECT environment_id,workspace_id FROM croupier_studio.operator_packages
            UNION SELECT environment_id,workspace_id FROM croupier_studio.operator_branding_drafts) scopes
          WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL LIMIT 101`)).rows;
        if(scopes.length>100)fail('studio_media_delete_coverage_incomplete',503);
        const packages=[];
        for(const row of scopes){
          const found=await readReachablePackageReferences((sql,values)=>context.getStore().client.query(sql,values),
            {environment:row.environment_id,workspaceId:row.workspace_id});
          packages.push(...found.packages);
        }
        // Match complete IDs/pathnames, not dealer names, file labels, hashes
        // alone or prose. Terminal Forge inputs are provenance, not owners;
        // an unknown status remains nonterminal. Saved reply/package outputs
        // remain retrievable even after their generation request completed.
        const references = (await query(`/* studio:media-journal-owners */
          SELECT source,environment_id,workspace_id,owner_id FROM (
            SELECT 'forge-profile'::text AS source,environment_id,workspace_id,dealer_id AS owner_id,profile AS value
              FROM croupier_studio.forge_dealers
            UNION ALL SELECT 'forge-job',environment_id,workspace_id,job_id::text,jsonb_build_array(request,result)
              FROM croupier_studio.forge_jobs WHERE status NOT IN ('succeeded','failed','cancelled')
            UNION ALL SELECT 'speech-reply',environment_id,workspace_id,id::text,value
              FROM croupier_studio.speech_reply_records
            UNION ALL SELECT 'speech-package',environment_id,NULL::text,request_key,package_metadata
              FROM croupier_studio.speech_requests WHERE package_metadata IS NOT NULL
          ) owners WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL
          AND jsonb_path_exists(value,'$.** ? (@ == $id || @ == $pathname)',jsonb_build_object('id',$3::text,'pathname',$4::text))
          LIMIT 101`, [record.id,record.pathname])).rows;
        // Scan every runtime catalogue before decoding legacy JSON: a valid
        // escaped ID/pathname need not appear in its serialized SQL text.
        // Exact decoded values own media; prose and bare hashes do not.
        // Invalid or incomplete catalogue coverage must stop deletion.
        const catalogs = (await query(`/* studio:media-runtime-owners */
          SELECT environment_id,workspace_id,revision,value FROM croupier_studio.runtime_media_catalogs
          WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL LIMIT 101`)).rows;
        if(catalogs.length>100)fail('studio_media_delete_coverage_incomplete',503);
        for(const catalog of catalogs){
          let value;try{value=validateRuntimeCatalogRecord(catalog).value;}catch{fail('studio_media_delete_coverage_incomplete',503);}
          const bindings=runtimeCatalogBindings(value);
          if(contains(bindings,record.id)||contains(bindings,record.pathname))references.push({source:'runtime-catalog',
            environment_id:catalog.environment_id,workspace_id:catalog.workspace_id,owner_id:catalog.revision});
        }
        // Optional schema: the feature cannot admit before 013, so an absent
        // table retains the legacy conservative coverage instead of breaking
        // feature-off deployments. Bound jobs retain exact inputs until BOTH
        // provider terminal status and callback drain have been journaled.
        const movingPresent = (await query(`/* studio:media-moving-present */
          SELECT to_regclass('croupier_studio.moving_speech_bindings') IS NOT NULL AS present
          WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`)).rows[0]?.present;
        if (typeof movingPresent !== 'boolean') fail('studio_media_delete_coverage_incomplete',503);
        if (movingPresent) references.push(...(await query(`/* studio:media-moving-owners */
          SELECT 'moving-speech'::text AS source,b.environment_id,b.workspace_id,b.session_id AS owner_id
          FROM croupier_studio.moving_speech_bindings b JOIN croupier_studio.gpu_sessions s
            ON s.environment_id=b.environment_id AND s.session_id=b.session_id
          WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND s.released_at_ms IS NULL
            AND jsonb_path_exists(b.media_references,'$.** ? (@ == $id || @ == $pathname)',jsonb_build_object('id',$3::text,'pathname',$4::text))
          LIMIT 101`, [record.id,record.pathname])).rows);
        // Stream request keys are permanently spent, not GPU ownership. Only
        // an unreleased session, a live lease, or unfinished fullfile request
        // creates unattributed live coverage. Expiry alone never drains a
        // provider session or resolves an uncertain fullfile submission.
        const speech = (await query(`/* studio:media-speech-coverage */ SELECT
          EXISTS(SELECT 1 FROM croupier_studio.gpu_sessions s WHERE environment_id=$1 AND released_at_ms IS NULL
            ${movingPresent ? `AND NOT EXISTS(SELECT 1 FROM croupier_studio.moving_speech_bindings b
              WHERE b.environment_id=s.environment_id AND b.session_id=s.session_id)` : ''}) AS open_session,
          EXISTS(SELECT 1 FROM croupier_studio.speech_execution_leases l WHERE environment_id=$1
            AND expires_at_ms > (extract(epoch FROM clock_timestamp()) * 1000)::bigint
            ${movingPresent ? `AND NOT EXISTS(SELECT 1 FROM croupier_studio.moving_speech_bindings b
              JOIN croupier_studio.gpu_sessions s ON s.environment_id=b.environment_id AND s.session_id=b.session_id
              WHERE s.environment_id=l.environment_id AND s.lease_resource=l.resource AND s.holder_id=l.holder_id
                AND s.lease_fence=l.fence AND s.released_at_ms IS NULL)` : ''}) AS live_lease,
          EXISTS(SELECT 1 FROM croupier_studio.speech_requests WHERE environment_id=$1 AND capability='fullfile'
            AND state NOT IN ('completed','failed')) AS unresolved_fullfile
          WHERE $2::text IS NOT NULL`)).rows[0];
        if(documents.length>100 || packages.length>10000 || references.length>100
          || !speech || ['open_session','live_lease','unresolved_fullfile'].some(key=>typeof speech[key]!=='boolean'))fail('studio_media_delete_coverage_incomplete',503);
        return {documents,packages,references,aliases:await mediaAliases(record),
          coverage:{complete:!Object.values(speech).some(Boolean),boundary:'persisted-exact-media-references',
            unresolved:Object.keys(speech).filter(key=>speech[key])}};
      },true);
    },
    inspectLayerAssetDeletion(asset,{now=Date.now()}={}){
      return transaction(async()=>{
        if(!Number.isSafeInteger(now)||now<0)fail('studio_invalid_data',422);
        const dependencies=await api.inspectMediaDeletion(asset);
        const present=(await query(`/* studio:layer-materials-present */ SELECT to_regclass('croupier_studio.operator_materials') IS NOT NULL AS present
          WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`)).rows[0]?.present;
        if(typeof present!=='boolean')fail('studio_media_delete_coverage_incomplete',503);
        const materials=present?(await query(`/* studio:layer-material-owners */ SELECT environment_id,workspace_id,operator_id,material_id,revision,asset
          FROM croupier_studio.operator_materials WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL
          AND (material_id=$3::text OR jsonb_path_exists(asset::jsonb,'$.** ? (@ == $id || @ == $pathname)',jsonb_build_object('id',$3::text,'pathname',$4::text)))
          LIMIT 101`,[asset.id,asset.pathname])).rows:[];
        // Historical drafts are revalidated before restore/publication. Only
        // today's head remains an owner (its explicit sources are in packages).
        const drafts=(await query(`/* studio:layer-draft-owners */ SELECT DISTINCT ON (environment_id,workspace_id,operator_id)
          environment_id,workspace_id,operator_id,draft_revision,branding FROM croupier_studio.operator_branding_drafts
          WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL
          ORDER BY environment_id,workspace_id,operator_id,draft_revision DESC LIMIT 1001`)).rows;
        const jobs=(await query(`/* studio:layer-forge-output-owners */ SELECT environment_id,workspace_id,job_id,status,updated_at_ms
          FROM croupier_studio.forge_jobs WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL
          AND (status NOT IN ('succeeded','failed','cancelled') OR updated_at_ms>$3::bigint) LIMIT 1001`,[now-15*60*1000])).rows;
        if(materials.length>100||drafts.length>1000||jobs.length>1000)fail('studio_media_delete_coverage_incomplete',503);
        for(const job of jobs){
          // Same immutable ID as Dealer Forge's job/purpose contract, including
          // jobs which have not yet persisted their first output metadata.
          const hex=createHash('sha256').update(`dealer-forge:${job.job_id}:layer`).digest('hex');
          const id=`${hex.slice(0,8)}-${hex.slice(8,12)}-5${hex.slice(13,16)}-${((Number.parseInt(hex[16],16)&3)|8).toString(16)}${hex.slice(17,20)}-${hex.slice(20,32)}`;
          if(id===asset.id)dependencies.references.push({source:'forge-layer-output',environment_id:job.environment_id,workspace_id:job.workspace_id,owner_id:job.job_id});
        }
        return {...dependencies,materials,drafts};
      },{readOnly:true});
    },
    setMediaDeletion(id,{expectedRevision,sha256,deletion,actor}={}) {
      return operation(()=>({id:validateMediaId(id),expectedRevision:validateRevision(expectedRevision),actor:validateActor(actor)}),async checked=>{
        const previous=await loadMedia(checked.id);
        if(!previous||previous.revision!==checked.expectedRevision||previous.sha256!==sha256)fail('studio_conflict');
        if(previous.classification.archived!==true)fail('studio_media_archive_required');
        await lockMediaObject(previous.pathname);
        if(previous.deletion?previous.deletion.state!=='pending'||deletion?.state!=='deleted'||previous.deletion.requestedAt!==deletion.requestedAt:deletion?.state!=='pending')fail('studio_media_deletion_pending');
        const {revision:oldRevision,updatedAt,...record}=previous;
        const next=validateStudioMedia({...record,deletion}),revision=newRevision('media');
        const row=(await query(`/* studio:classify-media */ UPDATE croupier_studio.media_records SET revision=$4,record=$5::jsonb,updated_at=now()
          WHERE environment_id=$1 AND workspace_id=$2 AND id=$3::uuid AND revision=$6 RETURNING id,revision,record,updated_at`,
          [checked.id,revision,canonicalStudioJson(next),oldRevision])).rows[0];
        if(!row)fail('studio_conflict');
        // Existing immutable audit vocabulary; state/revision stay on the durable row.
        await audit('classify_media',checked.id,revision,checked.actor);
        return media(row);
      });
    },
    listLifecyclePackages() {
      return operation(() => null, async () => {
        const found=await readReachablePackageReferences(layerQuery,scope);
        return found.packages;
      }, true);
    },
    findMediaReferences(id) {
      return operation(() => validateMediaId(id), async checked => {
        const references = (await query(`/* studio:media-references */
          SELECT kind,revision,false AS historical FROM croupier_studio.documents
          WHERE environment_id=$1 AND workspace_id=$2 AND jsonb_path_exists(value,'$.** ? (@ == $id)',jsonb_build_object('id',$3::text))
          UNION ALL SELECT kind,revision,true AS historical FROM croupier_studio.document_history
          WHERE environment_id=$1 AND workspace_id=$2 AND jsonb_path_exists(value,'$.** ? (@ == $id)',jsonb_build_object('id',$3::text))
          ORDER BY historical,kind,revision`, [checked])).rows;
        // No deletion authority: deployed game manifests and B's job journals
        // are deliberately outside this minimal document-only lookup.
        return { references, checked: ['documents', 'document_history'], complete: false };
      }, true);
    },
    exportSnapshot() {
      return operation(() => null, async () => {
        const documents = (await query(`/* studio:list-documents */ SELECT kind,revision,value,updated_at FROM croupier_studio.documents
          WHERE environment_id=$1 AND workspace_id=$2 ORDER BY kind`)).rows.map(row => {
          const saved = document(row), result = saved.kind === 'administration' && administrationRooms ? {...saved,value:administrationRooms.store(saved.value)} : saved; return { ...result, checksum: studioContentHash(result.value) };
        });
        return { format: STUDIO_SNAPSHOT_FORMAT, scope, documents };
      }, true);
    },
    importSnapshot(snapshot, { actor, expectedTargetEmpty } = {}) {
      return operation(() => {
        if (expectedTargetEmpty !== true) fail('studio_import_requires_empty_target', 409);
        return { snapshot: validateSnapshot(snapshot, scope), actor: validateActor(actor) };
      }, async prepared => {
        const existing = (await query(`/* studio:list-documents */ SELECT kind,revision,value,updated_at FROM croupier_studio.documents
          WHERE environment_id=$1 AND workspace_id=$2 ORDER BY kind`)).rows.map(row => {
          const saved = document(row), result = saved.kind === 'administration' && administrationRooms ? {...saved,value:administrationRooms.store(saved.value)} : saved; return { ...result, checksum: studioContentHash(result.value) };
        });
        if (administrationRooms && prepared.snapshot.documents.some(item => item.kind === 'administration' && item.value.rooms?.length)) fail('studio_room_publication_required');
        const incoming = prepared.snapshot.documents.map(item => {
          if (item.kind !== 'administration' || !administrationRooms) return item;
          const value = administrationRooms.store(item.value);
          return {...item,value,checksum:studioContentHash(value)};
        }).sort((a, b) => a.kind.localeCompare(b.kind));
        await assertLayerAssetsAvailable(layerQuery,scope,incoming.map(item=>item.value));
        if (existing.length) {
          if (existing.length !== incoming.length || existing.some((item, index) => item.kind !== incoming[index].kind
            || item.revision !== incoming[index].revision || item.updatedAt !== incoming[index].updatedAt
            || item.checksum !== incoming[index].checksum || canonicalStudioJson(item.value) !== canonicalStudioJson(incoming[index].value))) fail('studio_import_target_conflict');
          return { imported: 0, replayed: true };
        }
        for (const item of incoming) await insertDocument(item.kind, { ...item, actor: prepared.actor }, 'import_document');
        return { imported: incoming.length, replayed: false };
      });
    },
  };
  return Object.freeze(api);
}
