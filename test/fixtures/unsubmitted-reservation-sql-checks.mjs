import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createSpeechJournal } from '../../services/game/postgres-speech-journal.mjs';
import { MOVING_DRIFT_OBSERVATION_MAX_AGE_MS } from '../../packages/presentation/contracts/moving-drift/moving-drift.mjs';

const code = expected => error => error?.code === `generated_speech_retirement_${expected}`;
const off = { mode: 'off', profileId: null, endsAtMs: null };
const hashes = value => value.repeat(64);

/** Real SQL on isolated PGlite AND CI's localhost PostgreSQL. PGlite serializes
 * clients; only the latter proves cross-session locks. No provider is connected. */
export async function runUnsubmittedReservationSqlChecks({ pool, schemaReady = true, clonePool }) {
  const checks = [];
  const check = async (name, run) => { await run(); checks.push(name); };
  // Test-only connection provenance: this harness owns the distinct pool objects
  // and records which one actually issued each transaction client. IDs are NOT
  // rows copied with database contents or a production/provider attestation.
  const targets = new WeakMap([[pool, randomUUID()]]);
  async function fixture({ expire = true, evidence = true, target = true } = {}) {
    let time = Date.parse('2026-11-01T12:00:00Z'), active = 0, fault, rollbackCommit = false, loseCommitAck = false, writerPatch, drainPatch, targetPatch, duringRead;
    let currentPool = pool;
    const connections = new WeakMap();
    const trace = [], reads = { writer: 0, drain: 0, submit: 0 };
    const scope = { environment: `qa_retire_${randomBytes(8).toString('hex')}`, workspaceId: 'retirement' };
    const sessionId = randomBytes(16).toString('hex'), mediaId = randomUUID();
    const binding = { schemaVersion: 1, releaseSha256: hashes('4'), dealerId: 'fixture-dealer', workerAvatar: 'fixture-dealer',
      profileRevision: hashes('5'), sourceSetSha256: hashes('6'), avatarSha256: hashes('7'), bankReceiptSha256: hashes('8'),
      sessionId, attemptId: 'attempt-one', nonce: hashes('9') };
    const wrapped = { async connect() {
      const connectedPool = currentPool, client = await connectedPool.connect(); let began = false;
      const connection = { async query(sql, values) {
        trace.push(sql);
        if (fault && sql.includes(fault)) { fault = undefined; throw Error('fixture SQL failure'); }
        const result = await client.query(sql === 'COMMIT' && rollbackCommit ? 'ROLLBACK' : sql, values);
        if (sql === 'COMMIT') rollbackCommit = false;
        if (sql.startsWith('BEGIN')) { began = true; active++; }
        if (['COMMIT', 'ROLLBACK'].includes(sql) && began) { began = false; active--; }
        // The SQL engine has really committed; only its acknowledgement is lost.
        if (sql === 'COMMIT' && loseCommitAck) { loseCommitAck = false; throw Error('fixture lost committed acknowledgement'); }
        return result;
      }, release: () => client.release() };
      connections.set(connection, connectedPool);
      return connection;
    } };
    async function retirementTargetResolver({ client }) {
      assert.ok(active > 0, 'target attestation uses the active transaction client');
      const connectedPool = connections.get(client), id = targets.get(connectedPool);
      assert.ok(id, 'unregistered connections are never attested');
      const [{ database }] = (await client.query('SELECT current_database() AS database')).rows;
      const result = { schemaVersion: 1, source: 'connection-target-attestation', authority: 'isolated-fixture',
        clusterId: id, branchId: id, databaseId: database };
      return targetPatch ? targetPatch(result) : result;
    }
    const retirementEvidence = {
      submit() { reads.submit++; throw Error('retirement must never submit'); },
      ensure() { reads.submit++; throw Error('retirement must never ensure'); },
      async verifyWriterHistory({ plan, evidenceRef }) {
        assert.equal(active, 0, 'trusted writer read must be outside SQL transaction'); reads.writer++;
        assert.equal(evidenceRef, 'fixture-attestation');
        if (duringRead) await duringRead();
        const result = { schemaVersion: 1, kind: 'exclusive-commit-before-submit-history', source: 'deployment-history',
          planHash: plan.planHash, evidenceSha256: hashes('a'), writerShas: ['b'.repeat(40)],
          coveredFromMs: plan.tuple.session.created_at_ms, coveredThroughMs: time };
        return writerPatch ? writerPatch(result) : result;
      },
      async observeDrain({ plan }) {
        assert.equal(active, 0, 'trusted drain read must be outside SQL transaction'); reads.drain++;
        const result = { schemaVersion: 1, source: 'moving-drift-observer', planHash: plan.planHash,
          evidenceSha256: hashes('c'), scope, endpointId: 'fixture-endpoint', binding,
          observation: { observedAtMs: time, workers: [], busyJobs: 0, queuedJobs: 0, workersMin: 0, workersMax: 1 } };
        return drainPatch ? drainPatch(result) : result;
      },
    };
    const options = { pool: wrapped, environmentId: scope.environment, now: () => time,
      ...(target ? { retirementTargetResolver } : {}),
      ...(evidence ? { retirementEvidence } : {}) };
    const journal = await createSpeechJournal(options);
    const media = { id: mediaId, sha256: hashes('3'), contentType: 'video/mp4', pathname: `fixture/${mediaId}.mp4`,
      classification: { dealerId: binding.dealerId, kind: 'idle' } };
    await pool.query("INSERT INTO croupier_studio.documents(environment_id,workspace_id,kind,revision,value) VALUES($1,$2,'project','project-one',jsonb_build_object('revision','project-one'))", [scope.environment, scope.workspaceId]);
    await pool.query("INSERT INTO croupier_studio.media_records(environment_id,workspace_id,id,revision,record) VALUES($1,$2,$3,'media-one',$4::jsonb)", [scope.environment, scope.workspaceId, mediaId, JSON.stringify(media)]);
    await pool.query('INSERT INTO croupier_studio.moving_drift_control(environment_id,revision,state) VALUES($1,1,$2::jsonb)',
      [scope.environment, JSON.stringify({ schemaVersion: 1, revision: 1, desired: off, dealers: { [binding.dealerId]: { desired: off } } })]);
    await journal.initializeBudgetPolicy({ dailyBudgetMicroUsd: 1000000, confirmation: 'verified-new-empty-cost-journal' });
    const lease = await journal.acquireLease({ resource: 'stream-session', holderId: 'original-writer', ttlMs: 1000 });
    const reserved = await journal.reserveMovingSession({ scope, ownerHash: hashes('a'), requestId: 'original-request', fingerprint: hashes('b'),
      binding, mediaReferences: [{ id: mediaId, sha256: media.sha256, pathname: media.pathname, revision: 'media-one' }], projectRevision: 'project-one',
      budgetId: 'fixture-grant', totalBudgetMicroUsd: 500000, sessionId, endpointId: 'fixture-endpoint', lease,
      reserveMicroUsd: 250000, currentBudgetMicroUsd: 1000000, workerState: { workers: 0, busy: 0, available: 0 } });
    if (expire) time += 1000;
    const plan = () => journal.planUnsubmittedReservation({ scope, sessionId });
    const verify = plan => journal.verifyUnsubmittedReservation({ plan, evidenceRef: 'fixture-attestation' });
    const apply = async (plan, verification) => journal.retireUnsubmittedReservation({ plan, verification: verification ?? await verify(plan), recoveryHolderId: 'retirement-owner' });
    const read = async table => (await pool.query(`SELECT * FROM croupier_studio.${table} WHERE environment_id=$1 ORDER BY 1,2`, [scope.environment])).rows;
    const costs = async () => ({ days: await read('gpu_reservations'), policy: await read('gpu_budget_policies'), moving: await read('moving_speech_bindings') });
    const mutate = (table, assignment, values = []) => pool.query(`UPDATE croupier_studio.${table} SET ${assignment} WHERE environment_id=$1`, [scope.environment, ...values]);
    return { journal, options, lease, reserved, scope, sessionId, trace, reads, plan, verify, apply, read, costs, mutate,
      advance: ms => { time += ms; }, failAt: tag => { fault = tag; },
      rollbackCommit: () => { rollbackCommit = true; },
      loseCommitAck: () => { loseCommitAck = true; },
      target: patch => { targetPatch = patch; },
      switchPool: next => { currentPool = next; },
      writer: patch => { writerPatch = patch; }, drain: patch => { drainPatch = patch; }, onRead: callback => { duringRead = callback; } };
  }

  if (!schemaReady) {
    await check('pending migration permits plans but refuses apply without writes', async () => {
      const f = await fixture(), plan = await f.plan(), proof = await f.verify(plan);
      const before = { session: await f.read('gpu_sessions'), request: await f.read('speech_requests'), lease: await f.read('speech_execution_leases') };
      await assert.rejects(f.apply(plan, proof), code('schema_required'));
      assert.deepEqual({ session: await f.read('gpu_sessions'), request: await f.read('speech_requests'), lease: await f.read('speech_execution_leases') }, before);
    });
    return checks;
  }

  await check('pre-submit retirement fences originals, preserves spent keys and all costs, with no provider POST', async () => {
    const f = await fixture({ expire: false });
    const uncertain = await f.journal.claimRequest({ ownerHash: hashes('d'), requestId: 'other-uncertain', fingerprint: hashes('e'), capability: 'stream', lease: f.lease });
    await f.journal.markRequestSubmissionStarted({ key: uncertain.key, lease: f.lease });
    await f.journal.failRequest({ key: uncertain.key, lease: f.lease });
    const unchanged = (await f.read('speech_requests')).find(row => row.request_key === uncertain.key);
    f.advance(1000);
    const plan = await f.plan(), costs = await f.costs();
    const before = { sessions: await f.read('gpu_sessions'), requests: await f.read('speech_requests'), leases: await f.read('speech_execution_leases') };
    const verification = await f.verify(plan);
    assert.deepEqual({ sessions: await f.read('gpu_sessions'), requests: await f.read('speech_requests'), leases: await f.read('speech_execution_leases') }, before, 'plan/verify have no durable writes');
    const result = await f.apply(plan, verification);
    assert.equal(result.terminalReason, 'unsubmitted_reservation');
    assert.equal(result.recoveryFence, f.lease.fence + 1);
    assert.deepEqual(await f.costs(), costs);
    const [session] = await f.read('gpu_sessions'), requests = await f.read('speech_requests'), [lease] = await f.read('speech_execution_leases');
    const request = requests.find(row => row.request_key === f.reserved.key);
    assert.deepEqual(requests.find(row => row.request_key === uncertain.key), unchanged, 'unrelated uncertain keys are untouched');
    assert.equal(session.job_id, null); assert.equal(session.terminal_status, 'CANCELLED');
    assert.equal(session.retirement_evidence.planHash, plan.planHash);
    assert.deepEqual(session.retirement_evidence.originalLease, plan.tuple.lease);
    assert.equal(request.state, 'failed'); assert.equal(request.request_key, f.reserved.key);
    assert.equal(request.holder_id, f.lease.holderId); assert.equal(Number(request.lease_fence), f.lease.fence);
    assert.equal(lease.recovery_only, true); assert.equal(Number(lease.expires_at_ms), result.releasedAt);
    assert.equal((await f.journal.claimRequest({ ownerHash: hashes('a'), requestId: 'original-request', fingerprint: hashes('b'), capability: 'stream' })).status, 'alreadyAttempted');
    await assert.rejects(f.journal.markRequestSubmissionStarted({ key: f.reserved.key, lease: f.lease }), error => error.code === 'generated_speech_stale_fence');
    assert.equal(f.reads.submit, 0); assert.deepEqual(f.reads, { writer: 1, drain: 1, submit: 0 });
    await assert.rejects(f.apply(plan, verification), code('verification_required'));
    for (let i = 0; i < f.trace.length; i++) if (f.trace[i].includes('speech:retirement_drift_lock')) {
      assert.match(f.trace[i - 1], /speech:studio_lock/); assert.match(f.trace[i + 1], /speech:lock/);
    }
  });
  await check('request submission in the gap before GPU marking and uncertain states always refuse', async () => {
    for (const state of ['submission_started', 'submission_uncertain']) {
      const f = await fixture({ expire: false });
      await f.journal.markRequestSubmissionStarted({ key: f.reserved.key, lease: f.lease });
      if (state === 'submission_uncertain') await f.journal.failRequest({ key: f.reserved.key, lease: f.lease });
      f.advance(1000);
      assert.equal((await f.read('gpu_sessions'))[0].state, 'reserved');
      await assert.rejects(f.plan(), code('not_unsubmitted'));
    }
    const f = await fixture({ expire: false });
    await f.journal.markSubmissionStarted({ sessionId: f.sessionId, lease: f.lease });
    await f.journal.markSubmissionUncertain({ sessionId: f.sessionId, lease: f.lease }); f.advance(1000);
    await assert.rejects(f.plan(), code('not_unsubmitted'));
  });
  await check('live, adopted and stale fences cannot be retired', async () => {
    const f = await fixture({ expire: false });
    await assert.rejects(f.plan(), code('not_unsubmitted')); f.advance(1000);
    const plan = await f.plan(), proof = await f.verify(plan);
    await f.journal.acquireLease({ resource: 'stream-session', holderId: 'other-recovery', recoveryOnly: true });
    await assert.rejects(f.apply(plan, proof), code('not_unsubmitted'));
    await assert.rejects(f.journal.markSubmissionStarted({ sessionId: f.sessionId, lease: f.lease }), error => error.code === 'generated_speech_stale_fence');
  });
  await check('scope, binding, request, timestamps, admission and budget CAS reject changed tuples', async () => {
    for (const [table, change] of [
      ['moving_speech_bindings', "binding=jsonb_set(binding,'{sourceSetSha256}',to_jsonb(repeat('f',64)))"],
      ['moving_speech_bindings', "workspace_id='other-workspace'"],
      ['speech_requests', 'updated_at_ms=updated_at_ms+1'],
      ['speech_requests', "fingerprint=repeat('f',64)"],
      ['gpu_sessions', "endpoint_id='another-endpoint'"],
      ['speech_execution_leases', 'expires_at_ms=expires_at_ms-1'],
      ['gpu_reservations', 'reserved_micro_usd=reserved_micro_usd+1'],
      ['moving_drift_control', "state=jsonb_set(state,'{dealers,fixture-dealer,desired,mode}','\"warm\"')"],
    ]) {
      const f = await fixture(), plan = await f.plan(), proof = await f.verify(plan);
      await f.mutate(table, change);
      await assert.rejects(f.apply(plan, proof), error => /generated_speech_retirement_(plan_changed|binding_mismatch|not_unsubmitted|budget_mismatch|admission_not_closed)/.test(error.code));
      assert.equal((await f.read('gpu_sessions'))[0].released_at_ms, null);
    }
    const f = await fixture();
    await assert.rejects(f.journal.planUnsubmittedReservation({ scope: { ...f.scope, environment: 'different' }, sessionId: f.sessionId }), code('scope_mismatch'));
  });
  await check('missing trust, fabricated/copied tokens and incomplete writer coverage cannot apply', async () => {
    const missing = await fixture({ evidence: false }), plan = await missing.plan();
    await assert.rejects(missing.verify(plan), code('evidence_unavailable'));
    await assert.rejects(missing.apply(plan, { verified: true, planHash: plan.planHash }), code('verification_required'));
    const f = await fixture(), p = await f.plan(), token = await f.verify(p);
    await assert.rejects(f.apply(p, { ...token }), code('verification_required'));
    const other = await createSpeechJournal(f.options);
    await assert.rejects(other.retireUnsubmittedReservation({ plan: p, verification: token, recoveryHolderId: 'other' }), code('verification_required'));
    for (const patch of [() => true, r => ({ ...r, source: 'operator-claim' }), r => ({ ...r, writerShas: [] }),
      r => ({ ...r, coveredThroughMs: p.tuple.lease.expires_at_ms - 1 }), r => ({ ...r, planHash: hashes('0') })]) {
      f.writer(patch); await assert.rejects(f.verify(p), code('writer_unverified'));
    }
  });
  await check('target attestation is mandatory, strict and freshly resolved in plan, verify and apply', async () => {
    const missing = await fixture({ target: false });
    await assert.rejects(missing.plan(), code('target_unavailable'));
    const f = await fixture(), plan = await f.plan();
    const withoutTarget = await createSpeechJournal({ ...f.options, retirementTargetResolver: undefined });
    await assert.rejects(withoutTarget.verifyUnsubmittedReservation({ plan, evidenceRef: 'fixture-attestation' }), code('target_unavailable'));
    for (const patch of [() => true, r => ({ ...r, source: 'operator-claim' }), r => ({ ...r, branchId: '' }), r => ({ ...r, branchId: ['claimed-id'] }), () => { throw Error('unverified'); }]) {
      f.target(undefined); const proof = await f.verify(plan);
      f.target(patch); await assert.rejects(f.plan(), code('target_unverified'));
      await assert.rejects(f.verify(plan), code('target_unverified'));
      await assert.rejects(f.apply(plan, proof), code('target_unverified'));
    }
    for (const field of ['authority', 'clusterId', 'branchId', 'databaseId']) {
      f.target(undefined); const proof = await f.verify(plan);
      f.target(r => ({ ...r, [field]: 'different-target' }));
      await assert.rejects(f.verify(plan), code('plan_changed'));
      await assert.rejects(f.apply(plan, proof), code('plan_changed'));
      assert.equal((await f.read('gpu_sessions'))[0].released_at_ms, null);
    }
  });
  if (clonePool) await check('same journal pool rejects an identical database clone between plan, verify and apply', async () => {
    const f = await fixture(), plan = await f.plan(), proof = await f.verify(plan);
    const clone = await clonePool(pool); targets.set(clone, randomUUID());
    try {
      f.switchPool(clone);
      const clonedPlan = await f.plan();
      assert.deepEqual(clonedPlan.tuple.target.coordinates, plan.tuple.target.coordinates);
      assert.deepEqual({ ...clonedPlan.tuple, target: undefined }, { ...plan.tuple, target: undefined }, 'all journal rows are cloned unchanged');
      assert.notDeepEqual(clonedPlan.tuple.target.identity, plan.tuple.target.identity);
      await assert.rejects(f.verify(plan), code('plan_changed'));
      await assert.rejects(f.apply(plan, proof), code('plan_changed'));
      // Swap during the unlocked external reads too: the second comparison must
      // resolve its newly acquired connection, not reuse the first identity.
      f.switchPool(pool); f.onRead(() => f.switchPool(clone));
      await assert.rejects(f.verify(plan), code('plan_changed'));
      assert.equal((await clone.query('SELECT released_at_ms FROM croupier_studio.gpu_sessions WHERE environment_id=$1', [f.scope.environment])).rows[0].released_at_ms, null);
      assert.equal((await f.read('gpu_sessions'))[0].released_at_ms, null);
    } finally { f.switchPool(pool); await clone.end(); }
  });
  await check('unknown, busy, stale, future and mismatched drain evidence refuses', async () => {
    const f = await fixture(), plan = await f.plan();
    for (const patch of [r => ({ ...r, endpointId: 'foreign' }), r => ({ ...r, binding: { ...r.binding, nonce: hashes('0') } }),
      r => ({ ...r, observation: { ...r.observation, workers: [{}] } }), r => ({ ...r, observation: { ...r.observation, busyJobs: 1 } }),
      r => ({ ...r, observation: { ...r.observation, queuedJobs: undefined } }),
      r => ({ ...r, observation: { ...r.observation, observedAtMs: r.observation.observedAtMs + 1 } })]) {
      f.drain(patch); await assert.rejects(f.verify(plan), error => ['generated_speech_retirement_drain_unverified', 'generated_speech_retirement_evidence_unavailable'].includes(error.code));
    }
    f.drain(undefined); const proof = await f.verify(plan); f.advance(MOVING_DRIFT_OBSERVATION_MAX_AGE_MS + 1);
    await assert.rejects(f.apply(plan, proof), error => ['generated_speech_retirement_drain_unverified', 'generated_speech_retirement_writer_unverified'].includes(error.code));
  });
  await check('tuple changes during external reads invalidate verification', async () => {
    const f = await fixture(), plan = await f.plan();
    f.onRead(() => f.mutate('speech_requests', "state='submission_started'"));
    await assert.rejects(f.verify(plan), code('not_unsubmitted'));
  });
  await check('two verified retirement attempts serialize, and expired original submission never wins', async () => {
    const f = await fixture(), plan = await f.plan(), a = await f.verify(plan), b = await f.verify(plan);
    const results = await Promise.allSettled([f.apply(plan, a), f.apply(plan, b), f.journal.markRequestSubmissionStarted({ key: f.reserved.key, lease: f.lease })]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal((await f.read('gpu_sessions'))[0].terminal_reason, 'unsubmitted_reservation');
  });
  await check('journal failure rolls back new fence and request; the consumed verification never retries', async () => {
    const f = await fixture(), plan = await f.plan(), proof = await f.verify(plan), costs = await f.costs();
    const before = { session: await f.read('gpu_sessions'), request: await f.read('speech_requests'), lease: await f.read('speech_execution_leases') };
    f.failAt('speech:retirement_session_cas');
    await assert.rejects(f.apply(plan, proof), error => error.code === 'generated_speech_journal_unavailable');
    assert.deepEqual({ session: await f.read('gpu_sessions'), request: await f.read('speech_requests'), lease: await f.read('speech_execution_leases') }, before);
    assert.deepEqual(await f.costs(), costs);
    await assert.rejects(f.apply(plan, proof), code('verification_required'));
    const next = await f.verify(plan); f.rollbackCommit();
    await assert.rejects(f.apply(plan, next), error => error.code === 'generated_speech_journal_unavailable');
    assert.deepEqual({ session: await f.read('gpu_sessions'), request: await f.read('speech_requests'), lease: await f.read('speech_execution_leases') }, before);
    await f.apply(plan);
  });
  await check('lost acknowledgement after real COMMIT retains terminal evidence, consumed key and budgets without retrying mutations', async () => {
    const f = await fixture(), plan = await f.plan(), proof = await f.verify(plan), otherProof = await f.verify(plan), costs = await f.costs();
    f.loseCommitAck();
    await assert.rejects(f.apply(plan, proof), error => error.code === 'generated_speech_journal_unavailable');
    const committed = { session: await f.read('gpu_sessions'), request: await f.read('speech_requests'), lease: await f.read('speech_execution_leases') };
    const [session] = committed.session, [request] = committed.request, [lease] = committed.lease;
    assert.equal(session.state, 'terminal'); assert.equal(session.terminal_reason, 'unsubmitted_reservation');
    assert.equal(session.retirement_evidence.planHash, plan.planHash);
    assert.deepEqual(session.retirement_evidence.target, plan.tuple.target);
    assert.deepEqual(session.retirement_evidence.originalLease, plan.tuple.lease);
    assert.equal(session.retirement_evidence.writer.evidenceSha256, proof.writerEvidenceSha256);
    assert.equal(session.retirement_evidence.drain.evidenceSha256, proof.drainEvidenceSha256);
    assert.equal(request.state, 'failed'); assert.equal(request.request_key, f.reserved.key);
    assert.equal(Number(lease.fence), f.lease.fence + 1); assert.equal(lease.recovery_only, true);
    assert.deepEqual(await f.costs(), costs);
    await assert.rejects(f.apply(plan, proof), code('verification_required'));
    await assert.rejects(f.apply(plan, otherProof), code('not_unsubmitted'));
    await assert.rejects(f.verify(plan), code('not_unsubmitted'));
    await assert.rejects(f.plan(), code('not_unsubmitted'));
    assert.equal((await f.journal.claimRequest({ ownerHash: hashes('a'), requestId: 'original-request', fingerprint: hashes('b'), capability: 'stream' })).status, 'alreadyAttempted');
    assert.deepEqual({ session: await f.read('gpu_sessions'), request: await f.read('speech_requests'), lease: await f.read('speech_execution_leases') }, committed);
    assert.deepEqual(await f.costs(), costs);
    for (const tag of ['fence_cas', 'request_cas', 'session_cas']) assert.equal(f.trace.filter(sql => sql.includes(`speech:retirement_${tag}`)).length, 1);
    assert.equal(f.reads.submit, 0);
  });
  return checks;
}
