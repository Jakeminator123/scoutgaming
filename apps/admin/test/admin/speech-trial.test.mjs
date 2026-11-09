import test from 'node:test';
import assert from 'node:assert/strict';
import {createFrameMeter,endSpeechTrial,SPEECH_TRIAL_URL,speechTrialCost,speechTrialErrorText,speechTrialMetricsLine,startSpeechTrial} from '../../components/admin/lib/speech-trial.mjs';
import {speechTrialRoom} from '../../components/admin/dealer-page.mjs';

const room={operatorSlug:'demo',roomId:'blackjack-1',name:'Bord 1'};
const ndjson=rows=>new Response(rows.map(row=>JSON.stringify(row)).join('\n')+'\n',{headers:{'content-type':'application/x-ndjson; charset=utf-8'}});
const result={type:'result',trialId:'t1',requestId:'trial-t1',dealerId:'nora',exactText:'Hej!',speechStream:{kind:'moving-speech-stream',ticket:'a.b'},
  metrics:{modelMs:1200,prepareMs:5000,warmHit:true,workerReadyMs:900,ttsFirstByteMs:700},reservedUsd:1.2,remaining:9};

test('Prova talet asks the engine once and reads its progress, text and ticketed stream',async()=>{
  const calls=[],frames=[];
  const fetchImpl=async(url,init)=>{calls.push({url,init,body:JSON.parse(init.body)});
    return ndjson([{type:'accepted',trialId:'t1',remaining:9},{type:'progress',stage:'text'},{type:'preview',exactText:'Hej!'},result]);};
  const answer=await startSpeechTrial({dealerId:'nora',mode:'ask',text:'Hur mår du?',room},{fetchImpl,onFrame:frame=>frames.push(frame.type)});
  assert.deepEqual(answer,result);
  assert.deepEqual(frames,['accepted','progress','preview']);
  assert.equal(calls[0].url,SPEECH_TRIAL_URL);assert.equal(calls[0].init.method,'POST');assert.equal(calls[0].init.credentials,'same-origin');
  assert.deepEqual(calls[0].body,{action:'start',dealerId:'nora',mode:'ask',text:'Hur mår du?',operatorSlug:'demo',roomId:'blackjack-1'});
});

test('refusals become one short Swedish sentence, and a result without a stream is a failure',async()=>{
  const refuse=body=>async()=>ndjson([{type:'accepted',trialId:'t1',remaining:9},body]);
  await assert.rejects(startSpeechTrial({dealerId:'nora',mode:'say',text:'Hej',room},{fetchImpl:refuse({type:'error',error:'generated_speech_total_budget_exhausted'})}),
    {code:'generated_speech_total_budget_exhausted',message:'Provbudgeten för dealern är slut.'});
  await assert.rejects(startSpeechTrial({dealerId:'nora',mode:'say',text:'Hej',room},{fetchImpl:refuse({...result,speechStream:undefined})}),{code:'speech_trial_failed'});
  await assert.rejects(startSpeechTrial({dealerId:'nora',mode:'say',text:'Hej',room},{fetchImpl:async()=>Response.json({error:'speech_trial_limit_reached'},{status:429})}),
    {message:'Du har gjort tio prov. Logga in igen för fler.'});
  await assert.rejects(startSpeechTrial({dealerId:'nora',mode:'say',text:'Hej',room},{fetchImpl:async()=>{throw TypeError('offline');}}),{code:'speech_trial_unavailable'});
  assert.equal(speechTrialErrorText('moving_speech_decoder_unavailable'),'Talet kunde inte spelas upp här.');
  assert.equal(speechTrialErrorText('provider said something'),'Provet misslyckades. Försök igen.');
  assert.ok(!/[a-z]+_[a-z]+/.test(speechTrialErrorText('speech_trial_dealer_busy')),'no codes in the text');
});

test('the end request frees the dealer and is safe without a trial',async()=>{
  const calls=[];
  const fetchImpl=async(url,init)=>{calls.push(JSON.parse(init.body));assert.equal(init.keepalive,true);return Response.json({ended:true,remaining:8});};
  assert.deepEqual(await endSpeechTrial('t1',{fetchImpl}),{ended:true,remaining:8});
  assert.deepEqual(calls,[{action:'end',trialId:'t1'}]);
  assert.equal(await endSpeechTrial(null,{fetchImpl}),null);assert.equal(calls.length,1);
});

test('the measurement line counts presented mouth frames, gaps and seconds',()=>{
  let clock=0;const meter=createFrameMeter(()=>clock);
  for(const k of [0,1,2,4,5]){meter.frame(k);clock+=1000/24;}
  meter.frame(undefined);meter.frame(3);
  const summary=meter.summary();
  assert.equal(summary.shown,5);assert.equal(summary.dropped,1);assert.equal(summary.fps,24);
  assert.equal(speechTrialMetricsLine({modelMs:1234,startMs:5550,fps:47,dropped:0}),'text 1,2 s · talstart 5,6 s · 47 rutor/s · 0 tappade');
  assert.equal(speechTrialMetricsLine({modelMs:null,startMs:3000}),'talstart 3,0 s');
  assert.equal(speechTrialCost(1.2),'1,20 USD');
});

test('the trial speaks at an open published blackjack table of a dealer with moving speech',()=>{
  const catalog={movingSpeech:{dealerIds:['nora']},administration:{operators:[{id:'op1',slug:'demo',status:'active'},{id:'op2',slug:'old',status:'archived'}],
    rooms:[{id:'r0',name:'Roulette',operatorId:'op1',game:'roulette',state:'live',published:true,playable:true,dealerIds:['nora']},
      {id:'r1',name:'Arkiv',operatorId:'op2',game:'blackjack',state:'live',published:true,playable:true,dealerIds:['nora']},
      {id:'r2',name:'Utkast',operatorId:'op1',game:'blackjack',state:'live',published:false,playable:false,dealerIds:['nora']},
      {id:'r3',name:'Bord 3',operatorId:'op1',game:'blackjack',state:'live',published:true,playable:true,dealerIds:['nora','mei']}]}};
  assert.deepEqual(speechTrialRoom(catalog,'nora'),{operatorSlug:'demo',roomId:'r3',name:'Bord 3'});
  assert.equal(speechTrialRoom(catalog,'mei'),null,'no moving speech for the dealer');
  assert.equal(speechTrialRoom({...catalog,movingSpeech:undefined},'nora'),null);
});
