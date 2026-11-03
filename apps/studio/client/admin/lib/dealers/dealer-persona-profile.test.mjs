import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import * as persona from '../../../../../../packages/presentation/contracts/dealer-chat-persona.mjs';

const require=createRequire(import.meta.url),React=require('react');
const compiled=require('esbuild').transformSync(readFileSync(new URL('../../components/studio/dealer-persona-profile.tsx',import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code;
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function harness({projectDirty=false,respond}={}){
  const slots=[],calls=[],saved=[],module={exports:{}};let cursor=0;
  const fakeReact={...React,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next}]}};
  runInNewContext(compiled,{module,exports:module.exports,require:name=>name==='react'?fakeReact:name.includes('dealer-chat-persona')?persona:require(name),
    fetch:async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return respond?respond():{ok:true,json:async()=>({project:{revision:'saved'}})}}});
  const dealer={id:'paow',label:'Paow'},props={dealer,project:{revision:'r1',dealers:[dealer]},projectDirty,onSaved:p=>saved.push(p)};
  const nodes=(node,pred)=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(n=>nodes(n,pred)):[...(pred(node)?[node]:[]),...nodes(node.props?.children,pred)];
  const text=node=>typeof node==='string'?node:Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):'';
  const render=()=>{cursor=0;return module.exports.DealerPersonaProfile(props)};
  return {render,props,calls,saved,text,find:(tree,type)=>nodes(tree,n=>n.type===type),button:(tree,label)=>nodes(tree,n=>n.type==='button'&&text(n)===label)[0]};
}
test('profile editor preserves its starting revision and posts the bounded profile without publishing',async()=>{
  const h=harness();let tree=h.render();assert.match(h.text(tree),/Standardförslag/);
  h.button(tree,'Ändra personlighet').props.onClick();tree=h.render();
  h.find(tree,'textarea')[0].props.onChange({target:{value:'Vänlig och kortfattad.'}});tree=h.render();
  h.find(tree,'textarea')[1].props.onChange({target:{value:'Föredra en lugn nickning.'}});
  h.props.project={...h.props.project,revision:'concurrent-save'};tree=h.render();
  h.find(tree,'form')[0].props.onSubmit({preventDefault(){}});await settle();
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].url,'/studio/api/dealers/persona');
  assert.deepEqual(h.calls[0].body,{dealerId:'paow',expectedRevision:'r1',personaProfile:{...persona.dealerPersonaProfileView(h.props.dealer).profile,persona:'Vänlig och kortfattad.',presentationStyle:'Föredra en lugn nickning.'}});
  assert.equal(h.saved.length,1);assert.match(h.text(h.render()),/Publicera som vanligt/);
});
test('dirty project blocks saving and CAS errors retain the editable draft',async()=>{
  let h=harness({projectDirty:true});assert.equal(h.button(h.render(),'Ändra personlighet').props.disabled,true);
  h=harness({respond:async()=>({ok:false,json:async()=>({code:'studio_conflict'})})});
  h.button(h.render(),'Ändra personlighet').props.onClick();let tree=h.render();
  h.find(tree,'form')[0].props.onSubmit({preventDefault(){}});await settle();tree=h.render();
  assert.equal(h.saved.length,0);assert.equal(h.find(tree,'form').length,1);assert.match(h.text(tree),/Projektet har ändrats/);
});
test('busy submit cannot issue a second write',async()=>{
  let finish;const h=harness({respond:()=>new Promise(resolve=>{finish=resolve})});
  h.button(h.render(),'Ändra personlighet').props.onClick();h.find(h.render(),'form')[0].props.onSubmit({preventDefault(){}});
  const tree=h.render();assert.equal(h.button(tree,'Spara personlighet').props.disabled,true);
  h.find(tree,'form')[0].props.onSubmit({preventDefault(){}});assert.equal(h.calls.length,1);
  finish({ok:true,json:async()=>({project:{revision:'r2'}})});await settle();
});
