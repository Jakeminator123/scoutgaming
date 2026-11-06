import {useEffect,useState,type ReactNode} from 'react';
import Link from '../../../runtime/navigation';
import {HubPage,Tabs,Card,Chip,KV} from '../ui/hub';
import {buttonVariants,textLinkClass} from '../ui/kit';
import {adminSystemTabs} from '../../lib/admin-navigation';
import {Administration,AgentModelsPanel} from './connected-services';
import {ResourceConnections} from './resource-connections';

// System: drift, AI-agenter, integration and beroenden. Spelarkonton and Scoutgamings personal live under
// Konton. The internal lobby is a secondary link in the page header; the tab row and a quiet note per tab sit
// in the page template, and each tab's tools are sections under it (no second heading, no own primary).
// Visited tabs stay mounted so the native forms keep their drafts.
export function SystemPage({active,tab}:{active:boolean;tab:string}) {
  const [visited,setVisited]=useState<string[]>([tab]);
  useEffect(()=>{if(active)setVisited(current=>current.includes(tab)?current:[...current,tab]);},[active,tab]);
  const panel=(id:string,content:ReactNode)=>visited.includes(id)?<div key={id} className="admin-tab-panel" hidden={tab!==id}>{content}</div>:null;
  const notes:Record<string,ReactNode>={
    drift:'Spelstatus, kortlekar och spelintegritet för alla bolags spelbord.',
    agenter:'OpenAI-nyckelns läge och vilken modell varje AI-agent använder.',
    integration:<>API-nycklar och testsession. Varje nyckel hör till ett bolag; du väljer bolaget när du skapar nyckeln. Personers åtkomst hanteras under <Link href="/admin/companies" className={textLinkClass}>Bolag och spelbord</Link>, på bolagets flik Team.</>,
  };
  return <HubPage wide eyebrow="Scoutgaming" title="System" intro="Drift, AI-agenter, integration och beroenden."
    actions={<a className={buttonVariants()} href="/admin/lobby" title="Alla bolags spelbord, även pausade. Bakom inloggning.">Intern lobby</a>}
    tabs={<Tabs items={adminSystemTabs} active={tab}/>} note={notes[tab]}>
    {panel('drift',<Administration group="operations"/>)}
    {panel('agenter',<div className="grid gap-4"><OpenAiCard active={active&&tab==='agenter'}/><AgentModelsPanel/></div>)}
    {panel('integration',<Administration group="partners"/>)}
    {panel('beroenden',<ResourceConnections embedded/>)}
  </HubPage>;
}

// OPENAI_API_KEY is read by the clip-upload proposal (dealer-import-model.mjs), the assistant and Skapa med AI.
// GET /studio/api/openclaw/admin now says whether it is configured (true/false, never the value).
export function OpenAiCard({active}:{active:boolean}) {
  const [state,setState]=useState<{status:'loading'}|{status:'ready';configured:boolean|null}|{status:'error'}>({status:'loading'});
  useEffect(()=>{
    if(!active||state.status!=='loading')return;
    const controller=new AbortController();
    void (async()=>{
      try{
        const response=await fetch('/studio/api/openclaw/admin',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{accept:'application/json'},signal:controller.signal});
        const value=await response.json().catch(()=>null);
        if(controller.signal.aborted)return;
        if(!response.ok)setState({status:'error'});
        else setState({status:'ready',configured:typeof value?.openaiKeyConfigured==='boolean'?value.openaiKeyConfigured:null});
      }catch{if(!controller.signal.aborted)setState({status:'error'});}
    })();
    return()=>controller.abort();
  },[active,state.status]);
  return <Card title="OpenAI" aside="Används av klippuppladdningens förslag, assistenten och Skapa med AI">
    <KV items={[['Nyckel',state.status==='loading'?'Läser…':state.status==='error'?<Chip tone="warn">oklart · svaret uteblev</Chip>:state.configured===null?<Chip tone="warn">oklart · svaret saknar uppgiften</Chip>:state.configured?<Chip tone="ok" dot>konfigurerad</Chip>:<Chip tone="danger" dot>saknas</Chip>],['Var','I driftmiljön; nyckeln visas aldrig i Admin']]}/>
  </Card>;
}
