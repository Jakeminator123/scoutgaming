import {webMediaPath, WEB_MEDIA_ABSENCE_HEADER} from '../../../packages/studio-registry/web-media-aliases.mjs';
import {platformBackendHeaders} from '../../../packages/navigation/server/platform-routing.mjs';
import {revalidatePrivateMedia} from '../../../packages/studio-registry/server/private-media-revalidation.mjs';

const safeHeaders = {'Cache-Control':'private, no-store', 'CDN-Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff', 'Cross-Origin-Resource-Policy':'same-origin'};
const failure = status => new Response(null,{status,headers:safeHeaders});

// Exactly four existing public URLs, no arbitrary destination or filesystem read.
// null means the backend verified that the current scoped Neon catalog has no row.
export async function webMediaResponse(request, config, {fetchImpl = fetch} = {}) {
  const path = webMediaPath(new URL(request.url).pathname);
  if (!path) return failure(404);
  if (!['GET','HEAD'].includes(request.method) || request.body || request.headers.has('next-action'))
    return new Response(null,{status:405,headers:{...safeHeaders,Allow:'GET, HEAD'}});
  const headers = new Headers();
  for (const name of ['accept','range','if-range','if-none-match','origin','sec-fetch-site','user-agent']) {
    if (request.headers.has(name)) headers.set(name,request.headers.get(name));
  }
  headers.set('accept-encoding','identity');
  const conditionalRange = headers.has('if-none-match') && headers.has('range');
  const probeHeaders = new Headers(headers);
  if (conditionalRange) { probeHeaders.delete('range'); probeHeaders.delete('if-range'); }
  const signal = AbortSignal.any([request.signal,AbortSignal.timeout(65_000)]);
  let response;
  try {
    for (let attempt = 0; attempt < (conditionalRange ? 2 : 1); attempt++) {
      response = await fetchImpl(config.backendOrigin + path, {method:request.method,
        headers:platformBackendHeaders(attempt === 0 ? probeHeaders : headers,config), redirect:'manual', cache:'no-store', signal});
      if (response.status === 404 && response.headers.get(WEB_MEDIA_ABSENCE_HEADER) === 'unregistered') {
        await response.body?.cancel();
        return attempt === 0 ? null : failure(503);
      }
      if (![200,206,304,416].includes(response.status)) {
        await response.body?.cancel();
        return failure(response.status === 403 ? 403 : 503);
      }
      const sha256 = /^"sha256-([a-f0-9]{64})"$/.exec(response.headers.get('etag') ?? '')?.[1];
      const expectedType = path.endsWith('.png') ? 'image/png' : 'video/mp4';
      if (response.status !== 416 && (!sha256 || response.headers.get('content-type') !== expectedType)) {
        await response.body?.cancel();
        return failure(503);
      }
      // Do not expose backend cookies, ingress/absence markers or arbitrary headers.
      const output = new Headers(safeHeaders);
      for (const name of ['content-type','content-length','content-range','etag','accept-ranges']) {
        if (response.headers.has(name)) output.set(name,response.headers.get(name));
      }
      const verified = await revalidatePrivateMedia(new Response(response.body,{status:response.status,headers:output}),request,sha256);
      if (conditionalRange && attempt === 0 && verified.status === 200) {
        // Only a nonmatching validator retries the original Range/If-Range.
        // Once registered, disappearance during retry can never select Git bytes.
        await verified.body?.cancel();
        response = null;
        continue;
      }
      return verified;
    }
    return failure(503);
  } catch {
    await response?.body?.cancel().catch(() => {});
    return failure(503);
  }
}
