// Kanalen på den egna datorn: en riktig anslutning hela vägen, med den riktiga WebSocket-klassen och INGRESS_LAGE=lokalt.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { test } from 'node:test';
import { lasLokalIngress, provaIngress, type Provning } from '@scout/grund-ingress';
import type { WebSocket } from 'ws';
import { forsok, HANDSLAG, lyssna, MILJO, startaKanal, taEmot, VAG, webblasare, type Stadning } from './hjalp.ts';

const TID = { timeout: 15_000 };
/** Det webbläsaren står på: webben, som skickar bordets väg vidare till kanalen. */
const PUBLIK = 'http://localhost:4720';
const WEBBLASARE = { host: 'localhost:4720', origin: PUBLIK, cookie: 'spelare=prov' };

/** En låtsad spelserver på 127.0.0.1 som prövar varje anslutning som den riktiga gör, och miljön som pekar på den. */
async function lokalSpelserver(t: Stadning) {
  const provningar: Provning[] = [];
  const spelets: WebSocket[] = [];
  const oppna = taEmot((ws) => spelets.push(ws));
  const server = http.createServer().on('upgrade', (fraga, uttag, borjan) => {
    uttag.on('error', () => {});
    const provning = provaIngress(fraga, lasLokalIngress(miljo)!);
    provningar.push(provning);
    if (provning.ok) oppna(fraga, uttag, borjan);
    else uttag.end(`HTTP/1.1 ${provning.status} Nekat\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  });
  const port = await lyssna(t, server);
  const miljo = { ...MILJO, PUBLIK_ADRESS: PUBLIK, SPELSERVER_ADRESS: `http://127.0.0.1:${port}`, INGRESS_LAGE: 'lokalt' };
  return { miljo, provningar, spelets };
}
const status = async (port: number, vag: string): Promise<number> => (await fetch(`http://127.0.0.1:${port}${vag}`)).status;

test('anslutningen går hela vägen till en spelserver på samma dator, och en ram går fram åt båda hållen', TID, async (t) => {
  const { miljo, provningar, spelets } = await lokalSpelserver(t);
  const { port } = await startaKanal(t, { miljo });
  const ws = webblasare(t, port, WEBBLASARE);
  await once(ws, 'open');

  const [provning] = provningar;
  assert.ok(provning?.ok && provning.slag === 'anslutning');
  assert.deepEqual([provning.huvuden.host, provning.huvuden.origin, provning.huvuden.cookie], ['localhost:4720', PUBLIK, WEBBLASARE.cookie]);

  const [spelet] = spelets;
  assert.ok(spelet);
  const fran = once(ws, 'message');
  spelet.send(Buffer.from('{"slag":"lage"}'), { binary: false }, () => {});
  assert.equal(String((await fran)[0]), '{"slag":"lage"}');
  const till = once(spelet, 'message');
  ws.send(Buffer.from('{"t":"sync"}'), { binary: false }, () => {});
  assert.equal(String((await till)[0]), '{"t":"sync"}');
  assert.equal(await status(port, '/shared-room/halsa'), 200);
});

test('värden, ursprunget och kakan prövas lika hårt på den egna datorn', TID, async (t) => {
  const { miljo, provningar } = await lokalSpelserver(t);
  const { port } = await startaKanal(t, { miljo });
  const med = async (andrat: Record<string, string | undefined>) => (await forsok(port, { huvuden: { ...HANDSLAG, ...WEBBLASARE, ...andrat } })).status;
  const fall: [Record<string, string | undefined>, number][] = [
    // Samma dator med ett annat namn är ett annat ursprung.
    [{ origin: 'http://127.0.0.1:4720' }, 403],
    [{ origin: 'http://localhost:4721' }, 403],
    [{ origin: 'https://localhost:4720' }, 403],
    [{ origin: undefined }, 403],
    [{ host: '127.0.0.1:4720' }, 403],
    [{ host: 'localhost' }, 403],
    [{ host: new URL(miljo.SPELSERVER_ADRESS).host }, 403],
    [{ authorization: 'Bearer prov' }, 403],
    [{ cookie: undefined }, 401],
    [{ cookie: '' }, 401],
  ];
  for (const [andrat, vantad] of fall) assert.equal(await med(andrat), vantad, JSON.stringify(andrat));
  assert.deepEqual(provningar, [], 'spelservern kontaktas aldrig');
  assert.equal(await med({}), 101);
});

test('utan läget, i molnet och med en blandning är bordets väg stängd, och hälsofrågan svarar', TID, async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  const { miljo, provningar } = await lokalSpelserver(t);
  const fall: [Record<string, string | undefined>, string][] = [
    [{ INGRESS_LAGE: undefined }, 'PUBLIK_ADRESS'],
    [{ INGRESS_LAGE: '' }, 'PUBLIK_ADRESS'],
    [{ INGRESS_LAGE: 'Lokalt' }, 'PUBLIK_ADRESS'],
    [{ PUBLIK_ADRESS: MILJO.PUBLIK_ADRESS }, 'PUBLIK_ADRESS'],
    [{ SPELSERVER_ADRESS: MILJO.SPELSERVER_ADRESS }, 'SPELSERVER_ADRESS'],
    [{ NODE_ENV: 'production' }, 'INGRESS_LAGE'],
    [{ VERCEL_GIT_COMMIT_SHA: 'a'.repeat(40) }, 'INGRESS_LAGE'],
    // Rätta adresser hjälper inte: läget hör aldrig hemma i molnet.
    [{ ...MILJO, VERCEL: '1' }, 'INGRESS_LAGE'],
  ];
  for (const [andrat, variabel] of fall) {
    logg.mock.resetCalls();
    const { port } = await startaKanal(t, { miljo: { ...miljo, ...andrat } });
    const vad = JSON.stringify(andrat);
    assert.deepEqual(logg.mock.calls.map(({ arguments: [rad] }) => rad), [`Bordets väg är stängd: ingress_ogiltig, ${variabel}.`], vad);
    assert.equal((await forsok(port, { huvuden: { ...HANDSLAG, ...WEBBLASARE } })).status, 503, vad);
    assert.deepEqual([await status(port, VAG), await status(port, '/shared-room/halsa')], [503, 200], vad);
  }
  assert.deepEqual(provningar, []);

  // Molnets tecken stänger bara det lokala läget, aldrig det vanliga.
  logg.mock.resetCalls();
  const { port } = await startaKanal(t, { miljo: { ...MILJO, NODE_ENV: 'production', VERCEL: '1', VERCEL_GIT_COMMIT_SHA: 'a'.repeat(40) } });
  assert.deepEqual([await status(port, VAG), logg.mock.callCount()], [426, 0]);
});
