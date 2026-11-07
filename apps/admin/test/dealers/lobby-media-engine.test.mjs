// Lobbymedia without a browser: Studio's server asks the engine for the derived files with the administrator's own
// session over the private ingress, and passes the engine's refusals on unchanged. The engine is a stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngineLobbyMediaDeriver,LobbyMediaEngineError,LOBBY_MEDIA_ENGINE_LIMITS} from '../../lib/dealers/lobby-media-engine.mjs';

const env={CROUPIER_PUBLIC_ORIGIN:'https://public.example.invalid',CROUPIER_BACKEND_ORIGIN:'https://engine.example.invalid',
  CROUPIER_VERCEL_INGRESS_SECRET:'fixture-ingress-value-not-real-0123456789'};
const id='80000000-0000-4000-8000-000000000001',sha256='a'.repeat(64);
const answer=(extra={})=>({media:{id,sha256,revision:'media-1',dealerId:'kevin-v3'},source:{id,sha256},
  still:{data:'AAAA',contentType:'image/jpeg',width:720,height:720},loop:{data:'BBBB',contentType:'video/mp4',width:540,height:540,hasAudio:false},
  crop:{x:0,y:0,size:540},measure:{ok:true},warnings:['lobby_media_crop_fallback'],...extra});
const ask=(deriver,extra={})=>deriver.derive({id,sha256,expectedRevision:'media-1',cookie:'bo_jwt=fixture',...extra});
const refusedWith=(code,status)=>error=>error instanceof LobbyMediaEngineError&&error.code===code&&error.status===status;

test('the engine is asked with the base loop, the session and the ingress headers, and its files come back as they are',async()=>{
  const calls=[];
  const deriver=createEngineLobbyMediaDeriver({env,fetchImpl:async(url,init)=>{calls.push({url,init});return Response.json(answer());}});
  assert.equal(deriver.configured,true);
  const files=await ask(deriver);
  assert.deepEqual(files,{media:answer().media,source:{id,sha256},still:answer().still,loop:answer().loop,warnings:['lobby_media_crop_fallback']});
  assert.equal(calls.length,1);
  const [{url,init}]=calls;
  assert.equal(url,'https://engine.example.invalid/api/studio-lobby-media');
  assert.equal(init.method,'POST');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');
  assert.deepEqual(JSON.parse(init.body),{id,sha256,expectedRevision:'media-1'});
  assert.equal(init.headers.cookie,'bo_jwt=fixture');assert.equal(init.headers.origin,'https://public.example.invalid');
  assert.equal(init.headers['sec-fetch-site'],'same-origin');assert.equal(init.headers['x-croupier-vercel-secret'],env.CROUPIER_VERCEL_INGRESS_SECRET);
  assert.equal(init.headers['x-forwarded-host'],'public.example.invalid');
  // Without a loop the still alone comes back.
  const still=createEngineLobbyMediaDeriver({env,fetchImpl:async()=>Response.json(answer({loop:null}))});
  assert.equal((await ask(still)).loop,null);
});

test('without the engine transport or a session nothing is asked',async()=>{
  const unconfigured=createEngineLobbyMediaDeriver({env:{},fetchImpl:()=>assert.fail('not asked')});
  assert.equal(unconfigured.configured,false);
  await assert.rejects(ask(unconfigured),refusedWith('lobby_media_unavailable',503));
  const local=createEngineLobbyMediaDeriver({env:{...env,CROUPIER_BACKEND_ORIGIN:'http://localhost:4100'},fetchImpl:()=>assert.fail('not asked')});
  assert.equal(local.configured,false,'only an exact HTTPS engine origin');
  const deriver=createEngineLobbyMediaDeriver({env,fetchImpl:()=>assert.fail('not asked')});
  for(const cookie of [undefined,'','bo_jwt=x\r\nx-evil: 1','c'.repeat(LOBBY_MEDIA_ENGINE_LIMITS.cookieBytes+1)])
    await assert.rejects(ask(deriver,{cookie}),refusedWith('lobby_media_session_required',401));
});

test("the engine's refusals pass through with their code; anything else is unavailable",async()=>{
  const with_=(status,body)=>createEngineLobbyMediaDeriver({env,fetchImpl:async()=>Response.json(body,{status})});
  await assert.rejects(ask(with_(422,{error:'studio_lobby_media_not_base'})),refusedWith('studio_lobby_media_not_base',422));
  await assert.rejects(ask(with_(503,{error:'lobby_media_busy'})),refusedWith('lobby_media_busy',503));
  await assert.rejects(ask(with_(422,{error:'lobby_media_not_applicable',detail:'exit 1: ffmpeg said something'})),refusedWith('lobby_media_not_applicable',422));
  await assert.rejects(ask(with_(409,{error:'studio_lobby_media_conflict'})),refusedWith('studio_lobby_media_conflict',409));
  await assert.rejects(ask(with_(500,{error:'Something <b>else</b>'})),refusedWith('studio_lobby_media_unavailable',503));
  const offline=createEngineLobbyMediaDeriver({env,fetchImpl:async()=>{throw new TypeError('fetch failed');}});
  await assert.rejects(ask(offline),refusedWith('studio_lobby_media_unavailable',503));
  const cancelled=new AbortController();cancelled.abort();
  const aborting=createEngineLobbyMediaDeriver({env,fetchImpl:async(_url,init)=>{init.signal.throwIfAborted();return Response.json(answer());}});
  await assert.rejects(ask(aborting,{signal:cancelled.signal}),refusedWith('lobby_media_cancelled',408));
});

test('an answer that is not the files is refused',async()=>{
  for(const body of [answer({still:{data:'AAAA',contentType:'image/gif'}}),answer({loop:{data:'BBBB',contentType:'video/quicktime'}}),answer({still:{contentType:'image/jpeg'}}),
    answer({media:null}),[answer()],'text'])
    await assert.rejects(ask(createEngineLobbyMediaDeriver({env,fetchImpl:async()=>Response.json(body)})),refusedWith('lobby_media_derivation_invalid',503));
  const huge=createEngineLobbyMediaDeriver({env,fetchImpl:async()=>new Response(JSON.stringify(answer({still:{data:'A'.repeat(LOBBY_MEDIA_ENGINE_LIMITS.responseBytes),contentType:'image/jpeg'}})))});
  await assert.rejects(ask(huge),refusedWith('lobby_media_derivation_invalid',503));
});
