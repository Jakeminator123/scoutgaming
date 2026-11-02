import test from 'node:test';
import assert from 'node:assert/strict';
import {createPglitePool} from '../../../../../test/fixtures/pglite-pool.mjs';
import {planStudioMigrations,applyStudioMigrations} from '../../../../../ops/neon-studio/migrations.mjs';
import {createStudioRepository} from '../../../../../packages/studio-registry/server/document-repository.mjs';
import {createOperatorStore} from '../../../../../packages/operators/server/operator-store.mjs';
import {nativeRoomMaterialFixture} from '../../../../../test/fixtures/native-room-game-material.mjs';
import {layerAssetPath} from '../../../../../packages/presentation/contracts/presentation-layers.mjs';
import {defaultCompositionSettings,defaultBlackjackTableGeometry} from '../../../../../packages/presentation/contracts/composition-settings.mjs';
import {presentationCapabilitiesForVersion,PRESENTATION_CAPABILITY_VERSION_HEADER} from '../../../../../packages/presentation/capability-contract.mjs';
import {wrapNativePresentationRepository} from '../../../lib/presentation-runtime-readiness.mjs';
import {createNativeRoomApis,createNativePresentationMutationTransaction} from '../../../lib/studio-native-runtime.mjs';
import {createStudioAdminApi} from '../../../lib/studio-admin-api.mjs';
import {createResourceLifecycleApi} from '../../../lib/resource-lifecycle-api.mjs';
import {createStandardAppearanceApi} from '../../../lib/standard-appearance.mjs';
import {readRuntimeCatalogFixture} from '../../../../../test/fixtures/runtime-media-catalog.mjs';
import {runtimeCatalogJson,runtimeCatalogRevision} from '../../../../../packages/studio-registry/server/runtime-catalog.mjs';
import {createSharedRoomAccess} from '../../../../../services/game/shared-room-access.mjs';

const origin='https://fallback.invalid',settings={language:'sv',limitPreset:'prive'};
let sequence=0;
async function fixture(t,role='background',{neighbour=false,uncalibrated=false}={}){
 const pool=await createPglitePool();t.after(()=>pool.end());
 let failPublication=false;const connect=pool.connect.bind(pool);
 pool.connect=async()=>{const client=await connect(),query=client.query.bind(client);
  client.query=(sql,values)=>{if(failPublication&&sql.includes('operator-store:publish-package')){failPublication=false;
   throw Object.assign(new Error('Synthetic publication failure'),{code:'studio_storage_unavailable',statusCode:503});}return query(sql,values);};return client;};
 const migrations=await planStudioMigrations({pool});await applyStudioMigrations({pool,expectedTarget:migrations.target,confirm:true});
 const scope={environment:'fallback-'+ ++sequence,workspaceId:'isolated'},raw=createStudioRepository({pool,scope});
 const catalog=readRuntimeCatalogFixture();
 await pool.query('INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,$2,$3,$4::jsonb)',
  [scope.environment,scope.workspaceId,runtimeCatalogRevision(catalog),runtimeCatalogJson(catalog)]);
 const bank=nativeRoomMaterialFixture({capture:false,dealerId:'paow'});
 const asset=n=>{const value={schemaVersion:1,id:`00000000-0000-4000-8000-00000000000${n}`,role,label:'Material '+n,
  sha256:String(n).repeat(64),size:128,contentType:'image/png',width:1920,height:1080};value.pathname=layerAssetPath(value);return value;};
 const original=asset(1),replacement=asset(2);
 const lane=(id,selected)=>{const value={...structuredClone(bank.project.lanes[0]),id};
  value.layers[role]={enabled:true,default:selected.id,allowed:role==='table'&&selected===original?[original.id,replacement.id]:[selected.id],...(role==='background'?{mode:'image'}:{})};
  if(role==='table')value.composition={...defaultCompositionSettings(),blackjackTables:(uncalibrated&&selected===original?[original.id]:value.layers.table.allowed).map(defaultBlackjackTableGeometry)};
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
  fetchImpl:async(_url,init)=>Response.json(presentationCapabilitiesForVersion(Number(init.headers[PRESENTATION_CAPABILITY_VERSION_HEADER])))});
 const videoRegistry={loadCaptured:async snapshot=>({videos:snapshot.mediaRows.map(row=>({...row,dealer:row.classification.dealerId,bytes:row.size,available:true,integrity:'verified'})),families:[],summary:{readable:true,snapshotReadable:true}}),verifyCapturedMedia:async()=>{}};
 const {rooms}=createNativeRoomApis({repository,scope,videoRegistry});
 let actor={user:'fixture',role:'admin',scope};
 const api=createStudioAdminApi({authorize:async()=>actor,allowedOrigins:[origin],publicHosts:['fallback.invalid'],
  handlers:new Map([...rooms.handlers,...createResourceLifecycleApi({repository,scope}).handlers,...createStandardAppearanceApi({repository,scope}).handlers]),preparations:rooms.preparations,
  mutationTransaction:createNativePresentationMutationTransaction({repository,pool,scope,boDb:{transaction:async work=>work()}})});
 const request=async(path,body)=>{const response=await api.handle(new Request(origin+'/studio/api/admin/'+path,{method:body===undefined?'GET':'POST',
  headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}));return {status:response.status,body:await response.json()};};
 let key=0;
 const create=async(operatorId,presentationLaneId)=>{const result=await request('presentation-room',{operatorId,presentationLaneId,name:operatorId+' '+ ++key,
  idempotencyKey:`00000000-0000-4000-8000-${String(key).padStart(12,'0')}`,gameConfig:settings,
  expectedProjectRevision:(await raw.readDocument('project')).revision,expectedAdministrationRevision:(await raw.readDocument('administration')).revision,
  expectedPackageRevision:(await store.getCurrentPackage(operatorId))?.revision??null});assert.equal(result.status,200,JSON.stringify(result.body));return result.body;};
 const target=await create('target','target-lane'),source=await create('source','standard-lane');
 if(neighbour)await create('target','standard-lane');
 const pin=JSON.stringify({roomId:target.room.id,configVersion:target.published.configVersion});
 await pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',[target.room.id,pin]);
 const choose=async()=>{const preview=await request('standard-appearance?'+new URLSearchParams({operatorId:'source',roomId:source.room.id}));
  assert.equal(preview.status,200,JSON.stringify(preview.body));const result=await request('standard-appearance',{reference:preview.body.reference,expectedRevision:preview.body.expectedRevision,previewToken:preview.body.previewToken});
  assert.equal(result.status,200,JSON.stringify(result.body));return preview.body.reference;};
 const body=async()=>({id:original.id,useStandard:true,expectedRevision:(await raw.readDocument('project')).revision});
 const session={actorId:'fixture-player',sessionId:'player-'+'a'.repeat(64),partnerKeyId:null,expiresAt:Date.now()+600000};
 const auth={binding:async()=>session,bindingById:async()=>session},access=createSharedRoomAccess({repository:raw,scope,auth,commandAuth:auth});
 const oldContext=async()=>{const binding=await access.authorize(new Request('https://engine.invalid/shared-room/'+target.room.id),{roomId:target.room.id});
  return raw.transaction(()=>access.readPresentationContextLocked(binding,{configVersion:target.published.configVersion}));};
 const snapshot=async()=>({documents:(await pool.query('SELECT kind,revision,value FROM croupier_studio.documents ORDER BY kind')).rows,
  packages:(await pool.query('SELECT operator_id,package_revision,branding,rooms FROM croupier_studio.operator_packages ORDER BY operator_id,package_revision')).rows,
  configs:(await pool.query('SELECT room_id,version,body FROM croupier_game.shared_table_configs ORDER BY room_id,version')).rows,
  heads:(await pool.query('SELECT room_id,version FROM croupier_game.shared_table_config_heads ORDER BY room_id')).rows,
  pins:(await pool.query('SELECT room_id,body FROM croupier_game.shared_table_rooms ORDER BY room_id')).rows});
 return {pool,raw,store,scope,request,create,choose,body,snapshot,oldContext,original,replacement,target,source,pin,
  setActor:value=>{actor=value;},failPublication:()=>{failPublication=true;}};
}

for(const role of ['background','table'])test('standard '+role+' replacement uses the published reference and preserves old configs/pins',async t=>{
 const f=await fixture(t,role),reference=await f.choose(),body=await f.body(),before=await f.snapshot(),oldContext=await f.oldContext();
 const checked=await f.request('material-replace-check',body);assert.equal(checked.status,200,JSON.stringify(checked.body));
 const impact=checked.body.impact;
 assert.deepEqual(impact.standardAppearance,reference);assert.equal(impact.replacement.id,f.replacement.id);
 assert.equal(impact.retainedWindows,1);assert.equal(impact.archiveBlocked,false);
 assert.deepEqual(impact.rooms.map(row=>row.id),[f.target.room.id]);assert.deepEqual(await f.snapshot(),before,'preview writes nothing');
 const explicit=await f.request('material-replace-check',{id:body.id,replacementId:f.replacement.id,expectedRevision:body.expectedRevision});
 assert.equal(explicit.status,200);assert.notEqual(explicit.body.impact.token,impact.token);
 const wrong=await f.request('material-replace',{...body,impactToken:explicit.body.impact.token});assert.equal(wrong.status,409);
 assert.deepEqual(await f.snapshot(),before,'manual selection token cannot authorize standard fallback');
 f.failPublication();assert.equal((await f.request('material-replace',{...body,impactToken:impact.token})).status,503);
 assert.deepEqual(await f.snapshot(),before,'a publication failure rolls back project, package and configuration writes together');
 const result=await f.request('material-replace',{...body,impactToken:impact.token});assert.equal(result.status,200,JSON.stringify(result.body));
 const after=await f.snapshot();
 for(const row of before.configs)assert.deepEqual(after.configs.find(next=>next.room_id===row.room_id&&next.version===row.version),row);
 assert.deepEqual(after.pins,before.pins);assert.deepEqual(after.heads.filter(row=>row.room_id===f.source.room.id),before.heads.filter(row=>row.room_id===f.source.room.id));
 assert.deepEqual(after.packages.filter(row=>row.operator_id==='source'),before.packages.filter(row=>row.operator_id==='source'));
 const retained=await f.oldContext();assert.deepEqual(retained.config,oldContext.config,'the runtime still resolves the pinned immutable configuration');
 const project=await f.raw.readDocument('project');assert.deepEqual(project.value.standardAppearance,reference);
 assert.equal(project.value.lanes.find(row=>row.id==='target-lane').layers[role].default,f.replacement.id);
 assert.ok(project.value.layerAssets.some(row=>row.id===f.original.id),'source bytes stay available for the old pin');
 const trash=await f.request('material-trash-check',{id:f.original.id,archived:true,expectedRevision:project.revision});
 assert.equal(trash.status,200,JSON.stringify(trash.body));assert.equal(trash.body.impact.archiveBlocked,true);
});

test('standard fallback rejects missing source, stale plans, unknown pins and source archival',async t=>{
 const f=await fixture(t),missing=await f.body(),beforeMissing=await f.snapshot();
 assert.equal((await f.request('material-replace-check',missing)).status,409);assert.deepEqual(await f.snapshot(),beforeMissing);
 await f.choose();let body=await f.body(),preview=await f.request('material-replace-check',body);assert.equal(preview.status,200,JSON.stringify(preview.body));
 f.setActor({user:'partner',role:'operator',scope:f.scope});assert.equal((await f.request('material-replace',{...body,impactToken:preview.body.impact.token})).status,403);
 f.setActor({user:'fixture',role:'admin',scope:{...f.scope,workspaceId:'foreign'}});
 assert.equal((await f.request('material-replace',{...body,impactToken:preview.body.impact.token})).status,403);
 f.setActor({user:'fixture',role:'admin',scope:f.scope});
 await f.store.createOperator({actor:'fixture',operatorId:'new-consumer',slug:'new-consumer',name:'New consumer'});
 const beforeStale=await f.snapshot();assert.equal((await f.request('material-replace',{...body,impactToken:preview.body.impact.token})).status,409);assert.deepEqual(await f.snapshot(),beforeStale);
 await f.pool.query('UPDATE croupier_game.shared_table_rooms SET body=$2 WHERE room_id=$1',[f.target.room.id,JSON.stringify({roomId:f.target.room.id,configVersion:'missing'})]);
 const beforeUnknown=await f.snapshot();assert.equal((await f.request('material-replace-check',body)).status,503);assert.deepEqual(await f.snapshot(),beforeUnknown);
 await f.pool.query('UPDATE croupier_game.shared_table_rooms SET body=$2 WHERE room_id=$1',[f.target.room.id,f.pin]);
 const mismatched='room-config-00000000-0000-4000-8000-000000000099';
 await f.pool.query("INSERT INTO croupier_game.shared_table_configs(room_id,version,body) SELECT room_id,$2,jsonb_set(body::jsonb,'{configVersion}',to_jsonb($2::text))::text FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$3",
  [f.target.room.id,mismatched,f.target.published.configVersion]);
 await f.pool.query('UPDATE croupier_game.shared_table_config_heads SET version=$2 WHERE room_id=$1',[f.target.room.id,mismatched]);
 const beforeUnknownHead=await f.snapshot();assert.equal((await f.request('material-replace-check',body)).status,409);
 assert.deepEqual(await f.snapshot(),beforeUnknownHead,'current heads are checked even while the old runtime pin is valid');
 await f.pool.query('UPDATE croupier_game.shared_table_config_heads SET version=$2 WHERE room_id=$1',[f.target.room.id,f.target.published.configVersion]);
 const sourceBody={id:f.replacement.id,useStandard:true,expectedRevision:body.expectedRevision};assert.equal((await f.request('material-replace-check',sourceBody)).status,409);
 body=await f.body();preview=await f.request('material-replace-check',body);assert.equal(preview.status,200,JSON.stringify(preview.body));
 const archived=await f.request('room-lifecycle',{operatorId:'source',roomId:f.source.room.id,archived:true,
  expectedPackageRevision:(await f.store.getCurrentPackage('source')).revision,expectedAdministrationRevision:(await f.raw.readDocument('administration')).revision});
 assert.equal(archived.status,200,JSON.stringify(archived.body));
 const afterArchive=await f.snapshot();assert.equal((await f.request('material-replace',{...body,impactToken:preview.body.impact.token})).status,409);
 assert.deepEqual(await f.snapshot(),afterArchive,'archived source invalidates the plan before any target write');
});

test('standard fallback cannot rotate an unrelated configured neighbour',async t=>{
 const f=await fixture(t,'background',{neighbour:true});await f.choose();const before=await f.snapshot();
 const result=await f.request('material-replace-check',await f.body());assert.equal(result.status,409,JSON.stringify(result.body));
 assert.deepEqual(await f.snapshot(),before,'the company-wide presentation hash cannot expand the reviewed target set');
});

test('the standard table never borrows the old tables calibration',async t=>{
 const f=await fixture(t,'table',{uncalibrated:true});await f.choose();const before=await f.snapshot();
 assert.equal((await f.request('material-replace-check',await f.body())).status,409);
 assert.deepEqual(await f.snapshot(),before);
});
