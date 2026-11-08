import { packageRoomAuthority } from './package-rooms.mjs';
import * as savedGameDocumentContract from '../../studio-registry/server/document-contract.mjs';

import { registeredIdlePolicy, registeredIdleInventory } from '../runtime/registered-idle-policy.mjs';
import { frozenPlaybackProject } from '../contracts/frozen-dealer-playback.mjs';
import { isPresentationRoomLaneCompatible } from './frozen-presentation-capture.mjs';
import { createOperatorStore } from '../../operators/server/operator-store.mjs';
import { validateStudioScope, studioStorageFailure, canonicalStudioJson } from '../../studio-registry/server/document-contract.mjs';
import {PRESENTATION_PACKAGE_KEY} from './presentation-package.mjs';
import { createSavedGamePolicy } from './saved-game-policy.mjs';
import { isActiveDealerId as isDealerId } from '../contracts/dealer-identity.mjs';
import {isGameLaneId} from '../contracts/game-lane-id.mjs';
import { isOperatorSlug } from '../../navigation/operator-slug.mjs';
import {isPresentationRoom} from '../contracts/presentation-room.mjs';
import { StudioStorageError } from '../../studio-registry/server/document-contract.mjs';
import { resolveFrozenDealerIdle, validateFrozenRegisteredDealers } from './frozen-dealer-idle.mjs';
import { filmedProfileFor } from '../contracts/filmed-profiles/studio-profile.mjs';
import {recordedSpeechProjection} from '../runtime/recorded-speech-selection.mjs';
import {revalidatePrivateMedia} from '../../studio-registry/server/private-media-revalidation.mjs';
import {currentPresentationMaterials,readCurrentPresentationMaterials} from './current-presentation-materials.mjs';
import {retainAvailableLaneMaterials} from '../contracts/material-availability.mjs';
import {sceneTransitionReferences} from '../runtime/scene-transitions.mjs';
import {sourceFitFitsTiming} from '../contracts/dealer-source-fit.mjs';
import {roomPresentationEffect} from './room-game-publication.mjs';

const { validateStudioGameAdministration } = createSavedGamePolicy({ documentContract: savedGameDocumentContract });

const prefix = '/api/presentation/registered-idle/';
const videoPrefix = '/api/presentation/registered-video/';
const mediaIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const fail = (code, statusCode) => { throw new StudioStorageError(code, statusCode); };
const exactContext = value => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === 4 && ['operatorSlug', 'roomId', 'packageRevision', 'dealerId'].every(key => Object.hasOwn(value, key));

function validateContext(value) {
  if (!exactContext(value) || !isOperatorSlug(value.operatorSlug) || !isGameLaneId(value.roomId)
    || !Number.isSafeInteger(value.packageRevision) || value.packageRevision < 1
    || !isDealerId(value.dealerId)) fail('studio_presentation_idle_context_invalid', 400);
  return Object.freeze({ ...value });
}
function idlePath(context) {
  return `${prefix}${context.operatorSlug}/${context.roomId}/${context.packageRevision}/${context.dealerId}`;
}
// A klippassning measured on another frame grid than the clip's frozen timing is stale: the player gets the
// clip without it (drawn in its own frame) rather than a wrong hold or cut. Admin shows the warning.
export function usableSourceFit(record) {
  const fit = record.classification?.sourceFit;
  if (!fit) return null;
  const timing = record.mediaTiming?.video;
  return timing && !sourceFitFitsTiming(fit, timing) ? null : fit;
}
function publicIdle(record, context) {
  if (!record) return null;
  const sourceFit = usableSourceFit(record);
  return { id: record.id, sha256: record.sha256, fileName: record.classification.label,
    src: idlePath(context), ...(record.classification.compositing ? { compositing: structuredClone(record.classification.compositing) } : {}),
    ...(record.classification.framing ? {framing:structuredClone(record.classification.framing)} : {}),
    ...(sourceFit ? {sourceFit:structuredClone(sourceFit)} : {}),
    ...(record.classification.silentGesture === true ? {silentGesture:true} : {}),
    ...recordedSpeechProjection(record) };
}

/**
 * Callers authenticate the player before using this read-only service.
 * readCurrentContext must return one uncached, atomic operator/package/admin
 * snapshot including current scoped materials; the game-entry cache cannot
 * authorize media here. Current records can revoke frozen bytes, never replace
 * them. Engine-owned contexts may supply their separately captured availability.
 * readCurrentContext(slug, packageRevision, {roomId, dealerId}): the room and
 * dealer let a reader serve the package that room's active config is bound to.
 */
export function createFrozenDealerPresentationContext({ readCurrentContext, readPresentation, privateMedia } = {}) {
  if (typeof readCurrentContext !== 'function' || typeof readPresentation !== 'function' || typeof privateMedia !== 'function') {
    throw new TypeError('Explicit frozen presentation readers required');
  }
  async function resolve(input) {
    const context = validateContext(input);
    const saved = await readCurrentContext(context.operatorSlug, context.packageRevision, { roomId: context.roomId, dealerId: context.dealerId });
    if (!saved) fail('studio_presentation_idle_context_unavailable', 503);
    const { operator, package: pack, administration } = saved;
    if (!operator || operator.slug !== context.operatorSlug || operator.status !== 'active') {
      fail('studio_presentation_idle_room_unavailable', 404);
    }
    if (!pack) fail('studio_presentation_idle_room_unavailable', 404);
    if (pack.operatorId !== operator.id || !Number.isSafeInteger(pack.revision) || pack.revision < 1) {
      fail('studio_presentation_idle_context_unavailable', 503);
    }
    if (pack.revision !== context.packageRevision) fail('studio_presentation_idle_package_changed', 409);
    if (!Array.isArray(administration?.gameLanes)
      || !Array.isArray(pack.tables) || !Array.isArray(pack.lanes)) fail('studio_presentation_idle_context_unavailable', 503);
    const rooms = packageRoomAuthority(pack, saved.roomAuthorityPackage).filter(room => room?.id === context.roomId);
    const room = rooms.length === 1 ? rooms[0] : null;
    // This endpoint exposes the blackjack playback contract. Roulette has its
    // own explicit idle descriptor and byte allowlist in public preview.
    if (!isPresentationRoom(room) || room.game==='roulette' || room.operatorId !== operator.id || room.state !== 'live' || !pack.tables.includes(room.id)) {
      fail('studio_presentation_idle_room_unavailable', 404);
    }
    const presentation = readPresentation(pack);
    if (![2, 3].includes(presentation?.schemaVersion)) fail('studio_presentation_idle_package_update_required', 409);
    if (!Array.isArray(presentation.lanes) || !Array.isArray(presentation.registeredDealers)) fail('studio_presentation_idle_context_unavailable', 503);
    const dealerIds = [...new Set(presentation.lanes.flatMap(lane => [...lane.dealers, ...lane.layers.dealer.allowed]))];
    validateFrozenRegisteredDealers(presentation.registeredDealers, { dealerIds });
    const lanes = presentation.lanes.filter(lane => lane.id === room.presentationLaneId);
    const lane = lanes.length === 1 ? lanes[0] : null;
    const gameLanes = administration.gameLanes.filter(item => item?.id === room.gameLaneId);
    const gameLane = gameLanes.length === 1 ? gameLanes[0] : null;
    if (!lane || !pack.lanes.includes(lane.id) || !Array.isArray(lane.layers?.dealer?.allowed)
      || !lane.layers.dealer.allowed.includes(context.dealerId) || !gameLane
      || !isPresentationRoomLaneCompatible(gameLane,lane,presentation)
      || gameLane.schemaVersion !== 1 || gameLane.renderer !== 'portrait-video'
      || presentation.schemaVersion === 2 && (gameLane.dealer !== context.dealerId || gameLane.mediaCollection !== `${context.dealerId}-presentation`)) {
      fail('studio_presentation_idle_room_unavailable', 404);
    }
    const entries = presentation.registeredDealers.filter(entry => entry.id === context.dealerId);
    if (entries.length !== 1) fail('studio_presentation_idle_room_unavailable', 404);
    let record = resolveFrozenDealerIdle(presentation.registeredDealers, {
      dealerId: context.dealerId, allowedDealerIds: lane.layers.dealer.allowed,
    });
    const project = presentation.schemaVersion === 3 ? frozenPlaybackProject(presentation.playback, {registeredDealers:presentation.registeredDealers, projectRevision:presentation.projectRevision}) : null;
    const availability=saved.materials?currentPresentationMaterials(presentation,saved.materials,context.dealerId):saved.availability;
    const allowed=row=>!availability||availability.media.some(live=>live.id===row.id);
    const capturedRecords=presentation.schemaVersion === 3 ? presentation.playback.media.filter(row => row.classification.dealerId === context.dealerId) : record ? [record] : [];
    const records=capturedRecords.filter(allowed),retiredMediaIds=capturedRecords.filter(row=>!allowed(row)).map(row=>row.id);
    if(record&&!allowed(record))record=null;
    const inventoryRecords = (presentation.schemaVersion === 3 ? presentation.playback.media : records).filter(allowed);
    const inventory = {families:[], videos:inventoryRecords.map(row => ({id:row.id, dealer:row.classification.dealerId, sha256:row.sha256, bytes:row.size,
      available:true, integrity:'verified', eventId:row.classification.eventId, playbackType:'once', fileName:row.classification.label, classification:structuredClone(row.classification),
      ...(row.classification.recordedSpeech?.schemaVersion===2?{contentType:row.contentType,
        ...(row.mediaTiming?{mediaTiming:structuredClone(row.mediaTiming)}:{})}:{})}))};
    const idlePolicy = project&&(!availability||availability.dealerAvailable) ? registeredIdlePolicy(project,context.dealerId) : null;
    const idleInventory = idlePolicy ? registeredIdleInventory(inventory,{dealerId:context.dealerId,policy:idlePolicy}) : {videos:[],families:[]};
    for (const video of idleInventory.videos) {
      const media = records.find(row => row.id === video.id);
      video.label = video.fileName; video.fileName = video.id + '.' + media.contentType.slice(6);
    }
    return { context, projectRevision: presentation.projectRevision, schemaVersion:presentation.schemaVersion, idlePolicy, idleInventory,
      configurationSource:'operator-package-v' + presentation.schemaVersion, lane:availability?retainAvailableLaneMaterials(structuredClone(lane),availability.assets):structuredClone(lane), project, inventory, records,
      ...(availability?{availability}:{}),retiredMediaIds,
      dealer: { id: context.dealerId, label: entries[0].label }, record,
      // The dealer's own landings as frozen in its package row (compact and expanded). Without them the
      // engine keeps the code profile (the code dealer dragan) or the inherited reserve (PAOW), exactly as before.
      ...(entries[0].filmedProfile&&(!availability||availability.dealerAvailable) ? { studioFilmedProfile: entries[0].filmedProfile,
        filmedProfile: filmedProfileFor(context.dealerId, { registeredDealers: entries }) } : {}) };
  }
  async function configuration(input) {
    const resolved = await resolve(input);
    return { owner: 'web', configurationSource: resolved.configurationSource,
      projectRevision: resolved.projectRevision, packageRevision: resolved.context.packageRevision,
      operator: resolved.context.operatorSlug, roomId: resolved.context.roomId, dealer: resolved.dealer,
      // Saved per-phase clip selection modes of the room's composition. The
      // published player follows these; it has no mode control of its own.
      openclaw: structuredClone(resolved.lane.openclaw),
      dealerIdle: { [resolved.dealer.id]: publicIdle(resolved.record, resolved.context) },
      // A dealer's own landings reach the player only through this locked configuration (compact, as frozen).
      ...(resolved.studioFilmedProfile ? { filmedProfile: structuredClone(resolved.studioFilmedProfile) } : {}),
      ...(resolved.schemaVersion === 3 ? {idlePolicy:resolved.idlePolicy,inventory:{families:structuredClone(resolved.idleInventory.families),videos:resolved.records.map(row => {
        const idle = resolved.idleInventory.videos.find(video => video.id === row.id);
        return {...publicVideo(resolved,row.id),available:true,...(idle ? {familyId:idle.familyId,role:idle.role,dealer:resolved.dealer.id} : {})};
      })},
      // Dealer kommer in / går ut (v46): the frozen slot standards per direction, by id and hash, or null.
      // The clips themselves are listed in inventory like every other dealer record.
      sceneTransitions:sceneTransitionReferences(resolved.project,resolved.inventory,resolved.dealer.id)} : {}) };
  }
  function publicVideo(resolved, mediaId) {
    const record = resolved.records.find(row => row.id === mediaId && row.classification.dealerId === resolved.context.dealerId);
    if (!record) return null;
    if (resolved.schemaVersion === 2) return record.id === resolved.record?.id ? publicIdle(record,resolved.context) : null;
    return {...publicIdle(record,resolved.context), src:videoPrefix + [resolved.context.operatorSlug,resolved.context.roomId,resolved.context.packageRevision,resolved.context.dealerId,record.id].join('/')};
  }
  // immutable (the shared room's room-video only): a media file of this exact package revision, named by its id.
  async function response(request, {immutable = false} = {}) {
    const url = new URL(request.url);
    const eventMedia = url.pathname.startsWith(videoPrefix);
    if (!eventMedia && !url.pathname.startsWith(prefix)) return null;
    const json = (status, code) => new Response(request.method === 'HEAD' ? null : JSON.stringify({ error: code }),
      { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } });
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405,
      headers: { Allow: 'GET, HEAD', 'Cache-Control': 'private, no-store' } });
    if (url.search || url.hash) return json(400, 'studio_presentation_idle_context_invalid');
    const parts = url.pathname.slice(eventMedia ? videoPrefix.length : prefix.length).split('/');
    if (parts.length !== (eventMedia ? 5 : 4) || eventMedia && !mediaIdPattern.test(parts[4]) || !/^[1-9][0-9]{0,15}$/.test(parts[2])) return json(400, 'studio_presentation_idle_context_invalid');
    let media;
    try {
      const resolved = await resolve({ operatorSlug: parts[0], roomId: parts[1], packageRevision: Number(parts[2]), dealerId: parts[3] });
      const record = eventMedia ? (resolved.schemaVersion === 3 ? resolved.records.find(row => row.id === parts[4]) : null) : resolved.record;
      if (!record) return json((eventMedia?resolved.retiredMediaIds.includes(parts[4]):resolved.retiredMediaIds.length>0)?410:404, 'studio_presentation_idle_media_unavailable');
      const { pathname, sha256, size, contentType } = record;
      media = await privateMedia({ provider: 'vercel-blob', pathname, sha256, size, contentType }, request);
      const latest=await resolve(resolved.context),current=eventMedia?latest.records.find(row=>row.id===record.id):latest.record;
      if(!current||canonicalStudioJson(current)!==canonicalStudioJson(record)){
        try{await media.body?.cancel();}catch{}
        return json(410,'studio_presentation_idle_media_unavailable');
      }
      return await revalidatePrivateMedia(media, request, sha256, {immutable: immutable === true && eventMedia});
    } catch (error) {
      try{await media?.body?.cancel();}catch{}
      const status = [400, 404, 409].includes(error?.statusCode) ? error.statusCode : 503;
      const code = typeof error?.code === 'string' && error.code.startsWith('studio_presentation_idle_') ? error.code : 'studio_presentation_idle_media_unavailable';
      return json(status, code);
    }
  }
  return Object.freeze({ resolve, configuration, publicVideo, response });
}

// Historical branding remains readable only while the exact N1 presentation and
// ownership lists are still published. This preserves an ongoing round through
// N2 appearance publication without resurrecting old or revoked N1 media.
export function sameFrozenPackage(current, previous) {
  if (!current || !previous || current.operatorId !== previous.operatorId
    || !Number.isSafeInteger(previous.revision) || previous.revision < 1 || previous.revision >= current.revision
    || !current.branding?.[PRESENTATION_PACKAGE_KEY] || !previous.branding?.[PRESENTATION_PACKAGE_KEY]) return false;
  return ['lanes','games','tables'].every(key => Array.isArray(current[key]) && Array.isArray(previous[key])
    && canonicalStudioJson(current[key]) === canonicalStudioJson(previous[key]))
    && canonicalStudioJson(current.branding[PRESENTATION_PACKAGE_KEY]) === canonicalStudioJson(previous.branding[PRESENTATION_PACKAGE_KEY]);
}

// J08 (room-game-publication.mjs) binds each room to its active config in the
// current package (branding.roomGameConfigVersions[roomId]), and that config to
// the package revision it was published in. A room whose effect is unchanged
// keeps that older revision. The reader follows the same chain: an older
// revision is served for one room only when it is exactly the revision the
// room's active config is bound to, and only for that room's own dealer.
const configVersionPattern = /^room-config-[a-f0-9-]{36}$/;
function activeRoomBinding(current, roomId) {
  const bindings = current?.branding?.roomGameConfigVersions;
  const version = bindings && typeof bindings === 'object' && Object.hasOwn(bindings, roomId) ? bindings[roomId] : null;
  return typeof version === 'string' && configVersionPattern.test(version) ? version : null;
}
function boundConfig(rows, { version, roomId, operatorId, packageRevision }) {
  if (rows.length !== 1 || rows[0].version !== version) return null;
  let body;
  try { body = typeof rows[0].body === 'string' ? JSON.parse(rows[0].body) : rows[0].body; } catch { return null; }
  return body?.configVersion === version && body.roomId === roomId && body.operatorId === operatorId
    && body.packageRevision === packageRevision ? body : null;
}
// The bound room's dealer as J08 resolves it (roomPresentationEffect, with
// retainedRoomGameMaterial's source room). Anything but a definite dealer is
// no substitution: the old 409 package_changed answer.
function boundRoomDealer(current, bound, config) {
  try {
    const room = bound.rooms?.find(row => row?.id === config.roomId)
      ?? (bound.rooms == null ? current.rooms?.find(row => row?.id === config.roomId) : null);
    if (!room || room.presentationLaneId !== config.presentationLaneId) return null;
    const { dealerId } = roomPresentationEffect(bound, room);
    return typeof dealerId === 'string' ? dealerId : null;
  } catch { return null; }
}

// All database authority comes from one uncached repeatable-read snapshot.
// No provider/media operation runs while this reader owns its SQL client.
export function createFrozenDealerContextReader({ pool, scope } = {}) {
  scope = validateStudioScope(scope);
  if (typeof pool?.connect !== 'function') throw new TypeError('Scoped SQL pool required');
  // Packages and configs are immutable: one bound room's dealer is decoded once.
  const boundDealers = new Map();
  const dealerFor = (current, bound, config) => {
    const key = [current.operatorId, bound.revision, current.revision, config.roomId, config.configVersion].join('|');
    if (!boundDealers.has(key)) {
      boundDealers.set(key, boundRoomDealer(current, bound, config));
      while (boundDealers.size > 128) boundDealers.delete(boundDealers.keys().next().value);
    }
    return boundDealers.get(key);
  };
  const readCurrent = async (slug, packageRevision = null, { roomId = null, dealerId = null } = {}) => {
    if (!isOperatorSlug(slug)) return { operator: null, package: null };
    let client, active = false;
    try {
      client = await pool.connect();
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'); active = true;
      await client.query("SET LOCAL statement_timeout = '5000ms'; SET LOCAL lock_timeout = '3000ms'; SET LOCAL idle_in_transaction_session_timeout = '10000ms'");
      const sql = { query(text, values) {
        if (!active || !Array.isArray(values) || values[0] !== scope.environment || values[1] !== scope.workspaceId) throw new StudioStorageError('studio_scope_mismatch', 409);
        return client.query(text, [...values]);
      } };
      const store = await createOperatorStore({ sql, scope });
      const operator = await store.getOperatorBySlug(slug);
      let result = { operator: null, package: null }, bound = null, config = null;
      if (operator?.status === 'active') {
        let pack = await store.getCurrentPackage(operator.id);
        const roomAuthorityPackage = pack;
        if (Number.isSafeInteger(packageRevision) && packageRevision > 0 && pack && packageRevision < pack.revision) {
          // A historical package today's decoder refuses is not an outage: the old revision is
          // refused as package_changed (409), exactly as an unrelated presentation is.
          let previous = null;
          try { previous = await store.getPackage(operator.id, packageRevision); }
          catch (error) { if (error?.code !== 'studio_corrupt_operator') throw error; }
          if (sameFrozenPackage(pack, previous)) pack = previous;
          else if (previous && isGameLaneId(roomId) && isDealerId(dealerId)) {
            const version = activeRoomBinding(pack, roomId);
            // Same unscoped $1/$2 typing as the other shared_table_configs reads (operator-store.mjs).
            const rows = version ? (await sql.query(`/* frozen-dealer:room-config */ SELECT h.version,c.body
              FROM croupier_game.shared_table_config_heads h LEFT JOIN croupier_game.shared_table_configs c
              ON c.room_id=h.room_id AND c.version=h.version
              WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND h.room_id=$3`, [scope.environment, scope.workspaceId, roomId])).rows : [];
            config = version ? boundConfig(rows, { version, roomId, operatorId: operator.id, packageRevision }) : null;
            if (config && previous.branding?.roomGameConfigVersions?.[roomId] === version) bound = previous;
          }
        }
        const saved = await sql.query(`/* frozen-dealer:administration */ SELECT value FROM croupier_studio.documents WHERE environment_id=$1 AND workspace_id=$2 AND kind=$3`, [scope.environment, scope.workspaceId, 'administration']);
        if (saved.rows.length !== 1) throw new StudioStorageError('studio_document_missing', 503);
        result = { operator, package: pack, roomAuthorityPackage, administration: validateStudioGameAdministration(saved.rows[0].value),materials:await readCurrentPresentationMaterials(sql,scope) };
      }
      const committed = await client.query('COMMIT'); active = false;
      if (committed?.command === 'ROLLBACK') throw new StudioStorageError('studio_transaction_rolled_back', 503);
      // Decoding the bound package is pure work, done after the SQL client is free.
      if (bound && dealerFor(result.package, bound, config) === dealerId) result = { ...result, package: bound };
      return result;
    } catch (error) {
      if (active) try { await client.query('ROLLBACK'); } catch {}
      throw studioStorageFailure(error);
    } finally { active = false; try { client?.release(); } catch {} }
  };
  // The wallet owns this client and its transaction. Do not BEGIN, COMMIT,
  // release, or borrow another pool connection while it holds the player lock.
  readCurrent.inTransaction = async (client, slug) => {
    if (!isOperatorSlug(slug)) return { operator: null, package: null };
    if (typeof client?.query !== 'function') throw new TypeError('Transaction client required');
    try {
      const store = await createOperatorStore({ sql: client, scope });
      const result = await store.getCurrentPresentationContext(slug);
      if (result.operator?.status !== 'active') return { operator: null, package: null };
      if (result.administration == null) throw new StudioStorageError('studio_document_missing', 503);
      return { ...result, administration: validateStudioGameAdministration(result.administration) };
    } catch (error) { throw studioStorageFailure(error); }
  };
  return Object.freeze(readCurrent);
}
