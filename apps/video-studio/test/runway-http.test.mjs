// The routes answer only on 127.0.0.1/localhost, from a local client, and writes only
// from the studio's own origin with JSON. Uses a stub studio: nothing reaches Runway.
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertLocalRequest, handleJob, handleJobs, handlePlan, handleSubmit } from '../lib/runway/routes.mjs';
import { StudioRunwayError } from '../lib/runway/errors.mjs';

const local = (path, { method = 'GET', headers = {}, body } = {}) => new Request(`http://localhost:64690${path}`, {
  method, body, headers: { host: '127.0.0.1:64690', 'x-forwarded-for': '127.0.0.1', ...headers },
});
const calls = [];
const studio = {
  list: async () => { calls.push('list'); return []; },
  plan: async input => { calls.push(['plan', input]); return { jobId: 'x' }; },
  submit: async (id, body) => { calls.push(['submit', id, body]); return { status: 'submitted' }; },
  get: async (id, options) => { calls.push(['get', id, options]); throw new StudioRunwayError('Ogiltigt jobb-id.', 400, 'studio_job_id_invalid'); },
};

test('loopback Host and client address are required', async () => {
  assert.doesNotThrow(() => assertLocalRequest(local('/api/runway/jobs')));
  assert.doesNotThrow(() => assertLocalRequest(local('/api/runway/jobs', { headers: { host: 'localhost:64690', 'x-forwarded-for': '::1' } })));
  assert.doesNotThrow(() => assertLocalRequest(local('/api/runway/jobs', { headers: { 'x-forwarded-for': '::ffff:127.0.0.1' } })));
  for (const headers of [
    { host: 'evil.example:64690' }, { host: '127.0.0.1.evil.example' }, { host: '192.168.1.10:64690' },
    { 'x-forwarded-for': '10.0.0.5' }, { 'x-forwarded-for': '127.0.0.1, 10.0.0.5' }, { 'x-forwarded-for': '' },
  ]) {
    const response = await handleJobs(local('/api/runway/jobs', { headers }), studio);
    assert.equal(response.status, 403, JSON.stringify(headers));
  }
  const noForward = new Request('http://localhost:64690/api/runway/jobs', { headers: { host: '127.0.0.1:64690' } });
  assert.equal((await handleJobs(noForward, studio)).status, 403);
  assert.equal(calls.length, 0);
  assert.equal((await handleJobs(local('/api/runway/jobs'), studio)).status, 200);
});

test('writes need JSON from the same origin', async () => {
  calls.length = 0;
  const json = { 'content-type': 'application/json' };
  const body = JSON.stringify({ recipe: 'background-image' });
  assert.equal((await handlePlan(local('/api/runway/plan', { method: 'POST', headers: { ...json, origin: 'https://evil.example' }, body }), studio)).status, 403);
  assert.equal((await handlePlan(local('/api/runway/plan', { method: 'POST', headers: { ...json, origin: 'null' }, body }), studio)).status, 403);
  assert.equal((await handlePlan(local('/api/runway/plan', { method: 'POST', headers: { ...json, 'sec-fetch-site': 'cross-site' }, body }), studio)).status, 403);
  assert.equal((await handlePlan(local('/api/runway/plan', { method: 'POST', headers: { 'content-type': 'text/plain', origin: 'http://127.0.0.1:64690' }, body }), studio)).status, 415);
  assert.equal((await handlePlan(local('/api/runway/plan', { method: 'POST', headers: { ...json, origin: 'http://127.0.0.1:64690' }, body: '{bad' }), studio)).status, 400);
  assert.equal(calls.length, 0);
  const ok = await handlePlan(local('/api/runway/plan', { method: 'POST', headers: { ...json, origin: 'http://127.0.0.1:64690' }, body }), studio);
  assert.equal(ok.status, 201);
  const sent = await handleSubmit(local('/api/runway/jobs/j/submit', { method: 'POST', headers: { ...json, origin: 'http://127.0.0.1:64690' }, body: JSON.stringify({ confirm: true, requestSha256: 'a'.repeat(64) }) }), 'j', studio);
  assert.equal(sent.status, 200);
  assert.deepEqual(calls.at(-1), ['submit', 'j', { confirm: true, requestSha256: 'a'.repeat(64) }]);
});

test('errors carry the studio message and status; unknown errors say nothing specific', async () => {
  const bad = await handleJob(local('/api/runway/jobs/..?poll=0'), '..', studio);
  assert.equal(bad.status, 400);
  assert.deepEqual(await bad.json(), { error: 'Ogiltigt jobb-id.', code: 'studio_job_id_invalid' });
  const broken = { list: async () => { throw new Error('C:\\Users\\jakem\\secret path'); } };
  const response = await handleJobs(local('/api/runway/jobs'), broken);
  assert.equal(response.status, 500);
  assert.equal((await response.text()).includes('secret'), false);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});
