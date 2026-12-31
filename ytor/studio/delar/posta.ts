// En fråga till studions egen server, utan React. Allt som sidorna skickar går härigenom.
//
// Här kastas inget, och svaret bär bara serverns kod. Det som skickades kan bära ett namn, och står aldrig i ett fel.
import { studioadress } from '../steg.ts';

/**
 * kod är serverns egen, `okant` när svaret inte gick att läsa och null när inget svar kom fram. tappat: det är oklart om servern
 * gjorde det som begärdes, så samma fråga får ställas igen.
 */
export type Postsvar<T> = { ok: true; data: T } | { ok: false; kod: string | null; tappat: boolean };

/** Bara ett svar som las godtar är ett ja. tid är i millisekunder. Efter ett avbrott är svaret tappat. */
export async function posta<T>(
  vag: `/${string}`,
  kropp: unknown,
  las: (data: unknown) => T | null,
  { tid, avbrott, hamta = fetch }: { tid: number; avbrott?: AbortSignal; hamta?: typeof fetch },
): Promise<Postsvar<T>> {
  // Egen klocka: AbortSignal.any och AbortSignal.timeout saknas i äldre webbläsare.
  const styr = new AbortController();
  const stoppa = () => styr.abort();
  const klocka = setTimeout(stoppa, tid);
  avbrott?.addEventListener('abort', stoppa, { once: true });
  try {
    const svar = await hamta(studioadress(vag), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(kropp),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: styr.signal,
    });
    const ra: unknown = await svar.json().catch(() => null);
    if (!svar.ok) return { ok: false, kod: arObjekt(ra) && typeof ra.kod === 'string' ? ra.kod : 'okant', tappat: svar.status >= 500 };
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
