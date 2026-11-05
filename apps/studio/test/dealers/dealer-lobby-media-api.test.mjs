// Lobbymedia: the staff route that stores a dealer's derived lobby still and loop as `portrait` materials and binds
// them on the dealer. Documents, Blob and inspection are stand-ins; the validation, ordering and cleanup are real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {addDealer,createEmptyProject,validateProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {validatePrivateMedia} from '../../../../packages/studio-registry/server/private-media-contract.mjs';
import {createDealerLobbyMediaApi,lobbyMediaLabels,validateLobbyMediaRequest,withLobbyMedia,LOBBY_MEDIA_LIMITS} from '../../lib/dealers/dealer-lobby-media-api.mjs';

const origin='https://studio.example.invalid',scope={environment:'lobby-media-test',workspaceId:'isolated'};
const config={scope,apiBase:'/studio/api/admin',authBase:'/studio/api/auth',allowedOrigins:['https://public.example.invalid',origin],publicHosts:['public.example.invalid','studio.example.invalid']};
const url=origin+'/studio/api/dealers/lobby-media',sourceId='80000000-0000-4000-8000-000000000001',sourceSha='a'.repeat(64);
const env={BLOB_READ_WRITE_TOKEN:'vercel_blob_rw_fixture_not_real'};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const stillBytes=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(40,1)]),loopBytes=Buffer.concat([Buffer.from([0,0,0,0x18]),Buffer.from('ftypisom'),Buffer.alloc(40,2)]);
const part=(bytes,contentType)=>({data:bytes.toString('base64'),contentType});
function fixture({audio=false,lobby=null,lifecycle=true}={}) {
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
    newId:()=>`80000000-0000-4000-8000-${String(++ids+100).padStart(12,'0')}`,now:()=>'2026-11-04T12:00:00.000Z'});
  const body=(extra={})=>({dealerId:'kevin-v3',expectedRevision:docs.project.revision,source:{id:sourceId,sha256:sourceSha},still:part(stillBytes,'image/jpeg'),loop:part(loopBytes,'video/mp4'),...extra});
  const post=(value,headers={},method='POST')=>new Request(url,{method,headers:{'content-type':'application/json',origin,'sec-fetch-site':'same-origin',...headers},...(method==='POST'?{body:JSON.stringify(value)}:{})});
  return {api,body,post,docs,events,puts,deletes,gates,inspected,record};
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
