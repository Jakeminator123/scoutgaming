import {StudioStorageError,cloneStudioJson,validateActor} from './storage-contract.mjs';
import {validatePrivateMedia} from './private-media-contract.mjs';

const fail=()=>{throw new StudioStorageError('studio_runtime_retirement_invalid',503);};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha=/^[a-f0-9]{64}$/;
const text=value=>typeof value==='string'&&value.length>0&&value.length<=2048&&!/[\u0000-\u0020\u007f\\]/.test(value);
const path=value=>text(value)&&!/[?#:%]/.test(value)&&!value.startsWith('/')&&value.split('/').every(part=>part&&part!=='.'&&part!=='..');
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.sort().join(',');

/** Exact decoded values only: no prefixes, hashes alone, or prose matches. */
function reference(value){
 if(typeof value!=='string')return null;
 // Relative URLs are used by saved legacy JSON too. Decode once just as the
 // URL resolver does, without treating a path embedded in prose as a binding.
 if(/[\s\\]/.test(value)||/^[a-z][a-z0-9+.-]*:/i.test(value)&&!/^https?:\/\//i.test(value))return value;
 try{return decodeURIComponent(new URL(value,'https://runtime.invalid/').pathname).replace(/^\//,'');}catch{return value;}
}
export function runtimeObjectReferences(value){
 const refs=new Set();
 function visit(item){
  if(typeof item==='string')refs.add(reference(item));
  else if(item&&typeof item==='object')for(const child of Object.values(item))visit(child);
 }
 visit(value);return refs;
}
export function runtimeObjectRetirementMatches(entry,refs){
 return [entry.id,entry.object.pathname,...entry.logicalPaths,...entry.aliases].some(value=>refs.has(reference(value)));
}

/** Only validates persisted server state. There is deliberately no writer API. */
export function validateRuntimeObjectRetirements(input){
 if(!Array.isArray(input)||input.length>20000)fail();
 const entries=cloneStudioJson(input,{maxBytes:16*1024*1024,maxNodes:200000,maxDepth:8}),paths=new Set();
 for(const entry of entries){
  const keys=['object','id','logicalPaths','aliases','storeId','sourceCatalogRevision','planHash','actor','requestedAt','state'];
  if(entry?.state==='deleted'){keys.push('deletedAt');if(Object.hasOwn(entry,'deletedPlanHash'))keys.push('deletedPlanHash');}
  if(!exact(entry,keys)||!['pending','deleted'].includes(entry.state))fail();
  try{validatePrivateMedia(entry.object);}catch{fail();}
  if(!uuid.test(entry.id)||entry.object.pathname.split('/').at(-2)!==entry.id||paths.has(entry.object.pathname)
   ||!/^croupier\/media\/(?:dealers\/[^/]+|game|site)\/(?:source|runtime|staging)\//.test(entry.object.pathname))fail();
  paths.add(entry.object.pathname);
  if(!Array.isArray(entry.logicalPaths)||!entry.logicalPaths.length||entry.logicalPaths.length>256||entry.logicalPaths.some(value=>!path(value))
   ||new Set(entry.logicalPaths).size!==entry.logicalPaths.length)fail();
  if(!Array.isArray(entry.aliases)||entry.aliases.length>256||entry.aliases.some(value=>!text(value))
   ||new Set(entry.aliases).size!==entry.aliases.length)fail();
  if(typeof entry.storeId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(entry.storeId)
   ||!sha.test(entry.sourceCatalogRevision)||!sha.test(entry.planHash)
   ||!date(entry.requestedAt)||entry.state==='deleted'&&(!date(entry.deletedAt)||entry.deletedAt<entry.requestedAt
    ||Object.hasOwn(entry,'deletedPlanHash')&&!sha.test(entry.deletedPlanHash)))fail();
  try{validateActor(entry.actor);}catch{fail();}
 }
 return entries;
}

// A fence is not an active reference to its own object. Legacy documents are
// stored as JSON strings and must be decoded before examining their values.
export function runtimeCatalogBindings(value){
 const {runtimeObjectRetirements,...active}=value;
 return {...active,legacy:Object.values(value.legacy.entries).map(text=>JSON.parse(text))};
}
