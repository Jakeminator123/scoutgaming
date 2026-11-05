import { copyFile, mkdir, readFile, stat, symlink } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = fileURLToPath(new URL('../../', import.meta.url));
// Static and literal dynamic imports, and files a module opens through new URL('./x', import.meta.url)
// (the technique of ops/cloud/test/game-image.test.mjs). Package imports stay outside the copy. A specifier
// that only looks like an import (a comment naming a removed file) fails loudly as a missing file.
const SPECIFIER = /(?<![\w$.])(?:import\s*(?:[^'"]*?from\s*)?|export\s+[^'"]*?from\s*|import\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g;
const FILE_URL = /new URL\(\s*['"](\.{1,2}\/[^'"]+\.[a-z0-9]+)['"]\s*,\s*import\.meta\.url\s*\)/gi;

/** Repository-relative files of the import closure of `entries`, with the data files they open. */
export async function runtimeClosure(entries) {
  const files = new Set(), queue = entries.map(entry => resolve(repository, entry));
  while (queue.length) {
    const file = queue.pop();
    if (files.has(file)) continue;
    if (!(await stat(file).catch(() => null))?.isFile()) throw new Error(`runtime closure: missing ${relative(repository, file)}`);
    files.add(file);
    if (!/\.m?js$/.test(file)) continue;
    const source = await readFile(file, 'utf8');
    for (const [, specifier] of [...source.matchAll(SPECIFIER), ...source.matchAll(FILE_URL)]) queue.push(resolve(dirname(file), specifier));
  }
  return [...files].map(file => relative(repository, file).split(sep).join('/')).sort();
}

// A disposable copy of the modules `entries` load, in the repository's sibling layout and nothing
// else: no credentials, persisted settings or runtime data. A new import is copied with its importer.
export async function copyOpenClawRuntime(root, entries) {
  for (const file of await runtimeClosure(entries)) {
    await mkdir(join(root, dirname(file)), { recursive: true });
    await copyFile(join(repository, file), join(root, file));
  }
  // Media consumers resolve their canonical metadata beneath the disposable repository root.
  await symlink(join(repository, 'media'), join(root, 'media'), process.platform === 'win32' ? 'junction' : 'dir');
}
