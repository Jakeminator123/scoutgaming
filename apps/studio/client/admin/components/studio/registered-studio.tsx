import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, ExternalLink, RefreshCw } from 'lucide-react';
import { badgeVariants, buttonVariants, Card, cardClass, cn, EmptyState, Loading, TechnicalDetails } from '../ui/kit';
import {lifecycleSnapshotKey, operatorLifecycleGroups} from '../../lib/studio-resource-lifecycle.mjs';
import {PartnerAppearanceLoader} from '../../../../components/partner-appearance-loader.mjs';
import type {AppearanceRoomStatus} from '../../../../components/partner-appearance';
import {ControlResourceLifecycle, type LifecycleSnapshot, type RoomLifecycleRequest} from '../../../../components/control-resource-lifecycle';
import {RoomGameConfig} from '../../../../components/room-game-config';
import {markPackagesStale, packageEditor, packageSelectionDirty, rebasePackageEditors, togglePackageLane, verifiedPackageRevision, packagePublishError} from '../../../../lib/operator-package-client.mjs';
import type {PackageEditor} from '../../../../lib/operator-package-client.mjs';
import {labBasePath} from '../../../../lib/lab-url.mjs';
import {compositionLabel} from '../../../../../../packages/navigation/control-flow.mjs';
import {useSearchParams} from '../../../runtime/navigation';
import {studioHistory} from '../../../../lib/studio-history.mjs';
import {navigationKeepsStudioTab,type Catalog} from '../../lib/connected-studio.mjs';
import {DealerFaces} from './dealer-identity-portrait';
import {RoomRelease} from './room-release';
import {aiPackageMisfit, aiTableMisfitMessage} from '../../lib/ai-background.mjs';
import {assignmentDirty, assignmentDraft, assignmentProblem, publishCompanyAssignment} from '../../../../lib/operator-assignment-client.mjs';
import {AssignmentField, type AssignmentDraft, type AssignmentView} from './assignment-field';
import {environmentHref, materialHref} from '../../lib/admin-navigation';

type Room = { id: string; name: string; operatorId: string; game: string; state: string; compositionId: string;materialWarning?:string;
  laneId: string; published: boolean; playable: boolean; dealerIds: string[]; dealers: { id: string; name: string }[]; dealerSource: 'published' | 'saved'; playUrl: string | null;
  environment?: { kind: string; fixed: boolean; label: string; image?: string } | null };
type Registry = Catalog;
type State = { status: 'loading' } | { status: 'error'; authentication: boolean } | { status: 'ready'; value: Registry };
const linkClass = 'inline-flex items-center gap-1 text-[13px] font-semibold text-sg-accent-text no-underline hover:underline [&_svg]:size-3.5';
// Notes inside the editor; panels, chips and empty states come from the kit (Card, badgeVariants, EmptyState).
const ui = {
  message: 'rounded-lg bg-sg-surface-2 px-3.5 py-2.5 text-[13px] text-sg-muted',
  problem: 'rounded-lg bg-sg-warn-bg px-3.5 py-2.5 text-[13px] text-sg-warn [&_button]:ml-2',
  receipt: 'rounded-lg bg-sg-ok-bg px-3.5 py-2.5 text-[13px] text-sg-ok',
  choice: 'flex cursor-pointer items-start gap-3 rounded-[10px] border border-sg-border bg-sg-surface p-3.5 text-[13px] leading-snug transition-colors hover:bg-sg-surface-2 has-[:checked]:border-sg-text has-[:checked]:shadow-[0_0_0_2px_var(--sg-lime)] [&_input]:mt-0.5 [&_input]:size-4 [&_input]:accent-[var(--sg-ink)]',
  slot: 'empty:hidden',
};
const labels: Record<string, string> = { active: 'Aktivt', suspended: 'Avstängt', live: 'Öppet', preview: 'Förhandsvisning', pending: 'Pausat', draft: 'Utkast', archived: 'Arkiverat', blackjack: 'Blackjack', roulette: 'Roulette' };
// The game settings API accepts live blackjack rooms published on a composition in the package.
const gameSettingsRoom = (room: Room) => room.published && room.state === 'live' && room.game === 'blackjack';
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

/** The company's package (mode package) and the room editor (mode room, one
 *  section per tab). The company and room come from the nav's path, never from a dealer-library query.
 *  The room's tab row belongs to the page header (companies-page.tsx); the publication row comes first here,
 *  directly under it, then `children` (the page's own tab content) and the section. */
export type RegisteredStudioProps = { operatorId: string; roomId?: string; mode: 'package'|'room'; section?: 'appearance'|'game'|'state'|'details'; children?:ReactNode; disabled?: boolean; onChanged?: () => void; onRoomStatus?: (status: AppearanceRoomStatus|null) => void;
  /** Package mode: what the company may change, with the catalog's package revision it was read at. */
  assignment?: AssignmentView | null; assignmentRevision?: number | null;
  /** The company page owns this live catalog and its reads. Room/standalone editors read their own. */
  catalog?: Catalog; onCatalogRefresh?: () => void };
export function RegisteredStudio({ operatorId, roomId = '', mode, section = 'appearance', children, disabled = false, onChanged, onRoomStatus, assignment, assignmentRevision = null, catalog, onCatalogRefresh }: RegisteredStudioProps) {
  const [ownState, setState] = useState<State>({ status: 'loading' });
  const state:State=catalog?{status:'ready',value:catalog}:ownState;
  const sharedCatalog=Boolean(catalog),pendingCatalogChange=useRef(false),catalogReadWithLifecycle=useRef(false);
  const [refresh, setRefresh] = useState(0);
  const [lifecycleBusy,setLifecycleBusy]=useState(false);
  const search = useSearchParams().toString();
  // One room draft at a time: a dirty or writing room editor locks its sibling, room creation,
  // the rooms lifecycle and the package publication, so nothing remounts over unsaved edits.
  const [roomDirty,setRoomDirty] = useState(false), [roomBusy,setRoomBusy] = useState(false);
  const [gameDirty,setGameDirty] = useState(false), [gameBusy,setGameBusy] = useState(false);
  const [publishBusy,setPublishBusy] = useState(false), [releaseBusy,setReleaseBusy] = useState(false);
  const publishLock = useRef(false);
  const [lifecycleRefresh,setLifecycleRefresh] = useState(0);
  const [lifecycleSnapshot,setLifecycleSnapshot] = useState<LifecycleSnapshot|null>(null);
  const lifecycleKey = useRef(''), lifecycleOps = useRef(new Set<string>());
  const [packages,setPackages] = useState<Record<string,PackageEditor>>({});
  const [roomRequest,setRoomRequest] = useState<RoomLifecycleRequest>();
  // The assignment draft belongs to the catalog read it came from; a new company, revision or view starts it over.
  const assignmentKey = JSON.stringify([operatorId, assignmentRevision, assignment ?? null]);
  const [assignmentState,setAssignmentState] = useState<{key:string;draft:AssignmentDraft}>(() => ({ key: assignmentKey, draft: assignmentDraft(assignment) }));
  const shownDraft = assignmentState.key === assignmentKey ? assignmentState.draft : assignmentDraft(assignment);
  // A published draft waits for the catalog's new view without counting as a change.
  const [sentAssignment,setSentAssignment] = useState('');
  const updateAssignment = (update: (current: AssignmentDraft) => AssignmentDraft) => setAssignmentState(current => ({ key: assignmentKey, draft: update(current.key === assignmentKey ? current.draft : assignmentDraft(assignment)) }));
  const anyBusy = roomBusy || gameBusy || lifecycleBusy || publishBusy || releaseBusy;
  // Package selections are retained per company; only mounted editors need a leave guard.
  const anyDraft = roomDirty || gameDirty;
  // The room's publication compares saved state with live: it re-reads whenever the editors have finished a write.
  const editorsIdle = !roomBusy && !gameBusy && !lifecycleBusy && !publishBusy;
  const [releaseTick,setReleaseTick] = useState(0), editorsWereIdle = useRef(true);
  useEffect(() => { if (editorsIdle && !editorsWereIdle.current) setReleaseTick(value => value + 1); editorsWereIdle.current = editorsIdle; }, [editorsIdle]);
  function mayLeave() { return !anyBusy && (!anyDraft || confirm('Lämna spelbordets osparade val? Sparade utkast och publicerad version behålls.')); }
  function refreshCatalog() { if(sharedCatalog)onCatalogRefresh?.();else setRefresh(value=>value+1); }
  function reload() { catalogReadWithLifecycle.current=sharedCatalog;refreshCatalog();setLifecycleRefresh(value=>value+1); }
  // The lifecycle readback follows a package write. Notify once after it, including failed readback.
  function packageChanged() { if(sharedCatalog)pendingCatalogChange.current=true;else onChanged?.(); setLifecycleRefresh(value=>value+1); }
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const unload = (event:BeforeUnloadEvent) => { if(anyDraft || anyBusy){event.preventDefault();event.returnValue='';} };
    const leave = (event:Event) => { if(!mayLeave())event.preventDefault(); };
    const click = (event:MouseEvent) => {
      const anchor=(event.target as Element)?.closest?.('a');
      if(!anchor || event.defaultPrevented || navigationKeepsStudioTab(event,anchor))return;
      const url=new URL(anchor.href,location.origin);
      if(url.origin===location.origin && /^\/admin(?:\/|$)/.test(url.pathname) && url.pathname!=='/admin/lobby')return;
      if(!mayLeave()){event.preventDefault();event.stopPropagation();}
    };
    window.addEventListener('beforeunload',unload); window.addEventListener('scout:navigate',leave); document.addEventListener('click',click,true);
    return () => {window.removeEventListener('beforeunload',unload);window.removeEventListener('scout:navigate',leave);document.removeEventListener('click',click,true);};
  },[anyDraft,anyBusy]);
  useEffect(() => {
    if(sharedCatalog)return;
    const controller = new AbortController();
    // A re-read keeps the shown register until the new one arrives.
    setState(current => current.status === 'ready' ? current : { status: 'loading' });
    (async () => {
      try {
        const response = await fetch('/admin/_data/catalog', { credentials: 'same-origin', cache: 'no-store',
          redirect: 'error', headers: { accept: 'application/json' }, signal: controller.signal });
        if (!response.ok) { if (!controller.signal.aborted) setState({ status: 'error', authentication: [401, 403].includes(response.status) }); return; }
        const text = await response.text();
        if (text.length > 2 * 1024 * 1024) throw Error('catalog_size');
        const value = JSON.parse(text);
        if (value.schemaVersion !== 1 || value.source !== 'registered' || !value.administration
          || !['operators', 'rooms', 'dealers', 'compositions'].every(key => Array.isArray(value.administration[key as 'operators']))) throw Error('catalog_shape');
        if (!controller.signal.aborted) setState({ status: 'ready', value });
      } catch { if (!controller.signal.aborted) setState({ status: 'error', authentication: false }); }
    })();
    return () => controller.abort();
  }, [refresh,sharedCatalog]);
  const complete=state.status==='ready'?state.value.administration:null;
  const groups=operatorLifecycleGroups(complete?.operators??[]);
  const data=complete?{...complete,operators:groups.active,
    rooms:complete.rooms.filter(room=>room.state!=='archived'&&groups.active.some(row=>row.id===room.operatorId))}:null;
  const operator = data?.operators.find(row => row.id === operatorId || row.slug === operatorId);
  const operatorRooms = data?.rooms.filter(row => row.operatorId === operator?.id) ?? [];
  const selectedRoom = roomId ? operatorRooms.find(row => row.id === roomId) : undefined;
  const dealerName = (id: string) => data?.dealers.find(row => row.id === id)?.name ?? id;
  const compositions = complete?.compositions ?? [];
  // Both room editors reload together on a register re-read; sibling keys stay distinct.
  const editorKey = operator && selectedRoom ? operator.id + ':' + selectedRoom.id + ':' + refresh : '';
  // Lifecycle snapshots carry the published package per company; a changed key re-reads the register.
  function lifecycleChanged(snapshot: LifecycleSnapshot) {
    const previous = lifecycleKey.current, key = lifecycleSnapshotKey(snapshot);
    lifecycleKey.current = key;
    setLifecycleSnapshot(snapshot);
    // An archived room leaves the editor for the company's room list.
    if(selectedRoom && snapshot.rooms.some(row=>row.id===selectedRoom.id&&row.operatorId===operator?.id&&row.archivedAt)){
      const href='/admin/companies/'+encodeURIComponent(operator?.id??'')+'?flik=spelbord', history=studioHistory(window);
      if(history.canNavigate(href))history.push(href,true);
    }
    setPackages(current => rebasePackageEditors(current, snapshot.operators));
    if (pendingCatalogChange.current || previous && previous !== key) { pendingCatalogChange.current=false;if(!catalogReadWithLifecycle.current)refreshCatalog();onChanged?.(); }
    catalogReadWithLifecycle.current=false;
  }
  function lifecycleUncertain() {
    setLifecycleSnapshot(null); setPackages(markPackagesStale);
    catalogReadWithLifecycle.current=false;
    if(pendingCatalogChange.current){pendingCatalogChange.current=false;refreshCatalog();onChanged?.();}
  }
  function lifecycleOperation(key: string, value: boolean) {
    if (value) lifecycleOps.current.add(key); else lifecycleOps.current.delete(key);
    setLifecycleBusy(lifecycleOps.current.size > 0);
  }
  function updatePackage(id: string, update: (current: PackageEditor) => PackageEditor) {
    setPackages(current => ({ ...current, [id]: update(current[id] ?? packageEditor()) }));
  }
  // A room or game publication and a new room advance the company package; the editors reload on the new revision.
  function packageAdvanced(id: string, revision: number) {
    updatePackage(id, current => ({ ...current, revision, needsRefresh: true, message: '', error: '' }));
    setLifecycleRefresh(value => value + 1);
  }
  const operatorPackage = operator ? packages[operator.id] ?? packageEditor() : packageEditor();
  const selectionDirty = packageSelectionDirty(operatorPackage);
  const roomDraftBlocks = roomDirty || gameDirty;
  const publishBlocked = !operator || disabled || anyBusy || roomDraftBlocks || operatorPackage.needsRefresh || !operatorPackage.chosen.length;
  // A published composition that Studio no longer has stays visible until it is unchecked; the package is never
  // republished over it. The PAOW idle refresh under Spelbord › Avancerat works on the frozen package and is not affected.
  const retiredChosen = operatorPackage.chosen.some(id => !compositions.some(row => row.id === id));
  const packageBlocked = publishBlocked || retiredChosen;
  const publicationStatus = operatorPackage.needsRefresh ? 'Läs in aktuell publicering' : disabled ? 'Spara det pågående arbetet först'
    : roomDraftBlocks ? 'Spara spelbordets ändringar först' : retiredChosen ? 'Avmarkera borttagna miljöer först' : selectionDirty ? 'Urvalet är inte publicerat'
    : operatorPackage.message ? 'Publicerat · version ' + operatorPackage.revision
    : operatorPackage.revision !== null ? 'Tilldelningen är publicerad · version ' + operatorPackage.revision : 'Redo att publicera';
  // One Publicera for the selection and what the company may change. Re-freezing an unchanged selection is advanced:
  // the room's Publicera captures speech, clips, idle and placement for its company.
  const selectionUnchanged = !selectionDirty && operatorPackage.revision !== null;
  const assignmentChanged = mode === 'package' && Boolean(assignment) && assignmentRevision !== null && assignmentDirty(assignment, shownDraft)
    && sentAssignment !== assignmentKey + JSON.stringify(shownDraft);
  // Avancerat re-freezes only when nothing in the form is changed.
  const assignmentUnchanged = selectionUnchanged && !assignmentChanged;
  const assignmentIssue = assignmentChanged ? assignmentProblem(assignment, shownDraft) : '';
  // The draft was read at another package revision than the publish precondition: read the company again first.
  const assignmentStale = assignmentChanged && assignmentRevision !== operatorPackage.revision;
  const nothingToPublish = assignmentUnchanged;
  const formStatus = operatorPackage.needsRefresh || disabled || roomDraftBlocks || retiredChosen ? publicationStatus
    : assignmentStale ? 'Läs in aktuell publicering' : assignmentIssue ? 'Rätta det bolaget får ändra först' : assignmentChanged ? 'Ändringarna är inte publicerade' : publicationStatus;
  // `republish` names the button: combined edits publish atomically in one
  // revision; Avancerat re-freezes an unchanged selection.
  async function publishPackage(republish: boolean) {
    if (!operator || packageBlocked || publishLock.current) return;
    if (republish ? !assignmentUnchanged : nothingToPublish || Boolean(assignmentIssue) || assignmentStale) return;
    const id = operator.id, lanes = [...operatorPackage.chosen], revision = operatorPackage.revision;
    const sendLanes = republish || !selectionUnchanged, draft = !republish && assignmentChanged ? shownDraft : null;
    publishLock.current = true; setPublishBusy(true);
    updatePackage(id, current => ({ ...current, message: '', error: '' }));
    try {
      // An AI table graphic outside the scene template it was drawn for: say so before sending. The server refuses it anyway.
      const misfit = sendLanes ? await aiPackageMisfit({ endpoint: labBasePath() + '/api/project', lanes, fetchImpl: fetch }) : null;
      if (misfit) { updatePackage(id, current => ({ ...current, error: aiTableMisfitMessage(misfit) + ' Inget publicerades.' })); return; }
      const result = await publishCompanyAssignment({ endpoint: labBasePath() + '/api/admin/operator-package', operatorId: id, revision, lanes: sendLanes ? lanes : null, draft, fetchImpl: fetch });
      const published = result.done.includes('lanes') ? { chosen: lanes, baseline: lanes } : {};
      if (!result.ok) {
        updatePackage(id, current => ({ ...current, ...published, revision: result.revision, needsRefresh: result.needsRefresh || current.needsRefresh, error: result.error }));
        if (result.done.length) packageChanged();
        return;
      }
      updatePackage(id, current => ({ ...current, ...published, revision: result.revision, needsRefresh: false, error: '', message: result.message }));
      if (draft) setSentAssignment(assignmentKey + JSON.stringify(draft));
      packageChanged();
    } finally { publishLock.current = false; setPublishBusy(false); }
  }
  // Advanced: publishes PAOW's saved idle sequence into the frozen package (CAS on its revision). It works when the
  // package's scene template is gone from Studio or the room's clip material is refused, where Publicera cannot.
  async function publishPaowIdle() {
    if(!operator||!selectedRoom||publishBlocked||selectionDirty||publishLock.current)return;
    const id=operator.id,room=selectedRoom.id,revision=operatorPackage.revision,lanes=[...operatorPackage.baseline];
    publishLock.current=true;setPublishBusy(true);updatePackage(id,current=>({...current,message:'',error:''}));
    try {
      const response=await fetch(labBasePath()+'/api/admin/operator-package',{method:'POST',credentials:'same-origin',
        headers:{'content-type':'application/json',accept:'application/json'},
        body:JSON.stringify({action:'refresh-dealer-idle',operatorId:id,roomId:room,dealerId:'paow',expectedPackageRevision:revision})});
      const payload=await response.json().catch(()=>null);
      if(!response.ok)throw Error(packagePublishError(response.status,payload));
      const next=verifiedPackageRevision(payload,{operatorId:id,lanes,revision});
      if(next===null||payload?.idleRefreshed?.dealerId!=='paow'||payload.idleRefreshed.roomId!==room)throw Error('Publiceringskvittot kunde inte bekräftas. Läs in aktuella uppgifter.');
      updatePackage(id,current=>({...current,revision:next,needsRefresh:false,error:'',message:`PAOWs sparade viloklipp är publicerade. Version ${next}.`}));
      setLifecycleRefresh(value=>value+1);onChanged?.();
    } catch(error) {updatePackage(id,current=>({...current,needsRefresh:true,error:error instanceof Error?error.message:'Publiceringen kunde inte bekräftas. Läs in aktuella uppgifter.'}));}
    finally {publishLock.current=false;setPublishBusy(false);}
  }
  const lifecycleNavigation = {
    compositionHref: (_owner: {id:string}, room: {id:string;presentationLaneId:string}) => environmentHref(room.presentationLaneId, { table: room.id }),
    rehearsalLabel: 'Öppna spelbordet',
  };
  const reloadButton=<button type="button" disabled={state.status === 'loading'||anyBusy||anyDraft} onClick={()=>{reload();if(assignmentStale&&!sharedCatalog)onChanged?.();}} className={buttonVariants({size:'sm'})}><RefreshCw aria-hidden="true"/> Uppdatera</button>;
  // The published package revision (the publish precondition) and the room archive are read through the rooms
  // lifecycle, as on the retired /admin/rooms page. One reader per mount; compact, it stays silent until it has
  // a notice or a pending request. Tillgänglighet shows it in its own slot; every other mode mounts it last.
  const lifecycleReader = operator && (mode !== 'room' || selectedRoom) ? <div id="room-lifecycle" className={ui.slot}>
    <ControlResourceLifecycle operatorId={operator.id} kind="rooms" available refreshKey={lifecycleRefresh} compact request={roomRequest} onRequestHandled={()=>setRoomRequest(undefined)}
      disabled={disabled||roomBusy||gameBusy||publishBusy||releaseBusy||anyDraft} onChanged={lifecycleChanged} onRefreshNeeded={lifecycleUncertain} onBusyChange={value=>lifecycleOperation('rooms',value)} navigation={lifecycleNavigation}/>
  </div> : null;
  const stateSection = mode === 'room' && section === 'state';
  const companyVersions = '/admin/companies/' + encodeURIComponent(operator?.id ?? operatorId) + '?flik=versioner';
  return <>
    <section className="flex min-w-0 flex-1 flex-col gap-5" aria-live="polite">
      {state.status === 'loading' ? <Loading label="Läser bolag, spelbord och dealers…" rows={3}/>
        : state.status === 'error' ? <div role="alert" className={cn(cardClass, 'grid gap-3')}>
          <h2 className="m-0 text-[14px] font-semibold">{state.authentication ? 'Inloggning krävs' : 'Uppgifterna kunde inte läsas'}</h2>
          <p className="m-0 text-[13px] text-sg-muted">{state.authentication ? 'Din interna session saknas eller har gått ut. Öppna administrationen igen för att logga in.' : 'Kontrollera anslutningen och läs in sidan igen. Inga exempeldata har ersatt de saknade uppgifterna.'}</p>
          <a href="/admin" className={linkClass}>Öppna administrationen igen</a>
        </div> : data && !operator ? <p role="alert" className={ui.message}>Bolaget {operatorId} finns inte bland de aktiva bolagen.</p>
        : data && operator && <>
          {mode==='room' && <>
            {roomId&&!selectedRoom&&<p role="alert" className={ui.message}>Spelbordet finns inte hos detta aktiva bolag.</p>}
            {selectedRoom&&<>
              {/* The quiet publication row sits directly under the header's tab row (R6) and holds the view's one primary (R1). */}
              <RoomRelease key={'release:'+operator.id+':'+selectedRoom.id} operatorId={operator.id} roomId={selectedRoom.id} roomName={selectedRoom.name} eligible={gameSettingsRoom(selectedRoom)}
                blockedBy={disabled?'Spara det pågående arbetet först':roomDirty||gameDirty?'Spara spelbordets ändringar först':!editorsIdle?'Väntar på pågående åtgärd':''}
                refreshKey={refresh+':'+lifecycleRefresh+':'+releaseTick} playUrl={selectedRoom.playUrl} rooms={operatorRooms.map(row=>({id:row.id,name:row.name}))} dealerName={dealerName}
                onBusyChange={setReleaseBusy} onPublished={receipt=>{packageAdvanced(receipt.operatorId,receipt.packageRevision);reload();onChanged?.();}}/>
              {disabled&&<p role="status" className={ui.message}>Spara det pågående arbetet innan du ändrar spelbordets val.</p>}
              {children}
              {/* Materialval is the room's first page: in the spelbord you choose dealer, background and table graphics
                  (Jakob 2026-11-05). The editor below shows the choices, "Så ser spelaren det" and Placera. */}
              {section==='appearance'&&<>
                <header className="flex flex-wrap items-end justify-between gap-2"><div className="grid gap-1"><h2 className="m-0 text-base font-semibold">Spelbordets materialval</h2>
                  <p className="m-0 text-[13px] text-sg-muted">Välj dealer, bakgrund och bordsgrafik för spelbordet.</p></div>
                  {gameSettingsRoom(selectedRoom)&&<a className={buttonVariants({variant:'ghost',size:'sm'})} href={materialHref('bordsgrafik',{operator:operator.id,room:selectedRoom.id})}>Skapa material med AI <ArrowUpRight aria-hidden="true"/></a>}
                </header>
                {selectedRoom.published ? <PartnerAppearanceLoader key={'layers:'+editorKey} apiBase="/studio/api/partner" operatorId={operator.id} operatorSlug={operator.slug} roomId={selectedRoom.id} roomLayout adminChoices publication={gameSettingsRoom(selectedRoom)?'room':'inline'} disabled={disabled||lifecycleBusy||gameBusy||gameDirty||publishBusy||releaseBusy} onDirtyChange={setRoomDirty} onBusyChange={setRoomBusy} onStatus={status=>onRoomStatus?.(status?.roomId===selectedRoom.id?status:null)} onSaved={(saved:{operatorId:string;packageRevision:number})=>{packageAdvanced(saved.operatorId,saved.packageRevision);onChanged?.();}}/>
                  : <EmptyState title="Spelbordet saknar en publicerad tilldelning" text="Dealer, bakgrund och bordsgrafik väljs här när bolagets tilldelning är publicerad på bolagets flik Versioner."
                    action={<a className={buttonVariants()} href={companyVersions}>Öppna bolagets versioner</a>}/>}
              </>}
              {section==='game'&&(gameSettingsRoom(selectedRoom)?<RoomGameConfig key={'game:'+editorKey} operatorId={operator.id} roomId={selectedRoom.id} roomName={selectedRoom.name} dealers={selectedRoom.dealers}
                disabled={disabled||lifecycleBusy||roomBusy||roomDirty||publishBusy||releaseBusy} onBusyChange={setGameBusy} onDirtyChange={setGameDirty}/>
                :<EmptyState title="Spelinställningar kan sättas när spelbordet är öppet och publicerat" text="Spelinställningar (språk, insatsprofil) gäller öppna, publicerade blackjackspelbord. Öppna spelbordet under Tillgänglighet och publicera tilldelningen först."/>)}
              {section==='state'&&<div className="grid gap-4">
                <Card title="Tillgänglighet">
                  <p className="m-0 max-w-[72ch] text-[13px] text-sg-muted">Pausa gäller direkt. Ett pausat spelbord syns inte i lobbyn och pågående rundor spelas klart.</p>
                  {selectedRoom.published?<p className="mb-0 mt-4"><button type="button" className={buttonVariants()} disabled={disabled||anyBusy||anyDraft} onClick={()=>{setRoomRequest({kind:'state',roomId:selectedRoom.id});scrollTo('room-lifecycle');}}>{selectedRoom.state==='live'?'Pausa spelbordet':'Öppna spelbordet'}</button></p>
                    :<p className="mb-0 mt-3 text-[13px] text-sg-muted">Spelbordet kan öppnas när bolagets tilldelning är publicerad på bolagets flik Versioner.</p>}
                </Card>
                {lifecycleReader}
                {gameSettingsRoom(selectedRoom)&&selectedRoom.dealerIds.includes('paow')&&<TechnicalDetails title="Felsökning" className="mt-4">
                  <p className="m-0">Uppdatera bara PAOWs vila om den gemensamma publiceringen är blockerad. Övriga publicerade val och placeringar behålls.</p>
                  <p className="m-0"><button type="button" data-action="refresh-dealer-idle" className={buttonVariants({size:'sm'})} disabled={publishBlocked||selectionDirty} onClick={()=>void publishPaowIdle()}>{publishBusy?'Publicerar…':'Publicera PAOWs viloklipp'}</button></p>
                  {operatorPackage.message&&<p role="status" className="m-0">{operatorPackage.message}</p>}{operatorPackage.error&&<p role="alert" className="m-0 text-sg-warn">{operatorPackage.error}</p>}
                </TechnicalDetails>}
              </div>}
              {selectedRoom.materialWarning&&<p role="note" className={ui.problem}>Fryst spelåtkomst behålls. Granska materialets katalogtagg och spelets bordsgrafik före nästa publicering.</p>}
            </>}
          </>}
          {/* The company page wraps the assignment in its Tilldelning card; no second panel inside it. */}
          {mode==='package' && <section id="room-publication" className="grid min-w-0 gap-4" aria-label="Tilldelning">
            <header className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="m-0 text-[15px] font-semibold">Miljöer som {operator.name} får använda</h3><p className="mb-0 mt-1 max-w-[70ch] text-[13px] text-sg-muted">Dealers, bakgrunder och bordsgrafik följer med via miljöerna. Varje publicering blir en ny version av bolagets tilldelning.</p></div>
              <span className={badgeVariants({tone:operator.packageRevision===null&&operatorPackage.revision===null?'':'live'})}>{operator.packageRevision===null&&operatorPackage.revision===null?'Ingen publicering ännu':'Senast publicerat · version '+(operatorPackage.revision??operator.packageRevision)}</span></header>
            {operatorPackage.needsRefresh&&<p role="status" className={ui.problem}>Uppgifterna behöver kontrolleras. <button type="button" className={buttonVariants({size:'sm'})} disabled={anyBusy} onClick={reload}>Läs in aktuella uppgifter</button></p>}
            {!compositions.length&&<p role="status" className={ui.message}>Det finns inga sparade miljöer. <a className={linkClass} href={environmentHref()}>Skapa en miljö</a> innan du skapar ett spelbord.</p>}
            {!operatorPackage.chosen.length&&compositions.length>0&&<p role="status" className={ui.message}>Välj minst en miljö för att publicera. Stäng bolagets spel genom att pausa spelborden eller ta bort dem.</p>}
            <form onSubmit={event=>{event.preventDefault();void publishPackage(false);}}>
              <fieldset className="m-0 grid min-w-0 gap-2.5 border-0 p-0 sm:grid-cols-2 2xl:grid-cols-3" disabled={disabled||anyBusy||operatorPackage.needsRefresh}><legend className="mb-2 p-0 text-[13px] font-semibold text-sg-muted">Miljöer som bolaget får använda</legend>
                {compositions.map(row=><label className={ui.choice} key={row.id}><input type="checkbox" name="lanes" value={row.id} checked={operatorPackage.chosen.includes(row.id)}
                  onChange={event=>{const checked=event.target.checked;updatePackage(operator.id,current=>togglePackageLane(current,row.id,checked));}}/><span className="grid min-w-0 gap-1.5"><strong className="block text-sg-text">{compositionLabel(row.name)}</strong><span className="text-sg-muted"><DealerFaces dealers={row.dealerIds.map(id=>({id,label:dealerName(id)}))} size={22} empty="Inga dealers"/></span>{operatorRooms.some(room=>room.compositionId===row.id)&&<span className="text-xs text-sg-faint">Används av {operatorRooms.filter(room=>room.compositionId===row.id).map(room=>room.name).join(', ')}</span>}</span></label>)}
                {operatorPackage.chosen.filter(id=>!compositions.some(row=>row.id===id)).map(id=><label className={ui.choice} key={id}><input type="checkbox" value={id} checked onChange={()=>updatePackage(operator.id,current=>togglePackageLane(current,id,false))}/><span>En borttagen miljö. Avmarkera den när berörda spelbord har arkiverats.</span></label>)}
              </fieldset>
              <div className="mt-4"><AssignmentField revision={assignmentRevision} view={assignment} draft={shownDraft} onDraft={updateAssignment} disabled={disabled||anyBusy||operatorPackage.needsRefresh}/></div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-sg-line-2 pt-4"><p role="status" className="m-0 text-[13px] text-sg-muted">{publishBusy?'Publicerar…':formStatus}</p>
                <button className={buttonVariants({variant:'primary'})} type="submit" disabled={packageBlocked||nothingToPublish||Boolean(assignmentIssue)||assignmentStale}>{publishBusy?'Publicerar…':'Publicera'}</button></div>
            </form>
            <TechnicalDetails title="Felsökning" className="mt-0">
              <p className="m-0">Frys om bolagets miljöer utan att ändra urvalet. Vanligen räcker Publicera i spelbordet, som tar med tal, klipp, vila och placering.</p>
              <p className="m-0"><button type="button" data-action="republish-package" className={buttonVariants({size:'sm'})} disabled={packageBlocked||!assignmentUnchanged} onClick={()=>void publishPackage(true)}>{publishBusy?'Publicerar…':'Publicera igen'}</button></p>
            </TechnicalDetails>
            {operatorPackage.error&&<p role="alert" className={ui.problem}>{operatorPackage.error}</p>}
            {operatorPackage.message&&<p role="status" className={ui.receipt}><strong className="font-semibold">Publiceringen är bekräftad.</strong> {operatorPackage.message}</p>}
            <p className="m-0 flex flex-wrap items-center gap-3"><a href={'/partner/'+encodeURIComponent(operator.slug)+'/rooms'} className={linkClass}>Öppna Partnerportalen<ExternalLink aria-hidden="true"/></a> {reloadButton}</p>
          </section>}
          {!stateSection&&lifecycleReader}
        </>}
      <footer className="mt-auto border-t border-sg-line-2 pt-3 text-xs text-sg-faint">{state.status === 'ready' ? `Uppgifterna lästa ${new Date(state.value.readAt).toLocaleString('sv-SE')}` : 'Datastatus visas ovan'}{lifecycleSnapshot?' · Publicerade versioner och livscykel lästa':''}</footer>
    </section>
  </>;
}
