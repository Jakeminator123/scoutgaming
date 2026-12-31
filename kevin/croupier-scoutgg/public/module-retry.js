// A page whose code did not all arrive is loaded again (QA 27 Nov 2026, before the game is shown to Betsson; Kevin: "i need it
// working without any issues ... bad connection").
//
// The game's code is ES modules (app.js and what it imports). When a single one of them fails to arrive (a mobile line drops
// one request: ERR_EMPTY_RESPONSE, a connection reset), the browser drops the WHOLE module graph and nothing of the game
// runs: the page stood at "Connecting to the table..." for good, with no message and no retry (the QA run on a 1.2 Mbit/s
// line with 2 % of requests lost: one of 349 requests, /dealer-hand-occlusion.js, and the table never came).
//
// This classic script runs before the modules and listens for a module that fails to load (an error event at a
// <script type="module">; a failed import inside the graph fires it at the entry that needs it). Then:
//   - the page is loaded again after a short pause, at most twice in two minutes (sessionStorage);
//   - after that, or where sessionStorage is not there, a small notice with a Retry button is shown instead.
// A module that loads is never touched; a page whose modules all came does nothing here.
(() => {
  if (globalThis.__moduleRetry) return; globalThis.__moduleRetry = true;
  const KEY = 'moduleRetry', MAX = 2, WINDOW_MS = 120000, WAIT_MS = 1200;
  let handled = false;
  const tries = () => { try { const t = JSON.parse(sessionStorage.getItem(KEY) || '[]'); return Array.isArray(t) ? t.filter((x) => Date.now() - x < WINDOW_MS) : []; } catch { return null; } };
  const note = () => {
    if (document.getElementById('moduleRetry')) return;
    const box = document.createElement('div');
    box.id = 'moduleRetry'; box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;left:50%;top:clamp(10px,2.2vh,22px);transform:translateX(-50%);z-index:9000;display:flex;align-items:center;gap:12px;max-width:min(460px,92vw);padding:10px 12px 10px 16px;border-radius:999px;background:rgba(14,16,20,.94);color:#fff;border:1px solid rgba(255,255,255,.14);box-shadow:0 6px 24px rgba(0,0,0,.35);font:500 14px/1.25 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
    // SV2-885 part 6: this runs before texter.js can load, so its two lines carry their own Swedish (?lang=sv)
    const sv = /[?&]lang=sv(&|$)/.test(String(globalThis.location?.search ?? ''));
    const text = document.createElement('span'); text.textContent = sv ? 'Anslutningen bröts medan bordet laddades.' : 'The connection dropped while the table was loading.';
    const button = document.createElement('button'); button.type = 'button'; button.textContent = sv ? 'Försök igen' : 'Retry';
    button.style.cssText = 'all:unset;cursor:pointer;padding:7px 14px;border-radius:999px;background:#d6ff3a;color:#0b0c0e;font-weight:700';
    button.addEventListener('click', () => location.reload());
    box.append(text, button);
    (document.body || document.documentElement).append(box);
  };
  addEventListener('error', (e) => {
    const s = e.target;
    if (handled || !s || s.tagName !== 'SCRIPT' || s.type !== 'module') return;
    handled = true;
    const t = tries();
    try { globalThis.__logEv?.('error', { what: 'module did not load', src: String(s.src || '').split('/').pop().slice(0, 60), retry: t ? t.length : -1 }); } catch {}
    if (t && t.length < MAX) {
      try { sessionStorage.setItem(KEY, JSON.stringify([...t, Date.now()])); } catch {}
      setTimeout(() => location.reload(), WAIT_MS);
    } else if (document.readyState === 'loading') addEventListener('DOMContentLoaded', note, { once: true });
    else note();
  }, true);
})();
