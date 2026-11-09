import test from 'node:test';
import assert from 'node:assert/strict';
import {createMovingSpeechTrial,createSpeechTrialRooms,movingSpeechTrialError,MOVING_SPEECH_TRIAL_PATH} from '../../../services/game/speech/moving/moving-speech-trial.mjs';
import {automaticDealerPersonaProfile} from '../../../packages/presentation/contracts/dealer-chat-persona.mjs';

const origin='https://game.example',scope=Object.freeze({environment:'test',workspaceId:'main'});
const room={operatorSlug:'demo',roomId:'blackjack-1',dealerId:'nora'};
const descriptor=requestId=>({schemaVersion:1,kind:'moving-speech-stream',id:'a'.repeat(32),requestId,dealerId:'nora',ticket:'body.signature'});

function engine({prepare,prewarm=async()=>true,supports=true,decide}={}) {
  const calls={prepare:[],prewarm:[],discard:[],forContext:[],decide:[],rooms:[]};
  const service={supports:dealerId=>supports&&dealerId==='nora',
    forContext:(context,version,revision)=>{calls.forContext.push({context,version,revision});return {
      prewarm:input=>{calls.prewarm.push(input);return prewarm(input);},
      prepare:async input=>{calls.prepare.push(input);await input.beforeCostly();input.onTiming?.('warm_hit',1);input.onTiming?.('worker_ready_ms',800);
        return prepare?prepare(input):descriptor(input.requestId);},
      discardPrewarm:input=>{calls.discard.push(input);return Promise.resolve(true);}};}};
  const authorize=async request=>{
    const cookie=request.headers.get('cookie')??'';
    if(cookie.includes('bo_jwt=operator'))return {role:'operator',user:'kim',scope};
    if(cookie.includes('bo_jwt=admin'))return {role:'admin',user:'jakob',scope};
    throw Object.assign(Error('studio_login_required'),{statusCode:401});
  };
  let ids=0;
  const trial=createMovingSpeechTrial({authorize,scope,origin,movingSpeech:()=>service,
    resolveRoom:async value=>{calls.rooms.push(value);return {context:{...room,packageRevision:3},persona:null,recheck:async()=>true};},
    decide:decide??(async(request,status)=>{calls.decide.push({request,status});
      return {kind:'generatedText',exactText:'Välkommen till bordet.'};}),
    newId:()=>`00000000-0000-4000-8000-${String(++ids).padStart(12,'0')}`});
  return {trial,calls,service};
}
const post=(body,{cookie='bo_jwt=admin-one',headers={}}={})=>new Request(origin+MOVING_SPEECH_TRIAL_PATH,{method:'POST',
  headers:{'content-type':'application/json',origin,cookie,...headers},body:JSON.stringify(body)});
const start=(extra={})=>({action:'start',dealerId:'nora',mode:'say',text:'Hej och välkommen!',...room,...extra});
async function frames(response) {
  assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/x-ndjson/);
  return (await response.text()).trim().split('\n').map(line=>JSON.parse(line));
}
const last=rows=>rows.at(-1);

test('Prova talet needs an administrator of this scope, same origin and POST',async()=>{
  const {trial,calls}=engine();
  assert.equal((await trial.handle(post(start(),{cookie:''}))).status,401);
  assert.deepEqual(await (await trial.handle(post(start(),{cookie:'bo_jwt=operator'}))).json(),{error:'speech_trial_forbidden'});
  assert.equal((await trial.handle(post(start(),{headers:{origin:'https://evil.example'}}))).status,403);
  assert.equal((await trial.handle(post(start(),{headers:{'sec-fetch-site':'cross-site'}}))).status,403);
  assert.equal((await trial.handle(new Request(origin+MOVING_SPEECH_TRIAL_PATH,{headers:{origin,cookie:'bo_jwt=admin-one'}}))).status,405);
  assert.equal(await trial.handle(new Request(origin+'/api/other',{method:'POST'})),null);
  for(const body of [start({mode:'shout'}),start({dealerId:'Nora'}),start({extra:1}),start({operatorSlug:'../x'}),{action:'end',trialId:'x'}])
    assert.deepEqual(await (await trial.handle(post(body))).json(),{error:'speech_trial_invalid_request'},JSON.stringify(body));
  assert.deepEqual(await (await trial.handle(post(start({text:'a'.repeat(501)})))).json(),{error:'speech_trial_text_invalid'});
  assert.equal(calls.prepare.length+calls.prewarm.length,0,'nothing paid before the checks pass');
});

test('Säg exakt runs the runtime prewarm and prepare with the administrator as owner and returns the ticketed stream',async()=>{
  const {trial,calls}=engine();
  const rows=await frames(await trial.handle(post(start())));
  assert.equal(rows[0].type,'accepted');assert.equal(rows[0].remaining,9);
  const result=last(rows);
  assert.equal(result.type,'result');
  assert.deepEqual(result.speechStream,descriptor(result.requestId));
  assert.equal(result.exactText,'Hej och välkommen!');
  assert.equal(result.metrics.modelMs,null);assert.equal(result.metrics.warmHit,true);assert.equal(result.metrics.workerReadyMs,800);
  assert.equal(result.reservedUsd,1.2);assert.equal(result.remaining,9);
  assert.ok(rows.some(row=>row.type==='preview'&&row.exactText==='Hej och välkommen!'));
  assert.equal(calls.decide.length,0,'an exact line never asks OpenClaw');
  assert.equal(calls.prewarm.length,1);assert.equal(calls.prepare.length,1);
  const input=calls.prepare[0];
  assert.equal(input.text,'Hej och välkommen!');assert.equal(input.dealerId,'nora');
  assert.match(input.owner,/^admin-[a-f0-9]{64}$/);assert.match(input.playerId,/^admin-trial-[a-f0-9]{32}$/);
  assert.equal(calls.forContext[0].version,undefined,'the idle plan: no deal version');
  assert.deepEqual(calls.forContext[0].context,{...room,packageRevision:3});
  // The stream's owner check: the same administrator session, nobody else.
  assert.equal(trial.owns(input.playerId),true);assert.equal(trial.owns('11111111-player'),false);
  assert.equal(await trial.resolveOwner({headers:{cookie:'bo_jwt=admin-one'}},input.playerId),input.owner);
  await assert.rejects(trial.resolveOwner({headers:{cookie:'bo_jwt=admin-two'}},input.playerId),/stale_chat_session/);
  await assert.rejects(trial.resolveOwner({headers:{cookie:''}},input.playerId),/stale_chat_session/);
});

test('Fråga dealern lets OpenClaw answer with the status a table gives it and reports the model time',async()=>{
  const {trial,calls}=engine();
  const result=last(await frames(await trial.handle(post(start({mode:'ask',text:'  Hur mår du?  '})))));
  assert.equal(result.type,'result');assert.equal(result.exactText,'Välkommen till bordet.');
  assert.equal(typeof result.metrics.modelMs,'number');
  assert.equal(calls.decide[0].request.message,'Hur mår du?');
  assert.equal(calls.decide[0].status.dealerId,'nora');assert.equal(calls.decide[0].status.policy.generatedText,true);
  assert.equal(calls.prepare[0].text,'Välkommen till bordet.');
});

test('a dealer that stays silent gets no speech, and an answer without a ticketed stream is never returned',async()=>{
  const silent=engine({decide:async()=>({kind:'silence'})});
  assert.deepEqual(last(await frames(await silent.trial.handle(post(start({mode:'ask'}))))),{type:'error',error:'speech_trial_no_answer'});
  assert.equal(silent.calls.prepare.length,0);
  const empty=engine({prepare:async()=>undefined});
  assert.deepEqual(last(await frames(await empty.trial.handle(post(start())))),{type:'error',error:'speech_trial_no_answer'});
});

test('the budget refusal and other runtime failures reach Admin as fixed codes and free the dealer',async()=>{
  const {trial}=engine({prepare:async()=>{throw Object.assign(Error('generated_speech_total_budget_exhausted'),{code:'generated_speech_total_budget_exhausted',statusCode:429});}});
  assert.deepEqual(last(await frames(await trial.handle(post(start())))),{type:'error',error:'generated_speech_total_budget_exhausted'});
  // Freed: the next trial for the dealer is accepted (and refused by the budget again).
  assert.equal(last(await frames(await trial.handle(post(start())))).error,'generated_speech_total_budget_exhausted');
  assert.deepEqual(movingSpeechTrialError({code:'generated_speech_daily_budget_exhausted'}),{code:'generated_speech_daily_budget_exhausted',status:429});
  assert.deepEqual(movingSpeechTrialError(Error('provider said: secret text')),{code:'speech_trial_failed',status:502});
  assert.deepEqual(movingSpeechTrialError({code:'chat_cancelled'}),{code:'speech_trial_cancelled',status:408});
  const unsupported=engine({supports:false});
  assert.equal(last(await frames(await unsupported.trial.handle(post(start())))).error,'speech_trial_dealer_unsupported');
  assert.equal(unsupported.calls.prewarm.length,0);
});

test('one trial at a time per dealer until the page ends it, and ten per administrator session',async()=>{
  let releasePrepare;
  const {trial,calls}=engine({prepare:input=>new Promise(resolve=>{releasePrepare=()=>resolve(descriptor(input.requestId));})});
  const first=trial.handle(post(start()));
  const response=await first;const reading=frames(response);
  while(!releasePrepare)await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(await (await trial.handle(post(start(),{cookie:'bo_jwt=admin-two'}))).json(),{error:'speech_trial_dealer_busy'});
  releasePrepare();
  const result=last(await reading);
  // Played: the dealer is still held for the stream until the page ends the trial.
  assert.deepEqual(await (await trial.handle(post(start()))).json(),{error:'speech_trial_dealer_busy'});
  assert.deepEqual(await (await trial.handle(post({action:'end',trialId:result.trialId},{cookie:'bo_jwt=admin-two'}))).json(),{ended:true,remaining:10},
    'another session cannot end it');
  assert.deepEqual(await (await trial.handle(post({action:'end',trialId:result.trialId}))).json(),{ended:true,remaining:9});
  // Ending stops the attempt's signal, so the runtime cancels a stream that still runs.
  assert.equal(calls.prepare[0].signal.aborted,true);
  for(let n=2;n<=10;n++){
    releasePrepare=null;const rows=frames(await trial.handle(post(start())));
    while(!releasePrepare)await new Promise(resolve=>setImmediate(resolve));
    releasePrepare();const done=last(await rows);assert.equal(done.remaining,10-n);
    await trial.handle(post({action:'end',trialId:done.trialId}));
  }
  assert.deepEqual(await (await trial.handle(post(start()))).json(),{error:'speech_trial_limit_reached'});
  releasePrepare=null;const other=frames(await trial.handle(post(start(),{cookie:'bo_jwt=admin-two'})));
  while(!releasePrepare)await new Promise(resolve=>setImmediate(resolve));
  releasePrepare();assert.equal(last(await other).type,'result','another session has its own ten');
});

test('the room is the published one: current package revision, the chat publication check and the dealer persona',async()=>{
  const profile=automaticDealerPersonaProfile('sv'),checks=[];
  const rooms=createSpeechTrialRooms({scope,
    readCurrentContext:async slug=>slug==='demo'?{operator:{id:'op-1',slug},package:{revision:7}}:{operator:null,package:null},
    authorizeDealer:async value=>{checks.push(value);return {presentationContext:value.presentationContext,recheck:async()=>true};},
    readPresentation:()=>({registeredDealers:[{id:'nora',label:'Nora',personaProfile:profile}]})});
  const resolved=await rooms(room);
  assert.deepEqual(resolved.context,{...room,packageRevision:7});
  assert.deepEqual(checks,[{dealerId:'nora',presentationContext:{...room,packageRevision:7}}]);
  assert.equal(resolved.persona.displayName,'Nora');assert.match(resolved.persona.scope,/^[a-f0-9]{64}$/);
  await assert.rejects(rooms({...room,operatorSlug:'other'}),/speech_trial_room_unavailable/);
  const moved=createSpeechTrialRooms({scope,readCurrentContext:async()=>({operator:{},package:{revision:7}}),
    authorizeDealer:async()=>{throw Object.assign(Error('chat_presentation_changed'),{statusCode:409});}});
  await assert.rejects(moved(room),/chat_presentation_changed/);
});
