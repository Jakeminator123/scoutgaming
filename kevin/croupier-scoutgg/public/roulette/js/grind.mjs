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
//   - Linjen (Emil 19 nov, SV2-898, ../../net-probe.js): när allt laddats mäts spelarens linje (fart, ping, tapp).
//     Under stoppgränsen öppnas inte bordet: skärmen säger det, med uppmätta värden och "Mät igen". Mellan gränserna
//     öppnas det med en skylt överst (20 s, eller stängd för hand). Serverns besked (GET /api/netcheck: andra gränser,
//     eller bara skylt) gäller före spelets egna; ?net=0 hoppar över (QA), ?net=<n> en annan stoppgräns för farten.
//     Går mätningen inte att göra öppnas spelet som förut. Gäller bara där GPU:n väntas in (samma som blackjacken).
//   - Inget ljud från spelet medan skärmen syns (Emil 11 nov: rundorna går bakom den, nummerrop och "No more bets"
//     hördes under laddningen): tyst(true) när den visas, tyst(false) när den går bort, före välkomsten.
import { sprak } from "./text.mjs";
import { GRANS, measureLine, lineValues, lineNotice } from "../../net-probe.js";

export function skapaGrind({ av = false, steg = () => {}, sitt = () => {}, tyst = () => {}, matLinje = measureLine } = {}) {
  const el = document.getElementById("laddar");
  const txt = el.querySelector(".txt"), knapp = el.querySelector(".sitt"), over = el.querySelector(".over");
  // SV2-872 (18 Nov): the screen's words from text.mjs in the table's language (?lang=, as the GPU note)
  const L = sprak(new URLSearchParams(location.search).get("lang") ?? "en").t.ladd;
  if (over) over.textContent = L.over;
  for (const k of ["rum", "astrid", "klipp", "hjul"]) { const li = el.querySelector(`[data-steg="${k}"]`); if (li) li.textContent = L[k]; }
  if (knapp) knapp.textContent = L.omstart;
  const overText = over?.textContent ?? "";
  // Kevin 18 Nov (test mode): the note under the bar, shown only while the GPU is being warmed up (CSS: #laddar.gpu-vantar)
  const info = el.querySelector(".info");
  if (info && new URLSearchParams(location.search).get("lang") === "sv") info.textContent = "Testläge: Vi värmer upp våra GPU:er. Det kan ta lite längre tid.";
  const gpuInfo = info?.textContent ?? "";
  // ingen arbetare går att få just nu (serverns gpu.fel, Emil 23 nov: tomt RunPod-konto gav en skärm som stod för evigt utan ord)
  const gpuFel = new URLSearchParams(location.search).get("lang") === "sv" ? "Ingen GPU är ledig för dealern just nu. Vi försöker igen av oss själva, det kan ta några minuter."
    : "No GPU is free for the dealer right now. We keep trying on our own; this can take a few minutes.";
  // linjekontrollens ord på bordets språk (här och inte i text.mjs, som GPU-raden ovan)
  const N = new URLSearchParams(location.search).get("lang") === "sv"
    ? { natOver: "För svag anslutning", natTxt: "Din anslutning räcker inte för live-dealern", igen: "Mät igen", tapp: "tapp",
      natSent: "Spelet hann inte laddas. Live-dealern behöver minst {mbit} Mbit/s, ping under {rtt} ms och högst {loss} % tapp. Prova ett annat nätverk, gå närmare din wifi-router eller stäng av VPN, och mät igen.",
      natInfo: "Uppmätt: {v}. Live-dealern behöver minst {mbit} Mbit/s, ping under {rtt} ms och högst {loss} % tapp. Prova ett annat nätverk, gå närmare din wifi-router eller stäng av VPN, och mät igen.",
      varning: "Svag anslutning ({v}): dealerns video kan hacka. Stäng andra strömmar, gå närmare din wifi-router eller byt nätverk." }
    : { natOver: "Connection too weak", natTxt: "Your connection is not enough for the live dealer", igen: "Measure again", tapp: "loss",
      natSent: "The game did not finish loading. The live dealer needs at least {mbit} Mbit/s, a ping under {rtt} ms and at most {loss} % loss. Try another network, move closer to your Wi-Fi router or turn off VPN, then measure again.",
      natInfo: "Measured: {v}. The live dealer needs at least {mbit} Mbit/s, a ping under {rtt} ms and at most {loss} % loss. Try another network, move closer to your Wi-Fi router or turn off VPN, then measure again.",
      varning: "Weak connection ({v}): the dealer\u2019s video may stutter. Close other streams, move closer to your Wi-Fi router or switch network." };
  // linjen: ej | mater | ok | trog (stoppad); natM: det uppmätta som skärmen eller skylten visar
  const natQ = new URLSearchParams(location.search).get("net"), natEgen = Number(natQ) > 0 ? { mbit: Number(natQ) } : {};
  let linje = av || natQ === "0" ? "ok" : "ej", natM = null, varning = null, varnad = false, tidig = false, natTidig = false;
  const fyll = (s, m, g) => s.replace("{v}", lineValues(m, N.tapp)).replace("{mbit}", g.mbit).replace("{rtt}", g.rtt).replace("{loss}", g.loss);
  let grans = { block: { ...GRANS.block, ...natEgen }, warn: { ...GRANS.warn } };
  // Emil 27 Nov (4G, croupier-consult/natsim), som blackjacken: linjen mäts FÖRST, när sidan öppnas, och spelets stora
  // nedladdningar (klippen, hjulet, rummet) väntar på den (spel.mjs await grind.linjeKlar): en linje som inte räcker laddar
  // inte ner ~10 MB innan den får besked, och mätningen har linjen för sig själv. Stoppad: inget laddas förrän "Mät igen" går.
  let linjeOk; const linjeKlar = new Promise((ok) => { linjeOk = ok; });
  async function mat() {
    if (linje !== "ej") return;
    linje = "mater";
    let blockera = true;
    try {
      // serverns besked: andra gränser, eller bara skylt (NETCHECK_LIMITS, NETCHECK_BLOCK=0)
      const n = await fetch("/api/netcheck", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (n?.blockera === false) blockera = false;
      if (n?.grans) grans = { block: { ...grans.block, ...n.grans.block, ...natEgen }, warn: { ...grans.warn, ...n.grans.warn } };
      const m = await matLinje({ grans });
      el.dataset.utfall = m.utfall; for (const k of ["mbit", "rtt", "loss"]) if (m[k] != null) el.dataset[k] = String(m[k]);
      fetch(`/api/netcheck?${new URLSearchParams({ game: "roulette", mbit: m.mbit ?? "", rtt: m.rtt ?? "", loss: m.loss ?? "", utfall: m.utfall })}`, { cache: "no-store" }).catch(() => {});
      natM = m; natTidig = tidig; tidig = false;
      if (m.utfall === "block" && blockera) { linje = "trog"; el.dataset.linje = linje; if (uppe) oppna("nat"); return; }
      varning = m.utfall !== "ok" ? m : null;
    } catch {}                                                        // mätningen gick inte att göra: som förut
    linje = "ok"; el.dataset.linje = linje; linjeOk();
    visa();
  }
  // Inte färdigladdat på en minut (en linje vid gränsen laddar på under en halv): linjen mäts ändå, så att en för svag
  // får besked i stället för en laddning utan slut. Värdet delas då med det som laddas och visas inte (natSent).
  const tidigTimer = setTimeout(() => { if (!laddat && linje === "ej") { tidig = true; mat(); } }, 60_000);
  tidigTimer.unref?.();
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
    if (lage === "nat") { el.dataset.lage = lage; if (txt.textContent !== N.natTxt) txt.textContent = N.natTxt; return; }   // (laddningens steg skriver i samma rad)
    if (!laddat || !uppe) return;
    el.dataset.lage = lage;
    if (lage === "inaktiv" || lage === "nat") return;
    if (info) { const t = gpu?.fel ? gpuFel : gpuInfo; if (info.textContent !== t) info.textContent = t; }
    // stapeln: närmar sig slutet medan man väntar (aldrig stilla, aldrig full förrän den är klar)
    const t = (performance.now() - vantaFran) / 1000;
    steg("gpu", redo() ? 1 : 0.92 * (1 - Math.exp(-t / 25)));
    // värm igen medan man väntar och fliken syns (en dold flik som väntat för länge värmer när den syns igen)
    if (!redo() && !document.hidden && performance.now() - varmVid > 60_000) varm();
    if (redo() && linje === "ok") stang();
  }

  function oppna(nytt) {
    uppe = true; lage = nytt; tyst(true);
    el.classList.remove("klar");
    el.classList.toggle("paus", nytt !== "laddar");
    if (info) { info.textContent = nytt === "nat" ? fyll(natTidig ? N.natSent : N.natInfo, natM, grans.block) : gpuInfo; if (info.style) info.style.display = nytt === "nat" ? "block" : ""; }
    if (nytt === "laddar") {
      vantaFran = performance.now(); laddSteg0();
      txt.textContent = L.laddar; if (over) over.textContent = overText;
    } else if (nytt === "nat") {
      txt.textContent = N.natTxt; if (over) over.textContent = N.natOver;
    } else {
      txt.textContent = L.inaktiv; if (over) over.textContent = L.stangd;
    }
    knapp.hidden = nytt === "laddar"; knapp.textContent = nytt === "nat" ? N.igen : L.omstart;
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
    if (varning && !varnad) { varnad = true; lineNotice(fyll(N.varning, varning, grans.warn), new URLSearchParams(location.search).get("lang") === "sv" ? "Stäng" : "Close"); }   // en svag linje: skylt överst
  }
  // utan GPU-väntan (läppsynken av, solo, ?grind=0): som förut, spelet öppnas och hon hälsar
  function utan() { steg("gpu", 1); el.classList.remove("gpu-vantar"); stang(); }

  knapp.addEventListener("click", () => {
    if (lage === "nat") { linje = "ej"; varm(); oppna("laddar"); mat(); return; }   // Mät igen
    if (lage !== "inaktiv") return;
    varm(); oppna("laddar");
  });

  if (linje === "ok") linjeOk(); else mat();
  return {
    /** linjen är mätt och räcker (eller mäts inte): spelets stora nedladdningar börjar */
    linjeKlar,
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
      if (lage === "nat") return;                                       // redan stoppad (mätt i förväg): skärmen står kvar
      oppna("laddar");
      mat();                                                            // allt är nere: linjen mäts nu
    },
    /** sidan väntar bakom skärmen (pollen säger det till servern: vakten provar arbetaren direkt) */
    get vantar() { return !av && uppe && lage === "laddar" && !redo(); },
    /** skärmen syns (laddning eller inaktivitet): spelet ska vara tyst */
    get uppe() { return uppe; },
  };
}
