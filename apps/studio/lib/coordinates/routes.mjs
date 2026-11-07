// Begäranshantering för app/api/media/**. Route-filen är ett tunt omslag, så att logiken prövas med
// vanliga Request-objekt och ett fejkat lager. Server only.
//   GET/HEAD /api/media/<sökväg>        ur lagret med Range (lokalt workspace/media, på webben Blob)
// Koordinatfilerna har ingen HTTP-väg längre: de läses av exportläget på servern (lib/coordinates/store.mjs)
// och skrivs av snabblägets steg (services/studio-worker) direkt i filsystemet.
import { runsOnVercel } from '../platform.mjs';
import { assertStudioRequest, guardErrorResponse } from '../request-guard.mjs';
import { serveMedia } from './media.mjs';

const HEADERS = Object.freeze({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });

const ETAG_SHA = /^"sha256-([0-9a-f]{12})[0-9a-f]{52}"$/;
/**
 * En loggrad per mediesvar, för Vercels funktionsloggar: metod, status (och 304/206/200/4xx/5xx),
 * millisekunder tills svaret var klart att skicka (en ström kan pågå längre), sha256-prefixet ur
 * ETag och om begäran hade Range. Inga huvuden, kakor, frågesträngar eller sökvägar.
 */
export function mediaLogLine(request, response, ms, { head = false } = {}) {
  const status = response.status;
  const kind = [200, 206, 304].includes(status) ? String(status) : `${Math.floor(status / 100)}xx`;
  const sha = ETAG_SHA.exec(response.headers.get('etag') ?? '')?.[1] ?? null;
  return JSON.stringify({ event: 'skapa_media', method: head ? 'HEAD' : 'GET', status, kind, ms: Math.max(0, Math.round(ms)), sha, range: request.headers.has('range') });
}

async function mediaResponse(request, segments, { head, ...options }) {
  try {
    await assertStudioRequest(request, { env: options.env, session: options.session });
    const relative = (Array.isArray(segments) ? segments : []).join('/');
    return await serveMedia(request, relative, { ...options, head });
  } catch (error) {
    const guarded = guardErrorResponse(error);
    if (guarded) return guarded;
    return new Response('Mediefilen kunde inte läsas', { status: 503, headers: HEADERS });
  }
}

/** GET/HEAD /api/media/<sökväg>. På Vercel skrivs en loggrad per svar (mediaLogLine); `log` byts i prov. */
export async function handleMedia(request, segments, { head = false, log, now = () => performance.now(), ...options } = {}) {
  const started = now();
  const response = await mediaResponse(request, segments, { ...options, head });
  const write = log ?? (runsOnVercel(options.env ?? process.env) ? line => console.log(line) : null);
  if (write) { try { write(mediaLogLine(request, response, now() - started, { head })); } catch {} }
  return response;
}
