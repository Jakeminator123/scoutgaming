// Laddningsskärmen väntar på GPU:n (Emil 6 nov: "besökare får aldrig uppleva spelet med dålig eller ingen GPU för
// läppsynk"). Spelet öppnas först när serverns läppsynksarbetare (RunPod serverless) är uppkopplad OCH godkänd av vakten
// (server/roulette-lipsync.mjs gpu()); läget kommer med rundans poll (gpu). Skärmen är en enkel laddning (Emil: inget om
// vad som sker bakom kulisserna): stapeln går mot slutet medan man väntar och spelet öppnas av sig självt när GPU:n är
// godkänd. Finns en godkänd redan (en varm, eller någon annan spelar) öppnas det så fort klippen laddats.
//   - En arbetare beställs redan när sidan öppnas (POST lip/warm), parallellt med att klippen laddas, och igen var 60:e s
//     medan man väntar och fliken syns.
//   - Vid bordet: har ingen spelat på 5 min släpper servern arbetaren och spelet stängs med ett meddelande om inaktivitet
//     och knappen Restart, som leder till samma laddning som i början. Försvinner arbetaren av annat skäl (den byts) i
//     mer än 4 s visas laddningen igen tills en ny är godkänd.
//   - Inget gpu-fält (läppsynken av, lokalt utan arbetare) eller ?grind=0: som förut, spelet öppnas när allt laddats.
//   - Inget ljud från spelet medan skärmen syns (Emil 11 nov: rundorna går bakom den, nummerrop och "No more bets"
//     hördes under laddningen): tyst(true) när den visas, tyst(false) när den går bort, före välkomsten.
import { sprak } from "./text.mjs";

export function skapaGrind({ av = false, steg = () => {}, sitt = () => {}, tyst = () => {} } = {}) {
  const el = document.getElementById("laddar");
  const txt = el.querySelector(".txt"), knapp = el.querySelector(".sitt"), over = el.querySelector(".over");
  // SV2-872 (18 Nov): the screen's words from text.mjs in the table's language (?lang=, as the GPU note)
  const LANG = new URLSearchParams(location.search).get("lang") ?? "en";
  const L = sprak(LANG).t.ladd;
  // SV2-885 (Oleh 19 Nov): the page says which language it is in (screen readers, translation prompts): sv on a Swedish table
  if (LANG === "sv" && document.documentElement) document.documentElement.lang = "sv";
  if (over) over.textContent = L.over;
  for (const k of ["rum", "astrid", "klipp", "hjul"]) { const li = el.querySelector(`[data-steg="${k}"]`); if (li) li.textContent = L[k]; }
  if (knapp) knapp.textContent = L.omstart;
  const overText = over?.textContent ?? "";
  // Kevin 18 Nov (test mode): the note under the bar, shown only while the GPU is being warmed up (CSS: #laddar.gpu-vantar)
  const info = el.querySelector(".info");
  if (info && new URLSearchParams(location.search).get("lang") === "sv") info.textContent = "Testläge: Vi värmer upp våra GPU:er. Det kan ta lite längre tid.";
  let gpu = null;            // senaste läget från servern (null: inget hört än, undefined: läppsynken finns inte)
  let hort = false, laddat = false, sittande = false, uppe = true, lage = "laddar", halsad = false;
  let vantaFran = performance.now(), varmVid = -1e9, borta = null, timer = null;

  const varm = () => {
    if (av) return;
    varmVid = performance.now();
    fetch("/api/roulette/lip/warm", { method: "POST" }).catch(() => {});
  };
  // en arbetare beställs redan när sidan öppnas (en kallstart löper medan klippen laddas)
  varm();
  const redo = () => Boolean(gpu?.redo);

  function visa() {
    if (!laddat || !uppe) return;
    el.dataset.lage = lage;
    if (lage === "inaktiv") return;
    // stapeln: närmar sig slutet medan man väntar (aldrig stilla, aldrig full förrän den är klar)
    const t = (performance.now() - vantaFran) / 1000;
    steg("gpu", redo() ? 1 : 0.92 * (1 - Math.exp(-t / 25)));
    // värm igen medan man väntar och fliken syns (en dold flik som väntat för länge värmer när den syns igen)
    if (!redo() && !document.hidden && performance.now() - varmVid > 60_000) varm();
    if (redo()) stang();
  }

  function oppna(nytt) {
    uppe = true; lage = nytt; tyst(true);
    el.classList.remove("klar");
    el.classList.toggle("paus", nytt === "inaktiv");
    if (nytt === "laddar") {
      vantaFran = performance.now(); laddSteg0();
      txt.textContent = L.laddar; if (over) over.textContent = overText;
    } else {
      txt.textContent = L.inaktiv; if (over) over.textContent = L.stangd;
    }
    knapp.hidden = nytt !== "inaktiv";
    clearInterval(timer); timer = setInterval(visa, 250);
    visa();
  }
  // en ny laddning (Restart, ett byte): stapeln börjar om från klippen (redan laddade) och väntar in GPU:n
  function laddSteg0() { steg("gpu", 0, true); }
  function stang() {
    uppe = false; clearInterval(timer); timer = null;
    el.classList.add("klar"); el.classList.remove("paus");
    sittande = true; tyst(false);
    if (!halsad) { halsad = true; sitt(); }                           // välkomsten en gång, när spelet öppnas första gången
  }
  // utan GPU-väntan (läppsynken av, solo, ?grind=0): som förut, spelet öppnas och hon hälsar
  function utan() { steg("gpu", 1); el.classList.remove("gpu-vantar"); stang(); }

  knapp.addEventListener("click", () => { if (lage !== "inaktiv") return; varm(); oppna("laddar"); });

  return {
    /** rundans poll: serverns gpu-läge (undefined när läppsynken saknas) */
    lage(g) {
      hort = true; gpu = g;
      if (g === undefined) { if (laddat && uppe && !sittande) utan(); return; }
      if (!laddat) return;
      if (uppe) { if (lage === "laddar") visa(); return; }
      // vid bordet: arbetaren borta i 4 s → inaktivitet (hon vilar: ingen har spelat på 5 min) eller laddningen igen
      if (g.redo) { borta = null; return; }
      borta ??= performance.now();
      if (performance.now() - borta < 4000) return;
      borta = null;
      const vilar = g.steg === "vilar" && performance.now() - varmVid > 15_000;
      oppna(vilar ? "inaktiv" : "laddar");
    },
    /** klippen, hjulet och rummet är laddade: väntar vi på GPU:n syns laddningen tills den är godkänd */
    klart() {
      laddat = true;
      if (av || (hort && gpu === undefined)) { utan(); return; }
      el.classList.add("gpu-vantar");
      oppna("laddar");
    },
    /** sidan väntar bakom skärmen (pollen säger det till servern: vakten provar arbetaren direkt) */
    get vantar() { return !av && uppe && lage === "laddar" && !redo(); },
    /** skärmen syns (laddning eller inaktivitet): spelet ska vara tyst */
    get uppe() { return uppe; },
  };
}
