import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import sharp from 'sharp';
import {aiMotionEnabled,aiMotionSetup,aiMotionTicketKey,createAiMotionLoopApi} from '../../lib/ai-motion-loop.mjs';
import {createAiImageDailyLimit} from '../../lib/ai-background-api.mjs';
import {createRunwayClient} from '../../lib/runway-client.mjs';
import {createBackgroundAnimationEffect,createBackgroundAnimationProfile,normalizeBackgroundAnimationProfile,resolveBackgroundAnimationProfile} from '../../../../packages/presentation/contracts/background-animation-profile.mjs';
import * as loop from '../../client/admin/lib/ai-background-loop.mjs';

// "Skapa bakgrundsloop" from the browser side against the real route (apps/admin/lib/ai-motion-loop.mjs) with a stubbed
// Runway: no provider call, no network. The client's fetch is bridged to the route's handler as a same-origin request.
const origin='https://studio.example.invalid',scope={environment:'test',workspaceId:'studio-test'};
// The route's own test configuration (ai-motion-loop.test.mjs): the Studio host behind the public one.
const config={scope,apiBase:'/admin-app/api/admin',authBase:'/admin-app/api/auth',allowedOrigins:['https://public.example.invalid',origin],publicHosts:['public.example.invalid','studio.example.invalid']};
const KEY='fixture-runway-key-not-real-000000';
const env={RUNWAY_API_KEY:KEY,CROUPIER_AI_MOTION_ENABLED:'1',CROUPIER_AI_MOTION_MODEL:'kling3.0_standard'};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const BACKGROUND_ID='4c1e9a2b-7d3f-4e5a-9b8c-1d2e3f4a5b6c',CLIP_ID='9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const clipBytes=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(64,7)]);
const measured={width:1280,height:720,contentType:'video/mp4',video:{hasAudio:false,fps:24,frames:120,durationMs:5000}};
const fixtureBytes=await sharp({create:{width:1920,height:1080,channels:3,background:{r:80,g:40,b:30}}}).png().toBuffer();
const background={schemaVersion:1,id:BACKGROUND_ID,role:'background',label:'Varm lounge',sha256:sha(fixtureBytes),size:fixtureBytes.length,contentType:'image/png',
  pathname:`croupier/media/backgrounds/${BACKGROUND_ID}/${sha(fixtureBytes)}.png`,width:1920,height:1080};
const running=()=>Response.json({id:'task_fixture_1',status:'RUNNING',progress:.4});
const succeeded=()=>Response.json({id:'task_fixture_1',status:'SUCCEEDED',output:['https://cdn.runway.example.invalid/out.mp4'],cost:{credits:45}});

function runway(calls,{submit=()=>Response.json({id:'task_fixture_1'}),task=running}={}) {
  return async (target,init={})=>{
    const href=String(target);calls.push(href);
    if (href.endsWith('/v1/image_to_video')) return submit();
    if (href.includes('/v1/tasks/')) return task(calls.filter(row=>row.includes('/v1/tasks/')).length);
    if (href.startsWith('https://cdn.runway.example.invalid/')) return new Response(clipBytes);
    return new Response('unexpected',{status:500});
  };
}
// The route as Admin's browser reaches it: the client's relative URL under /admin-app, same origin, with the cookie-less
// staff session the fixture authorizes. `sent` records each client request body.
function route({settings=env,limiter=createAiImageDailyLimit(),answers={},calls=[],sent=[],registered=[]}={}) {
  const handler=createAiMotionLoopApi({authorize:async()=>({user:'Personal',role:'admin',scope}),config,setup:()=>aiMotionSetup(settings),enabled:()=>aiMotionEnabled(settings),
    limiter,runwayFor:()=>createRunwayClient({env:settings,fetchImpl:runway(calls,answers)}),ticketKey:()=>aiMotionTicketKey(settings),log:()=>{},
    readProject:async()=>({layerAssets:[background]}),readAsset:async()=>fixtureBytes,measure:async()=>measured,register:async input=>{registered.push(input);return CLIP_ID;}});
  const fetchImpl=async (url,init={})=>{
    assert.equal(url,'/api/layer-assets/motion-loop');assert.equal(init.credentials,'same-origin');
    if (init.body) sent.push(JSON.parse(init.body));
    return handler.handle(new Request(origin+'/admin-app'+url,{method:init.method,body:init.body,headers:{...init.headers,origin,'sec-fetch-site':'same-origin'}}));
  };
  return {fetchImpl,calls,sent,registered};
}
// A profile with one motion-clip effect on the whole background, as Bakgrundens händelser creates it.
function profileWithLoop(rect=[0,0,1,1]) {
  const base=createBackgroundAnimationProfile({assetVersion:'bg-v1',sha256:background.sha256,width:1920,height:1080});
  return normalizeBackgroundAnimationProfile({...base,schemaVersion:3,zones:[{id:'lampan',label:'Lampan',rect,anchor:[rect[0]+rect[2]/2,rect[1]+rect[3]/2]}],
    effects:[{...createBackgroundAnimationEffect('motion-clip','lampan','lampan'),enabled:false}]});
}

test('the dialog states come from the route: off, missing model, missing key, invalid setting, today\'s cap, and a priced offer',async()=>{
  const read=async settings=>loop.readAiLoopStatus({fetchImpl:route({settings}).fetchImpl});
  const off=await read({RUNWAY_API_KEY:KEY});
  assert.deepEqual(off,{enabled:false,problem:null,dailyLimit:0,remaining:0,offer:null});assert.equal(loop.aiLoopAvailability(off),'off');
  assert.equal(loop.aiLoopAvailability(await read({RUNWAY_API_KEY:KEY,CROUPIER_AI_MOTION_ENABLED:'1'})),'missing_model');
  assert.equal(loop.aiLoopAvailability(await read({CROUPIER_AI_MOTION_ENABLED:'1',CROUPIER_AI_MOTION_MODEL:'kling3.0_standard'})),'missing_key');
  assert.equal(loop.aiLoopAvailability(await read({...env,CROUPIER_AI_MOTION_MODEL:'gen3a_turbo'})),'invalid_setting');
  // Model and price before anything is ordered: Kling 3.0 at 9 credits per second for 5 s.
  const ready=await read(env);
  assert.deepEqual(ready,{enabled:true,problem:null,dailyLimit:4,remaining:4,offer:{model:'kling3.0_standard',seconds:5,credits:45,usd:.45,loop:'first-last'}});
  assert.equal(loop.aiLoopAvailability(ready),'ready');
  const spent=createAiImageDailyLimit();spent.reserve(4,4);
  assert.equal(loop.aiLoopAvailability(await loop.readAiLoopStatus({fetchImpl:route({limiter:spent}).fetchImpl})),'limit');
  assert.equal(loop.aiLoopAvailability(null),'checking');
  // A malformed answer offers nothing; a refused read says log in again.
  const odd=await loop.readAiLoopStatus({fetchImpl:async()=>Response.json({enabled:true,configured:true,problem:null,dailyLimit:4,remaining:4,model:'<b>',seconds:5,credits:45,usd:.45,loop:'first-last'})});
  assert.equal(odd.offer,null);assert.equal(loop.aiLoopAvailability(odd),'invalid_setting');
  await assert.rejects(loop.readAiLoopStatus({fetchImpl:async()=>Response.json({error:'studio_request_rejected'},{status:403})}),error=>error.code==='refused'&&/Logga in igen/.test(error.message));
});

test('start then collect: the clip the route registers fills the effect\'s clip and the profile resolves it as ready',async()=>{
  const bridge=route({answers:{task:count=>count<2?running():succeeded()}});
  const order=await loop.startAiLoop({backgroundId:BACKGROUND_ID,zoneRect:[0,0,1,1],prompt:'  Lampans ljus andas\nmjukt  '},{fetchImpl:bridge.fetchImpl});
  assert.deepEqual(bridge.sent[0],{action:'start',backgroundId:BACKGROUND_ID,zoneRect:[0,0,1,1],prompt:'Lampans ljus andas mjukt'});
  assert.equal(order.taskId,'task_fixture_1');assert.equal(order.model,'kling3.0_standard');assert.equal(order.remaining,3);assert.deepEqual(order.zoneRect,[0,0,1,1]);
  const progress=[],waits=[];
  const result=await loop.pollAiLoop(order,{fetchImpl:bridge.fetchImpl,first:10,wait:async ms=>{waits.push(ms);},onProgress:value=>progress.push(value)});
  assert.deepEqual(bridge.sent.slice(1),[{action:'collect',ticket:order.ticket},{action:'collect',ticket:order.ticket}],'collect sends only the ticket');
  assert.deepEqual(progress,[.4]);assert.deepEqual(waits,[10,loop.AI_LOOP_POLL_MS]);
  assert.equal(result.assetId,CLIP_ID);assert.equal(result.duplicate,false);assert.equal(bridge.registered.length,1);
  assert.deepEqual(result.clip,{name:`${sha(clipBytes)}.mp4`,sha256:sha(clipBytes),backgroundSha256:background.sha256,width:1280,height:720,fps:24,durationMs:5000,zoneRect:[0,0,1,1]});
  const filled=loop.aiLoopFillEffect(profileWithLoop(),'lampan',result.clip);
  assert.deepEqual(filled.effects[0].clip,result.clip);assert.equal(filled.effects[0].enabled,true);
  const resolved=resolveBackgroundAnimationProfile(filled,{assetVersion:'bg-v1',sha256:background.sha256,width:1920,height:1080});
  assert.equal(resolved.effects[0].status,'ready');
  // Another zone or another background never takes the clip.
  assert.throws(()=>loop.aiLoopFillEffect(profileWithLoop([0,0,.5,.5]),'lampan',result.clip),error=>/passar inte längre/.test(error.message)&&error.final===true,'final: collecting again cannot make it fit');
  assert.throws(()=>loop.aiLoopFillEffect({...profileWithLoop(),source:{...profileWithLoop().source,sha256:'f'.repeat(64)}},'lampan',result.clip),/passar inte längre/);
  assert.throws(()=>loop.aiLoopFillEffect(profileWithLoop(),'okand',result.clip),/passar inte längre/);
});

test('an unknown submit is an uncertain state without a second order; a lost collect answer keeps the ticket for Hämta igen',async()=>{
  const unknown=route({answers:{submit:()=>new Response('upstream',{status:500})}});
  await assert.rejects(loop.startAiLoop({backgroundId:BACKGROUND_ID,zoneRect:[0,0,1,1]},{fetchImpl:unknown.fetchImpl}),error=>{
    assert.equal(error.code,'ai_motion_submit_unknown');assert.equal(error.uncertain,true);assert.equal(error.retry,false);assert.equal(error.taskId,null);
    assert.match(error.message,/Osäkert utfall/);return true;});
  // The order went in; then the answer to collect is lost, Runway cannot be read, or the wait runs out: the job keeps running.
  const bridge=route();
  const order=await loop.startAiLoop({backgroundId:BACKGROUND_ID,zoneRect:[0,0,1,1]},{fetchImpl:bridge.fetchImpl});
  await assert.rejects(loop.collectAiLoop(order,{fetchImpl:async()=>{throw new TypeError('fetch failed');}}),error=>error.code==='network'&&error.retry&&error.uncertain&&error.taskId==='task_fixture_1');
  const unreadable=route({answers:{task:()=>new Response('down',{status:503})}});
  // The route answers a Runway 5xx on the task read as ai_motion_rejected: at collect that is never final.
  await assert.rejects(loop.collectAiLoop(order,{fetchImpl:unreadable.fetchImpl}),error=>error.code==='ai_motion_rejected'&&error.retry&&error.uncertain&&error.taskId==='task_fixture_1'&&/hämta igen/.test(error.message));
  const unreachable=route({answers:{task:()=>{throw new TypeError('fetch failed');}}});
  await assert.rejects(loop.collectAiLoop(order,{fetchImpl:unreachable.fetchImpl}),error=>error.code==='ai_motion_unavailable'&&error.retry);
  let clock=0;
  await assert.rejects(loop.pollAiLoop(order,{fetchImpl:bridge.fetchImpl,wait:async()=>{clock+=loop.AI_LOOP_POLL_MS;},now:()=>clock,maxMs:20_000}),error=>error.code==='timeout'&&error.retry);
  // A failed task is final: the slot is spent and nothing is registered.
  const failed=route({answers:{task:()=>Response.json({id:'task_fixture_1',status:'FAILED',failureCode:'SAFETY'})}});
  await assert.rejects(loop.collectAiLoop(order,{fetchImpl:failed.fetchImpl}),error=>error.code==='ai_motion_failed'&&!error.retry&&error.taskId==='task_fixture_1');
  assert.equal(failed.registered.length,0);
});

test('definite refusals at start say why and order nothing: zone aspect, today\'s cap, loop off',async()=>{
  const bridge=route();
  await assert.rejects(loop.startAiLoop({backgroundId:BACKGROUND_ID,zoneRect:[0,0,.2,.8]},{fetchImpl:bridge.fetchImpl}),error=>error.code==='ai_motion_zone_aspect'&&!error.uncertain&&/16:9/.test(error.message));
  const spent=createAiImageDailyLimit();spent.reserve(4,4);
  await assert.rejects(loop.startAiLoop({backgroundId:BACKGROUND_ID,zoneRect:[0,0,1,1]},{fetchImpl:route({limiter:spent}).fetchImpl}),error=>error.code==='ai_motion_limit_reached'&&!error.uncertain);
  await assert.rejects(loop.startAiLoop({backgroundId:BACKGROUND_ID,zoneRect:[0,0,1,1]},{fetchImpl:route({settings:{RUNWAY_API_KEY:KEY}}).fetchImpl}),error=>error.code==='ai_motion_disabled');
  assert.equal(bridge.calls.some(href=>href.endsWith('/v1/image_to_video')),false,'no order reached Runway');
  await assert.rejects(loop.startAiLoop({backgroundId:BACKGROUND_ID,zoneRect:[0,0,1,1],prompt:'x'.repeat(301)},{fetchImpl:bridge.fetchImpl}),error=>error.code==='ai_motion_invalid_request');
});

test('a paid order is remembered per background and zone for 24 hours, so a reopened dialog collects instead of ordering',()=>{
  const key=loop.aiLoopKey(BACKGROUND_ID,[0,0,1,1]),order={taskId:'task_fixture_1',ticket:'x.y',zoneRect:[0,0,1,1],model:'kling3.0_standard',remaining:3,startedAt:1000};
  assert.equal(loop.recallAiLoop(key),null);
  loop.rememberAiLoop(key,order);
  assert.equal(loop.recallAiLoop(key,{now:()=>2000}),order);assert.equal(loop.recallAiLoop(loop.aiLoopKey(BACKGROUND_ID,[0,0,.5,.5]),{now:()=>2000}),null);
  assert.equal(loop.recallAiLoop(key,{now:()=>1000+24*60*60*1000}),null,'an expired ticket is dropped');
  loop.rememberAiLoop(key,order);loop.forgetAiLoop(key);assert.equal(loop.recallAiLoop(key,{now:()=>2000}),null);
});

// The dialog's states, rendered from the real view (ai-background-loop-dialog.tsx) with the real Admin kit.
const require=createRequire(new URL('../../client/admin/components/studio/ai-background-loop-dialog.tsx',import.meta.url)),React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{transformSync}=require('esbuild');
const compile=(url,resolve)=>{const module={exports:{}};runInNewContext(transformSync(readFileSync(url,'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code,
  {module,exports:module.exports,URLSearchParams,URL,structuredClone,require:resolve});return module.exports;};
const ui={},uiUrl=name=>new URL('../../client/admin/components/ui/'+name+'.tsx',import.meta.url);
const navigation={__esModule:true,default:({href,children})=>React.createElement('a',{href},children),usePathname:()=>'/admin',useSearchParams:()=>new URLSearchParams()};
const uiRequire=name=>name.endsWith('runtime/navigation')?navigation:name.startsWith('./')?(ui[name]??=compile(uiUrl(name.slice(2)),uiRequire)):name.endsWith('lib/admin-navigation')?{}:require(name);
const backgroundLib=await import('../../client/admin/lib/ai-background.mjs');
const dialog=compile(new URL('../../client/admin/components/studio/ai-background-loop-dialog.tsx',import.meta.url),name=>name==='../../lib/ai-background-loop.mjs'?loop
  :name==='../../lib/ai-background.mjs'?backgroundLib:name.startsWith('../ui/')?uiRequire('./'+name.slice(6)):require(name));
const view=props=>renderToStaticMarkup(React.createElement(dialog.AiBackgroundLoopView,{open:true,background:{...background,url:'/api/layer-assets/'+BACKGROUND_ID},zone:{id:'lampan',label:'Lampan',rect:[0,0,1,1]},
  phase:'form',status:null,statusError:'',prompt:'',order:null,progress:null,problem:null,formError:'',onPrompt(){},onClose(){},onStart(){},onRetry(){},...props}));
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
const primaries=html=>(html.match(/hover:bg-sg-lime-hover/g)??[]).length;

test('the dialog shows each state honestly: missing model and off without an order button, the price before Beställ loop, the job while waiting, the uncertain outcome with its task id',()=>{
  const missing=view({status:{enabled:true,problem:'missing_model',dailyLimit:0,remaining:0,offer:null}});
  assert.match(text(missing),/Ingen modell är vald/);assert.match(missing,/missing_model/);assert.doesNotMatch(missing,/Beställ loop</);assert.equal(primaries(missing),0);
  const off=view({status:{enabled:false,problem:null,dailyLimit:0,remaining:0,offer:null}});
  assert.match(text(off),/avstängd på den här servern/);assert.match(off,/CROUPIER_AI_MOTION_ENABLED=1/);assert.doesNotMatch(off,/Beställ loop</);
  const limit=view({status:{enabled:true,problem:null,dailyLimit:4,remaining:0,offer:{model:'kling3.0_standard',seconds:5,credits:45,usd:.45,loop:'first-last'}}});
  assert.match(text(limit),/Dagens gräns är nådd/);assert.doesNotMatch(limit,/Beställ loop</);
  const ready=view({status:{enabled:true,problem:null,dailyLimit:4,remaining:3,offer:{model:'kling3.0_standard',seconds:5,credits:45,usd:.45,loop:'first-last'}}});
  assert.match(text(ready),/Modell \(från servern\) kling3\.0_standard/);assert.match(text(ready),/Pris \(från servern\) 0,45 USD · 5 s \(45 krediter\)/);
  assert.match(text(ready),/3 av 4 kvar i dag/);assert.match(text(ready),/Första och sista bildruta är samma bild/);assert.match(ready,/Beställ loop</);assert.equal(primaries(ready),1,'R1: one primary button');
  const prompt=view({status:{enabled:true,problem:null,dailyLimit:4,remaining:3,offer:{model:'gen4.5',seconds:5,credits:60,usd:.6,loop:'prompt'}}});
  assert.match(text(prompt),/kan få en synlig skarv/);
  const order={taskId:'task_fixture_1',ticket:'x.y',zoneRect:[0,0,1,1],model:'kling3.0_standard',remaining:3,startedAt:0};
  const waiting=view({phase:'waiting',order,progress:.4});
  assert.match(text(waiting),/Runway skapar klippet · 40 %/);assert.match(waiting,/task_fixture_1/);assert.match(text(waiting),/Du kan stänga rutan/);
  const unknown=view({phase:'problem',problem:new loop.AiLoopError('ai_motion_submit_unknown',{step:'start'})});
  assert.match(text(unknown),/Osäkert utfall/);assert.match(unknown,/ai_motion_submit_unknown/);assert.match(text(unknown),/kan synas i Runway-portalen/);assert.match(text(unknown),/Beställ inte igen/);
  assert.doesNotMatch(unknown,/Hämta igen|Beställ loop</);
  const lost=view({phase:'problem',order,problem:new loop.AiLoopError('network',{step:'collect',taskId:'task_fixture_1'})});
  assert.match(text(lost),/Jobb task_fixture_1 kan synas i Runway-portalen/);assert.match(lost,/Hämta igen/);
  const done=view({phase:'done',order});
  assert.match(text(done),/ifyllt i effekten/);
  // A new clip replaces an existing one only after saying so; a clip that no longer fits is final, a lost project read is not.
  assert.match(text(view({replaces:true,status:{enabled:true,problem:null,dailyLimit:4,remaining:3,offer:{model:'kling3.0_standard',seconds:5,credits:45,usd:.45,loop:'first-last'}}})),/Effekten har redan ett klipp/);
  assert.doesNotMatch(text(ready),/Effekten har redan ett klipp/);
  assert.doesNotMatch(view({phase:'problem',order,problem:Object.assign(new Error('Klippet passar inte längre.'),{final:true})}),/Hämta igen/);
  assert.match(view({phase:'problem',order,problem:new Error('Klippet är registrerat, men biblioteket kunde inte läsas. Hämta igen.')}),/<button[^>]*>.*Hämta igen<\/button>/);
  const failed=view({phase:'problem',order,problem:new loop.AiLoopError('ai_motion_failed',{step:'collect',taskId:'task_fixture_1'})});
  assert.match(failed,/ai_motion_failed/);assert.doesNotMatch(failed,/Hämta igen/,'a failed task is final');
});
