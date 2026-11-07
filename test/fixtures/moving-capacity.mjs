// `api` picks the receipt shape: 'v1' (REST v1 template corroboration, fallback)
// or 'v2' (management API: version-bound endpoint configuration + workers list).
export function movingCapacityFixture({warm=true, endpointId='endpointfixture', now=Date.now(), api='v1'}={}) {
  const image='ghcr.io/jakeminator123/moving-gpu-worker@sha256:'+'a'.repeat(64);
  const worker={id:'owned-pod',state:'active',image,version:3,isStale:false};
  const health={workers:{idle:0,running:warm?1:0,initializing:0,ready:0,throttled:0,unhealthy:0},
    jobs:{completed:1,failed:0,inProgress:0,inQueue:0,retried:0}};
  if (api==='v2') return {schemaVersion:1,observedAtMs:now,health,
    release:{expectedImage:image,endpoint:{id:endpointId,image},observedAtMs:now,
      configCorroboration:{source:'endpoint-config',endpointId,endpointVersion:3,observedAtMs:now-60000},
      workersCorroboration:{source:'endpoint-workers',endpointId,observedAtMs:now,count:warm?1:0},
      workers:{endpointVersion:3,workersMax:1,workers:warm?[worker]:[]},
      capacity:{workersMin:0,workersMax:1,idleTimeout:60,executionTimeoutMs:180000,gpuCount:1,activePods:warm?[{...worker}]:[]}}};
  return {schemaVersion:1,observedAtMs:now,health,
    release:{expectedImage:image,endpoint:{id:endpointId,image},observedAtMs:now,
      templateCorroboration:{source:'full-template',templateId:'owned-template',observedAtMs:now},
      workers:{endpointVersion:3,workersMax:1,workers:warm?[worker]:[]},
      capacity:{workersMin:0,workersMax:1,idleTimeout:60,templateId:'owned-template',activePods:warm?[worker]:[]}}};
}
