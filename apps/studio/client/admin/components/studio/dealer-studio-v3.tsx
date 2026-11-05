import {useCallback,useEffect,useRef,useState} from 'react';
import {ImagePlus,Layers,Plus,Save,Upload} from 'lucide-react';
import Link from '../../../runtime/navigation';
import {labUrl} from '../../../../lib/lab-url.mjs';
import {uploadNativeVideo} from '../../../../lib/upload-native-video.mjs';
import type {DealerStudioVersion,StudioFraming,StudioMaterial} from '../../../../lib/dealers/dealer-studio-versions.mjs';
import type {StudioMaterialRole,StudioMaterialVersion} from '../../../../lib/dealers/studio-material-versions.mjs';
import {studioVersionCompatibility} from '../../../../lib/dealers/dealer-studio-versions.mjs';
import {validateMediaStandardV3,type MediaStandardV3} from '../../../../../../packages/presentation/contracts/media-standard-v3.mjs';
import type {Workspace} from '../../lib/connected-studio.mjs';
import {holdNavigationDuringUpload} from '../../lib/environment-workspace.mjs';
import {buttonVariants,cn,focusRing} from '../ui/kit';
import {Card,Chip,Note} from '../ui/hub';
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from '../ui/table';
import {environmentHref} from '../../lib/admin-navigation';
import {dealerTemplates} from '../../lib/dealers/dealer-coverage.mjs';
import {studioCheckLabels,studioCheckSummary,studioVersionStatus} from '../../lib/dealers/dealer-studio-status.mjs';
import {AiBackgroundDialog} from './ai-background-dialog';
import {AiChairDialog} from './ai-chair-dialog';
import {StudioMaterialIntake} from './studio-material-intake';

type State={dealer:{id:string;label:string};revision:number|null;versions:DealerStudioVersion[];materials:StudioMaterial[]};
type Draft={requestId:string;title:string;description:string;sourceVersionId?:string;sourceMediaId?:string;framing:StudioFraming;backgroundId?:string;tableId?:string;chairId?:string;manifests?:DealerStudioVersion['manifests']};
const materialRoles=['background','table','chair'] as const;
const materialLabels={background:'Bakgrund',table:'Bordsgrafik',chair:'Stol'};
// A saved version never changes, so its V3 check is computed once per version object, not on every draft keystroke.
const versionChecks=new WeakMap<DealerStudioVersion,{report:ReturnType<typeof studioVersionCompatibility>;summary:ReturnType<typeof studioCheckSummary>}>();
function checksOf(version:DealerStudioVersion) {
  let value=versionChecks.get(version);
  if(!value){const report=studioVersionCompatibility(version);value={report,summary:studioCheckSummary(report)};versionChecks.set(version,value);}
  return value;
}
const blank=():Draft=>({requestId:crypto.randomUUID(),title:'',description:'',framing:{fit:'contain',zoom:1,x:0,y:0}});
const field='min-h-10 w-full rounded-lg border border-sg-border bg-sg-bg px-3 py-2 text-sm text-sg-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sg-mark';
// A text action inside a sentence (Läs in senaste, Ta bort fil): the kit's link button, still a real <button>.
const textAction=cn(buttonVariants({variant:'link'}),'text-[13px]');
const accept='image/png,image/jpeg,image/webp,video/mp4';
const partLabels={source:'Underlag',background:'Bakgrund',table:'Bordsgrafik',chair:'Stol'};
// The four steps of one environment version, in the order the cards below follow.
const steps=[['Underlag','Foto, tyst video eller beskrivning av dealern.'],['Förhandsvisning','Underlaget med valda material, utan chroma-nyckel.'],
  ['Miljö och material','Bakgrund, bordsgrafik och stol.'],['Kontroll','Filerna mot sina V3-manifest. Ett godkännande för spel ges inte här.']] as const;
async function json<T>(url:string,init:RequestInit={}):Promise<T> {
  const response=await fetch(labUrl(url),{credentials:'same-origin',...init});
  const body=await response.json();if(!response.ok)throw Error(body.message??body.error??'Miljöversionerna kunde inte läsas.');return body;
}
function Media({url,type,label,style}:{url:string;type:string;label:string;style?:React.CSSProperties}) {
  return type.startsWith('video/')?<video src={url} aria-label={label} muted loop playsInline controls preload="metadata" className="size-full" style={style}/>:<img src={url} alt={label} className="size-full" style={style}/>;
}

/** What the dealer page needs of an unsaved version: the header's unsaved chip and Spara och publicera, which saves it. */
export type VersionDraftControl={dirty:boolean;valid:boolean;reason:string;save:()=>Promise<{ok:true;sequence:number}|{ok:false;error:string}>};
type Props={onVersionControl?:(control:VersionDraftControl|null)=>void;dealerId:string;workspace:Workspace|null;onChanged:()=>void;intake?:boolean;initialTitle?:string;initialVersion?:string;onDirtyChange?:(dirty:boolean)=>void;onBusyChange?:(busy:boolean)=>void;onSaved?:(version:DealerStudioVersion)=>void};
// `initialVersion` (?version=<id>, from a card under Miljöer) opens with that saved version selected.
// Opening the tab shows the latest saved version (or says there is none); a new version is an explicit choice, Nytt
// underlag. Unsaved means changed from the blank form, never "the form is open" (Jakob 2026-11-05).
export function DealerStudioV3({dealerId,workspace,onChanged,intake=false,initialTitle='',initialVersion='',onDirtyChange,onBusyChange,onSaved,onVersionControl}:Props) {
  const base='/api/forge/'+encodeURIComponent(dealerId)+'/studio';
  const [data,setData]=useState<State|null>(null),[draft,setDraft]=useState<Draft>(()=>({...blank(),title:initialTitle})),[composing,setComposing]=useState(intake);
  const [file,setFile]=useState<File|null>(null),[localUrl,setLocalUrl]=useState(''),[selected,setSelected]=useState(initialVersion);
  const dirty=Boolean(file)||draft.title.trim()!==initialTitle.trim()||Boolean(draft.description.trim())||Boolean(draft.sourceVersionId||draft.backgroundId||draft.tableId||draft.chairId)
    ||Object.keys(draft.manifests??{}).length>0||draft.framing.fit!=='contain'||draft.framing.zoom!==1||draft.framing.x!==0||draft.framing.y!==0;
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[progress,setProgress]=useState<number|null>(null);
  const [materialBusy,setMaterialBusy]=useState(false);
  const running=useRef<AbortController|null>(null),input=useRef<HTMLInputElement>(null),uploaded=useRef<{file:File;id:string}|null>(null);
  const load=useCallback(async(signal?:AbortSignal)=>{const next=await json<State>(base,{signal});if(next.dealer?.id!==dealerId)throw Error('Underlaget hör inte till vald dealer. Läs in senaste och försök igen.');if(!signal?.aborted)setData(next);return next;},[base,dealerId]);
  useEffect(()=>{const controller=new AbortController();void load(controller.signal).catch(e=>{if(!controller.signal.aborted)setError(e.message);});return()=>{controller.abort();running.current?.abort();};},[load]);
  useEffect(()=>{if(!file){setLocalUrl('');return;}const url=URL.createObjectURL(file);setLocalUrl(url);return()=>URL.revokeObjectURL(url);},[file]);
  useEffect(()=>{
    if(!dirty)return;
    const unload=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    const guard=(event:Event)=>{event.preventDefault();setError('Spara versionen eller kasta utkastet innan du lämnar sidan.');};
    window.addEventListener('beforeunload',unload);window.addEventListener('studio:before-navigate',guard);window.addEventListener('scout:navigate',guard);
    return()=>{window.removeEventListener('beforeunload',unload);window.removeEventListener('studio:before-navigate',guard);window.removeEventListener('scout:navigate',guard);};
  },[dirty]);
  useEffect(()=>busy||materialBusy?holdNavigationDuringUpload(window,setError):undefined,[busy,materialBusy]);
  const locked=busy||materialBusy;
  useEffect(()=>{onBusyChange?.(locked);},[locked,onBusyChange]);
  useEffect(()=>{onDirtyChange?.(dirty);},[dirty,onDirtyChange]);
  useEffect(()=>()=>onDirtyChange?.(false),[onDirtyChange]);
  // A change opens the form; saving or discarding closes it and shows the latest saved version again.
  function draftChanged(value:boolean){setComposing(value||intake);}
  function startNew(){if(locked||running.current||dirty)return;clear();setComposing(true);}
  function change(patch:Partial<Draft>){if(locked||running.current)return;setDraft(value=>({...value,...patch,requestId:crypto.randomUUID()}));draftChanged(true);setSelected('');setNotice('');}
  function choose(next?:File){
    if(!next||locked||running.current)return;
    if(!accept.split(',').includes(next.type)||next.size<16||next.size>(next.type.startsWith('image/')?3.9*1024*1024:128*1024*1024)) {
      setError('Välj PNG, JPEG eller WebP under 3,9 MB, eller tyst MP4 under 128 MB.');return;
    }
    const {source:oldManifest,...manifests}=draft.manifests??{};
    setFile(next);uploaded.current=null;setError('');change({title:draft.title||next.name.replace(/\.[^.]+$/,''),sourceVersionId:undefined,sourceMediaId:undefined,manifests});
  }
  function clear(){if(locked||running.current)return;setDraft({...blank(),title:initialTitle});setFile(null);uploaded.current=null;draftChanged(false);setSelected('');setError('');if(input.current)input.current.value='';}
  async function save():Promise<{ok:true;sequence:number}|{ok:false;error:string}>{
    if(!data||running.current||locked)return {ok:false,error:'En sparning eller uppladdning pågår redan.'};
    const controller=new AbortController();running.current=controller;setBusy(true);setError('');setNotice('');
    try {
      let body:Draft&{expectedRevision:number|null}={...draft,expectedRevision:data.revision};
      if(file?.type.startsWith('video/')) {
        if(uploaded.current?.file!==file){
          const result=await uploadNativeVideo(file,{dealerId,eventId:'idle.ready',kind:'idle',role:'alternative',situation:'',label:draft.title,notes:'Studio V3 · referens, inte godkänd för spel'},file.type,
            {signal:controller.signal,onUploadProgress:event=>setProgress(Math.round(event.percentage))});
          uploaded.current={file,id:result.id};onChanged();
        }
        body={...body,sourceMediaId:uploaded.current!.id};
      }
      const form=file?.type.startsWith('image/')?new FormData():null;
      if(form){form.set('metadata',JSON.stringify(body));form.set('file',file!);}
      const result=await json<{version:DealerStudioVersion;revision:number}>(base,{method:'POST',signal:controller.signal,
        ...(form?{body:form}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
      if(result.version?.id!==draft.requestId||!Number.isSafeInteger(result.revision)||result.revision<1)throw Error('Underlaget kunde inte bekräftas. Ditt utkast finns kvar; läs in senaste innan du försöker igen.');
      setData(previous=>previous&&({...previous,revision:result.revision,versions:[...previous.versions.filter(v=>v.id!==result.version.id),result.version]}));
      setSelected(result.version.id);draftChanged(false);setFile(null);uploaded.current=null;setDraft({...blank(),title:initialTitle});
      setNotice(intake?'Underlaget är sparat. Inga nya klipp har genererats. Fortsätt till dealerns klipp när du är redo.':`Version ${result.version.sequence} sparad som kandidat. Se kontrollen i steg 4.`);
      onSaved?.(result.version);onChanged();
      return {ok:true,sequence:result.version.sequence};
    }catch(cause){if(!controller.signal.aborted)setError((cause as Error).message);return {ok:false,error:(cause as Error).message};}
    finally{running.current=null;setBusy(false);setProgress(null);}
  }
  // Spara och publicera (dealer-release.tsx) saves a changed, valid version too, and says exactly why it does not.
  const hasContent=Boolean(file||draft.sourceVersionId||draft.description.trim()||materialRoles.some(role=>draft[(role+'Id') as 'backgroundId'|'tableId'|'chairId']));
  const invalid=!data?'miljöversionerna är inte inlästa':locked?'en uppladdning pågår':!draft.title.trim()?'namn saknas':!hasContent?'underlag saknas: välj en fil, skriv en beskrivning eller välj material':'';
  const saveRef=useRef(save);saveRef.current=save;
  useEffect(()=>{if(!intake)onVersionControl?.({dirty,valid:!invalid,reason:invalid,save:()=>saveRef.current()});},[dirty,invalid,intake,onVersionControl]);
  useEffect(()=>()=>onVersionControl?.(null),[onVersionControl]);
  // The environments that allow the dealer: the placement editor opens the first; none yet means Miljöer's list.
  const templates=workspace?dealerTemplates(workspace.project,dealerId):[];
  const latest=data?.versions.reduce<DealerStudioVersion|undefined>((last,row)=>!last||row.sequence>last.sequence?row:last,undefined);
  const shownId=selected||(!composing&&!dirty?latest?.id??'':'');
  const version=data?.versions.find(v=>v.id===shownId),source=version?.source??data?.versions.find(v=>v.id===draft.sourceVersionId)?.source;
  const framing=version?.framing??draft.framing;
  const sourceUrl=localUrl||(source?.kind==='image'?labUrl(base+'/'+(version?.id??draft.sourceVersionId)+'/image'):source?.kind==='video'?labUrl('/api/videos/'+source.id):'');
  const background=version?.background??data?.materials.find(row=>row.id===draft.backgroundId);
  const table=version?.table??data?.materials.find(row=>row.id===draft.tableId);
  const chair=version?.chair??data?.materials.find(row=>row.id===draft.chairId);
  const sourceType=file?.type??source?.contentType??'';
  const materialUrl=(role:StudioMaterialRole,material:StudioMaterial)=>labUrl(version?base+'/'+version.id+'/'+role:'kind' in material&&material.kind==='studio-material'?base+'/materials/'+material.id:'/api/layer-assets/'+material.id);
  function removeManifest(role:string){const next={...draft.manifests};delete next[role as keyof typeof next];change({manifests:next});}
  function chooseMaterial(role:StudioMaterialRole,id:string){const next={...draft.manifests},item=data?.materials.find(row=>row.id===id);delete next[role];
    if(item&&'manifest' in item&&item.manifest)next[role]=item.manifest;change({[role+'Id']:id||undefined,manifests:next});}
  function materialSaved({material,revision}:{material:StudioMaterialVersion;revision:number}){
    setData(value=>value&&({...value,revision,materials:[...value.materials.filter(row=>row.id!==material.id),material]}));
    setDraft(value=>{const manifests={...value.manifests};delete manifests[material.role];if(material.manifest)manifests[material.role]=material.manifest;
      return {...value,requestId:crypto.randomUUID(),[material.role+'Id']:material.id,manifests};});draftChanged(true);setNotice('Materialversionen är sparad och vald i ditt utkast.');
  }
  function plane(role:'table'|'chair',material:StudioMaterial|undefined|null){
    const manifest=(version?.manifests??draft.manifests)?.[role],transform=manifest?.binding.transform;
    if(!material||!transform)return null;
    return <svg aria-label={materialLabels[role]+' i underlagsvyn'} className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 1920 1080"><image href={materialUrl(role,material)} width={material.width} height={material.height} transform={'matrix('+transform.join(' ')+')'}/></svg>;
  }
  function copyVersion(row:DealerStudioVersion){if(locked||dirty)return;setDraft({requestId:crypto.randomUUID(),title:row.title,description:row.description,sourceVersionId:row.id,
    framing:{...row.framing},backgroundId:row.background?.id,tableId:row.table?.id,chairId:row.chair?.id,manifests:row.manifests});setSelected('');setFile(null);draftChanged(true);setNotice('Ändra kopian och spara en ny version. Originalversionen behålls.');}
  async function readManifest(file?:File){
    if(!file||locked)return;
    try{if(file.size>32768)throw Error('Metadatafilen är för stor.');const manifest:MediaStandardV3=validateMediaStandardV3(JSON.parse(await file.text()));
      const role=manifest.kind.startsWith('dealer-')?'source':manifest.kind;
      change({manifests:{...draft.manifests,[role]:manifest}});setError('');
    }catch(cause){setError((cause as Error).message);}
  }
  // Under the dealer page template (dealer-hub.tsx) the versions are a section: an <h2> with its chip beside it and the
  // page gutters, no page header of its own.
  return <section className={intake?'grid min-w-0 gap-4':'grid w-full min-w-0 gap-5 px-8 pb-5 max-md:px-4'} aria-label={intake?'Underlag':'Dealerns miljöversioner'}>
    {!intake&&<div className="grid gap-3"><div className="flex flex-wrap items-start justify-between gap-3"><div className="grid min-w-0 max-w-3xl gap-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h2 className="m-0 text-[16px] font-semibold">Dealerns miljöversioner</h2><Chip tone="accent">Standard V3</Chip></div>
      <p className="m-0 text-[13px] text-sg-muted">En miljöversion (V3) är dealerns underlag med bakgrund, bordsgrafik och stol, kontrollerade mot V3. Varje sparning blir en ny version med eget nummer, och en sparad version ändras aldrig. En ny version är en kandidat: den är inte godkänd och används inte i något spelbord.</p></div>
      <button type="button" className={buttonVariants()} data-action="new-version" disabled={locked||dirty} onClick={startNew}><Plus aria-hidden="true"/>Nytt underlag</button></div>
      <ol aria-label="Steg för en miljöversion" className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 xl:grid-cols-4">{steps.map(([title,text],index)=><li key={title} className="rounded-[10px] border border-sg-border bg-sg-surface px-3 py-2"><strong className="block text-sm">{index+1} · {title}</strong><span className="text-xs text-sg-muted">{text}</span></li>)}</ol></div>}
    {error&&<div role="alert"><Note tone="warn">{error} <button type="button" className={textAction} disabled={locked} onClick={()=>void load().then(()=>setError('Senaste versionerna är inlästa. Ditt utkast finns kvar.')).catch(e=>setError(e.message))}>Läs in senaste</button></Note></div>}
    {notice&&<p role="status" className="m-0 text-sm text-sg-ok">{notice}</p>}
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(300px,0.85fr)_minmax(0,1.4fr)]">
      <Card title={!intake?(version?'1 · Sparat underlag':'1 · Underlag'):version?'Sparat underlag':'Foto, tyst video eller beskrivning'} aside={version&&<Chip>{studioVersionStatus.label}</Chip>}>
        {version?<div className="grid gap-4"><h3 className="m-0">{version.title}</h3><p className="m-0 whitespace-pre-wrap text-sm text-sg-muted">{version.description||'Ingen beskrivning.'}</p><p className="m-0 text-xs text-sg-muted">Sparad version {version.sequence} kan inte ändras. Utgå från den eller välj Nytt underlag för att göra en ny version.</p><button type="button" className={buttonVariants({variant:'primary'})} disabled={locked||dirty} onClick={()=>copyVersion(version)}>Utgå från denna version</button></div>:!intake&&!composing&&!dirty?<p className="m-0 text-sm text-sg-muted" data-empty="no-version">{data?'Dealern har ingen sparad miljöversion. Välj Nytt underlag för att börja med ett foto, en tyst video eller en beskrivning.':'Läser miljöversionerna…'}</p>:<fieldset disabled={locked||!data} className="m-0 grid min-w-0 gap-4 border-0 p-0">
          {!intake&&<label className="grid gap-1.5 text-sm">Namn<input className={field} value={draft.title} maxLength={120} placeholder={`Till exempel ${data?.dealer.label??'dealern'} · lugn vila`} onChange={e=>change({title:e.target.value})}/></label>}
          <label className="grid gap-1.5 text-sm">Beskrivning<textarea autoFocus={intake} className={field} rows={4} value={draft.description} maxLength={2000} placeholder="Ansikte, hår, kläder och uttryck. Beskriv vad som ska bevaras." onChange={e=>change({description:e.target.value})}/></label>
          <p className="m-0 text-xs text-sg-muted">Skriv en beskrivning, välj en fil eller kombinera båda.</p>
          <div tabIndex={0} role="group" aria-label="Klistra in eller släpp underlag" className={cn('rounded-[10px] border border-dashed border-sg-border bg-sg-bg p-5 text-center',focusRing)}
            onPaste={e=>{const item=[...e.clipboardData.files][0];if(item){e.preventDefault();choose(item);}}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();choose(e.dataTransfer.files[0]);}}>
            <ImagePlus className="mx-auto mb-2 size-7 text-sg-muted" aria-hidden="true"/><p className="m-0 text-sm">Släpp ett foto eller en tyst video här</p><p className="mb-3 mt-1 text-xs text-sg-muted">Du kan också klistra in med Ctrl + V.</p>
            <input ref={input} type="file" accept={accept} aria-label="Välj dealerfoto eller video" className="sr-only" onChange={e=>choose(e.target.files?.[0])}/><button type="button" className={buttonVariants()} onClick={()=>input.current?.click()}><Upload aria-hidden="true"/>Välj fil</button>
            {file&&<div className="mt-3 grid gap-2"><p className="m-0 break-all text-xs text-sg-muted">{file.name} · {(file.size/1024/1024).toFixed(1)} MB</p><button type="button" className={cn(textAction,'justify-self-center')} onClick={()=>{if(locked||running.current)return;setFile(null);uploaded.current=null;if(input.current)input.current.value='';const {source,...manifests}=draft.manifests??{};change({sourceVersionId:undefined,sourceMediaId:undefined,manifests});}}>Ta bort fil</button></div>}
          </div>
          <details><summary className="cursor-pointer text-sm font-medium">Bildutsnitt</summary><div className="mt-3 grid gap-3">
            <label className="grid gap-1 text-sm">Anpassning<select className={field} value={draft.framing.fit} onChange={e=>change({framing:{...draft.framing,fit:e.target.value as StudioFraming['fit']}})}><option value="contain">Visa hela bilden</option><option value="cover">Fyll bildytan</option></select></label>
            {(['zoom','x','y'] as const).map(key=><label key={key} className="grid gap-1 text-sm">{{zoom:'Storlek',x:'Vågrätt läge',y:'Lodrätt läge'}[key]}<input type="range" min={key==='zoom'?1:-.5} max={key==='zoom'?2:.5} step=".01" value={draft.framing[key]} onChange={e=>change({framing:{...draft.framing,[key]:Number(e.target.value)}})}/></label>)}
          </div></details>
          {!intake&&<details><summary className="cursor-pointer text-sm font-medium">V3-metadata och kompatibilitet</summary><p className="text-xs text-sg-muted">V3 är materialstandarden. Varje fil och dealer har dessutom en egen version. Importera manifestet som hör till filen; kompatibiliteten kontrolleras separat.</p>
            <input type="file" accept="application/json,.json" aria-label="Importera V3-manifest" onChange={e=>void readManifest(e.target.files?.[0])}/>
            {Object.entries(draft.manifests??{}).map(([role,value])=><p key={role} className="break-all text-xs text-sg-muted">{role} · {value.assetVersion} <button type="button" className={textAction} onClick={()=>removeManifest(role)}>Ta bort metadata för {role}</button></p>)}
          </details>}
          <div className="flex flex-wrap gap-2"><button type="button" className={buttonVariants({variant:'primary'})} disabled={!draft.title.trim()||!file&&!draft.sourceVersionId&&!draft.description.trim()&&!materialRoles.some(role=>draft[(role+'Id') as 'backgroundId'|'tableId'|'chairId'])} onClick={()=>void save()}><Save aria-hidden="true"/>{busy?progress===null?'Sparar…':`Överför ${progress} %`:intake?'Spara underlag':'Spara ny version'}</button><button type="button" className={buttonVariants({variant:'ghost'})} disabled={!dirty} onClick={clear}>Kasta utkast</button></div>
          <p className="m-0 text-xs text-sg-muted">Ingen generering beställs när du sparar. Videon ska sakna ljudspår. Originalet bevaras. En version ger inget tal och publicerar inget spelbord.</p>
        </fieldset>}
      </Card>
      <div className="grid gap-5"><Card title={intake?'Förhandsvisning':'2 · Förhandsvisning'} aside={<Chip>{version?`Version ${version.sequence}`:composing||dirty?'Utkast':'Ingen version'}</Chip>}>
        <p className="m-0 mb-2 text-sm font-medium">Underlag – utan chroma-nyckel</p>
        <div className="relative aspect-video overflow-hidden rounded-[10px] bg-sg-ink" role="group" aria-label="Förhandsvisning av underlaget utan chroma-nyckel">
          {background&&<Media url={materialUrl('background',background)} type={background.contentType} label={background.label} style={{position:'absolute',objectFit:'cover'}}/>}
          {plane('chair',chair)}{sourceUrl?<div className="absolute inset-y-0 left-[30%] w-[40%] overflow-hidden"><Media url={sourceUrl} type={sourceType} label={version?.title??draft.title??'Underlag'} style={{objectFit:framing.fit,transform:`translate(${framing.x*100}%,${framing.y*100}%) scale(${framing.zoom})`}}/></div>:!table&&!chair?<div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-sg-side-text"><ImagePlus className="size-10" aria-hidden="true"/>{draft.description?'Din beskrivning är klar att sparas som underlag.':'Ditt foto eller din video visas här.'}</div>:null}{plane('table',table)}
        </div><p className="mb-0 mt-3 text-xs text-sg-muted">Underlaget visas som filen är, ovanpå valda material: en grön bakgrund i filen tas inte bort här. Bildutsnittet ändrar inte originalet eller dealerns kalibrering i spel.</p>
      </Card>
      {!intake&&<Card title="3 · Miljö och material" aside={<Layers className="size-4 text-sg-muted" aria-hidden="true"/>}>
        <p className="mb-3 mt-0 text-xs text-sg-muted">{version?'En sparad version har låsta materialval. Utgå från versionen för att byta material.':'Välj bakgrund, bordsgrafik och stol, eller lägg till nytt material. En del som inte är vald står som Ej verifierad i kontrollen.'}</p>
        <div className="grid gap-3 sm:grid-cols-2">{materialRoles.map(role=><label key={role} className="grid gap-1.5 text-sm">{materialLabels[role]}<select aria-label={materialLabels[role]} className={field} disabled={locked||Boolean(version)} value={version?.[role]?.id??draft[role+'Id' as 'backgroundId'|'tableId'|'chairId']??''} onChange={e=>chooseMaterial(role,e.target.value)}><option value="">Inget valt</option>{version?.[role]&&!data?.materials.some(row=>row.id===version[role]?.id)&&<option value={version[role]!.id}>{version[role]!.label} · sparad version</option>}{data?.materials.filter(row=>row.role===role).map(row=><option key={row.id} value={row.id}>{row.label}</option>)}</select></label>)}</div>
        {([['table',table],['chair',chair]] as const).map(([role,item])=>item&&<div key={role} className="mt-3 flex items-center gap-3 rounded-[10px] border border-sg-border p-2"><div className="h-16 w-28 shrink-0 overflow-hidden rounded bg-sg-bg"><Media url={materialUrl(role,item)} type={item.contentType} label={item.label} style={{objectFit:'contain'}}/></div><p className="m-0 text-xs text-sg-muted">{item.label}<br/>{(version?.manifests??draft.manifests)?.[role]?.binding.transform?'Visas enligt materialets sparade placering. Fysisk passning är inte godkänd.':'Placering saknas: materialet har ingen miljöbindning och visas utan placering.'}</p></div>)}
        {data&&<div className="mt-4 flex flex-wrap items-start gap-2"><StudioMaterialIntake dealerId={dealerId} revision={data.revision} disabled={locked||Boolean(version)} onSaved={materialSaved} onBusyChange={setMaterialBusy} onRefresh={async()=>{await load();}}/>
          <AiChairDialog label="Skapa stol med AI" dealers={[{id:dealerId,label:data.dealer.label,revision:data.revision}]} dealerId={dealerId} tableId={draft.manifests?.table?.binding.tableId??null}
            disabled={locked||Boolean(version)} onBusyChange={setMaterialBusy} onSaved={materialSaved}/></div>}
        <div className="mt-4 flex flex-wrap items-center gap-2"><AiBackgroundDialog disabled={locked} project={workspace?.project??null} inventory={workspace?.inventory??null} onBusyChange={setMaterialBusy} onRegistered={()=>{onChanged();void load().catch(e=>setError(e.message));}}/>
          {templates[0]?<Link className={buttonVariants()} href={environmentHref(templates[0].id,{dealer:dealerId,...(version?{version:version.id}:{})})+'#lager'}>Öppna i Lager och placering{templates.length>1?` · ${templates[0].label}`:''}</Link>
            :<Link className={buttonVariants()} href={environmentHref()}>Till Miljöer</Link>}</div>
      </Card>}</div>
    </div>
    {!intake&&<Card title="4 · Kontroll" aside={version&&<Chip>{studioVersionStatus.label}</Chip>}>
      {!version?<p className="m-0 text-sm text-sg-muted">Välj en sparad version nedan, eller spara ditt utkast, för att se kontrollen av filerna.</p>:<>
      <p className="mt-0 text-sm text-sg-muted">Version {version.sequence} är en kandidat. {studioVersionStatus.detail} Ett godkännande för spel ges inte här.</p>
      <h3 className="mb-1 mt-4 text-sm font-semibold">Tekniska kontroller</h3><p className="mt-0 text-xs text-sg-muted">Varje fil jämförs med sitt V3-manifest. Placering och fysisk passning granskas separat.</p>
      <Table label="Tekniska kontroller per del"><TableHeader><TableRow><TableHead>Del</TableHead><TableHead>Materialversion</TableHead><TableHead>Kontroll</TableHead></TableRow></TableHeader><TableBody>
        {(['source','background','table','chair'] as const).map(role=>{const item=version[role],manifest=version.manifests?.[role],report=checksOf(version).report[role];return <TableRow key={role} className="align-top hover:bg-transparent"><th scope="row" className="px-3 py-2.5 text-left align-top font-medium">{partLabels[role]}</th>
          <TableCell className="max-w-[260px] break-all align-top font-mono text-xs">{manifest?.assetVersion??(item&&'id' in item?item.id:item?.sha256.slice(0,16))??'Saknas'}{item&&<details className="mt-1 font-sans text-sg-muted"><summary className={cn('cursor-pointer rounded',focusRing)}>Filens identitet</summary><code className="break-all font-mono">{item.sha256}</code></details>}</TableCell>
          <TableCell className="align-top"><Chip tone={studioCheckLabels[report.status].tone} dot>{studioCheckLabels[report.status].label}</Chip><ul className="mb-0 mt-2 pl-4 text-xs text-sg-muted">{report.checks.filter(row=>row.status!=='passed').map(row=><li key={row.id}>{row.detail}</li>)}</ul></TableCell></TableRow>;})}
      </TableBody></Table></>}
    </Card>}
    {!intake&&<Card title="Sparade miljöversioner" aside={<span className="text-xs text-sg-muted">{data?.versions.length??0} sparade</span>}>
      {!data?<p className="text-sm text-sg-muted">Läser miljöversionerna…</p>:!data.versions.length?<p className="text-sm text-sg-muted">Din första version visas här när du sparar.</p>:<><p className="mb-3 mt-0 text-xs text-sg-muted">Välj en version för att se den i stegen ovan. Alla versioner är kandidater.</p><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[...data.versions].reverse().map(row=>{const summary=checksOf(row).summary;return <button type="button" key={row.id} aria-pressed={shownId===row.id} disabled={locked||dirty} onClick={()=>{setSelected(row.id);setNotice('');}} className={cn('rounded-[10px] border p-4 text-left transition-colors hover:bg-sg-hover disabled:opacity-50',focusRing,shownId===row.id?'border-sg-mark bg-sg-hover':'border-sg-border bg-sg-surface')}>
        <div className="mb-2 flex items-center justify-between gap-2"><Chip>Version {row.sequence}</Chip><span className="text-xs text-sg-muted">{new Date(row.createdAt).toLocaleDateString('sv-SE')}</span></div><strong className="text-sm">{row.title}</strong><p className="mb-0 mt-1 line-clamp-2 text-xs text-sg-muted">{row.description||({image:'Foto',video:'Videoreferens'}[row.source?.kind??'image'])}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2"><Chip>{studioVersionStatus.label}</Chip><Chip tone={summary.tone} dot>Kontroll: {summary.label}</Chip></div>
      </button>;})}</div></>}
    </Card>}
  </section>;
}
