import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test, type TestContext } from 'node:test';

/** Startar servern på en ledig port och ger dess adress. */
async function starta(t: TestContext, commit: string): Promise<string> {
  const server = spawn(process.execPath, [join(import.meta.dirname, '..', 'start.ts')], {
    env: { ...process.env, PORT: '0', VERCEL_GIT_COMMIT_SHA: commit },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    if (server.exitCode !== null) return;
    server.kill();
    await once(server, 'exit');
  });
  for await (const rad of createInterface({ input: server.stdout })) {
    const port = /port (\d+)/.exec(rad)?.[1];
    if (port) return `http://127.0.0.1:${port}`;
  }
  throw new Error('Servern slutade innan den lyssnade.');
}

test('hälsofrågan säger att kanalen lever och vilken commit den byggdes från', { timeout: 20_000 }, async (t) => {
  const svar = await fetch(`${await starta(t, 'abc123')}/shared-room/halsa`);
  assert.equal(svar.status, 200);
  assert.match(svar.headers.get('cache-control') ?? '', /no-store/);
  assert.deepEqual(await svar.json(), { lever: true, commit: 'abc123' });
});

test('utan uppgift om commit är fältet null, och allt annat får 404', { timeout: 20_000 }, async (t) => {
  const adress = await starta(t, '');
  assert.deepEqual(await (await fetch(`${adress}/shared-room/halsa?x=1`)).json(), { lever: true, commit: null });
  for (const vag of ['/', '/shared-room', '/shared-room/', '/shared-room/halsa/x', '/halsa']) {
    assert.equal((await fetch(adress + vag)).status, 404, vag);
  }
  assert.equal((await fetch(`${adress}/shared-room/halsa`, { method: 'POST' })).status, 404);
});
