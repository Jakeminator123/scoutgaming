/** Local playback preferences. These buttons do not edit the frozen environment. */
export function mountBackgroundExperienceControls(document,experience,{onEffects,onAudio}={}){
  const host=document.getElementById('hud-bottom');if(!host||!experience)return()=>{};
  const panel=document.createElement('details'),summary=document.createElement('summary'),row=document.createElement('div');
  panel.className='background-experience-controls';summary.textContent='Bakgrund';row.className='choice-row';panel.append(summary,row);
  function toggle(label,initial,onChange){
    let enabled=initial;const button=document.createElement('button');button.type='button';
    const paint=()=>{button.textContent=label+': '+(enabled?'på':'av');button.setAttribute('aria-pressed',String(enabled));};
    paint();button.onclick=()=>{enabled=!enabled;paint();onChange?.(enabled);};row.append(button);
  }
  toggle('Bakgrundseffekter',true,onEffects);
  if(experience.profile.experience?.audio.length)toggle('Bakgrundsljud',false,onAudio);
  host.append(panel);return()=>panel.remove();
}
