import {validateProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {normalizeDealerPersonaProfile} from '../../../../packages/presentation/contracts/dealer-chat-persona.mjs';
import {StudioStorageError,validateRevision} from '../../../../packages/studio-registry/server/document-contract.mjs';

const fail=(code,status=409)=>{throw new StudioStorageError(code,status);};
// Project CAS and audit only. Existing room packages remain unchanged until publication.
export async function changeDealerPersona({repository,gamePolicy,mutationTransaction,stillAuthorized,body}){
  if(typeof mutationTransaction!=='function'||typeof repository?.readDocument!=='function')fail('studio_mutation_transaction_required',503);
  if(!body||Object.keys(body).sort().join(',')!=='dealerId,expectedRevision,personaProfile'||typeof body.dealerId!=='string')fail('studio_invalid_request',400);
  validateRevision(body.expectedRevision);
  const before=await repository.readDocument('project');
  if(!before||before.revision!==body.expectedRevision)fail('studio_conflict');
  const next=structuredClone(before.value),dealer=next.dealers.find(row=>row.id===body.dealerId);
  if(!dealer)fail('studio_dealer_missing');
  try{dealer.personaProfile=normalizeDealerPersonaProfile(body.personaProfile);validateProject(next,{allowIncompatibleAnimations:true});}
  catch{fail('studio_dealer_persona_invalid',422);}
  return mutationTransaction(async()=>{
    const actor=await stillAuthorized();
    if(gamePolicy)return gamePolicy.projectStore({actor}).save(next,before.revision);
    return (await repository.saveDocument('project',{value:next,expectedRevision:before.revision,actor})).value;
  },{presentationMutation:{kind:'project',value:next}});
}
