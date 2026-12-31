// Handslaget, taken för det som kommer in och stängningen. Kanalen är bara för läsning.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { ANSLUTNINGSHUVUD, bordUrVag } from '@scout/grund-ingress';
import { type Kanal, skyddad, type SpelarAktor } from '@scout/grund-konton/kanal';
import type { Stangningsskal } from '@scout/spel-blackjack/kontrakt/kommandon';
import { WebSocket, WebSocketServer } from 'ws';
import type { Bindning, Huvuden, Kanaltjanst, Klocka, Logga } from '../typer.ts';
import { TilltradeFel } from './tilltrade.ts';

/** Förvalen står efter varje fält. Bara prov anger egna. */
export type Anslutningstak = Readonly<{
  /** 2 000. Sedan 504. */
  handslagMs: number;
  /** 128 handslag i kö. Sedan 503. */
  iKo: number;
  /** 128 öppna anslutningar. Sedan stängs den nya med 1013. */
  oppna: number;
  /** 8 för samma konto. Sedan stängs kontots äldsta med 1013, så att en spelare aldrig tar alla platser. */
  perKonto: number;
  /** 1 024. */
  storstaMeddelandeByte: number;
  /** 10 ping in på pingfonsterMs, 10 000. Sedan 1008. */
  pingIn: number;
  pingfonsterMs: number;
  /** 25 000 mellan två ping ut. Den som inte har svarat när nästa ska gå stängs med 1011. */
  pingUtMs: number;
  /** 1 000 från en stängning tills förbindelsen bryts. */
  nadMs: number;
}>;
const TAK: Anslutningstak = {
  handslagMs: 2_000, iKo: 128, oppna: 128, perKonto: 8, storstaMeddelandeByte: 1_024, pingIn: 10, pingfonsterMs: 10_000, pingUtMs: 25_000,
  nadMs: 1_000,
};

// Stängningen --------------------------------------------------------------------------------------------------------

/** orsak är för loggen. Webbläsaren får bara koden och skälet. */
export type Stangning = Readonly<{ kod: number; skal: string; orsak: string }>;

export const nej = (skal: Stangningsskal, orsak: string): Stangning => ({ kod: 1008, skal, orsak });
const FASTA_ORD = { 1011: 'otillganglig', 1012: 'omstart', 1013: 'fullt' } as const;
export const avbrott = (kod: keyof typeof FASTA_ORD, orsak: string): Stangning => ({ kod, skal: FASTA_ORD[kod], orsak });

const SERVERNS = new WeakMap<WebSocket, Stangning>();
/** Den enda vägen att stänga från servern. Den första stängningen gäller, och det är den som lämnas tillbaka. */
export function stangMed(ws: WebSocket, stangning: Stangning): Stangning {
  const forsta = SERVERNS.get(ws);
  if (forsta) return forsta;
  SERVERNS.set(ws, stangning);
  ws.close(stangning.kod, stangning.skal);
  return stangning;
}
/** undefined: servern har inte stängt anslutningen. */
export const serverns = (ws: WebSocket): Stangning | undefined => SERVERNS.get(ws);

// Handslaget ---------------------------------------------------------------------------------------------------------

/** Säger vilken process som svarade. Aldrig ett värdnamn eller något ur miljön. */
const PROCESS = randomUUID();
/** Ett nekat handslag som webbläsarens sida får veta orsaken till. Allt annat blir 503. */
const SLAPPS_IGENOM = new Set([401, 403, 409, 429]);
/** Huvudet före en ram är högst 14 byte. */
const RAMHUVUD = 14;

type Utfall = { bindning: Bindning } | { skal: Stangningsskal } | { status: number };

/** Skriver ett nekat handslag och släpper uttaget. */
function neka(uttag: Duplex, status: number): void {
  if (uttag.destroyed) return;
  uttag.once('finish', () => uttag.destroy());
  uttag.end(`HTTP/1.1 ${status} Rejected\r\nConnection: close\r\nCache-Control: private, no-store\r\nContent-Length: 0\r\n\r\n`);
}

/** prova kastar TilltradeFel. koppla får anslutningen efter 101, och anslutningId är värdet i x-scout-anslutning. */
export function skapaAnslutning(
  { kanal, klocka, logga, prova, koppla }: {
    kanal: Kanal;
    klocka: Klocka;
    logga: Logga;
    prova: (aktor: SpelarAktor, bordId: string, avbryt: AbortSignal) => Promise<Bindning>;
    koppla: (ws: WebSocket, bindning: Bindning, anslutningId: string) => void;
  },
  tak: Partial<Anslutningstak> = {},
): { uppgradera: Kanaltjanst['uppgradera']; stang(): Promise<void> } {
  const { handslagMs, iKo, oppna, perKonto, storstaMeddelandeByte, pingIn, pingfonsterMs, pingUtMs, nadMs } = { ...TAK, ...tak };
  const serverval = {
    noServer: true as const,
    perMessageDeflate: false,
    maxPayload: storstaMeddelandeByte,
    handleProtocols: () => false as const,
    // En ram per varv. Annars låser en enda anslutning med många små ramar processen, och därmed alla bord.
    allowSynchronousEvents: false,
    // Servern svarar själv på ping, för den har ett tak för antalet.
    autoPong: false,
    // Gäller varje stängning, vem som än begär den. Utan den väntar ws i 30 sekunder på en motpart som inte svarar.
    closeTimeout: nadMs,
  };
  const server = new WebSocketServer(serverval);
  /** Handslagen som väntar på ett svar. Ett anrop avbryter handslaget. */
  const vantande = new Set<() => void>();
  /** Allt som har fått 101 och inte är stängt, äldst först. Värdet är kontot, och null för den som inte släpptes in. */
  const anslutningar = new Map<WebSocket, string | null>();
  /** De som tar en plats. En nekad gör det aldrig, och en som stängs lämnar sin genast, också när motparten inte svarar. */
  const inne = () => [...anslutningar].filter(([ws, kontoId]) => kontoId !== null && ws.readyState === WebSocket.OPEN);
  const tagna = new WeakSet<Duplex>();
  const namn = new WeakMap<IncomingMessage, string>();
  let stoppad: Promise<void> | undefined;

  server.on('headers', (rader, begaran) => {
    const varde = namn.get(begaran);
    if (varde !== undefined) rader.push(`${ANSLUTNINGSHUVUD}: ${varde}`);
  });
  /** De som har fått en ping och inte svarat än. */
  const utanSvar = new WeakSet<WebSocket>();
  const pingar = setInterval(() => {
    for (const ws of anslutningar.keys()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      // Inget svar på en hel period: förbindelsen är borta utan att ha stängts. Den ska varken hålla en plats eller en närvaro.
      if (utanSvar.has(ws)) {
        stangMed(ws, avbrott(1011, 'ping_utan_svar'));
        continue;
      }
      utanSvar.add(ws);
      ws.ping();
    }
  }, pingUtMs);
  pingar.unref();

  /** Sessionen prövas av skyddad, och sedan bordet. Ett nej till en inloggad spelare har ett skäl. */
  async function provaSpelaren(vag: string, bordId: string, huvuden: Huvuden, avbryt: AbortSignal): Promise<Utfall> {
    let utfall: Utfall | undefined;
    const verk = skyddad(kanal, { yta: 'player' }, async (aktor) => {
      try {
        utfall = { bindning: await prova(aktor, bordId, avbryt) };
      } catch (fel) {
        if (!(fel instanceof TilltradeFel)) throw fel;
        utfall = { skal: fel.skal };
      }
      return new Response(null, { status: 204 });
    });
    const { status } = await verk(new Request(kanal.ursprung + vag, { headers: huvuden, signal: avbryt }));
    return utfall ?? { status: SLAPPS_IGENOM.has(status) ? status : 503 };
  }

  function vaktaInkommande(ws: WebSocket): void {
    const tider: number[] = [];
    ws.on('message', () => stangMed(ws, nej('nekad', 'meddelande_in')));
    ws.on('ping', (data) => {
      const nu = klocka.nu();
      tider.push(nu);
      if (tider.length > pingIn && nu - tider.shift()! < pingfonsterMs) stangMed(ws, nej('nekad', 'for_manga_ping'));
      else ws.pong(data);
    });
  }

  function ta101(begaran: IncomingMessage, uttag: Duplex, borjan: Buffer, borjade: number, utfall: Exclude<Utfall, { status: number }>): void {
    const anslutning = `v1.${PROCESS}.${randomUUID()}`;
    if ('bindning' in utfall) namn.set(begaran, anslutning);
    // ws nekar själv en ogiltig nyckel eller version, och då körs funktionen aldrig.
    server.handleUpgrade(begaran, uttag, borjan, (ws) => {
      anslutningar.set(ws, null);
      ws.on('close', () => anslutningar.delete(ws));
      ws.on('pong', () => utanSvar.delete(ws));
      // Utan en lyssnare fäller ett fel hela processen. Vid en trasig ram har ws redan stängt med sin egen kod.
      ws.on('error', () => stangMed(ws, avbrott(1011, 'anslutningsfel')));
      if ('skal' in utfall) {
        stangMed(ws, nej(utfall.skal, 'nekad'));
        return;
      }
      const { kontoId } = utfall.bindning.aktor;
      const egna = inne().filter(([, ett]) => ett === kontoId);
      // Den äldsta och inte den nya: en förbindelse som dog utan att stängas ska inte hålla spelaren ute från sin egen hand.
      if (egna.length >= perKonto) stangMed(egna[0]![0], avbrott(1013, 'for_manga_fran_kontot'));
      if (inne().length >= oppna) {
        logga({ slag: 'bord_stangd', anslutning, av: 'server', ...stangMed(ws, avbrott(1013, 'for_manga_anslutningar')), alderMs: 0, ramar: 0 });
        return;
      }
      anslutningar.set(ws, kontoId);
      vaktaInkommande(ws);
      try {
        koppla(ws, utfall.bindning, anslutning);
      } catch {
        stangMed(ws, avbrott(1011, 'internt'));
        return;
      }
      logga({ slag: 'bord_ansluten', anslutning, tidMs: klocka.nu() - borjade });
    });
    uttag.resume();
  }

  async function taHandslaget(begaran: IncomingMessage, uttag: Duplex, borjan: Buffer, huvuden: Huvuden, vag: string, bordId: string): Promise<void> {
    const borjade = klocka.nu();
    const avbryt = new AbortController();
    const avbrutet = new Promise<null>((klar) => avbryt.signal.addEventListener('abort', () => klar(null), { once: true }));
    const bryt = (): void => {
      avbryt.abort();
      uttag.destroy();
    };
    const timer = setTimeout(() => {
      avbryt.abort();
      neka(uttag, 504);
    }, handslagMs);
    vantande.add(bryt);
    uttag.once('end', bryt).once('close', bryt);
    // Det som kommer före 101 ligger kvar i uttaget tills ws har tagit över.
    uttag.pause();
    try {
      const utfall = await Promise.race([provaSpelaren(vag, bordId, huvuden, avbryt.signal), avbrutet]);
      if (utfall === null) return;
      if ('status' in utfall) neka(uttag, utfall.status);
      else ta101(begaran, uttag, borjan, borjade, utfall);
    } finally {
      clearTimeout(timer);
      vantande.delete(bryt);
      uttag.off('end', bryt).off('close', bryt);
    }
  }

  return {
    uppgradera(begaran, uttag, borjan, huvuden) {
      if (tagna.has(uttag)) return;
      tagna.add(uttag);
      // Node har släppt uttaget. Utan en egen felhanterare fäller ett avbrott hela processen.
      uttag.on('error', () => {});
      const { method, url: vag = '' } = begaran;
      const bordId = bordUrVag(vag);
      // Ingressen har redan prövat det mesta. Värden, ursprunget och sessionen prövas av skyddad.
      const trasig = method !== 'GET' || huvuden['upgrade']?.toLowerCase() !== 'websocket'
        || huvuden['sec-websocket-protocol'] !== undefined || borjan.length > storstaMeddelandeByte + RAMHUVUD;
      if (stoppad) neka(uttag, 503);
      else if (bordId === null || trasig) neka(uttag, 403);
      else if (vantande.size >= iKo) neka(uttag, 503);
      else if (!uttag.destroyed) {
        // Node kan använda samma minne igen medan handslaget väntar.
        taHandslaget(begaran, uttag, Buffer.from(borjan), huvuden, vag, bordId).catch(() => uttag.destroy());
      }
    },
    stang() {
      stoppad ??= (async () => {
        clearInterval(pingar);
        for (const bryt of vantande) bryt();
        // Stängningsramen ska hinna fram: utan den ser webbläsaren 1006 i stället för 1012.
        await Promise.all([...anslutningar.keys()].map((ws) => new Promise<void>((klar) => {
          ws.once('close', () => klar());
          stangMed(ws, avbrott(1012, 'omstart'));
        })));
      })();
      return stoppad;
    },
  };
}
