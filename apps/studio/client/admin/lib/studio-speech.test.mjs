import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {recordedSpeechIdentity} from '../../../../../packages/presentation/contracts/recorded-speech.mjs';
import {applyStudioSpeechProfile,studioSpeechMediaUrl,studioRecordedSpeech,studioRecordedSpeechGroups,studioRecordedSpeechGameLineIds,studioRecordedSpeechStatus,studioRecordedSpeechPreferredTake,studioGeneratedSpeechAvailable} from '../../../../../packages/presentation/contracts/studio-speech.mjs';
import {NATIVE_ROOM_SPEECH_SLOTS} from '../../../../../packages/presentation/contracts/native-room-game-budget.mjs';
import {addDealer,createEmptyProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {speechSlotStandard} from '../../../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import {initialDealerVoiceDraft,dealerVoiceDraft,dealerVoicePreset} from '../../../../../packages/presentation/contracts/dealer-voice-catalog.mjs';

test('confirmed original voice defaults preserve saved choices and refuse ambiguous or approximate names',()=>{
  for(const [dealer,id] of [[{id:'dragge'},'dragge'],[{id:'body-7',label:' DRAGAN '},'dragge'],[{id:'dragan'},'dragge'],[{id:'body-8',label:'Dragge'},'dragge']]) {
    assert.deepEqual(initialDealerVoiceDraft(dealer,null),dealerVoiceDraft(dealerVoicePreset(id)));
    const own={provider:'elevenlabs',voiceId:'explicit-own-voice',modelId:'own-model'};
    assert.deepEqual(initialDealerVoiceDraft(dealer,own),dealerVoiceDraft(own));
  }
  for(const dealer of [undefined,{id:'astrid'},{id:'astrid',label:'Dragge'},{id:'body-7',label:'Dragge copy'},{id:'unknown'}])assert.deepEqual(initialDealerVoiceDraft(dealer,null),dealerVoiceDraft(null));
});


test('generated speech availability requires the saved enabled profile for every dealer',()=>{
  for(const id of ['astrid','viktoria','paow','dragan']){
    assert.equal(studioGeneratedSpeechAvailable({dealers:[{id}]},id),false);
    assert.equal(studioGeneratedSpeechAvailable({dealers:[{id,speechProfile:{state:'preparation'}}]},id),false);
    assert.equal(studioGeneratedSpeechAvailable({dealers:[{id,speechProfile:{state:'enabled'}}]},id),true);
  }
  assert.equal(studioGeneratedSpeechAvailable({dealers:[]},'missing'),false);
});
test('profile edit keeps exact dealer-bound source hash and excludes credentials',()=>{
  const project={dealers:[{id:'astrid'},{id:'paow'}]},video={id:'own-idle',dealer:'paow',available:true,integrity:'verified',bytes:100,sha256:'a'.repeat(64),duration:3};
  const profile={schemaVersion:2,state:'preparation',voice:{provider:'elevenlabs',voiceId:'own-voice',modelId:'eleven_v3'},reference:{kind:'video-frame',videoId:video.id,sha256:video.sha256,offsetMs:200}};
  const result=applyStudioSpeechProfile(project,{videos:[video]},'paow',profile);assert.equal(project.dealers[1].speechProfile,undefined);assert.equal(result.dealers[0],project.dealers[0]);assert.deepEqual(result.dealers[1].speechProfile,profile);
  for(const patch of [{dealer:'astrid'},{sha256:'b'.repeat(64)},{available:false},{classification:{archived:true}}])assert.throws(()=>applyStudioSpeechProfile(project,{videos:[{...video,...patch}]},'paow',profile));
  assert.throws(()=>applyStudioSpeechProfile(project,{videos:[video]},'paow',{...profile,voice:{...profile.voice,apiKey:'secret'}}));
});
test('media previews reject arbitrary providers, cross-origin and credential links',()=>{
  for(const value of ['/studio/api/videos/own-take','/api/videos/own-take','/studio/api/replies/ab-12/video?dealer=paow'])assert.equal(studioSpeechMediaUrl(value),value);
  assert.equal(studioSpeechMediaUrl('/studio/api/speech-build?media='+'a'.repeat(32)+'&kind=video'),null);
  for(const value of ['https://provider.invalid/file','//outside.invalid','/api/voice/private','/studio/api/videos/id?token=secret','javascript:alert(1)','/studio/api/speech-build?media='+'a'.repeat(32)+'&kind=video&token=secret'])assert.equal(studioSpeechMediaUrl(value),null);
});

const VoiceProfileStub=()=>null;
const PersonaProfileStub=()=>null;
// Compile each panel source once; every harness still evaluates it in a fresh context.
let compiledPanels;
function panelSources(transformSync,readFileSync){
  const compile=path=>transformSync(readFileSync(new URL(path,import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code;
  return compiledPanels??={picker:compile('../../../components/dealer-voice-picker.tsx'),panel:compile('../components/studio/studio-speech-panel.tsx')};
}
async function panelHarness(respond){
  const {createRequire}=await import('node:module'),{readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm');
  const require=createRequire(import.meta.url),React=require('react'),{transformSync}=require('esbuild'),helpers=await import('../../../../../packages/presentation/contracts/studio-speech.mjs'),profile=await import('../../../../../packages/presentation/contracts/dealer-speech-profile.mjs'),voices=await import('../../../../../packages/presentation/contracts/dealer-voice-catalog.mjs'),connected=await import('./connected-studio.mjs'),slotBindings=await import('../../../../../packages/presentation/contracts/speech-slot-bindings.mjs');
  const compiled=panelSources(transformSync,readFileSync),pickerModule={exports:{}};
  runInNewContext(compiled.picker,{module:pickerModule,exports:pickerModule.exports,require:name=>name.includes('dealer-voice-catalog.mjs')?voices:require(name)});
  const {DealerVoicePicker}=pickerModule.exports;
  const output={code:compiled.panel},slots=[],effects=[];
  let cursor=0,queue=[],calls=[];const module={exports:{}};
  const fakeReact={...React,useState(initial){const index=cursor++;if(!(index in slots))slots[index]=initial;return [slots[index],next=>{slots[index]=typeof next==='function'?next(slots[index]):next}]},useRef(initial){const index=cursor++;return slots[index]??={current:initial}},useEffect(effect,deps){const index=cursor++,previous=effects[index];if(!previous||deps.some((value,i)=>!Object.is(value,previous.deps[i])))queue.push({index,effect,deps})}};
  runInNewContext(output.code,{module,exports:module.exports,require:name=>name==='react'?fakeReact:name.includes('dealer-voice-picker')?{DealerVoicePicker}:name.includes('dealer-voice-profile')?{DealerVoiceProfile:VoiceProfileStub}:name.includes('dealer-persona-profile')?{DealerPersonaProfile:PersonaProfileStub}:name.includes('dealer-voice-catalog.mjs')?voices:name.includes('studio-speech.mjs')?helpers:name.includes('dealer-speech-profile.mjs')?profile:name.includes('connected-studio.mjs')?connected:name.includes('speech-slot-bindings.mjs')?slotBindings:require(name),AbortController,fetch:async(url,init)=>{calls.push({url,init});if(respond)return respond(url,init);throw Error('Unexpected panel request: '+url)}});
  const props={project:{schemaVersion:1,revision:'r1',dealers:[{id:'astrid',label:'Astrid'}]},inventory:{videos:[]},dealerId:'astrid',blocked:false,projectDirty:true,onEdit:next=>{props.project=next},onDirtyChange:dirty=>{props.profileDirty=dirty}};
  const render=()=>{cursor=0;return module.exports.StudioSpeechPanel(props)},flush=()=>{const pending=queue;queue=[];for(const item of pending){effects[item.index]?.cleanup?.();effects[item.index]={deps:item.deps,cleanup:item.effect()}}};
  const nodes=(node,predicate)=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(child=>nodes(child,predicate)):node.type===DealerVoicePicker?nodes(DealerVoicePicker(node.props),predicate):[...(predicate(node)?[node]:[]),...nodes(node.props?.children,predicate)];
  const text=node=>typeof node==='string'?node:Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):'';
  // Fields and actions are found by their data hooks, never by their words.
  const field=(tree,key)=>nodes(tree,node=>['input','select'].includes(node.type)&&node.props['data-field']===key)[0];
  const button=(tree,action)=>nodes(tree,node=>node.type==='button'&&node.props['data-action']===action)[0];
  return {props,render,flush,field,button,nodes,calls};
}
test('speech profile stages while the shared project is dirty without a file-build request',async()=>{
  const h=await panelHarness();h.render();h.flush();let tree=h.render();
  h.field(tree,'provider').props.onChange({target:{value:'cartesia'}});tree=h.render();h.field(tree,'model').props.onChange({target:{value:'sonic-3'}});tree=h.render();h.field(tree,'voice-id').props.onChange({target:{value:'own-voice'}});tree=h.render();h.flush();tree=h.render();
  assert.equal(h.props.profileDirty,true);assert.equal(h.button(tree,'stage-profile').props.disabled,false);
  h.button(tree,'stage-profile').props.onClick();tree=h.render();h.flush();tree=h.render();h.flush();
  assert.equal(h.props.project.dealers[0].speechProfile.voice.voiceId,'own-voice');assert.equal(h.props.profileDirty,false);
  assert.equal(h.button(tree,'prepare'),undefined);assert.equal(h.button(tree,'build'),undefined);assert.equal(h.calls.length,0);
});
test('unrelated project revision does not erase unstaged voice fields',async()=>{
  const h=await panelHarness();h.render();h.flush();let tree=h.render();h.field(tree,'voice-id').props.onChange({target:{value:'own-unsaved-voice'}});tree=h.render();h.flush();assert.equal(h.props.profileDirty,true);
  h.props.project={...h.props.project,revision:'unrelated-r2',clipLabels:{'other-clip':'New label'}};tree=h.render();h.flush();tree=h.render();assert.equal(h.field(tree,'voice-id').props.value,'own-unsaved-voice');assert.equal(h.button(tree,'prepare'),undefined);assert.equal(h.props.profileDirty,true);assert.equal(h.calls.length,0);
});

for(const game of ['blackjack','roulette'])test(`${game} body dealer defaults to the confirmed original voice without activation or generation`,async()=>{
  const h=await panelHarness();h.props.game=game;h.props.dealerId='body-7';h.props.project={...h.props.project,dealers:[{id:'body-7',label:'Dragge'}]};
  h.render();h.flush();let tree=h.render();h.flush();
  assert.equal(h.field(tree,'voice-preset').props.value,'dragge','the explicit pairing needs no extra voice menu');
  assert.equal(h.props.profileDirty,false,'an untouched voice proposal must not block navigation');
  assert.equal(h.button(tree,'stage-profile').props.disabled,false,'the proposal can still be deliberately staged');
  assert.equal(h.button(tree,'prepare'),undefined,'without a verified voice profile generation is a note, not a form');
  assert.equal(h.props.project.dealers[0].speechProfile,undefined,'opening does not mutate the saved project');
  assert.equal(h.field(tree,'voice-id').props.value,'7f95xPL4S3ySZ4OS1pw8');assert.equal(h.field(tree,'model').props.value,'eleven_multilingual_v2');
  assert.equal(h.field(tree,'stability').props.value,'0.5');assert.equal(h.field(tree,'enable-speech').props.checked,false);
  assert.equal(h.nodes(tree,node=>node.type==='details'&&node.props.open===true).length,0,'known voice details stay compact');
  h.field(tree,'voice-language').props.onChange({target:{value:'en'}});tree=h.render();
  assert.equal(h.field(tree,'voice-preset').props.value,'dragge','a language change keeps the preset');
  assert.equal(h.field(tree,'model').props.value,'eleven_multilingual_v2');assert.equal(h.field(tree,'style').props.value,'0.15');
  h.button(tree,'stage-profile').props.onClick();tree=h.render();h.flush();tree=h.render();
  const profile=h.props.project.dealers[0].speechProfile;
  assert.equal(profile.state,'preparation');assert.equal(profile.reference,null);assert.equal(profile.voice.language,'en');assert.equal(profile.voice.settings.stability,.5);
  assert.equal(h.calls.length,0,'choosing and saving a preset makes no provider/build request');
  h.field(tree,'voice-id').props.onChange({target:{value:'other-owned-voice'}});tree=h.render();
  assert.equal(h.field(tree,'custom-settings').props.checked,false,'another voice never inherits the original clone tuning');
  h.field(tree,'voice-preset').props.onChange({target:{value:'dragge'}});tree=h.render();
  assert.equal(h.field(tree,'voice-id').props.value,'7f95xPL4S3ySZ4OS1pw8');assert.equal(h.field(tree,'style').props.value,'0.15');
});

test('switching dealers refreshes the default and keeps an existing explicit voice',async()=>{
  const h=await panelHarness();h.props.project.dealers=[{id:'dragge',label:'Dragge'},{id:'nova',label:'Nova'},{id:'custom',label:'Dragge',speechProfile:{schemaVersion:2,state:'preparation',voice:{provider:'elevenlabs',voiceId:'custom-id',modelId:'custom-model'},reference:null}}];
  for(const [id,expected] of [['dragge','7f95xPL4S3ySZ4OS1pw8'],['nova',''],['custom','custom-id']]){
    h.props.dealerId=id;h.render();h.flush();const tree=h.render();
    assert.equal(h.field(tree,'voice-id').props.value,expected);
    assert.equal(h.field(tree,'enable-speech').props.checked,false);
  }
  assert.equal(h.calls.length,0);
});

for(const [label,target] of [['voice-preset',{value:'astrid-victoria'}],['voice-language',{value:'en'}],['voice-id',{value:'user-edited-voice'}],['model',{value:'user-edited-model'}],['stability',{value:'0.6'}],['custom-settings',{checked:false}]])test(`Dragan voice proposal is clean but a real ${label} change remains protected`,async()=>{
  const h=await panelHarness();h.props.projectDirty=false;h.props.dealerId='dragan';h.props.project={...h.props.project,dealers:[{id:'dragan',label:'Dragan'}]};
  const initial=structuredClone(h.props.project);h.render();h.flush();let tree=h.render();h.flush();
  assert.equal(h.props.profileDirty,false);assert.equal(h.field(tree,'voice-preset').props.value,'dragge');
  h.field(tree,label).props.onChange({target});tree=h.render();h.flush();tree=h.render();
  assert.equal(h.props.profileDirty,true);assert.equal(h.button(tree,'prepare'),undefined);
  assert.deepEqual(h.props.project,initial);assert.equal(h.calls.length,0,'a form edit cannot start provider work or save a profile');
});

test('changing only a voice preserves an unchanged own reference; replaced bytes require a fresh preview',async()=>{
  const h=await panelHarness(),ref={kind:'video-frame',videoId:'paow-idle',sha256:'a'.repeat(64),offsetMs:200};
  h.props.dealerId='paow';h.props.project={...h.props.project,dealers:[{id:'paow',label:'Paow',speechProfile:{schemaVersion:2,state:'preparation',voice:{provider:'elevenlabs',voiceId:'older',modelId:'eleven_v3'},reference:ref}}]};
  h.props.inventory.videos=[{id:ref.videoId,dealer:'paow',available:true,bytes:100,sha256:ref.sha256}];
  h.render();h.flush();let tree=h.render();h.field(tree,'voice-preset').props.onChange({target:{value:'dragge'}});tree=h.render();
  assert.equal(h.button(tree,'stage-profile').props.disabled,false);h.button(tree,'stage-profile').props.onClick();
  assert.deepEqual(h.props.project.dealers[0].speechProfile.reference,ref);
  tree=h.render();h.flush();tree=h.render();h.props.inventory.videos[0].sha256='b'.repeat(64);tree=h.render();
  h.field(tree,'voice-id').props.onChange({target:{value:'other-owned-voice'}});tree=h.render();assert.equal(h.button(tree,'stage-profile').props.disabled,true);
  h.button(tree,'stage-profile').props.onClick();assert.equal(h.props.project.dealers[0].speechProfile.voice.voiceId,'7f95xPL4S3ySZ4OS1pw8');
});

async function referencePanel(kind,state='preparation') {
  const h=await panelHarness(),reference={kind,videoId:'dragan-reference',sha256:'a'.repeat(64),offsetMs:200};
  h.props.dealerId='dragan';h.props.projectDirty=false;
  h.props.project={...h.props.project,dealers:[{id:'dragan',label:'Dragan',speechProfile:{schemaVersion:2,state,
    voice:{provider:'elevenlabs',voiceId:'own-voice',modelId:'eleven_v3'},reference}}]};
  h.props.inventory.videos=[{id:reference.videoId,dealer:'dragan',available:true,bytes:100,sha256:reference.sha256,duration:3,previewUrl:'/studio/api/videos/dragan-reference'}];
  h.render();h.flush();h.render();h.flush();
  return h;
}
function reviewReference(h) {
  const node=h.nodes(h.render(),row=>row.type==='video')[0];
  node.props.ref.current={duration:3,currentTime:0,readyState:2,seeking:false,pause(){}};
  node.props.onLoadedMetadata();node.props.onSeeked();
  return h.render();
}
for(const kind of ['motion-video','video-frame'])for(const change of ['offset','source','bytes'])test(`${kind} reference ${change} edit preserves its mode after a fresh preview`,async()=>{
  const h=await referencePanel(kind),before=structuredClone(h.props.project);let tree=h.render();
  if(change==='offset')h.field(tree,'reference-offset').props.onChange({target:{value:'400'}});
  if(change==='source'){
    h.props.inventory.videos.push({...h.props.inventory.videos[0],id:'dragan-new',sha256:'b'.repeat(64),previewUrl:'/studio/api/videos/dragan-new'});
    tree=h.render();h.field(tree,'reference-video').props.onChange({target:{value:'dragan-new'}});
  }
  if(change==='bytes'){
    h.props.inventory.videos[0].sha256='b'.repeat(64);
    h.field(tree,'reference-offset').props.onChange({target:{value:'400'}});
  }
  tree=h.render();h.flush();tree=h.render();
  assert.equal(h.button(tree,'stage-profile').props.disabled,true,'changed source/time requires review');
  h.button(tree,'stage-profile').props.onClick();assert.deepEqual(h.props.project,before);
  tree=reviewReference(h);
  assert.equal(h.button(tree,'stage-profile').props.disabled,false);
  assert.equal(h.field(tree,'enable-speech').props.disabled,kind==='motion-video','editing a motion reference cannot unlock still-frame activation');
  h.button(tree,'stage-profile').props.onClick();
  const saved=h.props.project.dealers[0].speechProfile;
  assert.deepEqual(saved.reference,{kind,videoId:change==='source'?'dragan-new':'dragan-reference',sha256:(change==='offset'?'a':'b').repeat(64),offsetMs:change==='source'?200:400});
  assert.deepEqual(saved.voice,before.dealers[0].speechProfile.voice);assert.equal(saved.state,'preparation');
  assert.equal(h.calls.length,0,'staging a reference cannot start generation');
});

for(const change of ['offset','source','bytes'])test(`enabled motion ${change} edit requires explicit deactivation before staging`,async()=>{
  const h=await referencePanel('motion-video','enabled'),before=structuredClone(h.props.project);let tree=h.render();
  if(change==='offset')h.field(tree,'reference-offset').props.onChange({target:{value:'400'}});
  if(change==='source'){
    h.props.inventory.videos.push({...h.props.inventory.videos[0],id:'dragan-new',sha256:'b'.repeat(64),previewUrl:'/studio/api/videos/dragan-new'});
    tree=h.render();h.field(tree,'reference-video').props.onChange({target:{value:'dragan-new'}});
  }
  if(change==='bytes')h.props.inventory.videos[0].sha256='b'.repeat(64);
  tree=h.render();h.flush();tree=reviewReference(h);
  assert.equal(h.button(tree,'stage-profile').props.disabled,true);
  h.button(tree,'stage-profile').props.onClick();assert.deepEqual(h.props.project,before);
  assert.equal(h.button(tree,'prepare'),undefined,'only the verified build chain offers generation');
  h.field(tree,'enable-speech').props.onChange({target:{checked:false}});tree=h.render();
  assert.equal(h.button(tree,'stage-profile').props.disabled,false);
  h.button(tree,'stage-profile').props.onClick();
  const saved=h.props.project.dealers[0].speechProfile;
  assert.equal(saved.state,'preparation');assert.equal(saved.reference.kind,'motion-video');
  assert.equal(saved.reference.videoId,change==='source'?'dragan-new':'dragan-reference');
  assert.equal(saved.reference.sha256,(change==='offset'?'a':'b').repeat(64));
  assert.equal(saved.reference.offsetMs,change==='offset'?400:200);assert.equal(h.calls.length,0);
});

// Dragan in production: his enabled motion profile predates the bank list, and another dealer's bank does not block it.
for(const banks of [undefined,['jakob-2']])test(`voice-only editing saves the voice and keeps Dragan's enabled motion identity (banks ${JSON.stringify(banks)})`,async()=>{
  const h=await referencePanel('motion-video','enabled'),reference=structuredClone(h.props.project.dealers[0].speechProfile.reference);
  if(banks)h.props.movingSpeechDealers=banks;let tree=h.render();
  h.field(tree,'voice-id').props.onChange({target:{value:'other-voice'}});tree=h.render();
  assert.equal(h.button(tree,'stage-profile').props.disabled,false);h.button(tree,'stage-profile').props.onClick();
  const saved=h.props.project.dealers[0].speechProfile;
  assert.equal(saved.voice.voiceId,'other-voice','the voice change reaches the project');
  assert.deepEqual(saved.reference,reference);assert.equal(saved.state,'enabled');assert.equal(h.calls.length,0);
});

test('an enabled motion reference can still be turned off without changing its identity',async()=>{
  const h=await referencePanel('motion-video','enabled'),before=structuredClone(h.props.project.dealers[0].speechProfile);let tree=h.render();
  assert.equal(h.field(tree,'enable-speech').props.disabled,false);
  h.field(tree,'enable-speech').props.onChange({target:{checked:false}});tree=h.render();
  h.button(tree,'stage-profile').props.onClick();
  assert.deepEqual(h.props.project.dealers[0].speechProfile,{...before,state:'preparation'});assert.equal(h.calls.length,0);
});

for(const failure of ['alpha','decode'])test(`admin blocks ${failure} reference even when it was already saved as enabled`,async()=>{
  const h=await panelHarness(),ref={kind:'video-frame',videoId:'paow-idle',sha256:'a'.repeat(64),offsetMs:200};
  h.props.dealerId='paow';h.props.project={...h.props.project,dealers:[{id:'paow',label:'Paow',speechProfile:{schemaVersion:2,state:'enabled',voice:{provider:'elevenlabs',voiceId:'older',modelId:'eleven_v3'},reference:ref}}]};
  h.props.inventory.videos=[{id:ref.videoId,dealer:'paow',available:true,bytes:100,sha256:ref.sha256,previewUrl:'/studio/api/videos/paow-idle',...(failure==='alpha'?{compositing:{mode:'alpha'}}:{})}];
  h.render();h.flush();let tree=h.render();
  h.field(tree,'voice-preset').props.onChange({target:{value:'dragge'}});tree=h.render();
  if(failure==='decode'){h.nodes(tree,node=>node.type==='video')[0].props.onError();tree=h.render();}
  assert.equal(h.button(tree,'stage-profile').props.disabled,true);
  h.button(tree,'stage-profile').props.onClick();assert.equal(h.props.project.dealers[0].speechProfile.voice.voiceId,'older');
  assert.equal(h.field(tree,'enable-speech').props.disabled,false,'turning an incompatible profile off remains possible');
  h.field(tree,'enable-speech').props.onChange({target:{checked:false}});tree=h.render();
  assert.equal(h.button(tree,'stage-profile').props.disabled,false);
  h.button(tree,'stage-profile').props.onClick();assert.equal(h.props.project.dealers[0].speechProfile.state,'preparation');
  assert.equal(h.calls.length,0);
});

test('neither game offers the retired fullfile builder, including for an enabled Astrid profile',async()=>{
  for(const game of ['blackjack','roulette'])for(const state of [undefined,'enabled']){
    const h=await panelHarness();h.props.game=game;h.props.projectDirty=false;
    if(state)h.props.project.dealers[0].speechProfile={schemaVersion:2,state,voice:{provider:'cartesia',voiceId:'own-voice',modelId:'sonic-3'},reference:null};
    h.render();h.flush();const tree=h.render();
    assert.equal(h.button(tree,'prepare'),undefined);assert.equal(h.button(tree,'build'),undefined);
    assert.ok(h.field(tree,'voice-id'));assert.equal(h.calls.length,0);
  }
});

function recordingFixture(id='take-1',dealerId='dragan',status='approved') {
  const identity={dealerId,lineId:'goodluck',takeId:'goodluck_1',language:'en',exactText:'Original recorded words.',videoSha256:'a'.repeat(64),audioSha256:'b'.repeat(64),indexSha256:'c'.repeat(64),fps:25,frameCount:50,audioDelayMs:0,entryPose:'VILA',exitPose:'VILA',calibrationRevision:'test-1'};
  const proof=state=>({status:state,by:'Reviewer',at:'2026-10-15T10:00:00.000Z',identity:{...identity}});
  return {id,label:'Original take',dealer:dealerId,available:true,integrity:'verified',previewUrl:'/studio/api/videos/'+id,contentType:'video/mp4',sha256:identity.videoSha256,
    classification:{dealerId,kind:'speech',eventId:'speak.goodluck',situation:'goodluck',recordedSpeech:{schemaVersion:1,...identity,recording:proof('verified-recording'),review:status==='pending'?{status}:proof(status)}}};
}
test('recording inventory counts actual owner/game files, not 17 templates or a voice profile',()=>{
  const own=recordingFixture(),foreign=recordingFixture('foreign','paow'),archived=recordingFixture('archived'),roulette=recordingFixture('roulette');
  archived.classification.archived=true;roulette.classification.game='roulette';
  const conflict=recordingFixture('owner-conflict');conflict.dealer='paow';
  const inventory={videos:[own,foreign,archived,roulette,conflict]},project={clipLabels:{'take-1':'Readable take'}};
  const before=structuredClone(inventory),rows=studioRecordedSpeech(project,inventory,'dragan');
  assert.deepEqual(rows.map(row=>row.id),['take-1']);assert.equal(rows[0].label,'Readable take');assert.equal(rows[0].exactText,'Original recorded words.');assert.equal(rows[0].language,'en');assert.equal(rows[0].review,'approved');assert.equal(rows[0].available,true);
  assert.deepEqual(studioRecordedSpeech(project,inventory,'dragan','roulette').map(row=>row.id),['roulette']);assert.deepEqual(studioRecordedSpeech({}, {videos:[]},'dragan'),[]);assert.deepEqual(inventory,before);
});
test('recorded approvals are invalidated by changed bytes or proof while pending/rejected/missing stay explicit',()=>{
  const changed=recordingFixture('changed');changed.sha256='d'.repeat(64);
  const broken=recordingFixture('broken');broken.classification.recordedSpeech.review.identity.audioSha256='e'.repeat(64);
  const missing=recordingFixture('legacy');delete missing.classification.recordedSpeech;
  const unavailable=recordingFixture('unavailable');unavailable.available=false;
  const unsafe=recordingFixture('unsafe');unsafe.previewUrl='https://provider.invalid/private';
  const rows=studioRecordedSpeech({}, {videos:[changed,broken,missing,unavailable,unsafe,recordingFixture('pending','dragan','pending'),recordingFixture('rejected','dragan','rejected')]},'dragan');
  const byId=Object.fromEntries(rows.map(row=>[row.id,row]));
  assert.equal(byId.changed.review,'invalid-proof');assert.equal(byId.broken.review,'invalid-proof');assert.equal(byId.legacy.review,'missing-proof');assert.equal(byId.legacy.exactText,'');assert.equal(byId.pending.review,'pending');assert.equal(byId.rejected.review,'rejected');assert.equal(byId.unavailable.available,false);assert.equal(byId.unavailable.review,'unavailable');assert.equal(byId.unsafe.available,false);assert.equal(byId.unsafe.url,null);
});
function embeddedRecordingFixture(id,status='approved'){
    const row=recordingFixture(id),value={schemaVersion:2,sourceKind:'embedded-mp4-av',dealerId:'dragan',lineId:'goodluck',takeId:'goodluck_1',language:'en',
      exactText:'Original recorded words.',videoSha256:row.sha256,fps:25,frameCount:50,videoTrackId:1,audioTrackId:2,entryPose:'VILA',exitPose:'VILA',
      source:{status:'pending'},review:{status:'pending'}};
    const identity=recordedSpeechIdentity(value),proof=state=>({status:state,by:'Reviewer',at:'2026-10-26T00:00:00.000Z',identity:structuredClone(identity)});
    value.source=proof('verified-embedded-av');if(status!=='pending')value.review=proof(status);
    row.classification.recordedSpeech=value;row.bytes=4096;
    row.mediaTiming={schemaVersion:1,mediaId:id,sha256:row.sha256,size:row.bytes,
      recordedSpeechIdentitySha256:createHash('sha256').update(JSON.stringify(identity)).digest('hex'),
      video:{trackId:1,frameCount:50,fps:25,firstPtsUs:0,lastPtsUs:1960000,endUs:2000000},
      audio:[{trackId:2,firstPtsUs:0,endUs:2000000}],endUs:2000000,audioTailUs:0};
    return row;
}
test('embedded original inventory uses measured source proof and keeps pending or rejected audiovisual review explicit',()=>{
  const make=embeddedRecordingFixture;
  const approved=make('approved'),pending=make('pending','pending'),rejected=make('rejected','rejected'),unavailable=make('unavailable');
  unavailable.available=false;
  const missing=make('missing');delete missing.mediaTiming;
  const changed=make('changed');changed.mediaTiming.audio[0].trackId=3;
  const unverified=make('unverified','pending');unverified.classification.recordedSpeech.source={status:'pending'};
  const inventory={videos:[approved,pending,rejected,unavailable,missing,changed,unverified]},before=structuredClone(inventory);
  const rows=Object.fromEntries(studioRecordedSpeech({},inventory,'dragan').map(row=>[row.id,row]));
  assert.equal(rows.approved.review,'approved');assert.equal(rows.approved.speech.source.status,'verified-embedded-av');
  assert.equal(Object.hasOwn(rows.approved.speech,'recording'),false);
  assert.equal(rows.pending.review,'pending');assert.equal(rows.rejected.review,'rejected');assert.equal(rows.unverified.review,'pending');
  assert.equal(rows.unavailable.review,'unavailable');assert.equal(rows.missing.review,'invalid-proof');assert.equal(rows.changed.review,'invalid-proof');
  assert.deepEqual(inventory,before);
});
const shownTake=tree=>nodesOf(tree,node=>typeof node.props?.row?.id==='string')[0]?.props.row.id;
const nodesOf=(node,predicate)=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(child=>nodesOf(child,predicate)):[...(predicate(node)?[node]:[]),...nodesOf(node.props?.children,predicate)];
test('panel keeps recorded original text visible and opens without a provider call or dirty form',async()=>{
  const h=await panelHarness();h.props.projectDirty=false;h.props.inventory={videos:[recordingFixture('take-1','astrid')]};
  const original=structuredClone(h.props.project);h.render();h.flush();let tree=h.render();h.flush();
  const inDetails=predicate=>h.nodes(tree,node=>node.type==='details').some(details=>h.nodes(details,predicate).length);
  assert.equal(h.button(tree,'prepare'),undefined);assert.equal(h.button(tree,'build'),undefined);
  assert.ok(inDetails(node=>node.props?.['data-field']==='voice-id'),'the realtime voice sits in its own disclosure');
  assert.equal(inDetails(node=>typeof node.props?.row?.id==='string'),false,'the recorded take is not hidden in a disclosure');
  assert.equal(h.nodes(tree,node=>node.type==='details'&&node.props.open).length,0,'generated speech starts collapsed');
  assert.equal(shownTake(tree),'take-1');
  assert.ok(h.nodes(tree,node=>node.type==='p'&&node.props.children==='Original recorded words.').length);
  assert.equal(h.calls.length,0);assert.deepEqual(h.props.project,original);assert.equal(h.props.profileDirty,false);
});

test('embedded panel renders source evidence separately without changing approval or invoking a provider',async()=>{
  for(const [verified,review] of [[true,'approved'],[true,'pending'],[false,'pending']]){
    const row=embeddedRecordingFixture('embedded-take',review);
    if(!verified){row.classification.recordedSpeech.source={status:'pending'};delete row.mediaTiming;}
    const h=await panelHarness();h.props.projectDirty=false;h.props.dealerId='dragan';
    h.props.project={...h.props.project,dealers:[{id:'dragan',label:'Dragan'}]};h.props.inventory={videos:[row]};
    const inventoryBefore=structuredClone(h.props.inventory),projectBefore=structuredClone(h.props.project);
    h.render();h.flush();const tree=h.render();h.flush();
    assert.equal(shownTake(tree),'embedded-take');
    assert.ok(h.nodes(tree,node=>node.type==='p'&&node.props.children==='Original recorded words.').length);
    const evidence=JSON.stringify(h.nodes(tree,node=>node.type==='dd').map(node=>node.props.children));
    assert.equal(evidence.includes('Reviewer'),verified,'pending source cannot display an invented attester');
    assert.deepEqual(h.props.inventory,inventoryBefore);assert.deepEqual(h.props.project,projectBefore);
    assert.equal(row.classification.recordedSpeech.review.status,review);assert.equal(h.props.profileDirty,false);assert.equal(h.calls.length,0);
  }
});

test('audio-only and unavailable records remain files, never an inferred talvideo',()=>{
  const audio={id:'audio-only',label:'Audio only',dealer:'dragan',available:true,integrity:'verified',previewUrl:'/studio/api/videos/audio-only',contentType:'audio/mpeg',sha256:'f'.repeat(64),classification:{dealerId:'dragan',kind:'speech',eventId:'speak.goodluck',situation:'goodluck',mediaType:'audio'}};
  const row=studioRecordedSpeech({}, {videos:[audio]},'dragan')[0];assert.equal(row.audio,true);assert.equal(row.review,'missing-proof');assert.equal(row.exactText,'');assert.equal(row.available,true);
});

test('a silent gesture is listed as a gesture with nothing to review, not as a take missing its receipt',()=>{
  const gesture={id:'hush-lose',label:'Hyssj',dealer:'dragan',available:true,integrity:'verified',previewUrl:'/studio/api/videos/hush-lose',contentType:'video/mp4',sha256:'e'.repeat(64),
    classification:{dealerId:'dragan',kind:'speech',eventId:'speak.other',situation:'lose',silentGesture:true}};
  const row=studioRecordedSpeech({},{videos:[gesture]},'dragan')[0];
  assert.equal(row.review,'silent-gesture');assert.equal(row.speech,null);assert.equal(row.exactText,'');
  assert.equal(studioRecordedSpeechStatus(row),'Tyst gest · inget tal att granska');
  for(const broken of [{available:false},{integrity:'unavailable'}]){
    const missing=studioRecordedSpeech({},{videos:[{...gesture,...broken}]},'dragan')[0];
    assert.equal(missing.review,'unavailable');assert.equal(studioRecordedSpeechStatus(missing),'Filen är otillgänglig');
  }
});

test('recorded take review posts only the exact played identity and shows the trusted reviewer from the registry',async()=>{
  const pending=embeddedRecordingFixture('embedded-take','pending'),approved=embeddedRecordingFixture('embedded-take','approved');
  let reply={ok:true,status:200,body:{review:approved.classification.recordedSpeech.review,attestation:'human-av-review',inventory:{videos:[approved]}}};
  const h=await panelHarness(async()=>({ok:reply.ok,status:reply.status,json:async()=>reply.body})),inventories=[];
  h.props.projectDirty=false;h.props.dealerId='dragan';h.props.project={...h.props.project,dealers:[{id:'dragan',label:'Dragan'}]};h.props.inventory={videos:[pending]};
  h.render();h.flush();let tree=h.render();
  assert.equal(h.button(tree,'approve'),undefined,'a surface that cannot refresh its inventory offers no review write');
  h.props.onInventory=inventory=>{inventories.push(inventory);h.props.inventory=inventory;};
  tree=h.render();h.flush();tree=h.render();
  const fieldset=()=>h.nodes(h.render(),node=>node.type==='fieldset'&&node.props['aria-label']==='Bedöm tagningen')[0];
  assert.equal(fieldset().props.disabled,false);assert.equal(h.button(tree,'approve').props.disabled,false);
  assert.equal(h.button(tree,'reject').props.disabled,false);assert.equal(h.button(tree,'clear-review'),undefined);
  const attested=tree=>h.nodes(tree,node=>node.type==='p'&&node.props['data-attestation']==='human');
  assert.equal(attested(tree).length,0,'a pending take is not presented as approved');
  h.button(tree,'approve').props.onClick();
  for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].url,'/studio/api/videos/speech-review');assert.equal(h.calls[0].init.method,'POST');
  const speech=pending.classification.recordedSpeech;
  assert.deepEqual(JSON.parse(h.calls[0].init.body),{id:'embedded-take',sha256:pending.sha256,dealerId:'dragan',lineId:'goodluck',language:'en',
    expectedIdentity:recordedSpeechIdentity(speech),verdict:'approved'});
  assert.deepEqual(inventories,[{videos:[approved]}]);
  tree=h.render();
  const approval=attested(tree);assert.equal(approval.length,1,'the approval is marked as a human attestation');
  assert.ok(String(approval[0].props.children).includes(approved.classification.recordedSpeech.review.by),'the trusted reviewer from the registry is shown');
  assert.equal(h.button(tree,'approve').props.disabled,true);assert.ok(h.button(tree,'clear-review'));
  reply={ok:false,status:409,body:{error:'studio_speech_identity_changed',code:'studio_speech_identity_changed'}};
  h.button(tree,'clear-review').props.onClick();
  for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(JSON.parse(h.calls[1].init.body).verdict,null);assert.equal(inventories.length,1,'a refused write keeps the inventory');
  assert.equal(h.nodes(h.render(),node=>node.type==='p'&&node.props.role==='alert').length,1,'the refusal is reported');
  h.props.blocked=true;assert.equal(fieldset().props.disabled,true);
  const unverified=embeddedRecordingFixture('embedded-take','pending');unverified.classification.recordedSpeech.source={status:'pending'};delete unverified.mediaTiming;
  h.props.blocked=false;h.props.inventory={videos:[unverified]};tree=h.render();
  assert.equal(h.button(tree,'approve').props.disabled,true,'approval needs the server-verified file check');
  assert.equal(h.button(tree,'reject').props.disabled,false);
});
// Shape of PAOW's imported takes in production: no receipt; language and take
// only in the import note, the same label once per language.
function importedTake(situation,take,language,extra={}) {
  const id=`${situation}-${take}-${language}`;
  return {id,label:`${situation}_${take}`,dealer:'paow',available:true,integrity:'verified',previewUrl:'/studio/api/videos/'+id,contentType:'video/mp4',sha256:createHash('sha256').update(id).digest('hex'),
    classification:{dealerId:'paow',kind:'speech',role:'alternative',label:`${situation}_${take}`,eventId:'speak.other',situation,playback:'once',
      notes:`Importförslag från kevin-paow-c7138759 · innehållet är inte visuellt godkänt. Språk i källan: ${language}. Tagning ${take} enligt källan.`},...extra};
}
function paowInventory() {
  const videos=[];
  for(const [line,count] of [['goodluck',3],['placebets',3],['bust',7],['win',3],['greeting',1]])for(let take=1;take<=count;take++)for(const language of ['en','sv'])videos.push(importedTake(line,take,language));
  const unknown=importedTake('mystery',1,'sv'),silent=importedTake('push',2,'sv');silent.classification.notes='';silent.label=silent.classification.label='push take';
  videos.push(unknown,silent);
  return {videos};
}
test('recorded lines follow the game order, split SV/EN, put the highest take first and keep unmappable files',()=>{
  assert.deepEqual(new Set(studioRecordedSpeechGameLineIds()),new Set(NATIVE_ROOM_SPEECH_SLOTS));
  assert.deepEqual(studioRecordedSpeechGameLineIds().slice(0,2),['placebets','goodluck']);
  assert.deepEqual(studioRecordedSpeechGameLineIds('roulette'),['placebets','goodluck','chatter2','farewell']);
  assert.throws(()=>studioRecordedSpeechGameLineIds('poker'));
  const rows=studioRecordedSpeech({},paowInventory(),'paow'),groups=studioRecordedSpeechGroups(rows);
  assert.equal(rows.length,36);
  const imported=rows.find(row=>row.id==='goodluck-2-sv');assert.equal(imported.language,'sv');assert.equal(imported.languageNoted,true);assert.equal(imported.take,2);assert.equal(imported.review,'missing-proof');
  assert.deepEqual(groups.lines.map(line=>line.id),['placebets','goodluck','blackjack','dealerblackjack','dealerbust','double','insurance','lose','push','win','greeting','bust'],
    'all game lines stay visible; extra catalogue lines only with files');
  const goodluck=groups.lines.find(line=>line.id==='goodluck');
  assert.deepEqual(goodluck.languages.map(group=>group.language),['sv','en']);
  assert.deepEqual(goodluck.languages[0].takes.map(row=>row.id),['goodluck-3-sv','goodluck-2-sv','goodluck-1-sv']);
  assert.deepEqual(goodluck.languages[1].takes.map(row=>row.id),['goodluck-3-en','goodluck-2-en','goodluck-1-en']);
  assert.deepEqual(groups.lines.find(line=>line.id==='bust').languages[0].takes.map(row=>row.take),[7,6,5,4,3,2,1]);
  assert.deepEqual(groups.lines.find(line=>line.id==='lose').languages.map(group=>group.takes.length),[0,0]);
  assert.deepEqual(groups.other.map(row=>row.id).sort(),['mystery-1-sv','push-2-sv'],'unknown line or language stays visible');
  const receipt=studioRecordedSpeech({},{videos:[recordingFixture()]},'dragan')[0];
  assert.equal(receipt.language,'en');assert.equal(receipt.languageNoted,false);assert.equal(receipt.take,1);
});
test('recorded take status names reviewer and time, rejection, pending review or a missing receipt',()=>{
  const plain=importedTake('goodluck',1,'sv');plain.dealer='dragan';plain.classification.dealerId='dragan';
  const time=at=>'T'+at.slice(0,10),rows=Object.fromEntries(studioRecordedSpeech({},{videos:[recordingFixture('approved'),recordingFixture('rejected','dragan','rejected'),recordingFixture('pending','dragan','pending'),plain]},'dragan').map(row=>[row.id,row]));
  const status=Object.fromEntries(Object.entries(rows).map(([id,row])=>[id,studioRecordedSpeechStatus(row,time)]));
  for(const id of ['approved','rejected'])assert.ok(status[id].includes('Reviewer')&&status[id].includes('T2026-10-15'),id+' names reviewer and time');
  for(const id of ['pending','goodluck-1-sv'])assert.doesNotMatch(status[id],/Reviewer|T2026/,id+' names no attester');
  assert.equal(new Set(Object.values(status)).size,4,'approval, rejection, pending review and a missing receipt read differently');
});
test('recorded dealer without a voice profile sees one line list, distinct takes and collapsed generated speech',async()=>{
  const h=await panelHarness();h.props.projectDirty=false;h.props.dealerId='paow';h.props.project={...h.props.project,dealers:[{id:'paow',label:'PAOW'}]};h.props.inventory=paowInventory();
  const flat=node=>typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(flat).join(''):node?.props?flat(node.props.children):'';
  h.render();h.flush();let tree=h.render();h.flush();tree=h.render();
  assert.equal(studioGeneratedSpeechAvailable(h.props.project,'paow'),false);
  const lines=()=>h.nodes(tree,node=>node.type==='button'&&node.props['aria-expanded']!==undefined);
  const rows=studioRecordedSpeech(h.props.project,h.props.inventory,'paow'),groups=studioRecordedSpeechGroups(rows);
  assert.equal(lines().length,groups.lines.length+1,'every game line plus one row for the other files');
  assert.deepEqual(lines().slice(0,-1).map(node=>flat(node.props.children[0])),groups.lines.map(line=>line.label),'lines follow the game order');
  assert.deepEqual(lines().map(node=>node.props.disabled===true),[false,false,true,true,true,true,true,true,true,false,false,false,false],'lines without files stay visible but cannot open');
  assert.equal(lines()[0].props['aria-expanded'],true);
  const tabs=()=>h.nodes(tree,node=>node.props?.role==='tab');
  assert.deepEqual(tabs().map(node=>node.props['aria-selected']),[true,false],'Svenska opens first');
  const takes=()=>h.nodes(h.nodes(tree,node=>node.props?.['aria-label']==='Tagningar')[0],node=>node.type==='button');
  const placebets=groups.lines[0].languages[0].takes;
  assert.deepEqual(placebets.map(row=>row.take),[3,2,1]);
  takes().forEach((node,index)=>assert.ok(flat(node).includes(placebets[index].label),'highest take first'));
  assert.equal(takes()[0].props['aria-pressed'],true,'highest take is preselected');assert.equal(shownTake(tree),'placebets-3-sv');
  takes().forEach((node,index)=>assert.ok(flat(node.props.children[1]).includes(studioRecordedSpeechStatus(placebets[index])),'each take shows its own status'));
  tabs()[1].props.onClick();tree=h.render();
  assert.equal(shownTake(tree),'placebets-3-en');assert.equal(tabs()[1].props['aria-selected'],true);
  takes()[2].props.onClick();tree=h.render();assert.equal(shownTake(tree),'placebets-1-en');
  lines()[1].props.onClick();tree=h.render();
  assert.equal(shownTake(tree),'goodluck-3-en','the chosen language follows to the next line, highest take again');
  lines()[12].props.onClick();tree=h.render();
  const options=h.nodes(h.field(tree,'file'),node=>node.type==='option').map(flat);
  assert.equal(options.length,2);assert.equal(new Set(options).size,2);
  assert.ok(options.some(text=>text.startsWith('push take')));assert.ok(options.some(text=>text.startsWith('mystery_1')));
  assert.equal(h.button(tree,'approve'),undefined,'a take without a receipt offers no approval');
  assert.equal(h.button(tree,'prepare'),undefined,'no generation without a verified voice profile');
  assert.ok(h.field(tree,'voice-id'),'a profile can still be prepared');assert.equal(h.nodes(tree,node=>node.type==='details'&&node.props.open).length,0);
  assert.equal(h.calls.length,0);assert.equal(h.props.profileDirty,false);
});
// Talfack binding from Inspelat tal reuses bindClip; speak.other still needs a receipt.
function slotTake(index,situation,take,language,receipt=false) {
  const id=`30000000-0000-4000-8000-${String(index).padStart(12,'0')}`,sha256=createHash('sha256').update(id).digest('hex');
  const eventId=['goodluck','insurance','double'].includes(situation)?'speak.'+situation:'speak.other';
  const recordedSpeech=receipt?{schemaVersion:1,dealerId:'paow',lineId:situation,takeId:`${situation}_${take}`,language,exactText:'Lägg era insatser, tack.',
    videoSha256:sha256,audioSha256:'b'.repeat(64),indexSha256:'c'.repeat(64),fps:24,frameCount:72,audioDelayMs:0,entryPose:'VILA',exitPose:'VILA',
    calibrationRevision:'fixture-v1',recording:{status:'pending'},review:{status:'pending'}}:undefined;
  return {id,sha256,bytes:32,dealer:'paow',available:true,integrity:'verified',contentType:'video/mp4',label:`${situation}_${take}`,previewUrl:'/studio/api/videos/'+id,
    classification:{dealerId:'paow',eventId,situation,kind:'speech',role:'alternative',label:`${situation}_${take}`,playback:'once',
      notes:`Importförslag från kevin-paow-c7138759 · innehållet är inte visuellt godkänt. Språk i källan: ${language}. Tagning ${take} enligt källan.`,...(receipt?{recordedSpeech}:{})}};
}
test('Sätt som standard i talfacket stages the selected take through the clip-map binding and shows each line standard',async()=>{
  const h=await panelHarness();h.props.projectDirty=false;h.props.dealerId='paow';
  h.props.project={...addDealer(createEmptyProject(),'paow','PAOW'),revision:'r1'};
  const takes=[slotTake(1,'placebets',1,'sv'),slotTake(2,'placebets',2,'sv',true),...[1,2,3].map(take=>slotTake(10+take,'goodluck',take,'sv')),...[1,2,3].map(take=>slotTake(20+take,'goodluck',take,'en'))];
  h.props.inventory={families:[],videos:takes};
  const flat=node=>typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(flat).join(''):node?.props?flat(node.props.children):'';
  const lines=tree=>h.nodes(tree,node=>node.type==='button'&&node.props['aria-expanded']!==undefined);
  const takeButtons=tree=>h.nodes(h.nodes(tree,node=>node.props?.['aria-label']==='Tagningar')[0],node=>node.type==='button');
  const action=tree=>h.button(tree,'set-standard');
  h.render();h.flush();let tree=h.render();h.flush();tree=h.render();
  const summary=(tree,index)=>flat(lines(tree)[index].props.children[1]);
  assert.ok(!summary(tree,0).includes('placebets_'));assert.ok(!summary(tree,1).includes('goodluck_'),'no standard yet');
  assert.equal(shownTake(tree),takes[1].id,'the highest placebets take is the one with a receipt');
  assert.equal(action(tree).props.disabled,false);
  const before=structuredClone(h.props.project);action(tree).props.onClick();tree=h.render();
  assert.equal(speechSlotStandard(h.props.project,'paow','speak.other','placebets').videoGenerationId,takes[1].id);
  assert.equal(speechSlotStandard(before,'paow','speak.other','placebets'),null,'the previous draft object is not mutated');
  assert.equal(action(tree).props.disabled,true,'the current standard cannot be set again');
  assert.ok(summary(tree,0).includes('placebets_2'),'the line names its standard');
  assert.ok(h.nodes(tree,node=>node.props?.role==='status').length,'the staged standard is reported');
  takeButtons(tree)[1].props.onClick();tree=h.render();
  assert.equal(shownTake(tree),takes[0].id);assert.equal(action(tree).props.disabled,true,'speak.other without a receipt is refused, not loosened');
  lines(tree)[1].props.onClick();tree=h.render();
  assert.equal(shownTake(tree),takes[4].id,'goodluck opens on SV take 3');
  action(tree).props.onClick();tree=h.render();
  assert.equal(speechSlotStandard(h.props.project,'paow','speak.goodluck','goodluck').videoGenerationId,takes[4].id);
  takeButtons(tree)[1].props.onClick();tree=h.render();assert.equal(action(tree).props.disabled,false);
  action(tree).props.onClick();tree=h.render();
  assert.equal(speechSlotStandard(h.props.project,'paow','speak.goodluck','goodluck').videoGenerationId,takes[3].id,'a different take replaces the standard');
  assert.equal(speechSlotStandard(h.props.project,'paow','speak.other','placebets').videoGenerationId,takes[1].id,'other talfack keep their standard');
  assert.ok(summary(tree,1).includes('goodluck_2'));assert.ok(!summary(tree,1).includes('goodluck_3'),'the line names the new standard only');
  takeButtons(tree)[0].props.onClick();tree=h.render();h.props.blocked=true;tree=h.render();assert.equal(action(tree).props.disabled,true);
  assert.equal(h.calls.length,0,'staging a standard makes no request; Spara utkast persists it');
});
test('preselection prefers the talfack standard, then approved, then a receipt awaiting review, then the highest number',()=>{
  const row=(take,review,speech=review!=='missing-proof')=>({id:'t'+take,take,available:true,review,speech:speech?{}:null});
  const none=[row(3,'missing-proof'),row(2,'missing-proof'),row(1,'missing-proof')];
  assert.equal(studioRecordedSpeechPreferredTake(none).id,'t3','without receipts the highest number wins');
  assert.equal(studioRecordedSpeechPreferredTake([row(3,'missing-proof'),row(2,'missing-proof'),row(1,'pending')]).id,'t1','production: only take 1 has a receipt');
  assert.equal(studioRecordedSpeechPreferredTake([row(3,'missing-proof'),row(2,'pending'),row(1,'approved')]).id,'t1','approved beats pending');
  assert.equal(studioRecordedSpeechPreferredTake([row(3,'pending'),row(2,'pending'),row(1,'missing-proof')]).id,'t3','highest reviewable take');
  assert.equal(studioRecordedSpeechPreferredTake([row(3,'missing-proof'),row(2,'approved'),row(1,'approved')],'t3').id,'t3','the standard wins');
  assert.equal(studioRecordedSpeechPreferredTake([row(3,'missing-proof'),row(2,'approved')],'elsewhere').id,'t2','a standard in another language is ignored');
  assert.equal(studioRecordedSpeechPreferredTake([row(3,'missing-proof'),row(2,'rejected'),row(1,'invalid-proof')]).id,'t3','rejected or broken receipts are not preferred');
  assert.equal(studioRecordedSpeechPreferredTake([{...row(2,'approved'),available:false},row(1,'pending')]).id,'t1','an unavailable approval is not preferred');
  assert.equal(studioRecordedSpeechPreferredTake([]),undefined);
});
function reviewedTake(base,status){
  const row=structuredClone(base),speech=row.classification.recordedSpeech;
  const proof=state=>({status:state,by:'Jakob',at:'2026-10-27T16:41:25.000Z',identity:recordedSpeechIdentity(speech)});
  speech.recording=proof('verified-recording');speech.review=proof(status);
  return row;
}
test('a line opens on the take with a receipt and the shown take stays put after review, draft changes and re-render',async()=>{
  const takes=[1,2,3].map(take=>slotTake(40+take,'placebets',take,'sv',take<3)),english=[1,2,3].map(take=>slotTake(50+take,'placebets',take,'en'));
  let reply=null;
  const h=await panelHarness(async()=>({ok:true,status:200,json:async()=>reply}));
  h.props.projectDirty=false;h.props.dealerId='paow';h.props.project={...addDealer(createEmptyProject(),'paow','PAOW'),revision:'r1'};
  h.props.inventory={families:[],videos:[...takes,...english]};h.props.onInventory=inventory=>{h.props.inventory=inventory;};
  const takeButtons=tree=>h.nodes(h.nodes(tree,node=>node.props?.['aria-label']==='Tagningar')[0],node=>node.type==='button');
  const settle=()=>{let tree=h.render();h.flush();tree=h.render();h.flush();return h.render();};
  let tree=settle();
  assert.equal(shownTake(tree),takes[1].id,'take 2 is the highest with a receipt, not the receiptless take 3');
  assert.ok(JSON.stringify(takeButtons(tree)[0].props.children[0]).includes(takes[2].label),'the list order stays highest first');
  assert.equal(takeButtons(tree)[1].props['aria-pressed'],true);
  reply={inventory:{families:[],videos:[takes[0],reviewedTake(takes[1],'rejected'),takes[2],...english]}};
  h.button(tree,'reject').props.onClick();
  for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));
  tree=settle();
  assert.equal(h.props.inventory.videos[1].classification.recordedSpeech.review.status,'rejected');
  assert.equal(shownTake(tree),takes[1].id,'rejecting the shown take does not jump to take 1');
  takeButtons(tree)[2].props.onClick();tree=settle();assert.equal(shownTake(tree),takes[0].id);
  reply={inventory:{families:[],videos:[reviewedTake(takes[0],'approved'),reviewedTake(takes[1],'rejected'),takes[2],...english]}};
  h.props.inventory=reply.inventory;tree=settle();
  assert.equal(shownTake(tree),takes[0].id,'a review result for the shown take keeps it selected');
  takeButtons(tree)[0].props.onClick();tree=settle();assert.equal(shownTake(tree),takes[2].id);
  h.props.project={...h.props.project,revision:'r2'};tree=settle();
  assert.equal(shownTake(tree),takes[2].id,'a draft change re-renders without re-running preselection');
  h.nodes(tree,node=>node.props?.role==='tab')[1].props.onClick();tree=settle();
  assert.equal(shownTake(tree),english[2].id,'a new language re-runs preselection: no receipts, highest number');
  h.nodes(tree,node=>node.props?.role==='tab')[0].props.onClick();tree=settle();
  assert.equal(shownTake(tree),takes[0].id,'reopening Svenska re-runs preselection: the approved take wins');
  takeButtons(tree)[0].props.onClick();tree=settle();assert.equal(shownTake(tree),takes[2].id);
  h.props.inventory={families:[],videos:h.props.inventory.videos.filter(row=>row.id!==takes[2].id)};tree=settle();
  assert.equal(shownTake(tree),takes[0].id,'only a vanished take falls back to preselection');
});

test('Röst och tal shows the Röstprofil card only where the caller accepts a server-saved project',async()=>{
  const h=await panelHarness();h.props.dealerId='paow';h.props.projectDirty=false;h.props.project={...h.props.project,dealers:[{id:'paow',label:'Paow'}]};
  assert.equal(h.nodes(h.render(),node=>node.type===VoiceProfileStub).length,0);
  const saved=[];h.props.onProjectSaved=project=>saved.push(project);
  const card=h.nodes(h.render(),node=>node.type===VoiceProfileStub)[0];
  assert.equal(card.props.dealer.id,'paow');assert.equal(card.props.projectDirty,false);
  card.props.onSaved({revision:'r9'});assert.deepEqual(saved,[{revision:'r9'}]);
  const persona=h.nodes(h.render(),node=>node.type===PersonaProfileStub)[0];
  assert.equal(persona.props.dealer.id,'paow');assert.equal(persona.props.projectDirty,false);
  persona.props.onSaved({revision:'r10'});assert.deepEqual(saved,[{revision:'r9'},{revision:'r10'}]);
});

// T5: Dragan chooses a motion reference; "Begär AI-tal" opens only against this environment's verified bank.
async function draganMotionPanel(movingSpeechDealers) {
  const h=await panelHarness();h.props.dealerId='dragan';h.props.projectDirty=false;h.props.project={...h.props.project,dealers:[{id:'dragan',label:'Dragan'}]};
  if(movingSpeechDealers)h.props.movingSpeechDealers=movingSpeechDealers;
  h.props.inventory.videos=[{id:'dragan-vila',dealer:'dragan',available:true,bytes:100,sha256:'c'.repeat(64),duration:3,previewUrl:'/studio/api/videos/dragan-vila'}];
  h.render();h.flush();h.field(h.render(),'reference-video').props.onChange({target:{value:'dragan-vila'}});h.render();h.flush();
  h.field(h.render(),'reference-kind').props.onChange({target:{value:'motion-video'}});
  h.field(h.render(),'reference-offset').props.onChange({target:{value:'2875'}});h.render();h.flush();h.render();h.flush();
  return {h,tree:reviewReference(h)};
}
test('Dragan motion reference can be enabled against a verified bank and is saved as motion-video',async()=>{
  const {h,tree}=await draganMotionPanel(['jakob-2','dragan']);
  assert.equal(h.field(tree,'reference-kind').props.value,'motion-video');
  assert.equal(h.field(tree,'enable-speech').props.disabled,false,'a verified bank unlocks Begär AI-tal');
  h.field(tree,'enable-speech').props.onChange({target:{checked:true}});let next=h.render();
  assert.equal(h.field(next,'reference-kind').props.disabled,true,'the kind cannot change while speech is requested');
  assert.equal(h.button(next,'stage-profile').props.disabled,false);h.button(next,'stage-profile').props.onClick();
  const saved=h.props.project.dealers[0].speechProfile;
  assert.equal(saved.state,'enabled');assert.deepEqual(saved.reference,{kind:'motion-video',videoId:'dragan-vila',sha256:'c'.repeat(64),offsetMs:2875});
  assert.equal(saved.voice.voiceId,'7f95xPL4S3ySZ4OS1pw8');assert.equal(saved.voice.modelId,'eleven_multilingual_v2');assert.equal(h.calls.length,0);
});
test('persona dirty and busy join the panel navigation and mutation guards without blocking its own save',async()=>{
  const h=await panelHarness(),busy=[];h.props.projectDirty=false;h.props.onProjectSaved=()=>{};h.props.onBusyChange=value=>busy.push(value);
  h.render();h.flush();let tree=h.render();
  let persona=h.nodes(tree,node=>node.type===PersonaProfileStub)[0];
  persona.props.onDirtyChange(true);h.render();h.flush();tree=h.render();
  assert.equal(h.props.profileDirty,true,'the existing parent navigation guard receives the persona draft');
  persona=h.nodes(tree,node=>node.type===PersonaProfileStub)[0];assert.equal(persona.props.projectDirty,false,'persona dirty must not feed back into its own save blocker');
  const voiceFields=value=>h.nodes(value,node=>node.type==='fieldset'&&node.props.className==='space-y-3')[0];
  assert.equal(voiceFields(tree).props.disabled,true,'a second form must not create mutually blocked unsaved drafts');
  assert.equal(h.nodes(tree,node=>node.type===VoiceProfileStub)[0].props.projectDirty,true,'another whole-project writer cannot discard the persona draft');
  persona.props.onBusyChange(true);tree=h.render();
  assert.deepEqual(busy,[true]);assert.equal(voiceFields(tree).props.disabled,true);
  assert.equal(h.nodes(tree,node=>node.type===VoiceProfileStub)[0].props.blocked,true);
  h.nodes(tree,node=>node.type===PersonaProfileStub)[0].props.onBusyChange(false);tree=h.render();
  assert.deepEqual(busy,[true,false]);assert.equal(voiceFields(tree).props.disabled,true,'a failed save keeps the draft protected');
  h.nodes(tree,node=>node.type===PersonaProfileStub)[0].props.onDirtyChange(false);h.render();h.flush();tree=h.render();
  assert.equal(h.props.profileDirty,false);assert.equal(voiceFields(tree).props.disabled,false,'cancel releases the other form');
  h.field(tree,'voice-id').props.onChange({target:{value:'another-unsaved-draft'}});h.render();h.flush();tree=h.render();
  h.nodes(tree,node=>node.type===PersonaProfileStub)[0].props.onDirtyChange(false);h.render();h.flush();
  assert.equal(h.props.profileDirty,true,'cancelling persona cannot clear an independent voice draft');
});

test('without a verified bank a motion reference is kept as preparation for the bank build',async()=>{
  for(const banks of [undefined,['jakob-2']]){
    const {h,tree}=await draganMotionPanel(banks);
    assert.equal(h.field(tree,'enable-speech').props.disabled,true);
    assert.equal(h.nodes(tree,node=>node.props?.['data-note']==='moving-bank').length,1);
    h.button(tree,'stage-profile').props.onClick();
    const saved=h.props.project.dealers[0].speechProfile;
    assert.equal(saved.state,'preparation');assert.equal(saved.reference.kind,'motion-video');assert.equal(saved.reference.offsetMs,2875);
  }
});
