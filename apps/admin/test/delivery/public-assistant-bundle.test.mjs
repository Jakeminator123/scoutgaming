import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preparePublicAssistant, assistantBundleDirectory, assistantBundleEntry } from '../../tools/prepare-public-assistant.mjs';

const lab = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

async function removeTemp(path) {
  assert.ok(resolve(path).startsWith(resolve(tmpdir())));
  await rm(path, { recursive: true, force: true });
}

test('the widget imports the Scoutguide bundle from where the build writes it, and the build starts clean', async () => {
  const widget = await readFile(join(lab, 'public/assistant-widget.js'), 'utf8');
  const imported = widget.match(/import\(new URL\('([^']+)',source\)\.href\)/)?.[1];
  assert.ok(imported, 'the widget lazily imports the public assistant relative to its own URL');
  // The widget is served at /admin-app/assistant-widget.js; the bundle must resolve inside public/.
  const resolved = new URL(imported, 'https://www.example.invalid/admin-app/assistant-widget.js').pathname.replace(/^\/admin-app\//, '');
  assert.equal(resolved, `${assistantBundleDirectory}/${assistantBundleEntry}`);

  const output = await mkdtemp(join(tmpdir(), 'croupier-assistant-'));
  try {
    // Leftovers from an older checkout and from an earlier build must disappear.
    await writeFile(join(output, assistantBundleEntry), 'stale');
    await mkdir(join(output, 'did-chunks'), { recursive: true });
    await mkdir(join(output, assistantBundleDirectory, 'did-chunks'), { recursive: true });
    await writeFile(join(output, assistantBundleDirectory, 'did-chunks', 'chunk-OLD.js'), 'stale');
    const result = await preparePublicAssistant({ output });
    assert.equal(relative(output, result.entry).split('\\').join('/'), resolved);
    assert.ok(existsSync(result.entry));
    assert.ok((await readFile(result.entry, 'utf8')).includes('installPublicAssistant'));
    assert.deepEqual((await readdir(output)).sort(), [assistantBundleDirectory]);
    assert.ok(!existsSync(join(result.outdir, 'did-chunks', 'chunk-OLD.js')));
  } finally {
    await removeTemp(output);
  }
});
