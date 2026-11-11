import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {availablePartnerRooms,initialPartnerRoomSelection} from '../../lib/rooms/partner-room-selection.mjs';
import {partnerCopy,partnerNavigation} from '../../components/partner/partner-copy.mjs';
import {PARTNER_PERMISSIONS} from '../../../../packages/studio-access/server/partner-access-policy.mjs';
import {workspaceSurfacePath} from '../../../../packages/navigation/workspace-surfaces.mjs';
import {jsxRequire} from '../fixtures/jsx-require.mjs';
const require=createRequire(import.meta.url);
const {PartnerRoomWorkspace}=jsxRequire(import.meta.url)('../../components/partner/views/rooms.jsx');
const operator={id:'north',slug:'north-casino',name:'North'};
const snapshot={operator,tables:[
  {id:'main-room',name:'Main',operatorId:'north',status:'active'},
  {id:'vip-room',name:'VIP',operatorId:'north',status:'active'},
  {id:'paused-room',name:'Paused',operatorId:'north',status:'paused'},
  {id:'archived-room',name:'Archived',operatorId:'north',status:'archived'},
  {id:'foreign-room',name:'Foreign',operatorId:'south',status:'active'},
]};
test('room deep links resolve the company own open and paused tables without fallback',()=>{
  assert.deepEqual(availablePartnerRooms(snapshot).map(room=>room.id),['main-room','vip-room','paused-room']);
  assert.deepEqual(initialPartnerRoomSelection(snapshot,'vip-room'),{roomId:'vip-room',unavailable:false});
  assert.deepEqual(initialPartnerRoomSelection(snapshot,'paused-room'),{roomId:'paused-room',unavailable:false},'a paused table opens its card, where it can be opened again');
  assert.deepEqual(initialPartnerRoomSelection(snapshot),{roomId:'main-room',unavailable:false});
  for(const room of ['foreign-room','archived-room','missing','', '../main-room',['main-room','vip-room']])
    assert.deepEqual(initialPartnerRoomSelection(snapshot,room),{roomId:'',unavailable:true});
});
// Historiken (under Bolagets standard) läser publiceringarna (GET /journal?kind=publications) med reports.read,
// inte med team.roles.assign: läsaren får historiken, en roll utan reports.read får den inte.
test('the company history reads the publications with reports.read, not team.roles.assign',()=>{
  const seen=[];const loader=require('../../components/partner-appearance-loader.mjs');
  const {PartnerRoomWorkspace:Rooms}=jsxRequire(import.meta.url,{'../../partner-appearance-loader.mjs':{...loader,PartnerAppearanceLoader:props=>{seen.push(props);return null;}}})('../../components/partner/views/rooms.jsx');
  const history=permissions=>{seen.length=0;renderToStaticMarkup(React.createElement(Rooms,{snapshot:{...snapshot,permissions},copy:partnerCopy('sv'),language:'sv',initialRoomScope:'company',apiBase:'/admin-app/api/partner/snapshot'}));return seen.at(-1).history;};
  const journal=history(['overview.read','tables.read','reports.read']);
  assert.equal(journal.props.kind,'publications');assert.equal(journal.props.operatorId,'north');assert.equal(journal.props.base,'/admin-app/api/partner');
  assert.equal(history(['overview.read','tables.read','team.read','team.roles.assign']),null);
});
test('unavailable room links render no default preview or appearance controls',()=>{
  for(const initialRoomId of ['foreign-room','missing',['main-room','vip-room']]){
    const html=renderToStaticMarkup(React.createElement(PartnerRoomWorkspace,{snapshot,copy:partnerCopy('sv'),language:'sv',initialRoomId,apiBase:'/admin-app/api/partner/snapshot'}));
    assert.match(html,/Det begärda spelbordet är inte tillgängligt/);
    assert.doesNotMatch(html,/Hämtar materialval|kevin-package/);
  }
});
test('the exact room is selected in server markup before client hydration',()=>{
  const html=renderToStaticMarkup(React.createElement(PartnerRoomWorkspace,{snapshot,copy:partnerCopy('sv'),language:'sv',initialRoomId:'vip-room',apiBase:'/admin-app/api/partner/snapshot'}));
  assert.match(html,/<h2 class="tcard-title"[^>]*><span>VIP<\/span><span class="chip ok"/);assert.match(html,/aria-current="page">VIP</);
  assert.match(html,/<button type="button" class="room-row room-pick" data-open="true" aria-current="true" aria-label="Öppna VIP"/,'the list marks the open table');
  assert.doesNotMatch(html,/Foreign|Archived|spelbordet är inte tillgängligt|Hämtar materialval/i);
  assert.match(html,/Läser spelbordet/);
  // The list (no room requested) shows the company's open and paused tables, the paused one marked, never foreign or archived rooms.
  const list=renderToStaticMarkup(React.createElement(PartnerRoomWorkspace,{snapshot,copy:partnerCopy('sv'),language:'sv',list:true,apiBase:'/admin-app/api/partner/snapshot'}));
  assert.match(list,/aria-label="Öppna Main"/);assert.match(list,/aria-label="Öppna VIP"/);
  assert.match(list,/aria-label="Öppna Paused"[\s\S]*Pausat/);assert.doesNotMatch(list,/Foreign|Archived/);
  assert.match(list,/data-view="list"/);assert.doesNotMatch(list,/aria-current="true"/,'nothing is marked open in the list view');
  assert.match(list,/Bolagets standard/);
});

test('controlled room selection renders the current scope instead of its original room',()=>{
  const html=renderToStaticMarkup(React.createElement(PartnerRoomWorkspace,{snapshot,copy:partnerCopy('sv'),language:'sv',initialRoomId:'main-room',selection:{roomId:'vip-room',unavailable:false},onSelectionChange(){},apiBase:'/admin-app/api/partner/snapshot'}));
  assert.match(html,/<span>VIP<\/span><span class="chip/);assert.doesNotMatch(html,/<span>Main<\/span><span class="chip/);
  const company=renderToStaticMarkup(React.createElement(PartnerRoomWorkspace,{snapshot,copy:partnerCopy('sv'),language:'sv',selection:{roomId:'',unavailable:false},onSelectionChange(){},apiBase:'/admin-app/api/partner/snapshot'}));
  assert.match(company,/<h1>Bolagets standard<\/h1>/);
});

function sessionHarness({initialRoomId,initialRoomScope,path='/partner/north-casino/rooms?room=main-room',accessClass='internal-admin',snapshotValues={}}={}) {
  const sourceUrl=new URL('../../components/partner/partner-operator-workspace.jsx',import.meta.url);
  const {transformSync}=require('next/dist/build/swc');
  const code=transformSync(require('node:fs').readFileSync(sourceUrl,'utf8'),{filename:'partner-operator-workspace.jsx',jsc:{parser:{syntax:'ecmascript',jsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'}}).code;
  const slots=[],effects=[],listeners=new Map(),entries=[{href:path,state:{consumer:'kept'}}];let cursor=0,index=0,queue=[],url=new URL(path,'https://partner.fixture.invalid');
  const hooks={...React,useMemo:fn=>fn(),useCallback:fn=>fn,
    useState(value){const i=cursor++;if(!(i in slots))slots[i]=typeof value==='function'?value():value;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];},
    useRef(value){return slots[cursor++]??={current:value};},
    useEffect(effect,deps){const i=cursor++;if(!effects[i]||deps.some((value,j)=>value!==effects[i].deps[j])){queue=queue.filter(item=>item.i!==i);queue.push({i,effect,deps});}},
  };
  const history={get state(){return entries[index].state;},get length(){return entries.length;},
    replaceState(state,title,path=url.href){url=new URL(path,url);entries[index]={href:url.pathname+url.search+url.hash,state};},
    pushState(state,title,path){url=new URL(path,url);entries.splice(index+1);entries.push({href:url.pathname+url.search+url.hash,state});index++;},
    go(delta){if(index+delta<0||index+delta>=entries.length)return;index+=delta;url=new URL(entries[index].href,url);window.dispatchEvent(new Event('popstate'));}};
  const window={location:{get pathname(){return url.pathname},get search(){return url.search},get hash(){return url.hash},get href(){return url.href},get origin(){return url.origin},assign(value){window.assigned=value;},reload(){window.reloaded=true;}},history,confirm:()=>false,
    addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},
    removeEventListener(type,fn){listeners.get(type)?.delete(fn);},
    dispatchEvent(event){for(const fn of listeners.get(event.type)??[])fn(event);return !event.defaultPrevented;}};
  const stubs={react:hooks,'./partner-session-actions':{PartnerSessionActions:()=>null},'./partner-copy.mjs':{partnerNavigation,usePartnerPreferences:()=>({copy:partnerCopy('sv'),language:'sv',theme:'light'})}};
  const nested=jsxRequire(sourceUrl,stubs),module={exports:{}};
  require('node:vm').runInNewContext(code,{module,exports:module.exports,URL,URLSearchParams,structuredClone,window,Intl,
    require:name=>name.endsWith('.css')?{}:Object.hasOwn(stubs,name)?stubs[name]:nested(name)});
  const initialSnapshot={...snapshot,tables:snapshot.tables.filter(room=>room.operatorId===operator.id),preview:false,accessClass,operators:[operator,{id:'south',slug:'south-casino',name:'South'}],team:[],permissions:[...PARTNER_PERMISSIONS],role:{id:'partner-admin',label:'administratör'},...snapshotValues};
  const props={surface:'partner',initialSnapshot,initialRoomId,initialRoomScope,initialView:'rooms',apiBase:'/admin-app/api/partner/snapshot',user:'test'};
  const Session=module.exports.PartnerOperatorWorkspace(props).type;
  const walk=tree=>!tree||typeof tree!=='object'?[]:tree.type?.name==='PortalShell'?walk(tree.type(tree.props)):[tree,...React.Children.toArray(tree.props?.children).flatMap(walk)];
  const render=()=>{cursor=0;return Session(props);};
  const nodes=()=>walk(render()),view=()=>nodes().find(node=>node.type?.name==='PartnerOperatorView');
  const lobby=()=>nodes().find(node=>node.type==='a'&&node.props.href.startsWith('/lobby'));
  const settle=()=>{render();const pending=queue;queue=[];for(const item of pending){effects[item.i]?.cleanup?.();effects[item.i]={deps:item.deps,cleanup:item.effect()};}return render();};
  return {window,history,view,lobby,render,nodes,settle,selection:()=>view().props.roomSelection,choose:id=>view().props.onRoomSelectionChange({roomId:id,unavailable:false}),
    go:view=>{const path=workspaceSurfacePath('partner',view,operator.slug);nodes().find(node=>node.type==='a'&&node.props.className==='nav'&&node.props.href.split('?')[0]===path).props.onClick({button:0,preventDefault(){}});}};
}

test('discard receipt updates the outer partner snapshot without a new published package',()=>{
  const draft={revision:3,basePackageRevision:7,branding:{dealer:'elin'}};
  const h=sessionHarness({snapshotValues:{packageRevision:'7',draft}});
  const before=h.view().props.runtime.snapshot;
  const saved={operatorId:'north',packageRevision:7,draftRevision:4,draft:null,branding:{},presentation:{lanes:[]}};
  h.view().props.onAppearanceSaved(saved);
  const after=h.view().props.runtime.snapshot;
  assert.equal(after.draft,null);assert.equal(after.draftRevision,4);
  assert.equal(after.packageRevision,'7');assert.equal(after.operator.packageRevision,'7');
  assert.equal(after.tables,before.tables);assert.equal(after.branding,saved.branding);assert.equal(after.presentation,saved.presentation);
  assert.equal(before.draft,draft,'the prior snapshot remains immutable');
  h.go('overview');assert.equal(h.view().props.runtime.snapshot.draft,null);
});

test('appearance receipts cannot replace a newer package, draft or another company',()=>{
  const h=sessionHarness({snapshotValues:{packageRevision:'7',draftRevision:5,draft:{revision:5,basePackageRevision:7,branding:{dealer:'elin'}}}});
  const before=h.view().props.runtime.snapshot;
  const receipt={operatorId:'north',packageRevision:7,draftRevision:6,draft:null,branding:{},presentation:{lanes:[]}};
  for(const changes of [{operatorId:'south'},{packageRevision:6},{draftRevision:4},{draftRevision:5},{packageRevision:8,draftRevision:4},{draftRevision:undefined},{draft:{revision:6}}]){
    h.view().props.onAppearanceSaved({...receipt,...changes});
    assert.equal(h.view().props.runtime.snapshot,before,JSON.stringify(changes));
  }
  const publish={...receipt,packageRevision:8};
  h.view().props.onAppearanceSaved(publish);
  const published=h.view().props.runtime.snapshot;
  assert.equal(published.packageRevision,'8');assert.equal(published.draftRevision,6);assert.equal(published.draft,null);
  h.view().props.onAppearanceSaved(receipt);
  h.view().props.onAppearanceSaved(publish);
  assert.equal(h.view().props.runtime.snapshot,published,'late and repeated callbacks keep the accepted snapshot');
});

test('staff lobby follows current room through menu changes, reload and back/forward',()=>{
  const h=sessionHarness();h.settle();
  assert.equal(h.lobby().props.href,'/lobby?operator=north-casino&room=main-room');
  h.choose('vip-room');assert.equal(h.lobby().props.href,'/lobby?operator=north-casino&room=vip-room');
  assert.equal(new URL(h.window.location.href).searchParams.get('room'),'vip-room');
  h.go('integration');assert.equal(h.selection().roomId,'vip-room');
  for(const link of h.nodes().filter(node=>node.type==='a'&&node.props.href.startsWith('/partner/north-casino'))) assert.equal(new URL(link.props.href,h.window.location.origin).searchParams.get('room'),'vip-room');
  assert.equal(h.nodes().find(node=>node.type?.name==='PartnerSessionActions').props.returnTo,'/partner/north-casino/integration?room=vip-room');
  h.go('rooms');
  assert.equal(h.lobby().props.href,'/lobby?operator=north-casino&room=vip-room');
  h.choose('main-room');h.history.go(-1);assert.equal(h.selection().roomId,'vip-room');
  h.history.go(1);assert.equal(h.selection().roomId,'main-room');
  const reloaded=sessionHarness({initialRoomId:new URL(h.window.location.href).searchParams.get('room'),path:new URL(h.window.location.href).pathname+h.window.location.search});
  reloaded.settle();assert.equal(reloaded.lobby().props.href,h.lobby().props.href);
  assert.equal(h.history.state.consumer,'kept');
});

test('staff lobby rejects invalid scope, keeps company defaults explicit and never appears for members',()=>{
  for(const room of ['foreign-room','archived-room','missing',['main-room','vip-room']]){
    const h=sessionHarness({initialRoomId:room});assert.equal(h.lobby(),undefined,String(room));
  }
  // The lobby shows only open tables: a paused one opens the company's lobby.
  assert.equal(sessionHarness({initialRoomId:'paused-room',path:'/partner/north-casino/rooms?room=paused-room'}).lobby().props.href,'/lobby?operator=north-casino');
  const h=sessionHarness();h.choose('');assert.equal(h.lobby().props.href,'/lobby?operator=north-casino');
  h.choose('foreign-room');assert.equal(h.lobby(),undefined);
  assert.equal(sessionHarness({accessClass:'partner'}).lobby(),undefined);
  const picker=h.nodes().find(node=>node.type==='select'&&node.props.id==='partner-operator');picker.props.onChange({target:{value:'south'}});
  assert.equal(h.window.assigned,'/partner/south-casino/rooms');
});

test('staff lobby departure keeps the existing dirty guard and modified clicks leave the draft in place',()=>{
  const h=sessionHarness();h.settle();h.view().props.onAppearanceDirty(true);
  let prompts=0,prevented=0;h.window.confirm=()=>{prompts++;return false;};
  const click={button:0,preventDefault(){prevented++}};
  h.lobby().props.onClick(click);assert.equal(prompts,1);assert.equal(prevented,1);
  h.lobby().props.onClick({...click,ctrlKey:true});assert.equal(prompts,1);
  h.window.confirm=()=>true;h.lobby().props.onClick(click);assert.equal(prevented,1);
});


test('company defaults require one explicit scope and never hide an invalid room request',()=>{
  assert.deepEqual(initialPartnerRoomSelection(snapshot,undefined,'company'),{roomId:'',unavailable:false});
  for(const scope of ['', 'other', ['company','company']]) assert.deepEqual(initialPartnerRoomSelection(snapshot,undefined,scope),{roomId:'',unavailable:true});
  for(const room of ['', 'foreign-room', ['main-room','main-room'], 'main-room']) assert.deepEqual(initialPartnerRoomSelection(snapshot,room,'company'),{roomId:'',unavailable:true});
});


test('company scope and invalid requests survive menu URLs, reload and history without a silent fallback',()=>{
  const h=sessionHarness();h.settle();h.choose('');
  assert.equal(h.window.location.search,'?scope=company');h.go('integration');
  assert.equal(h.window.location.pathname,'/partner/north-casino/integration');assert.equal(h.window.location.search,'?scope=company');
  const reload=sessionHarness({initialRoomId:undefined,initialRoomScope:'company',path:'/partner/north-casino/integration?scope=company'});reload.settle();
  assert.deepEqual(reload.selection(),{roomId:'',unavailable:false});
  assert.equal(reload.lobby().props.href,'/lobby?operator=north-casino');
  h.choose('vip-room');h.history.go(-1);assert.equal(h.selection().roomId,'');assert.equal(h.lobby().props.href,'/lobby?operator=north-casino');
  h.history.go(1);assert.equal(h.selection().roomId,'vip-room');
  for(const query of ['room=','room=missing','room=foreign-room','room=main-room&room=vip-room','scope=company&scope=company','scope=company&room=']){
    const bad=sessionHarness({path:'/partner/north-casino/rooms?'+query});bad.settle();assert.equal(bad.lobby(),undefined,query);
    bad.go('integration');assert.equal(bad.selection().unavailable,true);assert.equal(bad.lobby(),undefined,query);
    bad.go('rooms');assert.equal(bad.selection().unavailable,true);
    bad.choose('vip-room');assert.equal(bad.selection().roomId,'vip-room');assert.equal(bad.window.location.search,'?room=vip-room');
  }
});

test('cancelled cross-company history restores the selected room and dirty editor',()=>{
  const h=sessionHarness();h.settle();h.choose('vip-room');h.view().props.onAppearanceDirty(true);
  h.history.pushState(h.history.state,'','/partner/south-casino/rooms?room=foreign-room');
  let prompts=0;h.window.confirm=()=>{prompts++;return false;};h.window.dispatchEvent(new Event('popstate'));
  assert.equal(prompts,1);assert.equal(h.window.location.pathname,'/partner/north-casino/rooms');
  assert.equal(h.window.location.search,'?room=vip-room');assert.equal(h.selection().roomId,'vip-room');assert.equal(h.window.reloaded,undefined);
});


test('Back to an invalid room asks first while a table card has unsaved choices',()=>{
  const h=sessionHarness({initialRoomId:'missing',path:'/partner/north-casino/rooms?room=missing'});h.settle();
  h.choose('main-room');h.view().props.onAppearanceDirty(true);
  let prompts=0;h.window.confirm=()=>{prompts++;return false;};
  const length=h.history.length;h.history.go(-1);
  assert.equal(h.window.location.search,'?room=main-room');assert.equal(h.history.length,length);assert.equal(prompts,1);assert.equal(h.selection().roomId,'main-room');
  h.window.confirm=()=>true;h.history.go(-1);assert.equal(h.window.location.search,'?room=missing');
});

// Ett spelbords osparade val följer inte med till ett annat spelbord: listan frågar först, och bara då.
test('another table opens only after a confirm while the card has unsaved choices; nothing is asked otherwise',()=>{
  const slots=[];let cursor=0;
  const hooks={...React,useState(value){const i=cursor++;if(!(i in slots))slots[i]=typeof value==='function'?value():value;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];},
    useRef(value){return slots[cursor++]??={current:value};},useEffect(){},useCallback:fn=>fn};
  const {PartnerRoomWorkspace:Rooms}=jsxRequire(import.meta.url,{react:hooks,'../../table-card.tsx':{PartnerTableCard:()=>null}})('../../components/partner/views/rooms.jsx');
  const chosen=[],dirty=[];
  const props={snapshot,copy:partnerCopy('sv'),language:'sv',selection:{roomId:'main-room',unavailable:false},onSelectionChange:value=>chosen.push(value.roomId),
    apiBase:'/admin-app/api/partner/snapshot',onDirtyChange:value=>dirty.push(value)};
  const walk=tree=>!tree||typeof tree!=='object'?[]:[tree,...React.Children.toArray(tree.props?.children).flatMap(walk)];
  const nodes=()=>{cursor=0;return walk(Rooms(props));};
  const card=()=>nodes().find(node=>node.props?.room&&node.props.onDirtyChange);
  const row=name=>nodes().find(node=>node.props?.['aria-label']===`Öppna ${name}`);
  const previous=globalThis.window;let asked=0,answer=false;globalThis.window={confirm:()=>{asked++;return answer;}};
  try{
    assert.equal(card().props.room.state,'live','a table without state reads its status');
    assert.equal(card().props.onDirtyChange,card().props.onDirtyChange,'the dirty report keeps its identity');
    row('VIP').props.onClick();assert.deepEqual(chosen,['vip-room']);assert.equal(asked,0,'nothing unsaved: no question');
    card().props.onDirtyChange(true);assert.deepEqual(dirty,[true]);
    row('VIP').props.onClick();assert.equal(asked,1);assert.deepEqual(chosen,['vip-room'],'a cancelled question keeps the table');
    row('Main').props.onClick();assert.equal(asked,1,'the open table itself never asks');assert.deepEqual(chosen,['vip-room','main-room']);
    answer=true;row('Paused').props.onClick();assert.equal(asked,2);assert.deepEqual(chosen,['vip-room','main-room','paused-room']);
  }finally{globalThis.window=previous;}
});
