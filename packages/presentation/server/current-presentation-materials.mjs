import {canonicalStudioJson,StudioStorageError,validateDocumentValue,validateStudioMedia} from '../../studio-registry/server/document-contract.mjs';

const fail=()=>{throw new StudioStorageError('studio_presentation_idle_context_unavailable',503);};
const same=(a,b)=>canonicalStudioJson(a)===canonicalStudioJson(b);
// A frozen media record stays the room's source of metadata and exact bytes. Editorial text and a re-measured
// klippassning (`sourceFit`, v44: a warning, never a block) change the registry row without changing the bytes,
// so neither may revoke a frozen room; the room keeps playing its frozen fit until it is published again.
const MUTABLE_CLASSIFICATION=new Set(['label','notes','sourceFit']);
export const frozenMediaIdentity=value=>({...value,classification:Object.fromEntries(Object.entries(value.classification).filter(([key])=>!MUTABLE_CLASSIFICATION.has(key)))});
const mediaIdentity=frozenMediaIdentity;
const layerIdentity=({label,...value})=>value;

// The caller owns one scoped repeatable-read transaction for publication and
// live material. Frozen records remain the source of metadata and exact bytes.
export async function readCurrentPresentationMaterials(sql,scope){
 const parameters=[scope.environment,scope.workspaceId];
 const project=await sql.query(`/* frozen-dealer:project */ SELECT revision,value FROM croupier_studio.documents
  WHERE environment_id=$1 AND workspace_id=$2 AND kind=$3`,[...parameters,'project']);
 if(project.rows.length!==1)fail();
 const row=project.rows[0],value=validateDocumentValue('project',row.value,row.revision,{allowLegacyRead:true});
 const media=await sql.query(`/* frozen-dealer:media */ SELECT id,record FROM croupier_studio.media_records
  WHERE environment_id=$1 AND workspace_id=$2`,parameters);
 return {project:value,mediaRows:media.rows};
}

export function currentPresentationMaterials(presentation,{project,mediaRows},dealerId=null){
 if(!project||!Array.isArray(project.dealers)||!Array.isArray(mediaRows))fail();
 const expected=new Map([...(presentation.playback?.media??[]),...(presentation.registeredDealers??[]).flatMap(row=>row.idle?[row.idle]:[])]
  .filter(row=>dealerId===null||row.classification.dealerId===dealerId).map(row=>[row.id,validateStudioMedia(row)]));
 const dealerIds=new Set(project.dealers.map(row=>row.id)),seen=new Set(),media=[];
 for(const row of mediaRows){
  if(seen.has(row.id))fail();seen.add(row.id);
  if(!expected.has(row.id))continue;
  const live=validateStudioMedia(typeof row.record==='string'?JSON.parse(row.record):row.record);
  if(live.id!==row.id)fail();
  if(live.deletion||live.classification.archived===true)continue;
  if(!same(mediaIdentity(live),mediaIdentity(expected.get(row.id))))fail();
  if(dealerIds.has(live.classification.dealerId))media.push(expected.get(row.id));
 }
 const assets=[];
 for(const asset of presentation.assets??[]){
  const live=project.layerAssets?.find(row=>row.id===asset.id);
  if(!live)continue;
  if(!same(layerIdentity(live),layerIdentity(asset)))fail();
  assets.push(asset);
 }
 const idle=presentation.registeredDealers?.find(row=>row.id===dealerId)?.idle;
 return {assets,media,dealerAvailable:dealerId!==null&&dealerIds.has(dealerId)&&Boolean(idle&&media.some(row=>row.id===idle.id))};
}
