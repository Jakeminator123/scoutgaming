import {createHash} from 'node:crypto';
import {cloneStudioJson, StudioStorageError} from './storage-contract.mjs';
import {validateMediaLayout,PRESENTATION_BANK_PATH} from './media-layout.mjs';
import {createEmptyPresentationManifest,isEmptyPresentationManifest,validatePresentationManifest} from './video-manifest.mjs';
import {validatePrivateMedia} from './private-media-contract.mjs';
import {validateRuntimeObjectRetirements,runtimeCatalogBindings,runtimeObjectReferences,runtimeObjectRetirementMatches} from './runtime-object-contract.mjs';

const limits={maxBytes:16*1024*1024,maxNodes:200000,maxDepth:32};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=()=>{throw new StudioStorageError('studio_runtime_catalog_invalid',503);};
const safe=path=>typeof path==='string'&&path.length>0&&!/[\\\u0000:]/.test(path)&&!path.startsWith('/')&&path.split('/').every(part=>part&&part!=='.'&&part!=='..');
export const runtimeCatalogJson=value=>{
  const copy=cloneStudioJson(value,limits);
  if(Array.isArray(copy?.runtimeObjectRetirements)&&copy.runtimeObjectRetirements.length===0)delete copy.runtimeObjectRetirements;
  return JSON.stringify(copy);
};
export const runtimeCatalogRevision=value=>hash(runtimeCatalogJson(value));

// Explicit absence of an immutable bank, never a fallback for missing/corrupt SQL.
// Uploaded clips and layers remain separate scoped media/project records.
// A catalogue with game/site assets may also carry this empty presentation.
const emptyCatalog={schemaVersion:1,layout:{schemaVersion:1,roots:{},files:[]},
  blobIndex:{schemaVersion:1,namespace:'croupier/media',verification:'readback-sha256',files:[]},
  presentation:createEmptyPresentationManifest(),
  legacy:{schemaVersion:2,entries:{}}};
const emptyCatalogJson=runtimeCatalogJson(emptyCatalog);
export function createEmptyRuntimeMediaCatalog(){return cloneStudioJson(emptyCatalog,limits);}
export function isEmptyRuntimeMediaCatalog(value){
  if(value?.presentation?.source!=='scoutgaming-empty')return false;
  try{return runtimeCatalogJson(value)===emptyCatalogJson;}catch{return false;}
}

/** Server-owned catalogue only. No disk reads, registration or provider requests. */
export function validateRuntimeMediaCatalog(source) {
  try {
    const value=cloneStudioJson(source,limits);
    const retirements=Object.hasOwn(value,'runtimeObjectRetirements')?validateRuntimeObjectRetirements(value.runtimeObjectRetirements):[];
    if(!retirements.length)delete value.runtimeObjectRetirements;
    const {runtimeObjectRetirements,...active}=value;
    if(isEmptyRuntimeMediaCatalog(active))return value;
    if(value.schemaVersion!==1||Object.keys(active).sort().join(',')!=='blobIndex,layout,legacy,presentation,schemaVersion')fail();
    validateMediaLayout(value.layout);
    validatePresentationManifest(value.presentation);
    // Only the exact empty catalogue may carry no media at all.
    if(isEmptyPresentationManifest(value.presentation)&&!value.layout.files.length)fail();
    const index=value.blobIndex;
    if(index.schemaVersion!==1||index.namespace!=='croupier/media'||index.verification!=='readback-sha256'||!Array.isArray(index.files)||index.files.length>20000)fail();
    const layout=new Map(value.layout.files.map(row=>[row.path,row])), blobs=new Map();
    for(const row of index.files){
      if(!safe(row.logicalPath)||blobs.has(row.logicalPath))fail();
      validatePrivateMedia(row.storage);
      const entry=layout.get(row.logicalPath);
      if(!entry||row.access!==entry.access||row.sha256!==entry.sha256||row.size!==entry.size||row.sha256!==row.storage.sha256||row.size!==row.storage.size
        ||/^croupier\/media\/dealers\/[^/]+\/review\/uploads\//.test(row.storage.pathname))fail();
      blobs.set(row.logicalPath,row);
    }
    for(const row of value.layout.files)if(row.access!=='source'&&!blobs.has(row.path))fail();
    for(const item of value.presentation.items){
      const row=blobs.get(PRESENTATION_BANK_PATH+'/'+item.relativePath);
      if(!row||row.id!==item.id||row.sha256!==item.sha256||row.size!==item.size)fail();
    }
    if(value.legacy.schemaVersion!==2||!value.legacy.entries||Array.isArray(value.legacy.entries)||typeof value.legacy.entries!=='object')fail();
    for(const [path,text] of Object.entries(value.legacy.entries)){
      if(!safe(path)||!path.startsWith('media/')||typeof text!=='string')fail();
      const row=layout.get(path.slice(6));
      if(!row||row.sha256!==hash(Buffer.from(text,'utf8'))||row.size!==Buffer.byteLength(text,'utf8'))fail();
      JSON.parse(text);
    }
    for(const row of index.files)if(row.access!=='source'&&row.storage.contentType==='application/json'
      &&!Object.hasOwn(value.legacy.entries,'media/'+row.logicalPath))fail();
    const refs=runtimeObjectReferences(runtimeCatalogBindings(value));
    if(retirements.some(entry=>runtimeObjectRetirementMatches(entry,refs)))fail();
    return value;
  }catch{fail();}
}

export function validateRuntimeCatalogRecord(row){
  if(!row||typeof row.revision!=='string'||!/^[a-f0-9]{64}$/.test(row.revision))fail();
  const value=validateRuntimeMediaCatalog(row.value);
  if(runtimeCatalogRevision(value)!==row.revision)fail();
  return {revision:row.revision,value};
}

/** The repository validates the imported catalog. Detach each operation's source. */
export function capturedRuntimeCatalog(snapshot) {
  if (!snapshot || !/^[a-f0-9]{64}$/.test(snapshot.revision??'')
    || snapshot.value?.schemaVersion!==1 || !snapshot.value.layout || !snapshot.value.blobIndex || !snapshot.value.presentation || !snapshot.value.legacy) {
    throw Object.assign(Error('studio_runtime_catalog_unavailable'),{code:'studio_runtime_catalog_unavailable',statusCode:503});
  }
  return structuredClone(snapshot.value);
}
export async function readRuntimeCatalog(repository) {
  if(typeof repository?.readRuntimeCatalog!=='function')throw Object.assign(Error('studio_runtime_catalog_unavailable'),{code:'studio_runtime_catalog_unavailable',statusCode:503});
  return capturedRuntimeCatalog(await repository.readRuntimeCatalog());
}
