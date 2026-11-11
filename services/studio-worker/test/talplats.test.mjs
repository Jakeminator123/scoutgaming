// Jobbtypen talplats (kinds/talplats.mjs) mot en falsk RunPod (management-API v2 och hälsan) och en falsk Admin: skapandet ur
// repots mall, övertagandet ur miljövariabeln, en endpoint med namnet som aldrig rörs, kraven på endpointen och raderingen när Admin
// slutligt nekar. Inget nät och ingen riktig nyckel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTalplatsKind, talplatsCreateBody, talplatsImage, talplatsName, talplatsRepoTemplate, talplatsShortcomings, talplatsTemplate,
  TALPLATS_REMOVE_SETTLE_MS, TALPLATS_REPO_FILES, TALPLATS_TEMPLATE_FILE } from '../kinds/talplats.mjs';
import { createWorkerKinds } from '../kinds/index.mjs';
import { STUDIO_DEALER_TAL_KINDS, STUDIO_ENVIRONMENT_EXCLUSIVE_KINDS, STUDIO_JOB_KINDS, STUDIO_TALPLATS_SKYDDADE, validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { MOVING_SPEECH_LIMITS } from '../../game/speech/moving/moving-speech-limits.mjs';

const KEY = ['rp', 'fixture', 'nyckel'].join('_'), ADMIN = 'k'.repeat(40);
const env = { STUDIO_WORKER_ADMIN_TOKEN: ADMIN, CROUPIER_PUBLIC_ORIGIN: 'https://admin.example.invalid', STUDIO_WORKER_RUNPOD_API_KEY: KEY };
const JOB = '6f1c2b3a-4d5e-4f60-8a71-000000000a01', DEALER = 'linnea', MOTOR = 'https://engine.example.invalid';
const IMAGE = `ghcr.io/jakeminator123/moving-gpu-worker@sha256:${'a'.repeat(64)}`, OTHER = `ghcr.io/jakeminator123/moving-gpu-worker@sha256:${'b'.repeat(64)}`;
const MAUD = 'endpointmaud01', VERA = 'variabelvera01';
const MANAGEMENT = 'https://api.runpod.io/v2/serverless', REGISTRIES = 'https://api.runpod.io/v2/registries';
// Repots mall i proven (services/moving-gpu-worker/endpoint.json har samma form) och kontots registry-inloggning, som attrapper.
const REGISTRY = 'registryfixture01';
const TEMPLATE = Object.freeze({ schemaVersion: 1, gpu: { pools: ['ADA_24', 'AMPERE_48'], minCudaVersion: '12.0' }, dataCenterIds: ['EU-RO-1', 'EU-SE-1', 'EUR-IS-1'],
  workers: { idleTimeout: 60 }, timeout: 180000, scaling: { type: 'QUEUE_DELAY', queueDelay: 4 }, flashboot: 'FLASHBOOT', disk: 30, ports: ['8888/http', '22/tcp'],
  registryName: 'ghcr-fixture-read' });

// Mauds endpoint som v2 visar den (läst 11 november 2026, värdena utbytta mot attrapper).
const endpoint = (id, name, overrides = {}) => ({
  id, name, type: 'QUEUE', image: IMAGE, args: '{}', createdAt: '2026-11-09T04:35:38.17Z',
  dataCenterIds: ['EU-RO-1', 'EU-SE-1', 'EUR-IS-1'], disk: 30, env: { MOVING_CALLBACK_ORIGIN: MOTOR }, flashboot: 'FLASHBOOT',
  gpu: { allowedCudaVersions: [], count: 1, minCudaVersion: '12.0', pools: ['ADA_24', 'AMPERE_48'] }, mounts: { global: [], network: [] },
  networkVolumes: [], ports: ['8888/http', '22/tcp'], registry: 'registryfixture01', scaling: { queueDelay: 4, type: 'QUEUE_DELAY' }, tags: [],
  timeout: 180000, workers: { idleTimeout: 60, max: 1, min: 1 }, ...overrides });
const health = { jobs: { completed: 0, failed: 0, inProgress: 0, inQueue: 0, retried: 0 }, workers: { idle: 0, initializing: 0, ready: 0, running: 0, throttled: 0, unhealthy: 0 } };

function fixture({ endpoints = [endpoint(MAUD, 'scoutgaming-moving-maud'), endpoint(VERA, 'scoutgaming-moving-vera-v1', { workers: { idleTimeout: 60, max: 1, min: 0 } })],
  admin = [], create = 'ok', stored = body => body, healthAfter = 0, healths = [], hidden = [], template = TEMPLATE,
  registries = [{ id: REGISTRY, name: 'ghcr-fixture-read' }] } = {}) {
  const state = new Map(endpoints.map(item => [item.id, structuredClone(item)]));
  const calls = [], sent = [], adminReplies = [...admin];
  // healths: the health answers in order before the empty one (Ta bort GPU-plats waits for an empty endpoint); sleeps: every wait asked for.
  const healthQueue = [...healths], sleeps = [];
  let healthReads = 0, next = 1;
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push([method, url]);
    if (url.startsWith('https://admin.example.invalid/')) {
      assert.equal(url, `https://admin.example.invalid/admin-app/api/jobs/${JOB}/talplats`);
      assert.equal(init.headers.authorization, `Bearer ${ADMIN}`);
      const body = init.body === undefined ? null : JSON.parse(init.body);
      sent.push(init.body === undefined ? ['GET'] : body);
      const reply = adminReplies.shift();
      if (reply === 'network') throw new TypeError('fetch failed');
      if (reply) return Response.json(reply[1], { status: reply[0] });
      return Response.json({ dealerId: DEALER, done: true, endpointId: body.endpointId, createdAtMs: 1 });
    }
    assert.equal(init.headers.authorization, `Bearer ${KEY}`);
    assert.equal(init.redirect, 'error');
    const health_ = /^https:\/\/api\.runpod\.ai\/v2\/([a-z0-9]+)\/health$/.exec(url);
    if (health_) {
      healthReads += 1;
      if (!state.has(health_[1])) return Response.json({ title: 'Not Found' }, { status: 404 });
      return healthReads > healthAfter ? Response.json(healthQueue.shift() ?? health) : Response.json({ title: 'Not Found' }, { status: 404 });
    }
    // registries: the account's registry logins ({id, name}), or an HTTP status that refuses the list.
    if (method === 'GET' && url === REGISTRIES) {
      return Number.isInteger(registries) ? Response.json({ title: 'Forbidden' }, { status: registries }) : Response.json({ registries: structuredClone(registries) });
    }
    if (method === 'GET' && url.startsWith(`${MANAGEMENT}?`)) {
      // hidden: endpoints that exist but are missing from the account list (a list that is not complete).
      return Response.json({ endpoints: [...state.values()].filter(item => !hidden.includes(item.id)).map(item => structuredClone(item)), pagination: { nextCursor: null, hasNextPage: false } });
    }
    if (method === 'POST' && url === MANAGEMENT) {
      const body = JSON.parse(init.body);
      calls.at(-1).push(body);
      const id = `skapad${String(next++).padStart(7, '0')}`;
      if (create === 'refused') return Response.json({ title: 'Bad Request', detail: 'gpu pool not found' }, { status: 400 });
      state.set(id, { ...stored(structuredClone(body)), id, createdAt: '2026-11-11T12:00:00Z', mounts: { global: [], network: [] }, networkVolumes: [], tags: [] });
      if (create === 'lost') return new Response('upstream', { status: 502 });
      if (create === 'lost-nothing') { state.delete(id); throw new TypeError('fetch failed'); }
      // RunPod answers with an endpoint that existed before (Maud's): nothing of it is the job's.
      // RunPod answers with an endpoint that exists but was missing from the list before (hidden): never the job's to delete.
      if (create === 'echo-hidden') { state.delete(id); return Response.json(structuredClone(state.get(hidden[0])), { status: 201 }); }
      if (create === 'echo-reference') { state.delete(id); return Response.json(structuredClone(state.get(MAUD)), { status: 201 }); }
      return Response.json(state.get(id), { status: 201 });
    }
    const one = new RegExp(`^${MANAGEMENT}/([a-z0-9]+)(/workers)?$`).exec(url);
    if (one) {
      if (!state.has(one[1])) return Response.json({ title: 'Not Found' }, { status: 404 });
      if (method === 'DELETE') { state.delete(one[1]); return new Response(null, { status: 204 }); }
      if (one[2]) return Response.json({ workers: [], summary: {}, endpointVersion: 1 });
      return Response.json(structuredClone(state.get(one[1])));
    }
    throw Error(`unexpected ${method} ${url}`);
  };
  const kind = createTalplatsKind({ fetchImpl, image: () => IMAGE, template: () => structuredClone(template), sleep: async ms => { sleeps.push(ms); }, retryMs: 0, healthWaitMs: 0 });
  const journal = { entries: [], steps: [],
    async step(id, label, work) { this.steps.push(id); return work(); },
    async plan(entry) { this.entries.push(['PLAN', entry]); }, async paid(entry) { this.entries.push(['BETALT', entry]); }, async note(text) { this.entries.push(['NOTE', text]); } };
  const run = (payload, overrides = {}) => kind({ job: { id: JOB, kind: 'talplats', payload: validateStudioJobRequest({ kind: 'talplats', payload }).payload },
    journal, signal: new AbortController().signal, workDir: null, env: { ...env, ...overrides } });
  const writes = () => calls.filter(([method, url]) => method !== 'GET' && !url.startsWith('https://admin.'));
  return { state, calls, sent, journal, run, writes, sleeps };
}
const skapa = { dealerId: DEALER, endpointId: null, motor: MOTOR };
const overta = { dealerId: 'vera', endpointId: VERA, motor: MOTOR };
const noSecrets = f => { const text = JSON.stringify(f.journal.entries); assert.ok(!text.includes(KEY) && !text.includes(ADMIN) && !/Bearer/.test(text), text); };

test('the contract: a dealer, a takeover endpoint or null (made from the template), the engine origin; one attempt, not direct, one per dealer and environment', () => {
  assert.deepEqual(validateStudioJobRequest({ kind: 'talplats', payload: skapa }), { kind: 'talplats', payload: skapa, maxAttempts: 1, leaseSeconds: 900 });
  assert.deepEqual(validateStudioJobRequest({ kind: 'talplats', payload: overta }).payload, overta);
  // No reference any more: a new place is made from the repository's template, never from another dealer's endpoint.
  for (const payload of [{ ...skapa, referens: MAUD }, { ...skapa, referens: null }, { ...skapa, endpointId: 'Bad id' }, { ...skapa, endpointId: undefined }, { ...skapa, dealerId: 'Linnea' },
    { ...skapa, motor: 'http://engine.example.invalid' }, { ...skapa, motor: `${MOTOR}/` }, { ...skapa, motor: `${MOTOR}/path` }, { ...skapa, motor: 'https://user@engine.example.invalid' },
    { ...skapa, extra: 1 }, { dealerId: DEALER, endpointId: null }]) {
    assert.throws(() => validateStudioJobRequest({ kind: 'talplats', payload }), error => error.code === 'studio_job_invalid', JSON.stringify(payload));
  }
  assert.deepEqual([STUDIO_JOB_KINDS.talplats.direct, STUDIO_JOB_KINDS.talplats.paid, STUDIO_JOB_KINDS.talplats.maxAttempts], [false, true, 1]);
  assert.ok(STUDIO_DEALER_TAL_KINDS.includes('talplats'));
  assert.deepEqual([...STUDIO_ENVIRONMENT_EXCLUSIVE_KINDS], ['talplats']);
  assert.equal(typeof createWorkerKinds().talplats, 'function');
  assert.deepEqual([...TALPLATS_REPO_FILES], ['docs/operations/images.json', 'services/moving-gpu-worker/release.json']);
  assert.equal(TALPLATS_TEMPLATE_FILE, 'services/moving-gpu-worker/endpoint.json');
});

test('the repository\'s template is a whole place in the EU within the engine\'s limits, and names the registry login, never its id', () => {
  const template = talplatsTemplate(talplatsRepoTemplate());
  const body = talplatsCreateBody(template, { dealerId: DEALER, image: IMAGE, motor: MOTOR, registry: REGISTRY });
  assert.deepEqual(talplatsShortcomings(body, { name: talplatsName(DEALER), image: IMAGE, motor: MOTOR, workersMin: [0], eu: true }), []);
  assert.deepEqual([body.workers.min, body.workers.max, body.gpu.count, body.type, body.env], [0, 1, 1, 'QUEUE', { MOVING_CALLBACK_ORIGIN: MOTOR }]);
  assert.ok(body.workers.idleTimeout * 1000 <= MOVING_SPEECH_LIMITS.providerIdleMs && body.timeout <= MOVING_SPEECH_LIMITS.executionMs);
  assert.ok(body.dataCenterIds.every(id => /^EUR?-/.test(id)), body.dataCenterIds.join());
  // The image is private on GHCR: the template names the account's registry login, which the job looks up at RunPod.
  assert.equal(typeof template.registryName, 'string');
  assert.equal(Object.hasOwn(template, 'registry'), false);
  // Without the file the job stops before anything at RunPod.
  assert.throws(() => talplatsRepoTemplate('/no/such/checkout'), error => error.code === 'talplats_mall_saknas');
});

test('the image is the one version booked for the repository release, never another one', () => {
  const release = 'c'.repeat(64);
  const version = (digest, overrides = {}) => ({ versionId: 1, digest: `sha256:${digest.repeat(64)}`, status: 'i bruk', role: 'x', usedBy: [], ...overrides });
  const ledger = versions => ({ schemaVersion: 1, package: 'ghcr.io/jakeminator123/moving-gpu-worker', versions });
  assert.equal(talplatsImage({ ledger: ledger([version('a', { releaseSha256: release }), version('b', { releaseSha256: 'd'.repeat(64) }), version('e')]), releaseSha256: release }), IMAGE);
  // A deleted version with the same release does not count; none or two refuse.
  assert.equal(talplatsImage({ ledger: ledger([version('a', { releaseSha256: release }), version('f', { releaseSha256: release, status: 'raderad' })]), releaseSha256: release }), IMAGE);
  for (const versions of [[version('a')], [version('a', { releaseSha256: release }), version('b', { releaseSha256: release })]]) {
    assert.throws(() => talplatsImage({ ledger: ledger(versions), releaseSha256: release }), error => error.code === 'talplats_image_saknas');
  }
  assert.throws(() => talplatsImage({ ledger: { ...ledger([version('a', { releaseSha256: release })]), package: 'ghcr.io/other/image' }, releaseSha256: release }), error => error.code === 'talplats_image_saknas');
});

test('a new place is made from the repository\'s template, read back, checked and handed to Admin; creating costs 0 at rest', async () => {
  // No other dealer's endpoint is needed: an account without Maud's place (or any place) gets the same new one.
  for (const endpoints of [undefined, []]) {
    const f = fixture(endpoints ? { endpoints } : {});
    const result = await f.run(skapa);
    // The step skapad.<id> books in the job's progress that the job itself created exactly this endpoint (Ta bort GPU-plats reads it).
    assert.deepEqual(f.journal.steps, ['image', 'mall', 'namn', 'skapa', 'skapad.skapad0000001', 'kontroll', 'admin']);
    const created = f.calls.find(([method, url]) => method === 'POST' && url === MANAGEMENT)[2];
    // The template's settings, with the job's own name, image, engine origin, 0 workers at rest and the registry login's id.
    assert.deepEqual(created, { name: talplatsName(DEALER), type: 'QUEUE', image: IMAGE, gpu: { pools: ['ADA_24', 'AMPERE_48'], count: 1, minCudaVersion: '12.0' },
      workers: { min: 0, max: 1, idleTimeout: 60 }, scaling: { queueDelay: 4, type: 'QUEUE_DELAY' }, timeout: 180000, flashboot: 'FLASHBOOT',
      dataCenterIds: ['EU-RO-1', 'EU-SE-1', 'EUR-IS-1'], env: { MOVING_CALLBACK_ORIGIN: MOTOR }, disk: 30, registry: REGISTRY, ports: ['8888/http', '22/tcp'] });
    assert.equal(created.name, 'scoutgaming-moving-linnea');
    const id = [...f.state.values()].find(item => item.name === created.name).id;
    assert.deepEqual(f.sent, [{ endpointId: id, templateId: null }]);
    assert.match(result.summary, new RegExp(`endpointen ${id} \\(scoutgaming-moving-linnea\\), skapad ur repots mall`));
    // No endpoint is read as a model; the registry login is looked up by its name.
    assert.ok(!f.calls.some(([method, url]) => method === 'GET' && url === `${MANAGEMENT}/${MAUD}`), 'Maud\'s endpoint is never read');
    assert.ok(f.calls.some(([method, url]) => method === 'GET' && url === REGISTRIES));
    // Read back: the configuration, the worker list and the health on the serverless address.
    for (const url of [`${MANAGEMENT}/${id}`, `${MANAGEMENT}/${id}/workers`, `https://api.runpod.ai/v2/${id}/health`]) assert.ok(f.calls.some(([method, u]) => method === 'GET' && u === url), url);
    const money = f.journal.entries.filter(([type]) => type !== 'NOTE').map(([type, entry]) => [type, entry.step, entry.model, entry.credits]);
    assert.deepEqual(money, [['PLAN', 'skapa', 'runpod-serverless', 0], ['BETALT', 'skapa', 'runpod-serverless', 0]]);
    assert.match(f.journal.entries.find(([type]) => type === 'PLAN')[1].note, /0 workers i vila .* kostar inget/);
    assert.ok(f.journal.entries.some(([type, text]) => type === 'NOTE' && text.includes('services/moving-gpu-worker/endpoint.json')));
    // The other endpoints are untouched; only one write, the creation. The registry login's id stays out of the journal.
    assert.deepEqual(f.writes().map(([method, url]) => [method, url]), [['POST', MANAGEMENT]]);
    assert.ok(!JSON.stringify(f.journal.entries).includes(REGISTRY));
    noSecrets(f);
  }
  // A template without a registry login (a public image) sends none and asks RunPod for none.
  const open = fixture({ template: Object.fromEntries(Object.entries(TEMPLATE).filter(([key]) => key !== 'registryName')) });
  await open.run(skapa);
  assert.equal(Object.hasOwn(open.calls.find(([method, url]) => method === 'POST' && url === MANAGEMENT)[2], 'registry'), false);
  assert.ok(!open.calls.some(([, url]) => url === REGISTRIES));
});

test('an endpoint that already has the dealer\'s name is never taken over, changed or deleted: the job stops and the leader decides', async () => {
  // Jakob's account, 11 November 2026: two endpoints with the job's name pattern that are in no row and no variable. The photo
  // dealer's belongs to a lab and must never be deleted or changed; kevin-v3's is an older one. Both dealers exist without a place.
  const lab = endpoint('xdtgzndix4mcyb', 'scoutgaming-moving-photo-2b6f3f97bacb', { workers: { idleTimeout: 60, max: 1, min: 0 } });
  const older = endpoint('7rc53e1qr8cefa', 'scoutgaming-moving-kevin-v3', { workers: { idleTimeout: 60, max: 1, min: 0 } });
  const maud = endpoint(MAUD, 'scoutgaming-moving-maud');
  for (const [dealerId, existing] of [['photo-2b6f3f97bacb', lab], ['kevin-v3', older]]) {
    // With today's image (it would pass every check) or another one, under the exact name or with a suffix after a blank (" -fb").
    for (const variant of [existing, { ...existing, image: OTHER }, { ...existing, name: `${existing.name} -fb` }]) {
      const f = fixture({ endpoints: [maud, lab, older].map(item => (item.id === variant.id ? variant : item)) });
      await assert.rejects(f.run({ ...skapa, dealerId }), error => error.code === 'talplats_namn_finns'
        && error.detail.includes(existing.id) && /ledaren får avgöra/.test(error.detail), `${dealerId} ${variant.name} ${variant.image === IMAGE}`);
      assert.deepEqual([f.writes(), f.sent], [[], []], 'nothing created, changed or deleted, and nothing handed to Admin');
      assert.deepEqual(f.state.get(existing.id), variant, 'the endpoint is as it was');
      assert.equal(f.journal.entries.some(([type]) => type === 'PLAN' || type === 'BETALT'), false);
      noSecrets(f);
    }
  }
  // Two with the name refuse the same way.
  const twice = fixture({ endpoints: [maud, older, { ...older, id: 'tidigare00002' }] });
  await assert.rejects(twice.run({ ...skapa, dealerId: 'kevin-v3' }), error => error.code === 'talplats_namn_finns' && /7rc53e1qr8cefa, tidigare00002/.test(error.detail));
  assert.deepEqual(twice.writes(), []);
  // A name that only starts the same ("…-kevin" is not "…-kevin-v3") is another place: kevin gets its own, and kevin-v3's is
  // never touched, also when Admin then refuses for good and the job deletes what it created.
  const kevin = fixture({ endpoints: [maud, lab, older], admin: [[409, { error: 'studio_talplats_limit', detail: 'Högst 8 dealers kan ha rörligt tal i den här miljön.' }]] });
  await assert.rejects(kevin.run({ ...skapa, dealerId: 'kevin' }), error => error.code === 'talplats_admin_nekade');
  const deleted = kevin.writes().filter(([method]) => method === 'DELETE').map(([, url]) => url.split('/').at(-1));
  assert.equal(deleted.length, 1);
  assert.ok(!['xdtgzndix4mcyb', '7rc53e1qr8cefa', MAUD].includes(deleted[0]), deleted[0]);
  for (const id of ['xdtgzndix4mcyb', '7rc53e1qr8cefa', MAUD]) assert.ok(kevin.state.has(id), id);
});

test('Maud and Vera: the endpoint in the variable is checked and handed over, nothing is created; one that fails the engine\'s demands is not', async () => {
  const f = fixture();
  const result = await f.run(overta);
  assert.deepEqual(f.journal.steps, ['image', 'kontroll', 'admin']);
  assert.deepEqual([f.writes(), f.sent], [[], [{ endpointId: VERA, templateId: null }]]);
  assert.match(result.summary, /övertagen ur miljövariabeln/);
  assert.doesNotMatch(result.summary, /Driftprofilen/);
  // Admin's sentence about a renamed drift profile (Vera: "vera" in the variable, "vera-v1" in the row) ends the summary.
  const notice = 'Driftprofilen heter vera i miljövariabeln men vera-v1 i dealerns rad, och driftläget följer inte med.';
  const renamed = fixture({ admin: [[200, { dealerId: 'vera', done: true, endpointId: VERA, createdAtMs: 1, notice }]] });
  assert.ok((await renamed.run(overta)).summary.endsWith(` ${notice}`));
  // A kept-warm worker (min 1) is what the engine allows too.
  assert.equal((await fixture().run({ ...overta, endpointId: MAUD, dealerId: 'maud' })).summary.includes(MAUD), true);
  for (const overrides of [{ image: OTHER }, { workers: { idleTimeout: 60, max: 2, min: 0 } }, { workers: { idleTimeout: 120, max: 1, min: 0 } }, { timeout: 300000 },
    { gpu: { pools: ['ADA_24'], count: 2 } }, { env: { MOVING_CALLBACK_ORIGIN: 'https://preview-engine.example.invalid' } }, { type: 'LOAD_BALANCER' }]) {
    const g = fixture({ endpoints: [endpoint(MAUD, 'scoutgaming-moving-maud'), endpoint(VERA, 'scoutgaming-moving-vera-v1', overrides)] });
    await assert.rejects(g.run(overta), error => error.code === 'talplats_krav_uppfylls_inte', JSON.stringify(overrides));
    assert.deepEqual([g.writes(), g.sent], [[], []], 'never handed to Admin and never deleted');
  }
});

test('a template that does not meet the demands, or a registry login that is not exactly one, creates nothing', async () => {
  // The template's form and the engine's demands are checked before anything at RunPod is read or written.
  for (const overrides of [{ schemaVersion: 2 }, { dataCenterIds: [] }, { dataCenterIds: ['EU-RO-1', 'US-KS-2'] }, { dataCenterIds: ['EU-RO-1', 'EU-RO-1'] },
    { workers: { idleTimeout: 0 } }, { workers: { idleTimeout: 120 } }, { workers: { idleTimeout: 60, min: 1 } }, { workers: { idleTimeout: 60, max: 2 } },
    { timeout: 300000 }, { timeout: '180000' }, { gpu: { pools: [] } }, { gpu: { pools: ['ADA_24'], count: 2 } }, { scaling: { queueDelay: 4 } },
    { env: { SOME_TOKEN: 'x' } }, { env: { MOVING_CALLBACK_ORIGIN: 'https://preview-engine.example.invalid' } }, { env: { MOVING_BANK_STORE: 'a\nb' } },
    { image: OTHER }, { name: 'scoutgaming-moving-other' }, { registry: REGISTRY }, { ports: ['8888'] }, { disk: 0 }, { registryName: 'two words' }]) {
    const f = fixture({ template: { ...TEMPLATE, ...overrides } });
    // The reason names the file and the field, never a value from it.
    await assert.rejects(f.run(skapa), error => error.code === 'talplats_mall_ogiltig' && error.detail.includes('endpoint.json') && !error.detail.includes('preview-engine'),
      JSON.stringify(overrides));
    assert.deepEqual([f.writes(), f.sent, f.calls.filter(([, url]) => url.startsWith('https://api.runpod.'))], [[], [], []], JSON.stringify(overrides));
  }
  // A template with env carries only the worker's own names; the engine's address is always the job's.
  const carried = fixture({ template: { ...TEMPLATE, env: { MOVING_BANK_STORE: '/banks' } } });
  await carried.run(skapa);
  assert.deepEqual(carried.calls.find(([method, url]) => method === 'POST' && url === MANAGEMENT)[2].env, { MOVING_BANK_STORE: '/banks', MOVING_CALLBACK_ORIGIN: MOTOR });
  // Without the template (not in the image) nothing is called at RunPod.
  const unreadable = createTalplatsKind({ fetchImpl: async () => { throw new Error('no call'); }, image: () => IMAGE, template: () => talplatsRepoTemplate('/no/such/checkout'), sleep: async () => {} });
  await assert.rejects(unreadable({ job: { id: JOB, kind: 'talplats', payload: skapa }, journal: fixture().journal, signal: new AbortController().signal, env }),
    error => error.code === 'talplats_mall_saknas');
  // The registry login: none or two with the template's name, or a list RunPod refuses to show; nothing is created.
  for (const [registries, code] of [[[], 'talplats_registry_saknas'], [[{ id: 'registryother01', name: 'ghcr-other' }], 'talplats_registry_saknas'],
    [[{ id: REGISTRY, name: 'ghcr-fixture-read' }, { id: 'registrysecond1', name: 'ghcr-fixture-read' }], 'talplats_registry_saknas'],
    [[{ id: 'Not An Id', name: 'ghcr-fixture-read' }], 'talplats_registry_saknas'], [403, 'talplats_runpod_nekade']]) {
    const f = fixture({ registries });
    await assert.rejects(f.run(skapa), error => error.code === code, JSON.stringify(registries));
    assert.deepEqual([f.writes(), f.sent], [[], []], JSON.stringify(registries));
    assert.equal(f.journal.entries.some(([type]) => type === 'PLAN' || type === 'BETALT'), false);
  }
  // RunPod refuses the creation (400): nothing to delete, the reason without addresses or keys.
  const refused = fixture({ create: 'refused' });
  await assert.rejects(refused.run(skapa), error => error.code === 'talplats_runpod_nekade' && /HTTP 400: Bad Request – gpu pool not found/.test(error.detail));
  assert.deepEqual(refused.writes().map(([method]) => method), ['POST']);
});

test('a created endpoint that does not come back as sent is deleted again and never handed to Admin', async () => {
  for (const stored of [body => ({ ...body, workers: { ...body.workers, max: 3 } }), body => ({ ...body, image: OTHER }), body => ({ ...body, dataCenterIds: ['EU-RO-1'] }),
    body => ({ ...body, env: {} })]) {
    const f = fixture({ stored });
    await assert.rejects(f.run(skapa), error => error.code === 'talplats_krav_uppfylls_inte');
    assert.deepEqual(f.writes().map(([method]) => method), ['POST', 'DELETE']);
    assert.equal([...f.state.values()].some(item => item.name === 'scoutgaming-moving-linnea'), false);
    assert.deepEqual(f.sent, []);
    assert.ok(f.journal.entries.some(([type, text]) => type === 'NOTE' && /som jobbet skapade är borttagen igen/.test(text)));
  }
  // RunPod answers with the id but another name (a suffix): the endpoint is the job's own and goes again.
  const renamed = fixture({ stored: body => ({ ...body, name: `${body.name} -fb` }) });
  await assert.rejects(renamed.run(skapa), error => error.code === 'talplats_runpod_osakert' && /ett annat namn/.test(error.detail));
  assert.deepEqual(renamed.writes().map(([method]) => method), ['POST', 'DELETE']);
  // Health that never answers: deleted as well.
  const silent = fixture({ healthAfter: 100 });
  await assert.rejects(silent.run(skapa), error => error.code === 'talplats_krav_uppfylls_inte' && /hälsan/.test(error.detail));
  assert.deepEqual(silent.writes().map(([method]) => method), ['POST', 'DELETE']);
  // Health that answers after a while is waited for.
  assert.match((await fixture({ healthAfter: 3 }).run(skapa)).summary, /är klar/);
});

test('Admin refusing for good deletes the endpoint the job created; an unknown answer keeps it for a rerun', async () => {
  const final = fixture({ admin: [[409, { error: 'studio_talplats_limit', detail: 'Högst 8 dealers kan ha rörligt tal i den här miljön.' }]] });
  await assert.rejects(final.run(skapa), error => error.code === 'talplats_admin_nekade');
  assert.deepEqual(final.writes().map(([method]) => method), ['POST', 'DELETE']);
  // Admin says another dealer has the endpoint: never deleted, however certain the answer.
  for (const admin of [[[409, { error: 'studio_talplats_endpoint_taken', detail: 'Endpointen tillhör redan en annan dealer.' }]],
    ['network', [409, { error: 'studio_talplats_endpoint_taken' }]]]) {
    const taken = fixture({ admin });
    await assert.rejects(taken.run(skapa), error => error.code === 'talplats_admin_nekade');
    assert.deepEqual(taken.writes().map(([method]) => method), ['POST']);
    assert.ok(taken.journal.entries.some(([type, text]) => type === 'NOTE' && /hör till en annan dealer/.test(text)));
  }
  const cancelled = fixture({ admin: [[409, { error: 'studio_talplats_not_running', detail: 'Jobbet avbröts.' }]] });
  await assert.rejects(cancelled.run(skapa), error => error.code === 'talplats_admin_nekade');
  assert.deepEqual(cancelled.writes().map(([method]) => method), ['POST', 'DELETE']);
  // A lost answer, then "not running": an earlier attempt may have saved it, so it stays.
  const lost = fixture({ admin: ['network', [409, { error: 'studio_talplats_not_running' }]] });
  await assert.rejects(lost.run(skapa));
  assert.deepEqual(lost.writes().map(([method]) => method), ['POST']);
  assert.ok(lost.journal.entries.some(([type, text]) => type === 'NOTE' && /lämnas kvar: Admins svar är okänt/.test(text)));
  // A lost answer, then a refusal read from the saved project: the row does not hold it, so it goes.
  const checked = fixture({ admin: ['network', [409, { error: 'studio_talplats_exists' }]] });
  await assert.rejects(checked.run(skapa));
  assert.deepEqual(checked.writes().map(([method]) => method), ['POST', 'DELETE']);
  // Admin busy every time (a temporary refusal, not a final one): kept for a rerun.
  const busy = fixture({ admin: Array.from({ length: 6 }, () => [503, { error: 'studio_talplats_retry' }]) });
  await assert.rejects(busy.run(skapa), error => error.code === 'talplats_admin_misslyckades');
  assert.deepEqual(busy.writes().map(([method]) => method), ['POST']);
  assert.equal(busy.sent.length, 6);
  // A lost answer and then done: the place is saved (Admin's own "same endpoint again" answer).
  const retried = fixture({ admin: ['network'] });
  assert.match((await retried.run(skapa)).summary, /är klar/);
  assert.equal(retried.sent.length, 2);
  for (const f of [final, cancelled, lost, checked, busy, retried]) noSecrets(f);
});

test('an uncertain creation is settled by the name list, never by creating again', async () => {
  // 502 after RunPod created it: the endpoint with the name is this job's, checked and handed over.
  const lost = fixture({ create: 'lost' });
  assert.match((await lost.run(skapa)).summary, /skapad ur repots mall/);
  assert.equal(lost.writes().filter(([method]) => method === 'POST').length, 1);
  // No answer and nothing created: the job stops and says so; nothing to delete.
  const nothing = fixture({ create: 'lost-nothing' });
  await assert.rejects(nothing.run(skapa), error => error.code === 'talplats_runpod_osakert');
  assert.deepEqual(nothing.writes().map(([method]) => method), ['POST']);
  assert.ok(nothing.journal.entries.some(([type, text]) => type === 'NOTE' && /stoppar nästa körning/.test(text)));
  // An answer naming an endpoint that was on the account before (here Maud's) is never deleted as the job's own.
  const echo = fixture({ create: 'echo-reference' });
  await assert.rejects(echo.run(skapa), error => error.code === 'talplats_runpod_osakert');
  assert.deepEqual(echo.writes().map(([method]) => method), ['POST']);
  assert.ok(echo.state.has(MAUD));
  assert.ok(echo.journal.entries.some(([type, text]) => type === 'NOTE' && /fanns före jobbet och rörs inte/.test(text)));
  // The same with one of the four protected endpoints, missing from an incomplete list and with the dealer's exact name
  // (kevin-v3's), when Admin then refuses for good: the clean-up after the job never deletes it.
  const older = endpoint('7rc53e1qr8cefa', 'scoutgaming-moving-kevin-v3', { workers: { idleTimeout: 60, max: 1, min: 0 } });
  const hiddenOne = fixture({ endpoints: [endpoint(MAUD, 'scoutgaming-moving-maud'), older], hidden: [older.id], create: 'echo-hidden',
    admin: [[409, { error: 'studio_talplats_limit', detail: 'Högst 8 dealers kan ha rörligt tal i den här miljön.' }]] });
  await assert.rejects(hiddenOne.run({ ...skapa, dealerId: 'kevin-v3' }));
  assert.deepEqual(hiddenOne.writes().map(([method]) => method), ['POST'], 'no DELETE');
  assert.ok(hiddenOne.state.has(older.id));
});

test('without the keys nothing is called', async () => {
  for (const overrides of [{ STUDIO_WORKER_RUNPOD_API_KEY: '' }, { STUDIO_WORKER_ADMIN_TOKEN: '' }, { CROUPIER_PUBLIC_ORIGIN: '' }]) {
    const f = fixture();
    await assert.rejects(f.run(skapa, overrides), error => error.code === 'talplats_nyckel_saknas');
    assert.deepEqual(f.calls, []);
  }
});

test('the pure demands match the engine\'s reading of a v2 endpoint', () => {
  const ok = endpoint(MAUD, 'scoutgaming-moving-maud');
  assert.deepEqual(talplatsShortcomings(ok, { image: IMAGE, motor: MOTOR, eu: true }), []);
  assert.deepEqual(talplatsShortcomings({ ...ok, workers: { idleTimeout: 60, max: 1, min: 1 } }, { image: IMAGE, motor: MOTOR, workersMin: [0] }), ['workers (min 0, max 1)']);
  assert.deepEqual(talplatsShortcomings({ ...ok, type: undefined }, { image: IMAGE, motor: MOTOR }), [], 'v2 may omit type for a queue endpoint');
  // The body is the template's, so it passes the same demands the created endpoint is read back against.
  assert.deepEqual(talplatsShortcomings(talplatsCreateBody(TEMPLATE, { dealerId: DEALER, image: IMAGE, motor: MOTOR, registry: REGISTRY }),
    { name: talplatsName(DEALER), image: IMAGE, motor: MOTOR, workersMin: [0], eu: true }), []);
  assert.throws(() => talplatsCreateBody({ ...TEMPLATE, env: { OTHER_KEY: 'secret-looking-value' } }, { dealerId: DEALER, image: IMAGE, motor: MOTOR }),
    error => error.code === 'talplats_mall_ogiltig' && /OTHER_KEY/.test(error.detail) && !error.detail.includes('secret-looking-value'));
  // A template is never an endpoint: one read from RunPod (with id, name, image, min and max) is refused as it stands.
  assert.throws(() => talplatsTemplate({ schemaVersion: 1, ...ok }), error => error.code === 'talplats_mall_ogiltig' && /okända fält/.test(error.detail));
});

// --- Ta bort GPU-plats (payload.bort) -------------------------------------------------------------------------------------
// The four endpoints that the code may never delete, whatever the row, the job or the name says (the leader, 11 November 2026):
// Maud's and Vera's places and two endpoints with the job's name pattern that were made by hand.
const PROTECTED = ['bo8xu23swg5cmr', '1pt07624s5iqfg', 'xdtgzndix4mcyb', '7rc53e1qr8cefa'];
const CREATOR = '6f1c2b3a-4d5e-4f60-8a71-000000000a02', OWN = 'skapadlinnea01';
const bort = (endpointId = OWN, dealerId = DEALER) => ({ dealerId, endpointId, bort: CREATOR });
const confirmed = (endpointId = OWN, dealerId = DEALER) => [200, { dealerId, endpointId, radera: true, namn: talplatsName(dealerId) }];

test('the removal contract: never a protected endpoint, always the creating job; the list is exactly the four', () => {
  assert.deepEqual([...STUDIO_TALPLATS_SKYDDADE].sort(), [...PROTECTED].sort());
  assert.deepEqual(validateStudioJobRequest({ kind: 'talplats', payload: bort() }).payload, bort());
  for (const id of PROTECTED) {
    assert.throws(() => validateStudioJobRequest({ kind: 'talplats', payload: bort(id) }), error => error.code === 'studio_job_invalid', id);
  }
  for (const payload of [{ ...bort(), bort: 'not-a-job' }, { ...bort(), referens: MAUD }, { ...bort(), motor: MOTOR }, { dealerId: DEALER, bort: CREATOR }, { ...bort(), endpointId: 'Bad id' }]) {
    assert.throws(() => validateStudioJobRequest({ kind: 'talplats', payload }), error => error.code === 'studio_job_invalid', JSON.stringify(payload));
  }
});

test('Ta bort GPU-plats deletes the dealer\'s own endpoint only after Admin confirms and RunPod shows exactly its id and name', async () => {
  const f = fixture({ endpoints: [endpoint(MAUD, 'scoutgaming-moving-maud'), endpoint(OWN, talplatsName(DEALER))], admin: [confirmed()] });
  const result = await f.run(bort());
  assert.deepEqual(f.journal.steps, ['admin', 'lasa', 'tom', 'radera']);
  assert.deepEqual(f.sent, [['GET']], 'Admin is asked, never told');
  assert.deepEqual(f.writes(), [['DELETE', `${MANAGEMENT}/${OWN}`]]);
  // The engine gets its 30 s read of the project and closes her lane before the endpoint is even looked at for deletion,
  // and the health is read (empty) between Admin's yes and the deletion.
  assert.equal(f.sleeps[0], TALPLATS_REMOVE_SETTLE_MS);
  assert.ok(TALPLATS_REMOVE_SETTLE_MS >= 3 * 30_000);
  const order = f.calls.map(([method, url]) => `${method} ${url}`);
  assert.ok(order.indexOf(`GET https://api.runpod.ai/v2/${OWN}/health`) > order.indexOf(`GET https://admin.example.invalid/admin-app/api/jobs/${JOB}/talplats`));
  assert.ok(order.indexOf(`GET https://api.runpod.ai/v2/${OWN}/health`) < order.indexOf(`DELETE ${MANAGEMENT}/${OWN}`));
  assert.equal(f.state.has(OWN), false); assert.equal(f.state.has(MAUD), true);
  assert.match(result.summary, /raderad hos RunPod/);
  assert.ok(f.journal.entries.some(([type, text]) => type === 'NOTE' && text.includes(OWN) && text.includes(CREATOR)), 'a journal line names the endpoint and the job that created it');
  noSecrets(f);
  // Already gone at RunPod: nothing to delete, the removal is done.
  const gone = fixture({ admin: [confirmed()] });
  await gone.run(bort());
  assert.deepEqual([gone.journal.steps, gone.writes()], [['admin', 'lasa'], []]);
});

test('Ta bort GPU-plats never deletes an endpoint with a job or a working worker on it: it waits, and leaves it when it stays busy', async () => {
  const busy = (jobs, workers) => ({ jobs: { ...health.jobs, ...jobs }, workers: { ...health.workers, ...workers } });
  const mine = () => [endpoint(OWN, talplatsName(DEALER))];
  // A speech attempt still running when the place was removed: deleted only once the endpoint is empty, never under it.
  const draining = fixture({ endpoints: mine(), admin: [confirmed()], healths: [busy({ inProgress: 1 }, { running: 1 }), busy({ inQueue: 1 }, {})] });
  await draining.run(bort());
  const order = draining.calls.map(([method, url]) => `${method} ${url}`);
  assert.equal(order.filter(line => line.endsWith('/health')).length, 3);
  assert.equal(order.at(-1), `DELETE ${MANAGEMENT}/${OWN}`);
  assert.deepEqual(draining.sleeps, [TALPLATS_REMOVE_SETTLE_MS, 15_000, 15_000]);
  // An idle worker (no job) does not hold the deletion up.
  const idle = fixture({ endpoints: mine(), admin: [confirmed()], healths: [busy({}, { idle: 1, ready: 1 })] });
  await idle.run(bort());
  assert.equal(idle.state.has(OWN), false);
  // Never empty: nothing is deleted, the job falls with the reason, and the endpoint stays as it was.
  const stuck = fixture({ endpoints: mine(), admin: [confirmed()], healths: Array.from({ length: 20 }, () => busy({ inProgress: 1 }, { running: 1 })) });
  await assert.rejects(stuck.run(bort()), error => error.code === 'talplats_radering_upptagen' && /inte tom/.test(error.detail) && /lämnas orörd/.test(error.detail));
  assert.deepEqual([stuck.writes(), stuck.state.has(OWN)], [[], true]);
  assert.equal(stuck.calls.filter(([, url]) => url.endsWith('/health')).length, 12);
  noSecrets(stuck);
});

test('Ta bort GPU-plats never deletes a protected endpoint, one Admin does not confirm, or one whose name is not exactly the dealer\'s', async () => {
  // The protected four: refused before any call, even with a forged payload past the contract and Admin saying yes.
  for (const id of PROTECTED) {
    const f = fixture({ endpoints: [endpoint(id, talplatsName(DEALER))], admin: [confirmed(id)] });
    const kind = createTalplatsKind({ fetchImpl: async (...args) => { f.calls.push(['FETCH', String(args[0])]); throw new Error('no call'); }, image: () => IMAGE, sleep: async () => {} });
    await assert.rejects(kind({ job: { id: JOB, kind: 'talplats', payload: bort(id) }, journal: f.journal, signal: new AbortController().signal, env }),
      error => error.code === 'talplats_radering_nekad', id);
    assert.throws(() => f.run({ ...bort(), endpointId: id }), error => error.code === 'studio_job_invalid', 'the contract refuses it too');
    assert.deepEqual(f.calls, [], id);
    assert.equal(f.state.has(id), true);
  }
  // Admin refuses (the row still has it, another dealer has it, or the job did not create it): nothing is read or deleted at RunPod.
  for (const reply of [[409, { error: 'studio_talplats_radering_nekad', detail: 'Endpointen raderas inte: endpointen står i miljövariabeln.' }],
    [200, { dealerId: DEALER, endpointId: OWN, radera: false }], [200, { ...confirmed()[1], endpointId: 'skapadother001' }], [200, { ...confirmed()[1], namn: 'scoutgaming-moving-maud' }]]) {
    const f = fixture({ endpoints: [endpoint(OWN, talplatsName(DEALER))], admin: [reply] });
    await assert.rejects(f.run(bort()), error => ['talplats_admin_nekade', 'talplats_radering_nekad'].includes(error.code), JSON.stringify(reply));
    assert.deepEqual(f.writes(), [], JSON.stringify(reply)); assert.equal(f.state.has(OWN), true);
  }
  // Admin says yes but RunPod shows another name: only the exact name is the dealer's own place.
  for (const name of [`${talplatsName(DEALER)} 2`, 'scoutgaming-moving-photo-2b6f3f97bacb', talplatsName('kevin-v3'), 'dealer-lab-linnea', ` ${talplatsName(DEALER)}`]) {
    const f = fixture({ endpoints: [endpoint(OWN, name)], admin: [confirmed()] });
    await assert.rejects(f.run(bort()), error => error.code === 'talplats_radering_nekad', name);
    assert.deepEqual(f.writes(), [], name); assert.equal(f.state.has(OWN), true);
  }
});
