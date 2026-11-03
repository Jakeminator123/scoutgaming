import {useEffect,useRef,useState} from 'react';
import {validateProject,type LayerAsset,type StudioProject} from '../../../packages/presentation/contracts/studio-model.mjs';
import {ConfirmDialog} from '../client/admin/components/ui/dialog';
import {requestJson} from './studio-types';

type Plan={allowed:boolean;id:string;planHash:string;expectedRevision:string};
export function LayerAssetDeleteAction({asset,project,disabled,onSaved,onBusyChange}:{asset:LayerAsset;project:StudioProject;disabled:boolean;onSaved:(value:StudioProject)=>void;onBusyChange?:(busy:boolean)=>void}){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[plan,setPlan]=useState<Plan|null>(null);
 const pending=useRef(false),epoch=useRef(0),callbacks=useRef({onSaved,onBusyChange});callbacks.current={onSaved,onBusyChange};
 useEffect(()=>()=>{epoch.current++;callbacks.current.onBusyChange?.(false);},[]);
 useEffect(()=>{setPlan(null);setOpen(false);},[project.revision]);
 async function run(apply=false){
  if(disabled||pending.current||apply&&(!plan||plan.expectedRevision!==project.revision))return;
  const ticket=epoch.current;pending.current=true;setBusy(true);setError('');setOpen(true);callbacks.current.onBusyChange?.(true);
  try{
   const body={id:asset.id,pathname:asset.pathname,sha256:asset.sha256,size:asset.size,expectedRevision:project.revision};
   if(!apply){
    const result=await requestJson<Plan>('/api/layer-assets/delete-check',{method:'POST',body:JSON.stringify(body)});
    if(!result.allowed||result.id!==asset.id||result.expectedRevision!==project.revision||!/^[a-f0-9]{64}$/.test(result.planHash))throw Error('invalid_plan');
    if(ticket===epoch.current)setPlan(result);
   }else{
    const result=await requestJson<{deleted:boolean;id:string;project:StudioProject}>('/api/layer-assets/delete',{method:'POST',body:JSON.stringify({...body,planHash:plan!.planHash})});
    validateProject(result.project);
    if(result.deleted!==true||result.id!==asset.id||!result.project.layerAssetDeletions?.some(row=>row.asset.id===asset.id)
      ||result.project.layerAssets?.some(row=>row.id===asset.id)||result.project.layerAssetTrash?.some(row=>row.asset.id===asset.id))throw Error('invalid_receipt');
    if(ticket===epoch.current){callbacks.current.onSaved(result.project);setOpen(false);}
   }
  }catch{
   if(ticket===epoch.current){setPlan(null);setError(apply?'Raderingen kunde inte bekräftas. Läs om biblioteket innan du försöker igen.':'Raderingen kunde inte förberedas. Läs om biblioteket och försök igen.');}
  }finally{pending.current=false;if(ticket===epoch.current)setBusy(false);callbacks.current.onBusyChange?.(false);}
 }
 return <><button type="button" data-action="delete-layer" disabled={disabled||busy} aria-haspopup="dialog" onClick={()=>void run()}>Radera permanent</button>
  <ConfirmDialog open={open} title={'Radera '+asset.label+'?'} description="Materialet tas bort direkt och kan inte återställas. Spelborden fortsätter med tillåtet reservmaterial eller utan lagret."
   consequences={['Filen städas automatiskt när inga andra ägare eller pågående uppladdningar behöver den. Fryst spelhistorik behålls.']}
   busy={busy} error={error} danger confirmLabel={plan?'Radera permanent':undefined} onConfirm={()=>void run(true)} onCancel={()=>{if(!busy)setOpen(false);}}/>
 </>;
}
