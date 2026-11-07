import { randomUUID } from 'node:crypto';
import { planFilmedDealSequence, orderFilmedPresentationEvents } from '../../../packages/presentation/runtime/filmed-deal-sequence.mjs';
import { registeredFilmedProfile } from '../public/dealer-filmed-profiles.mjs';
import { transitionClipsForDealer } from '../../../packages/presentation/runtime/shoe-transitions.mjs';
import { applyFilmedChoices } from '../../../packages/presentation/contracts/native-room-filmed-choices.mjs';

// Only explicit, saved media bindings can opt into a source-film sequence. The
// caller supplies committed server events and its already authorized inventory.
// profile: the dealer's landings from the caller's frozen context (or Admin's saved project); the code
// register is only the default for a caller that has none (the code dealer dragan keeps its profile; PAOW is a
// film bank and the inherited reserve, never a dealer).
export function filmedDealSelection({project,inventory,dealerId,sourceEvent,published,shoeTransitions=false,profile=registeredFilmedProfile(dealerId),variants=[],filmedChoices=[],planningInventory}) {
  if(!profile||!['deal','reveal'].includes(sourceEvent?.type))return null;
  const refs=new Set(project.lines.filter(line=>line.dealerId===dealerId).flatMap(line=>line.variants.map(row=>row.videoGenerationId)).filter(Boolean));
  const ownInventory={...inventory,videos:inventory.videos.filter(row=>refs.has(row.id))};
  const hashes=new Set([profile,...variants.map(row=>row.profile)].flatMap(row=>row.takes.map(take=>take.sha256)));
  if(!ownInventory.videos.some(video=>video.classification?.dealerId===dealerId&&hashes.has(video.sha256)))return null;
  const reserve=sequenceReason=>({video:null,filmedTake:null,result:{videoGenerationId:null,provider:'filmed-deal-sequence',
    decision:{requestId:randomUUID(),sourceEvent,media:{familyId:null,
      reason:sourceEvent.type==='deal'?'position_clip_missing':'frozen_clip_missing',sequenceReason,profileId:profile.id}}}});
  const transitions=shoeTransitions===true?transitionClipsForDealer(project,ownInventory,dealerId):{};
  const baseline=planFilmedDealSequence({profile,events:orderFilmedPresentationEvents(published),
    inventory:filmedChoices?.length&&planningInventory?planningInventory:ownInventory,dealerId,transitions});
  const plan=applyFilmedChoices({plan:baseline,profile,variants,events:published,inventory:ownInventory,dealerId,choices:filmedChoices});
  if(!plan.complete)return reserve(plan.reason);
  const step=plan.steps.find(row=>row.type===sourceEvent.type&&row.shoeDraw===sourceEvent.shoeDraw&&row.to===sourceEvent.to&&(row.to==='dealer'||row.box===sourceEvent.box));
  if(!step)return reserve('committed_event_missing');
  const video=ownInventory.videos.find(row=>row.id===step.videoId&&row.sha256===step.sha256);
  if(!video)return reserve('exact_video_missing');
  const profileId=step.profileId??plan.profileId;
  return {video,filmedTake:{profileId,takeKey:step.takeKey},
    transitions:{before:step.beforeVideoId?transitions.toShoe:null,after:step.afterVideoId?transitions.fromShoe:null},
    result:{videoGenerationId:video.id,provider:'filmed-deal-sequence',decision:{requestId:randomUUID(),sourceEvent,
      media:{familyId:null,reason:'filmed_deal_sequence',profileId,takeKey:step.takeKey}}}};
}
