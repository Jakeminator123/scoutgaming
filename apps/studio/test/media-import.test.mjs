import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importMedia, imageSize, resolveSource } from '../scripts/import-media.mjs';
import { contentTypeFor, parseRange, resolveExistingMediaPath, resolveMediaPath } from '../lib/coordinates/media.mjs';

const sha = buffer => createHash('sha256').update(buffer).digest('hex');
function png(width, height) {
  const buffer = Buffer.alloc(33);
  buffer.writeUInt32BE(0x89504e47, 0); buffer.writeUInt32BE(0x0d0a1a0a, 4); buffer.writeUInt32BE(13, 8); buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(width, 16); buffer.writeUInt32BE(height, 20);
  return buffer;
}
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'studio-media-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, 'app'), source = join(root, 'source');
  mkdirSync(join(app, 'coordinates', 'tables'), { recursive: true }); mkdirSync(join(source, 'bord'), { recursive: true });
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'scoutgaming-studio' }));
  writeFileSync(join(app, 'studio.local.json'), JSON.stringify({ roots: { paow: source } }));
  return { root, app, source };
}

test('importen kopierar källan, kontrollerar sha256 och skriver index.json med mått', async t => {
  const { app, source } = fixture(t);
  const bytes = png(1920, 1404);
  writeFileSync(join(source, 'bord', 'gron.png'), bytes);
  writeFileSync(join(app, 'coordinates', 'tables', 'gron-v1.json'), JSON.stringify({ id: 'gron-v1', media: { source: 'paow:bord/gron.png', path: 'tables/gron-v1.png', sha256: sha(bytes) } }));
  const { index, problems } = await importMedia({ root: app, log: () => {} });
  assert.deepEqual(problems, []);
  const entry = index.files['tables/gron-v1.png'];
  assert.equal(entry.status, 'ok'); assert.equal(entry.width, 1920); assert.equal(entry.height, 1404); assert.equal(entry.bytes, bytes.length);
  assert.deepEqual(entry.coordinates, ['tables/gron-v1#media']);
  assert.deepEqual(readFileSync(join(app, 'workspace', 'media', 'tables', 'gron-v1.png')), bytes);
  assert.equal(JSON.parse(readFileSync(join(app, 'workspace', 'media', 'index.json'), 'utf8')).files['tables/gron-v1.png'].status, 'ok');
});

test('fel sha256, saknad källa och en post utan källa syns i index', async t => {
  const { app, source } = fixture(t);
  writeFileSync(join(source, 'bord', 'rod.png'), png(10, 10));
  writeFileSync(join(app, 'coordinates', 'tables', 'rod-v1.json'), JSON.stringify({ media: { source: 'paow:bord/rod.png', path: 'tables/rod-v1.png', sha256: 'b'.repeat(64) } }));
  writeFileSync(join(app, 'coordinates', 'tables', 'borta-v1.json'), JSON.stringify({ media: { source: 'paow:bord/borta.png', path: 'tables/borta-v1.png', sha256: 'c'.repeat(64) } }));
  writeFileSync(join(app, 'coordinates', 'tables', 'runway-v1.json'), JSON.stringify({ media: { path: 'tables/runway-v1.png', sha256: 'd'.repeat(64) } }));
  const { index } = await importMedia({ root: app, log: () => {} });
  assert.equal(index.files['tables/rod-v1.png'].status, 'sha-mismatch');
  assert.equal(index.files['tables/borta-v1.png'].status, 'source-missing');
  assert.equal(index.files['tables/runway-v1.png'].status, 'missing');
});

test('två filer med samma sökväg men olika sha256 rapporteras', async t => {
  const { app, source } = fixture(t);
  const bytes = png(4, 4); writeFileSync(join(source, 'bord', 'a.png'), bytes);
  for (const [id, hash] of [['a-v1', sha(bytes)], ['b-v1', 'e'.repeat(64)]]) writeFileSync(join(app, 'coordinates', 'tables', `${id}.json`), JSON.stringify({ media: { source: 'paow:bord/a.png', path: 'tables/a.png', sha256: hash } }));
  const { problems } = await importMedia({ root: app, log: () => {} });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /annan sha256/);
});

test('källor stannar i sin rot', t => {
  const { source } = fixture(t);
  assert.equal(resolveSource('paow:bord/a.png', { paow: source }), join(source, 'bord', 'a.png'));
  assert.throws(() => resolveSource('paow:../x', { paow: source }), /Ogiltig källa/);
  assert.throws(() => resolveSource('okand:a.png', { paow: source }), /saknas i studio.local.json/);
});

test('mediasökvägar skyddas mot path traversal', async t => {
  const { app } = fixture(t);
  mkdirSync(join(app, 'workspace', 'media', 'tables'), { recursive: true });
  writeFileSync(join(app, 'workspace', 'media', 'tables', 'ok.png'), png(1, 1));
  assert.ok(resolveMediaPath('tables/ok.png', { root: app }).endsWith(join('workspace', 'media', 'tables', 'ok.png')));
  for (const path of ['../package.json', 'tables/../../package.json', '/etc/passwd', 'tables\\ok.png', 'C:/Windows/win.ini', '..', '', 'tables/%2e%2e/x']) {
    assert.equal(resolveMediaPath(path, { root: app }), null, path);
  }
  assert.ok(await resolveExistingMediaPath('tables/ok.png', { root: app }));
  assert.equal(await resolveExistingMediaPath('tables/none.png', { root: app }), null);
});

test('mediasökvägar skyddas mot path traversal via länk', async t => {
  const { app, root } = fixture(t);
  mkdirSync(join(app, 'workspace', 'media', 'tables'), { recursive: true });
  writeFileSync(join(root, 'secret.txt'), 'hemligt');
  try {
    symlinkSync(join(root, 'secret.txt'), join(app, 'workspace', 'media', 'tables', 'link.png'));
  } catch (error) {
    // Windows utan utvecklarläge eller admin nekar symlänkar; där syns fallet som överhoppat. Överallt annars fäller felet provet.
    if (process.platform === 'win32' && error.code === 'EPERM') return t.skip('Windows nekar symlänk (EPERM): länkfallet prövas i CI på Linux');
    throw error;
  }
  assert.equal(await resolveExistingMediaPath('tables/link.png', { root: app }), null);
});

test('Range-huvudet tolkas för ett intervall, och Content-Type följer filändelsen', () => {
  assert.equal(parseRange(null, 100), null);
  assert.deepEqual(parseRange('bytes=0-9', 100), { start: 0, end: 9 });
  assert.deepEqual(parseRange('bytes=90-', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=50-500', 100), { start: 50, end: 99 });
  for (const header of ['bytes=100-', 'bytes=9-0', 'items=0-1', 'bytes=-', 'bytes=0-1,4-5', 'bytes=-0']) assert.equal(parseRange(header, 100), 'invalid', header);
  assert.equal(contentTypeFor('a/b.mp4'), 'video/mp4');
  assert.equal(contentTypeFor('a/b.WEBP'), 'image/webp');
  assert.equal(contentTypeFor('a/b.gltf.json'), 'application/json');
  assert.equal(contentTypeFor('a/b.exe'), 'application/octet-stream');
  assert.equal(contentTypeFor('a/b.SVG'), 'application/octet-stream', 'en SVG från studions origin kan bära skript');
});

test('bildmått läses ur PNG- och WebP-huvuden', () => {
  assert.deepEqual(imageSize(png(2048, 768)), { width: 2048, height: 768 });
  const vp8x = Buffer.alloc(30); vp8x.write('RIFF', 0, 'ascii'); vp8x.write('WEBP', 8, 'ascii'); vp8x.write('VP8X', 12, 'ascii');
  vp8x.writeUIntLE(1919, 24, 3); vp8x.writeUIntLE(1079, 27, 3);
  assert.deepEqual(imageSize(vp8x), { width: 1920, height: 1080 });
  assert.equal(imageSize(Buffer.from('nope')), null);
});
