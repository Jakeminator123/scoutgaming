// Portable feature metadata shared by the endpoint, native preflight and UI.
// It grants no dealer registration, media ownership or package authorization.
import { PRESENTATION_PACKAGE_LIMIT, PRESENTATION_PACKAGE_READ_LIMIT, PRESENTATION_PACKAGE_READ_NODE_LIMIT, PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT } from './contracts/presentation-package-size.mjs';
export const PRESENTATION_CAPABILITY_VERSION_HEADER = 'X-Presentation-Capability-Version';
export const PRESENTATION_CAPABILITY_DEFAULT_VERSION = 2;
const legacyDealerIds = Object.freeze(['nora']);
const common = { registeredDealerIds: legacyDealerIds, compositing: 'per-clip' };
const baselineContracts = {
  1: Object.freeze({ schemaVersion: 1, ...common }),
  2: Object.freeze({ schemaVersion: 2, ...common, rooms: 'operator-owned-v2' }),
  3: Object.freeze({ schemaVersion: 3, ...common, rooms: 'operator-owned-v2',
    registeredDealerMode: 'saved-registry-idle-v1', frozenDealerIdle: 'operator-package-v2' }),
  4: Object.freeze({ schemaVersion: 4, ...common, rooms: 'operator-owned-v2',
    registeredDealerMode: 'saved-registry-idle-v1', frozenDealerIdle: 'operator-package-v2', frozenDealerEvents: 'operator-package-v3' }),
  5: Object.freeze({schemaVersion:5,...common,rooms:'operator-owned-v2',registeredDealerMode:'saved-registry-idle-v1',frozenDealerIdle:'operator-package-v2',frozenDealerEvents:'operator-package-v3',dealerLifecycle:'trash-v1'}),
  6: Object.freeze({schemaVersion:6,...common,rooms:'operator-owned-v2',registeredDealerMode:'saved-registry-idle-v1',frozenDealerIdle:'operator-package-v2',frozenDealerEvents:'operator-package-v3',dealerLifecycle:'trash-v1',resourceLifecycle:'operator-room-archive-v1'}),
  7: Object.freeze({schemaVersion:7,...common,rooms:'operator-owned-v2',registeredDealerMode:'saved-registry-idle-v1',frozenDealerIdle:'operator-package-v2',frozenDealerEvents:'operator-package-v3',dealerLifecycle:'trash-v1',resourceLifecycle:'operator-room-archive-v1',dealerArchiveCascade:'dealer-compositions-rooms-v1'}),
  8: Object.freeze({schemaVersion:8,...common,rooms:'operator-owned-v2',registeredDealerMode:'saved-registry-idle-v1',frozenDealerIdle:'operator-package-v2',frozenDealerEvents:'operator-package-v3',dealerLifecycle:'trash-v1',resourceLifecycle:'operator-room-archive-v1',dealerArchiveCascade:'dealer-compositions-rooms-v1',backgroundPlayback:'rules-v1'}),
  9: Object.freeze({schemaVersion:9,...common,rooms:'operator-owned-v2',registeredDealerMode:'saved-registry-idle-v1',frozenDealerIdle:'operator-package-v2',frozenDealerEvents:'operator-package-v3',dealerLifecycle:'trash-v1',resourceLifecycle:'operator-room-archive-v1',dealerArchiveCascade:'dealer-compositions-rooms-v1',backgroundPlayback:'rules-v1',rouletteRooms:'european-single-zero-v1'}),
  10: Object.freeze({schemaVersion:10,...common,rooms:'operator-owned-v2',registeredDealerMode:'saved-registry-idle-v1',frozenDealerIdle:'operator-package-v2',frozenDealerEvents:'operator-package-v3',dealerLifecycle:'trash-v1',resourceLifecycle:'operator-room-archive-v1',dealerArchiveCascade:'dealer-compositions-rooms-v1',backgroundPlayback:'rules-v1',rouletteRooms:'european-single-zero-v1',dealerSets:'authoring-categories-v1'}),
  11: Object.freeze({schemaVersion:11,...common,rooms:'operator-owned-v2',registeredDealerMode:'saved-registry-idle-v1',frozenDealerIdle:'operator-package-v2',frozenDealerEvents:'operator-package-v3',dealerLifecycle:'trash-v1',resourceLifecycle:'operator-room-archive-v1',dealerArchiveCascade:'dealer-compositions-rooms-v1',backgroundPlayback:'rules-v1',rouletteRooms:'european-single-zero-v1',dealerSets:'authoring-categories-v1',materialTrash:'detached-assets-v1'}),
  12: Object.freeze({schemaVersion:12,...common,rooms:'operator-owned-v2',registeredDealerMode:'saved-registry-idle-v1',frozenDealerIdle:'operator-package-v2',frozenDealerEvents:'operator-package-v3',dealerLifecycle:'trash-v1',resourceLifecycle:'operator-room-archive-v1',dealerArchiveCascade:'dealer-compositions-rooms-v1',backgroundPlayback:'rules-v1',rouletteRooms:'european-single-zero-v1',dealerSets:'authoring-categories-v1',materialTrash:'detached-assets-v1',mediaAlpha:'png-vp9-v1',rouletteMedia:'action-pose-slots-v1'}),
  13: Object.freeze({schemaVersion:13,...common,rooms:'operator-owned-v2',registeredDealerMode:'saved-registry-idle-v1',frozenDealerIdle:'operator-package-v2',frozenDealerEvents:'operator-package-v3',dealerLifecycle:'trash-v1',resourceLifecycle:'operator-room-archive-v1',dealerArchiveCascade:'dealer-compositions-rooms-v1',backgroundPlayback:'rules-v1',rouletteRooms:'european-single-zero-v1',dealerSets:'authoring-categories-v1',materialTrash:'detached-assets-v1',mediaAlpha:'png-vp9-v1',rouletteMedia:'action-pose-slots-v1',tableGame:'immutable-game-v1'}),
};
// v14 is the already shipped category-trash contract. Roulette opts into v15.
const categoryContract=Object.freeze({...baselineContracts[13],schemaVersion:14,dealerCategoryTrash:'retained-categories-v1'});
const rouletteContract=Object.freeze({...categoryContract,schemaVersion:15,rouletteIdle:'explicit-game-idle-v1',rouletteStart:'explicit-game-start-v1'});
const geometryContract=Object.freeze({...rouletteContract,schemaVersion:16,blackjackTableGeometry:'asset-static-anchors-v1'});
const speechContract=Object.freeze({...geometryContract,schemaVersion:17,recordedSpeech:'exact-take-review-v1',filmedDealVariants:'sixteen-explicit-v1'});
const compressionContract=Object.freeze({...speechContract,schemaVersion:18,presentationCompression:'gzip-brotli-v1'});
const tableBetContract=Object.freeze({...compressionContract,schemaVersion:19,blackjackBetMode:'under-cards-v1'});
const speechSlotContract=Object.freeze({...tableBetContract,schemaVersion:20,speechSlots:'explicit-line-standard-v1'});
const anchorsContract=Object.freeze({...speechSlotContract,schemaVersion:21,blackjackAnchors:'v1'});
// v22 lets blackjack deal/reveal/transition clips declare a VILA/REDO hand pose
// chain; older readers reject REDO and any pose field outside roulette.
const clipPoseContract=Object.freeze({...anchorsContract,schemaVersion:22,clipPoses:'vila-redo-v1'});
// v23 accepts the administration field roomGameConfigs (J08 room drafts). Older
// strict readers reject the whole administration document when it is present.
const earlierContracts=Object.freeze({...baselineContracts,14:categoryContract,15:rouletteContract,16:geometryContract,17:speechContract,
  18:compressionContract,19:tableBetContract,20:speechSlotContract,21:anchorsContract,
  22:clipPoseContract,
  23:Object.freeze({...clipPoseContract,schemaVersion:23,roomGameConfigs:'administration-drafts-v1'}),
  // v24 accepts a timer jitter on background clips and a tablePlayback policy on
  // lanes. Older strict readers reject the trigger field and the lane field.
  24:Object.freeze({...clipPoseContract,schemaVersion:24,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1'}),
  // v25 accepts blackjackTables[].mobile|desktop.autoScale: landing, card size
  // and chips follow the composited dealer. Older strict readers reject it.
  25:Object.freeze({...clipPoseContract,schemaVersion:25,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1'}),
  // v26 stores card display with each table and format; old readers reject the field.
  26:Object.freeze({...clipPoseContract,schemaVersion:26,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1'}),
  27:Object.freeze({...clipPoseContract,schemaVersion:27,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1'}),
  // v28 accepts pose-graph rotation and rotation variants in saved/frozen idle policies.
  // Deploy the reader advertisement before enabling the corresponding Admin gate.
  28:Object.freeze({...clipPoseContract,schemaVersion:28,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1'}),
  // v29 reads exact byte-bound media timelines and the bounded extended envelope.
  29:Object.freeze({...clipPoseContract,schemaVersion:29,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2'}),
  // v30 reads a distinct recorded source with its own embedded MP4 audio track.
  // Older contracts retain their exact representations and v1 speech semantics.
  30:Object.freeze({...clipPoseContract,schemaVersion:30,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2',recordedEmbeddedAv:'embedded-mp4-av-v2'}),
  // v31 freezes reachable film topology with the room material.
  31:Object.freeze({...clipPoseContract,schemaVersion:31,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2',recordedEmbeddedAv:'embedded-mp4-av-v2',nativeFilmedPlanning:'frozen-topology-v2'}),
  // v32 reads a pose-graph rotation whose rest clips may also be proposed once by
  // OpenClaw or a game rule (use openclaw/rules). Older readers reject those uses.
  32:Object.freeze({...clipPoseContract,schemaVersion:32,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2',recordedEmbeddedAv:'embedded-mp4-av-v2',nativeFilmedPlanning:'frozen-topology-v2',idleRotationOffers:'rest-proposals-v1'}),
  // v33 reads a lane's miljöbild (lane.illustration) and the material role `illustration` in saved
  // projects and frozen packages. Older strict readers reject both the lane field and the role.
  33:Object.freeze({...clipPoseContract,schemaVersion:33,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2',recordedEmbeddedAv:'embedded-mp4-av-v2',nativeFilmedPlanning:'frozen-topology-v2',idleRotationOffers:'rest-proposals-v1',laneIllustration:'environment-image-v1'}),
  // v34 reads a dealer's own frozen filmed profile (dealers[].filmedProfile, package
  // row and room material film v2) on top of v33. Older strict readers reject the field.
  34:Object.freeze({...clipPoseContract,schemaVersion:34,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2',recordedEmbeddedAv:'embedded-mp4-av-v2',nativeFilmedPlanning:'frozen-topology-v2',idleRotationOffers:'rest-proposals-v1',laneIllustration:'environment-image-v1',filmedProfiles:'frozen-studio-profile-v1'}),
  // v35 reads an explicit registered source take for appended returns.
  35:Object.freeze({...clipPoseContract,schemaVersion:35,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2',recordedEmbeddedAv:'embedded-mp4-av-v2',nativeFilmedPlanning:'frozen-topology-v2',idleRotationOffers:'rest-proposals-v1',laneIllustration:'environment-image-v1',filmedProfiles:'frozen-studio-profile-v1',filmedTakeSources:'registered-take-source-v1'}),
  // v36 reads server-owned permanent layer deletion tuples in the project.
  36:Object.freeze({...clipPoseContract,schemaVersion:36,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2',recordedEmbeddedAv:'embedded-mp4-av-v2',nativeFilmedPlanning:'frozen-topology-v2',idleRotationOffers:'rest-proposals-v1',laneIllustration:'environment-image-v1',filmedProfiles:'frozen-studio-profile-v1',filmedTakeSources:'registered-take-source-v1',layerAssetDeletion:'project-tombstones-v1'}),
  // v37 accepts a single server-owned published standard appearance reference.
  37:Object.freeze({...clipPoseContract,schemaVersion:37,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2',recordedEmbeddedAv:'embedded-mp4-av-v2',nativeFilmedPlanning:'frozen-topology-v2',idleRotationOffers:'rest-proposals-v1',laneIllustration:'environment-image-v1',filmedProfiles:'frozen-studio-profile-v1',filmedTakeSources:'registered-take-source-v1',layerAssetDeletion:'project-tombstones-v1',standardAppearance:'published-reference-v1'}),
  38:Object.freeze({...clipPoseContract,schemaVersion:38,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2',recordedEmbeddedAv:'embedded-mp4-av-v2',nativeFilmedPlanning:'frozen-topology-v2',idleRotationOffers:'rest-proposals-v1',laneIllustration:'environment-image-v1',filmedProfiles:'frozen-studio-profile-v1',filmedTakeSources:'registered-take-source-v1',layerAssetDeletion:'project-tombstones-v1',standardAppearance:'published-reference-v1',sceneRetirement:'frozen-room-binding-v1'}),
  39:Object.freeze({...clipPoseContract,schemaVersion:39,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2',recordedEmbeddedAv:'embedded-mp4-av-v2',nativeFilmedPlanning:'frozen-topology-v2',idleRotationOffers:'rest-proposals-v1',laneIllustration:'environment-image-v1',filmedProfiles:'frozen-studio-profile-v1',filmedTakeSources:'registered-take-source-v1',layerAssetDeletion:'project-tombstones-v1',standardAppearance:'published-reference-v1',sceneRetirement:'frozen-room-binding-v1',dealerRetirement:'room-scoped-bindings-v1'}),
  40:Object.freeze({...clipPoseContract,schemaVersion:40,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2',recordedEmbeddedAv:'embedded-mp4-av-v2',nativeFilmedPlanning:'frozen-topology-v2',idleRotationOffers:'rest-proposals-v1',laneIllustration:'environment-image-v1',filmedProfiles:'frozen-studio-profile-v1',filmedTakeSources:'registered-take-source-v1',layerAssetDeletion:'project-tombstones-v1',standardAppearance:'published-reference-v1',sceneRetirement:'frozen-room-binding-v1',dealerRetirement:'room-scoped-bindings-v1',backgroundExperience:'source-bound-profile-v3'}),
  41:Object.freeze({...clipPoseContract,schemaVersion:41,roomGameConfigs:'administration-drafts-v1',layerPlayback:'table-and-jitter-v1',blackjackAutoScale:'dealer-source-v1',blackjackCardView:'saved-layout-v1',blackjackGameUi:'responsive-controls-v1',idleRotation:'pose-graph-v1',mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2',recordedEmbeddedAv:'embedded-mp4-av-v2',nativeFilmedPlanning:'frozen-topology-v2',idleRotationOffers:'rest-proposals-v1',laneIllustration:'environment-image-v1',filmedProfiles:'frozen-studio-profile-v1',filmedTakeSources:'registered-take-source-v1',layerAssetDeletion:'project-tombstones-v1',standardAppearance:'published-reference-v1',sceneRetirement:'frozen-room-binding-v1',dealerRetirement:'room-scoped-bindings-v1',backgroundExperience:'source-bound-profile-v3',presentationRetirement:'scoped-absence-v1'})});
const chatClipContract=Object.freeze({...earlierContracts[41],schemaVersion:42,chatClipConditions:'typed-phrase-facts-v1'});
const variantContract=Object.freeze({...chatClipContract,schemaVersion:43,filmedVariantPlanning:'transactional-measured-variants-v1'});
// v44 reads a measured per-clip placement (classification.sourceFit) and applies
// it to the dealer's pixels only. Older readers reject the field or ignore it.
const sourceFitContract=Object.freeze({...variantContract,schemaVersion:44,dealerSourceFit:'reference-plane-v1'});
// v45 reads a silent gesture in an exact speech slot (classification.silentGesture):
// played without sound or approval. Older readers reject the field.
const silentGestureContract=Object.freeze({...sourceFitContract,schemaVersion:45,silentGesture:'speech-slot-gesture-v1'});
// v46 reads the transition.scene slot (Dealer kommer in / går ut): full-scene 16:9 clips with
// the environment baked in, saved as slot standards on the dealer's line, projected as
// sceneTransitions and drawn over the whole scene. Older readers reject the event, its
// lines and its media classification.
const sceneTransitionContract=Object.freeze({...silentGestureContract,schemaVersion:46,sceneTransitions:'full-scene-clips-v1'});
// v47 reads lobbymedia: the material role `portrait` (a dealer's lobby still and silent lobby loop, derived
// from the base loop) and the registered dealer's `lobby` binding in saved projects and frozen packages,
// projected as room `portraits` in the public catalogue. Older strict readers reject the role and the field.
const lobbyMediaContract=Object.freeze({...sceneTransitionContract,schemaVersion:47,lobbyMedia:'dealer-portraits-v1'});
// v48 reads a composition's dealerSplit (the dealer's contact row: body behind the table, hands in front) in saved
// projects, archived environments and frozen packages. Older strict readers reject the whole composition.
const dealerSplitContract=Object.freeze({...lobbyMediaContract,schemaVersion:48,dealerSplit:'contact-row-v1'});
// v49 reads a version 3 background profile's experience.pan (Panorering: the background alone zoomed and dragged
// sideways behind the table) in saved projects, archived environments and frozen packages. Older strict readers
// reject the whole background experience, so Admin writes the field only after the engine advertises v49.
const backgroundPanContract=Object.freeze({...dealerSplitContract,schemaVersion:49,backgroundPan:'drag-look-v1'});
// v50 reads an extended presentation envelope up to packageLimit characters (a number, 122 880). Older
// engines reject an envelope over 30 720 characters, so Admin writes one only after the engine advertises v50.
const packageLimitContract=Object.freeze({...backgroundPanContract,schemaVersion:50,packageLimit:PRESENTATION_PACKAGE_LIMIT});
// v51 reads a package of up to packageOutputLimit bytes of JSON (a number, 1 048 576) and packageNodeLimit JSON
// values (100 000) in an envelope of up to packageLimit characters (262 144). Older engines refuse a package over
// 262 144 bytes or 20 000 values (503 for every room of the company), so Admin writes one only after the engine
// advertises v51. v50 keeps its exact value.
const packageOutputContract=Object.freeze({...packageLimitContract,schemaVersion:51,packageLimit:PRESENTATION_PACKAGE_READ_LIMIT,packageOutputLimit:PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT,packageNodeLimit:PRESENTATION_PACKAGE_READ_NODE_LIMIT});
// v52 reads a composition's details (Detaljer: a shoe on the dealer plane) and the material role `detail` in saved
// projects, archived environments and frozen packages. Older strict readers reject both.
const sceneDetailsContract=Object.freeze({...packageOutputContract,schemaVersion:52,sceneDetails:'dealer-plane-v1'});
// v53 reads autoScale.adjust.spread (the boxes and cards spread over a wide table on a computer). Older strict readers reject it.
const seatSpreadContract=Object.freeze({...sceneDetailsContract,schemaVersion:53,seatSpread:'desktop-spread-v1'});
// v54 reads a transition.scene clip (Dealer kommer in / går ut) with the dealer's green key instead of the opaque whole
// scene: a dealer-plane clip on green screen, drawn through the dealer layer over background and table, and the empty
// scene held after an exit. Older strict readers reject that compositing on the record (and an older player would draw
// the green clip edge to edge over the table), so Admin registers one only after the engine advertises v54.
const sceneTransitionPlaneContract=Object.freeze({...seatSpreadContract,schemaVersion:54,sceneTransitionDealerPlane:'green-key-dealer-layer-v1'});
// v55 reads Bordsstandarden (table-standard.mjs): a table row with seven phone seats, a table row's contour (the rail the
// dealer's split follows) and the detail kind `bricka`, in saved projects, archived environments and frozen packages.
// Older strict readers reject all three (three phone seats, no contour key, only `sko`), so Admin writes them only after
// the engine advertises v55. A row saved with three phone seats stays valid and is shown with seven.
const tableStandardContract=Object.freeze({...sceneTransitionPlaneContract,schemaVersion:55,tableStandard:'seven-seats-contour-tray-v1'});
// v56 reads a background pan's depth (experience.pan.depth, scene-standard.mjs: the share of the background's move the table,
// dealer, details and cards follow) in saved projects, archived environments and frozen packages. Older strict readers reject
// the whole background experience (exact pan keys), so Admin writes the field only after the engine advertises v56.
const sceneDepthContract=Object.freeze({...tableStandardContract,schemaVersion:56,sceneDepth:'pan-depth-v1'});
// v57 reads a detail row's behind (composition.details[].behind, only true: the shoe stands behind the dealer, between the
// table and her; compositor/geometry.js detailPasses) in saved projects, archived environments and frozen packages. Older
// strict readers reject the key (exact detail rows), so Admin writes it only after the engine advertises v57. A row
// without it is drawn in front of her body as before.
const detailBehindContract=Object.freeze({...sceneDepthContract,schemaVersion:57,sceneDetailBehind:'behind-dealer-v1'});
// v58 reads a dealer's talbank (dealers[].movingSpeech: the server-owned bank registration, moving-speech-registration.mjs)
// in saved projects and archived dealers. Older strict readers reject the key (exact dealer rows), so Admin writes it only
// after the engine advertises v58. The field is never frozen into a package.
const movingSpeechContract=Object.freeze({...detailBehindContract,schemaVersion:58,movingSpeech:'dealer-bank-registration-v1'});
// v59 reads a dealer's GPU endpoint (dealers[].movingEndpoint: the server-owned endpoint registration in
// moving-speech-registration.mjs, read before the env drift profiles by moving-speech-endpoints.mjs) in saved projects
// and archived dealers. Older strict readers reject the key (exact dealer rows), so Admin writes it only after the engine
// advertises v59. The field is never frozen into a package.
const movingEndpointContract=Object.freeze({...movingSpeechContract,schemaVersion:59,movingEndpoint:'dealer-endpoint-registration-v1'});
const contracts=Object.freeze({...earlierContracts,42:chatClipContract,43:variantContract,44:sourceFitContract,45:silentGestureContract,
  46:sceneTransitionContract,47:lobbyMediaContract,48:dealerSplitContract,49:backgroundPanContract,50:packageLimitContract,
  51:packageOutputContract,52:sceneDetailsContract,53:seatSpreadContract,54:sceneTransitionPlaneContract,55:tableStandardContract,
  56:sceneDepthContract,57:detailBehindContract,58:movingSpeechContract,59:movingEndpointContract});
function failure(code, statusCode) { return Object.assign(new Error(code), { code, statusCode }); }
const invalid = () => { throw failure('presentation_capability_invalid', 503); };
function version(value) {
  if (!Number.isInteger(value) || ![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59].includes(value)) invalid();
  return value;
}

// v1 is read compatibility for older deployments. The current endpoint keeps
// its v2 representation unless a caller explicitly negotiates v3-v59. Malformed,
// duplicate or unsupported version headers never silently choose another version.
export function negotiatePresentationCapabilityVersion(header) {
  if (header === null || header === undefined) return PRESENTATION_CAPABILITY_DEFAULT_VERSION;
  if (header === '2') return 2;
  if (header === '3') return 3;
  if (header === '4') return 4;
  if (header === '5') return 5;
  if (header === '6') return 6;
  if (header === '7') return 7;
  if (header === '8') return 8;
  if (header === '9') return 9;
  if (header === '10') return 10;
  if (header === '11') return 11;
  if (header === '12') return 12;
  if (header === '13') return 13;
  if (header === '14') return 14;
  if (header === '15') return 15;
  if (header === '16') return 16;
  if (header === '17') return 17;
  if (header === '18') return 18;
  if (header === '19') return 19;
  if (header === '20') return 20;
  if (header === '21') return 21;
  if (header === '22') return 22;
  if (header === '23') return 23;
  if (header === '24') return 24;
  if (header === '25') return 25;
  if (header === '26') return 26;
  if (header === '27') return 27;
  if (header === '28') return 28;
  if (header === '29') return 29;
  if (header === '30') return 30;
  if (header === '31') return 31;
  if (header === '32') return 32;
  if (header === '33') return 33;
  if (header === '34') return 34;
  if (header === '35') return 35;
  if (header === '36') return 36;
  if (header === '37') return 37;
  if (header === '38') return 38;
  if (header === '39') return 39;
  if (header === '40') return 40;
  if (header === '41') return 41;
  if (header === '42') return 42;
  if (header === '43') return 43;
  if (header === '44') return 44;
  if (header === '45') return 45;
  if (header === '46') return 46;
  if (header === '47') return 47;
  if (header === '48') return 48;
  if (header === '49') return 49;
  if (header === '50') return 50;
  if (header === '51') return 51;
  if (header === '52') return 52;
  if (header === '53') return 53;
  if (header === '54') return 54;
  if (header === '55') return 55;
  if (header === '56') return 56;
  if (header === '57') return 57;
  if (header === '58') return 58;
  if (header === '59') return 59;
  throw failure('presentation_capability_version_unsupported', 406);
}
export function presentationCapabilitiesForVersion(requestedVersion) {
  return contracts[version(requestedVersion)];
}

// Validate an already parsed, bounded payload. HTTP status, redirects, content
// type, response size, trusted origin and authentication stay with the caller.
export function validatePresentationCapabilities(value, { expectedVersion } = {}) {
  if (expectedVersion !== undefined) version(expectedVersion);
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) invalid();
  const names = Object.getOwnPropertyNames(value);
  if (Object.getOwnPropertySymbols(value).length || names.length !== Object.keys(value).length
    || names.some(name => !Object.hasOwn(Object.getOwnPropertyDescriptor(value, name), 'value'))) invalid();
  const contract = presentationCapabilitiesForVersion(value.schemaVersion);
  if (expectedVersion !== undefined && value.schemaVersion !== expectedVersion) invalid();
  const keys = Object.keys(contract);
  if (names.length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) invalid();
  if (!Array.isArray(value.registeredDealerIds) || Object.getPrototypeOf(value.registeredDealerIds) !== Array.prototype
    || value.registeredDealerIds.length !== 1 || Object.keys(value.registeredDealerIds).join(',') !== '0'
    || Object.getOwnPropertyNames(value.registeredDealerIds).sort().join(',') !== '0,length'
    || Object.getOwnPropertySymbols(value.registeredDealerIds).length
    || !Object.hasOwn(Object.getOwnPropertyDescriptor(value.registeredDealerIds, '0'), 'value')
    || value.registeredDealerIds[0] !== 'nora') invalid();
  for (const key of keys) if (key !== 'registeredDealerIds' && value[key] !== contract[key]) invalid();
  // Return immutable server-authored feature metadata, never caller-owned data.
  // The legacy Nora list is not the saved/frozen registry authority for v3.
  return contract;
}
