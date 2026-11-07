import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';

// Taldrift (taldrift-panel.tsx), ett av talverktygen som står kvar oanvända tills talet är beslutat (docs/plans/ADMIN-NY.md).
// Gamla Admins System- och Konton-sidor är borttagna.
const require=createRequire(import.meta.url),React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{transformSync}=require('esbuild');
const marker=name=>Object.defineProperty(()=>null,'name',{value:name});
// Values built inside the vm realm carry its prototypes; compare them as plain data.
const plain=value=>JSON.parse(JSON.stringify(value));
const node=(tree,predicate)=>{
  if(!tree||typeof tree!=='object')return null;
  if(Array.isArray(tree))return tree.map(child=>node(child,predicate)).find(Boolean)??null;
  return predicate(tree)?tree:node(tree.props?.children,predicate);
};
const descendants=tree=>Array.isArray(tree)?tree.flatMap(descendants):tree&&typeof tree==='object'?[tree,...descendants(tree.props?.children)]:[];
const session=()=>({username:'fixture-admin',role:'admin',availableActions:['GET moving-drift','POST moving-drift','GET overview'],gameOrigin:'https://game.invalid'});

// Each component keeps its own hook slots so a page and its panels can be
// rendered side by side; effects run on settle(), like the browser would.
function harness({search='',pathname='/admin/system',data=session(),status=200}={}){
  const requests=[],clients=[],owners=new Map();let active=null,queue=[];
  const owner=key=>owners.get(key)??owners.set(key,{slots:[],effects:[],cursor:0}).get(key);
  const hooks={...React,
    useState(initial){const o=active,i=o.cursor++;if(!(i in o.slots))o.slots[i]=typeof initial==='function'?initial():initial;return [o.slots[i],next=>{o.slots[i]=typeof next==='function'?next(o.slots[i]):next;}];},
    useEffect(effect,deps){const o=active,i=o.cursor++,previous=o.effects[i];if(!previous||deps.some((value,k)=>!Object.is(value,previous[k])))queue.push(()=>{o.effects[i]=deps;effect();});}};
  const markers=Object.fromEntries(['WorkspaceTool','TaldriftPanel','MovingDriftControls','OpenClawWorkspace','NativeAdministration','StudioAdministration','ConnectedEconomy','DealerImportAssistant'].map(name=>[name,marker(name)]));
  class StudioAdminUiError extends Error{constructor(status){super('Serverstatus '+status);this.status=status;}}
  const admin={...markers,StudioAdminUiError,
    studioAdminActor:value=>value&&typeof value.username==='string'&&typeof value.role==='string'?{username:value.username,role:value.role}:null,
    createStudioAdminClient:options=>{const client={options,calls:[],available:()=>true,async request(...args){client.calls.push(args);return {actor:{username:'fixture-admin',role:'admin'},payload:{}};}};clients.push(client);return client;},
    sharedStudioAdminRead:actions=>({actions,async read(){throw Error('no transport in this fixture');},refresh(){}})};
  const context={URL,URLSearchParams,AbortController,Error,location:{origin:'https://admin.invalid',get search(){return search;}},
    fetch:async(path,init)=>{requests.push({path,init});return {ok:status>=200&&status<300,status,json:async()=>typeof data==='function'?data():data};}};
  function compile(file,resolve){
    const module={exports:{}};
    runInNewContext(transformSync(readFileSync(new URL(file,import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code,
      {...context,module,exports:module.exports,require:name=>name==='react'?hooks:name==='react/jsx-runtime'?require(name):resolve(name)});
    return module.exports;
  }
  const navigation={__esModule:true,default:'a',usePathname:()=>pathname,useSearchParams:()=>new URLSearchParams(search)};
  const auth=compile('./admin-session.ts',()=>admin);
  const page=compile('../components/studio/taldrift-panel.tsx',name=>name.includes('admin-session')?auth:admin);
  return {page,requests,clients,markers,
    navigate(next,path=pathname){search=next;pathname=path;},
    render(fn,props={},key=fn.name){const o=owner(key);active=o;o.cursor=0;return fn(props);},
    async settle(){for(let round=0;round<3&&queue.length;round++){const pending=queue;queue=[];for(const run of pending)run();await new Promise(setImmediate);}}};
}
const panelOf=(tree,type)=>node(tree,item=>item.type===type);

test('Taldrift mounts native controls on the freshly read actor, bound to the shown dealer',async()=>{
  const h=harness();
  let panel=h.render(h.page.TaldriftPanel,{dealerId:'paow'});
  assert.ok(node(panel,item=>item.props?.role==='status'));assert.equal(panelOf(panel,h.markers.MovingDriftControls),null);
  await h.settle();
  assert.deepEqual(h.requests.map(row=>row.path),['/admin-app/api/auth/session']);
  const init=h.requests[0].init;assert.equal(init.credentials,'same-origin');assert.equal(init.cache,'no-store');assert.equal(init.redirect,'error');assert.ok(init.signal);
  panel=h.render(h.page.TaldriftPanel,{dealerId:'paow'});
  const controls=panelOf(panel,h.markers.MovingDriftControls);assert.ok(controls,'controls render once the session is verified');
  assert.deepEqual(plain(controls.props.expectedActor),{username:'fixture-admin',role:'admin'});
  assert.equal(h.clients.length,1);const [{options,calls}]=h.clients;
  // Every read names the dealer as ?dealerId=, every write in the body; the command itself is kept.
  await controls.props.client.request('GET','moving-drift',undefined,undefined,undefined);
  await controls.props.client.request('POST','moving-drift',{expectedRevision:0,commandId:'c-1',mode:'off'},undefined,undefined);
  assert.deepEqual(plain(calls.map(([method,action,body,,,query])=>({method,action,body,query}))),[
    {method:'GET',action:'moving-drift',query:{dealerId:'paow'}},
    {method:'POST',action:'moving-drift',body:{expectedRevision:0,commandId:'c-1',mode:'off',dealerId:'paow'}}]);
  assert.equal(controls.props.client.available('GET','moving-drift'),true);
  assert.equal(options.apiBase,'/admin-app/api/admin');assert.equal(options.readIdentity,'response-headers-v1');
  assert.deepEqual(plain(options.availableActions),session().availableActions);
  // Writes preflight a fresh session, as NativeAdministration does; nothing else is contacted.
  await options.session();
  assert.deepEqual(h.requests.map(row=>row.path),['/admin-app/api/auth/session','/admin-app/api/auth/session']);
  assert.equal(node(panel,item=>item.props?.role==='alert'),null);
});

// The panel has no key per dealer, so the same panel instance moves from one dealer to the next.
test('Taldrift binds a new client when the shown dealer changes, so B never reads or writes A',async()=>{
  const h=harness();
  h.render(h.page.TaldriftPanel,{dealerId:'paow'});await h.settle();
  h.render(h.page.TaldriftPanel,{dealerId:'dragan'});await h.settle();
  const controls=panelOf(h.render(h.page.TaldriftPanel,{dealerId:'dragan'}),h.markers.MovingDriftControls);
  assert.equal(h.clients.length,2,'a new dealer reads the session again and gets its own client');
  await controls.props.client.request('GET','moving-drift',undefined,undefined,undefined);
  await controls.props.client.request('POST','moving-drift',{expectedRevision:1,commandId:'c-2',mode:'off'},undefined,undefined);
  assert.deepEqual(plain(h.clients[1].calls.map(([method,,body,,,query])=>({method,body,query}))),[
    {method:'GET',query:{dealerId:'dragan'}},
    {method:'POST',body:{expectedRevision:1,commandId:'c-2',mode:'off',dealerId:'dragan'}}]);
  assert.equal(h.clients[0].calls.length,0,'the first dealer\'s client is not reused');
});

test('Taldrift refuses an unverified session or action list and can retry',async()=>{
  for(const [options,expected] of [
    [{data:{availableActions:['GET moving-drift']}},/Serverstatus 401/],
    [{data:{...session(),availableActions:'GET moving-drift'}},/Serverstatus 503/],
    [{status:401},/Serverstatus 401/],
    [{status:503},/Serverstatus 503/],
  ]){
    const h=harness(options);h.render(h.page.TaldriftPanel);await h.settle();
    const panel=h.render(h.page.TaldriftPanel),alert=node(panel,item=>item.props?.role==='alert');
    assert.ok(alert,JSON.stringify(options));assert.match(renderToStaticMarkup(alert),expected);
    assert.equal(panelOf(panel,h.markers.MovingDriftControls),null);
    node(alert,item=>item.type==='button').props.onClick();h.render(h.page.TaldriftPanel);await h.settle();
    assert.equal(h.requests.length,2,'retry reads the session again');
  }
});
