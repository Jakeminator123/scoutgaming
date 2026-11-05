import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync } from 'node:fs';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeRetiredClientTree } from '../../tools/prepare-design-preview.mjs';

test('a leftover client dependency tree is removed so Studio packages resolve; a client package keeps its tree', async () => {
  const client = await mkdtemp(join(tmpdir(), 'retired-client-'));
  const leftover = join(client, 'node_modules', 'esbuild', 'package.json');
  try {
    assert.equal(await removeRetiredClientTree(client), false, 'nothing to remove');
    await mkdir(join(client, 'node_modules', 'esbuild'), { recursive: true });
    await writeFile(leftover, '{}');
    await writeFile(join(client, 'build.mjs'), '');
    await writeFile(join(client, 'package.json'), '{}');
    assert.equal(await removeRetiredClientTree(client), false, 'a client manifest owns its tree');
    assert.ok(existsSync(leftover));
    await rm(join(client, 'package.json'));
    assert.equal(await removeRetiredClientTree(client, { removeRealTree: false }), false,
      'off a build host a real tree is only reported: it can be the target of other worktrees\' junctions');
    assert.ok(existsSync(leftover));
    assert.equal(await removeRetiredClientTree(client, { removeRealTree: true }), true);
    assert.equal(existsSync(join(client, 'node_modules')), false);
    assert.ok(existsSync(join(client, 'build.mjs')), 'client sources stay');
  } finally {
    await rm(client, { recursive: true, force: true });
  }
});

test('a leftover client tree that links to another checkout loses only the link, never the shared target', async () => {
  const base = await mkdtemp(join(tmpdir(), 'retired-client-link-'));
  const shared = join(base, 'shared-node_modules'), client = join(base, 'client');
  try {
    await mkdir(join(shared, 'esbuild'), { recursive: true });
    await writeFile(join(shared, 'esbuild', 'package.json'), '{}');
    await mkdir(client);
    // A junction on Windows (no privilege needed); an ordinary directory symlink elsewhere.
    await symlink(shared, join(client, 'node_modules'), 'junction');
    assert.equal(await removeRetiredClientTree(client, { removeRealTree: false }), true, 'a link is removed on any host');
    assert.equal(existsSync(join(client, 'node_modules')), false, 'the link is gone');
    assert.ok(existsSync(join(shared, 'esbuild', 'package.json')), 'the shared tree is untouched');
    // A dangling link (its target already deleted) is still found by lstat and removed.
    await symlink(shared, join(client, 'node_modules'), 'junction');
    await rm(shared, { recursive: true, force: true });
    assert.equal(await removeRetiredClientTree(client, { removeRealTree: false }), true, 'a dangling link is removed');
    assert.throws(() => lstatSync(join(client, 'node_modules')), { code: 'ENOENT' });
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
