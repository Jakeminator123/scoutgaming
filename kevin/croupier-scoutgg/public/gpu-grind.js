import { GRANS, measureLine } from "./net-probe.js";
// The loading screen waits for the GPU (Emil 11 Nov: "a loading screen like the roulette's, so the game does not open
// unless there is a warm GPU that works": beta testers should never test the table without one and report faults that
// are not there with a good GPU). The same screen and rules as the roulette's (roulette/js/grind.mjs):
//   - The page asks the server (GET /api/lip/gpu) every 2.5 s; with warm=1 the table orders its lip-sync worker at once
//     (server: one session per table, three tables per worker, a warm worker first), parallel with the clips loading.
//   - The screen goes when the server says redo: a connected worker measured at >= 30 frames/s that knows the dealer's
//     idle takes. The bar runs toward its end while one waits and never stands still.
//   - At the table the page keeps asking (without ordering). A worker gone for more than 4 s brings the screen back until
//     a new one is approved; after 5 min without anything done by the player it says the game was closed for inactivity,
//     with Restart (a forgotten tab never keeps a GPU rented).
//   - No moving lip sync on this server (production, local: av) or ?grind=0: the game opens as before.
//   - The line (Emil 19 Nov: "if the internet is too poor to see the animations and the lip sync, one should not get
//     into the game"; a prospect on a poor line saw cards laid with no dealer motion): the screen waits for the table's
//     first clips (no longer opening without them after 20 s) and then measures the line (net-probe.js; app.js fetches
//     the rest of the clips only after it, so nothing else is on the line). Speed, ping and loss (SV2-898,
//     the limits in net-probe.js GRANS): block = the table does not open, the screen says so with Measure again; warn =
//     it opens with a notice at the top of the table (20 s, or closed by hand); a server can send other limits, or a
//     notice only (g.nat of /api/lip/gpu). Each measure is told to the server (GET /api/netcheck: one anonymous line). No clip is fetched while it is measured (tyst). Emil 26 Nov: the line is measured
//     first, once the page itself is in, before any clip; then every clip the table can play comes down (app.js), and
//     the table opens only when all are down: a line too weak for the gate downloads nothing. ?net=0 skips it (QA), ?net=<n> sets another limit; a server without the probe, or a probe
//     that fails, opens as before (never a screen that stays up over our own measure).
const STYLE = `
#gpuGrind{--ld-accent:#e6c88a;position:fixed;inset:0;z-index:9000;display:grid;place-items:center;overflow:hidden;background:#0c0d0f;transition:opacity .6s;font-family:Inter,Figtree,system-ui,sans-serif;color:#f5f3ee}
#gpuGrind.klar{opacity:0;pointer-events:none}
#gpuGrind .ld-bg{position:absolute;inset:-48px;background:center/cover no-repeat;opacity:0;transition:opacity .5s}
#gpuGrind .ld-bg.syns{opacity:1}
#gpuGrind[data-bg="room"] .ld-bg,#gpuGrind[data-bg="dealer"] .ld-bg{filter:blur(18px) brightness(.58) saturate(.95)}
#gpuGrind .ld-face{display:block;width:92px;height:92px;margin:0 auto 18px;border-radius:50%;object-fit:cover;box-shadow:0 0 0 2px var(--ld-accent),0 10px 30px rgba(0,0,0,.45)}
#gpuGrind[data-bg="room"]::after,#gpuGrind[data-bg="dealer"]::after{content:"";position:absolute;inset:0;background:radial-gradient(ellipse at 50% 46%,rgba(8,9,11,.1),rgba(8,9,11,.62) 80%);pointer-events:none}
#gpuGrind[data-bg="dark"]{background:radial-gradient(ellipse at 50% 40%,#1c1d21,#0b0c0e 72%)}
#gpuGrind[data-bg="green"]{background:radial-gradient(ellipse at 50% 40%,#16352a,#06110c 72%)}
#gpuGrind .inne{position:relative;z-index:1;text-align:center;padding:24px;opacity:0;transition:opacity .3s}
#gpuGrind.stil .inne{opacity:1}
#gpuGrind .ld-mark{display:flex;align-items:center;justify-content:center;gap:9px;margin:0 auto 34px;font:600 22px Sora,'Space Grotesk',Inter,sans-serif;letter-spacing:-.03em;color:#f5f3ee}
#gpuGrind .ld-mark img{width:30px;height:30px}
#gpuGrind .ld-mark img.egen{width:auto;height:auto;max-width:min(240px,60vw);max-height:76px;object-fit:contain}
#gpuGrind .over{font:600 11px Inter,sans-serif;letter-spacing:.22em;text-transform:uppercase;color:var(--ld-accent);margin-bottom:12px}
#gpuGrind .logo{font:600 clamp(24px,6.6vw,34px) Inter,sans-serif;letter-spacing:-.01em;line-height:1.15}
#gpuGrind .logo b{color:var(--ld-accent);font-weight:inherit}
#gpuGrind .stapel{width:min(220px,56vw);height:2px;margin:30px auto 12px;background:rgba(245,243,238,.14);border-radius:2px;overflow:hidden}
#gpuGrind .stapel i{display:block;height:100%;width:0;background:var(--ld-accent);transition:width .3s}
#gpuGrind .info{max-width:min(440px,84vw);margin:16px auto 0;font-size:13px;line-height:1.55;color:rgba(245,243,238,.76)}
#gpuGrind .txt{font-size:11px;letter-spacing:.24em;text-transform:uppercase;color:rgba(245,243,238,.58)}
#gpuGrind[data-lage="inaktiv"] .stapel,#gpuGrind[data-lage="nat"] .stapel{opacity:.4}
#gpuGrind .sitt{margin-top:24px;padding:11px 26px;border:1px solid var(--ld-accent);border-radius:999px;background:none;color:var(--ld-accent);font:600 12px Inter,sans-serif;letter-spacing:.2em;text-transform:uppercase;cursor:pointer}
#gpuGrind [hidden]{display:none!important}
#natVarning{position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:8900;width:max-content;max-width:min(520px,92vw);display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:10px;background:rgba(20,16,8,.93);border:1px solid #e6c88a;color:#f4efe4;font:13px/1.45 Figtree,Inter,system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.45)}
#natVarning button{background:none;border:0;color:#e6c88a;font-size:20px;line-height:1;cursor:pointer;padding:0 2px}`;

export function startGpuGrind({ dealerId, dealerName = "", session = "", mediaKlar = () => true, mediaAndel = () => 0, tyst = null, matLinje = measureLine }) {
  if (new URLSearchParams(location.search).get("grind") === "0") return { oppet: () => true, linje: Promise.resolve() };
  const st = document.createElement("style"); st.textContent = STYLE; document.head.append(st);
  const el = document.createElement("div"); el.id = "gpuGrind"; el.dataset.lage = "laddar";
  // SV2-872 (18 Nov): a Swedish table (lang=sv) shows the screen in Swedish; 'Blackjack · <dealer>' stays (a name)
  // Kevin 24 Nov: never Swedish at the live-casino dealers' tables (texter.js NO_SWEDISH)
  const SV = new URLSearchParams(location.search).get("lang") === "sv" && !["skorpionlive", "betssondam"].includes(new URLSearchParams(location.search).get("dealer"));
  const T = SV ? { over: "Live-blackjack · AI-dealer", laddar: "Laddar", omstart: "Starta om", inaktiv: "Spelet stängdes på grund av inaktivitet", stangd: "Sessionen avslutad",
    gpuFel: "Ingen GPU är ledig för dealern just nu. Vi försöker igen av oss själva, det kan ta några minuter.",
    natOver: "För svag anslutning", stang: "Stäng", natTxt: "Din anslutning räcker inte för live-dealern", igen: "Mät igen",
    natInfo: (m, g) => `${m == null ? "Dealerns video hann inte laddas." : `Uppmätt: ${VARDEN(m)}.`} Live-dealern behöver minst ${g.mbit} Mbit/s, ping under ${g.rtt} ms och högst ${g.loss} % tapp. Prova ett annat nätverk, gå närmare din wifi-router eller stäng av VPN, och mät igen.`,
    varning: (m) => `Svag anslutning (${VARDEN(m)}): dealerns video kan hacka. Stäng andra strömmar, gå närmare din wifi-router eller byt nätverk.` }
    : { over: "Live blackjack · AI dealer", laddar: "Loading", omstart: "Restart", inaktiv: "The game was closed due to inactivity", stangd: "Session closed",
      gpuFel: "No GPU is free for the dealer right now. We keep trying on our own; this can take a few minutes.",
      natOver: "Connection too weak", stang: "Close", natTxt: "Your connection is not enough for the live dealer", igen: "Measure again",
      natInfo: (m, g) => `${m == null ? "The dealer\u2019s video did not finish loading." : `Measured: ${VARDEN(m)}.`} The live dealer needs at least ${g.mbit} Mbit/s, a ping under ${g.rtt} ms and at most ${g.loss} % loss. Try another network, move closer to your Wi-Fi router or turn off VPN, then measure again.`,
      varning: (m) => `Weak connection (${VARDEN(m)}): the dealer\u2019s video may stutter. Close other streams, move closer to your Wi-Fi router or switch network.` };
  // what was measured, as the player reads it: "2.4 Mbit/s, ping 180 ms" (loss only when there was any)
  const VARDEN = (m) => [m.mbit != null ? `${m.mbit >= 100 ? "100+" : m.mbit.toFixed(1)} Mbit/s` : null, m.rtt != null ? `ping ${m.rtt} ms` : null, m.loss ? `${SV ? "tapp" : "loss"} ${m.loss} %` : null].filter(Boolean).join(", ");
  el.innerHTML = `<div class="ld-bg" aria-hidden="true"></div><div class="inne"><div class="ld-mark"><img src="/brand/scout-mark.svg" alt=""><span>scout/gaming</span></div><img class="ld-face" alt="" hidden><div class="over">${T.over}</div>` +
    `<div class="logo">Blackjack <b>·</b> <span class="namn"></span></div><div class="stapel"><i></i></div><div class="txt">${T.laddar}</div>` +
    '<p class="info" hidden></p>' +
    `<button class="sitt" type="button" hidden>${T.omstart}</button></div>`;
  el.querySelector(".namn").textContent = dealerName;
  // Kevin 18 Nov (test mode): while the GPU is being warmed up, and only then, the screen says so (Swedish on a Swedish table)
  const info = el.querySelector(".info");
  const GPU_INFO = SV ? "Testläge: Vi värmer upp våra GPU:er. Det kan ta lite längre tid." : "Test mode: We\u2019re warming up our GPUs. This may take a little longer.";
  info.textContent = GPU_INFO;
  const gpuVantar = (on) => { info.hidden = !on; };
  document.body.append(el);
  const bar = el.querySelector(".stapel i"), txt = el.querySelector(".txt"), knapp = el.querySelector(".sitt"), over = el.querySelector(".over");
  let lage = "laddar", vantaFran = performance.now(), borta = null, senast = Date.now(), timer = null, fraga = null;
  const INAKTIV_MS = 5 * 60_000, BORTA_MS = 4000;
  const natQ = new URLSearchParams(location.search).get("net");
  const natPa = natQ !== "0", natEgen = Number(natQ) > 0 ? { mbit: Number(natQ) } : {};   // ?net=<n>: another block limit for the speed (QA)
  let grans = { block: { ...GRANS.block, ...natEgen }, warn: { ...GRANS.warn } }, blockera = true;
  // the server's say (g.nat of /api/lip/gpu): other limits, and blockera false = a notice only, never a closed table
  const natServer = (n) => { if (!n) return; if (n.blockera === false) blockera = false; if (n.grans) grans = { block: { ...grans.block, ...n.grans.block, ...natEgen }, warn: { ...grans.warn, ...n.grans.warn } }; };
  const nat = { status: natPa ? "ej" : "ok", m: null, varning: null };   // ej | mater | ok | trog
  let linjeKlar; const linje = new Promise((ok) => { linjeKlar = ok; });   // app.js fetches the rest of the clips after it
  if (!natPa) linjeKlar();
  let redoVid = 0;   // when the GPU was approved while the screen still waited for the clips
  for (const ev of ["pointerdown", "keydown", "touchstart"]) document.addEventListener(ev, () => { senast = Date.now(); }, { passive: true, capture: true });

  // Kevin 22 Nov ("jag vill kunna fixa loading skärmen också, de är fult"): the table's own screen from Klippstudio's Bord
  // panel (server/studio-tables.mjs loadingOf): its room or its dealer behind it, or dark, or the old green; the scout/gaming
  // mark, the table's own logo or none; an accent; two lines of text. A table without one: its room and the mark.
  const Q = new URLSearchParams(location.search), ROOMS = ["darkhall", "mahogany", "golden", "azure"];
  let overText = T.over;
  const stil = (L = {}, t = {}) => {
    const bg = ["room", "dealer", "dark", "green"].includes(L.bg) ? L.bg : "room";
    el.dataset.bg = bg;
    el.style.setProperty("--ld-accent", /^#[0-9a-f]{6}$/i.test(L.accent ?? "") ? L.accent : "#e6c88a");
    const room = ROOMS.includes(t.room) ? t.room : ROOMS.includes(Q.get("room")) ? Q.get("room") : "darkhall";
    const lager = el.querySelector(".ld-bg"), bilder = bg === "room" || bg === "dealer" ? [`/media/dealers/rooms-v2/${room}.webp`] : [];
    // the dealer: his portrait (media/dealers/faces) above the lines, the room behind him; none where he has no portrait
    const face = el.querySelector(".ld-face");
    face.hidden = true; face.onload = face.onerror = null;
    if (bg === "dealer") { face.onload = () => { face.hidden = false; }; face.onerror = () => { face.hidden = true; }; face.src = `/media/dealers/faces/${dealerId}.jpg`; }
    lager.classList.remove("syns"); lager.style.backgroundImage = "";
    const prova = (i) => { if (i >= bilder.length) return; const im = new Image();
      im.onload = () => { lager.style.backgroundImage = `url("${bilder[i]}")`; lager.classList.add("syns"); }; im.onerror = () => prova(i + 1); im.src = bilder[i]; };
    prova(0);
    const mark = el.querySelector(".ld-mark");
    mark.hidden = L.logo === "none";
    if (L.logo === "table" && /^data:image\/(png|jpeg|webp);base64,/.test(t.logo ?? "")) { const im = new Image(); im.className = "egen"; im.alt = ""; im.src = t.logo; mark.replaceChildren(im); }
    if (L.title) el.querySelector(".logo").textContent = L.title;
    overText = L.sub || T.over; if (lage === "laddar") over.textContent = overText;
    el.classList.add("stil");
  };
  const slug = Q.get("table");
  if (slug && /^[a-z0-9_-]{1,40}$/.test(slug)) {
    let stilad = false;
    fetch(`/api/studio/table?slug=${encodeURIComponent(slug)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null))
      .then((t) => { if (t?.loading || !stilad) { stilad = true; stil(t?.loading ?? {}, t ?? {}); } }).catch(() => { if (!stilad) { stilad = true; stil(); } });
    setTimeout(() => { if (!stilad) { stilad = true; stil(); } }, 350);   // never a blank screen past a slow answer
  } else stil();
  // Kevin 22 Nov (Klippstudio's "Visa laddningsskärmen"): ?grind=visa keeps the screen up 6 s, however soon the table is ready
  const visaTill = Q.get("grind") === "visa" ? performance.now() + 6000 : 0;
  let senare = 0;
  const vanta = (f) => { const ms = visaTill - performance.now(); if (ms <= 0) return false; senare ||= setTimeout(() => { senare = 0; f(); }, ms); return true; };
  const visa = (nytt) => {
    lage = nytt; el.dataset.lage = nytt; el.classList.remove("klar"); info && (info.hidden = true);
    if (nytt === "laddar") { vantaFran = performance.now(); redoVid = 0; txt.textContent = T.laddar; over.textContent = overText; knapp.hidden = true; knapp.textContent = T.omstart; info.textContent = GPU_INFO; }
    else if (nytt === "nat") { txt.textContent = T.natTxt; over.textContent = T.natOver; knapp.textContent = T.igen; knapp.hidden = false; bar.style.width = "0"; info.textContent = T.natInfo(nat.m, grans.block); info.hidden = false; }
    else { txt.textContent = T.inaktiv; over.textContent = T.stangd; knapp.hidden = false; bar.style.width = "0"; }
  };
  // oppet (Emil 13 Nov): the screen is gone and the table is what the player sees (0.8 s after it began to fade, its
  // fade is 0.6 s); app.js tells the server so, and the dealer's welcome waits for it
  let oppnad = 0, borttagen = false;
  // a line between the limits: the table opens with a notice at its top (once a visit; gone after 20 s or by its ×)
  let varnad = false;
  const varna = () => {
    if (varnad || !nat.varning) return;
    varnad = true;
    const b = document.createElement("div"); b.id = "natVarning"; b.setAttribute("role", "status");
    b.innerHTML = '<span></span><button type="button">\u00d7</button>'; b.querySelector("button").setAttribute("aria-label", T.stang); b.querySelector("span").textContent = T.varning(nat.varning);
    b.querySelector("button").addEventListener("click", () => b.remove()); setTimeout(() => b.remove(), 20_000);
    document.body.append(b);
  };
  const stang = () => { if (vanta(stang)) return; if (lage !== "spel") oppnad = performance.now(); lage = "spel"; el.classList.add("klar"); borta = null; varna(); };
  const av = () => { if (vanta(av)) return; borttagen = true; clearInterval(timer); clearInterval(stapelTimer); clearInterval(natTimer); linjeKlar(); el.remove(); st.remove(); };
  knapp.addEventListener("click", () => { senast = Date.now(); if (nat.status === "trog") nat.status = "ej"; visa("laddar"); fraga?.(); });
  // the line: measured when the first clips are down, or when they are not down in time
  // (data-linje / data-mbit on the screen: what the measure said, for QA)
  const natVisa = (m) => { el.dataset.linje = nat.status; if (m) { el.dataset.utfall = m.utfall ?? ""; for (const k of ["mbit", "rtt", "loss"]) if (m[k] != null) el.dataset[k] = String(m[k]); } };
  const natOk = (m) => { nat.status = "ok"; nat.varning = m && m.utfall && m.utfall !== "ok" ? m : null; natVisa(m); linjeKlar(); };
  const natTrog = (m, visad) => { nat.status = "trog"; nat.m = visad; natVisa(m); if (lage === "laddar") visa("nat"); };
  const rapport = (m) => { try { fetch(`/api/netcheck?${new URLSearchParams({ mbit: m.mbit ?? "", rtt: m.rtt ?? "", loss: m.loss ?? "", utfall: m.utfall ?? "", dealer: dealerId })}`, { cache: "no-store" }).catch(() => {}); } catch {} };
  const natTimer = setInterval(() => {
    if (lage !== "laddar" || nat.status !== "ej") return;
    // Emil 26 Nov: measured first, once the page's own files are in, before any clip (app.js prepareMedia waits for it):
    // the measure has the line to itself, and a line too weak for the gate is told so at once instead of after the download
    if (document.readyState !== "complete") return;
    nat.status = "mater";
    // tyst (app.js, video-buffer.js quiet): no clip is fetched while the line is measured; where the line could not be
    // made quiet in time the number is too low to show (null)
    Promise.resolve().then(() => tyst?.()).catch(() => null).then((slapp) => matLinje({ grans }).finally(() => slapp?.())
      .then((m) => { rapport(m); return m.utfall === "block" && blockera ? natTrog(m, slapp?.clean === false ? null : m) : natOk(m); })).catch(() => natOk(null));
  }, 400);

  // the bar: toward its end while one waits (never still, never full until it is done)
  // Emil 26 Nov: while the table's media comes down, the bar is how much of it is down, and the text says so in per cent
  let visadAndel = 0;
  const stapelTimer = setInterval(() => {
    if (lage !== "laddar") return;
    // never backwards: the voices' count joins the total a moment after the clips' (1 % then 0 % on a slow line)
    const t = (performance.now() - vantaFran) / 1000, a = visadAndel = Math.max(visadAndel, Math.min(1, Math.max(0, Number(mediaAndel()) || 0)));
    bar.style.width = `${(a > 0 ? (mediaKlar() ? 0.96 : 0.04 + 0.92 * a) : 0.92 * (1 - Math.exp(-t / 25))) * 100}%`;
    const visad = a > 0 && !mediaKlar() ? `${T.laddar} · ${Math.floor(a * 100)} %` : T.laddar;
    if (txt.textContent !== visad) txt.textContent = visad;
  }, 250);

  let pagar = false;
  fraga = async () => {
    if (pagar || lage === "inaktiv" || lage === "nat" || (document.hidden && lage === "spel")) return;
    pagar = true;
    try {
      const warm = lage === "laddar" && !document.hidden ? 1 : 0;
      const r = await fetch(`/api/lip/gpu?dealer=${encodeURIComponent(dealerId)}&session=${encodeURIComponent(session)}&warm=${warm}`, { cache: "no-store" });
      // a server without this question (an older release): the game opens as before, never a screen that stays up
      if (!r.ok) return av();
      const g = await r.json();
      if (g.av) return av();
      natServer(g.nat);
      gpuVantar(!g.redo && lage === "laddar");
      if (lage === "laddar") { const t = g.fel ? T.gpuFel : GPU_INFO; if (info.textContent !== t) info.textContent = t; }   // (Emil 23 Nov: no worker to be had)
      if (g.redo) {
        // Emil 11 Nov: all preloading while the screen is up: the table's clips too
        // Emil 26 Nov (4G): and every one of them, with no time limit: the screen lets the player in only once all the table can
        // play is down (app.js prepareMedia), with the line's gate on as well as without it. Before, it opened 20 s after the
        // GPU was ready, or on a measured line, with half the clips, and the rest filled a bad line's queue during the rounds.
        redoVid ||= Date.now();
        if (lage === "laddar" && mediaKlar() && (!natPa || nat.status === "ok")) { bar.style.width = "100%"; setTimeout(stang, 250); }
        borta = null;
      } else if (lage === "spel") {
        // gone at the table: back to the screen after BORTA_MS, as "closed" when the player has done nothing for 5 min
        borta ??= Date.now();
        if (Date.now() - borta > BORTA_MS) visa(Date.now() - senast > INAKTIV_MS ? "inaktiv" : "laddar");
      }
    } catch {} finally { pagar = false; }
  };
  fraga();
  timer = setInterval(fraga, 2500);
  return { oppet: () => borttagen || (lage === "spel" && performance.now() - oppnad > 800), linje };
}
