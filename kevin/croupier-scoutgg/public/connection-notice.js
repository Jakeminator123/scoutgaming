// Emil 27 Nov (4G, croupier-consult/natsim): on a line that drops for seconds (a tunnel, a mast change) the table stands
// still, and cards that came while it was gone lie there without her dealing them. The player is told why: a calm notice at
// the top of the table, "Connection problem", while the page has had no answer from the table for CUT_MS, while a plan it
// gets is already late (it catches up), or while the browser says it is offline. It never shows for a short blip, and once
// up it stays at least MIN_MS and goes when the line has answered again for CALM_MS.

// MIN_MS/CALM_MS 3 s (measured on 4G: with 2 s/1.2 s it went and came back within a second between two drops)
export const CUT_MS = 2500, LATE_MS = 800, LATE_HOLD_MS = 2500, MIN_MS = 3000, CALM_MS = 3000;

const STYLE = `
#connNotice{position:fixed;top:clamp(10px,2.2vh,22px);left:50%;transform:translate(-50%,-8px);z-index:8800;display:flex;align-items:center;gap:10px;
  max-width:min(460px,92vw);padding:9px 16px 9px 12px;border-radius:999px;background:rgba(14,16,20,.92);color:#fff;
  box-shadow:0 6px 24px rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.12);
  font:500 14px/1.25 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;pointer-events:none;opacity:0;visibility:hidden;
  transition:opacity .25s ease,transform .25s ease,visibility 0s linear .25s}
#connNotice.on{opacity:1;visibility:visible;transform:translate(-50%,0);transition-delay:0s}
/* no blur behind it: a backdrop blur over the dealer's WebGL canvas cost the page 120 stalls of up to 0.7 s on a laptop, even hidden */
#connNotice svg{flex:none;width:20px;height:20px;color:#ffb648}
#connNotice b{display:block;font-weight:650;letter-spacing:.01em}
#connNotice span{display:block;font-size:12px;opacity:.78;margin-top:1px}
#connNotice i{flex:none;width:7px;height:7px;border-radius:50%;background:#ffb648;animation:connPuls 1.2s ease-in-out infinite;margin-left:4px}
@keyframes connPuls{0%,100%{opacity:.25}50%{opacity:1}}
@media (max-width:520px){#connNotice{top:58px;font-size:13px;padding:8px 14px 8px 10px}#connNotice span{font-size:11px}}   /* the phone: under its top bar, never over its buttons */
@media (prefers-reduced-motion:reduce){#connNotice,#connNotice i{transition:none;animation:none}}`;

const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12.6a10 10 0 0 1 10.3-2.2"/><path d="M8.5 16.4a5 5 0 0 1 4.6-1.3"/><path d="M12 20h.01"/><path d="M17 13l5 5m0-5l-5 5"/></svg>';

/**
 * active(): whether the table is what the player sees (not behind the loading screen, the tab in front).
 * ok(): the table answered. late(ms): a plan came ms after its first card should have started.
 */
export function createConnectionNotice({ texts = { title: 'Connection problem', sub: 'Reconnecting… the game continues as soon as your connection is back.' }, active = () => true, now = () => performance.now(), doc = globalThis.document, nav = globalThis.navigator, tick = 250 } = {}) {
  let lastOk = now(), lateUntil = 0, shownAt = 0, calmSince = 0, el = null;
  const ensure = () => {
    if (el || !doc?.body) return el;
    const st = doc.createElement('style'); st.textContent = STYLE; doc.head.append(st);
    el = doc.createElement('div'); el.id = 'connNotice'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    el.innerHTML = `${ICON}<div><b></b><span></span></div><i></i>`;
    el.querySelector('b').textContent = texts.title; el.querySelector('span').textContent = texts.sub;   // each game's own words (blackjack texter.js, roulette spel.mjs)
    doc.body.append(el);
    return el;
  };
  const bad = () => { const n = now(); return n - lastOk > CUT_MS || n < lateUntil || nav?.onLine === false; };
  function update() {
    const n = now(), on = Boolean(el?.classList.contains('on'));
    if (!active()) { if (on) el.classList.remove('on'); shownAt = 0; calmSince = 0; return false; }
    if (bad()) { calmSince = 0; if (!on) { ensure()?.classList.add('on'); shownAt = n; } return true; }
    if (on) { calmSince ||= n; if (n - calmSince >= CALM_MS && n - shownAt >= MIN_MS) { el.classList.remove('on'); calmSince = 0; return false; } return true; }
    return false;
  }
  // a tab in the background asks nothing: back in front it starts from now, not from its last answer
  doc?.addEventListener?.('visibilitychange', () => { if (!doc.hidden) lastOk = now(); });
  const timer = tick ? setInterval(update, tick) : null;
  return {
    ok() { lastOk = now(); },
    late(ms) { if (ms > LATE_MS) lateUntil = now() + LATE_HOLD_MS; },
    /** Emil 27 Nov: the picture stood still or stuttered on a line known to be weak: the player is told it is the connection. */
    stutter() { lateUntil = now() + LATE_HOLD_MS; },
    update,
    get visible() { return Boolean(el?.classList.contains('on')); },
    stop() { if (timer) clearInterval(timer); el?.remove(); },
  };
}
