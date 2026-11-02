import {createHash} from 'node:crypto';
import {StudioStorageError,canonicalStudioJson,validateActor,validateMediaId,validateRevision,validateDocumentValue} from '../../../packages/studio-registry/server/document-contract.mjs';
import {validateLayerAsset} from '../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {decodePresentationPackage,PRESENTATION_PACKAGE_KEY} from '../../../packages/presentation/server/presentation-package.mjs';
import {assertLifecyclePackages} from './dealers/dealer-lifecycle.mjs';
import {isCloudMediaConfigured,purgeLayerAsset} from './cloud-media-store.mjs';

const fail=(code,status=409)=>{throw new StudioStorageError(code,status);};
const contains=(value,asset)=>value===asset.id||typeof value==='string'&&value.includes(asset.pathname)
 ||value&&typeof value==='object'&&Object.values(value).some(child=>contains(child,asset));
function input(body,apply=false){
 if(!body||Object.keys(body).sort().join(',')!==['expectedRevision','id','pathname','sha256','size',...(apply?['planHash']:[])].sort().join(','))fail('studio_invalid_request',400);
 validateMediaId(body.id);validateRevision(body.expectedRevision);
 if(typeof body.pathname!=='string'||!body.pathname||!(/^[a-f0-9]{64}$/).test(body.sha256)||!Number.isSafeInteger(body.size)||body.size<16
  ||apply&&!(/^[a-f0-9]{64}$/).test(body.planHash))fail('studio_invalid_request',400);
}
const strip=(value,id)=>({...value,layerAssetTrash:(value.layerAssetTrash??[]).filter(row=>row.asset.id!==id),
 layerAssetDeletions:(value.layerAssetDeletions??[]).filter(row=>row.asset.id!==id)});

/** Permanent deletion for an exact archived layer. SQL and Blob are separate
 * phases: a committed tombstone fences every writer before provider I/O.
 * A failed provider/final commit is resumed with a fresh revision + plan. */
export function createLayerAssetDeletion({repository,mutationTransaction,env=process.env,options={},now=Date.now,purge=purgeLayerAsset}={}){
 const mediaOptions={...options,env:Object.freeze({...env})};
 async function plan(body){
  const saved=await repository.readDocument('project');
  if(!saved)fail('studio_document_missing',503);
  if(saved.revision!==body.expectedRevision)fail('studio_conflict');
  const live=saved.value.layerAssets?.find(row=>row.id===body.id),trash=saved.value.layerAssetTrash?.find(row=>row.asset.id===body.id),
   deletion=saved.value.layerAssetDeletions?.find(row=>row.asset.id===body.id);
  const asset=validateLayerAsset(live??trash?.asset??deletion?.asset??fail('studio_material_missing',404));
  if(['pathname','sha256','size'].some(key=>asset[key]!==body[key]))fail('studio_conflict');
  const blockers=[];
  if(live)blockers.push('studio_media_archive_required');
  if(!asset.contentType.startsWith('image/')||!['background','table'].includes(asset.role))blockers.push('studio_invalid_media');
  if(trash){
   const remaining=Date.parse(trash.archivedAt)+15*60*1000-now();
   if(!Number.isFinite(remaining))fail('studio_media_delete_coverage_incomplete',503);
   if(remaining>0)blockers.push('studio_media_upload_grant_active');
  }
  const deps=await repository.inspectLayerAssetDeletion(asset,{now:now()});
  if(deps?.coverage?.complete!==true||!['documents','packages','aliases','references','materials','drafts'].every(key=>Array.isArray(deps[key])))blockers.push('studio_media_delete_coverage_incomplete');
  else{
   if(deps.aliases.length||deps.materials.length)blockers.push('studio_media_owned_elsewhere');
   if(deps.references.length)blockers.push('studio_media_in_use');
   for(const doc of deps.documents){
    let value;try{value=validateDocumentValue(doc.kind,doc.value,doc.revision,{allowLegacyRead:true});}catch{fail('studio_media_delete_coverage_incomplete',503);}
    if(doc.kind==='project'&&doc.environment_id===repository.scope.environment&&doc.workspace_id===repository.scope.workspaceId)value=strip(value,asset.id);
    if(contains(value,asset))blockers.push('studio_media_in_use');
   }
   try{assertLifecyclePackages(deps.packages,{mediaIds:[asset.id,asset.pathname]});}
   catch(error){if(error.code==='studio_media_published')blockers.push(error.code);else throw error;}
   for(const draft of deps.drafts){
    let branding,presentation;try{branding=typeof draft.branding==='string'?JSON.parse(draft.branding):draft.branding;
     presentation=branding?.[PRESENTATION_PACKAGE_KEY]?decodePresentationPackage(branding[PRESENTATION_PACKAGE_KEY]):null;
    }catch{fail('studio_media_delete_coverage_incomplete',503);}
    if(contains({branding,presentation},asset))blockers.push('studio_media_in_use');
   }
  }
  const result={allowed:blockers.length===0,blockers:[...new Set(blockers)],id:asset.id,asset,state:deletion?.state??(trash?'archived':'active'),expectedRevision:saved.revision};
  result.planHash=createHash('sha256').update(canonicalStudioJson({scope:repository.scope,...result,dependencies:deps})).digest('hex');
  return {saved,trash,deletion,result};
 }
 async function descriptor(){const saved=await repository.readDocument('project');if(!saved)fail('studio_document_missing',503);
  return {kind:'project',value:{...saved.value,layerAssetDeletions:saved.value.layerAssetDeletions??[]}};}
 const checked=async(body,work)=>mutationTransaction(()=>repository.withLayerAssetLock(body,work),{presentationMutation:await descriptor()});
 return Object.freeze({
  async check(body){input(body);return repository.transaction(async()=>(await plan(body)).result,{readOnly:true});},
  async remove(body,{stillAuthorized}={}){
   input(body,true);
   if(typeof stillAuthorized!=='function'||typeof mutationTransaction!=='function')fail('studio_mutation_transaction_required',503);
   if(!isCloudMediaConfigured(mediaOptions.env))fail('studio_media_storage_unavailable',503);
   const pending=await checked(body,async()=>{
    const actor=validateActor(await stillAuthorized()),current=await plan(body);
    if(body.planHash!==current.result.planHash)fail('studio_conflict');
    if(!current.result.allowed)fail(current.result.blockers[0]);
    if(current.deletion)return current.deletion;
    const entry={asset:current.result.asset,state:'pending',requestedAt:new Date(now()).toISOString()},next=strip(current.saved.value,body.id);
    next.layerAssetDeletions.push(entry);
    await repository.saveLayerAssetDeletion(next,{expectedRevision:current.saved.revision,actor});
    return entry;
   });
   if(pending.state==='deleted')return {deleted:true,id:body.id};
   async function revalidate(finish=false){
    return checked(body,async()=>{
     const actor=validateActor(await stillAuthorized()),saved=await repository.readDocument('project');
     if(!saved)fail('studio_document_missing',503);
     const current=await plan({...body,expectedRevision:saved.revision});
     if(!current.result.allowed)fail(current.result.blockers[0]);
     if(current.deletion?.state==='deleted')return current.deletion;
     if(canonicalStudioJson(current.deletion)!==canonicalStudioJson(pending))fail('studio_conflict');
     if(!finish)return current.deletion;
     const entry={...pending,state:'deleted',completedAt:new Date(Math.max(now(),Date.parse(pending.requestedAt))).toISOString()};
     const next=structuredClone(saved.value);next.layerAssetDeletions=next.layerAssetDeletions.map(row=>row.asset.id===body.id?entry:row);
     await repository.saveLayerAssetDeletion(next,{expectedRevision:saved.revision,actor});return entry;
    });
   }
   const current=await revalidate();
   if(current.state==='deleted')return {deleted:true,id:body.id};
   await stillAuthorized();
   try{await purge(current,mediaOptions);}catch{fail('studio_layer_asset_delete_pending',503);}
   await revalidate(true);
   return {deleted:true,id:body.id};
  },
 });
}
