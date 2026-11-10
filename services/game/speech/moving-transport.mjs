import { MOVING_SPEECH_LIMITS } from './moving/moving-speech-limits.mjs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

const MAX_MESSAGE = 2 * 1024 * 1024;
const MAX_PENDING_BYTES = 4 * 1024 * 1024;
// How long the worker gets to answer our close frame before the connection is destroyed.
const CLOSE_GRACE_MS = 2000;
const equal = (a, b) => {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/** One callback connection per admitted attempt. The application must dispatch
 * upgrades explicitly: this does not install a competing HTTP upgrade listener.
 * callbackUrl is a secret capability; never log it or send it to the browser.
 */
export function createMovingWorkerChannel({ origin, avatar, verifiedAvatar, idleMs = 15000, lifetimeMs = 180000, startupMs, coldStartGraceMs = 0 } = {}) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/'
    || (verifiedAvatar === undefined ? avatar !== 'dragge'
      : verifiedAvatar !== avatar || typeof verifiedAvatar !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(verifiedAvatar))
    || !Number.isInteger(coldStartGraceMs) || coldStartGraceMs < 0
    || coldStartGraceMs > MOVING_SPEECH_LIMITS.coldStartGraceMs || (coldStartGraceMs > 0 && !verifiedAvatar)
    || !Number.isInteger(idleMs) || idleMs < 20 || idleMs > 15000
    || (startupMs !== undefined && (!verifiedAvatar || !Number.isInteger(startupMs)
      || startupMs < idleMs || startupMs > 150000 + coldStartGraceMs || startupMs > lifetimeMs))
    || !Number.isInteger(lifetimeMs) || lifetimeMs < idleMs || lifetimeMs > 180000 + coldStartGraceMs) {
    throw Error('invalid_moving_worker_channel');
  }
  const path = `/lipsync-moving/${randomBytes(24).toString('hex')}`;
  const token = randomBytes(32).toString('hex');
  url.protocol = 'wss:'; url.pathname = path;
  url.searchParams.set('token', token); url.searchParams.set('avatar', avatar);
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE, perMessageDeflate: false });
  const controller = new AbortController();
  let ws, claimed = false, ended = false, failure, waiter, queuedBytes = 0, firstRead = true;
  const startupDeadline = Date.now() + (startupMs ?? idleMs);
  const queue = [];
  const timer = setTimeout(() => close('moving_worker_lifetime_exceeded'), lifetimeMs);
  timer.unref?.();

  function close(code = 'moving_worker_closed') {
    if (failure) return;
    failure = Error(code); clearTimeout(timer); controller.abort();
    for (const item of queue.splice(0)) item.data.fill(0);
    queuedBytes = 0;
    if (waiter) { waiter.reject(failure); waiter = null; }
    hangUp(); wss.close();
  }
  // 11 Nov 2026: the end is said in the protocol. terminate() alone destroyed the TCP connection, and in production
  // the worker behind the proxies never ended its own job on it in time (moving_speech_session_end: three of three
  // with graceMs 4001 and a provider cancel, among them the first preload, whose loaded model was lost with it). A
  // close frame is data that is delivered in order, so the worker's read ends at once; a worker that does not answer
  // it is destroyed after CLOSE_GRACE_MS, as before. Nothing it sends meanwhile is read (failure is set).
  function hangUp() {
    const socket = ws;
    if (!socket) return;
    if (socket.readyState !== WebSocket.OPEN) { socket.terminate(); return; }
    const kill = setTimeout(() => socket.terminate(), CLOSE_GRACE_MS); kill.unref?.();
    socket.once('close', () => clearTimeout(kill));
    try { socket.close(1000); } catch { clearTimeout(kill); socket.terminate(); }
  }
  function accept(socket) {
    ws = socket;
    ws.on('error', () => close('moving_worker_socket_error'));
    ws.on('close', code => {
      if (code !== 1000) return close('moving_worker_disconnected');
      // Normal EOF is not cancellation: complete frames/done can already be
      // queued while authorization or the consumer is awaiting. Drain them,
      // retaining the lifetime/consumer limits. Only `done` completes a job.
      ended = true;
      if (waiter) { waiter.reject(Error('moving_worker_disconnected')); waiter = null; }
    });
    ws.on('message', (data, binary) => {
      if (failure) return;
      const item = { data: Buffer.from(data), binary };
      if (!binary && item.data.length > 65536) return close('moving_worker_metadata_too_large');
      if (waiter) { const current = waiter; waiter = null; current.resolve(item); }
      else if (queue.length >= 8 || queuedBytes + item.data.length > MAX_PENDING_BYTES) close('moving_worker_backpressure');
      else { queue.push(item); queuedBytes += item.data.length; }
    });
  }
  function bounded(promise, code, timeoutMs = idleMs) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const end = (callback, value) => {
        if (settled) return;
        settled = true; clearTimeout(timeout); controller.signal.removeEventListener('abort', abort);
        callback(value);
      };
      const timeout = setTimeout(() => { close(code); end(reject, Error(code)); }, timeoutMs);
      const abort = () => end(reject, failure || Error('moving_worker_closed'));
      controller.signal.addEventListener('abort', abort, { once: true });
      promise.then(value => end(resolve, value), error => end(reject, error));
      if (failure) abort();
    });
  }
  return Object.freeze({
    callbackUrl: url.href, path, signal: controller.signal,
    handleUpgrade(req, socket, head) {
      let target;
      try { target = new URL(req.url, origin); } catch { return false; }
      if (target.pathname !== path) return false;
      const provided = target.searchParams.get('token') || '';
      if (failure || claimed || req.headers.origin || req.headers['sec-websocket-protocol']
        || target.searchParams.getAll('token').length !== 1 || !equal(provided, token)
        || target.searchParams.getAll('avatar').length !== 1 || target.searchParams.get('avatar') !== avatar
        || [...target.searchParams.keys()].some(key => !['token', 'avatar'].includes(key))) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return true;
      }
      claimed = true;
      wss.handleUpgrade(req, socket, head, accept);
      return true;
    },
    async next() {
      if (failure) throw failure;
      const starting = firstRead && startupMs !== undefined;
      firstRead = false;
      if (queue.length) { const item = queue.shift(); queuedBytes -= item.data.length; return item; }
      if (ended) throw Error('moving_worker_disconnected');
      if (waiter) throw Error('moving_worker_concurrent_read');
      return bounded(new Promise((resolve, reject) => { waiter = { resolve, reject }; }),
        starting ? 'moving_worker_startup_timeout' : 'moving_worker_read_timeout',
        starting ? Math.max(1, startupDeadline - Date.now()) : idleMs);
    },
    async send(data) {
      if (failure) throw failure;
      if (ws?.readyState !== WebSocket.OPEN) throw Error('moving_worker_not_connected');
      if (ws.bufferedAmount > MAX_PENDING_BYTES) { close('moving_worker_backpressure'); throw failure; }
      return bounded(new Promise((resolve, reject) => ws.send(data, error => error ? reject(Error('moving_worker_send_failed')) : resolve())), 'moving_worker_write_timeout');
    },
    // Bounded callbacks must observe this signal too. After timeout no further
    // chunks are delivered; callers discard any late completion after abort.
    bounded: (promise, code) => bounded(promise, code), close,
  });
}
