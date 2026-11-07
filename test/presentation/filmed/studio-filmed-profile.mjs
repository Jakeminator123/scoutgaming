import test from 'node:test';
import assert from 'node:assert/strict';
import {validateStudioFilmedProfile,expandStudioFilmedProfile,filmBankFor,filmedProfileFor} from '../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import {STANDARD_FILM_BANK_ID,filmBankDealer,registeredFilmedProfile,registeredFilmedProfileById,registeredTableStandard} from '../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import {validateFilmedDealProfile} from '../../../packages/presentation/contracts/filmed-profile.mjs';
import {addDealer,createSeedProject,validateProject} from '../../../packages/presentation/contracts/studio-model.mjs';
import {studioCopyProfile} from '../../fixtures/native-room-game-material.mjs';

// Contract of dealers[].filmedProfile: compact, browser-safe, tracks inherited
// from a code profile, and never a replacement for the code seeds.
const invalid=error=>error.code==='studio_filmed_profile_invalid'&&error.statusCode===422;
const standard=registeredFilmedProfileById(STANDARD_FILM_BANK_ID);
const measured=()=>({schemaVersion:1,id:'studio-jakob-2-0123abcd',kind:'measured',plane:{width:1080,height:1920,fps:24},card:{width:78,height:106},
  positions:structuredClone(standard.positions),measuredAt:'2026-10-29T12:00:00.000Z',
  takes:{'1:base':{sha256:'1'.repeat(64),frames:40,startPose:'REDO',endPose:'REDO',landFrame:30},'dealer:v':{sha256:'2'.repeat(64),frames:30,startPose:'REDO',endPose:'VILA',landFrame:20,contactFrame:18,clearFrame:22}}});

test('a copy inherits the standard bank geometry, tracks and timing; only the clip bindings are the dealer\'s own',()=>{
  const compact=studioCopyProfile('jakob-2','standard'),full=expandStudioFilmedProfile(compact,{dealerId:'jakob-2'});
  assert.deepEqual(validateStudioFilmedProfile(compact,{dealerId:'jakob-2'}),compact);
  assert.equal(full.id,compact.id);assert.deepEqual(full.source,{studio:{dealerId:'jakob-2',kind:'copy',base:standard.id}});
  assert.equal(full.tracks,standard.tracks);assert.deepEqual(full.positions,standard.positions);assert.equal(full.takes.length,standard.takes.length);
  for(const take of full.takes){
    const base=standard.takes.find(row=>row.key===take.key);
    assert.deepEqual({...take,sha256:base.sha256,repositoryPath:base.repositoryPath},base);
    assert.equal(take.sha256,compact.takes[take.key].sha256);assert.equal(take.repositoryPath,`studio/jakob-2/${take.key}`);
  }
  assert.ok(JSON.stringify(compact).length<4000,'≈ 35 × 80 B, never the 93 kB tracks');
  const subset={...compact,takes:{'1:base':compact.takes['1:base']}};
  assert.equal(expandStudioFilmedProfile(subset,{dealerId:'jakob-2'}).takes.length,1);
});

test('measured landings have no tracks; the card shows at landing',()=>{
  const full=expandStudioFilmedProfile(measured(),{dealerId:'jakob-2'});
  assert.deepEqual(full.tracks,{});assert.equal(full.timingEvidence,'studio-measured');
  assert.deepEqual(full.takes.map(({key,track,firstFaceFrame,contactFrame,landFrame,clearFrame,offsetFrames})=>[key,track,firstFaceFrame,contactFrame,landFrame,clearFrame,offsetFrames]),
    [['1:base','1',30,30,30,30,0],['dealer:v','dealerv',18,18,20,22,0]]);
  for(const patch of [{landFrame:40},{startPose:'SIT'},{frames:0},{clearFrame:10},{extra:1}])
    assert.throws(()=>validateStudioFilmedProfile({...measured(),takes:{'1:base':{...measured().takes['1:base'],...patch}}},{dealerId:'jakob-2'}),invalid);
  for(const patch of [{positions:{...standard.positions,1:{cx:2000,cy:10}}},{measuredAt:'yesterday'},{takes:{}},{takes:{'9:base':measured().takes['1:base']}},{tracks:{}}])
    assert.throws(()=>validateStudioFilmedProfile({...measured(),...patch},{dealerId:'jakob-2'}),invalid);
});

test('unknown fields, unknown bases, foreign ids, duplicate clips and the code seeds are refused',()=>{
  const compact=studioCopyProfile('jakob-2','standard');
  for(const [value,dealerId] of [[{...compact,extra:true},'jakob-2'],[{...compact,base:'kevin-unknown-00000000'},'jakob-2'],
    [{...compact,takes:{...compact.takes,'9:base':{sha256:'a'.repeat(64)}}},'jakob-2'],[{...compact,takes:{}},'jakob-2'],
    [{...compact,takes:{...compact.takes,'1:i':{sha256:compact.takes['1:base'].sha256}}},'jakob-2'],
    [{...compact,takes:{...compact.takes,'1:i':{sha256:'A'.repeat(64)}}},'jakob-2'],[{...compact,id:'kevin-paow-c7138759'},'jakob-2'],
    [compact,'jakob-3'],[{...studioCopyProfile('dragan','standard')},'dragan'],[{...compact,schemaVersion:2},'jakob-2'],[{...compact,kind:'tracked'},'jakob-2']])
    assert.throws(()=>validateStudioFilmedProfile(value,{dealerId}),invalid);
});

test('the frozen row goes first and the code register stays the seed and fallback',()=>{
  const compact=studioCopyProfile('jakob-2','standard');
  assert.equal(filmedProfileFor('jakob-2',{registeredDealers:[{id:'jakob-2',filmedProfile:compact}]}).id,compact.id);
  assert.equal(filmedProfileFor('jakob-2',{project:{dealers:[{id:'jakob-2',filmedProfile:compact}]}}).id,compact.id);
  assert.equal(filmedProfileFor('jakob-2',{registeredDealers:[{id:'jakob-2'}]}),null);
  assert.equal(filmedProfileFor('paow',{registeredDealers:[]}),null,'the standard bank is no dealer');assert.equal(filmedProfileFor('dragan'),registeredFilmedProfile('dragan'));
  for(const profile of [registeredFilmedProfile('dragan'),standard])assert.equal(validateFilmedDealProfile(profile),profile);
  const studioSource=expandStudioFilmedProfile(compact,{dealerId:'jakob-2'});
  assert.throws(()=>validateFilmedDealProfile({...studioSource,source:{studio:{dealerId:'jakob-3',kind:'copy',base:standard.id}}}),/Invalid filmed deal profile/);
  assert.throws(()=>validateFilmedDealProfile({...standard,tracks:{}}),/Invalid filmed deal profile/,'code profiles still need their tracks');
});

test('the saved project accepts the profile only on its own non-seed dealer',()=>{
  const project=addDealer(addDealer(createSeedProject(),'jakob-2','Jakob 2'),'dragan','Dragan');
  project.dealers.find(row=>row.id==='jakob-2').filmedProfile=studioCopyProfile('jakob-2','standard');
  assert.ok(validateProject(project));
  project.dealers.find(row=>row.id==='dragan').filmedProfile=studioCopyProfile('dragan','standard');
  assert.throws(()=>validateProject(project),/filmedProfile/);
});

test('a copy is the standard bank in every field but its id, source and takes (version, game, plane, card, positions, tracks, timingEvidence)',()=>{
  const compact=studioCopyProfile('jakob-2','standard');
  const {id,source,takes,...inherited}=expandStudioFilmedProfile(compact,{dealerId:'jakob-2'}),{id:_id,source:_source,takes:_takes,...code}=standard;
  assert.deepEqual(inherited,code);assert.equal(id,compact.id);assert.equal(takes.length,standard.takes.length);
  assert.deepEqual(Object.keys(inherited).sort(),Object.keys(standard).filter(key=>!['id','source','takes'].includes(key)).sort());
});

test('a copy never binds the code profile\'s own (Kevin\'s) clips',()=>{
  const compact=studioCopyProfile('jakob-2','standard');
  for(const [key,sha256] of [['1:base',standard.takes.find(take=>take.key==='1:base').sha256],['1:base',standard.takes.find(take=>take.key==='flip:base').sha256]])
    assert.throws(()=>validateStudioFilmedProfile({...compact,takes:{...compact.takes,[key]:{sha256}}},{dealerId:'jakob-2'}),invalid);
});

const film=registeredFilmedProfile('astrid-film');
// Märta's copy of her film bank: her base, i, hole and flip are the bank's bytes; v and iv are Kevin's -u and -iu,
// the base and i footage with an appended return, so they carry those takes' timing.
function martaCopy() {
  const takes={};
  for(const take of film.takes){
    const source=take.variant==='v'?`${take.target}:base`:take.variant==='iv'?`${take.target}:i`:null;
    takes[take.key]=source?{sha256:take.sha256.replace(/^./,'a'),frames:film.takes.find(row=>row.key===source).frames+24,sourceTakeKey:source}:{sha256:take.sha256};
  }
  return {schemaVersion:1,id:'studio-marta-0123abcd',kind:'copy',base:film.id,takes};
}

test('Märta binds her own film, each take to the same take, and nobody else may',()=>{
  assert.equal(validateFilmedDealProfile(film),film);assert.equal(filmBankDealer(film.id),'marta');assert.equal(filmBankDealer(standard.id),null);
  assert.deepEqual(registeredTableStandard(film.id),registeredTableStandard(standard.id),'the same plate, so the same standard table');
  const compact=martaCopy();
  assert.deepEqual(validateStudioFilmedProfile(compact,{dealerId:'marta'}),compact);
  assert.throws(()=>validateStudioFilmedProfile({...compact,id:'studio-vera-v1-0123abcd'},{dealerId:'vera-v1'}),invalid,'another dealer never binds these bytes');
  const swapped={...compact,takes:{...compact.takes,'1:base':{sha256:film.takes.find(take=>take.key==='2:base').sha256}}};
  assert.throws(()=>validateStudioFilmedProfile(swapped,{dealerId:'marta'}),invalid,'a take\'s bytes belong to that take');
  const borrowed=studioCopyProfile('marta','standard');
  assert.throws(()=>validateStudioFilmedProfile({...borrowed,takes:{...borrowed.takes,'1:base':{sha256:standard.takes.find(take=>take.key==='1:base').sha256}}},{dealerId:'marta'}),invalid,'the standard bank stays protected');
});

test('Märta inherits the bank\'s tracks and timing, v and iv from the footage they are',()=>{
  const full=expandStudioFilmedProfile(martaCopy(),{dealerId:'marta'}),take=key=>full.takes.find(row=>row.key===key);
  assert.deepEqual(full.tracks,film.tracks);assert.deepEqual(full.card,{width:79,height:106});
  assert.equal(take('4:v').track,'4');assert.equal(take('4:v').landFrame,film.takes.find(row=>row.key==='4:base').landFrame);assert.equal(take('4:v').endPose,'VILA');
  assert.equal(take('4:iv').offsetFrames,24);assert.equal(take('4:iv').frames,87);
  const project={dealers:[{id:'marta',filmedProfile:martaCopy()}]};
  assert.equal(filmBankFor('marta',{project}),film.id);
});

test('a copied take keeps a longer factory clip (-iu, 68-81 frames against 60) and refuses shorter, equal-noted or far longer ones',()=>{
  const compact=studioCopyProfile('jakob-2','standard'),code=standard.takes.find(take=>take.key==='1:i');
  for(const frames of [68,81,120]){
    const value={...compact,takes:{...compact.takes,'1:i':{...compact.takes['1:i'],frames}}};
    assert.deepEqual(validateStudioFilmedProfile(value,{dealerId:'jakob-2'}),value);
    const take=expandStudioFilmedProfile(value,{dealerId:'jakob-2'}).takes.find(row=>row.key==='1:i');
    assert.deepEqual({...take,frames:code.frames,sha256:code.sha256,repositoryPath:code.repositoryPath},code,'only the frame count is the clip\'s own');
    assert.equal(take.frames,frames);
  }
  for(const frames of [59,60,121,68.5,'68',null])
    assert.throws(()=>validateStudioFilmedProfile({...compact,takes:{...compact.takes,'1:i':{...compact.takes['1:i'],frames}}},{dealerId:'jakob-2'}),invalid,String(frames));
});

test('measured landings use Kevin\'s 1080×1920 plane at 24 fps and a card-sized card',()=>{
  assert.ok(validateStudioFilmedProfile({...measured(),card:{width:216,height:320}},{dealerId:'jakob-2'}));
  for(const patch of [{plane:{width:720,height:1280,fps:24}},{plane:{width:1080,height:1920,fps:25}},{plane:{width:1,height:1,fps:0.001}},{plane:{width:1080,height:1920,fps:24,extra:1}},
    {card:{width:1080,height:1920}},{card:{width:217,height:106}},{card:{width:78,height:321}},{card:{width:0,height:106}},{card:{width:78,height:106,extra:1}}])
    assert.throws(()=>validateStudioFilmedProfile({...measured(),...patch},{dealerId:'jakob-2'}),invalid,JSON.stringify(patch));
});
