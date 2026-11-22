import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';

/* GAME_PROVIDERS_OPTIONAL=1 (k8s staging while its Secret lacks the provider keys, Kevin 12 Nov): the server boots
   without RUNPOD_ENDPOINT_ID / RUNPOD_API_KEY / CARTESIA_API_KEY / GEMINI_API_KEY, names them in the log, and /api/health says
   providers: degraded with the list. Without the switch the boot stops as before. */
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const freePort = () => new Promise(r => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const baseEnv = () => { const e = { PATH: process.env.PATH, HOME: process.env.HOME }; return e; };
function boot(env, timeoutMs = 20000) {
  const data = mkdtempSync(join(tmpdir(), 'game-degraded-'));
  const child = spawn(process.execPath, ['server/server.mjs'], { cwd: root, env: { ...baseEnv(), BIND_HOST: '127.0.0.1', TABLE_DB: join(data, 'demo.sqlite'), RORLIG: '0', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  const exited = new Promise(r => child.on('exit', (code) => r(code)));
  const listening = new Promise(r => { const t = setInterval(() => { if (/lyssnar|listening|http:\/\/127\.0\.0\.1/i.test(out)) { clearInterval(t); r(true); } }, 50); setTimeout(() => { clearInterval(t); r(false); }, timeoutMs); });
  return { child, exited, listening, log: () => out, stop: async () => { if (child.exitCode === null) { child.kill('SIGTERM'); await exited; } rmSync(data, { recursive: true, force: true }); } };
}

test('without the switch the boot stops on the first missing key, as before', async () => {
  const port = await freePort();
  const b = boot({ PORT: String(port) });
  const code = await Promise.race([b.exited, new Promise(r => setTimeout(() => r('timeout'), 15000))]);
  await b.stop();
  assert.equal(code, 1, 'exit 1'); assert.match(b.log(), /RUNPOD_ENDPOINT_ID saknas/);
});

test('GAME_PROVIDERS_OPTIONAL=1: boots without the keys, logs them, /api/providers says providers: degraded', async () => {
  const port = await freePort();
  const b = boot({ PORT: String(port), GAME_PROVIDERS_OPTIONAL: '1' });
  assert.equal(await b.listening, true, 'server came up:\n' + b.log().slice(-800));
  try {
    const health = await (await fetch(`http://127.0.0.1:${port}/api/providers`)).json();
    assert.equal(health.ok, true); assert.equal(health.providers, 'degraded');
    assert.deepEqual(await (await fetch(`http://127.0.0.1:${port}/api/health`)).json(), { ok: true, demo: true }, '/api/health keeps its shape (the pod probe)');
    assert.deepEqual([...health.missing].sort(), ['CARTESIA_API_KEY', 'GEMINI_API_KEY', 'RUNPOD_API_KEY', 'RUNPOD_ENDPOINT_ID']);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/clips`)).status, 200, 'the manifest answers');
    assert.equal((await fetch(`http://127.0.0.1:${port}/index.html`)).status, 200, 'the table page answers');
    for (const k of ['RUNPOD_ENDPOINT_ID', 'RUNPOD_API_KEY', 'CARTESIA_API_KEY', 'GEMINI_API_KEY']) assert.match(b.log(), new RegExp(`\\[providers\\] ${k} saknas`), `${k} named in the log`);
    assert.match(b.log(), /\[providers\] DEGRADERAT läge: saknar/, 'one summary line at listen');
  } finally { await b.stop(); }
});

test('with the keys present /api/providers says providers: ok and nothing is logged as missing', async () => {
  const port = await freePort();
  const b = boot({ PORT: String(port), GAME_PROVIDERS_OPTIONAL: '1', RUNPOD_ENDPOINT_ID: 'x', RUNPOD_API_KEY: 'x', CARTESIA_API_KEY: 'x', GEMINI_API_KEY: 'x' });
  assert.equal(await b.listening, true);
  try {
    const health = await (await fetch(`http://127.0.0.1:${port}/api/providers`)).json();
    assert.equal(health.providers, 'ok'); assert.deepEqual(health.missing, []);
    assert.doesNotMatch(b.log(), /\[providers\]/);
  } finally { await b.stop(); }
});
