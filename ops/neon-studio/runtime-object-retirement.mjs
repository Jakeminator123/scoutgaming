// Explicit one-off retirement. No credentials, provider SDK, cache or startup I/O.
import {createHash,randomUUID} from 'node:crypto';
import {StudioStorageError,canonicalStudioJson,validateActor,validateStudioScope,studioStorageFailure} from '../../packages/studio-registry/server/storage-contract.mjs';
import {validateRuntimeCatalogRecord,validateRuntimeMediaCatalog,runtimeCatalogRevision,runtimeCatalogJson} from '../../packages/studio-registry/server/runtime-catalog.mjs';
import {validateRuntimeObjectRetirements,runtimeObjectReferences,runtimeObjectRetirementMatches,runtimeCatalogBindings} from '../../packages/studio-registry/server/runtime-object-contract.mjs';
import {lockLayerAssetScope,lockLayerAssetWriter} from '../../packages/studio-registry/server/layer-asset-lifecycle.mjs';
import {createOperatorStore} from '../../packages/operators/server/operator-store.mjs';
import {readPackagePresentation,decodePresentationPackage,PRESENTATION_PACKAGE_KEY} from '../../packages/presentation/server/presentation-package.mjs';
import {readOperatorLifecycle} from '../../packages/operators/server/operator-lifecycle.mjs';
import {planStudioMigrations,isStudioMigrationPlanReady} from './migrations.mjs';
import {loadRuntimeSpeechInputs,inspectRuntimeSpeechInputs,lockRuntimeSpeechEnvironments} from './runtime-speech-provenance.mjs';
import {runtimeRetirementSnapshot} from './runtime-object-retirement-snapshot.mjs';

const hash=value=>createHash('sha256').update(canonicalStudioJson(value)).digest('hex');
const same=(a,b)=>canonicalStudioJson(a)===canonicalStudioJson(b);
const fail=(code,status=409)=>{throw new StudioStorageError('studio_runtime_retirement_'+code,status);};
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
const decode=value=>typeof value==='string'?JSON.parse(value):value;
const scopeKey=row=>[row.environment_id,row.workspace_id,row.operator_id].join('/');
const checkAbort=signal=>{if(signal?.aborted){
 if(signal.reason instanceof StudioStorageError&&signal.reason.code==='studio_runtime_retirement_operation_connection_lost')throw signal.reason;
 fail('cancelled');
}};
const operationConnection=Symbol('runtime-retirement-operation-connection');

/** Bind an explicit exact object list to a validated catalog preimage. Never prefixes. */
export function prepareRuntimeObjectRetirement({scope,preimage,objects,storeId}={}){
 scope=validateStudioScope(scope);preimage=validateRuntimeCatalogRecord(preimage);
 if(!Array.isArray(objects)||!objects.length||objects.length>1000)fail('objects_invalid',422);
 const selected=new Set(),entries=[];
 for(const object of objects){
  if(selected.has(object?.pathname))fail('objects_invalid',422);selected.add(object?.pathname);
  const rows=preimage.value.blobIndex.files.filter(row=>row.storage.pathname===object?.pathname);
  if(!rows.length||rows.some(row=>!same(row.storage,object)||row.id!==rows[0].id))fail('preimage_mismatch');
  const aliases=new Set(),logicalPaths=rows.map(row=>row.logicalPath).sort();
  for(const row of rows){
   const layout=preimage.value.layout.files.find(item=>item.path===row.logicalPath);
   for(const path of [row.logicalPath,...(row.legacyUrls??[]),layout?.publicUrl,layout?.legacyPath,layout?.canonicalPath]){
    if(typeof path==='string'&&path){aliases.add(path);if(!path.startsWith('/')&&!/^https?:/.test(path)){aliases.add('media/'+path);aliases.add('/media/'+path);}}
   }
  }
  entries.push({object:structuredClone(object),id:rows[0].id,logicalPaths,aliases:[...aliases].sort(),storeId,
   sourceCatalogRevision:preimage.revision,planHash:'0'.repeat(64),actor:'retirement-plan',requestedAt:'2000-01-01T00:00:00.000Z',state:'pending'});
 }
 validateRuntimeObjectRetirements(entries);
 const candidates=entries.sort((a,b)=>a.object.pathname.localeCompare(b.object.pathname)).map(({planHash,actor,requestedAt,state,...identity})=>identity);
 return freeze({scope,storeId,sourceCatalogRevision:preimage.revision,candidates});
}

/** Bulk-read each class once across all scopes; historical rows become consumers
 * only through a current package/draft, archived-room restore or frozen config. */
export async function inspectRuntimeObjectConsumers(client,candidates,speechInputs=[]){
 const counts={},refs=new Set(),packagesByKey=new Map(),latestPackages=new Map(),roomOwners=new Map();
 function add(value){
  for(const ref of runtimeObjectReferences(value))refs.add(ref);
  // JSON object keys can themselves be exact URL/path bindings.
  const visit=item=>{if(item&&typeof item==='object')for(const [key,child]of Object.entries(item)){for(const ref of runtimeObjectReferences(key))refs.add(ref);visit(child);}};visit(value);
 }
 async function rows(name,sql){
  const result=await client.query(`/* runtime-retirement:${name} */ ${sql} LIMIT 10001`);
  if(!Array.isArray(result?.rows)||result.rows.length>10000)fail('coverage_incomplete',503);
  counts[name]=result.rows.length;return result.rows;
 }
 for(const row of await rows('catalogs','SELECT environment_id,workspace_id,revision,value FROM croupier_studio.runtime_media_catalogs'))add(runtimeCatalogBindings(validateRuntimeCatalogRecord(row).value));
 function roomOwner(id,prefix){if(!roomOwners.has(id))roomOwners.set(id,new Set());roomOwners.get(id).add(prefix);}
 for(const row of await rows('documents','SELECT environment_id,workspace_id,kind,value FROM croupier_studio.documents')){
  const value=decode(row.value);add(value);
  if(row.kind==='administration')for(const room of value.rooms??[])roomOwner(room.id,[row.environment_id,row.workspace_id,room.operatorId].join('/'));
 }
 const packages=await rows('packages','SELECT environment_id,workspace_id,operator_id,package_revision,lanes,games,tables,branding,rooms,published_at_ms FROM croupier_studio.operator_packages');
 for(const row of packages){
  const scope=validateStudioScope({environment:row.environment_id,workspaceId:row.workspace_id});
  const revision=typeof row.package_revision==='string'&&/^[1-9]\d*$/.test(row.package_revision)?Number(row.package_revision):row.package_revision;
  if(typeof row.operator_id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/.test(row.operator_id)||!Number.isSafeInteger(revision)||revision<1)fail('coverage_incomplete',503);
  const prefix=scopeKey(row),key=prefix+'/'+revision;
  if(packagesByKey.has(key))fail('coverage_incomplete',503);
  packagesByKey.set(key,{prefix,row,scope,revision});
  if(!latestPackages.has(prefix)||latestPackages.get(prefix).revision<revision)latestPackages.set(prefix,packagesByKey.get(key));
 }
 const draftHeads=new Map();
 for(const row of await rows('drafts','SELECT environment_id,workspace_id,operator_id,draft_revision,base_package_revision,source_package_revision,branding FROM croupier_studio.operator_branding_drafts')){
  if(!Number.isSafeInteger(Number(row.draft_revision))||Number(row.draft_revision)<1)fail('coverage_incomplete',503);
  const prefix=scopeKey(row);if(!draftHeads.has(prefix)||Number(draftHeads.get(prefix).draft_revision)<Number(row.draft_revision))draftHeads.set(prefix,row);
 }
 const configs=new Map((await rows('configs','SELECT room_id,version,body FROM croupier_game.shared_table_configs')).map(row=>[row.room_id+'/'+row.version,row]));
 const activePackages=new Set(),activeConfigs=new Set();
 async function activatePackage(key,room){
  const source=packagesByKey.get(key);if(!source)fail('package_source_missing',503);
  if(!source.pack){
   const store=await createOperatorStore({scope:source.scope,sql:async()=>[source.row]});
   source.pack=await store.getPackage(source.row.operator_id,source.revision);
  }
  const {prefix,pack}=source;if(room!==undefined&&!pack.tables.includes(room))return null;
  if(activePackages.has(key))return pack;
  const presentation=readPackagePresentation(pack),lifecycle=readOperatorLifecycle(pack.branding);
  activePackages.add(key);add({pack,presentation,lifecycle});
  for(const entry of lifecycle.rooms)await activatePackage(prefix+'/'+entry.sourcePackageRevision);
  for(const [room,version]of Object.entries(pack.branding.roomGameConfigVersions??{}))await activateConfig(room,version,prefix);
  return pack;
 }
 async function activateConfig(room,version,prefix){
  const key=room+'/'+version,context=key+'/'+(prefix??'');if(activeConfigs.has(context))return;
  const row=configs.get(key);if(!row)fail('config_source_missing',503);const body=decode(row.body);
  if(body?.roomId!==room||body?.configVersion!==version||!Number.isSafeInteger(body?.packageRevision)||body.packageRevision<1||typeof body.operatorId!=='string')fail('coverage_incomplete',503);
  const sources=prefix?[prefix+'/'+body.packageRevision]:[...packagesByKey].filter(([,source])=>source.row.operator_id===body.operatorId&&source.revision===body.packageRevision).map(([id])=>id);
  if(!sources.length||sources.some(id=>packagesByKey.get(id)?.row.operator_id!==body.operatorId))fail('package_source_missing',503);
  activeConfigs.add(context);add(body);let matched=false;
  for(const source of sources)if(await activatePackage(source,prefix?undefined:room))matched=true;
  if(!matched)fail('package_source_missing',503);
 }
 for(const {prefix,revision}of latestPackages.values())await activatePackage(prefix+'/'+revision);
 for(const {prefix,pack}of latestPackages.values())for(const id of pack.tables)roomOwner(id,prefix);
 for(const [prefix,row]of draftHeads){
  const branding=decode(row.branding),lifecycle=readOperatorLifecycle(branding);
  add({branding,lifecycle,presentation:Object.hasOwn(branding,PRESENTATION_PACKAGE_KEY)?decodePresentationPackage(branding[PRESENTATION_PACKAGE_KEY]):null});
  for(const revision of [row.base_package_revision,row.source_package_revision,...lifecycle.rooms.map(entry=>entry.sourcePackageRevision)])if(revision!==null&&revision!==undefined)await activatePackage(prefix+'/'+revision);
  for(const [room,version]of Object.entries(branding.roomGameConfigVersions??{}))await activateConfig(room,version,prefix);
 }
 for(const row of await rows('config-heads','SELECT room_id,version FROM croupier_game.shared_table_config_heads'))for(const prefix of roomOwners.get(row.room_id)??[])await activateConfig(row.room_id,row.version,prefix);
 for(const row of await rows('locked-rooms','SELECT room_id,body FROM croupier_game.shared_table_rooms')){
  const body=decode(row.body);if(body?.configVersion)await activateConfig(row.room_id,body.configVersion);
 }
 counts.activePackages=activePackages.size;counts.activeConfigs=activeConfigs.size;counts.currentDrafts=draftHeads.size;
 const media=await rows('media','SELECT environment_id,workspace_id,id,revision,record FROM croupier_studio.media_records');
 for(const row of media)if(row.record?.deletion?.state!=='deleted')add(decode(row.record));
 // 021 is deployment-optional. Absence is complete only when its whole schema
 // and ledger entry are absent in this same transaction, never after a SQL error.
 const materialSchema=(await client.query(`/* runtime-retirement:material-schema */ SELECT
  EXISTS(SELECT 1 FROM croupier_studio.storage_migrations WHERE version='021') AS installed,
  to_regclass('croupier_studio.operator_materials') IS NOT NULL AS materials,
  to_regclass('croupier_studio.operator_material_policies') IS NOT NULL AS policies,
  to_regclass('croupier_studio.operator_ai_attempts') IS NOT NULL AS attempts`)).rows?.[0];
 const materialFlags=['installed','materials','policies','attempts'].map(key=>materialSchema?.[key]);
 if(materialFlags.every(value=>value===false))counts.materials=0;
 else if(materialFlags.every(value=>value===true)){
  for(const row of await rows('materials','SELECT asset FROM croupier_studio.operator_materials'))add(decode(row.asset));
 }else fail('coverage_incomplete',503);
 for(const row of await rows('journals',`SELECT value FROM (
  SELECT profile AS value FROM croupier_studio.forge_dealers
  UNION ALL SELECT jsonb_build_array(request,result) FROM croupier_studio.forge_jobs WHERE status NOT IN ('succeeded','failed','cancelled')
  UNION ALL SELECT value FROM croupier_studio.speech_reply_records
  UNION ALL SELECT package_metadata FROM croupier_studio.speech_requests WHERE package_metadata IS NOT NULL
  UNION ALL SELECT b.media_references FROM croupier_studio.moving_speech_bindings b JOIN croupier_studio.gpu_sessions s
    ON s.environment_id=b.environment_id AND s.session_id=b.session_id WHERE s.released_at_ms IS NULL
 ) owners`))add(decode(row.value));
 const speech=await inspectRuntimeSpeechInputs(client,speechInputs,media,add);
 if(candidates.some(entry=>runtimeObjectRetirementMatches(entry,refs)))fail('active_consumer');
 return {counts,complete:true,speech};
}

async function schemaFor(options){
 const schema=await (options.schemaCheck??planStudioMigrations)({pool:options.pool});
 if(!isStudioMigrationPlanReady(schema))fail('schema_unverified');return schema;
}
async function transaction(options,write,work){
 let client,begun=false,discard=false;const operation=options[operationConnection];
 try{
  checkAbort(options.signal);
  client=operation?.client??await options.pool.connect();await client.query(write?'BEGIN':'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  await client.query("SET LOCAL statement_timeout='30000ms'; SET LOCAL lock_timeout='3000ms'; SET LOCAL idle_in_transaction_session_timeout='60000ms'");
  if(write){
   await client.query('/* runtime-retirement:migration-lock */ SELECT pg_advisory_xact_lock($1::integer,$2::integer)',[1129467987,1398035778]);
   await lockLayerAssetScope((sql,args)=>client.query(sql,args),options.prepared.scope);
   await lockLayerAssetWriter((sql,args)=>client.query(sql,args),options.prepared.scope);
   await client.query(`/* runtime-retirement:object-locks */ SELECT pg_advisory_xact_lock(hashtextextended(key,0))
    FROM (SELECT unnest($1::text[]) AS key ORDER BY key) ordered`,[options.prepared.candidates.map(entry=>'croupier:managed-media:'+entry.object.pathname).sort()]);
   await lockRuntimeSpeechEnvironments(client,options.prepared.scope);
  }
  checkAbort(options.signal);const result=await work(client);checkAbort(options.signal);
  const committed=await client.query('COMMIT');begun=false;if(committed?.command==='ROLLBACK')fail('rolled_back',503);checkAbort(options.signal);return result;
 }catch(error){if(begun&&!operation?.discard)try{await client.query('ROLLBACK');}catch{discard=true;if(operation)operation.discard=true;}throw studioStorageFailure(error);}
 finally{if(!operation)client?.release(discard);}
}
// Stable per-object session locks serialize rebind and provider execution even
// after their short SQL transactions commit. Lock order is sorted operations ->
// migration -> Studio scope/writer -> object -> sorted speech. Runtime writers
// never acquire operations locks. Reuse this client for every transaction so a
// pool with max=1 works, without holding writer locks during provider I/O.
// Required pool-port contract: connect() owns one verified PostgreSQL backend
// until release(), exposing its error/end events through on/removeListener.
// A transaction-pooling proxy is unsupported, even if its JS client stays the
// same. Loss aborts subsequent work, not a delete already sent to the provider;
// assertCutover must fence recovery until those requests are verified terminal.
async function withOperationLocks(options,prepared,work){
 const client=await options.pool.connect(),operation={client,discard:false},controller=new AbortController();let begun=false,locked=false,failure;
 const keys=prepared.candidates.map(entry=>'croupier:runtime-retirement-operation:'+entry.object.pathname).sort();
 const connectionLost=()=>{operation.discard=true;controller.abort(new StudioStorageError('studio_runtime_retirement_operation_connection_lost',503));};
 const userAborted=()=>controller.abort(options.signal.reason),signal=controller.signal;
 try{
  if(typeof client.on!=='function'||typeof client.removeListener!=='function'){operation.discard=true;fail('operation_connection_events_required',503);}
  client.on('error',connectionLost);client.on('end',connectionLost);
  options.signal?.addEventListener('abort',userAborted,{once:true});if(options.signal?.aborted)userAborted();
  checkAbort(signal);
  await client.query('BEGIN');begun=true;
  await client.query("SET LOCAL statement_timeout='30000ms'; SET LOCAL lock_timeout='3000ms'; SET LOCAL idle_in_transaction_session_timeout='60000ms'");
  checkAbort(signal);
  // Ordinality preserves the existing JS key order independently of DB collation.
  try{await client.query(`/* runtime-retirement:operation-lock */ SELECT pg_advisory_lock(hashtextextended(key,0))
   FROM unnest($1::text[]) WITH ORDINALITY AS keys(key,position) ORDER BY position`,[keys]);}
  catch(error){operation.discard=true;throw error;} // A partially acquired batch must never return to the pool.
  locked=true;checkAbort(signal);
  const committed=await client.query('COMMIT');begun=false;if(committed?.command==='ROLLBACK')fail('rolled_back',503);
  checkAbort(signal);
  const result=await work({...options,prepared,signal,[operationConnection]:operation});checkAbort(signal);return result;
 }catch(error){failure=studioStorageFailure(error);throw failure;}
 finally{
  let cleanupError;
  if(begun&&!operation.discard)try{await client.query('ROLLBACK');}catch(error){operation.discard=true;cleanupError=error;}
  if(!operation.discard&&locked){
   try{const result=await client.query(`/* runtime-retirement:operation-unlock */ SELECT pg_advisory_unlock(hashtextextended(key,0)) AS unlocked
    FROM unnest($1::text[]) WITH ORDINALITY AS keys(key,position) ORDER BY position`,[[...keys].reverse()]);
    if(result.rows?.length!==keys.length||result.rows.some(row=>row.unlocked!==true))throw Error('operation_unlock_failed');
   }catch{operation.discard=true;cleanupError=new StudioStorageError('studio_runtime_retirement_operation_unlock_failed',503);}
  }
  try{await client.release(operation.discard);}catch(error){cleanupError??=error;}
  for(const cleanup of [()=>options.signal?.removeEventListener('abort',userAborted),()=>client.removeListener?.('error',connectionLost),()=>client.removeListener?.('end',connectionLost)]){
   try{cleanup();}catch(error){cleanupError??=error;}
  }
  if(!failure){checkAbort(signal);if(cleanupError)throw studioStorageFailure(cleanupError);}
 }
}
async function current(client,prepared,schema){
 const target=(await client.query('/* runtime-retirement:target */ SELECT current_database() AS database,current_user AS role,inet_server_addr()::text AS address,inet_server_port() AS port')).rows?.[0];
 if(!target||!same(target,schema.target))fail('target_changed');
 const ledger=(await client.query('/* runtime-retirement:ledger */ SELECT version,checksum,structure_checksum FROM croupier_studio.storage_migrations ORDER BY version')).rows;
 if(!same(ledger,schema.applied.map(row=>({version:row.version,checksum:row.checksum,structure_checksum:row.structureChecksum}))))fail('schema_unverified');
 const rows=(await client.query('/* runtime-retirement:catalog */ SELECT revision,value FROM croupier_studio.runtime_media_catalogs WHERE environment_id=$1 AND workspace_id=$2',[prepared.scope.environment,prepared.scope.workspaceId])).rows;
 if(rows?.length!==1)fail('catalog_required');return {target,catalog:validateRuntimeCatalogRecord(rows[0])};
}
// Inspect one consistent committed snapshot without excluding runtime readers.
// Reacquire the existing writer/object/speech fences, then accept that inspection
// only if every inspected input still has exactly the same version. A writer
// that won the race is observed on a NEW snapshot; no scan runs under these locks.
// Reuse the operation connection (including max=1 pools), never a second backend.
async function withInspectedConsumers(options,schema,speechInputs,work){
 for(let attempt=0;attempt<3;attempt++){
  const inspected=await transaction(options,false,async client=>{
   const state=await current(client,options.prepared,schema);
   const proof=await inspectRuntimeObjectConsumers(client,options.prepared.candidates,speechInputs);
   return {...state,proof,fingerprint:await runtimeRetirementSnapshot(client,schema)};
  });
  const result=await transaction(options,true,async client=>{
   if(inspected.fingerprint!==await runtimeRetirementSnapshot(client,schema))return {retry:true};
   return {value:await work(client,inspected)};
  });
  if(!result.retry)return result.value;
 }
 fail('consumers_changed');
}
function preparedFor(options){
 // Re-derive from the caller's preimage rather than trusting a serialized plan.
 return prepareRuntimeObjectRetirement(options);
}
function planFor(prepared,target,catalog,speech,previousPlanHash){
 const body={schemaVersion:1,...prepared,target,expectedRevision:catalog.revision,speech,...(previousPlanHash?{previousPlanHash}:{})};return freeze({...body,planHash:hash(body)});
}
function checkedPlan(options,prepared){
 const plan=structuredClone(options.expectedPlan),{planHash,...body}=plan??{};
 if(planHash!==hash(body)||!same({...prepared},{scope:plan.scope,storeId:plan.storeId,sourceCatalogRevision:plan.sourceCatalogRevision,candidates:plan.candidates}))fail('plan_changed');
 return freeze(plan);
}
async function cutover(options,plan,stage){
 checkAbort(options.signal);
 if(options.confirm!==true||typeof options.assertCutover!=='function')fail('cutover_required');
 // This trusted adapter must examine the reviewed operational receipt, not
 // interpret READY, elapsed wall time or these fields as process-drain proof.
 // It must also fence rebind/resume after connection loss until every earlier
 // provider request is verified terminal; abort/promise rejection is not proof.
 const receipt=await options.assertCutover({plan,stage,signal:options.signal});
 checkAbort(options.signal);
 if(receipt?.planHash!==plan.planHash||receipt?.storeId!==plan.storeId||!same(receipt?.target,plan.target)||!(/^[a-f0-9]{64}$/).test(receipt?.receiptHash??''))fail('cutover_required');
 return receipt;
}
async function save(client,prepared,catalog,entries,actor){
 const value=validateRuntimeMediaCatalog({...catalog.value,runtimeObjectRetirements:entries}),revision=runtimeCatalogRevision(value);
 const rows=(await client.query(`/* runtime-retirement:cas */ UPDATE croupier_studio.runtime_media_catalogs SET revision=$3,value=$4::jsonb,updated_at=now()
  WHERE environment_id=$1 AND workspace_id=$2 AND revision=$5 RETURNING revision,value`,[prepared.scope.environment,prepared.scope.workspaceId,revision,runtimeCatalogJson(value),catalog.revision])).rows;
 if(rows?.length!==1||!same(validateRuntimeCatalogRecord(rows[0]),{revision,value}))fail('conflict');
 await client.query(`/* runtime-retirement:audit */ INSERT INTO croupier_studio.audit_events(environment_id,workspace_id,event_id,action,subject,revision,actor)
  VALUES($1,$2,$3::uuid,'import_document','runtime-object-retirement',$4,$5)`,[prepared.scope.environment,prepared.scope.workspaceId,randomUUID(),revision,actor]);
 return revision;
}
function selectedEntries(catalog,plan,planHash=plan.planHash){
 const entries=catalog.value.runtimeObjectRetirements??[];
 return plan.candidates.map(candidate=>{
  const entry=entries.find(item=>item.object.pathname===candidate.object.pathname);
  if(!entry||!same(Object.fromEntries(Object.keys(candidate).map(key=>[key,entry[key]])),candidate)||entry.planHash!==planHash)fail('pending_mismatch');
  return entry;
 });
}
function pendingBatch(catalog,plan,planHash=plan.planHash){
 const selected=selectedEntries(catalog,plan,planHash);
 if(catalog.value.runtimeObjectRetirements.filter(entry=>entry.planHash===planHash).length!==selected.length)fail('pending_mismatch');
 if(!selected.some(entry=>entry.state==='pending'))fail('pending_state_changed');
 return selected;
}

export async function planRuntimeObjectRetirement(options={}){
 const prepared=preparedFor(options),schema=await schemaFor(options),speechInputs=await loadRuntimeSpeechInputs(options);
 return transaction({...options,prepared},false,async client=>{
  const {target,catalog}=await current(client,prepared,schema);
  if((catalog.value.runtimeObjectRetirements??[]).some(entry=>prepared.candidates.some(candidate=>entry.object.pathname===candidate.object.pathname)))fail('already_planned');
  const proof=await inspectRuntimeObjectConsumers(client,prepared.candidates,speechInputs);
  return {plan:planFor(prepared,target,catalog,proof.speech),proof};
 });
}
/** Explicit proposal only: keep the entire original unfinished batch fenced while
 * reassessing every consumer and validating its snapshot under writer locks. The
 * proposal needs its own cutover receipt and CAS before resume can use it. */
export async function replanPendingRuntimeObjectRetirement(options={}){
 const prepared=preparedFor(options),previous=checkedPlan(options,prepared),schema=await schemaFor(options),speechInputs=await loadRuntimeSpeechInputs(options);
 return withOperationLocks(options,prepared,locked=>withInspectedConsumers(locked,schema,speechInputs,async(client,{target,catalog,proof})=>{
  if(!same(target,previous.target))fail('target_changed');
  pendingBatch(catalog,previous);
  return {plan:planFor(prepared,target,catalog,proof.speech,previous.planHash),proof};
 }));
}
/** CAS and audit commit together. Repeated calls accept only the exact same fences. */
export async function markRuntimeObjectsPending(options={}){
 const prepared=preparedFor(options),plan=checkedPlan(options,prepared),actor=validateActor(options.actor),schema=await schemaFor(options),speechInputs=await loadRuntimeSpeechInputs(options);
 return withOperationLocks(options,prepared,async locked=>{
 await cutover(locked,plan,plan.previousPlanHash?'replan':'pending');
 return withInspectedConsumers(locked,schema,speechInputs,async(client,{target,catalog,proof})=>{
  if(!same(target,plan.target))fail('target_changed');
  if(!same(proof.speech,plan.speech))fail('plan_changed');
  if(plan.previousPlanHash){
   const existing=catalog.value.runtimeObjectRetirements??[];
   if(existing.some(entry=>entry.planHash===plan.planHash)){selectedEntries(catalog,plan);return {revision:catalog.revision,changed:false};}
   pendingBatch(catalog,plan,plan.previousPlanHash);
   if(!same(planFor(prepared,target,catalog,proof.speech,plan.previousPlanHash),plan))fail('plan_changed');
   // planHash remains common to the entire original batch, so a later proposal
   // cannot silently omit completed members. Preserve their original deletion
   // token and all other proof fields across any number of rebindings.
   const entries=existing.map(entry=>entry.planHash===plan.previousPlanHash?{...entry,planHash:plan.planHash,
    ...(entry.state==='deleted'?{deletedPlanHash:entry.deletedPlanHash??entry.planHash}:{})}:entry);
   return {revision:await save(client,prepared,catalog,entries,actor),changed:true};
  }
  if((catalog.value.runtimeObjectRetirements??[]).some(entry=>prepared.candidates.some(candidate=>entry.object.pathname===candidate.object.pathname))){selectedEntries(catalog,plan);return {revision:catalog.revision,changed:false};}
  if(!same(planFor(prepared,target,catalog,proof.speech),plan))fail('plan_changed');
  checkAbort(locked.signal);const requestedAt=new Date().toISOString();
  const entries=[...(catalog.value.runtimeObjectRetirements??[]),...prepared.candidates.map(candidate=>({...candidate,planHash:plan.planHash,actor,requestedAt,state:'pending'}))];
  return {revision:await save(client,prepared,catalog,entries,actor),changed:true};
 });});
}

/** Provider-only port: head must return null for verified absence, or the exact
 * full SHA/size/content-type tuple after uncached verification. delete accepts
 * exactly one tuple, no prefixes. No cache/path handle is passed to this port. */
export async function resumeRuntimeObjectRetirement(options={}){
 const prepared=preparedFor(options),plan=checkedPlan(options,prepared),actor=validateActor(options.actor),schema=await schemaFor(options),provider=options.provider;
 if(!provider||['verifyStore','head','delete'].some(key=>typeof provider[key]!=='function'))fail('provider_required');
 const speechInputs=await loadRuntimeSpeechInputs(options);
 return withOperationLocks(options,prepared,async locked=>{
 await cutover(locked,plan,'resume');
 const read=()=>withInspectedConsumers(locked,schema,speechInputs,async(client,{target,catalog,proof})=>{
  if(!same(target,plan.target))fail('target_changed');
  if(!same(proof.speech,plan.speech))fail('plan_changed');
  return selectedEntries(catalog,plan);
 });
 // Committed pending is read in a fresh transaction before any provider I/O.
 let completed=0;
 for(const candidate of prepared.candidates){
  await cutover(locked,plan,'provider');
  const entry=(await read()).find(item=>item.object.pathname===candidate.object.pathname);
  if(await provider.verifyStore({signal:locked.signal})!==plan.storeId)fail('store_changed');
  const object=freeze(structuredClone(entry.object)),head=await provider.head(object,{signal:locked.signal});
  checkAbort(locked.signal);
  if(head!==null&&!same(head,object))fail('provider_identity_changed');
  if(entry.state==='deleted'){
   if(head!==null)fail('deleted_object_reappeared');completed++;continue;
  }
  if(head!==null)await provider.delete(object,{signal:locked.signal});
  checkAbort(locked.signal);
  if(await provider.head(object,{signal:locked.signal})!==null)fail('provider_not_absent');
  await cutover(locked,plan,'complete');
  await withInspectedConsumers(locked,schema,speechInputs,async(client,{target,catalog,proof})=>{
   if(!same(target,plan.target))fail('target_changed');
   if(!same(proof.speech,plan.speech))fail('plan_changed');
   const selected=selectedEntries(catalog,plan).find(item=>item.object.pathname===object.pathname);
   if(selected.state==='deleted')return;
   const entries=catalog.value.runtimeObjectRetirements.map(item=>item.object.pathname===object.pathname?{...item,state:'deleted',deletedAt:new Date().toISOString()}:item);
   await save(client,prepared,catalog,entries,actor);
  });completed++;
 }
 return {planHash:plan.planHash,completed};
 });
}
