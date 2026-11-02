import {StudioStorageError} from './storage-contract.mjs';
import {validateRuntimeCatalogRecord} from './runtime-catalog.mjs';
import {runtimeObjectReferences,runtimeObjectRetirementMatches} from './runtime-object-contract.mjs';

/** Caller already holds its scope transaction lock. No second scope is locked.
 * All writers share the existing layer writer fence, including ID-only writes.
 * Only persisted retirements are read; this module cannot create or delete one. */
export async function assertRuntimeObjectsAvailable(query,scope,value){
 await query(`/* studio:layer-write-lock */ SELECT pg_advisory_xact_lock(hashtextextended('croupier:layer-assets',0))
  WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`,[scope.environment,scope.workspaceId]);
 const result=await query(`/* studio:runtime-retirements */ SELECT revision,value
  FROM croupier_studio.runtime_media_catalogs WHERE value ? 'runtimeObjectRetirements'
  AND $1::text IS NOT NULL AND $2::text IS NOT NULL LIMIT 101`,[scope.environment,scope.workspaceId]);
 const rows=Array.isArray(result)?result:result?.rows;
 const coverage=()=>{throw new StudioStorageError('studio_media_delete_coverage_incomplete',503);};
 if(!Array.isArray(rows)||rows.length>100)coverage();
 const refs=runtimeObjectReferences(value),matches=[];
 for(const row of rows){
  let catalog;try{catalog=validateRuntimeCatalogRecord(row).value;}catch{coverage();}
  for(const entry of catalog.runtimeObjectRetirements??[])if(runtimeObjectRetirementMatches(entry,refs))matches.push(entry.object.pathname);
 }
 const paths=[...refs].filter(value=>/^croupier\/media\/(?:dealers\/[^/]+|game|site)\/(?:source|runtime|staging)\/(?:[^/]+\/)*[a-f0-9-]{36}\/[a-f0-9]{64}\.[a-z0-9]+$/.test(value));
 const keys=[...new Set([...paths,...matches])].sort().map(pathname=>'croupier:managed-media:'+pathname);
 if(keys.length){
  await query(`/* studio:runtime-object-locks */ SELECT pg_advisory_xact_lock(hashtextextended(key,0))
   FROM (SELECT unnest($3::text[]) AS key ORDER BY key) ordered
   WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`,[scope.environment,scope.workspaceId,keys]);
 }
 if(matches.length)throw new StudioStorageError('studio_runtime_object_retired',409);
}
