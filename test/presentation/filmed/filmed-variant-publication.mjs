import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { measuredFixtureRecord } from '../../fixtures/native-room-game-material.mjs';
import { nativeRoomFilmedVariantPublicationFixture as fixture } from '../../fixtures/native-room-filmed-variants.mjs';
import { readPackagePresentation } from '../../../packages/presentation/server/presentation-package.mjs';
import { frozenPlaybackProject, mergeFrozenDealerPlayback } from '../../../packages/presentation/contracts/frozen-dealer-playback.mjs';
import { validateProject, normalizeProject } from '../../../packages/presentation/contracts/studio-model.mjs';
import { createStudioProjectBindings } from '../../../packages/presentation/server/studio-project-bindings.mjs';
import { captureFrozenDealerPlayback } from '../../../packages/presentation/server/frozen-dealer-idle.mjs';
import { nativeRoomFilmedPlanning } from '../../../packages/presentation/contracts/native-room-filmed-planning.mjs';
import { selectPendingFilmedVariant } from '../../../services/game/presentation/filmed-deal-variant.mjs';
import { clipSlots } from '../../../apps/admin/components/admin/lib/admin-client.mjs';
import { applyStudioVariantPolicy } from '../../../apps/admin/components/admin/lib/clip-policy.mjs';

const dealerId='variant-test',eventId='deal.player.centre',videoId='77777777-7777-4777-8777-777777777777';
const hash=value=>createHash('sha256').update(value).digest('hex');

test('save, freeze and native production retain an independent measured profile and exact clip binding',async()=>{
  const f=fixture();validateProject(f.project);await createStudioProjectBindings({videoRegistry:f.inventory})(f.project);
  assert.deepEqual(normalizeProject(f.project).lines.find(line=>line.eventId===eventId).variants.at(-1).filmedProfile,f.profile);
  const captured=captureFrozenDealerPlayback({project:f.project,inventory:f.inventory(),registeredDealers:f.presentation.registeredDealers,
    mediaRows:f.records.map(row=>({...row,revision:'media-synthetic-1'}))});
  f.presentation.playback=captured.playback;f.recapture();
  const material=f.resolve(),frozen=readPackagePresentation(f.input.package);
  assert.equal(material.film.schemaVersion,3);assert.equal(material.film.variants.length,1);
  assert.deepEqual(material.film.variants[0],{id:f.variant.id,profile:f.profile});
  assert.deepEqual(frozen.playback.lines.find(line=>line.eventId===eventId).variants.at(-1).filmedProfile,f.profile);
  const retained=mergeFrozenDealerPlayback(frozen,frozen,{registeredDealers:frozen.registeredDealers});
  assert.deepEqual(retained.lines.find(line=>line.eventId===eventId).variants.at(-1).filmedProfile,f.profile);
  const planning=nativeRoomFilmedPlanning(material);
  assert.equal(planning.variants[0].profile.takes[0].frames,84);assert.equal(planning.variants[0].profile.takes[0].landFrame,55);
  const project=frozenPlaybackProject(frozen.playback,{registeredDealers:frozen.registeredDealers,projectRevision:frozen.projectRevision});
  const events=[{type:'deal',to:'box',box:3,shoeDraw:5,faceDown:false,card:{r:'7',s:'♠'},handIndex:0,clip:{action:'deal-centre',fallback:'slide'}}];
  const choice=selectPendingFilmedVariant({material,events,project,inventory:f.inventory(),mode:'rules',
    evidence:{eventId:'ack-a',triggerIds:['played.ulf']},context:{chat:{playedDealerPhrases:['Ulf Lundell']}}});
  assert.equal(choice?.[0].profileId,f.profile.id);assert.equal(choice[0].id,videoId);assert.equal(choice[0].sha256,f.row.sha256);
  f.variant.filmedProfile.takes[f.base.key].frames=90;
  assert.equal(f.resolve().film.variants[0].profile.takes[f.base.key].frames,84,'an unpublished edit cannot change the frozen take');
});

test('rule editing preserves the exact own profile and does not mutate its input',()=>{
  const f=fixture(),before=structuredClone(f.project),inventory=f.inventory();
  const slot=clipSlots(f.project,inventory,dealerId).find(row=>row.eventId===eventId&&row.situation==='box3');assert.ok(slot);
  const edited=applyStudioVariantPolicy(f.project,inventory,dealerId,slot,f.variant.id,{priority:55,selection:{rules:true,model:false,random:false}});
  assert.deepEqual(edited.lines.find(row=>row.dealerId===dealerId&&row.eventId===eventId).variants.at(-1).filmedProfile,f.profile);
  assert.deepEqual(f.project,before);
});

test('model refuses a standard, copied profile, another dealer, wrong target and multiple takes',()=>{
  for(const change of [f=>{f.variant.id=f.line.baselineVariantId;f.line.variants=f.line.variants.filter(row=>row===f.variant);},
    f=>{f.profile.kind='copy';},f=>{f.profile.id='studio-other-a11ce001';},
    f=>{delete f.profile.takes[f.base.key].contactFrame;},f=>{delete f.profile.takes[f.base.key].clearFrame;},
    f=>{f.profile.takes['1:iu']=f.profile.takes[f.base.key];delete f.profile.takes[f.base.key];},
    f=>{f.profile.takes['4:base']=structuredClone(f.profile.takes[f.base.key]);},
    f=>{f.variant.videoGenerationId=null;}]) {
    const f=fixture();change(f);assert.throws(()=>validateProject(f.project));
  }
});

test('save and frozen-package validation reject wrong clip hash, dealer, situation and pose',async()=>{
  for(const change of [f=>{f.row.sha256=hash('wrong bytes');},f=>{f.row.classification.dealerId='foreign';},
    f=>{f.row.classification.situation='box2';},f=>{f.row.classification.startPose='REDO';}]) {
    const f=fixture();change(f);
    await assert.rejects(createStudioProjectBindings({videoRegistry:f.inventory})(f.project));assert.throws(f.capture);
  }
});

test('native producer refuses missing or mismatched measurements, truncated audio, geometry and reused standard bytes',()=>{
  for(const change of [f=>{delete f.row.mediaTiming;},f=>{measuredFixtureRecord(f.row,{frames:83});},
    f=>{measuredFixtureRecord(f.row,{frames:84,fps:25});},f=>{measuredFixtureRecord(f.row,{frames:84,audioEndUs:3500000});},
    f=>{f.profile.positions['4'].cx++;},f=>{f.profile.card.width--;},
    f=>{f.row.sha256=f.base.sha256;f.row.pathname=`croupier/media/dealers/${dealerId}/review/uploads/${videoId}/${f.base.sha256}.mp4`;
      f.profile.takes[f.base.key].sha256=f.base.sha256;measuredFixtureRecord(f.row,{frames:84});}]) {
    const f=fixture();change(f);f.capture();assert.throws(f.resolve);
  }
});

test('one dealer cannot publish more than sixteen unique measured style profiles',()=>{
  const f=fixture();
  for(const line of f.project.lines)line.variants=line.variants.filter(row=>row.id===line.baselineVariantId);
  for(let index=0;index<17;index++) {
    const box=index<8?3:1,eventId=box===3?'deal.player.centre':'deal.player.left';
    const line=f.project.lines.find(row=>row.dealerId===dealerId&&row.eventId===eventId);
    const variant=structuredClone(f.variant);variant.id=`${dealerId}.${eventId}.style${index}`;
    variant.assetId=line.variants[0].assetId;
    variant.filmedProfile.id=`studio-${dealerId}-${index.toString(16).padStart(8,'0')}`;
    const take=Object.values(variant.filmedProfile.takes)[0];variant.filmedProfile.takes={[`${box+1}:iu`]:take};line.variants.push(variant);
    if(index<16)assert.doesNotThrow(()=>validateProject(f.project));else assert.throws(()=>validateProject(f.project));
  }
});
