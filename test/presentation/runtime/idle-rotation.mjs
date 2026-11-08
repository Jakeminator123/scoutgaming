import test from 'node:test';
import assert from 'node:assert/strict';
import {IDLE_ROTATION_DEALERS,idleRotationSource,prepareIdleRotation,savedIdleRotationSelection,validateIdleRotationSource} from '../../../apps/admin/lib/idle-rotation-sources.mjs';
import {CHAT_TAKEOVER_READY_MS,chatTakeover,createLiveIdleController} from '../../../packages/presentation/runtime/live-idle.mjs';
import {validateIdlePolicy, createIdlePreviewPlan, IdlePolicyError} from '../../../packages/presentation/runtime/idle-policy.mjs';
import {HEAD_GAP,RECENT_WEIGHT,chooseRotationClip,createIdleOffers,rememberIdleClip} from '../../../packages/presentation/runtime/idle-rotation.mjs';
import {addDealer,createSeedProject,defaultPresentationLane} from '../../../packages/presentation/contracts/studio-model.mjs';
import {captureFrozenPresentation} from '../../../packages/presentation/server/frozen-presentation-capture.mjs';
import {encodePresentationPackage,decodePresentationPackage} from '../../../packages/presentation/server/presentation-package.mjs';
import {assertFrozenMediaPreconditions} from '../../../packages/presentation/server/frozen-dealer-idle.mjs';

const KEVIN_REF='de31659c13ab495e80779c1acbf4efd446b4e565';
const prefix={dragan:'11111111'};
// Registered originals with the source's exact bytes, as the native /videos inventory reports them.
function registered(dealerId) {
  const source=idleRotationSource(dealerId),familyId=`${dealerId}/idle.ready/ready`;
  const videos=source.clips.map((take,index)=>({id:`${prefix[dealerId]}-0000-4000-8000-${String(index+1).padStart(12,'0')}`,
    dealer:dealerId,familyId,available:true,verdict:'unrated',sha256:take.sha256,bytes:take.bytes,
    role:index?'variant':'standard',classification:{dealerId,kind:'idle',eventId:'idle.ready',playback:'once'}}));
  const inventory={videos,families:[{id:familyId,dealerId,playbackType:'idle-pool',standardIds:[videos[0].id],variantIds:videos.slice(1).map(row=>row.id)}]};
  return {source,familyId,inventory,base:{schemaVersion:1,familyId,base:[{videoId:videos[0].id,weight:100,durationMs:1625}],variants:[]}};
}
function fixture(dealerId='dragan',selection=null) {
  const f=registered(dealerId),prepared=prepareIdleRotation(f.base,f.inventory,{selection}),policy=prepared.policy;
  assert.ok(policy,prepared.error);
  const controller=createLiveIdleController({policy,inventory:f.inventory,dealerId,seed:42,now:()=>0,initialScene:{active:true}});
  const row=clip=>policy.rotation.clips.find(item=>item.videoId===clip.videoId);
  const finish=()=>{const clip=controller.snapshot().clip;assert.ok(clip);controller.presented(clip.playId);return controller.completed(clip.playId);};
  return {...f,prepared,policy,controller,row,finish};
}

test('the dealer source is frozen to Kevin\'s exact ref: Dragan with his H3 and clasped-hand takes',()=>{
  assert.deepEqual(IDLE_ROTATION_DEALERS,['dragan']);
  const dragan=idleRotationSource('dragan');
  for(const source of [dragan]) {
    assert.equal(source.ref,KEVIN_REF);assert.equal(source.baseline,'andas');assert.equal(source.clips[0].id,'andas');
    assert.ok(source.clips.every(take=>take.frames===39&&take.fps===24&&take.durationMs===1625&&take.path.startsWith('kevin/croupier-scoutgg/public/media/dealers/')));
    assert.equal(validateIdleRotationSource(structuredClone(source)).dealerId,source.dealerId);
  }
  assert.equal(dragan.clips.length,16);assert.equal(dragan.sourceDealerId,'dragge');
  const evolution=dragan.clips.filter(take=>take.phase!=='any');
  assert.deepEqual(evolution.map(take=>take.id),['knappin5101','knappin5102','knappandas5102','knappaxlar5102','knapput5101','knapput5102','plattaxlar5101','lutfram5101']);
  assert.deepEqual(dragan.clips.filter(take=>take.head).map(take=>take.id),['blickhoger']);
  assert.equal(new Set(dragan.clips.map(take=>take.sha256)).size,16,'every take is its own original');
  dragan.clips.pop();assert.equal(idleRotationSource('dragan').clips.length,16,'callers get a copy');
  assert.equal(idleRotationSource('astrid'),null);
  for(const patch of [s=>s.clips[3].sha256=s.clips[2].sha256,s=>s.clips[3].extra=1,s=>s.clips[3].durationMs=1600,s=>s.baseline='andasb',
    s=>s.ref='de31659c',s=>s.dealerId='mei',s=>s.clips[3].path=s.clips[3].path.replace('.mp4','x.mp4'),
    s=>s.clips=s.clips.filter(take=>take.from!=='clasped'||take.to!=='rest'),s=>s.clips[0].head=true]) {
    const source=idleRotationSource('dragan');patch(source);assert.throws(()=>validateIdleRotationSource(source),/Ogiltig vilokälla/);
  }
});

test('binding reuses registered identities; wrong bytes, wrong owner, rejected, deleted or ambiguous originals are named and block it',()=>{
  for(const dealerId of IDLE_ROTATION_DEALERS) {
    const f=fixture(dealerId),total=f.source.clips.length;
    assert.equal(f.policy.rotation.clips.length,total);assert.equal(f.policy.variants.length,total-1);
    assert.equal(f.prepared.matched,total);assert.equal(f.prepared.selected,total);assert.equal(f.prepared.error,null);
    assert.deepEqual(f.policy.rotation.clips.map(row=>row.videoId),f.inventory.videos.map(row=>row.id));
    assert.deepEqual(f.prepared.clips.map(row=>row.status),Array(total).fill('registered'));
    for(const patch of [v=>v.bytes++,v=>v.sha256='f'.repeat(64),v=>v.available=false,v=>v.verdict='no',v=>v.dealer='astrid',
      v=>v.classification.dealerId='astrid',v=>v.classification.playback='loop',v=>v.classification.eventId='speak.other',v=>v.deletion={state:'pending'}]) {
      const inventory=structuredClone(f.inventory);patch(inventory.videos[5]);
      const result=prepareIdleRotation(f.base,inventory);
      assert.equal(result.policy,null);assert.equal(result.clips[5].status,'missing');assert.equal(result.matched,total-1);
      assert.match(result.error,new RegExp(`Originalet ${f.source.clips[5].id} saknas`));
    }
    const duplicate=structuredClone(f.inventory);duplicate.videos.push({...duplicate.videos[5],id:'22222222-0000-4000-8000-000000000001'});
    const ambiguous=prepareIdleRotation(f.base,duplicate);
    assert.equal(ambiguous.policy,null);assert.equal(ambiguous.clips[5].status,'ambiguous');assert.match(ambiguous.error,/Flera original matchar/);
    const otherBase=structuredClone(f.base);otherBase.base[0].videoId=f.inventory.videos[3].id;
    assert.match(prepareIdleRotation(otherBase,f.inventory).error,/Välj andas som basklipp/);
  }
  // The dealer's own bytes: Dragan's originals registered under another dealer never bind Dragan's sequence.
  const dragan=registered('dragan');
  const crossed=videos=>videos.map(video=>({...structuredClone(video),dealer:'jakob-2',familyId:'jakob-2/idle.ready/ready',classification:{...video.classification,dealerId:'jakob-2'}}));
  const foreign=prepareIdleRotation(dragan.base,{videos:[dragan.inventory.videos[0],...crossed(dragan.inventory.videos.slice(1))]});
  assert.equal(foreign.matched,1);assert.equal(foreign.policy,null);assert.match(foreign.error,/15 valda original saknas/);
  assert.equal(prepareIdleRotation(dragan.base,{videos:crossed(dragan.inventory.videos)}).clips[0].status,'missing');
  assert.equal(prepareIdleRotation({...dragan.base,familyId:'astrid/idle.ready/ready'},dragan.inventory),null);
});

test('Admin binds a subset: the baseline always stays and clasped hands need both an entry and an exit to rest',()=>{
  const f=registered('dragan'),subset=['andas','knappin5101','knapput5101','plattaxlar5101'];
  const chosen=prepareIdleRotation(f.base,f.inventory,{selection:[...subset].reverse()});
  assert.equal(chosen.error,null);assert.equal(chosen.selected,4);
  assert.deepEqual(chosen.policy.rotation.clips.map(row=>f.inventory.videos.find(video=>video.id===row.videoId).sha256),
    subset.map(id=>f.source.clips.find(take=>take.id===id).sha256),'source order, exact bytes');
  assert.equal(chosen.policy.variants.length,3);assert.ok(chosen.policy.variants.every(row=>row.description===undefined),'take IDs are not semantic descriptions');
  assert.deepEqual(savedIdleRotationSelection(chosen,chosen.policy),{ids:subset,outside:0});
  const calm=prepareIdleRotation(f.base,f.inventory,{selection:['andas','djupandetag','fingrar']});
  assert.equal(calm.policy.rotation.clips.length,3);
  for(const [dealerId,selection] of [['dragan',['andas','knappin5101','knappandas5102']],['dragan',['andas','knappandas5102','knapput5101']],
    ['dragan',idleRotationSource('dragan').clips.filter(take=>!take.id.startsWith('knapput')).map(take=>take.id)]]) {
    const g=registered(dealerId),result=prepareIdleRotation(g.base,g.inventory,{selection});
    assert.equal(result.policy,null);assert.match(result.error,/Knäppta händer kräver minst ett klipp in i posen och ett tillbaka till vila/);
  }
  assert.match(prepareIdleRotation(f.base,f.inventory,{selection:['djupandetag']}).error,/Basklippet andas ingår alltid/);
  for(const selection of [['andas','andasb'],'andas',[1],5,{}])assert.match(prepareIdleRotation(f.base,f.inventory,{selection}).error,/inte finns i dealerns vilokälla/);
  // Missing media blocks only while it is selected; deselecting it is an explicit choice.
  const gap=structuredClone(f.inventory);gap.videos=gap.videos.filter(video=>video.sha256!==f.source.clips.find(take=>take.id==='knappaxlar5102').sha256);
  assert.match(prepareIdleRotation(f.base,gap).error,/Originalet knappaxlar5102 saknas/);
  const without=prepareIdleRotation(f.base,gap,{selection:f.source.clips.map(take=>take.id).filter(id=>id!=='knappaxlar5102')});
  assert.equal(without.error,null);assert.equal(without.policy.rotation.clips.length,15);
  // A saved sequence from an older selection reports the clips outside this source.
  const older=structuredClone(chosen.policy);older.variants.push({videoId:'33333333-0000-4000-8000-000000000001',durationMs:1625,use:'rotation',automatic:null,description:'andasb'});
  older.rotation.clips.push({videoId:'33333333-0000-4000-8000-000000000001',phase:'any',from:'rest',to:'rest',weight:20,head:false,calm:true});
  assert.deepEqual(savedIdleRotationSelection(chosen,validateIdlePolicy(older)),{ids:subset,outside:1});
});

test('long sessions cover every clip of each dealer across both phases, join exact poses and space head motion',()=>{
  for(const dealerId of IDLE_ROTATION_DEALERS) {
    const f=fixture(dealerId),seen=new Set();let pose='rest',sinceHead=Infinity;
    for(let i=0;i<4000;i++) {
      const phase=i<2000?'bets':'decide';f.controller.updateScene({phase});
      const clip=f.controller.snapshot().clip,row=f.row(clip);seen.add(row.videoId);
      assert.equal(row.from,pose);if(row.head)assert.ok(sinceHead>=4);
      if(i>2002) {assert.equal(row.to,'rest');assert.ok(row.calm);assert.notEqual(row.phase,'bets');}
      pose=row.to;sinceHead=row.head?0:sinceHead+1;f.finish();
    }
    assert.equal(seen.size,f.source.clips.length,dealerId);
  }
});

test('speech and changed game phase finish the current clasped take, play its exit, then prove standard idle',()=>{
  for(const dealerId of IDLE_ROTATION_DEALERS)for(const patch of [{speechReady:true},{phase:'decide'}]) {
    const f=fixture(dealerId),c=f.controller;
    for(let i=0;f.row(c.snapshot().clip).to!=='clasped'&&i<200;i++)f.finish();
    const entry=c.snapshot().clip;assert.equal(f.row(entry).to,'clasped');c.presented(entry.playId);
    assert.equal(c.updateScene(patch).clip.playId,entry.playId);assert.equal(c.snapshot().idleReady,false);
    const exit=c.completed(entry.playId).clip;assert.equal(f.row(exit).from,'clasped');assert.equal(f.row(exit).to,'rest');
    c.presented(exit.playId);assert.equal(c.snapshot().idleReady,false);
    const next=c.completed(exit.playId).clip;assert.equal(f.row(next).from,'rest');
    if(patch.speechReady){assert.equal(next.standardBase,true);assert.equal(c.snapshot().idleReady,false);c.presented(next.playId);assert.equal(c.snapshot().idleReady,true);}
  }
});

test('interruptions resume the same presented frame; stale completion cannot advance the pose',()=>{
  const f=fixture(),c=f.controller;
  for(let i=0;f.row(c.snapshot().clip).to!=='clasped'&&i<200;i++)f.finish();
  const clip=c.snapshot().clip;c.presented(clip.playId);c.progress(clip.playId,.625);
  assert.equal(c.updateScene({actionBusy:true}).clip,null);
  c.completed(clip.playId);
  const resumed=c.updateScene({actionBusy:false}).clip;
  assert.equal(resumed.videoId,clip.videoId);assert.equal(resumed.startOffset,.625);assert.notEqual(resumed.playId,clip.playId);
  c.completed(clip.playId);assert.equal(c.snapshot().clip.playId,resumed.playId);
  c.presented(resumed.playId);assert.equal(f.row(c.completed(resumed.playId).clip).from,'clasped');
});

// Kevin's landing (K app.js:138-148, :419-431): a rest clip a deal or a line blocked plays on to its last frame, so the
// sequence goes on from that frame's pose instead of resuming the clip from where the block found it.
test('a blocked clip that landed continues the sequence from its end pose; the snapshot names that pose',()=>{
  const f=fixture(),c=f.controller;
  for(let i=0;!(f.row(c.snapshot().clip).from==='rest'&&f.row(c.snapshot().clip).to==='rest'&&!c.snapshot().clip.standardBase)&&i<200;i++)f.finish();
  const clip=c.snapshot().clip;assert.equal(clip.to,'rest');c.presented(clip.playId);c.progress(clip.playId,.4);
  assert.equal(c.updateScene({actionBusy:true}).clip,null);
  c.landed(clip.playId+1);c.landed(clip.playId);
  const next=c.updateScene({actionBusy:false}).clip;
  assert.notEqual(next.playId,clip.playId);assert.equal(next.startOffset,0,'never resumed at the old offset');
  assert.notEqual(next.videoId,clip.videoId,'the landed clip is in the variation memory: never twice in a row');
  assert.equal(f.row(next).from,'rest');
  for(let i=0;f.row(c.snapshot().clip).to!=='clasped'&&i<200;i++)f.finish();
  assert.equal(c.snapshot().clip.to,'clasped','a clip that ends clasped is named so: the renderer cuts it as before');
});

// Production 6 Nov 2026: a shared room's stale answer on an idle clip (local-presentation.mjs STALE_IDLE_RETRY_MS).
test('a skipped clip at rest gives way to the primary clip without being marked failed; away from rest it stays',()=>{
  const f=fixture(),c=f.controller;
  let clip=c.snapshot().clip;
  for(let i=0;i<200&&(clip.standardBase||f.row(clip).from!=='rest');i++)clip=f.finish().clip;
  assert.equal(f.row(clip).from,'rest');assert.equal(clip.standardBase,false);
  const next=c.skipped(clip.playId).clip;assert.equal(next.standardBase,true);assert.notEqual(next.playId,clip.playId);
  let again=false;
  for(let i=0;i<400&&!again;i++)again=f.finish().clip.videoId===clip.videoId;
  assert.ok(again,'the skipped clip is chosen again later');
  let away=c.snapshot().clip;
  for(let i=0;i<400&&f.row(away).from==='rest';i++)away=f.finish().clip;
  assert.notEqual(f.row(away).from,'rest');
  assert.equal(c.skipped(away.playId).clip.playId,away.playId,'away from rest the clip is the only way back');
  c.presented(away.playId);assert.equal(c.skipped(away.playId).clip.playId,away.playId,'a shown clip stays');
});

test('missing exits forbid entry; a partial failure holds its pose until a verified return',()=>{
  const f=fixture();const withoutExits=f.policy.rotation.clips.filter(row=>row.from!=='clasped'||row.to!=='rest');
  for(let i=0;i<100;i++)assert.equal(chooseRotationClip(withoutExits,{primaryId:f.base.base[0].videoId,random:()=>i/100}).to,'rest');
  const c=f.controller;f.finish();const clip=c.snapshot().clip;c.presented(clip.playId);c.failed(clip.playId);
  assert.equal(c.snapshot().state,'unavailable');assert.equal(c.updateScene({actionBusy:true}).clip,null);assert.equal(c.updateScene({actionBusy:false}).clip,null);
  c.resetPose();assert.ok(c.snapshot().clip.standardBase);assert.equal(c.snapshot().idleReady,false);
  const missing=createLiveIdleController({policy:f.policy,inventory:{videos:[],families:[]},dealerId:'dragan',initialScene:{active:true}});
  assert.equal(missing.snapshot().state,'unavailable');
});

test('validation rejects inconsistent graphs and the preview uses intact matching clip boundaries',()=>{
  for(const dealerId of IDLE_ROTATION_DEALERS) {
    const f=fixture(dealerId);
    for(const patch of [p=>p.rotation.clips.pop(),p=>p.rotation.clips[0].to='clasped',p=>p.variants[0].use='manual',
      p=>p.rotation.clips.find(r=>r.from==='clasped').phase='decide',p=>p.rotation.clips.push(p.rotation.clips[0])]) {
      const p=structuredClone(f.policy);patch(p);assert.throws(()=>validateIdlePolicy(p),IdlePolicyError);
    }
    for(const phase of ['bets','decide'])for(let seed=0;seed<50;seed++) {
      const plan=createIdlePreviewPlan(f.policy,{phase,seed});let pose='rest';
      for(const clip of plan){const row=f.row(clip);assert.equal(row.from,pose);pose=row.to;assert.equal(clip.endMs-clip.startMs,1625);}
      assert.equal(pose,'rest');
    }
  }
});

test('publishing freezes exactly the bound original identities and pose policy, and rejects changed media revisions',()=>{
  for(const selection of [null,['andas','knappin5101','knapput5101','plattaxlar5101']]) {
    const f=fixture('dragan',selection),project=addDealer(createSeedProject(),'dragan','Dragan'),count=f.policy.rotation.clips.length;
    assert.equal(count,selection?4:16);
    const line=project.lines.find(row=>row.dealerId==='dragan'&&row.eventId==='idle.ready');
    line.variants.find(row=>row.id===line.baselineVariantId).videoGenerationId=f.policy.base[0].videoId;
    project.dealerIdlePolicies=[{dealerId:'dragan',policy:f.policy}];project.lanes=[defaultPresentationLane('dragan')];
    const lane=project.lanes[0];lane.dealers=['dragan'];lane.layers.dealer={enabled:true,default:'dragan',allowed:['dragan']};
    const mediaRows=f.inventory.videos.map((video,index)=>{
      Object.assign(video.classification,{role:index?'alternative':'standard',situation:'',label:f.source.clips[index].id,notes:''});
      return {id:video.id,sha256:video.sha256,size:video.bytes,contentType:'video/mp4',revision:'verified-'+index,
        pathname:`croupier/media/dealers/dragan/review/uploads/${video.id}/${video.sha256}.mp4`,classification:video.classification};
    });
    const capture=captureFrozenPresentation({snapshot:{projectDocument:{kind:'project',revision:project.revision,value:project},
      administrationDocument:{kind:'administration',revision:'admin-fixture',value:{rooms:[]}},mediaRows},inventory:f.inventory,selectedLaneIds:[lane.id]});
    const frozen=decodePresentationPackage(encodePresentationPackage(capture.presentation));
    assert.deepEqual(frozen.playback.dealerIdlePolicies,[{dealerId:'dragan',policy:f.policy}]);
    assert.deepEqual(capture.mediaPreconditions.map(row=>row.id).sort(),f.policy.rotation.clips.map(row=>row.videoId).sort());
    const bound=mediaRows.findIndex(row=>row.id===f.policy.rotation.clips.at(-1).videoId);
    mediaRows[bound].revision='replaced';assert.throws(()=>assertFrozenMediaPreconditions(capture.mediaPreconditions,mediaRows));
  }
});

// OpenClaw or a game rule may propose one rest clip of the sequence; it plays once, then the sequence continues.
function proposing(selection=null) {
  const f=registered('dragan'),policy=structuredClone(prepareIdleRotation(f.base,f.inventory,{selection}).policy);
  const id=name=>f.inventory.videos.find(video=>video.sha256===f.source.clips.find(take=>take.id===name).sha256).id;
  for(const [name,use] of [['djupandetag','openclaw'],['fingrar','rules'],['blickhoger','openclaw']])policy.variants.find(row=>row.videoId===id(name)).use=use;
  let clock=0;
  const c=createLiveIdleController({policy:validateIdlePolicy(policy),inventory:f.inventory,dealerId:'dragan',seed:42,now:()=>clock,initialScene:{active:true}});
  const finish=()=>{const clip=c.snapshot().clip;c.presented(clip.playId);return c.completed(clip.playId).clip;};
  // The current clip ends at rest, so a proposal can follow it.
  const atRest=()=>{for(let i=0;policy.rotation.clips.find(row=>row.videoId===c.snapshot().clip.videoId).to!=='rest'&&i<300;i++)finish();};
  return {f,policy,id,c,finish,atRest,tick:ms=>{clock+=ms;return clock;},at:()=>clock};
}

test('a proposed rest clip plays once at the next boundary at rest, then the sequence resumes',()=>{
  for(const use of ['openclaw','rules']) {
    const p=proposing(),target=p.id(use==='openclaw'?'djupandetag':'fingrar');
    assert.equal(p.c.snapshot().clip.standardBase,true);
    assert.equal(p.c.offerVariant({videoId:target,requestId:`${use}-1`,expiresAt:p.at()+30000},{use}),true);
    const played=p.finish();
    assert.deepEqual([played.videoId,played.reason,played.requestId,played.kind],[target,use,`${use}-1`,'variant']);
    p.tick(1625);const next=p.finish();
    assert.equal(next.reason,'pose-rotation');assert.equal(next.requestId,undefined);
    for(let i=0;i<300;i++){p.tick(1625);assert.equal(p.finish().reason,'pose-rotation');}
  }
});

test('proposals keep the use, pose, phase, TTL and one start per minute; stale ones give way to the sequence',()=>{
  const p=proposing(),openclaw=p.id('djupandetag'),rules=p.id('fingrar'),head=p.id('blickhoger'),plain=p.id('vikt6103');
  const offer=(videoId,requestId,ttl=10000,use)=>p.c.offerVariant({videoId,requestId,expiresAt:p.at()+ttl},use?{use}:undefined);
  assert.equal(offer(rules,'wrong-use'),false,'a rules clip is not OpenClaw\'s');
  assert.equal(offer(openclaw,'wrong-use-2',10000,'rules'),false);
  assert.equal(offer(plain,'sequence-only'),false,'a clip left to the sequence is never proposed');
  assert.equal(offer(openclaw,'manual',10000,'manual'),false);
  assert.equal(offer(openclaw,'too-long',30001),false);assert.equal(offer(openclaw,'expired',0),false);
  assert.equal(p.c.offerVariant({videoId:openclaw,requestId:'extra',expiresAt:p.at()+1000,note:1}),false);
  p.c.updateScene({phase:'decide'});assert.equal(offer(head,'restless'),false,'only calm clips while the player decides');
  p.c.updateScene({phase:'bets'});
  // One proposal waits at a time; a request id is used once.
  assert.equal(offer(openclaw,'first'),true);assert.equal(offer(head,'second'),false);
  p.c.clearOffers();assert.equal(offer(openclaw,'first'),false,'a used request id stays used');
  // Expired before the boundary: the sequence goes on.
  p.atRest();assert.equal(offer(openclaw,'short',1000),true);p.tick(2000);
  assert.equal(p.finish().reason,'pose-rotation');
  // Played once; another proposal within a minute of its start is refused, after a minute accepted.
  p.tick(10);p.atRest();assert.equal(offer(head,'now'),true);const played=p.finish();
  assert.equal(played.reason,'openclaw');assert.equal(played.videoId,head);
  assert.equal(offer(openclaw,'queued'),false,'a proposal waiting to start blocks the next');
  p.c.presented(played.playId);p.tick(30000);assert.equal(offer(openclaw,'too-soon'),false);
  p.tick(30001);assert.equal(offer(openclaw,'next-minute'),true);
  // Speech, a block or a changed scene drops a waiting proposal.
  p.atRest();p.c.updateScene({revision:'1'});assert.equal(p.finish().reason,'pose-rotation');
  p.atRest();assert.equal(offer(openclaw,'speech'),true);p.c.updateScene({speechReady:true});assert.equal(offer(openclaw,'during-speech'),false);
  assert.equal(p.finish().reason,'pose-rotation');
});

test('a proposal waits for the sequence to return to rest; only rest clips may carry a proposer',()=>{
  const p=proposing(),target=p.id('djupandetag');
  for(let i=0;p.c.snapshot().clip&&p.policy.rotation.clips.find(row=>row.videoId===p.c.snapshot().clip.videoId).to!=='clasped'&&i<300;i++){p.tick(100);p.finish();}
  const row=videoId=>p.policy.rotation.clips.find(item=>item.videoId===videoId);
  assert.equal(row(p.c.snapshot().clip.videoId).to,'clasped');
  assert.equal(p.c.offerVariant({videoId:target,requestId:'wait',expiresAt:p.at()+30000}),true);
  let seen=null;
  for(let i=0;i<40&&!seen;i++){p.tick(100);const next=p.finish();if(next.reason==='openclaw')seen=next;else assert.equal(row(next.videoId).from===row(next.videoId).to||row(next.videoId).to==='rest'||row(next.videoId).from==='rest',true);}
  assert.ok(seen,'played after the exit to rest');assert.equal(seen.videoId,target);
  const bad=structuredClone(p.policy);bad.variants.find(item=>row(item.videoId).to==='clasped').use='openclaw';
  assert.throws(()=>validateIdlePolicy(bad),IdlePolicyError);
  const exit=structuredClone(p.policy);exit.variants.find(item=>row(item.videoId).from==='clasped'&&row(item.videoId).to==='rest').use='rules';
  assert.throws(()=>validateIdlePolicy(exit),IdlePolicyError);
});

test('a proposal keeps the sequence spacing: no head movement within four clips, never the clip just played',()=>{
  const p=proposing(),head=p.id('blickhoger'),openclaw=p.id('djupandetag'),rules=p.id('fingrar');
  const row=videoId=>p.policy.rotation.clips.find(item=>item.videoId===videoId);
  let req=0;const offer=(videoId,use)=>p.c.offerVariant({videoId,requestId:`spacing-${++req}`,expiresAt:p.at()+30000},use?{use}:undefined);
  // Play the sequence until a head movement has just ended.
  let i=0;for(;i<500;i++){const done=row(p.c.snapshot().clip.videoId);p.tick(100);p.finish();if(done.head)break;}
  assert.ok(i<500,'the sequence plays a head movement');
  for(let since=0;since<4;since++){
    assert.equal(offer(head),false,`a head movement ${since} clips after the last one is refused`);
    p.tick(100);p.finish();
  }
  assert.equal(offer(head),true,'after four clips a head movement may be proposed');
  // The accepted proposal plays; the same clip may not be proposed straight after it.
  p.atRest();const played=p.finish();assert.equal(played.videoId,head);
  p.c.presented(played.playId);p.tick(100);
  const after=p.c.completed(played.playId).clip;assert.notEqual(after.videoId,head);
  p.tick(60001);
  assert.equal(offer(head),false,'the clip just played is not proposed again');
  // Never the clip just played, whoever played it.
  const proposer=videoId=>videoId===openclaw?'openclaw':videoId===rules?'rules':null;
  for(let n=0;n<500;n++){const done=p.c.snapshot().clip.videoId;p.tick(100);p.finish();if(proposer(done)&&row(done).to==='rest'){
    assert.equal(offer(done,proposer(done)),false,'a proposal repeating the last clip is refused');
    const other=done===openclaw?rules:openclaw;assert.equal(offer(other,proposer(other)),true);return;}}
  assert.fail('the sequence plays a proposable clip');
});

test('used request ids are forgotten after 30 s, so the guard never fills up for good',()=>{
  const offers=createIdleOffers(),read=(requestId,at)=>offers.read({videoId:'v',requestId,expiresAt:at+30000},'openclaw',at);
  for(let i=0;i<512;i++)assert.ok(read(`r${i}`,0));
  assert.equal(read('overflow',0),null,'at most 512 ids within 30 s');
  assert.equal(read('r7',30000),null,'an id is still used 30 s later');
  assert.ok(read('fresh',30001),'older ids are cleared, so a fresh one is accepted');
  assert.equal(read('fresh',30002),null,'and that id is now used');
});

test('chat offers: own 15 s spacing between chat clips instead of the per-minute limit; the same clip waits 30 s',()=>{
  const offers=createIdleOffers();
  const read=(videoId,requestId,at,chat)=>offers.read({videoId,requestId,expiresAt:at+30000},'openclaw',at,chat);
  assert.ok(offers.hold(read('a','c1',0,true),0));offers.started(0,offers.take(0));
  assert.equal(offers.hold(read('b','c2',5000,true),5000),false,'a chat clip 5 s after the last one waits');
  assert.equal(offers.hold(read('b','e1',20000,false),20000),false,'a turn or result proposal still waits a minute');
  assert.ok(offers.hold(read('b','c3',20000,true),20000),'a chat clip 20 s after the last one plays');offers.started(20000,offers.take(20000));
  assert.equal(offers.hold(read('b','c4',40000,true),40000),false,'the same clip within 30 s waits');
  assert.ok(offers.hold(read('a','c5',40000,true),40000));
  assert.equal(offers.read({videoId:'a',requestId:'r1',expiresAt:1000},'rules',0,true),null,'only OpenClaw answers chat');
});

test('a rotation idle plays a second chat clip 20 s after the first, not 5 s after',()=>{
  const p=proposing(),openclaw=p.id('djupandetag'),second=p.id('fingrar');
  const policy=structuredClone(p.policy);policy.variants.find(row=>row.videoId===second).use='openclaw';
  p.c.updatePolicy(validateIdlePolicy(policy),p.f.inventory);
  let req=0;const chat=(videoId,use)=>p.c.offerVariant({videoId,requestId:`chat-${++req}`,expiresAt:p.at()+30000},use?{use}:{chat:true});
  p.atRest();assert.equal(chat(openclaw),true);
  const played=p.finish();assert.deepEqual([played.videoId,played.reason],[openclaw,'openclaw']);p.c.presented(played.playId);
  p.tick(5000);assert.equal(chat(second),false,'5 s after the first chat clip');
  p.tick(15000);assert.equal(chat(second,'openclaw'),false,'a turn or result proposal still waits a minute');
  assert.equal(chat(second),true,'20 s after the first chat clip');
  const next=p.finish();assert.deepEqual([next.videoId,next.reason],[second,'openclaw']);
});

// The renderer prepares the next idle film while the current one plays (klippgranskning UPPSPELNING.md punkt 1):
// upcoming() names the clip completed() starts, and asking for it does not change the sequence.
test('upcoming names the clip completed starts; asking early leaves the sequence and its random draws unchanged',()=>{
  for(const dealerId of IDLE_ROTATION_DEALERS) {
    const plain=fixture(dealerId),peeked=fixture(dealerId);
    for(let i=0;i<600;i++) {
      const phase=i%200<120?'bets':'decide';plain.controller.updateScene({phase});peeked.controller.updateScene({phase});
      const clip=peeked.controller.snapshot().clip;assert.equal(peeked.controller.upcoming(),null,'nothing is named before the clip starts');
      peeked.controller.presented(clip.playId);
      const named=peeked.controller.upcoming();assert.deepEqual(peeked.controller.upcoming(),named,'chosen once per clip');
      const next=peeked.controller.completed(clip.playId).clip;assert.equal(next.videoId,named.videoId);
      assert.equal(plain.finish().clip.videoId,next.videoId,`${dealerId} step ${i}`);
    }
  }
});

test('an accepted proposal is named as the next clip at rest; a changed scene or a failure chooses again',()=>{
  const p=proposing(),target=p.id('djupandetag');p.atRest();
  const current=p.c.snapshot().clip;p.c.presented(current.playId);
  const planned=p.c.upcoming();assert.notEqual(planned.videoId,target);
  assert.equal(p.c.offerVariant({videoId:target,requestId:'next-1',expiresAt:p.at()+30000}),true);
  assert.deepEqual(p.c.upcoming(),{videoId:target});
  const played=p.c.completed(current.playId).clip;assert.deepEqual([played.videoId,played.reason],[target,'openclaw']);
  p.c.presented(played.playId);const after=p.c.upcoming();
  assert.equal(p.c.updateScene({speechReady:true}).clip.playId,played.playId);
  assert.deepEqual(p.c.upcoming(),{videoId:p.policy.base[0].videoId},'speech readiness names the standard pose');
  assert.notEqual(after,null);
  const standard=p.c.completed(played.playId).clip;assert.equal(standard.standardBase,true);
  p.c.updateScene({speechReady:false});const again=p.c.snapshot().clip;p.c.presented(again.playId);
  const named=p.c.upcoming();p.c.failed(again.playId);
  assert.equal(p.c.upcoming(),null,'a failed clip names nothing until the next one starts');
  assert.ok(named);
});

// A factory dealer's sequence as the snabb import writes it (vila.json rotation): the weights are the policy's data.
// Breathing and blinking high, glance and nod (head) between, scratching the head and the smile low, and three short
// wait pieces for the decision (phase decide, calm).
const FACTORY=[['andning',30,'any',false,true,5000],['blinkar',25,'any',false,true,5000],['ror-handerna',10,'any',false,true,5000],
  ['blick',8,'any',true,false,5000],['nickar',6,'any',true,false,5000],['ler',3,'any',false,false,5000],['kliar-huvud',2,'any',false,false,5000],
  ['vantbit-1',10,'decide',false,true,1042],['vantbit-2',10,'decide',false,true,1042],['vantbit-3',10,'decide',false,true,1042]];
function factory(seed=7) {
  const dealerId='fabrik',familyId=`${dealerId}/idle.ready/ready`,id=i=>`33333333-0000-4000-8000-${String(i+1).padStart(12,'0')}`;
  const videos=FACTORY.map((row,i)=>({id:id(i),dealer:dealerId,familyId,available:true,role:i?'variant':'standard'}));
  const inventory={videos,families:[{id:familyId,dealerId,playbackType:'idle-pool',standardIds:[id(0)],variantIds:videos.slice(1).map(row=>row.id)}]};
  const policy=validateIdlePolicy({schemaVersion:1,familyId,base:[{videoId:id(0),weight:100,durationMs:5000}],
    variants:FACTORY.slice(1).map(([,,,,,durationMs],i)=>({videoId:id(i+1),durationMs,use:'rotation',automatic:null})),
    rotation:{clips:FACTORY.map(([,weight,phase,head,calm],i)=>({videoId:id(i),phase,from:'rest',to:'rest',weight,head,calm}))}});
  const name=new Map(FACTORY.map(([n],i)=>[id(i),n])),row=new Map(policy.rotation.clips.map(r=>[r.videoId,r]));
  const controller=createLiveIdleController({policy,inventory,dealerId,seed,now:()=>0,initialScene:{active:true}});
  // Plays n clips in the given phase and answers their names in order.
  const play=(n,phase='bets')=>{controller.updateScene({phase});const out=[];
    for(let i=0;i<n;i++){const clip=controller.snapshot().clip;out.push(clip.videoId);controller.presented(clip.playId);controller.completed(clip.playId);}
    return out;};
  return {policy,controller,play,name:videoId=>name.get(videoId),row:videoId=>row.get(videoId)};
}

test('the variation memory: the last clip weighs 0, the one before a quarter, the one before that a half',()=>{
  assert.deepEqual(RECENT_WEIGHT,[0,0.25,0.5]);
  const pool=['a','b','c','d'].map(videoId=>({videoId,phase:'any',from:'rest',to:'rest',weight:1,head:false,calm:true}));
  // recent a, b, c: a 0, b 1/4, c 1/2, d 1 (sum 1.75). A draw below 0.25 is b, below 0.75 c, otherwise d; never a.
  const pick=value=>chooseRotationClip(pool,{recent:['a','b','c'],random:()=>value}).videoId;
  assert.deepEqual([0,0.1,0.15,0.2,0.5,0.9,0.99].map(pick),['b','b','c','c','d','d','d']);
  // The older form (last) still means "not the clip just played", and a pool with only that clip repeats it.
  assert.equal(chooseRotationClip(pool.slice(0,2),{last:'a',random:()=>0}).videoId,'b');
  assert.equal(chooseRotationClip(pool.slice(0,1),{recent:['a','b'],random:()=>0.5}).videoId,'a');
  assert.deepEqual(rememberIdleClip(['b','c','d'],'a'),['a','b','c']);
  assert.deepEqual(rememberIdleClip(['b','a','c'],'a'),['a','b','c'],'a clip is remembered once, at its newest place');
});

test("a factory dealer's sequence: deterministic from its seed, never the same clip twice, head movements rare and spaced",()=>{
  const a=factory(7),b=factory(7),c=factory(8);
  const run=f=>[...f.play(300,'bets'),...f.play(300,'decide'),...f.play(100,'bets')];
  const first=run(a);
  assert.deepEqual(run(b),first,'the same seed and the same events give every viewer the same clips');
  assert.notDeepEqual(run(c),first,'another seed another sequence');
  for(let i=1;i<first.length;i++)assert.notEqual(first[i],first[i-1],`clip ${i} repeats`);
  // Head spacing: at least HEAD_GAP other clips between two head movements.
  let since=Infinity;
  for(const videoId of first){const head=a.row(videoId).head;if(head)assert.ok(since>=HEAD_GAP,`${since} clips between two head movements`);since=head?0:since+1;}
  // The clip two back is not excluded, only weighed down: it comes back sometimes.
  assert.ok(first.some((videoId,i)=>i>1&&videoId===first[i-2]));
});

test("the weights are the policy's: breathing and blinking most, head and gestures rare, wait pieces while the player decides",()=>{
  const f=factory(11),count=list=>list.reduce((m,id)=>m.set(f.name(id),(m.get(f.name(id))??0)+1),new Map());
  const bets=count(f.play(6000,'bets'));
  assert.equal(['vantbit-1','vantbit-2','vantbit-3'].some(n=>bets.has(n)),false,'no wait piece while the table bets');
  const share=n=>(bets.get(n)??0)/6000;
  assert.ok(share('andning')>share('blick')&&share('blinkar')>share('nickar')&&share('blick')>share('kliar-huvud'),JSON.stringify([...bets]));
  assert.ok(share('andning')+share('blinkar')>0.4,JSON.stringify([...bets]));
  const head=share('blick')+share('nickar');
  assert.ok(head>0.05&&head<0.2,`head share ${head}`);
  assert.ok(share("kliar-huvud")>0&&share("kliar-huvud")<0.06,JSON.stringify([...bets]));
  const decide=f.play(3000,'decide'),waits=decide.filter(id=>f.row(id).phase==='decide').length/3000;
  assert.ok(decide.every(id=>f.row(id).calm),'only calm clips while the player decides');
  assert.ok(waits>0.55&&waits<0.85,`wait pieces ${waits}`);
  const pieces=count(decide);for(const n of ['vantbit-1','vantbit-2','vantbit-3'])assert.ok(pieces.get(n)>500,n);
  // The Admin preview plans with the same pick and memory.
  const preview=createIdlePreviewPlan(f.policy,{seed:5,durationMs:120000,phase:'decide'});
  for(let i=1;i<preview.length;i++)assert.notEqual(preview[i].videoId,preview[i-1].videoId);
});

// Chattklipp tar över (Jakob 8 Nov 2026): a clip the player asked for in chat takes over the base loop within 400 ms.
test('chatTakeover: a base loop near its end lands, further from it is cut, a gesture or an unready file waits',()=>{
  const at=(currentTime,patch={})=>chatTakeover({base:true,ready:true,duration:5,currentTime,...patch});
  assert.deepEqual(at(0),{action:'cut'},'4.6 s more of breathing is cut on the frame it shows');
  assert.deepEqual(at(4.1),{action:'cut'},'0.9 s left needs more than 2x to land within 400 ms');
  const near=at(4.7);assert.equal(near.action,'land');assert.ok(Math.abs(near.rate-1.5)<1e-9);assert.ok(Math.abs(near.waitMs-200)<1e-6);
  const edge=at(4.3);assert.equal(edge.action,'land');assert.ok(Math.abs(edge.rate-1.75)<1e-9);assert.ok(Math.abs(edge.waitMs-400)<1e-6);
  const fast=at(4.7,{playbackRate:2});assert.equal(fast.rate,2,'never slower than it already plays');
  for(const patch of [{base:false},{base:false,currentTime:4.9}])assert.deepEqual(at(0,patch),{action:'wait'},'a gesture plays to its boundary');
  assert.deepEqual(at(0,{ready:false}),{action:'prepare'},'its file is not ready yet: ask again');
  assert.deepEqual(at(0,{ready:false,waitedMs:CHAT_TAKEOVER_READY_MS-1}),{action:'prepare'});
  assert.deepEqual(at(0,{ready:false,waitedMs:CHAT_TAKEOVER_READY_MS}),{action:'wait'},'past the limit the boundary takes it');
  for(const patch of [{paused:true},{ended:true},{seeking:true},{duration:NaN},{duration:0},{currentTime:NaN}])
    assert.deepEqual(chatTakeover({base:true,ready:true,duration:5,currentTime:1,...patch}),{action:'wait'},JSON.stringify(patch));
  assert.equal(CHAT_TAKEOVER_READY_MS,1500);
});

// A factory dealer without a rotation ('own'): a 5 s base loop, two chat clips, a rules clip.
function ownChat() {
  const dealerId='linnea',familyId=`${dealerId}/idle.ready/ready`,id=n=>`44444444-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const videos=[1,2,3,4].map(n=>({id:id(n),dealer:dealerId,familyId,available:true,role:n===1?'standard':'variant'}));
  const inventory={videos,families:[{id:familyId,dealerId,playbackType:'idle-pool',standardIds:[id(1)],variantIds:[id(2),id(3),id(4)]}]};
  const policy=validateIdlePolicy({schemaVersion:1,familyId,base:[{videoId:id(1),weight:100,durationMs:5000}],
    variants:[{videoId:id(2),durationMs:3000,use:'openclaw',automatic:null},{videoId:id(3),durationMs:3000,use:'rules',automatic:null},
      {videoId:id(4),durationMs:3000,use:'openclaw',automatic:null}]});
  let clock=0,req=0;
  const c=createLiveIdleController({policy,inventory,dealerId,seed:3,now:()=>clock,initialScene:{active:true}});
  const offer=(videoId,options={chat:true},ttl=30000)=>c.offerVariant({videoId,requestId:`own-${++req}`,expiresAt:clock+ttl},options);
  return {c,id,offer,tick:ms=>{clock+=ms;}};
}

test('own idle: an accepted chat clip takes over the base loop; the base counts as done and the sequence goes on',()=>{
  const o=ownChat(),base=o.c.snapshot().clip;
  assert.deepEqual([base.kind,base.standardBase],['base',true]);
  assert.equal(o.c.takeoverOffer(base.playId),null,'nothing offered');
  assert.equal(o.offer(o.id(2)),true);
  assert.equal(o.c.takeoverOffer(base.playId),null,'not before the base has started');
  o.c.presented(base.playId);o.tick(1000);
  assert.deepEqual(o.c.takeoverOffer(base.playId),{videoId:o.id(2)});
  assert.equal(o.c.takeOver(base.playId+1).clip.playId,base.playId,'only the playing clip');
  const chat=o.c.takeOver(base.playId).clip;
  assert.deepEqual([chat.videoId,chat.kind,chat.reason,chat.requestId],[o.id(2),'variant','openclaw','own-1']);
  assert.equal(o.c.completed(base.playId).clip.playId,chat.playId,'a late end of the base changes nothing');
  assert.equal(o.c.takeOver(base.playId).clip.playId,chat.playId,'taken once');
  assert.equal(o.c.takeoverOffer(chat.playId),null,'a chat clip is never taken over');
  o.c.presented(chat.playId);o.tick(3000);
  const after=o.c.completed(chat.playId).clip;assert.equal(after.kind,'base','the sequence goes on from the chat clip');
  // The spacing is unchanged: the next chat clip 3 s after the first start waits, 15 s after it is accepted and takes over.
  o.c.presented(after.playId);assert.equal(o.offer(o.id(4)),false,'15 s between chat clips');
  o.tick(12000);assert.equal(o.offer(o.id(2)),false,'the same clip within 30 s');
  assert.equal(o.offer(o.id(4)),true);assert.equal(o.c.takeOver(after.playId).clip.videoId,o.id(4));
});

test('own idle: a turn or result proposal, an expired chat clip, a gesture and a block wait for the boundary',()=>{
  const rules=ownChat(),base=rules.c.snapshot().clip;rules.c.presented(base.playId);
  assert.equal(rules.offer(rules.id(3),{use:'rules'}),true);
  assert.equal(rules.c.takeoverOffer(base.playId),null,'a proposal after a turn or a result waits');
  assert.equal(rules.c.takeOver(base.playId).clip.playId,base.playId);
  rules.tick(5000);const gesture=rules.c.completed(base.playId).clip;assert.equal(gesture.reason,'rules','it starts at the boundary as before');
  // A chat clip accepted while a gesture plays: the gesture is not cut, then the base follows, which the chat clip takes over.
  rules.c.presented(gesture.playId);assert.equal(rules.offer(rules.id(2)),true);
  assert.equal(rules.c.takeoverOffer(gesture.playId),null,'a gesture plays to its end');
  assert.equal(rules.c.takeOver(gesture.playId).clip.playId,gesture.playId);
  rules.tick(3000);const next=rules.c.completed(gesture.playId).clip;assert.equal(next.kind,'base');
  rules.c.presented(next.playId);assert.deepEqual(rules.c.takeoverOffer(next.playId),{videoId:rules.id(2)});

  const expired=ownChat(),first=expired.c.snapshot().clip;expired.c.presented(first.playId);
  assert.equal(expired.offer(expired.id(2),{chat:true},1000),true);expired.tick(1000);
  assert.equal(expired.c.takeoverOffer(first.playId),null,'an expired chat clip never starts');
  assert.equal(expired.c.takeOver(first.playId).clip.playId,first.playId);
  expired.tick(4000);assert.equal(expired.c.completed(first.playId).clip.kind,'base');

  const blocked=ownChat(),loop=blocked.c.snapshot().clip;blocked.c.presented(loop.playId);
  assert.equal(blocked.offer(blocked.id(2)),true);blocked.c.updateScene({speechReady:true});
  const ready=blocked.c.snapshot().clip;blocked.c.presented(ready.playId);
  assert.equal(blocked.c.takeoverOffer(ready.playId),null,'a ready line keeps the standard pose');
  blocked.c.updateScene({speechReady:false});const again=blocked.c.snapshot().clip;blocked.c.presented(again.playId);
  assert.equal(blocked.offer(blocked.id(4)),true);blocked.c.updateScene({actionBusy:true});
  assert.equal(blocked.c.takeoverOffer(again.playId),null,'a deal takes the scene');
});

test('rotation idle: a chat clip takes over the primary clip at rest; the sequence continues from its end pose',()=>{
  const p=proposing(),target=p.id('djupandetag'),base=p.c.snapshot().clip;
  assert.equal(base.standardBase,true);
  assert.equal(p.c.offerVariant({videoId:target,requestId:'take-1',expiresAt:p.at()+30000},{chat:true}),true);
  assert.equal(p.c.takeoverOffer(base.playId),null,'not before it has started');
  p.c.presented(base.playId);p.tick(500);
  assert.deepEqual(p.c.takeoverOffer(base.playId),{videoId:target});
  const chat=p.c.takeOver(base.playId).clip;
  assert.deepEqual([chat.videoId,chat.reason,chat.requestId,chat.standardBase,chat.startOffset],[target,'openclaw','take-1',false,0]);
  assert.equal(p.c.completed(base.playId).clip.playId,chat.playId,'a late end of the primary changes nothing');
  assert.equal(p.c.takeoverOffer(chat.playId),null);
  p.c.presented(chat.playId);p.tick(1625);
  const after=p.c.completed(chat.playId).clip;assert.equal(after.reason,'pose-rotation');assert.notEqual(after.videoId,target);
  p.tick(4000);assert.equal(p.c.offerVariant({videoId:p.id('blickhoger'),requestId:'take-2',expiresAt:p.at()+30000},{chat:true}),false,'15 s between chat clips');
});

test('rotation idle: another clip that plays, a rules proposal and an expired chat clip keep the boundary',()=>{
  const p=proposing(),target=p.id('djupandetag'),rules=p.id('fingrar');
  // A clip that is not the primary one and ends at rest.
  const row=videoId=>p.policy.rotation.clips.find(item=>item.videoId===videoId);
  for(let i=0;i<300;i++){const clip=p.c.snapshot().clip;if(!clip.standardBase&&row(clip.videoId).to==='rest'&&row(clip.videoId).from==='rest'&&clip.videoId!==target)break;p.tick(100);p.finish();}
  const gesture=p.c.snapshot().clip;assert.equal(gesture.standardBase,false);p.c.presented(gesture.playId);
  assert.equal(p.c.offerVariant({videoId:target,requestId:'g-1',expiresAt:p.at()+30000},{chat:true}),true);
  assert.equal(p.c.takeoverOffer(gesture.playId),null,'a gesture is not cut');
  assert.equal(p.c.takeOver(gesture.playId).clip.playId,gesture.playId);
  assert.equal(p.c.completed(gesture.playId).clip.videoId,target,'the chat clip starts at its boundary as before');

  const q=proposing(),primary=q.c.snapshot().clip;q.c.presented(primary.playId);
  assert.equal(q.c.offerVariant({videoId:rules,requestId:'r-1',expiresAt:q.at()+30000},{use:'rules'}),true);
  assert.equal(q.c.takeoverOffer(primary.playId),null,'a proposal after a turn or a result waits');
  const e=proposing(),first=e.c.snapshot().clip;e.c.presented(first.playId);
  assert.equal(e.c.offerVariant({videoId:target,requestId:'e-1',expiresAt:e.at()+1000},{chat:true}),true);e.tick(1000);
  assert.equal(e.c.takeoverOffer(first.playId),null,'an expired chat clip never starts');
  assert.equal(e.c.takeOver(first.playId).clip.playId,first.playId);
});

// The renderer asks (takeoverOffer), then cuts (takeOver) once the chat clip's element can play on: takeOver checks the
// proposal again, and when it no longer plays the base is not cut for anything else.
test('own idle: a chat clip that expires between the offer and the takeover leaves the base playing to its boundary',()=>{
  const o=ownChat(),base=o.c.snapshot().clip;o.c.presented(base.playId);
  assert.equal(o.offer(o.id(2),{chat:true},1000),true);
  assert.deepEqual(o.c.takeoverOffer(base.playId),{videoId:o.id(2)});
  o.tick(1000);
  const kept=o.c.takeOver(base.playId).clip;
  assert.deepEqual([kept.playId,kept.videoId,kept.kind],[base.playId,o.id(1),'base'],'no clip takes the base\'s place early');
  assert.equal(o.c.upcoming().videoId,o.id(1),'the expired chat clip is not named for the boundary either');
  o.tick(4000);const next=o.c.completed(base.playId).clip;
  assert.deepEqual([next.kind,next.videoId],['base',o.id(1)],'the sequence goes on at the boundary as before');
});

test('rotation idle: a chat clip that expires or no longer fits the phase leaves the primary clip playing',()=>{
  const p=proposing(),target=p.id('blickhoger'),base=p.c.snapshot().clip;p.c.presented(base.playId);
  assert.equal(p.policy.rotation.clips.find(row=>row.videoId===target).calm,false,'a head turn is not calm');
  assert.equal(p.c.offerVariant({videoId:target,requestId:'phase-1',expiresAt:p.at()+30000},{chat:true}),true);
  assert.deepEqual(p.c.takeoverOffer(base.playId),{videoId:target});
  // The player's decision starts before the cut: as at the boundary, the clip no longer fits and the proposal is dropped.
  p.c.updateScene({phase:'decide'});
  assert.equal(p.c.takeoverOffer(base.playId),null);
  const kept=p.c.takeOver(base.playId).clip;
  assert.deepEqual([kept.playId,kept.standardBase],[base.playId,true],'the primary clip is not cut');
  p.tick(1625);const next=p.c.completed(base.playId).clip;assert.notEqual(next.videoId,target);
  assert.equal(p.policy.rotation.clips.find(row=>row.videoId===next.videoId).calm,true,'calm while the player decides');

  const e=proposing(),chat=e.id('djupandetag'),first=e.c.snapshot().clip;e.c.presented(first.playId);
  assert.equal(e.c.offerVariant({videoId:chat,requestId:'late-1',expiresAt:e.at()+1000},{chat:true}),true);
  assert.deepEqual(e.c.takeoverOffer(first.playId),{videoId:chat});
  e.tick(1000);
  const same=e.c.takeOver(first.playId).clip;
  assert.deepEqual([same.playId,same.standardBase],[first.playId,true],'expired between the offer and the cut: nothing else takes its place');
  e.tick(625);assert.notEqual(e.c.completed(first.playId).clip.videoId,chat,'and it does not start at the boundary');
});
