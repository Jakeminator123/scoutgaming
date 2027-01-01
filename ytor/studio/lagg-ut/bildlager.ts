// Studions väg till det publika lagret, för scenernas bilder. Bara för servern. På den egna datorn svarar startprogrammet i prov/klick
// på samma adress som webben läser filerna på, och i molnet är det leverantörens lager.
import { type BlobKlient, type Fil, FilFel, skapaPubliktLager } from '@scout/grund-filer';
import { lasFiler, lasLagret } from '../filer.ts';
import type { Miljo } from '../miljo.ts';

export type Bildlager = {
  /** Bara en bild vars dealer är prövad utan person. Ligger samma bild redan där är det ett ja. */
  spara(fil: Fil, innehall: Uint8Array): Promise<void>;
  taBort(fil: Fil): Promise<void>;
};

type Plats = { vard: string; nyckel: string; klient: () => Promise<BlobKlient> };

/** Längre väntar servern inte på ett svar från lagret. Webbläsaren har redan gett upp då och lagt ut utan bild. */
const VANTAN = 10_000;
const LOKAL_VARD = 'lokal.public.blob.vercel-storage.com';
const NYCKEL = /^[A-Za-z0-9_-]{32,200}$/;

const molnklient = async (): Promise<BlobKlient> => (await import('@scout/grund-filer/blob')).skapaPublikKlient();

/**
 * null när en inställning saknas eller är trasig: bilder går inte att spara här, och scenen läggs ut utan egen bild. Lokalt läses
 * FILLAGER, FILLAGER_NYCKEL och FILMFILER, i molnet FILVARD och STUDIO_PUBLIK_NYCKEL. `prov` byter klienten och väntan i proven.
 */
export function lasBildlager(miljo: Miljo = process.env, prov: { klient?: () => Promise<BlobKlient>; vantan?: number } = {}): Bildlager | null {
  const plats = lasLokalt(miljo) ?? lasMolnet(miljo, prov.klient ?? molnklient);
  return plats && skapa(plats, prov.vantan ?? VANTAN);
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Bara den egna datorn godtas, och bara när filerna lämnas ut därifrån. */
function lasLokalt(miljo: Miljo): Plats | null {
  const { FILLAGER, FILLAGER_NYCKEL: nyckel } = miljo;
  const { film: vag } = lasFiler(miljo);
  const url = FILLAGER === undefined ? null : URL.parse(FILLAGER);
  if (url?.protocol !== 'http:' || url.hostname !== 'localhost' || !vag?.startsWith('/') || nyckel === undefined || !NYCKEL.test(nyckel)) return null;
  const klient = skapaLokalKlient(url.origin + vag);
  return { vard: LOKAL_VARD, nyckel, klient: async () => klient };
}

function lasMolnet(miljo: Miljo, klient: Plats['klient']): Plats | null {
  const [vard, nyckel] = [lasLagret(miljo), miljo.STUDIO_PUBLIK_NYCKEL];
  return vard === null || !nyckel?.trim() ? null : { vard, nyckel, klient };
}

function skapa({ vard, nyckel, klient: hamta }: Plats, vantan: number): Bildlager {
  const klient = async (): Promise<BlobKlient> => medVantan(await hamta(), vantan);
  const lager = skapaPubliktLager({ klient, nyckel: () => nyckel });
  const arRatt = (adress: string): boolean => URL.parse(adress)?.hostname === vard;

  return {
    async spara(fil, innehall) {
      let url: string;
      try {
        ({ url } = await lager.spara(fil, innehall, { dealerUtanPerson: true }));
      } catch (fel) {
        // Lagret skriver aldrig över. Sökvägen bär innehållets avtryck, så en lika stor fil där är samma bild: ett tappat svar eller två flikar.
        const finns = await klient().then((en) => en.head(fil.path, { nyckel, abortSignal: AbortSignal.timeout(vantan) })).catch(() => null);
        if (finns?.size === fil.bytes && arRatt(finns.url)) return;
        throw fel;
      }
      if (arRatt(url)) return;
      // Nyckeln hör till ett annat lager än det som korten läser.
      await lager.taBort(fil).catch(() => {});
      throw new FilFel('lagring');
    },
    taBort: (fil) => lager.taBort(fil),
  };
}

/** Samma klient med en kortare gräns än lagrets egen. */
function medVantan(klient: BlobKlient, vantan: number): BlobKlient {
  const inom = <V extends { abortSignal: AbortSignal }>(val: V): V => ({ ...val, abortSignal: AbortSignal.any([val.abortSignal, AbortSignal.timeout(vantan)]) });
  return {
    put: (sokvag, innehall, val) => klient.put(sokvag, innehall, inom(val)),
    head: (sokvag, val) => klient.head(sokvag, inom(val)),
    get: (sokvag, val) => klient.get(sokvag, inom(val)),
    del: (sokvag, val) => klient.del(sokvag, inom(val)),
  };
}

/** Startprogrammets publika filer över http: PUT, HEAD och DELETE med nyckeln. Felet bär bara statusen, aldrig adressen. */
function skapaLokalKlient(adress: string): BlobKlient {
  const fraga = async (metod: string, sokvag: string, { nyckel, abortSignal }: { nyckel: string; abortSignal: AbortSignal }, mer: { typ?: string; kropp?: BodyInit } = {}): Promise<Response> => {
    const svar = await fetch(`${adress}/${sokvag}`, {
      method: metod, signal: abortSignal, redirect: 'error', cache: 'no-store',
      headers: { authorization: `Bearer ${nyckel}`, ...(mer.typ !== undefined && { 'content-type': mer.typ }) },
      ...(mer.kropp !== undefined && { body: mer.kropp }),
    });
    await svar.body?.cancel();
    if (!svar.ok && svar.status !== 404) throw Object.assign(new Error('Startprogrammet sa nej.'), { status: svar.status });
    return svar;
  };
  const objekt = (sokvag: string, contentType: string) => ({ url: `https://${LOKAL_VARD}/${sokvag}`, pathname: sokvag, contentType });
  return {
    async put(sokvag, innehall, { contentType, ...val }) {
      const svar = await fraga('PUT', sokvag, val, { typ: contentType, kropp: innehall as BodyInit });
      if (!svar.ok) throw new Error('Startprogrammet tar inte emot bilden.');
      return objekt(sokvag, contentType);
    },
    async head(sokvag, val) {
      const { ok, headers } = await fraga('HEAD', sokvag, val);
      return ok ? { ...objekt(sokvag, headers.get('content-type') ?? ''), size: Number(headers.get('content-length') ?? 0) } : null;
    },
    get: () => Promise.reject(new Error('Studion läser aldrig en bild härifrån.')),
    async del(sokvag, val) {
      await fraga('DELETE', sokvag, val);
    },
  };
}
