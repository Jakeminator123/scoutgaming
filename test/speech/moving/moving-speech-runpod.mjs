import test from 'node:test';
import assert from 'node:assert/strict';
import {createMovingSpeechRunPod,createMovingRunPodControlPlane as controlPlaneFor} from '../../../services/game/speech/moving/moving-speech-runpod.mjs';
import {verifyMovingCapacity} from '../../../services/game/speech/moving/moving-speech-capacity.mjs';
const image='ghcr.io/jakeminator123/moving-gpu-worker@sha256:'+'a'.repeat(64);
const endpoint={id:'owned123',workersMin:0,workersMax:1,idleTimeout:5,executionTimeoutMs:180000,gpuCount:1,version:0,workers:[],templateId:'template123',template:{id:'template123',imageName:image}};
// REST v1 fallback (CROUPIER_MOVING_SPEECH_RUNPOD_API=v1); no shared receipt, so each release() reads anew.
const create=(fetchImpl)=>createMovingSpeechRunPod({endpointId:'owned123',apiKey:'test-credential',expectedImage:image,fetchImpl,receiptMaxAgeMs:0,
  controlPlane:controlPlaneFor({apiKey:'test-credential',api:'v1',fetchImpl,budgetPerMinute:180,observationBudgetPerMinute:0})});
test('fresh endpoint gates pin owned digest, minimum 0|1, maximum one and actual worker version',async()=>{
  let data=structuredClone(endpoint);
  const client=create(async(url,opts)=>{assert.ok(url.endsWith('includeWorkers=true') || url==='https://rest.runpod.io/v1/templates/template123');assert.equal(opts.redirect,'error');return Response.json(url.includes('/templates/')?endpoint.template:data);});
  assert.equal((await client.release()).workers.endpointVersion,0);
  data.workers=[{imageName:image,slsVersion:0}];assert.equal((await client.release()).workers.workers[0].isStale,false);
  for(const change of [{workersMin:2},{workersMin:null},{workersMax:2},{idleTimeout:undefined},{idleTimeout:null},{idleTimeout:-1},{idleTimeout:61},{executionTimeoutMs:600000},{template:{imageName:'other'}},{workers:[{image:image,slsVersion:1}]}]){
    data={...structuredClone(endpoint),...change};await assert.rejects(client.release());
  }
});

test('release records the bounded paid idle tail and exact live pod without calling it drained',async()=>{
  const data={...structuredClone(endpoint),idleTimeout:60,
    workers:[{id:'live-owned',imageName:image,slsVersion:0,desiredStatus:'RUNNING'}]};
  const client=create(async url=>Response.json(url.includes('/templates/')?endpoint.template:data));
  const saved=await client.release();
  assert.equal(saved.capacity.idleTimeout,60);assert.equal(saved.capacity.workersMin,0);
  assert.equal(saved.capacity.activePods[0].id,'live-owned');assert.equal(saved.capacity.activePods[0].state,'active');
});
test('lost paid submission is not retried; job policy remains bounded',async()=>{
  let calls=0,sent;
  const client=create(async(url,opts)=>{calls++;sent={url,body:JSON.parse(opts.body)};throw Error('lost response');});
  await assert.rejects(client.submit({input:{binding:{}}}));assert.equal(calls,1);
  assert.deepEqual(sent.body.policy,{executionTimeout:180000,ttl:540000});
  assert.equal(sent.url,'https://api.runpod.ai/v2/owned123/run');
});
test('another job cannot release the admitted job, and health failures are not zero workers',async()=>{
  let data={id:'other',status:'COMPLETED'};const client=create(async()=>Response.json(data));
  await assert.rejects(client.status({jobId:'ours'}),/job_mismatch/);await assert.rejects(client.cancel({jobId:'ours'}),/job_mismatch/);
  data={id:'ours',status:'COMPLETED'};assert.equal((await client.status({jobId:'ours'})).status,'COMPLETED');
  data=health();
  assert.deepEqual(await client.workerState(),{workers:0,busy:0,available:0,unhealthy:0,cached:{idle:0,ready:0},
    scaledDown:{idle:0,initializing:0,throttled:0},raw:health()});
  delete data.workers.ready;await assert.rejects(client.workerState(),/state_unknown/);
  data=health();delete data.jobs;await assert.rejects(client.workerState(),/state_unknown/);
  data=health();delete data.jobs.inProgress;await assert.rejects(client.workerState(),/state_unknown/);
});

const health=(workers={},jobs={})=>({workers:{idle:0,running:0,initializing:0,ready:0,throttled:0,unhealthy:0,...workers},
  jobs:{completed:0,failed:0,inProgress:0,inQueue:0,retried:0,...jobs}});
const drained=state=>state.workers===0&&state.busy===0&&state.available===0;

test('real provider adapter corroborates the observed cold EXITED plus initializing=1 shape before admission',async()=>{
  for(const stale of [false,true]) {
    const calls=[],data={...endpoint,idleTimeout:60,version:1};delete data.workers;
    const client=create(async(url,opts)=>{
      calls.push(url);assert.equal(opts.method,'GET');assert.equal(opts.body,undefined);
      if(url.includes('/endpoints/'))return Response.json(data);
      if(url.includes('/templates/'))return Response.json(endpoint.template);
      if(url.includes('/pods?'))return Response.json([{id:'cached123',endpointId:'owned123',templateId:'template123',
        imageName:image,slsVersion:stale?0:1,desiredStatus:'EXITED'}]);
      assert.equal(url,'https://api.runpod.ai/v2/owned123/health');return Response.json(health({initializing:1}));
    });
    const release=await client.release(),state=await client.workerState();
    const proof={schemaVersion:1,release,health:state.raw,observedAtMs:Date.now()};
    if(stale)assert.throws(()=>verifyMovingCapacity(proof,{endpointId:'owned123'}),/capacity_unverified/);
    else {const verified=verifyMovingCapacity(proof,{endpointId:'owned123'});assert.equal(verified.mode,'cold');assert.equal(verified.workerId,null);}
    assert.equal(calls.length,4,'one set of GET observations, no job submission or retry');
  }
});

test('health classifies scaled-down slots as free capacity and running or unhealthy as occupied',async()=>{
  let data;const client=create(async()=>Response.json(data));
  // Keep generic health classification separate from moving admission and billing.
  data=health({idle:1,initializing:1,throttled:1});
  assert.deepEqual(await client.workerState(),{workers:0,busy:0,available:0,unhealthy:0,cached:{idle:1,ready:0},
    scaledDown:{idle:1,initializing:1,throttled:1},raw:data});
  data=health({running:1},{inQueue:1});
  assert.deepEqual(await client.workerState(),{workers:1,busy:2,available:1,unhealthy:0,cached:{idle:0,ready:0},
    scaledDown:{idle:0,initializing:0,throttled:0},raw:data});
  data=health({running:1},{inProgress:1});
  const processing=await client.workerState();assert.equal(processing.busy,1);assert.equal(processing.available,0);assert.equal(drained(processing),false);
  data=health({unhealthy:1});
  const unhealthy=await client.workerState();assert.equal(unhealthy.workers,1);assert.equal(drained(unhealthy),false);
  for(const bad of [{idle:-1},{running:'1'},{ready:1.5}]){data=health(bad);await assert.rejects(client.workerState(),/state_unknown/);}
  for(const bad of [{inProgress:-1},{inQueue:'0'}]){data=health({},bad);await assert.rejects(client.workerState(),/state_unknown/);}
});

test('a cached ready slot left by an earlier session counts as drained so reservation and recovery proceed',async()=>{
  let data;const client=create(async()=>Response.json(data));
  // After a job completes and the worker scales down, the provider keeps the
  // image cached and reports the slot as idle and ready. Nothing is started.
  data=health({idle:1,ready:1});
  const cached=await client.workerState();
  assert.equal(drained(cached),true);assert.deepEqual(cached.cached,{idle:1,ready:1});assert.deepEqual(cached.raw,data);
  // The same slot once started is running again and blocks until it drains.
  data=health({running:1,ready:1});
  const started=await client.workerState();assert.equal(started.busy,1);assert.equal(drained(started),false);
  // A ready counter that exceeds the started workers never blocks on its own.
  data=health({ready:3});assert.equal(drained(await client.workerState()),true);
  // Unhealthy beside a cached slot is still uncertain and blocks.
  data=health({idle:1,ready:1,unhealthy:1});assert.equal(drained(await client.workerState()),false);
});

test('queued or in-progress jobs prevent drain even before a worker is reported',async()=>{
  for(const jobs of [{inQueue:1},{inProgress:1},{inProgress:2,inQueue:1}]){
    const data=health({idle:1,ready:1},jobs),client=create(async()=>Response.json(data));
    const state=await client.workerState();
    assert.equal(drained(state),false,JSON.stringify(jobs));
    assert.ok(state.busy>0);assert.deepEqual(state.raw,data);
  }
});

test('worker records: RUNNING occupies the GPU, EXITED is a free cached slot, unknown status counts as occupied',async()=>{
  const running={id:'w1',imageName:image,slsVersion:0,desiredStatus:'RUNNING'},exited={id:'w2',imageName:image,slsVersion:0,desiredStatus:'EXITED'};
  let data={...structuredClone(endpoint),workers:[running,exited]};
  const client=create(async url=>Response.json(url.includes('/templates/')?endpoint.template:data));
  // The stopped trial on 2026-10-17 saw exactly this shape with max1 and failed on record count.
  let receipt=await client.release();
  assert.deepEqual(receipt.workers.counts,{active:1,scaledDown:1,terminated:0,total:2});
  assert.deepEqual(receipt.workers.workers.map(w=>w.state),['active','scaled-down']);
  data={...structuredClone(endpoint),workers:[running,{...running,id:'w3'}]};
  await assert.rejects(client.release(),/moving_runpod_active_workers_exceeded/);
  data={...structuredClone(endpoint),workers:[exited,{...exited,id:'w3'},{...exited,id:'w4'}]};
  receipt=await client.release();assert.equal(receipt.workers.counts.scaledDown,3);
  data={...structuredClone(endpoint),workers:[exited,{...exited,id:'w3'},{...exited,id:'w4'},{...exited,id:'w5'}]};
  await assert.rejects(client.release(),/moving_runpod_workers_unknown/);
  data={...structuredClone(endpoint),workers:[{...exited,desiredStatus:'PAUSED'},running]};
  await assert.rejects(client.release(),/moving_runpod_active_workers_exceeded/);
  data={...structuredClone(endpoint),workers:[{...exited,desiredStatus:'TERMINATED'},running]};
  receipt=await client.release();assert.deepEqual(receipt.workers.counts,{active:1,scaledDown:0,terminated:1,total:2});
});

test('outdated image or version fails only for records that occupy a GPU',async()=>{
  let data;const client=create(async url=>Response.json(url.includes('/templates/')?endpoint.template:data));
  data={...structuredClone(endpoint),version:3,workers:[{id:'old',imageName:image,slsVersion:2,desiredStatus:'EXITED'}]};
  const receipt=await client.release();
  assert.deepEqual(receipt.workers.workers,[{image,version:2,isStale:true,state:'scaled-down'}]);
  data={...structuredClone(endpoint),version:3,workers:[{id:'old',imageName:image,slsVersion:2,desiredStatus:'RUNNING'}]};
  await assert.rejects(client.release(),/moving_worker_release_mismatch/);
  data={...structuredClone(endpoint),version:3,workers:[{id:'old',imageName:'foreign-image',slsVersion:3,desiredStatus:'RUNNING'}]};
  await assert.rejects(client.release(),/moving_worker_release_mismatch/);
  data={...structuredClone(endpoint),version:3,workers:[{id:'old',imageName:'foreign-image',slsVersion:3,desiredStatus:'EXITED'}]};
  assert.equal((await client.release()).workers.workers[0].isStale,true);
  for(const version of [undefined,null,-1,'0']){data={...structuredClone(endpoint),version,workers:[]};await assert.rejects(client.release(),/moving_runpod_workers_unknown/);}
});


test('omitted workers needs a fresh empty pods read scoped to the exact endpoint on every release',async()=>{
  const data=structuredClone(endpoint);delete data.workers;
  const calls=[];const client=create(async(url,opts)=>{
    calls.push(url);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');
    if(url.includes('/endpoints/'))return Response.json(data);
    if(url==='https://rest.runpod.io/v1/templates/template123')return Response.json(endpoint.template);
    assert.equal(url,'https://rest.runpod.io/v1/pods?endpointId=owned123&includeWorkers=true');return Response.json([]);
  });
  for(let i=0;i<2;i++){
    const receipt=await client.release();assert.deepEqual(receipt.workers.workers,[]);
    assert.equal(receipt.workersCorroboration.source,'owned-endpoint-pods');assert.equal(receipt.workersCorroboration.endpointId,'owned123');
    assert.equal(receipt.workersCorroboration.count,0);assert.ok(Number.isSafeInteger(receipt.workersCorroboration.observedAtMs));
    assert.equal(calls.length,(i+1)*3);
  }
  assert.equal(Object.hasOwn(data,'workers'),false);
});

test('omitted workers with live malformed or failed pods never produces a release receipt',async()=>{
  const data=structuredClone(endpoint);delete data.workers;
  for(const pods of [[{id:'some-worker'}],null,{},'unknown']){
    let calls=0;const client=create(async url=>{calls++;return Response.json(url.includes('/endpoints/')?data:pods);});
    await assert.rejects(client.release(),/moving_runpod_workers_unknown/);assert.equal(calls,2);
  }
  for(const failure of ['network','http','invalid-json']){
    let calls=0;const client=create(async url=>{
      calls++;if(url.includes('/endpoints/'))return Response.json(data);
      if(failure==='network')throw Error('network unavailable');
      return new Response(failure==='invalid-json'?'not-json':null,{status:failure==='http'?503:200});
    });
    await assert.rejects(client.release());assert.equal(calls,2);
  }
});

test('explicit null or malformed workers and wrong endpoint identity never trigger the fallback',async()=>{
  for(const change of [{workers:null},{workers:{}},{workers:'unknown'},{id:'other123',workers:undefined}]){
    let calls=0;const data={...structuredClone(endpoint),...change};
    const client=create(async url=>{calls++;assert.ok(url.includes('/endpoints/'));return Response.json(data);});
    await assert.rejects(client.release(),/moving_runpod_limits_changed/);assert.equal(calls,1);
  }
  let calls=0;const client=create(async url=>{calls++;return Response.json(url.includes('/templates/')?endpoint.template:endpoint);});
  const receipt=await client.release();assert.equal(calls,2);assert.equal(receipt.workersCorroboration,undefined);
});

test('cancellation propagates to the omitted-workers corroboration request',async()=>{
  const data=structuredClone(endpoint);delete data.workers;
  const abort=new AbortController();let calls=0;
  const client=create(async(url,opts)=>{
    calls++;if(url.includes('/endpoints/'))return Response.json(data);
    abort.abort();assert.equal(opts.signal.aborted,true);opts.signal.throwIfAborted();
  });
  await assert.rejects(client.release({signal:abort.signal}),error=>error.name==='AbortError');assert.equal(calls,2);
});


test('partial embedded template uses a fresh full GET with exact template ID and image',async()=>{
  for(const embedded of [undefined,{}, {id:'template123'}, {imageName:image}]){
    const data=structuredClone(endpoint);if(embedded===undefined)delete data.template;else data.template=embedded;
    let reads=0;const client=create(async(url,opts)=>{
      assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');
      if(url.includes('/endpoints/'))return Response.json(data);
      assert.equal(url,'https://rest.runpod.io/v1/templates/template123');reads++;return Response.json(endpoint.template);
    });
    const result=await client.release();await client.release();assert.equal(reads,2);
    assert.equal(result.endpoint.image,image);assert.equal(result.templateCorroboration.templateId,'template123');
    assert.equal(result.templateCorroboration.source,'full-template');
  }
});

test('partial template handling never hides explicit conflicts or missing full template proof',async()=>{
  for(const [embedded,full] of [[{id:'foreign-template'},endpoint.template],[{imageName:'untrusted:latest'},endpoint.template],
    [null,endpoint.template],[[],endpoint.template],[{},{}],[{},null],[{},{id:'foreign-template',imageName:image}],
    [{},{id:'template123',imageName:'untrusted:latest'}]]){
    const data={...structuredClone(endpoint),template:embedded};
    const client=create(async url=>Response.json(url.includes('/endpoints/')?data:full));
    await assert.rejects(client.release(),/moving_runpod_template_unverified/);
  }
  for(const templateId of [undefined,null,'../foreign']){
    let calls=0;const client=create(async()=>{calls++;return Response.json({...endpoint,templateId});});
    await assert.rejects(client.release(),/moving_runpod_template_unverified/);assert.equal(calls,1);
  }
});

test('failure or cancellation of full template read cannot produce a release receipt',async()=>{
  for(const kind of ['http','network','abort']){
    const abort=new AbortController();let calls=0;
    const client=create(async(url,opts)=>{
      calls++;if(url.includes('/endpoints/'))return Response.json(endpoint);
      if(kind==='http')return new Response(null,{status:503});
      if(kind==='abort'){abort.abort();assert.equal(opts.signal.aborted,true);opts.signal.throwIfAborted();}
      throw Error('unavailable');
    });
    await assert.rejects(client.release({signal:abort.signal}));assert.equal(calls,2);
  }
});

const fallbackPod=(changes={})=>({id:'worker123',endpointId:'owned123',templateId:'template123',image,slsVersion:0,...changes});
function fallbackClient({pods=[fallbackPod()],change={},full=endpoint.template}={}) {
  const data={...structuredClone(endpoint),...change};delete data.workers;
  const calls=[];const client=create(async(url,options)=>{
    calls.push(url);assert.equal(options.method,'GET');assert.equal(options.redirect,'error');
    if(url==='https://rest.runpod.io/v1/endpoints/owned123?includeTemplate=true&includeWorkers=true')return Response.json(data);
    if(url==='https://rest.runpod.io/v1/templates/template123')return Response.json(full);
    assert.equal(url,'https://rest.runpod.io/v1/pods?endpointId=owned123&includeWorkers=true');return Response.json(pods);
  });
  return {client,calls,data,pods};
}
test('omitted workers accepts a fresh owned live pod without submitting a job',async()=>{
  const f=fallbackClient();
  for(let i=0;i<2;i++){
    const receipt=await f.client.release();
    assert.deepEqual(receipt.workers.workers,[{image,version:0,isStale:false,state:'unknown'}]);
    assert.equal(receipt.workersCorroboration.count,1);assert.equal(f.calls.length,(i+1)*3);
  }
  f.pods[0].slsVersion=1;await assert.rejects(f.client.release(),/moving_worker_release_mismatch/);
});
test('live fallback refuses unknown foreign or malformed pod ownership',async()=>{
  for(const pod of [null,[],{},fallbackPod({id:123456}),fallbackPod({endpointId:undefined}),fallbackPod({endpointId:'foreign123'}),
    fallbackPod({templateId:undefined}),fallbackPod({templateId:'foreign123'})]){
    const f=fallbackClient({pods:[pod]});await assert.rejects(f.client.release(),/moving_runpod_workers_unknown/);
  }
});
test('live fallback retains exact image version and full template release gates',async()=>{
  for(const pod of [fallbackPod({image:undefined}),fallbackPod({image:'foreign-image'}),fallbackPod({image:null,imageName:image}),
    fallbackPod({imageName:'foreign-image'}),fallbackPod({slsVersion:null}),fallbackPod({slsVersion:'0'}),fallbackPod({slsVersion:1})]){
    await assert.rejects(fallbackClient({pods:[pod]}).client.release(),/moving_worker_release_mismatch/);
  }
  for(const change of [{version:null},{version:'0'},{version:-1}])await assert.rejects(fallbackClient({change}).client.release());
  for(const full of [null,{}, {id:'foreign123',imageName:image},{id:'template123',imageName:'foreign-image'}]){
    await assert.rejects(fallbackClient({full}).client.release(),/moving_runpod_template_unverified/);
  }
  const pod=fallbackPod({imageName:image});delete pod.image;
  assert.equal((await fallbackClient({pods:[pod]}).client.release()).workers.workers.length,1);
});
test('fallback cannot admit a stopped endpoint or multiple workers beyond max1',async()=>{
  for(const pods of [[],[fallbackPod()]]){
    const f=fallbackClient({pods,change:{workersMax:0}});await assert.rejects(f.client.release(),/moving_runpod_limits_changed/);
    assert.equal(f.calls.length,1);
  }
  await assert.rejects(fallbackClient({pods:[fallbackPod(),fallbackPod({id:'worker456'})]}).client.release(),/moving_runpod_active_workers_exceeded/);
});
test('live fallback keeps one running worker admissible beside a cached scaled-down slot',async()=>{
  const f=fallbackClient({pods:[fallbackPod({desiredStatus:'RUNNING'}),fallbackPod({id:'worker456',desiredStatus:'EXITED'})]});
  const receipt=await f.client.release();
  assert.deepEqual(receipt.workers.counts,{active:1,scaledDown:1,terminated:0,total:2});assert.equal(receipt.workersCorroboration.count,2);
  // An outdated cached slot is tolerated; an outdated running worker is not.
  assert.equal((await fallbackClient({pods:[fallbackPod({id:'worker456',desiredStatus:'EXITED',slsVersion:0}),fallbackPod({desiredStatus:'RUNNING'})],change:{version:0}}).client.release()).workers.counts.active,1);
  const stale=fallbackClient({pods:[fallbackPod({id:'worker456',desiredStatus:'EXITED',slsVersion:4})]});
  assert.equal((await stale.client.release()).workers.workers[0].isStale,true);
  await assert.rejects(fallbackClient({pods:[fallbackPod({desiredStatus:'RUNNING',slsVersion:4})]}).client.release(),/moving_worker_release_mismatch/);
  // Ownership and a numeric version are still required for every record.
  await assert.rejects(fallbackClient({pods:[fallbackPod({desiredStatus:'EXITED',endpointId:'foreign123'})]}).client.release(),/moving_runpod_workers_unknown/);
  await assert.rejects(fallbackClient({pods:[fallbackPod({desiredStatus:'EXITED',slsVersion:null})]}).client.release(),/moving_worker_release_mismatch/);
});


// ---- Management API v2 (default) with the shared, rate-limit-aware control plane ----
const {createMovingRunPodControlPlane,parseRunPodRetryAfterMs,parseRunPodRateLimitPolicy,
  MOVING_RUNPOD_CONTROL_BUDGET_PER_MINUTE,MOVING_RUNPOD_OBSERVATION_BUDGET_PER_MINUTE}=await import('../../../services/game/speech/moving/moving-speech-runpod.mjs');
const {createMovingDriftObserver}=await import('../../../services/game/speech/moving/moving-drift-observer.mjs');
const {movingDriftObservationIntervalMs}=await import('../../../services/game/speech/moving/moving-drift-executor.mjs');
// Shapes read from the engine's account on 7 November 2026 (GET /v2/serverless/{id}
// and .../workers); identifiers replaced. `workers` and `timeout` are the schema's.
const v2Endpoint={args:'{}',createdAt:'2026-11-07T05:05:54.384Z',dataCenterIds:[],disk:30,env:{MOVING_CALLBACK_ORIGIN:'https://croupier-v3.onrender.com'},
  flashboot:'FLASHBOOT',gpu:{allowedCudaVersions:[],count:1,minCudaVersion:'12.0',pools:['ADA_24','AMPERE_48']},id:'owned123',image,
  mounts:{global:[],network:[]},name:'scoutgaming-moving-fixture',networkVolumes:[],ports:['8888/http','22/tcp'],registry:'registryfixture',
  workers:{min:0,max:1,idleTimeout:5},timeout:180000};
const v2Worker=(changes={})=>({dataCenterId:'US-NC-1',gpuCount:1,gpuTypeId:'NVIDIA GeForce RTX 4090',id:'worker123',image,isStale:false,
  startedAt:'2026-11-07T05:05:55.587Z',status:'RUNNING',version:4,...changes});
const management=url=>url.startsWith('https://api.runpod.io/');
function v2Fixture({ids=['owned123'],...options}={}) {
  let time=100000;const calls=[],events=[];
  const state=Object.fromEntries(ids.map(id=>[id,{endpoint:{...structuredClone(v2Endpoint),id},
    list:{endpointVersion:4,summary:{idle:0,initializing:0,running:0,throttled:0,total:0,unhealthy:0},workers:[]}}]));
  const fixture={time:()=>time,advance:ms=>{time+=ms;},calls,healthCalls:[],events,state,respond:null,health:null,tickPerCall:0};
  const fetchImpl=async(url,options)=>{
    time+=fixture.tickPerCall;(management(url)?calls:fixture.healthCalls).push({url,at:time});assert.equal(options.method,'GET');assert.equal(options.redirect,'error');
    assert.equal(options.headers.authorization,'Bearer test-credential');
    if(fixture.respond&&management(url)){const response=await fixture.respond(url);if(response)return response;}
    const match=/^https:\/\/api\.runpod\.io\/v2\/serverless\/([a-z0-9]+)(\/workers)?$/.exec(url);
    if(match)return Response.json(match[2]?state[match[1]].list:state[match[1]].endpoint);
    const health=/^https:\/\/api\.runpod\.ai\/v2\/([a-z0-9]+)\/health$/.exec(url);
    assert.ok(health,'unexpected '+url);
    const listed=state[health[1]].list.workers;
    return Response.json(fixture.health?.(health[1])??{workers:{idle:listed.filter(w=>w.status==='IDLE').length,
      running:listed.filter(w=>w.status==='RUNNING').length,initializing:0,ready:listed.filter(w=>w.status==='IDLE').length,throttled:0,unhealthy:0},
    jobs:{completed:0,failed:0,inProgress:0,inQueue:0,retried:0}});
  };
  fixture.controlPlane=createMovingRunPodControlPlane({apiKey:'test-credential',fetchImpl,now:()=>time,random:()=>0,
    log:event=>events.push(event),...options});
  fixture.client=(endpointId=ids[0])=>createMovingSpeechRunPod({endpointId,apiKey:'test-credential',expectedImage:image,
    fetchImpl,now:()=>time,controlPlane:fixture.controlPlane});
  fixture.managementCalls=()=>calls.filter(call=>management(call.url));
  return fixture;
}
const proofOf=async(client,now)=>{const release=await client.release(),state=await client.workerState();
  return {schemaVersion:1,observedAtMs:now,release,health:state.raw};};

test('v2 reads the serverless endpoint and its workers on api.runpod.io/v2 and keeps every release gate',async()=>{
  const f=v2Fixture(),receipt=await f.client().release();
  assert.deepEqual(f.calls.map(call=>call.url),['https://api.runpod.io/v2/serverless/owned123/workers','https://api.runpod.io/v2/serverless/owned123']);
  assert.equal(receipt.endpoint.image,image);assert.equal(receipt.workers.endpointVersion,4);
  assert.deepEqual({...receipt.capacity,activePods:undefined},{workersMin:0,workersMax:1,idleTimeout:5,executionTimeoutMs:180000,gpuCount:1,activePods:undefined});
  assert.deepEqual(receipt.configCorroboration,{source:'endpoint-config',endpointId:'owned123',endpointVersion:4,observedAtMs:100000});
  assert.deepEqual(receipt.workersCorroboration,{source:'endpoint-workers',endpointId:'owned123',observedAtMs:100000,count:0,startedCounters:{running:0,initializing:0,throttled:0,startedThrottled:0}});
  assert.equal(receipt.templateCorroboration,undefined);assert.equal(receipt.capacity.templateId,undefined);
  const limits=[{workers:{min:2,max:1,idleTimeout:5}},{workers:{min:0,max:2,idleTimeout:5}},{workers:{min:0,max:1}},
    {workers:{min:0,max:1,idleTimeout:null}},{workers:{min:0,max:1,idleTimeout:-1}},{workers:{min:0,max:1,idleTimeout:61}},
    {workers:null},{timeout:600000},{timeout:undefined},{timeout:500},{gpu:{count:2}},{gpu:null},{type:'LOAD_BALANCER'},{id:'other123'}];
  for(const change of limits){
    const g=v2Fixture();Object.assign(g.state.owned123.endpoint,change);
    await assert.rejects(g.client().release(),/moving_runpod_limits_changed/,JSON.stringify(change));
  }
  for(const other of ['foreign-image',undefined]){
    const g=v2Fixture();g.state.owned123.endpoint.image=other;await assert.rejects(g.client().release(),/moving_worker_release_mismatch/);
  }
});

test('v2 workers: RUNNING occupies, IDLE, INITIALIZING and THROTTLED are cached slots, uncertain states block, stale paid workers fail',async()=>{
  for(const [status,state] of [['RUNNING','active'],['UNHEALTHY','unknown'],['PAUSED','unknown'],[undefined,'unknown']]){
    const f=v2Fixture();f.state.owned123.list.workers=[v2Worker({status})];
    const receipt=await f.client().release();
    assert.deepEqual(receipt.capacity.activePods,[{image,version:4,isStale:false,state,id:'worker123'}]);
  }
  for(const status of ['IDLE','INITIALIZING','THROTTLED']){
    const cached=v2Fixture();cached.state.owned123.list.workers=[v2Worker({status})];
    const receipt=await cached.client().release();
    assert.deepEqual(receipt.capacity.activePods,[]);assert.deepEqual(receipt.workers.counts,{active:0,scaledDown:1,terminated:0,total:1});
    // An outdated cached slot is reported, not fatal: the provider replaces it and it bills nothing.
    for(const change of [{version:3},{image:'foreign-image'},{isStale:true}]){
      const f=v2Fixture();f.state.owned123.list.workers=[v2Worker({status,...change})];
      assert.equal((await f.client().release()).workers.workers[0].isStale,true);
    }
  }
  // Extra listed slots never exceed max 1; two RUNNING workers still do.
  const extra=v2Fixture();extra.state.owned123.list.workers=[v2Worker(),v2Worker({id:'worker456',status:'INITIALIZING'}),
    ...['a','b','c','d','e'].map(id=>v2Worker({id:'idle'+id,status:'IDLE'}))];
  assert.deepEqual((await extra.client().release()).capacity.activePods.map(pod=>pod.id),['worker123']);
  const two=v2Fixture();two.state.owned123.list.workers=[v2Worker(),v2Worker({id:'worker456'})];
  await assert.rejects(two.client().release(),/moving_runpod_active_workers_exceeded/);
  const beside=v2Fixture();beside.state.owned123.list.workers=[v2Worker(),v2Worker({id:'worker456',status:'IDLE'})];
  assert.equal((await beside.client().release()).capacity.activePods.length,1);
  for(const change of [{version:3},{image:'foreign-image'},{image:null},{isStale:true},{version:null,isStale:undefined},{status:'UNHEALTHY',version:5}]){
    const f=v2Fixture();f.state.owned123.list.workers=[v2Worker(change)];
    await assert.rejects(f.client().release(),/moving_worker_release_mismatch/,JSON.stringify(change));
  }
  for(const list of [null,{},{workers:null,endpointVersion:4},{workers:[]},{workers:[],endpointVersion:'4'},
    {workers:[],endpointVersion:-1},{workers:[{status:'RUNNING'}],endpointVersion:4},{workers:[v2Worker(),v2Worker()],endpointVersion:4}]){
    const f=v2Fixture();f.state.owned123.list=list;
    await assert.rejects(f.client().release(),/moving_runpod_workers_unknown/);
  }
});

test('the live 7 November shape: one cached IDLE slot with health idle=1 admits cold capacity and a clean observation',async()=>{
  const f=v2Fixture();f.state.owned123.list={endpointVersion:1,summary:{idle:1,initializing:0,running:0,throttled:0,total:1,unhealthy:0},
    workers:[v2Worker({id:'0rridyauv8m9y6',status:'IDLE',version:1})]};
  const client=f.client(),proof=await proofOf(client,f.time());
  assert.deepEqual(proof.health.workers,{idle:1,running:0,initializing:0,ready:1,throttled:0,unhealthy:0});
  const verified=verifyMovingCapacity(proof,{endpointId:'owned123',now:f.time()});
  assert.equal(verified.mode,'cold');assert.equal(verified.workerId,null);assert.equal(verified.endpointVersion,1);
  const observation=await createMovingDriftObserver({profile:{id:'vera',endpointId:'owned123'},provider:client,now:f.time}).observe();
  assert.deepEqual(observation.workers,[]);assert.equal(observation.busyJobs,0);
  // The cached slot pulling its image (health initializing=1) is the corroborated cold start.
  f.health=()=>({workers:{idle:0,running:0,initializing:1,ready:0,throttled:0,unhealthy:0},jobs:{completed:0,failed:0,inProgress:0,inQueue:0,retried:0}});
  assert.equal(verifyMovingCapacity(await proofOf(client,f.time()),{endpointId:'owned123',now:f.time()}).mode,'cold');
  // Without a listed slot, or with an outdated one, an initializing counter stays unexplained.
  f.state.owned123.list.workers=[];f.advance(10001);
  await assert.rejects((async()=>verifyMovingCapacity(await proofOf(client,f.time()),{endpointId:'owned123',now:f.time()}))(),/capacity_unverified/);
  f.state.owned123.list.workers=[v2Worker({status:'IDLE',version:0,isStale:true})];f.advance(10001);
  await assert.rejects((async()=>verifyMovingCapacity(await proofOf(client,f.time()),{endpointId:'owned123',now:f.time()}))(),/capacity_unverified/);
});

test('the live 8 November shape: a listed THROTTLED slot with health idle=1, throttled=0 is a cached slot, not an unknown worker',async()=>{
  const f=v2Fixture();f.state.owned123.list={endpointVersion:1,summary:{idle:1,initializing:0,running:0,throttled:0,total:1,unhealthy:0},
    workers:[v2Worker({id:'0rridyauv8m9y6',status:'THROTTLED',version:1})]};
  const client=f.client(),receipt=await client.release();
  assert.deepEqual(receipt.capacity.activePods,[]);assert.deepEqual(receipt.workers.counts,{active:0,scaledDown:1,terminated:0,total:1});
  assert.equal(verifyMovingCapacity(await proofOf(client,f.time()),{endpointId:'owned123',now:f.time()}).mode,'cold');
  // The drift controller refused admission with drift_worker_unknown for this exact list.
  const observation=await createMovingDriftObserver({profile:{id:'vera',endpointId:'owned123'},provider:client,now:f.time}).observe();
  assert.deepEqual(observation.workers,[]);
  // UNHEALTHY beside it still occupies, conservatively.
  const g=v2Fixture();g.state.owned123.list={endpointVersion:1,workers:[v2Worker({status:'THROTTLED',version:1}),v2Worker({id:'worker456',status:'UNHEALTHY',version:1})]};
  assert.deepEqual((await g.client().release()).capacity.activePods.map(pod=>[pod.id,pod.state]),[['worker456','unknown']]);
});

test('review fix (#1193): a listed THROTTLED slot that health counts throttled while a job waits is a starting worker, never free capacity',async()=>{
  for(const jobs of [{inQueue:1,inProgress:0},{inQueue:0,inProgress:1}]){
    const f=v2Fixture();f.state.owned123.list.workers=[v2Worker({id:'throttled1',status:'THROTTLED'}),v2Worker({id:'idle1',status:'IDLE'})];
    f.health=()=>({workers:{idle:1,running:0,initializing:0,ready:1,throttled:1,unhealthy:0},jobs:{completed:0,failed:0,retried:0,...jobs}});
    const client=f.client(),receipt=await client.release();
    assert.deepEqual(receipt.capacity.activePods,[{image,version:4,isStale:false,state:'active',starting:true,id:'throttled1'}]);
    assert.deepEqual(receipt.workers.counts,{active:1,scaledDown:1,terminated:0,total:2});
    assert.deepEqual(receipt.workersCorroboration.startedCounters,{running:0,initializing:0,throttled:1,startedThrottled:1});
    // A second session is never reserved beside the scale-up that waits for its GPU.
    await assert.rejects((async()=>verifyMovingCapacity(await proofOf(client,f.time()),{endpointId:'owned123',now:f.time()}))(),/capacity_unverified/);
    // A stale THROTTLED slot counted by health is a paid worker of a release we do not own.
    const g=v2Fixture();g.state.owned123.list.workers=[v2Worker({status:'THROTTLED',version:3})];
    g.health=f.health;await assert.rejects(g.client().release(),/moving_worker_release_mismatch/);
  }
  // A kept-warm worker (workersMin 1) waiting for its GPU is a scale-up too, with or without a job.
  const warm=v2Fixture();warm.state.owned123.endpoint.workers.min=1;warm.state.owned123.list.workers=[v2Worker({id:'throttled1',status:'THROTTLED'})];
  warm.health=()=>({workers:{idle:0,running:0,initializing:0,ready:0,throttled:1,unhealthy:0},jobs:{completed:3,failed:0,inProgress:0,inQueue:0,retried:0}});
  assert.deepEqual((await warm.client().release()).capacity.activePods.map(pod=>[pod.id,pod.starting]),[['throttled1',true]]);
  // Health without job counters never proves that no work waits.
  const blind=v2Fixture();blind.state.owned123.list.workers=[v2Worker({id:'throttled1',status:'THROTTLED'})];
  blind.health=()=>({workers:{idle:0,running:0,initializing:0,ready:0,throttled:1,unhealthy:0}});
  assert.deepEqual((await blind.client().release()).capacity.activePods.map(pod=>pod.id),['throttled1']);
  // Health without a throttled counter is not capacity evidence.
  const h=v2Fixture();h.health=()=>({workers:{idle:0,running:0,initializing:0,ready:0,unhealthy:0},jobs:{completed:0,failed:0,inProgress:0,inQueue:0,retried:0}});
  await assert.rejects(h.client().release(),/moving_runpod_worker_state_unknown/);
});

// Live reads 10 November 2026 01:30–01:50Z: Vera `1pt07624s5iqfg` (workersMax 1,
// workersMin 0, idleTimeout 60, FlashBoot) reported health throttled=1 and no
// jobs (completed 3) for days, the v2 list one THROTTLED slot and the v1 pods
// list the same slot as EXITED: a dormant cached slot whose host GPU is taken,
// not a scale-up. Promoted, it refused every admission (drift_worker_unknown).
const dormantHealth=()=>({workers:{idle:0,running:0,initializing:0,ready:0,throttled:1,unhealthy:0},
  jobs:{completed:3,failed:0,inProgress:0,inQueue:0,retried:0}});
test('the live 10 November shape (v2): a THROTTLED slot health counts throttled without jobs is a cached slot and admits one cold session',async()=>{
  const f=v2Fixture();f.state.owned123.endpoint.workers.idleTimeout=60;
  f.state.owned123.list={endpointVersion:4,workers:[v2Worker({id:'throttledslot1',status:'THROTTLED'})]};f.health=dormantHealth;
  const client=f.client(),receipt=await client.release();
  assert.deepEqual(receipt.capacity.activePods,[]);assert.deepEqual(receipt.workers.counts,{active:0,scaledDown:1,terminated:0,total:1});
  assert.deepEqual(receipt.workersCorroboration.startedCounters,{running:0,initializing:0,throttled:1,startedThrottled:0});
  const proof=await proofOf(client,f.time());
  assert.deepEqual(proof.health,dormantHealth());
  const verified=verifyMovingCapacity(proof,{endpointId:'owned123',now:f.time()});
  assert.equal(verified.mode,'cold');assert.equal(verified.workerId,null);
  const observation=await createMovingDriftObserver({profile:{id:'vera',endpointId:'owned123'},provider:client,now:f.time}).observe();
  assert.deepEqual(observation.workers,[]);assert.equal(observation.busyJobs,0);assert.equal(observation.queuedJobs,0);
  // The first job turns the same slot back into a starting worker: no second session beside it.
  f.health=()=>({...dormantHealth(),jobs:{...dormantHealth().jobs,inQueue:1}});f.advance(10001);
  const queued=await client.release();
  assert.deepEqual(queued.capacity.activePods.map(pod=>[pod.id,pod.state,pod.starting]),[['throttledslot1','active',true]]);
  await assert.rejects((async()=>verifyMovingCapacity(await proofOf(client,f.time()),{endpointId:'owned123',now:f.time()}))(),/capacity_unverified/);
  // Two throttled counts for one listed slot stay unexplained.
  f.health=()=>({...dormantHealth(),workers:{...dormantHealth().workers,throttled:2}});f.advance(10001);
  await assert.rejects((async()=>verifyMovingCapacity(await proofOf(client,f.time()),{endpointId:'owned123',now:f.time()}))(),/capacity_unverified/);
});

test('the live 10 November shape (v1): an EXITED pod beside health throttled=1 without jobs admits one cold session',async()=>{
  const calls=[],data={...endpoint,idleTimeout:60,version:1};delete data.workers;
  let current=dormantHealth();
  const client=create(async(url,opts)=>{
    calls.push(url);assert.equal(opts.method,'GET');assert.equal(opts.body,undefined);
    if(url.includes('/endpoints/'))return Response.json(data);
    if(url.includes('/templates/'))return Response.json(endpoint.template);
    if(url.includes('/pods?'))return Response.json([{id:'throttledslot1',endpointId:'owned123',templateId:'template123',
      imageName:image,slsVersion:1,desiredStatus:'EXITED'}]);
    assert.equal(url,'https://api.runpod.ai/v2/owned123/health');return Response.json(current);
  });
  const proofNow=async()=>{const release=await client.release(),state=await client.workerState();
    return {schemaVersion:1,release,health:state.raw,observedAtMs:Date.now()};};
  const proof=await proofNow();
  assert.deepEqual(proof.release.capacity.activePods,[]);
  const verified=verifyMovingCapacity(proof,{endpointId:'owned123'});assert.equal(verified.mode,'cold');assert.equal(verified.workerId,null);
  assert.equal(calls.length,4,'one set of GET observations, no job submission or retry');
  // While a job waits the throttled count is a scale-up; capacity stays closed.
  current={...dormantHealth(),jobs:{...dormantHealth().jobs,inQueue:1}};
  assert.throws(()=>verifyMovingCapacity({...proof,health:current},{endpointId:'owned123'}),/capacity_unverified/);
  // A kept-warm worker configured (workersMin 1) waiting for its GPU is a scale-up as well.
  data.workersMin=1;current=dormantHealth();
  const warmProof=await proofNow();
  assert.throws(()=>verifyMovingCapacity(warmProof,{endpointId:'owned123'}),/capacity_unverified/);
});

test('null versions ("unknown" in the v2 schema) are decided by isStale and image, never guessed',async()=>{
  const f=v2Fixture(),client=f.client();
  f.state.owned123.list={endpointVersion:null,workers:[v2Worker({version:null})]};
  let receipt=await client.release();
  assert.equal(receipt.workers.endpointVersion,null);assert.equal(receipt.capacity.activePods[0].isStale,false);
  assert.equal(receipt.configCorroboration.endpointVersion,null);
  const verified=verifyMovingCapacity({schemaVersion:1,observedAtMs:f.time(),release:receipt,
    health:{workers:{idle:0,running:1,initializing:0,ready:0,throttled:0,unhealthy:0},jobs:{completed:0,failed:0,inProgress:0,inQueue:0,retried:0}}},
  {endpointId:'owned123',now:f.time()});
  assert.equal(verified.mode,'warm');assert.equal(verified.endpointVersion,null);
  // Without a version nothing binds the configuration to the list: it is read every time.
  f.advance(10001);await client.release();assert.equal(f.calls.length,4);
  for(const [endpointVersion,version] of [[null,4],[4,null]]){
    const g=v2Fixture();g.state.owned123.list={endpointVersion,workers:[v2Worker({version})]};
    assert.equal((await g.client().release()).capacity.activePods[0].isStale,false);
    const h=v2Fixture();h.state.owned123.list={endpointVersion,workers:[v2Worker({version,isStale:true})]};
    await assert.rejects(h.client().release(),/moving_worker_release_mismatch/);
    const i=v2Fixture();i.state.owned123.list={endpointVersion,workers:[v2Worker({version,image:'foreign-image'})]};
    await assert.rejects(i.client().release(),/moving_worker_release_mismatch/);
  }
});

test('v2 shares one receipt for 10 s, reuses configuration only for the same version, and never shares a mutable copy',async()=>{
  const f=v2Fixture(),client=f.client();
  const [a,b,c]=await Promise.all([client.release(),client.release(),client.release()]);
  assert.equal(f.calls.length,2,'concurrent callers join one read');assert.deepEqual(a,b);assert.deepEqual(b,c);
  a.capacity.activePods.push({id:'mutated'});a.workers.workers.push({state:'active'});
  f.advance(10000);const reused=await client.release();assert.equal(f.calls.length,2);assert.deepEqual(reused,b);
  f.advance(1);await client.release();
  assert.deepEqual(f.calls.slice(2).map(call=>call.url),['https://api.runpod.io/v2/serverless/owned123/workers'],'configuration is version-bound');
  // A new configuration version (any endpoint change) forces a fresh configuration read.
  f.state.owned123.list.endpointVersion=5;f.state.owned123.list.workers=[v2Worker({version:5})];f.advance(10001);
  let receipt=await client.release();assert.equal(f.calls.length,5);assert.equal(receipt.configCorroboration.endpointVersion,5);
  f.state.owned123.endpoint.image='foreign-image';f.advance(10001);
  receipt=await client.release();assert.equal(f.calls.length,6,'same version: cached configuration');
  f.advance(300000);await assert.rejects(client.release(),/moving_worker_release_mismatch/,'configuration is re-read within five minutes');
  // maxAgeMs 0 always reads anew (the submit check); maxAgeMs never extends past 10 s.
  const g=v2Fixture(),other=g.client();await other.release();
  await other.release({maxAgeMs:0});assert.equal(g.calls.length,3);
  g.advance(3000);await other.release({maxAgeMs:2000});assert.equal(g.calls.length,4);
  g.advance(10500);await other.release({maxAgeMs:60000});assert.equal(g.calls.length,5);
});

test('send requires a receipt that lists the started worker; a cold shared receipt is refreshed',async()=>{
  const f=v2Fixture(),client=f.client();
  const cold=await client.release();assert.deepEqual(cold.capacity.activePods,[]);
  f.state.owned123.list.workers=[v2Worker()];
  assert.deepEqual(await client.release(),cold,'admission reuses the cold receipt');
  const send=await client.release({requireWorkers:true});
  assert.equal(send.capacity.activePods[0].id,'worker123');assert.equal(f.calls.length,3);
  await client.release({requireWorkers:true});assert.equal(f.calls.length,3,'a warm receipt is shared');
});

// Latency (10 Nov 2026, moving-speech-session.mjs MOVING_SUBMIT_RECEIPT_MAX_AGE_MS): the check before POST after a
// warm admission reuses a shared receipt only within 3 s and only while it lists a running (not starting) worker.
test('submit after a warm admission: a shared receipt is reused only within 3 s and only with a running worker',async()=>{
  const {MOVING_SUBMIT_RECEIPT_MAX_AGE_MS:maxAgeMs}=await import('../../../services/game/speech/moving/moving-speech-session.mjs');
  const f=v2Fixture(),client=f.client(),submit={maxAgeMs,requireWorkers:true};
  f.state.owned123.list.workers=[v2Worker()];
  const admitted=await client.release();assert.equal(f.calls.length,2);
  f.advance(maxAgeMs);assert.deepEqual(await client.release(submit),admitted,'3 s old with the running worker: reused');
  assert.equal(f.calls.length,2);
  f.advance(1);const fresh=await client.release(submit);assert.equal(f.calls.length,3,'older than 3 s: read anew');
  assert.ok(fresh.observedAtMs>admitted.observedAtMs);
  // A worker that health counts as still starting is never the running worker a reuse needs.
  const g=v2Fixture(),starting=g.client();
  g.state.owned123.list.workers=[v2Worker({status:'INITIALIZING'})];
  g.health=()=>({workers:{idle:0,running:0,initializing:1,ready:0,throttled:0,unhealthy:0},jobs:{completed:0,failed:0,inProgress:0,inQueue:0,retried:0}});
  const cold=await starting.release();assert.equal(cold.capacity.activePods[0].starting,true);
  await starting.release(submit);assert.equal(g.calls.length,3,'a starting worker: read anew');
});

test('v2: the serverless health read runs beside the workers list; the list and configuration fail first',async()=>{
  const f=v2Fixture(),client=f.client();let healthStarted=false,listDone=false,overlapped=false;
  f.respond=async url=>{if(url.endsWith('/workers')){await new Promise(resolve=>setTimeout(resolve,20));overlapped=healthStarted;listDone=true;}return null;};
  const health=f.healthCalls;
  const read=client.release();
  await new Promise(resolve=>setTimeout(resolve,5));healthStarted=health.length===1;
  await read;assert.equal(listDone,true);assert.equal(overlapped,true,'health was asked before the list answered');
  assert.equal(health.length,1,'one serverless health read per receipt, as before');
  // A failing list (and a failing configuration) is the receipt's error even when health also fails.
  const g=v2Fixture();g.health=()=>{throw Error('health down');};
  g.respond=async url=>url.endsWith('/workers')?new Response('{}',{status:503}):null;
  await assert.rejects(g.client().release(),/moving_runpod_unavailable/);
  const h=v2Fixture();h.health=()=>({workers:{running:'x'}});h.state.owned123.endpoint.image='foreign-image';
  await assert.rejects(h.client().release(),/moving_worker_release_mismatch/,'configuration before health');
  const k=v2Fixture();k.health=()=>({workers:{running:'x'}});
  await assert.rejects(k.client().release(),/moving_runpod_worker_state_unknown/,'and health still decides when the rest passed');
});

test('429 waits for Retry-After without a retry loop and logs only a sanitized quota event',async()=>{
  const f=v2Fixture(),client=f.client();
  f.respond=()=>new Response(JSON.stringify({title:'Too Many Requests',status:429,detail:'rate limit exceeded for the minute window'}),
    {status:429,headers:{'content-type':'application/problem+json','retry-after':'30',
      'ratelimit-policy':'"minute";q=180;w=60, "hour";q=7200;w=3600, "day";q=86400;w=86400',
      ratelimit:'"minute";r=0;t=30, "hour";r=1500;t=1800, "day";r=20000;t=40000'}});
  await assert.rejects(client.release(),/moving_runpod_unavailable/);assert.equal(f.calls.length,1);
  f.respond=null;
  for(let i=0;i<20;i++){f.advance(1400);await assert.rejects(client.release(),/moving_runpod_unavailable/);}
  assert.equal(f.calls.length,1,'no request before Retry-After has passed');
  assert.deepEqual(f.events,[{event:'moving_runpod_rate_limited',status:429,resource:'workers',window:'minute',
    policy:[{window:'minute',quota:180,windowSeconds:60},{window:'hour',quota:7200,windowSeconds:3600},{window:'day',quota:86400,windowSeconds:86400}],
    remaining:[{window:'minute',remaining:0,resetSeconds:30},{window:'hour',remaining:1500,resetSeconds:1800},{window:'day',remaining:20000,resetSeconds:40000}],
    retryAfterMs:30000}]);
  const logged=JSON.stringify(f.events);
  for(const secret of ['test-credential','https://','owned123','Bearer'])assert.equal(logged.includes(secret),false);
  f.advance(2001);const receipt=await client.release();assert.equal(receipt.endpoint.id,'owned123');assert.equal(f.calls.length,3);
  // Serverless health is a separate per-endpoint quota and is never blocked by the management block.
  f.respond=url=>management(url)?new Response('{}',{status:429,headers:{'retry-after':'600'}}):null;f.advance(10001);
  await assert.rejects(client.release(),/moving_runpod_unavailable/);
  assert.equal((await client.workerState()).workers,0);
  // No headers: a 429 still waits a full minute instead of retrying at once.
  const g=v2Fixture(),other=g.client();g.respond=()=>new Response(null,{status:429});
  await assert.rejects(other.release());g.respond=null;g.advance(59999);await assert.rejects(other.release());assert.equal(g.calls.length,1);
});

test('backoff: minute window when nearly empty, hour/day only when exhausted, and a newer answer lifts it',async()=>{
  const limited=headers=>url=>url.endsWith('/owned123')?Response.json(v2Endpoint,{headers}):null;
  // Minute window with two left: back off until its reset.
  const f=v2Fixture(),client=f.client();
  f.respond=limited({'ratelimit-policy':'"minute";q=180;w=60','ratelimit':'"minute";r=2;t=20, "hour";r=1;t=900'});
  await client.release();assert.deepEqual(f.events.map(e=>[e.event,e.window,e.retryAfterMs]),[['moving_runpod_rate_backoff','minute',20000]]);
  f.respond=null;f.advance(10001);await assert.rejects(client.release(),/moving_runpod_unavailable/);assert.equal(f.calls.length,2);
  f.advance(10000);await client.release();assert.equal(f.calls.length,3);
  // An hour window with requests left never blocks; an exhausted one blocks until its reset.
  const g=v2Fixture(),hour=g.client();
  g.respond=limited({'ratelimit':'"minute";r=150;t=20, "hour";r=1;t=900, "day";r=3;t=5000'});
  await hour.release();assert.equal(g.events.length,0);
  g.respond=null;g.advance(10001);g.state.owned123.list.endpointVersion=5;
  g.respond=limited({'ratelimit':'"minute";r=150;t=20, "hour";r=0;t=30'});
  await hour.release();assert.deepEqual(g.events.map(e=>[e.window,e.retryAfterMs]),[['hour',30000]]);
  g.respond=null;g.advance(10001);await assert.rejects(hour.release());g.advance(20000);await hour.release();
  // Two concurrent reads: the newer answer shows recovery and lifts the older one's block,
  // while an older answer can never shorten a block set by a newer one.
  const h=v2Fixture({ids:['owneda1','ownedb2']});const gates={};
  h.respond=url=>new Promise(resolve=>{gates[url]=resolve;});
  const first=h.client('owneda1').release();h.advance(1);const second=h.client('ownedb2').release();
  await new Promise(resolve=>setImmediate(resolve));
  gates['https://api.runpod.io/v2/serverless/owneda1/workers'](Response.json(h.state.owneda1.list,{headers:{ratelimit:'"minute";r=0;t=50'}}));
  await assert.rejects(first,/moving_runpod_unavailable/);
  gates['https://api.runpod.io/v2/serverless/ownedb2/workers'](Response.json(h.state.ownedb2.list,{headers:{ratelimit:'"minute";r=120;t=50'}}));
  await new Promise(resolve=>setImmediate(resolve));
  gates['https://api.runpod.io/v2/serverless/ownedb2'](Response.json({...v2Endpoint,id:'ownedb2'}));
  assert.equal((await second).endpoint.id,'ownedb2','the newer answer lifted the block');
  const k=v2Fixture({ids:['owneda1','ownedb2']});const held={};
  k.respond=url=>url.endsWith('/workers')?new Promise(resolve=>{held[url]=resolve;}):null;
  const older=k.client('owneda1').release();k.advance(1);const newer=k.client('ownedb2').release();
  await new Promise(resolve=>setImmediate(resolve));
  held['https://api.runpod.io/v2/serverless/ownedb2/workers'](Response.json(k.state.ownedb2.list,{headers:{ratelimit:'"minute";r=0;t=50'}}));
  await assert.rejects(newer);
  held['https://api.runpod.io/v2/serverless/owneda1/workers'](Response.json(k.state.owneda1.list,{headers:{ratelimit:'"minute";r=120;t=50'}}));
  await assert.rejects(older,/moving_runpod_unavailable/,'the older answer did not lift the newer block');
  // Retry-After parsing.
  assert.equal(parseRunPodRetryAfterMs('Wed, 21 Oct 2026 07:28:00 GMT',Date.parse('Wed, 21 Oct 2026 07:27:00 GMT')),60000);
  assert.equal(parseRunPodRetryAfterMs('0'),0);assert.equal(parseRunPodRetryAfterMs('soon'),null);assert.equal(parseRunPodRetryAfterMs(undefined),null);
  assert.equal(parseRunPodRetryAfterMs('9999999'),null);assert.equal(parseRunPodRetryAfterMs('999999'),86400000);
  assert.deepEqual(parseRunPodRateLimitPolicy('"minute";q=60;w=60, "https://x";q=1, Bad Window;q=2'),[{window:'minute',quota:60,windowSeconds:60}]);
});

test('the ceiling refuses reads without sending them, and demand reads never use the scheduled share',async()=>{
  assert.deepEqual(MOVING_RUNPOD_CONTROL_BUDGET_PER_MINUTE,{v2:90,v1:20});
  // v2 defaults: 90 a minute, 48 for the schedule, so demand reads stop at 42 (about 14 replies of three reads).
  const quota=v2Fixture(),demand=quota.client();let refused=null;
  for(let i=0;i<60&&!refused;i++)await demand.release({maxAgeMs:0}).catch(error=>{refused=error;});
  assert.equal(refused?.rateBudget,true);assert.equal(quota.managementCalls().length,42);
  assert.deepEqual(MOVING_RUNPOD_OBSERVATION_BUDGET_PER_MINUTE,{v2:48,v1:12});
  const f=v2Fixture({budgetPerMinute:4,observationBudgetPerMinute:2}),client=f.client();
  await client.release();assert.equal(f.managementCalls().length,2);
  // The demand share (4 - 2) is used up: refused without a request, logged once, marked as our budget.
  await assert.rejects(client.release({maxAgeMs:0}),error=>error.code==='moving_runpod_unavailable'&&error.rateBudget===true);
  await assert.rejects(client.release({maxAgeMs:0}));assert.equal(f.managementCalls().length,2);
  assert.deepEqual(f.events.map(e=>[e.event,e.demand,e.budgetPerMinute]),[['moving_runpod_rate_budget',true,2]]);
  // The scheduled observer still has its share; a demand observation is reported busy.
  const profile={id:'base',endpointId:'owned123'};
  const observer=createMovingDriftObserver({profile,provider:client,now:f.time});
  f.advance(5001);assert.ok(await observer.observe());assert.equal(f.managementCalls().length,3);
  f.advance(5001);await assert.rejects(observer.observe({priority:'demand'}),error=>error.code==='drift_busy');
  f.advance(5001);assert.ok(await observer.observe());assert.equal(f.managementCalls().length,4);
  f.advance(5001);await assert.rejects(observer.observe(),error=>error.code==='drift_busy','the schedule share (2) is used up');
  f.advance(60000);assert.ok(await observer.observe({priority:'demand'}));
  // Two endpoints share the key's ceiling and receipts stay per endpoint.
  const g=v2Fixture({ids:['owneda1','ownedb2']});
  const [ra,rb]=await Promise.all([g.client('owneda1').release(),g.client('ownedb2').release()]);
  assert.equal(ra.endpoint.id,'owneda1');assert.equal(rb.endpoint.id,'ownedb2');assert.equal(g.calls.length,4);
});

test('three profiles for two minutes of observations and spoken replies stay within the read budget',async()=>{
  const ids=['dealera1','dealerb2','dealerc3'],f=v2Fixture({ids});
  const intervalMs=movingDriftObservationIntervalMs();
  assert.equal(intervalMs,10000);
  const lanes=ids.map((endpointId,index)=>{const provider=f.client(endpointId);
    return {endpointId,provider,observer:createMovingDriftObserver({profile:{id:`p${index}`,endpointId},provider,now:f.time})};});
  const start=f.time(),results=[];
  // Every lane observes on its interval and speaks every 30 s: admission reuses
  // the shared receipt, the submit check reads anew, send reads the started worker.
  for(let at=0;at<120000;at+=1000){
    if(at%intervalMs===0)for(const lane of lanes)results.push({at,kind:'observe',ok:await lane.observer.observe().then(()=>true,()=>false)});
    if(at%30000===2000)for(const lane of lanes){
      const list=f.state[lane.endpointId].list;
      const ok=await (async()=>{await lane.provider.release();await lane.provider.release({maxAgeMs:0});
        list.workers=[v2Worker()];try {await lane.provider.release({requireWorkers:true});} finally {list.workers=[];}})().then(()=>true,()=>false);
      results.push({at,kind:'speech',ok});
    }
    f.advance(1000);
  }
  const reads=from=>f.managementCalls().filter(call=>call.at-start>=from&&call.at-start<from+60000).length;
  assert.equal(results.filter(r=>r.kind==='observe').length,36);
  assert.deepEqual(results.filter(r=>!r.ok),[]);assert.deepEqual(f.events,[]);
  // First minute: 18 observations + 3 configuration reads + 3 x 2 replies x 2 reads = 33.
  assert.equal(reads(0),33);assert.equal(reads(60000),30);
  assert.ok(reads(0)<=MOVING_RUNPOD_CONTROL_BUDGET_PER_MINUTE.v2);
  // Before this change: 2 s interval, REST v1, endpoint + template per observation and no sharing.
  assert.ok(reads(60000)*5<3*30*2,'at least five times fewer reads than the previous design');
});

// Exact /workers and health answers for Vera's endpoint (max 1), 7 November 2026
// (ids as read; images were stripped by the sampler and are the expected digest).
const veraWorker=(id,status)=>({id,status,version:1,isStale:false,gpu:'NVIDIA GeForce RTX 4090',image});
const veraHealth=(workers,jobs={})=>({jobs:{completed:0,failed:0,inProgress:0,inQueue:0,retried:0,...jobs},
  workers:{idle:0,initializing:0,ready:0,running:0,throttled:0,unhealthy:0,...workers}});
const veraSamples=[
  {at:'06:39:32 at rest, three IDLE slots',summary:{idle:3,initializing:0,running:0,throttled:0,total:3,unhealthy:0},
    workers:[veraWorker('0rridyauv8m9y6','IDLE'),veraWorker('ll55u6lz246yci','IDLE'),veraWorker('gxdk4au3gvv2xt','IDLE')],
    health:veraHealth({idle:1,ready:1}),expect:{workers:[],busyJobs:0,queuedJobs:0},admits:'cold'},
  {at:'06:46:00 at rest, an INITIALIZING slot without a job',summary:null,
    workers:[veraWorker('0rridyauv8m9y6','IDLE'),veraWorker('ll55u6lz246yci','INITIALIZING'),veraWorker('gxdk4au3gvv2xt','IDLE')],
    health:veraHealth({idle:1,ready:1}),expect:{workers:[],busyJobs:0,queuedJobs:0},admits:'cold'},
  {at:'06:46:18 at rest, one IDLE slot',summary:null,workers:[veraWorker('0rridyauv8m9y6','IDLE')],
    health:veraHealth({idle:1,ready:1}),expect:{workers:[],busyJobs:0,queuedJobs:0},admits:'cold'},
  {at:'06:46:23 job queued, slot RUNNING before health counts it',summary:null,workers:[veraWorker('0rridyauv8m9y6','RUNNING')],
    health:veraHealth({idle:1,ready:1},{inQueue:1}),expect:{workers:[['0rridyauv8m9y6','initializing']],busyJobs:0,queuedJobs:1},admits:null},
  {at:'06:40:10 job queued beside two IDLE slots',summary:{idle:2,initializing:0,running:1,throttled:0,total:3,unhealthy:0},
    workers:[veraWorker('ll55u6lz246yci','RUNNING'),veraWorker('0rridyauv8m9y6','IDLE'),veraWorker('gxdk4au3gvv2xt','IDLE')],
    health:veraHealth({idle:1,ready:1},{inQueue:1}),expect:{workers:[['ll55u6lz246yci','initializing']],busyJobs:0,queuedJobs:1},admits:null},
  {at:'06:40:21 job in progress beside two IDLE slots',summary:{idle:2,initializing:0,running:1,throttled:0,total:3,unhealthy:0},
    workers:[veraWorker('ll55u6lz246yci','RUNNING'),veraWorker('0rridyauv8m9y6','IDLE'),veraWorker('gxdk4au3gvv2xt','IDLE')],
    health:veraHealth({running:1},{inProgress:1}),expect:{workers:[['ll55u6lz246yci','running']],busyJobs:1,queuedJobs:0},admits:null},
  {at:'06:46:29-06:47:57 job in progress beside an extra INITIALIZING slot',summary:null,
    workers:[veraWorker('0rridyauv8m9y6','RUNNING'),veraWorker('ll55u6lz246yci','INITIALIZING'),veraWorker('gxdk4au3gvv2xt','IDLE')],
    health:veraHealth({running:1},{inProgress:1}),expect:{workers:[['0rridyauv8m9y6','running']],busyJobs:1,queuedJobs:0},admits:null},
  {at:'after the job, warm worker idle in its tail',summary:null,
    workers:[veraWorker('0rridyauv8m9y6','RUNNING'),veraWorker('ll55u6lz246yci','IDLE')],
    health:veraHealth({running:1}),expect:{workers:[['0rridyauv8m9y6','running']],busyJobs:0,queuedJobs:0},admits:'warm'},
];
test('Vera samples: RunPod lists more slots than health counts; every observation passes and admission follows health',async()=>{
  for(const sample of veraSamples){
    const f=v2Fixture({ids:['1pt07624s5iqfg']}),endpointId='1pt07624s5iqfg';
    f.state[endpointId].list={endpointVersion:1,...(sample.summary?{summary:sample.summary}:{}),workers:sample.workers};
    f.health=()=>sample.health;
    const client=f.client(endpointId);
    const observation=await createMovingDriftObserver({profile:{id:'vera',endpointId},provider:client,now:f.time}).observe();
    assert.deepEqual(observation.workers.map(worker=>[worker.id,worker.state]),sample.expect.workers,sample.at);
    assert.equal(observation.busyJobs,sample.expect.busyJobs,sample.at);assert.equal(observation.queuedJobs,sample.expect.queuedJobs,sample.at);
    const proof={schemaVersion:1,observedAtMs:f.time(),release:await client.release(),health:(await client.workerState()).raw};
    if(sample.admits)assert.equal(verifyMovingCapacity(proof,{endpointId,now:f.time()}).mode,sample.admits,sample.at);
    else assert.throws(()=>verifyMovingCapacity(proof,{endpointId,now:f.time()}),/capacity_unverified/,sample.at+': a job is queued or running');
  }
  // A cold start: health initializing=1 is explained by current-release slots only.
  const cold=v2Fixture({ids:['1pt07624s5iqfg']}),endpointId='1pt07624s5iqfg';
  cold.state[endpointId].list={endpointVersion:1,workers:[veraWorker('0rridyauv8m9y6','IDLE'),veraWorker('ll55u6lz246yci','INITIALIZING')]};
  cold.health=()=>veraHealth({initializing:1});
  const coldClient=cold.client(endpointId);
  assert.ok(await createMovingDriftObserver({profile:{id:'vera',endpointId},provider:coldClient,now:cold.time}).observe());
  const coldProof={schemaVersion:1,observedAtMs:cold.time(),release:await coldClient.release(),health:(await coldClient.workerState()).raw};
  assert.equal(verifyMovingCapacity(coldProof,{endpointId,now:cold.time()}).mode,'cold');
  coldProof.release.workers.workers[1].isStale=true;
  assert.throws(()=>verifyMovingCapacity(coldProof,{endpointId,now:cold.time()}),/capacity_unverified/,'an outdated slot could be the one starting');
  // Billed capacity is never hidden: two RUNNING workers, or a RUNNING worker of another release, still fail.
  const two=v2Fixture({ids:['1pt07624s5iqfg']});two.state[endpointId].list={endpointVersion:1,
    workers:[veraWorker('0rridyauv8m9y6','RUNNING'),veraWorker('ll55u6lz246yci','RUNNING')]};
  await assert.rejects(two.client(endpointId).release(),/moving_runpod_active_workers_exceeded/);
  const foreign=v2Fixture({ids:['1pt07624s5iqfg']});foreign.state[endpointId].list={endpointVersion:1,
    workers:[{...veraWorker('0rridyauv8m9y6','RUNNING'),version:0}]};
  await assert.rejects(foreign.client(endpointId).release(),/moving_worker_release_mismatch/);
  // Health that counts more billed workers than RUNNING slots listed stays a contradiction.
  const hidden=v2Fixture({ids:['1pt07624s5iqfg']});hidden.state[endpointId].list={endpointVersion:1,workers:[veraWorker('0rridyauv8m9y6','IDLE')]};
  hidden.health=()=>veraHealth({running:1},{inProgress:1});
  await assert.rejects(createMovingDriftObserver({profile:{id:'vera',endpointId},provider:hidden.client(endpointId),now:hidden.time}).observe(),
    error=>error.code==='drift_observation_unverified');
});

test('health decides which INITIALIZING slots are started: counted ones are release-checked pods, the rest are cache',async()=>{
  const {verifyMovingWorkerRelease}=await import('../../../services/game/speech/moving/moving-speech-transport.mjs');
  const endpointId='1pt07624s5iqfg',profile={id:'vera',endpointId};
  const setup=(workers,health)=>{const f=v2Fixture({ids:[endpointId]});f.state[endpointId].list={endpointVersion:1,workers};f.health=()=>health;
    return {f,client:f.client(endpointId),observe:()=>createMovingDriftObserver({profile,provider:f.client(endpointId),now:f.time}).observe()};};
  const admit=async({f,client})=>verifyMovingCapacity({schemaVersion:1,observedAtMs:f.time(),release:await client.release(),
    health:(await client.workerState()).raw},{endpointId,now:f.time()});
  const outdated=(id,status)=>({...veraWorker(id,status),version:0,isStale:true});
  // A counted INITIALIZING slot of another release is a paid worker we do not own: refused everywhere.
  for(const workers of [[veraWorker('0rridyauv8m9y6','IDLE'),outdated('ll55u6lz246yci','INITIALIZING')],[outdated('ll55u6lz246yci','INITIALIZING')]]){
    const s=setup(workers,veraHealth({initializing:1}));
    await assert.rejects(s.client.release(),/moving_worker_release_mismatch/);
    await assert.rejects(s.observe(),error=>error.code==='drift_observation_unverified');
    await assert.rejects(admit(s),/moving_worker_release_mismatch/);
  }
  // A current slot preferred over an outdated one when health counts only one.
  const both=setup([outdated('gxdk4au3gvv2xt','INITIALIZING'),veraWorker('ll55u6lz246yci','INITIALIZING')],veraHealth({initializing:1}));
  const bothReceipt=await both.client.release();
  assert.deepEqual(bothReceipt.capacity.activePods.map(pod=>[pod.id,pod.starting]),[['ll55u6lz246yci',true]]);
  assert.deepEqual(bothReceipt.workers.workers.map(worker=>[worker.state,worker.isStale]),[['scaled-down',true],['active',false]]);
  // Our own cold start: the job's slot is listed INITIALIZING while health counts it.
  const cold=setup([veraWorker('ll55u6lz246yci','INITIALIZING')],veraHealth({initializing:1},{inQueue:1}));
  const observation=await cold.observe();
  assert.deepEqual(observation.workers.map(worker=>[worker.id,worker.state]),[['ll55u6lz246yci','initializing']]);
  assert.equal(observation.queuedJobs,1);
  const starting=await cold.client.release({requireWorkers:true});
  assert.equal(starting.capacity.activePods[0].starting,true);
  assert.throws(()=>verifyMovingWorkerRelease(starting,cold.f.time(),{requireWorkers:true}),/moving_worker_release_unverified/,
    'send waits until the worker is RUNNING');
  cold.f.state[endpointId].list.workers=[veraWorker('ll55u6lz246yci','RUNNING')];cold.f.health=()=>veraHealth({running:1},{inProgress:1});
  const running=await cold.client.release({requireWorkers:true});
  assert.equal(verifyMovingWorkerRelease(running,cold.f.time(),{requireWorkers:true}).activeWorkers,1);
  // Vera 06:46:29: RUNNING beside an extra INITIALIZING slot with health running=1, initializing=0.
  const job=setup([veraWorker('0rridyauv8m9y6','RUNNING'),veraWorker('ll55u6lz246yci','INITIALIZING')],veraHealth({running:1},{inProgress:1}));
  const jobReceipt=await job.client.release();
  assert.deepEqual(jobReceipt.workers.counts,{active:1,scaledDown:1,terminated:0,total:2});
  assert.deepEqual(jobReceipt.capacity.activePods.map(pod=>pod.id),['0rridyauv8m9y6']);
  // Cold admission needs only the started (or, before it is listed, one current cached) slot to be ours:
  // outdated IDLE slots left after an image change are harmless.
  for(const workers of [[outdated('0rridyauv8m9y6','IDLE'),outdated('gxdk4au3gvv2xt','IDLE'),veraWorker('ll55u6lz246yci','INITIALIZING')],
    [veraWorker('0rridyauv8m9y6','IDLE'),outdated('gxdk4au3gvv2xt','IDLE')]]){
    const s=setup(workers,veraHealth({initializing:1}));
    assert.equal((await admit(s)).mode,'cold',JSON.stringify(workers.map(w=>w.status)));
    assert.ok(await s.observe());
  }
  // Only outdated cached slots cannot explain an initializing counter.
  const unexplained=setup([outdated('0rridyauv8m9y6','IDLE'),outdated('gxdk4au3gvv2xt','IDLE')],veraHealth({initializing:1}));
  await assert.rejects(admit(unexplained),/capacity_unverified/);
  await assert.rejects(unexplained.observe(),error=>error.code==='drift_observation_unverified');
  // Health that counts two started workers with max 1 is exceeded capacity, not cache.
  const two=setup([veraWorker('0rridyauv8m9y6','INITIALIZING'),veraWorker('ll55u6lz246yci','INITIALIZING')],veraHealth({initializing:2}));
  await assert.rejects(two.client.release(),/moving_runpod_active_workers_exceeded/);
  // A missing health read never produces a receipt.
  const blind=setup([veraWorker('0rridyauv8m9y6','IDLE')],{workers:{running:'0'}});
  await assert.rejects(blind.client.release(),/moving_runpod_worker_state_unknown/);
});

test('a receipt older than the health answer is read anew once when the cross-check fails (Vera 07:17:02)',async()=>{
  const endpointId='1pt07624s5iqfg',profile={id:'vera',endpointId};
  const setup=()=>{const f=v2Fixture({ids:[endpointId]});f.state[endpointId].list={endpointVersion:1,workers:[veraWorker('0rridyauv8m9y6','IDLE')]};
    f.health=()=>veraHealth({idle:1,ready:1});return f;};
  // An admission's shared IDLE receipt, then the job starts: health running=1, inProgress=1.
  const f=setup(),client=f.client(endpointId);await client.release();assert.equal(f.managementCalls().length,2);
  f.advance(3000);f.state[endpointId].list.workers=[veraWorker('0rridyauv8m9y6','RUNNING')];f.health=()=>veraHealth({running:1},{inProgress:1});
  const observation=await createMovingDriftObserver({profile,provider:client,now:f.time}).observe();
  assert.deepEqual(observation.workers.map(worker=>[worker.id,worker.state]),[['0rridyauv8m9y6','running']]);
  assert.equal(observation.busyJobs,1);assert.equal(f.managementCalls().length,3,'exactly one fresh workers read');
  // A contradiction that survives the fresh read still fails, after exactly one re-read.
  const g=setup(),stuck=g.client(endpointId);await stuck.release();g.advance(3000);
  g.health=()=>veraHealth({running:1},{inProgress:1});
  await assert.rejects(createMovingDriftObserver({profile,provider:stuck,now:g.time}).observe(),error=>error.code==='drift_observation_unverified');
  assert.equal(g.managementCalls().length,3);
  // A receipt read by this observation is not re-read, even though the clock
  // moves on and the health answer arrives after it.
  const h=setup();h.tickPerCall=100;h.health=()=>veraHealth({running:1},{inProgress:1});
  await assert.rejects(createMovingDriftObserver({profile,provider:h.client(endpointId),now:h.time}).observe(),error=>error.code==='drift_observation_unverified');
  assert.equal(h.managementCalls().length,2);
});

test('re-reads and quick retries use only the schedule share; a refused re-read is a contradiction, not busy',async()=>{
  const endpointId='1pt07624s5iqfg',profile={id:'vera',endpointId};
  // Schedule share 2 of 6: two scheduled reads, then scheduled reads are refused while demand still reads.
  const f=v2Fixture({ids:[endpointId],budgetPerMinute:6,observationBudgetPerMinute:2});
  f.state[endpointId].list={endpointVersion:1,workers:[veraWorker('0rridyauv8m9y6','IDLE')]};f.health=()=>veraHealth({idle:1,ready:1});
  const client=f.client(endpointId),observer=createMovingDriftObserver({profile,provider:client,now:f.time});
  assert.ok(await observer.observe());assert.equal(f.managementCalls().length,2,'workers + configuration, scheduled');
  f.advance(5001);await assert.rejects(observer.observe(),error=>error.code==='drift_busy');
  assert.equal(f.managementCalls().length,2);
  for(let i=0;i<4;i++)await client.release({maxAgeMs:0});
  assert.equal(f.managementCalls().length,6,'demand keeps its own share while the schedule is refused');
  // A contradiction whose re-read the schedule share refuses fails as unverified, never as busy.
  const g=v2Fixture({ids:[endpointId],budgetPerMinute:6,observationBudgetPerMinute:2});
  g.state[endpointId].list={endpointVersion:1,workers:[veraWorker('0rridyauv8m9y6','IDLE')]};g.health=()=>veraHealth({idle:1,ready:1});
  const shared=g.client(endpointId);
  // The first observation's two reads use the whole schedule share.
  assert.ok(await createMovingDriftObserver({profile,provider:shared,now:g.time}).observe());assert.equal(g.managementCalls().length,2);
  g.advance(3000);g.health=()=>veraHealth({running:1},{inProgress:1});
  await assert.rejects(createMovingDriftObserver({profile,provider:shared,now:g.time}).observe(),
    error=>error.code==='drift_observation_unverified');
  assert.equal(g.managementCalls().length,2,'the refused re-read sent nothing');
  // A provider rate-limit block is busy (nothing was read), not a contradiction.
  const h=v2Fixture({ids:[endpointId]});h.respond=()=>new Response(null,{status:429,headers:{'retry-after':'30'}});
  const blocked=createMovingDriftObserver({profile,provider:h.client(endpointId),now:h.time});
  await assert.rejects(blocked.observe(),error=>error.code==='drift_busy');
  h.respond=null;h.advance(1000);await assert.rejects(blocked.observe(),error=>error.code==='drift_busy');
});
