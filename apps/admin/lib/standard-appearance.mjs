import {createHash} from 'node:crypto';
import {createOperatorStore} from '../../../packages/operators/server/operator-store.mjs';
import {resolveRoomBranding} from '../../../packages/operators/contracts/branding.mjs';
import {readPackagePresentation,publicPackageBranding} from '../../../packages/presentation/server/presentation-package.mjs';
import {assertPublishedRoomGameConfig,selectedRoomPresentation,roomPresentationEffect} from '../../../packages/presentation/server/room-game-publication.mjs';
import {filmedProfileFor} from '../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import {withoutFrozenMediaNotes} from '../../../packages/presentation/contracts/frozen-dealer-playback.mjs';
import {nativeRoomMaterialVersion} from '../../../packages/presentation/contracts/native-room-filmed-planning.mjs';
import {validateStandardAppearance} from '../../../packages/presentation/contracts/standard-appearance.mjs';
import {canonicalStudioJson,StudioStorageError,validateStudioScope,validateRevision} from '../../../packages/studio-registry/server/document-contract.mjs';
import {isStudioRole} from '../../../packages/studio-access/studio-access-policy.mjs';

const fail=(code='studio_standard_appearance_unavailable',status=409)=>{throw new StudioStorageError(code,status);};
const same=(a,b)=>canonicalStudioJson(a)===canonicalStudioJson(b);
const digest=value=>createHash('sha256').update(canonicalStudioJson(value)).digest('hex');
const rows=result=>result.rows??[];
const json=value=>{try{return typeof value==='string'?JSON.parse(value):value;}catch{fail();}};
// A frozen media record carries no note in new packages (withoutFrozenMediaNotes); the registry row keeps its own.
const identity=value=>{const {revision,updatedAt,label,...rest}=value;return withoutFrozenMediaNotes(rest);};
const exact=(body,keys)=>body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===keys.length&&keys.every(key=>Object.hasOwn(body,key));
const endpoint='/admin-app/api/admin/standard-appearance';
export const STANDARD_APPEARANCE_MUTATION=Object.freeze({kind:'project',value:Object.freeze({standardAppearance:{}})});

/** Read on the caller's scoped client. The pointer names the immutable package
 * of the current room config head; old heads never become an implicit fallback.
 * All media is still checked against the current registry before reuse. */
export async function readStandardAppearance({repository,client,scope,reference,operatorId=reference?.operatorId,roomId=reference?.roomId,project}={}) {
  scope=validateStudioScope(scope);
  if(!same(repository.scope,scope))fail('studio_request_rejected',403);
  if(reference)reference=validateStandardAppearance(reference);
  const operators=await createOperatorStore({sql:client,scope,transaction:work=>repository.withTransactionClient(work)});
  const operator=await operators.getOperatorById(operatorId),pack=operator&&await operators.getCurrentPackage(operatorId);
  const room=pack?.rooms?.find(row=>row.id===roomId);
  if(operator?.status!=='active'||!room||room.operatorId!==operator.id||room.schemaVersion!==2||room.state!=='live'
    ||(room.game??'blackjack')!=='blackjack'||!pack.tables.includes(room.id)||!pack.games.includes('blackjack'))fail();
  const version=pack.branding?.roomGameConfigVersions?.[room.id];
  const heads=rows(await client.query(`/* standard-appearance:config */ SELECT h.version,c.body FROM croupier_game.shared_table_config_heads h
    JOIN croupier_game.shared_table_configs c ON c.room_id=h.room_id AND c.version=h.version
    WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND h.room_id=$3`,[scope.environment,scope.workspaceId,room.id]));
  const config=json(heads[0]?.body);
  if(heads.length!==1||heads[0].version!==version||config?.operatorId!==operator.id||config?.roomId!==room.id
    ||!Number.isSafeInteger(config.packageRevision)||config.packageRevision<1||config.packageRevision>pack.revision)fail();
  const selected=validateStandardAppearance({operatorId,roomId,packageRevision:config.packageRevision,configVersion:version,presentationLaneId:room.presentationLaneId});
  if(reference&&!same(selected,reference))fail();
  const source=config.packageRevision===pack.revision?pack:await operators.getPackage(operator.id,config.packageRevision);
  // Pre-023 immutable packages have rooms:null. As in launch, the current
  // scoped package supplies room authority while the source supplies bytes.
  const sourceRoom=source?.rooms===null?room:source?.rooms?.find(row=>row.id===room.id);
  if(!sourceRoom||sourceRoom.operatorId!==operator.id||sourceRoom.presentationLaneId!==room.presentationLaneId||!source.tables.includes(room.id)
    ||!source.lanes.includes(room.presentationLaneId)||!source.games.includes('blackjack')||source.branding?.roomGameConfigVersions?.[room.id]!==version)fail();
  assertPublishedRoomGameConfig(config,{version,pack:source,room:sourceRoom});
  if(nativeRoomMaterialVersion(config.material)!==2)fail();
  const full=readPackagePresentation(source);
  if(!filmedProfileFor(config.material.dealerId,{registeredDealers:full?.registeredDealers}))fail();
  const presentation=selectedRoomPresentation(source,sourceRoom,full);
  const lane=presentation?.lanes[0];
  if(!lane||lane.id!==room.presentationLaneId)fail();
  // The first standard uses a published configuration whose effective choices
  // are its own defaults. A company override is not silently lost or copied.
  const branding=resolveRoomBranding({lane:full.lanes[0].id,...publicPackageBranding(source.branding)},room.id,lane.id);
  for(const key of ['dealer','table','background'])if((branding[key]??lane.layers[key].default)!==lane.layers[key].default)fail();
  if(branding.color||source.branding?.tableColor||config.material.dealerId!==lane.layers.dealer.default)fail();
  const currentFull=readPackagePresentation(pack),currentLane=currentFull?.lanes.find(row=>row.id===lane.id);
  if(!currentLane||!same(roomPresentationEffect(source,sourceRoom,full),roomPresentationEffect(pack,room,currentFull)))fail();
  project??=(await repository.readDocument('project'))?.value;
  const savedLane=project?.lanes?.find(row=>row.id===lane.id),runtimeLane=value=>{const {label,illustration,...rest}=value;return rest;};
  if(!savedLane||!savedLane.layers.dealer.allowed.includes(config.material.dealerId))fail();
  const saved=selectedRoomPresentation(pack,room,{...currentFull,lanes:[savedLane]}).lanes[0];
  if(!same(runtimeLane(saved),runtimeLane(lane))||!project.dealers.some(row=>row.id===config.material.dealerId))fail();
  for(const asset of presentation.assets) {
    const active=project.layerAssets?.find(row=>row.id===asset.id);
    if(!active||!same(identity(asset),identity(active)))fail();
  }
  const frozen=[...(presentation.playback?.media??[]),...(presentation.registeredDealers??[]).flatMap(row=>row.idle?[row.idle]:[])];
  const mediaPreconditions=[];
  for(const record of new Map(frozen.map(row=>[row.id,row])).values()) {
    const active=await repository.getMedia(record.id);
    if(!active||active.classification?.archived||active.deletion||!same(identity(active),identity(record)))fail();
    const {revision,updatedAt,...value}=active;
    mediaPreconditions.push({id:active.id,revision,record:value});
  }
  if(!mediaPreconditions.length)fail();
  return {reference:selected,presentation,mediaPreconditions,summary:{company:operator.name,game:room.name,dealer:project.dealers.find(row=>row.id===config.material.dealerId)?.label??config.material.dealerId}};
}

export function createStandardAppearanceApi({repository,scope}={}) {
  scope=validateStudioScope(scope);
  const trusted=context=>{if(!isStudioRole(context.actor?.role)||!context.actor?.user||!same(validateStudioScope(context.scope),scope))fail('studio_request_rejected',403);};
  const view=async(client,selection)=>{
    const saved=await repository.readDocument('project');
    if(!saved)fail('studio_document_missing',503);
    const result=await readStandardAppearance({repository,client,scope,...selection,project:saved.value});
    return {...result,expectedRevision:saved.revision,previewToken:digest([scope,saved.revision,result.reference,result.presentation,result.mediaPreconditions]),current:saved.value.standardAppearance??null};
  };
  const publicView=({presentation,mediaPreconditions,...value})=>value;
  const handlers=new Map();
  handlers.set(`GET ${endpoint}`,async context=>{
    trusted(context);const url=new URL(context.request.url),keys=[...url.searchParams.keys()].sort();
    if(keys.join(',')!=='operatorId,roomId')fail('studio_invalid_request',400);
    let writeReady=false;
    if(typeof repository.withMutationContext==='function') {
      try{await repository.withMutationContext(async()=>{},STANDARD_APPEARANCE_MUTATION);writeReady=true;}
      catch(error){if(error?.code!=='studio_presentation_runtime_update_required')throw error;}
    }
    return repository.transaction(()=>repository.withTransactionClient(async client=>({...publicView(await view(client,{operatorId:url.searchParams.get('operatorId'),roomId:url.searchParams.get('roomId')})),writeReady})));
  });
  handlers.set(`POST ${endpoint}`,async context=>{
    trusted(context);const body=context.body;
    if(!exact(body,['reference','expectedRevision','previewToken'])||typeof body.previewToken!=='string'||!/^[a-f0-9]{64}$/.test(body.previewToken))fail('studio_invalid_request',400);
    const reference=validateStandardAppearance(body.reference);validateRevision(body.expectedRevision);
    return repository.transaction(()=>repository.withTransactionClient(async client=>{
      await client.query(`/* operator-store:lock-operator */ SELECT operator_id FROM croupier_studio.operators WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 FOR UPDATE`,[scope.environment,scope.workspaceId,reference.operatorId]);
      const prepared=await view(client,{reference});
      if(prepared.expectedRevision!==body.expectedRevision||prepared.previewToken!==body.previewToken)fail('studio_conflict');
      const saved=await repository.saveStandardAppearance(reference,{expectedRevision:body.expectedRevision,actor:context.actor.user});
      return {ok:true,reference:saved.value.standardAppearance,revision:saved.revision,summary:prepared.summary};
    }),{presentationMutation:STANDARD_APPEARANCE_MUTATION});
  });
  return {handlers};
}
