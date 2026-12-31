// Vad som händer bakom knappen Logga ut, utan React. Rutten är webbens, på samma adress, och kakan är Scouts.

export type Utloggningslage = 'redo' | 'arbetar' | 'fel';

const TIDSGRANS = 20_000;

/**
 * Sidan byts bara efter ett säkert ja: annars tror någon att kontot är stängt när det inte är det.
 * Ett klick medan ett anrop pågår gör ingenting, och ett avbrott görs aldrig om av sig självt.
 */
export function skapaUtloggning({ visa, gaTill, hamta = fetch }: {
  visa: (lage: Utloggningslage) => void;
  gaTill: (adress: string) => void;
  hamta?: typeof fetch;
}): () => Promise<void> {
  let pagar = false;
  return async () => {
    if (pagar) return;
    pagar = true;
    visa('arbetar');
    // Efter ett ja ligger arbetar kvar tills den nya sidan är framme.
    if (await loggadesUt(hamta)) gaTill('/');
    else visa('fel');
    pagar = false;
  };
}

/** Bara status 200 och exakt { ok: true } är ett ja. */
async function loggadesUt(hamta: typeof fetch): Promise<boolean> {
  const grans = tidsgrans(TIDSGRANS);
  try {
    const svar = await hamta('/api/konto/logga-ut', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ yta: 'scout' }),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: grans.signal,
    });
    if (svar.status !== 200 || svar.redirected) return false;
    const ra: unknown = await svar.json();
    return typeof ra === 'object' && ra !== null && 'ok' in ra && ra.ok === true && Object.keys(ra).length === 1;
  } catch {
    return false;
  } finally {
    grans.slapp();
  }
}

/**
 * Tidsgränsen, skriven här: AbortSignal.timeout saknas i äldre webbläsare, och där skickades inget anrop alls.
 * Samma reservväg som webbens skicka.ts. Gränsen gäller tills svaret är läst.
 */
function tidsgrans(ms: number): { signal: AbortSignal; slapp(): void } {
  const styr = new AbortController();
  const timer = setTimeout(() => styr.abort(new DOMException('Tiden tog slut.', 'TimeoutError')), ms);
  return { signal: styr.signal, slapp: () => clearTimeout(timer) };
}
