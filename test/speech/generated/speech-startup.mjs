import {EventEmitter} from 'node:events';
import {createServer} from 'node:http';
import {startChildren,waitForChild} from '../../../ops/cloud/process-group.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {startMovingSpeech,BANK_PREFLIGHT_MS,BANK_ARCHIVE_VERIFY_MS} from '../../../services/game/speech/moving/speech-startup.mjs';
import {loadMovingBankArtifacts,movingBankStorageOptions} from '../../../services/game/speech/moving/moving-speech-bank-artifacts.mjs';
import {withVerifiedPrivateMediaFile} from '../../../services/game/storage/blob-media.mjs';
import {createMovingSpeechSourceSet} from '../../../services/game/speech/moving/moving-speech-bank.mjs';
import {StudioError} from '../../../packages/shared/studio-error.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
// Every deadline in these tests is injected and fired explicitly: no test waits on wall-clock time.
function manualTimer() {
  const timers=[];
  const timer=(callback,ms)=>{const entry={callback,ms,cleared:false};timers.push(entry);return ()=>{entry.cleared=true;};};
  const fire=entry=>{assert.ok(entry&&!entry.cleared,'timer is armed');entry.callback();};
  return {timer,timers,fire};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
// Bounded by event-loop turns, not by time.
async function until(check) { for (let turn=0;turn<100000;turn++) { if (check()) return; await settle(); } assert.fail('fixture did not settle'); }
const isRead=event=>event.startsWith('read:');
const lifecycle=events=>events.filter(event=>!isRead(event));

async function fixture(t,{dealers=['dragan'],fault,beforeGet,onBodyCancel}={}) {
  const cacheDir=await mkdtemp(join(tmpdir(),'speech-startup-'));
  t.after(()=>rm(cacheDir,{recursive:true,force:true}));
  const files=new Map(),banks={},archives={},profiles=[],events=[],bankStatus=[],clock=manualTimer();
  function record(dealerId,bytes,extension,contentType,kind) {
    const sha256=hash(bytes),pathname=`croupier/media/dealers/${dealerId}/runtime/moving-bank/${randomUUID()}/${sha256}.${extension}`;
    const value={provider:'vercel-blob',pathname,sha256,size:bytes.length,contentType};
    files.set(pathname,{bytes,record:value,kind});return value;
  }
  for (const dealerId of dealers) {
    const videoId=randomUUID(),sourceSet=createMovingSpeechSourceSet({dealerId,
      clips:[{videoId,sha256:hash('source'),bytes:20,fps:24,frameCount:24,width:1080,height:1920}],rest:{videoId,frame:0}});
    const archive=record(dealerId,Buffer.from('synthetic bank'),'bin','application/octet-stream','archive');
    const receipt=record(dealerId,Buffer.from('{"verified":true}'),'json','application/json','receipt');
    archives[dealerId]=archive;
    banks[dealerId]=record(dealerId,Buffer.from(JSON.stringify({schemaVersion:1,sourceSet,archive,receipt})),'json','application/json','manifest');
    profiles.push({id:dealerId,label:dealerId,dealerId,endpointId:'endpoint'+dealerId,
      releaseDigest:hash('release'),bankHash:archive.sha256});
  }
  const env={PUBLIC_URL:'https://game.example.test',CROUPIER_MOVING_SPEECH_WORKER_ORIGIN:'https://worker.example.test',
    CROUPIER_MOVING_SPEECH_BANK_RECORDS:JSON.stringify(banks),CROUPIER_STUDIO_MOVING_DRIFT_API:'1',
    CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:JSON.stringify(profiles),CROUPIER_MOVING_SPEECH_RELEASE_SHA256:hash('release')};
  const bankOptions={...movingBankStorageOptions({get:async(pathname,options)=>{
    if(beforeGet)await beforeGet(options);
    const entry=files.get(pathname);if(!entry)return null;
    events.push('read:'+entry.kind);
    if(['missing','receipt-missing'].includes(fault)&&entry.kind===(fault==='missing'?'archive':'receipt'))return null;
    if(fault==='timeout')throw new DOMException('synthetic private provider timeout','TimeoutError');
    const bytes=fault==='hash'&&entry.kind==='archive'?Buffer.alloc(entry.bytes.length):entry.bytes;
    return {statusCode:200,blob:{url:'https://fixture.private.blob.vercel-storage.com/'+pathname,pathname,
      size:entry.record.size,contentType:entry.record.contentType},stream:onBodyCancel
      ? new ReadableStream({start:controller=>controller.enqueue(bytes),cancel:onBodyCancel}) : new Response(bytes).body};
  }}),cacheDir,env:{BLOB_READ_WRITE_TOKEN:'synthetic-token'}};
  const input={env,timer:clock.timer,onBank:status=>bankStatus.push(status),
    loadBank:(record,{signal})=>loadMovingBankArtifacts(record,{...bankOptions,signal}),
    verifyFile:(record,{signal})=>withVerifiedPrivateMediaFile(record,async()=>true,{...bankOptions,signal}),
    createLane:async({dealerId})=>{events.push('create:'+dealerId);return {
      // The lost-reply health read must never delay listen: startup always defers it.
      sessions:{reconcile:async options=>{events.push('reconcile:'+dealerId);assert.deepEqual(options,{deferExpiredRelease:true});return {unresolved:[]};}},
      start:()=>events.push('start:'+dealerId),close:async()=>events.push('close:'+dealerId)};},
    createService:async()=>{events.push('service');return {cancelDealer(){},close:async()=>events.push('close:service')};}};
  // Holds the archive read (only) until the test releases it or its signal aborts.
  const holdArchives=()=>{
    const gate=deferred(),signals=[],verify=input.verifyFile;
    input.verifyFile=async(record,options)=>{
      if(record.contentType!=='application/octet-stream')return verify(record,options);
      signals.push(options.signal);
      await new Promise((resolve,reject)=>{gate.promise.then(resolve);options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true});});
      return verify(record,options);
    };
    return {release:gate.resolve,signals};
  };
  return {input,events,cacheDir,banks,archives,profiles,bankStatus,clock,holdArchives};
}

for (const fault of ['receipt-missing','timeout']) test(`real bank reader rejects ${fault} before any provider lane`,async t=>{
  const {input,events,cacheDir}=await fixture(t,{fault});
  const result=await startMovingSpeech(input);
  assert.equal(result.status,'unavailable');assert.equal(result.service,null);
  assert.ok(events.length);assert.ok(events.every(isRead));assert.equal(events.includes('read:archive'),false);
  assert.equal((await readdir(cacheDir)).some(name=>name.endsWith('.part')),false);
  assert.equal(JSON.stringify(result).includes('synthetic'),false);
});

for (const fault of ['missing','hash']) test(`archive ${fault} keeps only that dealer off after readiness`,async t=>{
  const {input,cacheDir,bankStatus}=await fixture(t,{fault,dealers:['dragan','paow']});
  const result=await startMovingSpeech(input);
  assert.equal(result.status,'ready');
  const statuses=await result.startVerification();
  assert.deepEqual(statuses,[{dealerId:'dragan',state:'unavailable',reason:'configuration_or_bank_invalid'},
    {dealerId:'paow',state:'unavailable',reason:'configuration_or_bank_invalid'}]);
  assert.deepEqual([...bankStatus].sort((a,b)=>a.dealerId.localeCompare(b.dealerId)),statuses);assert.ok(result.lanes.every(lane=>lane.ready()===false));
  assert.equal((await readdir(cacheDir)).some(name=>name.endsWith('.part')),false);
  assert.equal(JSON.stringify(statuses).includes('synthetic'),false);
  await result.close();
});

test('missing map, wrong dealer, bank/profile hash and invalid worker origin deny speech',async t=>{
  for (const mutate of [
    f=>f.input.env.CROUPIER_MOVING_SPEECH_BANK_RECORDS='null',
    f=>f.input.env.CROUPIER_MOVING_SPEECH_BANK_RECORDS=JSON.stringify({paow:f.banks.dragan}),
    f=>{f.profiles[0].bankHash=hash('wrong');f.input.env.CROUPIER_STUDIO_MOVING_DRIFT_PROFILES=JSON.stringify(f.profiles);},
    f=>f.input.env.CROUPIER_MOVING_SPEECH_WORKER_ORIGIN='http://wrong.example.test',
  ]) {
    const f=await fixture(t);mutate(f);const result=await startMovingSpeech(f.input);
    assert.equal(result.status,'unavailable');assert.equal(result.service,null);
    assert.ok(f.events.every(isRead));assert.equal(f.events.includes('read:archive'),false);
  }
});

test('manifests and receipts verify before journals; no archive byte is read before startVerification; each dealer turns on after its archive',async t=>{
  const f=await fixture(t,{dealers:['dragan','paow']}),held=f.holdArchives();
  const result=await startMovingSpeech(f.input);assert.equal(result.status,'ready');
  assert.deepEqual(f.events.slice(0,4).sort(),['read:manifest','read:manifest','read:receipt','read:receipt']);
  assert.deepEqual(f.events.slice(4),['create:dragan','create:paow','reconcile:dragan','reconcile:paow','service','start:dragan','start:paow']);
  // Startup (the readiness window) is over: still no archive read, deadline or status.
  await settle();
  assert.equal(held.signals.length,0);assert.equal(f.events.includes('read:archive'),false);assert.equal(f.clock.timers.length,1);
  assert.deepEqual(result.lanes.map(lane=>lane.ready()),[false,false]);assert.deepEqual(f.bankStatus,[]);
  const banks=result.startVerification();assert.equal(result.startVerification(),banks,'a second call starts nothing new');
  await until(()=>held.signals.length===2);
  assert.deepEqual(result.lanes.map(lane=>lane.ready()),[false,false]);assert.deepEqual(f.bankStatus,[]);
  held.release();
  assert.deepEqual(await banks,[{dealerId:'dragan',state:'ready'},{dealerId:'paow',state:'ready'}]);
  // Reported in completion order; one line per dealer.
  assert.deepEqual([...f.bankStatus].sort((a,b)=>a.dealerId.localeCompare(b.dealerId)),await banks);
  assert.deepEqual(result.lanes.map(lane=>lane.ready()),[true,true]);
  assert.equal(f.events.filter(event=>event==='read:archive').length,2);
  // Background archive deadlines were armed and are released once verified.
  const archiveTimers=f.clock.timers.slice(1);
  assert.deepEqual(archiveTimers.map(entry=>[entry.ms,entry.cleared]),[[BANK_ARCHIVE_VERIFY_MS,true],[BANK_ARCHIVE_VERIFY_MS,true]]);
  await result.close();assert.deepEqual(f.events.slice(-3).sort(),['close:dragan','close:paow','close:service']);
});

test('parallel banks keep record order when a later bank finishes first',async t=>{
  const f=await fixture(t,{dealers:['dragan','paow']}),gate=deferred(),load=f.input.loadBank;
  f.input.loadBank=async(record,options)=>{if(record.pathname===f.banks.dragan.pathname)await gate.promise;return load(record,options);};
  const pending=startMovingSpeech(f.input);
  await until(()=>f.events.includes('read:receipt'));
  assert.deepEqual(lifecycle(f.events),[]);
  gate.resolve();
  const result=await pending;
  assert.deepEqual(result.lanes.map(lane=>lane.dealerId),['dragan','paow']);
  assert.deepEqual(lifecycle(f.events).slice(0,2),['create:dragan','create:paow']);
  await result.close();
});

test('an expected bank rejection never aborts a sibling, so a later fatal error still wins',async t=>{
  const f=await fixture(t,{dealers:['dragan','paow']}),gate=deferred(),failure=new TypeError('synthetic programming failure');let sibling;
  f.input.loadBank=async(record,{signal})=>{
    if(record.pathname===f.banks.dragan.pathname)throw new StudioError('synthetic missing bank',404);
    sibling=signal;await gate.promise;throw failure;
  };
  const pending=startMovingSpeech(f.input);
  await until(()=>sibling);await settle();await settle();
  assert.equal(sibling.aborted,false,'the expected rejection settled first and did not abort paow');
  gate.resolve();
  await assert.rejects(pending,error=>error===failure);
  assert.deepEqual(f.events,[]);assert.equal(f.clock.timers.length,1);assert.equal(f.clock.timers[0].cleared,true);
});

test('a fatal bank error aborts its pending siblings at once and is thrown; an expected one alone degrades',async t=>{
  for (const [failure,expect] of [[new StudioError('synthetic missing bank',404),'unavailable'],[new TypeError('synthetic programming failure'),'fatal']]) {
    const f=await fixture(t,{dealers:['dragan','paow']});let sibling;
    f.input.loadBank=async(record,{signal})=>{
      if(record.pathname===f.banks.paow.pathname)throw failure;
      sibling=signal;return new Promise(()=>{});
    };
    const pending=startMovingSpeech(f.input);
    if(expect==='unavailable') {
      // The hung sibling keeps its read until the one shared deadline.
      await until(()=>sibling);await settle();assert.equal(sibling.aborted,false);
      f.clock.fire(f.clock.timers[0]);
      const result=await pending;
      assert.equal(result.status,'unavailable');assert.equal(result.reason,'bank_preflight_timeout');
    } else await assert.rejects(pending,error=>error===failure);
    assert.equal(sibling.aborted,true);assert.deepEqual(f.events,[]);
    assert.equal(f.clock.timers.length,1);assert.equal(f.clock.timers[0].cleared,true);
  }
});

test('second journal failure is fatal, closes prior lane and background verification, starts no provider work',async t=>{
  const f=await fixture(t,{dealers:['dragan','paow']}),held=f.holdArchives();
  const create=f.input.createLane,failure=Object.assign(Error('synthetic database unavailable'),{code:'42P01'});
  f.input.createLane=async lane=>{if(lane.dealerId==='paow')throw failure;return create(lane);};
  await assert.rejects(startMovingSpeech(f.input),error=>error===failure);
  assert.deepEqual(lifecycle(f.events),['create:dragan','close:dragan']);
  assert.equal(held.signals.length,0);assert.equal(f.events.includes('read:archive'),false);assert.deepEqual(f.bankStatus,[]);
});

test('recovery and late startup failures close every acquired lane and listener',async t=>{
  for(const stage of ['recovery','start']) {
    const {input,events,bankStatus}=await fixture(t,{dealers:['dragan','paow']});
    const create=input.createLane,failure=Error('synthetic '+stage);
    input.createLane=async lane=>{const runtime=await create(lane);if(lane.dealerId==='paow') {
      if(stage==='recovery')runtime.sessions.reconcile=async()=>{throw failure;};
      else runtime.start=()=>{throw failure;};
    }return runtime;};
    await assert.rejects(startMovingSpeech(input),error=>error===failure);
    assert.ok(events.includes('close:dragan'));assert.ok(events.includes('close:paow'));
    assert.equal(events.includes('close:service'),stage==='start');
    // A failed startup never verified an archive, so it can never have reported a dealer 'ready'.
    await settle();assert.equal(events.includes('read:archive'),false);assert.deepEqual(bankStatus,[]);
  }
});

test('unexpected artifact programming error and mandatory public origin remain fatal',async t=>{
  const {input}=await fixture(t),failure=new TypeError('synthetic programming failure');
  input.loadBank=async()=>{throw failure;};
  await assert.rejects(startMovingSpeech(input),error=>error===failure);
  input.env.PUBLIC_URL='invalid';await assert.rejects(startMovingSpeech(input),/PUBLIC_URL/);
});

test('hanging real Blob read degrades at the bank deadline and cannot create late provider resources',async t=>{
  let release,started,seenSignal,bodyCancelled=false;
  const began=new Promise(resolve=>started=resolve),hold=new Promise(resolve=>release=resolve);
  const f=await fixture(t,{beforeGet:async({abortSignal})=>{seenSignal=abortSignal;started();await hold;},onBodyCancel:()=>{bodyCancelled=true;}});
  let settled;const readFinished=new Promise(resolve=>settled=resolve);
  const load=f.input.loadBank;f.input.loadBank=(...args)=>load(...args).finally(settled);
  const pending=startMovingSpeech(f.input);
  await began;
  assert.equal(f.clock.timers.length,1);assert.equal(f.clock.timers[0].ms,BANK_PREFLIGHT_MS);
  f.clock.fire(f.clock.timers[0]);
  const result=await pending;
  assert.equal(result.reason,'bank_preflight_timeout');assert.equal(result.service,null);
  assert.equal(seenSignal.aborted,true);
  release();
  // Observe the real reader finishing after cancellation, including its late body cleanup.
  await readFinished;
  assert.deepEqual(f.events,['read:manifest']);assert.equal(bodyCancelled,true);
  assert.deepEqual(await readdir(f.cacheDir),[]);
});

test('one deadline is shared by every bank and stage, not restarted for every read',async t=>{
  const f=await fixture(t,{dealers:['dragan','paow']}),gate=deferred();let calls=0;
  const load=f.input.loadBank;
  f.input.loadBank=async(...args)=>{calls++;await gate.promise;return load(...args);};
  const pending=startMovingSpeech({...f.input,bankTimeoutMs:100});
  await until(()=>calls===2);
  assert.deepEqual(f.clock.timers.map(entry=>entry.ms),[100]);
  f.clock.fire(f.clock.timers[0]);
  const result=await pending;
  assert.equal(result.reason,'bank_preflight_timeout');
  gate.resolve();await settle();await settle();
  assert.equal(f.clock.timers.length,1);assert.ok(f.events.every(isRead));
  assert.equal(f.events.includes('read:receipt'),false);
});

test('archive deadline, unexpected archive error and shutdown keep dealers off without stopping the game',async t=>{
  // Deadline: only the hung dealer stays off; the other dealer turns on.
  {
    const f=await fixture(t,{dealers:['dragan','paow']}),verify=f.input.verifyFile;let hung;
    f.input.verifyFile=(record,options)=>{
      if(record.pathname===f.archives.dragan.pathname){hung=options.signal;return new Promise(()=>{});}
      return verify(record,options);
    };
    const result=await startMovingSpeech(f.input);assert.equal(result.status,'ready');
    const banks=result.startVerification();
    const draganTimer=f.clock.timers[1];assert.equal(draganTimer.ms,BANK_ARCHIVE_VERIFY_MS);
    await until(()=>result.lanes[1].ready());
    assert.equal(result.lanes[0].ready(),false);
    f.clock.fire(draganTimer);
    assert.deepEqual(await banks,[{dealerId:'dragan',state:'unavailable',reason:'bank_verification_timeout'},{dealerId:'paow',state:'ready'}]);
    assert.equal(hung.aborted,true);assert.equal(result.lanes[0].ready(),false);
    await result.close();
  }
  // Unexpected filesystem or programming error after readiness: reported (with the
  // error) instead of thrown, and EVERY dealer of the process goes off, also one
  // already verified. The reporter cannot break startup.
  for (const failure of [new TypeError('synthetic programming failure'),Object.assign(Error('synthetic cache denied'),{code:'EACCES'})]) {
    const f=await fixture(t,{dealers:['dragan','paow']}),gate=deferred(),verify=f.input.verifyFile,errors=[];
    f.input.onBank=(status,error)=>{f.bankStatus.push(status);if(error)errors.push(error);throw Error('synthetic sink failure');};
    f.input.verifyFile=async(record,options)=>{
      if(record.pathname===f.archives.dragan.pathname){await gate.promise;throw failure;}
      return verify(record,options);
    };
    const result=await startMovingSpeech(f.input);assert.equal(result.status,'ready');
    const banks=result.startVerification();
    await until(()=>result.lanes[1].ready());
    gate.resolve();
    assert.deepEqual(await banks,[{dealerId:'dragan',state:'unavailable',reason:'bank_verification_error'},{dealerId:'paow',state:'ready'}]);
    assert.deepEqual(f.bankStatus,[{dealerId:'paow',state:'ready'},{dealerId:'dragan',state:'unavailable',reason:'bank_verification_error'},
      {dealerId:'paow',state:'unavailable',reason:'bank_verification_error'}]);
    assert.deepEqual(errors,[failure]);
    assert.deepEqual(result.lanes.map(lane=>lane.ready()),[false,false]);await result.close();
  }
  // An unexpected error stops the dealers still verifying, with the same reason.
  {
    const f=await fixture(t,{dealers:['dragan','paow']}),verify=f.input.verifyFile;let pending;
    f.input.verifyFile=(record,options)=>{
      if(record.pathname===f.archives.paow.pathname){pending=options.signal;return new Promise(()=>{});}
      if(record.pathname!==f.archives.dragan.pathname)return verify(record,options);
      return verify(record,options).then(()=>{throw new TypeError('synthetic programming failure');});
    };
    const result=await startMovingSpeech(f.input);
    assert.deepEqual(await result.startVerification(),[{dealerId:'dragan',state:'unavailable',reason:'bank_verification_error'},
      {dealerId:'paow',state:'unavailable',reason:'bank_verification_error'}]);
    assert.equal(pending.aborted,true);assert.deepEqual(result.lanes.map(lane=>lane.ready()),[false,false]);
    await result.close();
  }
  // Shutdown aborts a pending archive read; a late result cannot turn the dealer on.
  {
    const f=await fixture(t),held=f.holdArchives();
    const result=await startMovingSpeech(f.input);
    const banks=result.startVerification();await until(()=>held.signals.length===1);
    await result.close();
    assert.equal(held.signals[0].aborted,true);
    assert.deepEqual(await banks,[{dealerId:'dragan',state:'unavailable',reason:'closed'}]);
    held.release();await settle();
    assert.equal(result.lanes[0].ready(),false);assert.deepEqual(f.bankStatus,[]);
  }
  // A real deadline that fires before a concurrent close is reported as a timeout, not hidden as 'closed'.
  {
    const f=await fixture(t),held=f.holdArchives();
    const result=await startMovingSpeech(f.input);
    const banks=result.startVerification();await until(()=>held.signals.length===1);
    f.clock.fire(f.clock.timers[1]);const closing=result.close();
    assert.deepEqual(await banks,[{dealerId:'dragan',state:'unavailable',reason:'bank_verification_timeout'}]);
    assert.deepEqual(f.bankStatus,await banks);await closing;
  }
  // Closed before the server listened: no archive is read and nothing is reported.
  {
    const f=await fixture(t),held=f.holdArchives();
    const result=await startMovingSpeech(f.input);
    await result.close();
    assert.deepEqual(await result.startVerification(),[{dealerId:'dragan',state:'unavailable',reason:'closed'}]);
    await settle();
    assert.equal(held.signals.length,0);assert.equal(f.clock.timers.length,1);
    assert.equal(result.lanes[0].ready(),false);assert.deepEqual(f.bankStatus,[]);
  }
});

test('production bank deadline leaves margin to actual supervisor readiness and hanging work cannot stop game admission', {timeout:15000},async t=>{
  const f=await fixture(t);let signal,release;
  const held=new Promise(resolve=>release=resolve);
  f.input.loadBank=async(_record,options)=>{signal=options.signal;await held;return {};};
  const child=new EventEmitter();child.pid=42;child.exitCode=null;child.signalCode=null;
  child.kill=()=>{child.signalCode='SIGTERM';queueMicrotask(()=>child.emit('close'));};
  let ready=false,budget;
  const server=createServer((_request,response)=>{response.writeHead(ready?200:503);response.end();});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{release();server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
  const initialized=startMovingSpeech(f.input).then(result=>{assert.equal(result.reason,'bank_preflight_timeout');ready=true;return result;});
  const group=await startChildren({web:{command:'synthetic',args:[],env:{}}},{
    portCheck:async()=>{},spawnProcess:()=>child,
    wait:async(process,_url,accept,timeoutMs)=>{
      budget=timeoutMs;
      assert.ok(BANK_PREFLIGHT_MS<=timeoutMs/6,'one complete bank preflight consumes at most one sixth of supervisor budget');
      // The production deadline (not a shortened one) is what fires inside the supervisor window.
      await until(()=>signal);
      assert.deepEqual(f.clock.timers.map(entry=>entry.ms),[BANK_PREFLIGHT_MS]);
      f.clock.fire(f.clock.timers[0]);
      await waitForChild(process,`http://127.0.0.1:${server.address().port}/api/auth/access`,accept,timeoutMs);
    },
  });
  await initialized;
  assert.equal(budget,30000);
  assert.equal(signal.aborted,true);assert.deepEqual(f.events,[]);
  release();await settle();
  assert.deepEqual(f.events,[]);await group.stop();
});
