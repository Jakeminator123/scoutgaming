import test from 'node:test';
import assert from 'node:assert/strict';
import { STUDIO_JOBS_URL, StudioJobRequestError, cancelStudioJob, enqueueStudioJob, isStudioJobDone, listStudioJobs, readStudioJob,
  studioJobErrorMessage, studioJobStatusText } from './jobs.mjs';

// Studio-jobb från webbläsaren: samma ursprung, kakan följer med, svaren kontrolleras och felen får ordlistans ord.
const ID = '6f1c2b3a-4d5e-4f60-8a71-000000000301';
const job = (extra = {}) => ({ id: ID, kind: 'echo', status: 'queued', cancelRequestedAt: null, ...extra });
function fakeFetch(answers) {
  const calls = [];
  const impl = async (url, init) => { calls.push({ url, ...init, body: init.body === undefined ? undefined : JSON.parse(init.body) }); const [status, body] = answers.shift();
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }); };
  return { calls, impl };
}

test('enqueue, read, list and cancel call /admin-app/api/jobs on the same origin with the session cookie', async () => {
  const f = fakeFetch([[201, { job: job() }], [200, { job: job({ status: 'running' }) }], [200, { jobs: [job()] }], [202, { job: job({ cancelRequestedAt: '2026-11-05T12:00:00.000Z' }) }]]);
  assert.equal((await enqueueStudioJob({ kind: 'echo', payload: { message: 'hej' } }, { fetchImpl: f.impl })).id, ID);
  assert.equal((await readStudioJob(ID, { fetchImpl: f.impl })).status, 'running');
  assert.deepEqual((await listStudioJobs({ fetchImpl: f.impl })).map(row => row.id), [ID]);
  const cancelled = await cancelStudioJob(ID, { fetchImpl: f.impl });
  assert.equal(studioJobStatusText(cancelled), 'Avbryts');
  assert.deepEqual(f.calls.map(call => [call.method, call.url]), [['POST', STUDIO_JOBS_URL], ['GET', `${STUDIO_JOBS_URL}/${ID}`], ['GET', STUDIO_JOBS_URL], ['POST', `${STUDIO_JOBS_URL}/${ID}/cancel`]]);
  assert.deepEqual(f.calls[0].body, { kind: 'echo', payload: { message: 'hej' } });
  assert.ok(f.calls.every(call => call.credentials === 'same-origin' && call.cache === 'no-store' && call.redirect === 'error'));
  assert.equal(f.calls[1].headers['Content-Type'], undefined, 'reads send no body');
});

test('errors carry status, code and the glossary words; a malformed id never reaches the network', async () => {
  const f = fakeFetch([[503, { error: 'studio_migration_required' }], [400, { error: 'studio_job_kind_unknown' }], [401, { error: 'studio_login_required' }]]);
  for (const expected of [[503, 'studio_migration_required', /inte installerad/], [400, 'studio_job_kind_unknown', /jobbtypen/], [401, 'studio_login_required', /Logga in/]]) {
    await assert.rejects(enqueueStudioJob({ kind: 'x', payload: {} }, { fetchImpl: f.impl }),
      error => error instanceof StudioJobRequestError && error.status === expected[0] && error.code === expected[1] && expected[2].test(error.message));
  }
  await assert.rejects(readStudioJob('../admin', { fetchImpl: () => { throw new Error('no request'); } }), error => error.status === 404);
  await assert.rejects(readStudioJob(ID, { fetchImpl: async () => { throw new TypeError('offline'); } }), error => error.status === 0);
  assert.equal(studioJobErrorMessage(500), 'Jobben svarade inte (500). Försök igen.');
  assert.deepEqual(['queued', 'running', 'succeeded', 'failed', 'cancelled', 'other'].map(status => studioJobStatusText({ status })), ['Köat', 'Körs', 'Klart', 'Misslyckades', 'Avbrutet', 'Okänt']);
  assert.equal(studioJobStatusText(job({ status: 'succeeded', cancelRequestedAt: 'x' })), 'Klart', 'a finished job shows its outcome');
  assert.deepEqual([isStudioJobDone(job()), isStudioJobDone(job({ status: 'failed' }))], [false, true]);
});
