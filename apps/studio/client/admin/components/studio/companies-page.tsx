import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowRight,ExternalLink,Plus,Presentation} from 'lucide-react';
import Link, {navigate,useSearchParams} from '../../../runtime/navigation';
import {HubPage,Crumbs,Tabs,Chip,Card,Row,Empty,KV,Note,PreviewFlyout,ActionMenu,AsideLink} from '../ui/hub';
import {Badge,Button,buttonVariants,chipVariants,EmptyState,Footnote,formatNumber,Loading,plural,TechnicalDetails} from '../ui/kit';
import {Dialog,Sheet} from '../ui/dialog';
import {fieldClass} from '../ui/form';
import {DataTable,type Column} from '../ui/data-table';
import {companyListGroups} from '../../lib/studio-resource-lifecycle.mjs';
import {adminCompanyListTabs,adminCompanyTabs,adminRoomTabs,adminTabId} from '../../lib/admin-navigation';
import {createStudioClient,shareWorkspace,type Catalog,type Workspace} from '../../lib/connected-studio.mjs';
import {dealerChoices,defaultLanguage,laneChoices,newLaneText,QUICK_CREATE_NO_DEALER,QUICK_CREATE_STEPS,quickCreateDefaults,roomName,runQuickCreate,type QuickChoice,type QuickMemo,type QuickStepId,type QuickStepStatus} from '../../lib/room-quick-create.mjs';
import {roomLimitProfiles} from '../../../../lib/rooms/room-limit-profiles.mjs';
import type {StudioProject} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import type {AppearanceRoomStatus} from '../../../../components/partner-appearance';
import {RegisteredStudio} from './registered-studio';
import {StandardAppearanceChoice} from './standard-appearance';
import {CompanyCreate} from '../../../../components/company-create';
import {CompanyTeam} from '../../../../components/company-team';
import type {CompanyIdentity} from '../../../../components/company-form';
import {ScenePreview} from './scene-preview';
import {RoomPicture} from './room-picture';
import {RoomSettingsWarning,RoomStateChip} from './room-settings-warning';
import {DealerAvatar,DealerFaces} from './dealer-identity-portrait';
import {PartnerJournal} from '../../../../components/partner-journal-loader.mjs';
import {DeleteButton,DeleteDialog} from './delete-dialog';
import {deletionNotice,type DeletionCheck,type DeletionReceipt} from '../../lib/deletion.mjs';

type Props={page:'companies'|'company'|'room';id:string;active:boolean;disabled:boolean;onChanged:()=>void};
type Operator=Catalog['administration']['operators'][number];type Room=Catalog['administration']['rooms'][number];
// Status chips in the direction's tones: live (öppet, aktivt, publicerat), warn (pausat, avstängt) and the
// neutral pair for a draft or an old archive (hollow dot), never the error tone for an ordinary state.
// An open room without published game settings reads "förbereds" (room-settings-warning.tsx).
const stateChip=(room:Room)=><RoomStateChip room={room}/>;
const publishedChip=(room:Room)=>room.published?<Chip tone="live">publicerat</Chip>:<Chip tone="draft">inte publicerat</Chip>;
const operatorChip=(operator:Operator)=><Chip tone={operator.archivedAt?'off':operator.status==='active'?'live':'warn'} dot>{operator.archivedAt?'arkiverat':operator.status==='active'?'aktivt':'avstängt'}</Chip>;
const companyHref=(operator:Pick<Operator,'id'>,flik='spelbord')=>`/admin/companies/${encodeURIComponent(operator.id)}?flik=${flik}`;
const roomHref=(room:Room,flik='utseende')=>`/admin/rooms/${encodeURIComponent(room.id)}?flik=${flik}`;
const games:Record<string,string>={blackjack:'Blackjack',roulette:'Roulette'};
const gameLabel=(game:string|undefined)=>games[game??'']??'Spel';
const version=(operator:Operator)=>operator.packageRevision===null?'ingen publicering':`version ${operator.packageRevision}`;
const linkClass='font-semibold text-sg-text no-underline hover:underline';
const pill=(on:boolean)=>chipVariants({selected:on});

// Bolag och spelbord: the company list and all rooms (two tabs), one nav per company and the room editor.
// Reads the registered catalog once per visit; the editors read their own contracts as before.
export function CompaniesPage({page,id,active,disabled,onChanged}:Props) {
  const query=useSearchParams();
  const [catalog,setCatalog]=useState<Catalog|null>(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
  const [roomStatus,setRoomStatus]=useState<AppearanceRoomStatus|null>(null);
  const [teamIdentity,setTeamIdentity]=useState<{requestedId:string;operator:CompanyIdentity}|null>(null),[createBusy,setCreateBusy]=useState(false);
  // Ta bort (Q7) on the room page; the notice survives the move to the company's list.
  const [removingRoom,setRemovingRoom]=useState(false),[removed,setRemoved]=useState('');
  const teamTab=page==='company'&&adminTabId('company',query.get('flik'))==='team';
  const createCompany=page==='companies'&&adminTabId('companies',query.get('tab'))==='bolag'&&query.get('view')==='create';
  useEffect(()=>{
    if(!active||teamTab||createCompany)return;
    const controller=new AbortController();
    void (async()=>{try{
      const response=await fetch('/admin/_data/catalog',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{accept:'application/json'},signal:controller.signal});
      if(!response.ok)throw Error([401,403].includes(response.status)?'Din inloggning saknas eller har gått ut.':'Katalogen kunde inte läsas.');
      const text=await response.text();
      if(text.length>2*1024*1024)throw Error('Katalogen är för stor.');
      const value=JSON.parse(text);
      if(value.schemaVersion!==1||value.source!=='registered'||!['operators','rooms','dealers','compositions'].every(key=>Array.isArray(value.administration?.[key])))throw Error('Katalogens form kunde inte verifieras.');
      if(!controller.signal.aborted){setCatalog(value);setError('');shareWorkspace({catalog:value});}
    }catch(cause){if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'Katalogen kunde inte läsas.');}})();
    return()=>controller.abort();
  },[active,refresh,page,id,teamTab,createCompany]);
  useEffect(()=>{setRoomStatus(null);},[page,id]);
  const changed=()=>{setRefresh(value=>value+1);onChanged();};
  const operators=catalog?.administration.operators??[],compositions=catalog?.administration.compositions??[];
  // The saved project revision that "Provspela sparad miljö" starts against (room preview and Nytt spelbord).
  const revision=catalog?.administration.revisions?.project;
  // Ta bort is one step (Q7). Companies and rooms archived before it are listed beside the others, marked
  // arkiverat, and can only be removed.
  const groups=companyListGroups(operators,catalog?.administration.rooms??[]);
  const rooms=groups.rooms,archived=groups.archivedRooms;
  const operatorName=(operatorId:string)=>operators.find(row=>row.id===operatorId)?.name??'Okänt bolag';
  const laneLabel=(laneId:string)=>compositions.find(row=>row.id===laneId)?.name??'Okänd miljö';
  const status=error?<p role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-sg-warn-bg px-3.5 py-2.5 text-[13px] text-sg-warn">{error} <button type="button" className={buttonVariants({size:'sm'})} onClick={()=>setRefresh(value=>value+1)}>Försök igen</button></p>:!catalog?<Card className="mb-4"><Loading label="Läser katalogen…" rows={4}/></Card>:null;
  const roomColumns=(withOperator:boolean):Column<Room>[]=>[
    {id:'name',header:'Spelbord',sort:room=>room.name,cell:room=><span className="flex items-center gap-3"><RoomPicture room={room} className="h-10 w-16 max-md:h-9 max-md:w-14"/><span className="min-w-0"><Link className={linkClass} href={roomHref(room)}>{room.name}</Link><span className="block text-[12.5px] text-sg-muted">{gameLabel(room.game)}</span></span></span>},
    ...(withOperator?[{id:'operator',header:'Bolag',sort:(room:Room)=>operatorName(room.operatorId),cell:(room:Room)=><Link className="text-sg-text no-underline hover:underline" href={companyHref({id:room.operatorId},'spelbord')}>{operatorName(room.operatorId)}</Link>}]:[]),
    {id:'dealers',header:'Dealer',sort:room=>room.dealers.map(dealer=>dealer.name).join(', '),cell:room=><DealerFaces dealers={room.dealers.map(dealer=>({id:dealer.id,label:dealer.name}))}/>},
    {id:'scene',header:'Miljö',sort:room=>laneLabel(room.compositionId),cell:room=>laneLabel(room.compositionId)},
    {id:'state',header:'Läge',sort:room=>room.state,cell:room=><span className="grid justify-items-start gap-1">{stateChip(room)}<RoomSettingsWarning room={room} compact/></span>},
    {id:'published',header:'Publicerat',sort:room=>room.published?1:0,cell:publishedChip},
    {id:'open',header:<span className="sr-only">Åtgärder</span>,align:'right',cell:room=><Link className={buttonVariants({size:'sm'})} href={roomHref(room)}>Öppna</Link>},
  ];
  const deleted=(name:string)=>(receipt:DeletionReceipt,check:DeletionCheck)=>{setRemoved(deletionNotice(name,receipt,check));changed();};
  const notice=removed?<p role="status" className="mb-4 rounded-lg bg-sg-accent-bg px-3.5 py-2.5 text-[13px] text-sg-text">{removed}</p>:null;
  // Rooms archived before Ta bort: no editor, only Ta bort with the server's check.
  const archivedRooms=(list:Room[],withOperator:boolean)=>list.length>0&&<Card title="Arkiverade spelbord" aside="Arkiverades före Ta bort och kan bara tas bort" className="mt-4">
    <ul className="m-0 grid list-none p-0" aria-label="Arkiverade spelbord">{list.map(room=><li key={room.id} className="flex flex-wrap items-center gap-3 border-t border-sg-line-2 py-3 first:border-t-0 first:pt-0">
      <div className="min-w-0 flex-1"><div className="font-semibold">{room.name}</div><div className="text-[12.5px] text-sg-muted">{[gameLabel(room.game),laneLabel(room.compositionId),...(withOperator?[operatorName(room.operatorId)]:[])].join(' · ')}</div></div>
      <DeleteButton kind="room" name={room.name} target={{id:room.id,operatorId:room.operatorId}} disabled={disabled} onDeleted={deleted(room.name)}/>
    </li>)}</ul>
  </Card>;

  if(page==='companies'){
    const tab=adminTabId('companies',query.get('tab')),filter=query.get('operator')??'',create=query.get('view')==='create';
    const list=filter?rooms.filter(room=>room.operatorId===filter):rooms;
    const createOperator=operators.find(row=>row.id===filter&&row.status==='active'&&!row.archivedAt)??operators.find(row=>row.status==='active'&&!row.archivedAt);
    // The company filter belongs to the header, under the tab row it filters (R6); chips are 40 px (R2).
    const filters=(base:string,choices:Operator[])=><div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filtrera på bolag"><Link href={base} className={pill(!filter)} aria-current={!filter?'true':undefined}>Alla bolag</Link>{choices.map(operator=><Link key={operator.id} href={base+'&operator='+encodeURIComponent(operator.id)} className={pill(filter===operator.id)} aria-current={filter===operator.id?'true':undefined}>{operator.name}</Link>)}</div>;
    return <HubPage eyebrow="Bolag" title="Bolag och spelbord" intro="Varje bolag har ett eget nav: spelbord, team, versioner och inställningar. Alla bolags spelbord finns på en flik."
      actions={tab==='bolag'?<Link className={buttonVariants({variant:'primary'})} href="/admin/companies?tab=bolag&view=create"><Plus aria-hidden="true"/>Nytt bolag</Link>:tab==='spelbord'?<Link className={buttonVariants({variant:'primary'})} href={'/admin/companies?tab=spelbord&view=create'+(filter?'&operator='+encodeURIComponent(filter):'')}><Plus aria-hidden="true"/>Nytt spelbord</Link>:undefined}
      tabs={<><Tabs items={adminCompanyListTabs} active={tab} param="tab" counts={catalog?groups.counts:{}}/>{tab==='spelbord'&&filters('/admin/companies?tab=spelbord',operators.filter(row=>!row.archivedAt))}</>}>
      {!createCompany&&status}{notice}
      {tab==='bolag'&&<>
        <Dialog open={create} busy={createBusy} title="Nytt bolag" description="Skapa bolaget och bjud sedan in dess första administratör." onClose={()=>navigate('/admin/companies?tab=bolag')}
          footer={<Button disabled={createBusy} onClick={()=>navigate('/admin/companies?tab=bolag')}>Stäng</Button>}>
          {create&&<CompanyCreate disabled={disabled} onBusyChange={setCreateBusy} onCreated={created=>{changed();navigate(companyHref(created,'team'));}}/>}
        </Dialog>
        {catalog&&<Card><DataTable label="Bolag" rows={operators} rowKey={row=>row.id} filter={{placeholder:'Sök bolag',text:row=>row.name}} initialSort={{id:'name',dir:'asc'}} empty="Inga bolag i registret." columns={[
          {id:'name',header:'Bolag',sort:row=>row.name,cell:operator=><Link className={linkClass} href={companyHref(operator)}>{operator.name}</Link>},
          {id:'status',header:'Status',sort:row=>row.status==='active'?0:1,cell:operatorChip},
          {id:'package',header:'Tilldelning',sort:row=>row.packageRevision??-1,cell:version},
          {id:'rooms',header:'Spelbord',numeric:true,sort:row=>rooms.filter(room=>room.operatorId===row.id).length,cell:operator=>formatNumber(rooms.filter(room=>room.operatorId===operator.id).length)},
          {id:'actions',header:<span className="sr-only">Åtgärder</span>,align:'right',cell:operator=><span className="inline-flex items-center gap-2"><a className={buttonVariants({variant:'ghost',size:'sm'})} href={'/partner/'+encodeURIComponent(operator.slug)}>Partnerportalen<ExternalLink aria-hidden="true"/></a><Link className={buttonVariants({size:'sm'})} href={companyHref(operator)}>Öppna</Link></span>},
        ]}/></Card>}
      </>}
      {tab==='spelbord'&&<>
        {create&&!createOperator&&<Empty chip={null} title="Inget aktivt bolag" text="Skapa ett bolag först."/>}
        <CreateRoomDialog open={create&&Boolean(createOperator)} operators={operators.filter(row=>row.status==='active'&&!row.archivedAt)} initialOperator={createOperator?.id??''} initialDealer={query.get('dealer')??''} disabled={disabled} onChanged={changed}
          onClose={()=>navigate('/admin/companies?tab=spelbord'+(filter?'&operator='+encodeURIComponent(filter):''))}/>
        {catalog&&<Card><DataTable label="Spelbord" rows={list} rowKey={row=>row.id} columns={roomColumns(true)} filter={{placeholder:'Sök spelbord, bolag eller dealer',text:room=>[room.name,operatorName(room.operatorId),...room.dealers.map(dealer=>dealer.name),laneLabel(room.compositionId)].join(' ')}} empty={`Inga spelbord${filter?' hos bolaget':''}.`}/></Card>}
        {catalog&&archivedRooms(filter?archived.filter(room=>room.operatorId===filter):archived,true)}
      </>}
    </HubPage>;
  }

  if(page==='company'){
    const operator=operators.find(row=>row.id===id||row.slug===id);
    const tab=adminTabId('company',query.get('flik')),create=query.get('view')==='create';
    const own=operator?rooms.filter(room=>room.operatorId===operator.id):[];
    // Standard för nya spel reads a published blackjack table of the company; the choice is `spel` in the address.
    const standardCandidates=own.filter(room=>room.published&&(room.game??'blackjack')==='blackjack');
    // An explicit `spel` must name one of the candidates; without one, a single candidate is the obvious choice.
    const standardGame=query.has('spel')?standardCandidates.find(room=>room.id===query.get('spel')):standardCandidates.length===1?standardCandidates[0]:undefined;
    const company=teamTab?(teamIdentity?.requestedId===id?teamIdentity.operator:undefined):operator;
    return <HubPage eyebrow={<Crumbs items={[{label:'Bolag och spelbord',href:'/admin/companies'},{label:company?.name??'Bolag'}]}/>} title={company?.name??'Bolag'} chip={!teamTab&&operator?operatorChip(operator):undefined}
      intro={teamTab?'Team, roller och inbjudningar.':operator?`${operator.packageRevision===null?'Ingen publicerad tilldelning':`Tilldelning version ${operator.packageRevision}`} · ${plural(own.length,'spelbord','spelbord')}`:catalog?<span data-not-found="company">{`Bolaget ${id} finns inte i registret.`}</span>:'Läser katalogen…'}
      actions={company&&<><Link className={buttonVariants()} href="/admin/demo"><Presentation aria-hidden="true"/>Skapa demo</Link><a className={buttonVariants()} href={'/partner/'+encodeURIComponent(company.slug)}>Öppna Partnerportalen<ExternalLink aria-hidden="true"/></a>
        {/* The tab's one primary stands with the page's actions (R1, R6), not in a card header. */}
        {operator&&tab==='spelbord'&&<Link className={buttonVariants({variant:'primary'})} href={companyHref(operator,'spelbord')+'&view=create'}><Plus aria-hidden="true"/>Nytt spelbord</Link>}</>}
      tabs={<Tabs items={adminCompanyTabs} active={tab} counts={operator?{spelbord:own.length}:{}}/>}>
      {!teamTab&&status}{!teamTab&&notice}
      <div hidden={!teamTab}>
        <Footnote className="mb-3 mt-0">Administratören utses bara av Admin; den sista administratören kan inte stängas av.</Footnote>
        <CompanyTeam operatorId={id} active={active&&teamTab} disabled={disabled} onIdentity={(requestedId,value)=>setTeamIdentity({requestedId,operator:value})}/>
      </div>
      {operator&&<>
        {tab==='spelbord'&&<Card title="Bolagets spelbord" aside={plural(own.length,'spelbord','spelbord')}>
          <CreateRoomDialog open={create} operators={[operator]} initialOperator={operator.id} initialDealer={query.get('dealer')??''} fixedOperator disabled={disabled} onChanged={changed} onClose={()=>navigate(companyHref(operator,'spelbord'))}/>
          {own.length?<DataTable label="Bolagets spelbord" rows={own} rowKey={row=>row.id} columns={roomColumns(false)}/>:<Empty chip={null} title="Inga spelbord" text="Nytt spelbord väljer dealer, miljö och språk åt dig och publicerar allt i ett steg."/>}
          <Footnote>Materialval, dealer, spelinställningar och publicering ändras på varje spelbord. Öppna spelbordet i listan.</Footnote>
        </Card>}
        {tab==='spelbord'&&<Card title="Startadresser" aside="Per spelbord" className="mt-4">{own.filter(room=>room.playUrl).length?<KV items={own.filter(room=>room.playUrl).map(room=>[room.name,<code key={room.id} className="break-all rounded bg-sg-surface-2 px-1.5 py-0.5 font-mono text-xs">{room.playUrl}</code>] as [string,ReactNode])}/>:<p className="m-0 text-[12.5px] text-sg-muted">Inget spelbart spelbord ännu.</p>}</Card>}
        {tab==='spelbord'&&archivedRooms(archived.filter(room=>room.operatorId===operator.id),false)}
        {tab==='versioner'&&<div className="grid gap-4">
          <Footnote className="mb-0 mt-0">Varje publicering av tilldelningen blir en ny version. Spelbordens egna publiceringar (materialval, spelinställningar, tal och klipp) finns på respektive spelbords flik Historik.</Footnote>
          {catalog&&<Card title="Tilldelning" aside={version(operator)}><RegisteredStudio mode="package" operatorId={operator.id} catalog={catalog} onCatalogRefresh={()=>setRefresh(value=>value+1)} assignment={operator.assignment} assignmentRevision={operator.packageRevision} disabled={disabled||Boolean(error)} onChanged={onChanged}/></Card>}
          <Card title="Publicerade versioner" aside="Ur bolagets journal"><PartnerJournal base="/studio/api/partner" operatorSlug={operator.slug} operatorId={operator.id} kind="publications"/></Card>
        </div>}
        {tab==='installningar'&&<div className="grid gap-4 md:grid-cols-2">
          <Card title="Bolag"><KV items={[['Namn',operator.name],['Status',operatorChip(operator)],['Tilldelning',version(operator)]]}/><Footnote>Namnet ändras inte från Admin i dag.</Footnote></Card>
          <Card title="Ta bort bolaget" aside={<DeleteButton kind="operator" name={operator.name} target={{id:operator.id}} disabled={disabled}
            onDeleted={(receipt,check)=>{deleted(operator.name)(receipt,check);navigate('/admin/companies?tab=bolag');}}/>}>
            <p className="m-0 text-[13px] text-sg-muted">Ta bort stänger bolaget och publicerar en sista version utan spelbord. Versionerna, journalen, spelarna och nycklarna finns kvar som historik; ett borttaget bolag kan inte återställas.</p>
          </Card>
          <Card title="Standard för nya spel" aside="Ett publicerat blackjackbord blir gemensam standard" className="md:col-span-2">
            {(standardCandidates.length>1||standardCandidates.length>0&&!standardGame)&&<label className="mb-2 grid gap-2 text-sm font-semibold">Spelbord<select className={fieldClass} value={standardGame?.id??''} onChange={event=>navigate(companyHref(operator,'installningar')+'&spel='+encodeURIComponent(event.target.value))}>
              <option value="">Välj spelbord</option>{standardCandidates.map(room=><option key={room.id} value={room.id}>{room.name}</option>)}
            </select></label>}
            {standardGame?<StandardAppearanceChoice key={'standard:'+standardGame.id+':'+operator.packageRevision} operatorId={operator.id} roomId={standardGame.id} disabled={disabled||Boolean(error)} onChanged={changed}/>
              :<Empty chip={null} title={standardCandidates.length?'Välj det spelbord vars materialval ska bli standard':'Inget publicerat blackjackbord ännu'} text="Standarden används för nya blackjackspel. Befintliga spel behåller sina val."/>}
          </Card>
          <Card title="Journal" aside="Bolagets händelser och utkast för materialval" className="md:col-span-2"><PartnerJournal base="/studio/api/partner" operatorSlug={operator.slug} operatorId={operator.id}/></Card>
        </div>}
        <TechnicalDetails items={[['Bolags-id',operator.id],['Adress i Partnerportalen','/partner/'+operator.slug]]}/>
      </>}
    </HubPage>;
  }

  const room=rooms.find(row=>row.id===id)??catalog?.administration.rooms.find(row=>row.id===id);
  const operator=room?operators.find(row=>row.id===room.operatorId):undefined;
  const tab=adminTabId('room',query.get('flik'));
  const status_=roomStatus&&room&&roomStatus.roomId===room.id?roomStatus:null;
  // One status line: game, dealer, scene template, the published version and whether a draft waits.
  const facts=room?[gameLabel(room.game),room.dealers.map(dealer=>dealer.name).join(', ')||'ingen dealer',laneLabel(room.compositionId),
    room.published?`publicerat${operator?.packageRevision!=null?` i version ${operator.packageRevision}`:''}`:'inte publicerat',
    ...(status_?[status_.draft?'sparat utkast väntar på publicering':'inget opublicerat utkast']:[])]:[];
  // The page template (R6): crumbs as eyebrow, title with its status chips, actions on the right and the tab row in
  // the header's tab slot. The room's publication row (RegisteredStudio → RoomRelease) follows directly under it.
  return <HubPage eyebrow={<Crumbs items={[{label:'Bolag och spelbord',href:'/admin/companies?tab=spelbord'},...(operator?[{label:operator.name,href:companyHref(operator,'spelbord')}]:[]),{label:room?.name??'Spelbord'}]}/>}
    title={room?<span className="inline-flex min-w-0 items-center gap-4"><RoomPicture room={room} className="h-12 w-20 max-md:h-10 max-md:w-16"/><span className="min-w-0">{room.name}</span></span>:'Spelbord'} chip={room?<>{stateChip(room)}{status_?.draft&&<Chip tone="info">utkast</Chip>}</>:undefined}
    intro={room?facts.join(' · '):catalog?<span data-not-found="room">{`Spelbordet ${id} finns inte i registret.`}</span>:'Läser katalogen…'}
    actions={room&&<>
      {room.playUrl&&<a className={buttonVariants()} href={room.playUrl} target="_blank" rel="noopener">Öppna i spelet<ExternalLink aria-hidden="true"/></a>}
      <ActionMenu name={room.name} actions={[
        {id:'state',label:room.state==='live'?'Pausa spelbordet':'Öppna spelbordet',onSelect:()=>navigate(roomHref(room,'tillganglighet'))},
        {id:'game',label:'Spelinställningar',onSelect:()=>navigate(roomHref(room,'spel'))},
        {id:'history',label:'Historik',onSelect:()=>navigate(roomHref(room,'historik'))},
        {id:'company',label:'Till bolaget',onSelect:()=>navigate(companyHref({id:room.operatorId},'spelbord'))},
        {id:'delete',label:'Ta bort',tone:'danger',disabled:disabled?'Vänta tills den pågående ändringen är klar':undefined,onSelect:()=>setRemovingRoom(true)},
      ]}/>
      <DeleteDialog open={removingRoom} kind="room" name={room.name} target={{id:room.id,operatorId:room.operatorId}} disabled={disabled}
        onClose={()=>setRemovingRoom(false)} onDeleted={(receipt,check)=>{setRemovingRoom(false);deleted(room.name)(receipt,check);navigate(companyHref({id:room.operatorId},'spelbord'));}}/>
    </>}
    tabs={room&&operator?<Tabs items={adminRoomTabs} active={tab}/>:undefined}>
    {status}
    {room&&operator&&<>
      <RegisteredStudio key={operator.id+':'+room.id} mode="room" section={tab==='utseende'?'appearance':tab==='spel'?'game':tab==='tillganglighet'?'state':'details'}
        operatorId={operator.id} roomId={room.id} disabled={disabled} onChanged={changed} onRoomStatus={setRoomStatus}>
      {tab!=='spel'&&<RoomSettingsWarning room={room}/>}
      {tab==='dealer'&&<Card title="Dealer" aside={plural(room.dealers.length,'dealer','dealers')+' i spelbordets miljö'}>
        <Note>Dealern väljs under Materialval tillsammans med bakgrund och bordsgrafik, i bolagets utkast. Vilka dealers som kan väljas styrs av spelbordets miljö.</Note>
        <div className="mt-3 grid">{room.dealers.map(dealer=><Row key={dealer.id} chip={<DealerAvatar dealer={{id:dealer.id,label:dealer.name}} size={44}/>} title={<span className="inline-flex flex-wrap items-center gap-2">{dealer.name}<Chip tone={room.dealerSource==='published'?'ok':''}>{room.dealerSource==='published'?'publicerad':'sparad'}</Chip></span>} text="Klipp, tal och landningar finns på dealerns sida" href={`/admin/dealers/${encodeURIComponent(dealer.id)}?flik=klipp`}/>)}{!room.dealers.length&&<p className="m-0 text-[12.5px] text-sg-muted">Miljön tillåter ingen dealer ännu.</p>}</div>
      </Card>}
      {tab==='bolagets-val'&&<OperatorAdjustable laneId={room.compositionId} operator={operator} active={active&&tab==='bolagets-val'}/>}
      {tab==='historik'&&<Card title="Historik" aside="Bolagets publiceringar och utkast"><Footnote className="mb-3 mt-0">Journalen gäller hela bolaget; raderna för det här spelbordet nämner dess namn.</Footnote><PartnerJournal base="/studio/api/partner" operatorSlug={operator.slug} operatorId={operator.id}/></Card>}
      </RegisteredStudio>
      <TechnicalDetails items={[['Spelbords-id',room.id],['Miljö-id',room.compositionId],['Uppspelningsbindning (gameLaneId)',room.laneId],['Bolags-id',room.operatorId]]}/>
      <RoomPreview room={room} revision={revision}/>
    </>}
  </HubPage>;
}

// Nytt spelbord på ett steg (lib/room-quick-create.mjs): allt är förvalt och går att ändra under Avancerat;
// Skapa och publicera kör kedjan (miljö → mät klipp → spelbord, tilldelning och spelinställningar i en
// transaktion) och stannar med en mening och en knapp. Spelbordet skapas öppet och spelbart när kedjan går
// igenom. Efter ett stopp är miljön redan klar: dealer, miljö och namn låses, och ett nytt försök (även efter
// Läs in igen) kör bara om det som återstår med samma miljö.
const limitLabels=Object.fromEntries(roomLimitProfiles().map(row=>[row.id,row.label]));
const stepChip:Record<QuickStepStatus,ReactNode>={running:<Chip tone="info">pågår</Chip>,done:<Chip tone="live">klart</Chip>,skipped:<Chip tone="draft">behövs inte</Chip>,stopped:<Chip tone="warn">hinder</Chip>};
type QuickResult=Awaited<ReturnType<typeof runQuickCreate>>;
// The page's own fetch, read at call time (tests run the page with a stubbed one).
const request:typeof fetch=(input,init)=>fetch(input,init);
// initialDealer (adressens dealer=, till exempel från /skapa/snabb): den dealern väljs i stället för standardens när den finns.
export function CreateRoomDialog({open,operators,initialOperator,initialDealer='',fixedOperator=false,disabled,onChanged,onClose}:{open:boolean;operators:Operator[];initialOperator:string;initialDealer?:string;fixedOperator?:boolean;disabled:boolean;onChanged:()=>void;onClose:()=>void}) {
  const [operatorId,setOperatorId]=useState(initialOperator),[workspace,setWorkspace]=useState<Workspace|null>(null),[loadError,setLoadError]=useState(''),[reload,setReload]=useState(0);
  const [choice,setChoice]=useState<QuickChoice|null>(null),[steps,setSteps]=useState<Partial<Record<QuickStepId,{status:QuickStepStatus;text:string}>>>({});
  const [result,setResult]=useState<QuickResult|null>(null),[busy,setBusy]=useState(false);
  const memo=useRef<QuickMemo>({}),abort=useRef<AbortController|null>(null),languageOwner=useRef('');
  // The side panel leaves the page usable: a panel closed by navigation (open false) or unmounted with the page
  // stops a running chain, as Avbryt does, instead of letting it publish unseen.
  useEffect(()=>{if(!open)abort.current?.abort();},[open]);
  useEffect(()=>()=>abort.current?.abort(),[]);
  // Ett nytt öppnande börjar om; Läs in igen läser bara om uppgifterna och behåller kedjans minne.
  useEffect(()=>{if(open){setOperatorId(initialOperator);setSteps({});setResult(null);setChoice(null);languageOwner.current='';memo.current={};}},[open,initialOperator]);
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();setWorkspace(null);setLoadError('');setResult(null);
    createStudioClient({fetchImpl:request}).load(controller.signal).then(value=>{if(!controller.signal.aborted)setWorkspace(value);},cause=>{if(!controller.signal.aborted)setLoadError(cause instanceof Error?cause.message:'Uppgifterna kunde inte läsas.');});
    return()=>controller.abort();
  },[open,reload]);
  useEffect(()=>{
    if(!open||!workspace||!operatorId)return;
    // Påbörjad kedja: valen står kvar (miljön finns redan); standardvalen räknas inte om.
    if(memo.current.laneId||memo.current.uncertain)return;
    let picked=quickCreateDefaults({catalog:workspace.catalog,project:workspace.project,inventory:workspace.inventory,operatorId});
    const wanted=initialDealer&&initialDealer!==picked.dealerId?workspace.project.dealers.find(row=>row.id===initialDealer):null;
    // Samma följd som när dealern väljs i dialogen: dealerns miljö (eller en ny) och ett nytt namn.
    if(wanted)picked={...picked,dealerId:wanted.id,laneId:laneChoices({catalog:workspace.catalog,project:workspace.project,operatorId,dealerId:wanted.id})[0]?.id??'',
      name:roomName({catalog:workspace.catalog,operatorId,dealerId:wanted.id,dealerLabel:wanted.label,game:picked.game})};
    setChoice(null);languageOwner.current='';memo.current={};
    const controller=new AbortController();
    // Exponera inget övergångsspråk: användaren kan välja och starta först när hela förvalet är klart.
    void defaultLanguage({catalog:workspace.catalog,operatorId},{fetchImpl:request,signal:controller.signal}).then(language=>{if(!controller.signal.aborted){languageOwner.current=operatorId;setChoice({...picked,language});}});
    return()=>controller.abort();
  },[open,workspace,operatorId,initialDealer]);
  const operator=workspace?.catalog.administration.operators.find(row=>row.id===operatorId)??operators.find(row=>row.id===operatorId);
  const dealers=workspace?dealerChoices(workspace.project,workspace.inventory):[];
  const dealerLabel=(id:string)=>dealers.find(row=>row.id===id)?.label??id;
  const lanes=workspace&&choice?laneChoices({catalog:workspace.catalog,project:workspace.project,operatorId,dealerId:choice.dealerId}):[];
  const defaultsReady=Boolean(open&&workspace&&choice&&languageOwner.current===operatorId);
  const finished=Boolean(result?.ok),locked=busy||finished;
  // Miljön är skapad eller låst (memo.laneId): dealer, spel, miljö, namn och bolag står fast. Ett osäkert svar
  // låser också spelinställningarna, så att Försök igen skickar exakt samma begäran.
  const started=Boolean(memo.current.laneId),uncertain=Boolean(memo.current.uncertain);
  const pickLocked=locked||started||uncertain,settingsLocked=locked||uncertain;
  function change(patch:Partial<QuickChoice>){
    if(!defaultsReady||!workspace||!choice||locked)return;
    const picks=(['dealerId','laneId','name','game'] as const).some(key=>patch[key]!==undefined);
    if(picks?pickLocked:settingsLocked)return;
    const next={...choice,...patch};
    if(patch.game==='blackjack')Object.assign(next,quickCreateDefaults({catalog:workspace.catalog,project:workspace.project,inventory:workspace.inventory,operatorId}),{language:choice.language,limitPreset:choice.limitPreset});
    if(next.game==='roulette')delete next.standardAppearance;
    if(patch.dealerId!==undefined)next.laneId=laneChoices({catalog:workspace.catalog,project:workspace.project,operatorId,dealerId:next.dealerId})[0]?.id??'';
    if(patch.dealerId!==undefined||patch.game!==undefined)next.name=roomName({catalog:workspace.catalog,operatorId,dealerId:next.dealerId,dealerLabel:dealerLabel(next.dealerId),game:next.game});
    setResult(null);setChoice(next);
  }
  async function start(){
    if(!open||!workspace||!choice||languageOwner.current!==operatorId||!operator||disabled||busy||abort.current)return;
    const controller=new AbortController();abort.current=controller;setBusy(true);setResult(null);
    try{
      const value=await runQuickCreate({...choice,name:choice.name.trim()},{operator,memo:memo.current,signal:controller.signal,fetchImpl:request,onStep:(id,status,text)=>setSteps(current=>({...current,[id]:{status,text}}))});
      setResult(value);if(value.ok||memo.current.room)onChanged();
    }finally{setBusy(false);abort.current=null;}
  }
  const stop=result&&!result.ok?result:null;
  const select=(label:string,value:string,onChange:(value:string)=>void,options:[string,string][],disabledHere:boolean)=><label className="grid gap-1.5 text-[13px] font-semibold">{label}
    <select className={fieldClass} value={value} disabled={disabledHere} onChange={event=>onChange(event.target.value)}>{options.map(([id,text])=><option key={id} value={id}>{text}</option>)}</select></label>;
  // A side panel (R6 for dialogs): title and one line, the fields, the chain's steps and the actions last, with
  // one primary. While the chain runs, closing stops it first (like Avbryt) so the panel shows where it stopped.
  const actions=<>{busy?<Button onClick={()=>abort.current?.abort()}>Avbryt</Button>:<Button onClick={onClose}>{finished?'Stäng':'Avbryt'}</Button>}
    {result?.ok?<><Link className={buttonVariants()} href={result.roomHref}>Öppna spelbordet</Link><a className={buttonVariants({variant:'primary'})} href={result.playUrl} target="_blank" rel="noopener">Öppna i spelet<ExternalLink aria-hidden="true"/></a></>
      :stop?.href?<Link className={buttonVariants({variant:'primary'})} href={stop.href}>{stop.label}<ArrowRight aria-hidden="true"/></Link>
      :stop?.action?<Button variant="primary" disabled={disabled} onClick={()=>{if(stop.action==='reload')setReload(value=>value+1);else void start();}}>{stop.label}</Button>
      :<Button variant="primary" disabled={disabled||busy||!defaultsReady||!choice?.dealerId||!choice.name.trim()} onClick={()=>void start()}>{busy?'Skapar…':'Skapa och publicera'}</Button>}</>;
  return <Sheet open={open} width="min(560px,100vw)" title={operator?`Nytt spelbord hos ${operator.name}`:'Nytt spelbord'} onClose={()=>{if(busy){abort.current?.abort();return;}onClose();}}
    description="Allt är förvalt. Skapa och publicera gör resten: spelbordet blir öppet och spelbart, och visas som förbereds bara om ett steg stannar.">
    <div className="grid gap-4" aria-busy={busy||undefined}>
    {loadError&&<p role="alert" className="m-0 flex flex-wrap items-center gap-3 rounded-lg bg-sg-warn-bg px-3.5 py-2.5 text-[13px] text-sg-warn">{loadError} <Button size="sm" onClick={()=>setReload(value=>value+1)}>Läs in igen</Button></p>}
    {disabled&&<Note>Klippkartan har osparade ändringar eller en import pågår. Spara eller vänta först.</Note>}
    {!defaultsReady&&!loadError&&<Loading label="Väljer dealer, miljö och språk…" rows={3}/>}
    {defaultsReady&&workspace&&choice&&<div className="grid gap-4">
      <div className="grid gap-3">
        <label className="grid gap-1.5 text-[13px] font-semibold">Namn<input className={fieldClass} value={choice.name} maxLength={100} disabled={pickLocked} onChange={event=>change({name:event.target.value})}/></label>
        <p className="m-0 text-[13px] text-sg-muted">{[gameLabel(choice.game),dealerLabel(choice.dealerId)||'ingen dealer',started?'miljön från förra försöket':lanes.find(row=>row.id===choice.laneId)?.label??'ny miljö utan vald bakgrund',choice.language==='sv'?'svenska':'engelska',limitLabels[choice.limitPreset]??choice.limitPreset].join(' · ')}</p>
      </div>
      {!choice.dealerId&&<p role="status" className="m-0 text-[13px] text-sg-warn">{QUICK_CREATE_NO_DEALER} <Link href="/admin/companies">Välj standardmaterialval</Link></p>}
      {choice.dealerId&&!choice.laneId&&!started&&<p role="status" className="m-0 text-[13px] text-sg-muted">{newLaneText(dealerLabel(choice.dealerId))}</p>}
      {started&&!finished&&<p className="m-0 text-[13px] text-sg-muted">Miljön är klar sedan förra försöket: dealer, miljö och namn står fast{uncertain?'':'; språk och insatsprofil kan ändras'}.</p>}
      <details open={!choice.dealerId||(!choice.laneId&&!started)||undefined} className="rounded-[10px] border border-sg-border bg-sg-surface-2 px-3.5 py-2.5"><summary className="cursor-pointer text-[13px] font-semibold">Avancerat</summary>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {!fixedOperator&&operators.length>1&&select('Bolag',operatorId,value=>{if(!pickLocked)setOperatorId(value);},operators.map(row=>[row.id,row.name]),pickLocked)}
          {select('Spel',choice.game,value=>change({game:value as QuickChoice['game']}),[['blackjack','Blackjack'],['roulette','Roulette · enkel nolla']],pickLocked)}
          {choice.game==='roulette'&&select('Dealer',choice.dealerId,value=>change({dealerId:value}),[...(choice.dealerId?[]:[['','Välj dealer'] as [string,string]]),...dealers.map(row=>[row.id,row.label+(row.complete?'':' · klippen räcker inte än')] as [string,string])],pickLocked)}
          {choice.game==='roulette'&&select('Miljö',choice.laneId,value=>change({laneId:value}),[...lanes.map(row=>[row.id,row.label] as [string,string]),['','Ny miljö för '+dealerLabel(choice.dealerId)+' (utan vald bakgrund)']],pickLocked)}
          {choice.game==='blackjack'&&select('Bordsspråk',choice.language,value=>change({language:value as QuickChoice['language']}),[['en','Engelska'],['sv','Svenska']],settingsLocked)}
          {choice.game==='blackjack'&&select('Insatsprofil',choice.limitPreset,value=>change({limitPreset:value as QuickChoice['limitPreset']}),Object.entries(limitLabels),settingsLocked)}
        </div>
        <Footnote>{choice.game==='blackjack'?'Det publicerade standardmaterialvalet används. Materialvalet kan anpassas efter att spelet har skapats.':'Bakgrund och bordsgrafik följer miljöns standard.'}</Footnote>
      </details>
      {(busy||result)&&<ol className="m-0 grid list-none gap-1.5 p-0" aria-label="Kedjan">{QUICK_CREATE_STEPS.map(([id,label])=>{const row=steps[id];
        return <li key={id} data-step={id} className="flex flex-wrap items-center gap-2 text-[13px]">{row?stepChip[row.status]:<Chip tone="draft">väntar</Chip>}<span className="font-semibold">{label}</span>{row?.text&&<span className={row.status==='stopped'?'text-sg-warn':'text-sg-muted'}>{row.text}</span>}</li>;})}</ol>}
      {stop&&<p role="alert" className="m-0 text-[13px] text-sg-warn">{stop.text}</p>}
      {result?.ok&&<p role="status" className="m-0 text-[13px]"><strong className="font-semibold">{result.room.name} är öppet och publicerat.</strong> Spelare kan sätta sig nu.</p>}
    </div>}
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-sg-line-2 pt-4">{actions}</div>
    </div>
  </Sheet>;
}

// Read view of what the scene template lets the company change on its rooms.
function OperatorAdjustable({laneId,operator,active}:{laneId:string;operator:Operator;active:boolean}) {
  const [state,setState]=useState<{status:'loading'}|{status:'error'}|{status:'ready';lane:NonNullable<StudioProject['lanes']>[number]|undefined}>({status:'loading'});
  useEffect(()=>{
    if(!active)return;
    const controller=new AbortController();
    void (async()=>{try{
      const response=await fetch('/studio/api/project',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{accept:'application/json'},signal:controller.signal});
      if(!response.ok)throw Error();
      const value=await response.json();
      if(!controller.signal.aborted)setState({status:'ready',lane:(value.project as StudioProject).lanes?.find(row=>row.id===laneId)});
    }catch{if(!controller.signal.aborted)setState({status:'error'});}})();
    return()=>controller.abort();
  },[active,laneId]);
  const labels:Record<string,string>={table:'Bordsgrafik',background:'Bakgrund',dealer:'Dealer',branding:'Spelbordets materialval'};
  return <Card title="Vad bolaget får ändra på det här spelbordet" aside={<AsideLink href={companyHref(operator,'versioner')}>Ändra i bolagets tilldelning</AsideLink>}>
    {state.status==='loading'&&<Loading label="Läser spelbordets miljö…" rows={4}/>}
    {/* An unread or missing environment is unknown, not "not connected": the chip says what happened. */}
    {state.status==='error'&&<EmptyState title="Oklart" text="Spelbordets miljö kunde inte läsas, så bolagets val visas inte. Läs in sidan igen." badge={<Badge tone="danger" dot>Kunde inte läsas</Badge>}/>}
    {state.status==='ready'&&(state.lane?<div className="grid">{(['dealer','table','background','branding'] as const).map(key=>{const unlocked=state.lane!.operatorAdjustable?.includes(key)??false;return <Row key={key} chip={unlocked?<Chip tone="ok">upplåst</Chip>:<Chip tone="ink">låst</Chip>} title={labels[key]??key} text={unlocked?'Bolaget väljer inom tilldelningen i Partnerportalen':'Låst av Scoutgaming'}/>;})}<Row chip={<Chip tone="ink">per bolag</Chip>} title="Bordsspråk, insatsprofil och paus" text="Låses upp per bolag under Bolag, fliken Versioner"/></div>
      :<EmptyState title="Oklart" text="Spelbordets miljö finns inte bland de sparade, så bolagets val visas inte." badge={<Badge tone="warn" dot>Miljön saknas</Badge>}/>)}
    <Footnote>Spelbordets miljö avgör vad som kan låsas upp. Under Bolag, fliken Versioner, kan du stänga ett val för just det här bolaget.</Footnote>
  </Card>;
}

function RoomPreview({room,revision}:{room:Room;revision?:string}) {
  const [open,setOpen]=useState(false);
  return <PreviewFlyout title={'Förhandsvisning · '+room.name} open={open} onOpenChange={setOpen}>
    <ScenePreview active={open} laneId={room.compositionId} dealerId={room.dealerIds[0]} game={room.game==='roulette'?'roulette':'blackjack'} revision={revision}/>
    <Footnote>Visar den sparade miljön så som den ser ut på dator, inte spelbordets publicerade val.</Footnote>
  </PreviewFlyout>;
}
