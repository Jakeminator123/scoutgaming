// Chatten vid bordet: panelen uppe till höger, som blackjackens desktopläge.
// Delad (Emil 5 nov: "chatten ska delas av alla, det ger roligare familjär stämning"): alla vid bordet ser allas meddelanden,
// varje spelare i sin egen färg, och Astrids svar sägs till hela bordet (med röst och mun, server/roulette-bordchatt.mjs).
// Ett meddelande kontrolleras innan de andra ser det: ett grovt, personuppgifter eller oro för spelande visas aldrig för de
// andra, och bara avsändaren får en privat rad om varför. Medan hon svarar någon står det vem (T.answering: "Astrid is answering Emil…" / "Astrid svarar Emil").
// Hennes svar visas när rösten börjar (spel.mjs medTal → dealerRad); den som kommer in ser de senaste raderna direkt.
// Namnet som i blackjacken (Emil 1 Nov): en liten Nickname-ruta i chattraden, Enter eller att lämna rutan byter namn, Escape
// ångrar. Det sparas under samma nyckel som blackjacken (astrid.name, samma webbplats), så den som döpt sig där heter
// likadant här. Utan sparat namn är man "Guest NNN" tills man skriver ett. Varje rad går till POST /api/roulette/chat med
// bordets läge (fas, senaste nummer, om spelaren vann förra rundan, aldrig belopp).
// Minimera (Emil 1 Nov): knappen uppe i panelens hörn fäller ihop chatten till en liten flik på samma plats, fliken fäller ut
// den igen. Chatten är alltid utfälld vid start (läget sparas inte). Rader som kommer medan den är ihopfälld räknas på fliken.
import { sprak } from "./text.mjs";   // SV2-885: the panel's words in the table's language
const NYCKEL = "astrid.name";
const las = () => { try { return localStorage.getItem(NYCKEL); } catch { return null; } };
const spara = (n) => { try { localStorage.setItem(NYCKEL, n); } catch {} };
// ikonerna som SVG (tecknet ➤ satt snett i knappen: glyfens ruta är inte centrerad i Segoe UI); viewBox centrerad på formen
const PIL = `<svg viewBox="1.5 2 20 20" aria-hidden="true"><path d="M3.4 20.4l17.45-7.48a1 1 0 000-1.84L3.4 3.6a1 1 0 00-1.39.91L2 9.12c0 .5.37.93.87.99L17 12 2.87 13.88c-.5.07-.87.5-.87 1l.01 4.61c0 .71.73 1.2 1.39.91z"/></svg>`;
const MINUS = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg>`;
const BUBBLA = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z"/></svg>`;
const lista = (n, och = "and") => (n.length <= 1 ? n.join("") : n.length === 2 ? `${n[0]} ${och} ${n[1]}` : `${n.slice(0, -1).join(", ")} ${och} ${n[n.length - 1]}`);

// fraga(): bordet frågar servern direkt (svaret och de andras rader kommer med rundans läge)
export function skapaChatt(rot, { dealer = "Astrid", bord = "", lang = "en", lage = () => ({}), aktiv = () => {}, fraga = () => {} } = {}) {
  const { t: T } = sprak(lang);
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  try { localStorage.removeItem("roulette_namn"); } catch {}           // den första versionens nyckel (första raden blev namnet)
  let namn = las() || `${T.guest} ${100 + Math.floor(Math.random() * 900)}`;
  const el = document.createElement("div");
  el.className = "abs chatt glas";
  el.innerHTML = `<div class="chatt-inne"><div class="chatt-rader" aria-live="polite"></div>
    <div class="chatt-svarar" hidden></div>
    <form class="chatt-rad"><input class="chatt-namn" maxlength="18" placeholder="${esc(T.nickname)}" title="${esc(T.nicknameTitle)}" aria-label="${esc(T.nicknameAria)}" enterkeyhint="done">
    <input class="chatt-text" maxlength="280" autocomplete="off" spellcheck="false" placeholder="${esc(T.chatWith(dealer))}" aria-label="${esc(T.msgLabel)}"><button type="submit" class="chatt-skicka" aria-label="${esc(T.send)}">${PIL}</button></form></div>
    <button type="button" class="chatt-min" aria-label="${esc(T.minimiseChat)}" title="${esc(T.minimiseChat)}" aria-expanded="true">${MINUS}</button>
    <button type="button" class="chatt-flik" aria-label="${esc(T.openChat(0))}" title="${esc(T.openChatShort)}" tabindex="-1">${BUBBLA}<span>${esc(T.tableChatLbl)}</span><b class="chatt-ny" hidden></b></button>`;
  rot.append(el);
  const rader = el.querySelector(".chatt-rader"), form = el.querySelector("form"), input = el.querySelector(".chatt-text"), who = el.querySelector(".chatt-namn");
  const minKnapp = el.querySelector(".chatt-min"), flik = el.querySelector(".chatt-flik"), ny = el.querySelector(".chatt-ny"), svarar = el.querySelector(".chatt-svarar");
  who.value = namn;
  // ihopfälld/utfälld: panelen krymper mot sitt övre högra hörn, innehållet tonar (CSS). Olästa rader räknas medan den är liten.
  let liten = false, olasta = 0;
  const fall = (pa) => {
    liten = pa; el.classList.toggle("liten", pa);
    minKnapp.setAttribute("aria-expanded", String(!pa));
    minKnapp.tabIndex = pa ? -1 : 0; flik.tabIndex = pa ? 0 : -1;
    el.querySelector(".chatt-inne").inert = pa;
    if (pa) { if (el.contains(document.activeElement)) document.activeElement.blur(); }
    else {
      olasta = 0; ny.hidden = true; rader.scrollTop = rader.scrollHeight;
      if (matchMedia("(pointer:fine)").matches) setTimeout(() => !liten && input.focus({ preventScroll: true }), 260);
    }
  };
  minKnapp.addEventListener("click", () => fall(true));
  flik.addEventListener("click", () => fall(false));
  // Escape i meddelanderutan fäller ihop chatten
  input.addEventListener("keydown", (e) => { if (e.key === "Escape" && !input.value) { e.preventDefault(); fall(true); } });
  // en rad: vem (i sin färg) och texten; den egna och hennes räknas aldrig som olästa när de är ens egna
  const rad = (vem, text, cls, olast = false) => {
    const d = document.createElement("div"); d.className = `chatt-msg ${cls}`;
    if (vem) { const b = document.createElement("b"); b.textContent = vem; d.append(b, document.createTextNode(" ")); }
    d.append(document.createTextNode(text));
    const nere = rader.scrollHeight - rader.scrollTop - rader.clientHeight < 40;
    rader.append(d);
    if (nere || cls.includes("jag")) rader.scrollTop = rader.scrollHeight;
    if (liten && olast) { olasta++; ny.textContent = olasta > 9 ? "9+" : String(olasta); ny.hidden = false; }
    while (rader.children.length > 120) rader.firstElementChild.remove();
    return d;
  };
  const notis = (text) => rad("", text, "notis");
  // namnrutan: Enter sparar (skickar aldrig chattraden), Escape behåller det gamla
  who.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); who.blur(); } else if (e.key === "Escape") { who.value = namn; who.blur(); }
  });
  who.addEventListener("change", () => {
    const n = who.value.trim().replace(/\s+/g, " ").slice(0, 18);
    if (!n || n === namn) { who.value = namn; return; }
    namn = n; who.value = n; spara(n);
  });
  const sedda = new Set(), mina = new Set();                           // rader som redan visas; mina: id för egna rader
  let forsta = true;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim(); if (!text) return;
    input.value = "";
    const d = rad(namn, text, "spelare jag vantar");                  // syns direkt för en själv; för de andra när den kontrollerats
    try {
      const r = await fetch("/api/roulette/chat", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table: bord, text, name: namn, state: lage(), vy: "d" }) });
      const j = await r.json().catch(() => ({}));
      d.classList.remove("vantar");
      if (r.ok && j.status === "ok") { mina.add(j.id); sedda.add(j.id); fraga(); return; }
      if (j.status === "stoppad") { d.classList.add("stoppad"); d.title = T.onlyYou; notis(j.notis ?? T.notShared); return; }
      d.classList.add("stoppad"); notis(r.status === 429 ? T.slowDown : T.notSent);
    } catch { d.classList.remove("vantar"); d.classList.add("stoppad"); notis(T.notSent); }
  });
  // tangenter i chatten ska inte nå spelet (mellanslag, siffror)
  input.addEventListener("keydown", (e) => e.stopPropagation());
  input.addEventListener("focus", () => aktiv());                    // läppsynken: en arbetare värms när man börjar skriva
  return { el, namn: () => namn, minimera: () => fall(true), maximera: () => fall(false), liten: () => liten,
    // hennes repliker (till bordet och svar): när rösten börjar, eller som text (spel.mjs); id: samma rad ur chattens lista visas inte igen
    dealerRad: (text, id = null) => { if (id && sedda.has(id)) return; if (id) sedda.add(id); rad(dealer, text, "dealer", true); },
    // den delade chatten ur rundans läge: nya rader från de andra, de egna (från en annan flik), hennes textsvar, vem hon svarar.
    // Första gången: de senaste raderna, så att den som kommer in ser vad som sagts (hennes också).
    bord(c) {
      if (!c) return;
      for (const r of c.rader ?? []) {
        if (sedda.has(r.id)) continue;
        sedda.add(r.id);
        if (r.dealer) { if (forsta || !r.tal) rad(dealer, r.text, "dealer", !forsta); continue; }   // med röst: när den börjar
        if (r.din) { if (!mina.has(r.id)) rad(r.namn, r.text, "spelare jag"); continue; }
        rad(r.namn, r.text, `annan f${(r.farg ?? 0) % 8}`, !forsta);
      }
      forsta = false;
      const n = (c.svarar ?? []).map((x) => (x === namn ? T.youLower : x));
      svarar.hidden = !n.length;
      if (n.length) svarar.textContent = `${T.answering(dealer, lista(n.slice(0, 3), T.and))}${n.length > 3 ? T.andMore : ""}`;
    },
  };
}
