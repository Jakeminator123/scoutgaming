import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeRoomFilmedVariantsFixture } from '../../fixtures/native-room-filmed-variants.mjs';
import { nativeRoomFilmedPlanning } from '../../../packages/presentation/contracts/native-room-filmed-planning.mjs';
import { withFilmedSteps } from '../../../services/game/shared-room/shared-room-filmed-steps.mjs';
import { filmedDealSelection } from '../../../services/game/presentation/filmed-deal-selection.mjs';
import { createCardCursor } from '../../../services/game/public/local-card-overlay.mjs';
import { frozenFilmedProfile, frozenFilmedVariants } from '../../../services/game/public/dealer-filmed-profiles.mjs';

test('channel enrichment and HTTP retry return the same frozen per-event choice',()=>{
  const f=nativeRoomFilmedVariantsFixture(),planning=nativeRoomFilmedPlanning(f.material);
  const presentation={roomId:'synthetic-room',kind:'plan',status:'ready',events:[f.event],filmedChoices:[f.choice]};
  const before=structuredClone(presentation),wire=withFilmedSteps(presentation,f.material);
  const project={lines:[{dealerId:f.material.dealerId,variants:f.material.media.map(row=>({videoGenerationId:row.id}))}]};
  const request={...planning,project,sourceEvent:f.event,published:presentation.events,filmedChoices:presentation.filmedChoices,
    planningInventory:planning.inventory};
  const http=filmedDealSelection(request);
  assert.deepEqual(wire.events[0].filmedTake,{profileId:f.choice.profileId,takeKey:f.choice.takeKey,id:f.choice.id,sha256:f.choice.sha256});
  assert.deepEqual(http.filmedTake,{profileId:f.choice.profileId,takeKey:f.choice.takeKey});
  assert.equal(http.video.id,wire.events[0].filmedTake.id);assert.equal(http.video.sha256,wire.events[0].filmedTake.sha256);
  assert.equal(Object.hasOwn(wire,'filmedChoices'),false);
  assert.deepEqual(withFilmedSteps(presentation,f.material),wire);
  assert.deepEqual(filmedDealSelection({...request,inventory:{videos:[...planning.inventory.videos].reverse()}}).filmedTake,http.filmedTake);
  assert.deepEqual(presentation,before);
});

test('malformed locked choices never cause a reader to choose a different alternative',()=>{
  const f=nativeRoomFilmedVariantsFixture(),planning=nativeRoomFilmedPlanning(f.material);
  const presentation={kind:'plan',status:'ready',events:[f.event],filmedChoices:[{...f.choice,sha256:'e'.repeat(64)}]};
  const wire=withFilmedSteps(presentation,f.material);
  assert.equal(wire.events[0].filmedTake,undefined);assert.equal(Object.hasOwn(wire,'filmedChoices'),false);
  const project={lines:[{dealerId:f.material.dealerId,variants:f.material.media.map(row=>({videoGenerationId:row.id}))}]};
  assert.equal(filmedDealSelection({...planning,project,sourceEvent:f.event,published:[f.event],
    filmedChoices:presentation.filmedChoices,planningInventory:planning.inventory}).video,null);
});

function cursorFixture() {
  const f=nativeRoomFilmedVariantsFixture(),options={filmedMaterial:f.material};
  const profile=frozenFilmedProfile(f.material.dealerId,options),variants=frozenFilmedVariants(f.material.dealerId,options);
  let visible=[],revision=0,selected;
  const renderer={render(_round,draws){visible=[...draws];},sourceStarted(){},beginDeal(_seat,_draw,_track,filmed){selected=filmed;},
    advanceDeal(){},endDeal(){}};
  const cursor=createCardCursor(renderer,{filmedProfile:profile,filmedVariants:variants,
    filmedBinding:chosen=>({key:chosen.id+':'+revision,positions:{'4':chosen.positions['4']}})});
  const round={dealer:[{shoeDraw:2}],holeDraw:3,hands:[{box:3,cards:[{shoeDraw:5}]}],active:0};
  cursor.sync(round);
  const video={id:f.choice.id,sha256:f.choice.sha256,filmedTake:{profileId:f.choice.profileId,takeKey:f.choice.takeKey}};
  return {...f,cursor,video,round,visible:()=>visible,selected:()=>selected,resize:()=>{revision++;}};
}

test('a measured variant exposes only its server card at its own landing frame',()=>{
  const f=cursorFixture(),before=structuredClone(f.round),token=f.cursor.begin(f.video,f.event);
  assert.equal(f.selected().profile.id,f.choice.profileId);
  f.cursor.frame(token,52/24);assert.deepEqual(f.visible(),[]);
  f.cursor.frame(token,54.99/24);assert.deepEqual(f.visible(),[]);
  f.cursor.frame(token,55/24);assert.deepEqual(f.visible(),[5]);
  f.cursor.frame(token,68/24);assert.equal(f.cursor.finish(token,5,true),true);
  assert.deepEqual(f.round,before);assert.deepEqual(f.visible(),[5]);
});

test('foreign profile/hash and a changed table binding retain authoritative static fallback',()=>{
  for(const alter of [video=>{video.sha256='f'.repeat(64);},video=>{video.filmedTake.profileId='studio-other-aaaa1111';}]) {
    const f=cursorFixture();alter(f.video);const token=f.cursor.begin(f.video,f.event);
    f.cursor.frame(token,3);assert.deepEqual(f.visible(),[]);assert.equal(f.cursor.finish(token,5,true),false);
    assert.deepEqual(f.visible(),[5]);
  }
  const f=cursorFixture(),token=f.cursor.begin(f.video,f.event);f.resize();f.cursor.frame(token,3);
  assert.equal(f.cursor.finish(token,5,true),false);
});
