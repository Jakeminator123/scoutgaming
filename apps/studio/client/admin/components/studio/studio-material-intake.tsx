import {useEffect,useRef,useState} from 'react';
import {Upload} from 'lucide-react';
import {labUrl} from '../../../../lib/lab-url.mjs';
import {validateMediaStandardV3,type MediaStandardV3} from '../../../../../../packages/presentation/contracts/media-standard-v3.mjs';
import type {StudioMaterialRole,StudioMaterialVersion} from '../../../../lib/dealers/studio-material-versions.mjs';
import {Dialog} from '../ui/dialog';
import {buttonVariants,textLinkClass} from '../ui/kit';
import {fieldClass} from '../ui/form';

// Fields and labels from the kit (form.tsx), like the other Admin dialogs.
const labelClass='grid gap-1.5 text-[13px] font-semibold',fileClass='text-[13px] font-normal text-sg-muted file:mr-3 file:h-9 file:cursor-pointer file:rounded-lg file:border file:border-sg-border file:bg-sg-surface file:px-3 file:text-sg-text';
const roles:Record<StudioMaterialRole,string>={background:'Bakgrund',table:'Bordsgrafik',chair:'Stol'};
// `initialRole`: the kind the dialog opens with (Material's filter: Bakgrund, Bordsgrafik or Stol).
export function StudioMaterialIntake({dealerId,revision,disabled,initialRole='background',onSaved,onBusyChange,onRefresh}:{dealerId:string;revision:number|null;disabled:boolean;
  initialRole?:StudioMaterialRole;onSaved:(value:{material:StudioMaterialVersion;revision:number})=>void;onBusyChange:(busy:boolean)=>void;onRefresh:()=>Promise<void>}){
  const [open,setOpen]=useState(false),[role,setRole]=useState<StudioMaterialRole>(initialRole),[label,setLabel]=useState('');
  const [file,setFile]=useState<File|null>(null),[manifest,setManifest]=useState<MediaStandardV3|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const request=useRef<AbortController|null>(null),key=useRef(crypto.randomUUID()),mounted=useRef(true),busyCallback=useRef(onBusyChange);
  busyCallback.current=onBusyChange;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;request.current?.abort();busyCallback.current(false);};},[]);
  useEffect(()=>{busyCallback.current(open);},[open]);
  function changed(){key.current=crypto.randomUUID();setError('');}
  function close(){if(busy)return;setOpen(false);setFile(null);setManifest(null);setLabel('');changed();}
  async function readManifest(value?:File){
    if(!value)return;setBusy(true);
    try{if(value.size>32768)throw Error('Metadatafilen är för stor.');const next=validateMediaStandardV3(JSON.parse(await value.text()));
      if(!['background','table','chair'].includes(next.kind))throw Error('Välj metadata för bakgrund, bordsgrafik eller stol.');
      if(mounted.current){setManifest(next);setRole(next.kind as StudioMaterialRole);changed();}
    }catch(cause){if(mounted.current)setError((cause as Error).message);}
    finally{if(mounted.current)setBusy(false);}
  }
  async function save(){
    if(!file||!label.trim()||busy||request.current)return;
    const controller=new AbortController();request.current=controller;setBusy(true);setError('');
    try{
      const form=new FormData();form.set('file',file);form.set('metadata',JSON.stringify({requestId:key.current,expectedRevision:revision,label,role,...(manifest?{manifest}:{})}));
      const response=await fetch(labUrl('/api/forge/'+encodeURIComponent(dealerId)+'/studio/materials'),{method:'POST',credentials:'same-origin',body:form,signal:controller.signal});
      const value=await response.json();if(!response.ok)throw Error(value.message??value.error??'Materialet kunde inte sparas.');
      if(!mounted.current)return;onSaved(value);setOpen(false);setFile(null);setManifest(null);setLabel('');changed();
    }catch(cause){if(!controller.signal.aborted&&mounted.current)setError((cause as Error).message);}
    finally{request.current=null;if(mounted.current)setBusy(false);}
  }
  return <><button type="button" className={buttonVariants()} disabled={disabled} onClick={()=>{setRole(initialRole);setOpen(true);}}><Upload aria-hidden="true"/>Lägg till material</button>
    <Dialog open={open} title="Ny materialversion" description="Spara bakgrund, bordsgrafik eller stol som en egen version. Originalet och transparensen behålls. Materialet väljs i ditt utkast."
      busy={busy} ariaBusy={busy} onClose={close} footer={<button type="button" className={buttonVariants({variant:'primary'})} disabled={busy||!file||!label.trim()} onClick={()=>void save()}>{busy?'Sparar…':'Spara materialversion'}</button>}>
      <fieldset disabled={busy} className="m-0 grid min-w-0 gap-4 border-0 p-0">
        <label className={labelClass}>Typ<select aria-label="Materialtyp" className={fieldClass} value={role} onChange={e=>{setRole(e.target.value as StudioMaterialRole);setManifest(null);changed();}}>{Object.entries(roles).map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></label>
        <label className={labelClass}>Namn<input aria-label="Materialnamn" className={fieldClass} value={label} maxLength={120} onChange={e=>{setLabel(e.target.value);changed();}}/></label>
        <label className={labelClass}>Bild<input type="file" className={fileClass} aria-label="Materialbild" accept="image/png,image/jpeg,image/webp" onChange={e=>{const next=e.target.files?.[0];if(!next)return;
          if(next.size>3.9*1024*1024||next.size<16||!['image/png','image/jpeg','image/webp'].includes(next.type)){setFile(null);setManifest(null);changed();setError('Välj PNG, JPEG eller WebP under 3,9 MB.');return;}setFile(next);setManifest(null);setLabel(value=>value||next.name.replace(/\.[^.]+$/,''));changed();}}/></label>
        <label className={labelClass}>V3-metadata, om det finns<input type="file" className={fileClass} aria-label="Materialets V3-manifest" accept="application/json,.json" onChange={e=>void readManifest(e.target.files?.[0])}/></label>
        {manifest&&<p className="m-0 break-all text-xs text-sg-muted">Materialversion {manifest.assetVersion} · {roles[role]} <button type="button" className={textLinkClass+' border-0 bg-transparent p-0'} onClick={()=>{setManifest(null);changed();}}>Ta bort metadata</button></p>}
        {error&&<p role="alert" className="m-0 text-sm text-sg-danger">{error} <button type="button" className={textLinkClass+' border-0 bg-transparent p-0'} onClick={()=>void onRefresh().then(()=>setError('Senaste versionen är inläst. Din bild finns kvar.')).catch(cause=>setError(cause.message))}>Uppdatera versioner</button></p>}
      </fieldset>
    </Dialog></>;
}
