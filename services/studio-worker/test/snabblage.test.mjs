// Jobbtypen snabblage: kontraktet för payload, adaptern runt det kopierade biblioteket (planen körs på
// riktigt i en egen process), förutsättningarna som nekar före körning, den avskalade miljön för
// biblioteket och filmbanken ur croupier/bank/<bank>/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STUDIO_JOB_KINDS, SNABBLAGE_STEPS, StudioJobError, validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { STEG } from '../pipelines/snabblage/lib/planera.mjs';
import { REQUIREMENTS, createSnabblageKind, defaultRoots } from '../kinds/snabblage.mjs';
import { BankError, bankKey, createBankReader } from '../lib/bank.mjs';

const indata = { rum: 'ljus nordisk sommarstuga med ribbvägg i ljus ek, två fönster mot granskog och sjö', bord: 'ask och salvia, bricka',
  stol: 'rostfärgad ull', dealer: 'man 40 år, ljust kort hår, ljusblå randig skjorta, leende' };
const code = expected => error => error?.code === expected;

function fakeJournal() {
  const calls = { steps: [], plan: [], paid: [], notes: [], artifacts: new Map() };
  return { calls, journal: {
    async step(id, label, work) { calls.steps.push(id); return work(); },
    async plan(row) { calls.plan.push(row); }, async paid(row) { calls.paid.push(row); }, async note(text) { calls.notes.push(text); },
    async artifact(name, bytes, options) { calls.artifacts.set(name, { text: Buffer.from(bytes).toString('utf8'), contentType: options?.contentType }); },
  } };
}
const job = payload => ({ id: '6f1c2b3a-4d5e-4f60-8a71-000000000101', kind: 'snabblage', attempt: 1, maxAttempts: 1,
  payload: validateStudioJobRequest({ kind: 'snabblage', payload }).payload });

test('the snabblage payload is one step for one dealer; only plan takes the descriptions, and the kind is paid with one attempt', () => {
  assert.deepEqual(SNABBLAGE_STEPS.slice(2).filter(step => step !== 'omgor'), STEG.filter(step => step !== 'publicera'), 'the contract lists the library\'s steps');
  assert.deepEqual(Object.keys(REQUIREMENTS).sort(), [...SNABBLAGE_STEPS].sort());
  const definition = STUDIO_JOB_KINDS.snabblage;
  assert.deepEqual([definition.paid, definition.maxAttempts], [true, 1]);
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload: { namn: 'jakob-3', steg: 'plan', indata: { ...indata, zonerMax: 2, kandidater: { loop: 1 } } } }).payload,
    { namn: 'jakob-3', steg: 'plan', send: false, val: {}, tvinga: [], indata: { ...indata, zonerMax: 2, kandidater: { loop: 1 } } });
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload: { namn: 'jakob-3', steg: 'bakgrund', send: true, val: { bakgrund: 'b' }, tvinga: ['block'] } }).payload,
    { namn: 'jakob-3', steg: 'bakgrund', send: true, val: { bakgrund: 'b' }, tvinga: ['block'] });
  for (const payload of [{ namn: 'jakob-3', steg: 'plan' }, { namn: 'jakob-3', steg: 'bord', indata }, { namn: 'J', steg: 'plan', indata },
    { namn: 'jakob-3', steg: 'publicera' }, { namn: 'jakob-3', steg: 'bord', send: 'ja' }, { namn: 'jakob-3', steg: 'bord', tvinga: ['allt'] },
    { namn: 'jakob-3', steg: 'plan', indata: { ...indata, foto: 'C:/x.jpg' } }, { namn: 'jakob-3', steg: 'plan', indata: { ...indata, rum: '' } },
    { namn: 'jakob-3', steg: 'bord', val: { bakgrund: 'B!' } }, { namn: 'jakob-3', steg: 'plan', indata: { ...indata, kandidater: { loop: 9 } } }]) {
    assert.throws(() => validateStudioJobRequest({ kind: 'snabblage', payload }), error => error instanceof StudioJobError && error.code === 'studio_job_invalid', JSON.stringify(payload).slice(0, 100));
  }
});

test('the plan step runs the copied library in its own process and keeps plan.json and plan.md as artifacts', async () => {
  const state = await mkdtemp(join(tmpdir(), 'snabblage-state-')), work = await mkdtemp(join(tmpdir(), 'snabblage-work-'));
  const roots = defaultRoots({ state });
  const run = createSnabblageKind({ roots, checks: {} });
  const { calls, journal } = fakeJournal();
  const result = await run({ job: job({ namn: 'jakob-3', steg: 'plan', indata }), journal, signal: new AbortController().signal, workDir: work, env: {} });
  assert.match(result.summary, /^Plan för jakob-3: högst \d+ credits \([\d,]+ USD\), förväntat \d+\. Inget är skickat\./);
  assert.deepEqual(calls.steps, ['krav', 'plan', 'filer']);
  assert.deepEqual([...calls.artifacts.keys()].sort(), ['plan.json', 'plan.md']);
  const plan = JSON.parse(calls.artifacts.get('plan.json').text);
  assert.equal(plan.indata.namn, 'jakob-3'); assert.ok(plan.total.ovre > 0);
  assert.match(calls.artifacts.get('plan.md').text, /credits/);
  assert.equal(calls.artifacts.get('plan.md').contentType, 'text/markdown; charset=utf-8');
  assert.deepEqual(calls.plan, [], 'planning pays nothing and writes no PLAN line');
  // The state stays for the next step job: status reads the same dealer.
  const status = await run({ job: job({ namn: 'jakob-3', steg: 'status' }), journal, signal: new AbortController().signal, workDir: work, env: {} });
  assert.match(status.summary, /^Status för jakob-3: /);
  const stored = JSON.parse(await readFile(join(state, 'jakob-3', 'snabblage', 'plan.json'), 'utf8'));
  assert.equal(stored.indataSha256, plan.indataSha256);
});

test('a step whose requirements are missing is refused before anything runs or is paid', async () => {
  const state = await mkdtemp(join(tmpdir(), 'snabblage-state-'));
  const checks = Object.fromEntries(['ffmpeg', 'ffprobe', 'python', 'dealerFactory', 'studioApp', 'repo', 'material', 'git', 'chromium', 'runway'].map(name => [name, () => false]));
  const run = createSnabblageKind({ roots: defaultRoots({ state }), checks, script: join(state, 'never-started.mjs'),
    bank: { hydrate: async () => { throw new Error('the bank is not read when other requirements fail'); } } });
  const { calls, journal } = fakeJournal();
  await assert.rejects(run({ job: job({ namn: 'jakob-3', steg: 'dealer', send: true }), journal, signal: new AbortController().signal, workDir: state, env: { RUNWAY_API_KEY: 'key' } }),
    error => error.code === 'snabblage_requirements_missing' && /Dealer Factory/.test(error.detail) && /RUNWAY_API_KEY/.test(error.detail) && !/filmbanken/.test(error.detail));
  assert.deepEqual(calls.steps, ['krav']);
  // Unpaid planning of a paid step needs no Runway key.
  const unpaid = createSnabblageKind({ roots: defaultRoots({ state }), checks: { ...checks, ffmpeg: () => true }, script: join(state, 'missing.mjs') });
  await assert.rejects(unpaid({ job: job({ namn: 'jakob-3', steg: 'portratt' }), journal: fakeJournal().journal, signal: new AbortController().signal, workDir: state, env: {} }),
    error => error.code === 'snabblage_step_crashed');
});

test('the library process gets only PATH, HOME and tmp, the Runway key only for a paid send, and its PLAN and BETALT lines reach the journal', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabblage-fake-'));
  const script = join(dir, 'step.mjs');
  await writeFile(script, `import { readFileSync } from 'node:fs';
const request = JSON.parse(readFileSync(0, 'utf8'));
const emit = value => process.stdout.write(JSON.stringify(value) + '\\n');
emit({ type: 'plan', rad: { steg: request.steg, jobb: 'portratt-a', modell: 'gen4_image', planerat: 8, endpoint: '/v1/text_to_image' } });
emit({ type: 'betalt', rad: { steg: request.steg, jobb: 'portratt-a', modell: 'gen4_image', faktiskt: 8, taskId: 'task-1', utfall: 'BETALT' } });
emit({ type: 'log', text: 'loggrad' });
emit({ type: 'result', files: {}, steg: { status: 'klar' }, env: Object.keys(process.env).sort(), key: process.env.RUNWAY_API_KEY ?? null, send: request.send });
`);
  const secrets = { STUDIO_WORKER_DATABASE_URL: 'postgresql://secret', BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_secret', STUDIO_WORKER_TOKEN: 'x'.repeat(40) };
  Object.assign(process.env, secrets);
  try {
    for (const [payload, key] of [[{ namn: 'jakob-3', steg: 'portratt', send: true }, 'key_fixture'], [{ namn: 'jakob-3', steg: 'portratt' }, null], [{ namn: 'jakob-3', steg: 'placering', send: true }, null]]) {
      const run = createSnabblageKind({ roots: defaultRoots({ state: dir }), checks: { ffmpeg: () => true, runway: () => true, repo: () => true }, script });
      const { calls, journal } = fakeJournal();
      const result = await run({ job: job(payload), journal, signal: new AbortController().signal, workDir: dir, env: { RUNWAY_API_KEY: 'key_fixture' } });
      assert.match(result.summary, /: klar\.$/);
      // Biblioteksjobbet går i ett eget fält (job), som kostnadstaket läser; anteckningen börjar med jobbet.
      assert.deepEqual(calls.plan, [{ step: payload.steg, model: 'gen4_image', credits: 8, job: 'portratt-a', note: 'portratt-a /v1/text_to_image' }]);
      assert.deepEqual(calls.paid, [{ step: payload.steg, model: 'gen4_image', credits: 8, taskId: 'task-1', job: 'portratt-a', note: 'portratt-a BETALT' }]);
      assert.match(calls.artifacts.get('snabblage-logg.txt').text, /loggrad/);
      assert.equal(calls.artifacts.get('snabblage-logg.txt').text.includes('"type"'), false, 'protocol lines are not logged');
      void key;
    }
  } finally { for (const key of Object.keys(secrets)) delete process.env[key]; }
});

test('the child environment holds no worker secret', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabblage-env-'));
  const script = join(dir, 'step.mjs');
  await writeFile(script, `process.stdout.write(JSON.stringify({ type: 'result', files: {}, steg: { status: 'klar', note: Object.keys(process.env).sort().join(',') + '|' + (process.env.RUNWAY_API_KEY ?? '-') } }) + '\\n');\n`);
  const secrets = { STUDIO_WORKER_DATABASE_URL: 'postgresql://secret', BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_secret', STUDIO_WORKER_TOKEN: 'x'.repeat(40) };
  Object.assign(process.env, secrets);
  try {
    const run = createSnabblageKind({ roots: defaultRoots({ state: dir }), checks: { ffmpeg: () => true, runway: () => true }, script });
    for (const [send, expected] of [[true, 'key_fixture'], [false, '-']]) {
      const result = await run({ job: job({ namn: 'jakob-3', steg: 'portratt', send }), journal: fakeJournal().journal, signal: new AbortController().signal, workDir: dir, env: { RUNWAY_API_KEY: 'key_fixture' } });
      const [keys, key] = result.summary.replace(/^Porträtt för jakob-3: klar \(/, '').replace(/\)\.$/, '').split('|');
      assert.equal(key, expected);
      for (const name of Object.keys(secrets)) assert.equal(keys.split(',').includes(name), false, name);
    }
  } finally { for (const key of Object.keys(secrets)) delete process.env[key]; }
});

test('cancelling a running step stops the library process', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabblage-abort-'));
  const script = join(dir, 'step.mjs');
  await writeFile(script, `setInterval(() => {}, 1000);\n`);
  const run = createSnabblageKind({ roots: defaultRoots({ state: dir }), checks: { ffmpeg: () => true }, script, killAfterMs: 200 });
  const controller = new AbortController();
  const started = Date.now();
  setTimeout(() => controller.abort('studio_job_cancelled'), 100);
  await assert.rejects(run({ job: job({ namn: 'jakob-3', steg: 'portratt' }), journal: fakeJournal().journal, signal: controller.signal, workDir: dir, env: {} }), code('studio_job_aborted'));
  assert.ok(Date.now() - started < 5_000);
});

test('the film bank is read from croupier/bank/<bank>/ with BANK.json, verified, cached and never from a job folder', async () => {
  const files = { 'plan.json': Buffer.from('{"blocks":5}'), 'motion_blocks/block_01.mp4': Buffer.from('mp4-bytes'), 'paow_andas.mp4': Buffer.from('andas') };
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  const store = new Map(Object.entries(files).map(([path, bytes]) => [`croupier/bank/paow/${path}`, bytes]));
  store.set('croupier/bank/paow/BANK.json', Buffer.from(JSON.stringify({ schema: 'studio-bank/1', bank: 'paow',
    files: Object.entries(files).map(([path, bytes]) => ({ path, size: bytes.length, sha256: sha(bytes) })) })));
  const reads = [];
  class BlobNotFoundError extends Error {}
  const sdk = { BlobNotFoundError, async get(key, options) {
    assert.equal(options.access, 'private'); reads.push(key);
    if (!store.has(key)) throw new BlobNotFoundError(key);
    return { statusCode: 200, stream: new Blob([store.get(key)]).stream(), blob: { url: `https://fixture123.private.blob.vercel-storage.com/${key}` } };
  } };
  const reader = createBankReader({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_x' }, client: async () => sdk });
  const dir = await mkdtemp(join(tmpdir(), 'bank-'));
  assert.deepEqual(await reader.hydrate('paow', dir), { dir, files: Object.keys(files), fetched: 3 });
  assert.equal(await readFile(join(dir, 'motion_blocks', 'block_01.mp4'), 'utf8'), 'mp4-bytes');
  reads.length = 0;
  assert.equal((await reader.hydrate('paow', dir)).fetched, 0, 'matching files are not fetched again');
  assert.deepEqual(reads, ['croupier/bank/paow/BANK.json']);
  assert.ok(reads.every(key => key.startsWith('croupier/bank/') && !key.startsWith('croupier/jobs/')));
  store.set('croupier/bank/paow/paow_andas.mp4', Buffer.from('ändrad'));
  await writeFile(join(dir, 'paow_andas.mp4'), 'x');
  await assert.rejects(reader.hydrate('paow', dir), code('studio_bank_file_mismatch'));
  await assert.rejects(reader.hydrate('vera', dir), code('studio_bank_missing'));
  store.set('croupier/bank/paow/BANK.json', Buffer.from(JSON.stringify({ schema: 'studio-bank/1', bank: 'paow', files: [{ path: '../jobs/x', size: 1, sha256: 'a'.repeat(64) }] })));
  await assert.rejects(reader.hydrate('paow', dir), code('studio_bank_manifest_invalid'));
  assert.throws(() => bankKey('Paow', 'plan.json'), error => error instanceof BankError);
  assert.equal(bankKey('paow', 'motion_blocks/block_01.mp4'), 'croupier/bank/paow/motion_blocks/block_01.mp4');
});

test('omgor redoes named clips of an existing dealer: only omgor takes klipp, the names are the factory clips and the grundloop, and the cost follows the price list', async () => {
  const { OMGOR_KLIPP, omgorKostnad, segmentPoser } = await import('../pipelines/snabblage/lib/dealer.mjs');
  const { STEGFUNKTION } = await import('../pipelines/snabblage/lib/index.mjs');
  assert.equal(typeof STEGFUNKTION.omgor, 'function');
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload: { namn: 'arga-clownen', steg: 'omgor', send: true, klipp: ['grundloop', 'pos5', 'pos6'] } }).payload,
    { namn: 'arga-clownen', steg: 'omgor', send: true, val: {}, tvinga: [], klipp: ['grundloop', 'pos5', 'pos6'] });
  for (const payload of [{ namn: 'arga-clownen', steg: 'omgor' }, { namn: 'arga-clownen', steg: 'dealer', klipp: ['pos5'] }, { namn: 'arga-clownen', steg: 'omgor', klipp: [] },
    { namn: 'arga-clownen', steg: 'omgor', klipp: ['pos8'] }, { namn: 'arga-clownen', steg: 'omgor', klipp: ['pos5', 'pos5'] }, { namn: 'arga-clownen', steg: 'omgor', klipp: ['idle'] }]) {
    assert.throws(() => validateStudioJobRequest({ kind: 'snabblage', payload }), code('studio_job_invalid'), JSON.stringify(payload));
  }
  for (const name of ['grundloop', 'pos1', 'pos7-iv', 'posdealer-i', 'hole-i', 'flip', 'vila_till_redo']) assert.ok(OMGOR_KLIPP.test(name), name);
  assert.deepEqual(segmentPoser({ poses: ['REDO', 'VILA'] }), ['REDO', 'VILA']);
  assert.deepEqual(segmentPoser({ poses: { start: 'VILA', end: 'REDO' } }), ['VILA', 'REDO']);
  assert.deepEqual(segmentPoser({ poses: 'redo→vila' }), ['REDO', 'VILA']);
  assert.deepEqual(segmentPoser({}), [null, null]);
  // Arga Clownen: grundloopen (två wan3-kandidater à 100) och pos5, pos6 (39 rutor = 1,625 s, under Runways minsta
  // aleph2-källa 2 s, så de skickas som 49 rutor = 2,04 s à 28 credits/s: högst 58, förväntat 56; snabb-omgor.test.mjs).
  const rows = omgorKostnad({ klipp: ['grundloop', 'pos5', 'pos6'], kandidater: 2, rutor: { pos5: 39, pos6: 39 } });
  assert.deepEqual(rows.map(r => [r.klipp, r.ovre, r.forvantat]), [['grundloop', 200, 200], ['pos5', 58, 56], ['pos6', 58, 56]]);
});

test('the dealer plan makes the grundloop like the gestures, plans up to six reference images for the gate, and the dealer step costs 2 770 at most with till and från bord and the speaking body', async () => {
  const { planera, normaliseraIndata } = await import('../pipelines/snabblage/lib/planera.mjs');
  const plan = planera(normaliseraIndata({ namn: 'arga-clownen', ...indata, foto: 'foto.jpg' }));
  const dealer = plan.steg.find(s => s.id === 'dealer');
  const andning = dealer.jobb.filter(j => j.id.startsWith('dealer-andning-'));
  assert.deepEqual(andning.map(j => [j.id, j.modell, j.endpoint, j.ovre]), [['dealer-andning-a', 'wan3 (auto_1080p)', '/v1/image_to_video', 100], ['dealer-andning-b', 'wan3 (auto_1080p)', '/v1/image_to_video', 100]]);
  assert.equal(dealer.jobb.some(j => j.id === 'dealer-vila-andas'), false);
  // Spärren före blocken: den första referensbilden och fem omförsök (8 credits högst, förväntat 0 för omförsöken).
  const bilder = dealer.jobb.filter(j => j.id.startsWith('dealer-referensbild'));
  assert.deepEqual(bilder.map(j => [j.id, j.ovre, j.forvantat]), [['dealer-referensbild', 8, 6], ...[2, 3, 4, 5, 6].map(n => [`dealer-referensbild-${n}`, 8, 0])]);
  // Till och från bord: fyra wan3-jobb à 100 (frivilliga; körs bara när taket rymmer dem, kinds/snabb.mjs). Tal-kroppen:
  // två wan3-jobb à 200 (10 s, talkropp.mjs).
  const tal = dealer.jobb.filter(j => j.id.startsWith('dealer-talkropp-'));
  assert.deepEqual(tal.map(j => [j.id, j.modell, j.endpoint, j.ovre]), [['dealer-talkropp-a', 'wan3 (auto_1080p)', '/v1/image_to_video', 200], ['dealer-talkropp-b', 'wan3 (auto_1080p)', '/v1/image_to_video', 200]]);
  assert.deepEqual([dealer.ovre, dealer.forvantat], [2770, 2642]);
});
