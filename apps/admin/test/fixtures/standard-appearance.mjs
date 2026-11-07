import assert from 'node:assert/strict';
import {incompressibleTake,incompressibleText} from './large-package.mjs';
import {createPglitePool} from '../../../../test/fixtures/pglite-pool.mjs';
import {planStudioMigrations,applyStudioMigrations} from '../../../../ops/neon-studio/migrations.mjs';
import {createStudioRepository} from '../../../../packages/studio-registry/server/document-repository.mjs';
import {createOperatorStore} from '../../../../packages/operators/server/operator-store.mjs';
import {nativeRoomMaterialFixture} from '../../../../test/fixtures/native-room-game-material.mjs';
import {layerAssetPath} from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import {defaultCompositionSettings} from '../../../../packages/presentation/contracts/composition-settings.mjs';
// The engine here reads v41 by default: table rows as saved before Bordsstandarden (three phone seats).
import {savedBlackjackTableGeometry} from '../../../../test/fixtures/saved-table-geometry.mjs';
import {presentationCapabilitiesForVersion,PRESENTATION_CAPABILITY_VERSION_HEADER} from '../../../../packages/presentation/capability-contract.mjs';
import {wrapNativePresentationRepository} from '../../lib/presentation-runtime-readiness.mjs';
import {createNativeRoomApis,createNativePresentationMutationTransaction} from '../../lib/studio-native-runtime.mjs';
import {createStudioAdminApi} from '../../lib/studio-admin-api.mjs';
import {createResourceLifecycleApi} from '../../lib/resource-lifecycle-api.mjs';
import {createPermanentDeletionApi} from '../../lib/permanent-deletion-api.mjs';
import {createStandardAppearanceApi} from '../../lib/standard-appearance.mjs';
import {readRuntimeCatalogFixture} from '../../../../test/fixtures/runtime-media-catalog.mjs';
import {runtimeCatalogJson,runtimeCatalogRevision} from '../../../../packages/studio-registry/server/runtime-catalog.mjs';
import {createSharedRoomAccess} from '../../../../services/game/shared-room/shared-room-access.mjs';

const origin='https://fallback.invalid',settings={language:'sv',limitPreset:'prive'};
let sequence=0;
// large: every published package is over 30 720 characters (incompressible labels, framing and spoken lines on the bank's own
// takes); it needs an engine that advertises v50 (runtimeVersion 50) and the fixture's Studio 026.
export async function fixture(t,role='background',{neighbour=false,uncalibrated=false,runtimeVersion=null,differentDealer=false,large=false}={}){
 const pool=await createPglitePool();t.after(()=>pool.end());
 let failPublication=false,operatorLockInterleave=null;const connect=pool.connect.bind(pool);
 pool.connect=async()=>{const client=await connect(),query=client.query.bind(client);
  client.query=async(sql,values)=>{if(operatorLockInterleave&&sql.includes('operator-store:lock-operator')){const interleave=operatorLockInterleave;operatorLockInterleave=null;await interleave(query);}
   if(failPublication&&sql.includes('operator-store:publish-package')){failPublication=false;
   throw Object.assign(new Error('Synthetic publication failure'),{code:'studio_storage_unavailable',statusCode:503});}return query(sql,values);};return client;};
 const migrations=await planStudioMigrations({pool});await applyStudioMigrations({pool,expectedTarget:migrations.target,confirm:true});
 const scope={environment:'fallback-'+ ++sequence,workspaceId:'isolated'},raw=createStudioRepository({pool,scope});
 const catalog=readRuntimeCatalogFixture();
 await pool.query('INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,$2,$3,$4::jsonb)',
  [scope.environment,scope.workspaceId,runtimeCatalogRevision(catalog),runtimeCatalogJson(catalog)]);
 // 'paow' is a fixture name only: a dealer whose frozen studio copy carries the standard bank's landings.
 const bank=nativeRoomMaterialFixture({capture:false,dealerId:'paow',copyOf:'standard',...(large?{allSpeechSlots:true,speechText:incompressibleText('scene-large')}:{})});
 bank.project.dealers.find(row=>row.id==='paow').filmedProfile=structuredClone(bank.presentation.registeredDealers.find(row=>row.id==='paow').filmedProfile);
 if(large)bank.records.filter(row=>row.classification.kind==='action').forEach((row,index)=>incompressibleTake(row,`scene-large:${index}`));
 const asset=n=>{const value={schemaVersion:1,id:`00000000-0000-4000-8000-00000000000${n}`,role,label:'Material '+n,
  sha256:String(n).repeat(64),size:128,contentType:'image/png',width:1920,height:1080};value.pathname=layerAssetPath(value);return value;};
 const original=asset(1),replacement=asset(2);
 const other=differentDealer?nativeRoomMaterialFixture({capture:false,dealerId:'dragan',idOffset:1000}):null;
 if(other){bank.project.dealers.push(...other.project.dealers.filter(row=>!bank.project.dealers.some(item=>item.id===row.id)));bank.project.lines.push(...other.project.lines);bank.records.push(...other.records);}
 const lane=(id,selected)=>{const value={...structuredClone(selected===original&&other?other.project.lanes[0]:bank.project.lanes[0]),id};
  value.layers[role]={enabled:true,default:selected.id,allowed:role==='table'&&selected===original?[original.id,replacement.id]:[selected.id],...(role==='background'?{mode:'image'}:{})};
  if(role==='table')value.composition={...defaultCompositionSettings(),blackjackTables:(uncalibrated&&selected===original?[original.id]:value.layers.table.allowed).map(id=>savedBlackjackTableGeometry(id))};
  return value;};
 bank.project.lanes=[lane('target-lane',original),lane('standard-lane',replacement)];bank.project.layerAssets=[original,replacement];
 await raw.initializeDocument('project',{value:bank.project,actor:'fixture'});
 await raw.initializeDocument('administration',{value:{rooms:[],gameLane:'fixture-lane',gameLanes:[{schemaVersion:1,id:'fixture-lane',label:'Fixture',
  renderer:'portrait-video',dealer:'paow',mediaCollection:'paow-presentation'}]},actor:'fixture'});
 for(const {revision,updatedAt,mediaTiming,...record} of bank.records){const {media}=await raw.registerMedia(record,{actor:'fixture'});
  await raw.saveMediaTiming(record.id,{sha256:record.sha256,expectedRevision:media.revision,mediaTiming,actor:'fixture'});}
 const store=await createOperatorStore({sql:pool,scope});
 for(const operatorId of ['target','source'])await store.createOperator({actor:'fixture',operatorId,slug:operatorId,name:operatorId});
 const repository=wrapNativePresentationRepository(raw,{env:{CROUPIER_BACKEND_ORIGIN:'https://runtime.invalid'},
  fetchImpl:async(_url,init)=>Number(init.headers[PRESENTATION_CAPABILITY_VERSION_HEADER])>(runtimeVersion??41)?Response.json({}, {status:406}):Response.json(presentationCapabilitiesForVersion(Number(init.headers[PRESENTATION_CAPABILITY_VERSION_HEADER])))});
 const videoRegistry={loadCaptured:async snapshot=>({videos:snapshot.mediaRows.map(row=>({...row,dealer:row.classification.dealerId,bytes:row.size,available:true,integrity:'verified'})),families:[],summary:{readable:true,snapshotReadable:true}}),verifyCapturedMedia:async()=>{}};
 const {rooms}=createNativeRoomApis({repository,scope,videoRegistry});
 let actor={user:'fixture',role:'admin',scope};
 const api=createStudioAdminApi({authorize:async()=>actor,allowedOrigins:[origin],publicHosts:['fallback.invalid'],
  handlers:new Map([...rooms.handlers,...createResourceLifecycleApi({repository,scope}).handlers,...createStandardAppearanceApi({repository,scope}).handlers,...createPermanentDeletionApi({repository,scope}).handlers]),preparations:rooms.preparations,
  mutationTransaction:createNativePresentationMutationTransaction({repository,pool,scope,boDb:{transaction:async work=>work()}})});
 const request=async(path,body)=>{const response=await api.handle(new Request(origin+'/admin-app/api/admin/'+path,{method:body===undefined?'GET':'POST',
  headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}));return {status:response.status,body:await response.json()};};
 let key=0;
 const create=async(operatorId,presentationLaneId,{configured=true}={})=>{const result=await request('presentation-room',{operatorId,presentationLaneId,name:operatorId+' '+ ++key,
  idempotencyKey:`00000000-0000-4000-8000-${String(key).padStart(12,'0')}`,...(configured?{gameConfig:settings}:{}),
  expectedProjectRevision:(await raw.readDocument('project')).revision,expectedAdministrationRevision:(await raw.readDocument('administration')).revision,
  expectedPackageRevision:(await store.getCurrentPackage(operatorId))?.revision??null});assert.equal(result.status,200,JSON.stringify(result.body));return result.body;};
 const target=await create('target','target-lane'),source=await create('source','standard-lane');
 if(neighbour)await create('target','standard-lane',{configured:neighbour!=='unconfigured'});
 const pin=JSON.stringify({roomId:target.room.id,configVersion:target.published.configVersion});
 await pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',[target.room.id,pin]);
 const choose=async()=>{const preview=await request('standard-appearance?'+new URLSearchParams({operatorId:'source',roomId:source.room.id}));
  assert.equal(preview.status,200,JSON.stringify(preview.body));const result=await request('standard-appearance',{reference:preview.body.reference,expectedRevision:preview.body.expectedRevision,previewToken:preview.body.previewToken});
  assert.equal(result.status,200,JSON.stringify(result.body));return preview.body.reference;};
 const body=async()=>({id:original.id,useStandard:true,expectedRevision:(await raw.readDocument('project')).revision});
 let session={actorId:'fixture-player',sessionId:'player-'+'a'.repeat(64),partnerKeyId:null,expiresAt:Date.now()+600000};
 const auth={binding:async()=>session,bindingById:async()=>session},access=createSharedRoomAccess({repository:raw,scope,auth,commandAuth:auth});
 const oldContext=async()=>{const binding=await access.authorize(new Request('https://engine.invalid/shared-room/'+target.room.id),{roomId:target.room.id});
  return raw.transaction(()=>access.readPresentationContextLocked(binding,{configVersion:target.published.configVersion}));};
 const snapshot=async()=>({operators:(await pool.query('SELECT operator_id,status FROM croupier_studio.operators ORDER BY operator_id')).rows,
  documents:(await pool.query('SELECT kind,revision,value FROM croupier_studio.documents ORDER BY kind')).rows,
  packages:(await pool.query('SELECT operator_id,package_revision,branding,rooms FROM croupier_studio.operator_packages ORDER BY operator_id,package_revision')).rows,
  configs:(await pool.query('SELECT room_id,version,body FROM croupier_game.shared_table_configs ORDER BY room_id,version')).rows,
  heads:(await pool.query('SELECT room_id,version FROM croupier_game.shared_table_config_heads ORDER BY room_id')).rows,
  pins:(await pool.query('SELECT room_id,body FROM croupier_game.shared_table_rooms ORDER BY room_id')).rows});
 return {pool,raw,store,scope,request,create,choose,body,snapshot,oldContext,setSession:value=>{session=value;},original,replacement,target,source,pin,
  onNextOperatorLock:work=>{operatorLockInterleave=work;},setActor:value=>{actor=value;},failPublication:()=>{failPublication=true;}};
}
