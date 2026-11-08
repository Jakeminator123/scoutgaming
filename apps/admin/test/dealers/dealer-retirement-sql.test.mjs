import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../fixtures/standard-appearance.mjs';
import {dealerRetirementPlan,retireDealer} from '../../lib/dealers/dealer-retirement.mjs';
import {wrapNativePresentationRepository} from '../../lib/presentation-runtime-readiness.mjs';
import {createNativePresentationMutationTransaction} from '../../lib/studio-native-runtime.mjs';
import {presentationCapabilitiesForVersion,PRESENTATION_CAPABILITY_VERSION_HEADER} from '../../../../packages/presentation/capability-contract.mjs';
import {createSharedRoomAccess} from '../../../../services/game/shared-room/shared-room-access.mjs';
import {assertLifecyclePackages} from '../../lib/dealers/dealer-lifecycle.mjs';
import {archiveRoomInStore} from '../fixtures/archived-lifecycle.mjs';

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
 // The dealers/retire route is gone; Ta bort retires internally through retireDealer. Like Ta bort's route the
 // answer carries the fresh inventory, and a refusal keeps its own status instead of reading as success.
 const request=async body=>{
  try{const result=await retireDealer({repository,videoRegistry,mutationTransaction,stillAuthorized:async()=>'synthetic-admin',body});return {status:200,body:{...result,inventory:await videoRegistry()}};}
  catch(error){return {status:Number.isInteger(error?.statusCode)?error.statusCode:500,body:{code:error?.code??String(error)}};}
 };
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

test('isolated SQL retires an archived room dealer despite its pinned window and preserves frozen history',async t=>{
 const f=await fixture(t,'background',{differentDealer:true,neighbour:true}),r=await retirement(f);
 const current=await f.store.getCurrentPackage('target'),neighbour=current.rooms.find(room=>room.id!==f.target.room.id);
 const oldVersion=current.branding.roomGameConfigVersions[neighbour.id];
 // A real persisted old window remains proof, never a visual deletion lock.
 await archiveRoomInStore({repository:f.raw,operatorId:'target',roomId:f.target.room.id});
 const pack=await f.store.getCurrentPackage('target');
 await f.store.saveBrandingDraft({actor:'fixture',operatorId:'target',expectedPackageRevision:pack.revision,expectedDraftRevision:0,branding:pack.branding,sourcePackageRevision:current.revision});
 const plan=await r.read(null);assert.deepEqual(plan.impact.blockers,[]);assert.equal(plan.impact.replacementRequired,false);
 const before=await r.snapshot(),oldDraft=await f.store.getBrandingDraft('target');
 const result=await r.apply(plan),after=await r.snapshot(),latest=await f.store.getCurrentPackage('target');
 assert.equal(result.impact.physicalDeletion,false);assert.equal(result.project.dealers.some(row=>row.id==='dragan'),false);
 assert.equal(latest.branding.roomGameConfigVersions[neighbour.id],oldVersion);
 assert.deepEqual(after.configs,before.configs);assert.deepEqual(after.heads,before.heads);
 assert.deepEqual(after.packages,before.packages);assert.deepEqual(after.pins,before.pins);
 assert.equal(after.media.length,before.media.length);
 for(const row of after.media){const old=before.media.find(item=>item.id===row.id);for(const key of ['pathname','sha256','size','deletion','retainedBank'])assert.deepEqual(row.record[key],old.record[key]);}
 assert.deepEqual(await f.store.getBrandingDraft('target'),oldDraft);
 await assertNewLaunch(f,neighbour,oldVersion);
});

test('isolated SQL replaces the exact active dealer while preserving neighbour launch, original snapshots and server settings',async t=>{
 const f=await fixture(t,'table',{differentDealer:true,neighbour:true}),r=await retirement(f);
 const before=await r.snapshot(),pack=await f.store.getCurrentPackage('target'),neighbour=pack.rooms.find(room=>room.id!==f.target.room.id);
 const plan=await r.read('paow');assert.deepEqual(plan.impact.blockers,[]);assert.deepEqual(plan.impact.rooms.map(row=>row.id),[f.target.room.id]);
 const old=JSON.parse(before.configs.find(row=>row.version===pack.branding.roomGameConfigVersions[f.target.room.id]).body);
 await r.apply(plan);
 const after=await r.snapshot(),latest=await f.store.getCurrentPackage('target'),changed=JSON.parse(after.configs.find(row=>row.version===latest.branding.roomGameConfigVersions[f.target.room.id]).body);
 assert.equal(changed.material.dealerId,'paow');
 for(const key of ['language','limitPreset','limits','chips','refill','betMs','actionMs'])assert.deepEqual(changed[key],old[key]);
 assert.equal(latest.branding.roomGameConfigVersions[neighbour.id],pack.branding.roomGameConfigVersions[neighbour.id]);
 for(const config of before.configs)assert.deepEqual(after.configs.find(row=>row.version===config.version),config);
 await assertNewLaunch(f,f.target.room,pack.branding.roomGameConfigVersions[f.target.room.id]);
 await assertNewLaunch(f,neighbour,pack.branding.roomGameConfigVersions[neighbour.id]);
});

test('retirement preserves unrelated bare branding and changes only the retired dealer choice',async t=>{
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
 assert.equal(response.body.project.dealers.some(row=>row.id==='dragan'),false);
 const inventory=response.body.inventory.videos,retired=inventory.filter(row=>row.dealer==='dragan');
 assert.deepEqual(inventory.map(row=>row.id).sort(),(await f.raw.listMedia({limit:5000})).map(row=>row.id).sort());
 assert.ok(retired.length>0);for(const row of retired)assert.equal(row.classification.archived,true,row.id);
 assert.ok(inventory.filter(row=>row.dealer==='paow').every(row=>row.classification.archived!==true));
 const stale=await r.request({dealerId:'dragan',expectedRevision:(await f.raw.readDocument('project')).revision,
  replacementDealerId:'paow',discardRestore:false,impactToken:plan.impact.token});
 assert.notEqual(stale.status,200,'a spent token cannot retire again');
 assert.deepEqual(await f.store.getBrandingDraft('source'),untouched);
 assert.deepEqual(await f.store.getCurrentPackage('source'),source);
 assert.deepEqual((await f.store.getBrandingDraft('target')).branding,{dealer:'paow',lane:'target-lane',label:'target draft'});
});
