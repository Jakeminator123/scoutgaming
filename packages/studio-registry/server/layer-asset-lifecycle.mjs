import {StudioStorageError} from '../../studio-access/studio-scope.mjs';
import {createHash} from 'node:crypto';
import {validateLayerAssetDeletion} from '../../presentation/contracts/layer-asset-contract.mjs';
import {assertRuntimeObjectsAvailable} from './runtime-object-lifecycle.mjs';

const fail=()=>{throw new StudioStorageError('studio_layer_asset_deletion_pending',409);};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const path=/croupier\/media\/(?:backgrounds|tables|illustrations|background-audio|portraits|details)\/[a-f0-9-]{36}\/[a-f0-9]{64}\.(?:png|jpg|webp|mp4|webm|wav)/g;
export function layerAssetReferences(value){
 const ids=new Set(),paths=new Set();
 function visit(item){
  if(typeof item==='string'){
   if(uuid.test(item))ids.add(item);
   for(const match of item.matchAll(path))paths.add(match[0]);
  }else if(item&&typeof item==='object')for(const child of Object.values(item))visit(child);
 }
 visit(value);return {ids:[...ids].sort(),paths:[...paths].sort()};
}

// Existing transactions retain their scope lock before these object locks.
// Operator writers enter that same scope first; no holder acquires another scope.
// IDs protect bindings without a pathname; paths share managed-media's fence.
export async function lockLayerAssets(query,scope,value){
 const refs=layerAssetReferences(value),keys=[...refs.ids.map(id=>'croupier:layer-id:'+id),...refs.paths.map(pathname=>'croupier:managed-media:'+pathname)].sort();
 if(keys.length){
  // A transaction may save a project and then publish several packages. This
  // narrow fence prevents lock-order inversion when their object sets expand.
  await lockLayerAssetWriter(query,scope);
  await query(`/* studio:layer-object-locks */ SELECT pg_advisory_xact_lock(hashtextextended(key,0))
  FROM (SELECT unnest($3::text[]) AS key ORDER BY key) ordered
  WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`,[scope.environment,scope.workspaceId,keys]);
 }
 return refs;
}
export async function lockLayerAssetWriter(query,scope){
 await query(`/* studio:layer-write-lock */ SELECT pg_advisory_xact_lock(hashtextextended('croupier:layer-assets',0))
  WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`,[scope.environment,scope.workspaceId]);
}
export async function lockLayerAssetScope(query,scope){
 const digest=createHash('sha256').update(`croupier-studio\0${JSON.stringify({environment:scope.environment,workspaceId:scope.workspaceId})}`).digest();
 await query('/* studio:layer-scope-lock */ SELECT pg_advisory_xact_lock($3::integer,$4::integer) WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL',
  [scope.environment,scope.workspaceId,digest.readInt32BE(0),digest.readInt32BE(4)]);
}
export async function assertLayerAssetsAvailable(query,scope,value){
 await assertRuntimeObjectsAvailable(query,scope,value);
 const refs=await lockLayerAssets(query,scope,value);
 if(!refs.ids.length&&!refs.paths.length)return;
 const result=await query(`/* studio:layer-tombstones */ SELECT environment_id,workspace_id,value->'layerAssetDeletions' AS deletions
  FROM croupier_studio.documents WHERE kind='project' AND value ? 'layerAssetDeletions'
  AND $1::text IS NOT NULL AND $2::text IS NOT NULL LIMIT 101`,[scope.environment,scope.workspaceId]);
 const rows=Array.isArray(result)?result:result?.rows;
 if(!Array.isArray(rows)||rows.length>100)throw new StudioStorageError('studio_media_delete_coverage_incomplete',503);
 for(const row of rows){
  if(!Array.isArray(row.deletions)||row.deletions.length>10000)throw new StudioStorageError('studio_media_delete_coverage_incomplete',503);
  for(const raw of row.deletions){
   let entry;try{entry=validateLayerAssetDeletion(raw);}catch{throw new StudioStorageError('studio_media_delete_coverage_incomplete',503);}
   if(refs.ids.includes(entry.asset.id)||refs.paths.includes(entry.asset.pathname))fail();
  }
 }
}
