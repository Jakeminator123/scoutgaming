// Kevin 23 Nov ("jag vill se sessions som du monitorar så vi kan se vad som händer medans jag spelar ... du måste ha koll på
// sessionloggen live och så ser du vad jag ser medans jag testar"): the local game's live session log. The page says what is
// on screen as it happens (public/session-log.js: the dealer clip on screen, standstills, lip-sync hits, errors, stutter,
// clicks), the server adds its own lip-sync lines, and both go to one file (JSON lines, data/session-log.jsonl) and to a
// list that the viewer (public/sessionlog.html) and anyone following the file read. Only where SESSION_LOG=1 (a local
// .env): never on staging or production.
import { appendFile, renameSync, statSync } from 'node:fs';

const text = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n);
// what a page may say about an event: short strings, numbers, flags, and small lists or maps of them
function clean(v, depth = 0) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean' || v === null) return v;
  if (typeof v === 'string') return text(v, 300);
  if (depth >= 2 || typeof v !== 'object') return undefined;
  if (Array.isArray(v)) return v.slice(0, 40).map(x => clean(x, depth + 1)).filter(x => x !== undefined);
  const o = {};
  for (const [k, x] of Object.entries(v).slice(0, 24)) { const c = clean(x, depth + 1); if (c !== undefined) o[text(k, 24)] = c; }
  return o;
}

export function createSessionLog({ file = null, max = 4000, maxBytes = 30 * 1024 * 1024, now = Date.now, write = appendFile } = {}) {
  const ring = [];
  let seq = 0, pending = '', timer = null;
  const flush = () => {
    timer = null; const s = pending; pending = '';
    if (!s || !file) return;
    try { if (statSync(file).size > maxBytes) renameSync(file, file + '.1'); } catch {}   // one older file is kept
    write(file, s, () => {});
  };
  const add = e => {
    const row = { seq: ++seq, at: now(), ...e };
    ring.push(row); if (ring.length > max) ring.splice(0, ring.length - max);
    pending += JSON.stringify(row) + '\n'; timer ??= setTimeout(flush, 250);
    return row;
  };
  return {
    add,
    /** A page's batch: {s: table session, d: dealer, lay: dator|mobil, who: the tab, ev: [{t, k, …}]}. → rows added. */
    take(b) {
      if (!b || !Array.isArray(b.ev)) return 0;
      const head = { src: 'page', s: text(b.s, 40), d: text(b.d, 24), lay: text(b.lay, 8), who: text(b.who, 8) };
      let n = 0;
      for (const e of b.ev.slice(0, 600)) {
        if (!e || typeof e !== 'object' || typeof e.k !== 'string') continue;
        const { t, k, seq: _s, at: _a, src: _r, ...rest } = e;
        add({ ...head, t: Number.isFinite(t) ? Math.round(t) : now(), k: text(k, 16), ...clean(rest) }); n++;
      }
      return n;
    },
    /** The rows after a row number (the viewer asks about once a second): {seq, events}. */
    since(after = 0) { const events = ring.filter(r => r.seq > after); return { seq, events: events.slice(-1200) }; },
    /** The server's own lines that matter to a session (lip sync, alarms, errors) join the log as they are written. */
    teeConsole(match, target = console) {
      const orig = target.log.bind(target);
      target.log = (...a) => {
        orig(...a);
        try { const line = a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); if (match.test(line)) add({ src: 'server', t: now(), k: 'server', text: text(line, 400) }); } catch {}
      };
    },
    flush,
    get size() { return ring.length; },
  };
}
