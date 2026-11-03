import {StudioStorageError} from '../../../packages/studio-registry/server/document-contract.mjs';
import {createOperatorStore} from '../../../packages/operators/server/operator-store.mjs';
import {readOperatorLifecycle} from '../../../packages/operators/server/operator-lifecycle.mjs';
import {readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {roomGameLockKeys,assertPublishedRoomGameConfig} from '../../../packages/presentation/server/room-game-publication.mjs';

const fail=()=>{throw new StudioStorageError('studio_material_pin_coverage_incomplete',503);};
const json=value=>{try{return typeof value==='string'?JSON.parse(value):value;}catch{fail();}};

// Only the actual room state pins a config. Merely saved historical configs do
// not count. Room locks are the same ones used by the engine and publication;
// apply holds them until its surrounding lifecycle transaction commits.
export async function activeMaterialPins({repository,entries,assetId,compositionId,dealerId,roomIds=[]}){
 const affectedRooms=new Set(roomIds);
 const params=[repository.scope.environment,repository.scope.workspaceId];
 if(entries.some(({pack})=>pack?.games.includes('blackjack')&&pack.tables.length&&!Array.isArray(pack.rooms)))fail();
 // Pausing a room/company does not drain its locked game state. Preserve the
 // original for resumption until the actual state has advanced to new material.
 const seen=new Set();
 const rooms=entries.flatMap(({operator,pack})=>[
  ...(pack?.rooms??[]).map(room=>({room,operator,pack,archived:null})),
  ...readOperatorLifecycle(pack?.branding).rooms.map(archived=>({room:archived.room,operator,pack,archived})),
 ]).map(entry=>{
  const {room,operator,pack,archived}=entry;
  if(room.operatorId!==operator.id||seen.has(room.id)||archived&&archived.sourcePackageRevision>pack.revision)fail();
  seen.add(room.id);return entry;
 })
  .sort((a,b)=>a.room.id.localeCompare(b.room.id));
 return repository.transaction(()=>repository.withTransactionClient(async client=>{
  const operators=await createOperatorStore({sql:client,scope:repository.scope,transaction:work=>repository.withTransactionClient(work)}),pins=[];
  // Scope lock is held by repository.transaction. Lock every affected operator
  // before any room, matching publication's scope -> operator -> room order.
  for(const {operator} of [...entries].sort((a,b)=>a.operator.id.localeCompare(b.operator.id))){
   const locked=await client.query(`/* operator-store:lock-operator */ SELECT environment_id,workspace_id,operator_id
    FROM croupier_studio.operators WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 FOR UPDATE`,[...params,operator.id]);
   if(locked.rows?.length!==1)fail();
  }
  // A persistent window can outlive both today's rooms and lifecycle metadata.
  // Historical membership proves scoped ownership only; an actual game row is
  // required, so unrelated saved packages never become material consumers.
  const persisted=await client.query(`/* studio:material-persisted-rooms */ SELECT DISTINCT r.room_id,p.operator_id
   FROM croupier_game.shared_table_rooms r JOIN croupier_studio.operator_packages p
   ON p.environment_id=$1 AND p.workspace_id=$2 AND p.tables::jsonb ? r.room_id
   ORDER BY r.room_id,p.operator_id LIMIT 10001`,params);
  if(!Array.isArray(persisted.rows)||persisted.rows.length>10000)fail();
  const byRoom=new Map(rooms.map(entry=>[entry.room.id,entry])),byOperator=new Map(entries.map(entry=>[entry.operator.id,entry]));
  for(const row of persisted.rows){
   const entry=byOperator.get(row.operator_id),known=byRoom.get(row.room_id);
   if(!entry?.pack||typeof row.room_id!=='string'||!row.room_id||known&&known.operator.id!==row.operator_id)fail();
   if(!known)byRoom.set(row.room_id,{room:{id:row.room_id},operator:entry.operator,pack:entry.pack,archived:null,historical:true});
  }
  for(const {room,operator,pack,archived,historical} of [...byRoom.values()].sort((a,b)=>a.room.id.localeCompare(b.room.id))){
   await client.query(`/* studio:material-round-lock */ SELECT pg_advisory_xact_lock($3::integer,$4::integer)
    WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`,[...params,...roomGameLockKeys(room.id)]);
   const result=await client.query(`/* studio:material-round-state */ SELECT r.body AS room_body,c.body AS config_body
    FROM croupier_game.shared_table_rooms r LEFT JOIN croupier_game.shared_table_configs c
    ON c.room_id=r.room_id AND c.version=r.body::jsonb->>'configVersion'
    WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND r.room_id=$3`,[...params,room.id]);
   if(!Array.isArray(result.rows)||result.rows.length>1)fail();
   if(!result.rows.length)continue;
   if((room.game??'blackjack')!=='blackjack')fail();
   const state=json(result.rows[0].room_body),config=json(result.rows[0].config_body);
   if(state?.roomId!==room.id||typeof state.configVersion!=='string'||!config||config.configVersion!==state.configVersion
    ||config.roomId!==room.id||config.operatorId!==operator.id||!Number.isSafeInteger(config.packageRevision)
    ||config.packageRevision<1||config.packageRevision>(archived?.sourcePackageRevision??pack.revision))fail();
   // Normal archive moves rooms to lifecycle.rooms. Its saved package proves
   // scoped ownership; only the actual engine state above creates a pin.
   if(archived){
    const saved=await operators.getPackage(operator.id,archived.sourcePackageRevision);
    const savedRoom=saved?.rooms?.find(row=>row.id===room.id);
    if(!saved||!saved.tables.includes(room.id)||!saved.games.includes('blackjack')||!saved.lanes.includes(room.presentationLaneId)
     ||saved.rooms!==null&&(!savedRoom||savedRoom.operatorId!==operator.id||savedRoom.presentationLaneId!==room.presentationLaneId
      ||savedRoom.gameLaneId!==room.gameLaneId||(savedRoom.game??'blackjack')!=='blackjack'))fail();
   }
   const source=await operators.getPackage(operator.id,config.packageRevision);
   const sourceRoom=source?.rooms?.find(row=>row.id===room.id);
   if(!source||source.branding?.roomGameConfigVersions?.[room.id]!==state.configVersion||!source.tables.includes(room.id)
    ||!source.games.includes('blackjack')||!source.lanes.includes(config.presentationLaneId)
    ||source.rooms!==null&&(!sourceRoom||sourceRoom.operatorId!==operator.id||sourceRoom.presentationLaneId!==config.presentationLaneId
     ||(sourceRoom.game??'blackjack')!=='blackjack'))fail();
   const presentation=readPackagePresentation(source),lane=presentation?.lanes.find(row=>row.id===config.presentationLaneId);
   if(!lane)fail();
   if(dealerId!==undefined||historical){
    if(!sourceRoom)fail();
    try{assertPublishedRoomGameConfig(config,{version:state.configVersion,pack:source,room:sourceRoom,presentation});}catch{fail();}
   }
   if(affectedRooms.has(room.id)||dealerId!==undefined&&config.material?.dealerId===dealerId||compositionId===lane.id||presentation.assets.some(asset=>asset.id===assetId&&lane.layers[asset.role]?.allowed.includes(asset.id)))
    pins.push({operatorId:operator.id,roomId:room.id,configVersion:state.configVersion,packageRevision:source.revision});
  }
  return pins;
 }));
}
