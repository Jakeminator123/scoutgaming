import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {dirname} from 'node:path';
import {build, transformSync} from 'esbuild';
import {addDealer,createSeedProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {studioHistory, studioHistoryBootstrap} from '../../lib/studio-history.mjs';
import {themeModeBootstrap} from '../../lib/theme-mode.mjs';
import {studioNavigationContextFromQuery, studioNavigationHref} from '../../lib/studio-navigation.mjs';

const require=createRequire(import.meta.url);
const fixtureProject=()=>addDealer(addDealer(createSeedProject(),'elin','Elin'),'lina','Lina');
const browserModule=process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const origin='https://lab-history.fixture.invalid';
const shared={operator:'fixture-operator',table:'fixture-room',composition:'fixture-scene',game:'roulette'};
const query=dealer=>new URLSearchParams({...shared,dealer,view:'speech'}).toString();
// Svarsbiblioteket lives under the dealer's nav: the dealer sits in the path, the room context in the query.
const navPath=dealer=>'/admin/dealers/'+dealer;
const navHref=dealer=>navPath(dealer)+'?flik=tal&'+new URLSearchParams(shared);
const lab=dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const reply=dealerId=>({id:'11111111-1111-4111-8111-111111111111',dealerId,exactText:'Isolated history fixture',language:'sv',createdAt:'2026-10-12T10:20:00.000Z',profileRevision:'a'.repeat(64),revision:1,categories:['player-greeting'],reviewStatus:'pending',media:{audio:{available:false,sha256:'b'.repeat(64),contentType:'audio/wav',size:100},video:{available:false,sha256:'c'.repeat(64),contentType:'video/mp4',size:200}}});
async function withBrowser(run){const {chromium}=await import(pathToFileURL(browserModule).href);const browser=await chromium.launch({headless:true,...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL?{channel:process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL}:{})});try{await run(browser);}finally{await browser.close();}}
const fiveFields=href=>Object.fromEntries([...new URL(href,origin).searchParams].filter(([key])=>key in shared||key==='dealer'));

test('shared Studio navigation retains five selectors and excludes unrelated parameters',()=>{
  const context=studioNavigationContextFromQuery(new URLSearchParams(query('elin')+'&token=secret&unrelated=value'));
  const href=studioNavigationHref('/admin/replies',context);
  assert.equal(new URL(href,origin).pathname,navPath('elin'),'the dealer selector becomes the dealer nav');
  assert.deepEqual(fiveFields(href),shared);assert.equal(new URL(href,origin).searchParams.get('flik'),'tal');
  assert.equal(Object.keys(context).length,5);
});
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

// Actual Admin workspace + its navigation adapter; only unrelated tools and API data are isolated.
let adminSource;
async function adminFixtureSource(){
  return adminSource??=build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';
    import {WorkspaceTool} from './client/admin/components/studio/workspace-tools';
    import {Tabs} from './client/admin/components/ui/hub';
    import {adminDealerTabs} from './client/admin/lib/admin-navigation';
    import {usePathname,useSearchParams,navigate} from './client/runtime/navigation';
    import {studioHistory} from './lib/studio-history.mjs';
    const owner=studioHistory(window),audit=window.__adminAudit={traversals:[]};
    owner.guardTraversal(href=>{queueMicrotask(()=>audit.traversals.push({raw:href,accepted:owner.snapshotHref()}));return true;});
    window.__historyOwner=owner;window.__adminNavigate=navigate;
    // Like the dealer nav (dealer-hub.tsx), the fixture hands the tool the dealer from the path.
    function App(){const path=usePathname(),search=useSearchParams();const dealer=path.match(/^\\/admin\\/dealers\\/([^/]+)$/)?.[1];return <><output data-testid="path">{path}</output><output data-testid="query">{search.toString()}</output><Tabs items={adminDealerTabs} active={search.get('flik')??'tal'}/><WorkspaceTool section="replies" overrides={dealer?{dealer}:{}}/></>;}
    createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:lab,loader:'tsx'},
    bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_LAB_BASE_PATH':'""','process.env.NEXT_PUBLIC_ADMIN_WORKSPACE':'"1"'},
    alias:{react:fileURLToPath(new URL('../../node_modules/react',import.meta.url)),'react-dom':fileURLToPath(new URL('../../node_modules/react-dom',import.meta.url)),'next/navigation':fileURLToPath(new URL('../../client/runtime/navigation.tsx',import.meta.url))},plugins:[{name:'admin-replies-boundaries',setup(builder){
      builder.onResolve({filter:/\.module\.css$/},args=>({path:args.path,namespace:'fixture-css'}));
      builder.onLoad({filter:/.*/,namespace:'fixture-css'},()=>({contents:'export default {}'}));
      builder.onResolve({filter:/^\./},args=>{
        const importer=args.importer.replaceAll('\\','/');
        if(importer.endsWith('/workspace-tools.tsx')&&(args.path.includes('/components/')&&!args.path.endsWith('/control-replies-page')||args.path==='./connected-services'))return{path:args.path,namespace:'unused-admin-tool'};
        if(importer.endsWith('/control-replies-page.tsx')&&['./page-template.mjs','./dealer-video-surface'].includes(args.path))return{path:args.path,namespace:'reply-child'};
      });
      builder.onLoad({filter:/.*/,namespace:'unused-admin-tool'},()=>({contents:'export const DealerMaterialPage=()=>null,AdminPublicationPage=()=>null,ControlActivityPage=()=>null,ControlPreviewPage=()=>null,ControlEventsPage=()=>null,ControlTreePage=()=>null,ControlProbePage=()=>null,ControlVideosPage=()=>null,ControlGuidePage=()=>null,ControlOpenClawChat=()=>null,LabStudio=()=>null,ConnectedServices=()=>null;'}));
      builder.onLoad({filter:/.*/,namespace:'reply-child'},args=>({contents:args.path==='./page-template.mjs'?'export const PageTemplate=props=>props.children;':'export const DealerClipPreview=()=>null;'}));
    }}]}).then(result=>result.outputFiles[0].text);
}
async function openAdminReplies(browser){
  const context=await browser.newContext(),failures=[],reads=[],writes=[],saved=new Map();let hold=false,releaseWrite,startedWrite;
  const started=new Promise(resolve=>{startedWrite=resolve;}),gate=new Promise(resolve=>{releaseWrite=resolve;});
  const current=dealerId=>saved.get(dealerId)??{...reply(dealerId),exactText:'Reply: '+dealerId};
  await context.addInitScript(studioHistoryBootstrap);
  await context.route('**/*',async route=>{try{
    const request=route.request(),url=new URL(request.url());assert.equal(url.origin,origin,'all traffic remains isolated');
    if(request.method()==='PATCH'){
      assert.equal(url.pathname,'/api/replies/'+reply('astrid').id);assert.equal(url.search,'');
      const body=request.postDataJSON();assert.deepEqual(Object.keys(body).sort(),['categories','dealerId','expectedRevision']);writes.push(body);startedWrite();if(hold)await gate;
      const previous=current(body.dealerId);assert.equal(body.expectedRevision,previous.revision);const item={...previous,categories:body.categories,revision:previous.revision+1};saved.set(body.dealerId,item);return route.fulfill({json:{item}});
    }
    assert.equal(request.method(),'GET');
    if(url.pathname==='/fixture.js')return route.fulfill({contentType:'text/javascript',body:await adminFixtureSource()});
    if(url.pathname==='/api/admin/workspace/replies'){assert.equal(url.search,'');return route.fulfill({json:{project:fixtureProject(),videos:{videos:[]},status:{configured:true},operators:[],directory:null,storeAvailable:true}});}
    if(url.pathname==='/api/replies'){
      assert.deepEqual([...url.searchParams.keys()].sort(),url.searchParams.has('category')?['category','dealer']:['dealer']);
      const dealer=url.searchParams.get('dealer'),category=url.searchParams.get('category');reads.push({dealer,category});const item=current(dealer);return route.fulfill({json:{items:[category?{...item,categories:[category]}:item],nextCursor:null}});
    }
    assert.match(url.pathname,/^\/admin\/dealers\/(?:astrid|elin|lina)$/,'documents are the dealer navs');return route.fulfill({contentType:'text/html',body:'<div id="root"></div><script src="/fixture.js"></script>'});
  }catch(error){failures.push(error);await route.fulfill({status:500,body:'Isolated Admin fixture failed'});}});
  const page=await context.newPage();page.setDefaultTimeout(7000);page.on('pageerror',error=>failures.push(error));
  await page.goto(origin+navHref('astrid'));
  const ready=async dealer=>{await page.getByText('Reply: '+dealer,{exact:true}).waitFor();assert.equal(await page.getByLabel('Dealer i svarsbiblioteket').inputValue(),dealer);assert.equal(reads.at(-1).dealer,dealer);assert.equal(await page.getByTestId('path').textContent(),navPath(dealer));};
  try{await ready('astrid');}catch(error){await context.close();throw failures[0]??error;}
  const snapshot=async()=>({...await page.evaluate(()=>({href:location.href,state:history.state,length:history.length})),query:await page.getByTestId('query').textContent(),dealer:await page.getByLabel('Dealer i svarsbiblioteket').inputValue()});
  return {page,reads,writes,ready,snapshot,
    choose:async dealer=>{await page.getByLabel('Dealer i svarsbiblioteket').selectOption(dealer);await ready(dealer);},
    mark:label=>page.evaluate(label=>history.replaceState({...history.state,foreign:{label,keep:['metadata']}},'',location.href),label),
    dirty:()=>page.getByLabel('Vänlig spelare',{exact:true}).check(),
    discard:()=>page.getByRole('button',{name:'Ångra kategorival',exact:true}).click(),
    async saveHeld(){hold=true;await page.getByRole('button',{name:'Spara kategorier',exact:true}).click();await started;},
    async release(){hold=false;releaseWrite();await page.getByText('Kategorierna är sparade.',{exact:true}).waitFor();},
    async close(){releaseWrite();await context.close();assert.deepEqual(failures,[]);}
  };
}

test('Admin Replies guards dirty and in-flight drafts through Back, Forward and multi-step history with actual Admin navigation',{skip:!browserModule},()=>withBrowser(async browser=>{
  for(const mode of ['dirty','saving'])for(const delta of [-1,1,-2]){
    const f=await openAdminReplies(browser);
    try{
      await f.mark('A');const a=await f.snapshot();await f.choose('elin');await f.mark('B');const b=await f.snapshot();await f.choose('lina');await f.mark('C');const c=await f.snapshot();
      const at=delta===1?1:2;if(at===1){await f.page.goBack();await f.page.waitForURL(b.href);await f.ready('elin');}
      await f.dirty();if(mode==='saving')await f.saveHeld();const before=await f.snapshot();
      if(mode==='saving'){assert.equal(await f.page.getByLabel('Dealer i svarsbiblioteket').isDisabled(),true);assert.equal(await f.page.getByLabel('Filtrera svarskategori').isDisabled(),true);}else{await f.page.getByLabel('Dealer i svarsbiblioteket').selectOption('astrid');await f.page.getByLabel('Filtrera svarskategori').selectOption('game-win');}
      // Admin's in-app navigation (menu, navs) asks the editor guard and is refused; a real document navigation meets the browser's guard.
      assert.equal(await f.page.evaluate(()=>window.__adminNavigate('/admin/dealers/astrid?flik=tal')),false,'Admin navigation asks the editor guard before it unmounts a draft or a write');
      await f.page.getByText('Spara eller ångra kategorivalen innan du lämnar svarsbiblioteket.',{exact:true}).waitFor();
      const blockedDocument=f.page.waitForEvent('dialog');f.page.once('dialog',dialog=>dialog.dismiss());
      await f.page.evaluate(()=>{location.assign('/admin/dealers/astrid?flik=tal');});assert.equal((await blockedDocument).type(),'beforeunload','the document guard still runs for a real navigation');
      assert.deepEqual(await f.snapshot(),before);
      for(let attempt=0;attempt<2;attempt++){
        const count=await f.page.evaluate(()=>window.__adminAudit.traversals.length);await f.page.evaluate(delta=>history.go(delta),delta);
        await f.page.waitForFunction(count=>window.__adminAudit.traversals.length>count,count);await f.page.waitForURL(before.href);await f.page.waitForFunction(()=>!window.__historyOwner.isRestoring());
        assert.deepEqual(await f.snapshot(),before,'route, selected dealer, query and foreign history state remain accepted');
      }
      if(mode==='saving'){assert.equal(f.writes.length,1);assert.equal(f.writes[0].dealerId,before.dealer);await f.release();}else{assert.equal(f.writes.length,0);await f.discard();}
      await f.page.evaluate(at=>history.go(-at),at);await f.page.waitForURL(a.href);await f.ready('astrid');assert.deepEqual(await f.snapshot(),{...a,length:c.length});
      for(const entry of [b,c]){await f.page.goForward();await f.page.waitForURL(entry.href);await f.ready(entry.dealer);assert.deepEqual(await f.snapshot(),{...entry,length:c.length});}
    }finally{await f.close();}
  }
}));

test('Admin Replies retains category and room context through filtering, dealer changes, Back/Forward and actual workspace reload',{skip:!browserModule},()=>withBrowser(async browser=>{
  const f=await openAdminReplies(browser);
  try{
    await f.page.getByLabel('Filtrera svarskategori').selectOption('player-question');await f.ready('astrid');await f.choose('elin');const target=f.page.url();
    // The new dealer is the new nav; the room context and the filter follow in the query and every tab link stays in that nav.
    assert.equal(new URL(target).pathname,navPath('elin'));assert.equal(new URL(target).searchParams.get('flik'),'tal');assert.equal(new URL(target).searchParams.get('category'),'player-question');assert.deepEqual(fiveFields(target),shared);
    const links=await f.page.getByRole('navigation',{name:'Flikar',exact:true}).getByRole('link').evaluateAll(links=>links.map(link=>link.href));assert.ok(links.length);
    for(const href of links){assert.equal(new URL(href).pathname,navPath('elin'),href);assert.deepEqual(fiveFields(href),shared,href);}
    await f.page.goBack();await f.ready('astrid');assert.equal(await f.page.getByLabel('Filtrera svarskategori').inputValue(),'player-question');
    await f.page.goForward();await f.page.waitForURL(target);await f.ready('elin');await f.page.reload();await f.ready('elin');
    assert.deepEqual(fiveFields('?'+await f.page.getByTestId('query').textContent()),shared);assert.equal(await f.page.getByLabel('Filtrera svarskategori').inputValue(),'player-question');
    assert.deepEqual(f.reads.at(-1),{dealer:'elin',category:'player-question'});assert.equal(f.writes.length,0);
  }finally{await f.close();}
}));
