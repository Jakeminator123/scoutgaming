import test from 'node:test';
import assert from 'node:assert/strict';
import {combinedPool} from '../../fixtures/lifecycle-pool.mjs';
import {cloudPresentationFixture} from '../../fixtures/cloud-presentation.mjs';
import {createSeedProject,defaultPresentationLane,validateProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {changeMaterialTrash,materialUsedBy} from '../../../lib/material-trash.mjs';
import {defaultLayerRule} from '../../../../../packages/presentation/contracts/background-playback-policy.mjs';
import {lifecycleProject} from '../../../lib/dealers/dealer-lifecycle.mjs';
import {createResourceLifecycleApi} from '../../../lib/resource-lifecycle-api.mjs';
import {createStudioAdminApi} from '../../../lib/studio-admin-api.mjs';
import {createStudioRepository} from '../../../../../packages/studio-registry/server/document-repository.mjs';
import {createOperatorStore} from '../../../../../packages/operators/server/operator-store.mjs';
import {withPackagePresentation,readPackagePresentation,encodePresentationPackage} from '../../../../../packages/presentation/server/presentation-package.mjs';
import {EXTENDED_PRESENTATION_FORMAT} from '../../../../../packages/presentation/server/presentation-storage.mjs';
import {nativeRoomMaterialFixture} from '../../../../../test/fixtures/native-room-game-material.mjs';
import {layerAssetPath} from '../../../../../packages/presentation/contracts/presentation-layers.mjs';
import {defaultCompositionSettings,defaultBlackjackTableGeometry} from '../../../../../packages/presentation/contracts/composition-settings.mjs';
import {wrapNativePresentationRepository,PRESENTATION_RUNTIME_UPDATE_REQUIRED} from '../../../lib/presentation-runtime-readiness.mjs';
import {createNativePresentationMutationTransaction} from '../../../lib/studio-native-runtime.mjs';
import {presentationCapabilitiesForVersion} from '../../../../../packages/presentation/capability-contract.mjs';
import {withoutPresentationLanes} from '../../../lib/dealers/dealer-archive-impact.mjs';
import {resolveNativeRoomGameMaterial} from '../../../../../packages/presentation/server/native-room-game-material.mjs';
import {replaceLaneMaterial,replacePresentationMaterial} from '../../../lib/material-replacement.mjs';
import {canonicalStudioJson} from '../../../../../packages/studio-registry/server/document-contract.mjs';
import {readOperatorLifecycle,withOperatorLifecycle} from '../../../../../packages/operators/server/operator-lifecycle.mjs';
import {createSharedRoomAccess} from '../../../../../services/game/shared-room-access.mjs';
import {createActiveRoomPresentationContext} from '../../../../../services/game/shared-room-presentation-context.mjs';

const scope={environment:'material-trash-test',workspaceId:'isolated'},origin='https://trash.example.invalid';
const actor={user:'fixture-admin',role:'admin',scope},now=()=>1791753600000;
function asset(n,role='background'){
 const row={schemaVersion:1,id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,role,label:`Material ${n}`,sha256:String(n).repeat(64),size:128,contentType:'image/png',width:1920,height:1080};
 row.pathname=layerAssetPath(row);return row;
}
function withRetainedAnchors(input){
 const value=structuredClone(input),table=asset(3,'table');value.assets.push(table);
 const lane=value.lanes.find(row=>row.id==='other-composition');lane.layers.table={enabled:true,default:table.id,allowed:[table.id]};
 const geometry=defaultBlackjackTableGeometry(table.id);
 for(const layout of ['mobile','desktop'])geometry[layout].anchors={cards:{target:'scene',rect:{x:.1,y:.2,width:.4,height:.5}},bets:{target:'dealer',rect:{x:0,y:0,width:1,height:1}}};
 lane.composition={...defaultCompositionSettings(),blackjackTables:[geometry]};return value;
}
async function fixture({nativeVersion,frozenAnchors=false,measuredBank=false,authorizedActor=actor,sqlPool,game='blackjack'}={}){
 const pool=sqlPool??combinedPool(scope,{extendedPresentationReady:measuredBank}),repository=createStudioRepository({pool,scope}),target=asset(1),kept=asset(2);
 if(sqlPool){const store=await createOperatorStore({sql:pool,scope,now});for(const operatorId of ['north','other'])await store.createOperator({actor:'fixture',operatorId,slug:operatorId,name:operatorId});}
 const dealerId=measuredBank?'dragan':'astrid';
 const lane=defaultPresentationLane(dealerId);lane.layers.background={enabled:true,mode:'image',default:target.id,allowed:[target.id]};
 const retained={...structuredClone(lane),id:'other-composition',label:'Behållen miljö'};
 retained.layers.background={enabled:true,mode:'image',default:kept.id,allowed:[kept.id]};
 const cloud=cloudPresentationFixture({lanes:[lane,retained],assets:[target,kept]});
 if(measuredBank){
  const bank=nativeRoomMaterialFixture({capture:false,allSpeechSlots:true});
  cloud.project={...bank.project,lanes:cloud.project.lanes,layerAssets:cloud.project.layerAssets};
  cloud.presentation={...bank.presentation,lanes:cloud.presentation.lanes,assets:cloud.presentation.assets};
  cloud.mediaRows=bank.records;
 }
 const gameLane={schemaVersion:1,id:'room-lane-trash',label:'Fixture',renderer:'portrait-video',dealer:dealerId,mediaCollection:dealerId+'-presentation'};
 const rooms=[{schemaVersion:2,id:'room-affected',name:'Berört rum',operatorId:'north',presentationLaneId:lane.id,gameLaneId:gameLane.id,state:'live'},
  {schemaVersion:2,id:'room-kept',name:'Behållet rum',operatorId:'north',presentationLaneId:retained.id,gameLaneId:gameLane.id,state:'live'}];
 if(game!=='blackjack')for(const room of rooms)room.game=game;
 await repository.initializeDocument('project',{value:cloud.project,actor:'fixture'});
 for(const {revision,updatedAt,mediaTiming,...record} of cloud.mediaRows){
  if(!sqlPool){pool.setMedia({...record,...(mediaTiming?{mediaTiming}:{})});continue;}
  const {media}=await repository.registerMedia(record,{actor:'fixture'});
  if(mediaTiming)await repository.saveMediaTiming(record.id,{sha256:record.sha256,expectedRevision:media.revision,mediaTiming,actor:'fixture'});
 }
 await repository.initializeDocument('administration',{value:{tiers:{classic:'vera',high:'astrid',vip:'amira'},rooms:[],gameLanes:[gameLane],gameLane:gameLane.id,tournaments:[],pitboss:{payout10x:true,streak5:true,randomWalkMin:45}},actor:'fixture'});
 const stored=work=>repository.transaction(()=>repository.withTransactionClient(async client=>work(await createOperatorStore({sql:client,scope,now,transaction:fn=>repository.withTransactionClient(fn)}))));
 await stored(store=>store.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:null,lanes:[lane.id,retained.id],games:[game],tables:rooms.map(row=>row.id),rooms,branding:withPackagePresentation({},frozenAnchors?withRetainedAnchors(cloud.presentation):cloud.presentation,{allowExtended:measuredBank})}));
 const gates={version:nativeVersion,fetches:[],transactions:0,beforeMutation:null},nativeRepository=nativeVersion===undefined?repository:wrapNativePresentationRepository(repository,{
  env:{CROUPIER_BACKEND_ORIGIN:'https://render.example.invalid'},fetchImpl:async(_url,{headers})=>{
   assert.equal(pool.active,0,'readiness HTTP precedes SQL');assert.ok(!gates.active,'no HTTP under product lock');
   const version=Number(headers['X-Presentation-Capability-Version']);gates.fetches.push(version);
   return version>gates.version?new Response(null,{status:406}):Response.json(presentationCapabilitiesForVersion(version));
  }});
 const readPool={async query(sql,values){const client=await pool.connect();try{await client.query('BEGIN READ ONLY');const result=await client.query(sql,values);await client.query('COMMIT');return result;}finally{client.release();}}};
 const mutationTransaction=nativeVersion===undefined?work=>work():createNativePresentationMutationTransaction({repository:nativeRepository,pool:readPool,scope,
  boDb:{async transaction(work){gates.transactions++;gates.active=true;try{if(gates.beforeMutation)await gates.beforeMutation();return await work();}finally{gates.active=false;}}}});
 const service=createResourceLifecycleApi({repository:nativeRepository,scope,now});
 const api=createStudioAdminApi({handlers:service.handlers,authorize:async()=>authorizedActor,allowedOrigins:[origin],publicHosts:[new URL(origin).host],mutationTransaction});
 const post=async(action,body,headers={})=>{const response=await api.handle(new Request(origin+'/studio/api/admin/'+action,{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json',...headers},body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};};
 const body=async(archived=true)=>({id:target.id,archived,expectedRevision:(await repository.readDocument('project')).revision});
 const replacementBody=async(replacementId=kept.id)=>({id:target.id,replacementId,expectedRevision:(await repository.readDocument('project')).revision});
 return {pool,repository,target,kept,lane,retained,cloud,stored,post,body,replacementBody,gates};
}

test('replacement preserves active rooms, source material and frozen history until separate archival',async()=>{
 const f=await fixture(),body=await f.replacementBody(),before=f.pool.snapshot();
 const beforeAdministration=await f.repository.readDocument('administration');
 const check=await f.post('material-replace-check',body);assert.equal(check.status,200);
 assert.deepEqual(check.body.impact.replacement,{id:f.kept.id,label:f.kept.label});assert.deepEqual(f.pool.snapshot(),before);
 const ordinary=await f.post('material-trash-check',await f.body());
 assert.equal((await f.post('material-replace',{...body,impactToken:ordinary.body.impact.token})).status,409,'token binds the selected replacement');
 const result=await f.post('material-replace',{...body,impactToken:check.body.impact.token});assert.equal(result.status,200);
 const pack=await f.stored(store=>store.getCurrentPackage('north')),presentation=readPackagePresentation(pack),after=f.pool.snapshot();
 assert.deepEqual(pack.tables,['room-affected','room-kept']);assert.deepEqual(presentation.assets,[f.kept]);
 assert.ok(presentation.lanes.every(lane=>lane.layers.background.default===f.kept.id));
 assert.deepEqual(after.packages.slice(0,before.packages.length),before.packages,'published history is immutable');
 assert.deepEqual(await f.repository.readDocument('administration'),beforeAdministration,'replacement does not rewrite playback adapters or room state');
 assert.deepEqual((await f.repository.readDocument('administration')).value.rooms.map(row=>[row.id,row.state]),[['room-affected','live'],['room-kept','live']]);
 const project=(await f.repository.readDocument('project')).value;
 assert.ok(project.layerAssets.some(row=>row.id===f.target.id));assert.equal(project.layerAssetTrash?.length??0,0);assert.equal(project.lanes[0].layers.background.default,f.kept.id);
 const archive=await f.body(),archiveCheck=await f.post('material-trash-check',archive);
 assert.equal((await f.post('material-trash',{...archive,impactToken:archiveCheck.body.impact.token})).status,200);
 const restore=await f.body(false),preview=await f.post('material-trash-check',restore);
 assert.equal((await f.post('material-trash',{...restore,impactToken:preview.body.impact.token})).status,200);
 assert.deepEqual(await f.stored(store=>store.getCurrentPackage('north')),pack,'restore does not undo the replacement');
});

test('replacement rolls back all writes and rejects stale or simultaneous confirmations',async()=>{
 for(const fault of ['publish-package','audit-write']){
  const f=await fixture(),body=await f.replacementBody(),check=await f.post('material-replace-check',body),before=f.pool.snapshot();
  f.pool.fail(fault);assert.equal((await f.post('material-replace',{...body,impactToken:check.body.impact.token})).status,503);assert.deepEqual(f.pool.snapshot(),before);
 }
 for(const changed of ['project','administration','package']){
  const f=await fixture(),body=await f.replacementBody(),check=await f.post('material-replace-check',body);
  if(changed==='package')await f.stored(async store=>{const pack=await store.getCurrentPackage('north');await store.publishPackage({...pack,actor:'fixture',expectedRevision:pack.revision});});
  else{const doc=await f.repository.readDocument(changed);await f.repository.saveDocument(changed,{value:doc.value,expectedRevision:doc.revision,actor:'fixture'});}
  const before=f.pool.snapshot();assert.equal((await f.post('material-replace',{...body,impactToken:check.body.impact.token})).status,409);assert.deepEqual(f.pool.snapshot(),before);
 }
 const f=await fixture(),body=await f.replacementBody(),check=await f.post('material-replace-check',body),request={...body,impactToken:check.body.impact.token};
 const results=await Promise.all([f.post('material-replace',request),f.post('material-replace',request)]);assert.deepEqual(results.map(row=>row.status).sort(),[200,409]);
});

test('replacement accepts renamed original and substitute without changing frozen display labels or bytes',async()=>{
 for(const renamed of ['original','replacement','both']){
  const f=await fixture(),before=f.pool.snapshot(),document=await f.repository.readDocument('project');
  for(const row of document.value.layerAssets)if(renamed==='both'||row.id===(renamed==='original'?f.target.id:f.kept.id))row.label+=' nytt namn';
  await f.repository.saveDocument('project',{value:document.value,expectedRevision:document.revision,actor:'fixture'});
  const body=await f.replacementBody(),check=await f.post('material-replace-check',body);
  assert.equal(check.status,200,renamed);
  const result=await f.post('material-replace',{...body,impactToken:check.body.impact.token});assert.equal(result.status,200,renamed);
  const pack=await f.stored(store=>store.getCurrentPackage('north')),presentation=readPackagePresentation(pack);
  assert.deepEqual(presentation.assets,[f.kept],'the existing frozen substitute record keeps its captured label and exact byte identity');
  assert.deepEqual(f.pool.snapshot().packages.slice(0,before.packages.length),before.packages);
  const project=(await f.repository.readDocument('project')).value;
  assert.equal(project.layerAssetTrash?.length??0,0);
  assert.equal(project.layerAssets.find(row=>row.id===f.target.id).label,f.target.label+(renamed!=='replacement'?' nytt namn':''));
  assert.equal(project.layerAssets.find(row=>row.id===f.kept.id).label,f.kept.label+(renamed!=='original'?' nytt namn':''));
 }
});

test('replacement still refuses changed frozen bytes, storage, role, game or rendering dimensions',async()=>{
 const f=await fixture();
 for(const field of ['id','sha256','size','contentType','pathname','role','game','width','height']){
  const values={id:'00000000-0000-4000-8000-000000000099',sha256:'f'.repeat(64),size:129,contentType:'image/webp',pathname:'different',role:'table',game:'roulette',width:1280,height:720};
  for(const changed of ['original','replacement']){
   const source={...f.target},replacement={...f.kept};(changed==='original'?source:replacement)[field]=values[field];
   assert.throws(()=>replacePresentationMaterial(f.cloud.presentation,source,replacement),error=>error.code==='studio_material_replacement_incompatible'||error.message==='studio_invalid_presentation',`${changed}.${field}`);
  }
 }
});

test('replacement publishes new native configs with unchanged game settings and immutable old configs',async()=>{
 const f=await fixture({measuredBank:true}),rooms=(await f.repository.readDocument('administration')).value.rooms;
 for(const record of readPackagePresentation(await f.stored(store=>store.getCurrentPackage('north'))).playback.media)f.pool.setMedia(record);
 for(const room of rooms)await f.stored(async store=>{
  const pack=await store.getCurrentPackage('north'),material=resolveNativeRoomGameMaterial({package:pack,room,language:'sv'});
  await store.publishRoomGameConfig({actor:'fixture',operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,branding:pack.branding},
   {roomId:room.id,gameConfig:{language:'sv',limitPreset:'prive'},material});
 });
 const before=f.pool.snapshot(),body=await f.replacementBody(),check=await f.post('material-replace-check',body);
 assert.equal(check.status,200);
 assert.equal((await f.post('material-replace',{...body,impactToken:check.body.impact.token})).status,200);
 const after=f.pool.snapshot();assert.deepEqual(after.roomConfigs.slice(0,before.roomConfigs.length),before.roomConfigs);
 for(const head of after.roomConfigHeads){
  const priorVersion=before.roomConfigHeads.find(row=>row.room_id===head.room_id).version;
  if(head.room_id==='room-kept'){assert.equal(head.version,priorVersion,'unaffected neighbour keeps its configuration');continue;}
  assert.notEqual(head.version,priorVersion);
  const old=before.roomConfigs.find(row=>row.version===priorVersion).body,current=after.roomConfigs.find(row=>row.version===head.version).body;
  for(const key of ['operatorId','roomId','language','limitPreset','betMs','actionMs','limits','chips','refill'])assert.deepEqual(current[key],old[key]);
  assert.deepEqual(current.material.media,old.material.media);assert.notEqual(current.presentationHash,old.presentationHash);
 }
});

test('replacement requires Studio authority and the matching workspace scope',async()=>{
 for(const authorizedActor of [{...actor,role:'viewer'},{...actor,scope:{...scope,workspaceId:'foreign'}}]){
  const f=await fixture({authorizedActor}),before=f.pool.snapshot(),body=await f.replacementBody();
  assert.equal((await f.post('material-replace-check',body)).status,403);
  assert.equal((await f.post('material-replace',{...body,impactToken:'a'.repeat(64)})).status,403);assert.deepEqual(f.pool.snapshot(),before);
 }
});
test('replacement refuses roulette until its own safe round boundary is supported',async()=>{
 const f=await fixture({game:'roulette'}),before=f.pool.snapshot(),body=await f.replacementBody();
 assert.equal((await f.post('material-replace-check',body)).status,409);assert.deepEqual(f.pool.snapshot(),before);
});

test('isolated PostgreSQL verifies replacement rollback, real active pins, drain, stale confirmation and workspace isolation',async t=>{
 const {createPglitePool}=await import('../../../../../test/fixtures/pglite-pool.mjs');
 const {planStudioMigrations,applyStudioMigrations}=await import('../../../../../ops/neon-studio/migrations.mjs');
 const pool=await createPglitePool();t.after(()=>pool.end());
 const migrations=await planStudioMigrations({pool});await applyStudioMigrations({pool,expectedTarget:migrations.target,confirm:true});
 let failAudit=false;const trace=[];
 const injected={query:(...args)=>pool.query(...args),async connect(){const client=await pool.connect();return {release:()=>client.release(),query:(sql,values)=>{
  trace.push(sql);if(failAudit&&sql.includes('operator-store:audit-write')){failAudit=false;throw Error('isolated audit failure');}return client.query(sql,values);
 }}}};
 const f=await fixture({sqlPool:injected}),foreignScope={...scope,workspaceId:'other-workspace'};
 const foreign=await createOperatorStore({sql:pool,scope:foreignScope,now});
 await foreign.createOperator({actor:'fixture',operatorId:'north',slug:'north',name:'Unrelated'});
 const snapshot=async()=>({project:await f.repository.readDocument('project'),administration:await f.repository.readDocument('administration'),
  packages:(await pool.query('SELECT * FROM croupier_studio.operator_packages ORDER BY environment_id,workspace_id,operator_id,package_revision')).rows,
  audit:(await pool.query('SELECT * FROM croupier_studio.operator_audit_events ORDER BY event_id')).rows});
 const body=await f.replacementBody(),check=await f.post('material-replace-check',body);assert.equal(check.status,200);
 const before=await snapshot(),request={...body,impactToken:check.body.impact.token};
 failAudit=true;assert.equal((await f.post('material-replace',request)).status,503);assert.deepEqual(await snapshot(),before,'SQL transaction rolls back project, package and audit together');
 assert.equal((await f.post('material-replace',request)).status,200);
 assert.equal((await f.post('material-replace',request)).status,409,'same token cannot be replayed');
 assert.equal(await foreign.getCurrentPackage('north'),null);assert.equal((await foreign.getOperatorById('north')).name,'Unrelated');
 const after=await snapshot();assert.deepEqual(after.packages.slice(0,before.packages.length),before.packages);
 assert.equal((await f.stored(store=>store.getCurrentPackage('north'))).tables.length,2);
 // Synthetic saved configs use the real engine tables. Only a room-state row
 // pins one; saved history and unrelated rooms must not become active uses.
 const roomId='room-affected',oldVersion='fixture-old',newVersion='fixture-new';
 const current=await f.stored(store=>store.getCurrentPackage('north'));
 for(const [version,packageRevision] of [[oldVersion,1],[newVersion,current.revision]]){
  const config={roomId,operatorId:'north',configVersion:version,packageRevision,presentationLaneId:f.lane.id};
  await pool.query('INSERT INTO croupier_game.shared_table_configs(room_id,version,body) VALUES($1,$2,$3)',[roomId,version,JSON.stringify(config)]);
  const source=await f.stored(store=>store.getPackage('north',packageRevision));
  await pool.query("UPDATE croupier_studio.operator_packages SET branding=$4 WHERE environment_id=$1 AND workspace_id=$2 AND operator_id='north' AND package_revision=$3",
   [scope.environment,scope.workspaceId,packageRevision,canonicalStudioJson({...source.branding,roomGameConfigVersions:{[roomId]:version}})]);
 }
 await pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',['foreign-room','not our state']);
 const archive=await f.body(),unlocked=await f.post('material-trash-check',archive);
 assert.equal(unlocked.status,200);assert.equal(unlocked.body.impact.archiveBlocked,false,'saved historical configs are not pins');
 await pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',[roomId,JSON.stringify({roomId,configVersion:oldVersion})]);
 trace.length=0;
 const pinned=await f.post('material-trash-check',archive);assert.equal(pinned.status,200);assert.equal(pinned.body.impact.archiveBlocked,true);
 const scopeLock=trace.findIndex(sql=>sql.startsWith('SELECT pg_advisory_xact_lock'));
 const operatorLocks=trace.flatMap((sql,index)=>sql.includes('operator-store:lock-operator')?[index]:[]);
 const roomLocks=trace.flatMap((sql,index)=>sql.includes('studio:material-round-lock')?[index]:[]);
 assert.ok(scopeLock>=0&&operatorLocks.length===2&&Math.min(...operatorLocks)>scopeLock&&Math.max(...operatorLocks)<Math.min(...roomLocks));
 assert.ok(trace.findIndex(sql=>sql==='COMMIT')>trace.findIndex(sql=>sql.includes('studio:material-round-state')));
 const unchanged=await snapshot();
 assert.equal((await f.post('material-trash',{...archive,impactToken:unlocked.body.impact.token})).status,409,'pin arriving after confirmation is checked again');
 assert.equal((await f.post('material-trash',{...archive,impactToken:pinned.body.impact.token})).status,409,'even a matching pinned plan cannot archive');
 assert.deepEqual(await snapshot(),unchanged);
 for(const state of ['pending','preview']){
  await pool.query("UPDATE croupier_studio.operator_packages SET rooms=$4 WHERE environment_id=$1 AND workspace_id=$2 AND operator_id='north' AND package_revision=$3",
   [scope.environment,scope.workspaceId,current.revision,canonicalStudioJson(current.rooms.map(room=>room.id===roomId?{...room,state}:room))]);
  const paused=await f.post('material-trash-check',archive);assert.equal(paused.status,200);assert.equal(paused.body.impact.archiveBlocked,true,'paused room keeps its real pin for resumption');
  assert.equal((await f.post('material-trash',{...archive,impactToken:paused.body.impact.token})).status,409);
 }
 await pool.query("UPDATE croupier_studio.operator_packages SET rooms=$4 WHERE environment_id=$1 AND workspace_id=$2 AND operator_id='north' AND package_revision=$3",
  [scope.environment,scope.workspaceId,current.revision,canonicalStudioJson(current.rooms)]);
 await pool.query('UPDATE croupier_game.shared_table_rooms SET body=$2 WHERE room_id=$1',[roomId,JSON.stringify({roomId,configVersion:'missing'})]);
 assert.equal((await f.post('material-trash-check',archive)).status,503,'unknown runtime config fails closed');
 await pool.query('UPDATE croupier_game.shared_table_rooms SET body=$2 WHERE room_id=$1',[roomId,JSON.stringify({roomId,configVersion:oldVersion})]);
 const originalConfig=(await pool.query('SELECT body FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$2',[roomId,oldVersion])).rows[0].body;
 for(const change of [{operatorId:'foreign'},{packageRevision:current.revision+1},{presentationLaneId:'missing'}]){
  await pool.query('UPDATE croupier_game.shared_table_configs SET body=$3 WHERE room_id=$1 AND version=$2',[roomId,oldVersion,JSON.stringify({...JSON.parse(originalConfig),...change})]);
  assert.equal((await f.post('material-trash-check',archive)).status,503,'unknown or foreign source fails closed');
 }
 await pool.query('UPDATE croupier_game.shared_table_configs SET body=$3 WHERE room_id=$1 AND version=$2',[roomId,oldVersion,originalConfig]);
 await pool.query('UPDATE croupier_game.shared_table_rooms SET body=$2 WHERE room_id=$1',[roomId,JSON.stringify({roomId,configVersion:newVersion})]);
 const drained=await f.post('material-trash-check',archive);assert.equal(drained.status,200);assert.equal(drained.body.impact.archiveBlocked,false);
 trace.length=0;
 assert.equal((await f.post('material-trash',{...archive,impactToken:drained.body.impact.token})).status,200,'actual new room pin permits old material archival');
 const pinRead=trace.findIndex(sql=>sql.includes('studio:material-round-state')),commit=trace.findIndex(sql=>sql==='COMMIT');
 assert.ok(pinRead>0&&commit>pinRead&&trace.slice(pinRead,commit).some(sql=>sql.includes('studio:save-document')),'pin locks span the project write through commit');
 assert.equal(await foreign.getCurrentPackage('north'),null);
});

test('normal company and room archive retain real window pins through replacement and restoration',async t=>{
 const {createPglitePool}=await import('../../../../../test/fixtures/pglite-pool.mjs');
 const {planStudioMigrations,applyStudioMigrations}=await import('../../../../../ops/neon-studio/migrations.mjs');
 for(const kind of ['operator','room'])await t.test(kind,async t=>{
  const pool=await createPglitePool();t.after(()=>pool.end());
  const migrations=await planStudioMigrations({pool});await applyStudioMigrations({pool,expectedTarget:migrations.target,confirm:true});
  const f=await fixture({sqlPool:pool,measuredBank:true}),roomId='room-affected';
  const initial=await f.stored(store=>store.getCurrentPackage('north'));
  const publishConfig=async room=>f.stored(async store=>{
   const pack=await store.getCurrentPackage('north'),material=resolveNativeRoomGameMaterial({package:pack,room,language:'sv'});
   return store.publishRoomGameConfig({actor:'fixture',operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,branding:pack.branding},
    {roomId:room.id,gameConfig:{language:'sv',limitPreset:'prive'},material});
  });
  for(const room of initial.rooms)await publishConfig(room);
  const original=(await pool.query('SELECT c.body FROM croupier_game.shared_table_config_heads h JOIN croupier_game.shared_table_configs c ON c.room_id=h.room_id AND c.version=h.version WHERE h.room_id=$1',[roomId])).rows[0].body;
  const version=JSON.parse(original).configVersion,state=JSON.stringify({roomId,configVersion:version});
  await pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',[roomId,state]);
  const session={actorId:'fixture-player',sessionId:'player-'+'a'.repeat(64),partnerKeyId:null,expiresAt:now()+60000};
  const auth={binding:async()=>session,bindingById:async()=>session};
  const access=createSharedRoomAccess({repository:f.repository,scope,now,auth,commandAuth:auth});
  const oldContext=async()=>{
   const binding=await access.authorize(new Request('https://engine.invalid/shared-room/'+roomId),{roomId});
   return f.repository.transaction(()=>access.readPresentationContextLocked(binding,{configVersion:version}));
  };
  const old=await oldContext();assert.equal(old.config.configVersion,version);
  const lifecycle=async(action,values)=>{
   const administration=await f.repository.readDocument('administration'),pack=await f.stored(store=>store.getCurrentPackage('north'));
   return f.post(action,{operatorId:'north',...values,expectedPackageRevision:pack.revision,expectedAdministrationRevision:administration.revision});
  };
  const check=async()=>f.post('material-trash-check',await f.body());
  assert.equal((await check()).body.impact.archiveBlocked,true);
  const archived=await lifecycle(kind+'-lifecycle',{archived:true,...(kind==='room'?{roomId}:{})});assert.equal(archived.status,200);
  const archivedPack=await f.stored(store=>store.getCurrentPackage('north'));
  assert.equal(archivedPack.rooms.length,kind==='operator'?0:1);
  assert.ok(!archivedPack.rooms.some(room=>room.id===roomId));assert.ok(readOperatorLifecycle(archivedPack.branding).rooms.some(entry=>entry.room.id===roomId));
  const replacement=await f.replacementBody(),prepared=await f.post('material-replace-check',replacement);assert.equal(prepared.status,200);
  assert.equal((await f.post('material-replace',{...replacement,impactToken:prepared.body.impact.token})).status,200);
  const blocked=await check();assert.equal(blocked.status,200);assert.equal(blocked.body.impact.archiveBlocked,true,'normal lifecycle archive must not hide the actual pin');
  const before=await f.repository.readDocument('project');
  assert.equal((await f.post('material-trash',{...await f.body(),impactToken:blocked.body.impact.token})).status,409);
  assert.deepEqual(await f.repository.readDocument('project'),before);
  // The archived snapshot is scoped provenance, not a pin by itself.
  await pool.query('DELETE FROM croupier_game.shared_table_rooms WHERE room_id=$1',[roomId]);
  const unpinned=await check();assert.equal(unpinned.body.impact.archiveBlocked,false);
  await pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',[roomId,state]);
  assert.equal((await f.post('material-trash',{...await f.body(),impactToken:unpinned.body.impact.token})).status,409,'archived pin is rechecked when applying a previously clear plan');
  const pack=await f.stored(store=>store.getCurrentPackage('north'));
  for(const corrupt of ['owner','source','game']){
   const life=readOperatorLifecycle(pack.branding),entry=life.rooms.find(row=>row.room.id===roomId);
   if(corrupt==='owner')entry.room.operatorId='other';else if(corrupt==='game')entry.room.game='roulette';else entry.sourcePackageRevision=pack.revision;
   await pool.query("UPDATE croupier_studio.operator_packages SET branding=$4 WHERE environment_id=$1 AND workspace_id=$2 AND operator_id='north' AND package_revision=$3",
    [scope.environment,scope.workspaceId,pack.revision,canonicalStudioJson(withOperatorLifecycle(pack.branding,life))]);
   assert.equal((await check()).status,503,'foreign or contradictory archived provenance fails closed');
  }
  await pool.query("UPDATE croupier_studio.operator_packages SET branding=$4 WHERE environment_id=$1 AND workspace_id=$2 AND operator_id='north' AND package_revision=$3",
   [scope.environment,scope.workspaceId,pack.revision,canonicalStudioJson(pack.branding)]);
  if(kind==='operator')assert.equal((await lifecycle('operator-lifecycle',{archived:false})).status,200);
  assert.equal((await lifecycle('room-lifecycle',{roomId,archived:false})).status,200);
  assert.equal((await check()).body.impact.archiveBlocked,true,'pending restoration retains the old window');
  assert.equal((await lifecycle('room-state',{roomId,state:'live'})).status,200);
  const restored=(await f.repository.readDocument('administration')).value.rooms.find(room=>room.id===roomId);
  await publishConfig(restored);
  const after=await oldContext(),served=[];
  assert.deepEqual(after.config,old.config);
  const view=createActiveRoomPresentationContext({...after,privateMedia:async record=>{served.push(record);return new Response('original bytes',{headers:{etag:'"sha256-'+record.sha256+'"'}});}});
  const response=await view.layerResponse(new Request('https://engine.invalid/api/presentation/room-layers/north/'+roomId+'/'+after.context.packageRevision+'/'+f.target.id));
  assert.equal(response.status,200);assert.equal(await response.text(),'original bytes');assert.equal(served[0].sha256,f.target.sha256);assert.equal(served[0].pathname,f.target.pathname);
  assert.equal((await pool.query('SELECT body FROM croupier_game.shared_table_rooms WHERE room_id=$1',[roomId])).rows[0].body,state,'lifecycle does not advance the game');
  assert.equal((await pool.query('SELECT body FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$2',[roomId,version])).rows[0].body,original);
 });
});

test('replacement refuses missing, identical and cross-role assets and forged requests',async()=>{
 const f=await fixture(),before=f.pool.snapshot();
 for(const replacementId of [f.target.id,'missing'])assert.equal((await f.post('material-replace-check',await f.replacementBody(replacementId))).status,409);
 assert.equal((await f.post('material-replace-check',await f.replacementBody(),{origin:'https://foreign.invalid'})).status,403);
 assert.equal((await f.post('material-replace-check',{...await f.body(false),replacementId:f.kept.id})).status,400);
 assert.equal((await f.post('material-trash-check',{...await f.body(),replacementId:f.kept.id})).status,400,'legacy archive action never accepts a replacement');
 assert.deepEqual(f.pool.snapshot(),before);
 const lane=defaultPresentationLane('dragan');lane.layers.background={enabled:true,mode:'image',default:f.target.id,allowed:[f.target.id]};
 assert.throws(()=>replaceLaneMaterial(lane,f.target,asset(3,'table')),{code:'studio_material_replacement_incompatible'});
});

test('table replacement uses its existing calibration and never copies the deleted table geometry',()=>{
 const source=asset(1,'table'),replacement=asset(2,'table'),lane=defaultPresentationLane('dragan');
 lane.layers.table={enabled:true,default:source.id,allowed:[source.id]};
 lane.composition={...defaultCompositionSettings(),blackjackTables:[defaultBlackjackTableGeometry(source.id)]};
 assert.throws(()=>replaceLaneMaterial(structuredClone(lane),source,replacement),{code:'studio_material_replacement_incompatible'});
 lane.layers.table.allowed.push(replacement.id);
 assert.throws(()=>replaceLaneMaterial(structuredClone(lane),source,replacement),{code:'studio_material_replacement_incompatible'});
 const geometry=defaultBlackjackTableGeometry(replacement.id);geometry.desktop.cardWidth=.11;lane.composition.blackjackTables.push(geometry);
 replaceLaneMaterial(lane,source,replacement);
 assert.deepEqual(lane.composition.blackjackTables,[geometry]);assert.equal(lane.layers.table.default,replacement.id);
 assert.throws(()=>replaceLaneMaterial(lane,replacement,{...source,game:'roulette'}),{code:'studio_material_replacement_incompatible'});
});

test('background replacement changes media mode and removes source event clips without substituting footage',()=>{
 const source=asset(1),replacement=asset(2),lane=defaultPresentationLane('dragan');
 source.contentType='video/mp4';source.pathname=layerAssetPath(source);
 lane.layers.background={enabled:true,mode:'video',default:source.id,allowed:[source.id]};
 lane.backgroundPlayback={schemaVersion:1,rules:[defaultLayerRule(source.id,'source-event')]};
 replaceLaneMaterial(lane,source,replacement);
 assert.equal(lane.layers.background.mode,'image');assert.deepEqual(lane.backgroundPlayback.rules,[]);
});

test('material trash removes active and archived draft references and restores only the asset',()=>{
 const project=createSeedProject(),target=asset(1,'table');project.lanes=[defaultPresentationLane('astrid')];project.layerAssets=[target];project.lanes[0].layers.table.default=target.id;project.lanes[0].layers.table.allowed=[target.id];
 const before=structuredClone(project),archived=changeMaterialTrash(project,{id:target.id,archived:true,now});
 assert.deepEqual(project,before);assert.deepEqual(archived.layerAssets,[]);assert.equal(archived.layerAssetTrash[0].asset.sha256,target.sha256);
 assert.equal(archived.lanes[0].layers.table.enabled,false);assert.equal(archived.lanes[0].layers.table.default,null);assert.deepEqual(archived.lanes[0].layers.table.allowed,[]);
 const restored=changeMaterialTrash(archived,{id:target.id,archived:false});assert.deepEqual(restored.layerAssets,[target]);assert.deepEqual(restored.lanes,archived.lanes);assert.deepEqual(restored.layerAssetTrash,[]);
 assert.throws(()=>validateProject({...archived,layerAssets:[target]}));
 const reattached=structuredClone(archived);reattached.lanes[0].layers.table.allowed=[target.id];assert.throws(()=>validateProject(reattached));
});

test('material deletion also detaches archived dealer snapshots without damaging later dealer restoration',()=>{
 const project=createSeedProject(),target=asset(1);project.lanes=[defaultPresentationLane('astrid')];project.layerAssets=[target];
 project.lanes[0].layers.background={enabled:true,mode:'image',default:target.id,allowed:[target.id]};
 const archived=lifecycleProject(project,{dealerId:'astrid',archived:true,records:[],now:new Date(now()).toISOString()});
 const removed=changeMaterialTrash(archived,{id:target.id,archived:true,now});
 assert.equal(removed.dealerTrash[0].compositions[0].layers.background.default,null);
 const restored=lifecycleProject(removed,{dealerId:'astrid',archived:false,records:[]});
 assert.equal(restored.lanes[0].layers.background.default,null);assert.equal(restored.layerAssetTrash[0].asset.id,target.id);
});

test('trashing a table video referenced by a table rule removes the rule; trashing the base table drops all table rules',()=>{
 const project=createSeedProject(),base=asset(1,'table'),clip={...asset(2,'table'),contentType:'video/mp4'};clip.pathname=layerAssetPath(clip);
 project.lanes=[defaultPresentationLane('astrid')];project.layerAssets=[base,clip];
 const lane=project.lanes[0];lane.layers.table={enabled:true,default:base.id,allowed:[base.id,clip.id]};
 lane.tablePlayback={schemaVersion:1,rules:[defaultLayerRule(clip.id,'living',{role:'table'})]};
 validateProject(project);
 assert.equal(materialUsedBy(lane,clip.id),true);assert.equal(materialUsedBy({...lane,layers:{...lane.layers,table:{enabled:true,default:base.id,allowed:[base.id]}}},clip.id),true,'a rule alone keeps the clip in use');
 const removed=changeMaterialTrash(project,{id:clip.id,archived:true,now});
 assert.deepEqual(removed.lanes[0].tablePlayback,{schemaVersion:1,rules:[]});assert.deepEqual(removed.lanes[0].layers.table,{enabled:true,default:base.id,allowed:[base.id]});
 const restored=changeMaterialTrash(removed,{id:clip.id,archived:false});assert.deepEqual(restored.lanes,removed.lanes,'restore never reconnects rules');
 const baseless=changeMaterialTrash(project,{id:base.id,archived:true,now});
 assert.equal(baseless.lanes[0].layers.table.enabled,false);assert.deepEqual(baseless.lanes[0].tablePlayback.rules,[],'no base table means no living clips');
 assert.deepEqual(baseless.lanes[0].layers.table.allowed,[clip.id]);
});

test('table trash removes its saved anchors from active and archived compositions; restore never reconnects them',()=>{
 const project=createSeedProject(),target=asset(1,'table');project.lanes=[defaultPresentationLane('astrid')];project.layerAssets=[target];
 const lane=project.lanes[0];lane.layers.table={enabled:true,default:target.id,allowed:[target.id]};
 lane.composition={...defaultCompositionSettings(),blackjackTables:[defaultBlackjackTableGeometry(target.id)]};
 validateProject(project);
 for(const input of [project,lifecycleProject(project,{dealerId:'astrid',archived:true,records:[],now:new Date(now()).toISOString()})]){
  const removed=changeMaterialTrash(input,{id:target.id,archived:true,now});
  const rows=[...(removed.lanes??[]),...(removed.dealerTrash??[]).flatMap(row=>row.compositions??[])];
  assert.ok(rows.every(row=>!row.composition?.blackjackTables));
  const restored=changeMaterialTrash(removed,{id:target.id,archived:false});
  assert.deepEqual(restored.lanes,removed.lanes);assert.deepEqual(restored.dealerTrash,removed.dealerTrash);
 }
});

test('preview is read only; commit detaches media and archives only affected rooms, preserving frozen survivors and history',async()=>{
 const f=await fixture(),before=f.pool.snapshot(),body=await f.body();
 const check=await f.post('material-trash-check',body);assert.equal(check.status,200);assert.deepEqual(f.pool.snapshot(),before);
 assert.deepEqual(check.body.impact.rooms.map(row=>row.id),['room-affected']);assert.equal(check.body.impact.compositions.length,1);
 const result=await f.post('material-trash',{...body,impactToken:check.body.impact.token});assert.equal(result.status,200);
 const project=(await f.repository.readDocument('project')).value,admin=(await f.repository.readDocument('administration')).value;
 assert.equal(project.layerAssets.some(row=>row.id===f.target.id),false);assert.equal(project.layerAssetTrash[0].asset.id,f.target.id);
 assert.deepEqual(admin.rooms.map(row=>row.id),['room-kept']);assert.equal(admin.gameLanes.length,1);
 const pack=await f.stored(store=>store.getCurrentPackage('north'));assert.deepEqual(pack.tables,['room-kept']);
 assert.deepEqual(readPackagePresentation(pack).lanes,[f.cloud.presentation.lanes[1]]);
 assert.deepEqual(f.pool.snapshot().packages[0],before.packages[0]);
 const restoreBody=await f.body(false),restoreCheck=await f.post('material-trash-check',restoreBody);
 assert.equal((await f.post('material-trash',{...restoreBody,impactToken:restoreCheck.body.impact.token})).status,200);
 assert.deepEqual((await f.repository.readDocument('administration')).value.rooms,admin.rooms);
 assert.deepEqual(await f.stored(store=>store.getCurrentPackage('north')),pack);
});

test('material trash preserves an imported surviving room bank and cannot reactivate an archived room on restore',async()=>{
 const f=await fixture({measuredBank:true});
 const rooms=(await f.repository.readDocument('administration')).value.rooms;
 for(const record of readPackagePresentation(await f.stored(store=>store.getCurrentPackage('north'))).playback.media)f.pool.setMedia(record);
 for(const room of rooms)await f.stored(async store=>{
  const pack=await store.getCurrentPackage('north'),material=resolveNativeRoomGameMaterial({package:pack,room,language:'sv'});
  material.revision='imported-verified-lifecycle-fixture';
  await store.publishRoomGameConfig({actor:'fixture',operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,branding:pack.branding},
   {roomId:room.id,gameConfig:{language:'sv',limitPreset:'prive'},material});
 });
 const before=f.pool.snapshot(),original=await f.stored(store=>store.getCurrentPackage('north'));
 const removedVersion=original.branding.roomGameConfigVersions['room-affected'],keptVersion=original.branding.roomGameConfigVersions['room-kept'];
 const oldKept=before.roomConfigs.find(row=>row.version===keptVersion).body;
 const body=await f.body(),preview=await f.post('material-trash-check',body);
 assert.equal(preview.status,200);assert.deepEqual(f.pool.snapshot(),before);
 assert.deepEqual(preview.body.impact.rooms.map(row=>row.id),['room-affected']);
 const result=await f.post('material-trash',{...body,impactToken:preview.body.impact.token});assert.equal(result.status,200);
 const after=f.pool.snapshot(),pack=await f.stored(store=>store.getCurrentPackage('north'));
 assert.deepEqual(pack.tables,['room-kept']);assert.deepEqual(Object.keys(pack.branding.roomGameConfigVersions),['room-kept']);
 assert.equal(after.roomConfigHeads.find(row=>row.room_id==='room-affected').version,removedVersion,'retired head is retained only as history');
 assert.equal(pack.branding.roomGameConfigVersions['room-kept'],keptVersion,'unaffected surviving room keeps its configuration');
 const next=after.roomConfigs.find(row=>row.version===pack.branding.roomGameConfigVersions['room-kept']).body;
 assert.deepEqual(next,oldKept,'surviving room keeps its exact frozen source package and material');
 assert.deepEqual(after.roomConfigs.slice(0,before.roomConfigs.length),before.roomConfigs,'old active and retired config bodies are immutable');
 assert.equal(after.roomConfigs.length,before.roomConfigs.length,'retirement does not republish an unaffected room');
 const restoreBody=await f.body(false),restorePreview=await f.post('material-trash-check',restoreBody);
 assert.equal((await f.post('material-trash',{...restoreBody,impactToken:restorePreview.body.impact.token})).status,200);
 const restored=f.pool.snapshot();assert.deepEqual(restored.roomConfigs,after.roomConfigs);assert.deepEqual(restored.roomConfigHeads,after.roomConfigHeads);
 assert.deepEqual(await f.stored(store=>store.getCurrentPackage('north')),pack);
 assert.deepEqual((await f.repository.readDocument('administration')).value.rooms.map(row=>row.id),['room-kept']);
});

test('material trash retains a large measured v2 bank only after native v29 and storage readiness',async()=>{
 const f=await fixture({nativeVersion:29,measuredBank:true}),body=await f.body();
 const original=await f.stored(store=>store.getCurrentPackage('north'));
 const retained=withoutPresentationLanes(readPackagePresentation(original),[f.lane.id]);
 assert.equal(original.branding._scoutPresentation.format,EXTENDED_PRESENTATION_FORMAT);
 assert.throws(()=>encodePresentationPackage(retained),error=>error.statusCode===413,'the surviving bank must still require v2');
 const before=f.pool.snapshot(),check=await f.post('material-trash-check',body);
 assert.equal(check.status,200);assert.deepEqual(f.pool.snapshot(),before,'preview cannot change the publication');
 const request={...body,impactToken:check.body.impact.token};
 f.gates.version=28;
 const transactions=f.gates.transactions,offset=f.pool.trace.length;
 const denied=await f.post('material-trash',request);
 assert.equal(denied.status,503);assert.equal(denied.body.code,PRESENTATION_RUNTIME_UPDATE_REQUIRED);
 assert.equal(f.gates.fetches.at(-1),29);assert.equal(f.gates.transactions,transactions);
 assert.deepEqual(f.pool.snapshot(),before);
 assert.ok(!f.pool.trace.slice(offset).some(row=>['save-document','publish-package','audit','audit-write'].includes(row.marker)));
 f.gates.version=29;f.pool.setExtendedPresentationReady(false);
 assert.equal((await f.post('material-trash',request)).status,503);
 assert.deepEqual(f.pool.snapshot(),before,'missing optional020 rolls back every lifecycle write');
 f.pool.setExtendedPresentationReady(true);f.pool.fail('audit-write');
 assert.equal((await f.post('material-trash',request)).status,503);assert.deepEqual(f.pool.snapshot(),before);
 assert.equal((await f.post('material-trash',request)).status,200);
 const pack=await f.stored(store=>store.getCurrentPackage('north'));
 assert.equal(pack.branding._scoutPresentation.format,EXTENDED_PRESENTATION_FORMAT);
 assert.deepEqual(readPackagePresentation(pack),retained,'all surviving measurements, identities and selections remain frozen');
 assert.deepEqual(pack.tables,['room-kept']);assert.deepEqual(pack.lanes,[f.retained.id]);
 assert.deepEqual(f.pool.snapshot().packages[0],before.packages[0]);
 assert.equal((await f.repository.readDocument('project')).value.layerAssetTrash[0].asset.id,f.target.id);
 assert.deepEqual((await f.repository.readDocument('administration')).value.rooms.map(room=>room.id),['room-kept']);
});

test('material confirmation rejects stale project, administration and publication revisions',async()=>{
 for(const change of ['project','administration','package']){
  const f=await fixture(),body=await f.body(),check=await f.post('material-trash-check',body);
  if(change==='package')await f.stored(async store=>{const pack=await store.getCurrentPackage('north');await store.publishPackage({...pack,operatorId:'north',actor:'fixture',expectedRevision:pack.revision});});
  else{const doc=await f.repository.readDocument(change);await f.repository.saveDocument(change,{value:doc.value,expectedRevision:doc.revision,actor:'fixture'});}
  const before=f.pool.snapshot();assert.equal((await f.post('material-trash',{...body,impactToken:check.body.impact.token})).status,409);assert.deepEqual(f.pool.snapshot(),before);
 }
});

test('material cascade rolls back every write on package or audit failure and prevents double confirmation',async()=>{
 for(const fault of ['publish-package','audit-write']){
  const f=await fixture(),body=await f.body(),check=await f.post('material-trash-check',body),before=f.pool.snapshot();f.pool.fail(fault);
  assert.equal((await f.post('material-trash',{...body,impactToken:check.body.impact.token})).status,503);assert.deepEqual(f.pool.snapshot(),before);
 }
 const f=await fixture(),body=await f.body(),check=await f.post('material-trash-check',body),request={...body,impactToken:check.body.impact.token};
 const results=await Promise.all([f.post('material-trash',request),f.post('material-trash',request)]);assert.deepEqual(results.map(row=>row.status).sort(),[200,409]);
});

test('ordinary project PUT cannot forge material trash; foreign origins and tokenless requests cannot mutate',async()=>{
 const f=await fixture(),doc=await f.repository.readDocument('project'),next=changeMaterialTrash(doc.value,{id:f.target.id,archived:true,now});
 await assert.rejects(()=>f.repository.saveDocument('project',{value:next,expectedRevision:doc.revision,actor:'fixture'}),{code:'studio_material_lifecycle_required'});
 const before=f.pool.snapshot(),body=await f.body();
 assert.equal((await f.post('material-trash-check',body,{origin:'https://foreign.invalid'})).status,403);
 assert.equal((await f.post('material-trash',body)).status,400);assert.deepEqual(f.pool.snapshot(),before);
});

for(const version of [19,20])test(`material trash refuses v${version} before writes when a retained frozen lane alone has anchors`,async()=>{
 const f=await fixture({nativeVersion:21,frozenAnchors:true}),body=await f.body();
 assert.ok(f.cloud.project.lanes.every(lane=>!lane.composition?.blackjackTables));
 const check=await f.post('material-trash-check',body);assert.equal(check.status,200);
 f.gates.version=version;const before=f.pool.snapshot(),offset=f.pool.trace.length,transactions=f.gates.transactions;
 const result=await f.post('material-trash',{...body,impactToken:check.body.impact.token});
 assert.equal(result.status,503);assert.equal(result.body.code,PRESENTATION_RUNTIME_UPDATE_REQUIRED);
 assert.equal(f.gates.fetches.at(-1),21);assert.equal(f.gates.transactions,transactions);assert.deepEqual(f.pool.snapshot(),before);
 assert.ok(!f.pool.trace.slice(offset).some(row=>['save-document','publish-package','operator-status','audit','audit-write'].includes(row.marker)));
});

test('v21 material trash detaches only the affected lane while retaining frozen anchors and atomic rollback',async()=>{
 const f=await fixture({nativeVersion:21,frozenAnchors:true}),body=await f.body(),check=await f.post('material-trash-check',body);
 assert.equal(check.status,200);const before=f.pool.snapshot(),original=await f.stored(store=>store.getCurrentPackage('north'));
 for(const fault of ['publish-package','audit-write']){
  f.pool.fail(fault);assert.equal((await f.post('material-trash',{...body,impactToken:check.body.impact.token})).status,503);assert.deepEqual(f.pool.snapshot(),before);
 }
 const result=await f.post('material-trash',{...body,impactToken:check.body.impact.token});assert.equal(result.status,200);
 const pack=await f.stored(store=>store.getCurrentPackage('north'));
 assert.equal(pack.revision,2);assert.deepEqual(pack.tables,['room-kept']);assert.deepEqual(pack.lanes,[f.retained.id]);
 assert.deepEqual(readPackagePresentation(pack).lanes,[readPackagePresentation(original).lanes[1]]);
 assert.deepEqual((await f.repository.readDocument('administration')).value.rooms.map(room=>room.id),['room-kept']);
 assert.equal((await f.repository.readDocument('project')).value.layerAssetTrash[0].asset.id,f.target.id);
 assert.deepEqual(f.pool.snapshot().packages[0],before.packages[0]);assert.ok(f.gates.fetches.every(version=>version===21));
});

test('material transaction rejects retained anchors introduced after preflight before its first write',async()=>{
 const f=await fixture({nativeVersion:21}),body=await f.body(),check=await f.post('material-trash-check',body);
 assert.equal(check.status,200);let afterConcurrent,offset;
 f.gates.beforeMutation=async()=>{
  await f.stored(async store=>{const pack=await store.getCurrentPackage('north');await store.publishPackage({...pack,actor:'fixture',expectedRevision:pack.revision,branding:withPackagePresentation(pack.branding,withRetainedAnchors(readPackagePresentation(pack)))});});
  afterConcurrent=f.pool.snapshot();offset=f.pool.trace.length;
 };
 const result=await f.post('material-trash',{...body,impactToken:check.body.impact.token});
 assert.equal(result.status,503);assert.equal(result.body.code,PRESENTATION_RUNTIME_UPDATE_REQUIRED);
 assert.deepEqual(f.gates.fetches,[19,19]);assert.deepEqual(f.pool.snapshot(),afterConcurrent);
 assert.ok(!f.pool.trace.slice(offset).some(row=>['save-document','publish-package','audit','audit-write'].includes(row.marker)));
});

test('unaffected operator anchors do not widen the material-trash preflight',async()=>{
 const f=await fixture({nativeVersion:19}),retained=withoutPresentationLanes(withRetainedAnchors(f.cloud.presentation),[f.lane.id]);
 const other=await f.stored(store=>store.publishPackage({actor:'fixture',operatorId:'other',expectedRevision:null,lanes:[f.retained.id],games:['blackjack'],tables:[],branding:withPackagePresentation({},retained)}));
 const body=await f.body(),check=await f.post('material-trash-check',body);assert.equal(check.status,200);
 assert.equal((await f.post('material-trash',{...body,impactToken:check.body.impact.token})).status,200);
 assert.deepEqual(f.gates.fetches,[19,19]);assert.deepEqual(await f.stored(store=>store.getCurrentPackage('other')),other);
});

test('anchors removed with the affected frozen lane do not require v21 for the retained plain lane',async()=>{
 const f=await fixture({nativeVersion:19}),presentation=withRetainedAnchors(f.cloud.presentation);
 presentation.lanes[0].layers.table=structuredClone(presentation.lanes[1].layers.table);
 presentation.lanes[0].composition=structuredClone(presentation.lanes[1].composition);
 presentation.lanes[1]=structuredClone(f.cloud.presentation.lanes[1]);
 await f.stored(async store=>{const pack=await store.getCurrentPackage('north');await store.publishPackage({...pack,actor:'fixture',expectedRevision:pack.revision,branding:withPackagePresentation(pack.branding,presentation)});});
 const body=await f.body(),check=await f.post('material-trash-check',body);assert.equal(check.status,200);
 assert.equal((await f.post('material-trash',{...body,impactToken:check.body.impact.token})).status,200);
 const pack=await f.stored(store=>store.getCurrentPackage('north'));assert.deepEqual(readPackagePresentation(pack).lanes,[f.cloud.presentation.lanes[1]]);assert.deepEqual(f.gates.fetches,[19,19]);
});
