import { MIN_MBIT, lineMbit } from "./net-probe.js";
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
//     the rest of the clips only after it, so nothing else is on the line). Below MIN_MBIT the table does not open: the
//     screen says so, with Try again. No clip is fetched while it is measured (tyst). Clips not down in MEDIA_MAX_MS: measured too (a good line opens as before, a
//     poor one is told). ?net=0 skips it (QA), ?net=<n> sets another limit; a server without the probe, or a probe
//     that fails, opens as before (never a screen that stays up over our own measure).
const STYLE = `
#gpuGrind{position:fixed;inset:0;z-index:9000;display:grid;place-items:center;background:radial-gradient(ellipse at 50% 40%,#16352a,#06110c 72%);transition:opacity .6s;font-family:Figtree,Inter,system-ui,sans-serif;color:#f4efe4}
#gpuGrind.klar{opacity:0;pointer-events:none}
#gpuGrind .inne{text-align:center;padding:24px}
#gpuGrind .snurr{width:84px;height:84px;margin:0 auto 26px;border-radius:50%;border:2px solid rgba(230,200,138,.18);border-top-color:#e6c88a;animation:gpuSnurr 1.1s linear infinite}
#gpuGrind[data-lage="inaktiv"] .snurr,#gpuGrind[data-lage="nat"] .snurr{animation-play-state:paused;opacity:.45}
#gpuGrind .over{font:600 12px 'Space Grotesk',Inter,sans-serif;letter-spacing:.4em;text-transform:uppercase;color:#e6c88a;margin-bottom:14px}
#gpuGrind .logo{font:600 clamp(30px,7vw,48px) 'Space Grotesk',Inter,sans-serif;letter-spacing:.08em;text-transform:uppercase}
#gpuGrind .logo b{color:#e6c88a;font-weight:inherit}
#gpuGrind .stapel{width:min(360px,72vw);height:3px;margin:34px auto 14px;background:rgba(230,200,138,.18);border-radius:2px;overflow:hidden}
#gpuGrind .stapel i{display:block;height:100%;width:0;background:linear-gradient(90deg,#b8914b,#f8e6b6);transition:width .3s}
#gpuGrind .info{max-width:min(440px,84vw);margin:18px auto 0;font-size:13px;line-height:1.55;color:rgba(244,239,228,.78)}
#gpuGrind .txt{font-size:13px;letter-spacing:.3em;text-transform:uppercase;color:rgba(244,239,228,.62)}
#gpuGrind .sitt{margin-top:26px;padding:12px 30px;border:1px solid #e6c88a;border-radius:999px;background:none;color:#e6c88a;font:600 13px 'Space Grotesk',Inter,sans-serif;letter-spacing:.25em;text-transform:uppercase;cursor:pointer}
#gpuGrind [hidden]{display:none!important}
@keyframes gpuSnurr{to{transform:rotate(360deg)}}`;

export function startGpuGrind({ dealerId, dealerName = "", session = "", mediaKlar = () => true, tyst = null, matLinje = lineMbit }) {
  if (new URLSearchParams(location.search).get("grind") === "0") return { oppet: () => true, linje: Promise.resolve() };
  const st = document.createElement("style"); st.textContent = STYLE; document.head.append(st);
  const el = document.createElement("div"); el.id = "gpuGrind"; el.dataset.lage = "laddar";
  // SV2-872 (18 Nov): a Swedish table (lang=sv) shows the screen in Swedish; 'Blackjack · <dealer>' stays (a name)
  const SV = new URLSearchParams(location.search).get("lang") === "sv";
  const T = SV ? { over: "Live-blackjack · AI-dealer", laddar: "Laddar", omstart: "Starta om", inaktiv: "Spelet stängdes på grund av inaktivitet", stangd: "Sessionen avslutad",
    natOver: "För långsam anslutning", natTxt: "Din internetanslutning är för långsam för det här livespelet", igen: "Försök igen",
    natInfo: (m, min) => `${m == null ? "Dealerns video hann inte laddas." : `Uppmätt: ${m.toFixed(1)} Mbit/s.`} Dealerns video och läppsynk behöver minst ${min} Mbit/s. Prova ett annat nätverk, gå närmare din wifi-router eller stäng av VPN, och försök igen.` }
    : { over: "Live blackjack · AI dealer", laddar: "Loading", omstart: "Restart", inaktiv: "The game was closed due to inactivity", stangd: "Session closed",
      natOver: "Connection too slow", natTxt: "Your internet connection is too slow for this live game", igen: "Try again",
      natInfo: (m, min) => `${m == null ? "The dealer\u2019s video did not finish loading." : `Measured: ${m.toFixed(1)} Mbit/s.`} The dealer\u2019s video and lip sync need at least ${min} Mbit/s. Try another network, move closer to your Wi-Fi router or turn off VPN, then try again.` };
  el.innerHTML = `<div class="inne"><div class="snurr" aria-hidden="true"></div><div class="over">${T.over}</div>` +
    `<div class="logo">Blackjack <b>·</b> <span class="namn"></span></div><div class="stapel"><i></i></div><div class="txt">${T.laddar}</div>` +
    '<p class="info" hidden></p>' +
    `<button class="sitt" type="button" hidden>${T.omstart}</button></div>`;
  el.querySelector(".namn").textContent = dealerName;
  // Kevin 18 Nov (test mode): while the GPU is being warmed up, and only then, the screen says so (Swedish on a Swedish table)
  const info = el.querySelector(".info");
  const GPU_INFO = new URLSearchParams(location.search).get("lang") === "sv" ? "Testläge: Vi värmer upp våra GPU:er. Det kan ta lite längre tid." : "Test mode: We\u2019re warming up our GPUs. This may take a little longer.";
  info.textContent = GPU_INFO;
  const gpuVantar = (on) => { info.hidden = !on; };
  document.body.append(el);
  const bar = el.querySelector(".stapel i"), txt = el.querySelector(".txt"), knapp = el.querySelector(".sitt"), over = el.querySelector(".over");
  let lage = "laddar", vantaFran = performance.now(), borta = null, senast = Date.now(), timer = null, fraga = null;
  const INAKTIV_MS = 5 * 60_000, BORTA_MS = 4000, MEDIA_MS = 20_000;
  const MEDIA_MAX_MS = 75_000;   // the first clips of a table come down in ~35 s on a line at the limit
  const natQ = new URLSearchParams(location.search).get("net");
  const natPa = natQ !== "0", natMin = Number(natQ) > 0 ? Number(natQ) : MIN_MBIT;
  const nat = { status: natPa ? "ej" : "ok", mbit: null };   // ej | mater | ok | trog
  let linjeKlar; const linje = new Promise((ok) => { linjeKlar = ok; });   // app.js fetches the rest of the clips after it
  if (!natPa) linjeKlar();
  let redoVid = 0;   // when the GPU was approved while the screen still waited for the clips
  for (const ev of ["pointerdown", "keydown", "touchstart"]) document.addEventListener(ev, () => { senast = Date.now(); }, { passive: true, capture: true });

  const visa = (nytt) => {
    lage = nytt; el.dataset.lage = nytt; el.classList.remove("klar"); info && (info.hidden = true);
    if (nytt === "laddar") { vantaFran = performance.now(); redoVid = 0; txt.textContent = T.laddar; over.textContent = T.over; knapp.hidden = true; knapp.textContent = T.omstart; info.textContent = GPU_INFO; }
    else if (nytt === "nat") { txt.textContent = T.natTxt; over.textContent = T.natOver; knapp.textContent = T.igen; knapp.hidden = false; bar.style.width = "0"; info.textContent = T.natInfo(nat.mbit, natMin); info.hidden = false; }
    else { txt.textContent = T.inaktiv; over.textContent = T.stangd; knapp.hidden = false; bar.style.width = "0"; }
  };
  // oppet (Emil 13 Nov): the screen is gone and the table is what the player sees (0.8 s after it began to fade, its
  // fade is 0.6 s); app.js tells the server so, and the dealer's welcome waits for it
  let oppnad = 0, borttagen = false;
  const stang = () => { if (lage !== "spel") oppnad = performance.now(); lage = "spel"; el.classList.add("klar"); borta = null; };
  const av = () => { borttagen = true; clearInterval(timer); clearInterval(stapelTimer); clearInterval(natTimer); linjeKlar(); el.remove(); st.remove(); };
  knapp.addEventListener("click", () => { senast = Date.now(); if (nat.status === "trog") nat.status = "ej"; visa("laddar"); fraga?.(); });
  // the line: measured when the first clips are down, or when they are not down in time
  // (data-linje / data-mbit on the screen: what the measure said, for QA)
  const natVisa = (m) => { el.dataset.linje = nat.status; if (m?.mbit != null) el.dataset.mbit = String(m.mbit); };
  const natOk = (m) => { nat.status = "ok"; natVisa(m); linjeKlar(); };
  const natTrog = (m, mbit) => { nat.status = "trog"; nat.mbit = mbit; natVisa(m); if (lage === "laddar") visa("nat"); };
  const natTimer = setInterval(() => {
    if (lage !== "laddar" || nat.status !== "ej") return;
    const nere = mediaKlar();
    if (!nere && performance.now() - vantaFran < MEDIA_MAX_MS) return;
    nat.status = "mater";
    // tyst (app.js, video-buffer.js quiet): no clip is fetched while the line is measured; where the line could not be
    // made quiet in time the number is too low to show (null)
    Promise.resolve().then(() => tyst?.()).catch(() => null).then((slapp) => matLinje({ min: natMin }).finally(() => slapp?.())
      .then((m) => (m.mbit >= natMin ? natOk(m) : natTrog(m, slapp?.clean === false ? null : m.mbit)))).catch(() => natOk(null));
  }, 400);

  // the bar: toward its end while one waits (never still, never full until it is done)
  const stapelTimer = setInterval(() => {
    if (lage !== "laddar") return;
    const t = (performance.now() - vantaFran) / 1000;
    bar.style.width = `${(0.92 * (1 - Math.exp(-t / 25))) * 100}%`;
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
      gpuVantar(!g.redo && lage === "laddar");
      if (g.redo) {
        // Emil 11 Nov: all preloading while the screen is up: the table's clips too, at most MEDIA_MS after the GPU is ready
        redoVid ||= Date.now();
        if (lage === "laddar" && (natPa ? nat.status === "ok" : mediaKlar() || Date.now() - redoVid > MEDIA_MS)) { bar.style.width = "100%"; setTimeout(stang, 250); }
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
