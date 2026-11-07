import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {transformSync} from 'esbuild';
import * as routing from './admin-routing.mjs';
import * as studioHistory from '../../lib/studio-history.mjs';

const require=createRequire(import.meta.url);
const runtime=transformSync(readFileSync(new URL('./navigation.tsx',import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code;
// Each component compiles once per file; every mount still evaluates it in a fresh context.
const compiledComponents=new Map();
const compiledComponent=url=>{
  const key=String(url);
  if(!compiledComponents.has(key))compiledComponents.set(key,transformSync(readFileSync(url,'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code);
  return compiledComponents.get(key);
};
const eventTarget=()=>{
  const listeners=new Map();
  return {addEventListener(type,listener){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(listener);},
    removeEventListener(type,listener){listeners.get(type)?.delete(listener);},
    dispatchEvent(event){for(const listener of listeners.get(event.type)??[])listener(event);return !event.defaultPrevented;}};
};
function harness(href='/admin',state=null){
  const origin='https://admin.fixture.invalid',entries=[{href,state:structuredClone(state)}],queue=[],native=[],notices=[],observed=[];
  let index=0,url=new URL(href,origin);
  const window=eventTarget();
  const location={get pathname(){return url.pathname;},get search(){return url.search;},get hash(){return url.hash;},get href(){return url.href;},origin,
    assign(href){native.push({method:'assign',href,allowed:window.dispatchEvent(new Event('beforeunload',{cancelable:true}))});},
    replace(href){native.push({method:'replace',href,allowed:window.dispatchEvent(new Event('beforeunload',{cancelable:true}))});}};
  const write=(state,href=url.href)=>({href:new URL(href,url).pathname+new URL(href,url).search+new URL(href,url).hash,state:structuredClone(state)});
  const history={get state(){return entries[index].state;},get length(){return entries.length;},
    pushState(state,unused,href){entries.splice(index+1);entries.push(write(state,href));index++;url=new URL(href??url.href,url);},
    replaceState(state,unused,href){entries[index]=write(state,href);url=new URL(href??url.href,url);},
    go(delta){queue.push(delta);}};
  Object.assign(window,{history,location,confirm:()=>assert.fail('unexpected confirmation')});
  const module={exports:{}};
  runInNewContext(runtime,{window,history,location,CustomEvent,URL,URLSearchParams,crypto:globalThis.crypto,module,exports:module.exports,
    require:name=>name==='react'?{useSyncExternalStore(subscribe,getSnapshot){const subscriber={value:getSnapshot(),notifications:0};observed.push(subscriber);subscribe(()=>{subscriber.value=getSnapshot();subscriber.notifications++;notices.push(location.href);});return subscriber.value;}}:name==='./admin-routing.mjs'?routing:name==='../../lib/studio-history.mjs'?studioHistory:require(name)});
  module.exports.usePathname();
  const step=()=>{const delta=queue.shift();if(delta===undefined)return false;if(index+delta>=0&&index+delta<entries.length){index+=delta;url=new URL(entries[index].href,origin);const event=new Event('popstate');event.state=history.state;window.dispatchEvent(event);}return true;};
  const flush=()=>{let steps=0;while(step())assert.ok(++steps<20,'restoration must settle');};
  return {api:module.exports,window,history,location,native,notices,observed,step,flush,
    go(delta){history.go(delta);flush();},index:()=>index,snapshot:()=>structuredClone(entries),paths:()=>entries.map(row=>row.href)};
}
function fourEntries(){const h=harness();for(const path of ['/admin/scenes','/admin/dealers','/admin/dealers/dragan'])assert.equal(h.api.navigate(path),true);return h;}

test('approved pushes, replacements, Back and Forward retain the normal stack',()=>{
  const h=fourEntries(),before=h.snapshot();h.go(-2);assert.equal(h.location.pathname,'/admin/scenes');h.go(1);assert.equal(h.location.pathname,'/admin/dealers');
  assert.deepEqual(h.snapshot(),before);assert.equal(h.notices.length,5);
  h.api.navigate('/admin/companies?tab=spelbord',true);assert.equal(h.history.length,4);h.go(1);assert.equal(h.location.pathname,'/admin/dealers/dragan');
  h.go(-1);assert.equal(h.location.pathname,'/admin/companies');assert.equal(h.location.search,'?tab=spelbord');
});
for(const {name,start,delta} of [{name:'Back with a forward stack',start:2,delta:-1},{name:'Forward',start:1,delta:1},{name:'multiple steps Back',start:3,delta:-3}]){
  test(`vetoed ${name} restores the same entry without truncation or duplicates`,()=>{
    const h=fourEntries();h.go(start-3);const before=h.snapshot(),notices=h.notices.length;let prompts=0;
    h.window.addEventListener('scout:navigate',event=>{prompts++;event.preventDefault();});
    for(let attempt=0;attempt<3;attempt++){h.go(delta);assert.equal(h.index(),start);assert.deepEqual(h.snapshot(),before);}
    assert.equal(prompts,3,'compensating popstate must not ask the guards again');assert.equal(h.notices.length,notices,'veto must not unmount the draft');
  });
}

test('a rejected push or replacement creates no history entry',()=>{
  const h=fourEntries(),before=h.snapshot();h.window.addEventListener('scout:navigate',event=>event.preventDefault());
  assert.equal(h.api.navigate('/admin/material?filter=bordsgrafik'),false);assert.equal(h.api.navigate('/admin/material?filter=bordsgrafik',true),false);assert.deepEqual(h.snapshot(),before);
});

test('Admin Link href and ordinary click carry the same room context for every click mode',()=>{
  const start='/admin/dealers/nora?operator=alpha&table=room-a&composition=scene-a&game=blackjack';
  const href='/admin/dealers/nora?flik=klipp&tool=import#files';
  const expected='/admin/dealers/nora?flik=klipp&tool=import&operator=alpha&table=room-a&composition=scene-a&game=blackjack#files';
  for(const mode of [{},{ctrlKey:true},{metaKey:true},{button:1},{target:'_blank'}]){
    const h=harness(start),link=h.api.default({href,...(mode.target?{target:mode.target}:{})});
    assert.equal(link.props.href,expected);
    const event={button:0,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...mode};
    link.props.onClick(event);
    const ordinary=Object.keys(mode).length===0;
    assert.equal(event.defaultPrevented,ordinary);
    assert.equal(h.location.pathname+h.location.search+h.location.hash,ordinary?expected:start);
  }
});

test('Admin Link follows accepted context updates and respects explicit rooms and non-dealer destinations',()=>{
  const h=harness('/admin/dealers/nora?operator=alpha&table=room-a&composition=scene-a&game=blackjack');
  const link=href=>h.api.default({href}).props.href;
  assert.equal(link('/admin/dealers/elin?operator=beta&table=room-b'),'/admin/dealers/elin?operator=beta&table=room-b');
  assert.equal(link('/admin/material?filter=bakgrund'),'/admin/material?filter=bakgrund');
  assert.equal(link('https://outside.invalid/admin/dealers/elin'),'https://outside.invalid/admin/dealers/elin');
  link('/admin/dealers/elin');
  const querySubscriber=h.observed.at(-1);
  h.api.navigate('/admin/dealers/nora?operator=alpha&table=room-c&composition=scene-c',true);
  assert.equal(querySubscriber.notifications,1,'a mounted link must rerender when its inherited context changes');
  // The context follows the same dealer's tabs only; another dealer opens on its own (Jakob 2026-11-05).
  assert.equal(link('/admin/dealers/nora?flik=tal'),'/admin/dealers/nora?flik=tal&operator=alpha&table=room-c&composition=scene-c');
  assert.equal(link('/admin/dealers/elin'),'/admin/dealers/elin');
});

test('replaceContext keeps another consumer state and the index across a veto',()=>{
  const h=harness('/admin/dealers/dragan',{next:{tree:['kept']},custom:'keep'}),first=h.snapshot()[0];
  h.api.replaceContext('/admin/dealers/dragan?table=room-a#draft');const context=h.snapshot()[0];
  assert.deepEqual(context.state.next,first.state.next);assert.equal(context.state.custom,'keep');assert.equal(h.history.length,1);
  h.api.navigate('/admin/dealers/dragan?table=room-a#draft',true);assert.equal(h.history.state.custom,'keep');assert.deepEqual(h.history.state.next,first.state.next);
  h.api.navigate('/admin/scenes');h.go(-1);let prompts=0;h.window.addEventListener('scout:navigate',event=>{prompts++;event.preventDefault();});
  const before=h.snapshot();h.go(1);assert.deepEqual(h.snapshot(),before);assert.equal(h.location.pathname,'/admin/dealers/dragan');assert.equal(h.location.search,'?table=room-a');assert.equal(h.location.hash,'#draft');assert.equal(prompts,1);
  h.api.replaceContext('/admin/dealers/dragan?table=room-a#updated');assert.equal(h.history.state.custom,'keep');
});

test('context replacement waits for compensation and clicks cannot truncate the pending forward stack',()=>{
  const h=fourEntries();h.go(-1);h.api.replaceContext('/admin/dealers?dealer=astrid');let blocked=true;h.window.addEventListener('scout:navigate',event=>{if(blocked)event.preventDefault();});
  const before=h.snapshot();h.history.go(-1);h.step();assert.equal(h.index(),1);
  assert.equal(h.api.usePathname(),'/admin/dealers','a draft rerender must retain the accepted route during asynchronous compensation');
  assert.equal(h.api.useSearchParams().toString(),'dealer=astrid','the accepted query must also survive the compensation window');
  h.api.replaceContext('/admin/dealers?dealer=dragan');assert.equal(h.api.navigate('/admin'),false);assert.deepEqual(h.snapshot(),before);
  h.flush();assert.equal(h.observed.at(-1).value,'?dealer=dragan','an existing query subscriber must receive the deferred context after compensation');assert.equal(h.observed.at(-1).notifications,1);assert.equal(h.index(),2);assert.equal(h.location.search,'?dealer=dragan');assert.equal(h.history.length,4);assert.deepEqual(h.snapshot()[3],before[3]);
  blocked=false;h.go(1);assert.equal(h.location.pathname,'/admin/dealers/dragan');
});

test('an unindexed entry uses the bounded fallback, retains the draft and leaves forward entries intact',()=>{
  const h=harness('/admin',{other:'A'});h.history.pushState({foreign:'older entry'},'','/admin/scenes');h.api.navigate('/admin/dealers');h.api.navigate('/admin/dealers/dragan');h.go(-1);
  const before=h.snapshot();let prompts=0;h.window.addEventListener('scout:navigate',event=>{prompts++;event.preventDefault();});h.go(-1);
  assert.equal(h.location.pathname,'/admin/dealers');assert.equal(h.history.length,4);assert.equal(h.index(),1);
  assert.deepEqual(h.snapshot().slice(2),before.slice(2));assert.equal(prompts,1);
  assert.equal(h.paths()[1],'/admin/dealers','the unknown destination is replaced because History API has no direction/index');
});

test('non-record history.state keeps its original type and value through context and route replacement',()=>{
  for(const state of ['foreign state',42,['array state'],new Map([['key','value']]),new Date('2026-01-01')]){
    const h=harness('/admin',state);assert.deepEqual(h.history.state,state);h.api.replaceContext('/admin?dealer=dragan');assert.deepEqual(h.history.state,state);
    h.api.navigate('/admin/scenes',true);assert.deepEqual(h.history.state,state);assert.equal(h.history.length,1);
  }
});

test('retired bookmarks replace themselves with the page that replaced them and keep their selection',()=>{
  const h=harness('/admin/assets?tab=tables&game=roulette#library');
  assert.equal(h.api.navigate('/admin/assets?tab=tables&game=roulette#library',true),true);
  assert.equal(h.history.length,1);assert.equal(h.location.pathname,'/admin/material');
  assert.equal(h.location.search,'?filter=bordsgrafik&game=roulette');assert.equal(h.location.hash,'#library');assert.deepEqual(h.native,[]);
  const dependency=harness('/admin/deletion?operator=north&table=room-1#resource-room-726f6f6d2d31');
  assert.equal(dependency.api.navigate('/admin/structure?operator=north&table=room-1#resource-room-726f6f6d2d31',true),true);
  assert.deepEqual(dependency.native,[{method:'replace',href:'/admin/system?flik=beroenden&operator=north&table=room-1#resource-room-726f6f6d2d31',allowed:true}],'the dependency overview is a System tab, entered as a document');
  assert.equal(dependency.history.length,1);
  const link=harness('/admin/dealers/saga?flik=klipp');
  assert.equal(link.api.previewHref('/admin/deletion?operator=north'),'/admin/system?flik=beroenden&operator=north','links to the retired page resolve to System');
  assert.equal(link.api.previewHref('/admin/clips?dealer=saga&panel=room'),'/admin/dealers/saga?flik=tal');
  assert.equal(link.api.navigate('/admin/clips?dealer=saga&panel=room'),true);
  assert.equal(link.location.pathname,'/admin/dealers/saga');assert.equal(link.location.search,'?flik=tal','the dealer sits in the path, never in the query');
  assert.deepEqual(link.native,[]);
});

test('System native forms use document navigation and their beforeunload guard from every Admin page',()=>{
  for(const page of ['/admin','/admin/dealers/dragan','/admin/companies/a','/admin/rooms/room-a'])for(const [source,target] of [[page,'/admin/system'],['/admin/system',page]]){
    const h=harness(source);h.window.addEventListener('beforeunload',event=>event.preventDefault());const before=h.snapshot();
    assert.equal(h.api.navigate(target),true);assert.equal(h.api.navigate(target,true),true);
    assert.deepEqual(h.native,[{method:'assign',href:target,allowed:false},{method:'replace',href:target,allowed:false}]);assert.deepEqual(h.snapshot(),before);
  }
});

// System and Konton host the native administration forms (Drift, Integration, Spelarkonton, Scoutgamings personal).
for(const route of ['/admin/accounts?flik=personal','/admin/system?flik=integration','/admin/accounts?flik=spelare','/admin/system?flik=drift']){
  test(`native tab ${route} uses document entries in both directions, including replacement`,()=>{
    for(const [source,target] of [['/admin/scenes',route],[route,'/admin/scenes']]){
      const h=harness(source);h.window.addEventListener('beforeunload',event=>event.preventDefault());const before=h.snapshot();
      assert.equal(h.api.navigate(target),true);assert.equal(h.api.navigate(target,true),true);
      assert.deepEqual(h.native,[{method:'assign',href:target,allowed:false},{method:'replace',href:target,allowed:false}]);
      assert.deepEqual(h.snapshot(),before,'document navigation must not create same-document entries for Back/Forward');
      assert.equal(h.notices.length,0,'the SPA must not hide the current form before its native guard runs');
    }
  });
}

test('a tool on a Next page changes only the query in place; another path is a document load through the same guards',t=>{
  // Nya Admins verktygsyta slår på att varje sida är ett eget dokument (components/admin/tool-surface.tsx).
  routing.enableAdminDocuments();t.after(()=>routing.enableAdminDocuments(false));
  const page='/admin/dealers/dragan';
  const h=harness(page);
  assert.equal(h.api.navigate(page+'?panel=intake'),true);
  assert.equal(h.location.search,'?panel=intake');
  assert.deepEqual(h.native,[],'the query stays in the page');
  assert.equal(h.api.navigate('/admin/scenes'),true);
  assert.equal(h.native.length,1);
  assert.equal(h.native[0].method,'assign');
  assert.equal(h.native[0].href,'/admin/scenes');
  const guarded=harness(page);
  guarded.window.addEventListener('scout:navigate',event=>event.preventDefault());
  assert.equal(guarded.api.navigate('/admin/scenes'),false);
  assert.deepEqual(guarded.native,[],'a veto stops the load');
});

test('native service navigation canonicalizes account bookmarks into Konton and System and preserves context and destination fragments',()=>{
  for(const [bookmark,href] of [['/admin/admin/players?tab=users#invite','/admin/accounts?flik=spelare&tab=users#invite'],['/admin/admin/accounts#invite','/admin/accounts?flik=personal#invite'],
    ['/admin/admin/api','/admin/system?flik=integration'],['/admin/players','/admin/accounts?flik=spelare'],['/studio/admin/admin/players','/admin/accounts?flik=spelare'],
    ['/admin/system?flik=spelare#invite','/admin/accounts?flik=spelare#invite'],['/admin/system?flik=personal','/admin/accounts?flik=personal']]){
    const h=harness('/admin/scenes?operator=company&table=room&dealer=astrid&composition=scene&game=blackjack');
    h.api.navigate(bookmark,true);
    assert.deepEqual(h.native,[{method:'replace',href,allowed:true}],'the native forms never inherit clip-map context: '+bookmark);
  }
  for(const source of ['/admin/accounts?flik=spelare','/studio/admin/accounts?flik=personal','/studio/admin/system?flik=integration']){
    const h=harness(source+'&operator=company&dealer=astrid');h.api.navigate('/admin/dealers/nora?flik=klipp&game=roulette#library');
    assert.deepEqual(h.native,[{method:'assign',href:'/admin/dealers/nora?flik=klipp&game=roulette#library',allowed:true}],'leaving the native forms passes no room context to a dealer, and never a query dealer');
    const material=harness(source+'&operator=company&dealer=astrid');material.api.navigate('/admin/material?filter=bordsgrafik&game=roulette#library');
    assert.deepEqual(material.native,[{method:'assign',href:'/admin/material?filter=bordsgrafik&game=roulette#library',allowed:true}],'Material takes no room context');
  }
});

test('existing navigation vetoes cancel native service pushes and replacements before beforeunload',()=>{
  for(const guard of ['studio:before-navigate','scout:navigate'])for(const route of ['/admin/accounts?flik=personal','/admin/system?flik=integration','/admin/accounts?flik=spelare','/admin/admin/accounts']){
    for(const [source,target] of [['/admin/scenes',route],[route.startsWith('/admin/admin/')?'/admin/accounts?flik=personal':route,'/admin/scenes']]){
      const h=harness(source),before=h.snapshot();let prompts=0,unloads=0;
      h.window.addEventListener(guard,event=>{prompts++;event.preventDefault();});
      h.window.addEventListener('beforeunload',()=>unloads++);
      assert.equal(h.api.navigate(target),false);assert.equal(h.api.navigate(target,true),false);
      assert.equal(prompts,2);assert.equal(unloads,0);assert.deepEqual(h.native,[]);assert.deepEqual(h.snapshot(),before);assert.equal(h.notices.length,0);
    }
  }
});

test('switching System tabs keeps visited native forms in the document with normal SPA Back and Forward',()=>{
  const h=harness('/admin/system?flik=agenter');let unloads=0;h.window.addEventListener('beforeunload',event=>{unloads++;event.preventDefault();});
  // Old Drift, Struktur and API bookmarks resolve to System tabs and stay in the same document.
  for(const route of ['/admin/system?flik=drift','/admin/structure','/admin/admin/api','/admin/system?flik=beroenden'])assert.equal(h.api.navigate(route),true);
  assert.deepEqual(h.paths(),['agenter','drift','beroenden','integration','beroenden'].map(tab=>'/admin/system?flik='+tab));
  const before=h.snapshot();h.go(-2);assert.equal(new URLSearchParams(h.location.search).get('flik'),'beroenden');
  h.go(1);assert.equal(h.location.pathname,'/admin/system');assert.equal(new URLSearchParams(h.location.search).get('flik'),'integration');
  assert.deepEqual(h.snapshot(),before);assert.deepEqual(h.native,[]);assert.equal(unloads,0,'no document unload while the forms stay mounted');
  // Ekonomi moved to Konton: both pages keep their native forms mounted, so the switch stays in the same document.
  assert.equal(h.api.navigate('/admin/ekonomi'),true);assert.equal(h.location.pathname,'/admin/accounts');assert.equal(h.location.search,'?flik=spelare');assert.deepEqual(h.native,[]);
});

test('switching Konton tabs keeps visited native forms in the document with normal SPA Back and Forward',()=>{
  const h=harness('/admin/accounts?flik=personal');let unloads=0;h.window.addEventListener('beforeunload',event=>{unloads++;event.preventDefault();});
  for(const route of ['/admin/accounts?flik=spelare','/admin/ekonomi','/admin/admin/accounts'])assert.equal(h.api.navigate(route),true);
  assert.deepEqual(h.paths(),['personal','spelare','spelare','personal'].map(tab=>'/admin/accounts?flik='+tab));
  const before=h.snapshot();h.go(-1);assert.equal(new URLSearchParams(h.location.search).get('flik'),'spelare');
  assert.deepEqual(h.snapshot(),before);assert.deepEqual(h.native,[]);assert.equal(unloads,0,'no document unload while the forms stay mounted');
});

async function mountImport(h){
  const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),componentUrl=new URL('../admin/components/studio/dealer-import-assistant.tsx',import.meta.url),componentRequire=createRequire(componentUrl);
  const catalog={dealers:[{id:'dragan',label:'Dragan'}],limits:{maxFileBytes:134217728,maxFiles:30},provider:{configured:false},slots:[{id:'deal.player.left/box0',label:'Plats 1',eventId:'deal.player.left',situation:'box0',kind:'action',category:'deal'}]};
  const slots=[],effects=[],cleanups=[];let cursor=0,finish;
  const react={...React,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];},
    useRef(initial){return slots[cursor++]??={current:initial};},useEffect(effect,deps){const i=cursor++;if(!slots[i]||deps.some((dep,j)=>dep!==slots[i][j])){slots[i]=deps;effects.push(()=>{cleanups[i]?.();cleanups[i]=effect();});}}};
  const module={exports:{}},code=compiledComponent(componentUrl);
  runInNewContext(code,{module,exports:module.exports,AbortController,URL,URLSearchParams,crypto:globalThis.crypto,window:h.window,document:eventTarget(),setTimeout,
    fetch:async path=>Response.json(path.endsWith('/api/videos')?{uploadMode:'private-client-blob'}:catalog),
    require:name=>name==='react'?react:name.includes('upload-native-video.mjs')?{uploadNativeVideo:()=>assert.fail('no real upload')}
      :name.includes('media-upload-batch.mjs')?{uploadMediaBatch:(prepared,{onChange})=>new Promise(resolve=>{finish=()=>{for(const {row} of prepared)onChange(row.id,{state:'saved'});resolve(prepared.length);};})}:componentRequire(name)});
  const render=()=>{cursor=0;return module.exports.DealerImportAssistant({requestedDealerId:'dragan'});};
  const all=(node,predicate)=>!node||typeof node!=='object'?[]:[...(predicate(node)?[node]:[]),...React.Children.toArray(node.props?.children).flatMap(child=>all(child,predicate))];
  const nodes=predicate=>all(render(),predicate),settle=async()=>{for(let i=0;i<4;i++){render();for(const effect of effects.splice(0))effect();await new Promise(resolve=>setImmediate(resolve));}};
  await settle();
  nodes(node=>node.type==='input'&&node.props.type==='file')[0].props.onChange({target:{files:[new File([new Uint8Array(100)],'dragan-box1.mp4',{lastModified:1,type:'video/mp4'})]}});
  nodes(node=>node.props?.['aria-label']==='Fack för dragan-box1.mp4')[0].props.onChange({target:{value:catalog.slots[0].id}});
  nodes(node=>node.props?.['aria-label']==='Bakgrund för dragan-box1.mp4')[0].props.onChange({target:{value:'green-screen'}});
  nodes(node=>node.type==='button'&&node.props.className==='dealer-import-primary').at(-1).props.onClick();await settle();
  return {html:()=>renderToStaticMarkup(render()),async finish(){assert.equal(typeof finish,'function');finish();await settle();},unmount(){for(const cleanup of cleanups)cleanup?.();}};
}

test('actual pending import files veto Back and Forward before Studio context changes and survive compensation',async()=>{
  const h=fourEntries();h.go(-1);const draft=await mountImport(h);let laterGuardCalls=0;h.window.addEventListener('scout:navigate',()=>laterGuardCalls++);
  try{
    const before=h.snapshot(),notices=h.notices.length;assert.equal(h.window.dispatchEvent(new Event('beforeunload',{cancelable:true})),false);
    for(const delta of [-1,1,-2]){h.go(delta);assert.deepEqual(h.snapshot(),before);assert.equal(h.index(),2);assert.match(draft.html(),/dragan-box1.mp4/);}
    assert.equal(laterGuardCalls,0);assert.equal(h.notices.length,notices);
    await draft.finish();assert.equal(h.window.dispatchEvent(new Event('beforeunload',{cancelable:true})),true);h.go(1);assert.equal(h.location.pathname,'/admin/dealers/dragan');assert.equal(laterGuardCalls,1);
  }finally{draft.unmount();}
});

// Real dealer forms run with independent hook state, just as their mounted parents do.
function mountDealerForm(file,exportName,fetch){
  const React=require('react'),url=new URL('../admin/components/studio/'+file,import.meta.url),localRequire=createRequire(url);
  const slots=[],cleanups=[];let cursor=0,queue=[],tree;
  const changed=(a,b)=>!a||!b||a.length!==b.length||b.some((value,i)=>!Object.is(value,a[i]));
  const hooks={...React,
    useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},
    useRef(initial){return slots[cursor++]??={current:initial};},
    useMemo(fn,deps){const i=cursor++;if(!slots[i]||changed(slots[i].deps,deps))slots[i]={deps,value:fn()};return slots[i].value;},
    useCallback(fn,deps){return hooks.useMemo(()=>fn,deps);},
    useEffect(fn,deps){const i=cursor++;if(changed(slots[i],deps)){slots[i]=deps;queue.push(()=>{cleanups[i]?.();cleanups[i]=fn();});}},
  };
  const module={exports:{}},source=readFileSync(url,'utf8').replace('function DealerSetManager(','export function DealerSetManager(');
  runInNewContext(transformSync(source,{loader:'tsx',format:'cjs',jsx:'automatic'}).code,{module,exports:module.exports,fetch,AbortController,structuredClone,URL,crypto:globalThis.crypto,
    require:name=>name==='react'?hooks:name==='react/jsx-runtime'||name.endsWith('.mjs')?localRequire(name):new Proxy({},{get:(_,key)=>String(key)})});
  const nodes=(node,predicate)=>Array.isArray(node)?node.flatMap(child=>nodes(child,predicate)):!node||typeof node!=='object'?[]:[...(predicate(node)?[node]:[]),...nodes(node.props?.children,predicate)];
  const text=node=>typeof node==='string'?node:Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):'';
  return {render(props){cursor=0;tree=module.exports[exportName](props);for(const effect of queue.splice(0))effect();return tree;},
    nodes:predicate=>nodes(tree,predicate),button:label=>nodes(tree,node=>node.type==='button'&&text(node)===label)[0],
    unmount(){for(const cleanup of cleanups)cleanup?.();}};
}

// The clip map under the dealer nav. The environment (layers and placement) has its own editor under Miljöer since
// 2026-11-04 (scenes-page.test.mjs); the map keeps the clip, speech and settings panels.
async function mountClipMap(h,{forms=false,onDraftControl,lobby,prepare,scenes}={}){
  const React=require('react'),componentUrl=new URL('../admin/components/studio/connected-clip-map.tsx',import.meta.url),componentRequire=createRequire(componentUrl);
  const {createSeedProject,defaultPresentationLane,addDealer}=componentRequire('../../../../../../packages/presentation/contracts/studio-model.mjs');
  const project=addDealer(createSeedProject(),'nora','Nora');
  project.lanes=['a','b'].map(id=>({...defaultPresentationLane('astrid'),id:'scene-'+id}));
  const workspace={project,inventory:{videos:[]},catalog:{administration:{
    operators:['a','b'].map(id=>({id,slug:id,name:id,status:'active',archivedAt:null})),
    rooms:['a','b'].map(id=>({id:'room-'+id,operatorId:id,name:id,game:id==='a'?'blackjack':'roulette',compositionId:'scene-'+id,state:'draft',published:false,dealerIds:['astrid','nora']})),
    dealers:[{id:'astrid'},{id:'nora'}],
  }}};
  prepare?.(workspace);
  // Each mounted map starts without remembered dealer contexts (dealers/dealer-map-context.mjs keeps them per session).
  componentRequire('../../lib/dealers/dealer-map-context.mjs').clearDealerMapContexts();
  const slots=[],effects=[],cleanups=[],saveAttempts=[];let cursor=0,loadCount=0;
  const depsChanged=(before,next)=>!before||next.some((dep,j)=>!Object.is(dep,before[j]));
  const react={...React,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];},
    useRef(initial){return slots[cursor++]??={current:initial};},
    useMemo(factory,deps){const i=cursor++;if(!slots[i]||depsChanged(slots[i].deps,deps))slots[i]={deps,value:factory()};return slots[i].value;},
    useCallback(fn,deps){return react.useMemo(()=>fn,deps);},
    useEffect(effect,deps){const i=cursor++;if(depsChanged(slots[i],deps)){slots[i]=deps;effects.push(()=>{cleanups[i]?.();cleanups[i]=effect();});}}};
  const components=new Proxy({},{get:(_,name)=>name==='__esModule'?false:String(name)});
  const flow={...components,ReactFlowProvider:'FlowProvider',ReactFlow:'Flow',Controls:'Controls',MiniMap:'MiniMap',Background:'Background',BackgroundVariant:{Dots:'dots'},useReactFlow:()=>({setViewport(){}}),
    useNodesState(initial){const [value,setValue]=react.useState(initial);return [value,setValue,()=>{}];}};
  const module={exports:{}},code=compiledComponent(componentUrl);
  runInNewContext(code,{module,exports:module.exports,AbortController,URL,URLSearchParams,structuredClone,location:h.location,window:h.window,document:eventTarget(),
    confirm:()=>assert.fail('ordinary pane navigation must not discard its draft'),
    require:name=>name==='react'?react:name==='@xyflow/react'?flow:name.endsWith('.css')?{}
      :name==='../../../runtime/navigation'?h.api:name==='../../../runtime/admin-routing.mjs'?routing
      :name==='../../lib/connected-studio.mjs'?{...componentRequire(name),clipSlots:forms?componentRequire(name).clipSlots:()=>[],createStudioClient:()=>({load:async()=>{loadCount++;return structuredClone(workspace);},save:async next=>{
        saveAttempts.push(structuredClone(next));
        if(next.revision!==workspace.project.revision)throw Object.assign(new Error('Revision conflict'),{statusCode:409});
        workspace.project=structuredClone({...next,revision:'fixture.scene.saved'});return structuredClone(workspace.project);}})}
      // The kit's classes and dialog: the map's controls stay plain <button> elements here.
      :name==='../../lib/lobby-media.mjs'&&lobby?{...componentRequire(name),...lobby}
      :name.startsWith('../ui/')?{buttonVariants:()=>'',cn:(...parts)=>parts.filter(Boolean).join(' '),Dialog:'Dialog'}
      :name==='lucide-react'||name.startsWith('./')||name==='../../../../components/studio-navigation'||name==='../../../../components/probe-editor'?components:componentRequire(name)});
  const all=(tree,predicate)=>!tree||typeof tree!=='object'?[]:[...(predicate(tree)?[tree]:[]),...React.Children.toArray(tree.props?.children).flatMap(child=>all(child,predicate))];
  // Raw walk that keeps element keys as written (Children.toArray escapes them).
  const raw=(tree,predicate)=>Array.isArray(tree)?tree.flatMap(child=>raw(child,predicate)):!tree||typeof tree!=='object'?[]:[...(predicate(tree)?[tree]:[]),...raw(tree.props?.children,predicate)];
  // entry.tsx keeps the last map route while another page is shown; the route object changes only with its kind or dealer.
  let route=null;
  const mapRoute=()=>{const {page,id}=routing.parseAdminPath(h.location.pathname);
    const next=page==='dealer'?{kind:'dealer',dealerId:id,base:'/admin/dealers/'+encodeURIComponent(id),...(scenes?{scenes}:{})}:null;
    if(next&&(next.kind!==route?.kind||next.dealerId!==route?.dealerId))route=next;return route;};
  let speechPanel=null,personaPanel=null,setPanel=null,formDealer='';
  const personaRequests=[];
  const formFetch=(path,init)=>new Promise(resolve=>personaRequests.push({path,init,resolve}));
  const render=()=>{cursor=0;const element=module.exports.ConnectedClipMap({route:mapRoute(),onDraftControl}).props.children,tree=element.type(element.props);
    assert.equal(all(tree,node=>node.type==='StudioCompositionPanel').length,0,'the environment editor is no map panel');
    if(forms){
      const speech=all(tree,node=>node.type==='StudioSpeechPanel')[0];
      if(!speech||formDealer!==speech.props.dealerId){personaPanel?.unmount();speechPanel?.unmount();personaPanel=speechPanel=null;formDealer=speech?.props.dealerId??'';}
      if(speech){
        speechPanel??=mountDealerForm('studio-speech-panel.tsx','StudioSpeechPanel',formFetch);
        personaPanel??=mountDealerForm('dealer-persona-profile.tsx','DealerPersonaProfile',formFetch);
        const content=speechPanel.render(speech.props),persona=all(content,node=>node.type==='DealerPersonaProfile')[0];
        personaPanel.render(persona.props);
      }
      const settings=all(tree,node=>node.type==='StudioLifecyclePanel')[0];
      if(settings){setPanel??=mountDealerForm('studio-lifecycle-panel.tsx','DealerSetManager',formFetch);setPanel.render({...settings.props,disabled:settings.props.editBlocked});}
      else{setPanel?.unmount();setPanel=null;}
    }
    return tree;};
  const nodes=predicate=>all(render(),predicate),settle=async()=>{for(let i=0;i<5;i++){render();for(const effect of effects.splice(0))effect();await new Promise(resolve=>setImmediate(resolve));}};
  const textWithoutControls=tree=>typeof tree==='string'||typeof tree==='number'?String(tree)
    :!tree||tree.type==='select'?'':React.Children.toArray(tree.props?.children).map(textWithoutControls).join('');
  const one=(matches,description)=>{assert.equal(matches.length,1,description);return matches[0];};
  const select=label=>{
    const named=nodes(node=>node.type==='select'&&node.props['aria-label']===label);
    if(named.length)return one(named,'select labelled '+label);
    const field=one(nodes(node=>node.type==='label'&&textWithoutControls(node)===label),'field labelled '+label);
    return one(all(field,node=>node.type==='select'),'select within '+label);
  };
  const button=label=>one(nodes(node=>node.type==='button'&&(node.props['aria-label']??textWithoutControls(node))===label),'button labelled '+label);
  const link=label=>one(nodes(node=>typeof node.props?.href==='string'&&textWithoutControls(node)===label),'link labelled '+label);
  const follow=async label=>{assert.equal(h.api.navigate(link(label).props.href),true,'link '+label+' is accepted');await settle();};
  // Under Miljöer the dealer is a selection; under the dealer nav it is the path and the map shows it.
  const dealerSelect=()=>nodes(node=>node.type==='select'&&node.props['aria-label']==='Dealer');
  const shownDealer=()=>{const selectors=dealerSelect();if(selectors.length)return one(selectors,'dealer selection').props.value;
    const flow=raw(render(),node=>node.type==='Flow');return flow.length?String(flow[0].key).split(':')[0]:'';};
  await settle();
  return {settle,selection:()=>({operator:select('Bolag').props.value,game:select('Spel').props.value,room:select('Spelbord').props.value,dealer:shownDealer()}),
    forms:{persona:()=>personaPanel,speech:()=>speechPanel,sets:()=>setPanel,requests:personaRequests,
      panel:name=>nodes(node=>node.type===name)[0],button,
      async tab(name){const query=new URLSearchParams(h.location.search);query.set('flik',name);query.delete('panel');assert.equal(h.api.navigate('/admin/dealers/nora?'+query),true);await settle();},
      async answerPersona(ok=true,code='studio_conflict'){const request=personaRequests.at(-1),body=JSON.parse(request.init.body);
        if(ok){workspace.project=structuredClone(workspace.project);workspace.project.dealers.find(row=>row.id===body.dealerId).personaProfile=body.personaProfile;workspace.project.revision='fixture.persona.saved';}
        request.resolve({ok,json:async()=>ok?{project:structuredClone(workspace.project)}:{code}});await settle();},
      saved:()=>structuredClone(workspace.project),loads:()=>loadCount},
    registeredRooms:()=>structuredClone(workspace.catalog.administration.rooms),saves:()=>saveAttempts.length,
    draft:{async save(){const save=button('Spara utkast'),before=saveAttempts.length;assert.equal(Boolean(save.props.disabled),false,'draft save is enabled');
      save.props.onClick();await settle();
      assert.equal(saveAttempts.length,before+1,'one click sends the draft directly');return structuredClone(saveAttempts.at(-1));}},
    async dealer(id){if(dealerSelect().length)select('Dealer').props.onChange({target:{value:id}});else h.api.navigate('/admin/dealers/'+id+'?flik=klipp');await settle();},
    follow,hasDealerSelect:()=>dealerSelect().length>0,
    // A project draft made through Inställningar (the lifecycle panel's onEdit is the map's shared edit), then back to Klipp.
    async editDraft(){
      const tab=async flik=>{const query=new URLSearchParams(h.location.search);query.set('flik',flik);query.delete('panel');assert.equal(h.api.navigate(h.location.pathname+'?'+query),true);await settle();};
      await tab('installningar');
      const panel=one(nodes(node=>node.type==='StudioLifecyclePanel'),'lifecycle panel'),draft=structuredClone(panel.props.project);
      draft.dealers.find(row=>row.id==='nora').label='Nora draft';panel.props.onEdit(draft);await settle();
      await tab('klipp');
    },
    hasDraft:()=>nodes(node=>(node.type==='option'||node.type==='strong')&&node.props.children==='Nora draft').length>0,
    note:()=>nodes(node=>node.type==='p'&&node.props.role==='note').map(node=>textWithoutControls(node)).filter(text=>/tillåten/.test(text)).join(' | '),
    environment:()=>({option:textWithoutControls(one(nodes(node=>node.type==='select'&&node.props['aria-label']==='Scen'),'Scen').props.children[0]),
      link:nodes(node=>typeof node.props?.href==='string'&&/^\/admin\/scenes/.test(node.props.href)).map(node=>textWithoutControls(node))}),
    // Nya Admin: länkarna till Scener i huvudet, och om spelbordsvalet är dolt.
    plain:()=>({links:nodes(node=>node.type==='a'&&/^\/admin\/scenes/.test(node.props?.href??'')).map(node=>[textWithoutControls(node),node.props.href]),
      rooms:one(nodes(node=>node.type==='details'&&node.props.className==='studio-room-context'),'spelbordsvalet').props.hidden}),
    choose:async(label,value)=>{select(label).props.onChange({target:{value}});await settle();},
    unmount(){personaPanel?.unmount();speechPanel?.unmount();setPanel?.unmount();for(const cleanup of cleanups)cleanup?.();}};
}

for(const outcome of ['saved','failed','cancelled'])test(`persona draft survives other tabs without competing category edits, then ${outcome}`,async()=>{
  const h=harness('/admin/dealers/nora?flik=installningar'),map=await mountClipMap(h,{forms:true}),ui=map.forms;
  const staleSettings=ui.panel('StudioLifecyclePanel').props;
  const staleCard=ui.panel('Flow').props.nodes[0].data;
  await ui.tab('tal');
  ui.persona().button('Ändra personlighet').props.onClick();await map.settle();
  const draft='Min personlighet ska vara kvar mellan flikarna.';
  ui.persona().nodes(node=>node.type==='textarea')[0].props.onChange({target:{value:draft}});await map.settle();
  assert.equal(ui.persona().button('Spara personlighet').props.disabled,false);
  await ui.tab('installningar');
  assert.equal(ui.panel('StudioLifecyclePanel').props.blocked,true,'lifecycle writes must also be blocked');
  const input=ui.sets().nodes(node=>node.type==='input'&&node.props.placeholder==='Exempel: PAOW3')[0];
  assert.equal(input.props.disabled,true);input.props.onChange({target:{value:'Competing category'}});await map.settle();
  assert.equal(ui.sets().button('Skapa').props.disabled,true);ui.sets().button('Skapa').props.onClick();
  const changed=structuredClone(staleSettings.project);changed.dealers.find(row=>row.id==='nora').label='Competing edit';staleSettings.onEdit(changed);
  const loads=ui.loads();await staleSettings.onReload();assert.equal(ui.loads(),loads,'an earlier reload callback cannot replace the active form');
  await map.settle();
  assert.equal(ui.panel('StudioLifecyclePanel').props.project.dealers.find(row=>row.id==='nora').label,'Nora','even an earlier callback cannot introduce a competing draft');
  assert.equal(ui.panel('StudioLifecyclePanel').props.project.dealerSets?.length??0,0);
  await ui.tab('klipp');
  assert.ok(ui.panel('Flow').props.nodes.length);assert.ok(ui.panel('Flow').props.nodes.every(node=>node.data.busy),'clip writers reflect the retained speech draft');
  staleCard.onBindNative();staleCard.onUnbind();staleCard.onFile({name:'competing.mp4',type:'video/mp4'});await map.settle();
  assert.equal(ui.requests.length,0,'competing clip actions cannot start work');
  assert.equal(ui.panel('ClipIntakePanel').props.blocked,true);
  await ui.tab('tal');
  assert.equal(ui.persona().nodes(node=>node.type==='textarea')[0].props.value,draft);
  assert.equal(ui.persona().button('Spara personlighet').props.disabled,false,'the owning form keeps its save path');
  if(outcome==='cancelled'){ui.persona().button('Avbryt').props.onClick();await map.settle();}
  else{
    ui.persona().nodes(node=>node.type==='form')[0].props.onSubmit({preventDefault(){}});await map.settle();
    assert.equal(ui.requests.length,1);assert.equal(ui.button('Spara utkast').props.disabled,true);
    const before=h.location.href;const target=new URL(before);target.searchParams.set('flik','installningar');assert.equal(h.api.navigate(target.pathname+target.search),false);assert.equal(h.location.href,before,'pending save prevents navigation');
    const loadsBefore=ui.loads();
    await ui.answerPersona(outcome==='saved');
    if(outcome==='failed'){
      // A stale revision is re-read in place (the form stays open) and the save repeated; the repeat is refused.
      assert.equal(ui.loads(),loadsBefore+1,'a revision conflict re-reads the saved project without leaving the form');
      assert.equal(ui.requests.length,2,'and repeats the save');assert.equal(JSON.parse(ui.requests[1].init.body).expectedRevision,ui.saved().revision);
      assert.equal(ui.persona().nodes(node=>node.type==='textarea')[0].props.value,draft);
      await ui.answerPersona(false,'studio_request_rejected');
      assert.equal(ui.persona().nodes(node=>node.type==='textarea')[0].props.value,draft);
      assert.equal(ui.persona().button('Spara personlighet').props.disabled,false,'a failed request leaves retry available');
      await ui.tab('installningar');assert.equal(ui.panel('StudioLifecyclePanel').props.editBlocked,true);
      await ui.tab('tal');ui.persona().button('Avbryt').props.onClick();await map.settle();
    }else assert.equal(ui.saved().dealers.find(row=>row.id==='nora').personaProfile.persona,draft);
  }
  await ui.tab('installningar');assert.equal(ui.panel('StudioLifecyclePanel').props.editBlocked,false);
  ui.sets().nodes(node=>node.type==='input'&&node.props.placeholder==='Exempel: PAOW3')[0].props.onChange({target:{value:'Allowed category'}});await map.settle();
  assert.equal(ui.sets().button('Skapa').props.disabled,false);ui.sets().button('Skapa').props.onClick();await map.settle();
  assert.equal(ui.button('Spara utkast').props.disabled,false);await map.draft.save();
  assert.equal(ui.saved().dealerSets.at(-1).name,'Allowed category');map.unmount();
});

test('speech draft keeps its own apply and project-save path after reading Settings',async()=>{
  const h=harness('/admin/dealers/nora?flik=installningar'),map=await mountClipMap(h,{forms:true}),ui=map.forms;
  await ui.tab('tal');
  const voice=ui.speech().nodes(node=>node.type==='DealerVoicePicker')[0];
  assert.ok(voice,'the real speech panel supplies its voice form');
  voice.props.onChange({...voice.props.value,provider:'elevenlabs',voiceId:'draft-voice',modelId:'eleven_v3'});await map.settle();
  await ui.tab('installningar');assert.equal(ui.panel('StudioLifecyclePanel').props.editBlocked,true);
  await ui.tab('tal');
  const current=ui.speech().nodes(node=>node.type==='DealerVoicePicker')[0];assert.equal(current.props.value.voiceId,'draft-voice');
  const apply=ui.speech().nodes(node=>node.props?.['data-action']==='stage-profile')[0];assert.equal(apply.props.disabled,false);apply.props.onClick();await map.settle();
  assert.equal(ui.button('Spara utkast').props.disabled,false);await map.draft.save();map.unmount();
});

// Spara och publicera (dealer-release.tsx) saves through the map: one PUT when the draft is unsaved, then the lobby
// media the saved base loop needs, waited out before the tables are compared. The map is then held until the dialog closes.
test('Spara och publicera saves the draft with one PUT, waits for the lobby media and holds the map',async()=>{
  let control=null;const lobbyCalls=[];
  const base={id:'idle-base',sha256:'b'.repeat(64),revision:'idle-r1',classification:{dealerId:'nora'}};
  const lobby={describeLobbyMedia:project=>({status:project.revision==='fixture.scene.saved'?'missing':'current',base,lobby:null,summary:'',action:'',canCreate:true}),
    createLobbyMedia:async(project,source)=>{lobbyCalls.push({revision:project.revision,source:source.id});return {project:{...structuredClone(project),revision:'fixture.lobby.saved'},lobby:{},warnings:[]};}};
  const h=harness('/admin/dealers/nora?flik=klipp'),pane=await mountClipMap(h,{onDraftControl:value=>{control=value;},lobby});
  try{
    assert.equal(control.dealerId,'nora');assert.equal(control.dirty,false);
    await pane.editDraft();
    assert.equal(control.dirty,true);assert.equal(control.unsaved,true,'the header names the clip map as unsaved');assert.equal(control.blockedBy,'','an ordinary draft can be saved and published');
    const steps=[];
    const result=await control.saveForPublish({onStep:step=>steps.push(step.step+':'+step.state)});
    assert.deepEqual(steps,['save:running','save:done','lobby:running','lobby:done']);
    assert.equal(result.ok,true);assert.equal(result.saved,true);assert.equal(result.lobby.state,'created');assert.equal(result.revision,'fixture.lobby.saved');
    assert.equal(pane.saves(),1,'one PUT');
    assert.deepEqual(lobbyCalls,[{revision:'fixture.scene.saved',source:'idle-base'}],'the lobby media are made from the project the PUT returned');
    await pane.settle();
    assert.equal(lobbyCalls.length,1,'the automatic lobby attempt does not start a second one');
    assert.equal(control.dirty,false);assert.equal(control.unsaved,false);
    const again=await control.saveForPublish({});
    assert.equal(again.ok,true);assert.equal(again.saved,false);assert.equal(pane.saves(),1,'a saved draft sends no PUT');
    control.hold(true);await pane.settle();
    assert.equal(pane.forms.button('Spara utkast').props.disabled,true,'the held map takes no saves');
    assert.equal(h.api.navigate('/admin/dealers/nora?flik=tal'),false,'the held map keeps its tab');
    assert.equal(control.blockedBy,'');
    control.hold(false);await pane.settle();
    assert.equal(h.api.navigate('/admin/dealers/nora?flik=tal'),true);
  }finally{pane.unmount();}
});

test('Spara och publicera waits for an open form and names it',async()=>{
  let control=null;
  const h=harness('/admin/dealers/nora?flik=installningar'),map=await mountClipMap(h,{forms:true,onDraftControl:value=>{control=value;}}),ui=map.forms;
  try{
    await ui.tab('tal');
    ui.persona().button('Ändra personlighet').props.onClick();await map.settle();
    ui.persona().nodes(node=>node.type==='textarea')[0].props.onChange({target:{value:'Ett osparat formulär.'}});await map.settle();
    assert.match(control.blockedBy,/Röst och persona/,'an open form blocks the button with its reason');
    const result=await control.saveForPublish({});
    assert.equal(map.saves(),0);assert.equal(result.ok,true,'nothing to save is no failure, but the button never gets here');
  }finally{map.unmount();}
});

// Jakob 2026-11-05: Mannen i blått opened with Kevin V3's environment and table. The map's context belongs to its dealer.
const allowNoraInB=workspace=>{workspace.project.lanes.find(lane=>lane.id==='scene-b').layers.dealer.allowed.push('nora');};
test('a dealer opened after another gets its own environment and table, and its own choice comes back',async()=>{
  const h=harness('/admin/dealers/astrid?flik=klipp'),pane=await mountClipMap(h,{prepare:allowNoraInB});
  try{
    assert.deepEqual(pane.selection(),{operator:'a',game:'blackjack',room:'room-a',dealer:'astrid'},'Astrid opens where she is used');
    await pane.dealer('nora');
    assert.deepEqual(pane.selection(),{operator:'b',game:'roulette',room:'room-b',dealer:'nora'},'Nora gets her own table, not Astrid\'s');
    assert.equal(pane.note(),'','no warning for a context nobody chose');
    await pane.dealer('astrid');await pane.choose('Spelbord','');
    assert.equal(pane.selection().room,'','Astrid\'s own choice');
    await pane.dealer('nora');assert.equal(pane.selection().room,'room-b','Nora keeps her context');
    await pane.dealer('astrid');assert.deepEqual(pane.selection(),{operator:'a',game:'blackjack',room:'',dealer:'astrid'},'Astrid\'s choice is kept for Astrid');
  }finally{pane.unmount();}
});

test('nya Admin: klippkartans huvud väljer bara scen, länkar till Scener och har inget spelbordsval',async()=>{
  const h=harness('/admin/dealers/astrid?flik=klipp'),pane=await mountClipMap(h,{scenes:{list:'/admin/scenes',scene:id=>'/admin/scenes/'+id}});
  try{
    assert.deepEqual(pane.plain(),{links:[['Öppna scenen','/admin/scenes/scene-a']],rooms:true},'Astrid har en scen: länken öppnar den');
    assert.deepEqual(pane.selection(),{operator:'',game:'blackjack',room:'',dealer:'astrid'},'inget spelbord väljs åt användaren, bara spelbordets scen');
    await pane.dealer('nora');
    assert.deepEqual(pane.plain(),{links:[['Till Scener','/admin/scenes']],rooms:true});
  }finally{pane.unmount();}
});

test('a dealer without an environment says Ingen scen än; only a chosen environment that does not allow the dealer warns',async()=>{
  const h=harness('/admin/dealers/astrid?flik=klipp'),pane=await mountClipMap(h);
  try{
    await pane.dealer('nora');
    assert.deepEqual(pane.selection(),{operator:'',game:'blackjack',room:'',dealer:'nora'});
    assert.deepEqual(pane.environment(),{option:'Ingen scen än',link:['Till Miljöer']});
    assert.equal(pane.note(),'');
    await pane.choose('Bolag','b');await pane.choose('Spelbord','room-b');
    assert.match(pane.note(),/Dealern är ännu inte tillåten i det valda spelbordets scen/,'the person chose it: the warning says so');
  }finally{pane.unmount();}
});

test('mounted clip pane reactivation writes the retained full context before Back, Forward and reload',async()=>{
  const h=harness('/admin/dealers/astrid?flik=klipp&operator=b&table=room-b&game=roulette'),pane=await mountClipMap(h);
  try{
    await pane.dealer('nora');assert.equal(h.location.pathname,'/admin/dealers/nora');
    // Nora is used nowhere that allows her: her map opens on her own (empty) context, never on Astrid's company and table.
    assert.deepEqual(pane.selection(),{operator:'',game:'blackjack',room:'',dealer:'nora'});
    h.api.navigate('/admin/dealers/nora?flik=klipp&operator=b&table=room-b&game=roulette');await pane.settle();
    await pane.editDraft();const selection=pane.selection();
    assert.deepEqual(selection,{operator:'b',game:'roulette',room:'room-b',dealer:'nora'});
    h.api.navigate('/admin');await pane.settle();assert.equal(h.location.search,'');assert.ok(pane.hasDraft());
    h.api.navigate('/admin/dealers/nora');await pane.settle();
    const params=new URLSearchParams(h.location.search);
    for(const [key,value] of Object.entries({operator:'b',table:'room-b',composition:'scene-b',game:'roulette'}))assert.equal(params.get(key),value,key);
    assert.equal(params.has('dealer'),false,'the dealer nav keeps its dealer in the path');
    h.go(-1);await pane.settle();assert.equal(h.location.pathname,'/admin');assert.equal(h.location.search,'');
    h.go(1);await pane.settle();assert.deepEqual(pane.selection(),selection);assert.ok(pane.hasDraft());
    const reload=await mountClipMap(harness(h.location.pathname+h.location.search));
    try{assert.deepEqual(reload.selection(),selection);}finally{reload.unmount();}
  }finally{pane.unmount();}
});

test('mounted clip pane keeps room-owned context through accepted query changes and history',async()=>{
  const h=harness('/admin/dealers/astrid?flik=klipp&operator=a&table=room-a&game=blackjack'),pane=await mountClipMap(h);
  try{
    assert.equal(pane.hasDealerSelect(),false,'the dealer nav shows its dealer in the path, never as a selection');
    h.api.navigate('/admin/dealers/nora?flik=klipp&operator=b&table=room-b&game=roulette&category=bank');await pane.settle();
    assert.deepEqual(pane.selection(),{operator:'b',game:'roulette',room:'room-b',dealer:'nora'});
    assert.equal(new URLSearchParams(h.location.search).get('composition'),'scene-b');
    assert.equal(new URLSearchParams(h.location.search).get('category'),'bank');
    const target=h.location.search;
    assert.equal(new URLSearchParams(h.location.search).has('dealer'),false);
    h.go(-1);await pane.settle();assert.deepEqual(pane.selection(),{operator:'a',game:'blackjack',room:'room-a',dealer:'astrid'});
    assert.equal(h.location.pathname,'/admin/dealers/astrid');assert.equal(new URLSearchParams(h.location.search).get('composition'),'scene-a');
    h.go(1);await pane.settle();assert.deepEqual(pane.selection(),{operator:'b',game:'roulette',room:'room-b',dealer:'nora'});assert.equal(h.location.search,target);
  }finally{pane.unmount();}
});
