#!/usr/bin/env node
// Studio-workern (Render): kör Studio-jobb ur kön i croupier_studio.studio_jobs (migrering 025). Guide:
// services/studio-worker/README.md. Startordning: miljön → databasen som workerns egen roll → lager, kö,
// jobbtyper och slinga → HTTP (hälsa). SIGTERM: avsluta pågående försök inom grace-tiden, köa om det
// annars, stäng HTTP och databasen. Ett ohanterat fel loggas med kod och stänger ner på samma sätt.
import { createStudioJobBlob } from '../../packages/studio-registry/server/studio-job-blob.mjs';
import { SHUTDOWN, assertWorkerRole, readWorkerConfig, workerId, workerPoolOptions } from './lib/config.mjs';
import { startWorkerServer } from './lib/http.mjs';
import { createWorkerLog } from './lib/log.mjs';
import { createStudioJobQueue } from './lib/queue.mjs';
import { createStudioWorker } from './lib/runner.mjs';
import { createWorkerKinds } from './kinds/index.mjs';

const log = createWorkerLog();
const safeCode = (error, fallback) => typeof error?.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(error.code) ? error.code : fallback;
let shutdown = null;
// Sista skyddet: ett fel som ingen fångade fäller aldrig processen tyst. Det loggas med kod och workern
// stänger ner kontrollerat (pågående försök avbryts och köas om enligt typen); Render startar om tjänsten.
for (const event of ['unhandledRejection', 'uncaughtException']) {
  process.on(event, error => {
    log('worker_crashed', { code: safeCode(error, event === 'unhandledRejection' ? 'studio_worker_unhandled_rejection' : 'studio_worker_uncaught_exception') });
    if (shutdown) shutdown('crash', 1); else process.exit(1);
  });
}

async function main() {
  const config = readWorkerConfig(process.env);
  const { Pool } = (await import('pg')).default;
  const pool = new Pool(workerPoolOptions(config));
  // Ett tappat anslutningsfel får inte fälla processen; slingan backar och försöker igen.
  pool.on('error', error => log('database_client_error', { code: safeCode(error, 'pg_error') }));
  const role = await assertWorkerRole(pool);
  const client = () => import('@vercel/blob');
  const blob = createStudioJobBlob({ env: config.blobEnv, client });
  const queue = createStudioJobQueue({ pool, scope: config.scope, workerId: workerId() });
  // Filmbankens läsare får lagrets token; jobbtypernas egen miljö (kindEnv) bär bara RUNWAY_API_KEY.
  // Snabbjobbets kostnadstak läser kedjans jobb (workerns egen roll: SELECT på studio_jobs) och deras journaler.
  const kinds = createWorkerKinds({ blobEnv: config.blobEnv, client, snabb: { chainJobs: kedja => queue.chainJobs('snabb', kedja) } });
  const worker = createStudioWorker({ queue, blob, kinds, env: config.kindEnv, log, graceMs: SHUTDOWN.graceMs, finishBudgetMs: SHUTDOWN.finishBudgetMs });
  const server = await startWorkerServer({ port: config.port, worker, token: config.token, version: config.version });
  log('worker_started', { state: 'starting', kinds: Object.keys(kinds).join(','), database: role.database });
  const running = worker.start();
  let closing = false;
  shutdown = async (reason, exitCode = 0) => {
    if (closing) return; closing = true;
    log('worker_stopping', { state: reason });
    // Efter grace, stegets kill-tid, journalens budget och omköningen; före Renders SIGKILL (SHUTDOWN).
    const forced = setTimeout(() => process.exit(exitCode || 1), SHUTDOWN.forcedExitMs); forced.unref();
    await worker.stop().catch(error => log('worker_stop_failed', { code: safeCode(error, 'studio_worker_stop_failed') }));
    await new Promise(resolve => server.close(() => resolve()));
    await pool.end().catch(() => {});
    log('worker_stopped', { state: 'stopped' });
    process.exit(exitCode);
  };
  process.on('SIGTERM', () => { shutdown('SIGTERM'); });
  process.on('SIGINT', () => { shutdown('SIGINT'); });
  await running;
}

main().catch(error => {
  log('worker_failed', { code: safeCode(error, 'studio_worker_start_failed') });
  process.exit(1);
});
