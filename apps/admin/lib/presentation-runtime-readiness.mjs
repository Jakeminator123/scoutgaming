import { AsyncLocalStorage } from 'node:async_hooks';
import {layerMeasurementAuthority as verifiedLayerMeasurement} from '../../../packages/studio-registry/server/layer-measurement-authority.mjs';
import { canonicalStudioJson, StudioStorageError } from '../../../packages/studio-registry/server/document-contract.mjs';
import { PRESENTATION_CAPABILITY_VERSION_HEADER, validatePresentationCapabilities } from '../../../packages/presentation/capability-contract.mjs';
import { BASE_DEALER_IDS } from '../../../packages/presentation/contracts/dealer-identity.mjs';
import {extendedDealerMediaFeatures} from '../../../packages/presentation/contracts/dealer-media-features.mjs';
import {maxVariantsForEvent} from '../../../packages/presentation/contracts/studio-model.mjs';
import {encodePresentationPackage,presentationPackageMeasure,runWithPresentationPackageLimits,LARGE_WRITE_LIMITS,LEGACY_WRITE_LIMITS,LEGACY_OUTPUT_LIMITS,WIDE_OUTPUT_LIMITS} from '../../../packages/presentation/server/presentation-package.mjs';
import {EXTENDED_PRESENTATION_DATA_LIMIT,EXTENDED_PRESENTATION_FORMAT} from '../../../packages/presentation/server/presentation-storage.mjs';
import {PRESENTATION_PACKAGE_LIMIT,PRESENTATION_PACKAGE_TOO_LARGE} from '../../../packages/presentation/contracts/presentation-package-size.mjs';
import {normalizeMediaTiming} from '../../../packages/presentation/contracts/media-timing.mjs';
import {withNativeFilmedPlanningReadiness} from '../../../packages/presentation/server/native-filmed-readiness-context.mjs';
import {playbackUsesJitter} from '../../../packages/presentation/contracts/background-playback-policy.mjs';
import {isChatClipPath} from '../../../packages/presentation/contracts/chat-clip-conditions.mjs';
import {isSceneTransitionEvent} from '../../../packages/presentation/contracts/scene-transitions.mjs';

export const PRESENTATION_RUNTIME_UPDATE_REQUIRED = 'studio_presentation_runtime_update_required';
export const PRESENTATION_RUNTIME_UPDATE_MESSAGE = 'Spelservern beh\u00f6ver uppdateras innan presentationen kan sparas. Ditt utkast \u00e4r kvar.';
const baseDealers = new Set(BASE_DEALER_IDS);
const CAPABILITY_PATH = '/api/presentation/capabilities';
// Bounds the capability read; v45 crossed 2048 bytes, the exact v45 to v51 representations are well below this limit.
const JSON_LIMIT = 4096;
const fail = () => { throw new StudioStorageError(PRESENTATION_RUNTIME_UPDATE_REQUIRED, 503); };
// 413 with the limit that applies to this publication (presentation-package-size.mjs).
const tooLarge = (size, limit, measure = 'compressed') => {
  throw Object.assign(new StudioStorageError(PRESENTATION_PACKAGE_TOO_LARGE, 413), { details: { size, limit, measure } });
};
// The unpacked package against output limits {outputLimit, nodeLimit}: 413 naming the one exceeded.
function fitsOutput(features, limits) {
  if (features.packageOutputSize > limits.outputLimit) tooLarge(features.packageOutputSize, limits.outputLimit, 'uncompressed');
  if (features.packageNodeSize > limits.nodeLimit) tooLarge(features.packageNodeSize, limits.nodeLimit, 'nodes');
}
// v51's output limits, never above what this writer writes.
const engineOutputLimits = capabilities => ({outputLimit:Math.min(capabilities.packageOutputLimit,WIDE_OUTPUT_LIMITS.outputLimit),
  nodeLimit:Math.min(capabilities.packageNodeLimit,WIDE_OUTPUT_LIMITS.nodeLimit)});
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const extraDealer = value => typeof value === 'string' && !baseDealers.has(value);
function packageRecords(value) {
  return [...(value?.registeredDealers??[]).flatMap(row=>[row?.idle,row?.rouletteIdle?.base,...(row?.rouletteIdle?.variants??[]),row?.rouletteStart?.clip]),...(value?.playback?.media??[])];
}
const hasMediaTiming=records=>records.some(row=>object(row)&&Object.hasOwn(row,'mediaTiming'));
// The real envelope up to the reader bound (122 880 characters). Over 30 720 it needs an engine
// that advertises packageLimit (v50). An envelope over the reader bound keeps its size, so the
// 413 from ready() names the limit that actually applies, never only the reader bound.
// The unpacked JSON up to what v51 reads (1 048 576 bytes, 100 000 values): over 262 144 bytes or
// 20 000 values it needs an engine that advertises v51 (packageOutput); past v51's bounds it is 413 here.
const READER_BOUNDS = Object.freeze({allowExtended:true,limit:PRESENTATION_PACKAGE_LIMIT,...WIDE_OUTPUT_LIMITS});
function packageFeatures(value) {
  let envelope = null, packageSize = null;
  const measured = presentationPackageMeasure(value);
  try { envelope = encodePresentationPackage(value,READER_BOUNDS); }
  catch (error) {
    if (error?.code !== PRESENTATION_PACKAGE_TOO_LARGE || error.details?.measure !== 'compressed') throw error;
    packageSize = error.details.size;
  }
  if (envelope?.format === EXTENDED_PRESENTATION_FORMAT && envelope.data.length > EXTENDED_PRESENTATION_DATA_LIMIT) packageSize = envelope.data.length;
  const records=packageRecords(value);
  const packageOutput=measured.bytes>LEGACY_OUTPUT_LIMITS.outputLimit||measured.nodes>LEGACY_OUTPUT_LIMITS.nodeLimit;
  return {envelope,records,mediaTiming:hasMediaTiming(records),packageLimit:packageSize!==null,packageSize,
    packageOutput,packageOutputSize:measured.bytes,packageNodeSize:measured.nodes,
    extendedPresentation:envelope===null||envelope.format===EXTENDED_PRESENTATION_FORMAT};
}
export function presentationPackageRequiresV29(value) {
  // Select the required version; validation still runs on the complete candidate
  // at preflight. Measured banks need no extra compression pass just to select v29.
  return hasMediaTiming(packageRecords(value))
    || encodePresentationPackage(value,READER_BOUNDS).format===EXTENDED_PRESENTATION_FORMAT;
}
export function presentationPackageRequiresV30(value) {
  // Version selection only; preflight validates the complete frozen candidate.
  return packageRecords(value).some(row=>extendedDealerMediaFeatures(row?.classification).recordedEmbeddedAv);
}
// Any shared binding may preserve an unchanged room's older source package.
// Require v39 readers; packages without shared configurations remain legacy.
export const NATIVE_FILMED_PLANNING_MUTATION = Object.freeze({kind:'native-film-planning',value:Object.freeze({})});
export const DEALER_RETIREMENT_MUTATION = Object.freeze({kind:'dealer-retirement',value:Object.freeze({})});
export const PRESENTATION_RETIREMENT_MUTATION = Object.freeze({kind:'presentation-retirement',value:Object.freeze({})});
export const ROOM_SCOPED_PUBLICATION_MUTATION = Object.freeze({kind:'room-scoped-publication',value:Object.freeze({})});
export function nativeFilmedPlanningMutations(pack) {
  const bindings=pack?.branding?.roomGameConfigVersions;
  return bindings&&typeof bindings==='object'&&Object.keys(bindings).length
    ? [NATIVE_FILMED_PLANNING_MUTATION,ROOM_SCOPED_PUBLICATION_MUTATION] : [];
}
function timingIdentity(value) {
  try { return canonicalStudioJson(normalizeMediaTiming(value)); } catch { return null; }
}
function documentFeatures(kind, value) {
  // A publication descriptor is the complete candidate, never a feature hint.
  // Use the actual encoder so malformed or oversized candidates fail closed.
  // Lifecycle can retain or re-encode any current frozen package. Its explicit
  // descriptor negotiates both codecs and the current table layout before SQL;
  // stored project trash fields alone do not imply that operation.
  const nativeFilmedPlanning=kind==='native-film-planning';
  const presentationRetirement=kind==='presentation-retirement';
  const sceneRetirement=kind==='scene-retirement';
  const dealerRetirement=['dealer-retirement','room-scoped-publication'].includes(kind);
  const lifecycleOperation = ['dealer-retirement','scene-retirement','material-trash','resource-lifecycle','dealer-archive'].includes(kind);
  const packed=kind==='presentation-package'?packageFeatures(value):null;
  const presentationCompression=lifecycleOperation||packed?.envelope?.encoding==='br-base64url'||packed?.packageLimit===true;
  const mediaTiming=packed?.mediaTiming===true,extendedPresentation=packed?.extendedPresentation===true;
  // v50: an envelope over 30 720 characters (the engine's advertised packageLimit).
  const packageLimit=packed?.packageLimit===true,packageSize=packed?.packageSize??null;
  // v51: unpacked JSON over 262 144 bytes or 20 000 values (the engine's packageOutputLimit and packageNodeLimit).
  const packageOutput=packed?.packageOutput===true,packageOutputSize=packed?.packageOutputSize??null,packageNodeSize=packed?.packageNodeSize??null;
  const media=(packed?.records??[]).map(row=>extendedDealerMediaFeatures(row?.classification));
  const mediaAlpha=media.some(row=>row.mediaAlpha),rouletteMedia=media.some(row=>row.rouletteMedia),recordedSpeech=media.some(row=>row.recordedSpeech);
  const recordedEmbeddedAv=media.some(row=>row.recordedEmbeddedAv);
  const clipPoses=media.some(row=>row.clipPoses);
  const dealerSourceFit=media.some(row=>row.dealerSourceFit);
  const silentGesture=media.some(row=>row.silentGesture);
  const rouletteIdle=['project','presentation-package'].includes(kind)
    && [...(value?.dealers??[]),...(value?.registeredDealers??[]),...(value?.dealerTrash??[]).map(row=>row?.dealer)]
      .some(row=>object(row)&&Object.hasOwn(row,'rouletteIdle'));
  const rouletteStart=['project','presentation-package'].includes(kind)
    && [...(value?.dealers??[]),...(value?.registeredDealers??[]),...(value?.dealerTrash??[]).map(row=>row?.dealer)]
      .some(row=>object(row)&&Object.hasOwn(row,'rouletteStart'));
  // v34: a dealer's own frozen filmed profile, active, archived or in a package row.
  const filmedProfiles=['project','presentation-package','dealer-archive'].includes(kind)
    && [...(value?.dealers??[]),...(value?.registeredDealers??[]),...(value?.dealerTrash??[]).map(row=>row?.dealer)]
      .some(row=>object(row)&&Object.hasOwn(row,'filmedProfile'));
  const filmedTakeSources=filmedProfiles
    && [...(value?.dealers??[]),...(value?.registeredDealers??[]),...(value?.dealerTrash??[]).map(row=>row?.dealer)]
      .some(row=>Object.values(row?.filmedProfile?.takes??{}).some(take=>object(take)&&Object.hasOwn(take,'sourceTakeKey')));
  const tableGame=['project','presentation-package'].includes(kind)
    && [...(value?.layerAssets??[]),...(value?.assets??[]),...(value?.layerAssetTrash??[]).map(row=>row?.asset)]
      .some(asset=>object(asset)&&Object.hasOwn(asset,'game'));
  const dealers = kind === 'project' && Array.isArray(value?.dealers)
    ? value.dealers.map(row => row?.id).filter(extraDealer)
    : kind === 'administration' && Array.isArray(value?.gameLanes)
      ? value.gameLanes.filter(row => row?.dealer === 'nora' || row?.renderer === 'portrait-video').map(row => row?.dealer).filter(extraDealer)
      : kind === 'presentation-package' && Array.isArray(value?.registeredDealers)
        ? value.registeredDealers.map(row => row?.id).filter(extraDealer) : [];
  const composition = Boolean(kind === 'project' && Array.isArray(value?.lanes)
    && value.lanes.some(lane => object(lane) && Object.hasOwn(lane, 'composition')));
  const cascade = kind === 'dealer-archive' || kind === 'project' && value?.dealerTrash?.some?.(entry=>entry?.schemaVersion===2);
  const materialTrash = kind === 'material-trash' || kind === 'project' && Object.hasOwn(value ?? {}, 'layerAssetTrash');
  const standardAppearance=kind==='project'&&Object.hasOwn(value??{},'standardAppearance');
  const layerAssetDeletion=kind==='project'&&Object.hasOwn(value??{},'layerAssetDeletions');
  const resourceLifecycle = materialTrash || cascade || kind === 'resource-lifecycle';
  const rooms = resourceLifecycle || Boolean(kind === 'administration' && value?.rooms?.some?.(room => room?.schemaVersion === 2));
  const roulette = Boolean(kind === 'administration' && value?.rooms?.some?.(room => room?.game === 'roulette'));
  const frozen = kind === 'presentation-package' && [2, 3].includes(value?.schemaVersion);
  const frozenEvents = kind === 'presentation-package' && value?.schemaVersion === 3;
  const lifecycle = cascade || kind === 'project' && Object.hasOwn(value ?? {}, 'dealerTrash');
  // Even an empty field is rejected by the older strict project validator.
  const dealerSets = kind === 'project' && Object.hasOwn(value ?? {}, 'dealerSets');
  // Same rule for J08 room drafts: older strict readers reject the whole administration document.
  const roomGameConfigs = kind === 'administration' && Object.hasOwn(value ?? {}, 'roomGameConfigs');
  // Older strict readers reject both the optional rotation field and rotation use.
  const idlePolicies = ['project','dealer-archive'].includes(kind)
    ? [value?.idlePolicy,...(value?.dealerIdlePolicies??[]).map(row=>row?.policy),
      ...(value?.dealerTrash??[]).flatMap(row=>[row?.idlePolicy,row?.globalIdlePolicy])]
    : kind === 'presentation-package' ? (value?.playback?.dealerIdlePolicies??[]).map(row=>row?.policy) : [];
  const idleRotation = idlePolicies.some(policy=>object(policy)&&(Object.hasOwn(policy,'rotation')
    ||Array.isArray(policy.variants)&&policy.variants.some(row=>row?.use==='rotation')));
  // v32: a rotation clip that OpenClaw or a game rule may also propose. Older
  // rotation readers accept only use 'rotation' inside a sequence.
  const idleRotationOffers = idlePolicies.some(policy=>object(policy)&&Object.hasOwn(policy,'rotation')
    &&Array.isArray(policy.variants)&&policy.variants.some(row=>row?.use!=='rotation'));
  const dealerCategoryTrash=['project','dealer-archive'].includes(kind)&&Boolean(value?.dealerTrash?.some?.(entry=>Object.hasOwn(entry,'dealerSets')));
  const generic = dealers.some(id => id !== 'nora');
  const backgroundPlayback = ['project', 'presentation-package'].includes(kind)
    && [...(Array.isArray(value?.lanes) ? value.lanes : []), ...(Array.isArray(value?.dealerTrash) ? value.dealerTrash : [])
      .flatMap(entry => Array.isArray(entry?.compositions) ? entry.compositions : [])]
      .some(lane => object(lane) && Object.hasOwn(lane, 'backgroundPlayback'));
  const compositionLanes=['project','presentation-package','dealer-archive'].includes(kind)
    ?[...(value?.lanes??[]),...(value?.dealerTrash??[]).flatMap(entry=>entry.compositions??[])]:[];
  const backgroundExperience=compositionLanes.some(lane=>object(lane)&&Object.hasOwn(lane,'backgroundExperience'))
    ||['project','presentation-package'].includes(kind)&&[...(value?.layerAssets??[]),...(value?.assets??[]),
      ...(value?.layerAssetTrash??[]).map(row=>row.asset),...(value?.layerAssetDeletions??[]).map(row=>row.asset)]
      .some(asset=>asset?.role==='background-audio'||object(asset)&&Object.hasOwn(asset,'video'));
  // v24: a table playback policy or a jittered timer is rejected by older strict readers.
  const layerPlayback=compositionLanes.some(lane=>object(lane)&&(Object.hasOwn(lane,'tablePlayback')
    ||playbackUsesJitter(lane.backgroundPlayback)||playbackUsesJitter(lane.tablePlayback)));
  const blackjackTableGeometry=compositionLanes.some(lane=>object(lane?.composition)&&Object.hasOwn(lane.composition,'blackjackTables'));
  // v33: a lane's miljöbild or an `illustration` material, in active, archived or frozen data.
  const laneIllustration=compositionLanes.some(lane=>object(lane)&&Object.hasOwn(lane,'illustration'))
    ||(['project','presentation-package'].includes(kind)&&[...(value?.layerAssets??[]),...(value?.assets??[]),...(value?.layerAssetTrash??[]).map(row=>row?.asset)]
      .some(asset=>object(asset)&&asset.role==='illustration'));
  // Presence matters even if validation later rejects the value: older readers
  // do not accept this optional field in either active or archived geometry.
  const blackjackBetMode=lifecycleOperation||compositionLanes.some(lane=>Array.isArray(lane?.composition?.blackjackTables)
    &&lane.composition.blackjackTables.some(table=>['mobile','desktop'].some(layout=>object(table?.[layout])&&Object.hasOwn(table[layout],'betMode'))));
  const blackjackAnchors=compositionLanes.some(lane=>Array.isArray(lane?.composition?.blackjackTables)
    &&lane.composition.blackjackTables.some(table=>['mobile','desktop'].some(layout=>object(table?.[layout])&&Object.hasOwn(table[layout],'anchors'))));
  // v25: dealer-following autoScale, in active, archived or frozen geometry.
  const blackjackAutoScale=compositionLanes.some(lane=>Array.isArray(lane?.composition?.blackjackTables)
    &&lane.composition.blackjackTables.some(table=>['mobile','desktop'].some(layout=>object(table?.[layout])&&Object.hasOwn(table[layout],'autoScale'))));
  // v26: saved card display, including archived and frozen layouts.
  const blackjackCardView=compositionLanes.some(lane=>Array.isArray(lane?.composition?.blackjackTables)
    &&lane.composition.blackjackTables.some(table=>['mobile','desktop'].some(layout=>object(table?.[layout])&&Object.hasOwn(table[layout],'cardView'))));
  // v27 adds per-format controls and card fan spacing to strict compositions.
  const blackjackGameUi=compositionLanes.some(lane=>['mobile','desktop'].some(layout=>
    Object.hasOwn(lane?.composition?.[layout]??{},'gameUi')
    ||lane?.composition?.blackjackTables?.some(table=>Object.hasOwn(table?.[layout]??{},'fanSpread'))));
  // v48: a composition's dealerSplit (contact row) in active, archived or frozen environments.
  const dealerSplit=compositionLanes.some(lane=>object(lane?.composition)&&Object.hasOwn(lane.composition,'dealerSplit'));
  // v53: a table row's spread in active, archived or frozen environments.
  const seatSpread=compositionLanes.some(lane=>lane?.composition?.blackjackTables?.some?.(table=>['mobile','desktop'].some(layout=>object(table?.[layout]?.autoScale?.adjust)&&Object.hasOwn(table[layout].autoScale.adjust,'spread'))));
  // v55 (Bordsstandarden): a table row with seven phone seats or a contour, or a `bricka` detail, in active, archived or frozen environments.
  const tableStandard=compositionLanes.some(lane=>lane?.composition?.blackjackTables?.some?.(table=>Object.hasOwn(table??{},'contour')
    ||Array.isArray(table?.mobile?.seats)&&table.mobile.seats.length===7)||lane?.composition?.details?.some?.(row=>row?.kind==='bricka'));
  // v52: a composition's details and the material role `detail` in active, archived or frozen environments.
  const sceneDetails=compositionLanes.some(lane=>object(lane?.composition)&&Object.hasOwn(lane.composition,'details'))
    ||[...(value?.layerAssets??[]),...(value?.assets??[])].some(asset=>asset?.role==='detail');
  // v49: Panorering (a background profile's experience.pan) in active, archived or frozen environments.
  const backgroundPan=compositionLanes.some(lane=>object(lane?.backgroundExperience?.profile?.experience)
    &&Object.hasOwn(lane.backgroundExperience.profile.experience,'pan'));
  // v57: a detail behind the dealer (composition.details[].behind) in active, archived or frozen environments.
  const sceneDetailBehind=compositionLanes.some(lane=>lane?.composition?.details?.some?.(row=>object(row)&&Object.hasOwn(row,'behind')));
  // v58: a dealer's talbank (dealers[].movingSpeech, serverägd) on an active or archived dealer.
  const movingSpeech=['project','dealer-archive'].includes(kind)&&[...(value?.dealers??[]),value?.dealer,...(value?.dealerTrash??[]).map(entry=>entry?.dealer)].some(dealer=>object(dealer)&&Object.hasOwn(dealer,'movingSpeech'));
  // v59: a dealer's GPU endpoint (dealers[].movingEndpoint, serverägd) on an active or archived dealer.
  const movingEndpoint=['project','dealer-archive'].includes(kind)&&[...(value?.dealers??[]),value?.dealer,...(value?.dealerTrash??[]).map(entry=>entry?.dealer)].some(dealer=>object(dealer)&&Object.hasOwn(dealer,'movingEndpoint'));
  // v56: a pan's depth (the table plane's share of the background's move) in active, archived or frozen environments.
  const sceneDepth=compositionLanes.some(lane=>object(lane?.backgroundExperience?.profile?.experience?.pan)
    &&Object.hasOwn(lane.backgroundExperience.profile.experience.pan,'depth'));
  // The previous deployed validator accepts at most five variants on every row.
  const lines=['project','presentation-package','dealer-archive'].includes(kind)
    ?[...(kind==='presentation-package'?value?.playback?.lines??[]:value?.lines??[]),...(value?.dealerTrash??[]).flatMap(entry=>entry.lines??[])]:[];
  // Typed phrase facts must be understood before even an unused trigger is
  // persisted. The deployed reader must also accept archived and frozen copies.
  const triggers=['project','presentation-package','dealer-archive'].includes(kind)
    ?[...(kind==='presentation-package'?value?.playback?.triggers??[]:value?.triggers??[]),...(value?.dealerTrash??[]).flatMap(entry=>entry.triggers??[])]:[];
  const chatClipConditions=triggers.some(trigger=>isChatClipPath(trigger?.path));
  const filmedVariantPlanning=lines.some(line=>line?.variants?.some(variant=>object(variant)&&Object.hasOwn(variant,'filmedProfile')))
    ||nativeFilmedPlanning&&value?.film?.schemaVersion===3;
  const filmedDealVariants=lines.some(line=>line?.eventId?.startsWith('deal.')&&maxVariantsForEvent(line.eventId)>5&&Array.isArray(line?.variants)&&line.variants.length>5);
  // Detect actual saved slot data, including archived rows and frozen packages.
  // Unrelated lifecycle operations retain their existing capability requirement.
  const speechSlots=lines.some(line=>Array.isArray(line?.variants)
    &&(line.eventId==='speak.other'&&line.variants.length>5||line.variants.some(variant=>typeof variant?.id==='string'&&variant.id.includes('.slot-'))));
  // v54: a transition.scene record with the dealer's green key (a dealer-plane clip), active or frozen.
  const sceneTransitionDealerPlane=media.some(row=>row.sceneTransitionDealerPlane);
  // v46: the transition.scene slot (Dealer kommer in / går ut) as a saved event, a line (active, archived or
  // frozen) or a media classification. Older strict readers reject each of them, even with no clip bound.
  const sceneTransitions=media.some(row=>row.sceneTransition)||lines.some(line=>isSceneTransitionEvent(line?.eventId))
    ||['project','dealer-archive'].includes(kind)&&(value?.events??[]).some(event=>isSceneTransitionEvent(event?.id));
  // v47: lobbymedia as a dealer binding (active, archived or frozen) or a `portrait` material (library, archive,
  // deletion tuples or frozen package). Older strict readers reject the field and the role.
  const lobbyMedia=['project','dealer-archive'].includes(kind)&&[...(value?.dealers??[]),value?.dealer,...(value?.dealerTrash??[]).map(entry=>entry?.dealer)].some(dealer=>object(dealer)&&Object.hasOwn(dealer,'lobby'))
    ||kind==='presentation-package'&&(value?.registeredDealers??[]).some(entry=>object(entry)&&Object.hasOwn(entry,'lobby'))
    ||['project','presentation-package'].includes(kind)&&[...(value?.layerAssets??[]),...(value?.assets??[]),...(value?.layerAssetTrash??[]).map(row=>row?.asset),...(value?.layerAssetDeletions??[]).map(row=>row?.asset)]
      .some(asset=>object(asset)&&asset.role==='portrait');
  return { presentationRetirement,packageOutput,packageOutputSize,packageNodeSize,required: movingEndpoint || movingSpeech || sceneDetailBehind || sceneDepth || tableStandard || sceneTransitionDealerPlane || seatSpread || sceneDetails || packageOutput || packageLimit || backgroundPan || dealerSplit || lobbyMedia || sceneTransitions || silentGesture || dealerSourceFit || chatClipConditions || filmedVariantPlanning || presentationRetirement || backgroundExperience || dealerRetirement || sceneRetirement || standardAppearance || layerAssetDeletion || laneIllustration || nativeFilmedPlanning || dealers.length > 0 || composition || rooms || frozen || lifecycle || resourceLifecycle || backgroundPlayback || dealerSets || materialTrash || mediaAlpha || rouletteMedia || tableGame || dealerCategoryTrash || rouletteIdle || rouletteStart || blackjackTableGeometry || blackjackBetMode || recordedSpeech || recordedEmbeddedAv || filmedDealVariants || presentationCompression || speechSlots || blackjackAnchors || clipPoses || roomGameConfigs || layerPlayback || blackjackAutoScale || blackjackCardView || blackjackGameUi || idleRotation || idleRotationOffers || mediaTiming || extendedPresentation || filmedProfiles,
    packageLimit,packageSize,movingEndpoint,movingSpeech,sceneDetailBehind,sceneDepth,tableStandard,sceneTransitionDealerPlane,seatSpread,sceneDetails,backgroundPan,dealerSplit,lobbyMedia,sceneTransitions,silentGesture,dealerSourceFit,chatClipConditions,filmedVariantPlanning,backgroundExperience,dealerRetirement,sceneRetirement,standardAppearance,layerAssetDeletion,filmedTakeSources, filmedProfiles, laneIllustration, nativeFilmedPlanning, dealers, composition, rooms, generic, frozen, frozenEvents, lifecycle, resourceLifecycle, cascade, backgroundPlayback, roulette, dealerSets, materialTrash,mediaAlpha,rouletteMedia,tableGame,dealerCategoryTrash,rouletteIdle,rouletteStart,blackjackTableGeometry,blackjackBetMode,recordedSpeech,recordedEmbeddedAv,filmedDealVariants,presentationCompression,speechSlots,blackjackAnchors,clipPoses,roomGameConfigs,layerPlayback,blackjackAutoScale,blackjackCardView,blackjackGameUi,idleRotation,idleRotationOffers,mediaTiming,extendedPresentation };
}
function mediaFeatures(metadata, hasTiming=false, timing) {
  const {mediaAlpha,rouletteMedia,recordedSpeech,recordedEmbeddedAv,clipPoses,dealerSourceFit,silentGesture,sceneTransition,sceneTransitionDealerPlane}=extendedDealerMediaFeatures(metadata);
  const dealers = extraDealer(metadata?.dealerId) ? [metadata.dealerId] : [];
  const composition = Boolean(object(metadata) && Object.hasOwn(metadata, 'compositing'));
  return { required: dealers.length > 0 || composition || mediaAlpha || rouletteMedia || recordedSpeech || recordedEmbeddedAv || clipPoses || dealerSourceFit || silentGesture || sceneTransition || hasTiming, dealers, composition, generic: dealers.some(id => id !== 'nora'), frozen: false,mediaAlpha,rouletteMedia,recordedSpeech,recordedEmbeddedAv,clipPoses,dealerSourceFit,silentGesture,sceneTransitions:sceneTransition,sceneTransitionDealerPlane,mediaTiming:hasTiming,mediaTimings:hasTiming?[timingIdentity(timing)].filter(Boolean):[] };
}
function mutationFeatures(input) {
  const entries = Array.isArray(input) ? input : [input];
  const features = entries.filter(Boolean).map(value => Object.hasOwn(value, 'metadata')
    ? mediaFeatures(value.metadata,Object.hasOwn(value,'mediaTiming'),value.mediaTiming) : documentFeatures(value.kind, value.value));
  return {
    required: features.some(value => value.required),
    packageLimit:features.some(value=>value.packageLimit),
    packageSize:features.reduce((size,value)=>Math.max(size,value.packageSize??0),0)||null,
    packageOutput:features.some(value=>value.packageOutput),
    packageOutputSize:features.reduce((size,value)=>Math.max(size,value.packageOutputSize??0),0)||null,
    packageNodeSize:features.reduce((size,value)=>Math.max(size,value.packageNodeSize??0),0)||null,
    movingEndpoint:features.some(value=>value.movingEndpoint),
    movingSpeech:features.some(value=>value.movingSpeech),
    sceneDetailBehind:features.some(value=>value.sceneDetailBehind),
    sceneDepth:features.some(value=>value.sceneDepth),
    tableStandard:features.some(value=>value.tableStandard),
    sceneTransitionDealerPlane:features.some(value=>value.sceneTransitionDealerPlane),
    seatSpread:features.some(value=>value.seatSpread),
    sceneDetails:features.some(value=>value.sceneDetails),
    backgroundPan:features.some(value=>value.backgroundPan),
    dealerSplit:features.some(value=>value.dealerSplit),
    lobbyMedia:features.some(value=>value.lobbyMedia),
    sceneTransitions:features.some(value=>value.sceneTransitions),
    dealerSourceFit:features.some(value=>value.dealerSourceFit),
    silentGesture:features.some(value=>value.silentGesture),
    chatClipConditions:features.some(value=>value.chatClipConditions),
    filmedVariantPlanning:features.some(value=>value.filmedVariantPlanning),
    backgroundExperience:features.some(value=>value.backgroundExperience),
    presentationRetirement:features.some(value=>value.presentationRetirement),
    nativeFilmedPlanning: features.some(value => value.nativeFilmedPlanning),
    filmedTakeSources: features.some(value => value.filmedTakeSources),
    filmedProfiles: features.some(value => value.filmedProfiles),
    laneIllustration: features.some(value => value.laneIllustration),
    dealers: [...new Set(features.flatMap(value => value.dealers))],
    composition: features.some(value => value.composition),
    rooms: features.some(value => value.rooms),
    generic: features.some(value => value.generic),
    frozen: features.some(value => value.frozen),
    frozenEvents: features.some(value => value.frozenEvents),
    lifecycle: features.some(value => value.lifecycle),
    resourceLifecycle: features.some(value => value.resourceLifecycle),
    cascade: features.some(value => value.cascade),
    backgroundPlayback: features.some(value => value.backgroundPlayback),
    roulette: features.some(value => value.roulette),
    dealerSets: features.some(value => value.dealerSets),
    materialTrash: features.some(value => value.materialTrash),
    sceneRetirement:features.some(value=>value.sceneRetirement),
    dealerRetirement:features.some(value=>value.dealerRetirement),
    standardAppearance:features.some(value=>value.standardAppearance),
    layerAssetDeletion:features.some(value=>value.layerAssetDeletion),
    mediaAlpha: features.some(value => value.mediaAlpha),
    rouletteMedia: features.some(value => value.rouletteMedia),
    tableGame: features.some(value => value.tableGame),
    dealerCategoryTrash: features.some(value => value.dealerCategoryTrash),
    rouletteIdle: features.some(value => value.rouletteIdle),
    rouletteStart: features.some(value => value.rouletteStart),
    blackjackTableGeometry:features.some(value=>value.blackjackTableGeometry),
    blackjackBetMode:features.some(value=>value.blackjackBetMode),
    recordedSpeech:features.some(value=>value.recordedSpeech),
    recordedEmbeddedAv:features.some(value=>value.recordedEmbeddedAv),
    filmedDealVariants:features.some(value=>value.filmedDealVariants),
    presentationCompression:features.some(value=>value.presentationCompression),
    speechSlots:features.some(value=>value.speechSlots),
    blackjackAnchors:features.some(value=>value.blackjackAnchors),
    clipPoses:features.some(value=>value.clipPoses),
    roomGameConfigs:features.some(value=>value.roomGameConfigs),
    layerPlayback:features.some(value=>value.layerPlayback),
    blackjackAutoScale:features.some(value=>value.blackjackAutoScale),
    blackjackCardView:features.some(value=>value.blackjackCardView),
    blackjackGameUi:features.some(value=>value.blackjackGameUi),
    idleRotation:features.some(value=>value.idleRotation),
    idleRotationOffers:features.some(value=>value.idleRotationOffers),
    mediaTiming:features.some(value=>value.mediaTiming),
    extendedPresentation:features.some(value=>value.extendedPresentation),
    mediaTimings:[...new Set(features.flatMap(value=>value.mediaTimings??[]))],
  };
}
function trustedOrigin(env) {
  const value = env.CROUPIER_BACKEND_ORIGIN || env.RENDER_EXTERNAL_URL;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.origin !== value || url.username || url.password
      || url.search || url.hash || url.pathname !== '/') return null;
    return url.origin;
  } catch { return null; }
}
async function boundedCapabilities(response, expectedVersion) {
  if (response.status !== 200 || response.redirected || !response.body
    || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || '')
    || Number(response.headers.get('content-length')) > JSON_LIMIT) fail();
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > JSON_LIMIT) { await reader.cancel(); fail(); }
      chunks.push(Buffer.from(value));
    }
    return validatePresentationCapabilities(JSON.parse(Buffer.concat(chunks).toString('utf8')), { expectedVersion });
  } finally { reader.releaseLock(); }
}
/**
 * A preparation (read-only) runs first under the legacy limits (30 720 characters, branding
 * 32 768), with no engine request. Only when the envelope hit that limit (its own or with company
 * material that then did not fit) are the limits that apply read from readiness
 * (repository.presentationWriteLimits) and the preparation run once more under them. Without
 * readiness, or when they are not larger, the first result stands: material is dropped with its
 * warning and an oversized envelope keeps its 413 naming 30 720. The unpacked JSON works the same
 * way: over 262 144 bytes or 20 000 values the preparation runs again only under v51's limits.
 */
export async function prepareWithinPackageLimit(repository, prepare) {
  const first = {limits: LEGACY_WRITE_LIMITS, overflowed: false};
  let value, error, failed = false;
  try { value = await runWithPresentationPackageLimits(first, prepare); } catch (caught) { error = caught; failed = true; }
  const settle = () => { if (failed) throw error; return value; };
  if (!first.overflowed || typeof repository?.presentationWriteLimits !== 'function') return settle();
  const limits = await repository.presentationWriteLimits();
  if (!(limits?.packageLimit > LEGACY_WRITE_LIMITS.packageLimit || limits?.outputLimit > LEGACY_OUTPUT_LIMITS.outputLimit
    || limits?.nodeLimit > LEGACY_OUTPUT_LIMITS.nodeLimit)) return settle();
  return runWithPresentationPackageLimits({limits, overflowed: false}, prepare);
}
// The engine's limits: v50 advertises packageLimit, and its reader takes branding up to 131 072.
// The storage's: 020 gives the legacy limits, 026 the large ones. The lower of each applies.
const lowerLimits = (engine, storage) => ({packageLimit: Math.min(engine.packageLimit, Number.isSafeInteger(storage?.packageLimit) ? storage.packageLimit : engine.packageLimit),
  brandingLimit: Math.min(engine.brandingLimit, Number.isSafeInteger(storage?.brandingLimit) ? storage.brandingLimit : engine.brandingLimit)});
const storageUnavailable = () => { throw new StudioStorageError('studio_extended_presentation_storage_unavailable', 503); };
/** Native-only gate: all HTTP preflight finishes before either SQL transaction. */
// presentationStorage: optional async () => {brandingLimit, packageLimit} from the Studio storage
// proof (assertExtendedPresentationStorage), read before SQL so a 413 names the lower limit.
export function wrapNativePresentationRepository(repository, { env = process.env, fetchImpl = fetch, presentationStorage = null } = {}) {
  const origin = trustedOrigin(env), mutationContext = new AsyncLocalStorage();
  function covered(features, active) {
    return !features.required || Boolean(active?.verified
      && (!features.packageLimit || Number.isSafeInteger(active.packageLimit) && active.packageLimit >= features.packageSize)
      && (!features.packageOutput || active.outputLimit >= features.packageOutputSize && active.nodeLimit >= features.packageNodeSize)
      && (!features.movingEndpoint || active.features.movingEndpoint)
      && (!features.movingSpeech || active.features.movingSpeech)
      && (!features.sceneDetailBehind || active.features.sceneDetailBehind)
      && (!features.sceneDepth || active.features.sceneDepth)
      && (!features.tableStandard || active.features.tableStandard)
      && (!features.sceneTransitionDealerPlane || active.features.sceneTransitionDealerPlane)
      && (!features.seatSpread || active.features.seatSpread)
      && (!features.sceneDetails || active.features.sceneDetails)
      && (!features.backgroundPan || active.features.backgroundPan)
      && (!features.dealerSplit || active.features.dealerSplit)
      && (!features.lobbyMedia || active.features.lobbyMedia)
      && (!features.sceneTransitions || active.features.sceneTransitions)
      && (!features.dealerSourceFit || active.features.dealerSourceFit)
      && (!features.silentGesture || active.features.silentGesture)
      && (!features.chatClipConditions || active.features.chatClipConditions)
      && (!features.filmedVariantPlanning || active.features.filmedVariantPlanning)
      && (!features.presentationRetirement || active.features.presentationRetirement)
      && (!features.nativeFilmedPlanning || active.features.nativeFilmedPlanning)
      && (!features.filmedTakeSources || active.features.filmedTakeSources)
      && (!features.filmedProfiles || active.features.filmedProfiles)
      && (!features.laneIllustration || active.features.laneIllustration)
      && (!features.composition || active.features.composition)
      && (!features.rooms || active.features.rooms)
      && (!features.generic || active.features.generic)
      && (!features.frozen || active.features.frozen)
      && (!features.frozenEvents || active.features.frozenEvents)
      && (!features.lifecycle || active.features.lifecycle)
      && (!features.resourceLifecycle || active.features.resourceLifecycle)
      && (!features.cascade || active.features.cascade)
      && (!features.backgroundPlayback || active.features.backgroundPlayback)
      && (!features.roulette || active.features.roulette)
      && (!features.dealerSets || active.features.dealerSets)
      && (!features.materialTrash || active.features.materialTrash)
      && (!features.sceneRetirement || active.features.sceneRetirement)
      && (!features.backgroundExperience || active.features.backgroundExperience)
      && (!features.dealerRetirement || active.features.dealerRetirement)
      && (!features.standardAppearance || active.features.standardAppearance)
      && (!features.layerAssetDeletion || active.features.layerAssetDeletion)
      && (!features.mediaAlpha || active.features.mediaAlpha)
      && (!features.rouletteMedia || active.features.rouletteMedia)
      && (!features.tableGame || active.features.tableGame)
      && (!features.dealerCategoryTrash || active.features.dealerCategoryTrash)
      && (!features.rouletteIdle || active.features.rouletteIdle)
      && (!features.rouletteStart || active.features.rouletteStart)
      && (!features.blackjackTableGeometry || active.features.blackjackTableGeometry)
      && (!features.blackjackBetMode || active.features.blackjackBetMode)
      && (!features.recordedSpeech || active.features.recordedSpeech)
      && (!features.recordedEmbeddedAv || active.features.recordedEmbeddedAv)
      && (!features.filmedDealVariants || active.features.filmedDealVariants)
      && (!features.presentationCompression || active.features.presentationCompression)
      && (!features.speechSlots || active.features.speechSlots)
      && (!features.blackjackAnchors || active.features.blackjackAnchors)
      && (!features.clipPoses || active.features.clipPoses)
      && (!features.roomGameConfigs || active.features.roomGameConfigs)
      && (!features.layerPlayback || active.features.layerPlayback)
      && (!features.blackjackAutoScale || active.features.blackjackAutoScale)
      && (!features.blackjackCardView || active.features.blackjackCardView)
      && (!features.blackjackGameUi || active.features.blackjackGameUi)
      && (!features.idleRotation || active.features.idleRotation)
      && (!features.idleRotationOffers || active.features.idleRotationOffers)
      && (!features.mediaTiming || active.features.mediaTiming)
      && (!features.extendedPresentation || active.features.extendedPresentation)
      && (features.mediaTimings??[]).every(value=>active.features.mediaTimings.includes(value))
      && features.dealers.every(id => active.features.dealers.includes(id)));
  }
  // A verified context too small for this package names its own limit (413), not a runtime update.
  function coveredSize(features, active) {
    if (features.packageOutput) fitsOutput(features, {outputLimit:active?.outputLimit ?? LEGACY_OUTPUT_LIMITS.outputLimit, nodeLimit:active?.nodeLimit ?? LEGACY_OUTPUT_LIMITS.nodeLimit});
    if (features.packageLimit && !(Number.isSafeInteger(active?.packageLimit) && active.packageLimit >= features.packageSize))
      tooLarge(features.packageSize, Number.isSafeInteger(active?.packageLimit) ? active.packageLimit : EXTENDED_PRESENTATION_DATA_LIMIT);
  }
  // Returns the write limits that apply when the descriptor needs v50 or v51, otherwise null.
  async function ready(features) {
    if (!features.required) return null;
    const active = mutationContext.getStore();
    if (active) {
      if (active.verified) coveredSize(features, active);
      if (!covered(features, active)) fail();
      return active.writeLimits ?? null; // Never fetch from inside a request's SQL mutation context.
    }
    if (!origin || typeof fetchImpl !== 'function') fail();
    let response, engineLimits = null;
    try {
      const endpoint = origin + CAPABILITY_PATH;
      const requiredVersion = features.movingEndpoint ? 59 : features.movingSpeech ? 58 : features.sceneDetailBehind ? 57 : features.sceneDepth ? 56 : features.tableStandard ? 55 : features.sceneTransitionDealerPlane ? 54 : features.seatSpread ? 53 : features.sceneDetails ? 52 : features.packageOutput ? 51 : features.packageLimit ? 50 : features.backgroundPan ? 49 : features.dealerSplit ? 48 : features.lobbyMedia ? 47 : features.sceneTransitions ? 46 : features.silentGesture ? 45 : features.dealerSourceFit ? 44 : features.filmedVariantPlanning ? 43 : features.chatClipConditions ? 42 : features.presentationRetirement ? 41 : features.backgroundExperience ? 40 : features.dealerRetirement ? 39 : features.sceneRetirement ? 38 : features.standardAppearance ? 37 : features.layerAssetDeletion ? 36 : features.filmedTakeSources ? 35 : features.filmedProfiles ? 34 : features.laneIllustration ? 33 : features.idleRotationOffers ? 32 : features.nativeFilmedPlanning ? 31 : features.recordedEmbeddedAv ? 30 : features.mediaTiming || features.extendedPresentation ? 29 : features.idleRotation ? 28 : features.blackjackGameUi ? 27 : features.blackjackCardView ? 26 : features.blackjackAutoScale ? 25 : features.layerPlayback ? 24 : features.roomGameConfigs ? 23 : features.clipPoses ? 22 : features.blackjackAnchors ? 21 : features.speechSlots ? 20 : features.blackjackBetMode ? 19 : features.presentationCompression ? 18 : features.recordedSpeech || features.filmedDealVariants ? 17 : features.blackjackTableGeometry ? 16 : features.rouletteStart || features.rouletteIdle ? 15 : features.dealerCategoryTrash ? 14 : features.tableGame ? 13 : features.mediaAlpha || features.rouletteMedia ? 12 : features.materialTrash ? 11 : features.dealerSets ? 10 : features.roulette ? 9 : features.backgroundPlayback ? 8 : features.cascade ? 7 : features.resourceLifecycle ? 6 : features.lifecycle ? 5 : features.frozenEvents ? 4 : features.generic || features.frozen ? 3 : undefined;
      response = await fetchImpl(endpoint, {
        method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store',
        headers: { Accept: 'application/json', ...(requiredVersion ? { [PRESENTATION_CAPABILITY_VERSION_HEADER]: String(requiredVersion) } : {}) }, signal: AbortSignal.timeout(3000),
      });
      if (response.url && response.url !== endpoint) fail();
      if ((features.packageLimit || features.packageOutput) && response.status === 406) {
        // No announcement: an engine without v50 reads at most 30 720 characters, and one without
        // v51 at most 262 144 bytes and 20 000 values of JSON, as before.
        try { await response.body?.cancel(); } catch { /* Nothing to read. */ }
        engineLimits = {...LEGACY_WRITE_LIMITS,...LEGACY_OUTPUT_LIMITS};
      } else {
        const capabilities = await boundedCapabilities(response, requiredVersion);
        if (!requiredVersion && features.dealers.some(id => !capabilities.registeredDealerIds.includes(id))
          || features.rooms && capabilities.rooms !== 'operator-owned-v2') fail();
        if (features.packageLimit || features.packageOutput) engineLimits = {packageLimit:Math.min(capabilities.packageLimit,PRESENTATION_PACKAGE_LIMIT),
          brandingLimit:LARGE_WRITE_LIMITS.brandingLimit,...(features.packageOutput ? engineOutputLimits(capabilities) : LEGACY_OUTPUT_LIMITS)};
      }
    } catch {
      try { await response?.body?.cancel(); } catch { /* Keep only the fixed public code. */ }
      fail();
    }
    if (!features.packageLimit && !features.packageOutput) return null;
    // The unpacked package against the engine's limits (v51, otherwise 262 144 and 20 000): 413 before SQL.
    if (features.packageOutput) fitsOutput(features, engineLimits);
    const output = features.packageOutput ? {outputLimit:engineLimits.outputLimit, nodeLimit:engineLimits.nodeLimit} : {};
    // An envelope within 30 720 characters needs nothing more of the storage than 020.
    if (!features.packageLimit) return {...LEGACY_WRITE_LIMITS, ...output};
    // The limits that apply are the lower of the engine's and the storage's (020: 30 720, 026: 122 880).
    // The storage proof runs again on the write connection (assertExtendedPresentationStorage).
    let storage = null;
    try { storage = typeof presentationStorage === 'function' ? await presentationStorage() : null; } catch { storageUnavailable(); }
    const limits = {...lowerLimits(engineLimits, storage), ...output};
    if (features.packageSize > limits.packageLimit) tooLarge(features.packageSize, limits.packageLimit);
    return limits;
  }
  // The write limits for a preparation: the negotiated ones inside a verified context, otherwise
  // the engine's v51 limits (406 or any failure: its v50 limits, and failing those legacy) and the
  // storage's, the lower of each. Only v51 adds {outputLimit, nodeLimit}; without it the unpacked JSON
  // stays at 262 144 bytes and 20 000 values.
  async function presentationWriteLimits() {
    const active = mutationContext.getStore();
    if (active) return active.writeLimits ?? LEGACY_WRITE_LIMITS;
    if (!origin || typeof fetchImpl !== 'function') return LEGACY_WRITE_LIMITS;
    const endpoint = origin + CAPABILITY_PATH;
    const announced = async version => {
      let response;
      try {
        response = await fetchImpl(endpoint, { method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store',
          headers: { Accept: 'application/json', [PRESENTATION_CAPABILITY_VERSION_HEADER]: String(version) }, signal: AbortSignal.timeout(3000) });
        if (response.url && response.url !== endpoint || response.status === 406) throw new Error('no announcement');
        return await boundedCapabilities(response, version);
      } catch {
        try { await response?.body?.cancel(); } catch { /* Nothing to read. */ }
        return null;
      }
    };
    const v51 = await announced(51), capabilities = v51 ?? await announced(50);
    if (!capabilities) return LEGACY_WRITE_LIMITS;
    const engine = {packageLimit:Math.min(capabilities.packageLimit,PRESENTATION_PACKAGE_LIMIT), brandingLimit:LARGE_WRITE_LIMITS.brandingLimit};
    let storage = null;
    try { storage = typeof presentationStorage === 'function' ? await presentationStorage() : null; } catch { return LEGACY_WRITE_LIMITS; }
    return {...lowerLimits(engine, storage), ...(v51 ? engineOutputLimits(v51) : {})};
  }
  let wrapped;
  async function withMutationContext(work, descriptor) {
    // Derive immutable scalar feature permissions before the first await.
    const features = mutationFeatures(descriptor), active = mutationContext.getStore();
    if (active) {
      if (active.verified) coveredSize(features, active);
      if (!covered(features, active)) fail();
      return work(wrapped);
    }
    const writeLimits = await ready(features);
    const context={verified:features.required,features,measurementOpen:true,packageLimit:writeLimits?.packageLimit??null,
      outputLimit:writeLimits?.outputLimit??LEGACY_OUTPUT_LIMITS.outputLimit,nodeLimit:writeLimits?.nodeLimit??LEGACY_OUTPUT_LIMITS.nodeLimit,writeLimits};
    // Writers in this context encode against the negotiated limits, otherwise the legacy ones.
    const limits={limits:writeLimits??LEGACY_WRITE_LIMITS,overflowed:false};
    return runWithPresentationPackageLimits(limits,()=>withNativeFilmedPlanningReadiness(features.nativeFilmedPlanning,()=>mutationContext.run(context,async()=>{
      try { return await work(wrapped); }
      finally { context.measurementOpen=false; }
    }),{filmedVariants:features.filmedVariantPlanning}));
  }
  wrapped = Object.freeze({
    ...repository,
    withMutationContext,
    presentationWriteLimits,
    async saveDocument(kind, options = {}) {
      const features = documentFeatures(kind, options.value);
      const {layerMeasurementAuthority,...serializable}=options;
      const proposed = features.required ? {...structuredClone(serializable),...(layerMeasurementAuthority===verifiedLayerMeasurement?{layerMeasurementAuthority}:{})} : options;
      if (features.required) await ready(features);
      return repository.saveDocument.call(repository, kind, proposed);
    },
    ...(typeof repository.saveDealerLifecycle === 'function' ? {
      async saveDealerLifecycle(value, options = {}) {
        const features=documentFeatures('project',value),proposed=features.required?structuredClone(value):value;
        if(features.required)await ready(features);
        return repository.saveDealerLifecycle.call(repository,proposed,options);
      },
    } : {}),
    ...(typeof repository.saveDealerRetirement === 'function' ? {
      async saveDealerRetirement(value, options = {}) {
        const features=mutationFeatures([{kind:'project',value},DEALER_RETIREMENT_MUTATION]),proposed=structuredClone(value);
        await ready(features);
        return repository.saveDealerRetirement.call(repository,proposed,options);
      },
    } : {}),
    ...(typeof repository.saveStandardAppearance==='function'?{
      async saveStandardAppearance(reference,options={}) {
        const proposed=structuredClone(reference);
        await ready(documentFeatures('project',{standardAppearance:proposed}));
        return repository.saveStandardAppearance.call(repository,proposed,options);
      },
    }:{}),
    ...(typeof repository.saveLayerAssetDeletion==='function'?{
      async saveLayerAssetDeletion(value,options={}){
        const features=documentFeatures('project',value),proposed=features.required?structuredClone(value):value;
        if(features.required)await ready(features);
        return repository.saveLayerAssetDeletion.call(repository,proposed,options);
      },
    }:{}),
    async registerMedia(record, options = {}) {
      const features = mediaFeatures(record?.classification,object(record)&&Object.hasOwn(record,'mediaTiming'),record?.mediaTiming);
      const proposed = features.required ? structuredClone(record) : record;
      if (features.required) await ready(features);
      return repository.registerMedia.call(repository, proposed, options);
    },
    async classifyMedia(id, options = {}) {
      const features = mediaFeatures(options.metadata);
      const proposed = features.required ? structuredClone(options) : options;
      if (features.required) await ready(features);
      return repository.classifyMedia.call(repository, id, proposed);
    },
    ...(typeof repository.saveMediaTiming === 'function' ? {
      async saveMediaTiming(id, options = {}) {
        // This writer may run under SQL locks: only an already verified exact
        // measurement descriptor can authorize it, never a new HTTP preflight.
        const active=mutationContext.getStore(),identity=timingIdentity(options.mediaTiming);
        if(!active?.verified || !active.measurementOpen || !active.features.mediaTiming || !identity
          || !active.features.mediaTimings.includes(identity)
          || options.mediaTiming.mediaId!==id || options.mediaTiming.sha256!==options.sha256) fail();
        const proposed=structuredClone(options);
        if(timingIdentity(proposed.mediaTiming)!==identity
          || proposed.mediaTiming.mediaId!==id || proposed.mediaTiming.sha256!==proposed.sha256)fail();
        // The descriptor is not authority for the stored row's source format.
        // A scoped getMedia reader is required, including in test adapters. This
        // local read may share the SQL transaction; it never starts HTTP preflight.
        if(typeof repository.getMedia!=='function')fail();
        const record=await repository.getMedia.call(repository,id);
        if(!active.measurementOpen || !record || record.id!==id || record.sha256!==proposed.sha256
          || !covered(mediaFeatures(record.classification,true,proposed.mediaTiming),active))fail();
        return repository.saveMediaTiming.call(repository,id,proposed);
      },
    } : {}),
    ...(typeof repository.transaction === 'function' ? {
      transaction(work, options = {}) {
        return withMutationContext(() => repository.transaction.call(repository, () => work(wrapped), options),
          options.presentationMutation);
      },
    } : {}),
  });
  return wrapped;
}
