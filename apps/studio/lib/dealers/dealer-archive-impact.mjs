import {createHash} from 'node:crypto';
import {canonicalStudioJson,StudioStorageError,validateRevision} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {createOperatorStore} from '../../../../packages/operators/server/operator-store.mjs';
import {readPackagePresentation} from '../../../../packages/presentation/server/presentation-package.mjs';
export {withoutPresentationLanes} from '../../../../packages/presentation/contracts/retained-presentation.mjs';

const fail=(code,status=409)=>{throw new StudioStorageError(code,status);};
const laneUsesDealer=(lane,dealerId,mediaIds)=>lane.dealers?.includes(dealerId)
 ||lane.layers?.dealer?.default===dealerId||lane.layers?.dealer?.allowed?.includes(dealerId)
 ||lane.idle?.variants?.some(id=>mediaIds.includes(id));
export function dealerArchiveCompositionIds(project,dealerId,records=[]){
 const mediaIds=records.filter(row=>row.classification?.dealerId===dealerId).map(row=>row.id);
 return (project.lanes??[]).filter(lane=>laneUsesDealer(lane,dealerId,mediaIds)).map(lane=>lane.id);
}

async function readWithin(repository,{dealerId,expectedRevision}){
 validateRevision(expectedRevision);
 const projectDocument=await repository.readDocument('project');
 if(!projectDocument||projectDocument.revision!==expectedRevision)fail('studio_conflict');
 const dealer=projectDocument.value.dealers.find(row=>row.id===dealerId);
 if(!dealer)fail('studio_dealer_missing');
 const administrationDocument=await repository.readDocument('administration')??{revision:null,value:{rooms:[]}};
 const records=await repository.listMedia({limit:5000}),owned=records.filter(row=>row.classification.dealerId===dealerId);
 const mediaIds=owned.map(row=>row.id),compositionIds=new Set(dealerArchiveCompositionIds(projectDocument.value,dealerId,records));
 const entries=await repository.withTransactionClient(async client=>{
  const store=await createOperatorStore({sql:client,scope:repository.scope,transaction:work=>repository.withTransactionClient(work)}),entries=[];
  for(const operator of [...await store.listOperators()].sort((a,b)=>a.id.localeCompare(b.id))){
   const pack=await store.getCurrentPackage(operator.id),presentation=readPackagePresentation(pack);
   const lanes=new Set((presentation?.lanes??[]).filter(lane=>laneUsesDealer(lane,dealerId,mediaIds)).map(lane=>lane.id));
   entries.push({operator,pack,lanes});
  }
  return entries;
 });
 const token=createHash('sha256').update(canonicalStudioJson({scope:repository.scope,dealerId,projectRevision:projectDocument.revision,
  administrationRevision:administrationDocument.revision,media:records.map(row=>({id:row.id,revision:row.revision})),
  packages:entries.map(({operator,pack})=>({id:operator.id,status:operator.status,revision:pack?.revision??null}))})).digest('hex');
 const rooms=administrationDocument.value.rooms.filter(room=>entries.some(entry=>entry.operator.id===room.operatorId&&entry.lanes.has(room.presentationLaneId)));
 const impact={token,dealerId,mediaCount:owned.filter(row=>row.deletion?.state!=='deleted').length,speechEnabled:dealer.speechProfile?.state==='enabled',
  compositions:(projectDocument.value.lanes??[]).filter(lane=>compositionIds.has(lane.id)).map(({id,label})=>({id,label})),
  rooms:rooms.map(({id,name,operatorId})=>({id,name,operatorId:operatorId??null})),
  operators:entries.filter(entry=>entry.lanes.size).map(({operator})=>({id:operator.id,name:operator.name}))};
 // Published rooms and their immutable configurations remain. At playback the
 // current scoped registry makes the retired dealer absent, including in an
 // already open window. No other company's dealer is selected as a fallback.
 return {impact,projectDocument,records,administrationDocument,administration:structuredClone(administrationDocument.value),packageChanges:[]};
}
export async function readDealerArchiveImpact({repository,...input}){
 if(!repository?.transaction||!repository?.withTransactionClient)fail('studio_mutation_transaction_required',503);
 return repository.transaction(()=>readWithin(repository,input));
}
export async function applyDealerArchiveImpact({repository,impactToken,...input}){
 return repository.transaction(async()=>{
  const plan=await readWithin(repository,input);
  if(typeof impactToken!=='string'||impactToken!==plan.impact.token)fail('studio_conflict');
  return plan.impact;
 });
}
