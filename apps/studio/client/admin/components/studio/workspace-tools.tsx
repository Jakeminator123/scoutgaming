import {useEffect,useState} from 'react';
import {ControlRepliesPage} from '../../../../components/control-replies-page';
import {ControlOpenClawChat} from '../../../../components/control-openclaw-chat';
import type {StudioProject} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import type { ConnectionStatus } from '../../../../components/studio-types';
import type { VideoInventory } from '../../../../../../packages/presentation/contracts/media-inventory.mjs';
import {studioNavigationContextFromQuery} from '../../../../lib/studio-navigation.mjs';
import {labUrl} from '../../../../lib/lab-url.mjs';
import {buttonVariants} from '../ui/kit';

type Workspace={project:StudioProject;videos:VideoInventory;status:ConnectionStatus;connectedLane:boolean};
// Dealer tools mounted under Röst och tal. `overrides` supplies the dealer the nav owns.
export function WorkspaceTool({section,overrides={}}:{section:'replies'|'dealer-agent';overrides?:Record<string,string>}){
  const [data,setData]=useState<Workspace|null>(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();setData(null);setError('');
    void (async()=>{try{
      const response=await fetch(labUrl('/api/admin/workspace/'+encodeURIComponent(section)),{credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
      if(!response.ok)throw Error([401,403].includes(response.status)?'Logga in som nivå 1 för att öppna verktyget.':'Uppgifterna kunde inte läsas. Dina sparade uppgifter är kvar.');
      const value=await response.json();
      if(!value.project?.revision||!Array.isArray(value.project.dealers)||!Array.isArray(value.videos?.videos)||value.status?.configured!==true)throw Error('Serverns svar kunde inte verifieras.');
      if(!controller.signal.aborted)setData(value);
    }catch(cause){if(!controller.signal.aborted)setError((cause as Error).message);}})();
    return()=>controller.abort();
  },[section,attempt]);
  // A tool is a section of its dealer tab: the kit's notice and button, no page of its own.
  if(error)return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-sg-danger-bg px-3.5 py-2.5 text-[13px] text-sg-danger"><p className="m-0 flex-1">{error}</p><button type="button" className={buttonVariants()} onClick={()=>setAttempt(value=>value+1)}>Försök igen</button></div>;
  if(!data)return <p role="status" className="m-0 text-[13px] text-sg-muted">Läser sparade uppgifter…</p>;
  const q=new URLSearchParams(location.search);for(const [key,value] of Object.entries(overrides))q.set(key,value);
  const get=(key:string)=>q.get(key)||undefined;
  const common={initialProject:data.project,initialVideos:data.videos,initialStatus:data.status,initialDealerId:get('dealer'),
    initialLaneId:get('composition')??get('lane'),initialOperatorId:get('operator'),initialTableId:get('table'),
    initialEventId:get('event'),initialVariantId:get('variant'),initialSituation:get('situation'),connectedLane:data.connectedLane};
  let content;
  switch(section){
    case 'replies':content=<ControlRepliesPage dealers={data.project.dealers} initialDealerId={get('dealer')} initialCategory={get('category')} initialNavigationContext={studioNavigationContextFromQuery(q)}/>;break;
    case 'dealer-agent':content=<ControlOpenClawChat {...common}/>;break;
  }
  return <div className="admin-workspace-tool">{content}</div>;
}
