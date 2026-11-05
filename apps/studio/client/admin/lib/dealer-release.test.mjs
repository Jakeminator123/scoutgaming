import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import * as release from './room-release.mjs';
import * as dealerRelease from './dealer-release.mjs';
import * as blockers from './blocker-view.mjs';
import {addDealer,createEmptyProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {createStudioClient} from './connected-studio.mjs';
import {createLobbyMedia,dealerLobbyBase} from './lobby-media.mjs';
import {roomReleaseBlocker,roomReleaseBody} from './room-release.mjs';
import {dealerReleaseFailureScope,dealerReleaseRooms,planDealerRelease,prepareDealerRelease,runDealerRelease} from './dealer-release.mjs';

// Spara och publicera på dealerns sida: klippkartans PUT, lobbymedia, en förhandsvisning per spelbord och en
// publicering per bolag, i den ordningen och med exakt de kroppar spelbordets egen Publicera skickar. Allt mot en
// fejkad fetch; inget nätverk.
const dealer='nora',baseId='70000000-0000-4000-8000-000000000001',sha='a'.repeat(64);
const token=n=>String(n).repeat(64).slice(0,64);
function project({bound=true}={}) {
  const value=addDealer(createEmptyProject(),dealer,'Nora');value.revision='project-1';
  if(bound)value.lines.find(line=>line.dealerId===dealer&&line.eventId==='idle.ready').variants[0].videoGenerationId=baseId;
  return value;
}
const classification={dealerId:dealer,eventId:'idle.ready',kind:'idle',role:'standard',situation:'',label:'Grundloop',notes:'',playback:'once',compositing:{mode:'green-screen',threshold:.23,softness:.15,despill:0}};
const inventory={videos:[{id:baseId,dealer,sha256:sha,bytes:4096,revision:'media-3',available:true,integrity:'verified',contentType:'video/mp4',fileName:'nora-idle.mp4',classification}],families:[]};
const room=(id,operatorId,patch={})=>({id,name:'Bord '+id,operatorId,game:'blackjack',compositionId:'scene-a',laneId:'scene-a',state:'live',published:true,playable:true,dealerIds:[dealer],dealers:[],dealerSource:'published',playUrl:null,...patch});
const catalog={source:'registered',readAt:'2026-11-05T10:00:00.000Z',administration:{revisions:{project:'project-1',administration:'a-1'},
  operators:[{id:'north',name:'Norr',slug:'north',status:'active',archivedAt:null,packageRevision:12},{id:'south',name:'Söder',slug:'south',status:'active',archivedAt:null,packageRevision:4}],
  rooms:[room('north-a','north'),room('north-b','north'),room('south-a','south'),room('north-p','north',{state:'preview'}),room('south-r','south',{game:'roulette'}),
    room('north-u','north',{published:false}),room('other','north',{dealerIds:['someone-else']})],dealers:[],compositions:[]}};
const clips={area:'clips',added:2,removed:0};
const preview=(operatorId,roomId,packageRevision,patch={})=>({ok:true,operatorId,roomId,revisions:{package:packageRevision,project:'project-3',administration:'a-1',configVersion:'c-1',roomGameConfigDraft:null,brandingDraft:null},
  gameConfig:{language:'sv',limitPreset:'casual'},live:null,candidate:{dealerId:dealer},changes:[clips],changed:true,affectedRooms:[],ready:true,blockers:[],previewToken:token(packageRevision%10||1),...patch});
const receipt=(body,patch={})=>({ok:true,operatorId:body.operatorId,roomId:body.roomId,previousPackageRevision:body.expectedPackageRevision,packageRevision:body.expectedPackageRevision+1,
  configVersion:'c-2',gameConfig:body.gameConfig,administrationRevision:'a-1',publishedAt:'2026-11-05T10:05:00.000Z',actor:'jakob',changes:[],...patch});

// One fetch for everything. `answers` returns {status, body} for a request, or undefined for the default.
function server(answers=()=>undefined) {
  const calls=[],published=new Set();
  const fetchImpl=async(url,init={})=>{
    const target=new URL(String(url),'https://admin.test'),method=init.method??'GET',body=init.body?JSON.parse(init.body):undefined;
    const call={method,path:target.pathname,query:Object.fromEntries(target.searchParams),body};calls.push(call);
    const answer=answers(call,calls)??defaults(call,published);
    return {ok:answer.status>=200&&answer.status<300,status:answer.status,json:async()=>answer.body};
  };
  return {calls,fetchImpl,published,line:()=>calls.map(call=>call.method+' '+call.path.replace(/^\/studio/,'')+(call.query.roomId?' '+call.query.roomId:call.body?.roomId?' '+call.body.roomId:''))};
}
function defaults(call,published) {
  if(call.method==='PUT'&&call.path==='/studio/api/project')return {status:200,body:{project:{...call.body.project,revision:'project-2'}}};
  if(call.path==='/api/studio-lobby-media')return {status:200,body:{media:{id:baseId,sha256:sha},source:{id:baseId,sha256:sha},still:{data:'c3RpbGw=',contentType:'image/webp'},loop:{data:'bG9vcA==',contentType:'video/mp4'},warnings:[]}};
  if(call.path==='/studio/api/dealers/lobby-media')return {status:200,body:{ok:true,project:{...project(),revision:'project-3'},lobby:{}}};
  if(call.path.endsWith('/api/admin/room-release')){
    const {operatorId,roomId}=call.query,base=operatorId==='north'?12:4,after=published.has(operatorId);
    return {status:200,body:after?preview(operatorId,roomId,base+1,{changes:[],changed:false,ready:false,previewToken:token(9)}):preview(operatorId,roomId,base)};
  }
  if(call.path.endsWith('/api/admin/operator-package')){published.add(call.body.operatorId);return {status:200,body:receipt(call.body)};}
  return {status:500,body:{error:'unexpected'}};
}
// The map's part of the work (connected-clip-map.tsx saveForPublish), with the real request builders: the clip map's
// client for the PUT and the lobby media module for the two lobby requests.
function control(fetchImpl,{dirty=true,lobby=true}={}) {
  const draft=project(),holds=[];
  return {holds,value:{dealerId:dealer,dirty,revision:draft.revision,blockedBy:'',hold:value=>holds.push(value),compareRevision:async()=>{},
    async saveForPublish({onStep=()=>{}}={}) {
      let saved=draft,wasSaved=false;
      if(dirty){
        onStep({step:'save',state:'running'});
        try{saved=await createStudioClient({fetchImpl}).save(draft);wasSaved=true;}
        catch(error){onStep({step:'save',state:'failed',text:error.message});return {ok:false,error:error.message,status:error.statusCode,code:error.code};}
        onStep({step:'save',state:'done'});
      }
      if(!lobby)return {ok:true,saved:wasSaved,revision:saved.revision,lobby:{state:'current',text:''}};
      onStep({step:'lobby',state:'running'});
      const result=await createLobbyMedia(saved,dealerLobbyBase(saved,inventory,dealer),{fetchImpl});
      onStep({step:'lobby',state:'done'});
      return {ok:true,saved:wasSaved,revision:result.project.revision,lobby:{state:'created',text:''}};
    }}};
}
const eligible=()=>dealerReleaseRooms(catalog,dealer).eligible;
async function prepared(fetchImpl,options) {
  const map=control(fetchImpl,options),steps=[];
  const result=await prepareDealerRelease({control:map.value,rooms:eligible(),fetchImpl,onStep:step=>steps.push(step.step+':'+step.state)});
  return {map,steps,result};
}

test('the rooms that use the dealer: open, published blackjack tables are published here; the others say why',()=>{
  const {eligible:rooms,skipped}=dealerReleaseRooms(catalog,dealer);
  assert.deepEqual(rooms.map(row=>row.roomId),['north-a','north-b','south-a']);
  assert.deepEqual(rooms.map(row=>row.operatorName),['Norr','Norr','Söder']);
  assert.deepEqual(skipped.map(row=>[row.roomId,row.reason]),[['north-p','Pausat. Spelbordet publiceras när det är öppet.'],
    ['south-r','Roulette publiceras från spelbordet.'],['north-u','Ingår inte i bolagets publicerade version ännu.']]);
  assert.equal(skipped[0].href,'/admin/rooms/north-p');
  assert.deepEqual(dealerReleaseRooms(catalog,'nobody'),{eligible:[],skipped:[]},'no table, no button (R3)');
  assert.deepEqual(dealerReleaseRooms(null,dealer),{eligible:[],skipped:[]});
});

test('exact order: PUT, lobby media, one GET per table, one POST per company, then the re-reads, with the previews\' bodies',async()=>{
  const s=server(),{map,steps,result}=await prepared(s.fetchImpl);
  assert.equal(result.ok,true);
  assert.deepEqual(steps,['save:running','save:done','lobby:running','lobby:done','read:running','read:running','read:running','read:running','read:done']);
  assert.deepEqual(map.holds,[true],'the map is held once the draft is saved');
  assert.deepEqual(s.line(),['PUT /api/project','POST /api/studio-lobby-media','POST /api/dealers/lobby-media',
    'GET /api/admin/room-release north-a','GET /api/admin/room-release north-b','GET /api/admin/room-release south-a']);
  assert.equal(s.calls[0].body.expectedRevision,'project-1');
  assert.equal(s.calls[2].body.expectedRevision,'project-2','the lobby media are bound to the project the PUT returned');
  const plan=result.plan;
  assert.deepEqual(plan.operators.map(row=>[row.operatorId,row.targetRoomId,row.packageRevision]),[['north','north-a',12],['south','south-a',4]]);
  assert.equal(plan.ready,3,'Publicera 3 spelbord: north-b follows north-a into the company\'s new version');
  const run=await runDealerRelease({plan,fetchImpl:s.fetchImpl});
  assert.equal(run.ok,true);assert.equal(run.published,2);
  assert.deepEqual(s.line().slice(6),['POST /api/admin/operator-package north-a','GET /api/admin/room-release north-b',
    'GET /api/admin/room-release south-a','POST /api/admin/operator-package south-a']);
  const [north,south]=s.calls.filter(call=>call.method==='POST'&&call.path.endsWith('/operator-package'));
  assert.deepEqual(north.body,roomReleaseBody(plan.operators[0].rooms[0].preview),'the confirmed preview\'s token and revisions');
  assert.equal(south.body.previewToken,token(4),'company 2 is published with the token of its fresh re-read');
  assert.deepEqual(Object.fromEntries(Object.entries(run.results).map(([id,row])=>[id,row.state])),{'north-a':'published','north-b':'live','south-a':'published'});
  assert.match(run.results['north-a'].text,/^Publicerat · version 13 · /);
  assert.equal(run.results['north-b'].text,'Publicerat i version 13.');
});

test('a saved draft sends no PUT, and the same plan is never sent twice (a double click is one request per company)',async()=>{
  const s=server(),{result}=await prepared(s.fetchImpl,{dirty:false,lobby:false});
  assert.equal(s.calls.some(call=>call.method==='PUT'),false,'nothing unsaved, no PUT');
  const [first,second]=await Promise.all([runDealerRelease({plan:result.plan,fetchImpl:s.fetchImpl}),runDealerRelease({plan:result.plan,fetchImpl:s.fetchImpl})]);
  assert.equal(first.ok,true);assert.equal(second.ok,false);assert.match(second.error,/redan skickad/);
  assert.equal(s.calls.filter(call=>call.method==='POST').length,2,'one POST per company');
  const later=await runDealerRelease({plan:result.plan,fetchImpl:s.fetchImpl});
  assert.equal(later.ok,false);assert.equal(s.calls.filter(call=>call.method==='POST').length,2,'no automatic retry');
});

test('a 409 when saving stops before any table is read; 413 and 422 when saving get their own words',async()=>{
  for(const [status,body,text] of [[409,{error:'studio_conflict'},/En annan ändring har sparats/],[413,{error:'studio_native_unavailable'},/för stort för att sparas/],
    [422,{error:'studio_speech_bank_missing',code:'studio_speech_bank_missing'},/talbanken med rörelse/]]){
    const s=server(call=>call.method==='PUT'?{status,body}:undefined),{map,result}=await prepared(s.fetchImpl);
    assert.equal(result.ok,false);assert.equal(result.step,'save');assert.equal(result.status,status);assert.match(result.error,text);
    assert.deepEqual(s.line(),['PUT /api/project'],'no lobby media, no comparison');
    assert.deepEqual(map.holds,[],'a failed save leaves the map editable');
  }
});

test('preview_stale at company A: nothing is published there, company B is published anyway',async()=>{
  const s=server(call=>call.method==='POST'&&call.body?.operatorId==='north'?{status:409,body:{error:'studio_release_preview_stale',code:'studio_release_preview_stale'}}:undefined);
  const {result}=await prepared(s.fetchImpl),run=await runDealerRelease({plan:result.plan,fetchImpl:s.fetchImpl});
  assert.equal(run.results['north-a'].state,'failed');assert.match(run.results['north-a'].text,/Läs in igen/);
  assert.equal(run.results['north-b'].state,'stopped');assert.equal(run.results['south-a'].state,'published');
  assert.deepEqual(s.line().slice(6),['POST /api/admin/operator-package north-a','POST /api/admin/operator-package south-a'],'B needs no re-read: nothing was published before it');
});

test('413 has plain words and stops the company\'s other tables; other companies continue',async()=>{
  const s=server(call=>call.method==='POST'&&call.body?.operatorId==='north'?{status:413,body:{error:'Request too large'}}:undefined);
  const {result}=await prepared(s.fetchImpl),run=await runDealerRelease({plan:result.plan,fetchImpl:s.fetchImpl});
  assert.match(run.results['north-a'].text,/Bolagets publicerade version blir för stor.*Inget publicerades/);
  assert.equal(run.results['north-b'].state,'stopped');assert.equal(run.results['south-a'].state,'published');
  assert.equal(dealerReleaseFailureScope({status:413}),'operator');
  const read=server(call=>call.query?.roomId==='north-b'?{status:413,body:{error:'Request too large'}}:undefined),plan=(await prepared(read.fetchImpl)).result.plan;
  const row=plan.operators[0].rooms.find(item=>item.roomId==='north-b');
  assert.equal(row.state,'error');assert.match(row.error,/blir för stor/,'a too large version is named when the comparison is read too');
});

test('422 with a material reason gets the blocker\'s words and the Mät button',async()=>{
  const s=server(call=>call.method==='POST'&&call.body?.operatorId==='south'?{status:422,body:{error:'studio_room_game_material_unavailable',code:'studio_room_game_material_unavailable',materialReason:'native_material_measurement_missing'}}:undefined);
  const {result}=await prepared(s.fetchImpl),run=await runDealerRelease({plan:result.plan,fetchImpl:s.fetchImpl});
  const failed=run.results['south-a'];
  assert.equal(failed.state,'failed');assert.match(failed.text,/saknar aktuell tidsmätning.*Inget publicerades/);
  const view=roomReleaseBlocker({area:'speech',code:failed.failure.code,materialReason:failed.failure.materialReason},{roomId:'south-a',dealerId:dealer});
  assert.equal(view.run,'measure');assert.equal(view.linkLabel,'Mät omätta klipp');
  assert.equal(run.results['north-a'].state,'published','the earlier company stays published');
});

test('a 5xx or a lost answer is an unknown outcome and stops the rest; 401 while reading stops the reads',async()=>{
  for(const answer of [{status:503,body:{error:'studio_native_unavailable'}},{status:502,body:null}]){
    const s=server(call=>call.method==='POST'&&call.body?.operatorId==='north'?answer:undefined);
    const {result}=await prepared(s.fetchImpl),run=await runDealerRelease({plan:result.plan,fetchImpl:s.fetchImpl});
    assert.equal(run.ok,false);assert.match(run.results['north-a'].text,/se om publiceringen gick igenom/);
    assert.equal(run.results['south-a'].state,'stopped');assert.match(run.results['south-a'].text,/^Inget publicerades/);
    assert.equal(s.calls.filter(call=>call.method==='POST'&&call.path.endsWith('/operator-package')).length,1,'nothing more is sent');
  }
  const s=server(call=>call.query?.roomId==='north-a'?{status:401,body:{error:'studio_login_required'}}:undefined);
  const {result}=await prepared(s.fetchImpl);
  assert.equal(result.ok,true);assert.match(result.stopped,/Logga in igen/);
  assert.equal(s.calls.filter(call=>call.path.endsWith('/room-release')).length,1,'the other tables are not read');
  assert.equal(result.plan.ready,0);
});

test('changed rows at company B since the confirmation stop B; nothing is sent for it',async()=>{
  let reads=0;
  const s=server(call=>{
    if(call.path.endsWith('/room-release')&&call.query.roomId==='south-a'&&++reads===2)return {status:200,body:preview('south','south-a',4,{changes:[clips,{area:'idle',before:{mediaId:'x'},after:{mediaId:'y'}}],previewToken:token(7)})};
    return undefined;
  });
  const {result}=await prepared(s.fetchImpl),run=await runDealerRelease({plan:result.plan,fetchImpl:s.fetchImpl});
  assert.equal(run.results['south-a'].state,'changed');assert.match(run.results['south-a'].text,/Ändrat sedan du bekräftade/);
  assert.equal(s.calls.filter(call=>call.method==='POST'&&call.body?.operatorId==='south').length,0);
});

test('a table with its own changes is no target; the company\'s next ready table is, and the own changes are named',async()=>{
  const own=preview('north','north-a',12,{changes:[clips,{area:'settings',before:{language:'sv',limitPreset:'casual'},after:{language:'en',limitPreset:'casual'}}]});
  const plan=planDealerRelease([{room:eligible()[0],read:{ok:true,preview:own}},{room:eligible()[1],read:{ok:true,preview:preview('north','north-b',12)}},
    {room:eligible()[2],read:{ok:true,preview:preview('south','south-a',4,{changes:[],changed:false,ready:false})}}]);
  assert.equal(plan.operators[0].rooms[0].state,'own');assert.deepEqual(plan.operators[0].rooms[0].own,['Inställningar']);
  assert.equal(plan.operators[0].targetRoomId,'north-b');
  assert.equal(plan.operators[1].targetRoomId,null,'nothing to publish at Söder');
  assert.equal(plan.ready,1);assert.equal(plan.publishable,1);
  const blocked=planDealerRelease([{room:eligible()[0],read:{ok:true,preview:preview('north','north-a',12,{ready:false,blockers:[{area:'speech',code:'studio_room_game_material_unavailable',materialReason:'native_material_measurement_missing'}]})}}]);
  assert.equal(blocked.operators[0].rooms[0].state,'blocked');assert.equal(blocked.ready,0);
});

// The button in the dealer page's header (components/studio/dealer-release.tsx), rendered with the real kit.
test('the header button: hidden without a publishable table (R3), primary or secondary, and inactive with its reason',()=>{
  const require=createRequire(import.meta.url),React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{transformSync}=require('esbuild');
  const tsx=path=>transformSync(readFileSync(new URL(path,import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code;
  const load=(path,extra={})=>{const module={exports:{}};
    runInNewContext(tsx(path),{module,exports:module.exports,require:dep=>Object.hasOwn(extra,dep)?extra[dep]:require(dep)});return module.exports;};
  const kit=load('../components/ui/kit.tsx');
  const navigation={__esModule:true,default:props=>React.createElement('a',props)};
  const {DealerRelease}=load('../components/studio/dealer-release.tsx',{'../ui/kit':kit,'../ui/dialog':load('../components/ui/dialog.tsx',{'./kit':kit}),
    '../ui/hub':{Chip:({children})=>React.createElement('span',null,children)},'../../../runtime/navigation':navigation,
    '../../lib/dealer-release.mjs':dealerRelease,'../../lib/room-release.mjs':release,'../../lib/blocker-view.mjs':blockers});
  const workspace={catalog,project:project(),inventory};
  const ready={dealerId:dealer,dirty:true,revision:'project-1',blockedBy:'',saveForPublish:async()=>({ok:false,error:'',status:0}),hold:()=>{},compareRevision:async()=>{}};
  const html=props=>renderToStaticMarkup(React.createElement(DealerRelease,{dealerId:dealer,dealerName:'Nora',workspace,control:ready,...props}));
  const button=out=>out.match(/<button[^>]*data-action="dealer-release"[^>]*>([^<]*)</);
  assert.equal(html({dealerId:'nobody'}),'','no open table uses the dealer: no button');
  assert.equal(html({workspace:null}),'');
  const primary=button(html({}));
  assert.equal(primary[1],'Spara och publicera');assert.match(primary[0],/bg-sg-lime/);assert.doesNotMatch(primary[0],/ disabled=""/);
  assert.doesNotMatch(html({}),/Publicera 3 spelbord/,'the dialog is closed until the button is used');
  assert.doesNotMatch(button(html({primary:false}))[0],/bg-sg-lime/,'secondary on Miljö');
  const blocked=html({control:{...ready,blockedBy:'Spara eller avbryt formuläret under Röst och persona först.'}});
  assert.match(button(blocked)[0],/disabled=""/);assert.match(blocked,/Röst och persona först./);assert.match(button(blocked)[0],/aria-describedby="/);
  assert.match(button(html({control:{...ready,dealerId:'someone-else'}}))[0],/disabled=""/,'the map of another dealer is never used');
  assert.match(html({importBusy:true}),/Importen pågår/);
});

test('a receipt that cannot be confirmed is an unknown outcome; a stopped read leaves nothing to publish; a row without game is blackjack',async()=>{
  const s=server(call=>call.method==='POST'&&call.body?.operatorId==='north'?{status:200,body:{ok:true,operatorId:'north'}}:undefined);
  const {result}=await prepared(s.fetchImpl),run=await runDealerRelease({plan:result.plan,fetchImpl:s.fetchImpl});
  assert.match(run.results['north-a'].text,/kvittot kunde inte bekräftas/);
  assert.equal(dealerRelease.dealerReleaseUnknownOutcome(run.results['north-a'].failure),true,'the dialog says Okänt utfall, not Inget publicerades');
  assert.equal(run.results['south-a'].state,'stopped','nothing more is sent after an unknown outcome');
  const late=server(call=>call.query?.roomId==='south-a'?{status:401,body:{error:'studio_login_required'}}:undefined),stopped=(await prepared(late.fetchImpl)).result;
  assert.match(stopped.stopped,/Logga in igen/);assert.equal(stopped.plan.ready,0,'tables read before the stop are not published');
  assert.equal(stopped.plan.operators.every(row=>row.targetRoomId===null),true);
  const legacy={...catalog,administration:{...catalog.administration,rooms:[{...room('old','north'),game:undefined}]}};
  assert.deepEqual(dealerReleaseRooms(legacy,dealer).eligible.map(row=>row.roomId),['old']);
});

// Jakobs fynd på fliken Miljö (2026-11-05): ett utkast i klippkartan och en ändrad miljöversion är två olika utkast.
// Sidhuvudet säger vilket som är osparat, och Spara och publicera sparar båda eller säger exakt varför versionen inte sparas.
test('one unsaved indicator names what is unsaved and where',()=>{
  assert.equal(dealerRelease.dealerUnsavedLabel({}),'');
  assert.equal(dealerRelease.dealerUnsavedLabel({clipMap:true}),'Osparat: klippkartan');
  assert.equal(dealerRelease.dealerUnsavedLabel({version:true}),'Osparat: ny miljöversion');
  assert.equal(dealerRelease.dealerUnsavedLabel({clipMap:true,version:true}),'Osparat: klippkartan och ny miljöversion');
});

test('Spara och publicera saves a changed, valid version after the draft and before the comparison; an invalid one is named, not saved',async()=>{
  const order=[];
  const s=server(call=>{order.push(call.method+' '+call.path.replace(/^\/studio/,''));return undefined;});
  const map=control(s.fetchImpl,{lobby:false}),steps=[];
  const version={dirty:true,valid:true,reason:'',save:async()=>{order.push('POST /api/forge/nora/studio');return {ok:true,sequence:3};}};
  const result=await prepareDealerRelease({control:map.value,version,rooms:eligible(),fetchImpl:s.fetchImpl,onStep:step=>steps.push(step)});
  assert.equal(result.ok,true);assert.equal(result.versionSaved,true);
  assert.deepEqual(order.slice(0,3),['PUT /api/project','POST /api/forge/nora/studio','GET /api/admin/room-release']);
  assert.match(steps.find(step=>step.step==='version'&&step.state==='done').text,/Miljöversion 3 är sparad som kandidat\. Den publiceras inte\./);
  let saves=0;
  const invalid={dirty:true,valid:false,reason:'namn saknas',save:async()=>{saves++;return {ok:true,sequence:4};}},warned=[];
  const again=await prepareDealerRelease({control:control(server().fetchImpl,{dirty:false,lobby:false}).value,version:invalid,rooms:eligible(),fetchImpl:server().fetchImpl,onStep:step=>warned.push(step)});
  assert.equal(again.ok,true,'the draft is still published');assert.equal(saves,0,'an invalid version is never sent');
  assert.equal(warned.find(step=>step.step==='version').text,'Miljöversionen sparas inte: namn saknas. Ändringen finns kvar under fliken Miljö.');
  const clean=[];await prepareDealerRelease({control:control(server().fetchImpl,{dirty:false,lobby:false}).value,version:{...invalid,dirty:false},rooms:eligible(),fetchImpl:server().fetchImpl,onStep:step=>clean.push(step.step)});
  assert.equal(clean.includes('version'),false,'an unchanged version form says nothing');
  const failing={dirty:true,valid:true,reason:'',save:async()=>({ok:false,error:'Samtidig ändring.'})},failed=[];
  const third=await prepareDealerRelease({control:control(server().fetchImpl,{dirty:false,lobby:false}).value,version:failing,rooms:eligible(),fetchImpl:server().fetchImpl,onStep:step=>failed.push(step)});
  assert.equal(third.ok,true);assert.match(failed.find(step=>step.step==='version'&&step.state==='warning').text,/kunde inte sparas: Samtidig ändring\./);
});
