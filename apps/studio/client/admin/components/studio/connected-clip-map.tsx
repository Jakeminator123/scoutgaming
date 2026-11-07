"use client"
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Background, BackgroundVariant, ReactFlow, ReactFlowProvider, useReactFlow, useNodesState } from '@xyflow/react';
import { RotateCcw, Layers, Users, Volume2, Upload } from 'lucide-react';
import '@xyflow/react/dist/style.css';
import { ConnectedClipCard, ConnectedClipDetails, ClipThumb, type CardNode } from './connected-clip-card';
import { ClipIntakePanel, type ClipIntakeHandle } from './clip-intake-panel';
import { collectDroppedFiles, type IntakeEntry } from '../../lib/dealers/clip-intake.mjs';
import {filmedProfileFor} from '../../../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import { DealerIdentityPortrait } from './dealer-identity-portrait';
import { bindClip, bindNativeFilmedBank, clipSlots, clipsForSlot, configuredClipIds, createStudioClient, currentClipId, navigationKeepsStudioTab, uploadMetadata, type ClipSlot, type Workspace, type VideoEntry, type VideoInventory } from '../../lib/connected-studio.mjs';
import { readIdleVideoDuration } from '../../../../lib/idle-video-duration.mjs';
import type { StudioProject } from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import Link, { replaceContext, usePathname, useSearchParams } from '../../../runtime/navigation';
import {isInternalAdminPathname,isStudioAdminRoute,leavesAdminNextPage,parseAdminPath} from '../../../runtime/admin-routing.mjs';
import {createPartnerLeaveGuard} from '../../../../components/partner/partner-navigation-guard.mjs';
import { groupSlots, affectedRooms, slotCaption, slotExplanation, layoutClipCards, clipLibraryForSlot, clipVariantChoices } from '../../lib/studio-layout.mjs';
import { StudioSpeechPanel } from './studio-speech-panel';
import { StudioLifecyclePanel } from './studio-lifecycle-panel';
import { ClipDeleteAction } from './clip-delete-action';
import { ClipTimingAction } from './clip-timing';
import { ClipFitAction, DealerFitAction } from './clip-fit';
import { dealerBase, describeFit, fitMeasurable, measureClipFit } from '../../lib/clip-fit.mjs';
import { createLobbyMedia, describeLobbyMedia } from '../../lib/lobby-media.mjs';
import { studioClipUsage } from '../../lib/studio-policy.mjs';
import { StudioPolicyPanel } from './studio-policy-panel';
import { RouletteStartEditor } from './roulette-start-editor';
import { RouletteIdleEditor } from './roulette-idle-editor';
import { rebaseProjectDraft } from '../../../../lib/project-rebase.mjs';
import { validateProject } from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import {rouletteReferencePreview,unbindRouletteClip} from '../../lib/roulette/roulette-clip-map.mjs';
import { studioContext } from '../../lib/studio-context.mjs';
import { environmentHref } from '../../../../../../packages/navigation/admin-navigation.mjs';
import {isActiveOperator} from '../../lib/studio-resource-lifecycle.mjs';
import {isSceneTransitionEvent} from '../../../../../../packages/presentation/contracts/scene-transitions.mjs';
import {dealerMapContext,readDealerMapContext,writeDealerMapContext} from '../../lib/dealers/dealer-map-context.mjs';
import {dealerReleaseRooms,type DealerDraftControl,type DealerDraftSaved,type DealerReleaseStep} from '../../lib/dealer-release.mjs';
import { buttonVariants, cn } from '../ui/kit';
import { Dialog } from '../ui/dialog';

const client = createStudioClient();
// Röst och persona and Inställningar are the two resource editors in the map's drawer; the environment has its own
// editor under Miljöer (Lager och placering) since 2026-11-04, so `layers` is no panel here.
const resourcePanel=(value:string|null):'room'|'dealer'|null=>value==='room'||value==='dealer'?value:null;
const routePanel=(value:string|null)=>value==='intake'||value==='generera'?'intake':resourcePanel(value);
/** The one clip-map instance is mounted under the dealer nav (/admin/dealers/<dealer>?flik=). Miljöer has its own editor. */
/** `scenes` är nya Admins adresser till Scener och en scen. Med dem väljer huvudet bara scen: spelbord väljs och publiceras på bolagets sida. */
export type ClipMapRoute={kind:'dealer';dealerId:string;base:string;scenes?:{list:string;scene:(id:string)=>string}};
// The nav's tab decides the panel: Röst och tal and Inställningar are resource editors, Klippkarta carries ?panel=.
const panelForLocation=(pathname:string,params:URLSearchParams)=>{
  const route=parseAdminPath(pathname);
  const flik=params.get('flik');
  return flik==='tal'?'room':flik==='installningar'?'dealer':routePanel(params.get('panel'));
};
const routeDealerId=(pathname:string)=>{const route=parseAdminPath(pathname);return route.page==='dealer'?route.id:null;};
export type { Workspace as ClipMapWorkspace } from '../../lib/connected-studio.mjs';
// Speech, roulette and planned slots have their own editors; everything else has a run rule.
// Dealer kommer in / går ut plays whole-scene and has no rule to edit.
const ruleEditable=(slot:ClipSlot)=>!slot.intakeOnly&&!slot.planned&&slot.game!=='roulette'&&slot.sourceType!=='speak'&&!isSceneTransitionEvent(slot.eventId);
const nodeTypes = { registeredClip: ConnectedClipCard };
// The kit's buttons (40 px, docs/design/README.md R2); the clip map has no button style of its own.
const control = (variant:'primary'|'secondary'|'ghost'='secondary',extra?:string)=>cn(buttonVariants({variant}),extra);
const field = 'h-10 min-w-0 rounded-lg border border-sg-border bg-sg-surface px-3 text-[13px] text-sg-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sg-mark';
type Outcome<T>={ok:true;value:T}|{ok:false;error:string;status:number;code?:string};
// Key order is not content: bindClip rebuilds a base loop's policy in its own key order, so binding the original clip
// back must read as unchanged (no Osparat utkast, nothing to save). Arrays keep their order.
const projectKey=(project:StudioProject)=>JSON.stringify(project,(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)
  ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,(value as Record<string,unknown>)[key]])):value);
// The first read's notice is not shown: an ordinary page load is no news.
const LOADED='Registret och det senast sparade utkastet är inlästa.';

type MapProps={route:ClipMapRoute;active?:boolean;onDirtyChange?:(dirty:boolean)=>void;onRevisionChange?:(revision:string)=>void;onWorkspaceChange?:(workspace:Workspace|null,saved:StudioProject|null)=>void;refreshKey?:number;
  /** The dealer page's Spara och publicera (dealer-release.tsx): the draft's state and the calls it makes through the map. */
  onDraftControl?:(control:DealerDraftControl|null)=>void};
function WorkspaceMap({route,active=true,onDirtyChange,onRevisionChange,onWorkspaceChange,refreshKey=0,onDraftControl}:MapProps) {
  // Accepted snapshots stay fixed while a rejected history move is restored.
  const path=usePathname(), search=useSearchParams().toString();
  const dealerRoute=route.kind==='dealer'?route:null,plainScenes=dealerRoute?.scenes??null;
  const { setViewport, fitView, zoomIn, zoomOut } = useReactFlow();
  const [zoom,setZoom] = useState(1);
  const [activeGroupId,setActiveGroupId] = useState('');
  const canvasRef = useRef<HTMLDivElement|null>(null);
  const workspaceRef=useRef<HTMLElement|null>(null);
  const playingPreview=useRef<HTMLMediaElement|null>(null);
  const pausePreviews=useCallback(()=>{
    playingPreview.current?.pause();
    workspaceRef.current?.querySelectorAll<HTMLMediaElement>('video,audio').forEach(media=>media.pause());
    playingPreview.current=null;
  },[]);
  useEffect(()=>{
    if(!active)pausePreviews();
    const hidden=()=>{if(document.hidden)pausePreviews();};
    document.addEventListener('visibilitychange',hidden);
    return()=>{document.removeEventListener('visibilitychange',hidden);pausePreviews();};
  },[active,pausePreviews]);
  const [canvasWidth,setCanvasWidth] = useState(1200);
  const [positions,setPositions] = useState<Record<string,{x:number;y:number}>>({});
  const [flowNodes,setFlowNodes,onFlowNodesChange] = useNodesState<CardNode>([]);
  const [data, setData] = useState<Workspace|null>(null);
  const [base, setBase] = useState<StudioProject|null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [childBusy, setChildBusy] = useState(false);
  // Spara och publicera holds the map from the saved draft until the dialog closes: no edits, no context change.
  const [held,setHeld]=useState(false);
  const heldRef=useRef(false);
  const [materialReload,setMaterialReload]=useState(false);
  const [speechDirty, setConfigDirty] = useState(false);
  const speechDraft=useRef(false);
  const reportSpeechDirty=useCallback((value:boolean)=>{speechDraft.current=value;setConfigDirty(value);},[]);
  const [startDirty,setStartDirty]=useState(false);
  const [startVideoId,setStartVideoId]=useState('');
  const [startVariantId,setStartVariantId]=useState('');
  const [panelEpoch,setPanelEpoch]=useState(0);
  const configDirty=speechDirty||startDirty;
  const locked = busy || childBusy || held;
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const mutationBlocked=locked||loading||!authorized||speechDirty;
  const [operatorId, setOperatorId] = useState(() => new URLSearchParams(location.search).get('operator') ?? '');
  const [roomId, setRoomId] = useState(() => new URLSearchParams(location.search).get('table') ?? '');
  const [compositionId,setCompositionId]=useState(()=>new URLSearchParams(location.search).get('composition')??new URLSearchParams(location.search).get('lane')??'');
  const [dealerId, setDealerId] = useState(() => dealerRoute?.dealerId ?? new URLSearchParams(location.search).get('dealer') ?? '');
  // The nav owns the dealer: a new dealer in the path replaces the map's selection.
  useEffect(()=>{if(dealerRoute&&dealerRoute.dealerId!==dealerId)setDealerId(dealerRoute.dealerId);},[dealerRoute?.dealerId]);
  // A dealer reached without a context in the address (first open, or a remount) gets its own context once the
  // register is read; a context in the address is kept as given.
  useEffect(()=>{
    if(!data||!dealerRoute||contextDealer.current===dealerRoute.dealerId)return;
    applyDealerContext(dealerRoute.dealerId,dealerContextFor(dealerRoute.dealerId));
  },[Boolean(data),dealerRoute?.dealerId]);
  const [game, setGame] = useState<'blackjack'|'roulette'>(()=>new URLSearchParams(location.search).get('game')==='roulette'?'roulette':'blackjack');
  const [gameExplicit,setGameExplicit]=useState(()=>['blackjack','roulette'].includes(new URLSearchParams(location.search).get('game')??''));
  // The context belongs to the dealer (dealers/dealer-map-context.mjs): it opens where the dealer is used, a choice on
  // the map is kept per dealer, and only a context the person chose may name an environment that does not allow the dealer.
  const contextKeys=['operator','table','composition','lane','game'];
  const [contextChosen,setContextChosen]=useState(()=>contextKeys.some(key=>new URLSearchParams(location.search).has(key)));
  const contextDealer=useRef(contextChosen?(dealerRoute?.dealerId??''):'');
  const [panel, setPanel] = useState<'clip'|'room'|'dealer'|'policy'|'intake'|'roulette-start'|'roulette-media'|null>(()=>panelForLocation(location.pathname,new URLSearchParams(location.search)));
  // Intake rows live in the panel; the map only knows what is being dragged and how many files await approval.
  const intakeApi=useRef<ClipIntakeHandle|null>(null);
  const intakeDrop=useRef<AbortController|null>(null);
  const dealerSelect=useRef<HTMLSelectElement|null>(null);
  const [intakeDrag,setIntakeDrag]=useState<string|null>(null);
  const [intakePending,setIntakePending]=useState(0);
  const [canvasDrop,setCanvasDrop]=useState(false);
  const panelHeading=useRef<HTMLHeadingElement|null>(null);
  // A new view starts at its heading; the page itself must not jump.
  useEffect(()=>{if(!panel)return;panelHeading.current?.focus({preventScroll:true});panelHeading.current?.closest('aside')?.scrollTo?.({top:0});},[panel,activeGroupId]);
  useEffect(()=>()=>pausePreviews(),[panel,activeGroupId,pausePreviews]);
  const [speechDealer,setSpeechDealer]=useState('');
  const [settingsSlot, setSettingsSlot] = useState<ClipSlot|null>(null);
  const [selected, setSelected] = useState<Record<string,string>>({});
  const [variants, setVariants] = useState<Record<string,string>>({});
  const [cardSlots, setCardSlots] = useState<Record<string,string>>({});
  const [pending, setPending] = useState<{file:File;slot:ClipSlot}|null>(null);
  useEffect(()=>()=>pausePreviews(),[pending,pausePreviews]);
  const [conflictPaths, setConflictPaths] = useState<string[]>([]);
  const [revisionConflict, setRevisionConflict] = useState(false);
  const [localUrl, setLocalUrl] = useState('');
  const [localReference,setLocalReference]=useState<{dealerId:string;file:File}|null>(null);
  const [referenceUrl,setReferenceUrl]=useState('');
  const [compositing, setCompositing] = useState<'green-screen'|'opaque'|'alpha'>('green-screen');
  const activeRequest = useRef<AbortController|null>(null);
  const busyRef = useRef(false);
  const observedRefresh=useRef(refreshKey);
  const childOperation = useCallback((value:boolean)=>{busyRef.current=value;setChildBusy(value);},[]);
  // Compared once per project, not on every render (zoom, hover, panel changes).
  const savedKey=useMemo(()=>base?projectKey(base):'',[base]);
  const draftKey=useMemo(()=>data?projectKey(data.project):'',[data?.project]);
  const dirty = Boolean(data && base && draftKey !== savedKey);
  useEffect(()=>{onDirtyChange?.(dirty||configDirty||Boolean(pending)||locked);},[dirty,configDirty,pending,locked,onDirtyChange]);
  useEffect(()=>{if(base)onRevisionChange?.(base.revision);},[base?.revision,onRevisionChange]);
  // The dealer nav reads the same workspace the map loaded; no second load.
  useEffect(()=>{onWorkspaceChange?.(data,base);},[data,base,onWorkspaceChange]);
  const registry = data?.catalog.administration;
  const requestedRoom=registry?.rooms.find(row=>row.id===roomId&&(!operatorId||row.operatorId===operatorId));
  const resolved=data?studioContext(data.catalog,data.project,{operatorId,game:requestedRoom?.game??game,roomId,compositionId,dealerId,library:true}):null;
  const {operator,room,lane,dealer}=resolved??{};
  // An open, published blackjack table uses the dealer: Spara och publicera is the page's primary and Spara utkast
  // the secondary path. Without one, Spara utkast stays the primary (docs/design/README.md, R1 and R3).
  const publishable=Boolean(data&&dealerRoute&&dealer&&dealerReleaseRooms(data.catalog,dealer.id).eligible.length);
  // A suggested voice must not create a dirty form before the user opens it.
  useEffect(()=>{if(panel==='room'&&dealer)setSpeechDealer(dealer.id);},[panel,dealer?.id]);
  const rooms=resolved?.rooms??[],dealers=resolved?.dealers??[];
  useEffect(()=>{if(!gameExplicit&&room&&['blackjack','roulette'].includes(room.game))setGame(room.game as 'blackjack'|'roulette');},[room?.id,room?.game,gameExplicit]);
  useEffect(()=>{if(!canvasRef.current)return;const observer=new ResizeObserver(entries=>setCanvasWidth(entries[0].contentRect.width));observer.observe(canvasRef.current);return()=>observer.disconnect();},[Boolean(data),dealer?.id]);
  const slots = useMemo(() => data && dealer ? clipSlots(data.project, data.inventory, dealer.id,game) : [], [data, dealer,game]);
  const rouletteReference=data&&dealer&&game==='roulette'?rouletteReferencePreview(data.inventory,dealer.id):null;
  const localVilaUrl=game==='roulette'&&localReference?.dealerId===dealer?.id?referenceUrl:'';
  const context = new URLSearchParams();
  if (operator) context.set('operator', operator.id);
  if (room) context.set('table', room.id);
  if (compositionId) context.set('composition', compositionId);
  else if (lane) context.set('composition', lane.id);
  if (dealer) context.set('dealer', dealer.id);
  context.set('game',game);

  const load = useCallback(async () => {
    if (busyRef.current || heldRef.current || speechDraft.current) return;
    busyRef.current = true;
    setLoading(true); setError('');
    const controller = new AbortController(); activeRequest.current?.abort(); activeRequest.current = controller;
    try { const value = await client.load(controller.signal); if (controller.signal.aborted) return; setData(value); setBase(structuredClone(value.project)); setSelected({}); setVariants({}); setAuthorized(true); setConflictPaths([]);setRevisionConflict(false); setNotice(LOADED); }
    catch (cause) { if (!controller.signal.aborted) { setAuthorized(false); setError(cause instanceof Error ? cause.message : 'Registret kunde inte läsas.'); } }
    finally { if (!controller.signal.aborted) { setLoading(false); busyRef.current = false; } }
  }, []);
  const refreshRequest=useRef<AbortController|null>(null);
  useEffect(() => { void load(); return () => { activeRequest.current?.abort(); refreshRequest.current?.abort(); busyRef.current = false; }; }, [load]);
  useEffect(()=>{
    if(observedRefresh.current===refreshKey)return;observedRefresh.current=refreshKey;
    if(dirty||configDirty||pending||busyRef.current||heldRef.current){setRevisionConflict(true);setNotice('Registret har ändrats. Ditt utkast är kvar; jämför med senast sparade innan du fortsätter.');return;}
    void load();
  },[refreshKey,dirty,configDirty,pending,load]);
  useEffect(()=>{if(materialReload&&!locked&&!configDirty){setMaterialReload(false);void load();}},[materialReload,locked,configDirty,load]);
  useEffect(() => {
    if (!pending) { setLocalUrl(''); return; }
    const url = URL.createObjectURL(pending.file); setLocalUrl(url); return () => URL.revokeObjectURL(url);
  }, [pending]);
  useEffect(()=>{if(!localReference){setReferenceUrl('');return;}const url=URL.createObjectURL(localReference.file);setReferenceUrl(url);return()=>URL.revokeObjectURL(url);},[localReference]);
  // A context the person chose is remembered for this dealer only; an unchosen one is recomputed from where the dealer is used.
  useEffect(()=>{
    const id=dealerRoute?.dealerId;
    if(!id||!data||contextDealer.current!==id||!contextChosen)return;
    writeDealerMapContext(id,{operatorId:operator?.id??'',roomId:room?.id??'',compositionId,game,gameExplicit,chosen:true});
  },[dealerRoute?.dealerId,Boolean(data),operator?.id,room?.id,compositionId,game,gameExplicit,contextChosen]);
  useEffect(() => {
    if (!data || !dealer || !isStudioAdminRoute(path) || new URLSearchParams(search).get('tool')==='import') return;
    const query = new URLSearchParams(search);
    ['operator','table','composition','dealer','game'].forEach(key => query.delete(key)); query.delete('lane');
    context.forEach((value,key) => {if(!(dealerRoute&&key==='dealer'))query.set(key,value);});
    if(query.toString()!==search)replaceContext(`${path}?${query}`);
  }, [path, search, operator?.id, room?.id, compositionId, lane?.id, dealer?.id, game]);
  useEffect(() => {
    const blocked = () => busyRef.current || heldRef.current || dirty || configDirty || Boolean(pending) || intakePending>0;
    // A running save or publication is never left. The same guard as the Partner portal: once the person has
    // agreed to leave a Next page, the browser does not ask again.
    const guard=createPartnerLeaveGuard({isDirty:blocked,confirmLeave:()=>!busyRef.current&&!heldRef.current&&confirm('Det finns ett osparat utkast. Lämna sidan och kasta utkastet?')});
    const unload=guard.beforeUnload;
    const leave = (event:Event) => {
      const target = (event as CustomEvent<{href:string}>).detail?.href;
      if (target) {
        const url=new URL(target,location.origin);
        if(url.origin===location.origin&&isInternalAdminPathname(url.pathname)) {
          // Dealer registration/import does not select a room's permitted dealer.
          if(!isStudioAdminRoute(url.pathname)||url.searchParams.get('tool')==='import')return;
          const query=url.searchParams,pathDealer=routeDealerId(url.pathname);
          if(registry&&(pathDealer||['operator','table','composition','lane','dealer','game'].some(key=>query.has(key)))) {
            const requestedRoom=registry.rooms.find(row=>row.id===query.get('table'));
            const switching=Boolean(pathDealer&&pathDealer!==(dealer?.id??'')&&!contextKeys.some(key=>query.has(key)));
            if(switching&&data){
              const own=dealerContextFor(pathDealer!);
              if(!changeContext(()=>{applyDealerContext(pathDealer!,own);setDealerId(pathDealer!);})){event.preventDefault();return;}
              if(!openPanel(panelForLocation(url.pathname,query),false))event.preventDefault();
              return;
            }
            const nextOperator=query.get('operator')??requestedRoom?.operatorId??operator?.id??'';
            const nextRoom=requestedRoom?.operatorId===nextOperator?requestedRoom.id:query.has('table')?query.get('table')??'':query.has('game')?'':room?.id??'';
            const nextDealer=pathDealer??query.get('dealer')??dealer?.id??'';
            const hasGame=['blackjack','roulette'].includes(query.get('game')??'');
            const nextGame=hasGame?(query.get('game')==='roulette'?'roulette':'blackjack')
              : requestedRoom?.operatorId===nextOperator?(requestedRoom.game==='roulette'?'roulette':'blackjack'):game;
            const nextGameExplicit=hasGame||nextRoom===(room?.id??'')&&gameExplicit;
            const nextComposition=query.get('composition')??query.get('lane')??(nextRoom===(room?.id??'')&&nextOperator===(operator?.id??'')&&nextGame===game?compositionId:'');
            if(nextOperator!==(operator?.id??'')||nextRoom!==(room?.id??'')||nextComposition!==compositionId||nextDealer!==(dealer?.id??'')||nextGame!==game||nextGameExplicit!==gameExplicit) {
              if(!changeContext(()=>{if(pathDealer)contextDealer.current=pathDealer;setOperatorId(nextOperator);setRoomId(nextRoom);setCompositionId(nextComposition);setDealerId(nextDealer);setGame(nextGame);setGameExplicit(nextGameExplicit);})){event.preventDefault();return;}
            }
          }
          if(!openPanel(panelForLocation(url.pathname,query),false))event.preventDefault();
          return;
        }
      }
      if (busyRef.current || heldRef.current || blocked() && !confirm('Det finns ett osparat utkast. Lämna sidan och kasta utkastet?')) event.preventDefault();
    };
    const click = (event:MouseEvent) => {
      const anchor = (event.target as Element)?.closest?.('a'); if (!anchor || event.defaultPrevented || navigationKeepsStudioTab(event,anchor) || !blocked()) return;
      const target=new URL(anchor.href,location.origin);
      // On a Next page no sibling page keeps this draft mounted: another path leaves it.
      if(!anchor.target&&leavesAdminNextPage(location.pathname,target.pathname)){if(!guard.requestLeave()){event.preventDefault();event.stopPropagation();}return;}
      if(target.origin===location.origin&&isInternalAdminPathname(target.pathname)&&!anchor.target)return;
      if (busyRef.current || heldRef.current || !confirm('Det finns ett osparat utkast. Lämna sidan och kasta utkastet?')) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener('beforeunload',unload); window.addEventListener('pageshow',guard.reset); window.addEventListener('scout:navigate',leave); document.addEventListener('click',click,true);
    return () => { window.removeEventListener('beforeunload',unload); window.removeEventListener('pageshow',guard.reset); window.removeEventListener('scout:navigate',leave); document.removeEventListener('click',click,true); };
  }, [dirty,pending,configDirty,intakePending,registry,operator?.id,room?.id,compositionId,dealer?.id,game,gameExplicit]);

  // Every map write runs here, one at a time. The outcome is returned for Spara och publicera, which needs to know.
  // This dealer's remembered context, or where it is used (never another dealer's environment).
  function dealerContextFor(id:string){
    return readDealerMapContext(id)??(data?{...dealerMapContext(data.catalog,data.project,id),gameExplicit:false,chosen:false}:null);
  }
  function applyDealerContext(id:string,value:ReturnType<typeof dealerContextFor>){
    contextDealer.current=id;
    // Nya Admin väljer aldrig spelbord i kartan: där dealern står vid ett spelbord väljs spelbordets scen i stället.
    const scene=plainScenes&&value?.roomId?data?.catalog.administration.rooms.find(row=>row.id===value.roomId)?.compositionId??'':value?.compositionId??'';
    setOperatorId(plainScenes?'':value?.operatorId??'');setRoomId(plainScenes?'':value?.roomId??'');setCompositionId(scene);
    setGame(value?.game??'blackjack');setGameExplicit(Boolean(value?.gameExplicit));setContextChosen(Boolean(value?.chosen));
  }
  async function work<T>(action:(signal:AbortSignal)=>Promise<T>, revalidateSession=false):Promise<Outcome<T>> {
    if (busyRef.current || heldRef.current || speechDraft.current || !authorized&&!revalidateSession) return {ok:false,status:0,error:'Vänta tills pågående åtgärd är klar.'};
    busyRef.current = true; setBusy(true); setError(''); setNotice('');
    const controller = new AbortController(); activeRequest.current = controller;
    try { return {ok:true,value:await action(controller.signal)}; }
    catch (cause) {
      const status=(cause as {statusCode?:number;status?:number})?.statusCode??(cause as {status?:number})?.status??0,code=(cause as {code?:unknown})?.code;
      const message=cause instanceof Error ? cause.message : 'Åtgärden misslyckades. Utkastet finns kvar.';
      if (!controller.signal.aborted) { if ([401,403].includes(status)) setAuthorized(false);if(status===409)setRevisionConflict(true); setError(message); }
      return {ok:false,status,error:message,...(typeof code==='string'?{code}:{})};
    }
    finally { busyRef.current = false; setBusy(false); }
  }
  // Speech applies its own form to the project; other panels must wait for that form.
  function edit(project:StudioProject, fromSpeech=false) { if(speechDraft.current&&!fromSpeech)return;setData(current => current && ({...current,project})); setError(''); setNotice(base&&projectKey(project)===savedKey?'Alla lokala ändringar är återställda.':'Ändringen finns i utkastet. Spara när du har granskat berörda spelbord.'); }
  const updateInventory=useCallback((inventory:VideoInventory)=>setData(current=>current&&({...current,inventory})),[]);
  // One registry row replaced by the server's newer copy (a measured speltid or fit), without reloading the inventory.
  const replaceVideo=useCallback((video:VideoEntry)=>setData(current=>current&&({...current,inventory:{...current.inventory,videos:current.inventory.videos.map(row=>row.id===video.id?video:row)}})),[]);
  async function link(slot:ClipSlot, id:string, asAlternative=false) {
    if (!data || !dealer) return;
    await work(async signal => {
      const video = clipsForSlot(data.inventory,dealer.id,slot).find(row => row.id === id);
      const durationMs = slot.eventId === 'idle.ready' && video ? await readIdleVideoDuration(video.previewUrl,{signal}) : undefined;
      const next=bindClip(data.project,data.inventory,dealer.id,slot,id,{variantId:variants[slot.id],durationMs,asAlternative});
      edit(next);
      if(asAlternative){
        const variantId=next.lines.find(row=>row.dealerId===dealer.id&&row.eventId===slot.eventId)!.variants.at(-1)!.id;
        setVariants(current=>({...current,[slot.id]:variantId}));
      }
    });
  }
  function stage(file:File,slot:ClipSlot) {
    if (busyRef.current || heldRef.current || speechDraft.current || !authorized) return;
    if(slot.planned){setError('Detta fack visar nästa steg. Uppladdnings- och spelkontraktet är ännu inte anslutet.');return;}
    if(slot.localOnly){
      if(!dealer||!/^image\/png$/.test(file.type)||!file.name.toLowerCase().endsWith('.png')||file.size<16||file.size>128*1024*1024){setError('Välj PNG, högst 128 MB, för lokal VILA-förhandsvisning.');return;}
      setLocalReference({dealerId:dealer.id,file});setNotice('VILA-bilden visas lokalt och sparas inte. Den försvinner när du byter kontext eller stänger sidan.');setError('');return;
    }
    // Blackjack slots share one intake path: the panel proposes, the person drags and approves.
    if (slot.game !== 'roulette') { queueIntake([{file}],slot); return; }
    if (pending && !confirm('Byt ut den valda, ännu inte uppladdade videon?')) return;
    setPending({file,slot}); setCompositing(slot.eventId==='roulette.reference'?'alpha':'green-screen'); setError('');
  }
  function queueIntake(entries:IntakeEntry[],slot?:ClipSlot) {
    if (busyRef.current || heldRef.current || speechDraft.current || !authorized || !dealer || game!=='blackjack') return;
    if (panel!=='intake' && !openPanel('intake')) return;
    setError('');
    intakeApi.current?.addFiles(entries,slot?.id??'');
  }
  async function upload() {
    if (!pending || !data || !dealer) return;
    const target = pending;
    await work(async signal => {
      const metadata = uploadMetadata(data.project,dealer.id,target.slot,target.file,compositing === 'green-screen'
        ? {mode:'green-screen',threshold:0.38,softness:0.12,despill:0.6} : {mode:compositing});
      const result = await client.upload(target.file,metadata,signal);
      setData(current => current && ({...current,inventory:result.inventory}));
      setSelected(current => ({...current,[target.slot.id]:result.video.id})); setPending(null);
      let notice=target.slot.intakeOnly?'Roulettefilen är registrerad i rätt fack och vald för förhandsvisning. Spelkoppling och publicering återstår.':'Filen är registrerad och vald för förhandsvisning. Koppla den uttryckligen till utkastet.';
      setNotice(notice);
      // Klippassning: the engine measures the new clip against the dealer's base loop right away. A failed or
      // deviating measurement is a warning on the card, never a stop; Mät om passning repeats it.
      if (fitMeasurable(result.video)) {
        const {baseId}=dealerBase(data.project,result.inventory,dealer.id);
        try {
          const fit=await measureClipFit(result.video,{signal,baseId,onTiming:replaceVideo}),measuredInventory=fit.inventory;
          if(measuredInventory)setData(current=>current&&({...current,inventory:measuredInventory}));
          notice+=fit.description.state==='ok'?' Passningen är uppmätt.':' '+(fit.description.warning??fit.description.summary);
        } catch(cause) { if(signal.aborted)throw cause; notice+=' Passningen kunde inte mätas: '+((cause as Error).message??'okänt fel')+' Mät om i kortet.'; }
        setNotice(notice);
      }
    });
  }
  // Lobbymedia: the lobby still and loop are derived from the SAVED base loop and bound with CAS on the saved revision,
  // so the saved project is the reference and a dirty draft waits. Missing or stale media are created once per dealer
  // and base loop without being asked; the card's button repeats it. Nothing here approves a picture.
  const [lobbyMediaError,setLobbyMediaError]=useState('');
  const lobbyAttempts=useRef(new Set<string>());
  const lobbyMedia=base&&data&&dealer&&game==='blackjack'?describeLobbyMedia(base,data.inventory,dealer.id):null;
  // `saved` is the saved project the media are bound to (CAS on its revision); Spara och publicera passes the
  // project its own save just returned, before React has the new base.
  async function makeLobbyMedia(saved:StudioProject|null=base,media=lobbyMedia):Promise<Outcome<{project:StudioProject;warnings:unknown[]}>> {
    if (!saved||!dealer||!media?.base||(saved===base&&dirty)) return {ok:false,status:0,error:'Lobbymedia skapas ur det sparade utkastet.'};
    const source=media.base;
    return work(async signal => {
      try {
        const result=await createLobbyMedia(saved,source,{signal});
        setData(current=>current&&({...current,project:result.project}));setBase(structuredClone(result.project));setLobbyMediaError('');
        setNotice('Lobbybild och lobbyloop är skapade ur grundloopen. '+(publishable?'Spara och publicera så lobbyn visar dem.':'Publicera spelborden så lobbyn visar dem.')+(result.warnings.length?' Bildutsnittet fick ett reservläge; granska lobbybilden.':''));
        return {project:result.project,warnings:result.warnings};
      } catch (cause) { if(!signal.aborted)setLobbyMediaError(cause instanceof Error?cause.message:'Lobbymedia kunde inte skapas.'); throw cause; }
    });
  }
  useEffect(()=>{
    if(!lobbyMedia||!lobbyMedia.base||!['missing','stale'].includes(lobbyMedia.status)||dirty||locked||loading||!authorized||!active||!dealer)return;
    const key=`${dealer.id}:${lobbyMedia.base.sha256}`;
    if(lobbyAttempts.current.has(key))return;
    lobbyAttempts.current.add(key);
    void makeLobbyMedia();
  },[lobbyMedia?.status,lobbyMedia?.base?.sha256,dealer?.id,dirty,locked,loading,authorized,active]);
  async function save():Promise<Outcome<StudioProject>> {
    if (!data || !dirty || conflictPaths.length) return {ok:false,status:0,error:conflictPaths.length?'Välj först vad som gäller för de samtidiga ändringarna.':'Inget osparat att spara.'};
    return work(async signal => {
      const saved = await client.save(data.project,signal);
      setData(current => current && ({...current,project:saved})); setBase(structuredClone(saved));
      setRevisionConflict(false);
      setNotice(publishable?'Utkastet är sparat. Spelborden får ändringen när du väljer Spara och publicera.':'Utkastet är sparat. Spelborden får ändringen först när de publiceras.');
      return saved;
    });
  }
  // The saved project read again: the draft is rebased onto it and both become the map's state.
  function absorbRemote(remote:Workspace) {
    const result=rebaseProjectDraft(base!,data!.project,remote.project);const project=validateProject(result.project);
    setData({...remote,project});setBase(structuredClone(remote.project));setConflictPaths(result.conflicts);setRevisionConflict(false);setAuthorized(true);
    return {project,conflicts:result.conflicts};
  }
  async function compareRevision() {
    if(!data||!base)return;
    await work(async signal=>{absorbRemote(await client.load(signal));setNotice('Senast sparade är jämfört; dina ändringar i utkastet är kvar.');},true);
  }
  // Röst och persona save straight into the project. After a revision conflict there they re-read the saved project
  // here, with the clip-map draft rebased and their own open form kept, instead of asking for a reload that would
  // only be reachable through Kasta ändringar. The child reports busy (locks the map) while it saves, so this runs
  // outside work(); a draft left in conflict by the rebase answers null, and the child shows the conflict instead.
  async function refreshProject():Promise<StudioProject|null> {
    if(!data||!base||heldRef.current)return null;
    const controller=new AbortController();refreshRequest.current?.abort();refreshRequest.current=controller;
    try{const remote=await client.load(controller.signal);if(controller.signal.aborted)return null;const {project,conflicts}=absorbRemote(remote);return conflicts.length?null:project;}
    catch(cause){
      const status=(cause as {statusCode?:number;status?:number})?.statusCode??(cause as {status?:number})?.status??0;
      if(!controller.signal.aborted&&[401,403].includes(status))setAuthorized(false);
      return null;
    }
    finally{if(refreshRequest.current===controller)refreshRequest.current=null;}
  }
  // Spara och publicera, step 1 and 2 (lib/dealer-release.mjs): one PUT when the draft is unsaved, then the lobby
  // media the saved base loop needs, waited out here so the tables' comparison reads the project they are bound to.
  async function saveForPublish({onStep=()=>{}}:{signal?:AbortSignal;onStep?:(step:DealerReleaseStep)=>void}={}):Promise<DealerDraftSaved> {
    if (!data||!base||!dealer) return {ok:false,status:0,error:'Klippkartan är inte inläst.'};
    let saved=base,wasSaved=false;
    if (dirty) {
      onStep({step:'save',state:'running',text:'Sparar utkastet…'});
      const result=await save();
      if (!result.ok) { onStep({step:'save',state:'failed',text:result.error}); return result; }
      saved=result.value;wasSaved=true;
      onStep({step:'save',state:'done',text:'Utkastet är sparat.'});
    } else onStep({step:'save',state:'done',text:'Utkastet var redan sparat.'});
    const media=game==='blackjack'?describeLobbyMedia(saved,data.inventory,dealer.id):null;
    if (!media?.base||media.status==='unavailable') return {ok:true,saved:wasSaved,revision:saved.revision,lobby:{state:'none',text:''}};
    if (!['missing','stale'].includes(media.status)) return {ok:true,saved:wasSaved,revision:saved.revision,lobby:{state:'current',text:'Lobbybilden är aktuell.'}};
    // The automatic attempt for this base loop is this one; the effect below does not start a second.
    lobbyAttempts.current.add(`${dealer.id}:${media.base.sha256}`);
    onStep({step:'lobby',state:'running',text:'Skapar lobbybild ur grundloopen… (upp till cirka 2 minuter)'});
    const lobby=await makeLobbyMedia(saved,media);
    if (!lobby.ok) { onStep({step:'lobby',state:'warning',text:'Lobbybilden kunde inte skapas: '+lobby.error+' Publiceringen fortsätter; lobbyn visar dealerns namn.'});
      return {ok:true,saved:wasSaved,revision:saved.revision,lobby:{state:'failed',text:lobby.error}}; }
    onStep({step:'lobby',state:'done',text:'Lobbybilden är skapad.'});
    return {ok:true,saved:wasSaved,revision:lobby.value.project.revision,lobby:{state:'created',text:'Lobbybilden är skapad.'}};
  }
  const draftCalls=useRef({saveForPublish,compareRevision});
  draftCalls.current={saveForPublish,compareRevision};
  const hold=useCallback((value:boolean)=>{heldRef.current=value;setHeld(value);},[]);
  // Why Spara och publicera waits: the same things that stop Spara utkast or leaving the page, each in words.
  const blockedBy=!data||!dealer?(loading?'Läser registret…':'Klippkartan är inte inläst.')
    :!authorized?'Logga in igen för att spara och publicera.'
    :revisionConflict?'Registret har ändrats. Jämför med senast sparade först.'
    :held?''
    :busy||childBusy||loading?'Vänta tills pågående åtgärd är klar.'
    :speechDirty?'Spara eller avbryt formuläret under Röst och persona först.'
    :startDirty?'Spara eller kasta filmformulärets ändringar först.'
    :pending?'Ladda upp eller avbryt det valda videoklippet först.'
    :intakePending>0?'Spara eller töm listan Lägg till klipp först.'
    :conflictPaths.length?'Välj först vad som gäller för de samtidiga ändringarna.'
    :'';
  // Published as soon as the map has a dealer route, so a failed first read is said in words instead of a wait.
  const controlDealer=dealer?.id??dealerRoute?.dealerId??'';
  useEffect(()=>{
    if(!onDraftControl)return;
    onDraftControl(controlDealer?{dealerId:controlDealer,dirty,unsaved:dirty||configDirty||Boolean(pending)||intakePending>0,revision:base?.revision??'',blockedBy,
      saveForPublish:input=>draftCalls.current.saveForPublish(input),hold,compareRevision:()=>draftCalls.current.compareRevision()}:null);
  },[onDraftControl,controlDealer,dirty,configDirty,pending,intakePending,base?.revision,blockedBy,hold]);
  useEffect(()=>()=>{heldRef.current=false;onDraftControl?.(null);},[onDraftControl]);
  useEffect(()=>()=>intakeDrop.current?.abort(),[active,dealer?.id,game,operator?.id,room?.id,compositionId]);
  function changeContext(action:()=>void) {
    if (busyRef.current || heldRef.current) return false;
    if (configDirty && !confirm('Det finns formulärändringar som ännu inte har lagts i utkastet. Kasta dem och byt kontext?')) return false;
    if (pending && !confirm('Kasta videovalet som ännu inte har laddats upp och byt kontext?')) return false;
    if (intakePending>0 && !confirm('Listan med klipp att lägga till är inte sparad. Byt kontext ändå? Vid byte av dealer töms listan.')) return false;
    intakeDrop.current?.abort();
    setPending(null);setIntakeDrag(null);setLocalReference(null); setSelected({}); setVariants({}); setPanel(current=>routePanel(current));setSettingsSlot(null);setActiveGroupId('');setPositions({}); action();
    if (dirty) setNotice('Det gemensamma projektutkastet är kvar, även för tidigare vald dealer och scen.');
    return true;
  }
  function openPanel(next:typeof panel,syncUrl=true) {
    if(busyRef.current||heldRef.current)return false;
    if(startDirty&&!confirm('Kasta filmformulärets osparade ändringar?'))return false;
    setStartDirty(false);setPanelEpoch(value=>value+1);setPanel(next);
    if(syncUrl){const query=new URLSearchParams(location.search),resource=routePanel(next);
      query.delete('panel');query.delete('tool');
      // The dealer nav's tab follows the panel: Röst och tal, Inställningar or Klippkarta (with ?panel=intake).
      query.set('flik',resource==='room'?'tal':resource==='dealer'?'installningar':'klipp');
      if(resource==='intake')query.set('panel','intake');
      replaceContext(route.base+(query.size?'?'+query:'')+location.hash);
    }
    return true;
  }
  // The environment editor under Miljöer gets the map's company and table, so Publicera sparad placering for that
  // company is one click away, as the retired layers panel was.
  const scenesHref=environmentHref(lane?.id,{...(operator?{operator:operator.id}:{}),...(room?{table:room.id}:{}),...(game==='roulette'?{game}:{})});
  const dealerHref=(flik:string,extra:Record<string,string>={})=>dealer?`${dealerRoute?.dealerId===dealer.id?dealerRoute.base:`/admin/dealers/${encodeURIComponent(dealer.id)}`}?`+new URLSearchParams({flik,...extra}):'/admin/dealers';
  function togglePanel(next:typeof panel) {openPanel(panel===next?null:next);}
  const resourceEditor=Boolean(resourcePanel(panel));
  // Under the dealer nav, Röst och tal and Inställningar are tabs: the tab row names them and leads away,
  // so their panel is part of the page without a second title and Stäng.
  const tabPanel=Boolean(dealerRoute)&&(panel==='room'||panel==='dealer');
  const PanelTitle='h2';
  const clipPanel = panel!==null && ['clip','policy','roulette-start','roulette-media'].includes(panel);
  const cardGroups = groupSlots(slots);
  const measuredCards = cardGroups.map(group=>({id:group.id,height:flowNodes.find(node=>node.id===group.id)?.measured?.height}));
  // ReactFlow measures expanded libraries too. Depend on sizes, not node/position object identity.
  const cardHeightKey = JSON.stringify(measuredCards);
  const cardPositions = layoutClipCards(measuredCards,canvasWidth,positions,game==='roulette'?440:355);
  const filmedProfile=data&&dealer?filmedProfileFor(dealer.id,{project:data.project}):null;
  // The dealer's base loop: its own fit is the frame every other klippassning is expressed in.
  const fitBase=data&&dealer&&game==='blackjack'?dealerBase(data.project,data.inventory,dealer.id):{baseId:null,baseFit:null};
  const nodes:CardNode[] = cardGroups.map(group => {
    const slot = group.slots.find(slot=>slot.id===cardSlots[group.id]) ?? group.slots[0];
    const line = data!.project.lines.find(row => row.dealerId === dealer!.id && row.eventId === slot.eventId);
    const variantId = variants[slot.id] ?? line?.baselineVariantId ?? '';
    const clips = clipsForSlot(data!.inventory,dealer!.id,slot);
    const boundId = currentClipId(data!.project,dealer!.id,slot,variantId,data!.inventory);
    const selectedId = selected[slot.id] ?? (clips.some(row => row.id === boundId) ? boundId : slot.intakeOnly?clips[0]?.id??'':'');
    const usage=studioClipUsage(data!.project,data!.inventory,dealer!.id,slot,selectedId,variantId);
    const library=clipLibraryForSlot(data!.project,data!.inventory,dealer!.id,slot);
    const usageChanged=Boolean(base&&(boundId!==currentClipId(base,dealer!.id,slot,variantId,data!.inventory)||JSON.stringify(usage)!==JSON.stringify(studioClipUsage(base,data!.inventory,dealer!.id,slot,selectedId,variantId))));
    return {id:group.id,type:'registeredClip',position:cardPositions[group.id],
      data:{group,slot,clips,library,filmedProfile,boundId,usage,usageChanged,active:clipPanel&&activeGroupId===group.id,
        fit:game==='blackjack'&&selectedId?describeFit(clips.find(row=>row.id===selectedId),{baseId:fitBase.baseId}):undefined,
        ...(slot.eventId==='idle.ready'&&lobbyMedia?{lobbyMedia:{status:lobbyMedia.status,summary:lobbyMedia.summary+(dirty&&lobbyMedia.canCreate?' Spara utkastet innan lobbymedia skapas.':''),action:lobbyMedia.action,canCreate:lobbyMedia.canCreate&&!dirty,error:lobbyMediaError||undefined,onCreate:()=>{void makeLobbyMedia();}}}:{}),onOpen:()=>{if(openPanel('clip')){setActiveGroupId(group.id);setSettingsSlot(null);}},boundIds:configuredClipIds(data!.project,dealer!.id,slot,variantId,data!.inventory),selectedId,localPreviewUrl:slot.localOnly&&localReference?.dealerId===dealer?.id?referenceUrl:undefined,busy:mutationBlocked,variantId,variants:clipVariantChoices(data!.project,data!.inventory,dealer!.id,slot),
        onSlot:id=>{if(!openPanel('clip'))return;setActiveGroupId(group.id);setCardSlots(current=>({...current,[group.id]:id}));setSettingsSlot(null);},onSettings:()=>{if(!openPanel(slot.eventId==='roulette.wheel-start'?'roulette-start':slot.game==='roulette'?'roulette-media':slot.sourceType==='speak'?'room':'policy'))return;setActiveGroupId(group.id);setSettingsSlot(slot);setStartVideoId(selectedId||boundId);setStartVariantId(variantId);},
        onSelect:id=>{if(!openPanel('clip'))return;setSelected(current=>({...current,[slot.id]:id}));},onVariant:id=>{if(!openPanel('clip'))return;setVariants(current=>({...current,[slot.id]:id}));setSelected(current=>({...current,[slot.id]:currentClipId(data!.project,dealer!.id,slot,id,data!.inventory)}));},
         onBind:asAlternative=>{void link(slot,selectedId,asAlternative);},onBindNative:()=>{void work(async()=>{if(data&&dealer)edit(bindNativeFilmedBank(data.project,data.inventory,dealer.id));});},onUnbind:()=>{void work(async()=>{edit(validateProject(unbindRouletteClip(data!.project,dealer!.id,slot,selectedId)));});},onFile:file=>stage(file,slot),
        ...(slot.game!=='roulette'&&!slot.planned&&!slot.localOnly?{onFiles:(files:File[])=>queueIntake(files.map(file=>({file})),slot)}:{}),
        intakeDrag:intakeDrag&&slot.game!=='roulette'?{rowId:intakeDrag,check:(slotId:string)=>intakeApi.current?.dropCheck(intakeDrag,slotId)??{accepted:false,reason:'Intaget är inte öppet.'}}:null,
        onIntakeDrop:(rowId:string,slotId:string)=>{if(speechDraft.current)return;intakeApi.current?.place(rowId,slotId);setIntakeDrag(null);setCardSlots(current=>({...current,[group.id]:slotId}));}}};
  });
  const dealerHasClips=Boolean(data&&dealer&&slots.some(slot=>clipsForSlot(data.inventory,dealer.id,slot).length));
  const editableCompositions=data?.project.lanes?.filter(row=>row.layers.dealer.allowed.includes(dealer?.id??'')||row.id===lane?.id)??[];
  const activeCard = nodes.find(node=>node.id===activeGroupId)?.data;
  const impacts = registry?.rooms.filter(row => row.dealerIds.includes(dealer?.id ?? '') || row.compositionId === lane?.id) ?? [];
  const changedRooms = data&&base ? affectedRooms(base,data.project,registry?.rooms??[]) : [];
  useEffect(()=>{setFlowNodes(current=>nodes.map(node=>({...current.find(row=>row.id===node.id),...node})));},[data,base,dealer?.id,game,cardSlots,selected,variants,locked,loading,authorized,positions,canvasWidth,cardHeightKey,referenceUrl,localReference,startDirty,speechDirty,activeGroupId,clipPanel,intakeDrag,panel,lobbyMediaError]);
  return <section ref={workspaceRef} onPlayCapture={event=>{
    const media=event.target;
    if(!(media instanceof HTMLMediaElement))return;
    if(!active||document.hidden||media.closest('[hidden]')){media.pause();return;}
    if(playingPreview.current!==media)playingPreview.current?.pause();
    workspaceRef.current?.querySelectorAll<HTMLMediaElement>('video,audio').forEach(other=>{if(other!==media)other.pause();});
    playingPreview.current=media;
  }} className="studio-clip-workspace flex min-h-0 flex-1 flex-col" aria-label="Klippkarta för vald dealer">
    <header className="studio-workspace-header">
      <div className="studio-workspace-toolbar"><p hidden={Boolean(dealerRoute)}>Klippkarta <span>Ordna standardklipp och varianter för varje spelsituation.</span></p>
        {/* Spara utkast saves without publishing; with a publishable table it is the secondary path beside the page's
            Spara och publicera (dealer-release.tsx), otherwise the view's one primary (R1, R3). */}
        <div className="studio-save-actions"><span className={cn('font-medium',dirty||configDirty?'text-sg-warn':'text-sg-muted')}>{loading?'Läser…':configDirty?'Osparat formulär':dirty?'Osparat utkast':data?'Projektutkast sparat':'Ej inläst'}</span><button type="button" className={control(publishable?'secondary':'primary','studio-save')} disabled={locked||loading||!authorized||!dirty||Boolean(pending)||configDirty||conflictPaths.length>0} onClick={()=>void save()}>Spara utkast</button><button type="button" className={control('ghost',dirty||pending||configDirty?undefined:'w-10 px-0')} aria-label={dirty||pending||configDirty?'Kasta ändringar':'Läs om registret'} disabled={locked||loading} onClick={()=>{if((dirty||pending||configDirty)&&!confirm('Kasta dina osparade ändringar och hämta senast sparade utkast?'))return;setPending(null);setPanel(null);setSpeechDealer('');setStartDirty(false);reportSpeechDirty(false);void load();}}>{dirty||pending||configDirty?'Kasta ändringar':<RotateCcw aria-hidden="true"/>}</button></div></div>
      {registry&&<>
        <div className="studio-context-row studio-primary-context">
          {dealerRoute?(dealer?<p className="studio-field">Klippkarta för<strong>{dealer.label}</strong></p>:null):<p className="studio-field">Dealer<strong>{dealer?.label??dealerId}</strong></p>}
          <label className="studio-field">Spel<select value={game} disabled={locked||loading} onChange={event=>changeContext(()=>{setContextChosen(true);setGame(event.target.value as 'blackjack'|'roulette');setGameExplicit(true);setRoomId('');setCompositionId('');})}><option value="blackjack">Blackjack</option><option value="roulette">Roulette</option></select></label>
          {panel!=='room'&&panel!=='dealer'&&<label className="studio-field">Scen<select aria-label="Scen" value={lane?.id??''} disabled={locked||loading||!dealer||!editableCompositions.length} title={editableCompositions.length?'Scenen med bakgrund, dealer och bord':'Ingen scen har vald dealer ännu'} onChange={event=>changeContext(()=>{setContextChosen(true);setCompositionId(event.target.value);})}><option value="">{room?'Spelbordets scen':editableCompositions.length?'Välj scen…':'Ingen scen än'}</option>{editableCompositions.map(row=><option key={row.id} value={row.id}>{row.label}</option>)}</select></label>}
          {/* Provspela lives in the dealer nav's Förhandsvisning; the environment (layers, placement, publication of the saved placement) is edited under Miljöer. */}
          {panel!=='room'&&panel!=='dealer'&&(plainScenes?<a className={control()} href={lane?plainScenes.scene(lane.id):plainScenes.list}><Layers aria-hidden="true"/>{lane?'Öppna scenen':'Till Scener'}</a>
            :<Link className={control()} href={scenesHref} title={lane?'Redigera den valda miljön: lager och placering':'Välj eller skapa en miljö för bakgrund, dealer och bordsgrafik'}><Layers aria-hidden="true"/>{lane?'Lager och placering':'Till Miljöer'}</Link>)}
          {!dealerRoute&&panel!=='room'&&panel!=='dealer'&&<button type="button" className={control('secondary','studio-intake-open')} disabled={!dealer||locked||game!=='blackjack'} aria-pressed={panel==='intake'} title={game==='blackjack'?'Dra in filer eller en mapp och få förslag på fack':'Roulettefilmer laddas upp via respektive kort'} onClick={()=>togglePanel('intake')}><Upload aria-hidden="true"/>Lägg till klipp</button>}
        </div>
        <details className="studio-room-context" hidden={Boolean(plainScenes)}><summary>Spelbord och publicering <span>{room?room.name:'Inget spelbord valt'}</span></summary>
          <div className="studio-context-row">
            <label className="studio-field">Bolag<select value={operator?.id??''} disabled={locked||loading} onChange={event=>changeContext(()=>{setContextChosen(true);setOperatorId(event.target.value);setRoomId('');setCompositionId('');})}><option value="">Inget bolag valt</option>{registry.operators.filter(isActiveOperator).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
            <label className="studio-field">Spelbord<select value={room?.id??''} disabled={locked||loading||!rooms.length} onChange={event=>changeContext(()=>{setContextChosen(true);setRoomId(event.target.value);setCompositionId('');setGameExplicit(false);})}><option value="">Inget spelbord valt</option>{rooms.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
            {room&&<Link className={control()} href={'/admin/rooms/'+encodeURIComponent(room.id)}>Öppna spelbordet</Link>}
          </div>
          {data&&<p className="studio-publication-note">Kartan visar projektutkastet. {publishable?'Spara och publicera överst på sidan publicerar alla öppna spelbord som använder dealern; valet här ändrar inte det.':room?.published?'Spelbordets publicerade version jämförs inte med utkastet här.':'Inget publicerat spelbord är valt.'} {room&&<Link href={'/admin/rooms/'+encodeURIComponent(room.id)+'?flik=historik'}>Granska publiceringen i spelbordet</Link>}</p>}
        </details>
      </>}
      {error&&<p role="alert" className="studio-error">{error} {!data&&<button type="button" className={control()} onClick={()=>{void load();}}>Försök igen</button>} {revisionConflict&&<button type="button" className={control()} disabled={locked||!authorized} onClick={()=>{void compareRevision();}}>Jämför med senast sparade</button>} {data&&!authorized&&<><a href={'/admin/login?returnTo='+encodeURIComponent(location.pathname+location.search)} target="_blank" rel="noopener">Logga in i ny flik</a><button type="button" className={control()} disabled={locked} onClick={()=>{void compareRevision();}}>Återanslut och behåll utkast</button></>}</p>}
      {conflictPaths.length>0&&<div className="studio-error" role="alert"><p>Samtidiga ändringar: {conflictPaths.join(', ')}. Ditt utkast är kvar; sparande är spärrat tills du väljer.</p><button type="button" className={control()} disabled={held} onClick={()=>setConflictPaths([])}>Behåll mitt utkast för dessa fält</button></div>}
      {data&&!dealer&&<p role="alert" className="studio-error">{dealerRoute?`Dealern ${dealerRoute.dealerId} finns inte bland de aktiva dealers.`:'Det finns ingen aktiv dealer i biblioteket.'} <Link href="/admin/dealers">Till Dealers</Link></p>}
      {data&&dealer&&game==='blackjack'&&!loading&&!dealerHasClips&&<p role="note" className="studio-intake-empty">{dealer.label} har inga klipp ännu. Dra in filer eller en hel mapp på kartan, eller välj <button type="button" className={control()} disabled={locked} onClick={()=>togglePanel('intake')}><Upload aria-hidden="true"/>Lägg till klipp</button>. Du får förslag på fack och godkänner innan något sparas.</p>}
      {dealer&&room&&contextChosen&&!lane?.layers.dealer.allowed.includes(dealer.id)&&<p role="note">Du redigerar {dealer.label}s klippbank. Dealern är ännu inte tillåten i det valda spelbordets scen. Lägg till dealern i scenen under {plainScenes?<a href={plainScenes.list}>Scener</a>:<Link href={scenesHref}>Miljöer</Link>} när materialet är klart.</p>}
      {room?.materialWarning&&<p role="note">Fryst spelåtkomst behålls. Materialet har en annan katalogtagg; granska spelbordets bordsgrafik och spel före nästa publicering.</p>}
    </header>
    {/* The page's one <h1> is the dealer's name (dealer-hub.tsx); the map is a section under it. */}
    <div className="studio-canvas-toolbar" hidden={resourceEditor}><div><h2>Klippkarta <span>{cardGroups.length} kort · {slots.length} fack</span></h2><p>Dra i bakgrunden för att panorera. Korten kan flyttas.</p></div><div className="studio-map-controls" role="group" aria-label="Kartans visning">
      <button type="button" className={control('secondary','w-10 px-0')} aria-label="Zooma ut" onClick={()=>void zoomOut({duration:180})}>−</button>
      <button type="button" className={control('secondary','px-3 tabular-nums')} aria-label="Visa kartan i 100 procent" onClick={()=>void setViewport({x:24,y:24,zoom:1},{duration:180})}>{Math.round(zoom*100)} %</button>
      <button type="button" className={control('secondary','w-10 px-0')} aria-label="Zooma in" onClick={()=>void zoomIn({duration:180})}>+</button>
      <button type="button" className={control()} onClick={()=>void fitView({padding:.15,maxZoom:1,duration:250})}>Visa alla kort</button>
      <button type="button" className={control()} onClick={()=>{setPositions({});void setViewport({x:24,y:24,zoom:1},{duration:250});}}><RotateCcw aria-hidden="true"/>Återställ kartan</button>
    </div></div>
    {notice&&notice!==LOADED&&<p role="status" className="studio-notice">{notice}</p>}
    {speechDirty&&panel!=='room'&&<div className="studio-draft-reminder" role="status"><p>Talformuläret har osparade ändringar. De finns kvar i Röst och persona.</p><button type="button" className={control()} disabled={locked} onClick={()=>openPanel('room')}>Fortsätt med osparat tal</button></div>}
    {game==='roulette'&&!resourceEditor&&<div className="flex flex-wrap items-center gap-3 border-b border-sg-line px-6 py-3 text-xs text-sg-text-soft" aria-label="Roulettens förlopp">
      {localVilaUrl?<img className="h-20 w-24 object-contain" src={localVilaUrl} alt="Lokal VILA-referens, inte sparad"/>:rouletteReference&&(rouletteReference.classification?.mediaType==='image'?<img className="h-20 w-24 object-contain" src={rouletteReference.previewUrl} alt="Roulettens VILA-referens"/>:<video className="h-20 w-24 object-contain" src={rouletteReference.previewUrl} muted playsInline preload="auto" aria-label="Första tillgängliga roulette-idle som viloreserv"/>)}
      <p>Vila → insatser → kulsläpp och animerat hjul → resultat → vila.<br/>Bakgrund, dealer och bordsgrafik är separata bild- eller videolager. Filvalen här gäller bara roulette. {localVilaUrl?'Lokal VILA-bild visas, inte sparad.':rouletteReference?rouletteReference.classification?.mediaType==='image'?'VILA-bild finns.':'VILA-bild saknas; första tillgängliga roulette-idle visas som reserv.':'VILA och roulette-idle saknas.'} Koppla grundloop och glasögonvarianter uttryckligen, spara utkastet och publicera spelbordet. Registrering är ingen visuell acceptans.</p>
      <Link className={control()} href={scenesHref}>Bakgrund och bordsgrafik · bild/video</Link>
    </div>}
    {dirty&&<details className="studio-publication-note"><summary>Berörda spelbord · {changedRooms.length}</summary><p>{publishable?'Spara utkast ändrar bara utkastet. Spara och publicera sparar det och publicerar de öppna spelbord som använder dealern.':'Spara utkast ändrar bara utkastet. Spelborden får ändringen när de publiceras.'}</p><ul>{changedRooms.length?changedRooms.map(row=><li key={row.id}>{registry?.operators.find(op=>op.id===row.operatorId)?.name} · {row.name} · {row.game}{row.published?' · publicerad':''}</li>):<li>Inga registrerade spelbord använder det ändrade materialet.</li>}</ul></details>}
    <div className={'studio-map-stage'+(panel==='room'||panel==='dealer'?' is-resource-editor':'')}>
    {data&&dealer&&<aside id="studio-clip-inspector" hidden={!panel} className={`studio-drawer ${panel==='intake'?'is-intake':''}`} aria-label={tabPanel?(panel==='room'?'Röst och persona':'Inställningar'):'Klipp och inställningar'}>{!tabPanel&&<header><PanelTitle ref={panelHeading} tabIndex={-1}>{panel==='intake'?'Lägg till klipp':panel==='room'?'Röst och persona':panel==='dealer'?'Inställningar':panel==='policy'&&settingsSlot?'Körregel · '+slotCaption(settingsSlot):clipPanel&&activeCard?activeCard.group.subtitle:settingsSlot?slotCaption(settingsSlot):'Klippinställningar'}</PanelTitle><button type="button" className={control()} disabled={locked} onClick={()=>{if(openPanel(null))document.getElementById(`studio-card-open-${activeGroupId}`)?.focus();}}>Stäng</button></header>}
      {(clipPanel||panel==='intake')&&<nav className="studio-inspector-nav" aria-label="Klippets panel"><button type="button" className={control('ghost')} disabled={locked||!activeCard} aria-current={clipPanel&&panel!=='policy'?'page':undefined} onClick={()=>openPanel('clip')}>Klipp</button>{activeCard&&ruleEditable(activeCard.slot)&&<button type="button" className={control('ghost')} disabled={locked} aria-current={panel==='policy'?'page':undefined} onClick={()=>activeCard.onSettings?.()}>Körregel</button>}{game==='blackjack'&&<button type="button" className={control('ghost')} disabled={locked} aria-current={panel==='intake'?'page':undefined} onClick={()=>openPanel('intake')}>Lägg till klipp{intakePending?` · ${intakePending}`:''}</button>}</nav>}
      <div hidden={panel!=='intake'}>
        {dealerRoute&&<div className="mb-3.5 grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-2.5" aria-label="Sätt att lägga till klipp">
          <span className="grid gap-1 rounded-xl border border-sg-text bg-sg-surface p-3 shadow-[0_0_0_2px_var(--sg-lime)]" aria-pressed="true"><span className="text-[13px] font-semibold">Ladda upp filer</span><span className="text-xs text-sg-muted">Video placeras per fack med förslag från filnamnet</span></span>
          <Link className="grid gap-1 rounded-xl border border-sg-border bg-sg-surface p-3 text-sg-text no-underline hover:bg-sg-surface-2" href={dealerHref('klipp',{tool:'import'})}><span className="text-[13px] font-semibold">Importera mapp</span><span className="text-xs text-sg-muted">Hela givbanken på en gång med importassistenten</span></Link>
        </div>}
        {game==='blackjack'&&<div className="mb-3.5" aria-label="Klippassning för dealern"><DealerFitAction inventory={data.inventory} project={data.project} dealerId={dealer.id} disabled={mutationBlocked} onDone={result=>{if(result.inventory)updateInventory(result.inventory);else for(const video of [...result.timed,...result.measured.map(row=>row.video)])replaceVideo(video);if(result.inventory)for(const video of result.timed.filter(row=>!result.inventory!.videos.some(item=>item.id===row.id&&item.revision===row.revision)))replaceVideo(video);setNotice(`${result.measured.length} passningar uppmätta. Publicera spelbordet igen för att använda dem.`);}}/></div>}
        {game==='blackjack'?<ClipIntakePanel key={dealer.id} ref={intakeApi} dealer={{id:dealer.id,label:dealer.label}} groups={cardGroups} contextKey={JSON.stringify([operator?.id,room?.id,compositionId,game])} active={active&&panel==='intake'} blocked={busy||loading||!authorized||speechDirty} baseId={fitBase.baseId}
        hasStandard={slotId=>{const slot=slots.find(row=>row.id===slotId);return Boolean(slot&&currentClipId(data.project,dealer.id,slot,undefined,data.inventory));}}
        onBusyChange={childOperation} onPendingChange={setIntakePending} onInventory={updateInventory} onDragChange={setIntakeDrag}
        onBind={(slotId,videoId,asAlternative)=>{const slot=slots.find(row=>row.id===slotId);if(slot){setSelected(current=>({...current,[slot.id]:videoId}));void link(slot,videoId,asAlternative);}}}
        onOpenSlot={slotId=>{const group=cardGroups.find(row=>row.slots.some(slot=>slot.id===slotId));if(!group||!openPanel('clip'))return;setActiveGroupId(group.id);setCardSlots(current=>({...current,[group.id]:slotId}));setSettingsSlot(null);}}
        onChooseDealer={()=>dealerSelect.current?.focus()}/>
        :<p className="studio-intake-intro">Roulettefilmer laddas upp direkt via respektive kort. Intaget med förslag på fack gäller Blackjack.</p>}</div>
      {clipPanel&&panel!=='policy'&&activeCard&&<ConnectedClipDetails key={dealer.id+'/'+activeCard.slot.id} data={game==='blackjack'&&activeCard.clips.some(row=>row.id===activeCard.selectedId)?{...activeCard,
        // Ta bort removes the selected clip after the server's check (Q7). A dirty
        // draft blocks it so draft references are never judged against stale data.
        // Mät speltid writes only the server's timing receipt and a new media revision; the draft is untouched.
        actions:<><ClipTimingAction key={'timing:'+activeCard.selectedId} video={data.inventory.videos.find(row=>row.id===activeCard.selectedId)} disabled={mutationBlocked} onBusyChange={childOperation}
          onMeasured={video=>{setData(current=>current&&({...current,inventory:{...current.inventory,videos:current.inventory.videos.map(row=>row.id===video.id?video:row)}}));setNotice('Speltiden är uppmätt. Publicera spelbordet igen för att använda mätningen.');}}/>
          {/* Klippassning: the engine measures against the base loop and Admin saves the fit with CAS; the draft is untouched. */}
          <ClipFitAction key={'fit:'+activeCard.selectedId} video={data.inventory.videos.find(row=>row.id===activeCard.selectedId)} baseId={fitBase.baseId} disabled={mutationBlocked} onBusyChange={childOperation}
          onTimed={replaceVideo}
          onMeasured={result=>{if(result.inventory)updateInventory(result.inventory);else replaceVideo(result.video);setNotice(result.description.state==='ok'?'Passningen är uppmätt. Publicera spelbordet igen för att använda den.':(result.description.warning??result.description.summary)+' Publicera spelbordet igen för att använda passningen.');}}/>
          <ClipDeleteAction key={activeCard.selectedId} inventory={data.inventory} catalog={data.catalog} dealerId={dealer.id} videoId={activeCard.selectedId}
          disabled={locked||loading||!authorized||dirty||configDirty||Boolean(pending)} onBusyChange={childOperation}
          onDone={result=>{if(result.kind==='deleted'){setNotice(result.notice);setMaterialReload(true);}}}/></>}:activeCard} settingsOpen={panel!=='clip'} active={active&&!pending}/>}
      {panel==='policy'&&activeCard&&settingsSlot&&<div className="studio-rule-context"><ClipThumb url={activeCard.clips.find(row=>row.id===activeCard.selectedId)?.previewUrl}/><div><span className="studio-card-eyebrow">Valt klipp</span><p>{activeCard.clips.find(row=>row.id===activeCard.selectedId)?.label??'Inget klipp valt'}</p><small>{slotExplanation(settingsSlot)}</small></div><button type="button" className={control()} disabled={locked} onClick={()=>openPanel('clip')}>Till klippet</button></div>}
      {panel==='roulette-start'&&<RouletteStartEditor key={`${dealer.id}:${startVideoId}:${panelEpoch}`} project={data.project} inventory={data.inventory} dealerId={dealer.id} laneId={lane?.id??''} videoId={startVideoId} blocked={mutationBlocked} onEdit={edit} onDirtyChange={setStartDirty} onInventory={updateInventory} onBusyChange={childOperation}/>}
      {panel==='roulette-media'&&data.inventory.videos.filter(video=>video.id===startVideoId).map(video=><RouletteIdleEditor key={`${dealer.id}:${video.id}:${panelEpoch}`} project={data.project} inventory={data.inventory} video={video} dealerId={dealer.id} blocked={mutationBlocked} onEdit={edit} onSaved={updateInventory} onDirtyChange={setStartDirty} onBusyChange={childOperation}/>)}
      <div hidden={panel!=='room'}>{(panel==='room'||speechDealer===dealer.id)&&<StudioSpeechPanel active={active&&panel==='room'} game={game} project={data.project} inventory={data.inventory} dealerId={dealer.id} movingSpeechDealers={data.catalog.movingSpeech?.dealerIds} blocked={locked || loading || !authorized || startDirty || Boolean(pending)} projectDirty={dirty} onEdit={project=>edit(project,true)} onProjectSaved={saved=>{setData(current=>current&&({...current,project:saved}));setBase(structuredClone(saved));setNotice('Röstprofilen är sparad i projektet.')}} onProjectRefresh={refreshProject} onInventory={updateInventory} onBusyChange={childOperation} onDirtyChange={reportSpeechDirty}/>}
      </div>
      {panel==='dealer'&&<><div className="studio-dealer-summary"><DealerIdentityPortrait dealer={dealer} className="h-16 w-16 shrink-0"/><div><strong>{dealer.label}</strong><p>{impacts.length===1?'1 spelbord använder':`${impacts.length} spelbord använder`} dealern eller scenen</p></div></div><StudioLifecyclePanel project={data.project} inventory={data.inventory} catalog={data.catalog} dealerId={dealer.id} blocked={mutationBlocked || dirty} editBlocked={mutationBlocked || Boolean(pending)} onEdit={edit} onReload={load} onBusyChange={childOperation}/></>}
      {panel==='policy'&&settingsSlot&&<StudioPolicyPanel project={data.project} inventory={data.inventory} dealerId={dealer.id} slot={settingsSlot} selectedVideoId={startVideoId} selectedVariantId={startVariantId} blocked={mutationBlocked} onEdit={edit} onBusyChange={childOperation}/>}
    </aside>}
    {data&&dealer&&<div ref={canvasRef} className={`studio-canvas ${canvasDrop?'is-file-drop':''}`}
      onDragOver={event=>{if(game==='blackjack'&&!mutationBlocked&&Array.from(event.dataTransfer.types).includes('Files')){event.preventDefault();setCanvasDrop(true);}}}
      onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setCanvasDrop(false);}}
      onDrop={event=>{setCanvasDrop(false);if(game!=='blackjack'||mutationBlocked||!Array.from(event.dataTransfer.types).includes('Files'))return;event.preventDefault();intakeDrop.current?.abort();const abort=new AbortController();intakeDrop.current=abort;void collectDroppedFiles(event.dataTransfer,{signal:abort.signal}).then(result=>{if(abort.signal.aborted)return;queueIntake(result.files);if(result.truncated)setError(`Bara de första ${result.files.length} filerna lästes från mappen.`);}).catch(cause=>{if(!abort.signal.aborted)setError(cause instanceof Error?cause.message:'Mappen kunde inte läsas.');});}}>
      {canvasDrop&&<div className="studio-canvas-drop" aria-hidden="true"><Upload size={22}/>Släpp för att lägga till klipp hos {dealer.label}</div>}
      <ReactFlow key={`${dealer.id}:${game}`} defaultViewport={{x:24,y:24,zoom:1}} onMove={(_event,viewport)=>setZoom(viewport.zoom)} nodes={flowNodes} edges={[]} nodeTypes={nodeTypes} nodesDraggable={!locked} onNodesChange={changes=>{onFlowNodesChange(changes);if(!changes.some(change=>change.type==='position'&&change.position))return;setPositions(current=>{const next={...current};let moved=false;for(const change of changes)if(change.type==='position'&&change.position&&(!current[change.id]||current[change.id].x!==change.position.x||current[change.id].y!==change.position.y)){next[change.id]=change.position;moved=true;}return moved?next:current;});}} nodesConnectable={false} edgesReconnectable={false} minZoom={0.2} maxZoom={1.5} colorMode="system" proOptions={{hideAttribution:true}}><Background variant={BackgroundVariant.Dots} gap={22} color="var(--sg-faint)"/></ReactFlow></div>}
    </div>
    {/* The kit's dialog (its own view, R1): Esc and Stäng close it unless the upload is running. */}
    <Dialog open={Boolean(pending)} title="Registrera fil i kortplats" busy={busy} onClose={()=>{if(!busyRef.current)setPending(null);}}
      description={pending?`${dealer?.label??''} · ${pending.slot.title} · ${pending.slot.situation||'standard'} · ${pending.file.name}`:undefined}
      footer={<><button type="button" className={control()} disabled={busy} onClick={()=>setPending(null)}>Avbryt videoval</button><button type="button" className={control('primary')} disabled={locked||loading||!authorized} onClick={()=>{void upload();}}>{busy?'Registrerar…':'Ladda upp till registret'}</button></>}>
      {pending&&<div className="grid gap-4">{localUrl&&(pending.slot.eventId==='roulette.reference'?<img src={localUrl} alt="VILA-bild att registrera" className="max-h-52 w-full rounded-lg bg-sg-surface-2 object-contain"/>:<video src={localUrl} controls muted playsInline className="max-h-52 w-full rounded-lg bg-sg-surface-2 object-contain"/>)}
        <label className="grid gap-1.5 text-[13px] font-semibold">Bakgrund i filen<select className={field} disabled={busy||pending.slot.eventId==='roulette.reference'} value={compositing} onChange={event=>setCompositing(event.target.value as typeof compositing)}><option value="green-screen">Grön skärm</option><option value="opaque">Inbakad bakgrund</option><option value="alpha">Verifierad alfa · PNG / WebM</option></select></label>
        <p className="m-0 text-[13px] text-sg-muted">Filen sparas i det privata registret. Koppling och publicering av spelbord är egna steg.</p>{error&&<p role="alert" className="m-0 rounded-lg bg-sg-danger-bg px-3 py-2 text-[13px] text-sg-danger">{error}</p>}</div>}
    </Dialog>
  </section>;
}
export function ConnectedClipMap(props:MapProps) { return <ReactFlowProvider><WorkspaceMap {...props}/></ReactFlowProvider>; }
