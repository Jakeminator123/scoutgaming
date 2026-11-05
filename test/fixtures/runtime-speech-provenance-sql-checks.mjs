import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {boundSpeechFixture} from './runtime-speech-provenance.mjs';
import {runtimeRetirementInput} from './runtime-retirement-runner.mjs';
import {createEmptyRuntimeMediaCatalog,runtimeCatalogRevision} from '../../packages/studio-registry/server/runtime-catalog.mjs';
import {planRuntimeObjectRetirement,replanPendingRuntimeObjectRetirement,markRuntimeObjectsPending,resumeRuntimeObjectRetirement} from '../../ops/neon-studio/runtime-object-retirement.mjs';
import {createSpeechJournal} from '../../services/game/speech/postgres-speech-journal.mjs';

const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};

// Existing verified loopback fixture only. Two real PostgreSQL connections and
// pg_locks establish waiting; PGlite does not prove advisory-lock contention.
export async function runRuntimeSpeechProvenanceSqlChecks({pool,concurrency=true}){
 const cases=concurrency?['pending','replan','rebind'].flatMap(stage=>['admission','recovery'].flatMap(operation=>['speech','retirement'].map(first=>[stage,operation,first])))
  :[['rebind','admission','sql'],['rebind','recovery','sql']];
 for(const [stage,operation,first] of cases){
  const environment='qa_bound_'+randomBytes(5).toString('hex'),scope={environment,workspaceId:'owner'},f=boundSpeechFixture();
  for(const value of [f.session,f.request,f.bound,f.media,f.profileRow])value.environment_id=environment;
  f.options.boundSpeechBanks[0].environment=environment;
  const empty=createEmptyRuntimeMediaCatalog(),revision=runtimeCatalogRevision(empty);
  const options={...runtimeRetirementInput(),scope,pool,...(operation==='recovery'?f.options:{}),actor:'qa',confirm:true,
   assertCutover:async({plan})=>({planHash:plan.planHash,storeId:plan.storeId,target:plan.target,receiptHash:'f'.repeat(64)})};
  const observed=[],gates=[],speechReached=deferred(),speechHold=deferred();let observeSpeech=false;
  gates.push(speechHold);
  const speechPool={async connect(){const c=await pool.connect();return {release:()=>c.release(),async query(sql,args){
   if(observeSpeech&&sql.includes('/* speech:lock */')){
    const pid=(await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    if(first==='retirement')speechReached.resolve(pid);
    const result=await c.query(sql,args);
    if(first==='speech'){speechReached.resolve();await speechHold.promise;}return result;
   }return c.query(sql,args);
  }};}};
  // Historical test clock keeps the real journal's leases valid for admission
  // but expired against retirement's database clock. No paid/provider port exists.
  const journal=await createSpeechJournal({pool:speechPool,environmentId:environment,now:()=>1});
  const insert=async(query,table,row)=>{const entries=Object.entries(row);await query(`INSERT INTO croupier_studio.${table}(${entries.map(([key])=>key).join(',')}) VALUES(${entries.map((_,i)=>'$'+(i+1)).join(',')})`,entries.map(([,value])=>value!==null&&typeof value==='object'?JSON.stringify(value):value));};
  try{
   await pool.query('INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,$2,$3,$4::jsonb)',[environment,scope.workspaceId,revision,JSON.stringify(empty)]);
   await insert(pool.query.bind(pool),'documents',{environment_id:environment,workspace_id:f.bound.workspace_id,kind:'project',revision:f.bound.project_revision,value:f.profileRow.value});
   await insert(pool.query.bind(pool),'media_records',f.media);
   let lease;
   if(operation==='recovery'){
    await insert(pool.query.bind(pool),'speech_execution_leases',{environment_id:environment,resource:'stream-session',holder_id:'test-holder',fence:1,expires_at_ms:0,recovery_only:false});
    for(const [table,row]of [['speech_requests',f.request],['gpu_sessions',f.session],['moving_speech_bindings',f.bound]])await insert(pool.query.bind(pool),table,row);
   }else{
    await journal.initializeBudgetPolicy({dailyBudgetMicroUsd:100,confirmation:'verified-new-empty-cost-journal'});
    lease=await journal.acquireLease({resource:'stream-session',holderId:'test-holder'});
   }
   const oldPlan=options.expectedPlan=(await planRuntimeObjectRetirement(options)).plan;
   if(stage!=='pending')await markRuntimeObjectsPending(options);
   if(stage==='rebind')options.expectedPlan=(await replanPendingRuntimeObjectRetirement(options)).plan;
   const write=()=>operation==='recovery'?journal.acquireLease({resource:'stream-session',holderId:'recovered-holder',recoveryOnly:true})
    :journal.reserveMovingSession({scope:{environment,workspaceId:f.bound.workspace_id},ownerHash:f.request.owner_hash,requestId:f.request.request_id,
     fingerprint:f.request.fingerprint,binding:f.bound.binding,mediaReferences:f.bound.media_references,projectRevision:f.bound.project_revision,
     budgetId:f.bound.budget_id,totalBudgetMicroUsd:100,reserveMicroUsd:10,currentBudgetMicroUsd:100,
     sessionId:f.session.session_id,endpointId:f.session.endpoint_id,lease,workerState:{workers:0,busy:0,available:0}});
   const retire=pool=>stage==='replan'?replanPendingRuntimeObjectRetirement({...options,pool}):markRuntimeObjectsPending({...options,pool});
   const rejection={code:operation==='admission'?'studio_runtime_retirement_speech_provenance_incomplete':'studio_runtime_retirement_plan_changed'};
   const catalog=async()=>(await pool.query('SELECT revision,value FROM croupier_studio.runtime_media_catalogs WHERE environment_id=$1 AND workspace_id=$2',[environment,scope.workspaceId])).rows[0];
   const before=await catalog();
   let providerCalls=0;const provider={verifyStore:async()=>{providerCalls++;return options.storeId;},head:async()=>{providerCalls++;return null;},delete:async()=>assert.fail('verified absent object must not be deleted')};
   async function waiting(pid){
    const deadline=Date.now()+2000;
    while(Date.now()<deadline){if((await pool.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND pid=$1) AS waiting",[pid])).rows[0].waiting)return;await new Promise(resolve=>setTimeout(resolve,10));}
    assert.fail(stage+'/'+operation+'/'+first+' must actually wait on the other PostgreSQL session');
   }
   observeSpeech=concurrency;
   if(!concurrency){
    await write();await assert.rejects(resumeRuntimeObjectRetirement({...options,expectedPlan:oldPlan,provider}),rejection);
   }else if(first==='speech'){
    const speech=write();observed.push(speech);await Promise.race([speechReached.promise,speech.then(()=>assert.fail('journal must hold speech fence'))]);
    const reached=deferred();
    const observedPool={async connect(){const c=await pool.connect();return {on:c.on.bind(c),removeListener:c.removeListener.bind(c),release:discard=>c.release(discard),async query(sql,args){if(sql.includes('runtime-retirement:speech-lock')&&args[0]==='croupier:speech:'+environment)reached.resolve((await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);return c.query(sql,args);}};}};
    const pending=stage==='replan'&&operation==='recovery'?retire(observedPool):assert.rejects(retire(observedPool),rejection);
    observed.push(pending);const pid=await Promise.race([reached.promise,pending.then(()=>assert.fail('retirement did not acquire speech fence'))]);await waiting(pid);
    speechHold.resolve();await speech;const result=await pending;
    if(result?.plan)assert.equal(result.plan.speech.sessions[0].session.lease_fence,2,'replan inspects committed recovery after waiting');
    assert.deepEqual(await catalog(),before,'failed admission/rebind or a proposal never removes or changes tombstones');
   }else{
    const reached=deferred(),hold=deferred();gates.push(hold);
    const heldPool={async connect(){const c=await pool.connect();return {on:c.on.bind(c),removeListener:c.removeListener.bind(c),release:discard=>c.release(discard),async query(sql,args){const result=await c.query(sql,args);if(sql.includes('runtime-retirement:speech-lock')&&args[0]==='croupier:speech:'+environment){reached.resolve();await hold.promise;}return result;}};}};
    const pending=retire(heldPool);observed.push(pending);await Promise.race([reached.promise,pending.then(()=>assert.fail('retirement must hold speech fence'))]);
    const speech=write();observed.push(speech);const pid=await Promise.race([speechReached.promise,speech.then(()=>assert.fail('journal must wait for retirement'))]);await waiting(pid);
    hold.resolve();const result=await pending;await speech;
    if(result?.plan)await assert.rejects(markRuntimeObjectsPending({...options,expectedPlan:result.plan}),rejection);
    await assert.rejects(resumeRuntimeObjectRetirement({...options,provider}),rejection);
   }
   observeSpeech=false;assert.equal(providerCalls,0);
   // The actual admission is now fully attributed only through fresh measured
   // bank inputs. Unknown sessions/inputs above could never bypass the fence.
   Object.assign(options,f.options);const saved=await catalog();
   if(!saved.value.runtimeObjectRetirements){options.expectedPlan=(await planRuntimeObjectRetirement(options)).plan;await markRuntimeObjectsPending(options);}
   else if(saved.value.runtimeObjectRetirements[0].planHash!==options.expectedPlan.planHash)options.expectedPlan=oldPlan;
   const prior=options.expectedPlan,pending=await catalog(),proposal=await replanPendingRuntimeObjectRetirement(options);
   assert.deepEqual(await catalog(),pending);options.expectedPlan=proposal.plan;
   await assert.rejects(resumeRuntimeObjectRetirement({...options,provider}),{code:'studio_runtime_retirement_pending_mismatch'});assert.equal(providerCalls,0);
   const audits=async()=>(await pool.query("SELECT count(*)::int AS n FROM croupier_studio.audit_events WHERE environment_id=$1 AND workspace_id=$2 AND subject='runtime-object-retirement'",[environment,scope.workspaceId])).rows[0].n;
   const beforeAudit=await audits();
   await markRuntimeObjectsPending(options);const rebound=await catalog();
   assert.notEqual(rebound.revision,pending.revision);assert.equal(await audits(),beforeAudit+1);
   assert.deepEqual(rebound.value.runtimeObjectRetirements,pending.value.runtimeObjectRetirements.map(entry=>({...entry,planHash:proposal.plan.planHash})));
   assert.equal((await markRuntimeObjectsPending(options)).changed,false);assert.equal(await audits(),beforeAudit+1);
   await assert.rejects(replanPendingRuntimeObjectRetirement({...options,expectedPlan:prior}),{code:'studio_runtime_retirement_pending_mismatch'});
   await resumeRuntimeObjectRetirement({...options,provider});assert.equal((await catalog()).value.runtimeObjectRetirements[0].state,'deleted');
   await assert.rejects(replanPendingRuntimeObjectRetirement(options),{code:'studio_runtime_retirement_pending_state_changed'});
  }finally{
   for(const gate of gates)gate.resolve();
   await Promise.allSettled(observed);
   for(const table of ['moving_speech_bindings','gpu_reservations','gpu_sessions','gpu_budget_policies','speech_requests','speech_execution_leases','media_records','document_history','documents','audit_events','runtime_media_catalogs'])await pool.query(`DELETE FROM croupier_studio.${table} WHERE environment_id=$1`,[environment]);
  }
 }
 await runOperationChecks({pool,concurrency});
}

async function runOperationChecks({pool,concurrency}){
 const cases=concurrency?['provider-first','rebind-first','partial']:['partial'];
 for(const mode of cases){
  const environment='qa_operations_'+randomBytes(5).toString('hex'),scope={environment,workspaceId:'owner'},f=boundSpeechFixture();
  for(const value of [f.session,f.request,f.bound,f.media,f.profileRow])value.environment_id=environment;
  f.options.boundSpeechBanks[0].environment=environment;
  const empty=createEmptyRuntimeMediaCatalog(),options={...runtimeRetirementInput({twoObjects:true}),...f.options,scope,pool,actor:'qa',confirm:true,
   assertCutover:async({plan})=>({planHash:plan.planHash,storeId:plan.storeId,target:plan.target,receiptHash:'f'.repeat(64)})};
  const observed=[],hold=deferred(),entered=deferred(),waitingForLock=deferred();let calls=0,paused=false;
  const present=new Set(options.objects.map(object=>object.pathname)),deletes=[];
  const provider={verifyStore:async()=>{calls++;return options.storeId;},head:async object=>{
   calls++;if(mode==='provider-first'&&!paused){paused=true;entered.resolve();await hold.promise;}
   return present.has(object.pathname)?object:null;
  },delete:async object=>{deletes.push(object.pathname);present.delete(object.pathname);}};
  const insert=async(table,row)=>{const entries=Object.entries(row);await pool.query(`INSERT INTO croupier_studio.${table}(${entries.map(([key])=>key).join(',')}) VALUES(${entries.map((_,i)=>'$'+(i+1)).join(',')})`,entries.map(([,value])=>value!==null&&typeof value==='object'?JSON.stringify(value):value));};
  const catalog=async()=>(await pool.query('SELECT revision,value FROM croupier_studio.runtime_media_catalogs WHERE environment_id=$1 AND workspace_id=$2',[environment,scope.workspaceId])).rows[0];
  const observe=(block=false)=>({async connect(){const c=await pool.connect();let first=true;return {on:c.on.bind(c),removeListener:c.removeListener.bind(c),release:discard=>c.release(discard),async query(sql,args){
   if(first&&sql.includes('runtime-retirement:operation-lock')){
    first=false;const pid=(await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    if(!block)waitingForLock.resolve(pid);
    const result=await c.query(sql,args);if(block){entered.resolve();await hold.promise;}return result;
   }return c.query(sql,args);
  }};}});
  async function waiting(operation){
   const pid=await Promise.race([waitingForLock.promise,operation.then(()=>assert.fail(mode+' must wait on the operations fence'))]);
   const deadline=Date.now()+2000;
   while(Date.now()<deadline){if((await pool.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND pid=$1) AS waiting",[pid])).rows[0].waiting)return;await new Promise(resolve=>setTimeout(resolve,10));}
   assert.fail(mode+' must establish actual two-session advisory contention');
  }
  try{
   await insert('runtime_media_catalogs',{environment_id:environment,workspace_id:scope.workspaceId,revision:runtimeCatalogRevision(empty),value:empty});
   await insert('documents',{environment_id:environment,workspace_id:f.bound.workspace_id,kind:'project',revision:f.bound.project_revision,value:f.profileRow.value});
   await insert('media_records',f.media);
   await insert('speech_execution_leases',{environment_id:environment,resource:'stream-session',holder_id:'test-holder',fence:1,expires_at_ms:0,recovery_only:false});
   for(const [table,row]of [['speech_requests',f.request],['gpu_sessions',f.session],['moving_speech_bindings',f.bound]])await insert(table,row);
   const original=options.expectedPlan=(await planRuntimeObjectRetirement(options)).plan;await markRuntimeObjectsPending(options);
   const proposal=(await replanPendingRuntimeObjectRetirement(options)).plan;
   if(mode==='provider-first'){
    const running=resumeRuntimeObjectRetirement({...options,provider});observed.push(running);
    await Promise.race([entered.promise,running.then(()=>assert.fail('provider head did not pause'))]);
    const before=await catalog();assert.equal(before.value.runtimeObjectRetirements[0].planHash,original.planHash);
    const rebind=assert.rejects(markRuntimeObjectsPending({...options,expectedPlan:proposal,pool:observe()}),{code:'studio_runtime_retirement_pending_state_changed'});observed.push(rebind);
    await waiting(rebind);assert.deepEqual(await catalog(),before);assert.equal(deletes.length,0);
    hold.resolve();assert.equal((await running).completed,2);await rebind;assert.equal(deletes.length,2);
   }else if(mode==='rebind-first'){
    const rebind=markRuntimeObjectsPending({...options,expectedPlan:proposal,pool:observe(true)});observed.push(rebind);
    await Promise.race([entered.promise,rebind.then(()=>assert.fail('rebind did not hold operations fence'))]);
    const stale=assert.rejects(resumeRuntimeObjectRetirement({...options,provider,pool:observe()}),{code:'studio_runtime_retirement_pending_mismatch'});observed.push(stale);
    await waiting(stale);assert.equal(calls,0);hold.resolve();await rebind;await stale;assert.equal(calls,0);
    assert.equal((await resumeRuntimeObjectRetirement({...options,expectedPlan:proposal,provider})).completed,2);
   }else{
    // A real disjoint journal recovery must complete while the retirement holds
    // operations locks, between first deleted-CAS and second provider read.
    const journal=await createSpeechJournal({pool,environmentId:environment,now:()=>1});let stage=0;
    const recover=async()=>journal.acquireLease({resource:'stream-session',holderId:'new-disjoint-holder',recoveryOnly:true});
    let change=async()=>{await recover();};
    if(!concurrency){
     // PGlite is a single backend: release the runner at that boundary, then
     // apply the same real journal write. Cross-session claims stay in CI.
     change=async()=>{throw Error('partial batch boundary');};
    }
    await assert.rejects(resumeRuntimeObjectRetirement({...options,provider,assertCutover:async input=>{
     if(input.stage==='provider'&&++stage===2)await change();return options.assertCutover(input);
    }}),concurrency?{code:'studio_runtime_retirement_plan_changed'}:undefined);
    if(!concurrency)await recover();
    const partial=await catalog(),completed=partial.value.runtimeObjectRetirements.find(entry=>entry.state==='deleted');
    assert.ok(completed);assert.equal(deletes.length,1);assert.equal(partial.value.runtimeObjectRetirements.filter(entry=>entry.state==='pending').length,1);
    const next=(await replanPendingRuntimeObjectRetirement(options)).plan;assert.deepEqual(await catalog(),partial);
    const count=calls;await assert.rejects(resumeRuntimeObjectRetirement({...options,provider}),{code:'studio_runtime_retirement_plan_changed'});assert.equal(calls,count);
    options.expectedPlan=next;await markRuntimeObjectsPending(options);
    const proof={...completed,planHash:next.planHash,deletedPlanHash:original.planHash};
    assert.deepEqual((await catalog()).value.runtimeObjectRetirements.find(entry=>entry.object.pathname===completed.object.pathname),proof);
    assert.equal((await resumeRuntimeObjectRetirement({...options,provider})).completed,2);assert.equal(deletes.length,2);
    assert.deepEqual((await catalog()).value.runtimeObjectRetirements.find(entry=>entry.object.pathname===completed.object.pathname),proof);
   }
   // No session advisory lock may be left on a pooled backend after any path.
   for(const object of options.objects){const key='croupier:runtime-retirement-operation:'+object.pathname;
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory' AND database=(SELECT oid FROM pg_database WHERE datname=current_database())
     AND classid=((hashtextextended($1,0)>>32)&4294967295)::oid AND objid=(hashtextextended($1,0)&4294967295)::oid AND objsubid=1`,[key])).rows[0].n,0);
   }
  }finally{
   hold.resolve();await Promise.allSettled(observed);
   for(const table of ['moving_speech_bindings','gpu_reservations','gpu_sessions','gpu_budget_policies','speech_requests','speech_execution_leases','media_records','document_history','documents','audit_events','runtime_media_catalogs'])await pool.query(`DELETE FROM croupier_studio.${table} WHERE environment_id=$1`,[environment]);
  }
 }
}
