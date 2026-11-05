import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {addDealer,createEmptyProject} from '../../../../packages/presentation/contracts/studio-model.mjs';

const require=createRequire(import.meta.url),React=require('react'),{transformSync}=require('esbuild');
const expand=node=>{while(node&&typeof node.type==='function')node=node.type(node.props);return node;};
const nodes=(raw,match)=>{const node=expand(raw);return !node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(child=>nodes(child,match)):[...(match(node)?[node]:[]),...nodes(node.props?.children,match)];};
const text=raw=>{const node=expand(raw);return typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):'';};
const ui={Button:({children,...props})=>React.createElement('button',props,children),buttonVariants:()=>'',cn:()=>''};
const dialogs={Dialog:({open,title,description,children,footer,onClose,busy})=>open?React.createElement('dialog',{'aria-busy':busy,onClose},title,description,children,footer):null,DialogSteps:()=>null};
const hub={Card:({title,children})=>React.createElement('section',null,title,children),Chip:({children})=>children,Note:({children})=>children};
// The kit's table parts (Miljö's technical checks) as plain table elements.
const table=Object.fromEntries([['Table','table'],['TableHeader','thead'],['TableBody','tbody'],['TableRow','tr'],['TableHead','th'],['TableCell','td']].map(([name,tag])=>[name,({children,label,numeric,...props})=>React.createElement(tag,props,children)]));
// `lib/admin-navigation.ts` re-exports the shared menu module; the vm harness cannot load TypeScript through require.
const adminNavigation=await import('../../../../packages/navigation/admin-navigation.mjs');
function harness(name,props,overrides={},globals={}) {
  const url=new URL('../../client/admin/components/studio/'+name+'.tsx',import.meta.url),localRequire=createRequire(url),module={exports:{}},states=[],effects=[];
  let cursor=0;
  const hooks={...React,useState(initial){const i=cursor++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;return[states[i],value=>states[i]=typeof value==='function'?value(states[i]):value];},
    useRef(initial){const i=cursor++;return states[i]??={current:initial};},useCallback(fn,deps){const i=cursor++,old=states[i];if(!old||deps.some((value,j)=>value!==old.deps[j]))states[i]={deps,value:fn};return states[i].value;},
    useEffect(fn,deps){const i=cursor++,old=states[i];if(!old||deps.some((value,j)=>value!==old.deps[j])){states[i]={deps,cleanup:old?.cleanup};effects.push(()=>{states[i].cleanup?.();states[i].cleanup=fn();});}}};
  const code=transformSync(readFileSync(url,'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code;
  runInNewContext(code,{module,exports:module.exports,structuredClone,URL,URLSearchParams,AbortController,FormData,crypto:globalThis.crypto,window:new EventTarget(),...globals,require:dep=>{
    if(dep==='react')return hooks;if(dep==='lucide-react')return new Proxy({},{get:()=>()=>null});
    if(dep==='../ui/kit')return ui;if(dep==='../ui/dialog')return dialogs;if(dep==='../ui/hub')return hub;if(dep==='../ui/table')return table;
    if(dep==='../../lib/admin-navigation')return adminNavigation;
    if(Object.hasOwn(overrides,dep))return overrides[dep];return localRequire(dep);
  }});
  const Component=module.exports[name==='dealer-create-dialog'?'DealerCreateDialog':'DealerStudioV3'];
  const h={props,render(){cursor=0;return Component(props);},async settle(){for(let i=0;i<7;i++){h.render();while(effects.length)effects.shift()();await new Promise(resolve=>setImmediate(resolve));}},
    find(match){return nodes(h.render(),match)[0];},button(label){return h.find(node=>node.type==='button'&&text(node)===label);},input(){return h.find(node=>node.type==='input'&&!node.props.type);},
    alert(){return nodes(h.render(),node=>node.props?.role==='alert').map(text).join(' ');},unmount(){states.forEach(state=>state?.cleanup?.());}};
  return h;
}
function creation({existing=[],save,load}={}) {
  let project=createEmptyProject();for(const row of existing)project=addDealer(project,row.id,row.label);
  let remote={project,inventory:{videos:[]},catalog:{source:'registered'}},changes=0;
  const writes=[],routes=[];
  const props={open:true,workspace:remote,blocked:false,onWorkspaceChange:value=>{props.workspace=value;},onChanged:()=>changes++,onClose:()=>{props.open=false;}};
  const client={save:async next=>{writes.push(next);if(save)return save(next,value=>{remote={...remote,project:value};});remote={...remote,project:{...next,revision:'studio.project.2'}};return remote.project;},load:async()=>load?load(remote):remote};
  const h=harness('dealer-create-dialog',props,{'../../lib/connected-studio.mjs':{createStudioClient:()=>client},'../../../runtime/navigation':{navigate:href=>{routes.push(href);return true;}},'./dealer-studio-v3':{DealerStudioV3:props=>React.createElement('intake',props)}});
  return Object.assign(h,{writes,routes,changes:()=>changes,client,intake:()=>h.find(node=>node.type==='intake'),submit:()=>h.find(node=>node.type==='form').props.onSubmit({preventDefault(){}}),name:value=>h.input().props.onChange({target:{value}})});
}

test('creation waits for one confirmed save, then intake and navigation use the exact dealer ID',async()=>{
  let release;const h=creation({existing:[{id:'saga',label:'Saga'}],save:next=>new Promise(resolve=>{release=()=>resolve({...next,revision:'studio.project.2'});})});
  await h.settle();h.name('Saga');await h.settle();const submit=h.find(node=>node.type==='form').props.onSubmit;
  submit({preventDefault(){}});submit({preventDefault(){}});await h.settle();
  assert.equal(h.writes.length,1);assert.equal(h.intake(),undefined);assert.deepEqual(h.routes,[]);
  const candidate=h.writes[0];assert.deepEqual(candidate.dealers.find(row=>row.id==='saga-2'),{id:'saga-2',label:'Saga'});
  assert.ok(candidate.lines.filter(row=>row.dealerId==='saga-2').every(row=>row.variants.every(variant=>variant.videoGenerationId===null)));
  assert.equal(candidate.lanes?.some(lane=>lane.dealers.includes('saga-2'))??false,false);
  release();await h.settle();assert.equal(h.intake().props.dealerId,'saga-2');assert.equal(h.changes(),1);
  submit({preventDefault(){}});await h.settle();assert.equal(h.writes.length,1,'a stale submit cannot recreate a confirmed dealer');
  h.button('Öppna klipp').props.onClick();assert.deepEqual(h.routes,['/admin/dealers/saga-2?flik=klipp&panel=intake']);assert.equal(h.props.open,false);
});

test('lost create response is read back without repeating the write',async()=>{
  const h=creation({save:async(next,commit)=>{commit({...next,revision:'studio.project.2'});throw Error('Svaret försvann');}});
  await h.settle();h.name('Saga');h.submit();await h.settle();
  assert.equal(h.writes.length,1);assert.equal(h.intake().props.dealerId,'saga');assert.equal(h.alert(),'');
});

test('an explicit rejection never claims a concurrent identical dealer; a new save chooses a free ID',async t=>{
  for(const statusCode of [403,409,422])await t.test(String(statusCode),async()=>{
    const h=creation({save:async(next,commit)=>{
      commit({...next,revision:'studio.project.2'}); // Another administrator won the same name and proposed ID.
      throw Object.assign(Error('Sparningen nekades'),{statusCode});
    }});
    await h.settle();h.name('Saga');h.submit();await h.settle();
    assert.equal(h.writes.length,1);assert.equal(h.intake(),undefined);assert.equal(h.changes(),0);assert.equal(h.input().props.value,'Saga');
    assert.equal(h.props.workspace.project.dealers.find(row=>row.id==='saga').label,'Saga');assert.match(h.alert(),/Sparningen nekades/);
    h.client.save=async next=>{h.writes.push(next);return{...next,revision:'studio.project.3'};};
    h.submit();await h.settle();assert.equal(h.writes.length,2);assert.equal(h.intake().props.dealerId,'saga-2');assert.equal(h.changes(),1);
  });
});

test('a failed save preserves the name and an unreadable outcome stays pending across close and reopen',async()=>{
  let unreadable=true;const h=creation({save:async()=>{throw Error('Nätfel');},load:remote=>{if(unreadable)throw Error('Kan inte läsa');return remote;}});
  await h.settle();h.name('Saga');h.submit();await h.settle();
  assert.equal(h.input().props.value,'Saga');assert.equal(h.intake(),undefined);assert.ok(h.button('Kontrollera sparningen'));
  h.button('Stäng').props.onClick();h.props.open=true;await h.settle();h.submit();assert.equal(h.writes.length,1);
  unreadable=false;h.button('Kontrollera sparningen').props.onClick();await h.settle();
  assert.equal(h.input().props.value,'Saga');assert.equal(h.button('Kontrollera sparningen'),undefined);assert.equal(h.writes.length,1);
  h.client.save=async next=>{h.writes.push(next);return{...next,revision:'studio.project.2'};};h.submit();await h.settle();assert.equal(h.intake().props.dealerId,'saga');assert.equal(h.writes.length,2);
});

test('a response without the proposed dealer cannot unlock intake and blocked creation never writes',async()=>{
  const h=creation({save:async()=>createEmptyProject()});await h.settle();h.name('Saga');h.props.blocked=true;h.submit();assert.equal(h.writes.length,0);
  h.props.blocked=false;h.submit();await h.settle();assert.equal(h.intake(),undefined);assert.equal(h.input().props.value,'Saga');assert.match(h.alert(),/kunde inte bekräftas/);
});

test('failed intake keeps the confirmed dealer, and closing or opening clips cannot discard its draft',async()=>{
  const h=creation();await h.settle();h.name('Saga');h.submit();await h.settle();
  h.intake().props.onDirtyChange(true);h.button('Stäng').props.onClick();h.button('Öppna klipp').props.onClick();await h.settle();
  assert.equal(h.props.open,true);assert.deepEqual(h.routes,[]);assert.match(h.alert(),/Spara underlaget/);assert.equal(h.intake().props.dealerId,'saga');
  h.intake().props.onDirtyChange(false);h.intake().props.onSaved();await h.settle();h.button('Öppna klipp').props.onClick();assert.equal(h.writes.length,1);assert.equal(h.routes.length,1);
});

function intake({post,upload,dealerId='saga-2',readId=dealerId}={}) {
  const requests=[],uploads=[],saved=[],dirty=[];let state={dealer:{id:readId,label:'Saga'},revision:null,versions:[],materials:[]};
  const props={dealerId,workspace:null,intake:true,initialTitle:'Saga · underlag',onChanged(){},onDirtyChange:value=>dirty.push(value),onSaved:version=>saved.push(version)};
  const h=harness('dealer-studio-v3',props,{'../../../runtime/navigation':{default:'a'},'./ai-background-dialog':{AiBackgroundDialog:()=>null},'./ai-chair-dialog':{AiChairDialog:()=>null},'./studio-material-intake':{StudioMaterialIntake:()=>null},
    '../../../../lib/upload-native-video.mjs':{uploadNativeVideo:async(file,metadata)=>{uploads.push({file,metadata});return upload?upload(file,metadata):{id:'11111111-1111-4111-8111-111111111111'};}}},
    {fetch:async(url,options={})=>{
      if(options.method!=='POST')return Response.json(state);
      const request={url,options,body:options.body instanceof FormData?JSON.parse(options.body.get('metadata')):JSON.parse(options.body)};requests.push(request);
      const custom=await post?.(request,requests.length);if(custom)return custom;
      const version={id:request.body.requestId,sequence:1,title:request.body.title,description:request.body.description,framing:request.body.framing,source:null,manifests:{}};
      state={...state,revision:1,versions:[version]};return Response.json({version,revision:1});
    }});
  return Object.assign(h,{requests,uploads,saved,dirty,description:value=>h.find(node=>node.type==='textarea').props.onChange({target:{value}}),
    media:()=>h.find(node=>node.props?.role==='group'),fileInput:()=>h.find(node=>node.type==='input'&&node.props.type==='file'),
    choose:(file,method='file')=>{if(method==='file')h.fileInput().props.onChange({target:{files:[file]}});else h.media().props[method==='paste'?'onPaste':'onDrop']({preventDefault(){},clipboardData:{files:[file]},dataTransfer:{files:[file]}});}});
}

test('description-only intake saves against the confirmed dealer without uploading or generating media',async()=>{
  const h=intake();await h.settle();h.description('Vit skjorta och lugnt uttryck.');await h.settle();h.button('Spara underlag').props.onClick();await h.settle();
  assert.equal(h.requests.length,1);assert.match(h.requests[0].url,/\/api\/forge\/saga-2\/studio$/);assert.equal(h.requests[0].body.description,'Vit skjorta och lugnt uttryck.');
  assert.equal(h.uploads.length,0);assert.equal(h.saved.length,1);assert.equal(h.dirty.at(-1),false);h.unmount();
});

test('pasted, dropped and chosen images keep their bytes and description through save failure and retry',async t=>{
  for(const method of ['paste','drop','file'])await t.test(method,async()=>{
    const file=new File([new Uint8Array(32).fill(7)],'source.png',{type:'image/png'}),h=intake({post:(_request,count)=>count===1?Response.json({message:'Försök igen'},{status:409}):null});
    await h.settle();h.description('Behåll kläderna.');await h.settle();h.choose(file,method);await h.settle();h.button('Spara underlag').props.onClick();await h.settle();
    assert.match(h.alert(),/Försök igen/);assert.equal(h.find(node=>node.type==='textarea').props.value,'Behåll kläderna.');assert.match(text(h.render()),/source.png/);assert.equal(h.saved.length,0);
    h.button('Läs in senaste').props.onClick();await h.settle();h.button('Spara underlag').props.onClick();await h.settle();
    assert.equal(h.requests.length,2);assert.equal(h.requests[0].body.requestId,h.requests[1].body.requestId);assert.equal(h.requests[1].body.description,'Behåll kläderna.');
    assert.equal(h.requests[1].options.body.get('file'),file);assert.equal(h.saved.length,1);assert.equal(h.uploads.length,0);h.unmount();
  });
});

test('pasted video and a duplicate click upload once; commit retry reuses the same registered media and dealer',async()=>{
  let release;const h=intake({upload:()=>new Promise(resolve=>{release=()=>resolve({id:'11111111-1111-4111-8111-111111111111'});}),post:(_request,count)=>count===1?Response.json({message:'Samtidig ändring'},{status:409}):null});
  await h.settle();h.choose(new File([new Uint8Array(64)],'silent.mp4',{type:'video/mp4'}),'paste');await h.settle();
  const save=h.button('Spara underlag').props.onClick;save();save();await h.settle();assert.equal(h.uploads.length,1);release();await h.settle();
  assert.equal(h.saved.length,0);assert.equal(h.uploads[0].metadata.dealerId,'saga-2');h.button('Spara underlag').props.onClick();await h.settle();
  assert.equal(h.uploads.length,1);assert.equal(h.requests.length,2);assert.equal(h.requests[0].body.requestId,h.requests[1].body.requestId);
  assert.equal(h.requests[1].body.sourceMediaId,'11111111-1111-4111-8111-111111111111');assert.ok(h.requests.every(row=>row.url.endsWith('/saga-2/studio')));assert.equal(h.saved.length,1);h.unmount();
});

test('an unconfirmed version response preserves the draft, while another dealer read never permits a save',async()=>{
  const h=intake({post:()=>Response.json({version:{id:'unrelated'},revision:1})});await h.settle();h.description('Kvar efter fel');await h.settle();h.button('Spara underlag').props.onClick();await h.settle();
  assert.equal(h.saved.length,0);assert.equal(h.find(node=>node.type==='textarea').props.value,'Kvar efter fel');assert.equal(h.dirty.at(-1),true);assert.match(h.alert(),/kunde inte bekräftas/);h.unmount();
  const other=intake({readId:'wrong-dealer'});await other.settle();other.description('Fel dealer');await other.settle();other.button('Spara underlag').props.onClick();await other.settle();assert.equal(other.requests.length,0);assert.match(other.alert(),/inte till vald dealer/);other.unmount();
});
