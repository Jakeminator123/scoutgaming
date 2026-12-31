// Gemensamt för kanalens prov: miljön, en låtsad anslutning, en låtsad spelserver och nekade försök.
import { createHash } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { skapaRealtidskanal } from '../kanal.ts';

/** Det av provets kontext som hjälparna behöver. Provingången till bunten skickar in ett eget. */
export type Stadning = { after(gor: () => unknown): void };

export const PUBLIK = 'https://spel.example.test';
export const MOTOR = 'https://motor.example.test';
export const MILJO = { PUBLIK_ADRESS: PUBLIK, SPELSERVER_ADRESS: MOTOR, INGRESS_HEMLIGHET: 'prov-ingress-'.repeat(4) };
export const BORD = '3f0c1a52-7b1e-4c55-9d0a-2f6f1f0a9b11';
export const VAG = `/shared-room/${BORD}`;
export const ANSLUTNING = `v1.${'11111111-1111-4111-8111-111111111111'}.${'22222222-2222-4222-9222-222222222222'}`;

type Huvuden = Readonly<Record<string, string>>;
/** Det en webbläsare skickar med sin anslutning, utöver handslagets egna huvuden. */
export const WEBBLASARE: Huvuden = { host: 'spel.example.test', origin: PUBLIK, cookie: 'spelare=prov' };
/** Hela handslaget, för ett försök som skrivs för hand. */
export const HANDSLAG: Huvuden = {
  ...WEBBLASARE,
  connection: 'Upgrade',
  upgrade: 'websocket',
  'sec-websocket-version': '13',
  'sec-websocket-key': Buffer.from('prov-handslaget!').toString('base64'),
};

/** Ena sidan av en brygga. Listorna säger vad bryggan gjorde med den. */
export class LatsadAnslutning extends EventEmitter {
  readyState: 0 | 1 | 2 | 3 = WebSocket.OPEN;
  bufferedAmount = 0;
  pingar = 0;
  /** Bryggans egna svar på motpartens ping. */
  pongar = 0;
  brutna = 0;
  /** Sann: svarar inte på stängningen. */
  tyst = false;
  /** Falsk: svarar inte på bryggans ping, som en telefon utan nät. */
  svararPing = true;
  readonly skickat: { data: Buffer; binary: boolean }[] = [];
  readonly koder: (number | undefined)[] = [];
  readonly skal: (string | undefined)[] = [];

  send(data: Buffer, { binary }: { binary: boolean }, klar: (fel?: Error) => void): void {
    this.skickat.push({ data, binary });
    klar();
  }
  ping(): void {
    this.pingar++;
    if (this.svararPing) this.emit('pong', Buffer.alloc(0));
  }
  pong(): void {
    this.pongar++;
  }
  /** Bryggan stänger. */
  close(kod?: number, skal?: string): void {
    this.koder.push(kod);
    this.skal.push(skal);
    if (this.tyst) this.readyState = WebSocket.CLOSING;
    else this.stangs(kod, skal);
  }
  terminate(): void {
    this.brutna++;
    this.stangs(1006, '');
  }
  /** Motparten stänger. Värdena får vara fel, för det är motparten som väljer dem. */
  stangs(kod: unknown, skal?: unknown): void {
    this.readyState = WebSocket.CLOSED;
    this.emit('close', kod, skal);
  }
  /** Motparten skickar en ram. */
  far(text: string, binar = false): void {
    this.emit('message', Buffer.from(text), binar);
  }
  texter(): string[] {
    return this.skickat.map(({ data }) => data.toString());
  }
}

/** Startar servern på en ledig port och stänger den och dess anslutningar efter provet. */
export async function lyssna(t: Stadning, server: http.Server): Promise<number> {
  const uttag = new Set<net.Socket>();
  server.on('connection', (ett: net.Socket) => {
    uttag.add(ett);
    ett.once('close', () => uttag.delete(ett));
  });
  t.after(async () => {
    const stangd = new Promise((klar) => server.close(klar));
    for (const ett of uttag) ett.destroy();
    await stangd;
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return (server.address() as AddressInfo).port;
}

/** Spelserverns 101, skrivet för hand så att något kan följa med i samma skrivning. */
export function svar101(fraga: http.IncomingMessage, extra: readonly string[] = [], godkannande?: string): Buffer {
  const nyckel = createHash('sha1').update(`${fraga.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  const rader = ['Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${godkannande ?? nyckel}`, ...extra];
  return Buffer.from(`HTTP/1.1 101 Switching Protocols\r\n${rader.join('\r\n')}\r\n\r\n`);
}

export type Spelserver = {
  /** Anropen som nådde spelservern. */
  readonly fragor: http.IncomingMessage[];
  /** Kanalens anslutningar mot spelservern. */
  readonly uppstroms: WebSocket[];
  /** Klassen som skickas in i kanalen. Den byter spelserverns adress mot den lokala porten. */
  readonly WebSocket: typeof WebSocket;
};

/** En låtsad spelserver. gor får uttaget som det är och bestämmer själv vad som svaras. */
export async function latsadSpelserver(
  t: Stadning,
  gor: (fraga: http.IncomingMessage, uttag: Duplex, borjan: Buffer) => void,
): Promise<Spelserver> {
  const fragor: http.IncomingMessage[] = [];
  const uppstroms: WebSocket[] = [];
  const server = http.createServer().on('upgrade', (fraga, uttag, borjan) => {
    uttag.on('error', () => {});
    fragor.push(fraga);
    gor(fraga, uttag, borjan);
  });
  const port = await lyssna(t, server);
  // Kanalen ansluter till https-adressen. Värden följer med, så att ingressen ser samma anrop som i drift.
  class Lokal extends WebSocket {
    constructor(...[adress, underprotokoll, val]: ConstructorParameters<typeof WebSocket>) {
      const { host, pathname, search } = new URL(adress);
      super(`ws://127.0.0.1:${port}${pathname}${search}`, underprotokoll, { ...val, headers: { ...val.headers, host } });
      uppstroms.push(this);
    }
  }
  return { fragor, uppstroms, WebSocket: Lokal };
}

/** Startar kanalen och ger dess port. Motparter som inte svarar på stängningen bryts snabbt. */
export async function startaKanal(t: Stadning, val: Partial<Parameters<typeof skapaRealtidskanal>[0]> = {}): Promise<{ kanal: http.Server; port: number }> {
  const kanal = skapaRealtidskanal({ miljo: MILJO, commit: 'abc123', brygga: { closeTimeoutMs: 50 }, ...val });
  return { kanal, port: await lyssna(t, kanal) };
}

/** Spelserverns sida av anslutningen, öppnad av ws. */
export function taEmot(gor: (ws: WebSocket) => void): Parameters<typeof latsadSpelserver>[1] {
  const server = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 1 << 20, handleProtocols: () => false });
  return (fraga, uttag, borjan) => server.handleUpgrade(fraga, uttag, borjan, gor);
}

/** En anslutning som webbläsarens. Den avslutas efter provet. */
export function webblasare(t: Stadning, port: number, huvuden: Huvuden = WEBBLASARE, vag = VAG): WebSocket {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${vag}`, [], {
    headers: huvuden,
    followRedirects: false,
    perMessageDeflate: false,
    handshakeTimeout: 5_000,
    maxPayload: 1 << 20,
  });
  t.after(() => ws.on('error', () => {}).terminate());
  return ws;
}

/** Ett handslag som text. Ett huvud som är undefined skrivs inte. */
export function handslagstext(
  { metod = 'GET', vag = VAG, huvuden = HANDSLAG, extra = [] }: {
    metod?: string; vag?: string; huvuden?: Readonly<Record<string, string | undefined>>; extra?: readonly string[];
  } = {},
): Buffer {
  const rader = Object.entries(huvuden).flatMap(([namn, varde]) => (varde === undefined ? [] : [`${namn}: ${varde}`]));
  return Buffer.from(`${metod} ${vag} HTTP/1.1\r\n${[...rader, ...extra].join('\r\n')}\r\n\r\n`, 'latin1');
}

/** Koden och skälet när anslutningen stängs. events.once duger inte, för den kastar om ett fel kommer först. */
export const stangningen = (ws: WebSocket): Promise<[kod: number, skal: string]> =>
  new Promise((klar) => ws.once('close', (kod, skal) => klar([kod, String(skal)])));

/** Skriver ett handslag för hand och ger svarets huvuden. Så kan ett huvud saknas eller stå två gånger. */
export async function forsok(
  port: number,
  { borjan = Buffer.alloc(0), ...val }: Parameters<typeof handslagstext>[0] & { borjan?: Buffer } = {},
): Promise<{ status: number; svar: string }> {
  const uttag = net.connect(port, '127.0.0.1');
  uttag.write(Buffer.concat([handslagstext(val), borjan]));
  let svar = '';
  for await (const bit of uttag) {
    svar += String(bit);
    if (svar.includes('\r\n\r\n')) break;
  }
  return { status: Number(/^HTTP\/1\.1 (\d{3})/.exec(svar)?.[1]), svar };
}
