import {useEffect,useState} from 'react';
import Link from '../../../runtime/navigation';
import type {LayerAsset,StudioLane} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import {labUrl} from '../../../../lib/lab-url.mjs';
import {Chip,Empty,Note} from '../ui/hub';
import {Button,Loading,buttonVariants,cn,focusRing,plural} from '../ui/kit';
import {V3_STATUS,dealerEnvironmentHref,laneVersionMatch,v3Environments,versionChecks,type DealerStudioState} from '../../lib/scenes/v3-environments.mjs';

type Dealer={id:string;label:string};
export type DealerStudios={status:'idle'|'loading'|'ready';states:DealerStudioState[];failed:Dealer[];reload:()=>void};

async function readStudio(dealerId:string,signal:AbortSignal):Promise<DealerStudioState> {
  const response=await fetch(labUrl('/api/forge/'+encodeURIComponent(dealerId)+'/studio'),{credentials:'same-origin',signal});
  const body=await response.json().catch(()=>({}));
  if(!response.ok||body?.dealer?.id!==dealerId)throw Error(body?.message??'Dealerns miljöer kunde inte läsas.');
  return body;
}

/** Each dealer's measured environments (Dealer Studio versions) and material, read while the page is shown. */
export function useDealerStudios({active,dealers,refreshKey}:{active:boolean;dealers:readonly Dealer[];refreshKey:string|number}):DealerStudios {
  const [status,setStatus]=useState<DealerStudios['status']>('idle'),[states,setStates]=useState<DealerStudioState[]>([]),[failed,setFailed]=useState<Dealer[]>([]);
  const [attempt,setAttempt]=useState(0);
  const ids=dealers.map(row=>row.id).join('\n');
  useEffect(()=>{
    if(!active||!ids)return;
    const controller=new AbortController();setStatus(current=>current==='ready'?current:'loading');
    void Promise.allSettled(dealers.map(row=>readStudio(row.id,controller.signal))).then(results=>{
      if(controller.signal.aborted)return;
      setStates(results.flatMap(result=>result.status==='fulfilled'?[result.value]:[]));
      setFailed(dealers.filter((_,index)=>results[index].status==='rejected'));setStatus('ready');
    });
    return()=>controller.abort();
  },[active,ids,refreshKey,attempt]);
  return {status:ids?status:'ready',states:ids?states:[],failed:ids?failed:[],reload:()=>setAttempt(value=>value+1)};
}

/** Miljöer › the measured environments (V3), one card per saved version, opening the dealer's Miljö tab. */
export function V3EnvironmentList({dealers,active,refreshKey}:{dealers:readonly Dealer[];active:boolean;refreshKey:string|number}) {
  const studios=useDealerStudios({active,dealers,refreshKey});
  const rows=v3Environments(studios.states);
  return <section className="grid gap-3" aria-labelledby="v3-environments-title">
    <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 id="v3-environments-title" className="m-0 text-[16px] font-semibold">Uppmätta miljöer</h2>
      <span className="text-[12.5px] text-sg-muted">Standard V3 · en version per dealer och sparning</span></div>
    {studios.failed.length>0&&<Note tone="warn">{plural(studios.failed.length,'dealer','dealers')} kunde inte läsas: {studios.failed.map(row=>row.label).join(', ')}. <Button variant="link" onClick={studios.reload}>Läs om</Button></Note>}
    {studios.status!=='ready'?<Loading label="Läser dealernas miljöer…" rows={2}/>
      :rows.length?<div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3" role="list" aria-label="Uppmätta miljöer">{rows.map(row=>{const status=V3_STATUS[row.status];
        return <Link key={row.dealerId+':'+row.id} role="listitem" href={row.href} className={cn('group grid gap-2 rounded-[10px] border border-sg-border bg-sg-surface p-4 text-sg-text no-underline transition-colors duration-200 hover:border-sg-faint motion-reduce:transition-none',focusRing)}>
          <span className="flex items-center justify-between gap-2"><span className="truncate font-semibold group-hover:underline">{row.title}</span><Chip tone={status.tone} dot>{status.label}</Chip></span>
          <span className="text-[12.5px] text-sg-muted">{row.dealerLabel} · version {row.sequence}</span>
        </Link>;})}</div>
      :<Empty chip={null} title="Inga uppmätta miljöer ännu" text="En uppmätt miljö sparas under Dealer › Miljö: dealerunderlag, bakgrund, bordsgrafik och stol, kontrollerade mot standard V3."
        action={<Link className={buttonVariants({variant:'secondary'})} href="/admin/dealers">Till dealers</Link>}/>}
  </section>;
}

const matchText={same:'Samma fil som versionen',different:'Avsteg: miljön använder en annan fil',unset:'Avsteg: miljön har inget valt',missing:'Versionen har ingen',['not-in-v2']:'Finns inte i äldre miljöer'};
/** Lager och placering opened from a measured version: the version's parts with their V3 check, and where this
 *  older environment departs from it. Placement here is set by hand, which is always a departure from the measured binding. */
export function V3VersionReference({dealerId,versionId,lane,assets}:{dealerId:string;versionId:string;lane:StudioLane;assets:readonly LayerAsset[]}) {
  const dealers=[{id:dealerId,label:dealerId}];
  const studios=useDealerStudios({active:true,dealers,refreshKey:versionId});
  const state=studios.states[0],version=state?.versions.find(row=>row.id===versionId);
  if(studios.status!=='ready')return <Loading label="Läser den uppmätta versionen…" rows={1}/>;
  if(!version)return <Note tone="warn">Den uppmätta versionen kunde inte läsas. <Link href={dealerEnvironmentHref(dealerId)} className="font-semibold text-inherit">Till dealerns miljö</Link>.</Note>;
  const checks=versionChecks(version),match=laneVersionMatch(lane,assets,version),status=V3_STATUS[checks.status];
  return <section className="grid gap-3 rounded-lg border border-sg-border p-4" aria-label="Uppmätt version">
    <div className="flex flex-wrap items-center justify-between gap-2"><span className="grid"><strong>{version.title}</strong><span className="text-[12.5px] text-sg-muted">{state.dealer.label} · version {version.sequence}</span></span>
      <span className="flex items-center gap-2"><Chip tone={status.tone} dot>{status.label}</Chip><Link className={buttonVariants({variant:'ghost',size:'sm'})} href={dealerEnvironmentHref(dealerId,version.id)}>Visa versionen</Link></span></div>
    <ul className="m-0 grid list-none gap-1.5 p-0 text-[13px]" aria-label="Versionens delar">{checks.parts.map(part=>{const tone=V3_STATUS[part.status],row=match.find(item=>item.part===part.part);
      return <li key={part.part} className="flex flex-wrap items-center justify-between gap-2 border-t border-sg-line-2 pt-1.5 first:border-t-0 first:pt-0">
        <span>{part.label}{row?.measured?<span className="text-sg-muted"> · {row.measured}</span>:null}</span>
        <span className="flex items-center gap-2">{row&&<span className={row.state==='different'||row.state==='unset'?'text-sg-warn':'text-sg-muted'}>{matchText[row.state]}</span>}<Chip tone={tone.tone}>{tone.label}</Chip></span>
      </li>;})}</ul>
    <p className="m-0 text-[12.5px] text-sg-muted">Avsteg: placeringen i en äldre miljö sätts för hand och följer inte versionens uppmätta bindning. Spelborden använder den äldre miljön tills de flyttats till en uppmätt.</p>
  </section>;
}
