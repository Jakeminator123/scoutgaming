// En påhittad leverantör bakom det riktiga paketet: fetch byts ut och filerna ligger i minnet, så inget når nätet.
// Svaren följer det som @vercel/blob 3.0.1 läser, som i grund/filer/prov/hjalp-blob.ts.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { TestContext } from 'node:test';
import { egenTemp, PUBLIK } from './miljohjalp.ts';

const LAGRET = 'molnprov';
const PRIVAT = `https://${LAGRET}.private.blob.vercel-storage.com`;
/** Sätts ihop av delar, så att ingen sökare tar den för riktig. slut skiljer nycklar till samma lager åt. */
export const molnnyckel = (slut: string): string => ['vercel', 'blob', 'rw', LAGRET, slut].join('_');

/** PUBLIK_ADRESS och STUDIO_PRIVAT_NYCKEL, påhittade. */
export const MOLNMILJO: Readonly<Record<'PUBLIK_ADRESS' | 'STUDIO_PRIVAT_NYCKEL', string>> = Object.freeze({
  PUBLIK_ADRESS: PUBLIK,
  STUDIO_PRIVAT_NYCKEL: molnnyckel('bara-ett-prov'),
});

export type Molnanrop = { metod: string; adress: URL; huvuden: Headers };

export const molnfel = (status: number, kod: string, text = ''): Response => Response.json({ error: { code: kod, message: text } }, { status });

/** Gäller webbläsarens nyckel för just den här uppladdningen: signaturen, sökvägen, typen, antalet byte och tiden. */
function webblasarenFar(fick: string, nyckel: string, { sokvag, typ, byte }: { sokvag: string; typ: string; byte: Buffer }): boolean {
  const start = `Bearer ${['vercel', 'blob', 'client', LAGRET, ''].join('_')}`;
  if (!fick.startsWith(start)) return false;
  const [signatur, innehall = ''] = Buffer.from(fick.slice(start.length), 'base64').toString().split('.');
  if (signatur !== createHmac('sha256', nyckel).update(innehall).digest('hex')) return false;
  const villkor = JSON.parse(Buffer.from(innehall, 'base64').toString());
  return villkor.pathname === sokvag && villkor.allowedContentTypes.includes(typ) && byte.length <= villkor.maximumSizeInBytes && Date.now() < villkor.validUntil;
}

/**
 * Byter ut fetch under provet. En okänd adress fäller provet och når aldrig nätet. nyckel är lagrets egen: studion prövar lagret en
 * gång per process och nyckel, så ett prov som räknar anrop kan ta en egen. felLager: nyckeln hör till ett publikt lager, som
 * antingen nekar en privat fil eller sparar den och svarar med sin publika värd.
 */
export function pahittatMoln(
  t: TestContext,
  { felLager, nyckel = MOLNMILJO.STUDIO_PRIVAT_NYCKEL }: { felLager?: 'nekar' | 'svarar'; nyckel?: string } = {},
): {
  filer: Map<string, { typ: string; byte: Buffer }>;
  anrop: Molnanrop[];
  /** Svarar i stället för leverantören på nästa anrop. */
  byt(svar: () => Response | Promise<Response>): void;
} {
  egenTemp(t);
  const filer = new Map<string, { typ: string; byte: Buffer }>();
  const anrop: Molnanrop[] = [];
  const bytta: (() => Response | Promise<Response>)[] = [];
  const okanda: string[] = [];
  // Lagret gör varje fel till lagring, så en okänd adress måste fälla provet härifrån.
  t.after(() => assert.deepEqual(okanda, [], 'en adress som leverantören inte har'));

  const beskriv = (sokvag: string): Response => {
    const { typ, byte } = filer.get(sokvag)!;
    const url = `https://${LAGRET}.${felLager ? 'public' : 'private'}.blob.vercel-storage.com/${sokvag}`;
    return Response.json({ url, downloadUrl: `${url}?download=1`, pathname: sokvag, size: byte.length, contentType: typ, uploadedAt: new Date(0), etag: 'prov' });
  };

  /** undefined för en adress som leverantören inte har. */
  function svarFor({ metod, adress, huvuden }: Molnanrop, kropp: Buffer): Response | undefined {
    const fick = huvuden.get('authorization') ?? '';
    const lagrets = fick === `Bearer ${nyckel}`;
    switch (`${metod} ${adress.origin}${adress.pathname}`) {
      case 'PUT https://vercel.com/api/blob/': {
        const fil = { sokvag: adress.searchParams.get('pathname') ?? '', typ: huvuden.get('x-content-type') ?? '', byte: kropp };
        if (!lagrets && !webblasarenFar(fick, nyckel, fil)) return molnfel(403, 'forbidden');
        if (huvuden.get('x-vercel-blob-access') !== 'private' || felLager === 'nekar') return molnfel(400, 'bad_request', 'Fel sorts lager');
        if (filer.has(fil.sokvag)) return molnfel(400, 'bad_request', 'This blob already exists');
        filer.set(fil.sokvag, { typ: fil.typ, byte: kropp });
        return beskriv(fil.sokvag);
      }
      case 'GET https://vercel.com/api/blob': {
        const sokvag = adress.searchParams.get('url') ?? '';
        if (!lagrets) return molnfel(403, 'forbidden');
        return filer.has(sokvag) ? beskriv(sokvag) : molnfel(404, 'not_found');
      }
      case 'POST https://vercel.com/api/blob/delete':
        if (!lagrets) return molnfel(403, 'forbidden');
        for (const sokvag of (JSON.parse(kropp.toString()) as { urls: string[] }).urls) filer.delete(sokvag);
        return Response.json(null);
    }
    if (metod !== 'GET' || adress.origin !== PRIVAT) return undefined;
    if (!lagrets) return new Response(null, { status: 403 });
    const fil = felLager ? undefined : filer.get(adress.pathname.slice(1));
    if (!fil) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(fil.byte), { headers: { 'content-type': fil.typ, 'content-length': String(fil.byte.length) } });
  }

  t.mock.method(globalThis, 'fetch', async (adress: string | URL | Request, val: RequestInit = {}) => {
    val.signal?.throwIfAborted();
    const fraga = new Request(adress, val);
    const kropp = Buffer.from(await fraga.arrayBuffer());
    const ett: Molnanrop = { metod: fraga.method, adress: new URL(fraga.url), huvuden: fraga.headers };
    const bytt = bytta.shift();
    const svar = bytt && ['https://vercel.com', PRIVAT].includes(ett.adress.origin) ? bytt() : svarFor(ett, kropp);
    if (svar === undefined) {
      okanda.push(`${ett.metod} ${ett.adress.origin}${ett.adress.pathname}`);
      // Ett typfel gör paketet aldrig om, så provet faller direkt.
      throw new TypeError('Adressen finns inte hos den påhittade leverantören.');
    }
    anrop.push(ett);
    return await svar;
  });
  return { filer, anrop, byt: (svar) => void bytta.push(svar) };
}
