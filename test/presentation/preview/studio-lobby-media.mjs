import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createStudioLobbyMedia, STUDIO_LOBBY_MEDIA_PATH} from '../../../services/game/studio/studio-lobby-media.mjs';
import {addDealer, createEmptyProject} from '../../../packages/presentation/contracts/studio-model.mjs';

// Lobbymedia (capability v47): the engine derives the lobby still and loop from the dealer's base loop only, answers
// with the files and writes nothing. Synthetic records; a fake deriver stands in for ffmpeg.
const origin='https://studio.example.invalid',scope={environment:'fixture',workspaceId:'croupier'};
const baseId='20000000-0000-4000-8000-000000000001',clipId='20000000-0000-4000-8000-000000000002';
const key={mode:'green-screen',threshold:.23,softness:.15,despill:0};
const still=Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3,4]),loop=Buffer.from([0,0,0,0x18,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d]);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function fixture(t,options={}) {
  const project=addDealer(createEmptyProject(),'linnea','Linnea');project.revision='lobby-fixture.1';
  const row=(id,hash,classification,extra={})=>({id,sha256:hash.repeat(64),size:128,contentType:'video/mp4',revision:'media.'+id.slice(-1),
    pathname:`croupier/media/dealers/linnea/review/uploads/${id}/${hash.repeat(64)}.mp4`,classification,...extra});
  const base=row(baseId,'a',{dealerId:'linnea',eventId:'idle.ready',kind:'idle',role:'standard',situation:'',label:'Grundloop',notes:'',playback:'once',compositing:key});
  const clip=row(clipId,'b',{dealerId:'linnea',eventId:'deal.player.left',kind:'action',role:'standard',situation:'box0',label:'pos1',notes:'',playback:'once',compositing:key,startPose:'REDO',endPose:'REDO'});
  project.lines.find(line=>line.dealerId==='linnea'&&line.eventId==='idle.ready').variants[0].videoGenerationId=baseId;
  const snapshot={scope,projectDocument:{kind:'project',revision:project.revision,value:project},administrationDocument:{kind:'administration',revision:'admin.1',value:{}},mediaRows:[base,clip]};
  const state={actor:'admin-one',role:'admin',derived:[]};
  const deriver={derive:async input=>{state.derived.push({id:input.record.id,sha256:input.record.sha256});if(options.deriveError)throw options.deriveError;
    return {still:{bytes:still,contentType:'image/jpeg',width:720,height:720},loop:{bytes:loop,contentType:'video/mp4',width:540,height:540,video:{fps:24,frames:96,durationMs:4000,hasAudio:false}},
      crop:{x:205,y:118,size:670},measure:{ok:true,crown:212,neckX:540},warnings:[]};}};
  const api=createStudioLobbyMedia({scope,origin,deriver,repository:{scope,readPresentationSnapshot:async()=>snapshot},
    authorize:async()=>{if(state.role==='denied')throw Object.assign(Error('denied'),{code:'studio_login_required',statusCode:401});return {user:state.actor,role:state.role,scope};}});
  const request=(body,{method='POST',path=STUDIO_LOBBY_MEDIA_PATH,headers={}}={})=>new Request(origin+path,{method,headers:{cookie:'lab_session=fixture',origin,'content-type':'application/json',...headers},...(body===undefined||method==='GET'?{}:{body:JSON.stringify(body)})});
  const call=async(body,extra)=>{const response=await api.handle(request(body,extra));return {response,body:await response.json()};};
  return {api,state,snapshot,project,base,clip,request,call};
}
const bodyFor=row=>({id:row.id,sha256:row.sha256,expectedRevision:row.revision});

test('the engine derives the lobby still and loop from the exact current base loop and answers with the files, writing nothing',async t=>{
  const f=fixture(t);
  const {response,body}=await f.call(bodyFor(f.base));
  assert.equal(response.status,200,JSON.stringify(body));
  assert.deepEqual(body.media,{id:baseId,sha256:f.base.sha256,revision:f.base.revision,dealerId:'linnea'});
  assert.deepEqual(body.source,{id:baseId,sha256:f.base.sha256});
  assert.deepEqual(body.still,{contentType:'image/jpeg',width:720,height:720,size:still.length,sha256:sha(still),data:still.toString('base64')});
  assert.deepEqual(body.loop,{contentType:'video/mp4',width:540,height:540,video:{fps:24,frames:96,durationMs:4000,hasAudio:false},size:loop.length,sha256:sha(loop),data:loop.toString('base64')});
  assert.deepEqual(body.crop,{x:205,y:118,size:670});assert.deepEqual(body.warnings,[]);
  assert.deepEqual(f.state.derived,[{id:baseId,sha256:f.base.sha256}]);
  assert.equal(f.snapshot.projectDocument.value.dealers[0].lobby,undefined,'the route persists nothing');
  assert.equal(response.headers.get('cache-control'),'private, no-store');
});

test('only the dealer\'s saved base loop is a source; stale identity, archived media and other clips are refused with their own codes',async t=>{
  const f=fixture(t);
  for(const [body,status,code] of [
    [bodyFor(f.clip),422,'studio_lobby_media_not_base'],
    [{...bodyFor(f.base),expectedRevision:'media.old'},409,'studio_lobby_media_conflict'],
    [{...bodyFor(f.base),sha256:'d'.repeat(64)},409,'studio_lobby_media_conflict'],
    [bodyFor({...f.base,id:'20000000-0000-4000-8000-00000000000f'}),404,'studio_lobby_media_media_missing'],
    [{id:baseId},400,'studio_lobby_media_invalid_request'],
    [{...bodyFor(f.base),extra:1},400,'studio_lobby_media_invalid_request'],
  ]){const result=await f.call(body);assert.equal(result.response.status,status,JSON.stringify(body));assert.equal(result.body.error,code);}
  assert.equal(f.state.derived.length,0,'nothing was derived');
  const archived=fixture(t);archived.snapshot.mediaRows[0].classification.archived=true;
  assert.equal((await archived.call(bodyFor(archived.base))).body.error,'studio_lobby_media_media_archived');
  const webm=fixture(t);webm.snapshot.mediaRows[0].contentType='video/webm';
  assert.equal((await webm.call(bodyFor(webm.base))).body.error,'studio_lobby_media_unsupported');
  const unbound=fixture(t);unbound.project.lines.find(line=>line.eventId==='idle.ready').variants[0].videoGenerationId=null;
  assert.equal((await unbound.call(bodyFor(unbound.base))).body.error,'studio_lobby_media_not_base','an uploaded but unbound idle is not the lobby\'s source');
});

test('only a same-origin Studio administrator POST reaches the deriver; deriver failures keep their code and bounded detail',async t=>{
  const f=fixture(t);
  assert.equal((await f.call(bodyFor(f.base),{method:'GET'})).response.status,405);
  assert.equal((await f.call(bodyFor(f.base),{headers:{origin:'https://evil.invalid'}})).body.error,'studio_lobby_media_origin_rejected');
  assert.equal((await f.call(bodyFor(f.base),{headers:{'sec-fetch-site':'cross-site'}})).response.status,403);
  assert.equal(await f.api.handle(f.request(bodyFor(f.base),{path:'/api/studio-lobby-media/extra'})),null,'other paths belong to other routes');
  f.state.role='partner';assert.equal((await f.call(bodyFor(f.base))).body.error,'studio_lobby_media_forbidden');
  f.state.role='denied';assert.equal((await f.call(bodyFor(f.base))).response.status,401);
  f.state.role='admin';
  // Invalid UTF-8 is a bad request, not an unavailable engine.
  const garbled=await f.api.handle(new Request(origin+STUDIO_LOBBY_MEDIA_PATH,{method:'POST',headers:{cookie:'lab_session=fixture',origin,'content-type':'application/json'},body:new Uint8Array([0x7b,0xff,0x7d])}));
  assert.equal(garbled.status,400);assert.equal((await garbled.json()).error,'studio_lobby_media_invalid_json');
  assert.equal(f.state.derived.length,0);
  const failing=fixture(t,{deriveError:Object.assign(Error('lobby_media_decode_failed'),{code:'lobby_media_decode_failed',statusCode:422,detail:'x'.repeat(900)})});
  const failed=await failing.call(bodyFor(failing.base));
  assert.equal(failed.response.status,422);assert.equal(failed.body.error,'lobby_media_decode_failed');assert.equal(failed.body.detail.length,400);
  const unknown=fixture(t,{deriveError:Error('boom')});
  const broken=await unknown.call(bodyFor(unknown.base));
  assert.equal(broken.response.status,503);assert.equal(broken.body.error,'studio_lobby_media_unavailable');
  assert.throws(()=>createStudioLobbyMedia({scope,origin:'http://evil.invalid',deriver:{derive(){}},repository:{scope,readPresentationSnapshot(){}},authorize(){}}),/origin/);
});
