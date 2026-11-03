import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../fixtures/standard-appearance.mjs';
import {dealerRetirementPlan,retireDealer} from '../../lib/dealers/dealer-retirement.mjs';
import {wrapNativePresentationRepository} from '../../lib/presentation-runtime-readiness.mjs';
import {createNativePresentationMutationTransaction} from '../../lib/studio-native-runtime.mjs';
import {presentationCapabilitiesForVersion,PRESENTATION_CAPABILITY_VERSION_HEADER} from '../../../../packages/presentation/capability-contract.mjs';
import {createSharedRoomAccess} from '../../../../services/game/shared-room-access.mjs';
import {assertLifecyclePackages} from '../../lib/dealers/dealer-lifecycle.mjs';
import {createStudioDealerApi} from '../../lib/studio-dealer-api.mjs';

async function retirement(f){
 const repository=wrapNativePresentationRepository(f.raw,{env:{CROUPIER_BACKEND_ORIGIN:'https://runtime.invalid'},
  fetchImpl:async(_url,{headers})=>Response.json(presentationCapabilitiesForVersion(Number(headers[PRESENTATION_CAPABILITY_VERSION_HEADER])))});
 const videoRegistry=async()=>({videos:(await f.raw.listMedia({limit:5000})).map(row=>({...row,dealer:row.classification.dealerId,bytes:row.size,available:true,integrity:'verified'})),families:[],summary:{readable:true,snapshotReadable:true}});
 const mutationTransaction=createNativePresentationMutationTransaction({repository,pool:f.pool,scope:f.scope,boDb:{transaction:async work=>work()}});
 const input=async replacementDealerId=>({dealerId:'dragan',expectedRevision:(await f.raw.readDocument('project')).revision,replacementDealerId});
 const read=async replacementDealerId=>dealerRetirementPlan({repository,inventory:await videoRegistry(),...await input(replacementDealerId)});
 const apply=async(plan,{discardRestore=false,...extra}={})=>retireDealer({repository,videoRegistry,mutationTransaction,stillAuthorized:async()=>'synthetic-admin',
  body:{...await input(plan.impact.replacementRequired?'paow':null),impactToken:plan.impact.token,discardRestore,...extra}});
 const snapshot=async()=>({...await f.snapshot(),media:(await f.pool.query('SELECT id,revision,record FROM croupier_studio.media_records ORDER BY id')).rows,
  drafts:(await f.pool.query('SELECT operator_id,draft_revision,base_package_revision,source_package_revision,branding FROM croupier_studio.operator_branding_drafts ORDER BY operator_id,draft_revision')).rows,
  audit:(await f.pool.query('SELECT action,subject,revision FROM croupier_studio.audit_events ORDER BY at,event_id')).rows});
 const origin='https://retirement.invalid',api=createStudioDealerApi({repository,videoRegistry,mutationTransaction,
  config:{scope:f.scope,apiBase:'/api/admin',unifiedUi:true,allowedOrigins:[origin],publicHosts:['retirement.invalid']},
  authorize:async()=>({user:'synthetic-admin',role:'admin',scope:f.scope})});
 const request=async body=>{const response=await api.handle(new Request(origin+'/api/dealers/retire',{method:'POST',
  headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(body)}));
  return {status:response.status,body:await response.json()};};
 return {repository,read,apply,snapshot,request};
}

async function assertNewLaunch(f,room,version){
 const session={actorId:'fixture-player',sessionId:'player-'+'a'.repeat(64),partnerKeyId:null,expiresAt:Date.now()+600000};
 const auth={binding:async()=>session,bindingById:async()=>session};
 const access=createSharedRoomAccess({repository:f.raw,scope:f.scope,auth,commandAuth:auth});
 const binding=await access.authorize(new Request('https://engine.invalid/shared-room/'+room.id),{roomId:room.id});
 const context=await f.raw.transaction(()=>access.readPresentationContextLocked(binding,{configVersion:version}));
 assert.equal(context.context.roomId,room.id);
}

test('isolated SQL retires a roomless dealer restoration source and draft base atomically without touching bytes or a neighbour config',async t=>{
 const f=await fixture(t,'background',{differentDealer:true,neighbour:true}),r=await retirement(f);
 const current=await f.store.getCurrentPackage('target'),neighbour=current.rooms.find(room=>room.id!==f.target.room.id);
 const oldVersion=current.branding.roomGameConfigVersions[neighbour.id];
 // A real persisted old window fences retirement even after room archival.
 const admin=await f.raw.readDocument('administration');
 const archived=await f.request('room-lifecycle',{operatorId:'target',roomId:f.target.room.id,archived:true,
  expectedAdministrationRevision:admin.revision,expectedPackageRevision:current.revision});
 assert.equal(archived.status,200,JSON.stringify(archived.body));
 const pack=await f.store.getCurrentPackage('target');
 await f.store.saveBrandingDraft({actor:'fixture',operatorId:'target',expectedPackageRevision:pack.revision,expectedDraftRevision:0,branding:pack.branding,sourcePackageRevision:current.revision});
 const locked=await r.read(null);assert.equal(locked.impact.rooms.length,0);assert.equal(locked.impact.retainedWindows,1);
 assert.ok(locked.impact.blockers.includes('studio_dealer_retirement_active_window'));
 const pinned=await r.snapshot();await assert.rejects(r.apply(locked,{discardRestore:true}),{code:'studio_dealer_retirement_active_window'});assert.deepEqual(await r.snapshot(),pinned);
 await f.pool.query('DELETE FROM croupier_game.shared_table_rooms WHERE room_id=$1',[f.target.room.id]);
 const oldDraft=await f.store.getBrandingDraft('target');
 await f.store.saveBrandingDraft({actor:'fixture',operatorId:'target',expectedPackageRevision:pack.revision,expectedDraftRevision:oldDraft.revision,
  branding:{dealer:'dragan',lane:'target-lane',label:'retired choices'},sourcePackageRevision:current.revision});
 const plan=await r.read(null);assert.deepEqual(plan.impact.blockers,[]);assert.equal(plan.impact.restoreRooms.length,1);assert.equal(plan.impact.drafts.length,1);
 const before=await r.snapshot();await assert.rejects(r.apply(plan),{code:'studio_dealer_retirement_restore_confirmation'});assert.deepEqual(await r.snapshot(),before);
 f.failPublication();await assert.rejects(r.apply(plan,{discardRestore:true}));assert.deepEqual(await r.snapshot(),before,'project, draft, package, head and journal all roll back');
 const result=await r.apply(plan,{discardRestore:true}),after=await r.snapshot(),latest=await f.store.getCurrentPackage('target');
 assert.equal(result.impact.physicalDeletion,false);assert.equal(result.project.dealers.some(row=>row.id==='dragan'),false);
 assert.equal(latest.branding.roomGameConfigVersions[neighbour.id],oldVersion);
 assert.deepEqual(after.configs,before.configs);assert.deepEqual(after.heads,before.heads);
 assert.deepEqual(after.packages.filter(row=>row.operator_id==='source'),before.packages.filter(row=>row.operator_id==='source'));
 assert.equal(after.media.length,before.media.length);
 for(const row of after.media){const old=before.media.find(item=>item.id===row.id);for(const key of ['pathname','sha256','size','deletion','retainedBank'])assert.deepEqual(row.record[key],old.record[key]);}
 const draft=await f.store.getBrandingDraft('target');assert.equal(draft.basePackageRevision,latest.revision);assert.equal(draft.sourcePackageRevision,null);
 assert.deepEqual(draft.branding,{label:'retired choices'},'only the retired dealer and removed scene are cleared');
 assertLifecyclePackages(await f.raw.listLifecyclePackages(),{dealerId:'dragan'});
 await assertNewLaunch(f,neighbour,oldVersion);
});

test('isolated SQL replaces the exact active dealer while preserving neighbour launch, original snapshots and server settings',async t=>{
 const f=await fixture(t,'table',{differentDealer:true,neighbour:true}),r=await retirement(f);
 await f.pool.query('DELETE FROM croupier_game.shared_table_rooms WHERE room_id=$1',[f.target.room.id]);
 const before=await r.snapshot(),pack=await f.store.getCurrentPackage('target'),neighbour=pack.rooms.find(room=>room.id!==f.target.room.id);
 const plan=await r.read('paow');assert.deepEqual(plan.impact.blockers,[]);assert.deepEqual(plan.impact.rooms.map(row=>row.id),[f.target.room.id]);
 const old=JSON.parse(before.configs.find(row=>row.version===pack.branding.roomGameConfigVersions[f.target.room.id]).body);
 await r.apply(plan);
 const after=await r.snapshot(),latest=await f.store.getCurrentPackage('target'),changed=JSON.parse(after.configs.find(row=>row.version===latest.branding.roomGameConfigVersions[f.target.room.id]).body);
 assert.equal(changed.material.dealerId,'paow');
 for(const key of ['language','limitPreset','limits','chips','refill','betMs','actionMs'])assert.deepEqual(changed[key],old[key]);
 assert.equal(latest.branding.roomGameConfigVersions[neighbour.id],pack.branding.roomGameConfigVersions[neighbour.id]);
 for(const config of before.configs)assert.deepEqual(after.configs.find(row=>row.version===config.version),config);
 await assertNewLaunch(f,neighbour,pack.branding.roomGameConfigVersions[neighbour.id]);
});

test('retirement API preserves unrelated bare branding and changes only the retired dealer choice',async t=>{
 const f=await fixture(t,'table',{differentDealer:true,neighbour:true}),r=await retirement(f);
 await f.pool.query('DELETE FROM croupier_game.shared_table_rooms WHERE room_id=$1',[f.target.room.id]);
 const source=await f.store.getCurrentPackage('source'),target=await f.store.getCurrentPackage('target');
 const untouched=await f.store.saveBrandingDraft({actor:'fixture',operatorId:'source',expectedPackageRevision:source.revision,
  expectedDraftRevision:0,branding:{dealer:'paow',lane:'standard-lane',label:'untouched source'}});
 await f.store.saveBrandingDraft({actor:'fixture',operatorId:'target',expectedPackageRevision:target.revision,
  expectedDraftRevision:0,branding:{dealer:'dragan',lane:'target-lane',label:'target draft'}});
 const plan=await r.read('paow');assert.deepEqual(plan.impact.blockers,[]);
 assert.deepEqual(plan.impact.drafts,[{operatorId:'target'}]);
 const response=await r.request({dealerId:'dragan',expectedRevision:(await f.raw.readDocument('project')).revision,
  replacementDealerId:'paow',discardRestore:false,impactToken:plan.impact.token});
 assert.equal(response.status,200,JSON.stringify(response.body));
 assert.deepEqual(await f.store.getBrandingDraft('source'),untouched);
 assert.deepEqual(await f.store.getCurrentPackage('source'),source);
 assert.deepEqual((await f.store.getBrandingDraft('target')).branding,{dealer:'paow',lane:'target-lane',label:'target draft'});
});
