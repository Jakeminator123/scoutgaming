// Jobbtypen talplats (kinds/talplats.mjs) mot en falsk RunPod (management-API v2 och hälsan) och en falsk Admin: skapandet som
// kopia av referensen, övertagandet ur miljövariabeln, en endpoint med namnet som aldrig rörs, kraven på endpointen och raderingen när Admin
// slutligt nekar. Inget nät och ingen riktig nyckel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTalplatsKind, talplatsCreateBody, talplatsImage, talplatsName, talplatsShortcomings, TALPLATS_REPO_FILES } from '../kinds/talplats.mjs';
import { createWorkerKinds } from '../kinds/index.mjs';
import { STUDIO_DEALER_TAL_KINDS, STUDIO_ENVIRONMENT_EXCLUSIVE_KINDS, STUDIO_JOB_KINDS, validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';

const KEY = ['rp', 'fixture', 'nyckel'].join('_'), ADMIN = 'k'.repeat(40);
const env = { STUDIO_WORKER_ADMIN_TOKEN: ADMIN, CROUPIER_PUBLIC_ORIGIN: 'https://admin.example.invalid', STUDIO_WORKER_RUNPOD_API_KEY: KEY };
const JOB = '6f1c2b3a-4d5e-4f60-8a71-000000000a01', DEALER = 'linnea', MOTOR = 'https://engine.example.invalid';
const IMAGE = `ghcr.io/jakeminator123/moving-gpu-worker@sha256:${'a'.repeat(64)}`, OTHER = `ghcr.io/jakeminator123/moving-gpu-worker@sha256:${'b'.repeat(64)}`;
const MAUD = 'referensmaud01', VERA = 'variabelvera01';
const MANAGEMENT = 'https://api.runpod.io/v2/serverless';

// Mauds endpoint som v2 visar den (läst 11 november 2026, värdena utbytta mot attrapper).
const endpoint = (id, name, overrides = {}) => ({
  id, name, type: 'QUEUE', image: IMAGE, args: '{}', createdAt: '2026-11-09T04:35:38.17Z',
  dataCenterIds: ['EU-RO-1', 'EU-SE-1', 'EUR-IS-1'], disk: 30, env: { MOVING_CALLBACK_ORIGIN: MOTOR }, flashboot: 'FLASHBOOT',
  gpu: { allowedCudaVersions: [], count: 1, minCudaVersion: '12.0', pools: ['ADA_24', 'AMPERE_48'] }, mounts: { global: [], network: [] },
  networkVolumes: [], ports: ['8888/http', '22/tcp'], registry: 'registryfixture01', scaling: { queueDelay: 4, type: 'QUEUE_DELAY' }, tags: [],
  timeout: 180000, workers: { idleTimeout: 60, max: 1, min: 1 }, ...overrides });
const health = { jobs: { completed: 0, failed: 0, inProgress: 0, inQueue: 0, retried: 0 }, workers: { idle: 0, initializing: 0, ready: 0, running: 0, throttled: 0, unhealthy: 0 } };

function fixture({ endpoints = [endpoint(MAUD, 'scoutgaming-moving-maud'), endpoint(VERA, 'scoutgaming-moving-vera-v1', { workers: { idleTimeout: 60, max: 1, min: 0 } })],
  admin = [], create = 'ok', stored = body => body, healthAfter = 0 } = {}) {
  const state = new Map(endpoints.map(item => [item.id, structuredClone(item)]));
  const calls = [], sent = [], adminReplies = [...admin];
  let healthReads = 0, next = 1;
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push([method, url]);
    if (url.startsWith('https://admin.example.invalid/')) {
      assert.equal(url, `https://admin.example.invalid/admin-app/api/jobs/${JOB}/talplats`);
      assert.equal(init.headers.authorization, `Bearer ${ADMIN}`);
      const body = JSON.parse(init.body);
      sent.push(body);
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
      return healthReads > healthAfter ? Response.json(health) : Response.json({ title: 'Not Found' }, { status: 404 });
    }
    if (method === 'GET' && url.startsWith(`${MANAGEMENT}?`)) {
      return Response.json({ endpoints: [...state.values()].map(item => structuredClone(item)), pagination: { nextCursor: null, hasNextPage: false } });
    }
    if (method === 'POST' && url === MANAGEMENT) {
      const body = JSON.parse(init.body);
      calls.at(-1).push(body);
      const id = `skapad${String(next++).padStart(7, '0')}`;
      if (create === 'refused') return Response.json({ title: 'Bad Request', detail: 'gpu pool not found' }, { status: 400 });
      state.set(id, { ...stored(structuredClone(body)), id, createdAt: '2026-11-11T12:00:00Z', mounts: { global: [], network: [] }, networkVolumes: [], tags: [] });
      if (create === 'lost') return new Response('upstream', { status: 502 });
      if (create === 'lost-nothing') { state.delete(id); throw new TypeError('fetch failed'); }
      // RunPod answers with an endpoint that existed before (the reference): nothing of it is the job's.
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
  const kind = createTalplatsKind({ fetchImpl, image: () => IMAGE, sleep: async () => {}, retryMs: 0, healthWaitMs: 0 });
  const journal = { entries: [], steps: [],
    async step(id, label, work) { this.steps.push(id); return work(); },
    async plan(entry) { this.entries.push(['PLAN', entry]); }, async paid(entry) { this.entries.push(['BETALT', entry]); }, async note(text) { this.entries.push(['NOTE', text]); } };
  const run = (payload, overrides = {}) => kind({ job: { id: JOB, kind: 'talplats', payload: validateStudioJobRequest({ kind: 'talplats', payload }).payload },
    journal, signal: new AbortController().signal, workDir: null, env: { ...env, ...overrides } });
  const writes = () => calls.filter(([method, url]) => method !== 'GET' && !url.startsWith('https://admin.'));
  return { state, calls, sent, journal, run, writes };
}
const skapa = { dealerId: DEALER, endpointId: null, referens: MAUD, motor: MOTOR };
const overta = { dealerId: 'vera', endpointId: VERA, referens: null, motor: MOTOR };
const noSecrets = f => { const text = JSON.stringify(f.journal.entries); assert.ok(!text.includes(KEY) && !text.includes(ADMIN) && !/Bearer/.test(text), text); };

test('the contract: a dealer, exactly one of a takeover endpoint and a reference, the engine origin; one attempt, not direct, one per dealer and environment', () => {
  assert.deepEqual(validateStudioJobRequest({ kind: 'talplats', payload: skapa }), { kind: 'talplats', payload: skapa, maxAttempts: 1, leaseSeconds: 900 });
  for (const payload of [{ ...skapa, referens: null }, { ...skapa, endpointId: VERA }, { ...skapa, referens: 'Bad id' }, { ...skapa, dealerId: 'Linnea' },
    { ...skapa, motor: 'http://engine.example.invalid' }, { ...skapa, motor: `${MOTOR}/` }, { ...skapa, motor: `${MOTOR}/path` }, { ...skapa, motor: 'https://user@engine.example.invalid' },
    { ...skapa, extra: 1 }, { dealerId: DEALER, endpointId: null, referens: MAUD }]) {
    assert.throws(() => validateStudioJobRequest({ kind: 'talplats', payload }), error => error.code === 'studio_job_invalid', JSON.stringify(payload));
  }
  assert.deepEqual([STUDIO_JOB_KINDS.talplats.direct, STUDIO_JOB_KINDS.talplats.paid, STUDIO_JOB_KINDS.talplats.maxAttempts], [false, true, 1]);
  assert.ok(STUDIO_DEALER_TAL_KINDS.includes('talplats'));
  assert.deepEqual([...STUDIO_ENVIRONMENT_EXCLUSIVE_KINDS], ['talplats']);
  assert.equal(typeof createWorkerKinds().talplats, 'function');
  assert.deepEqual([...TALPLATS_REPO_FILES], ['docs/operations/images.json', 'services/moving-gpu-worker/release.json']);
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

test('a new place is created as a copy of the reference, read back, checked and handed to Admin; creating costs 0 at rest', async () => {
  const f = fixture();
  const result = await f.run(skapa);
  assert.deepEqual(f.journal.steps, ['image', 'referens', 'namn', 'skapa', 'kontroll', 'admin']);
  const created = f.calls.find(([method, url]) => method === 'POST' && url === MANAGEMENT)[2];
  // The reference's settings, with the job's own name, image, engine origin and 0 workers at rest.
  assert.deepEqual(created, { name: talplatsName(DEALER), type: 'QUEUE', image: IMAGE, gpu: { pools: ['ADA_24', 'AMPERE_48'], count: 1, minCudaVersion: '12.0' },
    workers: { min: 0, max: 1, idleTimeout: 60 }, scaling: { queueDelay: 4, type: 'QUEUE_DELAY' }, timeout: 180000, flashboot: 'FLASHBOOT',
    dataCenterIds: ['EU-RO-1', 'EU-SE-1', 'EUR-IS-1'], env: { MOVING_CALLBACK_ORIGIN: MOTOR }, disk: 30, registry: 'registryfixture01', ports: ['8888/http', '22/tcp'] });
  assert.equal(created.name, 'scoutgaming-moving-linnea');
  const id = [...f.state.values()].find(item => item.name === created.name).id;
  assert.deepEqual(f.sent, [{ endpointId: id, templateId: null }]);
  assert.match(result.summary, new RegExp(`endpointen ${id} \\(scoutgaming-moving-linnea\\), skapad som kopia av ${MAUD}`));
  // Read back: the configuration, the worker list and the health on the serverless address.
  for (const url of [`${MANAGEMENT}/${id}`, `${MANAGEMENT}/${id}/workers`, `https://api.runpod.ai/v2/${id}/health`]) assert.ok(f.calls.some(([method, u]) => method === 'GET' && u === url), url);
  const money = f.journal.entries.filter(([type]) => type !== 'NOTE').map(([type, entry]) => [type, entry.step, entry.model, entry.credits]);
  assert.deepEqual(money, [['PLAN', 'skapa', 'runpod-serverless', 0], ['BETALT', 'skapa', 'runpod-serverless', 0]]);
  assert.match(f.journal.entries.find(([type]) => type === 'PLAN')[1].note, /0 workers i vila .* kostar inget/);
  // The reference and the other endpoints are untouched; only one write, the creation.
  assert.deepEqual(f.writes().map(([method, url]) => [method, url]), [['POST', MANAGEMENT]]);
  noSecrets(f);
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

test('a reference that does not meet the demands creates nothing', async () => {
  for (const overrides of [{ image: OTHER }, { env: { MOVING_CALLBACK_ORIGIN: 'https://preview-engine.example.invalid' } }, { dataCenterIds: [] }, { dataCenterIds: ['EU-RO-1', 'US-KS-2'] },
    { env: { MOVING_CALLBACK_ORIGIN: MOTOR, SOME_TOKEN: 'x' } }, { workers: { idleTimeout: 0, max: 1, min: 0 } }]) {
    const f = fixture({ endpoints: [endpoint(MAUD, 'scoutgaming-moving-maud', overrides)] });
    await assert.rejects(f.run(skapa), error => error.code === 'talplats_referens_ogiltig', JSON.stringify(overrides));
    assert.deepEqual([f.writes(), f.sent], [[], []]);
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
  assert.match((await lost.run(skapa)).summary, /skapad som kopia/);
  assert.equal(lost.writes().filter(([method]) => method === 'POST').length, 1);
  // No answer and nothing created: the job stops and says so; nothing to delete.
  const nothing = fixture({ create: 'lost-nothing' });
  await assert.rejects(nothing.run(skapa), error => error.code === 'talplats_runpod_osakert');
  assert.deepEqual(nothing.writes().map(([method]) => method), ['POST']);
  assert.ok(nothing.journal.entries.some(([type, text]) => type === 'NOTE' && /stoppar nästa körning/.test(text)));
  // An answer naming an endpoint that was on the account before (here the reference) is never deleted as the job's own.
  const echo = fixture({ create: 'echo-reference' });
  await assert.rejects(echo.run(skapa), error => error.code === 'talplats_runpod_osakert');
  assert.deepEqual(echo.writes().map(([method]) => method), ['POST']);
  assert.ok(echo.state.has(MAUD));
  assert.ok(echo.journal.entries.some(([type, text]) => type === 'NOTE' && /fanns före jobbet och rörs inte/.test(text)));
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
  assert.throws(() => talplatsCreateBody({ ...ok, env: { MOVING_CALLBACK_ORIGIN: MOTOR, OTHER_KEY: 'x' } }, { dealerId: DEALER, image: IMAGE, motor: MOTOR }),
    error => error.code === 'talplats_referens_ogiltig' && /OTHER_KEY/.test(error.detail) && !/'x'/.test(error.detail));
});
