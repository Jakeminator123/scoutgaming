import {nativeFilmedPlanningMutations} from './presentation-runtime-readiness.mjs';
import * as savedGameDocumentContract from '../../../packages/studio-registry/server/document-contract.mjs';

import {createOperatorStore} from '../../../packages/operators/server/operator-store.mjs';
import {readOperatorLifecycle,isDeletedOperatorLifecycle} from '../../../packages/operators/server/operator-lifecycle.mjs';
import {readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {packageRoomsFor} from '../../../packages/presentation/server/package-rooms.mjs';
import {canonicalStudioJson,StudioStorageError,validateStudioScope,validateRevision} from '../../../packages/studio-registry/server/document-contract.mjs';
import { createSavedGamePolicy } from '../../../packages/presentation/server/saved-game-policy.mjs';
import {isPresentationRoom} from '../../../packages/presentation/contracts/presentation-room.mjs';
import { gameLaneConfiguration } from '../../../packages/presentation/contracts/game-lanes.mjs';
import {isPresentationRoomLaneCompatible} from '../../../packages/presentation/server/frozen-presentation-capture.mjs';
import {operatorAuditContext} from './operator-audit-context.mjs';
import {isStudioRole} from '../../../packages/studio-access/studio-access-policy.mjs';
import {materialTrashPlan} from './material-trash.mjs';

const { validateStudioGameAdministration } = createSavedGamePolicy({ documentContract: savedGameDocumentContract });
const fail=(code='studio_resource_lifecycle_rejected',status=409)=>{throw new StudioStorageError(code,status);};
const exact=(body,fields)=>{if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(',')!==[...fields].sort().join(','))fail('studio_invalid_request',400);};
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(value);
const revision=value=>value===null||Number.isSafeInteger(value)&&value>0;
const same=(a,b)=>canonicalStudioJson(a)===canonicalStudioJson(b);
function lifecycleFor(pack,operatorId){
 const value=readOperatorLifecycle(pack?.branding);
 if(value.rooms.some(entry=>entry.room.operatorId!==operatorId))fail('studio_invalid_resource_lifecycle',503);
 return value;
}
function restoreBlockers({operator,pack,administration,project},entry){
 const blockers=[];
 if(operator.status!=='active')blockers.push('operator_archived');
 if(administration.rooms.some(room=>room.id===entry.room.id))blockers.push('room_identity_in_use');
 const presentation=readPackagePresentation(pack),lane=presentation?.lanes.find(row=>row.id===entry.room.presentationLaneId);
 if(!lane)blockers.push('presentation_not_published');
 const {gameLanes}=gameLaneConfiguration(administration),gameLane=gameLanes.find(row=>row.id===entry.room.gameLaneId);
 if(gameLane&&!same(gameLane,entry.gameLane))blockers.push('playback_configuration_changed');
 if(!gameLane&&gameLanes.length>=32)blockers.push('playback_configuration_limit');
 if(!project?.dealers?.some(row=>row.id===entry.gameLane.dealer))blockers.push('dealer_not_available');
 if(lane&&!isPresentationRoomLaneCompatible(gameLane??entry.gameLane,lane,presentation,entry.room.game??'blackjack'))blockers.push('presentation_incompatible');
 if(administration.rooms.length>=1000)blockers.push('room_limit');
 return blockers;
}
function packageInput(actor,operatorId,pack,branding,lifecycle){return {actor:actor.user,audit:actor.audit??operatorAuditContext(actor),operatorId,
 expectedRevision:pack?.revision??null,lanes:[...(pack?.lanes??[])],games:[...(pack?.games??[])],tables:[...(pack?.tables??[])],branding,...(lifecycle?{lifecycle}:{})};}
export function createResourceLifecycleApi({repository,scope,now=Date.now}={}){
 scope=validateStudioScope(scope);
 if(!repository?.transaction||!repository?.withTransactionClient||!same(repository.scope,scope))fail('studio_storage_unavailable',503);
 const handlers=new Map();
 const trusted=context=>{if(!isStudioRole(context.actor?.role)||!id(context.actor?.accountId??'internal')||typeof context.actor?.user!=='string'||!context.actor.user
  ||!same(validateStudioScope(context.scope),scope))fail('studio_request_rejected',403);};
 const store=client=>createOperatorStore({sql:client,scope,now,transaction:work=>repository.withTransactionClient(work)});
 async function documents(){
  const administrationDocument=await repository.readDocument('administration'),projectDocument=await repository.readDocument('project');
  if(!administrationDocument||!projectDocument)fail('studio_document_missing',503);
  return {administration:validateStudioGameAdministration(administrationDocument.value),administrationRevision:administrationDocument.revision,project:projectDocument.value};
 }
 async function selected(operators,operatorId){
  const operator=await operators.getOperatorById(operatorId);if(!operator)fail('studio_operator_not_found',404);
  const pack=await operators.getCurrentPackage(operatorId),presentation=readPackagePresentation(pack);
  // Native preflight includes this frozen package, not only the mutable draft.
  // Inside the existing transaction this is a coverage check, never HTTP.
  const lifecycle=lifecycleFor(pack,operatorId);
  // A company removed with Ta bort is gone: no restore, room or state change reaches it again.
  if(isDeletedOperatorLifecycle(lifecycle))fail('studio_operator_not_found',404);
  if(presentation&&repository.withMutationContext)await repository.withMutationContext(async()=>{}, [{kind:'presentation-package',value:presentation},...nativeFilmedPlanningMutations(pack)]);
  return {operator,pack,lifecycle};
 }
 const endpoint=(method,action,handler)=>handlers.set(`${method} /admin-app/api/admin/${action}`,async context=>{trusted(context);return repository.transaction(()=>repository.withTransactionClient(async client=>handler(context,await store(client))));});
 endpoint('GET','resource-lifecycle',async(context,operators)=>{
  const saved=await documents(),result={administrationRevision:saved.administrationRevision,operators:[],rooms:[],presentations:[],historyCoverage:'complete'};
  const published=[];
  for(const operator of await operators.listOperators()){
   const pack=await operators.getCurrentPackage(operator.id),lifecycle=lifecycleFor(pack,operator.id),rooms=saved.administration.rooms.filter(room=>isPresentationRoom(room)&&room.operatorId===operator.id);
   if(isDeletedOperatorLifecycle(lifecycle))continue;
   result.operators.push({id:operator.id,slug:operator.slug,name:operator.name,status:operator.status,packageRevision:pack?.revision??null,lanes:[...(pack?.lanes??[])],
    archivedAt:lifecycle.operator?.archivedAt??null,roomCount:rooms.length,archivedRoomCount:lifecycle.rooms.length});
   for(const room of rooms)result.rooms.push({...room,archivedAt:null,packageRevision:pack?.revision??null,published:Boolean(pack?.tables.includes(room.id)),canArchive:Boolean(pack),canRestore:false,restoreBlockers:[]});
   for(const entry of lifecycle.rooms)result.rooms.push({...entry.room,state:'archived',archivedAt:entry.archivedAt,packageRevision:pack.revision,published:false,canArchive:false,
    canRestore:restoreBlockers({...saved,operator,pack},entry).length===0,restoreBlockers:restoreBlockers({...saved,operator,pack},entry)});
   if(pack)published.push({operator,pack});
  }
  let history=[];
  try{history=await repository.listLifecyclePackages();}catch{result.historyCoverage='incomplete';}
  for(const lane of saved.project.lanes??[]){
   result.presentations.push({id:lane.id,label:lane.label,
    rooms:result.rooms.filter(room=>!room.archivedAt&&room.presentationLaneId===lane.id).map(room=>({id:room.id,name:room.name,operatorId:room.operatorId})),
    archivedRooms:result.rooms.filter(room=>room.archivedAt&&room.presentationLaneId===lane.id).map(room=>({id:room.id,name:room.name,operatorId:room.operatorId})),
    publishedTo:published.filter(({pack})=>pack.lanes.includes(lane.id)).map(({operator})=>({id:operator.id,name:operator.name})),
    historicalPackageReferences:result.historyCoverage==='complete'?history.filter(row=>{try{return (typeof row.lanes==='string'?JSON.parse(row.lanes):row.lanes).includes(lane.id);}catch{fail('studio_invalid_resource_lifecycle',503);}}).length:null});
  }
  return result;
 });
 // Ersätt: byter alla aktiva val till en annan fil eller till standardens; originalet blir kvar tills det tas bort.
 for(const action of ['material-replace-check','material-replace'])endpoint('POST',action,async(context,operators)=>{
  const checking=action.endsWith('-check'),body=context.body;
  const useStandard=Object.hasOwn(body??{},'useStandard');
  exact(body,['id',useStandard?'useStandard':'replacementId','expectedRevision',...(!checking?['impactToken']:[])]);
  if(!id(body.id)||(useStandard?body.useStandard!==true:!id(body.replacementId)))fail('studio_invalid_request',400);
  validateRevision(body.expectedRevision);
  const plan=await materialTrashPlan({repository,operators,id:body.id,archived:true,replacementId:body.replacementId,useStandard,expectedRevision:body.expectedRevision,now});
  if(repository.withMutationContext){
   const retained=plan.changes.map(change=>readPackagePresentation(change)).filter(Boolean);
   await repository.withMutationContext(async()=>{},[...retained.map(value=>({kind:'presentation-package',value})),...plan.changes.flatMap(nativeFilmedPlanningMutations)]);
  }
  if(checking)return {impact:plan.impact};
  if(plan.impact.archiveBlocked)fail('studio_material_in_active_round');
  if(typeof body.impactToken!=='string'||body.impactToken!==plan.impact.token)fail('studio_conflict');
  const saved=await repository.saveDealerLifecycle(plan.project,{expectedRevision:body.expectedRevision,actor:context.actor.user});
  if(!same(plan.administration,plan.administrationDocument.value))await repository.saveDocument('administration',{
   value:validateStudioGameAdministration(plan.administration),expectedRevision:plan.administrationDocument.revision,actor:context.actor.user});
  for(const change of plan.changes)await operators.publishPackage({...change,actor:context.actor.user,audit:operatorAuditContext(context.actor)});
  return {ok:true,project:saved.value,impact:plan.impact};
 });
 // Admin och Partnerportalen byter läge med samma kod. Admins väg kontrollerar
 // administrationsdokumentets revision; partnerns väg (partner-table-api.mjs)
 // skickar i stället `guard`, som kontrollerar spelbordets läge (CAS) och
 // bolagets rätt inne i transaktionen, efter att spelbordet visats höra till bolaget.
 async function setRoomState(operators,body,actor,guard=null){
  const saved={...await documents(),...await selected(operators,body.operatorId)};
  if((!guard&&saved.administrationRevision!==body.expectedAdministrationRevision)||(saved.pack?.revision??null)!==body.expectedPackageRevision)fail('studio_conflict');
  const room=saved.administration.rooms.find(row=>row.id===body.roomId);if(!isPresentationRoom(room)||room.operatorId!==body.operatorId)fail('studio_room_not_found',404);
  if(guard)await guard({...saved,room});
  if(body.state==='live'){
   const presentation=readPackagePresentation(saved.pack),gameLane=gameLaneConfiguration(saved.administration).gameLanes.find(row=>row.id===room.gameLaneId);
   if(saved.operator.status!=='active'||!saved.pack?.tables.includes(room.id)||!presentation||!isPresentationRoomLaneCompatible(gameLane,presentation.lanes.find(row=>row.id===room.presentationLaneId),presentation,room.game??'blackjack'))fail('studio_room_activation_blocked');
  }
  room.state=body.state;
  if(!saved.pack?.tables.includes(room.id))fail('studio_room_not_found',404);
  // The settings drafts made on this package stay publishable on the next one.
  if(Array.isArray(saved.administration.roomGameConfigs))saved.administration.roomGameConfigs=saved.administration.roomGameConfigs.map(row=>
   row.operatorId===body.operatorId&&row.basePackageRevision===saved.pack.revision?{...row,basePackageRevision:saved.pack.revision+1}:row);
  const changed=await repository.saveDocument('administration',{value:validateStudioGameAdministration(saved.administration),expectedRevision:saved.administrationRevision,actor:actor.user});
  let pack=saved.pack;
  {
   const input=packageInput(actor,body.operatorId,saved.pack,saved.pack.branding);
   // The journal's package.publish entry names the table and its new state (no DDL).
   pack=await operators.publishPackage({...input,rooms:packageRoomsFor(saved.administration,input),roomState:{roomId:room.id,state:body.state}});
  }
  return {ok:true,room:{...room,archivedAt:null},administrationRevision:changed.revision,packageRevision:pack?.revision??null};
 }
 endpoint('POST','room-state',async(context,operators)=>{
  const body=context.body;exact(body,['operatorId','roomId','state','expectedAdministrationRevision','expectedPackageRevision']);
  if(!id(body.operatorId)||!id(body.roomId)||!['live','pending'].includes(body.state)||!revision(body.expectedPackageRevision))fail('studio_invalid_request',400);
  validateRevision(body.expectedAdministrationRevision);
  return setRoomState(operators,body,context.actor);
 });
 // Partnerportalens väg: anroparen äger transaktionen, sessionen och bolaget.
 return Object.freeze({handlers,
  setRoomState:(operators,body,actor,guard)=>{if(typeof guard!=='function')fail('studio_request_rejected',403);return setRoomState(operators,body,actor,guard);}});
}
