import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import React from 'react';
import * as standardContract from '../../../../../packages/presentation/contracts/standard-appearance.mjs';
const url=new URL('../../../client/admin/components/studio/permanent-delete.tsx',import.meta.url),require=createRequire(url);
const {transformSync}=require('esbuild');
const output=transformSync(readFileSync(url,'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code;
const reference={operatorId:'source',roomId:'room-source',packageRevision:1,configVersion:'room-config-00000000-0000-4000-8000-000000000001',presentationLaneId:'standard-lane'};
const check={kind:'composition',id:'old',name:'Old',allowed:true,blockers:[],removes:{composition:true},token:'a'.repeat(64),
 replacement:{standardAppearance:reference,rooms:[{id:'room-target',name:'Target',operatorId:'target'}],retainedWindows:1}};
function harness(){
 const slots=[],effects=[],requests=[];let cursor=0,queued=[],deleted=0;
 const input={target:{kind:'composition',id:'old',name:'Old'},onDeleted:()=>deleted++};
 const react={...React,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},
  useRef(value){return slots[cursor++]??={current:value};},useEffect(fn,deps){const i=cursor++,old=effects[i];if(!old||deps.some((v,j)=>v!==old.deps[j]))queued.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};
 const module={exports:{}};
 vm.runInNewContext(output,{module,exports:module.exports,require:name=>name==='react'?react:name.includes('standard-appearance.mjs')?standardContract:
  name==='../ui/kit'?{Button:'button',Loading:'div'}:name==='../ui/hub'?{Card:'section',Row:'div',Note:'p'}:name==='../ui/dialog'?{ConfirmDialog:'dialog'}:require(name),
  fetch:(path,options)=>new Promise(resolve=>requests.push({path,body:JSON.parse(options.body),resolve}))});
 const render=()=>{cursor=0;queued=[];const tree=module.exports.PermanentDeleteButton(input);for(const fn of queued)fn();return tree;};
 const all=node=>!node||typeof node!=='object'?[]:[node,...React.Children.toArray(node.props?.children).flatMap(all)];
 const find=predicate=>all(render()).find(predicate);
 render();
 return {input,requests,render,find,deleted:()=>deleted,dialog:()=>find(node=>node.type==='dialog'),
  start:()=>find(node=>node.type==='button'&&node.props.children==='Ersätt med standard och radera').props.onClick(),
  async reply(index,value,status=200){requests[index].resolve({ok:status===200,status,json:async()=>value});await new Promise(resolve=>setImmediate(resolve));}};
}

test('reviewed standard deletion sends one named confirmation and preserves its mode/token',async()=>{
 const f=harness();f.start();assert.equal(f.requests[0].body.useStandard,true);await f.reply(0,check);
 assert.equal(f.dialog().props.confirmDisabled,true);
 f.find(node=>node.type==='input').props.onChange({target:{value:'Old'}});
 const dialog=f.dialog();assert.equal(dialog.props.confirmDisabled,false);dialog.props.onConfirm();dialog.props.onConfirm();
 assert.equal(f.requests.length,2);assert.equal(f.requests[1].body.token,check.token);assert.equal(f.requests[1].body.useStandard,true);
 assert.equal(f.requests[1].body.confirmName,'Old');await f.reply(1,{ok:true,deleted:{kind:'composition',id:'old'},replacement:check.replacement});assert.equal(f.deleted(),1);
});
test('an old response cannot authorize another selected scene',async()=>{
 const f=harness();f.start();f.input.target={kind:'composition',id:'new',name:'New'};f.render();await f.reply(0,check);
 assert.equal(f.dialog().props.open,false);assert.equal(f.dialog().props.confirmDisabled,true);assert.equal(f.deleted(),0);
});
test('missing standard receipt and runtime refusal never enable confirmation',async()=>{
 for(const [value,status] of [[{...check,replacement:{...check.replacement,standardAppearance:null}},200],[{code:'studio_presentation_runtime_update_required'},503],[{code:'studio_scene_replacement_material_incompatible'},409]]){
  const f=harness();f.start();await f.reply(0,value,status);assert.equal(f.dialog().props.confirmDisabled,true);
  assert.ok(f.dialog().props.error);assert.equal(f.requests.length,1);assert.equal(f.deleted(),0);
 }
});

test('incomplete apply receipt cannot report a successful deletion',async()=>{
 const f=harness();f.start();await f.reply(0,check);f.find(node=>node.type==='input').props.onChange({target:{value:'Old'}});
 f.dialog().props.onConfirm();await f.reply(1,{ok:true});assert.equal(f.deleted(),0);assert.ok(f.dialog().props.error);
});
