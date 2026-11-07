import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import * as timing from './media-timing.mjs';

const sha=char=>(char.charCodeAt(0)%16).toString(16).repeat(64);
const clip=(id,extra={})=>({id,label:'Klipp '+id,available:true,integrity:'verified',previewUrl:'',contentType:'video/mp4',sha256:sha(id[0]),revision:'rev-'+id,
  classification:{dealerId:'paow',eventId:'deal.player'},...extra});
const reply=(status,body)=>({ok:status>=200&&status<300,status,json:async()=>body});
function fakeFetch(answer){
  const calls=[];
  const fetchImpl=async(url,options)=>{calls.push({url,options,body:JSON.parse(options.body)});return answer(calls.at(-1));};
  return {calls,fetchImpl};
}
const ok=({body})=>reply(200,{media:{id:body.id,revision:'next-'+body.id,mediaTiming:{schemaVersion:1,mediaId:body.id}}});

test('only the dealer\'s own unmeasured MP4 clips with a revision are counted',()=>{
  const inventory={videos:[clip('a'),clip('b',{mediaTiming:{schemaVersion:1}}),clip('c',{retainedBank:true}),clip('d',{contentType:'video/webm'}),
    clip('e',{classification:{dealerId:'paow',archived:true}}),clip('f',{revision:undefined}),clip('g',{classification:{dealerId:'dragan'}}),clip('h',{deletion:{state:'pending'}}),clip('i')]};
  assert.deepEqual(timing.unmeasuredClips(inventory,'paow').map(row=>row.id),['a','i']);
  assert.equal(timing.unmeasuredClips({videos:[]},'paow').length,0);
  assert.equal(timing.timingMeasured(inventory.videos[1]),true);
});

test('measure-timing posts exactly {id, sha256, expectedRevision} and returns the clip with the new revision',async()=>{
  const {calls,fetchImpl}=fakeFetch(ok);
  const measured=await timing.measureClipTiming(clip('a'),{fetchImpl});
  assert.equal(calls.length,1);assert.equal(calls[0].url,'/studio/api/videos/measure-timing');assert.equal(calls[0].options.method,'POST');
  assert.deepEqual(calls[0].body,{id:'a',sha256:sha('a'),expectedRevision:'rev-a'});
  assert.equal(measured.revision,'next-a');assert.ok(timing.timingMeasured(measured));
});

test('a revision conflict and other refusals become plain Swedish errors',async()=>{
  for(const [status,body,pattern] of [[409,{error:'studio_native_unavailable'},/ändrats sedan registret lästes in/],[409,{error:'studio_retained_media_immutable',code:'studio_retained_media_immutable'},/bevarade banken/],
    [422,{error:'studio_native_unavailable'},/Bara registrerade MP4-klipp/],[404,{},/finns inte längre/],[403,{},/Logga in igen/],[503,{},/kunde inte bekräftas \(503\)/]]){
    const {fetchImpl}=fakeFetch(()=>reply(status,body));
    await assert.rejects(timing.measureClipTiming(clip('a'),{fetchImpl}),error=>error instanceof timing.TimingError&&pattern.test(error.message)&&!/studio_/.test(error.message));
  }
});

test('all unmeasured clips are measured one at a time; a failure is listed and the rest continue',async()=>{
  let open=0,peak=0;
  const {calls,fetchImpl}=fakeFetch(async call=>{open++;peak=Math.max(peak,open);await new Promise(resolve=>setImmediate(resolve));open--;return call.body.id==='b'?reply(409,{}):ok(call);});
  const progress=[];
  const result=await timing.measureClipsInOrder([clip('a'),clip('b'),clip('c')],{fetchImpl,onProgress:value=>progress.push(value)});
  assert.equal(peak,1,'sequential');assert.deepEqual(calls.map(call=>call.body.id),['a','b','c']);
  assert.deepEqual(result.measured.map(row=>row.id),['a','c']);
  assert.deepEqual(result.failed.map(row=>[row.id,row.label]),[['b','Klipp b']]);assert.match(result.failed[0].message,/ändrats sedan registret/);
  assert.deepEqual(progress.map(row=>row.done),[1,2,3]);
});
