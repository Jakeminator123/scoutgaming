'use client';
import {useRef,useState} from 'react';
import {Crosshair} from 'lucide-react';
import type {VideoEntry,VideoInventory} from '../../lib/connected-studio.mjs';
import type {StudioProject} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import type {ClipFitDescription,ClipFitState} from '../../../../../../packages/presentation/contracts/clip-fit-status.mjs';
import {clipsToFit,clipsToRefit,dealerBase,describeFit,fitMeasurable,measureClipFit,measureClipsFit,type FitResult} from '../../lib/clip-fit.mjs';
import {Badge,Button,plural,type Tone} from '../ui/kit';

// Klippassning in the clip map: what the saved fit says and the button that measures it again. Missing or
// deviating fits are warnings; the clip stays playable. Measurement gives no visual approval.
export const FIT_TONE:Record<ClipFitState,Tone>={'not-applicable':'',missing:'warn',stale:'warn',deviating:'warn',ok:'ok'};
export const FIT_LABEL:Record<ClipFitState,string>={'not-applicable':'Ingen passning',missing:'Passning saknas',stale:'Passning inaktuell',deviating:'Avviker',ok:'Passning ok'};

export function ClipFitStatus({description}:{description:ClipFitDescription|null|undefined}) {
  if(!description||description.state==='not-applicable')return null;
  return <span className="inline-flex flex-wrap items-center gap-2" data-fit-state={description.state}>
    <Badge tone={FIT_TONE[description.state]} dot title={description.summary}>{FIT_LABEL[description.state]}</Badge>
    <span className="text-xs text-sg-muted">{description.summary}</span>
  </span>;
}
export function ClipFitWarning({description}:{description:ClipFitDescription|null|undefined}) {
  if(!description?.warning)return null;
  return <p role="note" className="m-0 text-xs text-sg-amber" data-fit-warning={description.state}>{description.warning}{description.advice?' '+description.advice:''}</p>;
}

// Per clip in the detail panel: status, warning and Mät passning / Mät om passning.
export function ClipFitAction({video,baseId=null,disabled=false,onMeasured,onTimed,onBusyChange,fetchImpl}:{video:VideoEntry|undefined;baseId?:string|null;disabled?:boolean;onMeasured?:(result:FitResult)=>void;onTimed?:(video:VideoEntry)=>void;onBusyChange?:(busy:boolean)=>void;fetchImpl?:typeof fetch}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false);
  if(!video)return null;
  const description=describeFit(video,{baseId});
  if(description.state==='not-applicable')return null;
  const measurable=fitMeasurable(video);
  async function measure(){
    if(lock.current||disabled||!video)return;
    lock.current=true;setBusy(true);setError('');onBusyChange?.(true);
    // A speltid saved on the way is kept even when the fit then fails, so the card never holds a stale revision.
    try{onMeasured?.(await measureClipFit(video,{...(fetchImpl?{fetchImpl}:{}),baseId,onTiming:onTimed}));}
    catch(cause){setError((cause as Error)?.message||'Passningen kunde inte mätas.');}
    finally{lock.current=false;setBusy(false);onBusyChange?.(false);}
  }
  return <div className="grid gap-1.5" data-clip-fit="">
    <span className="inline-flex flex-wrap items-center gap-2">
      <ClipFitStatus description={description}/>
      {measurable&&<Button size="sm" data-action="measure-fit" disabled={disabled||busy} onClick={()=>void measure()}><Crosshair aria-hidden="true"/>{busy?'Mäter passning…':description.state==='missing'?'Mät passning':'Mät om passning'}</Button>}
    </span>
    <ClipFitWarning description={description}/>
    {error&&<span role="alert" className="text-xs text-sg-danger">{error}</span>}
  </div>;
}

// For the dealer: measure every clip whose fit is missing or stale, or every clip again (after a new base loop).
export function DealerFitAction({inventory,project,dealerId,disabled=false,onDone,fetchImpl}:{inventory:VideoInventory|null|undefined;project:StudioProject|null|undefined;dealerId:string;disabled?:boolean;onDone?:(result:{measured:FitResult[];timed:VideoEntry[];inventory:VideoInventory|null})=>void;fetchImpl?:typeof fetch}) {
  const [progress,setProgress]=useState<{done:number;total:number}|null>(null);
  const [failed,setFailed]=useState<{id:string;label:string;message:string}[]>([]);
  const [summary,setSummary]=useState('');
  const lock=useRef(false);
  const {baseId}=dealerBase(project,inventory,dealerId);
  const pending=clipsToFit(inventory,dealerId),all=clipsToRefit(inventory,dealerId);
  const deviating=(inventory?.videos??[]).filter(video=>video.classification?.dealerId===dealerId&&describeFit(video,{baseId}).state==='deviating').length;
  async function run(videos:VideoEntry[]){
    if(lock.current||disabled||!videos.length)return;
    lock.current=true;setFailed([]);setSummary('');setProgress({done:0,total:videos.length});
    try{
      const result=await measureClipsFit(videos,{...(fetchImpl?{fetchImpl}:{}),baseId,onProgress:({done,total})=>setProgress({done,total})});
      setFailed(result.failed);
      setSummary(plural(result.measured.length,'passning','passningar')+' uppmätta'+(result.failed.length?', '+plural(result.failed.length,'klipp','klipp')+' kunde inte mätas.':'.'));
      if(result.measured.length||result.timed.length)onDone?.({measured:result.measured,timed:result.timed,inventory:result.inventory});
    }finally{lock.current=false;setProgress(null);}
  }
  if(!all.length)return null;
  return <div className="grid gap-1.5" data-dealer-fit="">
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button size="sm" data-action="measure-fits" disabled={disabled||Boolean(progress)||pending.length===0} onClick={()=>void run(pending)}><Crosshair aria-hidden="true"/>{progress?`Mäter ${progress.done}/${progress.total}…`:`Mät passningar (${pending.length})`}</Button>
      <Button size="sm" variant="ghost" data-action="measure-all-fits" disabled={disabled||Boolean(progress)} onClick={()=>void run(all)} title="Mät alla klipp igen, till exempel efter en ny grundloop">Mät om alla ({all.length})</Button>
      {!progress&&pending.length===0&&<span className="text-xs text-sg-muted">Alla klipp har passning.{deviating?` ${plural(deviating,'klipp avviker','klipp avviker')} från dealerns ram; se kortet.`:''}</span>}
    </span>
    {progress&&<p role="status" className="m-0 text-xs text-sg-muted">{progress.done} av {progress.total} klar. Spelmotorn mäter ett klipp i taget.</p>}
    {summary&&<p role="status" className="m-0 text-xs text-sg-muted">{summary}</p>}
    {failed.length>0&&<ul role="alert" className="m-0 grid gap-0.5 pl-4 text-xs text-sg-danger">{failed.map(row=><li key={row.id}>{row.label}: {row.message}</li>)}</ul>}
  </div>;
}
