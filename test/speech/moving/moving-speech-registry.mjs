import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {startMovingSpeech,BANK_PREFLIGHT_MS} from '../../../services/game/speech/moving/speech-startup.mjs';
import {MOVING_SPEECH_REGISTRY_INTERVAL_MS} from '../../../services/game/speech/moving/moving-speech-registry.mjs';
import {loadMovingBankArtifacts,movingBankStorageOptions} from '../../../services/game/speech/moving/moving-speech-bank-artifacts.mjs';
import {withVerifiedPrivateMediaFile} from '../../../services/game/storage/blob-media.mjs';
import {createMovingSpeechSourceSet} from '../../../services/game/speech/moving/moving-speech-bank.mjs';
import {movingDriftConfiguration,movingDriftConfigurationWithBank} from '../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import {movingBankRecord,movingSpeechDocumentBanks,movingSpeechBankSummaries} from '../../../packages/presentation/server/moving-speech-bank-record.mjs';
import {main as migrate,planMovingBankMigration} from '../../../tools/moving-bank-migrate.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function until(check) { for (let turn=0;turn<100000;turn++) { if (check()) return; await settle(); } assert.fail('fixture did not settle'); }
function manualTimer() {
  const timers=[];
  const timer=(callback,ms)=>{const entry={callback,ms,cleared:false};timers.push(entry);return ()=>{entry.cleared=true;};};
  // Fires the newest armed registry interval (the bank deadlines use other durations).
  const tick=()=>{const entry=timers.findLast(e=>e.ms===MOVING_SPEECH_REGISTRY_INTERVAL_MS&&!e.cleared);assert.ok(entry,'registry timer armed');entry.cleared=true;entry.callback();};
  return {timer,timers,tick};
}

// A fake private Blob with real manifests: each bank is read and hash-checked by the real reader.
async function fixture(t,{envDealers=['dragan'],slots=['paow']}={}) {
  const cacheDir=await mkdtemp(join(tmpdir(),'speech-registry-'));
  t.after(()=>rm(cacheDir,{recursive:true,force:true}));
  // faults.get(pathname): true makes that private read fail like an unreachable store (503), 'missing' answers
  // as if the file were gone (404), a promise holds it.
  const files=new Map(),events=[],statuses=[],lanes=[],clock=manualTimer(),reads={manifest:0},faults={get:()=>false};
  function put(dealerId,bytes,extension,contentType,kind) {
    const sha256=hash(bytes),pathname=`croupier/media/dealers/${dealerId}/runtime/moving-bank/${randomUUID()}/${sha256}.${extension}`;
    const value={provider:'vercel-blob',pathname,sha256,size:bytes.length,contentType};
    files.set(pathname,{bytes,record:value,kind});return value;
  }
  function bank(dealerId,label='bank') {
    const videoId=randomUUID(),sourceSet=createMovingSpeechSourceSet({dealerId,
      clips:[{videoId,sha256:hash('source'+label),bytes:20,fps:24,frameCount:24,width:1080,height:1920}],rest:{videoId,frame:0}});
    const archive=put(dealerId,Buffer.from(`synthetic ${dealerId} ${label}`),'bin','application/octet-stream','archive');
    const receipt=put(dealerId,Buffer.from('{"verified":true}'),'json','application/json','receipt');
    const record=put(dealerId,Buffer.from(JSON.stringify({schemaVersion:1,sourceSet,archive,receipt})),'json','application/json','manifest');
    return {record,archive,sourceSet};
  }
  const field=(b,overrides={})=>({schemaVersion:1,record:b.record,bankHash:b.archive.sha256,sourceSetSha256:b.sourceSet.sourceSetSha256,
    enabled:true,jobId:null,builtAtMs:1_700_000_000_000,...overrides});
  const envBanks=Object.fromEntries(envDealers.map(id=>[id,bank(id)]));
  const profiles=[...envDealers.map(id=>({id,label:id,dealerId:id,endpointId:'endpoint'+id.replace(/-/g,''),releaseDigest:hash('release'),bankHash:envBanks[id].archive.sha256})),
    ...slots.map(id=>({id,label:id,dealerId:id,endpointId:'endpoint'+id.replace(/-/g,''),releaseDigest:hash('release'),bankHash:'document'}))];
  const env={PUBLIC_URL:'https://game.example.test',CROUPIER_MOVING_SPEECH_WORKER_ORIGIN:'https://worker.example.test',
    CROUPIER_MOVING_SPEECH_BANK_RECORDS:JSON.stringify(Object.fromEntries(envDealers.map(id=>[id,envBanks[id].record]))),CROUPIER_STUDIO_MOVING_DRIFT_API:'1',
    CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:JSON.stringify(profiles),CROUPIER_MOVING_SPEECH_RELEASE_SHA256:hash('release')};
  const bankOptions={...movingBankStorageOptions({get:async pathname=>{
    const fault=faults.get(pathname);
    if(fault===true)throw Error('synthetic outage');
    if(fault==='missing')return null;
    if(fault)await fault;
    const entry=files.get(pathname);if(!entry)return null;
    if(entry.kind==='manifest')reads.manifest++;
    return {statusCode:200,blob:{url:'https://fixture.private.blob.vercel-storage.com/'+pathname,pathname,size:entry.record.size,contentType:entry.record.contentType},
      stream:new Response(entry.bytes).body};
  }}),cacheDir,env:{BLOB_READ_WRITE_TOKEN:'synthetic-token'}};
  const doc={revision:'r1',value:{dealers:[...envDealers,...slots].map(id=>({id,label:id}))}};
  let lane=0;
  const service={cancelDealer:id=>{events.push('cancel:'+id);},addLane:l=>{events.push('add:'+l.bank.sourceSet.dealerId);lanes.push(l);},
    removeLane:async id=>{events.push('remove:'+id);},close:async()=>events.push('close:service')};
  const input={env,timer:clock.timer,onBank:status=>statuses.push(status),
    loadBank:(record,{signal})=>loadMovingBankArtifacts(record,{...bankOptions,signal}),
    verifyFile:(record,{signal})=>withVerifiedPrivateMediaFile(record,async()=>true,{...bankOptions,signal}),
    createLane:async({dealerId,profile,bank,configuration})=>{const n=++lane,name=`${dealerId}#${n}`;events.push('create:'+name);
      return {name,profile,configuration,bankHash:bank.archive.sha256,assertAvailable:async()=>{},
        sessions:{admit:async()=>{},reconcile:async()=>{events.push('reconcile:'+name);return {unresolved:[]};}},
        start:()=>events.push('start:'+name),close:async()=>events.push('close:'+name)};},
    createService:async()=>{events.push('service');return service;},
    readProject:async({signal})=>{assert.ok(signal instanceof AbortSignal);events.push('read:project');return structuredClone(doc);}};
  const setDoc=(id,value,revision)=>{const d=doc.value.dealers.find(row=>row.id===id);if(value===undefined)delete d.movingSpeech;else d.movingSpeech=value;doc.revision=revision;};
  return {input,events,statuses,lanes,clock,reads,faults,bank,field,envBanks,doc,setDoc,env,profiles,service};
}
const ofEvent=(statuses,event)=>statuses.filter(s=>s.event===event);

test('a bank written to the project document goes live without a restart, with the env profile\'s endpoint and the document\'s bank hash',async t=>{
  const f=await fixture(t),paow=f.bank('paow');
  const result=await startMovingSpeech(f.input);
  assert.equal(result.status,'ready');
  assert.deepEqual(result.lanes.map(l=>l.dealerId),['dragan']);
  await result.startVerification();
  await until(()=>result.registryStatus().live.length===0&&f.events.includes('read:project'));
  assert.equal(result.lanes[0].ready(),true,'the env bank serves once the first document read is done');
  // Admin writes the field; the next interval takes it into service. No restart, no env change.
  f.setDoc('paow',f.field(paow),'r2');f.clock.tick();
  await until(()=>f.events.includes('start:paow#2'));
  assert.deepEqual(f.events.filter(e=>/paow/.test(e)),['create:paow#2','reconcile:paow#2','add:paow','start:paow#2']);
  const added=f.lanes.at(-1);
  assert.equal(added.bank.archive.sha256,paow.archive.sha256);assert.equal(added.ready,undefined,'a document lane is added only once verified');
  assert.deepEqual(result.registryStatus(),{failed:false,live:['paow'],conflicts:[]});
  assert.deepEqual(ofEvent(f.statuses,undefined).filter(s=>s.dealerId==='paow'),[{dealerId:'paow',state:'ready',source:'document'}]);
  await result.close();
});

test('the profile follows the document bank: endpoint and release from env, bankHash from the field',async t=>{
  const f=await fixture(t),paow=f.bank('paow'),seen=[];
  const create=f.input.createLane;f.input.createLane=async lane=>{seen.push(lane);return create(lane);};
  f.setDoc('paow',f.field(paow),'r1');
  const result=await startMovingSpeech(f.input);await result.startVerification();
  await until(()=>result.registryStatus().live.includes('paow'));
  const lane=seen.find(l=>l.dealerId==='paow'),envProfile=f.profiles.find(p=>p.dealerId==='paow');
  assert.equal(lane.profile.endpointId,envProfile.endpointId);assert.equal(lane.profile.releaseDigest,envProfile.releaseDigest);
  assert.equal(lane.profile.bankHash,paow.archive.sha256);
  assert.equal(lane.configuration.profiles.find(p=>p.dealerId==='paow').bankHash,paow.archive.sha256);
  assert.equal(lane.configuration.profiles.find(p=>p.dealerId==='dragan').bankHash,f.envBanks.dragan.archive.sha256,'other profiles unchanged');
  // The contract helper: no profile or a bad hash gives no configuration.
  const configuration=movingDriftConfiguration(f.env);
  assert.equal(movingDriftConfigurationWithBank(configuration,'astrid',paow.archive.sha256),null);
  assert.equal(movingDriftConfigurationWithBank(configuration,'paow','document'),null);
  await result.close();
});

test('a changed bank replaces the lane: the new lane is verified first, the old drift loop stops before the new starts, no second recovery',async t=>{
  const f=await fixture(t),first=f.bank('paow','one'),second=f.bank('paow','two');
  f.setDoc('paow',f.field(first),'r1');
  const result=await startMovingSpeech(f.input);await result.startVerification();
  await until(()=>f.events.includes('start:paow#2'));
  f.setDoc('paow',f.field(second,{builtAtMs:1_700_000_100_000}),'r2');f.clock.tick();
  await until(()=>f.events.includes('start:paow#3'));
  assert.deepEqual(f.events.filter(e=>/paow/.test(e)),['create:paow#2','reconcile:paow#2','add:paow','start:paow#2',
    'create:paow#3','add:paow','close:paow#2','start:paow#3']);
  assert.equal(f.lanes.at(-1).bank.archive.sha256,second.archive.sha256);
  assert.equal(f.events.includes('remove:paow'),false,'a replacement never cancels the old lane\'s running attempts');
  await result.close();
});

test('a conflicting bank (same dealer in env and document, other hash) turns that dealer off until they agree',async t=>{
  const f=await fixture(t),other=f.bank('dragan','other');
  f.setDoc('dragan',f.field(other),'r1');
  const result=await startMovingSpeech(f.input);await result.startVerification();
  await until(()=>f.events.includes('read:project'));await until(()=>result.registryStatus().conflicts.length===1);
  assert.equal(result.lanes[0].ready(),false);
  assert.ok(f.events.includes('cancel:dragan'));
  assert.deepEqual(ofEvent(f.statuses,'moving_speech_bank_conflict'),[{event:'moving_speech_bank_conflict',dealerId:'dragan',state:'unavailable',reason:'moving_speech_bank_conflict'}]);
  assert.equal(f.events.some(e=>e.startsWith('create:dragan#2')),false,'a conflict never builds a lane from the document');
  // The same hash as env (the migrated field) is no conflict.
  f.setDoc('dragan',f.field(f.envBanks.dragan),'r2');f.clock.tick();
  await until(()=>result.registryStatus().conflicts.length===0);
  assert.equal(result.lanes[0].ready(),true);
  await result.close();
});

test('a rejected document bank turns off only its dealer and is not retried until its field changes',async t=>{
  const f=await fixture(t,{slots:['paow','vera-v1']}),paow=f.bank('paow'),vera=f.bank('vera-v1');
  // A bank hash that is not the manifest's archive: rejected.
  f.setDoc('paow',f.field(paow,{bankHash:hash('wrong')}),'r1');f.setDoc('vera-v1',f.field(vera),'r1');
  const result=await startMovingSpeech(f.input);await result.startVerification();
  await until(()=>result.registryStatus().live.includes('vera-v1'));
  const rejected=ofEvent(f.statuses,'moving_speech_bank_rejected');
  assert.equal(rejected.length,1);assert.equal(rejected[0].dealerId,'paow');assert.equal(rejected[0].state,'unavailable');
  assert.equal(f.events.some(e=>e.startsWith('add:paow')),false);
  assert.equal(result.lanes[0].ready(),true,'the env dealer is untouched');
  const before=f.reads.manifest;
  f.doc.revision='r2';f.clock.tick();await until(()=>f.events.filter(e=>e==='read:project').length===2);await settle();
  assert.equal(f.reads.manifest,before,'the same rejected field is not loaded again');
  assert.equal(ofEvent(f.statuses,'moving_speech_bank_rejected').length,1,'one log line, not one per interval');
  // A field that does not validate at all is rejected the same way, without a Blob read.
  f.setDoc('paow',{...f.field(paow),extra:true},'r3');f.clock.tick();
  await until(()=>ofEvent(f.statuses,'moving_speech_bank_rejected').some(s=>s.reason==='moving_bank_document_invalid'));
  assert.equal(f.reads.manifest,before);
  await result.close();
});

test('a passing read failure is no rejection: retried after 1, 2, 4, 8 intervals up to 5 minutes without a field change, the revision read again until it got through',async t=>{
  const f=await fixture(t),paow=f.bank('paow');
  let outage=true,attempts=0;
  f.faults.get=pathname=>{ if (!pathname.includes('/paow/')) return false; attempts++; return outage; };
  f.input.readProjectRevision=async({signal})=>{assert.ok(signal instanceof AbortSignal);return f.doc.revision;};
  f.setDoc('paow',f.field(paow),'r1');
  const result=await startMovingSpeech(f.input);await result.startVerification();
  const armed=()=>f.clock.timers.some(e=>e.ms===MOVING_SPEECH_REGISTRY_INTERVAL_MS&&!e.cleared);
  const projectReads=()=>f.events.filter(e=>e==='read:project').length;
  await until(armed);
  assert.deepEqual(ofEvent(f.statuses,'moving_speech_bank_retry'),[{event:'moving_speech_bank_retry',dealerId:'paow',state:'unavailable',source:'document',reason:'bank_read_failed'}]);
  assert.equal(ofEvent(f.statuses,'moving_speech_bank_rejected').length,0,'a store outage is not a fault of the bank');
  assert.equal(result.lanes[0].ready(),true,'the env dealer serves meanwhile');
  // Tick 1 was the start; the same field (and the same revision) is tried again on ticks 2, 4, 8, 16 and then every 10.
  const tried=[1];
  for (let tick=2;tick<=26;tick++) {
    const before=attempts,reads=projectReads();
    f.clock.tick();await until(()=>projectReads()===reads+1&&armed());
    if (attempts>before) tried.push(tick);
  }
  assert.deepEqual(tried,[1,2,4,8,16,26]);
  assert.equal(projectReads(),26,'an unread revision makes every interval read the document');
  assert.equal(ofEvent(f.statuses,'moving_speech_bank_retry').length,1,'one log line, not one per attempt');
  // The store is back: the next due attempt takes the bank into service, and then the revision counts as read.
  outage=false;
  for (let tick=27;tick<=36&&!result.registryStatus().live.includes('paow');tick++) { const reads=projectReads();f.clock.tick();await until(()=>projectReads()===reads+1&&armed()); }
  assert.deepEqual(result.registryStatus().live,['paow']);
  const reads=projectReads();f.clock.tick();await until(armed);await settle();
  assert.equal(projectReads(),reads,'the same revision is not read again once every bank got through');
  await result.close();
});

test('a bank deadline is a passing failure (retried), a missing manifest a rejection (kept off until the field changes)',async t=>{
  const f=await fixture(t,{slots:['paow','vera-v1']}),paow=f.bank('paow'),vera=f.bank('vera-v1');
  const held=new Promise(()=>{});
  f.faults.get=pathname=>pathname.includes('/paow/')?held:pathname===vera.record.pathname?'missing':false;
  f.setDoc('paow',f.field(paow),'r1');f.setDoc('vera-v1',f.field(vera),'r1');
  const result=await startMovingSpeech(f.input);await result.startVerification();
  // Banks are verified one at a time (paow first, in document order): its read hangs until the 5 s deadline fires.
  await until(()=>f.events.includes('read:project')&&f.clock.timers.filter(e=>e.ms===BANK_PREFLIGHT_MS&&!e.cleared).length===1);
  const deadline=f.clock.timers.find(e=>e.ms===BANK_PREFLIGHT_MS&&!e.cleared);deadline.cleared=true;deadline.callback();
  await until(()=>ofEvent(f.statuses,'moving_speech_bank_retry').length===1&&ofEvent(f.statuses,'moving_speech_bank_rejected').length===1);
  assert.deepEqual(ofEvent(f.statuses,'moving_speech_bank_retry').map(s=>[s.dealerId,s.reason]),[['paow','bank_preflight_timeout']]);
  assert.deepEqual(ofEvent(f.statuses,'moving_speech_bank_rejected').map(s=>[s.dealerId,s.reason]),[['vera-v1','configuration_or_bank_invalid']]);
  assert.deepEqual(result.registryStatus().live,[]);
  await result.close();
});

test('a document bank without an env drift profile stays off (no endpoint); a disabled or removed bank leaves service',async t=>{
  const f=await fixture(t),astrid=f.bank('astrid6'),paow=f.bank('paow');
  f.doc.value.dealers.push({id:'astrid6',label:'Astrid'});
  f.setDoc('astrid6',f.field(astrid),'r1');f.setDoc('paow',f.field(paow),'r1');
  const result=await startMovingSpeech(f.input);await result.startVerification();
  await until(()=>result.registryStatus().live.includes('paow'));
  assert.deepEqual(ofEvent(f.statuses,'moving_speech_bank_no_endpoint').map(s=>s.dealerId),['astrid6']);
  assert.equal(f.events.some(e=>e.includes('astrid6')),false);
  f.setDoc('paow',f.field(paow,{enabled:false}),'r2');f.clock.tick();
  await until(()=>f.events.includes('remove:paow'));
  await until(()=>f.events.includes('close:paow#2'));
  assert.deepEqual(result.registryStatus().live,[]);
  await result.close();
});

test('release 1: no env bank at all ({}) starts when a profile is a document slot, and the document carries the banks',async t=>{
  const f=await fixture(t,{envDealers:[],slots:['paow']}),paow=f.bank('paow');
  assert.equal(f.env.CROUPIER_MOVING_SPEECH_BANK_RECORDS,'{}');
  f.setDoc('paow',f.field(paow),'r1');
  const result=await startMovingSpeech(f.input);
  assert.equal(result.status,'ready');assert.deepEqual(result.lanes,[]);
  await result.startVerification();
  await until(()=>result.registryStatus().live.includes('paow'));
  assert.deepEqual(f.events.filter(e=>/paow/.test(e)),['create:paow#1','reconcile:paow#1','add:paow','start:paow#1']);
  await result.close();
  // Without the registry nothing could serve: speech stays unavailable, as before.
  const g=await fixture(t,{envDealers:[],slots:['paow']});delete g.input.readProject;
  assert.equal((await startMovingSpeech(g.input)).status,'unavailable');
  // Every profile names a hash: an empty map is still refused.
  const h=await fixture(t,{slots:[]});
  h.input.env.CROUPIER_MOVING_SPEECH_BANK_RECORDS='{}';
  assert.equal((await startMovingSpeech(h.input)).status,'unavailable');
});

test('without the registry only env banks get lanes; a profile that names a hash still needs its env bank',async t=>{
  const f=await fixture(t);delete f.input.readProject;
  const result=await startMovingSpeech(f.input);
  assert.equal(result.status,'ready');assert.deepEqual(result.lanes.map(l=>l.dealerId),['dragan']);
  assert.equal(result.registryStatus(),null);
  await result.startVerification();assert.equal(result.lanes[0].ready(),true);
  assert.equal(f.events.includes('read:project'),false);
  await result.close();
  // A profile slot must not name a bank hash of its own.
  const g=await fixture(t);
  g.profiles.find(p=>p.dealerId==='paow').bankHash=hash('stale');g.input.env.CROUPIER_STUDIO_MOVING_DRIFT_PROFILES=JSON.stringify(g.profiles);
  assert.equal((await startMovingSpeech(g.input)).status,'unavailable');
  // An env record outside its dealer's moving-bank folder is refused by the shared prefix rule.
  const h=await fixture(t,{slots:[]});delete h.input.readProject;
  h.input.env.CROUPIER_MOVING_SPEECH_BANK_RECORDS=JSON.stringify({dragan:{...h.envBanks.dragan.record,pathname:h.envBanks.dragan.record.pathname.replace('/dragan/','/paow/')}});
  assert.equal((await startMovingSpeech(h.input)).status,'unavailable');
});

test('a document read failure keeps env banks serving and logs registry_read_failed; close stops the interval',async t=>{
  const f=await fixture(t);f.input.readProject=async()=>{throw Error('synthetic database down');};
  const result=await startMovingSpeech(f.input);await result.startVerification();
  await until(()=>f.statuses.some(s=>s.event==='moving_speech_registry_unavailable'));
  assert.equal(result.lanes[0].ready(),true);
  assert.equal(JSON.stringify(f.statuses).includes('synthetic'),false);
  await result.close();
  assert.ok(f.clock.timers.filter(e=>e.ms===MOVING_SPEECH_REGISTRY_INTERVAL_MS).every(e=>e.cleared));
  assert.equal(BANK_PREFLIGHT_MS,5000);
});

test('the shared record contract: the same prefix rule for env and document banks; the field parser trusts nothing else',()=>{
  const sha=hash('x'),record={provider:'vercel-blob',pathname:`croupier/media/dealers/vera-v1/runtime/moving-bank/${randomUUID()}/${sha}.json`,sha256:sha,size:10,contentType:'application/json'};
  assert.deepEqual(movingBankRecord('vera-v1',record),record);
  for (const [dealerId,value] of [['maud',record],['vera-v1',{...record,size:128*1024+1}],['vera-v1',{...record,contentType:'application/octet-stream'}],
    ['vera-v1',{...record,pathname:record.pathname.replace('runtime/moving-bank','runtime/other')}],['Vera',record]])
    assert.throws(()=>movingBankRecord(dealerId,value),/moving_bank_record_invalid/);
  const field={schemaVersion:1,record,bankHash:sha,sourceSetSha256:sha,enabled:true,jobId:null,builtAtMs:1};
  const project={dealers:[{id:'vera-v1',movingSpeech:field},{id:'maud',movingSpeech:{...field,record}},{id:'paow'},{id:'kevin',movingSpeech:{...field,jobId:'x'}}]};
  const {banks,invalid}=movingSpeechDocumentBanks(project);
  assert.deepEqual([...banks.keys()],['vera-v1']);assert.deepEqual(invalid,['kevin','maud']);
  assert.deepEqual(movingSpeechDocumentBanks({dealers:[{id:'vera-v1',movingSpeech:field},{id:'vera-v1'}]}).invalid,['vera-v1']);
  // Admin's view: served when a profile gives the endpoint and no different env bank exists.
  const configuration={profiles:[{dealerId:'vera-v1',bankHash:'document'},{dealerId:'dragan',bankHash:hash('env')}]};
  const summaries=movingSpeechBankSummaries({configuration,project:{dealers:[{id:'vera-v1',movingSpeech:field},{id:'dragan',movingSpeech:{...field,record:{...record,pathname:record.pathname.replace('vera-v1','dragan')}}}]}});
  assert.deepEqual(Object.fromEntries(summaries),{'vera-v1':{bankHash:sha,builtAtMs:1,enabled:true,source:'document'},
    dragan:{bankHash:sha,builtAtMs:1,enabled:false,source:'document'}});
  // A disabled document bank leaves the env bank in charge; without a profile a document bank is not served.
  const disabled=movingSpeechBankSummaries({configuration,project:{dealers:[{id:'dragan',movingSpeech:{...field,enabled:false,record:{...record,pathname:record.pathname.replace('vera-v1','dragan')}}}]}});
  assert.deepEqual(disabled.get('dragan'),{bankHash:hash('env'),builtAtMs:null,enabled:true,source:'env'});
  const unprofiled=movingSpeechBankSummaries({configuration:{profiles:[]},project:{dealers:[{id:'vera-v1',movingSpeech:field}]}});
  assert.equal(unprofiled.get('vera-v1').enabled,false);
});

test('migration script: dry run by default prints the document field for Vera and Maud; --apply needs an https url and the Admin token',async t=>{
  const f=await fixture(t,{envDealers:['vera-v1','maud','dragan'],slots:[]}),lines=[];
  const banks={};
  for (const id of ['vera-v1','maud']) banks[f.envBanks[id].record.pathname]={sourceSet:f.envBanks[id].sourceSet,archive:f.envBanks[id].archive};
  const fake=async record=>banks[record.pathname];
  const plan=await planMovingBankMigration({env:f.env,loadBank:fake,now:()=>42});
  assert.deepEqual(plan.map(r=>[r.dealerId,r.status]),[['vera-v1','ready'],['maud','ready']]);
  assert.deepEqual(plan[0].field,{schemaVersion:1,record:f.envBanks['vera-v1'].record,bankHash:f.envBanks['vera-v1'].archive.sha256,
    sourceSetSha256:f.envBanks['vera-v1'].sourceSet.sourceSetSha256,enabled:true,jobId:null,builtAtMs:42});
  let posted=0;
  assert.equal(await migrate([],{env:{...f.env,STUDIO_WORKER_ADMIN_TOKEN:'t'.repeat(40)},loadBank:fake,out:line=>lines.push(line),fetchImpl:async()=>{posted++;}}),0);
  assert.equal(posted,0,'dry run sends nothing');
  const receipt=JSON.parse(lines[0]);assert.equal(receipt.mode,'dry-run');assert.equal(lines[0].includes('t'.repeat(40)),false);
  assert.equal(await migrate(['--apply'],{env:f.env,loadBank:fake,out:()=>{}}),2);
  assert.equal(await migrate(['--apply','--url','http://admin.example.test/x'],{env:{...f.env,STUDIO_WORKER_ADMIN_TOKEN:'t'.repeat(40)},loadBank:fake,out:()=>{}}),2);
  const sent=[];
  assert.equal(await migrate(['--apply','--url','https://admin.example.test/admin-app/api/x'],{env:{...f.env,STUDIO_WORKER_ADMIN_TOKEN:'t'.repeat(40)},loadBank:fake,
    out:line=>lines.push(line),fetchImpl:async(url,init)=>{sent.push(JSON.parse(init.body).dealerId);assert.equal(init.headers.authorization,'Bearer '+'t'.repeat(40));return {ok:true,status:200};}}),0);
  assert.deepEqual(sent,['vera-v1','maud']);assert.equal(lines.at(-1).includes('t'.repeat(40)),false);
  // A profile whose bank hash differs from the manifest is never migrated.
  const profiles=f.profiles.map(p=>p.dealerId==='maud'?{...p,bankHash:hash('other')}:p);
  const mismatch=await planMovingBankMigration({env:{...f.env,CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:JSON.stringify(profiles)},loadBank:fake});
  assert.deepEqual(mismatch.map(r=>r.reason),[null,'profile_bank_mismatch']);
});
