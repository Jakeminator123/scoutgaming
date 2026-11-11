// Jobbtypen talbank (kinds/talbank.mjs) mot en falsk endpoint, ett falskt lager och en falsk Admin: hela vägen från Admins
// klipp till banken i lagret och bindningen, med samma Blob-steg (tools/moving-bank-blob.mjs) och samma kontroll som Admins
// rutt (apps/admin/lib/dealers/talbank-bank.mjs). Inget nät, ingen GPU och ingen nyckel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTalbankKind, packPool, talbankEstimateSeconds, TALBANK_TTL_SECONDS, verifyPrepResult } from '../kinds/talbank.mjs';
import { createWorkerKinds } from '../kinds/index.mjs';
import { readWorkerConfig } from '../lib/config.mjs';
import { validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { verifyTalbankBank, createTalbankBlobReaders } from '../../../apps/admin/lib/dealers/talbank-bank.mjs';
import { validateDealerMovingSpeech, movingSpeechRegistration } from '../../../packages/studio-registry/server/moving-speech-registration.mjs';
import { fixtureDatabaseUrl } from '../../../test/fixtures/database-url.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const TOKEN = 'vercel_blob_rw_AbCdEf123456_secretpart';
const DEALER = 'anna-v1', JOB = '6f1c2b3a-4d5e-4f60-8a71-000000000901', ENDPOINT = 'abcd1234efgh';
const VILA = '11111111-1111-4111-8111-111111111111', GIV1 = '22222222-2222-4222-8222-222222222222', GIV2 = '33333333-3333-4333-8333-333333333333';
const env = { STUDIO_WORKER_ADMIN_TOKEN: 'k'.repeat(40), CROUPIER_PUBLIC_ORIGIN: 'https://admin.example.invalid', STUDIO_WORKER_RUNPOD_API_KEY: 'rp_fixture' };
const clipBytes = id => Buffer.from(`clip-${id}`);
const pathOf = id => `croupier/media/dealers/${DEALER}/review/uploads/${id}/${sha(clipBytes(id))}.mp4`;

function fakeBlob() {
  const objects = new Map(), calls = [];
  for (const id of [VILA, GIV1, GIV2]) objects.set(pathOf(id), clipBytes(id));
  return { objects, calls,
    async put(pathname, body, options) {
      calls.push(['put', pathname]);
      if (objects.has(pathname) && !options.allowOverwrite) throw Error('exists');
      let bytes = body;
      if (typeof body?.pipe === 'function') { const parts = []; for await (const part of body) parts.push(part); bytes = Buffer.concat(parts); }
      objects.set(pathname, Buffer.from(bytes)); return { pathname };
    },
    async issueSignedToken() { return { delegationToken: 'd', clientSigningToken: 'c' }; },
    async presignUrl(_token, options) { return { presignedUrl: `https://signed.example/${options.operation}/${options.pathname}` }; },
    async get(pathname) { const bytes = objects.get(pathname); return bytes ? { statusCode: 200, stream: [bytes] } : null; },
    async copy(from, to) { calls.push(['copy', to]); if (objects.has(to)) throw Error('exists'); objects.set(to, objects.get(from)); return { pathname: to }; },
    async head(pathname) { return { size: objects.get(pathname).length }; },
    async del(pathnames) { calls.push(['del', ...pathnames]); for (const p of pathnames) objects.delete(p); },
  };
}

// CPU-poolen som byggaren skulle skriva den: kvittot med filernas sha256 och källmängden.
async function fakePool({ sourcesDir, poolDir }) {
  const sources = JSON.parse(await readFile(join(sourcesDir, 'sources.json'), 'utf8'));
  await mkdir(join(poolDir, DEALER), { recursive: true });
  const files = { 'pool.mp4': Buffer.from('pool-video'), 'takes.json': Buffer.from('{"takes":{}}'), 'sources.json': Buffer.from(JSON.stringify(sources)) };
  for (const [name, bytes] of Object.entries(files)) await writeFile(join(poolDir, DEALER, name), bytes);
  const receipt = { status: 'pool-only', dealerId: DEALER, workerAvatar: DEALER, sourceSetSha256: sources.sourceSetSha256, clips: sources.clips.length,
    poolFrames: 90, visualApproval: false, files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha(bytes)])) };
  await writeFile(join(poolDir, 'bank-receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  return receipt;
}

function fixture({ prep = 'complete', admin = [] } = {}) {
  const blob = fakeBlob(), calls = [], adminReplies = [...admin];
  let runInput = null;
  const fetchImpl = async (url, init = {}) => {
    calls.push([init.method ?? 'GET', url]);
    if (url.startsWith('https://admin.example.invalid/')) {
      assert.equal(init.headers.authorization, `Bearer ${env.STUDIO_WORKER_ADMIN_TOKEN}`);
      const queued = adminReplies.shift();
      if (queued) return Response.json(queued[1], { status: queued[0] });
      if ((init.method ?? 'GET') === 'GET') return Response.json({ dealerId: DEALER, rest: { videoId: VILA, frame: 0 }, endpointId: ENDPOINT,
        sources: [VILA, GIV1, GIV2].map(videoId => ({ videoId, pathname: pathOf(videoId), sha256: sha(clipBytes(videoId)), size: clipBytes(videoId).length, contentType: 'video/mp4' })) });
      return Response.json({ dealerId: DEALER, done: true, builtAtMs: 1, clips: 3, frames: 90, received: JSON.parse(init.body) });
    }
    assert.equal(init.headers.authorization, 'Bearer rp_fixture');
    if (url.endsWith('/run')) {
      runInput = JSON.parse(init.body);
      assert.deepEqual(runInput.policy, { executionTimeout: (1500 + 120) * 1000, ttl: (1500 + 3600) * 1000 });
      // Endpointen laddar upp arkiv och kvitto med sina kapabiliteter (här direkt i det falska lagret).
      const { binding, upload } = runInput.input;
      const archive = Buffer.from('prepared-bank-tar');
      const receipt = Buffer.from(JSON.stringify({ status: 'prepared', dealerId: DEALER, workerAvatar: DEALER, sourceSetSha256: binding.sourceSetSha256,
        avatarSha256: sha(archive), inputReceiptSha256: binding.poolReceiptSha256, visualApproval: false, poolFrames: 90 }));
      blob.objects.set(upload.archive.pathname, archive); blob.objects.set(upload.receipt.pathname, receipt);
      runInput.output = { status: 'complete', attestation: { ...binding, jobId: 'rp-1', avatarSha256: sha(archive), bankReceiptSha256: sha(receipt),
        archiveBytes: archive.length, receiptBytes: receipt.length, poolFrames: 90 },
      uploads: { archive: { pathname: upload.archive.pathname, bytes: archive.length }, receipt: { pathname: upload.receipt.pathname, bytes: receipt.length } },
      receipt: { sha256: sha(receipt), bytes: receipt.length, base64: receipt.toString('base64') } };
      return Response.json({ id: 'rp-1', status: 'IN_QUEUE' });
    }
    if (url.includes('/status/')) {
      return Response.json(prep === 'complete' ? { status: 'COMPLETED', executionTime: 72_000, output: runInput.output }
        : { status: 'FAILED', output: { status: 'failed', code: 'prep_builder_failed' } });
    }
    if (url.includes('/cancel/')) return Response.json({});
    throw Error(`unexpected ${url}`);
  };
  const kind = createTalbankKind({ blobEnv: { BLOB_READ_WRITE_TOKEN: TOKEN }, client: async () => blob, fetchImpl, workRoot: null,
    probe: async () => ({ width: 1080, height: 1920, fps: 24, frameCount: 48 }), pool: fakePool, sleep: async () => {}, release: () => 'f'.repeat(64),
    freeBytes: async () => 50e9 });
  const journal = { entries: [], steps: [],
    async step(id, label, work) { this.steps.push(id); return work(); },
    async plan(entry) { this.entries.push(['PLAN', entry]); }, async paid(entry) { this.entries.push(['BETALT', entry]); }, async note(text) { this.entries.push(['NOTE', text]); } };
  const payload = validateStudioJobRequest({ kind: 'talbank', payload: { dealerId: DEALER, clips: [VILA, GIV1, GIV2], rest: { videoId: VILA, frame: 0 }, endpointId: null } }).payload;
  const run = async (overrides = {}) => {
    const workDir = await mkdtemp(join(tmpdir(), 'talbank-'));
    try { return await kind({ job: { id: JOB, kind: 'talbank', payload }, journal, signal: new AbortController().signal, workDir, env: { ...env, ...overrides } }); }
    finally { await rm(workDir, { recursive: true, force: true }); }
  };
  return { blob, calls, journal, run, runInput: () => runInput };
}

test('the contract takes dealerId, 1–128 distinct clips, a rest in them and an endpoint or null; paid, one attempt, not direct', () => {
  const base = { dealerId: DEALER, clips: [GIV1, VILA], rest: { videoId: VILA, frame: 0 }, endpointId: null };
  const request = validateStudioJobRequest({ kind: 'talbank', payload: base });
  assert.deepEqual(request, { kind: 'talbank', payload: { clips: [VILA, GIV1].sort(), dealerId: DEALER, endpointId: null, rest: { frame: 0, videoId: VILA } }, maxAttempts: 1, leaseSeconds: 900 });
  for (const payload of [{ ...base, clips: [] }, { ...base, clips: [VILA, VILA] }, { ...base, rest: { videoId: GIV2, frame: 0 } }, { ...base, endpointId: 'Bad id' },
    { ...base, dealerId: 'Anna' }, { ...base, extra: 1 }, { ...base, clips: Array.from({ length: 129 }, (_, i) => `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`) }]) {
    assert.throws(() => validateStudioJobRequest({ kind: 'talbank', payload }), error => error.code === 'studio_job_invalid', JSON.stringify(payload).slice(0, 80));
  }
});

test('a talbank job builds the pool, runs op "prep" on the endpoint, stores the bank and hands it to Admin', async () => {
  const f = fixture();
  const result = await f.run();
  assert.match(result.summary, /3 klipp \(vilan, skoövergångarna och givklippen\)/);
  assert.deepEqual(f.journal.steps, ['underlag', 'klipp', 'pool', 'lager', 'prep', 'bank', 'admin']);
  // RunPod: dealerns GPU-plats ur Admins svar när jobbet körs, op "prep" bunden till releasen, dealern och poolens kvitto; PLAN före och BETALT efter.
  const run = f.runInput();
  assert.ok(f.calls.some(([method, url]) => method === 'POST' && url === `https://api.runpod.ai/v2/${ENDPOINT}/run`));
  assert.deepEqual([run.input.op, run.input.ttlSeconds, run.input.binding.releaseSha256, run.input.binding.dealerId], ['prep', 1500, 'f'.repeat(64), DEALER]);
  const money = f.journal.entries.filter(([type]) => type !== 'NOTE').map(([type, entry]) => [type, entry.step, entry.model]);
  assert.deepEqual(money, [['PLAN', 'prep', 'runpod-prep'], ['BETALT', 'prep', 'runpod-prep']]);
  assert.equal(f.journal.entries.find(([type]) => type === 'BETALT')[1].credits, Math.round(72 * 0.0004 * 1000) / 1000);
  // Admin fick banken; samma kontroll som Admins rutt godtar den och ger ett giltigt movingSpeech.
  const posted = f.calls.filter(([method, url]) => method === 'POST' && url.endsWith(`/admin-app/api/jobs/${JOB}/talbank`));
  assert.equal(posted.length, 1);
  const manifestPath = [...f.blob.objects.keys()].find(key => key.includes('/runtime/moving-bank/') && key.endsWith('.json')
    && JSON.parse(f.blob.objects.get(key)).schemaVersion === 1 && JSON.parse(f.blob.objects.get(key)).sourceSet);
  const manifest = f.blob.objects.get(manifestPath);
  const record = { provider: 'vercel-blob', pathname: manifestPath, contentType: 'application/json', size: manifest.length, sha256: sha(manifest) };
  const inventory = { videos: [VILA, GIV1, GIV2].map(id => ({ id, dealer: DEALER, available: true, integrity: 'verified', sha256: sha(clipBytes(id)), bytes: clipBytes(id).length,
    contentType: 'video/mp4', storage: 'private-blob', classification: { dealerId: DEALER, kind: id === VILA ? 'idle' : 'action' } })) };
  const sourceSetSha256 = JSON.parse(manifest).sourceSet.sourceSetSha256;
  const checked = await verifyTalbankBank({ dealerId: DEALER, result: { record, bankHash: sha(Buffer.from('prepared-bank-tar')), sourceSetSha256 }, inventory,
    expected: { clips: [VILA, GIV1, GIV2], rest: { videoId: VILA, frame: 0 } }, ...createTalbankBlobReaders({ token: TOKEN, client: f.blob }) });
  assert.equal(checked.clips, 3);
  assert.deepEqual(validateDealerMovingSpeech(movingSpeechRegistration({ ...checked, jobId: JOB, builtAtMs: 5 }, { dealerId: DEALER }), { dealerId: DEALER }).record, record);
  // Mellanfilerna är borta; bara den slutliga banken (manifest, arkiv, kvitto) och klippen ligger kvar.
  assert.deepEqual([...f.blob.objects.keys()].filter(key => /moving-bank-(?:input|prep)\//.test(key)), []);
  assert.equal([...f.blob.objects.keys()].filter(key => key.includes('/runtime/moving-bank/')).length, 3);
  // Inga nycklar i journalen.
  assert.ok(!JSON.stringify(f.journal.entries).includes(TOKEN) && !JSON.stringify(f.journal.entries).includes('rp_fixture'));
});

test('a failed preparation cleans the temporary files and never reaches Admin; the dealer stays unchanged', async () => {
  const f = fixture({ prep: 'failed' });
  await assert.rejects(f.run(), error => error.code === 'talbank_prep_misslyckades' && /prep_builder_failed/.test(error.detail));
  assert.deepEqual([...f.blob.objects.keys()].filter(key => key.includes('/runtime/')), []);
  assert.ok(!f.calls.some(([method, url]) => method === 'POST' && url.includes('/admin-app/')));
  assert.equal(f.journal.entries.filter(([type]) => type === 'BETALT').length, 0);
});

test('without the keys or the dealer\'s GPU-plats nothing runs or is paid; Admin clips other than the job\'s are refused', async () => {
  const f = fixture();
  await assert.rejects(f.run({ STUDIO_WORKER_RUNPOD_API_KEY: undefined }), error => error.code === 'talbank_nyckel_saknas' && /RunPod/.test(error.detail));
  assert.equal(f.calls.length, 0);
  // 11 Nov 2026: no default endpoint any more. A dealer without a place when the job runs gets Admin's sentence, and nothing
  // is built on another dealer's place (a variable left in the worker's environment changes nothing).
  const sentence = 'Dealern har ingen GPU-plats. Tryck Sätt upp tal på kortet Tal.';
  const homeless = fixture({ admin: [[409, { error: 'studio_talbank_ingen_plats', detail: sentence }]] });
  await assert.rejects(homeless.run({ STUDIO_WORKER_MOVING_PREP_ENDPOINT_ID: 'endpointmaud01' }), error => error.code === 'talbank_ingen_plats' && error.detail === sentence);
  assert.ok(!homeless.calls.some(([, url]) => url.includes('runpod')));
  assert.equal(homeless.journal.entries.filter(([type]) => type !== 'NOTE').length, 0, 'no PLAN, no BETALT');
  const silent = fixture({ admin: [[200, { dealerId: DEALER, rest: { videoId: VILA, frame: 0 }, endpointId: null,
    sources: [VILA, GIV1, GIV2].map(videoId => ({ videoId, pathname: pathOf(videoId), sha256: sha(clipBytes(videoId)), size: clipBytes(videoId).length, contentType: 'video/mp4' })) }]] });
  await assert.rejects(silent.run({ STUDIO_WORKER_MOVING_PREP_ENDPOINT_ID: 'endpointmaud01' }), error => error.code === 'talbank_underlag_ogiltigt' && /GPU-plats/.test(error.detail));
  assert.ok(!silent.calls.some(([, url]) => url.includes('runpod')));
  const other = fixture({ admin: [[200, { dealerId: DEALER, rest: { videoId: VILA, frame: 0 }, endpointId: ENDPOINT, sources: [] }]] });
  await assert.rejects(other.run(), error => error.code === 'talbank_underlag_ogiltigt');
  assert.ok(!other.calls.some(([, url]) => url.includes('runpod')));
});

test('Admin retries are transient only: 503 studio_talbank_retry is called again, a refusal stops the job', async () => {
  const retried = fixture({ admin: [[503, { error: 'studio_talbank_retry' }]] });
  await retried.run();
  assert.equal(retried.calls.filter(([method, url]) => method === 'GET' && url.includes('/admin-app/')).length, 2);
  const refused = fixture({ admin: [[409, { error: 'studio_talbank_not_running' }]] });
  await assert.rejects(refused.run(), error => error.code === 'talbank_admin_misslyckades');
});

test('the endpoint answer is checked against the job: attestation, receipt bytes and upload names', () => {
  const binding = { schemaVersion: 1, releaseSha256: 'f'.repeat(64), dealerId: DEALER, workerAvatar: DEALER, sourceSetSha256: 'a'.repeat(64), poolReceiptSha256: 'b'.repeat(64), requestId: 'r' };
  const receipt = Buffer.from(JSON.stringify({ status: 'prepared', dealerId: DEALER, workerAvatar: DEALER, sourceSetSha256: 'a'.repeat(64), avatarSha256: 'c'.repeat(64), inputReceiptSha256: 'b'.repeat(64), visualApproval: false }));
  const staged = { archive: 'x/archive.bin', receipt: 'x/receipt.json', input: 'x/p.tar' };
  const good = () => ({ status: 'complete', attestation: { ...binding, jobId: 'j', avatarSha256: 'c'.repeat(64), bankReceiptSha256: sha(receipt), archiveBytes: 10, receiptBytes: receipt.length, poolFrames: 5 },
    uploads: { archive: { pathname: staged.archive, bytes: 10 }, receipt: { pathname: staged.receipt, bytes: receipt.length } }, receipt: { sha256: sha(receipt), bytes: receipt.length, base64: receipt.toString('base64') } });
  assert.equal(verifyPrepResult(good(), binding, staged, 'j').att.avatarSha256, 'c'.repeat(64));
  for (const change of [o => { o.attestation.jobId = 'k'; }, o => { o.attestation.dealerId = 'vera'; }, o => { o.receipt.base64 = Buffer.from('x').toString('base64'); },
    o => { o.uploads.archive.pathname = 'y'; }, o => { o.attestation.extra = 1; }, o => { o.status = 'failed'; }]) {
    const output = good(); change(output);
    assert.throws(() => verifyPrepResult(output, binding, staged, 'j'));
  }
});

test('the pool tar holds exactly the receipt and the three pool files, regular, mtime 0', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'talbank-tar-'));
  try {
    await mkdir(join(dir, 'sources'));
    await writeFile(join(dir, 'sources', 'sources.json'), JSON.stringify({ sourceSetSha256: 'a'.repeat(64), clips: [1] }));
    await fakePool({ sourcesDir: join(dir, 'sources'), poolDir: join(dir, 'pool') });
    const packed = await packPool(join(dir, 'pool'), join(dir, 'pool.tar'));
    const tar = await readFile(join(dir, 'pool.tar'));
    assert.equal(packed.poolBytes, tar.length); assert.equal(packed.poolSha256, sha(tar)); assert.equal(tar.length % 512, 0);
    const names = [];
    for (let at = 0; at < tar.length && tar[at] !== 0;) {
      const header = tar.subarray(at, at + 512), size = parseInt(header.subarray(124, 136).toString().replace(/\0.*$/, ''), 8);
      let sum = 0; for (let i = 0; i < 512; i += 1) sum += i >= 148 && i < 156 ? 32 : header[i];
      assert.equal(parseInt(header.subarray(148, 154).toString(), 8), sum, 'checksum');
      assert.deepEqual([String.fromCharCode(header[156]), header.subarray(257, 262).toString(), parseInt(header.subarray(136, 147).toString(), 8)], ['0', 'ustar', 0]);
      names.push(header.subarray(0, 100).toString().replace(/\0.*$/s, ''));
      at += 512 + Math.ceil(size / 512) * 512;
    }
    assert.deepEqual(names, ['bank-receipt.json', `${DEALER}/pool.mp4`, `${DEALER}/takes.json`, `${DEALER}/sources.json`]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the worker registers talbank and keeps the RunPod key in its own process environment only', () => {
  assert.equal(typeof createWorkerKinds().talbank, 'function');
  const base = { STUDIO_WORKER_DATABASE_URL: fixtureDatabaseUrl('postgresql://ep-x.eu-central-1.aws.neon.tech/db?sslmode=verify-full', 'db_worker'), CROUPIER_STUDIO_ENVIRONMENT_ID: 'production',
    CROUPIER_STUDIO_WORKSPACE_ID: 'croupier', BLOB_READ_WRITE_TOKEN: TOKEN, STUDIO_WORKER_TOKEN: 't'.repeat(40) };
  // The retired default endpoint is ignored: never handed to a kind, and a value left on Render does not stop startup.
  assert.deepEqual(readWorkerConfig({ ...base, STUDIO_WORKER_RUNPOD_API_KEY: 'rp_x', STUDIO_WORKER_MOVING_PREP_ENDPOINT_ID: ENDPOINT }).kindEnv, { STUDIO_WORKER_RUNPOD_API_KEY: 'rp_x' });
  assert.doesNotThrow(() => readWorkerConfig({ ...base, STUDIO_WORKER_MOVING_PREP_ENDPOINT_ID: 'Not An Id' }));
  assert.ok(talbankEstimateSeconds(120) <= 1620);
  // The bank job lives at most 1500 s on the endpoint (prep.py and moving-bank-blob stage allow 1800): a bank with the shoe
  // transitions, the hole card and the flip is larger (Vera's 1917 frames took about 840 s before them).
  assert.equal(TALBANK_TTL_SECONDS, 1500); assert.equal(talbankEstimateSeconds(1_000_000), 1620);
});
