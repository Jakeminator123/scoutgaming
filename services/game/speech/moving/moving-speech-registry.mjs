import {movingSpeechDocumentBanks} from '../../../../packages/presentation/server/moving-speech-bank-record.mjs';

// The project document is read at most this often; a bank built in Admin goes live within one interval.
export const MOVING_SPEECH_REGISTRY_INTERVAL_MS = 30000;

/** Bank registry (PR C2): the project document's dealers[].movingSpeech next to the env banks
 * (CROUPIER_MOVING_SPEECH_BANK_RECORDS, transition release). Scheduling and decisions only; every
 * read and lane change is a bounded callback from speech-startup.mjs.
 * - The same dealer in env and in the document with another bankHash: that dealer is off
 *   (moving_speech_bank_conflict) until the two agree again.
 * - A document bank needs its dealer's env drift profile (endpoint, release); without one it stays off
 *   (moving_speech_bank_no_endpoint).
 * - New or changed banks are verified one at a time; a rejected bank turns off only its dealer
 *   (moving_speech_bank_rejected) and is not tried again until its field changes.
 * - An unexpected (programming, filesystem, database) error during a bank's activation stops the
 *   registry and turns every document bank off until restart; env banks keep their own verification.
 * report(status) never changes state; statuses carry an event name for the server's onBank log line. */
export function createMovingSpeechRegistry({envBanks, hasProfile, readProject, readRevision, activate, deactivate,
  cancelDealer, isRejection, report = () => {}, timer, intervalMs = MOVING_SPEECH_REGISTRY_INTERVAL_MS}) {
  if (!(envBanks instanceof Map) || [hasProfile,readProject,activate,deactivate,cancelDealer,isRejection,timer].some(fn=>typeof fn!=='function')
    || readRevision !== undefined && typeof readRevision !== 'function' || !Number.isSafeInteger(intervalMs) || intervalMs < 1) {
    throw new TypeError('invalid_moving_speech_registry');
  }
  const live = new Map(), rejected = new Map(), conflicts = new Set(), quiet = new Map();
  let revision, attempted = false, stopped = false, failed = false, cancelTimer = null, running = null;
  const say = status => { try { report(status); } catch { /* A log sink never changes speech state. */ } };
  // One log line per dealer and state, not one every interval.
  const once = (dealerId, key, status) => { if (quiet.get(dealerId) === key) return; quiet.set(dealerId, key); say(status); };
  const keyOf = bank => [bank.bankHash, bank.record.sha256, bank.sourceSetSha256].join(':');

  async function off(dealerId, status) {
    live.delete(dealerId);
    await deactivate(dealerId);
    if (status) once(dealerId, 'off:' + status.reason, {dealerId, state:'unavailable', source:'document', ...status});
  }

  async function apply(project) {
    const {banks, invalid} = movingSpeechDocumentBanks(project?.value);
    const enabled = new Map([...banks].filter(([, bank]) => bank.enabled));
    for (const dealerId of invalid) {
      once(dealerId, 'invalid', {event:'moving_speech_bank_rejected', dealerId, state:'unavailable', source:'document', reason:'moving_bank_document_invalid'});
    }
    for (const [dealerId, envHash] of envBanks) {
      const bank = enabled.get(dealerId), conflict = Boolean(bank) && bank.bankHash !== envHash;
      if (conflict && !conflicts.has(dealerId)) {
        conflicts.add(dealerId);
        once(dealerId, 'conflict', {event:'moving_speech_bank_conflict', dealerId, state:'unavailable', reason:'moving_speech_bank_conflict'});
        await cancelDealer(dealerId);
      } else if (!conflict && conflicts.has(dealerId)) {
        conflicts.delete(dealerId); quiet.delete(dealerId);
        say({event:'moving_speech_bank_conflict_resolved', dealerId, state:'ready', source:'env'});
      }
    }
    const wanted = [];
    for (const [dealerId, bank] of enabled) {
      if (envBanks.has(dealerId)) continue;
      if (!hasProfile(dealerId)) {
        if (live.has(dealerId)) await off(dealerId);
        once(dealerId, 'no-endpoint', {event:'moving_speech_bank_no_endpoint', dealerId, state:'unavailable', reason:'moving_speech_bank_no_endpoint'});
        continue;
      }
      const key = keyOf(bank);
      if (live.get(dealerId) === key || rejected.get(dealerId) === key) continue;
      wanted.push([dealerId, bank, key]);
    }
    for (const dealerId of [...live.keys()]) {
      if (!enabled.has(dealerId) || invalid.includes(dealerId)) await off(dealerId, {reason:'moving_speech_bank_withdrawn'});
    }
    // One bank at a time; the old lane of a changed bank serves until the new one is verified.
    for (const [dealerId, bank, key] of wanted) {
      if (stopped) return;
      try {
        await activate(dealerId, bank, {replacing:live.has(dealerId)});
      } catch (error) {
        if (!isRejection(error)) throw error;
        rejected.set(dealerId, key);
        await off(dealerId);
        once(dealerId, 'rejected:' + key, {event:'moving_speech_bank_rejected', dealerId, state:'unavailable', source:'document',
          reason:typeof error?.reason === 'string' ? error.reason : 'configuration_or_bank_invalid'});
        continue;
      }
      if (stopped) return;
      live.set(dealerId, key); rejected.delete(dealerId);
      once(dealerId, 'ready:' + key, {dealerId, state:'ready', source:'document'});
    }
  }

  async function tick() {
    try {
      let current;
      if (readRevision) {
        try { current = await readRevision(); }
        catch { say({event:'moving_speech_registry_unavailable', state:'unavailable', reason:'registry_read_failed'}); return; }
        if (attempted && current === revision) return;
      }
      let project;
      try { project = await readProject(); }
      catch { say({event:'moving_speech_registry_unavailable', state:'unavailable', reason:'registry_read_failed'}); return; }
      if (stopped) return;
      await apply(project);
      revision = project?.revision ?? current;
    } catch {
      // Unexpected: no document bank is trusted any more in this process.
      failed = true; stopped = true;
      say({event:'moving_speech_bank', state:'unavailable', source:'document', reason:'bank_verification_error'});
      for (const dealerId of [...live.keys()]) { live.delete(dealerId); try { await deactivate(dealerId); } catch { /* Already off for new questions. */ } }
    } finally { attempted = true; }
  }

  function schedule(ms) {
    if (stopped) return;
    cancelTimer = timer(() => { cancelTimer = null; running = tick().finally(() => { running = null; schedule(intervalMs); }); }, ms);
  }

  return Object.freeze({
    start() { if (!stopped && !cancelTimer && !running) { running = tick().finally(() => { running = null; schedule(intervalMs); }); } return running ?? Promise.resolve(); },
    // An env bank serves only after the first document read was attempted and while it does not conflict.
    envAllowed: dealerId => attempted && !conflicts.has(dealerId),
    status: () => ({failed, live:[...live.keys()].sort(), conflicts:[...conflicts].sort()}),
    async close() { stopped = true; cancelTimer?.(); cancelTimer = null; await running?.catch(() => {}); },
  });
}
