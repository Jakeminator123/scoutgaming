import { useEffect, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from '../../../runtime/navigation';
import { DealerImportAssistant } from './dealer-import-assistant';

// The dealer's Klipp tab: the clip map (children) and Importera mapp (?tool=import), the second step of Lägg till
// klipp. Both stay mounted, so changing between them keeps their separate drafts. The import starts on first use and
// owns one draft of its own, apart from the administrator and OpenClaw conversations.
export default function ClipWorkspace({active=true,dealerId='',base='/admin/dealers',onImportBusyChange,children,registrationBlocked,onRegistered}:{active?:boolean;dealerId?:string;base?:string;onImportBusyChange?:(busy:boolean)=>void;children:ReactNode;registrationBlocked?:boolean;onRegistered?:()=>void}) {
  const router=useRouter(), query=useSearchParams();
  const importing=query.get('tool')==='import', importShown=active&&importing;
  const [importStarted,setImportStarted]=useState(importShown);
  useEffect(()=>{if(importShown)setImportStarted(true);},[importShown]);
  function showMap() {
    const next=new URLSearchParams(location.search);
    next.delete('tool');next.set('flik','klipp');next.set('panel','intake');
    return router.push(`${base}?${next}`);
  }
  return <>
    {importShown&&<div className="dealer-import-tabs"><button type="button" onClick={showMap}>Tillbaka till Ladda upp filer</button></div>}
    <div className="studio-workspace-mount" hidden={!active||importing}>{children}</div>
    <div hidden={!importShown}>{importStarted&&<DealerImportAssistant active={importShown} mode="import" registrationBlocked={registrationBlocked} onRegistered={onRegistered} requestedDealerId={dealerId||query.get('dealer')||''} onBusyChange={onImportBusyChange}/>}</div>
  </>;
}
