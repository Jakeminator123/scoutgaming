// Servern bakom ingressen: den enda lyssnaren på request och den enda på upgrade. Båda prövar ingressen först. En uppgradering
// på en väg som inte är en anslutning får 404, och under stopp 503.
import { type IncomingMessage, type Server, type ServerResponse, STATUS_CODES } from 'node:http';
import type { Duplex } from 'node:stream';
import { type Ingress, provaIngress, type Provning } from '@scout/grund-ingress';
import { foljForbindelser } from './avstangning.ts';
import { svara } from './kanal/http.ts';
import type { Halsa, Huvuden, Kanaltjanst, Rutt } from './typer.ts';

/** starta går en gång, och en server som har stängts går inte att starta igen. */
export type Spelserver = { server: Server; starta(): Promise<void>; halsa(): Halsa; stang(): Promise<void> };

/** Så länge får den som nekas på sig att ta emot svaret. */
const NEKA_MS = 1_000;
/** Nätet framför håller en vilande förbindelse längre än Nodes fem sekunder. Stänger vi först får ett anrop ett brutet svar. */
const VILANDE_MS = 120_000;

function neka(uttag: Duplex, status: number): void {
  if (uttag.destroyed) return;
  const klocka = setTimeout(() => uttag.destroy(), NEKA_MS);
  uttag.once('close', () => clearTimeout(klocka));
  const rader = [`HTTP/1.1 ${status} ${STATUS_CODES[status]}`, 'Connection: close', 'Cache-Control: no-store', 'Content-Length: 0', '', ''];
  uttag.end(rader.join('\r\n'), () => uttag.destroy());
}

function nekaAnrop(ut: ServerResponse, status: number): void {
  ut.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Length': 0 }).end();
}

const skrivet = (uttag: Duplex): number => (uttag as Duplex & { bytesWritten?: number }).bytesWritten ?? 0;

/** Efter stoppa() nekas varje ny uppgradering. De som redan är öppna rörs inte. */
export function kopplaUppgradering(
  server: Server,
  { prova, slapp }: { prova: (begaran: IncomingMessage) => Provning; slapp: Kanaltjanst['uppgradera'] },
): { stoppa(): void } {
  let stoppad = false;
  server.on('upgrade', (begaran: IncomingMessage, uttag: Duplex, borjan: Buffer) => {
    // Node släpper sina egna lyssnare vid uppgraderingen. Utan den här fäller en bruten förbindelse hela processen.
    uttag.on('error', () => uttag.destroy());
    const fore = skrivet(uttag);
    // Har den som tog över redan skrivit något blir ett svar till bara skräp i strömmen.
    const fel = (): void => {
      if (skrivet(uttag) === fore) neka(uttag, 503);
      else uttag.destroy();
    };
    try {
      const provning = prova(begaran);
      if (!provning.ok) neka(uttag, provning.status);
      // Hälsan går att fråga med ett uppgraderingshuvud, men den har ingen anslutning att öppna.
      else if (provning.slag !== 'anslutning') neka(uttag, 404);
      else if (stoppad) neka(uttag, 503);
      else Promise.resolve(slapp(begaran, uttag, borjan, provning.huvuden) as unknown).catch(fel);
    } catch {
      fel();
    }
  });
  return {
    stoppa: () => {
      stoppad = true;
    },
  };
}

/**
 * Lägger ingressen, rutterna och kanalen bakom en ny server. I drift anropas den bara av server.ts, med de riktiga delarna.
 * Den går inte att nå genom paketets dörr, så bara mappens egna prov kan ge den en låtsad tjänst eller andra rutter.
 */
export function kopplaServer(server: Server, ingress: Ingress, tjanst: Kanaltjanst, rutter: readonly Rutt[]): Spelserver {
  const ursprung = ingress.publikAdress;
  const verken = new Map(rutter.map(({ slag, verk }) => [slag as string, verk]));
  /** Hälsan och versionen är öppna, så ingressen lämnar inga huvuden till dem. Inget som klienten skickade följer med. */
  const inga: Huvuden = { host: new URL(ursprung).host };

  server.on('request', (fraga: IncomingMessage, ut: ServerResponse) => {
    const provning = provaIngress(fraga, ingress);
    if (!provning.ok) return nekaAnrop(ut, provning.status);
    const verk = verken.get(provning.slag);
    // Bordets väg utan ett riktigt handslag: den finns bara som uppgradering.
    if (!verk) return nekaAnrop(ut, 426);
    void svara(fraga, ut, verk, { ursprung, huvuden: 'huvuden' in provning ? provning.huvuden : inga });
  });
  server.keepAliveTimeout = VILANDE_MS;
  server.headersTimeout = VILANDE_MS;
  foljForbindelser(server);
  const uppgradering = kopplaUppgradering(server, {
    prova: (begaran) => provaIngress(begaran, ingress), slapp: (...allt) => tjanst.uppgradera(...allt),
  });

  let borjad = false;
  let stangs: Promise<void> | undefined;
  return {
    server,
    async starta() {
      if (borjad || stangs) throw new Error('Spelservern startas en gång.');
      borjad = true;
      await tjanst.starta();
    },
    halsa: () => tjanst.halsa(),
    stang() {
      uppgradering.stoppa();
      return (stangs ??= tjanst.stang());
    },
  };
}
