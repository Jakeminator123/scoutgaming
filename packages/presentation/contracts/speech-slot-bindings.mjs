import { isDealerId } from './dealer-identity.mjs';
import { SPEECH_LINES } from './speech-lines.mjs';
import { normalizeRecordedSpeech, recordedSpeechForVideo } from './recorded-speech.mjs';
import { BUDGET_LINE_ID } from './budget-line.mjs';

// A slot standard is an explicit project variant, never an inventory search.
// The three dedicated events keep their existing standard IDs and limits.
const dedicated = new Set(['goodluck', 'insurance', 'double']);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const fail = () => { throw Object.assign(Error('invalid_speech_slot_binding'), { code: 'invalid_speech_slot_binding' }); };
// The catalogue's lines and the shared table's line for a spent speech budget (budget-line.mjs).
export const SPEECH_SLOT_IDS = Object.freeze([...Object.keys(SPEECH_LINES), BUDGET_LINE_ID]);
export const OTHER_SPEECH_SLOT_IDS = Object.freeze(SPEECH_SLOT_IDS.filter(id => !dedicated.has(id)));
export function speechSlotEventId(situation) {
  if (!SPEECH_SLOT_IDS.includes(situation)) fail();
  return dedicated.has(situation) ? `speak.${situation}` : 'speak.other';
}
export function speechSlotVariantId(dealerId, eventId, situation) {
  if (!isDealerId(dealerId) || speechSlotEventId(situation) !== eventId) fail();
  return `${dealerId}.${eventId}.${eventId === 'speak.other' ? `slot-${situation}` : 'standard'}`;
}

// Reserved names cannot be repurposed as ordinary alternatives or move between
// rows. All other pre-existing variant IDs retain their original meaning.
export function speechSlotSituation(line, variant) {
  if (typeof variant?.id !== 'string' || !variant.id.includes('.slot-')) return null;
  const situation = variant.id.slice(variant.id.lastIndexOf('.slot-') + 6);
  if (line?.eventId !== 'speak.other' || variant.id !== speechSlotVariantId(line.dealerId, line.eventId, situation)) fail();
  return situation;
}
export function validateSpeechSlotLine(line) {
  const ids = new Set(), videos = new Set();
  for (const variant of line.variants) {
    if (ids.has(variant.id)) fail();
    ids.add(variant.id);
    if (!speechSlotSituation(line, variant)) continue;
    if (!uuid(variant.videoGenerationId) || videos.has(variant.videoGenerationId)
      || variant.priority !== 0 || !Array.isArray(variant.triggerIds) || variant.triggerIds.length
      || !variant.selection || ['rules', 'model', 'random'].some(key => variant.selection[key] !== false)) fail();
    videos.add(variant.videoGenerationId);
  }
  if (line.eventId === 'speak.other' && line.variants.filter(variant => variant.id !== line.baselineVariantId && !speechSlotSituation(line, variant)).length > 4) fail();
  return line;
}
export function speechSlotStandard(project, dealerId, eventId, situation) {
  const id = speechSlotVariantId(dealerId, eventId, situation);
  const lines = project.lines.filter(line => line.dealerId === dealerId && line.eventId === eventId);
  if (!lines.length) return null;
  if (lines.length !== 1) fail();
  validateSpeechSlotLine(lines[0]);
  return lines[0].variants.find(variant => variant.id === id && variant.videoGenerationId !== null) ?? null;
}
export function bindSpeechSlotStandard(project, { dealerId, eventId, situation, videoId }) {
  const id = speechSlotVariantId(dealerId, eventId, situation);
  if (videoId !== null && !uuid(videoId)) fail();
  const next = structuredClone(project), lines = next.lines.filter(line => line.dealerId === dealerId && line.eventId === eventId);
  if (lines.length !== 1 || !next.dealers.some(dealer => dealer.id === dealerId)) fail();
  const line = validateSpeechSlotLine(lines[0]);
  const baseline = line.variants.find(variant => variant.id === line.baselineVariantId);
  if (line.baselineVariantId !== `${dealerId}.${eventId}.standard` || !baseline) fail();
  // A malformed or duplicate reserved ID must not be silently overwritten.
  for (const other of next.lines) for (const variant of other.variants) {
    if (other !== line && variant.id === id) fail();
    if (videoId !== null && variant.id !== id && speechSlotSituation(other, variant) && variant.videoGenerationId === videoId) fail();
  }
  if (eventId !== 'speak.other') baseline.videoGenerationId = videoId;
  else if (videoId === null) line.variants = line.variants.filter(variant => variant.id !== id);
  else {
    const existing = line.variants.find(variant => variant.id === id);
    if (existing) existing.videoGenerationId = videoId;
    else line.variants.push({ id, label: situation, priority: 0, triggerIds: [], assetId: baseline.assetId,
      videoGenerationId: videoId, selection: { rules: false, model: false, random: false } });
  }
  validateSpeechSlotLine(line);
  return next;
}

// A silent gesture (classification.silentGesture, capability v45) fills an exact
// speech slot instead of an approved take: no recorded speech, no sound and no line
// review. Its slot is the record's own eventId/situation, so a gesture reused in
// several slots is one record per slot. Publication checks that it has no audio.
export function silentGestureForVideo(video, { dealerId, lineId } = {}) {
  try {
    const metadata = video?.classification;
    return Boolean(metadata?.silentGesture === true && isDealerId(dealerId) && metadata.eventId === speechSlotEventId(lineId)
      && typeof video.sha256 === 'string' && /^[a-f0-9]{64}$/.test(video.sha256)
      && video.available !== false && video.archived !== true && metadata.archived !== true && !video.deletion
      && (video.contentType === undefined || ['video/mp4', 'video/webm'].includes(video.contentType))
      && metadata.kind === 'speech' && metadata.dealerId === dealerId && metadata.situation === lineId
      && metadata.mediaType === undefined && metadata.game !== 'roulette'
      && video.recordedSpeech === undefined && metadata.recordedSpeech === undefined
      && [video.dealer, video.dealerId].every(owner => owner === undefined || owner === dealerId));
  } catch { return false; }
}
// Talkedjans automatik (Jakob 7 nov 2026): om en godkänd inspelad tagning tar talfackets standard. Standarden är ett
// klipp per dealer och replik, utan språk. Tagningen tar den när facket är tomt eller standarden är en tyst gest, en
// underkänd, borttagen, oläsbar eller ogiltig tagning, eller en tagning på samma språk vars källa verifierades före den
// nya (en äldre körning; en ej mätt tagning räknas som äldre). En standard på ett annat språk, en tagning från samma
// eller en nyare körning, en filmad tagning (schemaVersion 1) och ett klipp utan talkvitto som någon valt för hand står
// kvar. Svarar true när kopplingen ska göras (bindSpeechSlotStandard); videos är registrets rader.
export function recordedTakeTakesSpeechSlot(project, videos, { dealerId, videoId } = {}) {
  try {
    const take = videos.find(video => video?.id === videoId), metadata = take?.classification;
    if (!metadata || metadata.kind !== 'speech' || take.deletion) return false;
    const lineId = metadata.situation, eventId = speechSlotEventId(lineId);
    if (metadata.eventId !== eventId) return false;
    const speech = recordedSpeechForVideo(take, { dealerId, lineId, language: metadata.recordedSpeech?.language, takeId: metadata.recordedSpeech?.takeId });
    if (!speech) return false;
    const current = speechSlotStandard(project, dealerId, eventId, lineId)?.videoGenerationId ?? null;
    if (current === videoId) return false;
    const held = current ? videos.find(video => video?.id === current) : null;
    if (!held || held.deletion || held.available === false || held.archived === true || held.classification?.archived === true) return true;
    if (silentGestureForVideo(held, { dealerId, lineId })) return true;
    if (held.classification?.recordedSpeech === undefined) return false;
    let theirs;
    try { theirs = normalizeRecordedSpeech(held.classification.recordedSpeech, { dealerId, lineId, videoSha256: held.sha256 }); } catch { return true; }
    if (theirs.review.status === 'rejected') return true;
    if (theirs.language !== speech.language || theirs.schemaVersion !== 2 || speech.schemaVersion !== 2) return false;
    if (theirs.source.status !== 'verified-embedded-av') return true;
    return Date.parse(speech.source.at) > Date.parse(theirs.source.at);
  } catch { return false; }
}

// A published speech-slot record: an approved exact take of the room's language,
// or a silent gesture. Never a search, a translation or another slot's clip.
export function speechSlotClipAdmitted(video, { dealerId, language, lineId, takeId }) {
  return recordedSpeechForVideo(video, { dealerId, language, lineId, takeId }) !== null || silentGestureForVideo(video, { dealerId, lineId });
}

// This validates declared ownership and the recorded tuple, not audiovisual
// acceptance. Pending/rejected takes still cannot pass the playback review gate.
export function speechSlotVideoFits(video, { dealerId, eventId, situation, requireRecordedSpeech = false }) {
  try {
    speechSlotVariantId(dealerId, eventId, situation);
    const metadata = video?.classification;
    if (!metadata || video.available !== true || video.deletion || video.archived === true || metadata.archived === true
      || metadata.dealerId !== dealerId || metadata.eventId !== eventId || metadata.situation !== situation
      || metadata.kind !== 'speech' || ['audio', 'image'].includes(metadata.mediaType) || metadata.game === 'roulette'
      || [video.dealer, video.dealerId].some(owner => owner !== undefined && owner !== dealerId)
      || video.contentType !== undefined && !['video/mp4', 'video/webm'].includes(video.contentType)
      || typeof video.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(video.sha256)) return false;
    // A silent gesture (v45) stands in for the recorded take an exact slot requires.
    if (requireRecordedSpeech && metadata.recordedSpeech === undefined && video.recordedSpeech === undefined
      && !silentGestureForVideo(video, { dealerId, lineId: situation })) return false;
    const tuple = value => normalizeRecordedSpeech(value, { dealerId, lineId: situation, videoSha256: video.sha256 });
    if (metadata.recordedSpeech !== undefined) tuple(metadata.recordedSpeech);
    if (video.recordedSpeech !== undefined) {
      const checked = tuple(video.recordedSpeech);
      if (metadata.recordedSpeech !== undefined && JSON.stringify(checked) !== JSON.stringify(tuple(metadata.recordedSpeech))) return false;
    }
    return true;
  } catch { return false; }
}
