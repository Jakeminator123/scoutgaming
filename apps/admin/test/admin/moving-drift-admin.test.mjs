import test from 'node:test';
import assert from 'node:assert/strict';
import {MOVING_WORKER_RELEASE,createMovingDriftAdminApi,movingDriftAdminConfiguration} from '../../lib/moving-drift-admin.mjs';
import {createStudioAdminApi} from '../../lib/studio-admin-api.mjs';
import {createNativeStudioRequestHandlers} from '../../lib/studio-native-runtime.mjs';
import {createMovingDriftController} from '../../../../services/game/speech/moving/moving-drift-controller.mjs';

const origin='https://studio.example.invalid',path='/admin-app/api/admin/moving-drift';
const scope={environment:'isolated-drift-api',workspaceId:'qa'};
const session={user:'Jakob',role:'admin',accountId:'fixture-owner',scope};
const profiles=[{id:'base',label:'Bas',dealerId:'dragan',endpointId:'private-endpoint-1',releaseDigest:'a'.repeat(64),bankHash:'b'.repeat(64)}];
const enabled={CROUPIER_STUDIO_MOVING_DRIFT_API:'1',CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:JSON.stringify(profiles)};
const stop=(extra={})=>({expectedRevision:0,commandId:'stop-1',mode:'off',...extra});
const request=(body,options={})=>new Request(origin+path,{method:body===undefined?'GET':'POST',
  ...(body===undefined?{}:{body:JSON.stringify(body)}),
  headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},...options});
function fixture(options={}) {
  let state=null,now=1792404000000,calls=0;
  let serial=Promise.resolve();
  const store={transact(work) {
    const result=serial.then(()=>{calls++;const next=work(structuredClone(state),now);state=structuredClone(next.state);return next.value;});
    serial=result.catch(()=>{});return result;
  }};
  const service=createMovingDriftAdminApi({scope,env:enabled,storeFactory:()=>store,...options.service});
  const api=createStudioAdminApi({authorize:()=>session,allowedOrigins:[origin],publicHosts:[new URL(origin).host],
    mutationTransaction:work=>work(),handlers:service.handlers,gates:service.gates,...options.api});
  return {api,service,store,get calls(){return calls;},get state(){return state;},advance(ms){now+=ms;}};
}

test('configuration is explicit, bounded and cannot enable runtime/provider capabilities',async()=>{
  assert.equal(movingDriftAdminConfiguration({}),null);
  assert.equal(movingDriftAdminConfiguration({...enabled,CROUPIER_STUDIO_MOVING_DRIFT_API:'true'}),null);
  const {dealerId:_dealer,...withoutDealer}=profiles[0],second={...profiles[0],id:'paow',dealerId:'paow',endpointId:'private-endpoint-2'};
  for(const raw of [undefined,'{}','null','invalid',' '.repeat(8193),
    JSON.stringify(Array(9).fill(profiles[0])),JSON.stringify([{...profiles[0],url:'private'}]),
    // Every profile names exactly one dealer, and dealers never share a profile ID or endpoint.
    JSON.stringify([withoutDealer]),JSON.stringify([{...profiles[0],dealerId:'Dragan'}]),JSON.stringify([{...profiles[0],dealerId:null}]),
    JSON.stringify([profiles[0],{...second,dealerId:'dragan'}]),JSON.stringify([profiles[0],{...second,endpointId:profiles[0].endpointId}]),
    JSON.stringify([profiles[0],{...second,id:profiles[0].id}])]) {
    assert.throws(()=>movingDriftAdminConfiguration({...enabled,CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:raw}),e=>e.code==='drift_invalid_configuration');
  }
  // An empty list is valid (11 Nov 2026: every endpoint may stand in the project document, dealers[].movingEndpoint).
  // Without a project reader this API offers only the variable's dealers, so it is then unconfigured (rows: below).
  assert.deepEqual(movingDriftAdminConfiguration({...enabled,CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:'[]'}),{profiles:[]});
  assert.equal(createMovingDriftAdminApi({scope,env:{...enabled,CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:'[]'}}).configured,false);
  let borrowed=0;
  const pool={connect(){borrowed++;throw Error('no network');}};
  const service=createMovingDriftAdminApi({pool,scope,env:enabled});
  assert.equal(service.configured,true);assert.equal(borrowed,0);
  const f=fixture();
  const response=await f.api.handle(request()),status=await response.json();
  assert.equal(response.status,200);assert.equal(status.desired.mode,'off');
  assert.equal(status.observed.status,'unknown');assert.equal(status.admission.allowed,false);
  assert.deepEqual(status.capabilities,{connected:false,allowedModes:['off'],reasonCode:'drift_runtime_unavailable'});
  assert.equal(status.cost.estimatedMicroUsd,null);
  for(const [mode,extra] of [['saving',{}],['warm',{durationSeconds:1800}]]) {
    const denied=await f.api.handle(request(stop({mode,profileId:'base',...extra})));
    assert.equal(denied.status,503);assert.equal((await denied.json()).code,'drift_runtime_unavailable');
  }
  assert.equal(f.state.revision,0);
});

test('configuration enforces the exact UTF-8 byte limit without a Node Buffer global',()=>{
  for(const label of ['Bas','Å😀漢']) {
    const configured=[{...profiles[0],label}],json=JSON.stringify(configured),bytes=Buffer.byteLength(json,'utf8');
    for(const limit of [8191,8192,8193]) {
      const raw=json+' '.repeat(limit-bytes);
      assert.equal(Buffer.byteLength(raw,'utf8'),limit);
      const previous=globalThis.Buffer;
      try {
        globalThis.Buffer=undefined;
        const parse=()=>movingDriftAdminConfiguration({...enabled,CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:raw});
        if(limit<=8192) assert.deepEqual(parse().profiles,configured);
        else assert.throws(parse,error=>error.code==='drift_invalid_configuration'&&error.statusCode===422);
      } finally {globalThis.Buffer=previous;}
    }
  }
});

test('unconfigured or invalid optional control plane leaves other Admin actions available',async()=>{
  for(const env of [{},{...enabled,CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:'bad'},
    {...enabled,CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:JSON.stringify([{...profiles[0],bankHash:'bad'}])}]) {
    const f=fixture({service:{env}});
    assert.equal(f.service.configured,false);assert.deepEqual(f.api.availableActions(session),[]);
    for(const req of [request(),request(stop())]) {
      const res=await f.api.handle(req);assert.equal(res.status,503);
      assert.deepEqual(await res.json(),{error:'Driftväljaren är inte tillgänglig.',code:'drift_api_unavailable'});
    }
    assert.equal(f.calls,0);
    const handlers=new Map([...f.service.handlers,['GET /admin-app/api/admin/players',()=>({players:[]})]]);
    const api=createStudioAdminApi({authorize:()=>session,allowedOrigins:[origin],publicHosts:[new URL(origin).host],
      handlers,gates:f.service.gates});
    const unrelated=await api.handle(new Request(origin+'/admin-app/api/admin/players'));
    assert.equal(unrelated.status,200);assert.deepEqual(await unrelated.json(),{players:[]});
  }
});

test('one configured dealer addresses that dealer slot with or without naming it',async()=>{
  const seen=[],store={transact:()=>assert.fail('construction reads no state')};
  const f=fixture({service:{storeFactory:options=>{seen.push(options);return store;}}});
  assert.equal(f.service.configured,true);
  assert.deepEqual(seen.map(({environmentId,dealerId})=>({environmentId,dealerId})),[{environmentId:scope.environment,dealerId:'dragan'}]);
  const one=fixture();
  for(const url of [origin+path,origin+path+'?dealerId=dragan']) {
    const response=await one.api.handle(new Request(url));
    assert.equal(response.status,200,url);assert.deepEqual((await response.json()).profiles,[{id:'base',label:'Bas'}]);
  }
  const saved=await one.api.handle(request(stop({dealerId:'dragan'})));
  assert.equal(saved.status,200);assert.equal((await saved.json()).revision,1);
  const unknown=await one.api.handle(new Request(origin+path+'?dealerId=paow'));
  assert.equal(unknown.status,422);
  assert.deepEqual(await unknown.json(),{error:'Dealern har ingen driftprofil för rörligt tal.',code:'drift_unknown_dealer'});
  assert.equal(one.state.revision,1);
});

test('several dealers: each request addresses the named dealer, and naming none is a clear 400',async()=>{
  const second={...profiles[0],id:'paow',label:'Paow',dealerId:'paow',endpointId:'private-endpoint-2',bankHash:'c'.repeat(64)};
  const stores=new Map(),states=new Map();
  const storeFactory=({dealerId})=>{
    const store={transact(work){const next=work(structuredClone(states.get(dealerId)??null),1792404000000);states.set(dealerId,structuredClone(next.state));return next.value;}};
    stores.set(dealerId,store);return store;
  };
  const env={...enabled,CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:JSON.stringify([profiles[0],second])};
  const f=fixture({service:{env,storeFactory}});
  assert.equal(f.service.configured,true);assert.deepEqual([...stores.keys()],['dragan','paow']);
  assert.ok(f.api.availableActions(session).includes('GET moving-drift'));
  for(const [dealerId,profile] of [['dragan',{id:'base',label:'Bas'}],['paow',{id:'paow',label:'Paow'}]]) {
    const response=await f.api.handle(new Request(origin+path+'?dealerId='+dealerId)),body=await response.json();
    assert.equal(response.status,200);assert.deepEqual(body.profiles,[profile]);
    assert.equal(JSON.stringify(body).includes('private-endpoint'),false);
  }
  const written=await f.api.handle(request(stop({dealerId:'paow'})));
  assert.equal(written.status,200);assert.equal((await written.json()).revision,1);
  assert.equal(states.get('paow').revision,1);assert.equal(states.get('dragan')?.revision??0,0);
  const required={error:'Välj vilken dealer taldriften gäller.',code:'drift_dealer_required'};
  for(const req of [request(),request(stop({commandId:'none'})),request(stop({commandId:'null',dealerId:null}))]) {
    const response=await f.api.handle(req);
    assert.equal(response.status,400);assert.deepEqual(await response.json(),required);
  }
  for(const req of [new Request(origin+path+'?dealerId=astrid'),request(stop({commandId:'other',dealerId:'astrid'})),
    request(stop({commandId:'typed',dealerId:['paow']}))]) {
    const response=await f.api.handle(req);
    assert.equal(response.status,422);assert.equal((await response.json()).code,'drift_unknown_dealer');
  }
  // Only ?dealerId= is a valid query; other names, extra keys and bad ids stay unrouted.
  for(const query of ['?profileId=paow','?dealerId=paow&x=1','?dealerId=Paow','?dealerId=']) {
    assert.equal((await f.api.handle(new Request(origin+path+query))).status,404,query);
  }
  // A write names its dealer in the body; the read query is not a write address.
  const queried=new Request(origin+path+'?dealerId=paow',{method:'POST',body:JSON.stringify(stop({commandId:'p'})),
    headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'}});
  assert.equal((await f.api.handle(queried)).status,404);
  assert.equal((await f.api.handle(request(stop({commandId:'q',dealerId:'paow'}),{}))).status,409);
  assert.equal(states.get('paow').revision,1);assert.equal(states.get('dragan')?.revision??0,0);
});

test('API returns explicit public fields, private headers and repeatable CAS command results',async()=>{
  const f=fixture();
  const initial=await f.api.handle(request());assert.equal(initial.headers.get('cache-control'),'private, no-store');
  assert.equal(initial.headers.get('x-content-type-options'),'nosniff');
  assert.match(initial.headers.get('content-type'),/^application\/json/);
  assert.ok(f.api.availableActions(session).includes('POST moving-drift'));
  const a=await f.api.handle(request(stop())),saved=await a.json();
  assert.equal(a.status,200);assert.equal(saved.revision,1);assert.equal(saved.observed.status,'unknown');
  assert.equal(saved.desired.mode,'off');assert.equal(saved.admission.allowed,false);
  assert.equal('nextAction' in saved,false);
  for(const privateValue of ['private-endpoint-1',profiles[0].releaseDigest,profiles[0].bankHash]) assert.equal(JSON.stringify(saved).includes(privateValue),false);
  const retry=await f.api.handle(request({mode:'off',commandId:'stop-1',expectedRevision:0}));
  assert.deepEqual(await retry.json(),saved);
  const conflict=await f.api.handle(request(stop({commandId:'stop-2'})));
  assert.equal(conflict.status,409);assert.equal((await conflict.json()).code,'drift_revision_conflict');
  const changed=await f.api.handle(request(stop({expectedRevision:1})));
  assert.equal(changed.status,409);assert.equal((await changed.json()).code,'drift_command_reused');
  const race=await Promise.all([f.api.handle(request(stop({expectedRevision:1,commandId:'race-a'}))),
    f.api.handle(request(stop({expectedRevision:1,commandId:'race-b'})))]);
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);assert.equal(f.state.revision,2);
});

test('N1 role, fresh session and configured workspace are checked before any state access',async()=>{
  for(const actor of [null,{...session,role:'partner-admin'},{...session,role:'player'},
    {...session,scope:{...scope,environment:'other'}},{...session,scope:{...scope,workspaceId:'other'}}]) {
    const f=fixture({api:{authorize:()=>actor}});
    for(const req of [request(),request(stop())]) assert.ok([401,403].includes((await f.api.handle(req)).status));
    assert.equal(f.calls,0);
  }
  let revoked=false;
  const f=fixture({api:{authorize:()=>revoked?{...session,role:'player'}:session,
    mutationTransaction:work=>{revoked=true;return work();}}});
  assert.equal((await f.api.handle(request(stop()))).status,403);
  assert.equal(f.calls,0);
});

test('exact routes, CSRF, JSON and forbidden observer/provider input fail without state changes',async()=>{
  const f=fixture();
  const cases=[
    [request(stop(),{headers:{origin:'https://evil.invalid','sec-fetch-site':'same-origin','content-type':'application/json'}}),403],
    [request(stop(),{headers:{origin,'sec-fetch-site':'cross-site','content-type':'application/json'}}),403],
    [request(stop(),{headers:{origin,'content-type':'application/json'}}),403],
    [request(stop(),{headers:{origin,'sec-fetch-site':'same-origin','content-type':'text/plain'}}),415],
    [request(stop(),{body:'{'}),400],
    [request(stop({actor:'admin'})),400],[request(stop({scope})),400],
    [request(stop({endpointId:'client-endpoint'})),422],[request(stop({observed:{status:'ready'}})),422],
    [request(stop({nextAction:{type:'apply'}})),422],[request(stop({endsAtMs:1799999999999})),422],
    [new Request(origin+path+'?profileId=base'),404],[new Request(origin+path+'/observe'),404],
    [new Request(origin+path,{method:'DELETE'}),405],
  ];
  for(const [req,status] of cases) assert.equal((await f.api.handle(req)).status,status,req.url);
  assert.equal(f.calls,0);
});

test('native request handler uses the same API in both documented basePath configurations',async()=>{
  for(const apiBase of ['/admin-app/api/admin','/api/admin']) {
    const f=fixture({api:{apiBase}});
    const handler=createNativeStudioRequestHandlers({configuration:()=>({allowedOrigins:[origin,'https://lab.example.invalid'],
      publicHosts:[new URL(origin).host,'lab.example.invalid'],apiBase,authBase:apiBase.replace('/admin','/auth')}),runtime:async()=>({api:f.api})});
    const url=origin+apiBase+'/moving-drift';
    const get=await handler.handleNativeAdmin(new Request(url));
    assert.equal(get.status,200);assert.equal((await get.json()).revision,0);
    const named=await handler.handleNativeAdmin(new Request(url+'?dealerId=dragan'));
    assert.equal(named.status,200);assert.equal((await named.json()).revision,0);
    const post=await handler.handleNativeAdmin(new Request(url,{method:'POST',body:JSON.stringify(stop()),
      headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'}}));
    assert.equal(post.status,200);assert.equal((await post.json()).revision,1);
    const cross=await handler.handleNativeAdmin(new Request(url,{headers:{'sec-fetch-site':'cross-site'}}));
    assert.equal(cross.status,403);
  }
});

test('unavailable schema/driver and private errors produce bounded public failures',async()=>{
  const f=fixture({service:{storeFactory:()=>({transact(){throw Object.assign(new Error('private host password'),{code:'42P01'});}})}});
  const error=await f.api.handle(request());
  assert.equal(error.status,500);assert.deepEqual(await error.json(),{error:'Request failed'});
  const unavailable=fixture({service:{pool:{async connect(){throw new Error('private password');}},storeFactory:undefined}});
  const response=await unavailable.api.handle(request(stop()));
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{error:'Driftläget kan inte läsas eller sparas just nu.',code:'drift_store_unavailable'});
  assert.equal(unavailable.calls,0);
});

test('a lost HTTP acknowledgement can be retried without advancing the durable command',async()=>{
  let lost=true;
  const f=fixture({api:{mutationTransaction:async work=>{
    const value=await work();if(lost){lost=false;throw Error('response_lost_fixture');}return value;
  }}});
  assert.equal((await f.api.handle(request(stop()))).status,500);assert.equal(f.state.revision,1);
  const retry=await f.api.handle(request(stop()));
  assert.equal(retry.status,200);assert.equal((await retry.json()).revision,1);
});

test('availableModes and admission come from the controller, never from command success',async()=>{
  const f=fixture({service:{controllerFactory:options=>createMovingDriftController({...options,capabilities:{connected:true}})}});
  const saved=await f.api.handle(request(stop({mode:'saving',profileId:'base'})));
  const status=await saved.json();assert.equal(saved.status,200);
  assert.equal(status.desired.mode,'saving');assert.equal(status.observed.status,'unknown');
  assert.equal(status.admission.allowed,false);assert.deepEqual(status.capabilities.allowedModes,['off','saving']);
  const warm=await f.api.handle(request({mode:'warm',expectedRevision:1,commandId:'warm-1',profileId:'base',durationSeconds:1800}));
  assert.equal(warm.status,409);assert.equal((await warm.json()).code,'drift_warm_unavailable');
});
test('Admin reports connected only from a fresh shared executor lease, and loses admission when it expires',async()=>{
  const f=fixture();
  const backend=createMovingDriftController({store:f.store,profiles,capabilities:{connected:true,requireExecutor:true}});
  const initial=await backend.status();
  const execution=await backend.claimExecution({holderId:'server-fixture',profileId:'base'});
  const observe=status=>backend.observe({revision:status.revision,operationId:status.operationId,execution,
    observedAtMs:status.serverNowMs,observedProfileIds:['base'],workers:[],queuedJobs:0,busyJobs:0,
    applied:{revision:status.revision,operationId:status.operationId,mode:status.desired.mode,profileId:status.desired.profileId,workersMin:0,workersMax:1}});
  await observe(initial);
  let response=await f.api.handle(request()),body=await response.json();
  assert.equal(body.capabilities.connected,true);assert.deepEqual(body.capabilities.allowedModes,['off','saving']);
  response=await f.api.handle(request({expectedRevision:0,commandId:'saving',mode:'saving',profileId:'base'}));
  assert.equal(response.status,200);const accepted=await response.json();
  await observe(accepted);
  response=await f.api.handle(request());body=await response.json();assert.equal(body.admission.allowed,true);
  assert.equal(JSON.stringify(body).includes(profiles[0].endpointId),false);
  f.advance(15001);
  response=await f.api.handle(request());body=await response.json();
  assert.equal(body.capabilities.connected,false);assert.equal(body.admission.allowed,false);
  assert.equal(body.observed.status,'unknown');
});

test('Admin catalog lists only dealers whose drift profile names a bank hash; ids only, never endpoints',async()=>{
  const {withMovingSpeechDealers}=await import('../../lib/studio-native-runtime.mjs');
  const paow={id:'paow',label:'Paow',dealerId:'paow',endpointId:'private-endpoint-2',releaseDigest:'a'.repeat(64),bankHash:'c'.repeat(64)};
  const env=list=>({CROUPIER_STUDIO_MOVING_DRIFT_API:'1',CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:JSON.stringify(list)});
  const read=async value=>withMovingSpeechDealers(async()=>({source:'registered',administration:{}}),value)();
  const both=await read(env([paow,...profiles]));
  assert.deepEqual(both.movingSpeech,{dealerIds:['dragan','paow']});assert.equal(both.source,'registered');
  assert.equal(JSON.stringify(both).includes('private-endpoint'),false);
  assert.deepEqual((await read(env([{...paow,bankHash:'pending'},...profiles]))).movingSpeech.dealerIds,['dragan']);
  for(const off of [{},{...enabled,CROUPIER_STUDIO_MOVING_DRIFT_API:'0'},{CROUPIER_STUDIO_MOVING_DRIFT_API:'1',CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:'not json'}])
    assert.deepEqual((await read(off)).movingSpeech.dealerIds,[]);
});

test('a "document" profile is a document bank slot: hash from the saved project per request, the engine catalogue, others unaffected',async()=>{
  const {createHash,randomUUID}=await import('node:crypto');
  const {movingDriftConfigurationWithBank,movingDriftDealerProfile}=await import('../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs');
  const sha=value=>createHash('sha256').update(value).digest('hex');
  const bankOf=(dealerId,bankHash,enabled=true)=>{const manifest=sha('manifest '+bankHash);
    return {schemaVersion:1,record:{provider:'vercel-blob',pathname:`croupier/media/dealers/${dealerId}/runtime/moving-bank/${randomUUID()}/${manifest}.json`,sha256:manifest,size:2048,contentType:'application/json'},
      bankHash,sourceSetSha256:sha('sources '+dealerId),enabled,jobId:null,builtAtMs:1_731_000_000_000};};
  const maud={id:'maud',label:'Maud',dealerId:'maud',endpointId:'private-endpoint-3',releaseDigest:'a'.repeat(64),bankHash:'document'};
  const vera={id:'vera',label:'Vera',dealerId:'vera',endpointId:'private-endpoint-4',releaseDigest:'a'.repeat(64),bankHash:'document'};
  const env={...enabled,CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:JSON.stringify([profiles[0],maud,vera])};
  let project={dealers:[{id:'maud',movingSpeech:bankOf('maud',sha('bank 1'))},{id:'vera'}]},reads=0;
  const built=[],states=new Map();
  const storeFactory=({dealerId})=>({transact(work){const next=work(structuredClone(states.get(dealerId)??null),1792404000000);states.set(dealerId,structuredClone(next.state));return next.value;}});
  const controllerFactory=options=>{built.push(options.profiles);return createMovingDriftController(options);};
  const f=fixture({service:{env,storeFactory,controllerFactory,readProject:async()=>{reads++;return {revision:'r',value:project};}}});
  assert.equal(f.service.configured,true);
  // Only the env bank is built at start; the document slot waits for a request.
  assert.deepEqual(built.map(list=>list.map(p=>p.dealerId)),[['dragan']]);assert.equal(reads,0);
  const get=dealerId=>f.api.handle(new Request(origin+path+'?dealerId='+dealerId));
  let response=await get('maud');
  assert.equal(response.status,200);assert.deepEqual((await response.json()).profiles,[{id:'maud',label:'Maud'}]);
  // The controller's catalogue is the engine's: the env profile with the document's hash.
  const engine=movingDriftDealerProfile(movingDriftConfigurationWithBank({profiles:[profiles[0],maud,vera]},'maud',sha('bank 1')),'maud');
  assert.deepEqual(built[1],[engine]);
  await get('maud');assert.equal(built.length,2,'the same bank reuses its controller');assert.equal(reads,2);
  const written=await f.api.handle(request(stop({dealerId:'maud'})));
  assert.equal(written.status,200);assert.equal(states.get('maud').revision,1);
  // Admin rebuilds the bank: the next request uses the new hash.
  project={dealers:[{id:'maud',movingSpeech:bankOf('maud',sha('bank 2'))},{id:'vera'}]};
  assert.equal((await get('maud')).status,200);assert.equal(built.at(-1)[0].bankHash,sha('bank 2'));
  // No document bank (Vera) or a disabled one: only that dealer is absent; Dragan still answers.
  for(const value of [project,{dealers:[{id:'maud',movingSpeech:bankOf('maud',sha('bank 2'),false)}]}]) {
    project=value;
    const dealerId=value.dealers.some(row=>row.id==='vera')?'vera':'maud';
    response=await get(dealerId);
    assert.equal(response.status,422);assert.equal((await response.json()).code,'drift_unknown_dealer');
  }
  assert.equal((await get('dragan')).status,200);
  // An unreadable project is a bounded 503 for the slot only.
  const down=fixture({service:{env,storeFactory,readProject:async()=>{throw Error('private down');}}});
  response=await down.api.handle(new Request(origin+path+'?dealerId=maud'));
  assert.equal(response.status,503);assert.equal((await response.json()).code,'drift_store_unavailable');
  assert.equal((await down.api.handle(new Request(origin+path+'?dealerId=dragan'))).status,200);
  // Several dealers still require a name; one slot alone is addressed without it.
  assert.equal((await f.api.handle(request())).status,400);
  const alone=fixture({service:{env:{...enabled,CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:JSON.stringify([maud])},storeFactory,
    readProject:async()=>({value:{dealers:[{id:'maud',movingSpeech:bankOf('maud',sha('bank 1'))}]}})}});
  assert.equal(alone.service.configured,true);assert.equal((await alone.api.handle(request())).status,200);
  // Without a project reader a slot is not offered (as before: no controller for a non-hex hash).
  assert.equal(fixture({service:{env:{...enabled,CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:JSON.stringify([maud])}}}).service.configured,false);
});

// 11 Nov 2026: a dealer's endpoint may stand only in its row (dealers[].movingEndpoint). This API resolves the profiles per
// request as the engine does (moving-speech-endpoints.mjs), so such a dealer can be set in Sparläge from Admin.
test('a dealer whose endpoint stands only in its row is offered with the engine\'s catalogue and connects; Maud and Vera unchanged',async()=>{
  const {createHash,randomUUID}=await import('node:crypto');
  const {movingDriftConfigurationWithBank,movingDriftDealerProfile}=await import('../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs');
  const {movingSpeechProfiles}=await import('../../../../packages/presentation/server/moving-speech-endpoints.mjs');
  const sha=value=>createHash('sha256').update(value).digest('hex'),now=1792404000000,release='f'.repeat(64);
  const bankOf=dealerId=>{const manifest=sha('manifest '+dealerId);
    return {schemaVersion:1,record:{provider:'vercel-blob',pathname:`croupier/media/dealers/${dealerId}/runtime/moving-bank/${randomUUID()}/${manifest}.json`,sha256:manifest,size:2048,contentType:'application/json'},
      bankHash:sha('bank '+dealerId),sourceSetSha256:sha('sources '+dealerId),enabled:true,jobId:null,builtAtMs:1_731_000_000_000};};
  const maud={id:'maud',label:'Maud',dealerId:'maud',endpointId:'endpointmaud01',releaseDigest:'a'.repeat(64),bankHash:'document'};
  const vera={id:'vera',label:'Vera',dealerId:'vera-v1',endpointId:'endpointvera01',releaseDigest:'a'.repeat(64),bankHash:'document'};
  const banks=Object.fromEntries(['maud','vera-v1','linnea'].map(id=>[id,bankOf(id)]));
  const place=endpointId=>({schemaVersion:1,endpointId,templateId:null,jobId:null,createdAtMs:1});
  const projectOf=(places={})=>({dealers:Object.entries(banks).map(([id,movingSpeech])=>({id,movingSpeech,...(places[id]?{movingEndpoint:places[id]}:{})}))});
  function setup({list=[maud,vera],places={},digest=release}={}) {
    let project=projectOf(places);
    const states=new Map(),built=new Map();
    const storeFactory=({dealerId})=>({transact(work){const next=work(structuredClone(states.get(dealerId)??null),now);states.set(dealerId,structuredClone(next.state));return next.value;}});
    const f=fixture({service:{env:{...enabled,CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:JSON.stringify(list)},releaseDigest:digest,storeFactory,
      controllerFactory:options=>{built.set(options.profiles[0].dealerId,options.profiles);return createMovingDriftController(options);},
      readProject:async()=>({value:project})}});
    const get=async dealerId=>{const response=await f.api.handle(new Request(origin+path+(dealerId?'?dealerId='+dealerId:'')));return {status:response.status,body:await response.json()};};
    // The engine's catalogue for a dealer (speech-startup.mjs): the same resolution with the engine's release, its bank filled in.
    const engine=dealerId=>movingDriftDealerProfile(movingDriftConfigurationWithBank(movingSpeechProfiles({configuration:{profiles:list},project,releaseDigest:release}).configuration,
      dealerId,banks[dealerId].bankHash),dealerId);
    // As the engine's executor once its lane has loaded the bank: a lease and a fresh observation on the dealer's drift row.
    const connect=async dealerId=>{
      const profile=engine(dealerId);
      const backend=createMovingDriftController({store:storeFactory({dealerId}),profiles:[profile],capabilities:{connected:true,requireExecutor:true}});
      const claim=await backend.claimExecution({holderId:'engine-1',profileId:profile.id});
      await backend.observe({execution:{holderId:'engine-1',fence:claim.fence},revision:claim.revision,operationId:claim.operationId,
        observedAtMs:now,busyJobs:0,queuedJobs:0,workers:[],observedProfileIds:[profile.id]});
    };
    const saving=commandId=>f.api.handle(request({expectedRevision:0,commandId,mode:'saving',profileId:'linnea',dealerId:'linnea'}));
    return {f,states,built,get,engine,connect,saving,setProject:value=>{project=value;}};
  }
  const asToday=dealerId=>[{...(dealerId==='maud'?maud:vera),bankHash:banks[dealerId].bankHash}];

  // Empty rows (production today): Maud and Vera have exactly their env profile with the document's bank; Linnea is not offered.
  const today=setup();
  for(const dealerId of ['maud','vera-v1']) {
    assert.equal((await today.get(dealerId)).status,200);assert.deepEqual(today.built.get(dealerId),asToday(dealerId));
  }
  assert.equal((await today.get('linnea')).body.code,'drift_unknown_dealer');
  assert.equal((await today.get()).status,400,'two dealers: the name is required, as before');

  // Linnea's endpoint only in her row: offered under a profile named after her, with the engine's catalogue.
  const placed=setup({places:{linnea:place('endpointlinnea1')}});
  let answer=await placed.get('linnea');
  assert.equal(answer.status,200);assert.deepEqual(answer.body.profiles,[{id:'linnea',label:'linnea'}]);
  assert.deepEqual(answer.body.capabilities.allowedModes,['off'],'Sparläge waits for the engine');
  assert.deepEqual(placed.built.get('linnea'),[placed.engine('linnea')]);
  assert.deepEqual(placed.built.get('linnea')[0],{id:'linnea',label:'linnea',dealerId:'linnea',endpointId:'endpointlinnea1',releaseDigest:release,bankHash:banks.linnea.bankHash});
  // The engine's lease connects her drift, and Sparläge is set in her own drift slot.
  await placed.connect('linnea');
  assert.deepEqual((await placed.get('linnea')).body.capabilities.allowedModes,['off','saving']);
  const saved=await placed.saving('saving-1');
  assert.equal(saved.status,200);assert.equal((await saved.json()).desired.mode,'saving');
  assert.equal(placed.states.get('linnea').revision,1);
  // Maud and Vera beside her: unchanged.
  for(const dealerId of ['maud','vera-v1']) {
    assert.equal((await placed.get(dealerId)).status,200);assert.deepEqual(placed.built.get(dealerId),asToday(dealerId));
    assert.equal(placed.states.get(dealerId).revision,0);
  }
  // A new endpoint in her row gets a new controller.
  placed.setProject(projectOf({linnea:place('endpointlinnea2')}));
  assert.equal((await placed.get('linnea')).status,200);assert.equal(placed.built.get('linnea')[0].endpointId,'endpointlinnea2');
  // A row that names Maud's endpoint gives Linnea no profile at all (the engine's rule); Maud keeps hers.
  placed.setProject(projectOf({linnea:place('endpointmaud01')}));
  assert.equal((await placed.get('linnea')).body.code,'drift_unknown_dealer');assert.equal((await placed.get('maud')).status,200);
  // An empty variable with a project reader: the row alone is offered, and addressed without a name.
  const alone=setup({list:[],places:{linnea:place('endpointlinnea1')}});
  assert.equal(alone.f.service.configured,true);
  assert.equal((await alone.get()).status,200);assert.equal((await alone.get('maud')).body.code,'drift_unknown_dealer');
  // Should Admin's release ever differ from the engine's, the row dealer only stays unconnected: Sparläge is refused.
  const other=setup({places:{linnea:place('endpointlinnea1')},digest:'9'.repeat(64)});
  await other.get('linnea');await other.connect('linnea');
  assert.deepEqual((await other.get('linnea')).body.capabilities.allowedModes,['off']);
  assert.equal((await other.saving('saving-2')).status,503);
  // The default release is the GPU worker's own (services/moving-gpu-worker/release.json).
  assert.match(MOVING_WORKER_RELEASE,/^[a-f0-9]{64}$/);
});
