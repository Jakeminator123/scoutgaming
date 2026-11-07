import {isSceneTransitionDealerPlane,isSceneTransitionEvent} from './scene-transitions.mjs';
// These fields expand the shared strict StudioMediaRecord, not just the UI.
// All readers must support them before a native writer registers the record.
export function extendedDealerMediaFeatures(metadata) {
  const object=metadata!==null&&typeof metadata==='object'&&!Array.isArray(metadata);
  const roulette=Boolean(object&&(metadata.eventId?.startsWith?.('roulette.')||['game','action'].some(key=>Object.hasOwn(metadata,key))));
  const poses=Boolean(object&&['startPose','endPose'].some(key=>Object.hasOwn(metadata,key)));
  return {
    recordedSpeech:Boolean(object&&Object.hasOwn(metadata,'recordedSpeech')),
    // Presence selects compatibility before the strict media validator runs.
    // A partial or invalid declaration cannot fall back to the v1 speech gate.
    recordedEmbeddedAv:Boolean(object&&(metadata.recordedSpeech?.schemaVersion===2
      ||metadata.recordedSpeech?.sourceKind==='embedded-mp4-av')),
    mediaAlpha:Boolean(object&&(metadata.mediaType==='image'||metadata.compositing?.mode==='alpha')),
    rouletteMedia:roulette,
    // A declared VILA/REDO hand chain on a blackjack clip (capability v22).
    // Pose fields on a roulette-marked record remain roulette media.
    clipPoses:poses&&!roulette,
    // A measured per-clip placement on the reference plane (capability v44).
    dealerSourceFit:Boolean(object&&Object.hasOwn(metadata,'sourceFit')),
    // A silent gesture in an exact speech slot (capability v45).
    silentGesture:Boolean(object&&Object.hasOwn(metadata,'silentGesture')),
    // Dealer kommer in / går ut: a full-scene clip in the transition.scene slot (capability v46).
    sceneTransition:Boolean(object&&isSceneTransitionEvent(metadata.eventId)),
    // The same slot as a dealer-plane clip with a green key (capability v54).
    sceneTransitionDealerPlane:Boolean(object&&isSceneTransitionEvent(metadata.eventId)&&isSceneTransitionDealerPlane(metadata.compositing)),
  };
}
