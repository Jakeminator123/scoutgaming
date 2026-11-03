// Varm arbetare för läppsynken (Emil 3 nov, för prov): starta och stoppa (POST /api/roulette/lip/varm, kräver inloggning i
// studion) och vad vakten ser (GET /api/roulette/lip/status), uppdaterat var 3:e sekund.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ms = (v) => (v == null ? "–" : `${v} ms`);
const betyg = (b) => (b == null ? "–" : b === "ok" ? `<span class="ok">ok</span>` : b === "nytt" ? `<span class="dim">mäts</span>` : `<span class="fel">${esc(b)}</span>`);
const prov = (p) => (!p ? "–" : p.status !== "klar" ? `<span class="dim">pågår</span>` : p.fel ? `<span class="fel">${esc(p.fel)}</span>` : `första biten ${ms(p.forsta)}, hela ${ms(p.hela)}, ping ${ms(p.rtt)}`);

async function visa() {
  let s;
  try { s = (await (await fetch("/api/roulette/lip/status", { cache: "no-store" })).json()).status; } catch { return; }
  const v = s?.varm ?? {}, k = s?.vakt ?? {};
  $("varm").innerHTML = `<b>${v.pa ? "PÅ" : "AV"}</b> · ${esc(v.status)}${v.pa ? ` · ${v.kvarMin} min kvar` : ""}${v.fel ? ` · <span class="fel">${esc(v.fel)}</span>` : ""}` +
    (v.forsok?.length ? `<table><tr><th>Försök</th><th>Arbetare</th><th>Plats</th><th>GPU</th><th>Provet</th><th>Omdöme</th></tr>${v.forsok.map((f, i) =>
      `<tr><td>${i + 1}</td><td>${esc(f.id)}</td><td>${esc(f.dc)}</td><td>${esc(f.gpu)}</td><td>${prov(f.prov)}</td><td>${betyg(f.betyg)}</td></tr>`).join("")}</table>` : "");
  const arb = k.arbetare ?? [];
  $("arbetare").innerHTML = (s?.workers?.length ? `<p class="dim">Ansluten: ${esc(s.workers[0].gpu)}, ${s.workers[0].rutor_per_s ?? "?"} rutor/s.</p>` : `<p class="dim">Ingen GPU ansluten: ingen arbetare kör för spelarna (listan töms inom 20 s efter att den sista stängts).</p>`) +
    (arb.length ? `<table><tr><th>Arbetare</th><th>Plats</th><th>GPU</th><th>USD/h</th><th>Provet</th><th>Repliker (median första)</th><th>Omdöme</th></tr>${arb.map((a) =>
      `<tr><td>${esc(a.id)}</td><td>${esc(a.dc)}</td><td>${esc(a.gpu)}</td><td>${esc(a.pris)}</td><td>${prov(a.prov)}</td><td>${a.matt ? `${a.matt.repliker} (${ms(a.matt.medianForsta)})` : "–"}</td><td>${betyg(a.betyg)}</td></tr>`).join("")}</table>` : "") +
    `<p class="dim">Gränser: under ${k.grans?.rutorPerS} rutor/s, provets första bit över ${k.grans?.provForstaMs} ms, ping över ${k.grans?.rttMs} ms, repliker (median) över ${k.grans?.forstaMs} ms, utanför ${esc((k.europa ?? []).join(", "))}.</p>`;
  $("bytta").innerHTML = (k.bytta ?? []).length ? `<table><tr><th>När</th><th>Arbetare</th><th>Plats</th><th>GPU</th><th>Varför</th></tr>${k.bytta.map((b) =>
    `<tr><td>${esc(b.at?.slice(11, 19))}</td><td>${esc(b.id)}</td><td>${esc(b.dc)}</td><td>${esc(b.gpu)}</td><td>${esc(b.varfor)}</td></tr>`).join("")}</table>` : `<p class="dim">Inga än.</p>`;
}

async function satt(pa) {
  $("starta").disabled = $("stoppa").disabled = true; $("svar").textContent = pa ? "Startar…" : "Stoppar…";
  try {
    const r = await fetch("/api/roulette/lip/varm", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
      body: JSON.stringify({ pa, minuter: +$("minuter").value || 30 }) });
    const j = await r.json().catch(() => ({}));
    $("svar").textContent = r.ok ? (pa ? "På. RunPod startar arbetaren (1–2 min), sedan provet." : "Av.") : r.status === 401 ? "Logga in i studion först." : `Fel: ${j.error ?? r.status}`;
  } catch (e) { $("svar").textContent = `Fel: ${e.message}`; }
  $("starta").disabled = $("stoppa").disabled = false;
  visa();
}
$("starta").addEventListener("click", () => satt(true));
$("stoppa").addEventListener("click", () => satt(false));
visa(); setInterval(visa, 3000);
