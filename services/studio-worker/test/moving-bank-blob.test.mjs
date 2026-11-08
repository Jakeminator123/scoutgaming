// Dealer Factorys Blob-steg för bankförberedelsen på RunPod (dealer-factory/moving_bank_blob.mjs) mot en falsk
// Blob-klient: rätt namn och kapabiliteter, inga överskrivningar, och manifestet skrivs bara efter att båda
// uppladdade filerna lästs tillbaka med rätt sha256 och storlek. Inget nät och ingen nyckel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanup, finish, stage, storeIdOf } from '../dealer-factory/moving_bank_blob.mjs';
import { validateMovingBankArtifacts } from '../../game/speech/moving/moving-speech-bank-artifacts.mjs';
import { validateMovingSpeechSourceSet } from '../../game/speech/moving/moving-speech-bank.mjs';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const TOKEN = 'vercel_blob_rw_AbCdEf123456_secretpart';
const DEALER = 'maud-v1';

function fakeBlob({ failDel = false, failCopy = 0, failPresign = false } = {}) {
  const objects = new Map(), calls = [];
  let copies = 0;
  return {
    objects, calls,
    async put(pathname, body, options) {
      calls.push(['put', pathname, options]);
      if (objects.has(pathname) && !options.allowOverwrite) throw Error('exists');
      let bytes = body;
      if (typeof body?.pipe === 'function') {
        const chunks = [];
        for await (const chunk of body) chunks.push(chunk);
        bytes = Buffer.concat(chunks);
      }
      objects.set(pathname, Buffer.from(bytes));
      return { pathname };
    },
    async issueSignedToken(options) { calls.push(['issue', options.pathname, options]); return { delegationToken: 'd', clientSigningToken: 'c' }; },
    async presignUrl(_token, options) {
      calls.push(['presign', options.pathname, options]);
      if (failPresign) throw Object.assign(Error('presign'), { code: 'presign_failed' });
      return { presignedUrl: `https://signed.example/${options.operation}/${options.pathname}` };
    },
    async get(pathname) {
      const bytes = objects.get(pathname);
      return bytes ? { statusCode: 200, stream: [bytes] } : null;
    },
    async copy(from, to, options) {
      calls.push(['copy', to, options]);
      if (++copies === failCopy) throw Object.assign(Error('copy'), { code: 'copy_failed' });
      if (objects.has(to)) throw Error('exists');
      objects.set(to, objects.get(from));
      return { pathname: to };
    },
    async head(pathname) { return { size: objects.get(pathname).length }; },
    async del(pathnames) {
      calls.push(['del', pathnames]);
      if (failDel) throw Object.assign(Error('del'), { code: 'del_failed' });
      for (const p of pathnames) objects.delete(p);
    },
  };
}

function sourceSet() {
  const payload = { schemaVersion: 1, dealerId: DEALER, workerAvatar: DEALER,
    clips: [{ videoId: '11111111-2222-4333-8444-555555555555', take: 'clip-11111111-2222-4333-8444-555555555555',
      sha256: 'a'.repeat(64), bytes: 100, fps: 24, frameCount: 120, width: 1080, height: 1920 }],
    rest: { videoId: '11111111-2222-4333-8444-555555555555', frame: 0 } };
  return { ...payload, sourceSetSha256: sha(JSON.stringify(payload)) };
}

test('the store id is read from the token without printing it', () => {
  assert.equal(storeIdOf(TOKEN), 'AbCdEf123456');
  assert.throws(() => storeIdOf('vercel_blob_client_x'), /blob_token_invalid/);
});

test('stage uploads the pool privately and scopes one GET and two exact no-overwrite PUTs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bank-blob-'));
  try {
    const pool = Buffer.from('pool-tar-bytes');
    writeFileSync(join(dir, 'pool.tar'), pool);
    writeFileSync(join(dir, '.env'), `BLOB_READ_WRITE_TOKEN=${TOKEN}\n`);
    const blob = fakeBlob();
    const out = await stage({ envFile: join(dir, '.env'), dealerId: DEALER, poolTar: join(dir, 'pool.tar'),
      poolSha256: sha(pool), poolBytes: pool.length, ttlSeconds: 900 }, { blob, now: () => 1_000, uuid: () => 'u-1' });
    assert.equal(out.staged.input, `croupier/media/dealers/${DEALER}/runtime/moving-bank-input/u-1/${sha(pool)}.tar`);
    assert.equal(out.upload.archive.pathname, `croupier/media/dealers/${DEALER}/runtime/moving-bank-prep/u-1/archive.bin`);
    assert.equal(out.upload.storeId, 'AbCdEf123456');
    const [, , putOptions] = blob.calls.find(([kind]) => kind === 'put');
    assert.deepEqual([putOptions.access, putOptions.allowOverwrite, putOptions.addRandomSuffix], ['private', false, false]);
    const issued = blob.calls.filter(([kind]) => kind === 'issue').map(([, pathname, o]) => [pathname, o.operations, o.validUntil]);
    assert.deepEqual(issued.map(([p, ops]) => [p.split('/').pop(), ops]), [[`${sha(pool)}.tar`, ['get']], ['archive.bin', ['put']], ['receipt.json', ['put']]]);
    assert.ok(issued.every(([, , until]) => until === 1_000 + (900 + 3600) * 1000));
    const puts = blob.calls.filter(([kind, , o]) => kind === 'presign' && o.operation === 'put').map(([, , o]) => o);
    assert.ok(puts.every((o) => o.allowOverwrite === false && o.addRandomSuffix === false && o.allowedContentTypes.length === 1));
    assert.ok(!JSON.stringify(out).includes(TOKEN));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('finish verifies the uploads, keeps the bank-folder form and writes a manifest the engine accepts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bank-blob-'));
  try {
    writeFileSync(join(dir, '.env'), `BLOB_READ_WRITE_TOKEN=${TOKEN}\n`);
    const blob = fakeBlob();
    const sources = sourceSet();
    const archive = Buffer.from('prepared-bank-tar');
    const receipt = Buffer.from(JSON.stringify({ status: 'prepared', dealerId: DEALER, workerAvatar: DEALER,
      sourceSetSha256: sources.sourceSetSha256, avatarSha256: sha(archive), poolFrames: 120 }));
    const staged = { input: `croupier/media/dealers/${DEALER}/runtime/moving-bank-input/u/p.tar`,
      archive: `croupier/media/dealers/${DEALER}/runtime/moving-bank-prep/u/archive.bin`,
      receipt: `croupier/media/dealers/${DEALER}/runtime/moving-bank-prep/u/receipt.json` };
    for (const [p, b] of [[staged.input, Buffer.from('x')], [staged.archive, archive], [staged.receipt, receipt]]) blob.objects.set(p, b);
    const base = { envFile: join(dir, '.env'), dealerId: DEALER, staged, archiveSha256: sha(archive), archiveBytes: archive.length,
      receiptSha256: sha(receipt), receiptBytes: receipt.length, sourceSet: sources, archiveFile: join(dir, 'bank.tar') };
    const validators = { validateMovingBankArtifacts, validateMovingSpeechSourceSet };
    await assert.rejects(finish({ ...base, archiveSha256: 'f'.repeat(64) }, { blob, validators }), /uploaded_receipt_invalid/);
    await assert.rejects(finish({ ...base, receiptBytes: receipt.length + 1 }, { blob, validators }), /uploaded_receipt_changed/);
    assert.equal(blob.calls.filter(([kind]) => kind === 'put').length, 0);
    const result = await finish(base, { blob, validators, uuid: () => '0f0e0d0c-0b0a-4908-8706-050403020100' });
    const folder = `croupier/media/dealers/${DEALER}/runtime/moving-bank/0f0e0d0c-0b0a-4908-8706-050403020100/`;
    assert.equal(result.record.pathname, `${folder}${result.manifestSha256}.json`);
    const manifest = JSON.parse(blob.objects.get(result.record.pathname));
    validateMovingBankArtifacts(manifest);
    assert.equal(manifest.archive.pathname, `${folder}${sha(archive)}.bin`);
    // The archive is streamed to the caller's file; the local bank itself is written by Python after this answer.
    assert.deepEqual(readFileSync(join(dir, 'bank.tar')), archive);
    assert.ok(![staged.input, staged.archive, staged.receipt].some((p) => blob.objects.has(p)));
    assert.deepEqual(result.leftovers, []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

function finishCase(dir, blob) {
  writeFileSync(join(dir, '.env'), `BLOB_READ_WRITE_TOKEN=${TOKEN}\n`);
  const sources = sourceSet();
  const archive = Buffer.from('prepared-bank-tar');
  const receipt = Buffer.from(JSON.stringify({ status: 'prepared', dealerId: DEALER, workerAvatar: DEALER,
    sourceSetSha256: sources.sourceSetSha256, avatarSha256: sha(archive), poolFrames: 120 }));
  const staged = { input: `croupier/media/dealers/${DEALER}/runtime/moving-bank-input/u/p.tar`,
    archive: `croupier/media/dealers/${DEALER}/runtime/moving-bank-prep/u/archive.bin`,
    receipt: `croupier/media/dealers/${DEALER}/runtime/moving-bank-prep/u/receipt.json` };
  for (const [p, b] of [[staged.input, Buffer.from('x')], [staged.archive, archive], [staged.receipt, receipt]]) blob.objects.set(p, b);
  return { staged, input: { envFile: join(dir, '.env'), dealerId: DEALER, staged, archiveSha256: sha(archive),
    archiveBytes: archive.length, receiptSha256: sha(receipt), receiptBytes: receipt.length, sourceSet: sources,
    archiveFile: join(dir, 'bank.tar') } };
}

const validators = { validateMovingBankArtifacts, validateMovingSpeechSourceSet };

test('a failed delete after the manifest is stored is reported, not a failed bank', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bank-blob-'));
  try {
    const blob = fakeBlob({ failDel: true });
    const { staged, input } = finishCase(dir, blob);
    const result = await finish(input, { blob, validators });
    assert.ok(blob.objects.has(result.record.pathname));
    assert.deepEqual(result.leftovers, [staged.archive, staged.receipt, staged.input]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a failed copy before the manifest removes its copies and the archive file, and writes no manifest', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bank-blob-'));
  try {
    const blob = fakeBlob({ failCopy: 2 });
    const { input } = finishCase(dir, blob);
    await assert.rejects(finish(input, { blob, validators, uuid: () => '0f0e0d0c-0b0a-4908-8706-050403020100' }), /copy/);
    assert.equal(blob.calls.filter(([kind]) => kind === 'put').length, 0);
    assert.ok(![...blob.objects.keys()].some((p) => p.includes('/runtime/moving-bank/')));
    assert.equal(existsSync(join(dir, 'bank.tar')), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a changed archive leaves no local file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bank-blob-'));
  try {
    const blob = fakeBlob();
    const { staged, input } = finishCase(dir, blob);
    blob.objects.set(staged.archive, Buffer.from('prepared-bank-taX'));
    await assert.rejects(finish(input, { blob, validators }), /uploaded_archive_changed/);
    assert.equal(existsSync(join(dir, 'bank.tar')), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('cleanup checks the dealer id and only deletes the temporary prefixes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bank-blob-'));
  try {
    writeFileSync(join(dir, '.env'), `BLOB_READ_WRITE_TOKEN=${TOKEN}\n`);
    const blob = fakeBlob();
    const envFile = join(dir, '.env');
    await assert.rejects(cleanup({ envFile, dealerId: '../x', pathnames: [] }, { blob }), /cleanup_input_invalid/);
    await assert.rejects(cleanup({ envFile, dealerId: undefined, pathnames: [] }, { blob }), /cleanup_input_invalid/);
    const runtime = `croupier/media/dealers/${DEALER}/runtime/`;
    const out = await cleanup({ envFile, dealerId: DEALER, pathnames: [`${runtime}moving-bank-input/u/p.tar`,
      `${runtime}moving-bank-prep/u/archive.bin`, `${runtime}moving-bank/u/m.json`] }, { blob });
    assert.equal(out.deleted, 2);
    assert.ok(!blob.calls.find(([kind]) => kind === 'del')[1].some((p) => p.includes('/moving-bank/')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a large pool is streamed (multipart) and a failed stage deletes the uploaded pool again', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bank-blob-'));
  try {
    const pool = Buffer.alloc(6 * 1024 * 1024, 7);
    writeFileSync(join(dir, 'pool.tar'), pool);
    writeFileSync(join(dir, '.env'), `BLOB_READ_WRITE_TOKEN=${TOKEN}\n`);
    const input = { envFile: join(dir, '.env'), dealerId: DEALER, poolTar: join(dir, 'pool.tar'),
      poolSha256: sha(pool), poolBytes: pool.length, ttlSeconds: 900 };
    const blob = fakeBlob();
    const out = await stage(input, { blob, uuid: () => 'u-2' });
    const [, , putOptions] = blob.calls.find(([kind]) => kind === 'put');
    assert.equal(putOptions.multipart, true);
    assert.deepEqual(blob.objects.get(out.staged.input), pool);
    const failing = fakeBlob({ failPresign: true });
    await assert.rejects(stage(input, { blob: failing, uuid: () => 'u-3' }), /presign/);
    assert.equal(failing.objects.size, 0);
    assert.deepEqual(failing.calls.find(([kind]) => kind === 'del')[1], [`croupier/media/dealers/${DEALER}/runtime/moving-bank-input/u-3/${sha(pool)}.tar`]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
