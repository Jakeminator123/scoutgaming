import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, writeFile, rm, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {copyLobbyPublicAssets} from '../../client/lobby-public-assets.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'lobby-public-assets-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const source = join(root, 'source'), output = join(root, 'build');
  const put = async (path, bytes) => { await mkdir(dirname(path), {recursive: true}); await writeFile(path, bytes); };
  await put(join(source, 'images/dealers/remaining.jpg'), 'remaining portrait');
  await put(join(output, 'app.js'), 'current application');
  return {root, source, output, put};
}

test('repeated lobby builds remove retired media while preserving current portraits and generated code', async t => {
  const {source, output, put} = await fixture(t);
  await put(join(output, 'images/retired.png'), 'obsolete image');
  await put(join(output, 'videos/retired.mp4'), 'obsolete video');
  await copyLobbyPublicAssets(source, output);
  assert.equal(await readFile(join(output, 'images/dealers/remaining.jpg'), 'utf8'), 'remaining portrait');
  assert.equal(await readFile(join(output, 'app.js'), 'utf8'), 'current application');
  for (const path of ['images/retired.png', 'videos/retired.mp4']) await assert.rejects(readFile(join(output, path)), {code: 'ENOENT'});
  await rm(join(source, 'images/dealers/remaining.jpg'));
  await put(join(source, 'images/dealers/current.jpg'), 'current portrait');
  await copyLobbyPublicAssets(source, output);
  await assert.rejects(readFile(join(output, 'images/dealers/remaining.jpg')), {code: 'ENOENT'});
  assert.equal(await readFile(join(output, 'images/dealers/current.jpg'), 'utf8'), 'current portrait');
});

test('media cleanup removes a generated directory link without following it to other bytes', async t => {
  const {root, source, output, put} = await fixture(t);
  const shared = join(root, 'other-material');
  await put(join(shared, 'preserve.jpg'), 'other bytes');
  await symlink(shared, join(output, 'images'), process.platform === 'win32' ? 'junction' : 'dir');
  await copyLobbyPublicAssets(source, output);
  assert.equal(await readFile(join(shared, 'preserve.jpg'), 'utf8'), 'other bytes');
  assert.equal(await readFile(join(output, 'images/dealers/remaining.jpg'), 'utf8'), 'remaining portrait');
});

test('an overlapping source/build path is rejected before any source bytes can be deleted', async t => {
  const {root, source} = await fixture(t);
  for (const output of [source, root, join(source, 'nested-build')])
    await assert.rejects(copyLobbyPublicAssets(source, output), /must be separate/);
  assert.equal(await readFile(join(source, 'images/dealers/remaining.jpg'), 'utf8'), 'remaining portrait');
});

test('a linked build directory cannot redirect cleanup into other material', async t => {
  const {root, source, put} = await fixture(t);
  const other = join(root, 'other-material'), linked = join(root, 'linked-build');
  await put(join(other, 'surface/images/preserve.jpg'), 'other bytes');
  await symlink(other, linked, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(copyLobbyPublicAssets(source, join(linked, 'surface')), /must not traverse links/);
  assert.equal(await readFile(join(other, 'surface/images/preserve.jpg'), 'utf8'), 'other bytes');
});

test('without lobby public files a build only clears the old media copies', async t => {
  const {source, output, put} = await fixture(t);
  await put(join(output, 'images/dealers/marten.jpg'), 'retired portrait');
  await rm(source, {recursive: true, force: true});
  await copyLobbyPublicAssets(source, output);
  await assert.rejects(readFile(join(output, 'images/dealers/marten.jpg')), {code: 'ENOENT'});
  assert.equal(await readFile(join(output, 'app.js'), 'utf8'), 'current application');
});
