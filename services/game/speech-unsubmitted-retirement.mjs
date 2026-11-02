import { createHash } from 'node:crypto';
import { canonicalStudioJson, validateStudioScope, StudioStorageError } from '../../packages/studio-registry/server/document-contract.mjs';
import { MOVING_DRIFT_OBSERVATION_MAX_AGE_MS } from '../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import { verifyMovingSpeechBinding } from './moving-speech-binding.mjs';

const HASH = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SHA = /^[a-f0-9]{40}$/;
const keys = (value, expected) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === expected.split(',').sort().join(',');
const fail = (suffix, status = 409) => { throw new StudioStorageError(`generated_speech_retirement_${suffix}`, status); };
const digest = value => createHash('sha256').update(canonicalStudioJson(value)).digest('hex');
const same = (a, b) => canonicalStudioJson(a) === canonicalStudioJson(b);
const number = value => {
  const result = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(result) || result < 0) fail('invalid');
  return result;
};
const normalize = row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key,
  value !== null && /(?:_ms|_fence|_micro_usd|^fence$|^revision$)/.test(key) ? number(value) : value]));
const freeze = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
const clone = value => JSON.parse(canonicalStudioJson(value));
const validPlan = plan => {
  if (plan?.schemaVersion !== 1 || plan.kind !== 'unsubmitted-moving-reservation'
    || !HASH.test(plan.planHash ?? '') || digest(plan.tuple) !== plan.planHash) fail('plan_invalid', 422);
  return freeze(clone(plan));
};

/** Server construction dependencies, never operator-supplied receipts/callbacks.
 * verifyWriterHistory({plan,evidenceRef,throughMs}) MUST read a trusted provenance store:
 * {kind:'exclusive-commit-before-submit-history',schemaVersion:1,planHash,
 *  source:'deployment-history',evidenceSha256,writerShas:[fullGitSha,...],
 *  coveredFromMs,coveredThroughMs}. Coverage must include EVERY writer from
 * reservation through the fresh drain observation, proving committed request THEN GPU
 * submission markers before POST and no writer restoring either to reserved.
 * A source SHA, a user checkbox or present-day code alone is not this proof.
 *
 * observeDrain({plan}) MUST resolve current scope/endpoint/bank from trusted
 * configuration and use createMovingDriftObserver's fresh GET-only observation:
 * {schemaVersion:1,planHash,source:'moving-drift-observer',evidenceSha256,
 *  scope,endpointId,binding,observation}. It must not echo caller identities
 * instead of resolving them. No production provenance resolver is provided here.
 *
 * resolveTarget({client}) MUST attest the CURRENT physical transaction connection:
 * {schemaVersion:1,source:'connection-target-attestation',authority,clusterId,
 *  branchId,databaseId}. IDs must be stable and distinguish cloned branches.
 * Connection provenance plus an independently verified provider binding may be
 * used; a configured hostname/ID, a copied database marker or the plan itself is
 * not proof. Never cache one identity for a pool that can switch targets. This
 * runs under SQL locks: no network/provider calls. No production resolver is
 * supplied; missing/unverifiable connection identity closes even planning.
 */
export function createUnsubmittedReservationRetirement({ environment, transaction, evidence, resolveTarget } = {}) {
  if (resolveTarget !== undefined && typeof resolveTarget !== 'function') fail('configuration', 422);
  if (evidence !== undefined && (!evidence || typeof evidence.verifyWriterHistory !== 'function'
    || typeof evidence.observeDrain !== 'function')) fail('configuration', 422);
  const verifyWriterHistory = evidence?.verifyWriterHistory.bind(evidence);
  const observeDrain = evidence?.observeDrain.bind(evidence);
  // JSON, copied tokens and receipts from another journal instance cannot apply.
  const verified = new WeakMap();
  const query = async (client, tag, sql, values = []) => (await client.query(`/* speech:retirement_${tag} */ ${sql}`, values)).rows;
  const one = async (...args) => {
    const rows = await query(...args);
    if (rows.length !== 1) fail('tuple_mismatch');
    return normalize(rows[0]);
  };
  const scopeOf = scope => {
    scope = validateStudioScope(scope);
    if (scope.environment !== environment) fail('scope_mismatch');
    return scope;
  };
  const fresh = (stamp, time) => Number.isSafeInteger(stamp) && stamp >= 0 && stamp <= time
    && time - stamp <= MOVING_DRIFT_OBSERVATION_MAX_AGE_MS;

  async function snapshot(client, time, scope, sessionId) {
    if (!resolveTarget) fail('target_unavailable', 503);
    let identity;
    try { identity = freeze(clone(await resolveTarget({ client }))); }
    catch { fail('target_unverified', 503); }
    if (!keys(identity, 'schemaVersion,source,authority,clusterId,branchId,databaseId')
      || identity.schemaVersion !== 1 || identity.source !== 'connection-target-attestation'
      || ['authority', 'clusterId', 'branchId', 'databaseId'].some(key => typeof identity[key] !== 'string' || !ID.test(identity[key]))) fail('target_unverified', 503);
    const readiness = await query(client, 'ready', `SELECT
      to_regclass('croupier_studio.moving_speech_bindings') IS NOT NULL AS binding,
      to_regclass('croupier_studio.moving_drift_control') IS NOT NULL AS drift`);
    if (!readiness[0]?.binding || !readiness[0]?.drift) fail('schema_required', 503);
    // Coordinates aid review, but collide across independent/cloned targets.
    const coordinates = await one(client, 'target', 'SELECT current_database() AS database, current_user AS role, inet_server_addr()::text AS address, inet_server_port() AS port');
    const target = { identity, coordinates };
    const admission = await one(client, 'admission', 'SELECT revision,state FROM croupier_studio.moving_drift_control WHERE environment_id=$1 FOR UPDATE', [environment]);
    const session = await one(client, 'session', 'SELECT * FROM croupier_studio.gpu_sessions WHERE environment_id=$1 AND session_id=$2 FOR UPDATE', [environment, sessionId]);
    const moving = await one(client, 'binding', 'SELECT * FROM croupier_studio.moving_speech_bindings WHERE environment_id=$1 AND session_id=$2 FOR UPDATE', [environment, sessionId]);
    const request = await one(client, 'request', 'SELECT * FROM croupier_studio.speech_requests WHERE environment_id=$1 AND request_key=$2 FOR UPDATE', [environment, moving.request_key]);
    const lease = await one(client, 'lease', "SELECT * FROM croupier_studio.speech_execution_leases WHERE environment_id=$1 AND resource='stream-session' FOR UPDATE", [environment]);
    const reservations = (await query(client, 'reservations', `SELECT environment_id,session_id,to_char(day,'YYYY-MM-DD') AS day,reserved_micro_usd
      FROM croupier_studio.gpu_reservations WHERE environment_id=$1 AND session_id=$2 ORDER BY day FOR UPDATE`, [environment, sessionId])).map(normalize);
    let binding;
    try { binding = verifyMovingSpeechBinding(moving.binding); } catch { fail('binding_mismatch'); }
    if (moving.workspace_id !== scope.workspaceId || binding.sessionId !== sessionId) fail('binding_mismatch');
    const dealer = admission.state?.dealers?.[binding.dealerId];
    const off = value => value?.mode === 'off' && value.profileId === null && value.endsAtMs === null;
    if (admission.state?.schemaVersion !== 1 || admission.state.revision !== admission.revision
      || !off(admission.state.desired) || !dealer || !off(dealer.desired)) fail('admission_not_closed');
    if (session.state !== 'reserved' || request.state !== 'reserved' || request.capability !== 'stream'
      || ['job_id', 'cancel_requested_at_ms', 'terminal_status', 'terminal_reason', 'released_at_ms'].some(key => session[key] !== null)
      || ['package_id', 'package_metadata', 'safe_error'].some(key => request[key] !== null)
      || request.created_at_ms !== request.updated_at_ms || request.created_at_ms !== session.created_at_ms
      || moving.created_at_ms !== session.created_at_ms || session.created_at_ms > time
      || request.lease_resource !== 'stream-session' || session.lease_resource !== 'stream-session'
      || request.holder_id !== session.holder_id || request.lease_fence !== session.lease_fence
      || lease.holder_id !== session.holder_id || lease.fence !== session.lease_fence
      || lease.recovery_only !== false || lease.expires_at_ms > time || lease.expires_at_ms < session.created_at_ms
      || session.worker_id !== `croupier-${sessionId}`) fail('not_unsubmitted');
    if (!reservations.length || reservations.length > 2 || reservations.some(row => row.reserved_micro_usd !== moving.reserved_micro_usd)) fail('budget_mismatch');
    return { target, scope, session, request, moving, lease, reservations, admission };
  }
  async function compare(plan, work = async () => undefined) {
    const scope = scopeOf(plan.tuple.scope), sessionId = plan.tuple.session.session_id;
    return transaction(async (client, time) => {
      const tuple = await snapshot(client, time, scope, sessionId);
      if (!same(tuple, plan.tuple)) fail('plan_changed');
      return work(client, time, tuple);
    }, scope, undefined, true);
  }
  function validateEvidence(plan, writer, drain, time) {
    if (!keys(writer, 'schemaVersion,kind,source,planHash,evidenceSha256,writerShas,coveredFromMs,coveredThroughMs')
      || writer.schemaVersion !== 1 || writer.kind !== 'exclusive-commit-before-submit-history'
      || writer.source !== 'deployment-history' || writer.planHash !== plan.planHash || !HASH.test(writer.evidenceSha256 ?? '')
      || !Array.isArray(writer.writerShas) || !writer.writerShas.length || writer.writerShas.length > 128
      || writer.writerShas.some(sha => !SHA.test(sha))
      || !Number.isSafeInteger(writer.coveredFromMs) || writer.coveredFromMs < 0 || writer.coveredFromMs > plan.tuple.session.created_at_ms
      || !Number.isSafeInteger(writer.coveredThroughMs) || writer.coveredThroughMs < plan.tuple.lease.expires_at_ms
      || !fresh(writer.coveredThroughMs, time)) fail('writer_unverified');
    const observation = drain?.observation;
    if (!keys(drain, 'schemaVersion,source,planHash,evidenceSha256,scope,endpointId,binding,observation')
      || !keys(observation, 'observedAtMs,workers,busyJobs,queuedJobs,workersMin,workersMax')
      || drain.schemaVersion !== 1 || drain.source !== 'moving-drift-observer' || drain.planHash !== plan.planHash
      || !HASH.test(drain.evidenceSha256 ?? '') || !same(drain.scope, plan.tuple.scope)
      || drain.endpointId !== plan.tuple.session.endpoint_id || !same(drain.binding, plan.tuple.moving.binding)
      || !fresh(observation?.observedAtMs, time) || !Array.isArray(observation.workers) || observation.workers.length
      || observation.busyJobs !== 0 || observation.queuedJobs !== 0 || observation.workersMin !== 0 || observation.workersMax !== 1) fail('drain_unverified');
    if (writer.coveredThroughMs < observation.observedAtMs) fail('writer_unverified');
  }
  return Object.freeze({
    async planUnsubmittedReservation({ scope, sessionId } = {}) {
      scope = scopeOf(scope);
      if (typeof sessionId !== 'string' || !/^[a-f0-9]{32}$/.test(sessionId)) fail('invalid', 422);
      return transaction(async (client, time) => {
        const tuple = await snapshot(client, time, scope, sessionId);
        return freeze({ schemaVersion: 1, kind: 'unsubmitted-moving-reservation', tuple, planHash: digest(tuple) });
      }, scope, undefined, true);
    },
    async verifyUnsubmittedReservation({ plan, evidenceRef } = {}) {
      plan = validPlan(plan);
      if (!verifyWriterHistory || !observeDrain) fail('evidence_unavailable', 503);
      if (typeof evidenceRef !== 'string' || !ID.test(evidenceRef)) fail('evidence_reference', 422);
      await compare(plan);
      // Both trusted reads are OUTSIDE SQL locks. Nothing here can submit/ensure.
      let writer, drain;
      try {
        drain = freeze(clone(await observeDrain({ plan })));
        writer = freeze(clone(await verifyWriterHistory({ plan, evidenceRef, throughMs: drain.observation?.observedAtMs })));
      } catch { fail('evidence_unavailable', 503); }
      return compare(plan, async (_client, time) => {
        validateEvidence(plan, writer, drain, time);
        const token = Object.freeze({ planHash: plan.planHash, writerEvidenceSha256: writer.evidenceSha256,
          drainEvidenceSha256: drain.evidenceSha256, expiresAtMs: drain.observation.observedAtMs + MOVING_DRIFT_OBSERVATION_MAX_AGE_MS });
        verified.set(token, { plan, writer, drain });
        return token;
      });
    },
    async retireUnsubmittedReservation({ plan, verification, recoveryHolderId } = {}) {
      plan = validPlan(plan);
      if (typeof recoveryHolderId !== 'string' || !ID.test(recoveryHolderId)) fail('invalid', 422);
      const receipt = verification && verified.get(verification);
      if (!receipt || !same(receipt.plan, plan)) fail('verification_required');
      verified.delete(verification); // One attempt, including rollback/uncertain COMMIT.
      return compare(plan, async (client, time, tuple) => {
        validateEvidence(plan, receipt.writer, receipt.drain, time);
        const ready = await query(client, 'apply_ready', `SELECT EXISTS(SELECT 1 FROM croupier_studio.storage_migrations WHERE version='024') AS present`);
        if (ready[0]?.present !== true) fail('schema_required', 503);
        const { session, request, lease } = tuple, fence = number(lease.fence + 1);
        // New, recovery-only fencing is atomic with both terminal transitions.
        // Its immediate expiry leaves no live lease after this completed operation.
        await one(client, 'fence_cas', `UPDATE croupier_studio.speech_execution_leases SET holder_id=$3,fence=$4,recovery_only=true,expires_at_ms=$5
          WHERE environment_id=$1 AND resource='stream-session' AND holder_id=$6 AND fence=$2 AND expires_at_ms=$7
          AND recovery_only=false AND expires_at_ms<=$5 RETURNING *`,
        [environment, lease.fence, recoveryHolderId, fence, time, lease.holder_id, lease.expires_at_ms]);
        await one(client, 'request_cas', `UPDATE croupier_studio.speech_requests SET state='failed',safe_error='generated_speech_unsubmitted_retired',updated_at_ms=$3
          WHERE environment_id=$1 AND request_key=$2 AND state='reserved' AND capability='stream'
          AND lease_resource='stream-session' AND holder_id=$4 AND lease_fence=$5 AND created_at_ms=$6 AND updated_at_ms=$6
          AND package_id IS NULL AND package_metadata IS NULL AND safe_error IS NULL RETURNING *`,
        [environment, request.request_key, time, request.holder_id, request.lease_fence, request.created_at_ms]);
        const retainedEvidence = { schemaVersion: 1, planHash: plan.planHash, target: tuple.target, originalLease: lease,
          writer: receipt.writer, drain: receipt.drain };
        await one(client, 'session_cas', `UPDATE croupier_studio.gpu_sessions SET holder_id=$3,lease_fence=$4,state='terminal',
          terminal_status='CANCELLED',terminal_reason='unsubmitted_reservation',released_at_ms=$5,retirement_evidence=$9::jsonb
          WHERE environment_id=$1 AND session_id=$2 AND state='reserved' AND holder_id=$6 AND lease_fence=$7 AND created_at_ms=$8
          AND lease_resource='stream-session' AND job_id IS NULL AND cancel_requested_at_ms IS NULL
          AND terminal_status IS NULL AND terminal_reason IS NULL AND released_at_ms IS NULL AND retirement_evidence IS NULL RETURNING *`,
        [environment, session.session_id, recoveryHolderId, fence, time, session.holder_id, session.lease_fence, session.created_at_ms, JSON.stringify(retainedEvidence)]);
        return Object.freeze({ sessionId: session.session_id, key: request.request_key, planHash: plan.planHash,
          terminalReason: 'unsubmitted_reservation', releasedAt: time, recoveryFence: fence });
      });
    },
  });
}
