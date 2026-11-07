import test from 'node:test';
import assert from 'node:assert/strict';
import {PAOW_KEVIN_PROFILE as bank} from '../../../packages/presentation/contracts/filmed-profiles/kevin-paow-c7138759.mjs';
import {INHERITED_FILM_BANK_ID,STANDARD_FILM_BANK_ID,filmedProfileOrStandard,registeredDetails,registeredFilmedProfileById,registeredTableStandard} from '../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import {dealerLandingsProfile,expandStudioFilmedProfile,filmBankFor,inheritsStandardLandings} from '../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import {TABLE_STANDARD} from '../../../packages/presentation/contracts/table-standard.mjs';
import {bankOwnCopyProfile,measuredFixtureRecord,studioCopyProfile} from '../../fixtures/native-room-game-material.mjs';
import {validateFilmedDealProfile,filmedFaceAtTime} from '../../../packages/presentation/contracts/filmed-profile.mjs';
import {bindFilmedBank,bindNativeFilmedBank,nativeFilmedBankState,filmedBankState,hasEmbeddedShoeTransitions} from '../../../packages/presentation/contracts/filmed-bank-bindings.mjs';
import {createEmptyProject,addDealer,validateProject,defaultPresentationLane} from '../../../packages/presentation/contracts/studio-model.mjs';
import {captureFrozenPresentation} from '../../../packages/presentation/server/frozen-presentation-capture.mjs';
import {createStudioProjectBindings} from '../../../packages/presentation/server/studio-project-bindings.mjs';
import {planFilmedDealSequence,orderFilmedPresentationEvents} from '../../../packages/presentation/runtime/filmed-deal-sequence.mjs';
import {filmedDealSelection} from '../../../services/game/presentation/filmed-deal-selection.mjs';
import {bindClip,clipSlots,configuredClipIds} from '../../../apps/admin/client/admin/lib/connected-studio.mjs';
import source from '../../../apps/admin/lib/dealers/dealer-import-kevin-source-paow.json' with {type:'json'};

// A generic dealer whose studio copy binds its own clips to the standard bank's takes (same keys, poses and frames).
const DEALER='jakob-2',copy=studioCopyProfile(DEALER,'standard'),profile=expandStudioFilmedProfile(copy,{dealerId:DEALER});
function fixture(){
 const project=addDealer(addDealer(createEmptyProject(),'astrid','Astrid'),DEALER,'Jakob 2');
 project.dealers.find(row=>row.id===DEALER).filmedProfile=structuredClone(copy);
 const inventory={families:[],videos:profile.takes.map((take,i)=>{
  const box=Number(take.target)-1,eventId=take.target==='flip'?'reveal.dealer':['dealer','hole'].includes(take.target)?'deal.dealer':box<2?'deal.player.left':box<5?'deal.player.centre':'deal.player.right';
  // A studio copy binds only measured clips: same frame count as the take (studioTakeFits).
  return measuredFixtureRecord({id:`00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`,dealer:DEALER,sha256:take.sha256,size:1000,bytes:1000,available:true,integrity:'verified',
   classification:{dealerId:DEALER,kind:'action',eventId,situation:['hole','flip'].includes(take.target)?'dealer-hole':take.target==='dealer'?'dealer-up':'box'+box,role:'alternative',label:take.key,notes:''}},{frames:take.frames,fps:profile.plane.fps});
 })};
 return {project,inventory};
}
const box=(shoeDraw,seat=0)=>({type:'deal',to:'box',box:seat,shoeDraw,faceDown:false});
const dealer=(shoeDraw,faceDown=false)=>({type:'deal',to:'dealer',shoeDraw,faceDown});

test('the standard bank binds 35 original films and all 18 original tracks, including the hidden card',()=>{
 assert.equal(registeredFilmedProfileById(INHERITED_FILM_BANK_ID),bank);
 assert.equal(validateFilmedDealProfile(bank),bank);
 assert.equal(bank.source.commit,source.ref);
 assert.equal(bank.takes.length,35);assert.equal(Object.keys(bank.tracks).length,18);
 for(const take of bank.takes){
  const original=source.files.find(row=>row.path===take.repositoryPath);
  assert.equal(take.sha256,original.sha256);
  assert.equal(take.frames,source.poseMetadata.frames[take.target]['-'+take.variant]);
  assert.equal(take.landFrame,source.runtime.ready.land[take.track]+take.offsetFrames);
 }
 assert.ok(hasEmbeddedShoeTransitions(DEALER,{project:fixture().project}));
 assert.ok(!hasEmbeddedShoeTransitions('astrid'));
 assert.equal(filmedFaceAtTime(bank,bank.takes.find(t=>t.key==='hole:i'),38/24),bank.tracks.hole.frames[0]);
 const first=bank.takes.find(t=>t.key==='1:i');
 assert.equal(filmedFaceAtTime(bank,first,44/24),null);
 assert.equal(filmedFaceAtTime(bank,first,45/24),bank.tracks['1'].frames[0]);
 assert.equal(bank.takes.find(t=>t.key==='1:iv').track,'1v');
 assert.equal(bank.takes.find(t=>t.key==='dealer:v').releaseFrame,25);
 assert.equal(bank.takes.find(t=>t.key==='dealer:iv').releaseFrame,46);
 assert.equal(bank.takes.find(t=>t.key==='flip:base').releaseFrame,35);
 assert.ok(!bank.takes.some(t=>['u','iu'].includes(t.variant)));
});

test('the PAOW reserve is explicit: frozen for what inherits it, never a new dealer, and the shoe comes from the standard bank',()=>{
 // Frozen: published rooms digest the inherited profile with its marker (native-room-game-material.mjs profileSha256).
 const reserve=filmedProfileOrStandard('ny-dealer');
 assert.equal(reserve.id,INHERITED_FILM_BANK_ID);assert.equal(reserve.inherited,'paow');assert.equal(filmedProfileOrStandard('dragan').inherited,undefined);
 assert.notEqual(STANDARD_FILM_BANK_ID,INHERITED_FILM_BANK_ID);
 // The standard's shoe is read from the standard bank; the value is the one measured on PAOW's plate (2026-11-06).
 assert.deepEqual(TABLE_STANDARD.shoe,registeredDetails(STANDARD_FILM_BANK_ID).sko);
 // behind: the shoe is drawn behind the dealer since v57 (sceneDetailBehind, registry.mjs).
 assert.deepEqual({...TABLE_STANDARD.shoe},{x:.680556,y:.304688,width:.444444,behind:true});
 assert.deepEqual(registeredDetails(STANDARD_FILM_BANK_ID).sko,registeredDetails(INHERITED_FILM_BANK_ID).sko);
 // A dealer without a saved profile inherits the reserve (Admin names it); a saved copy and a code dealer do not.
 const project=addDealer(addDealer(createEmptyProject(),'ny-dealer','Ny'),DEALER,'Jakob 2');
 const own=studioCopyProfile(DEALER,STANDARD_FILM_BANK_ID);project.dealers.find(row=>row.id===DEALER).filmedProfile=own;
 assert.equal(inheritsStandardLandings('ny-dealer',{project}),true);
 assert.equal(inheritsStandardLandings(DEALER,{project}),false);assert.equal(inheritsStandardLandings('dragan',{project}),false);
 // Admin draws with the saved profile where there is one, else what the game reads.
 assert.equal(dealerLandingsProfile(DEALER,{project}).id,own.id);
 assert.deepEqual(dealerLandingsProfile(DEALER,{project}).positions,registeredFilmedProfileById(STANDARD_FILM_BANK_ID).positions);
 assert.equal(dealerLandingsProfile('ny-dealer',{project}),reserve);
 project.dealers.find(row=>row.id===DEALER).filmedProfile={};assert.equal(dealerLandingsProfile(DEALER,{project}),null);
});

test('Standard 2\'s own dealer (astrid-6) copies the bank: its tracks, landings and contact rows, its film bank and bord A',()=>{
 const standard2=registeredFilmedProfileById(STANDARD_FILM_BANK_ID),project=addDealer(createEmptyProject(),'astrid-6','Astrid');
 const row=project.dealers.find(item=>item.id==='astrid-6');row.filmedProfile=bankOwnCopyProfile('astrid-6',STANDARD_FILM_BANK_ID);
 assert.ok(validateProject(project));
 const full=expandStudioFilmedProfile(row.filmedProfile,{dealerId:'astrid-6'});
 assert.equal(full.tracks,standard2.tracks,'the card follows the bank\'s tracks instead of appearing at the landing');
 assert.equal(Object.keys(full.tracks).length,18);
 assert.deepEqual(full.takes.map(({repositoryPath:_path,...take})=>take),standard2.takes.map(({repositoryPath:_path,...take})=>take),'the bank\'s bytes, landings and contact frames, take by take');
 assert.deepEqual([full.positions,full.card,full.plane],[standard2.positions,standard2.card,standard2.plane]);
 assert.equal(filmBankFor('astrid-6',{project}),STANDARD_FILM_BANK_ID);
 assert.equal(dealerLandingsProfile('astrid-6',{project}).id,row.filmedProfile.id);
 assert.equal(registeredTableStandard(filmBankFor('astrid-6',{project})).tableSha256,'9b5cd545387065a3a13559eaf41d90aba30963a805b5bc1b48753b07dd0ac0c8','bord A');
 // The same copy under any other dealer is refused, so it has no bank either.
 const other=addDealer(createEmptyProject(),'jakob-2','Jakob 2');
 other.dealers.find(item=>item.id==='jakob-2').filmedProfile={...bankOwnCopyProfile('astrid-6',STANDARD_FILM_BANK_ID),id:'studio-jakob-2-0123abcd'};
 assert.throws(()=>validateProject(other),/filmedProfile/);assert.equal(filmBankFor('jakob-2',{project:other}),null);
});

test('the saved bank is complete, idempotent and never random; other dealers remain unchanged',()=>{
 const {project,inventory}=fixture(),before=structuredClone(project),bound=bindFilmedBank(project,inventory,DEALER);
 assert.deepEqual(project,before);assert.equal(validateProject(bound),bound);
 const refs=bound.lines.filter(l=>l.dealerId===DEALER).flatMap(l=>l.variants.filter(v=>v.videoGenerationId));
 assert.equal(refs.length,35);assert.ok(refs.every(v=>Object.values(v.selection).every(value=>value===false)));
 assert.deepEqual(bound.lines.filter(l=>l.dealerId!==DEALER),before.lines.filter(l=>l.dealerId!==DEALER));
 assert.deepEqual(bindFilmedBank(bound,inventory,DEALER),bound);
 const slot=clipSlots(project,inventory,DEALER).find(s=>s.id==='deal.player.centre/box3');
 const clicked=inventory.videos.find(v=>v.classification.situation==='box3');
 assert.deepEqual(bindClip(project,inventory,DEALER,slot,clicked.id),bound);
 assert.equal(configuredClipIds(bound,DEALER,slot,undefined,inventory).length,4);
});

test('wrong ownership, placement, archived media or missing exact bytes cannot activate a partial bank',()=>{
 for(const change of [v=>v.classification.dealerId='astrid',v=>v.classification.situation='box6',v=>v.classification.archived=true,
  v=>v.classification.game='roulette',v=>v.available=false,v=>v.sha256='0'.repeat(64)]){
  const {project,inventory}=fixture();change(inventory.videos[0]);
  assert.equal(filmedBankState(inventory,DEALER,{project}).complete,false);
  assert.throws(()=>bindFilmedBank(project,inventory,DEALER),/saknar verifierade/);
  assert.ok(project.lines.every(l=>l.variants.every(v=>!v.videoGenerationId)));
 }
});

test('identical hole/flip aliases keep one canonical source name without activating both registrations',()=>{
 const {project,inventory}=fixture(),original=inventory.videos.find(v=>v.classification.eventId==='reveal.dealer');
 original.classification.label='flip';
 const alias={...structuredClone(original),id:'00000000-0000-4000-8000-000000000000',classification:{...original.classification,label:'flip-i'}};
 inventory.videos.push(alias);
 const state=filmedBankState(inventory,DEALER,{project});assert.equal(state.entries.find(e=>e.take.target==='flip').video.id,original.id);
 const slot=clipSlots(project,inventory,DEALER).find(s=>s.eventId==='reveal.dealer');
 const bound=bindClip(project,inventory,DEALER,slot,alias.id);
 assert.deepEqual(configuredClipIds(bound,DEALER,slot,undefined,inventory),[original.id]);
});

test('opening, single hit and post-hole draw choose connected poses without a duplicate shoe transition',()=>{
 const {project,inventory}=fixture(),bound=bindFilmedBank(project,inventory,DEALER);
 const sequences=[
  {events:[box(1),dealer(2),box(3),dealer(4,true)],keys:['1:i','dealer:base','1:base','hole:base']},
  {events:[box(5,3)],keys:['4:iv']},
  {events:[dealer(4,true),box(5,6)],keys:['hole:i','7:iv']},
  {events:[{type:'reveal',to:'dealer',shoeDraw:4},dealer(6)],keys:['flip:base','dealer:iv']},
 ];
 for(const {events,keys} of sequences){
  const plan=planFilmedDealSequence({profile,events,inventory,dealerId:DEALER});
  assert.equal(plan.complete,true);assert.deepEqual(plan.steps.map(s=>s.takeKey),keys);
  assert.ok(plan.steps.every(s=>!s.beforeVideoId&&!s.afterVideoId));
  for(const event of events){
   const selection=filmedDealSelection({project:bound,profile,inventory,dealerId:DEALER,sourceEvent:event,published:events,shoeTransitions:true});
   assert.ok(selection.filmedTake);assert.equal(selection.transitions.before,null);assert.equal(selection.transitions.after,null);
  }
 }
 const events=orderFilmedPresentationEvents([{type:'reveal',to:'dealer',shoeDraw:4},box(5),dealer(6)]);
 assert.equal(events[0].to,'box');
});

test('empty separate shoe cards disappear for an embedded bank; explicit existing shoe bindings remain visible',()=>{
 const {project,inventory}=fixture();
 assert.ok(!clipSlots(project,inventory,DEALER).some(s=>s.eventId==='transition.shoe'));
 assert.ok(clipSlots(project,inventory,'astrid').some(s=>s.eventId==='transition.shoe'));
 project.lines.find(l=>l.dealerId===DEALER&&l.eventId==='transition.shoe').variants[0].videoGenerationId='existing-shoe';
 assert.equal(clipSlots(project,inventory,DEALER).filter(s=>s.eventId==='transition.shoe').length,2);
});

test('server validation and frozen publication retain all 35 films even with ordinary selectors disabled',async()=>{
 const {project,inventory}=fixture(),bound=bindFilmedBank(project,inventory,DEALER);
 bound.revision='studio-00000000-0000-4000-8000-000000000100';
 const lane=defaultPresentationLane(DEALER);lane.id='jakob-2-fixture';bound.lanes=[lane];
 const id='00000000-0000-4000-8000-000000000100';
 inventory.videos.push({id,dealer:DEALER,sha256:'a'.repeat(64),bytes:1000,available:true,integrity:'verified',classification:{dealerId:DEALER,eventId:'idle.ready',situation:'',kind:'idle',role:'alternative',label:'Synthetic idle',notes:''}});
 bound.lines.find(l=>l.dealerId===DEALER&&l.eventId==='idle.ready').variants[0].videoGenerationId=id;
 const media=inventory.videos.map(video=>({id:video.id,sha256:video.sha256,size:1000,contentType:'video/mp4',classification:video.classification,
  pathname:`croupier/media/dealers/jakob-2/review/uploads/${video.id}/${video.sha256}.mp4`}));
 await createStudioProjectBindings({videoRegistry:async()=>inventory})(bound);
 const {presentation}=captureFrozenPresentation({snapshot:{projectDocument:{kind:'project',revision:bound.revision,value:bound},
  administrationDocument:{kind:'administration',revision:'admin-fixture',value:{rooms:[]}},mediaRows:media.map(row=>({...row,revision:'media-fixture'}))},
  inventory,selectedLaneIds:[lane.id],requiredIdleDealerIds:[DEALER]});
 assert.equal(presentation.playback.media.length,36);
 assert.ok(profile.takes.every(take=>presentation.playback.media.some(video=>video.sha256===take.sha256)));
});


function shoeFixture(){
 const f=fixture();
 for(const [index,situation] of ['to-shoe','from-shoe'].entries()){
  const video={id:`00000000-0000-4000-8000-${String(201+index).padStart(12,'0')}`,sha256:String(8+index).repeat(64),bytes:2048,
   available:true,integrity:'verified',classification:{dealerId:DEALER,kind:'action',eventId:'transition.shoe',situation,
    startPose:index?'REDO':'VILA',endPose:index?'VILA':'REDO',role:'standard',label:situation,notes:''}};
  f.inventory.videos.push(video);
  const slot=clipSlots(f.project,f.inventory,DEALER).find(row=>row.id===`transition.shoe/${situation}`);
  assert.ok(slot,'compatible inventory makes the separate shoe slot selectable before any binding');
  f.project=bindClip(f.project,f.inventory,DEALER,slot,video.id);
 }
 return f;
}

test('explicit native bank binding accepts reachable originals and preserves unrelated drafts and legacy full-bank behavior',()=>{
 const f=shoeFixture(),coverage=nativeFilmedBankState(f.project,f.inventory,DEALER);
 assert.equal(coverage.complete,true);assert.ok(coverage.entries.length<profile.takes.length);
 const ids=new Set(coverage.entries.map(row=>row.video.id));
 f.inventory.videos=f.inventory.videos.filter(row=>ids.has(row.id)||row.classification.eventId==='transition.shoe');
 const before=structuredClone(f.project),inventoryBefore=structuredClone(f.inventory);
 assert.equal(filmedBankState(f.inventory,DEALER,{project:f.project}).complete,false);
 assert.throws(()=>bindFilmedBank(f.project,f.inventory,DEALER),/saknar verifierade/);
 const bound=bindNativeFilmedBank(f.project,f.inventory,DEALER);
 const refs=bound.lines.filter(row=>row.dealerId===DEALER&&row.eventId!=='transition.shoe').flatMap(row=>row.variants.map(variant=>variant.videoGenerationId).filter(Boolean));
 assert.deepEqual(new Set(refs),ids);assert.equal(refs.length,ids.size);
 assert.deepEqual(f.project,before);assert.deepEqual(f.inventory,inventoryBefore);
 assert.deepEqual(bound.lines.filter(row=>row.dealerId!==DEALER||row.eventId==='transition.shoe'),before.lines.filter(row=>row.dealerId!==DEALER||row.eventId==='transition.shoe'));
 assert.deepEqual(bindNativeFilmedBank(bound,f.inventory,DEALER),bound);
 const existing=bound.lines.find(row=>row.eventId==='deal.player.left'&&row.dealerId===DEALER).variants.find(row=>row.videoGenerationId);
 existing.label='Mitt granskade utkast';existing.priority=2;
 assert.deepEqual(bindNativeFilmedBank(bound,f.inventory,DEALER),bound,'existing bindings and their author settings remain unchanged');
});

test('native binding rejects wrong exact bytes, owner, unavailable media and broken selected shoe directions without editing',()=>{
 for(const change of [row=>row.sha256='a'.repeat(64),row=>row.classification.dealerId='astrid',row=>row.available=false]){
  const f=shoeFixture(),needed=nativeFilmedBankState(f.project,f.inventory,DEALER).entries[0].video;
  change(needed);const before=structuredClone(f.project);
  assert.throws(()=>bindNativeFilmedBank(f.project,f.inventory,DEALER),/saknar verifierade/);
  assert.deepEqual(f.project,before);
 }
 for(const change of [row=>row.available=false,row=>row.integrity='unavailable',row=>row.classification.dealerId='astrid',row=>row.classification.startPose='REDO']){
  const f=shoeFixture(),shoe=f.inventory.videos.find(row=>row.classification.situation==='to-shoe');
  change(shoe);const before=structuredClone(f.project);
  assert.throws(()=>bindNativeFilmedBank(f.project,f.inventory,DEALER),/valt skoklipp/);
  assert.deepEqual(f.project,before);
 }
 const f=shoeFixture(),line=f.project.lines.find(row=>row.dealerId===DEALER&&row.eventId==='transition.shoe');
 line.variants.find(row=>row.id.endsWith('.slot.to-shoe')).videoGenerationId='missing-selected';
 assert.throws(()=>bindNativeFilmedBank(f.project,f.inventory,DEALER),/valt skoklipp/);
});

test('removing a saved shoe direction restores the embedded take requirement without discarding previous bindings',()=>{
 const f=shoeFixture(),full=structuredClone(f.inventory),needed=nativeFilmedBankState(f.project,f.inventory,DEALER);
 const ids=new Set(needed.entries.map(row=>row.video.id));
 f.inventory.videos=f.inventory.videos.filter(row=>ids.has(row.id)||row.classification.eventId==='transition.shoe');
 const bound=bindNativeFilmedBank(f.project,f.inventory,DEALER);
 bound.lines.find(row=>row.dealerId===DEALER&&row.eventId==='transition.shoe').variants.find(row=>row.id.endsWith('.slot.to-shoe')).videoGenerationId=null;
 const before=structuredClone(bound);
 assert.throws(()=>bindNativeFilmedBank(bound,f.inventory,DEALER),/saknar verifierade/);
 const repaired=bindNativeFilmedBank(bound,full,DEALER);
 const actual=nativeFilmedBankState(repaired,full,DEALER);assert.equal(actual.complete,true);
 assert.ok(actual.entries.some(row=>!ids.has(row.video.id)),'embedded entry variants are now necessary');
 for(const line of before.lines)for(const variant of line.variants){
  assert.deepEqual(repaired.lines.find(row=>row.dealerId===line.dealerId&&row.eventId===line.eventId).variants.find(row=>row.id===variant.id),variant);
 }
});

test('embedded profiles expose shoe slots only for compatible inventory or existing saved references',()=>{
 for(const change of [row=>row.available=false,row=>row.classification.dealerId='astrid',row=>row.classification.startPose='REDO']){
  const f=shoeFixture();f.project=fixture().project;
  f.inventory.videos=f.inventory.videos.filter(row=>row.classification.situation!=='from-shoe');
  change(f.inventory.videos.find(row=>row.classification.situation==='to-shoe'));
  assert.equal(clipSlots(f.project,f.inventory,DEALER).some(row=>row.eventId==='transition.shoe'),false);
 }
});

test('native binding fills an empty canonical reference without replacing its author settings',()=>{
 const f=shoeFixture(),bound=bindNativeFilmedBank(f.project,f.inventory,DEALER);
 const line=bound.lines.find(row=>row.dealerId===DEALER&&row.eventId==='deal.player.left');
 const variant=line.variants.find(row=>row.id==='jakob-2.deal.player.left.filmed.1.base'),videoId=variant.videoGenerationId;
 variant.videoGenerationId=null;variant.label='Saved author label';variant.priority=2;
 variant.selection={rules:true,random:false,model:false};
 const before=structuredClone(bound),expected={...structuredClone(variant),videoGenerationId:videoId};
 validateProject(bound);
 const repaired=bindNativeFilmedBank(bound,f.inventory,DEALER);
 assert.deepEqual(repaired.lines.find(row=>row.dealerId===DEALER&&row.eventId===line.eventId).variants.find(row=>row.id===variant.id),expected);
 assert.deepEqual(bound,before);
 variant.videoGenerationId='another-existing-video';
 assert.throws(()=>bindNativeFilmedBank(bound,f.inventory,DEALER),/sparad givkoppling/);
});
