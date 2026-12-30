// 304 och cachehuvuden. Ett fel sparas aldrig i en cache.

/** En adress som bär avtrycket eller en fast version kan aldrig byta innehåll. Bara då får webbläsaren behålla filen i ett år. */
const OFORANDERLIG = 'private, max-age=31536000, immutable';

/**
 * Anropas efter att behörigheten är prövad och lamnaUt har svarat. Prövar ingen behörighet själv.
 * Utan oforanderlig frågar webbläsaren om filen varje gång, och får 304 när den har samma avtryck.
 */
export function aterprova(svar: Response, begaran: Request, sha256: string, val: { oforanderlig?: boolean } = {}): Response {
  const headers = new Headers(svar.headers);
  const etag = `"sha256-${sha256}"`;
  const provad =
    ['GET', 'HEAD'].includes(begaran.method) &&
    /^[a-f0-9]{64}$/.test(sha256) &&
    headers.get('etag') === etag &&
    [200, 206, 304].includes(svar.status);
  headers.set('Cache-Control', !provad ? 'private, no-store' : val.oforanderlig === true ? OFORANDERLIG : 'private, no-cache, must-revalidate');
  const utanKropp = (status: number): Response => {
    headers.delete('Content-Length');
    headers.delete('Content-Range');
    return new Response(null, { status, headers });
  };
  // En 304 utan rätt avtryck får aldrig väcka det som ligger i webbläsarens cache.
  if (svar.status === 304 && !provad) return utanKropp(503);
  const samma = begaran.headers
    .get('if-none-match')
    ?.split(',')
    .some((varde) => varde.trim() === '*' || varde.trim().replace(/^W\//, '') === etag);
  if (provad && samma && svar.status !== 304) {
    // Startas utan att väntas in: filen stängs, och ett fel då rör inte svaret.
    void svar.body?.cancel().catch(() => {});
    return utanKropp(304);
  }
  return new Response(svar.body, { status: svar.status, headers });
}
