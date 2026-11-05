import {useRef,useState} from 'react';
import {Button,Footnote} from '../ui/kit';
import type {StandardAppearance} from '../../../../../../packages/presentation/contracts/standard-appearance.mjs';

type Preview={reference:StandardAppearance;expectedRevision:string;previewToken:string;summary:{company:string;game:string;dealer:string};current:StandardAppearance|null;writeReady:boolean};
const endpoint='/studio/api/admin/standard-appearance';
const errorText=(code:string)=>code==='studio_presentation_runtime_update_required'?'Väntar på spelmotorns uppdatering. Kontrollera igen när uppdateringen är klar.':code==='studio_conflict'?'Underlaget ändrades. Kontrollera standarden igen.':'Det här spelet kan inte användas som standard. Publicera ett aktuellt materialval med dealern Jakob eller Paow, godkänt material och standardval.';
export function StandardAppearanceChoice({operatorId,roomId,disabled,onChanged}:{operatorId:string;roomId:string;disabled:boolean;onChanged:()=>void}) {
  const [preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const pending=useRef(false);
  async function run(apply:boolean) {
    if(pending.current||disabled)return;
    pending.current=true;setBusy(true);setMessage('');
    try {
      const response=await fetch(apply?endpoint:endpoint+'?'+new URLSearchParams({operatorId,roomId}),apply?{
        method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({reference:preview?.reference,expectedRevision:preview?.expectedRevision,previewToken:preview?.previewToken}),
      }:{cache:'no-store'});
      const value=await response.json();
      if(!response.ok)throw Error(errorText(value.code??value.error));
      if(apply){setPreview(null);setMessage('Standardmaterialvalet är sparat. Det används för nya blackjackspel.');onChanged();}
      else setPreview(value);
    }catch(error){setPreview(null);setMessage(error instanceof Error?error.message:'Standarden kunde inte bekräftas.');}
    finally{pending.current=false;setBusy(false);}
  }
  return <div className="mt-4 rounded-xl border border-sg-border p-4">
    <h3 className="m-0 text-sm font-semibold">Standard för nya spel</h3>
    <Footnote>Det publicerade materialvalet kan bli gemensam standard för nya blackjackspel. Befintliga spel behåller sina val.</Footnote>
    {preview?<><p className="text-sm">{preview.summary.company} · {preview.summary.game} · {preview.summary.dealer}</p>
      <Button disabled={disabled||busy||!preview.writeReady} onClick={()=>void run(true)}>{preview.writeReady?'Använd som standard':'Väntar på spelmotorns uppdatering'}</Button>
      {!preview.writeReady&&<Button disabled={disabled||busy} onClick={()=>void run(false)}>Kontrollera igen</Button>}</>
      :<Button disabled={disabled||busy} onClick={()=>void run(false)}>{busy?'Kontrollerar…':'Kontrollera som standard'}</Button>}
    {message&&<p role="status" className="mb-0 text-sm">{message}</p>}
  </div>;
}
