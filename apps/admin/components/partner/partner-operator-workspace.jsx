'use client';

import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import { Toaster, toast } from 'sonner';
import { ChartColumn, LayoutDashboard, LifeBuoy, Plug, Search, Spade, UserRound, Users, UsersRound } from 'lucide-react';
import { studioHistory } from '../../lib/studio-history.mjs';
import { availablePartnerRooms, initialPartnerRoomSelection, partnerRoomRequest, partnerRoomQuery } from '../../lib/rooms/partner-room-selection.mjs';
import { PartnerOverview } from './views/overview.jsx';
import { PartnerRoomWorkspace } from './views/rooms.jsx';
import { PartnerDealers } from './views/dealers.jsx';
import { PartnerPlayers } from './views/players.jsx';
import { PartnerReports } from './views/reports.jsx';
import { PartnerIntegration } from './views/integration.jsx';
import { PARTNER_REQUEST_KINDS, PartnerHelp } from './views/help.jsx';
import { TeamView } from './views/team.jsx';
import { Btn, Card, Badge, PortalRoot, PreferencesMenu, TechnicalDetails, count, fmtDate } from '../portal/ui.tsx';
import { createPartnerWorkspaceContext, operatorPackageRevision, validatePartnerSnapshot } from './partner-workspace-context.mjs';
import { partnerView, resolveWorkspaceSurfacePath, workspaceSurfacePath } from '../../../../packages/navigation/workspace-surfaces.mjs';
import { partnerTeamView } from './partner-team-loader.mjs';
import { partnerNavigation, usePartnerPreferences } from './partner-copy.mjs';
import { partnerPermissionWord } from '../../lib/partner-words.mjs';
import { PartnerSessionActions } from './partner-session-actions';
import { createPartnerLeaveGuard } from './partner-navigation-guard.mjs';
import { PortalShell, PortalUser } from '../portal/portal-shell.tsx';

// Ikonnamnen står i packages/navigation/partner-navigation.mjs.
// Hjälp och kontakt can open with a request chosen: `?begar=<kind>` in the address (Begär annan dealer).
const requestKindOf = params => { const kind = params.get('begar'); return PARTNER_REQUEST_KINDS.includes(kind) ? kind : null; };
const withRequestKind = (path, kind) => kind ? path + (path.includes('?') ? '&' : '?') + 'begar=' + encodeURIComponent(kind) : path;
const ICONS = { 'layout-dashboard': LayoutDashboard, spade: Spade, 'user-round': UserRound, users: Users, 'chart-column': ChartColumn, 'users-round': UsersRound, plug: Plug, 'life-buoy': LifeBuoy };

class ViewBoundary extends React.Component {
  state = { failed:false };
  static getDerivedStateFromError() { return {failed:true}; }
  render() {
    return this.state.failed ? <div className="page"><Card role="alert"><h2>Vyn kunde inte visas</h2><p className="muted">Ladda om sidan. Ingen ändring har gjorts i spelet.</p></Card></div> : this.props.children;
  }
}

// Sökpaletten hamnar i portalens rot (PortalShell sätter den), så att tokens och tema följer med.
function FindPalette(props) {
  return <Command.Dialog {...props} container={React.useContext(PortalRoot)??undefined}/>;
}

// Only the authorized live partner projection enters this client workspace.
// Remount before a changed operator or account can paint the old context.
export function PartnerOperatorWorkspace(props) {
  if(props.surface!=='partner'||props.initialSnapshot?.preview!==false)throw Error('En verklig partnerarbetsyta krävs.');
  return <PartnerSession key={`${props.surface}:${props.initialSnapshot?.operator?.id}:${props.user}`} {...props}/>;
}

function PartnerSession({initialSnapshot,apiBase,user,initialRoomId,initialRoomScope,initialView='overview',denied=null}) {
  const preferences=usePartnerPreferences(),{copy,language,theme}=preferences;
  const [snapshot,setSnapshot]=React.useState(()=>validatePartnerSnapshot(initialSnapshot));
  // The server rendered this view (or its 403 card); the client never reloads it on mount.
  const served=partnerView(initialView)??'overview';
  const [view,setView]=React.useState(served);
  const [roomRequest,setRoomRequest]=React.useState(()=>({roomId:initialRoomId,scope:initialRoomScope}));
  const [finding,setFinding]=React.useState(false);
  // "Begär annan dealer" and "Begär ett spelbord till" open Hjälp och kontakt with that request chosen (`?begar=`).
  const [requestKind,setRequestKind]=React.useState(null);
  const roomSelection=initialPartnerRoomSelection(snapshot,roomRequest.roomId,roomRequest.scope);
  // Kvitton och korta besked visas som toasts (sonner); vyerna anropar notify.
  const notify=React.useCallback(value=>{if(value)toast(value);},[]);
  const [appearanceDirty,setAppearanceDirty]=React.useState(false);
  const dirtyRef=React.useRef(false),copyRef=React.useRef(copy),leaveGuard=React.useRef(null);
  copyRef.current=copy;
  if(!leaveGuard.current)leaveGuard.current=createPartnerLeaveGuard({isDirty:()=>dirtyRef.current,confirmLeave:()=>window.confirm(copyRef.current.unsavedLeave)});
  const onAppearanceDirty=React.useCallback(dirty=>{dirtyRef.current=dirty;setAppearanceDirty(dirty);leaveGuard.current.reset();},[]);
  // Spelbordskortet publicerade nivå, språk eller läge: listans rad följer med utan att översikten läses om.
  const onTableChange=React.useCallback(row=>setSnapshot(current=>({...current,tables:(current.tables??[]).map(table=>table.id!==row?.id?table:{...table,state:row.state,
    status:row.state==='live'?'active':row.state,...(row.state==='live'?{}:{playUrl:null}),...(row.settings?.published?{settings:{language:row.settings.published.language,limitPreset:row.settings.published.limitPreset}}:{})})})),[]);
  const runtime=React.useMemo(()=>createPartnerWorkspaceContext(snapshot,{surface:'partner',user,notify,teamView:partnerTeamView(apiBase,TeamView)}),[snapshot,user,notify,apiBase]);
  const admin=snapshot.accessClass==='internal-admin';
  const navigation=partnerNavigation(language,snapshot.permissions);
  const allowed=id=>navigation.some(item=>item.id===id);
  const viewPath=(id,request=roomRequest)=>{const path=workspaceSurfacePath('partner',id,snapshot.operator.slug);return path?path+partnerRoomQuery(request):null;};
  const lobbyQuery=new URLSearchParams({operator:snapshot.operator.slug});
  // Lobbyn visar bara öppna spelbord: ett pausat spelbord öppnar bolagets lobby.
  const lobbyRoom=(snapshot.tables??[]).find(row=>row.id===roomSelection.roomId);
  if(lobbyRoom&&(lobbyRoom.state==='live'||lobbyRoom.status==='active'))lobbyQuery.set('room',roomSelection.roomId);
  const lobbyHref=roomSelection.unavailable?null:'/lobby?'+lobbyQuery;

  React.useEffect(()=>{
    const history=studioHistory(window);
    const releaseGuard=history.guardTraversal(href=>{
      const url=new URL(href,window.location.href),route=resolveWorkspaceSurfacePath(url.pathname),request=partnerRoomRequest(url.searchParams);
      // Valid room switches share the complete draft; an unavailable scope unmounts it.
      return route?.surface==='partner'&&route.operatorSlug===snapshot.operator.slug&&!initialPartnerRoomSelection(snapshot,request.roomId,request.scope).unavailable||leaveGuard.current.requestLeave();
    });
    const navigate=()=>{
      const route=resolveWorkspaceSurfacePath(window.location.pathname);
      if(route?.operatorSlug&&route.operatorSlug!==snapshot.operator.slug){window.location.reload();return;}
      const raw=window.location.hash.slice(1);
      const candidate=raw?partnerView(raw):route?.view;
      if(!candidate){if(raw)toast(copy.notConnected);return;}
      // A view the role may not open is the server's decision: let it render the 403 card.
      if(!allowed(candidate)){if(candidate!==served)window.location.reload();return;}
      const params=new URLSearchParams(window.location.search),request=partnerRoomRequest(params),kind=candidate==='help'?requestKindOf(params):null;
      setView(candidate);setRoomRequest(request);setRequestKind(kind);
      const destination=withRequestKind(workspaceSurfacePath('partner',candidate,snapshot.operator.slug)+partnerRoomQuery(request),kind);
      if(window.location.pathname+window.location.search!==destination||raw)history.replaceContext(destination);
    };
    const unsubscribe=history.subscribe(navigate);navigate();
    return()=>{unsubscribe();releaseGuard();};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[snapshot.operator.slug,snapshot.tables,snapshot.permissions]);
  React.useEffect(()=>{
    const beforeUnload=event=>leaveGuard.current.beforeUnload(event);
    const reset=()=>leaveGuard.current.reset();
    // ⌘K / Ctrl+K öppnar sökpaletten för sidor och spelbord.
    const find=event=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){event.preventDefault();setFinding(value=>!value);}};
    window.addEventListener('beforeunload',beforeUnload);window.addEventListener('pageshow',reset);window.addEventListener('keydown',find);
    return()=>{window.removeEventListener('beforeunload',beforeUnload);window.removeEventListener('pageshow',reset);window.removeEventListener('keydown',find);};
  },[]);

  const go=(id,request=roomRequest,kind=null)=>{
    const next=partnerView(id);if(!next)return;
    const path=viewPath(next,request);if(!path)return;
    const destination=withRequestKind(path,next==='help'?kind:null);
    if(!allowed(next)){if(leaveGuard.current.requestLeave())window.location.assign(destination);return;}
    if(initialPartnerRoomSelection(snapshot,request.roomId,request.scope).unavailable&&!leaveGuard.current.requestLeave())return;
    setView(next);setRoomRequest(request);setRequestKind(next==='help'?kind:null);
    if(window.location.pathname+window.location.search!==destination||window.location.hash)studioHistory(window).push(destination);
  };
  const onRoomSelectionChange=selection=>go('rooms',selection.roomId===''?{scope:'company'}:selection.roomId===null?{}:{roomId:selection.roomId});
  const leaveWorkspace=event=>{if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;if(!leaveGuard.current.requestLeave())event.preventDefault();};
  const navigateLink=event=>{
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    const anchor=event.target.closest?.('a[href]');if(!anchor||anchor.target==='_blank'||anchor.hasAttribute('download'))return;
    const url=new URL(anchor.href,window.location.href),route=resolveWorkspaceSurfacePath(url.pathname);
    if(url.origin===window.location.origin&&route?.surface==='partner'&&route.operatorSlug===snapshot.operator.slug&&route.view){
      event.preventDefault();
      // Spelbord utan spelbordsval är listan; andra vyer behåller det valda spelbordet.
      go(route.view,url.searchParams.has('room')||url.searchParams.has('scope')?partnerRoomRequest(url.searchParams):route.view==='rooms'?{}:roomRequest,requestKindOf(url.searchParams));
    }
  };
  const switchOperator=operatorId=>{
    const next=snapshot.operators.find(item=>item.id===operatorId);
    const destination=next&&workspaceSurfacePath('partner',view,next.slug);
    if(destination&&leaveGuard.current.requestLeave())window.location.assign(destination);
  };
  const revision=operatorPackageRevision(snapshot),assignment=snapshot.assignment;
  const role=snapshot.role?.label??(admin?copy.admin:copy.member);
  const summary=assignment?[[assignment.dealers.length,copy.countDealer,copy.countDealers],[assignment.backgrounds.length,copy.countBackground,copy.countBackgrounds],[assignment.tables.length,copy.countTable,copy.countTables]].map(([value,one,many])=>count(value,one,many)).join(' · '):null;
  const deniedHere=denied&&denied.view===view?denied:null;
  const rooms=availablePartnerRooms(snapshot);
  const counts={overview:(snapshot.draft?1:0)+(snapshot.invitations>0?snapshot.invitations:0),rooms:(snapshot.tables??[]).length,dealers:assignment?.dealers.length??0,team:snapshot.invitations>0?snapshot.invitations:0};
  const roomRequested=roomRequest.roomId!==undefined||roomRequest.scope!==undefined;
  const pick=(id,request)=>{setFinding(false);go(id,request);};
  return <PortalShell surface="partner" theme={theme} language={language} onClick={navigateLink} eyebrow={snapshot.operator.name} name={snapshot.operator.name} sub={copy.portal} navLabel={copy.menu}
    beforeNav={<>
      <div className="context">
        <span className="small">{copy.assignmentFrom}</span>
        {/* När bolaget senast publicerades, inte paketets löpnummer (det står kvar i Admin). */}
        <b>{revision?(snapshot.publishedAt?`${copy.published} ${fmtDate(snapshot.publishedAt,language)}`:copy.published):copy.packageMissing}</b>
        {summary?<span className="small">{summary}</span>:null}
        {snapshot.operators.length>1?<select id="partner-operator" aria-label={copy.switchCompany} value={snapshot.operator.id} onChange={event=>switchOperator(event.target.value)}>{snapshot.operators.map(operator=><option key={operator.id} value={operator.id}>{operator.name}</option>)}</select>:null}
      </div>
      <button type="button" className="find" onClick={()=>setFinding(true)} aria-keyshortcuts="Control+K Meta+K"><Search size={15} aria-hidden="true"/><span>{copy.find}</span><kbd>⌘K</kbd></button>
    </>}
    nav={navigation.map(item=>({id:item.id,href:viewPath(item.id),label:item.label,icon:ICONS[item.icon],count:counts[item.id],current:view===item.id,onClick:event=>{if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();go(item.id);}}))}
    foot={<>
      <PortalUser user={user} role={role}><PreferencesMenu copy={copy} preferences={preferences}/></PortalUser>
      <PartnerSessionActions apiBase={apiBase} accessClass={snapshot.accessClass} language={language} returnTo={viewPath(view)} beforeNavigate={()=>leaveGuard.current.requestLeave()} onNavigationCancelled={()=>leaveGuard.current.reset()}/>
      {admin&&<div className="prefs"><a href="/admin">{copy.control} ↗</a>{lobbyHref?<a href={lobbyHref} onClick={leaveWorkspace}>{copy.player} ↗</a>:<span aria-disabled="true">{copy.player} ↗</span>}</div>}
    </>}
    overlays={<>
      <FindPalette open={finding} onOpenChange={setFinding} label={copy.findHint} overlayClassName="dialog-overlay" contentClassName="palette">
        <Dialog.Title className="sr-only">{copy.findHint}</Dialog.Title>
        <Command.Input placeholder={copy.findHint} aria-label={copy.findHint}/>
        <Command.List>
          <Command.Empty>{copy.findEmpty}</Command.Empty>
          <Command.Group heading={copy.pages}>{navigation.map(item=>{const Icon=ICONS[item.icon];return <Command.Item key={item.id} value={item.label} onSelect={()=>pick(item.id,item.id==='rooms'?{}:roomRequest)}>{Icon?<Icon size={15} aria-hidden="true"/>:null}{item.label}</Command.Item>;})}</Command.Group>
          {allowed('rooms')&&rooms.length?<Command.Group heading={copy.rooms}>{rooms.map(room=><Command.Item key={room.id} value={`${room.name} ${room.id}`} onSelect={()=>pick('rooms',{roomId:room.id})}><Spade size={15} aria-hidden="true"/>{room.name}</Command.Item>)}
            <Command.Item value={copy.companyDefault} onSelect={()=>pick('rooms',{scope:'company'})}><Spade size={15} aria-hidden="true"/>{copy.companyDefault}</Command.Item></Command.Group>:null}
        </Command.List>
      </FindPalette>
      <Toaster theme={theme} position="bottom-right" closeButton toastOptions={{className:'toast'}}/>
    </>}>
    {appearanceDirty&&view!=='rooms'&&<div className="page" style={{marginBottom:16}}><div className="note warn" role="status"><a href={viewPath('rooms')} style={{textDecoration:'underline'}}>{copy.draftKept} →</a></div></div>}
    {deniedHere?<DeniedView denied={deniedHere} copy={copy} language={language} href={viewPath('overview')}/>
      :<ViewBoundary key={`workspace:${snapshot.operator.id}:${snapshot.generatedAt}`}><PartnerOperatorView roomSelection={roomSelection} roomRequested={roomRequested} onRoomSelectionChange={onRoomSelectionChange} runtime={runtime} view={view} requestKind={requestKind} copy={copy} language={language} notify={notify} apiBase={apiBase} user={user} onAppearanceDirty={onAppearanceDirty} onTableChange={onTableChange} onAppearanceSaved={saved=>setSnapshot(current=>{
        if(current?.preview!==false||current.operator.id!==saved.operatorId||!saved.presentation)return current;
        const previous=Number(current.packageRevision??current.operator.packageRevision);
        const previousDraft=Math.max(current.draft?.revision??0,current.draftRevision??0);
        if(!Number.isSafeInteger(saved.packageRevision)||saved.packageRevision<1||saved.draft!==null
          ||!Number.isSafeInteger(saved.draftRevision)||saved.draftRevision<=previousDraft
          ||Number.isSafeInteger(previous)&&saved.packageRevision<previous)return current;
        // A new publication is dated now in the shell and Översikt until the next server read.
        const published=Number.isSafeInteger(previous)&&saved.packageRevision>previous?{publishedAt:Date.now()}:{};
        return {...current,...published,packageRevision:String(saved.packageRevision),operator:{...current.operator,packageRevision:String(saved.packageRevision)},draft:null,draftRevision:saved.draftRevision,
          branding:saved.branding,presentation:saved.presentation};
      })}/></ViewBoundary>}
  </PortalShell>;
}

// The server refused this view for the role (partner-data.mjs `denied`); the shell stays,
// the view's data was never read, and the card names the role and what it may not do
// (the permission's code name sits in a tooltip-free detail line for support).
function DeniedView({denied,copy,language,href}) {
  return <div className="page"><Card className="denied" role="alert">
    <Badge tone="danger">403</Badge>
    <h2>{copy.deniedTitle}</h2>
    <p className="muted">{copy.deniedBody.replace('{role}',denied.role?.label??'—').replace('{permission}',partnerPermissionWord(denied.permission,language))}</p>
    <TechnicalDetails title={language==='en'?'Technical details':'Tekniska detaljer'}><code>{denied.permission}</code></TechnicalDetails>
    <Btn href={href}>{copy.toOverview}</Btn>
  </Card></div>;
}

export function PartnerOperatorView({runtime,view,requestKind=null,copy,language,notify,apiBase,user,initialRoomId,roomSelection,roomRequested=true,onRoomSelectionChange,onAppearanceSaved,onAppearanceDirty,onTableChange}) {
  const [roomsVisited,setRoomsVisited]=React.useState(view==='rooms');
  React.useEffect(()=>{if(view==='rooms')setRoomsVisited(true);},[view]);
  const Team=runtime.teamView,snapshot=runtime.snapshot;
  return <>
    {(roomsVisited||view==='rooms')&&<div hidden={view!=='rooms'}><PartnerRoomWorkspace initialRoomId={initialRoomId} selection={roomSelection} list={!roomRequested} onSelectionChange={onRoomSelectionChange} active={view==='rooms'} snapshot={snapshot} copy={copy} language={language} apiBase={apiBase} onSaved={onAppearanceSaved} onDirtyChange={onAppearanceDirty} onTableChange={onTableChange} notify={notify}/></div>}
    {view==='overview'?<PartnerOverview snapshot={snapshot} copy={copy} language={language}/>
      :view==='dealers'?<PartnerDealers snapshot={snapshot} copy={copy} language={language}/>
      :view==='team'&&typeof Team==='function'?<Team snapshot={snapshot} runtime={runtime} surface={runtime.surface} toast={notify} language={language} copy={copy}/>
      :view==='players'?<PartnerPlayers snapshot={snapshot} copy={copy} language={language}/>
      :view==='reports'?<PartnerReports snapshot={snapshot} copy={copy} language={language}/>
      :view==='integration'?<PartnerIntegration snapshot={snapshot} copy={copy} language={language}/>
      :view==='help'?<PartnerHelp initialKind={requestKind} snapshot={snapshot} copy={copy} language={language} user={user}/>:null}
  </>;
}

export { PartnerOverview, PartnerRoomWorkspace };
