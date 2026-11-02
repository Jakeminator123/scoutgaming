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
function fixture(){
 const project=createSeedProject(),asset={schemaVersion:1,id:'11111111-1111-4111-8111-111111111111',role:'background',label:'Bakgrund',sha256:'a'.repeat(64),size:128,contentType:'image/png',width:100,height:100};
 asset.pathname=layerAssetPath(asset);project.layerAssets=[asset];
 const impact={id:asset.id,role:asset.role,label:asset.label,archived:true,token:'a'.repeat(64),compositions:[],rooms:[],operators:[]};
 return {project,asset,impact};
}
function harness(props={}){
 const f=fixture(),slots=[],effects=[],requests=[],saved=[],busy=[];let cursor=0,queued=[];
 const input={project:f.project,role:'background',disabled:false,onSaved:value=>saved.push(value),onBusyChange:value=>busy.push(value),...props};
 const react={...React,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},
  useRef(value){return slots[cursor++]??={current:value};},useEffect(fn,deps){const i=cursor++,old=effects[i];if(!old||deps.some((v,j)=>v!==old.deps[j]))queued.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};
 const module={exports:{}};
 vm.runInNewContext(output.code,{module,exports:module.exports,require:name=>name==='react'?react:name==='./studio-types'?{requestJson:(path,options)=>new Promise((resolve,reject)=>requests.push({path,options,resolve,reject}))}:localRequire(name)});
 const render=()=>{cursor=0;queued=[];const tree=module.exports.LayerAssetManager(input);for(const fn of queued)fn();return tree;};
 const all=node=>!node||typeof node!=='object'?[]:[node,...React.Children.toArray(node.props?.children).flatMap(all)];
 return {...f,input,requests,saved,busy,render,button:action=>all(render()).find(node=>node.type==='button'&&node.props['data-action']===action),find:predicate=>all(render()).find(predicate),html:()=>renderToStaticMarkup(render()),
  async reply(i,value){requests[i].resolve(value);await new Promise(resolve=>setImmediate(resolve));},
  async reject(i){requests[i].reject(Error('failure'));await new Promise(resolve=>setImmediate(resolve));},
  unmount(){effects.forEach(effect=>effect?.cleanup?.());}};
}
test('material trash requires an authoritative impact, binds confirmation and verifies saved state before replacing the editor',async()=>{
 const h=harness();const button=h.button('trash');button.props.onClick();button.props.onClick();assert.equal(h.requests.length,1);
 assert.deepEqual(JSON.parse(h.requests[0].options.body),{id:h.asset.id,archived:true,expectedRevision:h.project.revision});
 await h.reply(0,{impact:h.impact});assert.ok(h.button('confirm'));h.button('confirm').props.onClick();
 assert.equal(JSON.parse(h.requests[1].options.body).impactToken,h.impact.token);
 const project=changeMaterialTrash(h.project,{id:h.asset.id,archived:true});project.revision='saved-trash';
 await h.reply(1,{ok:true,impact:h.impact,project});assert.equal(h.requests[2].path,'/api/project');assert.equal(h.saved.length,0);
 await h.reply(2,{project});assert.equal(h.saved.length,1);assert.equal(h.saved[0].revision,'saved-trash');assert.equal(h.busy.at(-1),false);
});
test('foreign impact, failed receipt and failed readback never enable blind retries',async()=>{
 const h=harness();h.button('trash').props.onClick();await h.reply(0,{impact:{...h.impact,id:'other'}});
 assert.equal(h.button('confirm'),undefined);assert.equal(h.button('trash').props.disabled,true);assert.ok(h.button('refresh'));
 h.button('refresh').props.onClick();await h.reply(1,{project:h.project});h.render();assert.equal(h.button('trash').props.disabled,false);
 h.button('trash').props.onClick();await h.reply(2,{impact:h.impact});h.button('confirm').props.onClick();
 const project=changeMaterialTrash(h.project,{id:h.asset.id,archived:true});project.revision='new';await h.reply(3,{ok:true,impact:h.impact,project});await h.reject(4);
 assert.equal(h.saved.length,1,'only the explicit refresh was accepted');assert.equal(h.button('trash').props.disabled,true);
});
test('choosing a replacement obtains a new impact and submits only that confirmed selection',async()=>{
 const h=harness(),replacement={...h.asset,id:'22222222-2222-4222-8222-222222222222',label:'Standardbakgrund'};
 replacement.pathname=layerAssetPath(replacement);h.input.project={...h.project,layerAssets:[h.asset,replacement]};
 h.button('trash').props.onClick();await h.reply(0,{impact:h.impact});
 const select=h.find(node=>node.type==='select');select.props.onChange({target:{value:replacement.id}});
 assert.equal(JSON.parse(h.requests[1].options.body).replacementId,replacement.id);
 h.button('confirm').props.onClick();assert.equal(h.requests.length,2,'confirmation is blocked during replanning');
 assert.equal(h.requests[1].path,'/api/admin/material-replace-check');assert.equal(JSON.parse(h.requests[1].options.body).archived,undefined);
 const impact={...h.impact,archived:false,token:'b'.repeat(64),replacement:{id:replacement.id,label:replacement.label}};
 await h.reply(1,{impact});assert.match(h.html(),/Spelborden behålls/);
 h.button('confirm').props.onClick();
 assert.equal(JSON.parse(h.requests[2].options.body).replacementId,replacement.id);assert.equal(JSON.parse(h.requests[2].options.body).impactToken,impact.token);
 assert.equal(h.requests[2].path,'/api/admin/material-replace');
 const project=changeMaterialTrash(h.input.project,{id:h.asset.id,archived:true,replacementId:replacement.id});project.revision='replaced';
 await h.reply(2,{ok:true,impact,project});await h.reply(3,{project});
 assert.equal(h.saved[0].layerAssets.length,2);assert.match(h.html(),/Originalet finns kvar/);
});

test('an active window blocks archival but still permits selecting a replacement',async()=>{
 const h=harness();h.button('trash').props.onClick();await h.reply(0,{impact:{...h.impact,archiveBlocked:true}});
 assert.equal(h.button('confirm').props.disabled,true);h.button('confirm').props.onClick();assert.equal(h.requests.length,1);
 const select=h.find(node=>node.type==='select');assert.equal(select.props.disabled,false);assert.match(h.html(),/pågående spelfönster/);
 select.props.onChange({target:{value:'22222222-2222-4222-8222-222222222222'}});assert.equal(h.requests[1].path,'/api/admin/material-replace-check');
});

test('standard replacement binds the server-resolved asset and standard reference through confirmation',async()=>{
 const h=harness(),replacement={...h.asset,id:'22222222-2222-4222-8222-222222222222',label:'Standardbakgrund'};
 replacement.pathname=layerAssetPath(replacement);
 const standardAppearance={operatorId:'source',roomId:'source-room',packageRevision:1,
  configVersion:'room-config-00000000-0000-4000-8000-000000000003',presentationLaneId:'standard-lane'};
 h.input.project={...h.project,standardAppearance,layerAssets:[h.asset,replacement]};
 h.button('trash').props.onClick();await h.reply(0,{impact:{...h.impact,archiveBlocked:true}});
 h.find(node=>node.type==='select').props.onChange({target:{value:'@standard'}});
 assert.deepEqual(JSON.parse(h.requests[1].options.body),{id:h.asset.id,expectedRevision:h.project.revision,useStandard:true});
 const impact={...h.impact,archived:false,archiveBlocked:false,token:'b'.repeat(64),replacement:{id:replacement.id,label:replacement.label},standardAppearance,retainedWindows:1};
 await h.reply(1,{impact});assert.equal(h.find(node=>node.type==='select').props.value,'@standard');
 h.button('confirm').props.onClick();
 assert.deepEqual(JSON.parse(h.requests[2].options.body),{id:h.asset.id,expectedRevision:h.project.revision,useStandard:true,impactToken:impact.token});
 const project=changeMaterialTrash(h.input.project,{id:h.asset.id,archived:true,replacementId:replacement.id});project.revision='standard-replaced';
 await h.reply(2,{ok:true,impact,project});await h.reply(3,{project});
 assert.equal(h.saved[0].layerAssets.length,2);assert.deepEqual(h.saved[0].standardAppearance,standardAppearance);
});

test('a changed or missing standard reference in a fallback preview never enables confirmation',async()=>{
 for(const missing of [true,false]){
  const h=harness(),replacement={...h.asset,id:'22222222-2222-4222-8222-222222222222'};
  const standardAppearance={operatorId:'source',roomId:'source-room',packageRevision:1,configVersion:'room-config-00000000-0000-4000-8000-000000000003',presentationLaneId:'standard-lane'};
  h.input.project={...h.project,standardAppearance,layerAssets:[h.asset,replacement]};
  h.button('trash').props.onClick();await h.reply(0,{impact:h.impact});h.find(node=>node.type==='select').props.onChange({target:{value:'@standard'}});
  await h.reply(1,{impact:{...h.impact,archived:false,replacement:{id:replacement.id,label:'Replacement'},
   ...(!missing?{standardAppearance:{...standardAppearance,packageRevision:2},retainedWindows:0}:{})}});
  assert.equal(h.button('confirm'),undefined);assert.equal(h.button('trash').props.disabled,true);
 }
});
test('a receipt for another replacement is rejected before confirmation',async()=>{
 const h=harness();h.button('trash').props.onClick();await h.reply(0,{impact:{...h.impact,replacement:{id:'unexpected',label:'Oväntad'}}});
 assert.equal(h.button('confirm'),undefined);assert.equal(h.button('trash').props.disabled,true);
});
test('new editor revision, disabled drafts and unmount prevent stale material actions',async()=>{
 const h=harness();h.button('trash').props.onClick();await h.reply(0,{impact:h.impact});
 h.input.project={...h.project,revision:'external-change'};h.render();h.render();assert.equal(h.button('confirm'),undefined);
 h.input.disabled=true;h.button('trash').props.onClick();assert.equal(h.requests.length,1);
 h.input.disabled=false;h.button('trash').props.onClick();h.unmount();await h.reply(1,{impact:h.impact});assert.equal(h.saved.length,0);
});
test('persisted trash remains visible and restoration also requires an explicit confirmation',async()=>{
 const f=fixture(),project=changeMaterialTrash(f.project,{id:f.asset.id,archived:true}),h=harness({project});
 assert.match(h.html(),/data-trash-count="1"/);h.button('restore').props.onClick();assert.equal(JSON.parse(h.requests[0].options.body).archived,false);
 await h.reply(0,{impact:{...h.impact,archived:false}});assert.ok(h.button('confirm'));assert.match(h.html(),/data-plan="restore"/);
});

test('Admin material cards share the game filter and authoritative trash confirmation without a second action list',async()=>{
 const h=harness({role:'table',filterAsset:asset=>asset.game==='blackjack',
  renderAsset:(asset,actions)=>React.createElement('article',null,asset.label,React.createElement('button',{'data-action':'card-trash',disabled:actions.disabled,onClick:actions.onTrash},'Kortets papperskorg'))});
 const blackjack={...h.asset,role:'table',game:'blackjack',label:'Blackjackbord'},roulette={...h.asset,id:'22222222-2222-4222-8222-222222222222',role:'table',game:'roulette',label:'Roulettebord'};
 h.input.project={...h.project,layerAssets:[blackjack,roulette]};
 const html=h.html();assert.match(html,/Blackjackbord/);assert.doesNotMatch(html,/Roulettebord/);assert.doesNotMatch(html,/data-action="trash"/);
 assert.equal(h.button('trash'),undefined,'the separate action list is replaced by the card');
 h.button('card-trash').props.onClick();assert.equal(h.requests.length,1);
 assert.deepEqual(JSON.parse(h.requests[0].options.body),{id:blackjack.id,archived:true,expectedRevision:h.project.revision});
 await h.reply(0,{impact:{...h.impact,role:'table',label:blackjack.label}});
 assert.ok(h.button('confirm'),'card action still requires the server impact and explicit confirmation');
 h.input.disabled=true;assert.equal(h.button('card-trash').props.disabled,true);
 h.button('card-trash').props.onClick();assert.equal(h.requests.length,1,'disabled draft cannot start another action');
});

test('material trash restoration follows the selected game without hiding its protected stored entries',()=>{
 const h=harness({role:'table',filterAsset:asset=>asset.game==='roulette'});
 const blackjack={...h.asset,role:'table',game:'blackjack',label:'Arkiverat blackjackbord'},roulette={...h.asset,id:'22222222-2222-4222-8222-222222222222',role:'table',game:'roulette',label:'Arkiverat roulettebord'};
 h.input.project={...h.project,layerAssets:[],layerAssetTrash:[{asset:blackjack,archivedAt:'2026-10-15T00:00:00.000Z'},{asset:roulette,archivedAt:'2026-10-15T00:00:00.000Z'}]};
 assert.match(h.html(),/Arkiverat roulettebord/);assert.doesNotMatch(h.html(),/Arkiverat blackjackbord/);
 h.button('restore').props.onClick();assert.equal(JSON.parse(h.requests[0].options.body).id,roulette.id);
 assert.equal(h.input.project.layerAssetTrash.length,2,'filtering does not mutate stored material');
});
