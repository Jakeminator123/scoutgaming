import {useEffect,useState} from 'react';
import {Upload} from 'lucide-react';
import Link, {navigate,useSearchParams} from '../../../runtime/navigation';
import {HubPage,Crumbs,Tabs,Chip,Card,Row,Empty,Note,Steps,ActionMenu,PreviewFlyout,pageClass,AsideLink} from '../ui/hub';
import {buttonVariants,cn,Footnote,plural,TechnicalDetails,textLinkClass} from '../ui/kit';
import {adminDealerTabs,adminDealerSteps,environmentHref} from '../../lib/admin-navigation';
import type {Workspace} from '../../lib/connected-studio.mjs';
import type {StudioProject} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import {dealerCoverage,dealerStill,dealerTemplates,dealerUses} from '../../lib/dealers/dealer-coverage.mjs';
import {DealerAvatar} from './dealer-identity-portrait';
import {WorkspaceTool} from './workspace-tools';
import {TaldriftPanel} from './taldrift-panel';
import {ResourceConnections} from './resource-connections';
import {SavedScenePreview} from './saved-scene-preview';
import {ScenePreview} from './scene-preview';
import {DealerTimingAction} from './clip-timing';
import {DealerFilmedProfilePanel} from './dealer-filmed-profile';
import {DeleteDialog} from './delete-dialog';
import {deletionNotice} from '../../lib/deletion.mjs';
import {DealerRelease} from './dealer-release';
import {dealerUnsavedLabel,type DealerDraftControl,type DealerVersionDraft} from '../../lib/dealer-release.mjs';

type Props={part:'head'|'tail';dealerId:string;tab:string;workspace:Workspace|null;saved:StudioProject|null;onMaterialChanged?:()=>void;
  /** The clip map's draft (connected-clip-map.tsx onDraftControl) for Spara och publicera; importBusy while Importera mapp runs. */
  draft?:DealerDraftControl|null;importBusy?:boolean;
  /** The Miljö tab's version form (dealer-studio-v3.tsx), while it is mounted. */
  versionDraft?:DealerVersionDraft|null};
const base=(dealerId:string)=>'/admin/dealers/'+encodeURIComponent(dealerId);
type Coverage=ReturnType<typeof dealerCoverage>;
function Meter({label,part}:{label:string;part:{bound:number;total:number}}) {
  const share=part.total?part.bound/part.total:0;
  return <div className="grid min-w-[120px] flex-1 gap-1.5"><div className="flex items-baseline justify-between text-xs text-sg-muted"><span>{label}</span><b className="font-semibold tabular-nums text-sg-text">{part.bound}/{part.total}</b></div>
    <div className="h-1.5 overflow-hidden rounded-full bg-sg-hover"><div className={cn('h-full rounded-full',share>=1?'bg-sg-ok':'bg-sg-warn')} style={{width:`${Math.round(share*100)}%`}}/></div></div>;
}

// The dealer nav: header with portrait, status and actions, Jakobs six steps, tabs. The clip map (Klipp,
// Röst och persona, Inställningar) is mounted by entry.tsx between head and tail so one instance serves all three
// tabs; Miljö mounts Dealer Studio (the V3 versions) there and gets the dealer's landings in the tail.
export function DealerHub({part,dealerId,tab,workspace,saved,onMaterialChanged,draft=null,importBusy=false,versionDraft=null}:Props) {
  const query=useSearchParams();
  // Svarsbiblioteket and Dialogtest keep their drafts across tab changes on this dealer.
  const [talVisited,setTalVisited]=useState(tab==='tal');
  // Ta bort (Q7) opens the server's check here; the removed dealer's page leaves for the list.
  const [removing,setRemoving]=useState(false),[removedNotice,setRemovedNotice]=useState('');
  useEffect(()=>{if(tab==='tal')setTalVisited(true);},[tab]);
  const dealer=workspace?.project.dealers.find(row=>row.id===dealerId);
  const coverage=workspace&&dealer?dealerCoverage(workspace.project,workspace.inventory,dealer.id):null;
  const templates=workspace&&dealer?dealerTemplates(workspace.project,dealer.id):[];
  const uses=workspace&&dealer?dealerUses(workspace.catalog,dealer.id):{rooms:[],operators:[]};
  const trashed=workspace?.project.dealerTrash?.find(row=>row.dealer.id===dealerId);
  const label=dealer?.label??trashed?.dealer.label??'Dealer';
  const href=(flik:string,extra:Record<string,string>={})=>base(dealerId)+'?'+new URLSearchParams({flik,...extra});
  const publishedRoom=uses.rooms.find(room=>room.published)??uses.rooms[0];
  // Each step's done state is read from the register, never stored: clips per slot, speech slots with a standard
  // take, at least one environment that allows the dealer, a table that uses the dealer, a published table.
  const steps=[
    {label:adminDealerSteps[0],done:Boolean(dealer),href:'/admin/dealers'},
    {label:adminDealerSteps[1],done:Boolean(coverage&&coverage.deal.bound===coverage.deal.total&&coverage.idle.bound===coverage.idle.total&&coverage.deal.total>0),href:href('klipp')},
    {label:adminDealerSteps[2],done:Boolean(coverage&&coverage.speech.total>0&&coverage.speech.bound===coverage.speech.total),href:href('tal')},
    {label:adminDealerSteps[3],done:templates.length>0,href:href('miljo')},
    {label:adminDealerSteps[4],done:uses.rooms.length>0,href:uses.rooms[0]?`/admin/rooms/${encodeURIComponent(uses.rooms[0].id)}`:'/admin/companies?tab=spelbord&view=create'},
    {label:adminDealerSteps[5],done:uses.rooms.some(room=>room.published),href:publishedRoom?`/admin/rooms/${encodeURIComponent(publishedRoom.id)}`:'/admin/companies?tab=spelbord'},
  ];
  const technical:[string,string][]=dealer?[['Dealer-id',dealer.id],['Lagringsmapp',`dealers/${dealer.id}/`],...templates.map(lane=>['Miljö '+lane.label,lane.id] as [string,string])]:[];
  // One unsaved indicator for the dealer, beside the status chip: what is unsaved and where (the clip map's project
  // draft, a changed version under Miljö). Spara och publicera saves both.
  const unsaved=dealer?dealerUnsavedLabel({clipMap:Boolean(draft?.dealerId===dealer.id&&draft.unsaved),version:Boolean(versionDraft?.dirty)}):'';
  const usedBy=uses.operators.length?`Används av ${uses.operators.map(row=>row.name).join(', ')}`:'Inte tilldelad något bolag';
  // The page template (R6): Crumbs as eyebrow, the title with its status chip, actions on the right, then Steps and
  // the tab row in the header's tab slot. One primary (R1): Spara och publicera when an open table uses the dealer
  // (secondary on Miljö, whose primary is Spara ny version). Without such a table it is not shown (R3) and the clip
  // map's Spara utkast is the primary.
  if(part==='head')return <HubPage wide continued
    title={<span className="inline-flex items-center gap-4">{dealer?<DealerAvatar dealer={dealer} still={dealerStill(workspace!.project,workspace!.inventory,dealer.id)} size={60}/>:null}<span>{label}</span></span>}
    chip={<>{coverage?<Chip tone={coverage.complete?'ok':'warn'} dot>{coverage.complete?'Redo för spel':'Klipp saknas'}</Chip>:trashed?<Chip tone="off">arkiverad</Chip>:null}
      {unsaved&&<span data-unsaved=""><Chip tone="warn" dot>{unsaved}</Chip></span>}</>}
    eyebrow={<Crumbs items={[{label:'Dealers',href:'/admin/dealers'},{label}]}/>}
    intro={workspace?dealer?`${usedBy} · ${plural(uses.rooms.length,'spelbord','spelbord')} · tillåten i ${plural(templates.length,'miljö','miljöer')}`:trashed?'Dealern arkiverades före Ta bort och kan bara tas bort, under Dealers.':removedNotice||'Dealern finns inte i registret.':'Läser register…'}
    actions={<>
      {dealer&&<DealerRelease dealerId={dealer.id} dealerName={label} workspace={workspace} control={draft} version={versionDraft} importBusy={importBusy} primary={tab!=='miljo'} onChanged={onMaterialChanged}/>}
      {tab==='klipp'&&dealer&&<Link className={buttonVariants()} href={href('klipp',{panel:'intake'})}><Upload aria-hidden="true"/>Lägg till klipp</Link>}
      {dealer&&<ActionMenu name={label} actions={[
        {id:'delete',label:'Ta bort',tone:'danger',disabled:workspace?undefined:'Vänta tills registret är läst',onSelect:()=>setRemoving(true)},
      ]}/>}
      {dealer&&workspace&&<DeleteDialog open={removing} kind="dealer" name={label} target={{dealerId:dealer.id,expectedRevision:workspace.project.revision,active:true}}
        onClose={()=>setRemoving(false)} onDeleted={(receipt,check)=>{setRemoving(false);setRemovedNotice(deletionNotice(label,receipt,check));onMaterialChanged?.();navigate('/admin/dealers');}}/>}
    </>}
    tabs={<>{dealer&&<Steps steps={steps}/>}<Tabs items={adminDealerTabs} active={tab} counts={coverage?{klipp:`${coverage.deal.bound+coverage.idle.bound+coverage.speech.bound}/${coverage.deal.total+coverage.idle.total+coverage.speech.total}`,miljo:templates.length,anvands:uses.rooms.length}:{}}/></>}>
    {tab==='klipp'&&coverage&&<div className="mb-1 flex flex-wrap items-end gap-x-6 gap-y-3 rounded-[10px] border border-sg-border bg-sg-surface px-4 py-3">
      <span className="text-[12.5px] font-semibold text-sg-text">Krävs för spel</span>
      <Meter label="Giv" part={coverage.deal}/><Meter label="Tal" part={coverage.speech}/><Meter label="Vila" part={coverage.idle}/>
      <span className="text-xs text-sg-faint">Skoövergångar och {plural(coverage.optional.total,'replik','repliker')} är frivilliga.</span>
      {/* Spelbordet publiceras bara med uppmätta klipp; mätningen ger inget nytt bild- eller talgodkännande. */}
      <div className="ml-auto"><DealerTimingAction inventory={workspace?.inventory} dealerId={dealerId} onDone={onMaterialChanged}/></div>
    </div>}
    {tab==='installningar'&&coverage&&<ApprovalCard coverage={coverage} templates={templates}/>}
    {tab==='installningar'&&dealer&&<TechnicalDetails items={technical}/>}
  </HubPage>;
  // Tail: what each tab shows below (or instead of) the clip map and Dealer Studio.
  if(!dealer)return null;
  return <div className={cn(pageClass,'max-w-none pt-0')}>
    {tab==='klipp'&&<DealerPreview dealerId={dealer.id} templates={templates} saved={saved} workspace={workspace}/>}
    {talVisited&&<div className="mt-5 grid gap-4" hidden={tab!=='tal'}>
      <Note tone="warn">Talkedjan byggs om, likadant för alla dealers: text, röst och läppsynk. Verktygen nedan fungerar som i dag.</Note>
      <Card title="Taldrift" aside="Talets GPU-läge"><TaldriftPanel dealerId={dealer.id}/></Card>
      <Card title="Svarsbibliotek" aside="Dealerns inspelade svar i kategorier"><WorkspaceTool section="replies" overrides={{dealer:dealer.id}}/></Card>
      <Card title="Dialogtest" aside="Chatta med dealern">{query.get('verktyg')==='dialog'?<WorkspaceTool section="dealer-agent" overrides={{dealer:dealer.id}}/>:<p className="m-0 flex flex-wrap items-center gap-3"><Link className={buttonVariants()} href={href('tal',{verktyg:'dialog'})}>Öppna Dialogtest</Link><span className="text-[12.5px] text-sg-muted">Chattar med dealerns sparade persona, inte med inspelade tagningar.</span></p>}</Card>
    </div>}
    {tab==='miljo'&&<DealerGeometry dealerId={dealer.id} templates={templates} saved={saved} workspace={workspace} onSaved={onMaterialChanged}/>}
    {tab==='anvands'&&<div className="mt-5 grid gap-4">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card title="Spelbord">{uses.rooms.length?<div className="grid">{uses.rooms.map(room=><Row key={room.id} chip={<Chip tone={room.state==='live'?'ok':'warn'} dot>{room.state==='live'?'öppet':'pausat'}</Chip>} title={room.name} text={`${workspace!.catalog.administration.operators.find(row=>row.id===room.operatorId)?.name??'Okänt bolag'} · ${room.published?'publicerat':'inte publicerat'}`} href={`/admin/rooms/${encodeURIComponent(room.id)}`}/>)}</div>:<p className="m-0 text-[12.5px] text-sg-muted">Inga spelbord använder dealern.</p>}</Card>
        <Card title="Bolag">{uses.operators.length?<div className="grid">{uses.operators.map(operator=><Row key={operator.id} chip={<Chip>{operator.packageRevision===null?'ingen version':`version ${operator.packageRevision}`}</Chip>} title={operator.name} text="via spelbordens miljöer" href={`/admin/companies/${encodeURIComponent(operator.id)}?flik=versioner`}/>)}</div>:<p className="m-0 text-[12.5px] text-sg-muted">Inte tilldelad något bolag.</p>}</Card>
        <Card title="Miljöer">{templates.length?<div className="grid">{templates.map(lane=><Row key={lane.id} chip={<Chip tone={lane.isDefault?'accent':''}>{lane.isDefault?'förval':'tillåten'}</Chip>} title={lane.label} text={lane.isDefault?'Dealern är förvald i miljön':'Dealern kan väljas i miljön'} href={environmentHref(lane.id,{dealer:dealer.id})}/>)}</div>:<p className="m-0 text-[12.5px] text-sg-muted">Ingen miljö tillåter dealern ännu.</p>}</Card>
      </div>
      <Card title="Alla kopplingar" aside={<AsideLink href={'/admin/system?flik=beroenden&dealer='+encodeURIComponent(dealer.id)}>Beroenden under System</AsideLink>}><ResourceConnections embedded context={'?dealer='+encodeURIComponent(dealer.id)}/></Card>
    </div>}
    {(tab==='miljo'||tab==='anvands')&&<TechnicalDetails items={technical}/>}
  </div>;
}

function ApprovalCard({coverage,templates}:{coverage:Coverage;templates:{id:string}[]}) {
  const rows:[string,boolean][]=[
    [`Hela givbanken (${coverage.deal.bound}/${plural(coverage.deal.total,'fack','fack')})`,coverage.deal.total>0&&coverage.deal.bound===coverage.deal.total],
    [`Vila (${coverage.idle.bound}/${coverage.idle.total})`,coverage.idle.total>0&&coverage.idle.bound===coverage.idle.total],
    [`Talfack med standardtagning (${coverage.speech.bound}/${coverage.speech.total})`,coverage.speech.total>0&&coverage.speech.bound===coverage.speech.total],
    [`Tillåten i minst en miljö (${templates.length})`,templates.length>0],
  ];
  return <Card title="Redo för spel" aside="Det som krävs innan dealern tilldelas" className="mt-3">
    <div className="grid">{rows.map(([text,ok])=><Row key={text} chip={ok?<Chip tone="ok">klart</Chip>:<Chip tone="danger">saknas</Chip>} title={text}/>)}</div>
    <Footnote>Checklistan visar läget. Dealern tilldelas under bolagets flik Versioner i <Link href="/admin/companies" className={textLinkClass}>Bolag och spelbord</Link>.</Footnote>
  </Card>;
}

function DealerPreview({dealerId,templates,saved,workspace}:{dealerId:string;templates:{id:string;label:string}[];saved:StudioProject|null;workspace:Workspace|null}) {
  const [open,setOpen]=useState(false),[laneId,setLaneId]=useState('');
  const lane=templates.find(row=>row.id===laneId)??templates[0];
  return <PreviewFlyout title="Förhandsvisning · sparad miljö" open={open} onOpenChange={setOpen}>
    {templates.length>1&&<label className="mb-3 grid gap-1.5 text-[13px] font-semibold">Miljö<select value={lane?.id??''} onChange={event=>setLaneId(event.target.value)} className="h-9 rounded-lg border border-sg-border bg-sg-surface px-2.5 font-normal text-sg-text">{templates.map(row=><option key={row.id} value={row.id}>{row.label}</option>)}</select></label>}
    {!templates.length&&<Empty chip={null} title="Ingen miljö tillåter dealern" action={<Link className={buttonVariants()} href={environmentHref()}>Till Miljöer</Link>}/>}
    {lane&&<ScenePreview active={open} laneId={lane.id} dealerId={dealerId} game="blackjack" revision={saved?.revision} saved={workspace?{project:saved??workspace.project,inventory:workspace.inventory}:null}/>}
    <Footnote>Visar den sparade miljön med dealerns vila, så som den ser ut på dator.</Footnote>
  </PreviewFlyout>;
}

// Miljö: below Dealer Studio (the V3 versions, mounted by entry.tsx) sit the dealer's landings (where the hand
// lays cards, the geometry a miljö is measured against) and the environments that allow the dealer.
function DealerGeometry({dealerId,templates,saved,workspace,onSaved}:{dealerId:string;templates:{id:string;label:string}[];saved:StudioProject|null;workspace:Workspace|null;onSaved?:()=>void}) {
  const [open,setOpen]=useState(false);
  return <div className="mt-5 grid gap-4">
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="Landningar" aside="Var dealerns hand lägger kort">
        <Footnote className="mb-3 mt-0">Profilen kopplar varje givklipp till kortets bana, landning och handens poser. Bordsgrafiken ritas efter dealern, inte tvärtom.</Footnote>
        <DealerFilmedProfilePanel key={dealerId} dealerId={dealerId} workspace={workspace} saved={saved} onSaved={onSaved}/>
      </Card>
      <Card title="Så ser det ut i spelbilden" aside="Dator">
        {templates.length?<><button type="button" className={buttonVariants()} onClick={()=>setOpen(value=>!value)} aria-expanded={open}>{open?'Stäng förhandsvisningen':'Provspela sparad miljö'}</button>{open&&<div className="mt-3"><SavedScenePreview active presentationLaneId={templates[0].id} revision={saved?.revision} dealerId={dealerId} game="blackjack"/></div>}</>:<Empty chip={null} title="Ingen miljö tillåter dealern ännu" action={<Link className={buttonVariants()} href={environmentHref()}>Till Miljöer</Link>}/>}
        <Footnote>Lagrens storlek och läge ändras i miljöns <Link href={templates[0]?environmentHref(templates[0].id,{dealer:dealerId})+'#lager':environmentHref()} className={textLinkClass}>Lager och placering</Link>.</Footnote>
      </Card>
    </div>
    <Card title={`Miljöer som tillåter dealern (${templates.length})`} aside={<AsideLink href={environmentHref()}>Miljöer</AsideLink>}>
      {templates.length?<div className="grid">{templates.map(lane=><Row key={lane.id} chip={<Chip>miljö</Chip>} title={lane.label} text="Dealern kan väljas i miljön" href={environmentHref(lane.id,{dealer:dealerId})}/>)}</div>:<Empty chip={null} title="Ingen miljö tillåter dealern ännu" text="Steget Miljö är klart när minst en miljö tillåter dealern. Skapa eller öppna en miljö under Miljöer och tillåt dealern där; versionerna ovan är underlaget." action={<Link className={buttonVariants()} href={environmentHref()}>Till Miljöer</Link>}/>}
    </Card>
  </div>;
}
