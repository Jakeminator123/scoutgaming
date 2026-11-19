// errlog.mjs - one error logger behind every route, WebSocket message, game action, callback, worker event and job
// (Kevin 19 Nov 2026: "error logging bakom varje function och action"). The boundaries wrap their handler once
// (wrap/guard), the handlers themselves stay as they are: no try/catch by hand.
//
// A failure is one JSON line on stderr: {"severity":"ERROR","time","service","env","fn","action","route","method",
// "session","table","seat","player"(hashed),"requestId","message","code","stack"} - journald on hel1 (jq-able),
// Cloud Logging on GKE (the "severity" field is read by the logging agent as is). Never an e-mail, an IP, an amount or
// a request body; a player/guest id is a short hash. Expected game-rule errors (err.status < 500, err.expected, or the
// ctx says so) are WARN: logged, not alarmed.
//
// Alarms (createErrorAlerts): an ERROR goes to the Slack webhook (ALERT_WEBHOOK_URL, else CALLBACK_ALERT_WEBHOOK_URL)
// grouped by service, fn/action and the error's text without numbers and ids: the first of a group posts at once, the
// rest of the same five minutes are counted and one summary line follows, at most 20 posts per five minutes in all.
// Unset webhook: nothing is sent, nothing else changes.
import { createHash, randomUUID } from 'node:crypto';

const PORT_SERVICE = { 8620: 'croupier-hel1', 8630: 'astrid-staging', 8640: 'astrid-demo' };
export const serviceName = (e = process.env) => e.ERRLOG_SERVICE ?? PORT_SERVICE[e.PORT] ?? 'astrid-local';
export const envName = (e = process.env) => e.ALERT_ENV ?? ({ 8620: 'prod', 8630: 'staging', 8640: 'demo' }[e.PORT] ?? 'local');
const STACK_MAX = 4000, MSG_MAX = 500, FIELD_MAX = 120;
const clip = (s, n) => (s == null ? undefined : String(s).replace(/[\r\n\t]+/g, ' ').slice(0, n));

/** A short hash of a player/guest/session token: the same id gives the same hash, nothing of the id is readable. */
export const hashId = (id) => (id == null || id === '' ? undefined : 'h:' + createHash('sha256').update(String(id)).digest('hex').slice(0, 10));

/** The error's text without numbers, uuids and hashes: the key an alarm groups on. */
export const errorKind = (message) => clip(String(message ?? '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '#').replace(/\bh:[0-9a-f]{10}\b/g, '#').replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{4,}\b/gi, '#').replace(/\d+/g, '#'), 80) || 'error';

// A programmer's error is never expected: TypeError & co, and SQLite/Node error codes. With ctx.rule (a game-rule
// boundary such as the table's run(op), where the service answers 400 with any error's text) a PLAIN Error is a rule
// error = WARNING, everything else ERROR. Elsewhere: expected only when said so (ctx/err.expected, status < 500).
const PROGRAMMER = (err) => err instanceof TypeError || err instanceof RangeError || err instanceof ReferenceError || err instanceof SyntaxError || /^(SQLITE|ERR_)/.test(String(err?.code ?? ''));
const isExpected = (err, ctx) => {
  if (PROGRAMMER(err)) return false;
  if (ctx?.expected || err?.expected || (Number.isInteger(err?.status) && err.status < 500) || (Number.isInteger(err?.statusCode) && err.statusCode < 500)) return true;
  return Boolean(ctx?.rule && err instanceof Error && err.constructor === Error);
};

/**
 * entry(err, ctx) -> the JSON object of one failure. ctx: {fn, action, route, method, session, table, seat, player,
 * requestId, expected, extra}. player is hashed here; a ctx given as a function is called (lazily, at the failure).
 */
export function entryOf(err, ctx = {}, { service, env, now = Date.now } = {}) {
  const c = typeof ctx === 'function' ? (ctx() ?? {}) : ctx;
  const e = err instanceof Error ? err : new Error(String(err));
  const severity = isExpected(e, c) ? 'WARNING' : 'ERROR';
  const out = {
    severity, time: new Date(now()).toISOString(), service, env,
    fn: clip(c.fn, FIELD_MAX), action: clip(c.action, FIELD_MAX), route: clip(c.route, FIELD_MAX), method: clip(c.method, 10),
    session: clip(c.session, FIELD_MAX), table: clip(c.table, FIELD_MAX), seat: c.seat == null ? undefined : clip(c.seat, 4),
    player: c.player == null ? undefined : (String(c.player).startsWith('h:') ? c.player : hashId(c.player)),
    requestId: clip(c.requestId, 40), message: clip(e.message, MSG_MAX), code: e.code == null ? undefined : clip(e.code, 40),
    stack: severity === 'ERROR' ? clip(e.stack, STACK_MAX) : undefined,
  };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

/**
 * createErrlog({service, env, out, now, alerts}) -> { log, wrap, guard, installGlobal, requestId }
 *   log(err, ctx)            write the line; an ERROR also goes to alerts.error(entry)
 *   wrap(fn, ctx)            fn with its errors logged and rethrown; ctx.swallow: true returns ctx.fallback instead
 *   guard(fn, name, ctx)     a job/tick/handler that must never throw: wrap with swallow: true and fn: name
 *   catcher(ctx)             a function for a promise's .catch(): logged as WARNING (ERROR for a programmer's error), swallowed
 *   installGlobal({exit})    unhandledRejection + uncaughtException: logged and alarmed; an uncaught exception ends the
 *                            process (exit 1, systemd/k8s start it again) after the line is out - nothing is kept running half-dead
 */
export function createErrlog({ service = serviceName(), env = envName(), out = process.stderr, now = Date.now, alerts = null } = {}) {
  let last = null;
  const log = (err, ctx = {}) => {
    const entry = entryOf(err, ctx, { service, env, now });
    last = entry;
    try { out.write(JSON.stringify(entry) + '\n'); } catch {}
    if (entry.severity === 'ERROR' && alerts) { try { alerts.error(entry); } catch {} }
    return entry;
  };
  const wrap = (fn, ctx = {}) => {
    const c = typeof ctx === 'function' ? { ctx } : ctx;
    const context = (args) => { const base = typeof c.ctx === 'function' ? (c.ctx(...args) ?? {}) : {}; return { ...c, ...base, ctx: undefined }; };
    return function wrapped(...args) {
      let r;
      try { r = fn.apply(this, args); }
      catch (e) { log(e, context(args)); if (c.swallow) return c.fallback; throw e; }
      if (r && typeof r.then === 'function') return r.then(undefined, (e) => { log(e, context(args)); if (c.swallow) return c.fallback; throw e; });
      return r;
    };
  };
  const guard = (fn, name, ctx = {}) => wrap(fn, { fn: name, ...ctx, swallow: true });
  /** for a promise's .catch(): logs (WARNING unless a programmer's error) and swallows; e.g. p.catch(errlog.catcher({ fn: 'prat:valkommen' })) */
  const catcher = (ctx = {}) => (e) => { log(e, { expected: true, ...ctx }); return ctx.fallback; };
  let installed = false;
  const installGlobal = ({ exit = true, process: proc = process, exitDelayMs = 500 } = {}) => {
    if (installed) return; installed = true;
    proc.on('unhandledRejection', (reason) => { log(reason, { fn: 'process.unhandledRejection' }); });
    proc.on('uncaughtException', (err) => {
      log(err, { fn: 'process.uncaughtException' });
      if (exit) setTimeout(() => proc.exit(1), exitDelayMs).unref?.();
    });
  };
  return { log, wrap, guard, catcher, installGlobal, requestId: () => randomUUID(), lastEntry: () => last, service, env };
}

/**
 * createErrorAlerts({url, fetchImpl, windowMs, max, now, timers, log}) -> { error(entry), flush() }
 * Slack-compatible {text}: one line at the first error of a group in a window, a summary with the count when the window
 * ends if there were more; at most `max` posts per window in all (the rest are counted into one line).
 */
export function createErrorAlerts({ url = process.env.ALERT_WEBHOOK_URL ?? process.env.CALLBACK_ALERT_WEBHOOK_URL ?? '', fetchImpl = fetch, windowMs = 300_000, max = 20, now = Date.now, log = console.log, timers = { set: setTimeout, clear: clearTimeout } } = {}) {
  const on = typeof url === 'string' && /^https:\/\//.test(url);
  const groups = new Map();   // key -> { count, posted, first: entry }
  let postsInWindow = 0, held = 0, windowTimer = null, windowStart = null;
  const post = (text) => {
    if (!on) return Promise.resolve(false);
    return fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), redirect: 'error', signal: AbortSignal.timeout(5000) })
      .then((r) => { if (!r.ok) log(`errlog: webhook answered ${r.status}`); return r.ok; }, (e) => { log(`errlog: webhook not reachable (${e?.name ?? 'error'})`); return false; });
  };
  const line = (e, n) => `:rotating_light: ${e.env} ${e.service}: ${e.fn ?? '?'}${e.action ? ' ' + e.action : ''}${n > 1 ? ` (${n}×)` : ''}: ${e.message}${e.session ? ` · ${e.session}` : ''}${e.requestId ? ` · req ${e.requestId.slice(0, 8)}` : ''}`;
  const endWindow = () => {
    windowTimer = null;
    const summaries = [];
    for (const [key, g] of groups) { if (g.count > 1 || !g.posted) summaries.push(line(g.first, g.count)); groups.delete(key); }
    if (held > 0) summaries.push(`:rotating_light: ${held} more error line(s) held back in the last ${Math.round(windowMs / 60000)} min`);
    held = 0; postsInWindow = 0; windowStart = null;
    if (summaries.length) void post(summaries.slice(0, max).join('\n'));
  };
  const error = (entry) => {
    const key = `${entry.service}|${entry.fn ?? ''}|${entry.action ?? ''}|${errorKind(entry.message)}`;
    if (!windowTimer) { windowStart = now(); windowTimer = timers.set(endWindow, windowMs); windowTimer?.unref?.(); }
    const g = groups.get(key) ?? { count: 0, posted: false, first: entry };
    g.count++; groups.set(key, g);
    if (g.posted) return false;
    if (postsInWindow >= max) { held++; return false; }
    g.posted = true; postsInWindow++;
    void post(line(entry, 1));
    return true;
  };
  const flush = () => { if (windowTimer) { timers.clear(windowTimer); endWindow(); } };
  return { error, flush, on };
}
