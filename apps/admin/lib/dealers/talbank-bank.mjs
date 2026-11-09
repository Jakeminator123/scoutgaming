// Kontrollen av en färdig talbank innan den binds till dealern (dealers[].movingSpeech). Samma kod körs i Admins rutt
// (POST /admin-app/api/jobs/<id>/talbank, apps/admin/lib/talbank-route.mjs) och lokalt i
// `node services/studio-worker/tools/moving-bank-blob.mjs verify` (torrkörning med kvitto), så skript och Admin går samma väg.
//
// Inget tas på jobbets ord: manifestet, kvittot och arkivet läses ur privat Blob och kontrolleras mot varandra
//   - manifestet: exakt den post som ska sparas (sha256 och storlek), motorns validateMovingBankArtifacts, dealerns prefix
//   - kvittot: status prepared, samma dealer, källmängd och arkivhash, ingen visuell godkänning
//   - arkivet: sha256 och storlek räknas om på bytes
//   - källorna: varje klipp är dealerns egen publicerade media med samma bytes (motorns assertMovingSpeechSource)
// Läsarna injiceras (read: hela filen upp till en gräns, digest: sha256 och storlek strömmat); ingen nyckel passerar här.
import { createHash } from 'node:crypto';
// The manifest module, not moving-speech-bank-artifacts.mjs: that one pulls in the engine's Blob client, whose
// @vercel/blob import resolves from services/game and is not installed on Vercel, where only apps/admin's packages are.
import { validateMovingBankArtifacts } from '../../../../services/game/speech/moving/moving-speech-bank-manifest.mjs';
import { assertMovingSpeechSource } from '../../../../services/game/speech/moving/moving-speech-bank.mjs';
import { MOVING_SPEECH_MANIFEST_MAX_BYTES, validateMovingSpeechManifestRecord } from '../../../../packages/studio-registry/server/moving-speech-registration.mjs';

const SHA = /^[a-f0-9]{64}$/;
const RECEIPT_MAX_BYTES = 128 * 1024, ARCHIVE_MAX_BYTES = 1024 ** 3;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export class TalbankBankError extends Error {
  constructor(code, detail = null) {
    super(code); this.name = 'TalbankBankError'; this.code = code; this.statusCode = 422;
    if (detail) this.detail = String(detail).slice(0, 300);
  }
}
const refuse = (code, detail) => { throw new TalbankBankError(code, detail); };

/**
 * dealerId och result {record, bankHash, sourceSetSha256} från jobbet; read(pathname, {limit}) → Buffer och
 * digest(pathname, {limit}) → {size, sha256} läser privat Blob; inventory är mediekatalogen ({videos}).
 * expected {clips: [videoId], rest: {videoId, frame}} (jobbets indata) binder banken till det som köades.
 * Svarar {record, bankHash, sourceSetSha256, clips, frames} eller TalbankBankError (422) med en fast kod.
 */
export async function verifyTalbankBank({ dealerId, result, read, digest, inventory, expected = null } = {}) {
  if (typeof read !== 'function' || typeof digest !== 'function') refuse('talbank_bank_readers_missing');
  let record;
  try { record = validateMovingSpeechManifestRecord(result?.record, dealerId); } catch { refuse('talbank_bank_record_invalid'); }
  if (!SHA.test(result?.bankHash ?? '') || !SHA.test(result?.sourceSetSha256 ?? '')) refuse('talbank_bank_record_invalid');
  const manifestBytes = await read(record.pathname, { limit: MOVING_SPEECH_MANIFEST_MAX_BYTES });
  if (manifestBytes.length !== record.size || sha256(manifestBytes) !== record.sha256) refuse('talbank_bank_manifest_changed');
  let manifest;
  try { manifest = validateMovingBankArtifacts(JSON.parse(manifestBytes.toString('utf8'))); } catch { refuse('talbank_bank_manifest_invalid'); }
  const { sourceSet, archive, receipt } = manifest;
  if (sourceSet.dealerId !== dealerId || sourceSet.sourceSetSha256 !== result.sourceSetSha256 || archive.sha256 !== result.bankHash) refuse('talbank_bank_manifest_mismatch');
  if (expected && (JSON.stringify(sourceSet.clips.map(clip => clip.videoId)) !== JSON.stringify([...expected.clips].sort())
    || sourceSet.rest.videoId !== expected.rest?.videoId || sourceSet.rest.frame !== expected.rest?.frame)) refuse('talbank_bank_sources_mismatch');
  const receiptBytes = await read(receipt.pathname, { limit: RECEIPT_MAX_BYTES });
  if (receiptBytes.length !== receipt.size || sha256(receiptBytes) !== receipt.sha256) refuse('talbank_bank_receipt_changed');
  let parsed;
  try { parsed = JSON.parse(receiptBytes.toString('utf8')); } catch { refuse('talbank_bank_receipt_invalid'); }
  if (parsed?.status !== 'prepared' || parsed.dealerId !== dealerId || parsed.workerAvatar !== sourceSet.workerAvatar
    || parsed.sourceSetSha256 !== sourceSet.sourceSetSha256 || parsed.avatarSha256 !== archive.sha256 || parsed.visualApproval !== false) refuse('talbank_bank_receipt_invalid');
  const checked = await digest(archive.pathname, { limit: ARCHIVE_MAX_BYTES });
  if (checked?.size !== archive.size || checked?.sha256 !== archive.sha256) refuse('talbank_bank_archive_changed');
  const videos = new Map((Array.isArray(inventory?.videos) ? inventory.videos : []).map(video => [video?.id, video]));
  for (const clip of sourceSet.clips) {
    try { assertMovingSpeechSource(videos.get(clip.videoId), dealerId, { videoId: clip.videoId, sha256: clip.sha256, bytes: clip.bytes }); }
    catch { refuse('talbank_bank_source_unpublished', clip.videoId); }
  }
  return Object.freeze({ record, bankHash: archive.sha256, sourceSetSha256: sourceSet.sourceSetSha256, clips: sourceSet.clips.length,
    frames: Number.isSafeInteger(parsed.poolFrames) ? parsed.poolFrames : null });
}

/** Läsarna mot privat Blob med @vercel/blob (client) och lagrets token: hela filen eller sha256 strömmat, aldrig över gränsen. */
export function createTalbankBlobReaders({ token, client }) {
  const load = async () => (typeof client === 'function' ? await client() : client);
  async function chunks(pathname, limit, onChunk) {
    const blob = await load();
    const found = await blob.get(pathname, { access: 'private', token, useCache: false, headers: { 'Accept-Encoding': 'identity' } });
    if (!found || found.statusCode !== 200 || !found.stream) refuse('talbank_bank_unreadable');
    let size = 0;
    for await (const chunk of found.stream) {
      size += chunk.byteLength;
      if (size > limit) refuse('talbank_bank_too_large');
      onChunk(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    }
    return size;
  }
  return Object.freeze({
    async read(pathname, { limit }) { const parts = []; await chunks(pathname, limit, chunk => parts.push(chunk)); return Buffer.concat(parts); },
    async digest(pathname, { limit }) { const hash = createHash('sha256'); const size = await chunks(pathname, limit, chunk => hash.update(chunk)); return { size, sha256: hash.digest('hex') }; },
  });
}
