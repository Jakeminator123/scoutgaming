// Jobbtypen snabb (snabbjobbet, /skapa/snabb): kontraktet för stegens payload, kedjans vy och fortsättning
// (packages/studio-registry/server/snabb-chain.mjs) och stegen i workern (kinds/snabb.mjs): planen kör bibliotekets
// plan på riktigt med fotot ur planjobbets mapp, ett betalt steg nekas över kostnadstaket innan något körs, och
// provläget kör kedjan utan att något betalt skickas. Köns ordning (efter) provas i test/storage/studio-job-queue.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STUDIO_JOB_KINDS, SNABB_STEPS, StudioJobError, validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { SNABB_STEG, readSnabbPlan, snabbChainView, snabbContinuation, snabbDealerId, snabbJobId, snabbPlanPayload } from '../../../packages/studio-registry/server/snabb-chain.mjs';
import { createSnabbKind, paidInJournals } from '../kinds/snabb.mjs';
import { defaultRoots } from '../kinds/snabblage.mjs';
import { WORKER_KINDS } from '../kinds/index.mjs';

const K = '6f1c2b3a-4d5e-4f60-8a71-000000000301';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const invalid = error => error instanceof StudioJobError && error.code === 'studio_job_invalid';
const plan = (extra = {}) => snabbPlanPayload({ kedja: K, namn: 'anna', etikett: 'Anna', prov: false, beskrivning: 'kvinna 35 år, mörkt hår', ...extra });

function fakeJournal() {
  const calls = { steps: [], plan: [], paid: [], notes: [], artifacts: new Map() };
  return { calls, journal: {
    async step(id, label, work) { calls.steps.push(id); return work(); },
    async plan(row) { calls.plan.push(row); }, async paid(row) { calls.paid.push(row); }, async note(text) { calls.notes.push(text); },
    async artifact(name, bytes, options) { calls.artifacts.set(name, { bytes: Buffer.from(bytes), contentType: options?.contentType }); },
  } };
}
const job = (payload, id = K) => ({ id, kind: 'snabb', attempt: 1, maxAttempts: 1, payload: validateStudioJobRequest({ kind: 'snabb', payload }).payload });
const run = (kind, payload, options = {}) => { const { calls, journal } = fakeJournal(); return { calls, result: kind({ job: job(payload), journal, signal: new AbortController().signal, workDir: options.workDir ?? tmpdir(), env: options.env ?? {} }) }; };

test('the snabb payload: plan takes the photo or description, later steps take efter and the approved cap, and the kind is paid with one attempt', () => {
  assert.deepEqual(SNABB_STEPS, SNABB_STEG.map(row => row.steg));
  assert.deepEqual([STUDIO_JOB_KINDS.snabb.paid, STUDIO_JOB_KINDS.snabb.maxAttempts], [true, 1]);
  assert.ok(WORKER_KINDS.snabb, 'the worker runs the kind');
  const foto = { jobb: K, sha256: 'a'.repeat(64), size: 2048, typ: 'jpg' };
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabb', payload: plan({ foto }) }).payload, { ...plan(), foto });
  const next = { kedja: K, nr: 2, efter: K, steg: 'dealer', namn: 'anna', etikett: 'Anna', prov: false, tak: 1883 };
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabb', payload: next }).payload, next);
  for (const payload of [plan({ beskrivning: undefined }), { ...plan(), efter: K }, { ...next, efter: null }, { ...next, tak: undefined }, { ...next, beskrivning: 'x' },
    { ...plan(), tak: 10 }, { ...plan(), steg: 'import' }, { ...plan(), namn: 'Anna' }, { ...plan(), namn: 'an--na' }, plan({ foto: { ...foto, typ: 'gif' } }),
    plan({ foto: { ...foto, size: 5 * 1024 * 1024 } }), { ...plan(), kedja: 'x' }, { ...plan(), prov: 'ja' }, { ...plan(), extra: 1 }]) {
    const clean = Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined));
    assert.throws(() => validateStudioJobRequest({ kind: 'snabb', payload: clean }), invalid, JSON.stringify(clean).slice(0, 120));
  }
});

test('dealer ids come from the name, stay free and keep the contract shape', () => {
  assert.equal(snabbDealerId('Åsa Öberg'), 'asa-oberg');
  assert.equal(snabbDealerId('Anna', ['anna', 'anna-2']), 'anna-3');
  assert.equal(snabbDealerId('Anna', [], { prefix: 'prov-' }), 'prov-anna');
  assert.equal(snabbDealerId('42 !!'), 'dealer');
  assert.match(snabbDealerId('x'.repeat(80)), /^[a-z][a-z0-9-]{1,38}$/);
  assert.equal(snabbJobId(K, 'dealer', 2), snabbJobId(K, 'dealer', 2));
  assert.notEqual(snabbJobId(K, 'dealer', 2), snabbJobId(K, 'dealer', 3));
  assert.match(snabbJobId(K, 'plan', 2), /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
});

test('the chain view and its continuation: plan first, Skapa dealern queues the rest with the cap, and a retry never queues a step that succeeded', () => {
  let jobs = [{ id: K, kind: 'snabb', status: 'running', payload: job(plan()).payload, createdAt: '2026-11-06T10:00:00.000Z' }];
  assert.equal(snabbChainView(jobs, K).lage, 'kontroll');
  assert.throws(() => snabbContinuation(jobs, K, { tak: 1 }), error => error.code === 'snabb_pagar');
  jobs[0].status = 'succeeded';
  const ready = snabbChainView(jobs, K);
  assert.deepEqual([ready.lage, ready.steg.map(row => row.status)], ['redo', ['klart', 'inte-startat', 'inte-startat', 'inte-startat', 'inte-startat']]);
  const rest = snabbContinuation(jobs, K, { tak: 1883 });
  assert.deepEqual(rest.map(row => [row.payload.steg, row.payload.nr, row.payload.tak]), [['portratt', 2, 1883], ['dealer', 3, 1883], ['klippkarta', 4, 1883], ['import', 5, 1883]]);
  assert.deepEqual(rest.map(row => row.payload.efter), [K, rest[0].id, rest[1].id, rest[2].id]);
  for (const row of rest) validateStudioJobRequest({ kind: 'snabb', payload: row.payload });
  jobs = [...jobs, ...rest.map((row, index) => ({ id: row.id, kind: 'snabb', status: ['succeeded', 'failed', 'cancelled', 'cancelled'][index], payload: row.payload, createdAt: '2026-11-06T10:01:00.000Z' }))];
  const stopped = snabbChainView(jobs, K);
  assert.deepEqual([stopped.lage, stopped.steg.map(row => row.status), stopped.tak], ['stoppad', ['klart', 'klart', 'fel', 'avbrutet', 'avbrutet'], 1883]);
  const retry = snabbContinuation(jobs, K, { tak: 1883 });
  assert.deepEqual(retry.map(row => [row.payload.steg, row.payload.nr]), [['dealer', 6], ['klippkarta', 7], ['import', 8]], 'the photo step that succeeded is not queued again');
  assert.equal(retry[0].payload.efter, rest[0].id);
  assert.equal(retry[0].id, snabbJobId(K, 'dealer', 2), 'the same retry twice gets the same id (409 in the queue)');
  // A plan that failed is retried alone, with the same photo and description.
  const failed = [{ id: K, kind: 'snabb', status: 'failed', payload: job(plan()).payload, createdAt: '2026-11-06T10:00:00.000Z' }];
  const again = snabbContinuation(failed, K, { tak: 0 });
  assert.deepEqual(again.map(row => [row.payload.steg, row.payload.efter, row.payload.beskrivning]), [['plan', null, 'kvinna 35 år, mörkt hår']]);
  assert.equal(snabbChainView([], K), null);
  assert.equal(readSnabbPlan({ schema: 'snabb-plan/1', kostnad: { hogst: 10, forvantat: 8 }, saknas: [], prov: true })?.kostnad.hogst, 10);
  assert.equal(readSnabbPlan({ schema: 'snabb-plan/1', kostnad: { hogst: -1, forvantat: 8 }, saknas: [], prov: true }), null);
});

test('the plan step fetches the photo from the plan job folder, runs the library plan and writes the chain cost and what a real run lacks', async () => {
  const state = await mkdtemp(join(tmpdir(), 'snabb-state-')), work = await mkdtemp(join(tmpdir(), 'snabb-work-'));
  const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(4096, 7)]);
  const key = `croupier/jobs/${K}/artifacts/foto.jpg`;
  const jobBlob = { async get(name) { assert.equal(name, key); return { stream: new Blob([photo]).stream(), size: photo.length, contentType: 'image/jpeg' }; } };
  const checks = Object.fromEntries(['ffmpeg', 'ffprobe', 'python', 'dealerFactory', 'studioApp', 'repo', 'skript'].map(name => [name, () => true]));
  const bank = { async exists(name) { return name === 'paow'; }, async hydrate() { throw new Error('the plan never hydrates a bank'); } };
  const kind = createSnabbKind({ roots: defaultRoots({ state }), checks: { ...checks, runway: () => false }, bank, jobBlob });
  const { calls, result } = run(kind, plan({ foto: { jobb: K, sha256: sha(photo), size: photo.length, typ: 'jpg' } }), { workDir: work });
  const value = await result;
  assert.deepEqual(calls.steps, ['foto', 'krav', 'plan', 'filer']);
  assert.equal(await readFile(join(state, 'anna', 'snabb', 'foto.jpg')).then(sha), sha(photo));
  const saved = JSON.parse(calls.artifacts.get('snabb-plan.json').bytes.toString('utf8'));
  assert.ok(readSnabbPlan(saved), JSON.stringify(saved).slice(0, 200));
  assert.deepEqual(saved.steg.map(row => row.steg), ['portratt', 'dealer']);
  assert.equal(saved.steg[0].hogst, 0, 'with a photo the portrait costs nothing');
  assert.ok(saved.kostnad.hogst > 1000 && saved.kostnad.hogst < 3000, String(saved.kostnad.hogst));
  assert.deepEqual(saved.saknas, ['Runway-nyckeln (RUNWAY_API_KEY) i jobbtjänsten', 'Importen till Admin: STUDIO_WORKER_ADMIN_TOKEN och CROUPIER_PUBLIC_ORIGIN i jobbtjänsten (nyckeln också i Admin)']);
  assert.equal(saved.foto, true);
  assert.ok(calls.artifacts.has('plan.md'));
  assert.match(value.summary, /^Plan för Anna: högst \d+ credits, förväntat \d+\. Saknas för en riktig körning: Runway-nyckeln/);
  const library = JSON.parse(await readFile(join(state, 'anna', 'snabblage', 'plan.json'), 'utf8'));
  assert.equal(library.indata.foto, join(state, 'anna', 'snabb', 'foto.jpg'));
  assert.match(library.indata.dealer, /kvinna 35 år, mörkt hår, vit skjorta och svart väst/, 'a description without a garment gets the dealer outfit');
  assert.deepEqual(calls.plan, [], 'planning pays nothing');

  // Without a photo the portrait is paid, and a changed photo in the folder is refused.
  const tampered = createSnabbKind({ roots: defaultRoots({ state }), checks, bank, jobBlob });
  await assert.rejects(run(tampered, plan({ foto: { jobb: K, sha256: 'b'.repeat(64), size: photo.length, typ: 'jpg' } }), { workDir: work }).result,
    error => error.code === 'snabb_foto_saknas');
});

test('a paid step over the approved cap is refused before anything runs, and the prov chain sends nothing', async () => {
  const state = await mkdtemp(join(tmpdir(), 'snabb-state-')), work = await mkdtemp(join(tmpdir(), 'snabb-work-'));
  const never = join(state, 'never-started.mjs');
  const checks = Object.fromEntries(['ffmpeg', 'ffprobe', 'python', 'dealerFactory', 'studioApp', 'repo', 'skript', 'runway'].map(name => [name, () => true]));
  const planKind = createSnabbKind({ roots: defaultRoots({ state }), checks, bank: { exists: async () => true } });
  await run(planKind, plan(), { workDir: work }).result;
  const library = JSON.parse(await readFile(join(state, 'anna', 'snabblage', 'plan.json'), 'utf8'));
  const hogst = ['portratt', 'dealer'].reduce((sum, id) => sum + library.steg.find(row => row.id === id).ovre, 0);
  const dealerJobs = library.steg.find(row => row.id === 'dealer').jobb;
  const price = id => dealerJobs.find(job => job.id === id).ovre;
  // Kedjans tidigare jobb och deras journaler: ett första dealerförsök som misslyckades efter referensbilden och två block.
  const earlier = [{ id: randomUUID(), status: 'succeeded', steg: 'plan' }, { id: randomUUID(), status: 'succeeded', steg: 'portratt' }, { id: randomUUID(), status: 'failed', steg: 'dealer' }];
  const journalOf = entries => ({ entries });
  const journals = new Map([[earlier[0].id, journalOf([])], [earlier[1].id, journalOf([])]]);
  const jobBlob = { async get(key) { const id = key.split('/')[2]; return journals.has(id) ? { stream: new Blob([JSON.stringify(journals.get(id))]).stream(), size: null } : null; } };
  const kindWith = () => createSnabbKind({ roots: defaultRoots({ state }), checks, script: never, jobBlob, chainJobs: async kedja => (assert.equal(kedja, K), earlier),
    bank: { hydrate: async () => { throw new Error('nothing is fetched over the cap'); } } });
  const step = { kedja: K, nr: 6, efter: randomUUID(), steg: 'dealer', namn: 'anna', etikett: 'Anna', prov: false, tak: hogst };
  // Rött före rättelsen: taket jämförde planen med sig själv och släppte igenom ett försök vars föregångare kostat mer än planerat.
  journals.set(earlier[2].id, journalOf([
    { type: 'PLAN', note: 'dealer-referensbild', credits: 8 },
    { type: 'BETALT', note: 'BETALT dealer-referensbild', credits: 6 },
    { type: 'BETALT', note: 'BETALT dealer-block_01', credits: price('dealer-block_01') + 600 },
    { type: 'BETALT', note: 'OKÄNT UTFALL (fabriken avbröt utan task-id; skickas inte om automatiskt) dealer-block_02', credits: null },
  ]));
  const over = run(kindWith(), step, { workDir: work, env: { RUNWAY_API_KEY: 'key_fixture' } });
  await assert.rejects(over.result, error => error.code === 'snabb_kostnadstak' && /redan betalt \d+/.test(error.detail));
  assert.deepEqual(over.calls.steps, [], 'refused before the requirements, the bank or the library');
  // Grönt: samma försök när det som kostat stämmer med planen får fortsätta; det som redan är betalt räknas inte två gånger.
  journals.set(earlier[2].id, journalOf([{ type: 'BETALT', note: 'BETALT dealer-referensbild', credits: 6 }, { type: 'BETALT', note: 'BETALT dealer-block_01', credits: price('dealer-block_01') }]));
  const within = run(kindWith(), step, { workDir: work, env: { RUNWAY_API_KEY: 'key_fixture' } });
  await assert.rejects(within.result, error => error.code !== 'snabb_kostnadstak', 'past the cap: the next thing is the requirements and the bank');
  assert.ok(within.calls.notes.some(text => text.startsWith(`Kostnadstak ${hogst} credits: betalt hittills ${6 + price('dealer-block_01')}, steget kan kosta högst ${hogst - price('dealer-referensbild') - price('dealer-block_01') - library.steg.find(row => row.id === 'portratt').ovre} till.`)), within.calls.notes.join(' | '));
  // Utan kedjans journaler startar inget betalt.
  await assert.rejects(run(createSnabbKind({ roots: defaultRoots({ state }), checks, script: never }), step, { workDir: work }).result, error => error.code === 'snabb_kostnadstak');
  assert.deepEqual(paidInJournals([{ entries: [{ type: 'BETALT', note: 'OKÄNT UTFALL x dealer-gest-a', credits: null }] }], job => (job === 'dealer-gest-a' ? 100 : 0)), { credits: 100, jobs: new Set(['dealer-gest-a']) });
  // Prov without a photo: the dealer step is a free stand-in, and the clip map writes an empty delivery.
  const prov = createSnabbKind({ roots: defaultRoots({ state }), checks, script: never, pauseMs: 1 });
  const stand = run(prov, { ...step, prov: true, tak: 0, namn: 'prov-anna' }, { workDir: work });
  assert.match((await stand.result).summary, /^Provläge: dealerns klipp för Anna hoppades över/);
  assert.deepEqual(stand.calls.steps, ['referens', 'block', 'vila']);
  const map = run(prov, { ...step, steg: 'klippkarta', prov: true, tak: 0, namn: 'prov-anna' }, { workDir: work });
  await map.result;
  assert.equal(JSON.parse(map.calls.artifacts.get('leverans.json').bytes.toString('utf8')).prov, true);
});

test('a step the library did not finish fails the job with a readable reason, and prov accepts a planned step', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-fake-'));
  const script = join(dir, 'step.mjs');
  await writeFile(script, `import { readFileSync } from 'node:fs';
const request = JSON.parse(readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify({ type: 'result', files: {}, steg: { status: request.send ? 'stoppad' : 'planerad', note: 'nyckelprov underkänt' }, key: process.env.RUNWAY_API_KEY ?? null }) + '\\n');
`);
  await mkdir(join(dir, 'anna', 'snabblage', '01-portratt'), { recursive: true });
  await writeFile(join(dir, 'anna', 'snabblage', '01-portratt', 'portratt.jpg'), 'jpg');
  await writeFile(join(dir, 'anna', 'snabblage', 'plan.json'), JSON.stringify({ steg: [{ id: 'portratt', ovre: 0, forvantat: 0, jobb: [] }, { id: 'dealer', ovre: 1867, forvantat: 1754, jobb: [{ id: 'dealer-referensbild', ovre: 8 }, { id: 'dealer-block_01', ovre: 1859 }] }] }));
  const checks = Object.fromEntries(['ffmpeg', 'ffprobe', 'python', 'dealerFactory', 'studioApp', 'repo', 'skript', 'runway'].map(name => [name, () => true]));
  const kind = createSnabbKind({ roots: defaultRoots({ state: dir }), checks, script, bank: { hydrate: async (name, target) => ({ dir: target, files: ['plan.json'], fetched: 0 }) }, prepare: async () => ({}),
    chainJobs: async () => [], jobBlob: { get: async () => null } });
  const step = { kedja: K, nr: 3, efter: randomUUID(), steg: 'dealer', namn: 'anna', etikett: 'Anna', prov: false, tak: 1867 };
  const real = run(kind, step, { workDir: dir, env: { RUNWAY_API_KEY: 'key_fixture' } });
  await assert.rejects(real.result, error => error.code === 'snabb_steg_ej_klart' && /Dealersteget stannade: nyckelprov underkänt/.test(error.detail));
  assert.ok(real.calls.notes.some(text => /Kostnadstak 1867 credits: betalt hittills 0, steget kan kosta högst 1867 till/.test(text)));
  assert.ok(real.calls.notes.some(text => /Filmbanken paow/.test(text)), 'the film bank is read in the requirements step');
  const prov = run(kind, { ...step, prov: true, tak: 0 }, { workDir: dir, env: { RUNWAY_API_KEY: 'key_fixture' } });
  assert.match((await prov.result).summary, /^Provläge: dealerns klipp för Anna är planerade \(planerad\), inget skickat\./);
});

test('the import step calls Admin with the server key until done, retries a dropped call and says clearly when the key is missing', async () => {
  const calls = [];
  const replies = [[503, { error: 'studio_native_unavailable' }], [200, { done: false, phase: 'clips' }], [200, { done: false, phase: 'timing' }], [200, { done: true, phase: 'klar', summary: 'Anna finns i Admin.', warnings: ['Lobbymedia härleds senare.'] }]];
  const fetchImpl = async (url, init) => { calls.push({ url, init }); const [status, body] = replies.shift(); return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }); };
  const kind = createSnabbKind({ roots: defaultRoots({ state: await mkdtemp(join(tmpdir(), 'snabb-import-')) }), checks: {}, fetchImpl, retryMs: 1 });
  const env = { STUDIO_WORKER_ADMIN_TOKEN: 'k'.repeat(40), CROUPIER_PUBLIC_ORIGIN: 'https://www.example.invalid' };
  const step = { kedja: K, nr: 5, efter: randomUUID(), steg: 'import', namn: 'anna', etikett: 'Anna', prov: false, tak: 1867 };
  const { calls: journal, result } = run(kind, step, { env });
  assert.equal((await result).summary, 'Anna finns i Admin.');
  assert.equal(calls.length, 4);
  assert.ok(calls.every(call => call.url === `https://www.example.invalid/studio/api/jobs/${K}/import` && call.init.method === 'POST'
    && call.init.headers.authorization === `Bearer ${'k'.repeat(40)}` && call.init.redirect === 'error'));
  assert.deepEqual(journal.steps, ['import']);
  assert.deepEqual(journal.notes, ['Till Admin: Klippen läggs in.', 'Till Admin: Speltiden mäts.', 'Till Admin: Klart.', 'Till Admin: Lobbymedia härleds senare.']);
  // Without the key nothing is called; Admin's refusal becomes the step's error.
  await assert.rejects(run(kind, step, { env: {} }).result, error => error.code === 'snabb_import_nyckel_saknas');
  replies.push([422, { error: 'studio_snabb_import_invalid', detail: 'klippkarta.json saknar talfack.', phase: 'leverans' }]);
  await assert.rejects(run(kind, step, { env }).result, error => error.code === 'snabb_import_misslyckades' && /saknar talfack\. \(leverans\)/.test(error.detail));
  replies.push([503, { error: 'studio_snabb_import_unconfigured', detail: 'STUDIO_WORKER_ADMIN_TOKEN saknas i Admin.' }]);
  await assert.rejects(run(kind, step, { env }).result, error => error.code === 'snabb_import_nyckel_saknas' && /saknas i Admin/.test(error.detail));
});

test('the worker reads the import key and origin only into the kinds environment, never into a library step', async () => {
  const { readWorkerConfig } = await import('../lib/config.mjs');
  const base = { STUDIO_WORKER_DATABASE_URL: 'postgresql://worker@ep-x.eu-central-1.aws.neon.tech/scoutgaming_main?sslmode=verify-full', CROUPIER_STUDIO_ENVIRONMENT_ID: 'production',
    CROUPIER_STUDIO_WORKSPACE_ID: 'croupier', BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_x', STUDIO_WORKER_TOKEN: 'w'.repeat(40) };
  assert.deepEqual(readWorkerConfig({ ...base, STUDIO_WORKER_ADMIN_TOKEN: 'a'.repeat(40), CROUPIER_PUBLIC_ORIGIN: 'https://www.example.invalid' }).kindEnv,
    { STUDIO_WORKER_ADMIN_TOKEN: 'a'.repeat(40), CROUPIER_PUBLIC_ORIGIN: 'https://www.example.invalid' });
  assert.throws(() => readWorkerConfig({ ...base, STUDIO_WORKER_ADMIN_TOKEN: 'short' }), error => error.code === 'studio_worker_admin_token_invalid');
  assert.throws(() => readWorkerConfig({ ...base, CROUPIER_PUBLIC_ORIGIN: 'http://www.example.invalid' }), error => error.code === 'studio_worker_public_origin_invalid');
});
