import {StudioStorageError,validateStudioScope} from './storage-contract.mjs';
import {createOperatorStore} from '../../operators/server/operator-store.mjs';
import {readOperatorLifecycle} from '../../operators/server/operator-lifecycle.mjs';
import {readPackagePresentation,decodePresentationPackage,resolvePackageRoomDealer,PRESENTATION_PACKAGE_KEY} from '../../presentation/server/presentation-package.mjs';
import {resolveRoomBranding} from '../../operators/contracts/branding.mjs';
import {assertPublishedRoomGameConfig} from '../../presentation/server/room-game-publication.mjs';

const fail=()=>{throw new StudioStorageError('studio_media_delete_coverage_incomplete',503);};
const decode=value=>typeof value==='string'?JSON.parse(value):value;
const revision=value=>{const number=Number(value);if(!Number.isSafeInteger(number)||number<1)fail();return number;};

// This is a reference projection, never a publishable package. Validate the
// complete frozen source first, then retain only the room's selected dealer,
// its playback and material (including triggered background/table clips).
export function packageRoomReferences(pack,room,presentation=readPackagePresentation(pack)){
 const lane=presentation?.lanes.find(row=>row.id===room?.presentationLaneId);
 const dealerId=resolvePackageRoomDealer(pack,room,presentation);
 if(!lane||!dealerId)fail();
 const branding=resolveRoomBranding({lane:presentation.lanes[0].id,...pack.branding},room.id,lane.id);
 // The runtime revalidates every allowed layer in this frozen room before
 // playback, including a disabled layer. Until that consumer narrows its read,
 // these exact assets remain dependencies; unrelated lanes still do not.
 const materialIds=new Set([...(lane.illustration?[lane.illustration]:[]),
  ...['background','table'].flatMap(role=>lane.layers[role].allowed)]);
 for(const role of ['background','table'])if(lane.layers[role].enabled){
  const selected=branding[role]??lane.layers[role].default;
  if(selected!==null&&!lane.layers[role].allowed.includes(selected))fail();
  if(selected)materialIds.add(selected);
  for(const rule of lane[role+'Playback']?.rules??[])materialIds.add(rule.assetId);
 }
 const playback=presentation.playback;
 const lines=playback?.lines.filter(row=>row.dealerId===dealerId)??[];
 const idle=playback?.dealerIdlePolicies?.filter(row=>row.dealerId===dealerId)??[];
 const variants=lines.flatMap(row=>row.variants),assetIds=new Set(variants.map(row=>row.assetId));
 const triggerIds=new Set(variants.flatMap(row=>row.triggerIds));
 const mediaIds=new Set(variants.map(row=>row.videoGenerationId));
 for(const row of idle)for(const item of [...row.policy.base,...row.policy.variants])mediaIds.add(item.videoId);
 return {dealerId,assets:presentation.assets.filter(row=>materialIds.has(row.id)),
  registeredDealers:presentation.registeredDealers?.filter(row=>row.id===dealerId)??[],
  playback:{lines,dealerIdlePolicies:idle,assets:playback?.assets.filter(row=>assetIds.has(row.id))??[],
   triggers:playback?.triggers.filter(row=>triggerIds.has(row.id))??[],media:playback?.media.filter(row=>mediaIds.has(row.id))??[]}};
}

/** The caller supplies its existing transaction. Every Studio query binds the
 * exact environment/workspace; game rows have no scope columns and are joined
 * only through that scope's proven room ownership. Missing sources fail closed.
 * Old lifecycle metadata is not traversed from a historical room source: only
 * lifecycle entries in today's package/draft are restorable product state. */
export async function readReachablePackageReferences(query,scope){
 scope=validateStudioScope(scope);
 async function rows(name,sql,values=[]){
  const result=await query(`/* studio:reachable-${name} */ ${sql}`, [scope.environment,scope.workspaceId,...values]);
  const found=Array.isArray(result)?result:result?.rows;
  if(!Array.isArray(found)||found.length>10000)fail();return found;
 }
 const sourceRows=await rows('packages',`SELECT environment_id,workspace_id,operator_id,package_revision,lanes,games,tables,branding,published_at_ms,rooms
  FROM croupier_studio.operator_packages WHERE environment_id=$1 AND workspace_id=$2 ORDER BY operator_id,package_revision LIMIT 10001`);
 const sources=new Map(),latest=new Map();
 for(const row of sourceRows){
  if(row.environment_id!==scope.environment||row.workspace_id!==scope.workspaceId||typeof row.operator_id!=='string')fail();
  const rev=revision(row.package_revision),key=row.operator_id+'/'+rev;
  if(sources.has(key))fail();sources.set(key,{row});
  if(!latest.has(row.operator_id)||revision(latest.get(row.operator_id).package_revision)<rev)latest.set(row.operator_id,row);
 }
 const drafts=await rows('drafts',`SELECT DISTINCT ON (operator_id) environment_id,workspace_id,operator_id,draft_revision,base_package_revision,source_package_revision,branding
  FROM croupier_studio.operator_branding_drafts WHERE environment_id=$1 AND workspace_id=$2 ORDER BY operator_id,draft_revision DESC LIMIT 10001`);
 const references=[],full=new Set(),roomRefs=new Set(),configRefs=new Set(),roomOwners=new Map();
 const resultRow=(row,value)=>({environment_id:scope.environment,workspace_id:scope.workspaceId,operator_id:row.operator_id,
  package_revision:revision(row.package_revision),lanes:[],branding:{reachableReferences:value}});
 async function source(operatorId,rev){
  const found=sources.get(operatorId+'/'+revision(rev));if(!found)fail();
  if(!found.pack){
   const store=await createOperatorStore({scope,sql:async()=>[found.row]});
   found.pack=await store.getPackage(operatorId,revision(rev));
   found.presentation=readPackagePresentation(found.pack);
   // Validate even a source reached solely by a locked room.
   readOperatorLifecycle(found.pack.branding);
  }
  return found;
 }
 function owner(room,operatorId){
  if(roomOwners.has(room.id)&&roomOwners.get(room.id).operatorId!==operatorId)fail();
  roomOwners.set(room.id,{...room,operatorId});
 }
 async function roomSource(operatorId,rev,room){
  const found=await source(operatorId,rev),key=operatorId+'/'+rev+'/'+room.id;
  if(!found.pack.tables.includes(room.id)||room.operatorId!==operatorId)fail();
  if(!roomRefs.has(key)){
   references.push({...resultRow(found.row,packageRoomReferences(found.pack,room,found.presentation)),lanes:[room.presentationLaneId]});roomRefs.add(key);
  }
  return found;
 }
 async function config(operatorId,room,version){
  const key=operatorId+'/'+room.id+'/'+version;if(configRefs.has(key))return;
  const [row,...extra]=await rows('config',`SELECT room_id,version,body FROM croupier_game.shared_table_configs
   WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND room_id=$3 AND version=$4`,[room.id,version]);
  if(!row||extra.length)fail();const body=decode(row.body);
  if(body?.operatorId!==operatorId||body.roomId!==room.id||body.configVersion!==version)fail();
  const found=await source(operatorId,body.packageRevision);
  const frozen=found.pack.rooms?.find(item=>item.id===room.id)??(found.pack.rooms===null?room:null);
  if(!frozen)fail();
  assertPublishedRoomGameConfig(body,{version,pack:found.pack,room:{...frozen,state:'live'},presentation:found.presentation});
  await roomSource(operatorId,body.packageRevision,frozen);
  references.push(resultRow(found.row,{config:body}));configRefs.add(key);
 }
 async function lifecycle(operatorId,branding){
  for(const entry of readOperatorLifecycle(branding).rooms){
   owner(entry.room,operatorId);
   await roomSource(operatorId,entry.sourcePackageRevision,entry.room);
  }
 }
 async function activate(operatorId,rev,{current=false}={}){
  const found=await source(operatorId,rev),key=operatorId+'/'+rev;
  if(!full.has(key)){references.push(found.row);full.add(key);}
  if(current){
   for(const room of found.pack.rooms??[])owner(room,operatorId);
   await lifecycle(operatorId,found.pack.branding);
   for(const [id,version]of Object.entries(found.pack.branding.roomGameConfigVersions??{})){
    const room=found.pack.rooms?.find(item=>item.id===id);if(!room)fail();await config(operatorId,room,version);
   }
  }
 }
 for(const row of latest.values())await activate(row.operator_id,row.package_revision,{current:true});
 for(const row of drafts){
  if(row.environment_id!==scope.environment||row.workspace_id!==scope.workspaceId)fail();revision(row.draft_revision);
  const branding=decode(row.branding),presentation=branding?.[PRESENTATION_PACKAGE_KEY]?decodePresentationPackage(branding[PRESENTATION_PACKAGE_KEY]):null;
  if(!branding||typeof branding!=='object'||Array.isArray(branding))fail();
  references.push({environment_id:scope.environment,workspace_id:scope.workspaceId,operator_id:row.operator_id,lanes:[],branding:{reachableReferences:{branding,presentation}}});
  await activate(row.operator_id,row.base_package_revision);
  if(row.source_package_revision!==null&&row.source_package_revision!==undefined)await activate(row.operator_id,row.source_package_revision);
  await lifecycle(row.operator_id,branding);
  for(const [id,version]of Object.entries(branding.roomGameConfigVersions??{})){
   const room=roomOwners.get(id);if(!room||room.operatorId!==row.operator_id)fail();await config(row.operator_id,room,version);
  }
 }
 // Current heads and persistent game windows can outlive removal of the room
 // from today's package. Use historical membership only to prove their owner,
 // never to make the rest of that package or its old archives into consumers.
 const ownedRooms=new Map(roomOwners),pinIds=new Set(roomOwners.keys());
 for(const row of sourceRows){
  // Pre-023 history can have tables without room descriptors. It cannot
  // silently hide a pin: discover that ID, then fail closed below if its owner
  // cannot be resolved to an actual room contract.
  const tables=decode(row.tables);if(!Array.isArray(tables))fail();
  for(const id of tables)pinIds.add(id);
  for(const room of decode(row.rooms)??[]){
   if(ownedRooms.has(room.id)&&ownedRooms.get(room.id).operatorId!==row.operator_id)fail();
   ownedRooms.set(room.id,{...room,operatorId:row.operator_id});
  }
 }
 if(pinIds.size){
  const ids=[...pinIds];
  for(const row of await rows('heads',`SELECT room_id,version FROM croupier_game.shared_table_config_heads
   WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND room_id=ANY($3::text[]) LIMIT 10001`,[[...roomOwners.keys()]])){
   const room=ownedRooms.get(row.room_id);if(!room)fail();await config(room.operatorId,room,row.version);
  }
  for(const row of await rows('pins',`SELECT room_id,body FROM croupier_game.shared_table_rooms
   WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND room_id=ANY($3::text[]) LIMIT 10001`,[ids])){
   const room=ownedRooms.get(row.room_id),body=decode(row.body);
   if(!room||!body||body.roomId!==row.room_id||typeof body.configVersion!=='string')fail();
   await config(room.operatorId,room,body.configVersion);
  }
 }
 return {packages:references,drafts};
}
