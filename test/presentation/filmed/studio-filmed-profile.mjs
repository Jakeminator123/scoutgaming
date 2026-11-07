import test from 'node:test';
import assert from 'node:assert/strict';
import {validateStudioFilmedProfile,expandStudioFilmedProfile,filmedProfileFor} from '../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import {INHERITED_FILM_BANK_ID,STANDARD_FILM_BANK_ID,filmBankOwnDealers,registeredFilmedProfile,registeredFilmedProfileById} from '../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import {validateFilmedDealProfile} from '../../../packages/presentation/contracts/filmed-profile.mjs';
import {addDealer,createSeedProject,validateProject} from '../../../packages/presentation/contracts/studio-model.mjs';
import {bankOwnCopyProfile,studioCopyProfile} from '../../fixtures/native-room-game-material.mjs';

// Contract of dealers[].filmedProfile: compact, browser-safe, tracks inherited
// from a code profile, and never a replacement for the code seeds.
const invalid=error=>error.code==='studio_filmed_profile_invalid'&&error.statusCode===422;
const standard=registeredFilmedProfileById(INHERITED_FILM_BANK_ID);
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

test('Standard 2 (astrid2-v1) is the bank new dealers copy: its factory clips (-v 63, -iv 87 frames from one -iu take) bind with base/i timing, and PAOW stays the inherited bank',()=>{
  const bank=registeredFilmedProfileById(STANDARD_FILM_BANK_ID);
  assert.equal(bank.id,'kevin-astrid2-99d6447b'); assert.notEqual(STANDARD_FILM_BANK_ID,INHERITED_FILM_BANK_ID);
  assert.equal(filmedProfileFor('ny-dealer',{project:{dealers:[{id:'ny-dealer'}]}}),null,'no own profile and no code profile: the inherited bank comes from filmedProfileOrStandard, not from Standard 2');
  const compact=studioCopyProfile('jakob-2',STANDARD_FILM_BANK_ID);
  assert.equal(compact.base,STANDARD_FILM_BANK_ID);
  // Dealer Factory's split of Standard 2: -v = base + return (63 frames), -iv = the whole -iu take (87); timing is base's and i's.
  const takes={...compact.takes};
  for(const target of ['1','4','7','dealer']){
    takes[`${target}:v`]={sha256:compact.takes[`${target}:v`].sha256,frames:63,sourceTakeKey:`${target}:base`};
    takes[`${target}:iv`]={sha256:compact.takes[`${target}:iv`].sha256,frames:87,sourceTakeKey:`${target}:i`};
  }
  const value={...compact,takes};
  assert.deepEqual(validateStudioFilmedProfile(value,{dealerId:'jakob-2'}),value);
  const full=expandStudioFilmedProfile(value,{dealerId:'jakob-2'}),iv=full.takes.find(take=>take.key==='1:iv'),i=bank.takes.find(take=>take.key==='1:i');
  assert.deepEqual([iv.frames,iv.endPose,iv.landFrame,iv.track],[87,'VILA',i.landFrame,i.track]);
  // A clip as long as base (39) is not a -v with an appended return, and 2 × 63 + 1 is too long for -iv.
  for(const [key,row] of [['1:v',{frames:39,sourceTakeKey:'1:base'}],['1:iv',{frames:127,sourceTakeKey:'1:i'}]])
    assert.throws(()=>validateStudioFilmedProfile({...value,takes:{...takes,[key]:{sha256:takes[key].sha256,...row}}},{dealerId:'jakob-2'}),invalid,key);
  // A copy never binds the bank's own (Kevin's) media.
  assert.throws(()=>validateStudioFilmedProfile({...compact,takes:{...compact.takes,'1:base':{sha256:bank.takes.find(take=>take.key==='1:base').sha256}}},{dealerId:'jakob-2'}),invalid);
});

test('the bank\'s own dealer (ownDealerIds: Astrid, astrid-6, on Standard 2) binds the bank\'s bytes, each to the same take; nobody else may',()=>{
  const bank=registeredFilmedProfileById(STANDARD_FILM_BANK_ID),compact=bankOwnCopyProfile('astrid-6',STANDARD_FILM_BANK_ID);
  assert.deepEqual(filmBankOwnDealers(STANDARD_FILM_BANK_ID),['astrid-6']);
  assert.deepEqual(filmBankOwnDealers(INHERITED_FILM_BANK_ID),[]);assert.deepEqual(filmBankOwnDealers('kevin-unknown-00000000'),[]);
  assert.equal(Object.keys(compact.takes).length,35);
  assert.deepEqual(validateStudioFilmedProfile(compact,{dealerId:'astrid-6'}),compact);
  // Another dealer never binds these bytes, whatever its id says.
  for(const dealerId of ['jakob-2','astrid','astrid-7'])
    assert.throws(()=>validateStudioFilmedProfile({...compact,id:compact.id.replace('astrid-6',dealerId)},{dealerId}),invalid,dealerId);
  // A take's bytes belong to that take: swapped, as a longer clip or as another take's appended return they are refused.
  const sha=key=>bank.takes.find(take=>take.key===key).sha256;
  for(const takes of [{'1:base':{sha256:sha('2:base')}},{'1:base':{sha256:sha('1:base'),frames:40}},{'1:v':{sha256:sha('1:v'),frames:63,sourceTakeKey:'1:base'}},{'1:v':{sha256:sha('1:base')}}])
    assert.throws(()=>validateStudioFilmedProfile({...compact,takes:{...compact.takes,...takes}},{dealerId:'astrid-6'}),invalid,JSON.stringify(takes));
  // PAOW stays protected for her: the exception is the bank's own dealer, not a licence for the dealer.
  const paow=registeredFilmedProfileById(INHERITED_FILM_BANK_ID),borrowed=studioCopyProfile('astrid-6','standard');
  assert.throws(()=>validateStudioFilmedProfile({...borrowed,takes:{...borrowed.takes,'1:base':{sha256:paow.takes.find(take=>take.key==='1:base').sha256}}},{dealerId:'astrid-6'}),invalid);
  // Her own other clips still bind as for every dealer.
  const mixed={...compact,takes:{...compact.takes,'1:base':{sha256:'c'.repeat(64)}}};
  assert.deepEqual(validateStudioFilmedProfile(mixed,{dealerId:'astrid-6'}),mixed);
});

test('measured landings use Kevin\'s 1080×1920 plane at 24 fps and a card-sized card',()=>{
  assert.ok(validateStudioFilmedProfile({...measured(),card:{width:216,height:320}},{dealerId:'jakob-2'}));
  for(const patch of [{plane:{width:720,height:1280,fps:24}},{plane:{width:1080,height:1920,fps:25}},{plane:{width:1,height:1,fps:0.001}},{plane:{width:1080,height:1920,fps:24,extra:1}},
    {card:{width:1080,height:1920}},{card:{width:217,height:106}},{card:{width:78,height:321}},{card:{width:0,height:106}},{card:{width:78,height:106,extra:1}}])
    assert.throws(()=>validateStudioFilmedProfile({...measured(),...patch},{dealerId:'jakob-2'}),invalid,JSON.stringify(patch));
});
