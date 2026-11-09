// Admin › dealer: which moving speech bank the game engine serves per dealer (PR C2). The bank lives in
// the project document (dealers[].movingSpeech, server-owned); Vercel's CROUPIER_STUDIO_MOVING_DRIFT_PROFILES
// is the env fallback during the transition. Read only: Admin never writes the field from here, and no
// manifest reference, pathname or endpoint leaves this module.
import {movingDriftConfiguration, movingDriftDealerIds} from '../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import {movingSpeechBankSummaries, movingSpeechDocumentBanks} from '../../../packages/presentation/server/moving-speech-bank-record.mjs';
import {withVerifiedPrivateMediaFile} from './cloud-media-store.mjs';

const configurationOf = env => { try { return movingDriftConfiguration(env); } catch { return null; } };

/** Dealer ids whose bank the engine serves. project: the saved project value when the caller has
 * it; without it (undefined) only the env profiles count, exactly as before the registry. */
export function movingSpeechServedDealerIds(env, project) {
  if (project === undefined) return movingDriftDealerIds(env);
  return [...movingSpeechBankSummaries({configuration:configurationOf(env), project})]
    .filter(([, summary]) => summary.enabled).map(([dealerId]) => dealerId).sort();
}

const readManifestFile = env => record => withVerifiedPrivateMediaFile(record,
  async handle => JSON.parse(await handle.readFile({encoding:'utf8'})), {env});

/** readMovingSpeechBanks() -> {[dealerId]: {bankHash, builtAtMs, clipCount, enabled, source}}.
 * clipCount comes from the bank's private manifest (hash-verified read, cached per manifest hash
 * because a manifest never changes); null when it cannot be read or does not match the field.
 * enabled: the engine serves this bank (see movingSpeechBankSummaries). */
export function createMovingSpeechBankReader({env, readProject, readManifest = readManifestFile(env)}) {
  if (typeof readProject !== 'function' || typeof readManifest !== 'function') throw new TypeError('invalid_moving_speech_bank_reader');
  const clipCounts = new Map();
  async function clipCountOf(bank) {
    if (clipCounts.has(bank.record.sha256)) return clipCounts.get(bank.record.sha256);
    let manifest;
    try { manifest = await readManifest(bank.record); } catch { return null; }
    const clips = manifest?.sourceSet?.clips;
    if (manifest?.sourceSet?.dealerId !== bank.dealerId || manifest?.archive?.sha256 !== bank.bankHash
      || manifest?.sourceSet?.sourceSetSha256 !== bank.sourceSetSha256 || !Array.isArray(clips)) return null;
    if (clipCounts.size >= 256) clipCounts.clear();
    clipCounts.set(bank.record.sha256, clips.length);
    return clips.length;
  }
  return async function readMovingSpeechBanks() {
    let project = null;
    try { project = (await readProject())?.value ?? null; } catch { project = null; }
    const {banks} = movingSpeechDocumentBanks(project), result = {};
    for (const [dealerId, summary] of movingSpeechBankSummaries({configuration:configurationOf(env), project})) {
      const bank = summary.source === 'document' ? banks.get(dealerId) : null;
      result[dealerId] = Object.freeze({bankHash:summary.bankHash, builtAtMs:summary.builtAtMs,
        clipCount:bank ? await clipCountOf(bank) : null, enabled:summary.enabled, source:summary.source});
    }
    return Object.freeze(result);
  };
}
