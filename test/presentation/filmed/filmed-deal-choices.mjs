import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeRoomFilmedVariantsFixture } from '../../fixtures/native-room-filmed-variants.mjs';
import { nativeRoomFilmedPlanning } from '../../../packages/presentation/contracts/native-room-filmed-planning.mjs';
import { nativeRoomSequenceDurationMs } from '../../../packages/presentation/contracts/native-room-game-budget.mjs';
import { applyFilmedChoices, filmedChoicesFromEvents } from '../../../packages/presentation/contracts/native-room-filmed-choices.mjs';
import { planFilmedDealSequence } from '../../../packages/presentation/runtime/filmed-deal-sequence.mjs';
import { planFilmedTimeline } from '../../../packages/presentation/runtime/filmed-deal-timeline.mjs';

function setup() {
  const f=nativeRoomFilmedVariantsFixture(),planning=nativeRoomFilmedPlanning(f.material),events=[f.event];
  const plan=planFilmedDealSequence({...planning,events});
  return {...f,planning,events,plan,apply:choices=>applyFilmedChoices({...planning,plan,events,choices})};
}

test('a committed style uses its own profile, exact video and measured time without changing the event',()=>{
  const f=setup(),before=structuredClone(f.events),chosen=f.apply([f.choice]);
  assert.equal(chosen.complete,true);assert.equal(chosen.steps[0].profileId,f.choice.profileId);
  assert.equal(chosen.steps[0].videoId,f.choice.id);assert.equal(chosen.steps[0].takeKey,'4:iu');
  assert.equal(nativeRoomSequenceDurationMs(f.material,f.events),2780);
  assert.equal(nativeRoomSequenceDurationMs(f.material,f.events,[f.choice]),4280);
  const timeline=planFilmedTimeline({...f.planning,events:f.events,filmedChoices:[f.choice]});
  assert.equal(timeline.steps[0].landMs,55*1000/24);assert.equal(timeline.steps[0].frames,84);
  assert.deepEqual(f.events,before);
});

test('all viewers and retries derive the same locked choice from existing channel fields',()=>{
  const f=setup(),{profileId,takeKey,id,sha256}=f.choice;
  const events=[{...f.event,filmedTake:{profileId,takeKey,id,sha256}}];
  assert.deepEqual(filmedChoicesFromEvents(events,f.planning.profile,f.planning.variants),[f.choice]);
  const a=planFilmedTimeline({...f.planning,events});
  const b=planFilmedTimeline({...f.planning,inventory:{videos:[...f.planning.inventory.videos].reverse()},events:structuredClone(events)});
  assert.deepEqual(a,b);assert.equal(a.realEndMs,4280);
});

test('an alternative must contain its own contact and clear measurements without implicit defaults',()=>{
  for(const field of ['contactFrame','clearFrame']) {
    const f=setup();delete f.material.film.variants[0].profile.takes['4:iu'][field];
    assert.throws(()=>nativeRoomFilmedPlanning(f.material),/unmeasured/);
  }
});

test('a longer style adds its measured delta to speech allowance; a shorter one never removes that allowance',()=>{
  const f=setup(),events=[{type:'speak',line:'goodluck'},f.event],choice={...f.choice,eventIndex:1};
  const frozen=f.material.leadMs+f.material.cardMs;
  // An unmeasured line's allowance is capped by this small frozen reserve, and a longer style still adds its delta.
  assert.equal(nativeRoomSequenceDurationMs(f.material,events),frozen);
  assert.equal(nativeRoomSequenceDurationMs(f.material,events,[choice]),frozen+1500);
  Object.assign(f.material.film.variants[0].profile.takes['4:iu'],{frames:36,contactFrame:16,landFrame:19,clearFrame:24});
  assert.equal(nativeRoomSequenceDurationMs(f.material,events,[choice]),frozen);
});

test('a choice cannot change seat, draw, pose, profile, media identity or target event',()=>{
  const f=setup();
  for(const patch of [{box:2},{shoeDraw:6},{eventIndex:1},{type:'reveal'},{profileId:f.planning.profile.id},
    {takeKey:'4:base'},{id:'standard-4-iu'},{sha256:'f'.repeat(64)},{variantId:'another-variant'}])
    assert.equal(f.apply([{...f.choice,...patch}]).complete,false,JSON.stringify(patch));
  assert.equal(f.apply([f.choice,f.choice]).complete,false);
  assert.equal(filmedChoicesFromEvents([{...f.event,filmedTake:{profileId:'foreign'}}],f.planning.profile,f.planning.variants),null);
});

test('a missing, archived or foreign-company/dealer media record cannot fulfill the committed choice',()=>{
  for(const alter of [row=>{row.available=false;},row=>{row.classification.archived=true;},
    row=>{row.classification.dealerId='other-dealer';},row=>{row.classification.mediaType='image';}]) {
    const f=setup();alter(f.planning.inventory.videos.find(row=>row.id===f.choice.id));
    assert.equal(f.apply([f.choice]).complete,false);
  }
});

test('alternate calibration must preserve the plane, card size and every landing position',()=>{
  for(const alter of [p=>{p.positions['4'].cx++;},p=>{p.card.width++;},p=>{p.plane.fps=30;},
    p=>{p.takes['4:iu'].sha256='e'.repeat(64);}]) {
    const f=setup();alter(f.material.film.variants[0].profile);
    assert.throws(()=>nativeRoomFilmedPlanning(f.material));
  }
});

test('a VILA-to-VILA alternative cannot replace a step joined at REDO',()=>{
  const f=setup(),events=[f.event,{...f.event,box:2,shoeDraw:6}];
  const plan=planFilmedDealSequence({...f.planning,events});
  assert.equal(plan.complete,true);assert.equal(plan.steps[0].takeKey,'4:i');
  assert.equal(applyFilmedChoices({...f.planning,plan,events,choices:[f.choice]}).complete,false);
});
