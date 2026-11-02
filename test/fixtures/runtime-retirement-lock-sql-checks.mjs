import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {runtimeRetirementInput} from './runtime-retirement-runner.mjs';
import {planRuntimeObjectRetirement,markRuntimeObjectsPending,resumeRuntimeObjectRetirement} from '../../ops/neon-studio/runtime-object-retirement.mjs';
import {createEmptyRuntimeMediaCatalog,runtimeCatalogRevision} from '../../packages/studio-registry/server/runtime-catalog.mjs';
import {createStudioRepository} from '../../packages/studio-registry/server/document-repository.mjs';
import {createEmptyProject,addDealer} from '../../packages/presentation/contracts/studio-model.mjs';
import {runtimeRetirementSnapshot} from '../../ops/neon-studio/runtime-object-retirement-snapshot.mjs';
import {planStudioMigrations} from '../../ops/neon-studio/migrations.mjs';

// SQL value/version semantics also run on PGlite; contention remains below.
export async function runRuntimeRetirementSnapshotSqlChecks({pool}){
 const schema=await planStudioMigrations({pool}),client=await pool.connect(),environment='qa_snapshot_'+randomUUID().slice(0,8);
 const snapshot=()=>runtimeRetirementSnapshot(client,schema),project=createEmptyProject();
 try{
  await client.query('BEGIN');const before=await snapshot();
  const insert=()=>client.query("INSERT INTO croupier_studio.documents(environment_id,workspace_id,kind,revision,value) VALUES($1,'foreign','project',$2,$3::jsonb)",[environment,project.revision,JSON.stringify(project)]);
  await insert();const inserted=await snapshot();assert.notEqual(inserted,before);
  for(let i=0;i<2;i++){
   const previous=await snapshot();
   await client.query("UPDATE croupier_studio.documents SET value=value||jsonb_build_object('iteration',$2::integer) WHERE environment_id=$1",[environment,i]);
   assert.notEqual(await snapshot(),previous,'multiple updates in the SAME transaction still change ctid');
  }
  await client.query('DELETE FROM croupier_studio.documents WHERE environment_id=$1',[environment]);assert.equal(await snapshot(),before);
  await insert();assert.notEqual(await snapshot(),inserted,'delete/reinsert cannot restore an old tuple proof');
  await client.query('ROLLBACK');await client.query('BEGIN');assert.equal(await snapshot(),before,'rollback restores the prior proof');
  await client.query('ALTER TABLE croupier_studio.operator_material_policies RENAME TO qa_retirement_policy');
  assert.notEqual(await snapshot(),before,'optional-schema disappearance invalidates inspection even with unchanged ledger');
  await client.query('ROLLBACK');await client.query('BEGIN');
  await client.query('INSERT INTO croupier_game.shared_table_rooms(room_id,body) VALUES($1,$2)',[environment,JSON.stringify({configVersion:'one',round:1})]);
  const room=await snapshot();
  await client.query('UPDATE croupier_game.shared_table_rooms SET body=$2 WHERE room_id=$1',[environment,JSON.stringify({configVersion:'one',round:2})]);
  assert.equal(await snapshot(),room,'ordinary hand state is not a consumer input');
  await client.query('UPDATE croupier_game.shared_table_rooms SET body=$2 WHERE room_id=$1',[environment,JSON.stringify({configVersion:'two',round:2})]);
  assert.notEqual(await snapshot(),room,'the locked config pointer IS a consumer input');
 }finally{await client.query('ROLLBACK');client.release();}
}

async function observe(pool,query){
 return {async connect(){const c=await pool.connect();return {
  on:c.on.bind(c),removeListener:c.removeListener.bind(c),release:discard=>c.release(discard),
  query:(sql,args)=>query(c,sql,args),
 };}};
}
async function waitFor(pool,sql,pid){
 const deadline=Date.now()+2000;
 while(Date.now()<deadline){if((await pool.query(sql,[pid])).rows[0].ok)return;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.fail('owned PostgreSQL session did not reach its expected lock/expiry state');
}
const waiting="SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND pid=$1) AS ok";

// Only called inside runRuntimeRetirementSqlChecks on verified localhost studio_qa.
// Gates keep the expensive phase open until another real PostgreSQL connection
// has completed. No timing benchmark or fake advisory-lock implementation.
export async function runRuntimeRetirementLockSqlChecks({pool}){
 for(const scenario of ['unrelated-runtime','late-consumer','retirement-first','audit-rollback','inspection-expiry']){
  const scope={environment:'qa_lock_'+randomUUID().slice(0,8),workspaceId:'owner'},writerScope={...scope,workspaceId:'writer'};
  const original=runtimeRetirementInput(),input=JSON.parse(JSON.stringify(original).replaceAll(original.preimage.value.blobIndex.files[0].id,randomUUID()));
  input.preimage.revision=runtimeCatalogRevision(input.preimage.value);
  const empty=createEmptyRuntimeMediaCatalog(),owner=createStudioRepository({pool,scope}),writer=createStudioRepository({pool,scope:writerScope});
  const options={...input,scope,pool,actor:'qa',confirm:true,
   assertCutover:async({plan})=>({planHash:plan.planHash,storeId:plan.storeId,target:plan.target,receiptHash:'f'.repeat(64)})};
  const reached=Promise.withResolvers(),hold=Promise.withResolvers();let run,writing;
  try{
   await pool.query('INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,$2,$3,$4::jsonb)',[scope.environment,scope.workspaceId,runtimeCatalogRevision(empty),JSON.stringify(empty)]);
   await writer.initializeDocument('project',{value:createEmptyProject(),actor:'qa'});
   options.expectedPlan=(await planRuntimeObjectRetirement(options)).plan;
   const saved=await writer.readDocument('project'),consumer=addDealer(createEmptyProject(),'nora',input.preimage.value.blobIndex.files[0].id);
   const save=repo=>repo.saveDocument('project',{value:consumer,expectedRevision:saved.revision,actor:'qa'});
   const catalog=async()=>(await pool.query('SELECT value FROM croupier_studio.runtime_media_catalogs WHERE environment_id=$1 AND workspace_id=$2',[scope.environment,scope.workspaceId])).rows[0].value;
   const audits=async()=>(await pool.query('SELECT count(*)::int AS n FROM croupier_studio.audit_events WHERE environment_id=$1 AND subject=$2',[scope.environment,'runtime-object-retirement'])).rows[0].n;
   let readOnly=false,paused=false,scans=0;
   const observed=await observe(pool,async(c,sql,args)=>{
    if(sql.startsWith('BEGIN'))readOnly=sql.includes('READ ONLY');
    if(sql.includes('runtime-retirement:catalogs ')){assert.equal(readOnly,true);scans++;}
    if(scenario==='audit-rollback'&&sql.includes('runtime-retirement:audit'))throw Error('injected audit rollback');
    const result=await c.query(sql,args);
    const boundary=scenario==='retirement-first'?!readOnly&&sql.includes('runtime-retirement:consumer-versions'):
     readOnly&&sql.includes('runtime-retirement:catalogs ');
    if(!paused&&boundary){
     paused=true;const pid=(await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
     if(scenario==='inspection-expiry')await c.query("SET LOCAL idle_in_transaction_session_timeout='100ms'");
     reached.resolve(pid);await hold.promise;
    }
    return result;
   });
   const expected=scenario==='late-consumer'?{code:'studio_runtime_retirement_active_consumer'}:
    scenario==='inspection-expiry'?error=>['studio_storage_unavailable','studio_runtime_retirement_operation_connection_lost'].includes(error.code):undefined;
   run=markRuntimeObjectsPending({...options,pool:observed});
   const observedRun=expected||['audit-rollback','inspection-expiry'].includes(scenario)?assert.rejects(run,expected):run;
   // Register the rejection immediately, including for idle session expiry.
   run=observedRun;
   const pid=await Promise.race([reached.promise,run.then(()=>assert.fail('inspection gate was not reached'))]);
   if(scenario==='unrelated-runtime'){
    // This transaction takes the EXACT same scope lock as runtime current().
    // The read cannot finish if retirement still holds it during the full scan.
    await owner.transaction(async repo=>assert.equal(await repo.readDocument('project'),null));
   }else if(scenario==='late-consumer'){
    await save(writer); // commits after the retirement REPEATABLE READ snapshot
   }else if(scenario==='retirement-first'){
    const writerReached=Promise.withResolvers();
    const writerPool=await observe(pool,async(c,sql,args)=>{
     if(sql.includes('studio:layer-write-lock'))writerReached.resolve((await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
     return c.query(sql,args);
    });
    writing=assert.rejects(save(createStudioRepository({pool:writerPool,scope:writerScope})),{code:'studio_runtime_object_retired'});
    const writerPid=await Promise.race([writerReached.promise,writing.then(()=>assert.fail('writer did not reach the fence'))]);
    await waitFor(pool,waiting,writerPid);
   }else if(scenario==='inspection-expiry'){
    await waitFor(pool,'SELECT NOT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid=$1) AS ok',pid);
   }
   hold.resolve();await run;await writing;
   assert.equal((await pool.query(`SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory' AND database=(SELECT oid FROM pg_database WHERE datname=current_database())
    AND classid=((hashtextextended($1,0)>>32)&4294967295)::oid AND objid=(hashtextextended($1,0)&4294967295)::oid AND objsubid=1`,
   ['croupier:runtime-retirement-operation:'+input.objects[0].pathname])).rows[0].n,0,'success, rollback and expiry release operations locks');
   if(['late-consumer','audit-rollback','inspection-expiry'].includes(scenario)){
    assert.equal((await catalog()).runtimeObjectRetirements,undefined);assert.equal(await audits(),0);
    if(scenario!=='late-consumer')await save(writer); // failed/expired transaction left no fence
    else assert.equal(scans,2,'late commit must be seen by a fresh unlocked inspection');
   }else{
    assert.equal((await catalog()).runtimeObjectRetirements[0].state,'pending');assert.equal(await audits(),1);
    await assert.rejects(save(writer),{code:'studio_runtime_object_retired'});
    let present=true;
    await resumeRuntimeObjectRetirement({...options,provider:{verifyStore:async()=>input.storeId,head:async()=>present?input.objects[0]:null,delete:async()=>{present=false;}}});
    assert.equal((await catalog()).runtimeObjectRetirements[0].state,'deleted');
   }
  }finally{
   hold.resolve();await Promise.allSettled([run,writing]);
   for(const table of ['audit_events','document_history','documents','runtime_media_catalogs'])await pool.query(`DELETE FROM croupier_studio.${table} WHERE environment_id=$1`,[scope.environment]);
  }
 }
}
