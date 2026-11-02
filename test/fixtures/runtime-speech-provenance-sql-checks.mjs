import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {boundSpeechFixture} from './runtime-speech-provenance.mjs';
import {runtimeRetirementInput} from './runtime-retirement-runner.mjs';
import {createEmptyRuntimeMediaCatalog,runtimeCatalogRevision} from '../../packages/studio-registry/server/runtime-catalog.mjs';
import {planRuntimeObjectRetirement,markRuntimeObjectsPending,resumeRuntimeObjectRetirement} from '../../ops/neon-studio/runtime-object-retirement.mjs';
import {lockLayerAssetScope} from '../../packages/studio-registry/server/layer-asset-lifecycle.mjs';

// Existing verified loopback fixture only. Two real PostgreSQL connections and
// pg_locks establish waiting; PGlite does not prove advisory-lock contention.
export async function runRuntimeSpeechProvenanceSqlChecks({pool,concurrency=true}){
 for(const [operation,first] of concurrency?[['admission','speech'],['admission','retirement'],['recovery','speech'],['recovery','retirement']]:[['recovery','sql']]){
  const environment='qa_bound_'+randomBytes(5).toString('hex'),scope={environment,workspaceId:'owner'},f=boundSpeechFixture();
  for(const value of [f.session,f.request,f.bound,f.media,f.profileRow])value.environment_id=environment;
  f.options.boundSpeechBanks[0].environment=environment;
  const empty=createEmptyRuntimeMediaCatalog(),revision=runtimeCatalogRevision(empty);
  const options={...runtimeRetirementInput(),scope,pool,...(operation==='recovery'?f.options:{}),actor:'qa',confirm:true,
   assertCutover:async({plan})=>({planHash:plan.planHash,storeId:plan.storeId,target:plan.target,receiptHash:'f'.repeat(64)})};
  let client,releasePending;const observed=[];
  const insert=async(query,table,row)=>{const entries=Object.entries(row);await query(`INSERT INTO croupier_studio.${table}(${entries.map(([key])=>key).join(',')}) VALUES(${entries.map((_,i)=>'$'+(i+1)).join(',')})`,entries.map(([,value])=>value!==null&&typeof value==='object'?JSON.stringify(value):value));};
  try{
   await pool.query('INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,$2,$3,$4::jsonb)',[environment,scope.workspaceId,revision,JSON.stringify(empty)]);
   await insert(pool.query.bind(pool),'speech_execution_leases',{environment_id:environment,resource:'stream-session',holder_id:'test-holder',fence:1,expires_at_ms:0,recovery_only:false});
   if(operation==='recovery'){
    await insert(pool.query.bind(pool),'documents',{environment_id:environment,workspace_id:f.bound.workspace_id,kind:'project',revision:f.bound.project_revision,value:f.profileRow.value});
    await insert(pool.query.bind(pool),'media_records',f.media);
    for(const [table,row]of [['speech_requests',f.request],['gpu_sessions',f.session],['moving_speech_bindings',f.bound]])await insert(pool.query.bind(pool),table,row);
   }
   options.expectedPlan=(await planRuntimeObjectRetirement(options)).plan;
   if(!concurrency){
    assert.equal(options.expectedPlan.speech.sessions.length,1);
    await markRuntimeObjectsPending(options);
    await pool.query('UPDATE croupier_studio.gpu_sessions SET lease_fence=lease_fence+1 WHERE environment_id=$1',[environment]);
    let providerCalls=0;const provider={verifyStore:async()=>{providerCalls++;},head:async()=>{providerCalls++;},delete:async()=>{providerCalls++;}};
    await assert.rejects(resumeRuntimeObjectRetirement({...options,provider}),{code:'studio_runtime_retirement_plan_changed'});assert.equal(providerCalls,0);
    continue;
   }
   const write=async connection=>{
    if(operation==='recovery'){
     await connection.query('UPDATE croupier_studio.gpu_sessions SET holder_id=$2,lease_fence=lease_fence+1 WHERE environment_id=$1',[environment,'recovered-holder']);
     await connection.query('UPDATE croupier_studio.speech_execution_leases SET holder_id=$2,fence=fence+1 WHERE environment_id=$1',[environment,'recovered-holder']);
    }else await insert(connection.query.bind(connection),'gpu_sessions',f.session);
   };
   async function waiting(pid){
    const deadline=Date.now()+2000;
    while(Date.now()<deadline){if((await pool.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND pid=$1) AS waiting",[pid])).rows[0].waiting)return;await new Promise(resolve=>setTimeout(resolve,10));}
    assert.fail(operation+'/'+first+' must actually wait on the other PostgreSQL session');
   }
   client=await pool.connect();await client.query('BEGIN');
   if(operation==='admission')await lockLayerAssetScope((sql,args)=>client.query(sql,args),{environment,workspaceId:f.bound.workspace_id});
   const lock=()=>client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['croupier:speech:'+environment]);
   let pending;
   if(first==='speech'){
    await lock();await write(client);
    let entered;const reached=new Promise(resolve=>{entered=resolve;});
    const observedPool={async connect(){const c=await pool.connect();return {release:()=>c.release(),async query(sql,args){if(sql.includes('runtime-retirement:speech-lock')&&args[0]==='croupier:speech:'+environment)entered((await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);return c.query(sql,args);}};}};
    pending=assert.rejects(markRuntimeObjectsPending({...options,pool:observedPool}),operation==='admission'?{code:'studio_runtime_retirement_speech_provenance_incomplete'}:{code:'studio_runtime_retirement_plan_changed'});
    observed.push(pending);const pid=await Promise.race([reached,pending.then(()=>assert.fail('pending did not acquire speech fence'))]);await waiting(pid);
    await client.query('COMMIT');await pending;
    assert.equal((await pool.query('SELECT value FROM croupier_studio.runtime_media_catalogs WHERE environment_id=$1',[environment])).rows[0].value.runtimeObjectRetirements,undefined);
   }else{
    let entered;const reached=new Promise(resolve=>{entered=resolve;}),hold=new Promise(resolve=>{releasePending=resolve;});
    const heldPool={async connect(){const c=await pool.connect();return {release:()=>c.release(),async query(sql,args){const result=await c.query(sql,args);if(sql.includes('runtime-retirement:speech-lock')&&args[0]==='croupier:speech:'+environment){entered();await hold;}return result;}};}};
    pending=markRuntimeObjectsPending({...options,pool:heldPool});observed.push(pending);await Promise.race([reached,pending.then(()=>assert.fail('pending must hold speech fence'))]);
    const pid=(await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid,contender=lock();observed.push(contender);await waiting(pid);
    releasePending();await pending;await contender;await write(client);await client.query('COMMIT');
    let providerCalls=0;
    const provider={verifyStore:async()=>{providerCalls++;return options.storeId;},head:async()=>{providerCalls++;return null;},delete:async()=>{providerCalls++;}};
    await assert.rejects(resumeRuntimeObjectRetirement({...options,provider}),operation==='admission'?{code:'studio_runtime_retirement_speech_provenance_incomplete'}:{code:'studio_runtime_retirement_plan_changed'});assert.equal(providerCalls,0);
   }
  }finally{
   releasePending?.();if(client){await client.query('ROLLBACK');client.release();}
   await Promise.allSettled(observed);
   for(const table of ['moving_speech_bindings','gpu_sessions','speech_requests','speech_execution_leases','media_records','document_history','documents','audit_events','runtime_media_catalogs'])await pool.query(`DELETE FROM croupier_studio.${table} WHERE environment_id=$1`,[environment]);
  }
 }
}
