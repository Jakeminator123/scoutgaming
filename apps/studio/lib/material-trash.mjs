import {createHash} from 'node:crypto';
import {validateProject} from '../../../packages/presentation/contracts/studio-model.mjs';
import {compositionLabel} from '../../../packages/navigation/control-flow.mjs';
import {canonicalStudioJson,StudioStorageError} from '../../../packages/studio-registry/server/document-contract.mjs';
import {isPresentationRoom} from '../../../packages/presentation/contracts/presentation-room.mjs';
import {PRESENTATION_PACKAGE_KEY,readPackagePresentation,withPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {packageRoomsFor} from '../../../packages/presentation/server/package-rooms.mjs';
import {EXTENDED_PRESENTATION_FORMAT} from '../../../packages/presentation/server/presentation-storage.mjs';
import {retainAvailableLaneMaterials} from '../../../packages/presentation/contracts/material-availability.mjs';
import {usesMaterial,replaceLaneMaterial,replacePresentationMaterial,replaceMaterialBranding} from './material-replacement.mjs';
import {activeMaterialPins} from './material-active-rounds.mjs';
import {readStandardAppearance} from './standard-appearance.mjs';
import {assertPublishedRoomGameConfig} from '../../../packages/presentation/server/room-game-publication.mjs';
import {isNativeRoomMaterial} from '../../../packages/presentation/contracts/native-room-filmed-planning.mjs';

const fail=(code='studio_material_missing')=>{throw new StudioStorageError(code,409);};
// Background and table rules share one policy shape under `${role}Playback`.
export const materialUsedBy=usesMaterial;
export function changeMaterialTrash(project,{id,archived,replacementId,now=Date.now}){
 const next=structuredClone(project),trash=next.layerAssetTrash??[];
 if(replacementId!==undefined&&!archived)fail('studio_material_replacement_incompatible');
 if(archived){
  const asset=next.layerAssets?.find(row=>row.id===id);if(!asset)fail();
  if(replacementId!==undefined){
   const replacement=next.layerAssets.find(row=>row.id===replacementId);
   if(!replacement||replacement.id===id||replacement.role!==asset.role||!['background','table'].includes(asset.role))fail('studio_material_replacement_incompatible');
   for(const lane of next.lanes??[])replaceLaneMaterial(lane,asset,replacement);
   // Keep the original available to locked game windows. Archiving is a
   // separate request after the authoritative runtime pins have drained.
   return validateProject(next);
  }
  if(trash.some(row=>row.asset.id===id))fail('studio_conflict');
  next.layerAssetTrash=[...trash,{asset,archivedAt:new Date(now()).toISOString()}];
  next.layerAssets=next.layerAssets.filter(row=>row.id!==id);
  for(const lane of [...(next.lanes??[]),...(next.dealerTrash??[]).flatMap(entry=>entry.compositions??[])])retainAvailableLaneMaterials(lane,next.layerAssets);
 }else{
  const entry=trash.find(row=>row.asset.id===id);if(!entry)fail();
  if(next.layerAssets?.some(row=>row.id===id))fail('studio_conflict');
  next.layerAssets=[...(next.layerAssets??[]),entry.asset];next.layerAssetTrash=trash.filter(row=>row.asset.id!==id);
 }
 return validateProject(next);
}

// Read and apply use the same transaction and fresh revisions. The preview
// token binds every publication so a new use cannot slip past confirmation.
export async function materialTrashPlan({repository,operators,id,archived,replacementId,useStandard=false,expectedRevision,now=Date.now}){
 const project=await repository.readDocument('project'),administrationDocument=await repository.readDocument('administration');
 if(!project||!administrationDocument)fail('studio_document_missing');
 if(project.revision!==expectedRevision)fail('studio_conflict');
 const asset=archived?project.value.layerAssets?.find(row=>row.id===id):project.value.layerAssetTrash?.find(row=>row.asset.id===id)?.asset;
 if(!asset)fail();
 let standard=null;
 if(useStandard){
  if(useStandard!==true||!archived||replacementId!==undefined||!project.value.standardAppearance)fail('studio_standard_appearance_unavailable');
  standard=await repository.transaction(()=>repository.withTransactionClient(client=>readStandardAppearance({repository,client,scope:repository.scope,
   reference:project.value.standardAppearance,project:project.value})));
  const layer=standard.presentation.lanes[0].layers[asset.role];
  replacementId=layer?.enabled&&layer.default;
  if(typeof replacementId!=='string'||replacementId===id||!standard.presentation.assets.some(row=>row.id===replacementId&&row.role===asset.role))fail('studio_standard_appearance_unavailable');
 }
 const next=changeMaterialTrash(project.value,{id,archived,replacementId,now});
 const replacement=replacementId===undefined?null:project.value.layerAssets.find(row=>row.id===replacementId);
 const compositions=[...(project.value.lanes??[]),...(project.value.dealerTrash??[]).flatMap(entry=>entry.compositions??[])];
 const affected=archived?compositions.filter(lane=>materialUsedBy(lane,id)||lane.illustration===id):[];
 const entries=[];
 for(const operator of [...await operators.listOperators()].sort((a,b)=>a.id.localeCompare(b.id))){
  const pack=await operators.getCurrentPackage(operator.id),presentation=readPackagePresentation(pack);
  const removed=new Set(archived?(presentation?.lanes??[]).filter(lane=>materialUsedBy(lane,id)).map(lane=>lane.id):[]);
  entries.push({operator,pack,presentation,removed});
 }
 const pins=standard?await activeMaterialPins({repository,entries,assetId:id}):[];
 const administration=structuredClone(administrationDocument.value);
 const rooms=[],changes=[],targetConfigs=[];
 for(const {operator,pack,presentation,removed} of entries){
  if(!pack||!removed.size)continue;
  const selected=administration.rooms.filter(room=>isPresentationRoom(room)&&room.operatorId===operator.id&&removed.has(room.presentationLaneId));
  if(replacement){
   if(standard){
    // The shared presentation hash rotates every configured head. A standard
    // replacement may only touch the reviewed consumer set, never its source
    // company or a configured neighbour that does not use this material.
    const ids=new Set(selected.map(room=>room.id)),published=pack.rooms??[];
    if(operator.id===standard.reference.operatorId||!Array.isArray(pack.rooms)
      ||pack.tables.length!==published.length||new Set(published.map(room=>room.id)).size!==pack.tables.length||published.some(room=>!pack.tables.includes(room.id))
      ||published.filter(room=>removed.has(room.presentationLaneId)).some(room=>!selected.some(row=>sameRoom(row,room)))
      ||selected.some(room=>!published.some(row=>sameRoom(row,room)))
      ||Object.keys(pack.branding.roomGameConfigVersions??{}).some(id=>!ids.has(id)))fail('studio_material_replacement_scope_conflict');
    targetConfigs.push(...await standardTargetConfigurations(repository,operators,pack,selected));
   }
   // Only blackjack's immutable per-window config has a verified cutover.
   // Other games need their own boundary before shared material can be replaced.
   if(selected.some(room=>(room.game??'blackjack')!=='blackjack'))fail('studio_material_replacement_incompatible');
   const replaced=replacePresentationMaterial(presentation,asset,replacement);
   const branding=withPackagePresentation(replaceMaterialBranding(pack.branding,asset,replacement),replaced,{allowExtended:pack.branding[PRESENTATION_PACKAGE_KEY]?.format===EXTENDED_PRESENTATION_FORMAT});
   changes.push({operatorId:operator.id,expectedRevision:pack.revision,lanes:[...pack.lanes],games:[...pack.games],tables:[...pack.tables],branding});
   rooms.push(...selected.map(({id,name})=>({id,name,operatorId:operator.id})));
   continue;
  }
  // Published and pinned packages remain immutable game evidence. Their live
  // presentation filters the current registry; removing decoration leaves the
  // room open and cannot rewrite a hand, adapter or an archived room snapshot.
  rooms.push(...selected.map(({id,name})=>({id,name,operatorId:operator.id})));
 }
 for(const change of changes)change.rooms=packageRoomsFor(administration,change);
 if(standard&&affected.some(lane=>lane.id===standard.reference.presentationLaneId))fail('studio_standard_appearance_unavailable');
 const token=createHash('sha256').update(canonicalStudioJson({scope:repository.scope,id,archived,replacementId:replacementId??null,projectRevision:project.revision,administrationRevision:administrationDocument.revision,
  standard:standard?{reference:standard.reference,mediaPreconditions:standard.mediaPreconditions,targetConfigs}:null,
  pins,packages:entries.map(({operator,pack})=>({id:operator.id,status:operator.status,revision:pack?.revision??null}))})).digest('hex');
 const impact={token,id,archived:replacement?false:archived,archiveBlocked:false,label:asset.label,role:asset.role,
  ...(standard?{standardAppearance:standard.reference,retainedWindows:pins.length}:{}),...(replacement?{replacement:{id:replacement.id,label:replacement.label}}:{}),compositions:affected.filter(lane=>!replacement||(project.value.lanes??[]).includes(lane)).map(lane=>({id:lane.id,label:compositionLabel(lane.label)})),rooms,
  operators:entries.filter(entry=>entry.removed.size).map(({operator})=>({id:operator.id,name:operator.name}))};
 return {impact,project:next,administration,administrationDocument,changes};
}
const sameRoom=(left,right)=>['id','operatorId','presentationLaneId','gameLaneId','state'].every(key=>left[key]===right[key])&&(left.game??'blackjack')===(right.game??'blackjack');
export async function standardTargetConfigurations(repository,operators,pack,rooms){
 const heads=await repository.transaction(()=>repository.withTransactionClient(async client=>(await client.query(`/* studio:material-standard-heads */
  SELECT h.room_id,h.version,c.body FROM croupier_game.shared_table_config_heads h LEFT JOIN croupier_game.shared_table_configs c
  ON c.room_id=h.room_id AND c.version=h.version WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND h.room_id=ANY($3::text[])`,
  [repository.scope.environment,repository.scope.workspaceId,rooms.map(room=>room.id)])).rows));
 const configs=[];
 for(const room of rooms){
  const expected=pack.branding.roomGameConfigVersions?.[room.id],matches=heads.filter(row=>row.room_id===room.id);
  if(expected===undefined){if(matches.length)fail('studio_material_replacement_scope_conflict');continue;}
  if(room.state!=='live'||matches.length!==1||matches[0].version!==expected)fail('studio_material_replacement_scope_conflict');
  let body;try{body=typeof matches[0].body==='string'?JSON.parse(matches[0].body):matches[0].body;}catch{fail('studio_material_replacement_scope_conflict');}
  if(!Number.isSafeInteger(body?.packageRevision)||body.packageRevision<1||body.packageRevision>pack.revision)fail('studio_material_replacement_scope_conflict');
  const source=await operators.getPackage(pack.operatorId,body.packageRevision),oldRoom=source?.rooms===null?room:source?.rooms?.find(row=>row.id===room.id);
  if(!oldRoom||!sameRoom(oldRoom,room)||source.branding?.roomGameConfigVersions?.[room.id]!==expected)fail('studio_material_replacement_scope_conflict');
  assertPublishedRoomGameConfig(body,{version:expected,pack:source,room:oldRoom});
  configs.push({roomId:room.id,configVersion:expected,packageRevision:source.revision,nativeMaterial:isNativeRoomMaterial(body.material)});
 }
 return configs;
}
