// Manifestet för en färdig talbank (schemaVersion 1: källmängd, arkiv och kvitto i privat Blob) och dess kontroll.
// Ren modul utan Blob-klient. Admin (apps/admin/lib/dealers/talbank-bank.mjs) bygger på Vercel med bara
// apps/admin/node_modules, och webpack löser en bar specifierare från den importerande filens katalog; vägen via
// storage/blob-media.mjs, som importerar @vercel/blob ur services/game, fällde Admins bygge 9 november 2026
// (Module not found). Motorn och workern når samma funktion genom moving-speech-bank-artifacts.mjs.
import { validatePrivateMedia } from '../../../../packages/studio-registry/server/private-media-contract.mjs';
import { validateMovingSpeechSourceSet } from './moving-speech-bank.mjs';
import { movingBankPrefix } from '../../../../packages/presentation/server/moving-speech-bank-record.mjs';

const fail = () => { throw Error('moving_bank_artifacts_invalid'); };

/** Derived bank bytes are private Blob artifacts. Original registry media is
 * independently checked on admission; this immutable manifest grants no access. */
export function validateMovingBankArtifacts(value) {
  if (value?.schemaVersion !== 1) fail();
  const sourceSet = validateMovingSpeechSourceSet(value.sourceSet);
  const archive = validatePrivateMedia(value.archive), receipt = validatePrivateMedia(value.receipt);
  const prefix = movingBankPrefix(sourceSet.dealerId);
  if (!archive.pathname.startsWith(prefix) || !receipt.pathname.startsWith(prefix)
    || archive.contentType !== 'application/octet-stream' || receipt.contentType !== 'application/json'
    || receipt.size > 128 * 1024) fail();
  return Object.freeze({schemaVersion:1, sourceSet, archive:Object.freeze({...archive}), receipt:Object.freeze({...receipt})});
}
