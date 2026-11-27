// lip-miss.mjs - the mouth-miss log (Kevin 27 Nov 2026, before showing the game to Betsson: "error logging so i we catch
// the mouth missed if they hoppefully dont accur").
//
// Two sources, one log:
//   the page   counts, always and for every visitor, the frames of a spoken line that were drawn WITHOUT their mouth, with a
//              mouth made for a far-off body frame, or with a mouth drawn off the box it was cut from (public/lip-miss.js),
//              and posts one small report per stretch of speech in which any of that happened (POST /api/lipmiss, take()).
//   the server knows what the page cannot: a line the worker gave NO mouth at all (an error, a timeout, no worker left, or
//              "done" without a single patch) is played with the filmed, closed mouth and the page is never told to expect
//              one; and a line whose first patch came after its first frame was due. rorlig-lipsync.mjs says how every
//              lip-synced line went (onLine) and line() keeps those two kinds.
// A stretch or a line with nothing wrong is never kept, so an empty log means: no mouth was missed.
//
// Each entry kept becomes
//   - one JSON line in <data>/lip-miss.jsonl (beside the table database);
//   - one WARNING line in the structured error log (errlog.mjs, fn "lip:miss", code LIP_MISS): journald on hel1, Cloud
//     Logging on GKE. Never an ERROR: a browser's report must not set off the error alarms;
//   - part of state() for GET /api/lipmiss (the local game only): the sums and the last entries.
// Nothing personal: no address, no player or guest id, no free text from the page beyond take names and reasons (clipped).
// Rate: at most `perMinute` entries a minute in all and `perSessionMinute` per table; the file stops growing at `maxBytes`.
import { appendFile, statSync } from 'node:fs';

const num = (v, max) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), max) : 0; };
const text = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
/** A mouth gone this long in a row is seen by a viewer; shorter is a flicker. */
export const SEEN_GAP_MS = 250;
/** The mouth's box this many source pixels from the box it was cut from is a mouth that sits wrong (0 is the same tracking). */
export const DRIFT_PX = 3;
/** A line's first patch this long after its first frame was due is a mouth that starts late (rorlig-lipsync.mjs logs from the same 120 ms). */
export const LATE_MS = 120;

export function createLipMiss({ file = null, errlog = null, now = () => Date.now(), keep = 300, perMinute = 120, perSessionMinute = 30, maxBytes = 8_000_000 } = {}) {
  const ring = [];
  const totals = { since: now(), reports: 0, missedFrames: 0, seen: 0, borrowed: 0, drift: 0, worstGapMs: 0, linesWithoutMouth: 0, linesLate: 0, dropped: 0, byDealer: {} };
  let win = { at: 0, n: 0, per: new Map() }, bytes = null;
  const allowed = (session) => {
    const t = now();
    if (t - win.at >= 60000) win = { at: t, n: 0, per: new Map() };
    const s = win.per.get(session) ?? 0;
    if (win.n >= perMinute || s >= perSessionMinute) return false;
    win.n++; win.per.set(session, s + 1); return true;
  };
  const keepEntry = (e, what) => {
    ring.push(e); if (ring.length > keep) ring.shift();
    if (file) {
      try {
        if (bytes == null) { try { bytes = statSync(file).size; } catch { bytes = 0; } }
        const line = JSON.stringify(e) + '\n';
        if (bytes + line.length <= maxBytes) { bytes += line.length; appendFile(file, line, () => {}); }
      } catch {}
    }
    if (errlog) {
      try { errlog.log(Object.assign(new Error(`lip sync: ${what}`), { expected: true, code: 'LIP_MISS' }), { fn: 'lip:miss', action: e.kind, session: e.table, table: e.table }); } catch {}
    }
    return e;
  };
  const dealerSums = (dealer) => (totals.byDealer[dealer] ??= { reports: 0, missedFrames: 0, worstGapMs: 0, linesWithoutMouth: 0, linesLate: 0 });

  /** One report of a page → the entry kept, or null: nothing wrong in it, not a report, or over the rate. */
  function take(b) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
    const e = {
      time: new Date(now()).toISOString(), source: 'page', table: text(b.s, 64), dealer: text(b.d, 32), layout: text(b.lay, 8),
      missed: num(b.miss, 1e6), frames: num(b.frames, 1e6), hits: num(b.hits, 1e6), gapMs: num(b.gapMs, 600000),
      borrowed: num(b.far, 1e6), borrowedFrom: num(b.farMax, 9999), driftPx: num(b.driftPx, 9999),
      first: Array.isArray(b.first) ? b.first.slice(0, 6).map(x => text(x, 90)) : [],
      visible: b.vis !== false, format: text(b.fmt, 8), mobile: Boolean(b.mob), view: [num(b.w, 20000), num(b.h, 20000)], browser: text(b.ua, 24),
      net: b.net && typeof b.net === 'object' ? { type: text(b.net.type, 12), downlinkMbit: Math.round((Number(b.net.downlink) || 0) * 10) / 10, rttMs: num(b.net.rtt, 60000) } : null,
    };
    if (!e.dealer || (!e.missed && !e.borrowed && e.driftPx < DRIFT_PX)) return null;
    if (!allowed(e.table)) { totals.dropped++; return null; }
    e.kind = e.missed ? 'missed' : e.borrowed ? 'borrowed' : 'drift';
    e.seen = e.missed > 0 && e.gapMs >= SEEN_GAP_MS;
    totals.reports++; totals.missedFrames += e.missed; totals.borrowed += e.borrowed; if (e.seen) totals.seen++; if (e.driftPx >= DRIFT_PX) totals.drift++;
    if (e.gapMs > totals.worstGapMs) totals.worstGapMs = e.gapMs;
    const d = dealerSums(e.dealer); d.reports++; d.missedFrames += e.missed; if (e.gapMs > d.worstGapMs) d.worstGapMs = e.gapMs;
    const what = e.kind === 'missed' ? `mouth missed on ${e.missed} of ${e.frames} drawn frames, ${e.gapMs} ms at the longest`
      : e.kind === 'borrowed' ? `mouth borrowed from up to ${e.borrowedFrom} frames away on ${e.borrowed} frames` : `mouth drawn ${e.driftPx} px off its box`;
    return keepEntry(e, `${what} (${e.dealer}${e.first[0] ? ', ' + e.first[0] : ''}; ${e.layout} ${e.browser}${e.net?.type ? ' ' + e.net.type : ''})`);
  }

  /** How one lip-synced line went on the server (rorlig-lipsync.mjs onLine: dealer, room, what, ver, fran, worker, queue,
   *  first, spare, error, pieces, superseded) → the entry kept, or null: it had its mouth in time, a newer version of it
   *  replaced it, it was stopped on purpose, or it is over the rate. */
  function line(r) {
    if (!r || typeof r !== 'object' || r.superseded || r.error === 'avbruten') return null;
    // the server's own rooms (__forvarm: the mouths of the calls made ahead while the tables are quiet, lapp-forvarm.mjs)
    // are never on anyone's screen: "late" means nothing there (27 Nov: 44 of 50 entries were these)
    if (String(r.room ?? '').startsWith('__')) return null;
    const lateMs = Number.isFinite(r.spare) && r.spare < -LATE_MS ? Math.round(-r.spare) : 0;
    const none = Boolean(r.error) || (r.first == null && !r.pieces);
    if (!none && !lateMs) return null;
    const e = {
      time: new Date(now()).toISOString(), source: 'server', table: text(r.room, 64), dealer: text(r.dealer, 32), kind: none ? 'no-mouth' : 'late',
      line: text(r.what, 40), version: num(r.ver, 999), fromFrame: num(r.fran, 1e6), worker: text(r.worker ?? 'none', 40), queueMs: num(r.queue, 600000),
      firstPatchMs: r.first == null ? null : num(r.first, 600000), lateMs, error: r.error ? text(r.error, 80) : null,
    };
    e.seen = none || lateMs >= SEEN_GAP_MS;
    if (!e.dealer) return null;
    if (!allowed(e.table)) { totals.dropped++; return null; }
    totals.reports++; if (none) totals.linesWithoutMouth++; else totals.linesLate++; if (e.seen) totals.seen++;
    const d = dealerSums(e.dealer); d.reports++; if (none) d.linesWithoutMouth++; else d.linesLate++;
    return keepEntry(e, none
      ? `line "${e.line}" had no mouth (${e.error ?? 'the worker sent no patch'}; ${e.dealer}, worker ${e.worker}, queued ${e.queueMs} ms)`
      : `the mouth of line "${e.line}" came ${lateMs} ms late (${e.dealer}, worker ${e.worker}, queued ${e.queueMs} ms, first patch after ${e.firstPatchMs} ms)`);
  }

  /** The sums since the server started and the last `n` entries, newest last. */
  const state = (n = 50) => ({ ...totals, since: new Date(totals.since).toISOString(), last: ring.slice(-n) });
  return { take, line, state };
}
