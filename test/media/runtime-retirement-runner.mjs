import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareRuntimeObjectRetirement,planRuntimeObjectRetirement,replanPendingRuntimeObjectRetirement,markRuntimeObjectsPending,resumeRuntimeObjectRetirement} from '../../ops/neon-studio/runtime-object-retirement.mjs';
import {retirementHarness} from '../fixtures/runtime-retirement-runner.mjs';
import {runtimeCatalogJsonFixture} from '../fixtures/runtime-media-catalog.mjs';
import {runtimeCatalogRevision} from '../../packages/studio-registry/server/runtime-catalog.mjs';
import {encodePresentationPackage} from '../../packages/presentation/server/presentation-package.mjs';
import {createSeedProject,defaultPresentationLane} from '../../packages/presentation/contracts/studio-model.mjs';
import {buildPresentationPackage} from '../../packages/presentation/contracts/presentation-layers.mjs';
import {createBlobMediaStore} from '../../packages/studio-registry/server/blob-reader.mjs';
import {createHash} from 'node:crypto';
import {EventEmitter,getEventListeners} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {canonicalStudioJson,StudioStorageError} from '../../packages/studio-registry/server/storage-contract.mjs';

const error=code=>({code:'studio_runtime_retirement_'+code});
const packageRow=(revision,branding={},extra={})=>({environment_id:'retirement_test',workspace_id:'other',operator_id:'company',package_revision:revision,published_at_ms:1,
 lanes:'[]',games:'["blackjack"]',tables:'["room"]',rooms:null,branding:canonicalStudioJson(branding),...extra});
async function planned(input){const h=await retirementHarness(input);h.options.expectedPlan=(await planRuntimeObjectRetirement(h.options)).plan;return h;}
function providerFor(h){
 let present=true;const calls=[];
 return {calls,get present(){return present;},verifyStore:async()=>h.options.storeId,
  head:async object=>{calls.push('head');return present?structuredClone(object):null;},
  delete:async object=>{assert.deepEqual(object,h.options.objects[0]);assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'pending');calls.push('delete');present=false;}};
}
// Event/loss fault model only. Real PostgreSQL contention stays in the SQL fixture.
function sessionPool(h,{max=Infinity,afterQuery=()=>{}}={}){
 const clients=[],locks=new Map();let active=0;
 const pool={async connect(){
  assert.ok(active<max,'must not acquire a nested connection');active++;
  const client=Object.assign(new EventEmitter(),{alive:true,releases:[],calls:[],
   lose(event){this.alive=false;for(const [key,owner]of locks)if(owner===this)locks.delete(key);this.emit(event,Error('backend lost'));},
   release(discard){this.releases.push(discard);active--;for(const [key,owner]of locks)if(owner===this){assert.equal(discard,true);locks.delete(key);}},
   async query(sql,args){
    if(!this.alive)throw Error('backend is no longer queryable');
    const name=sql.match(/runtime-retirement:([^ *]+)/)?.[1]??sql;this.calls.push(name);
    if(name==='operation-lock')for(const key of args[0]){assert.ok(!locks.has(key));locks.set(key,this);}
    if(name==='operation-unlock')for(const key of args[0]){assert.equal(locks.get(key),this);locks.delete(key);}
    const result=await h.client.query(sql,args);await afterQuery(this,name);return result;
   }});
  clients.push(client);return client;
 }};
 return {pool,clients,locks,get active(){return active;}};
}
function listenersRemoved(client,signal){
 assert.equal(client.listenerCount('error'),0);assert.equal(client.listenerCount('end'),0);
 if(signal)assert.equal(getEventListeners(signal,'abort').length,0);
}
test('exact preimage only, no guessed identity, duplicate objects or changed tuple',async()=>{
 const h=await retirementHarness(),prepared=prepareRuntimeObjectRetirement(h.options);
 assert.equal(prepared.candidates.length,1);assert.ok(prepared.candidates[0].aliases.includes('/media/idle.mp4'));
 for(const objects of [[],[...h.options.objects,...h.options.objects],[{...h.options.objects[0],size:99}]])assert.throws(()=>prepareRuntimeObjectRetirement({...h.options,objects}));
});
test('plan read-only; stale revision, forged plan and missing cutover refuse pending',async()=>{
 const h=await planned();assert.equal(h.audit.length,0);assert.ok(!h.calls.includes('cas'));
 await assert.rejects(markRuntimeObjectsPending({...h.options,assertCutover:null}),error('cutover_required'));
 await assert.rejects(markRuntimeObjectsPending({...h.options,expectedPlan:{...h.options.expectedPlan,storeId:'wrong'}}),error('plan_changed'));
 const value=runtimeCatalogJsonFixture({kept:true});h.changeCatalog(value);
 await assert.rejects(markRuntimeObjectsPending(h.options),error('plan_changed'));assert.equal(h.audit.length,0);
});
test('fresh read-only inventory catches a late cross-scope decoded legacy reference before taking writer locks',async()=>{
 const h=await planned(),value=runtimeCatalogJsonFixture({clip:h.options.objects[0].pathname});
 h.source.catalogs=[{value,revision:runtimeCatalogRevision(value)}];h.calls.length=0;
 await assert.rejects(markRuntimeObjectsPending(h.options),error('active_consumer'));
 assert.ok(h.calls.includes('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'));
 assert.ok(!h.calls.some(x=>x.includes('studio:layer-write-lock')));assert.equal(h.audit.length,0);
});
test('changed inspection versions are retried outside writer locks and sustained churn fails closed',async()=>{
 for(const churn of [false,true]){
  const h=await planned();let readOnly=false,scans=0,checks=0;
  const query=h.client.query.bind(h.client);h.client.query=async(sql,args)=>{
   if(sql.startsWith('BEGIN'))readOnly=sql.includes('READ ONLY');
   if(sql.includes('runtime-retirement:catalogs ')){assert.equal(readOnly,true);scans++;}
   if(sql.includes('runtime-retirement:consumer-versions')&&!readOnly){checks++;if(churn||checks===1)h.source.documents=[{value:{changed:checks}}];}
   return query(sql,args);
  };
  if(churn){await assert.rejects(markRuntimeObjectsPending(h.options),error('consumers_changed'));assert.equal(h.audit.length,0);assert.equal(scans,3);}
  else{await markRuntimeObjectsPending(h.options);assert.equal(h.audit.length,1);assert.equal(scans,2);}
 }
});
test('missing, invalid or failed version checks never reach provider or CAS',async()=>{
 for(const result of [{rows:[]},{rows:[{fingerprint:'bad'}]},null]){
  const h=await planned();await markRuntimeObjectsPending(h.options);const provider=providerFor(h),query=h.client.query.bind(h.client);
  h.client.query=async(sql,args)=>{if(sql.includes('runtime-retirement:consumer-versions')){if(result===null)throw Error('SQL unavailable');return result;}return query(sql,args);};
  await assert.rejects(resumeRuntimeObjectRetirement({...h.options,provider}));assert.deepEqual(provider.calls,[]);assert.equal(h.audit.length,1);
 }
});
test('each persisted owner class, frozen config and unknown speech coverage blocks deletion',async()=>{
 for(const source of ['documents','media','materials','journals']){
  const h=await retirementHarness(),ref=h.options.objects[0].pathname;
  h.source[source]=[{[{documents:'value',configs:'body',media:'record',materials:'asset',journals:'value'}[source]]:{clip:ref}}];
  await assert.rejects(planRuntimeObjectRetirement(h.options),error('active_consumer'));
 }
 const h=await retirementHarness();h.source.coverage={live_lease:false};
 await assert.rejects(planRuntimeObjectRetirement(h.options),error('speech_provenance_incomplete'));
 h.source['speech-sessions']=[{session:{environment_id:'unknown'}}];
 await assert.rejects(planRuntimeObjectRetirement(h.options),error('speech_provenance_incomplete'));
});
test('optional 021 absence passes only with all three tables and ledger absent; partial or unknown coverage fails',async()=>{
 for(let mask=0;mask<16;mask++){
  const h=await retirementHarness();
  h.source.materialSchemaRows=[Object.fromEntries(['installed','materials','policies','attempts'].map((key,index)=>[key,Boolean(mask&(1<<index))]))];
  if(mask===0||mask===15){
   assert.equal((await planRuntimeObjectRetirement(h.options)).proof.counts.materials,0);
   assert.equal(h.calls.includes('materials'),mask===15);
  }else await assert.rejects(planRuntimeObjectRetirement(h.options),error('coverage_incomplete'));
 }
 for(const rows of [[],[{}],[{installed:false,materials:false,policies:false,attempts:null}]]){
  const h=await retirementHarness();h.source.materialSchemaRows=rows;
  await assert.rejects(planRuntimeObjectRetirement(h.options),error('coverage_incomplete'));
 }
 const h=await retirementHarness();h.faults.set('materials',Object.assign(Error('missing asset column'),{code:'42703'}));
 await assert.rejects(planRuntimeObjectRetirement(h.options));assert.equal(h.audit.length,0);
});
test('compressed draft corruption and missing pinned package refuse coverage',async()=>{
 const h=await retirementHarness();h.source.drafts=[{environment_id:'other',workspace_id:'scope',operator_id:'company',draft_revision:1,base_package_revision:99,branding:{}}];
 await assert.rejects(planRuntimeObjectRetirement(h.options),error('package_source_missing'));
 h.source.drafts[0].branding={_scoutPresentation:{encoding:'unknown'}};
 await assert.rejects(planRuntimeObjectRetirement(h.options),{code:'studio_invalid_presentation'});
});
test('valid compressed package and draft references are decoded before matching',async()=>{
 for(const source of ['packages','drafts']){
  const h=await retirementHarness(),project=createSeedProject();project.lanes=[defaultPresentationLane('astrid')];
  const presentation=buildPresentationPackage(project,[project.lanes[0].id],[]);presentation.lanes[0].label=h.options.preimage.value.blobIndex.files[0].id;
  const branding={_scoutPresentation:encodePresentationPackage(presentation)};
  h.source[source]=[{environment_id:'retirement_test',workspace_id:'other',operator_id:'company',package_revision:1,draft_revision:1,published_at_ms:1,
   lanes:canonicalStudioJson(presentation.lanes.map(lane=>lane.id)),games:'["blackjack"]',tables:'[]',rooms:'[]',branding:canonicalStudioJson(branding),base_package_revision:null,source_package_revision:null}];
  await assert.rejects(planRuntimeObjectRetirement(h.options),error('active_consumer'));
 }
});
test('historical packages, drafts and configs are provenance until a current or locked source points to them',async()=>{
 const h=await retirementHarness(),ref=h.options.objects[0].pathname;
 // A valid compressed historical presentation owns the candidate only when pinned.
 const project=createSeedProject();project.lanes=[defaultPresentationLane('astrid')];
 const presentation=buildPresentationPackage(project,[project.lanes[0].id],[]);presentation.lanes[0].label=h.options.preimage.value.blobIndex.files[0].id;
 const oldBranding={_scoutPresentation:encodePresentationPackage(presentation)};
 h.source.packages=[packageRow(1,oldBranding,{lanes:canonicalStudioJson(presentation.lanes.map(lane=>lane.id))}),packageRow(2)];
 h.source.drafts=[{...packageRow(1,oldBranding),draft_revision:1,base_package_revision:1,source_package_revision:1},
  {...packageRow(2),draft_revision:2,base_package_revision:2,source_package_revision:null}];
 h.source.configs=[{room_id:'room',version:'frozen',body:{roomId:'room',configVersion:'frozen',operatorId:'company',packageRevision:1,material:{video:ref}}}];
 assert.equal((await planRuntimeObjectRetirement(h.options)).proof.counts.activePackages,1);
 h.source.drafts[1].source_package_revision=1;await assert.rejects(planRuntimeObjectRetirement(h.options),error('active_consumer'));h.source.drafts[1].source_package_revision=null;
 h.source['locked-rooms']=[{room_id:'room',body:{configVersion:'frozen'}}];await assert.rejects(planRuntimeObjectRetirement(h.options),error('active_consumer'));h.source['locked-rooms']=[];
 h.source['config-heads']=[{room_id:'room',version:'frozen'}];await assert.rejects(planRuntimeObjectRetirement(h.options),error('active_consumer'));h.source['config-heads']=[];
 h.source.packages[1].branding=canonicalStudioJson({roomGameConfigVersions:{room:'frozen'}});await assert.rejects(planRuntimeObjectRetirement(h.options),error('active_consumer'));
 h.source.packages=h.source.packages.slice(1);await assert.rejects(planRuntimeObjectRetirement(h.options),error('package_source_missing'));
});
test('unreferenced corrupt package history passes until the current draft pins its source revision',async()=>{
 const h=await retirementHarness();
 h.source.packages=[packageRow(1,{_scoutPresentation:{encoding:'unknown'}}),packageRow(2)];
 h.source.drafts=[{...packageRow(2),draft_revision:1,base_package_revision:2,source_package_revision:null}];
 assert.equal((await planRuntimeObjectRetirement(h.options)).proof.counts.activePackages,1);
 h.source.drafts[0].source_package_revision=1;
 await assert.rejects(planRuntimeObjectRetirement(h.options),{code:'studio_invalid_presentation'});
});
test('package identity indexing rejects duplicate or malformed revisions and corrupt current content',async()=>{
 const h=await retirementHarness();
 for(const revision of [true,0,-1,1.5,'01','1e0',Number.MAX_SAFE_INTEGER+1]){
  h.source.packages=[packageRow(revision),packageRow(2)];
  await assert.rejects(planRuntimeObjectRetirement(h.options),error('coverage_incomplete'));
 }
 h.source.packages=[packageRow(1),packageRow('1')];
 await assert.rejects(planRuntimeObjectRetirement(h.options),error('coverage_incomplete'));
 h.source.packages=[packageRow(1,{_scoutPresentation:{encoding:'unknown'}})];
 await assert.rejects(planRuntimeObjectRetirement(h.options),{code:'studio_invalid_presentation'});
});
test('pending CAS + audit atomicity, exact idempotent resume and preservation of active catalog',async()=>{
 const h=await planned(),before=h.catalog.value;
 h.source.conflict=true;await assert.rejects(markRuntimeObjectsPending(h.options),error('conflict'));assert.equal(h.audit.length,0);
 h.source.conflict=false;h.faults.set('audit',Error('injected'));await assert.rejects(markRuntimeObjectsPending(h.options));assert.deepEqual(h.catalog.value,before);
 assert.equal((await markRuntimeObjectsPending(h.options)).changed,true);
 assert.equal((await markRuntimeObjectsPending(h.options)).changed,false);assert.equal(h.audit.length,1);
 const {runtimeObjectRetirements,...active}=h.catalog.value;assert.deepEqual(active,before);
 const provider=providerFor(h);h.options.provider=provider;
 await resumeRuntimeObjectRetirement(h.options);assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'deleted');assert.equal(h.audit.length,2);
 await resumeRuntimeObjectRetirement(h.options);assert.equal(provider.calls.filter(x=>x==='delete').length,1);assert.equal(h.audit.length,2);
});

test('replan is a proposal; rebind CAS and audit roll back together and reject superseded tokens',async()=>{
 const h=await planned(),oldPlan=h.options.expectedPlan;await markRuntimeObjectsPending(h.options);const pending=h.catalog;
 h.options.expectedPlan=(await replanPendingRuntimeObjectRetirement(h.options)).plan;
 assert.deepEqual(h.catalog,pending);assert.equal(h.audit.length,1);
 h.source.conflict=true;await assert.rejects(markRuntimeObjectsPending(h.options),error('conflict'));assert.deepEqual(h.catalog,pending);
 h.source.conflict=false;h.faults.set('audit',Error('injected rebind audit failure'));
 await assert.rejects(markRuntimeObjectsPending(h.options));assert.deepEqual(h.catalog,pending);assert.equal(h.audit.length,1);
 await markRuntimeObjectsPending(h.options);assert.equal(h.audit.length,2);
 await assert.rejects(markRuntimeObjectsPending({...h.options,expectedPlan:oldPlan}),error('pending_mismatch'));
 await assert.rejects(resumeRuntimeObjectRetirement({...h.options,expectedPlan:oldPlan,provider:providerFor(h)}),error('pending_mismatch'));
 const first=h.options.expectedPlan;h.options.expectedPlan=(await replanPendingRuntimeObjectRetirement(h.options)).plan;
 await markRuntimeObjectsPending(h.options);
 await assert.rejects(markRuntimeObjectsPending({...h.options,expectedPlan:first}),error('pending_mismatch'));
 assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'pending');assert.equal(h.audit.length,3);
});

test('replan repeats the complete consumer inventory and rebind refuses late consumers or catalog drift',async()=>{
 for(const stage of ['proposal','rebind'])for(const source of ['catalogs','documents','media','materials','journals']){
  const h=await planned();await markRuntimeObjectsPending(h.options);const pending=h.catalog;
  if(stage==='rebind')h.options.expectedPlan=(await replanPendingRuntimeObjectRetirement(h.options)).plan;
  const ref=h.options.preimage.value.blobIndex.files[0].legacyUrls[0];
  if(source==='catalogs'){
   const value=runtimeCatalogJsonFixture({lateConsumer:ref});h.source.catalogs=[{value,revision:runtimeCatalogRevision(value)}];
  }else h.source[source]=[{[{documents:'value',media:'record',materials:'asset',journals:'value'}[source]]:{lateConsumer:ref}}];
  await assert.rejects(stage==='proposal'?replanPendingRuntimeObjectRetirement(h.options):markRuntimeObjectsPending(h.options),error('active_consumer'));
  assert.deepEqual(h.catalog,pending);assert.equal(h.audit.length,1);
 }
 const h=await planned();await markRuntimeObjectsPending(h.options);h.options.expectedPlan=(await replanPendingRuntimeObjectRetirement(h.options)).plan;
 const value=runtimeCatalogJsonFixture({unrelated:true});value.runtimeObjectRetirements=h.catalog.value.runtimeObjectRetirements;h.changeCatalog(value);
 const changed=h.catalog;await assert.rejects(markRuntimeObjectsPending(h.options),error('plan_changed'));assert.deepEqual(h.catalog,changed);
});

test('replan never adopts another identity, a subset, a missing tombstone or a completed batch',async()=>{
 const h=await retirementHarness(),value=h.options.preimage.value,first=value.blobIndex.files[0],id='87654321-4321-4321-4321-210987654321';
 const object={...first.storage,pathname:first.storage.pathname.replace(first.id,id)},logicalPath=first.logicalPath.replace('idle.mp4','action.mp4');
 value.layout.files.push({...value.layout.files[0],path:logicalPath,legacyPath:'action.mp4'});
 value.blobIndex.files.push({...first,id,logicalPath,legacyUrls:['action.mp4'],storage:object});
 h.options.objects.push(object);h.options.preimage.revision=runtimeCatalogRevision(value);
 h.options.expectedPlan=(await planRuntimeObjectRetirement(h.options)).plan;
 await assert.rejects(replanPendingRuntimeObjectRetirement(h.options),error('pending_mismatch'));
 await markRuntimeObjectsPending(h.options);const pending=h.catalog;
 for(const mutate of [v=>v.runtimeObjectRetirements.pop(),v=>v.runtimeObjectRetirements[0].object.size++,
  v=>{for(const entry of v.runtimeObjectRetirements){entry.state='deleted';entry.deletedAt=new Date().toISOString();}}]){
  for(const stage of ['proposal','rebind']){
   h.changeCatalog(pending.value);const options=stage==='proposal'?h.options:{...h.options,expectedPlan:(await replanPendingRuntimeObjectRetirement(h.options)).plan};
   const next=h.catalog.value;mutate(next);h.changeCatalog(next);const before=h.catalog;
   await assert.rejects(stage==='proposal'?replanPendingRuntimeObjectRetirement(options):markRuntimeObjectsPending(options),
    error(next.runtimeObjectRetirements.some(entry=>entry.state==='deleted')?'pending_state_changed':'pending_mismatch'));
   assert.deepEqual(h.catalog,before);assert.equal(h.audit.length,1);
  }
 }
 h.changeCatalog(pending.value);
 const candidates=h.options.expectedPlan.candidates.slice(0,1),{planHash,...body}=h.options.expectedPlan;
 const subset={...body,candidates},expectedPlan={...subset,planHash:createHash('sha256').update(canonicalStudioJson(subset)).digest('hex')};
 // Even a self-consistent hash and subset of the preimage cannot replace the batch token.
 await assert.rejects(replanPendingRuntimeObjectRetirement({...h.options,objects:h.options.objects.slice(0,1),expectedPlan}),error('pending_mismatch'));
 assert.deepEqual(h.catalog,pending);
});
test('operations reuse a single pooled client and release every lock after provider failure, abort and CAS failure',async()=>{
 for(const fault of ['provider','abort','cas']){
  const h=await planned();await markRuntimeObjectsPending(h.options);const provider=providerFor(h),controller=new AbortController();
  let connections=0,active=0,inTransaction=false,held=0;const pool={async connect(){assert.equal(active++,0,'max=1 must not request a nested client');connections++;
   return Object.assign(new EventEmitter(),{release(discard){assert.equal(discard,false);assert.equal(inTransaction,false);assert.equal(held,0);active--;},async query(sql,args){
    if(sql.startsWith('BEGIN'))inTransaction=true;
    if(sql==='COMMIT'||sql==='ROLLBACK')inTransaction=false;
    const result=await h.client.query(sql,args);
    if(sql.includes('runtime-retirement:operation-lock'))held++;
    if(sql.includes('runtime-retirement:operation-unlock'))held--;
    return result;
   }});
  }};
  const guarded={...provider,head:async(...args)=>{assert.equal(inTransaction,false);assert.equal(held,1);return provider.head(...args);},
   delete:async(...args)=>{assert.equal(inTransaction,false);assert.equal(held,1);await provider.delete(...args);
    if(fault==='provider')throw Error('provider failed');if(fault==='abort')controller.abort();if(fault==='cas')h.source.conflict=true;}};
  await assert.rejects(resumeRuntimeObjectRetirement({...h.options,pool,provider:guarded,signal:controller.signal}));
  assert.equal(connections,1);assert.equal(active,0);assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'pending');
  h.source.conflict=false;await resumeRuntimeObjectRetirement({...h.options,pool,provider});assert.equal(active,0);
 }
});
test('an uncertain operations lock acquisition or failed unlock destroys the pooled connection',async()=>{
 for(const fault of ['operation-lock','operation-unlock']){
  const h=await planned();let destroyed=false;
  const pool={async connect(){return Object.assign(new EventEmitter(),{release(discard){destroyed=discard;},async query(sql,args){if(sql.includes('runtime-retirement:'+fault+' '))throw Error('connection failure');return h.client.query(sql,args);}});}};
  await assert.rejects(markRuntimeObjectsPending({...h.options,pool}));assert.equal(destroyed,true);
 }
});

test('499 objects use one sorted lock request and one reverse unlock request on the same backend',async()=>{
 const h=await planned({objectCount:499}),sessions=sessionPool(h,{max:1}),requests=[];
 const pool={async connect(){const client=await sessions.pool.connect(),query=client.query.bind(client);
  client.query=(sql,args)=>{if(/runtime-retirement:operation-(?:lock|unlock) /.test(sql))requests.push({sql,keys:args[0]});return query(sql,args);};return client;
 }};
 await markRuntimeObjectsPending({...h.options,pool,assertCutover:async input=>{
  assert.equal(sessions.locks.size,499);return h.options.assertCutover(input);
 }});
 const keys=h.options.objects.map(object=>'croupier:runtime-retirement-operation:'+object.pathname).sort();
 assert.equal(requests.length,2);assert.deepEqual(requests[0].keys,keys);assert.deepEqual(requests[1].keys,[...keys].reverse());
 assert.equal(sessions.clients.length,1);assert.equal(sessions.locks.size,0);assert.deepEqual(sessions.clients[0].releases,[false]);
 assert.equal(h.catalog.value.runtimeObjectRetirements.length,499);listenersRemoved(sessions.clients[0]);
});

test('partial batch acquisition is discarded before cutover, CAS or provider access',async()=>{
 const h=await planned({twoObjects:true}),held=new Set(),before=h.catalog;let discarded,cutovers=0;
 const client=Object.assign(new EventEmitter(),{release(discard){discarded=discard;if(discard)held.clear();},async query(sql,args){
  if(sql.includes('runtime-retirement:operation-lock ')){held.add(args[0][0]);throw Error('second lock timed out');}
  return h.client.query(sql,args);
 }});
 await assert.rejects(markRuntimeObjectsPending({...h.options,pool:{connect:async()=>client},assertCutover:async()=>{cutovers++;}}));
 assert.equal(discarded,true);assert.equal(held.size,0);assert.equal(cutovers,0);assert.deepEqual(h.catalog,before);assert.equal(h.audit.length,0);listenersRemoved(client);
});

test('every batch unlock must return true, with exactly one result per object',async()=>{
 for(const rows of [[],[{unlocked:true}],[{unlocked:true},{unlocked:false}],[{unlocked:true},{unlocked:null}],Array(3).fill({unlocked:true})]){
  const h=await planned({twoObjects:true}),sessions=sessionPool(h,{max:1});
  const pool={async connect(){const client=await sessions.pool.connect(),query=client.query.bind(client);
   client.query=(sql,args)=>sql.includes('runtime-retirement:operation-unlock ')?{rows}:query(sql,args);return client;
  }};
  await assert.rejects(markRuntimeObjectsPending({...h.options,pool}),error('operation_unlock_failed'));
  assert.deepEqual(sessions.clients[0].releases,[true]);assert.equal(sessions.locks.size,0);listenersRemoved(sessions.clients[0]);
 }
});

for(const event of ['error','end']){
 test(`backend ${event} during an uncooperative head cannot delete after another plan commits`,async()=>{
  const h=await planned();await markRuntimeObjectsPending(h.options);
  const sessions=sessionPool(h),entered=Promise.withResolvers(),hold=Promise.withResolvers(),user=new AbortController(),signals=[];
  const oldPlan=h.options.expectedPlan;let deletes=0;
  const running=resumeRuntimeObjectRetirement({...h.options,pool:sessions.pool,signal:user.signal,
   assertCutover:async input=>{signals.push(input.signal);assert.equal(sessions.locks.size,1);return h.options.assertCutover(input);},
   provider:{verifyStore:async({signal})=>{signals.push(signal);return h.options.storeId;},
    head:async(object,{signal})=>{signals.push(signal);entered.resolve();await hold.promise;return object;},delete:async()=>{deletes++;}}
  });
  const rejected=assert.rejects(running,error('operation_connection_lost'));await entered.promise;
  const old=sessions.clients[0];old.lose(event);
  assert.equal(user.signal.aborted,false);assert.ok(signals.every(signal=>signal===signals[0]&&signal.aborted));assert.equal(sessions.locks.size,0);
  const options={...h.options,pool:sessions.pool},proposal=(await replanPendingRuntimeObjectRetirement(options)).plan;
  await markRuntimeObjectsPending({...options,expectedPlan:proposal});assert.notEqual(proposal.planHash,oldPlan.planHash);
  hold.resolve();await rejected;
  assert.equal(deletes,0);assert.equal(h.catalog.value.runtimeObjectRetirements[0].planHash,proposal.planHash);
  assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'pending');assert.deepEqual(old.releases,[true]);
  assert.equal(sessions.active,0);assert.equal(sessions.locks.size,0);for(const client of sessions.clients)listenersRemoved(client,user.signal);
 });
 test(`backend ${event} guard is installed before acquisition and cancels SQL work without committing`,async()=>{
  for(const phase of ['BEGIN','operation-lock','catalog']){
   const h=await planned(),before=h.catalog;
   const sessions=sessionPool(h,{max:1,afterQuery(client,name){if(name===phase)client.lose(event);}});
   await assert.rejects(markRuntimeObjectsPending({...h.options,pool:sessions.pool}));
   assert.deepEqual(h.catalog,before);assert.equal(h.audit.length,0);assert.equal(sessions.active,0);
   assert.deepEqual(sessions.clients[0].releases,[true]);listenersRemoved(sessions.clients[0]);
   assert.ok(!sessions.clients[0].calls.includes('cas'));
  }
 });
 test(`backend ${event} after delete dispatch requires terminal-provider proof before recovery`,async()=>{
  const h=await planned();await markRuntimeObjectsPending(h.options);
  const sessions=sessionPool(h,{max:1}),entered=Promise.withResolvers(),calls=[];let present=true,terminal=true;
  const assertCutover=async input=>{assert.equal(sessions.locks.size,1);return terminal?h.options.assertCutover(input):null;};
  const provider={verifyStore:async()=>{calls.push('store');return h.options.storeId;},head:async object=>{calls.push('head');return present?object:null;},
   delete:async(object,{signal})=>{calls.push('delete');terminal=false;entered.resolve();await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));}};
  const options={...h.options,pool:sessions.pool,assertCutover,provider};
  const rejected=assert.rejects(resumeRuntimeObjectRetirement(options),error('operation_connection_lost'));await entered.promise;
  sessions.clients[0].lose(event);await rejected;
  assert.equal(terminal,false,'a settled rejected promise does not settle the remote operation');
  assert.deepEqual(calls,['store','head','delete']);assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'pending');assert.equal(h.audit.length,1);
  const proposal=(await replanPendingRuntimeObjectRetirement(options)).plan;
  await assert.rejects(markRuntimeObjectsPending({...options,expectedPlan:proposal}),error('cutover_required'));
  await assert.rejects(resumeRuntimeObjectRetirement(options),error('cutover_required'));assert.equal(h.audit.length,1);assert.deepEqual(calls,['store','head','delete']);
  // The provider can still perform the already dispatched delete after local abort.
  present=false;terminal=true;
  await markRuntimeObjectsPending({...options,expectedPlan:proposal});
  await resumeRuntimeObjectRetirement({...options,expectedPlan:proposal});
  assert.equal(calls.filter(call=>call==='delete').length,1);assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'deleted');
  assert.equal(sessions.active,0);for(const client of sessions.clients)listenersRemoved(client);
 });
}

test('caller abort reaches cutover/provider and cleans listeners on a reusable max=1 connection',async()=>{
 for(const phase of ['preaborted','cutover','head','success']){
  const h=await planned();await markRuntimeObjectsPending(h.options);
  const sessions=sessionPool(h,{max:1}),controller=new AbortController(),provider=providerFor(h);let linked;
  if(phase==='preaborted')controller.abort();
  const options={...h.options,pool:sessions.pool,signal:controller.signal,
   assertCutover:async input=>{linked=input.signal;if(phase==='cutover')controller.abort();return h.options.assertCutover(input);},
   provider:{...provider,head:async(object,input)=>{assert.equal(input.signal,linked);if(phase==='head')controller.abort();return provider.head(object,input);}}};
  if(phase==='success')await resumeRuntimeObjectRetirement(options);else await assert.rejects(resumeRuntimeObjectRetirement(options),error('cancelled'));
  assert.equal(sessions.active,0);assert.deepEqual(sessions.clients[0].releases,[false]);listenersRemoved(sessions.clients[0],controller.signal);
  if(phase!=='success')assert.equal(provider.calls.filter(call=>call==='delete').length,0);
  if(phase==='preaborted')assert.deepEqual(sessions.clients[0].calls,[]);
 }
});

test('cleanup failures preserve the operation error and still remove every listener',async()=>{
 const h=await planned();await markRuntimeObjectsPending(h.options);
 const sessions=sessionPool(h,{max:1}),controller=new AbortController(),expected=new StudioStorageError('studio_provider_rejected',502);
 const pool={async connect(){const client=await sessions.pool.connect(),release=client.release.bind(client),remove=client.removeListener.bind(client);
  client.release=discard=>{release(discard);throw Error('release failed');};
  client.removeListener=(event,listener)=>{remove(event,listener);if(event==='error')throw Error('cleanup failed');};return client;
 }};
 h.faults.set('operation-unlock',Error('unlock failed'));
 await assert.rejects(resumeRuntimeObjectRetirement({...h.options,pool,signal:controller.signal,provider:{...providerFor(h),head:async()=>{throw expected;}}}),failure=>failure===expected);
 assert.equal(sessions.active,0);assert.deepEqual(sessions.clients[0].releases,[true]);listenersRemoved(sessions.clients[0],controller.signal);
});

test('a pool port without backend events is refused and its connection discarded',async()=>{
 const h=await planned();let discarded;
 const pool={async connect(){return {query:h.client.query,release(value){discarded=value;}};}};
 await assert.rejects(markRuntimeObjectsPending({...h.options,pool}),error('operation_connection_events_required'));assert.equal(discarded,true);assert.equal(h.audit.length,0);
});
test('provider is unreachable before committed pending, mismatched store/identity refuse',async()=>{
 const h=await planned(),provider=providerFor(h);h.options.provider=provider;
 await assert.rejects(resumeRuntimeObjectRetirement(h.options),error('pending_mismatch'));assert.equal(provider.calls.length,0);
 await markRuntimeObjectsPending(h.options);
 await assert.rejects(resumeRuntimeObjectRetirement({...h.options,provider:{...provider,verifyStore:async()=> 'wrong'}}),error('store_changed'));assert.equal(provider.calls.length,0);
 await assert.rejects(resumeRuntimeObjectRetirement({...h.options,provider:{...provider,head:async()=>({...h.options.objects[0],sha256:'f'.repeat(64)})}}),error('provider_identity_changed'));assert.equal(provider.present,true);
});
test('crash before delete and after delete before complete leaves resumable pending',async()=>{
 for(const afterDelete of [false,true]){
  const h=await planned();await markRuntimeObjectsPending(h.options);const provider=providerFor(h);let fail=true;
  h.options.provider={...provider,delete:async(object,opts)=>{if(afterDelete)await provider.delete(object,opts);if(fail){fail=false;throw Error('injected process crash');}await provider.delete(object,opts);}};
  await assert.rejects(resumeRuntimeObjectRetirement(h.options));assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'pending');
  await resumeRuntimeObjectRetirement(h.options);assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'deleted');
 }
});
test('cancel after deletion preserves pending; a retry verifies absence before completion',async()=>{
 const h=await planned();await markRuntimeObjectsPending(h.options);const controller=new AbortController(),provider=providerFor(h);
 h.options.provider={...provider,delete:async(object,opts)=>{await provider.delete(object,opts);controller.abort();}};
 await assert.rejects(resumeRuntimeObjectRetirement({...h.options,signal:controller.signal}),error('cancelled'));
 assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'pending');await resumeRuntimeObjectRetirement(h.options);
 assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'deleted');
});
test('provider-only retirement preserves an admitted range response through actual cache-file EOF',async()=>{
 const h=await retirementHarness(),bytes=Buffer.alloc(180000,7),sha256=createHash('sha256').update(bytes).digest('hex'),old=h.options.objects[0];
 const object={...old,sha256,size:bytes.length,pathname:old.pathname.replace(old.sha256,sha256)};
 const value=h.options.preimage.value;Object.assign(value.layout.files[0],{sha256,size:bytes.length});Object.assign(value.blobIndex.files[0],{sha256,size:bytes.length,storage:object});
 h.options.preimage.revision=runtimeCatalogRevision(value);h.options.objects=[object];
 h.options.expectedPlan=(await planRuntimeObjectRetirement(h.options)).plan;
 const cache=await mkdtemp(join(tmpdir(),'runtime-retirement-eof-'));let present=true;
 try{
  const client={get:async pathname=>present?{statusCode:200,stream:new Response(bytes).body,blob:{pathname,url:'https://fixture.private.blob.vercel-storage.com/'+pathname,contentType:'video/mp4',size:bytes.length}}:null};
  const store=createBlobMediaStore({clientFactory:async()=>client,defaultCacheDir:cache});
  const response=await store.getPrivateMedia(object,new Request('https://fixture.invalid/video',{headers:{Range:'bytes=5-179999'}}),{env:{BLOB_READ_WRITE_TOKEN:'isolated-test'}});
  assert.equal(response.status,206);const reader=response.body.getReader(),first=await reader.read();assert.equal(first.done,false);
  await markRuntimeObjectsPending(h.options);
  await resumeRuntimeObjectRetirement({...h.options,provider:{verifyStore:async()=>h.options.storeId,head:async()=>present?object:null,delete:async()=>{present=false;}}});
  const chunks=[Buffer.from(first.value)];for(;;){const part=await reader.read();if(part.done)break;chunks.push(Buffer.from(part.value));}
  assert.deepEqual(Buffer.concat(chunks),bytes.subarray(5));assert.equal(present,false);
 }finally{await rm(cache,{recursive:true,force:true});}
});
