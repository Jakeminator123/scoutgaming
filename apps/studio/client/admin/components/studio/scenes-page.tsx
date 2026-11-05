import {useEffect,useState,type FormEvent} from 'react';
import {Plus} from 'lucide-react';
import type {StudioProject} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import Link,{navigate} from '../../../runtime/navigation';
import {HubPage,Chip,Empty} from '../ui/hub';
import {Button,Loading,cn,focusRing,plural} from '../ui/kit';
import {Field,Input,Label,Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '../ui/form';
import {Sheet} from '../ui/dialog';
import {environmentHref,materialHref} from '../../lib/admin-navigation';
import {environmentCounts,environmentRooms,markEnvironmentDraft} from '../../lib/environment-workspace.mjs';
import {addLane,newCompositionId} from '../../../../components/lane-editor';
import {activeStudioDealers} from '../../../../components/studio-types';
import {DealerFaces} from './dealer-identity-portrait';
import {SceneCover} from './scene-cover';
import {EnvironmentEditor} from './environment-editor';
import {useEnvironmentWorkspace} from './environment-workspace';
import {V3EnvironmentList} from './v3-environments';
import {dealerEnvironmentHref} from '../../lib/scenes/v3-environments.mjs';

// Miljöer (/admin/scenes) in two levels: the list of environments, and one environment's editor (`composition`).
// The list shows the measured environments (V3, each dealer's Dealer Studio versions) first and the older,
// free-placed environments (project.lanes, V2) under Äldre miljöer: the tables still use those until they move to V3.
// Material has its own page (/admin/material); the environments say which of it they allow.
export function ScenesPage({compositionId,game,operator=null,table=null,dealer=null,version=null,visible,blocked,onChanged,refreshKey}:{compositionId:string;game:string|null;operator?:string|null;table?:string|null;dealer?:string|null;version?:string|null;visible:boolean;blocked:boolean;onChanged:()=>void;refreshKey:string|number}) {
  // The environments (catalog, project and the whole video inventory) are read while the page is shown.
  const workspace=useEnvironmentWorkspace({active:visible,refreshKey,onChanged});
  const {data,status,dirty,error}=workspace;
  const [creating,setCreating]=useState<''|'v3'|'v2'>('');
  // Material reads this: its library stays locked while an environment draft is unsaved.
  useEffect(()=>{markEnvironmentDraft(dirty);return()=>markEnvironmentDraft(false);},[dirty]);
  if(compositionId)return <EnvironmentEditor workspace={workspace} laneId={compositionId} game={game==='roulette'?'roulette':'blackjack'} visible={visible} blocked={blocked} operator={operator} table={table} dealer={dealer} version={version} onChanged={onChanged}/>;
  const project=data?.project,counts=environmentCounts(project),lanes=project?.lanes??[],assets=project?.layerAssets??[];
  const dealerOf=(id:string)=>({id,label:project?.dealers.find(row=>row.id===id)?.label??'Okänd dealer'});
  // One primary button: Spara utkast while a draft waits, otherwise Ny miljö (a measured one, under the dealer).
  const actions=<>
    {dirty&&<Button variant="secondary" disabled={workspace.busy} onClick={()=>{if(confirm('Kasta dina osparade ändringar och läs in det sparade utkastet?'))workspace.discard();}}>Kasta ändringar</Button>}
    {dirty&&<Button variant="primary" disabled={workspace.busy||blocked||workspace.conflicts.length>0} onClick={()=>void workspace.save()}>Spara utkast</Button>}
    <Button variant={dirty?'secondary':'primary'} disabled={!project||blocked||workspace.busy} onClick={()=>setCreating('v3')}><Plus aria-hidden="true"/>Ny miljö</Button></>;
  const newOlder=<Button variant="secondary" disabled={!project||blocked||workspace.busy} onClick={()=>setCreating('v2')}><Plus aria-hidden="true"/>Ny äldre miljö</Button>;
  return <HubPage title="Miljöer" actions={actions}
    intro="En miljö är en uppmätt uppsättning för en dealer: dealerversion, bakgrund, bordsgrafik och stol. Äldre miljöer placeras för hand; spelborden använder dem tills de flyttats till en uppmätt miljö och får en ändring när de publiceras."
    note={dirty?'Osparat utkast. Spara innan du lämnar sidan.':<>Välj en miljö för att se den eller ändra lager, placering och lobbybild. Filerna laddas upp under <Link href={materialHref('bakgrund')} className="font-semibold text-inherit">Material</Link>{project?` (${plural(counts.material,'fil','filer')})`:''}.</>}>
    {status==='error'&&!data&&<Empty chip={null} title="Miljöerna kunde inte läsas" text={error||'Projektet svarade inte.'} action={<Button variant="secondary" onClick={()=>void workspace.load()}>Försök igen</Button>}/>}
    {!data&&status!=='error'&&<Loading label="Läser miljöerna…" rows={3}/>}
    {data&&<div className="grid gap-8">
    <V3EnvironmentList dealers={activeStudioDealers(data.project)} active={visible} refreshKey={refreshKey}/>
    <section className="grid gap-3" aria-labelledby="older-environments-title">
    <div className="flex flex-wrap items-center justify-between gap-2"><div className="grid gap-1"><h2 id="older-environments-title" className="m-0 text-[16px] font-semibold">Äldre miljöer</h2>
      <p className="m-0 max-w-[72ch] text-[12.5px] text-sg-muted">Fritt placerade, utan mätning (V2). Spelborden binds till dem tills de flyttats till uppmätta miljöer.</p></div>{lanes.length>0&&newOlder}</div>
    {lanes.length?<div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3" role="list" aria-label="Äldre miljöer">{lanes.map(lane=>{
      const used=environmentRooms(data.catalog,lane.id),dealers=lane.layers.dealer.allowed.map(dealerOf);
      return <Link key={lane.id} role="listitem" href={environmentHref(lane.id)} className={cn('group grid overflow-hidden rounded-[10px] border border-sg-border bg-sg-surface text-sg-text no-underline transition-colors duration-200 hover:border-sg-faint motion-reduce:transition-none',focusRing)}>
        <SceneCover lane={lane} assets={assets} dealer={dealers.find(row=>row.id===lane.layers.dealer.default)??dealers[0]}/>
        <span className="grid gap-2 p-4">
          <span className="flex items-center justify-between gap-2"><span className="truncate font-semibold group-hover:underline">{lane.label}</span><Chip tone={used.length?'live':'off'} dot>{used.length?plural(used.length,'spelbord','spelbord'):'Oanvänd'}</Chip></span>
          <span className="text-[12.5px] text-sg-muted"><DealerFaces dealers={dealers} empty="Inga dealers ännu"/></span>
          {used.length>0&&<span className="truncate text-xs text-sg-faint">Används av {used.map(room=>room.name).join(', ')}</span>}
        </span>
      </Link>;})}</div>
      :<Empty chip={null} title="Inga äldre miljöer" text="Ett spelbord binds i dag till en äldre miljö när det skapas. Skapa en här tills spelborden kan använda uppmätta miljöer." action={newOlder}/>}
    </section></div>}
    {project&&<NewMeasuredEnvironment open={creating==='v3'} project={project} onClose={()=>setCreating('')}/>}
    {project&&<NewEnvironment open={creating==='v2'} project={project} onClose={()=>setCreating('')} onCreate={(next,id)=>{workspace.edit(next);setCreating('');navigate(environmentHref(id));}}/>}
  </HubPage>;
}

// "Ny miljö": a measured environment is a version saved under the dealer, so the side panel only picks the dealer
// and opens its Miljö tab, where Nytt underlag starts the version.
function NewMeasuredEnvironment({open,project,onClose}:{open:boolean;project:StudioProject;onClose:()=>void}) {
  const dealers=activeStudioDealers(project);
  const [dealer,setDealer]=useState('');
  return <Sheet open={open} title="Ny miljö" description="En uppmätt miljö sparas som en version under dealern. Välj dealer för att fortsätta i dealerns miljö." onClose={onClose}>
    <div className="grid gap-4">
      <div className="grid gap-1.5"><Label htmlFor="new-measured-dealer">Dealer</Label>
        <Select value={dealer} onValueChange={setDealer}><SelectTrigger id="new-measured-dealer"><SelectValue placeholder="Välj dealer"/></SelectTrigger>
          <SelectContent>{dealers.map(row=><SelectItem key={row.id} value={row.id}>{row.label}</SelectItem>)}</SelectContent></Select>
        {!dealers.length&&<p className="m-0 text-[12.5px] text-sg-muted">Registrera först en dealer under <Link href="/admin/dealers" className="font-semibold text-inherit">Dealers</Link>.</p>}</div>
      <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Avbryt</Button><Button variant="primary" disabled={!dealers.some(row=>row.id===dealer)} onClick={()=>{onClose();navigate(dealerEnvironmentHref(dealer));}}>Till dealerns miljö</Button></div>
    </div>
  </Sheet>;
}

// "Ny äldre miljö" in a side panel: a name and the dealer it starts with. The environment is created in the draft and
// opened; Spara utkast saves it, as every other environment edit.
function NewEnvironment({open,project,onClose,onCreate}:{open:boolean;project:StudioProject;onClose:()=>void;onCreate:(project:StudioProject,id:string)=>void}) {
  const dealers=activeStudioDealers(project);
  const [label,setLabel]=useState(''),[dealer,setDealer]=useState(''),[error,setError]=useState('');
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const name=label.trim();if(!name||!dealers.some(row=>row.id===dealer))return;
    try{const id=newCompositionId(project,name);onCreate(addLane(project,id,name,dealer),id);setLabel('');setDealer('');setError('');}
    catch(cause){setError((cause as Error).message);}
  }
  return <Sheet open={open} title="Ny äldre miljö" description="Namnet visas i Admin och portalen. Ett tekniskt id skapas automatiskt. Placeringen sätts för hand under Lager och placering." onClose={onClose}>
    <form className="grid gap-4" onSubmit={submit}>
      <Field label="Namn"><Input value={label} required maxLength={80} onChange={event=>setLabel(event.target.value)}/></Field>
      <div className="grid gap-1.5"><Label htmlFor="new-environment-dealer">Dealer</Label>
        <Select value={dealer} onValueChange={setDealer}><SelectTrigger id="new-environment-dealer"><SelectValue placeholder="Välj dealer"/></SelectTrigger>
          <SelectContent>{dealers.map(row=><SelectItem key={row.id} value={row.id}>{row.label}</SelectItem>)}</SelectContent></Select>
        {!dealers.length&&<p className="m-0 text-[12.5px] text-sg-muted">Registrera först en dealer under <Link href="/admin/dealers" className="font-semibold text-inherit">Dealers</Link>.</p>}</div>
      {error&&<p role="alert" className="m-0 text-[13px] text-sg-danger">{error}</p>}
      <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Avbryt</Button><Button variant="primary" type="submit" disabled={!label.trim()||!dealer}>Skapa miljö</Button></div>
    </form>
  </Sheet>;
}
