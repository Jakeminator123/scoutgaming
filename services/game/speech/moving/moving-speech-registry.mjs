import {movingSpeechDocumentBanks} from '../../../../packages/presentation/server/moving-speech-bank-record.mjs';

// The project document is read at most this often; a bank built in Admin goes live within one interval.
export const MOVING_SPEECH_REGISTRY_INTERVAL_MS = 30000;
// A bank whose verification failed for a passing reason is tried again after one interval, then doubling up to this.
export const MOVING_SPEECH_REGISTRY_RETRY_MAX_MS = 300000;

/** Bank registry (PR C2): the project document's dealers[].movingSpeech next to the env banks
 * (CROUPIER_MOVING_SPEECH_BANK_RECORDS, transition release). Scheduling and decisions only; every
 * read and lane change is a bounded callback from speech-startup.mjs.
 * - The same dealer in env and in the document with another bankHash: that dealer is off
 *   (moving_speech_bank_conflict) until the two agree again.
 * - A document bank needs its dealer's drift profile (endpoint): the dealer's row in the same document
 *   (dealers[].movingEndpoint) or, for a dealer without that field, its env profile; resolveProfiles(project)
 *   decides (packages/presentation/server/moving-speech-endpoints.mjs). Without a profile the bank stays off
 *   (moving_speech_bank_no_endpoint). A row that cannot be used is reported once (moving_speech_endpoint_rejected),
 *   and so is a row that names another endpoint than the variable (moving_speech_endpoint_differs; the row is used).
 *   A dealer whose endpoint changes gets a new lane on the new endpoint; the old lane's close cools the old one.
 * - An env bank keeps the env profile it started with: a row that names another endpoint for that dealer is a
 *   conflict like another bank hash.
 * - New or changed banks are verified one at a time; a rejected bank turns off only its dealer
 *   (moving_speech_bank_rejected) and is not tried again until its field changes.
 * - A passing failure (deadline, abort, storage or network read; transientReason(error) names it) is no
 *   rejection: the bank is tried again after one interval, then 2, 4, ... intervals up to 5 minutes
 *   (moving_speech_bank_retry), and the document revision is not marked as read until it got through. A
 *   dealer's earlier verified lane keeps serving meanwhile.
 * - An unexpected (programming, filesystem, database) error during a bank's activation stops the
 *   registry and turns every document bank off until restart; env banks keep their own verification.
 * report(status) never changes state; statuses carry an event name for the server's onBank log line. */
export function createMovingSpeechRegistry({envBanks, envEndpoints = new Map(), resolveProfiles, readProject, readRevision, activate, deactivate,
  cancelDealer, isRejection, transientReason = () => null, report = () => {}, timer, intervalMs = MOVING_SPEECH_REGISTRY_INTERVAL_MS}) {
  if (!(envBanks instanceof Map) || !(envEndpoints instanceof Map) || [resolveProfiles,readProject,activate,deactivate,cancelDealer,isRejection,transientReason,timer].some(fn=>typeof fn!=='function')
    || readRevision !== undefined && typeof readRevision !== 'function' || !Number.isSafeInteger(intervalMs) || intervalMs < 1) {
    throw new TypeError('invalid_moving_speech_registry');
  }
  // retries: dealerId -> {key, attempts, due}; due counts ticks, so the schedule follows the injected timer.
  const live = new Map(), rejected = new Map(), retries = new Map(), conflicts = new Set(), quiet = new Map(), noted = new Map();
  const maxRetryTicks = Math.max(1, Math.floor(MOVING_SPEECH_REGISTRY_RETRY_MAX_MS / intervalMs));
  let revision, attempted = false, stopped = false, failed = false, cancelTimer = null, running = null, ticks = 0;
  const say = status => { try { report(status); } catch { /* A log sink never changes speech state. */ } };
  // One log line per dealer and state, not one every interval.
  const once = (dealerId, key, status) => { if (quiet.get(dealerId) === key) return; quiet.set(dealerId, key); say(status); };
  // A lane is its bank on its profile: another endpoint or another profile id (a row's profile is named after the
  // dealer, an env profile by hand) is another lane, built at once rather than at the next restart.
  const keyOf = (bank, profile) => [bank.bankHash, bank.record.sha256, bank.sourceSetSha256, profile.id, profile.endpointId].join(':');
  // Notices about a dealer's endpoint row: one log line per dealer and state, beside the bank's own line.
  const note = (dealerId, key, status) => {
    if (key === null) { noted.delete(dealerId); return; }
    if (noted.get(dealerId) === key) return;
    noted.set(dealerId, key); say(status);
  };

  async function off(dealerId, status) {
    live.delete(dealerId);
    await deactivate(dealerId);
    if (status) once(dealerId, 'off:' + status.reason, {dealerId, state:'unavailable', source:'document', ...status});
  }

  async function apply(project) {
    const {banks, invalid} = movingSpeechDocumentBanks(project?.value);
    const enabled = new Map([...banks].filter(([, bank]) => bank.enabled));
    const {configuration, issues, differs} = resolveProfiles(project?.value);
    const profiles = new Map(configuration.profiles.map(profile => [profile.dealerId, profile]));
    const flagged = new Map([...differs.map(({dealerId}) => [dealerId, {key:'differs', event:'moving_speech_endpoint_differs'}]),
      ...issues.map(({dealerId, reason}) => [dealerId, {key:reason, event:'moving_speech_endpoint_rejected', state:'unavailable', reason}])]);
    for (const dealerId of [...noted.keys()]) if (!flagged.has(dealerId)) note(dealerId, null);
    for (const [dealerId, {key, ...status}] of flagged) note(dealerId, key, {...status, dealerId, source:'document'});
    for (const dealerId of invalid) {
      once(dealerId, 'invalid', {event:'moving_speech_bank_rejected', dealerId, state:'unavailable', source:'document', reason:'moving_bank_document_invalid'});
    }
    for (const [dealerId, envHash] of envBanks) {
      // The env lane runs on the env profile's endpoint; a row that gives the dealer another one (or none) stops it.
      const bank = enabled.get(dealerId), endpoint = envEndpoints.get(dealerId);
      const conflict = Boolean(bank) && bank.bankHash !== envHash || endpoint !== undefined && profiles.get(dealerId)?.endpointId !== endpoint;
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
      const profile = profiles.get(dealerId);
      if (!profile) {
        if (live.has(dealerId)) await off(dealerId);
        once(dealerId, 'no-endpoint', {event:'moving_speech_bank_no_endpoint', dealerId, state:'unavailable', reason:'moving_speech_bank_no_endpoint'});
        continue;
      }
      const key = keyOf(bank, profile);
      if (retries.get(dealerId)?.key !== key) retries.delete(dealerId);
      if (live.get(dealerId) === key || rejected.get(dealerId) === key || ticks < (retries.get(dealerId)?.due ?? 0)) continue;
      wanted.push([dealerId, bank, key, profile]);
    }
    for (const dealerId of [...retries.keys()]) if (!enabled.has(dealerId) || envBanks.has(dealerId) || !profiles.has(dealerId)) retries.delete(dealerId);
    for (const dealerId of [...live.keys()]) {
      if (!enabled.has(dealerId) || invalid.includes(dealerId)) await off(dealerId, {reason:'moving_speech_bank_withdrawn'});
    }
    // One bank at a time; the old lane of a changed bank serves until the new one is verified.
    for (const [dealerId, bank, key, profile] of wanted) {
      if (stopped) return;
      try {
        await activate(dealerId, bank, {replacing:live.has(dealerId), profile, configuration});
      } catch (error) {
        if (!isRejection(error)) throw error;
        const passing = stopped ? null : transientReason(error);
        if (passing) {
          // Not rejected: no field change is needed for the next try, and a verified earlier lane keeps serving.
          const attempts = (retries.get(dealerId)?.attempts ?? 0) + 1, wait = Math.min(2 ** (attempts - 1), maxRetryTicks);
          retries.set(dealerId, {key, attempts, due:ticks + wait});
          once(dealerId, 'retry:' + key, {event:'moving_speech_bank_retry', dealerId, state:'unavailable', source:'document', reason:passing});
          continue;
        }
        retries.delete(dealerId);
        rejected.set(dealerId, key);
        await off(dealerId);
        once(dealerId, 'rejected:' + key, {event:'moving_speech_bank_rejected', dealerId, state:'unavailable', source:'document',
          reason:typeof error?.reason === 'string' ? error.reason : 'configuration_or_bank_invalid'});
        continue;
      }
      if (stopped) return;
      live.set(dealerId, key); rejected.delete(dealerId); retries.delete(dealerId);
      once(dealerId, 'ready:' + key, {dealerId, state:'ready', source:'document'});
    }
  }

  async function tick() {
    ticks++;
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
      // A bank waiting for its retry keeps this revision unread, so the next interval reads the document again.
      if (!retries.size) revision = project?.revision ?? current;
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
