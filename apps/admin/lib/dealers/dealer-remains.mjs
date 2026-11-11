// Det som är dealerns och följer med Ta bort på dealern (Jakob 11 november 2026: gamla poster ska kunna städas bort):
// dealerns lobbymedia i biblioteket och dess rad i forge_dealers (sparade scener och dealermaterial). Lobbymedia får
// pending i samma transaktion som katalogposten försvinner, och filerna raderas sedan av referensgrinden som allt annat
// material (layer-asset-deletion.mjs drain). Profilen töms i samma transaktion (dealer-forge-store.mjs clearProfile).
// Samma läsning används för en rad vars dealer redan saknas (en föräldralös rad), som Material visar under Används inte.
import {createHash} from 'node:crypto';
import {StudioStorageError,canonicalStudioJson} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {createDealerForgeStore} from './dealer-forge-store.mjs';
import {dealerLobbyRemoval} from '../layer-asset-removal.mjs';
import {named} from './dealer-archive.mjs';

/** Forge-lagret, när repositoryt har SQL-transaktioner (inte i rena minnesprov). */
export function forgeStoreOf(repository){
 if(typeof repository?.withTransactionClient!=='function'||typeof repository?.transaction!=='function'||!repository.scope)return null;
 return createDealerForgeStore({repository,scope:repository.scope});
}
const count=value=>Array.isArray(value)?value.length:0;
/** En rad som bär något: en tömd profil är `{}`. */
export const profileHoldsSomething=profile=>Boolean(profile&&typeof profile==='object'&&!Array.isArray(profile)&&Object.keys(profile).length);
/** Vad raden bär, i siffror för dialogen. */
export const profileSummary=row=>({revision:row.revision,materials:count(row.profile?.studioMaterials),versions:count(row.profile?.studioVersions)});

/** {lobby: [biblioteksfiler], profile: {revision, materials, versions} | null}: det som följer med dealern. */
export async function dealerRemains(repository,project,dealerId){
 const lobby=dealerLobbyRemoval(project,dealerId),store=forgeStoreOf(repository);
 let profile=null;
 if(store&&await store.ready()){const row=await store.getProfile(dealerId);if(row&&profileHoldsSomething(row.profile))profile=profileSummary(row);}
 return {lobby,profile};
}
/**
 * Kontrollens token binder också det som följer med: lobbymedians id och profilens revision. Följer inget med är det
 * livscykelns egen token (oförändrad); dyker något upp efter kontrollen blir det en annan token och därmed en konflikt.
 */
export const remainsToken=(token,remains)=>typeof token==='string'&&(remains.lobby.length||remains.profile)?createHash('sha256').update(canonicalStudioJson({token,
 lobby:remains.lobby.map(row=>row.id),profile:remains.profile?.revision??null})).digest('hex'):token;

const fail=(code,status=409)=>{throw new StudioStorageError(code,status);};
const digest=value=>createHash('sha256').update(canonicalStudioJson(value)).digest('hex');
/**
 * En rad i forge_dealers vars dealer inte finns i projektet, inte heller i den gamla papperskorgen (en föräldralös rad:
 * dealern togs bort innan raden följde med). Material visar den under Används inte och Ta bort tömmer den. Kontrollen
 * ger en token över radens, projektets och administrationens revision; raderingen kräver samma token.
 */
export async function orphanProfilePlan(repository,dealerId){
 const store=forgeStoreOf(repository);if(!store||!(await store.ready()))fail('studio_forge_store_configuration',503);
 const project=await repository.readDocument('project');if(!project)fail('studio_document_missing',503);
 if(project.value.dealers?.some(row=>row.id===dealerId)||project.value.dealerTrash?.some(row=>row.dealer?.id===dealerId))fail('studio_forge_dealer_active');
 const row=await store.getProfile(dealerId);if(!row||!profileHoldsSomething(row.profile))fail('studio_forge_profile_missing',404);
 const administration=await repository.readDocument('administration');
 // Ett id i raden som projektet eller ett spelbord pekar på stoppar: det får inte försvinna under dem.
 const ids=[...(Array.isArray(row.profile.studioVersions)?row.profile.studioVersions:[]),...(Array.isArray(row.profile.studioMaterials)?row.profile.studioMaterials:[])]
  .map(item=>item?.id).filter(id=>typeof id==='string');
 const requires=ids.some(id=>named(project.value,id)||named(administration?.value,id))
  ?[{code:'studio_forge_profile_in_use',text:'Projektet eller ett spelbord pekar på något som är sparat i raden.'}]:[];
 return {dealerId,...profileSummary(row),requires,archive:[],
  token:digest({dealerId,profile:row.revision,project:project.revision,administration:administration?.revision??null})};
}
/** Tömmer en föräldralös rad med kontrollens token, i en transaktion. */
export async function removeOrphanProfile(repository,dealerId,body,{actor,stillAuthorized}={}){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).join()!=='token'||!/^[a-f0-9]{64}$/.test(body.token))fail('studio_invalid_request',400);
 if(typeof stillAuthorized!=='function'||await stillAuthorized()!==true)fail('studio_request_rejected',403);
 return repository.transaction(async()=>{
  if(await stillAuthorized()!==true)fail('studio_request_rejected',403);
  const plan=await orphanProfilePlan(repository,dealerId);
  if(plan.token!==body.token)fail('studio_conflict');
  if(plan.requires.length)fail(plan.requires[0].code);
  await forgeStoreOf(repository).clearProfile(dealerId,{expectedRevision:plan.revision,actor});
  console.info('dealer_forge_orphan_cleared',{dealerId,actor,materials:plan.materials,versions:plan.versions});
  return {removed:dealerId};
 });
}

/**
 * Tömmer dealerns profil i anroparens transaktion, efter att dealern lämnat projektet. `expected` är profilens revision
 * som kontrollen visade, null när den inte såg någon rad som bar något; en ändring däremellan ger konflikt. Utan
 * `expected` (en dealer i den gamla papperskorgen, vars profil ingen kan skriva) töms det som finns nu.
 */
export async function clearDealerProfile(repository,dealerId,actor,{expected}={}){
 const store=forgeStoreOf(repository);if(!store||!(await store.ready()))return null;
 const row=await store.getProfile(dealerId),holds=Boolean(row&&profileHoldsSomething(row.profile));
 if(expected!==undefined&&(holds?row.revision:null)!==expected)throw new StudioStorageError('studio_conflict',409);
 return holds?store.clearProfile(dealerId,{expectedRevision:row.revision,actor}):null;
}
