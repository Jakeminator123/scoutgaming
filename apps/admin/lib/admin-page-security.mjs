// Säkerhetsrubrikerna för Admins Next-sidor (/admin och allt under, utom inloggningen, lobbyn och ruttens filer). Samma regler som gamla Admins dokument
// i lib/design-preview.mjs, med en nonce per svar eftersom Next skriver egna inline-skript. proxy.ts sätter
// CSP:n på begäran (Next läser sin nonce därifrån) och på svaret. docs/plans/ADMIN-NY.md.
const ADMIN_PAGE = /^\/(?:admin-app\/)?admin(?:\/(?!(?:_data|_assets|lobby|login|set-password)(?:\/|$))|$)/;

export const isAdminPage = pathname => typeof pathname === 'string' && ADMIN_PAGE.test(pathname);

export const adminPageCsp = nonce => `default-src 'none'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; `
  + "img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; connect-src 'self' https://vercel.com/api/blob https://vercel.com/api/blob/; "
  + "frame-src 'self'; frame-ancestors 'self'; form-action 'none'; base-uri 'none'";

export const adminPageHeaders = Object.freeze({
  'Cache-Control': 'private, no-store', 'Vary': 'Cookie', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow',
  'Cross-Origin-Resource-Policy': 'same-origin',
});

/** Sidans adress för servern: alltid utan /admin-app, och aldrig ett värde klienten skickat. */
export const adminPagePath = url => url.pathname.replace(/^\/admin-app(?=\/)/, '') + url.search;

/** Rensar klientens värden och sätter nonce och adress på begäran. Ger en nonce bara för Admins sidor. */
export function prepareAdminPageRequest(headers, url, createNonce = () => crypto.randomUUID().replaceAll('-', '')) {
  headers.delete('x-nonce'); headers.delete('x-admin-page');
  if (!isAdminPage(url.pathname)) return null;
  const nonce = createNonce();
  headers.set('x-nonce', nonce);
  headers.set('x-admin-page', adminPagePath(url));
  headers.set('Content-Security-Policy', adminPageCsp(nonce));
  return nonce;
}

export function secureAdminPageResponse(headers, nonce) {
  for (const [name, value] of Object.entries(adminPageHeaders)) headers.set(name, value);
  headers.set('Content-Security-Policy', adminPageCsp(nonce));
}
