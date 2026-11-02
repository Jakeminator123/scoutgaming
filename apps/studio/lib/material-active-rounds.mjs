import {StudioStorageError} from '../../../packages/studio-registry/server/document-contract.mjs';
import {createOperatorStore} from '../../../packages/operators/server/operator-store.mjs';
import {readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {roomGameLockKeys} from '../../../packages/presentation/server/room-game-publication.mjs';

const fail=()=>{throw new StudioStorageError('studio_material_pin_coverage_incomplete',503);};
const json=value=>{try{return typeof value==='string'?JSON.parse(value):value;}catch{fail();}};

// Only the actual room state pins a config. Merely saved historical configs do
// not count. Room locks are the same ones used by the engine and publication;
// apply holds them until its surrounding lifecycle transaction commits.
export async function activeMaterialPins({repository,entries,assetId}){
 const params=[repository.scope.environment,repository.scope.workspaceId];
 if(entries.some(({pack})=>pack?.games.includes('blackjack')&&pack.tables.length&&!Array.isArray(pack.rooms)))fail();
 // Pausing a room/company does not drain its locked game state. Preserve the
 // original for resumption until the actual state has advanced to new material.
 const rooms=entries.flatMap(({operator,pack})=>(pack?.rooms??[])
  .filter(room=>(room.game??'blackjack')==='blackjack').map(room=>({room,operator,pack})))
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
  for(const {room,operator,pack} of rooms){
   await client.query(`/* studio:material-round-lock */ SELECT pg_advisory_xact_lock($3::integer,$4::integer)
    WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`,[...params,...roomGameLockKeys(room.id)]);
   const result=await client.query(`/* studio:material-round-state */ SELECT r.body AS room_body,c.body AS config_body
    FROM croupier_game.shared_table_rooms r LEFT JOIN croupier_game.shared_table_configs c
    ON c.room_id=r.room_id AND c.version=r.body::jsonb->>'configVersion'
    WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND r.room_id=$3`,[...params,room.id]);
   if(!Array.isArray(result.rows)||result.rows.length>1)fail();
   if(!result.rows.length)continue;
   const state=json(result.rows[0].room_body),config=json(result.rows[0].config_body);
   if(state?.roomId!==room.id||typeof state.configVersion!=='string'||!config||config.configVersion!==state.configVersion
    ||config.roomId!==room.id||config.operatorId!==operator.id||!Number.isSafeInteger(config.packageRevision)
    ||config.packageRevision<1||config.packageRevision>pack.revision)fail();
   const source=await operators.getPackage(operator.id,config.packageRevision);
   if(!source||source.branding?.roomGameConfigVersions?.[room.id]!==state.configVersion||!source.tables.includes(room.id))fail();
   const presentation=readPackagePresentation(source),lane=presentation?.lanes.find(row=>row.id===config.presentationLaneId);
   if(!lane)fail();
   if(presentation.assets.some(asset=>asset.id===assetId&&lane.layers[asset.role]?.allowed.includes(asset.id)))
    pins.push({operatorId:operator.id,roomId:room.id,configVersion:state.configVersion,packageRevision:source.revision});
  }
  return pins;
 }));
}
