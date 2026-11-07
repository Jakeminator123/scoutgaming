'use client';
import {useEffect,useRef,useState} from 'react';
import {labBasePath,labUrl} from '../lib/lab-url.mjs';
import styles from './control-resource-lifecycle.module.css';
import {ConfirmDialog} from '../client/admin/components/ui/dialog';
import {Button,buttonVariants} from '../client/admin/components/ui/kit';

type Operator = {id:string;slug:string;name:string;status:string;lanes:string[];packageRevision:number|null;archivedAt:string|null;roomCount:number;archivedRoomCount:number};
type Room = {id:string;name:string;operatorId:string;presentationLaneId:string;state:string;archivedAt:string|null;packageRevision:number|null;published:boolean;canArchive:boolean;canRestore:boolean;restoreBlockers:string[]};
export type LifecycleSnapshot = {administrationRevision:string;operators:Operator[];rooms:Room[]};
export type ResourceLifecycleNavigation = {compositionHref:(operator:Operator,room:Room)=>string;rehearsalLabel?:string};
// Pausa and Öppna for a company's tables. Ta bort (Q7) is the Ta bort dialog on the table and the company;
// there is no archive, trash or restore here any more.
export type RoomLifecycleRequest = {kind:'state';roomId:string};
type Intent = {kind:'state';operatorId:string;id:string;name:string;state:'live'|'pending'};
const revision = (value:unknown) => value === null || Number.isSafeInteger(value) && Number(value)>0;
export function validLifecycleSnapshot(value:unknown):value is LifecycleSnapshot {
  const data=value as LifecycleSnapshot|null;
  return Boolean(data && typeof data.administrationRevision==='string' && data.administrationRevision
    && Array.isArray(data.operators) && data.operators.every(row=>row && typeof row.id==='string' && typeof row.slug==='string' && typeof row.name==='string'
      && ['active','suspended'].includes(row.status) && revision(row.packageRevision) && Array.isArray(row.lanes) && row.lanes.every(id=>typeof id==='string')
      && (row.archivedAt===null || typeof row.archivedAt==='string'))
    && Array.isArray(data.rooms) && data.rooms.every(row=>row && typeof row.id==='string' && typeof row.operatorId==='string' && typeof row.name==='string'
      && typeof row.presentationLaneId==='string' && revision(row.packageRevision) && (row.archivedAt===null || typeof row.archivedAt==='string')
      && typeof row.canArchive==='boolean' && typeof row.canRestore==='boolean' && Array.isArray(row.restoreBlockers)));
}

export function ControlResourceLifecycle({operatorId,available,disabled=false,refreshKey=0,onChanged,onBusyChange,onRefreshNeeded,navigation,compact=false,request,onRequestHandled}:{
  operatorId:string;kind:'rooms';available:boolean;disabled?:boolean;refreshKey?:number;
  onChanged?:(snapshot:LifecycleSnapshot)=>void;onBusyChange?:(busy:boolean)=>void;onRefreshNeeded?:()=>void;
  navigation?:ResourceLifecycleNavigation; compact?:boolean; request?:RoomLifecycleRequest; onRequestHandled?:()=>void;
}) {
  const [snapshot,setSnapshot]=useState<LifecycleSnapshot|null>(null);
  const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[stale,setStale]=useState(false),[problem,setProblem]=useState(''),[notice,setNotice]=useState('');
  const [intent,setIntent]=useState<Intent|null>(null),[reload,setReload]=useState(0);
  const lock=useRef(false),epoch=useRef(0),callbacks=useRef({onChanged,onBusyChange,onRefreshNeeded});
  callbacks.current={onChanged,onBusyChange,onRefreshNeeded};
  const endpoint=labBasePath()+'/api/admin/';
  async function read(signal?:AbortSignal) {
    const response=await fetch(endpoint+'resource-lifecycle',{credentials:'same-origin',cache:'no-store',headers:{accept:'application/json'},signal});
    if(!response.ok)throw Error('unavailable');
    const value:unknown=await response.json();
    if(!validLifecycleSnapshot(value))throw Error('invalid');
    return value;
  }
  useEffect(()=>{
    const ticket=++epoch.current,abort=new AbortController();
    setIntent(null);setProblem('');
    if(!available){setSnapshot(null);setLoading(false);callbacks.current.onBusyChange?.(false);return()=>abort.abort();}
    setLoading(true);callbacks.current.onBusyChange?.(true);
    void read(abort.signal).then(value=>{
      if(ticket!==epoch.current)return;
      setSnapshot(value);setStale(false);callbacks.current.onChanged?.(value);
    }).catch(()=>{
      if(!abort.signal.aborted&&ticket===epoch.current){setStale(true);setProblem('Spelborden kunde inte hämtas. Försök igen.');callbacks.current.onRefreshNeeded?.();}
    }).finally(()=>{if(ticket===epoch.current){setLoading(false);callbacks.current.onBusyChange?.(false);}});
    return()=>{abort.abort();epoch.current++;};
    // This read includes every company. Changing selection must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[endpoint,available,refreshKey,reload]);
  useEffect(()=>{setIntent(null);setNotice('');},[operatorId]);
  useEffect(()=>()=>{epoch.current++;callbacks.current.onBusyChange?.(false);},[]);
  const operator=snapshot?.operators.find(row=>row.id===operatorId);
  const rooms=snapshot?.rooms.filter(row=>row.operatorId===operatorId)??[];
  const visible=rooms.filter(room=>!room.archivedAt);
  const writesOff=disabled||busy||loading||stale;
  useEffect(()=>{
    if(!request||!snapshot||writesOff)return;
    setIntent(null);setProblem('');setNotice('');
    const target=snapshot.rooms.find(row=>row.id===request.roomId&&row.operatorId===operatorId);
    if(request.kind==='state'&&target?.published&&operator?.status==='active'&&!target.archivedAt)setIntent({kind:'state',operatorId,id:target.id,name:target.name,state:target.state==='live'?'pending':'live'});
    else setProblem('Spelet kan inte ändras just nu. Uppdatera och kontrollera bolaget.');
    onRequestHandled?.();
  },[request,snapshot,writesOff,operatorId,onRequestHandled]);

  async function apply() {
    if(!intent||!snapshot||!operator||intent.operatorId!==operatorId||lock.current||writesOff)return;
    const room=rooms.find(row=>row.id===intent.id);
    if(!room||operator.status!=='active'||Boolean(room.archivedAt))return;
    const action='room-state';
    const body={operatorId,roomId:intent.id,expectedAdministrationRevision:snapshot.administrationRevision,expectedPackageRevision:room.packageRevision,state:intent.state};
    const confirmsIntent=(value:unknown)=>{
      const target=value as Partial<Room>|null;
      return Boolean(target&&target.id===intent.id&&target.archivedAt===null&&target.operatorId===operatorId
        &&target.presentationLaneId===room.presentationLaneId&&target.state===intent.state);
    };
    const ticket=epoch.current;
    lock.current=true;setBusy(true);callbacks.current.onBusyChange?.(true);setProblem('');setNotice('');
    try {
      const response=await fetch(endpoint+action,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify(body)});
      const result=await response.json().catch(()=>null);
      const target=result?.room;
      const administrationConfirmed=typeof result?.administrationRevision==='string'&&Boolean(result.administrationRevision)&&result.administrationRevision!==snapshot.administrationRevision;
      // A pause or an opening is a package revision too (plan L3 PR 3).
      const packageConfirmed=revision(result?.packageRevision)&&result.packageRevision===(body.expectedPackageRevision??0)+1;
      if(!response.ok||result?.ok!==true||!confirmsIntent(target)||!administrationConfirmed||!packageConfirmed)throw Error(result?.code==='studio_presentation_runtime_update_required'?'Spelmotorn behöver uppdateras innan spelbord kan ändras.':response.status===409?'Uppgifterna har ändrats eller ett beroende hindrar åtgärden. Läs in aktuella uppgifter och försök igen.':'Ändringen kunde inte bekräftas. Läs in aktuella uppgifter innan du försöker igen.');
      if(ticket!==epoch.current)return;
      const value=await read();
      const nextOperator=value.operators.find(row=>row.id===operatorId);
      const nextTarget=value.rooms.find(row=>row.id===intent.id&&row.operatorId===operatorId);
      if(!nextOperator||nextOperator.packageRevision!==result.packageRevision||!confirmsIntent(nextTarget)||nextTarget?.archivedAt!==target.archivedAt
        ||value.administrationRevision!==result.administrationRevision||nextTarget?.packageRevision!==result.packageRevision)throw Error('Ändringen är sparad men aktuella uppgifter kunde inte bekräftas. Uppdatera vyn innan du fortsätter.');
      if(ticket!==epoch.current)return;
      setSnapshot(value);setIntent(null);setStale(false);callbacks.current.onChanged?.(value);
      setNotice(intent.state==='live'?'Spelbordet är öppet.':'Spelbordet är pausat.');
    } catch(error){if(ticket===epoch.current){setStale(true);setIntent(null);setProblem(error instanceof Error&&!['invalid','unavailable'].includes(error.message)?error.message:'Ändringen kunde inte läsas tillbaka. Uppdatera vyn innan du fortsätter.');callbacks.current.onRefreshNeeded?.();}}
    finally {lock.current=false;if(ticket===epoch.current)setBusy(false);callbacks.current.onBusyChange?.(false);}
  }
  if(!available)return null;
  if(compact&&!problem&&!notice&&!intent)return null;
  if(compact)return <section aria-label="Ändra spel hos bolaget">
    {problem&&<p role="alert">{problem} <Button size="sm" data-action="refresh" disabled={loading||disabled} onClick={()=>setReload(value=>value+1)}>Uppdatera</Button></p>}
    {notice&&<p role="status">{notice}</p>}
    {intent&&intent.operatorId===operatorId&&<fieldset className={styles.confirm} disabled={writesOff}><legend>{intent.state==='live'?'Öppna ':'Pausa '}{intent.name} hos {operator?.name}?</legend><p>{intent.state==='live'?'Spelet öppnas för bolagets spelare med sina publicerade inställningar.':'Spelet stängs tillfälligt för nya spelare. Inställningar och historik behålls.'}</p><div className={styles.actions}><Button variant="primary" data-action="confirm" onClick={()=>void apply()}>{busy?'Sparar…':intent.state==='live'?'Öppna spel':'Pausa spel'}</Button><Button data-action="cancel" onClick={()=>setIntent(null)}>Avbryt</Button></div></fieldset>}
  </section>;
  if(!operatorId)return problem?<p role="alert">{problem} <Button size="sm" data-action="refresh" disabled={loading||disabled} onClick={()=>setReload(value=>value+1)}>Försök igen</Button></p>:null;
  return <section className={styles.panel} aria-label="Bolagets spelbord">
    <header className={styles.heading}><div><p className={styles.eyebrow}>BOLAGETS SPELUTBUD</p><h2>Spelbord</h2></div>
      <Button variant="ghost" data-action="refresh" disabled={disabled||busy||loading} onClick={()=>setReload(value=>value+1)}>Uppdatera</Button></header>
    {loading?<p role="status">Hämtar aktuella uppgifter…</p>:null}
    {problem?<p role="alert" className={styles.feedback}>{problem}</p>:null}
    {notice?<p role="status" className={styles.feedback}>{notice}</p>:null}
    {!loading&&snapshot&&!operator?<p role="status">Bolaget finns inte i den aktuella förteckningen.</p>:null}
    {operator?<>
      {!visible.length?<p>Inga spelbord ännu. Välj en miljö nedan och skapa det första.</p>:<ul className={styles.rooms}>{visible.map(room=><li key={room.id} className={styles.room}>
        <div><h3>{room.name}</h3><p>{room.state==='live'&&operator.status==='active'&&room.published?'Öppet för spelare':'Pausat'}</p></div>
        <div className={styles.actions}>
          <a className={buttonVariants()} href={navigation?.compositionHref(operator,room)??labUrl('/admin/scenes?'+new URLSearchParams({operator:operator.id,composition:room.presentationLaneId}))}>Redigera miljö</a>
          {room.state==='live'&&operator.status==='active'&&room.published?<a className={buttonVariants()} href={labUrl('/admin/rooms?'+new URLSearchParams({operator:operator.slug,table:room.id,composition:room.presentationLaneId}))}>{navigation?.rehearsalLabel??'Provspela & följ'}</a>:null}
          <Button data-action="room-state" disabled={writesOff||operator.status!=='active'||!room.published} onClick={()=>setIntent({kind:'state',operatorId,id:room.id,name:room.name,state:room.state==='live'?'pending':'live'})}>{room.state==='live'?'Pausa spelbord':'Öppna spelbord'}</Button>
        </div>
      </li>)}</ul>}
    </>:null}
    {intent&&intent.operatorId===operatorId?<ConfirmDialog open title={`${intent.state==='live'?'Öppna':'Pausa'} ${intent.name}`} danger={false}
      description={intent.state==='live'?'Spelbordet blir tillgängligt i bolagets spellobby.':'Spelbordet döljs från spellobbyn.'}
      busy={busy} busyLabel="Sparar…" confirmLabel="Bekräfta" confirmDisabled={writesOff} onConfirm={()=>void apply()} onCancel={()=>setIntent(null)}/>:null}
  </section>;
}
