import test from 'node:test';
import assert from 'node:assert/strict';
import * as skapa from '../lib/jobs/client.mjs';
import * as admin from '../../admin/client/admin/lib/jobs.mjs';

// /skapa köar Studio-jobb med samma klient som Admin: samma adress och samma Admin-session (kakan bo_jwt).
test('the /skapa jobs client is the Admin client on /admin-app/api/jobs', async () => {
  assert.equal(skapa.STUDIO_JOBS_URL, '/admin-app/api/jobs');
  for (const name of ['enqueueStudioJob', 'readStudioJob', 'listStudioJobs', 'cancelStudioJob', 'studioJobStatusText', 'studioJobErrorMessage', 'isStudioJobDone', 'StudioJobRequestError']) {
    assert.equal(skapa[name], admin[name], name);
  }
  const calls = [];
  const job = await skapa.enqueueStudioJob({ kind: 'snabblage', payload: { namn: 'jakob-3', steg: 'status' } }, { fetchImpl: async (url, init) => {
    calls.push([url, init.method, init.credentials]);
    return Response.json({ job: { id: '6f1c2b3a-4d5e-4f60-8a71-000000000401', kind: 'snabblage', status: 'queued' } }, { status: 201 });
  } });
  assert.equal(job.kind, 'snabblage');
  assert.deepEqual(calls, [['/admin-app/api/jobs', 'POST', 'same-origin']]);
});
