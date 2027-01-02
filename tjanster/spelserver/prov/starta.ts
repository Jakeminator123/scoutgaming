// En riktig spelserver mot provdatabasen, med signerade frågor och anslutningar. Körs av node prov/databas/kor.ts.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http, { type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import type { Databaspool } from '@scout/grund-databas';
import { kontrolleraBocker } from '@scout/grund-planbok/bocker';
import { secureRandom } from '@scout/grund-slump/kalla';
import type { RandomPort } from '@scout/grund-slump/kvitto';
import { skapaSpelserver, type Spelserver } from '@scout/tjanster-spelserver';
import { nyProvdatabas, type Provdatabas } from '@scout/prov-databas';
import { laggInFixtur } from '@scout/prov-fixtur';
import { WebSocket } from 'ws';
import type { Klocka, Logga, Spritesval } from '../typer.ts';
import { type Fragval, INGRESS, signeradFraga, START } from './hjalp.ts';

// Databasen ----------------------------------------------------------------------------------------------------------

/** servrar är det som ska stängas innan böckerna prövas och databasen stängs. */
export type Provbas = Provdatabas & { readonly servrar: Set<() => Promise<void>> };

/**
 * Fixturen i en riktig PostgreSQL. Efter provet stängs servrarna, sedan prövas böckerna, och sist stängs databasen.
 * Node kör krokarna i den ordning de läggs till och hoppar över resten när en faller, så allt ligger i den första.
 * bocker: false för ett prov som med flit lämnar fel i böckerna. Skälet står i en kommentar i provet.
 */
export async function nyBas(t: TestContext, val: { bocker?: boolean } = {}): Promise<Provbas> {
  const servrar = new Set<() => Promise<void>>();
  let databas: Provdatabas | undefined;
  t.after(async () => {
    if (!databas) return;
    try {
      for (const stang of servrar) await stang();
      if (val.bocker !== false) assert.deepEqual(await kontrolleraBocker(databas.admin), [], 'böckerna stämmer inte');
    } catch (fel) {
      await databas.stang();
      throw fel;
    }
  });
  databas = await nyProvdatabas(t);
  await laggInFixtur(databas.admin);
  return { ...databas, servrar };
}

// Servern ------------------------------------------------------------------------------------------------------------

/** Börjar på fixturens tid och går sedan som vanligt, så att fixturens sessioner gäller och bordets klocka rör sig. */
export function gaendeKlocka(start = START): Klocka {
  const borjan = performance.now();
  return { nu: () => start + Math.floor(performance.now() - borjan) };
}

export type Provsvar = Readonly<{ status: number; huvuden: IncomingHttpHeaders; text: string; json: () => unknown }>;

/** Webbläsarens sida av en anslutning. ramar är alla som har kommit, som JSON. */
export type Provanslutning = Readonly<{
  ws: WebSocket;
  ramar: readonly unknown[];
  /** Den första ramen som uppfyller villkoret, också en som redan har kommit. Faller efter valMs, 10 000 om inget sägs. */
  ram(villkor: (ram: unknown) => boolean, valMs?: number): Promise<unknown>;
  /** Koden och skälet när anslutningen stängs. Statusen i stället när handslaget nekas. */
  stangd: Promise<Readonly<{ kod: number; skal: string } | { status: number }>>;
}>;

export type Provserver = Readonly<{
  spelserver: Spelserver;
  port: number;
  /** Signerad om inget annat sägs. Kakan skickas i huvuden: provaktor() ger den. */
  fraga(vag: string, val?: Fragval): Promise<Provsvar>;
  anslut(bordId: string, huvuden?: Fragval['huvuden']): Provanslutning;
  /** Som när processen stoppas. Går att anropa flera gånger. Poolen stängs med databasen. */
  stang(): Promise<void>;
}>;

export type Serverval = Readonly<{
  pool?: Databaspool; slump?: RandomPort; klocka?: Klocka; commit?: string | null; karnsumma?: string | null; logga?: Logga;
  sprites?: Spritesval | null;
}>;

/** På en ledig port på 127.0.0.1, som rollen spelserver. Två anrop ger två servrar mot samma databas. */
export async function startaSpelserver(t: TestContext, bas: Provbas, val: Serverval = {}): Promise<Provserver> {
  const { pool = bas.som('spelserver'), slump = secureRandom(), klocka = gaendeKlocka(), commit = null, karnsumma = null, logga, sprites } = val;
  const spelserver = skapaSpelserver({ ingress: INGRESS, pool, slump, klocka, commit, karnsumma, logga, sprites });
  const { server } = spelserver;
  /** De som är öppna, och löftet om att de är stängda. */
  const klienter = new Map<WebSocket, Provanslutning['stangd']>();
  let stangs: Promise<void> | undefined;
  const stang = (): Promise<void> => (stangs ??= (async () => {
    try {
      await spelserver.stang();
    } finally {
      // Serverns kod och skäl ska hinna fram. Den som ändå är öppen bryts.
      if (klienter.size > 0) await Promise.race([Promise.all(klienter.values()), vanta(1_000)]);
      for (const ws of klienter.keys()) ws.terminate();
      const klar = server.listening ? once(server, 'close') : undefined;
      if (klar) server.close();
      server.closeAllConnections();
      await klar;
      bas.servrar.delete(stang);
    }
  })());
  bas.servrar.add(stang);
  t.after(stang);

  await spelserver.starta();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;

  async function fraga(vag: string, fragval?: Fragval): Promise<Provsvar> {
    const { metod, huvuden, kropp } = signeradFraga(vag, fragval);
    // Inte fetch: den väljer själv värden.
    const begaran = http.request({ host: '127.0.0.1', port, path: vag, method: metod, headers: huvuden, agent: false });
    begaran.end(kropp);
    const [svar] = (await once(begaran, 'response')) as [http.IncomingMessage];
    const text = Buffer.concat(await svar.toArray()).toString();
    return { status: svar.statusCode!, huvuden: svar.headers, text, json: () => JSON.parse(text) as unknown };
  }

  function anslut(bordId: string, huvuden?: Fragval['huvuden']): Provanslutning {
    const vag = `/shared-room/${bordId}`;
    const ws = new WebSocket(`ws://127.0.0.1:${port}${vag}`, [], {
      headers: signeradFraga(vag, { huvuden }).huvuden, followRedirects: false, perMessageDeflate: false, handshakeTimeout: 10_000,
      maxPayload: 1 << 20,
    });
    const ramar: unknown[] = [];
    const vantande = new Set<() => void>();
    ws.on('message', (data) => {
      ramar.push(JSON.parse(data.toString()));
      for (const prova of vantande) prova();
    });
    ws.on('error', () => {});
    const stangd: Provanslutning['stangd'] = new Promise((klar) => {
      ws.once('unexpected-response', (_, svar) => {
        svar.resume();
        klar({ status: svar.statusCode! });
        ws.terminate();
      });
      ws.once('close', (kod, skal) => {
        klienter.delete(ws);
        klar({ kod, skal: skal.toString() });
      });
    });
    klienter.set(ws, stangd);
    const ram: Provanslutning['ram'] = (villkor, valMs = 10_000) => new Promise((klar, fall) => {
      const slut = (): void => {
        clearTimeout(timer);
        vantande.delete(prova);
      };
      const timer = setTimeout(() => {
        slut();
        fall(new Error(`Ingen ram uppfyllde villkoret på ${valMs} ms. ${ramar.length} ramar kom.`));
      }, valMs);
      const prova = (): void => {
        const plats = ramar.findIndex(villkor);
        if (plats < 0) return;
        slut();
        klar(ramar[plats]);
      };
      vantande.add(prova);
      prova();
    });
    return { ws, ramar, ram, stangd };
  }

  return { spelserver, port, fraga, anslut, stang };
}
