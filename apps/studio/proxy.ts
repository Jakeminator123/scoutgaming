import { NextResponse, type NextRequest } from 'next/server';
import { proxyDecision } from './lib/request-guard.mjs';

// Next 16 kallar konventionen proxy (tidigare middleware); den kör alltid i Node.js och tillåter inte
// config.runtime. Lokalt (utan VERCEL) släpps bara lokala anrop igenom, som i dag. På Vercel kräver
// varje sida och route under /studio en giltig Admin-session (lib/request-guard.mjs proxyDecision):
// 401 med en ärlig sida eller JSON, 503 när konfigurationen saknas. Inget svar cachas i Vercels CDN;
// proxyns egna svar cachas inte heller i webbläsaren. Routerna sätter själva private för media.
export async function proxy(request: NextRequest) {
  const decision = await proxyDecision(request);
  const response = decision ? new NextResponse(decision.body, { status: decision.status, headers: decision.headers }) : NextResponse.next();
  if (decision) response.headers.set('Cache-Control', 'no-store');
  response.headers.set('CDN-Cache-Control', 'no-store');
  response.headers.set('x-vercel-enable-rewrite-caching', '0');
  return response;
}

// '/' för själva /studio: med basePath matchar det allmänna mönstret bara /studio/<något>.
export const config = { matcher: ['/', '/((?!_next/static|_next/image|favicon.ico).*)'] };
