import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {runtimeRetirementInput} from './runtime-retirement-runner.mjs';
import {inspectRuntimeObjectConsumers,planRuntimeObjectRetirement,markRuntimeObjectsPending,resumeRuntimeObjectRetirement} from '../../ops/neon-studio/runtime-object-retirement.mjs';
import {createEmptyRuntimeMediaCatalog,runtimeCatalogRevision} from '../../packages/studio-registry/server/runtime-catalog.mjs';
import {createStudioRepository} from '../../packages/studio-registry/server/document-repository.mjs';
import {createEmptyProject,addDealer} from '../../packages/presentation/contracts/studio-model.mjs';
import {lockLayerAssetScope,lockLayerAssetWriter} from '../../packages/studio-registry/server/layer-asset-lifecycle.mjs';
import {runRuntimeSpeechProvenanceSqlChecks} from './runtime-speech-provenance-sql-checks.mjs';
import {StudioStorageError} from '../../packages/studio-registry/server/storage-contract.mjs';
import {runRuntimeRetirementLockSqlChecks,runRuntimeRetirementSnapshotSqlChecks} from './runtime-retirement-lock-sql-checks.mjs';

async function checkOperationLockBatch({pool,options}){
 const batch={...options,...runtimeRetirementInput({twoObjects:true}),scope:options.scope};
 batch.objects.reverse();batch.expectedPlan=(await planRuntimeObjectRetirement(batch)).plan;
 const keys=batch.objects.map(object=>'croupier:runtime-retirement-operation:'+object.pathname).sort();
 for(const timeout of [false,true]){
  const blocker=await pool.connect(),entered=Promise.withResolvers(),releases=[],stop=new StudioStorageError('qa_cutover_stop');
  let rejected,cutovers=0;
  const observedPool={async connect(){const connection=await pool.connect();let operation=false;
   return {on:connection.on.bind(connection),removeListener:connection.removeListener.bind(connection),
    release(discard){if(operation)releases.push(discard);return connection.release(discard);},async query(sql,args){
     if(sql.includes('runtime-retirement:operation-lock ')){operation=true;entered.resolve((await connection.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);}
     return connection.query(sql,args);
    }};
  }};
  try{
   await blocker.query('BEGIN');await blocker.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[keys[1]]);
   rejected=assert.rejects(markRuntimeObjectsPending({...batch,pool:observedPool,assertCutover:async()=>{
    cutovers++;await blocker.query('BEGIN');
    for(const key of keys)assert.equal((await blocker.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked',[key])).rows[0].locked,false);
    await blocker.query('ROLLBACK');throw stop;
   }}),timeout?{code:'studio_busy'}:failure=>failure===stop);
   const pid=await Promise.race([entered.promise,rejected.then(()=>assert.fail('must start the operation lock batch'))]);
   const deadline=Date.now()+2000;let waiting=false;
   while(Date.now()<deadline){
    waiting=(await pool.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND pid=$1) AS waiting",[pid])).rows[0].waiting;
    if(waiting)break;await new Promise(resolve=>setTimeout(resolve,10));
   }
   assert.equal(waiting,true,'second operation lock must block');
   assert.equal((await blocker.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked',[keys[0]])).rows[0].locked,false,'first sorted lock is already held');
   if(!timeout)await blocker.query('ROLLBACK');
   await rejected;assert.equal(cutovers,timeout?0:1);assert.deepEqual(releases,[timeout]);
   await blocker.query('ROLLBACK');await blocker.query('BEGIN');
   // Destroying a pooled client closes its backend asynchronously.
   const releasedBy=Date.now()+2000;let available=false;
   while(Date.now()<releasedBy){
    available=(await blocker.query('SELECT pg_try_advisory_xact_lock(hashtextextended(key,0)) AS locked FROM unnest($1::text[]) AS keys(key)',[keys])).rows.every(row=>row.locked);
    if(available)break;await new Promise(resolve=>setTimeout(resolve,10));
   }
   assert.equal(available,true,'success and partial acquisition failure must release every operation lock');
  }finally{await blocker.query('ROLLBACK');await rejected?.catch(()=>{});blocker.release();}
 }
}

// Called only by the existing verified localhost studio_qa PostgreSQL fixture.
// The standalone Studio fixture has no game schema; supply its empty config
// relation for this consumer query, then drop only what this invocation created.
export async function runRuntimeRetirementSqlChecks({pool}){
 const input=runtimeRetirementInput(),scope={environment:'qa_retire_'+randomUUID().slice(0,8),workspaceId:'owner'},writerScope={...scope,workspaceId:'writer'};
 const empty=createEmptyRuntimeMediaCatalog(),revision=runtimeCatalogRevision(empty),existing=(await pool.query("SELECT to_regnamespace('croupier_game') IS NOT NULL AS schema")).rows[0];
 let createdSchema=false,client;const createdTables=[];
 const options={...input,scope,pool,actor:'qa',confirm:true,
  assertCutover:async({plan})=>({planHash:plan.planHash,storeId:plan.storeId,target:plan.target,receiptHash:'f'.repeat(64)})};
 try{
  if(!existing.schema){await pool.query('CREATE SCHEMA croupier_game');createdSchema=true;}
  for(const [name,columns]of [['shared_table_configs','room_id text,version text,body text'],['shared_table_config_heads','room_id text,version text'],['shared_table_rooms','room_id text,body text']]){
   if(!(await pool.query('SELECT to_regclass($1) IS NOT NULL AS present',['croupier_game.'+name])).rows[0].present){await pool.query(`CREATE TABLE croupier_game.${name}(${columns})`);createdTables.push(name);}
  }
  await pool.query('INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,$2,$3,$4::jsonb)',[scope.environment,scope.workspaceId,revision,JSON.stringify(empty)]);
  const repo=createStudioRepository({pool,scope:writerScope});
  await repo.initializeDocument('project',{value:createEmptyProject(),actor:'qa'});
  await checkOperationLockBatch({pool,options});
  // Exercise PostgreSQL's actual to_regclass/ledger values. These schema probes
  // are rolled back on this verified isolated fixture; no migration is applied.
  for(let mask=0;mask<16;mask++){
   const probe=await pool.connect();
   try{
    await probe.query('BEGIN');
    if(!(mask&1))await probe.query("DELETE FROM croupier_studio.storage_migrations WHERE version='021'");
    for(const [index,table]of ['operator_materials','operator_material_policies','operator_ai_attempts'].entries()){
     if(!(mask&(1<<(index+1))))await probe.query(`ALTER TABLE croupier_studio.${table} RENAME TO qa_retirement_${table}`);
    }
    if(mask===0||mask===15)assert.equal((await inspectRuntimeObjectConsumers(probe,[])).counts.materials,0);
    else await assert.rejects(inspectRuntimeObjectConsumers(probe,[]),{code:'studio_runtime_retirement_coverage_incomplete'});
   }finally{await probe.query('ROLLBACK');probe.release();}
  }
  options.expectedPlan=(await planRuntimeObjectRetirement(options)).plan;
  // Writer first: hold the real global lock, commit a new cross-scope consumer,
  // then pending must observe it after waiting (not its earlier planning proof).
  client=await pool.connect();await client.query('BEGIN');
  await lockLayerAssetScope((sql,args)=>client.query(sql,args),writerScope);
  await lockLayerAssetWriter((sql,args)=>client.query(sql,args),writerScope);
  const value=addDealer(createEmptyProject(),'nora',input.preimage.value.blobIndex.files[0].id);
  await client.query("UPDATE croupier_studio.documents SET value=$3::jsonb,revision=$4 WHERE environment_id=$1 AND workspace_id=$2 AND kind='project'",[scope.environment,writerScope.workspaceId,JSON.stringify(value),value.revision]);
  let started;const entered=new Promise(resolve=>{started=resolve;});
  const observedPool={async connect(){const connection=await pool.connect();return {on:connection.on.bind(connection),removeListener:connection.removeListener.bind(connection),release:discard=>connection.release(discard),async query(sql,args){if(sql.includes('studio:layer-write-lock'))started((await connection.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);return connection.query(sql,args);}};}};
  const contender=assert.rejects(markRuntimeObjectsPending({...options,pool:observedPool}),{code:'studio_runtime_retirement_active_consumer'});
  const pid=await Promise.race([entered,contender.then(()=>assert.fail('must reach the shared writer lock'))]);
  const deadline=Date.now()+2000;let waiting=false;
  while(Date.now()<deadline){
   waiting=(await pool.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND pid=$1) AS waiting",[pid])).rows[0].waiting;
   if(waiting)break;await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(waiting,true,'pending must wait for the other scope writer before its fresh consumer scan');
  await client.query('COMMIT');await contender;client.release();client=null;
  assert.equal((await pool.query('SELECT value FROM croupier_studio.runtime_media_catalogs WHERE environment_id=$1 AND workspace_id=$2',[scope.environment,scope.workspaceId])).rows[0].value.runtimeObjectRetirements,undefined);
  const cleared=createEmptyProject();
  await pool.query("UPDATE croupier_studio.documents SET value=$3::jsonb,revision=$4 WHERE environment_id=$1 AND workspace_id=$2 AND kind='project'",[scope.environment,writerScope.workspaceId,JSON.stringify(cleared),cleared.revision]);
  // Actual SQL CAS + audit, then the ordinary repository rejects a later writer.
  await markRuntimeObjectsPending(options);assert.equal((await markRuntimeObjectsPending(options)).changed,false);
  const current=await repo.readDocument('project');
  await assert.rejects(repo.saveDocument('project',{value,expectedRevision:current.revision,actor:'qa'}),{code:'studio_runtime_object_retired'});
  let present=true,deletes=0;
  const provider={verifyStore:async()=>input.storeId,head:async()=>present?input.objects[0]:null,delete:async()=>{present=false;deletes++;throw Error('crash after provider delete');}};
  await assert.rejects(resumeRuntimeObjectRetirement({...options,provider}));
  const pending=(await pool.query('SELECT value FROM croupier_studio.runtime_media_catalogs WHERE environment_id=$1 AND workspace_id=$2',[scope.environment,scope.workspaceId])).rows[0].value.runtimeObjectRetirements[0];assert.equal(pending.state,'pending');
  assert.equal((await resumeRuntimeObjectRetirement({...options,provider})).completed,1);assert.equal(deletes,1);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM croupier_studio.audit_events WHERE environment_id=$1 AND workspace_id=$2 AND subject='runtime-object-retirement'",[scope.environment,scope.workspaceId])).rows[0].n,2);
  await runRuntimeRetirementSnapshotSqlChecks({pool});await runRuntimeRetirementLockSqlChecks({pool});
  await runRuntimeSpeechProvenanceSqlChecks({pool});
 }finally{
  if(client){await client.query('ROLLBACK');client.release();}
  for(const table of ['audit_events','document_history','documents','runtime_media_catalogs'])await pool.query(`DELETE FROM croupier_studio.${table} WHERE environment_id=$1`,[scope.environment]);
  for(const name of createdTables.reverse())await pool.query(`DROP TABLE croupier_game.${name}`);
  if(createdSchema)await pool.query('DROP SCHEMA croupier_game');
 }
}
