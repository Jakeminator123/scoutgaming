import test from 'node:test';
import assert from 'node:assert/strict';
import {combinedPool} from '../fixtures/lifecycle-pool.mjs';
import {cloudPresentationFixture} from '../fixtures/cloud-presentation.mjs';
import {nativeRoomMaterialChoicesFixture} from '../../../../test/fixtures/native-room-game-material.mjs';
import {defaultPresentationLane,addDealer,ensureSeedEvent} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {createStudioRepository} from '../../../../packages/studio-registry/server/document-repository.mjs';
import {createOperatorStore} from '../../../../packages/operators/server/operator-store.mjs';
import {withPackagePresentation,readPackagePresentation,runWithPresentationPackageLimits,LARGE_WRITE_LIMITS} from '../../../../packages/presentation/server/presentation-package.mjs';
import {createHash} from 'node:crypto';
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
// large: the published package is over 30 720 characters (incompressible notes on its own takes),
// written under the large limits with Studio 026 in the storage proof.
async function fixture({active=false,restore=false,draft=false,standard=null,unprofiled=false,sharedStandard=false,large=false}={}){
 const pool=combinedPool(scope,{extendedPresentationReady:large?'large':true}),repository=createStudioRepository({pool,scope});
 const cloud=active?nativeRoomMaterialChoicesFixture({allSpeechSlots:true}):cloudPresentationFixture({lanes:[lane('dragan'),lane('paow')]});
 if(active){cloud.presentation.lanes=[lane('dragan'),lane('paow')];cloud.project.lanes=structuredClone(cloud.presentation.lanes);
  // 'paow' is the choices fixture's second dealer: a frozen studio copy of the standard bank, kept on its project row.
  cloud.project.dealers.find(row=>row.id==='paow').filmedProfile=structuredClone(cloud.presentation.registeredDealers.find(row=>row.id==='paow').filmedProfile);}
 if(sharedStandard){const shared=lane('paow');shared.dealers.push('dragan');shared.layers.dealer.allowed.push('dragan');cloud.project.lanes=[shared];cloud.presentation.lanes=[structuredClone(shared)];}
 if(unprofiled)cloud.project=addDealer(cloud.project,'celia','Celia');
 const rows=cloud.records??cloud.mediaRows.map(({revision,...record})=>record);
 if(large)rows.filter(row=>row.classification.kind==='action'&&row.classification.dealerId==='paow').forEach((row,index)=>{
  row.classification.notes=Array.from({length:16},(_,part)=>createHash('sha256').update(`retire-large:${index}:${part}`).digest('hex')).join(' ');
 });
 const inventory={videos:rows.map(record=>({id:record.id,dealer:record.classification.dealerId,sha256:record.sha256,bytes:record.size,available:true,integrity:'verified',kind:record.classification.kind,playback:'once',classification:structuredClone(record.classification)})),families:[],summary:{readable:true,snapshotReadable:true}};
 if(active)cloud.presentation=structuredClone(captureFrozenPresentation({snapshot:{projectDocument:{kind:'project',revision:cloud.project.revision,value:cloud.project},administrationDocument:{kind:'administration',revision:'admin-fixture-1',value:{rooms:[]}},mediaRows:rows.map(record=>({...record,revision:'media-fixture-1'}))},selectedLaneIds:cloud.project.lanes.map(row=>row.id),inventory,requiredIdleDealerIds:['dragan','paow']}).presentation);
 // New captures freeze media without notes: the large package is one published before that, with its notes.
 if(active&&large){
  const notes=new Map(rows.map(row=>[row.id,row.classification.notes]));
  const restore=value=>{if(!value||typeof value!=='object')return;
   if(typeof value.sha256==='string'&&value.classification&&notes.has(value.id))value.classification.notes=notes.get(value.id);
   Object.values(value).forEach(restore);};
  restore(cloud.presentation);
 }
 let project=await repository.initializeDocument('project',{value:cloud.project,actor:'fixture'});
 await repository.initializeDocument('administration',{value:{rooms:[],gameLanes:[adapter('dragan'),adapter('paow')],gameLane:'room-lane-paow'},actor:'fixture'});
 for(const record of rows)pool.setMedia(record,'media-fixture-1');
 const storedAs=work=>withNativeFilmedPlanningReadiness(true,()=>repository.transaction(()=>repository.withTransactionClient(async client=>work(await createOperatorStore({sql:client,scope,transaction:fn=>repository.withTransactionClient(fn)})))));
 const stored=large?work=>runWithPresentationPackageLimits({limits:LARGE_WRITE_LIMITS,overflowed:false},()=>storedAs(work)):storedAs;
 const pack=()=>stored(store=>store.getCurrentPackage('north'));
 await stored(store=>store.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:null,lanes:cloud.presentation.lanes.map(row=>row.id),games:['blackjack'],tables:sharedStandard?['paow-table']:active?['dragan-table','paow-table']:restore?['dragan-table']:[],rooms:sharedStandard?[room('paow')]:active?[room('dragan'),room('paow')]:restore?[room('dragan')]:[],branding:withPackagePresentation({},cloud.presentation,{allowExtended:true})}));
 if(active)for(const id of sharedStandard?['paow']:['dragan','paow'])await stored(async store=>{
  const current=await pack(),material=resolveNativeRoomGameMaterial({package:current,room:room(id),language:'sv'},{version:standard||id==='paow'?2:1});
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

test('roomless retirement removes product choices without rewriting saved restore sources or drafts',async()=>{
 const f=await fixture({restore:true,draft:true}),before=f.pool.snapshot(),plan=await f.read();
 assert.deepEqual(plan.impact.blockers,[]);assert.equal(plan.impact.replacementRequired,false);
 const result=await f.apply(plan.impact),after=f.pool.snapshot();
 assert.ok(!result.project.dealers.some(row=>row.id==='dragan'));assert.deepEqual(after.packages,before.packages);assert.deepEqual(after.drafts,before.drafts);
 assert.ok([...after.media.values()].filter(row=>row.record.classification.dealerId==='dragan').every(row=>row.record.classification.archived));
});

test('retirement without a replacement preserves reversible authoring material and disables speech',async()=>{
 const f=await fixture(),plan=await f.read(),result=await f.apply(plan.impact),entry=result.project.dealerTrash.find(row=>row.dealer.id==='dragan');
 assert.ok(entry);assert.notEqual(entry.dealer.speechProfile?.state,'enabled');assert.equal(result.impact.physicalDeletion,false);
});

test('retirement does not rewrite an unrelated published or saved draft',async()=>{
 const f=await fixture({draft:true}),before=f.pool.snapshot(),plan=await f.read();await f.apply(plan.impact);
 assert.deepEqual(f.pool.snapshot().drafts,before.drafts);assert.deepEqual(f.pool.snapshot().packages,before.packages);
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
 f.pool.fail('audit');const before=f.pool.snapshot();await assert.rejects(f.apply(plan.impact));assert.deepEqual(f.pool.snapshot(),before);
 const results=await Promise.allSettled([f.apply(plan.impact),f.apply(plan.impact)]);
 assert.equal(results.filter(row=>row.status==='fulfilled').length,1);
 assert.equal(results.find(row=>row.status==='rejected').reason.code,'studio_conflict');
});

test('explicit replacement updates only selected room, preserves neighbour config and server-owned settings',async()=>{
 const f=await fixture({active:true}),original=await f.pack(),before=f.pool.snapshot();
 const unselected=await f.read();assert.deepEqual(unselected.impact.blockers,[]);assert.equal(unselected.impact.replacementRequired,false);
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

// A company package over 30 720 characters (written with v50 and Studio 026) is rewritable at its own
// size: the check and the retirement re-encode it without a limit context and never answer 413.
test('retirement of a dealer in a published package over 30720 characters checks and applies without 413',async()=>{
 const f=await fixture({active:true,large:true}),original=await f.pack();
 assert.ok(original.branding._scoutPresentation.data.length>30720,'the fixture package is over the legacy limit');
 const plan=await f.read({replacementDealerId:'paow'});assert.deepEqual(plan.impact.blockers,[]);
 const result=await f.apply(plan.impact,{replacementDealerId:'paow'}),next=await f.pack();
 assert.ok(!result.project.dealers.some(row=>row.id==='dragan'));assert.equal(next.revision>original.revision,true);
 // The replacement's rows come from the new capture, without notes: the rewrite is smaller and still readable.
 assert.ok(next.branding._scoutPresentation.data.length<original.branding._scoutPresentation.data.length);assert.ok(readPackagePresentation(next));
 const old=readPackagePresentation(original),kept=readPackagePresentation(next);
 assert.ok(old.playback.media.some(row=>row.classification.notes)&&kept.playback.media.every(row=>row.classification.notes===''));
});

test('actual old dealer game pin does not block retirement or rewrite its frozen configuration',async()=>{
 const f=await fixture({active:true}),pack=await f.pack();
 f.pool.setRoomState('dragan-table',{roomId:'dragan-table',configVersion:pack.branding.roomGameConfigVersions['dragan-table']});
 const before=f.pool.snapshot(),plan=await f.read();assert.deepEqual(plan.impact.blockers,[]);
 await f.apply(plan.impact);const after=f.pool.snapshot();assert.deepEqual(after.roomConfigs,before.roomConfigs);assert.deepEqual(after.packages,before.packages);
});

// Dealer kommer in / går ut (v46): the project adopts the slot after the package was frozen without it. The
// replacement's fresh capture carries the retained dealer's empty slot line; that is no playback conflict.
test('replacement after the project adopted Dealer kommer in / går ut merges with a package frozen before the slot',async()=>{
 const f=await fixture({active:true});
 const adopted=await f.repository.saveDocument('project',{value:ensureSeedEvent(f.project.value,'transition.scene'),expectedRevision:f.project.revision,actor:'fixture'});
 assert.ok(adopted.value.lines.some(row=>row.dealerId==='paow'&&row.eventId==='transition.scene'));
 assert.ok(!readPackagePresentation(await f.pack()).playback.lines.some(row=>row.eventId==='transition.scene'),'the frozen package predates the slot');
 const plan=await f.read({replacementDealerId:'paow',expectedRevision:adopted.revision});assert.deepEqual(plan.impact.blockers,[]);
 const result=await f.apply(plan.impact,{replacementDealerId:'paow',expectedRevision:adopted.revision}),next=readPackagePresentation(await f.pack());
 assert.ok(!result.project.dealers.some(row=>row.id==='dragan'));
 assert.deepEqual(next.registeredDealers.map(row=>row.id),['paow']);
 const scene=next.playback.lines.filter(row=>row.eventId==='transition.scene');
 assert.equal(scene.length,1);assert.equal(scene[0].dealerId,'paow');assert.ok(scene[0].variants.every(row=>row.videoGenerationId===null),'the empty slot is carried, never invented');
});

test('a room already explicitly using another dealer needs no replacement despite an obsolete scene default',async()=>{
 const f=await fixture({active:true});
 await f.stored(async store=>{
  const current=await f.pack(),presentation=readPackagePresentation(current),lane=presentation.lanes.find(row=>row.id==='dragan-scene');
  lane.dealers.push('paow');lane.layers.dealer.allowed.push('paow');
  const branding=withPackagePresentation({...current.branding,roomOverrides:{'dragan-table':{dealer:'paow'}}},presentation,{allowExtended:true});
  const material=resolveNativeRoomGameMaterial({package:{...current,branding},room:room('dragan'),language:'sv'},{version:2});
  await store.publishRoomGameConfig({actor:'fixture',operatorId:'north',expectedRevision:current.revision,lanes:current.lanes,games:current.games,tables:current.tables,rooms:current.rooms,branding},
   {roomId:'dragan-table',gameConfig:{language:'sv',limitPreset:'casual'},material});
 });
 const before=await f.pack(),plan=await f.read();
 assert.equal(plan.impact.replacementRequired,false);assert.deepEqual(plan.impact.blockers,[]);
 await f.apply(plan.impact);
 const after=await f.pack();assert.deepEqual(after.branding.roomGameConfigVersions,before.branding.roomGameConfigVersions);
 assert.deepEqual(after,before,'the room keeps its explicit same-company dealer override');
});

test('retirement does not inspect or alter a malformed engine record to remove visual choices',async()=>{
 const f=await fixture({active:true});f.pool.setRoomState('dragan-table',{roomId:'dragan-table',configVersion:'unknown'});
 const before=f.pool.snapshot(),plan=await f.read();assert.deepEqual(plan.impact.blockers,[]);await f.apply(plan.impact);
 assert.deepEqual(f.pool.snapshot().roomStates,before.roomStates);
});

test('replacement never silently inherits another dealer profile and rejects unavailable exact clips',async()=>{
 const f=await fixture({active:true,unprofiled:true}),first=await f.read({replacementDealerId:'paow'});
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
 assert.deepEqual(after.presentation,before.presentation,'immutable standard capture stays exact; runtime suppresses the absent dealer');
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

// Ta bort with a replacement is the only way left to retire (dealers/delete -> retireDealer). Wrong staff, a foreign
// workspace, another origin and an authorization revoked before the write are all refused before anything is written.
test('Ta bort with a replacement retires only for scoped staff, same origin and fresh authorization',async()=>{
 const f=await fixture({active:true}),plan=await f.read({replacementDealerId:'paow'});assert.deepEqual(plan.impact.blockers,[]);
 const config={allowedOrigins:['https://studio.example'],publicHosts:['studio.example'],apiBase:'/api/admin',authBase:'/api/auth',scope,unifiedUi:true};
 const body={dealerId:'dragan',expectedRevision:f.project.revision,replacementDealerId:'paow',impactToken:plan.impact.token};
 const mediaDeletion={checkDealer:async()=>{throw Error('an active dealer is not checked here');},removeDealer:async()=>{throw Error('Ta bort must stop before its physical step');}};
 for(const invalid of ['partner','scope','origin','revoked']){
  let calls=0;const before=f.pool.snapshot();
  const api=createStudioDealerApi({repository:f.repository,config,videoRegistry:async()=>f.inventory,mediaDeletion,mutationTransaction:work=>withNativeFilmedPlanningReadiness(true,work),
   authorize:async()=>({user:'Admin',role:invalid==='partner'||invalid==='revoked'&&++calls>1?'partner':'admin',scope:invalid==='scope'?{...scope,workspaceId:'other'}:scope})});
  const response=await api.handle(new Request('https://studio.example/api/dealers/delete',{method:'POST',headers:{origin:invalid==='origin'?'https://other.example':'https://studio.example','sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(body)}));
  assert.equal(response.status,403,invalid);assert.deepEqual(f.pool.snapshot(),before,invalid);
  if(invalid==='revoked')assert.equal(calls,2,'the retirement write asked again and was refused');
 }
});
