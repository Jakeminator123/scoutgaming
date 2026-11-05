// RUNWAY_API_KEY for the local video studio. Server only.
//
// Order (README §6, Jakob's VIDEO brief):
//   1. process.env
//   2. apps/video-studio/.env.local
//   3. the main checkout's .env.local, i.e. the parent of
//      `git rev-parse --path-format=absolute --git-common-dir`
//
// Only the RUNWAY_API_KEY line is parsed; no other variable in those files is read
// or kept. RUNWAY_API_KEY_DESKTOP is never read. The value only leaves this module
// through readRunwayKey(), whose caller hands it to the Runway client; status,
// errors and journal files carry the source name at most.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KEY_NAME = 'RUNWAY_API_KEY';
const MIN_KEY_LENGTH = 16; // Same floor as runwayConfigured() in apps/studio/lib/runway-client.mjs.
const MAX_ENV_FILE = 256 * 1024;
// `RUNWAY_API_KEY=` exactly: `RUNWAY_API_KEY_DESKTOP=` does not match because `=` must follow the name.
const KEY_LINE = /^\s*(?:export\s+)?RUNWAY_API_KEY\s*=(.*)$/;

/** The studio folder (apps/video-studio). Next runs from it; tests pass their own folder. */
export function studioRoot() {
  const cwd = process.cwd();
  if (existsSync(join(cwd, 'lib', 'runway')) && existsSync(join(cwd, 'lib', 'env.mjs'))) return cwd;
  // Not `new URL('..', import.meta.url)`: webpack would treat that as an asset to bundle.
  return dirname(dirname(fileURLToPath(import.meta.url)));
}

function unquote(raw) {
  const value = raw.trim();
  const quote = value[0];
  if (quote === '"' || quote === "'") {
    const end = value.indexOf(quote, 1);
    return end > 0 ? value.slice(1, end) : '';
  }
  const hash = value.search(/\s#/);
  return (hash >= 0 ? value.slice(0, hash) : value).trim();
}

/** The RUNWAY_API_KEY value in a dotenv text, or null. Later lines win, as in dotenv. */
export function parseRunwayKey(text) {
  if (typeof text !== 'string') return null;
  let found = null;
  for (const line of text.split(/\r?\n/)) {
    const match = KEY_LINE.exec(line);
    if (match) found = unquote(match[1]);
  }
  return found;
}

const usable = value => typeof value === 'string' && value.trim().length >= MIN_KEY_LENGTH ? value.trim() : null;

function readKeyFile(file) {
  try {
    if (!file || !statSync(file).isFile() || statSync(file).size > MAX_ENV_FILE) return null;
    return usable(parseRunwayKey(readFileSync(file, 'utf8')));
  } catch { return null; }
}

const repoEnvCache = new Map();
/** The main checkout's .env.local: parent of git's common dir (works from any worktree). */
export function repoEnvFile(appDir = studioRoot()) {
  if (repoEnvCache.has(appDir)) return repoEnvCache.get(appDir);
  let file = null;
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { cwd: appDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, windowsHide: true }).trim();
    if (common) file = join(dirname(resolve(common)), '.env.local');
  } catch { file = null; }
  repoEnvCache.set(appDir, file);
  return file;
}

/**
 * Server only: the key and where it came from. `repoEnvPath: null` turns the repo
 * fallback off (tests); undefined asks git.
 * @returns {{key: string|null, source: 'env'|'app'|'repo'|null}}
 */
export function readRunwayKey({ env = process.env, appDir = studioRoot(), repoEnvPath } = {}) {
  const fromEnv = usable(env?.[KEY_NAME]);
  if (fromEnv) return { key: fromEnv, source: 'env' };
  const fromApp = readKeyFile(join(appDir, '.env.local'));
  if (fromApp) return { key: fromApp, source: 'app' };
  const repoFile = repoEnvPath === undefined ? repoEnvFile(appDir) : repoEnvPath;
  const fromRepo = repoFile ? readKeyFile(repoFile) : null;
  if (fromRepo) return { key: fromRepo, source: 'repo' };
  return { key: null, source: null };
}

/** Safe to show: whether a key is configured and its source, never the value. */
export function runwayStatus(options = {}) {
  const { key, source } = readRunwayKey(options);
  return { configured: Boolean(key), source: key ? source : null };
}
