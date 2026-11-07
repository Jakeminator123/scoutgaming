// Kön sedd från workern (migrering 025). Workerns roll (ops/neon-studio/roles/03-worker-grants.sql) har
// SELECT och UPDATE på croupier_studio.studio_jobs och SELECT på studio_job_cancellations, inget annat:
// Studio köar, workern hämtar och avslutar. Varje sats är en egen autocommit; hämtningen låser raden med
// FOR UPDATE SKIP LOCKED i samma sats som den markeras running, så två workers aldrig tar samma jobb.
// Alla senare skrivningar är inhägnade med worker_id, försöksnumret och status running: en worker vars
// jobb redan räknats som avbrutet (livstecknet uteblev) kan inte skriva över det som hänt sedan.
import { STUDIO_WORKER_ID, isStudioJobId, studioJobErrorText, validateStudioJobProgress } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';

const SCOPE_ENV = /^[a-z][a-z0-9_-]{0,62}$/, SCOPE_WORKSPACE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/;
const FROM_CANCEL = `SELECT 1 FROM croupier_studio.studio_job_cancellations c
  WHERE c.environment_id=j.environment_id AND c.workspace_id=j.workspace_id AND c.job_id=j.id`;
// Kedjor (typen snabb, packages/studio-registry/server/snabb-chain.mjs): ett jobb med `efter` i payload väntar
// på det jobbet. Det hämtas först när föregående har lyckats, och avbryts i städningen när föregående har
// misslyckats, avbrutits eller inte finns. Kontraktet validerar `efter` som ett jobb-id; omvandlingen är skyddad,
// så en felaktig rad aldrig fäller hämtningen (den hittar då inget föregående jobb och avbryts).
const EFTER = `CASE WHEN j.payload->>'efter' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (j.payload->>'efter')::uuid END`;
const PREDECESSOR = status => `SELECT 1 FROM croupier_studio.studio_jobs p
  WHERE p.environment_id=j.environment_id AND p.workspace_id=j.workspace_id AND p.id = ${EFTER} AND p.status IN (${status})`;
const PREDECESSOR_ANY = `SELECT 1 FROM croupier_studio.studio_jobs p
  WHERE p.environment_id=j.environment_id AND p.workspace_id=j.workspace_id AND p.id = ${EFTER}`;
const CHAIN_READY = `(jsonb_typeof(j.payload->'efter') IS DISTINCT FROM 'string' OR EXISTS (${PREDECESSOR("'succeeded'")}))`;
/** Hur många led städningen avbryter per varv (en kedja har högst 40 jobb). */
const CHAIN_DEPTH = 40;
export const STATEMENT_TIMEOUT = '15000ms', LOCK_TIMEOUT = '5000ms';
/** Ett körande jobb från en död process på samma värd avslutas efter så här lång tid utan livstecken (maintain). */
export const ORPHAN_SECONDS = 120;
export const ORPHAN_ERROR = 'studio_worker_restarted: workern startade om under jobbet (processen dog, troligen slut på minne); inget livstecken sedan';
// Väntan före nästa försök efter ett fel: 30 s, 60 s, 120 s … högst 15 minuter.
export const retryDelaySeconds = attempts => Math.min(900, 30 * 2 ** Math.max(0, attempts - 1));

const job = row => row && Object.freeze({
  id: row.id, kind: row.kind, payload: row.payload, attempt: Number(row.attempts), maxAttempts: Number(row.max_attempts),
  leaseSeconds: Number(row.lease_seconds), createdBy: row.created_by,
});

/**
 * `pool` är en pool (pg.Pool): varje sats får en egen klient och transaktion. `client` är en redan
 * ansluten klient i anroparens egen transaktion (ett prov som håller ett radlås): satserna körs då
 * direkt på den. Exakt ett av dem anges; en klient tas aldrig för en pool, eftersom pg.Client också har
 * connect() och en andra anslutning av samma klient nekas ("Client has already been connected").
 */
export function createStudioJobQueue({ pool = null, client: owned = null, scope, workerId } = {}) {
  if ((pool === null) === (owned === null) || (pool !== null && (typeof pool.connect !== 'function' || typeof pool.query !== 'function'))
    || (owned !== null && typeof owned.query !== 'function')
    || !SCOPE_ENV.test(scope?.environment ?? '') || !SCOPE_WORKSPACE.test(scope?.workspaceId ?? '')
    || typeof workerId !== 'string' || !STUDIO_WORKER_ID.test(workerId)) throw new TypeError('studio_worker_queue_configuration');
  const base = [scope.environment, scope.workspaceId, workerId];
  // Neons pooler (PgBouncer, transaktionsläge) godtar inte statement_timeout som startparameter, och en
  // SET på sessionen kan följa med serveranslutningen till nästa klient. Varje sats körs därför i en egen
  // transaktion med SET LOCAL. En klient som anroparen äger körs som den är, i anroparens transaktion.
  const query = async (sql, values = []) => {
    if (owned) return owned.query(sql, [...base, ...values]);
    const client = await pool.connect();
    let begun = false, broken;
    try {
      await client.query('BEGIN'); begun = true;
      await client.query(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`);
      await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
      const result = await client.query(sql, [...base, ...values]);
      await client.query('COMMIT'); begun = false;
      return result;
    } catch (error) {
      // BEGIN som inte gick att köra, eller en ROLLBACK som misslyckas, betyder en anslutning i okänt
      // läge: den lämnas tillbaka med felet så att pg kastar den i stället för att återanvända den.
      if (!begun) broken = error;
      else await client.query('ROLLBACK').catch(rollbackError => { broken = rollbackError; });
      throw error;
    } finally { client.release(broken); }
  };
  const fence = current => {
    if (!isStudioJobId(current?.id) || !Number.isSafeInteger(current?.attempt)) throw new TypeError('studio_worker_job_invalid');
    return [current.id, current.attempt];
  };

  return Object.freeze({
    workerId,
    /** Sant när 025 är installerad och rollen når båda tabellerna. */
    async ready() {
      const { rows } = await query(`/* studio-worker:ready */ SELECT to_regclass('croupier_studio.studio_jobs') IS NOT NULL
        AND to_regclass('croupier_studio.studio_job_cancellations') IS NOT NULL AS ready
        WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND $3::text IS NOT NULL`);
      return rows[0]?.ready === true;
    },
    /**
     * Städning före varje hämtning: köade jobb med begärd avbrytning blir cancelled, köade jobb i en kedja vars
     * föregående jobb misslyckats eller avbrutits blir cancelled (led för led), och körande jobb utan
     * livstecken i lease_seconds köas igen (försök kvar) eller blir failed; begärd avbrytning vinner. Ett körande jobb
     * från en död process på samma värd (orphaned) avslutas likadant redan efter ORPHAN_SECONDS.
     */
    async maintain() {
      const cancelled = await query(`/* studio-worker:cancel-queued */ UPDATE croupier_studio.studio_jobs j
        SET status='cancelled', finished_at=now(), last_error='studio_job_cancelled'
        WHERE j.environment_id=$1 AND j.workspace_id=$2 AND $3::text IS NOT NULL AND j.status='queued' AND EXISTS (${FROM_CANCEL})
        RETURNING j.id::text AS id`);
      for (let depth = 0; depth < CHAIN_DEPTH; depth += 1) {
        const stopped = await query(`/* studio-worker:cancel-chain */ UPDATE croupier_studio.studio_jobs j
          SET status='cancelled', finished_at=now(), last_error='studio_job_chain_stopped: föregående steg lyckades inte'
          WHERE j.environment_id=$1 AND j.workspace_id=$2 AND $3::text IS NOT NULL AND j.status='queued'
            AND jsonb_typeof(j.payload->'efter') = 'string' AND (EXISTS (${PREDECESSOR("'failed', 'cancelled'")}) OR NOT EXISTS (${PREDECESSOR_ANY}))
          RETURNING j.id::text AS id`);
        if (!stopped.rows.length) break;
        cancelled.rows.push(...stopped.rows);
      }
      const stale = await query(`/* studio-worker:reap-stale */ WITH stale AS (
          SELECT j.id, EXISTS (${FROM_CANCEL}) AS cancel_requested FROM croupier_studio.studio_jobs j
          WHERE j.environment_id=$1 AND j.workspace_id=$2 AND $3::text IS NOT NULL AND j.status='running'
            AND j.heartbeat_at < now() - make_interval(secs => j.lease_seconds)
          ORDER BY j.heartbeat_at, j.id LIMIT 20 FOR UPDATE OF j SKIP LOCKED)
        UPDATE croupier_studio.studio_jobs j SET
          status = CASE WHEN s.cancel_requested THEN 'cancelled' WHEN j.attempts < j.max_attempts THEN 'queued' ELSE 'failed' END,
          finished_at = CASE WHEN s.cancel_requested OR j.attempts >= j.max_attempts THEN now() ELSE NULL END,
          available_at = CASE WHEN s.cancel_requested OR j.attempts >= j.max_attempts THEN j.available_at
            ELSE now() + make_interval(secs => LEAST(900, 30 * power(2, GREATEST(0, j.attempts - 1)))::integer) END,
          last_error = CASE WHEN s.cancel_requested THEN 'studio_job_cancelled' ELSE 'studio_job_stale: inget livstecken från workern' END
        FROM stale s WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.id=s.id
        RETURNING j.id::text AS id, j.status`);
      // Ett jobb som en tidigare process på samma värd (samma del före första ':' i worker_id) körde och som saknat
      // livstecken i ORPHAN_SECONDS: processen dog (Render startade om containern, t.ex. när minnet tog slut) och kan
      // inte avsluta det. Det avslutas som efter leasen, men direkt och med orsaken, i stället för att stå i leasens 15
      // minuter och bli stale. En levande process på samma värd har livstecken var 30:e sekund.
      const orphaned = await query(`/* studio-worker:reap-orphaned */ WITH orphan AS (
          SELECT j.id, EXISTS (${FROM_CANCEL}) AS cancel_requested FROM croupier_studio.studio_jobs j
          WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.status='running'
            AND j.worker_id IS DISTINCT FROM $3 AND split_part(j.worker_id, ':', 1) = split_part($3, ':', 1)
            AND j.heartbeat_at < now() - make_interval(secs => $4::integer)
          ORDER BY j.heartbeat_at, j.id LIMIT 20 FOR UPDATE OF j SKIP LOCKED)
        UPDATE croupier_studio.studio_jobs j SET
          status = CASE WHEN o.cancel_requested THEN 'cancelled' WHEN j.attempts < j.max_attempts THEN 'queued' ELSE 'failed' END,
          finished_at = CASE WHEN o.cancel_requested OR j.attempts >= j.max_attempts THEN now() ELSE NULL END,
          available_at = CASE WHEN o.cancel_requested OR j.attempts >= j.max_attempts THEN j.available_at
            ELSE now() + make_interval(secs => LEAST(900, 30 * power(2, GREATEST(0, j.attempts - 1)))::integer) END,
          last_error = CASE WHEN o.cancel_requested THEN 'studio_job_cancelled' ELSE $5::text END
        FROM orphan o WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.id=o.id
        RETURNING j.id::text AS id, j.status`, [ORPHAN_SECONDS, ORPHAN_ERROR]);
      return Object.freeze({ cancelled: cancelled.rows.map(row => row.id), stale: stale.rows.map(row => ({ id: row.id, status: row.status })),
        orphaned: orphaned.rows.map(row => ({ id: row.id, status: row.status })) });
    },
    /**
     * Hämtar det äldsta köade jobbet av en känd typ, eller null. Raden låses och markeras running i en sats.
     * Ett jobb i en kedja hämtas först när jobbet i `efter` har lyckats.
     */
    async claim(kinds) {
      if (!Array.isArray(kinds) || !kinds.length || kinds.some(kind => typeof kind !== 'string')) throw new TypeError('studio_worker_kinds_invalid');
      const { rows } = await query(`/* studio-worker:claim */ WITH next AS (
          SELECT j.id FROM croupier_studio.studio_jobs j
          WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.status='queued' AND j.available_at <= now()
            AND j.kind = ANY($4::text[]) AND NOT EXISTS (${FROM_CANCEL}) AND ${CHAIN_READY}
          ORDER BY j.available_at, j.created_at, j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED)
        UPDATE croupier_studio.studio_jobs j SET status='running', attempts=j.attempts+1, started_at=now(), heartbeat_at=now(), worker_id=$3
        FROM next WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.id=next.id
        RETURNING j.id::text AS id, j.kind, j.payload, j.attempts, j.max_attempts, j.lease_seconds, j.created_by`, [kinds]);
      return job(rows[0]) ?? null;
    },
    /**
     * Lämnar tillbaka ett nyss hämtat jobb som aldrig startade (workern stängs under hämtningen):
     * status queued igen och försöket räknas av, så nästa worker tar det direkt. Svarar sant när jobbet
     * fortfarande var vårt.
     */
    async release(current) {
      const { rowCount } = await query(`/* studio-worker:release */ UPDATE croupier_studio.studio_jobs j
        SET status='queued', attempts=j.attempts-1, heartbeat_at=NULL
        WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.worker_id=$3 AND j.id=$4::uuid AND j.attempts=$5 AND j.status='running'`,
      fence(current));
      return rowCount === 1;
    },
    /** Livstecken och stegen. {lost} när jobbet inte längre är vårt; {cancelRequested} när Admin bett om avbrott. */
    async heartbeat(current, progress) {
      const value = progress === undefined || progress === null ? null : JSON.stringify(validateStudioJobProgress(progress));
      const { rows } = await query(`/* studio-worker:heartbeat */ UPDATE croupier_studio.studio_jobs j
        SET heartbeat_at=now(), progress=COALESCE($6::jsonb, j.progress)
        WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.worker_id=$3 AND j.id=$4::uuid AND j.attempts=$5 AND j.status='running'
        RETURNING EXISTS (${FROM_CANCEL}) AS cancel_requested`, [...fence(current), value]);
      return rows[0] ? Object.freeze({ lost: false, cancelRequested: rows[0].cancel_requested === true }) : Object.freeze({ lost: true, cancelRequested: false });
    },
    /** Kedjans jobb (payload.kedja) av en typ, med id, status och steg: snabbjobbets kostnadstak läser deras journaler. */
    async chainJobs(kind, kedja) {
      if (typeof kind !== 'string' || !isStudioJobId(kedja)) throw new TypeError('studio_worker_chain_invalid');
      const { rows } = await query(`/* studio-worker:chain */ SELECT j.id::text AS id, j.status, j.payload->>'steg' AS steg FROM croupier_studio.studio_jobs j
        WHERE j.environment_id=$1 AND j.workspace_id=$2 AND $3::text IS NOT NULL AND j.kind=$4 AND j.payload->>'kedja'=$5 ORDER BY j.created_at, j.id LIMIT 200`, [kind, kedja]);
      return rows.map(row => Object.freeze({ id: row.id, status: row.status, steg: row.steg }));
    },
    /** Lagrets privata adress till journal.json (studioJobPrivateUrl); visas aldrig utanför servern. */
    async setJournalUrl(current, url) {
      const { rowCount } = await query(`/* studio-worker:journal */ UPDATE croupier_studio.studio_jobs j SET journal_url=$6::text
        WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.worker_id=$3 AND j.id=$4::uuid AND j.attempts=$5 AND j.status='running'`,
      [...fence(current), url]);
      return rowCount === 1;
    },
    /**
     * Avslutar försöket. succeeded och cancelled är slutliga; failed med retry köar jobbet igen när försök
     * finns kvar (available_at enligt retryDelaySeconds), annars blir det failed. Svarar med ny status,
     * eller null när jobbet inte längre var vårt.
     */
    async finish(current, { status, code, detail, retry = false }) {
      if (!['succeeded', 'failed', 'cancelled'].includes(status)) throw new TypeError('studio_worker_status_invalid');
      const error = status === 'succeeded' ? null : studioJobErrorText(code, detail);
      const requeue = status === 'failed' && retry === true;
      const { rows } = await query(`/* studio-worker:finish */ UPDATE croupier_studio.studio_jobs j SET
          status = CASE WHEN $7::boolean AND j.attempts < j.max_attempts THEN 'queued' ELSE $6::text END,
          finished_at = CASE WHEN $7::boolean AND j.attempts < j.max_attempts THEN NULL ELSE now() END,
          available_at = CASE WHEN $7::boolean AND j.attempts < j.max_attempts
            THEN now() + make_interval(secs => LEAST(900, 30 * power(2, GREATEST(0, j.attempts - 1)))::integer) ELSE j.available_at END,
          last_error = CASE WHEN $6::text = 'succeeded' THEN NULL ELSE COALESCE($8::text, j.last_error) END, heartbeat_at = now()
        WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.worker_id=$3 AND j.id=$4::uuid AND j.attempts=$5 AND j.status='running'
        RETURNING j.status`, [...fence(current), status, requeue, error]);
      return rows[0]?.status ?? null;
    },
  });
}
