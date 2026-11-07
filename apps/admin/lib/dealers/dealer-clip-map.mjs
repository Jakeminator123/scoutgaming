// Klippkartan som läsbar export: one row per active blackjack clip of a dealer,
// in the clip map's own words (fack, klippnamn, variant, längd, passning,
// körregel, beskrivning och taggar). Read-only projection of the saved project
// draft and the media registry: no URL, path, Blob key, hash or bytes, and
// nothing here binds, publishes or plays a clip. The snabb chain's robot import (services/studio-worker) reads it.
import { dealerMediaSlots, mediaUsage } from './dealer-media-library.mjs';
import { DEALER_IMPORT_GROUPS, slotPresentation, supportedDealerImportSlots, dealerSlotStandard } from './dealer-import-catalog.mjs';
import { registeredDealerIds } from '../../../../packages/presentation/contracts/dealer-identity.mjs';
import { describeClipFit } from '../../../../packages/presentation/contracts/clip-fit-status.mjs';
import { selectionFor } from '../../../../packages/presentation/contracts/video-intake.mjs';
import { clipDirectionTags, clipDurationRanks } from '../../../../packages/presentation/contracts/clip-direction.mjs';

const text = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
const POSES = new Set(['VILA', 'REDO']);
const ROTATION_POSES = { rest: 'VILA', clasped: 'knäppta händer' };

function slotsFor(project) {
  const groups = new Map(DEALER_IMPORT_GROUPS.map(row => [row.id, row.title]));
  return supportedDealerImportSlots(project, dealerMediaSlots(project)).map(slot => {
    const shown = slotPresentation(slot);
    return { ...slot, ...shown, groupName: groups.get(shown.group) ?? '' };
  });
}
// Speltid: the server-measured grid when present, otherwise the körregel's saved length.
function timing(record, savedMs) {
  const video = record.mediaTiming?.video;
  if (Number.isSafeInteger(video?.frameCount) && Number.isFinite(video?.fps) && Number.isSafeInteger(record.mediaTiming.endUs))
    return { durationMs: Math.round(record.mediaTiming.endUs / 1000), frames: video.frameCount, fps: video.fps, measured: true };
  return { durationMs: Number.isSafeInteger(savedMs) ? savedMs : null, frames: null, fps: null, measured: false };
}
// Declared poses win; a rotation row says rest/clasped; otherwise the slot template, marked as such.
function poseOf(metadata, rotation, slot) {
  if (rotation) return { start: ROTATION_POSES[rotation.from] ?? rotation.from, end: ROTATION_POSES[rotation.to] ?? rotation.to, template: false };
  if (POSES.has(metadata.startPose) || POSES.has(metadata.endPose))
    return { start: POSES.has(metadata.startPose) ? metadata.startPose : null, end: POSES.has(metadata.endPose) ? metadata.endPose : null, template: false };
  return slot.start || slot.end ? { start: slot.start ?? null, end: slot.end ?? null, template: true } : null;
}
function speechOf(metadata) {
  const speech = metadata.recordedSpeech;
  if (!speech || typeof speech !== 'object') return null;
  return { line: text(speech.lineId, 40), language: text(speech.language, 8), text: text(speech.exactText, 240), review: text(speech.review?.status, 16) || null };
}

/**
 * The clip map for every registered dealer, or for one dealer. `records` are
 * media-registry rows ({id, classification, mediaTiming, deletion}). Archived,
 * deleted, image and roulette entries are not part of the blackjack clip map.
 */
export function dealerClipMap(project, records, { dealerId = null } = {}) {
  const active = registeredDealerIds(project);
  const dealers = project.dealers.filter(row => active.has(row.id) && (dealerId === null || row.id === dealerId)).map(row => ({ id: row.id, label: row.label || row.id }));
  const wanted = new Map(dealers.map(row => [row.id, row]));
  const slots = slotsFor(project), rows = [], facts = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    const metadata = record?.classification;
    if (!metadata || !wanted.has(metadata.dealerId) || metadata.archived || record.deletion || metadata.mediaType === 'image') continue;
    const idle = metadata.eventId === 'idle.ready';
    const slot = slots.find(row => row.eventId === metadata.eventId && (idle || row.situation === (metadata.situation ?? '')));
    if (!slot) continue;
    const owner = metadata.dealerId;
    const policy = idle ? project.dealerIdlePolicies?.find(row => row.dealerId === owner)?.policy ?? null : null;
    const base = policy?.base?.find(row => row.videoId === record.id) ?? null;
    const behaviour = policy?.variants?.find(row => row.videoId === record.id) ?? null;
    const rotation = policy?.rotation?.clips?.find(row => row.videoId === record.id) ?? null;
    const line = project.lines?.find(row => row.dealerId === owner && row.eventId === slot.eventId);
    const binding = line?.variants?.find(row => row.videoGenerationId === record.id) ?? null;
    const grundloop = Boolean(base) || (idle && !policy && Boolean(binding) && binding.id === line.baselineVariantId);
    const standard = grundloop || (!idle && (dealerSlotStandard(project, owner, slot) === record.id || binding?.id === line?.baselineVariantId));
    const selection = binding && binding.id !== line.baselineVariantId ? selectionFor(binding) : null;
    const fit = describeClipFit(record, { isBase: Boolean(base) && policy.base[0].videoId === record.id });
    facts.set(record.id, { standard, grundloop, variant: !standard && Boolean(binding || behaviour), rotation, use: behaviour?.use ?? null, selection });
    rows.push({
      id: record.id, dealerId: owner, dealer: wanted.get(owner).label,
      name: text(project.clipLabels?.[record.id] || metadata.label || record.id, 120),
      slot: slot.id, slotName: text(slot.caption, 80), group: slot.group ?? null, groupName: slot.groupName,
      // The slot standard is named as such; otherwise the clip map's own usage words.
      use: grundloop ? 'Grundloop' : standard ? 'Standard i utkastet' : mediaUsage(project, { id: record.id, familyId: metadata.familyId, role: metadata.role }, owner),
      standard, variantId: binding?.id ?? null,
      choice: selection ? { rules: selection.rules === true, openclaw: selection.model === true, random: selection.random === true } : null,
      rule: base || behaviour || rotation ? { use: base ? 'base' : behaviour?.use ?? null, phase: rotation?.phase ?? null, calm: rotation?.calm ?? null,
        headMove: rotation?.head ?? null, weight: rotation?.weight ?? base?.weight ?? null } : null,
      description: text(behaviour?.description?.trim() ?? '', 80),
      ...timing(record, base?.durationMs ?? behaviour?.durationMs),
      pose: poseOf(metadata, rotation, slot), fit: { state: fit.state, summary: text(fit.summary, 160) },
      speech: speechOf(metadata),
    });
  }
  const ranks = clipDurationRanks(rows);
  for (const row of rows) row.tags = clipDirectionTags({ ...facts.get(row.id), durationRank: ranks.get(row.id) ?? null });
  rows.sort((a, b) => a.dealerId.localeCompare(b.dealerId) || a.slot.localeCompare(b.slot) || Number(b.standard) - Number(a.standard)
    || a.name.localeCompare(b.name, 'sv') || a.id.localeCompare(b.id));
  return { dealers, clips: rows };
}
