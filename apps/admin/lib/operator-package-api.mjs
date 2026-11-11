import { operatorAuditContext } from './operator-audit-context.mjs';
import { PARTNER_PREVIEW_OPERATORS } from './partner-preview-policy.mjs';
import { normalizeProject, LANE_ID, RESERVED_LANE_IDS } from '../../../packages/presentation/contracts/studio-model.mjs';
import { buildPresentationPackage, validatePresentationPackage } from '../../../packages/presentation/contracts/presentation-layers.mjs';
import { BASE_DEALER_IDS } from '../../../packages/presentation/contracts/dealer-identity.mjs';
import { createOperatorStore } from '../../../packages/operators/server/operator-store.mjs';
import { canonicalStudioJson, validateStudioScope, validateRevision, StudioStorageError } from '../../../packages/studio-registry/server/document-contract.mjs';
import {captureFrozenPresentation, selectedRegisteredIdleDefaults, assertCapturedPresentationMedia, assertPublishedRoomBindings, unpublishedMediaPreconditions} from '../../../packages/presentation/server/frozen-presentation-capture.mjs';
import {prepareWithinPackageLimit,presentationPackageRequiresV29,PRESENTATION_RUNTIME_UPDATE_REQUIRED} from './presentation-runtime-readiness.mjs';
import { withPackagePresentation, readPackagePresentation, publicPackageBranding, encodePresentationPackage, PRESENTATION_PACKAGE_KEY } from '../../../packages/presentation/server/presentation-package.mjs';
import {resolvePackageRoom,listPackageRooms} from '../../../packages/presentation/server/package-rooms.mjs';
import {roomGame,isRoomOperatorId} from '../../../packages/presentation/contracts/presentation-room.mjs';
import {isGameLaneId} from '../../../packages/presentation/contracts/game-lane-id.mjs';
import {resolveRoomBranding} from '../../../packages/operators/contracts/branding.mjs';
import {sceneLayoutPublication} from '../../../packages/presentation/contracts/scene-layout-publication.mjs';
import {refreshFrozenDealerIdle} from '../../../packages/presentation/server/refresh-frozen-dealer-idle.mjs';
import {assertAiTablesFit} from './ai-table-publication-guard.mjs';
import {isActiveDealerId} from '../../../packages/presentation/contracts/dealer-identity.mjs';
import {withoutOperatorMaterials} from '../../../packages/presentation/server/operator-material-merge.mjs';
import {mergeOperatorMaterialsForPublication,operatorMaterialFingerprint,presentationFits,publicationRooms,readOperatorMaterialRows} from './operator-material-publication.mjs';
import {createRoomRelease,ROOM_RELEASE_ACTION} from './rooms/room-release.mjs';
import {AI_ADOPT_ACTION} from './ai-material-adoption.mjs';
import {adminAssignmentView,assertAssignmentFits,assertDealerList,assignedLists,companyRoomDealers,validateAdminAssignment,validateAssignedLists,ASSIGNMENT_LISTS,PARTNER_ASSIGNMENT_KEY} from './partner-assignment.mjs';
import {companyAppearance} from '../../../packages/presentation/contracts/appearance-options.mjs';
import {allowsWorkspaceResource,internalPartnerContext} from './partner-workspace-access.mjs';
import {nativeFilmedPlanningMutations} from './presentation-runtime-readiness.mjs';
import {affectedRooms,assertCompanyLanes,assertNoPausedRoom,changedLanes,retainedCompanyPresentation,withListedOptions} from './company-assignment-publication.mjs';
import {mergePresentation} from './rooms/presentation-room-api.mjs';

// Bolag › Tilldelat: Admins `assignment` i paketets branding (ADMIN-FORENKLING 5.3).
export const ASSIGNMENT_ACTION='publish-assignment';
// Får använda: listorna ovanpå det publicerade (company-assignment-publication.mjs), och samma beräkning utan skrivning,
// som säger vilka spelbord som får ändrade val innan Admin sparar.
export const COMPANY_ASSIGNMENT_ACTION='publish-company-assignment';
export const COMPANY_ASSIGNMENT_PREVIEW_ACTION='preview-company-assignment';
const COMPANY_ACTIONS=Object.freeze([COMPANY_ASSIGNMENT_ACTION,COMPANY_ASSIGNMENT_PREVIEW_ACTION]);

const fail = statusCode => { throw Object.assign(new Error('operator_package_rejected'), { statusCode }); };

export function fixtureLaneOperators() {
  return PARTNER_PREVIEW_OPERATORS.map(operator => ({ id: operator.id, slug: operator.slug, name: operator.name }));
}

// Writes need the pool itself. `{ query }` cannot BEGIN/lock (L24) and is refused
// before createOperatorStore, including for the read used by this page.
export async function openWritableOperatorStore({ pool, scope, now, storeFactory } = {}) {
  if (typeof pool?.connect !== 'function' || typeof pool?.query !== 'function') fail(503);
  const create = storeFactory ?? (await import('../../../packages/operators/server/operator-store.mjs')).createOperatorStore;
  if (typeof create !== 'function') fail(503);
  return create({ sql: pool, scope, now });
}

export function presentationLaneIds(project) {
  let normalized;
  try { normalized = normalizeProject(project); }
  catch (error) {
    if (error?.statusCode === 400) fail(422);
    throw error;
  }
  const ids = Array.isArray(normalized?.lanes) ? normalized.lanes.map(lane => lane.id).filter(id => typeof id === 'string') : [];
  return ids;
}

function exactKeys(body, keys) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400);
  const present = Object.keys(body);
  if (present.length !== keys.length || keys.some(key => !Object.hasOwn(body, key))) fail(400);
}

// Older callers may omit the revision; current editors send the revision they
// actually displayed so a stale tab cannot replace a newer package selection.
function requestedPackageRevision(body) {
  const specified = Object.hasOwn(body ?? {}, 'expectedPackageRevision');
  exactKeys(body, ['operatorId', 'lanes', ...(specified ? ['expectedPackageRevision'] : [])]);
  const revision = body.expectedPackageRevision;
  if (specified && revision !== null && (!Number.isSafeInteger(revision) || revision < 1)) fail(422);
  return specified ? revision : undefined;
}
function selectedLanes(value, allowed) {
  if (!allowed.length) throw new StudioStorageError('studio_presentation_required', 422);
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length < 1 || value.length > 32) fail(422);
  if (new Set(value).size !== value.length || value.some(item => typeof item !== 'string' || !allowed.includes(item))) fail(422);
  return value;
}

function sceneLayoutIntent(body){
  exactKeys(body,['action','operatorId','compositionId','expectedPackageRevision','expectedProjectRevision']);
  if(body.action!=='publish-scene-layout'||!isRoomOperatorId(body.operatorId)
    ||typeof body.compositionId!=='string'||!LANE_ID.test(body.compositionId)||RESERVED_LANE_IDS.has(body.compositionId)
    ||!Number.isSafeInteger(body.expectedPackageRevision)||body.expectedPackageRevision<1)fail(422);
  validateRevision(body.expectedProjectRevision);
  return structuredClone(body);
}
const sceneConflict=()=>{throw new StudioStorageError('studio_conflict',409);};
function idleRefreshIntent(body){
  exactKeys(body,['action','operatorId','roomId','dealerId','expectedPackageRevision']);
  if(body.action!=='refresh-dealer-idle'||!isRoomOperatorId(body.operatorId)||!isGameLaneId(body.roomId)
    ||!isActiveDealerId(body.dealerId)||!Number.isSafeInteger(body.expectedPackageRevision)||body.expectedPackageRevision<1)fail(422);
  return structuredClone(body);
}
function idleRefreshPresentation(current,administration,body){
  if(!current||current.operatorId!==body.operatorId||current.revision!==body.expectedPackageRevision)sceneConflict();
  const presentation=readPackagePresentation(current),room=resolvePackageRoom({administration,package:current,operatorId:body.operatorId,roomId:body.roomId});
  if(!presentation||!room||room.state!=='live'||roomGame(room)!=='blackjack')sceneConflict();
  const lane=presentation.lanes.find(row=>row.id===room.presentationLaneId);
  const branding=resolveRoomBranding({lane:presentation.lanes[0].id,...publicPackageBranding(current.branding)},room.id,lane.id);
  if((branding.dealer??lane.layers.dealer.default)!==body.dealerId)sceneConflict();
  return presentation;
}
// Company material is stripped first and merged again by the caller, so the
// AI table guard and the geometry rules see only Admin's own frozen material.
function publishedScenePresentation(current,administration,projectDocument,body,materialRows=[]){
  if(!current||current.operatorId!==body.operatorId||current.revision!==body.expectedPackageRevision)sceneConflict();
  if(projectDocument?.revision!==body.expectedProjectRevision||projectDocument.value?.revision!==body.expectedProjectRevision)sceneConflict();
  const frozen=readPackagePresentation(current),presentation=frozen&&materialRows.length?withoutOperatorMaterials(frozen,materialRows):frozen;
  const lane=presentation?.lanes.find(row=>row.id===body.compositionId);
  if(!lane||!current.lanes.includes(body.compositionId))sceneConflict();
  const saved=normalizeProject(projectDocument.value).lanes?.find(row=>row.id===body.compositionId);
  if(!saved?.composition)fail(422);
  const candidate=sceneLayoutPublication(lane,saved);
  if(!candidate.changed)fail(422);
  lane.composition=candidate.composition;
  const checked=validatePresentationPackage(presentation);
  // A new placement must still fit the AI table graphics this template shows.
  assertAiTablesFit(checked.lanes.filter(row=>row.id===body.compositionId),checked.assets);
  assertPublishedRoomBindings({administration,operatorId:body.operatorId,currentPackage:current,presentation:checked});
  const affectedRooms=listPackageRooms({administration,package:current,operatorId:body.operatorId})
    .filter(room=>room.presentationLaneId===body.compositionId).map(({id,name,state})=>({id,name,state}));
  return {presentation:checked,affectedRooms};
}
function freeze(value){
  if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}
  return value;
}

// materials: optional sql => operator material store (Bolagets eget material).
// Without it, or without migration 021, every publication is unchanged.
// resolveRoomMaterial: optional pure room-material resolver for the room publication
// (room-release.mjs); the default is the native frozen-material producer, version 2.
export function createOperatorPackageApi({ pool, scope, project, gameLanes, repository, videoRegistry, now = () => Date.now(), storeFactory, materials = null, resolveRoomMaterial } = {}) {
  const handlers = new Map();
  async function store() {
    return openWritableOperatorStore({ pool, scope, now, storeFactory });
  }
  const materialRows = async (sql, operatorId) => materials ? readOperatorMaterialRows(materials(sql), operatorId) : [];
  // The merge is negotiated before SQL; the transaction proves the same rows.
  function mergedMaterials(presentation, rows, {administration, pack, branding, allowExtended}) {
    if (!materials) return {presentation};
    const merged = mergeOperatorMaterialsForPublication({presentation, rows, rooms:publicationRooms(administration, pack?.operatorId, pack),
      fits:presentationFits({branding, base:presentation, allowExtended})});
    return {presentation:merged.presentation, materialWarnings:merged.warnings, materialFingerprint:operatorMaterialFingerprint(rows)};
  }
  async function assertSameMaterials(client, operatorId, fingerprint) {
    if (materials && operatorMaterialFingerprint(await materialRows(client, operatorId)) !== fingerprint) sceneConflict();
  }
  const warningsOf = prepared => prepared.materialWarnings?.length ? {materialWarnings:structuredClone(prepared.materialWarnings)} : {};
  // Tilldelat material som en scen inte kan erbjuda (bord utan mätt plats, fast bakgrund): {role,id,laneId,dealerId,reason}.
  const notOfferedOf = prepared => prepared.notOffered?.length ? {notOffered:structuredClone(prepared.notOffered)} : {};
  const canExtend = () => typeof repository?.withMutationContext === 'function';
  const preparedValues = new WeakSet();
  const preparations = new Map();
  // En publicering per spelbord (steg D). Egen förberedelse och transaktion; övriga actions oförändrade.
  const release = createRoomRelease({pool, scope, repository, videoRegistry, now, materials, store,
    ...(resolveRoomMaterial ? {resolveMaterial:resolveRoomMaterial} : {})});
  handlers.set('GET /admin-app/api/admin/room-release', release.read);
  async function prepareIdleRefresh(context){
    const body=idleRefreshIntent(context.body);
    if(!repository?.readPresentationSnapshot||!repository.transaction||!repository.withTransactionClient
      ||canonicalStudioJson(validateStudioScope(repository.scope))!==canonicalStudioJson(validateStudioScope(scope))
      ||!videoRegistry?.loadCaptured||!videoRegistry.verifyCapturedMedia)fail(503);
    if(canonicalStudioJson(validateStudioScope(context.scope))!==canonicalStudioJson(validateStudioScope(scope)))fail(403);
    const operators=await store(),operator=await operators.getOperatorById(body.operatorId);
    if(!operator||operator.status!=='active')sceneConflict();
    const current=await operators.getCurrentPackage(body.operatorId),snapshot=await repository.readPresentationSnapshot();
    const previous=idleRefreshPresentation(current,snapshot.administrationDocument.value,body);
    const captured=refreshFrozenDealerIdle({presentation:previous,snapshot,inventory:await videoRegistry.loadCaptured(snapshot),dealerId:body.dealerId});
    await videoRegistry.verifyCapturedMedia(captured.mediaPreconditions);
    const merged=mergedMaterials(captured.presentation,await materialRows(pool,body.operatorId),
      {administration:snapshot.administrationDocument.value,pack:current,branding:current.branding,allowExtended:canExtend()});
    const value=freeze({action:body.action,intent:canonicalStudioJson(body),operatorId:body.operatorId,expectedPackageRevision:body.expectedPackageRevision,
      projectRevision:snapshot.projectDocument.revision,administrationRevision:snapshot.administrationDocument.revision,...captured,...merged});
    preparedValues.add(value);return value;
  }
  async function prepareSceneLayout(context){
    const body=sceneLayoutIntent(context.body);
    if(!repository?.readDocument||!repository.transaction||!repository.withTransactionClient
      ||canonicalStudioJson(validateStudioScope(repository.scope))!==canonicalStudioJson(validateStudioScope(scope)))fail(503);
    if(canonicalStudioJson(validateStudioScope(context.scope))!==canonicalStudioJson(validateStudioScope(scope)))fail(403);
    const operators=await store(),operator=await operators.getOperatorById(body.operatorId);
    if(!operator||operator.status!=='active')sceneConflict();
    const current=await operators.getCurrentPackage(body.operatorId),administration=await repository.readDocument('administration'),projectDocument=await repository.readDocument('project');
    if(!administration)sceneConflict();
    const rows=await materialRows(pool,body.operatorId);
    const candidate=publishedScenePresentation(current,administration.value,projectDocument,body,rows);
    const merged=mergedMaterials(candidate.presentation,rows,{administration:administration.value,pack:current,branding:current.branding,allowExtended:canExtend()});
    assertPublishedRoomBindings({administration:administration.value,operatorId:body.operatorId,currentPackage:current,presentation:merged.presentation});
    const value=freeze({action:body.action,intent:canonicalStudioJson(body),operatorId:body.operatorId,
      expectedPackageRevision:body.expectedPackageRevision,projectRevision:body.expectedProjectRevision,
      administrationRevision:administration.revision,...candidate,...merged});
    preparedValues.add(value);return value;
  }
  // Bara en N1-administratör med konto skriver tilldelningen, med samma policy som
  // Utseende och rummets publicering (presentations.configure som internal-admin).
  // Partnersessioner når aldrig Admins endpoint, och partnerns utseendeutkast kan
  // inte skriva `assignment` (partner-branding-api.mjs tar bara bolagets fält).
  function assignmentIntent(context) {
    const body=context.body;
    exactKeys(body,['action','operatorId','expectedPackageRevision','assignment',...(COMPANY_ACTIONS.includes(body?.action)?['lanes']:[])]);
    if(!isRoomOperatorId(body.operatorId)||!Number.isSafeInteger(body.expectedPackageRevision)||body.expectedPackageRevision<1)fail(400);
    const actor=context.actor;
    const internal=internalPartnerContext({accountId:actor?.accountId,role:actor?.role,scope},{id:body.operatorId,status:'active',scope});
    if(!allowsWorkspaceResource(internal,'presentations.configure',{scope,operatorId:body.operatorId}))fail(403);
    if(canonicalStudioJson(validateStudioScope(context.scope))!==canonicalStudioJson(validateStudioScope(scope)))fail(403);
    return body;
  }
  function assertAssignmentPackage(operator,current,body) {
    if(!operator||operator.status!=='active'||!current||current.operatorId!==body.operatorId)fail(404);
    if(current.revision!==body.expectedPackageRevision)fail(409);
  }
  // Listorna (dealers, backgrounds, tables) prövas mot projektet; det läses bara när en lista skickas.
  const listsIn=assignment=>Boolean(assignment)&&typeof assignment==='object'&&Object.keys(ASSIGNMENT_LISTS).some(key=>Object.hasOwn(assignment,key));
  async function assignmentProject(body) {
    if(!listsIn(body.assignment))return null;
    if(typeof repository?.readDocument!=='function')fail(503);
    try{return normalizeProject((await repository.readDocument('project'))?.value);}catch{return fail(503);}
  }
  // Dealerlistan prövas mot bolagets spelbord, så administrationen läses bara när en dealerlista skickas.
  async function assignmentAdministration(body) {
    if(!Array.isArray(body.assignment?.dealers))return null;
    try{return (await repository.readDocument('administration'))?.value??null;}catch{return fail(503);}
  }
  // En dealer som ett av bolagets spelbord har står kvar, och varje dealer har en scen bland `lanes` (partner-assignment.mjs).
  const assertDealers=({assignment,current,administration,project,lanes,operatorId})=>assertDealerList(assignment,
    {rooms:companyRoomDealers({pack:current,administration,project,operatorId}),lanes});
  function assignmentCandidate(operator,current,body,project=null,administration=null) {
    assertAssignmentPackage(operator,current,body);
    const presentation=readPackagePresentation(current);
    if(!presentation)fail(409); // Tilldelningen bygger på paketets frysta miljöer.
    const assignment=validateAdminAssignment(body.assignment,presentation,project);
    assertDealers({assignment,current,administration,project,lanes:presentation.lanes,operatorId:body.operatorId});
    assertAssignmentFits(current.branding,assignment);
    // Utan ny frysning gäller listorna från nästa publicering; svaret visar redan nu vilket material
    // som inte går att erbjuda i vilken scen (samma regel som publiceringen, appearance-options.mjs).
    const {notOffered}=project?companyAppearance(project,current.lanes,assignment):{notOffered:[]};
    return {presentation,assignment,...(notOffered.length?{notOffered}:{})};
  }
  async function prepareAssignment(context) {
    const body=assignmentIntent(context);
    if(!repository?.transaction||!repository.withTransactionClient)fail(503);
    const operators=await store(),operator=await operators.getOperatorById(body.operatorId),current=await operators.getCurrentPackage(body.operatorId);
    const candidate=assignmentCandidate(operator,current,body,await assignmentProject(body),await assignmentAdministration(body));
    const value=freeze({action:body.action,intent:canonicalStudioJson(body),operatorId:body.operatorId,expectedPackageRevision:body.expectedPackageRevision,
      ...candidate,mutations:[...nativeFilmedPlanningMutations(current),{kind:'presentation-package',value:candidate.presentation}]});
    preparedValues.add(value);return value;
  }
  // Får använda (company-assignment-publication.mjs): bolagets frysta scener står kvar och får bara listornas bakgrunder och
  // bord; bara en scen som är ny för bolaget fångas ur projektet. Scenerna som sidan skickar prövas mot de frysta scenernas
  // dealers (assertCompanyLanes) och nekas när de inte stämmer. Förhandsvisningen räknar samma sak på samma underlag, med
  // de nya scenerna fångade, men utan leverantörskontroll och utan skrivning, och svarar med de spelbord som får ändrade val.
  async function prepareCompanyAssignment(context) {
    const body=structuredClone(assignmentIntent(context)),preview=body.action===COMPANY_ASSIGNMENT_PREVIEW_ACTION,{operatorId,lanes}=body;
    if(!Array.isArray(lanes)||Object.getPrototypeOf(lanes)!==Array.prototype||lanes.length<1||lanes.length>32
      ||new Set(lanes).size!==lanes.length||lanes.some(id=>typeof id!=='string'||!LANE_ID.test(id)))fail(422);
    // Scenplanen räknas på dealerlistan, så Får använda skickar den alltid.
    if(!Array.isArray(body.assignment?.dealers))fail(422);
    if(!repository?.readPresentationSnapshot||!repository.readDocument||!repository.transaction||!repository.withTransactionClient
      ||canonicalStudioJson(validateStudioScope(repository.scope))!==canonicalStudioJson(validateStudioScope(scope)))fail(503);
    const operators=await store(),current=await operators.getCurrentPackage(operatorId);
    assertAssignmentPackage(await operators.getOperatorById(operatorId),current,body);
    const published=readPackagePresentation(current);
    if(!published)fail(409); // Listorna läggs på bolagets frysta scener.
    const rows=await materialRows(pool,operatorId),frozen=rows.length?withoutOperatorMaterials(published,rows):published;
    // The preview captures a new scene like the publication does, so both count on the same presentation (a captured
    // dealer's lobby media, for one): only the provider check and the write are left out.
    const {retained,added}=retainedCompanyPresentation(frozen,lanes),capture=added.length>0;
    // A new scene is captured from one consistent snapshot; otherwise the two documents are enough.
    const snapshot=capture?await repository.readPresentationSnapshot()
      :{projectDocument:await repository.readDocument('project'),administrationDocument:await repository.readDocument('administration')};
    if(!snapshot.projectDocument||!snapshot.administrationDocument)fail(503);
    const saved=normalizeProject(snapshot.projectDocument.value),administration=snapshot.administrationDocument.value;
    // The scenes sent must be the ones the frozen scenes' dealers give, never the project's (a saved but unpublished dealer).
    assertCompanyLanes({frozen,lanes,dealers:body.assignment.dealers,administration,operatorId,project:saved});
    if(added.some(id=>!saved.lanes.some(lane=>lane.id===id)))fail(422);
    const assigned=validateAssignedLists(body.assignment,saved);
    let presentation=retained,mediaPreconditions=[];
    if(capture) {
      const sources=saved.lanes.filter(lane=>added.includes(lane.id));
      assertAiTablesFit(sources,saved.layerAssets??[]);
      const hasDealers=sources.some(lane=>lane.dealers.length||lane.layers.dealer.allowed.length);
      if(hasDealers&&(!videoRegistry?.loadCaptured||!videoRegistry?.verifyCapturedMedia))throw new StudioStorageError('studio_media_registry_unavailable');
      const inventory=hasDealers?await videoRegistry.loadCaptured(snapshot):null;
      for(const id of added) {
        const captured=captureFrozenPresentation({snapshot,selectedLaneIds:[id],inventory,requiredIdleDealerIds:selectedRegisteredIdleDefaults(saved,[id]),previous:frozen});
        mediaPreconditions.push(...captured.mediaPreconditions);
        // Like Sätt vid bord: only the new scene comes from the project; a dealer the package already carries must be the same.
        presentation=presentation?mergePresentation(null,captured.presentation,presentation):captured.presentation;
      }
      mediaPreconditions=[...new Map(mediaPreconditions.map(row=>[row.id,row])).values()];
      if(mediaPreconditions.length&&!preview)await videoRegistry.verifyCapturedMedia(unpublishedMediaPreconditions(mediaPreconditions,published));
    }
    if(!presentation) {
      // Ingen scen alls (lanes har minst en, så det händer inte): inget av bolagets spelbord ändras.
      const value=freeze({action:body.action,intent:canonicalStudioJson(body),operatorId,preview:{open:[],paused:[]}});
      preparedValues.add(value);return value;
    }
    const listed=withListedOptions(presentation,saved,assigned);
    if(!preview)assertAiTablesFit(changedLanes(frozen,listed.presentation),listed.presentation.assets);
    const merged=mergedMaterials(listed.presentation,rows,{administration,pack:current,branding:current.branding,allowExtended:canExtend()});
    const assignment=validateAdminAssignment(body.assignment,merged.presentation,saved);
    const affected=affectedRooms({administration,current,lanes:merged.presentation.lanes.map(lane=>lane.id),presentation:merged.presentation});
    if(preview) {
      const value=freeze({action:body.action,intent:canonicalStudioJson(body),operatorId,preview:affected});
      preparedValues.add(value);return value;
    }
    assertDealers({assignment,current,administration,project:saved,lanes:merged.presentation.lanes,operatorId});
    assertAssignmentFits(current.branding,assignment);
    // A paused table with published settings cannot take a new frozen content (room-game-publication.mjs): say which one.
    assertNoPausedRoom(affected);
    const value=freeze({operatorId,lanes:[...lanes],...merged,mediaPreconditions,expectedPackageRevision:current.revision,
      projectRevision:snapshot.projectDocument.revision,administrationRevision:snapshot.administrationDocument.revision,
      ...(listed.notOffered.length?{notOffered:listed.notOffered}:{}),action:COMPANY_ASSIGNMENT_ACTION,intent:canonicalStudioJson(body),assignment,
      mutations:[...nativeFilmedPlanningMutations(current),{kind:'presentation-package',value:merged.presentation}]});
    preparedValues.add(value);
    return value;
  }
  async function prepareUnbounded(context) {
    if(context.body?.action===ASSIGNMENT_ACTION)return prepareAssignment(context);
    if(COMPANY_ACTIONS.includes(context.body?.action))return prepareCompanyAssignment(context);
    if([ROOM_RELEASE_ACTION,AI_ADOPT_ACTION].includes(context.body?.action))return release.prepare(context);
    if(context.body?.action==='refresh-dealer-idle')return prepareIdleRefresh(context);
    if(context.body?.action==='publish-scene-layout')return prepareSceneLayout(context);
    const expectedPackageRevision = requestedPackageRevision(context.body);
    const operatorId = context.body.operatorId;
    if (typeof operatorId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/.test(operatorId)) fail(422);
    // Clone the intent before any asynchronous read/provider verification.
    const wanted = structuredClone(context.body.lanes);
    if (!repository) return null;
    if (!repository.readPresentationSnapshot || !repository.transaction || !repository.withTransactionClient
      || canonicalStudioJson(validateStudioScope(repository.scope)) !== canonicalStudioJson(validateStudioScope(scope))) fail(503);
    const snapshot = await repository.readPresentationSnapshot();
    const saved = normalizeProject(snapshot.projectDocument.value);
    const lanes = selectedLanes(wanted, presentationLaneIds(saved));
    // Refuse an AI table graphic drawn for another dealer or placement before any I/O or freezing.
    assertAiTablesFit(saved.lanes.filter(lane => lanes.includes(lane.id)), saved.layerAssets ?? []);
    const source = saved;
    const hasDealers = source.lanes.filter(lane => lanes.includes(lane.id)).some(lane => lane.dealers.length || lane.layers.dealer.allowed.length);
    if (hasDealers && (!videoRegistry?.loadCaptured || !videoRegistry?.verifyCapturedMedia)) {
      throw new StudioStorageError('studio_media_registry_unavailable');
    }
    // This package revision is a server-read CAS precondition, never a guessed
    // null. Reading it before I/O ensures concurrent branding cannot be erased.
    const operators = await store();
    const current = await operators.getCurrentPackage(operatorId);
    if (expectedPackageRevision !== undefined && (current?.revision ?? null) !== expectedPackageRevision) fail(409);
    const inventory = hasDealers ? await videoRegistry.loadCaptured(snapshot) : null;
    const rooms=(snapshot.administrationDocument.value.rooms??[]).filter(room=>room.operatorId===operatorId&&current?.tables?.includes(room.id));
    const blackjackLanes=lanes.filter(id=>!rooms.some(room=>room.presentationLaneId===id)
      ||rooms.some(room=>room.presentationLaneId===id&&(room.game??'blackjack')==='blackjack'));
    const rouletteLanes=lanes.filter(id=>rooms.some(room=>room.presentationLaneId===id&&room.game==='roulette'));
    // An unchanged background experience keeps the bytes of the current version (a legacy or unreadable one gives none).
    let previous = null;
    try { previous = current ? readPackagePresentation(current) : null; } catch { previous = null; }
    // The company's stated background and table lists (the published assignment) decide each frozen scene's
    // options; without lists they are derived as before.
    const assigned = assignedLists(current);
    const captured = captureFrozenPresentation({snapshot, selectedLaneIds:lanes, inventory,
      requiredIdleDealerIds:selectedRegisteredIdleDefaults(source, blackjackLanes),
      requiredRouletteIdleDealerIds:selectedRegisteredIdleDefaults(source, rouletteLanes), previous, assigned});
    // Provider check only for clips the live package does not already carry; the lock rechecks all.
    if (captured.mediaPreconditions.length) await videoRegistry.verifyCapturedMedia(unpublishedMediaPreconditions(captured.mediaPreconditions, previous));
    const merged = mergedMaterials(captured.presentation, await materialRows(pool, operatorId),
      {administration:snapshot.administrationDocument.value, pack:current, branding:current?.branding ?? {}, allowExtended:canExtend()});
    const value = freeze({operatorId, lanes:[...lanes], ...captured, ...merged, expectedPackageRevision:current?.revision ?? null});
    preparedValues.add(value);
    return value;
  }
  // Counts against the limit that applies: 30 720 until something does not fit (presentation-runtime-readiness.mjs).
  const prepare = context => prepareWithinPackageLimit(repository, () => prepareUnbounded(context));
  preparations.set('POST /admin-app/api/admin/operator-package', prepare);
  function result(published, presentation) {
    return {ok:true, operatorId:published.operatorId, packageRevision:published.revision, package_revision:published.revision,
      lanes:[...published.lanes], games:[...published.games], tables:[...published.tables], presentation};
  }
  function encodingOptions(presentation) {
    const allowExtended=typeof repository?.withMutationContext==='function';
    if(!allowExtended&&presentationPackageRequiresV29(presentation))
      throw new StudioStorageError(PRESENTATION_RUNTIME_UPDATE_REQUIRED,503);
    return {allowExtended};
  }
  handlers.set('POST /admin-app/api/admin/operator-package', async context => {
    if(context.body?.action===ASSIGNMENT_ACTION){
      const body=assignmentIntent(context),prepared=context.prepared===undefined?await prepare(context):context.prepared;
      if(!preparedValues.has(prepared)||prepared.action!==body.action||prepared.intent!==canonicalStudioJson(body))fail(422);
      return repository.transaction(()=>repository.withTransactionClient(async client=>{
        const operators=await createOperatorStore({sql:client,scope,now,transaction:work=>repository.withTransactionClient(work)});
        const operator=await operators.getOperatorById(body.operatorId),current=await operators.getCurrentPackage(body.operatorId);
        // Läses om under bolagets lås: samma revision och samma frysta presentation som förberedelsen.
        const candidate=assignmentCandidate(operator,current,body,await assignmentProject(body),await assignmentAdministration(body));
        if(canonicalStudioJson(candidate.presentation)!==canonicalStudioJson(prepared.presentation))fail(409);
        // Bara tilldelningen byts; allt annat i paketet (presentation, val, spelbord) står kvar.
        // Journalen: package.publish med tilldelningen före och efter (operator-store.mjs).
        const published=await operators.publishPackage({actor:context.actor.user,audit:operatorAuditContext(context.actor),operatorId:body.operatorId,
          expectedRevision:current.revision,lanes:current.lanes,games:current.games,tables:current.tables,
          branding:{...current.branding,[PARTNER_ASSIGNMENT_KEY]:candidate.assignment}});
        return {ok:true,operatorId:published.operatorId,packageRevision:published.revision,assignment:adminAssignmentView(published,candidate.presentation),
          ...notOfferedOf(candidate)};
      }),{presentationMutation:prepared.mutations});
    }
    // Förhandsvisningen skriver inget: de öppna spelborden som får ändrade val och de pausade som stoppar publiceringen.
    if(context.body?.action===COMPANY_ASSIGNMENT_PREVIEW_ACTION){
      const body=assignmentIntent(context),prepared=context.prepared===undefined?await prepare(context):context.prepared;
      if(!preparedValues.has(prepared)||prepared.action!==body.action||prepared.intent!==canonicalStudioJson(body)||!prepared.preview)fail(422);
      return {ok:true,operatorId:body.operatorId,packageRevision:body.expectedPackageRevision,
        rooms:structuredClone(prepared.preview.open),paused:structuredClone(prepared.preview.paused)};
    }
    if([ROOM_RELEASE_ACTION,AI_ADOPT_ACTION].includes(context.body?.action))return release.publish(context);
    if(context.body?.action==='refresh-dealer-idle'){
      const body=idleRefreshIntent(context.body),prepared=context.prepared===undefined?await prepare(context):context.prepared;
      if(!preparedValues.has(prepared)||prepared.action!==body.action||prepared.intent!==canonicalStudioJson(body))fail(422);
      if(canonicalStudioJson(validateStudioScope(context.scope))!==canonicalStudioJson(validateStudioScope(scope)))fail(403);
      const encoding=encodingOptions(prepared.presentation);
      return repository.transaction(()=>repository.withTransactionClient(async client=>{
        const operators=await createOperatorStore({sql:client,scope,now,transaction:work=>repository.withTransactionClient(work)});
        const operator=await operators.getOperatorById(body.operatorId),current=await operators.getCurrentPackage(body.operatorId);
        const project=await repository.readDocument('project'),administration=await repository.readDocument('administration');
        if(!operator||operator.status!=='active'||project?.revision!==prepared.projectRevision||administration?.revision!==prepared.administrationRevision)sceneConflict();
        idleRefreshPresentation(current,administration.value,body);
        await assertSameMaterials(client,body.operatorId,prepared.materialFingerprint);
        await assertCapturedPresentationMedia(repository,prepared.mediaPreconditions);
        assertPublishedRoomBindings({administration:administration.value,operatorId:body.operatorId,currentPackage:current,presentation:prepared.presentation});
        const branding={...current.branding,[PRESENTATION_PACKAGE_KEY]:encodePresentationPackage(prepared.presentation,encoding)};
        const published=await operators.publishPackage({actor:context.actor.user,audit:operatorAuditContext(context.actor),operatorId:body.operatorId,
          expectedRevision:body.expectedPackageRevision,lanes:current.lanes,games:current.games,tables:current.tables,branding});
        return {...result(published,prepared.presentation),idleRefreshed:{dealerId:body.dealerId,roomId:body.roomId},...warningsOf(prepared)};
      }),{presentationMutation:{kind:'presentation-package',value:prepared.presentation}});
    }
    if(context.body?.action==='publish-scene-layout'){
      const body=sceneLayoutIntent(context.body),prepared=context.prepared===undefined?await prepare(context):context.prepared;
      if(!preparedValues.has(prepared)||prepared.action!==body.action||prepared.intent!==canonicalStudioJson(body))fail(422);
      if(canonicalStudioJson(validateStudioScope(context.scope))!==canonicalStudioJson(validateStudioScope(scope)))fail(403);
      const encoding=encodingOptions(prepared.presentation);
      return repository.transaction(()=>repository.withTransactionClient(async client=>{
        const operators=await createOperatorStore({sql:client,scope,now,transaction:work=>repository.withTransactionClient(work)});
        const operator=await operators.getOperatorById(body.operatorId),current=await operators.getCurrentPackage(body.operatorId),administration=await repository.readDocument('administration'),projectDocument=await repository.readDocument('project');
        if(!operator||operator.status!=='active'||administration?.revision!==prepared.administrationRevision||projectDocument?.revision!==prepared.projectRevision)sceneConflict();
        const rows=await materialRows(client,body.operatorId);
        if(materials&&operatorMaterialFingerprint(rows)!==prepared.materialFingerprint)sceneConflict();
        const candidate=publishedScenePresentation(current,administration.value,projectDocument,body,rows),affectedRooms=candidate.affectedRooms;
        const {presentation}=mergedMaterials(candidate.presentation,rows,{administration:administration.value,pack:current,branding:current.branding,allowExtended:canExtend()});
        if(canonicalStudioJson(presentation)!==canonicalStudioJson(prepared.presentation))sceneConflict();
        assertPublishedRoomBindings({administration:administration.value,operatorId:body.operatorId,currentPackage:current,presentation});
        // Preserve every other branding field, including unrelated published room choices.
        // A saved branding draft is neither read nor published.
        const branding={...current.branding,[PRESENTATION_PACKAGE_KEY]:encodePresentationPackage(presentation,encoding)};
        const published=await operators.publishPackage({actor:context.actor.user,audit:operatorAuditContext(context.actor),operatorId:body.operatorId,
          expectedRevision:body.expectedPackageRevision,lanes:current.lanes,games:current.games,tables:current.tables,branding});
        return {...result(published,presentation),compositionId:body.compositionId,projectRevision:prepared.projectRevision,affectedRooms,...warningsOf(prepared)};
      }),{presentationMutation:{kind:'presentation-package',value:prepared.presentation}});
    }
    const companyIntent = context.body?.action===COMPANY_ASSIGNMENT_ACTION ? assignmentIntent(context) : null;
    const expectedPackageRevision = companyIntent ? companyIntent.expectedPackageRevision : requestedPackageRevision(context.body);
    if(companyIntent&&!repository)fail(503);
    if (repository) {
      const prepared = context.prepared === undefined ? await prepare(context) : context.prepared;
      if (!preparedValues.has(prepared) || prepared.operatorId !== context.body.operatorId
        || canonicalStudioJson(prepared.lanes) !== canonicalStudioJson(context.body.lanes)) fail(422);
      if(companyIntent&&(prepared.action!==COMPANY_ASSIGNMENT_ACTION||prepared.intent!==canonicalStudioJson(companyIntent)))fail(422);
      if (expectedPackageRevision !== undefined && prepared.expectedPackageRevision !== expectedPackageRevision) fail(409);
      const encoding=encodingOptions(prepared.presentation);
      return repository.transaction(() => repository.withTransactionClient(async client => {
        const operators = await createOperatorStore({sql:client, scope, now, transaction:work => repository.withTransactionClient(work)});
        const projectDocument = await repository.readDocument('project'), administrationDocument = await repository.readDocument('administration');
        const current = await operators.getCurrentPackage(prepared.operatorId);
        if(companyIntent)assertAssignmentPackage(await operators.getOperatorById(prepared.operatorId),current,companyIntent);
        if (projectDocument?.revision !== prepared.projectRevision || administrationDocument?.revision !== prepared.administrationRevision
          || (current?.revision ?? null) !== prepared.expectedPackageRevision) throw new StudioStorageError('studio_conflict', 409);
        await assertSameMaterials(client, prepared.operatorId, prepared.materialFingerprint);
        await assertCapturedPresentationMedia(repository, prepared.mediaPreconditions);
        assertPublishedRoomBindings({administration:administrationDocument.value, operatorId:prepared.operatorId,
          currentPackage:current, presentation:prepared.presentation});
        const branding=companyIntent ? {...current.branding,[PARTNER_ASSIGNMENT_KEY]:validateAdminAssignment(companyIntent.assignment,prepared.presentation,
          listsIn(companyIntent.assignment) ? normalizeProject(projectDocument.value) : null)} : current?.branding ?? {};
        const published = await operators.publishPackage({actor:context.actor.user, audit:operatorAuditContext(context.actor), operatorId:prepared.operatorId,
          expectedRevision:prepared.expectedPackageRevision, lanes:[...prepared.lanes],
          games:current?.games?.length ? [...current.games] : ['blackjack'], tables:current ? [...current.tables] : [],
          branding:withPackagePresentation(branding, prepared.presentation,encoding)});
        return {...result(published, prepared.presentation), ...warningsOf(prepared), ...notOfferedOf(prepared),
          ...(companyIntent ? {assignment:adminAssignmentView(published,prepared.presentation)} : {})};
      }),{presentationMutation:companyIntent?prepared.mutations:{kind:'presentation-package',value:prepared.presentation}});
    }
    // Local fixture/legacy adapters retain original-four behavior. A registered
    // extra dealer requires the native saved snapshot and immutable media path.
    const saved = normalizeProject(typeof project === 'function' ? await project() : project);
    const lanes = selectedLanes(context.body.lanes, presentationLaneIds(saved));
    assertAiTablesFit(saved.lanes.filter(lane => lanes.includes(lane.id)), saved.layerAssets ?? []);
    const source = saved;
    if (source.lanes.filter(lane => lanes.includes(lane.id)).some(lane => lane.dealers.some(id => !BASE_DEALER_IDS.includes(id))))
      throw new StudioStorageError('studio_media_registry_unavailable');
    const presentation = buildPresentationPackage(source, lanes, saved.layerAssets ?? []);
    const operators = await store();
    if (expectedPackageRevision !== undefined && typeof operators.getCurrentPackage !== 'function') fail(503);
    const current = typeof operators.getCurrentPackage === 'function' ? await operators.getCurrentPackage(context.body.operatorId) : null;
    if (expectedPackageRevision !== undefined && (current?.revision ?? null) !== expectedPackageRevision) fail(409);
    const published = await operators.publishPackage({actor:context.actor.user, audit:operatorAuditContext(context.actor), operatorId:context.body.operatorId,
      expectedRevision:current?.revision ?? null, lanes, games:current?.games?.length ? [...current.games] : ['blackjack'],
      tables:current ? [...current.tables] : [], branding:withPackagePresentation(current?.branding ?? {}, presentation)});
    return result(published, presentation);
  });
  return Object.freeze({
    handlers, preparations,
    listOperators: async () => {
      const operators = await store(), listed = await operators.listOperators();
      return Promise.all(listed.filter(operator => operator.status !== 'suspended').map(async operator => {
        const published = await operators.getCurrentPackage(operator.id);
        // Server-owned current assignment. The editor must not seed another
        // company's publish selection or omit lanes serving its live rooms.
        return { id: operator.id, slug: operator.slug, name: operator.name, status: operator.status,
          publishedPackage: published ? { revision: published.revision, lanes: [...published.lanes] } : null };
      }));
    },
  });
}
