import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MEDIA_FAMILY_DEFINITIONS,
  validateLabVideoManifest,
  videoIdFromSha256,
} from '../../../../../packages/studio-registry/server/video-manifest.mjs';
import { syntheticPresentationManifest, writeSyntheticPresentationBank } from '../../../../../test/fixtures/presentation-bank.mjs';

test('the synthetic contract bank writes a valid, hash-stable v2 manifest', async t => {
  const root = await mkdtemp(join(tmpdir(), 'croupier-manifest-synthetic-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const written = await writeSyntheticPresentationBank(root);
  assert.deepEqual(written, syntheticPresentationManifest());
  assert.equal(written.families.length, MEDIA_FAMILY_DEFINITIONS.length);
  for (const item of written.items) {
    const bytes = await readFile(join(root, ...item.relativePath.split('/')));
    assert.equal(bytes.length, item.size, item.relativePath);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), item.sha256, item.relativePath);
    assert.equal(item.id, videoIdFromSha256(item.sha256));
  }
  assert.deepEqual(JSON.parse(await readFile(join(root, 'lab-video-manifest.json'), 'utf8')), validateLabVideoManifest(written));
});

test('unexpected MP4 roots and traversal paths are rejected', () => {
  const manifest = syntheticPresentationManifest();
  const rogue = structuredClone(manifest); rogue.items[0].relativePath = 'rogue.mp4';
  assert.throws(() => validateLabVideoManifest(rogue), /outside the allowed media roots/);
  const escaped = structuredClone(manifest); escaped.items[0].relativePath = '../outside.mp4';
  assert.throws(() => validateLabVideoManifest(escaped), /outside the allowed media roots/);
});

test('duplicate paths, IDs, hashes and exact family identities are rejected', () => {
  const manifest = syntheticPresentationManifest();
  const duplicatePath = structuredClone(manifest); duplicatePath.items[1].relativePath = duplicatePath.items[0].relativePath;
  assert.throws(() => validateLabVideoManifest(duplicatePath));
  const duplicateId = structuredClone(manifest); duplicateId.items[1].id = duplicateId.items[0].id;
  assert.throws(() => validateLabVideoManifest(duplicateId));
  const duplicateHash = structuredClone(manifest); duplicateHash.items[1].sha256 = duplicateHash.items[0].sha256;
  assert.throws(() => validateLabVideoManifest(duplicateHash));
  const duplicateFamily = structuredClone(manifest); duplicateFamily.families[1].id = duplicateFamily.families[0].id;
  assert.throws(() => validateLabVideoManifest(duplicateFamily));
});

test('schema file is valid JSON and describes strict v2 roots', async () => {
  const schema = JSON.parse(await readFile(new URL('../../../schemas/lab-video-manifest.schema.json', import.meta.url), 'utf8'));
  assert.equal(schema.properties.schemaVersion.const, 2);
  assert.equal(schema.additionalProperties, false);
  assert.equal(schema.$defs.item.additionalProperties, false);
  assert.match(JSON.stringify(schema.$defs.item.properties.relativePath), /deal_pos/);
});
