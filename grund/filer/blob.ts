// Leverantören bakom BlobKlient: översätter de fyra anropen till @vercel/blob. Varje lager har sin egen funktion, och den
// kan aldrig be om det andra lagrets åtkomst. Här görs också nyckeln som webbläsaren laddar upp en enda fil med.
// Lagrets egen nyckel skickas in av tjänsten, filen läser aldrig miljön.
import { randomBytes } from 'node:crypto';
import { BlobError, BlobNotFoundError, del, get, head, put } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { FilFel } from './fel.ts';
import { FILTYPER, lasFilsokvag, UPPLADDNINGSADRESS } from './format.ts';
import { kravPost } from './leverantor.ts';
import type { BlobKlient, Blobobjekt, Blobval, Utfardare } from './typer.ts';

export type Blobpaket = { put: typeof put; head: typeof head; get: typeof get; del: typeof del };

type Lagret = 'private' | 'public';

/**
 * Lagrets id blir en del av adressen som nyckeln skickas till, så där godtas bara bokstäver och siffror. Resten är
 * leverantörens sak. Utan en nyckel letar paketet på egen hand efter en annan i miljön.
 */
const NYCKELFORM = /^vercel_blob_rw_([a-zA-Z0-9]+)_\S+$/;

/** Webbläsarens nyckel: lagrets id, och sedan signaturen och villkoren i base64. Lagrets egen nyckel har aldrig den formen. */
const KLIENTNYCKEL = /^vercel_blob_client_([a-zA-Z0-9]+)_[a-zA-Z0-9+/]+={0,2}$/;

/** Sekunder. Så länge får leverantörens egna servrar spara en privat fil, också en som webbläsaren laddar upp. */
const PRIVAT_LIVSLANGD = 60;

/** Felet går orört till lagret. Paketet kallar alla sina fel Error, så klassens namn läggs till för diagnosen. */
function kasta(fel: unknown): never {
  if (fel instanceof BlobError) fel.name = fel.constructor.name;
  throw fel;
}

/**
 * Bara filen får saknas. Saknas hela lagret är det ett fel, annars ser varje fil ut att vara borta. Det gör den ändå om nyckeln
 * hör till det andra lagret: head och del har ingen åtkomst att ange. Det måste tjänsten pröva, se LAS-MIG.md.
 */
const saknad = (fel: unknown): null => (fel instanceof BlobNotFoundError ? null : kasta(fel));

/** Väljer fälten ett och ett, så att paketets downloadUrl aldrig följer med. */
const objekt = ({ url, pathname, contentType, size }: Blobobjekt): Blobobjekt => ({ url, pathname, contentType, size });

function skapaKlient(lagret: Lagret, paket: Blobpaket): BlobKlient {
  /** Allt som prövas innan paketet anropas. Paketet godtar annars en hel adress, och skickar nyckeln dit. */
  function krav(path: string, begart: Lagret, { nyckel, abortSignal }: Blobval): { filslut: string; val: { token: string; abortSignal: AbortSignal } } {
    const delar = lasFilsokvag(path);
    if (!delar) throw new FilFel('felformad');
    if (begart !== lagret || (lagret === 'public' && delar.slag === 'personer')) throw new FilFel('nekad');
    if (!NYCKELFORM.test(nyckel)) throw new FilFel('lagring');
    return { filslut: delar.filslut, val: { token: nyckel, abortSignal } };
  }

  return {
    // Prövar inte adressen i svaret. Det gör lagret, som då också tar bort filen. Ett fel härifrån säger inte om filen sparades:
    // svaret kan ha tappats, eller avbrottet ha kommit, när den redan låg hos leverantören.
    async put(path, innehall, { access, contentType, livslangdSek, ...resten }) {
      const { filslut, val } = krav(path, access, resten);
      if (FILTYPER[contentType] !== filslut) throw new FilFel('fel_typ');
      const livslangd = lagret === 'private' ? PRIVAT_LIVSLANGD : livslangdSek;
      const kropp = innehall instanceof Uint8Array ? Buffer.from(innehall.buffer, innehall.byteOffset, innehall.byteLength) : innehall;
      const svar = await paket
        .put(path, kropp, {
          ...val,
          access: lagret,
          contentType,
          addRandomSuffix: false,
          allowOverwrite: false,
          ...(livslangd !== undefined && { cacheControlMaxAge: livslangd }),
        })
        .catch(kasta);
      return { url: svar.url, pathname: svar.pathname, contentType: svar.contentType };
    },

    async head(path, val) {
      const svar = await paket.head(path, krav(path, lagret, val).val).catch(saknad);
      return svar && objekt(svar);
    },

    async get(path, { access, ...resten }) {
      const { val } = krav(path, access, resten);
      const svar = await paket.get(path, { ...val, access: lagret, useCache: false }).catch(kasta);
      if (!svar) return null;
      if (svar.statusCode !== 200) throw new FilFel('lagring');
      return { stream: svar.stream, headers: svar.headers, blob: objekt(svar.blob) };
    },

    async del(path, val) {
      await paket.del(path, krav(path, lagret, val).val).catch(saknad);
    },
  };
}

/** För det privata lagret. Utan argument används det riktiga paketet. Proven skickar in egna funktioner. */
export function skapaPrivatKlient(paket: Blobpaket = { put, head, get, del }): BlobKlient {
  return skapaKlient('private', paket);
}

/** För det publika lagret, som aldrig rör en persons fil. Utan argument används det riktiga paketet. */
export function skapaPublikKlient(paket: Blobpaket = { put, head, get, del }): BlobKlient {
  return skapaKlient('public', paket);
}

/**
 * Ger webbläsaren en nyckel för en enda fil i det privata lagret. nyckel är lagrets egen, ur tjänstens miljö.
 * Paketet räknar ut den utan nät och godtar en tid som har gått, så allt prövas här först.
 * Utan andra argumentet används det riktiga paketet.
 */
export function skapaUtfardare(nyckel: () => string | null, gorNyckel = generateClientTokenFromReadWriteToken): Utfardare {
  return async ({ path, contentType, bytes, gallerTill }) => {
    const delar = lasFilsokvag(path);
    if (!delar) throw new FilFel('felformad');
    kravPost({ store: 'blob', path, sha256: delar.sha256, bytes, contentType }, 'blob');
    const validUntil = gallerTill.getTime();
    if (!Number.isInteger(validUntil) || validUntil <= Date.now()) throw new FilFel('inaktuell');
    const token = nyckel() ?? '';
    const lagretsId = NYCKELFORM.exec(token)?.[1];
    if (!lagretsId) throw new FilFel('lagring');

    const svar = await gorNyckel({
      token,
      pathname: path,
      allowedContentTypes: [contentType],
      maximumSizeInBytes: bytes,
      validUntil,
      addRandomSuffix: false,
      allowOverwrite: false,
      cacheControlMaxAge: PRIVAT_LIVSLANGD,
    });
    // Bara en klientnyckel för samma lager lämnas ut, aldrig lagrets egen.
    if (KLIENTNYCKEL.exec(svar)?.[1] !== lagretsId) throw new FilFel('lagring');
    return svar;
  };
}

export type Uppladdning = { adress: string; metod: 'PUT'; huvuden: Readonly<Record<string, string>> };

/**
 * Så skickar webbläsaren filen: kroppen är filen och inget annat. nyckel är den som utfärdaren gav, fältet token i Tillstand.
 * Huvudena är de som paketets egen put skickar. Ett prov jämför dem.
 */
export function beskrivUppladdning({ path, contentType, nyckel }: { path: string; contentType: string; nyckel: string }): Uppladdning {
  const delar = lasFilsokvag(path);
  if (!delar) throw new FilFel('felformad');
  if (FILTYPER[contentType] !== delar.filslut) throw new FilFel('fel_typ');
  const lagretsId = KLIENTNYCKEL.exec(nyckel)?.[1];
  if (!lagretsId) throw new FilFel('lagring');
  return {
    adress: `${UPPLADDNINGSADRESS}?${new URLSearchParams({ pathname: path })}`,
    metod: 'PUT',
    huvuden: {
      authorization: `Bearer ${nyckel}`,
      'x-api-version': '13',
      'x-content-type': contentType,
      'x-vercel-blob-access': 'private',
      'x-vercel-blob-store-id': lagretsId,
      'x-api-blob-request-attempt': '0',
      'x-api-blob-request-id': `${lagretsId}:${Date.now()}:${randomBytes(7).toString('hex')}`,
    },
  };
}
