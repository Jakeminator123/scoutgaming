// Studio-jobbens kö sedd från Studio (migrering 025). Approllen köar och läser: SELECT och INSERT på
// croupier_studio.studio_jobs och studio_job_cancellations, aldrig UPDATE eller DELETE och inga låsande
// läsningar. Workern (services/studio-worker) äger statusbytena med sin egen roll. Varje sats går genom
// Studio-registrets transaktion, så scope, lås och felsanering är desamma som för övriga Studio-skrivningar.
import { randomUUID } from 'node:crypto';
import { canonicalStudioJson, StudioStorageError } from '../../../packages/studio-registry/server/document-contract.mjs';
import { STUDIO_JOB_LIST_LIMIT, isStudioJobId, isStudioJobTerminal } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';

/** Hur länge en avslutad, inte avbruten snabbkedja håller sitt dealer-id (snabbReservations nedan). */
export const SNABB_RESERVATION_HOURS = 24;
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

  /**
   * Köar ett eller flera jobb för en dealer i en transaktion (talet: talbanken och sedan replikerna, tal-route.mjs): alla
   * eller inget, och bara när inget jobb av typerna i busyKinds för samma dealer (payload.dealerId) är köat eller körs.
   * Varje typ låses i fast ordning, så två samtidiga köningar med olika typer aldrig väntar på varandra; annars 409
   * studio_job_busy. entries är [{id, request}] med färdiga id (ett senare jobbs efter pekar på ett tidigare).
   * exclusiveKinds (GPU-platsen, talplats-route.mjs): typer där högst ett jobb får vara köat eller köras i hela miljön, oavsett
   * dealer; de låses före dealerlåsen (alltid i den ordningen, så två köningar aldrig väntar i kors) och ett sådant jobb för
   * någon annan dealer ger 409 studio_job_busy_environment.
   */
  async function enqueueDealerJobs(entries, { actor, dealerId, busyKinds, exclusiveKinds = [] }) {
    if (typeof actor !== 'string' || !actor) throw new StudioStorageError('studio_request_rejected', 403);
    const kindName = kind => typeof kind === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(kind);
    if (!Array.isArray(entries) || !entries.length || entries.length > 4 || !Array.isArray(busyKinds) || !busyKinds.length || busyKinds.length > 8
      || busyKinds.some(kind => !kindName(kind)) || !Array.isArray(exclusiveKinds) || exclusiveKinds.length > 4 || exclusiveKinds.some(kind => !kindName(kind) || !busyKinds.includes(kind))
      || typeof dealerId !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(dealerId)
      || entries.some(entry => entry?.request?.payload?.dealerId !== dealerId || !busyKinds.includes(entry.request.kind))) throw new StudioStorageError('studio_invalid_request', 400);
    for (const entry of entries) requireId(entry.id);
    const kinds = [...new Set(busyKinds)].sort(), exclusive = [...new Set(exclusiveKinds)].sort();
    return run(async client => {
      for (const kind of exclusive) await query(client, `/* studio-jobs:kind-lock */ SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2 || ':studio-jobs-kind:' || $3))`, [kind]);
      for (const kind of kinds) await query(client, `/* studio-jobs:dealer-lock */ SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2 || ':studio-jobs-dealer:' || $3 || ':' || $4))`, [kind, dealerId]);
      const busy = await query(client, `/* studio-jobs:dealer-busy */ SELECT 1 FROM croupier_studio.studio_jobs j
        WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.kind = ANY($3::text[]) AND j.payload->>'dealerId'=$4 AND j.status IN ('queued','running') LIMIT 1`, [kinds, dealerId]);
      if (busy.rows.length) throw new StudioStorageError('studio_job_busy', 409);
      if (exclusive.length) {
        const elsewhere = await query(client, `/* studio-jobs:kind-busy */ SELECT 1 FROM croupier_studio.studio_jobs j
          WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.kind = ANY($3::text[]) AND j.status IN ('queued','running') LIMIT 1`, [exclusive]);
        if (elsewhere.rows.length) throw new StudioStorageError('studio_job_busy_environment', 409);
      }
      const views = [];
      for (const { id, request } of entries) {
        const inserted = await query(client, `/* studio-jobs:enqueue-dealer */ INSERT INTO croupier_studio.studio_jobs
          (environment_id,workspace_id,id,kind,payload,status,attempts,max_attempts,lease_seconds,created_by)
          VALUES ($1,$2,$3::uuid,$4,$5::jsonb,'queued',0,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id::text AS id`,
        [id, request.kind, canonicalStudioJson(request.payload), request.maxAttempts, request.leaseSeconds, actor]);
        if (inserted.rows[0]?.id !== id) throw new StudioStorageError('studio_conflict', 409);
        views.push(studioJobView(await read(client, id)));
      }
      return views;
    });
  }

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
    /**
     * Köar flera jobb med givna id i en transaktion (snabbjobbets kedja, apps/admin/lib/snabb-api.mjs): alla
     * eller inget. Ett id som redan finns (samma begäran två gånger) ger 409 studio_conflict.
     */
    async enqueueMany(entries, { actor, uniqueName = null }) {
      if (typeof actor !== 'string' || !actor) throw new StudioStorageError('studio_request_rejected', 403);
      if (!Array.isArray(entries) || !entries.length || entries.length > 40) throw new StudioStorageError('studio_invalid_request', 400);
      for (const entry of entries) requireId(entry?.id);
      return run(async client => {
        // uniqueName {namn, kinds}: ett nytt snabbjobbs dealer-id får inte finnas i något jobb av typerna. Låset
        // (transaktionens rådgivande lås) gör kontrollen och skrivningen till ett steg mot samtidiga köningar.
        if (uniqueName) {
          await query(client, `/* studio-jobs:name-lock */ SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2 || ':studio-jobs-namn'))`);
          const taken = await query(client, `/* studio-jobs:name-taken */ SELECT 1 FROM croupier_studio.studio_jobs j
            WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.kind = ANY($3::text[]) AND j.payload->>'namn' = $4 LIMIT 1`, [uniqueName.kinds, uniqueName.namn]);
          if (taken.rows.length) throw new StudioStorageError('studio_job_name_taken', 409);
        }
        const views = [];
        for (const { id, request } of entries) {
          const inserted = await query(client, `/* studio-jobs:enqueue-chain */ INSERT INTO croupier_studio.studio_jobs
            (environment_id,workspace_id,id,kind,payload,status,attempts,max_attempts,lease_seconds,created_by)
            VALUES ($1,$2,$3::uuid,$4,$5::jsonb,'queued',0,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id::text AS id`,
          [id, request.kind, canonicalStudioJson(request.payload), request.maxAttempts, request.leaseSeconds, actor]);
          if (inserted.rows[0]?.id !== id) throw new StudioStorageError('studio_conflict', 409);
          views.push(studioJobView(await read(client, id)));
        }
        return views;
      });
    },
    /**
     * Köar ett jobb när inget annat jobb av samma typ för samma dealer (payload.dealerId) är köat eller körs (talbanken,
     * talbank-route.mjs). Låset gör kontrollen och skrivningen till ett steg mot två samtidiga klick; annars 409 studio_job_busy.
     * busyKinds: typerna som räknas som upptaget (förval jobbets egen typ; talet ger talbank och repliker).
     */
    async enqueueExclusive(request, { actor, dealerId, busyKinds = [request?.kind] }) {
      const id = newId();
      return (await enqueueDealerJobs([{ id, request }], { actor, dealerId, busyKinds }))[0];
    },
    enqueueDealerJobs,
    /** Dealerna (payload.dealerId) som har ett köat eller körande jobb av typerna, sorterade (GPU-platsens tak, talplats-route.mjs). */
    async activeDealers(kinds) {
      const list = [].concat(kinds);
      if (!list.length || list.length > 8 || list.some(kind => typeof kind !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(kind))) throw new StudioStorageError('studio_invalid_request', 400);
      return run(async client => (await query(client, `/* studio-jobs:active-dealers */ SELECT DISTINCT j.payload->>'dealerId' AS dealer FROM croupier_studio.studio_jobs j
        WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.kind = ANY($3::text[]) AND j.status IN ('queued','running') AND j.payload ? 'dealerId'
        ORDER BY 1 LIMIT 100`, [list])).rows.map(row => row.dealer).filter(dealer => typeof dealer === 'string'));
    },
    /** De senaste jobben av en typ för en dealer (payload.dealerId), nyast först. */
    async listForDealer(kind, dealerId, limit = 5) {
      if (typeof dealerId !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(dealerId)) throw new StudioStorageError('studio_invalid_request', 400);
      return run(async client => (await query(client, `/* studio-jobs:list-dealer */ SELECT ${COLUMNS} ${FROM}
        WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.kind=$3 AND j.payload->>'dealerId'=$4
        ORDER BY j.created_at DESC, j.id DESC LIMIT $5`, [kind, dealerId, Math.min(20, Math.max(1, limit))])).rows.map(studioJobView));
    },
    /** Alla jobb av en typ som hör till en kedja (payload.kedja), i kedjans ordning. */
    async listChain(kind, kedja) {
      requireId(kedja);
      return run(async client => (await query(client, `/* studio-jobs:list-chain */ SELECT ${COLUMNS} ${FROM}
        WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.kind=$3 AND j.payload->>'kedja'=$4
        ORDER BY j.created_at, j.id LIMIT 200`, [kind, kedja])).rows.map(studioJobView));
    },
    /** Kedjornas id, senast startade först (planjobben: payload.steg = 'plan'). */
    async listChainIds(kind, limit = 10) {
      return run(async client => [...new Set((await query(client, `/* studio-jobs:list-chains */ SELECT j.payload->>'kedja' AS kedja FROM croupier_studio.studio_jobs j
        WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.kind=$3 AND j.payload->>'steg'='plan'
        ORDER BY j.created_at DESC, j.id DESC LIMIT $4`, [kind, Math.min(50, Math.max(1, limit)) * 4])).rows.map(row => row.kedja).filter(isStudioJobId))].slice(0, limit));
    },
    /** Namnen (payload.namn) i jobben av typerna: snabbjobbets dealer-id får inte krocka med ett annat jobbs mapp. */
    async recentNames(kinds) {
      return run(async client => (await query(client, `/* studio-jobs:recent-names */ SELECT DISTINCT j.payload->>'namn' AS namn FROM croupier_studio.studio_jobs j
        WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.kind = ANY($3::text[]) AND j.payload ? 'namn'`, [[].concat(kinds)])).rows.map(row => row.namn).filter(Boolean));
    },
    /**
     * Snabbjobbens reserverade dealer-id bland ids (snabb-reservation.mjs): en riktig kedja (prov false) som har köat
     * steg efter planen och vars import inte har lyckats håller sitt id
     *   - så länge något av kedjans jobb är köat eller körs, och annars
     *   - i SNABB_RESERVATION_HOURS efter att kedjans senaste jobb avslutades, så att en misslyckad kedja kan försöka
     *     igen utan att tappa sitt id.
     * En avbruten kedja (kedjans senaste jobb har en begärd avbrytning) släpper id:t direkt. Svarar med Map(dealer-id → kedja).
     */
    async snabbReservations(ids) {
      return run(async client => new Map((await query(client, `/* studio-jobs:snabb-reservations */ WITH chains AS (
          SELECT j.payload->>'kedja' AS kedja, min(j.payload->>'namn') AS namn,
            bool_or(j.status IN ('queued', 'running')) AS active,
            bool_or(j.payload->>'steg' = 'import' AND j.status = 'succeeded') AS imported,
            bool_or(j.payload->>'steg' <> 'plan') AS started,
            max(j.finished_at) AS finished_at, max((j.payload->>'nr')::int) AS last_nr
          FROM croupier_studio.studio_jobs j
          WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.kind='snabb' AND j.payload->>'namn' = ANY($3::text[]) AND j.payload->>'prov' = 'false'
          GROUP BY j.payload->>'kedja')
        SELECT c.namn, c.kedja FROM chains c
        WHERE c.started AND NOT c.imported AND (c.active OR (c.finished_at > now() - make_interval(hours => $4::int)
          AND NOT EXISTS (SELECT 1 FROM croupier_studio.studio_jobs l JOIN croupier_studio.studio_job_cancellations x
              ON x.environment_id=l.environment_id AND x.workspace_id=l.workspace_id AND x.job_id=l.id
            WHERE l.environment_id=$1 AND l.workspace_id=$2 AND l.kind='snabb' AND l.payload->>'kedja' = c.kedja AND (l.payload->>'nr')::int = c.last_nr)))`,
      [ids, SNABB_RESERVATION_HOURS])).rows.map(row => [row.namn, row.kedja])));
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
