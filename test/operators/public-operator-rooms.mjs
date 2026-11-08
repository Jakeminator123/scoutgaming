import test from 'node:test';
import assert from 'node:assert/strict';
import {addDealer,createEmptyProject,defaultPresentationLane} from '../../packages/presentation/contracts/studio-model.mjs';
import {captureFrozenPresentation} from '../../packages/presentation/server/frozen-presentation-capture.mjs';
import {captureFrozenRegisteredDealers,captureFrozenDealerPlayback} from '../../packages/presentation/server/frozen-dealer-idle.mjs';
import {withPackagePresentation} from '../../packages/presentation/server/presentation-package.mjs';
import {defaultCompositionSettings} from '../../packages/presentation/contracts/composition-settings.mjs';
import {buildPresentationPackage,layerAssetPath} from '../../packages/presentation/contracts/presentation-layers.mjs';
import {createPublicOperatorRooms} from '../../services/game/operators/public-operator-rooms.mjs';
import {isUnplayableOperatorRooms} from '../../packages/operators/server/public-rooms.mjs';
import {validatePublicOperatorRooms} from '../../packages/presentation/contracts/operator-rooms-contract.mjs';
import {createPortraitRoomEntryFixture} from '../fixtures/portrait-room-entry.mjs';
import {materialSource} from '../../packages/presentation/contracts/material-catalog.mjs';
import {spawnSync} from 'node:child_process';
import {cloudPresentationFixture} from '../../apps/admin/test/fixtures/cloud-presentation.mjs';
import {readPackagePresentation} from '../../packages/presentation/server/presentation-package.mjs';
import {createPublishedLayerAssets,noneMatch} from '../../services/game/storage/published-layer-assets.mjs';
import {cardImageVersion,CARD_IMAGE as CARD_IMAGE_CONTRACT} from '../../packages/presentation/contracts/room-environment.mjs';
import {CARD_IMAGE,cardImageArgs,cardImageSourceFormat,createCardImageCache,ffmpegCardImage,readCardImageSource} from '../../services/game/storage/layer-card-image.mjs';
import {EventEmitter} from 'node:events';

function asset(role,n) {
  const row={schemaVersion:1,id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,role,label:`${role} ${n}`,
    sha256:'a'.repeat(64),size:128,contentType:'image/png',width:720,height:1280};
  return {...row,pathname:layerAssetPath(row)};
}
function fixture({schemaVersion=3,idleMode='green-screen',extraBaseMode=null,eventMode=null,legacy=false,fullFrame=false,baked=false,tableClip=false,limitPresets=null,lobby=false}={}) {
  const dealers=[['linnea','Linnea published'],['nora','Nora published'],['selma','Selma published'],['astrid','Astrid published'],['foreign','Draft only']];
  const project=dealers.reduce((value,[id,label])=>addDealer(value,id,label),createEmptyProject());
  const lane=defaultPresentationLane('linnea');lane.id='johns-presentation';lane.label='Published presentation';project.lanes=[lane];
  lane.dealers=['linnea','nora','selma','astrid'];lane.layers.dealer={enabled:true,default:'linnea',allowed:[...lane.dealers]};
  lane.composition=defaultCompositionSettings();lane.operatorAdjustable=['dealer','table','background','branding'];
  if(fullFrame)delete lane.composition;
  project.layerAssets=[asset('background',1),asset('background',2),asset('table',3),asset('table',4),asset('table',5)];
  lane.layers.background={enabled:true,mode:'image',default:project.layerAssets[0].id,allowed:project.layerAssets.slice(0,2).map(row=>row.id)};
  if(baked)lane.layers.background.mode='baked';
  lane.layers.table={enabled:true,default:project.layerAssets[2].id,allowed:project.layerAssets.slice(2,4).map(row=>row.id),colors:['#123456']};
  if(tableClip){
    const clip={...asset('table',6),label:'Levande bord',contentType:'video/mp4'};clip.pathname=layerAssetPath(clip);project.layerAssets.push(clip);
    lane.layers.table.allowed.push(clip.id);
    lane.tablePlayback={schemaVersion:1,rules:[{id:'living',assetId:clip.id,trigger:{everyMs:25000},maxDurationMs:10000,cooldownMs:25000,maxPerMinute:2,maxSecondsPerMinute:20}]};
  }
  const mediaRows=lane.dealers.map((dealerId,index)=>{
    const id='10000000-0000-4000-8000-'+String(index+1).padStart(12,'0'),sha256=String(index+1).repeat(64);
    project.lines.find(row=>row.dealerId===dealerId&&row.eventId==='idle.ready').variants[0].videoGenerationId=id;
    return {id,sha256,size:4096,contentType:'video/mp4',pathname:`croupier/media/dealers/${dealerId}/review/uploads/${id}/${sha256}.mp4`,
      classification:{dealerId,eventId:'idle.ready',kind:'idle',role:'standard',situation:'',label:dealerId,notes:'',playback:'once',
        compositing:legacy&&dealerId==='selma'?{mode:'opaque'}:{mode:'green-screen',threshold:.2,softness:.1,despill:0}},revision:'media-'+dealerId};
  });
  const compositing = mode => mode === 'green-screen' ? {mode,threshold:.3,softness:.15,despill:.1} : mode === null ? undefined : {mode};
  for (const row of mediaRows) {
    if(!['linnea','nora'].includes(row.classification.dealerId))continue;
    if (idleMode === null) delete row.classification.compositing;
    else row.classification.compositing=compositing(idleMode);
  }
  function extraRecord(n,eventId,mode) {
    const record=structuredClone(mediaRows[0]);record.id='10000000-0000-4000-8000-'+String(n).padStart(12,'0');record.sha256=String(n).repeat(64);
    record.pathname='croupier/media/dealers/linnea/review/uploads/'+record.id+'/'+record.sha256+'.mp4';
    record.classification={...record.classification,eventId,kind:eventId.startsWith('speak.')?'speech':'idle',
      situation:eventId==='speak.goodluck'?'goodluck':'',compositing:compositing(mode)};
    mediaRows.push(record);return record;
  }
  if (extraBaseMode) {
    const extra=extraRecord(5,'idle.ready',extraBaseMode);
    project.dealerIdlePolicies=[{dealerId:'linnea',policy:{schemaVersion:1,familyId:'linnea/idle.ready/ready',
      base:[{videoId:mediaRows[0].id,weight:50,durationMs:10000},{videoId:extra.id,weight:50,durationMs:9000}],variants:[]}}];
    // Different per-clip parameters are fully supported by the compositor.
    if(extraBaseMode==='green-screen')extra.classification.compositing={mode:'green-screen',threshold:.6,softness:.2,despill:.3};
  }
  if (eventMode) {
    const extra=extraRecord(6,'speak.goodluck',eventMode);
    project.lines.find(row=>row.dealerId==='linnea'&&row.eventId==='speak.goodluck').variants[0].videoGenerationId=extra.id;
  }
  // Lobbymedia (v47): Linnea's lobby still, derived from her base loop and bound on the dealer; Nora has none.
  const portrait=lobby?{...asset('portrait',7),label:'Linnea · lobbybild v1',contentType:'image/jpeg',width:720,height:720}:null;
  if(portrait){portrait.pathname=layerAssetPath(portrait);project.layerAssets.push(portrait);
    project.dealers.find(row=>row.id==='linnea').lobby={still:portrait.id,loop:null,source:{id:mediaRows[0].id,sha256:mediaRows[0].sha256}};}
  const inventory={videos:mediaRows.map(record=>({id:record.id,sha256:record.sha256,bytes:record.size,dealer:record.classification.dealerId,
    available:true,classification:record.classification,kind:'idle',playback:'once'})),families:[],summary:{readable:true,snapshotReadable:true}};
  let presentation;
  if(legacy) {
    // Model an already published package using the historical wire format.
    // New publication deliberately rejects these opaque source records.
    const captured=captureFrozenRegisteredDealers({project,selectedLaneIds:[lane.id],inventory,mediaRows,requiredIdleDealerIds:lane.dealers});
    const events=captureFrozenDealerPlayback({project,inventory,mediaRows,registeredDealers:captured.registeredDealers});
    presentation=buildPresentationPackage(project,[lane.id],project.layerAssets,{registeredDealers:captured.registeredDealers,playback:events.playback});
  } else presentation=captureFrozenPresentation({snapshot:{projectDocument:{kind:'project',revision:project.revision,value:project},
    administrationDocument:{kind:'administration',revision:'admin-snapshot',value:{rooms:[]}},mediaRows},inventory,
    selectedLaneIds:[lane.id],requiredIdleDealerIds:lane.dealers}).presentation;
  if(schemaVersion===2){presentation=structuredClone(presentation);presentation.schemaVersion=2;delete presentation.playback;}
  const room={schemaVersion:2,id:'room-north',name:'North room',operatorId:'north-id',presentationLaneId:lane.id,gameLaneId:'portrait-linnea',state:'live'};
  const administration={gameLane:room.gameLaneId,gameLanes:[{schemaVersion:1,id:room.gameLaneId,label:'Linnea room',
    renderer:'portrait-video',dealer:'linnea',mediaCollection:'linnea-presentation'}],rooms:[room]};
  const operator={id:'north-id',slug:'north',name:'North',status:'active',internalSecret:'never-expose'};
  const state={operator,project,administration,pack:{operatorId:operator.id,revision:7,lanes:[lane.id],games:['blackjack'],tables:[room.id],rooms:[room],
    branding:withPackagePresentation({name:'North',dealer:'nora',table:tableClip?project.layerAssets.at(-1).id:project.layerAssets[3].id,background:project.layerAssets[1].id},presentation)}};
  const calls={operators:0,packages:0,snapshots:0};
  const api=createPublicOperatorRooms({store:{getOperatorBySlug:async slug=>{calls.operators++;return slug===operator.slug?structuredClone(state.operator):null;},
    getCurrentPackage:async()=>{calls.packages++;return structuredClone(state.pack);},
    ...(limitPresets?{getPublishedRoomLimitPresets:async pack=>limitPresets(pack)}:{})},
    policy:{readGameConfiguration(){assert.fail('directory must select an explicit room snapshot');},
      readSaved:async()=>{calls.snapshots++;return structuredClone({project:state.project,administration:state.administration});}}});
  return {api,state,room,lane,presentation,calls,portrait};
}
function response() {return {status:0,headers:{},body:'',writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};}
async function request(api,path='/api/operators/north/rooms',method='GET') {
  const res=response();assert.equal(await api.handle({method,url:path},res,path.split('?')[0]),true);return res;
}

test('public catalog freezes dealer and asset labels and honors company defaults and allowed layers',async()=>{
  const f=fixture(),before=structuredClone(f.state);
  f.state.project.dealers.find(row=>row.id==='linnea').label='Unpublished new label';
  f.state.project.layerAssets[0].label='Unpublished asset';f.state.project.lanes[0].label='Unpublished presentation';
  const value=await f.api.read('north'),room=value.rooms[0];
  assert.equal(value.schemaVersion,1);assert.deepEqual(value.operator,{slug:'north',name:'North'});assert.equal(value.packageRevision,7);
  assert.equal(room.id,'room-north');assert.equal(room.laneId,'portrait-linnea');assert.equal(room.presentation.label,'Published presentation');
  assert.equal(room.dealerDefault,'nora');assert.deepEqual(room.dealers.map(row=>row.id),['linnea','nora','selma','astrid']);
  assert.equal(room.dealers[0].label,'Linnea published');assert.equal(room.dealers[0].independentLayers,true);
  assert.equal(room.dealers[0].table.default,before.project.layerAssets[3].id);
  assert.equal(room.dealers[0].background.default,before.project.layerAssets[1].id);
  assert.deepEqual(room.dealers[0].background.allowed.map(row=>row.label),['background 1','background 2']);
  assert.deepEqual(room.dealers[0].table.allowed.map(row=>row.id),before.project.layerAssets.slice(2,4).map(row=>row.id));
  const selma=room.dealers.find(row=>row.id==='selma');assert.equal(selma.presentation,'local');assert.equal(selma.independentLayers,true);
  assert.deepEqual(selma.table,room.dealers[0].table);assert.deepEqual(selma.background,room.dealers[0].background);
  assert.equal(room.playUrl,'/play/blackjack?operator=north&table=room-north');
  assert.doesNotMatch(JSON.stringify(value),/never-expose|north-id|sha256|pathname|contentType|branding|_scoutPresentation|croupier\/media|Draft only/);
  assert.deepEqual(f.state.pack,before.pack);assert.deepEqual(f.state.administration,before.administration);
  assert.deepEqual(f.calls,{operators:1,packages:1,snapshots:1});
});

test("the public room carries each dealer's published lobbymedia as portrait ids, for the lobby's dealer card only",async()=>{
  const f=fixture({lobby:true}),value=await f.api.read('north'),room=value.rooms[0];
  assert.deepEqual(room.portraits,[{id:'linnea',still:f.portrait.id,loop:null}],'only dealers with frozen lobbymedia get a row');
  assert.deepEqual(validatePublicOperatorRooms(value,{operatorSlug:'north'}),value);
  assert.doesNotMatch(JSON.stringify(value),/lobbybild|portraits\/|sha256|pathname/);
  assert.equal(Object.hasOwn((await fixture().api.read('north')).rooms[0],'portraits'),false,'without lobbymedia the room has no portraits field');
});

test("the public room carries its published bet profile key, for the lobby's picture only",async()=>{
  const seen=[],f=fixture({limitPresets:pack=>{seen.push(pack.revision);return new Map([['room-north','high'],['room-other','casual']]);}});
  const value=await f.api.read('north');
  assert.equal(value.rooms[0].limitPreset,'high');assert.deepEqual(seen,[7],'read once, for the same package as the rooms');
  assert.deepEqual(validatePublicOperatorRooms(value,{operatorSlug:'north'}),value);
  assert.doesNotMatch(JSON.stringify(value),/room-other|casual|limits|chips|refill/);
  // Without published game settings, or with a key this build does not know, the room has no profile.
  for(const limitPresets of [null,()=>new Map(),()=>new Map([['room-north','vip']]),()=>new Map([['room-north','__proto__']])]) {
    const room=(await fixture({limitPresets}).api.read('north')).rooms[0];
    assert.equal(Object.hasOwn(room,'limitPreset'),false);
  }
  // Best effort: a failed profile read gives the default picture and a warning, never an unavailable catalogue.
  const warnings=[],warn=console.warn;console.warn=(...args)=>warnings.push(args);
  try {
    const failing=fixture({limitPresets:()=>{throw Object.assign(Error('secret connection string'),{code:'57P01'});}});
    const room=(await failing.api.read('north')).rooms[0];
    assert.equal(Object.hasOwn(room,'limitPreset'),false);assert.equal(room.id,'room-north');
    const res=await request(failing.api);assert.equal(res.status,200);
  } finally {console.warn=warn;}
  assert.deepEqual(warnings[0],['operator_rooms_limit_presets_unavailable',{operator:'north',code:'57P01'}]);
  assert.doesNotMatch(JSON.stringify(warnings),/secret connection string/);
});

test('a tablePlayback clip is not a lobby table choice; a company table naming it falls back to the lane default',async()=>{
  const f=fixture({tableClip:true}),value=await f.api.read('north'),clipId=f.state.project.layerAssets.at(-1).id;
  const dealers=value.rooms[0].dealers.filter(row=>row.independentLayers);assert.ok(dealers.length);
  for(const dealer of dealers){
    assert.deepEqual(dealer.table.allowed.map(row=>row.id),f.state.project.layerAssets.slice(2,4).map(row=>row.id));
    assert.equal(dealer.table.default,f.lane.layers.table.default);
  }
  assert.equal(JSON.stringify(value).includes(clipId),false,'the clip id never reaches the public catalogue');
});

test('public room choices use canonical material names without granting unpublished catalog assets',async()=>{
  const f=fixture(),source=materialSource('studio-teal'),{kind,...signature}=source;
  const presentation=structuredClone(f.presentation),asset=presentation.assets[0];
  Object.assign(asset,signature);asset.pathname=layerAssetPath(asset);
  f.state.pack.branding=withPackagePresentation(f.state.pack.branding,presentation);
  const before=structuredClone(f.state),room=(await f.api.read('north')).rooms[0];
  assert.equal(room.id,'room-north');
  assert.deepEqual(room.dealers[0].background.allowed,[{id:asset.id,label:'Studio · turkos'},
    {id:f.presentation.assets[1].id,label:'background 2'}]);
  assert.deepEqual(f.state,before);
});

test('historical opaque or unspecified own idle keeps explicitly allowed independent layers',async()=>{
  for (const idleMode of ['opaque',null]) {
    const f=fixture({legacy:true,idleMode,eventMode:'green-screen'}),before=structuredClone(f.state.pack),room=(await f.api.read('north')).rooms[0];
    for(const id of ['linnea','nora']){
      const dealer=room.dealers.find(row=>row.id===id);assert.equal(dealer.independentLayers,true);
      assert.equal(dealer.table.allowed.length,2);assert.equal(dealer.background.allowed.length,2);
    }
    assert.equal(room.dealers.find(row=>row.id==='astrid').independentLayers,true);
    assert.equal(room.dealers.find(row=>row.id==='selma').independentLayers,true);
    assert.deepEqual(f.state.pack,before,'legacy package bytes stay unchanged');
  }
  const v2=(await fixture({legacy:true,schemaVersion:2,idleMode:'opaque'}).api.read('north')).rooms[0];
  assert.equal(v2.dealers[0].independentLayers,true);
});

test('weighted idle bases use their own keying parameters or the historical default',async()=>{
  for(const extraBaseMode of ['opaque','green-screen']){
    const room=(await fixture({legacy:extraBaseMode==='opaque',extraBaseMode}).api.read('north')).rooms[0];
    const linnea=room.dealers.find(row=>row.id==='linnea');assert.equal(linnea.independentLayers,true);
    assert.equal(linnea.table.enabled,true);assert.equal(linnea.background.enabled,true);
    assert.equal(room.dealers.find(row=>row.id==='nora').independentLayers,true);
  }
});

test('historical opaque event metadata stays readable without disabling allowed environment layers',async()=>{
  const f=fixture({legacy:true,eventMode:'opaque'}),linnea=(await f.api.read('north')).rooms[0].dealers[0];
  assert.equal(linnea.independentLayers,true);assert.equal(linnea.table.allowed.length,2);assert.equal(linnea.background.allowed.length,2);
  assert.equal(f.presentation.playback.media.find(row=>row.classification.eventId==='speak.goodluck').classification.compositing.mode,'opaque');
});

test('historical full-frame and baked flags expose only frozen allowed layers without rewriting the package',async()=>{
  const f=fixture({legacy:true,fullFrame:true,baked:true}),before=structuredClone(f.state.pack);
  const room=(await f.api.read('north')).rooms[0];
  for(const dealer of room.dealers){
    assert.equal(dealer.independentLayers,true);
    assert.deepEqual(dealer.table.allowed.map(row=>row.id),f.lane.layers.table.allowed);
    assert.deepEqual(dealer.background.allowed.map(row=>row.id),f.lane.layers.background.allowed);
    assert.equal(dealer.background.mode,'image');
  }
  assert.deepEqual(f.state.pack,before);
});

test('catalog lists live package rooms and never adopts unregistered administration rooms',async()=>{
  const f=fixture();
  for(const state of ['preview','pending']){const row={...f.room,id:'room-'+state,state};f.state.pack.rooms.push(row);f.state.pack.tables.push(row.id);}
  f.state.administration.rooms.push({...f.room,id:'room-unpublished'},{...f.room,id:'room-foreign',operatorId:'other'});
  assert.deepEqual((await f.api.read('north')).rooms.map(room=>room.id),['room-north']);
  f.state.pack.tables=[];f.state.pack.rooms=[];assert.deepEqual((await f.api.read('north')).rooms,[]);
});

// Plan L3 PR 3: a pause is a package revision, so a package written with its own rooms (Studio 023) is the
// table's state. A table the package pauses leaves the catalogue even where the document still says live.
test('a table the package pauses is not listed although the administration document still says live',async()=>{
  const f=fixture();f.state.pack.rooms=[{...f.room,state:'pending'}];
  assert.equal(f.state.administration.rooms[0].state,'live');
  const value=await f.api.read('north');
  assert.equal(value.packageRevision,7);assert.deepEqual(value.rooms,[]);
  f.state.pack.rooms=[{...f.room}];
  assert.deepEqual((await f.api.read('north')).rooms.map(room=>room.id),['room-north'],'the same package room live is listed');
});

test('existing plain-text operator and room names remain valid without HTML interpretation',async()=>{
  const f=fixture();f.state.operator.name='North <VIP>';f.room.name='Room <1>';
  const value=await f.api.read('north');assert.equal(value.operator.name,'North <VIP>');assert.equal(value.rooms[0].name,'Room <1>');
});

test('old v2 custom packages expose only the runtime compatible own dealer',async()=>{
  const f=fixture({schemaVersion:2}),value=await f.api.read('north');
  assert.deepEqual(value.rooms[0].dealers.map(row=>row.id),['linnea']);assert.equal(value.rooms[0].dealerDefault,'linnea');
});

test('portrait room fixture exposes only its explicitly published cloud dealer',async()=>{
  const f=createPortraitRoomEntryFixture();
  const api=createPublicOperatorRooms({store:{getOperatorBySlug:async()=>({id:f.room.operatorId,slug:'sg-test',name:'SG test',status:'active'}),
    getCurrentPackage:async()=>f.pack},policy:{readGameConfiguration(){},readSaved:async()=>({project:f.project,administration:f.administration})}});
  const room=(await api.read('sg-test')).rooms[0];assert.equal(room.dealerDefault,'linnea');assert.equal(room.dealers[0].presentation,'local');
  assert.deepEqual(room.dealers.map(row=>row.id),['linnea']);
  const retired=createPortraitRoomEntryFixture({dealer:'amira'});
  const denied=createPublicOperatorRooms({store:{getOperatorBySlug:async()=>({id:retired.room.operatorId,slug:'sg-test',name:'SG test',status:'active'}),getCurrentPackage:async()=>retired.pack},
    policy:{readGameConfiguration(){},readSaved:async()=>({project:retired.project,administration:retired.administration})}});
  const response=await request(denied,'/api/operators/sg-test/rooms');assert.equal(response.status,503);assert.deepEqual(JSON.parse(response.body),{error:'operator_rooms_unavailable'});
  await assert.rejects(denied.read('sg-test'),error=>isUnplayableOperatorRooms(error,'sg-test')&&!isUnplayableOperatorRooms(error,'north'));
});

test('absence of an eligible published room is empty, without any draft/demo fallback',async()=>{
  for(const mode of ['none','unfrozen','other-game']){
    const f=fixture();if(mode==='none')f.state.pack=null;
    else if(mode==='unfrozen')f.state.pack.branding={name:'North'};else f.state.pack.games=['roulette'];
    const value=await f.api.read('north');assert.deepEqual(value.rooms,[]);assert.equal(value.packageRevision,mode==='none'?null:7);
    // A roulette-enabled package still needs its room game checked against the
    // saved administration: the legacy blackjack room must remain excluded.
    assert.equal(f.calls.snapshots,mode==='other-game'?1:0);
  }
});

test('every read rechecks operator status, package revision and room state',async()=>{
  const f=fixture();assert.equal((await f.api.read('north')).rooms.length,1);
  f.state.pack.revision=8;f.room.state='preview';assert.equal((await f.api.read('north')).packageRevision,8);
  assert.equal((await f.api.read('north')).rooms.length,0);f.state.operator.status='suspended';assert.equal(await f.api.read('north'),null);
  assert.equal((await request(f.api)).status,404);assert.equal(await f.api.read('missing'),null);
});

test('unreadable or inconsistent published runtime fails closed without returning raw storage errors',async()=>{
  for(const mode of ['digest','owner','renderer','duplicate-room','no-policy']){
    const f=fixture();let api=f.api;
    if(mode==='digest')f.state.pack.branding._scoutPresentation={...f.state.pack.branding._scoutPresentation,sha256:'b'.repeat(64)};
    if(mode==='owner')f.state.pack.operatorId='someone-else';
    if(mode==='renderer'){Object.assign(f.state.administration.gameLanes[0],{renderer:'indexed-video',dealer:'amira',mediaCollection:'legacy-dealers'});}
    if(mode==='duplicate-room')f.state.pack.rooms.push({...f.room});
    if(mode==='no-policy')api=createPublicOperatorRooms();
    const res=await request(api);assert.equal(res.status,503,mode);assert.deepEqual(JSON.parse(res.body),{error:'operator_rooms_unavailable'});
    await assert.rejects(api.read('north'),error=>isUnplayableOperatorRooms(error,'north')===(mode==='renderer'),mode);
    assert.equal(res.headers['Cache-Control'],'no-store');
  }
  const api=createPublicOperatorRooms({store:{getOperatorBySlug:async()=>{throw Error('secret connection string');},getCurrentPackage(){}},
    policy:{readSaved(){},readGameConfiguration(){}}});
  assert.equal((await request(api)).body,'{"error":"operator_rooms_unavailable"}');
});

test('anonymous GET/HEAD are exact, uncached and reject query/body methods before storage',async()=>{
  const f=fixture(),get=await request(f.api);assert.equal(get.status,200);assert.equal(get.headers['Cache-Control'],'no-store');
  const head=await request(f.api,undefined,'HEAD');assert.equal(head.status,200);assert.equal(head.body,undefined);
  const prior=f.calls.operators;
  const post=await request(f.api,undefined,'POST');assert.equal(post.status,405);assert.equal(post.headers.Allow,'GET, HEAD');
  assert.equal((await request(f.api,'/api/operators/north/rooms?dealer=foreign')).status,400);
  assert.equal((await request(f.api,'/api/operators/%zz/rooms')).status,404);
  assert.equal((await request(f.api,'/api/operators/control/rooms')).status,404);
  assert.equal(f.calls.operators,prior);
  assert.equal(await f.api.handle({method:'GET'},response(),'/api/operators/north'),false);
});

test('portable public decoder rejects wrong origin/context, extra/private fields and malformed choices',async()=>{
  const original=await fixture().api.read('north');
  const copy=validatePublicOperatorRooms(original,{operatorSlug:'north'});assert.deepEqual(copy,original);assert.notEqual(copy,original);
  assert.throws(()=>validatePublicOperatorRooms(original,{operatorSlug:'other'}),/Invalid operator rooms/);
  for(const change of [
    v=>{v.privateToken='secret';},v=>{v.operator.id='internal';},v=>{v.rooms[0].playUrl='https://foreign.test/';},
    v=>{v.rooms[0].dealerDefault='foreign';},v=>{v.rooms[0].dealers.push(v.rooms[0].dealers[0]);},
    v=>{v.rooms[0].dealers[0].table.allowed[0].src='/media/private';},v=>{v.rooms[0].dealers[0].table.default='foreign';},
    v=>{v.rooms[0].dealers[2].table.enabled=false;},v=>{v.packageRevision=null;},
  ]){const value=structuredClone(original);change(value);assert.throws(()=>validatePublicOperatorRooms(value),/Invalid operator rooms/);}
  // Rooms are forward-compatible: an unknown room key from a newer engine is ignored and dropped, known keys stay strict.
  const newer=structuredClone(original);Object.assign(newer.rooms[0],{futureField:{any:'value'},limitPreset:'high'});
  const read=validatePublicOperatorRooms(newer,{operatorSlug:'north'});
  assert.equal(Object.hasOwn(read.rooms[0],'futureField'),false,'an unknown room key is not passed on');
  assert.equal(read.rooms[0].limitPreset,'high');assert.deepEqual({...read.rooms[0],limitPreset:undefined},{...original.rooms[0],limitPreset:undefined});
  for(const change of [v=>{v.rooms[0].limitPreset='High';},v=>{v.rooms[0].game='poker';},v=>{delete v.rooms[0].playUrl;},
    v=>{Object.defineProperty(v.rooms[0],'futureField',{enumerable:true,get(){throw Error('getter called');}});},
    v=>{Object.defineProperty(v.rooms[0],'hidden',{enumerable:false,value:1});},
    v=>{for(let i=0;i<30;i++)v.rooms[0]['future'+i]=i;},v=>{v.rooms[0].dealers[0].futureField=1;}]) {
    const value=structuredClone(original);change(value);assert.throws(()=>validatePublicOperatorRooms(value),/Invalid operator rooms/);
  }
  let getterCalled=false;const accessor=structuredClone(original);
  Object.defineProperty(accessor.operator,'name',{enumerable:true,get(){getterCalled=true;return 'secret';}});
  assert.throws(()=>validatePublicOperatorRooms(accessor));assert.equal(getterCalled,false);
});

test('v3 catalogue retains the same room and grants when its frozen default differs from its portrait anchor',async()=>{
  const f=fixture(),before=structuredClone(f.state.pack);
  Object.assign(f.state.administration.gameLanes[0],{dealer:'astrid',mediaCollection:'astrid-presentation'});
  const value=await f.api.read('north');assert.equal(value.rooms.length,1);
  assert.equal(value.rooms[0].id,f.room.id);assert.equal(value.rooms[0].dealerDefault,'nora','existing company choice keeps precedence');
  assert.deepEqual(value.rooms[0].dealers.map(row=>row.id),['linnea','nora','selma','astrid']);
  assert.deepEqual(f.state.pack,before);
});

test('the room catalogue and its route read fresh on every request, also while the layer allowlist is cached',async()=>{
  const f=fixture(),layers=createPublishedLayerAssets({
    readCurrentContext:async()=>({operator:{id:'north-id'},package:f.state.pack,administration:f.state.administration,
      materials:{project:{dealers:[],layerAssets:readPackagePresentation(f.state.pack).assets},mediaRows:[]}}),
    privateMedia:async record=>new Response('verified',{headers:{ETag:`"sha256-${record.sha256}"`}}),publicLayers:slug=>f.api.publicLayers(slug)});
  const room=(await f.api.read('north')).rooms[0],id=room.dealers.find(row=>row.id===room.dealerDefault).background.default;
  const layer=()=>layers(new Request(`https://engine.test/api/presentation/layers/north/${id}`),{anonymous:true});
  const before=f.calls.snapshots;
  assert.equal((await layer()).status,200);assert.equal((await layer()).status,200);
  assert.equal(f.calls.snapshots,before+1,'the pictures share one cached allowlist');
  for(let n=1;n<=3;n++){assert.equal((await request(f.api)).status,200);assert.equal(f.calls.snapshots,before+1+n,'the rooms route reads every time');}
  f.state.operator={...f.state.operator,name:'North renamed'};
  assert.equal(JSON.parse((await request(f.api)).body).operator.name,'North renamed','a change is seen by the next catalogue request');
  assert.equal((await f.api.read('north')).operator.name,'North renamed');
});

// Lobbykortets lilla bild (`<id>/card-<version>.webp`, version = sha256-prefix och ritinställningar): katalogen namnger den för kortets bild, och motorn ritar
// den med samma tillåtlista och publiceringskontroll som originalet, en gång per original, utan att lagra något.
test('the catalogue names the small copy of the card picture: the default background the card shows, with its version',async()=>{
  const f=fixture(),value=await f.api.read('north'),room=value.rooms[0];
  const id=room.dealers.find(row=>row.id===room.dealerDefault).background.default;
  assert.deepEqual(room.cardImage,{id,version:cardImageVersion('a'.repeat(64))});
  assert.equal(cardImageVersion('a'.repeat(64)),'a'.repeat(12)+'0001','sha256 prefix and settings version');
  // The version is part of the validated public catalogue, and the anonymous allowlist already holds the id.
  assert.deepEqual(validatePublicOperatorRooms(value,{operatorSlug:'north'}).rooms[0].cardImage,room.cardImage);
});

const CARD_WEBP=Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 small','latin1');
function cardAsset(role,n,contentType='image/png') {
  const value={schemaVersion:1,id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,role,label:role,sha256:String(n).repeat(64).slice(0,64),size:128,contentType,width:1920,height:1080};
  return {...value,pathname:layerAssetPath(value)};
}
function cardFixture({draw,backgroundType='image/png',backgroundSize=128,original=()=>'original-bytes',limits}={}) {
  const lane=defaultPresentationLane('nora'),background={...cardAsset('background',1,backgroundType),size:backgroundSize},table=cardAsset('table',2);
  lane.layers.background={enabled:true,mode:backgroundType.startsWith('video/')?'video':'image',default:background.id,allowed:[background.id]};
  lane.layers.table={enabled:true,default:table.id,allowed:[table.id],colors:['#123456']};
  const {presentation}=cloudPresentationFixture({project:{...createEmptyProject(),layerAssets:[background,table]},lanes:[lane]});
  const pack={operatorId:'north-id',revision:4,lanes:[lane.id],games:['blackjack'],tables:[],branding:withPackagePresentation({name:'North'},presentation)};
  const state={pack,materials:readPackagePresentation(pack).assets,published:{packageRevision:4,ids:new Set([background.id])},mediaReads:0,draws:0,mediaHeaders:[]};
  const context=()=>({operator:{id:'north-id'},package:state.pack,materials:{project:{dealers:[],layerAssets:state.materials},mediaRows:[]}});
  const handle=createPublishedLayerAssets({readCurrentContext:async slug=>slug==='north'?context():null,
    privateMedia:async(record,request)=>{state.mediaReads++;state.mediaHeaders.push(Object.fromEntries(request.headers));
      return new Response(original(record),{headers:{ETag:`"sha256-${record.sha256}"`,'Content-Type':record.contentType}});},
    publicLayers:async slug=>slug==='north'?state.published:null,
    cardImage:createCardImageCache({limits,draw:draw??(async source=>{state.draws++;assert.equal(source.toString(),'original-bytes');return CARD_WEBP;})})});
  const request=(slug,id,version,{method='GET',anonymous=true,headers={}}={})=>
    handle(new Request(`https://engine.test/api/presentation/layers/${slug}/${id}/card-${version}.webp`,{method,headers}),{anonymous});
  return {state,handle,request,background,table,version:cardImageVersion(background.sha256),etag:`"card-${background.sha256}-${CARD_IMAGE.settingsVersion}"`};
}

test('a published layer\'s card picture is drawn once, revalidated by the browser on every reuse, and answered 304',async()=>{
  const {state,request,background,version,etag}=cardFixture();
  const first=await request('north',background.id,version,{headers:{range:'bytes=0-3','if-none-match':'"sha256-x"'}});
  assert.equal(first.status,200);
  assert.deepEqual(Buffer.from(await first.arrayBuffer()),CARD_WEBP);
  assert.equal(first.headers.get('content-type'),'image/webp');
  // Like the original (private, no-cache): every reuse passes the publication checks, never a year in the browser.
  assert.equal(first.headers.get('cache-control'),'private, no-cache');
  assert.equal(first.headers.get('etag'),etag);
  assert.equal(first.headers.get('content-length'),String(CARD_WEBP.length));
  // The original is read whole: no range or validator from the card request reaches the private reader.
  assert.equal(state.mediaHeaders[0].range,undefined);assert.equal(state.mediaHeaders[0]['if-none-match'],undefined);
  const again=await request('north',background.id,version);
  assert.equal(again.status,200);assert.equal(state.draws,1);assert.equal(state.mediaReads,1,'drawn once per original');
  const head=await request('north',background.id,version,{method:'HEAD'});
  assert.equal(head.status,200);assert.equal(head.body,null);assert.equal(head.headers.get('content-length'),String(CARD_WEBP.length),'HEAD answers from the cache');
  const cached=await request('north',background.id,version,{headers:{'if-none-match':etag}});
  assert.equal(cached.status,304);assert.equal(cached.headers.get('cache-control'),'private, no-cache');
  assert.equal(cached.headers.get('etag'),etag);
  assert.equal(state.mediaReads,1);assert.equal(state.draws,1);
});

test('HEAD answers 200 only for a drawable picture: from the cache, else exactly as GET would; If-None-Match follows RFC 9110',async()=>{
  const {state,request,background,version,etag}=cardFixture();
  const head=await request('north',background.id,version,{method:'HEAD'});
  assert.equal(head.status,200);assert.equal(head.body,null);assert.equal(head.headers.get('content-type'),'image/webp');
  assert.equal(head.headers.get('content-length'),String(CARD_WEBP.length));
  assert.equal(state.mediaReads,1);assert.equal(state.draws,1,'without a drawing HEAD draws like GET, and keeps it');
  assert.equal((await request('north',background.id,version,{method:'HEAD'})).status,200);
  assert.equal((await request('north',background.id,version)).status,200);assert.equal(state.draws,1,'HEAD and GET share the drawing');
  // A source that cannot be drawn: HEAD answers 503 like GET, never 200.
  const broken=cardFixture({original:()=>HOSTILE[0],draw:ffmpegCardImage({spawn:()=>assert.fail('ffmpeg started')})});
  const brokenHead=await broken.request('north',broken.background.id,broken.version,{method:'HEAD'});
  assert.equal(brokenHead.status,503);assert.equal(brokenHead.headers.get('cache-control'),'private, no-store');
  assert.equal((await broken.request('north',broken.background.id,broken.version)).status,503);
  const large=cardFixture({backgroundSize:CARD_IMAGE.maxSourceBytes+1});
  assert.equal((await large.request('north',large.background.id,large.version,{method:'HEAD'})).status,404,'past the limit, like GET');
  assert.equal(large.state.mediaReads,0);
  const reads=state.mediaReads;
  for(const header of [etag,`W/${etag}`,`"other", ${etag}`,`W/"other",W/${etag}`,'*',` ${etag} `]){
    const answer=await request('north',background.id,version,{headers:{'if-none-match':header}});
    assert.equal(answer.status,304,header);assert.equal(answer.headers.get('etag'),etag);
  }
  assert.equal(state.mediaReads,reads,'a 304 reads nothing');
  // The settings version is part of the ETag: a drawing made with other settings never revalidates as 304.
  for(const header of ['"other"',`W/"card-${'b'.repeat(64)}"`,`"${etag}"`,'',`card-${background.sha256}`,`"card-${background.sha256}"`,
    `"card-${background.sha256}-${CARD_IMAGE.settingsVersion+1}"`])
    assert.equal(noneMatch(header,etag),false,header);
  assert.equal(noneMatch(`W/"x", W/${etag}`,`W/${etag}`),true);
  assert.equal((await request('north',background.id,version,{headers:{'if-none-match':'"other", W/"another"'}})).status,200);
  // HEAD and * keep the gate: a withdrawn material answers like the original.
  state.materials=[];
  assert.equal((await request('north',background.id,version,{method:'HEAD',anonymous:false})).status,410);
  assert.equal((await request('north',background.id,version,{anonymous:false,headers:{'if-none-match':'*'}})).status,410,'* matches only a published picture');
});

test('the card picture keeps the original\'s gate: allowlist, revision, version and drawable type',async()=>{
  const {state,request,background,table,version}=cardFixture();
  assert.equal(await request('north',table.id,cardImageVersion(table.sha256)),null,'not offered by a public room: the sign-in gate answers');
  assert.equal(await request('south',background.id,version),null);
  const older=cardFixture();older.state.published={packageRevision:3,ids:new Set([older.background.id])};
  assert.equal(await older.request('north',older.background.id,older.version),null,'a catalogue of another package revision');
  assert.equal(older.state.mediaReads,0);
  const stale=await request('north',background.id,'f'.repeat(16));
  assert.equal((await request('north',background.id,background.sha256.slice(0,16))).status,404,'the bare sha256 prefix is not the version');
  assert.equal(stale.status,404);assert.equal(stale.headers.get('cache-control'),'private, no-store');
  assert.equal(state.mediaReads,0);
  // With a session the same handler serves any published layer of the package, still bound to its hash.
  assert.equal((await request('north',table.id,cardImageVersion(table.sha256),{anonymous:false})).status,200);
  assert.equal((await request('north',background.id,version,{method:'POST',anonymous:false})).status,405);
  // A withdrawn material answers like the original does, also once its drawing is cached.
  state.materials=[];
  assert.equal(await request('north',background.id,version),null);
  assert.equal((await request('north',background.id,version,{anonymous:false})).status,410);
});

test('a video layer has no card picture, and a failed drawing answers 503 uncached and is tried again',async()=>{
  let fail=true,draws=0;
  const {request,background,version}=cardFixture({draw:async()=>{draws++;if(fail)throw Error('ffmpeg missing');return CARD_WEBP;}});
  const failed=await request('north',background.id,version);
  assert.equal(failed.status,503);assert.equal(failed.headers.get('cache-control'),'private, no-store');
  fail=false;
  assert.equal((await request('north',background.id,version)).status,200);
  assert.equal(draws,2);
  const video=cardFixture({backgroundType:'video/mp4'});
  const answer=await video.request('north',video.background.id,video.version);
  assert.equal(answer.status,404);assert.equal(video.state.mediaReads,0);assert.equal(video.state.draws,0);
});

test('the cache shares one drawing between concurrent requests and keeps a bounded number and size',async()=>{
  let draws=0;const limits={cacheEntries:2,concurrency:1};
  const cardImage=createCardImageCache({limits,draw:async source=>{draws++;await new Promise(resolve=>setTimeout(resolve,5));return Buffer.from(source);}});
  const [one,two]=await Promise.all([cardImage('a',async()=>'a'),cardImage('a',async()=>assert.fail('shared'))]);
  assert.equal(one,two);assert.equal(draws,1);
  await cardImage('b',async()=>'b');await cardImage('c',async()=>'c');
  await cardImage('a',async()=>'a');
  assert.equal(draws,4,'the oldest drawing left the cache');
  assert.throws(()=>createCardImageCache({draw:'ffmpeg'}),TypeError);
  // Bytes bound the cache as well: two 6-byte drawings do not fit in 10 bytes, and one over the bound is not kept.
  let sized=0;const bySize=createCardImageCache({limits:{cacheBytes:10,concurrency:1},draw:async source=>{sized++;return Buffer.from(source);}});
  await bySize('x',async()=>'xxxxxx');await bySize('y',async()=>'yyyyyy');
  assert.equal(bySize.peek('x'),undefined,'the oldest left for the bytes');assert.equal(bySize.peek('y').toString(),'yyyyyy');
  await bySize('big',async()=>'b'.repeat(11));assert.equal(bySize.peek('big'),undefined);assert.equal(bySize.peek('y').toString(),'yyyyyy');
  await bySize('x',async()=>'xxxxxx');assert.equal(sized,4);
});

test('a drawing still running is never evicted: only finished drawings count against the bounds',async()=>{
  const gates=new Map(),draws=[];
  const open=key=>gates.get(key)();
  const cardImage=createCardImageCache({limits:{cacheEntries:1,cacheBytes:4,concurrency:2,queueLength:0},
    draw:async source=>{draws.push(source);await new Promise(resolve=>gates.set(source,resolve));return Buffer.from(source);}});
  const a=cardImage('a',async()=>'a'),b=cardImage('b',async()=>'b');
  await new Promise(resolve=>setImmediate(resolve));
  // With one entry allowed and a queue of 0, evicting the running "a" would draw it twice or answer busy.
  const again=cardImage('a',async()=>assert.fail('shared, not read again'));
  open('a');open('b');
  assert.equal((await a).toString(),'a');assert.equal((await again).toString(),'a');assert.equal((await b).toString(),'b');
  assert.deepEqual(draws,['a','b'],'one ffmpeg per original');
  // Both are finished now: one entry allowed, so the least recently finished ("a") left and "b" stays.
  assert.equal(cardImage.peek('a'),undefined);assert.equal(cardImage.peek('b').toString(),'b');
});

test('the drawing settings are the contract\'s, and every change of them is a new version',()=>{
  // Raise CARD_IMAGE.settingsVersion in room-environment.mjs together with any of these; the address and ETag follow.
  assert.deepEqual({width:CARD_IMAGE.width,quality:CARD_IMAGE.quality,maxSourceBytes:CARD_IMAGE.maxSourceBytes,settingsVersion:CARD_IMAGE.settingsVersion},
    {width:640,quality:75,maxSourceBytes:32*1024*1024,settingsVersion:1});
  for(const key of ['width','quality','maxSourceBytes','settingsVersion'])assert.equal(CARD_IMAGE[key],CARD_IMAGE_CONTRACT[key],key);
  assert.match(cardImageVersion('b'.repeat(64)),/^[a-f0-9]{16}$/);
});

test('a hanging read of the original times out and always gives its place back',async()=>{
  let signal;const cardImage=createCardImageCache({limits:{readTimeoutMs:20,concurrency:1},draw:async source=>Buffer.from(source)});
  const hanging=[cardImage('a',options=>{signal=options.signal;return new Promise(()=>{});}),cardImage('b',()=>new Promise(()=>{}))];
  await assert.rejects(hanging[0],/card_image_read_timeout/);assert.equal(signal.aborted,true,'the read is aborted');
  await assert.rejects(hanging[1],/card_image_read_timeout/);
  assert.equal((await cardImage('c',async()=>'c')).toString(),'c','the places are free again');
  await assert.rejects(cardImage('d',async()=>{throw Error('blob down');}),/blob down/);
  assert.equal((await cardImage('d',async()=>'d')).toString(),'d','a failed read is forgotten and gives its place back');
});

test('a full queue answers 503 with Retry-After, and the lobby card then shows the original',async()=>{
  let open;const gate=new Promise(resolve=>{open=resolve;});
  const cardImage=createCardImageCache({limits:{concurrency:1,queueLength:1},draw:async source=>{await gate;return Buffer.from(source);}});
  const running=cardImage('a',async()=>'a'),waiting=cardImage('b',async()=>'b');
  await assert.rejects(cardImage('c',async()=>assert.fail('not read')),error=>error.code==='card_image_busy');
  open();assert.equal((await running).toString(),'a');assert.equal((await waiting).toString(),'b');
  assert.equal((await cardImage('c',async()=>'c')).toString(),'c','the queue drains');
  // Through the route: busy is a 503 the browser may retry, never cached.
  const {request,background,version}=cardFixture({draw:async()=>{throw Object.assign(Error('card_image_busy'),{code:'card_image_busy'});}});
  const busy=await request('north',background.id,version);
  assert.equal(busy.status,503);assert.equal(busy.headers.get('retry-after'),'5');assert.equal(busy.headers.get('cache-control'),'private, no-store');
});

test('the original\'s size is bounded before and while it is read',async()=>{
  const large=cardFixture({backgroundSize:CARD_IMAGE.maxSourceBytes+1});
  const answer=await large.request('north',large.background.id,large.version);
  assert.equal(answer.status,404,'no small copy past the limit: the card shows the original');assert.equal(large.state.mediaReads,0);
  // A reader that sends more than the published size is cut off and nothing is drawn.
  const longer=cardFixture({backgroundSize:16,original:()=>'original-bytes-and-more'});
  const cut=await longer.request('north',longer.background.id,longer.version);
  assert.equal(cut.status,503);assert.equal(longer.state.mediaReads,1);assert.equal(longer.state.draws,0);
  let cancelled=false;
  const stream=new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(4));},cancel(){cancelled=true;}});
  await assert.rejects(readCardImageSource(new Response(stream),10),/card_image_source_too_large/);assert.equal(cancelled,true);
  assert.equal((await readCardImageSource(new Response('12345678'),8)).toString(),'12345678');
  await assert.rejects(ffmpegCardImage({spawn:()=>assert.fail('ffmpeg started')})(Buffer.alloc(CARD_IMAGE.maxSourceBytes+1),{contentType:'image/png'}),/card_image_source_too_large/);
});

// A published "image/png" whose bytes are an HLS playlist or a concat list would, probed by ffmpeg, make the engine
// open file:// or http:// addresses. Such bytes never reach ffmpeg, and ffmpeg itself is held to one image demuxer
// on the pipe.
const PNG_HEAD=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,13]);
const HOSTILE=[Buffer.from('#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nfile:///etc/passwd\n#EXTINF:1,\nhttp://169.254.169.254/latest\n#EXT-X-ENDLIST\n'),
  Buffer.from("ffconcat version 1.0\nfile 'file:///etc/passwd'\nfile 'http://169.254.169.254/latest'\n")];
function fakeSpawn(calls) {
  return (command,args)=>{
    calls.push(args);
    const child=new EventEmitter();child.stdout=new EventEmitter();child.stdin=Object.assign(new EventEmitter(),{end(){setImmediate(()=>child.emit('close',1));}});child.kill=()=>{};
    return child;
  };
}
test('a card source must be the image its type says: hostile playlists never reach ffmpeg, which reads only the pipe',async()=>{
  const calls=[],draw=ffmpegCardImage({spawn:fakeSpawn(calls)});
  for(const bytes of HOSTILE)for(const contentType of ['image/png','image/jpeg','image/webp',undefined,'application/vnd.apple.mpegurl'])
    await assert.rejects(draw(bytes,{contentType}),/card_image_source_mismatch/,`${contentType}: ${bytes.toString().slice(0,12)}`);
  await assert.rejects(draw(PNG_HEAD,{contentType:'image/jpeg'}),/card_image_source_mismatch/,'a PNG published as JPEG');
  assert.equal(calls.length,0,'ffmpeg was never started');
  assert.equal(cardImageSourceFormat('image/png',PNG_HEAD),'png_pipe');
  assert.equal(cardImageSourceFormat('image/jpeg',Buffer.from([0xff,0xd8,0xff,0xe0])),'jpeg_pipe');
  assert.equal(cardImageSourceFormat('image/webp',CARD_WEBP),'webp_pipe');
  await assert.rejects(draw(PNG_HEAD,{contentType:'image/png'}),/card_image_failed/);
  const [args]=calls,input=args.indexOf('-i');
  assert.equal(args[input+1],'pipe:0');
  assert.deepEqual(args.slice(args.indexOf('-protocol_whitelist'),args.indexOf('-protocol_whitelist')+2),['-protocol_whitelist','pipe']);
  assert.deepEqual(args.slice(args.indexOf('-format_whitelist'),args.indexOf('-format_whitelist')+2),['-format_whitelist','png_pipe']);
  assert.ok(args.indexOf('-protocol_whitelist')<input&&args.indexOf('-f')<input&&args[args.indexOf('-f')+1]==='png_pipe','the demuxer is forced before the input');
  assert.deepEqual(args.filter((value,i)=>args[i-1]==='-threads'),['1','1'],'one thread for decoding and encoding');
  // Through the route: a published PNG whose stored bytes are a playlist answers 503 and starts nothing.
  const routeCalls=[],{request,background,version,state}=cardFixture({original:()=>HOSTILE[0],draw:ffmpegCardImage({spawn:fakeSpawn(routeCalls)})});
  assert.equal((await request('north',background.id,version)).status,503);assert.equal(state.mediaReads,1);assert.equal(routeCalls.length,0);
});

const ffmpegEncoders=spawnSync('ffmpeg',['-hide_banner','-encoders'],{encoding:'utf8'});
test('ffmpeg draws a ≈640 px WebP from a large PNG',{skip:ffmpegEncoders.status!==0||!/libwebp/.test(ffmpegEncoders.stdout)?'ffmpeg with libwebp is not installed':false},async()=>{
  const png=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=1920x1080','-frames:v','1','-f','image2pipe','-c:v','png','pipe:1'],{maxBuffer:64*1024*1024});
  assert.equal(png.status,0);
  const webp=await ffmpegCardImage()(png.stdout,{contentType:'image/png'});
  assert.equal(webp.toString('latin1',0,4),'RIFF');assert.equal(webp.toString('latin1',8,12),'WEBP');
  assert.ok(webp.length<png.stdout.length/5,`${webp.length} < ${png.stdout.length}/5`);
  const probe=spawnSync('ffprobe',['-v','error','-show_entries','stream=width,height','-of','csv=p=0','-i','pipe:0'],{input:webp,encoding:'utf8'});
  if(probe.status===0)assert.equal(probe.stdout.trim(),'640,360');
  await assert.rejects(ffmpegCardImage()(Buffer.from('not a picture'),{contentType:'image/png'}));
  // Even past the signature check, ffmpeg with these arguments reads a playlist as a (broken) PNG and opens nothing.
  for(const bytes of HOSTILE){
    const run=spawnSync('ffmpeg',cardImageArgs('png_pipe'),{input:bytes,maxBuffer:4*1024*1024});
    assert.notEqual(run.status,0);assert.notEqual(run.stdout.toString('latin1',0,4),'RIFF');
  }
});
