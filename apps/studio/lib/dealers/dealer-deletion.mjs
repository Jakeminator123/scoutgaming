// Ta bort en dealer (Jakobs beslut Q7, 2026-11-04): ett steg, utan papperskorg och utan Ångra.
//   kontroll → vilka spelbord, bolag, miljöer och klipp som påverkas, vilka ersättare som passar och en token
//              över allt planen läste;
//   radering → dealern frikopplas i en transaktion (med ersättare som Avveckla, annars som dagens arkivering),
//              därefter tas katalogposten bort och varje klipp får en låst pending-tombstone. Bytes i Blob
//              raderas sedan av referensgrinden (studio-media-deletion.mjs, drain), aldrig direkt.
// Ett spelbord vars publicerade version visar dealern behöver en ersättare, som för Avveckla i dag. Bolagens
// tidigare versioner, journalen och ledgern ändras inte. Avbryts raderingen efter första steget står dealern
// kvar som katalogpost utan uppspelning, och nästa Ta bort fortsätter därifrån.
import {StudioStorageError,validateRevision,validateDocumentValue} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {compositionLabel} from '../../../../packages/navigation/control-flow.mjs';
import {readDealerArchiveImpact} from './dealer-archive-impact.mjs';
import {lifecycleProject,changeDealerLifecycle} from './dealer-lifecycle.mjs';
import {dealerRetirementPlan,dealerReplacementNeed,retireDealer} from './dealer-retirement.mjs';
import {withoutDealerTrash} from '../studio-media-deletion.mjs';
import {deletionKeeps} from '../deletion-contract.mjs';

const fail=(code,status=409)=>{throw new StudioStorageError(code,status);};
const dealerId=value=>typeof value==='string'&&(/^[a-z0-9-]{1,40}$/).test(value);
const requirement=error=>{
 // A changed revision or an unavailable store is not a consequence the dialog can show.
 if(!(error instanceof StudioStorageError)||error.code==='studio_conflict'||error.statusCode>=500)throw error;
 return {code:error.code,items:[]};
};

function input(body,apply){
 const optional=['replacementDealerId',...(apply?['impactToken']:[])].filter(key=>Object.hasOwn(body??{},key));
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join(',')!==['dealerId','expectedRevision',...optional].sort().join(',')
  ||!dealerId(body.dealerId))fail('studio_invalid_request',400);
 validateRevision(body.expectedRevision);
 const replacementDealerId=body.replacementDealerId??null;
 if(replacementDealerId!==null&&(!dealerId(replacementDealerId)||replacementDealerId===body.dealerId))fail('studio_invalid_request',400);
 if(Object.hasOwn(body,'impactToken')&&(typeof body.impactToken!=='string'||!(/^[a-f0-9]{64}$/).test(body.impactToken)))fail('studio_invalid_request',400);
 return {dealerId:body.dealerId,expectedRevision:body.expectedRevision,replacementDealerId,impactToken:body.impactToken??null};
}

// Each read runs in its own transaction, so a refusal inside one (a missing room config, for example) becomes
// a requirement instead of poisoning the next read. The need is read before the token: the delete re-reads
// the need, and the lifecycle writer rejects a token whose packages or documents have changed since.
async function guarded(work,requires){try{return await work();}catch(error){requires.push(requirement(error));return null;}}
async function activePlan({repository,inventory,dealerId,expectedRevision,replacementDealerId,includeReplacements=true}){
 const project=await repository.readDocument('project');
 if(!project||project.revision!==expectedRevision)fail('studio_conflict');
 const dealer=project.value.dealers.find(row=>row.id===dealerId);
 if(!dealer)fail('studio_dealer_missing');
 const requires=[];let impact={token:null,rooms:[],operators:[],compositions:[],mediaCount:0,restoreRooms:[]},next=null,replacements=[];
 if(replacementDealerId){
  const plan=await guarded(()=>dealerRetirementPlan({repository,inventory,includeReplacements,dealerId,expectedRevision,replacementDealerId}),requires);
  if(plan){
   impact=plan.impact;next=plan.project??null;replacements=impact.replacements;
   requires.push(...impact.blockers.map(code=>({code,items:[]})));
  }
 }else{
  const need=await guarded(()=>dealerReplacementNeed({repository,inventory,dealerId,expectedRevision,includeReplacements}),requires)??{rooms:[],replacements:[]};
  replacements=need.replacements;
  if(need.rooms.length)requires.push({code:'studio_dealer_replacement_required',items:need.rooms.map(({id,name})=>({id,name})),
   ...(need.replacementsUnavailable?{replacementsUnavailable:need.replacementsUnavailable}:{})});
  const archive=await guarded(()=>readDealerArchiveImpact({repository,dealerId,expectedRevision}),requires);
  if(archive){
   impact={...archive.impact,rooms:need.rooms.length?need.rooms:archive.impact.rooms,restoreRooms:[]};
   try{next=lifecycleProject(project.value,{dealerId,archived:true,records:archive.records});}catch(error){requires.push(requirement(error));}
  }
 }
 // The second step must be possible before the first one commits: another environment can still need this dealer.
 if(next){
  try{validateDocumentValue('project',withoutDealerTrash(next,dealerId),project.revision,{allowLegacyRead:true});}
  catch(error){if(error?.code!=='studio_invalid_document')throw error;requires.push({code:'studio_dealer_in_use',items:[]});}
 }
 const removedCompositions=next?(next.dealerTrash?.find(entry=>entry.dealer.id===dealerId)?.compositions??[]).map(lane=>({id:lane.id,name:compositionLabel(lane.label)})):[];
 return {dealer,impact,requires,replacements,removedCompositions};
}

function publicCheck(value,plan){
 const {impact}=plan;
 return {kind:'dealer',id:value.dealerId,name:plan.dealer.label,allowed:plan.requires.length===0,requires:plan.requires,
  replacementDealerId:value.replacementDealerId,replacements:plan.replacements,
  affects:{rooms:impact.rooms??[],operators:impact.operators??[],versions:[],restoreRooms:impact.restoreRooms??[],
   compositions:(impact.compositions??[]).map(({id,label})=>({id,name:compositionLabel(label)})),clips:impact.mediaCount??0},
  removes:{dealer:true,clips:impact.mediaCount??0,compositions:plan.removedCompositions},
  keeps:deletionKeeps(),cleanupPending:(impact.mediaCount??0)>0,token:impact.token};
}

export async function checkDealerDeletion({repository,videoRegistry,mediaDeletion,body}){
 const value=input(body,false);
 const project=await repository.readDocument('project');
 if(!project||project.revision!==value.expectedRevision)fail('studio_conflict');
 if(!project.value.dealers.some(row=>row.id===value.dealerId)){
  // The old trash and an interrupted deletion: only the catalogue entry and the clips remain.
  if(value.replacementDealerId)fail('studio_invalid_request',400);
  const entry=project.value.dealerTrash?.find(row=>row.dealer.id===value.dealerId);
  const result=await mediaDeletion.checkDealer({dealerId:value.dealerId,expectedRevision:value.expectedRevision});
  return {...result,kind:'dealer',id:value.dealerId,name:entry?.dealer.label??value.dealerId,requires:result.allowed?[]:[{code:result.reason,items:[]}],
   affects:{rooms:[],operators:[],versions:[],restoreRooms:[],compositions:[],clips:result.count},removes:{dealer:true,clips:result.count,compositions:[]},keeps:deletionKeeps()};
 }
 return publicCheck(value,await activePlan({repository,inventory:await videoRegistry(),...value}));
}

export async function deleteDealer({repository,videoRegistry,mediaDeletion,mutationTransaction,stillAuthorized,body}){
 const value=input(body,true);
 if(typeof stillAuthorized!=='function')fail('studio_mutation_transaction_required',503);
 const project=await repository.readDocument('project');
 if(!project||project.revision!==value.expectedRevision)fail('studio_conflict');
 const target={dealerId:value.dealerId,expectedRevision:value.expectedRevision};
 if(!project.value.dealers.some(row=>row.id===value.dealerId)){
  if(value.replacementDealerId||value.impactToken)fail('studio_invalid_request',400);
  return mediaDeletion.removeDealer(target,{stillAuthorized});
 }
 if(!value.impactToken)fail('studio_invalid_request',400);
 if(typeof mutationTransaction!=='function')fail('studio_mutation_transaction_required',503);
 const inventory=await videoRegistry(),plan=await activePlan({repository,inventory,...value,includeReplacements:false});
 if(plan.impact.token!==value.impactToken)fail('studio_conflict');
 if(plan.requires.length)fail(plan.requires[0].code);
 // Step one is today's audited lifecycle writer; each rechecks the token inside its own transaction.
 const archived=value.replacementDealerId
  ?(await retireDealer({repository,videoRegistry,mutationTransaction,stillAuthorized,
   body:{...target,replacementDealerId:value.replacementDealerId,impactToken:value.impactToken,discardRestore:true}})).project
  :await changeDealerLifecycle({repository,mutationTransaction,stillAuthorized,body:{...target,archived:true,impactToken:value.impactToken}});
 return mediaDeletion.removeDealer({dealerId:value.dealerId,expectedRevision:archived.revision},{stillAuthorized});
}
