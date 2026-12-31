// Mobilens bordschatt (Emil 10–12 nov, designen R4): ett ark som öppnas med chattknappen i knappkolumnen och lägger sig
// under bandet, så att bilden på Astrid, nedräkningen och de senaste numren alltid syns medan man chattar. Aldrig någon
// chattext på bilden. Samma delade chatt som desktopens js/chatt.mjs (POST /api/roulette/chat, raderna kommer med rundans
// läge) och samma gränssnitt mot spel.mjs (namn, dealerRad, bord).
//   - Astrids svar i guldbubblor, med en högtalare när hon säger dem (läppsynk); egna rader till höger; de andra i sin
//     färg med en ikon för desktop eller mobil; notiser och systemrader ("No more bets") i mitten.
//   - Förskrivna meddelanden ovanför skrivfältet (ett tryck skickar), som byter efter fas: satsning eller snurr.
//   - Knappen visar antal olästa medan arket är stängt.
//   - Tangentbordet: arket slutar ovanför det (visualViewport), rubriken och snabbsvaren viker undan så länge.
// Namnet som i blackjacken och på desktop (astrid.name); det byts i menyn (js/ui-mobil.mjs skickar händelsen m-namn).
import { sprak } from "./text.mjs";
import { mobilMatt } from "./vy.mjs";

const NYCKEL = "astrid.name";
const las = () => { try { return localStorage.getItem(NYCKEL); } catch { return null; } };
const spara = (n) => { try { localStorage.setItem(NYCKEL, n); } catch {} };
const svg = (p, kl = "") => `<svg viewBox="0 0 24 24" aria-hidden="true"${kl ? ` class="${kl}"` : ""}>${p}</svg>`;
const NED = '<path d="M6 9l6 6 6-6"/>', PIL = '<path d="M5 12h13M13 6l6 6-6 6"/>';
const HOGT = '<path d="M4 10v4h3l4 3V7L7 10H4z"/><path d="M15 9a4 4 0 0 1 0 6"/>';
const DESK = '<path d="M3 5h18v11H3zM8 20h8M12 16v4"/>', MOB = '<path d="M7 3h10v18H7zM11 18h2"/>';
const lista = (n, and = "and") => (n.length <= 1 ? n.join("") : n.length === 2 ? `${n[0]} ${and} ${n[1]}` : `${n.slice(0, -1).join(", ")} ${and} ${n[n.length - 1]}`);

export function skapaMobilChatt(rot, { dealer = "Astrid", bord = "", lang = "en", lage = () => ({}), fas = () => "satsa", aktiv = () => {}, fraga = () => {} } = {}) {
  const { t: T } = sprak(lang);
  let namn = las() || `${T.guest} ${100 + Math.floor(Math.random() * 900)}`;
  const gast = !las();
  const el = document.createElement("div");
  el.className = "m-ark m-chatt"; el.setAttribute("role", "dialog"); el.inert = true;
  el.innerHTML = `<div class="m-ark-topp"><div class="m-ct"><span class="m-ark-titel">${T.tableChat}</span><span class="m-ct-u"></span></div>
      <button type="button" class="m-ib m-tillbaka" aria-label="${T.backToTableLbl}">${T.backToTable}${svg(NED)}</button></div>
    <div class="m-rader" aria-live="polite"></div>
    <div class="m-svarar" hidden></div>
    <div class="m-snabb"></div>
    <form class="m-skriv"><label class="m-sr" for="m-say">${T.msgLabel}</label>
      <input id="m-say" class="m-text" type="text" maxlength="280" autocomplete="off" autocapitalize="sentences" spellcheck="false" enterkeyhint="send" placeholder="${T.saySomething(dealer)}">
      <button type="submit" class="m-ib m-skicka" aria-label="${T.send}">${svg(PIL)}</button></form>`;
  rot.append(el);
  const rader = el.querySelector(".m-rader"), form = el.querySelector("form"), input = el.querySelector(".m-text"), svarar = el.querySelector(".m-svarar");
  const snabb = el.querySelector(".m-snabb"), under = el.querySelector(".m-ct-u");
  const knapp = rot.querySelector(".m-chattknapp"), ny = knapp?.querySelector(".m-ny");

  // ---------- öppna och stäng ----------
  let narvaroText = "";
  let oppen = false, olasta = 0, hintad = false, fasTimer = null, snabbNyckel = "";
  function visaOlasta() {
    if (!ny) return;
    ny.hidden = !olasta; ny.textContent = olasta > 9 ? "9+" : String(olasta);
    knapp.setAttribute("aria-label", T.openChat(olasta));
  }
  function ritaSnabb() {
    const set = fas() === "las" ? "quickSpin" : "quickBet";
    if (set === snabbNyckel) return;
    snabbNyckel = set;
    snabb.replaceChildren(...T[set].map((q) => Object.assign(document.createElement("button"), { type: "button", className: "m-qr", textContent: q })));
  }
  function oppna() {
    if (oppen) return;
    rot.dispatchEvent(new CustomEvent("m-ark", { detail: "chatt" }));   // ett öppet ark (regler, statistik, meny) stängs
    oppen = true; el.inert = false; el.classList.add("oppen"); rot.classList.add("chatt-oppen");
    olasta = 0; visaOlasta(); ritaSnabb();
    clearInterval(fasTimer); fasTimer = setInterval(ritaSnabb, 300);
    if (gast && !hintad) { hintad = true; notis(T.youAre(namn)); }
    rader.scrollTop = rader.scrollHeight;
    if (matchMedia("(pointer:fine)").matches) setTimeout(() => oppen && input.focus({ preventScroll: true }), 340);
  }
  function stang() {
    if (!oppen) return;
    oppen = false; el.classList.remove("oppen"); rot.classList.remove("chatt-oppen"); el.inert = true;
    clearInterval(fasTimer); fasTimer = null;
    if (el.contains(document.activeElement)) document.activeElement.blur();
    tangent();
  }
  knapp?.addEventListener("click", () => (oppen ? stang() : oppna()));
  el.querySelector(".m-tillbaka").addEventListener("click", stang);
  rot.addEventListener("m-ark", (e) => { if (e.detail !== "chatt") stang(); });
  rot.addEventListener("m-namn", (e) => {
    const n = String(e.detail ?? "").trim().replace(/\s+/g, " ").slice(0, 18);
    if (!n || n === namn) return;
    namn = n; spara(n);
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && oppen) stang(); });

  // ---------- raderna ----------
  const fast = () => rader.scrollHeight - rader.scrollTop - rader.clientHeight < 48;
  function lagg(d, olast = false, egen = false) {
    const nere = fast();
    rader.append(d);
    if (nere || egen) rader.scrollTop = rader.scrollHeight;
    if (!oppen && olast) { olasta++; visaOlasta(); }
    while (rader.children.length > 120) rader.firstElementChild.remove();
    return d;
  }
  const div = (kl, text = "") => Object.assign(document.createElement("div"), { className: kl, textContent: text });
  function spelarRad(vem, text, { jag = false, farg = 0, vy = null, olast = false } = {}) {
    const d = div(`m-mp${jag ? " me" : ` f${farg % 8}`}`), pn = Object.assign(document.createElement("span"), { className: "m-pn", textContent: vem });
    if (!jag && (vy === "m" || vy === "d")) pn.insertAdjacentHTML("beforeend", svg(vy === "m" ? MOB : DESK, "m-dev"));
    d.append(pn, document.createTextNode(text));
    return lagg(d, olast, jag);
  }
  function dealerRadEl(text, talad, olast) {
    const d = div("m-ma"), h = Object.assign(document.createElement("span"), { className: "m-mh", textContent: dealer.toUpperCase() });
    if (talad) h.insertAdjacentHTML("beforeend", svg(HOGT, "m-hogt"));
    d.append(h, div("m-bub", text));
    return lagg(d, olast);
  }
  const notis = (text) => lagg(div("m-notis", text));
  // en systemrad (fasen): aldrig två i följd, den senaste ersätter den förra
  function system(text) {
    if (!text) return;
    const sist = rader.lastElementChild;
    if (sist?.classList.contains("m-sys")) { sist.textContent = text; return; }
    lagg(div("m-sys", text));
  }

  // ---------- skicka ----------
  const sedda = new Set(), mina = new Set();
  let forsta = true, sandVid = -1e9;
  async function skicka(text) {
    text = String(text ?? "").trim(); if (!text) return;
    sandVid = performance.now();
    const d = spelarRad(namn, text, { jag: true }); d.classList.add("vantar");
    try {
      const r = await fetch("/api/roulette/chat", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table: bord, text, name: namn, state: lage(), vy: "m" }) });
      const j = await r.json().catch(() => ({}));
      d.classList.remove("vantar");
      if (r.ok && j.status === "ok") { mina.add(j.id); sedda.add(j.id); fraga(); return; }
      if (j.status === "stoppad") { d.classList.add("stoppad"); d.title = T.onlyYou; notis(j.notis ?? T.notShared); return; }
      d.classList.add("stoppad"); notis(r.status === 429 ? T.slowDown : T.notSent);
    } catch { d.classList.remove("vantar"); d.classList.add("stoppad"); notis(T.notSent); }
  }
  form.addEventListener("submit", (e) => { e.preventDefault(); const t = input.value; input.value = ""; skicka(t); });
  snabb.addEventListener("click", (e) => {
    const b = e.target.closest(".m-qr"); if (!b) return;
    if (performance.now() - sandVid < 1200) return;                  // inte flera i rad av misstag
    aktiv(); skicka(b.textContent);
  });
  input.addEventListener("keydown", (e) => e.stopPropagation());     // tangenter i chatten ska inte nå spelet
  input.addEventListener("focus", () => { aktiv(); tangent(); setTimeout(tangent, 350); });
  input.addEventListener("blur", () => setTimeout(tangent, 60));

  // ---------- tangentbordet: arket slutar ovanför det ----------
  const vv = window.visualViewport;
  function tangent() {
    const M = mobilMatt(), skriver = document.activeElement === input;
    const inset = skriver && vv ? Math.max(0, (innerHeight - vv.height - vv.offsetTop) / M.k) : 0;
    const uppe = inset > 60;
    el.classList.toggle("tangent", uppe);
    el.style.setProperty("--tangent", `${uppe ? Math.round(inset) : 0}px`);
    if (uppe) { if (scrollY || scrollX) scrollTo(0, 0); rader.scrollTop = rader.scrollHeight; }
  }
  vv?.addEventListener("resize", tangent); vv?.addEventListener("scroll", tangent);

  return {
    el, namn: () => namn, minimera: stang, maximera: oppna, liten: () => !oppen, oppna, stang, system,
    // hennes repliker (till bordet och svar) när rösten börjar, eller som text (spel.mjs); id: samma rad ur listan visas inte igen
    dealerRad: (text, id = null) => { if (id && sedda.has(id)) return; if (id) sedda.add(id); dealerRadEl(text, true, true); },
    // den delade chatten ur rundans läge. Första gången: de senaste raderna, så att den som kommer in ser vad som sagts.
    bord(c) {
      if (!c) return;
      for (const r of c.rader ?? []) {
        if (sedda.has(r.id)) continue;
        sedda.add(r.id);
        if (r.dealer) { if (forsta || !r.tal) dealerRadEl(r.text, false, !forsta); continue; }   // med röst: när den börjar
        if (r.din) { if (!mina.has(r.id)) spelarRad(r.namn, r.text, { jag: true }); continue; }
        spelarRad(r.namn, r.text, { farg: r.farg ?? 0, vy: r.vy ?? null, olast: !forsta });
      }
      forsta = false;
      const n = (c.svarar ?? []).map((x) => (x === namn ? T.youLower : x));
      svarar.hidden = !n.length;
      if (n.length) svarar.textContent = T.answering(dealer, lista(n.slice(0, 3), T.and) + (n.length > 3 ? T.andMore : ""));
    },
    // vilka som är vid bordet ({ alla, mobil, desktop }): raden under rubriken
    narvaro(v) { const t = v?.alla ? T.players(v.alla, v.desktop, v.mobil) : ""; if (t !== narvaroText) under.textContent = narvaroText = t; },
  };
}
