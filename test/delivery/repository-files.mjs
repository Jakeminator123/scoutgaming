import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { MAX_BYTES, repositoryRootOf, trackedFiles, trackedReader, unsafePath } from '../../tools/repository-files.mjs';
import { isolatedGitEnvironment } from '../../tools/precommit-checks.mjs';

// tools/repository-files.mjs is the one reader of the circulation's checks (check-terminology,
// check-test-locks): only plain tracked files inside the checkout, never private folders, links
// to elsewhere or files over the size limit.

test('private and dependency paths are unsafe wherever they appear', () => {
  for (const path of ['.env', '.env.local', 'apps/web/.env.production', '.git/config', 'a/.ssh/id', '.claude/x.md', '.codex/y', 'apps/web/node_modules/x/index.js', 'docs/arkiv/old.md', 'random-stuff-jakob/x', 'x/.aws/credentials']) {
    assert.equal(unsafePath(path), true, path);
  }
  for (const path of ['docs/README.md', 'test/delivery/x.mjs', 'apps/web/environment.mjs', 'docs/archive.md', '.github/workflows/ci.yml']) {
    assert.equal(unsafePath(path), false, path);
  }
});

test('the reader returns tracked plain files and null for everything else', t => {
  const root = mkdtempSync(join(tmpdir(), 'repository-files-'));
  const outside = mkdtempSync(join(tmpdir(), 'repository-files-outside-'));
  t.after(() => { rmSync(root, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }); });
  const env = isolatedGitEnvironment();
  const git = args => execFileSync('git', args, { cwd: root, env, encoding: 'utf8' });
  const write = (path, content) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), content); };
  git(['init', '-q']);
  write('docs/a.md', 'hej\n');
  write('docs/large.md', 'x'.repeat(MAX_BYTES + 1));
  write('docs/gone.md', 'snart borta\n');
  write('docs/dir.md', 'blir en mapp\n');
  write('.env.local', 'SECRET=EXAMPLE\n');
  write('docs/untracked.md', 'inte spårad\n');
  writeFileSync(join(outside, 'secret.md'), 'utanför\n');
  git(['add', 'docs/a.md', 'docs/large.md', 'docs/gone.md', 'docs/dir.md']);
  git(['add', '-f', '.env.local']);
  // A link to a directory outside the checkout: a junction on Windows, a symlink elsewhere.
  symlinkSync(outside, join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  let fileLink = false;
  try { symlinkSync(join(root, 'docs', 'a.md'), join(root, 'docs', 'link.md'), 'file'); fileLink = true; } catch { fileLink = false; }
  rmSync(join(root, 'docs', 'gone.md'));
  rmSync(join(root, 'docs', 'dir.md'));
  mkdirSync(join(root, 'docs', 'dir.md'));

  const files = trackedFiles(root);
  assert.deepEqual(files.sort(), ['.env.local', 'docs/a.md', 'docs/dir.md', 'docs/gone.md', 'docs/large.md']);
  assert.equal(realpathSync(repositoryRootOf(root)), realpathSync(root));
  // A path that pretends to be tracked is still refused when it leads outside or through a link.
  const read = trackedReader(root, [...files, 'linked/secret.md', '../outside/secret.md', ...(fileLink ? ['docs/link.md'] : [])]);
  assert.equal(read('docs/a.md'), 'hej\n');
  assert.equal(read('docs/untracked.md'), null, 'untracked');
  assert.equal(read('.env.local'), null, 'a private file, even when tracked');
  assert.equal(read('../outside/secret.md'), null, 'outside the checkout');
  assert.equal(read('linked/secret.md'), null, 'through a junction or symlink to outside');
  if (fileLink) assert.equal(read('docs/link.md'), null, 'a symlinked file');
  assert.equal(read('docs/large.md'), null, 'over the size limit');
  assert.equal(read('docs/dir.md'), null, 'a directory where a tracked file was');
  assert.equal(read('docs/gone.md'), null, 'deleted from the working tree');
});
