// Dealerns GPU-plats (apps/admin/lib/talplats-route.mjs genom studio-jobs-api.mjs): bara jobbtjänsten med servernyckeln lämnar
// en skapad endpoint för ett körande jobb av typen talplats, och Admin sparar den i dealers[].movingEndpoint först efter att
// ha prövat den mot projektet och miljövariabeln. Talbankens kö läser sedan raden före variabeln. Inget nät och ingen databas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudioJobsApi } from '../../lib/studio-jobs-api.mjs';
import { TALPLATS_MAX_DEALERS, TALPLATS_PROBLEMS, talplatsCheck, talplatsPlan, talplatsProfileNotice, talplatsState } from '../../lib/talplats-route.mjs';
import { talbankEndpoint } from '../../lib/talbank-route.mjs';
import { addDealer, createSeedProject, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { MOVING_DRIFT_MAX_PROFILES } from '../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import { STUDIO_JOB_KINDS, STUDIO_TALBANK_ENDPOINT } from '../../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { MOVING_ENDPOINT_ID } from '../../../../packages/studio-registry/server/moving-speech-registration.mjs';

const origin = 'https://studio.example.invalid', scope = { environment: 'jobs-test', workspaceId: 'isolated' };
const config = { scope, apiBase: '/admin-app/api/admin', authBase: '/admin-app/api/auth', allowedOrigins: ['https://public.example.invalid', origin], publicHosts: ['public.example.invalid', 'studio.example.invalid'] };
const WORKER = 'w'.repeat(48), JOB = '6f1c2b3a-4d5e-4f60-8a71-000000000901', DEALER = 'linnea';
const release = 'a'.repeat(64);
const profile = (dealerId, endpointId) => ({ id: dealerId, label: dealerId, dealerId, endpointId, releaseDigest: release, bankHash: 'document' });
const row = (endpointId, overrides = {}) => ({ schemaVersion: 1, endpointId, templateId: null, jobId: null, createdAtMs: 1, ...overrides });
const envOf = profiles => ({ STUDIO_WORKER_ADMIN_TOKEN: WORKER, ...(profiles === null ? {} : { CROUPIER_STUDIO_MOVING_DRIFT_API: '1', CROUPIER_STUDIO_MOVING_DRIFT_PROFILES: JSON.stringify(profiles) }) });

function fixture({ profiles = [profile('maud', 'endpointmaud01')], job = {}, dealers = [DEALER], rows = {}, saveError = null } = {}) {
  let project = createSeedProject();
  for (const id of dealers) project = addDealer(project, id, id);
  for (const [id, value] of Object.entries(rows)) project.dealers.find(dealer => dealer.id === id).movingEndpoint = value;
  project = validateProject(project);
  const saves = [];
  const jobRow = { id: JOB, kind: 'talplats', status: 'running', cancelRequestedAt: null, createdBy: 'Personal', payload: { dealerId: DEALER }, ...job };
  let current = jobRow;
  const store = { async ready() { return true; }, async get(id) { return id === JOB ? structuredClone(current) : null; } };
  const runtime = {
    loadProject: async () => structuredClone(project),
    async saveProject(next, { expectedRevision, actor }) {
      if (saveError) throw saveError;
      assert.equal(expectedRevision, project.revision); saves.push({ next, actor });
      project = validateProject({ ...next, revision: `${next.revision}-x` }); return project;
    },
  };
  const api = createStudioJobsApi({ authorize: async () => ({ user: 'Personal', role: 'admin', scope }), config, store, blob: { get: async () => null }, env: envOf(profiles), talbank: runtime });
  const call = async (path, { method = 'POST', body, headers = {} } = {}) => {
    const response = await api.handle(new Request(`${origin}/admin-app/api/jobs/${path}`, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const worker = { authorization: `Bearer ${WORKER}` }, session = { origin, 'sec-fetch-site': 'same-origin' };
  const deliver = (body, headers = worker) => call(`${JOB}/talplats`, { body, headers });
  return { call, deliver, worker, session, saves, project: () => project, setJob: value => { current = { ...jobRow, ...value }; } };
}
const endpoint = { endpointId: 'endpointlinnea1', templateId: 'templatelinnea1' };

test('only the job service delivers a place, and only for a running talplats job', async () => {
  const f = fixture();
  for (const headers of [{}, { authorization: `Bearer ${'x'.repeat(48)}` }, f.session]) {
    const refused = await f.deliver(endpoint, headers);
    assert.equal(refused.status, 401); assert.equal(refused.body.error, 'studio_request_rejected');
  }
  assert.equal((await f.call(`${JOB}/talplats`, { method: 'GET', headers: f.worker })).status, 405);
  assert.equal((await f.call('not-a-job/talplats', { body: endpoint, headers: f.worker })).status, 404);
  assert.equal((await f.call('6f1c2b3a-4d5e-4f60-8a71-000000000999/talplats', { body: endpoint, headers: f.worker })).status, 404);
  // Another kind of job (also a running talbank job for the same dealer) is not a place delivery.
  for (const job of [{ kind: 'talbank' }, { kind: 'repliker' }, { payload: { dealerId: 'Not A Dealer' } }, { payload: {} }]) {
    assert.equal((await fixture({ job }).deliver(endpoint)).status, 404, JSON.stringify(job));
  }
  for (const job of [{ status: 'queued' }, { status: 'succeeded' }, { status: 'failed' }, { cancelRequestedAt: '2026-11-11T05:00:00.000Z' }]) {
    const stopped = await fixture({ job }).deliver(endpoint);
    assert.deepEqual([stopped.status, stopped.body.error], [409, 'studio_talplats_not_running'], JSON.stringify(job));
  }
  assert.equal(f.saves.length, 0);
  // Without the server key in Admin nothing is accepted.
  const unconfigured = createStudioJobsApi({ authorize: async () => null, config, store: { ready: async () => true, get: async () => null }, blob: { get: async () => null }, env: {} });
  const response = await unconfigured.handle(new Request(`${origin}/admin-app/api/jobs/${JOB}/talplats`, { method: 'POST', headers: f.worker, body: '{}' }));
  assert.equal(response.status, 503);
  // The job kind is in the contract, queued only by its own route (POST /admin-app/api/jobs/talplats/<dealer>), never by the general one.
  assert.deepEqual([STUDIO_JOB_KINDS.talplats.direct, STUDIO_JOB_KINDS.talplats.maxAttempts], [false, 1]);
});

test('a delivered place is checked and saved once in the dealer\'s row; the same endpoint again saves nothing', async () => {
  const f = fixture();
  const saved = await f.deliver(endpoint);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.body, { dealerId: DEALER, done: true, endpointId: endpoint.endpointId, createdAtMs: saved.body.createdAtMs });
  assert.equal(f.saves.length, 1); assert.equal(f.saves[0].actor, 'Personal');
  const field = f.project().dealers.find(dealer => dealer.id === DEALER).movingEndpoint;
  assert.deepEqual(field, { schemaVersion: 1, endpointId: endpoint.endpointId, templateId: endpoint.templateId, jobId: JOB, createdAtMs: saved.body.createdAtMs });
  assert.ok(Number.isSafeInteger(field.createdAtMs) && field.createdAtMs > 0);
  // No other dealer row changed.
  assert.deepEqual(f.saves[0].next.dealers.filter(dealer => dealer.id !== DEALER), f.project().dealers.filter(dealer => dealer.id !== DEALER));
  // A lost reply: the worker delivers again and Admin answers done without a second save.
  const again = await f.deliver(endpoint);
  assert.deepEqual([again.status, again.body.done, again.body.createdAtMs], [200, true, field.createdAtMs]);
  assert.equal(f.saves.length, 1);
  // The talbank queue now builds on the row's endpoint, with or without the variable.
  assert.equal(talbankEndpoint(envOf([profile('maud', 'endpointmaud01')]), DEALER, f.project()), endpoint.endpointId);
  assert.equal(talbankEndpoint(envOf([profile('maud', 'endpointmaud01')]), DEALER), null, 'without the project only the variable is read, as before');
  assert.equal(talbankEndpoint(envOf([profile(DEALER, 'endpointenv0001')]), DEALER, f.project()), endpoint.endpointId, 'the row before the variable');
  assert.equal(talbankEndpoint(envOf([profile(DEALER, 'endpointenv0001')]), DEALER, createSeedProject()), 'endpointenv0001', 'the variable is the reserve');
  assert.equal(talbankEndpoint(envOf(null), DEALER, f.project()), null, 'no drift API: no endpoint from the row');
});

test('a job cancelled before the save writes nothing', async () => {
  // The first read (the route) sees a running job; the read just before the save sees the cancellation.
  let project = validateProject(addDealer(createSeedProject(), DEALER, DEALER)), reads = 0, saves = 0;
  const store = { async ready() { return true; }, async get() { reads++; return { id: JOB, kind: 'talplats', status: 'running', createdBy: 'Personal', payload: { dealerId: DEALER },
    cancelRequestedAt: reads > 1 ? '2026-11-11T05:00:00.000Z' : null }; } };
  const api = createStudioJobsApi({ authorize: async () => null, config, store, blob: { get: async () => null }, env: envOf([]),
    talbank: { loadProject: async () => structuredClone(project), saveProject: async () => { saves++; } } });
  const response = await api.handle(new Request(`${origin}/admin-app/api/jobs/${JOB}/talplats`, { method: 'POST', headers: { authorization: `Bearer ${WORKER}`, 'content-type': 'application/json' }, body: JSON.stringify(endpoint) }));
  assert.equal(response.status, 409); assert.equal((await response.json()).error, 'studio_talplats_not_running');
  assert.equal(saves, 0);
});

test('a place that is malformed, taken, different from the dealer\'s own or over the ceiling is refused and nothing is saved', async () => {
  const f = fixture();
  for (const body of [null, [], {}, { endpointId: endpoint.endpointId }, { ...endpoint, extra: 1 }, { ...endpoint, releaseDigest: release }]) {
    const refused = await f.deliver(body);
    assert.deepEqual([refused.status, refused.body.error], [400, 'studio_invalid_request'], JSON.stringify(body));
  }
  for (const body of [{ ...endpoint, endpointId: 'Endpoint-1' }, { ...endpoint, endpointId: 'short' }, { ...endpoint, endpointId: 'x'.repeat(41) }, { ...endpoint, endpointId: 7 },
    { ...endpoint, endpointId: 'https://api.runpod.ai/v2/abc' }, { ...endpoint, templateId: 'T' }, { ...endpoint, templateId: 5 }]) {
    const refused = await f.deliver(body);
    assert.deepEqual([refused.status, refused.body.error], [422, 'studio_talplats_invalid'], JSON.stringify(body));
  }
  assert.equal((await f.deliver({ ...endpoint, templateId: null })).status, 200, 'an endpoint without a known template is accepted');
  // Another dealer's endpoint: in the variable, in a row, or in the row of an archived dealer.
  assert.equal(talplatsCheck({ project: { dealers: [{ id: DEALER }], dealerTrash: [{ dealer: { id: 'old', movingEndpoint: row('endpointold001') } }] },
    configuration: { profiles: [] }, dealerId: DEALER, endpointId: 'endpointold001', templateId: null }).error, 'studio_talplats_endpoint_taken');
  const taken = async (options, endpointId) => { const g = fixture(options); const refused = await g.deliver({ endpointId, templateId: null }); assert.equal(g.saves.length, 0); return [refused.status, refused.body.error]; };
  assert.deepEqual(await taken({}, 'endpointmaud01'), [409, 'studio_talplats_endpoint_taken']);
  assert.deepEqual(await taken({ dealers: [DEALER, 'nora'], rows: { nora: row('endpointnora01') } }, 'endpointnora01'), [409, 'studio_talplats_endpoint_taken']);
  // The dealer's own endpoint is never swapped here: not the row's and not the variable's.
  assert.deepEqual(await taken({ rows: { [DEALER]: row('endpointfirst01') } }, 'endpointother01'), [409, 'studio_talplats_exists']);
  assert.deepEqual(await taken({ profiles: [profile(DEALER, 'endpointenv0001')] }, 'endpointother01'), [409, 'studio_talplats_env_differs']);
  // Moving the variable's endpoint into the row (the same id) is how Maud and Vera get their rows.
  const adopt = fixture({ profiles: [profile(DEALER, 'endpointenv0001')] });
  assert.equal((await adopt.deliver({ endpointId: 'endpointenv0001', templateId: null })).status, 200);
  assert.equal(adopt.project().dealers.find(dealer => dealer.id === DEALER).movingEndpoint.endpointId, 'endpointenv0001');
  // Without the drift API in Admin nothing would read the row.
  assert.deepEqual(await taken({ profiles: null }, endpoint.endpointId), [503, 'studio_talplats_unconfigured']);
  // The dealer is gone.
  const gone = await fixture({ job: { payload: { dealerId: 'nobody' } } }).deliver(endpoint);
  assert.deepEqual([gone.status, gone.body.error], [404, 'studio_dealer_not_found']);
});

test('the ceiling counts rows and variable profiles together, and a dealer already counted takes no new place', () => {
  const dealers = Array.from({ length: MOVING_DRIFT_MAX_PROFILES + 1 }, (_, index) => ({ id: `dealer-${index}`, label: `Dealer ${index}` }));
  const profiles = dealers.slice(0, 5).map((dealer, index) => profile(dealer.id, `endpointenv000${index}`));
  const rowed = dealers.map((dealer, index) => index >= 5 && index < MOVING_DRIFT_MAX_PROFILES ? { ...dealer, movingEndpoint: row(`endpointrow000${index}`) } : dealer);
  const full = { dealers: rowed }, configuration = { profiles };
  const last = dealers.at(-1).id;
  assert.deepEqual(talplatsCheck({ project: full, configuration, dealerId: last, endpointId: 'endpointnew0001', templateId: null }).error, 'studio_talplats_limit');
  // One fewer and it fits.
  const room = { dealers: rowed.map(dealer => dealer.id === `dealer-${MOVING_DRIFT_MAX_PROFILES - 1}` ? { id: dealer.id, label: dealer.label } : dealer) };
  assert.deepEqual(talplatsCheck({ project: room, configuration, dealerId: last, endpointId: 'endpointnew0001', templateId: null }), { ok: true, saved: null });
  // A dealer with a profile in the variable moves the same endpoint into its row even when the ceiling is reached.
  assert.deepEqual(talplatsCheck({ project: full, configuration, dealerId: 'dealer-0', endpointId: 'endpointenv0000', templateId: null }), { ok: true, saved: null });
  // An unusable row still holds its dealer's place: it is counted, never silently replaced.
  const broken = { dealers: rowed.map(dealer => dealer.id === 'dealer-5' ? { ...dealer, movingEndpoint: { ...dealer.movingEndpoint, extra: true } } : dealer) };
  assert.equal(talplatsCheck({ project: broken, configuration, dealerId: last, endpointId: 'endpointnew0001', templateId: null }).error, 'studio_talplats_limit');
  // The id form is the talbank job's own, so a saved place can always be handed to the bank job.
  assert.equal(MOVING_ENDPOINT_ID.source, STUDIO_TALBANK_ENDPOINT.source);
});

test('a save refused by the engine\'s capability or a concurrent save is reported, and the dealer stays unchanged', async () => {
  const error = (code, statusCode) => Object.assign(new Error(code), { code, statusCode });
  const outdated = fixture({ saveError: error('studio_presentation_runtime_update_required', 503) });
  const first = await outdated.deliver(endpoint);
  assert.deepEqual([first.status, first.body.error], [503, 'studio_presentation_runtime_update_required']);
  const busy = fixture({ saveError: error('studio_conflict', 409) });
  const second = await busy.deliver(endpoint);
  assert.deepEqual([second.status, second.body.error], [503, 'studio_talplats_retry']);
  for (const f of [outdated, busy]) assert.equal(Object.hasOwn(f.project().dealers.find(dealer => dealer.id === DEALER), 'movingEndpoint'), false);
});

// --- The queue: POST /admin-app/api/jobs/talplats/<dealer> (the Admin session, as Bygg tal) ---------------------------------

const ENGINE = 'https://engine.example.invalid';
function queueFixture({ profiles = [profile('maud', 'endpointmaud01'), profile('vera-v1', 'endpointvera01')], dealers = [DEALER, 'maud', 'vera-v1', 'nora', 'olle'],
  rows = {}, active = [], busy = null, backend = ENGINE, role = 'admin', jobs = [], onLoad = null } = {}) {
  let project = createSeedProject();
  for (const id of dealers) project = addDealer(project, id, id);
  for (const [id, value] of Object.entries(rows)) project.dealers.find(dealer => dealer.id === id).movingEndpoint = value;
  project = validateProject(project);
  const queued = [];
  const store = {
    async ready() { return true; },
    async get() { return null; },
    async activeDealers(kinds) { assert.deepEqual(kinds, ['talplats']); return [...active]; },
    async listForDealer(kind, dealerId) { assert.equal(kind, 'talplats'); return jobs.filter(job => job.payload.dealerId === dealerId); },
    async enqueueDealerJobs(entries, options) {
      queued.push({ entries, options });
      if (busy) throw Object.assign(new Error(busy), { code: busy, statusCode: 409 });
      return entries.map(({ id, request }) => ({ id, kind: request.kind, status: 'queued', payload: request.payload, createdAt: '2026-11-11T12:00:00.000Z' }));
    },
  };
  const env = { ...envOf(profiles), ...(backend === null ? {} : { CROUPIER_BACKEND_ORIGIN: backend }) };
  const api = createStudioJobsApi({ authorize: async () => (role ? { user: 'Personal', role, scope } : null), config, store, blob: { get: async () => null }, env,
    talbank: { loadProject: async () => { const value = structuredClone(project); onLoad?.(active); return value; }, saveProject: async () => { throw new Error('the queue never saves'); } } });
  const call = async (dealer, { method = 'POST', headers = { origin, 'sec-fetch-site': 'same-origin' } } = {}) => {
    const response = await api.handle(new Request(`${origin}/admin-app/api/jobs/talplats/${dealer}`, { method, headers }));
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  return { call, queued };
}

test('the queue needs an Admin session from Admin\'s own origin', async () => {
  for (const [options, headers] of [[{ role: null }, undefined], [{ role: 'viewer' }, undefined], [{}, { origin: 'https://other.example.invalid', 'sec-fetch-site': 'cross-site' }],
    [{}, { origin, 'sec-fetch-site': 'cross-site' }]]) {
    const f = queueFixture(options);
    const refused = await f.call(DEALER, headers ? { headers } : {});
    assert.deepEqual([refused.status, refused.body.error], [403, 'studio_request_rejected'], JSON.stringify(options));
    assert.equal(f.queued.length, 0);
  }
  const f = queueFixture();
  assert.equal((await f.call(DEALER, { method: 'PUT' })).status, 405);
  assert.equal((await f.call(`${DEALER}/extra`)).status, 404);
  assert.equal(f.queued.length, 0);
});

test('a new dealer gets a copy of Maud\'s place; Maud and Vera take over their endpoint in the variable without creating anything', async () => {
  const f = queueFixture({ backend: `${ENGINE}/` });
  const created = await f.call(DEALER);
  assert.equal(created.status, 202, JSON.stringify(created.body));
  assert.deepEqual([created.body.dealerId, created.body.state, created.body.mode, created.body.job.status], [DEALER, 'skapas', 'skapa', 'queued']);
  const [{ entries: [entry], options }] = f.queued;
  assert.deepEqual(entry.request.payload, { dealerId: DEALER, endpointId: null, referens: 'endpointmaud01', motor: ENGINE });
  assert.deepEqual([entry.request.kind, entry.request.maxAttempts], ['talplats', 1]);
  assert.equal(entry.id, created.body.job.id);
  // One speech job per dealer (the bank and the lines too) and one place job in the whole environment.
  assert.deepEqual(options, { actor: 'Personal', dealerId: DEALER, busyKinds: ['repliker', 'talbank', 'talplats'], exclusiveKinds: ['talplats'] });
  for (const [dealer, endpointId] of [['maud', 'endpointmaud01'], ['vera-v1', 'endpointvera01']]) {
    const g = queueFixture();
    const taken = await g.call(dealer);
    assert.deepEqual([taken.status, taken.body.mode], [202, 'overta']);
    assert.deepEqual(g.queued[0].entries[0].request.payload, { dealerId: dealer, endpointId, referens: null, motor: ENGINE });
  }
  // A place in Maud's row is the reference as well.
  const rowed = queueFixture({ profiles: [], rows: { maud: row('endpointmaudrow1') } });
  assert.equal((await rowed.call(DEALER)).status, 202);
  assert.equal(rowed.queued[0].entries[0].request.payload.referens, 'endpointmaudrow1');
});

test('the owner\'s ceiling of four counts rows, the variable and running place jobs; a dealer already counted is never refused by it', async () => {
  assert.equal(TALPLATS_MAX_DEALERS, 4);
  const full = { rows: { nora: row('endpointnora01'), olle: row('endpointolle01') } };
  const limit = await queueFixture(full).call(DEALER);
  assert.deepEqual([limit.status, limit.body.error, limit.body.text], [409, 'studio_talplats_limit', TALPLATS_PROBLEMS.limit]);
  // Three places and a job creating the fourth: full as well.
  const running = await queueFixture({ rows: { nora: row('endpointnora01') }, active: ['olle'] }).call(DEALER);
  assert.deepEqual([running.status, running.body.error], [409, 'studio_talplats_limit']);
  // Three places: the fourth fits.
  assert.equal((await queueFixture({ rows: { nora: row('endpointnora01') } }).call(DEALER)).status, 202);
  // Vera is already counted (the variable): taking her endpoint over is never over the ceiling.
  const vera = queueFixture(full);
  assert.deepEqual([(await vera.call('vera-v1')).status, vera.queued[0].entries[0].request.payload.endpointId], [202, 'endpointvera01']);
  // The pure plan, for the card: the same answer without a request.
  const project = { dealers: ['a', 'b', 'c', 'd', DEALER].map(id => ({ id, ...(id === DEALER ? {} : { movingEndpoint: row(`endpoint${id}00001`) }) })) };
  assert.deepEqual(talplatsPlan({ project, configuration: { profiles: [] }, dealerId: DEALER, motor: ENGINE }), { ok: false, code: 'limit' });
});

test('a dealer with a place, a missing reference, drift or engine origin, or a busy queue gets a sentence and nothing is queued', async () => {
  const refused = async (options, dealer = DEALER) => {
    const f = queueFixture(options);
    const answer = await f.call(dealer);
    return [answer.status, answer.body.error, answer.body.text ?? answer.body.message, f.queued.length];
  };
  assert.deepEqual(await refused({ rows: { [DEALER]: row('endpointmine01') } }), [409, 'studio_talplats_exists', TALPLATS_PROBLEMS.exists, 0]);
  // Maud already has her row: she is not queued again (the row is never swapped here).
  assert.deepEqual(await refused({ rows: { maud: row('endpointmaud01') } }, 'maud'), [409, 'studio_talplats_exists', TALPLATS_PROBLEMS.exists, 0]);
  assert.deepEqual(await refused({ profiles: [profile('vera-v1', 'endpointvera01')] }), [422, 'studio_talplats_reference_missing', TALPLATS_PROBLEMS.reference_missing, 0]);
  assert.deepEqual(await refused({ profiles: null }), [503, 'studio_talplats_unconfigured', TALPLATS_PROBLEMS.unconfigured, 0]);
  for (const backend of [null, 'http://engine.example.invalid', 'https://engine.example.invalid/path']) {
    assert.deepEqual(await refused({ backend }), [503, 'studio_talplats_motor_missing', TALPLATS_PROBLEMS.motor_missing, 0], String(backend));
  }
  // The store's own lock refuses: the attempt is the only one, nothing else is written.
  assert.deepEqual(await refused({ busy: 'studio_job_busy' }), [409, 'studio_talplats_busy', TALPLATS_PROBLEMS.busy, 1]);
  assert.deepEqual(await refused({ busy: 'studio_job_busy_environment' }), [409, 'studio_talplats_busy_environment', TALPLATS_PROBLEMS.busy_environment, 1]);
  const gone = await queueFixture().call('nobody');
  assert.deepEqual([gone.status, gone.body.error], [404, 'studio_dealer_not_found']);
});

test('the card reads the place: missing, in the variable, being created, done or failed', async () => {
  const read = async (options, dealer = DEALER) => (await queueFixture(options).call(dealer, { method: 'GET', headers: {} })).body;
  assert.deepEqual(await read({}), { dealerId: DEALER, state: 'saknas', plats: null, job: null });
  const vera = await read({}, 'vera-v1');
  assert.deepEqual([vera.state, vera.plats], ['variabel', { endpointId: 'endpointvera01', source: 'variabel' }]);
  const job = status => ({ id: JOB, kind: 'talplats', status, payload: { dealerId: DEALER }, createdAt: '2026-11-11T12:00:00.000Z', finishedAt: null, lastError: null });
  assert.equal((await read({ jobs: [job('running')] })).state, 'skapas');
  assert.equal((await read({ jobs: [job('failed')] })).state, 'misslyckades');
  const done = await read({ rows: { [DEALER]: row('endpointmine01', { createdAtMs: 5 }) }, jobs: [job('succeeded')] });
  assert.deepEqual([done.state, done.plats, done.job.status], ['klar', { endpointId: 'endpointmine01', source: 'rad', createdAtMs: 5 }, 'succeeded']);
  assert.equal(talplatsState({ row: null, envProfile: { endpointId: 'x' }, jobs: [] }), 'variabel');
});

test('a place job that finishes between the two reads of the queue still counts against the ceiling (jobs are read before the project)', async () => {
  // Maud and Vera (the variable) and nora (a row) have places; olle's job is running. Reading the project hands olle's job its
  // finish (it saved its row in Admin and left running), so a queue that read the project first and the jobs after would see olle nowhere.
  const f = queueFixture({ rows: { nora: row('endpointnora01') }, active: ['olle'], onLoad: active => active.splice(0) });
  const refused = await f.call(DEALER);
  assert.deepEqual([refused.status, refused.body.error], [409, 'studio_talplats_limit']);
  assert.equal(f.queued.length, 0);
});

test('Vera: taking over an endpoint whose drift profile has another name says that the drift mode must be set again', async () => {
  const vera = { ...profile('vera-v1', 'endpointvera01'), id: 'vera', label: 'vera' };
  const f = queueFixture({ profiles: [profile('maud', 'endpointmaud01'), vera] });
  // The card's read says it before anything is queued; Maud's does not.
  assert.match((await f.call('vera-v1', { method: 'GET', headers: {} })).body.notice, /Av tills Sparläge sätts igen/);
  assert.equal(Object.hasOwn((await f.call('maud', { method: 'GET', headers: {} })).body, 'notice'), false);
  const taken = await f.call('vera-v1');
  assert.deepEqual([taken.status, taken.body.mode], [202, 'overta']);
  assert.match(taken.body.notice, /heter vera i miljövariabeln men vera-v1 i dealerns rad.*Av tills Sparläge sätts igen/);
  assert.equal(Object.hasOwn((await queueFixture().call('maud')).body, 'notice'), false, 'Maud keeps her profile name');
  assert.equal(talplatsProfileNotice(profile('maud', 'endpointmaud01'), 'maud'), null);
  // The delivery says it as well, so the job's summary carries it.
  const g = fixture({ profiles: [profile('maud', 'endpointmaud01'), { ...profile(DEALER, endpoint.endpointId), id: 'linnea-gammal' }] });
  const saved = await g.deliver(endpoint);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.match(saved.body.notice, /heter linnea-gammal i miljövariabeln men linnea i dealerns rad/);
  assert.equal((await g.deliver(endpoint)).body.notice, saved.body.notice, 'the same answer when the reply was lost');
});
