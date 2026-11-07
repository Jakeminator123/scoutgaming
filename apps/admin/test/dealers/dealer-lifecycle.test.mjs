import { createLegacyProject } from '../fixtures/legacy-project.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {addDealer,createSeedProject,defaultPresentationLane,validateProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {lifecycleProject,changeDealerLifecycle,assertLifecyclePackages,checkDealerArchive} from '../../lib/dealers/dealer-lifecycle.mjs';
import {combinedPool} from '../fixtures/lifecycle-pool.mjs';
import {cloudPresentationFixture} from '../fixtures/cloud-presentation.mjs';
import {createOperatorStore} from '../../../../packages/operators/server/operator-store.mjs';
import {withPackagePresentation,readPackagePresentation} from '../../../../packages/presentation/server/presentation-package.mjs';
import {createStudioDealerApi} from '../../lib/studio-dealer-api.mjs';
import {createStudioMediaApi} from '../../lib/studio-media-api.mjs';
import {checkPermanentMediaDeletion,createStudioMediaDeletion} from '../../lib/studio-media-deletion.mjs';
import {createStudioRepository} from '../../../../packages/studio-registry/server/document-repository.mjs';
import {validateStudioMedia,StudioStorageError} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {createStudioMemoryPool} from '../../../../test/fixtures/studio-memory-pool.mjs';
import {readRuntimeCatalogFixture,runtimeCatalogJsonFixture} from '../../../../test/fixtures/runtime-media-catalog.mjs';
import {seedSavedVideoProject} from '../fixtures/video-dealer-project.mjs';
import {savedVideoDealerOwnership} from '../../../../packages/studio-registry/server/video-dealer-registration.mjs';
import {wrapNativePresentationRepository} from '../../lib/presentation-runtime-readiness.mjs';
import {presentationCapabilitiesForVersion} from '../../../../packages/presentation/capability-contract.mjs';
import {createNativePresentationMutationTransaction} from '../../lib/studio-native-runtime.mjs';
import {defaultCompositionSettings,defaultBlackjackTableGeometry} from '../../../../packages/presentation/contracts/composition-settings.mjs';
import {layerAssetPath} from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import {withoutPresentationLanes} from '../../lib/dealers/dealer-archive-impact.mjs';
import {nativeRoomMaterialFixture} from '../../../../test/fixtures/native-room-game-material.mjs';
const scope={environment:'test',workspaceId:'lifecycle'},origin='https://studio.example.invalid';
const config={scope,apiBase:'/api/admin',allowedOrigins:['https://public.example.invalid',origin],publicHosts:['public.example.invalid',new URL(origin).host]};
const id='00000000-0000-4000-8000-000000000001',oldId='00000000-0000-4000-8000-000000000002',sha='a'.repeat(64);
const media=(key=id,archived=false)=>({id:key,sha256:sha,size:32,contentType:'video/mp4',pathname:`croupier/media/dealers/paow/review/uploads/${key}/${sha}.mp4`,classification:{dealerId:'paow',eventId:'idle.ready',kind:'idle',role:'alternative',situation:'',label:'Clip',notes:'',...(archived?{archived:true}:{})}});
const req=(path,body,headers={})=>new Request(origin+path,{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json',...headers},body:JSON.stringify(body)});
async function fixture({bind=false,categories=false}={}){
 const pool=createStudioMemoryPool();
 // This isolated fixture has no operators; historical packages stay in the separate purge fixture.
 const connect=pool.connect.bind(pool);pool.connect=async()=>{const client=await connect(),query=client.query.bind(client);
  client.query=(sql,values)=>sql.includes('/* operator-store:list-operators */')||sql.includes('/* studio:material-persisted-rooms */')
   ?Promise.resolve({rows:[]}):query(sql,values);return client;};
 const repository=createStudioRepository({pool,scope});
 const project=addDealer(createSeedProject(),'paow','PAOW');
 if(bind)project.lines.find(row=>row.dealerId==='paow'&&row.eventId==='idle.ready').variants[0].videoGenerationId=id;
 if(categories)project.dealerSets=[{id:'paow-clips',name:'PAOW klipp',dealerId:'paow',clipIds:[id],archived:false}];
 seedSavedVideoProject(pool,scope,project);
 await repository.initializeDocument('administration',{value:{},actor:'operator'});
 await repository.registerMedia(media(),{actor:'operator'});await repository.registerMedia(media(oldId,true),{actor:'operator'});
 const context={repository,config,mutationTransaction:async work=>work(),authorize:async()=>({user:'Admin',role:'admin',scope}),videoRegistry:async()=>({videos:await repository.listMedia()})};
 const operation=(archived,expectedRevision=project.revision)=>({dealerId:'paow',archived,expectedRevision});
 const change=async(body=operation(true),extras={})=>{
  if(body.archived&&body.impactToken===undefined){const {impact}=await checkDealerArchive({repository,body:{dealerId:body.dealerId,expectedRevision:body.expectedRevision}});body={...body,impactToken:impact.token};}
  return changeDealerLifecycle({...context,body,stillAuthorized:async()=> 'Admin',...extras});
 };
 const archiveBody={...operation(true),impactToken:(await checkDealerArchive({repository,body:{dealerId:'paow',expectedRevision:project.revision}})).impact.token};
 return {pool,repository,project,context,operation,change,archiveBody};
}

// Six ordinary uploads owned by the seed dealer, beside a project-level idle policy for that dealer.
const ownedMedia=(index,[eventId,situation,kind])=>{
 const key=`00000000-0000-4000-8000-0000000001${String(index).padStart(2,'0')}`,sha256='bcdef9'[index].repeat(64);
 return {id:key,sha256,size:32,contentType:'video/mp4',pathname:`croupier/media/dealers/astrid/review/uploads/${key}/${sha256}.mp4`,
  classification:{dealerId:'astrid',eventId,kind,role:'alternative',situation,label:`Klipp ${index+1}`,notes:''}};
};
async function ownedMediaFixture({bind=false}={}){
 const f=await fixture(),project=structuredClone(f.project),records=[['deal.player.left','box0','action'],['deal.player.left','box1','action'],['deal.player.centre','box3','action'],
  ['idle.ready','','idle'],['idle.ready','','idle'],['idle.ready','','idle']].map((row,index)=>ownedMedia(index,row));
 records.at(-1).classification.archived=true;
 // The project-level policy's exact ID deliberately has no media_records row.
 project.idlePolicy={schemaVersion:1,familyId:'astrid/idle.ready/ready',base:[{videoId:'11111111-1111-4111-8111-111111111111',weight:100,durationMs:1000}],variants:[]};
 project.lines.find(row=>row.dealerId==='astrid'&&row.eventId==='idle.ready').variants[0].videoGenerationId=project.idlePolicy.base[0].videoId;
 project.dealerIdlePolicies=[{dealerId:'paow',policy:{...structuredClone(project.idlePolicy),familyId:'paow/idle.ready/ready',base:[{videoId:id,weight:100,durationMs:1000}]}}];
 if(bind)project.lines.find(row=>row.dealerId==='astrid'&&row.eventId===records[0].classification.eventId).variants[0].videoGenerationId=records[0].id;
 seedSavedVideoProject(f.pool,scope,project);
 for(const row of records)await f.repository.registerMedia(row,{actor:'operator'});
 const operation=(archived,expectedRevision=project.revision)=>({dealerId:'astrid',archived,expectedRevision});
 return {...f,project,records,operation,change:(body=operation(true),extras={})=>f.change(body,extras)};
}

test('dealer archive/restore preserves exact uploads and moves its project-level idle policy without touching other policies',async()=>{
 const f=await ownedMediaFixture({bind:true}),before=structuredClone(f.project),descriptors=[];
 const archived=await f.change(undefined,{mutationTransaction:async(work,options)=>{descriptors.push(...options.presentationMutation);return work();}});
 const entry=archived.dealerTrash[0];assert.equal(archived.idlePolicy,undefined);assert.deepEqual(entry.globalIdlePolicy,before.idlePolicy);
 assert.deepEqual(archived.dealerIdlePolicies,before.dealerIdlePolicies);assert.deepEqual(entry.activeMediaIds.sort(),f.records.filter(row=>!row.classification.archived).map(row=>row.id).sort());
 assert.equal(descriptors.filter(row=>row.metadata?.dealerId==='astrid').length,6);
 const restored=await f.change(f.operation(false,archived.revision));
 assert.deepEqual(restored.idlePolicy,before.idlePolicy);assert.deepEqual(restored.dealerIdlePolicies,before.dealerIdlePolicies);
 const byDealer=rows=>[...rows].sort((a,b)=>`${a.dealerId??a.id}/${a.eventId??''}`.localeCompare(`${b.dealerId??b.id}/${b.eventId??''}`));
 assert.deepEqual(byDealer(restored.lines),byDealer(before.lines));assert.deepEqual(byDealer(restored.dealers),byDealer(before.dealers));
 for(const original of f.records){const {revision,updatedAt,...row}=await f.repository.getMedia(original.id);assert.deepEqual(row,{...original,classification:{...original.classification,archived:original.classification.archived??false}});}
 assert.equal((await f.repository.getMedia(id)).classification.archived,undefined);
});

test('a cascade failure or stale restore rolls back the document, every media row and audit',async()=>{
 const f=await ownedMediaFixture(),before=f.pool.snapshot();f.pool.failNext('classify-media');
 await assert.rejects(f.change());assert.deepEqual(f.pool.snapshot(),before);
 const archived=await f.change(),snapshot=f.pool.snapshot();
 await assert.rejects(f.change(f.operation(false)),{code:'studio_conflict'});assert.deepEqual(f.pool.snapshot(),snapshot);
 f.pool.failNext('classify-media');await assert.rejects(f.change(f.operation(false,archived.revision)));assert.deepEqual(f.pool.snapshot(),snapshot);
});
test('dealer archive and restore preserve own exact lines/settings and only restore previously active uploads',async()=>{
 const f=await fixture({bind:true,categories:true}),before=structuredClone(f.project);
 const archived=await f.change();
 assert.equal(archived.dealers.some(row=>row.id==='paow'),false);
 assert.deepEqual(archived.dealerTrash[0].activeMediaIds,[id]);
 assert.equal(archived.dealerSets,undefined);assert.deepEqual(archived.dealerTrash[0].dealerSets,before.dealerSets);
 assert.deepEqual(archived.dealerTrash[0].lines,before.lines.filter(row=>row.dealerId==='paow'));
 assert.equal((await f.repository.getMedia(id)).classification.archived,true);
 assert.deepEqual([...(await savedVideoDealerOwnership(f.repository)).trash],['paow']);
 const restored=await f.change(f.operation(false,archived.revision));
 assert.deepEqual(restored.lines,before.lines);assert.deepEqual(restored.dealers,before.dealers);
 assert.equal(restored.dealerTrash.length,0);
 assert.deepEqual(restored.dealerSets,before.dealerSets);
 assert.equal((await f.repository.getMedia(id)).classification.archived,false);
 assert.equal((await f.repository.getMedia(oldId)).classification.archived,true);
});
test('ordinary PUT cannot forge/change trash or remove a dealer owning clips, even when bindings were removed',async()=>{
 const f=await fixture();const next=structuredClone(f.project);next.dealers=next.dealers.filter(row=>row.id!=='paow');next.lines=next.lines.filter(row=>row.dealerId!=='paow');
 await assert.rejects(f.repository.saveDocument('project',{value:next,expectedRevision:f.project.revision,actor:'Admin'}),{code:'studio_dealer_lifecycle_required'});
 const forged=lifecycleProject(f.project,{dealerId:'paow',archived:true,records:await f.repository.listMedia()});
 await assert.rejects(f.repository.saveDocument('project',{value:forged,expectedRevision:f.project.revision,actor:'Admin'}),{code:'studio_dealer_lifecycle_required'});
});
test('archive automatically disables speech and moves affected compositions while keeping historical administration',async()=>{
 const f=await fixture();f.project.dealers.at(-1).speechProfile={schemaVersion:2,state:'enabled',voice:{provider:'elevenlabs',voiceId:'original',modelId:'eleven_v3'},reference:{kind:'video-frame',videoId:id,sha256:sha,offsetMs:0}};
 f.project.lanes=[defaultPresentationLane('paow')];seedSavedVideoProject(f.pool,scope,f.project);
 const doc=await f.repository.readDocument('administration');await f.repository.saveDocument('administration',{value:{genLandings:{dealer:'paow'}},expectedRevision:doc.revision,actor:'Admin'});
 const archived=await f.change();assert.deepEqual(archived.lanes,[]);assert.equal(archived.dealerTrash[0].dealer.speechProfile.state,'preparation');assert.equal(archived.dealerTrash[0].compositions.length,1);
 const restored=await f.change(f.operation(false,archived.revision));assert.equal(restored.dealers.at(-1).speechProfile.state,'preparation');assert.deepEqual(restored.lanes,f.project.lanes);
 assert.deepEqual((await f.repository.readDocument('administration')).value,{genLandings:{dealer:'paow'},rooms:[]});
});

test('historical packages never block reversible archive but still block permanent removal',async()=>{
 for(const pack of [{lanes:'[]',branding:JSON.stringify({dealer:'paow'})},{lanes:'[]',branding:'invalid'}]){
  const f=await fixture();f.pool.packages=[pack];const archived=await f.change();assert.equal(archived.dealerTrash.length,1);
  assert.throws(()=>assertLifecyclePackages([pack],{dealerId:'paow'}));
 }
});

test('speech proof actors are not dealer references, while their published dealer and media remain protected',()=>{
 for(const speechSchemaVersion of [1,2]){
  const f=nativeRoomMaterialFixture({dealerId:'paow',speechSchemaVersion,capture:false});
  const speech=f.presentation.playback.media.find(row=>row.classification.recordedSpeech).classification.recordedSpeech;
  for(const proof of [speech.review,speech.recording??speech.source]){
   proof.by='jakob';f.recapture();
   const pack=f.input.package,before=structuredClone(pack);
   assert.doesNotThrow(()=>assertLifecyclePackages([pack],{dealerId:'jakob'}));
   assert.throws(()=>assertLifecyclePackages([pack],{dealerId:'paow'}),{code:'studio_dealer_published'});
   assert.throws(()=>assertLifecyclePackages([pack],{mediaIds:[f.presentation.playback.media[0].id]}),{code:'studio_media_published'});
   assert.throws(()=>assertLifecyclePackages([{...pack,branding:{...pack.branding,dealer:'jakob'}}],{dealerId:'jakob'}),{code:'studio_dealer_published'});
   assert.deepEqual(pack,before,'checks preserve all published audit evidence');
   proof.by='unit-test-fixture';
  }
 }
});

test('concurrent archive attempts have one winner and stale restoration has no partial success',async()=>{
 const f=await fixture();const results=await Promise.allSettled([f.change(),f.change()]);assert.equal(results.filter(row=>row.status==='fulfilled').length,1);
 const before=f.pool.snapshot();await assert.rejects(f.change(f.operation(false)),{code:'studio_conflict'});assert.deepEqual(f.pool.snapshot(),before);
});
test('a failure after the first media change rolls back all media, document, history and audit changes',async()=>{
 const f=await fixture();const before=f.pool.snapshot();f.pool.failNext('history');await assert.rejects(f.change());assert.deepEqual(f.pool.snapshot(),before);
});

test('repository outer transaction rolls back a saved trash snapshot when later media classification fails',async()=>{
 const f=await fixture({categories:true}),before=f.pool.snapshot();
 const records=await f.repository.listMedia();
 const next=lifecycleProject(f.project,{dealerId:'paow',archived:true,records});
 f.pool.failNext('classify-media');
 const callStart=f.pool.calls.length;
 await assert.rejects(f.repository.transaction(async()=>{
  await f.repository.saveDealerLifecycle(next,{expectedRevision:f.project.revision,actor:'Admin'});
  assert.equal((await f.repository.readDocument('project')).value.dealers.some(row=>row.id==='paow'),false);
  const row=await f.repository.getMedia(id);
  await f.repository.classifyMedia(id,{sha256:row.sha256,expectedRevision:row.revision,metadata:{...row.classification,archived:true},actor:'Admin'});
 }));
 assert.deepEqual(f.pool.snapshot(),before);
 const calls=f.pool.calls.slice(callStart);
 assert.ok(calls.some(row=>row.marker==='save-document'));
 assert.ok(calls.some(row=>row.marker==='classify-media'));
 assert.ok(calls.some(row=>row.sql==='ROLLBACK'));
 assert.equal(calls.filter(row=>row.sql==='COMMIT').length,0);
 assert.equal(new Set(calls.map(row=>row.client)).size,1);
});
test('replayed upload grants and individual restore cannot reactivate a trashed dealer',async()=>{
 const f=await fixture();await f.change();const api=createStudioMediaApi(f.context),row=await f.repository.getMedia(id),before=f.pool.snapshot();
 await assert.rejects(f.repository.registerMedia(media(),{actor:'Admin'}),{code:'studio_dealer_archived'});
 const response=await api.handle(req('/api/videos/archive',{id,sha256:sha,previous:row.classification,archived:false}));assert.equal(response.status,422);assert.deepEqual(f.pool.snapshot(),before);
});
test('missing or changed media makes whole dealer restore conflict',async()=>{
 const f=await fixture();const archived=await f.change(),row=await f.repository.getMedia(id);
 await f.repository.classifyMedia(id,{sha256:sha,expectedRevision:row.revision,metadata:{...row.classification,archived:false},actor:'server-fixture'});
 const before=f.pool.snapshot();await assert.rejects(f.change(f.operation(false,archived.revision)),{code:'studio_dealer_restore_conflict'});assert.deepEqual(f.pool.snapshot(),before);
});
test('authenticated lifecycle API returns project and inventory; cross-site, role and auth changes fail closed',async()=>{
 const f=await fixture();const response=await createStudioDealerApi(f.context).handle(req('/api/dealers/archive',f.archiveBody));assert.equal(response.status,200);const body=await response.json();assert.equal(body.project.dealerTrash.length,1);assert.equal(body.inventory.videos.length,2);
 for(const mode of ['cross-site','reader','changed']){
  const g=await fixture();let calls=0;const context={...g.context,authorize:async()=>({scope,user:mode==='changed'&&calls++?'Other':'Admin',role:mode==='reader'?'reader':'admin'})};const before=g.pool.snapshot();
  const failed=await createStudioDealerApi(context).handle(req('/api/dealers/archive',g.archiveBody,mode==='cross-site'?{origin:'https://evil.invalid'}:{}));assert.equal(failed.status,403);assert.deepEqual(g.pool.snapshot(),before);
 }
});
test('purge checks explicitly reject referenced history and do not mistake zero scoped matches for full coverage',async()=>{
 const f=await fixture();let row=await f.repository.getMedia(oldId);const input={id:oldId,sha256:sha,expectedRevision:row.revision};const before=f.pool.snapshot();
 assert.deepEqual(verdict(await checkPermanentMediaDeletion(f.repository,input)),{allowed:false,reason:'studio_media_delete_coverage_incomplete'});assert.deepEqual(f.pool.snapshot(),before);
 const api=createStudioMediaApi(f.context);assert.equal((await api.handle(req('/api/videos/delete-check',input))).status,200);
 const deleted=await api.handle(req('/api/videos/delete',input));assert.equal(deleted.status,503);assert.equal((await deleted.json()).code,'studio_media_delete_coverage_incomplete');assert.deepEqual(f.pool.snapshot(),before);
 const g=await fixture({bind:true});await g.change();row=await g.repository.getMedia(id);
 assert.deepEqual(verdict(await checkPermanentMediaDeletion(g.repository,{id,sha256:sha,expectedRevision:row.revision})),{allowed:false,reason:'studio_media_in_use'});
});
test('tombstones validate only archived uploads, block registration and cannot be forged as normal classification',async()=>{
 const pending={...media(id,true),deletion:{state:'pending',requestedAt:'2026-10-11T20:00:00.000Z'}};
 assert.equal(validateStudioMedia(pending).deletion.state,'pending');assert.throws(()=>validateStudioMedia({...pending,classification:{...pending.classification,archived:false}}));assert.throws(()=>validateStudioMedia({...pending,deletion:{...pending.deletion,secret:'unrecognized'}}));
 const f=await fixture();await assert.rejects(f.repository.registerMedia(pending,{actor:'Admin'}),{code:'studio_media_deletion_pending'});
});
test('trash ids cannot be reused and malformed saved snapshots fail validation',async()=>{
 const f=await fixture(),archived=await f.change();assert.throws(()=>addDealer(archived,'paow','Duplicate'));
 for(const mutate of [entry=>entry.activeMediaIds.push('not-uuid'),entry=>entry.lines.pop(),entry=>entry.dealer.id='astrid',entry=>entry.schemaVersion=3]){const copy=structuredClone(archived);mutate(copy.dealerTrash[0]);assert.throws(()=>validateProject(copy));}
});
test('runtime capability v7 is required before cascade trash document SQL mutation',async()=>{
 const f=await fixture(),next=lifecycleProject(f.project,{dealerId:'paow',archived:true,records:await f.repository.listMedia()});
 for(const version of [6,7]){let mutations=0,fetches=0;const repo={saveDocument:async()=>mutations++};const wrapped=wrapNativePresentationRepository(repo,{env:{CROUPIER_BACKEND_ORIGIN:'https://render.example.invalid'},fetchImpl:async(_url,options)=>{fetches++;assert.equal(options.headers['X-Presentation-Capability-Version'],'7');return Response.json(presentationCapabilitiesForVersion(version));}});
 if(version===6)await assert.rejects(wrapped.saveDocument('project',{value:next}));else await wrapped.saveDocument('project',{value:next});assert.equal(mutations,version===7?1:0);assert.equal(fetches,1);}
});

test('public rewrite and Next stripped basePath reach the same dealer lifecycle route',async()=>{
 for(const path of ['/api/dealers/archive','/admin-app/api/dealers/archive']){
  const f=await fixture();const context={...f.context,config:{...config,apiBase:'/admin-app/api/admin',authBase:'/admin-app/api/auth'}};
  const response=await createStudioDealerApi(context).handle(req(path,f.archiveBody));
  assert.equal(response.status,200);
 }
});

// The clip check's decision; the consequence fields (affects, keeps, requires) are asserted where they matter.
const verdict=value=>({allowed:value.allowed,...(value.reason?{reason:value.reason}:{}),...(value.retryAfterMs?{retryAfterMs:value.retryAfterMs}:{})});
function deletionFixture(f,{now=Date.now,del=async()=>{},readIndex=()=>new Map(),mutationTransaction=f.context.mutationTransaction}={}){
 return createStudioMediaDeletion({repository:f.repository,mutationTransaction,now,readIndex,
  env:{BLOB_READ_WRITE_TOKEN:'fake-fixture-token'},options:{blobClient:{del}}});
}
const deletionInput=row=>({id:row.id,sha256:row.sha256,expectedRevision:row.revision});

test('single-media purge keeps authorization, CAS and exact reference ownership gates',async()=>{
 for(const guard of ['authorization','revision','hash','document-id','document-path','package','journal','catalog-id','catalog-path','coverage','grant']){
  const f=await ownedMediaFixture(),original=f.records[0];let row=await f.repository.getMedia(original.id),calls=0;
  row=await f.repository.classifyMedia(row.id,{...deletionInput(row),metadata:{...row.classification,archived:true},actor:'Admin'});
  const other=createStudioRepository({pool:f.pool,scope:{...scope,workspaceId:'other'}});
  if(guard.startsWith('document-'))await other.initializeDocument('administration',{value:{genLandings:{file:guard==='document-id'?row.id:row.pathname}},actor:'other'});
  if(guard==='package')f.pool.packages=[{environment_id:'other',workspace_id:'elsewhere',operator_id:'foreign',package_revision:1,games:'[]',tables:'[]',rooms:'[]',published_at_ms:1,lanes:'[]',branding:JSON.stringify({logo:row.pathname})}];
  if(guard==='journal')f.pool.journalOwners=[{source:'forge-profile',environment_id:'other',workspace_id:'elsewhere',value:{referenceMediaId:row.id}}];
  if(guard.startsWith('catalog-'))f.pool.seedRuntimeCatalog(other.scope,runtimeCatalogJsonFixture({media:guard==='catalog-id'?row.id:row.pathname}));
  if(guard==='coverage')f.pool.speechActivity={live_lease:true};
  const service=deletionFixture(f,{del:async()=>calls++,...(guard==='grant'?{now:()=>Date.parse(row.updatedAt)+1}:{})});
  const before=f.pool.snapshot(),body={...deletionInput(row),...(guard==='revision'?{expectedRevision:'stale'}:{}),...(guard==='hash'?{sha256:'f'.repeat(64)}:{})};
  const code=({authorization:'studio_request_rejected',revision:'studio_conflict',hash:'studio_conflict',
   'document-id':'studio_media_in_use','document-path':'studio_media_in_use',package:'studio_media_published',journal:'studio_media_in_use',
   'catalog-id':'studio_media_in_use','catalog-path':'studio_media_in_use',coverage:'studio_media_delete_coverage_incomplete'})[guard];
  // Ta bort (Q7): an open upload grant only postpones the bytes; the clip is withdrawn now and the drain purges it later.
  if(guard==='grant'){
   const result=await service.remove(body,{stillAuthorized:async()=> 'Admin'});
   assert.equal(result.cleanupPending,true);assert.equal((await f.repository.getMedia(row.id)).deletion.state,'pending');assert.equal(calls,0,guard);
   continue;
  }
  await assert.rejects(service.remove(body,{stillAuthorized:async()=>{if(guard==='authorization')throw new StudioStorageError('studio_request_rejected',403);return 'Admin';}}),{code},guard);
  assert.equal(calls,0,guard);assert.deepEqual(f.pool.snapshot(),before,guard);
 }
});

test('a pending commit fences cross-scope reimports and restore even when authorization disappears before Blob',async()=>{
 const f=await ownedMediaFixture(),original=f.records[0];let row=await f.repository.getMedia(original.id),calls=0,auth=0;
 row=await f.repository.classifyMedia(row.id,{...deletionInput(row),metadata:{...row.classification,archived:true},actor:'Admin'});
 const service=deletionFixture(f,{del:async path=>{calls++;assert.equal(path,original.pathname);assert.equal((await f.repository.getMedia(row.id)).deletion.state,'pending');}});
 await assert.rejects(service.remove(deletionInput(row),{stillAuthorized:async()=>{if(++auth>1)throw Object.assign(Error('revoked'),{code:'revoked',statusCode:403});return 'Admin';}}),{code:'revoked'});
 assert.equal(calls,0);
 const pending=await f.repository.getMedia(row.id);assert.equal(pending.deletion.state,'pending');
 const other=createStudioRepository({pool:f.pool,scope:{...scope,workspaceId:'late-import'}});
 for(const state of ['pending','deleted']){
  const current=await f.repository.getMedia(row.id);assert.equal(current.deletion.state,state);
  await assert.rejects(other.registerMedia(original,{actor:'late-import'}),{code:'studio_media_owned_elsewhere'});
  await assert.rejects(f.repository.classifyMedia(row.id,{...deletionInput(current),metadata:{...original.classification,archived:false},actor:'Admin'}),{code:'studio_media_deletion_pending'});
  if(state==='pending')await service.remove(deletionInput(pending),{stillAuthorized:async()=> 'Admin'});
 }
 assert.equal(calls,1);
});
test('real deletion adapter commits tombstone and project fence before fakeBlob, then completes without deleting the row',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId),projectRevision=f.project.revision;let deletes=0;
 const service=deletionFixture(f,{del:async path=>{
  deletes++;assert.equal(path,row.pathname);const pending=await f.repository.getMedia(oldId);
  assert.equal(pending.deletion.state,'pending');const saved=await f.repository.readDocument('project');assert.notEqual(saved.revision,projectRevision);assert.deepEqual(saved.value.dealerTrash,[]);
 }});
 assert.deepEqual(verdict(await service.check(deletionInput(row))),{allowed:true});
 await service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'});
 assert.equal((await f.repository.getMedia(oldId)).deletion.state,'deleted');assert.equal(deletes,1);
 await assert.rejects(f.repository.registerMedia(media(oldId,true),{actor:'Admin'}),{code:'studio_media_deletion_pending'});
 const deleted=await f.repository.getMedia(oldId);await assert.rejects(f.repository.classifyMedia(oldId,{sha256:sha,expectedRevision:deleted.revision,metadata:media(oldId).classification,actor:'Admin'}),{code:'studio_media_deletion_pending'});
});
test('provider error leaves an irreversible pending record, retry uses the same exact object and completes',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId);let calls=0;
 const service=deletionFixture(f,{del:async path=>{assert.equal(path,row.pathname);if(++calls===1)throw Error('private provider detail');}});
 await assert.rejects(service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'}),{code:'studio_media_delete_failed'});
 const pending=await f.repository.getMedia(oldId);assert.equal(pending.deletion.state,'pending');assert.deepEqual(verdict(await service.check(deletionInput(pending))),{allowed:true});
 await service.remove(deletionInput(pending),{stillAuthorized:async()=> 'Admin'});assert.equal(calls,2);assert.equal((await f.repository.getMedia(oldId)).deletion.state,'deleted');
});
test('post-provider DB failure is retryable while pending remains authoritative',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId);let calls=0;
 const service=deletionFixture(f,{del:async()=>{if(++calls===1)f.pool.failNext('classify-media');}});
 await assert.rejects(service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'}));
 const pending=await f.repository.getMedia(oldId);assert.equal(pending.deletion.state,'pending');
 await service.remove(deletionInput(pending),{stillAuthorized:async()=> 'Admin'});assert.equal((await f.repository.getMedia(oldId)).deletion.state,'deleted');
});
test('live upload grants hold the bytes for the full 15-minute window; the clip itself is withdrawn at once',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId);let calls=0;const at=Date.parse(await f.repository.mediaRegisteredAt(oldId));
 const early=deletionFixture(f,{now:()=>at+899999,del:async()=>calls++});
 const check=await early.check(deletionInput(row));
 assert.deepEqual(verdict(check),{allowed:true,retryAfterMs:1});assert.equal(check.cleanupPending,true);assert.deepEqual(check.physicalBlockers,['studio_media_upload_grant_active']);
 assert.deepEqual(verdict(await deletionFixture(f,{now:()=>at+900000}).check(deletionInput(row))),{allowed:true});
 const result=await early.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'});
 assert.equal(result.cleanupPending,true);assert.equal(calls,0);assert.equal((await f.repository.getMedia(oldId)).deletion.state,'pending');
 // The drain waits for the grant, then purges the exact object once.
 await early.drain({stillAuthorized:async()=> 'Admin'});assert.equal(calls,0);
 await deletionFixture(f,{now:()=>at+900000,del:async()=>calls++}).drain({stillAuthorized:async()=> 'Admin'});
 assert.equal(calls,1);assert.equal((await f.repository.getMedia(oldId)).deletion.state,'deleted');
});
test('an old historical binding does not own bytes; restoring it after deletion fails current guards',async()=>{
 const f=await fixture({bind:true}),next=structuredClone(f.project);next.lines.find(row=>row.dealerId==='paow'&&row.eventId==='idle.ready').variants[0].videoGenerationId=null;
 const saved=await f.repository.saveDocument('project',{value:next,expectedRevision:f.project.revision,actor:'Admin'});
 let row=await f.repository.getMedia(id);row=await f.repository.classifyMedia(id,{expectedRevision:row.revision,sha256:sha,metadata:{...row.classification,archived:true},actor:'Admin'});
 const service=deletionFixture(f);assert.deepEqual(verdict(await service.check(deletionInput(row))),{allowed:true});await service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'});
 const current=await f.repository.readDocument('project'),old={...f.project,dealerTrash:[]};
 await assert.rejects(f.repository.saveDocument('project',{value:old,expectedRevision:current.revision,actor:'Admin'}),{code:'studio_media_in_use'});
});
test('purging an unused trash clip only removes its restore bookkeeping and still allows dealer restoration',async()=>{
 const f=await fixture(),archived=await f.change(),row=await f.repository.getMedia(id),service=deletionFixture(f);
 assert.deepEqual(verdict(await service.check(deletionInput(row))),{allowed:true});await service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'});
 const current=await f.repository.readDocument('project');assert.deepEqual(current.value.dealerTrash[0].activeMediaIds,[]);
 const restored=await f.change(f.operation(false,current.revision));assert.equal(restored.dealers.at(-1).id,'paow');assert.equal((await f.repository.getMedia(id)).deletion.state,'deleted');
 const archivedAgain=await f.change(f.operation(true,restored.revision));assert.deepEqual(archivedAgain.dealerTrash[0].activeMediaIds,[]);
});
test('any current document or published package in another scope blocks purge',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId),service=deletionFixture(f);
 const other=createStudioRepository({pool:f.pool,scope:{...scope,workspaceId:'other'}}),foreign=addDealer(createSeedProject(),'paow','PAOW');foreign.lines.find(line=>line.dealerId==='paow'&&line.eventId==='idle.ready').variants[0].videoGenerationId=oldId;
 await other.initializeDocument('project',{value:foreign,actor:'Admin'});
 assert.deepEqual(verdict(await service.check(deletionInput(row))),{allowed:false,reason:'studio_media_in_use'});
 const g=await fixture(),grow=await g.repository.getMedia(oldId);g.pool.packages=[{environment_id:'other',workspace_id:'elsewhere',operator_id:'foreign',package_revision:1,games:'[]',tables:'[]',rooms:'[]',published_at_ms:1,lanes:'[]',branding:JSON.stringify({logo:grow.pathname})}];
 assert.deepEqual(verdict(await deletionFixture(g).check(deletionInput(grow))),{allowed:false,reason:'studio_media_published'});
});
test('cross-scope registration cannot create another owner or resurrect a tombstone',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId),other=createStudioRepository({pool:f.pool,scope:{...scope,workspaceId:'other'}});
 await assert.rejects(other.registerMedia(media(oldId,true),{actor:'Admin'}),{code:'studio_media_owned_elsewhere'});
 await deletionFixture(f).remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'});
 await assert.rejects(other.registerMedia(media(oldId,true),{actor:'Admin'}),{code:'studio_media_owned_elsewhere'});
});

test('exact journal references across scopes block purge; unrelated prose and bare hashes do not',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId),service=deletionFixture(f);
 for(const source of ['forge-profile','forge-job','speech-reply','speech-package']){
  for(const value of [{referenceMediaId:row.id},{media:{video:{pathname:row.pathname}}}]){
   f.pool.journalOwners=[{source,environment_id:'elsewhere',workspace_id:'other',owner_id:'owner',value}];
   assert.deepEqual(verdict(await service.check(deletionInput(row))),{allowed:false,reason:'studio_media_in_use'},source);
  }
 }
 f.pool.journalOwners=[{source:'forge-job',value:{dealerId:'paow',sha256:row.sha256,notes:`old media ${row.id}`}}];
 assert.deepEqual(verdict(await service.check(deletionInput(row))),{allowed:true});
});

test('unattributed live speech is incomplete coverage; old spent stream keys are not session ownership',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId),service=deletionFixture(f);
 for(const key of ['open_session','live_lease','unresolved_fullfile']){
  f.pool.speechActivity={[key]:true};let deleted=0;
  assert.deepEqual(verdict(await service.check(deletionInput(row))),{allowed:false,reason:'studio_media_delete_coverage_incomplete'});
  await assert.rejects(deletionFixture(f,{del:async()=>deleted++}).remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'}),{code:'studio_media_delete_coverage_incomplete'});
  assert.equal(deleted,0);assert.equal((await f.repository.getMedia(oldId)).deletion,undefined);
 }
 f.pool.speechActivity={};
 f.pool.journalOwners=Array.from({length:56},()=>({source:'speech-package',value:null}));
 assert.deepEqual(verdict(await service.check(deletionInput(row))),{allowed:true});
 const report=await f.repository.inspectMediaDeletion(row);
 assert.equal(report.coverage.boundary,'persisted-exact-media-references');assert.equal(report.coverage.complete,true);
});

test('truncated journal ownership or an unavailable source cannot authorize purge',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId),service=deletionFixture(f);
 f.pool.journalOwners=Array.from({length:101},()=>({source:'speech-reply',value:{id:row.id}}));
 await assert.rejects(service.check(deletionInput(row)),{code:'studio_media_delete_coverage_incomplete'});
 f.pool.journalOwners=[];f.pool.failNext('media-journal-owners');
 await assert.rejects(service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'}));
 assert.equal((await f.repository.getMedia(oldId)).deletion,undefined);
});
test('unknown bank index or an upload pointer inside it cannot authorize deletion',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId);let calls=0;
 for(const readIndex of [()=>null,()=>{throw Error('missing index');},()=>new Map([['copy',{storage:{pathname:row.pathname}}]])]){
  const service=deletionFixture(f,{readIndex,del:async()=>calls++}),before=f.pool.snapshot();await assert.rejects(service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'}),{code:'studio_media_delete_coverage_incomplete'});assert.deepEqual(f.pool.snapshot(),before);
 }assert.equal(calls,0);
});

test('default deletion coverage reads Neon every time and has no disk index fallback',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId);
 const env={BLOB_READ_WRITE_TOKEN:'fake-fixture-token'};
 const service=createStudioMediaDeletion({repository:f.repository,mutationTransaction:f.context.mutationTransaction,env,purge:async()=>assert.fail('check must never delete')});
 const before=f.pool.snapshot();
 await assert.rejects(service.check(deletionInput(row)),{code:'studio_media_delete_coverage_incomplete'});
 assert.deepEqual(f.pool.snapshot(),before);
 f.pool.seedRuntimeCatalog(scope,readRuntimeCatalogFixture());
 assert.deepEqual(verdict(await service.check(deletionInput(row))),{allowed:true});
 f.pool.failNext('read-runtime-catalog');
 await assert.rejects(service.check(deletionInput(row)),{code:'studio_media_delete_coverage_incomplete'});
 assert.equal((await f.repository.getMedia(oldId)).deletion,undefined);
});
test('a failed v5 readiness gate or revoked authorization prevents provider calls',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId);let calls=0;
 const service=deletionFixture(f,{del:async()=>calls++,mutationTransaction:async(_work,options)=>{assert.equal(options.presentationMutation.kind,'project');assert.deepEqual(options.presentationMutation.value.dealerTrash,[]);throw Error('readiness');}}),before=f.pool.snapshot();
 await assert.rejects(service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'}));assert.equal(calls,0);assert.deepEqual(f.pool.snapshot(),before);
 const revoked=deletionFixture(f,{del:async()=>calls++});await assert.rejects(revoked.remove(deletionInput(row),{stillAuthorized:async()=>{throw Error('revoked');}}));assert.equal(calls,0);assert.deepEqual(f.pool.snapshot(),before);
});
test('concurrent deletes with the same initial CAS have one winner and one provider request',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId);let calls=0;const service=deletionFixture(f,{del:async()=>calls++});
 const results=await Promise.allSettled([service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'}),service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'})]);
 assert.equal(results.filter(row=>row.status==='fulfilled').length,1);assert.equal(calls,1);
});

test('successful purge API returns the fenced project and current inventory, and old deployment origins are rejected',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId),mediaDeletion=deletionFixture(f);
 const api=createStudioMediaApi({...f.context,mediaDeletion});
 const response=await api.handle(req('/api/videos/delete',deletionInput(row)));assert.equal(response.status,200);
 const body=await response.json();assert.notEqual(body.project.revision,f.project.revision);assert.equal(body.inventory.videos.find(video=>video.id===oldId).deletion.state,'deleted');
 const old=new Request('https://old-deployment.vercel.app/api/videos/delete-check',{method:'POST',headers:{origin,'x-forwarded-host':new URL(origin).host,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(deletionInput(row))});
 assert.equal((await api.handle(old)).status,403);
});
test('losing authorization after pending commit does not call Blob or restore the file',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId);let auth=0,deletes=0;
 const service=deletionFixture(f,{del:async()=>deletes++});
 await assert.rejects(service.remove(deletionInput(row),{stillAuthorized:async()=>{if(++auth>1)throw Error('revoked');return 'Admin';}}));
 assert.equal(deletes,0);assert.equal((await f.repository.getMedia(oldId)).deletion.state,'pending');
});

test('pending clip cleanup never blocks dealer archive',async()=>{
 const f=await fixture(),row=await f.repository.getMedia(oldId),service=deletionFixture(f,{del:async()=>{throw Error('failed');}});
 await assert.rejects(service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'}));
 const current=await f.repository.readDocument('project'),archived=await f.change(f.operation(true,current.revision));
 assert.equal(archived.dealers.some(row=>row.id==='paow'),false);assert.equal((await f.repository.getMedia(oldId)).deletion.state,'pending');
});

const dealerDeleteInput=(project,dealerId='paow')=>({dealerId,expectedRevision:project.revision});
const afterArchive=project=>Date.parse(project.dealerTrash[0].archivedAt)+16*60*1000;
test('whole dealer deletion removes product choices immediately and retries partial physical failures automatically',async()=>{
 const f=await ownedMediaFixture({bind:true}),archived=await f.change(),paths=[];let clock=afterArchive(archived),failOnce=true;
 const service=deletionFixture(f,{now:()=>clock,del:async path=>{paths.push(path);assert.deepEqual((await f.repository.readDocument('project')).value.dealerTrash,[]);if(failOnce){failOnce=false;throw Error('fixture failure');}}});
 assert.deepEqual(await service.checkDealer(dealerDeleteInput(archived,'astrid')),{allowed:true,cleanupPending:true,count:6});
 const removed=await service.removeDealer(dealerDeleteInput(archived,'astrid'),{stillAuthorized:async()=> 'Admin'});
 assert.deepEqual(removed.dealerTrash,[]);assert.equal(paths.length,0);
 for(let i=0;i<8;i++){clock+=16*60*1000;await service.drain({stillAuthorized:async()=> 'Admin'});}
 assert.deepEqual([...new Set(paths)].sort(),f.records.map(row=>row.pathname).sort());
 for(const original of f.records){const {revision,updatedAt,deletion,...row}=await f.repository.getMedia(original.id);assert.equal(deletion.state,'deleted');assert.deepEqual(row,{...original,classification:{...original.classification,archived:true}});}
 assert.equal((await f.repository.getMedia(id)).deletion,undefined);
});

test('whole dealer deletion commits durable tombstones before any provider work',async()=>{
 const f=await fixture({bind:true}),archived=await f.change();let calls=0,clock=afterArchive(archived);
 const service=deletionFixture(f,{now:()=>clock,del:async()=>{calls++;assert.deepEqual((await f.repository.readDocument('project')).value.dealerTrash,[]);assert.ok((await f.repository.listMedia()).every(row=>row.deletion));}});
 const removed=await service.removeDealer(dealerDeleteInput(archived),{stillAuthorized:async()=> 'Admin'});
 assert.equal(calls,0);assert.deepEqual(removed.dealerTrash,[]);assert.ok((await f.repository.listMedia()).every(row=>row.deletion.state==='pending'));
 await f.repository.saveDocument('project',{value:addDealer(removed,'paow','New empty PAOW'),expectedRevision:removed.revision,actor:'Admin'});
 clock+=16*60*1000;await service.drain({stillAuthorized:async()=> 'Admin'});
 assert.equal(calls,2);assert.ok((await f.repository.listMedia()).every(row=>row.deletion.state==='deleted'));
});

test('foreign byte owners defer cleanup without retaining a dealer choice',async()=>{
 const f=await fixture({bind:true}),archived=await f.change();let calls=0,clock=afterArchive(archived);
 const row=await f.repository.getMedia(oldId);f.pool.journalOwners=[{source:'speech-package',environment_id:'foreign',value:{mediaId:row.id}}];
 const service=deletionFixture(f,{now:()=>clock,del:async()=>calls++});
 const removed=await service.removeDealer(dealerDeleteInput(archived),{stillAuthorized:async()=> 'Admin'});assert.deepEqual(removed.dealerTrash,[]);
 clock+=16*60*1000;await service.drain({stillAuthorized:async()=> 'Admin'});assert.equal(calls,1);assert.equal((await f.repository.getMedia(oldId)).deletion.state,'pending');
 f.pool.journalOwners=[];await service.drain({stillAuthorized:async()=> 'Admin'});assert.equal(calls,2);
});

test('last-file metadata failure rolls back the entire dealer batch before any external delete',async()=>{
 const f=await fixture({bind:true}),archived=await f.change();let calls=0;
 const service=deletionFixture(f,{now:()=>afterArchive(archived),del:async()=>calls++}),before=f.pool.snapshot();f.pool.failNext('classify-media',Error('fault'),1);
 await assert.rejects(service.removeDealer(dealerDeleteInput(archived),{stillAuthorized:async()=> 'Admin'}));assert.equal(calls,0);assert.deepEqual(f.pool.snapshot(),before);
});
test('empty dealer deletion needs no upload-grant wait or provider',async()=>{
 const f=await fixture(),project=addDealer(f.project,'empty','Empty');seedSavedVideoProject(f.pool,scope,project);
 const archived=await f.change({dealerId:'empty',expectedRevision:project.revision,archived:true});
 const service=deletionFixture(f,{now:()=>Date.parse(archived.dealerTrash[0].archivedAt),del:async()=>assert.fail('empty dealer has no objects')});
 assert.deepEqual(await service.checkDealer(dealerDeleteInput(archived,'empty')),{allowed:true,cleanupPending:false,count:0});
 const done=await service.removeDealer(dealerDeleteInput(archived,'empty'),{stillAuthorized:async()=> 'Admin'});assert.deepEqual(done.dealerTrash,[]);
});

test('empty trashed Jakob can be purged when his username only attests another dealer, preserving active Jakob and publication history',async()=>{
 const f=await fixture(),project=addDealer(addDealer(f.project,'jakob','Jakob'),'jakob-2','Jakob');
 seedSavedVideoProject(f.pool,scope,project);
 const archived=await f.change({dealerId:'jakob',expectedRevision:project.revision,archived:true});
 const published=nativeRoomMaterialFixture({dealerId:'paow',speechSchemaVersion:2,capture:false});
 for(const row of published.presentation.playback.media){
  const speech=row.classification.recordedSpeech;if(speech){speech.review.by='jakob';speech.source.by='jakob';}
 }
 published.recapture();
 f.pool.packages=[{lanes:JSON.stringify(published.input.package.lanes),branding:JSON.stringify(published.input.package.branding)}];
 const packages=structuredClone(f.pool.packages),records=await f.repository.listMedia();
 const at=Date.parse(archived.dealerTrash.find(entry=>entry.dealer.id==='jakob').archivedAt);
 let deletes=0;const service=deletionFixture(f,{now:()=>at+900000,del:async()=>deletes++});
 assert.deepEqual(await service.checkDealer(dealerDeleteInput(archived,'jakob')),{allowed:true,cleanupPending:false,count:0});
 const removed=await service.removeDealer(dealerDeleteInput(archived,'jakob'),{stillAuthorized:async()=> 'Admin'});
 assert.equal(removed.dealerTrash.some(entry=>entry.dealer.id==='jakob'),false);
 assert.deepEqual(removed.dealers,archived.dealers);
 assert.deepEqual(removed.lines,archived.lines);
 assert.deepEqual(await f.repository.listMedia(),records);
 assert.deepEqual(f.pool.packages,packages);
 assert.equal(deletes,0);
});
async function archivedDealerDependency({pending=false}={}){
 const project=createLegacyProject(),shared=defaultPresentationLane('astrid');
 shared.id='mobile-phone';shared.dealers=['vera','mei'];shared.layers.dealer={...shared.layers.dealer,default:'vera',allowed:['vera','mei']};
 const own=structuredClone(shared);own.id='johns-johanna';own.dealers=['mei'];own.layers.dealer={...own.layers.dealer,default:'mei',allowed:['mei']};
 project.lanes=[shared,own];
 const archivedAt='2026-10-16T00:00:00.000Z';
 const vera=lifecycleProject(project,{dealerId:'vera',archived:true,records:[],now:archivedAt});
 const archived=lifecycleProject(vera,{dealerId:'mei',archived:true,records:[],now:archivedAt});
 if(pending)archived.dealerTrash.find(row=>row.dealer.id==='mei').deletion={state:'pending',requestedAt:'2026-10-16T00:16:00.000Z',mediaIds:[]};
 const pool=createStudioMemoryPool(),repository=createStudioRepository({pool,scope});
 seedSavedVideoProject(pool,scope,archived);
 await repository.initializeDocument('administration',{value:{rooms:[]},actor:'fixture'});
 const service=deletionFixture({repository,context:{mutationTransaction:work=>work()}},{now:()=>Date.parse('2026-10-16T01:00:00.000Z')});
 return {pool,repository,archived,service};
}
test('archived compositions and old pending batches do not block empty dealer deletion',async()=>{
 for(const pending of [false,true]){
  const f=await archivedDealerDependency({pending}),input=dealerDeleteInput(f.archived,'mei');
  assert.deepEqual(await f.service.checkDealer(input),{allowed:true,cleanupPending:false,count:0});
  const done=await f.service.removeDealer(input,{stillAuthorized:async()=> 'Admin'});
  assert.ok(!done.dealerTrash.some(row=>row.dealer.id==='mei'));assert.ok(done.dealerTrash.every(row=>!row.compositions.some(lane=>lane.dealers.includes('mei'))));
  assert.deepEqual(done.dealers,f.archived.dealers);assert.deepEqual(await f.repository.listMedia(),[]);
 }
});

test('dealer purge routes return preflight and fenced project/inventory without an archive-restore detour',async()=>{
 const f=await fixture({bind:true}),archived=await f.change(),mediaDeletion=deletionFixture(f,{now:()=>afterArchive(archived)}),api=createStudioDealerApi({...f.context,mediaDeletion});
 const check=await api.handle(req('/api/dealers/delete-check',dealerDeleteInput(archived)));assert.equal(check.status,200);assert.equal((await check.json()).allowed,true);
 const result=await api.handle(req('/api/dealers/delete',dealerDeleteInput(archived)));assert.equal(result.status,200);const body=await result.json();assert.deepEqual(body.project.dealerTrash,[]);assert.equal(body.inventory.videos.filter(row=>row.deletion.state==='pending').length,2);
});

test('archive plan API is read-only and confirmation requires the same current token',async()=>{
 const f=await fixture(),api=createStudioDealerApi(f.context),before=f.pool.snapshot();
 const check=await api.handle(req('/api/dealers/archive-check',{dealerId:'paow',expectedRevision:f.project.revision}));assert.equal(check.status,200);
 const {impact}=await check.json();assert.equal(impact.token,f.archiveBody.impactToken);assert.deepEqual(f.pool.snapshot(),before);
 assert.equal((await api.handle(req('/api/dealers/archive',f.operation(true)))).status,400);
 assert.equal((await api.handle(req('/api/dealers/archive',{...f.archiveBody,impactToken:'0'.repeat(64)}))).status,409);
 assert.deepEqual(f.pool.snapshot(),before);
 const admin=await f.repository.readDocument('administration');await f.repository.saveDocument('administration',{value:admin.value,expectedRevision:admin.revision,actor:'Other'});
 const changed=f.pool.snapshot();assert.equal((await api.handle(req('/api/dealers/archive',f.archiveBody))).status,409);assert.deepEqual(f.pool.snapshot(),changed);
});

test('dealer restore brings back an archived environment with its miljöbild only while the picture is still in the library',()=>{
 let project=addDealer(createSeedProject(),'linnea','Linnea');
 const illustration={schemaVersion:1,id:'00000000-0000-4000-8000-0000000000b1',role:'illustration',label:'Miljö · miljöbild v1',sha256:'b'.repeat(64),size:4096,contentType:'image/webp',width:1920,height:1080};
 illustration.pathname=layerAssetPath(illustration);
 const lane={...defaultPresentationLane('linnea'),illustration:illustration.id};project.lanes=[lane];project.layerAssets=[illustration];
 project=lifecycleProject(project,{dealerId:'linnea',archived:true,records:[]});
 assert.deepEqual(project.dealerTrash.find(row=>row.dealer.id==='linnea').compositions.map(row=>row.illustration),[illustration.id]);
 // The saved snapshot itself guarantees the picture: a trashed environment whose miljöbild left the library
 // (or changed role) is an invalid project, so restore never starts.
 for(const layerAssets of [[],[{...illustration,role:'background'}]])
   assert.throws(()=>lifecycleProject({...structuredClone(project),layerAssets},{dealerId:'linnea',archived:false,records:[]}),/dealerTrash\[0\]/);
 assert.deepEqual(lifecycleProject(project,{dealerId:'linnea',archived:false,records:[]}).lanes,[lane]);
});

test('shared archived compositions validate against history but restore waits for active dealer dependencies',()=>{
 let project=addDealer(addDealer(createSeedProject(),'linnea','Linnea'),'elin','Elin');
 const lane=defaultPresentationLane('linnea');lane.dealers.push('elin');lane.layers.dealer.allowed.push('elin');project.lanes=[lane];
 project=lifecycleProject(project,{dealerId:'linnea',archived:true,records:[]});
 project=lifecycleProject(project,{dealerId:'elin',archived:true,records:[]});assert.equal(validateProject(project),project);
 assert.throws(()=>lifecycleProject(project,{dealerId:'linnea',archived:false,records:[]}),{code:'studio_dealer_restore_conflict'});
 project=lifecycleProject(project,{dealerId:'elin',archived:false,records:[]});project=lifecycleProject(project,{dealerId:'linnea',archived:false,records:[]});assert.deepEqual(project.lanes,[lane]);
});

test('inactive legacy dealers cannot reactivate',()=>{
 const historical=createLegacyProject();
 const retired=lifecycleProject(historical,{dealerId:'amira',archived:true,records:[]});assert.throws(()=>lifecycleProject(retired,{dealerId:'amira',archived:false,records:[]}),{code:'studio_dealer_inactive'});
});

test('composition IDs reused while archived reject restore without partial media changes',async()=>{
 const f=await fixture();f.project.lanes=[defaultPresentationLane('paow')];seedSavedVideoProject(f.pool,scope,f.project);const archived=await f.change();
 const other=defaultPresentationLane('astrid');other.id=f.project.lanes[0].id;archived.lanes=[other];seedSavedVideoProject(f.pool,scope,archived);
 const before=f.pool.snapshot();await assert.rejects(f.change(f.operation(false,archived.revision)),{code:'studio_dealer_restore_conflict'});assert.deepEqual(f.pool.snapshot(),before);
});

test('foreign active dealer clip bindings remain a safe archive blocker',()=>{
 const project=addDealer(createSeedProject(),'paow','PAOW');project.lines.find(row=>row.dealerId==='astrid').variants[0].videoGenerationId=id;
 assert.throws(()=>lifecycleProject(project,{dealerId:'paow',archived:true,records:[media()]}),{code:'studio_media_in_use'});
});

test('dealer and media changes commit atomically while published rooms remain unchanged',async()=>{
 for(const failure of [null,'classify-media','save-document']){
  const pool=combinedPool(scope),repository=createStudioRepository({pool,scope}),lane={...defaultPresentationLane('paow'),id:'paow-scene'};
  const cloud=cloudPresentationFixture({lanes:[lane]}),project=await repository.initializeDocument('project',{value:cloud.project,actor:'fixture'});
  await repository.initializeDocument('administration',{value:{rooms:[],gameLanes:[{schemaVersion:1,id:'paow-adapter',label:'PAOW',renderer:'portrait-video',dealer:'paow',mediaCollection:'paow-presentation'}],gameLane:'paow-adapter'},actor:'fixture'});
  for(const {revision,...row} of cloud.mediaRows)pool.setMedia(row,revision);
  const stored=work=>repository.transaction(()=>repository.withTransactionClient(async client=>work(await createOperatorStore({sql:client,scope,transaction:fn=>repository.withTransactionClient(fn)}))));
  await stored(store=>store.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:null,lanes:['paow-scene'],games:['blackjack'],tables:['paow-room'],rooms:[{schemaVersion:2,id:'paow-room',name:'PAOW room',operatorId:'north',presentationLaneId:'paow-scene',gameLaneId:'paow-adapter',state:'live'}],branding:withPackagePresentation({},cloud.presentation)}));
  const {impact}=await checkDealerArchive({repository,body:{dealerId:'paow',expectedRevision:project.revision}}),before=pool.snapshot();
  const execute=()=>changeDealerLifecycle({repository,mutationTransaction:work=>work(),stillAuthorized:async()=> 'Admin',body:{dealerId:'paow',expectedRevision:project.revision,archived:true,impactToken:impact.token}});
  if(failure){pool.fail(failure);await assert.rejects(execute());assert.deepEqual(pool.snapshot(),before);continue;}
  const archived=await execute();assert.equal(archived.dealers.length,0);assert.equal(archived.dealerTrash[0].compositions.length,1);
  assert.equal((await repository.getMedia(cloud.mediaRows[0].id)).classification.archived,true);assert.deepEqual((await repository.readDocument('administration')).value.rooms,[{schemaVersion:2,id:'paow-room',name:'PAOW room',operatorId:'north',presentationLaneId:'paow-scene',gameLaneId:'paow-adapter',state:'live'}]);
  const pack=await stored(store=>store.getCurrentPackage('north'));assert.deepEqual(pack.lanes,['paow-scene']);assert.deepEqual(pool.snapshot().packages[0],before.packages[0]);
  await changeDealerLifecycle({repository,mutationTransaction:work=>work(),stillAuthorized:async()=> 'Admin',body:{dealerId:'paow',expectedRevision:archived.revision,archived:false}});
  assert.deepEqual((await repository.readDocument('administration')).value.rooms,[{schemaVersion:2,id:'paow-room',name:'PAOW room',operatorId:'north',presentationLaneId:'paow-scene',gameLaneId:'paow-adapter',state:'live'}]);assert.equal((await stored(store=>store.getCurrentPackage('north'))).revision,pack.revision);
 }
});

test('permanent deletion requires v41 before tombstones or provider work',async()=>{
 for(const version of [7,40,41]){
  const f=await fixture();await f.change();const row=await f.repository.getMedia(id),before=f.pool.snapshot();let calls=0,requested;
  const wrapped=wrapNativePresentationRepository(f.repository,{env:{CROUPIER_BACKEND_ORIGIN:'https://render.example.invalid'},fetchImpl:async(_url,options)=>{requested=options.headers['X-Presentation-Capability-Version'];return Response.json(presentationCapabilitiesForVersion(version));}});
  const service=createStudioMediaDeletion({repository:wrapped,mutationTransaction:(work,options)=>wrapped.withMutationContext(work,options.presentationMutation),readIndex:()=>new Map(),env:{BLOB_READ_WRITE_TOKEN:'fake-fixture-token'},options:{blobClient:{del:async()=>calls++}}});
  if(version<41){await assert.rejects(service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'}),{code:'studio_presentation_runtime_update_required'});assert.deepEqual(f.pool.snapshot(),before);assert.equal(calls,0);}
  else{await service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'});assert.equal((await f.repository.getMedia(id)).deletion.state,'deleted');assert.equal(calls,1);}
  assert.equal(requested,'41');
 }
});

test('a server lifecycle write cannot acquire cascade authority inside an older verified transaction',async()=>{
 const f=await fixture(),next=lifecycleProject(f.project,{dealerId:'paow',archived:true,records:await f.repository.listMedia()});let calls=0;
 const wrapped=wrapNativePresentationRepository(f.repository,{env:{CROUPIER_BACKEND_ORIGIN:'https://render.example.invalid'},fetchImpl:async()=>{calls++;return Response.json(presentationCapabilitiesForVersion(5));}}),before=f.pool.snapshot();
 await wrapped.withMutationContext(async()=>{await assert.rejects(wrapped.saveDealerLifecycle(next,{expectedRevision:f.project.revision,actor:'Admin'}),{code:'studio_presentation_runtime_update_required'});},{kind:'project',value:{...f.project,dealerTrash:[]}});
 assert.deepEqual(f.pool.snapshot(),before);assert.equal(calls,1);
});

function dealerArchiveAnchors(input,laneId='retained-astrid'){
 const presentation=structuredClone(input),table={schemaVersion:1,id:'10000000-0000-4000-8000-000000000001',role:'table',label:'Board',sha256:'b'.repeat(64),size:128,contentType:'image/png',width:1672,height:941};
 table.pathname=layerAssetPath(table);presentation.assets.push(table);
 const lane=presentation.lanes.find(row=>row.id===laneId),geometry=defaultBlackjackTableGeometry(table.id);
 for(const layout of ['mobile','desktop'])geometry[layout].anchors={cards:{target:'scene',rect:{x:.1,y:.2,width:.4,height:.5}},bets:{target:'dealer',rect:{x:0,y:0,width:1,height:1}}};
 lane.layers.table={enabled:true,default:table.id,allowed:[table.id]};lane.composition={...defaultCompositionSettings(),blackjackTables:[geometry]};return presentation;
}
async function frozenDealerArchiveFixture({version=41,anchors=true,anchorLane='retained-astrid'}={}){
 const pool=combinedPool(scope),repository=createStudioRepository({pool,scope});
 const removed={...defaultPresentationLane('paow'),id:'removed-paow'},retained={...defaultPresentationLane('astrid'),id:'retained-astrid'};
 const cloud=cloudPresentationFixture({lanes:[removed,retained]}),project=await repository.initializeDocument('project',{value:cloud.project,actor:'fixture'});
 const rooms=[removed,retained].map((lane,index)=>({schemaVersion:2,id:`room-${index}`,name:lane.label,operatorId:'north',presentationLaneId:lane.id,gameLaneId:`adapter-${index}`,state:'live'}));
 const gameLanes=[removed,retained].map((lane,index)=>({schemaVersion:1,id:`adapter-${index}`,label:lane.label,renderer:'portrait-video',dealer:lane.layers.dealer.default,mediaCollection:`${lane.layers.dealer.default}-presentation`}));
 await repository.initializeDocument('administration',{value:{rooms:[],gameLanes,gameLane:gameLanes[0].id},actor:'fixture'});
 for(const {revision,...row} of cloud.mediaRows)pool.setMedia(row,revision);
 const stored=work=>repository.transaction(()=>repository.withTransactionClient(async client=>work(await createOperatorStore({sql:client,scope,transaction:fn=>repository.withTransactionClient(fn)}))));
 const presentation=anchors?dealerArchiveAnchors(cloud.presentation,anchorLane):cloud.presentation;
 await stored(store=>store.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:null,lanes:[removed.id,retained.id],games:['blackjack'],tables:rooms.map(row=>row.id),rooms,branding:withPackagePresentation({},presentation)}));
 const gates={fetches:[],active:false,beforeMutation:null};
 const native=wrapNativePresentationRepository(repository,{env:{CROUPIER_BACKEND_ORIGIN:'https://render.example.invalid'},fetchImpl:async(_url,{headers})=>{
  assert.equal(pool.active,0,'readiness HTTP precedes SQL');assert.equal(gates.active,false,'no readiness HTTP under product lock');
  const requested=Number(headers['X-Presentation-Capability-Version']);gates.fetches.push(requested);
  return requested>version?new Response(null,{status:406}):Response.json(presentationCapabilitiesForVersion(requested));
 }});
 const mutationTransaction=createNativePresentationMutationTransaction({repository:native,pool,scope,boDb:{async transaction(work){
  gates.active=true;try{await gates.beforeMutation?.();return await work();}finally{gates.active=false;}
 }}});
 const {impact}=await checkDealerArchive({repository,body:{dealerId:'paow',expectedRevision:project.revision}});
 const body={dealerId:'paow',archived:true,expectedRevision:project.revision,impactToken:impact.token};
 const change=()=>changeDealerLifecycle({repository:native,mutationTransaction,stillAuthorized:async()=> 'Admin',body});
 return {pool,repository,native,stored,cloud,project,body,gates,change};
}

test('dealer archive requires v41 before any mutation even with frozen anchors',async()=>{
 for(const version of [19,40]){const f=await frozenDealerArchiveFixture({version}),before=f.pool.snapshot();await assert.rejects(f.change(),{code:'studio_presentation_runtime_update_required'});assert.deepEqual(f.gates.fetches,[41]);assert.deepEqual(f.pool.snapshot(),before);}
});

test('v41 dealer archive keeps frozen anchors and rolls back audit or media failures',async()=>{
 const f=await frozenDealerArchiveFixture(),before=f.pool.snapshot(),original=await f.stored(store=>store.getCurrentPackage('north'));
 for(const failure of ['audit','classify-media']){f.pool.fail(failure);await assert.rejects(f.change());assert.deepEqual(f.pool.snapshot(),before);}
 const archived=await f.change();assert.ok(!archived.dealers.some(row=>row.id==='paow'));assert.deepEqual(await f.stored(store=>store.getCurrentPackage('north')),original);assert.deepEqual(f.pool.snapshot().packages,before.packages);assert.deepEqual(f.gates.fetches,[41,41,41]);
});

test('a concurrent frozen presentation change invalidates the archive plan without writes',async()=>{
 const f=await frozenDealerArchiveFixture({anchors:false});let afterConcurrent,offset;
 f.gates.beforeMutation=async()=>{
  await f.stored(async store=>{const pack=await store.getCurrentPackage('north');await store.publishPackage({...pack,actor:'fixture',expectedRevision:pack.revision,branding:withPackagePresentation(pack.branding,dealerArchiveAnchors(readPackagePresentation(pack)))});});
  afterConcurrent=f.pool.snapshot();offset=f.pool.trace.length;
 };
 await assert.rejects(f.change(),{code:'studio_conflict'});
 assert.deepEqual(f.pool.snapshot(),afterConcurrent);assert.deepEqual(f.gates.fetches,[41]);
 assert.ok(!f.pool.trace.slice(offset).some(row=>['save-document','publish-package','classify-media','history','audit','audit-write'].includes(row.marker)));
});

test('v41 coverage never authorizes a stale dealer archive confirmation after a concurrent publication',async()=>{
 const f=await frozenDealerArchiveFixture();let afterConcurrent,offset;
 f.gates.beforeMutation=async()=>{
  await f.stored(async store=>{const pack=await store.getCurrentPackage('north');await store.publishPackage({...pack,actor:'fixture',expectedRevision:pack.revision});});
  afterConcurrent=f.pool.snapshot();offset=f.pool.trace.length;
 };
 await assert.rejects(f.change(),{code:'studio_conflict'});assert.deepEqual(f.gates.fetches,[41]);assert.deepEqual(f.pool.snapshot(),afterConcurrent);
 assert.ok(!f.pool.trace.slice(offset).some(row=>['save-document','publish-package','classify-media','history','audit','audit-write'].includes(row.marker)));
});

test('archive preserves unrelated companies and removed dealers frozen geometry',async()=>{
 const f=await frozenDealerArchiveFixture({anchorLane:'removed-paow'}),before=f.pool.snapshot();await f.change();assert.deepEqual(f.pool.snapshot().packages,before.packages);assert.deepEqual(f.gates.fetches,[41]);
});

// Ta bort (Q7): one step from the active state, no trash in between.
test('Ta bort: an active dealer is removed in one step; the check shows the consequence, writes nothing and its token binds the delete',async()=>{
 const f=await fixture(),mediaDeletion=deletionFixture(f),api=createStudioDealerApi({...f.context,mediaDeletion});
 const input={dealerId:'paow',expectedRevision:f.project.revision},before=f.pool.snapshot();
 const checked=await api.handle(req('/api/dealers/delete-check',input));assert.equal(checked.status,200);
 const check=await checked.json();
 assert.equal(check.kind,'dealer');assert.equal(check.allowed,true);assert.deepEqual(check.requires,[]);
 assert.deepEqual(check.keeps,['journal','ledger','publicationHistory']);assert.equal(check.affects.clips,2);assert.equal(check.cleanupPending,true);
 assert.deepEqual(f.pool.snapshot(),before,'the check writes nothing');
 assert.equal((await api.handle(req('/api/dealers/delete',input))).status,400,'an active dealer needs the checked token');
 assert.equal((await api.handle(req('/api/dealers/delete',{...input,impactToken:'0'.repeat(64)}))).status,409);
 assert.deepEqual(f.pool.snapshot(),before);
 for(const role of ['reader','editor']){
  const denied=createStudioDealerApi({...f.context,mediaDeletion,authorize:async()=>({user:'Admin',role,scope})});
  assert.equal((await denied.handle(req('/api/dealers/delete-check',input))).status,403,role);
  assert.equal((await denied.handle(req('/api/dealers/delete',{...input,impactToken:check.token}))).status,403,role);
 }
 assert.deepEqual(f.pool.snapshot(),before);
 const result=await api.handle(req('/api/dealers/delete',{...input,impactToken:check.token}));assert.equal(result.status,200);
 const body=await result.json();
 assert.equal(body.project.dealers.some(row=>row.id==='paow'),false);assert.equal((body.project.dealerTrash??[]).some(row=>row.dealer.id==='paow'),false,'no trash entry remains');
 const owned=body.inventory.videos.filter(row=>row.classification.dealerId==='paow');
 assert.equal(owned.length,2);assert.ok(owned.every(row=>row.deletion?.state==='pending'),'bytes wait for the reference gate');
 const gone=await api.handle(req('/api/dealers/delete-check',{dealerId:'paow',expectedRevision:body.project.revision}));assert.equal(gone.status,409);
});

test('Ta bort: a dealer whose clip another dealer still plays is refused before anything is archived',async()=>{
 const f=await fixture(),api=createStudioDealerApi({...f.context,mediaDeletion:deletionFixture(f)});
 const next=structuredClone(f.project);next.lines.find(row=>row.dealerId==='astrid').variants[0].videoGenerationId=id;
 const saved=await f.repository.saveDocument('project',{value:next,expectedRevision:f.project.revision,actor:'Admin'});
 const input={dealerId:'paow',expectedRevision:saved.revision},before=f.pool.snapshot();
 const check=await (await api.handle(req('/api/dealers/delete-check',input))).json();
 assert.equal(check.allowed,false);assert.deepEqual(check.requires,[{code:'studio_media_in_use',items:[]}]);
 const refused=await api.handle(req('/api/dealers/delete',{...input,impactToken:check.token}));
 assert.equal(refused.status,409);assert.equal((await refused.json()).error,'studio_media_in_use');
 assert.deepEqual(f.pool.snapshot(),before,'nothing archived, nothing fenced');
});

test('Ta bort: an active clip is archived and fenced in one step and its bytes go through the gate; a bound clip shows where it is used',async()=>{
 const f=await fixture(),at=Date.parse(await f.repository.mediaRegisteredAt(id));let calls=0;
 const service=deletionFixture(f,{now:()=>at+900000,del:async path=>{calls++;assert.equal((await f.repository.getMedia(id)).deletion.state,'pending');}});
 const row=await f.repository.getMedia(id);assert.notEqual(row.classification.archived,true);
 const check=await service.check(deletionInput(row));
 assert.equal(check.kind,'clip');assert.equal(check.state,'active');assert.equal(check.allowed,true);assert.deepEqual(check.requires,[]);
 assert.deepEqual(check.keeps,['journal','ledger','publicationHistory']);
 await service.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'});
 const deleted=await f.repository.getMedia(id);assert.equal(deleted.classification.archived,true);assert.equal(deleted.deletion.state,'deleted');assert.equal(calls,1);
 const g=await fixture({bind:true}),grow=await g.repository.getMedia(id),gs=deletionFixture(g,{now:()=>at+900000,del:async()=>calls++}),before=g.pool.snapshot();
 const bound=await gs.check(deletionInput(grow));
 assert.equal(bound.allowed,false);assert.deepEqual(bound.requires,[{code:'studio_media_in_use',items:[]}]);assert.ok(bound.affects.lines.length>=1);
 await assert.rejects(gs.remove(deletionInput(grow),{stillAuthorized:async()=> 'Admin'}),{code:'studio_media_in_use'});
 assert.equal(calls,1);assert.deepEqual(g.pool.snapshot(),before);
});

// Merge review of #947: the 15-minute upload grant postpones only the bytes. Inside it every owner refuses with
// the same code as outside it, and a refused Ta bort neither archives, fences nor lets the drain purge anything.
test('Ta bort: inside the upload grant a clip bound in the project lines is refused exactly as outside it',async()=>{
 const f=await fixture({bind:true}),row=await f.repository.getMedia(id),at=Date.parse(await f.repository.mediaRegisteredAt(id));let calls=0;
 const late=deletionFixture(f,{now:()=>at+900000,del:async()=>calls++}),early=deletionFixture(f,{now:()=>at+1,del:async()=>calls++});
 assert.deepEqual(verdict(await late.check(deletionInput(row))),{allowed:false,reason:'studio_media_in_use'});
 const check=await early.check(deletionInput(row));
 assert.deepEqual(verdict(check),{allowed:false,reason:'studio_media_in_use'});assert.deepEqual(check.requires,[{code:'studio_media_in_use',items:[]}]);
 assert.equal(check.cleanupPending,false);assert.ok(check.affects.lines.length>=1);
 const before=f.pool.snapshot();
 await assert.rejects(early.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'}),{code:'studio_media_in_use'});
 assert.deepEqual(f.pool.snapshot(),before);
 await late.drain({stillAuthorized:async()=> 'Admin'});
 assert.equal(calls,0);assert.equal((await f.repository.getMedia(id)).deletion,undefined);
});
test('Ta bort: inside the upload grant aliases, other documents, journals, catalogs and packages keep their refusal',async()=>{
 const codes={'own-package':'studio_media_published','other-package':'studio_media_published',
  'other-document':'studio_media_in_use',journal:'studio_media_in_use',catalog:'studio_media_in_use'};
 for(const [guard,code] of Object.entries(codes)){
  const f=await ownedMediaFixture(),original=f.records[0],row=await f.repository.getMedia(original.id);let calls=0;
  assert.notEqual(row.classification.archived,true,guard);
  const other=createStudioRepository({pool:f.pool,scope:{...scope,workspaceId:'other'}});
  if(guard==='other-document')await other.initializeDocument('administration',{value:{genLandings:{file:row.id}},actor:'other'});
  if(guard==='own-package')f.pool.packages=[{environment_id:scope.environment,workspace_id:scope.workspaceId,operator_id:'own',package_revision:1,games:'[]',tables:'[]',rooms:'[]',published_at_ms:1,lanes:'[]',branding:JSON.stringify({logo:row.pathname})}];
  if(guard==='other-package')f.pool.packages=[{environment_id:'other',workspace_id:'elsewhere',operator_id:'foreign',package_revision:1,games:'[]',tables:'[]',rooms:'[]',published_at_ms:1,lanes:'[]',branding:JSON.stringify({logo:row.pathname})}];
  if(guard==='journal')f.pool.journalOwners=[{source:'forge-profile',environment_id:'other',workspace_id:'elsewhere',value:{referenceMediaId:row.id}}];
  if(guard==='catalog')f.pool.seedRuntimeCatalog(other.scope,runtimeCatalogJsonFixture({media:row.id}));
  const at=Date.parse(await f.repository.mediaRegisteredAt(row.id));
  const late=deletionFixture(f,{now:()=>at+900000,del:async()=>calls++}),early=deletionFixture(f,{now:()=>at+1,del:async()=>calls++});
  assert.deepEqual(verdict(await late.check(deletionInput(row))),{allowed:false,reason:code},guard);
  const check=await early.check(deletionInput(row));
  assert.deepEqual(verdict(check),{allowed:false,reason:code},guard);assert.deepEqual(check.requires,[{code,items:[]}],guard);
  assert.equal(check.cleanupPending,false,guard);assert.deepEqual(check.physicalBlockers,[],guard);
  const before=f.pool.snapshot();
  await assert.rejects(early.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'}),{code},guard);
  assert.deepEqual(f.pool.snapshot(),before,guard);
  await late.drain({stillAuthorized:async()=> 'Admin'});await late.drain({stillAuthorized:async()=> 'Admin'});
  assert.equal(calls,0,guard);assert.equal((await f.repository.getMedia(row.id)).deletion,undefined,guard);
 }
});
test('the upload grant counts from registration; a renamed row without registration audit is outside it',async()=>{
 const f=await fixture(),registered=Date.parse(await f.repository.mediaRegisteredAt(oldId));let row=await f.repository.getMedia(oldId),calls=0;
 row=await f.repository.classifyMedia(oldId,{...deletionInput(row),metadata:{...row.classification,label:'Omdöpt'},actor:'Admin'});
 const renamed=Date.parse(row.updatedAt);assert.ok(renamed>registered);
 // With audit: the rename does not reopen the window.
 assert.deepEqual(verdict(await deletionFixture(f,{now:()=>registered+900000}).check(deletionInput(row))),{allowed:true});
 // Without audit (rows older than the registration log): their grants expired long ago, so no window at all.
 const legacy=createStudioMediaDeletion({repository:{...f.repository,mediaRegisteredAt:async()=>null},mutationTransaction:f.context.mutationTransaction,
  now:()=>renamed+1,readIndex:()=>new Map(),env:{BLOB_READ_WRITE_TOKEN:'fake-fixture-token'},options:{blobClient:{del:async()=>calls++}}});
 const check=await legacy.check(deletionInput(row));
 assert.deepEqual(verdict(check),{allowed:true});assert.equal(check.cleanupPending,false);
 const removed=await legacy.remove(deletionInput(row),{stillAuthorized:async()=> 'Admin'});
 assert.equal(removed.deletion.state,'deleted');assert.equal(calls,1);
});
