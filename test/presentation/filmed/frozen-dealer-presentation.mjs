import test from 'node:test';
import assert from 'node:assert/strict';
import { createFrozenDealerContextReader, createFrozenDealerPresentationContext } from '../../../packages/presentation/server/frozen-dealer-presentation.mjs';

import { createPresentationApi } from '../../../services/game/presentation/presentation-api.mjs';
import { Writable } from 'node:stream';
import {canonicalStudioJson} from '../../../packages/studio-registry/server/document-contract.mjs';
import { operatorRow, packageRow } from '../../fixtures/operator-package-sql.mjs';
import {createEmptyProject,createSeedProject,addDealer,defaultPresentationLane} from '../../../packages/presentation/contracts/studio-model.mjs';
import {captureFrozenPresentation} from '../../../packages/presentation/server/frozen-presentation-capture.mjs';
import {cloudPresentationFixture} from '../../../apps/admin/test/fixtures/cloud-presentation.mjs';
import {changeMaterialTrash} from '../../../apps/admin/lib/material-trash.mjs';
import {lifecycleProject} from '../../../apps/admin/lib/dealers/dealer-lifecycle.mjs';
import {withPackagePresentation,readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {layerAssetPath} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {createPublishedLayerAssets} from '../../../services/game/storage/published-layer-assets.mjs';

const id = '00000000-0000-4000-8000-000000000001', sha256 = 'a'.repeat(64);
const clone = value => structuredClone(value);
const input = { operatorSlug: 'north', roomId: 'room-julia', packageRevision: 7, dealerId: 'julia' };
function fixture(dealerId = 'julia') {
  const label = dealerId[0].toUpperCase() + dealerId.slice(1);
  const idle = { id, sha256, size: 1024, contentType: 'video/mp4',
    pathname: `croupier/media/dealers/${dealerId}/review/uploads/${id}/${sha256}.mp4`,
    classification: { dealerId, eventId: 'idle.ready', kind: 'idle', role: 'alternative',
      situation: '', label: `${label} Grundloop`, notes: 'Frozen baseline',
      compositing: { mode: 'green-screen', threshold: .23, softness: .15, despill: 0 } } };
  const presentation = { schemaVersion: 2, projectRevision: 'published-project', assets: [],
    lanes: [{ id: 'vip-presentation', dealers: [dealerId], layers: { dealer: { allowed: [dealerId], default: dealerId } },
      openclaw: { idle: 'rules', deal: 'off', reveal: 'off', speak: 'active', probe: 'off' } }],
    registeredDealers: [{ id: dealerId, label, idle }] };
  const saved = { operator: { id: 'north-id', slug: 'north', status: 'active' },
    package: { operatorId: 'north-id', revision: 7, lanes: ['vip-presentation'], tables: [`room-${dealerId}`], rooms: [], frozen: presentation },
    administration: { rooms: [{ schemaVersion: 2, id: `room-${dealerId}`, name: `${label} room`, operatorId: 'north-id',
      presentationLaneId: 'vip-presentation', gameLaneId: `portrait-${dealerId}`, state: 'live' }],
      gameLanes: [{ schemaVersion: 1, id: `portrait-${dealerId}`, label, dealer: dealerId, renderer: 'portrait-video', mediaCollection: `${dealerId}-presentation` }] } };
  saved.package.rooms = saved.administration.rooms;
  const reads = [], served = [];
  const service = createFrozenDealerPresentationContext({
    readCurrentContext: async slug => { reads.push(slug); return clone(saved); },
    readPresentation: pack => clone(pack.frozen),
    privateMedia: async (record, request) => { served.push({ record: clone(record), method: request.method, range: request.headers.get('range') });
      return new Response(request.method === 'HEAD' ? null : 'frozen-fixture', { status: request.headers.has('range') ? 206 : 200,
        headers: { ETag: `"sha256-${record.sha256}"`, 'Content-Type': record.contentType } }); },
  });
  return { saved, presentation, idle, service, reads, served };
}
const status = value => error => error.statusCode === value;
const mediaUrl = value => `https://game.example.invalid/api/presentation/registered-idle/${value.operatorSlug}/${value.roomId}/${value.packageRevision}/${value.dealerId}`;

for (const dealerId of ['vera', 'mei', 'amira', 'johanna']) test(`${dealerId} cannot activate an otherwise valid historical frozen package`, async () => {
  const f = fixture(dealerId), before = clone(f.saved), context = { ...input, dealerId, roomId: `room-${dealerId}` };
  await assert.rejects(f.service.configuration(context), error => error.statusCode === 400 && error.code === 'studio_presentation_idle_context_invalid');
  assert.equal((await f.service.response(new Request(mediaUrl(context)))).status, 400);
  assert.equal(f.reads.length, 0); assert.equal(f.served.length, 0);
  assert.deepEqual(f.saved, before, 'historical package remains intact');
});

test('roulette room identity cannot authorize the blackjack playback configuration or bytes',async()=>{
  const f=fixture(); f.saved.package.rooms[0].game='roulette';
  await assert.rejects(f.service.configuration(input),status(404));
  assert.equal((await f.service.response(new Request(mediaUrl(input)))).status,404);
  assert.equal(f.served.length,0);
});

test('Julia receives only her frozen public descriptor, display label and exact revision URL', async () => {
  const f = fixture(), configuration = await f.service.configuration(input);
  assert.equal(configuration.configurationSource, 'operator-package-v2');
  assert.equal(configuration.projectRevision, 'published-project');
  assert.deepEqual(configuration.dealer, { id: 'julia', label: 'Julia' });
  assert.equal(configuration.dealerIdle.julia.id, id); assert.equal(configuration.dealerIdle.julia.sha256, sha256);
  assert.equal(configuration.dealerIdle.julia.src, new URL(mediaUrl(input)).pathname);
  assert.deepEqual(configuration.dealerIdle.julia.compositing, f.idle.classification.compositing);
  // The published player follows the composition's saved per-phase clip modes.
  assert.deepEqual(configuration.openclaw, { idle: 'rules', deal: 'off', reveal: 'off', speak: 'active', probe: 'off' });
  assert.equal(JSON.stringify(configuration).includes('pathname'), false);
  assert.equal(JSON.stringify(configuration).includes('Frozen baseline'), false);
  assert.deepEqual(f.reads, ['north']); assert.equal(f.served.length, 0);
});

test('actual GET/HEAD media transport preserves the frozen tuple and Range across authority rechecks', async () => {
  const f = fixture(), before = clone(f.saved);
  const get = await f.service.response(new Request(mediaUrl(input), { headers: { Range: 'bytes=0-15' } }));
  assert.equal(get.status, 206); assert.equal(await get.text(), 'frozen-fixture');
  const head = await f.service.response(new Request(mediaUrl(input), { method: 'HEAD' }));
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
  assert.deepEqual(f.served[0], { record: { provider: 'vercel-blob', pathname: f.idle.pathname, sha256, size: 1024, contentType: 'video/mp4' }, method: 'GET', range: 'bytes=0-15' });
  assert.deepEqual(f.saved, before); assert.equal(f.reads.length, 4);
});

test('current package revision is re-read for every request and an old tab gets 409 before provider I/O', async () => {
  const f = fixture(); await f.service.configuration(input);
  f.saved.package.revision = 8;
  const response = await f.service.response(new Request(mediaUrl(input)));
  assert.equal(response.status, 409); assert.deepEqual(await response.json(), { error: 'studio_presentation_idle_package_changed' });
  await assert.rejects(f.service.configuration(input), status(409));
  assert.equal(f.reads.length, 3); assert.equal(f.served.length, 0);
});

test('warm idle cache rechecks publication on conditional requests and blocks withdrawn or changed context', async () => {
  for (const [change,code] of [
    [f => { f.saved.operator.status = 'suspended'; },404],
    [f => { f.saved.package.rooms[0].state = 'preview'; },404],
    [f => { f.saved.package.revision = 8; },409],
  ]) {
    const f=fixture(), before=clone(f.saved);
    const first=await f.service.response(new Request(mediaUrl(input)));
    assert.equal(first.headers.get('cache-control'),'private, no-cache, must-revalidate');
    assert.equal(await first.text(),'frozen-fixture');
    const headers={'if-none-match':first.headers.get('etag')};
    const repeat=await f.service.response(new Request(mediaUrl(input),{headers}));
    assert.equal(repeat.status,304); assert.equal(await repeat.text(),'');
    assert.equal(f.reads.length,4); assert.equal(f.served.length,2); assert.deepEqual(f.saved,before);
    change(f);
    const revoked=await f.service.response(new Request(mediaUrl(input),{headers}));
    assert.equal(revoked.status,code); assert.equal(revoked.headers.get('cache-control'),'private, no-store');
    assert.equal(f.reads.length,5); assert.equal(f.served.length,2);
  }
});

test('foreign operator, room ownership, revoked membership and nonlive rooms cannot serve idle', async () => {
  for (const change of [
    f => { f.saved.operator.slug = 'other'; },
    f => { f.saved.operator.status = 'suspended'; },
    f => { f.saved.package.rooms[0].operatorId = 'other-id'; },
    f => { f.saved.package.rooms[0].state = 'preview'; },
    f => { f.saved.package.tables = []; },
    f => { f.saved.package.lanes = []; },
    f => { f.saved.package.rooms = []; },
  ]) {
    const f = fixture(); change(f);
    assert.ok([404,503].includes((await f.service.response(new Request(mediaUrl(input)))).status));
    assert.equal(f.served.length, 0);
  }
});

test('a frozen allowed dealer still requires her exact portrait game lane, never an original indexed route', async () => {
  for (const change of [
    f => { f.saved.administration.gameLanes[0].dealer = 'nora'; f.saved.administration.gameLanes[0].mediaCollection = 'nora-presentation'; },
    f => { f.saved.administration.gameLanes[0].renderer = 'indexed-video'; f.saved.administration.gameLanes[0].mediaCollection = 'legacy-dealers'; },
    f => { f.saved.administration.gameLanes = []; },
    f => { f.saved.administration.gameLanes.push(clone(f.saved.administration.gameLanes[0])); },
  ]) {
    const f = fixture(); change(f);
    assert.ok([404,503].includes((await f.service.response(new Request(mediaUrl(input)))).status));
    assert.equal(f.served.length, 0);
  }
});

test('empty frozen idle is unavailable without another dealer or latest baseline replacement', async () => {
  const f = fixture(); f.presentation.registeredDealers[0].idle = null;
  await assert.rejects(f.service.configuration(input),error=>error.statusCode===404);
  assert.ok([404,503].includes((await f.service.response(new Request(mediaUrl(input)))).status));
  assert.equal(f.served.length, 0);
});

test('invalid frozen hash/owner and v1 packages fail closed before private media', async () => {
  for (const change of [
    f => { f.idle.sha256 = 'b'.repeat(64); },
    f => { f.idle.classification.dealerId = 'nora'; },
    f => { f.presentation.registeredDealers = []; },
    f => { f.presentation.schemaVersion = 1; },
  ]) {
    const f = fixture(); change(f);
    const response = await f.service.response(new Request(mediaUrl(input)));
    assert.ok([409, 503].includes(response.status)); assert.equal(f.served.length, 0);
  }
});

test('transport rejects extra/duplicate query, path traversal, unknown IDs and unsupported methods', async () => {
  const f = fixture();
  for (const suffix of ['?dealerId=nora', '?x=1&x=2', '/extra']) {
    assert.equal((await f.service.response(new Request(mediaUrl(input) + suffix))).status, 400);
  }
  for (const dealerId of ['astrid', 'constructor', 'unregistered']) {
    const response = await f.service.response(new Request(mediaUrl({ ...input, dealerId })));
    assert.ok([400, 404].includes(response.status));
  }
  assert.equal((await f.service.response(new Request(mediaUrl(input), { method: 'POST' }))).status, 405);
  assert.equal(await f.service.response(new Request('https://game.example.invalid/api/other')), null);
  assert.equal(f.served.length, 0);
});

test('context is snapshotted before await and failures expose fixed errors without storage details', async () => {
  const f = fixture(), mutable = { ...input }; let resume;
  const reader = new Promise(resolve => { resume = resolve; });
  const service = createFrozenDealerPresentationContext({ readCurrentContext: () => reader,
    readPresentation: pack => pack.frozen, privateMedia: () => { throw Error('PRIVATE storage credential'); } });
  const pending = service.configuration(mutable); mutable.dealerId = 'nora'; resume(clone(f.saved));
  assert.equal((await pending).dealer.id, 'julia');
  const response = await service.response(new Request(mediaUrl(input)));
  assert.equal(response.status, 503); assert.equal((await response.text()).includes('PRIVATE'), false);
  await assert.rejects(service.configuration({ ...input, pathname: f.idle.pathname }), status(400));
});

function apiFixture(f){let liveReads=0;const project=()=>{liveReads++;throw Error('Latest registry must not be read after publish');};
  const source={type:'deal',shoeDraw:5,to:'player',box:3,faceDown:false,card:{r:'K',s:'♦'}};
  const handler=createPresentationApi({env:{},frozenDealerContext:f.service,store:{load:project},registryLoader:project,
    select:project,directorFetchFactory:project,db:{prepare:()=>({get:async()=>({version:2,payload:JSON.stringify([source])})})}});
  async function invoke(url,{playerId='fixture',method='GET',body=null,headers={}}={}){
    let content='';const res=new Writable({write(chunk,encoding,callback){content+=chunk.toString();callback();}});
    res.writeHead=(status,headers)=>{res.status=status;res.headers=headers;};const done=new Promise((resolve,reject)=>{res.on('finish',resolve);res.on('error',reject);});
    const req={method,url,headers,async *[Symbol.asyncIterator](){if(body)yield JSON.stringify(body);}};
    await handler(req,res,new URL(url,'https://game.invalid').pathname,playerId);await done;
    return {status:res.status,headers:res.headers,body:content};
  }
  return {invoke,source,get liveReads(){return liveReads;}};
}

test('authenticated API config and actual streamed frozen media use exact context and never load latest Studio media',async()=>{
  const f=fixture(),api=apiFixture(f),query=new URLSearchParams({...input,packageRevision:String(input.packageRevision)});
  assert.equal((await api.invoke('/api/presentation/config?'+query,{playerId:null})).status,401);assert.equal(f.reads.length,0);
  const config=await api.invoke('/api/presentation/config?'+query);assert.equal(config.status,200);assert.equal(JSON.parse(config.body).dealer.label,'Julia');
  const path=new URL(mediaUrl(input)).pathname;
  const streamed=await api.invoke(path,{headers:{range:'bytes=0-15'}});assert.equal(streamed.status,206);assert.equal(streamed.body,'frozen-fixture');
  assert.equal((await api.invoke(path,{method:'HEAD'})).body,'');
  for(const suffix of ['&dealerId=nora','&unexpected=x','&roomId=room-other'])assert.equal((await api.invoke('/api/presentation/config?'+query+suffix)).status,400);
  f.saved.package.revision=8;assert.equal((await api.invoke(path)).status,409);assert.equal((await api.invoke('/api/presentation/config?'+query)).status,409);
  assert.equal(api.liveReads,0);assert.equal(f.served.length,2);
});

test('published Julia skips nonfrozen speech/deal despite newly edited live media and projects only committed server cards',async()=>{
  const f=fixture(),api=apiFixture(f);
  for(const event of [{...api.source,card:{r:'A',s:'♣'}},{type:'speak',line:'goodluck'}]){
    const response=await api.invoke('/api/presentation/select',{method:'POST',body:{dealerId:'julia',mode:'active',version:2,event,presentationContext:input}});
    assert.equal(response.status,200);const selected=JSON.parse(response.body);assert.equal(selected.video,null);assert.equal(selected.standard,null);
    assert.equal(selected.projectRevision,'published-project');assert.equal(selected.configurationSource,'operator-package-v2');
    assert.equal(selected.decision.media.reason,event.type==='deal'?'position_clip_missing':'frozen_clip_missing');
    if(event.type==='deal')assert.deepEqual(selected.decision.sourceEvent,api.source);
  }
  assert.equal(api.liveReads,0);assert.equal(f.served.length,0);
  const forged=await api.invoke('/api/presentation/select',{method:'POST',body:{dealerId:'julia',mode:'off',version:2,event:{...api.source,shoeDraw:99},presentationContext:input}});assert.equal(forged.status,409);
  f.saved.package.revision=8;const stale=await api.invoke('/api/presentation/select',{method:'POST',body:{dealerId:'julia',mode:'off',version:2,event:api.source,presentationContext:input}});assert.equal(stale.status,409);assert.equal(JSON.parse(stale.body).code,'studio_presentation_idle_package_changed');assert.equal(api.liveReads,0);
});

function readerFixture({badAdmin=false,modernAdmin=false,commitRollback=false,withHistory=false,changedFrozen=false}={}){
  const scope={environment:'test',workspaceId:'croupier'},f=fixture(),trace=[];
  const admin={...f.saved.administration,gameLane:'portrait-julia',tiers:{classic:'vera',high:'astrid',vip:'amira'},pitboss:{payout10x:true,streak5:true,randomWalkMin:45},tournaments:[]};
  if(modernAdmin)for(const key of ['tiers','pitboss','tournaments'])delete admin[key];
  const live={operator:operatorRow(scope,'north-id','north'),package:packageRow(scope,'north-id',7,['vip-presentation']),admin,project:createEmptyProject()};
  live.package.rooms=canonicalStudioJson(admin.rooms);live.package.tables=canonicalStudioJson(admin.rooms.map(room=>room.id));
  if(withHistory)live.package.branding=canonicalStudioJson({_scoutPresentation:{sha256:'same',data:'frozen'},color:'#445566'});
  const previous=withHistory?{...clone(live.package),package_revision:6,branding:canonicalStudioJson({_scoutPresentation:{sha256:changedFrozen?'other':'same',data:'frozen'},color:'#112233'})}:null;
  let active=false,snapshot=null,releases=0;
  const pool={async connect(){return {async query(text,values){trace.push({text,values});
    if(text.startsWith('BEGIN')){assert.equal(active,false);active=true;snapshot=clone(live);return {rows:[],command:'BEGIN'};}
    if(text.startsWith('SET LOCAL'))return {rows:[]};
    if(text==='COMMIT'||text==='ROLLBACK'){active=false;return {rows:[],command:commitRollback&&text==='COMMIT'?'ROLLBACK':text};}
    assert.equal(active,true);assert.deepEqual(values.slice(0,2),['test','croupier']);
    if(text.includes('operator-by-slug')){live.package.package_revision=8;live.admin.rooms[0].state='preview';return {rows:[snapshot.operator]};}
    if(text.includes('current-package'))return {rows:[snapshot.package]};
    if(text.includes('package-by-revision')){assert.deepEqual(values,['test','croupier','north-id',6]);return {rows:previous?[previous]:[]};}
    if(text.includes('frozen-dealer:administration'))return {rows:[{value:badAdmin?{...snapshot.admin,tiers:{classic:'vera',high:'astrid',vip:'foreign'}}:snapshot.admin}]};
    if(text.includes('frozen-dealer:project'))return {rows:[{revision:snapshot.project.revision,value:snapshot.project}]};
    if(text.includes('frozen-dealer:media'))return {rows:[]};throw Error('Unexpected SQL');
  },release(){releases++;}};}};
  return {scope,pool,trace,live,get active(){return active;},get releases(){return releases;}};
}

test('uncached SQL context reader uses one scoped read-only snapshot and releases before frozen provider access',async()=>{
  const f=readerFixture(),reader=createFrozenDealerContextReader(f),saved=await reader('north');
  assert.equal(saved.package.revision,7);assert.equal(saved.package.rooms[0].state,'live');assert.equal(f.live.package.package_revision,8);
  assert.equal(f.trace[0].text,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');assert.equal(f.trace.at(-1).text,'COMMIT');assert.equal(f.active,false);assert.equal(f.releases,1);
  assert.equal((await reader('north')).package.revision,8);assert.equal(f.releases,2);
  const before=f.trace.length;assert.deepEqual(await reader('invalid/slash'),{operator:null,package:null});assert.equal(f.trace.length,before);
});

test('reader rolls back invalid administration and never treats a COMMIT rollback as an authorized snapshot',async()=>{
  for(const options of [{badAdmin:true},{commitRollback:true}]){const f=readerFixture(options),reader=createFrozenDealerContextReader(f);await assert.rejects(reader('north'));assert.equal(f.active,false);assert.equal(f.releases,1);assert.equal(f.trace.at(-1).text,options.badAdmin?'ROLLBACK':'COMMIT');}
});

test('frozen context reader accepts modern administration without restoring historical settings',async()=>{
  const f=readerFixture({modernAdmin:true}),reader=createFrozenDealerContextReader(f),saved=await reader('north');
  assert.equal(saved.package.revision,7);assert.equal(saved.package.rooms[0].state,'live');
  for(const key of ['tiers','pitboss','tournaments'])assert.equal(Object.hasOwn(saved.administration,key),false);
  assert.equal(f.trace.at(-1).text,'COMMIT');assert.equal(f.active,false);assert.equal(f.releases,1);
});

test('administrative portrait drift cannot serve an allowed neighbour instead of the frozen default dealer',async()=>{
  const f=fixture();f.presentation.lanes[0].dealers.push('nora');f.presentation.lanes[0].layers.dealer.allowed.push('nora');f.presentation.lanes[0].layers.dealer.default='nora';
  f.presentation.registeredDealers.push({id:'nora',label:'Nora',idle:null});
  await assert.rejects(f.service.configuration(input),status(404));assert.equal((await f.service.response(new Request(mediaUrl(input)))).status,404);assert.equal(f.served.length,0);
});


test('branding history preserves a round only while exact frozen media and current ownership remain published',async()=>{
  const {sameFrozenPackage}=await import('../../../packages/presentation/server/frozen-dealer-presentation.mjs');
  const previous={operatorId:'north',revision:7,lanes:['lane'],games:['blackjack'],tables:['room'],branding:{color:'#112233',_scoutPresentation:{sha256:'same',data:'immutable'}}};
  const current={...structuredClone(previous),revision:8,branding:{color:'#445566',_scoutPresentation:{sha256:'same',data:'immutable'}}};
  assert.equal(sameFrozenPackage(current,previous),true);
  for(const patch of [{operatorId:'south'},{revision:7},{branding:{color:'#ffffff'}},{branding:{_scoutPresentation:{sha256:'other',data:'new'}}},{tables:[]},{lanes:['other']},{games:[]}])assert.equal(sameFrozenPackage({...current,...patch},previous),false);
  assert.equal(sameFrozenPackage(current,null),false);
  assert.equal(sameFrozenPackage(previous,current),false);
});


test('SQL reader pins same-presentation branding history inside its fresh scope snapshot',async()=>{
  const f=readerFixture({withHistory:true}),reader=createFrozenDealerContextReader(f),saved=await reader('north',6);
  assert.equal(saved.package.revision,6);assert.equal(saved.package.branding.color,'#112233');
  assert.equal(saved.package.rooms[0].state,'live');assert.equal(f.active,false);assert.equal(f.releases,1);
  assert.ok(f.trace.some(row=>row.text.includes('package-by-revision')));
});
test('SQL reader never substitutes old N1 presentation or unavailable revision',async()=>{
  for(const options of [{withHistory:true,changedFrozen:true},{withHistory:false}]){
    const f=readerFixture(options),reader=createFrozenDealerContextReader(f),saved=await reader('north',6);
    assert.equal(saved.package.revision,7);assert.equal(f.active,false);assert.equal(f.releases,1);
  }
});

function retirementFixture(){
  const assets=[1,2].map(n=>{const value={schemaVersion:1,id:`eb000000-0000-4000-8000-${String(n).padStart(12,'0')}`,role:'background',label:'Backdrop '+n,sha256:String(n).repeat(64),size:128,contentType:'image/png',width:1920,height:1080};return {...value,pathname:layerAssetPath(value)};});
  const lane=defaultPresentationLane('julia');lane.layers.background={enabled:true,mode:'image',default:assets[0].id,allowed:assets.map(row=>row.id)};
  const cloud=cloudPresentationFixture({lanes:[lane],assets}),room={schemaVersion:2,id:'review-room',name:'Review room',operatorId:'north',presentationLaneId:lane.id,gameLaneId:'portrait-julia',state:'live'};
  const saved={operator:{id:'north',slug:'north',status:'active'},package:{operatorId:'north',revision:7,lanes:[lane.id],tables:[room.id],games:['blackjack'],rooms:[room],branding:withPackagePresentation({},cloud.presentation)},
    administration:{gameLanes:[{schemaVersion:1,id:'portrait-julia',label:'Julia',renderer:'portrait-video',dealer:'julia',mediaCollection:'julia-presentation'}]},
    materials:{project:cloud.project,mediaRows:cloud.mediaRows.map(({revision,...record})=>({id:record.id,record}))}};
  const context={operatorSlug:'north',roomId:room.id,packageRevision:7,dealerId:'julia'},requests=[],canceled=[];
  let duringRead=null;
  const readCurrentContext=async slug=>slug==='north'?clone(saved):null;
  const privateMedia=async(record,request)=>{requests.push(record);duringRead?.();return new Response(new ReadableStream({cancel(){canceled.push(record.pathname);}}),{headers:{ETag:`"sha256-${record.sha256}"`}});};
  const service=createFrozenDealerPresentationContext({readCurrentContext,readPresentation:readPackagePresentation,privateMedia});
  const layers=createPublishedLayerAssets({readCurrentContext,privateMedia});
  const urls=[mediaUrl(context),`https://game.example.invalid/api/presentation/registered-video/north/review-room/7/julia/${cloud.mediaRows[0].id}`,`https://game.example.invalid/api/presentation/layers/north/${assets[0].id}`];
  const response=url=>url.includes('/layers/')?layers(new Request(url)):service.response(new Request(url));
  const archive=()=>{saved.materials.project=lifecycleProject(changeMaterialTrash(saved.materials.project,{id:assets[0].id,archived:true}),{dealerId:'julia',archived:true,records:cloud.mediaRows});};
  return {saved,cloud,assets,context,requests,canceled,service,layers,urls,response,archive,setDuringRead:callback=>{duringRead=callback;}};
}

test('registered idle/video and published layer bytes respect scoped retirement without changing the frozen package',async()=>{
  const f=retirementFixture(),before=clone(f.saved.package);
  for(const url of f.urls){const response=await f.response(url);assert.equal(response.status,200);await response.body.cancel();}
  assert.equal(f.requests.length,3);f.archive();
  for(const url of f.urls)assert.equal((await f.response(url)).status,410);
  assert.equal(f.requests.length,3,'retired bytes never reach the provider');assert.deepEqual(f.saved.package,before);
  const resolved=await f.service.resolve(f.context);assert.equal(resolved.record,null);assert.deepEqual(resolved.records,[]);
  assert.equal(resolved.lane.layers.background.default,f.assets[1].id,'only the frozen allowed fallback remains');
  const kept=await f.layers(new Request(`https://game.example.invalid/api/presentation/layers/north/${f.assets[1].id}`));assert.equal(kept.status,200);await kept.body.cancel();
  assert.equal((await f.layers(new Request(`https://game.example.invalid/api/presentation/layers/south/${f.assets[1].id}`))).status,404);
});

test('retirement during old byte-route provider work cancels the body before returning it',async()=>{
  for(const route of [0,1,2]){
    const f=retirementFixture();f.setDuringRead(f.archive);
    assert.equal((await f.response(f.urls[route])).status,410);
    assert.equal(f.requests.length,1);assert.equal(f.canceled.length,1);
  }
});

test('pending and absent current dealer media is unavailable, while altered live identities fail closed',async()=>{
  for(const state of ['pending','absent','changed']){
    const f=retirementFixture(),row=f.saved.materials.mediaRows[0];
    if(state==='pending'){row.record.classification.archived=true;row.record.deletion={state:'pending',requestedAt:new Date().toISOString()};}
    else if(state==='absent')f.saved.materials.mediaRows=[];
    else{row.record.pathname=row.record.pathname.replace(row.record.sha256,'f'.repeat(64));row.record.sha256='f'.repeat(64);}
    for(const url of f.urls.slice(0,2))assert.equal((await f.response(url)).status,state==='changed'?503:410);
    assert.equal(f.requests.length,0);
  }
  const f=retirementFixture();f.saved.materials.project.layerAssets[0].size++;
  assert.equal((await f.response(f.urls[2])).status,503);assert.equal(f.requests.length,0);
});

test('current material check keeps the frozen record when only the klippassning was re-measured', async () => {
  const {currentPresentationMaterials}=await import('../../../packages/presentation/server/current-presentation-materials.mjs');
  const cloud=cloudPresentationFixture({lanes:[defaultPresentationLane('linnea')]});
  const frozen=[...(cloud.presentation.playback?.media??[]),...cloud.presentation.registeredDealers.flatMap(row=>row.idle?[row.idle]:[])]
    .find(row=>['idle','action'].includes(row.classification.kind)&&row.classification.mediaType===undefined);
  assert.ok(frozen,'fixture has a blackjack clip that can carry a sourceFit');
  const rows=cloud.mediaRows.map(({revision,...row})=>({id:row.id,record:clone(row)})),live=rows.find(row=>row.id===frozen.id).record;
  const fit=fits=>({schemaVersion:1,plane:{width:1080,height:1920,fps:24},lead:0,cuts:[],fits});
  const read=()=>currentPresentationMaterials(cloud.presentation,{project:cloud.project,mediaRows:rows},frozen.classification.dealerId);
  // Added to an unmeasured clip, and changed on a clip whose frozen record already carries a fit.
  const before=read();live.classification.sourceFit=fit([[0.98,12,-3]]);assert.deepEqual(read(),before);
  for(const row of [...(cloud.presentation.playback?.media??[]),...cloud.presentation.registeredDealers.flatMap(row=>row.idle?[row.idle]:[])])
    if(row.id===frozen.id)row.classification.sourceFit=fit([[1.01,-4,2]]);
  const measured=read();assert.deepEqual(measured.media.find(row=>row.id===frozen.id).classification.sourceFit.fits,[[1.01,-4,2]],'the frozen fit is served');
  live.size+=1;
  assert.throws(()=>currentPresentationMaterials(cloud.presentation,{project:cloud.project,mediaRows:rows},frozen.classification.dealerId),
    error=>error.code==='studio_presentation_idle_context_unavailable');
});


// Veras bord 8 november: room A is published (revision 54 -> 58) while J08 keeps room B's config,
// and so its packageRevision. The reader follows the binding chain: the current package's
// roomGameConfigVersions[room] -> that config's packageRevision -> the bound package.
const boundMedia=(dealerId,eventId,n)=>{const id='20000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha256=n.toString(16).padStart(64,'0');
  return {id,sha256,size:4096,contentType:'video/mp4',pathname:`croupier/media/dealers/${dealerId}/review/uploads/${id}/${sha256}.mp4`,
    classification:{dealerId,eventId,kind:eventId.startsWith('speak.')?'speech':'idle',role:'standard',situation:eventId.startsWith('speak.')?'goodluck':'',
      label:`${dealerId} ${eventId}`,notes:'',compositing:{mode:'green-screen',threshold:.2,softness:.1,despill:0}}};};
const roomConfig=n=>'room-config-'+String(n).padStart(8,'0')+'-0000-4000-8000-000000000000';
// revisions: {revision: {bindings, label: dealer whose lane is renamed, replaced: dealers with a new speech clip, form(row)}}.
// laneDealers: each lane's allowed dealers; the first is the room's dealer. configs: version -> [roomId, packageRevision].
function boundFixture({revisions,configs,laneDealers={linnea:['linnea'],nora:['nora']}}){
  const scope={environment:'test',workspaceId:'croupier'},dealers=['linnea','nora'],all=new Map();
  const capture=({label=null,replaced=[]}={})=>{
    const media=dealers.flatMap((dealerId,index)=>[boundMedia(dealerId,'idle.ready',10*index+1),boundMedia(dealerId,'speak.goodluck',10*index+(replaced.includes(dealerId)?3:2))]);
    for(const row of media)all.set(row.id,row);
    let project=createSeedProject();for(const id of dealers)project=addDealer(project,id,id[0].toUpperCase()+id.slice(1));
    project.lanes=dealers.map(id=>({...defaultPresentationLane(id),id:'lane-'+id,dealers:[...laneDealers[id]],
      layers:{...defaultPresentationLane(id).layers,dealer:{enabled:true,default:laneDealers[id][0],allowed:[...laneDealers[id]]}},
      openclaw:{idle:'off',deal:'off',reveal:'off',speak:'off',probe:'off'},...(id===label?{label:'Ny sammansättning'}:{})}));
    for(const item of media)project.lines.find(line=>line.dealerId===item.classification.dealerId&&line.eventId===item.classification.eventId).variants[0].videoGenerationId=item.id;
    const inventory={families:[],videos:media.map(item=>({id:item.id,sha256:item.sha256,bytes:item.size,dealer:item.classification.dealerId,available:true,integrity:'verified',classification:clone(item.classification)}))};
    return {project,media,presentation:captureFrozenPresentation({snapshot:{projectDocument:{kind:'project',revision:project.revision,value:project},
      administrationDocument:{kind:'administration',revision:'admin-1',value:{rooms:[]}},mediaRows:media.map(item=>({...item,revision:'media-1'}))},
      inventory,selectedLaneIds:project.lanes.map(lane=>lane.id),requiredIdleDealerIds:dealers}).presentation};
  };
  const rooms=dealers.map((id,index)=>({schemaVersion:2,id:'room-'+'ab'[index],name:'Bord '+'AB'[index],operatorId:'north-id',presentationLaneId:'lane-'+id,gameLaneId:'portrait-'+id,state:'live'}));
  const admin={rooms,gameLane:'portrait-linnea',gameLanes:dealers.map(id=>({schemaVersion:1,id:'portrait-'+id,label:id,dealer:id,renderer:'portrait-video',mediaCollection:id+'-presentation'}))};
  const packages={},captured={};
  for(const [revision,spec] of Object.entries(revisions)){
    const value=captured[revision]=capture(spec);
    const row={...packageRow(scope,'north-id',Number(revision),value.presentation.lanes.map(lane=>lane.id),
      canonicalStudioJson({...withPackagePresentation({},value.presentation),...(spec.bindings?{roomGameConfigVersions:spec.bindings}:{})})),
      tables:canonicalStudioJson(rooms.map(room=>room.id)),rooms:canonicalStudioJson(rooms)};
    packages[revision]=spec.form?spec.form(row):row;
  }
  const latest=Math.max(...Object.keys(packages).map(Number)),heads=revisions[latest].bindings??{};
  const bodies=Object.fromEntries(Object.entries(configs).map(([version,[roomId,packageRevision]])=>[version,
    {configVersion:version,roomId,operatorId:'north-id',packageRevision,presentationLaneId:rooms.find(room=>room.id===roomId).presentationLaneId}]));
  const live={operator:operatorRow(scope,'north-id','north'),project:captured[latest].project,mediaRows:[...all.values()].map(item=>({id:item.id,record:clone(item)}))};
  const pool={async connect(){return {async query(text,values){
    if(text.startsWith('BEGIN')||text.startsWith('SET LOCAL'))return {rows:[],command:'BEGIN'};
    if(text==='COMMIT'||text==='ROLLBACK')return {rows:[],command:text};
    assert.deepEqual(values.slice(0,2),['test','croupier']);
    if(text.includes('operator-by-slug'))return {rows:values[2]==='north'?[clone(live.operator)]:[]};
    if(text.includes('current-package'))return {rows:[clone(packages[latest])]};
    if(text.includes('package-by-revision'))return {rows:packages[values[3]]?[clone(packages[values[3]])]:[]};
    if(text.includes('frozen-dealer:room-config'))return {rows:heads[values[2]]?[{version:heads[values[2]],body:canonicalStudioJson(bodies[heads[values[2]]])}]:[]};
    if(text.includes('frozen-dealer:administration'))return {rows:[{value:clone(admin)}]};
    if(text.includes('frozen-dealer:project'))return {rows:[{revision:live.project.revision,value:clone(live.project)}]};
    if(text.includes('frozen-dealer:media'))return {rows:clone(live.mediaRows)};
    throw Error('Unexpected SQL '+text);
  },release(){}};}};
  const served=[];
  const service=createFrozenDealerPresentationContext({readCurrentContext:createFrozenDealerContextReader({pool,scope}),readPresentation:readPackagePresentation,
    privateMedia:async(record,request)=>{served.push(record);return new Response(request.method==='HEAD'?null:'bytes',{headers:{ETag:`"sha256-${record.sha256}"`}});}});
  const speech=(revision,dealerId)=>captured[revision].media.find(row=>row.classification.dealerId===dealerId&&row.classification.kind==='speech');
  return {service,served,speech,context:{operatorSlug:'north',roomId:'room-b',packageRevision:7,dealerId:'nora'}};
}
const packageChanged=error=>error.statusCode===409&&error.code==='studio_presentation_idle_package_changed';
const videoUrl=(context,id)=>`https://game.example.invalid/api/presentation/registered-video/${context.operatorSlug}/${context.roomId}/${context.packageRevision}/${context.dealerId}/${id}`;
// Revision 8 publishes room A (renamed lane) and rebinds only A; B keeps its revision-7 config.
const neighbourPublication={revisions:{7:{bindings:{'room-a':roomConfig(1),'room-b':roomConfig(2)}},
  8:{label:'linnea',bindings:{'room-a':roomConfig(3),'room-b':roomConfig(2)}}},
  configs:{[roomConfig(1)]:['room-a',7],[roomConfig(2)]:['room-b',7],[roomConfig(3)]:['room-a',8]}};

test('a neighbour room bound to an older revision keeps its own speech and idle',async()=>{
  const f=boundFixture(neighbourPublication);
  const resolved=await f.service.resolve(f.context);
  assert.equal(resolved.context.packageRevision,7);assert.equal(resolved.dealer.id,'nora');
  assert.ok(resolved.records.length===2&&resolved.records.every(row=>row.classification.dealerId==='nora'));
  for(const url of [mediaUrl(f.context),videoUrl(f.context,f.speech(7,'nora').id)]){
    const response=await f.service.response(new Request(url));assert.equal(response.status,200,url);await response.body?.cancel();
  }
  assert.deepEqual(f.served.map(row=>row.pathname.split('/')[3]),['nora','nora']);
  // The speech paths (recorded clip and moving speech evidence) read these same resolved records.
  assert.match(f.service.publicVideo(resolved,f.speech(7,'nora').id).src,/\/registered-video\/north\/room-b\/7\/nora\//);
  assert.equal(f.service.publicVideo(resolved,f.speech(7,'linnea').id),null);
  // Room A's active config is bound to revision 8: its old revision is refused.
  await assert.rejects(f.service.resolve({operatorSlug:'north',roomId:'room-a',packageRevision:7,dealerId:'linnea'}),packageChanged);
  assert.equal((await f.service.resolve({...f.context,packageRevision:8})).context.packageRevision,8);
});

test('only the bound room dealer is served from the older revision, never another allowed dealer',async()=>{
  // Room B's lane allows [nora, linnea]; revision 8 replaces linnea's clip only, so B's own effect is unchanged.
  const f=boundFixture({...neighbourPublication,laneDealers:{linnea:['linnea'],nora:['nora','linnea']},
    revisions:{...neighbourPublication.revisions,8:{replaced:['linnea'],bindings:{'room-a':roomConfig(3),'room-b':roomConfig(2)}}}});
  assert.equal((await f.service.resolve(f.context)).context.packageRevision,7);
  const other={...f.context,dealerId:'linnea'};
  await assert.rejects(f.service.resolve(other),packageChanged);
  assert.equal((await f.service.response(new Request(videoUrl(other,f.speech(7,'linnea').id)))).status,409);
  assert.equal(f.served.length,0,'the replaced clip is never read');
});

test('an older revision is refused unless it is exactly the room active config binding',async()=>{
  const base={[roomConfig(1)]:['room-a',7],[roomConfig(2)]:['room-b',7]};
  const cases={
    // A -> B -> A: revision 9 restores B's original presentation (A's lane differs) and rebinds B there.
    restored:{revisions:{7:{bindings:{'room-a':roomConfig(1),'room-b':roomConfig(2)}},8:{label:'nora',bindings:{'room-a':roomConfig(1),'room-b':roomConfig(4)}},
      9:{label:'linnea',bindings:{'room-a':roomConfig(6),'room-b':roomConfig(5)}}},
      configs:{...base,[roomConfig(4)]:['room-b',8],[roomConfig(5)]:['room-b',9],[roomConfig(6)]:['room-a',9]}},
    // Republished with new language or limits: B's presentation is unchanged (A's lane is not), new config at revision 8.
    rebound:{revisions:{7:{bindings:{'room-a':roomConfig(1),'room-b':roomConfig(2)}},8:{label:'linnea',bindings:{'room-a':roomConfig(3),'room-b':roomConfig(4)}}},
      configs:{...base,[roomConfig(3)]:['room-a',8],[roomConfig(4)]:['room-b',8]}},
    // Changed presentation: J08 rebinds B to revision 8.
    changed:{revisions:{7:{bindings:{'room-a':roomConfig(1),'room-b':roomConfig(2)}},8:{label:'nora',bindings:{'room-a':roomConfig(1),'room-b':roomConfig(4)}}},
      configs:{...base,[roomConfig(4)]:['room-b',8]}},
    // No published game settings for B at all.
    unbound:{revisions:{7:{bindings:{'room-a':roomConfig(1)}},8:{label:'linnea',bindings:{'room-a':roomConfig(3)}}},
      configs:{...base,[roomConfig(3)]:['room-a',8]}},
  };
  for(const [name,spec] of Object.entries(cases)){
    const f=boundFixture(spec);
    await assert.rejects(f.service.resolve(f.context),packageChanged,name);
    assert.equal((await f.service.response(new Request(mediaUrl(f.context)))).status,409,name);
    assert.equal(f.served.length,0,name);
  }
});

test('a bound package the reader cannot project answers package_changed, not an outage',async()=>{
  const forms={
    rooms:row=>({...row,rooms:canonicalStudioJson(JSON.parse(row.rooms).map(room=>({...room,schemaVersion:1})))}),
    tables:row=>({...row,tables:'null'}),
    presentation:row=>({...row,branding:canonicalStudioJson({roomGameConfigVersions:JSON.parse(row.branding).roomGameConfigVersions})}),
  };
  for(const [name,form] of Object.entries(forms)){
    const f=boundFixture({...neighbourPublication,revisions:{...neighbourPublication.revisions,7:{...neighbourPublication.revisions[7],form}}});
    await assert.rejects(f.service.resolve(f.context),error=>packageChanged(error)||assert.fail(`${name}: ${error.statusCode} ${error.code}`));
  }
});
