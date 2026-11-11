import { randomUUID } from 'node:crypto';
import { GPU_RESERVATION_WINDOW_MS } from '../contracts/speech-journal-constants.mjs';

const fail = (code, statusCode = 503) => { throw Object.assign(new Error(code), { code, statusCode }); };
export function requireSpeechJournal(journal) {
  if (!journal || ['findRequest', 'acquireLease', 'renewLease', 'releaseLease', 'claimRequest',
    'getCompletedPackageById',
    'markRequestSubmissionStarted', 'completeRequest', 'failRequest', 'getBudgetPolicy',
    'listRecoverableSessions', 'reserveSession', 'markSubmissionStarted', 'attachJob',
    'markSubmissionUncertain', 'requestCancel', 'recordProviderStatus', 'confirmWorkerDrained',
    'retireExpiredMissingSession'].some(name => typeof journal[name] !== 'function')) fail('generated_speech_journal_unavailable');
  return journal;
}

// A lease is acquired on explicit demand, never at construction. An expired
// fence cannot become a new paid owner implicitly. Only known GPU recovery is
// allowed to adopt an expired lease, and that lease cannot submit paid work.
// A fence the journal no longer knows (expired, or taken over) is forgotten
// (11 November 2026). It used to be kept for the life of the process: after a
// lost POST reply the session stays open, so the lease can never be released
// and runs out; every later renewal then failed as generated_speech_stale_fence
// and the recovery acquisition below was never reached. Production 11 November:
// an expired lost reply was not released by Off's recovery for ten minutes; only
// a restart (a new process without the stale fence) released it. The call that
// meets the stale fence still fails, so no attempt continues under another
// fence; only an explicit recovery goes on to acquire, as when no lease was
// held. The next call acquires as from the start.
export function createSpeechJournalLease({ journal, resource, holderId = `speech-${randomUUID()}` }) {
  requireSpeechJournal(journal);
  let lease = null, pending = null;
  return Object.freeze({
    get({ recover = false } = {}) {
      if (pending) return pending;
      pending = (async () => {
        if (lease) {
          try { lease = await journal.renewLease({ lease, ttlMs: GPU_RESERVATION_WINDOW_MS }); return lease; }
          catch (error) {
            if (error?.code !== 'generated_speech_stale_fence') throw error;
            lease = null;
            if (!recover || resource !== 'stream-session') throw error;
          }
        }
        {
          try { lease = await journal.acquireLease({ resource, holderId, ttlMs: GPU_RESERVATION_WINDOW_MS }); }
          catch (error) {
            if (!recover || resource !== 'stream-session' || error.code !== 'generated_speech_recovery_required') throw error;
            lease = await journal.acquireLease({ resource, holderId, ttlMs: GPU_RESERVATION_WINDOW_MS, recoveryOnly: true });
          }
        }
        return lease;
      })().finally(() => { pending = null; });
      return pending;
    },
    async release() {
      if (pending) await pending;
      if (lease) { await journal.releaseLease({ lease }); lease = null; }
    },
    current: () => lease,
  });
}
