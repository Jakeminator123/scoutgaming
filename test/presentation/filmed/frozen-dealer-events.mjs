import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveIdleController } from '../../../packages/presentation/runtime/live-idle.mjs';
import { createRegisteredIdlePolicy, registeredIdlePolicy } from '../../../packages/presentation/runtime/registered-idle-policy.mjs';
import { createSeedProject, addDealer, validateProject, defaultPresentationLane, ensureSeedEvent } from '../../../packages/presentation/contracts/studio-model.mjs';
import { captureFrozenPresentation, assertCapturedPresentationMedia } from '../../../packages/presentation/server/frozen-presentation-capture.mjs';
import { createFrozenDealerPresentationContext } from '../../../packages/presentation/server/frozen-dealer-presentation.mjs';
import { assertFrozenMediaPreconditions } from '../../../packages/presentation/server/frozen-dealer-idle.mjs';
import { encodePresentationPackage, decodePresentationPackage } from '../../../packages/presentation/server/presentation-package.mjs';
import { validatePresentationPackage } from '../../../packages/presentation/contracts/presentation-layers.mjs';
import { frozenPlaybackProject, mergeFrozenDealerPlayback } from '../../../packages/presentation/contracts/frozen-dealer-playback.mjs';
import { selectPresentation } from '../../../services/game/presentation/presentation-selection.mjs';
import {recordedSpeechIdentity,recordedSpeechForVideo} from '../../../packages/presentation/contracts/recorded-speech.mjs';
import {bindSpeechSlotStandard, OTHER_SPEECH_SLOT_IDS} from '../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import {createHash} from 'node:crypto';
import {createPresentationApi} from '../../../services/game/presentation/presentation-api.mjs';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {dealerPersonaProfileView} from '../../../packages/presentation/contracts/dealer-chat-persona.mjs';
import {dealerPersonaRevision} from '../../../packages/director/engine.mjs';
import {mergePresentation} from '../../../apps/studio/lib/rooms/presentation-room-api.mjs';
import {roomPresentationEffect} from '../../../packages/presentation/server/room-game-publication.mjs';

test('published persona remains pinned through package encoding and frozen project reconstruction',async()=>{
  const input=fixture(),dealer=input.snapshot.projectDocument.value.dealers.find(d=>d.id==='linnea');
  dealer.personaProfile={...dealerPersonaProfileView(dealer).profile,persona:'Lugn och vänlig.',presentationStyle:'En diskret nickning.'};
  const expected=structuredClone(dealer.personaProfile);
  const frozen=decodePresentationPackage(encodePresentationPackage(captureFrozenPresentation(input).presentation));
  const copied=frozen.registeredDealers.find(d=>d.id==='linnea');
  assert.deepEqual(copied.personaProfile,expected);assert.equal(copied.personaRevision,dealerPersonaRevision('Linnea',expected));
  dealer.personaProfile.persona='Nytt utkast.';
  const {service}=serviceFor(frozen),resolved=await service.resolve(context);
  assert.deepEqual(resolved.project.dealers.find(d=>d.id==='linnea').personaProfile,expected);
  const old=structuredClone(frozen);for(const row of old.registeredDealers){delete row.personaProfile;delete row.personaRevision;}
  const legacy=await serviceFor(old).service.resolve(context);
  assert.equal(legacy.project.dealers.find(d=>d.id==='linnea').personaProfile,undefined);
  const changed=captureFrozenPresentation(input).presentation;
  assert.throws(()=>mergeFrozenDealerPlayback(frozen,changed,{registeredDealers:changed.registeredDealers}),{code:'studio_shared_dealer_playback_conflict'});
});

const uuid = n => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
function record(dealerId, eventId, n, situation = '') {
  const id = uuid(n), sha256 = n.toString(16).padStart(64, '0');
  return { id, sha256, size: 4096, contentType: 'video/mp4',
    pathname: 'croupier/media/dealers/' + dealerId + '/review/uploads/' + id + '/' + sha256 + '.mp4',
    classification: { dealerId, eventId, kind: eventId.startsWith('speak.') ? 'speech' : eventId.startsWith('deal.') ? 'action' : 'idle',
      role: 'standard', situation, label: dealerId + ' ' + eventId, notes: '',
      compositing: { mode: 'green-screen', threshold: .2, softness: .1, despill: 0 } } };
}
function fixture({ secondDealer = false } = {}) {
  let project = addDealer(createSeedProject(), 'linnea', 'Linnea');
  if (secondDealer) project = addDealer(project, 'nora', 'Nora');
  project.lanes = [defaultPresentationLane('linnea')];
  const lane = project.lanes[0]; lane.id = 'johns-linnea'; lane.dealers = secondDealer ? ['linnea', 'nora'] : ['linnea'];
  lane.layers.dealer = {enabled:true, default:'linnea', allowed:[...lane.dealers]};
  const media = [record('linnea','idle.ready',1), record('linnea','speak.goodluck',2,'goodluck')];
  if (secondDealer) media.push(record('nora','idle.ready',3), record('nora','speak.goodluck',4,'goodluck'));
  for (const row of media) project.lines.find(line => line.dealerId === row.classification.dealerId && line.eventId === row.classification.eventId).variants[0].videoGenerationId = row.id;
  const inventory = {families:[],videos:media.map(row => ({id:row.id,sha256:row.sha256,bytes:row.size,dealer:row.classification.dealerId,
    available:true, integrity:'verified', classification:structuredClone(row.classification)}))};
  return {snapshot:{projectDocument:{kind:'project',revision:project.revision,value:project},
    administrationDocument:{kind:'administration',revision:'admin-1',value:{rooms:[]}},
    mediaRows:media.map(row => ({...row,revision:'media-1'}))}, inventory, selectedLaneIds:[lane.id], requiredIdleDealerIds:['linnea']};
}
function serviceFor(presentation) {
  const saved = {operator:{id:'north-id',slug:'north',status:'active'},
    package:{operatorId:'north-id',revision:7,lanes:['johns-linnea'],tables:['room-linnea'],rooms:[],frozen:presentation},
    administration:{rooms:[{schemaVersion:2,id:'room-linnea',name:'Linnea',operatorId:'north-id',presentationLaneId:'johns-linnea',gameLaneId:'portrait-linnea',state:'live'}],
      gameLanes:[{schemaVersion:1,id:'portrait-linnea',label:'Linnea',dealer:'linnea',renderer:'portrait-video',mediaCollection:'linnea-presentation'}]}};
  saved.package.rooms = saved.administration.rooms;
  const served = [];
  return {saved,served,service:createFrozenDealerPresentationContext({readCurrentContext:async () => structuredClone(saved),
    readPresentation:pack => validatePresentationPackage(pack.frozen),
    privateMedia:async (row,request) => {served.push(row);return new Response(request.method==='HEAD'?null:'bytes',{status:request.headers.has('range')?206:200,headers:{ETag:`"sha256-${row.sha256}"`}});}})};
}
const context = {operatorSlug:'north',roomId:'room-linnea',packageRevision:7,dealerId:'linnea'};

test('frozen embedded source measurement survives inventory, published selection and the player approval gate',async()=>{
  const input=fixture(),row=input.snapshot.mediaRows[1],metadata={schemaVersion:2,sourceKind:'embedded-mp4-av',dealerId:'linnea',lineId:'goodluck',
    takeId:'goodluck_1',language:'sv',exactText:'Lycka till.',videoSha256:row.sha256,fps:24,frameCount:72,videoTrackId:1,audioTrackId:2,
    entryPose:'VILA',exitPose:'VILA',source:{status:'pending'},review:{status:'pending'}};
  const identity=recordedSpeechIdentity(metadata),proof=status=>({status,by:'fixture-reviewer',at:'2026-10-26T00:00:00.000Z',identity:structuredClone(identity)});
  metadata.source=proof('verified-embedded-av');metadata.review=proof('approved');row.classification.recordedSpeech=metadata;
  row.mediaTiming={schemaVersion:1,mediaId:row.id,sha256:row.sha256,size:row.size,
    recordedSpeechIdentitySha256:createHash('sha256').update(JSON.stringify(identity)).digest('hex'),
    video:{trackId:1,frameCount:72,fps:24,firstPtsUs:0,lastPtsUs:2958333,endUs:3000000},
    audio:[{trackId:2,firstPtsUs:0,endUs:3000000}],endUs:3000000,audioTailUs:0};
  input.inventory.videos[1].classification=structuredClone(row.classification);
  const {service}=serviceFor(captureFrozenPresentation(input).presentation),resolved=await service.resolve(context);
  const owned=resolved.inventory.videos.find(video=>video.id===row.id),selection={dealerId:'linnea',lineId:'goodluck',language:'sv',takeId:'goodluck_1'};
  assert.equal(owned.contentType,'video/mp4');assert.deepEqual(owned.mediaTiming,row.mediaTiming);
  assert.deepEqual(recordedSpeechForVideo(owned,selection),metadata);
  const api=createPresentationApi({db:{prepare:()=>({get:()=>undefined})},env:{},frozenDealerContext:service});
  const req=Readable.from([JSON.stringify({dealerId:'linnea',mode:'off',version:1,event:{type:'speak',line:'goodluck'},presentationContext:context})]);
  Object.assign(req,{method:'POST',headers:{},url:'/api/presentation/select'});
  const res=new EventEmitter();res.writableEnded=false;res.writeHead=code=>res.status=code;res.end=raw=>{res.body=JSON.parse(raw);res.writableEnded=true;};
  await api(req,res,'/api/presentation/select','fixture-player');assert.equal(res.status,200,JSON.stringify(res.body));
  assert.deepEqual(recordedSpeechForVideo(res.body.video,selection),metadata);assert.deepEqual(res.body.video.mediaTiming,row.mediaTiming);
  const config=await service.configuration(context);assert.deepEqual(recordedSpeechForVideo(config.inventory.videos.find(video=>video.id===row.id),selection),metadata);
  const original=await serviceFor(captureFrozenPresentation(fixture()).presentation).service.resolve(context);
  for(const video of original.inventory.videos)for(const key of ['contentType','mediaTiming'])assert.equal(Object.hasOwn(video,key),false,'historical inventory is unchanged');
});

test('schema3 idle and exact event URLs revalidate original bytes without altering frozen speech metadata',async()=>{
  const presentation=captureFrozenPresentation(fixture()).presentation, before=structuredClone(presentation);
  const f=serviceFor(presentation);
  const config=await f.service.configuration(context);
  for(const descriptor of [config.dealerIdle.linnea,...config.inventory.videos]) {
    const url='https://game.invalid'+descriptor.src;
    const first=await f.service.response(new Request(url,{headers:{range:'bytes=0-4'}}));
    assert.equal(first.status,206); assert.equal(await first.text(),'bytes');
    assert.equal(first.headers.get('cache-control'),'private, no-cache, must-revalidate');
    const repeated=await f.service.response(new Request(url,{headers:{'if-none-match':first.headers.get('etag')}}));
    assert.equal(repeated.status,304); assert.equal(await repeated.text(),'');
  }
  assert.deepEqual(presentation,before);
  const served=f.served.length;f.saved.package.rooms[0].state='preview';
  const withdrawn=await f.service.response(new Request('https://game.invalid'+config.inventory.videos[0].src,
    {headers:{'if-none-match':`"sha256-${config.inventory.videos[0].sha256}"`}}));
  assert.equal(withdrawn.status,404);assert.equal(f.served.length,served);
});

test('a frozen idle clip keeps its measured placement in the configuration and the exact event URL',async()=>{
  const sourceFit={schemaVersion:1,plane:{width:1080,height:1920,fps:24},lead:1,cuts:[1],fits:[[0.9681,17,14],[0.9893,5.7,8]]};
  const input=fixture(),row=input.snapshot.mediaRows[0];
  row.classification.sourceFit=structuredClone(sourceFit);input.inventory.videos[0].classification.sourceFit=structuredClone(sourceFit);
  const {service}=serviceFor(captureFrozenPresentation(input).presentation),frozen=await service.resolve(context);
  assert.deepEqual((await service.configuration(context)).dealerIdle.linnea.sourceFit,sourceFit,'publicIdle in the configuration');
  const projected=service.publicVideo(frozen,row.id);assert.deepEqual(projected.sourceFit,sourceFit,'publicIdle for the idle URL');
  projected.sourceFit.fits[0][0]=2;assert.equal(service.publicVideo(frozen,row.id).sourceFit.fits[0][0],0.9681,'a copy, not the frozen record');
  assert.equal(Object.hasOwn(service.publicVideo(frozen,input.snapshot.mediaRows[1].id),'sourceFit'),false);
});

function pendingRecording(row, exactText = 'Lycka till.') {
  return {schemaVersion:1,dealerId:row.classification.dealerId,lineId:row.classification.situation,
    takeId:row.classification.situation+'_sv_1',language:'sv',exactText,
    videoSha256:row.sha256,audioSha256:'b'.repeat(64),indexSha256:'c'.repeat(64),fps:24,frameCount:72,audioDelayMs:0,
    entryPose:'VILA',exitPose:'VILA',calibrationRevision:'fixture-v1',recording:{status:'pending'},review:{status:'pending'}};
}

test('publication omits unverified recordings from its copy, preserving draft bindings and media preconditions', () => {
  const input=fixture(), row=input.snapshot.mediaRows[1];
  row.classification.recordedSpeech=pendingRecording(row);
  input.inventory.videos[1].classification=structuredClone(row.classification);
  const line=input.snapshot.projectDocument.value.lines.find(row=>row.dealerId==='linnea'&&row.eventId==='speak.goodluck');
  line.variants.push({...structuredClone(line.variants[0]),id:'linnea.speak.goodluck.variant1',label:'Alternative',priority:10});
  const before=structuredClone(input), captured=captureFrozenPresentation(input);
  assert.deepEqual(input,before);
  assert.equal(captured.presentation.schemaVersion,3);
  assert.equal(captured.presentation.playback.media.some(media=>media.id===row.id),false);
  assert.ok(captured.presentation.playback.lines.find(row=>row.dealerId===line.dealerId&&row.eventId===line.eventId).variants.every(variant=>variant.videoGenerationId===null));
  assert.deepEqual(captured.mediaPreconditions.find(item=>item.id===row.id).record.classification.recordedSpeech,row.classification.recordedSpeech);
  assertFrozenMediaPreconditions(captured.mediaPreconditions,input.snapshot.mediaRows);
  input.snapshot.mediaRows[1].revision='media-2';
  assert.throws(()=>assertFrozenMediaPreconditions(captured.mediaPreconditions,input.snapshot.mediaRows),{code:'studio_conflict'});
});

test('pending recording projection still rejects unavailable, mismatched or malformed snapshot evidence', () => {
  for(const mutate of [
    input=>{input.inventory.videos[1].available=false;},
    input=>{input.inventory.videos[1].sha256='f'.repeat(64);},
    input=>{input.snapshot.mediaRows[1].classification.recordedSpeech.videoSha256='f'.repeat(64);},
    input=>{input.snapshot.mediaRows[1].classification.recordedSpeech.recording={status:'pending',by:'unexpected'};},
  ]) {
    const input=fixture(),row=input.snapshot.mediaRows[1];
    row.classification.recordedSpeech=pendingRecording(row);
    input.inventory.videos[1].classification=structuredClone(row.classification);
    mutate(input);
    assert.throws(()=>captureFrozenPresentation(input));
  }
});

test('pending optional speech slots add no bytes to the schema3 package and keep drafts intact', () => {
  const input=fixture(), baseline=captureFrozenPresentation(input).presentation;
  for(const [index,situation] of OTHER_SPEECH_SLOT_IDS.entries()) {
    const row=record('linnea','speak.other',index+10,situation);
    const exactText=Array.from({length:16},(_,part)=>createHash('sha256').update(`${situation}:${part}`).digest('hex')).join('').slice(0,1000);
    row.classification.recordedSpeech=pendingRecording(row,exactText);
    input.snapshot.mediaRows.push({...row,revision:'media-1'});
    input.inventory.videos.push({id:row.id,sha256:row.sha256,bytes:row.size,dealer:'linnea',available:true,classification:structuredClone(row.classification)});
    input.snapshot.projectDocument.value=bindSpeechSlotStandard(input.snapshot.projectDocument.value,
      {dealerId:'linnea',eventId:'speak.other',situation,videoId:row.id});
  }
  const before=structuredClone(input),captured=captureFrozenPresentation(input),encoded=encodePresentationPackage(captured.presentation);
  assert.deepEqual(input,before);
  assert.equal(captured.presentation.schemaVersion,3);
  assert.deepEqual(encoded,encodePresentationPackage(baseline));
  assert.ok(encoded.data.length<7400);
  assert.equal(captured.presentation.playback.lines.find(row=>row.dealerId==='linnea'&&row.eventId==='speak.other').variants.length,1);
  assert.equal(captured.mediaPreconditions.length,input.snapshot.mediaRows.length);
  assert.deepEqual(decodePresentationPackage(encoded),baseline);
});

test('frozen recorded speech preserves complete exact metadata and cannot select pending or rejected recordings',async()=>{
  for(const status of ['approved','pending','rejected']){
    const input=fixture(),row=input.snapshot.mediaRows[1];
    const metadata={schemaVersion:1,dealerId:'linnea',lineId:'goodluck',takeId:'goodluck_sv_1',language:'sv',exactText:'Lycka till.',
      videoSha256:row.sha256,audioSha256:'b'.repeat(64),indexSha256:'c'.repeat(64),fps:24,frameCount:72,audioDelayMs:0,
      entryPose:'VILA',exitPose:'VILA',calibrationRevision:'fixture-v1',recording:{status:'pending'},review:{status:'pending'}};
    const proof={by:'fixture-reviewer',at:'2026-10-14T00:00:00.000Z',identity:recordedSpeechIdentity(metadata)};
    metadata.recording={status:'verified-recording',...structuredClone(proof)};
    if(status!=='pending')metadata.review={status,...structuredClone(proof)};
    row.classification.recordedSpeech=metadata;input.inventory.videos[1].classification.recordedSpeech=structuredClone(metadata);
    const {service}=serviceFor(captureFrozenPresentation(input).presentation),frozen=await service.resolve(context);
    const projected=service.publicVideo(frozen,row.id);assert.deepEqual(projected.recordedSpeech,metadata);
    projected.recordedSpeech.exactText='Changed';assert.equal(service.publicVideo(frozen,row.id).recordedSpeech.exactText,'Lycka till.');
    const api=createPresentationApi({db:{prepare:()=>({get:()=>undefined})},env:{},frozenDealerContext:service,recordedSpeechPreview:true});
    const req=Readable.from([JSON.stringify({dealerId:'linnea',mode:'rules',version:1,event:{type:'speak',line:'goodluck'},presentationContext:context,recordedSpeechPreview:true})]);
    req.method='POST';req.headers={};req.url='/api/presentation/select?rehearsal=1';
    const res=new EventEmitter();res.writableEnded=false;res.writeHead=code=>res.status=code;res.end=raw=>{res.body=JSON.parse(raw);res.writableEnded=true;};
    await api(req,res,'/api/presentation/select','studio-preview:10000000-0000-4000-8000-000000000001');assert.equal(res.status,200,JSON.stringify(res.body));
    if(status==='approved'){
      assert.equal(res.body.video.id,row.id);assert.deepEqual(res.body.video.recordedSpeech,metadata);assert.equal(res.body.standard.id,row.id);
    }else{
      assert.equal(res.body.video,null);assert.equal(res.body.standard,null);assert.equal(res.body.videoGenerationId,null);
      assert.equal(res.body.decision.media.reason,'recorded_speech_unavailable');
    }
  }
});

test('published 16-event packages remain readable after the optional shoe slot is added', async () => {
  const current = captureFrozenPresentation(fixture({secondDealer:true})).presentation;
  const legacy = structuredClone(current);
  legacy.playback.lines = legacy.playback.lines.filter(line => line.eventId !== 'transition.shoe');
  const used = new Set(legacy.playback.lines.flatMap(line => line.variants.map(variant => variant.assetId)));
  legacy.playback.assets = legacy.playback.assets.filter(asset => used.has(asset.id));
  const before = JSON.stringify(legacy);
  const encoded = encodePresentationPackage(legacy);
  assert.deepEqual(decodePresentationPackage(encoded), legacy);
  assert.equal(JSON.stringify(legacy), before);
  const frozen = frozenPlaybackProject(legacy.playback, {registeredDealers:legacy.registeredDealers,projectRevision:legacy.projectRevision});
  assert.equal(frozen.events.length, 16);
  assert.equal(frozen.lines.length, 32);
  assert.equal(frozen.lines.find(line => line.dealerId === 'linnea' && line.eventId === 'speak.goodluck').variants[0].videoGenerationId, uuid(2));
  const service = serviceFor(legacy).service;
  assert.equal((await service.resolve(context)).dealer.id, 'linnea');
  const newFrozen = frozenPlaybackProject(current.playback, {registeredDealers:current.registeredDealers,projectRevision:current.projectRevision});
  assert.equal(newFrozen.events.length, 17);
  const damaged = structuredClone(legacy);
  damaged.playback.lines = damaged.playback.lines.filter(line => !(line.dealerId === 'linnea' && line.eventId === 'speak.goodluck'));
  assert.throws(() => validatePresentationPackage(damaged), /studio_invalid_presentation/);
});

test('v3 freezes own exact event binding and policy; later live edits cannot change shared selection', async () => {
  const input = fixture(), project = input.snapshot.projectDocument.value;
  project.triggers.push({id:'linnea.goodluck',label:'Good luck',category:'deterministic',path:'event.line',op:'eq',value:'goodluck'});
  const line = project.lines.find(row => row.dealerId==='linnea' && row.eventId==='speak.goodluck');
  line.variants.push({...structuredClone(line.variants[0]),id:'linnea.speak.goodluck.variant1',priority:50,triggerIds:['linnea.goodluck'],selection:{rules:true,model:false,random:false}});
  const captured = captureFrozenPresentation(input), envelope = encodePresentationPackage(captured.presentation);
  assert.equal(captured.presentation.schemaVersion,3); assert.ok(envelope.data.length<6500);
  assert.equal(captured.mediaPreconditions.length,2);
  line.variants[1].selection.rules=false; input.inventory.videos=[]; input.snapshot.mediaRows[1].classification.label='Changed';
  const decoded = decodePresentationPackage(envelope), {service} = serviceFor(decoded), frozen = await service.resolve(context);
  assert.equal(frozen.project.lines.filter(row => ['astrid','vera','amira','mei'].includes(row.dealerId)).every(row => row.variants.every(v => v.videoGenerationId===null)),true);
  const result = await selectPresentation({project:frozen.project,dealerId:'linnea',eventId:'speak.goodluck',sourceEvent:{type:'speak',line:'goodluck'},mode:'rules'}, {videoRegistry:frozen.inventory});
  assert.equal(result.videoGenerationId,uuid(2)); assert.equal(result.variant.id,'linnea.speak.goodluck.variant1');
  const video=service.publicVideo(frozen,result.videoGenerationId);
  assert.equal(video.sha256,decoded.playback.media.find(row=>row.id===uuid(2)).sha256);
  assert.match(video.src,/registered-video\/north\/room-linnea\/7\/linnea\//);
  assert.equal(JSON.stringify(video).includes('pathname'),false);
});

test('exact position mismatch skips video while matching server event uses own frozen film', async () => {
  const input=fixture(), project=input.snapshot.projectDocument.value, row=record('linnea','deal.player.centre',5,'box3');
  input.snapshot.mediaRows.push({...row,revision:'media-1'}); input.inventory.videos.push({id:row.id,sha256:row.sha256,bytes:row.size,dealer:'linnea',available:true,classification:row.classification});
  project.lines.find(line=>line.dealerId==='linnea'&&line.eventId==='deal.player.centre').variants[0].videoGenerationId=row.id;
  const {service}=serviceFor(captureFrozenPresentation(input).presentation), frozen=await service.resolve(context);
  for (const box of [3,4]) {
    const result=await selectPresentation({project:frozen.project,dealerId:'linnea',eventId:'deal.player.centre',sourceEvent:{...structuredClone(project.events.find(row=>row.id==='deal.player.centre').exampleEvent),box},mode:'off'},{videoRegistry:frozen.inventory});
    assert.equal(result.videoGenerationId,box===3?row.id:null);
    if(box===4)assert.equal(result.decision.media.reason,'position_clip_missing');
  }
});

test('all bound event media is required, byte/metadata-consistent and rechecked after provider I/O', async () => {
  for(const mutate of [
    f=>f.inventory.videos[1].available=false,
    f=>f.inventory.videos[1].sha256='f'.repeat(64),
    f=>f.inventory.videos[1].classification.situation='win',
    f=>f.snapshot.mediaRows.pop(),
    f=>f.snapshot.projectDocument.value.lines.find(row=>row.dealerId==='linnea'&&row.eventId==='speak.goodluck').variants[0].videoGenerationId='legacy:astrid/goodluck'
  ]) {
    const input=fixture();mutate(input);assert.throws(()=>captureFrozenPresentation(input),error=>error.code==='studio_media_binding_invalid');
  }
  const input=fixture(),capture=captureFrozenPresentation(input);
  const rows=structuredClone(input.snapshot.mediaRows);rows[1].classification.compositing.threshold=.5;
  await assert.rejects(assertCapturedPresentationMedia({getMedia:async id=>rows.find(row=>row.id===id)},capture.mediaPreconditions),error=>error.statusCode===409);
});

test('frozen event media transport checks live scope and revision for each GET/HEAD and refuses another own dealer', async () => {
  const f=serviceFor(captureFrozenPresentation(fixture({secondDealer:true})).presentation);
  const frozen=await f.service.resolve(context), own=f.service.publicVideo(frozen,uuid(2));
  assert.equal(f.service.publicVideo(frozen,uuid(4)),null);
  assert.equal((await f.service.response(new Request('https://game.invalid'+own.src,{headers:{Range:'bytes=0-10'}}))).status,206);
  assert.equal(f.served[0].sha256,own.sha256);
  assert.equal((await f.service.response(new Request('https://game.invalid'+own.src,{method:'HEAD'}))).status,200);
  assert.equal((await f.service.response(new Request('https://game.invalid'+own.src.replace(uuid(2),uuid(4))))).status,404);
  assert.equal((await f.service.response(new Request('https://game.invalid'+own.src+'?url=foreign'))).status,400);
  f.saved.package.revision++;
  assert.equal((await f.service.response(new Request('https://game.invalid'+own.src))).status,409);
  assert.equal(f.served.length,2);
});

test('v3 permits another allowed own dealer in the same portrait room, with complete frozen selection inventory', async () => {
  const f=serviceFor(captureFrozenPresentation(fixture({secondDealer:true})).presentation), frozen=await f.service.resolve({...context,dealerId:'nora'});
  assert.equal(frozen.record.id,uuid(3));assert.equal(frozen.inventory.videos.length,4);
  const result=await selectPresentation({project:frozen.project,dealerId:'nora',eventId:'speak.goodluck',sourceEvent:{type:'speak',line:'goodluck'},mode:'off'},{videoRegistry:frozen.inventory});
  assert.equal(result.videoGenerationId,uuid(4));
  await assert.rejects(f.service.resolve({...context,dealerId:'unknown'}),error=>error.statusCode===404);
});

test('portable v3 decode rejects unknown or cross-event media, changed policy, accessors and idle mismatch', () => {
  const source=captureFrozenPresentation(fixture()).presentation;let reads=0;
  for(const mutate of [
    p=>p.playback.media.pop(),
    p=>p.playback.media.push(structuredClone(p.playback.media[0])),
    p=>p.playback.lines[0].variants[0].triggerIds=['missing'],
    p=>p.playback.lines[0].dealerId='astrid',
    p=>p.playback.media[1].classification.dealerId='nora',
    p=>p.playback.media.find(row=>row.id===uuid(2)).classification.eventId='idle.ready',
    p=>p.playback.lines.find(row=>row.eventId==='idle.ready').variants[0].videoGenerationId=null,
    p=>Object.defineProperty(p.playback.lines[0],'dealerId',{enumerable:true,get(){reads++;return 'linnea';}})
  ]) {const changed=structuredClone(source);mutate(changed);assert.throws(()=>validatePresentationPackage(changed));}
  assert.equal(reads,0);
});

test('room merge preserves old frozen policy, conflicts for a shared retained dealer, permits replacement otherwise', () => {
  const old=captureFrozenPresentation(fixture()).presentation,newer=structuredClone(old);
  newer.playback.lines.find(row=>row.eventId==='speak.goodluck').variants[0].label='Updated baseline';
  assert.throws(()=>mergeFrozenDealerPlayback(old,newer,{registeredDealers:newer.registeredDealers,preservedDealerIds:['linnea']}));
  const merged=mergeFrozenDealerPlayback(old,newer,{registeredDealers:newer.registeredDealers,preservedDealerIds:[]});
  assert.equal(merged.lines.find(row=>row.eventId==='speak.goodluck').variants[0].label,'Updated baseline');
  assert.deepEqual(mergeFrozenDealerPlayback(old,old,{registeredDealers:old.registeredDealers}),old.playback);
});

// Dealer kommer in / går ut (v46) reaches a package through one dealer's saved lines. Captures frozen before
// the slot existed must still merge with it: an empty slot blocks neither play nor publication.
test('a capture that adopted Dealer kommer in / går ut merges with captures taken before the slot existed', () => {
  const before = captureFrozenPresentation(fixture({ secondDealer: true })).presentation;
  const adoptedInput = fixture(); adoptedInput.snapshot.projectDocument.value = ensureSeedEvent(adoptedInput.snapshot.projectDocument.value, 'transition.scene');
  const adopted = captureFrozenPresentation(adoptedInput).presentation;
  assert.ok(adopted.playback.lines.some(row => row.eventId === 'transition.scene'), 'the adopting capture carries the empty slot');
  assert.ok(!before.playback.lines.some(row => row.eventId === 'transition.scene'));
  // Another retained dealer (nora) frozen without the slot: the merged package completes her empty line on read.
  const registry = [before.registeredDealers.find(row => row.id === 'nora'), ...adopted.registeredDealers];
  const merged = mergeFrozenDealerPlayback(before, adopted, { registeredDealers: registry, preservedDealerIds: ['nora'] });
  assert.equal(merged.lines.some(row => row.dealerId === 'nora' && row.eventId === 'transition.scene'), false, 'nora\'s frozen lines are kept as they were');
  const project = frozenPlaybackProject(merged, { registeredDealers: registry, projectRevision: 'merged' });
  assert.ok(project.events.some(event => event.id === 'transition.scene'));
  const noraScene = project.lines.find(row => row.dealerId === 'nora' && row.eventId === 'transition.scene');
  assert.ok(noraScene && noraScene.variants.every(variant => variant.videoGenerationId === null), 'completed empty, never invented');
  // The same dealer frozen before and after adopting the slot: an empty slot is no playback conflict.
  const linneaBefore = captureFrozenPresentation(fixture()).presentation;
  const same = mergeFrozenDealerPlayback(linneaBefore, adopted, { registeredDealers: adopted.registeredDealers, preservedDealerIds: ['linnea'] });
  assert.ok(same.lines.some(row => row.dealerId === 'linnea' && row.eventId === 'transition.scene'), 'the newer capture wins without conflict');
  assert.deepEqual(mergeFrozenDealerPlayback(adopted, linneaBefore, { registeredDealers: adopted.registeredDealers, preservedDealerIds: ['linnea'] }).lines.filter(row => row.eventId === 'transition.scene'), [], 'the older capture also merges the other way');
  // A bound entry clip is a real playback change and still conflicts for a retained dealer.
  const bound = structuredClone(adopted), scene = bound.playback.lines.find(row => row.eventId === 'transition.scene');
  const clip = record('linnea', 'transition.scene', 9, 'enter'); clip.classification.kind = 'action'; clip.classification.compositing = { mode: 'opaque' };
  scene.variants.push({ id: 'linnea.transition.scene.slot.enter', label: 'Entré', priority: 0, triggerIds: [], assetId: scene.variants[0].assetId, videoGenerationId: clip.id });
  bound.playback.media.push({ ...clip });
  assert.throws(() => mergeFrozenDealerPlayback(linneaBefore, bound, { registeredDealers: bound.registeredDealers, preservedDealerIds: ['linnea'] }), { code: 'studio_shared_dealer_playback_conflict' });
  // A historical v2 idle-only package adds a room from the adopting capture.
  const nora = before.registeredDealers.find(row => row.id === 'nora');
  const fromV2 = mergeFrozenDealerPlayback({ schemaVersion: 2, projectRevision: 'older', registeredDealers: [nora] }, adopted, { registeredDealers: [nora, ...adopted.registeredDealers], preservedDealerIds: ['nora'] });
  assert.ok(frozenPlaybackProject(fromV2, { registeredDealers: [nora, ...adopted.registeredDealers], projectRevision: 'merged-v2' }).events.some(event => event.id === 'transition.scene'));
});

test('event media CAS supports more than the dealer-count limit without weakening exact revision checks', () => {
  const rows=Array.from({length:40},(_,i)=>({...record('linnea','idle.ready',100+i),revision:'r1'}));
  const conditions=rows.map(({revision,...row})=>({id:row.id,revision,record:row}));
  assert.doesNotThrow(()=>assertFrozenMediaPreconditions(conditions,rows));
  rows.at(-1).revision='r2';assert.throws(()=>assertFrozenMediaPreconditions(conditions,rows),error=>error.statusCode===409);
});

test('v2 idle-only envelopes remain readable and do not fabricate frozen event policies', () => {
  const newer=captureFrozenPresentation(fixture()).presentation;
  const {playback,...v2}=newer;v2.schemaVersion=2;
  const decoded=decodePresentationPackage(encodePresentationPackage(v2));
  assert.equal(decoded.schemaVersion,2);assert.equal(Object.hasOwn(decoded,'playback'),false);
  assert.throws(()=>frozenPlaybackProject(undefined,{registeredDealers:newer.registeredDealers,projectRevision:newer.projectRevision}));
});


test('adding a v3 room retains a different dealer from a historical v2 idle package without inventing event bindings', async () => {
  const selected=captureFrozenPresentation(fixture()).presentation;
  const full=captureFrozenPresentation(fixture({secondDealer:true})).presentation;
  const nora=full.registeredDealers.find(row=>row.id==='nora');
  const previous={schemaVersion:2,projectRevision:'older',registeredDealers:[nora]};
  const registry=[nora,...selected.registeredDealers];
  const playback=mergeFrozenDealerPlayback(previous,selected,{registeredDealers:registry,preservedDealerIds:['nora']});
  const project=frozenPlaybackProject(playback,{registeredDealers:registry,projectRevision:'merged'});
  const noraLines=project.lines.filter(row=>row.dealerId==='nora');
  assert.equal(noraLines.find(row=>row.eventId==='idle.ready').variants[0].videoGenerationId,uuid(3));
  assert.equal(noraLines.filter(row=>row.eventId!=='idle.ready').every(row=>row.variants.every(v=>v.videoGenerationId===null)),true);
  assert.equal(playback.media.some(row=>row.id===uuid(4)),false);
});

test('own saved idle schedule drives the shared controller through automatic and OpenClaw starts, returning to baseline', async () => {
  const input=fixture(),project=input.snapshot.projectDocument.value;
  const clips=[record('linnea','idle.ready',11),record('linnea','idle.ready',12),record('linnea','idle.ready',13)];
  for(const row of clips){input.snapshot.mediaRows.push({...row,revision:'media-1'});input.inventory.videos.push({id:row.id,sha256:row.sha256,bytes:row.size,dealer:'linnea',available:true,classification:row.classification});}
  const policy=createRegisteredIdlePolicy({dealerId:'linnea',baselineVideoId:uuid(1),durationMs:10000});
  policy.variants=[
    {videoId:uuid(11),durationMs:1000,use:'automatic',automatic:{averageEveryMs:5000,jitterMs:0,cooldownMs:10000,maxPerMinute:2}},
    {videoId:uuid(12),durationMs:1000,use:'openclaw',automatic:null,description:'Friendly response'},
    {videoId:uuid(13),durationMs:1000,use:'manual',automatic:null}
  ];
  project.dealerIdlePolicies=[{dealerId:'linnea',policy}];
  const captured=captureFrozenPresentation(input);
  assert.equal(captured.mediaPreconditions.length,5);
  const {service}=serviceFor(captured.presentation),frozen=await service.resolve(context),config=await service.configuration(context);
  assert.deepEqual(config.idlePolicy,policy);assert.equal(config.inventory.families[0].dealerId,'linnea');
  assert.equal(config.inventory.videos.find(row=>row.id===uuid(11)).role,'variant');
  assert.match(config.inventory.videos.find(row=>row.id===uuid(11)).src,/registered-video/);
  assert.equal(JSON.stringify(config).includes('pathname'),false);
  assert.equal(frozen.inventory.families.length,0,'event selection keeps explicit own line bindings');
  const event=await selectPresentation({project:frozen.project,dealerId:'linnea',eventId:'speak.goodluck',sourceEvent:{type:'speak',line:'goodluck'},mode:'off'},{videoRegistry:frozen.inventory});
  assert.equal(event.videoGenerationId,uuid(2));
  let at=0;
  const controller=createLiveIdleController({policy:config.idlePolicy,inventory:config.inventory,dealerId:'linnea',now:()=>at,initialScene:{active:true}});
  let clip=controller.snapshot().clip;assert.equal(clip.videoId,uuid(1));controller.presented(clip.playId);
  at=6000;clip=controller.completed(clip.playId).clip;assert.equal(clip.videoId,uuid(11));assert.equal(clip.reason,'scheduled');
  controller.started(clip.playId);at=7000;clip=controller.completed(clip.playId).clip;assert.equal(clip.videoId,uuid(1));
  assert.equal(controller.offerVariant({videoId:uuid(13),requestId:'manual-not-advice',expiresAt:20000}),false);
  assert.equal(controller.offerVariant({videoId:uuid(12),requestId:'own-advice',expiresAt:20000}),true);
  controller.started(clip.playId);at=8000;clip=controller.completed(clip.playId).clip;assert.equal(clip.videoId,uuid(12));assert.equal(clip.reason,'openclaw');
  controller.started(clip.playId);at=9000;clip=controller.completed(clip.playId).clip;assert.equal(clip.videoId,uuid(1));
  assert.equal(controller.updateScene({actionBusy:true}).state,'blocked');
  at=50000;clip=controller.updateScene({actionBusy:false}).clip;assert.equal(clip.videoId,uuid(1));
  assert.equal(controller.updateScene({speechPlaying:true}).state,'blocked');
  assert.equal(controller.updateScene({speechPlaying:false,speechReady:true}).clip.standardBase,true);
  controller.close();
  input.snapshot.mediaRows.find(row=>row.id===uuid(11)).revision='changed';
  await assert.rejects(assertCapturedPresentationMedia({getMedia:async id=>input.snapshot.mediaRows.find(row=>row.id===id)},captured.mediaPreconditions),error=>error.statusCode===409);
});

test('own idle policy never inherits Astrid, foreign media, missing durations or a changed baseline', () => {
  const input=fixture(),project=input.snapshot.projectDocument.value;
  assert.equal(registeredIdlePolicy(project,'linnea'),null);
  for(const durationMs of [undefined,0,Infinity,61000])assert.throws(()=>createRegisteredIdlePolicy({dealerId:'linnea',baselineVideoId:uuid(1),durationMs}));
  const policy=createRegisteredIdlePolicy({dealerId:'linnea',baselineVideoId:uuid(1),durationMs:10000});
  project.dealerIdlePolicies=[{dealerId:'linnea',policy}];
  const frozen=captureFrozenPresentation(input).presentation;
  policy.base[0].videoId=uuid(99);
  assert.doesNotThrow(()=>validateProject(project),'a draft baseline edit must not delete its saved schedule');
  assert.throws(()=>captureFrozenPresentation(input),error=>error.code==='studio_dealer_idle_policy_mismatch');
  const wrong=structuredClone(frozen);wrong.playback.dealerIdlePolicies[0].policy.familyId='astrid/idle.ready/ready';
  assert.throws(()=>validatePresentationPackage(wrong));
  const foreign=structuredClone(frozen);foreign.playback.dealerIdlePolicies[0].dealerId='nora';
  assert.throws(()=>validatePresentationPackage(foreign));
  const normal=structuredClone(frozen);normal.playback.dealerIdlePolicies[0].policy.variants.push({videoId:uuid(200),durationMs:1000,use:'openclaw',automatic:null});
  assert.throws(()=>validatePresentationPackage(normal));
});


test('v3 frozen own media require a registered adapter and reject retired Amira', async () => {
  const f=serviceFor(captureFrozenPresentation(fixture()).presentation);

  const before=structuredClone(f.saved), frozen=await f.service.resolve(context);
  assert.equal(frozen.record.id,uuid(1));
  const result=await selectPresentation({project:frozen.project,dealerId:'linnea',eventId:'speak.goodluck',sourceEvent:{type:'speak',line:'goodluck'},mode:'off'},{videoRegistry:frozen.inventory});
  assert.equal(result.videoGenerationId,uuid(2));
  const own=f.service.publicVideo(frozen,result.videoGenerationId);
  assert.equal((await f.service.response(new Request('https://game.invalid'+own.src))).status,200);
  assert.deepEqual(f.saved,before);
  f.saved.administration.gameLanes[0].dealer='amira';f.saved.administration.gameLanes[0].mediaCollection='amira-presentation';
  await assert.rejects(f.service.resolve(context),error=>error.statusCode===404);
});


test('capture ignores retired global idle policy while explicit frozen dealer policies remain playable',async()=>{
  for (const explicit of [false,true]) {
  const input=fixture(),project=createSeedProject();
  project.dealerIdlePolicies=[];project.lanes=[defaultPresentationLane('astrid')];
  project.lanes[0].id='johns-linnea';
  for(const line of project.lines)for(const variant of line.variants)variant.videoGenerationId=null;
  const media=[record('astrid','idle.ready',10),record('astrid','idle.ready',11)];
  const line=project.lines.find(row=>row.dealerId==='astrid'&&row.eventId==='idle.ready');
  line.variants.find(row=>row.id===line.baselineVariantId).videoGenerationId=media[0].id;
  project.idlePolicy=createRegisteredIdlePolicy({dealerId:'astrid',baselineVideoId:media[0].id,durationMs:1000});
  project.idlePolicy.variants=[{videoId:media[1].id,durationMs:1000,use:'manual',automatic:null}];
  if(explicit)project.dealerIdlePolicies=[{dealerId:'astrid',policy:structuredClone(project.idlePolicy)}];
  input.snapshot.projectDocument={kind:'project',revision:project.revision,value:project};
  input.snapshot.mediaRows=media.map(row=>({...row,revision:'media-1'}));
  input.inventory={families:[],videos:media.map(row=>({id:row.id,sha256:row.sha256,bytes:row.size,dealer:'astrid',available:true,integrity:'verified',classification:row.classification}))};
  input.requiredIdleDealerIds=['astrid'];
  const captured=captureFrozenPresentation(input),before=structuredClone(project.idlePolicy);
  assert.deepEqual(captured.presentation.playback.dealerIdlePolicies,explicit?[{dealerId:'astrid',policy:before}]:undefined);
  project.idlePolicy.variants=[];project.dealerIdlePolicies=[];
  const f=serviceFor(captured.presentation);f.saved.administration.gameLanes[0].dealer='astrid';f.saved.administration.gameLanes[0].mediaCollection='astrid-presentation';
  const config=await f.service.configuration({...context,dealerId:'astrid'});
  assert.deepEqual(config.idlePolicy,explicit?before:null);
  assert.equal(config.inventory.videos.some(row=>row.id===media[1].id),explicit);
  }
});

// Media notes (classification.notes) are editorial and never read by the game. New captures freeze them as '',
// the reader takes both, and a package frozen earlier with notes is the same playback as a new capture.
function noted(input, lanes = 1) {
  const notes = id => `Importförslag från källa-${id} · innehållet är inte visuellt godkänt. Språk i källan: sv. Tagning 2 enligt källan.`;
  for (const row of input.snapshot.mediaRows) row.classification.notes = notes(row.id);
  for (const video of input.inventory.videos) video.classification.notes = notes(video.id);
  const project = input.snapshot.projectDocument.value;
  for (let index = 1; index < lanes; index++) {
    const lane = structuredClone(project.lanes[0]); lane.id = `johns-linnea-${index}`; lane.label = `Linnea ${index}`; project.lanes.push(lane);
  }
  input.selectedLaneIds = project.lanes.map(lane => lane.id);
  return input;
}
// The package an earlier capture wrote: every frozen media record with its registry note.
function withRegistryNotes(presentation, mediaRows) {
  const notes = new Map(mediaRows.map(row => [row.id, row.classification.notes]));
  const restore = value => {
    if (Array.isArray(value)) return value.map(restore);
    if (!value || typeof value !== 'object') return value;
    const next = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, restore(item)]));
    if (typeof next.sha256 === 'string' && next.classification && notes.has(next.id)) next.classification = {...next.classification, notes: notes.get(next.id)};
    return next;
  };
  return validatePresentationPackage(restore(structuredClone(presentation)));
}
const frozenNotes = presentation => [...presentation.playback.media, ...presentation.registeredDealers.flatMap(row => row.idle ? [row.idle] : [])].map(row => row.classification.notes);

test('a new capture freezes media without notes: smaller package, same playback, and the reader takes old and new', async () => {
  const input = noted(fixture()), captured = captureFrozenPresentation(input), slim = captured.presentation;
  assert.ok(frozenNotes(slim).length > 0 && frozenNotes(slim).every(note => note === ''), 'the package freezes no note');
  // The publication precondition still holds the whole registry row, notes included.
  assert.ok(captured.mediaPreconditions.every(row => row.record.classification.notes.length > 0));
  assert.doesNotThrow(() => assertFrozenMediaPreconditions(captured.mediaPreconditions, input.snapshot.mediaRows));
  const old = withRegistryNotes(slim, input.snapshot.mediaRows);
  assert.ok(frozenNotes(old).every(note => note.length > 0));
  const bytes = value => Buffer.byteLength(JSON.stringify(decodePresentationPackage(encodePresentationPackage(value, {allowExtended:true}))));
  assert.ok(bytes(slim) < bytes(old), 'the package is smaller');
  // The reader (the engine) accepts both and serves the same configuration.
  for (const value of [old, slim]) assert.deepEqual(decodePresentationPackage(encodePresentationPackage(value, {allowExtended:true})), value);
  assert.deepEqual(await serviceFor(slim).service.configuration(context), await serviceFor(old).service.configuration(context));
  // Merging the old package with the new capture is no shared-dealer conflict, either way round.
  assert.doesNotThrow(() => mergeFrozenDealerPlayback(old, slim, {registeredDealers: slim.registeredDealers}));
  assert.doesNotThrow(() => mergeFrozenDealerPlayback(slim, old, {registeredDealers: old.registeredDealers}));
  // A real difference is still a conflict.
  const changed = structuredClone(slim); changed.playback.lines.find(line => line.eventId === 'speak.goodluck').label = 'Ändrad';
  assert.throws(() => mergeFrozenDealerPlayback(old, changed, {registeredDealers: changed.registeredDealers}), {code:'studio_shared_dealer_playback_conflict'});
});

test('adding a room next to a package frozen with notes is no 409, and only a real change rewrites it without notes', () => {
  const input = noted(fixture({secondDealer: true}), 2), mediaRows = input.snapshot.mediaRows;
  const old = withRegistryNotes(captureFrozenPresentation(input).presentation, mediaRows);
  // The room's own lane, captured again: the preserved lane shares its dealers.
  const selected = captureFrozenPresentation({...input, selectedLaneIds: ['johns-linnea']}).presentation;
  const same = mergePresentation({marker: 'current'}, selected, old);
  assert.equal(JSON.stringify(same), JSON.stringify(old), 'nothing but notes differs: the published bytes stay');
  // A real change (here a renamed lane) rewrites the package, and the whole package drops its notes.
  const renamed = structuredClone(selected); renamed.lanes[0].label = 'Linnea VIP';
  const merged = mergePresentation({marker: 'current'}, renamed, old);
  assert.equal(merged.lanes.find(lane => lane.id === 'johns-linnea').label, 'Linnea VIP');
  assert.ok(frozenNotes(merged).every(note => note === ''));
  assert.deepEqual(validatePresentationPackage(merged), merged);
  // A room keeps its game configuration: its effect does not see the notes.
  const room = {id: 'room-linnea', operatorId: 'north-id', presentationLaneId: 'johns-linnea-1', gameLaneId: 'portrait-linnea', schemaVersion: 2, state: 'live'};
  const pack = presentation => ({operatorId: 'north-id', revision: 1, lanes: presentation.lanes.map(lane => lane.id), tables: [room.id], branding: {}});
  assert.deepEqual(roomPresentationEffect(pack(old), room, old), roomPresentationEffect(pack(merged), room, merged));
});
