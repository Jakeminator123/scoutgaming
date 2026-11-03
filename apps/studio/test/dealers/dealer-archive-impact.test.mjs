import * as savedGameDocumentContract from '../../../../packages/studio-registry/server/document-contract.mjs';

import test from 'node:test';
import assert from 'node:assert/strict';
import {combinedPool} from '../fixtures/lifecycle-pool.mjs';
import {cloudPresentationFixture} from '../fixtures/cloud-presentation.mjs';
import {addDealer,defaultPresentationLane} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {layerAssetPath} from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import {dealerArchiveCompositionIds,readDealerArchiveImpact,applyDealerArchiveImpact,withoutPresentationLanes} from '../../lib/dealers/dealer-archive-impact.mjs';
import {createStudioRepository} from '../../../../packages/studio-registry/server/document-repository.mjs';
import {createOperatorStore} from '../../../../packages/operators/server/operator-store.mjs';
import {readPackagePresentation,withPackagePresentation,encodePresentationPackage} from '../../../../packages/presentation/server/presentation-package.mjs';
import {EXTENDED_PRESENTATION_FORMAT} from '../../../../packages/presentation/server/presentation-storage.mjs';
import {mergeFrozenDealerPlayback} from '../../../../packages/presentation/contracts/frozen-dealer-playback.mjs';
import {nativeRoomMaterialFixture} from '../../../../test/fixtures/native-room-game-material.mjs';
import {readOperatorLifecycle} from '../../../../packages/operators/server/operator-lifecycle.mjs';
import { createSavedGamePolicy } from '../../../../packages/presentation/server/saved-game-policy.mjs';
import {resolveNativeRoomGameMaterial} from '../../../../packages/presentation/server/native-room-game-material.mjs';
import {changeDealerLifecycle} from '../../lib/dealers/dealer-lifecycle.mjs';
import {fixture as sqlFixture} from '../fixtures/standard-appearance.mjs';
import {createStudioDealerApi} from '../../lib/studio-dealer-api.mjs';
import {createNativePresentationMutationTransaction} from '../../lib/studio-native-runtime.mjs';
import {wrapNativePresentationRepository} from '../../lib/presentation-runtime-readiness.mjs';
import {presentationCapabilitiesForVersion,PRESENTATION_CAPABILITY_VERSION_HEADER} from '../../../../packages/presentation/capability-contract.mjs';
import {roomGameLockKeys} from '../../../../packages/presentation/server/room-game-publication.mjs';
import {createPostgresTableStore} from '../../../../services/game/games/blackjack/table/postgres-store.mjs';

const { validateStudioGameAdministration } = createSavedGamePolicy({ documentContract: savedGameDocumentContract });

test('archive API protects persisted windows, rechecks after preflight and permits an unpinned unpublication',async t=>{
  const f=await sqlFixture(t,'table',{differentDealer:true,neighbour:true}),origin='https://archive.invalid';
  const repository=wrapNativePresentationRepository(f.raw,{env:{CROUPIER_BACKEND_ORIGIN:'https://runtime.invalid'},
    fetchImpl:async(_url,{headers})=>Response.json(presentationCapabilitiesForVersion(Number(headers[PRESENTATION_CAPABILITY_VERSION_HEADER])))});
  const normal=createNativePresentationMutationTransaction({repository,pool:f.pool,scope:f.scope,boDb:{transaction:async work=>work()}});
  let startWindow=false;
  const api=createStudioDealerApi({repository,config:{scope:f.scope,apiBase:'/api/admin',unifiedUi:true,allowedOrigins:[origin],publicHosts:['archive.invalid']},
    authorize:async()=>({user:'synthetic-admin',role:'admin',scope:f.scope}),videoRegistry:async()=>({videos:[]}),
    mutationTransaction:async(work,options)=>{if(startWindow){startWindow=false;
      await f.pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',[f.target.room.id,f.pin]);}
      return normal(work,options);}});
  const post=async(path,body)=>{const response=await api.handle(new Request(origin+'/api/dealers/'+path,{method:'POST',
    headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(body)}));
    return {status:response.status,body:await response.json()};};
  const body={dealerId:'dragan',expectedRevision:(await f.raw.readDocument('project')).revision};
  await f.oldContext();const before=await f.snapshot(),media=await f.raw.listMedia();
  const blocked=await post('archive-check',body);
  assert.equal(blocked.status,409);assert.equal(blocked.body.code,'studio_dealer_published');
  assert.deepEqual(await f.snapshot(),before);assert.deepEqual(await f.raw.listMedia(),media);await f.oldContext();
  await f.pool.query('DELETE FROM croupier_game.shared_table_rooms WHERE room_id=$1',[f.target.room.id]);
  const checked=await post('archive-check',body);assert.equal(checked.status,200,JSON.stringify(checked.body));
  startWindow=true;
  const stale=await post('archive',{...body,archived:true,impactToken:checked.body.impact.token});
  assert.equal(stale.status,409);assert.equal(stale.body.code,'studio_dealer_published');
  assert.deepEqual(await f.snapshot(),before);assert.deepEqual(await f.raw.listMedia(),media);await f.oldContext();
  await f.pool.query('DELETE FROM croupier_game.shared_table_rooms WHERE room_id=$1',[f.target.room.id]);
  // A different dealer/operator's saved window must not veto this archive.
  await f.pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',
    [f.source.room.id,JSON.stringify({roomId:f.source.room.id,configVersion:f.source.published.configVersion})]);
  const unrelated=await f.store.getCurrentPackage('source'),trace=[],connect=f.pool.connect.bind(f.pool);
  f.pool.connect=async()=>{const client=await connect(),query=client.query.bind(client),id=Symbol();
    client.query=async(sql,values=[])=>{trace.push({id,sql,values});return query(sql,values);};return client;};
  // Execute the engine's real lock path read-only and compare its actual SQL
  // key with lifecycle below. PGlite does not prove cross-session contention.
  const table=createPostgresTableStore({pool:f.pool,walletMode:'demo'});
  await table.runLocked({rooms:[f.target.room.id],players:[]},async tx=>assert.equal(await tx.rooms.read(f.target.room.id),null));
  const engineLock=trace.find(row=>row.sql==='SELECT pg_advisory_xact_lock($1::integer,$2::integer)').values;
  const archived=await post('archive',{...body,archived:true,impactToken:checked.body.impact.token});
  assert.equal(archived.status,200,JSON.stringify(archived.body));
  assert.deepEqual(await f.store.getCurrentPackage('source'),unrelated);
  assert.ok((await f.raw.listMedia()).filter(row=>row.classification.dealerId==='dragan').every(row=>row.classification.archived));
  const write=trace.find(row=>row.sql.includes('studio:save-document'));
  assert.ok(write,'archive actually writes the administration/project');
  const locked=trace.filter(row=>row.id===write.id),roomIndex=locked.findIndex(row=>row.sql.includes('studio:material-round-lock')
    &&row.values.slice(2).join(',')===roomGameLockKeys(f.target.room.id).join(','));
  const scopeIndex=locked.findIndex(row=>row.sql==='SELECT pg_advisory_xact_lock($1::integer, $2::integer)');
  const operatorIndex=locked.findIndex(row=>row.sql.includes('operator-store:lock-operator'));
  assert.ok(scopeIndex>=0&&operatorIndex>scopeIndex&&roomIndex>operatorIndex);
  assert.deepEqual(locked[roomIndex].values.slice(2),engineLock);
  assert.ok(locked.findIndex(row=>row.sql.includes('studio:material-round-state')&&row.values[2]===f.target.room.id)>roomIndex);
  assert.ok(locked.indexOf(write)>roomIndex);assert.equal(locked.at(-1).sql,'COMMIT');
});

test('archive protects a removed room even when its frozen dealer differs from the affected draft scene',async t=>{
  const f=await sqlFixture(t,'table'),saved=await f.raw.readDocument('project');
  const project=addDealer(saved.value,'dragan','Dragan'),lane=project.lanes.find(row=>row.id==='target-lane');
  lane.dealers.push('dragan');lane.layers.dealer.allowed.push('dragan');
  const next=await f.raw.saveDocument('project',{value:project,expectedRevision:saved.revision,actor:'fixture'});
  await f.oldContext();const before=await f.snapshot();
  await assert.rejects(readDealerArchiveImpact({repository:f.raw,dealerId:'dragan',expectedRevision:next.revision}),{code:'studio_dealer_published'});
  assert.deepEqual(await f.snapshot(),before);await f.oldContext();
});

test('archive protects historical persistent pins without treating unreferenced history or another company as consumers',async t=>{
  const f=await sqlFixture(t,'table',{differentDealer:true}),original=await f.store.getCurrentPackage('target');
  const source=await f.store.getCurrentPackage('source');
  for(const pack of [original,source])await f.store.publishPackage({actor:'fixture',operatorId:pack.operatorId,
    expectedRevision:pack.revision,lanes:[],games:['blackjack'],tables:[],rooms:[],branding:{}});
  const body={dealerId:'dragan',expectedRevision:(await f.raw.readDocument('project')).revision},input={repository:f.raw,...body};
  const media=await f.raw.listMedia(),activePin=JSON.stringify({...JSON.parse(f.pin),phase:'round',roundId:'fixture-round',
    round:{phase:'decisions',active:0,hands:[{box:0,cards:[]}],dealer:[]}});
  for(const pin of [f.pin,activePin]){
    await f.pool.query('UPDATE croupier_game.shared_table_rooms SET body=$2 WHERE room_id=$1',[f.target.room.id,pin]);
    const before=await f.snapshot();
    await assert.rejects(readDealerArchiveImpact(input),{code:'studio_dealer_published'});
    await assert.rejects(changeDealerLifecycle({repository:f.raw,mutationTransaction:work=>work(),stillAuthorized:async()=>'fixture',
      body:{...body,archived:true,impactToken:'0'.repeat(64)}}),{code:'studio_dealer_published'});
    assert.deepEqual(await f.snapshot(),before);assert.deepEqual(await f.raw.listMedia(),media);
  }
  await f.pool.query('DELETE FROM croupier_game.shared_table_rooms WHERE room_id=$1',[f.target.room.id]);
  // This other company's old package also has no current/lifecycle room, but
  // its real window selects paow and must not prevent archiving dragan.
  await f.pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',
    [f.source.room.id,JSON.stringify({roomId:f.source.room.id,configVersion:f.source.published.configVersion})]);
  // A global game row cannot establish ownership in this scope. Incomplete
  // foreign configs deliberately fail if either scope predicate is omitted.
  for(const key of ['environment','workspaceId']){
    const foreignScope={...f.scope,[key]:f.scope[key]+'-foreign'},roomId='foreign-'+key;
    const foreign=await createOperatorStore({sql:f.pool,scope:foreignScope});
    await foreign.createOperator({actor:'fixture',operatorId:'source',slug:'source',name:'Foreign'});
    await f.pool.query(`INSERT INTO croupier_studio.operator_packages
      (environment_id,workspace_id,operator_id,package_revision,lanes,games,tables,branding,published_at_ms,rooms)
      SELECT $1,$2,operator_id,package_revision,lanes,games,$3,branding,published_at_ms,$4
      FROM croupier_studio.operator_packages WHERE environment_id=$5 AND workspace_id=$6 AND operator_id='source' AND package_revision=$7`,
    [foreignScope.environment,foreignScope.workspaceId,JSON.stringify([roomId]),JSON.stringify(source.rooms.map(room=>({...room,id:roomId}))),
      f.scope.environment,f.scope.workspaceId,source.revision]);
    await f.pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',
      [roomId,JSON.stringify({roomId,configVersion:'outside-scope'})]);
  }
  const plan=await readDealerArchiveImpact(input);
  assert.deepEqual(plan.packageChanges,[]);assert.deepEqual(plan.impact.rooms,[]);
  const repository=wrapNativePresentationRepository(f.raw,{env:{CROUPIER_BACKEND_ORIGIN:'https://runtime.invalid'},
    fetchImpl:async(_url,{headers})=>Response.json(presentationCapabilitiesForVersion(Number(headers[PRESENTATION_CAPABILITY_VERSION_HEADER])))});
  const normal=createNativePresentationMutationTransaction({repository,pool:f.pool,scope:f.scope,boDb:{transaction:async work=>work()}});
  const trace=[],connect=f.pool.connect.bind(f.pool);
  f.pool.connect=async()=>{const client=await connect(),query=client.query.bind(client),id=Symbol();
    client.query=async(sql,values=[])=>{trace.push({id,sql,values});return query(sql,values);};return client;};
  let beforeApply;
  await assert.rejects(changeDealerLifecycle({repository,stillAuthorized:async()=>'fixture',
    mutationTransaction:async(work,options)=>{
      await f.pool.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',[f.target.room.id,activePin]);
      beforeApply=await f.snapshot();return normal(work,options);
    },body:{...body,archived:true,impactToken:plan.impact.token}}),{code:'studio_dealer_published'});
  assert.deepEqual(await f.snapshot(),beforeApply);assert.deepEqual(await f.raw.listMedia(),media);
  const discovery=trace.findLast(row=>row.sql.includes('studio:material-persisted-rooms'));
  const locked=trace.filter(row=>row.id===discovery.id),scopeIndex=locked.findIndex(row=>row.sql==='SELECT pg_advisory_xact_lock($1::integer, $2::integer)');
  const operators=locked.filter(row=>row.sql.includes('operator-store:lock-operator'));
  assert.ok(scopeIndex>=0&&operators.length===2&&operators.every(row=>locked.indexOf(row)>scopeIndex&&locked.indexOf(row)<locked.indexOf(discovery)));
  const roomLocks=locked.filter(row=>row.sql.includes('studio:material-round-lock'));
  assert.deepEqual(roomLocks.map(row=>row.values.slice(2)),[f.target.room.id,f.source.room.id].sort().map(roomGameLockKeys));
  for(const id of [f.target.room.id,f.source.room.id]){
    const lock=roomLocks.find(row=>row.values.slice(2).join(',')===roomGameLockKeys(id).join(','));
    assert.ok(locked.indexOf(lock)>locked.indexOf(discovery));
    assert.ok(locked.findIndex(row=>row.sql.includes('studio:material-round-state')&&row.values[2]===id)>locked.indexOf(lock));
  }
  assert.equal(locked.at(-1).sql,'ROLLBACK');
  await f.pool.query('DELETE FROM croupier_game.shared_table_rooms WHERE room_id=$1',[f.target.room.id]);
  const retained=await f.snapshot();
  await changeDealerLifecycle({repository,mutationTransaction:normal,stillAuthorized:async()=>'fixture',
    body:{...body,archived:true,impactToken:plan.impact.token}});
  const after=await f.snapshot(),owned=(await f.raw.listMedia()).filter(row=>row.classification.dealerId==='dragan');
  assert.equal(owned.length,46);assert.ok(owned.every(row=>row.classification.archived));
  assert.ok(!(await f.raw.readDocument('project')).value.dealers.some(row=>row.id==='dragan'));
  assert.deepEqual(after.packages,retained.packages);assert.deepEqual(after.configs,retained.configs);assert.deepEqual(after.pins,retained.pins);
  assert.deepEqual(await f.store.getPackage('target',original.revision),original);
});

const scope={environment:'dealer-archive-impact',workspaceId:'isolated'};
const lane=(dealerId)=>({...defaultPresentationLane(dealerId),id:dealerId+'-room',label:dealerId+' scene'});
const adapter=dealer=>({schemaVersion:1,id:'room-lane-'+dealer,label:dealer,renderer:'portrait-video',dealer,mediaCollection:dealer+'-presentation'});
const room=dealer=>({schemaVersion:2,id:dealer+'-table',name:dealer+' table',operatorId:'north',presentationLaneId:dealer+'-room',gameLaneId:'room-lane-'+dealer,state:'live'});
async function fixture({labelCollision=false,measuredBank=false,illustration=null}={}){
  const pool=combinedPool(scope,{extendedPresentationReady:measuredBank}),repository=createStudioRepository({pool,scope});
  const keptDealer=measuredBank?'dragan':'linnea';
  const cloud=cloudPresentationFixture({lanes:[lane('paow'),{...lane(keptDealer),...(labelCollision?{label:'paow'}:{}),...(illustration?{illustration:illustration.id}:{})}],...(illustration?{assets:[illustration]}:{})});
  if(measuredBank){
    const bank=nativeRoomMaterialFixture({capture:false,allSpeechSlots:true});
    cloud.project.lines=[...cloud.project.lines.filter(row=>row.dealerId!==keptDealer),...bank.project.lines];
    const registeredDealers=cloud.presentation.registeredDealers.map(row=>row.id===keptDealer?bank.presentation.registeredDealers[0]:row);
    const playback=mergeFrozenDealerPlayback(cloud.presentation,bank.presentation,{registeredDealers,preservedDealerIds:['paow']});
    cloud.presentation={...cloud.presentation,registeredDealers,playback};
    cloud.mediaRows=[...cloud.mediaRows.filter(row=>row.classification.dealerId!==keptDealer),...bank.records.map(row=>({...row,revision:'fixture-media-1'}))];
  }
  const project=await repository.initializeDocument('project',{value:cloud.project,actor:'fixture'});
  await repository.initializeDocument('administration',{value:{rooms:[],gameLanes:[adapter('paow'),adapter(keptDealer)],gameLane:'room-lane-paow'},actor:'fixture'});
  for(const {revision,...record} of cloud.mediaRows)pool.setMedia(record,revision);
  const stored=work=>repository.transaction(()=>repository.withTransactionClient(async client=>work(await createOperatorStore({sql:client,scope,transaction:fn=>repository.withTransactionClient(fn)}))));
  await stored(store=>store.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:null,lanes:['paow-room',keptDealer+'-room'],games:['blackjack'],tables:['paow-table',keptDealer+'-table'],rooms:[room('paow'),room(keptDealer)],branding:withPackagePresentation({dealer:'paow',roomOverrides:{'paow-table':{dealer:'paow'},[keptDealer+'-table']:{dealer:keptDealer}}},cloud.presentation,{allowExtended:measuredBank})}));
  const unrelated=withoutPresentationLanes(cloud.presentation,['paow-room']);
  await stored(store=>store.publishPackage({actor:'fixture',operatorId:'other',expectedRevision:null,lanes:[keptDealer+'-room'],games:['blackjack'],tables:[],branding:withPackagePresentation(labelCollision?{label:'paow'}:{},unrelated,{allowExtended:measuredBank})}));
  const input={repository,dealerId:'paow',expectedRevision:project.revision};
  return {pool,repository,cloud,project,stored,input,read:()=>readDealerArchiveImpact(input),pack:id=>stored(store=>store.getCurrentPackage(id))};
}

test('impact is a read-only current-state plan, with one token covering all affected domains',async()=>{
  const f=await fixture(),before=f.pool.snapshot(),plan=await f.read();
  assert.deepEqual(f.pool.snapshot(),before);
  assert.match(plan.impact.token,/^[a-f0-9]{64}$/);
  assert.deepEqual(plan.impact.compositions,[{id:'paow-room',label:'paow scene'}]);
  assert.deepEqual(plan.impact.rooms,[{id:'paow-table',name:'paow table',operatorId:'north'}]);
  assert.deepEqual(plan.impact.operators,[{id:'north',name:'North'}]);
  assert.equal(plan.impact.mediaCount,1);
  assert.equal((await f.read()).impact.token,plan.impact.token);
});

test('archive detaches active rooms and only affected publication, without changing immutable history or choosing a new default',async()=>{
  const f=await fixture(),plan=await f.read(),before=f.pool.snapshot(),other=await f.pack('other');
  await applyDealerArchiveImpact({...f.input,impactToken:plan.impact.token,actor:'Admin'});
  const admin=(await f.repository.readDocument('administration')).value,pack=await f.pack('north');
  assert.deepEqual(admin.rooms,[room('linnea')]);
  assert.deepEqual(admin.gameLanes,[adapter('linnea')]);assert.equal(admin.gameLane,null);
  assert.deepEqual(pack.lanes,['linnea-room']);assert.deepEqual(pack.tables,['linnea-table']);
  const retained=readPackagePresentation(pack);
  assert.deepEqual(retained.registeredDealers,f.cloud.presentation.registeredDealers.filter(row=>row.id==='linnea'));
  assert.deepEqual(retained.playback.media,f.cloud.presentation.playback.media.filter(row=>row.classification.dealerId==='linnea'));
  assert.equal(pack.branding.dealer,undefined);
  assert.equal(pack.branding.roomOverrides['paow-table'],undefined);
  assert.deepEqual(pack.branding.roomOverrides['linnea-table'],{dealer:'linnea'});
  assert.equal(readOperatorLifecycle(pack.branding).rooms[0].room.id,'paow-table');
  assert.deepEqual((await f.pack('other')),other);
  assert.deepEqual(f.pool.snapshot().packages.slice(0,2),before.packages);
});

test('archiving a dealer keeps the surviving environment miljöbild in the published package',async()=>{
  const illustration={schemaVersion:1,id:'00000000-0000-4000-8000-0000000000b1',role:'illustration',label:'linnea scene · miljöbild v1',sha256:'b'.repeat(64),size:4096,contentType:'image/webp',width:1920,height:1080};
  illustration.pathname=layerAssetPath(illustration);
  const f=await fixture({illustration});
  assert.deepEqual(f.cloud.presentation.assets.map(row=>row.id),[illustration.id],'the frozen package carries the miljöbild');
  const plan=await f.read();
  await applyDealerArchiveImpact({...f.input,impactToken:plan.impact.token,actor:'Admin'});
  const retained=readPackagePresentation(await f.pack('north'));
  assert.deepEqual(retained.lanes.map(row=>[row.id,row.illustration]),[['linnea-room',illustration.id]]);
  assert.deepEqual(retained.assets,f.cloud.presentation.assets);
});

test('ordinary dealer archive and restore preserve another room imported bank without reopening retired rooms',async()=>{
  const f=await fixture({measuredBank:true}),keptRoom=room('dragan');
  await f.stored(async store=>{
    const pack=await store.getCurrentPackage('north'),material=resolveNativeRoomGameMaterial({package:pack,room:keptRoom,language:'sv'});
    material.revision='imported-verified-lifecycle-fixture';
    await store.publishRoomGameConfig({actor:'fixture',operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,branding:pack.branding},
      {roomId:keptRoom.id,gameConfig:{language:'sv',limitPreset:'prive'},material});
  });
  const before=f.pool.snapshot(),old=before.roomConfigs[0].body,plan=await f.read();
  await changeDealerLifecycle({repository:f.repository,mutationTransaction:work=>work(),stillAuthorized:async()=>'Admin',
    body:{dealerId:'paow',archived:true,expectedRevision:f.project.revision,impactToken:plan.impact.token}});
  const after=f.pool.snapshot(),pack=await f.pack('north'),project=await f.repository.readDocument('project');
  assert.deepEqual(pack.tables,['dragan-table']);assert.deepEqual(Object.keys(pack.branding.roomGameConfigVersions),['dragan-table']);
  assert.deepEqual(after.roomConfigs[0].body,old);assert.equal(after.roomConfigs.length,1);
  const next=after.roomConfigs.find(row=>row.version===pack.branding.roomGameConfigVersions['dragan-table']).body;
  assert.equal(next.configVersion,old.configVersion);assert.equal(next.packageRevision,old.packageRevision);assert.deepEqual(next.material,old.material);
  assert.ok(project.value.dealerTrash.some(entry=>entry.dealer.id==='paow'));
  assert.ok([...after.media.values()].filter(row=>row.record.classification.dealerId==='paow').every(row=>row.record.classification.archived===true));
  await changeDealerLifecycle({repository:f.repository,mutationTransaction:work=>work(),stillAuthorized:async()=>'Admin',
    body:{dealerId:'paow',archived:false,expectedRevision:project.revision}});
  const restored=f.pool.snapshot();assert.deepEqual(restored.roomConfigs,after.roomConfigs);assert.deepEqual(restored.roomConfigHeads,after.roomConfigHeads);
  assert.deepEqual(await f.pack('north'),pack);assert.deepEqual((await f.repository.readDocument('administration')).value.rooms,[keptRoom]);
});

test('dealer archive preserves another dealer large measured v2 bank and rolls back without optional020',async()=>{
  const f=await fixture({measuredBank:true}),original=await f.pack('north'),other=await f.pack('other');
  const retained=withoutPresentationLanes(readPackagePresentation(original),['paow-room']);
  assert.equal(original.branding._scoutPresentation.format,EXTENDED_PRESENTATION_FORMAT);
  assert.throws(()=>encodePresentationPackage(retained),error=>error.statusCode===413,'the retained dealer still needs v2');
  const before=f.pool.snapshot(),plan=await f.read();
  assert.deepEqual(f.pool.snapshot(),before);assert.deepEqual(plan.packageChanges.map(row=>row.operatorId),['north']);
  const input={...f.input,impactToken:plan.impact.token,actor:'Admin'};
  f.pool.setExtendedPresentationReady(false);
  await assert.rejects(applyDealerArchiveImpact(input),error=>error.statusCode===503);
  assert.deepEqual(f.pool.snapshot(),before,'missing storage readiness cannot partially archive rooms or publish');
  f.pool.setExtendedPresentationReady(true);f.pool.fail('audit-write');
  await assert.rejects(applyDealerArchiveImpact(input));assert.deepEqual(f.pool.snapshot(),before);
  await applyDealerArchiveImpact(input);
  const pack=await f.pack('north');
  assert.equal(pack.branding._scoutPresentation.format,EXTENDED_PRESENTATION_FORMAT);
  assert.deepEqual(readPackagePresentation(pack),retained,'every retained measurement, approval and selection is unchanged');
  assert.deepEqual(pack.lanes,['dragan-room']);assert.deepEqual(pack.tables,['dragan-table']);
  assert.deepEqual((await f.repository.readDocument('administration')).value.rooms,[room('dragan')]);
  assert.deepEqual(await f.pack('other'),other);assert.deepEqual(f.pool.snapshot().packages.slice(0,2),before.packages);
  assert.equal(readOperatorLifecycle(pack.branding).rooms[0].room.id,'paow-table');
});

test('archive removes only wholly assigned legacy tiers from modern or empty room administration',async()=>{
  for(const {name,rooms,tiers,removed} of [
    {name:'modern rooms',rooms:[room('linnea')],tiers:{classic:'astrid',high:'astrid',vip:'astrid'},removed:true},
    {name:'empty rooms',rooms:[],tiers:{classic:'astrid',high:'astrid',vip:'astrid'},removed:true},
    {name:'mixed tiers',rooms:[room('linnea')],tiers:{classic:'astrid',high:'mei',vip:'astrid'},removed:false},
  ]){
    const pool=combinedPool(scope),repository=createStudioRepository({pool,scope});
    const cloud=cloudPresentationFixture({lanes:[lane('astrid'),lane('linnea')]});
    const project=await repository.initializeDocument('project',{value:cloud.project,actor:'fixture'});
    for(const {revision,...record} of cloud.mediaRows)pool.setMedia(record,revision);
    const original={rooms,tiers,gameLanes:[adapter('linnea')],gameLane:'room-lane-linnea',
      pitboss:{payout10x:true,streak5:false,randomWalkMin:30},tournaments:[],voiceReview:{astrid:{}}};
    validateStudioGameAdministration(original);
    const {rooms:_projectedRooms,...storedAdministration}=original;
    const saved=await repository.initializeDocument('administration',{value:storedAdministration,actor:'fixture'});
    if(rooms.length)await repository.transaction(()=>repository.withTransactionClient(async client=>{
      const store=await createOperatorStore({sql:client,scope,transaction:work=>repository.withTransactionClient(work)});
      await store.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:null,lanes:['linnea-room'],games:['blackjack'],tables:rooms.map(row=>row.id),rooms,branding:withPackagePresentation({},withoutPresentationLanes(cloud.presentation,['astrid-room']))});
    }));
    const input={repository,dealerId:'astrid',expectedRevision:project.revision};
    const before=pool.snapshot(),plan=await readDealerArchiveImpact(input),expected=structuredClone(original);
    if(removed)delete expected.tiers;
    assert.deepEqual(pool.snapshot(),before,name);
    assert.deepEqual(validateStudioGameAdministration(plan.administration),expected,name);
    assert.deepEqual(plan.packageChanges,[],name);
    assert.deepEqual(plan.impact.rooms,[],name);
    await applyDealerArchiveImpact({...input,impactToken:plan.impact.token,actor:'Admin'});
    const after=await repository.readDocument('administration');
    assert.deepEqual(after.value,expected,name);
    assert.equal(after.revision!==saved.revision,removed,name);
    assert.deepEqual(pool.snapshot().packages,before.packages,name);
    const history=pool.snapshot().history.filter(row=>row[2]==='administration');
    assert.equal(history.length,removed?1:0,name);
    if(removed)assert.deepEqual(JSON.parse(history[0][4]),storedAdministration,name);
  }
});

test('stale admin, package or media revision rejects the entire confirmation without partial writes',async()=>{
  for(const domain of ['administration','package','media']){
    const f=await fixture(),plan=await f.read();
    if(domain==='administration'){
      const doc=await f.repository.readDocument('administration');
      await f.repository.saveDocument('administration',{value:doc.value,expectedRevision:doc.revision,actor:'Other'});
    }else if(domain==='package'){
      const pack=await f.pack('north');await f.stored(store=>store.publishPackage({actor:'Other',operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,branding:pack.branding}));
    }else {const {revision,...record}=f.cloud.mediaRows[0];f.pool.setMedia(record,'media-changed');}
    const before=f.pool.snapshot();
    await assert.rejects(applyDealerArchiveImpact({...f.input,impactToken:plan.impact.token,actor:'Admin'}),{code:'studio_conflict'});
    assert.deepEqual(f.pool.snapshot(),before,domain);
  }
});

test('package and audit failures roll back administration and publication together',async()=>{
  for(const marker of ['publish-package','audit-write']){
    const f=await fixture(),plan=await f.read(),before=f.pool.snapshot();f.pool.fail(marker);
    await assert.rejects(applyDealerArchiveImpact({...f.input,impactToken:plan.impact.token,actor:'Admin'}));
    assert.deepEqual(f.pool.snapshot(),before);
  }
});

test('removing a final frozen scene leaves an empty unpublished package and an archived room',async()=>{
  const f=await fixture(),current=await f.pack('north');
  await f.stored(store=>store.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:current.revision,lanes:['paow-room'],games:['blackjack'],tables:['paow-table'],branding:withPackagePresentation({},withoutPresentationLanes(f.cloud.presentation,['linnea-room']))}));
  const plan=await f.read();await applyDealerArchiveImpact({...f.input,impactToken:plan.impact.token,actor:'Admin'});
  const pack=await f.pack('north');assert.deepEqual(pack.lanes,[]);assert.deepEqual(pack.tables,[]);assert.equal(readPackagePresentation(pack),null);
  assert.equal(readOperatorLifecycle(pack.branding).rooms[0].room.id,'paow-table');
});

test('historical publication does not block a new archive plan',async()=>{
  const f=await fixture(),plan=await f.read();await applyDealerArchiveImpact({...f.input,impactToken:plan.impact.token,actor:'Admin'});
  const again=await f.read();assert.deepEqual(again.packageChanges,[]);assert.deepEqual(again.impact.rooms,[]);
  assert.ok(f.pool.snapshot().packages.some(row=>JSON.parse(row.lanes).includes('paow-room')));
});

test('two confirmations have one winner, and stale impact cannot replay writes',async()=>{
  const f=await fixture(),plan=await f.read(),input={...f.input,impactToken:plan.impact.token,actor:'Admin'};
  const results=await Promise.allSettled([applyDealerArchiveImpact(input),applyDealerArchiveImpact(input)]);
  assert.equal(results.filter(row=>row.status==='fulfilled').length,1);
  assert.equal(results.find(row=>row.status==='rejected').reason.code,'studio_conflict');
  assert.equal((await f.pack('north')).revision,2);
});

test('impact also names a frozen scene whose draft was already removed',async()=>{
  const f=await fixture();
  const project=structuredClone(f.project.value);project.lanes=project.lanes.filter(lane=>lane.id!=='paow-room');
  const saved=await f.repository.saveDocument('project',{value:project,expectedRevision:f.project.revision,actor:'Admin'});
  const plan=await readDealerArchiveImpact({...f.input,expectedRevision:saved.revision});
  assert.deepEqual(plan.impact.compositions,[{id:'paow-room',label:'paow scene'}]);
  assert.equal(plan.impact.rooms.length,1);
});


test('dealer references are structural, even when IDs and labels equal another dealer or media ID',()=>{
  const own={...lane('paow'),id:'linnea',label:'linnea'};
  const textOnly={...lane('linnea'),id:'paow',label:'owned-video'};
  const mediaUse={...lane('linnea'),id:'shared-idle',idle:{variants:['owned-video']}};
  const records=[{id:'owned-video',classification:{dealerId:'paow'}}];
  assert.deepEqual(dealerArchiveCompositionIds({lanes:[own,textOnly,mediaUse]},'paow',records),['linnea','shared-idle']);
  assert.deepEqual(dealerArchiveCompositionIds({lanes:[own]},'linnea',records),[]);
});

test('archiving preserves unrelated frozen scenes and branding whose labels equal the dealer ID',async()=>{
  const f=await fixture({labelCollision:true}),other=await f.pack('other');
  const plan=await f.read();
  assert.deepEqual(plan.impact.compositions.map(row=>row.id),['paow-room']);
  assert.deepEqual(plan.impact.operators.map(row=>row.id),['north']);
  await applyDealerArchiveImpact({...f.input,impactToken:plan.impact.token,actor:'Admin'});
  assert.deepEqual(await f.pack('other'),other);
  const kept=readPackagePresentation(await f.pack('north'));
  assert.equal(kept.lanes[0].label,'paow');
  assert.equal(kept.lanes[0].id,'linnea-room');
});
