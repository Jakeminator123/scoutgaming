// Leverantörens två lager i molnet, påhittade: mappar på disken bakom det riktiga paketet, som får hamta i stället för fetch. Filerna
// ligger på disken så att provet och en process som det startar ser samma lager. Svaren följer det @vercel/blob 3.0.1 läser, som i
// grund/filer/prov/hjalp-blob.ts. Skillnaden är att här finns båda lagren, och att nyckeln avgör vilket ett anrop gäller.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { FILTYPER } from '@scout/grund-filer/format';

export type Molnlager = 'privat' | 'publikt';

// Den fjärde delen är lagrets id. Det har stora bokstäver som hos leverantören, fast värden alltid har små.
const ID = { privat: 'PrivatProv', publikt: 'PubliktProv' } as const;
// Nycklarna sätts ihop här, så att ingen sökare tar dem för riktiga.
const nyckelFor = (lager: Molnlager): string => ['vercel', 'blob', 'rw', ID[lager], `${lager}-hemligt`].join('_');
const vardFor = (lager: Molnlager, atkomst: 'private' | 'public'): string => `${ID[lager].toLowerCase()}.${atkomst}.blob.vercel-storage.com`;

/** NODE_ENV=production och de fyra variablerna, med påhittade nycklar som sätts ihop av delar. */
export const MOLNMILJO: Readonly<Record<'NODE_ENV' | `DEALERWORKER_${'PRIVAT' | 'PUBLIK'}_${'NYCKEL' | 'VARD'}`, string>> = {
  NODE_ENV: 'production',
  DEALERWORKER_PRIVAT_NYCKEL: nyckelFor('privat'),
  DEALERWORKER_PRIVAT_VARD: vardFor('privat', 'private'),
  DEALERWORKER_PUBLIK_NYCKEL: nyckelFor('publikt'),
  DEALERWORKER_PUBLIK_VARD: vardFor('publikt', 'public'),
};
/** Samma två lager, men nycklarna har bytt plats och värdarna följer med. Miljön ser hel ut, så bara prövningen märker det. */
export const FORVAXLAD: typeof MOLNMILJO = {
  ...MOLNMILJO,
  DEALERWORKER_PRIVAT_NYCKEL: nyckelFor('publikt'),
  DEALERWORKER_PRIVAT_VARD: vardFor('publikt', 'private'),
  DEALERWORKER_PUBLIK_NYCKEL: nyckelFor('privat'),
  DEALERWORKER_PUBLIK_VARD: vardFor('privat', 'public'),
};
/** Den privata nyckeln är av rätt sort men hör till ett annat projekts privata lager. Där är varje fil borta. */
export const ANNAT_PROJEKT: typeof MOLNMILJO = {
  ...MOLNMILJO,
  DEALERWORKER_PRIVAT_NYCKEL: ['vercel', 'blob', 'rw', 'AnnatProv', 'annat-hemligt'].join('_'),
};

/** nyckel säger vilket lagers nyckel anropet bar. null: ingen. path är filens väg, hur den än skickades. */
export type Molnanrop = { metod: string; vard: string; path: string; nyckel: Molnlager | 'okand' | null };

export type PahittatMoln = {
  /** Sätts som globalThis.fetch. En okänd adress ger ett typfel och når aldrig nätet. */
  hamta: typeof fetch;
  laggUpp(lager: Molnlager, path: string, innehall: Uint8Array): Promise<void>;
  finns(lager: Molnlager, path: string): boolean;
  /** Ur en fil i rot, så att provet också ser anropen från en annan process. */
  anrop(): Molnanrop[];
};

const ATKOMST = { privat: 'private', publikt: 'public' } as const;
const LAGREN = ['privat', 'publikt'] as const;
const felsvar = (status: number, code: string, message = ''): Response => Response.json({ error: { code, message } }, { status });

/** felLager: vad som händer när en fil ska sparas med fel åtkomst. Leverantören nekar, eller sparar och svarar med sin egen värd. */
export function pahittatMoln(rot: string, { felLager = 'nekar' }: { felLager?: 'nekar' | 'svarar' } = {}): PahittatMoln {
  const dagbok = join(rot, 'anrop.jsonl');
  const plats = (lager: Molnlager, path: string): string => join(rot, lager, path);
  const spara = (lager: Molnlager, path: string, innehall: Uint8Array): void => {
    mkdirSync(dirname(plats(lager, path)), { recursive: true });
    writeFileSync(plats(lager, path), innehall);
  };
  const typFor = (path: string): string => Object.keys(FILTYPER).find((typ) => `.${FILTYPER[typ]}` === extname(path)) ?? 'application/octet-stream';
  const beskriv = (lager: Molnlager, path: string): Response => {
    const url = `https://${vardFor(lager, ATKOMST[lager])}/${path}`;
    const size = readFileSync(plats(lager, path)).byteLength;
    return Response.json({ url, downloadUrl: `${url}?download=1`, pathname: path, size, contentType: typFor(path), uploadedAt: new Date(0), etag: 'prov' });
  };

  /** Filernas väg i anropet, och svaret för den som bär nyckeln. null för en adress som leverantören inte har. */
  function tolka(metod: string, adress: URL, huvuden: Headers, kropp: Buffer): { vagar: string[]; svara(nyckel: Molnanrop['nyckel']): Response } | null {
    /** Paketets egen adress. Bara nyckeln säger vilket lager det gäller. */
    const medNyckel = (vagar: string[], gor: (lager: Molnlager, path: string) => Response) => ({
      vagar,
      svara: (nyckel: Molnanrop['nyckel']) => (nyckel === 'privat' || nyckel === 'publikt' ? gor(nyckel, vagar[0] ?? '') : felsvar(403, 'forbidden')),
    });
    switch (`${metod} ${adress.origin}${adress.pathname}`) {
      case 'PUT https://vercel.com/api/blob/':
        return medNyckel([adress.searchParams.get('pathname') ?? ''], (lager, path) => {
          if (huvuden.get('x-vercel-blob-access') !== ATKOMST[lager] && felLager === 'nekar') return felsvar(400, 'bad_request', 'Fel åtkomst för lagret');
          if (existsSync(plats(lager, path)) && huvuden.get('x-allow-overwrite') !== '1') return felsvar(400, 'bad_request', 'This blob already exists');
          spara(lager, path, kropp);
          return beskriv(lager, path);
        });
      case 'GET https://vercel.com/api/blob':
        return medNyckel([adress.searchParams.get('url') ?? ''], (lager, path) => (existsSync(plats(lager, path)) ? beskriv(lager, path) : felsvar(404, 'not_found')));
      case 'POST https://vercel.com/api/blob/delete': {
        const { urls } = JSON.parse(kropp.toString()) as { urls: string[] };
        return medNyckel(urls, (lager) => {
          for (const path of urls) rmSync(plats(lager, path), { force: true });
          return Response.json(null);
        });
      }
    }
    // Lagrens egna värdar. Ett privat lager har ingen publik värd, och tvärtom.
    const lager = LAGREN.find((ett) => adress.host === vardFor(ett, 'private') || adress.host === vardFor(ett, 'public'));
    if (metod !== 'GET' || adress.protocol !== 'https:' || !lager) return null;
    const path = adress.pathname.slice(1);
    return {
      vagar: [path],
      svara(nyckel) {
        if (adress.host !== vardFor(lager, ATKOMST[lager])) return new Response(null, { status: 404 });
        if (lager === 'privat' && nyckel !== 'privat') return new Response(null, { status: 403 });
        if (!existsSync(plats(lager, path))) return new Response(null, { status: 404 });
        const bytes = new Uint8Array(readFileSync(plats(lager, path)));
        return new Response(bytes, { headers: { 'content-type': typFor(path), 'content-length': String(bytes.byteLength) } });
      },
    };
  }

  return {
    async hamta(adress, val) {
      val?.signal?.throwIfAborted();
      const begaran = new Request(adress, val);
      const kropp = Buffer.from(await begaran.arrayBuffer());
      const url = new URL(begaran.url);
      const bar = begaran.headers.get('authorization');
      const nyckel = bar === null ? null : (LAGREN.find((lager) => bar === `Bearer ${nyckelFor(lager)}`) ?? 'okand');
      const tolkat = tolka(begaran.method, url, begaran.headers, kropp);
      // Också en okänd adress skrivs, så att provet ser den: lagren gör annars varje fel till lagring.
      const rader = (tolkat?.vagar ?? [url.pathname.slice(1)]).map((path): Molnanrop => ({ metod: begaran.method, vard: url.host, path, nyckel }));
      mkdirSync(rot, { recursive: true });
      appendFileSync(dagbok, rader.map((rad) => `${JSON.stringify(rad)}\n`).join(''));
      // Ett typfel gör paketet aldrig om.
      if (!tolkat) throw new TypeError('Adressen finns inte hos den påhittade leverantören.');
      return tolkat.svara(nyckel);
    },
    async laggUpp(lager, path, innehall) {
      spara(lager, path, innehall);
    },
    finns: (lager, path) => existsSync(plats(lager, path)),
    anrop: () => (existsSync(dagbok) ? readFileSync(dagbok, 'utf8').trimEnd().split('\n').map((rad) => JSON.parse(rad) as Molnanrop) : []),
  };
}
