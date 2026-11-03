import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPglitePool} from '../fixtures/pglite-pool.mjs';
import {planStudioMigrations,applyStudioMigrations} from '../../ops/neon-studio/migrations.mjs';
import {createStudioRepository} from '../../packages/studio-registry/server/document-repository.mjs';
import {createOperatorStore} from '../../packages/operators/server/operator-store.mjs';
import {canonicalStudioJson} from '../../packages/studio-registry/server/storage-contract.mjs';
import {defaultPresentationLane} from '../../packages/presentation/contracts/studio-model.mjs';
import {cloudPresentationFixture} from '../../apps/studio/test/fixtures/cloud-presentation.mjs';
import {withPackagePresentation} from '../../packages/presentation/server/presentation-package.mjs';
import {withOperatorLifecycle} from '../../packages/operators/server/operator-lifecycle.mjs';
import {assertLifecyclePackages} from '../../apps/studio/lib/dealers/dealer-lifecycle.mjs';
import {readReachablePackageReferences,packageRoomReferences} from '../../packages/studio-registry/server/reachable-package-references.mjs';
import {ROOM_GAME_TIMERS,ROOM_LIMIT_PRESETS} from '../../packages/presentation/contracts/room-game-config.mjs';
import {assertPresentationAvailable} from '../../packages/studio-registry/server/presentation-availability.mjs';
import {layerAssetPath} from '../../packages/presentation/contracts/presentation-layers.mjs';

test('frozen room assets required by runtime remain owners even when their layer is disabled',()=>{
 const lane=defaultPresentationLane('nora');
 const assets=[1,2,3].map(index=>{
  const asset={schemaVersion:1,id:`00000000-0000-4000-8000-${String(index).padStart(12,'0')}`,role:'background',label:`Background ${index}`,
   sha256:String(index).repeat(64),size:128,contentType:'image/png',width:1920,height:1080};
  return {...asset,pathname:layerAssetPath(asset)};
 });
 lane.layers.background={enabled:false,mode:'image',default:assets[0].id,allowed:assets.slice(0,2).map(row=>row.id)};
 const presentation={...cloudPresentationFixture({lanes:[lane],assets}).presentation,assets};
 const room={id:'room-one',operatorId:'one',presentationLaneId:lane.id};
 const references=packageRoomReferences({operatorId:'one',lanes:[lane.id],tables:[room.id],branding:{}},room,presentation);
 assert.deepEqual(references.assets.map(row=>row.id),assets.slice(0,2).map(row=>row.id));
});

// Real PostgreSQL SQL, isolated synthetic records; PGlite serializes sessions.
// This proves transaction rollback/CAS, not cross-session advisory contention.
async function fixture(t,{layer=false}={}){
 const pool=await createPglitePool();t.after(()=>pool.end());
 const plan=await planStudioMigrations({pool});await applyStudioMigrations({pool,expectedTarget:plan.target,confirm:true});
 const scope={environment:'reachable-test',workspaceId:'isolated'},repo=createStudioRepository({pool,scope});
 const lane=defaultPresentationLane('nora');lane.dealers=['nora','paow'];lane.layers.dealer.allowed=['nora','paow'];
 const asset={schemaVersion:1,id:'00000000-0000-4000-8000-000000000001',role:'background',label:'Synthetic background',
  sha256:'1'.repeat(64),size:128,contentType:'image/png',width:1920,height:1080};asset.pathname=layerAssetPath(asset);
 if(layer)lane.layers.background={enabled:true,mode:'image',default:asset.id,allowed:[asset.id]};
 const cloud=cloudPresentationFixture({lanes:[lane],...(layer?{assets:[asset]}:{})});
 await repo.initializeDocument('project',{value:cloud.project,actor:'fixture'});
 for(const {revision,...row}of cloud.mediaRows)await repo.registerMedia(row,{actor:'fixture'});
 const store=await createOperatorStore({sql:pool,scope});
 for(const id of ['one','two'])await store.createOperator({operatorId:id,slug:id,name:id,actor:'fixture'});
 const room={schemaVersion:2,id:'room-one',name:'Room',operatorId:'one',presentationLaneId:lane.id,gameLaneId:'fixture-lane',state:'live'};
 const publish=(operatorId='one',extra={})=>store.publishPackage({operatorId,actor:'fixture',lanes:[lane.id],games:['blackjack'],tables:[],rooms:[],
  branding:withPackagePresentation({},cloud.presentation),...extra});
 const empty=(operatorId='one',extra={})=>publish(operatorId,{lanes:[],games:[],tables:[],rooms:[],branding:{},...extra});
 const references=()=>repo.listLifecyclePackages();
 const blocked=async(dealerId)=>assertLifecyclePackages(await references(),{dealerId});
 const snapshot=async()=>(await pool.query(`SELECT (SELECT count(*) FROM croupier_studio.operator_packages) packages,
  (SELECT count(*) FROM croupier_studio.operator_branding_drafts) drafts,(SELECT count(*) FROM croupier_studio.operator_audit_events) audits`)).rows;
 return {pool,scope,repo,store,cloud,lane,room,publish,empty,references,blocked,snapshot,asset};
}

test('unbound package and draft history release references; latest package, current draft and explicit source retain them',async t=>{
 const f=await fixture(t),old=await f.publish();
 await assert.rejects(f.blocked('nora'),{code:'studio_dealer_published'});
 const current=await f.empty();await f.blocked('nora');
 const draft=await f.store.saveBrandingDraft({operatorId:'one',actor:'fixture',expectedPackageRevision:current.revision,expectedDraftRevision:0,
  branding:{},sourcePackageRevision:old.revision});
 await assert.rejects(f.blocked('nora'),{code:'studio_dealer_published'});
 const clean=await f.store.saveBrandingDraft({operatorId:'one',actor:'fixture',expectedPackageRevision:current.revision,expectedDraftRevision:draft.revision,branding:{}});
 await f.blocked('nora');
 await f.store.saveBrandingDraft({operatorId:'one',actor:'fixture',expectedPackageRevision:current.revision,expectedDraftRevision:clean.revision,branding:old.branding});
 await assert.rejects(f.blocked('nora'),{code:'studio_dealer_published'});
});

test('archived room source protects its selected dealer, not other dealers or recursively obsolete restore metadata',async t=>{
 const f=await fixture(t),room=f.room;
 const old=await f.publish('one',{tables:[room.id],rooms:[room],branding:withPackagePresentation({dealer:'paow'},f.cloud.presentation)});
 const lifecycle={schemaVersion:1,operator:null,rooms:[{archivedAt:'2026-11-01T00:00:00.000Z',room,
  gameLane:{schemaVersion:1,id:'fixture-lane',label:'Fixture',renderer:'portrait-video',dealer:'paow',mediaCollection:'paow-presentation'},sourcePackageRevision:old.revision}]};
 await f.empty('one',{branding:withOperatorLifecycle({},lifecycle),lifecycle:{resourceType:'room',resourceId:room.id,archived:true}});
 await f.blocked('nora');await assert.rejects(f.blocked('paow'),{code:'studio_dealer_published'});
 await f.empty('one',{branding:{},lifecycle:{resourceType:'room',resourceId:room.id,archived:true,deleted:true}});
 await f.blocked('paow');
});

test('current config heads and persistent pins protect exact selected material; historical heads alone do not',async t=>{
 const f=await fixture(t),room=f.room;
 const old=await f.publish('one',{tables:[room.id],rooms:[room],branding:withPackagePresentation({dealer:'paow'},f.cloud.presentation)});
 const preset=ROOM_LIMIT_PRESETS.prive,media=f.cloud.mediaRows.find(row=>row.classification.dealerId==='paow');
 const body={roomId:room.id,operatorId:'one',packageRevision:old.revision,presentationLaneId:room.presentationLaneId,
  configVersion:'room-config-00000000-0000-4000-8000-000000000001',presentationHash:createHash('sha256').update(canonicalStudioJson(f.cloud.presentation)).digest('hex'),
  language:'sv',limitPreset:'prive',...ROOM_GAME_TIMERS,limits:{min:preset.min,max:preset.max,sideMax:preset.sideMax},chips:[...preset.chips],refill:preset.refill,
  leadMs:0,cardMs:1000,material:{revision:'synthetic-test',dealerId:'paow',language:'sv',leadMs:0,cardMs:1000,media:[{id:media.id,sha256:media.sha256}]}};
 await f.pool.query('INSERT INTO croupier_game.shared_table_configs(room_id,version,body) VALUES($1,$2,$3)',[room.id,body.configVersion,JSON.stringify(body)]);
 await f.pool.query('INSERT INTO croupier_game.shared_table_config_heads(room_id,version) VALUES($1,$2)',[room.id,body.configVersion]);
 const selected=cloudPresentationFixture({lanes:[defaultPresentationLane('paow')]});
 await f.publish('one',{tables:[room.id],rooms:[room],branding:withPackagePresentation({},selected.presentation)});
 // A current owner keeps the old config, but its unrelated allowed dealer is free.
 await f.blocked('nora');await assert.rejects(f.blocked('paow'),{code:'studio_dealer_published'});
 await f.empty();await f.blocked('paow'); // the orphaned config head is history
 await f.pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',
  [room.id,JSON.stringify({roomId:room.id,configVersion:body.configVersion})]);
 await f.blocked('nora');await assert.rejects(f.blocked('paow'),{code:'studio_dealer_published'});
 // A pin never falls back to the current package if its exact source is broken.
 await f.pool.query('UPDATE croupier_game.shared_table_configs SET body=$3 WHERE room_id=$1 AND version=$2',
  [room.id,body.configVersion,JSON.stringify({...body,presentationHash:'0'.repeat(64)})]);
 await assert.rejects(f.references());
 await f.pool.query('UPDATE croupier_game.shared_table_configs SET body=$3 WHERE room_id=$1 AND version=$2',
  [room.id,body.configVersion,JSON.stringify(body)]);
 await f.pool.query(`UPDATE croupier_studio.operator_packages SET rooms=NULL WHERE environment_id=$1 AND workspace_id=$2
  AND operator_id='one' AND package_revision<$3`,[f.scope.environment,f.scope.workspaceId,(await f.store.getCurrentPackage('one')).revision]);
 await assert.rejects(f.references(),{code:'studio_media_delete_coverage_incomplete'});
});

test('cross-company references remain owners while another environment does not enter scoped lifecycle inventory',async t=>{
 const f=await fixture(t);await f.publish('one');await f.empty('one');await f.publish('two');
 await assert.rejects(f.blocked('nora'),{code:'studio_dealer_published'});
 await f.empty('two');await f.blocked('nora');
 await f.pool.query(`INSERT INTO croupier_studio.operators(environment_id,workspace_id,operator_id,slug,name,status,created_at_ms)
  VALUES('other-env','isolated','one','one','Other','active',1)`);
 await f.pool.query(`INSERT INTO croupier_studio.operator_packages(environment_id,workspace_id,operator_id,package_revision,lanes,games,tables,branding,published_at_ms,rooms)
  SELECT 'other-env',workspace_id,operator_id,1,lanes,games,tables,branding,published_at_ms,rooms FROM croupier_studio.operator_packages
  WHERE environment_id=$1 AND workspace_id=$2 AND operator_id='one' AND package_revision=1`,[f.scope.environment,f.scope.workspaceId]);
 await f.blocked('nora');
 const foreign=await readReachablePackageReferences((sql,args)=>f.pool.query(sql,args),{...f.scope,environment:'other-env'});
 assert.throws(()=>assertLifecyclePackages(foreign.packages,{dealerId:'nora'}),{code:'studio_dealer_published'});
 const physical=await f.repo.inspectMediaDeletion(f.cloud.mediaRows.find(row=>row.classification.dealerId==='nora'));
 assert.throws(()=>assertLifecyclePackages(physical.packages,{dealerId:'nora'}),{code:'studio_dealer_published'});
});

test('old draft restore/publication after media archive or deletion fails before any write; missing dealer and failed CAS also reject',async t=>{
 const f=await fixture(t),old=await f.publish(),current=await f.empty();
 const record=f.cloud.mediaRows[0];
 await f.pool.query(`UPDATE croupier_studio.media_records SET record=jsonb_set(record,'{classification,archived}','true'::jsonb)
  WHERE environment_id=$1 AND workspace_id=$2 AND id=$3::uuid`,[f.scope.environment,f.scope.workspaceId,record.id]);
 const before=await f.snapshot();
 const draft={operatorId:'one',actor:'fixture',expectedPackageRevision:current.revision,expectedDraftRevision:0,branding:old.branding};
 await assert.rejects(f.store.saveBrandingDraft(draft),{code:'studio_presentation_resource_unavailable'});
 await assert.rejects(f.store.saveBrandingDraft({...draft,branding:{},sourcePackageRevision:old.revision}),{code:'studio_presentation_resource_unavailable'});
 await assert.rejects(f.publish('one',{expectedRevision:current.revision}),{code:'studio_presentation_resource_unavailable'});
 await assert.rejects(f.empty('one',{expectedRevision:old.revision}),{code:'studio_conflict'});
 assert.deepEqual(await f.snapshot(),before);
 await f.pool.query(`UPDATE croupier_studio.media_records SET record=jsonb_set(record,'{classification,archived}','false'::jsonb)
  WHERE environment_id=$1 AND workspace_id=$2 AND id=$3::uuid`,[f.scope.environment,f.scope.workspaceId,record.id]);
 for(const state of ['pending','deleted']){
  await f.pool.query(`UPDATE croupier_studio.media_records SET record=jsonb_set(record,'{deletion}',$4::jsonb)
   WHERE environment_id=$1 AND workspace_id=$2 AND id=$3::uuid`,[f.scope.environment,f.scope.workspaceId,record.id,JSON.stringify({state})]);
  await assert.rejects(f.store.saveBrandingDraft(draft),{code:'studio_presentation_resource_unavailable'});
  assert.deepEqual(await f.snapshot(),before);
 }
 await f.pool.query(`UPDATE croupier_studio.documents SET value=jsonb_set(value,'{dealers}','[]'::jsonb)
  WHERE environment_id=$1 AND workspace_id=$2 AND kind='project'`,[f.scope.environment,f.scope.workspaceId]);
 await assert.rejects(f.store.saveBrandingDraft(draft),{code:'studio_presentation_resource_unavailable'});
 assert.deepEqual(await f.snapshot(),before);
});

test('unresolved explicit source and incomplete SQL coverage fail closed',async t=>{
 const f=await fixture(t),pack=await f.publish();
 await assert.rejects(f.store.saveBrandingDraft({operatorId:'one',actor:'fixture',expectedPackageRevision:pack.revision,expectedDraftRevision:0,
  branding:{},sourcePackageRevision:999}),{code:'studio_conflict'});
 await assert.rejects(readReachablePackageReferences(async()=>({}),f.scope),{code:'studio_media_delete_coverage_incomplete'});
 await assert.rejects(readReachablePackageReferences(async()=>{throw Error('database failed');},f.scope),/database failed/);
});

test('legacy branding choices and exact ID-only media cannot restore a missing resource',async t=>{
 const f=await fixture(t),pack=await f.empty(),before=await f.snapshot();
 for(const branding of [{dealer:'removed-dealer'},{roomOverrides:{'room-one':{dealer:'removed-dealer'}}}]){
  await assert.rejects(f.store.saveBrandingDraft({operatorId:'one',actor:'fixture',expectedPackageRevision:pack.revision,expectedDraftRevision:0,branding}),
   {code:'studio_presentation_resource_unavailable'});
 }
 const missing='99999999-0000-4000-8000-000000000001';
 for(const field of ['videoGenerationId','videoId','mediaId'])await assert.rejects(f.repo.transaction(()=>f.repo.withTransactionClient(client=>
  assertPresentationAvailable((sql,args)=>client.query(sql,args),f.scope,{document:{[field]:missing}}))),{code:'studio_presentation_resource_unavailable'});
 // A layer/object UUID is not implicitly a media row.
 await f.repo.transaction(()=>f.repo.withTransactionClient(client=>assertPresentationAvailable((sql,args)=>client.query(sql,args),f.scope,{document:{id:missing}})));
 assert.deepEqual(await f.snapshot(),before);
});

test('unchanged current history survives branding edits but changed references and another company cannot reuse retired media',async t=>{
 const f=await fixture(t,{layer:true}),old=await f.publish(),other=await f.empty('two');
 await f.pool.query(`UPDATE croupier_studio.media_records SET record=jsonb_set(record,'{classification,archived}','true'::jsonb)
  WHERE environment_id=$1 AND workspace_id=$2`,[f.scope.environment,f.scope.workspaceId]);
 await f.pool.query(`UPDATE croupier_studio.documents SET value=jsonb_set(value,'{dealers}','[]'::jsonb)
  WHERE environment_id=$1 AND workspace_id=$2 AND kind='project'`,[f.scope.environment,f.scope.workspaceId]);
 const branding={...old.branding,color:'#123456'};
 const next=await f.publish('one',{expectedRevision:old.revision,branding});
 const draft=await f.store.saveBrandingDraft({operatorId:'one',actor:'fixture',expectedPackageRevision:next.revision,expectedDraftRevision:0,branding});
 assert.equal(draft.branding.color,'#123456');
 const before=await f.snapshot(),changed=structuredClone(f.cloud.presentation);changed.lanes[0].label='Changed frozen selection';
 for(const candidate of [{branding:withPackagePresentation({},changed)},{branding:{...branding,dealer:'nora'}}])
  await assert.rejects(f.publish('one',{expectedRevision:next.revision,...candidate}),{code:'studio_presentation_resource_unavailable'});
 await assert.rejects(f.publish('two',{expectedRevision:other.revision,branding}),{code:'studio_presentation_resource_unavailable'});
 await assert.rejects(f.publish('one',{expectedRevision:old.revision,branding}),{code:'studio_conflict'});
 assert.deepEqual(await f.snapshot(),before);
});

test('discarding old content can publish after its media was archived; importing old project cannot resurrect that media',async t=>{
 const f=await fixture(t);await f.publish();const snapshot=await f.repo.exportSnapshot(),record=f.cloud.mediaRows.find(row=>row.classification.dealerId==='nora');
 await f.pool.query(`UPDATE croupier_studio.media_records SET record=jsonb_set(record,'{classification,archived}','true'::jsonb)
  WHERE environment_id=$1 AND workspace_id=$2 AND id=$3::uuid`,[f.scope.environment,f.scope.workspaceId,record.id]);
 // The next package contains only the surviving dealer; old captured archived
 // media does not veto retirement through its unbound package revision.
 const selected=cloudPresentationFixture({lanes:[defaultPresentationLane('paow')]});
 await f.publish('one',{branding:withPackagePresentation({},selected.presentation)});
 await f.blocked('nora');
 await f.pool.query('DELETE FROM croupier_studio.documents WHERE environment_id=$1 AND workspace_id=$2',[f.scope.environment,f.scope.workspaceId]);
 await assert.rejects(f.repo.importSnapshot(snapshot,{actor:'fixture',expectedTargetEmpty:true}),{code:'studio_presentation_resource_unavailable'});
 assert.equal((await f.pool.query('SELECT count(*)::integer AS count FROM croupier_studio.documents')).rows[0].count,0);
});

test('archived layers and durable pending/deleted layer tombstones prevent historical restore with no writes',async t=>{
 const f=await fixture(t,{layer:true}),old=await f.publish(),current=await f.empty(),before=await f.snapshot();
 const input={operatorId:'one',actor:'fixture',expectedPackageRevision:current.revision,expectedDraftRevision:0,branding:old.branding};
 await f.pool.query(`UPDATE croupier_studio.documents SET value=jsonb_set(value,'{layerAssetTrash}',$3::jsonb)
  WHERE environment_id=$1 AND workspace_id=$2 AND kind='project'`,[f.scope.environment,f.scope.workspaceId,
  JSON.stringify([{asset:f.asset,archivedAt:'2026-11-01T00:00:00.000Z'}])]);
 await assert.rejects(f.store.saveBrandingDraft(input),{code:'studio_presentation_resource_unavailable'});
 await assert.rejects(f.store.saveBrandingDraft({...input,branding:{background:f.asset.id}}),{code:'studio_presentation_resource_unavailable'});
 for(const state of ['pending','deleted']){
  const entry={asset:f.asset,state,requestedAt:'2026-11-01T00:00:00.000Z',...(state==='deleted'?{completedAt:'2026-11-01T00:01:00.000Z'}:{})};
  await f.pool.query(`UPDATE croupier_studio.documents SET value=jsonb_set(value,'{layerAssetDeletions}',$3::jsonb)
   WHERE environment_id=$1 AND workspace_id=$2 AND kind='project'`,[f.scope.environment,f.scope.workspaceId,JSON.stringify([entry])]);
  await assert.rejects(f.store.saveBrandingDraft(input),{code:'studio_layer_asset_deletion_pending'});
  assert.deepEqual(await f.snapshot(),before);
 }
});
