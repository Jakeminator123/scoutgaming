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

// The components with a fake fetch: hooks are stubbed so a click can run without a DOM.
const fileUrl=new URL('../components/studio/clip-fit.tsx',import.meta.url),require=createRequire(fileUrl);
const {transformSync}=require('esbuild');
const code=transformSync(readFileSync(fileUrl,'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code;
const walk=(node,predicate)=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(n=>walk(n,predicate)):[...(predicate(node)?[node]:[]),...walk(node.props?.children,predicate)];
const text=node=>typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):'';
const settle=async()=>{for(let i=0;i<20;i++)await new Promise(resolve=>setImmediate(resolve));};
function harness(name,props){
  const states=[];let cursor=0;
  const React=require('react');
  const hooks={...React,useState(initial){const i=cursor++;if(!(i in states))states[i]=initial;return[states[i],value=>states[i]=typeof value==='function'?value(states[i]):value];},useRef(initial){const i=cursor++;return states[i]??={current:initial};}};
  const Stub=tag=>({children,...rest})=>({type:tag,props:{...rest,children}});
  const kit={Button:Stub('button'),Badge:Stub('badge'),plural:(n,one,many)=>n+' '+(n===1?one:many)};
  const module={exports:{}};
  runInNewContext(code,{module,exports:module.exports,require:id=>id==='react'?hooks:id==='lucide-react'?new Proxy({},{get:()=>()=>null}):id==='../ui/kit'?kit:id==='../../lib/clip-fit.mjs'?fit:require(id)},{filename:fileURLToPath(fileUrl)});
  const render=()=>{cursor=0;return module.exports[name](props);};
  const expand=node=>!node||typeof node!=='object'?node:Array.isArray(node)?node.map(expand):typeof node.type==='function'?expand(node.type(node.props)):{...node,props:{...node.props,children:expand(node.props?.children)}};
  return {render:()=>expand(render()),button(action){return walk(expand(render()),n=>n.type==='button'&&n.props['data-action']===action)[0];},text:()=>text(expand(render()))};
}

test('Mät passning on the clip: missing shows the warning and the button; a refusal is shown; a measured clip is reported',async()=>{
  const measuredRows=[];
  const {fetchImpl}=fakeFetch(()=>reply(422,{error:'studio_clip_fit_reference_missing'}));
  const h=harness('ClipFitAction',{video:clip('a'),fetchImpl,onMeasured:result=>measuredRows.push(result)});
  assert.match(text(h.button('measure-fit')),/Mät passning/);assert.match(h.text(),/Passning saknas/);assert.match(h.text(),/inte mätt/);
  h.button('measure-fit').props.onClick();await settle();
  assert.match(h.text(),/saknar en sparad basloop/);assert.equal(measuredRows.length,0);
  const ok=harness('ClipFitAction',{video:clip('a'),fetchImpl:fakeFetch(happy).fetchImpl,onMeasured:result=>measuredRows.push(result)});
  ok.button('measure-fit').props.onClick();await settle();
  assert.equal(measuredRows.length,1);assert.equal(measuredRows[0].video.revision,'saved-a');
  const deviating=harness('ClipFitAction',{video:clip('b',{},{sourceFit:{...baseFit,fits:[[0.9,0,0]]}})});
  assert.match(deviating.text(),/Avviker/);assert.match(text(deviating.button('measure-fit')),/Mät om passning/);assert.match(deviating.text(),/Passningen korrigerar/);
  assert.equal(harness('ClipFitAction',{video:clip('i',{},{eventId:'transition.scene',situation:'enter'})}).render(),null,'whole-scene clips have no fit');
});

test('Mät passningar on the dealer measures the missing and stale clips, lists failures and offers a full re-measurement',async()=>{
  const done=[];
  const {calls,fetchImpl}=fakeFetch(call=>call.body.id==='b'&&call.url==='/api/studio-clip-fit'?reply(503,{error:'studio_clip_fit_busy'}):happy(call));
  const inventory={videos:[clip('a'),clip('b'),clip('c',{},{sourceFit:baseFit}),clip('d',{},{dealerId:'dragan'})]};
  const h=harness('DealerFitAction',{inventory,project:null,dealerId:'kevin-v3',fetchImpl,onDone:result=>done.push(result)});
  assert.match(text(h.button('measure-fits')),/Mät passningar \(2\)/);assert.match(text(h.button('measure-all-fits')),/Mät om alla \(3\)/);
  h.button('measure-fits').props.onClick();await settle();
  assert.deepEqual(calls.filter(call=>call.url==='/api/studio-clip-fit').map(call=>call.body.id),['a','b']);
  assert.equal(done.length,1);assert.equal(done[0].measured.length,1);assert.match(h.text(),/1 passning uppmätta, 1 klipp kunde inte mätas/);assert.match(h.text(),/Klipp b: Spelmotorn mäter redan/);
  const none=harness('DealerFitAction',{inventory:{videos:[clip('c',{},{sourceFit:baseFit})]},project:null,dealerId:'kevin-v3'});
  assert.equal(none.button('measure-fits').props.disabled,true);assert.match(none.text(),/Alla klipp har passning/);assert.match(none.text(),/1 klipp avviker/);
  assert.equal(harness('DealerFitAction',{inventory:{videos:[]},project:null,dealerId:'kevin-v3'}).render(),null);
});
