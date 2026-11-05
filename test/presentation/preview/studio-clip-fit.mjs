import test from 'node:test';
import assert from 'node:assert/strict';
import {createStudioClipFit, clipFitInventory, STUDIO_CLIP_FIT_PATH} from '../../../services/game/studio/studio-clip-fit.mjs';
import {addDealer, createEmptyProject} from '../../../packages/presentation/contracts/studio-model.mjs';

const origin='https://studio.example.invalid',scope={environment:'fixture',workspaceId:'croupier'};
const baseId='10000000-0000-4000-8000-000000000001',clipId='10000000-0000-4000-8000-000000000002',sceneId='10000000-0000-4000-8000-000000000003';
const siblingId='10000000-0000-4000-8000-000000000004',otherId='10000000-0000-4000-8000-000000000005',ivId='10000000-0000-4000-8000-000000000006';
const plane={width:1080,height:1920,fps:24},key={mode:'green-screen',threshold:.2,softness:.1,despill:0};
const baseFit={schemaVersion:1,plane,lead:0,cuts:[],fits:[[0.9696,15.2,9.5]]};
const timing=frames=>({schemaVersion:1,video:{fps:24,frameCount:frames},audio:[],endUs:frames/24*1e6});
function fixture(t,options={}){
  const project=addDealer(createEmptyProject(),'linnea','Linnea');project.revision='fit-fixture.1';
  const row=(id,sha,classification,extra={})=>({id,sha256:sha.repeat(64),size:128,contentType:'video/mp4',revision:'media.'+id.slice(-1),
    pathname:`croupier/media/dealers/linnea/review/uploads/${id}/${sha.repeat(64)}.mp4`,classification,...extra});
  const base=row(baseId,'a',{dealerId:'linnea',eventId:'idle.ready',kind:'idle',role:'standard',situation:'',label:'Grundloop',notes:'',playback:'once',compositing:key,sourceFit:baseFit},{mediaTiming:timing(172)});
  const clip=row(clipId,'b',{dealerId:'linnea',eventId:'deal.player.left',kind:'action',role:'standard',situation:'box0',label:'pos1',notes:'',playback:'once',compositing:key,startPose:'REDO',endPose:'REDO'},{mediaTiming:timing(39)});
  const scene=row(sceneId,'c',{dealerId:'linnea',eventId:'transition.scene',kind:'action',role:'standard',situation:'enter',label:'Entré',notes:'',playback:'once',compositing:{mode:'opaque'}},{mediaTiming:timing(192)});
  // Siblings that may lend a REDO segment its frame: the same slot's -v take first, then another slot's, never a VILA start.
  const siblingV=row(siblingId,'d',{...clip.classification,label:'pos1-v',role:'alternative',startPose:'REDO',endPose:'VILA'},{mediaTiming:timing(60)});
  const otherV=row(otherId,'e',{...clip.classification,label:'pos2-v',situation:'box1',role:'alternative',startPose:'REDO',endPose:'VILA'},{mediaTiming:timing(57)});
  const iv=row(ivId,'f',{...clip.classification,label:'pos1-iv',role:'alternative',startPose:'VILA',endPose:'VILA'},{mediaTiming:timing(81)});
  project.lines.find(line=>line.dealerId==='linnea'&&line.eventId==='idle.ready').variants[0].videoGenerationId=baseId;
  const snapshot={scope,projectDocument:{kind:'project',revision:project.revision,value:project},administrationDocument:{kind:'administration',revision:'admin.1',value:{}},mediaRows:[base,clip,scene,otherV,siblingV,iv]};
  const state={actor:'admin-one',role:'admin',reads:0,measured:[],busy:false};
  const measurer={measure:async input=>{state.measured.push({id:input.record.id,reference:input.reference.id,frame:input.frame,isReference:input.isReference,siblings:input.siblings.map(row=>row.id)});if(options.measureError)throw options.measureError;
    return {sourceFit:{schemaVersion:1,plane,lead:0,cuts:[],fits:[[1.0,-3,2]]},plane,lead:0,cuts:[],asBase:false,segments:[],frame:input.frame,reference:{rail:820},warnings:[]};}};
  const api=createStudioClipFit({scope,origin,measurer,repository:{scope,readPresentationSnapshot:async()=>{state.reads++;return snapshot;}},
    authorize:async()=>{if(state.role==='denied')throw Object.assign(Error('denied'),{code:'studio_login_required',statusCode:401});return {user:state.actor,role:state.role,scope};}});
  const request=(body,{method='POST',path=STUDIO_CLIP_FIT_PATH,headers={}}={})=>new Request(origin+path,{method,headers:{cookie:'lab_session=fixture',origin,'content-type':'application/json',...headers},...(body===undefined||method==='GET'?{}:{body:JSON.stringify(body)})});
  const call=async(body,extra)=>{const response=await api.handle(request(body,extra));return {response,body:await response.json()};};
  return {api,state,snapshot,project,base,clip,scene,request,call};
}
const measureBody=(row)=>({id:row.id,sha256:row.sha256,expectedRevision:row.revision});

test('the engine measures the exact current clip against the dealer\'s base loop in its frame and answers with the fit, writing nothing',async t=>{
  const f=fixture(t);
  const {response,body}=await f.call(measureBody(f.clip));
  assert.equal(response.status,200,JSON.stringify(body));
  assert.deepEqual(body.media,{id:clipId,sha256:f.clip.sha256,revision:f.clip.revision,dealerId:'linnea'});
  assert.deepEqual(body.reference,{id:baseId,sha256:f.base.sha256,isReference:false,hasFit:true,measure:{rail:820}});
  assert.deepEqual(body.frame,{s:0.9696,tx:15.2,ty:9.5},'the frame is the base loop\'s own saved fit');
  assert.deepEqual(body.sourceFit.fits,[[1,-3,2]]);
  assert.deepEqual(body.siblings,[siblingId,ivId,otherId],'the same slot\'s VILA-ending takes first, then the other slot\'s; the base loop and the whole-scene clip lend nothing');
  assert.deepEqual(f.state.measured,[{id:clipId,reference:baseId,frame:{s:0.9696,tx:15.2,ty:9.5},isReference:false,siblings:[siblingId,ivId,otherId]}]);
  assert.equal(f.snapshot.mediaRows[1].classification.sourceFit,undefined,'the route persists nothing');
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  // Measuring the base loop itself keeps its frame instead of resetting every other fit.
  const base=await f.call(measureBody(f.base));
  assert.equal(base.response.status,200);assert.deepEqual(f.state.measured.at(-1),{id:baseId,reference:baseId,frame:{s:0.9696,tx:15.2,ty:9.5},isReference:true,siblings:[siblingId,otherId,ivId]},'no slot of its own: siblings in id order');
});

test('stale identity, archived or ineligible clips, missing timing and a missing base loop are refused with their own codes',async t=>{
  const f=fixture(t);
  for(const [body,status,code] of [
    [{...measureBody(f.clip),expectedRevision:'media.old'},409,'studio_clip_fit_conflict'],
    [{...measureBody(f.clip),sha256:'d'.repeat(64)},409,'studio_clip_fit_conflict'],
    [measureBody({...f.clip,id:'10000000-0000-4000-8000-00000000000f'}),404,'studio_clip_fit_media_missing'],
    [measureBody(f.scene),422,'studio_clip_fit_not_applicable'],
    [{id:clipId},400,'studio_clip_fit_invalid_request'],
    [{...measureBody(f.clip),extra:1},400,'studio_clip_fit_invalid_request'],
  ]){const result=await f.call(body);assert.equal(result.response.status,status,JSON.stringify(body));assert.equal(result.body.error,code);}
  assert.equal(f.state.measured.length,0,'nothing was measured');
  const untimed=fixture(t);delete untimed.snapshot.mediaRows[1].mediaTiming;
  assert.equal((await untimed.call(measureBody(untimed.clip))).body.error,'studio_clip_fit_timing_required');
  const archived=fixture(t);archived.snapshot.mediaRows[1].classification.archived=true;
  assert.equal((await archived.call(measureBody(archived.clip))).body.error,'studio_clip_fit_media_archived');
  const webm=fixture(t);webm.snapshot.mediaRows[1].contentType='video/webm';
  assert.equal((await webm.call(measureBody(webm.clip))).body.error,'studio_clip_fit_unsupported');
  const noBase=fixture(t);noBase.project.lines.find(line=>line.eventId==='idle.ready').variants[0].videoGenerationId=null;
  const missing=await noBase.call(measureBody(noBase.clip));assert.equal(missing.response.status,422);assert.equal(missing.body.error,'studio_clip_fit_reference_missing');
});

test('only a same-origin Studio administrator POST reaches the measurer; decoder failures keep their code and detail bounded',async t=>{
  const f=fixture(t);
  assert.equal((await f.call(measureBody(f.clip),{method:'GET'})).response.status,405);
  assert.equal((await f.call(measureBody(f.clip),{headers:{origin:'https://evil.invalid'}})).body.error,'studio_clip_fit_origin_rejected');
  assert.equal((await f.call(measureBody(f.clip),{headers:{'sec-fetch-site':'cross-site'}})).response.status,403);
  assert.equal(await f.api.handle(f.request(measureBody(f.clip),{path:'/api/studio-clip-fit/extra'})),null,'other paths belong to other routes');
  f.state.role='partner';assert.equal((await f.call(measureBody(f.clip))).body.error,'studio_clip_fit_forbidden');
  f.state.role='denied';assert.equal((await f.call(measureBody(f.clip))).response.status,401);
  assert.equal(f.state.measured.length,0);
  const failing=fixture(t,{measureError:Object.assign(Error('clip_fit_decode_failed'),{code:'clip_fit_decode_failed',statusCode:422,detail:'x'.repeat(1000)})});
  const failed=await failing.call(measureBody(failing.clip));
  assert.equal(failed.response.status,422);assert.equal(failed.body.error,'clip_fit_decode_failed');assert.equal(failed.body.detail.length,400);
  const busy=fixture(t,{measureError:Object.assign(Error('studio_clip_fit_busy'),{code:'studio_clip_fit_busy',statusCode:503})});
  assert.equal((await busy.call(measureBody(busy.clip))).body.error,'studio_clip_fit_busy');
  const odd=fixture(t,{measureError:Object.assign(Error('boom'),{code:'<script>',statusCode:500})});
  const hidden=await odd.call(measureBody(odd.clip));assert.equal(hidden.response.status,503);assert.equal(hidden.body.error,'studio_clip_fit_unavailable');
});

test('the snapshot inventory keeps only live, unarchived rows in the shape the registered-idle resolver reads',()=>{
  const rows=[{id:'a',size:1,sha256:'a'.repeat(64),classification:{dealerId:'linnea',eventId:'idle.ready',label:'x'}},{id:'b',size:1,sha256:'b'.repeat(64),classification:{dealerId:'linnea',archived:true}},{id:'c',size:1,sha256:'c'.repeat(64),deletion:{state:'pending'},classification:{dealerId:'linnea'}}];
  const inventory=clipFitInventory(rows);
  assert.deepEqual(inventory.videos.map(row=>row.id),['a']);
  assert.deepEqual(inventory.videos[0],{id:'a',dealer:'linnea',sha256:'a'.repeat(64),bytes:1,available:true,integrity:'verified',eventId:'idle.ready',playbackType:'once',fileName:'x',classification:rows[0].classification});
});
