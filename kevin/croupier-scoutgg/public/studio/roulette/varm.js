// Varm arbetare för läppsynken (Emil 3 nov, för prov): starta och stoppa (POST /api/roulette/lip/varm, kräver inloggning i
// studion) och vad vakten ser (GET /api/roulette/lip/status), uppdaterat var 3:e sekund.
// Mer tid (Emil 5 nov): medan den går räknas tiden ner sekund för sekund, och +15/+30/+1 h lägger till direkt på sidan (räknaren
// rullar upp, stapeln växer) medan servern gör samma sak ({mer: minuter}); flera klick i rad läggs ihop, och serverns svar
// rättar siffran först när alla klick är besvarade. Högst serverns tak (4 h) kvar.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ms = (v) => (v == null ? "–" : `${v} ms`);
const betyg = (b) => (b == null ? "–" : b === "ok" ? `<span class="ok">ok</span>` : b === "nytt" ? `<span class="dim">mäts</span>` : `<span class="fel">${esc(b)}</span>`);
const prov = (p) => (!p ? "–" : p.status !== "klar" ? `<span class="dim">pågår</span>` : p.fel ? `<span class="fel">${esc(p.fel)}</span>` : `första biten ${ms(p.forsta)}, hela ${ms(p.hela)}, ping ${ms(p.rtt)}`);
const LAGE = { startar: "RunPod startar (1–2 min per arbetare), sedan provet", byter: "byter arbetare", godkänd: "godkänd, redo", behållen: "behållen (under gränsen)" };
const TWEEN = 650;

// tiden kvar på sidans egen klocka: slut (performance.now()), hela bokade tiden (för stapeln) och en mjuk övergång vid ändring
let pa = null, slut = 0, totalt = 1, takMs = 240 * 60_000, vantar = 0, tween = null, ko = Promise.resolve(), svarTimer = 0;
const kvarNu = () => Math.max(0, slut - performance.now());
function visat() {
  const k = kvarNu();
  if (!tween) return { k, tot: totalt };
  const p = Math.min(1, (performance.now() - tween.t0) / TWEEN), e = 1 - (1 - p) ** 3;
  if (p >= 1) tween = null;
  return { k: tween ? tween.k + (k - tween.k) * e : k, tot: tween ? tween.tot + (totalt - tween.tot) * e : totalt };
}
function sattTid(kvarMs, totMs, mjukt) {
  const fore = visat();
  slut = performance.now() + kvarMs; totalt = Math.max(1, totMs || 0, kvarMs);
  tween = mjukt ? { k: fore.k, tot: fore.tot, t0: performance.now() } : null;
}
const tva = (n) => String(n).padStart(2, "0");
function klocka(m) {
  const s = Math.ceil(m / 1000), h = Math.floor(s / 3600);
  return h ? `${h}:${tva(Math.floor((s % 3600) / 60))}:${tva(s % 60)}` : `${Math.floor(s / 60)}:${tva(s % 60)}`;
}
const minText = (m) => { const x = Math.round(m / 60_000); return x >= 60 && x % 60 === 0 ? `${x / 60} h` : `${x} min`; };

let sistKvar = "", sistSlut = "";
function rita() {
  if (pa) {
    const { k, tot } = visat(), t = klocka(k);
    if (t !== sistKvar) { $("kvar").textContent = sistKvar = t; $("styr").classList.toggle("snart", kvarNu() < 5 * 60_000); }
    const sl = new Date(Date.now() + kvarNu()).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" });
    if (sl !== sistSlut) $("slut").textContent = sistSlut = sl;
    $("stapel").style.width = `${Math.min(100, (k / tot) * 100).toFixed(2)}%`;
  }
  requestAnimationFrame(rita);
}

function svar(text, fel = false, ms = 6000) {
  clearTimeout(svarTimer);
  $("svar").textContent = text; $("svar").classList.toggle("fel", fel); $("svar").classList.toggle("syns", Boolean(text));
  if (text && ms) svarTimer = setTimeout(() => $("svar").classList.remove("syns"), ms);
}
function plupp(text) {
  const p = $("plupp");
  p.textContent = text; p.classList.remove("syns"); void p.offsetWidth; p.classList.add("syns");
}
function lage(on) {
  const forr = pa;
  pa = on;
  $("styr").classList.remove("laddar");
  $("styr").classList.toggle("ar-pa", on); $("styr").classList.toggle("ar-av", !on);
  if (on && !forr) sistKvar = sistSlut = "";
}
const post = (body) => fetch("/api/roulette/lip/varm", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) });
const felText = (r, j) => (r.status === 401 ? "Logga in i studion först." : `Fel: ${j.error ?? r.status}`);

async function visa() {
  let s;
  try { s = (await (await fetch("/api/roulette/lip/status", { cache: "no-store" })).json()).status; } catch { return; }
  const v = s?.varm ?? {}, k = s?.vakt ?? {};
  if (v.takMin) takMs = v.takMin * 60_000;
  if (vantar === 0) {
    const forr = pa;
    lage(Boolean(v.pa));
    // serverns tid rättar sidans bara när de skiljer sig märkbart (annars hoppar sekunderna fram och tillbaka)
    if (v.pa && (!forr || Math.abs(v.kvarMs - kvarNu()) > 1500 || Math.abs(v.totaltMs - totalt) > 1500)) sattTid(v.kvarMs, v.totaltMs, forr);
  }
  $("lage").textContent = v.pa ? ` · ${v.antal} arbetare · ${LAGE[v.status] ?? v.status}` : "";
  const bok = v.bokningar ?? [], nar = (t) => new Date(t).toLocaleString("sv-SE", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const bokHtml = bok.length ? `<table><tr><th>Från</th><th>Till</th><th>Arbetare</th><th></th></tr>${bok.map((b) =>
    `<tr><td>${esc(nar(b.fran))}</td><td>${esc(nar(b.tills))}</td><td>${esc(b.antal)}</td><td><button data-avboka="${esc(b.id)}">Ta bort</button></td></tr>`).join("")}</table>` : `<p class="dim">Inga bokade tider.</p>`;
  if ($("bokningar").dataset.html !== bokHtml) { $("bokningar").innerHTML = bokHtml; $("bokningar").dataset.html = bokHtml; }
  $("varm").innerHTML = `<b>${v.pa ? `PÅ (${v.antal} arbetare)` : "AV"}</b> · ${esc(v.status)}${v.fel ? ` · <span class="fel">${esc(v.fel)}</span>` : ""}` +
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

async function satt(on) {
  $("starta").disabled = $("stoppa").disabled = true; svar(on ? "Startar…" : "Stoppar…", false, 0);
  try {
    const r = await post({ pa: on, minuter: +$("minuter").value || 30, antal: +$("antal").value || 1 });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      lage(Boolean(j.pa)); if (j.pa) sattTid(j.kvarMs, j.totaltMs, false);
      svar(on ? "På. RunPod startar (1–2 min per arbetare), sedan provet." : "Av.");
    } else svar(felText(r, j), true);
  } catch (e) { svar(`Fel: ${e.message}`, true); }
  $("starta").disabled = $("stoppa").disabled = false;
  visa();
}

/** Lägg till minuter: direkt på sidan, sedan på servern (klicken i tur och ordning). */
function mer(min, knapp) {
  if (!pa) return;
  const fore = kvarNu(), ny = Math.min(fore + min * 60_000, takMs), lagt = ny - fore;
  if (lagt < 30_000) { svar(`Redan ${minText(takMs)} kvar, det är taket.`); return; }
  vantar++;
  sattTid(ny, totalt + lagt, true);
  plupp(`+${minText(lagt)}`);
  knapp?.classList.remove("tryckt"); void knapp?.offsetWidth; knapp?.classList.add("tryckt");
  if (ny >= takMs && lagt < min * 60_000 - 30_000) svar(`Taket är ${minText(takMs)} kvar: la till ${minText(lagt)}.`);
  ko = ko.then(async () => {
    let ok = false;
    try {
      const r = await post({ mer: min });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { svar(felText(r, j), true); return; }
      ok = true;
      if (vantar === 1) sattTid(j.kvarMs, j.totaltMs, Math.abs(j.kvarMs - kvarNu()) > 1500);
    } catch (e) { svar(`Fel: ${e.message}`, true); }
    finally {
      vantar--;
      if (!ok && vantar === 0) visa();                              // ett klick gick inte igenom: serverns tid gäller
    }
  });
}

// bokningar: från och till i webbläsarens tid; servern slår på och av själv
async function bokning(body, klart) {
  try {
    const r = await post(body), j = await r.json().catch(() => ({}));
    svar(r.ok ? klart : felText(r, j), !r.ok);
  } catch (e) { svar(`Fel: ${e.message}`, true); }
  visa();
}
const lokal = (d) => new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
{ const d = new Date(Date.now() + 3600_000); d.setMinutes(0, 0, 0); $("bokFran").value = lokal(d); $("bokTill").value = lokal(new Date(+d + 2 * 3600_000)); }
$("boka").addEventListener("click", () => {
  const fran = +new Date($("bokFran").value), tills = +new Date($("bokTill").value);
  if (!fran || !tills) { svar("Fyll i från och till.", true); return; }
  bokning({ boka: { fran, tills, antal: +$("bokAntal").value || 1 } }, "Bokat.");
});
$("bokningar").addEventListener("click", (e) => { const id = e.target?.dataset?.avboka; if (id) bokning({ avboka: id }, "Borttagen."); });
$("starta").addEventListener("click", () => satt(true));
$("minuter").addEventListener("keydown", (e) => { if (e.key === "Enter") satt(true); });
$("stoppa").addEventListener("click", () => satt(false));
for (const b of document.querySelectorAll("[data-mer]")) b.addEventListener("click", () => mer(+b.dataset.mer, b));
visa(); setInterval(visa, 3000);
requestAnimationFrame(rita);
