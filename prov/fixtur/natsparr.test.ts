import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once, type EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import http2 from 'node:http2';
import https from 'node:https';
import { connect, createServer, Socket, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';
import { skapaPool } from '@scout/grund-databas';
import { provadress } from '@scout/prov-databas';
import { sparraNat } from './natsparr.ts';

/** Ett prov som inte är Nodes, så att vi kan se vad som händer när det tar slut. */
function lossaProv(): { t: TestContext; slut(): void } {
  const efter: (() => void)[] = [];
  return {
    t: { after: (steg: () => void) => efter.push(steg) } as unknown as TestContext,
    slut: () => efter.forEach((steg) => steg()),
  };
}

test('en anslutning ut nekas, och provet faller även om koden fångar felet', async () => {
  const { t, slut } = lossaProv();
  sparraNat(t);
  try {
    await assert.rejects(fetch('http://prov.invalid/'), (fel: Error) => /Nätet är spärrat i provet: prov\.invalid/.test(String(fel.cause)));
    await assert.rejects(fetch('https://192.0.2.1/'), (fel: Error) => /192\.0\.2\.1/.test(String(fel.cause)));
    // localhost kan vara både IPv4 och IPv6. Ett prov ska skriva ut adressen.
    await assert.rejects(fetch('http://localhost:8123/'), (fel: Error) => /localhost/.test(String(fel.cause)));
  } finally {
    assert.throws(slut, /prov\.invalid, 192\.0\.2\.1, localhost/);
  }
});

test('ingen väg ut går förbi spärren', async () => {
  const pool = skapaPool({ adress: provadress() });
  const vagar: Record<string, () => EventEmitter> = {
    net: () => connect({ host: 'prov.invalid', port: 9 }),
    tls: () => tls.connect(443, 'prov.invalid'),
    http: () => http.get('http://prov.invalid/stig'),
    https: () => https.get('https://prov.invalid/stig'),
    http2: () => http2.connect('https://prov.invalid'),
  };
  for (const [namn, vag] of Object.entries(vagar)) {
    const { t, slut } = lossaProv();
    sparraNat(t);
    try {
      const [fel] = (await once(vag(), 'error')) as [Error];
      assert.match(fel.message, /Nätet är spärrat i provet: prov\.invalid/, namn);
    } finally {
      assert.throws(slut, /prov\.invalid/, namn);
    }
  }
  const { t, slut } = lossaProv();
  sparraNat(t);
  try {
    await assert.rejects(pool.query('SELECT 1'));
    await new Promise((klar) => (new WebSocket('wss://ws.prov.invalid').onerror = klar));
  } finally {
    assert.throws(slut, /försökte nå prov\.invalid, ws\.prov\.invalid/);
    await pool.end();
  }
});

test('127.0.0.1 går att nå, och efteråt är spärren borta', async () => {
  const fore = Socket.prototype.connect;
  const server = createServer((socket) => socket.end('hej')).listen(0, '127.0.0.1');
  await new Promise((klar) => server.once('listening', klar));
  const { port } = server.address() as AddressInfo;
  const forsta = lossaProv();
  const andra = lossaProv();
  sparraNat(forsta.t);
  sparraNat(andra.t);
  try {
    const svar = await new Promise<string>((klar, fel) => {
      new Socket().connect(port, '127.0.0.1').once('error', fel).once('data', (data) => klar(String(data)));
    });
    assert.equal(svar, 'hej');
    forsta.slut();
    assert.notEqual(Socket.prototype.connect, fore, 'Det andra provet kör fortfarande och ska vara spärrat.');
  } finally {
    andra.slut();
    server.close();
  }
  assert.equal(Socket.prototype.connect, fore);
});

test('Nodes provkörare räknar provet som fallet', (t) => {
  const mapp = mkdtempSync(join(tmpdir(), 'scout-natsparr-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true }));
  const fil = join(mapp, 'ringer.test.mjs');
  const sparr = JSON.stringify(pathToFileURL(join(import.meta.dirname, 'natsparr.ts')).href);
  writeFileSync(
    fil,
    `import { test } from 'node:test';
import { sparraNat } from ${sparr};
test('ringer ut och tiger', async (t) => {
  sparraNat(t);
  await fetch('http://prov.invalid/').catch(() => {});
});
`,
  );
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const { status, stdout } = spawnSync(process.execPath, ['--test', '--test-reporter=tap', fil], { env, encoding: 'utf8' });
  assert.equal(status, 1, stdout);
  assert.match(stdout, /Provet försökte nå prov\.invalid/);
});
