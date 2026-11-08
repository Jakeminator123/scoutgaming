// Skyddet för /studio: sidorna (Ny dealer, exportläget) och medievägen. Två lägen, valda av VERCEL (lib/platform.mjs):
//
// Lokalt (utan VERCEL): servern lyssnar bara på 127.0.0.1, och varje anrop ska ha lokal värd, lokal
// klientadress och lokalt ursprung (isLocalRequest).
//
// På Vercel: proxy.ts kräver en giltig Admin-session för varje sida och route (401 med ärlig sida
// eller JSON, 503 utan konfiguration). Routerna kräver dessutom att anropet kommer från sidans eget
// ursprung: Origin är CROUPIER_PUBLIC_ORIGIN, sec-fetch-site är same-origin, ingen next-action, och
// skrivningar är JSON. Skrivande och betalda anrop verifierar sessionen igen mot Neon. Server only.
import { ADMIN_LOGIN_URL, SkapaAccessError, adminLoginUrl, adminSession } from './auth/admin-session.mjs';
import { STUDIO_BASE_PATH } from './base-path.mjs';
import { isLocalRequest } from './coordinates/local-request.mjs';
import { runsOnVercel } from './platform.mjs';
import { StudioRunwayError } from './runway/errors.mjs';

const HEADERS = Object.freeze({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });

/** Fel från skyddet: status, kod och svensk text; 401 bär länken till inloggningen. */
export class StudioRequestError extends StudioRunwayError {
  constructor(message, status, code, extra = {}) { super(message, status, code); this.name = 'StudioRequestError'; this.extra = extra; }
  toResponse() { return Response.json({ error: this.message, code: this.code, ...this.extra }, { status: this.statusCode, headers: HEADERS }); }
}
const refused = (message = 'Begäran måste komma från studion.') => new StudioRequestError(message, 403, 'request_rejected');
export function fromAccessError(cause) {
  if (cause instanceof SkapaAccessError) {
    return new StudioRequestError(cause.message, cause.statusCode, cause.code, cause.statusCode === 401 ? { login: ADMIN_LOGIN_URL } : {});
  }
  return new StudioRequestError('Sidan är inte konfigurerad här.', 503, 'skapa_unavailable');
}

/** Svaret för ett fel från skyddet, eller null för andra fel (routen hanterar dem). */
export function guardErrorResponse(error) {
  return error instanceof StudioRequestError ? error.toResponse() : null;
}

const contentType = request => request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? null;

// --- På Vercel ----------------------------------------------------------------------------------
/** Ursprung, hämtningsläge och Server Actions för ett anrop till en route på webben. */
export function assertSameOrigin(request, publicOrigin, { write = false } = {}) {
  const origin = request.headers.get('origin'), site = request.headers.get('sec-fetch-site');
  if (request.headers.has('next-action')) throw refused();
  if (write) {
    if (origin !== publicOrigin || site !== 'same-origin') throw refused();
    if (contentType(request) !== 'application/json') throw new StudioRequestError('JSON krävs.', 415, 'json_required');
    return;
  }
  // Läsningar: <img>, <video> och fetch från sidan skickar same-origin; en inskriven adress skickar none.
  if (origin !== null && origin !== publicOrigin) throw refused();
  if (site !== null && site !== 'same-origin' && site !== 'none') throw refused();
}

/**
 * Skyddet i varje route. Lokalt räcker ett lokalt anrop (isLocalRequest).
 * Returnerar {mode, session}; sessionen finns bara för skrivande och betalda anrop på webben.
 */
export async function assertStudioRequest(request, { write = false, paid = false, env = process.env, session = adminSession() } = {}) {
  if (!runsOnVercel(env)) {
    if (!isLocalRequest(request)) throw new StudioRequestError('Bara lokalt (127.0.0.1).', 403, 'local_only');
    return { mode: 'local', session: null };
  }
  const config = session.configuration();
  if (!config) throw fromAccessError(new SkapaAccessError('', 503, 'skapa_unavailable'));
  assertSameOrigin(request, config.publicOrigin, { write });
  if (!write && !paid) return { mode: 'web', session: null };
  try { return { mode: 'web', session: await session.authorize(request) }; }
  catch (cause) { throw fromAccessError(cause); }
}

// --- proxy.ts -----------------------------------------------------------------------------------
// Proxyns egna sidor (inloggning, behörighet, inte tillgänglig): en centrerad grind i Studios stil, utan skript och
// utan externa filer. Färgerna är produktens standardtema (packages/ui/tokens.css: bläck, lime, ljus text).
const PAGE_STYLE = 'body{margin:0;min-height:100vh;background:#0A0B0D;color:#F2F1ED;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}'
  + 'header{padding:18px clamp(20px,5vw,40px);font:800 24px/1 "Big Shoulders","Arial Narrow",Impact,sans-serif;letter-spacing:.04em;text-transform:uppercase}'
  + 'main{max-width:30rem;margin:clamp(24px,12vh,120px) auto 0;padding:0 clamp(20px,5vw,40px)}'
  + 'h1{margin:0 0 .75rem;font:800 clamp(36px,7vw,52px)/1 "Big Shoulders","Arial Narrow",Impact,sans-serif;text-transform:uppercase}'
  + 'p{margin:0 0 1.5rem;color:#A3A59F;font-size:17px}'
  + '.btn{display:inline-flex;align-items:center;min-height:52px;padding:0 26px;border-radius:12px;background:#D6FF3A;color:#0A0B0D;font-weight:700;font-size:17px;text-decoration:none}'
  + '.btn:hover{background:#E6FF85}.btn:focus-visible{outline:3px solid #D6FF3A;outline-offset:3px}'
  + '@media (prefers-reduced-motion:reduce){*{transition:none!important}}';
function page(status, title, text, link) {
  const body = `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<meta name="robots" content="noindex"><title>${title} · Studio</title><style>${PAGE_STYLE}</style></head>`
    + `<body><header>Studio</header><main><h1>${title}</h1><p>${text}</p>${link ? `<a class="btn" href="${link.href}">${link.label}</a>` : ''}</main></body></html>`;
  return new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...HEADERS } });
}
const API_PATH = new RegExp(`^(?:${STUDIO_BASE_PATH})?/api(?:/|$)`);
const isApi = (request, pathname) => request.method !== 'GET' && request.method !== 'HEAD' || API_PATH.test(pathname);

/**
 * Proxyns beslut: null släpper igenom, annars svaret. Lokalt som i dag (bara lokala anrop, 403 annars).
 * På Vercel krävs en giltig Admin-session för varje sida och route.
 */
export async function proxyDecision(request, { env = process.env, session = adminSession() } = {}) {
  const pathname = new URL(request.url).pathname, api = isApi(request, pathname);
  if (!runsOnVercel(env)) {
    if (isLocalRequest(request)) return null;
    return api ? Response.json({ error: 'Bara lokalt (127.0.0.1).', code: 'local_only' }, { status: 403, headers: HEADERS })
      : page(403, 'Bara lokalt', 'Den lokala sidan svarar bara på 127.0.0.1.');
  }
  try { await session.authorize(request); return null; }
  catch (cause) {
    const failure = fromAccessError(cause);
    if (api) return failure.toResponse();
    if (failure.statusCode === 401) {
      return page(401, 'Logga in', 'Här gör du nya dealers. Logga in med ditt Admin-konto, så kommer du tillbaka hit.',
        { href: adminLoginUrl(pathname), label: 'Logga in' });
    }
    if (failure.statusCode === 403) return page(403, 'Ingen behörighet', 'Sidan kräver rollen admin. Kontot du är inloggad med har den inte.', { href: '/admin', label: 'Till Admin' });
    return page(503, 'Inte tillgänglig', 'Sidan är inte konfigurerad i den här miljön. Inget har sparats eller ändrats.');
  }
}
