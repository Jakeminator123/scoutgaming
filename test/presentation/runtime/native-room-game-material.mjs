import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolveNativeRoomGameMaterial } from '../../../packages/presentation/server/native-room-game-material.mjs';
import { assertNativeRoomSequenceBudget, NATIVE_ROOM_PRESENTATION_CONTRACT, NATIVE_ROOM_CLIP_MARGIN_MS, NATIVE_ROOM_SPEECH_SLOTS,
  NATIVE_ROOM_UNMEASURED_LINE_MS,nativeRoomSilentLines,nativeRoomSequenceDurationMs,nativeRoomUnmeasuredLines } from '../../../packages/presentation/contracts/native-room-game-budget.mjs';
import { nativeRoomSpeechDurations } from '../../../packages/presentation/server/native-room-speech-clips.mjs';
import { readPackagePresentation } from '../../../packages/presentation/server/presentation-package.mjs';
import { planFilmedTimeline } from '../../../packages/presentation/runtime/filmed-deal-timeline.mjs';
import { recordedSpeechIdentity } from '../../../packages/presentation/contracts/recorded-speech.mjs';
import { presentationEvents } from '../../../services/game/presentation/partner-presentation.mjs';
import { createStudioRepository } from '../../../packages/studio-registry/server/document-repository.mjs';
import { canonicalStudioJson, validateStudioMedia } from '../../../packages/studio-registry/server/document-contract.mjs';
import { addDealer, createEmptyProject } from '../../../packages/presentation/contracts/studio-model.mjs';
import { createStudioMemoryPool } from '../../fixtures/studio-memory-pool.mjs';
import { INHERITED_FILM_BANK_ID, filmedProfileOrStandard, registeredFilmedProfile, registeredFilmedProfileById } from '../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { validateFilmedDealProfile } from '../../../packages/presentation/contracts/filmed-profile.mjs';
import { nativeRoomMaterialFixture, nativeRoomMaterialChoicesFixture, measuredFixtureRecord, withNativeFilmTransitions } from '../../fixtures/native-room-game-material.mjs';
import { nativeRoomFilmedPlanning } from '../../../packages/presentation/contracts/native-room-filmed-planning.mjs';
import { validateRoomGameMaterial } from '../../../packages/presentation/contracts/room-game-config.mjs';
import { usableSourceFit } from '../../../packages/presentation/server/frozen-dealer-presentation.mjs';

const resolve = f => resolveNativeRoomGameMaterial(f.input,{version:2});
const denied = reason => error => error?.code === 'studio_room_game_material_unavailable' && error.statusCode === 422 && (!reason || error.reason === reason);
const rebindSpeech = row => {
  const speech = row.classification.recordedSpeech, identity = recordedSpeechIdentity(speech);
  speech.recording.identity = structuredClone(identity); speech.review.identity = structuredClone(identity);
};
const guard = (material,steps,draws) => assertNativeRoomSequenceBudget({material,steps,draws,presentationContract:NATIVE_ROOM_PRESENTATION_CONTRACT});

test('native producer uses complete measured frozen Dragan and standard bank copy banks without changing inputs', () => {
  for (const [dealerId,copyOf] of [['dragan',null],['jakob-2','standard']]) for (const language of ['sv','en']) {
    const f = nativeRoomMaterialFixture({dealerId,copyOf,language}), before = structuredClone(f.input), result = resolve(f);
    assert.deepEqual(f.input,before);
    assert.equal(result.dealerId,dealerId); assert.equal(result.language,language);
    assert.match(result.revision,/^native-film-v2-[a-f0-9]{64}$/);
    assert.equal(result.media.length,46);
    assert.deepEqual(new Set(result.media.map(row => row.id)),new Set(f.records.map(row => row.id)));
    assert.equal(result.cardMs,dealerId === 'dragan' ? 2830 : 2580);
    assert.equal(result.leadMs,dealerId === 'dragan' ? 9205 : 9914);
    assert.deepEqual(resolve(f),result);
  }
});

test('branding-only republication preserves material revision; another room does not', () => {
  const f = nativeRoomMaterialFixture(), original = resolve(f);
  f.input.package.revision += 1;
  f.input.package.branding.theme = 'another-brand';
  assert.deepEqual(resolve(f),original);
  f.input.room.id = 'room-other'; f.input.package.tables = ['room-other'];
  assert.notEqual(resolve(f).revision,original.revision);
});

test('room override selects its complete frozen bank and only its effective dealer changes the material revision', () => {
  const f=nativeRoomMaterialChoicesFixture(),pack=f.input.package,roomId=f.input.room.id;
  const original=resolve(f);assert.equal(original.dealerId,'dragan');
  pack.branding.dealer=null;
  assert.deepEqual(resolve(f),original,'the existing cleared operator default keeps the lane default');
  delete pack.branding.dealer;
  pack.branding.roomOverrides={'room-other':{dealer:'paow'}};
  assert.deepEqual(resolve(f),original,'another room cannot change this material');
  pack.branding.dealer='paow';
  const operatorDefault=resolve(f);assert.equal(operatorDefault.dealerId,'paow');
  pack.branding.roomOverrides[roomId]={dealer:'dragan'};
  assert.deepEqual(resolve(f),original,'the room overrides its operator default');
  pack.branding.roomOverrides[roomId]={dealer:'paow'};
  const selected=resolve(f);assert.deepEqual(selected,operatorDefault);
  assert.notEqual(selected.revision,original.revision);
  assert.deepEqual(selected.media.map(row=>row.id),f.records.filter(row=>row.classification.dealerId==='paow').map(row=>row.id).sort());
  pack.revision++;
  assert.deepEqual(resolve(f),selected,'outer publication revision does not change identical material');
});

test('room override never substitutes the template dealer for missing or unauthorized material', () => {
  for(const dealer of ['nora','',null]) {
    const f=nativeRoomMaterialChoicesFixture();
    f.input.package.branding.roomOverrides={[f.input.room.id]:{dealer}};
    assert.throws(()=>resolve(f),denied('native_material_dealer_missing'));
  }
  const f=nativeRoomMaterialChoicesFixture(),take=f.records.find(row=>row.classification.dealerId==='paow'&&row.classification.kind==='action');
  f.presentation.playback.media=f.records.filter(row=>row.id!==take.id);
  for(const line of f.presentation.playback.lines)for(const variant of line.variants)if(variant.videoGenerationId===take.id)variant.videoGenerationId=null;
  f.recapture();
  assert.equal(resolve(f).dealerId,'dragan','the template bank remains complete');
  f.input.package.branding.roomOverrides={[f.input.room.id]:{dealer:'paow'}};
  assert.throws(()=>resolve(f),denied('native_material_bank_incomplete'));
});

test('missing measurement and a foreign language refuse native publication', () => {
  const missing = nativeRoomMaterialFixture(); delete missing.records.find(row => row.classification.kind === 'speech').mediaTiming; missing.recapture();
  assert.throws(() => resolve(missing),denied('native_material_measurement_missing'));
  const language = nativeRoomMaterialFixture(); language.input.language = 'en';
  assert.throws(() => resolve(language),denied('native_material_speech_unbound'));
});

test('measurement hashes, frames, identity and approval cannot be substituted', () => {
  const mutations = [
    row => { row.mediaTiming.sha256 = 'f'.repeat(64); },
    row => { measuredFixtureRecord(row,{frames:49,audioEndUs:2_000_000}); },
    row => { row.mediaTiming.recordedSpeechIdentitySha256 = 'e'.repeat(64); },
    row => { row.classification.recordedSpeech.review = {status:'pending'}; },
  ];
  for (const mutate of mutations) {
    const f = nativeRoomMaterialFixture(); mutate(f.records.find(row => row.classification.kind === 'speech'));
    // Either the shared frozen-record validator or the producer must reject it.
    assert.throws(() => {f.recapture();resolve(f);});
  }
});

test('missing film take, substituted profile frames and cut action audio are rejected', () => {
  const f = nativeRoomMaterialFixture(), row = f.records.find(row => row.classification.kind === 'action');
  f.presentation.playback.media = f.records.filter(candidate => candidate.id !== row.id);
  for (const line of f.presentation.playback.lines) for (const variant of line.variants) if (variant.videoGenerationId === row.id) variant.videoGenerationId = null;
  f.recapture(); assert.throws(() => resolve(f),denied('native_material_bank_incomplete'));
  const frames = nativeRoomMaterialFixture(), action = frames.records.find(row => row.classification.kind === 'action');
  measuredFixtureRecord(action,{frames:action.mediaTiming.video.frameCount+1}); frames.recapture();
  assert.throws(() => resolve(frames),denied('native_material_take_mismatch'));
  const audio = nativeRoomMaterialFixture(), sound = audio.records.find(row => row.classification.kind === 'action');
  measuredFixtureRecord(sound,{frames:sound.mediaTiming.video.frameCount,audioEndUs:2_000_000}); audio.recapture();
  assert.throws(() => resolve(audio),denied('native_material_take_audio_truncated'));
});

test('whole spoken audio tail is budgeted and the material limit never trims it', () => {
  const f = nativeRoomMaterialFixture(), before = resolve(f), speech = f.records.find(row => row.classification.situation === 'placebets');
  measuredFixtureRecord(speech,{audioEndUs:3_000_000}); f.recapture();
  const after = resolve(f);
  assert.equal(after.leadMs-before.leadMs,3000); assert.notEqual(after.revision,before.revision);
  measuredFixtureRecord(speech,{audioEndUs:30_000_000}); f.recapture();
  assert.throws(() => resolve(f),denied('native_material_timing_limit'));
});

test('every extra selected speech variant is admitted and budgeted or explicitly rejected', () => {
  const f = nativeRoomMaterialFixture(), before = resolve(f), original = f.records.find(row => row.classification.situation === 'goodluck');
  const extra = structuredClone(original); extra.id = '20000000-0000-4000-8000-000000000001';
  extra.sha256 = createHash('sha256').update('synthetic additional speech').digest('hex');
  extra.pathname = `croupier/media/dealers/dragan/review/uploads/${extra.id}/${extra.sha256}.mp4`;
  extra.classification.recordedSpeech.videoSha256 = extra.sha256;
  extra.classification.recordedSpeech.takeId = 'goodluck_2';
  extra.classification.recordedSpeech.frameCount = 96; rebindSpeech(extra);
  measuredFixtureRecord(extra,{frames:96,audioEndUs:4_000_000}); f.records.push(extra);
  const line = f.presentation.playback.lines.find(row => row.eventId === 'speak.goodluck');
  line.variants.push({...structuredClone(line.variants[0]),id:'dragan.speak.goodluck.extra',videoGenerationId:extra.id,selection:{rules:true,random:true,model:true}});
  f.recapture(); const result = resolve(f);
  assert.equal(result.media.length,47); assert.ok(result.media.some(row => row.id === extra.id));
  assert.equal(result.leadMs-before.leadMs,4000);
  extra.classification.recordedSpeech.review = {status:'pending'}; f.recapture();
  assert.throws(() => resolve(f),denied('native_material_speech_unbound'));
});

test('native sequence guard rejects new unsupported events, counts and contracts', () => {
  const material = resolve(nativeRoomMaterialFixture());
  const deal = {type:'deal',to:'box',box:0,faceDown:false,shoeDraw:1};
  const reveal = {type:'reveal',to:'dealer',shoeDraw:2};
  assert.equal(guard(material,[reveal,{type:'speak',line:'win'}],0),true);
  assert.equal(guard(material,[{type:'speak',line:'double'},deal,reveal,{type:'speak',line:'win'}],1),true);
  for (const [steps,draws] of [
    [[deal],0], [[deal,deal],2], [[reveal,reveal],0], [[{type:'speak',line:'placebets'}],0],
    [[{type:'speak',line:'goodluck'},{type:'speak',line:'insurance'},{type:'speak',line:'win'}],0],
    [[{type:'speak',line:'insurance'},{type:'speak',line:'win'}],0], [[{type:'new-timed-media'}],0],
    [[{...deal,box:7}],1], [[{type:'idle'}],0],
  ]) assert.throws(() => guard(material,steps,draws),{code:'native_room_sequence_unsupported'});
  assert.throws(() => assertNativeRoomSequenceBudget({material,steps:[],draws:0,presentationContract:'blackjack-presentation/2'}),{code:'native_room_sequence_unsupported'});
  assert.equal(assertNativeRoomSequenceBudget({material:{revision:'existing-format'},steps:[{type:'old-event'}],draws:0}),false);
});

test('real presentation generator satisfies native bounds for start, insurance and double settlement', () => {
  const material = resolve(nativeRoomMaterialFixture());
  const card = (r,shoeDraw) => ({r,s:'h',shoeDraw});
  const initial = {round:{phase:'decisions',holeDraw:4,hands:[{box:0,stake:10,cards:[card('8',1),card('9',3)],result:0}],dealer:[card('6',2)]}};
  const insured = structuredClone(initial); insured.round.phase = 'insurance'; insured.round.dealer[0].r = 'A';
  const settled = structuredClone(initial); settled.round.phase = 'settled'; settled.round.dealer.push(card('K',4),card('7',5)); settled.round.hands[0].result=20;
  for (const [before,after,op,action] of [[null,initial,'start',null],[null,insured,'start',null],[null,settled,'start',null],[initial,settled,'act','double'],[insured,settled,'insurance',null]]) {
    const steps = presentationEvents(before,after,op,{action});
    assert.equal(guard(material,steps,steps.filter(row => row.type === 'deal').length),true);
  }
});

test('unknown extra action bytes and foreign room ownership cannot enter the material', () => {
  const wrong = nativeRoomMaterialFixture(); wrong.input.package.operatorId = 'another-operator';
  assert.throws(() => resolve(wrong),denied('native_material_room_mismatch'));
  const f = nativeRoomMaterialFixture(), source = f.records.find(row => row.classification.kind === 'action');
  const extra = structuredClone(source); extra.id = '30000000-0000-4000-8000-000000000001';
  extra.sha256 = createHash('sha256').update('unknown action bytes').digest('hex');
  extra.pathname = `croupier/media/dealers/dragan/review/uploads/${extra.id}/${extra.sha256}.mp4`;
  measuredFixtureRecord(extra,{frames:source.mediaTiming.video.frameCount}); f.records.push(extra);
  const line = f.presentation.playback.lines.find(row => row.eventId === source.classification.eventId);
  line.variants.push({...structuredClone(line.variants[0]),id:'dragan.'+line.eventId+'.unknown-extra',videoGenerationId:extra.id});
  f.recapture(); assert.throws(() => resolve(f),denied('native_material_take_unrecognized'));
});

test('explicit measured shoe transitions contribute their entire durations to every shot bound', () => {
  const f = nativeRoomMaterialFixture(), before = resolve(f);
  const line = f.presentation.playback.lines.find(row => row.eventId === 'transition.shoe');
  for (const [index,situation,frames,startPose,endPose] of [[1,'to-shoe',48,'VILA','REDO'],[2,'from-shoe',24,'REDO','VILA']]) {
    const row = structuredClone(f.records.find(item => item.classification.kind === 'action'));
    row.id = `40000000-0000-4000-8000-00000000000${index}`;
    row.sha256 = createHash('sha256').update('synthetic '+situation).digest('hex');
    row.pathname = `croupier/media/dealers/dragan/review/uploads/${row.id}/${row.sha256}.mp4`;
    Object.assign(row.classification,{eventId:'transition.shoe',situation,startPose,endPose});
    measuredFixtureRecord(row,{frames}); f.records.push(row);
    line.variants.push({...structuredClone(line.variants[0]),id:`dragan.transition.shoe.slot.${situation}`,videoGenerationId:row.id});
  }
  f.recapture(); const after = resolve(f);
  assert.equal(after.leadMs-before.leadMs,3000); assert.equal(after.cardMs-before.cardMs,3000);
  delete f.records.at(-1).classification.startPose; delete f.records.at(-1).classification.endPose;
  f.recapture(); assert.throws(() => resolve(f),denied('native_material_transition_pose_missing'));
});

test('actual betting-window instructions are bounded to one placebets and idle', () => {
  // This unit exercises the independent instruction contract, not publication.
  const material = {revision:'native-film-v1-'+'a'.repeat(64),dealerId:'dragan',language:'sv',leadMs:10000,cardMs:3000,
    media:[{id:'10000000-0000-4000-8000-000000000001',sha256:'b'.repeat(64)}]};
  const steps = presentationEvents(null,null,'collect');
  const window = values => assertNativeRoomSequenceBudget({material,steps,draws:0,kind:'window',presentationContract:NATIVE_ROOM_PRESENTATION_CONTRACT,...values});
  assert.equal(window({}),true);
  for (const change of [{draws:1},{steps:[...steps,{type:'speak',line:'goodluck'}]},
    {steps:[{type:'speak',line:'win'},{type:'idle'}]},{steps:[...steps].reverse()},
    {steps:[{type:'idle'}]},{kind:'collect'},{presentationContract:'blackjack-presentation/2'}]) {
    assert.throws(() => window(change),{code:'native_room_sequence_unsupported'});
  }
});

test('additional approved Admin speech slots stay frozen and bounded alongside the runtime core',()=>{
  const core=resolve(nativeRoomMaterialFixture()),full=nativeRoomMaterialFixture({allSpeechSlots:true});
  const material=resolve(full);
  assert.equal(material.media.length,54);assert.equal(material.leadMs,core.leadMs);
  assert.equal(material.cardMs,core.cardMs);assert.notEqual(material.revision,core.revision);
  const greeting=full.records.find(row=>row.classification.situation==='greeting');
  assert.ok(material.media.some(row=>row.id===greeting.id&&row.sha256===greeting.sha256));
  // Smet slut: the line for a spent speech budget is listed, and a longer take of it never widens a plan's reserve.
  const nofunds=full.records.find(row=>row.classification.situation==='nofunds');
  assert.ok(material.media.some(row=>row.id===nofunds.id&&row.sha256===nofunds.sha256));
  nofunds.classification.recordedSpeech.frameCount=480;rebindSpeech(nofunds);measuredFixtureRecord(nofunds,{frames:480,audioEndUs:19900000});
  full.recapture();assert.equal(resolve(full).leadMs,core.leadMs);
  greeting.classification.recordedSpeech.review={status:'pending'};full.recapture();
  assert.throws(()=>resolve(full),denied('native_material_speech_unbound'));
});

test('each serialized clip keeps its own whole-millisecond container allowance',()=>{
  const f=nativeRoomMaterialFixture({dealerId:'jakob-2',copyOf:'standard'});
  for(const row of f.records.filter(row=>row.classification.kind==='speech')){
    row.classification.recordedSpeech.frameCount=50;rebindSpeech(row);
    measuredFixtureRecord(row,{frames:50,audioEndUs:2000000});
  }
  f.recapture();const result=resolve(f);
  const reveal=f.records.find(row=>row.classification.eventId==='reveal.dealer');
  // 50/24 seconds is represented by a 2084ms MP4 edit. There can be
  // a preceding placebets and two spoken lines, each with this allowance.
  assert.equal(result.leadMs,1500+Math.ceil(reveal.mediaTiming.endUs/1000)+80+3*2084);
});

test('reachable native banks work for all saved transition directions and fail on a reachable missing take',()=>{
  // Dragan's code bank and a frozen studio copy of the standard bank; v1 can carry neither reduced bank.
  for(const [dealerId,copyOf,v1Reason] of [['dragan',null,'native_material_bank_incomplete'],['jakob-2','standard','native_material_contract_unsupported']])
  for(const toShoe of [false,true])for(const fromShoe of [false,true]) {
    const f=withNativeFilmTransitions(nativeRoomMaterialFixture({dealerId,copyOf}),{toShoe,fromShoe});
    const material=resolve(f),full=resolve(nativeRoomMaterialFixture({dealerId,copyOf}));
    assert.ok(f.records.filter(row=>row.classification.kind==='action'&&row.classification.eventId!=='transition.shoe').length<35);
    assert.equal(Boolean(material.film.transitions.toShoe),toShoe);assert.equal(Boolean(material.film.transitions.fromShoe),fromShoe);
    assert.notEqual(material.revision,full.revision);
    for(let box=0;box<7;box++)assert.equal(guard(material,[{type:'deal',to:'box',box,shoeDraw:100,faceDown:false}],1),true);
    assert.throws(()=>resolveNativeRoomGameMaterial(f.input,{version:1}),denied(v1Reason));
    const flip=f.records.find(row=>row.sha256===f.profile.takes.find(t=>t.target==='flip').sha256);
    f.records.splice(f.records.indexOf(flip),1);
    for(const line of f.presentation.playback.lines)for(const v of line.variants)if(v.videoGenerationId===flip.id)v.videoGenerationId=null;
    f.recapture();assert.throws(()=>resolve(f),denied('native_material_bank_incomplete'));
  }
});

test('historical v1 identity is reproducible and cannot acquire a v2 topology by changing prefix',()=>{
  const f=nativeRoomMaterialFixture(),v1=resolveNativeRoomGameMaterial(f.input,{version:1});
  assert.match(v1.revision,/^native-film-v1-[a-f0-9]{64}$/);assert.equal(Object.hasOwn(v1,'film'),false);
  assert.deepEqual(resolveNativeRoomGameMaterial(f.input,{version:1}),v1);
  const spoof={...v1,revision:v1.revision.replace('v1','v2')};
  assert.throws(()=>guard(spoof,[],0),{code:'native_room_sequence_unsupported'});
});

test('precommit guard plans exact frozen takes, rejecting absent bytes and altered topology',()=>{
  const f=withNativeFilmTransitions(nativeRoomMaterialFixture()),material=resolve(f);
  const steps=[{type:'deal',to:'box',box:6,faceDown:false,shoeDraw:91}],take=f.profile.takes.find(row=>row.key==='7:base');
  assert.equal(guard(material,steps,1),true);
  const missing=structuredClone(material);missing.media=missing.media.filter(row=>row.sha256!==take.sha256);
  assert.throws(()=>guard(missing,steps,1),{code:'native_room_sequence_unsupported'});
  const changed=structuredClone(material);changed.film.transitions.toShoe=null;
  assert.throws(()=>guard(changed,steps,1),{code:'native_room_sequence_unsupported'});
  const unknown=structuredClone(material);unknown.film.profileId='unknown-profile';
  assert.throws(()=>guard(unknown,steps,1),{code:'native_room_sequence_unsupported'});
});

test('v1 retains the historical embedded-entry fallback for a mismatched explicit shoe slot',()=>{
  const f=withNativeFilmTransitions(nativeRoomMaterialFixture(),{toShoe:false,fromShoe:true,reduce:false});
  const line=f.presentation.playback.lines.find(row=>row.eventId==='transition.shoe');
  const from=line.variants.find(row=>row.id==='dragan.transition.shoe.slot.from-shoe');
  line.variants.push({...structuredClone(from),id:'dragan.transition.shoe.slot.to-shoe'});
  f.recapture();
  const legacy=resolveNativeRoomGameMaterial(f.input,{version:1});
  assert.match(legacy.revision,/^native-film-v1-/);assert.equal(legacy.media.length,f.records.length);
  assert.equal(Object.hasOwn(legacy,'film'),false);
  assert.throws(()=>resolve(f),denied('native_material_transition_pose_missing'));
});

test('Admin speech review of the ten bound takes of a standard bank copy satisfies the native speech precondition after the package recaptures it',async()=>{
  const f=nativeRoomMaterialFixture({dealerId:'jakob-2',copyOf:'standard',speechSchemaVersion:2});
  const pool=createStudioMemoryPool(),repository=createStudioRepository({pool,scope:{environment:'test',workspaceId:'jakob-2-speech-review'}});
  await repository.initializeDocument('project',{value:addDealer(createEmptyProject(),'jakob-2','Jakob 2'),actor:'Fixture'});
  const speechRows=f.records.filter(row=>row.classification.kind==='speech');
  assert.equal(speechRows.length,10);
  // Start from the state imports leave: verified only by the server inspector,
  // with the human AV review still pending.
  const measured=[];
  for(const row of speechRows){
    const {mediaTiming,...input}=structuredClone(row);
    Object.assign(input.classification.recordedSpeech,{source:{status:'pending'},review:{status:'pending'}});
    const registered=(await repository.registerMedia(input,{actor:'Uploader'})).media;
    measured.push(await repository.saveMediaTiming(row.id,{sha256:row.sha256,expectedRevision:registered.revision,mediaTiming,actor:'Inspector'}));
  }
  const freeze=stored=>{for(const {revision,updatedAt,...record} of stored)Object.assign(f.records.find(row=>row.id===record.id),structuredClone(record));f.recapture();};
  freeze(measured);
  assert.throws(()=>resolve(f),denied('native_material_speech_unbound'));
  const approved=[];
  for(const record of measured)approved.push(await repository.reviewRecordedSpeech(record.id,{sha256:record.sha256,expectedRevision:record.revision,
    expectedIdentity:recordedSpeechIdentity(record.classification.recordedSpeech),verdict:'approved',actor:'Jakob'}));
  assert.throws(()=>resolve(f),denied('native_material_speech_unbound'),'the previously frozen package keeps its pending takes');
  freeze(approved);
  const result=resolve(f);
  assert.equal(result.dealerId,'jakob-2');
  for(const record of approved){
    assert.ok(result.media.some(row=>row.id===record.id&&row.sha256===record.sha256));
    const {revision,updatedAt,...stored}=record,frozen=f.records.find(row=>row.id===record.id);
    // room-game-config publication additionally requires the registered row to equal the frozen copy.
    assert.equal(canonicalStudioJson(validateStudioMedia(stored)),canonicalStudioJson(validateStudioMedia(frozen)));
  }
});

test('a new dealer with a frozen copy of the standard bank\'s landings publishes film v2; without it the dealer inherits the standard bank and its own clips are not the bank\'s takes',()=>{
  const f=nativeRoomMaterialFixture({dealerId:'jakob-2',copyOf:'standard'}),row=f.presentation.registeredDealers[0];
  const material=resolve(f);
  assert.equal(material.dealerId,'jakob-2');assert.match(material.revision,/^native-film-v2-[a-f0-9]{64}$/);
  assert.deepEqual(material.film.profile,row.filmedProfile);assert.equal(material.film.schemaVersion,2);assert.equal(material.film.profileId,row.filmedProfile.id);
  assert.equal(material.cardMs,2580);assert.equal(material.leadMs,9914,'the copy keeps the standard bank timing');
  const planning=nativeRoomFilmedPlanning(material);
  assert.equal(planning.profile.id,row.filmedProfile.id);assert.deepEqual(planning.profile.positions,f.profile.positions);
  assert.ok(planning.profile.takes.every(take=>take.sha256===row.filmedProfile.takes[take.key].sha256),'planning reads the frozen own clips');
  const steps=[{type:'deal',to:'box',box:6,faceDown:false,shoeDraw:91}];
  assert.equal(guard(material,steps,1),true,'the commit guard plans the dealer\'s own frozen clips');
  const own=new Set(Object.entries(row.filmedProfile.takes).filter(([key])=>key.startsWith('7:')).map(([,take])=>take.sha256));
  assert.throws(()=>guard({...material,media:material.media.filter(item=>!own.has(item.sha256))},steps,1),{code:'native_room_sequence_unsupported'});
  assert.throws(()=>resolveNativeRoomGameMaterial(f.input,{version:1}),denied('native_material_contract_unsupported'),'v1 cannot carry the profile');
  for(const patch of [{profile:{...material.film.profile,id:'studio-jakob-2-00000000'}},{schemaVersion:1}])
    assert.throws(()=>nativeRoomFilmedPlanning({...material,film:{...material.film,...patch}}));
  assert.throws(()=>validateRoomGameMaterial({...material,film:{...material.film,profile:null}},{dealerId:'jakob-2',language:'sv'}));
  // Without the frozen copy the dealer inherits the standard bank (#657); its own clips never pass as the bank's exact takes.
  delete row.filmedProfile;f.recapture();
  assert.throws(()=>resolve(f),denied('native_material_take_unrecognized'));
});

test('historical Dragan packages keep exact revisions; new personas change revision without changing media',()=>{
  // Only code dealers carry film v1 material; the code dealer paow and its revisions are gone (the standard bank is no dealer).
  const locked={dragan:['native-film-v1-ad3890a829d216c487a416e2fe6ac8c5f4ee9a9eb0e6bd22007dad4fa9321828','native-film-v2-755570a377cfd6d26d6536da6f930d12afa63a2d39608b4679dac74c5cb692d6']};
  for(const [dealerId,[v1,v2]] of Object.entries(locked)){
    const f=nativeRoomMaterialFixture({dealerId}),withPersona=resolve(f);
    const withPersonaV1=resolveNativeRoomGameMaterial(f.input,{version:1});
    // Reconstruct the historical package explicitly; its proof predates personas.
    for(const row of f.presentation.registeredDealers){delete row.personaProfile;delete row.personaRevision;}
    f.recapture();
    const material=resolve(f);
    assert.equal(resolveNativeRoomGameMaterial(f.input,{version:1}).revision,v1);assert.equal(material.revision,v2);
    assert.deepEqual(Object.keys(material.film).sort(),['profileId','schemaVersion','transitions']);assert.equal(material.film.schemaVersion,1);
    assert.notEqual(withPersonaV1.revision,v1);assert.notEqual(withPersona.revision,v2);
    assert.deepEqual({...withPersona,revision:material.revision},material,'persona capture preserves all media, film and timing fields');
    assert.deepEqual({...withPersonaV1,revision:v1},resolveNativeRoomGameMaterial(f.input,{version:1}));
  }
});

test('a factory dealer\'s longer -iu clips (68-81 frames) publish at their own frame count with the standard bank\'s landings',()=>{
  const copyFrames={'1:i':68,'4:i':74,'dealer:i':81},standard=registeredFilmedProfileById(INHERITED_FILM_BANK_ID);
  const f=nativeRoomMaterialFixture({dealerId:'jakob-2',copyOf:'standard',copyFrames}),material=resolve(f);
  const expanded=nativeRoomFilmedPlanning(material).profile;
  for(const [key,frames] of Object.entries(copyFrames)){
    const take=expanded.takes.find(row=>row.key===key),code=standard.takes.find(row=>row.key===key);
    assert.equal(take.frames,frames);assert.deepEqual({...take,frames:code.frames,sha256:code.sha256,repositoryPath:code.repositoryPath},code);
  }
  // Kevin's 60-frame clip does not match a take frozen at 74 frames.
  const row=f.records.find(item=>item.sha256===f.presentation.registeredDealers[0].filmedProfile.takes['4:i'].sha256);
  measuredFixtureRecord(row,{frames:60,fps:24});f.recapture();
  assert.throws(()=>resolve(f),denied('native_material_take_mismatch'));
});

test('a registered dealer without its own filmed profile inherits the standard bank geometry instead of being blocked', () => {
  const standard = registeredFilmedProfileById(INHERITED_FILM_BANK_ID), inherited = filmedProfileOrStandard('jakob-2');
  assert.equal(registeredFilmedProfile('jakob-2'), null, 'the strict register still names only filmed dealers');
  // The marker's value is frozen: published material digests the inherited profile (profileSha256).
  assert.equal(inherited.inherited, 'paow');
  assert.equal(inherited.id, standard.id, 'the inherited profile keeps the bank id, never the dealer id');
  assert.deepEqual(inherited.positions, standard.positions); assert.deepEqual(inherited.card, standard.card); assert.deepEqual(inherited.plane, standard.plane);
  validateFilmedDealProfile(inherited);
  assert.equal(filmedProfileOrStandard('dragan'), registeredFilmedProfile('dragan'), 'a code dealer keeps its own');
  assert.equal(filmedProfileOrStandard('paow'), inherited, 'the bank is no dealer: dealer paow inherits it like any other');
  for (const value of [undefined, 7, '', 'Bad Id', '__proto__!']) assert.equal(filmedProfileOrStandard(value), null);
  assert.throws(() => validateFilmedDealProfile({...standard, inherited: 'jakob-2'}));
  // Past the profile check; the takes still bind to the bank's exact files, so the
  // dealer's own bank (here none) is what fails, not a missing profile.
  const f = nativeRoomMaterialFixture({dealerId:'jakob-2'});
  assert.ok(f.presentation.registeredDealers.some(row => row.id === 'jakob-2'));
  assert.throws(() => resolve(f), denied('native_material_bank_incomplete'));
});

test('a measured clip placement never blocks publication; one off the clip\'s frame grid is stale and stripped for the player', () => {
  const fitted = (fit) => {
    const f = nativeRoomMaterialFixture(), row = f.records.find(item => item.classification.kind === 'action');
    const frames = row.mediaTiming.video.frameCount;
    row.classification.sourceFit = {schemaVersion:1,plane:{width:1080,height:1920,fps:24},lead:0,cuts:[],fits:[[1,0,0]],...fit(frames)};
    f.recapture(); return {f,row};
  };
  const exact = fitted(frames => ({lead:1,cuts:[frames-1],fits:[[0.97,17,14],[1,0,0]]}));
  assert.match(resolve(exact.f).revision,/^native-film-v2-/);
  assert.deepEqual(usableSourceFit(exact.row),exact.row.classification.sourceFit,'a fit on the clip\'s own grid reaches the player');
  // The measured timing has no picture size: another plane aspect publishes; the player draws it unfitted.
  assert.match(resolve(fitted(() => ({plane:{width:1920,height:1080,fps:24}})).f).revision,/^native-film-v2-/);
  for (const fit of [frames => ({lead:frames}), frames => ({cuts:[frames],fits:[[1,0,0],[1,0,0]]}), () => ({plane:{width:1080,height:1920,fps:25}})]) {
    const stale = fitted(fit);
    assert.match(resolve(stale.f).revision,/^native-film-v2-/,'Jakob\'s rule: a deviating or stale fit is a warning, never a block');
    assert.equal(usableSourceFit(stale.row),null,'the player draws the clip without the stale fit');
  }
  assert.equal(usableSourceFit({classification:{sourceFit:exact.row.classification.sourceFit}}),exact.row.classification.sourceFit,'without timing the fit cannot be checked and is kept');
  assert.equal(usableSourceFit({classification:{}}),null);
});

// Production 5 Nov 2026 (motor 34e0968a6, Vera and Orbit; the receipts' leadMs 20 790 and cardMs 3 455): a hand took
// about 60 s from Redo to result, and the dealer rested inside the frozen reserve leadMs + draws * cardMs. The opening
// plan (speak:goodluck, four deals, turn) held 34 610 ms and the dealer's turn (reveal, settle, speak:win or lose)
// 20 790 ms, for about 13 s and 7.5 s of film. This synthetic replica (a standard bank copy, 875 ms shoe clips, every line a
// silent 121-frame gesture) reproduces both receipts' leadMs and cardMs exactly; Orbit's receipt has the same plans
// and the same totals, so the same replica stands for it. Every hash and id is synthetic.
function veraReplica() {
  const f = withNativeFilmTransitions(nativeRoomMaterialFixture({dealerId:'vera-v1',copyOf:'standard',silentGestureSlots:[...NATIVE_ROOM_SPEECH_SLOTS],gestureFrames:121}),
    {frames:{toShoe:21,fromShoe:21}});
  const material = resolve(f), pack = f.input.package;
  const config = {operatorId:pack.operatorId,packageRevision:pack.revision,language:'sv',material,
    presentationHash:createHash('sha256').update(canonicalStudioJson(readPackagePresentation(pack))).digest('hex')};
  // speechMs: what a heard line of the gesture's length would hold. The gestures themselves hold nothing (durations).
  return {f,material,pack,config,durations:nativeRoomSpeechDurations({package:pack,config}),
    speechMs:Object.fromEntries([...NATIVE_ROOM_SPEECH_SLOTS].sort().map(line=>[line,5042]))};
}
const box = 3, deal = (shoeDraw,to,card,faceDown=false) => ({type:'deal',to,box:to==='box'?box:null,handIndex:to==='box'?0:null,card:faceDown?null:card,faceDown,shoeDraw});
const opening = (extra=[]) => [{type:'speak',line:'goodluck',blocking:true},deal(1,'box',{r:'9',s:'H'}),deal(2,'dealer',{r:'7',s:'S'}),
  deal(3,'box',{r:'K',s:'H'}),deal(4,'dealer',null,true),...extra];
const dealerTurn = (line,draws=0) => [{type:'reveal',to:'dealer',card:{r:'6',s:'C'},shoeDraw:4},
  ...Array.from({length:draws},(_,i)=>deal(5+i,'dealer',{r:'2',s:'D'})),{type:'settle',dealerTotal:draws?18:16,dealerBlackjack:false,hands:[]},{type:'speak',line}];
// The film as the browser plays it (filmed-deal-timeline.mjs), summed step by step, and the clips it plays.
function film(material,steps,speechMs) {
  const timeline = planFilmedTimeline({...nativeRoomFilmedPlanning(material),events:steps});
  assert.equal(timeline.complete,true,timeline.reason);
  const chain = timeline.steps.length ? timeline.leadMs+timeline.steps.reduce((sum,step)=>sum+(step.beforeMs??0)+step.durationMs+(step.afterMs??0)+step.gapAfterMs,0) : 0;
  const spoken = steps.filter(event=>event.type==='speak');
  return {ms:chain+spoken.reduce((sum,event)=>sum+speechMs[event.line],0),
    clips:spoken.length+timeline.steps.reduce((sum,step)=>sum+1+(step.beforeMs>0)+(step.afterMs>0),0)};
}

test('a plan that speaks is timed by its own lines and film plus a margin per clip, not the frozen reserve', () => {
  const {material,speechMs} = veraReplica();
  assert.deepEqual([material.leadMs,material.cardMs],[20790,3455],'the replica reproduces the receipts');
  assert.equal(NATIVE_ROOM_CLIP_MARGIN_MS,400);
  const cases = [
    // [plan, steps, before (the reserve the receipts show), after]
    ['opening: goodluck, four deals, turn',opening([{type:'turn',box,handIndex:0,legalActions:['hit','stand']}]),34610,15597],
    ['dealer turn: reveal, settle, win',dealerTurn('win'),20790,9756],
    ['dealer turn: reveal, settle, lose',dealerTurn('lose'),20790,9756],
    ['dealer turn with one draw',dealerTurn('lose',1),24245,14411],
  ];
  for (const [label,steps,before,after] of cases) {
    const draws = steps.filter(event=>event.type==='deal').length;
    guard(material,steps,draws);
    // Jakob 6 Nov 2026 (the first hand after an engine restart): without measured lines the plan plays the same chain
    // with the bounded allowance for its line, never the frozen reserve.
    assert.equal(nativeRoomSequenceDurationMs(material,steps),after-(5042-NATIVE_ROOM_UNMEASURED_LINE_MS),label+': unmeasured, the allowance');
    assert.equal(material.leadMs+draws*material.cardMs,before,label+': before');
    const budget = nativeRoomSequenceDurationMs(material,steps,undefined,{speechMs}),played = film(material,steps,speechMs);
    assert.equal(budget,after,label+': after');
    assert.equal(budget,Math.ceil(played.ms+played.clips*NATIVE_ROOM_CLIP_MARGIN_MS),label+': exactly the film and its clips\' margin');
  }
});

test('Vera and Orbit (Jakob 6 Nov 2026): silent gestures hold no plan, which runs its film alone on the table clock', () => {
  const {material,durations,speechMs} = veraReplica();
  assert.deepEqual(durations,Object.fromEntries([...NATIVE_ROOM_SPEECH_SLOTS].sort().map(line=>[line,0])),'every line is a silent gesture');
  const turn = {type:'turn',box,handIndex:0,legalActions:['hit','stand']};
  for (const steps of [opening([turn]),dealerTurn('win'),dealerTurn('lose',1)]) {
    const chain = film(material,steps.filter(event=>event.type!=='speak'),speechMs);
    assert.equal(nativeRoomSequenceDurationMs(material,steps,undefined,{speechMs:durations}),Math.ceil(chain.ms));
    assert.deepEqual(nativeRoomSilentLines(steps,durations),steps.filter(event=>event.type==='speak').map(event=>event.line));
  }
  assert.equal(nativeRoomSequenceDurationMs(material,[{type:'speak',line:'insurance'}],undefined,{speechMs:durations}),0,'nothing to play, nothing to wait for');
  // A heard line beside a silent one keeps its own length and margin, the silent one adds neither.
  const mixed = {...durations,goodluck:2000},steps = opening([turn]),chain = film(material,steps.filter(event=>event.type!=='speak'),speechMs);
  assert.equal(nativeRoomSequenceDurationMs(material,steps,undefined,{speechMs:mixed}),Math.ceil(chain.ms+2000+(chain.clips+1)*NATIVE_ROOM_CLIP_MARGIN_MS));
  assert.equal(nativeRoomSequenceDurationMs(material,[...dealerTurn('win')],undefined,{speechMs:mixed}),nativeRoomSequenceDurationMs(material,dealerTurn('win'),undefined,{speechMs:durations}),'only the lines of this plan count');
  assert.deepEqual(nativeRoomSilentLines([...steps,{type:'speak',line:'win'}],mixed),['win'],'the heard line stays');
  const {goodluck:_gone,...unmeasured} = durations;
  assert.deepEqual(nativeRoomSilentLines([...steps,{type:'speak',line:'win'}],unmeasured),['win'],'beside an unmeasured line a measured gesture still holds no time, so it is skipped');
  assert.deepEqual(nativeRoomSilentLines(steps,null),[]);
});

test('a plan is never shorter than its film plus the margin, whatever it speaks or deals', () => {
  const {material,speechMs} = veraReplica();
  const plans = [
    opening([{type:'turn',box,handIndex:0,legalActions:['hit','stand']}]),
    opening([{type:'speak',line:'insurance'}]),
    opening([{type:'reveal',to:'dealer',card:{r:'A',s:'S'},shoeDraw:4},{type:'settle',dealerTotal:21,dealerBlackjack:true,hands:[]},{type:'speak',line:'dealerblackjack'}]),
    [{type:'speak',line:'double'},deal(5,'box',{r:'5',s:'C'}),...dealerTurn('win',2).map(event=>event.shoeDraw>=5?{...event,shoeDraw:event.shoeDraw+1}:event)],
    dealerTurn('push',3), dealerTurn('dealerbust',1),
  ];
  for (const steps of plans) for (const clipMarginMs of [0,NATIVE_ROOM_CLIP_MARGIN_MS,1000]) {
    const label = steps.map(event=>event.type+(event.line?':'+event.line:'')).join(','), played = film(material,steps,speechMs);
    const budget = nativeRoomSequenceDurationMs(material,steps,undefined,{speechMs,clipMarginMs});
    assert.ok(budget>=played.ms+played.clips*clipMarginMs,label);
    assert.ok(budget-(played.ms+played.clips*clipMarginMs)<1,label+': rounded up to the next millisecond only');
  }
  // A longer measured line lengthens exactly the plans that speak it.
  const longer = {...speechMs,goodluck:speechMs.goodluck+1500};
  assert.equal(nativeRoomSequenceDurationMs(material,opening(),undefined,{speechMs:longer})-nativeRoomSequenceDurationMs(material,opening(),undefined,{speechMs}),1500);
  assert.equal(nativeRoomSequenceDurationMs(material,dealerTurn('win'),undefined,{speechMs:longer}),nativeRoomSequenceDurationMs(material,dealerTurn('win'),undefined,{speechMs}));
  for (const clipMarginMs of [-1,1.5,5001]) assert.throws(()=>nativeRoomSequenceDurationMs(material,opening(),undefined,{speechMs,clipMarginMs}),TypeError);
});

test('an unmeasured spoken line gets the bounded allowance, never the frozen reserve; older material and speech-free plans are unchanged', () => {
  const {material,speechMs} = veraReplica();
  const {goodluck:_missing,...partial} = speechMs;
  const measured = nativeRoomSequenceDurationMs(material,opening(),undefined,{speechMs}), reserve = material.leadMs+4*material.cardMs;
  for (const value of [undefined,null,{},partial,{...speechMs,goodluck:-1},{...speechMs,goodluck:1.5},{...speechMs,goodluck:60001},{...speechMs,goodluck:'5042'}]) {
    const label = JSON.stringify(value?.goodluck??value), budget = nativeRoomSequenceDurationMs(material,opening(),undefined,{speechMs:value});
    assert.equal(budget,measured-5042+NATIVE_ROOM_UNMEASURED_LINE_MS,label);
    assert.ok(budget<reserve/2,label+': far below the 34.6 s reserve');
    assert.deepEqual(nativeRoomUnmeasuredLines(opening(),value),['goodluck'],label);
  }
  assert.deepEqual(nativeRoomUnmeasuredLines(opening(),speechMs),[]);
  assert.deepEqual(nativeRoomUnmeasuredLines([...dealerTurn('win')],partial),[]);
  // The allowance never exceeds the frozen reserve, however small the material's reserve is.
  const tight = {...material,leadMs:1000,cardMs:1000};
  assert.equal(nativeRoomSequenceDurationMs(tight,opening()),5000,'capped at leadMs + draws * cardMs');
  assert.equal(nativeRoomSequenceDurationMs(material,dealerTurn('win'),undefined,{speechMs:partial}),9756,'only the lines the plan speaks count');
  const hit = [deal(5,'box',{r:'2',s:'H'}),{type:'turn',box,handIndex:0,legalActions:['hit','stand']}];
  assert.equal(nativeRoomSequenceDurationMs(material,hit,undefined,{speechMs}),nativeRoomSequenceDurationMs(material,hit),'a speech-free plan keeps its exact chain');
  assert.equal(nativeRoomSequenceDurationMs(material,hit),4155);
  assert.equal(nativeRoomSequenceDurationMs(material,[{type:'turn',box,handIndex:0,legalActions:['hit','stand']}],undefined,{speechMs}),0);
  const v1 = resolveNativeRoomGameMaterial(nativeRoomMaterialFixture().input);
  assert.equal(nativeRoomSequenceDurationMs(v1,opening(),undefined,{speechMs}),null,'historical v1 material keeps the reserve');
  assert.equal(nativeRoomSequenceDurationMs({...material,revision:'casual-'+'a'.repeat(16)},opening(),undefined,{speechMs}),null,'not native');
});

test('measured line lengths come from the config\'s own package: the longest listed admitted clip of each line', () => {
  const {f,material,pack,config,speechMs} = veraReplica();
  assert.equal(Object.keys(speechMs).length,NATIVE_ROOM_SPEECH_SLOTS.length);
  assert.equal(nativeRoomSpeechDurations({package:{...pack,revision:pack.revision+1},config}),null,'another package revision');
  assert.equal(nativeRoomSpeechDurations({package:pack,config:{...config,presentationHash:'f'.repeat(64)}}),null,'another frozen presentation');
  assert.equal(nativeRoomSpeechDurations({package:pack,config:{...config,material:{...material,revision:'casual-'+'a'.repeat(16)}}}),null,'not native');
  // A recorded take's whole audio tail counts, as in the material producer.
  const recorded = nativeRoomMaterialFixture(), recordedMaterial = resolve(recorded), recordedPack = recorded.input.package;
  const recordedConfig = {operatorId:recordedPack.operatorId,packageRevision:recordedPack.revision,language:'sv',material:recordedMaterial,
    presentationHash:createHash('sha256').update(canonicalStudioJson(readPackagePresentation(recordedPack))).digest('hex')};
  assert.deepEqual(nativeRoomSpeechDurations({package:recordedPack,config:recordedConfig}),Object.fromEntries(NATIVE_ROOM_SPEECH_SLOTS.map(line=>[line,2000])));
  // A longer listed variant of a line is the line's length: select may choose it.
  const extra = structuredClone(recorded.records.find(row => row.classification.situation === 'goodluck'));
  extra.id = '20000000-0000-4000-8000-000000000001'; extra.sha256 = createHash('sha256').update('synthetic longer goodluck').digest('hex');
  extra.pathname = `croupier/media/dealers/dragan/review/uploads/${extra.id}/${extra.sha256}.mp4`;
  Object.assign(extra.classification.recordedSpeech,{videoSha256:extra.sha256,takeId:'goodluck_2',frameCount:96}); rebindSpeech(extra);
  measuredFixtureRecord(extra,{frames:96,audioEndUs:4_000_000}); recorded.records.push(extra);
  const line = recorded.presentation.playback.lines.find(row => row.eventId === 'speak.goodluck');
  line.variants.push({...structuredClone(line.variants[0]),id:'dragan.speak.goodluck.extra',videoGenerationId:extra.id,selection:{rules:true,random:true,model:true}});
  recorded.recapture();
  const longerMaterial = resolve(recorded), longerConfig = {...recordedConfig,material:longerMaterial,
    presentationHash:createHash('sha256').update(canonicalStudioJson(readPackagePresentation(recorded.input.package))).digest('hex')};
  const longer = nativeRoomSpeechDurations({package:recorded.input.package,config:longerConfig});
  assert.equal(longer.goodluck,4000); assert.equal(longer.win,2000);
  // A clip the material does not list never counts; the line is then left out.
  const goodluck = f.records.find(row=>row.classification.situation==='goodluck');
  const unlisted = {...config,material:{...material,media:material.media.filter(row=>row.id!==goodluck.id)}};
  assert.equal(Object.hasOwn(nativeRoomSpeechDurations({package:pack,config:unlisted}),'goodluck'),false);
  assert.equal(nativeRoomSequenceDurationMs(material,opening(),undefined,{speechMs:nativeRoomSpeechDurations({package:pack,config:unlisted})}),
    nativeRoomSequenceDurationMs(material,opening()),'an unlisted line is timed as unmeasured');
});
