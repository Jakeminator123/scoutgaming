import {createHash} from 'node:crypto';
import {StudioStorageError,canonicalStudioJson,validateActor,validateMediaId,validateRevision,validateDocumentValue} from '../../../packages/studio-registry/server/document-contract.mjs';
import {validateLayerAsset} from '../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {decodePresentationPackage,PRESENTATION_PACKAGE_KEY} from '../../../packages/presentation/server/presentation-package.mjs';
import {assertLifecyclePackages} from './dealers/dealer-lifecycle.mjs';
import {isCloudMediaConfigured,purgeLayerAsset} from './cloud-media-store.mjs';
import {removeLayerAsset,layerAssetReferences} from './layer-asset-removal.mjs';
import {PRESENTATION_RETIREMENT_MUTATION} from './presentation-runtime-readiness.mjs';
import {createOperatorStore} from '../../../packages/operators/server/operator-store.mjs';
import {readOperatorLifecycle,isDeletedOperatorLifecycle} from '../../../packages/operators/server/operator-lifecycle.mjs';
import {readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {laneMaterialIds} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {isPresentationRoom} from '../../../packages/presentation/contracts/presentation-room.mjs';
import {deletionKeeps} from './deletion-contract.mjs';
import {archiveMaterialUses,profileWithoutMaterial,refersTo} from './dealers/dealer-archive.mjs';
import {createDealerForgeStore} from './dealers/dealer-forge-store.mjs';
import {validateProfile} from './dealers/dealer-forge-catalog.mjs';

const fail=(code,status=409)=>{throw new StudioStorageError(code,status);};
const contains=(value,asset)=>value===asset.id||typeof value==='string'&&value.includes(asset.pathname)
 ||value&&typeof value==='object'&&Object.values(value).some(child=>contains(child,asset));
function input(body,apply=false){
 if(!body||Object.keys(body).sort().join(',')!==['expectedRevision','id','pathname','sha256','size',...(apply?['planHash']:[])].sort().join(','))fail('studio_invalid_request',400);
 validateMediaId(body.id);validateRevision(body.expectedRevision);
 if(typeof body.pathname!=='string'||!body.pathname||!(/^[a-f0-9]{64}$/).test(body.sha256)||!Number.isSafeInteger(body.size)||body.size<16
  ||apply&&!(/^[a-f0-9]{64}$/).test(body.planHash))fail('studio_invalid_request',400);
}
const strip=(value,id)=>({...((value.layerAssets??[]).some(row=>row.id===id)?removeLayerAsset(value,id):value),
 layerAssetTrash:(value.layerAssetTrash??[]).filter(row=>row.asset.id!==id),layerAssetDeletions:(value.layerAssetDeletions??[]).filter(row=>row.asset.id!==id)});

/**
 * Dealernas sparade scener (Arkivet) för materialets konsekvens. Profilerna läses för projektets dealers; en sparad scen
 * som pekar på materialet tas bort med det eller behålls utan det (dealers/dealer-archive.mjs). Utan Forge-tabellerna
 * (före migrering 008) finns inget arkiv att läsa. Bara profiler som pekar på materialet läses: en profil som inte går
 * att läsa stoppar då bara det material den pekar på (`invalid`, ett hinder för just den dealern), inte allt annat.
 */
export function createArchiveProfiles(repository){
 if(typeof repository?.withTransactionClient!=='function'||typeof repository?.transaction!=='function'||!repository.scope)return null;
 const store=createDealerForgeStore({repository,scope:repository.scope});
 return {
  async read(project,asset){
   if(!(await store.ready()))return [];
   const dealers=new Set((project.dealers??[]).map(row=>row.id));
   return (await store.listProfiles()).filter(row=>dealers.has(row.dealerId)&&refersTo(row.profile,asset)).sort((a,b)=>a.dealerId.localeCompare(b.dealerId))
    .map(row=>{try{return {dealerId:row.dealerId,revision:row.revision,profile:validateProfile(row.profile)};}
     catch{return {dealerId:row.dealerId,revision:row.revision,profile:null,invalid:true};}});
  },
  save:(dealerId,profile,{expectedRevision,actor})=>store.saveProfile(dealerId,validateProfile(profile),{expectedRevision,actor}),
 };
}

// Ta bort (Q7) shows the consequence before the one confirmation: the environments that carry the material,
// the companies, versions and tables whose published version shows it, and the saved scenes in the Archive that
// point at it. A table whose published version shows an active material stops the removal (Ersätt first,
// Jakob 7 November 2026); otherwise no table closes and no version changes: playback filters the removed choice,
// and the bytes wait for the reference gate. Saved scenes go with the material (or stay without it when they
// alone hold the table's measured placement), in the same transaction.
async function materialConsequence(repository,project,asset,archive){
 const compositions=layerAssetReferences(project,asset.id).map(({id,label})=>({id,name:label}));
 const administration=(await repository.readDocument('administration'))?.value??{rooms:[]};
 const profiles=archive?await archive.read(project,asset):[];
 const uses=archiveMaterialUses({profiles,dealers:project.dealers??[],asset,project,administration});
 const archived=uses.map(({dealerId,dealerName,revision,versionId,name,action,text})=>({dealerId,dealerName,revision,versionId,name,action,...(text?{text}:{})}));
 if(typeof repository.withTransactionClient!=='function')return {affects:{compositions,operators:[],rooms:[],versions:[],archive:archived,coverage:'incomplete'},uses,profiles};
 const affects=await repository.withTransactionClient(async client=>{
  const store=await createOperatorStore({sql:client,scope:repository.scope,transaction:work=>repository.withTransactionClient(work)});
  const operators=[],rooms=[],versions=[];
  for(const operator of [...await store.listOperators()].sort((a,b)=>a.id.localeCompare(b.id))){
   const pack=await store.getCurrentPackage(operator.id);if(!pack)continue;
   // A removed company's last version is publication history: it is shown, and it keeps the bytes.
   const deleted=isDeletedOperatorLifecycle(readOperatorLifecycle(pack.branding));
   const lanes=new Set((readPackagePresentation(pack)?.lanes??[]).filter(lane=>laneMaterialIds(lane).includes(asset.id)).map(lane=>lane.id));
   if(!lanes.size)continue;
   operators.push({id:operator.id,name:operator.name,...(deleted?{deleted:true}:{})});versions.push({operatorId:operator.id,packageRevision:pack.revision});
   for(const room of administration.rooms??[])if(isPresentationRoom(room)&&room.operatorId===operator.id&&lanes.has(room.presentationLaneId))
    rooms.push({id:room.id,name:room.name,operatorId:operator.id,state:room.state,published:pack.tables.includes(room.id)});
  }
  return {compositions,operators,rooms,versions,archive:archived,coverage:'complete'};
 });
 return {affects,uses,profiles};
}

/** Det som stoppar: ett publicerat spelbord visar materialet (Ersätt först), eller en sparad scen kan inte släppa det. */
function materialRequires(affects,state){
 const deleted=new Set(affects.operators.filter(row=>row.deleted).map(row=>row.id));
 const published=state==='active'?affects.rooms.filter(room=>room.published&&!deleted.has(room.operatorId)):[];
 const blocked=affects.archive.filter(row=>row.action==='blocked');
 return [...(published.length?[{code:'studio_material_published',items:published.map(({id,name})=>({id,name}))}]:[]),
  ...(blocked.length?[{code:'studio_material_in_archived_scene',items:blocked.map(row=>({id:row.versionId??row.dealerId,
   name:row.versionId?`${row.name} (${row.dealerName}): ${row.text}`:`${row.dealerName}: ${row.text}`}))}]:[])];
}

/** Permanent deletion for an exact archived layer. SQL and Blob are separate
 * phases: a committed tombstone fences every writer before provider I/O.
 * A failed provider/final commit is resumed with a fresh revision + plan. */
export function createLayerAssetDeletion({repository,mutationTransaction,env=process.env,options={},now=Date.now,purge=purgeLayerAsset,archive=createArchiveProfiles(repository)}={}){
 const mediaOptions={...options,env:Object.freeze({...env})};
 async function plan(body,{consequence=true}={}){
  const saved=await repository.readDocument('project');
  if(!saved)fail('studio_document_missing',503);
  if(saved.revision!==body.expectedRevision)fail('studio_conflict');
  const live=saved.value.layerAssets?.find(row=>row.id===body.id),trash=saved.value.layerAssetTrash?.find(row=>row.asset.id===body.id),
   deletion=saved.value.layerAssetDeletions?.find(row=>row.asset.id===body.id);
  const asset=validateLayerAsset(live??trash?.asset??deletion?.asset??fail('studio_material_missing',404));
  if(['pathname','sha256','size'].some(key=>asset[key]!==body[key]))fail('studio_conflict');
  // The resume path below only compares the tombstone; it reads in a read-only snapshot.
  // A pending or deleted entry is already gone from every choice: the drain never pays for the scan.
  const consequenceOf=consequence&&!deletion?await materialConsequence(repository,saved.value,asset,archive):null,affects=consequenceOf?.affects??null;
  const state=deletion?.state??(trash?'archived':'active'),requires=affects?materialRequires(affects,state):[];
  const result={allowed:requires.length===0,requires,blockers:[],physicalBlockers:[],cleanupPending:false,id:asset.id,kind:'material',name:asset.label,asset,
   state,expectedRevision:saved.revision,affects,keeps:deletionKeeps()};
  // The confirmation authorizes retirement of this exact current choice and the consequence it was shown:
  // a new use published after the check is a conflict. Physical owners are rechecked separately and can
  // only postpone byte cleanup.
  result.planHash=createHash('sha256').update(canonicalStudioJson({scope:repository.scope,id:asset.id,asset,state:result.state,expectedRevision:saved.revision,affects})).digest('hex');
  return {saved,trash,deletion,result,archive:consequenceOf};
 }
 async function physicalBlockers({trash,deletion,result},{grantDrained=false}={}){
  const asset=result.asset,blockers=[];
  if(!grantDrained&&(trash||deletion?.state==='pending')){
   const remaining=Date.parse(deletion?.requestedAt??trash.archivedAt)+15*60*1000-now();
   if(!Number.isFinite(remaining))fail('studio_media_delete_coverage_incomplete',503);
   if(remaining>0)blockers.push('studio_media_upload_grant_active');
  }
  // Never run this optional inspection inside the logical write transaction:
  // a repository/SQL failure poisons that transaction even when caught here.
  let deps=null;try{deps=await repository.inspectLayerAssetDeletion(asset,{now:now()});}catch{blockers.push('studio_media_delete_coverage_incomplete');}
  if(deps?.coverage?.complete!==true||!['documents','packages','aliases','references','materials','drafts'].every(key=>Array.isArray(deps[key])))blockers.push('studio_media_delete_coverage_incomplete');
  else try{
   if(deps.aliases.length||deps.materials.length)blockers.push('studio_media_owned_elsewhere');
   if(deps.references.length)blockers.push('studio_media_in_use');
   for(const doc of deps.documents){
    let value;try{value=validateDocumentValue(doc.kind,doc.value,doc.revision,{allowLegacyRead:true});}catch{fail('studio_media_delete_coverage_incomplete',503);}
    // Own saved packages/drafts are historical visual choices: playback
    // filters this tombstone. A foreign scope or a journal still owns bytes.
    if(doc.environment_id===repository.scope.environment&&doc.workspace_id===repository.scope.workspaceId)continue;
    if(contains(value,asset))blockers.push('studio_media_in_use');
   }
   try{assertLifecyclePackages(deps.packages.filter(row=>row.environment_id!==repository.scope.environment||row.workspace_id!==repository.scope.workspaceId),{mediaIds:[asset.id,asset.pathname]});}
   catch(error){if(error.code==='studio_media_published')blockers.push(error.code);else throw error;}
   for(const draft of deps.drafts){
    if(draft.environment_id===repository.scope.environment&&draft.workspace_id===repository.scope.workspaceId)continue;
    let branding,presentation;try{branding=typeof draft.branding==='string'?JSON.parse(draft.branding):draft.branding;
     presentation=branding?.[PRESENTATION_PACKAGE_KEY]?decodePresentationPackage(branding[PRESENTATION_PACKAGE_KEY]):null;
    }catch{fail('studio_media_delete_coverage_incomplete',503);}
    if(contains({branding,presentation},asset))blockers.push('studio_media_in_use');
   }
  }catch{blockers.push('studio_media_delete_coverage_incomplete');}
  return [...new Set(blockers)];
 }
 async function descriptor(){const saved=await repository.readDocument('project');if(!saved)fail('studio_document_missing',503);
  return [PRESENTATION_RETIREMENT_MUTATION,{kind:'project',value:{...saved.value,layerAssetTrash:saved.value.layerAssetTrash??[],layerAssetDeletions:saved.value.layerAssetDeletions??[]}}];}
 const checked=async(body,work)=>mutationTransaction(()=>repository.withLayerAssetLock(body,work),{presentationMutation:await descriptor()});
 const api={
  async check(body){
   // A scope-locked read: the consequence needs the operator store's transaction client.
   input(body);const current=await repository.transaction(()=>plan(body));
   const blockers=await physicalBlockers(current);
   return {...current.result,physicalBlockers:blockers,cleanupPending:blockers.length>0};
  },
  async remove(body,{stillAuthorized}={}){
   input(body,true);
   if(typeof stillAuthorized!=='function'||typeof mutationTransaction!=='function')fail('studio_mutation_transaction_required',503);
   let grantDrained=false;
   const pending=await checked(body,async()=>{
    const actor=validateActor(await stillAuthorized()),current=await plan(body);
    if(body.planHash!==current.result.planHash)fail('studio_conflict');
    if(!current.result.allowed)fail(current.result.requires[0].code);
    grantDrained=Boolean(current.trash)&&Date.parse(current.trash.archivedAt)+15*60*1000<=now();
    if(current.deletion)return current.deletion;
    // The saved scenes first: a profile that still pointed at the material could not be saved after the tombstone.
    for(const {dealerId,revision,profile,invalid} of current.archive?.profiles??[]){
     const uses=invalid?[]:current.archive.uses.filter(row=>row.dealerId===dealerId&&row.versionId);
     if(uses.length)await archive.save(dealerId,profileWithoutMaterial(profile,uses,current.result.asset),{expectedRevision:revision,actor});
    }
    const entry={asset:current.result.asset,state:'pending',requestedAt:new Date(now()).toISOString()},next=strip(current.saved.value,body.id);
    next.layerAssetDeletions.push(entry);
    await repository.saveLayerAssetDeletion(next,{expectedRevision:current.saved.revision,actor});
    return entry;
   });
   if(pending.state==='deleted')return {deleted:true,id:body.id};
   async function revalidate(finish=false){
    const snapshot=await repository.transaction(async()=>{
     const saved=await repository.readDocument('project');if(!saved)fail('studio_document_missing',503);
     return plan({...body,expectedRevision:saved.revision},{consequence:false});
    },{readOnly:true});
    if(snapshot.deletion?.state==='deleted')return snapshot.deletion;
    if((await physicalBlockers(snapshot,{grantDrained})).length)return null;
    return checked(body,async()=>{
     const actor=validateActor(await stillAuthorized()),saved=await repository.readDocument('project');
     if(!saved)fail('studio_document_missing',503);
     const current=await plan({...body,expectedRevision:saved.revision},{consequence:false});
     if(current.deletion?.state==='deleted')return current.deletion;
     if(canonicalStudioJson(current.deletion)!==canonicalStudioJson(pending))fail('studio_conflict');
     if(!finish)return current.deletion;
     const entry={...pending,state:'deleted',completedAt:new Date(Math.max(now(),Date.parse(pending.requestedAt))).toISOString()};
     const next=structuredClone(saved.value);next.layerAssetDeletions=next.layerAssetDeletions.map(row=>row.asset.id===body.id?entry:row);
     await repository.saveLayerAssetDeletion(next,{expectedRevision:saved.revision,actor});return entry;
    });
   }
   const current=await revalidate();
   if(!current||!isCloudMediaConfigured(mediaOptions.env))return {deleted:true,id:body.id,cleanupPending:true};
   if(current.state==='deleted')return {deleted:true,id:body.id};
   await stillAuthorized();
   try{await purge(current,mediaOptions);}catch{return {deleted:true,id:body.id,cleanupPending:true};}
   const finished=await revalidate(true);
   return {deleted:true,id:body.id,...(finished?.state==='deleted'?{}:{cleanupPending:true})};
  },
  async drain({stillAuthorized}={}){
   const saved=await repository.readDocument('project');
   const pending=(saved?.value.layerAssetDeletions??[]).filter(row=>row.state==='pending'&&Date.parse(row.requestedAt)+15*60*1000<=now());
   // Rotate the bounded batch so a foreign owner cannot starve later objects.
   const offset=pending.length?Math.floor(now()/60_000)%pending.length:0;
   for(const entry of [...pending.slice(offset),...pending.slice(0,offset)].slice(0,2)){
    try{
     const current=await repository.readDocument('project'),{id,pathname,sha256,size}=entry.asset;
     const body={id,pathname,sha256,size,expectedRevision:current.revision},check=await api.check(body);
     if(!check.cleanupPending)await api.remove({...body,planHash:check.planHash},{stillAuthorized});
    }catch(error){if(error?.statusCode===403)throw error;}
   }
  },
 };
 return Object.freeze(api);
}
