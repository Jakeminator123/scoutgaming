import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import React from 'react';
import {createSeedProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {layerAssetPath} from '../../../../../packages/presentation/contracts/presentation-layers.mjs';
const require=createRequire(import.meta.url),{transformSync}=require('next/dist/build/swc');
const url=new URL('../../../components/layer-asset-delete-action.tsx',import.meta.url),localRequire=createRequire(url);
const output=transformSync(readFileSync(url,'utf8'),{filename:fileURLToPath(url),jsc:{parser:{syntax:'typescript',tsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'}});
function harness(){
 const project=createSeedProject(),asset={schemaVersion:1,id:'11111111-1111-4111-8111-111111111111',role:'background',label:'Background',sha256:'a'.repeat(64),size:128,contentType:'image/png',width:100,height:100};asset.pathname=layerAssetPath(asset);
 project.layerAssetTrash=[{asset,archivedAt:'2026-11-01T00:00:00.000Z'}];
 const slots=[],effects=[],requests=[],saved=[];let cursor=0,queued=[];
 const input={project,asset,disabled:false,onSaved:value=>saved.push(value)},react={...React,
  useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},
  useRef(value){return slots[cursor++]??={current:value};},useEffect(fn,deps){const i=cursor++,old=effects[i];if(!old||deps.some((v,j)=>v!==old.deps[j]))queued.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};
 const module={exports:{}};vm.runInNewContext(output.code,{module,exports:module.exports,require:name=>name==='react'?react:name.includes('components/ui/dialog')?{ConfirmDialog:'confirm-dialog'}:name==='./studio-types'?{requestJson:(path,options)=>new Promise((resolve,reject)=>requests.push({path,options,resolve,reject}))}:localRequire(name)});
 const render=()=>{cursor=0;queued=[];const tree=module.exports.LayerAssetDeleteAction(input);for(const fn of queued)fn();return React.Children.toArray(tree.props.children);};
 return{project,asset,input,requests,saved,button:()=>render()[0],dialog:()=>render()[1],async reply(i,value){requests[i].resolve(value);await new Promise(resolve=>setImmediate(resolve));},async reject(i){requests[i].reject(Error('fixture'));await new Promise(resolve=>setImmediate(resolve));}};
}
test('permanent material action binds exact check to apply and accepts logical deletion before physical cleanup',async()=>{
 const h=harness();h.button().props.onClick();h.button().props.onClick();assert.equal(h.requests.length,1);
 const body={id:h.asset.id,pathname:h.asset.pathname,sha256:h.asset.sha256,size:h.asset.size,expectedRevision:h.project.revision};assert.deepEqual(JSON.parse(h.requests[0].options.body),body);
 await h.reply(0,{allowed:true,id:h.asset.id,expectedRevision:h.project.revision,planHash:'b'.repeat(64)});h.dialog().props.onConfirm();
 assert.deepEqual(JSON.parse(h.requests[1].options.body),{...body,planHash:'b'.repeat(64)});
 const project={...h.project,revision:'deleted-choice',layerAssetTrash:[],layerAssetDeletions:[{asset:h.asset,state:'pending',requestedAt:'2026-11-03T00:00:00.000Z'}]};
 await h.reply(1,{deleted:true,id:h.asset.id,cleanupPending:true,project});assert.equal(h.saved.length,1);assert.equal(h.dialog().props.open,false);
});
test('foreign check and uncertain apply never trigger an automatic destructive retry',async()=>{
 const h=harness();h.button().props.onClick();await h.reply(0,{allowed:true,id:'foreign',expectedRevision:h.project.revision,planHash:'b'.repeat(64)});assert.equal(h.dialog().props.confirmLabel,undefined);assert.equal(h.saved.length,0);
 h.button().props.onClick();await h.reply(1,{allowed:true,id:h.asset.id,expectedRevision:h.project.revision,planHash:'b'.repeat(64)});h.dialog().props.onConfirm();await h.reject(2);
 assert.equal(h.requests.length,3);assert.equal(h.dialog().props.confirmLabel,undefined);assert.equal(h.saved.length,0);
});
