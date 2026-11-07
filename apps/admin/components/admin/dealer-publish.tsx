'use client';

// Spara och publicera på dealerns alla flikar (dealer-release.mjs): en handling som gör om lobbybilden när
// grundloopen bytts och publicerar varje öppet spelbord som använder dealern, bolag för bolag. Dealerns sidor sparar
// varje ändring direkt, så knappen har inget eget utkast att spara. Knappen syns alltid: aktiv när något finns att
// publicera, annars gråad med orsaken (R3). Publiceringen visar konsekvensen först (R9). Dialogen är kitets och
// står i verktygsytan.
import {useCallback,useEffect,useId,useMemo,useRef,useState} from 'react';
import Link from '../../client/runtime/navigation';
import {Button,cn,focusRing} from '../../client/admin/components/ui/kit';
import {Chip} from '../../client/admin/components/ui/hub';
import {Dialog} from '../../client/admin/components/ui/dialog';
import type {Tone} from '../../client/admin/components/ui/kit';
import {createStudioClient,type Workspace} from '../../client/admin/lib/connected-studio.mjs';
import {createLobbyMedia,describeLobbyMedia} from '../../client/admin/lib/lobby-media.mjs';
import {readRoomRelease,roomReleaseAreas,roomReleaseBlocker} from '../../client/admin/lib/room-release.mjs';
import {runBlockerAction} from '../../client/admin/lib/blocker-view.mjs';
import type {StudioProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {Btn} from '../portal/ui';
import {dealerPublishState,dealerReleaseRooms,dealerReleaseUnknownOutcome,prepareDealerRelease,runDealerRelease,type DealerDraftControl,type DealerReleaseFailure,type DealerReleasePlan,
  type DealerReleasePlanRoom,type DealerReleaseRead,type DealerReleaseResult,type DealerReleaseRoom,type DealerReleaseStep} from './dealer-release.mjs';
import {ToolSurface} from './tool-surface';
import './admin-overview.css';

type Phase='preparing'|'failed'|'review'|'publishing'|'done';
export type DealerPublishProps={dealerId:string;dealerName:string;workspace:Workspace|null;
  /** Sidans eget hinder (ett öppet formulär, en pågående åtgärd); tomt när knappen kan användas. */
  blockedBy?:string;
  /** Lobbybilden gjordes om: sidans projekt byts mot det nya. */
  onProject?:(project:StudioProject)=>void;
  /** Medan dialogen jämför och publicerar tar sidan inga ändringar. */
  onHold?:(held:boolean)=>void;
  /** Något mättes eller publicerades: sidan läser registret igen när dialogen stängs. */
  onChanged?:()=>void};

const linkClass=cn('inline-flex items-center gap-0.5 rounded font-semibold text-sg-accent-text no-underline hover:underline',focusRing);
const stateChip:Record<DealerReleasePlanRoom['state'],[string,Tone]>={ready:['Redo','ok'],blocked:['Hinder','danger'],unchanged:['Inget att publicera',''],own:['Egna ändringar','warn'],error:['Kunde inte läsas','danger']};
const resultChip:Record<DealerReleaseResult['state'],[string,Tone]>={publishing:['Publicerar…','info'],reading:['Läser…','info'],published:['Publicerat','ok'],live:['Publicerat','ok'],
  own:['Egna ändringar kvar','warn'],pending:['Inte publicerat','warn'],failed:['Inget publicerades','danger'],changed:['Ändrat','warn'],stopped:['Stoppat','']};
const unknownOutcome=(result?:DealerReleaseResult)=>result?.state==='failed'&&dealerReleaseUnknownOutcome(result.failure);
/** Lobbybilden behöver göras om när grundloopen saknar en, eller har bytts sedan den gjordes. */
function lobbyStale(workspace:Workspace|null,dealerId:string){
  if(!workspace)return null;
  const media=describeLobbyMedia(workspace.project,workspace.inventory,dealerId);
  return media.base&&['missing','stale'].includes(media.status)?media:null;
}

/** Spelbordens jämförelse med det publicerade, läst igen när projektet ändras. Null medan den läses. */
function usePublishedReads(rooms:DealerReleaseRoom[],revision:string,refresh:number){
  const [reads,setReads]=useState<{room:DealerReleaseRoom;read:DealerReleaseRead}[]|null>(null);
  const key=JSON.stringify([revision,refresh,rooms.map(row=>row.roomId)]);
  const latest=useRef(rooms);latest.current=rooms;
  useEffect(()=>{
    setReads(null);
    const list=latest.current;
    if(!revision||!list.length)return;
    const controller=new AbortController();
    void (async()=>{
      const rows:{room:DealerReleaseRoom;read:DealerReleaseRead}[]=[];
      for(const room of list){
        if(controller.signal.aborted)return;
        try{rows.push({room,read:await readRoomRelease({operatorId:room.operatorId,roomId:room.roomId,signal:controller.signal})});}
        catch{if(controller.signal.aborted)return;rows.push({room,read:{ok:false,status:0,error:'Jämförelsen kunde inte läsas.'}});}
      }
      if(!controller.signal.aborted)setReads(rows);
    })();
    return()=>controller.abort();
  },[key,revision]);
  return reads;
}

/** Dialogens kontroll: allt är redan sparat, så det enda som kan vänta är lobbybilden ur den sparade grundloopen. */
function savedControl({dealerId,workspace,blockedBy,onProject,hold}:{dealerId:string;workspace:Workspace;blockedBy:string;onProject?:(project:StudioProject)=>void;hold:(value:boolean)=>void}):DealerDraftControl{
  const project=workspace.project;
  return {dealerId,dirty:false,unsaved:false,revision:project.revision,blockedBy,hold,compareRevision:async()=>{},
    saveForPublish:async({signal,onStep=()=>{}})=>{
      onStep({step:'save',state:'done',text:'Allt är sparat.'});
      const media=lobbyStale(workspace,dealerId);
      if(!media?.base)return {ok:true,saved:false,revision:project.revision,lobby:{state:'current',text:''}};
      onStep({step:'lobby',state:'running',text:'Gör lobbybilden ur grundloopen… (upp till cirka 2 minuter)'});
      try{
        const result=await createLobbyMedia(project,media.base,{signal});
        onProject?.(result.project);
        onStep({step:'lobby',state:'done',text:'Lobbybilden är klar.'});
        return {ok:true,saved:false,revision:result.project.revision,lobby:{state:'created',text:'Lobbybilden är klar.'}};
      }catch(cause){
        if(signal?.aborted)throw cause;
        const text=cause instanceof Error?cause.message:'Lobbybilden kunde inte göras.';
        onStep({step:'lobby',state:'warning',text:'Lobbybilden kunde inte göras: '+text+' Publiceringen fortsätter; lobbyn visar dealerns namn.'});
        return {ok:true,saved:false,revision:project.revision,lobby:{state:'failed',text}};
      }
    }};
}

export function DealerPublish({dealerId,dealerName,workspace,blockedBy='',onProject,onHold,onChanged}:DealerPublishProps) {
  const [open,setOpen]=useState(false),[phase,setPhase]=useState<Phase>('preparing');
  const [steps,setSteps]=useState<Partial<Record<DealerReleaseStep['step'],DealerReleaseStep>>>({});
  const [plan,setPlan]=useState<DealerReleasePlan|null>(null),[stopped,setStopped]=useState('');
  const [failure,setFailure]=useState<DealerReleaseFailure|null>(null);
  const [results,setResults]=useState<Record<string,DealerReleaseResult>>({}),[runError,setRunError]=useState('');
  const [fixing,setFixing]=useState(''),[refresh,setRefresh]=useState(0);
  const lock=useRef(false),abort=useRef<AbortController|null>(null),held=useRef(false),touched=useRef(false);
  const holdRef=useRef(onHold);holdRef.current=onHold;
  const hint=useId();
  const hold=useCallback((value:boolean)=>{held.current=value;holdRef.current?.(value);},[]);
  // Leaving the page releases the page's hold.
  useEffect(()=>()=>{abort.current?.abort();if(held.current)holdRef.current?.(false);},[]);
  const {eligible,skipped}=useMemo(()=>dealerReleaseRooms(workspace?.catalog,dealerId),[workspace?.catalog,dealerId]);
  const reads=usePublishedReads(eligible,workspace?.project.revision??'',refresh);
  const known=Boolean(workspace?.project.dealers.some(row=>row.id===dealerId));
  const button=!workspace?{enabled:false,reason:'Läser dealern…'}:!known?{enabled:false,reason:'Dealern finns inte i projektet.'}
    :dealerPublishState({eligible:eligible.length,reads,lobby:Boolean(lobbyStale(workspace,dealerId)),blockedBy});
  const rooms=workspace?.catalog.administration.rooms.map(row=>({id:row.id,name:row.name}))??[];
  const nameOf=(id:string)=>workspace?.project.dealers.find(row=>row.id===id)?.label??id;

  function release(){if(held.current)hold(false);}
  async function start(){
    if(lock.current||!workspace)return;
    lock.current=true;release();
    setOpen(true);setPhase('preparing');setSteps({});setPlan(null);setStopped('');setFailure(null);setResults({});setRunError('');setFixing('');
    const controller=new AbortController();abort.current=controller;
    const control=savedControl({dealerId,workspace,blockedBy,onProject,hold});
    try{
      if(blockedBy){setFailure({ok:false,scope:'all',status:0,error:blockedBy,failure:null});setPhase('failed');return;}
      const result=await prepareDealerRelease({control,rooms:eligible,signal:controller.signal,onStep:step=>setSteps(current=>({...current,[step.step]:step}))});
      if(controller.signal.aborted){if(!result.ok&&result.saved?.ok&&result.saved.lobby.state==='created')onChanged?.();return;}
      if(!result.ok){setFailure(result);setPhase('failed');return;}
      if(result.saved.lobby.state==='created')touched.current=true;
      setPlan(result.plan);setStopped(result.stopped??'');setPhase('review');
    }catch(cause){
      if(!controller.signal.aborted){setFailure({ok:false,scope:'all',status:0,error:cause instanceof Error?cause.message:'Jämförelsen kunde inte göras.',failure:null});setPhase('failed');}
    }finally{lock.current=false;}
  }
  async function publish(){
    if(lock.current||!plan||!plan.ready||phase!=='review')return;
    lock.current=true;setPhase('publishing');
    try{
      const result=await runDealerRelease({plan,onStep:row=>setResults(current=>({...current,[row.roomId]:row}))});
      if(result.published)touched.current=true;
      setResults(result.results);setRunError(result.error??'');setPhase('done');
    }finally{lock.current=false;}
  }
  async function measure(){
    if(lock.current)return;
    lock.current=true;setFixing('Mäter…');
    try{
      const result=await runBlockerAction({label:'',href:null,run:'measure'},{dealerIds:[dealerId],onProgress:({done,total})=>setFixing(`Mäter ${done}/${total}…`)});
      if(result.measured)touched.current=true;
      setFixing(result.ok?result.message??'':result.error??'');
    }finally{lock.current=false;}
    if(touched.current)void start();
  }
  function close(){
    if(phase==='publishing')return;
    abort.current?.abort();setOpen(false);release();setRefresh(value=>value+1);
    if(touched.current){touched.current=false;onChanged?.();}
  }

  const ready=plan?.ready??0;
  const readStep=steps.read;
  const stepRows:{key:string;state:DealerReleaseStep['state'];text:string}[]=[
    ...(steps.save?[{key:'save',state:steps.save.state,text:steps.save.text??''}]:[{key:'save',state:'running' as const,text:'Sparar…'}]),
    // The lobby row is shown only when the dealer's base loop needs new lobby media (R3).
    ...(steps.lobby?[{key:'lobby',state:steps.lobby.state,text:steps.lobby.text??''}]:[]),
    ...(readStep?[{key:'read',state:readStep.state,text:readStep.state==='done'?`${readStep.total} spelbord jämförda med den publicerade versionen.`
      :readStep.state==='failed'?readStep.text??'Jämförelsen stoppades.':`Jämför ${readStep.done??0} av ${readStep.total??eligible.length} spelbord med den publicerade versionen…`}]:[]),
  ];

  return <span className="dealer-publish">
    <Btn tone={button.enabled?'primary':'default'} data-action="dealer-release" disabled={!button.enabled||open} aria-describedby={button.reason?hint:undefined} onClick={()=>void start()}>Spara och publicera</Btn>
    {button.reason?<span id={hint} className="small muted dealer-publish-reason">{button.reason}</span>:null}
    {open?<ToolSurface><Dialog open={open} size="lg" busy={phase==='publishing'} ariaBusy={phase==='preparing'||phase==='publishing'} onClose={close}
      title="Spara och publicera" description={`${dealerName} · ${eligible.length===1?'1 öppet spelbord':eligible.length+' öppna spelbord'} använder dealern`}
      footer={<>
        {(phase==='review'||phase==='publishing')&&<span className="mr-auto text-[12.5px] text-sg-muted">{phase==='review'?'Allt är sparat. Inget är publicerat än.':'Publicerar bolag för bolag…'}</span>}
        <Button onClick={close} disabled={phase==='publishing'}>{phase==='done'||phase==='failed'?'Stäng':'Avbryt'}</Button>
        {(phase==='review'||phase==='done')&&<Button onClick={()=>void start()} disabled={Boolean(fixing.endsWith('…'))}>Läs in igen</Button>}
        {(phase==='review'||phase==='publishing')&&<Button variant="primary" data-action="dealer-release-confirm" disabled={phase!=='review'||!ready} onClick={()=>void publish()}>
          {phase==='publishing'?'Publicerar…':ready===1?'Publicera 1 spelbord':`Publicera ${ready} spelbord`}</Button>}
      </>}>
      <div className="grid gap-4">
        <ol role="status" aria-label="Förlopp" className="m-0 grid list-none gap-1.5 p-0 text-[13.5px]">
          {stepRows.map(row=><li key={row.key} data-step={row.key} data-state={row.state} className="flex items-start gap-2">
            <span aria-hidden="true" className={cn('mt-[7px] size-2 shrink-0 rounded-full',row.state==='done'?'bg-sg-ok':row.state==='failed'?'bg-sg-danger':row.state==='warning'?'bg-sg-warn':'border border-sg-faint')}/>
            <span className={row.state==='failed'?'text-sg-danger':row.state==='warning'?'text-sg-warn':'text-sg-text'}>{row.text}</span></li>)}
        </ol>
        {phase==='failed'&&failure&&<p role="alert" className="m-0 rounded-lg bg-sg-danger-bg px-3 py-2 text-[13.5px] text-sg-danger">{failure.error}{failure.step==='save'?' Inget publicerades.':''}</p>}
        {stopped&&<p role="alert" className="m-0 rounded-lg bg-sg-danger-bg px-3 py-2 text-[13.5px] text-sg-danger">{stopped}</p>}
        {plan&&plan.operators.map(operator=>{
          const target=operator.targetRoomId,published=target?results[target]?.receipt:undefined;
          return <section key={operator.operatorId} aria-label={operator.operatorName} className="grid gap-2 rounded-[10px] border border-sg-border p-4" data-operator={operator.operatorId}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="m-0 text-[14px] font-semibold">{operator.operatorName}</h3>
              <span className="text-[12.5px] tabular-nums text-sg-muted">{operator.packageRevision===null?'Publicerad version okänd'
                :published?`Publicerad version ${published.previousPackageRevision} → ${published.packageRevision}`
                :target?`Publicerad version ${operator.packageRevision} → ${operator.packageRevision+1}`:`Publicerad version ${operator.packageRevision}`}</span>
            </div>
            <ul className="m-0 grid list-none gap-3 p-0">{operator.rooms.map(room=><RoomRow key={room.roomId} room={room} result={results[room.roomId]} dealerId={dealerId}
              dealerName={nameOf} rooms={rooms} busy={phase==='publishing'||fixing.endsWith('…')} onMeasure={()=>void measure()} onReload={()=>void start()} onLeave={close}/>)}</ul>
          </section>;})}
        {fixing&&<p role="status" className="m-0 text-[13px] text-sg-text">{fixing}</p>}
        {runError&&<p role="alert" className="m-0 rounded-lg bg-sg-danger-bg px-3 py-2 text-[13.5px] text-sg-danger">Publiceringen stoppades: {runError}</p>}
        {plan&&skipped.length>0&&<section aria-label="Publiceras inte här" className="grid gap-1.5">
          <h3 className="m-0 text-[13px] font-semibold text-sg-muted">Publiceras inte här</h3>
          <ul className="m-0 grid list-none gap-1 p-0 text-[13px]">{skipped.map(room=><li key={room.roomId} className="flex flex-wrap items-baseline gap-x-2"><span className="font-semibold">{room.roomName}</span><span className="text-sg-muted">{room.operatorName} · {room.reason}</span><Link className={linkClass} href={room.href} onClick={close}>Öppna spelbordet</Link></li>)}</ul>
        </section>}
        {plan&&<p className="m-0 text-[12.5px] text-sg-muted">Publiceringen tar med dealerns sparade klipp, vila och tal.</p>}
      </div>
    </Dialog></ToolSurface>:null}
  </span>;
}

function RoomRow({room,result,dealerId,dealerName,rooms,busy,onMeasure,onReload,onLeave}:{room:DealerReleasePlanRoom;result?:DealerReleaseResult;dealerId:string;
  dealerName:(id:string)=>string;rooms:{id:string;name:string}[];busy:boolean;onMeasure:()=>void;onReload:()=>void;onLeave:()=>void}) {
  const preview=room.preview;
  const [label,tone]=result?(unknownOutcome(result)?['Okänt utfall','danger'] as [string,Tone]:resultChip[result.state])
    :room.state==='blocked'&&preview?[preview.blockers.length===1?'1 hinder':`${preview.blockers.length||1} hinder`,'danger'] as [string,Tone]:stateChip[room.state];
  const areas=preview&&(room.state==='ready'||room.state==='own')?roomReleaseAreas(preview,{dealerName,rooms}).filter(area=>area.changed):[];
  const material=result?.failure?.code==='studio_room_game_material_unavailable'?roomReleaseBlocker({area:'speech',code:result.failure.code,materialReason:result.failure.materialReason},{roomId:room.roomId,dealerId,dealerName:dealerName(dealerId)}):null;
  return <li className="grid gap-1.5" data-room={room.roomId} data-state={result?.state??room.state}>
    <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{room.roomName}</span><Chip tone={tone} dot>{label}</Chip></div>
    {!result&&room.state==='unchanged'&&<p className="m-0 text-[13px] text-sg-muted">Samma som den publicerade versionen.</p>}
    {!result&&room.state==='error'&&<p className="m-0 text-[13px] text-sg-danger">{room.error}</p>}
    {!result&&room.state==='own'&&<p className="m-0 text-[13px] text-sg-warn">Spelbordet har egna ändringar ({room.own.join(', ')}). De publiceras från spelbordet. <Link className={linkClass} href={room.href} onClick={onLeave}>Öppna spelbordet</Link></p>}
    {areas.length>0&&<dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-1 text-[13px] max-md:grid-cols-1">{areas.map(area=><div key={area.area} className="contents" data-area={area.area}>
      <dt className="text-sg-muted">{area.label}</dt><dd className="m-0 min-w-0 [overflow-wrap:anywhere]">{area.rows.length===1?area.rows[0]:<ul className="m-0 grid gap-0.5 pl-4">{area.rows.map((row,index)=><li key={index}>{row}</li>)}</ul>}</dd></div>)}</dl>}
    {!result&&room.state==='blocked'&&preview&&<ul className="m-0 grid gap-1 pl-4 text-[13px] text-sg-danger">{preview.blockers.map((blocker,index)=>{
      const view=roomReleaseBlocker(blocker,{roomId:room.roomId,dealerId,dealerName:dealerName(dealerId),rooms,language:preview.gameConfig?.language});
      return <li key={index} data-blocker={blocker.code}>{view.text}{view.run==='measure'?<> <Button size="sm" data-action="blocker-measure" disabled={busy} onClick={onMeasure}>{view.linkLabel}</Button></>
        :view.run==='reload'?<> <Button size="sm" disabled={busy} onClick={onReload}>{view.linkLabel}</Button></>
        :view.href?<> <Link className={linkClass} href={view.href} onClick={onLeave}>{view.linkLabel}</Link></>:null}</li>;})}</ul>}
    {result&&<p className={cn('m-0 text-[13px]',result.state==='failed'?'text-sg-danger':result.state==='published'||result.state==='live'?'text-sg-ok':'text-sg-muted')} role={result.state==='failed'?'alert':undefined}>
      {result.text}{unknownOutcome(result)?' Publicera inte igen förrän du har läst in igen.':''}
      {material?.run==='measure'&&<> <Button size="sm" data-action="blocker-measure" disabled={busy} onClick={onMeasure}>{material.linkLabel}</Button></>}
      {material&&material.run!=='measure'&&material.href&&<> <Link className={linkClass} href={material.href} onClick={onLeave}>{material.linkLabel}</Link></>}
      {result.href&&<> <Link className={linkClass} href={result.href} onClick={onLeave}>Öppna spelbordet</Link></>}</p>}
  </li>;
}

const client=createStudioClient();

/** Knappen på en sida som inte läser dealerns arbetsyta själv (Används av): den läser den här. */
export function DealerPublishSelf({dealerId,dealerName}:{dealerId:string;dealerName:string}) {
  const [workspace,setWorkspace]=useState<Workspace|null>(null),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    client.load(controller.signal).then(value=>{if(!controller.signal.aborted)setWorkspace(value);},()=>{});
    return()=>controller.abort();
  },[attempt]);
  return <DealerPublish dealerId={dealerId} dealerName={dealerName} workspace={workspace}
    onProject={project=>setWorkspace(current=>current&&{...current,project})} onChanged={()=>setAttempt(value=>value+1)}/>;
}
