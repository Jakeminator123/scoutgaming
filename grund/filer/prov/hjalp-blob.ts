// En påhittad leverantör bakom det riktiga paketet: fetch byts ut och filerna ligger i minnet. En adress den inte känner
// fäller provet, så inget når nätet. Svaren följer det @vercel/blob 3.0.1 läser.
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';

// Nycklarna sätts ihop här, så att ingen sökare tar dem för riktiga. Den fjärde delen är lagrets id.
const nyckelFor = (id: string, slut: string): string => ['vercel', 'blob', 'rw', id, slut].join('_');
export const NYCKEL = nyckelFor('fixtur', 'provnyckel');
export const FRAMMANDE_NYCKEL = nyckelFor('framling', 'annannyckel');

export const PRIVAT_VARD = 'fixtur.private.blob.vercel-storage.com';
export const PUBLIK_VARD = 'fixtur.public.blob.vercel-storage.com';

/** Ett anrop som nådde leverantören. */
export type Anrop = { metod: string; adress: URL; huvuden: Headers; kropp: Buffer };
/** riktigt ger det leverantören annars hade svarat, och gör det som begärdes. */
export type Bytt = (riktigt: () => Response, signal: AbortSignal | undefined) => Response | Promise<Response>;

export type Leverantor = {
  /** Sökvägen till filen, som i lagret. */
  filer: Map<string, { access: string; bytes: Buffer; contentType: string }>;
  anrop: Anrop[];
  /** Svarar i stället för leverantören på nästa anrop. Flera byten tas i tur och ordning. */
  byt(svar: Bytt): void;
};

export const felsvar = (status: number, code: string, message = ''): Response => Response.json({ error: { code, message } }, { status });

/** Svarar aldrig, och faller med signalens skäl som fetch gör. Ger upp efter tio sekunder, så att provet inte hänger. */
export async function hanger(signal: AbortSignal | undefined): Promise<never> {
  await vanta(10_000, undefined, { signal }).catch(() => {});
  signal?.throwIfAborted();
  throw new TypeError('Ingen avbröt anropet.');
}

/** Sätter miljön under provet. undefined tar bort namnet. */
export function sattMiljo(t: TestContext, val: Readonly<Record<string, string | undefined>>): void {
  const satt = (namn: string, varde: string | undefined): void => {
    if (varde === undefined) delete process.env[namn];
    else process.env[namn] = varde;
  };
  for (const [namn, varde] of Object.entries(val)) {
    const fore = process.env[namn];
    t.after(() => satt(namn, fore));
    satt(namn, varde);
  }
}

export function pahittadLeverantor(t: TestContext): Leverantor {
  const filer: Leverantor['filer'] = new Map();
  const anrop: Anrop[] = [];
  const bytta: Bytt[] = [];
  const okanda: string[] = [];
  // Lagren gör varje fel till lagring, så en okänd adress måste fälla provet härifrån.
  t.after(() => assert.deepEqual(okanda, [], 'paketet anropade en adress som leverantören inte har'));

  const beskriv = (path: string): Record<string, unknown> => {
    const { access = '', bytes, contentType } = filer.get(path) ?? {};
    const url = `https://fixtur.${access}.blob.vercel-storage.com/${path}`;
    return { url, downloadUrl: `${url}?download=1`, pathname: path, size: bytes?.byteLength, contentType, uploadedAt: new Date(0), etag: 'fixtur' };
  };

  /** Leverantörens svar på anropet, eller undefined för en adress den inte har. */
  function svarFor({ metod, adress, huvuden, kropp }: Anrop): (() => Response) | undefined {
    const plats = `${metod} ${adress.origin}${adress.pathname}`;
    const rattNyckel = huvuden.get('authorization') === `Bearer ${NYCKEL}`;
    const access = adress.protocol === 'https:' && { [PRIVAT_VARD]: 'private', [PUBLIK_VARD]: 'public' }[adress.host];
    if (metod === 'GET' && access) {
      return () => {
        const fil = filer.get(adress.pathname.slice(1));
        if (access === 'private' && !rattNyckel) return new Response(null, { status: 403 });
        if (fil?.access !== access) return new Response(null, { status: 404 });
        const svarshuvuden = { 'content-type': fil.contentType, 'content-length': String(fil.bytes.byteLength) };
        return new Response(new Uint8Array(fil.bytes), { headers: svarshuvuden });
      };
    }
    const gor = {
      'PUT https://vercel.com/api/blob/': () => {
        const path = adress.searchParams.get('pathname') ?? '';
        if (filer.has(path) && huvuden.get('x-allow-overwrite') !== '1') return felsvar(400, 'bad_request', 'This blob already exists');
        filer.set(path, {
          access: huvuden.get('x-vercel-blob-access') ?? '',
          bytes: kropp,
          contentType: huvuden.get('x-content-type') ?? '',
        });
        return Response.json(beskriv(path));
      },
      'GET https://vercel.com/api/blob': () => {
        const path = adress.searchParams.get('url') ?? '';
        return filer.has(path) ? Response.json(beskriv(path)) : felsvar(404, 'not_found');
      },
      'POST https://vercel.com/api/blob/delete': () => {
        const { urls } = JSON.parse(kropp.toString()) as { urls: string[] };
        for (const path of urls) filer.delete(path);
        return Response.json(null);
      },
    }[plats];
    return gor && (() => (rattNyckel ? gor() : felsvar(403, 'forbidden')));
  }

  t.mock.method(globalThis, 'fetch', async (adress: string | URL | Request, val: RequestInit = {}) => {
    val.signal?.throwIfAborted();
    // Samma prövning som i nätets fetch: en ström som redan är läst ger ett typfel här och når aldrig leverantören.
    const begaran = new Request(adress, val);
    const kropp = Buffer.from(await begaran.arrayBuffer());
    const ett: Anrop = { metod: begaran.method, adress: new URL(begaran.url), huvuden: begaran.headers, kropp };
    const riktigt = svarFor(ett);
    if (!riktigt) {
      okanda.push(`${ett.metod} ${ett.adress.origin}${ett.adress.pathname}`);
      // Ett typfel gör paketet aldrig om, så provet faller direkt.
      throw new TypeError('Adressen finns inte hos den påhittade leverantören.');
    }
    anrop.push(ett);
    const bytt = bytta.shift();
    return bytt ? bytt(riktigt, val.signal ?? undefined) : riktigt();
  });
  return { filer, anrop, byt: (svar) => void bytta.push(svar) };
}
