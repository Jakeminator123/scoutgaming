import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBackgroundAnimationProfile} from '../../../packages/presentation/contracts/background-animation-profile.mjs';
import {validateBackgroundExperience} from '../../../packages/presentation/contracts/background-experience.mjs';
import {createBackgroundExperienceClock} from '../../../packages/presentation/runtime/background-experience-clock.mjs';
import {layerAssetPath,buildPresentationPackage} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {createSeedProject,defaultPresentationLane,validateProject} from '../../../packages/presentation/contracts/studio-model.mjs';
import {layerAssetReferences} from '../../../apps/admin/lib/layer-asset-removal.mjs';
import {validateComposition} from '../../../packages/presentation/runtime/presentation-composition.mjs';
import {defaultCompositionSettings} from '../../../packages/presentation/contracts/composition-settings.mjs';
import {createBackgroundExperience} from '../../../packages/presentation/runtime/background-experience.mjs';
import {changeMaterialTrash} from '../../../apps/admin/lib/material-trash.mjs';
import {replacePresentationMaterial} from '../../../apps/admin/lib/material-replacement.mjs';
import {availableMaterialSelection} from '../../../packages/presentation/contracts/material-availability.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){
  const source={schemaVersion:1,id:id(1),role:'background',label:'Lounge',sha256:'a'.repeat(64),size:128,contentType:'image/webp',width:1920,height:1080};source.pathname=layerAssetPath(source);
  const audio={schemaVersion:1,id:id(2),role:'background-audio',label:'Ljud',sha256:'b'.repeat(64),size:128,contentType:'audio/wav',width:0,height:0,audio:{durationMs:1000,sampleRate:8000,channels:1}};audio.pathname=layerAssetPath(audio);
  const sourceManifest={schemaVersion:1,standard:{id:'scoutgaming-media-v3',revision:1},kind:'background',assetVersion:id(9),...Object.fromEntries(['sha256','size','contentType','width','height'].map(key=>[key,source[key]])),binding:{sceneCanvas:{width:1920,height:1080}}};
  const schedule={intervalSeconds:1800,jitterPercent:20,chancePercent:100};
  const profile=normalizeBackgroundAnimationProfile({schemaVersion:3,source:{assetVersion:id(9),sha256:source.sha256,width:1920,height:1080},quality:{target:'high'},playback:{enabled:true},
    zones:[{id:'lamp',label:'Lampan',rect:[0,0,1,1],description:'Ett stilla ljus'}],
    effects:[{id:'glow',zoneId:'lamp',kind:'light-glow',enabled:true,intensity:.1,cycleSeconds:10,color:'#ffd8a1',trigger:{mode:'schedule',initialOn:false,schedule}}],
    experience:{audio:[{id:'bell',label:'Klocka',name:audio.sha256+'.wav',sha256:audio.sha256,backgroundSha256:source.sha256,durationMs:1000,volume:.2,loop:false,schedule}]}});
  const experience={schemaVersion:1,versionId:id(3),backgroundId:source.id,sourceManifest,profile,media:[{sha256:audio.sha256,assetId:audio.id}]};
  return {source,audio,experience,profile,assets:[source,audio]};
}
test('exact source version and media bindings survive freezing, and retain referenced audio',()=>{
  const {source,audio,experience,assets}=fixture();
  assert.deepEqual(validateBackgroundExperience(experience,{assets,allowed:[source.id]}),experience);
  const project=createSeedProject(),lane=defaultPresentationLane(project.dealers[0].id);
  lane.layers.background={enabled:true,mode:'image',default:source.id,allowed:[source.id]};lane.backgroundExperience=experience;
  project.lanes=[lane];project.layerAssets=assets;assert.doesNotThrow(()=>validateProject(project));
  const pack=buildPresentationPackage(project,[lane.id],assets);
  assert.deepEqual(pack.assets.map(row=>row.id),[source.id,audio.id]);
  assert.equal(pack.lanes[0].backgroundExperience.profile.zones[0].description,'Ett stilla ljus');
  assert.equal(layerAssetReferences(project,audio.id)[0].id,lane.id);
  experience.profile.zones[0].description='Ändrad';assert.equal(pack.lanes[0].backgroundExperience.profile.zones[0].description,'Ett stilla ljus');
});
test('producer profile versions one and two remain readable without inventing schedules or new approval',()=>{
  for(const schemaVersion of [1,2]){
    const {experience,assets}=fixture(),old=structuredClone(experience.profile);
    old.schemaVersion=schemaVersion;delete old.zones[0].description;delete old.experience;
    for(const effect of old.effects)delete effect.trigger;
    experience.profile=normalizeBackgroundAnimationProfile(old);experience.media=[];
    const value=validateBackgroundExperience(experience,{assets});
    assert.equal(value.profile.schemaVersion,schemaVersion);assert.equal(value.profile.approved,undefined);
    assert.equal(value.profile.effects[0].trigger?.schedule,undefined);
    const clock=createBackgroundExperienceClock(value.profile);clock.tick(0);clock.tick(1000);
    assert.equal(clock.isOn(value.profile.effects[0]),true);
  }
});

test('source drift, stale sidecars, unknown instructions and missing/foreign media fail closed',()=>{
  const {experience,assets}=fixture();
  for(const mutate of [value=>value.sourceManifest.assetVersion=id(8),value=>value.profile.source.sha256='c'.repeat(64),
    value=>value.profile.effects[0].trigger.mode='future-mode',value=>value.profile.approved=true,value=>value.media[0].assetId=id(8),
    value=>value.media.push(value.media[0]),value=>value.media=[],value=>value.profile.experience.audio[0].durationMs=500,
    value=>value.sourceManifest.width=100,value=>value.profile.zones[0].description='x'.repeat(2001)]){
    const value=structuredClone(experience);mutate(value);assert.throws(()=>validateBackgroundExperience(value,{assets}));
  }
  assert.throws(()=>validateBackgroundExperience(experience,{assets,allowed:[]}));
});
test('browser composition permits only the scoped media URLs with the complete frozen facts',()=>{
  const {experience,assets,source}=fixture();
  const composition={schemaVersion:1,background:{enabled:true,mode:'image',default:source.id,allowed:[source.id]},
    table:{enabled:false,default:null,allowed:[]},dealer:{enabled:true,compatibility:'per-clip'},backgroundExperience:experience,
    assets:assets.map(({pathname,schemaVersion,...asset})=>({...asset,src:'/api/presentation/layers/demo/'+asset.id}))};
  assert.doesNotThrow(()=>validateComposition(composition));
  for(const mutate of [value=>value.assets[1].src='https://foreign.invalid/audio.wav',value=>value.assets[1].audio.durationMs=999,
    value=>value.assets[0].sha256='c'.repeat(64),value=>value.background.allowed.push(assets[1].id)]){
    const value=structuredClone(composition);mutate(value);assert.throws(()=>validateComposition(value));
  }
});

test('a scene with a background experience keeps its detail, and only the detail it places',()=>{
  const {experience,assets,source}=fixture(),detailId=id(9);
  const draft={id:detailId,role:'detail',label:'Sko',sha256:'d'.repeat(64),size:1000,contentType:'image/png',width:960,height:550};
  const settings=defaultCompositionSettings();
  const composition={schemaVersion:1,background:{enabled:true,mode:'image',default:source.id,allowed:[source.id]},
    table:{enabled:false,default:null,allowed:[]},dealer:{enabled:true,compatibility:'per-clip'},backgroundExperience:experience,
    settings:{...settings,details:[{kind:'sko',assetId:detailId,x:.68,y:.3,width:.44}]},
    assets:[...assets.map(({pathname,schemaVersion,...asset})=>({...asset,src:'/api/presentation/layers/demo/'+asset.id})),
      {...draft,src:'/api/presentation/layers/demo/'+detailId}]};
  assert.doesNotThrow(()=>validateComposition(composition));
  const unplaced=structuredClone(composition);unplaced.settings=settings;
  assert.throws(()=>validateComposition(unplaced));
});

for(const removedRole of ['source','audio','motion'])test(`retiring V3 ${removedRole} leaves a valid scoped browser composition`,()=>{
  for(const scope of ['published','room','studio'])for(const withFallback of [false,true]){
    const {experience,assets,source,audio}=fixture();
    const motion={schemaVersion:1,id:id(7),role:'background',label:'Rörelse',sha256:'c'.repeat(64),size:128,contentType:'video/mp4',width:32,height:18,
      video:{fps:24,frames:24,durationMs:1000,hasAudio:false}};motion.pathname=layerAssetPath(motion);
    const table={...source,id:id(5),role:'table',label:'Bord',sha256:'d'.repeat(64)};table.pathname=layerAssetPath(table);
    const fallback={...source,id:id(6),label:'Reservbakgrund',sha256:'e'.repeat(64)};fallback.pathname=layerAssetPath(fallback);
    assets.push(motion,table,...(withFallback?[fallback]:[]));
    experience.profile.effects=[{id:'move',zoneId:'lamp',kind:'motion-clip',enabled:true,intensity:1,cycleSeconds:8,color:'#ffffff',trigger:{mode:'toggle',initialOn:true},
      clip:{name:motion.sha256+'.mp4',sha256:motion.sha256,backgroundSha256:source.sha256,width:32,height:18,fps:24,durationMs:1000,zoneRect:[0,0,1,1]}}];
    experience.media.push({sha256:motion.sha256,assetId:motion.id});
    const prefix=scope==='room'?'/api/presentation/room-layers/demo/room-1/1/':scope==='studio'?`/api/studio-preview/${id(8)}/layers/`:'/api/presentation/layers/demo/';
    const composition={schemaVersion:1,background:{enabled:true,mode:'image',default:source.id,allowed:[source.id,...(withFallback?[fallback.id]:[])]},
      table:{enabled:true,default:table.id,allowed:[table.id]},dealer:{enabled:true,compatibility:'per-clip'},backgroundExperience:experience,
      assets:assets.map(({pathname,schemaVersion,...asset})=>({...asset,src:prefix+asset.id}))};
    assert.doesNotThrow(()=>validateComposition(composition));
    const selection={composition,choices:{background:structuredClone(composition.background)},branding:{background:source.id,table:table.id}},before=structuredClone(selection);
    assert.deepEqual(availableMaterialSelection(selection,{assets}),selection,'available V3 facts stay intact');
    const removed={source,audio,motion}[removedRole],remaining=assets.filter(asset=>asset.id!==removed.id);
    const projected=availableMaterialSelection(selection,{assets:remaining}),view=validateComposition(projected.composition);
    assert.equal(view.backgroundExperience,undefined);
    const expectedBackground=removedRole==='source'?(withFallback?fallback.id:null):source.id;
    assert.equal(view.background.default,expectedBackground);assert.equal(view.background.enabled,expectedBackground!==null);
    assert.equal(projected.branding.background,expectedBackground??undefined);assert.equal(view.table.default,table.id);
    assert.deepEqual(projected.choices.background,view.background);
    assert.deepEqual(new Set(view.assets.map(asset=>asset.id)),new Set([...view.background.allowed,...view.table.allowed]));
    assert.ok(view.assets.every(asset=>Object.keys(asset).sort().join(',')==='contentType,id,label,role,src'));
    assert.ok(view.assets.every(asset=>asset.src.startsWith(prefix)));
    const foreign=structuredClone(view);foreign.assets[0].src='https://foreign.invalid/material.webp';assert.throws(()=>validateComposition(foreign));
    assert.deepEqual(selection,before,'projecting current availability never changes the frozen selection');
  }
});
test('scheduled events use active visible time, wait initially and never catch up after a long tick',()=>{
  const {profile}=fixture(),heard=[];const clock=createBackgroundExperienceClock(profile,{random:()=>.5,onAudio:track=>heard.push(track.id)});
  clock.tick(0,{audioEnabled:true});assert.equal(clock.isOn(profile.effects[0]),false);
  clock.tick(900000,{running:false,audioEnabled:true});assert.equal(clock.snapshot().elapsed,900000);
  clock.tick(10000000,{running:true,audioEnabled:true});assert.equal(clock.snapshot().elapsed,900000);
  clock.tick(10900000,{running:true,audioEnabled:true});assert.equal(clock.isOn(profile.effects[0]),true);assert.deepEqual(heard,['bell']);
  clock.tick(10901000,{running:true,audioEnabled:true});assert.deepEqual(heard,['bell']);
  clock.tick(20000000,{running:true,audioEnabled:true});assert.deepEqual(heard,['bell','bell']);
  clock.close();assert.equal(clock.trigger('glow'),false);
});
test('reduced motion and disabled sound drop occurrences; chance zero and active clips never overlap',()=>{
  const {profile}=fixture();profile.effects[0].trigger.schedule={intervalSeconds:1,jitterPercent:0,chancePercent:100};
  profile.experience.audio[0].schedule={intervalSeconds:1,jitterPercent:0,chancePercent:100};
  const heard=[],clock=createBackgroundExperienceClock(profile,{random:()=>.5,onAudio:()=>heard.push(1)});
  clock.tick(0);clock.tick(1000,{reducedMotion:true});assert.equal(clock.isOn(profile.effects[0]),false);assert.equal(heard.length,0);
  clock.tick(1100,{audioEnabled:true});assert.equal(clock.isOn(profile.effects[0]),false);assert.equal(heard.length,0);
  clock.tick(11000,{audioEnabled:true});assert.equal(clock.isOn(profile.effects[0]),true);assert.equal(heard.length,1);
  const sequence=clock.snapshot().effects.glow.sequence;clock.tick(12000,{audioEnabled:true});assert.equal(clock.snapshot().effects.glow.sequence,sequence);
  profile.effects[0].trigger.schedule.chancePercent=0;const never=createBackgroundExperienceClock(profile,{random:()=>0});never.tick(0);never.tick(100000);assert.equal(never.isOn(profile.effects[0]),false);
});
test('trash detaches an incomplete background experience; restore never reactivates it and replacement never reuses source zones',()=>{
  const {source,audio,experience,assets}=fixture(),project=createSeedProject(),lane=defaultPresentationLane(project.dealers[0].id);
  lane.layers.background={enabled:true,mode:'image',default:source.id,allowed:[source.id]};lane.backgroundExperience=experience;project.lanes=[lane];project.layerAssets=assets;
  const before=JSON.stringify(project),removed=changeMaterialTrash(project,{id:audio.id,archived:true,now:()=>0});
  assert.equal(removed.lanes[0].backgroundExperience,undefined);
  assert.equal(removed.lanes[0].layers.background.default,source.id);
  assert.ok(removed.layerAssetTrash.some(row=>row.asset.id===audio.id));
  const restored=changeMaterialTrash(removed,{id:audio.id,archived:false});
  assert.equal(restored.lanes[0].backgroundExperience,undefined);assert.ok(restored.layerAssets.some(row=>row.id===audio.id));assert.equal(JSON.stringify(project),before);
  const replacement={...source,id:id(4),sha256:'d'.repeat(64)};replacement.pathname=layerAssetPath(replacement);
  const pack=buildPresentationPackage(project,[lane.id],assets),next=replacePresentationMaterial(pack,source,replacement);
  assert.equal(next.lanes[0].backgroundExperience,undefined);assert.deepEqual(next.assets.map(row=>row.id),[replacement.id]);
  assert.equal(pack.lanes[0].backgroundExperience.profile.experience.audio.length,1);
});

function browser(){
  const nodes=[],documentEvents=new Map();
  const context={save(){},restore(){},setTransform(){},clearRect(){},drawImage(){},beginPath(){},moveTo(){},lineTo(){},closePath(){},rect(){},clip(){},fillRect(){},translate(){},scale(){},arc(){},fill(){},createRadialGradient:()=>({addColorStop(){}})};
  const document={hidden:false,addEventListener:(name,fn)=>documentEvents.set(name,fn),removeEventListener:name=>documentEvents.delete(name),
    createElement(kind){
      const events=new Map(),pending=[];const node={kind,width:0,height:0,readyState:4,paused:true,ended:false,currentTime:0,playCalls:0,pauseCalls:0,
        getContext:()=>context,addEventListener:(name,fn)=>events.set(name,fn),emit:name=>events.get(name)?.(),
        play(){this.playCalls++;return new Promise(resolve=>pending.push(()=>{this.paused=false;resolve();}));},
        pause(){this.pauseCalls++;this.paused=true;},removeAttribute(name){delete this[name];},load(){},finishPlay(){pending.shift()?.();}};
      nodes.push(node);return node;
    }};
  return {document,nodes,visibility:hidden=>{document.hidden=hidden;documentEvents.get('visibilitychange')?.();},events:documentEvents};
}
test('canvas/audio runtime needs a click, uses registry URLs, freezes hidden playback and cancels late play promises',async()=>{
  const {experience,assets}=fixture(),b=browser();let time=0;
  const player=createBackgroundExperience(b.document,experience,assets.map(row=>({...row,src:'/admin-app/api/layer-assets/'+row.id})),{now:()=>time,random:()=>.5});
  const base={el:{},width:1920,height:1080};player.paint(base,0);
  time=1800000;player.paint(base,time);assert.equal(b.nodes.filter(node=>node.kind==='audio').length,0);
  player.setAudioEnabled(true);time=3600000;const pixels=player.paint(base,time);assert.equal(pixels.el,player.canvas);
  const audio=b.nodes.find(node=>node.kind==='audio');assert.equal(audio.playCalls,1);assert.equal(audio.src,'/admin-app/api/layer-assets/'+assets[1].id);
  time+=100;b.visibility(true);audio.finishPlay();await Promise.resolve();await Promise.resolve();assert.equal(audio.paused,true);
  const elapsed=player.snapshot().elapsed;time+=999999;b.visibility(false);player.paint(base,time);assert.equal(player.snapshot().elapsed,elapsed);
  assert.equal(audio.playCalls,2);player.close();audio.finishPlay();await Promise.resolve();await Promise.resolve();
  assert.equal(audio.paused,true);assert.equal(audio.src,undefined);assert.equal(b.events.size,0);
});
test('explicitly enabled audio waits for master unmute and an old play promise cannot stop its new activation',async()=>{
  const {experience,assets}=fixture(),b=browser();let time=0;delete experience.profile.experience.audio[0].schedule;
  const player=createBackgroundExperience(b.document,experience,assets.map(row=>({...row,src:'/admin-app/api/layer-assets/'+row.id})),{now:()=>time});
  player.setMuted(true);player.paint({el:{},width:1920,height:1080},0);player.setAudioEnabled(true);
  const audio=b.nodes.find(row=>row.kind==='audio');assert.equal(audio.playCalls,0);
  time=10000;player.paint({el:{},width:1920,height:1080},time);player.setMuted(false);assert.equal(audio.playCalls,1);
  player.setAudioEnabled(false);player.setAudioEnabled(true);assert.equal(audio.playCalls,2);
  audio.finishPlay();await Promise.resolve();await Promise.resolve();assert.equal(audio.paused,false);
  player.close();audio.finishPlay();await Promise.resolve();await Promise.resolve();assert.equal(audio.paused,true);
});

test('decorative video restarts after a completed toggle, never awaits decoding and respects reduced motion/failure',async()=>{
  const {experience,assets}=fixture(),b=browser();let time=0;
  const video={schemaVersion:1,id:id(7),role:'background',label:'Rörelse',sha256:'c'.repeat(64),size:128,contentType:'video/mp4',width:32,height:18,video:{fps:24,frames:24,durationMs:1000,hasAudio:false}};video.pathname=layerAssetPath(video);
  experience.profile.effects=[{id:'move',zoneId:'lamp',kind:'motion-clip',enabled:true,intensity:1,cycleSeconds:8,color:'#ffffff',trigger:{mode:'toggle',initialOn:true},
    clip:{name:video.sha256+'.mp4',sha256:video.sha256,backgroundSha256:assets[0].sha256,width:32,height:18,fps:24,durationMs:1000,zoneRect:[0,0,1,1]}}];
  experience.media.push({sha256:video.sha256,assetId:video.id});assets.push(video);
  const errors=[],player=createBackgroundExperience(b.document,experience,assets.map(row=>({...row,src:'/admin-app/api/layer-assets/'+row.id})),{now:()=>time,onError:message=>errors.push(message)});
  const base={el:{},width:1920,height:1080};assert.equal(player.paint(base,0).el,player.canvas);
  const clip=b.nodes.find(row=>row.kind==='video');assert.equal(clip.playCalls,1);assert.equal(clip.muted,true);
  clip.finishPlay();await Promise.resolve();await Promise.resolve();clip.emit('ended');
  time=40;player.trigger('move');player.paint(base,time);time=80;player.trigger('move');player.paint(base,time);assert.equal(clip.playCalls,2,'a completed earlier cycle cannot suppress a new toggle');
  time=150;player.paint(base,time,{reducedMotion:true});clip.finishPlay();await Promise.resolve();await Promise.resolve();assert.equal(clip.paused,true);
  clip.emit('error');time=200;assert.doesNotThrow(()=>player.paint(base,time));assert.equal(errors.length,1);
  player.close();assert.equal(clip.src,undefined);
});
