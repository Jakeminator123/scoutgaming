import test from 'node:test';
import assert from 'node:assert/strict';
import {combinedPool} from '../fixtures/lifecycle-pool.mjs';
import {cloudPresentationFixture} from '../fixtures/cloud-presentation.mjs';
import {nativeRoomMaterialChoicesFixture} from '../../../../test/fixtures/native-room-game-material.mjs';
import {defaultPresentationLane,addDealer} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {createStudioRepository} from '../../../../packages/studio-registry/server/document-repository.mjs';
import {createOperatorStore} from '../../../../packages/operators/server/operator-store.mjs';
import {withPackagePresentation,readPackagePresentation} from '../../../../packages/presentation/server/presentation-package.mjs';
import {readOperatorLifecycle,withOperatorLifecycle} from '../../../../packages/operators/server/operator-lifecycle.mjs';
import {resolveNativeRoomGameMaterial} from '../../../../packages/presentation/server/native-room-game-material.mjs';
import {captureFrozenPresentation} from '../../../../packages/presentation/server/frozen-presentation-capture.mjs';
import {withoutPresentationLanes} from '../../../../packages/presentation/contracts/retained-presentation.mjs';
import {dealerRetirementPlan,retireDealer} from '../../lib/dealers/dealer-retirement.mjs';
import {createStudioDealerApi} from '../../lib/studio-dealer-api.mjs';
import {assertLifecyclePackages,changeDealerLifecycle} from '../../lib/dealers/dealer-lifecycle.mjs';
import {readStandardAppearance} from '../../lib/standard-appearance.mjs';
import {withNativeFilmedPlanningReadiness} from '../../../../packages/presentation/server/native-filmed-readiness-context.mjs';

const scope={environment:'dealer-retirement-test',workspaceId:'isolated'};
const adapter=id=>({schemaVersion:1,id:'room-lane-'+id,label:id,renderer:'portrait-video',dealer:id,mediaCollection:id+'-presentation'});
const room=id=>({schemaVersion:2,id:id+'-table',name:id+' table',operatorId:'north',presentationLaneId:id+'-scene',gameLaneId:'room-lane-'+id,state:'live'});
const lane=id=>({...defaultPresentationLane(id),id:id+'-scene'});
async function fixture({active=false,restore=false,draft=false,standard=null,unprofiled=false,sharedStandard=false}={}){
 const pool=combinedPool(scope,{extendedPresentationReady:true}),repository=createStudioRepository({pool,scope});
 const cloud=active?nativeRoomMaterialChoicesFixture({allSpeechSlots:true}):cloudPresentationFixture({lanes:[lane('dragan'),lane('paow')]});
 if(active){cloud.presentation.lanes=[lane('dragan'),lane('paow')];cloud.project.lanes=structuredClone(cloud.presentation.lanes);}
 if(sharedStandard){const shared=lane('paow');shared.dealers.push('dragan');shared.layers.dealer.allowed.push('dragan');cloud.project.lanes=[shared];cloud.presentation.lanes=[structuredClone(shared)];}
 if(unprofiled)cloud.project=addDealer(cloud.project,'celia','Celia');
 const rows=cloud.records??cloud.mediaRows.map(({revision,...record})=>record);
 const inventory={videos:rows.map(record=>({id:record.id,dealer:record.classification.dealerId,sha256:record.sha256,bytes:record.size,available:true,integrity:'verified',kind:record.classification.kind,playback:'once',classification:structuredClone(record.classification)})),families:[],summary:{readable:true,snapshotReadable:true}};
 if(active)cloud.presentation=structuredClone(captureFrozenPresentation({snapshot:{projectDocument:{kind:'project',revision:cloud.project.revision,value:cloud.project},administrationDocument:{kind:'administration',revision:'admin-fixture-1',value:{rooms:[]}},mediaRows:rows.map(record=>({...record,revision:'media-fixture-1'}))},selectedLaneIds:cloud.project.lanes.map(row=>row.id),inventory,requiredIdleDealerIds:['dragan','paow']}).presentation);
 let project=await repository.initializeDocument('project',{value:cloud.project,actor:'fixture'});
 await repository.initializeDocument('administration',{value:{rooms:[],gameLanes:[adapter('dragan'),adapter('paow')],gameLane:'room-lane-paow'},actor:'fixture'});
 for(const record of rows)pool.setMedia(record,'media-fixture-1');
 const stored=work=>withNativeFilmedPlanningReadiness(true,()=>repository.transaction(()=>repository.withTransactionClient(async client=>work(await createOperatorStore({sql:client,scope,transaction:fn=>repository.withTransactionClient(fn)})))));
 const pack=()=>stored(store=>store.getCurrentPackage('north'));
 await stored(store=>store.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:null,lanes:cloud.presentation.lanes.map(row=>row.id),games:['blackjack'],tables:sharedStandard?['paow-table']:active?['dragan-table','paow-table']:restore?['dragan-table']:[],rooms:sharedStandard?[room('paow')]:active?[room('dragan'),room('paow')]:restore?[room('dragan')]:[],branding:withPackagePresentation({},cloud.presentation,{allowExtended:true})}));
 if(active)for(const id of sharedStandard?['paow']:['dragan','paow'])await stored(async store=>{
  const current=await pack(),material=resolveNativeRoomGameMaterial({package:current,room:room(id),language:'sv'},{version:standard?2:1});
  await store.publishRoomGameConfig({actor:'fixture',operatorId:'north',expectedRevision:current.revision,lanes:current.lanes,games:current.games,tables:current.tables,rooms:current.rooms,branding:current.branding},
   {roomId:id+'-table',gameConfig:{language:'sv',limitPreset:id==='dragan'?'casual':'prive'},material});
 });
 if(restore)await stored(async store=>{
  const current=await pack();
  const branding=withOperatorLifecycle(current.branding,{schemaVersion:1,operator:null,rooms:[{archivedAt:'2026-10-01T00:00:00.000Z',room:room('dragan'),gameLane:adapter('dragan'),sourcePackageRevision:current.revision}]});
  await store.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:current.revision,lanes:current.lanes,games:current.games,tables:[],rooms:[],branding,lifecycle:{resourceType:'room',resourceId:'dragan-table',archived:true}});
 });
 if(draft)await stored(async store=>{const current=await pack();await store.saveBrandingDraft({actor:'fixture',operatorId:'north',expectedPackageRevision:current.revision,expectedDraftRevision:0,branding:current.branding,sourcePackageRevision:1});});
 if(standard){
  const current=await pack(),configVersion=current.branding.roomGameConfigVersions[standard+'-table'];
  const config=pool.snapshot().roomConfigs.find(row=>row.version===configVersion).body;
  project=await repository.saveStandardAppearance({operatorId:'north',roomId:standard+'-table',presentationLaneId:standard+'-scene',packageRevision:config.packageRevision,configVersion},{expectedRevision:project.revision,actor:'fixture'});
 }
 const input={repository,inventory,dealerId:'dragan',expectedRevision:project.revision,replacementDealerId:null};
 const read=overrides=>dealerRetirementPlan({...input,...overrides});
 const apply=(impact,extra={})=>retireDealer({repository,videoRegistry:async()=>inventory,mutationTransaction:work=>withNativeFilmedPlanningReadiness(true,work),stillAuthorized:async()=>'Admin',body:{dealerId:'dragan',expectedRevision:project.revision,replacementDealerId:null,impactToken:impact.token,discardRestore:false,...extra}});
 const standardRead=()=>repository.transaction(()=>repository.withTransactionClient(async client=>readStandardAppearance({repository,client,scope,reference:(await repository.readDocument('project')).value.standardAppearance})));
 return {pool,repository,project,cloud,inventory,stored,pack,input,read,apply,standardRead};
}

test('roomless retirement relinquishes explicit restoration and drafts without deleting media or immutable history',async()=>{
 const f=await fixture({restore:true,draft:true}),before=f.pool.snapshot(),plan=await f.read();
 assert.deepEqual(plan.impact.blockers,[]);assert.equal(plan.impact.replacementRequired,false);assert.equal(plan.impact.physicalDeletion,false);
 assert.deepEqual(plan.impact.restoreRooms,[{id:'dragan-table',name:'dragan table',operatorId:'north'}]);
 assert.deepEqual(plan.impact.drafts,[{operatorId:'north'}]);assert.deepEqual(f.pool.snapshot(),before);
 await assert.rejects(f.apply(plan.impact),{code:'studio_dealer_retirement_restore_confirmation'});assert.deepEqual(f.pool.snapshot(),before);
 const result=await f.apply(plan.impact,{discardRestore:true}),after=f.pool.snapshot(),pack=await f.pack();
 assert.ok(!result.project.dealers.some(row=>row.id==='dragan'));assert.deepEqual(result.project.dealerTrash.find(row=>row.dealer.id==='dragan').activeMediaIds,[]);
 assert.deepEqual(pack.lanes,['paow-scene']);assert.deepEqual(pack.tables,[]);assert.deepEqual(readOperatorLifecycle(pack.branding).rooms,[]);
 assert.deepEqual(after.packages.slice(0,before.packages.length),before.packages);
 const draft=await f.stored(store=>store.getBrandingDraft('north'));
 assert.equal(draft.basePackageRevision,pack.revision);assert.equal(draft.sourcePackageRevision,null);
 assert.ok(!readPackagePresentation({...pack,branding:draft.branding}).registeredDealers.some(row=>row.id==='dragan'));
 assert.equal(after.media.size,before.media.size);
 assertLifecyclePackages(await f.repository.listLifecyclePackages(),{dealerId:'dragan',mediaIds:[...before.media.values()].filter(row=>row.record.classification.dealerId==='dragan').map(row=>row.id)});
 for(const [id,row] of after.media){assert.equal(row.record.pathname,before.media.get(id).record.pathname);assert.equal(row.record.sha256,before.media.get(id).record.sha256);assert.equal(row.record.deletion,undefined);if(row.record.classification.dealerId==='dragan')assert.equal(row.record.classification.archived,true);}
});

test('the visible retired identity can restore only empty authoring lines, never rooms, speech or old clips',async()=>{
 const f=await fixture({restore:true}),plan=await f.read(),result=await f.apply(plan.impact,{discardRestore:true});
 const before=f.pool.snapshot();
 await changeDealerLifecycle({repository:f.repository,mutationTransaction:work=>work(),stillAuthorized:async()=>'Admin',body:{dealerId:'dragan',expectedRevision:result.project.revision,archived:false}});
 const project=(await f.repository.readDocument('project')).value;
 assert.deepEqual(project.dealers.find(row=>row.id==='dragan'),{id:'dragan',label:'Dragan'});
 assert.ok(project.lines.filter(row=>row.dealerId==='dragan').every(row=>row.variants.length===1&&row.variants[0].videoGenerationId===null));
 assert.deepEqual((await f.repository.readDocument('administration')).value.rooms,[]);
 assert.deepEqual(f.pool.snapshot().packages,before.packages);assert.deepEqual(f.pool.snapshot().media,before.media);
});

test('a clean latest draft with an obsolete base releases that exact historical dependency without republishing unrelated current material',async()=>{
 const f=await fixture();
 await f.stored(async store=>{
  const pack=await f.pack(),presentation=withoutPresentationLanes(readPackagePresentation(pack),['dragan-scene']);
  const next=await store.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:pack.revision,lanes:['paow-scene'],games:pack.games,tables:[],rooms:[],branding:withPackagePresentation({},presentation)});
  await store.saveBrandingDraft({actor:'fixture',operatorId:'north',expectedPackageRevision:next.revision,expectedDraftRevision:0,branding:next.branding});
 });
 const draft=f.pool.snapshot().drafts.at(-1);f.pool.setDraft({...draft,base_package_revision:1});
 const before=await f.pack(),plan=await f.read();assert.deepEqual(plan.impact.blockers,[]);assert.deepEqual(plan.impact.drafts,[{operatorId:'north'}]);
 await f.apply(plan.impact);assert.deepEqual(await f.pack(),before);
 const current=await f.stored(store=>store.getBrandingDraft('north'));assert.equal(current.basePackageRevision,before.revision);assert.equal(current.sourcePackageRevision,null);
 assertLifecyclePackages(await f.repository.listLifecyclePackages(),{dealerId:'dragan'});
});

test('stale media, publication or project plan never makes a partial retirement',async()=>{
 for(const domain of ['media','publication','project']){
  const f=await fixture(),plan=await f.read();
  if(domain==='media'){const row=f.pool.snapshot().media.values().next().value;f.pool.setMedia(row.record,'media-other-2');}
  if(domain==='publication')await f.stored(async store=>{const pack=await f.pack();await store.publishPackage({actor:'other',operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,rooms:pack.rooms,branding:pack.branding});});
  if(domain==='project')await f.repository.saveDocument('project',{actor:'other',expectedRevision:f.project.revision,value:f.project.value});
  const before=f.pool.snapshot();await assert.rejects(f.apply(plan.impact),{code:'studio_conflict'});assert.deepEqual(f.pool.snapshot(),before,domain);
 }
});

test('concurrent confirmations commit once and a failed audit rolls back all writes',async()=>{
 const f=await fixture(),plan=await f.read();
 f.pool.fail('audit-write');const before=f.pool.snapshot();await assert.rejects(f.apply(plan.impact));assert.deepEqual(f.pool.snapshot(),before);
 const results=await Promise.allSettled([f.apply(plan.impact),f.apply(plan.impact)]);
 assert.equal(results.filter(row=>row.status==='fulfilled').length,1);
 assert.equal(results.find(row=>row.status==='rejected').reason.code,'studio_conflict');
});

test('explicit replacement updates only selected room, preserves neighbour config and server-owned settings',async()=>{
 const f=await fixture({active:true}),original=await f.pack(),before=f.pool.snapshot();
 const unselected=await f.read();assert.deepEqual(unselected.impact.blockers,['studio_dealer_replacement_required']);
 const candidate=unselected.impact.replacements.find(row=>row.id==='paow');assert.deepEqual(candidate.blockers,[]);
 const plan=await f.read({replacementDealerId:'paow'});assert.deepEqual(plan.impact.blockers,[]);
 const result=await f.apply(plan.impact,{replacementDealerId:'paow'}),next=await f.pack(),after=f.pool.snapshot();
 assert.ok(!result.project.dealers.some(row=>row.id==='dragan'));
 assert.equal(next.branding.roomGameConfigVersions['paow-table'],original.branding.roomGameConfigVersions['paow-table']);
 assert.notEqual(next.branding.roomGameConfigVersions['dragan-table'],original.branding.roomGameConfigVersions['dragan-table']);
 const old=before.roomConfigs.find(row=>row.version===original.branding.roomGameConfigVersions['dragan-table']).body;
 const changed=after.roomConfigs.find(row=>row.version===next.branding.roomGameConfigVersions['dragan-table']).body;
 assert.equal(changed.material.dealerId,'paow');
 for(const key of ['language','limitPreset','limits','chips','refill','betMs','actionMs'])assert.deepEqual(changed[key],old[key],key);
 assert.deepEqual(after.roomConfigs.slice(0,before.roomConfigs.length),before.roomConfigs);
 assert.equal(after.roomConfigs.length,before.roomConfigs.length+1);
});

test('actual old dealer game pin blocks retirement while unbound historical configs do not',async()=>{
 const f=await fixture({active:true}),pack=await f.pack();
 assert.equal((await f.read({replacementDealerId:'paow'})).impact.retainedWindows,0);
 f.pool.setRoomState('dragan-table',{roomId:'dragan-table',configVersion:pack.branding.roomGameConfigVersions['dragan-table']});
 const plan=await f.read({replacementDealerId:'paow'});assert.equal(plan.impact.retainedWindows,1);assert.ok(plan.impact.blockers.includes('studio_dealer_retirement_active_window'));
 const before=f.pool.snapshot();await assert.rejects(f.apply(plan.impact,{replacementDealerId:'paow'}),{code:'studio_dealer_retirement_active_window'});assert.deepEqual(f.pool.snapshot(),before);
});

test('a room already explicitly using another dealer needs no replacement despite an obsolete scene default',async()=>{
 const f=await fixture({active:true});
 await f.stored(async store=>{
  const current=await f.pack(),presentation=readPackagePresentation(current),lane=presentation.lanes.find(row=>row.id==='dragan-scene');
  lane.dealers.push('paow');lane.layers.dealer.allowed.push('paow');
  const branding=withPackagePresentation({...current.branding,roomOverrides:{'dragan-table':{dealer:'paow'}}},presentation,{allowExtended:true});
  const material=resolveNativeRoomGameMaterial({package:{...current,branding},room:room('dragan'),language:'sv'});
  await store.publishRoomGameConfig({actor:'fixture',operatorId:'north',expectedRevision:current.revision,lanes:current.lanes,games:current.games,tables:current.tables,rooms:current.rooms,branding},
   {roomId:'dragan-table',gameConfig:{language:'sv',limitPreset:'casual'},material});
 });
 const before=await f.pack(),plan=await f.read();
 assert.equal(plan.impact.replacementRequired,false);assert.deepEqual(plan.impact.blockers,[]);
 await f.apply(plan.impact);
 const after=await f.pack();assert.deepEqual(after.branding.roomGameConfigVersions,before.branding.roomGameConfigVersions);
 assert.equal(readPackagePresentation(after).lanes.find(row=>row.id==='dragan-scene').layers.dealer.default,'paow');
 assert.equal((await f.repository.readDocument('project')).value.lanes.find(row=>row.id==='dragan-scene').layers.dealer.default,'paow');
});

test('malformed persisted pin never becomes an apparent absence of old dealer use',async()=>{
 const f=await fixture({active:true}),pack=await f.pack();
 const snapshot=f.pool.snapshot(),current=snapshot.roomConfigs.find(row=>row.version===pack.branding.roomGameConfigVersions['dragan-table']);
 f.pool.setRoomConfig({...current,body:{...current.body,material:undefined}});
 f.pool.setRoomState('dragan-table',{roomId:'dragan-table',configVersion:current.version});
 await assert.rejects(f.read({replacementDealerId:'paow'}),{code:'studio_material_pin_coverage_incomplete'});
});

test('replacement never silently inherits another dealer profile and rejects unavailable exact clips',async()=>{
 const f=await fixture({active:true,unprofiled:true}),first=await f.read();
 assert.deepEqual(first.impact.replacements.find(row=>row.id==='celia').blockers,['studio_dealer_replacement_profile_missing']);
 const record=[...f.pool.snapshot().media.values()].find(row=>row.record.classification.dealerId==='paow'&&row.record.classification.kind==='action');
 f.pool.setMedia({...record.record,classification:{...record.record.classification,archived:true}},'media-archived-2');
 const plan=await f.read({replacementDealerId:'paow'});assert.ok(plan.impact.blockers.length);
 const before=f.pool.snapshot();await assert.rejects(f.apply(plan.impact,{replacementDealerId:'paow'}));assert.deepEqual(f.pool.snapshot(),before);
});

test('retiring the standard-room dealer moves its exact pointer atomically, while a standard neighbour keeps its source',async()=>{
 for(const selected of ['dragan','paow']){
  const f=await fixture({active:true,standard:selected}),old=f.project.value.standardAppearance,plan=await f.read({replacementDealerId:'paow'});
  assert.deepEqual(plan.impact.blockers,[]);
  const result=await f.apply(plan.impact,{replacementDealerId:'paow'}),pack=await f.pack();
  if(selected==='paow')assert.deepEqual(result.project.standardAppearance,old);
  else assert.deepEqual(result.project.standardAppearance,{...old,packageRevision:pack.revision,configVersion:pack.branding.roomGameConfigVersions['dragan-table']});
  assert.equal((await f.standardRead()).summary.dealer,'Paow');
 }
});

test('a standard room stays reusable after another allowed dealer leaves its shared frozen source scene',async()=>{
 const f=await fixture({active:true,standard:'paow',sharedStandard:true}),before=await f.standardRead(),pack=await f.pack(),plan=await f.read();
 assert.deepEqual(plan.impact.blockers,[]);assert.equal(plan.impact.replacementRequired,false);
 await f.apply(plan.impact);
 const after=await f.standardRead();assert.deepEqual(after.reference,before.reference);assert.deepEqual((await f.pack()).branding.roomGameConfigVersions,pack.branding.roomGameConfigVersions);
 assert.deepEqual(after.presentation.registeredDealers.map(row=>row.id),['paow']);
});

test('paused retirement uses a separate server writer and keeps room state and server game settings unchanged',async()=>{
 const f=await fixture({active:true});
 await f.stored(async store=>{const pack=await f.pack();await store.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,rooms:pack.rooms.map(room=>room.id==='dragan-table'?{...room,state:'pending'}:room),branding:pack.branding,roomState:{roomId:'dragan-table',state:'pending'}});});
 const before=f.pool.snapshot(),plan=await f.read({replacementDealerId:'paow'});assert.deepEqual(plan.impact.blockers,[]);
 await assert.rejects(f.stored(store=>store.publishPackage({...plan.changes[0],actor:'unscoped-publisher'})),{code:'studio_conflict'});
 assert.deepEqual(f.pool.snapshot(),before);
 await f.apply(plan.impact,{replacementDealerId:'paow'});
 const pack=await f.pack();assert.equal(pack.rooms.find(row=>row.id==='dragan-table').state,'pending');
 assert.equal((await f.repository.readDocument('administration')).value.rooms.find(row=>row.id==='dragan-table').state,'pending');
 const config=f.pool.snapshot().roomConfigs.find(row=>row.version===pack.branding.roomGameConfigVersions['dragan-table']).body;
 assert.equal(config.material.dealerId,'paow');assert.equal(config.limitPreset,'casual');
});

test('dealer retirement requires scoped staff, same origin and fresh authorization before writes',async()=>{
 const f=await fixture(),plan=await f.read(),config={allowedOrigins:['https://studio.example'],publicHosts:['studio.example'],apiBase:'/api/admin',authBase:'/api/auth',scope,unifiedUi:true};
 const body={dealerId:'dragan',expectedRevision:f.project.revision,replacementDealerId:null,impactToken:plan.impact.token,discardRestore:false};
 for(const invalid of ['partner','scope','origin','revoked']){
  let calls=0;const before=f.pool.snapshot(),api=createStudioDealerApi({repository:f.repository,config,videoRegistry:async()=>f.inventory,mutationTransaction:work=>work(),authorize:async()=>({user:'Admin',role:invalid==='partner'||invalid==='revoked'&&++calls>1?'partner':'admin',scope:invalid==='scope'?{...scope,workspaceId:'other'}:scope})});
  const response=await api.handle(new Request('https://studio.example/api/dealers/retire',{method:'POST',headers:{origin:invalid==='origin'?'https://other.example':'https://studio.example','sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(body)}));
  assert.equal(response.status,403,invalid);assert.deepEqual(f.pool.snapshot(),before,invalid);
 }
});
