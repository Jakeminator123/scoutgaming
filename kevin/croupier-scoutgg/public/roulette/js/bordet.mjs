// Det delade bordet (Emil 2 nov): rundorna går på serverns klocka, var 35:e sekund om någon satsat (server/roulette-rounds.mjs).
// Sidan frågar efter läget (GET /api/roulette/round) varje sekund och tätare kring rundans stängning, räknar ut
// skillnaden mot serverns klocka (det svar som gick snabbast av de senaste) och skickar spelarens insatser (POST
// /api/roulette/bets, hela listan varje gång) strax efter varje ändring.
//   nu()            serverns klocka nu (ms)
//   lokalt(t)       serverns tid t som performance.now()-tid
//   lage            senaste svaret: { nu, period, lead, rundor: [förra, aktuella], historik, kropp (bordets klippkedja, samma
//                   för alla, Emil 5 nov), tal (hennes repliker till bordet), chatt (den delade chatten) }
//   runda(nr)       en runda ur senaste svaret
//   skicka(lista, stanger)   insatserna till den öppna rundan (efter 150 ms utan ny ändring)
// vidStatus({ anslutning }) (eCOGRA, 19 nov): "tappad" efter två missade svar i rad, "omstart" när servern svarar 503 med
//                 omstart:true (dina insatser är säkra), "ok" vid första svar igen; sidan visar det (spel.mjs, ui.anslutning)
// vidInsatser(typ, mina, orsak): insatserna som skickas (Ians granskning 19 nov, SV2-902):
//                 "forsoker"  ett POST gick inte fram; ett nytt försök så länge rundan är öppen, alltid med den SENASTE listan
//                 "osaker"    svaret kom aldrig (timeout, nätet): servern frågas om läget innan något sägs
//                 "ok"        servern har listan (svar 2xx, eller serverns läge visar samma lista)
//                 "stangd"    satsningen hade stängt; "fel" servern nekade (400/401/403/409/429) med orsak
//                 mina är serverns FAKTISKA lista för rundan, hämtad efter nekandet, inte den senaste pollen
// vidStopp(text):  operatörens stopp för bordet eller spelaren (stopp i GET /round), null när det hävts
// Timeout: GET 6 s, POST 8 s (en fråga som aldrig svarar stoppar inte pollningen); offline/online från webbläsaren direkt
// vantar(): sidan väntar bakom laddningsskärmen på en godkänd GPU (js/grind.mjs; servern provar då arbetaren direkt)
// styck(): ms den här spelaren behöver för att hämta och avkoda en munbit (segt internet), följer med varje fråga: servern
// räknar försprånget för hennes repliker till bordet ur den långsammaste spelarens
// vy: "m" för mobilens klient, "d" för desktopens (servern räknar vilka som är vid bordet, läget vid)
export function skapaBordet({ table = "", namn = () => null, vidLage = () => {}, styck = () => 0, vantar = () => false, vy = "d",
  vidStatus = () => {}, vidInsatser = () => {}, vidStopp = () => {} } = {}) {
  const prov = [];                                                   // [rtt, offset] för de senaste svaren
  let offset = 0, lage = null, timer = null, stoppad = false, fel = 0, status = "ok", stopp = null;
  const GET_MS = 6000, POST_MS = 8000;
  const medTid = (ms) => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? { signal: AbortSignal.timeout(ms) } : {});
  const satt = (ny) => { if (ny === status) return; status = ny; try { vidStatus({ anslutning: ny }); } catch {} };
  // en fråga som inte fick svar: två i rad = tappad anslutning; en omstart på servern säger det själv (503, omstart:true)
  const missat = (e) => { fel++; if (e?.omstart) satt("omstart"); else if (fel >= 2) satt("tappad"); };
  const nu = () => Date.now() + offset;

  async function hamta() {
    const t0 = Date.now();
    const b = Math.round(styck() || 0);
    const r = await fetch(`/api/roulette/round?table=${encodeURIComponent(table)}${b ? `&styck=${b}` : ""}${vantar() ? "&vantar=1" : ""}&vy=${vy}`, { cache: "no-store", credentials: "same-origin", ...medTid(GET_MS) });
    if (!r.ok) { const j = await r.json().catch(() => ({})), e = Error(`round ${r.status}`); e.omstart = r.status === 503 && j?.omstart === true; throw e; }
    const s = await r.json(), t1 = Date.now();
    prov.push([t1 - t0, s.nu - (t0 + t1) / 2]); if (prov.length > 10) prov.shift();
    offset = [...prov].sort((a, b) => a[0] - b[0])[0][1];
    lage = s; fel = 0; satt("ok");
    const nyttStopp = typeof s.stopp === "string" && s.stopp ? s.stopp : null;   // operatören stoppade bordet eller spelaren
    if (nyttStopp !== stopp) { stopp = nyttStopp; try { vidStopp(stopp); } catch {} }
    vidLage(s);
    return s;
  }
  // nästa fråga: varje sekund, men strax efter stängningen (där svaret ändras) och aldrig mer än var 200:e ms
  function nasta() {
    if (stoppad) return;
    let vanta = 1000;
    const t = nu();
    for (const r of lage?.rundor ?? []) for (const g of [r.stangerAt]) if (g + 60 > t && g + 60 - t < vanta) vanta = g + 60 - t;
    // ett svar i den delade chatten är på väg (Emil 5 nov): var 300:e ms, så att alla sidor hinner få munnen till det
    if (lage?.chatt?.snart) vanta = Math.min(vanta, 300);
    if (fel) vanta = Math.min(8000, 1000 * 2 ** Math.min(fel, 3));
    clearTimeout(timer);
    timer = setTimeout(() => hamta().catch(missat).finally(nasta), Math.max(200, vanta));
  }

  // webbläsaren vet att nätet är borta: säg det direkt, fråga igen så fort det är tillbaka
  if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("offline", () => { fel = Math.max(fel, 2); satt("tappad"); });
    window.addEventListener("online", () => { if (!stoppad) { clearTimeout(timer); hamta().catch(missat).finally(nasta); } });
  }

  let skickaTimer = null, skickad = "", forsok = 0, gen = 0, iFlykt = null, bekraftad = true;   // bekraftad: servern har den senaste listan
  const minaFor = (stanger) => lage?.rundor?.find((r) => r.stangerAt === stanger)?.mina ?? [];
  const lika = (a, b) => JSON.stringify([...a].sort((x, y) => x.id.localeCompare(y.id))) === JSON.stringify([...b].sort((x, y) => x.id.localeCompare(y.id)));
  const meddela = (typ, stanger, orsak = null) => { try { vidInsatser(typ, minaFor(stanger), orsak); } catch {} };
  // serverns faktiska läge (en ny fråga, inte den senaste pollen) innan sidan säger något om insatserna
  const lagetNu = async () => { try { await hamta(); } catch (e) { missat(e); } };
  function skicka(lista, stanger) {
    clearTimeout(skickaTimer); forsok = 0;
    if (!lista.length && !skickad) return;                           // inget lagt och inget skickat: inget att ta tillbaka
    const min = ++gen;                                               // bara den senaste listan skickas (och skickas om)
    bekraftad = false;
    const kropp = JSON.stringify({ table, namn: namn() ?? "", insatser: lista, stanger });
    const forsoka = async () => {
      if (min !== gen || kropp === skickad) return;
      // ett POST i taget: en äldre lista som fortfarande är på väg får aldrig landa efter en nyare
      while (iFlykt) { try { await iFlykt; } catch {} if (min !== gen) return; }
      skickad = kropp;
      let igen = true, osaker = false;
      const forfragan = fetch("/api/roulette/bets", { method: "POST", headers: { "Content-Type": "application/json" }, body: kropp, credentials: "same-origin", ...medTid(POST_MS) });
      iFlykt = forfragan;
      try {
        const r = await forfragan;
        if (r.ok) { if (min === gen) { if (forsok) meddela("ok", stanger); forsok = 0; bekraftad = true; } return; }
        skickad = "";
        const j = await r.json().catch(() => ({}));
        if (r.status === 503 && j?.omstart === true) satt("omstart");
        else if ([400, 401, 403, 409, 429].includes(r.status)) {
          // nekad: ingen ny sändning; serverns faktiska läge och orsak (operatörens stopp ingår i 409)
          igen = false;
          if (min !== gen) return;
          await lagetNu();
          meddela(r.status === 409 && !j?.stopp && /closed/i.test(j?.error ?? "") ? "stangd" : "fel", stanger, j?.error ?? `HTTP ${r.status}`);
          return;
        }
      } catch (e) { skickad = ""; osaker = true; }                    // inget svar (timeout eller nätet): utfallet är okänt
      finally { if (iFlykt === forfragan) iFlykt = null; }
      if (!igen || min !== gen) return;
      if (osaker) {
        // gick den fram ändå? servern får avgöra innan sidan säger "inte lagd"
        meddela("osaker", stanger);
        await lagetNu();
        if (min !== gen) return;
        if (lika(minaFor(stanger), lista)) { skickad = kropp; forsok = 0; bekraftad = true; meddela("ok", stanger); return; }
      }
      // ett nytt försök så länge rundan är öppen (0,5, 1, 2 och sedan högst 4 s); hann den stänga visas serverns läge
      if (Number.isFinite(stanger) && nu() < stanger - 300) {
        forsok++; meddela("forsoker", stanger);
        skickaTimer = setTimeout(forsoka, Math.min(4000, 500 * 2 ** (forsok - 1)));
      } else { await lagetNu(); if (min === gen) { bekraftad = lika(minaFor(stanger), lista); meddela(bekraftad ? "ok" : "stangd", stanger); } }
    };
    skickaTimer = setTimeout(forsoka, 150);
  }

  return {
    async starta() { await hamta(); nasta(); return lage; },
    stoppa() { stoppad = true; clearTimeout(timer); },
    nu, lokalt: (t) => performance.now() + (t - nu()),
    get lage() { return lage; },
    runda: (nr) => lage?.rundor.find((r) => r.nr === nr) ?? null,
    get aktuell() { return lage?.rundor.at(-1) ?? null; },
    fragaNu() { clearTimeout(timer); hamta().catch(missat).finally(nasta); },
    skicka,
    // har servern sidans senaste lista? (nej = något är på väg, okänt eller nekat: vid stängningen gäller serverns lista)
    get bekraftad() { return bekraftad && !iFlykt; },
  };
}
