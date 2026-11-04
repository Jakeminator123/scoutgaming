import { videoFitsLine } from '../contracts/video-intake.mjs';

const SITUATIONS = Object.freeze({ toShoe: 'to-shoe', fromShoe: 'from-shoe' });

/** The exact saved standard of one transition slot (`<dealer>.<eventId>.slot.<situation>`), or null.
 * Shared by the shoe transitions and Dealer kommer in / går ut. Respects the saved slot standard,
 * including the original legacy baseline when no slot standard exists. Merely uploading an
 * alternative never changes a published sequence, and a bound clip that no longer fits its slot
 * yields null rather than a neighbour. */
export function slotStandardVideo(project, inventory, dealerId, eventId, situation) {
  const line = project?.lines?.find(row => row.dealerId === dealerId && row.eventId === eventId);
  if (!line) return null;
  const matches = video => {
    const metadata = video?.classification;
    if (!metadata || video.available !== true || metadata.archived === true || metadata.mediaType === 'audio') return false;
    if (metadata.dealerId !== dealerId || metadata.eventId !== eventId || metadata.situation !== situation) return false;
    return videoFitsLine(video, dealerId, eventId);
  };
  for (const id of [`${dealerId}.${eventId}.slot.${situation}`, line.baselineVariantId]) {
    const variant = line.variants.find(row => row.id === id);
    const video = inventory?.videos?.find(row => row.id === variant?.videoGenerationId);
    if (id !== line.baselineVariantId && variant?.videoGenerationId) return video && matches(video) ? video : null;
    if (video && matches(video)) return video;
  }
  return null;
}

// Exact saved standards only. The filmed planner owns their pose boundaries.
export function transitionClipsForDealer(project, inventory, dealerId) {
  if (!project || typeof dealerId !== 'string' || !dealerId) return { toShoe: null, fromShoe: null };
  return {
    toShoe: slotStandardVideo(project, inventory, dealerId, 'transition.shoe', SITUATIONS.toShoe),
    fromShoe: slotStandardVideo(project, inventory, dealerId, 'transition.shoe', SITUATIONS.fromShoe),
  };
}
