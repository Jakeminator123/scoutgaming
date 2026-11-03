import {useEffect,useState} from 'react';
import type {BackgroundExperiencePlayer} from '../../../packages/presentation/runtime/background-experience.mjs';
import type {BackgroundAnimationProfile} from '../../../packages/presentation/contracts/background-animation-profile.mjs';

export function BackgroundExperienceControls({player,profile,playing}:{player:BackgroundExperiencePlayer|null;profile:BackgroundAnimationProfile;playing:boolean}){
  const [snapshot,setSnapshot]=useState<ReturnType<BackgroundExperiencePlayer['snapshot']>|null>(null);
  useEffect(()=>{if(!player){setSnapshot(null);return;}const update=()=>setSnapshot(player.snapshot());update();const timer=setInterval(update,250);return()=>clearInterval(timer);},[player]);
  const update=(work:()=>void)=>{work();if(player)setSnapshot(player.snapshot());};
  return <fieldset className="studio-detail-panel" disabled={!player}>
    <legend>Bakgrundens händelser</legend>
    <div className="flex flex-wrap items-center gap-2">
      {profile.effects.filter(effect=>effect.enabled&&['toggle','once','schedule'].includes(effect.trigger?.mode??'')).map(effect=><button key={effect.id} type="button" className="studio-button" disabled={!playing}
        onClick={()=>update(()=>{player?.trigger(effect.id);})}>{effect.trigger?.mode==='toggle'?'Växla':'Prova'} {profile.zones.find(zone=>zone.id===effect.zoneId)?.label}</button>)}
      {Boolean(profile.experience?.audio.length)&&<button type="button" className="studio-button" disabled={!playing} aria-pressed={snapshot?.audioEnabled??false}
        onClick={()=>update(()=>player?.setAudioEnabled(!snapshot?.audioEnabled))}>{snapshot?.audioEnabled?'Stäng av bakgrundsljud':'Aktivera bakgrundsljud'}</button>}
      {profile.effects.some(effect=>effect.enabled&&effect.kind==='daylight')&&<>
        <button type="button" className="studio-button" disabled={!playing} onClick={()=>update(()=>player?.toggleTimeline())}>{snapshot?.timelinePlaying?'Pausa dagsljus':'Starta dagsljus'}</button>
        <label>Dag → natt<input type="range" aria-label="Bakgrundens tid på dygnet" min="0" max="1" step=".01" value={snapshot?.position??0} onChange={event=>update(()=>player?.seek(event.target.valueAsNumber))}/></label>
      </>}
      <button type="button" className="studio-button" onClick={()=>update(()=>player?.reset())}>Återställ händelser</button>
    </div>
  </fieldset>;
}
