// Lobbymedia: the staff route that stores a dealer's derived lobby still and loop as `portrait` materials and binds
// them on the dealer, and the automatic path that asks the engine itself when a dealer has a base loop and no
// lobbymedia. Documents, Blob, inspection and the engine are stand-ins; the validation, ordering and cleanup are real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {addDealer,createEmptyProject,validateProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {validatePrivateMedia} from '../../../../packages/studio-registry/server/private-media-contract.mjs';
import {createDealerLobbyMediaApi,lobbyMediaLabels,validateLobbyMediaRequest,withLobbyMedia,LOBBY_MEDIA_LIMITS,lobbyMediaAutoCandidates,lobbyMediaBaseChanges,
  lobbyMediaClassifiedDealer,lobbyMediaAutoScheduler,validateLobbyMediaAutoRequest,LOBBY_MEDIA_AUTO_TIMING} from '../../lib/dealers/dealer-lobby-media-api.mjs';
import {LobbyMediaEngineError} from '../../lib/dealers/lobby-media-engine.mjs';
import {layerAssetPath} from '../../../../packages/presentation/contracts/layer-asset-contract.mjs';

const origin='https://studio.example.invalid',scope={environment:'lobby-media-test',workspaceId:'isolated'};
const config={scope,apiBase:'/admin-app/api/admin',authBase:'/admin-app/api/auth',allowedOrigins:['https://public.example.invalid',origin],publicHosts:['public.example.invalid','studio.example.invalid']};
const url=origin+'/admin-app/api/dealers/lobby-media',sourceId='80000000-0000-4000-8000-000000000001',sourceSha='a'.repeat(64);
const env={BLOB_READ_WRITE_TOKEN:'vercel_blob_rw_fixture_not_real'};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const stillBytes=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(40,1)]),loopBytes=Buffer.concat([Buffer.from([0,0,0,0x18]),Buffer.from('ftypisom'),Buffer.alloc(40,2)]);
const part=(bytes,contentType)=>({data:bytes.toString('base64'),contentType});
function fixture({audio=false,lobby=null,lifecycle=true,deriver,sleep,log}={}) {
  const project=addDealer(createEmptyProject(),'kevin-v3','Kevin V3');
  project.lines.find(line=>line.dealerId==='kevin-v3'&&line.eventId==='idle.ready').variants[0].videoGenerationId=sourceId;
  if(lobby){project.layerAssets=lobby.assets;project.dealers[0].lobby=lobby.binding;}
  validateProject(project);
  const record={id:sourceId,sha256:sourceSha,size:4096,contentType:'video/mp4',revision:'media-1',classification:{dealerId:'kevin-v3',eventId:'idle.ready',kind:'idle',role:'standard',situation:'',label:'Grundloop',notes:'',playback:'once',compositing:{mode:'green-screen',threshold:.23,softness:.15,despill:0}}};
  const docs={project:{kind:'project',revision:'project-1',value:project}},events=[],puts=[],deletes=[],gates=[],inspected=[];let revisions=1,ids=0;
  const save=(kind,value,expectedRevision)=>{assert.equal(expectedRevision,docs.project.revision);docs.project={kind:'project',revision:'project-'+(++revisions),value:validateProject(structuredClone(value))};events.push(kind);return structuredClone(docs.project);};
  const repository={
    async readDocument(kind){return structuredClone(docs[kind]??null);},
    async saveDocument(kind,{value,expectedRevision}){return save('saveDocument',value,expectedRevision);},
    ...(lifecycle?{async saveDealerLifecycle(value,{expectedRevision}){return save('saveDealerLifecycle',value,expectedRevision);}}:{}),
    transaction:work=>work(),
    async getMedia(id){return id===record.id?structuredClone(record):null;},
    async withMutationContext(work,descriptor){gates.push(structuredClone(descriptor));events.push('gate');return work();},
  };
  const privateMedia={
    async put(pathname,bytes,options){assert.equal(sha(bytes),options.sha256);puts.push(pathname);events.push('put');return validatePrivateMedia({provider:'vercel-blob',pathname,sha256:options.sha256,size:options.size,contentType:options.contentType});},
    async delete(storage){deletes.push(storage.pathname);},
  };
  // Like withVerifiedPrivateMediaFile, inspection accepts only a complete private-media record (provider included).
  const inspectMedia=async(draft,options)=>{validatePrivateMedia(draft);inspected.push(structuredClone(draft));events.push('inspect');assert.equal(options.env.BLOB_READ_WRITE_TOKEN,env.BLOB_READ_WRITE_TOKEN);
    return draft.contentType.startsWith('video/')?{contentType:draft.contentType,width:540,height:540,video:{fps:24,frames:96,durationMs:4000,hasAudio:audio}}:{contentType:draft.contentType,width:720,height:720};};
  const api=(role='admin')=>createDealerLobbyMediaApi({authorize:async()=>({user:'Personal',role,scope}),config,repository,mutationTransaction:work=>work(),env,privateMedia,inspectMedia,
    newId:()=>`80000000-0000-4000-8000-${String(++ids+100).padStart(12,'0')}`,now:()=>'2026-11-04T12:00:00.000Z',deriver,sleep,log});
  const body=(extra={})=>({dealerId:'kevin-v3',expectedRevision:docs.project.revision,source:{id:sourceId,sha256:sourceSha},still:part(stillBytes,'image/jpeg'),loop:part(loopBytes,'video/mp4'),...extra});
  const post=(value,headers={},method='POST',target=url)=>new Request(target,{method,headers:{'content-type':'application/json',origin,'sec-fetch-site':'same-origin',cookie:'bo_jwt=fixture',...headers},...(method==='POST'?{body:JSON.stringify(value)}:{})});
  return {api,body,post,docs,events,puts,deletes,gates,inspected,record,save};
}
// The engine's answer for the fixture's base loop (lobby-media-engine.mjs passes the engine's own fields on).
const derived=(extra={})=>({media:{id:sourceId,sha256:sourceSha,revision:'media-1',dealerId:'kevin-v3'},source:{id:sourceId,sha256:sourceSha},
  still:{...part(stillBytes,'image/jpeg'),width:720,height:720},loop:{...part(loopBytes,'video/mp4'),width:540,height:540},warnings:[],...extra});
function engine(answer=()=>derived()) {
  const calls=[];
  return {calls,deriver:{configured:true,async derive(request){const {signal:_signal,...facts}=request;calls.push(structuredClone(facts));return answer(request,calls.length);}}};
}

test('the route verifies the derived files, stores them as portrait materials after the v47 gate and binds the dealer with CAS',async()=>{
  const f=fixture();
  const response=await f.api().handle(f.post(f.body()));
  const result=await response.json();
  assert.equal(response.status,200,JSON.stringify(result));
  assert.equal(result.ok,true);assert.deepEqual(result.lobby,{still:result.still.id,loop:result.loop.id,source:{id:sourceId,sha256:sourceSha}});
  assert.equal(result.still.label,'Kevin V3 · lobbybild v1');assert.equal(result.loop.label,'Kevin V3 · lobbyloop v1');
  const saved=f.docs.project.value;
  assert.deepEqual(saved.dealers[0].lobby,result.lobby);
  assert.deepEqual(saved.layerAssets.map(row=>[row.role,row.contentType,row.width,row.height,row.video?.hasAudio]),[['portrait','image/jpeg',720,720,undefined],['portrait','video/mp4',540,540,false]]);
  assert.deepEqual(f.puts,saved.layerAssets.map(row=>row.pathname));assert.ok(f.puts.every(path=>path.startsWith('croupier/media/portraits/')));
  assert.deepEqual(f.events,['gate','put','inspect','put','inspect','saveDocument'],'the game server reads the role before any byte is stored; facts come from the stored bytes');
  assert.deepEqual(f.gates[0],{kind:'project',value:{layerAssets:[{schemaVersion:1,role:'portrait'}],dealers:[{id:'kevin-v3',lobby:null}]}});
  assert.deepEqual(result.project,saved);assert.deepEqual(f.deletes,[]);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  // Renewed lobbymedia: the earlier pair moves to the archive through the lifecycle save and the labels count on.
  const again=await f.api().handle(f.post(f.body()));
  const next=await again.json();assert.equal(again.status,200,JSON.stringify(next));
  assert.equal(next.still.label,'Kevin V3 · lobbybild v2');
  assert.deepEqual(f.docs.project.value.layerAssets.map(row=>row.id),[next.still.id,next.loop.id]);
  assert.deepEqual(f.docs.project.value.layerAssetTrash.map(row=>[row.asset.id,row.archivedAt]),[[result.still.id,'2026-11-04T12:00:00.000Z'],[result.loop.id,'2026-11-04T12:00:00.000Z']]);
  assert.equal(f.events.at(-1),'saveDealerLifecycle');
});

test('inspection reads the stored private-media record itself, so a still and a loop are both bound on the dealer',async()=>{
  // Before the fix the route inspected {pathname,sha256,size,contentType} without provider: the real reader refused it
  // (422 without a code, shown as studio_native_unavailable) and no lobbymedia could be saved.
  const f=fixture();
  const response=await f.api().handle(f.post(f.body()));
  const result=await response.json();
  assert.equal(response.status,200,JSON.stringify(result));
  assert.deepEqual(f.inspected.map(row=>[row.provider,row.pathname]),f.puts.map(pathname=>['vercel-blob',pathname]));
  const lobby=f.docs.project.value.dealers[0].lobby,assets=f.docs.project.value.layerAssets;
  assert.deepEqual(lobby,{still:result.still.id,loop:result.loop.id,source:{id:sourceId,sha256:sourceSha}});
  assert.deepEqual(assets.map(row=>[row.id,row.contentType]),[[lobby.still,'image/jpeg'],[lobby.loop,'video/mp4']]);
  assert.deepEqual(f.deletes,[]);
});

test('without a loop the still alone is bound; without the lifecycle save the earlier pair stays in the library',async()=>{
  const f=fixture({lifecycle:false});
  const first=await (await f.api().handle(f.post(f.body({loop:null})))).json();
  assert.equal(first.loop,null);assert.equal(f.docs.project.value.dealers[0].lobby.loop,null);assert.equal(f.docs.project.value.layerAssets.length,1);
  const second=await (await f.api().handle(f.post(f.body({loop:null})))).json();
  assert.equal(second.ok,true);assert.equal(f.docs.project.value.layerAssets.length,2,'kept, not archived');assert.equal(f.docs.project.value.layerAssetTrash,undefined);
  assert.equal(f.events.filter(event=>event==='saveDocument').length,2);
});

test('a stale revision, an unknown dealer, a source that is not the saved base loop, sound in the loop and unreadable files are refused and leave no bytes behind',async()=>{
  const f=fixture();
  for(const [body,status,code] of [
    [f.body({expectedRevision:'project-0'}),409,'lobby_media_stale'],
    [f.body({dealerId:'nora'}),404,'lobby_media_dealer_missing'],
    [f.body({source:{id:sourceId,sha256:'b'.repeat(64)}}),422,'lobby_media_source_invalid'],
    [f.body({source:{id:'80000000-0000-4000-8000-000000000099',sha256:sourceSha}}),422,'lobby_media_source_invalid'],
    [f.body({still:part(Buffer.alloc(40,7),'image/jpeg')}),400,'lobby_media_invalid_request'],
    [f.body({still:part(stillBytes,'image/gif')}),400,'lobby_media_invalid_request'],
    [f.body({loop:part(stillBytes,'video/mp4')}),400,'lobby_media_invalid_request'],
    [f.body({extra:1}),400,'lobby_media_invalid_request'],
    [f.body({still:part(Buffer.concat([stillBytes,Buffer.alloc(LOBBY_MEDIA_LIMITS.still,3)]),'image/jpeg')}),400,'lobby_media_invalid_request'],
  ]){const response=await f.api().handle(f.post(body));const result=await response.json();assert.equal(response.status,status,JSON.stringify(result));assert.equal(result.code,code);}
  assert.deepEqual(f.puts,[]);assert.equal(f.docs.project.revision,'project-1');
  // The unbound idle is not the lobby's source even when the record exists.
  const unbound=fixture();unbound.docs.project.value.lines.find(line=>line.eventId==='idle.ready').variants[0].videoGenerationId=null;
  assert.equal((await (await unbound.api().handle(unbound.post(unbound.body()))).json()).code,'lobby_media_source_invalid');
  // A loop with sound is stored, inspected and removed again; nothing is bound.
  const loud=fixture({audio:true});
  const response=await loud.api().handle(loud.post(loud.body()));
  assert.equal(response.status,422);assert.equal((await response.json()).code,'lobby_media_loop_audio');
  assert.equal(loud.puts.length,2);assert.deepEqual(loud.deletes,loud.puts);assert.equal(loud.docs.project.value.dealers[0].lobby,undefined);
});

test('only a same-origin staff POST with cloud media configured reaches the store',async()=>{
  const f=fixture();
  assert.equal((await f.api().handle(f.post(f.body(),{},'GET'))).status,405);
  assert.equal((await f.api().handle(f.post(f.body(),{origin:'https://evil.invalid'}))).status,403);
  assert.equal((await f.api().handle(f.post(f.body(),{'sec-fetch-site':'cross-site'}))).status,403);
  assert.equal((await f.api('partner').handle(f.post(f.body()))).status,403);
  const unconfigured=createDealerLobbyMediaApi({authorize:async()=>({user:'Personal',role:'admin',scope}),config,repository:{readDocument(){},saveDocument(){},getMedia(){}},mutationTransaction:work=>work(),env:{}});
  const response=await unconfigured.handle(f.post(f.body()));assert.equal(response.status,503);assert.equal((await response.json()).code,'lobby_media_unavailable');
  assert.deepEqual(f.puts,[]);
});

test('request validation, labels and the project rewrite are exact',()=>{
  const valid=validateLobbyMediaRequest({dealerId:'kevin-v3',expectedRevision:'r1',source:{id:sourceId,sha256:sourceSha},still:part(stillBytes,'image/jpeg'),loop:null});
  assert.equal(valid.loop,null);assert.deepEqual(valid.still.bytes,stillBytes);
  assert.throws(()=>validateLobbyMediaRequest({dealerId:'Kevin',expectedRevision:'r1',source:{id:sourceId,sha256:sourceSha},still:part(stillBytes,'image/jpeg'),loop:null}),/lobby_media_invalid_request/);
  const project=addDealer(createEmptyProject(),'kevin-v3','Kevin V3'),dealer=project.dealers[0];
  assert.deepEqual(lobbyMediaLabels(dealer,project),{still:'Kevin V3 · lobbybild v1',loop:'Kevin V3 · lobbyloop v1'});
  const old=[{schemaVersion:1,id:'80000000-0000-4000-8000-000000000011',role:'portrait',label:'Kevin V3 · lobbybild v3',sha256:'1'.repeat(64),size:64,contentType:'image/jpeg',width:720,height:720,pathname:'x'}];
  assert.equal(lobbyMediaLabels(dealer,{...project,layerAssetTrash:[{asset:old[0],archivedAt:'2026-11-04T00:00:00.000Z'}]}).still,'Kevin V3 · lobbybild v4','archived pictures count too');
  const long={label:'K'.repeat(100)};
  assert.ok(lobbyMediaLabels(long,project).still.length<=80);
  const records=[{...old[0],id:'80000000-0000-4000-8000-000000000012',label:'Kevin V3 · lobbybild v4'}],lobby={still:records[0].id,loop:null,source:{id:sourceId,sha256:sourceSha}};
  const bound={...project,layerAssets:old,dealers:[{...dealer,lobby:{still:old[0].id,loop:null,source:{id:sourceId,sha256:sourceSha}}}]};
  const next=withLobbyMedia(bound,'kevin-v3',{records,lobby},'2026-11-04T12:00:00.000Z');
  assert.deepEqual(next.dealers[0].lobby,lobby);assert.deepEqual(next.layerAssets,records);assert.deepEqual(next.layerAssetTrash,[{asset:old[0],archivedAt:'2026-11-04T12:00:00.000Z'}]);
  assert.deepEqual(withLobbyMedia(bound,'kevin-v3',{records,lobby},'2026-11-04T12:00:00.000Z',{archive:false}).layerAssets,[...old,...records]);
  assert.deepEqual(bound.layerAssets,old,'the input is not changed');
});

// Automatic lobbymedia (POST …/lobby-media/auto and runAfterSave): the server asks the engine itself and binds
// through the same path as the manual route, only while the dealer has none.
const autoUrl=origin+'/admin-app/api/dealers/lobby-media/auto';
const autoPost=(f,value,headers={})=>f.post(value,headers,'POST',autoUrl);
const portrait=(n,contentType='image/jpeg')=>{const draft={schemaVersion:1,id:`80000000-0000-4000-8000-0000000000${n}`,role:'portrait',label:`Kevin V3 · lobbybild v${n}`,sha256:String(n%10).repeat(64),size:64,contentType,width:720,height:720};return {...draft,pathname:layerAssetPath(draft)};};

test('a dealer with a base loop and no lobbymedia gets them from the engine without anyone binding them by hand',async()=>{
  const e=engine(),f=fixture({deriver:e.deriver});
  const dry=await f.api().handle(autoPost(f,{dealerId:'kevin-v3',dryRun:true}));
  assert.deepEqual(await dry.json(),{ok:true,dealerId:'kevin-v3',status:'missing',changed:false,source:{id:sourceId,sha256:sourceSha},lobby:null,dryRun:true});
  assert.equal(e.calls.length,0,'a dry run asks nothing');assert.deepEqual(f.puts,[]);
  const response=await f.api().handle(autoPost(f,{dealerId:'kevin-v3'}));
  const result=await response.json();
  assert.equal(response.status,200,JSON.stringify(result));
  assert.equal(result.status,'current');assert.equal(result.changed,true);
  assert.deepEqual(e.calls,[{id:sourceId,sha256:sourceSha,expectedRevision:'media-1',cookie:'bo_jwt=fixture'}],'the base loop and the administrator session go to the engine');
  assert.equal(result.still.label,'Kevin V3 · lobbybild v1');assert.equal(result.loop.label,'Kevin V3 · lobbyloop v1');
  const saved=f.docs.project.value;
  assert.deepEqual(saved.dealers[0].lobby,{still:result.still.id,loop:result.loop.id,source:{id:sourceId,sha256:sourceSha}});
  assert.equal(result.revision,f.docs.project.revision);assert.deepEqual(result.project,saved);
  assert.deepEqual(f.events,['gate','put','inspect','put','inspect','saveDocument'],'the same order as the manual route');
  // Idempotent: a second run reads where the dealer stands and does nothing.
  const again=await (await f.api().handle(autoPost(f,{dealerId:'kevin-v3'}))).json();
  assert.equal(again.status,'current');assert.equal(again.changed,false);assert.deepEqual(again.lobby,saved.dealers[0].lobby);
  assert.equal(e.calls.length,1);assert.equal(f.puts.length,2);assert.equal(f.docs.project.revision,result.revision);
});

test('a dealer that already has lobbymedia, current or stale, is left as it is',async()=>{
  for(const [sha,status] of [[sourceSha,'current'],['b'.repeat(64),'stale']]){
    const still=portrait(51),e=engine();
    const f=fixture({deriver:e.deriver,lobby:{assets:[still],binding:{still:still.id,loop:null,source:{id:sourceId,sha256:sha}}}});
    const before=structuredClone(f.docs.project);
    const result=await (await f.api().handle(autoPost(f,{dealerId:'kevin-v3'}))).json();
    assert.equal(result.status,status);assert.equal(result.changed,false);assert.deepEqual(result.lobby.still,still.id);
    assert.equal(e.calls.length,0);assert.deepEqual(f.puts,[]);assert.deepEqual(f.docs.project,before);
  }
});

test('a failed derivation or an unusable file binds nothing and leaves no bytes behind',async()=>{
  const cases=[
    [()=>{throw new LobbyMediaEngineError('lobby_media_not_applicable',422);},422,'lobby_media_not_applicable'],
    [()=>{throw new LobbyMediaEngineError('lobby_media_busy',503);},503,'lobby_media_busy'],
    [()=>derived({media:{id:'80000000-0000-4000-8000-000000000099',sha256:sourceSha}}),503,'lobby_media_derivation_invalid'],
    [()=>derived({source:{id:sourceId,sha256:'b'.repeat(64)}}),503,'lobby_media_derivation_invalid'],
    [()=>derived({still:null}),503,'lobby_media_derivation_invalid'],
    [()=>derived({still:part(Buffer.alloc(40,7),'image/jpeg')}),400,'lobby_media_invalid_request'],
    [()=>derived({still:part(Buffer.concat([stillBytes,Buffer.alloc(LOBBY_MEDIA_LIMITS.still,3)]),'image/jpeg')}),400,'lobby_media_invalid_request'],
  ];
  for(const [answer,status,code] of cases){
    const f=fixture({deriver:engine(answer).deriver});
    const response=await f.api().handle(autoPost(f,{dealerId:'kevin-v3'}));
    assert.equal(response.status,status,code);assert.equal((await response.json()).code,code);
    assert.deepEqual(f.puts,[]);assert.equal(f.docs.project.revision,'project-1');assert.equal(f.docs.project.value.dealers[0].lobby,undefined);
  }
  // Stored bytes that fail inspection (sound in the loop) are removed again; the dealer stays unbound.
  const loud=fixture({audio:true,deriver:engine().deriver});
  const response=await loud.api().handle(autoPost(loud,{dealerId:'kevin-v3'}));
  assert.equal(response.status,422);assert.equal((await response.json()).code,'lobby_media_loop_audio');
  assert.equal(loud.puts.length,2);assert.deepEqual(loud.deletes,loud.puts);assert.equal(loud.docs.project.value.dealers[0].lobby,undefined);
  assert.equal(loud.docs.project.revision,'project-1');
});

test('without a usable base loop nothing is asked; requests are exact and staff only',async()=>{
  const e=engine(),unbound=fixture({deriver:e.deriver});
  unbound.docs.project.value.lines.find(line=>line.eventId==='idle.ready').variants[0].videoGenerationId=null;
  assert.equal((await (await unbound.api().handle(autoPost(unbound,{dealerId:'kevin-v3'}))).json()).status,'unavailable');
  const archived=fixture({deriver:e.deriver});archived.record.classification.archived=true;
  assert.equal((await (await archived.api().handle(autoPost(archived,{dealerId:'kevin-v3'}))).json()).status,'unavailable');
  const webm=fixture({deriver:e.deriver});webm.record.contentType='video/webm';
  const refused=await webm.api().handle(autoPost(webm,{dealerId:'kevin-v3'}));
  assert.equal(refused.status,422);assert.equal((await refused.json()).code,'studio_lobby_media_unsupported');
  const f=fixture({deriver:e.deriver});
  for(const [body,status,code] of [[{dealerId:'nora'},404,'lobby_media_dealer_missing'],[{dealerId:'Kevin'},400,'lobby_media_invalid_request'],
    [{dealerId:'kevin-v3',dryRun:'yes'},400,'lobby_media_invalid_request'],[{dealerId:'kevin-v3',extra:1},400,'lobby_media_invalid_request']]){
    const response=await f.api().handle(autoPost(f,body));assert.equal(response.status,status);assert.equal((await response.json()).code,code);
  }
  assert.equal((await f.api('partner').handle(autoPost(f,{dealerId:'kevin-v3'}))).status,403);
  assert.equal((await f.api().handle(autoPost(f,{dealerId:'kevin-v3'},{origin:'https://evil.invalid'}))).status,403);
  assert.equal(e.calls.length,0);assert.deepEqual(f.puts,[]);
});

test('a save during the derivation is respected: bound against the newer project, or left alone when lobbymedia came meanwhile',async()=>{
  // Someone saves the draft while the engine works: the binding follows the newer revision and keeps that save.
  let f;const e=engine(()=>{const value=structuredClone(f.docs.project.value);value.dealers[0].label='Kevin Tre';f.save('saveDocument',value,f.docs.project.revision);return derived();});
  f=fixture({deriver:e.deriver});
  const result=await (await f.api().handle(autoPost(f,{dealerId:'kevin-v3'}))).json();
  assert.equal(result.changed,true,JSON.stringify(result));assert.equal(f.docs.project.value.dealers[0].label,'Kevin Tre');
  assert.equal(result.still.label,'Kevin Tre · lobbybild v1');assert.deepEqual(f.docs.project.value.dealers[0].lobby,result.lobby);
  // An open clip map binds its own pair while the server's derivation runs: the server stores nothing and keeps it.
  let g;const clipMap=engine(async()=>{const response=await g.api().handle(g.post(g.body()));assert.equal(response.status,200);return derived();});
  g=fixture({deriver:clipMap.deriver});
  const kept=await (await g.api().handle(autoPost(g,{dealerId:'kevin-v3'}))).json();
  assert.equal(kept.changed,false);assert.equal(kept.status,'current');
  assert.equal(g.puts.length,2,'only the clip map stored files');assert.deepEqual(g.docs.project.value.dealers[0].lobby,kept.lobby);
});

test('after a save the automatic run waits, retries once when the engine is busy, never throws and logs only dealer and code',async()=>{
  const sleeps=[],logs=[];const sleep=async ms=>{sleeps.push(ms);};const log=line=>logs.push(line);
  const busyOnce=engine((_request,n)=>{if(n===1)throw new LobbyMediaEngineError('lobby_media_busy',503);return derived();});
  const f=fixture({deriver:busyOnce.deriver,sleep,log});
  const results=await f.api().runAfterSave({request:f.post({}),dealerIds:['kevin-v3','kevin-v3','Ogiltig']});
  assert.deepEqual(results.map(row=>[row.ok,row.dealerId,row.changed]),[[true,'kevin-v3',true]]);
  assert.deepEqual(sleeps,[LOBBY_MEDIA_AUTO_TIMING.delayMs,LOBBY_MEDIA_AUTO_TIMING.busyRetryMs]);assert.deepEqual(logs,[]);
  assert.ok(f.docs.project.value.dealers[0].lobby);
  // A dealer that cannot be keyed: nothing bound, one line with the code.
  const failing=fixture({deriver:engine(()=>{throw new LobbyMediaEngineError('lobby_media_not_applicable',422);}).deriver,sleep,log});
  assert.deepEqual(await failing.api().runAfterSave({request:failing.post({}),dealerIds:['kevin-v3']}),[{ok:false,dealerId:'kevin-v3',code:'lobby_media_not_applicable'}]);
  assert.deepEqual(logs,['lobbymedia auto: kevin-v3 lobby_media_not_applicable']);assert.equal(failing.docs.project.value.dealers[0].lobby,undefined);
  // A session that is no longer staff, or no engine transport: nothing is asked.
  const quiet=engine(),staffless=fixture({deriver:quiet.deriver,sleep,log});
  assert.deepEqual(await staffless.api('partner').runAfterSave({request:staffless.post({}),dealerIds:['kevin-v3']}),[{ok:false,dealerId:null,code:'studio_request_rejected'}]);
  const offline=fixture({deriver:{configured:false,derive:()=>assert.fail('not asked')},sleep,log});
  assert.deepEqual(await offline.api().runAfterSave({request:offline.post({}),dealerIds:['kevin-v3']}),[]);
  assert.equal(quiet.calls.length,0);
});

test('a dealer that gets its base loop in a save or a classification is picked, one that had it is not',()=>{
  const before=addDealer(addDealer(createEmptyProject(),'kevin-v3','Kevin V3'),'nora','Nora');
  const bind=(project,dealerId,id)=>{project.lines.find(line=>line.dealerId===dealerId&&line.eventId==='idle.ready').variants[0].videoGenerationId=id;return project;};
  bind(before,'kevin-v3',sourceId);
  const after=bind(structuredClone(before),'nora','80000000-0000-4000-8000-000000000002');
  assert.deepEqual(lobbyMediaAutoCandidates(after),['kevin-v3','nora']);
  assert.deepEqual(lobbyMediaBaseChanges(before,after),['nora'],'Kevin had his base loop before the save');
  assert.deepEqual(lobbyMediaBaseChanges(before,bind(structuredClone(after),'kevin-v3','80000000-0000-4000-8000-000000000003')),['kevin-v3','nora'],'another base loop counts as new');
  after.dealers.find(dealer=>dealer.id==='nora').lobby={still:'80000000-0000-4000-8000-000000000004',loop:null,source:{id:sourceId,sha256:sourceSha}};
  assert.deepEqual(lobbyMediaBaseChanges(before,after),[],'a dealer with lobbymedia is never picked');
  const idle={dealerId:'kevin-v3',eventId:'idle.ready',kind:'idle'};
  assert.equal(lobbyMediaClassifiedDealer({dealerId:'kevin-v3',eventId:'deal.card'},idle),'kevin-v3');
  assert.equal(lobbyMediaClassifiedDealer({...idle,archived:true},idle),'kevin-v3');
  assert.equal(lobbyMediaClassifiedDealer({dealerId:'nora',eventId:'idle.ready'},idle),'kevin-v3');
  assert.equal(lobbyMediaClassifiedDealer(idle,{...idle,label:'Nytt namn'}),null,'a renamed idle clip is no new base loop');
  assert.equal(lobbyMediaClassifiedDealer(idle,{...idle,archived:true}),null);
  assert.deepEqual(validateLobbyMediaAutoRequest({dealerId:'kevin-v3'}),{dealerId:'kevin-v3',dryRun:false});
  const scheduled=[],hook=lobbyMediaAutoScheduler(task=>scheduled.push(task));
  assert.equal(lobbyMediaAutoScheduler(undefined),undefined);
  hook.schedule({request:new Request(autoUrl),dealerIds:[]});assert.equal(scheduled.length,0);
  hook.schedule({request:new Request(autoUrl),dealerIds:['nora']});assert.equal(scheduled.length,1);assert.equal(typeof scheduled[0],'function');
});
