import test from 'node:test';
import assert from 'node:assert/strict';
import {selectSharedRoomPresentation} from '../../services/game/shared-room/shared-room-presentation-selection.mjs';
import {cloudPresentationFixture} from '../../apps/studio/test/fixtures/cloud-presentation.mjs';
import {defaultPresentationLane,addVariant} from '../../packages/presentation/contracts/studio-model.mjs';
import {frozenPlaybackProject} from '../../packages/presentation/contracts/frozen-dealer-playback.mjs';
import {selectPresentation} from '../../services/game/presentation/presentation-selection.mjs';
import {dealerPersonaReceipt,dealerPersonaRevision} from '../../packages/director/engine.mjs';
import {dealerPersonaProfileView} from '../../packages/presentation/contracts/dealer-chat-persona.mjs';
import {createActiveRoomPresentationContext} from '../../services/game/shared-room/shared-room-presentation-context.mjs';
import {withPackagePresentation} from '../../packages/presentation/server/presentation-package.mjs';
import {cloneStudioJson} from '../../packages/studio-registry/server/document-contract.mjs';
import {ENGINE_SIGNALS} from '../../packages/presentation/contracts/engine-signals.mjs';

test('selection rejects legacy or wrong-scope persona receipts and never accepts a caller-supplied profile',async()=>{
  const f=fixture(),project=addVariant(f.frozen.project,'linnea','idle.ready','Lugn nickning');
  const line=project.lines.find(row=>row.dealerId==='linnea'&&row.eventId==='idle.ready'),variant=line.variants.at(-1);
  variant.selection.model=true;
  let captured,receipt='missing';
  const options={settings:{remoteUrl:'https://director.invalid',remoteToken:'fixture-token',adviceTimeoutMs:250},videoRegistry:f.frozen.inventory,
    personaScope:['operator-a','room-a',7,'config-a'],fetchImpl:async(_url,init)=>{
      captured=JSON.parse(init.body);
      return Response.json({advice:{requestId:captured.input.requestId,catalogRevision:captured.catalog.revision,variantId:variant.id},
        provider:{status:'responded',...(receipt==='correct'?{personaReceipt:dealerPersonaReceipt(captured.input.context.persona)}:receipt==='missing'?{}:{personaReceipt:receipt})}});
    }};
  const body={requestId:'selection-persona',project,dealerId:'linnea',eventId:'idle.ready',sourceEvent:{type:'idle'},mode:'active',context:{persona:{tools:['wallet']}}};
  for(const value of ['missing','0'.repeat(64)]){receipt=value;const result=await selectPresentation(body,options);assert.equal(result.provider,'persona_context_not_supported_baseline');assert.equal(result.variant.id,line.baselineVariantId);}
  assert.deepEqual(captured.input.context.persona.profile,project.dealers[0].personaProfile);
  receipt='correct';const result=await selectPresentation(body,options);assert.equal(result.variant.id,variant.id);
  const previous=dealerPersonaReceipt(captured.input.context.persona);receipt=previous;options.personaScope=['operator-b','room-a',7,'config-b'];
  assert.equal((await selectPresentation(body,options)).provider,'persona_context_not_supported_baseline');
});

function fixture(event={type:'idle'}){
  const f=cloudPresentationFixture({lanes:[defaultPresentationLane('linnea')]}),presentation=f.presentation;
  const future=presentation.registeredDealers.find(d=>d.id==='linnea');
  future.personaProfile=dealerPersonaProfileView(future).profile;future.personaRevision=dealerPersonaRevision(future.label,future.personaProfile);
  const context={operatorSlug:'north',roomId:'room-a',packageRevision:7,dealerId:'linnea'};
  const project=frozenPlaybackProject(presentation.playback,{registeredDealers:presentation.registeredDealers,projectRevision:presentation.projectRevision});
  const frozen={context,dealer:{id:'linnea'},project,inventory:f.inventory,idleInventory:f.inventory,projectRevision:project.revision,
    configurationSource:'operator-package-v3',lane:{openclaw:{idle:'active'}}};
  const capture={sourceEvent:event,published:[event],material:{revision:'fixture-material',dealerId:'linnea',language:'sv',leadMs:100,cardMs:200,media:f.inventory.videos.map(({id,sha256})=>({id,sha256}))},
    configVersion:'config-a',operatorId:'operator-a',roomId:'room-a',packageRevision:7,talkId:'talk-a',version:1,language:'sv',presentationContext:context,publishedAt:Date.now()};
  const body={dealerId:'linnea',version:1,presentationContext:context,sharedRoom:{roomId:'room-a',talkId:'talk-a',ver:1}};
  const frozenDealerContext={resolve:async()=>structuredClone(frozen),publicVideo:()=>null};
  return {cloud:f,frozen,capture,body,frozenDealerContext,request:null,playerId:'synthetic',signal:new AbortController().signal,log:()=>{}};
}

test('actual active-room context remains JSON-safe through the shared presentation selector',async()=>{
  const f=fixture(),context=f.frozen.context,lane=f.cloud.presentation.lanes[0];
  const room={schemaVersion:2,id:context.roomId,name:'Shared room',operatorId:'operator-a',presentationLaneId:lane.id,gameLaneId:'portrait-linnea',state:'live'};
  const saved={operator:{id:'operator-a',slug:'north',status:'active'},package:{operatorId:'operator-a',revision:7,lanes:[lane.id],tables:[room.id],games:['blackjack'],rooms:[room],branding:withPackagePresentation({},f.cloud.presentation)},
    administration:{gameLanes:[{schemaVersion:1,id:room.gameLaneId,label:'Linnea',renderer:'portrait-video',dealer:'linnea',mediaCollection:'linnea-presentation'}]}};
  const availability={dealerAvailable:true,assets:f.cloud.presentation.assets,media:f.cloud.presentation.playback.media};
  const view=createActiveRoomPresentationContext({saved,context,availability,privateMedia:()=>assert.fail('selection cannot read bytes')});
  const resolved=await view.resolve(context);assert.doesNotThrow(()=>cloneStudioJson(resolved,{maxBytes:8*1024*1024,maxNodes:200000}));
  let selections=0;
  await selectSharedRoomPresentation({...f,frozenDealerContext:view,select:async(body,options)=>{
    selections++;assert.equal(body.dealerId,'linnea');assert.ok(options.videoRegistry.videos.length);return {videoGenerationId:null};
  }});
  assert.equal(selections,1);
});
test('model selection receives only the locked company, room, package and config scope',async()=>{
  const f=fixture(),calls=[];
  await selectSharedRoomPresentation({...f,select:async(body,options)=>{calls.push({body,options});return {videoGenerationId:null};}});
  assert.deepEqual(calls[0].options.personaScope,['operator-a','room-a',7,'config-a']);
  assert.deepEqual(calls[0].body.project.dealers[0].personaProfile,f.frozen.project.dealers[0].personaProfile);
  const changed=fixture();changed.capture.configVersion='config-b';changed.capture.operatorId='operator-b';
  await selectSharedRoomPresentation({...changed,select:async(body,options)=>{calls.push({body,options});return {videoGenerationId:null};}});
  assert.deepEqual(calls[1].options.personaScope,['operator-b','room-a',7,'config-b']);
});
test('idle cache binds publication changes while the room ledger stays stable and company-isolated',async()=>{
  const f=fixture({type:'turn',box:0,handIndex:0,legalActions:['hit','stand']}),calls=[];
  const adviseIdle=async(body,options)=>{calls.push({body,options});return {videoId:null,wouldChooseId:null,provider:'responded'};};
  const run=()=>selectSharedRoomPresentation({...f,adviseIdle,select:()=>assert.fail('turn only asks idle advice')});
  await run();await run();assert.equal(calls[0].options.cacheScope,calls[1].options.cacheScope);
  f.capture.configVersion='config-b';f.capture.packageRevision++;f.capture.version++;
  f.body.presentationContext.packageRevision=f.capture.packageRevision;f.body.version=f.body.sharedRoom.ver=f.capture.version;
  await run();assert.notEqual(calls[0].options.cacheScope,calls[2].options.cacheScope);
  assert.equal(calls[0].options.ledgerScope,calls[2].options.ledgerScope,'publication and event revisions cannot reset the room budget');
  f.capture.operatorId='operator-b';await run();assert.notEqual(calls[2].options.cacheScope,calls[3].options.cacheScope);
  assert.notEqual(calls[2].options.ledgerScope,calls[3].options.ledgerScope,'companies cannot share a budget or consumed IDs');
  assert.deepEqual(calls[3].body.project.dealers[0].personaProfile,f.frozen.project.dealers[0].personaProfile);
});
test('changed frozen persona after model work rejects the result before publication',async()=>{
  const f=fixture();
  await assert.rejects(selectSharedRoomPresentation({...f,select:async()=>{
    f.frozen.project.dealers[0].personaProfile.persona='Changed during model request.';return {videoGenerationId:null};
  }}),{code:'shared_room_presentation_unavailable'});
});
test('a speech take is chosen only for a capture in one of the contract room languages',async()=>{
  for(const language of [...ENGINE_SIGNALS.clipChoices['speech-slot-standard'].languages,'de','']){
    const f=fixture();f.capture.language=f.capture.material.language=language;let selections=0;
    const run=selectSharedRoomPresentation({...f,select:async()=>{selections++;return {videoGenerationId:null};}});
    if(ENGINE_SIGNALS.clipChoices['speech-slot-standard'].languages.includes(language)){await run;assert.equal(selections,1,language);}
    else{await assert.rejects(run,{code:'shared_room_presentation_unavailable'},language);assert.equal(selections,0,language);}
  }
});
