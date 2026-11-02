import {retiredObject} from './runtime-object-retirement.mjs';
import {EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import {createEmptyRuntimeMediaCatalog,runtimeCatalogRevision} from '../../packages/studio-registry/server/runtime-catalog.mjs';
import {loadStudioMigrations} from '../../ops/neon-studio/migrations.mjs';

export function runtimeRetirementInput({twoObjects=false,objectCount=twoObjects?2:1}={}){
 const entry=retiredObject(),value=createEmptyRuntimeMediaCatalog(),logicalPath=entry.logicalPaths[0];
 value.layout.files.push({path:logicalPath,legacyPath:'idle.mp4',access:'source',sha256:entry.object.sha256,size:entry.object.size});
 value.blobIndex.files.push({id:entry.id,logicalPath,legacyUrls:entry.aliases,access:'source',sha256:entry.object.sha256,size:entry.object.size,storage:entry.object});
 const objects=[entry.object];
 for(let index=1;index<objectCount;index++){
  const id='87654321-4321-4321-4321-'+(index===1?'210987654321':String(index).padStart(12,'0'));
  const name=index===1?'action.mp4':`action-${index}.mp4`,object={...entry.object,pathname:entry.object.pathname.replace(entry.id,id)},path=logicalPath.replace('idle.mp4',name);
  value.layout.files.push({...value.layout.files[0],path,legacyPath:name});
  value.blobIndex.files.push({...value.blobIndex.files[0],id,logicalPath:path,legacyUrls:[name],storage:object});objects.push(object);
 }
 return {scope:{environment:'retirement_test',workspaceId:'owner'},preimage:{value,revision:runtimeCatalogRevision(value)},objects,storeId:entry.storeId};
}

// Transaction/port fault model only; PostgreSQL locking is tested separately.
export async function retirementHarness(inputOptions){
 const input=runtimeRetirementInput(inputOptions),value=createEmptyRuntimeMediaCatalog();
 let catalog={revision:runtimeCatalogRevision(value),value},audit=[],snapshot;
 const source={},calls=[],target={database:'isolated',role:'qa',address:'127.0.0.1',port:5432};
 const applied=(await loadStudioMigrations()).map(row=>({version:row.version,checksum:row.checksum,structureChecksum:'a'.repeat(64)}));
 const schema={schemaPresent:true,toApply:[],applied,target};
 const faults=new Map();
 const client=Object.assign(new EventEmitter(),{release(){},async query(sql,args){
  const name=sql.match(/runtime-retirement:([^ *]+)/)?.[1];calls.push(name??sql);
  if(faults.has(name)){const error=faults.get(name);faults.delete(name);throw error;}
  if(sql.startsWith('BEGIN'))snapshot=structuredClone({catalog,audit});
  if(sql==='ROLLBACK'){catalog=snapshot.catalog;audit=snapshot.audit;}
  if(sql==='COMMIT')return {command:'COMMIT',rows:[]};
  if(name==='target')return {rows:[target]};
  if(name==='ledger')return {rows:applied.map(row=>({version:row.version,checksum:row.checksum,structure_checksum:row.structureChecksum}))};
  if(name==='catalog')return {rows:[structuredClone(catalog)]};
  if(name==='catalogs')return {rows:[structuredClone(catalog),...(source.catalogs??[])]};
  if(name==='consumer-versions')return {rows:[{fingerprint:createHash('sha256').update(JSON.stringify({catalog,source})).digest('hex')}]};
  if(name==='material-schema')return {rows:source.materialSchemaRows??[{installed:true,materials:true,policies:true,attempts:true}]};
  if(name==='speech-coverage')return {rows:[source.coverage??{open_session:false,live_lease:false,unresolved_fullfile:false}]};
  if(name==='cas'){
   if(args[4]!==catalog.revision||source.conflict)return {rows:[]};
   catalog={revision:args[2],value:JSON.parse(args[3])};return {rows:[structuredClone(catalog)]};
  }
  if(name==='audit'){audit.push(args);return {rows:[]};}
  if(name==='operation-unlock')return {rows:args[0].map(()=>({unlocked:true}))};
  return {rows:structuredClone(source[name]??[])};
 }});
 const options={...input,pool:{connect:async()=>client},schemaCheck:async()=>schema,actor:'qa',confirm:true,
  assertCutover:async({plan})=>({planHash:plan.planHash,storeId:plan.storeId,target:plan.target,receiptHash:'f'.repeat(64)})};
 return {options,source,calls,client,faults,get catalog(){return structuredClone(catalog);},get audit(){return structuredClone(audit);},
  changeCatalog(next){catalog={value:next,revision:runtimeCatalogRevision(next)};}};
}
