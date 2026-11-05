// RUNWAY_API_KEY: order env → app .env.local → repo .env.local, only that line, never the
// _DESKTOP variant, and never the value in a status or an error. Uses temporary files only;
// the real .env.local files are never read here (repoEnvPath is always explicit).
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseRunwayKey, readRunwayKey, runwayStatus } from '../lib/env.mjs';
import { handleStatus } from '../lib/runway/routes.mjs';

const APP_KEY = 'key_app_0123456789abcdef0123';
const REPO_KEY = 'key_repo_0123456789abcdef012';
const ENV_KEY = 'key_env_0123456789abcdef01234';
const DESKTOP_KEY = 'key_desktop_must_never_be_read_01';

async function folders(t) {
  const app = await mkdtemp(join(tmpdir(), 'video-studio-env-app-'));
  const repo = await mkdtemp(join(tmpdir(), 'video-studio-env-repo-'));
  t.after(() => Promise.all([rm(app, { recursive: true, force: true }), rm(repo, { recursive: true, force: true })]));
  return { app, repo, repoFile: join(repo, '.env.local') };
}

test('parse reads only RUNWAY_API_KEY, with quotes, export and comments', () => {
  assert.equal(parseRunwayKey(`RUNWAY_API_KEY_DESKTOP=${DESKTOP_KEY}\n`), null);
  assert.equal(parseRunwayKey(`OTHER=1\nexport RUNWAY_API_KEY="${APP_KEY}"\n`), APP_KEY);
  assert.equal(parseRunwayKey(`RUNWAY_API_KEY='${APP_KEY}'`), APP_KEY);
  assert.equal(parseRunwayKey(`RUNWAY_API_KEY = ${APP_KEY} # kommentar\r\n`), APP_KEY);
  assert.equal(parseRunwayKey(`RUNWAY_API_KEY=old_value_0123456789\nRUNWAY_API_KEY=${APP_KEY}`), APP_KEY);
  assert.equal(parseRunwayKey(`# RUNWAY_API_KEY=${APP_KEY}`), null);
});

test('order: process env, then the app file, then the repo file', async t => {
  const { app, repoFile } = await folders(t);
  await writeFile(join(app, '.env.local'), `RUNWAY_API_KEY_DESKTOP=${DESKTOP_KEY}\nRUNWAY_API_KEY=${APP_KEY}\n`);
  await writeFile(repoFile, `RUNWAY_API_KEY=${REPO_KEY}\n`);
  assert.deepEqual(readRunwayKey({ env: { RUNWAY_API_KEY: ENV_KEY }, appDir: app, repoEnvPath: repoFile }), { key: ENV_KEY, source: 'env' });
  assert.deepEqual(readRunwayKey({ env: {}, appDir: app, repoEnvPath: repoFile }), { key: APP_KEY, source: 'app' });
  // A too-short env value does not shadow a usable file.
  assert.deepEqual(readRunwayKey({ env: { RUNWAY_API_KEY: 'short' }, appDir: app, repoEnvPath: repoFile }), { key: APP_KEY, source: 'app' });
  await writeFile(join(app, '.env.local'), `RUNWAY_API_KEY_DESKTOP=${DESKTOP_KEY}\n`);
  assert.deepEqual(readRunwayKey({ env: {}, appDir: app, repoEnvPath: repoFile }), { key: REPO_KEY, source: 'repo' });
  assert.deepEqual(readRunwayKey({ env: { RUNWAY_API_KEY_DESKTOP: DESKTOP_KEY }, appDir: app, repoEnvPath: null }), { key: null, source: null });
});

test('status and the status route carry no value', async t => {
  const { app, repoFile } = await folders(t);
  await writeFile(join(app, '.env.local'), `RUNWAY_API_KEY=${APP_KEY}\n`);
  const status = runwayStatus({ env: {}, appDir: app, repoEnvPath: repoFile });
  assert.deepEqual(status, { configured: true, source: 'app' });
  assert.equal(JSON.stringify(status).includes(APP_KEY), false);
  assert.deepEqual(runwayStatus({ env: {}, appDir: app + '-missing', repoEnvPath: null }), { configured: false, source: null });
  const studio = { status: () => ({ ...runwayStatus({ env: {}, appDir: app, repoEnvPath: null }), tools: { ffmpeg: false, ffprobe: false } }) };
  const response = await handleStatus(new Request('http://127.0.0.1:64690/api/runway/status', { headers: { host: '127.0.0.1:64690', 'x-forwarded-for': '127.0.0.1' } }), studio);
  const text = await response.text();
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(text), { configured: true, source: 'app', tools: { ffmpeg: false, ffprobe: false } });
  assert.equal(text.includes(APP_KEY), false);
});

test('an unreadable env file is just "not configured", without the value in any error', async t => {
  const { app } = await folders(t);
  await writeFile(join(app, '.env.local'), Buffer.alloc(300 * 1024, 0x41)); // over the size cap
  assert.deepEqual(readRunwayKey({ env: {}, appDir: app, repoEnvPath: join(app, 'nope', '.env.local') }), { key: null, source: null });
});
