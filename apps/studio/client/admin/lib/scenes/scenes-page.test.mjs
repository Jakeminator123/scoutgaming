import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import * as adminNavigation from '../../../../../../packages/navigation/admin-navigation.mjs';
import {adminDocumentHref} from '../../../../../../packages/navigation/admin-workspace-routes.mjs';
import * as environmentWorkspace from '../environment-workspace.mjs';
import * as v3Environments from './v3-environments.mjs';
import {compositionUses} from '../connected-studio.mjs';
import {createSeedProject,defaultPresentationLane,addDealer} from '../../../../../../packages/presentation/contracts/studio-model.mjs';

// The real Miljöer page (scenes-page.tsx), its environment editor (environment-editor.tsx) and the Material page
// (material-page.tsx) with the real kit, rendered on the server. Leaves with their own reads (material library,
// placement editor, preview, lobbybild, card picture) are stubbed with the props they receive; the draft workspace is a fixed value.
const require=createRequire(import.meta.url),React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{transformSync}=require('esbuild');
const h=React.createElement;
const compile=(url,resolve)=>{const module={exports:{}};runInNewContext(transformSync(readFileSync(url,'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code,
  {module,exports:module.exports,URLSearchParams,URL,structuredClone,require:resolve});return module.exports;};
// Admin's own navigation (lib/admin-navigation.ts) over the navigation package: it leaves out the Arkiverat filter.
const clientNavigation=compile(new URL('../admin-navigation.ts',import.meta.url),name=>name.endsWith('packages/navigation/admin-navigation.mjs')?adminNavigation:require(name));
function page({search='',workspace,pathname='/admin/scenes'}){
  const query=new URLSearchParams(search),navigated=[];
  const navigation={__esModule:true,default:({href,children,className,...rest})=>h('a',{href,className,'aria-current':rest['aria-current'],role:rest.role},children),
    navigate:(href)=>navigated.push(href),usePathname:()=>pathname,useSearchParams:()=>query};
  const ui={},uiUrl=name=>new URL('../../components/ui/'+name+'.tsx',import.meta.url);
  const uiRequire=name=>name.endsWith('runtime/navigation')?navigation:name.endsWith('lib/admin-navigation')?clientNavigation:name.startsWith('./')?(ui[name]??=compile(uiUrl(name.slice(2)),uiRequire)):require(name);
  const stub=tag=>props=>h('section',{[tag]:JSON.stringify(Object.fromEntries(Object.entries(props).filter(([,value])=>typeof value!=='function'&&typeof value!=='object'||Array.isArray(value)&&value.every(item=>typeof item==='string'))))});
  const panels=[],hookCalls=[],deletes=[];
  const shared=name=>name==='react'||name.startsWith('react/')?require(name):name.endsWith('runtime/navigation')?navigation:name.startsWith('../ui/')?uiRequire('./'+name.slice(6))
    :name==='../../lib/admin-navigation'?clientNavigation:name==='../../lib/environment-workspace.mjs'?environmentWorkspace:name==='../../lib/connected-studio.mjs'?{compositionUses,readSharedWorkspace:()=>workspace.data??null,subscribeSharedWorkspace:()=>()=>{}}
    :name==='./environment-workspace'?{useEnvironmentWorkspace:args=>{hookCalls.push(args);return workspace;}}
    :name==='../../lib/scenes/v3-environments.mjs'?v3Environments
    :name==='./v3-environments'?{V3EnvironmentList:props=>h('section',{'data-v3-environments':props.dealers.map(row=>row.id).join(','),'data-active':String(props.active)}),
      V3VersionReference:props=>h('section',{'data-v3-reference':props.dealerId+'/'+props.versionId,'data-lane':props.lane.id})}
    :name==='./v3-materials'?{V3MaterialSection:props=>h('section',{'data-v3-material':props.role,'data-dealers':props.dealers.map(row=>row.id).join(','),'data-disabled':String(props.disabled)})}
    :name==='../../../../components/studio-types'?{activeStudioDealers:project=>project.dealers}:null;
  const editor=compile(new URL('../../components/studio/environment-editor.tsx',import.meta.url),name=>shared(name)??(name==='./environment-picture'?{EnvironmentPicture:stub('data-picture')}
    :name==='./studio-composition-panel'?{StudioCompositionPanel:props=>{panels.push(props);return h('section',{'data-layers':props.compositionId,'data-game':props.game,'data-in-environment':String(props.inEnvironment),'data-dealer':props.dealerId});}}
    :name==='./saved-scene-preview'?{SavedScenePreview:stub('data-preview')}:name==='./delete-dialog'?{DeleteButton:props=>{deletes.push(props);return h('button',{'data-delete':props.target.id,disabled:props.disabled});}}
    :name==='./room-settings-warning'?compile(new URL('../../components/studio/room-settings-warning.tsx',import.meta.url),shared):name==='lucide-react'?require(name):assert.fail('Unexpected import '+name)));
  const scenes=compile(new URL('../../components/studio/scenes-page.tsx',import.meta.url),name=>shared(name)??(name==='./environment-editor'?editor
    :name==='./dealer-identity-portrait'?{DealerFaces:()=>null}
    :name==='./scene-cover'?{SceneCover:props=>h('span',{'data-cover':props.lane.id})}
    :name==='../../../../components/lane-editor'?{addLane:(project,id,label,dealer)=>({...project,lanes:[...project.lanes,{...defaultPresentationLane(dealer),id,label}]}),newCompositionId:()=>'ny-miljo'}
    :name==='lucide-react'?require(name):assert.fail('Unexpected import '+name)));
  const material=compile(new URL('../../components/studio/material-page.tsx',import.meta.url),name=>shared(name)??(name==='./registered-material-library'?{RegisteredMaterialLibrary:stub('data-library')}:assert.fail('Unexpected import '+name)));
  const html=pathname==='/admin/material'
    ?renderToStaticMarkup(h(material.MaterialPage,{filter:query.get('filter'),game:query.get('game'),visible:true,blocked:Boolean(workspace.blocked),onChanged(){},refreshKey:'0'}))
    :renderToStaticMarkup(h(scenes.ScenesPage,{compositionId:query.get('composition')??'',game:query.get('game'),operator:query.get('operator'),table:query.get('table'),
      dealer:query.get('dealer'),version:query.get('version'),visible:true,blocked:false,onChanged(){},refreshKey:'0'}));
  return {html,panels,navigated,hookCalls,deletes};
}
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
const hrefs=html=>[...html.matchAll(/href="([^"]+)"/g)].map(match=>match[1].replaceAll('&amp;','&'));

test('Miljöer lists cards that open each environment in its editor and links to Material for the files',()=>{
  const {html}=page({workspace:fixture()});
  assert.match(html,/<h1[^>]*>Miljöer<\/h1>/);
  assert.doesNotMatch(html,/aria-label="Flikar"/,'Miljöer has no tab row: Material is its own page');
  assert.ok(hrefs(html).includes('/admin/scenes?composition=studion'));assert.ok(hrefs(html).includes('/admin/scenes?composition=lounge'));
  assert.ok(hrefs(html).includes('/admin/material?filter=bakgrund'),'the note points at Material');
  assert.match(html,/3 filer/,'the note counts backgrounds and tables, never a lobbybild');
  assert.match(html,/data-cover="studion"/);assert.match(html,/>2 spelbord</,'archived tables are not uses');assert.match(html,/>Oanvänd</);
  assert.match(html,/>Ny miljö</);
  // Measured environments (V3, per dealer) come first; the free-placed ones (V2) follow under Äldre miljöer.
  assert.match(html,/data-v3-environments="astrid,nora"/);
  assert.ok(html.indexOf('data-v3-environments')<html.indexOf('>Äldre miljöer (V2, fritt placerade)<'),'V3 before Äldre miljöer');
  assert.ok(html.indexOf('>Äldre miljöer (V2, fritt placerade)<')<html.indexOf('data-cover="studion"'),'the V2 cards sit under Äldre miljöer');
  assert.match(html,/>Ny äldre miljö</);
  assert.doesNotMatch(html,/Scenmall|ingen papperskorg|Sceneditor|Spelbord och publicering|Bakgrunder<|Papperskorg<|Miljöer och material|Miljöbild|miljöbild/);
  // Retired bookmarks redirect once to the new pages; the new addresses are canonical.
  assert.equal(adminDocumentHref('/admin/scenes?tab=mallar&composition=studion&dealer=nora'),'/admin/scenes?composition=studion&dealer=nora');
  assert.equal(adminDocumentHref('/admin/scenes?tab=miljoer&composition=studion'),'/admin/scenes?composition=studion');
  assert.equal(adminDocumentHref('/admin/scenes?tab=bakgrunder&game=roulette'),'/admin/material?filter=bakgrund&game=roulette');
  assert.equal(adminDocumentHref('/admin/scenes?tab=bordsgrafik'),'/admin/material?filter=bordsgrafik');
  assert.equal(adminDocumentHref('/admin/scenes?tab=papperskorg'),'/admin/material?filter=arkiverat');
  assert.equal(adminDocumentHref('/admin/scenes?tab=material&filter=bakgrund'),'/admin/material?filter=bakgrund');
  assert.equal(adminDocumentHref('/admin/scenes?tab=material&filter=stol'),'/admin/material?filter=stol');
  assert.equal(adminDocumentHref('/admin/scenes?tab=material&filter=okänt&room=vip'),'/admin/material?filter=bakgrund&room=vip');
  for(const canonical of ['/admin/scenes','/admin/scenes?composition=studion','/admin/material?filter=bordsgrafik&game=roulette'])assert.equal(adminDocumentHref(canonical),canonical,canonical);
});

test('Material filters Bakgrund, Bordsgrafik and Stol over the existing libraries, with counts from the shared register and no Arkiverat',()=>{
  // Ta bort is one step (Q7): an old filter=arkiverat address lands on Bakgrund, and no library is a trash view.
  for(const [filter,roles,v3] of [[null,['background'],['background']],['bakgrund',['background'],['background']],['bordsgrafik',['table'],['table']],
    ['stol',[],['chair']],['arkiverat',['background'],['background']]]){
    const {html}=page({pathname:'/admin/material',search:filter?'filter='+filter:'',workspace:fixture()});
    assert.match(html,/<h1[^>]*>Material<\/h1>/);
    const chips=[...html.matchAll(/<a href="([^"]+)"[^>]*aria-current="page"[^>]*>(Bakgrund|Bordsgrafik|Stol|Arkiverat)/g)];
    assert.equal(chips.length,1);assert.equal(chips[0][2],{bakgrund:'Bakgrund',bordsgrafik:'Bordsgrafik',stol:'Stol',arkiverat:'Bakgrund'}[filter??'bakgrund']);
    const libraries=[...html.matchAll(/data-library="([^"]+)"/g)].map(match=>JSON.parse(match[1].replaceAll('&quot;','"')));
    assert.deepEqual(libraries.map(row=>row.role),roles);
    // Measured material (V3) first, the older library under Äldre material; a chair is measured material only.
    const measured=[...html.matchAll(/data-v3-material="([^"]+)"/g)].map(match=>match[1]);
    assert.deepEqual(measured,v3);
    assert.match(html,/data-dealers="astrid,nora"/);
    if(roles.length){assert.ok(html.indexOf('data-v3-material')<html.indexOf('>Äldre material')&&html.indexOf('>Äldre material')<html.indexOf('data-library'));
      assert.match(html,/>Äldre \(V2\)</);}
    if(filter==='stol'){assert.doesNotMatch(html,/>Äldre material/,'a chair has no older library');assert.doesNotMatch(html,/>Stol<span/,'the register counts no chairs, so the chip shows none');}
    assert.ok(libraries.every(row=>row.trashOnly===undefined&&row.base==='/admin/material'));
    assert.doesNotMatch(html,/>Arkiverat<|papperskorg|Miljöer och material/i);
  }
  const {html}=page({pathname:'/admin/material',search:'filter=bakgrund',workspace:fixture()});
  assert.ok(hrefs(html).includes('/admin/material?filter=bordsgrafik'));
  assert.match(html,/>Bakgrund<span[^>]*>2</);
  // A roulette game choice follows the filter links and is said out loud; a clip-map draft locks the libraries.
  const roulette=page({pathname:'/admin/material',search:'filter=bakgrund&game=roulette',workspace:fixture()}).html;
  assert.ok(hrefs(roulette).includes('/admin/material?filter=bordsgrafik&game=roulette'));assert.match(roulette,/passar roulette/);
  const blocked=page({pathname:'/admin/material',search:'filter=bakgrund',workspace:{...fixture(),blocked:true}}).html;
  assert.match(blocked,/osparat utkast/);assert.match(blocked,/&quot;disabled&quot;:true/);
  // Without a shared register the chips carry no counts and nothing is invented.
  const empty=page({pathname:'/admin/material',search:'',workspace:{...fixture(),data:null}}).html;
  assert.doesNotMatch(empty,/>Bakgrund<span/);
  // An unsaved environment draft (announced by Miljöer, which stays mounted) locks the library until it is saved or discarded.
  environmentWorkspace.markEnvironmentDraft(true);
  try{
    const held=page({pathname:'/admin/material',search:'filter=bakgrund',workspace:fixture()}).html;
    assert.match(held,new RegExp(environmentWorkspace.ENVIRONMENT_DRAFT_MESSAGE));assert.match(held,/&quot;disabled&quot;:true/);
  }finally{environmentWorkspace.markEnvironmentDraft(false);}
  assert.equal(environmentWorkspace.readEnvironmentDraft(),false);
  const free=page({pathname:'/admin/material',search:'filter=bakgrund',workspace:fixture()}).html;
  assert.doesNotMatch(free,new RegExp(environmentWorkspace.ENVIRONMENT_DRAFT_MESSAGE));assert.match(free,/&quot;disabled&quot;:false/);
});

test('an environment opens in its own view with Lager och placering, Lobbybild and Används av',()=>{
  const {html,panels}=page({search:'composition=studion',workspace:fixture()});
  assert.match(html,/<h1[^>]*>Studion<\/h1><div[^>]*data-page-status=""[^>]*><span/,"the title is the environment, with its draft state beside it, outside the heading");
  assert.match(html,/>Äldre miljöer</,'the editor names itself an older environment');
  assert.doesNotMatch(html,/data-v3-reference/,'no measured version without one in the address');
  assert.ok(hrefs(html).includes('/admin/scenes'),'one step back to all environments');
  assert.match(html,/>Lobbybild</);assert.doesNotMatch(html,/Miljöbild/);
  assert.match(html,/data-picture="[^"]*laneId&quot;:&quot;studion/);
  // The placement editor keeps its own functions (computer and phone placement, allowed dealers and material).
  assert.equal(panels.length,1);const panel=panels[0];
  assert.equal(panel.inEnvironment,true);assert.equal(panel.compositionId,'studion');assert.equal(panel.dealerId,'astrid');assert.equal(panel.game,'blackjack');
  assert.equal(typeof panel.onEdit,'function');assert.equal(typeof panel.onRegistered,'function');assert.equal(panel.roomChoicesPath,null);
  assert.match(html,/data-preview="[^"]*presentationLaneId&quot;:&quot;studion/,'game testing still uses the saved environment');
  // Används av lists the live and paused tables with links to their editors, where publication happens.
  const used=html.slice(html.indexOf('>Används av<'));
  assert.match(used,/Kvällsbord/);assert.match(used,/Pausbord/);assert.doesNotMatch(used,/Gammalt/);
  assert.ok(hrefs(used).includes('/admin/rooms/kvall?flik=utseende'));assert.ok(hrefs(used).includes('/admin/rooms/paus?flik=utseende'));
  assert.match(used,/>Öppet</);assert.match(used,/>Pausat</);assert.match(used,/Publicera i spelbordet/);
  assert.doesNotMatch(html,/Spelbord och publicering|Publicera sparad placering/);
  const roulette=page({search:'composition=lounge&game=roulette',workspace:fixture()});
  assert.equal(roulette.panels[0].game,'roulette');assert.match(roulette.html,/Inget spelbord använder miljön/);
  assert.match(page({search:'composition=borta',workspace:fixture()}).html,/Miljön finns inte i projektet/);
  // Opened from a measured version (Dealer › Miljö › Öppna i Lager och placering): the version sits above the placement.
  const measured=page({search:'composition=studion&dealer=nora&version=v1',workspace:fixture()}).html;
  assert.match(measured,/data-v3-reference="nora\/v1" data-lane="studion"/);
  assert.ok(measured.indexOf('data-v3-reference')<measured.indexOf('data-layers="studion"'),'the version comes before the placement editor');
  assert.doesNotMatch(page({search:'composition=studion&version=v1',workspace:fixture()}).html,/data-v3-reference/,'a version needs its dealer');
});

test('Används av warns about a table without published game settings, and the environment is deleted from its own view',()=>{
  const workspace=fixture();workspace.data.catalog.administration.rooms[0].settingsMissing=true;
  const {html,deletes,navigated}=page({search:'composition=studion',workspace});
  const used=html.slice(html.indexOf('>Används av<'),html.indexOf('>Ta bort miljön<'));
  assert.match(used,/>Förbereds</);assert.match(used,/data-room-settings-missing/);assert.match(used,/Saknar spelinställningar/);
  assert.ok(hrefs(used).includes('/admin/rooms/kvall?flik=spel'),'the warning links to the table\'s Spelinställningar');
  assert.equal(used.match(/data-room-settings-missing/g).length,1,'only the table without settings warns');
  assert.doesNotMatch(page({search:'composition=studion',workspace:fixture()}).html,/data-room-settings-missing/);
  // Ta bort (Q7): the server's check decides; the button follows the draft and returns to the list.
  assert.equal(deletes.length,1);assert.equal(deletes[0].kind,'composition');assert.equal(deletes[0].name,'Studion');assert.equal(JSON.stringify(deletes[0].target),JSON.stringify({id:'studion'}));assert.equal(deletes[0].disabled,false);
  deletes[0].onDeleted();assert.deepEqual(navigated,['/admin/scenes']);
  assert.equal(page({search:'composition=studion',workspace:fixture({dirty:true})}).deletes[0].disabled,true,'an unsaved draft is saved or discarded first');
});

test('save and discard sit in the editor header and follow the draft; the list keeps one primary button',()=>{
  const clean=page({search:'composition=studion',workspace:fixture()}).html;
  assert.match(clean,/<button[^>]*disabled=""[^>]*>Spara utkast<\/button>/);assert.match(clean,/>Sparat</);
  const dirty=page({search:'composition=studion',workspace:fixture({dirty:true})}).html;
  assert.doesNotMatch(dirty,/<button[^>]*disabled=""[^>]*>Spara utkast<\/button>/);assert.match(dirty,/>Osparat utkast</);
  // R1: Ny miljö is the one primary on a clean list; with a draft, Spara utkast is primary and Ny miljö secondary.
  const primary=html=>[...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].filter(match=>/class="[^"]*bg-sg-lime/.test(match[1])).map(match=>match[2].replace(/<[^>]+>/g,'').trim());
  assert.deepEqual(primary(page({workspace:fixture()}).html),['Ny miljö']);
  assert.deepEqual(primary(page({workspace:fixture({dirty:true})}).html),['Spara utkast']);
});

test('the editor helpers list only active uses and count material by kind',()=>{
  const {data}=fixture();
  assert.deepEqual(environmentWorkspace.environmentRooms(data.catalog,'studion').map(row=>[row.id,row.state,row.game,row.href]),
    [['kvall','live','blackjack','/admin/rooms/kvall?flik=utseende'],['paus','paused','roulette','/admin/rooms/paus?flik=utseende']]);
  assert.deepEqual(environmentWorkspace.environmentRooms(data.catalog,''),[]);
  assert.deepEqual(environmentWorkspace.environmentCounts(data.project),{miljoer:2,material:3,bakgrund:2,bordsgrafik:1,arkiverat:1});
  assert.equal(adminNavigation.environmentHref('a b'),'/admin/scenes?composition=a+b');
  assert.equal(adminNavigation.materialHref('okänt'),'/admin/material?filter=bakgrund');
});

test('a room link (operator and table) keeps the company publication and names the table in the editor',()=>{
  // The links from the partner portal, Beroenden, the company table list and /admin/clips?panel=layers.
  const {html,panels}=page({search:'composition=studion&operator=north&table=kvall&game=blackjack',workspace:fixture()});
  assert.deepEqual([panels[0].inEnvironment,panels[0].operatorId,panels[0].operatorSlug,panels[0].operatorName],[true,'north','north-casino','North']);
  assert.match(html,/Öppnad från spelbordet <strong>Kvällsbord<\/strong> \(North\)/);
  assert.ok(hrefs(html).includes('/admin/rooms?operator=north&table=kvall&composition=studion&game=blackjack'),'the table keeps its own choices');
  // The table only (Beroenden) finds its company; a company without a table still publishes for it.
  assert.equal(page({search:'composition=studion&table=kvall',workspace:fixture()}).panels[0].operatorId,'north');
  const company=page({search:'composition=studion&operator=north',workspace:fixture()});
  assert.equal(company.panels[0].operatorId,'north');assert.match(company.html,/Öppnad för bolaget <strong>North<\/strong>/);
  // A table that uses another environment says so and links there with the same context.
  const other=page({search:'composition=lounge&operator=north&table=paus&game=roulette',workspace:fixture()});
  assert.match(other.html,/Spelbordet använder en annan miljö/);
  assert.ok(hrefs(other.html).includes('/admin/scenes?composition=studion&operator=north&table=paus&game=roulette'));
  // A foreign, archived or unknown table never borrows another; without a company there is no publication.
  for(const search of ['operator=south&table=kvall','table=gammal','table=okand','operator=borta']){
    const view=page({search:'composition=studion&'+search,workspace:fixture()});
    assert.doesNotMatch(view.html,/Öppnad från spelbordet/,search);
  }
  assert.equal(page({search:'composition=studion&operator=south&table=kvall',workspace:fixture()}).panels[0].operatorId,'south');
  for(const search of ['','table=gammal','table=okand','operator=borta'])assert.equal(page({search:'composition=studion&'+search,workspace:fixture()}).panels[0].operatorId,undefined,search);
  // The back link never carries the room context to the list.
  assert.ok(hrefs(html).includes('/admin/scenes'));
  // The room links themselves open this editor with their context.
  assert.equal(adminDocumentHref('/admin/clips?panel=layers&operator=north&table=kvall&composition=studion'),'/admin/scenes?operator=north&table=kvall&composition=studion');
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
  // The page activates the reads whenever it is visible (list and editor); Material has no environment workspace at all.
  for(const search of ['','composition=studion'])assert.equal(page({search,workspace:fixture()}).hookCalls[0].active,true,search);
  assert.equal(page({pathname:'/admin/material',search:'filter=bakgrund',workspace:fixture()}).hookCalls.length,0,'Material never mounts the environment workspace');
});
