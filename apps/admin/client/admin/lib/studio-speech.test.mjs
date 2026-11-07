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
  for(const value of ['/admin-app/api/videos/own-take','/api/videos/own-take','/admin-app/api/replies/ab-12/video?dealer=paow'])assert.equal(studioSpeechMediaUrl(value),value);
  assert.equal(studioSpeechMediaUrl('/admin-app/api/speech-build?media='+'a'.repeat(32)+'&kind=video'),null);
  for(const value of ['https://provider.invalid/file','//outside.invalid','/api/voice/private','/admin-app/api/videos/id?token=secret','javascript:alert(1)','/admin-app/api/speech-build?media='+'a'.repeat(32)+'&kind=video&token=secret'])assert.equal(studioSpeechMediaUrl(value),null);
});

const VoiceProfileStub=()=>null;
const PersonaProfileStub=()=>null;
function recordingFixture(id='take-1',dealerId='dragan',status='approved') {
  const identity={dealerId,lineId:'goodluck',takeId:'goodluck_1',language:'en',exactText:'Original recorded words.',videoSha256:'a'.repeat(64),audioSha256:'b'.repeat(64),indexSha256:'c'.repeat(64),fps:25,frameCount:50,audioDelayMs:0,entryPose:'VILA',exitPose:'VILA',calibrationRevision:'test-1'};
  const proof=state=>({status:state,by:'Reviewer',at:'2026-10-15T10:00:00.000Z',identity:{...identity}});
  return {id,label:'Original take',dealer:dealerId,available:true,integrity:'verified',previewUrl:'/admin-app/api/videos/'+id,contentType:'video/mp4',sha256:identity.videoSha256,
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
test('audio-only and unavailable records remain files, never an inferred talvideo',()=>{
  const audio={id:'audio-only',label:'Audio only',dealer:'dragan',available:true,integrity:'verified',previewUrl:'/admin-app/api/videos/audio-only',contentType:'audio/mpeg',sha256:'f'.repeat(64),classification:{dealerId:'dragan',kind:'speech',eventId:'speak.goodluck',situation:'goodluck',mediaType:'audio'}};
  const row=studioRecordedSpeech({}, {videos:[audio]},'dragan')[0];assert.equal(row.audio,true);assert.equal(row.review,'missing-proof');assert.equal(row.exactText,'');assert.equal(row.available,true);
});

test('a silent gesture is listed as a gesture with nothing to review, not as a take missing its receipt',()=>{
  const gesture={id:'hush-lose',label:'Hyssj',dealer:'dragan',available:true,integrity:'verified',previewUrl:'/admin-app/api/videos/hush-lose',contentType:'video/mp4',sha256:'e'.repeat(64),
    classification:{dealerId:'dragan',kind:'speech',eventId:'speak.other',situation:'lose',silentGesture:true}};
  const row=studioRecordedSpeech({},{videos:[gesture]},'dragan')[0];
  assert.equal(row.review,'silent-gesture');assert.equal(row.speech,null);assert.equal(row.exactText,'');
  assert.equal(studioRecordedSpeechStatus(row),'Tyst gest · inget tal att granska');
  for(const broken of [{available:false},{integrity:'unavailable'}]){
    const missing=studioRecordedSpeech({},{videos:[{...gesture,...broken}]},'dragan')[0];
    assert.equal(missing.review,'unavailable');assert.equal(studioRecordedSpeechStatus(missing),'Filen är otillgänglig');
  }
});

// Shape of PAOW's imported takes in production: no receipt; language and take
// only in the import note, the same label once per language.
function importedTake(situation,take,language,extra={}) {
  const id=`${situation}-${take}-${language}`;
  return {id,label:`${situation}_${take}`,dealer:'paow',available:true,integrity:'verified',previewUrl:'/admin-app/api/videos/'+id,contentType:'video/mp4',sha256:createHash('sha256').update(id).digest('hex'),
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
// Talfack binding from Inspelat tal reuses bindClip; speak.other still needs a receipt.
function slotTake(index,situation,take,language,receipt=false) {
  const id=`30000000-0000-4000-8000-${String(index).padStart(12,'0')}`,sha256=createHash('sha256').update(id).digest('hex');
  const eventId=['goodluck','insurance','double'].includes(situation)?'speak.'+situation:'speak.other';
  const recordedSpeech=receipt?{schemaVersion:1,dealerId:'paow',lineId:situation,takeId:`${situation}_${take}`,language,exactText:'Lägg era insatser, tack.',
    videoSha256:sha256,audioSha256:'b'.repeat(64),indexSha256:'c'.repeat(64),fps:24,frameCount:72,audioDelayMs:0,entryPose:'VILA',exitPose:'VILA',
    calibrationRevision:'fixture-v1',recording:{status:'pending'},review:{status:'pending'}}:undefined;
  return {id,sha256,bytes:32,dealer:'paow',available:true,integrity:'verified',contentType:'video/mp4',label:`${situation}_${take}`,previewUrl:'/admin-app/api/videos/'+id,
    classification:{dealerId:'paow',eventId,situation,kind:'speech',role:'alternative',label:`${situation}_${take}`,playback:'once',
      notes:`Importförslag från kevin-paow-c7138759 · innehållet är inte visuellt godkänt. Språk i källan: ${language}. Tagning ${take} enligt källan.`,...(receipt?{recordedSpeech}:{})}};
}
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
