import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {AI_MOTION_MODELS,AI_MOTION_PROMPT_MAX,aiMotionClip,aiMotionTaskBody,aiMotionEnabled,aiMotionPrompt,aiMotionSetup,aiMotionTicketKey,aiMotionZone,createAiMotionLoopApi,measureMotionClip,
  aiMotionLabel,signAiMotionTicket,validateAiMotionRequest} from '../../lib/ai-motion-loop.mjs';
import {validateLayerAsset} from '../../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {aiImageConfiguration,aiImageModels,createAiImageDailyLimit} from '../../lib/ai-background-api.mjs';
import {createRunwayClient} from '../../lib/runway-client.mjs';
import {normalizeBackgroundAnimationProfile,resolveBackgroundAnimationProfile,createBackgroundAnimationEffect} from '../../../../packages/presentation/contracts/background-animation-profile.mjs';
import {layerVideo} from '../../../../test/fixtures/layer-media.mjs';

// No real provider call anywhere: the Runway client gets a stubbed fetch.
const origin='https://studio.example.invalid',scope={environment:'test',workspaceId:'studio-test'};
const config={scope,apiBase:'/admin-app/api/admin',authBase:'/admin-app/api/auth',allowedOrigins:['https://public.example.invalid',origin],publicHosts:['public.example.invalid','studio.example.invalid']};
const KEY='fixture-runway-key-not-real-000000';
const env={RUNWAY_API_KEY:KEY,CROUPIER_AI_MOTION_ENABLED:'1',CROUPIER_AI_MOTION_MODEL:'kling3.0_standard'};
const url=origin+'/admin-app/api/layer-assets/motion-loop';
const post=(body,headers={})=>new Request(url,{method:'POST',headers:{'content-type':'application/json',origin,'sec-fetch-site':'same-origin',...headers},body:JSON.stringify(body)});
const get=()=>new Request(url,{headers:{'sec-fetch-site':'same-origin'}});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const BACKGROUND_ID='4c1e9a2b-7d3f-4e5a-9b8c-1d2e3f4a5b6c',CLIP_ID='9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const clipBytes=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(64,7)]);
const measured={width:1280,height:720,contentType:'video/mp4',video:{hasAudio:false,fps:24,frames:120,durationMs:5000}};

async function fixtureProject({width=1920,height=1080,extra=[]}={}) {
  const bytes=await sharp({create:{width,height,channels:3,background:{r:80,g:40,b:30}}}).png().toBuffer();
  const background={schemaVersion:1,id:BACKGROUND_ID,role:'background',label:'Varm lounge',sha256:sha(bytes),size:bytes.length,contentType:'image/png',
    pathname:`croupier/media/backgrounds/${BACKGROUND_ID}/${sha(bytes)}.png`,width,height};
  return {bytes,background,project:{layerAssets:[background,...extra]}};
}
// A Runway stub: records every call; `task` decides the GET /v1/tasks answer.
function runway(calls,{submit=()=>Response.json({id:'task_fixture_1'}),task=()=>Response.json({id:'task_fixture_1',status:'RUNNING',progress:.4}),download=()=>new Response(clipBytes)}={}) {
  return async (target,init={})=>{
    const href=String(target);calls.push({href,init,body:typeof init.body==='string'?JSON.parse(init.body):null});
    if (href.endsWith('/v1/image_to_video')) return submit(calls.length);
    if (href.includes('/v1/tasks/')) return task(calls.length);
    if (href.startsWith('https://cdn.runway.example.invalid/')) return download(calls.length);
    return new Response('unexpected',{status:500});
  };
}
async function api({calls=[],settings=env,role='admin',limiter=createAiImageDailyLimit(),project,registered=[],measures=[],answers={},logs=[],...rest}={}) {
  const fixture=await fixtureProject();
  if (project) fixture.project=project;
  return {fixture,handler:createAiMotionLoopApi({authorize:async()=>({user:'Personal',role,scope}),config,setup:()=>aiMotionSetup(settings),enabled:()=>aiMotionEnabled(settings),
    limiter,runwayFor:()=>createRunwayClient({env:settings,fetchImpl:runway(calls,answers)}),ticketKey:()=>aiMotionTicketKey(settings),log:event=>logs.push(event),
    readProject:async()=>fixture.project,readAsset:async()=>fixture.bytes,
    measure:async bytes=>{measures.push(bytes);return measured;},register:async input=>{registered.push(input);return CLIP_ID;},...rest})};
}
// The ticket start answers, here signed directly for collect-only tests.
async function ticket(overrides={}) {
  const {background}=await fixtureProject();
  const data={taskId:'task_fixture_1',backgroundId:BACKGROUND_ID,backgroundSha256:background.sha256,zoneRect:[0,0,1,1],
    model:'kling3.0_standard',loop:'first-last',actor:'Personal',scope,expiresAt:Date.now()+60_000,...overrides};
  // An override set to undefined leaves the field out of the ticket.
  return signAiMotionTicket(aiMotionTicketKey(env),Object.fromEntries(Object.entries(data).filter(([,value])=>value!==undefined)));
}
const collect=async overrides=>({action:'collect',ticket:await ticket(overrides)});
const succeeded={task:()=>Response.json({id:'task_fixture_1',status:'SUCCEEDED',output:['https://cdn.runway.example.invalid/out.mp4'],cost:{credits:60}})};

test('wrong role, foreign origin and a missing login are refused without a provider call',async()=>{
  for (const role of ['partner','viewer','player']) {
    const calls=[],{handler}=await api({calls,role});
    for (const request of [post({action:'start',backgroundId:BACKGROUND_ID}),get()]) assert.equal((await handler.handle(request)).status,403,role);
    assert.equal(calls.length,0);
  }
  const calls=[],{handler}=await api({calls});
  for (const headers of [{origin:'https://foreign.example.invalid'},{'sec-fetch-site':'cross-site'}])
    assert.equal((await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID},headers))).status,403);
  const anonymous=await api({calls,authorize:async()=>{throw Object.assign(Error('studio_login_required'),{statusCode:401});}});
  assert.equal((await anonymous.handler.handle(post({action:'start',backgroundId:BACKGROUND_ID}))).status,401);
  assert.equal(calls.length,0);
});

test('off without CROUPIER_AI_MOTION_ENABLED=1; a missing key and an unknown model are told apart; status shows model and price',async()=>{
  for (const flag of [undefined,'','0','true']) {
    const calls=[],{handler}=await api({calls,settings:{RUNWAY_API_KEY:KEY,CROUPIER_AI_MOTION_ENABLED:flag}});
    const response=await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID}));
    assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'ai_motion_disabled',code:'ai_motion_disabled'});
    assert.deepEqual(await (await handler.handle(get())).json(),{enabled:false,configured:false,problem:null,dailyLimit:0,remaining:0});
    assert.equal(calls.length,0);
  }
  const missing=(await api({settings:{CROUPIER_AI_MOTION_ENABLED:'1'}})).handler;
  assert.equal((await (await missing.handle(post({action:'start',backgroundId:BACKGROUND_ID}))).json()).code,'ai_motion_unavailable');
  assert.equal((await (await missing.handle(get())).json()).problem,'missing_key');
  // No default model: gen4.5 does not loop and the first-and-last models are not yet proven, so the model must be named.
  const unnamed=[],noModel=(await api({calls:unnamed,settings:{RUNWAY_API_KEY:KEY,CROUPIER_AI_MOTION_ENABLED:'1'}})).handler;
  assert.equal((await (await noModel.handle(post({action:'start',backgroundId:BACKGROUND_ID}))).json()).code,'ai_motion_misconfigured');
  assert.deepEqual(await (await noModel.handle(get())).json(),{enabled:true,configured:false,problem:'missing_model',dailyLimit:0,remaining:0});
  assert.equal(unnamed.length,0);
  // A paid order is still collected without today's model setting: only the key and the ticket count.
  assert.deepEqual(await (await noModel.handle(post(await collect()))).json(),{ok:true,status:'running',taskId:'task_fixture_1',progress:.4});
  for (const extra of [{CROUPIER_AI_MOTION_MODEL:'kling2.5_turbo_pro'},{CROUPIER_AI_MOTION_MODEL:'gen3a_turbo'},{CROUPIER_AI_MOTION_MODEL:'constructor'},{CROUPIER_AI_MOTION_DAILY_LIMIT:'101'},{CROUPIER_AI_MOTION_DAILY_LIMIT:'fyra'}]) {
    const {handler}=await api({settings:{...env,...extra}});
    assert.equal((await (await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID}))).json()).code,'ai_motion_misconfigured',JSON.stringify(extra));
    assert.equal((await (await handler.handle(get())).json()).problem,'invalid_setting');
  }
  const {handler}=await api();
  assert.deepEqual(await (await handler.handle(get())).json(),{enabled:true,configured:true,problem:null,dailyLimit:4,remaining:4,model:'kling3.0_standard',seconds:5,credits:45,usd:.45,loop:'first-last'});
  // Prices from Runway's pricing page (2026-11-04): seconds x credits per second, without audio.
  for (const [model,seconds,credits,usd,loop] of [['veo3.1_fast',4,40,.4,'first-last'],['gen4.5',5,60,.6,'prompt'],['gen4_turbo',5,25,.25,'prompt']]) {
    const settings=aiMotionSetup({...env,CROUPIER_AI_MOTION_MODEL:model}).settings;
    assert.deepEqual([settings.seconds,settings.credits,settings.usd,settings.loop],[seconds,credits,usd,loop],model);
  }
  assert.equal(aiMotionSetup({...env,CROUPIER_AI_MOTION_DAILY_LIMIT:'0'}).settings.dailyLimit,0);
  // An invalid cap is reported even when the model is missing too.
  assert.equal(aiMotionSetup({RUNWAY_API_KEY:KEY,CROUPIER_AI_MOTION_DAILY_LIMIT:'fyra'}).problem,'invalid_setting');
  assert.deepEqual(Object.keys(AI_MOTION_MODELS),['kling3.0_standard','veo3.1_fast','gen4.5','gen4_turbo']);
});

test('start sends the background zone to the chosen Kling model as first and last frame, silent, and answers the task',async()=>{
  const calls=[],logs=[],{handler}=await api({calls,logs});
  const response=await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID,prompt:'Lampor som flimrar mjukt'}));
  assert.equal(response.status,200);
  const {ticket:issued,...body}=await response.json();
  assert.deepEqual(body,{ok:true,status:'running',taskId:'task_fixture_1',backgroundId:BACKGROUND_ID,zoneRect:[0,0,1,1],model:'kling3.0_standard',seconds:5,credits:45,usd:.45,loop:'first-last',remaining:3});
  // The ticket is what collect needs; it carries no key.
  assert.match(issued,/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);assert.ok(!Buffer.from(issued.split('.')[0],'base64url').toString().includes(KEY));
  assert.equal((await (await handler.handle(post({action:'collect',ticket:issued}))).json()).status,'running');
  assert.equal(calls.length,2);
  const [{href,init,body:sent}]=calls;
  assert.equal(href,'https://api.dev.runwayml.com/v1/image_to_video');assert.equal(init.method,'POST');
  assert.equal(init.headers.Authorization,`Bearer ${KEY}`);assert.equal(init.headers['X-Runway-Version'],'2024-11-06');
  assert.deepEqual(Object.keys(sent).sort(),['audio','duration','model','promptImage','promptText','ratio']);
  assert.equal(sent.model,'kling3.0_standard');assert.equal(sent.ratio,'1280:720');assert.equal(sent.duration,5);assert.equal(sent.audio,false);
  // The same zone opens and closes the clip.
  assert.deepEqual(sent.promptImage.map(row=>row.position),['first','last']);assert.equal(sent.promptImage[1].uri,sent.promptImage[0].uri);
  const frame=await sharp(Buffer.from(sent.promptImage[0].uri.split(',')[1],'base64')).metadata();
  assert.deepEqual([frame.format,frame.width,frame.height],['jpeg',1280,720]);
  for (const phrase of ['Seamless looping','locked off','The last frame returns to the same composition','"Lampor som flimrar mjukt"']) assert.ok(sent.promptText.includes(phrase),phrase);
  assert.ok(sent.promptText.length<=1000);
  assert.ok(!JSON.stringify(body).includes(KEY));assert.ok(!JSON.stringify(logs).includes(KEY));
  assert.deepEqual(logs,[{step:'submitted',taskId:'task_fixture_1',model:'kling3.0_standard',credits:45,actor:'Personal'}]);
});

test('each model gets its own body: Veo 4 s with first and last frame, gen4.5 and gen4_turbo the first frame only and no audio field',async()=>{
  for (const [model,keys,positions,duration,audio] of [['veo3.1_fast',['audio','duration','model','promptImage','promptText','ratio'],['first','last'],4,false],
    ['gen4.5',['duration','model','promptImage','promptText','ratio'],['first'],5,undefined],['gen4_turbo',['duration','model','promptImage','promptText','ratio'],['first'],5,undefined]]) {
    const calls=[],{handler}=await api({calls,settings:{...env,CROUPIER_AI_MOTION_MODEL:model}});
    assert.equal((await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID}))).status,200,model);
    const [{body:sent}]=calls;
    assert.deepEqual(Object.keys(sent).sort(),keys,model);assert.deepEqual(sent.promptImage.map(row=>row.position),positions,model);
    assert.equal(sent.duration,duration,model);assert.equal(sent.model,model);
    assert.equal(sent.audio,audio,model);
  }
  // A model outside the table is a configuration error, also through the exported builder.
  for (const model of ['gen3a_turbo','constructor']) assert.throws(()=>aiMotionTaskBody({model},{uri:'data:image/jpeg;base64,AA',promptText:'x',ratio:'1280:720'}),error=>error.code==='ai_motion_misconfigured');
});

test('the daily cap, a missing background and a zone no ratio fits stop before any paid call',async()=>{
  const calls=[],limiter=createAiImageDailyLimit(),{handler}=await api({calls,limiter,settings:{...env,CROUPIER_AI_MOTION_DAILY_LIMIT:'1'}});
  assert.equal((await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID}))).status,200);
  const refused=await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID}));
  assert.equal(refused.status,429);assert.equal((await refused.json()).code,'ai_motion_limit_reached');
  assert.equal(calls.filter(row=>row.href.endsWith('/v1/image_to_video')).length,1);
  const other=[],second=(await api({calls:other})).handler;
  const missing=await second.handle(post({action:'start',backgroundId:'0f0e0d0c-0b0a-4908-8706-050403020100'}));
  assert.equal(missing.status,404);assert.equal((await missing.json()).code,'ai_motion_background_missing');
  const narrow=await second.handle(post({action:'start',backgroundId:BACKGROUND_ID,zoneRect:[0,0,.3,1]}));
  assert.equal(narrow.status,422);assert.equal((await narrow.json()).code,'ai_motion_zone_aspect');
  for (const body of [{action:'start'},{action:'start',backgroundId:'bakgrund'},{action:'start',backgroundId:BACKGROUND_ID,zoneRect:[0,0,1.2,1]},
    {action:'start',backgroundId:BACKGROUND_ID,taskId:'x'},{action:'collect',backgroundId:BACKGROUND_ID,taskId:'task_fixture_1',zoneRect:[0,0,1,1]},
    {action:'delete',backgroundId:BACKGROUND_ID},{action:'start',backgroundId:BACKGROUND_ID,prompt:'a\u0000'}]) {
    const response=await second.handle(post(body));
    assert.equal(response.status,400,JSON.stringify(body));assert.equal((await response.json()).code,'ai_motion_invalid_request');
  }
  assert.equal(other.length,0);
});

test('collect takes only a valid ticket for this person and scope: forged, expired or foreign tickets are refused before Runway',async()=>{
  const calls=[],{handler}=await api({calls,answers:succeeded});
  const good=await ticket(),[payload,signature]=good.split('.');
  const forged=Buffer.from(Buffer.from(payload,'base64url').toString().replace('task_fixture_1','task_fixture_2')).toString('base64url')+'.'+signature;
  const otherKey=signAiMotionTicket(aiMotionTicketKey({RUNWAY_API_KEY:'another-runway-key-not-real-000'}),JSON.parse(Buffer.from(payload,'base64url').toString()));
  for (const value of [forged,otherKey,await ticket({expiresAt:Date.now()-1}),await ticket({actor:'Någon annan'}),await ticket({scope:{environment:'test',workspaceId:'other'}}),
    await ticket({zoneRect:[0,0,2,1]}),'inte-en-biljett',good.slice(0,-1)]) {
    const response=await handler.handle(post({action:'collect',ticket:value}));
    assert.equal(response.status,400);assert.equal((await response.json()).code,'ai_motion_invalid_request');
  }
  assert.equal(calls.length,0);
  // A background whose bytes changed since the order is not the ordered background.
  const replaced=await ticket({backgroundSha256:'b'.repeat(64)});
  const response=await handler.handle(post({action:'collect',ticket:replaced}));
  assert.equal(response.status,404);assert.equal((await response.json()).code,'ai_motion_background_missing');
  assert.equal(calls.filter(row=>row.href.startsWith('https://cdn.')).length,0);
});

test('the zone follows the model ratios: whole 16:9 images, centred crops otherwise, given zones within the profile tolerance',()=>{
  const {ratios}=AI_MOTION_MODELS['gen4.5'];
  assert.deepEqual(aiMotionZone({width:1920,height:1080},ratios),{zoneRect:[0,0,1,1],ratio:'1280:720',size:{width:1280,height:720}});
  const wide=aiMotionZone({width:2400,height:1000},ratios);
  assert.equal(wide.ratio,'1584:672');assert.ok(wide.zoneRect[0]>=0&&wide.zoneRect[0]+wide.zoneRect[2]<=1);
  assert.ok(Math.abs(wide.zoneRect[2]*2400/(wide.zoneRect[3]*1000)/(1584/672)-1)<.001);
  assert.equal(aiMotionZone({width:1000,height:1000},ratios).ratio,'960:960');
  assert.equal(aiMotionZone({width:1920,height:1080},ratios,[.25,.25,.5,.5]).ratio,'1280:720');
  assert.equal(aiMotionZone({width:1920,height:1080},ratios,[0,0,.3,1]),null);
  assert.equal(aiMotionPrompt().includes('Mood'),false);
  assert.deepEqual(validateAiMotionRequest({action:'start',backgroundId:BACKGROUND_ID,prompt:'  mjukt   ljus '}).prompt,'mjukt ljus');
  // Escaping can double the staff text; the whole prompt still fits Runway's limit.
  for (const staff of ['"'.repeat(300),'\\'.repeat(300),'å'.repeat(300)]) assert.ok(aiMotionPrompt(staff).length<=AI_MOTION_PROMPT_MAX);
  // An inherited property is no price: the estimate is null for an unknown renderer name.
  const settings=aiImageConfiguration({OPENAI_API_KEY:'fixture-openai-key-not-real',CROUPIER_AI_IMAGE_RENDERER_CHAIR:'constructor',CROUPIER_AI_IMAGE_QUALITY:'high'});
  assert.equal(aiImageModels(settings).chair.estimateUsd,null);assert.equal(aiImageModels(settings).table.estimateUsd,.21);
});

test('collect answers running and failed tasks without registering anything',async()=>{
  const calls=[],registered=[],{handler}=await api({calls,registered});
  assert.deepEqual(await (await handler.handle(post(await collect()))).json(),{ok:true,status:'running',taskId:'task_fixture_1',progress:.4});
  const leak='Prompt "hemlig" rejected for org-private';
  const failed=(await api({calls,registered,answers:{task:()=>Response.json({id:'task_fixture_1',status:'FAILED',failure:leak,failureCode:'SAFETY.INPUT.TEXT'})}})).handler;
  const response=await failed.handle(post(await collect()));
  assert.equal(response.status,422);const text=await response.text();
  assert.deepEqual(JSON.parse(text),{error:'ai_motion_failed',code:'ai_motion_failed'});assert.ok(!text.includes('hemlig'));
  assert.equal(registered.length,0);
});

test('a finished task is downloaded without the key, measured, checked as a motion-clip and registered once',async()=>{
  const calls=[],registered=[],measures=[];
  const {handler,fixture}=await api({calls,registered,measures,answers:succeeded});
  const response=await handler.handle(post(await collect()));
  assert.equal(response.status,200);
  const body=await response.json(),clipSha=sha(clipBytes);
  assert.deepEqual(body,{ok:true,status:'registered',taskId:'task_fixture_1',assetId:CLIP_ID,duplicate:false,credits:60,model:'kling3.0_standard',loop:'first-last',
    clip:{name:`${clipSha}.mp4`,sha256:clipSha,backgroundSha256:fixture.background.sha256,width:1280,height:720,fps:24,durationMs:5000,zoneRect:[0,0,1,1]}});
  const download=calls.find(row=>row.href.startsWith('https://cdn.runway.example.invalid/'));
  assert.equal(download.init.headers?.Authorization,undefined,'the provider URL never gets the key');
  assert.equal(measures.length,1);assert.equal(registered.length,1);
  const [input]=registered;
  assert.deepEqual({...input,bytes:undefined,request:undefined,stillAuthorized:undefined},{bytes:undefined,sha256:clipSha,label:'AI-loop taskfixture1 · Varm lounge',width:1280,height:720,
    video:{fps:24,frames:120,durationMs:5000,hasAudio:false},actor:'Personal',request:undefined,stillAuthorized:undefined});
  assert.equal(await input.stillAuthorized(),true);
  // The answer's clip resolves as ready in a real animation profile on this background.
  const source={assetVersion:'v1',sha256:fixture.background.sha256,width:1920,height:1080};
  const profile=normalizeBackgroundAnimationProfile({schemaVersion:1,source,quality:{target:'high'},playback:{enabled:true},zones:[{id:'zon',label:'Hela',rect:[0,0,1,1]}],
    effects:[{...createBackgroundAnimationEffect('motion-clip','zon'),clip:body.clip}]});
  assert.equal(resolveBackgroundAnimationProfile(profile,source).effects[0].status,'ready');
  // Collected again: the registered material is found by the task mark in its label, without downloading again.
  const registeredAsset={schemaVersion:1,id:CLIP_ID,role:'background',label:'AI-loop taskfixture1 · Varm lounge',sha256:clipSha,size:clipBytes.length,contentType:'video/mp4',
    pathname:`croupier/media/backgrounds/${CLIP_ID}/${clipSha}.mp4`,width:1280,height:720,video:{fps:24,frames:120,durationMs:5000,hasAudio:false}};
  const marked=[],again=await api({calls:marked,registered,measures,answers:succeeded,project:{layerAssets:[fixture.background,registeredAsset]}});
  const second=await (await again.handler.handle(post(await collect()))).json();
  assert.equal(second.duplicate,true);assert.equal(second.assetId,CLIP_ID);assert.deepEqual(second.clip,body.clip);
  assert.equal(marked.filter(row=>row.href.startsWith('https://cdn.')).length,0);assert.equal(registered.length,1);assert.equal(measures.length,1);
  // Renamed, it is still found by its bytes after one download.
  const renamed=[],third=await api({calls:renamed,registered,measures,answers:succeeded,project:{layerAssets:[fixture.background,{...registeredAsset,label:'Min loop'}]}});
  assert.equal((await (await third.handler.handle(post(await collect()))).json()).duplicate,true);
  assert.equal(renamed.filter(row=>row.href.startsWith('https://cdn.')).length,1);assert.equal(registered.length,1);assert.equal(measures.length,1);
});

test('two collects of the same finished task at once register the clip once',async()=>{
  const registered=[],fixture=await fixtureProject();
  const {handler}=await api({registered,answers:succeeded,project:fixture.project,register:async input=>{
    registered.push(input);await new Promise(resolve=>setTimeout(resolve,20));
    fixture.project.layerAssets.push({schemaVersion:1,id:CLIP_ID,role:'background',label:input.label,sha256:input.sha256,size:input.bytes.length,contentType:'video/mp4',
      pathname:`croupier/media/backgrounds/${CLIP_ID}/${input.sha256}.mp4`,width:input.width,height:input.height,video:input.video});
    return CLIP_ID;}});
  const answers=await Promise.all([handler.handle(post(await collect())),handler.handle(post(await collect()))].map(async response=>(await response).json()));
  assert.deepEqual(answers.map(row=>row.duplicate).sort(),[false,true]);assert.equal(registered.length,1);
  assert.ok(answers.every(row=>row.assetId===CLIP_ID));
});

test('a clip with sound, the wrong aspect or no MP4 header is refused before registration',async()=>{
  for (const [label,override] of [['audio',{measure:async()=>({...measured,video:{...measured.video,hasAudio:true}})}],
    ['square',{measure:async()=>({...measured,width:960,height:960})}],['unknown timing',{measure:async()=>({...measured,video:{hasAudio:false}})}],
    ['not mp4',{answers:{...succeeded,download:()=>new Response(Buffer.alloc(64,1))}}]]) {
    const registered=[],{handler}=await api({registered,answers:succeeded,...override});
    const response=await handler.handle(post(await collect()));
    assert.equal(response.status,422,label);assert.equal((await response.json()).code,'ai_motion_unusable',label);
    assert.equal(registered.length,0,label);
  }
});

test('a definite Runway rejection gives the daily slot back; an unknown outcome keeps it',async()=>{
  for (const [submit,kept] of [[()=>Response.json({error:'nej'},{status:400}),false],[()=>Response.json({error:'nej'},{status:402}),false],
    [()=>Response.json({error:'nej'},{status:401}),false],[()=>new Response('fel',{status:500}),true],[()=>{throw Error('borta');},true]]) {
    const limiter=createAiImageDailyLimit(),{handler}=await api({limiter,answers:{submit}});
    assert.notEqual((await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID}))).status,200);
    assert.equal(limiter.remaining(4),kept?3:4,String(submit));
  }
  const fresh=createAiImageDailyLimit();fresh.release(1,fresh.day());assert.equal(fresh.remaining(4),4,'never below zero');
  // A slot reserved before midnight is not given back to the next day.
  let now=Date.parse('2026-11-04T22:59:30Z');const clock=createAiImageDailyLimit({clock:()=>now});
  const before=clock.day();assert.equal(clock.reserve(4,1),true);
  now=Date.parse('2026-11-04T23:00:30Z');assert.equal(clock.reserve(4,1),true);clock.release(1,before);
  assert.equal(clock.remaining(4),3,'the new day keeps its own reservation');
  // A ticket signed before tickets carried the loop mode still collects, with the mode from the model table.
  const {handler:older}=await api();const legacy=await ticket({loop:undefined});
  assert.equal((await (await older.handle(post({action:'collect',ticket:legacy}))).json()).status,'running');
});

test('a background whose bytes are not the stored upright size is refused before any paid call',async()=>{
  const raw=await sharp({create:{width:1080,height:1920,channels:3,background:'#553322'}}).jpeg().toBuffer();
  const background={schemaVersion:1,id:BACKGROUND_ID,role:'background',label:'Fel mått',sha256:sha(raw),size:raw.length,contentType:'image/jpeg',
    pathname:`croupier/media/backgrounds/${BACKGROUND_ID}/${sha(raw)}.jpg`,width:1920,height:1080};
  const calls=[],{handler}=await api({calls,project:{layerAssets:[background]},readAsset:async()=>raw});
  const response=await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID}));
  assert.equal(response.status,422);assert.equal((await response.json()).code,'ai_motion_unusable');assert.equal(calls.length,0);
});

test('Runway refusals become fixed codes; an unknown submit says the job may have started',async()=>{
  const leak=`Invalid key ${KEY} for org-private`;
  for (const [submit,status,code] of [[()=>Response.json({error:leak},{status:402}),429,'ai_motion_budget_exhausted'],
    [()=>Response.json({error:leak},{status:400}),422,'ai_motion_rejected'],[()=>new Response(leak,{status:500}),503,'ai_motion_submit_unknown'],
    [()=>Response.json({error:leak},{status:401}),503,'ai_motion_unavailable'],[()=>{throw Error(leak);},503,'ai_motion_submit_unknown']]) {
    const logs=[],{handler}=await api({logs,answers:{submit}});
    const response=await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID}));
    const text=await response.text();
    assert.equal(response.status,status,code);assert.deepEqual(JSON.parse(text),{error:code,code});
    assert.ok(!text.includes(KEY)&&!text.includes('org-private'));assert.ok(!JSON.stringify(logs).includes(KEY));
  }
});

test('the clip is measured by the layer upload inspection worker from its own bytes',async()=>{
  const bytes=layerVideo(),facts=await measureMotionClip(bytes);
  assert.deepEqual([facts.contentType,facts.width,facts.height],['video/mp4',32,24]);
  assert.deepEqual(facts.video,{hasAudio:false,fps:2,frames:2,durationMs:1000});
  // That fixture is 4:3, so it is no motion-clip for a 16:9 zone.
  assert.equal(aiMotionClip({sha256:'a'.repeat(64),width:1920,height:1080},{sha256:sha(bytes),width:32,height:24,video:facts.video},[0,0,1,1]),null);
});

// A background stored with EXIF orientation: the library's size is the upright
// size (the inspection applies the orientation), and so is every zone.
const QUADRANTS={tl:[220,30,30],tr:[30,200,40],bl:[40,60,220],br:[240,240,240]};
async function orientedBackground(orientation) {
  const half=(colour)=>({create:{width:960,height:540,channels:3,background:{r:colour[0],g:colour[1],b:colour[2]}}});
  const tile=async colour=>sharp(half(colour)).png().toBuffer();
  const upright=await sharp({create:{width:1920,height:1080,channels:3,background:'#000'}}).composite([
    {input:await tile(QUADRANTS.tl),left:0,top:0},{input:await tile(QUADRANTS.tr),left:960,top:0},
    {input:await tile(QUADRANTS.bl),left:0,top:540},{input:await tile(QUADRANTS.br),left:960,top:540}]).png().toBuffer();
  // Raw pixels turned so that the EXIF tag turns them back: 3 is 180°, 6 shows the raw image turned 90° clockwise.
  const bytes=await sharp(upright).rotate({3:180,6:270}[orientation]).withMetadata({orientation}).jpeg({quality:95}).toBuffer();
  const metadata=await sharp(bytes).metadata();
  assert.equal(metadata.orientation,orientation);
  const background={schemaVersion:1,id:BACKGROUND_ID,role:'background',label:'Snedställd',sha256:sha(bytes),size:bytes.length,contentType:'image/jpeg',
    pathname:`croupier/media/backgrounds/${BACKGROUND_ID}/${sha(bytes)}.jpg`,width:1920,height:1080};
  return {bytes,background};
}
const centre=async uri=>{
  const {data,info}=await sharp(Buffer.from(uri.split(',')[1],'base64')).raw().toBuffer({resolveWithObject:true});
  const at=((info.height>>1)*info.width+(info.width>>1))*info.channels;
  return {size:[info.width,info.height],rgb:[data[at],data[at+1],data[at+2]]};
};
const near=(rgb,expected)=>rgb.every((value,index)=>Math.abs(value-expected[index])<=24);

test('a background with EXIF orientation 3 or 6 sends its upright zone to Runway, never a turned frame or a 422',async()=>{
  for (const orientation of [3,6]) {
    const {bytes,background}=await orientedBackground(orientation);
    for (const [zoneRect,quadrant] of [[[0,0,.5,.5],'tl'],[[.5,0,.5,.5],'tr'],[[0,.5,.5,.5],'bl'],[[.5,.5,.5,.5],'br'],[null,null]]) {
      const calls=[],{handler}=await api({calls,project:{layerAssets:[background]},readAsset:async()=>bytes});
      const response=await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID,...(zoneRect?{zoneRect}:{})}));
      assert.equal(response.status,200,`orientation ${orientation} ${quadrant}`);
      const [{body:sent}]=calls,frame=await centre(sent.promptImage[0].uri);
      assert.deepEqual(frame.size,[1280,720]);
      if (quadrant) assert.ok(near(frame.rgb,QUADRANTS[quadrant]),`orientation ${orientation}: ${quadrant} gave ${frame.rgb}`);
      else {
        // The whole upright image: its top-left corner is the red quadrant.
        const {data}=await sharp(Buffer.from(sent.promptImage[0].uri.split(',')[1],'base64')).raw().toBuffer({resolveWithObject:true});
        assert.ok(near([data[3*(20*1280+20)],data[3*(20*1280+20)+1],data[3*(20*1280+20)+2]],QUADRANTS.tl),`orientation ${orientation} whole image`);
      }
    }
  }
});

test('the label is cut between whole graphemes: an emoji at the 80-character limit is never split',async()=>{
  const wellFormed=text=>!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text);
  const prefix=aiMotionLabel('task_fixture_1','x').slice(0,-1);
  assert.equal(prefix,'AI-loop taskfixture1 · ');
  for (const filler of [79,80,81].map(at=>'a'.repeat(at-prefix.length))) {
    for (const tail of ['😀😀','👨‍👩‍👧 slut','é'.normalize('NFD').repeat(5)]) {
      const label=aiMotionLabel('task_fixture_1',filler+tail);
      assert.ok(label.length<=80,label);assert.ok(wellFormed(label),JSON.stringify(label));
      assert.ok(label.startsWith(prefix));
      validateLayerAsset({schemaVersion:1,id:CLIP_ID,role:'background',label,sha256:'c'.repeat(64),size:100,contentType:'video/mp4',
        pathname:`croupier/media/backgrounds/${CLIP_ID}/${'c'.repeat(64)}.mp4`,width:1280,height:720,video:{fps:24,frames:120,durationMs:5000,hasAudio:false}});
    }
  }
  // A label with nothing after the mark still carries it, so a repeated collect finds the clip without downloading.
  assert.equal(aiMotionLabel('task_fixture_1','   '),'AI-loop taskfixture1 ·');
  const bare={schemaVersion:1,id:CLIP_ID,role:'background',label:'AI-loop taskfixture1 ·',sha256:sha(clipBytes),size:clipBytes.length,contentType:'video/mp4',
    pathname:`croupier/media/backgrounds/${CLIP_ID}/${sha(clipBytes)}.mp4`,width:1280,height:720,video:{fps:24,frames:120,durationMs:5000,hasAudio:false}};
  const reads=[],seen=await api({calls:reads,answers:succeeded,project:{layerAssets:[(await fixtureProject()).background,bare]}});
  assert.equal((await (await seen.handler.handle(post(await collect()))).json()).duplicate,true);
  assert.equal(reads.filter(row=>row.href.startsWith('https://cdn.')).length,0);
  // Through collect: a background name ending in an emoji at the limit is registered, not refused.
  const registered=[],fixture=await fixtureProject();
  const named={...fixture.background,label:'a'.repeat(79-prefix.length)+'😀 lounge'};
  const {handler}=await api({registered,answers:succeeded,project:{layerAssets:[named]}});
  const response=await handler.handle(post(await collect()));
  assert.equal(response.status,200);assert.equal(registered.length,1);
  assert.ok(wellFormed(registered[0].label));assert.equal(registered[0].label,prefix+'a'.repeat(79-prefix.length));
});

test('no paid order is possible when the loop is off, without a model or over the cap; collect without a model only reads and downloads',async()=>{
  const ordered=calls=>calls.filter(row=>row.href.endsWith('/v1/image_to_video')).length;
  // Off: neither start nor collect reaches Runway.
  const off=[],disabled=(await api({calls:off,settings:{...env,CROUPIER_AI_MOTION_ENABLED:'0'},answers:succeeded})).handler;
  for (const body of [{action:'start',backgroundId:BACKGROUND_ID},await collect()]) assert.equal((await (await disabled.handle(post(body))).json()).code,'ai_motion_disabled');
  assert.equal(off.length,0);
  // No model or an invalid setting: start refuses before any call.
  for (const settings of [{RUNWAY_API_KEY:KEY,CROUPIER_AI_MOTION_ENABLED:'1'},{...env,CROUPIER_AI_MOTION_DAILY_LIMIT:'fyra'},{...env,CROUPIER_AI_MOTION_MODEL:'kling2.5_turbo_pro'}]) {
    const calls=[],{handler}=await api({calls,settings,answers:succeeded});
    assert.equal((await (await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID}))).json()).code,'ai_motion_misconfigured',JSON.stringify(settings));
    assert.equal(calls.length,0);
    // collect of an earlier, paid order still works and never orders anything.
    const registered=[],again=(await api({calls,settings,registered,answers:succeeded})).handler;
    const collected=await (await again.handle(post(await collect()))).json();
    assert.equal(collected.status,'registered',JSON.stringify(settings));assert.equal(registered.length,1);
    assert.equal(ordered(calls),0);assert.deepEqual(calls.map(row=>row.init.method??'GET'),['GET','GET']);
  }
  // Over the cap: one order, then none.
  const capped=[],limiter=createAiImageDailyLimit(),{handler}=await api({calls:capped,limiter,settings:{...env,CROUPIER_AI_MOTION_DAILY_LIMIT:'1'}});
  for (let attempt=0;attempt<3;attempt++) await handler.handle(post({action:'start',backgroundId:BACKGROUND_ID}));
  assert.equal(ordered(capped),1);
  const zero=[],none=(await api({calls:zero,settings:{...env,CROUPIER_AI_MOTION_DAILY_LIMIT:'0'}})).handler;
  assert.equal((await (await none.handle(post({action:'start',backgroundId:BACKGROUND_ID}))).json()).code,'ai_motion_limit_reached');
  assert.equal(ordered(zero),0);
});
