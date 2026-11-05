import { useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { createStudioClient, type Workspace } from '../../lib/connected-studio.mjs';
import { deletionNotice, type DeletionCheck, type DeletionReceipt } from '../../lib/deletion.mjs';
import { dealerCoverage, dealerStill, dealerTemplates, dealerUses } from '../../lib/dealers/dealer-coverage.mjs';
import Link, { navigate, useSearchParams } from '../../../runtime/navigation';
import { DealerAvatar } from './dealer-identity-portrait';
import { DeleteDialog } from './delete-dialog';
import { HubPage, Card, Chip, ActionMenu, Empty } from '../ui/hub';
import { Button, plural } from '../ui/kit';
import { DealerCreateDialog } from './dealer-create-dialog';
import {requestJson} from '../../../../components/studio-types';

const client = createStudioClient();
const dealerHref=(id:string,flik='klipp',extra:Record<string,string>={})=>'/admin/dealers/'+encodeURIComponent(id)+'?'+new URLSearchParams({flik,...extra});
// Ta bort (Jakobs beslut Q7): one dialog per dealer with the server's check, bound to the project revision the
// list was read at. A dealer archived before Ta bort (the old trash, `active: false`) can only be removed.
type Removal = { id:string; name:string; revision:string; active:boolean };

export function DealerDirectory({active,blocked=false,refreshKey=0,onChanged}:{active:boolean;blocked?:boolean;refreshKey?:number;onChanged:()=>void}) {
  const [workspace,setWorkspace] = useState<Workspace|null>(null);
  const [loading,setLoading] = useState(true), [busy,setBusy] = useState(false);
  const [error,setError] = useState(''), [notice,setNotice] = useState('');
  const [creating,setCreating] = useState(false), [removal,setRemoval] = useState<Removal|null>(null);
  const [refresh,setRefresh] = useState(0);
  const lock = useRef(false), createButton = useRef<HTMLButtonElement>(null);
  const query = useSearchParams();
  const disabled = blocked || busy || loading || !workspace;
  const createRequested=query.get('view')==='create';
  useEffect(()=>{if(active&&createRequested)setCreating(true);},[active,createRequested]);
  useEffect(() => {
    if(!active)return;
    const abort = new AbortController(); setLoading(true); setError('');
    // A new read is a new revision: an open check would only be refused as stale.
    if(!lock.current)setRemoval(null);
    void client.load(abort.signal).then(value=>{if(!abort.signal.aborted)setWorkspace(value);})
      .catch(cause=>{if(!abort.signal.aborted){setWorkspace(null);setError(cause.message);}})
      .finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    return ()=>abort.abort();
  },[active,refresh,refreshKey]);
  useEffect(()=>{
    if(!active||busy||blocked||removal||!workspace?.inventory?.videos.some(row=>row.deletion?.state==='pending'))return;
    let running=false;
    const controller=new AbortController(),timer=window.setInterval(()=>{if(document.hidden||running)return;running=true;
      void requestJson('/api/videos/rescan',{method:'POST',body:'{}',signal:controller.signal}).then(()=>{if(!controller.signal.aborted)setRefresh(value=>value+1);}).catch(()=>{}).finally(()=>{running=false;});
    },60_000);
    return()=>{window.clearInterval(timer);controller.abort();};
  },[active,busy,blocked,removal,workspace]);
  useEffect(()=>{
    const leave=(event:Event)=>{if(lock.current){event.preventDefault();if(event.type==='beforeunload')(event as BeforeUnloadEvent).returnValue='';}};
    window.addEventListener('scout:navigate',leave); window.addEventListener('beforeunload',leave);
    return ()=>{window.removeEventListener('scout:navigate',leave);window.removeEventListener('beforeunload',leave);};
  },[]);

  function openRemoval(id:string,name:string,activeDealer:boolean) {
    if(disabled||lock.current||!workspace)return;
    setError('');setNotice('');setRemoval({id,name,revision:workspace.project.revision,active:activeDealer});
  }
  // The receipt proves the removal; the list is read back once through the same registered read.
  async function removed(target:Removal,receipt:DeletionReceipt,check:DeletionCheck) {
    setRemoval(null);setNotice(deletionNotice(target.name,receipt,check));onChanged();
    try{setWorkspace(await client.load());}
    catch{setWorkspace(null);setError('Registret kunde inte läsas om. Läs om för att se läget.');}
  }
  const dealers=workspace?.project.dealers??[], trash=workspace?.project.dealerTrash??[];
  const pendingCleanup=workspace?.inventory.videos.filter(row=>row.deletion?.state==='pending').length??0;
  const warn='mb-4 rounded-lg bg-sg-warn-bg px-3.5 py-2.5 text-[13px] text-sg-warn';
  return <HubPage title="Dealers" intro="Dealern bär allt innehåll: klipp, tal och landningar. En dealer vars klipp och tal räcker för spel kan tilldelas bolag."
    actions={<><Button ref={createButton} variant="primary" data-action="create" disabled={disabled} onClick={()=>{if(disabled)return;setError('');setCreating(true);}}><Plus aria-hidden="true"/>Skapa dealer</Button><Button size="icon" aria-label="Uppdatera dealers" title="Uppdatera" disabled={busy||loading} onClick={()=>setRefresh(value=>value+1)}><RefreshCw aria-hidden="true"/></Button></>}>
    {blocked&&<p role="note" className={warn}>Spara det öppna utkastet i klippkartan eller avsluta den pågående importen innan du ändrar dealers.</p>}
    {error&&!creating&&<p role="alert" className={warn}>{error}</p>}
    {notice&&<p role="status" className="mb-4 rounded-lg bg-sg-accent-bg px-3.5 py-2.5 text-[13px] text-sg-text">{notice}</p>}
    {pendingCleanup>0&&<p role="status" className="mb-4 text-[13px] text-sg-muted">{pendingCleanup} borttagna mediefiler väntar på fysisk städning. Den fortsätter automatiskt medan sidan är öppen.</p>}
    {loading&&!workspace&&<ul aria-label="Läser dealers…" className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4 p-0">{[0,1,2].map(index=><li key={index} className="h-[188px] animate-pulse rounded-xl border border-sg-border bg-sg-surface-2"/>)}</ul>}
    {!loading&&workspace&&!dealers.length&&<Empty chip={null} title="Inga dealers ännu" text="Välj Skapa dealer för att skapa den första."/>}
    <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4 p-0" aria-label="Registrerade dealers">{dealers.map(dealer=>{
      const coverage=dealerCoverage(workspace!.project,workspace!.inventory,dealer.id),uses=dealerUses(workspace!.catalog,dealer.id),templates=dealerTemplates(workspace!.project,dealer.id);
      const parts=[['Giv',coverage.deal],['Tal',coverage.speech],['Vila',coverage.idle]] as const;
      return <li key={dealer.id} className="relative grid gap-4 rounded-xl border border-sg-border bg-sg-surface p-5 shadow-sg transition-shadow hover:shadow-md">
        <div className="flex items-center gap-3.5">
          <DealerAvatar dealer={dealer} still={dealerStill(workspace!.project,workspace!.inventory,dealer.id)} size={56}/>
          <div className="min-w-0 flex-1"><Link href={dealerHref(dealer.id)} className="block truncate text-base font-semibold text-sg-text no-underline after:absolute after:inset-0 after:rounded-xl hover:underline">{dealer.label}</Link>
            <div className="text-[12.5px] text-sg-muted">{templates.length?`Tillåten i ${plural(templates.length,'miljö','miljöer')}`:'Ingen miljö ännu'}</div></div>
          <span className="relative z-10"><ActionMenu small name={dealer.label} actions={[
            {id:'open',label:'Öppna dealern',onSelect:()=>navigate(dealerHref(dealer.id))},
            {id:'intake',label:'Lägg till klipp',onSelect:()=>navigate(dealerHref(dealer.id,'klipp',{panel:'intake'}))},
            {id:'delete',label:'Ta bort',tone:'danger',disabled:disabled?'Vänta tills registret är läst':undefined,onSelect:()=>openRemoval(dealer.id,dealer.label,true)},
          ]}/></span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Chip tone={coverage.complete?'ok':'warn'} dot>{coverage.complete?'Redo för spel':'Klipp saknas'}</Chip>
          <Chip tone={coverage.speechProfile?'ok':''}>{coverage.speechProfile?'Röstprofil finns':'Ingen röstprofil'}</Chip>
        </div>
        <div className="grid grid-cols-3 gap-3">{parts.map(([label,part])=>{const share=part.total?part.bound/part.total:0;return <div key={label} className="grid gap-1.5">
          <div className="flex items-baseline justify-between text-xs text-sg-muted"><span>{label}</span><b className="font-semibold tabular-nums text-sg-text">{part.bound}/{part.total}</b></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-sg-hover"><div className={share>=1?'h-full rounded-full bg-sg-ok':'h-full rounded-full bg-sg-warn'} style={{width:`${Math.round(share*100)}%`}}/></div></div>;})}</div>
        <div className="border-t border-sg-line-2 pt-3 text-[12.5px] text-sg-muted">{uses.operators.length?`Används av ${uses.operators.map(row=>row.name).join(', ')} · ${plural(uses.rooms.length,'spelbord','spelbord')}`:'Inte tilldelad något bolag'}</div>
      </li>;
    })}</ul>
    {workspace&&trash.length>0&&<Card title="Arkiverade dealers" className="mt-8" aside="Arkiverades före Ta bort och kan bara tas bort">
      <ul className="m-0 grid list-none p-0" aria-label="Arkiverade dealers">{trash.map(row=><li className="flex flex-wrap items-center gap-3 border-t border-sg-line-2 py-3 first:border-t-0 first:pt-0" key={row.dealer.id}><div className="min-w-0 flex-1"><div className="font-semibold">{row.dealer.label}</div>{row.deletion&&<div className="text-[13px] text-sg-muted">Borttagningen påbörjades men blev inte klar</div>}</div>
        <Button size="sm" variant="danger" data-action="delete" disabled={disabled} aria-haspopup="dialog" onClick={()=>openRemoval(row.dealer.id,row.dealer.label,false)}>{row.deletion?'Slutför borttagningen':'Ta bort'}</Button>
      </li>)}</ul>
    </Card>}
    <DealerCreateDialog open={creating} workspace={workspace} blocked={blocked||loading}
      onClose={()=>{setCreating(false);setError('');if(active&&!disabled)createButton.current?.focus();}}
      onWorkspaceChange={setWorkspace} onChanged={onChanged} onBusyChange={setBusy}/>
    <DeleteDialog open={removal!==null} kind="dealer" name={removal?.name??''} disabled={blocked}
      target={{dealerId:removal?.id??'',expectedRevision:removal?.revision??'',active:removal?.active??true}}
      onBusyChange={value=>{lock.current=value;setBusy(value);}} onClose={()=>setRemoval(null)}
      onDeleted={(receipt,check)=>{if(removal)void removed(removal,receipt,check);}}/>
  </HubPage>;
}
