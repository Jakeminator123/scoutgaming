import { createServer, request as httpRequest } from 'node:http';
import { randomUUID } from 'node:crypto';
import {sharedRoomSocketPath} from '../../packages/server-transport/paths.mjs';
import { posix } from 'node:path';
import { WEB_PORT } from './config.mjs';
import { checkLabSession } from './lab-session-check.mjs';
import { vercelIngressRequest, movingCallbackPath } from './vercel-ingress.mjs';
import {MOVING_BANK_DIAGNOSTIC_HEADER,readMovingBankDiagnostic} from '../../packages/presentation/contracts/moving-bank-diagnostics.mjs';

const HOP_HEADERS = new Set(['connection', 'keep-alive', 'proxy-authenticate',
  'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', MOVING_BANK_DIAGNOSTIC_HEADER]);

function routePath(target, config) {
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//') || target.includes('#')) return null;
  try {
    const url = new URL(target, config.gameOrigin);
    if (url.origin !== config.gameOrigin) return null;
    // Web decodes and normalizes static paths. Classify the same aliases before
    // deciding whether a request may reach Studio or the internal identity check.
    const decoded = decodeURIComponent(url.pathname).replaceAll('\\', '/');
    return posix.normalize(decoded).split('/').map(part => part.replace(/[ .]+$/g, '').toLowerCase()).join('/');
  } catch { return null; }
}

const LAB_CHECK = '/api/auth/lab/check';

// After signed ingress every admitted request carries the one public Host.
// Studio runs on Vercel, and the identity check is gateway-internal only.
// Every address that only Vercel serves is misdirected here (421): Studio and Admin's old API address (/studio)
// and Admin's mount, which is also its public API address (/admin-app), so neither reaches the engine on the
// Render host.
const VERCEL_ONLY = ['/studio', '/admin-app'];
export function upstreamForRequest({ headers, url }, config) {
  const path = routePath(url, config);
  if (headers?.host !== new URL(config.gameOrigin).host || !path
    || VERCEL_ONLY.some(prefix => path === prefix || path.startsWith(`${prefix}/`)) || path === LAB_CHECK) return null;
  return WEB_PORT;
}

function headersWithoutHops(headers) {
  return Object.fromEntries(Object.entries(headers).filter(([key]) => !HOP_HEADERS.has(key.toLowerCase())));
}

export function proxyHeaders(headers, host) {
  const kept = Object.fromEntries(Object.entries(headers).filter(([key]) => {
    const name = key.toLowerCase();
    return !HOP_HEADERS.has(name) && name !== 'forwarded' && !name.startsWith('x-forwarded-')
      && name !== 'x-croupier-lab-authorized';
  }).map(([key, value]) => [key.toLowerCase(), value]));
  // Studio runs on Vercel; neither browser input nor this gateway can supply
  // a legacy local-Studio authorization header.
  return { ...kept, host, 'x-forwarded-host': host, 'x-forwarded-port': '443', 'x-forwarded-proto': 'https' };
}

// One platform port behind signed Vercel ingress for one exact public origin.
// The public Host and Origin reach the child; rewriting them to loopback would
// defeat application checks.
export function createCloudGateway(config, { sessionCheck = checkLabSession,
  webPort = WEB_PORT, vercelIngress = config.vercelIngress, renderGitCommit, coreSha,
  renderInstanceId, onGatewayDiagnostic,
  onMovingBankRejection = value => console.warn(JSON.stringify({event:'moving_bank_rejected',...value})) } = {}) {
  if (!vercelIngress || vercelIngress.publicOrigin !== config.gameOrigin) {
    throw new Error('The cloud gateway requires signed Vercel ingress for the public origin.');
  }
  const publicHost = new URL(config.gameOrigin).host;
  // Snapshot only Render's parent-process deployment metadata, never request data.
  const commitSha = typeof renderGitCommit === 'string' && renderGitCommit.length === 40 && /^[a-fA-F0-9]{40}$/.test(renderGitCommit)
    ? renderGitCommit.toLowerCase() : null;
  // coreSha: the game core's file set hashed once at start (tools/core-boundary.mjs);
  // null when it could not be computed, never a value from a request.
  const core = typeof coreSha === 'string' && /^[a-f0-9]{64}$/.test(coreSha) ? coreSha : null;
  const versionBody = JSON.stringify(commitSha
    ? { schemaVersion: 1, provider: 'render', commitSha, coreSha: core }
    : { error: 'render_version_unavailable' });
  const instanceId = typeof renderInstanceId === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9-]{0,127}$/.test(renderInstanceId)
    ? renderInstanceId : null;
  const runtimeId = randomUUID();
  let listenerId = 0, requestNumber = 0, binding = null;
  const diagnostic = (event, details) => {
    if (typeof onGatewayDiagnostic !== 'function') return;
    try { onGatewayDiagnostic({ event, at:new Date().toISOString(), instanceId, runtimeId, commitSha, ...details }); }
    catch { /* Observability must not affect admission, responses or shutdown. */ }
  };
  const observeProbe = (incoming, outgoing) => {
    if (typeof onGatewayDiagnostic !== 'function' || !['GET', 'HEAD'].includes(incoming.method)
      || !['/__cloud/health', '/__cloud/version'].includes(incoming.url) || incoming.headers.upgrade) return;
    // Render copies this ID to its request log and response header. Accept only
    // its observed hex ID / UUID shapes; never log other headers or query strings.
    // https://render.com/docs/logging#tracing-with-requestid-and-rndr-id
    const rawId = incoming.headers['rndr-id'];
    const requestId = typeof rawId === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){2}(?:-[a-f0-9]{4}-[a-f0-9]{12})?$/i.test(rawId)
      ? rawId : null;
    const probe = { listenerId, requestNumber:++requestNumber, requestId, method:incoming.method, path:incoming.url };
    const started = performance.now();
    let completed = false;
    diagnostic('cloud_gateway_request', { ...probe, phase:'received' });
    const finish = phase => {
      if (completed) return;
      completed = true;
      diagnostic('cloud_gateway_request', { ...probe, phase,
        status:outgoing.headersSent ? outgoing.statusCode : null,
        durationMs:Number((performance.now() - started).toFixed(3)) });
    };
    // Node's finish means handed to the OS, not confirmed delivery to Render.
    outgoing.once('finish', () => finish('finished'));
    outgoing.once('close', () => finish('closed'));
  };
  const server = createServer(async (incoming, outgoing) => {
    observeProbe(incoming, outgoing);
    const ingress = vercelIngressRequest(incoming, vercelIngress);
    if (!ingress.accepted) { outgoing.writeHead(421, { 'Cache-Control': 'no-store' }); outgoing.end(); return; }
    if (ingress.health) { outgoing.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); outgoing.end('ok'); return; }
    if (ingress.version) {
      outgoing.writeHead(commitSha ? 200 : 503, { 'Content-Type': 'application/json',
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      outgoing.end(incoming.method === 'HEAD' ? undefined : versionBody); return;
    }
    const versionPath = routePath(incoming.url, config);
    if (versionPath === '/__cloud/version' || versionPath?.startsWith('/__cloud/version/')) {
      outgoing.writeHead(421, { 'Cache-Control': 'no-store' }); outgoing.end(); return;
    }
    if (ingress.redirect) { outgoing.writeHead(307, {Location:ingress.redirect,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}); outgoing.end(); return; }
    if (ingress.transported) incoming.headers = ingress.headers;
    if (ingress.session) {
      let session;
      try { session = await sessionCheck(incoming.headers.cookie, publicHost, { port: webPort }); }
      catch { session = { authorized: false, available: false }; }
      outgoing.writeHead(!session.available ? 503 : session.authorized ? 200 : 401, {
        'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
      });
      outgoing.end(JSON.stringify({ authorized: session.available && session.authorized }));
      return;
    }
    const routePort = upstreamForRequest(incoming, config);
    if (!routePort) {
      outgoing.writeHead(421, { 'Cache-Control': 'no-store' });
      outgoing.end();
      return;
    }
    const headers = proxyHeaders(incoming.headers, incoming.headers.host);
    const upstream = httpRequest({ hostname: '127.0.0.1', port: webPort,
      method: incoming.method, path: incoming.url, headers }, response => {
      // Only trusted application metadata on a direct bank capability request
      // reaches the parent log. Strip the internal header on every response.
      if(ingress.movingCapability&&/^\/api\/moving-speech\/bank\/[a-f0-9]{64}\/(archive|receipt)$/.test(incoming.url)
        &&[403,503].includes(response.statusCode)){
        const diagnostic=readMovingBankDiagnostic(response.headers[MOVING_BANK_DIAGNOSTIC_HEADER]);
        if(diagnostic)try{onMovingBankRejection({...diagnostic,httpStatus:response.statusCode});}catch{}
      }
      outgoing.writeHead(response.statusCode ?? 502, headersWithoutHops(response.headers));
      response.pipe(outgoing);
    });
    upstream.on('error', () => {
      if (!outgoing.headersSent) outgoing.writeHead(502, { 'Cache-Control': 'no-store' });
      outgoing.end();
    });
    incoming.on('aborted', () => upstream.destroy());
    outgoing.on('close', () => upstream.destroy());
    incoming.pipe(upstream);
  });
  const roomTransports = new Set();
  let closing = false;
  // Startup checks close the loopback listener before reopening this server
  // publicly. Only a successful listen may reopen admission after that close.
  server.on('listening', () => {
    closing = false;
    listenerId++;
    const address = server.address();
    binding = address && typeof address === 'object'
      ? { address:['127.0.0.1', '0.0.0.0', '::1', '::'].includes(address.address) ? address.address : 'other', port:address.port }
      : null;
    diagnostic('cloud_gateway_lifecycle', { phase:'listening', listenerId, binding });
  });
  server.on('close', () => diagnostic('cloud_gateway_lifecycle', { phase:'closed', listenerId }));
  const close = server.close;
  server.close = function (...args) {
    closing = true;
    if (server.listening) diagnostic('cloud_gateway_lifecycle', { phase:'draining', listenerId });
    // Drain before HTTP close waits for upgraded sockets; its close event is too late.
    for (const transport of roomTransports) transport.close();
    return close.apply(this, args);
  };
  server.on('upgrade', (incoming, socket, head) => {
    const reject = status => {
      if (!socket.destroyed) socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    if (closing) {reject(503); return;}
    const ingress = vercelIngressRequest(incoming, vercelIngress);
    if (!ingress.accepted) { reject(421); return; }
    if (ingress.transported) incoming.headers = ingress.headers;
    // Web owns client tickets and both worker bearer/capability protocols.
    // The relay still verifies the worker bearer token or the client's signed
    // ticket, session cookie and current owner before any paid work begins.
    const room = sharedRoomSocketPath(incoming.url);
    const moving = !!config.movingSpeech && vercelIngress.movingWorkerOrigin === config.movingSpeech.workerOrigin;
    const movingClient = moving && incoming.url === '/moving-speech-stream';
    const movingWorker = moving && movingCallbackPath(incoming.url);
    if (!(config.streaming && config.speechProvider && ['/speech-stream', '/lipsync-worker'].includes(incoming.url) || movingClient || movingWorker || room)
      || incoming.method !== 'GET'
      || incoming.headers.host !== publicHost
      || incoming.headers.upgrade?.toLowerCase() !== 'websocket'
      || ((incoming.url === '/speech-stream' || movingClient || room) && incoming.headers.origin !== config.gameOrigin)
      || (room && (typeof incoming.headers.cookie !== 'string' || !incoming.headers.cookie || incoming.headers.cookie.length > 16384
        || ['authorization','x-worker-id','sec-websocket-protocol'].some(name => incoming.headers[name] !== undefined) || head.length > 1038))
      || (movingWorker && ['origin','cookie','authorization','sec-websocket-protocol'].some(name => incoming.headers[name] !== undefined))
      || (incoming.url === '/lipsync-worker' && incoming.headers.origin
        && incoming.headers.origin !== config.gameOrigin)) {
      reject(421); return;
    }
    const headers = { ...proxyHeaders(incoming.headers, incoming.headers.host),
      connection: 'Upgrade', upgrade: 'websocket' };
    const upstream = httpRequest({ hostname: '127.0.0.1', port: webPort,
      method: 'GET', path: incoming.url, headers });
    let roomPeer;
    const transport = {close() {upstream.destroy();roomPeer?.destroy();socket.destroy();}};
    if (room) {roomTransports.add(transport);socket.once('close', () => roomTransports.delete(transport));}
    const admission = setTimeout(() => upstream.destroy(), 10000);
    admission.unref?.();
    upstream.on('upgrade', (response, peer, peerHead) => {
      clearTimeout(admission);
      roomPeer = peer;
      if (socket.destroyed) { peer.destroy(); return; }
      const lines = [`HTTP/${response.httpVersion} ${response.statusCode} ${response.statusMessage}`];
      for (let i = 0; i < response.rawHeaders.length; i += 2) {
        if(response.rawHeaders[i].toLowerCase()===MOVING_BANK_DIAGNOSTIC_HEADER)continue;
        lines.push(`${response.rawHeaders[i]}: ${response.rawHeaders[i + 1]}`);
      }
      socket.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (peerHead.length) socket.write(peerHead);
      if (head.length) peer.write(head);
      socket.on('error', () => peer.destroy());
      peer.on('error', () => socket.destroy());
      socket.on('close', () => peer.destroy());
      peer.on('close', () => socket.destroy());
      peer.pipe(socket); socket.pipe(peer);
    });
    upstream.on('response', response => {
      clearTimeout(admission);
      // Preserve the relay's 401/403/409/503 admission decision without
      // exposing any upstream body or credential in the gateway response.
      reject(response.statusCode >= 400 && response.statusCode <= 599 ? response.statusCode : 502);
      response.resume();
    });
    upstream.on('error', () => { clearTimeout(admission); reject(502); });
    socket.on('close', () => upstream.destroy());
    upstream.end();
  });
  server.on('connect', (_request, socket) => {
    socket.end('HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n');
  });
  server.requestTimeout = 0; // SSE is a long-lived response.
  // Render's edge reuses idle connections for up to 75s; Node's 5s default
  // can close one before reuse. Keep header parsing bounded at the same 120s.
  // https://render.com/tutorials/when-deploys-go-wrong/runtime-errors
  server.keepAliveTimeout = 120000;
  server.headersTimeout = 120000;
  return server;
}
