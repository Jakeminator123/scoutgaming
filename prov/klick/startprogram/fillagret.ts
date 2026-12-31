// Studions fillager på den egna datorn, på samma adress som sidan. Protokollet står överst i ytor/studio/lager.ts.
// Webbläsaren får bara lägga upp den fil som studion har signerat en adress för. Allt annat kräver nyckeln.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ReadableStream } from 'node:stream/web';
import { FILTYPER, lasFilsokvag, STORSTA_FIL } from '@scout/grund-filer/format';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';

/** Studion får den efter hela adressen, i FILLAGER. */
export const LAGERVAG = '/lokala-filer/lager';

export type Fillager = {
  /** Studion får den i FILLAGER_NYCKEL. Ny vid varje start, och skrivs aldrig ut. */
  nyckel: string;
  /** Den tillfälliga mappen. Borta när lagret är stängt. */
  mapp: string;
  /** Svarar på allt under LAGERVAG. Resten går vidare. */
  framfor(vidare: RequestListener): RequestListener;
  /** Stäng servern framför först, så att inget nytt kommer in. */
  stang(): Promise<void>;
};

/** Ett svar som inte är ett ja. Det säger bara numret, aldrig vilken fil det gällde. */
class Nej extends Error {
  readonly status: number;
  constructor(status: number) {
    super(String(status));
    this.status = status;
  }
}

const HUVUDEN = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } as const;
/** Klienten kräver en signal. Här avbryter bara den som skickar, och då tar kroppen slut med ett fel. */
const ALDRIG = new AbortController().signal;

/** Jämför avtrycken, så att varken längden eller innehållet syns på tiden. */
const lika = (fick: string, vantat: string): boolean => {
  const [a, b] = [fick, vantat].map((text) => createHash('sha256').update(text).digest());
  return timingSafeEqual(a!, b!);
};

const HELTAL = /^[1-9]\d{0,15}$/;
const FRAGOR = 'bytes,signatur,till,typ';

/** Det som en signerad adress gäller, eller 403. En fråga för mycket, för lite eller två gånger nekas också. */
function lasSignerad(nyckel: string, sokvag: string, sok: string): { typ: string; bytes: number } {
  const fragor = new URLSearchParams(sok);
  const [typ, bytes, till, signatur] = ['typ', 'bytes', 'till', 'signatur'].map((namn) => fragor.get(namn) ?? '') as [string, string, string, string];
  const vantad = createHmac('sha256', nyckel).update([sokvag, typ, bytes, till].join('\n')).digest('hex');
  const galler = lika(signatur, vantad) && [...fragor.keys()].sort().join() === FRAGOR && HELTAL.test(bytes) && HELTAL.test(till) && Number(till) > Date.now();
  if (!galler) throw new Nej(403);
  return { typ, bytes: Number(bytes) };
}

/** Kroppen, räknad på vägen. Ett fel här gör att klienten tar bort det som hann skrivas. */
async function* raknad(fraga: IncomingMessage, { hogst, exakt }: { hogst: number; exakt: boolean }): AsyncGenerator<Uint8Array> {
  let antal = 0;
  // Utan destroyOnReturn bryts anslutningen innan svaret har gått iväg.
  for await (const bit of fraga.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    antal += bit.byteLength;
    if (antal > hogst) throw new Nej(413);
    yield bit;
  }
  if (antal === 0 || (exakt && antal < hogst)) throw new Nej(400);
}

export async function oppnaFillagret(): Promise<Fillager> {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-fillager-'));
  const klient = skapaLokalKlient(mapp);
  const nyckel = randomBytes(32).toString('base64url');
  const pagar = new Set<Promise<void>>();

  async function taEmot(fraga: IncomingMessage, sokvag: string, filslut: string, signerad: { typ: string; bytes: number } | null): Promise<void> {
    const typ = fraga.headers['content-type'] ?? '';
    // Med en signerad adress ska typen vara just den som är signerad, och alltid den som sökvägen säger.
    if ((signerad !== null && signerad.typ !== typ) || !Object.hasOwn(FILTYPER, typ) || FILTYPER[typ] !== filslut) throw new Nej(415);
    const grans = { hogst: Math.min(signerad?.bytes ?? STORSTA_FIL, STORSTA_FIL), exakt: signerad !== null };
    const uppgivet = fraga.headers['content-length'];
    // Sägs fel längd redan i huvudet skrivs inget alls.
    if (uppgivet !== undefined && Number(uppgivet) > grans.hogst) throw new Nej(413);
    if (uppgivet !== undefined && grans.exakt && Number(uppgivet) < grans.hogst) throw new Nej(400);

    const kropp = ReadableStream.from(raknad(fraga, grans)) as globalThis.ReadableStream<Uint8Array>;
    await klient.put(sokvag, kropp, { access: 'private', nyckel, contentType: typ, abortSignal: ALDRIG }).catch((fel: unknown) => {
      throw (fel as NodeJS.ErrnoException).code === 'EEXIST' ? new Nej(409) : fel;
    });
  }

  async function svara(fraga: IncomingMessage, ut: ServerResponse, sokvag: string, sok: string): Promise<void> {
    const { authorization } = fraga.headers;
    // Den som saknar nyckeln får samma nej för en fil som finns och en som inte finns.
    if (authorization === undefined ? fraga.method !== 'PUT' : !lika(authorization, `Bearer ${nyckel}`) || sok !== '') throw new Nej(403);
    const signerad = authorization === undefined ? lasSignerad(nyckel, sokvag, sok) : null;
    // Bara vår egen form på sökvägen. Adressen avkodas aldrig, så inget annat kan bli ett filnamn.
    const filslut = lasFilsokvag(sokvag)?.filslut;
    if (filslut === undefined) throw new Nej(404);

    const val = { nyckel, abortSignal: ALDRIG };
    if (fraga.method === 'PUT') {
      await taEmot(fraga, sokvag, filslut, signerad);
      ut.writeHead(201, HUVUDEN).end();
    } else if (fraga.method === 'DELETE') {
      await klient.del(sokvag, val);
      ut.writeHead(204, HUVUDEN).end();
    } else if (fraga.method === 'HEAD') {
      const fil = await klient.head(sokvag, val);
      if (!fil) throw new Nej(404);
      ut.writeHead(200, { ...HUVUDEN, 'content-type': fil.contentType, 'content-length': fil.size }).end();
    } else if (fraga.method === 'GET') {
      const fil = await klient.get(sokvag, { ...val, access: 'private' });
      if (!fil) throw new Nej(404);
      ut.writeHead(200, { ...HUVUDEN, 'content-type': fil.blob.contentType, 'content-length': fil.blob.size });
      await pipeline(Readable.fromWeb(fil.stream as Parameters<typeof Readable.fromWeb>[0]), ut);
    } else {
      throw new Nej(405);
    }
  }

  const framfor = (vidare: RequestListener): RequestListener => (fraga, ut) => {
    // Adressen delas för hand. new URL() skulle städa bort "..".
    const [vag = '', sok = ''] = (fraga.url ?? '').split(/\?(.*)/s);
    if (vag !== LAGERVAG && !vag.startsWith(`${LAGERVAG}/`)) return vidare(fraga, ut);
    const klart = svara(fraga, ut, vag.slice(LAGERVAG.length + 1), sok).catch((fel: unknown) => {
      // Bara felets kod: texten från disken bär sökvägen. Den som själv lade på är inget fel här.
      if (!(fel instanceof Nej) && !fraga.destroyed) console.error(`Fillagret på den egna datorn: ${(fel as NodeJS.ErrnoException).code ?? 'okänt fel'}`);
      if (ut.headersSent) ut.destroy();
      else ut.writeHead(fel instanceof Nej ? fel.status : 500, HUVUDEN).end();
    }).finally(() => pagar.delete(klart));
    pagar.add(klart);
  };

  return {
    nyckel,
    mapp,
    framfor,
    async stang() {
      await Promise.all(pagar);
      await rm(mapp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    },
  };
}
