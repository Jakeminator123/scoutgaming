-- Optional 025: Studio-jobbens kö (services/studio-worker, guide services/studio-worker/README.md).
-- Additive: no existing table, row or constraint changes, no seed and no backfill. Without 025
-- the jobs API answers 503 studio_migration_required and the worker waits; apply only after
-- Jakob's explicit yes ("ja 025"). 024 is left to the open retirement PR that already names it.
--
-- studio_jobs is the queue. The app role enqueues and reads (SELECT, INSERT); the worker role
-- claims with SELECT ... FOR UPDATE SKIP LOCKED and updates status, heartbeat, progress and
-- journal_url (SELECT, UPDATE; ops/neon-studio/roles/03-worker-grants.sql). Nobody deletes:
-- the rows are the job history. max_attempts and lease_seconds come from the job kind's contract
-- (packages/studio-registry/server/studio-jobs-contract.mjs) when the row is created.
-- A running job without a heartbeat for lease_seconds counts as interrupted: the worker queues it
-- again while attempts < max_attempts and otherwise marks it failed.
CREATE TABLE croupier_studio.studio_jobs (
  environment_id text NOT NULL CHECK (environment_id ~ '^[a-z][a-z0-9_-]{0,62}$'),
  workspace_id text NOT NULL CHECK (workspace_id ~ '^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$'),
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind ~ '^[a-z][a-z0-9-]{0,39}$'),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object' AND length(payload::text) <= 16384),
  status text NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  attempts integer NOT NULL CHECK (attempts BETWEEN 0 AND 20),
  max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 20),
  lease_seconds integer NOT NULL CHECK (lease_seconds BETWEEN 30 AND 86400),
  progress jsonb CHECK (progress IS NULL OR jsonb_typeof(progress) = 'object' AND length(progress::text) <= 16384),
  journal_url text CHECK (journal_url ~ '^https://[a-z0-9]+[.]private[.]blob[.]vercel-storage[.]com/croupier/jobs/[a-f0-9-]{36}/journal[.]json$'),
  created_by text NOT NULL CHECK (length(created_by) BETWEEN 1 AND 128),
  created_at timestamptz NOT NULL DEFAULT now(),
  available_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  heartbeat_at timestamptz,
  finished_at timestamptz,
  last_error text CHECK (length(last_error) BETWEEN 1 AND 2000),
  worker_id text CHECK (worker_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
  CHECK (attempts <= max_attempts),
  CHECK ((status IN ('succeeded', 'failed', 'cancelled')) = (finished_at IS NOT NULL)),
  CHECK (status <> 'running' OR started_at IS NOT NULL AND heartbeat_at IS NOT NULL AND worker_id IS NOT NULL AND attempts >= 1),
  CHECK (status <> 'queued' OR attempts < max_attempts),
  PRIMARY KEY (environment_id, workspace_id, id)
);
CREATE INDEX studio_jobs_queue_idx ON croupier_studio.studio_jobs (environment_id, workspace_id, status, available_at, created_at);
CREATE INDEX studio_jobs_time_idx ON croupier_studio.studio_jobs (environment_id, workspace_id, created_at DESC, id);
-- A cancel request from Admin. The app role only inserts (it has no UPDATE on studio_jobs); the
-- worker reads it, stops a running job at its next heartbeat and marks the job cancelled.
CREATE TABLE croupier_studio.studio_job_cancellations (
  environment_id text NOT NULL CHECK (environment_id ~ '^[a-z][a-z0-9_-]{0,62}$'),
  workspace_id text NOT NULL CHECK (workspace_id ~ '^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$'),
  job_id uuid NOT NULL,
  requested_by text NOT NULL CHECK (length(requested_by) BETWEEN 1 AND 128),
  requested_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (environment_id, workspace_id, job_id),
  FOREIGN KEY (environment_id, workspace_id, job_id)
    REFERENCES croupier_studio.studio_jobs (environment_id, workspace_id, id)
);
REVOKE ALL ON croupier_studio.studio_jobs, croupier_studio.studio_job_cancellations FROM PUBLIC;
