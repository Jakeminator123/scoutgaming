// Processen: start.ts läser miljön, skapar diskens mappar, lyssnar och stänger vid SIGTERM.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { DISKVARIABEL, MAPPAR } from '../disk.ts';
import { FASTA_SVAR } from '../chatt/chatt.ts';
import { provaSamtalssvar } from '../kontrakt.ts';
import { NYCKELVARIABEL } from '../server.ts';
import { BILD, SAMTAL } from './former.ts';
import { fraga, FRAGA, NYCKEL, skicka, tomMapp } from './hjalp.ts';

/** Ger processen SIGTERM när provet säger till. Windows har inga signaler utan bryter processen, så där får den händelsen i stället. */
const SIGTERM = `data:text/javascript,process.once('message', () => {
  process.disconnect();
  if (process.platform === 'win32') process.emit('SIGTERM');
  else process.kill(process.pid, 'SIGTERM');
});`;

test('processen startar, skapar diskens mappar, svarar på frågorna och stänger av sig själv vid SIGTERM', { timeout: 30_000 }, async (t) => {
  const rot = tomMapp(t);
  const server = spawn(process.execPath, ['--import', SIGTERM, join(import.meta.dirname, '..', 'start.ts')], {
    env: { ...process.env, PORT: '0', [DISKVARIABEL]: rot, [NYCKELVARIABEL]: NYCKEL },
    stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
  });
  t.after(async () => {
    if (server.exitCode !== null || server.signalCode) return;
    server.kill('SIGKILL');
    await once(server, 'exit');
  });
  let port = 0;
  for await (const rad of createInterface({ input: server.stdout! })) {
    port = Number(/port (\d+)/.exec(rad)?.[1] ?? 0);
    if (port) break;
  }
  assert.ok(port > 0, 'Servern slutade innan den lyssnade.');
  assert.deepEqual(readdirSync(rot).sort(), [...MAPPAR].sort());
  assert.deepEqual((await fraga(port, FRAGA)).json(), FASTA_SVAR.satt_sig);
  // En bild och en fråga på den riktiga klockan, och med de lokala svaren.
  const nu = Date.now();
  assert.deepEqual((await skicka(port, '/bordsbild', { ...BILD, skickad: nu, synligFran: nu, slut: nu + 15_000 })).json(), { klart: true });
  const svar = provaSamtalssvar((await skicka(port, '/samtal', SAMTAL)).json());
  assert.ok(svar.ok && svar.varde.fraga === SAMTAL.id);
  const slut = once(server, 'exit');
  server.send('stopp');
  // Utan lyssnaren i start.ts bryts processen av signalen: koden är då null.
  assert.deepEqual(await slut, [0, null]);
});
