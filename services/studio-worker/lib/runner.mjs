// Workerns slinga: städa kön, hämta ett jobb, kör det i en egen arbetskatalog med journal och livstecken,
// avsluta försöket. Ett jobb åt gången. Utan jobb glesas hämtningen ut från pollMs till idleMaxMs; efter
// fel (databas eller lager borta) väntar slingan med exponentiell backoff upp till errorMaxMs.
// stop() (SIGTERM) låter pågående försök avslutas inom graceMs, avbryter det annars och köar om det när
// typen tillåter fler försök; journalens sista skrivning får då högst finishBudgetMs innan jobbet köas om,
// så att omköningen hinner före den tvingade avslutningen (SHUTDOWN i lib/config.mjs). Varje väntan i
// slingan avbryts av stop(). Loggar har fasta fält och koder: aldrig payload, nycklar eller adresser.
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { STUDIO_JOB_KINDS } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { createJobJournal } from './journal.mjs';
import { SHUTDOWN } from './config.mjs';

const code = error => typeof error?.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(error.code) ? error.code : null;
const reasonCode = signal => typeof signal?.reason === 'string' ? signal.reason : null;
const STORAGE_CODES = Object.freeze(['studio_job_storage_failed', 'studio_job_storage_unavailable']);
/**
 * Livstecken som får misslyckas i rad innan workern själv avbryter jobbet (3 × 30 s = 90 s): kön kan då inte se att jobbet
 * lever, och en ny process på samma nyckel tar det efter ORPHAN_SECONDS (240 s, lib/queue.mjs), så jobbet får aldrig köras
 * vidare (och betala) efter att det räknats som dött.
 */
export const HEARTBEAT_FAILURES = 3;

export function createStudioWorker({ queue, blob, kinds, definitions = STUDIO_JOB_KINDS, env = {}, log = () => {}, root = join(tmpdir(), 'studio-jobs'),
  pollMs = 5_000, idleMaxMs = 60_000, errorMaxMs = 300_000, heartbeatMs = 30_000, heartbeatFailures = HEARTBEAT_FAILURES, graceMs = SHUTDOWN.graceMs, finishBudgetMs = SHUTDOWN.finishBudgetMs,
  sleep = wait, now = () => new Date() } = {}) {
  if (!queue || !blob || !kinds || typeof kinds !== 'object') throw new TypeError('studio_worker_configuration');
  for (const kind of Object.keys(kinds)) {
    if (!Object.hasOwn(definitions, kind) || typeof kinds[kind] !== 'function') throw new TypeError(`studio_worker_kind_unregistered: ${kind}`);
  }
  const names = Object.keys(kinds);
  const status = { state: 'starting', startedAt: now().toISOString(), lastPollAt: null, lastErrorCode: null, current: null,
    counts: { succeeded: 0, failed: 0, cancelled: 0, requeued: 0, lost: 0 } };
  let stopping = false, loop = null, nap = null, active = null, crashCode = null;
  const stopped = new AbortController();

  // Väntan som wake() och stop() avbryter. stop() kan komma medan slingan väntar på databasen; då
  // börjar ingen ny väntan alls, och en pågående avbryts av stopped.signal.
  async function pause(ms) {
    if (stopping) return;
    nap = new AbortController();
    try { await sleep(ms, undefined, { signal: AbortSignal.any([nap.signal, stopped.signal]) }); } catch { /* väckt */ } finally { nap = null; }
  }
  // Högst ms för ett löfte som inte får hålla kvar nedstängningen; det fortsätter i bakgrunden utan läsare.
  async function bounded(promise, ms) {
    const timer = new AbortController();
    try { return await Promise.race([promise, wait(ms, undefined, { signal: timer.signal }).then(() => { throw Object.assign(new Error('studio_worker_shutdown_budget'), { code: 'studio_worker_shutdown_budget' }); })]); }
    finally { timer.abort(); }
  }

  async function runJob(job) {
    const definition = definitions[job.kind], run = kinds[job.kind];
    const controller = new AbortController(), journal = createJobJournal({ job, blob, queue, kindLabel: definition.label, now });
    status.current = { id: job.id, kind: job.kind, attempt: job.attempt, startedAt: now().toISOString() };
    active = { job, controller };
    log('job_started', { jobId: job.id, kind: job.kind, attempt: job.attempt });
    let workDir = null, timer = null, timeout = null, beating = Promise.resolve();
    let failedBeats = 0;
    const beat = () => {
      beating = beating.then(async () => {
        const result = await queue.heartbeat(job, journal.progress());
        failedBeats = 0;
        if (result.lost) controller.abort('studio_job_lost');
        else if (result.cancelRequested) controller.abort('studio_job_cancelled');
      }).catch(error => {
        failedBeats += 1;
        log('heartbeat_failed', { jobId: job.id, code: code(error) ?? 'studio_worker_heartbeat', attempt: failedBeats });
        if (failedBeats >= heartbeatFailures) controller.abort('studio_job_heartbeat_failed');
      });
      return beating;
    };
    let outcome;
    try {
      await mkdir(root, { recursive: true });
      workDir = await mkdtemp(join(root, `job-${job.id}-`));
      await journal.open();
      timer = setInterval(beat, heartbeatMs); timer.unref?.();
      timeout = setTimeout(() => controller.abort('studio_job_timeout'), definition.timeoutSeconds * 1000); timeout.unref?.();
      const result = await run({ job, journal, signal: controller.signal, workDir, env, log: (event, fields = {}) => log(event, { jobId: job.id, ...fields }) });
      controller.signal.throwIfAborted();
      outcome = { status: 'succeeded', summary: result?.summary };
    } catch (error) {
      const reason = controller.signal.aborted ? reasonCode(controller.signal) : null;
      if (reason === 'studio_job_cancelled') outcome = { status: 'cancelled', code: reason };
      else if (reason === 'studio_job_lost') outcome = { status: 'lost' };
      // Ett ohanterat fel i workerns process (crash()): jobbet avslutas med felets kod, aldrig tyst stale. Som vid
      // nedstängningen köas det om när typen har försök kvar (betalda typer har 1 och blir failed).
      else if (reason === 'studio_worker_crashed') outcome = { status: 'failed', code: reason, detail: `ohanterat fel i workern: ${crashCode ?? 'okänt'}; steget stoppades`, retry: true };
      // Avbrutet av stop(), tidsgränsen eller livstecken som inte når kön (HEARTBEAT_FAILURES i rad): köas om när typen har
      // försök kvar. Har en annan process redan tagit jobbet hittar avslutet inget (inhägnat) och jobbet räknas som tappat.
      else if (['studio_worker_shutdown', 'studio_job_timeout', 'studio_job_heartbeat_failed'].includes(reason)) outcome = { status: 'failed', code: reason, retry: true };
      // Ett lagringsfel säger inget om jobbet: det får ett nytt försök när typen tillåter det.
      else outcome = { status: 'failed', code: code(error) ?? 'studio_job_failed', ...(typeof error?.detail === 'string' ? { detail: error.detail } : {}),
        retry: error?.retryable === true || STORAGE_CODES.includes(code(error)) };
    } finally {
      clearInterval(timer); clearTimeout(timeout);
      await beating;
    }
    try {
      if (outcome.status === 'lost') {
        status.counts.lost += 1;
        log('job_lost', { jobId: job.id, kind: job.kind });
      } else {
        const word = outcome.status === 'failed' && outcome.retry && job.attempt < job.maxAttempts ? 'queued' : outcome.status;
        // Under nedstängning väntar omköningen inte på ett långsamt lager: journalen får finishBudgetMs.
        const finished = journal.finish(word, { summary: outcome.summary, error: outcome.code });
        await (stopping ? bounded(finished, finishBudgetMs) : finished).catch(error => log('journal_failed', { jobId: job.id, code: code(error) ?? 'studio_worker_journal' }));
        // Stegen skrivs med avslutet: livstecknet kom senast före sista steget (talbankens "Till dealern i Admin").
        let steps = null;
        try { steps = journal.progress(); } catch { /* utan steg skrivs avslutet ändå */ }
        const final = await queue.finish(job, outcome, steps);
        if (final === null) { status.counts.lost += 1; log('job_lost', { jobId: job.id, kind: job.kind }); }
        else {
          status.counts[final === 'queued' ? 'requeued' : final] += 1;
          log('job_finished', { jobId: job.id, kind: job.kind, attempt: job.attempt, status: final, code: outcome.code ?? null });
        }
      }
    } finally {
      active = null; status.current = null;
      if (workDir) await rm(workDir, { recursive: true, force: true }).catch(() => log('workdir_cleanup_failed', { jobId: job.id }));
    }
  }

  async function cycle() {
    let idle = pollMs, backoff = pollMs;
    while (!stopping) {
      try {
        status.lastPollAt = now().toISOString();
        if (!await queue.ready()) {
          status.state = 'waiting_migration';
          await pause(idleMaxMs); continue;
        }
        const cleaned = await queue.maintain();
        for (const id of cleaned.cancelled) log('job_cancelled_in_queue', { jobId: id });
        for (const row of cleaned.stale) log('job_stale', { jobId: row.id, status: row.status });
        for (const row of cleaned.orphaned ?? []) log('job_orphaned', { jobId: row.id, status: row.status });
        status.state = 'polling'; status.lastErrorCode = null; backoff = pollMs;
        const job = stopping ? null : await queue.claim(names);
        if (!job) { status.state = 'idle'; await pause(idle); idle = Math.min(idleMaxMs, idle * 2); continue; }
        // stop() kom medan hämtningen pågick: jobbet har inte startat, så det lämnas tillbaka till kön
        // (försöket räknas av) i stället för att köras utan grace-tid. Misslyckas det tar livstecknets
        // lease över.
        if (stopping) {
          const released = await queue.release(job).catch(() => false);
          log(released ? 'job_released' : 'job_release_failed', { jobId: job.id, kind: job.kind });
          continue;
        }
        idle = pollMs; status.state = 'running';
        await runJob(job);
      } catch (error) {
        status.state = 'backoff'; status.lastErrorCode = code(error) ?? 'studio_worker_error';
        log('cycle_failed', { code: status.lastErrorCode });
        await pause(backoff); backoff = Math.min(errorMaxMs, backoff * 2);
      }
    }
    status.state = 'stopped';
  }

  return Object.freeze({
    status: () => structuredClone(status),
    start() { loop ??= cycle(); return loop; },
    /** Väcker en väntande slinga (POST /wake efter en köning). */
    wake() { nap?.abort(); },
    /**
     * Ett ohanterat fel i processen (main.mjs): det pågående jobbet avbryts direkt (stegets process dödas) och avslutas
     * med koden studio_worker_crashed och felets kod (omköat när försök finns kvar), innan stop() stänger ner. Svarar
     * jobbets id, eller null när inget jobb kördes.
     */
    crash(errorCode) {
      crashCode ??= typeof errorCode === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(errorCode) ? errorCode : 'studio_worker_error';
      if (!active) return null;
      active.controller.abort('studio_worker_crashed');
      return active.job.id;
    },
    async stop() {
      if (stopping) return loop;
      stopping = true; status.state = 'stopping'; stopped.abort(); nap?.abort();
      // Grace-tiden gäller slingan som helhet: ett jobb som startade under en pågående hämtning eller
      // städning omfattas också. Efter tiden avbryts det jobb som då kör.
      const done = loop ?? Promise.resolve();
      const timer = new AbortController();
      const graced = await Promise.race([done.then(() => true), wait(graceMs, undefined, { signal: timer.signal }).then(() => false, () => true)]);
      timer.abort();
      if (!graced) active?.controller.abort('studio_worker_shutdown');
      await loop;
    },
  });
}
