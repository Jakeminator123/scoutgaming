import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {createEmptyProject,addDealer,defaultPresentationLane} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import {setTemplateDealers,dealerIdFromName} from './dealer-directory.mjs';
import * as dealerDirectoryLib from './dealer-directory.mjs';
import * as deletion from '../deletion.mjs';
import * as dealerCoverage from './dealer-coverage.mjs';
import * as navigation from '../../../../../../packages/navigation/admin-navigation.mjs';
const require=createRequire(import.meta.url),React=require('react'),{transformSync}=require('esbuild');
// The kit's dialogs and buttons are function components; expand them so their texts and buttons are inspectable.
const expand=node=>{while(node&&typeof node==='object'&&typeof node.type==='function')node=node.type(node.props);return node;};
const nodes=(raw,predicate)=>{const node=expand(raw);return !node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(child=>nodes(child,predicate)):[...(predicate(node)?[node]:[]),...nodes(node.props?.children,predicate)];};
const text=raw=>{const node=expand(raw);return typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):'';};
// Hookless stand-ins for the hub primitives: the harness shares one hook cursor with the directory.
const hub={
  HubPage:({title,intro,actions,children})=>React.createElement('div',null,React.createElement('h1',null,title),intro,actions,children),
  Card:({title,aside,children})=>React.createElement('section',null,title&&React.createElement('h2',null,title),aside,children),
  Chip:({children})=>React.createElement('span',null,children),
  Empty:({title,text})=>React.createElement('div',{role:'status'},React.createElement('h3',null,title),text),
  ActionMenu:({name,actions})=>React.createElement('span',{'aria-label':'Åtgärder för '+name},actions.map(a=>React.createElement('button',{key:a.id,type:'button','data-action':a.id,disabled:Boolean(a.disabled),onClick:a.onSelect},a.label))),
};
const tsx=name=>transformSync(readFileSync(new URL('../../components/'+(name.includes('/')?name:'studio/'+name)+'.tsx',import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code;
function harness(additionalDealers=[],search='?dealer=dragan') {
  let remote={project:addDealer(createEmptyProject(),'dragan','Dragan'),inventory:{videos:[]},catalog:{source:'registered',administration:{operators:[],rooms:[],dealers:[{id:'dragan',name:'Dragan'}]}}};
  for(const dealer of additionalDealers){remote.project=addDealer(remote.project,dealer.id,dealer.label);remote.catalog.administration.dealers.push({id:dealer.id,name:dealer.label});}
  const saves=[],changes=[],navigations=[],toasts=[],slots=[],effects=[],module={exports:{}},dialogModule={exports:{}},kitModule={exports:{}};
  let cursor=0,saveFailure='',readFailure=false,loads=0;
  const props={active:true,onChanged:()=>changes.push(true)};
  const hooks={...React,useState(initial){const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return[slots[index],next=>slots[index]=typeof next==='function'?next(slots[index]):next];},useRef(initial){const index=cursor++;return slots[index]??={current:initial};},useEffect(fn,deps){const index=cursor++;if(!slots[index]||deps.some((dep,i)=>dep!==slots[index].deps[i])){effects.push(()=>{slots[index]?.cleanup?.();slots[index]={deps,cleanup:fn()};});}}};
  const client={load:async()=>{loads++;if(readFailure)throw Error('read unavailable');return structuredClone(remote);},save:async project=>{
    saves.push(project);
    if(saveFailure==='conflict')throw Error('En annan ändring har sparats.');
    remote={...remote,project:{...project,revision:'studio.project.2'}};
    if(saveFailure==='lost')throw Error('lost response');return remote.project;
  }};
  const shared={URLSearchParams,AbortController,structuredClone,window:{addEventListener(){},removeEventListener(){}}};
  // The kit's dialog (ConfirmDialog, Dialog) shares the directory's hook cursor, like the hub stand-ins.
  runInNewContext(tsx('ui/kit'),{...shared,module:kitModule,exports:kitModule.exports,require:name=>name==='react'?hooks:require(name)});
  runInNewContext(tsx('ui/dialog'),{...shared,module:dialogModule,exports:dialogModule.exports,require:name=>name==='react'?hooks:name==='lucide-react'?new Proxy({},{get:()=>()=>null}):name==='./kit'?kitModule.exports:require(name)});
  runInNewContext(tsx('dealer-directory'),{...shared,module,exports:module.exports,require:name=>{
    if(name==='react')return hooks;
    if(name.endsWith('/studio-types'))return {requestJson:async()=>({})};
    if(name==='lucide-react')return new Proxy({},{get:()=>()=>null});
    if(name==='../ui/dialog')return dialogModule.exports;
    if(name==='../ui/kit')return kitModule.exports;
    if(name==='../ui/toast')return{toast:text=>toasts.push(text)};
    if(name.includes('lib/dealers/dealer-directory'))return dealerDirectoryLib;
    if(name.includes('studio-model'))return{addDealer};
    if(name.includes('connected-studio'))return{createStudioClient:()=>client};
    if(name.includes('lib/deletion'))return deletion;
    if(name.includes('runtime/navigation'))return{__esModule:true,default:'a',useSearchParams:()=>new URLSearchParams(search),navigate:href=>navigations.push(href)};
    if(name==='../ui/hub')return hub;
    if(name==='./dealer-identity-portrait')return{DealerAvatar:()=>null};
    // The Ta bort dialog has its own prov (deletion.test.mjs); here it records what the list hands it.
    if(name==='./delete-dialog')return{DeleteDialog:props=>React.createElement('delete-dialog',props)};
    if(name==='./dealer-create-dialog')return{DealerCreateDialog:props=>React.createElement('dealer-create',props)};
    if(name.includes('dealer-coverage'))return dealerCoverage;
    return require(name);
  }});
  const h={props,saves,toasts,changes,navigations,setSaveFailure:value=>saveFailure=value,setReadFailure:value=>readFailure=value,
    patchRemote:change=>{remote=change(structuredClone(remote));},loads:()=>loads,
    render(){cursor=0;return module.exports.DealerDirectory(props);},
    async settle(){for(let i=0;i<5;i++){h.render();while(effects.length)effects.shift()();await new Promise(resolve=>setImmediate(resolve));}},
    // Controls are found by their action id or role in the dialog, never by their words.
    button(action){return nodes(h.render(),node=>node.type==='button'&&node.props['data-action']===action)[0];},
    dialog(){return nodes(h.render(),node=>node.type==='dialog'&&Boolean(node.props.children))[0];},
    removal(){return nodes(h.render(),node=>node.type==='delete-dialog')[0];},
    revision(){return nodes(h.render(),node=>node.type==='dealer-create')[0].props.workspace.project.revision;},
    dialogButton(action){return nodes(h.dialog(),node=>node.type==='button'&&node.props['data-action']===action)[0];},
    /** The confirm button of a ConfirmDialog: the one action that is not its cancel button. */
    confirm(){return nodes(h.dialog(),node=>node.type==='button'&&!('data-dialog-cancel' in node.props))[0];},
    cancel(){return nodes(h.dialog(),node=>node.type==='button'&&'data-dialog-cancel' in node.props)[0];},
    creation(){return nodes(h.render(),node=>node.type==='dealer-create')[0];},
    form(){return nodes(h.render(),node=>node.type==='form'&&node.props.id==='dealer-create')[0];},
    submit(){return nodes(h.dialog(),node=>node.type==='button'&&node.props.type==='submit')[0];},
    input(){const form=h.form();return form&&nodes(form,node=>node.type==='input')[0];},
    status(){return nodes(h.render(),node=>node.props?.role==='status').map(text).join(' ');},
    alert(){return nodes(h.render(),node=>node.props?.role==='alert').map(text).join(' ');},
    // An active dealer card links to the dealer; an archived row with the same key does not.
    card(id){return nodes(h.render(),node=>node.type==='li'&&node.key===id&&nodes(node,child=>child.type==='a').length>0)[0];},
  };return h;
}

test('dealer library includes Dragan without a table and opens his own clip intake',async()=>{
  const h=harness();await h.settle();
  assert.equal(nodes(h.render(),node=>node.type==='a'&&text(node)==='Dragan')[0].props.href,'/admin/dealers/dragan?flik=klipp');
  h.button('intake').props.onClick();
  assert.deepEqual(h.navigations,['/admin/dealers/dragan?flik=klipp&panel=intake']);
  assert.equal(h.saves.length,0);
});
test('every registered dealer gets the same ordinary card without a name-bound legacy note',async()=>{
  const h=harness([{id:'astrid',label:'Astrid'}]);await h.settle();
  const astrid=h.card('astrid'),dragan=h.card('dragan');
  // The card shows the dealer's name and its id (the mono meta row); nothing else is the dealer's own.
  assert.equal(text(astrid).replaceAll('Astrid','X').replaceAll('astrid','x'),text(dragan).replaceAll('Dragan','X').replaceAll('dragan','x'),'no dealer gets text of its own');
  for(const [dealer,node] of [['astrid',astrid],['dragan',dragan]]){
    assert.equal(nodes(node,child=>child.type==='a')[0].props.href,`/admin/dealers/${dealer}?flik=klipp`);
    assert.ok(nodes(node,child=>child.type==='button'&&child.props['data-action']==='delete').length,'every registered dealer can be removed');
    nodes(node,child=>child.type==='button'&&child.props['data-action']==='intake')[0].props.onClick();
    assert.equal(h.navigations.at(-1),`/admin/dealers/${dealer}?flik=klipp&panel=intake`);
  }
  assert.equal(h.saves.length,0);
});
test('cancelling dealer creation restores focus to its initiating button without saving',async()=>{
  const h=harness();await h.settle();
  let focused=null;
  const target={focus(){focused=target;}};
  const trigger=h.button('create');
  if(trigger.props.ref)trigger.props.ref.current=target;
  trigger.props.onClick();
  assert.equal(h.creation().props.open,true);
  h.creation().props.onClose();
  assert.equal(h.creation().props.open,false);
  assert.equal(focused,target);
  assert.equal(h.saves.length,0);assert.equal(h.changes.length,0);assert.equal(h.navigations.length,0);
});
test('the id is made from the name by the validation rule and never clashes with active or trashed dealers',async()=>{
  const active=addDealer(addDealer(createEmptyProject(),'nora','Nora'),'ake','Åke');
  const project={...active,dealerTrash:[{dealer:{id:'bjorn-ostlund',label:'Björn Östlund'}}]};
  assert.equal(dealerIdFromName(project,'Nora'),'nora-2');assert.equal(dealerIdFromName(project,'Åke'),'ake-2');
  assert.equal(dealerIdFromName(project,'Björn Östlund'),'bjorn-ostlund-2','the trash keeps its ids');
  assert.equal(dealerIdFromName(project,'Märta Ödman'),'marta-odman');assert.equal(dealerIdFromName(project,'7even'),'dealer-7even');
  assert.equal(dealerIdFromName(project,'Admin'),'admin-2','reserved names get a suffix');assert.equal(dealerIdFromName(project,'Vera'),'vera-2','retired names get a suffix');
  assert.equal(dealerIdFromName(project,'!!!'),'dealer');assert.equal(dealerIdFromName(project,'x'.repeat(80)).length,40);
  for(const name of ['Nora','Åke','Admin','Vera','7even','x'.repeat(80)])assert.doesNotThrow(()=>addDealer(active,dealerIdFromName(active,name),name));
});
test('creation receives current workspace, blocking and busy state without duplicating writes',async()=>{
  const h=harness();await h.settle();h.button('create').props.onClick();
  const dialog=h.creation();assert.equal(dialog.props.open,true);assert.equal(dialog.props.workspace.project.dealers[0].id,'dragan');
  dialog.props.onBusyChange(true);assert.equal(h.button('delete').props.disabled,true);
  dialog.props.onBusyChange(false);h.props.blocked=true;assert.equal(h.creation().props.blocked,true);
  const next={...dialog.props.workspace,project:{...dialog.props.workspace.project,revision:'confirmed'}};
  dialog.props.onWorkspaceChange(next);assert.equal(h.creation().props.workspace.project.revision,'confirmed');
  dialog.props.onChanged();assert.equal(h.changes.length,1);assert.equal(h.saves.length,0);
});

test('template dealer choices remain explicit, preserve unrelated state and require a valid default',()=>{
  let project=addDealer(addDealer(createEmptyProject(),'dragan','Dragan'),'nora','Nora');project.lanes=[defaultPresentationLane('nora')];
  const before=structuredClone(project),id=project.lanes[0].id;
  const next=setTemplateDealers(project,id,['nora','dragan'],'nora');
  assert.deepEqual(project,before);assert.deepEqual(next.lanes[0].dealers,['nora','dragan']);assert.equal(next.lanes[0].layers.dealer.default,'nora');
  assert.deepEqual(next.lines,before.lines);assert.deepEqual(next.lanes[0].layers.background,before.lanes[0].layers.background);
  for(const [ids,defaultId] of [[[],'nora'],[['missing'],'missing'],[['nora'],'dragan'],[['nora','nora'],'nora']])assert.throws(()=>setTemplateDealers(project,id,ids,defaultId));
});

test('home create link opens the existing dealer form without a write and contextual tools retain their dealer',async()=>{
  const h=harness([],'?view=create');await h.settle();
  assert.equal(h.creation().props.open,true);assert.equal(h.saves.length,0);
  h.button('open').props.onClick();h.button('intake').props.onClick();
  const destinations=[...nodes(h.render(),row=>row.type==='a').map(link=>link.props.href),...h.navigations].map(href=>new URL(href,'https://test.invalid'));
  assert.ok(destinations.some(url=>url.searchParams.get('panel')==='intake'),'clip intake is reachable');
  assert.ok(destinations.some(url=>!url.searchParams.has('panel')),'dealer editor is reachable');
  for(const url of destinations){assert.equal(url.pathname,'/admin/dealers/dragan');assert.equal(url.searchParams.get('flik'),'klipp');assert.equal(url.searchParams.has('dealer'),false);}
  assert.equal(h.saves.length,0);
});

test('Ta bort opens one dialog bound to the dealer, the revision the list was read at and its active state',async()=>{
  const h=harness([{id:'nora',label:'Nora'}]);await h.settle();
  assert.equal(h.removal().props.open,false);
  for(const action of ['archive','retire','restore'])assert.equal(h.button(action),undefined,action+' is gone: Ta bort is one step');
  nodes(h.card('nora'),node=>node.type==='button'&&node.props['data-action']==='delete')[0].props.onClick();
  const dialog=h.removal();
  assert.equal(dialog.props.open,true);assert.equal(dialog.props.kind,'dealer');assert.equal(dialog.props.name,'Nora');
  assert.deepEqual({...dialog.props.target},{dealerId:'nora',expectedRevision:h.revision(),active:true});
  assert.equal(h.saves.length,0,'opening the dialog writes nothing');
  dialog.props.onClose();assert.equal(h.removal().props.open,false);
});
test('a confirmed removal names it, says the files go later and reads the list back once',async()=>{
  const h=harness();await h.settle();h.button('delete').props.onClick();
  const reads=h.loads();h.patchRemote(remote=>({...remote,project:{...remote.project,revision:'studio.project.9',dealers:[]}}));
  h.removal().props.onBusyChange(true);assert.equal(h.button('create').props.disabled,true,'the list is locked while the server deletes');
  h.removal().props.onBusyChange(false);
  h.removal().props.onDeleted({deleted:{kind:'dealer',id:'dragan'}},{cleanupPending:true});await h.settle();
  assert.equal(h.loads(),reads+1);assert.equal(h.removal().props.open,false);assert.equal(h.card('dragan'),undefined);
  assert.ok(h.status().startsWith(deletion.deletionNotice('Dragan',{},{cleanupPending:true})));assert.match(h.status(),/raderas senare/);assert.equal(h.changes.length,1);
});
test('a dealer archived before Ta bort can only be removed, never restored',async()=>{
  const h=harness();
  h.patchRemote(remote=>({...remote,project:{...remote.project,dealers:[],dealerTrash:[{dealer:{id:'dragan',label:'Dragan'},lines:[],compositions:[]}]}}));
  await h.settle();
  assert.equal(h.button('restore'),undefined);assert.equal(h.button('retire'),undefined);assert.equal(h.card('dragan'),undefined);
  h.button('delete').props.onClick();
  assert.deepEqual({...h.removal().props.target},{dealerId:'dragan',expectedRevision:h.revision(),active:false});
  h.removal().props.onClose();
  h.patchRemote(remote=>{remote.project.dealerTrash[0].deletion={state:'pending',requestedAt:'2026-10-11T12:00:00.000Z',mediaIds:[]};return remote;});
  h.props.refreshKey=1;await h.settle();
  assert.equal(text(h.button('delete')),'Slutför borttagningen','an interrupted removal is finished by the same dialog');
});
test('a pending Studio draft or a new read keeps Ta bort closed, also when its handler is called',async()=>{
  const h=harness();await h.settle();
  h.props.blocked=true;assert.equal(h.button('delete').props.disabled,true);h.button('delete').props.onClick();
  assert.equal(h.removal().props.open,false);assert.equal(h.button('create').props.disabled,true);
  h.props.blocked=false;h.button('delete').props.onClick();assert.equal(h.removal().props.open,true);
  h.props.refreshKey=1;await h.settle();assert.equal(h.removal().props.open,false,'a new revision closes the old check');
});

test('dealer hub binds Taldrift to the shown dealer',()=>{
  const module={exports:{}};
  runInNewContext(tsx('dealer-hub'),{module,exports:module.exports,URLSearchParams,require:name=>{
    if(name==='react')return {...React,useState:initial=>[initial,()=>{}],useEffect:()=>{}};
    if(name.includes('runtime/navigation'))return {__esModule:true,default:'a',useSearchParams:()=>new URLSearchParams()};
    if(name.endsWith('lib/admin-navigation'))return navigation;
    if(name.endsWith('lib/dealers/dealer-coverage.mjs'))return dealerCoverage;
    if(name==='../ui/hub')return {...hub,Note:({children})=>React.createElement('aside',null,children)};
    if(name==='../ui/kit')return {cn:(...parts)=>parts.join(' '),buttonVariants:()=>''};
    if(name==='./taldrift-panel')return {TaldriftPanel:'taldrift-fixture'};
    if(name==='./workspace-tools')return {WorkspaceTool:()=>null};
    if(name.startsWith('./'))return new Proxy({},{get:()=>()=>null});
    return require(name);
  }});
  const project=addDealer(addDealer(createEmptyProject(),'north','North'),'south','South');
  const workspace={project,inventory:{videos:[]},catalog:{source:'registered',administration:{operators:[],rooms:[]}}};
  const panels=dealerId=>nodes(module.exports.DealerHub({part:'tail',tab:'tal',dealerId,workspace,saved:project}),node=>node.type==='taldrift-fixture');
  for(const dealerId of ['north','south']){
    const shown=panels(dealerId);assert.ok(shown.length,'the selected dealer has speech controls');
    for(const panel of shown)assert.equal(panel.props.dealerId,dealerId,'no other dealer identity reaches the controls');
  }
  assert.deepEqual(panels('missing'),[],'an unknown dealer never borrows another dealer’s controls');
  project.dealerTrash=[{dealer:{id:'archived',label:'Archived'}}];
  assert.deepEqual(panels('archived'),[],'an archived dealer cannot operate speech');
});

// Jakobs fynd på fliken Miljö (2026-11-05): one unsaved indicator in the dealer's header, beside the status chip.
test('the dealer header shows one unsaved chip that says what is unsaved and where',()=>{
  const module={exports:{}};
  const HubPage=({title,chip,actions,tabs,children})=>React.createElement('header',null,React.createElement('h1',null,title),chip,actions,tabs,children);
  runInNewContext(tsx('dealer-hub'),{module,exports:module.exports,URLSearchParams,require:name=>{
    if(name==='react')return {...React,useState:initial=>[initial,()=>{}],useEffect:()=>{}};
    if(name.includes('runtime/navigation'))return {__esModule:true,default:'a',navigate:()=>{},useSearchParams:()=>new URLSearchParams()};
    if(name.endsWith('lib/admin-navigation'))return navigation;
    if(name.endsWith('lib/dealers/dealer-coverage.mjs'))return dealerCoverage;
    if(name==='../ui/hub')return {...hub,HubPage,Crumbs:()=>null,Tabs:()=>null,Steps:()=>null};
    if(name==='../ui/kit')return {cn:(...parts)=>parts.join(' '),buttonVariants:()=>'',plural:(count,one,many)=>count+' '+(count===1?one:many),Footnote:()=>null,TechnicalDetails:()=>null,textLinkClass:''};
    if(name.startsWith('./'))return new Proxy({},{get:()=>()=>null});
    return require(name);
  }});
  const project=addDealer(createEmptyProject(),'north','North');
  const workspace={project,inventory:{videos:[]},catalog:{source:'registered',administration:{operators:[],rooms:[]}}};
  const chip=props=>{const found=nodes(module.exports.DealerHub({part:'head',tab:'miljo',dealerId:'north',workspace,saved:project,...props}),node=>node.props?.['data-unsaved']!==undefined);return found.length?text(found[0]):'';};
  assert.equal(chip({}),'','nothing unsaved, no chip');
  assert.equal(chip({draft:{dealerId:'north',unsaved:true},versionDraft:null}),'Osparat: klippkartan');
  assert.equal(chip({draft:{dealerId:'north',unsaved:false},versionDraft:{dirty:true}}),'Osparat: ny miljöversion');
  assert.equal(chip({draft:{dealerId:'north',unsaved:true},versionDraft:{dirty:true}}),'Osparat: klippkartan och ny miljöversion');
  assert.equal(chip({draft:{dealerId:'south',unsaved:true}}),'','another dealer’s draft is not this dealer’s');
});
