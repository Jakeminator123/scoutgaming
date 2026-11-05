import {useState} from 'react';
import {ArrowLeft} from 'lucide-react';
import Link,{navigate} from '../../../runtime/navigation';
import {HubPage,Empty,Note} from '../ui/hub';
import {Badge,Button,Card,Loading,buttonVariants,plural} from '../ui/kit';
import {Label,Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '../ui/form';
import {environmentHref} from '../../lib/admin-navigation';
import {compositionUses} from '../../lib/connected-studio.mjs';
import {environmentRoomContext,environmentRooms} from '../../lib/environment-workspace.mjs';
import type {EnvironmentWorkspace} from './environment-workspace';
import {EnvironmentPicture} from './environment-picture';
import {StudioCompositionPanel} from './studio-composition-panel';
import {SavedScenePreview} from './saved-scene-preview';
import {DeleteButton} from './delete-dialog';
import {RoomSettingsWarning,roomPreparing} from './room-settings-warning';
import {V3VersionReference} from './v3-environments';

/** One older environment (V2): placement first, then its catalogue picture and the tables that use it.
 * Opened from a measured version (dealer and version in the address), Lager och placering first shows that version's
 * parts with their V3 check and where this environment departs from them.
 * The editor owns the single scene preview; an explicit game test still uses only the saved revision.
 * Används av lists the tables that use it,
 * each linking to its own editor, where publication happens, and warning when a table cannot be played yet); last
 * Ta bort miljön (Q7: one step; the server's check names what uses it and offers the standard as replacement). Saving is one
 * draft for the whole project. */
export function EnvironmentEditor({workspace,laneId,game,visible,blocked,operator=null,table=null,dealer=null,version=null,onChanged}:{workspace:EnvironmentWorkspace;laneId:string;game:'blackjack'|'roulette';visible:boolean;blocked:boolean;operator?:string|null;table?:string|null;dealer?:string|null;version?:string|null;onChanged:()=>void}) {
  const [previewOpen,setPreviewOpen]=useState(false);
  const {data,base,status,busy,dirty,error,notice,conflicts,stale}=workspace;
  const lane=data?.project.lanes?.find(row=>row.id===laneId),savedLane=base?.lanes?.find(row=>row.id===laneId);
  const locked=blocked||busy||status!=='ready';
  const listHref=environmentHref();
  const back=<Link className={buttonVariants({variant:'ghost'})} href={listHref}><ArrowLeft aria-hidden="true"/>Alla miljöer</Link>;
  if(!data)return <HubPage eyebrow="Äldre miljöer" title="Miljö" actions={back}>
    {status==='error'?<Empty chip={null} title="Miljön kunde inte läsas" text={error||'Projektet svarade inte.'} action={<Button variant="secondary" onClick={()=>void workspace.load()}>Försök igen</Button>}/>:<Loading label="Läser miljön…" rows={4}/>}
  </HubPage>;
  if(!lane)return <HubPage eyebrow="Äldre miljöer" title="Miljön finns inte" actions={back}>
    <Empty chip={null} title="Miljön finns inte i projektet" text="Den kan ha tagits bort eller bytt adress." action={<Link className={buttonVariants()} href={listHref}>Till alla miljöer</Link>}/>
  </HubPage>;
  const rooms=environmentRooms(data.catalog,lane.id);
  // Opened from a table (operator and table in the address): keep that company's publication and name the table.
  const context=environmentRoomContext(data.catalog,lane.id,{operator,table}),keep=context?.query??{};
  const measured=dealer&&version?{dealer,version}:{};
  const setGame=(value:string)=>navigate(environmentHref(lane.id,{...keep,...measured,...(value==='roulette'?{game:'roulette'}:{})}),true);
  const actions=<>{back}
    <Button variant="secondary" disabled={busy||!dirty} onClick={()=>{if(confirm('Kasta dina osparade ändringar och läs in det sparade utkastet?'))workspace.discard();}}>Kasta ändringar</Button>
    <Button variant="primary" disabled={locked||!dirty||conflicts.length>0} onClick={()=>void workspace.save()}>{busy?'Sparar…':'Spara utkast'}</Button></>;
  const state=dirty?<Badge tone="warn" dot>Osparat utkast</Badge>:savedLane?<Badge tone="draft" dot>Sparat</Badge>:<Badge tone="warn" dot>Inte sparad än</Badge>;
  return <HubPage eyebrow="Äldre miljöer" title={lane.label} chip={state} actions={actions}
    intro="Här placerar du bakgrund, dealer, bordsgrafik, kort och marker för hand, för mobil och desktop var för sig. Så gör du: tryck Redigera gemensam miljö, placera, tryck Spara utkast och publicera sedan från spelbordet under Används av. Spelborden med miljön får ändringen först när de publiceras.">
    <div className="grid gap-4" aria-busy={busy||undefined}>
      {blocked&&<Note tone="warn">Klippkartan har ett osparat utkast eller en pågående import. Spara eller avsluta där innan du ändrar miljön.</Note>}
      {error&&<p role="alert" className="m-0 text-[13px] text-sg-danger">{error} {stale&&<Button variant="link" onClick={()=>void workspace.compare()}>Jämför senaste revision</Button>}</p>}
      {conflicts.length>0&&<div role="alert" className="grid gap-2 text-[13px] text-sg-danger"><p className="m-0">Samtidiga ändringar: {conflicts.join(', ')}. Ditt utkast är kvar; sparande är spärrat tills du väljer.</p><Button variant="secondary" className="justify-self-start" onClick={workspace.keepDraft}>Behåll mitt utkast för dessa fält</Button></div>}
      {notice&&<p role="status" className="m-0 text-[13px] text-sg-muted">{notice}</p>}
      {context&&<Note tone={context.sameEnvironment?'':'warn'}>{context.room?<>Öppnad från spelbordet <strong>{context.room.name}</strong> ({context.operatorName}). </>:<>Öppnad för bolaget <strong>{context.operatorName}</strong>. </>}
        {context.sameEnvironment?'Miljön är gemensam. Spara utkastet och publicera från spelbordet.':<>Spelbordet använder en annan miljö. <Link href={environmentHref(context.room!.compositionId,{...keep,...(context.room!.game==='roulette'?{game:'roulette'}:{})})} className="font-semibold text-inherit">Visa spelbordets miljö</Link>.</>}
        {context.choicesHref&&<> <Link href={context.choicesHref} className="font-semibold text-inherit">Till {context.room!.name} för materialval och publicering</Link>.</>}</Note>}
      <Card title="Lager och placering" id="lager" aside={<div className="flex items-center gap-2"><Label htmlFor="environment-game" className="text-sg-muted">Spel</Label>
        <Select value={game} onValueChange={setGame} disabled={busy}><SelectTrigger id="environment-game" className="h-8 w-36"><SelectValue/></SelectTrigger>
          <SelectContent><SelectItem value="blackjack">Blackjack</SelectItem><SelectItem value="roulette">Roulette</SelectItem></SelectContent></Select></div>}>
        <div className="grid gap-5">
          {dealer&&version&&<V3VersionReference dealerId={dealer} versionId={version} lane={lane} assets={data.project.layerAssets??[]}/>}
          <StudioCompositionPanel inEnvironment operatorId={context?.operatorId} operatorSlug={context?.operatorSlug} operatorName={context?.operatorName} project={data.project} savedProject={base} inventory={data.inventory} compositionId={lane.id} game={game}
            dealerId={lane.layers.dealer.default} uses={compositionUses(data.catalog,lane.id)} roomChoicesPath={null} blocked={locked} projectDirty={dirty}
            onSelect={id=>navigate(environmentHref(id,{...keep,...(game==='roulette'?{game}:{})}))} onEdit={workspace.edit} onSaved={workspace.savedRemote} onBusyChange={workspace.setChildBusy}
            onRegistered={(remote,id,role,options)=>workspace.registered(remote,id,role,lane.id,options)}/>
          <details className="grid gap-3 border-t border-sg-line-2 pt-4" onToggle={event=>setPreviewOpen(event.currentTarget.open)}>
            <summary className="cursor-pointer text-[14px] font-semibold">Provspela sparad miljö</summary>
            <p className="text-[13px] text-sg-muted">Startar med testsaldo och senast sparad placering. Osparade ändringar visas bara i editorn ovan.</p>
            {savedLane?<SavedScenePreview active={visible&&previewOpen} presentationLaneId={lane.id} dealerId={savedLane.layers.dealer.default} game={game} revision={base?.revision}/>
              :<p className="m-0 text-[13px] text-sg-muted">Spara utkastet först för att provspela.</p>}
          </details>
        </div>
      </Card>
      <Card title="Lobbybild" id="lobbybild">
        <EnvironmentPicture project={data.project} savedProject={base} inventory={data.inventory} laneId={lane.id} blocked={locked} dirty={dirty}
          onEdit={workspace.edit} onExported={(remote,id)=>workspace.registered(remote,id,'illustration',lane.id)}/>
      </Card>
      <Card title="Används av" id="anvands" flush>
        {rooms.length?<ul className="m-0 grid list-none p-0" aria-label="Spelbord som använder miljön">{rooms.map(room=><li key={room.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-sg-line-2 px-5 py-3 first:border-t-0">
          <span className="grid min-w-0"><Link href={room.href} className="truncate font-semibold text-sg-text hover:underline">{room.name}</Link>
            <span className="text-[12.5px] text-sg-muted">{room.operatorName} · {room.game==='roulette'?'Roulette':'Blackjack'}</span>
            <RoomSettingsWarning room={room} compact/></span>
          <span className="flex items-center gap-2">{roomPreparing(room)?<Badge tone="warn" dot>Förbereds</Badge>:room.state==='live'?<Badge tone="live" dot>Öppet</Badge>:<Badge tone="warn" dot>Pausat</Badge>}
            <Link className={buttonVariants({variant:'ghost',size:'sm'})} href={room.href}>Publicera i spelbordet</Link></span>
        </li>)}</ul>
          :<div className="p-5"><Empty chip={null} title="Inget spelbord använder miljön" text="Ett spelbord väljer miljö när det skapas under Bolag och spelbord." action={<Link className={buttonVariants({variant:'secondary'})} href="/admin/companies?tab=spelbord">Till spelborden</Link>}/></div>}
        {rooms.length>0&&<p className="m-0 border-t border-sg-line-2 px-5 py-3 text-[12.5px] text-sg-muted">{plural(rooms.length,'spelbord använder','spelbord använder')} miljön. Ändringar här når spelarna först när spelbordet publiceras.</p>}
      </Card>
      <Card title="Ta bort miljön" id="radera" aside={<DeleteButton kind="composition" name={lane.label} target={{id:lane.id}} disabled={locked||dirty||!savedLane} onDeleted={()=>{navigate(listHref);onChanged();}}/>}>
        <p className="m-0 text-[13px] text-sg-muted">Ta bort visar först vilka spelbord, bolag och versioner som påverkas. Spelbord som visar miljön kan byta till standarden för nya spel i samma steg.{dirty&&' Spara eller kasta utkastet först.'}</p>
      </Card>
    </div>
  </HubPage>;
}
