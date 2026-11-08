import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedProject,addDealer,addVariant,validateProject,allowedPathDescriptors,ensureSeedEvent } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { idleRotationSource } from '../../lib/idle-rotation-sources.mjs';
import { kindForEvent } from '../../../../packages/presentation/contracts/video-intake.mjs';
import { clipSlots,bindClip } from '../../components/admin/lib/admin-client.mjs';
import { addStudioIdleClip,applyStudioIdlePolicy,applyStudioVariantPolicy,setStudioBaseWeight,studioPolicyContext,studioClipUsage,applyStudioIdleVariantPolicy,applyStudioIdleEventRule,studioIdleEventRule,IDLE_EVENT_RULES } from '../../components/admin/lib/clip-policy.mjs';
import {selectRegisteredIdleRule} from '../../../../services/game/presentation/presentation-selection.mjs';
import {applyStudioChatClipCondition,studioChatClipConditions,CHAT_CLIP_SOURCES} from '../../components/admin/lib/clip-policy.mjs';
import {lifecycleProject} from '../../lib/dealers/dealer-lifecycle.mjs';

const ids=[1,2,3,4,5,6].map(number=>`${String(number).repeat(8)}-${String(number).repeat(4)}-4${String(number).repeat(3)}-8${String(number).repeat(3)}-${String(number).repeat(12)}`);

function phraseFixture(idle=true) {
  const f=fixture(idle?'idle.ready':'deal.player.left',idle?'':'box0',false);
  if(idle){
    f.project=addStudioIdleClip(f.project,f.inventory,f.dealerId,f.slot,ids[0],1000,true);
    f.project=addStudioIdleClip(f.project,f.inventory,f.dealerId,f.slot,ids[1],1000,false);
    f.project=applyStudioIdleVariantPolicy(f.project,f.inventory,f.dealerId,f.slot,ids[1],{use:'openclaw',description:'En tyst segergest'});
    f.target=ids[1];
  }else{
    f.project=addVariant(f.project,f.dealerId,f.slot.eventId,'Eget alternativ');
    const variant=f.project.lines.find(row=>row.dealerId===f.dealerId&&row.eventId===f.slot.eventId).variants.at(-1);
    Object.assign(variant,{videoGenerationId:ids[1],priority:42,selection:{rules:true,model:false,random:false},triggerIds:['own.box']});
    f.project.triggers.push({id:'own.box',label:'Plats 1',category:'deterministic',path:'event.box',op:'eq',value:0});
    f.target=variant.id;
  }
  f.read=project=>studioChatClipConditions(project,f.inventory,f.dealerId,f.slot,f.target);
  f.write=(project,change)=>applyStudioChatClipCondition(project,f.inventory,f.dealerId,f.slot,f.target,change);
  return f;
}

test('phrase conditions save, reload, change source and remove without changing clip scope, box, selection or priority',()=>{
  for(const idle of [true,false]) {
    const f=phraseFixture(idle),before=structuredClone(f.project);
    let saved=validateProject(JSON.parse(JSON.stringify(f.write(f.project,{source:'player',value:'Ulf Lundell'}))));
    const [phrase]=f.read(saved),target=()=>saved.lines.find(row=>row.dealerId===f.dealerId&&row.eventId===f.slot.eventId).variants.find(row=>row.videoGenerationId===ids[1]);
    assert.deepEqual(phrase,{id:phrase.id,source:'player',value:'Ulf Lundell'});
    assert.deepEqual(f.project,before);
    const bound=structuredClone(target());
    saved=f.write(saved,{triggerId:phrase.id,source:'playedDealer',value:'  ULF LUNDELL  '});
    assert.deepEqual(f.read(saved),[{...phrase,source:'playedDealer',value:'ULF LUNDELL'}]);
    assert.equal(saved.triggers.find(row=>row.id===phrase.id).op,'includes');
    assert.deepEqual({...target(),triggerIds:bound.triggerIds},bound);
    saved=f.write(saved,{triggerId:phrase.id,remove:true});
    assert.deepEqual(f.read(saved),[]);
    assert.deepEqual(target().triggerIds,idle?[]:['own.box']);
    assert.deepEqual(saved.dealerIdlePolicies,before.dealerIdlePolicies);
    assert.deepEqual(saved.lines.filter(row=>row.dealerId!==f.dealerId||row.eventId!==f.slot.eventId),before.lines.filter(row=>row.dealerId!==f.dealerId||row.eventId!==f.slot.eventId));
    assert.equal(saved.triggers.some(row=>row.id===phrase.id),false,'unused editor-owned condition is removed');
  }
});

test('editing a shared phrase copies it for this binding and preserves the other dealer and media policy',()=>{
  const f=phraseFixture(false);
  let project=f.write(f.project,{source:'player',value:'Ulf Lundell'}),[phrase]=f.read(project);
  project=addVariant(addDealer(project,'paow','Paow'),'paow','idle.ready','Annan dealer');
  project.lines.find(row=>row.dealerId==='paow'&&row.eventId==='idle.ready').variants.at(-1).triggerIds=[phrase.id];
  project.mediaPolicy=[{familyId:'paow/transition.shoe/to-shoe',variants:[{videoId:ids[2],priority:13,selection:{rules:true,model:false,random:false},triggerIds:[phrase.id]}]}];
  const before=structuredClone(project),next=f.write(project,{triggerId:phrase.id,source:'playedDealer',value:'Hej'});
  assert.notEqual(f.read(next)[0].id,phrase.id);
  assert.equal(next.triggers.find(row=>row.id===phrase.id).value,'Ulf Lundell');
  assert.deepEqual(next.lines.filter(row=>row.dealerId==='paow'),before.lines.filter(row=>row.dealerId==='paow'));
  assert.deepEqual(next.mediaPolicy,before.mediaPolicy);
  assert.deepEqual(project,before);
  assert.equal(f.read(f.write(next,{triggerId:f.read(next)[0].id,remove:true})).length,0);
});

for(const archivedBinding of ['line','mediaPolicy'])for(const operation of ['edit','remove']){
  test(`${operation} a phrase preserves archived ${archivedBinding} and its restored meaning`,()=>{
    const f=phraseFixture(false);
    let project=f.write(f.project,{source:'player',value:'Ulf Lundell'});
    const [phrase]=f.read(project),savedTrigger=structuredClone(project.triggers.find(row=>row.id===phrase.id));
    project=addDealer(project,'paow','Paow');
    if(archivedBinding==='line'){
      project=addVariant(project,'paow','transition.shoe','Arkiverat alternativ');
      Object.assign(project.lines.find(row=>row.dealerId==='paow'&&row.eventId==='transition.shoe').variants.at(-1),
        {videoGenerationId:ids[2],triggerIds:[phrase.id]});
    }else project.mediaPolicy=[{familyId:'paow/transition.shoe/to-shoe',variants:[{
      videoId:ids[2],priority:13,selection:{rules:true,model:false,random:false},triggerIds:[phrase.id]}]}];
    const records=[{...f.inventory.videos[2],classification:{...f.inventory.videos[2].classification,
      dealerId:'paow',eventId:'transition.shoe',kind:'transition',situation:'to-shoe'}}];
    const archived=lifecycleProject(project,{dealerId:'paow',archived:true,records,now:'2026-11-03T19:00:00.000Z'});
    const before=structuredClone(archived),next=f.write(archived,operation==='edit'
      ?{triggerId:phrase.id,source:'playedDealer',value:'Hej'}:{triggerId:phrase.id,remove:true});
    assert.deepEqual(archived,before);
    assert.deepEqual(next.dealerTrash,before.dealerTrash);
    assert.deepEqual(next.triggers.find(row=>row.id===phrase.id),savedTrigger);
    if(operation==='edit'){
      assert.notEqual(f.read(next)[0].id,phrase.id);
      assert.equal(f.read(next)[0].value,'Hej');
    }else assert.deepEqual(f.read(next),[]);
    const restored=lifecycleProject(next,{dealerId:'paow',archived:false,
      records:records.map(row=>({...row,classification:{...row.classification,archived:true}}))});
    assert.deepEqual(restored.lines.filter(row=>row.dealerId==='paow'),project.lines.filter(row=>row.dealerId==='paow'));
    assert.deepEqual(restored.mediaPolicy??[],project.mediaPolicy??[]);
    assert.deepEqual(restored.triggers.find(row=>row.id===phrase.id),savedTrigger);
    assert.deepEqual(f.read(restored),f.read(next));
  });
}

test('phrases enforce 1–100 NFC characters, exact sources, single lines and owned existing trigger IDs',()=>{
  const f=phraseFixture();
  for(const value of ['x','x'.repeat(100),'e\u0301'.repeat(100)]) {
    const saved=f.write(f.project,{source:'player',value});assert.equal(f.read(saved)[0].value,value.normalize('NFC'));
  }
  for(const value of ['', '  ', 'x'.repeat(101), 'Ulf\nLundell', 'Ulf\tLundell','a\u0000b',null,4])
    assert.throws(()=>f.write(f.project,{source:'player',value}),/1–100/);
  for(const source of ['history','context.chat.playerPhrases','memory',undefined])assert.throws(()=>f.write(f.project,{source,value:'Hej'}));
  assert.throws(()=>f.write(f.project,{source:'player',value:'Hej',op:'eq'}),/Okända/);
  assert.throws(()=>f.write(f.project,{triggerId:f.project.triggers[0].id,source:'player',value:'Hej'}),/hör inte/);
  assert.throws(()=>f.write(f.project,{triggerId:'missing',remove:true}),/hör inte/);
  assert.throws(()=>applyStudioChatClipCondition(f.project,f.inventory,'vera',f.slot,f.target,{source:'player',value:'Hej'}),/Kortplats/);
  assert.throws(()=>applyStudioChatClipCondition(f.project,f.inventory,f.dealerId,f.slot,ids[0],{source:'player',value:'Hej'}),/basloopen/);
  for(const change of [video=>video.available=false,video=>video.classification.archived=true,video=>video.classification.dealerId='vera']) {
    const inventory=structuredClone(f.inventory);change(inventory.videos[1]);
    assert.throws(()=>applyStudioChatClipCondition(f.project,inventory,f.dealerId,f.slot,f.target,{source:'player',value:'Hej'}),/beteendeklipp/);
  }
});

test('old OpenClaw choices remain unchanged without phrases; phrases appear in usage and survive a new game preset',()=>{
  const f=phraseFixture(),before=structuredClone(f.project);
  assert.deepEqual(f.read(f.project),[]);
  let next=f.write(f.project,{source:'player',value:'Ulf Lundell'});
  assert.deepEqual(next.dealerIdlePolicies,before.dealerIdlePolicies);
  assert.match(studioClipUsage(next,f.inventory,f.dealerId,f.slot,ids[1]).rules.join(' '),/Spelaren säger · innehåller frasen ”Ulf Lundell”/);
  const phrase=f.read(next)[0];
  next=applyStudioIdleEventRule(next,f.inventory,f.dealerId,f.slot,ids[1],'win');
  assert.deepEqual(f.read(next),[phrase]);assert.equal(studioIdleEventRule(next,f.dealerId,ids[1]),'win');
  const priority=next.lines.find(row=>row.dealerId===f.dealerId&&row.eventId===f.slot.eventId).variants.at(-1).priority;
  next=f.write(next,{triggerId:phrase.id,source:'playedDealer',value:'Seger'});
  assert.equal(studioIdleEventRule(next,f.dealerId,ids[1]),'win');
  assert.equal(next.lines.find(row=>row.dealerId===f.dealerId&&row.eventId===f.slot.eventId).variants.at(-1).priority,priority);
});

test('older media families expose saved phrase rules but cannot author new ones through this adapter',()=>{
  const f=fixture('deal.player.left','box0');
  f.project.triggers.push({id:'saved.phrase',label:'Sparad fras',category:'social',path:CHAT_CLIP_SOURCES[1].path,op:'includes',value:'Ulf Lundell'});
  f.project.mediaPolicy=[{familyId:f.family.id,variants:[{videoId:ids[1],priority:42,selection:{rules:false,model:true,random:false},triggerIds:['saved.phrase']}]}];
  assert.deepEqual(studioChatClipConditions(f.project,f.inventory,f.dealerId,f.slot,ids[1]),[{id:'saved.phrase',source:'playedDealer',value:'Ulf Lundell'}]);
  assert.match(studioClipUsage(f.project,f.inventory,f.dealerId,f.slot,ids[1]).rules.join(' '),/Dealern har faktiskt sagt.*Ulf Lundell/);
  assert.throws(()=>applyStudioChatClipCondition(f.project,f.inventory,f.dealerId,f.slot,ids[1],{source:'player',value:'Hej'}),/Äldre mediefamilj/);
});

test('saved phrases do not conceal manual-only selection or allow ambiguous idle aliases',()=>{
  const f=phraseFixture(false),saved=f.write(f.project,{source:'playedDealer',value:'Ulf Lundell'});
  const manual=applyStudioVariantPolicy(saved,f.inventory,f.dealerId,f.slot,f.target,{selection:{rules:false,model:false,random:false}});
  const rules=studioClipUsage(manual,f.inventory,f.dealerId,f.slot,ids[1],f.target).rules.join(' ');
  assert.match(rules,/Dealern har faktiskt sagt/);assert.match(rules,/Endast manuellt prov/);
  const idle=phraseFixture();
  let aliases=idle.write(idle.project,{source:'player',value:'Hej'});
  aliases=addVariant(aliases,idle.dealerId,idle.slot.eventId,'Samma klipp');
  aliases.lines.find(row=>row.dealerId===idle.dealerId&&row.eventId===idle.slot.eventId).variants.at(-1).videoGenerationId=ids[1];
  assert.throws(()=>idle.write(aliases,{source:'player',value:'Annan fras'}),/flera bindningar/);
  assert.match(studioClipUsage(aliases,idle.inventory,idle.dealerId,idle.slot,ids[1]).rules.join(' '),/inte tillgängligt/);
});

// The real Admin kit (components/admin/kit), compiled like the panel.
async function adminKit(require) {
  const {readFileSync}=await import('node:fs'),{runInNewContext}=await import('node:vm'),cache=new Map();
  const load=name=>{
    if(cache.has(name))return cache.get(name).exports;
    const module={exports:{}};cache.set(name,module);
    runInNewContext(require('esbuild').transformSync(readFileSync(new URL(`../../components/admin/kit/${name}.tsx`,import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code,
      {module,exports:module.exports,require:dependency=>dependency==='./kit'?load('kit'):require(dependency)});
    return module.exports;
  };
  return name=>load(name.slice(name.lastIndexOf('/')+1));
}
const nodes=node=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(nodes):[node,...nodes(node.props?.children)];
// The panel's own hook-free parts render in place; kit controls stay elements with their props.
const PANEL_PARTS=new Set(['BehaviourClip','RotationClipRule','DescriptionField']);
const rendered=node=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(rendered)
  :typeof node.type==='function'&&PANEL_PARTS.has(node.type.name)?rendered(node.type(node.props)):[node,...rendered(node.props?.children)];
const text=node=>node==null?'':Array.isArray(node)?node.map(text).join(''):typeof node==='object'?text(node.props?.children):String(node);
const button=(tree,label)=>nodes(tree).find(row=>row.type==='button'&&text(row)===label);
const clipBox=(tree,id)=>nodes(nodes(tree).find(row=>row.type==='label'&&text(row).startsWith(id+' ·'))).find(row=>row.type==='input');

// Native /videos has registered clips without a derived idle family.
function idleBank(dealerId,clips) {
  const project=addDealer(createSeedProject(),dealerId,dealerId.toUpperCase());
  const inventory={families:[],videos:clips.map((take,index)=>({id:`${clips.length>1?'00000000':'11111111'}-0000-4000-8000-${String(index+1).padStart(12,'0')}`,
    dealer:dealerId,label:take.id,fileName:take.id+'.mp4',available:true,integrity:'verified',previewUrl:'/admin-app/api/videos/'+take.id,
    sha256:take.sha256,bytes:take.bytes,classification:{dealerId,eventId:'idle.ready',kind:'idle',role:index?'alternative':'standard',playback:'once',situation:'',label:take.id,notes:'',compositing:{mode:'green-screen',threshold:.2,softness:.1,despill:0}}}))};
  const slot=clipSlots(project,inventory,dealerId).find(row=>row.eventId==='idle.ready');
  return {project:addStudioIdleClip(project,inventory,dealerId,slot,inventory.videos[0].id,1625,true),inventory,dealerId,slot};
}

test('idle presets save ordinary event predicates, survive readback and select only matching own behaviour',()=>{
  for(const rule of IDLE_EVENT_RULES){
    const f=fixture('idle.ready','',false);
    f.inventory.videos.forEach(video=>video.dealer=f.dealerId);
    let next=addStudioIdleClip(f.project,f.inventory,f.dealerId,f.slot,ids[0],1000,true);
    next=addStudioIdleClip(next,f.inventory,f.dealerId,f.slot,ids[1],1000,false);
    const before=structuredClone(next);
    next=applyStudioIdleEventRule(next,f.inventory,f.dealerId,f.slot,ids[1],rule.id);
    assert.equal(studioIdleEventRule(next,f.dealerId,ids[1]),rule.id);
    const saved=JSON.parse(JSON.stringify(next));validateProject(saved);
    const sourceEvent=rule.type==='turn'?{type:'turn',box:3,handIndex:0,legalActions:['hit','stand']}
      :{type:'settle',dealerTotal:rule.id==='dealer-bust'?23:18,dealerBlackjack:false,hands:[{box:3,outcome:['blackjack','push','lose'].includes(rule.id)?rule.id:'win'}]};
    assert.equal(selectRegisteredIdleRule({project:saved,dealerId:f.dealerId,sourceEvent,mode:'rules'},{inventory:f.inventory}).videoId,ids[1]);
    assert.equal(selectRegisteredIdleRule({project:saved,dealerId:f.dealerId,sourceEvent:{type:'speak',line:'win'},mode:'rules'},{inventory:f.inventory}),null);
    assert.deepEqual(saved.lines.filter(row=>row.eventId!=='idle.ready'),before.lines.filter(row=>row.eventId!=='idle.ready'));
    assert.deepEqual(next.dealerIdlePolicies[0].policy.base,before.dealerIdlePolicies[0].policy.base);
    assert.throws(()=>applyStudioIdleEventRule(next,f.inventory,f.dealerId,f.slot,ids[0],rule.id),/beteendeklipp/);
  }
});

test('more than four idle behaviours can have rules without changing the speech limit',()=>{
  const f=fixture('idle.ready','',false);
  let next=addStudioIdleClip(f.project,f.inventory,f.dealerId,f.slot,ids[0],1000,true);
  for(const id of ids.slice(1)){
    next=addStudioIdleClip(next,f.inventory,f.dealerId,f.slot,id,1000,false);
    next=applyStudioIdleEventRule(next,f.inventory,f.dealerId,f.slot,id,'turn');
  }
  assert.equal(next.lines.find(row=>row.dealerId===f.dealerId&&row.eventId==='idle.ready').variants.length,6);
});
function fixture(eventId='transition.shoe',situation='to-shoe',managed=true){
  const project=createSeedProject(),dealerId='astrid',event=project.events.find(row=>row.id===eventId);
  const descriptor=allowedPathDescriptors.find(row=>row.values?.length&&row.operators.includes('eq'));
  project.triggers.push({id:'policy.test.trigger',label:'Testvillkor',category:descriptor.category,path:descriptor.path,op:'eq',value:descriptor.values[0]});
  const family={id:`${dealerId}/${eventId}/${situation||'ready'}`,dealerId,eventId,situation:situation||'ready',playbackType:eventId==='idle.ready'?'idle-pool':'once',standardIds:[ids[0]],variantIds:ids.slice(1)};
  const inventory={videos:ids.map((id,index)=>({id,label:`Klipp ${index+1}`,available:true,integrity:'verified',previewUrl:'/admin-app/api/videos/'+id,
    ...(managed?{familyId:family.id}:{}),classification:{label:`Klipp ${index+1}`,dealerId,eventId,kind:kindForEvent(event),role:index?'alternative':'standard',situation,playback:'once',notes:'',compositing:{mode:'opaque'}}})),families:managed?[family]:[]};
  const slot=clipSlots(project,inventory,dealerId).find(row=>managed?row.family?.id===family.id:row.eventId===eventId&&row.situation===situation);
  return {project,inventory,dealerId,family,slot};
}
test('managed policy edits preserve unrelated families, triggers, priority and original project',()=>{
  const f=fixture(), trigger=f.project.triggers[0].id;
  f.project.mediaPolicy=[{familyId:f.family.id,variants:[{videoId:ids[1],selection:{rules:true,model:false,random:false},priority:37,triggerIds:[trigger]}]},
    {familyId:'astrid/transition.shoe/from-shoe',variants:[{videoId:ids[2],selection:{rules:false,model:true,random:false},priority:81,triggerIds:[]}]}];
  const before=structuredClone(f.project),next=applyStudioVariantPolicy(f.project,f.inventory,f.dealerId,f.slot,ids[1],{selection:{rules:true,model:true,random:false}});
  assert.deepEqual(f.project,before);
  assert.equal(next.mediaPolicy[0].variants[0].priority,37);assert.deepEqual(next.mediaPolicy[0].variants[0].triggerIds,[trigger]);
  assert.deepEqual(next.mediaPolicy[1],before.mediaPolicy[1]);assert.deepEqual(next.lines,before.lines);
});
test('family policy rejects another exact situation, the standard and invalid trigger/priority/type',()=>{
  const f=fixture();
  assert.throws(()=>applyStudioVariantPolicy(f.project,f.inventory,f.dealerId,f.slot,ids[0],{priority:3}),/alternativ/);
  assert.throws(()=>applyStudioVariantPolicy(f.project,f.inventory,f.dealerId,{...f.slot,situation:'from-shoe'},ids[1],{priority:3}),/Kortplats/);
  assert.throws(()=>applyStudioVariantPolicy(f.project,f.inventory,f.dealerId,f.slot,ids[1],{triggerIds:['invented.trigger']}));
  assert.throws(()=>applyStudioVariantPolicy(f.project,f.inventory,f.dealerId,f.slot,ids[1],{priority:101}));
  f.family.playbackType='unknown';assert.throws(()=>studioPolicyContext(f.project,f.inventory,f.dealerId,f.slot),/Mediefamilj/);
});
test('unavailable, archived and different-dealer videos cannot acquire a policy',()=>{
  for(const change of [video=>video.available=false,video=>video.classification.archived=true,video=>video.classification.dealerId='vera',video=>video.classification.kind='unknown']){
    const f=fixture();change(f.inventory.videos[1]);
    assert.throws(()=>applyStudioVariantPolicy(f.project,f.inventory,f.dealerId,f.slot,ids[1],{priority:3}),/tillgängligt alternativ/);
  }
});
test('frequency is no editable policy field, not even in a deal family',()=>{
  for(const f of [fixture(),fixture('deal.player.left','box0')])
    assert.throws(()=>applyStudioVariantPolicy(f.project,f.inventory,f.dealerId,f.slot,ids[1],{frequencyPercent:10}),/Okända policyfält/);
});
test('own idle schema uses supplied measured duration and preserves global policy and other dealer lines',()=>{
  const f=fixture('idle.ready','',false),before=structuredClone(f.project);
  let next=addStudioIdleClip(f.project,f.inventory,f.dealerId,f.slot,ids[0],4321,true);
  next=addStudioIdleClip(next,f.inventory,f.dealerId,f.slot,ids[1],7654,false);
  const policy=next.dealerIdlePolicies[0].policy;
  assert.equal(policy.base[0].durationMs,4321);assert.equal(policy.variants[0].durationMs,7654);
  const automatic={averageEveryMs:27000,jitterMs:4000,cooldownMs:18000,maxPerMinute:2};
  policy.variants[0]={...policy.variants[0],use:'automatic',automatic,description:'Behåll denna notering'};
  next=applyStudioIdlePolicy(next,f.inventory,f.dealerId,f.slot,policy);
  next=addStudioIdleClip(next,f.inventory,f.dealerId,f.slot,ids[2],9876,true);
  assert.deepEqual(next.dealerIdlePolicies[0].policy.variants[0],policy.variants[0]);
  assert.deepEqual(next.idlePolicy,before.idlePolicy);
  assert.deepEqual(next.lines.filter(row=>row.dealerId!=='astrid'),before.lines.filter(row=>row.dealerId!=='astrid'));
  assert.deepEqual(f.project,before);
});
test('idle weights sum to 100 and invalid timing/ownership cannot edit the draft',()=>{
  const f=fixture('idle.ready','',false);
  let next=addStudioIdleClip(f.project,f.inventory,f.dealerId,f.slot,ids[0],2000,true);
  next=addStudioIdleClip(next,f.inventory,f.dealerId,f.slot,ids[1],3000,true);
  const policy=next.dealerIdlePolicies[0].policy,weighted=setStudioBaseWeight(policy,ids[1],43);
  assert.deepEqual(weighted.base.map(row=>row.weight),[57,43]);assert.deepEqual(policy.base.map(row=>row.weight),[99,1]);
  for(const duration of [undefined,199,60001,4042.5])assert.throws(()=>addStudioIdleClip(next,f.inventory,f.dealerId,f.slot,ids[2],duration));
  assert.throws(()=>applyStudioIdlePolicy(next,f.inventory,f.dealerId,f.slot,{...policy,familyId:'vera/idle.ready/ready'}));
  assert.throws(()=>applyStudioIdlePolicy(next,f.inventory,f.dealerId,f.slot,{...policy,base:policy.base.map(row=>({...row,weight:20}))}));
  f.inventory.videos[0].available=false;assert.throws(()=>applyStudioIdlePolicy(next,f.inventory,f.dealerId,f.slot,policy),/schemaklipp/);
});
test('legacy variant policies edit only the exact bound nonstandard clip',()=>{
  const f=fixture('transition.shoe','to-shoe',false);
  f.project=addVariant(f.project,f.dealerId,f.slot.eventId,'Own alternative');
  const line=f.project.lines.find(row=>row.dealerId===f.dealerId&&row.eventId===f.slot.eventId),variant=line.variants.at(-1);
  variant.videoGenerationId=ids[1];variant.priority=38;
  const before=structuredClone(f.project),next=applyStudioVariantPolicy(f.project,f.inventory,f.dealerId,f.slot,variant.id,{triggerIds:[f.project.triggers[0].id],selection:{rules:true,model:false,random:false}});
  assert.equal(next.lines.find(row=>row.dealerId===f.dealerId&&row.eventId===f.slot.eventId).variants.at(-1).priority,38);
  assert.deepEqual(f.project,before);
  assert.throws(()=>applyStudioVariantPolicy(f.project,f.inventory,f.dealerId,f.slot,line.baselineVariantId,{priority:3}),/Standard/);
  assert.throws(()=>applyStudioVariantPolicy(f.project,f.inventory,f.dealerId,{...f.slot,situation:'from-shoe'},variant.id,{priority:3}),/Kortplats/);
});

test('an uploaded Dealer kommer in / går ut clip reads as unbound before and after the project adopts the slot, never as a rule error',()=>{
  const project=createSeedProject(),dealerId='astrid';
  const classification={label:'Entré',dealerId,eventId:'transition.scene',kind:'action',role:'standard',situation:'enter',playback:'once',notes:'',compositing:{mode:'opaque'}};
  const inventory={videos:[{id:ids[0],label:'Entré',available:true,integrity:'verified',previewUrl:'/admin-app/api/videos/'+ids[0],classification}],families:[]};
  const slot=clipSlots(project,inventory,dealerId).find(row=>row.eventId==='transition.scene'&&row.situation==='enter');
  assert.ok(slot,'the catalogue shows the deferred slot before adoption');
  assert.equal(project.lines.some(row=>row.eventId==='transition.scene'),false);
  const before=studioClipUsage(project,inventory,dealerId,slot,ids[0]);
  assert.equal(before.configured,false);assert.match(before.rules[0],/inte kopplad i projektutkastet/);assert.doesNotMatch(before.rules.join(' '),/kunde inte läsas/);
  const adopted=ensureSeedEvent(project,'transition.scene');
  assert.deepEqual(studioClipUsage(adopted,inventory,dealerId,slot,ids[0]).rules,['Vald för prov; inte kopplad i projektutkastet.']);
  const bound=bindClip(adopted,inventory,dealerId,slot,ids[0]),usage=studioClipUsage(bound,inventory,dealerId,slot,ids[0]);
  assert.equal(usage.configured,true);assert.match(usage.rules.join(' '),/Ett tomt fack spärrar varken spel eller publicering/);
});

test('usage describes the selected take, never borrowing another bound take or an approximate situation',()=>{
  const f=fixture(),before=structuredClone(f.project);
  assert.equal(studioClipUsage(f.project,f.inventory,f.dealerId,f.slot,ids[0]).configured,true);
  assert.deepEqual(studioClipUsage(f.project,f.inventory,f.dealerId,f.slot,ids[1]).rules,['Vald för prov; inte kopplad i projektutkastet.']);
  assert.equal(studioClipUsage(f.project,f.inventory,f.dealerId,{...f.slot,situation:'from-shoe'},ids[0]).configured,false);
  assert.equal(studioClipUsage(f.project,f.inventory,'vera',f.slot,ids[0]).configured,false);
  assert.deepEqual(f.project,before);
});

test('usage exposes exact automatic timing, manual status and OpenClaw with its description',()=>{
  const f=fixture('idle.ready','',false);
  let project=addStudioIdleClip(f.project,f.inventory,f.dealerId,f.slot,ids[0],4321,true);
  project=addStudioIdleClip(project,f.inventory,f.dealerId,f.slot,ids[1],7654,false);
  const policy=project.dealerIdlePolicies[0].policy;
  assert.match(studioClipUsage(project,f.inventory,f.dealerId,f.slot,ids[0]).rules[0],/100 % av basurvalet · 4,321 s/);
  assert.match(studioClipUsage(project,f.inventory,f.dealerId,f.slot,ids[1]).rules[0],/Endast manuellt/);
  policy.variants[0].use='automatic';policy.variants[0].automatic={averageEveryMs:27000,jitterMs:4000,cooldownMs:18000,maxPerMinute:2};
  const before=structuredClone(project),usage=studioClipUsage(project,f.inventory,f.dealerId,f.slot,ids[1]);
  assert.equal(usage.configured,true);assert.match(usage.rules.join(' '),/var 27 s, variation ±4 s/);assert.match(usage.rules.join(' '),/paus 18 s; högst 2/);
  assert.deepEqual(project,before);
  policy.variants[0].use='openclaw';policy.variants[0].automatic=null;
  assert.match(studioClipUsage(project,f.inventory,f.dealerId,f.slot,ids[1]).rules[0],/OpenClaw kan föreslå klippet vid chatt, tur eller resultat när/);
  policy.variants[0].description='ler mot spelaren';
  assert.deepEqual(studioClipUsage(project,f.inventory,f.dealerId,f.slot,ids[1]).rules.slice(1),['Beskrivning för OpenClaw: ler mot spelaren']);
  assert.equal(studioClipUsage(project,f.inventory,f.dealerId,f.slot,ids[2]).configured,false);
});

test('usage reports actual predicates and priority even when the default display selection resolves an alternative',()=>{
  const f=fixture('reveal.dealer','dealer-hole',false);
  f.project=addVariant(f.project,f.dealerId,f.slot.eventId,'Egen tagning');
  const line=f.project.lines.find(row=>row.dealerId===f.dealerId&&row.eventId===f.slot.eventId),variant=line.variants.at(-1);
  const trigger=f.project.triggers.find(row=>row.id==='policy.test.trigger');
  variant.videoGenerationId=ids[1];variant.selection={rules:true,model:true,random:false};variant.triggerIds=[trigger.id];variant.priority=38;
  const usage=studioClipUsage(f.project,f.inventory,f.dealerId,f.slot,ids[1],line.baselineVariantId);
  assert.equal(usage.configured,true);assert.match(usage.rules.join(' '),/alla villkor:/);assert.ok(usage.rules.join(' ').includes(String(trigger.value)));
  assert.match(usage.rules.join(' '),/Prioritet 38/);assert.match(usage.rules.join(' '),/inte verifierad/);assert.doesNotMatch(usage.rules.join(' '),/Standard\/reserv/);
  line.variants.find(row=>row.id===line.baselineVariantId).videoGenerationId=ids[1];
  const exact=studioClipUsage(f.project,f.inventory,f.dealerId,f.slot,ids[1],variant.id);
  assert.match(exact.rules.join(' '),/Prioritet 38/);assert.doesNotMatch(exact.rules.join(' '),/Standard\/reserv/);
});

test('saved shoe choices explain publication and the standard-only pose sequence',()=>{
  for(const situation of ['to-shoe','from-shoe']){
    const f=fixture('transition.shoe',situation,false);
    const line=f.project.lines.find(row=>row.dealerId===f.dealerId&&row.eventId===f.slot.eventId);
    line.variants[0].videoGenerationId=ids[0];
    const usage=studioClipUsage(f.project,f.inventory,f.dealerId,f.slot,ids[0]);
    assert.equal(usage.configured,true);
    assert.match(usage.rules.join(' '),/publicerade standardklippet.*känd poskedja/);
    assert.match(usage.rules.join(' '),/alternativ väljs inte automatiskt/);
    assert.equal(studioClipUsage(f.project,f.inventory,f.dealerId,f.slot,ids[1]).configured,false);
  }
});

test('idle usage flags non-event predicates as disconnected instead of claiming a working trigger',()=>{
  const f=fixture('idle.ready','',false);
  let project=addStudioIdleClip(f.project,f.inventory,f.dealerId,f.slot,ids[0],2000,true);
  project=addStudioIdleClip(project,f.inventory,f.dealerId,f.slot,ids[1],3000,false);
  project.dealerIdlePolicies[0].policy.variants[0].use='rules';
  project=addVariant(project,f.dealerId,f.slot.eventId,'Reaktion');
  const line=project.lines.find(row=>row.dealerId===f.dealerId&&row.eventId===f.slot.eventId),variant=line.variants.at(-1);
  variant.videoGenerationId=ids[1];variant.selection={rules:true,model:false,random:false};
  project.triggers.push({id:'local.state',label:'Vilseledande namn',category:'test',path:'session.count',op:'gte',value:7});variant.triggerIds=['local.state'];
  const usage=studioClipUsage(project,f.inventory,f.dealerId,f.slot,ids[1]);
  assert.match(usage.rules.join(' '),/session.count minst 7/);assert.match(usage.rules.join(' '),/inte ansluten/);assert.doesNotMatch(usage.rules.join(' '),/Vilseledande namn/);
});

test('switching a custom idle rule off and on preserves its predicates, selection and priority',()=>{
  const f=fixture('idle.ready','',false);
  let project=addStudioIdleClip(f.project,f.inventory,f.dealerId,f.slot,ids[0],1000,true);
  project=addStudioIdleClip(project,f.inventory,f.dealerId,f.slot,ids[1],1000,false);
  project=applyStudioIdleVariantPolicy(project,f.inventory,f.dealerId,f.slot,ids[1],{use:'rules'});
  const variant=project.lines.find(row=>row.dealerId===f.dealerId&&row.eventId==='idle.ready').variants.at(-1);
  variant.triggerIds=['policy.test.trigger'];variant.priority=37;variant.selection.model=true;
  const before=structuredClone(project.lines);
  for(const use of ['manual','automatic','openclaw']){
    const policy=project.dealerIdlePolicies[0].policy;policy.variants[0].use=use;
    policy.variants[0].automatic=use==='automatic'?{averageEveryMs:20000,jitterMs:0,cooldownMs:10000,maxPerMinute:2}:null;
    project=applyStudioIdleVariantPolicy(project,f.inventory,f.dealerId,f.slot,ids[1],{use:'rules',automatic:null});
    assert.deepEqual(project.lines,before);assert.equal(studioIdleEventRule(project,f.dealerId,ids[1]),'');
  }
});

test('specific settlement presets win over generic ones and equal candidates share selection',()=>{
  const f=fixture('idle.ready','',false);f.inventory.videos.forEach(video=>video.dealer=f.dealerId);
  let project=addStudioIdleClip(f.project,f.inventory,f.dealerId,f.slot,ids[0],1000,true);
  for(const [id,rule] of [[ids[1],'settle'],[ids[2],'win'],[ids[3],'win']]){
    project=addStudioIdleClip(project,f.inventory,f.dealerId,f.slot,id,1000,false);
    project=applyStudioIdleEventRule(project,f.inventory,f.dealerId,f.slot,id,rule);
  }
  const sourceEvent={type:'settle',dealerTotal:18,dealerBlackjack:false,hands:[{box:3,outcome:'win'}]};
  const selected=new Set(Array.from({length:20},(_,i)=>selectRegisteredIdleRule({project,dealerId:f.dealerId,sourceEvent,mode:'rules',requestId:'round-'+i},{inventory:f.inventory}).videoId));
  assert.deepEqual(selected,new Set([ids[2],ids[3]]));
});
