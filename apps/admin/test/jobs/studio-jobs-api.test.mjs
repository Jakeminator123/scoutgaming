// Studio-jobben över HTTP (apps/admin/lib/studio-jobs-api.mjs): Admin-sessionens roll och scope, samma
// ursprung för skrivningar, validering per jobbtyp, 503 utan migrering 025, status och filer ur jobbets
// mapp i privat Blob och begärd avbrytning. Kön och Blob är stand-ins; köns SQL provas i
// test/storage/studio-job-queue.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudioJobsApi, studioJobFiles } from '../../lib/studio-jobs-api.mjs';
import { StudioStorageError } from '../../../../packages/studio-registry/server/document-contract.mjs';

const origin = 'https://studio.example.invalid', scope = { environment: 'jobs-test', workspaceId: 'isolated' };
const config = { scope, apiBase: '/admin-app/api/admin', authBase: '/admin-app/api/auth', allowedOrigins: ['https://public.example.invalid', origin], publicHosts: ['public.example.invalid', 'studio.example.invalid'] };
const base = `${origin}/admin-app/api/jobs`, ID = '6f1c2b3a-4d5e-4f60-8a71-000000000201';

function fixture({ ready = true, role = 'admin', session = undefined } = {}) {
  const jobs = new Map(), calls = [];
  const view = (row, extra = {}) => ({ id: row.id, kind: row.kind, status: row.status, attempts: 0, maxAttempts: row.maxAttempts, payload: row.payload, progress: null,
    hasJournal: false, createdBy: row.createdBy, createdAt: '2026-11-05T12:00:00.000Z', availableAt: '2026-11-05T12:00:00.000Z', startedAt: null, heartbeatAt: null,
    finishedAt: null, lastError: null, cancelRequestedAt: row.cancelRequestedAt ?? null, ...extra });
  const store = {
    async ready() { calls.push('ready'); return ready; },
    async enqueue(request, { actor }) { calls.push(['enqueue', request.kind, actor]); const row = { id: ID, ...request, status: 'queued', createdBy: actor }; jobs.set(ID, row); return view(row); },
    async get(id) { const row = jobs.get(id); return row ? view(row) : null; },
    async list() { return [...jobs.values()].map(row => view(row)); },
    async requestCancel(id, { actor }) {
      const row = jobs.get(id);
      if (!row) throw new StudioStorageError('studio_job_not_found', 404);
      if (['succeeded', 'failed', 'cancelled'].includes(row.status)) throw new StudioStorageError('studio_job_finished', 409);
      row.cancelRequestedAt ??= '2026-11-05T12:01:00.000Z'; calls.push(['cancel', id, actor]); return view(row);
    },
  };
  const files = new Map();
  const blob = { async get(key) { const value = files.get(key); return value ? { stream: new Blob([value.body]).stream(), size: value.body.length, contentType: value.type } : null; } };
  const authorize = async () => { if (session === null) throw Object.assign(new Error('studio_login_required'), { statusCode: 401 }); return session ?? { user: 'Personal', role, scope }; };
  const api = createStudioJobsApi({ authorize, config, store, blob });
  const request = (method, path = '', body, headers = {}) => new Request(base + path, { method,
    headers: { origin, 'sec-fetch-site': 'same-origin', cookie: 'bo_jwt=fixture', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
  return { api, request, jobs, files, calls };
}
const read = async response => ({ status: response.status, body: await response.json().catch(() => null), headers: response.headers });

test('POST enqueues a validated job for an admin and answers 201 with the job and its file addresses', async () => {
  const f = fixture();
  const created = await read(await f.api.handle(f.request('POST', '', { kind: 'echo', payload: { message: 'hej', steps: 2 } })));
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.job.id, ID); assert.equal(created.body.job.status, 'queued');
  assert.deepEqual(created.body.job.payload, { delayMs: 0, message: 'hej', steps: 2 });
  assert.deepEqual(created.body.job.files, { journal: `/admin-app/api/jobs/${ID}/files/journal.json`, package: `/admin-app/api/jobs/${ID}/files/PAKET.md` });
  assert.deepEqual(studioJobFiles('/admin-app/api/jobs', { id: ID }), created.body.job.files);
  assert.equal(created.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(f.calls.filter(Array.isArray), [['enqueue', 'echo', 'Personal']]);
  const listed = await read(await f.api.handle(f.request('GET')));
  assert.deepEqual(listed.body.jobs.map(job => job.id), [ID]);
});

test('401 without a session, 403 for another role, scope or origin, and 400 for an invalid job', async () => {
  assert.equal((await read(await fixture({ session: null }).api.handle(fixture().request('POST', '', { kind: 'echo', payload: { message: 'x' } })))).status, 401);
  for (const options of [{ role: 'reader' }, { session: { user: 'Personal', role: 'admin', scope: { environment: 'other', workspaceId: 'isolated' } } }]) {
    const f = fixture(options);
    assert.equal((await f.api.handle(f.request('POST', '', { kind: 'echo', payload: { message: 'x' } }))).status, 403, JSON.stringify(options));
    assert.equal((await f.api.handle(f.request('GET'))).status, 403);
  }
  const f = fixture();
  assert.equal((await f.api.handle(f.request('POST', '', { kind: 'echo', payload: { message: 'x' } }, { 'sec-fetch-site': 'cross-site' }))).status, 403);
  assert.equal((await f.api.handle(f.request('POST', '', { kind: 'echo', payload: { message: 'x' } }, { origin: 'https://evil.example.invalid' }))).status, 403);
  for (const [body, error] of [[{ kind: 'nope', payload: {} }, 'studio_job_kind_unknown'], [{ kind: 'echo', payload: { message: '' } }, 'studio_job_invalid'],
    [{ kind: 'echo' }, 'studio_job_invalid'], [{ kind: 'snabblage', payload: { namn: 'jakob-3', steg: 'plan' } }, 'studio_job_invalid']]) {
    const answer = await read(await f.api.handle(f.request('POST', '', body)));
    assert.deepEqual([answer.status, answer.body.error], [400, error], JSON.stringify(body));
  }
  assert.equal((await f.api.handle(f.request('POST', '', 'not json'))).status, 400);
  assert.equal((await f.api.handle(f.request('POST', '', { kind: 'echo', payload: { message: 'x' } }, { 'content-type': 'text/plain' }))).status, 415);
  assert.equal(f.jobs.size, 0, 'nothing was queued');
});

test('GET shows status and steps, 404 for an unknown or malformed id, and files stream from the job folder only', async () => {
  const f = fixture();
  await f.api.handle(f.request('POST', '', { kind: 'echo', payload: { message: 'hej' } }));
  const shown = await read(await f.api.handle(f.request('GET', `/${ID}`)));
  assert.equal(shown.status, 200); assert.equal(shown.body.job.status, 'queued'); assert.equal(Object.hasOwn(shown.body.job, 'journalUrl'), false);
  for (const path of ['/6f1c2b3a-4d5e-4f60-8a71-000000000999', '/not-an-id', `/${ID}/other`]) {
    const answer = await read(await f.api.handle(f.request('GET', path)));
    assert.deepEqual([answer.status, answer.body.error], [404, 'studio_job_not_found'], path);
  }
  f.files.set(`croupier/jobs/${ID}/journal.json`, { body: Buffer.from('{"schema":"studio-job-journal/1"}'), type: 'application/json' });
  f.files.set(`croupier/jobs/${ID}/artifacts/echo.txt`, { body: Buffer.from('hej\n'), type: 'text/plain; charset=utf-8' });
  const journal = await f.api.handle(f.request('GET', `/${ID}/files/journal.json`));
  assert.equal(journal.status, 200); assert.equal(await journal.text(), '{"schema":"studio-job-journal/1"}');
  assert.equal(journal.headers.get('content-type'), 'application/json'); assert.match(journal.headers.get('content-security-policy'), /sandbox/);
  assert.equal(journal.headers.get('content-disposition'), 'inline');
  const artifact = await f.api.handle(f.request('GET', `/${ID}/files/artifacts/echo.txt`));
  assert.equal(await artifact.text(), 'hej\n'); assert.equal(artifact.headers.get('content-disposition'), 'attachment; filename="echo.txt"');
  for (const path of [`/${ID}/files/PAKET.md`, `/${ID}/files/../journal.json`, `/${ID}/files/artifacts/x.html`, `/${ID}/files/secret.txt`]) {
    assert.equal((await f.api.handle(f.request('GET', path))).status, 404, path);
  }
});

test('POST /cancel records the request once (202) and refuses a finished job (409)', async () => {
  const f = fixture();
  await f.api.handle(f.request('POST', '', { kind: 'echo', payload: { message: 'hej' } }));
  const first = await read(await f.api.handle(f.request('POST', `/${ID}/cancel`, {})));
  assert.equal(first.status, 202); assert.equal(first.body.job.cancelRequestedAt, '2026-11-05T12:01:00.000Z'); assert.equal(first.body.job.status, 'queued');
  assert.equal((await f.api.handle(f.request('POST', `/${ID}/cancel`, {}, { origin: 'https://evil.example.invalid' }))).status, 403);
  f.jobs.get(ID).status = 'succeeded';
  const finished = await read(await f.api.handle(f.request('POST', `/${ID}/cancel`, {})));
  assert.deepEqual([finished.status, finished.body.error], [409, 'studio_job_finished']);
  assert.equal((await read(await f.api.handle(f.request('POST', '/6f1c2b3a-4d5e-4f60-8a71-000000000999/cancel', {})))).status, 404);
  assert.equal((await f.api.handle(f.request('DELETE', `/${ID}`))).status, 405);
});

test('without migration 025 every jobs route answers 503 studio_migration_required and nothing is queued', async () => {
  const f = fixture({ ready: false });
  for (const [method, path, body] of [['GET', ''], ['POST', '', { kind: 'echo', payload: { message: 'x' } }], ['GET', `/${ID}`], ['POST', `/${ID}/cancel`, {}]]) {
    const answer = await read(await f.api.handle(f.request(method, path, body)));
    assert.deepEqual([answer.status, answer.body.error], [503, 'studio_migration_required'], `${method} ${path}`);
  }
  assert.equal(f.jobs.size, 0);
});
