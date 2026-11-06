import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {transformSync} from 'esbuild';
import {studioHistory, studioHistoryBootstrap} from '../../lib/studio-history.mjs';
import {themeModeBootstrap} from '../../lib/theme-mode.mjs';

// Studio's history owner (lib/studio-history.mjs) and the root layout's bootstrap. Old Admin's navigation and its
// Svarsbibliotek fixture are gone with old Admin.
const require=createRequire(import.meta.url);
const origin='https://lab-history.fixture.invalid';
const shared={operator:'fixture-operator',table:'fixture-room',composition:'fixture-scene',game:'roulette'};
const query=dealer=>new URLSearchParams({...shared,dealer,view:'speech'}).toString();
test('one document owner keeps capture until subscription and guard release, including remount',()=>{
  const window=new EventTarget(),url=new URL(origin+'/admin/replies?'+query('astrid')),attached=new Map();let state={foreign:'keep'},notices=0;
  const add=window.addEventListener.bind(window),remove=window.removeEventListener.bind(window);
  window.addEventListener=(name,listener,options)=>{attached.set(name,(attached.get(name)??0)+1);add(name,listener,options);};
  window.removeEventListener=(name,listener,options)=>{attached.set(name,attached.get(name)-1);remove(name,listener,options);};
  Object.assign(window,{location:url,history:{get state(){return state;},replaceState(value){state=structuredClone(value);}}});
  const owner=studioHistory(window);assert.equal(studioHistory(window),owner);
  for(let i=0;i<2;i++){
    const unsubscribe=owner.subscribe(()=>notices++),release=owner.guardTraversal(()=>true);
    assert.equal(attached.get('popstate'),1);assert.equal(attached.get('hashchange'),1);assert.equal(state.foreign,'keep');
    window.dispatchEvent(new Event('popstate'));assert.equal(notices,i+1);
    unsubscribe();assert.equal(attached.get('popstate'),1);release();assert.equal(attached.get('popstate'),0);assert.equal(attached.get('hashchange'),0);
  }
});
test('last consumer release/remount during compensation retains the accepted entry and settles cleanup',()=>{
  for(const remount of [false,true]){
    const window=new EventTarget(),entries=[{href:origin+'/admin/clips?dealer=astrid',state:null}],queue=[];let index=0;
    const location={get href(){return entries[index].href;},get pathname(){return new URL(this.href).pathname;},get search(){return new URL(this.href).search;},get hash(){return new URL(this.href).hash;}};
    const history={get state(){return entries[index].state;},replaceState(state,unused,href=location.href){entries[index]={state:structuredClone(state),href:new URL(href,location.href).href};},pushState(state,unused,href){const target=new URL(href,location.href).href;entries.splice(index+1);entries.push({state:structuredClone(state),href:target});index++;},go(delta){queue.push(delta);}};
    Object.assign(window,{history,location});const owner=studioHistory(window);
    const step=()=>{index+=queue.shift();window.dispatchEvent(new Event('popstate'));};
    let release=owner.guardTraversal(()=>false),unsubscribe=owner.subscribe(()=>{});
    owner.push('?dealer=vera');owner.push('?dealer=mei');const before=structuredClone(entries);
    history.go(-1);step();assert.equal(owner.snapshotHref(),'/admin/clips?dealer=mei');
    unsubscribe();release();
    if(remount){release=owner.guardTraversal(()=>false);unsubscribe=owner.subscribe(()=>{});}
    step();assert.equal(index,2);assert.equal(owner.isRestoring(),false);assert.deepEqual(entries,before);assert.deepEqual(queue,[]);
    if(remount){unsubscribe();release();}
    history.go(-1);step();assert.equal(index,1);assert.deepEqual(queue,[],'released guards must not veto later history');
  }
});

test('actual root layout installs the inert history proxy before Next hydration',async()=>{
  const source=readFileSync(new URL('../../app/layout.tsx',import.meta.url),'utf8');
  const code=transformSync(source,{loader:'tsx',format:'cjs',jsx:'automatic'}).code,module={exports:{}};
  runInNewContext(code,{module,exports:module.exports,process:{env:{}},require:name=>name==='next/headers'?{headers:async()=>new Headers()}:name==='next/font/local'?()=>({variable:'fixture-font'}):name==='next/script'?()=>null:name==='@/lib/studio-history.mjs'?{studioHistoryBootstrap}:name==='@/lib/theme-mode.mjs'?{themeModeBootstrap}:name.endsWith('.css')?{}:require(name)});
  const all=node=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(all):[node,...all(node.props?.children)];
  const child={type:'main',props:{children:'current-page'}},tree=all(await module.exports.default({children:child}));
  assert.ok(tree.includes(child),'the root layout keeps the active page directly');
  const script=tree.find(node=>node.props?.id==='sg-history');
  assert.equal(script?.props.strategy,'beforeInteractive');assert.equal(script?.props.dangerouslySetInnerHTML.__html,studioHistoryBootstrap);
  // A plain <script> in <head> runs while the HTML is parsed; next/script queues inline content until Next boots.
  const head=tree.find(node=>node.type==='head'),mode=all(head?.props.children).find(node=>node.props?.id==='sg-theme');
  assert.equal(mode?.type,'script','the mode script is a plain script element in <head>');assert.equal(mode.props.strategy,undefined);
  assert.equal(mode.props.dangerouslySetInnerHTML.__html,themeModeBootstrap,'the shared mode is set before the first paint');
  const window=new EventTarget();let observed=0;
  runInNewContext(studioHistoryBootstrap,{window,Symbol});runInNewContext(studioHistoryBootstrap,{window,Symbol});
  assert.equal(window[Symbol.for('scout.studio-history')].handler,null);
  window.addEventListener('popstate',()=>observed++);window.dispatchEvent(new Event('popstate'));assert.equal(observed,1,'inactive proxy leaves other listeners alone');
});
