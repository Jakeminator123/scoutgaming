import test from 'node:test';
import assert from 'node:assert/strict';
import {createMovingSpeechRunPod} from '../../../services/game/speech/moving/moving-speech-runpod.mjs';
import {verifyMovingCapacity} from '../../../services/game/speech/moving/moving-speech-capacity.mjs';
const image='ghcr.io/jakeminator123/moving-gpu-worker@sha256:'+'a'.repeat(64);
const endpoint={id:'owned123',workersMin:0,workersMax:1,idleTimeout:5,executionTimeoutMs:180000,gpuCount:1,version:0,workers:[],templateId:'template123',template:{id:'template123',imageName:image}};
// REST v1 fallback (CROUPIER_MOVING_SPEECH_RUNPOD_API=v1); no shared receipt, so each release() reads anew.
const create=(fetchImpl)=>createMovingSpeechRunPod({endpointId:'owned123',apiKey:'test-credential',expectedImage:image,fetchImpl,api:'v1',receiptMaxAgeMs:0});
test('fresh endpoint gates pin owned digest, zero minimum, maximum one and actual worker version',async()=>{
  let data=structuredClone(endpoint);
  const client=create(async(url,opts)=>{assert.ok(url.endsWith('includeWorkers=true') || url==='https://rest.runpod.io/v1/templates/template123');assert.equal(opts.redirect,'error');return Response.json(url.includes('/templates/')?endpoint.template:data);});
  assert.equal((await client.release()).workers.endpointVersion,0);
  data.workers=[{imageName:image,slsVersion:0}];assert.equal((await client.release()).workers.workers[0].isStale,false);
  for(const change of [{workersMin:1},{workersMax:2},{idleTimeout:undefined},{idleTimeout:null},{idleTimeout:-1},{idleTimeout:61},{executionTimeoutMs:600000},{template:{imageName:'other'}},{workers:[{image:image,slsVersion:1}]}]){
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
const v2Endpoint={id:'owned123',name:'moving',type:'QUEUE',image,args:'',gpu:{pools:['ADA_24'],count:1},
  workers:{min:0,max:1,idleTimeout:5},scaling:{type:'REQUEST_COUNT',requestCount:1},timeout:180000,flashboot:'FLASHBOOT'};
const v2Worker=(changes={})=>({id:'worker123',status:'RUNNING',isStale:false,version:4,gpuCount:1,image,...changes});
const management=url=>url.startsWith('https://api.runpod.io/');
function v2Fixture({ids=['owned123'],budgetPerMinute}={}) {
  let time=100000;const calls=[],events=[];
  const state=Object.fromEntries(ids.map(id=>[id,{endpoint:{...structuredClone(v2Endpoint),id},
    list:{workers:[],summary:{running:0,idle:0,initializing:0,throttled:0,unhealthy:0,total:0},endpointVersion:4}}]));
  const fixture={time:()=>time,advance:ms=>{time+=ms;},calls,events,state,headers:{},respond:null};
  const fetchImpl=async(url,options)=>{
    calls.push({url,at:time});assert.equal(options.method,'GET');assert.equal(options.redirect,'error');
    assert.equal(options.headers.authorization,'Bearer test-credential');
    if(fixture.respond){const response=fixture.respond(url);if(response)return response;}
    const match=/^https:\/\/api\.runpod\.io\/v2\/serverless\/([a-z0-9]+)(\/workers)?$/.exec(url);
    if(match)return Response.json(match[2]?state[match[1]].list:state[match[1]].endpoint,{headers:fixture.headers});
    const health=/^https:\/\/api\.runpod\.ai\/v2\/([a-z0-9]+)\/health$/.exec(url);
    assert.ok(health,'unexpected '+url);
    return Response.json({workers:{idle:0,running:fixture.health?.(health[1])??0,initializing:0,ready:0,throttled:0,unhealthy:0},
      jobs:{completed:0,failed:0,inProgress:0,inQueue:0,retried:0}});
  };
  fixture.controlPlane=createMovingRunPodControlPlane({apiKey:'test-credential',fetchImpl,now:()=>time,random:()=>0,
    log:event=>events.push(event),...(budgetPerMinute?{budgetPerMinute}:{})});
  fixture.client=(endpointId=ids[0])=>createMovingSpeechRunPod({endpointId,apiKey:'test-credential',expectedImage:image,
    fetchImpl,now:()=>time,controlPlane:fixture.controlPlane});
  fixture.managementCalls=()=>calls.filter(call=>management(call.url));
  return fixture;
}

test('v2 reads the serverless endpoint and its workers on api.runpod.io/v2 and keeps every release gate',async()=>{
  const f=v2Fixture(),receipt=await f.client().release();
  assert.deepEqual(f.calls.map(call=>call.url),['https://api.runpod.io/v2/serverless/owned123/workers','https://api.runpod.io/v2/serverless/owned123']);
  assert.equal(receipt.endpoint.image,image);assert.equal(receipt.workers.endpointVersion,4);
  assert.deepEqual({...receipt.capacity,activePods:undefined},{workersMin:0,workersMax:1,idleTimeout:5,executionTimeoutMs:180000,gpuCount:1,activePods:undefined});
  assert.deepEqual(receipt.configCorroboration,{source:'endpoint-config',endpointId:'owned123',endpointVersion:4,observedAtMs:100000});
  assert.deepEqual(receipt.workersCorroboration,{source:'endpoint-workers',endpointId:'owned123',observedAtMs:100000,count:0});
  assert.equal(receipt.templateCorroboration,undefined);assert.equal(receipt.capacity.templateId,undefined);
  const limits=[{workers:{min:1,max:1,idleTimeout:5}},{workers:{min:0,max:2,idleTimeout:5}},{workers:{min:0,max:1}},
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

test('v2 workers: listed workers occupy, foreign or stale releases fail, malformed lists are unknown',async()=>{
  for(const [status,state] of [['RUNNING','active'],['IDLE','active'],['INITIALIZING','active'],['THROTTLED','unknown'],['UNHEALTHY','unknown'],['PAUSED','unknown'],[undefined,'unknown']]){
    const f=v2Fixture();f.state.owned123.list.workers=[v2Worker({status})];
    const receipt=await f.client().release();
    assert.deepEqual(receipt.capacity.activePods,[{image,version:4,isStale:false,state,id:'worker123'}]);
  }
  const two=v2Fixture();two.state.owned123.list.workers=[v2Worker(),v2Worker({id:'worker456',status:'IDLE'})];
  await assert.rejects(two.client().release(),/moving_runpod_active_workers_exceeded/);
  for(const change of [{version:3},{version:null},{image:'foreign-image'},{image:null},{isStale:true},{status:'THROTTLED',version:5}]){
    const f=v2Fixture();f.state.owned123.list.workers=[v2Worker(change)];
    await assert.rejects(f.client().release(),/moving_worker_release_mismatch/,JSON.stringify(change));
  }
  for(const list of [null,{},{workers:null,endpointVersion:4},{workers:[],endpointVersion:null},{workers:[],endpointVersion:'4'},
    {workers:[],endpointVersion:-1},{workers:[{status:'RUNNING'}],endpointVersion:4},{workers:[v2Worker(),v2Worker()],endpointVersion:4}]){
    const f=v2Fixture();f.state.owned123.list=list;
    await assert.rejects(f.client().release(),/moving_runpod_workers_unknown/);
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
  // A caller can demand a younger receipt; maxAgeMs never extends past 10 s.
  const g=v2Fixture(),other=g.client();await other.release();g.advance(3000);
  await other.release({maxAgeMs:2000});assert.equal(g.calls.length,3);
  g.advance(10500);await other.release({maxAgeMs:60000});assert.equal(g.calls.length,4);
});

test('send requires a receipt that lists the started worker; a cold shared receipt is refreshed',async()=>{
  const f=v2Fixture(),client=f.client();
  const cold=await client.release();assert.deepEqual(cold.capacity.activePods,[]);
  f.state.owned123.list.workers=[v2Worker()];
  assert.deepEqual(await client.release(),cold,'admission and submit reuse the cold receipt');
  const send=await client.release({requireWorkers:true});
  assert.equal(send.capacity.activePods[0].id,'worker123');assert.equal(f.calls.length,3);
  await client.release({requireWorkers:true});assert.equal(f.calls.length,3,'a warm receipt is shared');
});

test('429 waits for Retry-After without a retry loop and logs only a sanitized quota event',async()=>{
  const f=v2Fixture(),client=f.client();
  f.respond=()=>new Response(JSON.stringify({title:'Too Many Requests',status:429,detail:'rate limit exceeded for the minute window'}),
    {status:429,headers:{'content-type':'application/problem+json','retry-after':'30',
      'ratelimit-policy':'"minute";q=90;w=60, "hour";q=1800;w=3600, "day";q=21600;w=86400',
      ratelimit:'"minute";r=0;t=30, "hour";r=1500;t=1800, "day";r=20000;t=40000'}});
  await assert.rejects(client.release(),/moving_runpod_unavailable/);assert.equal(f.calls.length,1);
  f.respond=null;
  for(let i=0;i<20;i++){f.advance(1400);await assert.rejects(client.release(),/moving_runpod_unavailable/);}
  assert.equal(f.calls.length,1,'no request before Retry-After has passed');
  assert.deepEqual(f.events,[{event:'moving_runpod_rate_limited',status:429,resource:'workers',window:'minute',
    policy:[{window:'minute',quota:90,windowSeconds:60},{window:'hour',quota:1800,windowSeconds:3600},{window:'day',quota:21600,windowSeconds:86400}],
    remaining:[{window:'minute',remaining:0,resetSeconds:30},{window:'hour',remaining:1500,resetSeconds:1800},{window:'day',remaining:20000,resetSeconds:40000}],
    retryAfterMs:30000}]);
  const logged=JSON.stringify(f.events);
  for(const secret of ['test-credential','https://','owned123','Bearer'])assert.equal(logged.includes(secret),false);
  f.advance(2001);const receipt=await client.release();assert.equal(receipt.endpoint.id,'owned123');assert.equal(f.calls.length,3);
  // Serverless health is a separate per-endpoint quota and is never blocked by the management block.
  f.respond=url=>management(url)?new Response('{}',{status:429,headers:{'retry-after':'600'}}):null;f.advance(10001);
  await assert.rejects(client.release(),/moving_runpod_unavailable/);
  assert.equal((await client.workerState()).workers,0);
});

test('a nearly empty RateLimit window backs off before the provider refuses, and Retry-After dates are honoured',async()=>{
  const f=v2Fixture(),client=f.client();
  // The last read of this receipt reports two requests left in the minute window.
  f.respond=url=>url.endsWith('/owned123')?Response.json(f.state.owned123.endpoint,
    {headers:{'ratelimit-policy':'"minute";q=90;w=60','ratelimit':'"minute";r=2;t=20'}}):null;
  await client.release();assert.equal(f.events[0].event,'moving_runpod_rate_backoff');assert.equal(f.events[0].retryAfterMs,20000);
  assert.equal(f.events[0].window,'minute');assert.equal(f.events[0].resource,'endpoint');
  f.respond=null;f.advance(10001);
  await assert.rejects(client.release(),/moving_runpod_unavailable/);assert.equal(f.calls.length,2);
  f.advance(10000);await client.release();assert.equal(f.calls.length,3);
  assert.equal(parseRunPodRetryAfterMs('Wed, 21 Oct 2026 07:28:00 GMT',Date.parse('Wed, 21 Oct 2026 07:27:00 GMT')),60000);
  assert.equal(parseRunPodRetryAfterMs('0'),0);assert.equal(parseRunPodRetryAfterMs('soon'),null);assert.equal(parseRunPodRetryAfterMs(undefined),null);
  assert.equal(parseRunPodRetryAfterMs('9999999'),null);assert.equal(parseRunPodRetryAfterMs('999999'),86400000);
  assert.deepEqual(parseRunPodRateLimitPolicy('"minute";q=60;w=60, "https://x";q=1, Bad Window;q=2'),[{window:'minute',quota:60,windowSeconds:60}]);
  // No headers: a 429 still waits a full minute instead of retrying at once.
  const g=v2Fixture(),other=g.client();g.respond=()=>new Response(null,{status:429});
  await assert.rejects(other.release());g.respond=null;g.advance(59999);await assert.rejects(other.release());assert.equal(g.calls.length,1);
});

test('the process-wide ceiling refuses reads beyond the budget without sending them',async()=>{
  const sub=v2Fixture({budgetPerMinute:3}),limited=sub.client();
  await limited.release();sub.advance(10001);await limited.release();sub.advance(10001);
  await assert.rejects(limited.release(),/moving_runpod_unavailable/);assert.equal(sub.calls.length,3);
  await assert.rejects(limited.release(),/moving_runpod_unavailable/);
  assert.equal(sub.events.length,1);assert.equal(sub.events[0].event,'moving_runpod_rate_budget');
  sub.advance(40000);await limited.release();assert.equal(sub.calls.length,4);
  assert.equal(MOVING_RUNPOD_CONTROL_BUDGET_PER_MINUTE,20);
  // Two endpoints share the key's ceiling and receipts stay per endpoint.
  const f=v2Fixture({ids:['owneda1','ownedb2']});
  const [ra,rb]=await Promise.all([f.client('owneda1').release(),f.client('ownedb2').release()]);
  assert.equal(ra.endpoint.id,'owneda1');assert.equal(rb.endpoint.id,'ownedb2');assert.equal(f.calls.length,4);
});

test('three profiles for a minute of observations and admissions stay within the new read budget',async()=>{
  const ids=['dealera1','dealerb2','dealerc3'],f=v2Fixture({ids});
  const profiles=ids.map((endpointId,index)=>({id:`p${index}`,endpointId}));
  const intervalMs=movingDriftObservationIntervalMs({profiles:profiles.length,readsPerObservation:f.controlPlane.readsPerObservation});
  assert.equal(intervalMs,15000);
  const lanes=profiles.map(profile=>{const provider=f.client(profile.endpointId);
    return {provider,observer:createMovingDriftObserver({profile,provider,now:f.time})};});
  const start=f.time(),results=[];
  // Every lane observes on its interval and speaks every 30 s: admission and
  // submit reuse the shared receipt, send needs a read that lists the started
  // worker (health reports the same worker while the job runs).
  f.health=endpointId=>f.state[endpointId].list.workers.length;
  for(let at=0;at<120000;at+=5000){
    if(at%intervalMs===0)for(const lane of lanes)results.push({at,kind:'observe',ok:await lane.observer.observe().then(()=>true,()=>false)});
    if(at%30000===5000)for(const [index,lane] of lanes.entries()){
      const list=f.state[ids[index]].list;
      const ok=await (async()=>{await lane.provider.release();await lane.provider.release();
        list.workers=[v2Worker()];try {await lane.provider.release({requireWorkers:true});} finally {list.workers=[];}})().then(()=>true,()=>false);
      results.push({at,kind:'speech',ok});
    }
    f.advance(5000);
  }
  const reads=from=>f.managementCalls().filter(call=>call.at-start>=from&&call.at-start<from+60000).length;
  // Scheduled observations: 3 profiles x 4 a minute = their 12 a minute share
  // (plus one configuration read per endpoint at start); the ceiling holds every minute.
  assert.equal(results.filter(r=>r.kind==='observe').length,24);
  assert.equal(3*60000/intervalMs,MOVING_RUNPOD_OBSERVATION_BUDGET_PER_MINUTE);
  assert.ok(reads(0)<=MOVING_RUNPOD_CONTROL_BUDGET_PER_MINUTE,`${reads(0)} reads in the first minute`);
  // Steady state: 3 x (4 observations + 2 sends) = 18 reads a minute, nothing refused.
  assert.equal(reads(60000),18);
  assert.deepEqual(results.filter(r=>r.at>=60000&&!r.ok),[]);
  // The first minute's three configuration reads push one observation past
  // the 20-read ceiling: refused without a request and logged once.
  assert.deepEqual(results.filter(r=>!r.ok).map(r=>[r.at,r.kind]),[[45000,'observe']]);
  assert.deepEqual(f.events.map(e=>e.event),['moving_runpod_rate_budget']);
  // Before this change: 2 s interval, REST v1, endpoint + template per observation and no sharing.
  assert.ok(reads(60000)*5<3*30*2,'at least five times fewer reads than the previous design');
});
