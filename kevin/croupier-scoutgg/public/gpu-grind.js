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
// John G.'s demo-site spec (5 Nov) section 02 "Loading screen" (Kevin via Support 18 Nov): full-screen Ink, a large
// wordmark, the kicker BLACKJACK · <DEALER> · <LANGUAGE>, "Setting up your table", three steps with check / spinner /
// pending tied to real readiness (Seating the dealer = the dealer's first frame on the stage; Dressing the table = the
// table's clips loaded; Loading the voice = the lip-sync worker approved), and a thin lime progress bar. Spec tokens.
const STYLE = `
#gpuGrind{position:fixed;inset:0;z-index:9000;display:grid;place-items:center;background:#0A0B0D;transition:opacity .6s;font-family:Inter,system-ui,sans-serif;color:#F2F1ED}
#gpuGrind.klar{opacity:0;pointer-events:none}
#gpuGrind .inne{width:min(440px,calc(100vw - 32px));padding:24px 0}
#gpuGrind .wm{font:600 clamp(34px,8vw,52px)/1 'Space Grotesk',Inter,sans-serif;letter-spacing:-.03em;margin-bottom:40px}
#gpuGrind .wm b{color:#D6FF3A;font-weight:inherit}
#gpuGrind .over{font:500 12px 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.14em;text-transform:uppercase;color:#A3ABB5;margin-bottom:10px}
#gpuGrind .titel{font:600 clamp(24px,5vw,30px)/1.15 'Space Grotesk',Inter,sans-serif;letter-spacing:-.02em;margin-bottom:24px}
#gpuGrind ol{list-style:none;margin:0 0 28px;padding:0;display:flex;flex-direction:column;gap:14px}
#gpuGrind li{display:flex;align-items:center;gap:12px;font-size:15px;color:#6B737E;transition:color .3s}
#gpuGrind li .ik{flex:none;width:22px;height:22px;border-radius:50%;border:1.5px solid #353B45;display:grid;place-items:center}
#gpuGrind li[data-s="pagar"]{color:#F2F1ED}
#gpuGrind li[data-s="pagar"] .ik{border-color:#353B45;border-top-color:#F2F1ED;animation:gpuSnurr .9s linear infinite}
#gpuGrind li[data-s="klar"]{color:#F2F1ED}
#gpuGrind li[data-s="klar"] .ik{border-color:#F2F1ED;background:#F2F1ED}
#gpuGrind li[data-s="klar"] .ik::after{content:"";width:9px;height:5px;margin-top:-2px;border-left:2px solid #0A0B0D;border-bottom:2px solid #0A0B0D;transform:rotate(-45deg)}
#gpuGrind[data-lage="inaktiv"] ol{display:none}
#gpuGrind .stapel{height:2px;background:#262B33;border-radius:2px;overflow:hidden}
#gpuGrind .stapel i{display:block;height:100%;width:0;background:#D6FF3A;transition:width .3s}
#gpuGrind .txt{margin-top:12px;font:500 12px 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.08em;color:#A3ABB5}
#gpuGrind .sitt{margin-top:24px;min-height:48px;padding:0 28px;border:1px solid #353B45;border-radius:999px;background:#F2F1ED;color:#0A0B0D;font:600 15px Inter,system-ui,sans-serif;cursor:pointer}
#gpuGrind .info{margin:18px 0 0;font-size:13px;line-height:1.55;color:#A3ABB5}
#gpuGrind [hidden]{display:none!important}
@media (prefers-reduced-motion:reduce){#gpuGrind li[data-s="pagar"] .ik{animation:none}}
@keyframes gpuSnurr{to{transform:rotate(360deg)}}`;

export function startGpuGrind({ dealerId, dealerName = "", session = "", mediaKlar = () => true }) {
  if (new URLSearchParams(location.search).get("grind") === "0") return { oppet: () => true };
  const st = document.createElement("style"); st.textContent = STYLE; document.head.append(st);
  const el = document.createElement("div"); el.id = "gpuGrind"; el.dataset.lage = "laddar";
  // The screen's language is the visitor's interface language (review 18 Nov, item 4; spec section 05): the one chosen on
  // the start page or in the builder (scout-demo-lang), else the table's (SV2-872: lang=sv), else English.
  // 'Blackjack · <dealer>' stays (a name). Spanish and Portuguese are first drafts (spec: native review TODO).
  let ui = null; try { ui = localStorage.getItem("scout-demo-lang"); } catch {}
  const TEXTS = {
    sv: { over: "Live-blackjack · AI-dealer", laddar: "Laddar", omstart: "Starta om", inaktiv: "Spelet stängdes på grund av inaktivitet", stangd: "Sessionen avslutad",
      titel: "Vi gör i ordning ditt bord", sitter: "Dealern tar plats", dukar: "Vi dukar bordet", rost: "Rösten laddas" },
    en: { over: "Live blackjack · AI dealer", laddar: "Loading", omstart: "Restart", inaktiv: "The game was closed due to inactivity", stangd: "Session closed",
      titel: "Setting up your table", sitter: "Seating the dealer", dukar: "Dressing the table", rost: "Loading the voice" },
    es: { over: "Blackjack en vivo · crupier IA", laddar: "Cargando", omstart: "Reiniciar", inaktiv: "La partida se cerró por inactividad", stangd: "Sesión cerrada",
      titel: "Preparando tu mesa", sitter: "Sentando al crupier", dukar: "Vistiendo la mesa", rost: "Cargando la voz" },
    pt: { over: "Blackjack ao vivo · dealer IA", laddar: "A carregar", omstart: "Reiniciar", inaktiv: "O jogo foi fechado por inatividade", stangd: "Sessão terminada",
      titel: "A preparar a sua mesa", sitter: "A sentar o dealer", dukar: "A preparar a mesa", rost: "A carregar a voz" },
  };
  const T = TEXTS[ui] ?? TEXTS[new URLSearchParams(location.search).get("lang")] ?? TEXTS.en;
  // the kicker: game · dealer · the dealer's language (spec: BLACKJACK · ASTRID · EN)
  const sprak = (new URLSearchParams(location.search).get("lang") || "en").slice(0, 2).toUpperCase();
  el.innerHTML = `<div class="inne"><div class="wm" aria-hidden="true">scout<b>/</b>gaming</div>` +
    `<div class="over"><span class="spel">Blackjack</span> · <span class="namn"></span> · <span class="sprak"></span></div>` +
    `<div class="titel" role="status">${T.titel}</div>` +
    `<ol><li data-steg="sitter" data-s="pagar"><span class="ik" aria-hidden="true"></span>${T.sitter}</li>` +
    `<li data-steg="dukar" data-s="vantar"><span class="ik" aria-hidden="true"></span>${T.dukar}</li>` +
    `<li data-steg="rost" data-s="vantar"><span class="ik" aria-hidden="true"></span>${T.rost}</li></ol>` +
    `<div class="stapel"><i></i></div><div class="txt">${T.laddar}</div>` +
    '<p class="info" hidden></p>' +
    `<button class="sitt" type="button" hidden>${T.omstart}</button></div>`;
  el.querySelector(".sprak").textContent = sprak;
  el.querySelector(".namn").textContent = dealerName;
  // Kevin 18 Nov (test mode): while the GPU is being warmed up, and only then, the screen says so, in the screen's language
  // (Spanish and Portuguese first drafts). A server with GPU_NOTE=0 switches it off (lip/gpu answers note:false); the
  // review of 18 Nov asked for it off for customers, which waits for Kevin (368e asks him).
  const NOTE = { en: "Test mode: We\u2019re warming up our GPUs. This may take a little longer.", sv: "Testläge: Vi värmer upp våra GPU:er. Det kan ta lite längre tid.",
    es: "Modo de prueba: estamos calentando nuestras GPU. Puede tardar un poco más.", pt: "Modo de teste: estamos a aquecer as nossas GPU. Pode demorar um pouco mais." };
  const info = el.querySelector(".info");
  info.textContent = NOTE[TEXTS[ui] ? ui : new URLSearchParams(location.search).get("lang")] ?? NOTE.en;
  const gpuVantar = (on) => { info.hidden = !on; };
  document.body.append(el);
  const bar = el.querySelector(".stapel i"), txt = el.querySelector(".txt"), knapp = el.querySelector(".sitt"), over = el.querySelector(".titel");
  let lage = "laddar", vantaFran = performance.now(), borta = null, senast = Date.now(), timer = null, fraga = null;
  const INAKTIV_MS = 5 * 60_000, BORTA_MS = 4000, MEDIA_MS = 20_000;
  let redoVid = 0;   // when the GPU was approved while the screen still waited for the clips
  for (const ev of ["pointerdown", "keydown", "touchstart"]) document.addEventListener(ev, () => { senast = Date.now(); }, { passive: true, capture: true });

  const visa = (nytt) => {
    lage = nytt; el.dataset.lage = nytt; el.classList.remove("klar"); info.hidden = true;
    if (nytt === "laddar") { vantaFran = performance.now(); redoVid = 0; txt.textContent = T.laddar; over.textContent = T.titel; knapp.hidden = true; steg("rost", "vantar"); }
    else { txt.textContent = T.inaktiv; over.textContent = T.stangd; knapp.hidden = false; bar.style.width = "0"; }
  };
  // oppet (Emil 13 Nov): the screen is gone and the table is what the player sees (0.8 s after it began to fade, its
  // fade is 0.6 s); app.js tells the server so, and the dealer's welcome waits for it
  let oppnad = 0, borttagen = false;
  const stang = () => { if (lage !== "spel") oppnad = performance.now(); lage = "spel"; el.classList.add("klar"); borta = null; };
  const av = () => { borttagen = true; clearInterval(timer); clearInterval(stapelTimer); clearInterval(stegTimer); el.remove(); st.remove(); };
  knapp.addEventListener("click", () => { senast = Date.now(); visa("laddar"); fraga?.(); });

  // the three steps (spec): pending → working → done, each from a real signal; the next one starts when one is done
  const steg = (namn, s) => { const li = el.querySelector(`li[data-steg="${namn}"]`); if (li && li.dataset.s !== s) li.dataset.s = s; };
  const sitter = () => [...document.querySelectorAll("#stage video.v")].some((v) => v.readyState >= 2) || Boolean(document.querySelector("#stage .still")?.naturalWidth);
  const stegTimer = setInterval(() => {
    if (lage !== "laddar") return;
    const a = sitter(), b = mediaKlar();
    steg("sitter", a ? "klar" : "pagar");
    steg("dukar", b ? "klar" : a ? "pagar" : "vantar");
    if (el.querySelector('li[data-steg="rost"]').dataset.s !== "klar") steg("rost", a && b ? "pagar" : el.querySelector('li[data-steg="rost"]').dataset.s);
  }, 200);
  // the bar: toward its end while one waits (never still, never full until it is done)
  const stapelTimer = setInterval(() => {
    if (lage !== "laddar") return;
    const t = (performance.now() - vantaFran) / 1000;
    bar.style.width = `${(0.92 * (1 - Math.exp(-t / 25))) * 100}%`;
  }, 250);

  let pagar = false;
  fraga = async () => {
    if (pagar || lage === "inaktiv" || (document.hidden && lage === "spel")) return;
    pagar = true;
    try {
      const warm = lage === "laddar" && !document.hidden ? 1 : 0;
      const r = await fetch(`/api/lip/gpu?dealer=${encodeURIComponent(dealerId)}&session=${encodeURIComponent(session)}&warm=${warm}`, { cache: "no-store" });
      // a server without this question (an older release): the game opens as before, never a screen that stays up
      if (!r.ok) return av();
      const g = await r.json();
      if (g.av) return av();
      gpuVantar(!g.redo && lage === "laddar" && g.note !== false);
      if (lage === "laddar") steg("rost", g.redo ? "klar" : "pagar");
      if (g.redo) {
        // Emil 11 Nov: all preloading while the screen is up: the table's clips too, at most MEDIA_MS after the GPU is ready
        redoVid ||= Date.now();
        if (lage === "laddar" && (mediaKlar() || Date.now() - redoVid > MEDIA_MS)) { bar.style.width = "100%"; setTimeout(stang, 250); }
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
  return { oppet: () => borttagen || (lage === "spel" && performance.now() - oppnad > 800) };
}
