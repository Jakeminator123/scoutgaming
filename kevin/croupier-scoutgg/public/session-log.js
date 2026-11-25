// Kevin 23 Nov ("jag vill se sessions som du monitorar så vi kan se vad som händer medans jag spelar ... så ser du vad jag
// ser medans jag testar"): the page tells the local server what is on screen as it happens (server/session-log.mjs keeps
// it, public/sessionlog.html shows it live). Started by app.js only where the server says SESSION_LOG (a local game).
// It only looks: the dealer video on screen, the status line, the loading screen, the lip layer's own counters
// (dealer-layer.js lipDebug) and the browser's error and long-task reports. Nothing in the game reads it.
//   open     the table was opened (browser, size, layout)
//   status   the table's status line changed ("Paow delar ut", "Din tur …")
//   clip     another dealer clip came on screen
//   still    she stood still 0.4 s or more (no new video frame): how long, on which clip, the status then, speaking or not,
//            and deal: in the middle of a deal or a move the player asked for
//   stillnow the same while it is still going on, said once after 1.5 s
//   lip      every 2 s she speaks: frames drawn, frames that got their mouth (hits), frames in a pause of the line (paus),
//            frames whose mouth is missing (saknas, with why), patches borrowed from another frame (offs)
//   frame    every 2 s a clip plays: video frames uploaded (bilder) and dropped (tapp), lead = the mouth's frame minus the frame
//            on screen (0 is right; with vf, exact video frames, picture and mouth are the same frame and +1 is no fault),
//            kort = per deal take [frames whose card was followed by its track, cut out at rest, neither], rect = the most px the mouth's box was from the box the worker cut the patch from
//   jank     the page was blocked 120 ms or more · fps: the page paints under 45 frames a second
//   loading  the loading screen came up or went · visible: the tab was hidden or shown · click · error
export function startSessionLog({ session = '', dealerId = '' } = {}) {
  if (globalThis.__sessionLog) return; globalThis.__sessionLog = true;
  const q = [], wall0 = Date.now(), p0 = performance.now();
  const now = () => Math.round(wall0 + performance.now() - p0);
  const lay = () => (document.documentElement.classList.contains('desk') ? 'dator' : 'mobil');
  let who = '????'; try { who = sessionStorage.getItem('sl-who') ?? Math.random().toString(36).slice(2, 6); sessionStorage.setItem('sl-who', who); } catch {}
  const ev = (k, d = {}) => { if (q.length < 600) q.push({ t: now(), k, ...d }); };
  globalThis.__logEv = ev;   // for the few events the page's own code reports (app.js: back in phase after the table was hidden)
  const send = () => {
    if (!q.length) return;
    const body = JSON.stringify({ s: session, d: dealerId, lay: lay(), who, ev: q.splice(0) });
    try { if (!navigator.sendBeacon?.('/api/sessionlog', body)) fetch('/api/sessionlog', { method: 'POST', body, keepalive: true }).catch(() => {}); } catch {}
  };
  setInterval(send, 1000); addEventListener('pagehide', send);

  // Kevin 23 Nov: a fix in the page's code (her voice gone for the rest of a visit) reached his Klippstudio pane only after a
  // reload he had no button for and did not know was needed: three rounds played on a page that could not speak. A local
  // page now reloads itself when the page's code on the server is newer than what it loaded: at once when it is hidden,
  // else between rounds (the betting texts, or nobody's turn for two minutes), and never twice within 20 s.
  let loaded = null, newer = 0;
  const between = () => /^(Choose a chip|Place your bets|Round complete|You left the table|Välj en marker|Lägg dina insatser|Rundan är klar|Du lämnade bordet)/.test(document.querySelector('#gameStatus')?.textContent?.trim() ?? '');
  setInterval(async () => {
    try {
      const v = (await (await fetch('/api/pagecode', { cache: 'no-store' })).json()).v;
      if (!v) return;
      if (loaded === null) { loaded = v; return; }
      if (v === loaded) { newer = 0; return; }
      newer ||= now();
      let last = 0; try { last = Number(sessionStorage.getItem('sl-reloaded')) || 0; } catch {}
      if (Date.now() - last < 20000) return;
      if (document.hidden || between() || (now() - newer > 120000 && !/Din tur|Your turn/.test(document.querySelector('#gameStatus')?.textContent ?? ''))) {
        ev('reload', { from: loaded, to: v }); send();
        try { sessionStorage.setItem('sl-reloaded', String(Date.now())); } catch {}
        setTimeout(() => location.reload(), 150);
      }
    } catch {}
  }, 5000);

  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /AppleWebKit/.test(ua) ? 'WebKit (Klippstudio)' : 'annan';
  ev('open', { browser, w: innerWidth, h: innerHeight, dpr: +(devicePixelRatio || 1).toFixed(2), frame: self !== top });
  document.addEventListener('visibilitychange', () => ev('visible', { on: !document.hidden }));

  // errors: a script error, a rejected promise, a clip or picture that would not load
  addEventListener('error', (e) => {
    const el = e.target;
    if (el && el !== window && el.tagName) ev('error', { what: 'kunde inte ladda', el: el.tagName.toLowerCase(), src: String(el.dataset?.source || el.currentSrc || el.src || '').split('?')[0].slice(-90), code: el.error?.code ?? null });
    else ev('error', { what: String(e.message ?? e).slice(0, 200), src: String(e.filename ?? '').split('/').pop(), line: e.lineno ?? null });
  }, true);
  addEventListener('unhandledrejection', (e) => ev('error', { what: 'promise: ' + String(e.reason?.message ?? e.reason).slice(0, 200) }));

  // what the player pressed
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button, [data-action], g.main-bet, g.side-bet');
    if (!b) return;
    const what = String(b.id || b.dataset?.action || b.getAttribute?.('class') || b.textContent || '').trim().slice(0, 40);
    ev('click', { what });
    // a deal or a move was asked for: until the turn or the round's end is said, a standstill is one in the middle of dealing
    if (b.id === 'dealNow' || b.dataset?.action) dealUntil = now() + 15000;
  }, true);
  let dealUntil = 0;

  // the page itself: blocked main thread, frames painted per second
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.duration >= 120) ev('jank', { ms: Math.round(e.duration) }); }).observe({ entryTypes: ['longtask'] }); } catch {}
  let painted = 0, fpsAt = performance.now(), fpsSaid = null;
  const raf = () => { painted++; requestAnimationFrame(raf); }; requestAnimationFrame(raf);

  // the dealer on screen, the status line, the loading screen: looked at ten times a second
  const nameOf = (v) => String(v.dataset.source || v.currentSrc || '').split('?')[0].split('/').slice(-2).join('/').replace(/\.mp4$/, '') || '?';
  let last = null, still = null, status = '', loading = null, lipSeen = 0, speakingUntil = 0;
  setInterval(() => {
    const t = now();
    const st = document.querySelector('#gameStatus')?.textContent?.trim().slice(0, 80) ?? '';
    if (st !== status) { status = st; ev('status', { text: st }); if (/tur\b|turn|klar|complete|Välj|Place|insats/i.test(st)) dealUntil = 0; }
    const g = document.querySelector('#gpuGrind'), on = Boolean(g && !g.classList.contains('klar'));
    if (on !== loading) { if (loading !== null || on) ev('loading', { on, lage: g?.dataset.lage ?? null }); loading = on; }
    const L = globalThis.__lip;
    if (L && L.frames !== lipSeen) { lipSeen = L.frames; speakingUntil = t + 400; }
    const speaking = t < speakingUntil;
    const v = [...document.querySelectorAll('video')].find((x) => x.classList.contains('on')) ?? null;
    const clip = v ? nameOf(v) : 'stillbild', ct = v ? v.currentTime : -1;
    if (document.hidden) { last = null; still = null; return; }   // a hidden tab plays nothing: not a standstill
    if (!last || clip !== last.clip) ev('clip', { clip, at: +Math.max(0, ct).toFixed(2), ...(v && Math.abs(v.playbackRate - 1) > .01 ? { rate: +v.playbackRate.toFixed(2) } : {}) });
    const moved = !last || clip !== last.clip || ct !== last.ct;
    if (!moved && !still) still = { t: last.t, status, speaking, deal: t < dealUntil, told: false };
    if (still && speaking) still.speaking = true;
    const facts = () => ({ clip: last.clip, at: +Math.max(0, last.ct).toFixed(2), status: still.status, speaking: still.speaking, deal: still.deal, ended: last.ended });
    if (still && !moved && !still.told && t - still.t >= 1500) { still.told = true; ev('stillnow', { ms: t - still.t, ...facts() }); }
    if (still && moved) { if (t - still.t >= 400) ev('still', { ms: t - still.t, ...facts() }); still = null; }
    last = { clip, ct, t, ended: v ? v.ended : false };
  }, 100);

  // every 2 s while a clip plays: frames drawn and dropped, the mouth's frame against the frame on screen, the card's track,
  // the mouth's box against the worker's own
  let fp = { bilder: 0, n: 0, rectN: 0, lead: {}, drop: new WeakMap() };
  setInterval(() => {
    const L = globalThis.__lip, q = L?.ritat; if (!L || !q || document.hidden) return;
    const bilder = (L.bilder ?? 0) - fp.bilder; if (!bilder) return;
    const v = [...document.querySelectorAll('video')].find((x) => x.classList.contains('on')) ?? null;
    let tapp = 0; try { if (v?.getVideoPlaybackQuality) { const d = v.getVideoPlaybackQuality().droppedVideoFrames, was = fp.drop.get(v); if (was && was.src === v.currentSrc) tapp = Math.max(0, d - was.d); fp.drop.set(v, { src: v.currentSrc, d }); } } catch {}
    const lead = {}; for (const [k, c] of Object.entries(L.lead ?? {})) { const d = c - (fp.lead[k] ?? 0); if (d) lead[k] = d; }
    // per take since the last report, as "followed by its track/cut out at rest/neither" (the server keeps short strings, not lists)
    const kort = Object.fromEntries(Object.entries(q.kort).map(([take, c]) => [take, c.join('/')])); q.kort = {};
    ev('frame', { clip: v ? nameOf(v) : 'stillbild', bilder, ritat: q.n - fp.n, vf: Boolean(L.vf), ...(tapp ? { tapp } : {}), ...(Object.keys(lead).length ? { lead } : {}),
      ...(Object.keys(kort).length ? { kort } : {}), ...(q.rectN - fp.rectN ? { rect: q.rect, rectN: q.rectN - fp.rectN } : {}) });
    fp = { bilder: L.bilder ?? 0, n: q.n, rectN: q.rectN, lead: { ...(L.lead ?? {}) }, drop: fp.drop }; q.rect = 0;
  }, 2000);
  // every 2 s: the lip sync while she speaks, and the page's frame rate when it is low
  let lp = { frames: 0, hits: 0, offs: {}, paus: 0, saknas: 0 };
  setInterval(() => {
    const n = performance.now(), fps = Math.round(painted * 1000 / (n - fpsAt)); painted = 0; fpsAt = n;
    if (!document.hidden) { const low = fps < 45 ? Math.round(fps / 5) * 5 : null; if (low !== fpsSaid) { fpsSaid = low; ev('fps', { fps, low: low !== null }); } }
    const L = globalThis.__lip;
    if (!L || L.frames === lp.frames) return;
    const offs = {};
    for (const [k, c] of Object.entries(L.offs ?? {})) { const d = c - (lp.offs[k] ?? 0); if (d && k !== '0' && k !== 'vila') offs[k] = d; }
    // paus: frames in a pause of the line (no mouth on purpose); saknas: frames that should have had a mouth and had none
    const pausNow = (L.paus ?? 0) + (L.silent ?? 0), saknasNow = (L.saknas ?? 0) + (L.misses?.length ?? 0), why = (L.saknade ?? []).splice(0, 6).slice(0, 3);
    ev('lip', { frames: L.frames - lp.frames, hits: L.hits - lp.hits, paus: pausNow - lp.paus, saknas: saknasNow - lp.saknas, ...(Object.keys(offs).length ? { offs } : {}), ...(why.length ? { why } : {}) });
    lp = { frames: L.frames, hits: L.hits, offs: { ...(L.offs ?? {}) }, paus: pausNow, saknas: saknasNow };
  }, 2000);
}
