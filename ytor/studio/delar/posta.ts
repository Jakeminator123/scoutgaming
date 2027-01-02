// En fråga till studions egen server, utan React. Allt som sidorna skickar eller hämtar går härigenom.
//
// Här kastas inget, och svaret bär bara serverns kod. Det som skickades kan bära ett namn, och står aldrig i ett fel.
import { studioadress } from '../steg.ts';

/**
 * kod är serverns egen, `okant` när svaret inte gick att läsa och null när inget svar kom fram. tappat: det är oklart om servern
 * gjorde det som begärdes, så samma fråga får ställas igen.
 */
export type Postsvar<T> = { ok: true; data: T } | { ok: false; kod: string | null; tappat: boolean };

type Val = {
  tid: number;
  avbrott?: AbortSignal;
  hamta?: typeof fetch;
  /** Får kroppen när servern svarar nej, för den fråga vars nej bär mer än en kod. */
  nej?: (status: number, kropp: unknown) => void;
  /** Sant: begäran går fram också när sidan stängs eller laddas om. Bara för en liten kropp, för webbläsaren har ett tak. */
  overlever?: boolean;
};

/** Bara ett svar som las godtar är ett ja. tid är i millisekunder. Efter ett avbrott är svaret tappat. Utan metod är det POST. */
export const posta = <T>(vag: `/${string}`, kropp: unknown, las: (data: unknown) => T | null, val: Val & { metod?: 'POST' | 'PUT' }): Promise<Postsvar<T>> =>
  fraga(vag, { method: val.metod ?? 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(kropp), ...(val.overlever && { keepalive: true }) }, las, val);

/** Som posta, men läser bara. */
export const hamta = <T>(vag: `/${string}`, las: (data: unknown) => T | null, val: Val): Promise<Postsvar<T>> =>
  fraga(vag, { method: 'GET' }, las, val);

async function fraga<T>(
  vag: `/${string}`,
  begaran: RequestInit,
  las: (data: unknown) => T | null,
  { tid, avbrott, hamta: skicka = fetch, nej }: Val,
): Promise<Postsvar<T>> {
  // Egen klocka: AbortSignal.any och AbortSignal.timeout saknas i äldre webbläsare.
  const styr = new AbortController();
  const stoppa = () => styr.abort();
  const klocka = setTimeout(stoppa, tid);
  avbrott?.addEventListener('abort', stoppa, { once: true });
  try {
    const svar = await skicka(studioadress(vag), {
      ...begaran,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: styr.signal,
    });
    const ra: unknown = await svar.json().catch(() => null);
    if (!svar.ok) {
      nej?.(svar.status, ra);
      return { ok: false, kod: arObjekt(ra) && typeof ra.kod === 'string' ? ra.kod : 'okant', tappat: svar.status >= 500 };
    }
    const data = las(ra);
    return data === null ? { ok: false, kod: 'okant', tappat: true } : { ok: true, data };
  } catch {
    return { ok: false, kod: null, tappat: true };
  } finally {
    clearTimeout(klocka);
    avbrott?.removeEventListener('abort', stoppa);
  }
}

/** Till las, som prövar svarets form. */
export const arObjekt = (ra: unknown): ra is Record<string, unknown> => typeof ra === 'object' && ra !== null;
