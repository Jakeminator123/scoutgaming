// Workerns HTTP-yta på Render: hälsokontrollen och två styrvägar bakom STUDIO_WORKER_TOKEN.
//   GET  /healthz   200 {ok, state, version} medan slingan lever, 503 när den stannar. Inget annat.
//   GET  /status    (Bearer-token) slingans läge, pågående jobb (id och typ) och räknare.
//   POST /wake      (Bearer-token) väcker en väntande slinga, till exempel direkt efter en köning.
// Allt annat är 404. Svaren bär inga värden ur miljön, inga adresser och ingen payload.
import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';

const HEADERS = Object.freeze({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
const digest = value => createHash('sha256').update(String(value)).digest();

export function createWorkerHandler({ worker, token, version = null }) {
  if (typeof token !== 'string' || token.length < 32) throw new TypeError('studio_worker_token_invalid');
  const expected = digest(token);
  const authorized = request => {
    const header = request.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
    return timingSafeEqual(digest(header.slice('Bearer '.length)), expected);
  };
  const send = (response, status, body) => { response.writeHead(status, HEADERS); response.end(body === undefined ? '' : JSON.stringify(body)); };
  return (request, response) => {
    let path;
    try { path = new URL(request.url, 'http://worker.invalid').pathname; } catch { return send(response, 400, { error: 'bad_request' }); }
    const state = worker.status().state;
    if (path === '/healthz' && ['GET', 'HEAD'].includes(request.method)) {
      const ok = !['stopping', 'stopped'].includes(state);
      return send(response, ok ? 200 : 503, { ok, state, version });
    }
    if (path === '/status' || path === '/wake') {
      if (!authorized(request)) return send(response, 401, { error: 'unauthorized' });
      if (path === '/status' && request.method === 'GET') return send(response, 200, { ...worker.status(), version });
      if (path === '/wake' && request.method === 'POST') { worker.wake(); request.resume(); return send(response, 202, { ok: true }); }
      return send(response, 405, { error: 'method_not_allowed' });
    }
    return send(response, 404, { error: 'not_found' });
  };
}

export function startWorkerServer({ port, ...options }) {
  const server = createServer(createWorkerHandler(options));
  server.requestTimeout = 10_000; server.headersTimeout = 10_000; server.keepAliveTimeout = 5_000;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => { server.off('error', reject); resolve(server); });
  });
}
