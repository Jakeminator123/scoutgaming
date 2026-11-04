import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

// One reader for the reading checks: tracked files of the repository the command
// runs in, never private folders, symlinks or files over the size limit.
export const MAX_BYTES = 1024 * 1024;

export function unsafePath(path) {
  return path.split('/').some(part => /^(?:\.env(?:\..*)?|\.git|\.aws|\.ssh|\.codex|\.claude|node_modules|arkiv|random-stuff-jakob)$/i.test(part));
}

export function repositoryRootOf(cwd = process.cwd()) {
  return execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' }).trim();
}

export function trackedFiles(root) {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
}

// null for anything that is not a plain tracked file inside the checkout: untracked,
// private, missing in the working tree, a symlink or junction, or too large.
export function trackedReader(root, files) {
  const tracked = new Set(files);
  const realRoot = realpathSync(root);
  return file => {
    if (unsafePath(file) || !tracked.has(file)) return null;
    try {
      const path = resolve(root, file);
      const actual = realpathSync(path);
      const rel = relative(realRoot, actual).replaceAll('\\', '/');
      if (isAbsolute(rel) || rel !== file || unsafePath(rel)) return null;
      if (statSync(actual).size > MAX_BYTES) return null;
      return readFileSync(actual, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'EISDIR') return null;
      throw error;
    }
  };
}
