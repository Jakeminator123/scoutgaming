import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEVIATION_CODES, MirrorError, REFUSAL_CODES, localPath, parseCommand, planObjects, runBlobMirror, tokenStore } from '../../tools/blob-mirror.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SECRET = 'fixtureSecretValueNeverPrinted';
const TOKEN = `vercel_blob_rw_Fixture1_${SECRET}`, OTHER_TOKEN = `vercel_blob_rw_Fixture2_${SECRET}`;
const HOST = 'https://fixture1.private.blob.vercel-storage.com';
const LIST = 'https://vercel.com/api/blob';
const RENDER = 'https://api.render.com/v1';
const RENDER_KEY = 'rnd_fixtureOnlyNotARealKey123';
const hash = data => createHash('sha256').update(data).digest('hex');
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const object = (pathname, text, extra = {}) => ({ pathname, body: Buffer.from(text), uploadedAt: '2026-11-01T10:00:00.000Z', ...extra });

// A fake Blob store: cursor pages of the listing and the object bytes, both behind the token.
function store(objects, { pageSize = 2, listing = null, download = null, relist = null } = {}) {
  const calls = { lists: 0, downloads: [], foreign: [], inFlight: 0, maxInFlight: 0 };
  const row = item => ({ pathname: item.pathname, url: item.url ?? `${HOST}/${item.pathname}`, downloadUrl: `${HOST}/${item.pathname}?download=1`,
    size: item.size ?? item.body.length, uploadedAt: item.uploadedAt, etag: `"${item.pathname.length}"` });
  const fetchImpl = async (url, options = {}) => {
    const auth = options.headers?.authorization;
    if (url.startsWith(LIST)) {
      calls.lists++;
      assert.equal(options.headers['x-api-version'], '12');
    calls.listHeaders = options.headers;
      if (listing) { const answer = listing(calls.lists, url); if (answer) return answer; }
      if (auth !== `Bearer ${TOKEN}`) return json({ error: { code: 'forbidden' } }, 403);
      const items = calls.lists > 1 && relist ? relist : objects;
      const start = Number(new URL(url).searchParams.get('cursor') ?? 0);
      const page = items.slice(start, start + pageSize), more = start + pageSize < items.length;
      return json({ blobs: page.map(row), hasMore: more, ...(more ? { cursor: String(start + pageSize) } : {}) });
    }
    if (url.startsWith(`${HOST}/`)) {
      const pathname = decodeURIComponent(url.slice(HOST.length + 1));
      calls.downloads.push(pathname);
      assert.equal(options.headers['accept-encoding'], 'identity');
      assert.equal(options.redirect, 'manual');
      calls.maxInFlight = Math.max(calls.maxInFlight, ++calls.inFlight);
      await new Promise(done => setTimeout(done, 5));
      calls.inFlight--;
      if (auth !== `Bearer ${TOKEN}`) return new Response('no', { status: 403 });
      if (download) { const answer = download(pathname); if (answer) return answer; }
      const item = objects.find(entry => entry.pathname === pathname);
      if (!item) return new Response('gone', { status: 404 });
      return new Response(item.body, { status: 200, headers: { 'content-length': String(item.body.length) } });
    }
    calls.foreign.push(url);
    return new Response('unexpected', { status: 500 });
  };
  return { fetchImpl, calls };
}

async function scratch(t) {
  const root = await mkdtemp(join(tmpdir(), 'blob-mirror-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

// Every deviation a run reports (mirror, --dry-run and --verify all print `avvikelse <code>:`) is a listed code.
const listedDeviation = line => { const code = /^avvikelse ([a-z_]+):/.exec(line)?.[1]; if (code) assert.ok(DEVIATION_CODES.includes(code), `unlisted deviation code ${code}`); };

function deps(fetchImpl, root, extra = {}) {
  const logs = [];
  return { logs, overrides: { fetchImpl, cwd: root, env: {}, sleep: async () => {}, log: line => { listedDeviation(line); logs.push(line); }, insideCheckout: async () => false,
    ignored: () => true, freeBytes: async () => null, ...extra } };
}

const mirrorArgs = (target, extra = []) => ['--env-file', 'env.local', '--token-env', 'FIXTURE_BLOB_TOKEN', '--expect-store', 'store_Fixture1', '--target', target, ...extra];
const receipt = async target => (await readFile(join(target, 'receipt.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
const summary = async target => JSON.parse(await readFile(join(target, 'summary.json'), 'utf8'));
const assertNoSecret = logs => assert.ok(logs.every(line => !line.includes(SECRET)), 'no output line may carry the token');

async function setup(t, objects, options) {
  const root = await scratch(t);
  await writeFile(join(root, 'env.local'), `FIXTURE_BLOB_TOKEN=${TOKEN}\n`);
  const world = store(objects, options);
  return { root, target: join(root, 'mirror'), world, ...deps(world.fetchImpl, root) };
}

test('mirrors every listed object with its SHA-256 and a clean summary', async t => {
  const objects = [object('a/one.txt', 'first'), object('a/b/two.bin', 'second object'), object('three.json', '{"x":1}'), object('empty/', '', { size: 0 }), object('a/four', 'x'.repeat(5000))];
  const { target, world, logs, overrides } = await setup(t, objects);
  assert.equal(await runBlobMirror(mirrorArgs('mirror'), overrides), 0);
  const rows = await receipt(target);
  assert.deepEqual(rows.map(row => row.pathname), [...objects.map(item => item.pathname)].sort());
  for (const item of objects.filter(entry => !entry.pathname.endsWith('/'))) {
    const row = rows.find(entry => entry.pathname === item.pathname);
    assert.equal(row.sha256, hash(item.body));
    assert.equal(row.size, item.body.length);
    assert.equal(row.path, `objects/${item.pathname}`);
    assert.equal(row.uploadedAt, item.uploadedAt);
    assert.deepEqual(await readFile(join(target, 'objects', ...item.pathname.split('/'))), item.body);
  }
  assert.equal(rows.find(row => row.pathname === 'empty/').folder, true);
  const result = await summary(target);
  assert.equal(result.ok, true);
  assert.deepEqual(result.deviations, []);
  assert.equal(result.listed.objects, objects.length);
  assert.equal(result.mirrored.objects, objects.length);
  assert.equal(result.listed.pages, 3);
  assert.deepEqual([result.mirrored.downloaded, result.mirrored.skipped, result.mirrored.folders], [objects.length - 1, 0, 1]);
  assert.equal(result.receiptSha256, hash(await readFile(join(target, 'receipt.jsonl'))));
  assert.equal(world.calls.downloads.length, objects.length - 1);
  assert.equal(world.calls.lists, 6, 'three pages, listed twice');
  assert.deepEqual(world.calls.foreign, []);
  assertNoSecret(logs);
  assert.ok(!JSON.stringify(result).includes(SECRET) && !(await readFile(join(target, 'receipt.jsonl'), 'utf8')).includes(SECRET));
});

test('a second run downloads nothing and a changed local file is fetched again', async t => {
  const objects = [object('a.txt', 'alpha'), object('b/c.txt', 'charlie'), object('d.txt', 'delta')];
  const { target, world, overrides } = await setup(t, objects);
  assert.equal(await runBlobMirror(mirrorArgs('mirror'), overrides), 0);
  world.calls.downloads.length = 0;
  assert.equal(await runBlobMirror(mirrorArgs('mirror'), overrides), 0);
  assert.deepEqual(world.calls.downloads, []);
  assert.equal((await summary(target)).mirrored.skipped, objects.length);
  await writeFile(join(target, 'objects', 'b', 'c.txt'), 'CHARLIE');
  assert.equal(await runBlobMirror(mirrorArgs('mirror'), overrides), 0);
  assert.deepEqual(world.calls.downloads, ['b/c.txt']);
  assert.equal(await readFile(join(target, 'objects', 'b', 'c.txt'), 'utf8'), 'charlie');
});

test('a rejected download stops the run and the next run resumes from the journal', async t => {
  const objects = ['a', 'b', 'c', 'd'].map(name => object(`${name}.txt`, name.repeat(10)));
  let reject = true;
  const { target, world, logs, overrides } = await setup(t, objects, { download: pathname => reject && pathname === 'c.txt' ? new Response('no', { status: 401 }) : null });
  await assert.rejects(runBlobMirror(mirrorArgs('mirror', ['--concurrency', '1']), overrides), error => error instanceof MirrorError && error.code === 'blob_unauthorized');
  assert.ok(!existsSync(join(target, 'summary.json')));
  assert.ok(!existsSync(join(target, 'objects', 'c.txt')) && !existsSync(join(target, '.partial', `${hash('objects/c.txt')}.part`)));
  reject = false;
  world.calls.downloads.length = 0;
  assert.equal(await runBlobMirror(mirrorArgs('mirror', ['--concurrency', '1']), overrides), 0);
  assert.deepEqual(world.calls.downloads, ['c.txt', 'd.txt']);
  assert.equal((await receipt(target)).length, objects.length);
  assertNoSecret(logs);
});

test('--dry-run lists and counts and writes nothing', async t => {
  const objects = [object('a.txt', 'alpha'), object('b.txt', 'bravo'), object('c.txt', 'charlie')];
  const { target, world, logs, overrides } = await setup(t, objects);
  assert.equal(await runBlobMirror(mirrorArgs('mirror', ['--dry-run']), overrides), 0);
  assert.ok(!existsSync(target));
  assert.deepEqual(world.calls.downloads, []);
  const report = JSON.parse(logs.at(-1));
  assert.equal(report.dryRun, true);
  assert.deepEqual(report.listed, { objects: 3, bytes: 17, pages: 2 });
  assertNoSecret(logs);
});

test('a refused token, another store, a repeated cursor and hasMore without a cursor stop the run', async t => {
  const objects = [object('a.txt', 'alpha'), object('b.txt', 'bravo'), object('c.txt', 'charlie')];
  const refused = async (options, code, args = mirrorArgs('mirror')) => {
    const { overrides, logs } = await setup(t, objects, options);
    await assert.rejects(runBlobMirror(args, overrides), error => error instanceof MirrorError && error.code === code);
    assertNoSecret(logs);
  };
  await refused({ listing: () => json({ error: { code: 'forbidden' } }, 401) }, 'blob_unauthorized');
  await refused({ listing: () => json({ blobs: [], hasMore: true, cursor: 'same' }) }, 'listing_cursor_repeated');
  await refused({ listing: () => json({ blobs: [], hasMore: true }) }, 'listing_incomplete');
  await refused({ listing: () => json({ blobs: [{ pathname: 'a.txt' }], hasMore: false }) }, 'listing_unreadable');
  const { root, world, overrides } = await setup(t, objects);
  await writeFile(join(root, 'other.env'), `FIXTURE_BLOB_TOKEN=${OTHER_TOKEN}\n`);
  await assert.rejects(runBlobMirror(['--env-file', 'other.env', '--token-env', 'FIXTURE_BLOB_TOKEN', '--expect-store', 'store_Fixture1', '--target', 'mirror'], overrides),
    error => error.code === 'token_other_store');
  await assert.rejects(runBlobMirror(['--env-file', 'env.local', '--token-env', 'MISSING_TOKEN', '--expect-store', 'store_Fixture1', '--target', 'mirror'], overrides),
    error => error.code === 'token_missing');
  assert.equal(world.calls.lists, 0, 'no request before the token is proven to be the store\'s');
});

test('a short or mislabelled download is a deviation and leaves no file', async t => {
  const objects = [object('a.txt', 'alpha'), object('short.bin', 'complete body'), object('label.bin', 'labelled')];
  const { target, overrides } = await setup(t, objects, { download: pathname =>
    pathname === 'short.bin' ? new Response('comp', { status: 200 }) :
      pathname === 'label.bin' ? new Response('labelled', { status: 200, headers: { 'content-length': '3' } }) : null });
  assert.equal(await runBlobMirror(mirrorArgs('mirror'), overrides), 1);
  const result = await summary(target);
  assert.equal(result.ok, false);
  assert.deepEqual(result.deviations.map(item => [item.code, item.pathname]).sort(), [['download_size_mismatch', 'label.bin'], ['download_size_mismatch', 'short.bin']]);
  assert.deepEqual(await readdir(join(target, 'objects')), ['a.txt']);
  assert.deepEqual((await receipt(target)).map(row => row.pathname), ['a.txt']);
});

test('a compressed transfer is judged by its decoded bytes', async t => {
  const objects = [object('page.json', '{"compressible":true}')];
  const { target, overrides } = await setup(t, objects, { download: () =>
    new Response('{"compressible":true}', { status: 200, headers: { 'content-encoding': 'gzip', 'content-length': '7' } }) });
  assert.equal(await runBlobMirror(mirrorArgs('mirror'), overrides), 0);
  assert.equal((await receipt(target))[0].sha256, hash(objects[0].body));
});

test('a local file error is that object\'s deviation and the rest of the store is still copied', async t => {
  const { root, target, overrides } = await setup(t, [object('c.txt', 'charlie')]);
  assert.equal(await runBlobMirror(mirrorArgs('mirror'), overrides), 0);
  await writeFile(join(target, 'objects', 'a'), 'a stray file where a folder is needed');
  const next = store([object('a/b.txt', 'now a folder'), object('c.txt', 'charlie')]);
  assert.equal(await runBlobMirror(mirrorArgs('mirror'), deps(next.fetchImpl, root).overrides), 1);
  const result = await summary(target);
  assert.deepEqual(result.deviations.map(item => [item.code, item.pathname ?? item.path]).sort(), [['untracked_file', 'objects/a'], ['write_failed', 'a/b.txt']]);
  assert.deepEqual((await receipt(target)).map(row => row.pathname), ['c.txt']);
  assert.ok(!existsSync(join(target, '.partial')));
});

test('the temporary download file is outside objects/, so an object named <x>.part is never overwritten', async t => {
  // Old behaviour: x was downloaded to objects/x.part, which is the object x.part, and renamed away.
  const objects = [object('x.part', 'the object x.part'), object('x', 'the object x'), object('d/y', 'y'), object('d/y.part', 'y.part')];
  const { target, overrides } = await setup(t, objects, { pageSize: 10 });
  const opened = [];
  const openFile = async path => { opened.push(path); return open(path, 'w'); };
  assert.equal(await runBlobMirror(mirrorArgs('mirror', ['--concurrency', '1']), { ...overrides, openFile }), 0);
  for (const item of objects) assert.deepEqual(await readFile(join(target, 'objects', ...item.pathname.split('/'))), item.body, item.pathname);
  assert.equal(opened.length, objects.length);
  assert.ok(opened.every(path => dirname(path) === join(target, '.partial')), 'every temporary file is in .partial/');
  assert.ok(!existsSync(join(target, '.partial')), 'the emptied .partial/ is removed');
  assert.equal(await runBlobMirror(['--verify', '--target', 'mirror'], overrides), 0);
  // A leftover in .partial/ (an interrupted run) is reported, not silently kept.
  await mkdir(join(target, '.partial'));
  await writeFile(join(target, '.partial', 'left.part'), 'half');
  assert.equal(await runBlobMirror(['--verify', '--target', 'mirror'], overrides), 1);
});

test('a local write error (ENOSPC) is write_failed at once, while an interrupted transfer is tried again', async t => {
  const objects = [object('a.txt', 'alpha'), object('full.bin', 'no room for this'), object('flaky.bin', 'second time lucky')];
  let flaky = 0;
  const { target, world, overrides } = await setup(t, objects, { download: pathname => {
    if (pathname !== 'flaky.bin' || flaky++) return null;
    return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('second')); controller.error(new Error('connection reset')); } }), { status: 200 });
  } });
  const pauses = [];
  const openFile = async path => {
    const handle = await open(path, 'w');
    if (path !== join(target, '.partial', `${hash('objects/full.bin')}.part`)) return handle;
    return { write: async () => { throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }); }, close: () => handle.close() };
  };
  assert.equal(await runBlobMirror(mirrorArgs('mirror', ['--concurrency', '1']), { ...overrides, openFile, sleep: async ms => { pauses.push(ms); } }), 1);
  const result = await summary(target);
  assert.deepEqual(result.deviations, [{ code: 'write_failed', pathname: 'full.bin', error: 'ENOSPC' }]);
  assert.deepEqual(world.calls.downloads.filter(name => name === 'full.bin'), ['full.bin'], 'a local write error is not retried');
  assert.deepEqual(world.calls.downloads.filter(name => name === 'flaky.bin'), ['flaky.bin', 'flaky.bin'], 'a broken transfer is retried');
  assert.deepEqual(pauses, [2000]);
  assert.deepEqual((await receipt(target)).map(row => row.pathname), ['a.txt', 'flaky.bin']);
  assert.equal(await readFile(join(target, 'objects', 'flaky.bin'), 'utf8'), 'second time lucky');
  assert.deepEqual(await readdir(join(target, 'objects')), ['a.txt', 'flaky.bin']);
  assert.ok(!existsSync(join(target, '.partial')));
});

test('a run that would drop receipt rows of objects the store no longer lists is refused and changes nothing', async t => {
  const objects = [object('a.txt', 'alpha'), object('b.txt', 'bravo'), object('c.txt', 'charlie')];
  const { root, target, overrides } = await setup(t, objects);
  assert.equal(await runBlobMirror(mirrorArgs('mirror'), overrides), 0);
  const before = { receipt: await readFile(join(target, 'receipt.jsonl')), summary: await readFile(join(target, 'summary.json')) };
  const smaller = store([objects[0], objects[1], object('new.txt', 'new')]);
  const { overrides: next } = deps(smaller.fetchImpl, root);
  for (const extra of [[], ['--dry-run']]) {
    await assert.rejects(runBlobMirror(mirrorArgs('mirror', extra), next), error => error instanceof MirrorError && error.code === 'receipt_would_shrink' &&
      error.detail.missing === 1 && error.detail.pathnames[0] === 'c.txt' && error.detail.hint.includes('--verify'));
  }
  assert.deepEqual(smaller.calls.downloads, []);
  assert.deepEqual(await readFile(join(target, 'receipt.jsonl')), before.receipt);
  assert.deepEqual(await readFile(join(target, 'summary.json')), before.summary);
  assert.ok(!existsSync(join(target, 'objects', 'new.txt')));
  assert.equal(await runBlobMirror(['--verify', '--target', 'mirror'], next), 0, 'the finished backup still verifies');
});

test('unsafe pathnames, foreign hosts and case collisions are deviations and are never written or sent the token', async t => {
  const objects = [object('ok.txt', 'fine'), object('../escape.txt', 'out'), object('dir/CON', 'reserved'), object('Dup.txt', 'one'), object('dup.txt', 'two'),
    object('away.txt', 'away', { url: 'https://elsewhere.invalid/away.txt' }), object('x', 'file'), object('x/y', 'inside')];
  const { root, target, world, overrides } = await setup(t, objects, { pageSize: 10 });
  assert.equal(await runBlobMirror(mirrorArgs('mirror'), overrides), 1);
  const codes = (await summary(target)).deviations.map(item => `${item.code} ${item.pathname}`).sort();
  assert.deepEqual(codes, ['pathname_case_collision dup.txt', 'pathname_conflict x', 'unexpected_host away.txt', 'unsafe_pathname ../escape.txt', 'unsafe_pathname dir/CON']);
  assert.deepEqual(world.calls.foreign, []);
  assert.ok(!existsSync(join(root, 'escape.txt')));
  assert.deepEqual(world.calls.downloads.sort(), ['Dup.txt', 'ok.txt', 'x/y']);
});

test('a store that changes while it is copied is reported', async t => {
  const objects = [object('a.txt', 'alpha'), object('b.txt', 'bravo')];
  const { target, overrides } = await setup(t, objects, { relist: [objects[0], object('b.txt', 'bravo', { uploadedAt: '2026-11-02T10:00:00.000Z' }), object('new.txt', 'new')] });
  assert.equal(await runBlobMirror(mirrorArgs('mirror'), overrides), 1);
  assert.deepEqual((await summary(target)).deviations.map(item => `${item.change} ${item.pathname}`).sort(), ['added new.txt', 'changed b.txt']);
});

test('--verify re-hashes the receipt and reports changed, missing and untracked files', async t => {
  const objects = [object('a.txt', 'alpha'), object('b/c.txt', 'charlie'), object('d.txt', 'delta')];
  const { target, overrides, logs } = await setup(t, objects);
  assert.equal(await runBlobMirror(mirrorArgs('mirror'), overrides), 0);
  assert.equal(await runBlobMirror(['--verify', '--target', 'mirror'], overrides), 0);
  await writeFile(join(target, 'objects', 'a.txt'), 'ALPHA');
  await rm(join(target, 'objects', 'd.txt'));
  await writeFile(join(target, 'objects', 'b', 'stray.txt'), 'stray');
  logs.length = 0;
  assert.equal(await runBlobMirror(['--verify', '--target', 'mirror'], overrides), 1);
  assert.deepEqual(logs.filter(line => line.startsWith('avvikelse')).sort(), ['avvikelse changed: a.txt', 'avvikelse missing: d.txt', 'avvikelse untracked_file: objects/b/stray.txt']);
  await writeFile(join(target, 'receipt.jsonl'), (await readFile(join(target, 'receipt.jsonl'), 'utf8')).replace('"b/c.txt"', '"b/C.txt"'));
  assert.equal(await runBlobMirror(['--verify', '--target', 'mirror'], overrides), 1);
  assert.ok(logs.some(line => line.startsWith('avvikelse receipt_changed')));
});

test('downloads stay within --concurrency', async t => {
  const objects = Array.from({ length: 9 }, (_, index) => object(`f${index}.txt`, `body ${index}`));
  const { world, overrides } = await setup(t, objects, { pageSize: 4 });
  assert.equal(await runBlobMirror(mirrorArgs('mirror', ['--concurrency', '2']), overrides), 0);
  assert.equal(world.calls.downloads.length, objects.length);
  assert.ok(world.calls.maxInFlight <= 2 && world.calls.maxInFlight >= 1);
});

test('the target must be empty, a mirror of the same store, outside any checkout and have room', async t => {
  const objects = [object('a.txt', 'alpha')];
  const { root, overrides } = await setup(t, objects);
  await mkdir(join(root, 'busy'));
  await writeFile(join(root, 'busy', 'note.txt'), 'someone else');
  await assert.rejects(runBlobMirror(mirrorArgs('busy'), overrides), error => error.code === 'target_not_empty');
  await mkdir(join(root, 'other'));
  await writeFile(join(root, 'other', 'mirror.json'), JSON.stringify({ schema: 'scoutgaming-blob-mirror/v1', store: 'store_Fixture2' }));
  await assert.rejects(runBlobMirror(mirrorArgs('other'), overrides), error => error.code === 'target_other_store');
  await assert.rejects(runBlobMirror(mirrorArgs('mirror'), { ...overrides, freeBytes: async () => 10 }), error => error.code === 'disk_space');
  const inside = join(REPO, '.cache', 'blob-mirror-refused');
  const { insideCheckout, ...real } = overrides;
  assert.equal(typeof insideCheckout, 'function');
  await assert.rejects(runBlobMirror(mirrorArgs(inside), real), error => error.code === 'target_inside_checkout');
  assert.ok(!existsSync(inside));
});

test('--save-token-from-render stores one Render variable in the env file without printing it', async t => {
  const root = await scratch(t);
  const envFile = join(root, '.env.local');
  await writeFile(envFile, `RENDER_API_KEY=${RENDER_KEY}\nOTHER=1`);
  let served = TOKEN;
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push(url);
    assert.equal(options.headers.Authorization, `Bearer ${RENDER_KEY}`);
    assert.ok(url.startsWith(`${RENDER}/services/srv-fixture/env-vars?limit=100`));
    return json([{ envVar: { key: 'CROUPIER_PUBLIC_ORIGIN', value: 'https://fixture.invalid' }, cursor: 'c1' }, { envVar: { key: 'BLOB_READ_WRITE_TOKEN', value: served }, cursor: 'c2' }]);
  };
  const { logs, overrides } = deps(fetchImpl, root);
  const args = (...extra) => ['--save-token-from-render', 'srv-fixture', '--env-file', '.env.local', '--token-env', 'FIXTURE_BLOB_TOKEN', '--expect-store', 'store_Fixture1', ...extra];
  assert.equal(await runBlobMirror(args(), overrides), 0);
  assert.equal(await readFile(envFile, 'utf8'), `RENDER_API_KEY=${RENDER_KEY}\nOTHER=1\nFIXTURE_BLOB_TOKEN=${TOKEN}\n`);
  assert.equal(await runBlobMirror(args(), overrides), 0);
  assert.match(logs.at(-1), /^oförändrad: FIXTURE_BLOB_TOKEN/);
  served = `vercel_blob_rw_Fixture1_${SECRET}Rotated`;
  await assert.rejects(runBlobMirror(args(), overrides), error => error.code === 'token_env_exists');
  assert.equal(await runBlobMirror(args('--replace'), overrides), 0);
  assert.equal(await readFile(envFile, 'utf8'), `RENDER_API_KEY=${RENDER_KEY}\nOTHER=1\nFIXTURE_BLOB_TOKEN=${served}\n`);
  served = OTHER_TOKEN;
  await assert.rejects(runBlobMirror(args('--replace'), overrides), error => error.code === 'token_other_store');
  served = 'not-a-token';
  await assert.rejects(runBlobMirror(args('--replace'), overrides), error => error.code === 'token_invalid');
  await assert.rejects(runBlobMirror(args(), { ...overrides, ignored: () => false }), error => error.code === 'env_file_not_ignored');
  // The real check: a tracked-looking file inside this checkout is refused before it is read.
  const { ignored, ...real } = overrides;
  assert.equal(typeof ignored, 'function');
  await assert.rejects(runBlobMirror(['--save-token-from-render', 'srv-fixture', '--env-file', join(REPO, 'blob-mirror-not-ignored.env.txt'), '--token-env', 'FIXTURE_BLOB_TOKEN', '--expect-store', 'store_Fixture1'], real),
    error => error.code === 'env_file_not_ignored');
  assertNoSecret(logs);
  assert.ok(requests.length >= 5);
});

const saveArgs = (...extra) => ['--save-token-from-render', 'srv-fixture', '--env-file', '.env.local', '--token-env', 'FIXTURE_BLOB_TOKEN', '--expect-store', 'store_Fixture1', ...extra];
const renderRows = value => [{ envVar: { key: 'OTHER', value: 'x' }, cursor: 'c1' }, { envVar: { key: 'BLOB_READ_WRITE_TOKEN', value }, cursor: 'c2' }];

test('--replace changes only the token line: blank lines above, the indent, export and CRLF stay', async t => {
  const root = await scratch(t);
  const envFile = join(root, '.env.local');
  const fresh = `vercel_blob_rw_Fixture1_${SECRET}Rotated`;
  const { logs, overrides } = deps(async () => json(renderRows(fresh)), root);
  const cases = [
    [`RENDER_API_KEY=${RENDER_KEY}\n\n\nexport FIXTURE_BLOB_TOKEN=${TOKEN}\nOTHER=1\n`, `RENDER_API_KEY=${RENDER_KEY}\n\n\nexport FIXTURE_BLOB_TOKEN=${fresh}\nOTHER=1\n`],
    [`RENDER_API_KEY=${RENDER_KEY}\r\n\r\n  FIXTURE_BLOB_TOKEN = ${TOKEN}\r\nOTHER=1\r\n`, `RENDER_API_KEY=${RENDER_KEY}\r\n\r\n  FIXTURE_BLOB_TOKEN=${fresh}\r\nOTHER=1\r\n`],
    [`RENDER_API_KEY=${RENDER_KEY}\nFIXTURE_BLOB_TOKEN=${TOKEN}`, `RENDER_API_KEY=${RENDER_KEY}\nFIXTURE_BLOB_TOKEN=${fresh}`],
  ];
  for (const [before, after] of cases) {
    await writeFile(envFile, before);
    assert.equal(await runBlobMirror(saveArgs('--replace'), overrides), 0);
    assert.equal(await readFile(envFile, 'utf8'), after, JSON.stringify(before.replaceAll(SECRET, '…')));
  }
  // A replacement that would also change another variable (here inside a quoted multi-line value) is refused.
  const quoted = `RENDER_API_KEY=${RENDER_KEY}\nNOTE="first\nFIXTURE_BLOB_TOKEN=inside\n"\nFIXTURE_BLOB_TOKEN=${TOKEN}\n`;
  await writeFile(envFile, quoted);
  await assert.rejects(runBlobMirror(saveArgs('--replace'), overrides), error => error.code === 'token_env_replace_unsafe');
  assert.equal(await readFile(envFile, 'utf8'), quoted);
  assertNoSecret(logs);
});

test('Render answers 429 and 5xx are tried again with backoff and every error body is cancelled unread', async t => {
  const root = await scratch(t);
  await writeFile(join(root, '.env.local'), `RENDER_API_KEY=${RENDER_KEY}\n`);
  const cancelled = [];
  const answer = (status, label, headers = {}) => new Response(new ReadableStream({ pull(controller) { controller.enqueue(new TextEncoder().encode('echo')); }, cancel() { cancelled.push(label); } }), { status, headers });
  const run = async script => {
    const pauses = [], seen = [];
    const fetchImpl = async () => { const next = script[seen.length]; seen.push(next); return typeof next === 'function' ? next() : next; };
    const { overrides } = deps(fetchImpl, root, { sleep: async ms => { pauses.push(ms); } });
    return { pauses, seen, result: runBlobMirror(saveArgs('--replace'), overrides) };
  };
  let attempt = await run([() => answer(429, '429a', { 'retry-after': '3' }), () => answer(503, '503'), () => json(renderRows(TOKEN))]);
  assert.equal(await attempt.result, 0);
  assert.deepEqual(attempt.pauses, [3000, 4000]);
  assert.deepEqual(cancelled.splice(0), ['429a', '503']);
  attempt = await run(Array.from({ length: 4 }, (_, index) => () => answer(429, `limit${index}`)));
  await assert.rejects(attempt.result, error => error.code === 'render_http_failed' && error.detail.status === 429);
  assert.equal(attempt.seen.length, 4, 'four attempts, then refused');
  assert.deepEqual(attempt.pauses, [2000, 4000, 8000]);
  assert.deepEqual(cancelled.splice(0), ['limit0', 'limit1', 'limit2', 'limit3']);
  attempt = await run([() => answer(404, 'missing')]);
  await assert.rejects(attempt.result, error => error.code === 'render_http_failed' && error.detail.status === 404);
  assert.equal(attempt.seen.length, 1);
  assert.deepEqual(cancelled.splice(0), ['missing']);
  attempt = await run([() => answer(401, 'denied')]);
  await assert.rejects(attempt.result, error => error.code === 'render_unauthorized');
  assert.deepEqual(cancelled.splice(0), ['denied']);
});

test('the env file and its .tmp sibling must both be ignored by Git', async t => {
  const root = await scratch(t);
  await writeFile(join(root, '.env.local'), `RENDER_API_KEY=${RENDER_KEY}\n`);
  const asked = [];
  const { overrides } = deps(async () => json(renderRows(TOKEN)), root);
  await assert.rejects(runBlobMirror(saveArgs(), { ...overrides, ignored: file => { asked.push(file); return !file.endsWith('.tmp'); } }),
    error => error.code === 'env_file_not_ignored' && error.detail.file === '.env.local.tmp');
  assert.deepEqual(asked, [join(root, '.env.local'), join(root, '.env.local.tmp')]);
  assert.ok(!(await readFile(join(root, '.env.local'), 'utf8')).includes('FIXTURE_BLOB_TOKEN'));
  // The real check in a real checkout: an ignore rule for the file alone leaves its .tmp committable.
  const checkout = join(root, 'checkout');
  await mkdir(checkout);
  assert.equal(spawnSync('git', ['init', '-q', checkout], { windowsHide: true }).status, 0);
  await writeFile(join(checkout, '.env.local'), `RENDER_API_KEY=${RENDER_KEY}\n`);
  const { ignored, ...real } = deps(async () => json(renderRows(TOKEN)), checkout).overrides;
  assert.equal(typeof ignored, 'function');
  await writeFile(join(checkout, '.gitignore'), '/.env.local\n');
  await assert.rejects(runBlobMirror(saveArgs(), real), error => error.code === 'env_file_not_ignored' && error.detail.file === '.env.local.tmp');
  await writeFile(join(checkout, '.gitignore'), '/.env.local.tmp\n');
  await assert.rejects(runBlobMirror(saveArgs(), real), error => error.code === 'env_file_not_ignored' && error.detail.file === '.env.local');
  await writeFile(join(checkout, '.gitignore'), '.env*\n');
  assert.equal(await runBlobMirror(saveArgs(), real), 0);
  assert.equal(await readFile(join(checkout, '.env.local'), 'utf8'), `RENDER_API_KEY=${RENDER_KEY}\nFIXTURE_BLOB_TOKEN=${TOKEN}\n`);
});

test('the storage guide names every refusal and deviation code of the tool', async () => {
  const guide = await readFile(join(REPO, 'docs', 'storage', 'BLOB-NEON.md'), 'utf8');
  const section = guide.slice(guide.indexOf('## Spegling av ett lager till återställningsmappen'));
  const mirrorSection = section.slice(0, section.indexOf('\n## ', 3));
  const codes = [...REFUSAL_CODES, ...DEVIATION_CODES];
  assert.equal(new Set(codes).size, codes.length, 'a code is either a refusal or a deviation');
  assert.deepEqual(codes.filter(code => !mirrorSection.includes(`\`${code}\``)), [], 'every code is in the guide section as `code`');
  // The lists are the tool's: a refusal outside them cannot be raised, and deps() checks every reported deviation.
  assert.throws(() => new MirrorError('unlisted_refusal'), /unlisted refusal code unlisted_refusal/);
});

test('arguments, pathnames and planning are strict', () => {
  for (const argv of [[], ['--verify'], ['--verify', '--target', 'x', '--dry-run'], ['--target', 'x', '--token-env', 'lower', '--expect-store', 'store_Fixture1'],
    ['--target', 'x', '--token-env', 'A', '--expect-store', 'Fixture1'], ['--target', 'x', '--token-env', 'A', '--expect-store', 'store_Fixture1', '--concurrency', '0'],
    ['--save-token-from-render', 'srv-fixture', '--token-env', 'A', '--expect-store', 'store_Fixture1'], ['--target', 'x', '--token-env', 'A', '--expect-store', 'store_Fixture1', 'extra']]) {
    assert.throws(() => parseCommand(argv), error => error.code === 'invalid_arguments', JSON.stringify(argv));
  }
  assert.deepEqual(parseCommand(['--verify', '--target', 'x']), { mode: 'verify', target: 'x' });
  assert.equal(parseCommand(mirrorArgs('x')).concurrency, 4);
  assert.equal(tokenStore(TOKEN), 'Fixture1');
  assert.equal(tokenStore('vercel_blob_rw_'), null);
  for (const bad of ['', '/abs', 'a\\b', 'a//b', './a', 'a/../b', 'C:/x', 'a/b:c', 'nul.txt', 'a/aux', 'trail.', 'space ', 'ctl\u0001']) assert.equal(localPath(bad), null, bad);
  assert.equal(localPath('a/b/c.mp4'), 'a/b/c.mp4');
  assert.equal(localPath('folder/'), 'folder');
  const plan = planObjects([{ pathname: 'a/b', url: `${HOST}/a/b`, size: 1 }, { pathname: 'a', url: `${HOST}/a`, size: 1 }, { pathname: 'p', url: 'http://fixture1.private.blob.vercel-storage.com/p', size: 1 },
    { pathname: 'f', url: `${HOST}/f`, size: 1 }, { pathname: 'f/', url: `${HOST}/f/`, size: 0 }, { pathname: 'F', url: `${HOST}/F`, size: 1 }, { pathname: 'm/', url: `${HOST}/m/`, size: 3 }], 'Fixture1');
  assert.deepEqual(plan.entries.map(entry => entry.path), ['objects/a/b', 'objects/f']);
  assert.deepEqual(plan.deviations.map(item => `${item.code} ${item.pathname}`).sort(),
    ['folder_marker_with_bytes m/', 'pathname_case_collision F', 'pathname_conflict a', 'pathname_conflict f/', 'unexpected_host p']);
});
