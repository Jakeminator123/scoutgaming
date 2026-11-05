import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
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
    assert.equal(await removeRetiredClientTree(client), true);
    assert.equal(existsSync(join(client, 'node_modules')), false);
    assert.ok(existsSync(join(client, 'build.mjs')), 'client sources stay');
  } finally {
    await rm(client, { recursive: true, force: true });
  }
});
