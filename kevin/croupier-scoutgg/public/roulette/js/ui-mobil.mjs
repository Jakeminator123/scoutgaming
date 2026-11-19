// Mobilens gränssnitt (Emil 10–12 nov, designen R4: croupier-consult/roulette/mockups/34_2026-11-10_mobil-design/BESLUT.md).
// Samma spel som desktopens js/ui.mjs och samma gränssnitt mot spel.mjs (S, las, bekrafta, landat, vinst, klar, nedrakning,
// nyRunda …), så att spelet inte vet vilken vy som visas. Ingen topprad (Emil 13 nov): meny, ljud och regler är knappar
// bredvid bordet. Uppifrån: bildfönstret (scenens utsnitt, js/vy.mjs),
// bandet (guldlinjen = tiden som är kvar, fasen, de senaste numren), det stående satsbordet med markerna till vänster och
// knappkolumnen till höger, och sidfoten. Bilden på Astrid och hjulet hålls ren: det enda som ligger på den är resultatbrickan.
// Bordet är desktopens (filten i guldram, den rundade nollan, samma färger och linjer) ställt på högkant: nollan överst, 1–36 i tolv rader om tre, till vänster de jämna chanserna och dussinen, nederst
// kolumnerna (2:1). Ett tryck mitt i ett fält är ett rakt nummer; på linjen mellan två nummer en delning, i korset ett
// hörn, på radens vänsterkant en gata, på vänsterkanten mellan två rader en sexrad, mot nollan delning/trio/första fyra
// (samma satsnings-id som desktop och motorn, js/regler.mjs).
import { pocketColor, LIMITS as MOTORNS, BET_BY_ID, BETS, retur } from "./regler.mjs";
import { FARGER, NEDRAKNING_MS } from "./konfig.mjs";
import { sprak } from "./text.mjs";
import { mobilMatt, NOLLA } from "./vy.mjs";

let { t: T, fmt, kort, betNamn } = sprak("en");
const FV = Object.entries(FARGER).map(([v, c]) => [+v, c]).sort((a, b) => a[0] - b[0]);
const valorFarg = (b) => [...FV].reverse().find(([v]) => b >= v)?.[1] ?? FV[0][1];
const kortBelopp = (b) => (b >= 1000 ? (b % 1000 ? (b / 1000).toFixed(1) : b / 1000) + "k" : kort(b));
function marker(b, kl = "", stil = "", attr = "") {
  const c = valorFarg(b), txt = kortBelopp(b);
  return `<span class="m-chip${c === "#e9e2d0" ? " ljus" : ""}${txt.length > 3 ? " langre" : txt.length > 2 ? " lang" : ""}${kl}"${attr} style="--c:${c};${stil}">${txt}</span>`;
}
const svg = (p, vb = "0 0 24 24") => `<svg viewBox="${vb}" aria-hidden="true">${p}</svg>`;
const IK = {
  meny: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  ljudPa: '<path d="M4 10v4h3l4 3V7L7 10H4z"/><path d="M15 9a4 4 0 0 1 0 6M17.5 6.5a7.5 7.5 0 0 1 0 11"/>',
  ljudAv: '<path d="M4 10v4h3l4 3V7L7 10H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  regler: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14"/><path d="M12 17h.01"/>',
  chatt: '<path d="M5 5h14v10H9l-4 4z"/>',
  stat: '<path d="M6 19v-8M12 19V5M18 19v-6"/>',
  angra: '<path d="M9 6 4 11l5 5"/><path d="M4 11h11a5 5 0 0 1 0 10h-4"/>',
  upprepa: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/>',
  spela: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
  ned: '<path d="M6 9l6 6 6-6"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  hel: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  fram: '<path d="M9 6l6 6-6 6"/>',
};
const DOLLY = `<svg class="m-dolly-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5a3.2 3.2 0 0 1 2.1 5.6l1.1 4.1H8.8l1.1-4.1A3.2 3.2 0 0 1 12 2.5zM8 13.5h8l1.2 5H6.8zM5.5 19.5h13v2.2h-13z" fill="#e8c56f" stroke="#7a5a1c" stroke-width=".8"/></svg>`;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// 100 rundors historik till statistiken (som desktop: de kända numren plus en fast följd bakåt)
function utokaHistorik(h) {
  let a = 2026; const ut = [...h];
  while (ut.length < 100) { a = (a * 1103515245 + 12345) >>> 0; ut.push((a >>> 8) % 37); }
  return ut;
}
const KVAL = "roulette.kvalitet";
const lasKval = () => { try { return localStorage.getItem(KVAL) ?? "hog"; } catch { return "hog"; } };

// bordets geometri i designpixlar (inom filtens ram): [0,32) jämna chanser · [32,64) dussin · [64,214) tre nummerkolumner
const U = 32, X0 = 2 * U, CW = 50, BB = X0 + 3 * CW, Z = NOLLA;
const UTE = ["low", "even", "red", "black", "odd", "high"];

export function skapaMobilUI(rot, { saldo, historik, nar, klocka, spela, ljud, kvalitet, pjasBild, bordVal = {}, namn = () => null, delad = false, vidInsatser = () => {} }) {
  ({ t: T, fmt, kort, betNamn } = sprak(bordVal.lang ?? "en"));
  const LIMITS = bordVal.granser ?? MOTORNS, VALORER = (bordVal.chips ?? [1, 5, 25, 100, 500]).map((v) => [v, valorFarg(v)]);
  const PAFYLLNING = bordVal.balance ?? saldo;
  const S = { saldo, historik: utokaHistorik(historik), insatser: new Map(), angra: [], senaste: null, vald: VALORER[Math.min(2, VALORER.length - 1)][0], fas: "satsa", resultat: null,
    tappad: false, tyst: false };   // tappad: ingen anslutning (markerna låsta); tyst: ritaMarker skickar inte (serverns lista ritas)
  let anslutningLage = "ok", stoppText = null;
  // banderollen överst: operatörens stopp går före anslutningen; markerna är låsta så länge någon av dem gäller (SV2-902)
  function ritaBanderoll() {
    const b = $(".m-anslutning"), las = anslutningLage !== "ok" || !!stoppText;
    S.tappad = las; rot.classList.toggle("tappad", las);
    b.textContent = stoppText ?? (anslutningLage === "omstart" ? T.restarting : T.connectionLost);
    b.classList.toggle("dold", !las); knappar();
  }
  const pling = (typ, d) => ljud?.spela(typ, d);
  const titel = `${esc(String(bordVal.namn ?? "Roulette").toUpperCase())} <b>·</b> ${esc(String(bordVal.dealerNamn ?? "Astrid").toUpperCase())}`;

  rot.innerHTML = `
    <div class="m-bricka dold" aria-live="polite"></div>
    <div class="m-band"><div class="m-linje"><i></i></div>
      <div class="m-fas"><span class="m-fas-v"></span><span class="m-fas-h"></span></div>
      <div class="m-hist"><em>${T.last}</em><span class="m-hn"></span></div></div>
    <div class="m-yta">
      <div class="m-kol m-kolv"><div class="m-kol-grupp"><button class="m-ib m-kn" data-ikon="meny" aria-label="${T.menu}">${svg(IK.meny)}</button>
          <button class="m-ib m-kn" data-ikon="ljud" aria-label="${T.sound}"></button></div>
      <div class="m-valorer">${VALORER.map(([v]) => `<button class="m-valor" data-valor="${v}" aria-label="${T.chip(v)}">${marker(v, " stor")}</button>`).join("")}</div></div>
      <div class="m-filt"><div class="m-bord"></div></div>
      <div class="m-kol">
        <div class="m-kol-grupp"><button class="m-ib m-kn m-chattknapp" data-gor="chatt" aria-label="${T.openChat(0)}">${svg(IK.chatt)}<b class="m-ny" hidden></b></button>
          <button class="m-ib m-kn" data-ikon="hist" aria-label="${T.stats}">${svg(IK.stat)}</button>
          <button class="m-ib m-kn" data-ikon="hjalp" aria-label="${T.rules}">${svg(IK.regler)}</button></div>
        <div class="m-kol-grupp"><button class="m-ib m-kn" data-gor="angra" aria-label="${T.holdUndo}">${svg(IK.angra)}</button>
          <button class="m-ib m-kn m-x2" data-gor="dubbla" aria-label="${T.double}">×2</button>
          <button class="m-ib m-kn${delad ? "" : " m-spela"}" data-gor="spela" aria-label="${delad ? T.repeatBet : T.play}">${svg(delad ? IK.upprepa : IK.spela)}</button></div>
      </div>
    </div>
    <div class="m-besked dold" role="status"><span class="m-btext"></span></div>
    <div class="m-anslutning dold" role="status" aria-live="polite"></div>
    <div class="m-kvitto dold" role="status" aria-live="polite"><span class="m-ktext"></span><button class="m-kstang" data-gor="kvittoBort" aria-label="${T.dismiss}">×</button></div>
    <footer class="m-fot"><span class="m-fot-v"><span>${T.balance} <b class="m-saldo"></b></span><span>${T.totalBet} <b class="m-insats"></b></span></span>
      <span class="m-vid" hidden>${svg(IK.person)}<span class="m-vid-t"></span></span><button class="m-fyll" data-gor="fyll" hidden>${T.topUp(fmt(PAFYLLNING))}</button></footer>
    <div class="m-ark m-panel" role="dialog" aria-modal="false" inert><div class="m-ark-topp"><span class="m-ark-titel"></span>
      <button class="m-ib m-tillbaka" data-gor="stang" aria-label="${T.backToTableLbl}">${T.backToTable}${svg(IK.ned)}</button></div><div class="m-ark-inne"></div></div>`;
  const $ = (s) => rot.querySelector(s), $$ = (s) => [...rot.querySelectorAll(s)];
  const bord = $(".m-bord");

  // ---------- bordet ----------
  let c = `<b class="m-c m-z" data-n="0" data-bet="straight-0" style="grid-row:1;grid-column:3/6"><span>0</span></b>`;
  UTE.forEach((id, i) => {
    const t = id === "red" ? '<i class="m-ruta rod"></i>' : id === "black" ? '<i class="m-ruta svart"></i>' : `<span class="m-vt">${esc(T[id])}</span>`;
    c += `<b class="m-c m-o" data-bet="${id}" style="grid-row:${2 + i * 2}/${4 + i * 2};grid-column:1">${t}</b>`;
  });
  T.dozens.forEach((t, i) => c += `<b class="m-c m-o m-d" data-bet="dozen-${i + 1}" style="grid-row:${2 + i * 4}/${6 + i * 4};grid-column:2"><span class="m-vt">${esc(t)}</span></b>`);
  for (let n = 1; n <= 36; n++) c += `<b class="m-c m-n ${pocketColor(n) === "red" ? "r" : "k"}" data-n="${n}" data-bet="straight-${n}" style="grid-row:${Math.ceil(n / 3) + 1};grid-column:${((n - 1) % 3) + 3}">${n}</b>`;
  for (let j = 0; j < 3; j++) c += `<b class="m-c m-o m-s" data-bet="column-${j + 1}" style="grid-row:14;grid-column:${j + 3}">${T.column}</b>`;
  bord.innerHTML = c + `<div class="m-lager"></div><div class="m-klick"></div>`;
  const lager = $(".m-lager"), cell = (n) => bord.querySelector(`[data-n="${n}"]`), falt = (id) => bord.querySelector(`.m-c[data-bet="${id}"]`);
  const RAD = () => mobilMatt().rad;
  const radIx = (n) => Math.floor((n - 1) / 3), kolIx = (n) => (n - 1) % 3;
  const mx = (j) => X0 + CW * (j + 0.5), my = (i) => Z + RAD() * (i + 0.5);

  // tryckpunkten (i bordets egna pixlar) → satsnings-id
  function traffa(x, y) {
    const rad = RAD(), nere = Z + 12 * rad;
    if (x < 0 || x >= BB || y < 0 || y >= nere + rad) return null;
    if (y >= nere) return x >= X0 ? `column-${Math.min(2, Math.floor((x - X0) / CW)) + 1}` : null;
    const EX = 11, EY = Math.max(4.5, rad * 0.2);                      // kantzonerna mot grannfälten
    if (y < Z) {                                                      // nollan; dess underkant mot första raden: delning, trio, första fyra
      if (x < X0 - 6) return null;
      if (y < Z - EY - 1) return "straight-0";
      return traffa(Math.max(x, X0), Z + 1);
    }
    const i = Math.min(11, Math.floor((y - Z) / rad));
    if (x < U) return UTE[Math.floor(i / 2)];
    if (x < X0 - EX * 0.6) return `dozen-${Math.floor(i / 4) + 1}`;
    const j = x < X0 ? 0 : Math.min(2, Math.floor((x - X0) / CW)), n = i * 3 + j + 1;
    const lx = x - (X0 + j * CW), ly = y - (Z + i * rad);
    const L = lx < EX, R = lx > CW - EX && j < 2, Tk = ly < EY, Bk = ly > rad - EY && i < 11;
    if (Tk && i === 0) {                                              // mot nollan
      if (L && j === 0) return "first-four";
      if ((L && j === 1) || (R && j === 0)) return "trio-1";
      if ((L && j === 2) || (R && j === 1)) return "trio-2";
      return `split-0-${n}`;
    }
    if (L && j === 0) {                                               // radens vänsterkant: gata, eller sexrad mellan två rader
      if (Tk) return `line-${(i - 1) * 3 + 1}`;
      if (Bk) return `line-${i * 3 + 1}`;
      return `street-${i * 3 + 1}`;
    }
    const jj = L ? j - 1 : R ? j + 1 : null, ii = Tk ? i - 1 : Bk ? i + 1 : null;
    if (jj !== null && ii !== null) return `corner-${Math.min(i, ii) * 3 + Math.min(j, jj) + 1}`;
    if (jj !== null) { const a = i * 3 + Math.min(j, jj) + 1; return `split-${a}-${a + 1}`; }
    if (ii !== null) { const a = Math.min(i, ii) * 3 + j + 1; return `split-${a}-${a + 3}`; }
    return `straight-${n}`;
  }
  // markerns plats för ett id (bordets pixlar)
  function plats(id) {
    const b = BET_BY_ID[id], t = b.numbers, rad = RAD();
    if (id === "straight-0") return [X0 + CW * 1.5, Z * 0.58];           // raka nummer: mitt på fältet, som på desktop
    if (b.type === "straight") return [mx(kolIx(t[0])), my(radIx(t[0]))];
    if (b.type === "column") return [mx(+id.split("-")[1] - 1), Z + 12.5 * rad];
    if (b.type === "dozen") { const d = +id.split("-")[1] - 1; return [X0 - U / 2, Z + rad * (d * 4 + 3.3)]; }   // under texten
    if (b.type === "outside") return [U / 2, Z + rad * (UTE.indexOf(id) * 2 + 1)];
    if (id === "first-four") return [X0, Z];
    if (id === "trio-1") return [X0 + CW, Z];
    if (id === "trio-2") return [X0 + CW * 2, Z];
    if (t[0] === 0) return [mx(kolIx(t[1])), Z];                       // split-0-n
    if (b.type === "street") return [X0, my(radIx(t[0]))];
    if (b.type === "line") return [X0, Z + rad * (radIx(t[0]) + 1)];
    return [t.reduce((a, n) => a + mx(kolIx(n)), 0) / t.length, t.reduce((a, n) => a + my(radIx(n)), 0) / t.length];   // delning, hörn
  }
  const totalt = () => [...S.insatser.values()].reduce((a, b) => a + b, 0);
  let nyId = null, uppe = false;
  function ritaMarker() {
    const N = S.resultat, vinst = N !== null && S.fas === "vinst";
    lager.querySelectorAll(".m-chip").forEach((m) => m.remove());
    lager.insertAdjacentHTML("afterbegin", [...S.insatser].map(([id, b]) => {
      const [x, y] = plats(id);
      return marker(b, (vinst ? (BET_BY_ID[id].numbers.includes(N) ? " vann" : " forlorade") : "") + (id === nyId ? " ny" : ""),
        `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px`, ` data-bet="${id}"`);
    }).join(""));
    nyId = null;
    if (delad && S.fas === "satsa" && !S.tyst) vidInsatser([...S.insatser].map(([id, amount]) => ({ id, amount })));
    $(".m-insats").textContent = fmt(totalt());
    if (S.fas === "satsa") visaSaldo(S.saldo - totalt());
    knappar();
  }
  // det som går att lägga till: saldo minus lagda marker (efter en runda börjar nästa satsning från noll), inom bordets max
  const ledigtSaldo = () => S.fas === "klar" ? Math.min(S.saldo, LIMITS.maxTotal) : Math.min(S.saldo - totalt(), LIMITS.maxTotal - totalt());
  const kanUpprepa = () => !!S.senaste && (S.fas === "klar" || (S.fas === "satsa" && !S.insatser.size));
  function knappar() {
    const satsa = S.fas === "satsa" || S.fas === "klar";
    if (S.fas !== "las") uppe = false;
    bord.classList.toggle("las", S.fas === "las" && !uppe);
    // "No more bets": bordet glider ned och bildfönstret växer till hela bilden, tills kulan har landat (brickan visas): då kommer bordet
    // genast upp i full storlek, så att man ser om man har vunnit
    rot.parentElement?.classList.toggle("nere", S.fas === "las" && !uppe);
    $(".m-valorer").classList.toggle("las", !satsa);
    $('[data-gor="angra"]').classList.toggle("av", !S.angra.length || S.fas !== "satsa");
    $('[data-gor="dubbla"]').classList.toggle("av", !S.insatser.size || S.fas !== "satsa");
    for (const sp of $$('[data-gor="spela"]')) {
      if (delad) sp.classList.toggle("av", !kanUpprepa());
      else {
        const upprepa = S.fas === "klar" && !!S.senaste, kan = upprepa || (S.fas === "satsa" && S.insatser.size > 0);
        sp.classList.toggle("av", !kan);
        if (sp.classList.contains("m-spela")) { sp.innerHTML = svg(upprepa ? IK.upprepa : IK.spela); sp.setAttribute("aria-label", upprepa ? T.repeatBet : T.play); }
      }
    }
    if (S.fas === "satsa") visaSaldo(S.saldo - totalt());
    const ledigt = ledigtSaldo();
    if (satsa && S.vald > ledigt) { const ok = [...VALORER].reverse().find(([v]) => v <= ledigt); if (ok) S.vald = ok[0]; }   // vald valör går inte: närmaste mindre
    $$(".m-valor").forEach((b, i) => {
      const av = satsa && VALORER[i][0] > ledigt;
      b.classList.toggle("av", av); b.classList.toggle("vald", VALORER[i][0] === S.vald);
      b.setAttribute("aria-label", av ? T.chipNoFunds(VALORER[i][0]) : T.chip(VALORER[i][0])); b.setAttribute("aria-pressed", String(VALORER[i][0] === S.vald));
    });
    // saldot slut: påfyllningen i sidfoten, i stället för antalet vid bordet
    const slut = satsa && S.saldo < LIMITS.min && !S.insatser.size;
    $(".m-fyll").hidden = !slut; $(".m-vid").classList.toggle("undan", slut);
    if (!satsa) dolj();                                               // ett besked om insatserna hör inte hemma under snurret
    ritaBand();
  }
  // ---------- bandet under bilden: guldlinjen (tiden som är kvar), fasen och sekunderna ----------
  let nedr = null, oppnarOm = null, bandNyckel = "";
  function ritaBand() {
    const band = $(".m-band"), linje = $(".m-linje i");
    let lage, v, h, u = 0;
    if (nedr !== null && (S.fas === "satsa" || S.fas === "klar")) {
      const sek = Math.max(1, Math.ceil(nedr / 1000));
      lage = sek <= 3 ? "sist" : sek <= 5 ? "sen" : "oppen"; v = sek <= 5 ? T.lastBets : T.placeBets; h = T.secs(sek); u = Math.min(1, nedr / NEDRAKNING_MS);
    } else if (S.fas === "las") { lage = "snurr"; v = T.noMoreBets; h = T.goodLuck; u = 1; }
    else if (!delad && (S.fas === "satsa" || S.fas === "klar")) { lage = "oppen"; v = T.placeBets; h = S.insatser.size || (S.fas === "klar" && S.senaste) ? T.tapPlay : ""; u = 1; }
    else { lage = "nasta"; v = T.nextRound; const s = oppnarOm !== null && oppnarOm > 0 ? Math.ceil(oppnarOm / 1000) : 0; h = s > 0 && s < 60 ? T.betsOpenIn(s) : ""; }
    linje.style.transform = `scaleX(${u.toFixed(4)})`;
    const nyckel = `${lage}|${v}|${h}`;
    if (nyckel === bandNyckel) return;
    bandNyckel = nyckel;
    band.dataset.lage = lage;
    $(".m-fas-v").textContent = v; $(".m-fas-h").textContent = h;
  }
  // besked till spelaren (gränser, saldo, vilken kombination det blev): en kort rad i bandet, över de senaste numren, så att
  // varken bilden, bordet eller markerna skyms
  let tipsTimer = null;
  function visaBesked(t) {
    const b = $(".m-besked"); $(".m-btext").textContent = t; b.classList.remove("dold", "ny"); void b.offsetWidth; b.classList.add("ny");
    clearTimeout(tipsTimer); tipsTimer = setTimeout(dolj, 2400);
  }
  function dolj() { clearTimeout(tipsTimer); $(".m-besked").classList.add("dold"); }
  const tips = (t) => visaBesked(t);
  const spelarNamn = () => { try { return namn() || localStorage.getItem("astrid.name") || T.you; } catch { return T.you; } };
  function visaSaldo(v, upp = false) { const e = $(".m-saldo"); e.textContent = fmt(v); e.classList.toggle("upp", upp); }
  // det nyss dragna numret står i guld tills nästa satsning stängs (ny: det glider in just nu)
  let guld = false;
  function ritaHistorik(ny = false) {
    if (ny) guld = true;
    $(".m-hn").innerHTML = S.historik.slice(0, 12).map((n, i) => `<i class="${pocketColor(n)}${guld && i === 0 ? ` senast${ny ? " in" : ""}` : ""}">${n}</i>`).join("");
  }
  // rundans vinnare: en rad på resultatbrickan (antal och summa); listan med namn finns på desktop
  let vinnarRad = null;
  function visaVinnare(lista) {
    vinnarRad = lista?.length ? T.playersWon(lista.length, kort(lista.reduce((a, v) => a + v.belopp, 0))) : null;
    const e = $(".m-bricka .m-br-v"); if (!e) return;
    e.hidden = !vinnarRad;
    if (vinnarRad) e.innerHTML = `<b>${esc(vinnarRad[0])}</b>${esc(vinnarRad[1])}<b>${esc(vinnarRad[2])}</b>`;
  }
  function resultatBricka(n) {
    const e = $(".m-bricka");
    e.innerHTML = `<span class="m-br-nr ${pocketColor(n)}">${n}</span><div class="m-br-t"><span class="m-br-e">${esc(T.props(n)).toUpperCase()}</span><span class="m-br-du" hidden></span><span class="m-br-v" hidden></span></div>`;
    e.classList.remove("dold", "ny"); void e.offsetWidth; e.classList.add("ny");
    visaVinnare(null);
  }
  const brickaBort = () => $(".m-bricka").classList.add("dold");

  // ---------- satsa ----------
  function sparaAngra() { S.angra.push(new Map(S.insatser)); if (S.angra.length > 60) S.angra.shift(); }
  function nyttBord() {                                               // efter en runda: sopa bordet innan nästa satsning
    if (S.fas !== "klar") return;
    S.fas = "satsa"; S.resultat = null; S.insatser.clear(); S.angra = [];
    bord.classList.remove("vinst");
    bord.querySelectorAll(".vinnare,.traff,.landad").forEach((e) => e.classList.remove("vinnare", "traff", "landad"));
    lager.querySelectorAll(".m-dolly,.m-tagg").forEach((e) => { e.classList.add("bort"); setTimeout(() => e.remove(), 400); });
    brickaBort();
  }
  // bordet städas av sig självt när vinsterna visats några sekunder (som desktop, Emil 6 nov); UPPREPA finns kvar
  const STADA_MS = 5000;
  function stada() {
    if (S.fas !== "klar") return;
    nyttBord();
    lager.querySelectorAll(".m-chip").forEach((m) => m.classList.add("bort"));
    setTimeout(() => { if (S.fas === "satsa" && !S.insatser.size) ritaMarker(); }, 380);
    knappar();
  }
  function blinka(id) {                                               // fälten som ingår i satsningen blinkar till (tryckets kvitto)
    const f = falt(id), els = f && !f.dataset.n ? [f] : BET_BY_ID[id].numbers.map(cell);
    for (const e of els) { e.classList.remove("tryck"); void e.offsetWidth; e.classList.add("tryck"); }
  }
  function lagg(id, belopp) {
    if (S.tappad) { tips(stoppText ?? T.connectionLost); return; }    // ingen anslutning eller operatörens stopp: inga nya insatser
    nyttBord();
    if (S.fas !== "satsa") return;
    const nu = S.insatser.get(id) ?? 0, tot = totalt();
    if (belopp > S.saldo - tot) { tips(S.saldo - tot < LIMITS.min ? T.noFunds : T.noFundsFor(kort(belopp))); return; }
    const b = Math.min(belopp, LIMITS.maxPerBet - nu, LIMITS.maxTotal - tot);   // fältets och bordets max: fyll upp till gränsen
    if (b < LIMITS.min) { tips(nu >= LIMITS.maxPerBet ? T.maxPerBet(kort(LIMITS.maxPerBet)) : T.maxTotal(kort(LIMITS.maxTotal))); return; }
    sparaAngra(); S.insatser.set(id, nu + b); nyId = id; pling("marker", { valor: b }); blinka(id);
    if (b < belopp) tips(T.capped(kort(nu + b)));
    ritaMarker();
  }
  let upprepadVid = -1e9;
  function gor(vad) {
    if (vad === "kvittoBort") { $(".m-kvitto").classList.add("dold"); return; }
    if (S.tappad && ["angra", "dubbla", "rensa", "spela", "fyll"].includes(vad)) { tips(stoppText ?? T.connectionLost); return; }
    if (vad === "fyll") { S.saldo += PAFYLLNING; pling("marker", { valor: 500 }); visaSaldo(S.saldo - (S.fas === "satsa" ? totalt() : 0)); knappar(); return; }
    if (vad === "stang") { stangPanel(); return; }
    if (vad === "spela" && delad) {                                   // det delade bordet: bara UPPREPA, rundan startar av sig själv
      if (!kanUpprepa()) return;
      nyttBord();
      const sum = [...S.senaste.values()].reduce((a, b) => a + b, 0);
      if (sum > S.saldo) { tips(T.noFundsRepeat); ritaMarker(); return; }
      sparaAngra(); S.insatser = new Map(S.senaste); ritaMarker(); pling("marker", { valor: 100 });
      return;
    }
    if (vad === "spela") {
      if (S.fas === "klar" && S.senaste) {                          // UPPREPA: samma insatser igen
        nyttBord();
        const sum = [...S.senaste.values()].reduce((a, b) => a + b, 0);
        if (sum > S.saldo) { tips(T.noFundsRepeat); ritaMarker(); return; }
        sparaAngra(); S.insatser = new Map(S.senaste); ritaMarker(); pling("marker", { valor: 100 }); upprepadVid = performance.now(); return;
      }
      if (S.fas !== "satsa" || !S.insatser.size) return;
      if (performance.now() - upprepadVid < 450) return;              // dubbeltryck på UPPREPA startar inte rundan
      const sum = totalt();
      if (sum > S.saldo) { tips(T.noFunds); return; }
      S.senaste = new Map(S.insatser); S.saldo -= sum; S.fas = "las"; visaVinnare(null);
      if (guld) { guld = false; ritaHistorik(); }
      visaSaldo(S.saldo); knappar();
      spela([...S.insatser].map(([id, amount]) => ({ id, amount })));
      return;
    }
    if (S.fas !== "satsa") return;
    if (vad === "angra" && S.angra.length) { S.insatser = S.angra.pop(); ritaMarker(); pling("mjuk"); }
    if (vad === "rensa" && S.insatser.size) { sparaAngra(); S.insatser.clear(); ritaMarker(); pling("mjuk"); tips(T.cleared); }
    if (vad === "dubbla" && S.insatser.size) {
      const fore = new Map(S.insatser), sum = totalt();
      if (sum * 2 > Math.min(LIMITS.maxTotal, S.saldo)) { tips(sum * 2 > LIMITS.maxTotal ? T.maxTotal(kort(LIMITS.maxTotal)) : T.noFunds); return; }
      if ([...fore.values()].some((b) => b * 2 > LIMITS.maxPerBet)) { tips(T.maxPerBet(kort(LIMITS.maxPerBet))); return; }
      sparaAngra(); for (const [id, b] of fore) S.insatser.set(id, b * 2); ritaMarker(); pling("marker", { valor: 100 });
    }
  }
  // tryck på bordet: offsetX/Y är i bordets egna pixlar (även genom sidans skalning)
  const klick = $(".m-klick");
  klick.addEventListener("click", (e) => { const id = traffa(e.offsetX, e.offsetY); if (id) lagg(id, S.vald); });
  // ångra: ett tryck tar tillbaka det senaste, ett långt tryck (0,6 s) rensar bordet
  let hallTimer = null, hallen = false;
  const angraKn = $('[data-gor="angra"]');
  angraKn.addEventListener("pointerdown", () => { hallen = false; clearTimeout(hallTimer); hallTimer = setTimeout(() => { hallen = true; gor("rensa"); }, 600); });
  for (const h of ["pointerup", "pointerleave", "pointercancel"]) angraKn.addEventListener(h, () => clearTimeout(hallTimer));
  angraKn.addEventListener("contextmenu", (e) => e.preventDefault());
  rot.addEventListener("click", (e) => {
    const v = e.target.closest("[data-valor]"); if (v) { if (!v.classList.contains("av")) { S.vald = +v.dataset.valor; pling("mjuk"); knappar(); } return; }
    const g = e.target.closest("[data-gor]");
    if (g) { if (g.dataset.gor === "angra" && hallen) { hallen = false; return; } gor(g.dataset.gor); return; }
    const ik = e.target.closest("[data-ikon]"); if (ik) ikon(ik.dataset.ikon);
  });
  rot.addEventListener("m-ark", (e) => { if (e.detail === "chatt") stangPanel(); });   // chatten öppnas: ett öppet ark stängs
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") { stangPanel(); return; }
    if (oppen || /^(INPUT|TEXTAREA)$/.test(e.target?.tagName ?? "")) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z")) { gor("angra"); e.preventDefault(); }
    else if (e.key === " " || e.key === "Enter") { if (e.repeat) return; gor("spela"); e.preventDefault(); document.activeElement?.blur?.(); }
  });

  // ---------- toppradens knappar och arken (regler, statistik, meny) ----------
  let oppen = null;
  const panel = $(".m-panel");
  function visaLjudIkon() { const b = $('[data-ikon="ljud"]'); b.innerHTML = svg(ljud?.pa === false ? IK.ljudAv : IK.ljudPa); b.classList.toggle("avstangd", ljud?.pa === false); b.setAttribute("aria-pressed", String(ljud?.pa !== false)); }
  function ikon(k) {
    if (k === "ljud") { ljud?.satt({ pa: !ljud.pa }); visaLjudIkon(); return; }
    if (k === "hel") { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}); return; }
    if (oppen === k) { stangPanel(); return; }
    oppnaPanel(k);
  }
  function stangPanel() {
    if (!oppen) return;
    oppen = null; panel.classList.remove("oppen"); panel.inert = true; rot.classList.remove("ark-oppet");
    $$("[data-ikon]").forEach((b) => b.classList.remove("aktiv"));
  }
  function oppnaPanel(k) {
    rot.dispatchEvent(new CustomEvent("m-ark", { detail: "panel" }));   // chatten fäller ihop sig (js/chatt-mobil.mjs)
    oppen = k; const p = $(".m-ark-inne");
    if (k === "meny") $(".m-ark-titel").innerHTML = titel;            // bordets namn står i menyn (det finns ingen topprad)
    else $(".m-ark-titel").textContent = (k === "hjalp" ? T.rulesTitle : T.statsTitle).toUpperCase();
    p.innerHTML = k === "hjalp" ? panelRegler() : k === "hist" ? panelStatistik() : panelMeny();
    p.scrollTop = 0;
    panel.inert = false; panel.classList.add("oppen"); rot.classList.add("ark-oppet");
    $$("[data-ikon]").forEach((b) => b.classList.toggle("aktiv", b.dataset.ikon === k));
    if (k === "meny") {
      const vol = p.querySelector('[name="volym"]');
      vol.addEventListener("input", () => { ljud?.satt({ volym: +vol.value / 100, pa: true }); visaLjudIkon(); p.querySelector(".m-volv").textContent = vol.value + "%"; p.querySelector('[name="ljudpa"]').checked = true; });
      p.querySelector('[name="ljudpa"]').addEventListener("change", (e) => { ljud?.satt({ pa: e.target.checked }); visaLjudIkon(); });
      for (const r of p.querySelectorAll('[name="kval"]')) r.addEventListener("change", () => { try { localStorage.setItem(KVAL, r.value); } catch {} kvalitet?.(r.value); });
      const nn = p.querySelector('[name="namn"]');
      nn.value = spelarNamn() === T.you ? "" : spelarNamn();
      const sparaNamn = () => rot.dispatchEvent(new CustomEvent("m-namn", { detail: nn.value }));
      nn.addEventListener("change", sparaNamn);
      nn.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") nn.blur(); });
    }
  }
  function panelRegler() {
    const typ = (t, id) => { const b = BETS.find((x) => x.type === t && (!id || x.id === id)); return [b.numbers.length, b.payout]; };
    const rader = [["straight"], ["split"], ["street"], ["trio"], ["corner", "corner-1"], ["corner", "first-four"], ["line"], ["dozen"], ["column"], ["outside"]]
      .map((r, i) => [T.rulesRows[i], ...r]);
    return `<p class="m-ingress">${T.rulesIntro(kort(LIMITS.min), kort(LIMITS.maxPerBet), kort(LIMITS.maxTotal))}</p>
      <table><thead><tr>${T.rulesHead.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>
      ${rader.map(([n, t, id]) => { const [k, p] = typ(t, id); return `<tr><td>${n}</td><td>${k}</td><td>${p}:1</td></tr>`; }).join("")}</tbody></table>
      <p class="m-not">${T.rulesNoteMobile}</p>`;
  }
  function panelStatistik() {
    const h = S.historik.slice(0, 100), n = h.length, ant = Array(37).fill(0); h.forEach((x) => ant[x]++);
    const ord = [...ant.keys()].sort((a, b) => ant[b] - ant[a] || a - b), het = ord.slice(0, 5), kall = ord.slice(-5).reverse();
    const p = (f) => Math.round((h.filter(f).length / n) * 100);
    const stapel = (nm, delar) => `<div class="m-fordel"><span>${nm}</span><div class="m-bar">${delar.map(([v, kl, t]) => `<i class="${kl}" style="width:${v}%">${v >= 14 ? `${t} ${v}%` : ""}</i>`).join("")}</div></div>`;
    const kula = (x) => `<span class="m-kula ${pocketColor(x)}">${x}<small>${ant[x]}</small></span>`;
    return `<p class="m-ingress">${T.statsIntro(n)}</p>
      <div class="m-hk"><div><h3>${T.hot}</h3>${het.map(kula).join("")}</div><div><h3>${T.cold}</h3>${kall.map(kula).join("")}</div></div>
      ${stapel(T.colour, [[p((x) => pocketColor(x) === "red"), "rod", T.red], [p((x) => x === 0), "noll", "0"], [p((x) => pocketColor(x) === "black"), "svart", T.black]])}
      ${stapel(T.oddEven, [[p((x) => x && x % 2), "udda", T.odd], [p((x) => x === 0), "noll", "0"], [p((x) => x && x % 2 === 0), "jamnt", T.even]])}
      ${stapel(T.lowHigh, [[p((x) => x && x <= 18), "lag", "1–18"], [p((x) => x === 0), "noll", "0"], [p((x) => x >= 19), "hog", "19–36"]])}
      <div class="m-senaste100">${h.map((x) => `<i class="${pocketColor(x)}">${x}</i>`).join("")}</div>`;
  }
  function panelMeny() {
    const v = Math.round((ljud?.volym ?? 0.7) * 100), k = lasKval();
    return `<label class="m-prad m-namnrad"><span>${T.nickname}</span><input type="text" name="namn" maxlength="18" autocomplete="off" spellcheck="false" enterkeyhint="done" placeholder="${esc(T.nickname)}"></label>
      <p class="m-not m-under">${T.nicknameHint}</p>
      <label class="m-prad"><span>${T.soundLbl}</span><input type="checkbox" name="ljudpa" ${ljud?.pa !== false ? "checked" : ""}></label>
      <label class="m-prad"><span>${T.volume}</span><input type="range" name="volym" min="0" max="100" value="${v}"><b class="m-volv">${v}%</b></label>
      <div class="m-prad m-kval"><span>${T.quality}</span><div><label><input type="radio" name="kval" value="hog" ${k !== "lag" ? "checked" : ""}> ${T.qHigh}</label>
        <label><input type="radio" name="kval" value="lag" ${k === "lag" ? "checked" : ""}> ${T.qLow}</label></div></div>
      <div class="m-lankar"><button class="m-lank" data-ikon="hjalp">${svg(IK.regler)}<span>${T.rulesTitle}</span>${svg(IK.fram)}</button>
        <button class="m-lank" data-ikon="hist">${svg(IK.stat)}<span>${T.statsTitle}</span>${svg(IK.fram)}</button>
        ${document.documentElement.requestFullscreen ? `<button class="m-lank" data-ikon="hel">${svg(IK.hel)}<span>${T.fullscreen}</span>${svg(IK.fram)}</button>` : ""}</div>
      <p class="m-not">${T.limits(kort(LIMITS.min), kort(LIMITS.maxPerBet), kort(LIMITS.maxTotal))} · ${T.saved}</p>`;
  }

  // ---------- pjäsen och vinsten ----------
  function stallPjas(n) {
    const rad = RAD(), x = n === 0 ? X0 + CW * 1.5 - 30 : mx(kolIx(n)) - CW * 0.31, y = n === 0 ? Z * 0.6 : my(radIx(n));   // till vänster i fältet
    const h = Math.round(rad * 1.5), guld = !!pjasBild;
    lager.insertAdjacentHTML("beforeend", guld
      ? `<span class="m-dolly guld" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${Math.round(h * pjasBild.forhallande)}px;height:${h}px;--fot:${(pjasBild.fotY * 100).toFixed(1)}%"><img src="${pjasBild.url}" alt="" draggable="false"></span>`
      : `<span class="m-dolly" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px">${DOLLY}</span>`);
    pjasRuta = [x - 11, y - h * 0.8, x + 11, y + 6];
  }
  let pjasRuta = null;
  // utbetalningen: varje vinnande insats får en guldskylt med det den ger tillbaka (insats + vinst), en i taget med ljud
  // Skylten ställs intill sin marker, på den första plats där den inte täcker pjäsen, en vinnande marker eller en annan skylt.
  function utbetala(n, vinnare, t0) {
    const hinder = vinnare.map(([id]) => { const [x, y] = plats(id); return [x - 9, y - 9, x + 9, y + 9]; });
    if (pjasRuta) hinder.push(pjasRuta);
    const krock = (r) => hinder.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
    vinnare.forEach(([id, , ret], i) => {
      const [x, y] = plats(id), start = 450 + i * 420, text = kort(ret), w = 11 + text.length * 6.1, h = 15, g = 12;
      const kand = [[x + g, y - h - 3], [x - g - w, y - h - 3], [x + g, y - h / 2], [x - g - w, y - h / 2], [x - w / 2, y - h - 12], [x + g, y + 4], [x - g - w, y + 4],
        [x - w / 2, y + 12], [x + g + 8, y - 2 * h - 4], [x - g - w - 8, y - 2 * h - 4]].filter(([lx, ly]) => lx > -12 && lx + w < BB + 12 && ly > -10);
      const val = kand.find(([lx, ly]) => !krock([lx - 1, ly - 1, lx + w + 1, ly + h + 1])) ?? kand[0];
      hinder.push([val[0] - 1, val[1] - 1, val[0] + w + 1, val[1] + h + 1]);
      lager.insertAdjacentHTML("beforeend", `<span class="m-tagg" data-bet="${id}" style="left:${val[0].toFixed(1)}px;top:${val[1].toFixed(1)}px;animation-delay:${start}ms">${text}</span>`);
      const vl = ljud?.vinstljud ?? "pling";
      if (vl === "marker") nar((t) => { if (t - t0 < start - 60) return false; pling("vinstljud", { g: i ? 0.8 : 1 }); return true; });
      else if (vl === "pling") nar((t) => { if (t - t0 < start + 150) return false; pling("marker", { valor: 100 }); return true; });
    });
  }
  // det egna utfallet: en rad på resultatbrickan (YOU WIN och summan, eller att det inte blev någon vinst)
  function vinstRad(vinst, insats) {
    const e = $(".m-bricka .m-br-du"); if (!e) return;
    e.hidden = !(insats > 0);
    if (!(insats > 0)) return;
    e.classList.toggle("miste", !(vinst > 0));
    e.innerHTML = vinst > 0 ? `<em>${esc(T.youWin.toUpperCase())}</em><b>${esc(fmt(vinst))}</b>` : esc(T.noWin);
  }

  // ---------- början ----------
  visaSaldo(S.saldo); ritaHistorik(); ritaMarker(); visaLjudIkon();
  if (lasKval() === "lag") queueMicrotask(() => kvalitet?.("lag"));
  const skarmPunkt = (id) => { const r = bord.getBoundingClientRect(), k = r.width / BB, [x, y] = plats(id); return [r.x + x * k, r.y + y * k]; };

  return {
    S, visaVinnare, mobil: true,
    passa() { ritaMarker(); const d = lager.querySelector(".m-dolly"); if (d && S.resultat !== null) { d.remove(); stallPjas(S.resultat); } },
    vy(v) { rot.classList.toggle("hjulvy", v !== "S1"); },
    sagNummer() {},
    bricka(n) { resultatBricka(n); uppe = true; knappar(); },
    brickaBort() {},                                                    // brickan står kvar över Astrid tills bordet sopas
    // kulan ligger i fickan: pjäsen på numret, numret först i historiken
    landat(n) {
      S.fas = "landat"; S.resultat = n; S.historik.unshift(n); ritaHistorik(true);
      if ($(".m-bricka").classList.contains("dold")) resultatBricka(n);
      cell(n).classList.add("landad"); stallPjas(n);
      knappar();
    },
    // avräkning som motorn: returned per satsning, saldot räknas upp. alla: rundans vinnare vid bordet (servern)
    vinst(n, alla = null) {
      const vinnare = [...S.insatser].filter(([id]) => BET_BY_ID[id].numbers.includes(n)).map(([id, b]) => [id, b, retur(id, b, n)]).sort((a, b) => b[2] - a[2]);
      const vinst = vinnare.reduce((a, v) => a + v[2], 0), insats = totalt();
      S.fas = "vinst"; S.utfall = vinst > 0 ? "won" : insats > 0 ? "lost" : "none";
      bord.classList.add("vinst"); cell(n).classList.remove("landad");
      for (const e of bord.querySelectorAll(".m-c[data-bet]")) {
        const id = e.dataset.bet;
        if (id === `straight-${n}`) e.classList.add("vinnare"); else if (!id.startsWith("straight") && BET_BY_ID[id].numbers.includes(n)) e.classList.add("traff");
      }
      vinstRad(vinst, insats);
      ritaMarker();
      visaVinnare(alla ?? (vinst > 0 ? [{ namn: spelarNamn(), belopp: vinst }] : []));
      const fran = S.saldo, till = S.saldo + vinst, t0 = klocka();
      utbetala(n, vinnare, t0);
      S.saldo = till;
      if (vinst > 0) nar((t) => { const u = Math.min(1, (t - t0) / 1200), e = 1 - (1 - u) ** 3; visaSaldo(fran + (till - fran) * e, u < 1); return u >= 1; });
      if (delad) { const ms = STADA_MS + 420 * Math.max(0, vinnare.length - 1); nar((t) => { if (t - t0 < ms) return false; stada(); return true; }); }
      knappar();
      return { vinst, insats };
    },
    klar() { S.fas = "klar"; if (delad && nedr !== null) stada(); knappar(); },   // satsningen öppnade redan: sopa nu (SV2-863)
    // ---- det delade bordet ----
    nedrakning(ms) {
      const ny = ms === null ? null : Math.max(0, ms);
      if (ny === null && nedr === null) return;
      const oppnar = ny !== null && nedr === null;
      nedr = ny;
      // SV2-863: när satsningen öppnar sopas förra rundans vinst och Total bet direkt (stada gör inget utom i "klar"),
      // i stället för STADA_MS efter avräkningen: annars visar bandet PLACE YOUR BETS över ett bord som inte tar emot
      if (oppnar) stada();
      ritaBand();
    },
    // varje bildruta (spel.mjs styr): ms tills nästa satsning öppnar (bandets "BETS OPEN IN n S")
    takt({ oppnarOm: o = null } = {}) { if (o === oppnarOm) return; oppnarOm = o; if (nedr === null) ritaBand(); },
    // vilka som är vid bordet (rundans läge från servern: { alla, mobil, desktop })
    narvaro(v) {
      const e = $(".m-vid"); if (!v || !v.alla) { e.hidden = true; return; }
      e.hidden = false; $(".m-vid-t").textContent = T.atTable(v.alla);
    },
    nyRunda() { if (S.fas === "klar") { nyttBord(); ritaMarker(); } visaVinnare(null); brickaBort(); },
    las(mina = null) {
      if (S.fas === "klar") nyttBord();
      if (S.fas !== "satsa") return;
      if (mina) S.insatser = new Map(mina.map((b) => [b.id, b.amount]));
      const sum = totalt();
      if (S.insatser.size) S.senaste = new Map(S.insatser);
      S.saldo -= sum; S.fas = "las"; nedr = null;
      if (guld) { guld = false; ritaHistorik(); }
      visaSaldo(S.saldo); ritaMarker(); knappar();
    },
    // anslutningen (eCOGRA, 19 nov): "tappad" eller "omstart" visar en banderoll och låser markerna, "ok" tar bort den
    // (om inte operatören har stoppat bordet: då står hans besked kvar)
    anslutning(lage) { anslutningLage = lage; ritaBanderoll(); },
    // operatörens stopp (serverns orsak, engelsk text från BO): banderollen säger det på spelarens språk, orsaken som title
    stopp(text) { stoppText = text ? T.operatorStop : null; $(".m-anslutning").title = text || ""; ritaBanderoll(); },
    // insatserna som skickas (SV2-902): "forsoker" (ett nytt försök med den senaste listan), "osaker" (svaret kom aldrig:
    // servern frågas), "ok" (framme), "stangd"/"fel" (inte lagda: serverns faktiska lista mina ritas, med serverns orsak)
    insatsStatus(typ, mina = [], orsak = null) {
      if (typ === "forsoker") { visaBesked(T.betsRetrying); return; }
      if (typ === "osaker") { visaBesked(T.betsChecking); return; }
      if (typ === "ok") { dolj(); return; }
      if (S.fas === "satsa" && mina) {                                // mina = null: serverns lista okänd, markerna lämnas
        S.insatser = new Map(mina.map((b) => [b.id, b.amount]));
        S.tyst = true; ritaMarker(); S.tyst = false; knappar();
      }
      visaBesked(typ === "stangd" ? T.betsNotPlaced : orsak ? T.betsRefusedWhy(orsak) : T.betsRefused);
    },
    // serverns insatser i den öppna rundan (sidan laddades om, eller anslöt igen): ritas direkt, skickas inte igen
    aterstall(mina = []) {
      if (!mina.length) return;
      nyttBord();
      if (S.fas !== "satsa") return;
      S.insatser = new Map(mina.map((b) => [b.id, b.amount]));
      S.tyst = true; ritaMarker(); S.tyst = false; knappar();
    },
    // kvittot för en runda som avbröts av en omstart och avgjordes efteråt (codex3:s avbruten i GET /api/roulette/round)
    kvitto(a) {
      const sign = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${fmt(Math.abs(v))}`;
      $(".m-ktext").textContent = T.interrupted(a.nr, a.resultat, fmt(a.insats), fmt(a.utbetalt), sign(a.netto));
      $(".m-kvitto").classList.remove("dold");
    },
    bekrafta(mina) {
      if (S.fas !== "las") return;
      const ny = new Map(mina.map((b) => [b.id, b.amount]));
      if (ny.size === S.insatser.size && [...ny].every(([id, b]) => S.insatser.get(id) === b)) return;
      S.saldo += totalt(); S.insatser = ny; S.saldo -= totalt();
      if (ny.size) S.senaste = new Map(ny);
      visaSaldo(S.saldo); ritaMarker(); knappar();
      console.warn("insatserna enligt servern:", mina);
    },
    sattHistorik(h) {
      if (h.length === S.historik.length && h.every((n, i) => n === S.historik[i])) return;
      S.historik = utokaHistorik(h); ritaHistorik();
    },
    gor, lagg, traffa, plats, oppnaPanel, stangPanel, knappar, get oppen() { return oppen; },
    skarmPunkt,
  };
}
