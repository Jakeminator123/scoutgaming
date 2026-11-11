import {createHash} from 'node:crypto';
import {StudioStorageError,canonicalStudioJson,validateActor,validateMediaId,validateRevision,validateDocumentValue} from '../../../packages/studio-registry/server/document-contract.mjs';
import {validateLayerAsset} from '../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {decodePresentationPackage,PRESENTATION_PACKAGE_KEY,withPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {EXTENDED_PRESENTATION_FORMAT} from '../../../packages/presentation/server/presentation-storage.mjs';
import {packageRoomsFor} from '../../../packages/presentation/server/package-rooms.mjs';
import {retainedRoomGameMaterial,retainedRoomPaused} from '../../../packages/presentation/server/room-game-publication.mjs';
import {lobbyMediaAssetIds} from '../../../packages/presentation/contracts/lobby-media.mjs';
import {roomMaterialUse} from './material-shown.mjs';
import {operatorAuditContext} from './operator-audit-context.mjs';
import {removeMaterialBranding,removePresentationMaterial} from './material-replacement.mjs';
import {assertLifecyclePackages} from './dealers/dealer-lifecycle.mjs';
import {isCloudMediaConfigured,purgeLayerAsset} from './cloud-media-store.mjs';
import {removeLayerAsset,layerAssetReferences} from './layer-asset-removal.mjs';
import {PRESENTATION_RETIREMENT_MUTATION,nativeFilmedPlanningMutations} from './presentation-runtime-readiness.mjs';
import {createOperatorStore} from '../../../packages/operators/server/operator-store.mjs';
import {readOperatorLifecycle,isDeletedOperatorLifecycle} from '../../../packages/operators/server/operator-lifecycle.mjs';
import {readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {laneMaterialIds} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {isPresentationRoom} from '../../../packages/presentation/contracts/presentation-room.mjs';
import {deletionKeeps} from './deletion-contract.mjs';
import {archiveMaterialUses,placementCarriers,profileWithoutMaterial,refersTo} from './dealers/dealer-archive.mjs';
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
   const pointsAt=profile=>refersTo(profile,asset)||placementCarriers(Array.isArray(profile?.studioMaterials)?profile.studioMaterials:[],asset,project).length>0;
   return (await store.listProfiles()).filter(row=>dealers.has(row.dealerId)&&pointsAt(row.profile)).sort((a,b)=>a.dealerId.localeCompare(b.dealerId))
    .map(row=>{try{return {dealerId:row.dealerId,revision:row.revision,profile:validateProfile(row.profile)};}
     catch{return {dealerId:row.dealerId,revision:row.revision,profile:null,invalid:true};}});
  },
  save:(dealerId,profile,{expectedRevision,actor})=>store.saveProfile(dealerId,validateProfile(profile),{expectedRevision,actor}),
 };
}

const selectsMaterial=(branding,asset)=>branding?.[asset.role]===asset.id||Object.values(branding?.roomOverrides??{}).some(row=>row?.[asset.role]===asset.id);

/** Bolagets nästa publicering utan materialet: samma val, spelbord och rum, materialet borta ur scenerna och ur bolagets val. */
function republishPackageChange(pack,presentation,asset,administration){
 const next=removePresentationMaterial(presentation,asset);
 const branding=withPackagePresentation(removeMaterialBranding(pack.branding,asset),next,{allowExtended:pack.branding[PRESENTATION_PACKAGE_KEY]?.format===EXTENDED_PRESENTATION_FORMAT});
 const change={operatorId:pack.operatorId,expectedRevision:pack.revision,lanes:[...pack.lanes],games:[...pack.games],tables:[...pack.tables],branding};
 change.rooms=packageRoomsFor(administration,change);
 return {change,presentation:next};
}

/**
 * Spelbord med publicerade spelinställningar som ompubliceringen inte får bära med sig, med spelinställningarnas egen
 * regel (J08: retainedRoomPaused och retainedRoomGameMaterial i room-game-publication.mjs, samma funktioner som
 * skrivaren och förhandsvisningen i rooms/room-release.mjs). Ett pausat spelbord behåller sina inställningar bara så
 * länge det de prövades mot är oförändrat; ompubliceringen ändrar scenens val, så skrivaren nekar med 409 (`paused`).
 * Ett spelbord vars inställningar inte kan byggas om utan materialet nekas med 422. Kontrollen säger samma sak som
 * Bekräfta, och inget skrivs halvvägs. [{id, name, paused}]
 */
async function boundRoomRefusals({client,store,scope,pack,change,administration}){
 const bindings=pack.branding?.roomGameConfigVersions,ids=bindings&&typeof bindings==='object'?Object.keys(bindings).filter(id=>change.tables.includes(id)).sort():[];
 if(!ids.length)return [];
 const heads=(await client.query(`/* studio:material-republish-heads */ SELECT h.room_id,h.version,c.body FROM croupier_game.shared_table_config_heads h
  LEFT JOIN croupier_game.shared_table_configs c ON c.room_id=h.room_id AND c.version=h.version
  WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND h.room_id=ANY($3::text[])`,[scope.environment,scope.workspaceId,ids])).rows;
 const next={operatorId:pack.operatorId,revision:pack.revision+1,lanes:change.lanes,games:change.games,tables:change.tables,rooms:change.rooms,branding:change.branding};
 const presentation=readPackagePresentation({lanes:change.lanes,branding:change.branding}),sources=new Map([[pack.revision,pack]]);
 const loadSource=async revision=>{if(!sources.has(revision))sources.set(revision,await store.getPackage(pack.operatorId,revision)??null);return sources.get(revision);};
 const refused=[],named=id=>(administration.rooms??[]).find(row=>row.id===id)?.name??id;
 for(const id of ids){
  const matches=(next.rooms??[]).filter(row=>row?.id===id),room=matches.length===1?matches[0]:null;
  let paused=false;
  try{
   paused=retainedRoomPaused(room,{id,next});
   const head=heads.filter(row=>row.room_id===id);
   if(head.length!==1||head[0].version!==bindings[id])fail('studio_conflict');
   let existing;try{existing=typeof head[0].body==='string'?JSON.parse(head[0].body):head[0].body;}catch{fail('studio_corrupt_room_game_config',503);}
   await retainedRoomGameMaterial({id,version:bindings[id],existing,loadSource,current:pack,next,room,presentation,paused});
  }catch(error){
   if(!Number.isInteger(error?.statusCode))throw error;
   refused.push({id,name:named(id),paused:paused&&error.code==='studio_conflict'});
  }
 }
 return refused;
}

// Ta bort (Q7) shows the consequence before the one confirmation: the environments that carry the material,
// the companies, versions and tables whose published version has it, and the saved scenes in the Archive that
// point at it. A published table that shows an active material (its choice or the scene's default) stops the
// removal (Ersätt first, Jakob 7 November 2026), and so does a dealer whose lobby shows it. A material that is only
// an allowed choice is released from every scene in one step: each active company whose current publication has it
// is published again without it, in the same transaction (`affects.republish`, Jakob 11 November 2026), and the bytes
// wait for the reference gate. An archived material, or one no current publication has, is removed without any new
// publication. A table whose published game settings the new publication cannot carry (a paused one) stops it
// (`affects.settings`). Saved scenes go with the material (or stay without it when they alone hold the Standardbord's
// placement). The administration's revision is part of the plan: a changed table after the check is a conflict.
async function materialConsequence(repository,project,asset,archive,state){
 const compositions=layerAssetReferences(project,asset.id).map(({id,label})=>({id,name:label}));
 const administrationDocument=await repository.readDocument('administration'),administration=administrationDocument?.value??{rooms:[]};
 const administrationRevision=administrationDocument?.revision??null;
 const profiles=archive?await archive.read(project,asset):[];
 const uses=archiveMaterialUses({profiles,dealers:project.dealers??[],asset,project,administration});
 const archived=uses.map(({dealerId,dealerName,revision,versionId,materialId,name,action,text})=>({dealerId,dealerName,revision,versionId,...(materialId?{materialId}:{}),name,action,...(text?{text}:{})}));
 // A dealer's lobby picture, also a dealer's in the old trash: the project would not validate without it (Byt eller
 // ta bort dealern först; Ta bort på dealern tar lobbymedian med sig).
 const lobby=[...(project.dealers??[]),...(project.dealerTrash??[]).map(entry=>entry?.dealer).filter(Boolean)]
  .filter(dealer=>lobbyMediaAssetIds(dealer.lobby).includes(asset.id)).map(dealer=>({id:dealer.id,name:dealer.label??dealer.id}));
 if(typeof repository.withTransactionClient!=='function')return {affects:{compositions,operators:[],rooms:[],versions:[],republish:[],settings:[],lobby,archive:archived,coverage:'incomplete'},uses,profiles,administrationRevision};
 const affects=await repository.withTransactionClient(async client=>{
  const store=await createOperatorStore({sql:client,scope:repository.scope,transaction:work=>repository.withTransactionClient(work)});
  const operators=[],rooms=[],versions=[],republish=[],settings=[];
  for(const operator of [...await store.listOperators()].sort((a,b)=>a.id.localeCompare(b.id))){
   const pack=await store.getCurrentPackage(operator.id);if(!pack)continue;
   // A removed company's last version is publication history: it is shown and never published again.
   const deleted=isDeletedOperatorLifecycle(readOperatorLifecycle(pack.branding)),presentation=readPackagePresentation(pack);
   const lanes=new Set((presentation?.lanes??[]).filter(lane=>laneMaterialIds(lane).includes(asset.id)).map(lane=>lane.id));
   // The company's current publication has the material: a scene offers it, or the company or a table chose it.
   const has=lanes.size>0||Boolean(presentation?.assets?.some(row=>row.id===asset.id))||selectsMaterial(pack.branding,asset);
   if(!has)continue;
   operators.push({id:operator.id,name:operator.name,...(deleted?{deleted:true}:{})});versions.push({operatorId:operator.id,packageRevision:pack.revision});
   let shown=false;
   for(const room of administration.rooms??[])if(isPresentationRoom(room)&&room.operatorId===operator.id&&lanes.has(room.presentationLaneId)){
    const published=pack.tables.includes(room.id),shows=roomMaterialUse(pack,presentation,(pack.rooms??[]).find(row=>row.id===room.id)??room).shows.has(asset.id);
    if(published&&shows)shown=true;
    rooms.push({id:room.id,name:room.name,operatorId:operator.id,state:room.state,published,shows});
   }
   // Only an active material is released, and only an active company's publication is served; a shown material is
   // never republished away (Ersätt does that). An archived material left every choice when it was archived.
   if(state!=='active'||deleted||operator.status!=='active'||shown||!presentation)continue;
   const {change}=republishPackageChange(pack,presentation,asset,administration);
   for(const row of await boundRoomRefusals({client,store,scope:repository.scope,pack,change,administration}))settings.push({...row,operatorId:operator.id});
   republish.push({operatorId:operator.id,name:operator.name,packageRevision:pack.revision});
  }
  return {compositions,operators,rooms,versions,republish,settings,lobby,archive:archived,coverage:'complete'};
 });
 return {affects,uses,profiles,administrationRevision};
}

/**
 * Publicerar bolaget igen utan materialet (se ovan). Körs i raderingens transaktion; journalen får bolagets
 * package.publish och tidigare publiceringar står kvar. En ny publicering sedan kontrollen ger konflikt, och
 * administrationen är densamma som kontrollen läste (planens token binder dess revision).
 */
async function republishChange(repository,{operatorId,packageRevision},asset,work){
 return repository.withTransactionClient(async client=>{
  const store=await createOperatorStore({sql:client,scope:repository.scope,transaction:next=>repository.withTransactionClient(next)});
  const pack=await store.getCurrentPackage(operatorId),presentation=readPackagePresentation(pack);
  if(!pack||pack.revision!==packageRevision||!presentation)fail('studio_conflict');
  const administration=(await repository.readDocument('administration'))?.value;
  if(!administration)fail('studio_document_missing',503);
  const {change,presentation:next}=republishPackageChange(pack,presentation,asset,administration);
  return work({store,change,descriptors:[{kind:'presentation-package',value:next},...nativeFilmedPlanningMutations(change)]});
 });
}
// The new presentations are negotiated with the runtime before the deletion's transaction opens (as Ersätt does);
// inside it the same descriptors must still be covered, so a change in between cannot widen what was negotiated.
const republishDescriptors=(repository,targets,asset)=>repository.transaction(async()=>{
 const rows=[];for(const target of targets)rows.push(...await republishChange(repository,target,asset,({descriptors})=>descriptors));return rows;
});
const republishWithout=(repository,target,asset,actor)=>republishChange(repository,target,asset,async({store,change,descriptors})=>{
 if(typeof repository.withMutationContext==='function')await repository.withMutationContext(async()=>{},descriptors);
 return store.publishPackage({...change,actor,audit:operatorAuditContext({user:actor,role:'admin'})});
});

/**
 * Det som stoppar: en dealer visar materialet i lobbyn, ett publicerat spelbord visar det (Ersätt först), ett spelbords
 * publicerade spelinställningar kan inte följa med ompubliceringen (ett pausat spelbord: öppna eller ta bort det först),
 * eller en sparad scen kan inte släppa det.
 */
function materialRequires(affects,state){
 const deleted=new Set(affects.operators.filter(row=>row.deleted).map(row=>row.id)),items=rows=>rows.map(({id,name})=>({id,name}));
 const published=state==='active'?affects.rooms.filter(room=>room.published&&room.shows&&!deleted.has(room.operatorId)):[];
 const settings=affects.settings??[],paused=settings.filter(row=>row.paused),refused=settings.filter(row=>!row.paused),lobby=affects.lobby??[];
 const blocked=affects.archive.filter(row=>row.action==='blocked');
 return [...(lobby.length?[{code:'studio_material_in_dealer_lobby',items:items(lobby)}]:[]),
  ...(published.length?[{code:'studio_material_published',items:items(published)}]:[]),
  ...(paused.length?[{code:'studio_material_table_paused',items:items(paused)}]:[]),
  ...(refused.length?[{code:'studio_material_table_settings',items:items(refused)}]:[]),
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
  const state=deletion?.state??(trash?'archived':'active');
  const consequenceOf=consequence&&!deletion?await materialConsequence(repository,saved.value,asset,archive,state):null,affects=consequenceOf?.affects??null;
  const requires=affects?materialRequires(affects,state):[];
  const result={allowed:requires.length===0,requires,blockers:[],physicalBlockers:[],cleanupPending:false,id:asset.id,kind:'material',name:asset.label,asset,
   state,expectedRevision:saved.revision,affects,keeps:deletionKeeps()};
  // The confirmation authorizes retirement of this exact current choice and the consequence it was shown:
  // a new use published after the check is a conflict, and so is a changed administration (a table opened,
  // paused, added or moved), as for Ersätt and Ta bort spelbord. Physical owners are rechecked separately and
  // can only postpone byte cleanup.
  result.planHash=createHash('sha256').update(canonicalStudioJson({scope:repository.scope,id:asset.id,asset,state:result.state,expectedRevision:saved.revision,
   administrationRevision:consequenceOf?.administrationRevision??null,affects})).digest('hex');
  return {saved,trash,deletion,result,archive:consequenceOf};
 }
 async function physicalBlockers(planned,options){return (await physicalCheck(planned,options)).blockers;}
 // The codes stop the byte cleanup; `holders` says who holds the bytes (`source:owner`, for example `forge-profile:dragan`),
 // so Admin can name what is still pointing at a pending file.
 async function physicalCheck({trash,deletion,result},{grantDrained=false}={}){
  const asset=result.asset,blockers=[],holders=[];
  if(!grantDrained&&(trash||deletion?.state==='pending')){
   const remaining=Date.parse(deletion?.requestedAt??trash.archivedAt)+15*60*1000-now();
   if(!Number.isFinite(remaining))fail('studio_media_delete_coverage_incomplete',503);
   if(remaining>0)blockers.push('studio_media_upload_grant_active');
  }
  // Never run this optional inspection inside the logical write transaction:
  // a repository/SQL failure poisons that transaction even when caught here.
  let deps=null;try{deps=await repository.inspectLayerAssetDeletion(asset,{now:now()});}catch{blockers.push('studio_media_delete_coverage_incomplete');}
  if(deps?.coverage?.complete!==true||!['documents','packages','aliases','references','materials','drafts'].every(key=>Array.isArray(deps[key]))){
   blockers.push('studio_media_delete_coverage_incomplete');
   for(const reason of deps?.coverage?.unresolved??[])holders.push('speech:'+reason);
  }
  else try{
   if(deps.aliases.length||deps.materials.length)blockers.push('studio_media_owned_elsewhere');
   for(const row of deps.materials)holders.push('operator-material:'+row.operator_id);
   if(deps.references.length)blockers.push('studio_media_in_use');
   for(const row of deps.references)holders.push(`${row.source}:${row.owner_id}`);
   for(const doc of deps.documents){
    let value;try{value=validateDocumentValue(doc.kind,doc.value,doc.revision,{allowLegacyRead:true});}catch{fail('studio_media_delete_coverage_incomplete',503);}
    // Own saved packages/drafts are historical visual choices: playback
    // filters this tombstone. A foreign scope or a journal still owns bytes.
    if(doc.environment_id===repository.scope.environment&&doc.workspace_id===repository.scope.workspaceId)continue;
    if(contains(value,asset)){blockers.push('studio_media_in_use');holders.push('workspace:'+doc.workspace_id);}
   }
   try{assertLifecyclePackages(deps.packages.filter(row=>row.environment_id!==repository.scope.environment||row.workspace_id!==repository.scope.workspaceId),{mediaIds:[asset.id,asset.pathname]});}
   catch(error){if(error.code==='studio_media_published')blockers.push(error.code);else throw error;}
   for(const draft of deps.drafts){
    if(draft.environment_id===repository.scope.environment&&draft.workspace_id===repository.scope.workspaceId)continue;
    let branding,presentation;try{branding=typeof draft.branding==='string'?JSON.parse(draft.branding):draft.branding;
     presentation=branding?.[PRESENTATION_PACKAGE_KEY]?decodePresentationPackage(branding[PRESENTATION_PACKAGE_KEY]):null;
    }catch{fail('studio_media_delete_coverage_incomplete',503);}
    if(contains({branding,presentation},asset)){blockers.push('studio_media_in_use');holders.push('workspace:'+draft.workspace_id);}
   }
  }catch{blockers.push('studio_media_delete_coverage_incomplete');}
  return {blockers:[...new Set(blockers)],holders:[...new Set(holders)]};
 }
 async function descriptor(){const saved=await repository.readDocument('project');if(!saved)fail('studio_document_missing',503);
  return [PRESENTATION_RETIREMENT_MUTATION,{kind:'project',value:{...saved.value,layerAssetTrash:saved.value.layerAssetTrash??[],layerAssetDeletions:saved.value.layerAssetDeletions??[]}}];}
 const checked=async(body,work,extra=[])=>mutationTransaction(()=>repository.withLayerAssetLock(body,work),{presentationMutation:[...await descriptor(),...extra]});
 const api={
  async check(body){
   // A scope-locked read: the consequence needs the operator store's transaction client.
   input(body);const current=await repository.transaction(()=>plan(body));
   const {blockers,holders}=await physicalCheck(current);
   return {...current.result,physicalBlockers:blockers,physicalHolders:holders,cleanupPending:blockers.length>0};
  },
  async remove(body,{stillAuthorized}={}){
   input(body,true);
   if(typeof stillAuthorized!=='function'||typeof mutationTransaction!=='function')fail('studio_mutation_transaction_required',503);
   let grantDrained=false;
   const preview=await repository.transaction(()=>plan(body)),targets=preview.deletion||!preview.result.allowed?[]:preview.result.affects?.republish??[];
   const extra=targets.length?await republishDescriptors(repository,targets,preview.result.asset):[];
   const pending=await checked(body,async()=>{
    const actor=validateActor(await stillAuthorized()),current=await plan(body);
    if(body.planHash!==current.result.planHash)fail('studio_conflict');
    if(!current.result.allowed)fail(current.result.requires[0].code);
    grantDrained=Boolean(current.trash)&&Date.parse(current.trash.archivedAt)+15*60*1000<=now();
    if(current.deletion)return current.deletion;
    // The companies that only offered it as a choice are published again without it, before the tombstone fences it.
    for(const target of current.result.affects?.republish??[])await republishWithout(repository,target,current.result.asset,actor);
    // The saved scenes first: a profile that still pointed at the material could not be saved after the tombstone.
    for(const {dealerId,revision,profile,invalid} of current.archive?.profiles??[]){
     const uses=invalid?[]:current.archive.uses.filter(row=>row.dealerId===dealerId&&(row.versionId||row.materialId));
     if(uses.length)await archive.save(dealerId,profileWithoutMaterial(profile,uses,current.result.asset),{expectedRevision:revision,actor});
    }
    const entry={asset:current.result.asset,state:'pending',requestedAt:new Date(now()).toISOString()},next=strip(current.saved.value,body.id);
    next.layerAssetDeletions.push(entry);
    await repository.saveLayerAssetDeletion(next,{expectedRevision:current.saved.revision,actor});
    return entry;
   },extra);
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
   // The tombstone is committed: the material is gone from every choice and Ta bort is done. What follows only
   // removes the bytes, and the cleanup resumes it. A failure here (a lock timeout while something else saves, the
   // provider, the final commit) is `cleanupPending`, never an error: an error made the dialog say the removal failed
   // while the page kept the old revision, so the next card was refused until the page was read again.
   // An authorization failure still stops it (the cleanup's drain relies on that).
   try{
    const current=await revalidate();
    if(!current||!isCloudMediaConfigured(mediaOptions.env))return {deleted:true,id:body.id,cleanupPending:true};
    if(current.state==='deleted')return {deleted:true,id:body.id};
    await stillAuthorized();
    try{await purge(current,mediaOptions);}catch{return {deleted:true,id:body.id,cleanupPending:true};}
    const finished=await revalidate(true);
    return {deleted:true,id:body.id,...(finished?.state==='deleted'?{}:{cleanupPending:true})};
   }catch(error){
    if(error?.statusCode===403)throw error;
    // Not shown to the user (the removal is done), so the server log is the only place this failure is seen.
    console.warn('layer_asset_purge_deferred',{id:body.id,code:typeof error?.code==='string'?error.code:null,statusCode:Number.isInteger(error?.statusCode)?error.statusCode:null});
    return {deleted:true,id:body.id,cleanupPending:true};
   }
  },
  /**
   * Väntande raderingar: tidigare Ta bort äger dem, så att återuppta dem kräver ingen ny bekräftelse. Utan `id` prövas
   * högst två (roterande, de som väntat sina 15 minuter); med `id` prövas just den, när Admin säger Försök igen.
   * Svaret listar alla som fortfarande väntar, och för dem som prövades nu vad som håller filen (`waitingFor`, koderna
   * ovan, och `holders`). Ett fel för en fil stoppar inte de andra och syns som sin kod; 403 avbryter.
   */
  async drain({stillAuthorized,id:only}={}){
   if(only!==undefined)validateMediaId(only);
   const saved=await repository.readDocument('project');
   const all=(saved?.value.layerAssetDeletions??[]).filter(row=>row.state==='pending');
   const due=only!==undefined?all.filter(row=>row.asset.id===only):all.filter(row=>Date.parse(row.requestedAt)+15*60*1000<=now());
   // Rotate the bounded batch so a foreign owner cannot starve later objects.
   const offset=due.length?Math.floor(now()/60_000)%due.length:0,tried=new Map();
   for(const entry of [...due.slice(offset),...due.slice(0,offset)].slice(0,2)){
    try{
     const current=await repository.readDocument('project'),{id,pathname,sha256,size}=entry.asset;
     const body={id,pathname,sha256,size,expectedRevision:current.revision},check=await api.check(body);
     tried.set(id,{waitingFor:check.physicalBlockers,holders:check.physicalHolders});
     if(!check.cleanupPending){
      const done=await api.remove({...body,planHash:check.planHash},{stillAuthorized});
      if(done.cleanupPending)tried.set(id,{waitingFor:['studio_media_delete_retry'],holders:[]});
     }
    }catch(error){if(error?.statusCode===403)throw error;tried.set(entry.asset.id,{waitingFor:[typeof error?.code==='string'?error.code:'studio_media_delete_retry'],holders:[]});}
   }
   const after=await repository.readDocument('project');
   return {materials:(after?.value.layerAssetDeletions??[]).filter(row=>row.state==='pending').map(({asset,requestedAt})=>({id:asset.id,name:asset.label,role:asset.role,
    requestedAt,...(tried.get(asset.id)??{})}))};
  },
 };
 return Object.freeze(api);
}
