import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createStudioRepository} from '../../packages/studio-registry/server/document-repository.mjs';
import {addDealer,createEmptyProject} from '../../packages/presentation/contracts/studio-model.mjs';

// Supplied isolated SQL pool only. PGlite can verify setup, while the existing
// localhost PostgreSQL runner proves the two-session lock contention.
export async function runLayerAssetLockOrderChecks({pool,concurrency=true}){
 const tag=randomUUID().slice(0,8),scopeA={environment:`qa_layer_${tag}`,workspaceId:'deleting'},scopeB={...scopeA,workspaceId:'registering'};
 let afterRegistrationFence=null;
 const registrationPool={async connect(){
  const client=await pool.connect();return {release:()=>client.release(),async query(sql,values){
   const result=await client.query(sql,values);
   if(sql.includes('/* studio:layer-write-lock */')&&afterRegistrationFence){const hook=afterRegistrationFence;afterRegistrationFence=null;await hook();}
   return result;
  }};
 }};
 const a=createStudioRepository({pool,scope:scopeA}),b=createStudioRepository({pool:registrationPool,scope:scopeB});
 const id=randomUUID(),sha256='6'.repeat(64),record={id,sha256,size:32,contentType:'video/mp4',
  pathname:`croupier/media/dealers/nora/review/uploads/${id}/${sha256}.mp4`,
  classification:{dealerId:'nora',eventId:'idle.ready',kind:'idle',role:'alternative',situation:'',label:'Isolated lock fixture',notes:''}};
 for(const repo of [a,b])await repo.initializeDocument('project',{value:addDealer(createEmptyProject(),'nora','Nora'),actor:'qa'});
 await a.registerMedia(record,{actor:'qa'});
 assert.equal((await a.getMedia(id)).sha256,sha256);assert.equal(await b.getMedia(id),null);
 if(!concurrency)return {setup:true,concurrency:false};
 const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
 async function waiting(){
  const deadline=Date.now()+2000;
  while(Date.now()<deadline){
   const row=(await pool.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())) AS waiting")).rows[0];
   if(row.waiting)return;await new Promise(done=>setTimeout(done,10));
  }
  assert.fail('second SQL session must wait on the shared writer/object fence');
 }
 const save=async()=>{const doc=await a.readDocument('project');return a.saveDealerLifecycle(doc.value,{expectedRevision:doc.revision,actor:'qa'});};
 const register=()=>assert.rejects(b.registerMedia(record,{actor:'qa'}),{code:'studio_media_owned_elsewhere'});
 {
  const acquired=deferred(),started=deferred();
  const holder=a.withMediaObjectLock(id,async()=>{acquired.resolve();await started.promise;await waiting();await save();});
  const contender=(async()=>{await acquired.promise;started.resolve();await register();})();
  await Promise.all([holder,contender]);
 }
 {
  const acquired=deferred(),started=deferred();
  afterRegistrationFence=async()=>{acquired.resolve();await started.promise;await waiting();};
  const holder=register();
  const contender=(async()=>{await acquired.promise;started.resolve();await a.withMediaObjectLock(id,save);})();
  await Promise.all([holder,contender]);
 }
 assert.equal((await a.getMedia(id)).sha256,sha256);assert.equal(await b.getMedia(id),null);
 return {setup:true,concurrency:true};
}
