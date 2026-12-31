import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { test } from 'node:test';
import { startaKanalen } from './kanalen.ts';
import { ledigPort } from './klar.ts';

/** Egna portar, så att ett startprogram på samma dator inte stör. */
const PORTAR = [4470, 4471, 4472, 4473, 4474];
const KOPPLING = { publik: 'http://localhost:4440', spelserver: 'http://127.0.0.1:4455', hemlighet: 'x'.repeat(32) };

const svarar = (vard: string, port: number): Promise<boolean> =>
  new Promise((klar) => {
    const uttag = connect({ host: vard, port, timeout: 500 });
    const slut = (svar: boolean) => (): void => {
      uttag.destroy();
      klar(svar);
    };
    uttag.once('connect', slut(true)).once('error', slut(false)).once('timeout', slut(false));
  });

test('kanalen är kopplad, lyssnar bara på 127.0.0.1, och porten är ledig när den har stängt', async (t) => {
  const fel = t.mock.method(console, 'error', () => {});
  const { port, stang } = await startaKanalen(KOPPLING, PORTAR);
  t.after(stang);
  const halsan = await fetch(`http://127.0.0.1:${port}/shared-room/halsa`);
  assert.deepEqual([halsan.status, await halsan.json()], [200, { lever: true, commit: null }]);
  // En trasig inställning stänger bordets väg med 503 och en rad i loggen, aldrig med ett fel.
  const bordet = await fetch(`http://127.0.0.1:${port}/shared-room/00000000-0000-4000-8000-000000000501`);
  assert.deepEqual([bordet.status, fel.mock.callCount()], [426, 0]);

  const andra = Object.values(networkInterfaces()).flatMap((kort) => kort ?? [])
    .filter(({ family, internal }) => family === 'IPv4' && !internal).map(({ address }) => address);
  for (const vard of [...andra, '::1']) assert.equal(await svarar(vard, port), false, 'kanalen svarar på en annan adress än 127.0.0.1');

  await stang();
  assert.equal(await svarar('127.0.0.1', port), false);
  assert.equal(await ledigPort([port]), port);
});
