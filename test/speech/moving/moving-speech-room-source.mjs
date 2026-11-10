import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createSeedProject,addDealer,defaultPresentationLane} from '../../../packages/presentation/contracts/studio-model.mjs';
import {captureFrozenPresentation} from '../../../packages/presentation/server/frozen-presentation-capture.mjs';
import {withPackagePresentation,readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {createFrozenDealerPresentationContext} from '../../../packages/presentation/server/frozen-dealer-presentation.mjs';
import {createActiveRoomPresentationContext,roomSpeechPresentation} from '../../../services/game/shared-room/shared-room-presentation-context.mjs';
import {createRoomSpeechEvidence} from '../../../services/game/speech/moving/moving-speech-evidence.mjs';
import {createMovingSpeechSourceSet} from '../../../services/game/speech/moving/moving-speech-bank.mjs';
import {prepareMovingIdleSource,prepareMovingIdlePlan} from '../../../services/game/speech/moving/moving-speech-idle-plan.mjs';
import {movingSpeechSources} from '../../../packages/presentation/runtime/moving-speech-player.mjs';
import {createMovingSourceFrames} from '../../../packages/presentation/runtime/moving-speech-source-frames.mjs';
import {movingSourceMp4} from '../../fixtures/moving-source-mp4.mjs';

// Veras bord (8 Nov 2026): the room's window config is bound to package revision 7 while the company is at 8.
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),clone=structuredClone;
const bytes=movingSourceMp4({count:24,width:1080,height:1920}),id='30000000-0000-4000-8000-000000000001',hash=sha(bytes);
function roomFixture() {
  const record={id,sha256:hash,size:bytes.length,contentType:'video/mp4',pathname:`croupier/media/dealers/nora/review/uploads/${id}/${hash}.mp4`,
    classification:{dealerId:'nora',eventId:'idle.ready',kind:'idle',role:'standard',situation:'',label:'Nora vila',notes:'',
      compositing:{mode:'green-screen',threshold:.2,softness:.1,despill:0}}};
  const capture=label=>{
    let project=addDealer(createSeedProject(),'nora','Nora');
    project.lanes=[{...defaultPresentationLane('nora'),id:'lane-nora',...(label?{label}:{})}];
    project.lines.find(line=>line.dealerId==='nora'&&line.eventId==='idle.ready').variants[0].videoGenerationId=id;
    project.dealerIdlePolicies=[{dealerId:'nora',policy:{schemaVersion:1,familyId:'nora/idle.ready/ready',base:[{videoId:id,weight:100,durationMs:1000}],variants:[]}}];
    return captureFrozenPresentation({snapshot:{projectDocument:{kind:'project',revision:project.revision,value:project},
      administrationDocument:{kind:'administration',revision:'admin-1',value:{rooms:[]}},mediaRows:[{...record,revision:'media-1'}]},
      inventory:{families:[],videos:[{id,sha256:hash,bytes:bytes.length,dealer:'nora',available:true,integrity:'verified',classification:clone(record.classification)}]},
      selectedLaneIds:['lane-nora'],requiredIdleDealerIds:['nora']}).presentation;
  };
  const room={schemaVersion:2,id:'room-b',name:'Bord B',operatorId:'north-id',presentationLaneId:'lane-nora',gameLaneId:'portrait-nora',state:'live'};
  const pack=(revision,presentation)=>({operatorId:'north-id',revision,lanes:['lane-nora'],games:['blackjack'],tables:['room-b'],rooms:[clone(room)],
    branding:withPackagePresentation({},presentation)});
  const bound=pack(7,capture(null)),current=pack(8,capture('Ny sammansättning'));
  const administration={rooms:[clone(room)],gameLanes:[{schemaVersion:1,id:'portrait-nora',label:'Nora',renderer:'portrait-video',dealer:'nora',mediaCollection:'nora-presentation'}]};
  const frozen=readPackagePresentation(bound).playback.media.find(row=>row.id===id);
  const operator={id:'north-id',slug:'north',status:'active'};
  const context={operatorSlug:'north',roomId:'room-b',packageRevision:7,dealerId:'nora'};
  // What the room's own window reader captures (shared-room-access.mjs readWindowPresentationContext).
  const captured={config:{configVersion:'room-config-00000000-0000-4000-8000-000000000002'},context,authority:{projectRevision:'project-1'},
    saved:{operator,package:bound,roomAuthorityPackage:current,administration},availability:{dealerAvailable:true,assets:[],media:[frozen]}};
  const served=[];
  const privateMedia=async(row,request)=>{served.push(row.pathname);return new Response(request.method==='HEAD'?null:bytes,{headers:{ETag:`"sha256-${row.sha256}"`,'Content-Type':'video/mp4'}});};
  return {record,frozen,bound,current,administration,operator,context,captured,served,privateMedia};
}
// A fake VideoDecoder over the fixture's [frame, 7, 9] samples.
function decoderPorts() {
  const document={createElement:()=>({getContext:()=>({drawImage(){}})})};
  const frame=(index,timestamp)=>({frame:index,timestamp,displayWidth:1080,displayHeight:1920,close(){}});
  return {document,makeFrame:input=>frame(input.frame,input.timestamp),Chunk:class{constructor(input){Object.assign(this,input);}},
    Decoder:class{constructor(init){this.init=init;this.chunks=[];}configure(){}decode(chunk){this.chunks.push(chunk);}
      async flush(){for(const chunk of this.chunks.toSorted((a,b)=>a.timestamp-b.timestamp))this.init.output(frame(chunk.data[0],chunk.timestamp));}close(){}}};
}

test('a room bound to an older revision speaks: room evidence, the player source check and the room-video bytes',async()=>{
  const f=roomFixture(),reads={capture:0,unchanged:0,media:0,project:0};
  const sourceSet=createMovingSpeechSourceSet({dealerId:'nora',clips:[{videoId:id,sha256:hash,bytes:bytes.length,fps:24,frameCount:24,width:1080,height:1920}],rest:{videoId:id,frame:7}});
  // The server side of a room answer: its own reader, captured once (shared-room-service.mjs speechPublication).
  const evidenceFor=createRoomSpeechEvidence({
    capture:async()=>{reads.capture++;return {configVersion:f.captured.config.configVersion,projectRevision:f.captured.authority.projectRevision,...await roomSpeechPresentation(f.captured,f.context)};},
    unchanged:async version=>{reads.unchanged++;return version===f.captured.config.configVersion;},
    readMedia:async()=>{reads.media++;return [{id,revision:'media-1',record:clone(f.record)}];},
    readProjectRevision:async()=>{reads.project++;return f.captured.authority.projectRevision;}});
  const evidence=await evidenceFor(id,{sourceSet});
  assert.equal(evidence.frozenContext.context.packageRevision,7);
  // What the runtime sends in ready (moving-speech-runtime.mjs: prepareMovingIdleSource, prepareMovingIdlePlan).
  const idle=prepareMovingIdleSource({frozenContext:evidence.frozenContext,sourceSet,publicVideo:evidence.publicVideo});
  const sequence=prepareMovingIdlePlan(idle,48);
  assert.match(sequence.sources[0].url,/^\/api\/presentation\/room-video\/north\/room-b\/7\/nora\/30000000-/);
  // The player's own source check (moving-speech-player.mjs) accepts the room's clip.
  assert.equal(movingSpeechSources(sequence.sources,{width:1080,height:1920}).size,1);
  // createMovingSourceFrames fetches exactly that room-video URL through the room's captured context and decodes it.
  const room=createActiveRoomPresentationContext({saved:f.captured.saved,context:f.context,availability:f.captured.availability,privateMedia:f.privateMedia});
  const fetched=[];
  const frames=createMovingSourceFrames(sequence,{...decoderPorts(),fetchImpl:async url=>{fetched.push(url);return room.response(new Request('https://game.example.invalid'+url));}});
  await frames.prefetch(0);assert.equal(frames.buffered,24);assert.equal(frames.get(0).width,1080);frames.close();
  assert.deepEqual(fetched,[sequence.sources[0].url]);assert.deepEqual(f.served,[f.frozen.pathname]);
  // The generic registered route cannot serve this revision: the company's current package is 8.
  const generic=createFrozenDealerPresentationContext({readCurrentContext:async()=>({operator:f.operator,package:f.current,administration:f.administration}),
    readPresentation:readPackagePresentation,privateMedia:f.privateMedia});
  assert.equal((await generic.response(new Request(`https://game.example.invalid/api/presentation/registered-video/north/room-b/7/nora/${id}`))).status,409);
  // The publication is captured once; every later check reads the window, the project revision and the bank rows.
  for(let k=0;k<5;k++)assert.deepEqual(await evidenceFor(id,{sourceSet}),evidence);
  assert.deepEqual(reads,{capture:1,unchanged:5,media:6,project:5});
});

test('room evidence: a moved window, a refused capture and an abort',async()=>{
  const f=roomFixture();
  const sourceSet=createMovingSpeechSourceSet({dealerId:'nora',clips:[{videoId:id,sha256:hash,bytes:bytes.length,fps:24,frameCount:24,width:1080,height:1920}],rest:{videoId:id,frame:7}});
  let window=f.captured.config.configVersion;
  const reader=(capture=async()=>({configVersion:f.captured.config.configVersion,projectRevision:'project-1',...await roomSpeechPresentation(f.captured,f.context)}))=>createRoomSpeechEvidence({capture,
    unchanged:async version=>version===window,readMedia:async()=>[{id,revision:'media-1',record:clone(f.record)}],readProjectRevision:async()=>'project-1'});
  const moved=reader();await moved(id,{sourceSet});window='room-config-00000000-0000-4000-8000-000000000003';
  await assert.rejects(moved(id,{sourceSet}),{code:'moving_speech_publication_changed'});
  // Another dealer or revision than the window's capture, and a storage failure, all read as a changed publication.
  for(const context of [{...f.context,dealerId:'linnea'},{...f.context,packageRevision:8}])
    await assert.rejects(reader(async()=>({configVersion:'x',projectRevision:'p',...await roomSpeechPresentation(f.captured,context)}))(id,{sourceSet}),{code:'moving_speech_publication_changed'});
  await assert.rejects(reader(async()=>{throw Object.assign(Error('studio_storage_unavailable'),{statusCode:503});})(id,{sourceSet}),{code:'moving_speech_publication_changed'});
  // An aborted answer stops at once with its own reason and starts no media read.
  const controller=new AbortController(),reason=Error('answer_cancelled');let media=0;
  await assert.rejects(createRoomSpeechEvidence({capture:async({signal})=>{assert.equal(signal,controller.signal);controller.abort(reason);signal.throwIfAborted();},unchanged:async()=>true,readMedia:async()=>{media++;return [];},readProjectRevision:async()=>'project-1'})(id,{sourceSet},{signal:controller.signal}),error=>error===reason);
  assert.equal(media,0);
});

const noraSources=()=>createMovingSpeechSourceSet({dealerId:'nora',clips:[{videoId:id,sha256:hash,bytes:bytes.length,fps:24,frameCount:24,width:1080,height:1920}],rest:{videoId:id,frame:7}});

test('a failed or aborted capture is not kept: the next call captures again and answers in full',async()=>{
  const f=roomFixture(),sourceSet=noraSources();let captures=0;
  const ok=async()=>({configVersion:f.captured.config.configVersion,projectRevision:'project-1',...await roomSpeechPresentation(f.captured,f.context)});
  const reader=createRoomSpeechEvidence({capture:async()=>{captures++;if(captures===1)throw Object.assign(Error('studio_storage_unavailable'),{statusCode:503});return ok();},
    unchanged:async()=>true,readMedia:async()=>[{id,revision:'media-1',record:clone(f.record)}],readProjectRevision:async()=>'project-1'});
  // A prewarm's transient 503, then the prepare's own attempt on the same reader.
  await assert.rejects(reader(id,{sourceSet}),{code:'moving_speech_publication_changed'});
  assert.equal((await reader(id,{sourceSet})).frozenContext.context.packageRevision,7);assert.equal(captures,2);
  // An abort during the first capture is not kept either.
  const controller=new AbortController(),reason=Error('prewarm_discarded');let calls=0;
  const aborted=createRoomSpeechEvidence({capture:async()=>{calls++;if(calls===1)controller.abort(reason);return ok();},
    unchanged:async()=>true,readMedia:async()=>[{id,revision:'media-1',record:clone(f.record)}],readProjectRevision:async()=>'project-1'});
  await assert.rejects(aborted(id,{sourceSet},{signal:controller.signal}),error=>error===reason);
  assert.equal((await aborted(id,{sourceSet})).projectRevision,'project-1');assert.equal(calls,2);
  // Each call checks its own clip: a mediaId outside this bank is never answered from the capture.
  await assert.rejects(reader('30000000-0000-4000-8000-000000000099',{sourceSet}),{code:'moving_speech_publication_changed'});
});

test('after admission a retired dealer or an archived bank clip changes the room evidence, as solo',async()=>{
  const f=roomFixture(),sourceSet=noraSources();let project='project-1',row={id,revision:'media-1',record:clone(f.record)};
  const reader=createRoomSpeechEvidence({capture:async()=>({configVersion:f.captured.config.configVersion,projectRevision:'project-1',...await roomSpeechPresentation(f.captured,f.context)}),
    unchanged:async()=>true,readMedia:async()=>[clone(row)],readProjectRevision:async()=>project});
  const first=await reader(id,{sourceSet});
  // Retiring the dealer saves the project: the runtime's comparison sees another revision and stops.
  project='project-2';assert.notEqual((await reader(id,{sourceSet})).projectRevision,first.projectRevision);
  project='project-1';
  // A rewritten registry row gives other references; an archived or deleted bank clip is refused outright.
  row={id,revision:'media-2',record:clone(f.record)};
  assert.notDeepEqual((await reader(id,{sourceSet})).mediaReferences,first.mediaReferences);
  row={id,revision:'media-3',record:{...clone(f.record),classification:{...f.record.classification,archived:true}}};
  await assert.rejects(reader(id,{sourceSet}),{code:'moving_speech_publication_changed'});
  row={id,revision:'media-4',record:{...clone(f.record),deletion:{state:'pending',requestedAt:'2026-11-08T00:00:00.000Z'}}};
  await assert.rejects(reader(id,{sourceSet}),{code:'moving_speech_publication_changed'});
});

test('the answer signal reaches the evidence queries: none is sent after an abort and a late result is dropped',async()=>{
  const {createSignalledQuery}=await import('../../../services/game/speech/moving/moving-speech-evidence.mjs');
  const sent=[],controller=new AbortController(),reason=Error('answer_cancelled');
  const query=createSignalledQuery(async(text,values)=>{sent.push(text);return {rows:[values]};});
  assert.deepEqual((await query('SELECT 1',[1],{signal:controller.signal})).rows,[[1]]);
  controller.abort(reason);await assert.rejects(query('SELECT 2',[2],{signal:controller.signal}),error=>error===reason);
  assert.deepEqual(sent,['SELECT 1']);
  const late=new AbortController();
  const slow=createSignalledQuery(async()=>{late.abort(reason);return {rows:[]};});
  await assert.rejects(slow('SELECT 3',[],{signal:late.signal}),error=>error===reason);
});

// Preload (10 Nov 2026): a job without a table reserves with the bank's own evidence; the question that takes the job
// over reads its room's publication and must find the same project revision and the same references.
test('a preload\'s bank evidence is the room evidence without the publication: same revision, same references, same refusals',async()=>{
  const {movingBankEvidence}=await import('../../../services/game/speech/moving/moving-speech-evidence.mjs');
  const f=roomFixture(),sourceSet=noraSources(),rows=()=>[{id,revision:'media-1',record:clone(f.record)}];
  const room=await createRoomSpeechEvidence({capture:async()=>({configVersion:f.captured.config.configVersion,projectRevision:'project-1',...await roomSpeechPresentation(f.captured,f.context)}),
    unchanged:async()=>true,readMedia:async()=>rows(),readProjectRevision:async()=>'project-1'})(id,{sourceSet});
  const preload=movingBankEvidence({projectRevision:'project-1'},rows(),{sourceSet});
  assert.deepEqual(Object.keys(preload).sort(),['mediaReferences','projectRevision'],'no frozen context: a preload shows nothing');
  assert.equal(preload.projectRevision,room.projectRevision);assert.deepEqual(preload.mediaReferences,room.mediaReferences);
  // A rewritten row gives other references (the question is then not the preload's); a missing, archived or foreign clip is refused.
  assert.notDeepEqual(movingBankEvidence({projectRevision:'project-1'},[{id,revision:'media-2',record:clone(f.record)}],{sourceSet}).mediaReferences,room.mediaReferences);
  assert.throws(()=>movingBankEvidence({projectRevision:'project-1'},[],{sourceSet}),/moving_speech_bank_source_missing/);
  assert.throws(()=>movingBankEvidence({projectRevision:'project-1'},
    [{id,revision:'media-3',record:{...clone(f.record),classification:{...f.record.classification,archived:true}}}],{sourceSet}));
  assert.throws(()=>movingBankEvidence({projectRevision:null},rows(),{sourceSet}),{code:'moving_speech_publication_changed'});
});
