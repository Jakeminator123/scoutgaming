// Studions fillager. lagerval.ts säger vilket miljön pekar ut. Rutterna och webbläsarens kod är desamma i båda lägena.
//
// Molnet: det privata lagret hos leverantören, med nyckeln i STUDIO_PRIVAT_NYCKEL. Den stannar på servern. Webbläsaren får en egen
// nyckel som gäller en enda fil i 15 minuter, och skickar filen direkt till leverantören. Innan den första nyckeln lämnas ut prövas
// lagret, se provaLagret.
//
// Den egna datorn: startprogrammet i prov/klick svarar. <sökväg> är alltid den som filsokvag i grund/filer/format ger:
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
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { type BlobKlient, type Blobobjekt, FilFel, filsokvag, hamtaNyckel, type PrivatLager, skapaPrivatLager, type Tillstandsrad } from '@scout/grund-filer';
import { beskrivUppladdning, skapaPrivatKlient, skapaUtfardare } from '@scout/grund-filer/blob';
import type { Tillstandssvar } from './filrutter.ts';
import { type Fillagerval, lasLagerval } from './lagerval.ts';
import type { Miljo } from './miljo.ts';

/** Det som en signerad adress gäller. till är millisekunder sedan 1970. */
export type Villkor = { sokvag: string; typ: string; bytes: number; till: number };
export type Studiolager = {
  privat: PrivatLager;
  /** Efter commit, aldrig inne i en transaktion. */
  tillstand(rad: Tillstandsrad): Promise<Tillstandssvar>;
};
type Installning = Extract<Fillagerval, { slag: 'lokalt' }>;

/** HMAC-SHA256 med nyckeln, i hex, över sökvägen, typen, antalet byte och tiden på var sin rad. */
export function signera(nyckel: string, { sokvag, typ, bytes, till }: Villkor): string {
  return createHmac('sha256', nyckel).update([sokvag, typ, bytes, till].join('\n')).digest('hex');
}

/** null när en inställning saknas eller är trasig: då svarar rutterna 503. */
export function lagret(miljo: Miljo = process.env): Studiolager | null {
  const val = lasLagerval(miljo);
  if (val === null) return null;
  return val.slag === 'molnet' ? molnlagret(val.nyckel) : lokalaLagret(val);
}

// Molnet ---------------------------------------------------------------------------------------------------------

function molnlagret(nyckel: string): Studiolager {
  const privat = skapaPrivatLager({ klient: async () => skapaPrivatKlient(), nyckel: () => nyckel });
  return {
    privat,
    async tillstand(rad) {
      await provaEnGang(privat, nyckel);
      const { id, token, gallerTill } = await hamtaNyckel(skapaUtfardare(() => nyckel), rad);
      const { adress, huvuden } = beskrivUppladdning({ path: rad.path, contentType: rad.contentType, nyckel: token });
      return { id, adress, huvuden, gallerTill: gallerTill.toISOString() };
    },
  };
}

/** Prövningarna som pågår eller har gått igenom, per nyckel. En som faller stryks, så att nästa försök prövar igen. */
const provade = new Map<string, Promise<void>>();

function provaEnGang(privat: PrivatLager, nyckel: string): Promise<void> {
  const finns = provade.get(nyckel);
  if (finns) return finns;
  const { promise: forSent, reject } = Promise.withResolvers<never>();
  const klocka = setTimeout(() => reject(new FilFel('lagring')), 10_000);
  const ny = Promise.race([provaLagret(privat), forSent])
    .catch((fel: unknown) => {
      provade.delete(nyckel);
      throw new FilFel('lagring', { orsak: fel });
    })
    .finally(() => clearTimeout(klocka));
  provade.set(nyckel, ny);
  return ny;
}

/**
 * Sparar, läser och tar bort en påhittad fil. Hör nyckeln till ett publikt lager faller det här, och då får webbläsaren aldrig en
 * nyckel dit: annars hade en persons fil kunnat hamna öppet på nätet.
 */
async function provaLagret(privat: PrivatLager): Promise<void> {
  const innehall = Buffer.from('{}');
  const contentType = 'application/json';
  const sha256 = createHash('sha256').update(innehall).digest('hex');
  const post = { store: 'blob', path: filsokvag('rorelser', randomUUID(), sha256, contentType), sha256, bytes: innehall.length, contentType } as const;
  const tid = AbortSignal.timeout(6_000);
  try {
    await privat.spara(post, innehall, tid);
    await privat.provaInnehall(post, tid);
  } finally {
    // Också när spara föll: felet säger inte om filen hann sparas.
    await privat.taBort(post);
  }
}

// Den egna datorn ------------------------------------------------------------------------------------------------

function lokalaLagret(val: Installning): Studiolager {
  return {
    privat: skapaPrivatLager({ klient: async () => skapaKlient(val.adress), nyckel: () => val.nyckel }),
    async tillstand(rad) {
      // Den signerade adressen är hela nyckeln: den gäller en fil, en gång, till tiden är ute.
      const { id, token: adress, gallerTill } = await hamtaNyckel(async (villkor) => signeradAdress(val, villkor), rad);
      return { id, adress, huvuden: { 'content-type': rad.contentType }, gallerTill: gallerTill.toISOString() };
    },
  };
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
