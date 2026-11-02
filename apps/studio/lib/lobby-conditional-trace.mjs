// Temporary preview probe for the Vercel conditional/Range investigation.
// Never copy header values, cookies or credentials into diagnostics. Remove
// this probe once the deployed transport hop is identified and corrected.
/** @param {Headers} headers */
export function lobbyConditionalFields(headers) {
  return `inm=${Number(headers.has('if-none-match'))};range=${Number(headers.has('range'))};ifrange=${Number(headers.has('if-range'))}`;
}

/** @param {Request} request @param {string | undefined} publicOrigin */
export function lobbyConditionalTrace(request, publicOrigin = process.env.CROUPIER_PUBLIC_ORIGIN) {
  if (publicOrigin !== 'https://preview.scoutgaming.tech' || !['GET', 'HEAD'].includes(request.method)) return null;
  const url = new URL(request.url);
  if (!['/lobby/_assets/lobby/videos/hero-end.mp4', '/studio/lobby/_assets/lobby/videos/hero-end.mp4'].includes(url.pathname)
    || url.searchParams.getAll('__lobby_conditional_probe').join(',') !== '1') return null;
  return lobbyConditionalFields(request.headers);
}
