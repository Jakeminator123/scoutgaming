// Studions fillager. I dag finns bara det på den egna datorn, som startprogrammet i prov/klick svarar för. Molnets lager byts in här.
//
// Protokollet mot fillagret. <sökväg> är alltid den som filsokvag i grund/filer/format ger:
//
//   FILLAGER        http://localhost:<port>/lokala-filer/lager
//   FILLAGER_NYCKEL 32 till 200 tecken av a-z, A-Z, 0-9, _ och -
//
//   Studion         PUT, HEAD, GET och DELETE på <FILLAGER>/<sökväg>, med huvudet authorization: Bearer <FILLAGER_NYCKEL>
//   Webbläsaren     PUT på <FILLAGER>/<sökväg>?typ=<innehållstyp>&bytes=<antal>&till=<ms sedan 1970>&signatur=<hex>
//                   med huvudet content-type: <innehållstyp> och ingen nyckel. signatur är signera(nyckel, villkor) här nedanför.
//
//   PUT             201. En fil som finns skrivs aldrig över: 409. Fel nyckel eller signatur, eller för sent: 403.
//                   Fler eller färre byte än signaturen säger: 413 eller 400, och ingen fil blir kvar.
//   HEAD och GET    200 med content-length och content-type, eller 404
//   DELETE          204, också när filen redan är borta
import { createHmac } from 'node:crypto';
import { type BlobKlient, type Blobobjekt, hamtaNyckel, type PrivatLager, skapaPrivatLager, type Tillstandsrad } from '@scout/grund-filer';
import type { Tillstandssvar } from './filrutter.ts';

/** Det som en signerad adress gäller. till är millisekunder sedan 1970. */
export type Villkor = { sokvag: string; typ: string; bytes: number; till: number };
export type Studiolager = {
  privat: PrivatLager;
  /** Efter commit, aldrig inne i en transaktion. */
  tillstand(rad: Tillstandsrad): Promise<Tillstandssvar>;
};
type Installning = { adress: string; nyckel: string };

/** HMAC-SHA256 med nyckeln, i hex, över sökvägen, typen, antalet byte och tiden på var sin rad. */
export function signera(nyckel: string, { sokvag, typ, bytes, till }: Villkor): string {
  return createHmac('sha256', nyckel).update([sokvag, typ, bytes, till].join('\n')).digest('hex');
}

/** null när en inställning saknas eller är trasig: då svarar rutterna 503. Bara den egna datorn godtas. */
export function lagret(miljo: Readonly<Record<string, string | undefined>> = process.env): Studiolager | null {
  const val = lasInstallning(miljo);
  if (val === null) return null;
  return {
    privat: skapaPrivatLager({ klient: async () => skapaKlient(val.adress), nyckel: () => val.nyckel }),
    async tillstand(rad) {
      // Den signerade adressen är hela nyckeln: den gäller en fil, en gång, till tiden är ute.
      const { id, token: adress, gallerTill } = await hamtaNyckel(async (villkor) => signeradAdress(val, villkor), rad);
      return { id, adress, huvuden: { 'content-type': rad.contentType }, gallerTill: gallerTill.toISOString() };
    },
  };
}

// Inre -----------------------------------------------------------------------------------------------------------

const ADRESS = /^http:\/\/localhost(?::\d{1,5})?(?:\/[a-z0-9-]+)+$/;
const NYCKEL = /^[A-Za-z0-9_-]{32,200}$/;

function lasInstallning({ FILLAGER, FILLAGER_NYCKEL }: Readonly<Record<string, string | undefined>>): Installning | null {
  const duger = FILLAGER !== undefined && ADRESS.test(FILLAGER) && URL.canParse(FILLAGER) && FILLAGER_NYCKEL !== undefined && NYCKEL.test(FILLAGER_NYCKEL);
  return duger ? { adress: FILLAGER, nyckel: FILLAGER_NYCKEL } : null;
}

function signeradAdress({ adress, nyckel }: Installning, rad: { path: string; contentType: string; bytes: number; gallerTill: Date }): string {
  const villkor = { sokvag: rad.path, typ: rad.contentType, bytes: rad.bytes, till: rad.gallerTill.getTime() };
  const { typ, bytes, till } = villkor;
  const sok = new URLSearchParams({ typ, bytes: String(bytes), till: String(till), signatur: signera(nyckel, villkor) });
  return `${adress}/${rad.path}?${sok}`;
}

/** Felet bär bara statusen, aldrig adressen. grund/filer gör det till lagring. */
const nej = ({ status }: Response): Error => Object.assign(new Error('Fillagret sa nej.'), { status });

/** Filklienten över http. grund/filer prövar svaret som leverantörens, så adressen i svaret har den formen. Ingen frågar den. */
function skapaKlient(adress: string): BlobKlient {
  const fraga = (metod: string, sokvag: string, { nyckel, abortSignal }: { nyckel: string; abortSignal: AbortSignal }, mer: { typ?: string; kropp?: BodyInit } = {}): Promise<Response> =>
    fetch(`${adress}/${sokvag}`, {
      method: metod,
      headers: { authorization: `Bearer ${nyckel}`, ...(mer.typ !== undefined && { 'content-type': mer.typ }) },
      signal: abortSignal,
      redirect: 'error',
      cache: 'no-store',
      ...(mer.kropp !== undefined && { body: mer.kropp, duplex: 'half' }),
    });
  const objekt = (sokvag: string, contentType: string): Omit<Blobobjekt, 'size'> => ({
    url: `https://lokal.private.blob.vercel-storage.com/${sokvag}`,
    pathname: sokvag,
    contentType,
  });
  const medLangd = (sokvag: string, { headers }: Response): Blobobjekt => ({
    ...objekt(sokvag, headers.get('content-type') ?? ''),
    size: Number(headers.get('content-length') ?? 0),
  });
  /** Studion har inget publikt lager. */
  const kravPrivat = (access: 'private' | 'public'): void => {
    if (access !== 'private') throw new Error('Studions fillager är bara privat.');
  };

  return {
    async put(sokvag, innehall, { access, contentType, ...val }) {
      kravPrivat(access);
      const svar = await fraga('PUT', sokvag, val, { typ: contentType, kropp: innehall as BodyInit });
      await svar.body?.cancel();
      if (!svar.ok) throw nej(svar);
      return objekt(sokvag, contentType);
    },
    async head(sokvag, val) {
      const svar = await fraga('HEAD', sokvag, val);
      if (svar.status === 404) return null;
      if (!svar.ok) throw nej(svar);
      return medLangd(sokvag, svar);
    },
    async get(sokvag, { access, ...val }) {
      kravPrivat(access);
      const svar = await fraga('GET', sokvag, val);
      if (svar.ok && svar.body) return { stream: svar.body, headers: svar.headers, blob: medLangd(sokvag, svar) };
      await svar.body?.cancel();
      if (svar.status === 404) return null;
      throw nej(svar);
    },
    async del(sokvag, val) {
      const svar = await fraga('DELETE', sokvag, val);
      await svar.body?.cancel();
      if (!svar.ok && svar.status !== 404) throw nej(svar);
    },
  };
}
