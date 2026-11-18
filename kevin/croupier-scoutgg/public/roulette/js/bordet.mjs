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
// vantar(): sidan väntar bakom laddningsskärmen på en godkänd GPU (js/grind.mjs; servern provar då arbetaren direkt)
// styck(): ms den här spelaren behöver för att hämta och avkoda en munbit (segt internet), följer med varje fråga: servern
// räknar försprånget för hennes repliker till bordet ur den långsammaste spelarens
// vy: "m" för mobilens klient, "d" för desktopens (servern räknar vilka som är vid bordet, läget vid)
export function skapaBordet({ table = "", namn = () => null, vidLage = () => {}, styck = () => 0, vantar = () => false, vy = "d" } = {}) {
  const prov = [];                                                   // [rtt, offset] för de senaste svaren
  let offset = 0, lage = null, timer = null, stoppad = false, fel = 0;
  const nu = () => Date.now() + offset;

  async function hamta() {
    const t0 = Date.now();
    const b = Math.round(styck() || 0);
    const r = await fetch(`/api/roulette/round?table=${encodeURIComponent(table)}${b ? `&styck=${b}` : ""}${vantar() ? "&vantar=1" : ""}&vy=${vy}`, { cache: "no-store", credentials: "same-origin" });
    if (!r.ok) throw Error(`round ${r.status}`);
    const s = await r.json(), t1 = Date.now();
    prov.push([t1 - t0, s.nu - (t0 + t1) / 2]); if (prov.length > 10) prov.shift();
    offset = [...prov].sort((a, b) => a[0] - b[0])[0][1];
    lage = s; fel = 0;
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
    timer = setTimeout(() => hamta().catch(() => { fel++; }).finally(nasta), Math.max(200, vanta));
  }

  let skickaTimer = null, skickad = "";
  function skicka(lista, stanger) {
    clearTimeout(skickaTimer);
    if (!lista.length && !skickad) return;                           // inget lagt och inget skickat: inget att ta tillbaka
    skickaTimer = setTimeout(async () => {
      const kropp = JSON.stringify({ table, namn: namn() ?? "", insatser: lista, stanger });
      if (kropp === skickad) return;
      skickad = kropp;
      try {
        const r = await fetch("/api/roulette/bets", { method: "POST", headers: { "Content-Type": "application/json" }, body: kropp, credentials: "same-origin" });
        if (!r.ok) { skickad = ""; console.warn("insatserna:", r.status, (await r.json().catch(() => ({}))).error ?? ""); }
      } catch (e) { skickad = ""; console.warn("insatserna:", e.message); }
    }, 150);
  }

  return {
    async starta() { await hamta(); nasta(); return lage; },
    stoppa() { stoppad = true; clearTimeout(timer); },
    nu, lokalt: (t) => performance.now() + (t - nu()),
    get lage() { return lage; },
    runda: (nr) => lage?.rundor.find((r) => r.nr === nr) ?? null,
    get aktuell() { return lage?.rundor.at(-1) ?? null; },
    fragaNu() { clearTimeout(timer); hamta().catch(() => { fel++; }).finally(nasta); },
    skicka,
    // påfyllning på servern: serverns nya saldo, eller felet (t.ex. saldot är inte tomt)
    async fyll() {
      const r = await fetch("/api/roulette/refill", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ table }), credentials: "same-origin" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(j.error ?? `refill ${r.status}`);
      return j.saldo;
    },
  };
}
