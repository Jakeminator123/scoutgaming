import test from 'node:test';
import assert from 'node:assert/strict';
import {addDealer,createEmptyProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {LOBBY_MEDIA_DERIVE_URL,LOBBY_MEDIA_SAVE_URL,LobbyMediaError,createLobbyMedia,dealerLobbyBase,describeLobbyMedia,lobbyMediaErrorMessage} from './lobby-media.mjs';

// Lobbymedia from the clip map: the saved base loop is the only source; the engine derives, Admin stores with CAS.
const baseId='70000000-0000-4000-8000-000000000001',stillId='70000000-0000-4000-8000-000000000002',loopId='70000000-0000-4000-8000-000000000003';
const sha='a'.repeat(64);
function fixture({lobby=null,bound=true}={}) {
  const project=addDealer(createEmptyProject(),'kevin-v3','Kevin V3');project.revision='project-7';
  if(bound)project.lines.find(line=>line.dealerId==='kevin-v3'&&line.eventId==='idle.ready').variants[0].videoGenerationId=baseId;
  if(lobby)project.dealers.find(row=>row.id==='kevin-v3').lobby=lobby;
  const classification={dealerId:'kevin-v3',eventId:'idle.ready',kind:'idle',role:'standard',situation:'',label:'Grundloop',notes:'',playback:'once',compositing:{mode:'green-screen',threshold:.23,softness:.15,despill:0}};
  const video={id:baseId,dealer:'kevin-v3',sha256:sha,bytes:4096,revision:'media-3',available:true,integrity:'verified',contentType:'video/mp4',fileName:'kevin-idle.mp4',classification};
  return {project,inventory:{videos:[video],families:[]},video};
}
const lobbyFor=sourceSha=>({still:stillId,loop:loopId,source:{id:baseId,sha256:sourceSha}});

test('the description follows the saved base loop: unavailable, missing, current or stale, with the card\'s words',()=>{
  const none=fixture({bound:false});
  assert.equal(dealerLobbyBase(none.project,none.inventory,'kevin-v3'),null);
  assert.deepEqual((({status,canCreate})=>({status,canCreate}))(describeLobbyMedia(none.project,none.inventory,'kevin-v3')),{status:'unavailable',canCreate:false});
  const missing=fixture();
  assert.equal(dealerLobbyBase(missing.project,missing.inventory,'kevin-v3').id,baseId);
  const described=describeLobbyMedia(missing.project,missing.inventory,'kevin-v3');
  assert.equal(described.status,'missing');assert.equal(described.canCreate,true);assert.match(described.summary,/dealerns namn/);assert.equal(described.action,'Skapa lobbymedia ur grundloopen');
  const current=fixture({lobby:lobbyFor(sha)});
  assert.equal(describeLobbyMedia(current.project,current.inventory,'kevin-v3').status,'current');assert.equal(describeLobbyMedia(current.project,current.inventory,'kevin-v3').action,'Skapa om lobbymedia');
  const stale=fixture({lobby:lobbyFor('b'.repeat(64))});
  assert.equal(describeLobbyMedia(stale.project,stale.inventory,'kevin-v3').status,'stale');assert.match(describeLobbyMedia(stale.project,stale.inventory,'kevin-v3').summary,/bytts/);
  // A registry row without a revision or hash is not a source the engine can be asked about.
  const unversioned=fixture();delete unversioned.inventory.videos[0].revision;
  assert.equal(dealerLobbyBase(unversioned.project,unversioned.inventory,'kevin-v3'),null);
});

test('createLobbyMedia asks the engine for the saved base loop, hands the files to Admin with CAS and returns the saved project',async()=>{
  const f=fixture(),calls=[];
  const still={data:Buffer.from('still').toString('base64'),contentType:'image/jpeg',width:720,height:720,size:5,sha256:'1'.repeat(64)};
  const loop={data:Buffer.from('loop').toString('base64'),contentType:'video/mp4',width:540,height:540,size:4,sha256:'2'.repeat(64),video:{fps:24,frames:96,durationMs:4000,hasAudio:false}};
  const saved={...f.project,revision:'project-8'};
  const fetchImpl=async(url,init)=>{calls.push({url,body:JSON.parse(init.body),credentials:init.credentials});
    if(url===LOBBY_MEDIA_DERIVE_URL)return Response.json({media:{id:baseId,sha256:sha,revision:'media-3',dealerId:'kevin-v3'},source:{id:baseId,sha256:sha},still,loop,crop:{x:0,y:0,size:670},warnings:['lobby_media_crop_fallback']});
    if(url===LOBBY_MEDIA_SAVE_URL)return Response.json({ok:true,lobby:lobbyFor(sha),still:{id:stillId},loop:{id:loopId},project:saved});
    throw Error('unexpected '+url);};
  const result=await createLobbyMedia(f.project,f.video,{fetchImpl});
  assert.deepEqual(calls[0],{url:LOBBY_MEDIA_DERIVE_URL,body:{id:baseId,sha256:sha,expectedRevision:'media-3'},credentials:'same-origin'});
  assert.deepEqual(calls[1].body,{dealerId:'kevin-v3',expectedRevision:'project-7',source:{id:baseId,sha256:sha},still:{data:still.data,contentType:'image/jpeg'},loop:{data:loop.data,contentType:'video/mp4'}},'only the bytes and their types travel on; facts are read back from the stored bytes');
  assert.deepEqual(result,{project:saved,lobby:lobbyFor(sha),warnings:['lobby_media_crop_fallback']});
  // Without a loop the save still carries an explicit null.
  const noLoop=async(url)=>url===LOBBY_MEDIA_DERIVE_URL?Response.json({media:{id:baseId,sha256:sha},source:{id:baseId,sha256:sha},still,loop:null}):Response.json({ok:true,lobby:{...lobbyFor(sha),loop:null},project:saved});
  assert.equal((await createLobbyMedia(f.project,f.video,{fetchImpl:noLoop})).lobby.loop,null);
});

test('engine and Admin refusals become plain messages; files for other bytes are never saved',async()=>{
  const f=fixture();
  const refused=async()=>new Response(JSON.stringify({error:'studio_lobby_media_not_base'}),{status:422,headers:{'content-type':'application/json'}});
  await assert.rejects(createLobbyMedia(f.project,f.video,{fetchImpl:refused}),error=>error instanceof LobbyMediaError&&error.status===422&&error.code==='studio_lobby_media_not_base'&&/kopplade grundloop/.test(error.message));
  const foreign=async()=>Response.json({media:{id:baseId,sha256:'f'.repeat(64)},source:{id:baseId,sha256:'f'.repeat(64)},still:{data:'AA==',contentType:'image/jpeg'},loop:null});
  await assert.rejects(createLobbyMedia(f.project,f.video,{fetchImpl:foreign}),/kunde verifieras/);
  let saves=0;
  const stale=async(url)=>{if(url===LOBBY_MEDIA_DERIVE_URL)return Response.json({media:{id:baseId,sha256:sha},source:{id:baseId,sha256:sha},still:{data:'AA==',contentType:'image/jpeg'},loop:null});saves++;return new Response(JSON.stringify({error:'lobby_media_stale',code:'lobby_media_stale'}),{status:409,headers:{'content-type':'application/json'}});};
  await assert.rejects(createLobbyMedia(f.project,f.video,{fetchImpl:stale}),error=>error.status===409&&/sparats om/.test(error.message));
  assert.equal(saves,1);
  const offline=async()=>{throw TypeError('network');};
  await assert.rejects(createLobbyMedia(f.project,f.video,{fetchImpl:offline}),/kunde inte skapas/);
  await assert.rejects(createLobbyMedia(f.project,null,{fetchImpl:offline}),/Ingen grundloop/);
  assert.match(lobbyMediaErrorMessage(401),/Logga in/);assert.match(lobbyMediaErrorMessage(0,'lobby_media_decoder_unavailable'),/ffmpeg/);assert.match(lobbyMediaErrorMessage(500),/\(500\)/);
});
