// Jobbtypen snabb (snabbjobbet, /studio/snabb): kontraktet för stegens payload, kedjans vy och fortsättning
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
import { SNABB_FRIVILLIGA, snabbStepState, stepReservation } from '../kinds/snabb-cap.mjs';

/** Dealer Factorys tillstånd på disken: referensbilden och blocken (done, failed eller stale mot en tidigare bild). */
async function factoryState(state, namn, { keyframe = null, blocks = {}, oldKeyframe = 'gammal-bild' } = {}) {
  const out = join(state, 'dealer-factory', 'dealer_outputs', namn), generated = join(out, 'generated');
  await mkdir(join(generated, 'blocks'), { recursive: true });
  const sha = text => createHash('sha256').update(text).digest('hex');
  if (keyframe) await writeFile(join(generated, 'dealer_keyframe.png'), keyframe);
  const rows = {};
  for (const [block, status] of Object.entries(blocks)) {
    const bytes = `block ${block}`;
    await writeFile(join(generated, 'blocks', `${block}.mp4`), bytes);
    rows[block] = status === 'failed' ? { status: 'FAILED', taskId: `task-${block}` }
      : { status: 'SUCCEEDED', taskId: `task-${block}`, keyframeSha256: sha(status === 'stale' ? oldKeyframe : keyframe), qa: { framesOk: true }, generatedSha256: sha(bytes) };
  }
  await writeFile(join(out, 'state.json'), JSON.stringify({ blocks: rows }));
}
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
  // A new chain is planned on the standard film bank (Standard 2, astrid2): that is the bank a real run checks for.
  const bank = { async exists(name) { return name === 'astrid2'; }, async hydrate() { throw new Error('the plan never hydrates a bank'); } };
  const kind = createSnabbKind({ roots: defaultRoots({ state }), checks: { ...checks, runway: () => false }, bank, jobBlob });
  const { calls, result } = run(kind, plan({ foto: { jobb: K, sha256: sha(photo), size: photo.length, typ: 'jpg' } }), { workDir: work });
  const value = await result;
  assert.deepEqual(calls.steps, ['foto', 'krav', 'plan', 'filer']);
  assert.equal(await readFile(join(state, 'anna', 'snabb', 'foto.jpg')).then(sha), sha(photo));
  const saved = JSON.parse(calls.artifacts.get('snabb-plan.json').bytes.toString('utf8'));
  assert.ok(readSnabbPlan(saved), JSON.stringify(saved).slice(0, 200));
  assert.deepEqual(saved.steg.map(row => row.steg), ['portratt', 'dealer']);
  assert.equal(saved.steg[0].hogst, 0, 'with a photo the portrait costs nothing');
  assert.ok(saved.kostnad.hogst > 1000 && saved.kostnad.hogst < 4000, String(saved.kostnad.hogst));
  // Bordets placering för kedjans bank prövas inte här (workern ser inte Admins manifest) utan levande av Admin vid Skapa dealern.
  assert.deepEqual(saved.saknas, ['Runway-nyckeln (RUNWAY_API_KEY) i jobbtjänsten', 'Importen till Admin: STUDIO_WORKER_ADMIN_TOKEN och CROUPIER_PUBLIC_ORIGIN i jobbtjänsten (nyckeln också i Admin)']);
  assert.equal(saved.filmbank, 'astrid2');
  assert.equal(saved.foto, true);
  assert.ok(calls.artifacts.has('plan.md'));
  assert.match(value.summary, /^Plan för Anna: högst \d+ credits, förväntat \d+\. Saknas för en riktig körning: Runway-nyckeln/);
  const library = JSON.parse(await readFile(join(state, 'anna', 'snabblage', 'plan.json'), 'utf8'));
  assert.equal(library.indata.foto, join(state, 'anna', 'snabb', 'foto.jpg'));
  assert.equal(library.indata.filmbank, 'astrid2', 'the chain saves its film bank in the library input');
  assert.deepEqual(library.steg.find(row => row.id === 'dealer').jobb.filter(job => /^dealer-block_/.test(job.id)).map(job => job.ovre), [140, 112, 112, 112, 112, 112, 112, 112, 86, 140],
    'the ten blocks are priced from Standard 2');  assert.match(library.indata.dealer, /kvinna 35 år, mörkt hår, vit skjorta och svart väst/, 'a description without a garment gets the dealer outfit');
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
    { type: 'BETALT', step: 'dealer', job: 'dealer-referensbild', note: 'dealer-referensbild BETALT', credits: 6 },
    { type: 'BETALT', step: 'dealer', job: 'dealer-block_01', note: 'dealer-block_01 BETALT', credits: price('dealer-block_01') + 1000 },
  ]));
  const over = run(kindWith(), step, { workDir: work, env: { RUNWAY_API_KEY: 'key_fixture' } });
  await assert.rejects(over.result, error => error.code === 'snabb_kostnadstak' && /redan betalt \d+/.test(error.detail));
  assert.deepEqual(over.calls.steps, [], 'refused before the requirements, the bank or the library');
  // Grönt: samma försök när det som kostat stämmer med planen får fortsätta; det som redan är betalt och klart räknas inte
  // två gånger. Referensbilden och block_01 finns klara på disken (Dealer Factorys state.json med samma referensbild).
  await factoryState(state, 'anna', { keyframe: 'referensbild-1', blocks: { block_01: 'done' } });
  journals.set(earlier[2].id, journalOf([{ type: 'BETALT', step: 'dealer', job: 'dealer-referensbild', note: 'dealer-referensbild BETALT', credits: 6 },
    { type: 'BETALT', step: 'dealer', job: 'dealer-block_01', note: 'dealer-block_01 BETALT', credits: price('dealer-block_01') }]));
  // Blocken är beställda: ingen ny referensbild beställs längre, så spärrens omförsök (dealer-referensbild-2 …) reserveras inte.
  const referensbilder = library.steg.find(row => row.id === 'dealer').jobb.filter(row => /^dealer-referensbild(-\d+)?$/.test(row.id)).reduce((sum, row) => sum + row.ovre, 0);
  assert.equal(referensbilder, 48, 'sex referensbilder à 8 credits');
  const within = run(kindWith(), step, { workDir: work, env: { RUNWAY_API_KEY: 'key_fixture' } });
  await assert.rejects(within.result, error => error.code !== 'snabb_kostnadstak', 'past the cap: the next thing is the requirements and the bank');
  // Till och från bord (frivilliga: helfigur-ankaret 2 × 8 och åtta wan3-delar à 100) räknas för sig och ryms här.
  const tillbord = dealerJobs.filter(row => SNABB_FRIVILLIGA.test(row.id)).reduce((sum, row) => sum + row.ovre, 0);
  assert.equal(tillbord, 416);
  assert.ok(within.calls.notes.some(text => text === `Kostnadstak ${hogst} credits: betalt hittills ${6 + price('dealer-block_01')}, steget kan kosta högst ${hogst - referensbilder - price('dealer-block_01') - library.steg.find(row => row.id === 'portratt').ovre - tillbord} till. Till och från bord (frivilliga) kan kosta högst ${tillbord} till och ryms.`), within.calls.notes.join(' | '));
  // Utan kedjans journaler startar inget betalt.
  await assert.rejects(run(createSnabbKind({ roots: defaultRoots({ state }), checks, script: never }), step, { workDir: work }).result, error => error.code === 'snabb_kostnadstak');
  // Rött före rättelsen: jobbet lästes som sista ordet i anteckningen, som kortas till 300 tecken med utfallet först;
  // ett osäkert belopp räknades då som 0. Nu bär raden jobbet i ett eget fält, och ett okänt belopp räknas aldrig som 0:
  // med jobbets högsta pris enligt planen, och med hela stegets pris när jobbet inte går att identifiera.
  const prices = { jobPrice: job => ({ 'dealer-block_02': 229, 'portratt-a': 8, 'portratt-b': 8 })[job] ?? null, stepPrice: steg => (steg === 'portratt' ? 16 : 1867) };
  const long = { type: 'BETALT', step: 'dealer', job: 'dealer-block_02', credits: null, note: `OKÄNT UTFALL ${'(fabriken avbröt) '.repeat(30)}`.slice(0, 300) };
  assert.deepEqual(paidInJournals([{ entries: [long] }], prices), { credits: 229, jobs: new Set(['dealer-block_02']) });
  assert.equal(paidInJournals([{ entries: [{ type: 'BETALT', step: 'dealer', job: 'okant-jobb', credits: null }] }], prices).credits, 1867, 'a job the plan does not know is priced as its whole step');
  assert.equal(paidInJournals([{ entries: [{ type: 'BETALT', step: 'okänt', credits: -5 }] }], prices).credits, 1867, 'an unreadable amount is never 0');
  assert.equal(paidInJournals([{ entries: [{ type: 'BETALT', step: 'dealer', job: 'dealer-block_01', credits: 252, note: 'x' }] }], prices).credits, 252);
  // Ett porträtt utan foto där kandidat b avvisades (4xx, 0) och a saknar belopp i Runways svar: a räknas med sitt pris,
  // b med 0, så dealersteget ryms fortfarande under taket (planens porträtt 16 + dealer).
  assert.equal(paidInJournals([{ entries: [{ type: 'BETALT', step: 'portratt', job: 'portratt-a', credits: null }, { type: 'BETALT', step: 'portratt', job: 'portratt-b', credits: 0 }] }], prices).credits, 8);
  assert.throws(() => paidInJournals([], {}), TypeError);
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
process.stdout.write(JSON.stringify({ type: 'result', files: {}, steg: { status: request.send ? 'stoppad' : 'planerad', note: 'nyckelprov underkänt [' + request.roots.bank + ']' }, key: process.env.RUNWAY_API_KEY ?? null }) + '\\n');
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
  // A chain planned before Standard 2 (no filmbank in its input) stays on PAOW: an ongoing job never changes bank.
  assert.ok(real.calls.notes.some(text => /Filmbanken paow/.test(text)), 'the film bank is read in the requirements step');
  const prov = run(kind, { ...step, prov: true, tak: 0 }, { workDir: dir, env: { RUNWAY_API_KEY: 'key_fixture' } });
  assert.match((await prov.result).summary, /^Provläge: dealerns klipp för Anna är planerade \(planerad\), inget skickat\./);
  // A chain planned on Standard 2 keeps it: the dealer step fetches astrid2 into its own folder and the library reads that.
  await writeFile(join(dir, 'anna', 'snabblage', 'indata.json'), JSON.stringify({ namn: 'anna', filmbank: 'astrid2' }));
  const hydrated = [];
  const astrid = createSnabbKind({ roots: defaultRoots({ state: dir }), checks, script, prepare: async () => ({}), chainJobs: async () => [], jobBlob: { get: async () => null },
    bank: { hydrate: async (name, target) => { hydrated.push([name, target]); return { dir: target, files: ['plan.json'], fetched: 0 }; } } });
  const second = run(astrid, step, { workDir: dir, env: { RUNWAY_API_KEY: 'key_fixture' } });
  await assert.rejects(second.result, error => error.code === 'snabb_steg_ej_klart' && error.detail.includes(`[${join(dir, 'bank', 'astrid2')}]`));
  assert.deepEqual(hydrated, [['astrid2', join(dir, 'bank', 'astrid2')]]);
  assert.ok(second.calls.notes.some(text => /Filmbanken astrid2/.test(text)));
  await writeFile(join(dir, 'anna', 'snabblage', 'indata.json'), JSON.stringify({ namn: 'anna', filmbank: 'okand' }));
  await assert.rejects(run(astrid, step, { workDir: dir, env: { RUNWAY_API_KEY: 'key_fixture' } }).result, error => error.code === 'snabblage_filmbank_okand');
});

test('till bord and från bord are optional under the cap: a dealer whose reruns ate the margin finishes with the pair skipped, and the pair runs when there is room', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-tillbord-tak-'));
  const script = join(dir, 'step.mjs');
  // Bibliotekets dealersteg som stand-in: det svarar klar, och hoppar över paret när adaptern säger hoppa: tillbord.
  await writeFile(script, `import { readFileSync } from 'node:fs';
const request = JSON.parse(readFileSync(0, 'utf8'));
const skip = (request.hoppa ?? []).includes('tillbord');
process.stdout.write(JSON.stringify({ type: 'result', files: {}, hoppa: request.hoppa, steg: { status: 'klar', utan: [], tillbord: skip ? { status: 'overhoppad', klara: [] } : { status: 'klar', klara: ['enter', 'exit'] } } }) + '\\n');
`);
  await mkdir(join(dir, 'anna', 'snabblage', '01-portratt'), { recursive: true });
  await writeFile(join(dir, 'anna', 'snabblage', '01-portratt', 'portratt.jpg'), 'jpg');
  // Dealersteget: referensbild, block, grundloopen (två wan3 à 100) och till och från bord (fyra wan3 à 100 i en plan från före
  // helfigur-ankaret), 2 270 i allt. Steget skickar i dag tillBordJobb för kandidaterna a och b: ankaret 2 × 8 och en wan3-del
  // per riktning och kandidat, 416, och det är det taket reserverar (snabb-cap.mjs aktuellaFrivilliga).
  const dealerJobs = [{ id: 'dealer-referensbild', ovre: 8 }, { id: 'dealer-block_01', ovre: 1662 }, { id: 'dealer-andning-a', ovre: 100 }, { id: 'dealer-andning-b', ovre: 100 },
    ...['dealer-tillbord-a', 'dealer-tillbord-b', 'dealer-franbord-a', 'dealer-franbord-b'].map(id => ({ id, ovre: 100 }))];
  await writeFile(join(dir, 'anna', 'snabblage', 'plan.json'), JSON.stringify({ steg: [{ id: 'portratt', ovre: 0, forvantat: 0, jobb: [] }, { id: 'dealer', ovre: 2270, forvantat: 2270, jobb: dealerJobs }] }));
  const checks = Object.fromEntries(['ffmpeg', 'ffprobe', 'python', 'dealerFactory', 'studioApp', 'repo', 'skript', 'runway'].map(name => [name, () => true]));
  const kindFor = earlier => {
    const journals = new Map(earlier.map(row => [row.id, { entries: row.entries }]));
    return createSnabbKind({ roots: defaultRoots({ state: dir }), checks, script, bank: { hydrate: async (name, target) => ({ dir: target, files: ['plan.json'], fetched: 0 }) }, prepare: async () => ({}),
      chainJobs: async () => earlier.map(({ id }) => ({ id })),
      jobBlob: { async get(key) { const id = key.split('/')[2]; return journals.has(id) ? { stream: new Blob([JSON.stringify(journals.get(id))]).stream(), size: null } : null; } } });
  };
  const step = { kedja: K, nr: 4, efter: randomUUID(), steg: 'dealer', namn: 'anna', etikett: 'Anna', prov: false, tak: 2500 };
  const env = { RUNWAY_API_KEY: 'key_fixture' };

  // Utrymme finns: betalt 0 + resten 1 870 + paret 416 = 2 286 ≤ 2 500, så paret körs.
  const room = run(kindFor([]), step, { workDir: dir, env });
  const roomResult = await room.result;
  assert.equal(roomResult.summary, 'Dealerns klipp för Anna är klara.');
  assert.ok(room.calls.notes.includes('Kostnadstak 2500 credits: betalt hittills 0, steget kan kosta högst 1870 till. Till och från bord (frivilliga) kan kosta högst 416 till och ryms.'), room.calls.notes.join(' | '));
  assert.ok(!room.calls.notes.some(text => /hoppades över/.test(text)));

  // Rött före rättelsen: två tidigare försök som vardera körde om grundloopen (2 × 200) åt marginalen. Dealersteget
  // reserverade paret som vanliga jobb, 400 + 1 870 + 400 = 2 670 > 2 500, och hela steget (och kedjan) stoppades med
  // snabb_kostnadstak. Nu ryms steget utan paret (400 + 1 870 = 2 270), paret hoppas över och dealern blir klar.
  const rerun = id => ({ id, entries: [{ type: 'BETALT', step: 'dealer', job: 'dealer-andning-a', credits: 100 }, { type: 'BETALT', step: 'dealer', job: 'dealer-andning-b', credits: 100 }] });
  const eaten = run(kindFor([rerun(randomUUID()), rerun(randomUUID())]), step, { workDir: dir, env });
  const eatenResult = await eaten.result;
  assert.equal(eatenResult.summary, 'Dealerns klipp för Anna är klara. Till och från bord hoppades över (kostnadstaket).');
  assert.ok(eaten.calls.notes.includes('Kostnadstak 2500 credits: betalt hittills 400, steget kan kosta högst 1870 till. Till och från bord (frivilliga, högst 416) ryms inte under taket och hoppas över; dealern blir klar utan dem.'), eaten.calls.notes.join(' | '));
  assert.ok(eaten.calls.notes.some(text => /^Till och från bord hoppades över: kostnadstaket rymmer dem inte/.test(text)), eaten.calls.notes.join(' | '));

  // Resten av steget över taket stoppar fortfarande innan något körs.
  const over = run(kindFor([rerun(randomUUID()), rerun(randomUUID()), rerun(randomUUID()), rerun(randomUUID())]), step, { workDir: dir, env });
  await assert.rejects(over.result, error => error.code === 'snabb_kostnadstak' && /redan betalt 800 credits och steget kan kosta högst 1870 till/.test(error.detail));
});

test('the cap reserves the optional pair apart from the rest of the dealer step', async () => {
  const state = await mkdtemp(join(tmpdir(), 'snabb-cap-frivilliga-'));
  const plan = { steg: [{ id: 'dealer', jobb: [{ id: 'dealer-andning-a', ovre: 100 }, { id: 'dealer-tillbord-a', ovre: 100 }, { id: 'dealer-franbord-a', ovre: 100 }] }] };
  const stateOf = snabbStepState({ roots: defaultRoots({ state }), namn: 'anna' });
  assert.equal(stepReservation({ plan, steg: 'dealer', counted: new Set(), state: stateOf }), 100, 'the required part leaves the optional pair out');
  // En plan från före helfigur-ankaret: steget skickar ankaret (8) och en wan3-del per riktning (2 × 100), inte planens rader.
  assert.equal(stepReservation({ plan, steg: 'dealer', counted: new Set(), state: stateOf, frivilliga: true }), 208, 'the optional pair on its own, as the step sends it');
  assert.ok(SNABB_FRIVILLIGA.test('dealer-franbord-b') && !SNABB_FRIVILLIGA.test('omgor1-tillbord-a') && !SNABB_FRIVILLIGA.test('dealer-andning-a'));
  assert.ok(['dealer-helfigur-a', 'dealer-tillbord-a-1', 'dealer-franbord-b-2'].every(id => SNABB_FRIVILLIGA.test(id)) && !SNABB_FRIVILLIGA.test('omgor1-helfigur-a'));
});

test('a plan from before the synthetic fade: its wan3 jobs for the parts that are now synthetic are never reserved, and the step never runs or waits on them', async () => {
  const { tillBordJobb, tillBordKandidater } = await import('../pipelines/snabblage/lib/tillbord.mjs');
  const state = await mkdtemp(join(tmpdir(), 'snabb-cap-gammal-plan-'));
  // Planen som den gjordes 2026-11-07–08 (före PR #1219): ankaret 2 × 8 och fyra wan3-delar per kandidat à 100.
  const gamla = ['a', 'b'].flatMap(c => ['tillbord-1', 'tillbord-2', 'franbord-1', 'franbord-2'].map(d => `dealer-${d.replace('-', `-${c}-`)}`));
  const plan = { steg: [{ id: 'dealer', jobb: [{ id: 'dealer-andning-a', ovre: 100 }, { id: 'dealer-helfigur-a', ovre: 8 }, { id: 'dealer-helfigur-b', ovre: 8 }, ...gamla.map(id => ({ id, ovre: 100 }))] }] };
  const syntetiska = ['dealer-tillbord-a-2', 'dealer-tillbord-b-2', 'dealer-franbord-a-1', 'dealer-franbord-b-1'];
  assert.deepEqual(gamla.filter(id => syntetiska.includes(id)).sort(), [...syntetiska].sort());
  // Ett tidigare försök (före ändringen) planerade alla åtta delarna; de syntetiska står kvar som planerade och väntande.
  const status = async (id, st) => { const dir = join(state, 'anna', 'snabblage', 'jobb', id); await mkdir(dir, { recursive: true }); await writeFile(join(dir, 'status.json'), JSON.stringify({ status: st })); };
  for (const [i, id] of syntetiska.entries()) await status(id, i % 2 ? 'väntar-på-indata' : 'planned');
  const stateOf = snabbStepState({ roots: defaultRoots({ state }), namn: 'anna' });
  // Rött före rättelsen: 16 + 8 × 100 = 816, varav 400 för jobb som steget aldrig skickar.
  assert.equal(stepReservation({ plan, steg: 'dealer', counted: new Set(), state: stateOf, frivilliga: true }), 416, 'the anchor and one wan3 part per direction and candidate');
  assert.equal(stepReservation({ plan, steg: 'dealer', counted: new Set(), state: stateOf }), 100, 'the old parts are not a required cost either');
  // Steget läser samma kandidater som en ny plan och kör (kor) bara tillBordJobb, där de syntetiska delarna inte finns.
  const kandidater = tillBordKandidater(plan.steg[0].jobb);
  assert.deepEqual(kandidater, { bokst: ['a', 'b'], hbokst: ['a', 'b'] });
  const ids = tillBordJobb(kandidater.bokst, 'dealer', kandidater.hbokst).map(j => j.id);
  assert.deepEqual(ids, ['dealer-helfigur-a', 'dealer-helfigur-b', 'dealer-tillbord-a-1', 'dealer-tillbord-b-1', 'dealer-franbord-a-2', 'dealer-franbord-b-2']);
  assert.ok(syntetiska.every(id => !ids.includes(id)));
  // Det som redan är betalt och klart i den nya listan reserveras inte igen.
  for (const id of ['dealer-helfigur-a', 'dealer-helfigur-b', 'dealer-tillbord-a-1']) await status(id, 'done');
  assert.equal(stepReservation({ plan, steg: 'dealer', counted: new Set(['dealer-helfigur-a', 'dealer-helfigur-b', 'dealer-tillbord-a-1']), state: stateOf, frivilliga: true }), 300);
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
  assert.ok(calls.every(call => call.url === `https://www.example.invalid/admin-app/api/jobs/${K}/import` && call.init.method === 'POST'
    && call.init.headers.authorization === `Bearer ${'k'.repeat(40)}` && call.init.redirect === 'error'));
  assert.deepEqual(journal.steps, ['import']);
  assert.deepEqual(journal.notes, ['Till Admin: Klippen läggs in.', 'Till Admin: Speltiden mäts.', 'Till Admin: Klart.', 'Till Admin: Lobbymedia härleds senare.']);
  // Provkörningen hoppar över importen utan nyckel och utan anrop, och kedjan blir klar (rött före: steget föll på nyckeln).
  const before = calls.length;
  const prov = run(kind, { ...step, prov: true, tak: 0, namn: 'prov-anna' }, { env: {} });
  assert.match((await prov.result).summary, /^Provläge: Anna läggs inte in i Admin; importen hoppades över\.$/);
  assert.equal(calls.length, before, 'nothing is called in prov');
  // Without the key nothing is called; Admin's refusal becomes the step's error.
  await assert.rejects(run(kind, step, { env: {} }).result, error => error.code === 'snabb_import_nyckel_saknas');
  replies.push([422, { error: 'studio_snabb_import_invalid', detail: 'klippkarta.json saknar talfack.', phase: 'leverans' }]);
  await assert.rejects(run(kind, step, { env }).result, error => error.code === 'snabb_import_misslyckades' && /saknar talfack\. \(leverans\)/.test(error.detail));
  replies.push([503, { error: 'studio_snabb_import_unconfigured', detail: 'STUDIO_WORKER_ADMIN_TOKEN saknas i Admin.' }]);
  await assert.rejects(run(kind, step, { env }).result, error => error.code === 'snabb_import_nyckel_saknas' && /saknas i Admin/.test(error.detail));
  // Admins egen 404 (okänt jobb) är ett fel, ingen anledning att byta adress.
  calls.length = 0;
  replies.push([404, { error: 'studio_job_not_found' }]);
  await assert.rejects(run(kind, step, { env }).result, error => error.code === 'snabb_import_misslyckades' && /studio_job_not_found/.test(error.detail));
  assert.equal(calls.length, 1);
  // Också en 404 med JSON utan studio_-kod är Admins (importvägen svarar alltid JSON): ett fel, ingen ny adress.
  calls.length = 0;
  replies.push([404, { error: 'not found' }]);
  await assert.rejects(run(kind, step, { env }).result, error => error.code === 'snabb_import_misslyckades');
  assert.deepEqual(calls.map(call => new URL(call.url).pathname), [`/admin-app/api/jobs/${K}/import`]);
});

test('a worker deployed before Vercel has /admin-app falls back to the old address /studio/api on the first non-JSON 404 only, without a redirect', async () => {
  const calls = [];
  // Webbens catch-all svarar 404 med HTML (inget Admin-fel); den gamla adressen svarar som Admin.
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('/admin-app/api/')) return new Response('<!doctype html><title>404</title>', { status: 404, headers: { 'content-type': 'text/html' } });
    return new Response(JSON.stringify({ done: true, phase: 'klar', summary: 'Anna finns i Admin.' }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const kind = createSnabbKind({ roots: defaultRoots({ state: await mkdtemp(join(tmpdir(), 'snabb-import-legacy-')) }), checks: {}, fetchImpl, retryMs: 1 });
  const env = { STUDIO_WORKER_ADMIN_TOKEN: 'k'.repeat(40), CROUPIER_PUBLIC_ORIGIN: 'https://www.example.invalid' };
  const step = { kedja: K, nr: 5, efter: randomUUID(), steg: 'import', namn: 'anna', etikett: 'Anna', prov: false, tak: 1867 };
  const { calls: journal, result } = run(kind, step, { env });
  assert.equal((await result).summary, 'Anna finns i Admin.');
  assert.deepEqual(calls.map(call => call.url), [`https://www.example.invalid/admin-app/api/jobs/${K}/import`, `https://www.example.invalid/studio/api/jobs/${K}/import`]);
  assert.ok(calls.every(call => call.init.redirect === 'error' && call.init.method === 'POST'));
  assert.ok(journal.notes.includes('Till Admin: /admin-app svarar inte ännu (Vercel), importen går via den gamla adressen /studio/api.'), journal.notes.join(' | '));
  // Svarar också den gamla adressen 404 utan Admins fel blir det ett fel, inte en loop.
  calls.length = 0;
  const lost = createSnabbKind({ roots: defaultRoots({ state: await mkdtemp(join(tmpdir(), 'snabb-import-lost-')) }), checks: {},
    fetchImpl: async (url, init) => { calls.push({ url, init }); return new Response('nope', { status: 404 }); }, retryMs: 1 });
  await assert.rejects(run(lost, step, { env }).result, error => error.code === 'snabb_import_misslyckades' && /404/.test(error.detail));
  assert.equal(calls.length, 2);
  // En 404 utan JSON efter stegets första svar byter inte adress: importen har redan svarat, felet är verkligt.
  calls.length = 0;
  const answers = [[200, JSON.stringify({ done: false, phase: 'clips' })], [404, '<!doctype html>']];
  const later = createSnabbKind({ roots: defaultRoots({ state: await mkdtemp(join(tmpdir(), 'snabb-import-later-')) }), checks: {},
    fetchImpl: async (url, init) => { calls.push({ url, init }); const [status, text] = answers.shift(); return new Response(text, { status }); }, retryMs: 1 });
  await assert.rejects(run(later, step, { env }).result, error => error.code === 'snabb_import_misslyckades' && /404/.test(error.detail));
  assert.deepEqual(calls.map(call => new URL(call.url).pathname), [`/admin-app/api/jobs/${K}/import`, `/admin-app/api/jobs/${K}/import`]);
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

test('the plan tries what the import requires before anything paid, from the import\'s own list', async () => {
  const { snabbImportPreflight } = await import('../../../apps/admin/lib/dealers/snabb-import-plan.mjs');
  const library = { indata: { gest: true, beteenden: ['blinkar', 'kliar-huvud'], vilaCykler: 3 }, steg: [{ id: 'portratt' }, { id: 'dealer' }] };
  assert.deepEqual(snabbImportPreflight({ dealer: { id: 'anna', label: 'Anna' }, libraryPlan: library }), []);
  const problems = snabbImportPreflight({ dealer: { id: 'vera', label: 'Vera' }, libraryPlan: { indata: { gest: false, beteenden: Array(500).fill('x'), vilaCykler: 0 }, steg: [] } });
  assert.equal(problems.length, 5, problems.join(' | '));
  // The plan step puts them in saknas, so a real chain cannot start (Kontrollera igen); a good plan lacks nothing.
  const state = await mkdtemp(join(tmpdir(), 'snabb-state-')), work = await mkdtemp(join(tmpdir(), 'snabb-work-'));
  const checks = Object.fromEntries(['ffmpeg', 'ffprobe', 'python', 'dealerFactory', 'studioApp', 'repo', 'skript', 'runway'].map(name => [name, () => true]));
  const kind = createSnabbKind({ roots: defaultRoots({ state }), checks, bank: { exists: async () => true } });
  const env = { RUNWAY_API_KEY: 'k', STUDIO_WORKER_ADMIN_TOKEN: 'a'.repeat(40), CROUPIER_PUBLIC_ORIGIN: 'https://www.example.invalid' };
  // En kedja som redan har en plan på PAOW (indata utan filmbank) behåller banken vid Kontrollera igen och saknar inget;
  // en ny kedja på Standard 2 saknar bara bordets placering för banken.
  await mkdir(join(state, 'anna', 'snabblage'), { recursive: true });
  await writeFile(join(state, 'anna', 'snabblage', 'indata.json'), JSON.stringify({ namn: 'anna' }));
  const ok = run(kind, plan(), { workDir: work, env });
  await ok.result;
  assert.deepEqual(JSON.parse(ok.calls.artifacts.get('snabb-plan.json').bytes.toString('utf8')).saknas, []);
  assert.equal(JSON.parse(ok.calls.artifacts.get('snabb-plan.json').bytes.toString('utf8')).filmbank, 'paow', 'Kontrollera igen byter aldrig bank');
  assert.deepEqual(snabbImportPreflight({ dealer: { id: 'anna', label: 'Anna' }, libraryPlan: { ...library, steg: [{ id: 'portratt' }, { id: 'dealer', indata: { filmbankProfil: 'kevin-astrid2-99d6447b' } }] } }), [],
    'ingen statisk spegel av bordets placering: Admin prövar den levande');
  const retired = run(kind, { ...plan(), namn: 'vera', etikett: 'Vera' }, { workDir: work, env });
  await retired.result;
  assert.deepEqual(JSON.parse(retired.calls.artifacts.get('snabb-plan.json').bytes.toString('utf8')).saknas, ['Importen: dealer-id "vera" godtas inte för en ny dealer']);
});

test('the delivery holds exactly what the import reads and is tried with the import\'s own plan before it is uploaded', async () => {
  const { syntheticSnabbDelivery } = await import('../../../test/fixtures/snabb-delivery.mjs');
  const { leveransFiler } = await import('../pipelines/snabblage/lib/leverans.mjs');
  const DEALER = { id: 'snabbtest', label: 'Snabbtest' };
  const write = async (d, { drop = [] } = {}) => {
    const root = await mkdtemp(join(tmpdir(), 'snabb-leverans-')), dir = join(root, 'snabb');
    for (const [rel, bytes] of d.files) if (!drop.includes(rel)) { await mkdir(join(dir, ...rel.split('/').slice(0, -1)), { recursive: true }); await writeFile(join(dir, ...rel.split('/')), bytes); }
    for (const rel of d.v3) if (!drop.includes(`${rel}.v3.json`)) await writeFile(join(dir, ...`${rel}.v3.json`.split('/')), '{"schema":"scoutgaming-media-v3"}');
    await mkdir(join(dir, 'admin_export'), { recursive: true });
    await writeFile(join(dir, 'klippkarta.json'), JSON.stringify(d.klippkarta)); await writeFile(join(dir, 'vila.json'), JSON.stringify(d.vila));
    await writeFile(join(dir, 'admin_export', 'filmed_profile.json'), JSON.stringify(d.filmedProfile)); await writeFile(join(dir, 'dealer_manifest.json'), JSON.stringify(d.dealerManifest));
    return { namn: 'snabb', adminId: DEALER.id, roots: { nyDealer: root } };
  };
  const d = syntheticSnabbDelivery(DEALER);
  // Rött före rättelsen: en vila.json-rad utanför klippkartan (vila/<fil>) laddades inte upp, och importen nekade först efter de betalda stegen.
  const bytes = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.from('extra vilovariant')]);
  d.files.set('vila/snabb_vila_extra_01.mp4', bytes);
  d.vila.variants.push({ file: 'snabb_vila_extra_01.mp4', sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, frames: 24 });
  const delivery = leveransFiler(await write(d), d.klippkarta, { label: DEALER.label });
  const rels = delivery.klipp.map(row => row.rel);
  assert.ok(rels.includes('vila/snabb_vila_extra_01.mp4') && rels.includes('scen/snabb_scen_exit_full.mp4') && rels.includes('gest/snabb_gest_mun_01.mp4'), rels.join(', '));
  assert.ok(delivery.klipp.find(row => row.rel === 'vila/snabb_vila_andning_01.mp4').v3Artifact, 'the V3 manifest the klippkarta names goes with the clip');
  assert.deepEqual(delivery.json.map(row => row.artifact).sort(), ['dealer-manifest.json', 'filmed-profile.json', 'klippkarta.json', 'vila.json']);
  // What the import would refuse stops here, before the import step: a missing file, a missing V3 manifest, a missing talfack.
  await assert.rejects(async () => leveransFiler(await write(d, { drop: ['vila/snabb_vila_extra_01.mp4'] }), d.klippkarta, { label: DEALER.label }), /klippet vila\/snabb_vila_extra_01\.mp4 saknas/);
  await assert.rejects(async () => leveransFiler(await write(d, { drop: ['vila/snabb_vila_andning_01.mp4.v3.json'] }), d.klippkarta, { label: DEALER.label }), /V3-manifestet .* saknas/);
  const noSlot = { ...d.klippkarta, speechSlots: d.klippkarta.speechSlots.slice(1) };
  await assert.rejects(async () => leveransFiler(await write({ ...d, klippkarta: noSlot }), noSlot, { label: DEALER.label }), /importen skulle neka leveransen: .*talfacket/);

  // Lobbybilden: typen och filändelsen följer härledningen (files.still.contentType). Rött före rättelsen: typen var
  // hårdkodad som image/jpeg, så PNG-bytes ur härledningen efter #1111 sparades som lobby-still.jpg med typen image/jpeg.
  const fresh = syntheticSnabbDelivery(DEALER);
  const leverans = leveransFiler(await write(fresh), fresh.klippkarta, { label: DEALER.label });
  const dir = await mkdtemp(join(tmpdir(), 'snabb-lobby-')), script = join(dir, 'step.mjs');
  await writeFile(script, `process.stdout.write(${JSON.stringify(`${JSON.stringify({ type: 'result', files: {}, steg: { status: 'klar' }, leverans, klippkarta: {} })}\n`)});\n`);
  const checks = Object.fromEntries(['ffmpeg', 'ffprobe', 'python', 'dealerFactory', 'studioApp', 'repo', 'skript', 'runway'].map(name => [name, () => true]));
  const STILL = { 'image/jpeg': [0xff, 0xd8, 0xff, 0xe0], 'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] };
  for (const [contentType, artifact] of [['image/jpeg', 'lobby-still.jpg'], ['image/png', 'lobby-still.png']]) {
    const still = Buffer.concat([Buffer.from(STILL[contentType]), Buffer.from('syntetisk lobbybild')]);
    const kind = createSnabbKind({ roots: defaultRoots({ state: dir }), checks, script, passning: async () => null,
      lobbymedia: async () => ({ still: { bytes: still, contentType, width: 720, height: 720 }, loop: null, crop: null, measure: null, warnings: [] }) });
    const map = run(kind, { kedja: K, nr: 5, efter: randomUUID(), steg: 'klippkarta', namn: DEALER.id, etikett: DEALER.label, prov: false, tak: 2500 }, { workDir: dir });
    assert.match((await map.result).summary, /lobbymedia ur grundloopen/);
    const saved = map.calls.artifacts.get(artifact);
    assert.ok(saved, `${contentType}: ${[...map.calls.artifacts.keys()].join(', ')}`);
    assert.deepEqual([saved.contentType, saved.bytes.equals(still)], [contentType, true]);
    assert.equal(map.calls.artifacts.has(contentType === 'image/png' ? 'lobby-still.jpg' : 'lobby-still.png'), false);
    const record = JSON.parse(map.calls.artifacts.get('lobbymedia.json').bytes.toString('utf8'));
    assert.deepEqual([record.still.artifact, record.still.contentType, record.still.size], [artifact, contentType, still.length]);
  }
});

test('the cap holds over retries: a block that is sent again and every block made stale by a new reference image are reserved in full', async () => {
  const state = await mkdtemp(join(tmpdir(), 'snabb-cap-'));
  const roots = defaultRoots({ state });
  // En plan med dealerns jobb (snabblägets priser är inte det som provas här).
  const plan = { steg: [{ id: 'portratt', jobb: [{ id: 'portratt-a', ovre: 8 }, { id: 'portratt-b', ovre: 8 }] },
    { id: 'dealer', jobb: [{ id: 'dealer-referensbild', ovre: 8 }, { id: 'dealer-block_01', ovre: 277 }, { id: 'dealer-block_02', ovre: 229 }, { id: 'dealer-vila-andas', ovre: 137 }] }] };
  const tak = 16 + 8 + 277 + 229 + 137;
  const total = (journals, step = 'dealer') => {
    const paid = paidInJournals(journals, { jobPrice: job => plan.steg.flatMap(row => row.jobb).find(row => row.id === job)?.ovre ?? null, stepPrice: () => 651 });
    return paid.credits + stepReservation({ plan, steg: step, counted: paid.jobs, state: snabbStepState({ roots, namn: 'anna' }) });
  };
  const portrait = { entries: [{ type: 'BETALT', step: 'portratt', job: 'portratt-a', credits: 8 }, { type: 'BETALT', step: 'portratt', job: 'portratt-b', credits: 8 }] };
  // Före dealern: hela dealersteget reserveras, och det ryms precis under taket.
  assert.equal(total([portrait]), tak);
  // Första försöket: referensbilden kostade, block_01 misslyckades (okänt belopp, räknas med sitt pris), block_02 blev klart.
  await factoryState(state, 'anna', { keyframe: 'referensbild-1', blocks: { block_01: 'failed', block_02: 'done' } });
  const first = { entries: [{ type: 'BETALT', step: 'dealer', job: 'dealer-referensbild', credits: 8 }, { type: 'BETALT', step: 'dealer', job: 'dealer-block_01', credits: null },
    { type: 'BETALT', step: 'dealer', job: 'dealer-block_02', credits: 229 },
    // EJ SKICKAT kostar 0: jobbet räknas inte som betalt och reserveras eftersom det skickas nästa gång.
    { type: 'BETALT', step: 'dealer', job: 'dealer-vila-andas', credits: 0 }] };
  // Rött före rättelsen: block_01 hade en BETALT-rad och reserverades inte, fast fabriken skickar det igen, och vilan
  // (0 credits) föll ur reservationen. Summan var då 16 + 8 + 277 + 229 = tak − 137, och Försök igen släpptes igenom
  // med upp till ett block per försök över taket. Nu reserveras block_01 igen och vilan: summan blir tak + 277.
  assert.equal(total([portrait, first]), tak + 277);
  // Upprepade Försök igen når aldrig över taket: varje försök nekas innan något skickas, så inget nytt kostar.
  for (let retry = 0; retry < 3; retry += 1) assert.ok(total([portrait, first]) > tak, `försök ${retry + 1} nekas`);
  // En ny referensbild mitt i kedjan gör block_02 inaktuellt: det räknas fullt igen (och nekas).
  await factoryState(state, 'anna', { keyframe: 'referensbild-2', oldKeyframe: 'referensbild-1', blocks: { block_01: 'failed', block_02: 'stale' } });
  assert.equal(total([portrait, first]), tak + 277 + 229);
  // Allt klart med samma bild och betalt: inget mer reserveras.
  await factoryState(state, 'anna', { keyframe: 'referensbild-1', blocks: { block_01: 'done', block_02: 'done' } });
  await mkdir(join(state, 'anna', 'snabblage', 'jobb', 'dealer-vila-andas'), { recursive: true });
  await writeFile(join(state, 'anna', 'snabblage', 'jobb', 'dealer-vila-andas', 'status.json'), JSON.stringify({ status: 'done' }));
  const done = { entries: [...first.entries.slice(0, 1), { type: 'BETALT', step: 'dealer', job: 'dealer-block_01', credits: 260 }, first.entries[2], { type: 'BETALT', step: 'dealer', job: 'dealer-vila-andas', credits: 112 }] };
  assert.equal(total([portrait, done]), 16 + 8 + 260 + 229 + 112);
});
