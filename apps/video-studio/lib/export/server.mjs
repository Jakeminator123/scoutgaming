// En egen Next-server för exporten (--start): `next start` när ett bygge finns, annars `next dev`.
// Lyssnar bara på 127.0.0.1. Stoppas med sitt eget PID (Windows: taskkill /T /F), aldrig efter namn.
import { spawn, execFile } from 'node:child_process';
import { existsSync, openSync, closeSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

const sleep = ms => new Promise(done => setTimeout(done, ms));

/** Ledig port på 127.0.0.1 (true om ingen lyssnar). */
export function portFree(port) {
  return new Promise(done => {
    const probe = createServer();
    probe.once('error', () => done(false));
    probe.once('listening', () => probe.close(() => done(true)));
    probe.listen(port, '127.0.0.1');
  });
}

/** Väntar tills sidan svarar (200–499) eller tiden går ut. */
export async function waitForHttp(url, { timeoutMs = 180_000, child = null } = {}) {
  const until = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < until) {
    if (child && child.exitCode !== null) throw new Error(`Servern avslutades (kod ${child.exitCode}) innan den svarade.`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      await response.arrayBuffer().catch(() => {});
      if (response.status < 500) return response.status;
      last = `HTTP ${response.status}`;
    } catch (error) { last = error.message; }
    await sleep(500);
  }
  throw new Error(`Servern svarade inte på ${url} inom ${Math.round(timeoutMs / 1000)} s (${last}).`);
}

/** Avslutar en process och dess barn via eget PID. */
export function killTree(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return Promise.resolve();
  if (process.platform === 'win32') {
    return new Promise(done => execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => done()));
  }
  try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch {} }
  return Promise.resolve();
}

/**
 * Startar Next i appmappen på `port`. mode: 'start' | 'dev' | 'auto' (start om .next/BUILD_ID finns).
 * Loggar hamnar i `logDir` (workspace/exports/logs). Returnerar { url, pid, mode, stop() }.
 */
export async function startStudioServer({ root, port, mode = 'auto', logDir, waitPath = '/', timeoutMs = 240_000 }) {
  if (!(await portFree(port))) throw new Error(`Port ${port} är upptagen; välj en annan med --port eller stoppa servern där.`);
  const nextBin = join(root, 'node_modules', 'next', 'dist', 'bin', 'next');
  if (!existsSync(nextBin)) throw new Error('next saknas i node_modules; kör npm ci i apps/video-studio.');
  const chosen = mode === 'auto' ? (existsSync(join(root, '.next', 'BUILD_ID')) ? 'start' : 'dev') : mode;
  const args = chosen === 'dev' ? [nextBin, 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(port)]
    : [nextBin, 'start', '--hostname', '127.0.0.1', '--port', String(port)];
  let out = 'ignore', err = 'ignore';
  if (logDir) {
    mkdirSync(logDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    out = openSync(join(logDir, `next-${chosen}-${port}-${stamp}.log`), 'a');
    err = out;
  }
  const child = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', out, err], windowsHide: true, detached: process.platform !== 'win32', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' } });
  if (typeof out === 'number') closeSync(out);
  const url = `http://127.0.0.1:${port}`;
  const stop = async () => { if (child.exitCode === null) await killTree(child.pid); };
  try { await waitForHttp(url + waitPath, { timeoutMs, child }); }
  catch (error) { await stop(); throw error; }
  return { url, pid: child.pid, mode: chosen, stop };
}
