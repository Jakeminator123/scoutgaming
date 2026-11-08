// Gammalt arkiverat läge för prov: ett spelbord eller ett bolag som arkiverades innan Ta bort fanns.
// Ändpunkterna room-lifecycle och operator-lifecycle är borttagna; provet skriver samma läge direkt i lagret
// (administrationsdokumentet och bolagets paket med livscykelmarkören), utan HTTP, behörighet eller CAS, men med
// samma vägran (inget presentationsbord, redan arkiverat) och samma revisionskontext som den borttagna vägen.
import * as savedGameDocumentContract from '../../../../packages/studio-registry/server/document-contract.mjs';
import {createSavedGamePolicy} from '../../../../packages/presentation/server/saved-game-policy.mjs';
import {gameLaneConfiguration} from '../../../../packages/presentation/contracts/game-lanes.mjs';
import {packageRoomsFor} from '../../../../packages/presentation/server/package-rooms.mjs';
import {readOperatorLifecycle,withOperatorLifecycle} from '../../../../packages/operators/server/operator-lifecycle.mjs';
import {createOperatorStore} from '../../../../packages/operators/server/operator-store.mjs';
import {isPresentationRoom} from '../../../../packages/presentation/contracts/presentation-room.mjs';
import {operatorAuditContext} from '../../lib/operator-audit-context.mjs';

const {validateStudioGameAdministration}=createSavedGamePolicy({documentContract:savedGameDocumentContract});
// The administration document and the package are written in one transaction, as the room table requires.
const inStore=(repository,now,work)=>repository.transaction(()=>repository.withTransactionClient(async client=>
 work(await createOperatorStore({sql:client,scope:repository.scope,now,transaction:fn=>repository.withTransactionClient(fn)}))));

// The removed routes wrote as internal staff (operatorAuditContext of the Admin actor), not as the system.
function packageInput(operatorId,pack,branding,lifecycle,actor){
 return {actor,audit:operatorAuditContext({user:actor,role:'admin'}),operatorId,expectedRevision:pack?.revision??null,lanes:[...(pack?.lanes??[])],games:[...(pack?.games??[])],tables:[...(pack?.tables??[])],branding,lifecycle};
}
// Takes the operator's rooms out of administration (and their generated playback entries) and records them in the lifecycle.
function detachRooms(administration,rooms,lifecycle,archivedAt,pack){
 const config=gameLaneConfiguration(administration);
 for(const room of rooms){
  const gameLane=config.gameLanes.find(row=>row.id===room.gameLaneId);
  if(!isPresentationRoom(room))throw new Error('fixture: not a presentation room');
  if(!gameLane||!pack)throw new Error('fixture: room has no playback configuration or package');
  if(lifecycle.rooms.some(entry=>entry.room.id===room.id))throw new Error('fixture: room is already archived');
  lifecycle.rooms.push({archivedAt,room:structuredClone(room),gameLane:structuredClone(gameLane),sourcePackageRevision:pack.revision});
 }
 const ids=new Set(rooms.map(room=>room.id)),adapters=new Set(rooms.map(room=>room.gameLaneId));
 administration.rooms=administration.rooms.filter(room=>!ids.has(room.id));
 administration.gameLanes=config.gameLanes.filter(lane=>!adapters.has(lane.id)||!lane.id.startsWith('room-lane-')||administration.rooms.some(room=>room.gameLaneId===lane.id));
 administration.gameLane=administration.gameLanes.some(lane=>lane.id===config.gameLane)?config.gameLane:administration.gameLanes[0]?.id??null;
 return ids;
}

export function archiveRoomInStore({repository,operatorId,roomId,now=Date.now,actor='fixture'}){return inStore(repository,now,async operators=>{
 const saved=await repository.readDocument('administration'),administration=structuredClone(saved.value);
 const pack=await operators.getCurrentPackage(operatorId),lifecycle=readOperatorLifecycle(pack?.branding);
 const room=administration.rooms.find(row=>row.id===roomId&&row.operatorId===operatorId);
 if(!room)throw new Error('fixture: room not found');
 const ids=detachRooms(administration,[room],lifecycle,new Date(now()).toISOString(),pack);
 const branding=structuredClone(pack.branding??{});if(branding.roomOverrides)delete branding.roomOverrides[roomId];
 const input=packageInput(operatorId,pack,withOperatorLifecycle(branding,lifecycle),{resourceType:'room',resourceId:roomId,archived:true},actor);
 input.tables=input.tables.filter(id=>!ids.has(id));input.rooms=packageRoomsFor(administration,input);
 const document=await repository.saveDocument('administration',{value:validateStudioGameAdministration(administration),expectedRevision:saved.revision,actor});
 const published=await operators.publishPackage(input);
 return {administrationRevision:document.revision,packageRevision:published.revision};
});}

export function archiveOperatorInStore({repository,operatorId,now=Date.now,actor='fixture'}){return inStore(repository,now,async operators=>{
 const saved=await repository.readDocument('administration'),administration=structuredClone(saved.value);
 const operator=await operators.getOperatorById(operatorId),pack=await operators.getCurrentPackage(operatorId),lifecycle=readOperatorLifecycle(pack?.branding);
 if(!operator||operator.status!=='active'||lifecycle.operator!==null)throw new Error('fixture: operator is not active');
 const archivedAt=new Date(now()).toISOString();lifecycle.operator={archivedAt};
 const rooms=administration.rooms.filter(room=>room.operatorId===operatorId);
 const ids=detachRooms(administration,rooms,lifecycle,archivedAt,pack);
 const branding=structuredClone(pack?.branding??{});if(branding.roomOverrides)for(const id of ids)delete branding.roomOverrides[id];
 const input=packageInput(operatorId,pack,withOperatorLifecycle(branding,lifecycle),{resourceType:'operator',resourceId:operatorId,archived:true},actor);
 input.tables=input.tables.filter(id=>!ids.has(id));input.rooms=packageRoomsFor(saved.value,input);
 let administrationRevision=saved.revision;
 if(rooms.length)administrationRevision=(await repository.saveDocument('administration',{value:validateStudioGameAdministration(administration),expectedRevision:saved.revision,actor})).revision;
 const changed=await operators.changeOperatorStatus({...input,status:'suspended',expectedStatus:operator.status});
 return {administrationRevision,packageRevision:changed.package.revision};
});}
