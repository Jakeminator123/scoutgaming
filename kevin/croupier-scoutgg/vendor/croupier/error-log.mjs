// Structured error log + Slack alert (Kevin o1795173774199, 20 Nov 2026: "inget får fallera tyst").
// Every caught error and every failed outgoing call (mail, partner wallet callbacks, game audit, dealer agent) writes
// one JSON line to the process log:
//   {"ts":"…Z","level":"error","service":"web","area":"bo-mail","event":"mail.not_sent","reason":"…", …}
// Never a secret, a token, a password or hash, a cookie, a signature, a full URL or an e-mail address in clear:
// - fields whose name says secret/token/key/password/hash/cookie/signature/authorization are dropped;
// - e-mail addresses in any text are masked to first letter + domain (k***@example.com);
// - URLs are cut to host + path (no query, user info or fragment);
// - long hex/base64 runs (24+ characters, the shape of keys and tokens) become [redacted];
// - every text is clipped and stripped of control characters.
// level "error" also goes to Slack through the incoming webhook in ERROR_ALERT_WEBHOOK_URL (a secret: env/Secret only,
// never in git or a log). Unset: nothing is posted, the log line still is. At most one post per (area, event) per
// window (the ones held back are counted into the next post for that key) and at most `max` posts per window in all.
// This file is copied byte-identical to game/vendor/croupier/error-log.mjs for the game process (test/error-log.mjs).
const WINDOW_MS = 5 * 60_000;
export const ALERT_MAX = 10;
const SECRET_NAME = /(secret|token|passw|hash|cookie|signature|authorization|api[-_]?key|^key$|webhook)/i;
const noControl = (s) => Array.from(s, (ch) => { const c = ch.codePointAt(0); return c < 32 || c === 127 ? ' ' : ch; }).join('');
const EMAIL = /([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const URLS = /\b(?:https?|wss?):\/\/[^\s"'<>]+/gi;
const LONG = /[A-Za-z0-9+/_=-]{24,}/g;

/** a URL cut to host + path */
export function hostPath(url) { try { const u = new URL(url); return `${u.host}${u.pathname}`; } catch { return 'invalid url'; } }
/** an account name or address with any e-mail masked */
export const maskEmail = (s) => String(s ?? '').replace(EMAIL, '$1***@$2');
/** a free text made safe for a log line or Slack */
export function scrub(v, n = 300) {
  return noControl(String(v ?? '')).replace(URLS, (u) => hostPath(u)).replace(EMAIL, '$1***@$2')
    .replace(LONG, (m) => (/^[a-z][a-z0-9_-]*$/i.test(m) && !/\d/.test(m) ? m : '[redacted]')).replace(/\s+/g, ' ').trim().slice(0, n);
}
function clean(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields ?? {})) {
    if (v === undefined || SECRET_NAME.test(k)) continue;
    if (typeof v === 'number' || typeof v === 'boolean' || v === null) out[k] = v;
    else if (v instanceof Error) out[k] = scrub(v.message);
    else out[k] = scrub(typeof v === 'object' ? JSON.stringify(v) : v);
  }
  return out;
}
/** the reason text of a caught error: message only (never the stack, which can carry paths and data) */
export const reasonOf = (e) => scrub(e?.message ?? e ?? 'unknown error', 300) || 'unknown error';

export function createErrorLog({ service = 'web', url = process.env.ERROR_ALERT_WEBHOOK_URL ?? '', fetcher = fetch, now = Date.now,
  out = console, windowMs = WINDOW_MS, max = ALERT_MAX } = {}) {
  const on = typeof url === 'string' && /^https:\/\//.test(url);
  const keys = new Map();   // area|event -> { until, held }
  let cap = { until: 0, sent: 0, held: 0 };
  async function post(text) {
    try {
      const r = await fetcher(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), redirect: 'error', signal: AbortSignal.timeout(5000) });
      if (!r.ok) out.warn(JSON.stringify({ ts: new Date(now()).toISOString(), level: 'warn', service, area: 'alert', event: 'slack.rejected', status: r.status }));
    } catch (e) {
      // never the webhook URL: only that delivery failed (and never an alert about the alert)
      out.warn(JSON.stringify({ ts: new Date(now()).toISOString(), level: 'warn', service, area: 'alert', event: 'slack.unreachable', reason: scrub(e?.name, 40) }));
    }
  }
  /** 'sent' | 'held' (same area+event already posted this window) | 'capped' | 'off' */
  function alert(line) {
    if (!on) return 'off';
    const t = now(), key = `${line.area}|${line.event}`;
    if (t >= cap.until) {
      if (cap.held) post(`:rotating_light: croupier: ${cap.held} more error alert(s) were not posted (cap ${max} per ${Math.round(windowMs / 60000)} min)`);
      cap = { until: t + windowMs, sent: 0, held: 0 };
    }
    const k = keys.get(key);
    if (k && t < k.until) { k.held++; return 'held'; }
    if (cap.sent >= max) { cap.held++; return 'capped'; }
    cap.sent++;
    const held = k?.held ?? 0;
    keys.set(key, { until: t + windowMs, held: 0 });
    const extra = Object.entries(line).filter(([f]) => !['ts', 'level', 'service', 'area', 'event', 'reason'].includes(f)).map(([f, v]) => `${f} ${v}`).join(' · ');
    // no Slack links, mentions or code spans from logged text: < > and backticks out of the body
    const body = `croupier ${line.service} error · ${line.ts} · ${line.area} / ${line.event}${line.reason ? ` · ${line.reason}` : ''}${extra ? ` · ${extra}` : ''}${held ? ` · (+${held} earlier, not posted)` : ''}`;
    post(`:rotating_light: ${body.replace(/[`<>]/g, ' ').slice(0, 900)}`);
    return 'sent';
  }
  function log(level, area, event, fields = {}) {
    const line = { ts: new Date(now()).toISOString(), level, service, area: scrub(area, 40), event: scrub(event, 60), ...clean(fields) };
    const text = JSON.stringify(line);
    (level === 'error' ? out.error : level === 'warn' ? out.warn : out.log).call(out, text);
    if (level === 'error') alert(line);
    return line;
  }
  return {
    on, log,
    error: (area, event, fields) => log('error', area, event, fields),
    warn: (area, event, fields) => log('warn', area, event, fields),
    info: (area, event, fields) => log('info', area, event, fields),
  };
}
