import {useEffect,useRef,useState} from 'react';
import {Trash2} from 'lucide-react';
import {Button,ConfirmDialog} from '../../portal/form';
import {createDeletionClient,deletionView,type DeletionCheck,type DeletionChoice,type DeletionKind,type DeletionReceipt,type DeletionTarget} from '../lib/deletion.mjs';
import {holdCleanup} from '../lib/pending-deletions.mjs';

// Ta bort (Jakobs beslut Q7): one button, one dialog, one confirmation for all six kinds. The dialog shows the
// server's `delete-check` (what is affected, what stops it, what is never deleted, whether the files go later)
// and Bekräfta sends that check's token. A replacement (dealer, scen) runs the check again with the choice.
// While it is open no cleanup run starts (holdCleanup): Ta bort goes first (Jakob 11 November 2026).
const defaultClient=createDeletionClient();
type DeletionClient=ReturnType<typeof createDeletionClient>;

export type DeleteDialogViewProps={
  open:boolean;kind:DeletionKind;name:string;target:DeletionTarget;check:DeletionCheck|null;checking:boolean;error:string;
  choice:DeletionChoice;busy:boolean;disabled?:boolean;
  onChoice:(choice:DeletionChoice)=>void;onConfirm:()=>void;onCancel:()=>void;onRetry:()=>void;
};

/** The dialog as a function of one check: no requests here. */
export function DeleteDialogView({open,kind,name,target,check,checking,error,choice,busy,disabled=false,onChoice,onConfirm,onCancel,onRetry}:DeleteDialogViewProps) {
  const view=deletionView(kind,check,{choice,target});
  const replacement=view.replacement,locked=busy||checking||disabled;
  return <ConfirmDialog open={open} title={`Ta bort ${name}?`} description={check?view.summary:undefined}
    checking={checking} checkingLabel="Kontrollerar vad som påverkas…" error={error} busy={busy} busyLabel="Tar bort…"
    confirmLabel={check?'Bekräfta':undefined} confirmDisabled={!view.ready||disabled} cancelLabel={check?'Avbryt':'Stäng'}
    onConfirm={onConfirm} onCancel={onCancel}>
    {check&&<div className="fm-stack" data-deletion={kind}>
      {view.sections.length?view.sections.map(row=><div key={row.label} className="fm-group" data-affects={row.label}>
        <p className="fm-section-label">{row.label}</p>
        <ul className="fm-list">{row.items.map((item,index)=><li key={index}>{item}</li>)}</ul>
        {row.note&&<p className="fm-hint">{row.note}</p>}
      </div>):<p className="fm-text" data-affects="">Inget spelbord, bolag eller annan scen påverkas.</p>}
      {view.requires.length>0&&<ul className="fm-requires" aria-label="Det som stoppar">{view.requires.map(row=><li key={row.code} data-requires={row.code}>
        {row.text}
        {row.items.length>0&&<ul className="fm-bullets">{row.items.map((item,index)=><li key={index}>{item}</li>)}</ul>}
        {row.unavailable&&<p>{row.unavailable}</p>}
      </li>)}</ul>}
      {replacement?.kind==='dealer'&&<div className="fm-group" data-replacement="dealer">
        <label className="fm-field">Ersättare för spelborden
          <select className="input" value={replacement.chosen} disabled={locked} onChange={event=>onChoice({replacementDealerId:event.target.value||null})}>
            <option value="">Välj en ersättare</option>
            {replacement.options.map(row=><option key={row.id} value={row.id} disabled={!row.compatible}>{row.label}{row.compatible?'':' · passar inte'}</option>)}
          </select>
        </label>
        {!replacement.options.some(row=>row.compatible)&&<p className="fm-text">Ingen dealer passar som ersättare. Dealern kan inte tas bort förrän en passande dealer finns.</p>}
        {replacement.options.some(row=>!row.compatible&&row.reason)&&<ul className="fm-bullets fm-hint">{replacement.options.filter(row=>!row.compatible&&row.reason).map(row=><li key={row.id}>{row.label}: {row.reason}</li>)}</ul>}
      </div>}
      {replacement?.kind==='standard'&&<div className="fm-group" data-replacement="standard">
        <label className="fm-check"><input type="checkbox" checked={replacement.chosen} disabled={locked||!replacement.available&&!replacement.chosen} onChange={event=>onChoice({useStandard:event.target.checked})}/>
          <span>Byt spelborden till standarden för nya spel</span></label>
        {!replacement.available&&<p className="fm-text">Det finns ingen standard för nya spel. Välj en under ett bolags Inställningar först.</p>}
        {replacement.chosen&&replacement.retainedWindows!==null&&<p className="fm-hint">{replacement.retainedWindows===1?'1 pågående spel behåller':`${replacement.retainedWindows} pågående spel behåller`} sin tidigare bild tills det är klart.</p>}
      </div>}
      {view.coverage&&<p className="fm-hint fm-warn-text">{view.coverage}</p>}
      {view.keepsText&&<p className="fm-hint" data-keeps="">{view.keepsText}</p>}
      {view.cleanupText&&<p className="fm-hint" data-cleanup="">{view.cleanupText}</p>}
    </div>}
    {error&&!busy&&<p className="fm-row"><Button size="sm" disabled={checking} onClick={onRetry}>Kontrollera igen</Button>
      {(choice.useStandard||choice.replacementDealerId)&&<Button size="sm" variant="ghost" disabled={checking} onClick={()=>onChoice({})}>Kontrollera utan ersättare</Button>}</p>}
  </ConfirmDialog>;
}

type State={request:number;checking:boolean;check:DeletionCheck|null;error:string;choice:DeletionChoice};
const idle:State={request:0,checking:false,check:null,error:'',choice:{}};

/** Ta bort for one object. `open` is the caller's: a menu entry or a button opens it. */
export function DeleteDialog({open,kind,name,target,disabled=false,client=defaultClient,onClose,onDeleted,onBusyChange}:{
  open:boolean;kind:DeletionKind;name:string;target:DeletionTarget;disabled?:boolean;client?:DeletionClient;
  onClose:()=>void;onDeleted:(receipt:DeletionReceipt,check:DeletionCheck)=>void;onBusyChange?:(busy:boolean)=>void;
}) {
  const [state,setState]=useState<State>(idle),[busy,setBusy]=useState(false);
  const sequence=useRef(0),lock=useRef(false),callbacks=useRef({onBusyChange});
  callbacks.current={onBusyChange};
  const key=kind+':'+JSON.stringify(target);
  async function check(choice:DeletionChoice) {
    const request=++sequence.current;
    setState({request,checking:true,check:null,error:'',choice});
    try{
      const value=await client.check(kind,target,choice);
      setState(current=>current.request===request?{...current,checking:false,check:value}:current);
    }catch(cause){setState(current=>current.request===request?{...current,checking:false,error:cause instanceof Error?cause.message:'Kontrollen misslyckades.'}:current);}
  }
  useEffect(()=>{
    if(open)void check({});else{++sequence.current;setState(idle);}
    // A new target is a new dialog; the check runs once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[open,key]);
  useEffect(()=>()=>{++sequence.current;if(lock.current)callbacks.current.onBusyChange?.(false);},[]);
  useEffect(()=>open?holdCleanup():undefined,[open]);
  async function confirm() {
    const {check:value,choice,request}=state;
    if(lock.current||disabled||!value||!deletionView(kind,value,{choice,target}).ready||request!==sequence.current)return;
    lock.current=true;setBusy(true);callbacks.current.onBusyChange?.(true);
    try{
      const receipt=await client.remove(kind,target,value,choice);
      ++sequence.current;setState(idle);onDeleted(receipt,value);
    }catch(cause){
      // The token is spent or stale either way: show why and let the user check again, never retry by itself.
      setState(current=>({...current,check:null,error:cause instanceof Error?cause.message:'Borttagningen kunde inte bekräftas. Läs om listan.'}));
    }finally{lock.current=false;setBusy(false);callbacks.current.onBusyChange?.(false);}
  }
  return <DeleteDialogView open={open} kind={kind} name={name} target={target} check={state.check} checking={state.checking} error={state.error}
    choice={state.choice} busy={busy} disabled={disabled} onChoice={choice=>{if(!busy)void check(choice);}} onConfirm={()=>void confirm()}
    onCancel={()=>{if(!busy){++sequence.current;setState(idle);onClose();}}} onRetry={()=>{if(!busy)void check(state.choice);}}/>;
}

/** A Ta bort button with its own dialog, for rows and cards. */
export function DeleteButton({kind,name,target,disabled=false,label='Ta bort',onDeleted,onBusyChange,client}:{
  kind:DeletionKind;name:string;target:DeletionTarget;disabled?:boolean;label?:string;client?:DeletionClient;
  onDeleted:(receipt:DeletionReceipt,check:DeletionCheck)=>void;onBusyChange?:(busy:boolean)=>void;
}) {
  const [open,setOpen]=useState(false);
  return <>
    <Button size="sm" variant="ghost" data-action="delete" aria-haspopup="dialog" disabled={disabled} onClick={()=>setOpen(true)}><Trash2 aria-hidden="true"/>{label}</Button>
    <DeleteDialog open={open} kind={kind} name={name} target={target} disabled={disabled} client={client} onBusyChange={onBusyChange}
      onClose={()=>setOpen(false)} onDeleted={(receipt,check)=>{setOpen(false);onDeleted(receipt,check);}}/>
  </>;
}
