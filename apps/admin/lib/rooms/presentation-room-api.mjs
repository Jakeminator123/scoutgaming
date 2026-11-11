import * as savedGameDocumentContract from '../../../../packages/studio-registry/server/document-contract.mjs';

import { operatorAuditContext } from '../operator-audit-context.mjs';
import {readStandardAppearance} from '../standard-appearance.mjs';
import {resolveRoomBranding} from '../../../../packages/operators/contracts/branding.mjs';
import { createHash } from 'node:crypto';
import { isPresentationRoomReadQuery } from '../studio-admin-contract.mjs';
import { normalizeProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { laneMaterialIds, validatePresentationPackage } from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import { compactBackgroundExperience } from '../../../../packages/presentation/contracts/background-experience.mjs';
import { presentationPackageSize } from '../../../../packages/presentation/contracts/presentation-package-size.mjs';
import { lobbyMediaAssetIds } from '../../../../packages/presentation/contracts/lobby-media.mjs';
import { mergeFrozenDealerPlayback, withoutFrozenMediaNotes } from '../../../../packages/presentation/contracts/frozen-dealer-playback.mjs';

import { gameLaneConfiguration } from '../../../../packages/presentation/contracts/game-lanes.mjs';
import {isGameLaneId} from '../../../../packages/presentation/contracts/game-lane-id.mjs';
import { createOperatorStore } from '../../../../packages/operators/server/operator-store.mjs';
import { readPackagePresentation, withPackagePresentation, publicPackageBranding } from '../../../../packages/presentation/server/presentation-package.mjs';
import { createSavedGamePolicy } from '../../../../packages/presentation/server/saved-game-policy.mjs';
import {isPresentationRoom, roomGame, roomPlayPath} from '../../../../packages/presentation/contracts/presentation-room.mjs';
import {packageRoomsFor,resolvePackageRoom} from '../../../../packages/presentation/server/package-rooms.mjs';
import { resolveFrozenDealerIdle } from '../../../../packages/presentation/server/frozen-dealer-idle.mjs';
import { captureFrozenPresentation, selectedRegisteredIdleDefaults, assertCapturedPresentationMedia,
  isPresentationRoomLaneCompatible, assertPublishedRoomBindings, unpublishedMediaPreconditions } from '../../../../packages/presentation/server/frozen-presentation-capture.mjs';
import { canonicalStudioJson, validateRevision, validateStudioScope, StudioStorageError } from '../../../../packages/studio-registry/server/document-contract.mjs';
import { validatePresentationCapabilities } from '../../../../packages/presentation/capability-contract.mjs';
import { NATIVE_FILMED_PLANNING_MUTATION, prepareWithinPackageLimit, presentationPackageRequiresV29, presentationPackageRequiresV30, PRESENTATION_RUNTIME_UPDATE_REQUIRED } from '../presentation-runtime-readiness.mjs';
import {assertPresentationRoomMaterials} from '../../../../packages/presentation/contracts/presentation-material-game.mjs';
import {withoutOperatorMaterials} from '../../../../packages/presentation/server/operator-material-merge.mjs';
import {mergeOperatorMaterialsForPublication,operatorMaterialFingerprint,presentationFits,publicationRooms,readOperatorMaterialRows} from '../operator-material-publication.mjs';
import {validateRoomGameConfig} from '../../../../packages/presentation/contracts/room-game-config.mjs';
import {assignedLists} from '../partner-assignment.mjs';

const { validateStudioGameAdministration } = createSavedGamePolicy({ documentContract: savedGameDocumentContract });

const operatorIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/;
const keyPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const fail = (status = 422, code = 'studio_presentation_room_rejected') => { throw new StudioStorageError(code, status); };
const conflictCodes = new Map(['presentation_shared_dealer_conflict', 'presentation_shared_layer_conflict',
  'presentation_room_binding_conflict', 'presentation_game_lane_conflict', 'presentation_legacy_package_conflict',
  'presentation_room_environment_conflict','standard_appearance_unavailable','standard_appearance_existing_games'].map(code => ['studio_' + code, code]));
export const PRESENTATION_ROOM_MUTATION = Object.freeze({ kind: 'administration', value: Object.freeze({
  rooms: Object.freeze([Object.freeze({ schemaVersion: 2 })]),
}) });

// Förhandlingen före SQL-låset för POST presentation-room (studio-admin-api.mjs) och, utan dokument och
// bolag, samma kontroll inne i transaktionen. Med gameConfig: samma som room-game-config publish.
export function presentationRoomMutationOptions(body, prepared, { documents = true } = {}) {
  const game = prepared?.game ?? 'blackjack';
  return { ...(documents ? { presentationDocuments: ['project', 'administration'], ...(body?.operatorId ? { presentationOperatorIds: [body.operatorId] } : {}) } : {}),
    presentationMutation: [game === 'roulette' ? { kind: 'administration', value: { rooms: [{ schemaVersion: 2, game: 'roulette' }] } } : PRESENTATION_ROOM_MUTATION,
      ...(prepared?.publicationPresentation ? [{ kind: 'presentation-package', value: prepared.publicationPresentation }] : []),
      ...(body?.gameConfig ? [{ kind: 'administration', value: { roomGameConfigs: [] } }, NATIVE_FILMED_PLANNING_MUTATION] : [])] };
}
function intent(body) {
  const keys = ['operatorId', 'presentationLaneId', 'name', 'idempotencyKey', 'expectedProjectRevision', 'expectedAdministrationRevision', 'expectedPackageRevision', ...(Object.hasOwn(body ?? {},'game')?['game']:[]), ...(Object.hasOwn(body ?? {},'gameConfig')?['gameConfig']:[])];
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== keys.length || keys.some(key => !Object.hasOwn(body, key))) fail(400);
  if (!['blackjack','roulette'].includes(roomGame(body))) fail();
  if (typeof body.operatorId !== 'string' || !operatorIdPattern.test(body.operatorId) || !isGameLaneId(body.presentationLaneId)
    || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 100 || body.name !== body.name.trim()
    || /[\u0000-\u001f\u007f-\u009f]/.test(body.name) || typeof body.idempotencyKey !== 'string' || !keyPattern.test(body.idempotencyKey)) fail();
  validateRevision(body.expectedProjectRevision); validateRevision(body.expectedAdministrationRevision);
  if (body.expectedPackageRevision !== null && (!Number.isSafeInteger(body.expectedPackageRevision) || body.expectedPackageRevision < 1)) fail();
  // Nytt spelbord på ett steg: spelinställningarna publiceras i samma transaktion (bara blackjack).
  if (Object.hasOwn(body, 'gameConfig')) { if (roomGame(body) !== 'blackjack') fail(); try { validateRoomGameConfig(body.gameConfig); } catch { fail(); } }
  return structuredClone(body);
}
function roomIdentity(scope, body) {
  const hash = createHash('sha256').update(canonicalStudioJson([scope.environment, scope.workspaceId, body.operatorId, body.idempotencyKey.toLowerCase()])).digest('hex');
  return `room-${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
}
function intentHash(value) {
  return createHash('sha256').update(canonicalStudioJson([value.operatorId, value.presentationLaneId, value.name, roomGame(value)])).digest('hex');
}
function sourceProject(project, id) {
  if (!project.lanes?.some(lane => lane.id === id)) fail(404, 'studio_presentation_required');
  return project;
}
// A company's inherited choices must not silently replace the standard in a
// newly created room. Existing choices remain untouched; conflicts are explicit.
function assertStandardTarget(saved,captured) {
  if(!captured.standardAppearance||!saved.pack)return;
  const lane=captured.presentation.lanes[0],frozen=readPackagePresentation(saved.pack);
  const branding=resolveRoomBranding({lane:frozen?.lanes[0]?.id,...publicPackageBranding(saved.pack.branding)},null,lane.id);
  if(['dealer','table','background'].some(key=>(branding[key]??lane.layers[key].default)!==lane.layers[key].default)
    ||branding.color||saved.pack.branding?.tableColor)fail(409,'studio_standard_appearance_unavailable');
}
function assertStandardPublication(saved,captured,presentation) {
  // Publication hashes the complete company presentation for every configured
  // room. Adding even an unrelated lane would rotate those heads. This creation
  // path must stop before any write; moving existing games is a separate action.
  if(captured.standardAppearance&&Object.keys(saved.pack?.branding?.roomGameConfigVersions??{}).length
    &&canonicalStudioJson(readPackagePresentation(saved.pack))!==canonicalStudioJson(presentation)) {
    fail(409,'studio_standard_appearance_existing_games');
  }
}
// A room's identity must not depend on a player's background preference or
// another dealer's baked scene. This only constrains new room creation.
function roomEnvironment(project, id) {
  sourceProject(project, id);
  const lane = project.lanes.find(row => row.id === id), background = lane.layers.background;
  const dealers = new Set([...lane.dealers, ...lane.layers.dealer.allowed]);
  if (background.mode === 'baked' && !background.allowed.length && background.default === null) {
    return { kind: 'baked', fixed: dealers.size === 1,
      label: dealers.size === 1 ? 'Bakgrund i dealerfilmen' : 'Bakgrunden följer vald dealer' };
  }
  const asset = project.layerAssets?.find(row => row.id === background.default && row.role === 'background');
  const fixed = background.enabled && ['image', 'video'].includes(background.mode)
    && background.allowed.length === 1 && background.allowed[0] === background.default && Boolean(asset)
    && (lane.backgroundPlayback?.rules ?? []).every(rule => rule.assetId === background.default);
  return fixed ? { kind: background.mode, fixed: true, label: asset.label }
    : { kind: 'variable', fixed: false, label: 'Välj en fast bakgrund för spelbordet' };
}
function requireRoomEnvironment(project, id) {
  if (!roomEnvironment(project, id).fixed) fail(422, 'studio_presentation_room_environment_required');
}
// frozen: the published presentation without the company's own material, so
// its approved backgrounds never read as a changed room environment.
function preservePublishedRoomEnvironment(saved, id, captured, frozen = readPackagePresentation(saved.pack)) {
  if (!saved.administration.rooms.some(room => isPresentationRoom(room) && room.operatorId === saved.operator.id
    && room.presentationLaneId === id && saved.pack?.tables.includes(room.id))) return;
  const previous = frozen?.lanes.find(lane => lane.id === id);
  const next = captured?.lanes.find(lane => lane.id === id);
  // An experience frozen before compact geometry is the same environment as its compact capture.
  const environment = lane => ({ background: lane.layers.background, playback: lane.backgroundPlayback ?? { schemaVersion: 1, rules: [] },
    experience:lane.backgroundExperience?compactBackgroundExperience(lane.backgroundExperience):null,
    ...(lane.layers.background.mode === 'baked' && !lane.layers.background.allowed.length
      ? { dealers: [...new Set([...lane.dealers, ...lane.layers.dealer.allowed])].sort() } : {}) });
  if (!previous || !next || canonicalStudioJson(environment(previous)) !== canonicalStudioJson(environment(next)))
    fail(409, 'studio_presentation_room_environment_conflict');
  if (previous.layers.background.mode === 'baked' && !previous.layers.background.allowed.length) {
    // The dealer ID is not the environment: the entire captured idle record
    // includes the film identity, hash, path, MIME, size and compositing.
    // Compare immutable captures rather than rereading provider state here.
    for (const dealerId of previous.layers.dealer.allowed) {
      const before = frozen.registeredDealers?.find(row => row.id === dealerId)?.idle;
      const after = captured.registeredDealers?.find(row => row.id === dealerId)?.idle;
      if (!before || !after || canonicalStudioJson(withoutFrozenMediaNotes(before)) !== canonicalStudioJson(withoutFrozenMediaNotes(after)))
        fail(409, 'studio_presentation_room_environment_conflict');
    }
  }
}
export function lanePlan(presentation, administration, frozen, game='blackjack') {
  const config = gameLaneConfiguration(administration), candidates = config.gameLanes.filter(lane => lane.dealer === presentation.layers.dealer.default && isPresentationRoomLaneCompatible(lane, presentation, frozen,game));
  if (candidates.length === 1) return { lane: candidates[0], administration };
  const dealer = presentation.layers.dealer.default;
  const hash = createHash('sha256').update(canonicalStudioJson([presentation.id, dealer])).digest('hex').slice(0, 24);
  const lane = { schemaVersion: 1, id: `room-lane-${hash}`, label: presentation.label,
    renderer: 'portrait-video', dealer, mediaCollection: `${dealer}-presentation` };
  const existing = config.gameLanes.find(row => row.id === lane.id);
  if (existing) {
    if (canonicalStudioJson({ ...existing, label: lane.label }) !== canonicalStudioJson(lane)) fail(409, 'studio_presentation_game_lane_conflict');
    return { lane: existing, administration };
  }
  if (config.gameLanes.length >= 32) fail();
  return { lane, administration: validateStudioGameAdministration({ ...administration,
    gameLanes: [...config.gameLanes, lane], gameLane: config.gameLane ?? lane.id }) };
}
function selectedDealerIds(lanes) {
  return new Set(lanes.flatMap(lane => [...(lane.dealers ?? []), ...lane.layers.dealer.allowed]));
}
// Only this selected saved definition changes. Other frozen lanes, assets and
// dealer idle records cannot acquire unpublished edits as a side effect.
// old: the frozen presentation, without the company's own material.
export function mergePresentation(current, selected, old = current ? readPackagePresentation(current) : null) {
  if (current && !old) fail(409, 'studio_presentation_legacy_package_conflict');
  if (!old) return selected;
  const id = selected.lanes[0].id;
  const lanes = old.lanes.some(lane => lane.id === id) ? old.lanes.map(lane => lane.id === id ? selected.lanes[0] : lane) : [...old.lanes, selected.lanes[0]];
  const assets = new Map(old.assets.map(asset => [asset.id, asset]));
  for (const asset of selected.assets) {
    if (assets.has(asset.id) && canonicalStudioJson(assets.get(asset.id)) !== canonicalStudioJson(asset)) fail(409, 'studio_presentation_shared_layer_conflict');
    assets.set(asset.id, asset);
  }
  const laneUsed = new Set(lanes.flatMap(laneMaterialIds));
  const packageAssets = used => [...assets.values()].filter(asset => used.has(asset.id));
  if (old.schemaVersion === 1 && selected.schemaVersion === 1) return validatePresentationPackage({ schemaVersion: 1, projectRevision: selected.projectRevision, lanes, assets: packageAssets(laneUsed) });
  const registry = new Map((old.registeredDealers ?? []).map(entry => [entry.id, entry]));
  const preservedIds = selectedDealerIds(old.lanes.filter(lane => lane.id !== id));
  if (old.schemaVersion === 1 && preservedIds.size) fail(409, 'studio_presentation_legacy_package_conflict');
  for (const entry of selected.registeredDealers ?? []) {
    const previous=registry.get(entry.id);
    // Adding the first explicit roulette binding cannot alter an existing
    // blackjack capture. Replacing shared published data still needs full review.
    const compared=previous&&!previous.rouletteIdle&&entry.rouletteIdle?{...entry}:{...entry};
    if(previous&&!previous.rouletteIdle&&entry.rouletteIdle)delete compared.rouletteIdle;
    // Lobbymedia is lobby artwork, not playback: a new or renewed lobby still follows every lane's publication.
    const comparedPrevious=previous?{...previous}:previous;
    delete compared.lobby; if(comparedPrevious)delete comparedPrevious.lobby;
    // A capture frozen with media notes and one without are the same dealer (withoutFrozenMediaNotes).
    if (preservedIds.has(entry.id) && previous
      && canonicalStudioJson(withoutFrozenMediaNotes(comparedPrevious)) !== canonicalStudioJson(withoutFrozenMediaNotes(compared))) fail(409, 'studio_presentation_shared_dealer_conflict');
    registry.set(entry.id, entry);
  }
  const ids = selectedDealerIds(lanes);
  if ([...ids].some(id => !registry.has(id))) fail(409, 'studio_presentation_legacy_package_conflict');
  const registeredDealers = [...registry.values()].filter(entry => ids.has(entry.id));
  // Every registered dealer's lobbymedia stays in the package with the lanes' materials.
  const base = { projectRevision: selected.projectRevision, lanes, assets: packageAssets(new Set([...laneUsed, ...registeredDealers.flatMap(entry => lobbyMediaAssetIds(entry.lobby))])) };
  let playback;
  try { playback = mergeFrozenDealerPlayback(old, selected, { registeredDealers, preservedDealerIds:[...preservedIds] }); }
  catch (error) { fail(409, error?.code === 'studio_shared_dealer_playback_conflict' ? 'studio_presentation_shared_dealer_conflict' : 'studio_presentation_room_rejected'); }
  const merged = validatePresentationPackage({ schemaVersion: playback ? 3 : 2, ...base, registeredDealers, ...(playback ? {playback} : {}) });
  // New captures freeze media without notes. A merge that changes nothing but notes keeps the published bytes
  // (no head rotates); any other merge drops every frozen note, so the whole package shrinks at once.
  const slim = withoutFrozenMediaNotes(merged);
  if (canonicalStudioJson(slim) === canonicalStudioJson(withoutFrozenMediaNotes(old))) return validatePresentationPackage(structuredClone(old));
  return validatePresentationPackage(slim);
}
function assertReplayBinding(saved, room) {
  const frozen = readPackagePresentation(saved.pack), presentation = frozen?.lanes.find(lane => lane.id === room.presentationLaneId);
  const gameLane = gameLaneConfiguration(saved.administration).gameLanes.find(lane => lane.id === room.gameLaneId);
  if (!isPresentationRoomLaneCompatible(gameLane, presentation, frozen,roomGame(room))) fail(409);
  const dealer = presentation.layers.dealer.default;
  if ([2,3].includes(frozen.schemaVersion)&&roomGame(room)!=='roulette'
    && !resolveFrozenDealerIdle(frozen.registeredDealers, { dealerId: dealer, allowedDealerIds: presentation.layers.dealer.allowed,game:roomGame(room) })) fail(409);
  return frozen;
}
function runtimeAccepts(capabilities, presentation, game = 'blackjack') {
  // The complete capability representation is validated before this feature
  // check. Later contracts retain room support without matching an old list.
  if (capabilities?.rooms !== 'operator-owned-v2' || game === 'roulette' && capabilities.rouletteRooms !== 'european-single-zero-v1'
    ||presentation?.registeredDealers?.some(row=>row.rouletteIdle)&&capabilities.rouletteIdle!=='explicit-game-idle-v1'
    ||presentation?.registeredDealers?.some(row=>row.rouletteStart)&&capabilities.rouletteStart!=='explicit-game-start-v1'
    ||presentation?.registeredDealers?.some(row=>row.filmedProfile)&&capabilities.filmedProfiles!=='frozen-studio-profile-v1') return false;
  if (presentation?.schemaVersion >= 2 && (capabilities.registeredDealerMode !== 'saved-registry-idle-v1'
    || capabilities.frozenDealerIdle !== 'operator-package-v2')) return false;
  if (presentation?.schemaVersion === 3 && capabilities.frozenDealerEvents !== 'operator-package-v3') return false;
  if (presentation && presentationPackageRequiresV29(presentation)
    && (capabilities.mediaTiming !== 'byte-bound-timeline-v1' || capabilities.extendedPresentation !== 'bounded-envelope-v2')) return false;
  if (presentation && presentationPackageRequiresV30(presentation)
    && capabilities.recordedEmbeddedAv !== 'embedded-mp4-av-v2') return false;
  return true;
}
// materials: optional sql => operator material store (Bolagets eget material).
// roomGameConfig: room-game-config-api.mjs, för `gameConfig` i POST (spelbord + spelinställningar i en transaktion).
export function createPresentationRoomApi({ repository, scope, runtimeCapabilities, videoRegistry, now = Date.now, materials = null, roomGameConfig = null } = {}) {
  scope = validateStudioScope(scope);
  if (!repository?.transaction || !repository?.withTransactionClient || !repository?.saveDocument || !repository?.readPresentationSnapshot
    || canonicalStudioJson(scope) !== canonicalStudioJson(repository.scope) || typeof runtimeCapabilities !== 'function') fail(503);
  const parameters = [scope.environment, scope.workspaceId], handlers = new Map(), preparations = new Map(), preparedValues = new WeakSet();
  const assertScope = context => { if (canonicalStudioJson(validateStudioScope(context.scope)) !== canonicalStudioJson(scope)) fail(403); };
  async function snapshot(client, operatorId, captured) {
    const operators = await createOperatorStore({ sql: client, scope, now, transaction: work => repository.withTransactionClient(work) });
    const operator = await operators.getOperatorById(operatorId);
    if (!operator || operator.status !== 'active') fail(404);
    const projectDocument = captured?.projectDocument ?? await repository.readDocument('project');
    const administrationDocument = captured?.administrationDocument ?? await repository.readDocument('administration');
    if (!projectDocument || !administrationDocument) fail(503);
    const project = normalizeProject(projectDocument.value), administration = validateStudioGameAdministration(administrationDocument.value);
    const pack = await operators.getCurrentPackage(operatorId);
    const materialRows = materials ? await readOperatorMaterialRows(materials(client), operatorId) : [];
    return { operators, operator, project, administration, pack, materialRows, projectRevision: projectDocument.revision, administrationRevision: administrationDocument.revision };
  }
  // Admin's frozen presentation with the company's merged material taken out;
  // mergePresentation and the environment check compare only Admin's own data.
  function adminFrozen(saved) {
    const frozen = saved.pack ? readPackagePresentation(saved.pack) : null;
    return frozen && saved.materialRows.length ? withoutOperatorMaterials(frozen, saved.materialRows) : frozen;
  }
  // The company's material goes back in, including the lane of the new room.
  function withCompanyMaterial(saved, presentation, room) {
    if (!materials) return { presentation };
    const merged = mergeOperatorMaterialsForPublication({ presentation, rows: saved.materialRows,
      rooms: [...publicationRooms(saved.administration, saved.operator.id, saved.pack), ...(room ? [room] : [])],
      fits: presentationFits({ branding: saved.pack?.branding ?? {}, base: presentation, allowExtended: true }) });
    return { presentation: merged.presentation, materialWarnings: merged.warnings, materialFingerprint: operatorMaterialFingerprint(saved.materialRows) };
  }
  const newRoom = body => ({ id: roomIdentity(scope, body), name: body.name, state: 'live', presentationLaneId: body.presentationLaneId, game: roomGame(body) });
  function receipt(saved, room, duplicate) {
    return { ok: true, duplicate, room: structuredClone(room), administrationRevision: saved.administrationRevision,
      packageRevision: saved.pack.revision, playUrl: roomPlayPath(room,saved.operator.slug) };
  }
  // previous: the frozen presentation, so an unchanged background experience keeps its bytes.
  // assigned: the company's stated background and table lists (partner-assignment.mjs assignedLists).
  async function capture(snapshotValue, id, game='blackjack', previous=null, assigned=null) {
    const project = normalizeProject(snapshotValue.projectDocument.value), source = sourceProject(project, id);
    if(game==='blackjack'&&project.standardAppearance?.presentationLaneId===id) {
      const standard=await repository.transaction(()=>repository.withTransactionClient(client=>readStandardAppearance({repository,client,scope,reference:project.standardAppearance,project})));
      if(!videoRegistry?.verifyCapturedMedia)fail(503,'studio_media_registry_unavailable');
      await videoRegistry.verifyCapturedMedia(standard.mediaPreconditions);
      return {presentation:standard.presentation,mediaPreconditions:standard.mediaPreconditions,standardAppearance:standard.reference,
        projectRevision:snapshotValue.projectDocument.revision,administrationRevision:snapshotValue.administrationDocument.revision};
    }
    const hasDealers = selectedDealerIds(source.lanes.filter(lane => lane.id === id)).size > 0;
    if (hasDealers && (!videoRegistry?.loadCaptured || !videoRegistry?.verifyCapturedMedia)) fail(503, 'studio_media_registry_unavailable');
    const inventory = hasDealers ? await videoRegistry.loadCaptured(snapshotValue) : null;
    const captured = captureFrozenPresentation({ snapshot: snapshotValue, selectedLaneIds: [id], inventory, previous, assigned,
      ...(game==='roulette'?{requiredRouletteIdleDealerIds:selectedRegisteredIdleDefaults(source,[id])}
        :{requiredIdleDealerIds: selectedRegisteredIdleDefaults(source, [id])}) });
    // Provider check only for clips the live package does not already carry; the lock rechecks all.
    if (captured.mediaPreconditions.length) await videoRegistry.verifyCapturedMedia(unpublishedMediaPreconditions(captured.mediaPreconditions, previous));
    return captured;
  }
  async function capabilities(presentation, game = 'blackjack') {
    return validatePresentationCapabilities(await runtimeCapabilities(presentation,game));
  }
  async function prepareUnbounded(context) {
    const body = intent(context.body); assertScope(context);
    const snapshotValue = await repository.readPresentationSnapshot();
    const existing = snapshotValue.administrationDocument.value.rooms?.find(room => room.id === roomIdentity(scope, body));
    let captured = null, publicationPresentation = null, company = {};
    if (!existing) {
      if (snapshotValue.projectDocument.revision !== body.expectedProjectRevision || snapshotValue.administrationDocument.revision !== body.expectedAdministrationRevision) fail(409);
      const saved = await repository.transaction(() => repository.withTransactionClient(async client => {
        const saved = await snapshot(client, body.operatorId, snapshotValue);
        const used = await client.query(`/* presentation-room:used-key */ SELECT package_revision FROM croupier_studio.operator_packages
          WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND tables::jsonb ? $4 LIMIT 1`, [...parameters, body.operatorId, roomIdentity(scope, body)]);
        if (used.rows.length) fail(409);
        return saved;
      }));
      if ((saved.pack?.revision ?? null) !== body.expectedPackageRevision) fail(409);
      captured = await capture(snapshotValue, body.presentationLaneId,roomGame(body),adminFrozen(saved),assignedLists(saved.pack));
      requireRoomEnvironment(captured.standardAppearance?{lanes:captured.presentation.lanes,layerAssets:captured.presentation.assets}:saved.project,body.presentationLaneId);
      assertStandardTarget(saved,captured);
      const frozen = adminFrozen(saved);
      preservePublishedRoomEnvironment(saved, body.presentationLaneId, captured.presentation, frozen);
      ({ presentation: publicationPresentation, ...company } = withCompanyMaterial(saved, mergePresentation(saved.pack, captured.presentation, frozen), newRoom(body)));
      assertStandardPublication(saved,captured,publicationPresentation);
    } else {
      if (!isPresentationRoom(existing) || intentHash(existing) !== intentHash(body) || existing.state !== 'live') fail(409);
      const saved = await repository.transaction(() => repository.withTransactionClient(client => snapshot(client, body.operatorId, snapshotValue)));
      const room = resolvePackageRoom({ administration: saved.administration, package: saved.pack, operatorId: body.operatorId, roomId: existing.id });
      if (!room) fail(409);
      publicationPresentation = assertReplayBinding(saved, room);
    }
    assertPresentationRoomMaterials(publicationPresentation,{presentationLaneId:body.presentationLaneId,game:roomGame(body)});
    const runtime=await capabilities(publicationPresentation,roomGame(body));
    if (!runtimeAccepts(runtime, publicationPresentation,roomGame(body))) fail(503, PRESENTATION_RUNTIME_UPDATE_REQUIRED);
    const freeze = value => { if (value && typeof value === 'object') { for (const child of Object.values(value)) freeze(child); Object.freeze(value); } return value; };
    const value = freeze({ body: canonicalStudioJson(body), game: roomGame(body), publicationPresentation,
      allowExtended:runtime.extendedPresentation==='bounded-envelope-v2', ...captured, ...company });
    preparedValues.add(value); return value;
  }
  // Counts against the limit that applies: 30 720 until something does not fit (presentation-runtime-readiness.mjs).
  const prepare = context => prepareWithinPackageLimit(repository, () => prepareUnbounded(context));
  preparations.set('POST /admin-app/api/admin/presentation-room', prepare);
  handlers.set('GET /admin-app/api/admin/presentation-room', context => prepareWithinPackageLimit(repository, () => readRoom(context)));
  async function readRoom(context) {
    assertScope(context);
    const url = new URL(context.request.url);
    if (!isPresentationRoomReadQuery(context.request.method, url)) fail(400);
    const snapshotValue = await repository.readPresentationSnapshot();
    const saved = await repository.transaction(() => repository.withTransactionClient(client => snapshot(client, url.searchParams.get('operatorId'), snapshotValue)));
    const id = url.searchParams.get('presentationLaneId'), game=url.searchParams.get('game')??'blackjack';
    sourceProject(saved.project, id);
    let environment = roomEnvironment(saved.project, id);
    let selected = null, merged = null, packageReason = null, conflictCode = null, runtime = null, packageSize = null;
    try {
      selected = await capture(snapshotValue, id,game,adminFrozen(saved));
      if(selected.standardAppearance)environment=roomEnvironment({lanes:selected.presentation.lanes,layerAssets:selected.presentation.assets},id);
      assertStandardTarget(saved,selected);
      const frozen = adminFrozen(saved);
      merged = withCompanyMaterial(saved, mergePresentation(saved.pack, selected.presentation, frozen),
        { id: 'room-preview', name: 'preview', state: 'live', presentationLaneId: id, game }).presentation;
      assertStandardPublication(saved,selected,merged);
      const plan = lanePlan(merged.lanes.find(lane => lane.id === id), saved.administration, merged,game);
      try { assertPublishedRoomBindings({ administration: plan.administration, operatorId: saved.operator.id, currentPackage: saved.pack, presentation: merged }); }
      catch (error) { if (error?.statusCode === 409) fail(409, 'studio_presentation_room_binding_conflict'); throw error; }
      preservePublishedRoomEnvironment(saved, id, selected.presentation, frozen);
    } catch (error) {
      if (error?.statusCode === 409) {
        packageReason = 'presentation_package_conflict';
        // Expose fixed diagnostic categories only, never raw errors or snapshot data.
        if (conflictCodes.has(error.code)) conflictCode = conflictCodes.get(error.code);
      }
      else if (error?.statusCode === 413) { packageReason = 'presentation_package_too_large'; packageSize = presentationPackageSize(error.details); }
      else if (error?.statusCode === 422) packageReason = 'presentation_lane_incompatible';
      else throw error;
    }
    try { runtime = await capabilities(merged ?? selected?.presentation,game); }
    catch (error) {
      // Runtime negotiation encodes the candidate too. An oversized draft must
      // block publication without hiding the existing frozen room on this read.
      if (error?.statusCode === 413) { packageReason ??= 'presentation_package_too_large'; packageSize ??= presentationPackageSize(error.details); }
      else if (error?.code !== PRESENTATION_RUNTIME_UPDATE_REQUIRED) throw error;
    }
    const runtimeReady = runtimeAccepts(runtime, merged ?? selected?.presentation,game);
    const reason = !environment.fixed ? 'presentation_room_environment_required'
      : packageReason ?? (!runtimeReady ? PRESENTATION_RUNTIME_UPDATE_REQUIRED : null);
    return { ok: true, operator: { id: saved.operator.id, slug: saved.operator.slug, name: saved.operator.name }, presentationLaneId: id,
      ...(selected?.standardAppearance?{standardAppearance:selected.standardAppearance}:{}),
      projectRevision: saved.projectRevision, administrationRevision: saved.administrationRevision, packageRevision: saved.pack?.revision ?? null,
      ready: reason === null, reason, conflictCode: reason === 'presentation_package_conflict' ? conflictCode : null, capabilities: runtime,
      ...(reason === 'presentation_package_too_large' && packageSize ? { details: packageSize } : {}),
      environment: conflictCode === 'presentation_shared_layer_conflict' ? null : environment,
      rooms: saved.administration.rooms.filter(room => room.state === 'live' && room.presentationLaneId === id
        && resolvePackageRoom({ administration:saved.administration, package:saved.pack, operatorId:saved.operator.id, roomId:room.id }))
        .map(room => ({ id:room.id, name:room.name, playUrl:roomPlayPath(room,saved.operator.slug) })) };
  }
  handlers.set('POST /admin-app/api/admin/presentation-room', async context => {
    const body = intent(context.body), roomId = roomIdentity(scope, body); assertScope(context);
    const prepared = context.prepared === undefined ? await prepare(context) : context.prepared;
    if (!preparedValues.has(prepared) || prepared.body !== canonicalStudioJson(body)) fail(422);
    return repository.transaction(() => repository.withTransactionClient(async client => {
      const locked = await client.query(`/* operator-store:lock-operator */ SELECT operator_id FROM croupier_studio.operators
        WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 FOR UPDATE`, [...parameters, body.operatorId]);
      if (!locked.rows.length) fail(404);
      const saved = await snapshot(client, body.operatorId);
      const existing = saved.administration.rooms.find(room => room.id === roomId);
      if (existing) {
        if (!isPresentationRoom(existing) || intentHash(existing) !== intentHash(body) || existing.state !== 'live') fail(409);
        const room = resolvePackageRoom({ administration: saved.administration, package: saved.pack, operatorId: body.operatorId, roomId });
        if (!room) fail(409);
        assertReplayBinding(saved, room);
        if (!body.gameConfig) return receipt(saved, room, true);
        // Samma nyckel med andra spelinställningar är en annan begäran, inte ett omförsök.
        if (typeof roomGameConfig?.readPublished !== 'function') fail(503, 'studio_room_game_config_unavailable');
        const published = await roomGameConfig.readPublished(client, { operator: saved.operator, pack: saved.pack, room: existing });
        if (!published || canonicalStudioJson(published.gameConfig) !== canonicalStudioJson(validateRoomGameConfig(body.gameConfig))) fail(409);
        return { ...receipt(saved, room, true), published };
      }
      const used = await client.query(`/* presentation-room:used-key */ SELECT package_revision FROM croupier_studio.operator_packages
        WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3 AND tables::jsonb ? $4 LIMIT 1`, [...parameters, body.operatorId, roomId]);
      if (used.rows.length) fail(409);
      if (saved.projectRevision !== body.expectedProjectRevision || saved.administrationRevision !== body.expectedAdministrationRevision
        || (saved.pack?.revision ?? null) !== body.expectedPackageRevision
        || saved.projectRevision !== prepared.projectRevision || saved.administrationRevision !== prepared.administrationRevision) fail(409);
      if(prepared.standardAppearance) {
        if(canonicalStudioJson(saved.project.standardAppearance??null)!==canonicalStudioJson(prepared.standardAppearance))fail(409);
        const standard=await readStandardAppearance({repository,client,scope,reference:prepared.standardAppearance,project:saved.project});
        if(canonicalStudioJson(standard.presentation)!==canonicalStudioJson(prepared.presentation))fail(409);
      }
      requireRoomEnvironment(prepared.standardAppearance?{lanes:prepared.presentation.lanes,layerAssets:prepared.presentation.assets}:saved.project,body.presentationLaneId);
      assertStandardTarget(saved,prepared);
      // Bolagets öppna utseendeutkast följer med till den nya paketversionen (operator-store.mjs, plan L3 PR 3).
      if (body.gameConfig && typeof roomGameConfig?.publishNewRoom !== 'function') fail(503, 'studio_room_game_config_unavailable');
      // The same company material as negotiated; a decision in between is a conflict.
      if (materials && operatorMaterialFingerprint(saved.materialRows) !== prepared.materialFingerprint) fail(409);
      const frozen = adminFrozen(saved);
      preservePublishedRoomEnvironment(saved, body.presentationLaneId, prepared.presentation, frozen);
      await assertCapturedPresentationMedia(repository, prepared.mediaPreconditions);
      const { presentation } = withCompanyMaterial(saved, mergePresentation(saved.pack, prepared.presentation, frozen), newRoom(body));
      assertStandardPublication(saved,prepared,presentation);
      const plan = lanePlan(prepared.presentation.lanes[0], saved.administration, presentation,roomGame(body));
      assertPublishedRoomBindings({ administration: plan.administration, operatorId: saved.operator.id, currentPackage: saved.pack, presentation });
      const room = { schemaVersion: 2, id: roomId, name: body.name, operatorId: body.operatorId,
        presentationLaneId: body.presentationLaneId, gameLaneId: plan.lane.id, state: 'live', ...(roomGame(body)==='roulette'?{game:'roulette'}:{}) };
      const administration = validateStudioGameAdministration({ ...plan.administration, rooms: [...saved.administration.rooms, room] });
      const changed = await repository.saveDocument('administration', { value: administration, expectedRevision: body.expectedAdministrationRevision, actor: context.actor.user });
      const actor = { user: context.actor.user, audit: operatorAuditContext(context.actor) };
      const candidate = { operatorId: body.operatorId, revision: (saved.pack?.revision ?? 0) + 1, lanes: presentation.lanes.map(lane => lane.id),
        games: [...new Set([...(saved.pack?.games ?? []),roomGame(body)])], tables: [...(saved.pack?.tables ?? []), room.id],
        branding: withPackagePresentation(saved.pack?.branding ?? {}, presentation,{allowExtended:prepared.allowExtended===true}) };
      candidate.rooms = packageRoomsFor(administration, candidate);
      if (!body.gameConfig) {
        const pack = await saved.operators.publishPackage({ actor: actor.user, audit: actor.audit, operatorId: body.operatorId, expectedRevision: body.expectedPackageRevision,
          lanes: candidate.lanes, games: candidate.games, tables: candidate.tables, rooms: candidate.rooms, branding: candidate.branding });
        return receipt({ ...saved, administrationRevision: changed.revision, pack }, room, false);
      }
      // Tilldelningen och spelinställningarna i samma paketversion (som room-release.mjs), på samma klient:
      // räcker materialet inte rullas spelbordet tillbaka också.
      const { pack, published } = await roomGameConfig.publishNewRoom(client, { operators: saved.operators, operator: saved.operator, room, candidate,
        expectedPackageRevision: body.expectedPackageRevision, gameConfig: body.gameConfig }, actor);
      return { ...receipt({ ...saved, administrationRevision: changed.revision, pack }, room, false), published };
    }), presentationRoomMutationOptions(body, prepared, { documents: false }));
  });
  return Object.freeze({ handlers, preparations });
}
