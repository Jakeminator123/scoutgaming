// Studio-jobbens kö sedd från Studio (migrering 025). Approllen köar och läser: SELECT och INSERT på
// croupier_studio.studio_jobs och studio_job_cancellations, aldrig UPDATE eller DELETE och inga låsande
// läsningar. Workern (services/studio-worker) äger statusbytena med sin egen roll. Varje sats går genom
// Studio-registrets transaktion, så scope, lås och felsanering är desamma som för övriga Studio-skrivningar.
import { randomUUID } from 'node:crypto';
import { canonicalStudioJson, StudioStorageError } from '../../../packages/studio-registry/server/document-contract.mjs';
import { STUDIO_JOB_LIST_LIMIT, isStudioJobId, isStudioJobTerminal } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';

const iso = value => value === null || value === undefined ? null : new Date(value).toISOString();
const COLUMNS = `j.id::text AS id,j.kind,j.payload,j.status,j.attempts,j.max_attempts,j.progress,j.journal_url IS NOT NULL AS has_journal,
  j.created_by,j.created_at,j.available_at,j.started_at,j.heartbeat_at,j.finished_at,j.last_error,c.requested_at AS cancel_requested_at`;
const FROM = `FROM croupier_studio.studio_jobs j LEFT JOIN croupier_studio.studio_job_cancellations c
  ON c.environment_id=j.environment_id AND c.workspace_id=j.workspace_id AND c.job_id=j.id`;

/** Raden som Admin ser. journal_url (lagrets privata adress) lämnar aldrig servern. */
export function studioJobView(row) {
  if (!row) return null;
  return Object.freeze({
    id: row.id, kind: row.kind, status: row.status, attempts: Number(row.attempts), maxAttempts: Number(row.max_attempts),
    payload: row.payload, progress: row.progress ?? null, hasJournal: row.has_journal === true, createdBy: row.created_by,
    createdAt: iso(row.created_at), availableAt: iso(row.available_at), startedAt: iso(row.started_at),
    heartbeatAt: iso(row.heartbeat_at), finishedAt: iso(row.finished_at), lastError: row.last_error ?? null,
    cancelRequestedAt: iso(row.cancel_requested_at),
  });
}

export function createStudioJobStore({ repository, scope, newId = randomUUID } = {}) {
  if (!repository?.transaction || !repository?.withTransactionClient || !scope?.environment || !scope?.workspaceId) {
    throw new StudioStorageError('studio_invalid_configuration', 503);
  }
  const base = [scope.environment, scope.workspaceId];
  const run = work => repository.transaction(() => repository.withTransactionClient(work));
  const query = (client, sql, values = []) => client.query(sql, [...base, ...values]);
  const requireId = id => { if (!isStudioJobId(id)) throw new StudioStorageError('studio_job_not_found', 404); };
  const read = async (client, id) => (await query(client, `/* studio-jobs:read */ SELECT ${COLUMNS} ${FROM}
    WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.id=$3::uuid`, [id])).rows[0] ?? null;

  return Object.freeze({
    /** Sant när 025 finns i databasen; annars svarar jobbvägarna 503 studio_migration_required. */
    async ready() {
      return run(async client => (await query(client, `/* studio-jobs:ready */ SELECT to_regclass('croupier_studio.studio_jobs') IS NOT NULL
        AND to_regclass('croupier_studio.studio_job_cancellations') IS NOT NULL AS ready WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL`)).rows[0]?.ready === true);
    },
    /** request är validateStudioJobRequest(body); actor är den inloggade användaren. */
    async enqueue(request, { actor }) {
      if (typeof actor !== 'string' || !actor) throw new StudioStorageError('studio_request_rejected', 403);
      const id = newId();
      requireId(id);
      return run(async client => {
        const inserted = await query(client, `/* studio-jobs:enqueue */ INSERT INTO croupier_studio.studio_jobs
          (environment_id,workspace_id,id,kind,payload,status,attempts,max_attempts,lease_seconds,created_by)
          VALUES ($1,$2,$3::uuid,$4,$5::jsonb,'queued',0,$6,$7,$8) RETURNING id::text AS id`,
        [id, request.kind, canonicalStudioJson(request.payload), request.maxAttempts, request.leaseSeconds, actor]);
        if (inserted.rows[0]?.id !== id) throw new StudioStorageError('studio_conflict', 409);
        return studioJobView(await read(client, id));
      });
    },
    async get(id) {
      requireId(id);
      return run(async client => studioJobView(await read(client, id)));
    },
    async list() {
      return run(async client => (await query(client, `/* studio-jobs:list */ SELECT ${COLUMNS} ${FROM}
        WHERE j.environment_id=$1 AND j.workspace_id=$2 ORDER BY j.created_at DESC, j.id DESC LIMIT $3`, [STUDIO_JOB_LIST_LIMIT])).rows.map(studioJobView));
    },
    /** Begär avbrytning (idempotent). Workern stoppar jobbet och sätter status; ett avslutat jobb ger 409. */
    async requestCancel(id, { actor }) {
      requireId(id);
      if (typeof actor !== 'string' || !actor) throw new StudioStorageError('studio_request_rejected', 403);
      return run(async client => {
        const current = await read(client, id);
        if (!current) throw new StudioStorageError('studio_job_not_found', 404);
        if (isStudioJobTerminal(current.status)) throw new StudioStorageError('studio_job_finished', 409);
        await query(client, `/* studio-jobs:cancel */ INSERT INTO croupier_studio.studio_job_cancellations
          (environment_id,workspace_id,job_id,requested_by) VALUES ($1,$2,$3::uuid,$4) ON CONFLICT DO NOTHING`, [id, actor]);
        return studioJobView(await read(client, id));
      });
    },
  });
}
