import { createHash } from 'node:crypto';
import { decisionCatalog } from './presentation-selection.mjs';
import { prepareDecision, finalizeDecision } from '../../../packages/director/engine.mjs';
import { videoFitsEvent } from '../../../packages/presentation/contracts/video-intake.mjs';
import { nativeRoomFilmedPlanning } from '../../../packages/presentation/contracts/native-room-filmed-planning.mjs';
import { applyFilmedChoices } from '../../../packages/presentation/contracts/native-room-filmed-choices.mjs';
import { planFilmedDealSequence, orderFilmedPresentationEvents } from '../../../packages/presentation/runtime/filmed-deal-sequence.mjs';

// Reuse the existing local rule evaluator. No provider call, random choice or
// conversation-history read is allowed inside the game transaction. Rules and
// OpenClaw (active, a superset of rules) apply it; other published selection
// modes keep their standard and leave the condition pending.
export function selectPendingFilmedVariant({ material, events, project, inventory, context, evidence, mode = 'off' } = {}) {
  if (!['rules', 'active'].includes(mode) || !Array.isArray(events) || !Array.isArray(inventory?.videos) || !evidence?.eventId) return null;
  try {
    const planning = nativeRoomFilmedPlanning(material);
    if (!planning?.variants?.length) return null;
    const plan = planFilmedDealSequence({ ...planning, events: orderFilmedPresentationEvents(events) });
    if (!plan.complete) return null;
    const catalogue = decisionCatalog(project, planning.dealerId, 'rules');
    const present = (id, sha256) => inventory.videos.find(video => video.id === id && video.sha256 === sha256
      && video.available === true && video.classification?.dealerId === planning.dealerId
      && video.classification.archived !== true && video.classification.game !== 'roulette'
      && !['audio', 'image'].includes(video.classification.mediaType));
    for (const step of plan.steps) {
      if (step.type !== 'deal' || step.to !== 'box') continue;
      const eventIndex = events.findIndex(event => event.type === step.type && event.shoeDraw === step.shoeDraw
        && event.to === 'box' && event.box === step.box), event = events[eventIndex];
      const baseTake = planning.profile.takes.find(take => take.key === step.takeKey);
      const input = { requestId: createHash('sha256').update(JSON.stringify([evidence.eventId, material.revision, step.shoeDraw])).digest('hex'),
        event, context, mode: 'active' };
      const initial = prepareDecision(catalogue, input);
      const line = project.lines.find(row => row.dealerId === planning.dealerId && row.eventId === initial.node.id);
      if (!line) continue;
      const candidates = new Map();
      for (const variant of planning.variants) {
        const authored = line.variants.find(row => row.id === variant.id && row.id !== line.baselineVariantId);
        // Only an alternative explicitly linked to this acknowledged condition
        // may consume it; an unrelated unconditional rule must not spend it.
        if (!authored?.triggerIds.some(id => evidence.triggerIds.includes(id))) continue;
        const take = variant.profile.takes.find(row => row.target === String(step.box + 1) && row.variant === baseTake.variant
          && row.startPose === baseTake.startPose && row.endPose === baseTake.endPose && row.sha256 !== baseTake.sha256);
        const video = take && present(authored.videoGenerationId, take.sha256);
        if (!video || !videoFitsEvent(video, event)) continue;
        candidates.set(variant.id, { eventIndex, type: 'deal', shoeDraw: step.shoeDraw, box: step.box,
          variantId: variant.id, profileId: variant.profile.id, takeKey: take.key, id: video.id, sha256: video.sha256 });
      }
      if (!candidates.size) continue;
      const filtered = structuredClone(catalogue);
      const node = filtered.events.find(row => row.id === initial.node.id);
      node.variants = node.variants.filter(row => row.id === node.baselineVariantId || candidates.has(row.id));
      filtered.revision = 'available-' + createHash('sha256').update(JSON.stringify(filtered.events)).digest('hex');
      const prepared = prepareDecision(filtered, input);
      const result = finalizeDecision(prepared, { requestId: prepared.requestId, catalogRevision: prepared.catalogRevision,
        variantId: prepared.eligible[0]?.id ?? null }, 'active');
      const choice = result.gate.accepted && candidates.get(result.selected.id);
      if (!choice) continue;
      const chosen = applyFilmedChoices({ ...planning, plan, events, inventory, choices: [choice] });
      const transitions = new Map(Object.values(planning.transitions).filter(Boolean).map(row => [row.id, row.sha256]));
      if (!chosen.complete || chosen.steps.some(row => !present(row.videoId, row.sha256)
        || [row.beforeVideoId, row.afterVideoId].some(id => id && !present(id, transitions.get(id))))) continue;
      return [choice];
    }
  } catch { /* An optional unavailable/invalid alternative keeps the committed standard. */ }
  return null;
}
