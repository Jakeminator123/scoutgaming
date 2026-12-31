// Hela kedjan på 127.0.0.1, mot provdatabasen: webbens signering, realtidskanalen och en riktig spelserver. Webbläsarna i
// proven känner bara den publika adressen. Webbens lyssnare gör det ytor/webb/proxy.ts gör med ett anrop till spelet, med
// ingressens egen kod: Next går inte att starta här.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import http, { type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { lasIngress, signera, signeradVag } from '@scout/grund-ingress';
import { kontrolleraBocker } from '@scout/grund-planbok/bocker';
import { secureRandom } from '@scout/grund-slump/kalla';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { nyProvdatabas, type Provdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur, NU, sparraNat } from '@scout/prov-fixtur';
import { type Provperson, provaktor } from '@scout/prov-fixtur/aktor';
import { skapaRealtidskanal } from '@scout/tjanster-realtidskanal';
import { skapaSpelserver } from '@scout/tjanster-spelserver';
import { WebSocket } from 'ws';

export const PUBLIK = 'https://spel.example.test';
export const MOTOR = 'https://motor.example.test';
export const BORDET = ID.bord.oppet;
/** Startkrediten i fixturen. */
export const SALDO = 100_000;
const MILJO = { PUBLIK_ADRESS: PUBLIK, SPELSERVER_ADRESS: MOTOR, INGRESS_HEMLIGHET: 'prov-ingress-'.repeat(4) };
const INGRESS = lasIngress(MILJO)!;
export const PUBLIK_VARD = new URL(PUBLIK).host;
export const MOTORNS_VARD = new URL(MOTOR).host;

export type Falt = Readonly<Record<string, unknown>>;
/** Ett huvud som är undefined skickas inte, också ett av webbläsarens egna. */
export type Huvuden = Readonly<Record<string, string | undefined>>;
export type Provsvar = Readonly<{ status: number; huvuden: IncomingHttpHeaders; text: string; json: () => unknown }>;
export type Ram = Readonly<{ type: string; roomId: string; snapshot: Bordslage; presentation: Presentation | null }>;
/** Koden och skälet när anslutningen stängs. Statusen i stället när handslaget nekas. */
export type Stangd = Readonly<{ kod: number; skal: string } | { status: number }>;
/** En rad som spelservern hade skrivit i sin logg. */
export type Loggrad = Readonly<{ slag: string } & Record<string, string | number | boolean | null>>;

/** Webbläsarens sida av en anslutning. ramar är alla som har kommit, i den ordning de kom. */
export type Anslutning = Readonly<{
  ws: WebSocket;
  ramar: readonly Ram[];
  /** Huvudena på kanalens 101. */
  oppnad: Promise<IncomingHttpHeaders>;
  /**
   * Den första ramen som uppfyller villkoret, också en som redan har kommit. Faller efter valMs, 10 000 om inget sägs, och
   * genast när anslutningen stängs utan en sådan ram.
   */
  ram(villkor: (ram: Ram) => boolean, valMs?: number): Promise<Ram>;
  stangd: Promise<Stangd>;
}>;

/** En inloggad person som bara känner den publika adressen: kommandon och frågor till webben, anslutningen till kanalen. */
export type Webblasare = Readonly<{
  kontoId: string;
  kaka: string;
  /** Kommandot som klienten skickar det. Utan commandId får det ett nytt nummer. */
  fraga(op: string, falt?: Falt, val?: { commandId?: string; bordId?: string; huvuden?: Huvuden }): Promise<Provsvar>;
  /** Samma sak, och svaret ska vara 200. */
  skicka(op: string, falt?: Falt, commandId?: string): Promise<Kommandosvar>;
  /** En läsning genom webben. */
  hamta(vag: string): Promise<Provsvar>;
  /** Webbläsarens fetch, för klientens egen kod: kroppen går fram byte för byte. Kastar när förbindelsen bryts, och vid ett avbrott. */
  fetch(vag: string, val: RequestInit): Promise<Response>;
  anslut(val?: { bordId?: string; vag?: string; huvuden?: Huvuden }): Anslutning;
  /** Ansluter och väntar på den första ramen. */
  lyssna(): Promise<Anslutning>;
}>;

export type Kedja = Readonly<{
  bas: Provdatabas;
  /** Världens klocka. Den går som vanligt från fixturens tid, också över en omstart, och provet kan flytta fram den. */
  klocka: { nu(): number; till(vid: number): void };
  /** Spelserverns loggrader, från alla som har startats. */
  logg: readonly Loggrad[];
  webblasare(vem: Provperson): Promise<Webblasare>;
  /** Webben tappar nästa svar från spelservern: webbläsaren får en bruten förbindelse. Löftet ger det spelservern svarade. */
  tappaNastaSvar(): Promise<Provsvar>;
  /** Rakt till spelserverns port, förbi webben och kanalen, med bara de huvuden som skickas in. */
  tillSpelservern(vag: string, val: { metod?: string; huvuden: Huvuden; kropp?: string }): Promise<Provsvar>;
  /** Som när processen får SIGTERM: inget nytt tas emot och anslutningarna stängs, men porten är kvar. */
  stoppaTjansten(): Promise<void>;
  /** Hela spelservern. Ger antalet förbindelser som den inte stängde själv. */
  stoppaSpelservern(): Promise<number>;
  /** En ny spelserver mot samma databas, på en ny port. Den förra stoppas först. */
  startaSpelservern(): Promise<void>;
  /** server.close(), som vid SIGTERM. Ger antalet förbindelser som kanalen inte stängde själv. */
  stangKanalen(): Promise<number>;
  startaKanalen(): Promise<void>;
}>;

type Lyssnare = { port: number; stang(): Promise<number> };
type Fraga = { metod?: string; huvuden: Huvuden; kropp?: string; avbryt?: AbortSignal };

const satta = (huvuden: Huvuden): Record<string, string> =>
  Object.fromEntries(Object.entries(huvuden).filter((ett): ett is [string, string] => ett[1] !== undefined));

/**
 * På en ledig port på 127.0.0.1. stang ger servern en sekund att stänga sina förbindelser själv, bryter resten och säger
 * hur många det var. Node räknar inte en uppgraderad förbindelse till serverns, så de väntas in var för sig.
 */
async function lyssna(server: http.Server, stangServern: () => unknown = () => server.close()): Promise<Lyssnare> {
  const uttag = new Set<Socket>();
  server.on('connection', (ett: Socket) => {
    uttag.add(ett);
    ett.once('close', () => uttag.delete(ett));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let stangs: Promise<number> | undefined;
  return {
    port: (server.address() as AddressInfo).port,
    stang: () => (stangs ??= (async () => {
      const stangd = once(server, 'close');
      try {
        await stangServern();
      } finally {
        // Inte once: den faller när en förbindelse bryts med ett fel, och det är också en stängning.
        const tomt = Promise.all([stangd, ...Array.from(uttag, (ett) => new Promise((klar) => ett.once('close', klar)))]);
        await Promise.race([tomt, vanta(1_000, undefined, { ref: false })]);
      }
      const brutna = uttag.size;
      for (const ett of uttag) ett.destroy();
      await stangd;
      return brutna;
    })()),
  };
}

async function hamta(port: number, vag: string, { metod, huvuden, kropp, avbryt }: Fraga): Promise<Provsvar> {
  // Inte fetch: den väljer själv värden.
  const begaran = http.request({
    host: '127.0.0.1', port, path: vag, method: metod ?? (kropp === undefined ? 'GET' : 'POST'), headers: satta(huvuden), agent: false,
    ...(avbryt && { signal: avbryt }),
  });
  begaran.end(kropp);
  const [svar] = (await once(begaran, 'response')) as [http.IncomingMessage];
  return somSvar(svar);
}

async function somSvar(svar: http.IncomingMessage): Promise<Provsvar> {
  const text = Buffer.concat(await svar.toArray()).toString();
  return { status: svar.statusCode!, huvuden: svar.headers, text, json: () => JSON.parse(text) as unknown };
}

/**
 * Webbens del: bara kommandot och skobeviset går vidare, signerade och med spelserverns värd. Anslutningen signeras av
 * kanalen, och allt annat är webbens egna sidor, som inte finns här.
 */
function skapaWebb(spelserverport: () => number, tappas: () => ((svar: Provsvar) => void) | undefined): http.Server {
  return http.createServer((fraga, svar) => {
    const { method: metod = 'GET', url: vag = '' } = fraga;
    const slag = signeradVag(metod, vag);
    if (slag !== 'kommando' && slag !== 'skobevis') {
      fraga.resume();
      svar.writeHead(404, { 'Content-Length': 0 }).end();
      return;
    }
    const inkomna = new Headers();
    for (let nr = 0; nr < fraga.rawHeaders.length; nr += 2) inkomna.append(fraga.rawHeaders[nr]!, fraga.rawHeaders[nr + 1]!);
    const signerade = signera(inkomna, INGRESS);
    signerade.set('host', MOTORNS_VARD);
    const vidare = http.request({
      host: '127.0.0.1', port: spelserverport(), path: vag, method: metod, headers: Object.fromEntries(signerade), agent: false,
    });
    vidare.once('response', (uppifran) => {
      const tappat = tappas();
      if (tappat) {
        // Spelservern har svarat, så kommandot är sparat. Webbläsaren får aldrig veta det.
        void somSvar(uppifran).then(tappat).finally(() => svar.destroy());
        return;
      }
      svar.writeHead(uppifran.statusCode!, uppifran.headers);
      uppifran.pipe(svar);
    });
    // Spelservern går inte att nå.
    vidare.once('error', () => (svar.headersSent ? svar.destroy() : svar.writeHead(502, { 'Content-Length': 0 }).end()));
    fraga.pipe(vidare);
  });
}

/** Tre lyssnare mot en egen databas med fixturen. Efter provet stängs allt, och sedan prövas böckerna. */
export async function nyKedja(t: TestContext): Promise<Kedja> {
  const anslutningar = new Set<WebSocket>();
  let bas: Provdatabas | undefined;
  let spelserver: (Lyssnare & { stoppaTjansten(): Promise<void> }) | undefined;
  const logg: Loggrad[] = [];
  let [kanal, webb]: (Lyssnare | undefined)[] = [];
  // Före databasen: Node kör krokarna i den ordning de läggs till, och databasen ska stängas sist.
  t.after(async () => {
    if (!bas) return;
    try {
      for (const ws of anslutningar) ws.terminate();
      for (const lyssnare of [kanal, spelserver, webb]) await lyssnare?.stang();
      assert.deepEqual(await kontrolleraBocker(bas.admin), [], 'böckerna stämmer inte');
    } catch (fel) {
      // Node hoppar över resten av krokarna när en faller.
      await bas.stang();
      throw fel;
    }
  });
  bas = await nyProvdatabas(t);
  const databas = bas;
  // Kedjan når aldrig något utanför den egna datorn. Spärrens krok läggs sist, så att den inte hindrar städningen.
  sparraNat(t);
  await laggInFixtur(databas.admin);
  const pool = databas.som('spelserver');

  const borjan = performance.now();
  let fram = 0;
  const nu = (): number => NU.getTime() + Math.floor(performance.now() - borjan) + fram;
  const klocka = { nu, till: (vid: number): void => void (fram += Math.max(0, vid - nu())) };

  async function startaSpelservern(): Promise<void> {
    await spelserver?.stang();
    const ny = skapaSpelserver({ ingress: INGRESS, pool, slump: secureRandom(), klocka, commit: null, karnsumma: null, logga: (rad) => void logg.push(rad) });
    await ny.starta();
    const lyssnare = await lyssna(ny.server, async () => {
      try {
        await ny.stang();
      } finally {
        ny.server.close();
        ny.server.closeAllConnections();
      }
    });
    spelserver = { ...lyssnare, stoppaTjansten: () => ny.stang() };
  }
  async function startaKanalen(): Promise<void> {
    await kanal?.stang();
    // Kanalen ansluter till spelserverns https-adress. Värden följer med, så att ingressen ser samma anrop som i drift.
    class Lokal extends WebSocket {
      constructor(...[adress, underprotokoll, val]: ConstructorParameters<typeof WebSocket>) {
        const { host, pathname, search } = new URL(adress);
        super(`ws://127.0.0.1:${spelserver!.port}${pathname}${search}`, underprotokoll, { ...val, headers: { ...val.headers, host } });
      }
    }
    kanal = await lyssna(skapaRealtidskanal({ miljo: MILJO, commit: null, WebSocket: Lokal, brygga: { closeTimeoutMs: 50 } }));
  }
  let tappat: ((svar: Provsvar) => void) | undefined;
  const tappas = (): typeof tappat => {
    const nasta = tappat;
    tappat = undefined;
    return nasta;
  };
  await startaSpelservern();
  await startaKanalen();
  webb = await lyssna(skapaWebb(() => spelserver!.port, tappas));
  const tillWebben = (vag: string, fraga: Fraga): Promise<Provsvar> => hamta(webb!.port, vag, fraga);

  function anslut(kaka: string, val: { bordId?: string; vag?: string; huvuden?: Huvuden } = {}): Anslutning {
    const { bordId = BORDET, vag = `/shared-room/${bordId}`, huvuden = {} } = val;
    const ws = new WebSocket(`ws://127.0.0.1:${kanal!.port}${vag}`, [], {
      headers: satta({ host: PUBLIK_VARD, origin: PUBLIK, cookie: kaka, ...huvuden }),
      followRedirects: false, perMessageDeflate: false, handshakeTimeout: 10_000, maxPayload: 1 << 20,
    });
    anslutningar.add(ws);
    const ramar: Ram[] = [];
    const vantande = new Set<() => void>();
    let slutet: Stangd | undefined;
    ws.on('message', (data) => {
      ramar.push(JSON.parse(data.toString()) as Ram);
      for (const prova of vantande) prova();
    });
    ws.on('error', () => {});
    const oppnad = new Promise<IncomingHttpHeaders>((klar) => ws.once('upgrade', (svar) => klar(svar.headers)));
    const stangd = new Promise<Stangd>((klar) => {
      const slut = (utfall: Stangd): void => {
        slutet ??= utfall;
        klar(slutet);
        for (const prova of vantande) prova();
      };
      ws.once('unexpected-response', (_, svar) => {
        svar.resume();
        slut({ status: svar.statusCode! });
        ws.terminate();
      });
      ws.once('close', (kod, skal) => {
        anslutningar.delete(ws);
        slut({ kod, skal: skal.toString() });
      });
    });
    const ram: Anslutning['ram'] = (villkor, valMs = 10_000) => new Promise((klar, fall) => {
      const slut = (): void => {
        clearTimeout(timer);
        vantande.delete(prova);
      };
      const timer = setTimeout(() => {
        slut();
        fall(new Error(`Ingen ram uppfyllde villkoret på ${valMs} ms. ${ramar.length} ramar kom.`));
      }, valMs);
      const prova = (): void => {
        const traff = ramar.find(villkor);
        if (!traff && !slutet) return;
        slut();
        if (traff) klar(traff);
        // Ingen fler ram kommer, så det är ingen idé att vänta tiden ut.
        else fall(new Error(`Anslutningen stängdes innan en ram uppfyllde villkoret: ${JSON.stringify(slutet)}. ${ramar.length} ramar kom.`));
      };
      vantande.add(prova);
      prova();
    });
    return { ws, ramar, oppnad, ram, stangd };
  }

  async function webblasare(vem: Provperson): Promise<Webblasare> {
    const { aktor, huvuden } = await provaktor(databas, vem);
    const kaka = huvuden.get('cookie')!;
    /** Det en webbläsare skickar till sin egen sajt. */
    const egna = { host: PUBLIK_VARD, cookie: kaka, 'sec-fetch-site': 'same-origin' };
    const fraga: Webblasare['fraga'] = (op, falt = {}, { commandId = randomUUID(), bordId = BORDET, huvuden: andra = {} } = {}) =>
      tillWebben(`/api/shared-room/${bordId}/command`, {
        huvuden: { ...egna, origin: PUBLIK, 'content-type': 'application/json', ...andra }, kropp: JSON.stringify({ op, ...falt, commandId }),
      });
    return {
      kontoId: aktor.kontoId, kaka, fraga,
      async skicka(op, falt, commandId) {
        const svar = await fraga(op, falt, { commandId });
        assert.equal(svar.status, 200, `${op}: ${svar.text}`);
        return svar.json() as Kommandosvar;
      },
      hamta: (vag) => tillWebben(vag, { huvuden: egna }),
      async fetch(vag, { method, headers, body, signal }) {
        assert.ok(method !== undefined && typeof body === 'string', 'klienten skickar en metod och en färdig text');
        const huvuden = { ...egna, origin: PUBLIK, ...Object.fromEntries(new Headers(headers)) };
        const { status, huvuden: { 'content-type': slag = '' }, text } = await tillWebben(vag, {
          metod: method, huvuden, kropp: body, ...(signal && { avbryt: signal }),
        });
        return new Response(text, { status, headers: { 'content-type': slag } });
      },
      anslut: (val) => anslut(kaka, val),
      async lyssna() {
        const anslutning = anslut(kaka);
        await anslutning.ram(() => true);
        return anslutning;
      },
    };
  }

  return {
    bas: databas, klocka, logg, webblasare, startaSpelservern, startaKanalen,
    tappaNastaSvar: () => new Promise((klar) => {
      tappat = klar;
    }),
    tillSpelservern: (vag, fraga) => hamta(spelserver!.port, vag, fraga),
    stoppaTjansten: () => spelserver!.stoppaTjansten(),
    stoppaSpelservern: () => spelserver!.stang(),
    stangKanalen: () => kanal!.stang(),
  };
}

/** Väntar på ett tillstånd som inte kommer som en ram. Faller efter valMs, 10 000 om inget sägs. */
export async function tills(villkor: () => boolean | Promise<boolean>, vad: string, valMs = 10_000): Promise<void> {
  const slut = performance.now() + valMs;
  while (!(await villkor())) {
    if (performance.now() > slut) throw new Error(`${vad} hände inte på ${valMs} ms.`);
    await vanta(5);
  }
}

/** Fälten i join för den som sätter sig på en plats. */
export const platsen = (nr: number, memberGen = 0, seatGen = 0): Falt => ({ memberGen, seats: [nr], seatGens: { [nr]: seatGen } });

/** Varje ram är spelarens egen, bär läget och presentationen av samma version och är aldrig äldre än den förra. */
export function provaRamarna({ ramar }: Anslutning, kontoId: string, vad: string): void {
  let fore = -1;
  for (const { type, roomId, snapshot, presentation } of ramar) {
    assert.deepEqual([type, roomId, snapshot.roomId, snapshot.me.id], ['shared-room-state', BORDET, BORDET, kontoId], `${vad}: en annans ram`);
    assert.equal(presentation?.ver ?? 0, snapshot.presentationVer, `${vad}: blandade versioner`);
    assert.ok(snapshot.version >= fore, `${vad}: en äldre ram`);
    fore = snapshot.version;
  }
}
