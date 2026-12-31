// Ett försök per klick mot en egen rutt. Bara ett svar med rätt status och rätt form är lyckat. Serverns text når aldrig sidan.
import type { BolagsFelKod } from '@scout/grund-bolag';
import type { KontoFelKod } from '@scout/grund-konton';
import type { SpelarkontoKod } from '@scout/grund-planbok/konto';
import type { FelKod as PubliceringsFelKod } from '@scout/grund-publicering';

/**
 * De tre sista är webbens egna. inbjuden, ur inbjudan.ts: personen har en öppen inbjudan. bolaget_oppet och har_spelare, ur
 * app/chef/bolag/hinder.ts: bolaget går inte att ta bort.
 */
type Kandkod = KontoFelKod | BolagsFelKod | PubliceringsFelKod | SpelarkontoKod | 'inbjuden' | 'bolaget_oppet' | 'har_spelare';
export type Felkod = Kandkod | 'okant';
export type Utfall<T> = { ok: true; data: T } | { ok: false; kod: Felkod; vanta?: number };

/** En ny kod i grund/ utan rad här är ett typfel. Meningarna står i texter/fel/. */
const KODER: Readonly<Record<Kandkod, true>> = {
  felformad: true, ej_inloggad: true, nekad: true, saknas: true, fel_metod: true, inaktuell: true, upptaget: true,
  sista_admin: true, stangt: true, for_stor: true, fel_typ: true, ogiltigt: true, for_manga: true, lagring: true,
  finns: true, adress_upptagen: true, borttaget: true, nyckel_anvand: true, scout_paus: true, radering_paus: true, opublicerat: true,
  fel_namn: true, scen_ej_tilldelad: true, scen_ej_godkand: true, for_manga_namn: true, pagaende_spel: true,
  inbjuden: true, bolaget_oppet: true, har_spelare: true,
};
const TIDSGRANS = 20_000;

/** las prövar svarets form och ger null för allt annat. Ett avbrott gör aldrig ett nytt försök: det första kan ha gått fram. */
export async function skicka<T>(
  vag: `/api/${string}`,
  kropp: object,
  las: (ra: unknown) => T | null,
  { metod = 'POST', hamta = fetch }: { metod?: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; hamta?: typeof fetch } = {},
): Promise<Utfall<T>> {
  const grans = tidsgrans(TIDSGRANS);
  try {
    const svar = await hamta(vag, {
      method: metod,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(kropp),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: grans.signal,
    });
    if (svar.redirected) return { ok: false, kod: 'okant' };
    const ra: unknown = svar.status === 204 ? null : await svar.json();
    if (!svar.ok) return nej(ra, svar.headers);
    const data = las(ra);
    return data === null ? { ok: false, kod: 'okant' } : { ok: true, data };
  } catch {
    return { ok: false, kod: 'okant' };
  } finally {
    grans.slapp();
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

/**
 * Tidsgränsen, skriven här: AbortSignal.timeout saknas i äldre webbläsare, och där skickades inget anrop alls.
 * Den som är klar i tid anropar slapp. Samma reservväg som spelets klient har i avbryt.ts.
 */
function tidsgrans(ms: number): { signal: AbortSignal; slapp(): void } {
  const styr = new AbortController();
  const timer = setTimeout(() => styr.abort(new DOMException('Tiden tog slut.', 'TimeoutError')), ms);
  return { signal: styr.signal, slapp: () => clearTimeout(timer) };
}

function nej(ra: unknown, huvuden: Headers): Utfall<never> {
  const kod = typeof ra === 'object' && ra !== null && 'kod' in ra ? ra.kod : undefined;
  if (typeof kod !== 'string' || !Object.hasOwn(KODER, kod)) return { ok: false, kod: 'okant' };
  const vanta = huvuden.get('retry-after') ?? '';
  return { ok: false, kod: kod as Kandkod, ...(/^[1-9]\d{0,5}$/.test(vanta) ? { vanta: Number(vanta) } : {}) };
}
