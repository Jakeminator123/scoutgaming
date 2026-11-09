import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createSharedRoomAccess,ROOM_CONFIG_MISSING} from '../../services/game/shared-room/shared-room-access.mjs';
import {createSharedRoomChannel} from '../../services/game/shared-room/shared-room-channel.mjs';
import {playerAuth} from '../../services/game/storage/async-player-auth.mjs';
import {createStudioRepository} from '../../packages/studio-registry/server/document-repository.mjs';
import {defaultPresentationLane} from '../../packages/presentation/contracts/studio-model.mjs';
import {withPackagePresentation} from '../../packages/presentation/server/presentation-package.mjs';
import {canonicalStudioJson,validateDocumentValue} from '../../packages/studio-registry/server/document-contract.mjs';
import {ROOM_LIMIT_PRESETS,ROOM_GAME_TIMERS} from '../../packages/presentation/contracts/room-game-config.mjs';
import {cloudPresentationFixture} from '../../apps/admin/test/fixtures/cloud-presentation.mjs';
import {nativeRoomMaterialFixture,nativeRoomMaterialChoicesFixture,measuredFixtureRecord,capturePackagePresentation} from '../fixtures/native-room-game-material.mjs';
import {resolveNativeRoomGameMaterial} from '../../packages/presentation/server/native-room-game-material.mjs';
import {createActiveRoomPresentationContext,roomSpeechPresentation} from '../../services/game/shared-room/shared-room-presentation-context.mjs';
import {defaultCompositionSettings} from '../../packages/presentation/contracts/composition-settings.mjs';
import {layerAssetPath} from '../../packages/presentation/contracts/presentation-layers.mjs';
import {changeMaterialTrash} from '../../apps/admin/lib/material-trash.mjs';
import {replacePresentationMaterial,replaceMaterialBranding} from '../../apps/admin/lib/material-replacement.mjs';
import {withoutPresentationLanes} from '../../packages/presentation/contracts/retained-presentation.mjs';
import {lifecycleProject} from '../../apps/admin/lib/dealers/dealer-lifecycle.mjs';

const scope={environment:'room-access-test',workspaceId:'isolated'},clone=structuredClone;
const token='a'.repeat(64),sessionId='player-'+createHash('sha256').update(token).digest('hex');
const denied={code:'studio_forbidden',statusCode:403};
const request=(cookie=`player_session=${token}`,options={})=>new Request('https://engine.invalid/shared-room/room-a',{headers:{origin:'https://ui.invalid',cookie},...options});
function fixture({realAuth=false}={}) {
  let now=1000,active=false,clientCount=0,releases=0,failAt=null,afterQuery=null;
  const cloud=cloudPresentationFixture({lanes:[defaultPresentationLane('linnea')]}),trace=[];
  const room=id=>({schemaVersion:2,id,name:id,operatorId:'north',presentationLaneId:'mobile-phone',gameLaneId:'room-lane',state:'live'});
  const rooms=[room('room-a'),room('room-b')],version=id=>`room-config-00000000-0000-4000-8000-${id==='room-a'?'1':'2'}00000000000`;
  const administration=validateDocumentValue('administration',{rooms,gameLane:'room-lane',gameLanes:[{schemaVersion:1,id:'room-lane',label:'Room',renderer:'portrait-video',dealer:'linnea',mediaCollection:'linnea-presentation'}]},'admin-1');
  const material={revision:'material-fixture-1',dealerId:'linnea',language:'sv',leadMs:1200,cardMs:880,media:cloud.mediaRows.map(({id,sha256})=>({id,sha256}))};
  const preset=ROOM_LIMIT_PRESETS.prive,configs={};
  for(const room of rooms)configs[room.id]={configVersion:version(room.id),roomId:room.id,operatorId:'north',packageRevision:1,presentationLaneId:room.presentationLaneId,
    presentationHash:createHash('sha256').update(canonicalStudioJson(cloud.presentation)).digest('hex'),language:'sv',limitPreset:'prive',...ROOM_GAME_TIMERS,
    limits:{min:preset.min,max:preset.max,sideMax:preset.sideMax},chips:[...preset.chips],refill:preset.refill,leadMs:material.leadMs,cardMs:material.cardMs,material:clone(material)};
  const pack={environment_id:scope.environment,workspace_id:scope.workspaceId,operator_id:'north',package_revision:1,lanes:'["mobile-phone"]',games:'["blackjack"]',tables:'["room-a","room-b"]',
    rooms,branding:withPackagePresentation({roomGameConfigVersions:Object.fromEntries(rooms.map(room=>[room.id,version(room.id)]))},cloud.presentation),published_at_ms:1};
  const state={administration,pack,project:clone(cloud.project),media:cloud.mediaRows.map(({revision,...row})=>row),packageHistory:[],configHistory:[],operator:{environment_id:scope.environment,workspace_id:scope.workspaceId,operator_id:'north',slug:'north',name:'North',status:'active',created_at_ms:1},configs,
    heads:Object.fromEntries(rooms.map(room=>[room.id,version(room.id)])),session:{actorId:'player-a',sessionId,expiresAt:999999,partnerKeyId:null}};
  const pool={async connect(){assert.equal(active,false);clientCount++;trace.push('connect');return {async query(sql,values){
    const marker=/\/\* ([^ ]+) \*\//.exec(sql)?.[1];trace.push(marker??sql);
    if(sql==='BEGIN'){active=true;return {rows:[]};}
    if(sql==='COMMIT'||sql==='ROLLBACK'){assert.ok(active);active=false;return {command:sql,rows:[]};}
    assert.ok(active,'same active scoped SQL transaction');
    if(sql.startsWith('SET LOCAL ')||sql.startsWith('SELECT pg_advisory_xact_lock'))return {rows:[]};
    assert.deepEqual(values.slice(0,2),[scope.environment,scope.workspaceId]);
    if(failAt===marker)throw new Error('injected SQL infrastructure failure');
    let rows;
    if(marker==='studio:read-document')rows=[{kind:values[2],revision:values[2]==='project'?state.project.revision:'admin-1',value:values[2]==='project'?state.project:state.administration,updated_at:'2026-10-22T00:00:00.000Z'}];
    else if(marker==='studio:current-package-rooms')rows=state.pack?[state.pack]:[];
    else if(marker==='operator-store:operator-by-id')rows=values[2]===state.operator.operator_id?[state.operator]:[];
    else if(marker==='operator-store:current-package')rows=state.pack?[{...state.pack,rooms:state.pack.rooms===null?null:canonicalStudioJson(state.pack.rooms),branding:canonicalStudioJson(state.pack.branding)}]:[];
    else if(marker==='operator-store:package-by-revision')rows=[state.pack,...state.packageHistory].filter(row=>row?.operator_id===values[2]&&row.package_revision===values[3]).map(row=>({...row,rooms:row.rooms===null?null:canonicalStudioJson(row.rooms),branding:canonicalStudioJson(row.branding)}));
    else if(marker==='shared-room-access:config'){const id=values[2];rows=state.heads[id]?[{version:state.heads[id],body:clone(state.configs[id])}]:[];}
    else if(marker==='shared-room-access:active-config')rows=[...Object.values(state.configs),...state.configHistory].filter(row=>row.roomId===values[2]&&row.configVersion===values[3]).map(body=>({body}));
    else if(marker==='shared-room-access:active-media')rows=state.media.filter(row=>values[2].includes(row.id)).map(record=>({id:record.id,record}));
    else assert.fail('Unexpected read or write: '+sql);
    afterQuery?.(marker);return {rows:clone(rows)};
  },release(){assert.equal(active,false);releases++;trace.push('release');}};}};
  let authFailure=null,authAfter=null;
  const auth={async binding(req){trace.push('auth:binding');assert.equal(req.headers.cookie,`player_session=${token}`);if(authFailure)throw authFailure;authAfter?.();return clone(state.session);},
    async bindingById(id){trace.push('auth:revalidate');assert.equal(typeof id,'string');if(authFailure)throw authFailure;return id===sessionId?clone(state.session):null;}};
  if(realAuth) {
    const db={prepare(sql){return {async get(...args){trace.push('auth:sql');
      if(sql.includes('FROM player_sessions'))return state.session&&args[0]===sessionId.slice(7)?{player_id:state.session.actorId,source_stamp:null,display_name:null,expires:state.session.expiresAt}:undefined;
      if(sql==="SELECT status,to_jsonb(p)->>'operator_id' AS operator_id FROM players p WHERE id=?")return {status:'active',operator_id:null};
      assert.fail('Unexpected auth query: '+sql);
    }};}};
    Object.assign(auth,playerAuth(db,()=>assert.fail('read-only auth cannot create players')));
    state.session.expiresAt=Date.now()+60000;now=Date.now();
  }
  const repository=createStudioRepository({pool,scope}),commandAuth={async bindingById(id){assert.ok(active,'locked context stays on scoped SQL client');return auth.bindingById(id);}},
    access=createSharedRoomAccess({auth,commandAuth,repository,scope,now:()=>now});
  return {access,auth,repository,state,trace,read:(roomId='room-a',req=request())=>access.authorize(req,{roomId}),setNow:value=>{now=value;},
    fail:marker=>{failAt=marker;},after:fn=>{afterQuery=fn;},authFail:error=>{authFailure=error;},authAfter:fn=>{authAfter=fn;},
    readLocked:(binding,configVersion)=>repository.transaction(()=>access.readPresentationContextLocked(binding,{configVersion})),
    assertReleased(){assert.equal(active,false);assert.equal(clientCount,releases);}};
}

test('a package is decoded once across reads, while authority is read again each time',async()=>{
  const h=fixture(),version=h.state.configs['room-a'].configVersion;
  const read=()=>h.repository.sharedTransaction(()=>h.access.readPlanPresentationContextLocked({roomId:'room-a',operatorId:'north',configVersion:version}),{serialize:true});
  const first=await read(),before=h.trace.length,second=await read();
  assert.equal(second.saved.presentation,first.saved.presentation,'the same bytes give the same decoded object');
  assert.ok(Object.isFrozen(first.saved.presentation),'and no reader can change it');
  assert.ok(h.trace.length>before,'the second read still goes to the database');
  h.state.session=null;await assert.rejects(h.read(),denied);
});

test('internal plan reader uses the existing scoped client without a player binding and refuses wrong authority',async()=>{
  const h=fixture(),version=h.state.configs['room-a'].configVersion;
  const args={roomId:'room-a',operatorId:'north',configVersion:version};
  await assert.rejects(h.access.readPlanPresentationContextLocked(args),{code:'studio_invalid_transaction'});
  h.state.session=null;h.authFail(Error('plan reader must not invent a player session'));
  const read=value=>h.repository.sharedTransaction(()=>h.access.readPlanPresentationContextLocked({...args,...value}),{serialize:true});
  const current=await read();assert.equal(current.config.configVersion,version);assert.equal(current.saved.operator.id,'north');
  assert.ok(Array.isArray(current.availability.media));assert.equal(h.trace.filter(row=>row==='connect').length,1);
  h.assertReleased();
  for(const patch of [{operatorId:'other-company'},{roomId:'unpublished-room'},
    {configVersion:'room-config-11111111-1111-4111-8111-111111111111'},{configVersion:null}]) {
    await assert.rejects(read(patch),denied);h.assertReleased();
  }
  h.state.media=[];
  const removed=await read();assert.equal(removed.availability.dealerAvailable,false);assert.deepEqual(removed.availability.media,[]);
  h.state.operator.status='suspended';await assert.rejects(read(),denied);h.assertReleased();
});

function nativeFixture({choices=false,branding={}}={}) {
  const h=fixture(),native=choices?nativeRoomMaterialChoicesFixture():nativeRoomMaterialFixture();
  h.state.project=clone(native.project);h.state.media=clone(native.records);
  h.state.administration.gameLanes[0].dealer='dragan';
  h.state.administration.gameLanes[0].mediaCollection='dragan-presentation';
  const recapture=()=>{
    h.state.pack.branding=capturePackagePresentation({...h.state.pack.branding,...branding},native.presentation,{allowExtended:true});
    for(const config of Object.values(h.state.configs))config.presentationHash=createHash('sha256').update(canonicalStudioJson(native.presentation)).digest('hex');
  };
  recapture();
  for(const room of h.state.pack.rooms){
    const material=resolveNativeRoomGameMaterial({room,language:'sv',package:{operatorId:'north',revision:1,
      tables:['room-a','room-b'],games:['blackjack'],lanes:['mobile-phone'],branding:h.state.pack.branding}},{version:2});
    Object.assign(h.state.configs[room.id],{material,leadMs:material.leadMs,cardMs:material.cardMs});
  }
  return {...h,native,recapture};
}

function activeHistoryFixture() {
  const h=nativeFixture({choices:true,branding:{roomOverrides:{'room-a':{color:'#112233'}}}});
  const assets=[1,2].map(n=>({schemaVersion:1,id:`f0000000-0000-4000-8000-00000000000${n}`,role:'background',label:'Fixture background '+n,
    sha256:String(n).repeat(64),size:128,contentType:'image/png',width:1920,height:1080}));
  for(const asset of assets)asset.pathname=layerAssetPath(asset);
  const lane=h.native.presentation.lanes[0];
  lane.layers.background={enabled:true,mode:'image',default:assets[0].id,allowed:assets.map(row=>row.id)};
  lane.composition=defaultCompositionSettings();
  h.native.presentation.assets=clone(assets);h.state.project.layerAssets=clone(assets);h.state.project.lanes=[clone(lane)];h.recapture();
  const rebind=()=>{
    for(const room of h.state.pack.rooms) {
      const config=h.state.configs[room.id],material=resolveNativeRoomGameMaterial({room,language:config.language,
        package:{operatorId:'north',revision:h.state.pack.package_revision,tables:['room-a','room-b'],games:['blackjack'],lanes:['mobile-phone'],branding:h.state.pack.branding}},{version:2});
      Object.assign(config,{material,leadMs:material.leadMs,cardMs:material.cardMs,
        presentationHash:createHash('sha256').update(canonicalStudioJson(h.native.presentation)).digest('hex')});
    }
  };
  rebind();
  const original=clone(h.state.configs['room-a']),oldPresentation=clone(h.native.presentation);
  h.state.packageHistory.push(clone(h.state.pack));h.state.configHistory.push(...clone(Object.values(h.state.configs)));
  h.state.pack.package_revision=2;lane.composition.mobile.dealer.scale=1.2;lane.layers.background.default=assets[1].id;
  for(const [index,room] of h.state.pack.rooms.entries()) {
    const version=`room-config-00000000-0000-4000-8000-${index+3}00000000000`;
    Object.assign(h.state.configs[room.id],{configVersion:version,packageRevision:2});
    h.state.heads[room.id]=version;h.state.pack.branding.roomGameConfigVersions[room.id]=version;
  }
  h.state.pack.branding=capturePackagePresentation({...h.state.pack.branding,roomOverrides:{'room-a':{dealer:'paow',color:'#445566',background:assets[1].id}}},h.native.presentation,{allowExtended:true});
  rebind();
  return {...h,original,oldPresentation,assets,rebind};
}

test('active room context reads its exact old package, dealer, branding and geometry while unopened/next reads current head',async()=>{
  const h=activeHistoryFixture(),binding=await h.read(),snapshot=clone(h.state);
  const old=await h.readLocked(binding,h.original.configVersion);
  assert.equal(old.context.packageRevision,1);assert.equal(old.context.dealerId,'dragan');assert.deepEqual(old.config,h.original);
  const view=createActiveRoomPresentationContext({...old,privateMedia:()=>assert.fail('metadata must not fetch media')});
  const selection=await view.selection(),configuration=await view.configuration(old.context);
  assert.equal(selection.branding.color,'#112233');assert.equal(selection.dealer,'dragan');
  assert.deepEqual(selection.composition.settings,h.oldPresentation.lanes[0].composition);
  assert.equal(selection.composition.background.default,h.assets[0].id);
  assert.ok(selection.composition.assets.every(row=>row.src.startsWith('/api/presentation/room-layers/north/room-a/1/')));
  assert.equal(configuration.packageRevision,1);assert.equal(configuration.dealer.id,'dragan');
  assert.ok(configuration.inventory.videos.every(row=>row.src.startsWith('/api/presentation/room-video/north/room-a/1/dragan/')));
  const current=await h.readLocked(binding,null),next=await h.readLocked(binding,h.state.heads['room-a']);
  assert.equal(current.context.packageRevision,2);assert.equal(current.context.dealerId,'paow');assert.deepEqual(next,current);
  const newView=createActiveRoomPresentationContext({...current,privateMedia:()=>assert.fail('metadata must not fetch media')});
  assert.equal((await newView.selection()).branding.color,'#445566');
  assert.deepEqual(h.state,snapshot,'all active and historical reads are immutable');h.assertReleased();
});

test('material replacement keeps old locked layer bytes accessible until separate archival, without granting trash access',async()=>{
 const h=activeHistoryFixture(),binding=await h.read(),before=await h.readLocked(binding,h.original.configVersion),history=clone(h.state.packageHistory);
 h.state.project=changeMaterialTrash(h.state.project,{id:h.assets[0].id,archived:true,replacementId:h.assets[1].id});
 h.native.presentation=replacePresentationMaterial(h.native.presentation,h.assets[0],h.assets[1]);
 h.state.pack.branding=capturePackagePresentation(replaceMaterialBranding(h.state.pack.branding,h.assets[0],h.assets[1]),h.native.presentation,{allowExtended:true});h.rebind();
 const after=await h.readLocked(binding,h.original.configVersion);
 assert.deepEqual(after.config,before.config);assert.deepEqual(h.state.packageHistory,history);
 const served=[],view=createActiveRoomPresentationContext({...after,privateMedia:async record=>{
  served.push(record);return new Response('original bytes',{headers:{etag:'"sha256-'+record.sha256+'"'}});
 }});
 const selected=await view.selection();assert.equal(selected.composition.background.default,h.assets[0].id);
 const response=await view.layerResponse(new Request('https://engine.invalid/api/presentation/room-layers/north/room-a/1/'+h.assets[0].id));
 assert.equal(response.status,200);assert.equal(await response.text(),'original bytes');assert.equal(served[0].pathname,h.assets[0].pathname);assert.equal(served[0].sha256,h.assets[0].sha256);
 const current=await h.readLocked(binding,null),currentView=createActiveRoomPresentationContext({...current,privateMedia:()=>assert.fail('metadata only')});
 assert.equal((await currentView.selection()).composition.background.default,h.assets[1].id);
 h.state.project=changeMaterialTrash(h.state.project,{id:h.assets[0].id,archived:true});
 const archived=await h.readLocked(binding,h.original.configVersion),fallback=createActiveRoomPresentationContext({...archived,privateMedia:()=>assert.fail('withdrawn asset never reaches Blob')});
 assert.deepEqual(archived.config,h.original,'retirement does not change the committed game material');
 assert.equal((await fallback.selection()).composition.background.default,h.assets[1].id);
 assert.equal((await fallback.layerResponse(new Request('https://engine.invalid/api/presentation/room-layers/north/room-a/1/'+h.assets[0].id))).status,410);
 h.assertReleased();
});

test('pre-023 frozen source uses current package room authority without changing retained configuration or history',async()=>{
  const h=activeHistoryFixture();h.state.packageHistory[0].rooms=null;
  const binding=await h.read(),snapshot=clone(h.state),old=await h.readLocked(binding,h.original.configVersion);
  assert.equal(old.saved.package.rooms,null);assert.equal(old.saved.roomAuthorityPackage.revision,2);
  assert.equal(old.context.packageRevision,1);assert.deepEqual(old.config,h.original);
  const view=createActiveRoomPresentationContext({...old,privateMedia:()=>assert.fail('metadata must not fetch media')});
  assert.equal((await view.selection()).dealer,'dragan');assert.equal((await view.configuration(old.context)).packageRevision,1);
  assert.deepEqual(h.state,snapshot,'historical source and config stay immutable');
  assert.throws(()=>{old.saved.roomAuthorityPackage.rooms[0].state='pending';},TypeError);
  assert.equal(h.state.pack.rooms[0].state,'live','captured authority is detached');
  for(const change of [()=>{h.state.pack.rooms[0].state='pending';},()=>{h.state.operator.status='archived';}]) {
    change();await assert.rejects(h.readLocked(binding,h.original.configVersion),denied);
  }
  h.assertReleased();
});

// Plan L3 PR 3: the package's own rooms (Studio 023) carry the table's state. A table the package pauses is
// refused at the shared table (403) even where the administration document still says live.
test('a table the package pauses is refused although the administration document still says live',async()=>{
  const h=fixture();
  h.state.pack.rooms=h.state.pack.rooms.map(room=>room.id==='room-a'?{...room,state:'pending'}:room);
  assert.equal(h.state.administration.rooms.find(room=>room.id==='room-a').state,'live');
  await assert.rejects(h.read('room-a'),denied);
  assert.equal((await h.read('room-b')).roomId,'room-b','the other table of the same package still enters');
  h.assertReleased();
});

test('active package lookup cannot resurrect revoked sessions or rooms, foreign configs or changed media approval',async()=>{
  for(const change of [
    h=>{h.state.session=null;},h=>{h.state.operator.status='archived';},h=>{h.state.pack.rooms[0].state='draft';},
    h=>{h.state.pack.tables='["room-b"]';},
    h=>{h.state.media.find(row=>row.classification.dealerId==='dragan'&&row.classification.recordedSpeech).classification.recordedSpeech.review={status:'pending'};},
  ]) {
    const h=activeHistoryFixture(),binding=await h.read();change(h);
    await assert.rejects(h.readLocked(binding,h.original.configVersion),error=>[403,503].includes(error.statusCode));h.assertReleased();
  }
  const h=activeHistoryFixture(),binding=await h.read();
  await assert.rejects(h.readLocked(binding,h.state.configHistory.find(row=>row.roomId==='room-b').configVersion),denied);
  h.state.configHistory[0].operatorId='foreign';await assert.rejects(h.readLocked(binding,h.original.configVersion),denied);h.assertReleased();
});

test('the read grant lists exactly the clips and layers the active view serves, and no withdrawn layer',async()=>{
  const h=activeHistoryFixture(),binding=await h.read(),captured=await h.readLocked(binding,h.original.configVersion);
  const bytes=async record=>new Response('bytes',{headers:{etag:'"sha256-'+record.sha256+'"'}});
  const view=createActiveRoomPresentationContext({...captured,privateMedia:bytes}),grant=await view.grantable();
  assert.deepEqual(grant.context,captured.context);assert.ok(grant.media.length>0);assert.ok(grant.assets.length>0);
  for(const row of grant.media){
    assert.deepEqual(Object.keys(row).sort(),['contentType','id','pathname','sha256','size']);
    assert.equal((await view.response(new Request('https://engine.invalid/api/presentation/room-video/north/room-a/1/dragan/'+row.id))).status,200);
  }
  for(const row of grant.assets)
    assert.equal((await view.layerResponse(new Request('https://engine.invalid/api/presentation/room-layers/north/room-a/1/'+row.id))).status,200);
  h.state.project=changeMaterialTrash(h.state.project,{id:h.assets[0].id,archived:true,replacementId:h.assets[1].id});
  h.native.presentation=replacePresentationMaterial(h.native.presentation,h.assets[0],h.assets[1]);
  h.state.pack.branding=capturePackagePresentation(replaceMaterialBranding(h.state.pack.branding,h.assets[0],h.assets[1]),h.native.presentation,{allowExtended:true});h.rebind();
  h.state.project=changeMaterialTrash(h.state.project,{id:h.assets[0].id,archived:true});
  const archived=await h.readLocked(binding,h.original.configVersion),fallback=createActiveRoomPresentationContext({...archived,privateMedia:bytes});
  assert.equal((await fallback.layerResponse(new Request('https://engine.invalid/api/presentation/room-layers/north/room-a/1/'+h.assets[0].id))).status,410);
  assert.equal((await fallback.grantable()).assets.some(row=>row.id===h.assets[0].id),false,'a withdrawn layer is never granted');
  h.assertReleased();
});

test('late video and layer providers receive the lease signal and lose their unread body after abort',async()=>{
  for(const kind of ['video','layer']) {
    const h=activeHistoryFixture(),binding=await h.read(),captured=await h.readLocked(binding,h.original.configVersion),controller=new AbortController();
    let release,entered,providerSignal,cancelled=0;
    const began=new Promise(resolve=>{entered=resolve;}),gate=new Promise(resolve=>{release=resolve;});
    const video=captured.authority.media[0],asset=h.assets[0];
    const path=kind==='video'?'/api/presentation/room-video/north/room-a/1/dragan/'+video.id:'/api/presentation/room-layers/north/room-a/1/'+asset.id;
    const view=createActiveRoomPresentationContext({...captured,signal:controller.signal,request:new Request('https://engine.invalid'+path),
      privateMedia:async(_record,request)=>{providerSignal=request.signal;entered();await gate;return new Response(new ReadableStream({cancel(){cancelled++;}}),{headers:{etag:'"sha256-'+(kind==='video'?video.sha256:asset.sha256)+'"'}});}});
    const work=kind==='video'?view.response():view.layerResponse();
    await began;controller.abort();assert.equal(providerSignal.aborted,true);release();
    if(kind==='video')assert.equal((await work).status,503);else await assert.rejects(work,{name:'AbortError'});
    assert.equal(cancelled,1,'provider ignoring abort must still lose the late private stream');h.assertReleased();
  }
});

test('editorial media and layer labels cannot revoke or rewrite an active frozen presentation',async()=>{
  const h=activeHistoryFixture(),binding=await h.read(),before=await h.readLocked(binding,h.original.configVersion);
  for(const row of h.state.media){row.classification.label='Updated label';row.classification.notes='Updated private editing note';}
  for(const asset of h.state.project.layerAssets)asset.label='Updated material label';
  const after=await h.readLocked(binding,h.original.configVersion);assert.deepEqual(after,before);
  const view=createActiveRoomPresentationContext({...after,privateMedia:()=>assert.fail('labels do not request bytes')});
  assert.ok((await view.selection()).composition.assets.every(row=>row.label!=='Updated material label'));
  assert.ok((await view.configuration(after.context)).inventory.videos.every(row=>row.fileName!=='Updated label'));
  h.assertReleased();
});

test('a re-measured klippassning keeps an active frozen presentation and its frozen fit; a changed byte identity still refuses',async()=>{
  // Preview 2026-11-04: classify saved new sourceFit values after the rooms were frozen; every binding read then
  // answered 403 and an open window on the old config could never rotate (its controls wait for the binding).
  const h=activeHistoryFixture(),binding=await h.read(),before=await h.readLocked(binding,h.original.configVersion);
  const fit=fits=>({schemaVersion:1,plane:{width:1080,height:1920,fps:24},lead:0,cuts:[],fits});
  const measured=h.state.media.filter(row=>['idle','action'].includes(row.classification.kind)&&row.classification.mediaType===undefined);
  assert.ok(measured.length>0);
  for(const row of measured)row.classification.sourceFit=fit([[1.02,-6,4]]);
  const after=await h.readLocked(binding,h.original.configVersion);assert.deepEqual(after,before);
  assert.ok(after.availability.media.length>0&&after.availability.media.every(row=>!Object.hasOwn(row.classification,'sourceFit')),'the frozen record, not the registry row, is served');
  const live=await h.readLocked(binding,null);
  assert.ok(live.availability.media.length>0&&live.availability.media.every(row=>!Object.hasOwn(row.classification,'sourceFit')),'the current head is not refused either');
  measured[0].size+=1;
  await assert.rejects(h.readLocked(binding,h.original.configVersion),error=>error.statusCode===403);
  h.assertReleased();
});

test('native access recomputes the complete frozen material and preserves branding-only publication',async()=>{
  const h=nativeFixture(),before=clone(h.state),binding=await h.read();
  assert.deepEqual(await h.access.revalidate(binding),binding);assert.deepEqual(h.state,before);
  h.state.packageHistory.push(clone(h.state.pack));h.state.pack.package_revision=2;h.state.pack.branding.title='Another title';
  assert.equal((await h.read()).packageRevision,2);
  await assert.rejects(h.access.revalidate(binding),denied);h.assertReleased();
});

function retiredNeighbourFixture(){
  const h=nativeFixture({choices:true,branding:{roomOverrides:{'room-a':{dealer:'paow'}}}});
  const original=clone(h.state.configs['room-a']);h.state.packageHistory.push(clone(h.state.pack));
  const narrowed=clone(h.native.presentation),lane=narrowed.lanes[0];
  lane.dealers=['paow'];lane.layers.dealer={...lane.layers.dealer,default:'paow',allowed:['paow']};
  const presentation=withoutPresentationLanes(narrowed,[]);
  h.state.pack.package_revision=2;h.state.pack.branding=capturePackagePresentation(h.state.pack.branding,presentation,{allowExtended:true});
  h.state.administration.gameLanes=[{...h.state.administration.gameLanes[0],id:'paow-lane',dealer:'paow',mediaCollection:'paow-presentation'}];
  h.state.administration.gameLane='paow-lane';
  for(const room of [...h.state.pack.rooms,...h.state.administration.rooms])room.gameLaneId='paow-lane';
  h.state.project.dealers=h.state.project.dealers.filter(row=>row.id!=='dragan');
  h.state.project.lines=h.state.project.lines.filter(row=>row.dealerId!=='dragan');h.state.project.lanes=clone(presentation.lanes);
  for(const record of h.state.media)if(record.classification.dealerId==='dragan')record.classification.archived=true;
  validateDocumentValue('project',h.state.project,h.state.project.revision);
  return {...h,original,presentation};
}

test('new launch after another dealer retires keeps the neighbour config bound to its exact source',async()=>{
  const h=retiredNeighbourFixture(),before=clone(h.state);
  const binding=await h.read();
  assert.equal(binding.packageRevision,2);assert.deepEqual(h.state.configs['room-a'],h.original);
  const captured=await h.readLocked(binding,null);
  assert.equal(captured.context.packageRevision,1);assert.equal(captured.context.dealerId,'paow');
  assert.deepEqual(captured.config,h.original);
  const view=createActiveRoomPresentationContext({...captured,privateMedia:()=>assert.fail('metadata must not fetch bytes')});
  assert.equal((await view.selection()).dealer,'paow');
  assert.equal((await view.configuration(captured.context)).dealer.id,'paow');
  assert.equal(captured.saved.administration.gameLanes.find(row=>row.id==='room-lane').dealer,'paow');
  assert.ok(!h.state.administration.gameLanes.some(row=>row.id==='room-lane'));
  assert.deepEqual(h.state,before);h.assertReleased();
});

test('request-local source adapter binding rejects current conflicts and accepts the exact trusted old window',async()=>{
  for(const change of [h=>{h.state.administration.gameLanes=[];},
    h=>{h.state.administration.gameLanes[0].dealer='linnea';h.state.administration.gameLanes[0].mediaCollection='linnea-presentation';},
    h=>{h.state.administration.gameLanes.push({...h.state.administration.gameLanes[0],id:'room-lane',dealer:'dragan',mediaCollection:'dragan-presentation'});},
  ]){
    const h=retiredNeighbourFixture(),binding=await h.read();change(h);
    await assert.rejects(h.readLocked(binding,null),error=>[403,503].includes(error.statusCode));h.assertReleased();
  }
  const h=activeHistoryFixture();
  h.state.administration.gameLanes=[{...h.state.administration.gameLanes[0],id:'paow-lane',dealer:'paow',mediaCollection:'paow-presentation'}];
  h.state.administration.gameLane='paow-lane';
  for(const room of [...h.state.pack.rooms,...h.state.administration.rooms])room.gameLaneId='paow-lane';
  h.rebind();const binding=await h.read(),captured=await h.readLocked(binding,h.original.configVersion);
  assert.ok(captured.saved.administration.gameLanes.some(row=>row.id==='room-lane'&&row.dealer==='dragan'));
  const view=createActiveRoomPresentationContext({...captured,privateMedia:()=>assert.fail('metadata must not fetch bytes')});
  assert.equal((await view.selection()).dealer,'dragan');assert.deepEqual(captured.config,h.original);h.assertReleased();
});

test('an old config cannot admit a changed room or an unresolved historical source after retirement',async()=>{
  const target=retiredNeighbourFixture();await assert.rejects(target.read('room-b'),denied);target.assertReleased();
  for(const change of [
    h=>{h.presentation.lanes[0].composition=defaultCompositionSettings();h.presentation.lanes[0].composition.mobile.dealer.scale=1.3;
      h.state.pack.branding=capturePackagePresentation(h.state.pack.branding,h.presentation,{allowExtended:true});},
    h=>{h.state.pack.branding.roomOverrides['room-a'].color='#445566';},
    h=>{h.state.packageHistory=[];},
    h=>{delete h.state.packageHistory[0].branding.roomGameConfigVersions['room-a'];},
    h=>{h.state.packageHistory[0].operator_id='foreign';},
  ]){
    const h=retiredNeighbourFixture();change(h);await assert.rejects(h.read(),denied);h.assertReleased();
  }
});

test('retained neighbour sources cannot revive a paused room, revoked session, foreign company or archived media',async()=>{
  for(const change of [h=>{h.state.pack.rooms[0].state='pending';},h=>{h.state.operator.status='suspended';},
    h=>{h.state.session=null;},h=>{h.state.session.partnerKeyId='foreign-key';h.state.session.operatorId='south';}]){
    const h=retiredNeighbourFixture();change(h);await assert.rejects(h.read(),error=>error.statusCode===403);h.assertReleased();
  }
  const h=retiredNeighbourFixture(),binding=await h.read();
  h.state.media.find(row=>row.classification.dealerId==='paow').classification.archived=true;
  const view=await h.readLocked(binding,null);
  assert.ok(!view.availability.media.some(row=>row.id===h.state.media.find(row=>row.classification.dealerId==='paow').id));h.assertReleased();
});

test('retired dealer and every missing decoration leave the frozen game playable without borrowed media',async()=>{
 for(const state of ['archived','pending','deleted','absent']){
  const h=activeHistoryFixture(),binding=await h.read(),original=clone(h.original);
  for(const asset of h.assets)h.state.project=changeMaterialTrash(h.state.project,{id:asset.id,archived:true});
  h.state.project=lifecycleProject(h.state.project,{dealerId:'dragan',archived:true,records:h.state.media});
  for(const row of h.state.media.filter(row=>row.classification.dealerId==='dragan')){
   row.classification.archived=true;
   if(state==='archived')row.classification.archived=true;
   else if(state!=='absent')row.deletion={state,requestedAt:'2026-01-01T00:00:00.000Z',...(state==='deleted'?{completedAt:'2026-01-01T00:00:01.000Z'}:{})};
  }
  if(state==='absent')h.state.media=h.state.media.filter(row=>row.classification.dealerId!=='dragan');
  const value=await h.readLocked(binding,h.original.configVersion),view=createActiveRoomPresentationContext({...value,privateMedia:()=>assert.fail('no retired or foreign bytes')});
  assert.deepEqual(value.config,original);
  const selected=await view.selection(),configuration=await view.configuration(value.context);
  assert.equal(selected.composition.dealer.enabled,false);assert.equal(selected.composition.background.default,null);
  assert.deepEqual(selected.composition.assets,[]);assert.deepEqual(configuration.dealerIdle,{});assert.deepEqual(configuration.inventory.videos,[]);
  assert.equal((await view.response(new Request('https://engine.invalid/api/presentation/room-idle/north/room-a/1/dragan'))).status,410);
  assert.equal((await h.access.revalidate(binding)).roomId,'room-a');h.assertReleased();
 }
});

test('room override authorizes only its published dealer and leaves the sibling room on its own material',async()=>{
  const h=nativeFixture({choices:true,branding:{roomOverrides:{'room-a':{dealer:'paow'}}}});
  assert.equal(h.state.configs['room-a'].material.dealerId,'paow');
  assert.equal(h.state.configs['room-b'].material.dealerId,'dragan');
  const a=await h.read('room-a'),b=await h.read('room-b');
  assert.equal(a.roomId,'room-a');assert.equal(b.roomId,'room-b');
  await assert.rejects(h.access.revalidate({...a,operatorId:'other'}),denied);
  h.state.pack.branding.roomOverrides['room-a'].dealer='dragan';
  await assert.rejects(h.read('room-a'),denied);
  assert.deepEqual(await h.read('room-b'),b,'an unrelated room keeps its published bank');
  h.assertReleased();
});

test('native access rejects a forged budget, revision or incomplete frozen media list',async()=>{
  for(const change of [config=>{config.material.leadMs--;config.leadMs--;},
    config=>{config.material.cardMs--;config.cardMs--;},config=>{config.material.revision='native-film-v1-'+'f'.repeat(64);},
    config=>{config.material.media.pop();}]){
    const h=nativeFixture();change(h.state.configs['room-a']);
    await assert.rejects(h.read(),denied);h.assertReleased();
  }
});

test('native access rejects changed measurements or approvals even with a refreshed outer presentation hash',async()=>{
  for(const change of [row=>measuredFixtureRecord(row,{audioEndUs:3000000}),row=>{row.classification.recordedSpeech.review={status:'pending'};}]){
    const h=nativeFixture(),binding=await h.read();
    change(h.native.records.find(row=>row.classification.situation==='placebets'));h.recapture();
    await assert.rejects(h.access.revalidate(binding),denied);h.assertReleased();
  }
});

test('explicit ports/scope and a complete live session required before all registry reads',async()=>{
  const h=fixture();assert.throws(()=>createSharedRoomAccess({scope}),TypeError);
  assert.throws(()=>createSharedRoomAccess({auth:h.auth,repository:h.repository,scope:{...scope,workspaceId:'other'}}),TypeError);
  for(const value of [null,{...h.state.session,partnerKeyId:'key-a'},{actorId:'player-a',sessionId,expiresAt:999999},{...h.state.session,expiresAt:1000},{...h.state.session,sessionId:'raw-bearer'}]) {
    h.state.session=value;await assert.rejects(h.read(),denied);
  }
  assert.equal(h.trace.includes('connect'),false);
  for(const roomId of ['../room-a','room-a?actor=other','room-a/','%72oom-a','constructor'])await assert.rejects(h.read(roomId),denied);
});

test('server-owned binding uses real scoped SQL reader and contains no bearer/config/media',async()=>{
  const h=fixture(),before=clone(h.state),binding=await h.read();
  assert.deepEqual(binding,{actorId:'player-a',sessionId,expiresAt:999999,operatorId:'north',roomId:'room-a',packageRevision:1});
  assert.ok(Object.isFrozen(binding));assert.deepEqual(await h.access.revalidate(binding),binding);assert.deepEqual(h.state,before);
  const second=await h.read('room-b');assert.equal(second.roomId,'room-b');
  assert.ok(h.trace.indexOf('auth:binding')<h.trace.indexOf('connect'));
  assert.ok(h.trace.some(line=>line.includes('statement_timeout')));assert.ok(h.trace.some(line=>line.includes('pg_advisory_xact_lock')));
  assert.equal(h.trace.filter(line=>line==='shared-room-access:config').length,3);h.assertReleased();
});

test('revocation, changed identity and expiry reject before further registry reads',async()=>{
  for(const change of [s=>{s.session=null;},s=>{s.session.actorId='other';},s=>{s.session.partnerKeyId='key-a';},s=>{s.session.expiresAt--;},s=>{s.session.expiresAt=1000;}]) {
    const h=fixture(),binding=await h.read(),count=h.trace.length;change(h.state);
    await assert.rejects(h.access.revalidate(binding),denied);assert.equal(h.trace.slice(count).includes('connect'),false);h.assertReleased();
  }
});

test('closed or moved rooms, suspended operators, removed games and stale package bindings deny',async()=>{
  const cases=[s=>{s.pack.rooms[0].state='preview';},s=>{s.pack.rooms[0].operatorId='south';},s=>{s.operator.status='suspended';},
    s=>{s.pack.tables='["room-b"]';},s=>{s.pack.games='["roulette"]';},s=>{s.pack=null;},
    s=>{s.pack.branding.roomGameConfigVersions['room-a']='room-config-00000000-0000-4000-8000-300000000000';},s=>{s.heads['room-a']='room-config-00000000-0000-4000-8000-300000000000';},
    s=>{s.pack.branding.roomGameConfigVersions['room-a']=7;}];
  for(const change of cases){const h=fixture(),binding=await h.read();change(h.state);await assert.rejects(h.access.revalidate(binding),error=>[403,503].includes(error.statusCode));h.assertReleased();}
});

// Preview 29 Oct 2026: a new open room without published game settings got a plain 403 for a minute. A room
// whose package binds no settings, or whose binding has no published head, is refused by name instead.
test('an open room without published game settings is refused with room_config_missing, in authorize and revalidate',async()=>{
  const missing={code:ROOM_CONFIG_MISSING,statusCode:403};
  assert.equal(ROOM_CONFIG_MISSING,'room_config_missing');
  for(const change of [s=>{delete s.pack.branding.roomGameConfigVersions['room-a'];},s=>{delete s.pack.branding.roomGameConfigVersions;},s=>{delete s.heads['room-a'];}]) {
    const h=fixture();change(h.state);await assert.rejects(h.read(),missing);h.assertReleased();
    const g=fixture(),binding=await g.read();change(g.state);await assert.rejects(g.access.revalidate(binding),missing);g.assertReleased();
  }
  // The sibling room keeps its own settings and is admitted as before.
  const h=fixture();delete h.state.pack.branding.roomGameConfigVersions['room-a'];
  assert.equal((await h.read('room-b',new Request('https://engine.invalid/shared-room/room-b',{headers:{origin:'https://ui.invalid',cookie:`player_session=${token}`}}))).roomId,'room-b');
  // A closed room or a removed game is still the plain refusal: only an open, admitted room can lack settings.
  const closed=fixture();delete closed.state.pack.branding.roomGameConfigVersions['room-a'];closed.state.pack.rooms[0].state='preview';
  await assert.rejects(closed.read(),denied);closed.assertReleased();
});

test('branding-only publication keeps original config valid but invalidates an older connection binding',async()=>{
  const h=fixture(),binding=await h.read();h.state.packageHistory.push(clone(h.state.pack));h.state.pack.package_revision=2;h.state.pack.branding.title='New title';
  const next=await h.read();assert.equal(next.packageRevision,2);assert.equal(h.state.configs['room-a'].packageRevision,1);
  await assert.rejects(h.access.revalidate(binding),denied);assert.deepEqual(await h.access.revalidate(next),next);h.assertReleased();
});

test('mismatched frozen room, operator, lane, presentation and J08 game/material settings deny',async()=>{
  for(const change of [c=>{c.roomId='room-b';},c=>{c.operatorId='south';},c=>{c.configVersion='other';},c=>{c.presentationLaneId='other';},c=>{c.presentationHash='f'.repeat(64);},
    c=>{c.packageRevision=2;},c=>{c.language='de';},c=>{c.betMs++;},c=>{c.actionMs++;},c=>{c.limits.max++;},c=>{c.chips=[1];},c=>{c.refill++;},
    c=>{c.material.dealerId='astrid';},c=>{c.material.language='en';},c=>{c.cardMs++;},c=>{c.material.media[0].sha256='bad';},c=>{c.material.media[0].sha256='f'.repeat(64);},c=>{c.material.media[0].id='unknown';}]) {
    const h=fixture();change(h.state.configs['room-a']);await assert.rejects(h.read(),denied);h.assertReleased();
  }
});

test('infrastructure/corrupt-row errors remain failures rather than fabricated authorization denials',async()=>{
  const h=fixture(),error=new Error('authentication database unavailable');h.authFail(error);await assert.rejects(h.read(),e=>e===error);assert.equal(h.trace.includes('connect'),false);
  for(const marker of ['studio:read-document','operator-store:operator-by-id','operator-store:current-package','shared-room-access:config']) {
    const h=fixture();h.fail(marker);await assert.rejects(h.read(),e=>e.statusCode===503&&e.code!=='studio_forbidden');assert.ok(h.trace.includes('ROLLBACK'));h.assertReleased();
  }
  const corrupt=fixture();corrupt.state.configs['room-a']='{bad JSON';await assert.rejects(corrupt.read(),{code:'studio_storage_unavailable',statusCode:503});corrupt.assertReleased();
  const scopeLeak=fixture();scopeLeak.state.operator.workspace_id='other';await assert.rejects(scopeLeak.read(),{code:'studio_corrupt_operator',statusCode:503});scopeLeak.assertReleased();
});

test('revocation or expiry during SQL cannot produce a successful binding',async()=>{
  for(const modify of [h=>{h.state.session=null;},h=>{h.setNow(999999);},h=>{h.state.session.actorId='other';}]) {
    const h=fixture();h.after(marker=>{if(marker==='shared-room-access:config')modify(h);});await assert.rejects(h.read(),denied);h.assertReleased();
  }
});

test('abort before/during auth and during registry wait prevents later reads or acceptance',async()=>{
  const before=fixture(),early=new AbortController();early.abort();await assert.rejects(before.read('room-a',request(undefined,{signal:early.signal})));assert.deepEqual(before.trace,[]);
  const during=fixture(),controller=new AbortController();during.authAfter(()=>controller.abort());await assert.rejects(during.read('room-a',request(undefined,{signal:controller.signal})));assert.equal(during.trace.includes('connect'),false);
  const h=fixture(),c=new AbortController();h.after(marker=>{if(marker==='studio:read-document')c.abort();});await assert.rejects(h.read('room-a',request(undefined,{signal:c.signal})));assert.equal(h.trace.includes('operator-store:operator-by-id'),false);h.assertReleased();
});

test('real player binding accepts Fetch cookie conversion, rechecks digest and refuses duplicates/revocation',async()=>{
  const h=fixture({realAuth:true}),binding=await h.read();assert.equal(binding.sessionId,sessionId);
  await assert.rejects(h.read('room-a',request(`player_session=${token}; player_session=${token}`)),denied);
  await assert.rejects(h.read('room-a',request('player_session=bad')),denied);
  assert.deepEqual(await h.access.revalidate(binding),binding);h.state.session=null;await assert.rejects(h.access.revalidate(binding),denied);h.assertReleased();
});

test('actual channel prepare composes with access before any game/presentation read',async()=>{
  const h=fixture({realAuth:true}),channel=createSharedRoomChannel({origin:'https://ui.invalid',...h.access,
    readSnapshot:()=>assert.fail('prepare cannot read game state'),readPresentation:()=>assert.fail('prepare cannot read presentation')});
  try {const result=await channel.prepare(request());assert.equal(typeof result.attach,'function');
    h.state.session=null;await assert.rejects(channel.prepare(request()),denied);
  } finally {channel.close();h.assertReleased();}
});

// Speech lag (28 Oct 2026): a room-video URL names an immutable package revision, its dealer and a media id, so the
// verified file may stay in the browser; room-idle names no media id and still revalidates. Errors are never kept.
test('a room-video file of the active package is cached as immutable; the room idle and an error revalidate',async()=>{
  const h=activeHistoryFixture(),binding=await h.read(),captured=await h.readLocked(binding,h.original.configVersion);
  const video=captured.authority.media.find(row=>row.classification.kind!=='idle')??captured.authority.media[0];
  const served=(path,{fail=false}={})=>createActiveRoomPresentationContext({...captured,request:new Request('https://engine.invalid'+path),
    privateMedia:async record=>fail?new Response(null,{status:503}):new Response('bytes',{status:200,headers:{etag:'"sha256-'+record.sha256+'"','content-type':'video/mp4'}})}).response();
  const file=await served('/api/presentation/room-video/north/room-a/1/dragan/'+video.id);
  assert.equal(file.status,200);assert.equal(file.headers.get('etag'),'"sha256-'+video.sha256+'"');
  assert.equal(file.headers.get('cache-control'),'private, max-age=31536000, immutable');
  const idle=await served('/api/presentation/room-idle/north/room-a/1/dragan');
  assert.equal(idle.status,200);assert.equal(idle.headers.get('cache-control'),'private, no-cache, must-revalidate');
  const failed=await served('/api/presentation/room-video/north/room-a/1/dragan/'+video.id,{fail:true});
  assert.equal(failed.headers.get('cache-control'),'private, no-store');
  h.assertReleased();
});

test('the package port reads exactly one operator package revision and grants nothing',async()=>{
  const h=activeHistoryFixture(),binding=await h.read();
  const current=await h.access.readPackage(binding.operatorId,binding.packageRevision);
  assert.equal(current.revision,binding.packageRevision);assert.equal(current.operatorId,binding.operatorId);
  const earlier=await h.access.readPackage(binding.operatorId,1);assert.equal(earlier.revision,1);
  assert.equal(await h.access.readPackage(binding.operatorId,99),null);
  for(const [operatorId,revision] of [['bad id',1],[binding.operatorId,0],[binding.operatorId,'1']])
    await assert.rejects(h.access.readPackage(operatorId,revision),{statusCode:403});
  h.assertReleased();
});

// Nyckel→bolag (docs/games/partner-api.md#company-binding): a partner-launched session enters its key's company's rooms
// with a player's rights, and is refused by name in another company's room or without a company.
const partner=(h,operatorId='north',partnerKeyId='key-a')=>{h.state.session={...h.state.session,partnerKeyId,operatorId};};
test('a partner session bound to the room company is admitted in authorize, revalidate and revalidateLocked',async()=>{
  const h=fixture();partner(h);
  const binding=await h.read();
  assert.deepEqual(binding,{actorId:'player-a',sessionId,expiresAt:999999,operatorId:'north',roomId:'room-a',packageRevision:1});
  assert.deepEqual(await h.access.revalidate(binding),binding);
  const locked=await h.repository.transaction(()=>h.access.revalidateLocked(binding));
  assert.deepEqual(locked,binding);assert.ok(Object.isFrozen(locked));
  const native=nativeFixture();partner(native);
  const captured=await native.readLocked(await native.read(),null);assert.equal(captured.context.operatorSlug,'north');
  h.assertReleased();native.assertReleased();
});

test('another company, a key without company and a changed key binding are refused at every admission',async()=>{
  const mismatch={code:'partner_operator_mismatch',statusCode:403},unbound={code:'partner_key_unbound',statusCode:403};
  const other=fixture();partner(other,'south');
  await assert.rejects(other.read(),mismatch);other.assertReleased();
  const none=fixture();partner(none,null);
  await assert.rejects(none.read(),unbound);
  assert.equal(none.trace.includes('connect'),false,'a key without a company is refused before any registry read');
  for(const value of [{partnerKeyId:'key-a'},{partnerKeyId:'key-a',operatorId:''},{partnerKeyId:'',operatorId:'north'},{partnerKeyId:'key-a',operatorId:42}]) {
    const h=fixture();h.state.session={...h.state.session,...value};
    await assert.rejects(h.read(),denied,JSON.stringify(value));assert.equal(h.trace.includes('connect'),false);
  }
  // An open binding is checked against the session's current key every time: another company, no company,
  // or rotation/revocation (which deletes the session) all end it.
  for(const [change,expected] of [[s=>{s.session.operatorId='south';},mismatch],[s=>{s.session.operatorId=null;},unbound],
    [s=>{s.session=null;},denied]]) {
    const h=fixture();partner(h);const binding=await h.read();change(h.state);
    await assert.rejects(h.access.revalidate(binding),expected);
    await assert.rejects(h.repository.transaction(()=>h.access.revalidateLocked(binding)),expected);h.assertReleased();
  }
  // A native binding never becomes a partner one inside the same admission.
  const swapped=fixture();swapped.after(marker=>{if(marker==='shared-room-access:config')partner(swapped);});
  await assert.rejects(swapped.read(),denied);swapped.assertReleased();
});

// Granskning PR #642: the company check runs before the game settings are read, so a partner from another
// company is refused as partner_operator_mismatch, never room_config_missing, and no settings row is read.
test('another company is refused by name before the table settings are read, also when the table has none',async()=>{
  const mismatch={code:'partner_operator_mismatch',statusCode:403};
  for(const change of [()=>{},s=>{delete s.pack.branding.roomGameConfigVersions['room-a'];},s=>{delete s.heads['room-a'];}]) {
    const h=fixture();partner(h,'south');change(h.state);
    await assert.rejects(h.read(),mismatch);
    assert.equal(h.trace.includes('shared-room-access:config'),false,'the settings head is never read for another company');h.assertReleased();
    const g=fixture();partner(g);const binding=await g.read();change(g.state);g.state.session.operatorId='south';
    await assert.rejects(g.access.revalidate(binding),mismatch);
    await assert.rejects(g.repository.transaction(()=>g.access.revalidateLocked(binding)),mismatch);g.assertReleased();
  }
});

test('the room company check runs inside the channel prepare, so the upgrade refusal keeps its code',async()=>{
  const h=fixture(),channel=createSharedRoomChannel({origin:'https://ui.invalid',...h.access,now:()=>1000,
    readSnapshot:()=>assert.fail('prepare cannot read game state'),readPresentation:()=>assert.fail('prepare cannot read presentation')});
  try {
    partner(h,'south');await assert.rejects(channel.prepare(request()),{code:'partner_operator_mismatch',statusCode:403});
    partner(h,null);await assert.rejects(channel.prepare(request()),{code:'partner_key_unbound',statusCode:403});
    partner(h);assert.equal(typeof (await channel.prepare(request())).attach,'function');
    delete h.state.pack.branding.roomGameConfigVersions['room-a'];await assert.rejects(channel.prepare(request()),{code:'room_config_missing',statusCode:403});
  } finally {channel.close();h.assertReleased();}
});

// Rörligt tal på delat bord (8 Nov 2026, Veras bord): a room answer's speech evidence is the room window's config
// capture (readWindowPresentationContext in the caller's shared read snapshot, as chatContext reads it).
// (This fixture's pool knows plain transactions only; the service test covers the shared snapshot.)
const planCapture=(h,configVersion=null)=>h.repository.transaction(()=>h.access.readWindowPresentationContext({roomId:'room-a',operatorId:'north',configVersion}));
const staleSpeech={code:'shared_room_presentation_stale',statusCode:409};

test('room speech evidence of an older bound revision speaks through the renamed adapter, only for the room dealer',async()=>{
  const h=retiredNeighbourFixture(),before=clone(h.state);
  // The package is at revision 2, the room's config is still bound to 1 and its adapter was renamed.
  const captured=await planCapture(h,h.original.configVersion),context={operatorSlug:'north',roomId:'room-a',packageRevision:1,dealerId:'paow'};
  assert.equal(h.state.pack.package_revision,2);assert.deepEqual(captured.context,context);
  const {frozenContext,publicVideo}=await roomSpeechPresentation(captured,context);
  assert.equal(frozenContext.context.packageRevision,1);assert.equal(frozenContext.dealer.id,'paow');assert.equal(frozenContext.schemaVersion,3);
  assert.ok(frozenContext.records.length>0&&frozenContext.records.every(row=>row.classification.dealerId==='paow'));
  for(const row of frozenContext.records)assert.match(publicVideo(row.id).src,/^\/api\/presentation\/room-video\/north\/room-a\/1\/paow\//);
  // The bound lane also allowed dragan: another dealer, revision or room is never this room's evidence.
  for(const other of [{...context,dealerId:'dragan'},{...context,packageRevision:2},{...context,roomId:'room-b'},{...context,operatorSlug:'south'}])
    await assert.rejects(roomSpeechPresentation(captured,other),staleSpeech);
  assert.deepEqual(h.state,before);h.assertReleased();
});

test('room speech evidence follows exactly the window config: a rebound or restored room refuses the old context',async()=>{
  const h=activeHistoryFixture(),old={operatorSlug:'north',roomId:'room-a',packageRevision:1,dealerId:'dragan'};
  assert.equal((await roomSpeechPresentation(await planCapture(h,h.original.configVersion),old)).frozenContext.context.packageRevision,1);
  // Rebound (new settings) or back to an equal effect (A -> B -> A): the window's config names revision 2.
  const rebound=await planCapture(h,h.state.heads['room-a']);
  assert.equal(rebound.context.packageRevision,2);
  await assert.rejects(roomSpeechPresentation(rebound,old),staleSpeech);
  await assert.rejects(roomSpeechPresentation(rebound,{...old,dealerId:'paow'}),staleSpeech);
  h.assertReleased();
});

test('room speech evidence refuses a deviating old package and keeps corruption an outage',async()=>{
  for(const change of [h=>{h.state.packageHistory[0].operator_id='foreign';},h=>{delete h.state.packageHistory[0].branding.roomGameConfigVersions['room-a'];}]){
    const h=retiredNeighbourFixture();change(h);
    await assert.rejects(planCapture(h,h.original.configVersion),denied);h.assertReleased();
  }
  const corrupt=fixture(),version=corrupt.state.configs['room-a'].configVersion;corrupt.state.configs['room-a']='{bad JSON';
  await assert.rejects(planCapture(corrupt,version),{code:'studio_storage_unavailable',statusCode:503});corrupt.assertReleased();
  const failing=fixture();failing.fail('operator-store:current-package');
  await assert.rejects(planCapture(failing,failing.state.configs['room-a'].configVersion),error=>error.statusCode===503);failing.assertReleased();
});

test('room speech evidence without an engine window reads the current head, as chat does',async()=>{
  const h=activeHistoryFixture(),head=await planCapture(h,null);
  assert.equal(head.config.configVersion,h.state.heads['room-a']);assert.equal(head.context.packageRevision,2);
  assert.equal((await roomSpeechPresentation(head,head.context)).frozenContext.context.packageRevision,2);
  const neighbour=retiredNeighbourFixture(),bound=await planCapture(neighbour,null);
  assert.equal(bound.context.packageRevision,1,'a neighbour head still bound to revision 1 is read as such');
  for(const value of [{roomId:'Room A'},{operatorId:''},{configVersion:'not-a-config'}])
    await assert.rejects(h.repository.transaction(()=>h.access.readWindowPresentationContext({roomId:'room-a',operatorId:'north',configVersion:null,...value})),denied);
  h.assertReleased();neighbour.assertReleased();
});
