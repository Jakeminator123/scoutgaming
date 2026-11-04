import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import * as navigation from '../../../../packages/navigation/admin-navigation.mjs';
import {createEmptyProject,addDealer} from '../../../../packages/presentation/contracts/studio-model.mjs';
import * as coverage from '../../client/admin/lib/dealers/dealer-coverage.mjs';

const require=createRequire(import.meta.url),React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{transformSync}=require('esbuild');

// An Admin component with the real hub primitives, Link rendered as a plain anchor; `stubs` replaces imports by name.
function loadAdmin(file,stubs={}){
  const runtime={__esModule:true,default:props=>React.createElement('a',props),usePathname:()=>'/admin/guide',useSearchParams:()=>new URLSearchParams()};
  const compile=(file,resolve)=>{
    const module={exports:{}};
    runInNewContext(transformSync(readFileSync(new URL(file,import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code,{module,exports:module.exports,
      require:name=>name==='react'?React:name==='react/jsx-runtime'?require(name):name.endsWith('runtime/navigation')?runtime:resolve(name)});
    return module.exports;
  };
  // The hub layout builds on the kit (./kit, ./dialog, ./menu) and the client's packages.
  const clientRequire=createRequire(new URL('../../client/admin/components/ui/hub.tsx',import.meta.url));
  const ui={},uiRequire=name=>name.startsWith('./')?(ui[name]??=compile('../../client/admin/components/ui/'+name.slice(2)+'.tsx',uiRequire)):clientRequire(name);
  const hub=compile('../../client/admin/components/ui/hub.tsx',uiRequire);
  return compile('../../client/admin/components/studio/'+file,name=>Object.hasOwn(stubs,name)?stubs[name]:name==='../ui/hub'?hub:name.startsWith('../ui/')?uiRequire('./'+name.slice('../ui/'.length)):name.endsWith('lib/admin-navigation')?navigation:clientRequire(name));
}
const loadHelp=()=>loadAdmin('admin-help.tsx');

// Hjälp follows the shared menu: every page the menu offers is explained, and only living addresses are linked.
test('Hjälp lists every menu page with its description and links to the user guide and the glossary',()=>{
  const {AdminHelp}=loadHelp();
  const html=renderToStaticMarkup(React.createElement(AdminHelp));
  const hrefs=[...html.matchAll(/href="([^"]+)"/g)].map(match=>match[1].replaceAll('&amp;','&'));
  for(const link of navigation.adminNavigationGroups.flatMap(group=>group.links)){
    assert.ok(hrefs.includes(link.href),link.href);
    assert.ok(typeof link.description==='string'&&link.description.length>0,link.label+' needs a description');
    assert.ok(html.includes(link.description.replace(/&/g,'&amp;')),link.label);
  }
  assert.ok(hrefs.includes('/admin'));assert.ok(hrefs.includes('/admin/material?filter=bakgrund'),'Skapa med AI points at Material');
  assert.ok(hrefs.includes('https://github.com/Jakeminator123/scoutgaming/blob/main/apps/studio/docs/README.md'));
  assert.ok(hrefs.includes('https://github.com/Jakeminator123/scoutgaming/blob/main/docs/TERMINOLOGI.md'));
  assert.equal(hrefs.some(href=>/^\/(?:control|lab)(?:\/|$)|\/admin\/(?:publication|compositions|videos|rehearsal|probe|events|admin\/operators|clips|assets|structure|deletion|drift|ekonomi|players|replies|dealer-agent|dealer-studio|ai\/models|admin\/accounts|admin\/api)(?:[?#]|$)/.test(href)),false,'no retired addresses');
  for(const tab of navigation.adminSystemTabs)assert.ok(html.includes(tab.label),'the System tabs are explained: '+tab.label);
  assert.match(html,/<h1[^>]*>Hjälp<\/h1>/);
});

test('company bookmarks keep working and Hjälp describes the current company tabs',()=>{
  assert.equal(navigation.adminTabId('company',null),'spelbord');
  assert.equal(navigation.adminTabId('company','okand'),'spelbord');
  assert.equal(navigation.adminTabId('company','constructor'),'spelbord','an inherited key is no alias');
  for(const [old,tab] of [['utseende','spelbord'],['spelare','spelbord'],['integration','spelbord'],['journal','installningar'],['tilldelning','versioner'],['team','team'],['versioner','versioner']])
    assert.equal(navigation.adminTabId('company',old),tab,old);
  // Aliases are per page: System keeps Integration; its old account tabs are redirected to Konton, so here they fall back.
  assert.equal(navigation.adminTabId('system','integration'),'integration');assert.equal(navigation.adminTabId('system','spelare'),'drift');
  assert.equal(navigation.adminTabId('accounts','personal'),'personal');assert.equal(navigation.adminTabId('accounts',null),'spelare');
  // The dealer nav: Studio and Landningar became Miljö.
  for(const [old,tab] of [['studio','miljo'],['landningar','miljo'],['klipp','klipp'],['tal','tal'],['okand','klipp']])assert.equal(navigation.adminTabId('dealer',old),tab,old);
  const {AdminHelp}=loadHelp();
  const html=renderToStaticMarkup(React.createElement(AdminHelp));
  for(const tab of [...navigation.adminCompanyTabs,...navigation.adminAccountTabs,...navigation.adminDealerTabs])assert.ok(html.includes(tab.label),tab.label);
});

// The number of groups and their words are design (docs/design/README.md R4, warned by tools/check-ui-rules.mjs),
// never locked here: the test reads the menu's shape and the address helpers.
test('every menu group has links, every link is a distinct Admin address and the start page comes first',()=>{
  for(const group of navigation.adminNavigationGroups)assert.ok(group.links.length>0,group.id);
  const hrefs=navigation.adminMenuLinks.map(link=>link.href);
  assert.equal(new Set(hrefs).size,hrefs.length,'no address appears twice');
  assert.ok(hrefs.every(href=>href.startsWith('/admin')),'every link stays in Admin');
  assert.equal(hrefs[0],'/admin','the start page is the first link');
  assert.equal(navigation.environmentHref('a b',{dealer:'d'}),'/admin/scenes?composition=a+b&dealer=d');
  assert.equal(navigation.environmentHref(),'/admin/scenes');
  assert.equal(navigation.materialHref('okänt'),'/admin/material?filter=bakgrund');
  assert.equal(navigation.materialHref('bordsgrafik',{game:'roulette'}),'/admin/material?filter=bordsgrafik&game=roulette');
});

test('Hjälp describes the current dealer workflow',()=>{
  const {AdminHelp}=loadHelp();
  const html=renderToStaticMarkup(React.createElement(AdminHelp));
  for(const step of navigation.adminDealerSteps)assert.ok(html.includes(step),step);
});

const room=(id,extra={})=>({id,name:id,operatorId:'north',game:'blackjack',compositionId:'c',laneId:'g',state:'live',published:true,playable:true,dealerIds:[],dealers:[],dealerSource:'published',playUrl:null,...extra});
// The shape createStudioClient().load() returns: two dealers without clips, one playable, two unplayable and one archived spelbord.
const workspace=()=>({inventory:{videos:[]},project:addDealer(addDealer(createEmptyProject(),'dragan','Dragan'),'elin','Elin'),
  catalog:{source:'registered',administration:{revisions:{project:'p',administration:'a'},dealers:[],compositions:[],
    operators:[{id:'north',name:'North',slug:'north',status:'active',archivedAt:null,packageRevision:1}],
    rooms:[room('open'),room('paused',{state:'pending',playable:false}),room('draft',{published:false,playable:false}),room('gone',{state:'archived',playable:false})]}}});
const never=()=>({load:()=>new Promise(()=>{})});
const stubs={'../../lib/connected-studio.mjs':{createStudioClient:never,readSharedWorkspace:()=>null,subscribeSharedWorkspace:()=>()=>{}},'../../lib/dealers/dealer-coverage.mjs':coverage};

test('the menu counts dealers missing clips and spelbord that cannot be played, from the catalog',()=>{
  assert.deepEqual(coverage.adminMenuCounts(workspace()),{'/admin/dealers':2,'/admin/companies':2});
  assert.deepEqual(coverage.adminMenuCounts(null),{});
  const {StudioMenu,StudioSidebar}=loadAdmin('studio-sidebar.tsx',{...stubs,'next/link':{__esModule:true,default:'a'},'next/navigation':{usePathname:()=>'/admin'},
    './admin-logout':{AdminLogout:()=>null},'./theme-toggle':{ThemeToggle:()=>null}});
  const html=renderToStaticMarkup(React.createElement(StudioMenu,{counts:coverage.adminMenuCounts(workspace())}));
  const link=href=>html.match(new RegExp('<a [^>]*href="'+href+'"[^>]*>.*?</a>'))?.[0]??'';
  assert.match(link('/admin/dealers'),/aria-label="Dealers, 2 dealers saknar klipp"/);
  assert.match(link('/admin/companies'),/aria-label="Bolag och spelbord, 2 spelbord är inte spelbara"/);
  // The first group is the start page and renders without a label; the other groups show theirs, in order.
  assert.deepEqual([...html.matchAll(/class="studio-nav-label">([^<]+)</g)].map(match=>match[1]),navigation.adminNavigationGroups.slice(1).map(group=>group.label));
  assert.match(html,/<a href="\/admin" title="Översikt" aria-current="page">/);assert.equal((html.match(/aria-current="page"/g)??[]).length,1,'exactly one current entry');
  for(const href of navigation.adminMenuLinks.map(row=>row.href))assert.ok(link(href),href+' is in the menu');
  // Nothing waits: no counter. Before the catalog is read the menu shows none either.
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(StudioMenu,{counts:{'/admin/dealers':0,'/admin/companies':0}})),/\d+ (?:dealers saknar klipp|spelbord är inte spelbara)/);
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(StudioSidebar,{})),/\d+ (?:dealers saknar klipp|spelbord är inte spelbara)/);
});

// #676: the menu loaded the catalog, the project and the videos itself (and again after each save), so every
// Admin page read them three times. It now counts from what the pages read or saved, and requests nothing.
test('the menu counters follow the pages\' own reads and saves without loading anything themselves',async()=>{
  const connected=await import('../../client/admin/lib/connected-studio.mjs');
  const own=[],listeners=new Set();
  // The menu's hooks as on a mounted page: effects run at once, store listeners are kept.
  const hooks={...React,useEffect:effect=>{effect();},useState:value=>[typeof value==='function'?value():value,()=>{}],
    useSyncExternalStore:(subscribe,read)=>{listeners.add(subscribe);return read();}};
  const spy={...connected,createStudioClient:options=>{const client=connected.createStudioClient(options);return {...client,load:signal=>{own.push('load');return client.load(signal);}};}};
  const file=new URL('../../client/admin/components/studio/studio-sidebar.tsx',import.meta.url),fileRequire=createRequire(file),module={exports:{}};
  runInNewContext(transformSync(readFileSync(file,'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code,{module,exports:module.exports,AbortController,
    fetch:async url=>{own.push(String(url));throw Error('the menu requests nothing');},
    require:name=>name==='react'?hooks:name.endsWith('lib/connected-studio.mjs')?spy:name.endsWith('lib/dealers/dealer-coverage.mjs')?coverage:name.endsWith('lib/admin-navigation')?navigation:
      name==='./admin-logout'?{AdminLogout:()=>null}:name==='./theme-toggle'?{ThemeToggle:()=>null}:name==='next/link'?{__esModule:true,default:'a'}:name==='next/navigation'?{usePathname:()=>'/admin'}:fileRequire(name)});
  const counts=()=>module.exports.StudioSidebar({}).props.counts;
  assert.deepEqual(counts(),{},'nothing read yet: no counters');
  let changes=0;const unsubscribe=[...listeners].map(subscribe=>subscribe(()=>{changes+=1;}));
  const fixture=workspace();fixture.catalog.administration.revisions.project=fixture.project.revision;
  const pageReads=[],responses={'/admin/_data/catalog':fixture.catalog,'/studio/api/project':{project:fixture.project},'/studio/api/videos':fixture.inventory};
  const fetchImpl=async(url,init={})=>{pageReads.push((init.method??'GET')+' '+url);
    const body=init.method==='PUT'?{project:addDealer(createEmptyProject(),'dragan','Dragan')}:responses[url];return {ok:true,status:200,json:async()=>body};};
  // A page reads the workspace once; the menu counts from that read.
  await connected.createStudioClient({fetchImpl}).load();
  assert.deepEqual(counts(),{'/admin/dealers':2,'/admin/companies':2});
  // A saved change (one dealer left) updates the counter without another read.
  await connected.createStudioClient({fetchImpl}).save(fixture.project);
  assert.deepEqual(counts(),{'/admin/dealers':1,'/admin/companies':2});
  // Bolag och spelbord re-reads its catalog after a change; the menu follows that catalog.
  const rooms=fixture.catalog.administration.rooms.map(room=>room.id==='paused'?{...room,state:'live',playable:true}:room);
  connected.shareWorkspace({catalog:{...fixture.catalog,administration:{...fixture.catalog.administration,rooms}}});
  assert.deepEqual(counts(),{'/admin/dealers':1,'/admin/companies':1});
  assert.equal(changes,3,'the menu is told about each read and save');
  assert.deepEqual(pageReads,['GET /admin/_data/catalog','GET /studio/api/project','GET /studio/api/videos','PUT /studio/api/project']);
  assert.deepEqual(own,[],'the menu makes no catalog, project or video requests of its own');
  for(const stop of unsubscribe)stop();
});

// The header link itself is rendered in client/admin/lib/service-navigation.test.mjs.
test('the retired System lobby bookmark opens Drift and Hjälp describes the current System tabs',()=>{
  assert.equal(navigation.adminTabId('system','lobby'),'drift','an old lobby bookmark lands on Drift');
  const html=renderToStaticMarkup(React.createElement(loadHelp().AdminHelp));
  for(const tab of navigation.adminSystemTabs)assert.ok(html.includes(tab.label),tab.label);
});
