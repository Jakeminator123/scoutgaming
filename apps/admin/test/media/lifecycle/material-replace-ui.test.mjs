import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createSeedProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {changeMaterialTrash} from '../../../lib/material-trash.mjs';
import {layerAssetPath} from '../../../../../packages/presentation/contracts/presentation-layers.mjs';
const require=createRequire(import.meta.url),{transformSync}=require('next/dist/build/swc');
const url=new URL('../../../components/layer-asset-manager.tsx',import.meta.url),localRequire=createRequire(url);
const output=transformSync(readFileSync(url,'utf8'),{filename:fileURLToPath(url),jsc:{parser:{syntax:'typescript',tsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'}});
// Ta bort has its own prov (components/admin/lib/deletion.test.mjs); here the dialog only records what the manager hands it.
function DeleteDialog(){return null;}
function fixture(){
 const project=createSeedProject(),asset={schemaVersion:1,id:'11111111-1111-4111-8111-111111111111',role:'background',label:'Bakgrund',sha256:'a'.repeat(64),size:128,contentType:'image/png',width:100,height:100};
 asset.pathname=layerAssetPath(asset);
 const replacement={...asset,id:'22222222-2222-4222-8222-222222222222',label:'Ersättare'};replacement.pathname=layerAssetPath(replacement);
 project.layerAssets=[asset,replacement];
 const impact={id:asset.id,role:asset.role,label:asset.label,archived:false,token:'b'.repeat(64),compositions:[],rooms:[],operators:[],replacement:{id:replacement.id,label:replacement.label}};
 return {project,asset,replacement,impact};
}
function harness(props={}){
 const f=fixture(),slots=[],effects=[],requests=[],saved=[],busy=[];let cursor=0,queued=[];
 const input={project:f.project,role:'background',disabled:false,onSaved:value=>saved.push(value),onBusyChange:value=>busy.push(value),...props};
 const react={...React,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},
  useRef(value){return slots[cursor++]??={current:value};},useEffect(fn,deps){const i=cursor++,old=effects[i];if(!old||deps.some((v,j)=>v!==old.deps[j]))queued.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};
 const module={exports:{}};
 vm.runInNewContext(output.code,{module,exports:module.exports,require:name=>name==='react'?react:name.endsWith('/delete-dialog')?{DeleteDialog}
  :name==='./studio-types'?{requestJson:(path,options)=>new Promise((resolve,reject)=>requests.push({path,options,resolve,reject}))}:localRequire(name)});
 const render=()=>{cursor=0;queued=[];const tree=module.exports.LayerAssetManager(input);for(const fn of queued)fn();return tree;};
 const all=node=>!node||typeof node!=='object'?[]:[node,...React.Children.toArray(node.props?.children).flatMap(all)];
 const find=predicate=>all(render()).find(predicate);
 return {...f,input,requests,saved,busy,render,find,button:action=>find(node=>node.type==='button'&&node.props['data-action']===action),
  select:()=>find(node=>node.type==='select'&&node.props['data-action']==='replace'),dialog:()=>find(node=>node.type===DeleteDialog),html:()=>renderToStaticMarkup(render()),
  body:i=>JSON.parse(requests[i].options.body),
  async reply(i,value){requests[i].resolve(value);await new Promise(resolve=>setImmediate(resolve));},
  async reject(i){requests[i].reject(Error('failure'));await new Promise(resolve=>setImmediate(resolve));},
  unmount(){effects.forEach(effect=>effect?.cleanup?.());}};
}
const replaced=(h,revision)=>{const project=changeMaterialTrash(h.input.project,{id:h.asset.id,archived:true,replacementId:h.replacement.id});project.revision=revision;return project;};

test('Ersätt asks the server for the plan, binds confirmation to its token and verifies the saved state',async()=>{
 const h=harness();
 assert.equal(h.button('trash'),undefined);assert.equal(h.button('restore'),undefined,'there is no trash and no restore');
 h.select().props.onChange({target:{value:h.replacement.id}});h.select().props.onChange({target:{value:h.replacement.id}});
 assert.equal(h.requests.length,1,'one check at a time');assert.equal(h.requests[0].path,'/api/admin/material-replace-check');
 assert.deepEqual(h.body(0),{id:h.asset.id,expectedRevision:h.project.revision,replacementId:h.replacement.id});
 await h.reply(0,{impact:h.impact});assert.match(h.html(),/Spelborden behålls/);assert.match(h.html(),/data-plan="replace"/);
 h.button('confirm').props.onClick();
 assert.equal(h.requests[1].path,'/api/admin/material-replace');
 assert.deepEqual(h.body(1),{id:h.asset.id,expectedRevision:h.project.revision,replacementId:h.replacement.id,impactToken:h.impact.token});
 const project=replaced(h,'replaced');
 await h.reply(1,{ok:true,impact:h.impact,project});assert.equal(h.requests[2].path,'/api/project');assert.equal(h.saved.length,0);
 await h.reply(2,{project});assert.equal(h.saved.length,1);assert.equal(h.saved[0].layerAssets.length,2,'the original stays');assert.equal(h.busy.at(-1),false);
});
test('a foreign plan, a plan for another replacement or a failed readback never enables a blind retry',async()=>{
 for(const impact of [{id:'other'},{replacement:{id:'unexpected',label:'Oväntad'}}]){
  const h=harness();h.select().props.onChange({target:{value:h.replacement.id}});await h.reply(0,{impact:{...h.impact,...impact}});
  assert.equal(h.button('confirm'),undefined);assert.equal(h.select().props.disabled,true);assert.ok(h.button('refresh'));
  h.button('refresh').props.onClick();await h.reply(1,{project:h.project});h.render();assert.equal(h.select().props.disabled,false);
 }
 const h=harness();h.select().props.onChange({target:{value:h.replacement.id}});await h.reply(0,{impact:h.impact});h.button('confirm').props.onClick();
 await h.reply(1,{ok:true,impact:h.impact,project:replaced(h,'new')});await h.reject(2);
 assert.equal(h.saved.length,0);assert.equal(h.select().props.disabled,true);assert.ok(h.button('refresh'));
});
test('the standard replacement binds the server-resolved asset and standard reference through confirmation',async()=>{
 const h=harness(),standardAppearance={operatorId:'source',roomId:'source-room',packageRevision:1,
  configVersion:'room-config-00000000-0000-4000-8000-000000000003',presentationLaneId:'standard-lane'};
 h.input.project={...h.project,standardAppearance};
 h.select().props.onChange({target:{value:'@standard'}});
 assert.deepEqual(h.body(0),{id:h.asset.id,expectedRevision:h.project.revision,useStandard:true});
 const impact={...h.impact,standardAppearance,retainedWindows:1};
 await h.reply(0,{impact});assert.equal(h.find(node=>node.type==='select'&&node.props['aria-label']==='Ersätt materialet med').props.value,'@standard');
 h.button('confirm').props.onClick();
 assert.deepEqual(h.body(1),{id:h.asset.id,expectedRevision:h.project.revision,useStandard:true,impactToken:impact.token});
 const project=replaced(h,'standard-replaced');
 await h.reply(1,{ok:true,impact,project});await h.reply(2,{project});
 assert.deepEqual(h.saved[0].standardAppearance,standardAppearance);
 for(const missing of [true,false]){
  const g=harness();g.input.project={...g.project,standardAppearance};g.select().props.onChange({target:{value:'@standard'}});
  await g.reply(0,{impact:{...g.impact,...(!missing?{standardAppearance:{...standardAppearance,packageRevision:2},retainedWindows:0}:{})}});
  assert.equal(g.button('confirm'),undefined,'a changed or missing standard reference never enables confirmation');
 }
});
test('a new editor revision, a disabled draft and unmount prevent stale material actions',async()=>{
 const h=harness();h.select().props.onChange({target:{value:h.replacement.id}});await h.reply(0,{impact:h.impact});
 h.input.project={...h.project,revision:'external-change'};h.render();h.render();assert.equal(h.button('confirm'),undefined);
 h.input.disabled=true;h.select().props.onChange({target:{value:h.replacement.id}});h.button('delete').props.onClick();
 assert.equal(h.requests.length,1);assert.equal(h.dialog().props.open,false);
 h.input.disabled=false;h.select().props.onChange({target:{value:h.replacement.id}});h.unmount();await h.reply(1,{impact:h.impact});assert.equal(h.saved.length,0);
});
test('Ta bort opens the Ta bort dialog for the exact file and accepts only a valid saved project',async()=>{
 const h=harness();assert.equal(h.dialog().props.open,false);
 h.button('delete').props.onClick();
 const dialog=h.dialog();assert.equal(dialog.props.open,true);assert.equal(dialog.props.kind,'material');
 assert.deepEqual({...dialog.props.target},{id:h.asset.id,pathname:h.asset.pathname,sha256:h.asset.sha256,size:h.asset.size,expectedRevision:h.project.revision});
 assert.equal(h.requests.length,0,'the manager itself sends nothing; the dialog checks with the server');
 dialog.props.onBusyChange(true);assert.equal(h.select().props.disabled,true);dialog.props.onBusyChange(false);
 const project=structuredClone(h.project);project.layerAssets=project.layerAssets.filter(row=>row.id!==h.asset.id);project.revision='removed';
 dialog.props.onDeleted({deleted:true,id:h.asset.id,project,cleanupPending:true},{cleanupPending:true});
 assert.equal(h.saved.length,1);assert.equal(h.saved[0].revision,'removed');assert.equal(h.dialog().props.open,false);
 assert.match(h.html(),/Bakgrund har tagits bort\. Filerna raderas senare/);
 const g=harness();g.button('delete').props.onClick();g.dialog().props.onDeleted({deleted:true,id:g.asset.id,project:{revision:'broken'}},{});
 assert.equal(g.saved.length,0);assert.ok(g.button('refresh'),'an unreadable receipt is read again, never assumed');
});
test('material archived before Ta bort is listed for the role and game, and can only be removed',()=>{
 const h=harness({role:'table',filterAsset:asset=>asset.game==='roulette'});
 const blackjack={...h.asset,role:'table',game:'blackjack',label:'Arkiverat blackjackbord'},roulette={...h.asset,id:'33333333-3333-4333-8333-333333333333',role:'table',game:'roulette',label:'Arkiverat roulettebord'};
 h.input.project={...h.project,layerAssets:[],layerAssetTrash:[{asset:blackjack,archivedAt:'2026-10-15T00:00:00.000Z'},{asset:roulette,archivedAt:'2026-10-15T00:00:00.000Z'}]};
 const html=h.html();assert.match(html,/data-archived-count="1"/);assert.match(html,/Arkiverat roulettebord/);assert.doesNotMatch(html,/Arkiverat blackjackbord/);
 assert.equal(h.button('restore'),undefined);assert.doesNotMatch(html,/Återställ|papperskorg/i);
 h.button('delete').props.onClick();assert.equal(h.dialog().props.target.id,roulette.id);
 assert.equal(h.input.project.layerAssetTrash.length,2,'filtering does not mutate stored material');
});
test('Admin material cards get Ersätt and Ta bort as actions, share the game filter and replace the plain list',async()=>{
 const h=harness({role:'table',filterAsset:asset=>asset.game==='blackjack',
  renderAsset:(asset,actions)=>React.createElement('article',null,asset.label,
   React.createElement('button',{'data-action':'card-delete',disabled:actions.disabled,onClick:actions.onDelete},'Ta bort'),
   React.createElement('button',{'data-action':'card-replace',disabled:actions.disabled,onClick:()=>actions.onReplace(h.replacement.id)},'Ersätt'))});
 const blackjack={...h.asset,role:'table',game:'blackjack',label:'Blackjackbord'},other={...h.replacement,role:'table',game:'blackjack',label:'Annat bord'},roulette={...h.asset,id:'33333333-3333-4333-8333-333333333333',role:'table',game:'roulette',label:'Roulettebord'};
 h.input.project={...h.project,layerAssets:[blackjack,other,roulette]};
 const html=h.html();assert.match(html,/Blackjackbord/);assert.doesNotMatch(html,/Roulettebord/);
 assert.equal(h.select(),undefined,'the plain list is replaced by the cards');
 h.button('card-replace').props.onClick();assert.equal(h.requests.length,1);assert.equal(h.body(0).replacementId,h.replacement.id);
 await h.reply(0,{impact:{...h.impact,role:'table',label:blackjack.label}});assert.ok(h.button('confirm'),'the card still needs the server plan and an explicit confirmation');
 h.button('cancel').props.onClick();h.button('card-delete').props.onClick();assert.equal(h.dialog().props.target.id,blackjack.id);
 h.input.disabled=true;assert.equal(h.button('card-delete').props.disabled,true);
});
