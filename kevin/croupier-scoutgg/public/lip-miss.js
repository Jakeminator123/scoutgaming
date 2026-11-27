// Mouth-miss log, always on (Kevin 27 Nov 2026, before showing the game to Betsson: "error logging so i we catch the mouth
// missed if they hoppefully dont accur").
//
// public/dealer-layer.js calls __lipMiss for every frame of a clip it draws while the dealer speaks a lip-synced line.
// Per stretch of speech three things are counted:
//   miss    the frame got no mouth though the line had no pause there and was not over: the filmed, closed mouth showed
//   far     the mouth drawn was made for a body frame three or more frames away (it can sit wrong on the face)
//   drift   the most source pixels the box the mouth was drawn in was from the box the worker cut it from (0 = the same
//           tracking; more is a mouth that hops)
// A stretch with any of them is reported once to POST /api/lipmiss (server/lip-miss.mjs: data/lip-miss.jsonl and a line in
// the error log). A stretch with nothing wrong is never sent, so an empty log means no mouth was missed. At most one report
// every 2.5 s and 40 per visit. Nothing personal goes: the table, the dealer, the counts, the first few take:frame with
// the lip layer's own reason, the layout, the browser family and the connection type.
// globalThis.__lipMissTotal holds this visit's sums (the test button shows them).
(() => {
  if (globalThis.__lipMiss) return;
  const DRIFT_PX = 3, SPEECH_OVER_MS = 600, WINDOW_MS = 8000, EVERY_MS = 2500, MAX_REPORTS = 40;
  const total = globalThis.__lipMissTotal = { frames: 0, miss: 0, far: 0, driftPx: 0, gapMs: 0, reports: 0 };
  let cur = null, lastAt = 0, runAt = 0, sentAt = -1e9;
  globalThis.__lipMiss = (missed, lip, name, raw, lips, rest) => {
    const now = performance.now();
    cur ??= { t0: now, frames: 0, hits: 0, miss: 0, gapMs: 0, far: 0, farMax: 0, driftPx: 0, first: [] };
    cur.frames++; total.frames++; lastAt = now;
    if (lip) {
      cur.hits++; runAt = 0;
      if (!rest) {
        const off = lip.ruta == null ? 0 : Math.abs(raw - lip.ruta);
        if (off >= 3) { cur.far++; total.far++; if (off > cur.farMax) cur.farMax = off; if (cur.first.length < 6) cur.first.push(`${name}:${raw} <- ${lip.ruta}`); }
        // off its box: only a patch made for the very frame on screen. One made for another frame is drawn in the box of the
        // frame on screen on purpose (the motion tracking follows the face); there the two boxes differ by the face's move.
        const tag = lip.tag, rect = lip.rect;
        if (tag && rect && (lip.ruta == null || lip.ruta === raw)) {
          let d = 0; for (let i = 0; i < 4; i++) { const x = Math.abs(rect[i] - tag[i]); if (x > d) d = x; }
          if (d > cur.driftPx) cur.driftPx = d; if (d > total.driftPx) total.driftPx = d;
        }
      }
    } else if (missed) {
      cur.miss++; total.miss++;
      if (!runAt) runAt = now;
      const gap = now - runAt + 17;                     // one painted frame is about 17 ms
      if (gap > cur.gapMs) cur.gapMs = gap; if (gap > total.gapMs) total.gapMs = gap;
      if (cur.first.length < 6) { let why = '?'; try { why = lips?.why?.(name, raw) ?? '?'; } catch {} cur.first.push(`${name}:${raw} [${why}]`); }
    } else runAt = 0;                                    // a pause in the line: no mouth is meant there
  };
  const flush = (leaving) => {
    if (!cur) return;
    const now = performance.now(), over = now - lastAt >= SPEECH_OVER_MS;
    if (!leaving && !over && now - cur.t0 < WINDOW_MS) return;                  // she is still speaking this stretch
    const c = cur;
    if (!(c.miss > 0 || c.far > 0 || c.driftPx >= DRIFT_PX) || total.reports >= MAX_REPORTS) { cur = null; if (over) runAt = 0; return; }
    if (!leaving && now - sentAt < EVERY_MS) return;                             // kept, and sent with what comes next
    cur = null; if (over) runAt = 0; sentAt = now; total.reports++;
    try {
      const q = new URLSearchParams(location.search), n = navigator, co = n.connection, ua = n.userAgent || '';
      const br = /Edg\//.test(ua) ? 'edge' : /Firefox\//.test(ua) ? 'firefox' : /Chrome\//.test(ua) ? 'chrome' : /Safari\//.test(ua) ? 'safari' : 'other';
      const os = /iPhone|iPad|iPod/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android' : /Macintosh|Mac OS/.test(ua) ? 'mac' : /Windows/.test(ua) ? 'windows' : 'other';
      let fmt = ''; try { fmt = sessionStorage.getItem('clipFormat') ?? ''; } catch {}
      const body = JSON.stringify({ s: q.get('session') || q.get('table') || '', d: document.documentElement.dataset.dealer || q.get('dealer') || '',
        lay: document.documentElement.classList.contains('desk') ? 'desk' : 'phone', miss: c.miss, frames: c.frames, hits: c.hits, gapMs: Math.round(c.gapMs),
        far: c.far, farMax: c.farMax, driftPx: Math.round(c.driftPx), first: c.first, vis: !document.hidden, fmt, mob: /Mobi|Android|iPhone|iPad/.test(ua), w: innerWidth, h: innerHeight, ua: `${br}/${os}`,
        net: co ? { type: co.effectiveType, downlink: co.downlink, rtt: co.rtt } : null });
      if (!n.sendBeacon?.('/api/lipmiss', body)) fetch('/api/lipmiss', { method: 'POST', body, keepalive: true }).catch(() => {});
    } catch {}
  };
  setInterval(flush, 1000);
  addEventListener('pagehide', () => flush(true));
})();
