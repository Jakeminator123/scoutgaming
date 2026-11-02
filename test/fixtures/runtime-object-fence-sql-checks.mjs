import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createStudioRepository} from '../../packages/studio-registry/server/document-repository.mjs';
import {lockLayerAssetScope,lockLayerAssetWriter} from '../../packages/studio-registry/server/layer-asset-lifecycle.mjs';
import {createEmptyProject,addDealer} from '../../packages/presentation/contracts/studio-model.mjs';
import {retiredObject,retiredCatalog} from './runtime-object-retirement.mjs';

// Only the existing isolated localhost PostgreSQL runner calls this fixture.
// Direct synthetic catalog writes model a future server writer; no product API
// for pending/deleted is shipped. Real sessions prove advisory-lock contention.
export async function runRuntimeObjectFenceSqlChecks({pool}){
 const scope={environment:'qa_retire_'+randomUUID().slice(0,8),workspaceId:'writer'},owner={...scope,workspaceId:'fence-owner'};
 const entry=retiredObject(),catalog=retiredCatalog([entry]);
 let afterWriter=null;
 const writerPool={async connect(){const client=await pool.connect();return {release:()=>client.release(),async query(sql,args){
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
 async function waiting(){
  const deadline=Date.now()+2000;
  while(Date.now()<deadline){
   const result=await pool.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())) AS waiting");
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
 return {crossScope:true,writerFirst:true,pendingFirst:true,replay:true};
}
