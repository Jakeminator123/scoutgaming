// Prövar webbläsarens anslutning och öppnar den mot spelservern.
// Webbläsaren får 101 först efter spelserverns 101, för det är spelservern som prövar sessionen.
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { ANSLUTNINGSHUVUD, bordUrVag, lasAnslutningshuvud, signera, type Ingress } from '@scout/grund-ingress';
import { WebSocket, WebSocketServer } from 'ws';
import { skapaBrygga, TAK, type Brygga } from './brygga.ts';

/** Spelserverns nej som webbläsaren får se. Allt annat blir 502. */
const VIDARE = new Set([400, 401, 403, 409, 429, 503, 504]);
/** Står något av dem två gånger kan kanalen och spelservern läsa olika värden. */
const EN_GANG = new Set([
  'host', 'origin', 'cookie', 'authorization', 'x-worker-id', 'upgrade', 'connection',
  'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-protocol',
]);
/** Bordet känner bara igen sessionens kaka. */
const ANDRA_BEVIS = ['authorization', 'x-worker-id', 'sec-websocket-protocol'];
const MAX_KAKA = 16_384;
/** Den största ramen från webbläsaren. Bara små lägesfrågor går den vägen. */
const MAX_RAM = 1_024;
/** Det som får följa med anropet: en ram och dess huvud på högst 14 byte. */
const MAX_BORJAN = MAX_RAM + 14;

type Svar = Readonly<{ status: number; namn: string | null }>;

/** Statuskoden som nekar anslutningen innan spelservern har kontaktats, annars null. */
function nekande(fraga: IncomingMessage, borjan: Buffer, ingress: Ingress): number | null {
  if (fraga.method !== 'GET') return 400;
  const sedda = new Set<string>();
  for (let i = 0; i < fraga.rawHeaders.length; i += 2) {
    const namn = String(fraga.rawHeaders[i]).toLowerCase();
    if (EN_GANG.has(namn) && sedda.has(namn)) return 403;
    sedda.add(namn);
  }
  if (borjan.length > MAX_BORJAN) return 403;
  const { host, origin, cookie, upgrade } = fraga.headers;
  if (upgrade?.toLowerCase() !== 'websocket') return 426;
  if (host !== new URL(ingress.publikAdress).host || origin !== ingress.publikAdress) return 403;
  if (ANDRA_BEVIS.some((namn) => fraga.headers[namn] !== undefined)) return 403;
  if (!cookie || cookie.length > MAX_KAKA) return 401;
  return null;
}

/** Skriver ett nekat handslag och släpper anslutningen. */
function neka(uttag: Duplex, status: number): void {
  uttag.once('finish', () => uttag.destroy());
  uttag.end(
    `HTTP/1.1 ${status} Rejected\r\nConnection: close\r\nCache-Control: private, no-store\r\nCDN-Cache-Control: no-store\r\nContent-Length: 0\r\n\r\n`,
  );
}

/** Väntar tills spelservern har öppnat eller nekat, eller tills anslutningen dit har gått. */
function spelserverns(uppstroms: WebSocket): Promise<Svar> {
  return new Promise((svara) => {
    const nej = (status: number) => svara({ status, namn: null });
    let namn: string | null = null;
    let trasigt = false;
    // ws ger upgrade innan svaret är prövat. Därför sparas huvudet bara, och används först vid open.
    uppstroms.once('upgrade', (svar) => {
      try {
        namn = lasAnslutningshuvud(svar.rawHeaders);
      } catch {
        trasigt = true;
      }
    });
    // Ett underprotokoll i svaret blir ett fel redan i ws, eftersom kanalen aldrig ber om något.
    uppstroms.once('open', () => (trasigt ? nej(502) : svara({ status: 101, namn })));
    uppstroms.once('unexpected-response', (_fraga, svar) => {
      nej(VIDARE.has(svar.statusCode ?? 0) ? Number(svar.statusCode) : 502);
    });
    // Kommer efter varje fel, och när bryggan avbryts för att webbläsaren har gett upp.
    uppstroms.once('close', () => nej(502));
  });
}

export function skapaHandslag(val: {
  ingress: Ingress | null;
  WebSocket?: typeof import('ws').WebSocket;
  WebSocketServer?: typeof import('ws').WebSocketServer;
  handslagMs?: number;
  brygga?: { closeTimeoutMs?: number };
}): { ta(fraga: IncomingMessage, uttag: Duplex, borjan: Buffer): void; stang(): void } {
  const { ingress, WebSocket: Klient = WebSocket, WebSocketServer: Server = WebSocketServer, handslagMs = TAK.kopplaMs } = val;
  const server = new Server({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: MAX_RAM,
    handleProtocols: () => false,
    // En ram per varv. Annars låser en enda webbläsare med många små ramar processen, och därmed alla bord.
    allowSynchronousEvents: false,
    // Bryggan svarar på ping, för den har ett tak för antalet.
    autoPong: false,
  });
  const bryggor = new Set<Brygga>();
  /** Anslutningshuvudet som ska med på webbläsarens 101. */
  const anslutningshuvuden = new WeakMap<IncomingMessage, string>();
  let stangd = false;

  server.on('headers', (rader, fraga) => {
    const namn = anslutningshuvuden.get(fraga);
    if (namn) rader.push(`${ANSLUTNINGSHUVUD}: ${namn}`);
  });

  async function oppna(fraga: IncomingMessage, uttag: Duplex, borjan: Buffer, dit: Ingress): Promise<void> {
    // Bara det här går uppströms. ws skriver handslagets egna huvuden på nytt.
    const { cookie = '', origin = '' } = fraga.headers;
    const huvuden = signera(new Headers({ cookie, origin }), dit);
    const uppstroms = new Klient(dit.spelserverAdress.replace('https:', 'wss:') + String(fraga.url), [], {
      headers: Object.fromEntries(huvuden),
      followRedirects: false,
      perMessageDeflate: false,
      handshakeTimeout: handslagMs,
      maxPayload: TAK.maxBuffrat,
    });
    const brygga = skapaBrygga(uppstroms, { stangMs: val.brygga?.closeTimeoutMs ?? TAK.stangMs });
    bryggor.add(brygga);
    void brygga.klar.then(() => bryggor.delete(brygga));
    const avbryt = () => brygga.avbryt();
    uttag.once('end', avbryt).once('close', avbryt);

    // Varje nej stänger uttaget, och det avbryter bryggan. ws nekar själv en ogiltig nyckel eller version.
    const { status, namn } = await spelserverns(uppstroms);
    if (status !== 101) {
      neka(uttag, status);
      return;
    }
    if (namn) anslutningshuvuden.set(fraga, namn);
    server.handleUpgrade(fraga, uttag, borjan, (webblasaren) => {
      // Från och med nu säger webbläsarens egen stängning vilken kod som gäller.
      uttag.removeListener('end', avbryt).removeListener('close', avbryt);
      void brygga.koppla(webblasaren);
    });
  }

  return {
    ta(fraga, uttag, borjan) {
      // Node har släppt uttaget. Utan en egen felhanterare fäller ett avbrott hela processen, och därmed alla bord.
      uttag.on('error', () => {});
      if (bordUrVag(fraga.url) === null) neka(uttag, 404);
      else if (!ingress || stangd) neka(uttag, 503);
      else {
        const status = nekande(fraga, borjan, ingress);
        if (status) neka(uttag, status);
        else oppna(fraga, uttag, borjan, ingress).catch(() => neka(uttag, 502));
      }
    },
    stang() {
      stangd = true;
      for (const brygga of bryggor) brygga.avbryt();
    },
  };
}
