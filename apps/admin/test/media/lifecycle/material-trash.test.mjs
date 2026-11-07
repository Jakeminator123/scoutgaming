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
import {withPackagePresentation,readPackagePresentation,encodePresentationPackage,runWithPresentationPackageLimits,LARGE_WRITE_LIMITS} from '../../../../../packages/presentation/server/presentation-package.mjs';
import {createHash} from 'node:crypto';
import {EXTENDED_PRESENTATION_FORMAT} from '../../../../../packages/presentation/server/presentation-storage.mjs';
import {nativeRoomMaterialFixture} from '../../../../../test/fixtures/native-room-game-material.mjs';
import {layerAssetPath} from '../../../../../packages/presentation/contracts/presentation-layers.mjs';
import {defaultCompositionSettings} from '../../../../../packages/presentation/contracts/composition-settings.mjs';
import {savedBlackjackTableGeometry} from '../../../../../test/fixtures/saved-table-geometry.mjs';
import {wrapNativePresentationRepository,PRESENTATION_RUNTIME_UPDATE_REQUIRED} from '../../../lib/presentation-runtime-readiness.mjs';
import {createNativePresentationMutationTransaction} from '../../../lib/studio-native-runtime.mjs';
import {presentationCapabilitiesForVersion} from '../../../../../packages/presentation/capability-contract.mjs';
import {withoutPresentationLanes} from '../../../lib/dealers/dealer-archive-impact.mjs';
import {resolveNativeRoomGameMaterial} from '../../../../../packages/presentation/server/native-room-game-material.mjs';
import {replaceLaneMaterial,replacePresentationMaterial} from '../../../lib/material-replacement.mjs';
import {canonicalStudioJson} from '../../../../../packages/studio-registry/server/document-contract.mjs';
import {readOperatorLifecycle,withOperatorLifecycle} from '../../../../../packages/operators/server/operator-lifecycle.mjs';
import {createSharedRoomAccess} from '../../../../../services/game/shared-room/shared-room-access.mjs';
import {createActiveRoomPresentationContext} from '../../../../../services/game/shared-room/shared-room-presentation-context.mjs';

const scope={environment:'material-trash-test',workspaceId:'isolated'},origin='https://trash.example.invalid';
const actor={user:'fixture-admin',role:'admin',scope},now=()=>1791753600000;
function asset(n,role='background'){
 const row={schemaVersion:1,id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,role,label:`Material ${n}`,sha256:String(n).repeat(64),size:128,contentType:'image/png',width:1920,height:1080};
 row.pathname=layerAssetPath(row);return row;
}
function withRetainedAnchors(input){
 const value=structuredClone(input),table=asset(3,'table');value.assets.push(table);
 const lane=value.lanes.find(row=>row.id==='other-composition');lane.layers.table={enabled:true,default:table.id,allowed:[table.id]};
 const geometry=savedBlackjackTableGeometry(table.id);
 for(const layout of ['mobile','desktop'])geometry[layout].anchors={cards:{target:'scene',rect:{x:.1,y:.2,width:.4,height:.5}},bets:{target:'dealer',rect:{x:0,y:0,width:1,height:1}}};
 lane.composition={...defaultCompositionSettings(),blackjackTables:[geometry]};return value;
}
// large (with measuredBank): the published package is over 30 720 characters, written under the large
// limits with Studio 026 in the storage proof.
// videoNeighbour: the neighbour scene plays its own looping video as background. Utseende (appearance-options.mjs)
// widens only image backgrounds, so this scene is frozen as it is and never offers the company's other backgrounds.
async function fixture({nativeVersion,frozenAnchors=false,measuredBank=false,authorizedActor=actor,sqlPool,game='blackjack',large=false,videoNeighbour=false}={}){
 const pool=sqlPool??combinedPool(scope,{extendedPresentationReady:large?'large':measuredBank}),repository=createStudioRepository({pool,scope}),target=asset(1),kept=asset(2);
 if(sqlPool){const store=await createOperatorStore({sql:pool,scope,now});for(const operatorId of ['north','other'])await store.createOperator({actor:'fixture',operatorId,slug:operatorId,name:operatorId});}
 const dealerId=measuredBank?'dragan':'astrid';
 const lane=defaultPresentationLane(dealerId);lane.layers.background={enabled:true,mode:'image',default:target.id,allowed:[target.id]};
 const retained={...structuredClone(lane),id:'other-composition',label:'Behållen miljö'};
 retained.layers.background={enabled:true,mode:'image',default:kept.id,allowed:[kept.id]};
 const loop={...asset(4),contentType:'video/mp4'};loop.pathname=layerAssetPath(loop);
 if(videoNeighbour)retained.layers.background={enabled:true,mode:'video',default:loop.id,allowed:[loop.id]};
 const cloud=cloudPresentationFixture({lanes:[lane,retained],assets:videoNeighbour?[target,kept,loop]:[target,kept]});
 if(measuredBank){
  const bank=nativeRoomMaterialFixture({capture:false,allSpeechSlots:true});
  if(large){
   const notes=index=>Array.from({length:16},(_,part)=>createHash('sha256').update(`trash-large:${index}:${part}`).digest('hex')).join(' ');
   const padded=new Map(bank.records.filter(row=>row.classification.kind==='action').map((row,index)=>[row.id,notes(index)]));
   for(const row of [...bank.records,...bank.presentation.playback.media])if(padded.has(row.id))row.classification.notes=padded.get(row.id);
  }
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
 const storedAs=work=>repository.transaction(()=>repository.withTransactionClient(async client=>work(await createOperatorStore({sql:client,scope,now,transaction:fn=>repository.withTransactionClient(fn)}))));
 const stored=large?work=>runWithPresentationPackageLimits({limits:LARGE_WRITE_LIMITS,overflowed:false},()=>storedAs(work)):storedAs;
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
 const post=async(action,body,headers={})=>{const response=await api.handle(new Request(origin+'/admin-app/api/admin/'+action,{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json',...headers},body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};};
 const body=async(archived=true)=>({id:target.id,archived,expectedRevision:(await repository.readDocument('project')).revision});
 const replacementBody=async(replacementId=kept.id)=>({id:target.id,replacementId,expectedRevision:(await repository.readDocument('project')).revision});
 return {pool,repository,target,kept,loop,lane,retained,cloud,stored,post,body,replacementBody,gates};
}
// measuredBank fixtures only: every room gets a published native configuration from the current package.
async function publishRoomConfigs(f){
 const rooms=(await f.repository.readDocument('administration')).value.rooms;
 for(const record of readPackagePresentation(await f.stored(store=>store.getCurrentPackage('north'))).playback.media)f.pool.setMedia(record);
 for(const room of rooms)await f.stored(async store=>{
  const pack=await store.getCurrentPackage('north'),material=resolveNativeRoomGameMaterial({package:pack,room,language:'sv'});
  await store.publishRoomGameConfig({actor:'fixture',operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,branding:pack.branding},
   {roomId:room.id,gameConfig:{language:'sv',limitPreset:'prive'},material});
 });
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

// Utseende (appearance-options.mjs): the frozen publication offers each scene the company's other standard 1920 × 1080
// backgrounds as a player choice, so the neighbour scene here offered the replaced background too and loses that option.
// Its room is therefore affected as well: the impact names it and its configuration rotates with the same unchanged game
// settings. A room keeps its head only when its own frozen scene is unchanged (roomPresentationEffect); the next test
// locks that for the explicit replacement with a neighbour that never offered the material.
test('replacement publishes new native configs with unchanged game settings and immutable old configs',async()=>{
 const f=await fixture({measuredBank:true});await publishRoomConfigs(f);
 const offered=async()=>readPackagePresentation(await f.stored(store=>store.getCurrentPackage('north'))).lanes.find(lane=>lane.id===f.retained.id).layers.background.allowed;
 assert.deepEqual(await offered(),[f.kept.id,f.target.id],'the frozen neighbour scene offers the replaced background as a player choice');
 const before=f.pool.snapshot(),body=await f.replacementBody(),check=await f.post('material-replace-check',body);
 assert.equal(check.status,200);assert.deepEqual(check.body.impact.rooms.map(row=>row.id),['room-affected','room-kept']);
 assert.equal((await f.post('material-replace',{...body,impactToken:check.body.impact.token})).status,200);
 assert.deepEqual(await offered(),[f.kept.id],'the neighbour keeps only the substitute to choose from');
 const after=f.pool.snapshot();assert.deepEqual(after.roomConfigs.slice(0,before.roomConfigs.length),before.roomConfigs);
 assert.deepEqual(after.roomConfigHeads.map(row=>row.room_id).sort(),['room-affected','room-kept']);
 for(const head of after.roomConfigHeads){
  const priorVersion=before.roomConfigHeads.find(row=>row.room_id===head.room_id).version;
  assert.notEqual(head.version,priorVersion,`${head.room_id} is republished because its frozen scene changed`);
  const old=before.roomConfigs.find(row=>row.version===priorVersion).body,current=after.roomConfigs.find(row=>row.version===head.version).body;
  for(const key of ['operatorId','roomId','language','limitPreset','betMs','actionMs','limits','chips','refill'])assert.deepEqual(current[key],old[key]);
  assert.deepEqual(current.material.media,old.material.media);assert.notEqual(current.presentationHash,old.presentationHash);
 }
});

// Not every neighbour is widened. Utseende skips a scene whose background plays as video or is baked or off
// (appearance-options.mjs), a table on another placement, and a scene frozen alone by the spelbord publication
// (presentation-room-api.mjs freezes with selectedLaneIds:[id]). Such a scene never offered the replaced material, so the
// README promise holds for its room: the explicit replacement republishes the company package, but
// replacePresentationMaterial leaves the neighbour's frozen scene byte-identical and its configuration head stays.
test('replacement keeps the configuration of a neighbour whose frozen scene never offered the material',async()=>{
 const f=await fixture({measuredBank:true,videoNeighbour:true});await publishRoomConfigs(f);
 const neighbour=async()=>readPackagePresentation(await f.stored(store=>store.getCurrentPackage('north'))).lanes.find(lane=>lane.id===f.retained.id);
 const frozen=await neighbour();
 assert.deepEqual(frozen.layers.background,{enabled:true,mode:'video',default:f.loop.id,allowed:[f.loop.id]},'the video-background neighbour is frozen unwidened and never offered the replaced background');
 const before=f.pool.snapshot(),body=await f.replacementBody(),check=await f.post('material-replace-check',body);
 assert.equal(check.status,200,JSON.stringify(check.body));
 assert.deepEqual(check.body.impact.rooms.map(row=>row.id),['room-affected'],'the impact names only the room whose scene used the material');
 assert.equal((await f.post('material-replace',{...body,impactToken:check.body.impact.token})).status,200);
 const pack=await f.stored(store=>store.getCurrentPackage('north')),presentation=readPackagePresentation(pack),after=f.pool.snapshot();
 assert.deepEqual(pack.tables,['room-affected','room-kept']);
 assert.deepEqual(presentation.assets.map(row=>row.id).sort(),[f.kept.id,f.loop.id].sort(),'the package carries the substitute and the neighbour\'s own video, not the replaced background');
 assert.equal(presentation.lanes.find(lane=>lane.id===f.lane.id).layers.background.default,f.kept.id,'the target scene rotates to the substitute');
 assert.deepEqual(await neighbour(),frozen,'the neighbour\'s frozen scene is byte-identical after the replacement');
 assert.deepEqual(after.roomConfigs.slice(0,before.roomConfigs.length),before.roomConfigs,'published configurations are immutable');
 const head=(rows,id)=>rows.roomConfigHeads.find(row=>row.room_id===id).version;
 assert.equal(head(after,'room-kept'),head(before,'room-kept'),'unaffected neighbour keeps its configuration');
 assert.equal(after.roomConfigs.filter(row=>row.room_id==='room-kept').length,before.roomConfigs.filter(row=>row.room_id==='room-kept').length,'no new configuration is written for the neighbour');
 assert.equal(pack.branding.roomGameConfigVersions['room-kept'],head(before,'room-kept'),'the republished package still points the neighbour at its old configuration');
 assert.notEqual(head(after,'room-affected'),head(before,'room-affected'),'the room whose scene used the material is republished');
 assert.equal(pack.branding.roomGameConfigVersions['room-affected'],head(after,'room-affected'));
 const old=before.roomConfigs.find(row=>row.version===head(before,'room-affected')).body,current=after.roomConfigs.find(row=>row.version===head(after,'room-affected')).body;
 for(const key of ['operatorId','roomId','language','limitPreset','betMs','actionMs','limits','chips','refill'])assert.deepEqual(current[key],old[key]);
 assert.deepEqual(current.material.media,old.material.media);assert.notEqual(current.presentationHash,old.presentationHash);
});

// A company package over 30 720 characters (written with v50 and Studio 026) is rewritable at its own
// size: replacing a material re-encodes it in the check and the replacement without a 413.
test('material replacement in a published package over 30720 characters checks and applies without 413',async()=>{
 const f=await fixture({measuredBank:true,large:true}),original=await f.stored(store=>store.getCurrentPackage('north'));
 assert.ok(original.branding._scoutPresentation.data.length>30720,'the fixture package is over the legacy limit');
 const body=await f.replacementBody(),check=await f.post('material-replace-check',body);assert.equal(check.status,200,JSON.stringify(check.body));
 const result=await f.post('material-replace',{...body,impactToken:check.body.impact.token});assert.equal(result.status,200,JSON.stringify(result.body));
 const pack=await f.stored(store=>store.getCurrentPackage('north'));
 assert.ok(pack.revision>original.revision);assert.ok(pack.branding._scoutPresentation.data.length>30720);
 assert.deepEqual(readPackagePresentation(pack).assets.map(row=>row.id),[f.kept.id]);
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
 lane.composition={...defaultCompositionSettings(),blackjackTables:[savedBlackjackTableGeometry(source.id)]};
 assert.throws(()=>replaceLaneMaterial(structuredClone(lane),source,replacement),{code:'studio_material_replacement_incompatible'});
 lane.layers.table.allowed.push(replacement.id);
 assert.throws(()=>replaceLaneMaterial(structuredClone(lane),source,replacement),{code:'studio_material_replacement_incompatible'});
 const geometry=savedBlackjackTableGeometry(replacement.id);geometry.desktop.cardWidth=.11;lane.composition.blackjackTables.push(geometry);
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
 lane.composition={...defaultCompositionSettings(),blackjackTables:[savedBlackjackTableGeometry(target.id)]};
 validateProject(project);
 for(const input of [project,lifecycleProject(project,{dealerId:'astrid',archived:true,records:[],now:new Date(now()).toISOString()})]){
  const removed=changeMaterialTrash(input,{id:target.id,archived:true,now});
  const rows=[...(removed.lanes??[]),...(removed.dealerTrash??[]).flatMap(row=>row.compositions??[])];
  assert.ok(rows.every(row=>!row.composition?.blackjackTables));
  const restored=changeMaterialTrash(removed,{id:target.id,archived:false});
  assert.deepEqual(restored.lanes,removed.lanes);assert.deepEqual(restored.dealerTrash,removed.dealerTrash);
 }
});


test('material removal keeps live rooms and immutable publications and restores only the product choice',async()=>{
 const f=await fixture({measuredBank:true}),before=f.pool.snapshot(),admin=await f.repository.readDocument('administration'),body=await f.body();
 const check=await f.post('material-trash-check',body);assert.equal(check.status,200);assert.equal(check.body.impact.archiveBlocked,false);assert.deepEqual(f.pool.snapshot(),before);
 const result=await f.post('material-trash',{...body,impactToken:check.body.impact.token});assert.equal(result.status,200,JSON.stringify(result.body));
 assert.ok(!result.body.project.layerAssets.some(row=>row.id===f.target.id));
 assert.deepEqual(await f.repository.readDocument('administration'),admin);assert.deepEqual(f.pool.snapshot().packages,before.packages);
 const restore=await f.body(false),plan=await f.post('material-trash-check',restore);
 assert.equal((await f.post('material-trash',{...restore,impactToken:plan.body.impact.token})).status,200);
 assert.deepEqual(await f.repository.readDocument('administration'),admin);assert.deepEqual(f.pool.snapshot().packages,before.packages);
});

test('background and table withdrawal tolerates live and archived room pins in PostgreSQL',async t=>{
 const {fixture:appearanceFixture}=await import('../../fixtures/standard-appearance.mjs');
 for(const role of ['background','table'])await t.test(role,async t=>{
  const f=await appearanceFixture(t,role,{differentDealer:true,runtimeVersion:41}),before=await f.snapshot(),old=await f.oldContext();
  const body={id:f.original.id,archived:true,expectedRevision:(await f.raw.readDocument('project')).revision};
  const check=await f.request('material-trash-check',body);assert.equal(check.status,200);assert.equal(check.body.impact.archiveBlocked,false);
  const result=await f.request('material-trash',{...body,impactToken:check.body.impact.token});assert.equal(result.status,200,JSON.stringify(result.body));
  const after=await f.snapshot(),current=await f.oldContext();assert.deepEqual(current.config,old.config);
  assert.deepEqual(after.packages,before.packages);assert.deepEqual(after.configs,before.configs);assert.deepEqual(after.pins,before.pins);
  assert.ok(!current.availability.assets.some(row=>row.id===f.original.id));
  const pack=await f.store.getCurrentPackage('target'),admin=await f.raw.readDocument('administration');
  const archived=await f.request('room-lifecycle',{operatorId:'target',roomId:f.target.room.id,archived:true,expectedAdministrationRevision:admin.revision,expectedPackageRevision:pack.revision});
  assert.equal(archived.status,200,JSON.stringify(archived.body));
  const doc=await f.raw.readDocument('project'),restore={id:f.original.id,archived:false,expectedRevision:doc.revision},restored=await f.request('material-trash-check',restore);
  assert.equal((await f.request('material-trash',{...restore,impactToken:restored.body.impact.token})).status,200);
  const again={...body,expectedRevision:(await f.raw.readDocument('project')).revision},againPlan=await f.request('material-trash-check',again);
  assert.equal((await f.request('material-trash',{...again,impactToken:againPlan.body.impact.token})).status,200);
  assert.deepEqual((await f.snapshot()).pins,before.pins);
 });
});

test('material removal rolls back audit failure and concurrent confirmations have one winner',async()=>{
 const f=await fixture(),body=await f.body(),check=await f.post('material-trash-check',body),before=f.pool.snapshot(),request={...body,impactToken:check.body.impact.token};
 f.pool.fail('audit');assert.equal((await f.post('material-trash',request)).status,503);assert.deepEqual(f.pool.snapshot(),before);
 assert.deepEqual((await Promise.all([f.post('material-trash',request),f.post('material-trash',request)])).map(row=>row.status).sort(),[200,409]);
});
test('material confirmation rejects stale project, administration and publication revisions',async()=>{
 for(const change of ['project','administration','package']){
  const f=await fixture(),body=await f.body(),check=await f.post('material-trash-check',body);
  if(change==='package')await f.stored(async store=>{const pack=await store.getCurrentPackage('north');await store.publishPackage({...pack,operatorId:'north',actor:'fixture',expectedRevision:pack.revision});});
  else{const doc=await f.repository.readDocument(change);await f.repository.saveDocument(change,{value:doc.value,expectedRevision:doc.revision,actor:'fixture'});}
  const before=f.pool.snapshot();assert.equal((await f.post('material-trash',{...body,impactToken:check.body.impact.token})).status,409);assert.deepEqual(f.pool.snapshot(),before);
 }
});

test('ordinary project PUT cannot forge material trash; foreign origins and tokenless requests cannot mutate',async()=>{
 const f=await fixture(),doc=await f.repository.readDocument('project'),next=changeMaterialTrash(doc.value,{id:f.target.id,archived:true,now});
 await assert.rejects(()=>f.repository.saveDocument('project',{value:next,expectedRevision:doc.revision,actor:'fixture'}),{code:'studio_material_lifecycle_required'});
 const before=f.pool.snapshot(),body=await f.body();
 assert.equal((await f.post('material-trash-check',body,{origin:'https://foreign.invalid'})).status,403);
 assert.equal((await f.post('material-trash',body)).status,400);assert.deepEqual(f.pool.snapshot(),before);
});
