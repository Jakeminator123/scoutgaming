import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import * as fit from './clip-fit.mjs';
import * as timing from './media-timing.mjs';

const sha=char=>(char.charCodeAt(0)%16).toString(16).repeat(64);
const plane={width:1080,height:1920,fps:24};
const baseFit={schemaVersion:1,plane,lead:0,cuts:[],fits:[[0.9696,15.2,9.5]]};
const action={dealerId:'kevin-v3',eventId:'deal.player.left',kind:'action',role:'standard',situation:'box0',label:'pos1',notes:'',playback:'once',startPose:'REDO',endPose:'REDO'};
const clip=(id,extra={},classification={})=>({id,label:'Klipp '+id,available:true,integrity:'verified',previewUrl:'',contentType:'video/mp4',sha256:sha(id[0]),revision:'rev-'+id,
  mediaTiming:{schemaVersion:1,video:{fps:24,frameCount:39}},classification:{...action,...classification},...extra});
const reply=(status,body)=>({ok:status>=200&&status<300,status,json:async()=>body});
function fakeFetch(answer){
  const calls=[];
  const fetchImpl=async(url,options)=>{calls.push({url,options,body:JSON.parse(options.body)});return answer(calls.at(-1));};
  return {calls,fetchImpl};
}
const measured={schemaVersion:1,plane,lead:0,cuts:[],fits:[[0.9893,5.7,8]]};
const engine=({body})=>reply(200,{media:{id:body.id,sha256:body.sha256,revision:body.expectedRevision,dealerId:'kevin-v3'},sourceFit:measured,segments:[],warnings:[]});
const classified=({body})=>reply(200,{videos:[{id:body.id,sha256:body.sha256,revision:'saved-'+body.id,classification:body.metadata}]});
const happy=call=>call.url==='/api/studio-clip-fit'?engine(call):call.url==='/studio/api/videos/classify'?classified(call):reply(404,{});

test('only the dealer\'s own measurable MP4 clips count; missing and stale fits are listed, the base loop reads as the frame',()=>{
  const inventory={videos:[clip('a'),clip('b',{},{sourceFit:baseFit}),clip('c',{retainedBank:true}),clip('d',{contentType:'video/webm'}),clip('e',{},{archived:true}),
    clip('f',{revision:undefined}),clip('g',{},{dealerId:'dragan'}),clip('h',{deletion:{state:'pending'}}),clip('i',{},{eventId:'transition.scene',situation:'enter'}),
    clip('j',{mediaTiming:{schemaVersion:1,video:{fps:24,frameCount:60}}},{sourceFit:{...baseFit,cuts:[70],fits:[[1,0,0],[1,0,0]]}})]};
  assert.deepEqual(fit.clipsToFit(inventory,'kevin-v3').map(row=>row.id),['a','j']);
  assert.deepEqual(fit.clipsToRefit(inventory,'kevin-v3').map(row=>row.id),['a','b','j']);
  assert.equal(fit.fitMeasurable(clip('i',{},{eventId:'transition.scene',situation:'enter'})),false);
  assert.equal(fit.describeFit(clip('b',{},{sourceFit:baseFit}),{baseId:'b'}).state,'ok');
  assert.equal(fit.describeFit(clip('b',{},{sourceFit:baseFit})).state,'deviating');
  assert.deepEqual(fit.dealerBase(null,null,'kevin-v3'),{baseId:null,baseFit:null});
});

test('measure: timing first when missing, then the engine, then classify with CAS; the saved fit is verified',async()=>{
  const {calls,fetchImpl}=fakeFetch(call=>call.url==='/studio/api/videos/measure-timing'?reply(200,{media:{id:call.body.id,revision:'timed-'+call.body.id,mediaTiming:{schemaVersion:1,video:{fps:24,frameCount:39}}}}):happy(call));
  const untimed=clip('a',{mediaTiming:undefined});
  const result=await fit.measureClipFit(untimed,{fetchImpl});
  assert.deepEqual(calls.map(call=>call.url),['/studio/api/videos/measure-timing','/api/studio-clip-fit','/studio/api/videos/classify']);
  assert.deepEqual(calls[1].body,{id:'a',sha256:sha('a'),expectedRevision:'timed-a'},'the engine measures the timed revision');
  assert.deepEqual(calls[2].body.previous,untimed.classification);assert.deepEqual(calls[2].body.metadata,{...untimed.classification,sourceFit:measured});
  assert.equal(calls[2].options.method,'POST');assert.equal(calls[2].options.credentials,'same-origin');
  assert.equal(result.video.revision,'saved-a');assert.deepEqual(result.video.classification.sourceFit,measured);
  assert.equal(result.description.state,'ok');assert.ok(timing.timingMeasured(result.video));
  const timed=fakeFetch(happy);
  await fit.measureClipFit(clip('b'),{fetchImpl:timed.fetchImpl});
  assert.deepEqual(timed.calls.map(call=>call.url),['/api/studio-clip-fit','/studio/api/videos/classify']);
});

test('engine refusals, an unverifiable measurement and a classify conflict become plain Swedish errors; nothing half-saved',async()=>{
  for(const [answer,pattern,status] of [
    [()=>reply(422,{error:'studio_clip_fit_timing_required'}),/Mät speltiden först/,422],
    [()=>reply(422,{error:'studio_clip_fit_reference_missing'}),/saknar en sparad basloop/,422],
    [()=>reply(503,{error:'studio_clip_fit_busy'}),/mäter redan/,503],
    [()=>reply(409,{error:'studio_clip_fit_conflict'}),/ändrats sedan registret/,409],
    [()=>reply(422,{error:'clip_fit_decoder_unavailable'}),/saknar ffmpeg/,422],
    [()=>reply(503,{}),/kunde inte mätas \(503\)/,503],
    [({body})=>reply(200,{media:{id:'other',sha256:body.sha256},sourceFit:measured}),/inte kunde verifieras\. Inget sparades/,0],
    [({body})=>reply(200,{media:{id:body.id,sha256:body.sha256},sourceFit:{...measured,lead:-1}}),/inte kunde verifieras\. Inget sparades/,0],
  ]){
    const {calls,fetchImpl}=fakeFetch(call=>call.url==='/api/studio-clip-fit'?answer(call):classified(call));
    const error=await fit.measureClipFit(clip('a'),{fetchImpl}).then(()=>null,cause=>cause);
    assert.ok(error instanceof fit.FitError,`FitError expected for ${pattern}`);
    assert.match(error.message,pattern);assert.equal(error.status,status,error.message);assert.doesNotMatch(error.message,/studio_|clip_fit_/);
    assert.equal(calls.filter(call=>call.url.endsWith('/classify')).length,0,'no write after a refused or unverifiable measurement');
  }
  const conflict=fakeFetch(call=>call.url==='/api/studio-clip-fit'?engine(call):reply(409,{error:'studio_conflict'}));
  await assert.rejects(fit.measureClipFit(clip('a'),{fetchImpl:conflict.fetchImpl}),/ändrats sedan registret/);
  const mismatch=fakeFetch(call=>call.url==='/api/studio-clip-fit'?engine(call):reply(200,{videos:[{id:call.body.id,sha256:call.body.sha256,classification:{...action,sourceFit:baseFit}}]}));
  await assert.rejects(fit.measureClipFit(clip('a'),{fetchImpl:mismatch.fetchImpl}),/sparade passningen kunde inte verifieras/);
  await assert.rejects(fit.measureClipFit(clip('i',{},{eventId:'transition.scene',situation:'enter'}),{fetchImpl:happy}),/mäts inte/);
});

test('a speltid saved before a failed fit is handed back at once and on the error, never lost',async()=>{
  const timed=[];
  const {calls,fetchImpl}=fakeFetch(call=>call.url==='/studio/api/videos/measure-timing'?reply(200,{media:{id:call.body.id,revision:'timed-'+call.body.id,mediaTiming:{schemaVersion:1,video:{fps:24,frameCount:39}}}}):reply(503,{error:'studio_clip_fit_busy'}));
  const error=await fit.measureClipFit(clip('a',{mediaTiming:undefined}),{fetchImpl,onTiming:video=>timed.push(video)}).then(()=>null,cause=>cause);
  assert.ok(error instanceof fit.FitError);assert.equal(error.video?.revision,'timed-a');assert.deepEqual(timed.map(video=>video.revision),['timed-a']);
  assert.equal(calls.filter(call=>call.url.endsWith('/classify')).length,0);
  const batch=await fit.measureClipsFit([clip('a',{mediaTiming:undefined}),clip('b')],{fetchImpl});
  assert.deepEqual(batch.timed.map(video=>video.revision),['timed-a'],'b had its speltid already; nothing to hand back');assert.equal(batch.failed.length,2);
  const untouched=await fit.measureClipFit(clip('b'),{fetchImpl}).then(()=>null,cause=>cause);
  assert.equal(untouched.video,null,'no speltid was saved, so no newer clip exists');
});

test('clips are measured one at a time; a failure is listed and the rest continue',async()=>{
  let open=0,peak=0;
  const {calls,fetchImpl}=fakeFetch(async call=>{open++;peak=Math.max(peak,open);await new Promise(resolve=>setImmediate(resolve));open--;return call.body.id==='b'&&call.url==='/api/studio-clip-fit'?reply(409,{error:'studio_clip_fit_conflict'}):happy(call);});
  const progress=[];
  const result=await fit.measureClipsFit([clip('a'),clip('b'),clip('c')],{fetchImpl,onProgress:value=>progress.push(value)});
  assert.equal(peak,1);assert.deepEqual(calls.filter(call=>call.url==='/api/studio-clip-fit').map(call=>call.body.id),['a','b','c']);
  assert.deepEqual(result.measured.map(row=>row.video.id),['a','c']);assert.deepEqual(result.failed.map(row=>[row.id,row.label]),[['b','Klipp b']]);
  assert.deepEqual(progress.map(row=>row.done),[1,2,3]);assert.ok(result.inventory);
});
