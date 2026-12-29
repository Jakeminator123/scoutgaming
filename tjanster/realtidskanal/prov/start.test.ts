import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test, type TestContext } from 'node:test';

/** Ger processen SIGTERM när provet säger till. Windows har inga signaler utan bryter processen, så där får den händelsen i stället. */
const SIGTERM = `data:text/javascript,process.once('message', () => {
  process.disconnect();
  if (process.platform === 'win32') process.emit('SIGTERM');
  else process.kill(process.pid, 'SIGTERM');
});`;

/** Startar servern på en ledig port och ger den och dess adress. */
async function starta(t: TestContext, commit: string): Promise<{ adress: string; server: ChildProcess }> {
  const server = spawn(process.execPath, ['--import', SIGTERM, join(import.meta.dirname, '..', 'start.ts')], {
    // Utan inställning, också på en dator där den finns.
    env: { ...process.env, PORT: '0', VERCEL_GIT_COMMIT_SHA: commit, PUBLIK_ADRESS: '', SPELSERVER_ADRESS: '', INGRESS_HEMLIGHET: '' },
    stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
  });
  t.after(async () => {
    if (server.exitCode !== null || server.signalCode) return;
    // SIGTERM är ett snällt stopp, och provets egen kanal håller processen vid liv.
    server.kill('SIGKILL');
    await once(server, 'exit');
  });
  for await (const rad of createInterface({ input: server.stdout! })) {
    const port = /port (\d+)/.exec(rad)?.[1];
    if (port) return { adress: `http://127.0.0.1:${port}`, server };
  }
  throw new Error('Servern slutade innan den lyssnade.');
}

test('hälsofrågan säger att kanalen lever och vilken commit den byggdes från', { timeout: 20_000 }, async (t) => {
  const { adress } = await starta(t, 'abc123');
  const svar = await fetch(`${adress}/shared-room/halsa`);
  assert.equal(svar.status, 200);
  assert.match(svar.headers.get('cache-control') ?? '', /no-store/);
  assert.deepEqual(await svar.json(), { lever: true, commit: 'abc123' });
});

test('utan uppgift om commit är fältet null, och allt annat får 404', { timeout: 20_000 }, async (t) => {
  const { adress } = await starta(t, '');
  assert.deepEqual(await (await fetch(`${adress}/shared-room/halsa?x=1`)).json(), { lever: true, commit: null });
  for (const vag of ['/', '/shared-room', '/shared-room/', '/shared-room/halsa/x', '/halsa']) {
    assert.equal((await fetch(adress + vag)).status, 404, vag);
  }
  assert.equal((await fetch(`${adress}/shared-room/halsa`, { method: 'POST' })).status, 404);
});

test('SIGTERM stänger servern, och processen avslutas av sig själv', { timeout: 20_000 }, async (t) => {
  const { adress, server } = await starta(t, '');
  await (await fetch(`${adress}/shared-room/halsa`)).text();
  const slut = once(server, 'exit');
  server.send('stopp');
  // Utan lyssnaren i start.ts bryts processen av signalen: koden är då null.
  assert.deepEqual(await slut, [0, null]);
});
