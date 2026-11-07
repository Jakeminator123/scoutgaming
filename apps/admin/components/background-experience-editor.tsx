import {useEffect,useRef,useState} from 'react';
import type {LayerAsset,StudioProject} from '../../../packages/presentation/contracts/studio-model.mjs';
import {normalizeBackgroundAnimationProfile,createBackgroundAnimationProfile,createBackgroundAnimationEffect,BACKGROUND_ANIMATION_EFFECTS,
  type BackgroundAnimationProfile,type BackgroundAnimationKind} from '../../../packages/presentation/contracts/background-animation-profile.mjs';
import {validateMediaStandardV3,type MediaStandardV3} from '../../../packages/presentation/contracts/media-standard-v3.mjs';
import {validateBackgroundExperience,type BackgroundExperience} from '../../../packages/presentation/contracts/background-experience.mjs';
import {measureBackgroundAudio} from '../../../packages/presentation/contracts/background-audio.mjs';
import {DEFAULT_SCENE_SCHEDULE} from '../../../packages/presentation/contracts/background-scene-schedule.mjs';
import {backgroundPanFromFields,type BackgroundPanFields as PanFields} from '../../../packages/presentation/contracts/background-pan.mjs';
import {BackgroundPanFields} from './background-pan-fields';
import {uploadCompositionLayer} from '../lib/studio-composition.mjs';
import {labUrl} from '../lib/lab-url.mjs';
import {layerMediaInspectionMessage} from '../../../packages/presentation/contracts/layer-upload-errors.mjs';
import {AiBackgroundLoopButton,AiBackgroundLoopDialog} from '../client/admin/components/studio/ai-background-loop-dialog';
import {aiLoopFillEffect,readSavedProject,type AiLoopCollected} from '../client/admin/lib/ai-background-loop.mjs';

type Draft={backgroundId:string;manifest:MediaStandardV3|null;profile:BackgroundAnimationProfile};
type Props={value?:BackgroundExperience;assets:LayerAsset[];allowed:string[];defaultId:string|null;disabled:boolean;
  onChange:(value:BackgroundExperience|undefined)=>void;onBusyChange:(busy:boolean)=>void;
  onRegistered:(project:StudioProject,id:string,role:'background'|'background-audio',options:{select:false})=>void};
const fromValue=(value?:BackgroundExperience):Draft|null=>value?{backgroundId:value.backgroundId,manifest:structuredClone(value.sourceManifest),profile:structuredClone(value.profile)}:null;
const jsonFile=async(file:File)=>{if(file.size>65536)throw Error('Metadatafilen får vara högst 64 kB.');return JSON.parse(await file.text());};
const sha=async(file:File)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map(byte=>byte.toString(16).padStart(2,'0')).join('');

export function BackgroundExperienceEditor(props:Props){
  const {value,assets,allowed,defaultId,disabled}=props;
  const [draft,setDraft]=useState<Draft|null>(()=>fromValue(value)),[dirty,setDirty]=useState(false),[selected,setSelected]=useState('');
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[progress,setProgress]=useState('');
  // "Skapa bakgrundsloop" for one motion-clip effect; the dialog lives outside the fieldset so its own fields stay usable.
  const [loopFor,setLoopFor]=useState<{effectId:string;zoneId:string;replaces:boolean}|null>(null);
  const latest=useRef(props),request=useRef<AbortController|null>(null),current=useRef(draft);latest.current=props;current.current=draft;
  useEffect(()=>{if(!dirty)setDraft(fromValue(value));},[value?.versionId,dirty]);
  useEffect(()=>()=>{request.current?.abort();latest.current.onBusyChange(false);},[]);
  useEffect(()=>{
    if(!dirty)return;const guard=(event:Event)=>{event.preventDefault();setError('Använd bakgrundens ändringar i miljöutkastet eller kasta dem innan du lämnar sidan.');};
    const unload=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',unload);window.addEventListener('studio:before-navigate',guard);window.addEventListener('scout:navigate',guard);
    return()=>{window.removeEventListener('beforeunload',unload);window.removeEventListener('studio:before-navigate',guard);window.removeEventListener('scout:navigate',guard);};
  },[dirty]);
  const backgrounds=assets.filter(asset=>asset.role==='background'&&asset.contentType.startsWith('image/')&&allowed.includes(asset.id));
  const source=backgrounds.find(asset=>asset.id===(draft?.backgroundId??defaultId));
  const profile=draft?.profile,zone=profile?.zones.find(row=>row.id===selected)??profile?.zones[0];
  const effect=profile?.effects.find(row=>row.zoneId===zone?.id);
  function change(next:Draft){setDraft(next);setDirty(true);setError('');}
  function editProfile(next:BackgroundAnimationProfile){if(!draft)return;try{change({...draft,profile:normalizeBackgroundAnimationProfile(next)});}catch(cause){setError((cause as Error).message);}}
  function start(){
    if(!source)return;const assetVersion=crypto.randomUUID();
    const manifest:MediaStandardV3={schemaVersion:1,standard:{id:'scoutgaming-media-v3',revision:1},kind:'background',assetVersion,
      sha256:source.sha256,size:source.size,contentType:source.contentType as MediaStandardV3['contentType'],width:source.width,height:source.height,binding:{sceneCanvas:{width:1920,height:1080}}};
    const profile=normalizeBackgroundAnimationProfile({...createBackgroundAnimationProfile({assetVersion,sha256:source.sha256,width:source.width,height:source.height}),schemaVersion:3});
    change({backgroundId:source.id,manifest,profile});
  }
  async function importProfile(file?:File){
    if(!file||disabled||request.current)return;
    const controller=new AbortController();request.current=controller;setBusy(true);latest.current.onBusyChange(true);
    try{
      const raw=await jsonFile(file);if(controller.signal.aborted)return;
      const profile=normalizeBackgroundAnimationProfile(raw.backgroundAnimationProfile??raw);
      const candidates=latest.current.assets.filter(asset=>asset.role==='background'&&latest.current.allowed.includes(asset.id)&&asset.sha256===profile.source.sha256&&asset.width===profile.source.width&&asset.height===profile.source.height);
      const chosen=candidates.find(asset=>asset.id===latest.current.defaultId)??candidates[0];
      if(!chosen)throw Error('Lägg först till exakt samma bakgrundsbild i biblioteket och tillåt den i miljön.');
      change({backgroundId:chosen.id,profile,manifest:draft?.manifest?.assetVersion===profile.source.assetVersion?draft.manifest:null});setSelected(profile.zones[0]?.id??'');
    }catch(cause){if(!controller.signal.aborted)setError((cause as Error).message);}
    finally{request.current=null;setBusy(false);latest.current.onBusyChange(false);}
  }
  async function importManifest(file?:File){
    if(!file||!draft||disabled||request.current)return;
    const controller=new AbortController();request.current=controller;setBusy(true);latest.current.onBusyChange(true);
    try{
      const raw=await jsonFile(file);if(controller.signal.aborted)return;
      const manifest=validateMediaStandardV3(raw);
      if(manifest.kind!=='background'||['assetVersion','sha256','width','height'].some(key=>manifest[key as keyof MediaStandardV3]!==draft.profile.source[key as keyof BackgroundAnimationProfile['source']]))throw Error('Metadatafilen hör till en annan bakgrundsversion. Använd samma källa som animationsprofilen.');
      change({...draft,manifest});
    }catch(cause){if(!controller.signal.aborted)setError((cause as Error).message);}
    finally{request.current=null;setBusy(false);latest.current.onBusyChange(false);}
  }
  function addZone(){
    if(!profile)return;const id=crypto.randomUUID(),zone={id,label:'Ny zon',description:'',rect:[.1,.1,.3,.3] as [number,number,number,number],anchor:[.25,.25] as [number,number]};
    editProfile({...profile,schemaVersion:3,zones:[...profile.zones,zone],effects:[...profile.effects,createBackgroundAnimationEffect('light-glow',id,id)]});setSelected(id);
  }
  function updateEffect(patch:Record<string,unknown>){if(profile&&effect)editProfile({...profile,schemaVersion:3,effects:profile.effects.map(row=>row.id===effect.id?{...row,...patch}:row)});}
  // Panorering is version 3; turning it on the first time starts from the defaults.
  function editPan(fields:Partial<Omit<PanFields,'zoom'>>){
    if(!profile)return;
    try{editProfile({...profile,schemaVersion:3,experience:{...profile.experience!,pan:backgroundPanFromFields(profile.experience?.pan,fields)}});}
    catch(cause){setError((cause as Error).message);}
  }
  function rectangle(index:number,percentage:number){
    if(!profile||!zone||!Number.isFinite(percentage))return;
    const rect=[...zone.rect] as [number,number,number,number];rect[index]=Math.max(index<2?0:.01,Math.min(1,percentage/100));
    if(index<2)rect[index]=Math.min(rect[index],1-rect[index+2]);else rect[index]=Math.min(rect[index],1-rect[index-2]);
    editProfile({...profile,zones:profile.zones.map(row=>row.id===zone.id?{...row,rect,anchor:[rect[0]+rect[2]/2,rect[1]+rect[3]/2]}:row),
      effects:profile.effects.map(row=>row.zoneId===zone.id&&row.clip?{...row,clip:null,enabled:false}:row)});
  }
  const required=[...(profile?.effects??[]).filter(row=>row.clip).map(row=>({id:row.id,label:profile?.zones.find(zone=>zone.id===row.zoneId)?.label??row.id,kind:'video' as const,sha256:row.clip!.sha256,clip:row.clip!,track:undefined})),
    ...(profile?.experience?.audio??[]).map(track=>({id:track.id,label:track.label,kind:'audio' as const,sha256:track.sha256,track,clip:undefined}))];
  function matching(row:typeof required[number]){return assets.find(asset=>asset.sha256===row.sha256&&(row.kind==='audio'
    ?asset.role==='background-audio'&&asset.audio?.durationMs===row.track!.durationMs
    :asset.role==='background'&&asset.video?.hasAudio===false&&asset.video.fps===row.clip!.fps&&Math.abs(asset.video.durationMs-row.clip!.durationMs)<.001&&asset.width===row.clip!.width&&asset.height===row.clip!.height));}
  async function upload(file:File,metadata:Parameters<typeof uploadCompositionLayer>[1]){
    const controller=request.current!;
    return uploadCompositionLayer(file,metadata,{signal:controller.signal,
      post:async(body,signal)=>{const response=await fetch(labUrl('/api/layer-assets/upload'),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
        const result=await response.json(),code=result.code??result.error;if(!response.ok)throw Error(code==='studio_presentation_runtime_update_required'?'Spelservern behöver uppdateras innan dessa bakgrundsfiler kan registreras.':layerMediaInspectionMessage(code)??result.message??'Importen kunde inte sparas.');return result;},
      put:async(...args)=>(await import('@vercel/blob/client')).put(...args),onUploadProgress:event=>setProgress('Överför '+Math.round(event.percentage)+' %'),onCommit:()=>setProgress('Verifierar filen…')});
  }
  async function importMedia(file?:File,row?:typeof required[number]){
    if(!file||!draft||disabled||request.current)return;
    if(file.size<16||file.size>128*1024*1024){setError('Välj en fil under 128 MB.');return;}
    request.current=new AbortController();setBusy(true);latest.current.onBusyChange(true);setError('');setProgress('Kontrollerar filen…');
    try{
      const digest=await sha(file);if(row&&digest!==row.sha256)throw Error('Filen matchar inte händelsens exakta innehåll. Välj den exporterade filen.');
      let metadata:Parameters<typeof uploadCompositionLayer>[1],newTrack;
      if(!row||row.kind==='audio'){
        if(file.type!=='audio/wav'&&file.type!=='audio/x-wav')throw Error('Välj en okomprimerad WAV-fil.');
        const audio=measureBackgroundAudio(new Uint8Array(await file.arrayBuffer()));
        if(row&&Math.abs(audio.durationMs-row.track!.durationMs)>.001)throw Error('Ljudets längd avviker från profilen.');
        if(file.type!=='audio/wav')file=new File([file],file.name,{type:'audio/wav'});
        metadata={role:'background-audio',label:row?.label??file.name.replace(/\.[^.]+$/,'').slice(0,60),width:0,height:0,audio};
        if(!row)newTrack={id:crypto.randomUUID(),label:metadata.label,name:digest+'.wav',sha256:digest,backgroundSha256:draft.profile.source.sha256,durationMs:audio.durationMs,volume:.25,loop:false};
      }else{
        const clip=row.clip!,frames=Math.round(clip.durationMs*clip.fps/1000);
        if(file.type!=='video/mp4')throw Error('Välj det tysta MP4-klippet.');
        metadata={role:'background',label:row.label,width:clip.width,height:clip.height,video:{fps:clip.fps,frames,durationMs:frames/clip.fps*1000,hasAudio:false}};
      }
      const saved=await upload(file,metadata);if(request.current?.signal.aborted)return;
      latest.current.onRegistered(saved.project,saved.id,metadata.role as 'background'|'background-audio',{select:false});
      if(newTrack)editProfile({...draft.profile,schemaVersion:3,experience:{...draft.profile.experience!,audio:[...(draft.profile.experience?.audio??[]),newTrack]}});
      setProgress('Filen är verifierad och registrerad.');
    }catch(cause){if(!request.current?.signal.aborted)setError((cause as Error).message);}
    finally{request.current=null;setBusy(false);latest.current.onBusyChange(false);}
  }
  // The server registered the clip in the library: rebase on the saved project so the file is there, then fill
  // the effect's clip, only if it is still the same background and zone the clip was ordered for.
  async function loopCollected(effectId:string,{assetId,clip}:AiLoopCollected){
    const project=await readSavedProject();
    latest.current.onRegistered(project,assetId,'background',{select:false});
    const now=current.current;
    if(!now)throw Object.assign(Error('Händelseutkastet finns inte längre. Klippet ligger kvar i biblioteket.'),{final:true});
    change({...now,profile:aiLoopFillEffect(now.profile,effectId,clip)});
  }
  const loopZone=loopFor?profile?.zones.find(row=>row.id===loopFor.zoneId):undefined;
  function apply(){
    if(!draft?.manifest)return;
    try{
      const bindings=[...new Map(required.map(row=>{const asset=matching(row);if(!asset)throw Error('Importera alla filer som saknas innan du använder händelserna.');return[row.sha256,{sha256:row.sha256,assetId:asset.id}] as const;})).values()];
      const next=validateBackgroundExperience({schemaVersion:1,versionId:crypto.randomUUID(),backgroundId:draft.backgroundId,sourceManifest:draft.manifest,profile:draft.profile,media:bindings},{assets:latest.current.assets,allowed:latest.current.allowed});
      latest.current.onChange(next);setDirty(false);setError('');
    }catch(cause){setError((cause as Error).message);}
  }
  return <><details className="studio-detail-panel" open={Boolean(value)||undefined}>
    <summary>Bakgrundens händelser{value?' · versionerad':''}</summary>
    <p>Ljus, rörelser och ljud hör till en bestämd bakgrund. De sparas med miljöns version.</p>
    <fieldset disabled={disabled||busy} className="grid min-w-0 gap-3 border-0 p-0">
      {!draft&&<button type="button" className="studio-button" disabled={!source} onClick={start}>Skapa händelser för {source?.label??'en bakgrundsbild'}</button>}
      <label className="studio-field">Importera animationsprofil<input type="file" accept="application/json,.json" onChange={event=>void importProfile(event.target.files?.[0])}/></label>
      {draft&&<>
        <p><strong>{source?.label??'Bakgrunden finns inte bland tillåtna val'}</strong> · profil {profile!.schemaVersion}</p>
        <label className="studio-field">Bakgrundens V3-metadata<input type="file" accept="application/json,.json" onChange={event=>void importManifest(event.target.files?.[0])}/></label>
        {!draft.manifest&&<p role="status">Lägg till V3-metadata för samma bakgrundsversion som profilen.</p>}
        {source&&<div style={{position:'relative',aspectRatio:`${source.width}/${source.height}`,maxWidth:720,overflow:'hidden',borderRadius:10}}>
          <img src={labUrl('/api/layer-assets/'+source.id)} alt={source.label} style={{width:'100%',height:'100%'}}/>
          {profile!.zones.map(row=><button key={row.id} type="button" aria-label={'Välj zon '+row.label} aria-pressed={row.id===zone?.id} onClick={()=>setSelected(row.id)}
            style={{position:'absolute',left:row.rect[0]*100+'%',top:row.rect[1]*100+'%',width:row.rect[2]*100+'%',height:row.rect[3]*100+'%',border:row.id===zone?.id?'3px solid #c5f36b':'1px solid white',background:'rgba(15,23,42,.2)',color:'white',textShadow:'0 1px 3px #000'}}>{row.label}</button>)}
        </div>}
        <button type="button" className="studio-button" disabled={profile!.zones.length>=12} onClick={addZone}>Lägg till zon</button>
        {zone&&<div className="studio-detail-panel grid gap-3">
          <label className="studio-field">Zonens namn<input value={zone.label} maxLength={60} onChange={event=>editProfile({...profile!,zones:profile!.zones.map(row=>row.id===zone.id?{...row,label:event.target.value}:row)})}/></label>
          <label className="studio-field">Vad händer här?<textarea rows={3} value={zone.description??''} maxLength={2000} onChange={event=>editProfile({...profile!,schemaVersion:3,zones:profile!.zones.map(row=>row.id===zone.id?{...row,description:event.target.value}:row)})}/></label>
          <div className="grid grid-cols-2 gap-2">{['Vänster','Överkant','Bredd','Höjd'].map((label,index)=><label className="studio-field" key={label}>{label} %<input type="number" min={index<2?0:1} max="100" step=".1" value={Number((zone.rect[index]*100).toFixed(2))} onChange={event=>rectangle(index,event.target.valueAsNumber)}/></label>)}</div>
          {effect&&<>
            <label className="studio-field">Effekt<select value={effect.kind} onChange={event=>{const kind=event.target.value as BackgroundAnimationKind;
              editProfile({...profile!,schemaVersion:3,zones:profile!.zones.map(row=>row.id===zone.id&&kind==='daylight'?{...row,mask:row.mask??{polygons:[[[0,0],[1,0],[1,1],[0,1]]]}}:row),effects:profile!.effects.map(row=>row.id===effect.id?{...createBackgroundAnimationEffect(kind,zone.id,effect.id),enabled:kind!=='motion-clip'}:row)});}}>{BACKGROUND_ANIMATION_EFFECTS.map(row=><option key={row.kind} value={row.kind}>{row.label}</option>)}</select></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={effect.enabled} onChange={event=>updateEffect({enabled:event.target.checked})}/>Aktiverad</label>
            {effect.kind==='motion-clip'&&!effect.clip&&<p>Importera en profil med rörelseklippets exakta metadata och sedan den tillhörande MP4-filen, eller skapa en loop av zonen med AI.</p>}
            {effect.kind==='motion-clip'&&source&&<div><AiBackgroundLoopButton onOpen={()=>setLoopFor({effectId:effect.id,zoneId:zone.id,replaces:Boolean(effect.clip)})}/></div>}
            {effect.kind!=='motion-clip'&&<label className="studio-field">Styrka<input type="range" min="0" max={BACKGROUND_ANIMATION_EFFECTS.find(row=>row.kind===effect.kind)!.maxIntensity} step=".01" value={effect.intensity} onChange={event=>updateEffect({intensity:event.target.valueAsNumber})}/></label>}
            {effect.kind!=='daylight'&&<label className="studio-field">Utlösning<select value={effect.trigger?.mode??'loop'} onChange={event=>updateEffect({trigger:{mode:event.target.value,initialOn:true,...(event.target.value==='schedule'?{schedule:{...DEFAULT_SCENE_SCHEDULE}}:{})}})}>
              <option value="loop">Löpande</option><option value="toggle">Av/på</option><option value="once">Ett tillfälle</option><option value="schedule">Automatiska tillfällen</option>
            </select></label>}
            {effect.kind==='daylight'&&profile!.experience&&<>
              <label className="studio-field">Tidsförlopp, sekunder<input type="number" min="10" max="86400" value={profile!.experience.timeline.durationSeconds} onChange={event=>editProfile({...profile!,experience:{...profile!.experience!,timeline:{...profile!.experience!.timeline,durationSeconds:event.target.valueAsNumber}}})}/></label>
              <label className="studio-field">Startläge dag → natt<input type="range" min="0" max="1" step=".01" value={profile!.experience.timeline.start} onChange={event=>editProfile({...profile!,experience:{...profile!.experience!,timeline:{...profile!.experience!.timeline,start:event.target.valueAsNumber}}})}/></label>
              {(['autoplay','loop'] as const).map(key=><label className="studio-field" key={key}><input type="checkbox" checked={profile!.experience!.timeline[key]} onChange={event=>editProfile({...profile!,experience:{...profile!.experience!,timeline:{...profile!.experience!.timeline,[key]:event.target.checked}}})}/>{key==='autoplay'?'Starta dagsljus automatiskt':'Upprepa tidsförloppet'}</label>)}
            </>}
            {effect.trigger?.mode==='schedule'&&(['intervalSeconds','jitterPercent','chancePercent'] as const).map(key=><label className="studio-field" key={key}>{({intervalSeconds:'Intervall, sekunder',jitterPercent:'Tidsvariation, %',chancePercent:'Chans per tillfälle, %'})[key]}
              <input type="number" min={key==='intervalSeconds'?1:0} max={key==='intervalSeconds'?86400:key==='jitterPercent'?90:100} value={effect.trigger!.schedule![key]} onChange={event=>{if(Number.isFinite(event.target.valueAsNumber))updateEffect({trigger:{...effect.trigger,schedule:{...effect.trigger!.schedule,[key]:event.target.valueAsNumber}}});}}/></label>)}
          </>}
          <button type="button" className="studio-button" onClick={()=>editProfile({...profile!,zones:profile!.zones.filter(row=>row.id!==zone.id),effects:profile!.effects.filter(row=>row.zoneId!==zone.id)})}>Ta bort zon ur utkastet</button>
        </div>}
        <BackgroundPanFields pan={profile!.experience?.pan} onChange={editPan}/>
        {required.map(row=><div key={row.kind+row.id}><strong>{row.label}</strong> · {matching(row)?'filen matchar':'fil saknas'}
          {!matching(row)&&<input aria-label={'Importera fil till '+row.label} type="file" accept={row.kind==='audio'?'audio/wav,.wav':'video/mp4'} onChange={event=>void importMedia(event.target.files?.[0],row)}/>}</div>)}
        {(profile!.experience?.audio??[]).map(track=><div className="flex flex-wrap gap-2" key={track.id}>
          <label className="studio-field">{track.label} · volym<input type="range" min="0" max="1" step=".01" value={track.volume} onChange={event=>editProfile({...profile!,experience:{...profile!.experience!,audio:profile!.experience!.audio.map(row=>row.id===track.id?{...row,volume:event.target.valueAsNumber}:row)}})}/></label>
          <label className="studio-field">Spela ljud<select value={track.schedule?'schedule':track.loop?'loop':'once'} onChange={event=>editProfile({...profile!,schemaVersion:3,experience:{...profile!.experience!,audio:profile!.experience!.audio.map(row=>row.id===track.id?{...row,loop:event.target.value==='loop',schedule:event.target.value==='schedule'?{...DEFAULT_SCENE_SCHEDULE}:undefined}:row)}})}><option value="once">En gång vid aktivering</option><option value="loop">Upprepa</option><option value="schedule">Automatiska tillfällen</option></select></label>
          {track.schedule&&(['intervalSeconds','jitterPercent','chancePercent'] as const).map(key=><label className="studio-field" key={key}>{({intervalSeconds:'Intervall, sekunder',jitterPercent:'Tidsvariation, %',chancePercent:'Chans, %'})[key]}<input type="number" min={key==='intervalSeconds'?1:0} max={key==='intervalSeconds'?86400:key==='jitterPercent'?90:100} value={track.schedule![key]} onChange={event=>editProfile({...profile!,experience:{...profile!.experience!,audio:profile!.experience!.audio.map(row=>row.id===track.id?{...row,schedule:{...row.schedule!,[key]:event.target.valueAsNumber}}:row)}})}/></label>)}
          <button type="button" className="studio-button" onClick={()=>editProfile({...profile!,experience:{...profile!.experience!,audio:profile!.experience!.audio.filter(row=>row.id!==track.id)}})}>Ta bort ljud ur utkastet</button>
        </div>)}
        {(profile!.experience?.audio.length??0)<4&&<label className="studio-field">Lägg till eget bakgrundsljud<input type="file" accept="audio/wav,.wav" onChange={event=>void importMedia(event.target.files?.[0])}/></label>}
        <div className="flex flex-wrap gap-2"><button type="button" className="studio-button" disabled={!draft.manifest||!dirty} onClick={apply}>Använd i miljöutkast</button>
          <button type="button" className="studio-button" onClick={()=>{setDirty(false);setDraft(fromValue(value));setError('');}}>Kasta händelseändringar</button>
          {value&&<button type="button" className="studio-button" onClick={()=>{try{props.onChange(undefined);setDraft(null);setDirty(false);}catch(cause){setError((cause as Error).message);}}}>Ta bort händelser ur miljöutkast</button>}</div>
        {dirty&&<p role="status">Händelseändringarna är ännu inte inlagda i miljöutkastet.</p>}
      </>}
    </fieldset>
    {progress&&<p role="status">{progress}</p>}{error&&<p role="alert">{error}</p>}
  </details>
  {loopFor&&source&&loopZone&&<AiBackgroundLoopDialog background={{id:source.id,label:source.label,sha256:source.sha256,width:source.width,height:source.height,url:labUrl('/api/layer-assets/'+source.id)}}
    zone={{id:loopZone.id,label:loopZone.label,rect:loopZone.rect}} replaces={loopFor.replaces} onClose={()=>setLoopFor(null)} onCollected={result=>loopCollected(loopFor.effectId,result)}
    onBusyChange={value=>latest.current.onBusyChange(value)}/>}
  </>;
}
