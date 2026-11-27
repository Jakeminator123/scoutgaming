// TEST BUTTON, made to be removed (Kevin 27 Nov 2026: "add a button we simply can remove with lipsync on off and show the
// tracking with pink like yesterady"). On the table, for looking at the lip sync while testing:
//   LIP SYNC on / off   the generated mouth is drawn or left out (the dealer's sound and everything else go on)
//   TRACKING off / on   the tracked place of the mouth in colour: green while it is only followed, pink while the
//                       generated mouth is drawn in it (yesterday's ?lipshow=1)
//   MISSED              this visit's mouth misses, as the mouth-miss log has them (public/lip-miss.js, server/lip-miss.mjs):
//                       frames drawn without their mouth (and the longest gap), and lines the worker gave no mouth or a
//                       late one at this table since the page opened. Red when anything is there; "0" is what a demo wants.
// The two switches set globalThis.LIP_TEST = { show, off }, which public/dealer-layer.js reads on every frame, so nothing
// reloads. Every page load starts as the game is (lip sync on, tracking hidden) unless the address says ?lipshow=1 / ?lipsync=0.
// Shown on this machine only (localhost / 127.0.0.1), or anywhere with ?liptest=1; never with ?liptest=0.
//
// TO REMOVE: delete the one line  <script src="/lip-test-button.js"></script>  in public/index.html (and this file).
(() => {
  const q = location.search;
  const here = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) || /[?&]liptest=1\b/.test(q);
  if (!here || /[?&]liptest=0\b/.test(q) || globalThis.LIP_TEST) return;
  const state = globalThis.LIP_TEST = { show: /[?&]lipshow=1\b/.test(q), off: /[?&]lipsync=0\b/.test(q) };
  const params = new URLSearchParams(q), table = params.get('session') || params.get('table') || '', opened = Date.now();
  const box = document.createElement('div');
  box.id = 'lipTest';
  box.style.cssText = 'position:fixed;left:8px;top:38%;z-index:2147483000;display:flex;flex-direction:column;gap:5px;font:600 11px/1 system-ui,-apple-system,Segoe UI,sans-serif;letter-spacing:.02em;user-select:none;-webkit-user-select:none';
  const look = 'box-sizing:border-box;min-width:112px;padding:7px 9px;border-radius:9px;border:1px solid #ffffff38;color:#fff;text-align:left;white-space:nowrap;box-shadow:0 2px 10px #0008';
  const button = (key) => {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.lipTest = key;
    b.style.cssText = 'all:unset;cursor:pointer;' + look;
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); state[key] = !state[key]; paint(); });
    box.append(b); return b;
  };
  const lip = button('off'), track = button('show');
  const missed = document.createElement('div');
  missed.dataset.lipTest = 'missed'; missed.style.cssText = look;
  box.append(missed);
  function paint() {
    lip.textContent = state.off ? 'LIP SYNC  OFF' : 'LIP SYNC  ON';
    lip.style.background = state.off ? '#b3261ee6' : '#101214cc';
    lip.setAttribute('aria-pressed', String(!state.off));
    track.textContent = state.show ? 'TRACKING  ON' : 'TRACKING  OFF';
    track.style.background = state.show ? '#ff33d9e6' : '#101214cc';
    track.setAttribute('aria-pressed', String(state.show));
  }
  paint();
  // the server's own entries for this table since the page opened: lines without a mouth, late mouths (GET /api/lipmiss,
  // the local game only; anywhere else it answers nothing and only the page's own count shows)
  let lines = 0, late = 0;
  const ask = async () => {
    try {
      const r = await fetch('/api/lipmiss', { cache: 'no-store' }); if (!r.ok) return;
      const j = await r.json(), mine = (j.last ?? []).filter((e) => e.source === 'server' && e.table === table && Date.parse(e.time) >= opened);
      lines = mine.filter((e) => e.kind === 'no-mouth').length; late = mine.filter((e) => e.kind === 'late').length;
    } catch {}
  };
  const count = () => {
    const t = globalThis.__lipMissTotal, n = t?.miss ?? 0, far = t?.far ?? 0, drift = t?.driftPx ?? 0;
    const parts = [];
    if (n) parts.push(`${n} fr · ${((t.gapMs ?? 0) / 1000).toFixed(1)} s`);
    if (lines) parts.push(`${lines} line${lines > 1 ? 's' : ''}`);
    if (late) parts.push(`${late} late`);
    if (far) parts.push(`${far} borrowed`);
    if (drift >= 3) parts.push(`${Math.round(drift)} px off`);
    missed.textContent = `MISSED  ${parts.length ? parts.join(' · ') : '0'}`;
    missed.style.background = parts.length ? '#b3261ee6' : '#101214cc';
  };
  count(); setInterval(count, 500); setInterval(ask, 3000); ask();
  const mount = () => document.body.append(box);
  if (document.readyState === 'complete') mount(); else addEventListener('load', mount, { once: true });
})();
