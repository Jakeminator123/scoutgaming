import { assertMovingSpeechSource } from './moving-speech-bank.mjs';

const changed = cause => Object.assign(Error('moving_speech_publication_changed'), { code: 'moving_speech_publication_changed', ...(cause ? { cause } : {}) });

// The bank's clips as the media registry has them now: each one present once, this dealer's, with the bank's bytes.
function bankRecords(mediaRows, bank) {
  return bank.sourceSet.clips.map(clip => {
    const matches = mediaRows.filter(row => row.id === clip.videoId), saved = matches[0];
    if (matches.length !== 1 || !saved?.record) throw Error('moving_speech_bank_source_missing');
    const record = { ...saved.record, revision: saved.revision };
    assertMovingSpeechSource({ ...record, dealer: record.classification?.dealerId, available: true, storage: 'private-blob', bytes: record.size }, bank.sourceSet.dealerId, clip);
    return record;
  });
}
const mediaReferences = records => records.map(row => ({ id: row.id, pathname: row.pathname, revision: row.revision, sha256: row.sha256 }));

/** A preload's evidence (10 Nov 2026, moving-speech-runtime.mjs preload): the bank's own sources in the media
 * registry and the project's revision, without any table's publication. A preload says nothing and shows nothing; the
 * question that takes it over reads its own publication (movingPublicationEvidence) and must find the same revision
 * and the same references. mediaRows as below. */
export function movingBankEvidence({ projectRevision }, mediaRows, bank) {
  if (projectRevision == null) throw changed();
  return { projectRevision, mediaReferences: mediaReferences(bankRecords(mediaRows, bank)) };
}

/** The bank's own sources in the media registry against one frozen publication: the clip the answer
 * starts from must be published with the same bytes. Solo and shared-room answers use the same check.
 * mediaRows are {id, revision, record} rows for exactly the bank's clips. */
export function movingPublicationEvidence({ frozenContext, projectRevision, publicVideo = null }, mediaRows, mediaId, bank) {
  const records = bankRecords(mediaRows, bank);
  const record = records.find(row => row.id === mediaId);
  const published = frozenContext?.records?.find(row => row.id === mediaId);
  if (!record || projectRevision == null || frozenContext.schemaVersion !== 3 || !published || published.sha256 !== record.sha256
    || published.pathname !== record.pathname || published.size !== record.size) throw changed();
  return { frozenContext, ...(publicVideo ? { publicVideo } : {}), projectRevision, record, mediaReferences: mediaReferences(records) };
}

/** Rörligt tal vid delat bord (8 Nov 2026): one answer's own evidence reader, handed to the moving runtime
 * through forContext. The room's published presentation is captured at admission (capture: the room window's
 * config, its frozen context and project revision from one snapshot) and kept only once a capture succeeded:
 * a failed or aborted capture is read again by the next call (a prewarm and its prepare share this reader).
 * Every later check asks whether the window still names that config (unchanged: one cheap read) and, as solo
 * does, reads the project's revision and the bank's registry rows again, so a retired dealer or an archived bank
 * clip stops the answer. Each call checks its own mediaId and bank. Any failure on this path is
 * moving_speech_publication_changed; an abort stays an abort. */
export function createRoomSpeechEvidence({ capture, unchanged, readMedia, readProjectRevision } = {}) {
  if (![capture, unchanged, readMedia, readProjectRevision].every(fn => typeof fn === 'function')) throw TypeError('Room speech evidence ports required');
  let captured = null;
  return async (mediaId, bank, { signal } = {}) => {
    try {
      let publication = captured, projectRevision;
      if (publication) {
        if (await unchanged(publication.configVersion, { signal }) !== true) throw changed();
        signal?.throwIfAborted();
        projectRevision = await readProjectRevision({ signal });
      } else {
        publication = await capture({ signal });
        projectRevision = publication.projectRevision;
      }
      signal?.throwIfAborted();
      const rows = await readMedia(bank, { signal }); signal?.throwIfAborted();
      const evidence = movingPublicationEvidence({ ...publication, projectRevision }, rows, mediaId, bank);
      captured ??= publication;
      return evidence;
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error;
      throw error?.code === 'moving_speech_publication_changed' ? error : changed(error);
    }
  };
}

/** query(text, values) with an answer's signal: nothing is sent once the answer is aborted, and a result that
 * arrives after the abort is dropped. The database bounds a query already in flight (statement_timeout). */
export function createSignalledQuery(query) {
  if (typeof query !== 'function') throw TypeError('Query port required');
  return async (text, values, { signal } = {}) => {
    signal?.throwIfAborted();
    const result = await query(text, values);
    signal?.throwIfAborted();
    return result;
  };
}
