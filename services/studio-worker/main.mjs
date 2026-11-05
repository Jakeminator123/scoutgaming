#!/usr/bin/env node
// Studio-workern (Render): kör Studio-jobb ur kön i croupier_studio.studio_jobs (migrering 025). Guide:
// services/studio-worker/README.md. Startordning: miljön → databasen
// som workerns egen roll → lager, kö och slinga → HTTP (hälsa). SIGTERM: avsluta pågående försök inom
// grace-tiden, köa om det annars, stäng HTTP och databasen.
import { createStudioJobBlob } from '../../packages/studio-registry/server/studio-job-blob.mjs';
import { assertWorkerRole, readWorkerConfig, workerId } from './lib/config.mjs';
import { startWorkerServer } from './lib/http.mjs';
import { createWorkerLog } from './lib/log.mjs';
import { createStudioJobQueue } from './lib/queue.mjs';
import { createStudioWorker } from './lib/runner.mjs';
import { WORKER_KINDS } from './kinds/index.mjs';

const log = createWorkerLog();

async function main() {
  const config = readWorkerConfig(process.env);
  const { Pool } = (await import('pg')).default;
  const pool = new Pool({ connectionString: config.connectionString, max: 3, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 30_000,
    statement_timeout: 15_000, query_timeout: 20_000, application_name: 'studio-worker' });
  // Ett tappat anslutningsfel får inte fälla processen; slingan backar och försöker igen.
  pool.on('error', error => log('database_client_error', { code: typeof error?.code === 'string' ? error.code : 'pg_error' }));
  const role = await assertWorkerRole(pool);
  const id = workerId();
  const blob = createStudioJobBlob({ env: config.blobEnv, client: () => import('@vercel/blob') });
  const queue = createStudioJobQueue({ pool, scope: config.scope, workerId: id });
  const worker = createStudioWorker({ queue, blob, kinds: WORKER_KINDS, env: config.kindEnv, log });
  const server = await startWorkerServer({ port: config.port, worker, token: config.token, version: config.version });
  log('worker_started', { state: 'starting', kinds: Object.keys(WORKER_KINDS).join(','), database: role.database });
  const running = worker.start();
  let closing = false;
  const shutdown = async signal => {
    if (closing) return; closing = true;
    log('worker_stopping', { state: signal });
    await worker.stop();
    await new Promise(resolve => server.close(() => resolve()));
    await pool.end().catch(() => {});
    log('worker_stopped', { state: 'stopped' });
    process.exit(0);
  };
  process.on('SIGTERM', () => { shutdown('SIGTERM'); });
  process.on('SIGINT', () => { shutdown('SIGINT'); });
  await running;
}

main().catch(error => {
  log('worker_failed', { code: typeof error?.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(error.code) ? error.code : 'studio_worker_start_failed' });
  process.exit(1);
});
