import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {createStudioRepository} from '../../packages/studio-registry/server/document-repository.mjs';
import {lockLayerAssetScope,lockLayerAssetWriter} from '../../packages/studio-registry/server/layer-asset-lifecycle.mjs';
import {createEmptyProject,addDealer} from '../../packages/presentation/contracts/studio-model.mjs';
import {retiredObject,retiredCatalog} from './runtime-object-retirement.mjs';
import {runtimeCatalogJsonFixture} from './runtime-media-catalog.mjs';
import {prepareRuntimeMediaImport,planRuntimeMediaImport,applyRuntimeMediaImport} from '../../ops/neon-studio/runtime-media-import.mjs';

async function prepareCatalog(scope,entry){
 const value=runtimeCatalogJsonFixture({clip:entry.aliases[0]}),sourceRoot=await mkdtemp(join(tmpdir(),'croupier-fence-import-'));
 try{
  for(const [file,content]of [['media/layout.json',value.layout],['media/blob-index.json',value.blobIndex],
   ['media/catalog/presentation.json',value.presentation],['media/catalog/legacy.json',value.legacy]]){
   const target=join(sourceRoot,file);await mkdir(dirname(target),{recursive:true});await writeFile(target,JSON.stringify(content));
  }
  return await prepareRuntimeMediaImport({scope,sourceRoot});
 }finally{await rm(sourceRoot,{recursive:true,force:true});}
}

// Only the existing isolated localhost PostgreSQL runner calls this fixture.
// Direct synthetic catalog writes model a future server writer; no product API
// for pending/deleted is shipped. Real sessions prove advisory-lock contention.
export async function runRuntimeObjectFenceSqlChecks({pool}){
 const scope={environment:'qa_retire_'+randomUUID().slice(0,8),workspaceId:'writer'},owner={...scope,workspaceId:'fence-owner'};
 const entry=retiredObject(),catalog=retiredCatalog([entry]);
 let beforeWriter=null,afterWriter=null,writerPid;
 const writerPool={async connect(){const client=await pool.connect();writerPid=(await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  return {release:()=>client.release(),async query(sql,args){
  if(sql.includes('/* studio:layer-write-lock */')&&beforeWriter){const hook=beforeWriter;beforeWriter=null;hook();}
  const result=await client.query(sql,args);
  if(sql.includes('/* studio:layer-write-lock */')&&afterWriter){const hook=afterWriter;afterWriter=null;await hook();}
  return result;
 }};}};
 const repo=createStudioRepository({pool:writerPool,scope});
 await repo.initializeDocument('project',{value:addDealer(createEmptyProject(),'nora',entry.aliases[1]),actor:'qa'});
 const snapshot=await repo.exportSnapshot(),doc=await repo.readDocument('project');
 const record={id:entry.id,pathname:entry.object.pathname.replace('/runtime/bank/','/review/uploads/'),sha256:entry.object.sha256,size:32,contentType:'video/mp4',
  classification:{dealerId:'nora',eventId:'idle.ready',kind:'idle',role:'alternative',situation:'',label:'isolated fixture',notes:''}};
 const writes=[()=>repo.saveDocument('project',{value:doc.value,expectedRevision:doc.revision,actor:'qa'}),
  ()=>repo.importSnapshot(snapshot,{actor:'qa',expectedTargetEmpty:true}),()=>repo.registerMedia(record,{actor:'qa'})];
 const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
 async function waiting(pid){
  const deadline=Date.now()+2000;
  while(Date.now()<deadline){
   const result=await pool.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND ($1::integer IS NULL OR pid=$1)) AS waiting",[pid??null]);
   if(result.rows[0].waiting)return;await new Promise(done=>setTimeout(done,10));
  }
  assert.fail('cross-scope writer must wait for the shared runtime fence');
 }
 async function fence(client){
  await lockLayerAssetScope((sql,args)=>client.query(sql,args),owner);
  await lockLayerAssetWriter((sql,args)=>client.query(sql,args),owner);
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['croupier:managed-media:'+entry.object.pathname]);
 }
 // Pending commits first: ID-only registration, decoded snapshot replay and
 // document restoration all see it after waiting, despite their other scope.
 for(const write of writes){
  const client=await pool.connect();let contender;
  try{
   await client.query('BEGIN');await fence(client);
   await client.query('INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,$2,$3,$4::jsonb)',
    [owner.environment,owner.workspaceId,catalog.revision,JSON.stringify(catalog.value)]);
   contender=assert.rejects(write(),{code:'studio_runtime_object_retired'});
   await waiting();await client.query('COMMIT');await contender;
  }finally{await client.query('ROLLBACK');client.release();await contender;}
  await pool.query('DELETE FROM croupier_studio.runtime_media_catalogs WHERE environment_id=$1 AND workspace_id=$2',[owner.environment,owner.workspaceId]);
 }
 // Writer commits first: a retirement planner can only inspect its committed
 // reference after acquiring the fence, so must refuse to mint a tombstone.
 // Restore runs last because it advances the snapshot's document revision.
 for(const write of [writes[2],writes[1],writes[0]]){
  const acquired=deferred(),started=deferred(),client=await pool.connect();
  afterWriter=async()=>{acquired.resolve();await started.promise;await waiting();};
  const writer=write();
  try{
   await acquired.promise;await client.query('BEGIN');started.resolve();await fence(client);await writer;
   const rows=(await client.query("SELECT value FROM croupier_studio.documents WHERE environment_id=$1 AND workspace_id=$2 AND kind='project'",[scope.environment,scope.workspaceId])).rows;
   assert.equal(JSON.stringify(rows[0].value).includes(entry.aliases[1]),true);
   const media=(await client.query('SELECT id FROM croupier_studio.media_records WHERE environment_id=$1 AND workspace_id=$2 AND id=$3',
    [scope.environment,scope.workspaceId,entry.id])).rows;
   assert.equal(media.length,1,'a later fence inventory sees the committed registration too');
   await client.query('ROLLBACK');
  }finally{await client.query('ROLLBACK');client.release();await writer;}
 }
 // Use the real importer, migration ledger/target checks and plan/CAS validators.
 // The alias lives in decoded source JSON, so these exercise catalog bindings
 // as well as the importer transaction's shared fence and unchanged early return.
 for(const unchanged of [false,true]){
  const importScope={...scope,workspaceId:unchanged?'catalog-replay':'catalog-insert'},prepared=await prepareCatalog(importScope,entry);
  const plan=()=>planRuntimeMediaImport({pool,prepared});
  const apply=expectedPlan=>applyRuntimeMediaImport({pool:writerPool,prepared,expectedPlan,confirm:true,actor:'qa'});
  const readState=async()=>({
   catalog:(await pool.query('SELECT revision,value FROM croupier_studio.runtime_media_catalogs WHERE environment_id=$1 AND workspace_id=$2',
    [importScope.environment,importScope.workspaceId])).rows,
   audit:(await pool.query('SELECT event_id,revision FROM croupier_studio.audit_events WHERE environment_id=$1 AND workspace_id=$2 ORDER BY event_id',
    [importScope.environment,importScope.workspaceId])).rows
  });
  const initial=await plan();assert.equal(initial.operation,'insert');
  if(unchanged)assert.equal((await apply(initial)).changed,true);
  const reviewed=await plan();assert.equal(reviewed.operation,unchanged?'unchanged':'insert');
  const before=await readState(),attempted=deferred(),client=await pool.connect();let contender;
  try{
   await client.query('BEGIN');await fence(client);
   await client.query('INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,$2,$3,$4::jsonb)',
    [owner.environment,owner.workspaceId,catalog.revision,JSON.stringify(catalog.value)]);
   beforeWriter=()=>attempted.resolve();
   contender=assert.rejects(apply(reviewed),{code:'studio_runtime_object_retired'});
   await Promise.race([attempted.promise,contender.then(()=>assert.fail('import must reach the writer lock before rejecting'))]);
   await waiting(writerPid);await client.query('COMMIT');await contender;
   assert.deepEqual(await readState(),before,'pending-first import changes neither catalog nor audit, even for unchanged replay');
  }finally{
   await client.query('ROLLBACK');client.release();await contender;
   await pool.query('DELETE FROM croupier_studio.runtime_media_catalogs WHERE environment_id=$1 AND workspace_id=$2',[owner.environment,owner.workspaceId]);
  }
  const acquired=deferred(),started=deferred(),fenceClient=await pool.connect();
  const fencePid=(await fenceClient.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  afterWriter=async()=>{acquired.resolve();await started.promise;await waiting(fencePid);};
  const writer=apply(reviewed);
  try{
   await Promise.race([acquired.promise,writer.then(()=>assert.fail('import must acquire the writer lock before finishing'))]);
   await fenceClient.query('BEGIN');started.resolve();await fence(fenceClient);
   const result=await writer;assert.equal(result.changed,!unchanged);
   const saved=(await fenceClient.query('SELECT revision,value FROM croupier_studio.runtime_media_catalogs WHERE environment_id=$1 AND workspace_id=$2',
    [importScope.environment,importScope.workspaceId])).rows;
   assert.deepEqual(saved,[{revision:prepared.revision,value:prepared.value}],
    'writer-first fence inventory sees the committed imported binding and must not retire it');
   await fenceClient.query('ROLLBACK');
  }finally{started.resolve();await fenceClient.query('ROLLBACK');fenceClient.release();await writer;}
  const committed=await readState(),replay=await plan();assert.equal(replay.operation,'unchanged');
  assert.equal((await apply(replay)).changed,false);assert.deepEqual(await readState(),committed,'successful replay writes no audit');
  await assert.rejects(apply(initial),{code:'studio_runtime_import_plan_changed'});
  assert.deepEqual(await readState(),committed,'stale reviewed insert cannot replace the committed catalog');
 }
 return {crossScope:true,writerFirst:true,pendingFirst:true,replay:true,catalogImport:true,catalogUnchanged:true};
}
