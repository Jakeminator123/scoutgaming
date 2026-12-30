// Internt: det som det privata och det publika lagret gör likadant mot leverantören. Tidsgränser, prövning av posten,
// nyckeln och svaret, borttagningen, och felens diagnos utan text och adress.
import { createHash } from 'node:crypto';
import { FilFel } from './fel.ts';
import { FILTYPER, type Filpost, lasFilsokvag, provaFilpost, STORSTA_FIL } from './format.ts';
import type { Fil, Lagerval, Leverantorsfel } from './typer.ts';

/** Millisekunder. fil gäller att spara och hämta, metadata också borttagning. */
export const TIDSGRANS = { fil: 60_000, metadata: 15_000 } as const;

export const kravInteAvbruten = (signal: AbortSignal | undefined): void => {
  if (signal?.aborted) throw new FilFel('avbruten');
};

export type Grans = {
  signal: AbortSignal;
  /** Kastar när tiden är ute eller den som frågade har gett upp. */
  krav(): void;
  /** En ny väntan börjar. */
  bit(): void;
  slut(): void;
};

/** 15 sekunder för ett anrop som inte bär någon fil. */
export function metadatagrans(avbryt: AbortSignal | undefined): AbortSignal {
  const tid = AbortSignal.timeout(TIDSGRANS.metadata);
  return avbryt ? AbortSignal.any([avbryt, tid]) : tid;
}

/** 60 sekunder för hela filen. */
export function helgrans(avbryt: AbortSignal | undefined): Grans {
  const tid = AbortSignal.timeout(TIDSGRANS.fil);
  const signal = avbryt ? AbortSignal.any([avbryt, tid]) : tid;
  return { signal, krav: () => kravInteAvbruten(signal), bit() {}, slut() {} };
}

/** 60 sekunder per väntan på nästa bit, för filer som är för stora för en gräns över det hela. */
export function bitgrans(avbryt: AbortSignal | undefined): Grans {
  const vakt = new AbortController();
  const signal = avbryt ? AbortSignal.any([avbryt, vakt.signal]) : vakt.signal;
  const starta = () => setTimeout(() => vakt.abort(), TIDSGRANS.fil);
  let klocka = starta();
  return {
    signal,
    krav() {
      kravInteAvbruten(avbryt);
      if (signal.aborted) throw new FilFel('lagring');
    },
    bit() {
      clearTimeout(klocka);
      klocka = starta();
    },
    slut: () => clearTimeout(klocka),
  };
}

export const sha256Av = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

export const somFilFel = (fel: unknown): FilFel => (fel instanceof FilFel ? fel : new FilFel('lagring', { orsak: fel }));

/** En prövad kopia av posten. SVG, för stora filer och poster för ett annat lager nekas, innan leverantören tillfrågas. */
export function kravPost(post: Omit<Filpost, 'store'> & { store: string }, store: Filpost['store']): Filpost {
  const provad = provaFilpost(post);
  if (provad?.store === store) return provad;
  if (!provad && typeof post?.contentType === 'string' && !Object.hasOwn(FILTYPER, post.contentType)) throw new FilFel('fel_typ');
  if (!provad && post?.bytes > STORSTA_FIL) throw new FilFel('for_stor');
  throw new FilFel('ogiltigt');
}

export function kravNyckel(val: Lagerval): string {
  const nyckel = val.nyckel();
  if (!nyckel?.trim()) throw new FilFel('lagring');
  return nyckel;
}

/**
 * Delarna i sökvägen till en fil som ska bort. Bara vår egen form godtas, och bara en fil i det här lagret: fel lager hittar
 * inget, och hade annars svarat att filen är borta fast den ligger kvar i det andra.
 */
export function kravBorttagning({ path, store }: Pick<Fil, 'path' | 'store'>, lager: Filpost['store']): NonNullable<ReturnType<typeof lasFilsokvag>> {
  const delar = lasFilsokvag(path);
  if (!delar || store !== lager) throw new FilFel('ogiltigt');
  return delar;
}

/** Tar bort filen, och läser sedan att den är borta. Sökvägen, lagret och nyckeln är redan prövade. */
export async function taBortHos(val: Lagerval, path: string, nyckel: string, avbryt: AbortSignal | undefined): Promise<void> {
  try {
    const klient = await val.klient();
    kravInteAvbruten(avbryt);
    await klient.del(path, { nyckel, abortSignal: metadatagrans(avbryt) });
    kravInteAvbruten(avbryt);
    if (await klient.head(path, { nyckel, abortSignal: metadatagrans(avbryt) })) throw new FilFel('lagring');
  } catch (fel) {
    rapportera(val, fel);
    kravInteAvbruten(avbryt);
    throw somFilFel(fel);
  }
}

const VARD = {
  private: /^[a-z0-9]+\.private\.blob\.vercel-storage\.com$/,
  public: /^[a-z0-9]+\.public\.blob\.vercel-storage\.com$/,
} as const;

/** Leverantören måste svara med https, rätt lager och exakt sökvägen. */
export function kravSvar(svar: { url: string; pathname: string }, path: string, access: keyof typeof VARD): void {
  const url = URL.parse(svar.url);
  const ratt =
    url?.protocol === 'https:' &&
    VARD[access].test(url.hostname) &&
    !(url.username || url.password || url.port || url.search || url.hash) &&
    url.pathname === `/${path}` &&
    svar.pathname === path;
  if (!ratt) throw new FilFel('lagring');
}

function sortAv(fel: unknown): string {
  const { name, message } = Object(fel) as Partial<Error>;
  const text = typeof message === 'string' ? message.slice(0, 2048) : '';
  if (/body.*(?:disturbed|locked)/i.test(text)) return 'kropp_gar_inte_att_skicka_igen';
  if (/body.*(?:already.*(?:read|consumed)|unusable)|already.*consumed/i.test(text)) return 'kropp_forbrukad';
  if (/stream.*locked|locked.*stream/i.test(text)) return 'kropp_last';
  if (/^(?:fetch failed|Failed to fetch|Network request failed|network error|Network request timed out|terminated)$/i.test(text)) return 'natet';
  if (name === 'AbortError' || name === 'BlobRequestAbortedError' || text === 'The request was aborted.') return 'avbruten';
  return name === 'TypeError' ? 'okant_typfel' : 'okant';
}

function ursprungAv(fel: unknown): string | null {
  const { stack } = Object(fel) as Partial<Error>;
  for (const rad of typeof stack === 'string' ? stack.slice(0, 16384).split('\n').slice(1) : []) {
    if (/[\\/]undici[\\/]|node:internal\/deps\/undici/.test(rad)) return 'undici';
    if (/[\\/]@vercel[\\/]blob[\\/]/.test(rad)) return 'vercel-blob';
    if (/node:(?:internal\/streams|stream)/.test(rad)) return 'node-stream';
    if (/[\\/]grund[\\/]filer[\\/][a-z]+\.ts:\d+/.test(rad)) return 'filer';
  }
  return null;
}

const etikett = (varde: unknown): string | null => (typeof varde === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(varde) ? varde : null);

/** Lämnar diagnosen till den som lyssnar. Meddelandet följer aldrig med: det kan bära en adress eller en nyckel. */
export function rapportera(val: Lagerval, fel: unknown): void {
  const { name, code, statusCode, status, cause } = Object(fel) as Record<string, unknown>;
  const orsak = cause ? (Object(cause) as Record<string, unknown>) : null;
  const diagnos: Leverantorsfel = {
    namn: etikett(name),
    kod: etikett(code),
    status: [statusCode, status].find((varde): varde is number => Number.isInteger(varde)) ?? null,
    slag: sortAv(fel),
    ursprung: ursprungAv(fel),
    orsak: orsak && { namn: etikett(orsak.name), kod: etikett(orsak.code) },
  };
  try {
    val.vidFel?.(diagnos);
  } catch {
    // Den som lyssnar får aldrig hindra att den nya filen tas bort.
  }
}
