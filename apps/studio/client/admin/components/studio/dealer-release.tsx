import {useEffect,useId,useRef,useState} from 'react';
import Link from '../../../runtime/navigation';
import {Button,cn,focusRing} from '../ui/kit';
import {Chip} from '../ui/hub';
import {Dialog} from '../ui/dialog';
import type {Tone} from '../ui/kit';
import type {Workspace} from '../../lib/connected-studio.mjs';
import {dealerReleaseRooms,dealerReleaseUnknownOutcome,prepareDealerRelease,runDealerRelease,type DealerDraftControl,type DealerVersionDraft,type DealerReleaseFailure,type DealerReleasePlan,
  type DealerReleasePlanRoom,type DealerReleaseResult,type DealerReleaseStep} from '../../lib/dealer-release.mjs';
import {roomReleaseAreas,roomReleaseBlocker} from '../../lib/room-release.mjs';
import {runBlockerAction} from '../../lib/blocker-view.mjs';

// Spara och publicera on the dealer's page (lib/dealer-release.mjs): one action that saves the draft, waits for
// the lobby picture and publishes every open table that uses the dealer, company by company. Saving needs no
// confirmation; publishing shows its consequence first (R9). The button is not shown without a table it can
// publish (R3); the clip map's Spara utkast is then the page's primary.
type Phase='preparing'|'failed'|'review'|'publishing'|'done';
type Props={dealerId:string;dealerName:string;workspace:Workspace|null;control:DealerDraftControl|null;
  /** The Miljö tab's changed version: saved too when valid, otherwise the dialog says why. */
  version?:DealerVersionDraft|null;
  /** Lägg till klipp › Importera mapp is running (entry.tsx). */
  importBusy?:boolean;
  /** Primary on Klipp, Röst och persona, Inställningar and Används av; secondary on Miljö (its own Spara ny version). */
  primary?:boolean;
  /** Something was saved, measured or published: the page reads the register again after the dialog closes. */
  onChanged?:()=>void};

const linkClass=cn('inline-flex items-center gap-0.5 rounded font-semibold text-sg-accent-text no-underline hover:underline',focusRing);
const stateChip:Record<DealerReleasePlanRoom['state'],[string,Tone]>={ready:['Redo','ok'],blocked:['Hinder','danger'],unchanged:['Inget att publicera',''],own:['Egna ändringar','warn'],error:['Kunde inte läsas','danger']};
const resultChip:Record<DealerReleaseResult['state'],[string,Tone]>={publishing:['Publicerar…','info'],reading:['Läser…','info'],published:['Publicerat','ok'],live:['Publicerat','ok'],
  own:['Egna ändringar kvar','warn'],pending:['Inte publicerat','warn'],failed:['Inget publicerades','danger'],changed:['Ändrat','warn'],stopped:['Stoppat','']};
const unknownOutcome=(result?:DealerReleaseResult)=>result?.state==='failed'&&dealerReleaseUnknownOutcome(result.failure);

export function DealerRelease({dealerId,dealerName,workspace,control,version=null,importBusy=false,primary=true,onChanged}:Props) {
  const [open,setOpen]=useState(false),[phase,setPhase]=useState<Phase>('preparing');
  const [steps,setSteps]=useState<Partial<Record<DealerReleaseStep['step'],DealerReleaseStep>>>({});
  const [plan,setPlan]=useState<DealerReleasePlan|null>(null),[stopped,setStopped]=useState('');
  const [failure,setFailure]=useState<DealerReleaseFailure|null>(null);
  const [results,setResults]=useState<Record<string,DealerReleaseResult>>({}),[runError,setRunError]=useState('');
  const [fixing,setFixing]=useState('');
  const lock=useRef(false),abort=useRef<AbortController|null>(null),held=useRef(false),touched=useRef(false);
  const controlRef=useRef(control);controlRef.current=control;
  const hint=useId();
  // Leaving the page (or another dealer) releases the map's hold.
  useEffect(()=>()=>{abort.current?.abort();if(held.current)controlRef.current?.hold(false);},[]);
  const {eligible,skipped}=dealerReleaseRooms(workspace?.catalog,dealerId);
  if(!workspace||!eligible.length)return null;
  const own=control&&control.dealerId===dealerId?control:null;
  const blockedBy=!own?'Läser klippkartan…':importBusy?'Importen pågår. Vänta tills den är klar.':own.blockedBy;
  const rooms=workspace.catalog.administration.rooms.map(row=>({id:row.id,name:row.name}));
  const nameOf=(id:string)=>workspace.project.dealers.find(row=>row.id===id)?.label??id;

  function release(){if(held.current){controlRef.current?.hold(false);held.current=false;}}
  async function start(){
    if(lock.current||!own)return;
    lock.current=true;release();
    setOpen(true);setPhase('preparing');setSteps({});setPlan(null);setStopped('');setFailure(null);setResults({});setRunError('');setFixing('');
    const controller=new AbortController();abort.current=controller;
    // The lib holds the map once the draft is saved; the dialog releases it when it closes.
    const tracked:DealerDraftControl={...own,hold:value=>{held.current=value;own.hold(value);}};
    try{
      // The map's own reason (another save, a conflict, a logout) is read again on every start, also from the dialog.
      if(own.blockedBy){setFailure({ok:false,scope:'all',status:0,error:own.blockedBy,failure:null});setPhase('failed');return;}
      const result=await prepareDealerRelease({control:tracked,version,rooms:eligible,signal:controller.signal,onStep:step=>setSteps(current=>({...current,[step.step]:step}))});
      if(controller.signal.aborted){
        // Closed while saving: what was saved is read again now that the map's work is over.
        const saved=result.saved;
        if(saved?.ok&&(saved.saved||saved.lobby.state==='created')||result.versionSaved)onChanged?.();
        return;
      }
      if(!result.ok){setFailure(result);setPhase('failed');return;}
      if(result.saved.saved||result.saved.lobby.state==='created'||result.versionSaved)touched.current=true;
      setPlan(result.plan);setStopped(result.stopped??'');setPhase('review');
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
    abort.current?.abort();setOpen(false);release();
    if(touched.current){touched.current=false;onChanged?.();}
  }
  const compare=async()=>{close();await own?.compareRevision();};

  const ready=plan?.ready??0;
  const readStep=steps.read;
  const stepRows:{key:string;state:DealerReleaseStep['state'];text:string}[]=[
    ...(steps.save?[{key:'save',state:steps.save.state,text:steps.save.text??''}]:[{key:'save',state:'running' as const,text:'Sparar utkastet…'}]),
    // The lobby row is shown only when the dealer's base loop needs new lobby media (R3).
    ...(steps.lobby?[{key:'lobby',state:steps.lobby.state,text:steps.lobby.text??''}]:[]),
    ...(steps.version?[{key:'version',state:steps.version.state,text:steps.version.text??''}]:[]),
    ...(readStep?[{key:'read',state:readStep.state,text:readStep.state==='done'?`${readStep.total} spelbord jämförda med den publicerade versionen.`
      :readStep.state==='failed'?readStep.text??'Jämförelsen stoppades.':`Jämför ${readStep.done??0} av ${readStep.total??eligible.length} spelbord med den publicerade versionen…`}]:[]),
  ];

  return <>
    <Button variant={primary?'primary':'secondary'} data-action="dealer-release" disabled={Boolean(blockedBy)||open} aria-describedby={blockedBy?hint:undefined} onClick={()=>void start()}>Spara och publicera</Button>
    {blockedBy&&<span id={hint} className="max-w-[240px] text-[12.5px] leading-snug text-sg-muted">{blockedBy}</span>}
    <Dialog open={open} size="lg" busy={phase==='publishing'} ariaBusy={phase==='preparing'||phase==='publishing'} onClose={close}
      title="Spara och publicera" description={`${dealerName} · ${eligible.length===1?'1 öppet spelbord':eligible.length+' öppna spelbord'} använder dealern`}
      footer={<>
        {(phase==='review'||phase==='publishing')&&<span className="mr-auto text-[12.5px] text-sg-muted">{phase==='review'?'Utkastet är sparat. Inget är publicerat än.':'Publicerar bolag för bolag…'}</span>}
        {phase==='failed'&&failure?.status===409&&<Button onClick={()=>void compare()}>Jämför med senast sparade</Button>}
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
        {plan&&<p className="m-0 text-[12.5px] text-sg-muted">Publiceringen tar med det sparade utkastet: klipp, vila, tal och körregler. Miljöversionerna under fliken Miljö är kandidater och publiceras inte här.</p>}
      </div>
    </Dialog>
  </>;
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
