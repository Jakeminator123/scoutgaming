import {advanceTimeline,effectIsOn,triggerEffect} from '../contracts/background-scene-experience.mjs';
import {advanceSceneSchedule} from '../contracts/background-scene-schedule.mjs';

/** An active-visible clock. Missed opportunities are dropped, never replayed in a queue. */
export function createBackgroundExperienceClock(profile,{random=Math.random,onAudio=()=>{}}={}){
  let elapsed=0,last=null,active=false,closed=false,position=profile.experience?.timeline.start??0;
  let timelinePlaying=profile.experience?.timeline.autoplay??false;
  const effects=new Map(),audioStates=new Map();
  const sample=()=>{const value=random();return Number.isFinite(value)?Math.max(0,Math.min(1-Number.EPSILON,value)):0;};
  const schedules=[...profile.effects.filter(effect=>effect.enabled&&effect.trigger?.mode==='schedule')
    .map(effect=>({key:'effect:'+effect.id,schedule:effect.trigger.schedule,effect})),
    ...(profile.experience?.audio??[]).filter(track=>track.schedule).map(track=>({key:'audio:'+track.id,schedule:track.schedule,track}))];
  const scheduleAll=()=>{audioStates.clear();for(const row of schedules){
    const states=row.effect?effects:audioStates,id=row.effect?.id??row.track.id;
    states.set(id,advanceSceneSchedule(undefined,row.schedule,elapsed,row.effect?(row.effect.clip?.durationMs??row.effect.cycleSeconds*1000):row.track.durationMs,sample));
  }};
  scheduleAll();
  const snapshot=()=>({elapsed,position,active,timelinePlaying,effects:Object.fromEntries(effects)});
  return {
    tick(now,{running=true,reducedMotion=false,audioEnabled=false}={}){
      if(closed||!Number.isFinite(now))return snapshot();
      const delta=active&&last!==null?Math.max(0,now-last):0;last=now;active=running;
      elapsed+=delta;
      if(delta&&timelinePlaying&&!reducedMotion&&profile.experience?.timeline)
        position=advanceTimeline(position,delta/1000,profile.experience.timeline,true);
      if(running)for(const row of schedules){
        const states=row.effect?effects:audioStates,id=row.effect?.id??row.track.id,previous=states.get(id);
        let next=advanceSceneSchedule(previous,row.schedule,elapsed,row.effect?(row.effect.clip?.durationMs??row.effect.cycleSeconds*1000):row.track.durationMs,sample);
        const starts=(next.sequence??0)>(previous?.sequence??0);
        if(starts&&(row.effect?reducedMotion:!audioEnabled))next={...next,on:false,untilMs:0};
        states.set(id,next);
        if(starts&&row.track&&audioEnabled)onAudio(row.track,elapsed);
      }
      return snapshot();
    },
    isOn(effect){return effect.trigger?.mode==='schedule'?(effects.get(effect.id)?.untilMs??0)>elapsed:effectIsOn(effect,effects.get(effect.id),elapsed);},
    trigger(id){
      const effect=profile.effects.find(row=>row.id===id&&row.enabled);
      if(closed||!active||!effect)return false;
      const previous=effects.get(id);
      if((previous?.untilMs??0)>elapsed&&effect.trigger?.mode!=='toggle')return false;
      if(effect.trigger?.mode==='schedule')effects.set(id,{on:true,untilMs:elapsed+(effect.clip?.durationMs??effect.cycleSeconds*1000),sequence:(previous?.sequence??0)+1});
      else effects.set(id,triggerEffect(previous??{on:effect.trigger?.initialOn??true},effect,elapsed));
      return true;
    },
    seek(value){if(Number.isFinite(value)){position=Math.max(0,Math.min(1,value));timelinePlaying=false;}},
    toggleTimeline(){if(position>=1)position=0;timelinePlaying=!timelinePlaying;},
    reset(){elapsed=0;last=null;effects.clear();position=profile.experience?.timeline.start??0;timelinePlaying=false;scheduleAll();},
    snapshot,
    close(){closed=true;active=false;effects.clear();audioStates.clear();},
  };
}
