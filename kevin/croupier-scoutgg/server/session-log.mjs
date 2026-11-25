// Kevin 23 Nov ("jag vill se sessions som du monitorar så vi kan se vad som händer medans jag spelar ... du måste ha koll på
// sessionloggen live och så ser du vad jag ser medans jag testar"): the local game's live session log. The page says what is
// on screen as it happens (public/session-log.js: the dealer clip on screen, standstills, lip-sync hits, errors, stutter,
// clicks), the server adds its own lip-sync lines, and both go to one file (JSON lines, data/session-log.jsonl) and to a
// list that the viewer (public/sessionlog.html) and anyone following the file read. Only where SESSION_LOG=1 (a local
// .env): never on staging or production.
import { appendFile, renameSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

// Kevin 23 Nov ("med error logging och db ... och bildrutor och allt tracking"): the same log also carries
//   err  the server's own error lines (stderr: the structured error logs' JSON lines, an uncaught error's text)
//   db   every new row of the table database's audit trail (audit_events): bets, moves, the engine's steps, the plan the
//        table was given, settlements, with the few facts of each that tell what happened
// and the page adds "frame" (session-log.js): video frames drawn and dropped, the mouth's frame against the frame on
// screen, the dealt card's track, the mouth's box against the worker's own.
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o?.[k] != null && o[k] !== '').map(k => [k, o[k]]));
const bet = b => `${b?.main ?? 0}${(b?.pp || b?.tp) ? `+${(b.pp ?? 0) + (b.tp ?? 0)}` : ''}`;
/** The facts of an audit row worth a line: who, seat, amount, action, the plan's steps, the settlement. */
export function auditFacts(type, p = {}) {
  if (type === 'presentation.plan') return { steps: (p.steps ?? []).map(s => (s.kind === 'deal' ? `deal:${s.track ?? s.seat ?? '?'}` : s.kind === 'turn' ? `turn:${s.seat ?? '?'}` : String(s.kind))).join(' '), n: (p.steps ?? []).length, ...pick(p, ['language']), plan: String(p.planId ?? '').slice(0, 8) };
  if (type === 'engine.start') return { bets: (p.bets ?? []).map(bet).join(' '), ...pick(p.cause ?? {}, ['source']) };
  if (type.startsWith('engine.')) return { ...pick(p, ['action', 'phase']), draws: (p.draws ?? []).length, ...pick(p.cause ?? {}, ['source']) };
  if (type === 'wallet.settlement') return { ...pick(p, ['name', 'staked', 'returned', 'net']), hands: (p.hands ?? []).length };
  if (type === 'round.started') return { seats: (p.owners ?? []).filter(Boolean).length };
  if (type.startsWith('shoe.')) return { shoe: String(p.shoeId ?? '').slice(0, 8), ...pick(p, ['dealt', 'remaining', 'verdict']) };
  return pick(p, ['name', 'action', 'seat', 'field', 'chip', 'take', 'language']);
}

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
    /** The server's error lines (stderr) join the log: a JSON line of either error log as its fields, anything else that
     *  reads as an error as its text. What is written to the stream is not changed. */
    teeErrors(stream = process.stderr) {
      const orig = stream.write.bind(stream);
      stream.write = (chunk, ...rest) => {
        try {
          for (const raw of String(chunk).split('\n')) {
            const s = raw.trim(); if (!s) continue;
            let j = null; if (s[0] === '{') { try { j = JSON.parse(s); } catch {} }
            if (j && typeof j === 'object') add({ src: 'server', t: now(), k: 'err', level: text(j.level ?? j.severity ?? 'error', 12).toLowerCase(), ...clean(pick(j, ['service', 'area', 'event', 'fn', 'action', 'kind', 'message', 'reason', 'route', 'path', 'method', 'status', 'table', 'where'])) });
            else if (/Error\b|\bfel\b|EADDR|ECONN|Unhandled|Cannot find/.test(s) && !/ExperimentalWarning|--trace-warnings/.test(s)) add({ src: 'server', t: now(), k: 'err', level: 'error', text: text(s, 300) });
          }
        } catch {}
        return orig(chunk, ...rest);
      };
    },
    /** New rows of the table database's audit trail join the log as they are written (read-only, its own connection). */
    followAudit(dbFile, { everyMs = 700 } = {}) {
      let db = null, last = 0;
      const open = () => { try { db = new DatabaseSync(dbFile, { readOnly: true }); last = db.prepare('select max(seq) m from audit_events').get()?.m ?? 0; } catch { db = null; } };
      const timer = setInterval(() => {
        if (!db) return open();
        try {
          for (const r of db.prepare('select seq, room, round_id, at, type, payload from audit_events where seq > ? order by seq limit 300').all(last)) {
            last = r.seq;
            let p = {}; try { p = JSON.parse(r.payload); } catch {}
            add({ src: 'db', t: Number(r.at) || now(), k: 'db', s: text(r.room, 40), type: text(r.type, 40), round: text(r.round_id ?? '', 8), ...clean(auditFacts(String(r.type), p)) });
          }
        } catch { try { db.close(); } catch {} db = null; }
      }, everyMs);
      timer.unref?.();
      return () => clearInterval(timer);
    },
    flush,
    get size() { return ring.length; },
  };
}
