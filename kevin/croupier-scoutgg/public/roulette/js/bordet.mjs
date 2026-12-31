// Det delade bordet (Emil 2 nov): rundorna går på serverns klocka, var 35:e sekund om någon satsat (server/roulette-rounds.mjs).
// Sidan frågar efter läget (GET /api/roulette/round) varje sekund och tätare kring rundans stängning, räknar ut
// skillnaden mot serverns klocka (det svar som gick snabbast av de senaste) och skickar spelarens insatser (POST
// /api/roulette/bets, hela listan varje gång) strax efter varje ändring.
//   nu()            serverns klocka nu (ms)
//   lokalt(t)       serverns tid t som performance.now()-tid
//   lage            senaste svaret: { nu, period, lead, rundor: [förra, aktuella], historik, kropp (bordets klippkedja, samma
//                   för alla, Emil 5 nov), tal (hennes repliker till bordet), chatt (den delade chatten) }
//   runda(nr)       en runda ur senaste svaret
//   skicka(lista, stanger)   insatserna till den öppna rundan (efter 150 ms utan ny ändring); servern drar dem från saldot
//   fyll()          påfyllning på servern (POST /api/roulette/refill): serverns nya saldo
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
import { serverText } from "./text.mjs";
// SV2-885 part 8: the server's refusals and the operator's stop in the table's language (text.mjs srv by key)
const LANG = (() => { try { return new URLSearchParams(globalThis.location?.search ?? "").get("lang") ?? "en"; } catch { return "en"; } })();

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
    const nyttStopp = typeof s.stopp === "string" && s.stopp ? serverText({ key: s.stoppKey, values: s.stoppValues, error: s.stopp }, LANG) : null;   // operatören stoppade bordet eller spelaren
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

  // harServern: den senaste listan (kroppen) som servern bekräftat (2xx, eller samma lista i serverns läge); null = okänt
  // forsokt: rundor (stanger) som sidan har försökt skicka till: en tom lista dit skickas alltid (den kan ha landat)
  let skickaTimer = null, harServern = null, forsok = 0, gen = 0, iFlykt = null, bekraftad = true;
  const forsokt = new Set();
  const minaFor = (stanger) => lage?.rundor?.find((r) => r.stangerAt === stanger)?.mina ?? [];
  const lika = (a, b) => JSON.stringify([...a].sort((x, y) => x.id.localeCompare(y.id))) === JSON.stringify([...b].sort((x, y) => x.id.localeCompare(y.id)));
  // kand = false: serverns lista är okänd (frågan om läget fick inget svar): sidan får inte visa den senaste pollen som serverns
  const meddela = (typ, stanger, orsak = null, kand = true) => { try { vidInsatser(typ, kand ? minaFor(stanger) : null, orsak); } catch {} };
  // serverns faktiska läge (en ny fråga, inte den senaste pollen) innan sidan säger något om insatserna: true om svaret kom
  const lagetNu = async () => { try { await hamta(); return true; } catch (e) { missat(e); return false; } };
  const STANGD = /^Betting is closed$/i;                              // serverns ord för en stängd satsning (inte operatörens "closed")
  function skicka(lista, stanger) {
    clearTimeout(skickaTimer); forsok = 0;
    const min = ++gen;                                               // alltid: ett äldre försök som väntar gäller inte längre
    // inget lagt, inget skickat till rundan från den här sidan och inget hos servern enligt senaste läget: inget att ta tillbaka
    // (Ian N1: efter ett osäkert POST skickas tomt; Ian X1: efter en reload finns serverns insatser bara i läget, inte i forsokt)
    if (!lista.length && !forsokt.has(stanger) && !minaFor(stanger).length) { bekraftad = true; return; }
    bekraftad = false;
    const kropp = JSON.stringify({ table, namn: namn() ?? "", insatser: lista, stanger });
    const forsoka = async () => {
      // ett POST i taget: en äldre lista som fortfarande är på väg får aldrig landa efter en nyare
      while (iFlykt) { try { await iFlykt; } catch {} }
      if (min !== gen) return;
      // servern har redan exakt den här listan (A→B→A medan A var på väg och gick fram; Ian N4)
      if (kropp === harServern) { bekraftad = true; if (forsok) meddela("ok", stanger); forsok = 0; return; }
      forsokt.add(stanger);
      let igen = true, osaker = false;
      const forfragan = fetch("/api/roulette/bets", { method: "POST", headers: { "Content-Type": "application/json" }, body: kropp, credentials: "same-origin", ...medTid(POST_MS) });
      iFlykt = forfragan;
      try {
        const r = await forfragan;
        if (r.ok) { harServern = kropp; if (min === gen) { if (forsok) meddela("ok", stanger); forsok = 0; bekraftad = true; } return; }
        harServern = null;
        const j = await r.json().catch(() => ({}));
        if (r.status === 503 && j?.omstart === true) satt("omstart");
        else if ([400, 401, 403, 409, 429].includes(r.status)) {
          // nekad: ingen ny sändning; serverns faktiska läge och orsak (operatörens stopp ingår i 409)
          igen = false;
          if (min !== gen) return;
          const fick = await lagetNu();
          if (min !== gen) return;                                   // spelaren hann ändra under frågan (Ian N3): den nya listan gäller
          meddela(r.status === 409 && (j?.key === "betting_closed" || STANGD.test(j?.error ?? "")) ? "stangd" : "fel", stanger, j?.error ? serverText(j, LANG) : `HTTP ${r.status}`, fick);
          return;
        }
      } catch (e) { harServern = null; osaker = true; }               // inget svar (timeout eller nätet): utfallet är okänt
      finally { if (iFlykt === forfragan) iFlykt = null; }
      if (!igen || min !== gen) return;
      if (osaker) {
        // gick den fram ändå? servern får avgöra innan sidan säger "inte lagd"; utan svar är det fortfarande okänt (Ian N2)
        meddela("osaker", stanger);
        const fick = await lagetNu();
        if (min !== gen) return;
        if (fick && lika(minaFor(stanger), lista)) { harServern = kropp; forsok = 0; bekraftad = true; meddela("ok", stanger); return; }
      }
      // ett nytt försök så länge rundan är öppen (0,5, 1, 2 och sedan högst 4 s); hann den stänga visas serverns läge
      if (Number.isFinite(stanger) && nu() < stanger - 300) {
        forsok++; meddela("forsoker", stanger);
        skickaTimer = setTimeout(forsoka, Math.min(4000, 500 * 2 ** (forsok - 1)));
      } else {
        const fick = await lagetNu();
        if (min !== gen) return;
        if (!fick) { meddela("osaker", stanger, null, false); return; }   // okänt: vid stängningen gäller serverns lista (spel.mjs)
        bekraftad = lika(minaFor(stanger), lista);
        if (bekraftad) harServern = kropp;
        meddela(bekraftad ? "ok" : "stangd", stanger);
      }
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
    // påfyllning på servern: serverns nya saldo, eller felet (t.ex. saldot är inte tomt)
    async fyll() {
      const r = await fetch("/api/roulette/refill", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ table }), credentials: "same-origin" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(j.error ? serverText(j, LANG) : `refill ${r.status}`);
      return j.saldo;
    },
  };
}
