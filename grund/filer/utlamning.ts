// Internt: HTTP-svaret när en privat fil lämnas ut. En fil på vår adress får aldrig köras som en sida.
import { Readable } from 'node:stream';
import type { Cache, ProvadFil } from './cache.ts';
import type { FilFelKod } from './fel.ts';
import type { Filpost } from './format.ts';
import { somFilFel } from './leverantor.ts';

const HUVUDEN = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
};

/** Bild, film och GLB visas på plats. Allt annat laddas ned. */
const visasPaPlats = (contentType: string): boolean => /^(?:image|video)\//.test(contentType) || contentType === 'model/gltf-binary';

/** fel_metod (405) och fel_intervall (416) finns bara som svar, aldrig som FilFel. */
type Svarskod = FilFelKod | 'fel_metod' | 'fel_intervall';

const felsvar = (begaran: Request, status: number, kod: Svarskod, huvuden: Record<string, string> = {}): Response =>
  new Response(begaran.method === 'HEAD' ? null : JSON.stringify({ kod }), {
    status,
    headers: { ...HUVUDEN, 'Content-Type': 'application/json; charset=utf-8', ...huvuden },
  });

function lasIntervall(huvud: string, bytes: number): { start: number; end: number } | null {
  const [hel, a = '', b = ''] = /^bytes=(\d*)-(\d*)$/.exec(huvud) ?? [];
  if (hel === undefined || (!a && !b)) return null;
  const [forsta, sista] = [a ? Number(a) : null, b ? Number(b) : null];
  if ([forsta, sista].some((tal) => tal !== null && !Number.isSafeInteger(tal))) return null;
  // bytes=-5 är de fem sista.
  if (forsta === null) return sista ? { start: Math.max(0, bytes - sista), end: bytes - 1 } : null;
  const end = Math.min(sista ?? bytes - 1, bytes - 1);
  return forsta <= end ? { start: forsta, end } : null;
}

/** Strömmen stänger filen och släpper lånet en enda gång, hur den än tar slut. */
function strommaUt({ fil, kravOforandrad }: ProvadFil, intervall: { start: number; end: number }, misstro: () => void, slapp: () => void): ReadableStream<Uint8Array> {
  const last = fil.createReadStream({ ...intervall, autoClose: false });
  let stangning: Promise<void> | undefined;
  const stang = (): Promise<void> =>
    (stangning ??= (async () => {
      last.destroy();
      await fil.close().catch(() => {});
      slapp();
    })());
  const ut = Readable.from(
    (async function* () {
      try {
        for await (const bit of last) yield bit;
        await kravOforandrad();
      } catch (fel) {
        misstro();
        throw fel;
      } finally {
        await stang();
      }
    })(),
    { objectMode: false },
  );
  // Ett svar som avbryts direkt stängs innan generatorn har börjat, och då körs aldrig dess finally.
  ut.once('close', () => void stang());
  return Readable.toWeb(ut) as ReadableStream<Uint8Array>;
}

type Utlamning = {
  cache: Cache;
  /** Prövar posten och nyckeln, utan att fråga leverantören. */
  krav(post: Filpost): Filpost;
  hamta(post: Filpost): Promise<void>;
};

/** Kastar aldrig: felet blir ett svar som bara har koden. */
export async function lamnaUt({ cache, krav, hamta }: Utlamning, ra: Filpost, begaran: Request): Promise<Response> {
  if (!['GET', 'HEAD'].includes(begaran.method)) return felsvar(begaran, 405, 'fel_metod', { Allow: 'GET, HEAD' });
  const ursprung = begaran.headers.get('origin');
  if (begaran.headers.get('sec-fetch-site') === 'cross-site' || (ursprung && ursprung !== new URL(begaran.url).origin)) {
    return felsvar(begaran, 403, 'nekad');
  }
  let slapp = (): void => {};
  let misstro = (): void => {};
  let provad: ProvadFil | undefined;
  try {
    const post = krav(ra);
    const etag = `"sha256-${post.sha256}"`;
    const range = begaran.method === 'GET' ? begaran.headers.get('range') : null;
    const omRange = begaran.headers.get('if-range');
    const del = range !== null && (!omRange || omRange === etag);
    const intervall = del ? lasIntervall(range, post.bytes) : { start: 0, end: post.bytes - 1 };
    if (!intervall) return felsvar(begaran, 416, 'fel_intervall', { 'Content-Range': `bytes */${post.bytes}` });

    // Lånet gäller tills svaret är läst, så att cachens tak aldrig tar bort en fil som lämnas ut.
    const plats = cache.plats(post);
    slapp = cache.lana(plats);
    await hamta(post);
    misstro = () => cache.misstro(plats);
    provad = await cache.oppna(post);

    const huvuden = {
      ...HUVUDEN,
      'Content-Type': post.contentType,
      'Accept-Ranges': 'bytes',
      ETag: etag,
      ...(visasPaPlats(post.contentType) ? {} : { 'Content-Disposition': 'attachment' }),
    };
    const status = begaran.headers.get('if-none-match') === etag ? 304 : del ? 206 : 200;
    const langd = {
      'Content-Length': String(intervall.end - intervall.start + 1),
      ...(del ? { 'Content-Range': `bytes ${intervall.start}-${intervall.end}/${post.bytes}` } : {}),
    };
    const headers = status === 304 ? huvuden : { ...huvuden, ...langd };
    if (status === 304 || begaran.method === 'HEAD') {
      await provad.fil.close();
      slapp();
      return new Response(null, { status, headers });
    }
    return new Response(strommaUt(provad, intervall, misstro, slapp), { status, headers });
  } catch (fel) {
    misstro();
    await provad?.fil.close().catch(() => {});
    slapp();
    const { status, kod } = somFilFel(fel);
    return felsvar(begaran, status, kod);
  }
}
