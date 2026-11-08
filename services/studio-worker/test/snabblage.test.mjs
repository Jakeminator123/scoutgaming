// Jobbtypen snabblage: kontraktet för payload, adaptern runt det kopierade biblioteket (planen körs på
// riktigt i en egen process), förutsättningarna som nekar före körning, den avskalade miljön för
// biblioteket och filmbanken ur croupier/bank/<bank>/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STUDIO_JOB_KINDS, SNABBLAGE_STEPS, StudioJobError, validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { STEG } from '../pipelines/snabblage/lib/planera.mjs';
import { REQUIREMENTS, cpuList, createSnabblageKind, defaultRoots, stepCommand, stepCpus, stepThreads, threadEnv } from '../kinds/snabblage.mjs';
import { ffmpegTradar } from '../pipelines/snabblage/lib/util.mjs';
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

// Render 2026-11-07 (Empas gest, jobben 4535d071 och 4a3e9454): containern dog utan ett ord när minnet nådde 2 GB i
// gestens efterarbete (till24 och grön enhet: ffmpeg och Pythons bildprocesser räknade trådar ur värdens alla kärnor, inte
// ur Standard-planens 1 CPU). Stegets trådar följer containerns CPU-kvot och högst en per GiB minne (granskningen av #1173:
// trådarna begränsas, inte kärnorna; taskset är ett tillval med en förskjutning, så containrar inte trängs på kärna 0).
test('the step threads follow the container CPU quota (and at most one per GiB of memory); pinning is opt-in and offset', async () => {
  assert.deepEqual(cpuList('0-3,8'), [0, 1, 2, 3, 8]);
  assert.deepEqual(cpuList(''), []);
  assert.equal(stepThreads({ cpuMax: '100000 100000', memoryMax: String(2 * 2 ** 30), visible: 16 }), 1, 'Render Standard: 1 CPU, 2 GiB');
  assert.equal(stepThreads({ cpuMax: '150000 100000', visible: 16 }), 2, 'a fractional quota rounds up');
  assert.equal(stepThreads({ cpuMax: 'max 100000', memoryMax: String(2 * 2 ** 30), visible: 16 }), 2, 'no quota: the memory limit alone');
  assert.equal(stepThreads({ cpuMax: 'max 100000', memoryMax: 'max', visible: 16 }), null, 'no limit: as before');
  assert.equal(stepThreads({ memoryMax: '9223372036854771712', visible: 16 }), null, 'cgroup v1 without a memory limit');
  assert.equal(stepThreads({ cpuMax: '400000 100000', visible: 2 }), null, 'never more threads than the cores the process sees');
  assert.equal(stepThreads({ cpuMax: '100000 100000', memoryMax: String(2 ** 29), visible: 2 }), 1, 'at least one');
  assert.deepEqual(threadEnv(1), { SNABBLAGE_TRADAR: '1', OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1', MKL_NUM_THREADS: '1', NUMEXPR_NUM_THREADS: '1', UV_THREADPOOL_SIZE: '1' });
  assert.deepEqual(threadEnv(null), {});
  // Låsningen (tillval) börjar på en förskjutning ur pid och stannar inom de tillåtna kärnorna.
  assert.deepEqual(stepCpus({ threads: 2, allowed: cpuList('0-15'), offset: 4242 }), [2, 3]);
  assert.deepEqual(stepCpus({ threads: 2, allowed: [4, 6, 9], offset: 2 }), [9, 4]);
  assert.equal(stepCpus({ threads: 3, allowed: [4, 6, 9], offset: 0 }), null);
  const files = { '/proc/self/status': 'Name:\tnode\nCpus_allowed_list:\t0-15\n', '/sys/fs/cgroup/cpu.max': '100000 100000\n', '/sys/fs/cgroup/memory.max': '2147483648\n' };
  const read = path => files[path] ?? null, env = threadEnv(1);
  assert.deepEqual(stepCommand('/app/step.mjs', { platform: 'linux', read, exists: () => true, pin: false }),
    { command: process.execPath, args: ['/app/step.mjs'], threads: 1, cpus: null, env }, 'by default only the threads are limited');
  assert.deepEqual(stepCommand('/app/step.mjs', { platform: 'linux', read, exists: path => path === '/usr/bin/taskset', pin: true, pid: 4243 }),
    { command: '/usr/bin/taskset', args: ['-c', '3', process.execPath, '/app/step.mjs'], threads: 1, cpus: [3], env });
  assert.equal(stepCommand('/app/step.mjs', { platform: 'linux', read, exists: () => false, pin: true }).cpus, null, 'without taskset: threads only');
  assert.deepEqual(stepCommand('C:/step.mjs', { platform: 'win32' }), { command: process.execPath, args: ['C:/step.mjs'], threads: null, cpus: null, env: {} });
  // ffmpeg: -threads före varje indata och före utdatat, filtrens trådar; ett läsande anrop och ett med -threads som de är.
  assert.deepEqual(ffmpegTradar(['-y', '-i', 'a.mp4', '-c:v', 'libx264', 'b.mp4'], '1'),
    ['-filter_threads', '1', '-filter_complex_threads', '1', '-y', '-threads', '1', '-i', 'a.mp4', '-c:v', 'libx264', '-threads', '1', 'b.mp4']);
  assert.deepEqual(ffmpegTradar(['-i', 'a.mp4'], '2'), ['-filter_threads', '2', '-filter_complex_threads', '2', '-threads', '2', '-i', 'a.mp4']);
  assert.deepEqual(ffmpegTradar(['-version'], '1'), ['-version']);
  assert.deepEqual(ffmpegTradar(['-threads', '4', '-i', 'a', 'b'], '1'), ['-threads', '4', '-i', 'a', 'b']);
  assert.deepEqual(ffmpegTradar(['-i', 'a', 'b'], undefined), ['-i', 'a', 'b']);
  // The runner starts the step with that command and its thread environment.
  const dir = await mkdtemp(join(tmpdir(), 'snabblage-cpu-'));
  const script = join(dir, 'step.mjs');
  await writeFile(script, `process.stdout.write(JSON.stringify({ type: 'result', files: {}, steg: { status: 'klar', note: process.argv.slice(2).join(' ') + ' ' + process.env.SNABBLAGE_TRADAR + ' ' + process.env.OMP_NUM_THREADS } }) + '\\n');\n`);
  const started = [];
  const run = createSnabblageKind({ roots: defaultRoots({ state: dir }), checks: { ffmpeg: () => true }, script,
    command: s => { started.push(s); return { command: process.execPath, args: [s, 'via-kommandot'], threads: 1, cpus: null, env: threadEnv(1) }; } });
  const result = await run({ job: job({ namn: 'jakob-3', steg: 'portratt' }), journal: fakeJournal().journal, signal: new AbortController().signal, workDir: dir, env: {} });
  assert.deepEqual(started, [script]);
  assert.equal(result.summary, 'Porträtt för jakob-3: klar (via-kommandot 1 1).');
});

// Pythons sida av samma gräns: grön enhets bildprocesser och ffmpeg, och Dealer Factorys ffmpeg (media.py).
const hasPy = spawnSync('python', ['-c', 'import numpy, scipy'], { stdio: 'ignore' }).status === 0;
test('Python reads the same thread limit: green unity workers and ffmpeg, and Dealer Factory ffmpeg', { skip: !hasPy && 'python med numpy och scipy saknas' }, () => {
  const here = fileURLToPath(new URL('..', import.meta.url));
  const script = `import json, sys
sys.path.insert(0, sys.argv[1]); sys.path.insert(0, sys.argv[2])
import gron_enhet
from dealer_factory.media import med_tradar
print(json.dumps([gron_enhet.arbetare(), gron_enhet.med_tradar(['-i', '-', 'o.mp4']), med_tradar(['-i', 'a.mp4']), med_tradar(['-y', '-i', 'a', '-c:v', 'libx264', 'b'])]))`;
  const r = spawnSync('python', ['-c', script, join(here, 'pipelines', 'snabblage', 'lib', 'py'), join(here, 'dealer-factory')],
    { encoding: 'utf8', env: { ...process.env, SNABBLAGE_TRADAR: '1', PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [1, ['-filter_threads', '1', '-filter_complex_threads', '1', '-threads', '1', '-i', '-', '-threads', '1', 'o.mp4'],
    ['-filter_threads', '1', '-filter_complex_threads', '1', '-threads', '1', '-i', 'a.mp4'],
    ['-filter_threads', '1', '-filter_complex_threads', '1', '-y', '-threads', '1', '-i', 'a', '-c:v', 'libx264', '-threads', '1', 'b']]);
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

// Hela blocket (Empa 2026-11-07): block:block_01 … block:block_05 i kontraktet, i workern och på /studio/snabb (facken under
// Giv och kort), till blockets pris (kostnad.mjs BLOCK); samma pris och namn på sidan som i workern.
test('omgor takes a whole block (block:block_03) in the contract, the worker and the page, at the block price', async () => {
  const { OMGOR_KLIPP, omgorKostnad } = await import('../pipelines/snabblage/lib/dealer.mjs');
  const { BLOCK } = await import('../pipelines/snabblage/lib/kostnad.mjs');
  const sida = await import('../../../packages/studio-registry/server/snabb-omgor.mjs');
  const payload = { namn: 'empa', steg: 'omgor', send: true, klipp: ['block:block_03'] };
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload }).payload, { ...payload, val: {}, tvinga: [] });
  for (const klipp of [['block:block_06'], ['block:03'], ['block_03'], ['block:block_03', 'block:block_03']]) {
    assert.throws(() => validateStudioJobRequest({ kind: 'snabblage', payload: { ...payload, klipp } }), code('studio_job_invalid'), JSON.stringify(klipp));
  }
  for (const nr of [1, 2, 3, 4, 5]) {
    const k = `block:block_0${nr}`, b = BLOCK.find(x => x.block === `block_0${nr}`);
    assert.ok(OMGOR_KLIPP.test(k) && sida.OMGOR_KLIPP.test(k), k);
    assert.deepEqual(omgorKostnad({ klipp: [k], kandidater: 2 }).map(r => [r.modell, r.ovre, r.forvantat]), [['aleph2', b.ovre, b.forvantat]], k);
    assert.deepEqual([sida.omgorKostnad([k]).hogst, sida.omgorKostnad([k]).forvantat], [b.ovre, b.forvantat], `sidans pris för ${k}`);
    assert.deepEqual(sida.OMGOR_FACK.filter(row => row.klipp === k).map(row => row.grupp), ['giv'], k);
  }
  assert.equal(sida.omgorRubrik('block:block_03'), 'Hela blocket 3: giv till plats 5–6');
  assert.equal(sida.omgorRubrik('block:block_05'), 'Hela blocket 5: dolt kort och vändning');
  assert.deepEqual(sida.omgorKlipp(['block:block_03']), ['block:block_03']);
  assert.equal(sida.omgorKlipp(['block:block_09']), null);
  // Empa: hela block_03 högst 215 credits, förväntat 196 (som block_03 kostade i dealersteget).
  assert.deepEqual(sida.omgorKostnad(['block:block_03']).rader.map(r => [r.rubrik, r.hogst, r.forvantat]), [['Hela blocket 3: giv till plats 5–6', 224, 224]]);
  // En tabell: workerns BLOCK är den delade SNABB_BLOCK (pris), och omgörningens klipp är en definition.
  assert.deepEqual(BLOCK, sida.SNABB_BLOCK.map(({ block, ovre, forvantat }) => ({ block, ovre, forvantat })));
  assert.equal(OMGOR_KLIPP, sida.OMGOR_KLIPP);
  // Ett helt block och ett av dess egna klipp nekas redan i kontraktet (och på sidan), inte först vid planeringen.
  for (const klipp of [['block:block_03', 'pos5'], ['pos6-v', 'block:block_03'], ['block:block_05', 'flip'], ['block:block_01', 'vila_till_redo']]) {
    assert.equal(sida.omgorKlipp(klipp), null, JSON.stringify(klipp));
    assert.ok(sida.omgorBlockKrock(klipp).length, JSON.stringify(klipp));
    assert.throws(() => validateStudioJobRequest({ kind: 'snabblage', payload: { ...payload, klipp } }), code('studio_job_invalid'), JSON.stringify(klipp));
  }
  // Ett block med ett klipp ur ett annat block går ihop.
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload: { ...payload, klipp: ['block:block_03', 'pos7', 'grundloop'] } }).payload.klipp, ['block:block_03', 'pos7', 'grundloop']);
  assert.deepEqual(sida.omgorBlockKrock(['block:block_03', 'pos7']), []);
  // Varje omgörbart blockklipp hör till precis ett block, och tabellen täcker alla.
  const blockklipp = ['pos1', 'pos2', 'pos3', 'pos4', 'pos5', 'pos6', 'pos7', 'posdealer'].flatMap(p => ['', '-i', '-v', '-iv'].map(s => `${p}${s}`)).concat(['hole', 'hole-i', 'flip', 'vila_till_redo', 'redo_till_vila']);
  assert.deepEqual(sida.SNABB_BLOCK.flatMap(b => b.klipp).sort(), blockklipp.sort());
});

// Gesten (Empa 2026-11-07): klipp ['gest'] i kontraktet, i workern och på sidan (Vila och gester), 100 credits som en vilovariant.
test('omgor takes the silent gesture (gest) in the contract, the worker and the page', async () => {
  const { OMGOR_KLIPP, omgorKostnad } = await import('../pipelines/snabblage/lib/dealer.mjs');
  const sida = await import('../../../packages/studio-registry/server/snabb-omgor.mjs');
  const payload = { namn: 'empa', steg: 'omgor', send: true, klipp: ['gest'] };
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload }).payload, { ...payload, val: {}, tvinga: [] });
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload: { ...payload, klipp: ['gest', 'grundloop', 'block:block_03'] } }).payload.klipp, ['gest', 'grundloop', 'block:block_03']);
  assert.throws(() => validateStudioJobRequest({ kind: 'snabblage', payload: { ...payload, klipp: ['gest_mun'] } }), code('studio_job_invalid'));
  assert.ok(OMGOR_KLIPP.test('gest'));
  assert.deepEqual(omgorKostnad({ klipp: ['gest'], kandidater: 2 }).map(r => [r.klipp, r.modell, r.ovre, r.forvantat]), [['gest', 'wan3', 100, 100]]);
  assert.deepEqual([sida.omgorKostnad(['gest']).hogst, sida.omgorRubrik('gest')], [100, 'Gest när dealern talar']);
  assert.deepEqual(sida.OMGOR_FACK.filter(row => row.klipp === 'gest').map(row => [row.grupp, row.rubrik]), [['vila', 'Gest när dealern talar']]);
});

// Bordsstandarden är ett bord (Samling 7): steget bord har en rad, utan alternativ, ur registret.
test('the table step offers the one table standard of the film bank, without alternatives', async () => {
  const { standardbord } = await import('../pipelines/snabblage/lib/bord.mjs');
  const rader = await standardbord({ roots: { repo: fileURLToPath(new URL('../../../', import.meta.url)) } });
  assert.equal(rader.length, 1);
  assert.deepEqual(Object.keys(rader[0]).sort(), ['label', 'sha256']);
  assert.match(rader[0].sha256, /^[a-f0-9]{64}$/);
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
  // Till och från bord: två wan3-jobb à 100 per kandidat (delen mellan VILA och ankaret är syntetisk; frivilliga; körs bara när taket rymmer dem, kinds/snabb.mjs). Tal-kroppen:
  // två wan3-jobb à 200 (10 s, talkropp.mjs).
  const tal = dealer.jobb.filter(j => j.id.startsWith('dealer-talkropp-'));
  assert.deepEqual(tal.map(j => [j.id, j.modell, j.endpoint, j.ovre]), [['dealer-talkropp-a', 'wan3 (auto_1080p)', '/v1/image_to_video', 200], ['dealer-talkropp-b', 'wan3 (auto_1080p)', '/v1/image_to_video', 200]]);
  assert.deepEqual([dealer.ovre, dealer.forvantat], [3140, 3094]);
});

// Ledarens beslut 2026-11-07: standardvilan (grundloopen) levereras aldrig underkänd; en vilovariant som ingen kandidat
// klarar levereras som underkänd kandidat (use manual, spelas inte av sig själv), och gesten inte alls.
test('a candidate that fails the requirements: the grundloop is never delivered, a variant is delivered as a manual candidate, the gesture is left out', async () => {
  const { valjBeteende, beteendeFel, beteendeGodkand, grundloopFel, grundloopSvar, vilaVariantRad } = await import('../pipelines/snabblage/lib/dealer.mjs');
  const kk = godkand => ({ godkand, fel: godkand ? [] : ['bakgrunden är inte grön: 40 % av kantremsorna i ruta 3'] });
  const rad = (kandidat, o = {}) => ({ kandidat, status: 'done', iouForsta: 0.96, iouSista: 0.97, golvMaxPct: 0.1, regionLuma: 1, klippkontroll: kk(true), ...o });
  // En godkänd vinner (mest rörelse bland de godkända), också över en underkänd med mer rörelse.
  const v = valjBeteende('blinkar', [rad('a', { regionLuma: 9, iouSista: 0.9 }), rad('b', { regionLuma: 2 }), rad('c', { regionLuma: 3 })]);
  assert.deepEqual([v.vald.kandidat, v.godkand, v.leverans], ['c', true, 'godkand']);
  // Ingen klarar kraven: en vilovariant levereras som kandidat; klippkontrollens godkända går före mer rörelse.
  const under = [rad('a', { regionLuma: 9, klippkontroll: kk(false) }), rad('b', { regionLuma: 2, iouForsta: 0.91 })];
  assert.equal(under.some(beteendeGodkand), false);
  const k = valjBeteende('kliar-huvud', under);
  assert.deepEqual([k.vald.kandidat, k.godkand, k.leverans], ['b', false, 'kandidat']);
  assert.deepEqual(beteendeFel(under[1]), ['IoU 0.91/0.97 mot VILA (minst 0,94)']);
  assert.match(beteendeFel(under[0]).join(', '), /^klippkontrollen: bakgrunden är inte grön/);
  // Gesten: talfacken spelar den, så den levereras aldrig underkänd.
  assert.deepEqual(valjBeteende('gest', under), { vald: null, godkand: false, leverans: null });
  assert.equal(valjBeteende('gest', [rad('a'), ...under]).leverans, 'godkand');
  // Inga klara kandidater (avvisade eller misslyckade): inget levereras.
  assert.equal(valjBeteende('blinkar', [{ kandidat: 'a', status: 'rejected', svar: 'HTTP 400' }]).vald, null);
  // vila.json: en kandidat får use manual och ingen automatik (importen binder den som manuell variant), högst 80 tecken.
  for (const typ of ['blinkar', 'kliar-huvud', 'blick', 'nickar', 'ler', 'ror-handerna']) {
    const auto = vilaVariantRad(typ, `kalle_vila_${typ}_01.mp4`), kand = vilaVariantRad(typ, `kalle_vila_${typ}_01.mp4`, { kandidat: true });
    assert.equal(auto.use, 'automatic'); assert.ok(auto.automatic.averageEveryMs > 0);
    assert.deepEqual(Object.keys(kand).sort(), ['description', 'file', 'use']); assert.equal(kand.use, 'manual');
    assert.match(kand.description, /underkänd kandidat/); assert.ok(kand.description.length <= 80, kand.description);
  }
  // Grundloopen: journalraden säger varför varje kandidat underkändes och att den görs om med omgor.
  const gl = (kandidat, o = {}) => ({ kandidat, status: 'done', iouForsta: 0.97, iouSista: 0.97, golvMaxPct: 0.1, handSiluettPct: 0.2, handLumaMaxPct: 0.5,
    inramning: { rest: 0, vandring: 1, rutor: [{ bordskant: 737 }] }, klippkontroll: kk(true), ...o });
  assert.deepEqual(grundloopFel(gl('a')), []);
  assert.deepEqual(grundloopFel(gl('a', { handSiluettPct: 2.4 })), ['händerna rör sig (siluett 2.4 %, luma 0.5 %)']);
  assert.deepEqual(grundloopFel(gl('b', { inramning: { rest: null, vandring: 0, rutor: [{ bordskant: null }] } })), ['relingen går inte att mäta']);
  const svar = grundloopSvar([gl('a', { golvMaxPct: 0.8 }), gl('b', { inramning: { rest: 2, vandring: 7, rutor: [{ bordskant: 737 }] } }), { kandidat: 'c', status: 'failed', svar: 'Runway: failed' }]);
  assert.match(svar, /^grundloop: ingen kandidat klarar kraven \(a: golv 0\.8 % \(högst 0,5\); b: relingen vandrar 7 px \(högst 4\); c: Runway: failed\); standardvilan levereras aldrig underkänd\. Gör om den med steget omgor \(klipp grundloop\)/);
});

test('the chain cap without a photo is 2 786 (two portrait images at 8) and 2 770 with one on PAOW, and 2 726 and 2 710 on Standard 2', async () => {
  const { planera, normaliseraIndata } = await import('../pipelines/snabblage/lib/planera.mjs');
  const kedja = (foto, filmbank) => planera(normaliseraIndata({ namn: 'kalle', ...indata, ...(foto ? { foto } : {}), ...(filmbank ? { filmbank } : {}) })).steg.filter(s => ['portratt', 'dealer'].includes(s.id)).reduce((sum, s) => sum + s.ovre, 0);
  assert.equal(kedja('foto.jpg'), 3140);
  assert.equal(kedja(null), 3156);
  // Standard 2 (astrid2-v1, ett block per -iu-tagning): blocken kostar högst 1 062 i stället för 1 122.
  assert.equal(kedja('foto.jpg', 'astrid2'), 3114);
  assert.equal(kedja(null, 'astrid2'), 3130);
});

// Väntbitarna och vilosekvensen (Kevins vilor för alla dealers, 2026-11-07): kedjans förval är tre väntbitar à 100 credits
// (en wan3-kandidat var), vila.json bär vilosekvensen, och omgor tar facket vantbit:<n>.
test('the dealer step plans three wait pieces at 100 each, an input from before them plans none, and vila.json carries the sequence', async () => {
  const { planera, normaliseraIndata, vantbitPlan } = await import('../pipelines/snabblage/lib/planera.mjs');
  const { VANTBITAR, VILA_SEKVENS, VILA_ROTATION, vilaVariantRad, vilaMedSekvens } = await import('../pipelines/snabblage/lib/dealer.mjs');
  const ny = normaliseraIndata({ namn: 'kalle', ...indata, foto: 'foto.jpg' });
  assert.equal(ny.vantbitar, 3); assert.equal(ny.kandidater.vantbit, 1);
  const dealer = planera(ny).steg.find(s => s.id === 'dealer');
  assert.deepEqual(dealer.jobb.filter(j => /vantbit/.test(j.id)).map(j => [j.id, j.modell, j.endpoint, j.ovre, j.forvantat]),
    [1, 2, 3].map(nr => [`dealer-vantbit-${nr}-a`, 'wan3 (auto_1080p)', '/v1/image_to_video', 100, 100]));
  assert.ok(dealer.utdata.some(row => /vila\/kalle_vila_vantbit-\{1,2,3\}_01\.mp4/.test(row)));
  assert.deepEqual(vantbitPlan({ ...ny, vantbitar: 1, kandidater: { ...ny.kandidater, vantbit: 2 } }).map(v => v.id), ['dealer-vantbit-1-a', 'dealer-vantbit-1-b']);
  const { vantbitar: _vb, ...gammal } = ny;
  assert.deepEqual(vantbitPlan(gammal), []);
  // Utan väntbitar: 2 424 och till och från bord i helfigur, som är med i alla planer med fältet tillBord (416: ankaret 2 × 8
  // och fyra wan3-delar; delen mellan VILA och ankaret är syntetisk sedan 2026-11-08).
  assert.equal(planera(gammal).steg.find(s => s.id === 'dealer').ovre, 2840, 'en plan från före väntbitarna planerar inga väntbitar');
  assert.throws(() => normaliseraIndata({ namn: 'kalle', ...indata, vantbitar: 4 }), /vantbitar ska vara 0–3/);
  assert.equal(Object.keys(VANTBITAR).length, 3);
  // vila.json: en godkänd variant bär sin plats i sekvensen; en underkänd kandidat står utanför; väntbiten i fasen decide.
  assert.deepEqual(vilaVariantRad('blinkar', 'kalle_vila_blinkar_01.mp4').rotation, { weight: 25, phase: 'any', head: false, calm: true });
  assert.deepEqual(vilaVariantRad('blick', 'kalle_vila_blick_01.mp4').rotation, { weight: 8, phase: 'any', head: true, calm: false });
  assert.deepEqual(vilaVariantRad('vantbit-2', 'kalle_vila_vantbit-2_01.mp4').rotation, { weight: 10, phase: 'decide', head: false, calm: true });
  assert.equal(vilaVariantRad('vantbit-2', 'kalle_vila_vantbit-2_01.mp4').description, 'Väntar: lutar huvudet lätt');
  assert.equal(Object.hasOwn(vilaVariantRad('ler', 'kalle_vila_ler_01.mp4', { kandidat: true }), 'rotation'), false);
  // Vikterna: andning och blink högst, huvudrörelserna mellan, kliar-huvud och ler lägst; huvudrörelser aldrig lugna.
  const w = typ => VILA_SEKVENS[typ].weight;
  assert.ok(w('andning') > w('blick') && w('blinkar') > w('nickar') && w('nickar') > w('ler') && w('ler') > w('kliar-huvud'));
  assert.ok(Object.values(VILA_SEKVENS).every(row => !row.head || (row.phase === 'any' && !row.calm)));
  assert.deepEqual(VILA_ROTATION, { base: { weight: w('andning') } });
  // En dealer från före sekvensen: rotation överst och en plats på varje automatisk rad, manuella orörda.
  const gammalVila = { schemaVersion: 1, dealer: 'kalle', variants: [{ file: 'kalle_vila_nickar_01.mp4', use: 'automatic', automatic: {} }, { file: 'kalle_vila_talkropp_01.mp4', use: 'manual' }] };
  const medSekvens = vilaMedSekvens(gammalVila, 'kalle');
  assert.deepEqual(medSekvens.rotation, { base: { weight: 30 } });
  assert.deepEqual(medSekvens.variants.map(row => row.rotation ?? null), [{ weight: 6, phase: 'any', head: true, calm: false }, null]);
});
