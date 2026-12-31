// Den enda lyssnaren på upgrade: vem som får uttaget, och svaret till den som inte får det. Siffran är raden i det gamla
// provet, test/rooms/game-upgrade-dispatcher.mjs.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { test } from 'node:test';
import { provaIngress, type Provning } from '@scout/grund-ingress';
import type { Kanaltjanst } from '../typer.ts';
import { kopplaUppgradering } from '../uppgradering.ts';
import { ANSLUTNINGSVAG, BORD, INGRESS, signeradFraga, tvattade, varv } from './hjalp.ts';

/** Serverns uttag. svar är allt som skrevs till klienten. */
class Uttag extends EventEmitter {
  destroyed = false;
  bytesWritten = 0;
  svar = '';
  end(text: string, klar?: () => void): this {
    this.svar += text;
    this.bytesWritten += Buffer.byteLength(text);
    klar?.();
    return this;
  }
  destroy(): this {
    if (!this.destroyed) {
      this.destroyed = true;
      this.emit('close');
    }
    return this;
  }
}

const HANDSLAG = { cookie: 'prov=1', connection: 'Upgrade', upgrade: 'websocket' };

function uppstallning(slapp: Kanaltjanst['uppgradera'], prova: (begaran: IncomingMessage) => Provning = (b) => provaIngress(b, INGRESS)) {
  const server = new EventEmitter();
  const uppgradering = kopplaUppgradering(server as Server, { prova, slapp });
  const uppgradera = (vag: string, huvuden: Record<string, string | undefined> = {}): Uttag => {
    const uttag = new Uttag();
    const fraga = signeradFraga(vag, { huvuden: { ...HANDSLAG, ...huvuden } });
    server.emit('upgrade', { url: vag, method: 'GET', headers: fraga.huvuden, rawHeaders: Object.entries(fraga.huvuden).flat() }, uttag, Buffer.from('borjan'));
    return uttag;
  };
  return { server, uppgradering, uppgradera };
}
const statusar = (uttag: Uttag): string[] => [...uttag.svar.matchAll(/HTTP\/1\.1 (\d+)/g)].map(([, status]) => status!);
/** Svaret är helt, utan cache, och uttaget är släppt. */
function nekad(uttag: Uttag, status: string): void {
  assert.deepEqual(statusar(uttag), [status]);
  assert.match(uttag.svar, /\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: 0\r\n\r\n$/);
  assert.equal(uttag.destroyed, true);
}

// game-upgrade-dispatcher 14
test('en enda lyssnare lämnar uttaget och början till kanalen, med tvättade huvuden', () => {
  const fick: unknown[] = [];
  const { server, uppgradera } = uppstallning((begaran, uttag, borjan, huvuden) => void fick.push([begaran.url, uttag, borjan.toString(), huvuden]));
  const uttag = uppgradera(ANSLUTNINGSVAG);
  assert.equal(server.listenerCount('upgrade'), 1);
  assert.deepEqual(fick, [[ANSLUTNINGSVAG, uttag, 'borjan', tvattade(HANDSLAG)]]);
  assert.deepEqual([uttag.svar, uttag.destroyed], ['', false], 'kanalen svarar själv');
});

// game-upgrade-dispatcher 23
test('vägen når kanalen precis som den kom, och bara bordets väg gör det', () => {
  const vagar: unknown[] = [];
  const { uppgradera } = uppstallning((begaran) => void vagar.push(begaran.url));
  uppgradera(ANSLUTNINGSVAG);
  assert.deepEqual(vagar, [ANSLUTNINGSVAG]);
  for (const vag of [`${ANSLUTNINGSVAG}?aktor=annan`, `${ANSLUTNINGSVAG}#del`, `${ANSLUTNINGSVAG}/`, '/shared-room', `/shared-room-annan/${BORD}`,
    `https://annan.invalid/shared-room/${BORD}`, '/speech-stream', '/okand']) nekad(uppgradera(vag), '421');
  assert.equal(vagar.length, 1);
});

// game-upgrade-dispatcher 31
test('en väg som finns men inte är en anslutning får 404', () => {
  const { uppgradera } = uppstallning(() => assert.fail('kanalen fick uttaget'));
  nekad(uppgradera('/halsa'), '404');
  const kommando = uppstallning(() => assert.fail('kanalen fick uttaget'), () => ({ ok: true, slag: 'kommando', huvuden: {} }));
  nekad(kommando.uppgradera(ANSLUTNINGSVAG), '404');
});

// game-upgrade-dispatcher 36
test('ingressens nej går före allt annat, och en ny lyssnare tar inte över', () => {
  const { uppgradera, server } = uppstallning(() => assert.fail('kanalen fick uttaget'));
  for (const huvuden of [{ 'x-scout-hemlighet': undefined }, { host: 'annan.example.test' }, { cookie: undefined }]) {
    nekad(uppgradera(ANSLUTNINGSVAG, huvuden), '421');
  }
  assert.equal(server.listenerCount('upgrade'), 1);
  const fel = uppstallning(() => assert.fail('kanalen fick uttaget'), () => ({ ok: false, status: 405 }));
  nekad(fel.uppgradera(ANSLUTNINGSVAG), '405');
});

// game-upgrade-dispatcher 44
test('ett fel i kanalen eller i prövningen ger ett enda 503 utan feltext', async () => {
  const kastar = (): never => {
    throw new Error('HEMLIG_FELTEXT');
  };
  const nekar = (() => Promise.reject(new Error('HEMLIG_FELTEXT'))) as unknown as Kanaltjanst['uppgradera'];
  for (const [slapp, prova] of [[kastar], [nekar], [() => assert.fail('kanalen fick uttaget'), kastar]] as const) {
    const uttag = uppstallning(slapp, prova).uppgradera(ANSLUTNINGSVAG);
    await varv();
    nekad(uttag, '503');
    assert.equal(uttag.svar.includes('HEMLIG_FELTEXT'), false);
  }
});

// game-upgrade-dispatcher 52
test('ett fel efter att kanalen har svarat bryter förbindelsen utan ett svar till', async () => {
  const { uppgradera } = uppstallning(((_begaran: unknown, uttag: Duplex) => {
    uttag.end('HTTP/1.1 101 Switching Protocols\r\n\r\n');
    return Promise.reject(new Error('efter 101'));
  }) as unknown as Kanaltjanst['uppgradera']);
  const uttag = uppgradera(ANSLUTNINGSVAG);
  await varv();
  assert.deepEqual([statusar(uttag), uttag.destroyed], [['101'], true]);
});

// game-upgrade-dispatcher 56
test('efter stoppa nekas en ny uppgradering med 503, och de öppna rörs inte', () => {
  let oppna = 0;
  const { server, uppgradering, uppgradera } = uppstallning(() => void oppna++);
  const forsta = uppgradera(ANSLUTNINGSVAG);
  let sedda = 0;
  server.on('upgrade', () => sedda++);
  uppgradering.stoppa();
  uppgradering.stoppa();
  nekad(uppgradera(ANSLUTNINGSVAG), '503');
  nekad(uppgradera(ANSLUTNINGSVAG, { host: 'annan.example.test' }), '421');
  assert.deepEqual([oppna, sedda, forsta.destroyed, forsta.svar], [1, 2, false, '']);
});

test('servern får stängas och öppnas igen utan att lyssnaren försvinner', () => {
  let oppna = 0;
  const { server, uppgradera } = uppstallning(() => void oppna++);
  // Så går starten till: prövningen på 127.0.0.1 stänger servern innan den öppnas utåt.
  server.emit('close');
  uppgradera(ANSLUTNINGSVAG);
  assert.equal(oppna, 1);
});

test('en förbindelse som bryts fäller inte processen, vare sig den nekas eller släpps in', () => {
  const { uppgradera } = uppstallning(() => {});
  for (const vag of [ANSLUTNINGSVAG, '/okand']) {
    const uttag = uppgradera(vag);
    assert.doesNotThrow(() => uttag.emit('error', new Error('ECONNRESET')));
    assert.equal(uttag.destroyed, true);
  }
});
