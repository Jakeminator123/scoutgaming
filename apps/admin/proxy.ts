import { NextRequest, NextResponse } from 'next/server';
import { platformConfiguration, platformRoute, platformBackendHeaders, forwardRouletteConditional } from '../../packages/navigation/server/platform-routing.mjs';
import { studioDocumentNavigationHeaders, studioDocumentNavigationMetadata } from './lib/studio-native-request.mjs';
import { legacyStudioDocumentHref } from './lib/legacy-studio-document.mjs';
import { forwardLobbyConditional } from './lib/lobby-conditional-request.mjs';
import { prepareAdminPageRequest, secureAdminPageResponse } from './lib/admin-page-security.mjs';

// Admin is mounted under the fixed basePath /admin-app on the one public origin;
// no variable selects either (docs/operations/ENVIRONMENT-VARIABLES.md, fixed values).
// vercel.json sets the public documents and Admin's old API address /studio/api/… to this basePath
// before Next sees them; the API's public address is the mount itself (/admin-app/api/…).
function legacyDocumentRedirect(request: NextRequest, publicOrigin: string) {
  const target = legacyStudioDocumentHref(request, {basePath: '/admin-app'});
  if (!target) return null;
  const response = NextResponse.redirect(new URL(target, publicOrigin), 307);
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

// Services route Studio documents directly to this app. Retain the same exact
// transport boundary that the separate frontend previously enforced.
// Next 16 kallar konventionen proxy (tidigare middleware); den kör alltid i
// Node.js och tillåter inte config.runtime.
export function proxy(request: NextRequest) {
  const metadata = studioDocumentNavigationMetadata(request);
  if (metadata.controlDocument && metadata.crossSite) console.info('studio_document_transport', {
    stage: 'middleware', ...metadata,
  });
  const config = platformConfiguration();
  if (!config?.unifiedUi) return new NextResponse(null, { status: 503 });
  // These retired top-level documents precede the generic frontend rejection.
  if (/^\/(?:admin-app\/)?(?:events|tree|compositions|rehearsal|preview|zones|activity|openclaw|operator-chat|clips)$/.test(new URL(request.url).pathname)) {
    const legacyRedirect = legacyDocumentRedirect(request, config.publicOrigin);
    if (legacyRedirect) return legacyRedirect;
  }
  const route = platformRoute(new URL(request.url), config, request);
  if (route.kind === 'reject') return new NextResponse(null, { status: 400 });
  if (route.kind === 'frontend' || route.kind === 'socket') return new NextResponse(null, { status: 404 });
  if (route.kind === 'redirect') return NextResponse.redirect(route.destination, route.status ?? 307);
  const legacyRedirect = legacyDocumentRedirect(request, config.publicOrigin);
  if (legacyRedirect) return legacyRedirect;

  const headers = route.kind === 'backend' ? platformBackendHeaders(request.headers, config)
    : route.kind === 'studio' ? studioDocumentNavigationHeaders(request) : new Headers(request.headers);
  if (route.kind === 'backend') forwardRouletteConditional(request, headers);
  if (route.kind === 'studio') {
    for (const name of [...headers.keys()]) if (name.startsWith('x-croupier-') || name === 'forwarded') headers.delete(name);
    forwardLobbyConditional(request, headers);
    headers.set('x-forwarded-host', new URL(config.publicOrigin).host);
    headers.set('x-forwarded-proto', 'https');
  }
  const adminNonce = route.kind === 'studio' ? prepareAdminPageRequest(headers, new URL(request.url)) : null;
  const destination = new URL(route.destination);
  const response = route.kind === 'backend' ? NextResponse.rewrite(destination, { request: { headers } })
    : destination.pathname === new URL(request.url).pathname ? NextResponse.next({ request: { headers } })
    : NextResponse.rewrite(new URL(destination.pathname + destination.search, request.url), { request: { headers } });
  response.headers.set('x-vercel-enable-rewrite-caching', '0');
  response.headers.set('CDN-Cache-Control', 'no-store');
  if (adminNonce) secureAdminPageResponse(response.headers, adminNonce);
  return response;
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
