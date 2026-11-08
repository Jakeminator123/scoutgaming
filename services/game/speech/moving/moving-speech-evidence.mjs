import { assertMovingSpeechSource } from './moving-speech-bank.mjs';

const changed = cause => Object.assign(Error('moving_speech_publication_changed'), { code: 'moving_speech_publication_changed', ...(cause ? { cause } : {}) });

/** The bank's own sources in the media registry against one frozen publication: the clip the answer
 * starts from must be published with the same bytes. Solo and shared-room answers use the same check.
 * mediaRows are {id, revision, record} rows for exactly the bank's clips. */
export function movingPublicationEvidence({ frozenContext, projectRevision, publicVideo = null }, mediaRows, mediaId, bank) {
  const records = bank.sourceSet.clips.map(clip => {
    const matches = mediaRows.filter(row => row.id === clip.videoId), saved = matches[0];
    if (matches.length !== 1 || !saved?.record) throw Error('moving_speech_bank_source_missing');
    const record = { ...saved.record, revision: saved.revision };
    assertMovingSpeechSource({ ...record, dealer: record.classification?.dealerId, available: true, storage: 'private-blob', bytes: record.size }, bank.sourceSet.dealerId, clip);
    return record;
  });
  const record = records.find(row => row.id === mediaId);
  const published = frozenContext?.records?.find(row => row.id === mediaId);
  if (!record || projectRevision == null || frozenContext.schemaVersion !== 3 || !published || published.sha256 !== record.sha256
    || published.pathname !== record.pathname || published.size !== record.size) throw changed();
  return { frozenContext, ...(publicVideo ? { publicVideo } : {}), projectRevision, record,
    mediaReferences: records.map(row => ({ id: row.id, pathname: row.pathname, revision: row.revision, sha256: row.sha256 })) };
}

/** Rörligt tal vid delat bord (8 Nov 2026): one answer's own evidence reader, handed to the moving runtime
 * through forContext. The room's published presentation is captured once, at admission (capture: the room
 * window's config, its frozen context and project revision from one snapshot); every later freshness check
 * only asks whether the window still names that config (unchanged: one cheap read). Any failure on this path
 * is moving_speech_publication_changed; an abort stays an abort. */
export function createRoomSpeechEvidence({ capture, unchanged, readMedia } = {}) {
  if (![capture, unchanged, readMedia].every(fn => typeof fn === 'function')) throw TypeError('Room speech evidence ports required');
  let first = null;
  return async (mediaId, bank, { signal } = {}) => {
    const admission = first === null;
    first ??= (async () => {
      const publication = await capture({ signal }); signal?.throwIfAborted();
      const rows = await readMedia(bank, { signal }); signal?.throwIfAborted();
      return { configVersion: publication.configVersion, evidence: movingPublicationEvidence(publication, rows, mediaId, bank) };
    })();
    try {
      const { configVersion, evidence } = await first;
      if (!admission && await unchanged(configVersion, { signal }) !== true) throw changed();
      signal?.throwIfAborted();
      return evidence;
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error;
      throw error?.code === 'moving_speech_publication_changed' ? error : changed(error);
    }
  };
}
