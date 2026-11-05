import {validateBackgroundExperience} from '../contracts/background-experience.mjs';
import {resolveBackgroundAnimationProfile} from '../contracts/background-animation-profile.mjs';
import {daylightAt} from '../contracts/background-scene-experience.mjs';
import {createBackgroundExperienceClock} from './background-experience-clock.mjs';

/** Decorative pixels/audio only. Never participates in dealer, cards, speech or outcome timing. */
export function createBackgroundExperience(document,value,assets,{now=()=>performance.now(),random=Math.random,onError=()=>{}}={}){
  const experience=validateBackgroundExperience(value,{assets}),profile=experience.profile;
  const byHash=new Map(experience.media.map(row=>[row.sha256,assets.find(asset=>asset.id===row.assetId)]));
  const canvas=document.createElement('canvas'),context=canvas.getContext('2d');
  const scale=Math.min(1,(profile.quality.target==='high'?2560:1280)/profile.source.width,1440/profile.source.height);
  canvas.width=Math.max(1,Math.round(profile.source.width*scale));canvas.height=Math.max(1,Math.round(profile.source.height*scale));
  const videos=new Map(),audio=new Map();let closed=false,running=false,audioEnabled=false,muted=false,lastPaint=-Infinity,revision=0,lastBase,lastSignature;
  const state=resolveBackgroundAnimationProfile(profile,profile.source);
  const clock=createBackgroundExperienceClock(profile,{random,onAudio:track=>startAudio(track)});
  const permitted=()=>!closed&&running&&audioEnabled&&!muted;
  function release(row){row.epoch++;row.node.pause();row.node.removeAttribute('src');row.node.load?.();}
  function audioRow(track){
    let row=audio.get(track.id);if(row)return row;
    const node=document.createElement('audio');node.preload='none';node.loop=track.loop;node.volume=track.volume;node.src=byHash.get(track.sha256).src;
    row={node,epoch:0,playing:false,resume:false,failed:false,pending:false,duration:track.loop?Infinity:track.durationMs};audio.set(track.id,row);
    node.addEventListener('ended',()=>{row.playing=false;row.resume=false;});
    node.addEventListener('error',()=>{row.failed=true;row.playing=false;row.resume=false;row.epoch++;onError('Bakgrundsljudet kunde inte läsas.');});
    return row;
  }
  function playAudio(row){
    if(!permitted()||row.failed||row.playing)return;
    if(row.pending){row.deadline=clock.snapshot().elapsed+row.duration;row.pending=false;}
    const epoch=++row.epoch;row.playing=true;row.resume=false;
    Promise.resolve(row.node.play()).then(()=>{if(!row.playing||!permitted())row.node.pause();}).catch(()=>{
      if(epoch===row.epoch){row.playing=false;row.resume=false;onError('Bakgrundsljudet kunde inte starta. Aktivera ljudet igen.');}
    });
  }
  function startAudio(track){
    if(closed||!audioEnabled)return;const row=audioRow(track);if(row.playing||row.resume)return;
    row.node.currentTime=0;row.pending=true;row.resume=true;row.deadline=Infinity;playAudio(row);
  }
  function pauseMedia(){
    for(const row of videos.values()){row.epoch++;row.node.pause();row.playing=false;}
    for(const row of audio.values()){row.resume=row.playing||row.resume;row.epoch++;row.node.pause();row.playing=false;}
  }
  function setRunning(value){
    const next=Boolean(value&&profile.playback.enabled&&!closed&&!document.hidden);
    if(next===running)return;running=next;
    clock.tick(now(),{running:next,audioEnabled:permitted()});
    if(!running)pauseMedia();else {
      for(const row of audio.values())if(row.resume)playAudio(row);
      if(permitted())for(const track of profile.experience?.audio??[])if(!track.schedule&&!audio.has(track.id))startAudio(track);
    }
  }
  const visibility=()=>{if(document.hidden)setRunning(false);};
  document.addEventListener?.('visibilitychange',visibility);
  function videoFor(effect,snapshot,motion){
    const on=clock.isOn(effect),mode=effect.trigger?.mode??'loop';
    let row=videos.get(effect.id);
    if(row&&on&&!row.on){row.anchor=snapshot.elapsed;row.finished=null;}
    const phase=snapshot.elapsed-(row?.anchor??snapshot.elapsed),repeated=['loop','toggle'].includes(mode),cycle=Math.floor(phase/(effect.cycleSeconds*1000));
    const key=repeated?'cycle:'+cycle:'once:'+(snapshot.effects[effect.id]?.sequence??0);
    const within=on&&(!repeated||phase%(effect.cycleSeconds*1000)<effect.clip.durationMs);
    if(!row&&within){
      const node=document.createElement('video');node.muted=true;node.playsInline=true;node.preload='none';node.loop=false;
      row={node,epoch:0,key:null,finished:null,playing:false,failed:false,on,anchor:snapshot.elapsed,patch:document.createElement('canvas')};videos.set(effect.id,row);
      node.addEventListener('ended',()=>{row.finished=row.key;row.playing=false;});
      node.addEventListener('error',()=>{row.failed=true;row.playing=false;row.epoch++;lastSignature=null;node.pause();onError('En bakgrundsrörelse kunde inte spelas. Bakgrundsbilden finns kvar.');});
      node.src=byHash.get(effect.clip.sha256).src;
    }
    if(!row)return null;
    row.on=on;
    if(!within){row.epoch++;row.node.pause();row.playing=false;row.key=null;return null;}
    if(row.key!==key){row.epoch++;row.node.pause();row.playing=false;row.key=key;row.node.currentTime=0;}
    if(!motion){row.epoch++;row.node.pause();row.playing=false;}
    else if(!row.playing&&!row.failed&&row.finished!==key){
      const epoch=++row.epoch;row.playing=true;
      Promise.resolve(row.node.play()).catch(()=>{if(epoch===row.epoch){row.failed=true;row.playing=false;onError('En bakgrundsrörelse kunde inte starta.');}})
        .then(()=>{if(!row.playing||!running||closed)row.node.pause();});
    }
    return !row.failed&&row.finished!==key&&row.node.readyState>=2?row:null;
  }
  function clipZone(zone,w,h){
    const [x,y,width,height]=zone.rect.map((n,i)=>n*(i%2?h:w));
    context.beginPath();
    if(zone.mask)for(const polygon of zone.mask.polygons){polygon.forEach(([px,py],index)=>context[index?'lineTo':'moveTo'](x+px*width,y+py*height));context.closePath();}
    else context.rect(x,y,width,height);
    context.clip();return [x,y,width,height];
  }
  function drawEffect(item,snapshot,reduced){
    const {effect,zone}=item;
    if(!item.visible||!clock.isOn(effect)||reduced&&['dust','motion-clip'].includes(effect.kind)){
      if(effect.kind==='motion-clip'&&videos.has(effect.id))videoFor(effect,snapshot,false);return;
    }
    context.save();const [x,y,w,h]=clipZone(zone,canvas.width,canvas.height);
    if(effect.kind==='motion-clip'){
      const row=videoFor(effect,snapshot,running&&!reduced);
      if(row){
        if(zone.mask)context.drawImage(row.node,x,y,w,h);
        else {
          const patch=row.patch;patch.width=Math.max(1,Math.round(w));patch.height=Math.max(1,Math.round(h));
          const paint=patch.getContext('2d');paint.drawImage(row.node,0,0,patch.width,patch.height);
          paint.globalCompositeOperation='destination-in';paint.scale(patch.width/2,patch.height/2);
          const feather=paint.createRadialGradient(1,1,.72,1,1,1);feather.addColorStop(0,'#fff');feather.addColorStop(1,'transparent');
          paint.fillStyle=feather;paint.fillRect(0,0,2,2);context.drawImage(patch,x,y,w,h);
        }
      }
    } else if(effect.kind==='daylight'){
      const daylight=daylightAt(snapshot.position);context.globalCompositeOperation='multiply';context.globalAlpha=daylight.opacity*effect.intensity;context.fillStyle=daylight.color;context.fillRect(x,y,w,h);
    } else {
      const phase=snapshot.elapsed/(effect.cycleSeconds*1000)*Math.PI*2;
      context.globalCompositeOperation='screen';context.globalAlpha=effect.intensity*(reduced?.55:effect.kind==='light-variation'?.3+.65*(Math.sin(phase)+Math.sin(phase*2+.6)+2)/4:.55+.45*(Math.sin(phase)+1)/2);
      if(effect.kind==='dust'){
        context.fillStyle=effect.color;
        for(let i=0;i<24;i++){const progress=(snapshot.elapsed/(effect.cycleSeconds*1000)+i*.137)%1;
          const px=x+((i*.618+progress*.025)%1)*w,py=y+(1-progress)*h;
          context.globalAlpha=effect.intensity*Math.sin(progress*Math.PI);context.beginPath();context.arc(px,py,Math.max(.7,canvas.width/1500),0,Math.PI*2);context.fill();}
      } else {
        context.translate(x,y);context.scale(w,h);
        const gradient=context.createRadialGradient((zone.anchor[0]-zone.rect[0])/zone.rect[2],(zone.anchor[1]-zone.rect[1])/zone.rect[3],0,.5,.5,.75);
        gradient.addColorStop(0,effect.color);gradient.addColorStop(1,'transparent');context.fillStyle=gradient;context.fillRect(0,0,1,1);
      }
    }
    context.restore();
  }
  return {
    canvas,
    backgroundId:experience.backgroundId,
    setRunning,
    setAudioEnabled(value){audioEnabled=Boolean(value);if(!audioEnabled){for(const row of audio.values()){row.epoch++;row.node.pause();row.node.currentTime=0;row.playing=row.resume=false;}}
      else for(const track of profile.experience?.audio??[])if(!track.schedule)startAudio(track);},
    setMuted(value){muted=Boolean(value);if(muted){for(const row of audio.values()){row.resume=row.playing||row.resume;row.epoch++;row.node.pause();row.playing=false;}}
      else if(running)for(const row of audio.values())if(row.resume)playAudio(row);},
    trigger:id=>clock.trigger(id),seek:value=>clock.seek(value),toggleTimeline:()=>clock.toggleTimeline(),
    /** The zones a player may click: enabled effects switched on and off (toggle) or played once (once), in the background's own fractions. */
    zones:()=>profile.playback.enabled?state.effects.filter(({effect})=>effect.enabled&&['toggle','once'].includes(effect.trigger?.mode))
      .map(({effect,zone})=>({effectId:effect.id,label:zone.label,rect:[...zone.rect],mode:effect.trigger.mode,on:clock.isOn(effect)})):[],
    reset(){clock.reset();lastPaint=-Infinity;lastSignature=null;for(const row of videos.values()){row.key=null;row.finished=null;row.on=false;}for(const row of audio.values()){row.epoch++;row.node.pause();row.node.currentTime=0;row.playing=row.resume=false;}},
    snapshot:()=>({...clock.snapshot(),audioEnabled,muted}),
    paint(base,time=now(),{active=true,reducedMotion=false}={}){
      if(closed||!context||!base)return base;
      setRunning(active);
      const snapshot=clock.tick(time,{running,audioEnabled:permitted(),reducedMotion});
      for(const row of audio.values())if(row.deadline<=snapshot.elapsed&&(row.playing||row.resume)){row.epoch++;row.node.pause();row.playing=row.resume=false;}
      for(const row of audio.values())if(permitted()&&row.resume)playAudio(row);
      if(!profile.playback.enabled)return base;
      const signature=JSON.stringify([snapshot.elapsed,snapshot.position,snapshot.effects,reducedMotion]);
      if(!running&&revision&&lastBase===base.el&&signature===lastSignature)return {el:canvas,width:base.width,height:base.height,kind:'image'};
      if(time-lastPaint<1000/30&&revision)return {el:canvas,width:base.width,height:base.height,kind:'image'};
      try{
        context.setTransform(1,0,0,1,0,0);context.globalAlpha=1;context.globalCompositeOperation='source-over';context.clearRect(0,0,canvas.width,canvas.height);
        context.drawImage(base.el,0,0,canvas.width,canvas.height);
        for(const item of [...state.effects].sort((a,b)=>Number(a.effect.kind==='daylight')-Number(b.effect.kind==='daylight')))drawEffect(item,snapshot,reducedMotion);
        lastPaint=time;lastBase=base.el;lastSignature=signature;canvas.src='background-experience-'+(++revision);
        return {el:canvas,width:base.width,height:base.height,kind:'image'};
      }catch{context.restore();onError('Bakgrundseffekten kunde inte visas. Bakgrundsbilden finns kvar.');return base;}
    },
    close(){if(closed)return;closed=true;running=false;document.removeEventListener?.('visibilitychange',visibility);clock.close();for(const row of [...videos.values(),...audio.values()])release(row);videos.clear();audio.clear();canvas.width=canvas.height=0;},
  };
}
