import {createOperatorStore} from '../../../packages/operators/server/operator-store.mjs';
import {createHash} from 'node:crypto';
import {canonicalStudioJson,StudioStorageError} from '../../../packages/studio-registry/server/document-contract.mjs';
import {validateProject} from '../../../packages/presentation/contracts/studio-model.mjs';
import {isPresentationRoom,roomGame} from '../../../packages/presentation/contracts/presentation-room.mjs';
import {readPackagePresentation,withPackagePresentation,PRESENTATION_PACKAGE_KEY} from '../../../packages/presentation/server/presentation-package.mjs';
import {packageRoomsFor} from '../../../packages/presentation/server/package-rooms.mjs';
import {EXTENDED_PRESENTATION_FORMAT} from '../../../packages/presentation/server/presentation-storage.mjs';
import {readOperatorLifecycle} from '../../../packages/operators/server/operator-lifecycle.mjs';
import {withoutPresentationLanes} from '../../../packages/presentation/contracts/retained-presentation.mjs';
import {compositionLabel} from '../../../packages/navigation/control-flow.mjs';
import {readStandardAppearance} from './standard-appearance.mjs';
import {lanePlan,mergePresentation} from './rooms/presentation-room-api.mjs';
import {standardTargetConfigurations} from './material-trash.mjs';
import {activeMaterialPins} from './material-active-rounds.mjs';

const fail=()=>{throw new StudioStorageError('studio_scene_replacement_scope_conflict',409);};
const same=(a,b)=>canonicalStudioJson(a)===canonicalStudioJson(b);
export const SCENE_RETIREMENT_MUTATION=Object.freeze({kind:'scene-retirement',value:{}});

// Scope lock -> operator locks -> room locks. Preview and apply build the same
// plan, including real engine pins and config heads. No historical row changes.
export async function sceneStandardRetirementPlan({repository,id}){
 return repository.transaction(()=>repository.withTransactionClient(async client=>{
  const operators=await createOperatorStore({sql:client,scope:repository.scope,transaction:work=>repository.withTransactionClient(work)});
  const project=await repository.readDocument('project'),administrationDocument=await repository.readDocument('administration');
  const lane=project?.value.lanes?.find(row=>row.id===id),reference=project?.value.standardAppearance;
  if(!lane||!reference||reference.presentationLaneId===id)fail();
  const entries=[];
  for(const operator of [...await operators.listOperators()].sort((a,b)=>a.id.localeCompare(b.id))){
   const pack=await operators.getCurrentPackage(operator.id);
   entries.push({operator,pack,presentation:readPackagePresentation(pack)});
  }
  const pins=await activeMaterialPins({repository,entries,compositionId:id});
  // A package/status may have changed while this transaction waited for its
  // operator lock. Never plan from that earlier snapshot, including the source.
  const locked=[];
  for(const operator of [...await operators.listOperators()].sort((a,b)=>a.id.localeCompare(b.id))){
   const pack=await operators.getCurrentPackage(operator.id);
   locked.push({id:operator.id,status:operator.status,revision:pack?.revision??null});
  }
  const versions=entries.map(({operator,pack})=>({id:operator.id,status:operator.status,revision:pack?.revision??null}));
  if(!same(locked,versions))fail();
  const standard=await readStandardAppearance({repository,client,scope:repository.scope,reference,project:project.value});
  // Pre-023 history has no immutable room binding. It cannot borrow a new
  // scene identity from today's room after the old scene has been retired.
  for(const pin of pins)if(!Array.isArray((await operators.getPackage(pin.operatorId,pin.packageRevision))?.rooms))fail();
  const selected=administrationDocument.value.rooms.filter(room=>isPresentationRoom(room)&&room.presentationLaneId===id);
  if(selected.some(room=>roomGame(room)!=='blackjack'))fail();
  let administration=structuredClone(administrationDocument.value);
  const replacement=selected.length?lanePlan(standard.presentation.lanes[0],administration,standard.presentation):{administration};
  administration=replacement.administration;
  const changes=[],targetConfigs=[],rooms=[];
  for(const {operator,pack,presentation} of entries){
   // Restoring archived rooms must remain possible through their own reviewed
   // lifecycle. This action does not silently rewrite a restoration snapshot.
   if(readOperatorLifecycle(pack?.branding).rooms.some(entry=>entry.room.presentationLaneId===id))fail();
   const affected=selected.filter(room=>room.operatorId===operator.id);
   if(!pack?.lanes.includes(id)){if(affected.length)fail();continue;}
   if(operator.id===reference.operatorId||operator.status!=='active'||!presentation||!Array.isArray(pack.rooms))fail();
   const ids=new Set(affected.map(room=>room.id));
   if(pack.tables.length!==pack.rooms.length||new Set(pack.rooms.map(room=>room.id)).size!==pack.tables.length
    ||pack.rooms.some(room=>!pack.tables.includes(room.id))
    ||pack.rooms.filter(room=>room.presentationLaneId===id).some(room=>!affected.some(row=>same(row,room)))
    ||affected.some(room=>!pack.rooms.some(row=>same(row,room)))
    ||pack.rooms.some(room=>!ids.has(room.id))
    // Shared defaults or the full presentation hash could change neighbours. Refuse
    // until a separately reviewed whole-company cutover is available.
    ||Object.keys(pack.branding.roomGameConfigVersions??{}).some(roomId=>!ids.has(roomId)))fail();
   const targets=await standardTargetConfigurations(repository,operators,pack,affected);
   // Legacy material can still play its frozen config, but cannot be rebuilt
   // for another scene. Refuse before presenting an actionable confirmation;
   // the apply handler rebuilds this same plan under its transaction locks.
   if(targets.some(target=>!target.nativeMaterial))throw new StudioStorageError('studio_scene_replacement_material_incompatible',409);
   for(const target of targets)if(!Array.isArray((await operators.getPackage(operator.id,target.packageRevision))?.rooms))fail();
   targetConfigs.push(...targets);
   const retained=withoutPresentationLanes(presentation,[id]);
   const merged=mergePresentation(null,standard.presentation,retained);
   let branding=structuredClone(pack.branding);
   // Company defaults cannot leak a colour or layer choice into the standard.
   // Keep them for neighbours; explicit overrides bind only reviewed rooms.
   for(const room of affected){
    const current=administration.rooms.find(row=>row.id===room.id);
    current.presentationLaneId=reference.presentationLaneId;current.gameLaneId=replacement.lane.id;
    const layers=standard.presentation.lanes[0].layers;
    branding.roomOverrides??={};
    branding.roomOverrides[room.id]={...(branding.roomOverrides[room.id]??{}),dealer:layers.dealer.default,
     ...(layers.background.default?{background:layers.background.default}:{}),...(layers.table.default?{table:layers.table.default}:{})};
    // Null/disabled layers and company colours cannot be expressed as safe
    // room overrides. Refuse such defaults instead of losing neighbour data.
    if(branding.color||branding.tableColor||['background','table'].some(role=>!layers[role].default&&branding[role]))fail();
    for(const key of ['color','background','table'])if(key==='color'||!layers[key]?.default)delete branding.roomOverrides[room.id][key];
    rooms.push({id:room.id,name:room.name,operatorId:operator.id});
   }
   if(branding.lane===id)delete branding.lane;
   branding=withPackagePresentation(branding,merged,{allowExtended:pack.branding[PRESENTATION_PACKAGE_KEY]?.format===EXTENDED_PRESENTATION_FORMAT});
   const change={operatorId:operator.id,expectedRevision:pack.revision,lanes:merged.lanes.map(row=>row.id),games:[...pack.games],tables:[...pack.tables],branding};
   change.rooms=packageRoomsFor(administration,change);changes.push(change);
  }
  if(selected.some(room=>!rooms.some(row=>row.id===room.id)))fail();
  const next=structuredClone(project.value);next.lanes=next.lanes.filter(row=>row.id!==id);validateProject(next);
  const token=createHash('sha256').update(canonicalStudioJson({scope:repository.scope,id,useStandard:true,
   project:project.revision,administration:administrationDocument.revision,standard:standard.reference,media:standard.mediaPreconditions,
   targetConfigs,pins,packages:versions})).digest('hex');
  return {name:compositionLabel(lane.label),token,blockers:[],removes:{composition:true},project:next,projectRevision:project.revision,
   administration,administrationDocument,changes,replacement:{standardAppearance:reference,rooms,retainedWindows:pins.length}};
 }));
}
