// Det privata lagret: spara, pröva och öppna en prövad fil.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { type ProvadFil, type Skriv, skapaCache } from './cache.ts';
import { FilFel } from './fel.ts';
import { FILTYPER, type Filpost, sammaFiltyp } from './format.ts';
import {
  bitgrans,
  type Grans,
  helgrans,
  kravBorttagning,
  kravInteAvbruten,
  kravNyckel,
  kravPost,
  kravSvar,
  metadatagrans,
  rapportera,
  sha256Av,
  somFilFel,
  taBortHos,
  TIDSGRANS,
} from './leverantor.ts';
import type { BlobKlient, Lagerval, PrivatLager } from './typer.ts';
import { lamnaUt } from './utlamning.ts';

/** Kastar när strömmen inte är precis så lång som posten säger, eller har ett annat avtryck. */
function raknare(post: Filpost): { bit(bit: Uint8Array): void; slut(): void } {
  const hash = createHash('sha256');
  let bytes = 0;
  return {
    bit(bit) {
      bytes += bit.byteLength;
      if (bytes > post.bytes) throw new FilFel('inaktuell');
      hash.update(bit);
    },
    slut() {
      if (bytes !== post.bytes || hash.digest('hex') !== post.sha256) throw new FilFel('inaktuell');
    },
  };
}

/** Räknar strömmen medan den skickas. Ett fel avtryck fäller den före slutet, så att leverantören aldrig får en hel fil. */
function raknad(kalla: ReadableStream<Uint8Array>, post: Filpost, grans: Grans): { strom: ReadableStream<Uint8Array>; fel(): unknown; stang(): void } {
  const rakna = raknare(post);
  let fel: unknown;
  const prova = (gor: () => void): void => {
    try {
      gor();
    } catch (orsak) {
      fel = orsak;
      throw orsak;
    }
  };
  // Fäller båda ändarna, så att också källan stängs när leverantören föll eller tiden gick ut utan att den läste klart.
  let stang = (): void => {};
  const matare = new TransformStream<Uint8Array, Uint8Array>({
    start(styr) {
      stang = () => styr.error(new Error('Strömmen stängdes.'));
      grans.signal.addEventListener('abort', stang, { once: true });
    },
    transform(bit, styr) {
      grans.bit();
      prova(() => rakna.bit(bit));
      styr.enqueue(bit);
    },
    flush: () => prova(rakna.slut),
  });
  return { strom: kalla.pipeThrough(matare), fel: () => fel, stang };
}

/** Läser hela filen hos leverantören och räknar den, och ger varje bit till skriv. */
async function lasAllt(klient: BlobKlient, nyckel: string, post: Filpost, grans: Grans, skriv?: Skriv): Promise<void> {
  let svar: Awaited<ReturnType<BlobKlient['get']>>;
  grans.krav();
  try {
    svar = await klient.get(post.path, { access: 'private', nyckel, abortSignal: grans.signal });
  } catch (fel) {
    grans.krav();
    throw new FilFel('lagring', { orsak: fel });
  }
  const lasare = svar?.stream.getReader();
  // Svaret kan ha kommit när den som frågade ger upp. Då stängs också kroppen, som annars väntar på nästa bit.
  const avbryt = (): void => void lasare?.cancel().catch(() => {});
  grans.signal.addEventListener('abort', avbryt, { once: true });
  try {
    grans.krav();
    if (!svar || !lasare) throw new FilFel('saknas');
    kravSvar(svar.blob, post.path, 'private');
    // Längden i huvudet är den som skickades. Är kroppen komprimerad, eller saknas längden, prövas filen bara av räknaren.
    const kodning = svar.headers.get('content-encoding')?.trim().toLowerCase() ?? '';
    const okandLangd = ['gzip', 'br', 'deflate'].includes(kodning) || (svar.headers.get('content-length') === null && svar.blob.size === 0);
    if ((!okandLangd && svar.blob.size !== post.bytes) || !sammaFiltyp(svar.blob.contentType, post.contentType)) throw new FilFel('inaktuell');
    const rakna = raknare(post);
    for (;;) {
      grans.bit();
      const { done, value } = await lasare.read();
      grans.krav();
      if (done) break;
      rakna.bit(value);
      await skriv?.(value);
      grans.krav();
    }
    rakna.slut();
  } catch (fel) {
    grans.krav();
    throw fel;
  } finally {
    grans.signal.removeEventListener('abort', avbryt);
    await lasare?.cancel().catch(() => {});
    lasare?.releaseLock();
  }
}

export function skapaPrivatLager(val: Lagerval): PrivatLager {
  const cache = skapaCache(val);

  /** Posten och nyckeln prövas innan leverantören eller cachen tillfrågas. */
  const krav = (ra: Filpost): { post: Filpost; nyckel: string } => ({ post: kravPost(ra, 'blob'), nyckel: kravNyckel(val) });

  async function las(post: Filpost, nyckel: string, grans: Grans, skriv?: Skriv): Promise<void> {
    try {
      await lasAllt(await val.klient(), nyckel, post, grans, skriv);
    } catch (fel) {
      throw somFilFel(fel);
    } finally {
      grans.slut();
    }
  }

  const hamta = (post: Filpost, nyckel: string, avbryt?: AbortSignal, grans = helgrans): Promise<void> =>
    cache.hamta(post, avbryt, (skriv) => las(post, nyckel, grans(avbryt), skriv));

  /** Bara för ett objekt som anropet själv nyss skapade. */
  async function taBortNy(klient: BlobKlient, post: Filpost, nyckel: string): Promise<void> {
    await klient.del(post.path, { nyckel, abortSignal: AbortSignal.timeout(TIDSGRANS.metadata) }).catch(() => {});
    await cache.taBort(post);
  }

  /** Kopian i den egna processens cache. Också en kopia som är på väg in ska bort. */
  async function taBortKopian(path: string, { sha256, filslut }: ReturnType<typeof kravBorttagning>, avbryt: AbortSignal | undefined): Promise<void> {
    const contentType = Object.keys(FILTYPER).find((typ) => FILTYPER[typ] === filslut) ?? '';
    const post: Filpost = { store: 'blob', path, sha256, bytes: 0, contentType };
    const signal = metadatagrans(avbryt);
    // En hämtning som redan pågår lägger annars kopian på plats efteråt. Pågår ingen svarar den här med saknas direkt.
    await cache.hamta(post, signal, () => Promise.reject(new FilFel('saknas'))).catch(() => {});
    await cache.taBort(post);
    if (signal.aborted || existsSync(cache.plats(post))) {
      kravInteAvbruten(avbryt);
      throw new FilFel('lagring');
    }
  }

  return {
    async spara(ra, innehall, avbryt) {
      kravInteAvbruten(avbryt);
      const { post, nyckel } = krav(ra);
      const helt = innehall instanceof Uint8Array;
      if (helt && (innehall.byteLength !== post.bytes || sha256Av(innehall) !== post.sha256)) throw new FilFel('inaktuell');
      const klient = await val.klient().catch((fel: unknown) => {
        throw somFilFel(fel);
      });
      const nyGrans = helt ? helgrans : bitgrans;
      const grans = nyGrans(avbryt);
      const skickas = helt ? undefined : raknad(innehall, post, grans);
      let skapad = false;
      try {
        const svar = await klient.put(post.path, skickas?.strom ?? (innehall as Uint8Array), {
          access: 'private',
          nyckel,
          contentType: post.contentType,
          abortSignal: grans.signal,
        });
        skapad = true;
        grans.slut();
        kravSvar(svar, post.path, 'private');
        if (post.bytes <= cache.tak) await hamta(post, nyckel, avbryt, nyGrans);
        else await las(post, nyckel, bitgrans(avbryt));
        return post;
      } catch (fel) {
        grans.slut();
        skickas?.stang();
        rapportera(val, fel);
        if (skapad) await taBortNy(klient, post, nyckel);
        // Leverantören kan ha packat in strömmens eget fel.
        const eget = skickas?.fel();
        if (eget instanceof FilFel) throw eget;
        if (!(fel instanceof FilFel)) kravInteAvbruten(avbryt);
        throw somFilFel(fel);
      }
    },

    async provaMetadata(ra, avbryt) {
      kravInteAvbruten(avbryt);
      const post = kravPost(ra, 'blob');
      try {
        const nyckel = kravNyckel(val);
        const klient = await val.klient();
        const svar = await klient.head(post.path, { nyckel, abortSignal: metadatagrans(avbryt) });
        kravInteAvbruten(avbryt);
        if (!svar) return 404;
        kravSvar(svar, post.path, 'private');
        return svar.size === post.bytes && sammaFiltyp(svar.contentType, post.contentType) ? 200 : 409;
      } catch {
        kravInteAvbruten(avbryt);
        return 503;
      }
    },

    async provaInnehall(ra, avbryt) {
      kravInteAvbruten(avbryt);
      const { post, nyckel } = krav(ra);
      await las(post, nyckel, bitgrans(avbryt));
    },

    async medProvadFil(ra, gor, avbryt) {
      kravInteAvbruten(avbryt);
      const { post, nyckel } = krav(ra);
      const plats = cache.plats(post);
      const slapp = cache.lana(plats);
      let provad: ProvadFil | undefined;
      try {
        await hamta(post, nyckel, avbryt);
        kravInteAvbruten(avbryt);
        provad = await cache.oppna(post);
        kravInteAvbruten(avbryt);
        const svar = await gor(provad.fil);
        await provad.kravOforandrad();
        kravInteAvbruten(avbryt);
        return svar;
      } catch (fel) {
        cache.misstro(plats);
        throw fel;
      } finally {
        await provad?.fil.close().catch(() => {});
        slapp();
      }
    },

    lamnaUt: (post, begaran) => lamnaUt({ cache, krav: (ra) => krav(ra).post, hamta: (provad) => hamta(provad, kravNyckel(val)) }, post, begaran),

    async taBort(fil, avbryt) {
      // Före allt annat, som i de andra: kopian i cachen kan höra till någon som har tagit över mappen.
      kravInteAvbruten(avbryt);
      const delar = kravBorttagning(fil, 'blob');
      const nyckel = kravNyckel(val);
      try {
        await taBortHos(val, fil.path, nyckel, avbryt);
      } finally {
        await taBortKopian(fil.path, delar, avbryt);
      }
    },
  };
}
