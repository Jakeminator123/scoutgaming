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
    ['/admin/admin/api','/admin/system?flik=integration'],['/admin/players','/admin/accounts?flik=spelare'],['/admin-app/admin/admin/players','/admin/accounts?flik=spelare'],
    ['/admin/system?flik=spelare#invite','/admin/accounts?flik=spelare#invite'],['/admin/system?flik=personal','/admin/accounts?flik=personal']]){
    const h=harness('/admin/scenes?operator=company&table=room&dealer=astrid&composition=scene&game=blackjack');
    h.api.navigate(bookmark,true);
    assert.deepEqual(h.native,[{method:'replace',href,allowed:true}],'the native forms never inherit clip-map context: '+bookmark);
  }
  for(const source of ['/admin/accounts?flik=spelare','/admin-app/admin/accounts?flik=personal','/admin-app/admin/system?flik=integration']){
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

// Dealerns sida Klipp (facket, uppladdningen, Spara och publicera) provas i test/admin/dealer-slot.test.mjs och
// test/admin/dealer-release.test.mjs. Gamla klippkartan och importassistenten är borttagna.
