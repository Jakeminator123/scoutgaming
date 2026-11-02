import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createEmptyRuntimeMediaCatalog,validateRuntimeMediaCatalog,runtimeCatalogJson,runtimeCatalogRevision} from '../../packages/studio-registry/server/runtime-catalog.mjs';
import {canonicalStudioJson} from '../../packages/studio-registry/server/storage-contract.mjs';
import {validateRuntimeObjectRetirements,runtimeCatalogBindings} from '../../packages/studio-registry/server/runtime-object-contract.mjs';
import {assertRuntimeObjectsAvailable} from '../../packages/studio-registry/server/runtime-object-lifecycle.mjs';
import {createStudioMemoryPool} from '../fixtures/studio-memory-pool.mjs';
import {createStudioRepository} from '../../packages/studio-registry/server/document-repository.mjs';
import {createEmptyProject,addDealer} from '../../packages/presentation/contracts/studio-model.mjs';
import {retiredObject,retiredCatalog} from '../fixtures/runtime-object-retirement.mjs';

const scope={environment:'test',workspaceId:'writer'},entry=retiredObject();
test('v1 bytes and hashes stay exact without fences, including an explicitly empty optional list',()=>{
 const old=createEmptyRuntimeMediaCatalog(),bytes=canonicalStudioJson(old),hash=createHash('sha256').update(bytes).digest('hex');
 assert.equal(runtimeCatalogJson(old),bytes);assert.equal(runtimeCatalogRevision(old),hash);
 assert.equal(runtimeCatalogRevision({...old,runtimeObjectRetirements:[]}),hash);
 assert.deepEqual(validateRuntimeMediaCatalog({...old,runtimeObjectRetirements:[]}),old);
 const fenced=retiredCatalog();assert.deepEqual(validateRuntimeMediaCatalog(fenced.value),fenced.value);assert.notEqual(fenced.revision,hash);
 assert.deepEqual(runtimeCatalogBindings(fenced.value),{...old,legacy:[]});
});
test('strict retirement identity, state, dates, size and unique pathname; source, runtime and staging are supported',()=>{
 const deleted=retiredObject({state:'deleted',deletedAt:'2026-11-02T01:00:00.000Z'});
 assert.deepEqual(validateRuntimeObjectRetirements([deleted]),[deleted]);
 const rebound={...deleted,deletedPlanHash:'d'.repeat(64)};assert.deepEqual(validateRuntimeObjectRetirements([rebound]),[rebound]);
 assert.throws(()=>validateRuntimeObjectRetirements([{...rebound,deletedPlanHash:'invalid'}]));
 assert.throws(()=>validateRuntimeObjectRetirements([{...entry,deletedPlanHash:'d'.repeat(64)}]));
 for(const kind of ['source','runtime','staging']){
  const source=structuredClone(entry);source.object.pathname=source.object.pathname.replace('/runtime/',`/${kind}/`);
  assert.deepEqual(validateRuntimeObjectRetirements([source]),[source]);
 }
 for(const mutate of [e=>e.extra=true,e=>e.state='ready',e=>e.deletedAt=e.requestedAt,e=>e.object.size=0,
  e=>e.object.sha256='d'.repeat(64),e=>e.id='00000000-0000-0000-0000-000000000000',e=>e.logicalPaths=['../escape'],
  e=>e.requestedAt='2026-02-30T00:00:00.000Z',e=>e.actor='',e=>e.storeId='',e=>e.aliases=null,
  e=>e.object.pathname=e.object.pathname.replace('/runtime/bank/','/review/uploads/')]){
  const bad=structuredClone(entry);mutate(bad);assert.throws(()=>validateRuntimeObjectRetirements([bad]));
  assert.throws(()=>validateRuntimeMediaCatalog(retiredCatalog([bad]).value),{code:'studio_runtime_catalog_invalid'});
 }
 assert.throws(()=>validateRuntimeObjectRetirements([entry,entry]));
 assert.throws(()=>validateRuntimeObjectRetirements([retiredObject({state:'deleted',deletedAt:'2026-11-01T00:00:00.000Z'})]));
});
test('cross-scope exact ID, logical path, alias and URL pathname fail; loose references and other uploads pass',async()=>{
 const calls=[],query=async(sql,values)=>{calls.push({sql,values});return {rows:sql.includes('runtime-retirements')?[retiredCatalog()]:[]};};
 for(const value of [entry.id,entry.object.pathname,...entry.logicalPaths,...entry.aliases,
  'https://private.example/'+entry.object.pathname+'?download=1','https://public.example/media/dealers/nora/runtime/bank/%69dle.mp4',
  '/media/dealers/nora/runtime/bank/%69dle.mp4?download=1','media/dealers/nora/runtime/bank/%69dle.mp4?download=1','%69dle.mp4?download=1'])
  await assert.rejects(assertRuntimeObjectsAvailable(query,scope,{nested:[{value}]}),{code:'studio_runtime_object_retired'});
 for(const value of ['describes '+entry.id,entry.id+'x',entry.object.sha256,entry.object.pathname+'.backup','other/idle.mp4',
  'croupier/media/dealers/nora/review/uploads/87654321-1234-1234-1234-123456789012/'+entry.object.sha256+'.mp4'])
  await assertRuntimeObjectsAvailable(query,scope,{value});
 assert.ok(calls[0].sql.includes('layer-write-lock'));
 for(const call of calls.filter(row=>row.sql.includes('runtime-object-locks')))assert.deepEqual(call.values[2],[...new Set(call.values[2])].sort());
});
test('unknown coverage or malformed persisted fence fails closed',async()=>{
 for(const rows of [null,Array(101).fill(retiredCatalog()),[{revision:'d'.repeat(64),value:retiredCatalog().value}],
  [retiredCatalog([retiredObject({state:'unknown'})])]]){
  const query=async sql=>({rows:sql.includes('runtime-retirements')?rows:[]});
  await assert.rejects(assertRuntimeObjectsAvailable(query,scope,{value:'unrelated'}),{code:'studio_media_delete_coverage_incomplete'});
 }
});
test('catalog bindings decode escaped legacy JSON and reject active references to their own retirements',()=>{
 const value=retiredCatalog().value,text=JSON.stringify({ref:entry.id}).replace('1234','\\u0031\\u0032\\u0033\\u0034');
 const sha256=createHash('sha256').update(text).digest('hex'),path='game/source/retirement-fixture.json';
 value.layout.files.push({path,legacyPath:'fixture.json',access:'source',sha256,size:Buffer.byteLength(text)});
 value.legacy.entries['media/'+path]=text;
 assert.equal(runtimeCatalogBindings(value).legacy[0].ref,entry.id);
 assert.throws(()=>validateRuntimeMediaCatalog(value),{code:'studio_runtime_catalog_invalid'});
 delete value.runtimeObjectRetirements;assert.deepEqual(validateRuntimeMediaCatalog(value),value);
});
test('snapshot replay rechecks global fences even when target and incoming bytes are unchanged',async()=>{
 const pool=createStudioMemoryPool(),repo=createStudioRepository({pool,scope});
 await repo.initializeDocument('project',{value:addDealer(createEmptyProject(),'nora',entry.aliases[1]),actor:'qa'});
 const snapshot=await repo.exportSnapshot();
 assert.equal((await repo.importSnapshot(snapshot,{actor:'qa',expectedTargetEmpty:true})).replayed,true);
 pool.seedRuntimeCatalog({...scope,workspaceId:'other-owner'},retiredCatalog().value);
 await assert.rejects(repo.importSnapshot(snapshot,{actor:'qa',expectedTargetEmpty:true}),{code:'studio_runtime_object_retired'});
 const project=await repo.readDocument('project');
 await assert.rejects(repo.saveDocument('project',{value:project.value,expectedRevision:project.revision,actor:'qa'}),{code:'studio_runtime_object_retired'});
});
test('registration replay and classification restore share the fence; tombstones are not deletion owners',async()=>{
 const pool=createStudioMemoryPool(),repo=createStudioRepository({pool,scope});
 await repo.initializeDocument('project',{value:addDealer(createEmptyProject(),'nora','Nora'),actor:'qa'});
 const record={id:entry.id,pathname:entry.object.pathname.replace('/runtime/bank/','/review/uploads/'),sha256:entry.object.sha256,size:32,contentType:'video/mp4',
  classification:{dealerId:'nora',eventId:'idle.ready',kind:'idle',role:'alternative',situation:'',label:'Upload',notes:'',archived:true}};
 const saved=await repo.registerMedia(record,{actor:'qa'});
 pool.seedRuntimeCatalog({...scope,workspaceId:'another'},retiredCatalog().value);
 await assert.rejects(repo.registerMedia(record,{actor:'qa'}),{code:'studio_runtime_object_retired'});
 await assert.rejects(repo.classifyMedia(entry.id,{sha256:record.sha256,expectedRevision:saved.media.revision,
  metadata:{...record.classification,archived:false},actor:'qa'}),{code:'studio_runtime_object_retired'});
 const owners=await repo.inspectMediaDeletion(record);
 assert.deepEqual(owners.references,[]);assert.equal(owners.coverage.complete,true);
});

test('SQL-backed draft restore cannot revive a retired alias from an older package',async t=>{
 const [{createPglitePool},{planStudioMigrations,applyStudioMigrations},{createOperatorStore}]=await Promise.all([
  import('../fixtures/pglite-pool.mjs'),import('../../ops/neon-studio/migrations.mjs'),import('../../packages/operators/server/operator-store.mjs')]);
 const pool=await createPglitePool();t.after(()=>pool.end());
 await applyStudioMigrations({pool,expectedTarget:(await planStudioMigrations({pool})).target,confirm:true});
 const repository=createStudioRepository({pool,scope});
 await repository.initializeDocument('project',{value:createEmptyProject(),actor:'qa'});
 const store=await createOperatorStore({sql:pool,scope}),operatorId='runtime-test';
 await store.createOperator({operatorId,slug:operatorId,name:'Runtime test',status:'active',actor:'qa'});
 const base={operatorId,actor:'qa',lanes:[],games:['blackjack'],tables:[],rooms:[]};
 await store.publishPackage({...base,expectedRevision:null,branding:{background:entry.aliases[1]}});
 await store.publishPackage({...base,expectedRevision:1,branding:{background:'other.mp4'}});
 const fence=retiredCatalog();
 await pool.query('INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,$2,$3,$4::jsonb)',
  [scope.environment,'another-scope',fence.revision,JSON.stringify(fence.value)]);
 await assert.rejects(store.saveBrandingDraft({operatorId,actor:'qa',expectedDraftRevision:0,expectedPackageRevision:2,sourcePackageRevision:1,
  branding:(await store.getPackage(operatorId,1)).branding}),{code:'studio_runtime_object_retired'});
 assert.equal(await store.getBrandingDraft(operatorId),null);
 assert.equal((await store.getCurrentPackage(operatorId)).revision,2);
 await store.saveBrandingDraft({operatorId,actor:'qa',expectedDraftRevision:0,expectedPackageRevision:2,branding:{background:'other.mp4'}});
 assert.equal((await store.getBrandingDraft(operatorId)).revision,1);
});
