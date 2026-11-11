import {StudioStorageError,validateMediaId,validateRevision,validateDocumentValue,canonicalStudioJson} from '../../../packages/studio-registry/server/document-contract.mjs';
import {assertLifecyclePackages} from './dealers/dealer-lifecycle.mjs';
import {readMediaBlobIndex} from './media-blob-index.mjs';
import {readRuntimeCatalog} from '../../../packages/studio-registry/server/runtime-catalog.mjs';
import {isCloudMediaConfigured,purgeManagedMedia} from './cloud-media-store.mjs';
import {PRESENTATION_RETIREMENT_MUTATION} from './presentation-runtime-readiness.mjs';
import {compositionLabel} from '../../../packages/navigation/control-flow.mjs';
import {deletionKeeps} from './deletion-contract.mjs';
import {dealerLobbyRemoval,withPendingLayerAssets} from './layer-asset-removal.mjs';
import {clearDealerProfile} from './dealers/dealer-remains.mjs';
const fail=(code,status=409)=>{throw new StudioStorageError(code,status);};
const denied=reason=>({allowed:false,reason});
const contains=(value,id,path)=>value===id||typeof value==='string'&&value.includes(path)||value&&typeof value==='object'&&Object.values(value).some(item=>contains(item,id,path));
function validateInput(body){
 if(!body||Object.keys(body).sort().join(',')!=='expectedRevision,id,sha256')fail('studio_invalid_request',400);
 validateMediaId(body.id);validateRevision(body.expectedRevision);
 if(typeof body.sha256!=='string'||!(/^[a-f0-9]{64}$/).test(body.sha256))fail('studio_invalid_request',400);
}
function withoutTrashMembership(value,id){
 const next=structuredClone(value);
 // This list is lifecycle bookkeeping, not a playable binding. Permanent
 // deletion explicitly relinquishes restoration of this one unused media record.
 if(next.dealerTrash)for(const entry of next.dealerTrash)entry.activeMediaIds=entry.activeMediaIds.filter(value=>value!==id);
 return next;
}
// The project once a dealer's catalogue entry is gone; Ta bort validates it before it archives the dealer.
export function withoutDealerTrash(value,dealerId){
 const next=structuredClone(value);
 next.dealerTrash=(next.dealerTrash??[]).filter(row=>row.dealer.id!==dealerId);
 for(const entry of next.dealerTrash)if(entry.compositions)entry.compositions=entry.compositions.filter(lane=>!lane.dealers.includes(dealerId));
 return next;
}
async function eligibility(repository,row,{indexVerified=false,now=Date.now,ignoreTrashDealer=null}={}){
 if(row.deletion?.state==='deleted')return denied('studio_media_already_deleted');
 if(row.classification.archived!==true)return denied('studio_media_archive_required');
 if(typeof repository.inspectMediaDeletion!=='function'||typeof repository.mediaRegisteredAt!=='function')return denied('studio_media_delete_coverage_incomplete');
 const dependencies=await repository.inspectMediaDeletion(row);
 if(!Array.isArray(dependencies?.documents)||!Array.isArray(dependencies.packages)||!Array.isArray(dependencies.aliases)
   ||!Array.isArray(dependencies.references)||dependencies.coverage?.complete!==true)return denied('studio_media_delete_coverage_incomplete');
 if(dependencies.aliases.length)return denied('studio_media_owned_elsewhere');
 if(dependencies.references.length)return denied('studio_media_in_use');
 for(const doc of dependencies.documents){
  let value;try{value=validateDocumentValue(doc.kind,doc.value,doc.revision,{allowLegacyRead:true});}catch{return denied('studio_media_delete_coverage_incomplete');}
  if(ignoreTrashDealer&&doc.environment_id===repository.scope.environment&&doc.workspace_id===repository.scope.workspaceId)continue;
  if(doc.kind==='project'&&doc.environment_id===repository.scope.environment&&doc.workspace_id===repository.scope.workspaceId){
    value=withoutTrashMembership(value,row.id);
    if(ignoreTrashDealer)value.dealerTrash=(value.dealerTrash??[]).filter(entry=>entry.dealer.id!==ignoreTrashDealer);
    else if(value.dealerTrash?.some(entry=>entry.deletion?.mediaIds.includes(row.id)))return denied('studio_dealer_delete_pending');
  }
  if(contains(value,row.id,row.pathname))return denied('studio_media_in_use');
 }
 try{assertLifecyclePackages(ignoreTrashDealer?dependencies.packages.filter(row=>row.environment_id!==repository.scope.environment||row.workspace_id!==repository.scope.workspaceId):dependencies.packages,{mediaIds:[row.id,row.pathname]});}
 catch(error){if(error.code==='studio_media_published')return denied(error.code);throw error;}
 // Only current references are owners. Historical drafts may remain readable,
 // but later activation must pass the current registry/binding/tombstone checks.
 if(!indexVerified)return denied('studio_media_delete_coverage_incomplete');
 // The upload grant is judged last, after every owner above: it only postpones the bytes and never
 // stands in for a reference. Upload tokens are path-bound, non-overwriting, valid for 15 minutes and
 // issued before registration, so the window counts from the registration audit, never from a later
 // change. A row without that audit predates the log; its grant expired long ago, so it has no window.
 const registered=await repository.mediaRegisteredAt(row.id);
 if(registered!==null&&registered!==undefined){
  const at=Date.parse(registered);if(!Number.isFinite(at))return denied('studio_media_delete_coverage_incomplete');
  const remaining=at+15*60*1000-now();
  if(remaining>0)return {...denied('studio_media_upload_grant_active'),retryAfterMs:remaining};
 }
 return {allowed:true};
}
// Ta bort a clip (Q7): one step. An active clip is judged as if it were already archived; the 15-minute upload
// grant only postpones its bytes (pending now, the drain purges later), every other owner keeps today's rule.
const archivedView=row=>row.classification.archived===true?row:{...row,classification:{...row.classification,archived:true}};
const BYTES_ONLY=new Set(['studio_media_upload_grant_active']);
// Where the clip is bound today, for the dialog: environments, lines, families and published versions.
async function clipUses(repository,row){
 const saved=await repository.readDocument('project'),project=saved?.value??{};
 const holds=value=>contains(value,row.id,row.pathname);
 const compositions=(project.lanes??[]).filter(holds).map(lane=>({id:lane.id,name:compositionLabel(lane.label)}));
 const lines=(project.lines??[]).filter(holds).map(line=>({id:line.id,name:line.id}));
 const families=(project.mediaPolicy??[]).filter(holds).map(family=>({id:family.familyId,name:family.familyId}));
 const versions=[],operators=[];
 let packages=[];try{packages=await repository.listLifecyclePackages();}catch{return {compositions,lines,families,operators,versions,coverage:'incomplete'};}
 for(const pack of Array.isArray(packages)?packages:[]){
  // The same decoding as the publication gate: a frozen presentation is compressed inside its branding.
  try{assertLifecyclePackages([pack],{mediaIds:[row.id,row.pathname]});continue;}
  catch(error){if(error?.code!=='studio_media_published')return {compositions,lines,families,operators,versions,coverage:'incomplete'};}
  versions.push({operatorId:pack.operator_id,packageRevision:pack.package_revision??null});
  if(!operators.some(item=>item.id===pack.operator_id))operators.push({id:pack.operator_id,name:pack.operator_id});
 }
 return {compositions,lines,families,operators,versions,coverage:'complete'};
}
async function clipPlan(repository,row,options){
 if(row.deletion?.state==='deleted')return {allowed:false,reason:'studio_media_already_deleted',requires:[{code:'studio_media_already_deleted',items:[]}],physicalBlockers:[],cleanupPending:false};
 const check=await eligibility(repository,archivedView(row),options);
 const reason=check.allowed?null:check.reason,bytesOnly=reason!==null&&BYTES_ONLY.has(reason);
 const requires=reason&&!bytesOnly?[{code:reason,items:[]}]:[];
 return {allowed:!requires.length,...(requires.length?{reason}:{}),requires,physicalBlockers:bytesOnly?[reason]:[],
  ...(check.retryAfterMs?{retryAfterMs:check.retryAfterMs}:{}),cleanupPending:bytesOnly};
}
export async function checkPermanentMediaDeletion(repository,body,options={}){
 validateInput(body);
 return repository.transaction(async()=>{
  const row=await repository.getMedia(body.id);
  if(!row)fail('studio_media_missing',404);
  if(row.revision!==body.expectedRevision||row.sha256!==body.sha256)fail('studio_conflict');
  const plan=await clipPlan(repository,row,options);
  return {...plan,kind:'clip',id:row.id,name:row.classification.label??row.id,state:row.deletion?.state??(row.classification.archived?'archived':'active'),
   affects:await clipUses(repository,row),keeps:deletionKeeps()};
 },{readOnly:true});
}
export function createStudioMediaDeletion({repository,mutationTransaction,env=process.env,options={},now=Date.now,
 readIndex,purge=purgeManagedMedia}={}){
 const mediaOptions={...options,env:Object.freeze({...env})};
 const indexReader=readIndex??(async()=>readMediaBlobIndex({...mediaOptions,runtimeCatalog:await readRuntimeCatalog(repository)}));
 async function verifiedIndex(){
  if(!isCloudMediaConfigured(mediaOptions.env))fail('studio_media_delete_coverage_incomplete',503);
  let index;try{index=await indexReader(mediaOptions);}catch{fail('studio_media_delete_coverage_incomplete',503);}
  if(!(index instanceof Map))fail('studio_media_delete_coverage_incomplete',503);
  for(const row of index.values())if(/^croupier\/media\/dealers\/[^/]+\/review\/uploads\//.test(row.storage?.pathname??''))fail('studio_media_delete_coverage_incomplete',503);
  return true;
 }
 // layerDeletions: the dealer's own Ta bort also gives its lobby media pending (layer-asset-deletion.mjs negotiates the same).
 async function deletionDescriptor({layerDeletions=false}={}){
  const saved=await repository.readDocument('project');if(!saved)fail('studio_document_missing',503);
  return [PRESENTATION_RETIREMENT_MUTATION,{kind:'project',value:{...saved.value,dealerTrash:saved.value.dealerTrash??[],
   ...(layerDeletions?{layerAssetTrash:saved.value.layerAssetTrash??[],layerAssetDeletions:saved.value.layerAssetDeletions??[]}:{})}}];
 }
 async function dealerPlan(body,indexVerified){
  if(!body||Object.keys(body).sort().join(',')!=='dealerId,expectedRevision'||typeof body.dealerId!=='string')fail('studio_invalid_request',400);
  validateRevision(body.expectedRevision);
  const saved=await repository.readDocument('project');
  if(!saved||saved.revision!==body.expectedRevision)fail('studio_conflict');
  const entry=saved.value.dealerTrash?.find(row=>row.dealer.id===body.dealerId);
  if(!entry)fail('studio_dealer_missing');
  const rows=(await repository.listMedia({limit:5000})).filter(row=>row.classification.dealerId===body.dealerId).sort((a,b)=>a.pathname.localeCompare(b.pathname));
  const count=rows.filter(row=>row.deletion?.state!=='deleted').length;
  const result=reason=>({saved,entry,rows,result:{...reason,count}});
  if(entry.deletion && (entry.deletion.mediaIds.some(id=>!rows.some(row=>row.id===id)) || rows.some(row=>row.deletion?.state!=='deleted'&&!entry.deletion.mediaIds.includes(row.id))))return result(denied('studio_media_delete_coverage_incomplete'));
  // Another archived composition can still require this dealer. Validate the
  // exact final project with lifecycle semantics before committing any pending marker.
  try{validateDocumentValue('project',withoutDealerTrash(saved.value,body.dealerId),saved.revision,{allowLegacyRead:true});}
  catch(error){if(error?.code!=='studio_invalid_document')throw error;return result(denied('studio_dealer_in_use'));}
  return result({allowed:true,cleanupPending:count>0});
 }
 async function finishOne(row,stillAuthorized){
  await stillAuthorized();await purge(row,mediaOptions);
  return mutationTransaction(()=>repository.withMediaObjectLock(row.id,async current=>{
    const actor=await stillAuthorized();
    if(current.sha256!==row.sha256||current.pathname!==row.pathname)fail('studio_conflict');
    if(current.deletion?.state==='deleted')return current;
    if(current.deletion?.state!=='pending')fail('studio_conflict');
    return repository.setMediaDeletion(current.id,{sha256:current.sha256,expectedRevision:current.revision,actor,
      deletion:{...current.deletion,state:'deleted',completedAt:new Date(Math.max(now(),Date.parse(current.deletion.requestedAt))).toISOString()}});
  }),{presentationMutation:await deletionDescriptor()});
 }
 const api={
  async checkDealer(body){return repository.transaction(async()=>(await dealerPlan(body,false)).result,{readOnly:true});},
  /**
   * Sista steget av Ta bort på en dealer: katalogposten försvinner, varje klipp får pending, och det som är dealerns
   * följer med i samma transaktion (dealers/dealer-remains.mjs): lobbymedia får pending som annat material, och raden i
   * forge_dealers töms. `profileRevision` är profilens revision som kontrollen visade (dealer-deletion.mjs), null när
   * den inte såg någon; en ändring däremellan ger konflikt och inget skrivs.
   */
  async removeDealer(body,{stillAuthorized,profileRevision}={}){
   const verified=false;
   if(typeof mutationTransaction!=='function'||typeof stillAuthorized!=='function')fail('studio_mutation_transaction_required',503);
   await mutationTransaction(()=>repository.transaction(async()=>{
    const actor=await stillAuthorized();
    const owned=(await repository.listMedia({limit:5000})).filter(row=>row.classification.dealerId===body?.dealerId).sort((a,b)=>a.pathname.localeCompare(b.pathname));
    for(const row of owned)await repository.withMediaObjectLock(row.id,async()=>{});
    const plan=await dealerPlan(body,verified);if(!plan.result.allowed)fail(plan.result.reason);
    const lobby=dealerLobbyRemoval(plan.saved.value,body.dealerId);
    // The same object locks as Ta bort on a material: no writer can bind the lobby files while they get pending.
    if(lobby.length&&typeof repository.withLayerAssetLock==='function')await repository.withLayerAssetLock(lobby,async()=>{});
    const deletion=plan.entry.deletion??{state:'pending',requestedAt:new Date(now()).toISOString(),mediaIds:plan.rows.filter(row=>row.deletion?.state!=='deleted').map(row=>row.id)};
    // All candidate objects pass BEFORE the first tombstone or external delete.
    for(const row of plan.rows)if(!row.deletion)await repository.setMediaDeletion(row.id,{expectedRevision:row.revision,sha256:row.sha256,actor,deletion:{state:'pending',requestedAt:deletion.requestedAt}});
    const next=withoutDealerTrash(plan.saved.value,body.dealerId);
    if(lobby.length)await repository.saveLayerAssetDeletion(withPendingLayerAssets(next,lobby,new Date(now()).toISOString()),{expectedRevision:plan.saved.revision,actor});
    else await repository.saveDealerLifecycle(next,{expectedRevision:plan.saved.revision,actor});
    await clearDealerProfile(repository,body.dealerId,actor,profileRevision===undefined?{}:{expected:profileRevision});
    return deletion;
   }),{presentationMutation:await deletionDescriptor({layerDeletions:true})});
   return (await repository.readDocument('project')).value;
  },
  // Svarar med antalet klipp vars filer väntar före denna körning (Admin visar det; se layer-asset-deletion.mjs drain).
  // Admins skal kör detta när en sida öppnas: bara de väntande raderna läses (listPendingMediaDeletions), inte hela
  // medieregistret, och utan någon väntande görs inget mer.
  async drain({stillAuthorized}={}){
   const all=typeof repository.listPendingMediaDeletions==='function'?await repository.listPendingMediaDeletions()
    :(await repository.listMedia({limit:5000})).filter(row=>row.deletion?.state==='pending');
   const start=all.length?Math.floor(now()/60000)%all.length:0,pending=[...all.slice(start),...all.slice(0,start)].slice(0,2);
   const waiting={pending:all.length};
   if(!pending.length)return waiting;
   let indexVerified;try{indexVerified=await verifiedIndex();}catch{return waiting;}
   for(const row of pending){
    try{
     // The reference scan reads one snapshot and holds no write lock (Jakob 11 November 2026: the cleanup must not
     // fail a concurrent Ta bort). It reads every document, package and journal of every workspace and took seconds
     // per clip; inside a mutation transaction it held the product mutation lock and the scope, writer and object
     // locks the whole time, so a delete check, a Ta bort or a login waiting behind it ran out its lock timeout.
     // The pending tombstone committed earlier already fences every new binding, and no lock was ever held from this
     // scan to the purge; finishOne still rechecks the tombstone and identity under the object lock before `deleted`.
     // The material cleanup reads its references the same way (layer-asset-deletion.mjs, physicalCheck).
     const eligible=await repository.transaction(async()=>{
      await stillAuthorized();
      const current=await repository.getMedia(row.id);
      if(current?.deletion?.state!=='pending')return null;
      // Pending is already an authorized, irreversible visual withdrawal.
      // Reusing an empty dealer ID cannot make its old frozen clips owners again.
      const check=await eligibility(repository,current,{indexVerified,now,ignoreTrashDealer:current.classification.dealerId});
      return check.allowed?current:null;
     },{readOnly:true});
     if(eligible)await finishOne(eligible,stillAuthorized);
    }catch(error){if(error?.statusCode===403)throw error;}
   }
   return waiting;
  },
  async check(body){const indexVerified=await verifiedIndex();return checkPermanentMediaDeletion(repository,body,{indexVerified,now});},
  async remove(body,{stillAuthorized}={}){
   validateInput(body);const indexVerified=await verifiedIndex();
   if(typeof mutationTransaction!=='function'||typeof stillAuthorized!=='function'||typeof repository.withMediaObjectLock!=='function'||typeof repository.setMediaDeletion!=='function')fail('studio_mutation_transaction_required',503);
   const source=await repository.getMedia(body.id);if(!source)fail('studio_media_missing',404);
   let waitsForBytes=false;
   const pending=await mutationTransaction(()=>repository.withMediaObjectLock(body.id,async row=>{
    const actor=await stillAuthorized();
    if(row.revision!==body.expectedRevision||row.sha256!==body.sha256)fail('studio_conflict');
    if(row.deletion?.state==='deleted')return row;
    const result=await clipPlan(repository,row,{indexVerified,now});if(!result.allowed)fail(result.reason);
    waitsForBytes=result.cleanupPending;
    if(row.deletion?.state==='pending')return row;
    // An active clip is archived in the same transaction: the archive fences every later binding.
    let current=row;
    if(row.classification.archived!==true)current=await repository.classifyMedia(row.id,{sha256:row.sha256,expectedRevision:row.revision,
     metadata:{...row.classification,archived:true},actor});
    const saved=await repository.readDocument('project');if(!saved)fail('studio_document_missing',503);
    const next=withoutTrashMembership(saved.value,row.id);next.dealerTrash??=[];
    const marked=await repository.setMediaDeletion(row.id,{sha256:row.sha256,expectedRevision:current.revision,actor,deletion:{state:'pending',requestedAt:new Date(now()).toISOString()}});
    // Invalidates old prepared PUT/publication before the external delete. The
    // v5 field also makes old readers fail closed instead of ignoring tombstones.
    await repository.saveDealerLifecycle(next,{expectedRevision:saved.revision,actor});
    return marked;
   }),{presentationMutation:[...await deletionDescriptor(),{metadata:{...source.classification,archived:true}}]});
   if(pending.deletion.state==='deleted')return pending;
   // The upload grant is still open: the drain purges the bytes once it has expired.
   if(waitsForBytes)return {...pending,cleanupPending:true};
   await stillAuthorized();
   try{await purge(pending,mediaOptions);}catch{fail('studio_media_delete_failed',503);}
   return mutationTransaction(()=>repository.withMediaObjectLock(body.id,async row=>{
    const actor=await stillAuthorized();
    if(row.sha256!==pending.sha256||row.pathname!==pending.pathname)fail('studio_conflict');
    if(row.deletion?.state==='deleted')return row;
    if(row.revision!==pending.revision||canonicalStudioJson(row.deletion)!==canonicalStudioJson(pending.deletion))fail('studio_conflict');
    return repository.setMediaDeletion(row.id,{sha256:row.sha256,expectedRevision:row.revision,actor,
      deletion:{...row.deletion,state:'deleted',completedAt:new Date(Math.max(now(),Date.parse(row.deletion.requestedAt))).toISOString()}});
   }),{presentationMutation:await deletionDescriptor()});
  }
 };
 return Object.freeze(api);
}
