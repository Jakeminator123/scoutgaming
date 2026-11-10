// The voice that made a recorded speech take, read from the take's note (classification.notes). This follows
// notesVoice in services/studio-worker/tools/tal-upload.mjs, whose takeNotes writes the note when the speech chain
// uploads a take. Admin may not import from services/studio-worker (tools/check-admin-imports.mjs), so the pattern is
// repeated here; apps/admin/test/admin/dealer-tal.test.mjs round-trips a note written by takeNotes to keep the two equal.
const NOTES = /^Bakat tal \(ElevenLabs \+ MuseTalk, moving-gpu-worker\) · röst ([a-z0-9-]+) ([A-Za-z0-9_-]+)(?: ([A-Za-z0-9_.-]+))?: "/;

/** {provider, voiceId, modelId?} from a note that takeNotes wrote; null for an older note without a voice or any other text. */
export function takeNotesVoice(notes) {
  const match = NOTES.exec(typeof notes === 'string' ? notes : '');
  return match ? { provider: match[1], voiceId: match[2], ...(match[3] ? { modelId: match[3] } : {}) } : null;
}

/** Same voice: same provider and voice id. The model is not part of the voice; an unknown voice is never the same. */
export function sameVoice(a, b) {
  return Boolean(a?.provider && a?.voiceId && a.provider === b?.provider && a.voiceId === b?.voiceId);
}
