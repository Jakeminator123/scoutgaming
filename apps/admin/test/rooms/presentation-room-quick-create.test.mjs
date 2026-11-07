// Nytt spelbord på ett steg, serversidan (plan-enkel-vag PR 1b): POST presentation-room med `gameConfig`
// skapar spelbordet, publicerar tilldelningen och spelinställningarna i en transaktion och en paketversion.
// Ett öppet utseendeutkast följer med till den nya paketversionen (plan L3 PR 3); räcker materialet inte rullas spelbordet tillbaka.
// Provet går produktens väg: HTTP-gränsen (studio-admin-api.mjs, förhandlingen före SQL), produktens
// transaktion med bolagets paket (createNativePresentationMutationTransaction) och produktens koppling av
// tjänsterna (createNativeRoomApis). PostgreSQL via PGlite med produktens repository och operatörsbutik.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createPglitePool} from '../../../../test/fixtures/pglite-pool.mjs';
import {planStudioMigrations,applyStudioMigrations} from '../../../../ops/neon-studio/migrations.mjs';
import {createStudioRepository} from '../../../../packages/studio-registry/server/document-repository.mjs';
import {createOperatorStore} from '../../../../packages/operators/server/operator-store.mjs';
import {createOperatorMaterialStore} from '../../lib/operator-material-store.mjs';
import {runtimeCatalogJson,runtimeCatalogRevision} from '../../../../packages/studio-registry/server/runtime-catalog.mjs';
import {PRESENTATION_CAPABILITY_VERSION_HEADER,presentationCapabilitiesForVersion} from '../../../../packages/presentation/capability-contract.mjs';
import {readRuntimeCatalogFixture} from '../../../../test/fixtures/runtime-media-catalog.mjs';
import {nativeRoomMaterialFixture} from '../../../../test/fixtures/native-room-game-material.mjs';
import {wrapNativePresentationRepository} from '../../lib/presentation-runtime-readiness.mjs';
import {createNativePresentationMutationTransaction,createNativeRoomApis} from '../../lib/studio-native-runtime.mjs';
import {createStudioAdminApi} from '../../lib/studio-admin-api.mjs';
import {createStandardAppearanceApi} from '../../lib/standard-appearance.mjs';
import {createResourceLifecycleApi} from '../../lib/resource-lifecycle-api.mjs';

const actor={user:'quick-admin',role:'admin'},origin='https://studio.invalid';
let fixtures=0;
// copyOf: 'standard' ger en dealer med en fryst studiokopia av standardbanken, sparad på projektets dealerrad.
async function quickFixture(t,{dealerId='dragan',copyOf=null}={}) {
  const scope={environment:`quick-create-${++fixtures}`,workspaceId:'isolated'};
  const pool=await createPglitePool();t.after(()=>pool.end());
  const plan=await planStudioMigrations({pool});await applyStudioMigrations({pool,expectedTarget:plan.target,confirm:true});
  const source=nativeRoomMaterialFixture({capture:false,dealerId,copyOf}),lane=source.project.lanes[0].id,raw=createStudioRepository({pool,scope});
  if(copyOf)source.project.dealers.find(row=>row.id===dealerId).filmedProfile=structuredClone(source.presentation.registeredDealers.find(row=>row.id===dealerId).filmedProfile);
  // Körtiden svarar med den version som förhandlas fram (inget förenklat kapacitetssvar).
  let runtimeVersion=39;
  const repository=wrapNativePresentationRepository(raw,{env:{CROUPIER_BACKEND_ORIGIN:'https://runtime.example.invalid'},
    fetchImpl:async(_url,init)=>Response.json(presentationCapabilitiesForVersion(Math.min(runtimeVersion,Number(init.headers[PRESENTATION_CAPABILITY_VERSION_HEADER]??3))))});
  const catalog=readRuntimeCatalogFixture();
  await pool.query('INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,$2,$3,$4::jsonb)',
    [scope.environment,scope.workspaceId,runtimeCatalogRevision(catalog),runtimeCatalogJson(catalog)]);
  await raw.initializeDocument('project',{value:source.project,revision:source.project.revision,actor:'fixture'});
  await raw.initializeDocument('administration',{value:{rooms:[],gameLane:'fixture-lane',gameLanes:[{schemaVersion:1,id:'fixture-lane',label:'Fixture',
    renderer:'portrait-video',dealer:dealerId,mediaCollection:dealerId+'-presentation'}]},revision:'admin-initial',actor:'fixture'});
  for(const {revision,updatedAt,mediaTiming,...record} of structuredClone(source.records)) {
    const {media}=await raw.registerMedia(record,{actor:'fixture'});
    await raw.saveMediaTiming(record.id,{sha256:record.sha256,expectedRevision:media.revision,mediaTiming,actor:'fixture'});
  }
  const store=await createOperatorStore({sql:pool,scope});
  await store.createOperator({actor:'fixture',operatorId:'north',slug:'north',name:'north'});
  const videoRegistry={loadCaptured:async snapshot=>({videos:snapshot.mediaRows.map(row=>({...row,dealer:row.classification.dealerId,bytes:row.size,
    available:true,integrity:'verified'})),families:[],summary:{readable:true,snapshotReadable:true}}),verifyCapturedMedia:async()=>{}};
  const {rooms}=createNativeRoomApis({repository,scope,videoRegistry,materials:sql=>createOperatorMaterialStore({sql,scope})});
  const http=createStudioAdminApi({authorize:async()=>({...actor,scope}),allowedOrigins:[origin],publicHosts:['studio.invalid'],
    handlers:new Map([...rooms.handlers,...createStandardAppearanceApi({repository,scope}).handlers,...createResourceLifecycleApi({repository,scope}).handlers]),preparations:rooms.preparations,
    mutationTransaction:createNativePresentationMutationTransaction({repository,boDb:{transaction:async work=>work()},pool,scope})});
  let key=0;
  const body=async(name,extra={})=>{
    const project=await raw.readDocument('project'),administration=await raw.readDocument('administration'),pack=await store.getCurrentPackage('north');
    return {operatorId:'north',presentationLaneId:lane,name,idempotencyKey:`00000000-0000-4000-8000-${String(++key).padStart(12,'0')}`,
      expectedProjectRevision:project.revision,expectedAdministrationRevision:administration.revision,expectedPackageRevision:pack?.revision??null,...extra};
  };
  const request=async(path,value)=>{
    const response=await http.handle(new Request(origin+'/admin-app/api/admin/'+path,{method:value===undefined?'GET':'POST',
      headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})}));
    return {status:response.status,json:await response.json()};
  };
  const post=value=>request('presentation-room',value);
  // Allt som en misslyckad skrivning inte får lämna efter sig.
  const persisted=async()=>({administration:(await raw.readDocument('administration')).revision,package:(await store.getCurrentPackage('north'))?.revision??null,
    configs:(await pool.query('SELECT count(*)::int AS n FROM croupier_game.shared_table_configs')).rows[0].n});
  return {post,body,persisted,store,raw,request,pool,scope,lane,rooms,repository,setRuntimeVersion:value=>{runtimeVersion=value;}};
}
const settings={language:'sv',limitPreset:'prive'};

test('a standard on another lane cannot rotate an existing company game or its shared pin',async t=>{
  const f=await quickFixture(t,{dealerId:'paow',copyOf:'standard'}),otherLane='other-paow-lane';
  const project=await f.raw.readDocument('project');
  project.value.lanes.push({...structuredClone(project.value.lanes[0]),id:otherLane});
  await f.raw.saveDocument('project',{value:project.value,expectedRevision:project.revision,actor:'fixture'});
  const source=await f.post(await f.body('North source',{gameConfig:settings}));
  assert.equal(source.status,200,JSON.stringify(source.json));
  await f.store.createOperator({actor:'fixture',operatorId:'south',slug:'south',name:'South'});
  const existing=await f.post({...await f.body('South existing',{gameConfig:settings}),
    operatorId:'south',presentationLaneId:otherLane,expectedPackageRevision:null});
  assert.equal(existing.status,200,JSON.stringify(existing.json));
  const roomId=existing.json.room.id;
  const head=(await f.pool.query('SELECT version FROM croupier_game.shared_table_config_heads WHERE room_id=$1',[roomId])).rows[0].version;
  const pin=JSON.stringify({roomId,configVersion:head});
  await f.pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',[roomId,pin]);
  const preview=await f.request('standard-appearance?'+new URLSearchParams({operatorId:'north',roomId:source.json.room.id}));
  assert.equal(preview.status,200,JSON.stringify(preview.json));
  const selected=await f.request('standard-appearance',{reference:preview.json.reference,
    expectedRevision:preview.json.expectedRevision,previewToken:preview.json.previewToken});
  assert.equal(selected.status,200,JSON.stringify(selected.json));
  const persisted=async()=>({
    project:await f.raw.readDocument('project'),administration:await f.raw.readDocument('administration'),
    packages:(await f.pool.query('SELECT operator_id,package_revision,branding,rooms FROM croupier_studio.operator_packages ORDER BY operator_id,package_revision')).rows,
    heads:(await f.pool.query('SELECT room_id,version FROM croupier_game.shared_table_config_heads ORDER BY room_id')).rows,
    configs:(await f.pool.query('SELECT room_id,version,body FROM croupier_game.shared_table_configs ORDER BY room_id,version')).rows,
    pins:(await f.pool.query('SELECT room_id,body FROM croupier_game.shared_table_rooms ORDER BY room_id')).rows,
  });
  const before=await persisted();
  const created=await f.post({...await f.body('South standard',{gameConfig:settings}),operatorId:'south',
    expectedPackageRevision:(await f.store.getCurrentPackage('south')).revision});
  assert.equal(created.status,409,JSON.stringify(created.json));
  assert.deepEqual(await persisted(),before,'no new package, administration, head, config bytes or shared pin on rejection');
  const preflight=await f.request('presentation-room?'+new URLSearchParams({operatorId:'south',presentationLaneId:f.lane}));
  assert.equal(preflight.status,200,JSON.stringify(preflight.json));assert.equal(preflight.json.ready,false);
  assert.equal(preflight.json.conflictCode,'standard_appearance_existing_games');
  const plain=await f.post({...await f.body('South plain standard'),operatorId:'south',
    expectedPackageRevision:(await f.store.getCurrentPackage('south')).revision});
  assert.equal(plain.status,409,JSON.stringify(plain.json));
  assert.deepEqual(await persisted(),before,'creation without gameConfig also preserves the existing game');

  // An already matching company may still add a room. Keep every old head and
  // config byte as well as both shared pins, including the source company's pin.
  const sourceId=source.json.room.id,sourceHead=before.heads.find(row=>row.room_id===sourceId).version;
  await f.pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',
    [sourceId,JSON.stringify({roomId:sourceId,configVersion:sourceHead})]);
  const matchingBefore=await persisted();
  const matching=await f.post(await f.body('North matching standard',{gameConfig:settings}));
  assert.equal(matching.status,200,JSON.stringify(matching.json));
  const matchingAfter=await persisted(),oldRooms=new Set(matchingBefore.heads.map(row=>row.room_id));
  assert.deepEqual(matchingAfter.heads.filter(row=>oldRooms.has(row.room_id)),matchingBefore.heads);
  assert.deepEqual(matchingAfter.configs.filter(row=>oldRooms.has(row.room_id)),matchingBefore.configs);
  assert.deepEqual(matchingAfter.pins,matchingBefore.pins);
});

test('one revision-bound published standard creates new games without changing existing configurations',async t=>{
  const f=await quickFixture(t,{dealerId:'paow',copyOf:'standard'});
  const original=await f.post(await f.body('Paow original',{gameConfig:settings}));
  assert.equal(original.status,200,JSON.stringify(original.json));
  const roomId=original.json.room.id;
  const neighbour=await f.post(await f.body('Paow neighbour',{gameConfig:settings}));assert.equal(neighbour.status,200,JSON.stringify(neighbour.json));
  // Fixture for an immutable pre-023 source: only its historical room column
  // is absent. The real current package remains the room authority.
  await f.pool.query('UPDATE croupier_studio.operator_packages SET rooms=NULL WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND package_revision=$4',
    [f.scope.environment,f.scope.workspaceId,'north',1]);
  const before=await f.persisted();
  const configs=async()=>(await f.pool.query('SELECT room_id,version,body FROM croupier_game.shared_table_configs ORDER BY room_id,version')).rows;
  const oldConfigs=await configs();
  f.setRuntimeVersion(36);
  const waiting=await f.request('standard-appearance?'+new URLSearchParams({operatorId:'north',roomId}));
  assert.equal(waiting.status,200,JSON.stringify(waiting.json));assert.equal(waiting.json.writeReady,false);
  assert.equal((await f.request('standard-appearance',{reference:waiting.json.reference,expectedRevision:waiting.json.expectedRevision,previewToken:waiting.json.previewToken})).status,503);
  assert.equal((await f.raw.readDocument('project')).revision,waiting.json.expectedRevision,'old runtime cannot persist the new field');
  f.setRuntimeVersion(39);
  const preview=await f.request('standard-appearance?'+new URLSearchParams({operatorId:'north',roomId}));
  assert.equal(preview.status,200,JSON.stringify(preview.json));
  assert.equal(preview.json.writeReady,true);
  const choose={reference:preview.json.reference,expectedRevision:preview.json.expectedRevision,previewToken:preview.json.previewToken};
  const selected=await f.request('standard-appearance',choose);
  assert.equal(selected.status,200,JSON.stringify(selected.json));
  assert.deepEqual(await f.persisted(),before,'choosing the standard writes no package, room or configuration');
  assert.deepEqual(await configs(),oldConfigs);
  const project=await f.raw.readDocument('project');
  assert.deepEqual(project.value.standardAppearance,choose.reference);
  const service=createStandardAppearanceApi({repository:f.repository,scope:f.scope});
  await assert.rejects(service.handlers.get('POST /admin-app/api/admin/standard-appearance')({actor:{user:'partner',role:'operator'},scope:f.scope,body:choose}),{statusCode:403});
  await assert.rejects(service.handlers.get('POST /admin-app/api/admin/standard-appearance')({actor,scope:{...f.scope,workspaceId:'another'},body:choose}),{statusCode:403});
  const forged={...project.value,standardAppearance:{...choose.reference,roomId:'someone-else'}};
  await assert.rejects(f.raw.saveDocument('project',{value:forged,expectedRevision:project.revision,actor:'fixture'}),{code:'studio_standard_appearance_action_required'});
  assert.equal((await f.request('standard-appearance',choose)).status,409,'stale preview cannot write');
  assert.equal((await f.request('standard-appearance?'+new URLSearchParams({operatorId:'unknown',roomId}))).status,409,'cross-company source rejected');
  await f.store.createOperator({actor:'fixture',operatorId:'south',slug:'south',name:'South'});
  const create={...await f.body('New standard game',{gameConfig:settings}),operatorId:'south',expectedPackageRevision:null};
  const next=await f.post(create);
  assert.equal(next.status,200,JSON.stringify(next.json));
  assert.equal(next.json.room.presentationLaneId,f.lane,'one canonical lane, no company copy');
  assert.deepEqual((await configs()).filter(row=>row.room_id===roomId),oldConfigs.filter(row=>row.room_id===roomId),'old frozen config remains identical');
  assert.equal((await f.raw.readDocument('project')).revision,project.revision,'new game does not rewrite the standard or project');
  const pendingBody={...await f.body('Prepared before archive',{gameConfig:settings}),operatorId:'south',expectedPackageRevision:next.json.packageRevision};
  const pendingContext={body:pendingBody,actor,scope:f.scope};
  const prepared=await f.rooms.preparations.get('POST /admin-app/api/admin/presentation-room')(pendingContext);
  // Real lifecycle archive removes the source from the current package. Its
  // immutable history still exists, but must not become an available default.
  const archived=await f.request('room-lifecycle',{operatorId:'north',roomId,archived:true,
    expectedPackageRevision:(await f.store.getCurrentPackage('north')).revision,expectedAdministrationRevision:(await f.raw.readDocument('administration')).revision});
  assert.equal(archived.status,200,JSON.stringify(archived.json));
  const stoppedBefore=await configs();
  await assert.rejects(f.rooms.handlers.get('POST /admin-app/api/admin/presentation-room')({...pendingContext,prepared}),{statusCode:409},'a source archived after preparation is rechecked under the write lock');
  const afterArchive={...await f.body('Blocked source',{gameConfig:settings}),operatorId:'south',expectedPackageRevision:(await f.store.getCurrentPackage('south')).revision};
  assert.equal((await f.post(afterArchive)).status,409);
  const replay=await f.post(create);assert.equal(replay.status,200,JSON.stringify(replay.json));assert.equal(replay.json.duplicate,true,'the existing target remains recoverable after the standard source is archived');
  assert.deepEqual(await configs(),stoppedBefore,'no replacement configuration on a missing source');
});

test('Skapa och publicera: spelbord, tilldelning och spelinställningar i en transaktion och en paketversion', async t => {
  const f=await quickFixture(t);
  const before=(await f.raw.readDocument('administration')).revision;
  const created=await f.post(await f.body('Dragan Blackjack 1',{gameConfig:settings}));
  assert.equal(created.status,200,JSON.stringify(created.json));
  assert.equal(created.json.duplicate,false);assert.equal(created.json.room.state,'live');
  assert.equal(created.json.packageRevision,1,'tilldelningen och spelinställningarna i samma paketversion');
  assert.deepEqual(created.json.published.gameConfig,settings);assert.equal(created.json.published.packageRevision,1);
  assert.deepEqual((await f.store.listPackages('north')).map(row=>row.revision),[1],'en paketversion');
  const pack=await f.store.getCurrentPackage('north');
  assert.ok(pack.tables.includes(created.json.room.id));
  assert.equal(typeof pack.branding.roomGameConfigVersions?.[created.json.room.id],'string','paketet binder spelinställningarna');
  const administration=await f.raw.readDocument('administration');
  assert.notEqual(administration.revision,before);assert.equal(created.json.administrationRevision,administration.revision);
  assert.deepEqual(administration.value.roomGameConfigs??[],[],'inget utkast skrivs');
});

test('vanligt POST efter publicerade spelinställningar förhandlar bolagets paket (produktens väg)', async t => {
  const f=await quickFixture(t);
  assert.equal((await f.post(await f.body('Dragan Blackjack 1',{gameConfig:settings}))).status,200);
  const plain=await f.post(await f.body('Dragan Blackjack 2'));
  assert.equal(plain.status,200,JSON.stringify(plain.json));assert.equal(plain.json.packageRevision,2);assert.equal(plain.json.published,undefined);
  const again=await f.post(await f.body('Dragan Blackjack 3',{gameConfig:{language:'sv',limitPreset:'casual'}}));
  assert.equal(again.status,200,JSON.stringify(again.json));assert.equal(again.json.packageRevision,3);
  assert.deepEqual(again.json.published.gameConfig,{language:'sv',limitPreset:'casual'});
});

test('samma idempotensnyckel: samma spelinställningar är ett omförsök, andra är 409', async t => {
  const f=await quickFixture(t);
  const value=await f.body('Dragan Blackjack 1',{gameConfig:settings});
  const created=await f.post(value);assert.equal(created.status,200);
  const replay=await f.post(value);
  assert.equal(replay.status,200);assert.equal(replay.json.duplicate,true);assert.deepEqual(replay.json.published.gameConfig,settings);
  const before=await f.persisted();
  const changed=await f.post({...value,gameConfig:{language:'sv',limitPreset:'casual'}});
  assert.equal(changed.status,409,JSON.stringify(changed.json));
  assert.deepEqual(await f.persisted(),before,'inget skrevs');
});

test('räcker materialet inte rullas spelbordet tillbaka; ett öppet utseendeutkast följer med till den nya paketversionen', async t => {
  const f=await quickFixture(t);
  assert.equal((await f.post(await f.body('Dragan Blackjack 1',{gameConfig:settings}))).status,200);
  // Fixturen har bara svenskt tal: engelska kan inte publiceras och spelbordet får inte finnas kvar.
  const before=await f.persisted();
  const refused=await f.post(await f.body('Dragan Blackjack 2',{gameConfig:{language:'en',limitPreset:'prive'}}));
  assert.equal(refused.status,422);
  assert.equal(refused.json.code,'studio_room_game_material_unavailable');assert.match(refused.json.materialReason,/^native_material_/);
  assert.deepEqual(await f.persisted(),before,'spelbord, tilldelning och spelinställningar rullades tillbaka');
  assert.equal((await f.raw.readDocument('administration')).value.rooms.length,1);
  await f.store.saveBrandingDraft({operatorId:'north',actor:'partner',audit:{actorId:'actor-partner',accessClass:'partner',requestId:'00000000-0000-4000-8000-0000000000aa'},
    expectedDraftRevision:0,expectedPackageRevision:1,branding:{color:'#112233'}});
  const draft=await f.store.getBrandingDraft('north');
  const created=await f.post(await f.body('Dragan Blackjack 2',{gameConfig:settings}));
  assert.equal(created.status,200,JSON.stringify(created.json));assert.equal(created.json.packageRevision,2);
  const kept=await f.store.getBrandingDraft('north');
  assert.deepEqual([kept.revision,kept.action,kept.basePackageRevision,kept.branding],[draft.revision+1,'draft.save',2,draft.branding],'samma utkast på den nya versionen');
});
