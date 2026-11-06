import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import * as adminNavigation from '../../../../../../packages/navigation/admin-navigation.mjs';
import * as environmentWorkspace from '../environment-workspace.mjs';
import {createSeedProject,defaultPresentationLane,addDealer} from '../../../../../../packages/presentation/contracts/studio-model.mjs';

// The environment workspace (environment-workspace.mjs and the hook in components/studio/environment-workspace.tsx).
// Old Admin's Miljöer page, environment editor and Material page are gone; new Admin's scene pages have their own tests.
const require=createRequire(import.meta.url),{transformSync}=require('esbuild');
function fixture({dirty=false}={}){
  const project=addDealer(createSeedProject(),'nora','Nora');
  const studion={...defaultPresentationLane('astrid'),id:'studion',label:'Studion'},lounge={...defaultPresentationLane('nora'),id:'lounge',label:'Loungen'};
  project.lanes=[studion,lounge];
  const asset=(id,role)=>({schemaVersion:1,id,role,label:id,sha256:'0'.repeat(64),size:1,contentType:'image/png',pathname:'x',width:1920,height:1080});
  project.layerAssets=[asset('bg-1','background'),asset('bg-2','background'),asset('table-1','table'),asset('pic-1','illustration')];
  project.layerAssetTrash=[{asset:asset('old','table'),archivedAt:'2026-10-28T00:00:00.000Z'}];
  const catalog={source:'registered',administration:{operators:[{id:'north',name:'North',slug:'north-casino',archivedAt:null},{id:'south',name:'South',slug:'south',archivedAt:null}],rooms:[
    {id:'kvall',name:'Kvällsbord',operatorId:'north',compositionId:'studion',state:'live',game:'blackjack',published:true},
    {id:'paus',name:'Pausbord',operatorId:'north',compositionId:'studion',state:'paused',game:'roulette'},
    {id:'gammal',name:'Gammalt',operatorId:'north',compositionId:'studion',state:'archived'}]}};
  const base=structuredClone(project);
  return {data:{catalog,project,inventory:{videos:[]}},base,status:'ready',busy:false,dirty,error:'',notice:'',conflicts:[],stale:false,
    load(){},edit(){},save(){},compare(){},registered(){},savedRemote(){},setChildBusy(){},keepDraft(){},discard(){}};
}

test('the editor helpers list only active uses and count material by kind',()=>{
  const {data}=fixture();
  assert.deepEqual(environmentWorkspace.environmentRooms(data.catalog,'studion').map(row=>[row.id,row.state,row.game,row.href]),
    [['kvall','live','blackjack','/admin/rooms/kvall?flik=utseende'],['paus','paused','roulette','/admin/rooms/paus?flik=utseende']]);
  assert.deepEqual(environmentWorkspace.environmentRooms(data.catalog,''),[]);
  assert.deepEqual(environmentWorkspace.environmentCounts(data.project),{miljoer:2,material:3,bakgrund:2,bordsgrafik:1,arkiverat:1});
  assert.equal(adminNavigation.environmentHref('a b'),'/admin/scenes?composition=a+b');
  assert.equal(adminNavigation.materialHref('okänt'),'/admin/material?filter=bakgrund');
});

test('an upload in the environment editor holds every navigation that would unmount it until it finishes',()=>{
  const target=new EventTarget(),blocked=[];
  const release=environmentWorkspace.holdNavigationDuringUpload(target,message=>blocked.push(message));
  for(const href of ['/admin/scenes','/admin/dealers','/admin/material?filter=bakgrund']){
    const event=new CustomEvent('studio:before-navigate',{cancelable:true,detail:{href}});target.dispatchEvent(event);
    assert.equal(event.defaultPrevented,true,href);
  }
  assert.deepEqual(blocked,Array(3).fill(environmentWorkspace.UPLOAD_NAVIGATION_MESSAGE));
  const unload=new Event('beforeunload',{cancelable:true});target.dispatchEvent(unload);assert.equal(unload.defaultPrevented,true,'a reload asks first');
  release();
  const after=new CustomEvent('studio:before-navigate',{cancelable:true,detail:{href:'/admin/dealers'}});target.dispatchEvent(after);
  assert.equal(after.defaultPrevented,false,'a finished upload leaves navigation free');
  // The workspace hook holds navigation exactly while a child (upload or publication) is busy.
  const hook=readFileSync(new URL('../../components/studio/environment-workspace.tsx',import.meta.url),'utf8');
  assert.match(hook,/useEffect\(\(\)=>childBusy\?holdNavigationDuringUpload\(window,setError\):undefined,\[childBusy\]\)/);
});

// The real workspace hook with minimal hooks: effects run after each render when their dependencies change.
function workspaceHook(){
  const slots=[],effects=[],loads=[],saves=[];let cursor=0,effectCursor=0;
  const hooks={useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];},
    useRef(initial){const i=cursor++;return slots[i]??={current:initial};},
    useCallback(fn,deps){const i=cursor++,previous=slots[i];if(previous&&deps.every((value,index)=>Object.is(value,previous.deps[index])))return previous.fn;slots[i]={fn,deps};return fn;},
    useEffect(fn,deps){const i=effectCursor++,previous=effects[i];if(!previous||!deps||deps.some((value,index)=>!Object.is(value,previous.deps[index]))){previous?.cleanup?.();effects[i]={deps,pending:fn};}}};
  const {project}=fixture().data;
  const client={async load(){loads.push(1);return {catalog:{administration:{operators:[],rooms:[]}},project:structuredClone(project),inventory:{videos:[]}};},
    async save(value){saves.push(value);return {...value,revision:'saved-'+saves.length};}};
  const module={exports:{}},code=transformSync(readFileSync(new URL('../../components/studio/environment-workspace.tsx',import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code;
  runInNewContext(code,{module,exports:module.exports,structuredClone,window:new EventTarget(),AbortController,JSON,require:name=>name==='react'?hooks
    :name.endsWith('connected-studio.mjs')?{createStudioClient:()=>client}:name.endsWith('environment-workspace.mjs')?environmentWorkspace
    :name.endsWith('studio-model.mjs')?{validateProject:value=>value}:name.endsWith('studio-composition.mjs')?{registerCompositionLayer:(base,draft,remote)=>({project:remote,conflicts:[]})}
    :name.endsWith('project-rebase.mjs')?{rebaseProjectDraft:()=>assert.fail('not used')}:assert.fail('Unexpected import '+name)});
  let result,props;
  const render=async next=>{props={...props,...next};cursor=0;effectCursor=0;result=module.exports.useEnvironmentWorkspace(props);
    for(const effect of effects)if(effect?.pending){const fn=effect.pending;effect.pending=null;effect.cleanup=fn();}
    for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));cursor=0;effectCursor=0;result=module.exports.useEnvironmentWorkspace(props);return result;};
  return {render,loads,saves,current:()=>result};
}

test('the environments load only while Miljöer is shown and a page\'s own save does not reload them',async()=>{
  const hook=workspaceHook(),changed=[];
  await hook.render({active:false,refreshKey:'0:a',onChanged:()=>changed.push(1)});
  assert.equal(hook.loads.length,0,'a hidden page never reads the catalog, project or video inventory');
  await hook.render({active:true});assert.equal(hook.loads.length,1);assert.equal(hook.current().status,'ready');
  const {project}=hook.current().data;hook.current().edit({...project,lanes:project.lanes.map(lane=>({...lane,label:lane.label+' 2'}))});
  await hook.render({});assert.equal(hook.current().dirty,true);
  await hook.current().save();await hook.render({});assert.equal(hook.saves.length,1);assert.equal(changed.length,1);
  // Admin answers the announced change with a new refresh key: the saved page already holds that revision.
  await hook.render({refreshKey:'1:a'});assert.equal(hook.loads.length,1,'no reload right after its own save');
  assert.equal(hook.current().data.project.revision,'saved-1');
  // A change from another page still reloads a clean page.
  await hook.render({refreshKey:'2:a'});assert.equal(hook.loads.length,2);
});
