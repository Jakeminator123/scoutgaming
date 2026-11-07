import {createHash} from 'node:crypto';
import {canonicalStudioJson,StudioStorageError,validateRevision} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {createOperatorStore} from '../../../../packages/operators/server/operator-store.mjs';
import {readOperatorLifecycle,withOperatorLifecycle} from '../../../../packages/operators/server/operator-lifecycle.mjs';
import {resolveRoomBranding} from '../../../../packages/operators/contracts/branding.mjs';
import {defaultPresentationLane,validateProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {gameLaneConfiguration} from '../../../../packages/presentation/contracts/game-lanes.mjs';
import {isPresentationRoom,roomGame} from '../../../../packages/presentation/contracts/presentation-room.mjs';
import {filmedProfileFor} from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import {mergeFrozenDealerPlayback,withoutFrozenMediaNotes} from '../../../../packages/presentation/contracts/frozen-dealer-playback.mjs';
import {withoutPresentationLanes} from '../../../../packages/presentation/contracts/retained-presentation.mjs';
import {captureFrozenPresentation} from '../../../../packages/presentation/server/frozen-presentation-capture.mjs';
import {readPackagePresentation,withPackagePresentation,resolvePackageRoomDealer,PRESENTATION_PACKAGE_KEY} from '../../../../packages/presentation/server/presentation-package.mjs';
import {EXTENDED_PRESENTATION_FORMAT} from '../../../../packages/presentation/server/presentation-storage.mjs';
import {assertPublishedRoomGameConfig} from '../../../../packages/presentation/server/room-game-publication.mjs';
import {resolveNativeRoomGameMaterial} from '../../../../packages/presentation/server/native-room-game-material.mjs';
import {isNativeRoomMaterial} from '../../../../packages/presentation/contracts/native-room-filmed-planning.mjs';
import {readDealerArchiveImpact} from './dealer-archive-impact.mjs';
import {lifecycleProject} from './dealer-lifecycle.mjs';
import {lanePlan} from '../rooms/presentation-room-api.mjs';
import {nativeFilmedPlanningMutations,DEALER_RETIREMENT_MUTATION,PRESENTATION_RETIREMENT_MUTATION} from '../presentation-runtime-readiness.mjs';
import {operatorAuditContext} from '../operator-audit-context.mjs';

const fail=(code,status=409)=>{throw new StudioStorageError(code,status);};
const same=(a,b)=>canonicalStudioJson(a)===canonicalStudioJson(b);
const uses=(lane,id)=>lane?.dealers?.includes(id)||lane?.layers?.dealer?.allowed?.includes(id);
const contains=(value,id)=>value===id||Boolean(value&&typeof value==='object'&&Object.values(value).some(child=>contains(child,id)));
const code=error=>typeof error?.code==='string'?error.code:'studio_dealer_replacement_incompatible';
const view=room=>({id:room.id,name:room.name,operatorId:room.operatorId});
const readJson=value=>typeof value==='string'?JSON.parse(value):value;
const archivesRecord=(row,dealerId)=>row.classification.dealerId===dealerId&&!row.classification.archived&&!row.deletion;

function changedLane(lane,dealerId,replacementId,mediaIds,retainedChoices=new Map()){
 const next=structuredClone(lane);
 if(uses(next,dealerId)){
  // A room already explicitly using another dealer keeps that exact choice.
  // The schema requires a scene default; take an existing actual room choice,
  // and pin every retained room override below so no room inherits a new one.
  const retained=retainedChoices.get(lane.id)?.filter(id=>next.layers.dealer.allowed.includes(id)).sort()[0];
  if(next.layers.dealer.default===dealerId&&!replacementId&&!retained)return null;
  next.dealers=[...new Set(next.dealers.flatMap(id=>id===dealerId?(replacementId?[replacementId]:[]):[id]))];
  next.layers.dealer.allowed=[...new Set(next.layers.dealer.allowed.flatMap(id=>id===dealerId?(replacementId?[replacementId]:[]):[id]))];
  if(next.layers.dealer.default===dealerId)next.layers.dealer.default=replacementId??retained;
 }
 if(next.idle?.variants)next.idle.variants=next.idle.variants.filter(id=>!mediaIds.has(id));
 return next;
}

function changedPresentation(presentation,dealerId,replacementId,mediaIds,captured,retainedChoices){
 if(!presentation)return null;
 const next=structuredClone(presentation);
 next.lanes=next.lanes.map(lane=>changedLane(lane,dealerId,replacementId,mediaIds,retainedChoices)).filter(Boolean);
 if(!next.lanes.length)return null;
 next.registeredDealers=(next.registeredDealers??[]).filter(row=>row.id!==dealerId);
 if(captured&&next.lanes.some(lane=>uses(lane,replacementId))){
  const candidate=captured.registeredDealers.find(row=>row.id===replacementId),existing=next.registeredDealers.find(row=>row.id===replacementId);
  // A row frozen with media notes and the new capture without them are the same dealer. The playback below
  // takes the new capture, so the row does too: the idle record must equal its playback record.
  if(existing&&!same(withoutFrozenMediaNotes(existing),withoutFrozenMediaNotes(candidate)))fail('studio_dealer_replacement_frozen_conflict');
  next.registeredDealers=existing?next.registeredDealers.map(row=>row.id===replacementId?candidate:row):[...next.registeredDealers,candidate];
  next.playback=mergeFrozenDealerPlayback(presentation,captured,{registeredDealers:next.registeredDealers,
   preservedDealerIds:(presentation.registeredDealers??[]).filter(row=>row.id!==dealerId).map(row=>row.id)});
  next.schemaVersion=3;
 }
 return withoutPresentationLanes(next,[]);
}

function changedBranding(pack,presentation,dealerId,replacementId,removedRestoreIds,removedLaneIds){
 let branding=structuredClone(pack.branding);
 if(branding.dealer===dealerId){if(replacementId)branding.dealer=replacementId;else delete branding.dealer;}
 for(const override of Object.values(branding.roomOverrides??{}))if(override.dealer===dealerId){
  if(replacementId)override.dealer=replacementId;else delete override.dealer;
 }
 if(removedLaneIds.has(branding.lane))delete branding.lane;
 const lifecycle=readOperatorLifecycle(branding);
 lifecycle.rooms=lifecycle.rooms.filter(entry=>!removedRestoreIds.has(entry.room.id));
 for(const id of removedRestoreIds){if(branding.roomOverrides)delete branding.roomOverrides[id];if(branding.roomGameConfigVersions)delete branding.roomGameConfigVersions[id];}
 branding=withOperatorLifecycle(branding,lifecycle);
 if(presentation)return withPackagePresentation(branding,presentation,{allowExtended:pack.branding[PRESENTATION_PACKAGE_KEY]?.format===EXTENDED_PRESENTATION_FORMAT});
 // Partner drafts are partial branding, normally without a presentation.
 // Its absence does not retire an unrelated dealer or scene selection.
 delete branding[PRESENTATION_PACKAGE_KEY];
 return branding;
}

function changedProject(project,dealerId,replacementId,mediaIds,retainedChoices){
 const next=structuredClone(project);
 const dealer=next.dealers.find(row=>row.id===dealerId)??next.dealerTrash?.find(entry=>entry.dealer.id===dealerId)?.dealer;
 const emptyLines=(next.lines.filter(row=>row.dealerId===dealerId).length?next.lines:next.dealerTrash.find(entry=>entry.dealer.id===dealerId).lines)
  .filter(row=>row.dealerId===dealerId).map(line=>({...line,variants:line.variants.filter(variant=>variant.id===line.baselineVariantId).map(variant=>({...variant,videoGenerationId:null}))}));
 next.dealers=next.dealers.filter(row=>row.id!==dealerId);
 next.lines=next.lines.filter(row=>row.dealerId!==dealerId);
 for(const lane of next.lanes??[])if(uses(lane,dealerId))for(const id of retainedChoices.get(lane.id)??[]){
  if(!lane.dealers.includes(id))lane.dealers.push(id);
  if(!lane.layers.dealer.allowed.includes(id))lane.layers.dealer.allowed.push(id);
 }
 next.lanes=(next.lanes??[]).map(lane=>changedLane(lane,dealerId,replacementId,mediaIds,retainedChoices)).filter(Boolean);
 next.dealerTrash=(next.dealerTrash??[]).filter(entry=>entry.dealer.id!==dealerId);
 for(const entry of next.dealerTrash)if(entry.compositions)entry.compositions=entry.compositions.map(lane=>changedLane(lane,dealerId,replacementId,mediaIds,retainedChoices)).filter(Boolean);
 // Keep a visible catalogue identity for the separately authorized physical
 // deletion workflow, with no saved speech, profile, lane or media restoration.
 next.dealerTrash.push({schemaVersion:2,dealer:{id:dealer.id,label:dealer.label},lines:emptyLines,idlePolicy:null,compositions:[],activeMediaIds:[],archivedAt:new Date().toISOString()});
 if(next.dealerSets)next.dealerSets=next.dealerSets.filter(row=>row.dealerId!==dealerId);
 if(next.dealerIdlePolicies)next.dealerIdlePolicies=next.dealerIdlePolicies.filter(row=>row.dealerId!==dealerId);
 if(next.mediaPolicy)next.mediaPolicy=next.mediaPolicy.map(row=>({...row,variants:row.variants.filter(variant=>!mediaIds.has(variant.videoId))})).filter(row=>row.variants.length);
 if(next.idlePolicy&&[...mediaIds].some(id=>contains(next.idlePolicy,id)))delete next.idlePolicy;
 validateProject(next,{allowIncompatibleAnimations:true});
 return next;
}

function captureReplacement(context,dealerId,inventory){
 if(!filmedProfileFor(dealerId,{project:context.projectDocument.value}))fail('studio_dealer_replacement_profile_missing');
 const project=structuredClone(context.projectDocument.value),lane={...defaultPresentationLane(dealerId),id:'retirement-candidate'};
 project.lanes=[lane];delete project.standardAppearance;
 return captureFrozenPresentation({snapshot:{projectDocument:{...context.projectDocument,value:project},
  administrationDocument:context.administrationDocument,mediaRows:context.records},selectedLaneIds:[lane.id],inventory,requiredIdleDealerIds:[dealerId]}).presentation;
}

async function readContext(repository,{dealerId,expectedRevision}){
 const projectDocument=await repository.readDocument('project'),administrationDocument=await repository.readDocument('administration');
 if(!projectDocument||projectDocument.revision!==expectedRevision)fail('studio_conflict');
 if(!administrationDocument)fail('studio_document_missing',503);
 const dealer=projectDocument.value.dealers.find(row=>row.id===dealerId)??projectDocument.value.dealerTrash?.find(entry=>entry.dealer.id===dealerId)?.dealer;
 if(!dealer)fail('studio_dealer_missing');
 const records=await repository.listMedia({limit:5000}),mediaIds=new Set(records.filter(row=>row.classification.dealerId===dealerId).map(row=>row.id));
 return repository.withTransactionClient(async client=>{
  const store=await createOperatorStore({sql:client,scope:repository.scope,transaction:work=>repository.withTransactionClient(work)}),entries=[];
  for(const operator of [...await store.listOperators()].sort((a,b)=>a.id.localeCompare(b.id))){
   const pack=await store.getCurrentPackage(operator.id);
   entries.push({operator,pack,presentation:readPackagePresentation(pack),draft:await store.getBrandingDraft(operator.id)});
  }
  const pins=[];
  for(const entry of entries)if(!same(entry.pack,await store.getCurrentPackage(entry.operator.id))||!same(entry.draft,await store.getBrandingDraft(entry.operator.id)))fail('studio_conflict');
  for(const entry of entries)if(entry.draft){
   entry.draftRetainsDealer=false;
   for(const revision of new Set([entry.draft.basePackageRevision,entry.draft.sourcePackageRevision].filter(Number.isSafeInteger))){
    const source=await store.getPackage(entry.operator.id,revision);if(!source)fail('studio_dealer_retirement_scope_conflict');
    const presentation=readPackagePresentation(source);
    if(presentation?.lanes.some(lane=>uses(lane,dealerId))||source.branding.dealer===dealerId
     ||Object.values(source.branding.roomOverrides??{}).some(row=>row.dealer===dealerId)
     ||readOperatorLifecycle(source.branding).rooms.some(row=>row.gameLane.dealer===dealerId))entry.draftRetainsDealer=true;
   }
  }
  const rooms=[],restoreRooms=[],configs=[];
  for(const entry of entries){
   const {pack,presentation,operator}=entry;if(!pack)continue;
   for(const room of pack.rooms??[]){
    if(resolvePackageRoomDealer(pack,room,presentation)!==dealerId)continue;
    if(!isPresentationRoom(room)||!administrationDocument.value.rooms.some(row=>same(row,room)))fail('studio_dealer_retirement_scope_conflict');
    rooms.push(room);
    const rows=(await client.query(`/* studio:dealer-retirement-head */ SELECT h.version,c.body FROM croupier_game.shared_table_config_heads h
      LEFT JOIN croupier_game.shared_table_configs c ON c.room_id=h.room_id AND c.version=h.version
      WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND h.room_id=$3`,[repository.scope.environment,repository.scope.workspaceId,room.id])).rows;
    const version=pack.branding.roomGameConfigVersions?.[room.id];
    if(rows.length!==1||rows[0].version!==version)fail('studio_dealer_retirement_config_missing');
    const body=readJson(rows[0].body),source=await store.getPackage(operator.id,body.packageRevision),sourceRoom=source?.rooms?.find(row=>row.id===room.id);
    if(!sourceRoom||sourceRoom.operatorId!==operator.id)fail('studio_dealer_retirement_scope_conflict');
    assertPublishedRoomGameConfig(body,{version,pack:source,room:sourceRoom});configs.push(body);
   }
   for(const archived of readOperatorLifecycle(pack.branding).rooms){
    const source=await store.getPackage(operator.id,archived.sourcePackageRevision),sourceRoom=source?.rooms?.find(row=>row.id===archived.room.id);
    if(!sourceRoom||sourceRoom.operatorId!==operator.id)fail('studio_dealer_retirement_scope_conflict');
    if(resolvePackageRoomDealer(source,sourceRoom)===dealerId||archived.gameLane.dealer===dealerId)restoreRooms.push(archived.room);
   }
  }
  return {projectDocument,administrationDocument,dealer,records,mediaIds,entries,pins,rooms,restoreRooms,configs};
 });
}

function candidatePlan(context,{dealerId,replacementDealerId,inventory}){
 const {projectDocument,administrationDocument,mediaIds,rooms,restoreRooms,entries,configs}=context;
 if(rooms.length&&!replacementDealerId)fail('studio_dealer_replacement_required');
 const captured=replacementDealerId?captureReplacement(context,replacementDealerId,inventory):null;
 let administration=structuredClone(administrationDocument.value);
 const changes=[],draftChanges=[],removedRestoreIds=new Set(restoreRooms.map(room=>room.id));
 const retainedChoices=new Map();
 for(const {pack,presentation} of entries)for(const room of pack?.rooms??[]){
  const selected=resolvePackageRoomDealer(pack,room,presentation);
  if(selected&&selected!==dealerId)retainedChoices.set(room.presentationLaneId,[...new Set([...(retainedChoices.get(room.presentationLaneId)??[]),selected])]);
 }
 for(const {operator,pack,presentation,draft,draftRetainsDealer} of entries){
  if(!pack)continue;
  const affected=rooms.filter(room=>room.operatorId===operator.id);
  for(const room of affected){
   const lane=presentation?.lanes.find(row=>row.id===room.presentationLaneId);
   if(roomGame(room)!=='blackjack'||!['live','pending'].includes(room.state))fail('studio_dealer_replacement_room_incompatible');
   if(!lane)fail('studio_dealer_retirement_scope_conflict');
   if(!presentation.registeredDealers?.some(row=>row.id===replacementDealerId))fail('studio_dealer_replacement_incompatible');
   const selected=resolveRoomBranding({lane:presentation.lanes[0].id,...pack.branding},room.id,lane.id);
   const table=selected.table??lane.layers.table.default;
   if(table&&!lane.composition?.blackjackTables?.some(row=>row.tableId===table))fail('studio_dealer_replacement_calibration_missing');
  }
  const nextPresentation=changedPresentation(presentation,dealerId,replacementDealerId,mediaIds,captured,retainedChoices);
  const removedLaneIds=new Set((presentation?.lanes??[]).filter(lane=>!nextPresentation?.lanes.some(row=>row.id===lane.id)).map(lane=>lane.id));
  const branding=changedBranding(pack,nextPresentation,dealerId,replacementDealerId,removedRestoreIds,removedLaneIds);
  for(const room of pack.rooms??[]){
   const selected=resolvePackageRoomDealer(pack,room,presentation);
   if(selected&&selected!==dealerId&&uses(presentation?.lanes.find(lane=>lane.id===room.presentationLaneId),dealerId)){
    branding.roomOverrides??={};branding.roomOverrides[room.id]={...(branding.roomOverrides[room.id]??{}),dealer:selected};
    if(gameLaneConfiguration(administration).gameLanes.find(lane=>lane.id===room.gameLaneId)?.dealer===dealerId){
     const lane=structuredClone(nextPresentation.lanes.find(lane=>lane.id===room.presentationLaneId));lane.layers.dealer.default=selected;
     const adapter=lanePlan(lane,administration,nextPresentation);administration=adapter.administration;
     administration.rooms.find(row=>row.id===room.id).gameLaneId=adapter.lane.id;
    }
   }
  }
  if(pack.rooms?.some(room=>!nextPresentation?.lanes.some(lane=>lane.id===room.presentationLaneId)))fail('studio_dealer_replacement_required');
  for(const room of affected){
   const lane=nextPresentation.lanes.find(row=>row.id===room.presentationLaneId),selected=structuredClone(lane);
   selected.layers.dealer.default=replacementDealerId;
   const adapter=lanePlan(selected,administration,nextPresentation);administration=adapter.administration;
   administration.rooms.find(row=>row.id===room.id).gameLaneId=adapter.lane.id;
   branding.roomOverrides??={};branding.roomOverrides[room.id]={...(branding.roomOverrides[room.id]??{}),dealer:replacementDealerId};
  }
  const nextRooms=(pack.rooms??[]).map(room=>structuredClone(administration.rooms.find(row=>row.id===room.id)??room));
  const change={operatorId:operator.id,expectedRevision:pack.revision,lanes:nextPresentation?.lanes.map(lane=>lane.id)??[],games:pack.games,tables:pack.tables,rooms:nextRooms,branding,
   ...(restoreRooms.some(room=>room.operatorId===operator.id)?{lifecycle:{resourceType:'room',resourceId:restoreRooms.find(room=>room.operatorId===operator.id).id,archived:true,deleted:true}}:{})};
  for(const room of affected){
   const config=configs.find(row=>row.roomId===room.id);if(!isNativeRoomMaterial(config.material))fail('studio_dealer_replacement_material_incompatible');
   resolveNativeRoomGameMaterial({package:{...change,revision:pack.revision+1},room:{...nextRooms.find(row=>row.id===room.id),state:'live'},language:config.language},
    {version:captured.registeredDealers.find(row=>row.id===replacementDealerId).filmedProfile?2:config.material.film?2:1});
  }
  if(!same(pack.branding,branding)||!same(pack.rooms??[],nextRooms))changes.push(change);
  if(draft){
   const draftPack={...pack,branding:draft.branding},draftPresentation=readPackagePresentation(draftPack);
   const nextDraftPresentation=changedPresentation(draftPresentation,dealerId,replacementDealerId,mediaIds,captured,retainedChoices);
   const removedDraftLaneIds=new Set([...removedLaneIds,...(draftPresentation?.lanes??[]).filter(lane=>!nextDraftPresentation?.lanes.some(row=>row.id===lane.id)).map(lane=>lane.id)]);
   const nextBranding=changedBranding(draftPack,nextDraftPresentation,dealerId,replacementDealerId,removedRestoreIds,removedDraftLaneIds);
   // Rebase even a clean/published draft when its old base or restoration source
   // would otherwise keep the retired dealer's immutable package reachable.
   if(changes.some(row=>row.operatorId===operator.id)||!same(draft.branding,nextBranding)||draftRetainsDealer)
    draftChanges.push({operatorId:operator.id,expectedPackageRevision:pack.revision,expectedDraftRevision:draft.revision,branding:nextBranding});
  }
 }
 const config=gameLaneConfiguration(administration),used=new Set(administration.rooms.filter(isPresentationRoom).map(room=>room.gameLaneId));
 administration.gameLanes=config.gameLanes.filter(lane=>lane.dealer!==dealerId||used.has(lane.id));
 if(administration.gameLanes.some(lane=>lane.dealer===dealerId))fail('studio_dealer_retirement_scope_conflict');
 administration.gameLane=administration.gameLanes.some(lane=>lane.id===config.gameLane)?config.gameLane:null;
 if(administration.tiers&&Object.values(administration.tiers).includes(dealerId)){
  if(Object.values(administration.tiers).some(id=>id!==dealerId)||administration.rooms.some(room=>!isPresentationRoom(room)))fail('studio_dealer_retirement_scope_conflict');
  delete administration.tiers;
 }
 const project=changedProject(projectDocument.value,dealerId,replacementDealerId,mediaIds,retainedChoices);
 if(project.standardAppearance&&!project.lanes.some(lane=>lane.id===project.standardAppearance.presentationLaneId))fail('studio_dealer_retirement_standard_in_use');
 return {project,administration,changes,draftChanges};
}

export async function dealerRetirementPlan({repository,inventory,includeReplacements=true,...input}){
 validateRevision(input.expectedRevision);
 if(!input.replacementDealerId)return repository.transaction(async()=>{
  const projectDocument=await repository.readDocument('project');
  if(!projectDocument||projectDocument.revision!==input.expectedRevision)fail('studio_conflict');
  const active=projectDocument.value.dealers.some(row=>row.id===input.dealerId);
  if(!active&&!projectDocument.value.dealerTrash?.some(entry=>entry.dealer.id===input.dealerId))fail('studio_dealer_missing');
  const archived=active?await readDealerArchiveImpact({repository,dealerId:input.dealerId,expectedRevision:input.expectedRevision}):null;
  const records=archived?.records??await repository.listMedia({limit:5000}),administrationDocument=archived?.administrationDocument??await repository.readDocument('administration')??{revision:null,value:{rooms:[]}};
  const impact=archived?.impact??{dealerId:input.dealerId,mediaCount:records.filter(row=>row.classification.dealerId===input.dealerId).length,rooms:[],compositions:[],operators:[],
   token:createHash('sha256').update(canonicalStudioJson({scope:repository.scope,...input,revision:projectDocument.revision,media:records.map(row=>({id:row.id,revision:row.revision}))})).digest('hex')};
  return {projectDocument,records,administrationDocument,administration:administrationDocument.value,
   project:active?lifecycleProject(projectDocument.value,{dealerId:input.dealerId,archived:true,records}):projectDocument.value,
   rooms:impact.rooms,changes:[],draftChanges:[],impact:{...impact,restoreRooms:[],drafts:[],replacements:[],replacementRequired:false,blockers:[],retainedWindows:0,physicalDeletion:false}};
 });
 return repository.transaction(async()=>{
  const context=await readContext(repository,input),replacements=[],candidatePlans=new Map();
  for(const candidate of includeReplacements?context.projectDocument.value.dealers.filter(row=>row.id!==input.dealerId):[]){
   let blockers=[];try{candidatePlans.set(candidate.id,candidatePlan(context,{...input,replacementDealerId:candidate.id,inventory}));}catch(error){blockers=[code(error)];}
   replacements.push({id:candidate.id,label:candidate.label,compatible:!blockers.length,blockers});
  }
  let plan=null,blockers=[];
  try{plan=candidatePlans.get(input.replacementDealerId)??candidatePlan(context,{...input,inventory});}catch(error){blockers.push(code(error));}
  const fingerprint={scope:repository.scope,...input,project:context.projectDocument.revision,administration:context.administrationDocument.revision,
   media:context.records.map(row=>({id:row.id,revision:row.revision})),packages:context.entries.map(({operator,pack,draft})=>({id:operator.id,status:operator.status,package:pack?.revision??null,draft:draft?.revision??null})),pins:context.pins,configs:context.configs};
  const impact={token:createHash('sha256').update(canonicalStudioJson(fingerprint)).digest('hex'),dealerId:input.dealerId,
   mediaCount:context.records.filter(row=>row.classification.dealerId===input.dealerId&&row.deletion?.state!=='deleted').length,
   rooms:context.rooms.map(view),restoreRooms:context.restoreRooms.map(view),drafts:(plan?.draftChanges??[]).map(row=>({operatorId:row.operatorId})),replacements,
   compositions:(context.projectDocument.value.lanes??[]).filter(lane=>uses(lane,input.dealerId)).map(({id,label})=>({id,label})),
   operators:context.entries.filter(({pack,operator})=>plan?.changes.some(row=>row.operatorId===operator.id)||pack&&readPackagePresentation(pack)?.registeredDealers?.some(row=>row.id===input.dealerId)).map(({operator})=>({id:operator.id,name:operator.name})),
   replacementRequired:context.rooms.length>0,blockers:[...new Set(blockers)],retainedWindows:context.pins.length,physicalDeletion:false};
  return {...plan,...context,impact};
 });
}

// Ta bort (Q7) without a replacement: the tables whose published version shows this dealer (they need a
// replacement, as for Avveckla) and which other dealers would fit. The tables are read from the packages
// alone; the candidates need the full retirement read, whose refusal only leaves the list empty.
export async function dealerReplacementNeed({repository,inventory,dealerId,expectedRevision,includeReplacements=true}){
 validateRevision(expectedRevision);
 const rooms=await repository.transaction(()=>repository.withTransactionClient(async client=>{
  const store=await createOperatorStore({sql:client,scope:repository.scope,transaction:work=>repository.withTransactionClient(work)}),found=[];
  for(const operator of [...await store.listOperators()].sort((a,b)=>a.id.localeCompare(b.id))){
   const pack=await store.getCurrentPackage(operator.id);if(!pack)continue;
   const presentation=readPackagePresentation(pack);
   for(const room of pack.rooms??[])if(resolvePackageRoomDealer(pack,room,presentation)===dealerId)found.push(view(room));
  }
  return found;
 }));
 if(!rooms.length||!includeReplacements)return {rooms,replacements:[]};
 let replacements=[],replacementsUnavailable=null;
 try{
  replacements=await repository.transaction(async()=>{
   const context=await readContext(repository,{dealerId,expectedRevision}),rows=[];
   for(const candidate of context.projectDocument.value.dealers.filter(row=>row.id!==dealerId)){
    let blockers=[];try{candidatePlan(context,{dealerId,expectedRevision,replacementDealerId:candidate.id,inventory});}catch(error){blockers=[code(error)];}
    rows.push({id:candidate.id,label:candidate.label,compatible:!blockers.length,blockers});
   }
   return rows;
  });
 }catch(error){if(error?.code==='studio_conflict'||!(error instanceof StudioStorageError)||error.statusCode>=500)throw error;replacementsUnavailable=error.code;}
 return {rooms,replacements,...(replacementsUnavailable?{replacementsUnavailable}:{})};
}

function request(body,apply){
 const keys=['dealerId','expectedRevision','replacementDealerId',...(apply?['impactToken','discardRestore']:[])].sort().join(',');
 if(!body||Object.keys(body).sort().join(',')!==keys||typeof body.dealerId!=='string'||!(/^[a-z0-9-]{1,40}$/).test(body.dealerId)
  ||body.replacementDealerId!==null&&(typeof body.replacementDealerId!=='string'||body.replacementDealerId===body.dealerId)
  ||apply&&(typeof body.discardRestore!=='boolean'||typeof body.impactToken!=='string'||!(/^[a-f0-9]{64}$/).test(body.impactToken)))fail('studio_invalid_request',400);
 validateRevision(body.expectedRevision);
 return {dealerId:body.dealerId,expectedRevision:body.expectedRevision,replacementDealerId:body.replacementDealerId};
}
export async function checkDealerRetirement({repository,videoRegistry,body}){
 const input=request(body,false),inventory=await videoRegistry();
 return {impact:(await dealerRetirementPlan({repository,inventory,...input})).impact};
}
export async function retireDealer({repository,videoRegistry,mutationTransaction,stillAuthorized,body}){
 const input=request(body,true),inventory=await videoRegistry(),before=await dealerRetirementPlan({repository,inventory,includeReplacements:false,...input});
 if(before.impact.token!==body.impactToken)fail('studio_conflict');
 if(before.impact.blockers.length)fail(before.impact.blockers[0]);
 if(before.impact.restoreRooms.length&&!body.discardRestore)fail('studio_dealer_retirement_restore_confirmation');
 const descriptors=[PRESENTATION_RETIREMENT_MUTATION,DEALER_RETIREMENT_MUTATION,{kind:'dealer-archive',value:before.project},{kind:'project',value:before.project},{kind:'administration',value:before.administration},
  ...before.records.filter(row=>archivesRecord(row,input.dealerId)).map(row=>({metadata:{...row.classification,archived:true}})),
  ...before.changes.flatMap(change=>[...nativeFilmedPlanningMutations(change),...(readPackagePresentation(change)?[{kind:'presentation-package',value:readPackagePresentation(change)}]:[])])];
 return mutationTransaction(()=>repository.transaction(async()=>{
  const actor=await stillAuthorized(),plan=await dealerRetirementPlan({repository,inventory,includeReplacements:false,...input});
  if(plan.impact.token!==body.impactToken)fail('studio_conflict');
  if(plan.impact.blockers.length)fail(plan.impact.blockers[0]);
  if(repository.withMutationContext)await repository.withMutationContext(async()=>{},descriptors);
  await repository.withTransactionClient(async client=>{
   const store=await createOperatorStore({sql:client,scope:repository.scope,transaction:work=>repository.withTransactionClient(work)}),audit=operatorAuditContext({user:actor,role:'admin'});
   for(const change of plan.draftChanges)await store.saveBrandingDraft({...change,actor,audit});
   if(!same(plan.administration,plan.administrationDocument.value))await repository.saveDocument('administration',{value:plan.administration,expectedRevision:plan.administrationDocument.revision,actor});
   for(const change of plan.changes){
    const published=await store.publishDealerRetirementPackage({...change,actor,audit},input.dealerId),standard=plan.project.standardAppearance;
    if(standard?.operatorId===published.operatorId&&plan.rooms.some(room=>room.id===standard.roomId)){
     const configVersion=published.branding.roomGameConfigVersions?.[standard.roomId];
     if(typeof configVersion!=='string')fail('studio_dealer_retirement_config_missing');
     plan.project.standardAppearance={...standard,packageRevision:published.revision,configVersion};
    }
   }
  });
  const saved=await repository.saveDealerRetirement(plan.project,{expectedRevision:input.expectedRevision,actor});
  // Metadata only. Retained-bank/deletion records and provider/session journals
  // keep their exact evidence; neither this action nor its preflight deletes bytes.
  for(const row of plan.records)if(archivesRecord(row,input.dealerId))
   await repository.classifyMedia(row.id,{sha256:row.sha256,expectedRevision:row.revision,metadata:{...row.classification,archived:true},actor});
  return {project:saved.value,impact:plan.impact};
 }),{presentationMutation:descriptors});
}
