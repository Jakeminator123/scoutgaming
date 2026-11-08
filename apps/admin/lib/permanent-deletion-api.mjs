// Ta bort: bolag, spelbord och miljöer (Admin, `resource-delete-check` och `resource-delete`), enligt Jakobs
// beslut Q7 (2026-11-04): ingen papperskorg, inget Ångra-fönster och ingen spärr. Kontrollen visar konsekvensen,
// raderingen tar bort objektet i ett steg. Båda bygger samma plan i samma transaktion; kontrollen svarar med
// vad som påverkas och en token över alla revisioner planen läste, och raderingen kräver samma token (och
// objektets namn när klienten skickar det).
//
// `requires` är det enda som stoppar, och bara när servern annars skulle lämna en referens till något som
// inte finns: ett spelbord som visar miljön behöver dagens ersättare (`useStandard`), och standardutseendet
// pekar på exakt ett spelbord och en miljö. Papperskorgsläge, spelare, saldo, nycklar och publicerade
// versioner stoppar aldrig.
//
// Journal, ledger och publiceringshistorik raderas aldrig: ingen rad i operator_audit_events,
// operator_packages, document_history eller spelmotorns tabeller tas bort, och inga Blob-objekt rörs här.
//   spelbord → en ny paketversion utan spelbordet (journal: package.publish med lifecycle.deleted); dess
//              spelinställningsutkast tas bort ur administrationen. Ett spelbord i den gamla papperskorgen
//              tas bort ur livscykeln på samma sätt.
//   miljö    → projektet sparas utan miljön (journal: document_history och audit_events save_document).
//   bolag    → bolaget stängs (suspended) och får en sista paketversion utan spelbord och med `deletedAt` i
//              livscykeln (journal: package.publish med lifecycle.deleted). Bolagsraden, journalen, paketen,
//              spelarna, nycklarna och bolagets material finns kvar som historik; id och slug återanvänds
//              aldrig. Ett borttaget bolag kan inte återställas och visas inte i Admins listor.
import {createHash} from 'node:crypto';
import {sceneStandardRetirementPlan,SCENE_RETIREMENT_MUTATION} from './scene-standard-retirement.mjs';
import * as savedGameDocumentContract from '../../../packages/studio-registry/server/document-contract.mjs';
import {canonicalStudioJson,StudioStorageError,validateStudioScope} from '../../../packages/studio-registry/server/document-contract.mjs';
import {createOperatorStore} from '../../../packages/operators/server/operator-store.mjs';
import {readOperatorLifecycle,withOperatorLifecycle,isDeletedOperatorLifecycle} from '../../../packages/operators/server/operator-lifecycle.mjs';
import {readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {packageRoomsFor} from '../../../packages/presentation/server/package-rooms.mjs';
import {createSavedGamePolicy} from '../../../packages/presentation/server/saved-game-policy.mjs';
import {isPresentationRoom} from '../../../packages/presentation/contracts/presentation-room.mjs';
import {gameLaneConfiguration} from '../../../packages/presentation/contracts/game-lanes.mjs';
import {validateProject} from '../../../packages/presentation/contracts/studio-model.mjs';
import {compositionLabel} from '../../../packages/navigation/control-flow.mjs';
import {nativeFilmedPlanningMutations} from './presentation-runtime-readiness.mjs';
import {operatorAuditContext} from './operator-audit-context.mjs';
import {isStudioRole} from '../../../packages/studio-access/studio-access-policy.mjs';
import {DELETION_KEEPS} from './deletion-contract.mjs';

const {validateStudioGameAdministration}=createSavedGamePolicy({documentContract:savedGameDocumentContract});
const fail=(code,status=409)=>{throw new StudioStorageError(code,status);};
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(value);
const KINDS=['operator','room','composition'];
// Fasta kravkoder; klienten översätter dem och listar `items` (id och namn) under texten.
export const RESOURCE_DELETE_REQUIREMENTS=Object.freeze(['room_standard_appearance','operator_standard_appearance',
 'composition_used_by_rooms','composition_used_by_archived_rooms','composition_assigned','composition_project_reference']);
const rows=result=>Array.isArray(result)?result:Array.isArray(result?.rows)?result.rows:fail('studio_storage_unavailable',503);

function bodyOf(body,withConfirmation){
 const keys=['kind','id',...(Object.hasOwn(body??{},'useStandard')?['useStandard']:[]),...(body?.kind==='room'?['operatorId']:[]),
  ...(withConfirmation?['token',...(Object.hasOwn(body??{},'confirmName')?['confirmName']:[])]:[])];
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(',')!==[...keys].sort().join(','))fail('studio_invalid_request',400);
 if(!KINDS.includes(body.kind)||!id(body.id)||body.kind==='room'&&!id(body.operatorId))fail('studio_invalid_request',400);
 if(Object.hasOwn(body,'useStandard')&&(body.kind!=='composition'||body.useStandard!==true))fail('studio_invalid_request',400);
 if(withConfirmation&&(typeof body.token!=='string'||!/^[a-f0-9]{64}$/.test(body.token)
  ||Object.hasOwn(body,'confirmName')&&(typeof body.confirmName!=='string'||body.confirmName.length>200)))fail('studio_invalid_request',400);
 return body;
}

// Generated playback entries have no purpose once their last room is gone; explicit configurations stay.
// The company's game-settings drafts for these rooms go with them.
function withoutRooms(administration,ids,operatorId){
 const next=structuredClone(administration),config=gameLaneConfiguration(next),owned=room=>room.operatorId===operatorId&&ids.has(room.id);
 const adapters=new Set(next.rooms.filter(owned).map(room=>room.gameLaneId));
 next.rooms=next.rooms.filter(room=>!owned(room));
 if(adapters.size){
  next.gameLanes=config.gameLanes.filter(lane=>!adapters.has(lane.id)||!lane.id.startsWith('room-lane-')||next.rooms.some(room=>room.gameLaneId===lane.id));
  next.gameLane=next.gameLanes.some(lane=>lane.id===config.gameLane)?config.gameLane:next.gameLanes[0]?.id??null;
 }
 if(Array.isArray(next.roomGameConfigs))next.roomGameConfigs=next.roomGameConfigs.filter(row=>!(row?.operatorId===operatorId&&ids.has(row?.roomId)));
 return next;
}

export function createPermanentDeletionApi({repository,scope,now=Date.now}={}){
 scope=validateStudioScope(scope);
 if(!repository?.transaction||!repository?.withTransactionClient||canonicalStudioJson(repository.scope)!==canonicalStudioJson(scope))fail('studio_storage_unavailable',503);
 const trusted=context=>{if(!isStudioRole(context.actor?.role)||typeof context.actor?.user!=='string'||!context.actor.user
  ||canonicalStudioJson(validateStudioScope(context.scope))!==canonicalStudioJson(scope))fail('studio_request_rejected',403);};
 const params=[scope.environment,scope.workspaceId];

 // The transaction client takes the scope as $1/$2 on every statement, also on catalog reads.
 const scoped='$1::text IS NOT NULL AND $2::text IS NOT NULL';
 // The catalog is readable by every role, so a lookup never poisons the transaction. 'absent' means the
 // table does not exist; 'unreadable' means it exists but this role cannot read it (schema or table).
 async function access(client,schema,table){
  const [row]=rows(await client.query(`SELECT has_schema_privilege(n.oid,'USAGE') AND has_table_privilege(c.oid,'SELECT') AS readable
   FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE ${scoped} AND n.nspname=$3 AND c.relname=$4 AND c.relkind IN ('r','p','v','m','f')`,[...params,schema,table]));
  return !row?'absent':row.readable===true?'readable':'unreadable';
 }
 async function column(client,schema,table,name){
  return rows(await client.query(`SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid
   JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE ${scoped} AND n.nspname=$3 AND c.relname=$4 AND a.attname=$5
   AND a.attnum>0 AND NOT a.attisdropped`,[...params,schema,table,name])).length>0;
 }
 // Bolagsraden låses innan planen läses. Det serialiserar mot Studios egna skrivningar på bolaget (status,
 // paket, roller), så planen och raderingen ser samma bolag.
 async function lockOperator(client,operatorId){
  await client.query(`SELECT 1 FROM croupier_studio.operators WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 FOR UPDATE`,[...params,operatorId]);
 }
 async function readState(operators){
  const administration=await repository.readDocument('administration'),project=await repository.readDocument('project');
  if(!administration||!project)fail('studio_document_missing',503);
  const companies=[];
  for(const operator of await operators.listOperators()){
   const pack=await operators.getCurrentPackage(operator.id),lifecycle=readOperatorLifecycle(pack?.branding);
   companies.push({operator,pack,lifecycle,deleted:isDeletedOperatorLifecycle(lifecycle)});
  }
  return {administration,project,companies};
 }
 // The token binds every authority the plan read: both documents and each company's head and status.
 const tokenOf=(body,state)=>createHash('sha256').update(canonicalStudioJson({scope,kind:body.kind,id:body.id,operatorId:body.operatorId??null,
  project:state.project.revision,administration:state.administration.revision,
  companies:state.companies.map(({operator,pack})=>({id:operator.id,status:operator.status,revision:pack?.revision??null}))})).digest('hex');
 const named=(rows_,name=row=>row.name)=>rows_.map(row=>({id:row.id,name:name(row)}));
 const roomView=(room,state,published)=>({id:room.id,name:room.name,operatorId:room.operatorId,state,published});

 async function roomPlan(state,body){
  const company=state.companies.find(row=>row.operator.id===body.operatorId);
  if(!company||company.deleted)fail('studio_operator_not_found',404);
  const entry=company.lifecycle.rooms.find(row=>row.room.id===body.id);
  const live=state.administration.value.rooms.find(room=>isPresentationRoom(room)&&room.id===body.id&&room.operatorId===body.operatorId);
  if(!entry&&!live)fail('studio_room_not_found',404);
  // The removal publishes the company's next version; check and delete refuse alike without one.
  if(!company.pack)fail('studio_operator_package_missing');
  const room=live??entry.room,requires=[],standard=state.project.value.standardAppearance;
  // The standard appearance is read from exactly this room's published settings.
  if(standard?.operatorId===body.operatorId&&standard.roomId===body.id)requires.push({code:'room_standard_appearance',items:[]});
  const drafts=(Array.isArray(state.administration.value.roomGameConfigs)?state.administration.value.roomGameConfigs:[])
   .filter(row=>row?.roomId===body.id&&row?.operatorId===body.operatorId).length;
  const published=Boolean(live&&company.pack?.tables.includes(room.id));
  return {name:room.name,requires,company,entry,live,
   affects:{operators:named([company.operator]),rooms:[roomView(room,live?room.state:'archived',published)],
    versions:company.pack?[{operatorId:company.operator.id,packageRevision:company.pack.revision}]:[],compositions:[]},
   removes:{room:true,trashEntry:Boolean(entry),gameSettingsDrafts:drafts}};
 }
 async function compositionPlan(state,body){
  const lane=(state.project.value.lanes??[]).find(row=>row.id===body.id);
  if(!lane)fail('studio_composition_not_found',404);
  const companyName=operatorId=>state.companies.find(row=>row.operator.id===operatorId)?.operator.name??operatorId;
  const requires=[];
  if(state.project.value.standardAppearance?.presentationLaneId===lane.id)requires.push({code:'composition_project_reference',items:[]});
  // Dagens kontrakt för ersättare: ett spelbord eller ett aktivt bolag som visar miljön behöver standardutseendet
  // (`useStandard`) i stället; utan ersättare skulle spelbordet peka på en miljö som inte finns.
  const rooms=state.administration.value.rooms.filter(room=>isPresentationRoom(room)&&room.presentationLaneId===lane.id);
  if(rooms.length)requires.push({code:'composition_used_by_rooms',items:named(rooms,room=>`${room.name} (${companyName(room.operatorId)})`)});
  const archived=state.companies.flatMap(({operator,lifecycle})=>lifecycle.rooms.filter(row=>row.room.presentationLaneId===lane.id)
   .map(row=>({id:row.room.id,name:`${row.room.name} (${operator.name})`})));
  if(archived.length)requires.push({code:'composition_used_by_archived_rooms',items:archived});
  // A suspended company's package is not served; its frozen copy is publication history.
  const assigned=state.companies.filter(({operator,pack})=>operator.status==='active'&&pack?.lanes.includes(lane.id)).map(({operator})=>operator);
  if(assigned.length)requires.push({code:'composition_assigned',items:named(assigned)});
  const next=structuredClone(state.project.value);next.lanes=(next.lanes??[]).filter(row=>row.id!==lane.id);
  let project=null;
  try{project=validateProject(next);}catch{if(!requires.some(row=>row.code==='composition_project_reference'))requires.push({code:'composition_project_reference',items:[]});}
  return {name:compositionLabel(lane.label),requires,project,
   affects:{operators:named(assigned),versions:[],compositions:[{id:lane.id,name:compositionLabel(lane.label)}],
    rooms:rooms.map(room=>roomView(room,room.state,Boolean(state.companies.find(row=>row.operator.id===room.operatorId)?.pack?.tables.includes(room.id))))},
   removes:{composition:true},replacementAvailable:Boolean(state.project.value.standardAppearance)};
 }
 // Spelare, nycklar och material visas som konsekvens men raderas aldrig: saldo och historik är ledger.
 async function operatorReach(client,operatorId){
  const unreadable=[],result={players:0,apiKeys:[],materials:0};
  const keyTable=await access(client,'croupier_auth','api_keys');
  const keyColumn=keyTable==='readable'&&await column(client,'croupier_auth','api_keys','operator_id');
  if(keyTable==='unreadable')unreadable.push('croupier_auth.api_keys');
  else if(keyColumn){
   result.apiKeys=named(rows(await client.query(`SELECT id,name FROM croupier_auth.api_keys WHERE ${scoped} AND operator_id=$3 ORDER BY id LIMIT 100`,[...params,operatorId])));
  }
  // Före game-014 saknar spelarna kolumnen operator_id; partnerspelare nås därför också via bolagets nyckel,
  // och roulettens globala historik bär bolaget även utan den.
  const playerTable=await access(client,'croupier_game','players'),sources=[];
  if(playerTable==='unreadable')unreadable.push('croupier_game.players');
  if(playerTable==='readable'&&await column(client,'croupier_game','players','operator_id'))sources.push('SELECT id FROM croupier_game.players WHERE operator_id=$3');
  if(keyColumn){
   const mapTable=await access(client,'croupier_game','partner_players');
   if(mapTable==='unreadable')unreadable.push('croupier_game.partner_players');
   else if(mapTable==='readable')sources.push('SELECT m.player_id AS id FROM croupier_game.partner_players m JOIN croupier_auth.api_keys k ON k.id=m.key_id WHERE k.operator_id=$3');
  }
  const rouletteTable=await access(client,'croupier_game','roulette_tables');
  if(rouletteTable==='unreadable'||rouletteTable==='readable'&&(!await column(client,'croupier_game','roulette_tables','operator_id')||!await column(client,'croupier_game','roulette_tables','player_id')))unreadable.push('croupier_game.roulette_tables');
  else if(rouletteTable==='readable')sources.push('SELECT DISTINCT player_id AS id FROM croupier_game.roulette_tables WHERE operator_id=$3');
  if(sources.length)result.players=Number(rows(await client.query(`SELECT count(*)::integer AS n FROM (${sources.join(' UNION ')}) s WHERE ${scoped}`,[...params,operatorId]))[0].n);
  const materialTable=await access(client,'croupier_studio','operator_materials');
  if(materialTable==='unreadable')unreadable.push('croupier_studio.operator_materials');
  if(materialTable==='readable')result.materials=Number(rows(await client.query(`SELECT count(DISTINCT material_id)::integer AS n FROM croupier_studio.operator_materials
   WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3`,[...params,operatorId]))[0].n);
  return {...result,coverage:unreadable.length?'incomplete':'complete',unreadable};
 }
 async function operatorPlan(state,body,client){
  const company=state.companies.find(row=>row.operator.id===body.id);
  if(!company||company.deleted)fail('studio_operator_not_found',404);
  const {operator,lifecycle,pack}=company,requires=[],standard=state.project.value.standardAppearance;
  if(standard?.operatorId===operator.id)requires.push({code:'operator_standard_appearance',items:[]});
  const live=state.administration.value.rooms.filter(room=>room.operatorId===operator.id);
  const packages=Number(rows(await client.query(`SELECT count(*)::integer AS n FROM croupier_studio.operator_packages
   WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3`,[...params,operator.id]))[0].n);
  const reach=await operatorReach(client,operator.id);
  return {name:operator.name,requires,company,live,
   // Versions, players, keys and material are what the company leaves behind: none of it is deleted.
   affects:{operators:named([operator]),rooms:[...live.map(room=>roomView(room,room.state,Boolean(pack?.tables.includes(room.id)))),
    ...lifecycle.rooms.map(entry=>roomView(entry.room,'archived',false))],
    versions:pack?[{operatorId:operator.id,packageRevision:pack.revision}]:[],compositions:[],
    publishedVersions:packages,players:reach.players,apiKeys:reach.apiKeys,materials:reach.materials,coverage:reach.coverage},
   removes:{company:true,rooms:live.length,trashRooms:lifecycle.rooms.length}};
 }
 async function plan(body,operators,client){
  if(body.useStandard){
   const value=await sceneStandardRetirementPlan({repository,id:body.id});
   // The plan refuses unless every affected room is in its active company's current package, so each one is
   // published; its state is the saved one, not assumed live.
   const saved=value.administrationDocument.value.rooms;
   const roomState=room=>saved.find(row=>row.id===room.id&&row.operatorId===room.operatorId)?.state??null;
   return {...value,requires:value.blockers??[],affects:{operators:[],rooms:value.replacement.rooms.map(room=>({...room,state:roomState(room),published:true})),versions:[],
    compositions:[{id:body.id,name:value.name}]}};
  }
  if(body.kind!=='composition')await lockOperator(client,body.kind==='operator'?body.id:body.operatorId);
  const state=await readState(operators);
  const result=body.kind==='room'?await roomPlan(state,body):body.kind==='composition'?await compositionPlan(state,body):await operatorPlan(state,body,client);
  return {...result,state,token:tokenOf(body,state)};
 }
 // `blockers` repeats `requires` for the clients that still read the old field during the transition.
 const publicPlan=(body,value)=>({kind:body.kind,id:body.id,...(body.operatorId?{operatorId:body.operatorId}:{}),name:value.name,
  allowed:value.requires.length===0,requires:value.requires,blockers:value.requires,affects:value.affects,removes:value.removes,keeps:[...DELETION_KEEPS],
...(value.replacementAvailable!==undefined?{replacementAvailable:value.replacementAvailable}:{}),
  token:value.token,...(value.replacement?{replacement:value.replacement}:{})});
 const retainPackage=async pack=>{
  const presentation=readPackagePresentation(pack);
  if(presentation&&repository.withMutationContext)await repository.withMutationContext(async()=>{},[{kind:'presentation-package',value:presentation},...nativeFilmedPlanningMutations(pack)]);
 };

 async function apply(context,body,value,operators){
  const actor=context.actor.user,audit=operatorAuditContext(context.actor);
  if(body.kind==='room'){
   const {company,entry,live,state}=value,pack=company.pack;
   if(!pack)fail('studio_operator_package_missing');
   await retainPackage(pack);
   const lifecycle=structuredClone(company.lifecycle);lifecycle.rooms=lifecycle.rooms.filter(row=>row.room.id!==body.id);
   const administration=withoutRooms(state.administration.value,new Set([body.id]),company.operator.id);
   let administrationRevision=state.administration.revision;
   if(canonicalStudioJson(administration)!==canonicalStudioJson(state.administration.value))
    administrationRevision=(await repository.saveDocument('administration',{value:validateStudioGameAdministration(administration),expectedRevision:state.administration.revision,actor})).revision;
   const branding=structuredClone(pack.branding);if(branding.roomOverrides)delete branding.roomOverrides[body.id];
   const input={actor,audit,operatorId:company.operator.id,expectedRevision:pack.revision,lanes:[...pack.lanes],games:[...pack.games],
    tables:pack.tables.filter(table=>table!==body.id),branding:withOperatorLifecycle(branding,lifecycle),
    lifecycle:{resourceType:'room',resourceId:(live??entry.room).id,archived:true,deleted:true}};
   input.rooms=packageRoomsFor(administration,input);
   const saved=await operators.publishPackage(input);
   return {packageRevision:saved.revision,administrationRevision};
  }
  if(body.kind==='composition'){
   if(body.useStandard){
    if(repository.withMutationContext)await repository.withMutationContext(async()=>{},[SCENE_RETIREMENT_MUTATION,...value.changes.flatMap(change=>[...nativeFilmedPlanningMutations(change),{kind:'presentation-package',value:readPackagePresentation(change)}])]);
    await repository.saveDocument('administration',{value:validateStudioGameAdministration(value.administration),expectedRevision:value.administrationDocument.revision,actor});
    for(const change of value.changes)await operators.publishPackage({...change,actor,audit});
    const saved=await repository.saveDocument('project',{value:value.project,expectedRevision:value.projectRevision,actor});
    return {projectRevision:saved.revision,replacement:value.replacement};
   }
   const saved=await repository.saveDocument('project',{value:value.project,expectedRevision:value.state.project.revision,actor});
   return {projectRevision:saved.revision};
  }
  // Bolag: stängs och får en sista version utan spelbord. Inga rader raderas.
  const {company,state}=value,operator=company.operator,pack=company.pack,at=new Date(now()).toISOString();
  if(pack)await retainPackage(pack);
  const ids=new Set([...state.administration.value.rooms.filter(room=>room.operatorId===operator.id).map(room=>room.id),
   ...company.lifecycle.rooms.map(entry=>entry.room.id)]);
  const administration=withoutRooms(state.administration.value,ids,operator.id);
  let administrationRevision=state.administration.revision;
  if(canonicalStudioJson(administration)!==canonicalStudioJson(state.administration.value))
   administrationRevision=(await repository.saveDocument('administration',{value:validateStudioGameAdministration(administration),expectedRevision:state.administration.revision,actor})).revision;
  const branding=structuredClone(pack?.branding??{});
  if(branding.roomOverrides)for(const roomId of ids)delete branding.roomOverrides[roomId];
  const lifecycle={schemaVersion:1,operator:{archivedAt:company.lifecycle.operator?.archivedAt??at,deletedAt:at},rooms:[]};
  const input={actor,audit,operatorId:operator.id,expectedRevision:pack?.revision??null,lanes:[...(pack?.lanes??[])],games:[...(pack?.games??[])],tables:[],
   branding:withOperatorLifecycle(branding,lifecycle),lifecycle:{resourceType:'operator',resourceId:operator.id,archived:true,deleted:true}};
  input.rooms=packageRoomsFor(administration,input);
  const saved=operator.status==='active'
   ?(await operators.changeOperatorStatus({...input,status:'suspended',expectedStatus:'active'})).package
   :await operators.publishPackage(input);
  return {packageRevision:saved.revision,administrationRevision};
 }

 const handlers=new Map();
 const endpoint=(action,handler)=>handlers.set(`POST /admin-app/api/admin/${action}`,async context=>{trusted(context);
  return repository.transaction(()=>repository.withTransactionClient(async client=>handler(context,client,
   await createOperatorStore({sql:client,scope,now,transaction:work=>repository.withTransactionClient(work)}))));});
 endpoint('resource-delete-check',async(context,client,operators)=>{
  const body=bodyOf(context.body,false);
  return publicPlan(body,await plan(body,operators,client));
 });
 endpoint('resource-delete',async(context,client,operators)=>{
  const body=bodyOf(context.body,true),value=await plan(body,operators,client);
  if(body.token!==value.token)fail('studio_conflict');
  if(value.requires.length)fail('studio_resource_delete_blocked');
  if(Object.hasOwn(body,'confirmName')&&body.confirmName.trim()!==value.name.trim())fail('studio_delete_name_mismatch');
  const result=await apply(context,body,value,operators);
  return {ok:true,deleted:{kind:body.kind,id:body.id,...(body.operatorId?{operatorId:body.operatorId}:{}),name:value.name},
   removes:value.removes,keeps:[...DELETION_KEEPS],...result};
 });
 return Object.freeze({handlers});
}
