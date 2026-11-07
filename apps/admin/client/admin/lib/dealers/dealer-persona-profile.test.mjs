import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import * as persona from '../../../../../../packages/presentation/contracts/dealer-chat-persona.mjs';

const require=createRequire(import.meta.url),React=require('react');
const compiled=require('esbuild').transformSync(readFileSync(new URL('../../components/studio/dealer-persona-profile.tsx',import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code;
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function harness({projectDirty=false,respond,dealer={id:'dragan',label:'Dragan'}}={}){
  const slots=[],effects=[],calls=[],saved=[],dirty=[],busy=[],module={exports:{}};let cursor=0,queue=[];
  const fakeReact={...React,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next}]},
    useRef(initial){const i=cursor++;return slots[i]??={current:initial}},useEffect(effect,deps){const i=cursor++,prior=effects[i];if(!prior||deps.some((v,j)=>!Object.is(v,prior.deps[j])))queue.push({i,effect,deps})}};
  runInNewContext(compiled,{module,exports:module.exports,require:name=>name==='react'?fakeReact:name.includes('dealer-chat-persona')?persona:require(name),
    AbortController,fetch:async(url,init)=>{calls.push({url,body:JSON.parse(init.body),signal:init.signal});return respond?respond():{ok:true,json:async()=>({project:{revision:'saved'}})}}});
  const props={dealer,project:{revision:'r1',dealers:[dealer]},projectDirty,onSaved:p=>saved.push(p),onDirtyChange:v=>dirty.push(v),onBusyChange:v=>busy.push(v)};
  const nodes=(node,pred)=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(n=>nodes(n,pred)):[...(pred(node)?[node]:[]),...nodes(node.props?.children,pred)];
  const text=node=>typeof node==='string'?node:Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):'';
  const render=()=>{cursor=0;const tree=module.exports.DealerPersonaProfile(props);const pending=queue;queue=[];for(const item of pending){effects[item.i]?.cleanup?.();effects[item.i]={deps:item.deps,cleanup:item.effect()}}return tree};
  return {render,props,calls,saved,dirty,busy,text,unmount:()=>{for(const e of effects)e?.cleanup?.()},find:(tree,type)=>nodes(tree,n=>n.type===type),button:(tree,label)=>nodes(tree,n=>n.type==='button'&&text(n)===label)[0]};
}
test('profile editor preserves its starting revision and posts the bounded profile without publishing',async()=>{
  const h=harness();let tree=h.render();assert.match(h.text(tree),/Standardförslag/);
  h.button(tree,'Ändra personlighet').props.onClick();tree=h.render();
  h.find(tree,'textarea')[0].props.onChange({target:{value:'Vänlig och kortfattad.'}});tree=h.render();
  h.find(tree,'textarea')[1].props.onChange({target:{value:'Föredra en lugn nickning.'}});
  tree=h.render();
  h.find(tree,'form')[0].props.onSubmit({preventDefault(){}});await settle();
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].url,'/admin-app/api/dealers/persona');
  assert.deepEqual(h.calls[0].body,{dealerId:'dragan',expectedRevision:'r1',personaProfile:{...persona.dealerPersonaProfileView(h.props.dealer).profile,persona:'Vänlig och kortfattad.',presentationStyle:'Föredra en lugn nickning.'}});
  assert.equal(h.saved.length,1);assert.match(h.text(h.render()),/Publicera som vanligt/);
});
test('reply length is edited within the contract bounds and the table rules stay read-only',async()=>{
  const h=harness();let tree=h.render();assert.match(h.text(tree),/Svenska · högst/);
  h.button(tree,'Ändra personlighet').props.onClick();tree=h.render();
  assert.ok(persona.DEALER_TABLE_RULES.length>0&&persona.DEALER_TABLE_RULES.every(rule=>h.text(tree).includes(rule)),'fixed rules are shown');
  assert.equal(h.find(tree,'textarea').length,2,'the rules are not an editable field');
  h.find(tree,'select')[1].props.onChange({target:{value:'1'}});tree=h.render();
  h.find(tree,'input')[0].props.onChange({target:{value:'120'}});tree=h.render();
  h.find(tree,'form')[0].props.onSubmit({preventDefault(){}});await settle();
  assert.equal(h.calls.length,1);assert.deepEqual(h.calls[0].body.personaProfile.replyStyle,{maxSentences:1,maxCharacters:120});
  for(const value of ['500','39','']){
    const g=harness();g.button(g.render(),'Ändra personlighet').props.onClick();
    g.find(g.render(),'input')[0].props.onChange({target:{value}});
    g.find(g.render(),'form')[0].props.onSubmit({preventDefault(){}});await settle();
    assert.equal(g.calls.length,0,`${value||'empty'} is never posted`);assert.match(g.text(g.render()),/svarslängd/);
  }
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
  assert.deepEqual(h.busy,[true,false]);
});

test('persona edits report dirty for navigation, cancel clears it, and failed saves release only busy',async()=>{
  const h=harness({respond:async()=>({ok:false,json:async()=>({code:'studio_conflict'})})});
  h.button(h.render(),'Ändra personlighet').props.onClick();
  h.find(h.render(),'textarea')[0].props.onChange({target:{value:'Osparat personautkast'}});
  let tree=h.render();assert.equal(h.dirty.at(-1),true);assert.equal(h.button(tree,'Spara personlighet').props.disabled,false);
  h.find(tree,'form')[0].props.onSubmit({preventDefault(){}});await settle();tree=h.render();
  assert.deepEqual(h.busy,[true,false]);assert.equal(h.dirty.at(-1),true);assert.equal(h.find(tree,'textarea')[0].props.value,'Osparat personautkast');
  h.button(tree,'Avbryt').props.onClick();h.render();assert.equal(h.dirty.at(-1),false);
});

test('a revision moved by someone else saves against the current revision; a persona someone else saved is said once, then written over',async()=>{
  let h=harness();h.button(h.render(),'Ändra personlighet').props.onClick();h.render();
  h.props.project={...h.props.project,revision:'concurrent-save'};
  h.find(h.render(),'form')[0].props.onSubmit({preventDefault(){}});await settle();
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].body.expectedRevision,'concurrent-save');assert.equal(h.saved.length,1);
  h=harness();h.button(h.render(),'Ändra personlighet').props.onClick();
  h.find(h.render(),'textarea')[0].props.onChange({target:{value:'Min text'}});h.render();
  const other={...h.props.dealer,personaProfile:{...persona.automaticDealerPersonaProfile('sv'),persona:'Någon annans text'}};
  h.props.dealer=other;h.props.project={revision:'moved',dealers:[other]};
  let tree=h.render();h.find(tree,'form')[0].props.onSubmit({preventDefault(){}});await settle();tree=h.render();
  assert.equal(h.calls.length,0);assert.match(h.text(tree),/Någon annan har ändrat personligheten/);
  assert.equal(h.find(tree,'textarea')[0].props.value,'Min text','the typed text is kept');
  h.find(tree,'form')[0].props.onSubmit({preventDefault(){}});await settle();
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].body.expectedRevision,'moved');assert.equal(h.calls[0].body.personaProfile.persona,'Min text');assert.equal(h.saved.length,1);
});

test('a stale revision is re-read through onRefresh and the save repeated; a persona changed meanwhile stops it with the text kept',async()=>{
  let answers=[{ok:false,json:async()=>({code:'studio_conflict'})},{ok:true,json:async()=>({project:{revision:'r3'}})}];
  let h=harness({respond:()=>answers.shift()});
  h.props.onRefresh=async()=>{h.props.project={revision:'r2',dealers:[h.props.dealer]};h.render();return h.props.project};
  h.button(h.render(),'Ändra personlighet').props.onClick();h.find(h.render(),'textarea')[0].props.onChange({target:{value:'Min text'}});
  h.find(h.render(),'form')[0].props.onSubmit({preventDefault(){}});await settle();let tree=h.render();
  assert.deepEqual(h.calls.map(call=>call.body.expectedRevision),['r1','r2']);assert.equal(h.calls[1].body.personaProfile.persona,'Min text');
  assert.equal(h.saved[0].revision,'r3');assert.match(h.text(tree),/Personligheten är sparad/);assert.deepEqual(h.busy,[true,false]);
  answers=[{ok:false,json:async()=>({code:'studio_conflict'})}];
  h=harness({respond:()=>answers.shift()});
  h.props.onRefresh=async()=>{const other={...h.props.dealer,personaProfile:{...persona.automaticDealerPersonaProfile('sv'),persona:'Någon annans text'}};h.props.dealer=other;h.props.project={revision:'r2',dealers:[other]};h.render();return h.props.project};
  h.button(h.render(),'Ändra personlighet').props.onClick();h.find(h.render(),'textarea')[0].props.onChange({target:{value:'Min text'}});
  h.find(h.render(),'form')[0].props.onSubmit({preventDefault(){}});await settle();tree=h.render();
  assert.equal(h.calls.length,1);assert.equal(h.saved.length,0);assert.match(h.text(tree),/Någon annan har ändrat personligheten/);
  assert.equal(h.find(tree,'textarea')[0].props.value,'Min text');assert.deepEqual(h.busy,[true,false]);
  h.find(tree,'form')[0].props.onSubmit({preventDefault(){}});await settle();
  assert.equal(h.calls.length,2);assert.equal(h.calls[1].body.expectedRevision,'r2');
});

for(const change of ['project','dealer','dirty','unmount'])test(`late persona response cannot replace ${change} scope`,async()=>{
  let finish;const h=harness({respond:()=>new Promise(resolve=>{finish=resolve})});
  h.button(h.render(),'Ändra personlighet').props.onClick();h.find(h.render(),'textarea')[0].props.onChange({target:{value:'Utkast'}});
  const submit=h.find(h.render(),'form')[0].props.onSubmit;submit({preventDefault(){}});submit({preventDefault(){}});
  assert.equal(h.calls.length,1,'pending guard works before a render');assert.deepEqual(h.busy,[true]);
  if(change==='project')h.props.project={...h.props.project,clipLabels:{draft:'new unsaved edit'}};
  if(change==='dealer')h.props.dealer={id:'jakob-2',label:'Jakob'};
  if(change==='dirty')h.props.projectDirty=true;
  if(change==='unmount'){h.unmount();assert.equal(h.calls[0].signal.aborted,true);assert.equal(h.dirty.at(-1),false)}else h.render();
  finish({ok:true,json:async()=>({project:{revision:'late'}})});await settle();
  assert.equal(h.saved.length,0);assert.deepEqual(h.busy,[true,false]);
});
test('a dealer without a saved or registered persona shows the automatic persona in one status line',()=>{
  const h=harness({dealer:{id:'robot',label:'Robot'}}),text=h.text(h.render());
  assert.match(text,/Automatisk persona · redigera för att anpassa/);
  assert.match(text,/Spelbordets språk · högst 2 meningar och/);
  assert.deepEqual(persona.dealerPersonaProfileView(h.props.dealer).profile.replyStyle,{maxSentences:2,maxCharacters:130},'the middle of the reply-length bounds');
  assert.equal(text.includes('Standardförslag'),false);
  const saved=harness({dealer:{id:'robot',label:'Robot',personaProfile:{...persona.automaticDealerPersonaProfile('sv'),persona:'Lugn robot.'}}});
  assert.match(saved.text(saved.render()),/Sparad/);assert.equal(saved.text(saved.render()).includes('Automatisk persona'),false);
});
