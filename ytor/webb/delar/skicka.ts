// Ett försök per klick mot en egen rutt. Bara ett svar med rätt status och rätt form är lyckat. Serverns text når aldrig sidan.
import type { KontoFelKod } from '@scout/grund-konton';

export type Utfall<T> = { ok: true; data: T } | { ok: false; kod: KontoFelKod | 'okant'; vanta?: number };

/** En ny kod i grund/konton utan rad här är ett typfel. */
const KODER: Readonly<Record<KontoFelKod, true>> = {
  felformad: true, ej_inloggad: true, nekad: true, saknas: true, fel_metod: true, inaktuell: true, upptaget: true,
  sista_admin: true, stangt: true, for_stor: true, fel_typ: true, ogiltigt: true, for_manga: true, lagring: true,
};
const TIDSGRANS = 20_000;

/** las prövar svarets form och ger null för allt annat. Ett avbrott gör aldrig ett nytt försök: det första kan ha gått fram. */
export async function skicka<T>(
  vag: `/api/${string}`,
  kropp: object,
  las: (ra: unknown) => T | null,
  { metod = 'POST', hamta = fetch }: { metod?: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; hamta?: typeof fetch } = {},
): Promise<Utfall<T>> {
  try {
    const svar = await hamta(vag, {
      method: metod,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(kropp),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TIDSGRANS),
    });
    if (svar.redirected) return { ok: false, kod: 'okant' };
    const ra: unknown = svar.status === 204 ? null : await svar.json();
    if (!svar.ok) return nej(ra, svar.headers);
    const data = las(ra);
    return data === null ? { ok: false, kod: 'okant' } : { ok: true, data };
  } catch {
    return { ok: false, kod: 'okant' };
  }
}

/** Medan ett anrop pågår gör nästa klick ingenting. Behåll funktionen mellan ritningarna, annars börjar den om. */
export function ettITaget<A extends unknown[]>(gor: (...a: A) => Promise<void>): (...a: A) => Promise<void> {
  let pagar: Promise<void> | null = null;
  return (...a) => (pagar ??= gor(...a).finally(() => {
    pagar = null;
  }));
}

// Inre -----------------------------------------------------------------------------------------------------------

function nej(ra: unknown, huvuden: Headers): Utfall<never> {
  const kod = typeof ra === 'object' && ra !== null && 'kod' in ra ? ra.kod : undefined;
  if (typeof kod !== 'string' || !Object.hasOwn(KODER, kod)) return { ok: false, kod: 'okant' };
  const vanta = huvuden.get('retry-after') ?? '';
  return { ok: false, kod: kod as KontoFelKod, ...(/^[1-9]\d{0,5}$/.test(vanta) ? { vanta: Number(vanta) } : {}) };
}
