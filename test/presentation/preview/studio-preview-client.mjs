import {initializePreviewControls,mountPlayerReturn} from '../../../services/game/public/player-entry-controls.mjs';
import {createBlackjackBetControls,LIMITS} from '../../../services/game/public/blackjack-bet-controls.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import { STUDIO_PREVIEW_NOTICE, createStudioPreviewClient, studioPreviewFromDocument, validateStudioPreviewSession, requestEmbeddedStudioPreviewClose } from '../../../services/game/public/studio-preview-client.mjs';
import { decorateGameEntryHtml, validateStudioPreview } from '../../../services/game/public/game-entry-contract.mjs';
import { validateComposition } from '../../../packages/presentation/runtime/presentation-composition.mjs';
import { readChoices, writeChoices, choicesStorageKey } from '../../../packages/presentation/runtime/player-choices.mjs';
import { dealerVersionPath } from '../../../services/game/public/dealer-version-switcher.mjs';
import { createLocalPresentation } from '../../../services/game/public/local-presentation.mjs';
const id='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222', asset='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const context={sessionId:id,presentationLaneId:'evening',projectRevision:'revision:7',expiresAt:'2030-01-01T00:00:00.000Z'};

const {parse}=createRequire(new URL('../../../apps/studio/package.json',import.meta.url))('next/dist/compiled/acorn');
const appSource=await readFile(new URL('../../../services/game/public/app.mjs',import.meta.url),'utf8');
const appTree=parse(appSource,{ecmaVersion:'latest',sourceType:'module'});
function clickHandler(selector){
 const statement=appTree.body.find(node=>node.type==='ExpressionStatement'&&node.expression.type==='AssignmentExpression'
  &&node.expression.left.type==='MemberExpression'&&node.expression.left.property.name==='onclick'
  &&node.expression.left.object.type==='CallExpression'&&node.expression.left.object.callee.name==='$'
  &&node.expression.left.object.arguments[0]?.value===selector);
 assert.ok(statement,`actual ${selector} handler must exist`);
 const node=statement.expression.right;return appSource.slice(node.start,node.end);
}
function appFunction(name){
 const node=appTree.body.find(node=>node.type==='FunctionDeclaration'&&node.id.name===name);
 assert.ok(node,`actual ${name} function must exist`);return appSource.slice(node.start,node.end);
}
function insuranceClient({balance=5,stakes=[20],command}={}){
 const elements=new Map(),sent=[],hints=[],entries=[];
 const $=selector=>{if(!elements.has(selector))elements.set(selector,{disabled:false,hidden:false,value:'123456789012',classList:{add(){},remove(){}}});return elements.get(selector);};
 const runtime=Function('$','initial','sent','hint','ledger','command',`
  let {balance,stakes}=initial,busy=false,round={phase:'insurance',hands:stakes.map(stake=>({stake})),boxes:stakes.map(stake=>({stake})),dealer:[],live(){return this.hands;}};
  let bets=[];const seatEls=[],studioPreview=false,depositAmt=20,LIMITS={max:100};
  const ensureLogin=async()=>true,api=async()=>({balance:balance+20}),toast=()=>{},sfx={play(){}},fmt=String;
  const renderBetControls=()=>{},layoutDealControl=()=>{},betTotal=()=>0,roundView=x=>x,afterDealChoreo=()=>{};
  const gameApi={session:async()=>({authenticated:true})},document={body:{classList:{add(){}}}},localCards=null;
  const showShoe=()=>{},setBanner=()=>{},clearTable=()=>{},renderBoxHands=()=>{},updateBadge=()=>{};
  const tableError=()=>{busy=true;renderBets();};
  const tableCommand=async(op,payload)=>{if(op==='state')return {round,balance};sent.push({op,...payload});return command?command():{round:{phase:'decisions',hands:[]},balance:balance-(payload.take?stakes.reduce((n,v)=>n+v/2,0):0)};};
  ${appFunction('renderBets')}
  ${appFunction('resolveIns')}
  ${appFunction('prepareTable')}
  $('#cashier-pay').onclick=${clickHandler('#cashier-pay')};
  $('#ins-yes').onclick=${clickHandler('#ins-yes')};$('#ins-no').onclick=${clickHandler('#ins-no')};
  renderBets();
  return {resolveIns,restore:()=>{busy=true;return prepareTable();},setBalance:value=>{balance=value;renderBets();},state:()=>({balance,busy,phase:round.phase})};
 `)($,{balance,stakes},sent,(...args)=>hints.push(args),(...args)=>entries.push(args),command);
 return {...runtime,sent,hints,entries,$,click:selector=>{const node=$(selector);if(!node.disabled)return node.onclick();}};
}

test('actual insurance buttons refresh after deposit and preserve explicit Yes or No',async()=>{
 const f=insuranceClient();assert.equal(f.$('#ins-yes').disabled,true);
 await f.click('#ins-yes');assert.deepEqual(f.sent,[]);
 await f.click('#cashier-pay');assert.equal(f.state().balance,25);assert.equal(f.$('#ins-yes').disabled,false);
 await f.click('#ins-yes');assert.deepEqual(f.sent,[{op:'insurance',take:true}]);
 assert.equal(f.state().balance,15);assert.deepEqual(f.entries,[['deposit',20],['insurance',-10]]);
 const low=insuranceClient({balance:14,stakes:[20,10]});
 await low.resolveIns(true);assert.deepEqual(low.sent,[]);assert.match(low.hints[0][1],/15/);
 assert.equal(low.$('#insurance').hidden,false);assert.equal(low.state().busy,false);
 await low.click('#ins-no');assert.deepEqual(low.sent,[{op:'insurance',take:false}]);assert.deepEqual(low.entries,[]);
});

test('restoring an insurance offer enables only the choices funded by the current balance',async()=>{
 for(const balance of [5,10]){
  const f=insuranceClient({balance});await f.restore();
  assert.equal(f.$('#ins-yes').disabled,balance<10);assert.equal(f.$('#ins-no').disabled,false);
  assert.equal(f.state().busy,false);assert.equal(f.$('#insurance').hidden,false);
 }
});

test('insurance locks both choices in flight and a failed command cannot undo a later balance update',async()=>{
 let reject;
 const pending=new Promise((_resolve,no)=>{reject=no;}),f=insuranceClient({balance:25,command:()=>pending});
 const first=f.click('#ins-yes');assert.equal(f.state().balance,25);
 assert.equal(f.$('#ins-yes').disabled,true);assert.equal(f.$('#ins-no').disabled,true);
 await f.resolveIns(true);await f.resolveIns(false);assert.equal(f.sent.length,1);
 f.setBalance(45);assert.equal(f.$('#ins-yes').disabled,true);
 reject(Error('Failed to fetch'));await first;
 assert.equal(f.state().balance,45);assert.deepEqual(f.entries,[]);assert.equal(f.$('#ins-no').disabled,true);
});
function bettingButtons({bets=[{main:0,pp:0,tp:0}],balance=10000,selected=5,undoStack=[],round=null,busy=false}={}){
 const renders=[],sounds=[],hints=[];
 const runtime=Function('initial','LIMITS','sfx','hint','fmt','renderBets',`
  let {bets,balance,selected,undoStack,round,busy}=initial;
  const betTotal=()=>bets.reduce((sum,b)=>sum+b.main+b.pp+b.tp,0);
  const playedBoxes=()=>bets.map((_,i)=>i);
  return {max:${clickHandler('#max-btn')},undo:${clickHandler('#undo-btn')},clear:${clickHandler('#clear-btn')},
   state:()=>({bets,undoStack,balance,round,busy})};
 `)(structuredClone({bets,balance,selected,undoStack,round,busy}),LIMITS,{play:sound=>sounds.push(sound)},(...args)=>hints.push(args),String,()=>renders.push(true));
 return {...runtime,renders,sounds,hints};
}
test('embedded preview requests only its own closure at the current origin; standalone return stays unchanged',()=>{
 const calls=[],target={location:{origin:'https://studio.test'},parent:{postMessage:(...args)=>calls.push(args)}};
 assert.equal(requestEmbeddedStudioPreviewClose(context,target),true);
 assert.deepEqual(calls,[[{type:'croupier:studio-preview-close',sessionId:id},'https://studio.test']]);
 assert.throws(()=>requestEmbeddedStudioPreviewClose({...context,sessionId:'bad'},target));
 const standalone={location:target.location};standalone.parent=standalone;
 assert.equal(requestEmbeddedStudioPreviewClose(context,standalone),false);
 assert.equal(requestEmbeddedStudioPreviewClose(null,target),false);assert.equal(calls.length,1);
});
const metadata=value=>({authenticated:true,guest:false,preview:true,studioPreview:value,externalServices:{ai:false,speech:false},dealerAvailability:[{id:'astrid',label:'Astrid',playable:true,reason:null},{id:'linnea',label:'Linnea',playable:false,reason:'studio_preview_idle_required'}]});
const choices={dealers:['astrid','elin'],dealerDefault:'astrid',tableColors:[],tableDefault:null,background:{enabled:true,mode:'baked',allowed:[],default:null}};
const registry=[{id:'astrid',label:'Astrid'},{id:'elin',label:'Elin'}];
const dataset={gameLocalDealer:'astrid',gameRegisteredDealers:JSON.stringify(registry),gameLane:'evening',gameDealer:'astrid',gamePresentation:'local',gameChoices:JSON.stringify(choices),studioPreview:JSON.stringify(context)};
const composition={schemaVersion:1,dealer:{enabled:true,compatibility:'per-clip'},
 table:{enabled:true,default:asset,allowed:[asset]},background:{enabled:true,mode:'image',default:null,allowed:[]},
 assets:[{id:asset,role:'table',label:'Testbord',contentType:'image/png',src:'/api/studio-preview/'+id+'/layers/'+asset}]};
test('preview metadata binds document, snapshot, exact session path and private composition',()=>{
 assert.deepEqual(validateStudioPreview(context),context);
 const d={...dataset,gameComposition:JSON.stringify(composition)};
 assert.deepEqual(studioPreviewFromDocument(d,'/studio-preview/'+id),context);
 assert.equal(studioPreviewFromDocument({},'/blackjack'),null);
 for(const [data,path]of [[{},'/studio-preview/'+id],[d,'/blackjack'],[d,'/studio-preview/'+other],
  [{...d,gameOperator:'example'},'/studio-preview/'+id],[{...d,gameLane:'other'},'/studio-preview/'+id],
  [{...d,gameComposition:JSON.stringify({...composition,assets:[{...composition.assets[0],src:composition.assets[0].src.replace(id,other)}]})},'/studio-preview/'+id]]) assert.throws(()=>studioPreviewFromDocument(data,path));
 for(const bad of [{...context,projectRevision:7},{...context,operator:'example'},{...context,sessionId:'../other'}])assert.throws(()=>validateStudioPreview(bad));
 const html=decorateGameEntryHtml('<html lang="sv">',{lane:'evening',dealer:'astrid',presentation:'local',localDealer:'astrid',registeredDealers:registry,choices,composition,studioPreview:context});
 assert.match(html,/data-studio-preview="/);assert.match(html,/revision:7/);
 assert.throws(()=>decorateGameEntryHtml('<html>',{lane:'evening',dealer:'astrid',presentation:'local',studioPreview:context,operator:'example'}));
 assert.deepEqual(validateComposition(composition),composition);
 for(const src of [composition.assets[0].src+'?bypass=1','//other.example/'+asset,'/api/studio-preview/bad/layers/'+asset,composition.assets[0].src.replace(asset,other)])
  assert.throws(()=>validateComposition({...composition,assets:[{...composition.assets[0],src}]}));
});
test('two preview clients and the ordinary game keep separate explicit transports',async()=>{
 const calls=[],fetchImpl=async(path,init)=>{calls.push({path,init});return new Response('{}');};
 const a=createStudioPreviewClient({context,fetchImpl}),b=createStudioPreviewClient({context:{...context,sessionId:other},fetchImpl}),live=createStudioPreviewClient({fetchImpl});
 const body=JSON.stringify({op:'state',id:'client-cannot-authorize'});
 await Promise.all([a.request('/api/table',{method:'POST',body}),b.request('/api/table',{method:'POST',body}),live.request('/api/table',{method:'POST',body})]);
 assert.deepEqual(calls.map(row=>row.path),['/api/studio-preview/'+id+'/table','/api/studio-preview/'+other+'/table','/api/table']);
 assert.ok(calls.every(row=>row.init.body===body));assert.equal(calls[0].init.credentials,'same-origin');assert.equal(calls[0].init.redirect,'error');assert.equal(calls[2].init.credentials,undefined);
 await a.request('/api/presentation/config?dealerId=linnea');assert.equal(calls.at(-1).path,'/api/studio-preview/'+id+'/presentation/config?dealerId=linnea');
 const before=calls.length;
 for(const path of ['/api/deposit','/api/currency','/api/auth/logout','/api/bo/config','/api/chat/memory','/chat','//other.example/api/table','/api/table?operator=live'])
  await assert.rejects(a.request(path,{method:'POST'}));
 assert.equal(calls.length,before);
});
test('expired, mismatched and revoked sessions fail closed without a live fallback',async()=>{
 let calls=0;
 const expired=createStudioPreviewClient({context,now:()=>Date.parse(context.expiresAt),fetchImpl:()=>{calls++;}});
 await assert.rejects(expired.request('/api/auth/session'),{code:'studio_preview_expired'});assert.equal(calls,0);
 assert.deepEqual(validateStudioPreviewSession(metadata(context),context).studioPreview,context);
 assert.throws(()=>validateStudioPreviewSession(metadata({...context,sessionId:other}),context));
 assert.throws(()=>validateStudioPreviewSession({...metadata(context),preview:false},context));
 const revoked=createStudioPreviewClient({context,fetchImpl:async()=>{calls++;return new Response('{}',{status:403});}});
 await assert.rejects(revoked.request('/api/player',{method:'POST'}),{code:'studio_preview_unavailable'});assert.equal(calls,1);
 const a=createStudioPreviewClient({context});
 assert.equal(a.mediaUrl({id:asset}),'/api/studio-preview/'+id+'/videos/'+asset);
 assert.throws(()=>a.mediaUrl({id:asset,src:'/api/presentation/videos/'+asset}));
 assert.throws(()=>a.mediaUrl({id:asset,src:'/api/studio-preview/'+other+'/videos/'+asset}));
});
test('preview preference keys never read or overwrite ordinary or other preview choices',()=>{
 const map=new Map(),storage={getItem:key=>map.get(key),setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)};
 writeChoices(storage,'example',{dealer:'elin'});
 writeChoices(storage,undefined,{dealer:'astrid'},id);
 writeChoices(storage,undefined,{dealer:'saga'},other);
 assert.deepEqual(readChoices(storage,'example'),{dealer:'elin'});
 assert.deepEqual(readChoices(storage,undefined,id),{dealer:'astrid'});
 assert.deepEqual(readChoices(storage,undefined,other),{dealer:'saga'});
 writeChoices(storage,undefined,{},id);
 assert.equal(map.has(choicesStorageKey(undefined,id)),false);
 assert.deepEqual(readChoices(storage,'example'),{dealer:'elin'});assert.deepEqual(readChoices(storage,undefined,other),{dealer:'saga'});
});
test('dealer switching retains preview session and rejects foreign context',t=>{
 const oldDocument=globalThis.document,oldLocation=globalThis.location;
 t.after(()=>{globalThis.document=oldDocument;globalThis.location=oldLocation;});
 globalThis.document={documentElement:{dataset}};
 globalThis.location={pathname:'/studio-preview/'+id,origin:'https://test.example'};
 assert.equal(dealerVersionPath('elin','original','?operator=live&table=foreign&lane=wrong'),'/studio-preview/'+id+'?dealer=elin');
 assert.throws(()=>dealerVersionPath('nora','original')); // Active but absent from this preview registry.
 assert.throws(()=>dealerVersionPath('mei','original')); // Retired dealers remain blocked.
 globalThis.location.pathname='/studio-preview/'+other;assert.throws(()=>dealerVersionPath('elin','original'));
});
test('own dealer starts its exact preview idle and cannot select paid OpenClaw modes',async t=>{
 const oldDocument=globalThis.document;
 const nodes=[];
 const node=tag=>({tag,children:[],dataset:{},style:{},append(...children){this.children.push(...children);},setAttribute(){},remove(){},getContext(){return {drawImage(){}};}});
 globalThis.document={hidden:false,createElement:tag=>{const result=node(tag);nodes.push(result);return result;},addEventListener(){},removeEventListener(){}};
 let presentation;
 t.after(()=>{presentation?.close();globalThis.document=oldDocument;});
 const video={id:asset,dealer:'linnea',fileName:'idle.webm',sha256:'a'.repeat(64),src:'/api/studio-preview/'+id+'/videos/'+asset};
 const config={defaultMode:'active',projectRevision:context.projectRevision,inventory:{videos:[video],families:[]},dealerIdle:{linnea:video}};
 const calls=[],frames=[];
 const transport=createStudioPreviewClient({context,fetchImpl:async(path)=>{calls.push(path);return Response.json(config);}});
 const host=node('host');
 presentation=await createLocalPresentation({host,dealerId:'linnea',transport,version:()=>0,receipt(){},onIdle(){},onBusy(){},muted:()=>false,
  player:{playLocalClip(media,options){frames.push(media);return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')),{once:true}));}}});

 presentation.start();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(frames.length,1);assert.equal(frames[0].media.src,video.src);
 assert.deepEqual(calls,['/api/studio-preview/'+id+'/presentation/config?dealerId=linnea','/api/studio-preview/'+id+'/presentation/config?dealerId=linnea']);
 const select=nodes.find(row=>row.tag==='select');
 assert.equal(select.value,'off');assert.deepEqual(select.children.map(row=>row.value),['off','rules','random']);
 await presentation.observeChat('Never send to paid AI');assert.equal(calls.length,2);
 presentation.close();
});

async function controlsFixture(studioPreview=null) {
 const nodes=new Map(),hints=[],link={search:''};
 const node=key=>{if(!nodes.has(key))nodes.set(key,{});return nodes.get(key);};
 const state={studioPreview,round:null,busy:false,SEATS:7,selected:5,
  bets:Array.from({length:7},()=>({main:0,pp:0,tp:0})),undoStack:[],DEALER:{key:'astrid'},location:link,
  document:{querySelectorAll:()=>[]},$:node,buildChips(){},renderBets(){},hint:(...args)=>hints.push(args),
  fmt:String,console:{info(){}},flyChip(){},sfx:{play(){}},
  dealerVersionPath:()=>assert.fail('preset must not navigate'),ensureLogin:()=>assert.fail('invalid restored bets must not request login'),
  dealSequence:()=>assert.fail('invalid restored bets must not reach the server')};
 state.balance=10000000;
 const controls=createBlackjackBetControls({...state,state});
 node('#double-btn').onclick=controls.doubleBets;node('#deal-now').onclick=controls.startRound;
 return {state,controls,node,hints,link,render:controls.renderControls};
}

test('actual Classic controls retain main and side caps and reject oversized restored drafts without sending them',async()=>{
 const f=await controlsFixture();
 f.state.selected=1000;for(const field of ['main','main','pp','tp'])f.controls.placeBet(0,field,{});
 f.state.selected=5;for(const field of ['main','pp','tp'])f.controls.placeBet(0,field,{});
 assert.deepEqual(f.state.bets[0],{main:2000,pp:1000,tp:1000});
 f.render();assert.equal(f.node('#deal-now').disabled,false);
 for(const [main,pp,tp] of [[50000,0,0],[5,1001,0],[5,0,1001]]){
  f.state.bets[0]={main,pp,tp};f.render();
  assert.equal(f.node('#deal-now').disabled,true);assert.match(f.node('#deal-now').title,/Reduce or clear/);
  await f.node('#deal-now').onclick();
  assert.deepEqual(f.state.bets[0],{main,pp,tp},'unsubmitted choices stay available to edit');
  assert.equal(f.hints.at(-1)[0],'CLASSIC LIMIT');
 }
 f.state.bets[0]={main:4,pp:0,tp:0};f.render();assert.equal(f.node('#deal-now').disabled,true);
 f.state.bets[0].main=5;f.render();assert.equal(f.node('#deal-now').disabled,false);
});

test('doubling respects existing Classic side caps as well as main cap and balance',async()=>{
 const f=await controlsFixture();
 for(const key of ['pp','tp']){
  f.state.bets[0]={main:100,pp:0,tp:0,[key]:500};f.render();
  assert.equal(f.node('#double-btn').disabled,false);f.node('#double-btn').onclick();f.render();
  assert.equal(f.state.bets[0].main,200);assert.equal(f.state.bets[0][key],1000);
  assert.equal(f.node('#double-btn').disabled,true);
  const before=structuredClone(f.state.bets);f.node('#double-btn').onclick();assert.deepEqual(structuredClone(f.state.bets),before);
 }
 f.state.bets[0]={main:2000,pp:0,tp:0};f.render();assert.equal(f.node('#double-btn').disabled,true);
 f.state.bets[0]={main:100,pp:0,tp:0};f.state.balance=199;f.render();assert.equal(f.node('#double-btn').disabled,true);
});

test('MAX preserves main and side bets when the selected chip cannot fit the remaining balance',()=>{
 for(const selected of [1000,500]){
  const bets=[{main:5,pp:100,tp:25}],undoStack=[{box:0,field:'main',value:5},{box:0,field:'pp',value:100},{box:0,field:'tp',value:25}];
  const f=bettingButtons({bets,balance:1000,selected,undoStack});
  f.max();
  const added=selected===500?500:0;
  assert.deepEqual(f.state().bets,[{main:5+added,pp:100,tp:25}]);
  assert.deepEqual(f.state().undoStack,added?[...undoStack,{box:0,field:'main',value:added}]:undoStack);
  if(added){f.undo();assert.deepEqual(f.state().bets,bets,'undo removes only the MAX addition');}
  assert.equal(f.sounds.length,added?1:0);
 }
});

test('MAX adds whole selected chips round-robin within Classic caps and keeps undo and clear consistent',()=>{
 const bets=[{main:5,pp:10,tp:0},{main:10,pp:0,tp:25},{main:0,pp:0,tp:0}];
 const f=bettingButtons({bets,balance:250,selected:100});f.max();
 assert.deepEqual(f.state().bets,[{main:105,pp:10,tp:0},{main:110,pp:0,tp:25},{main:0,pp:0,tp:0}]);
 f.undo();assert.deepEqual(f.state().bets[1],bets[1]);
 f.undo();assert.deepEqual(f.state().bets,bets);
 f.clear();assert.deepEqual(f.state().bets,bets.map(()=>({main:0,pp:0,tp:0})));assert.deepEqual(f.state().undoStack,[]);
 const capped=bettingButtons({bets:[{main:1900,pp:1000,tp:1000}],selected:100,balance:10000});capped.max();
 assert.deepEqual(capped.state().bets,[{main:2000,pp:1000,tp:1000}]);
 const before=structuredClone(capped.state());capped.max();assert.deepEqual(capped.state(),before,'a capped MAX is a no-op');
 const empty=bettingButtons({bets:Array.from({length:7},()=>({main:0,pp:0,tp:0})),balance:1000,selected:500});empty.max();
 assert.deepEqual(empty.state().bets.map(b=>b.main),[0,0,0,1000,0,0,0]);
});

test('MAX, undo and clear stay locked during a round or an uncertain command',()=>{
 for(const lock of [{round:{phase:'decisions'}},{busy:true}]){
  const f=bettingButtons({bets:[{main:5,pp:5,tp:0}],undoStack:[{box:0,field:'main',value:5}],...lock});
  const before=structuredClone(f.state());f.max();f.undo();f.clear();assert.deepEqual(f.state(),before);assert.equal(f.renders.length,0);
 }
});

test('closing one preview addresses only its owner-bound session',async()=>{
 const calls=[],fetchImpl=async(path,options)=>{calls.push({path,options});return new Response(null,{status:204});};
 const a=createStudioPreviewClient({context,fetchImpl}),b=createStudioPreviewClient({context:{...context,sessionId:other},fetchImpl});
 await a.close();await b.request('/api/table',{method:'POST',body:'{}'});
 assert.equal(calls[0].path,'/api/studio-preview/'+id);assert.equal(calls[0].options.method,'DELETE');
 assert.equal(calls[1].path,'/api/studio-preview/'+other+'/table');
 const count=calls.length;await assert.rejects(createStudioPreviewClient({fetchImpl}).close());assert.equal(calls.length,count);
});

test('preview notice uses the existing HUD and hides inert chat without changing ordinary initialization',async()=>{
 const element=tag=>({tag,children:[],attrs:{},append(...rows){this.children.push(...rows);},setAttribute(key,value){this.attrs[key]=value;}});
 for(const preview of [null,context]){
  const nodes=Object.fromEntries(['#top-right','#chat','#chat-input','#chat-send','#add-funds','#sign-out','#wallet label'].map(id=>[id,element(id)]));
  const document={createElement:element,querySelector:selector=>nodes[selector],body:{append(){assert.fail('preview notice must remain in the HUD');}}};
  let sessions=0;
  await initializePreviewControls({studioPreview:preview,document,gameApi:{session:async()=>{sessions++;return metadata(context);}}});
  assert.equal(sessions,preview?1:0);
  if(preview){
   const notice=nodes['#top-right'].children[0];
   assert.equal(notice.tag,'details');assert.equal(notice.id,'studio-preview-status');
   assert.equal(notice.children[0].textContent,'Provspel · separat testsaldo');
   assert.equal(notice.children[0].title,STUDIO_PREVIEW_NOTICE);
   assert.equal(notice.children[1].textContent,STUDIO_PREVIEW_NOTICE);
   assert.equal(nodes['#chat'].hidden,true);assert.equal(nodes['#chat'].inert,true);
   assert.equal(nodes['#chat-input'].disabled,true);assert.equal(nodes['#chat-send'].disabled,true);
  }else{assert.deepEqual(nodes['#top-right'].children,[]);assert.equal(nodes['#chat'].hidden,undefined);}
 }
});

async function returnLinkFixture({selection,preview=null,closeFails=false,embedded=false}={}){
 const link={},events=[],storage={removeItem:key=>events.push(['remove',key])};
 const target={location:{origin:'https://studio.test'}};target.parent=embedded?{postMessage:(message,origin)=>events.push(['message',message,origin])}:target;
 mountPlayerReturn({studioPreview:preview,entrySelection:selection,document:{querySelector:()=>link},
  gameApi:{close:async()=>{events.push(['close']);if(closeFails)throw Error('Expired');}},
  choiceStorage:{...storage,setItem:(key,value)=>events.push(['choices',key,value])},previewSessionId:preview?.sessionId??null,soundStorageKey:'preview-sound',
  location:{search:'?operator=foreign&table=foreign&returnTo=https://foreign.invalid',assign:href=>events.push(['navigate',href])},window:target});
 return {link,events};
}

test('player return restores the server-selected lobby room without trusting query or guessing a room from composition',async()=>{
 const {gameLaneFromDocument}=await import('../../../packages/presentation/contracts/game-selection.mjs');
 const base={...dataset};delete base.studioPreview;
 for(const [fields,expected] of [
  [{gameOperator:'example',gamePackageRevision:'4',gameBranding:'{}',gameRoomId:'room-evening'},'/lobby?operator=example&room=room-evening'],
  [{gameOperator:'example'},'/lobby?operator=example'],[{},'/lobby']]){
  const {link,events}=await returnLinkFixture({selection:gameLaneFromDocument({...base,...fields})});
  assert.equal(link.href,expected);assert.equal(link.onclick,undefined);assert.deepEqual(events,[]);
 }
 for(const fields of [{gameOperator:'//foreign.invalid'}, {gameOperator:'example',gameRoomId:'../other'}, {gameRoomId:'room-evening'}]){
  assert.throws(()=>gameLaneFromDocument({...base,...fields}));
 }
});

test('preview return opens Admin with exact composition and dealer after closing only its isolated session',async()=>{
 const {gameLaneFromDocument}=await import('../../../packages/presentation/contracts/game-selection.mjs');
 const selected={...dataset,gameComposition:JSON.stringify(composition)};
 const selection=gameLaneFromDocument(selected),preview=studioPreviewFromDocument(selected,'/studio-preview/'+id);
 for(const closeFails of [false,true]){
  const {link,events}=await returnLinkFixture({selection,preview,closeFails});
  assert.equal(link.href,'/admin/compositions?composition=evening&dealer=astrid');assert.equal(link.textContent,'Till Miljö');
  for(const modifier of [{button:1},{button:0,ctrlKey:true},{button:0,metaKey:true},{button:0,shiftKey:true},{button:0,altKey:true}]){
   await link.onclick({...modifier,preventDefault(){assert.fail('modified click must retain normal browser behavior');}});assert.deepEqual(events,[]);
  }
  let prevented=false;await link.onclick({button:0,preventDefault(){prevented=true;}});
  assert.equal(prevented,true);assert.deepEqual(events,[['close'],['remove','croupier.studio-preview.'+id+'.choices'],['remove','preview-sound'],['navigate',link.href]]);
 }
});
test('embedded preview return closes its session and asks the parent to stop, without loading Admin inside the frame',async()=>{
 const {link,events}=await returnLinkFixture({selection:{dealer:'astrid'},preview:context,embedded:true});
 assert.equal(link.textContent,'Stäng provspel');await link.onclick({button:0,preventDefault(){}});
 assert.deepEqual(events,[['close'],['remove','croupier.studio-preview.'+id+'.choices'],['remove','preview-sound'],['message',{type:'croupier:studio-preview-close',sessionId:id},'https://studio.test']]);
});
