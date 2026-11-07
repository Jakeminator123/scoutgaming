// /api/export: path traversal i fil-routen, Range, lokal-skyddet och kontrollen av POST-kroppen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportFilePath, resolveExportFile } from '../lib/export/files.mjs';
import { handleExportFile, handleExportJob, handleStartExport, studioPort } from '../lib/export/routes.mjs';
import { JOB_ID, exportCommand, newExportJobId, validateExportRequest } from '../lib/export/jobs.mjs';

const LOCAL = { host: '127.0.0.1:64690', 'x-forwarded-for': '127.0.0.1' };
const get = (headers = {}) => new Request('http://127.0.0.1:64690/api/export/files/x', { headers: { ...LOCAL, ...headers } });

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'video-studio-export-'));
  await mkdir(join(root, 'workspace', 'exports', '2026-11-05'), { recursive: true });
  await mkdir(join(root, 'workspace', 'exports', 'lobbymedia', 'palma-man'), { recursive: true });
  await mkdir(join(root, 'workspace', 'exports', 'logs'), { recursive: true });
  await mkdir(join(root, 'workspace', 'media'), { recursive: true });
  await writeFile(join(root, 'workspace', 'exports', '2026-11-05', 'scen-010203.mp4'), Buffer.from('0123456789'));
  await writeFile(join(root, 'workspace', 'exports', '2026-11-05', 'scen-010203.json'), '{}\n');
  await writeFile(join(root, 'workspace', 'exports', '2026-11-05', 'scen-020304.mp4.part.mp4'), 'halv');
  await writeFile(join(root, 'workspace', 'exports', 'lobbymedia', 'palma-man', 'lobbybild.jpg'), Buffer.from([0xff, 0xd8, 0xff]));
  await writeFile(join(root, 'workspace', 'exports', 'logs', 'next.log'), 'C:/sökvägar');
  await writeFile(join(root, 'workspace', 'media', 'index.json'), '{}');
  await writeFile(join(root, 'studio.local.json'), '{"tools":{}}');
  return root;
}

test('fil-routens sökvägar: bara kända mappar och filtyper, aldrig utanför workspace/exports', async () => {
  const root = await fixture();
  try {
    assert.ok(exportFilePath(root, ['2026-11-05', 'scen-010203.mp4']));
    assert.ok(exportFilePath(root, ['lobbymedia', 'palma-man', 'lobbybild.jpg']));
    const refused = [
      ['..', 'studio.local.json'], ['2026-11-05', '..', '..', 'studio.local.json'], ['..', '..', 'package.json'],
      ['2026-11-05', '..\\..\\studio.local.json'], ['2026-11-05\\..\\..', 'studio.local.json'], ['%2e%2e', 'x.json'],
      ['media', 'index.json'], ['logs', 'next.log'], ['2026-11-05', '.hidden.json'], ['2026-11-05', 'scen.exe'],
      ['2026-11-05', 'scen-020304.mp4.part.mp4'], ['2026-11-05', 'a.json.tmp'], ['C:', 'Windows', 'win.ini'], ['/etc', 'passwd.json'],
      ['2026-11-05'], [], ['2026-11-05', 'a/b.json'], ['2026-11-05', 'a\0.json'], 'string', null,
    ];
    for (const segments of refused) assert.equal(exportFilePath(root, segments), null, JSON.stringify(segments));
    assert.equal(await resolveExportFile(root, ['2026-11-05', 'saknas.mp4']), null);
    assert.equal((await resolveExportFile(root, ['2026-11-05', 'scen-010203.mp4'])).size, 10);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('fil-routen svarar med rätt typ, Range och 404 för allt utanför', async () => {
  const root = await fixture();
  try {
    const ok = await handleExportFile(get(), ['2026-11-05', 'scen-010203.mp4'], { root });
    assert.equal(ok.status, 200); assert.equal(ok.headers.get('content-type'), 'video/mp4'); assert.equal(ok.headers.get('accept-ranges'), 'bytes');
    assert.equal(await ok.text(), '0123456789');
    const part = await handleExportFile(get({ range: 'bytes=2-5' }), ['2026-11-05', 'scen-010203.mp4'], { root });
    assert.equal(part.status, 206); assert.equal(part.headers.get('content-range'), 'bytes 2-5/10'); assert.equal(await part.text(), '2345');
    const tail = await handleExportFile(get({ range: 'bytes=-3' }), ['2026-11-05', 'scen-010203.mp4'], { root });
    assert.equal(await tail.text(), '789');
    const bad = await handleExportFile(get({ range: 'bytes=20-30' }), ['2026-11-05', 'scen-010203.mp4'], { root });
    assert.equal(bad.status, 416); assert.equal(bad.headers.get('content-range'), 'bytes */10');
    const head = await handleExportFile(get(), ['2026-11-05', 'scen-010203.mp4'], { root, head: true });
    assert.equal(head.status, 200); assert.equal(head.headers.get('content-length'), '10'); assert.equal(await head.text(), '');
    const json = await handleExportFile(get(), ['2026-11-05', 'scen-010203.json'], { root });
    assert.match(json.headers.get('content-type'), /^application\/json/);
    for (const segments of [['..', 'studio.local.json'], ['2026-11-05', '..', '..', 'studio.local.json'], ['logs', 'next.log'], ['media', 'index.json']]) {
      assert.equal((await handleExportFile(get(), segments, { root })).status, 404, segments.join('/'));
    }
    const remote = await handleExportFile(new Request('http://127.0.0.1:64690/x', { headers: { host: 'evil.example', 'x-forwarded-for': '127.0.0.1' } }), ['2026-11-05', 'scen-010203.mp4'], { root });
    assert.equal(remote.status, 403);
    const forwarded = await handleExportFile(new Request('http://127.0.0.1:64690/x', { headers: { host: '127.0.0.1:64690', 'x-forwarded-for': '10.0.0.5' } }), ['2026-11-05', 'scen-010203.mp4'], { root });
    assert.equal(forwarded.status, 403);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('POST /api/export: bara lokalt, JSON och en giltig kropp; porten kommer ur Host', async () => {
  const calls = [];
  const start = async options => { calls.push(options); return { id: 'exp-20261105-010203-abcdef', status: 'running' }; };
  const post = (body, headers = {}) => new Request('http://127.0.0.1:64690/api/export', { method: 'POST', headers: { ...LOCAL, 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const ok = await handleStartExport(post({ scene: 'palma-man-boden', view: 'desktop', from: 1, to: '48f', half: true, lobbyMedia: true }), { root: '/admin-app', start });
  assert.equal(ok.status, 202);
  assert.equal(calls[0].port, 64690);
  assert.deepEqual(calls[0].request, { scene: 'palma-man-boden', view: 'desktop', from: '1', to: '48f', half: true, lobbyMedia: true, environmentStill: null });
  assert.equal((await handleStartExport(post({ scene: 'palma-man-boden' }, { origin: 'https://evil.example' }), { root: '/admin-app', start })).status, 403);
  assert.equal((await handleStartExport(post({ scene: 'palma-man-boden' }, { 'sec-fetch-site': 'cross-site' }), { root: '/admin-app', start })).status, 403);
  assert.equal((await handleStartExport(post('scene=x', { 'content-type': 'text/plain' }), { root: '/admin-app', start })).status, 415);
  assert.equal((await handleStartExport(post('{nej'), { root: '/admin-app', start })).status, 400);
  assert.equal((await handleStartExport(post('x'.repeat(20000)), { root: '/admin-app', start })).status, 413);
  for (const body of [{ scene: '../x' }, { scene: 'a', view: 'tv' }, { scene: 'a', from: 'abc' }, { scene: 'a', half: 'ja' }, { scene: 'a', extra: 1 }, { scene: 'a', environmentStill: -1 }, []]) {
    const response = await handleStartExport(post(body), { root: '/admin-app', start });
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  assert.equal(calls.length, 1, 'inget ogiltigt jobb startades');
  assert.equal(studioPort(new Request('http://x/', { headers: { host: '127.0.0.1:64692' } })), 64692);
});

test('jobb-id och barnprocessens argument', async () => {
  const id = newExportJobId(new Date(2026, 10, 5, 1, 2, 3), () => 'abcdef');
  assert.equal(id, 'exp-20261105-010203-abcdef'); assert.ok(JOB_ID.test(id));
  for (const bad of ['../x', 'exp-2026-x', 'exp-20261105-010203-ABCDEF']) assert.equal(JOB_ID.test(bad), false);
  const request = validateExportRequest({ scene: 'palma-man-boden', view: 'mobile', from: '300f', to: 20, half: true, lobbyMedia: true, environmentStill: 2.5 });
  assert.deepEqual(exportCommand(request, { port: 64690 }),
    ['--scene', 'palma-man-boden', '--port', '64690', '--json-progress', '--view', 'mobile', '--from', '300f', '--to', '20', '--half', '--lobby-media', '--env-still', '2.5']);
  assert.deepEqual(exportCommand(validateExportRequest({ scene: 'a' }), { port: 1 }), ['--scene', 'a', '--port', '1', '--json-progress']);
  const local = new Request('http://127.0.0.1:64690/api/export/x', { headers: LOCAL });
  assert.equal((await handleExportJob(local, '..%2Fx', { root: '/admin-app' })).status, 400);
  assert.equal((await handleExportJob(local, 'exp-20990101-000000-abcdef', { root: '/studio-finns-inte' })).status, 404);
});
