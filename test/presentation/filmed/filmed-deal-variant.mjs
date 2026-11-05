import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyProject, addDealer, addVariant } from '../../../packages/presentation/contracts/studio-model.mjs';
import { nativeRoomFilmedPlanning } from '../../../packages/presentation/contracts/native-room-filmed-planning.mjs';
import { selectPendingFilmedVariant } from '../../../services/game/presentation/filmed-deal-variant.mjs';
import { nativeRoomFilmedVariantsFixture } from '../../fixtures/native-room-filmed-variants.mjs';

function fixture() {
  const f = nativeRoomFilmedVariantsFixture(), dealerId=f.material.dealerId;
  const project=addVariant(addDealer(createEmptyProject(),dealerId,'Synthetic dealer'),dealerId,'deal.player.centre','Ulf');
  const variant=project.lines.find(line=>line.dealerId===dealerId&&line.eventId==='deal.player.centre').variants.at(-1);
  variant.triggerIds=['played-ulf'];variant.videoGenerationId=f.choice.id;variant.selection.rules=true;
  project.triggers.push({id:'played-ulf',label:'Played Ulf',category:'social',path:'context.chat.playedDealerPhrases',op:'includes',value:'Ulf Lundell'});
  f.material.film.variants[0].id=variant.id;f.choice.variantId=variant.id;
  const planning=nativeRoomFilmedPlanning(f.material),inventory=planning.inventory;
  Object.assign(inventory.videos.find(row=>row.id===f.choice.id).classification,{eventId:'deal.player.centre',kind:'deal',situation:'box3'});
  return {...f,project,variant,inventory,args:{material:f.material,events:[f.event],project,inventory,
    context:{chat:{playedDealerPhrases:['Ulf Lundell']}},evidence:{eventId:'broadcast-1',triggerIds:['played-ulf']},mode:'rules'}};
}

test('the existing rule evaluator selects the frozen measured variant for a played-dealer condition',()=>{
  const f=fixture(),before=structuredClone(f.args);
  assert.deepEqual(selectPendingFilmedVariant(f.args),[f.choice]);
  assert.deepEqual(f.args,before);
  assert.deepEqual(selectPendingFilmedVariant({...f.args,inventory:{videos:[...f.inventory.videos].reverse()}}),[f.choice]);
});

test('player text, absent playback facts and disabled rule selection retain the standard',()=>{
  const f=fixture();
  for(const context of [{},{chat:{playerPhrases:['Ulf Lundell']}},{chat:{playedDealerPhrases:['Other phrase']}}])
    assert.equal(selectPendingFilmedVariant({...f.args,context}),null);
  for(const mode of ['off','shadow','random'])assert.equal(selectPendingFilmedVariant({...f.args,mode}),null);
  // OpenClaw (active) is a superset of Regler: the same local rule evaluator, still without any provider call.
  assert.deepEqual(selectPendingFilmedVariant({...f.args,mode:'active'}),[f.choice]);
  f.variant.selection.rules=false;
  assert.equal(selectPendingFilmedVariant(f.args),null);
});

test('other seats, idle/reveal and an incompatible REDO join do not spend the condition',()=>{
  const f=fixture();
  for(const events of [[{...f.event,box:2}],[{type:'idle'}],[{type:'reveal',to:'dealer',shoeDraw:5}],
    [f.event,{...f.event,box:2,shoeDraw:6}]])assert.equal(selectPendingFilmedVariant({...f.args,events}),null);
});

test('the first compatible event is selected once even when another target-four deal follows',()=>{
  const f=fixture(),events=[f.event,{...f.event,shoeDraw:6}];
  const profile=f.material.film.variants[0].profile;
  profile.takes={'4:i':{...profile.takes['4:iu'],endPose:'REDO'}};f.choice.takeKey='4:i';
  assert.deepEqual(selectPendingFilmedVariant({...f.args,events}),[f.choice]);
});

test('missing, archived, wrong-dealer and wrong-situation clips keep the condition pending',()=>{
  for(const alter of [row=>{row.available=false;},row=>{row.classification.archived=true;},
    row=>{row.classification.dealerId='other';},row=>{row.classification.situation='box2';},row=>{row.sha256='f'.repeat(64);}]) {
    const f=fixture();alter(f.inventory.videos.find(row=>row.id===f.choice.id));
    assert.equal(selectPendingFilmedVariant(f.args),null);
  }
});

test('unrelated unconditional alternatives cannot consume an acknowledged phrase',()=>{
  const f=fixture();f.variant.triggerIds=[];
  assert.equal(selectPendingFilmedVariant(f.args),null);
});
