// En sida för båda spelens GPU:er (Emil 27 nov: "de delar GPU"): rouletten som förut (./roulette/varm.js: varm arbetare,
// bokningar, vakten, utbytta; samma id:n på sidan) och blackjackens arbetare per dealer (GET /api/lipsync-status), var 3:e s.
import "./roulette/varm.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const NAMN = { astrid2: "Astrid", paow: "Paow" };   // dealerna i spelet (de andra visas bara när de har en arbetare)
const tid = (s) => (s == null ? "–" : s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

async function bj() {
  let r;
  try { r = (await (await fetch("/api/lipsync-status", { cache: "no-store" })).json()).rorlig; } catch { return; }
  if (!r) { $("bj").innerHTML = `<p class="dim">Läppsynken är av på den här servern.</p>`; return; }
  const rader = Object.entries(r.dealers ?? {}).filter(([id, d]) => NAMN[id] || d.ready || d.workers?.length).flatMap(([id, d]) => {
    const fv = r.forvarm?.[id], lager = fv ? (fv.slut ? `${fv.klara} klara` : fv.pagar ? `pågår (${fv.klara})` : `${fv.klara}`) : "–";
    const ws = d.workers?.length ? d.workers : [null];
    return ws.map((w, i) => `<tr><td>${i ? "" : esc(NAMN[id] ?? id)}</td><td>${i ? "" : d.ready ? `<span class="ok">redo</span>` : `<span class="dim">ingen</span>`}</td>` +
      `<td>${esc(w?.gpu ?? "–")}</td><td>${w?.rutor_per_s ?? "–"}</td><td>${w?.forsta_bit_ms != null ? `${w.forsta_bit_ms} ms` : "–"}</td>` +
      `<td>${w ? w.running : "–"}</td><td>${tid(w?.up)}</td><td>${i ? "" : d.activeAgo != null ? `${tid(d.activeAgo)} sedan` : "–"}</td><td>${i ? "" : esc(lager)}</td></tr>`);
  });
  const html = `<table><tr><th>Dealer</th><th>GPU</th><th>Kort</th><th>Rutor/s</th><th>Första bit</th><th>Jobb nu</th><th>Uppe</th><th>Senast använd</th><th>Förvärmda repliker</th></tr>${rader.join("")}</table>` +
    `<p class="dim">Blackjackens arbetare beställs av borden (en per dealer i tur), rouletten har sin egen nedan; båda går på samma RunPod-endpoint. Repliklagret: ${r.lager?.filer ?? "–"} filer.</p>`;
  if ($("bj").dataset.html !== html) { $("bj").innerHTML = html; $("bj").dataset.html = html; }
}
bj(); setInterval(bj, 3000);
