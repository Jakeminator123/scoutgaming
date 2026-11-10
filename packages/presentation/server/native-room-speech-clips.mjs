import { createHash } from 'node:crypto';
import { canonicalStudioJson } from '../../studio-registry/server/document-contract.mjs';
import { readPackagePresentation } from './presentation-package.mjs';
import { frozenPlaybackProject } from '../contracts/frozen-dealer-playback.mjs';
import { recordedSpeechForVideo } from '../contracts/recorded-speech.mjs';
import { normalizeMediaTiming, mediaTimingSpeechIdentity } from '../contracts/media-timing.mjs';
import { silentGestureForVideo, speechSlotClipAdmitted, speechSlotEventId, speechSlotStandard } from '../contracts/speech-slot-bindings.mjs';
import { NATIVE_ROOM_SPEECH_SLOTS } from '../contracts/native-room-game-budget.mjs';
import { isNativeRoomMaterial } from '../contracts/native-room-filmed-planning.mjs';
import { validateRoomGameMaterial } from '../contracts/room-game-config.mjs';
import { BUDGET_LINE_ID } from '../contracts/budget-line.mjs';

const hash = value => createHash('sha256').update(canonicalStudioJson(value)).digest('hex');
const sha256 = value => createHash('sha256').update(value).digest('hex');

// The config's own frozen package and native material, or null.
function frozenSpeech(pack, config) {
  if (!pack || !config || pack.operatorId !== config.operatorId || pack.revision !== config.packageRevision) return null;
  const material = validateRoomGameMaterial(config.material, { dealerId: config.material?.dealerId, language: config.language });
  if (!isNativeRoomMaterial(material)) return null;
  const presentation = readPackagePresentation(pack);
  if (presentation?.schemaVersion !== 3 || !presentation.playback || hash(presentation) !== config.presentationHash) return null;
  return { presentation, material, listed: new Map(material.media.map(ref => [ref.id, ref.sha256])) };
}
// An approved recorded take of this dealer, line and language, or a silent gesture (v45): the slot's clip.
function admittedLine(record, { dealerId, language, listed }) {
  const metadata = record?.classification;
  if (!metadata || metadata.dealerId !== dealerId || metadata.kind !== 'speech' || record.deletion || metadata.archived === true
    || listed.get(record.id) !== record.sha256 || !NATIVE_ROOM_SPEECH_SLOTS.includes(metadata.situation)) return null;
  const lineId = metadata.situation;
  if (silentGestureForVideo(record, { dealerId, lineId })) return { lineId, speech: null };
  const speech = recordedSpeechForVideo(record, { dealerId, language, lineId, takeId: metadata.recordedSpeech?.takeId });
  return speech ? { lineId, speech } : null;
}

// Each line's slot standard that this config can play: the clip POST select chooses in the 'off' mode.
function standardClips({ presentation, material: { dealerId, language }, listed }, lines = NATIVE_ROOM_SPEECH_SLOTS) {
  const project = frozenPlaybackProject(presentation.playback, { registeredDealers: presentation.registeredDealers, projectRevision: presentation.projectRevision });
  const rows = [];
  for (const lineId of lines) {
    let variant;
    try { variant = speechSlotStandard(project, dealerId, speechSlotEventId(lineId), lineId); } catch { continue; }
    const record = variant && presentation.playback.media.find(row => row.id === variant.videoGenerationId && row.classification?.dealerId === dealerId);
    if (!record || record.deletion || record.classification.archived === true || listed.get(record.id) !== record.sha256) continue;
    // A silent gesture (v45) is the slot's clip too: the client plays it without sound.
    if (!speechSlotClipAdmitted(record, { dealerId, lineId, language, takeId: record.classification.recordedSpeech?.takeId })) continue;
    rows.push({ lineId, record, silent: silentGestureForVideo(record, { dealerId, lineId }) });
  }
  return rows;
}

/** Preview 28 Oct 2026: every spoken line of a shared room waited for POST select (0.9-4.3 s) before its file was
 * even asked for. A native room's lines are its speech slot standards (native-room-game-material.mjs requires one
 * per slot): the clip select chooses for the line in the 'off' mode (selection.mjs: the slot standard for
 * speak.other, the baseline for goodluck, insurance and double), gated as an approved recorded take of this
 * dealer, line and language. Pure: the room's immutable config ({ operatorId, packageRevision, presentationHash,
 * language, material }) and the package it is bound to. Returns { [lineId]: { id, sha256 } } for each line that
 * has such a clip listed in the config's material, or null when the package is not that config's own or the
 * material is not native. Never a card, an order or a fallback search. The line for a spent speech budget
 * (budget-line.mjs) is answered the same way when the dealer has it; no plan speaks it. */
export function nativeRoomSpeechClips({ package: pack, config } = {}) {
  try {
    const frozen = frozenSpeech(pack, config);
    if (!frozen) return null;
    return Object.fromEntries(standardClips(frozen, [...NATIVE_ROOM_SPEECH_SLOTS, BUDGET_LINE_ID])
      .map(({ lineId, record }) => [lineId, { id: record.id, sha256: record.sha256 }]));
  } catch { return null; }
}

/** Plan budget (production 5 Nov 2026: a hand took about 60 s, nearly half of it the dealer resting inside the
 * frozen reserve of two longest lines and placebets per plan). The measured length in ms of each line this room
 * can speak: { [lineId]: ms }, the longest admitted clip of the line that the config's material lists (the slot
 * standard and any variant select may choose), each rounded up to whole milliseconds as the material producer
 * rounds it. A line whose standard is a silent gesture and that has no recorded take holds no plan and answers 0
 * (nativeRoomSilentLines). Pure, same inputs as nativeRoomSpeechClips; null when the package is not that config's own
 * or the material is not native. A line without a measured clip is left out, and a plan that speaks it keeps the reserve. */
export function nativeRoomSpeechDurations({ package: pack, config } = {}) {
  try {
    const frozen = frozenSpeech(pack, config);
    if (!frozen) return null;
    const { presentation, material: { dealerId, language }, listed } = frozen;
    const lengths = {}, heard = new Set();
    for (const record of presentation.playback.media) {
      const line = admittedLine(record, { dealerId, language, listed });
      if (!line || record.classification.eventId !== speechSlotEventId(line.lineId)) continue;
      let timing;
      try {
        timing = normalizeMediaTiming(record.mediaTiming, { mediaId: record.id, sha256: record.sha256, size: record.size,
          recordedSpeechIdentitySha256: line.speech ? sha256(mediaTimingSpeechIdentity(line.speech)) : null });
      } catch { continue; }
      const ms = Math.ceil(timing.endUs / 1000);
      if (Number.isSafeInteger(ms) && ms > 0) lengths[line.lineId] = Math.max(lengths[line.lineId] ?? 0, ms);
      if (line.speech) heard.add(line.lineId);
    }
    for (const { lineId, silent } of standardClips(frozen)) if (silent && !heard.has(lineId)) lengths[lineId] = 0;
    return lengths;
  } catch { return null; }
}
