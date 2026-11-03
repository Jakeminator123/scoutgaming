import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowRight} from 'lucide-react';
import {addDealer} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import {createStudioClient,type Workspace} from '../../lib/connected-studio.mjs';
import {dealerIdFromName} from '../../lib/dealers/dealer-directory.mjs';
import {navigate} from '../../../runtime/navigation';
import {Dialog,DialogSteps} from '../ui/dialog';
import {Button} from '../ui/kit';
import {DealerStudioV3} from './dealer-studio-v3';

type Identity={id:string;label:string};
type Props={open:boolean;workspace:Workspace|null;blocked?:boolean;onClose:()=>void;onWorkspaceChange:(workspace:Workspace|null)=>void;onChanged:()=>void;onBusyChange?:(busy:boolean)=>void};
const client=createStudioClient();

/** Creation and media intake share one confirmed dealer. A failed second step never creates another identity. */
export function DealerCreateDialog({open,workspace,blocked=false,onClose,onWorkspaceChange,onChanged,onBusyChange}:Props) {
  const [name,setName]=useState(''),[created,setCreated]=useState<Identity|null>(null);
  const [pending,setPending]=useState<Identity|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [intakeDirty,setIntakeDirty]=useState(false),[intakeBusy,setIntakeBusy]=useState(false),[hasSource,setHasSource]=useState(false);
  const lock=useRef(false),confirmed=useRef<Identity|null>(null),intakeState=useRef({dirty:false,busy:false});
  const locked=busy||intakeBusy;
  useEffect(()=>{onBusyChange?.(locked);},[locked,onBusyChange]);
  useEffect(()=>{
    if(!open)return;
    const guard=(event:Event)=>{
      if(!lock.current&&!intakeState.current.dirty&&!intakeState.current.busy)return;
      event.preventDefault();if(event.type==='beforeunload')(event as BeforeUnloadEvent).returnValue='';
    };
    window.addEventListener('scout:navigate',guard);window.addEventListener('beforeunload',guard);
    return()=>{window.removeEventListener('scout:navigate',guard);window.removeEventListener('beforeunload',guard);};
  },[open]);
  function accept(identity:Identity,fresh:Workspace) {
    const dealer=fresh.project.dealers.find(row=>row.id===identity.id&&row.label===identity.label);
    if(!dealer)return false;
    confirmed.current={id:dealer.id,label:dealer.label};setCreated(confirmed.current);setPending(null);setError('');onChanged();return true;
  }
  async function reconcile(identity:Identity,message:string,mayHaveSaved=true) {
    try {
      const fresh=await client.load();onWorkspaceChange(fresh);
      // An explicit rejection cannot be proved successful by somebody else's concurrent dealer.
      if(!mayHaveSaved||!accept(identity,fresh)){setPending(null);setError(message+' Namnet finns kvar. Du kan försöka spara igen.');}
    } catch {
      setPending(mayHaveSaved?identity:null);onWorkspaceChange(null);
      setError(mayHaveSaved?'Sparningen kunde inte bekräftas. Kontrollera resultatet innan du försöker igen; namnet finns kvar.':message+' Registret kunde inte läsas om. Uppdatera dealerlistan innan du försöker igen; namnet finns kvar.');
    }
  }
  async function create(event:FormEvent) {
    event.preventDefault();if(!open||blocked||lock.current||confirmed.current||pending||!workspace)return;
    const label=name.trim();if(!label)return;
    let identity:Identity,next;
    try{identity={id:dealerIdFromName(workspace.project,label),label};next=addDealer(workspace.project,identity.id,label);}
    catch{setError('Dealern kunde inte skapas med det namnet. Prova ett annat namn.');return;}
    lock.current=true;setBusy(true);setError('');
    try {
      const project=await client.save(next),fresh={...workspace,project};
      onWorkspaceChange(fresh);
      if(!accept(identity,fresh))await reconcile(identity,'Den nya dealern kunde inte bekräftas.');
    } catch(cause){
      const status=(cause as {statusCode?:number}).statusCode;
      await reconcile(identity,(cause as Error).message,!(typeof status==='number'&&status>=400&&status<500));
    }
    finally{lock.current=false;setBusy(false);}
  }
  async function checkPending() {
    if(!pending||lock.current||confirmed.current)return;
    lock.current=true;setBusy(true);
    try{await reconcile(pending,'Ingen sparad dealer hittades.');}finally{lock.current=false;setBusy(false);}
  }
  function close() {
    if(lock.current||intakeState.current.busy)return;
    if(intakeState.current.dirty){setError('Spara underlaget eller välj Kasta utkast innan du stänger.');return;}
    // Keep an uncertain write when the dialog closes; reopening must reconcile it, not create again.
    if(pending){onClose();return;}
    setName('');setCreated(null);confirmed.current=null;setHasSource(false);setError('');onClose();
  }
  function openClips() {
    const dealer=confirmed.current;
    if(!dealer||lock.current||intakeState.current.busy||intakeState.current.dirty)return;
    if(navigate('/admin/dealers/'+encodeURIComponent(dealer.id)+'?flik=klipp&panel=intake')!==false)close();
  }
  return <Dialog open={open} title={created?created.label:'Skapa dealer'} size={created?'xl':'md'} busy={locked}
    description={created?'Dealern är sparad. Lägg till underlag nu, eller fortsätt direkt till klippen.':'Börja med ett namn. Därefter kan du lägga till foto, tyst video eller en beskrivning.'} onClose={close}
    footer={created?<><Button disabled={locked} onClick={close}>Stäng</Button><Button variant="primary" data-action="intake" disabled={locked||intakeDirty} onClick={openClips}>Öppna klipp<ArrowRight aria-hidden="true"/></Button></>
      :<><Button data-action="cancel" disabled={busy} onClick={close}>{pending?'Stäng':'Avbryt'}</Button>{pending?<Button variant="primary" disabled={busy} onClick={()=>void checkPending()}>Kontrollera sparningen</Button>:<Button variant="primary" type="submit" form="dealer-create" disabled={blocked||busy||!workspace||!name.trim()}>{busy?'Sparar…':'Skapa dealer'}<ArrowRight aria-hidden="true"/></Button>}</>}>
    <DialogSteps steps={['Skapa dealer','Foto, tyst video eller beskrivning','Öppna klipp']} current={created?hasSource?2:1:0}/>
    {error&&<p role="alert" className="rounded-lg bg-sg-warn-bg px-3 py-2 text-sm text-sg-warn">{error}</p>}
    {!created?<form id="dealer-create" onSubmit={event=>void create(event)} className="grid gap-4">
      <label className="grid gap-1.5 text-sm font-medium">Dealerns namn<input autoFocus value={name} maxLength={120} disabled={busy||Boolean(pending)} onChange={event=>setName(event.target.value)} className="w-full rounded-lg border border-sg-border bg-sg-bg px-3 py-2 font-normal" placeholder="Till exempel Saga"/></label>
      {!workspace&&!pending&&<p role="status" className="m-0 text-sm text-sg-muted">Väntar på dealerregistret. Ditt namn finns kvar.</p>}
    </form>:<DealerStudioV3 key={created.id} dealerId={created.id} workspace={workspace} onChanged={onChanged} intake initialTitle={(created.label+' · underlag').slice(0,120)}
      onDirtyChange={value=>{intakeState.current.dirty=value;setIntakeDirty(value);if(!value)setError('');}}
      onBusyChange={value=>{intakeState.current.busy=value;setIntakeBusy(value);}}
      onSaved={()=>setHasSource(true)}/>}
  </Dialog>;
}
