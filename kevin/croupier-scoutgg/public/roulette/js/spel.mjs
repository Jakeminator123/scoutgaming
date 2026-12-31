// Spelet: en hel runda med Astrid. Lager bakifrån: rum (scenens bakgrund) → 3D-hjulet → nycklad dealer → UI (HTML).
// Rundans tidslinje är kastklippets: t = 0 när klippet startar, rotorn får sin impuls vid wheelImpulseMs och 3D-kulan tar över
// vid ballReleaseMs. Kulans och rotorns rörelse kommer från roulette-fysik.mjs (planeras i en Web Worker innan SPELA).
// Kameran som en TV-sändning: S1 (dealern) tills kulan gått ca 1,5 varv → rakt klipp till S3 (hela hjulet) → åkning i 3D ned
// till en närbild som följer kulan genom fallet, studsarna och vilan → rakt klipp till S1 med pjäsen och vinsten.
// (?ton=ms ger en övertoning i WebGL med en kopia av förra bilden i stället.) Mellan rundorna spelar idle-klippen (js/vila.mjs).
// Det delade bordet (Emil 2 nov, js/bordet.mjs + server/roulette-rounds.mjs): rundan går på serverns klocka var 35:e sekund
// om någon vid bordet satsat. Ingen SPELA-knapp: kastet börjar vid rundans kastAt (idle-klippen väljs så att ett slutar där),
// rotorn får impulsen ~3 s före stängningen och nedräkningen visar de sista 15 s. Kulan planeras mot en neutral ficka ur
// rundans seed; numret dras först när satsningen stängt, och då vrids rotorn ett helt antal fickor medan kulan ännu är på
// banan (vrid), så att kulans väg är densamma för alla och den landar i det dragna numret.
//   ?solo=1         spelar ensam med SPELA-knappen som förut (även inspelningen och ?mal=); bara på localhost, aldrig
//                   på en server (utfallet och saldot är där alltid serverns)
//   ?mal=17         tvingar utfallet (bara för test och inspelning, bara på localhost); ?seed=N gör snurren reproducerbar
//   ?inspelning=1   egen klocka: verktyg/spela-in.mjs stegar tiden och läser bilden ruta för ruta
//   ?fps=1          visar bildtakten; ?idle=mapp/ tar idle-klippen ur en annan mapp; ?stilla=1 visar startbilden i stället
//   ?slapp=ms&inkast=x,y&inkastMs=ms   provar en annan övertagning ur handen (annars kastklippets json)
//   ?kastnr=N       tvingar kastklipp nr N i dealerns lista (annars slumpas ett per runda, aldrig samma två gånger i rad)
//   ?format=av1|hevc|h264|orig   klippformatet (annars det bästa enheten avkodar i hårdvara, js/format.mjs)
import * as K from "./konfig.mjs";
import { formatKlart, formatAdress, formatFel } from "./format.mjs";
import { laddaBord } from "./bord.mjs";
import { laddaHjul, stallKamera, stallRum } from "./hjul.mjs";
import { skapaDealer, videoKalla, bildKalla } from "./dealer.mjs";
import { skapaVila } from "./vila.mjs";
import { skapaBordet } from "./bordet.mjs";
import { createLipTracks } from "./lappar.mjs";
import { skapaUtrop, talSpann } from "./utrop.mjs";
import { tagning } from "./kedja.mjs";
import { skapaLjud } from "./ljud.mjs";
import { styrka } from "./ljudbank.mjs";
import { renderaPjas } from "./pjas.mjs";
import { skapaChatt } from "./chatt.mjs";
import { skapaUI } from "./ui.mjs";
import { skapaGrind } from "./grind.mjs";
import { createConnectionNotice } from "../../connection-notice.js";
import { MOBIL, byggMobil, skalaMobil, utsnitt, UTSNITT_CX } from "./vy.mjs";
import { skapaMobilUI } from "./ui-mobil.mjs";
import { sprak } from "./text.mjs";   // SV2-872: the loading screen's words
import { skapaMobilChatt } from "./chatt-mobil.mjs";
import { dra, WHEEL } from "./regler.mjs";

const Q = new URLSearchParams(location.search);
const INSPELNING = Q.get("inspelning") === "1";
// lokalt (localhost) skickas fel och en status var 5:e sekund till servern (/api/logg), så att felsökningen ser spelarens webbläsare
const LOGGA = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !INSPELNING && !navigator.webdriver;
const logga = (typ, data) => { if (LOGGA) fetch("/api/logg", { method: "POST", body: JSON.stringify({ typ, ...data }), keepalive: true }).catch(() => {}); };
if (LOGGA) {
  logga("start", { ua: navigator.userAgent, url: location.search, skarm: `${innerWidth}x${innerHeight}@${devicePixelRatio}` });
  addEventListener("error", (e) => logga("fel", { msg: e.message, var: `${e.filename}:${e.lineno}` }));
  addEventListener("unhandledrejection", (e) => logga("fel", { msg: String(e.reason?.stack ?? e.reason) }));
  const ce = console.error.bind(console);
  console.error = (...a) => { ce(...a); logga("konsol", { msg: a.map((x) => x?.stack ?? (typeof x === "object" ? JSON.stringify(x) : String(x))).join(" ").slice(0, 1500) }); };
}
const TVINGA = Q.has("mal") ? Q.get("mal").split(",").map(Number) : null;   // ?mal=17 eller ?mal=17,5,0 (en per runda)
let rundNr = 0;
const UPPHAMT = 205, STEG = 360 / 37, NEDRAKNING_MS = K.NEDRAKNING_MS;

// ---------- klockan ----------
let virt = 0;
const klocka = () => (INSPELNING ? virt : performance.now());
const uppgifter = new Set();                       // körs varje bildruta tills de returnerar true
const nar = (f) => uppgifter.add(f);

// ---------- scenen skalas till fönstret ----------
// Mobilen (Emil 12 nov, js/vy.mjs): samma scen, visad som ett utsnitt i ett fönster överst, med mobilens gränssnitt under
const scen = document.getElementById("scen");
if (MOBIL) byggMobil();
let ui = null;
function skala() {
  if (MOBIL) { skalaMobil(); return; }
  const k = Math.min(innerWidth / 1920, innerHeight / 1080);
  scen.style.transform = `translate(${(innerWidth - 1920 * k) / 2}px, ${(innerHeight - 1080 * k) / 2}px) scale(${k})`;
}
addEventListener("resize", () => { skala(); ui?.passa(); });
skala();
const laddText = document.querySelector("#laddar .txt"), laddStapel = document.querySelector("#laddar .stapel i");
const LADD = sprak(Q.get("lang") ?? "en").t.ladd;   // SV2-872: the loading screen's words in the table's language
const laddSteg = { rum: 0, astrid: 0, klipp: 0, hjul: 0, gpu: 0 }, VIKT_STEG = { rum: 8, astrid: 12, klipp: 30, hjul: 30, gpu: 20 };
function steg(namn, del, txt) {                                        // del 0..1; listan på laddningsskärmen bockas av
  laddSteg[namn] = namn === "gpu" ? del : Math.max(laddSteg[namn], del);   // (GPU-väntan börjar om vid Restart, js/grind.mjs)
  const e = document.querySelector(`#laddar [data-steg="${namn}"]`);
  if (e) { e.classList.toggle("pagar", laddSteg[namn] > 0 && laddSteg[namn] < 1); e.classList.toggle("klar", laddSteg[namn] >= 1); }
  laddStapel.style.width = Object.entries(VIKT_STEG).reduce((a, [k, v]) => a + v * laddSteg[k], 0) + "%";
  if (txt) laddText.textContent = txt;
}
// klippen hämtas hela i förväg (blob-adresser), så att första rundan inte väntar på nätet
// Emil 27 nov (4G): ett klipp som en tappad linje avbröt hämtas igen (1, 2, 4, 8 s isär, sedan var 8:e s, 8 försök); en fil
// som saknas på servern (404) ges upp direkt, så att formatets reserv tar över (H.264)
async function hamta(url) {
  for (let n = 0; ; n++) {
    try {
      const r = await fetch(url); if (r.status === 404) throw Object.assign(Error(url), { saknas: true }); if (!r.ok) throw Error(url);
      return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: "video/mp4" }));
    } catch (e) { if (e.saknas || n >= 7) throw e; await new Promise((ok) => setTimeout(ok, Math.min(8000, 1000 * 2 ** n))); }
  }
}

// ---------- laddning ----------
steg("rum", 0.2, LADD.oppnar);
const BORD = await laddaBord(Q);                                       // katalogen + bordets val (dealer, hjul, rum, gränser)
document.title = `${BORD.namn} · ${BORD.dealer.namn}`;
console.log("bord:", JSON.stringify(BORD.val), BORD.slug ?? "(inget sparat bord)");
// det delade bordet: läget hämtas medan resten laddas. Saldot, insatserna, numret och avräkningen är serverns (Kevin
// o1794935250962): svarar inte servern spelar sidan inte ensam, den väntar på bordet. Bara inspelningen och en utvecklare
// på den egna datorn (localhost) kan köra sidan utan bord (?solo, ?mal): då dras numret i sidan och inget saldo är serverns.
const LOKAL_DATOR = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const SOLO = INSPELNING || (LOKAL_DATOR && (Q.has("solo") || Q.has("mal")));
// laddningsskärmen väntar på en godkänd GPU för läppsynken (Emil 6 nov, js/grind.mjs); en arbetare beställs redan nu.
// Spelet öppnas av sig självt när den är godkänd, och då hälsar Astrid välkommen
// Inget ljud från spelet medan skärmen syns (Emil 11 nov): ljudmotorn dämpas och rösterna (repliker, nummerrop, "No more
// bets") som börjar då är stumma; går skärmen upp igen (inaktivitet, ny laddning) tystnar det som låter.
let skarmUppe = true;
const horbara = new Set();
function horbar(a) {
  a.muted = skarmUppe; horbara.add(a);
  const bort = () => horbara.delete(a);
  a.addEventListener("ended", bort, { once: true }); a.addEventListener("pause", bort, { once: true }); a.addEventListener("error", bort, { once: true });
  return a;
}
function skarmTyst(ja) {
  skarmUppe = ja;
  try { ljud.dampa(ja); } catch {}                                    // (ljudmotorn skapas längre ner; den börjar dämpad)
  if (ja) for (const a of horbara) a.muted = true;                     // (det som började bakom skärmen förblir stumt: inget mitt i en mening)
}
const grind = skapaGrind({ av: SOLO || Q.get("grind") === "0", steg, sitt: () => valkommen(), tyst: skarmTyst });
// eCOGRA (19 nov): anslutningens läge och insatser som inte gick fram visas i UI:t (ui skapas längre ned: läget sparas tills dess)
let anslutning = "ok", stoppNu = null;
const AVBRUTNA = "rl-avbrutna";
function visaAvbruten(a) {                                              // kvittot för en runda som avbröts av en omstart, en gång per runda
  if (!a || !ui || typeof a.id !== "string") return;
  let visade = [];
  try { visade = JSON.parse(sessionStorage.getItem(AVBRUTNA) ?? "[]"); } catch {}
  if (visade.includes(a.id)) return;
  ui.kvitto?.(a);
  try { sessionStorage.setItem(AVBRUTNA, JSON.stringify([...visade, a.id].slice(-20))); } catch {}
}
// Emil 27 nov (4G, croupier-consult/natsim): "Connection problem" överst medan linjen är borta (2,5 s utan svar från bordet,
// ett kast som börjar mer än 0,8 s sent, ett nummer som inte kommit när brickan skulle visas, eller offline), som i
// blackjacken (../../connection-notice.js); inte bakom laddningsskärmen
const konn = createConnectionNotice({ active: () => !grind.uppe && !document.hidden, texts: Q.get("lang") === "sv"
  ? { title: "Ostabil anslutning", sub: "Bild och ljud kan hacka eller stanna en kort stund. Spelet fortsätter." }
  : { title: "Unstable connection", sub: "Video and sound may stutter or pause briefly. The game continues." } });   // Emil 27 nov: spelet fortsätter, hackigt; skylten säger vad spelaren ser
const bordet = SOLO ? null : skapaBordet({ table: Q.get("table") ?? "", vy: MOBIL ? "m" : "d", namn: () => chatt?.namn() ?? null,
  vidLage: (s) => { konn.ok(); grind.lage(s.gpu); visaAvbruten(s.avbruten); nyttLage(s); ui?.narvaro?.(s.vid); },   // (chatten skapas längre ned: dess närvaro sätts i styr)
  vidStatus: ({ anslutning: a }) => { anslutning = a; ui?.anslutning?.(a); },
  vidInsatser: (typ, mina, orsak) => ui?.insatsStatus?.(typ, mina, orsak),
  vidStopp: (t) => { stoppNu = t; ui?.stopp?.(t); },
  vantar: () => grind.vantar,
  styck: () => { try { return lips?.styck() ?? 0; } catch { return 0; } } });   // (lips skapas längre ned)
// svarar inte bordet: ett nytt försök var 3:e sekund, med beskedet på laddningsskärmen (aldrig ett spel utan servern)
async function vantaPaBordet() {
  for (let i = 0; ; i++) {
    try { return await bordet.starta(); }
    catch (e) { console.warn("det delade bordet svarar inte:", e.message); if (laddText) laddText.textContent = LADD.ejTillganglig; }
    await new Promise((ok) => setTimeout(ok, Math.min(10000, 3000 * (1 + Math.min(i, 2)))));
  }
}
const bordetKlart = bordet ? vantaPaBordet() : Promise.resolve(null);
// kastklippen: dealern har en lista (Emil 1 nov: tre klipp som slumpas per runda); ?kast=<json> provar ett enda klipp
const KASTFILER = Q.has("kast") ? [Q.get("kast")] : [].concat(BORD.dealer.kast);
await grind.linjeKlar;                                                 // linjen först (js/grind.mjs, Emil 27 nov)
const FORMAT = await formatKlart;
const kastCfgs = await Promise.all(KASTFILER.map(async (fil) => {
  const c = await (await fetch(fil)).json();
  c.url = new URL(c.klipp, new URL(fil, location.href)).href;          // originalet (kast/); formatet hämtas ur kast-<format>/
  return c;
}));
console.log("kastklipp:", kastCfgs.map((c) => c.namn).join(", "), "format:", FORMAT);
const IDLE = BORD.dealer.idle, idleBas = new URL(IDLE.mapp, location.href);
const idleFiler = Q.has("stilla") ? [] : IDLE.klipp.filter((f) => !Object.hasOwn(IDLE.uteslutna ?? {}, f));   // ?stilla=1: bara startbilden (studions förhandsbilder)
// reaktionerna (Emil 2 nov): namn -> klippets adress; de spelas bara när spelet ber om en (vila.reagera), aldrig som idle
const REAK = BORD.dealer.reaktioner;
const reakFiler = REAK && !Q.has("stilla") ? Object.fromEntries(Object.entries(REAK.klipp).map(([n, f]) => [n, new URL(f, new URL(REAK.mapp, location.href)).href])) : {};
const orig = (f) => new URL(f, idleBas).href;                          // idle: filnamn i idle-mappen; reaktion: hel adress
let formatOk = true;                                                   // falskt när besökets format inte avkodas (kastklippen visar det)
// Emil 27 Nov: ett format som inte avkodas eller saknas ger H.264 (~4 MB idle), aldrig originalen (crf 14, ~36 MB)
const reserv = (u) => (FORMAT === "orig" ? u : formatAdress(u, "h264"));
const klippAdress = (f) => (formatOk ? formatAdress(orig(f), FORMAT) : reserv(orig(f)));
const klippUrl = {};
const klippen = (async () => {                                         // parallellt med hjulets texturer
  // [nyckel, formatets adress, originalet]: kast- och idle-klippen i besökets format (js/format.mjs), annars originalet
  const lista = [...kastCfgs.map((c) => [c.url, formatAdress(c.url, FORMAT), reserv(c.url)]), ...idleFiler.map((f) => [f, klippAdress(f), reserv(orig(f))])];
  let klara = 0;
  await Promise.all(lista.map(async ([f, url, o]) => {
    klippUrl[f] = await hamta(url).catch(() => (url !== o ? hamta(o) : Promise.reject())).catch(() => o);   // formatet saknas: originalet
    steg("klipp", ++klara / lista.length);
  }));
})();
steg("hjul", 0.1, LADD.hjul);
const H = await laddaHjul(BORD);
steg("hjul", 1); steg("rum", 1);
const { THREE, renderer, scene, cam, rotor, boll, polar, rad, konst } = H;
scen.prepend(renderer.domElement);
renderer.domElement.style.width = "1920px"; renderer.domElement.style.height = "1080px";
steg("astrid", 0.3, LADD.astrid);
await klippen;
// Emil 3 nov (segt internet): nätets fart ur spelets egna nedladdningar (klippen som faktiskt hämtades över nätet, inte ur
// webbläsarens cache), kbit/s; läppsynkens första kvalitetsnivå väljs ur den (js/lappar.mjs setBandbredd)
const START_KBPS = (() => {
  try {
    const e = performance.getEntriesByType("resource").filter((x) => x.transferSize > 100_000 && /\.mp4(\?|$)/.test(x.name));
    if (!e.length) return null;
    const b = e.reduce((a, x) => a + x.transferSize, 0), t = Math.max(...e.map((x) => x.responseEnd)) - Math.min(...e.map((x) => x.requestStart || x.startTime));
    return t > 200 ? Math.round((b * 8) / t) : null;
  } catch { return null; }
})();
const dealer = skapaDealer(H, BORD.room.grad, BORD.dealer.vila.underlag);
// en videokälla per kastklipp; avkodas formatet inte (trots MediaCapabilities) spelas originalet och besöket byter till H.264
const kastKallor = await Promise.all(kastCfgs.map(async (c) => {
  const opt = { hojd: c.hojd, beskarTopp: c.beskarTopp, skarm: c.skarm };
  let k = videoKalla(H, klippUrl[c.url], opt);
  try { await k.klar; } catch { formatFel(); formatOk = false; console.warn("kastklippet avkodas inte i", FORMAT, "– H.264:", c.klipp); k = videoKalla(H, reserv(c.url), opt); }
  k.utanUnderlag = true;                                               // kastklippen bär själva kroppen i glappet vid hjulets bakkant
  return k;
}));
// rundans kastklipp: källa, json och kontrakt (sätts av valjKast när en runda startar)
const KS = kastCfgs.map((c) => {
  const k = { ...c.kontrakt }, s = structuredClone(c.spel);
  if (Q.has("slapp")) k.ballReleaseMs = +Q.get("slapp");
  if (Q.has("inkast")) s.inkast.xy = Q.get("inkast").split(",").map(Number);
  if (Q.has("inkastMs")) s.inkast.ms = +Q.get("inkastMs");
  if (Q.has("inkastT")) s.inkast.t = +Q.get("inkastT");
  return { k, s };
});
let kastNr = 0, kastCfg, kast, KONTRAKT, SP, sistaKast = -1;
function valjKast(i) { kastNr = i; kastCfg = kastCfgs[i]; kast = kastKallor[i]; KONTRAKT = KS[i].k; SP = KS[i].s; }
valjKast(0);
// vilan: dealerns idle-klipp i följd, annars stillbilden
const stillbild = bildKalla(H, new URL(BORD.dealer.vila.fil, location.href).href, BORD.dealer.vila);
const slump = Q.has("seed") ? (() => { let a = +Q.get("seed") * 7919 >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })() : Math.random;
// avkodas inte formatet spelas idle-klippen ur originalen (de förladdade är i formatet)
const vila = skapaVila(H, { filer: idleFiler, bas: idleBas, adress: (f) => (formatOk && klippUrl[f]) || klippAdress(f), stillbild, inspelning: INSPELNING, slump,
  skarm: IDLE.skarm, reaktioner: reakFiler });
await Promise.all([...kastKallor.map((k) => k.klar), stillbild.klar]);
if (vila.finns) await vila.borja(klocka());
dealer.visa(vila.kalla);
console.log("idle-klipp:", idleFiler.length, "reaktioner:", Object.keys(reakFiler).join(", ") || "-");
// reaktionerna hämtas i bakgrunden när spelet är igång (de behövs inte för första rundan)
for (const f of Object.values(reakFiler)) hamta(klippAdress(f)).then((b) => { klippUrl[f] = b; }, () => {});
addEventListener("pointerdown", () => vila.vacka(), { capture: true });
if (LOGGA) setInterval(() => { try { logga("status", { vila: vila.status(), visar: dealer.a?.typ ?? null, runda: R ? { t: Math.round(R.t), t0: R.t0 !== null } : null,
  kast: { t: +kast.video.currentTime.toFixed(2), paus: kast.video.paused, rs: kast.video.readyState, fel: kast.video.error?.code ?? null }, dold: document.hidden }); } catch {} }, 5000);
steg("astrid", 1);

// ---------- fysiken i en worker ----------
laddText.textContent = LADD.fysik;
const worker = new Worker(new URL("./fysik-worker.mjs", import.meta.url), { type: "module" });
const vantar = new Map(); let planNr = 0;
worker.onmessage = ({ data }) => { const v = vantar.get(data.id); vantar.delete(data.id); data.fel ? v.fel(Error(data.fel)) : v.ok(data); };
worker.onerror = (e) => console.error("fysik-worker", e.message);
function planera(mal, forra, nr, rundSeed = null) {                    // nr: kastklippet (dess släpp styr fysiken); rundSeed: det delade bordets
  const id = ++planNr, seed = rundSeed ?? (Q.has("seed") ? +Q.get("seed") + id - 1 : (crypto.getRandomValues(new Uint32Array(1))[0] % 100000) + 1);
  const { k, s } = KS[nr];
  return new Promise((ok, fel) => {
    vantar.set(id, { ok, fel });
    worker.postMessage({ id, mal, forra, impulsMs: k.wheelImpulseMs, slappMs: k.ballReleaseMs, slappTheta: s.slappTheta, slappFart: s.slappFart, banFriktion: s.banFriktion, seed,
      fysik: Q.has("fysik") ? +Q.get("fysik") : null });   // ?fysik=1: kulans gamla material (jämförelse, Emil 4 nov)
  });
}
// kastklippet för nästa runda: slumpat, aldrig samma två gånger i rad (?kastnr=N tvingar)
function slumpaKast() {
  if (Q.has("kastnr")) return Math.min(kastCfgs.length - 1, +Q.get("kastnr"));
  if (kastCfgs.length < 2) return 0;
  let i; do i = Math.floor(slump() * kastCfgs.length); while (i === sistaKast);
  return (sistaKast = i);
}
// utfallet dras och planeras medan spelaren satsar (motorn drar sitt på servern vid spin; här finns inget svar att vänta på)
let nasta = null;
function forbered(forra) {
  const mal = TVINGA ? TVINGA[rundNr++ % TVINGA.length] : dra(), nr = slumpaKast();
  nasta = { mal, forra, nr, plan: planera(mal, forra, nr) };
  nasta.plan.then((p) => console.log(`plan ${mal}: ${p.planMs} ms`, p.info)).catch((e) => console.error("planera", e));
}
const rotorVid = (P, t) => { const x = Math.max(0, t) / 2, i = Math.floor(x); if (i >= P.rotor.length - 1) return P.rotor[P.rotor.length - 1]; const u = x - i; return P.rotor[i] * (1 - u) + P.rotor[i + 1] * u; };
const bollVid = (P, t, ut) => {
  const n = P.boll.length / 3, x = Math.min(Math.max(0, t - P.b0), n - 1), i = Math.min(Math.floor(x), n - 2), u = x - i, b = P.boll;
  for (let k = 0; k < 3; k++) ut[k] = b[i * 3 + k] * (1 - u) + b[i * 3 + 3 + k] * u;
  return ut;
};

// ---------- kamerorna ----------
const KAM = { S1: { ...H.KAM.S1 }, S3: { ...H.KAM.S3 } };
const P205 = (() => { const [x, z] = polar(konst.R_FICKA, UPPHAMT); return new THREE.Vector3(x, konst.Y_F + konst.BR, z); })();
const NARA = { fov: 30, cx: MOBIL ? UTSNITT_CX : 960, cy: 640, dist: 1.05, elev: 46 };     // närbilden ser kulan över hjulet (siffrorna läses därifrån)
// helbilden av hjulet (S3) till vänster om mitten (Emil 10 nov): chatten (höger, x 1388–1888) och det nedfällda bordet (nere
// till höger) skymde hjulets högra del; ?s3cx=px provar ett annat läge (960 = mitten som förut)
// (mobilen: mitt i bildfönstrets utsnitt)
const S3_CX = Number(Q.get("s3cx")) || (MOBIL ? UTSNITT_CX : 740);
// helbildens åkning [elev från, till, avstånd från, till, cy]: mobilens fönster är nästan kvadratiskt, så kameran ser hjulet
// lite mer uppifrån och längre ifrån, och hela hjulet får plats i utsnittet (desktop: 53→51°, 3,3→3,1); ?s3=a,b,c,d,e provar
const S3V = Q.has("s3") ? Q.get("s3").split(",").map(Number) : MOBIL ? [62, 60, 3.6, 3.45, 490] : [53, 51, 3.3, 3.1, 455];
// Studion uppifrån (rummets topp, js/hjul.mjs): helbilden är en fast takkamera som zoomar in under snurren (zoom:
// [fov från, till, cy från, till, cx från, till]); ?topp=0 ger den gamla helbilden mot suddig bakgrund
// mobilen (Emil 27 nov): samma studio och Astrid, egen inramning (topp.mobil.hel/nara) i bildfönstrets smalare utsnitt
if (Q.get("topp") === "0") H.topp = null;
const TOPP = H.topp ?? null;
const TZ = TOPP ? (Q.has("tz") ? Q.get("tz").split(",").map(Number) : TOPP.zoom ?? [TOPP.kam.fov, TOPP.kam.fov * 0.55, TOPP.kam.cy, 520]) : null;
const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const easeIO = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const lerp = (a, b, u) => a + (b - a) * u;
const lerpVinkel = (a, b, u) => a + ((((b - a) % 360) + 540) % 360 - 180) * u;
const vinkel = (x, z) => (Math.atan2(-x, z) * 180) / Math.PI;
// regin: när kameran klipper, ur planen (ms från klippets start)
function tider(P, minS3 = 0) {   // minS3: S1 minst hit (hon säger "No more bets")
  const I = P.info, sl = KONTRAKT.ballReleaseMs, b = [0, 0, 0];
  // S1 tills kulan gått 1,5 varv på banan (då har man sett den gå runt bakom tornet), men inte före klippets sista rutor
  let varv = 0, forr = null, tS3 = sl + 3500;
  for (let t = sl; t < sl + 3500; t += 10) {
    bollVid(P, t, b); const v = vinkel(b[0], b[2]);
    if (forr !== null) varv += Math.abs((((v - forr) % 360) + 540) % 360 - 180) / 360;
    forr = v; if (varv >= 1.5) { tS3 = t; break; }
  }
  tS3 = Math.max(Math.max(tS3, KONTRAKT.durationMs - 150) + (SP.s1Extra ?? 2000), minS3);   // Emil: 2 s längre med Astrid i bild medan kulan snurrar
  const RYTM = Q.get("rytm") ?? K.KAMERA_RYTM;
  const tFolj = RYTM === "zooma_tidigt"
    ? Math.max(tS3 + 1400, I.kontaktMs - (SP.foljForeKontakt ?? 5400))   // närbilden börjar tidigt: kulan följs de sista varven
    : Math.max(tS3 + 1400, I.vilaMs + 250);                             // S3 tills kulan ligger i fickan, sedan åker kameran in
  const tBricka = RYTM === "zooma_tidigt" ? Math.max(tFolj + 2200, I.vilaMs + 800) : tFolj + FOLJ_MS + 250;
  const tTillbaka = Math.max(tBricka + 2600, Math.min(I.stoppMs + 400, tBricka + 3200));
  return { tS3, tFolj, tNara: tFolj, tBricka, tTillbaka, tPjas: tTillbaka - 200, tVinst: tTillbaka + 1950,
    tKlar: Math.max(tTillbaka + 2750, I.stoppMs + 100) };
}
// kulan sedd lite i efterhand och lite i förväg (±180 ms): kameran följer den mjukt utan att ligga efter
function foljKula(P, t, ut) {
  let sx = 0, sz = 0, sr = 0, sy = 0, n = 0;
  const b = [0, 0, 0];
  for (let d = -180; d <= 180; d += 30) { bollVid(P, t + d, b); const r = Math.hypot(b[0], b[2]); sx += b[0] / r; sz += b[2] / r; sr += r; sy += b[1]; n++; }
  const th = vinkel(sx, sz), r = sr / n;
  const [x, z] = polar(r, th);
  ut.mal.set(x, sy / n, z); ut.th = th;
  return ut;
}
const folj = { mal: new THREE.Vector3(), th: 0 }, tmpV = new THREE.Vector3();
// hjulkameran (Emil 25 nov) står kvar där startbilden togs och bara zoomar och panorerar: samma optiska centrum hela tiden,
// så studion och Astrid (ett foto från just den kameran) ligger exakt rätt i varje ruta. k = förstoring mot startbilden;
// punkten med läget p (px i startbilden) hamnar på skärmen i s: bildcentrum c = s − (p − c_ref)·k
const TM = MOBIL ? TOPP?.mobil ?? {} : {}, HEL = TOPP ? TM.hel ?? TOPP.hel : null, HK = Q.has("hk") ? Q.get("hk").split(",").map(Number) : HEL?.k ?? [1, 1];
function toppKam(k, p, s) {
  const K = TOPP.kam, fov = (2 * Math.atan(Math.tan((K.fov * Math.PI) / 360) / k) * 180) / Math.PI;
  return { ...K, fov, cx: s[0] - (p[0] - K.cx) * k, cy: s[1] - (p[1] - K.cy) * k, k, sudd: 0 };
}
function bild(t, R) {
  const T = R?.T;
  if (!T || t < T.tS3) return { id: "S1", k: KAM.S1 };
  const s3 = (tt) => {
    const u = Math.min(1, (tt - T.tS3) / Math.max(1, T.tFolj - T.tS3));
    if (HEL) { const z = ease((tt - T.tS3) / (HEL.ms ?? 12000)); return toppKam(lerp(HK[0], HK[1], z), HEL.mitt, [HEL.x, HEL.y]); }
    if (TOPP) { const z = ease(Math.min(1, u * 1.08)); return { ...TOPP.kam, fov: lerp(TZ[0], TZ[1], z), cx: MOBIL ? UTSNITT_CX : lerp(TZ[4] ?? TOPP.kam.cx, TZ[5] ?? TOPP.kam.cx, z), cy: lerp(TZ[2], TZ[3], z) }; }   // takkameran: samma plats, zoomar in
    return { ...KAM.S3, az: lerp(-9, 3, u), dist: lerp(S3V[2], S3V[3], u), elev: lerp(S3V[0], S3V[1], u), cx: S3_CX, cy: S3V[4] };
  };   // hela hjulet i bild, långsamt närmare
  if (t < T.tFolj) return { id: "S3", k: s3(t) };                    // S3 med långsam åkning: lite runt och lite närmare
  if (t < T.tTillbaka && HEL) {
    // efter landningen: som i spelet åker kameran in mot fickan med kulan (samma kamera: bara zoom och panorering, så
    // studion ligger rätt); ?nara=0 = hela hjulet i bild ända tills bilden går tillbaka till Astrid
    const a = s3(t), N = Q.get("nara") === "0" ? null : TM.nara ?? TOPP.nara;
    if (!N) return { id: "S3", namn: "hel", k: a };
    foljKula(R.plan, t, folj);
    const K = TOPP.kam, ref = H.topp.ref, p = tmpV.copy(folj.mal).project(ref), px = (p.x + 1) * 960, py = (1 - p.y) * 540;
    const u = easeIO((t - T.tFolj) / (N.ms ?? 2200)), ka = a.k, k = ka * (( Q.has("nk") ? +Q.get("nk") : N.k) / ka) ** u;
    const sx = lerp(a.cx + (px - K.cx) * ka, N.x, u), sy = lerp(a.cy + (py - K.cy) * ka, N.y, u);
    return { id: "S3", namn: "folj", k: toppKam(k, [px, py], [sx, sy]) };
  }
  if (t < T.tTillbaka) {                                               // åkning från S3 ned till närbilden, som sedan följer kulan
    foljKula(R.plan, t, folj);
    // (Emil 19 nov: åkningen ned till närbilden såg datorgjord ut: med studions hjulkamera är närbilden ett rakt klipp)
    const u = TOPP ? 1 : easeIO((t - T.tFolj) / FOLJ_MS), a = s3(T.tFolj), mal = new THREE.Vector3().copy(folj.mal).multiplyScalar(u);
    const ut = { fov: lerp(a.fov ?? 30, NARA.fov, u), mal, sudd: TOPP ? Math.min(1, u * 2.4) : 0 };   // studion bakom blir oskarp tidigt i åkningen (kort skärpedjup nära hjulet)
    for (const k of ["elev", "dist", "cx", "cy"]) ut[k] = lerp(a[k], NARA[k], u);
    ut.dist *= lerp(1, 0.94, ease((t - T.tFolj - FOLJ_MS) / 4000));     // och sakta närmare
    ut.az = lerpVinkel(a.az, folj.th - 180, u);
    return { id: "S3", namn: "folj", k: ut };                          // samma scen: ingen övertoning
  }
  return { id: "S1", k: KAM.S1 };
}
const FOLJ_MS = 1800;

// ---------- övertoningen: kopia av förra bilden över den nya ----------
const snap = new THREE.FramebufferTexture(1920, 1080);
snap.minFilter = snap.magFilter = THREE.LinearFilter;
const tonU = { uT: { value: snap }, uA: { value: 0 }, uZ: { value: 1 } };
const tonScen = new THREE.Scene(), tonKam = new THREE.Camera();
tonScen.add(Object.assign(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
  uniforms: tonU, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
  fragmentShader: "uniform sampler2D uT; uniform float uA, uZ; varying vec2 vUv; void main(){ vec3 c = texture2D(uT, (vUv - 0.5) / uZ + 0.5).rgb; gl_FragColor = vec4(c * uA, uA); }",
})), { frustumCulled: false }));
// Betatest 10 nov: övertoningen (650 ms) lämnade Astrid halvgenomskinlig över hjulet och såg redigerad ut, inte live.
// En livesändning klipper rakt mellan kamerorna, så standard är 0 (rakt klipp); ?ton=650 ger den gamla övertoningen.
const TON_MS = Math.max(0, Number(Q.get("ton")) || 0);
let ton = null;                                                        // { t0, fran }

// ---------- UI ----------
laddText.textContent = LADD.bord;
const ROT = document.getElementById(MOBIL ? "mui" : "ui");
if (Q.get("ren") === "1") ROT.style.visibility = "hidden";             // ?ren=1: bara rum, hjul och dealer (studions förhandsbilder)
const ljud = skapaLjud({ inspelning: INSPELNING, klocka });
ljud.dampa(skarmUppe);
const pjasBild = renderaPjas(THREE, { rum: H.rumS1 });                  // guldpjäsen renderas en gång till en bild
let chatt = null;                                                      // chatten (nedan) äger spelarens namn
const LAGE0 = await bordetKlart, DELAD = !!LAGE0;
if (!DELAD) grind.lage(undefined);                                      // inget delat bord (solo): ingen GPU att vänta på
const START_HISTORIK = DELAD ? LAGE0.historik : K.START_HISTORIK;
// saldot: serverns (före den öppna rundans insatser, som sidan räknar); utan bord (solo, inspelning) bordets startsaldo
const SALDO0 = DELAD && Number.isFinite(LAGE0.saldo) ? LAGE0.saldo + (LAGE0.rundor.at(-1)?.mina ?? []).reduce((a, b) => a + b.amount, 0) : BORD.limit.balance;
ui = (MOBIL ? skapaMobilUI : skapaUI)(ROT, { namn: () => chatt?.namn() ?? null, saldo: SALDO0, historik: START_HISTORIK, nar, klocka, ljud, pjasBild, spela: (insatser) => starta(insatser),
  delad: DELAD, vidInsatser: (lista) => bordet.skicka(lista, bordet.aktuell?.stangerAt), fyll: DELAD ? () => bordet.fyll() : null,
  bordVal: { granser: BORD.granser, chips: BORD.limit.chips, balance: BORD.limit.balance, namn: BORD.namn, dealerNamn: BORD.dealer.namn, lang: BORD.lang },
  kvalitet: (niva) => satKvalitet(niva) });
if (DELAD) {
  // sidan laddades om eller anslöt igen mitt i en runda: serverns insatser i den öppna rundan ritas direkt (eCOGRA)
  const U0 = LAGE0.rundor.at(-1);
  if (U0?.mina?.length && LAGE0.nu < U0.stangerAt) ui.aterstall(U0.mina);
  if (anslutning !== "ok") ui.anslutning(anslutning);
  if (stoppNu) ui.stopp(stoppNu);
  visaAvbruten(LAGE0.avbruten);
}
// chatten med dealern (text): bordets läge följer med varje rad, aldrig belopp
// ---------- läppsynken för chattsvaren (Emil 2 nov) ----------
// Som blackjackens rörliga läppsynk: servern gör rösten och beställer munlappar för exakt de klipp som visas medan Astrid
// pratar (js/kedja.mjs); sidan följer kedjan, visar texten när rösten börjar och ritar lapparna i dealerns shader.
// Har inga lappar kommit när rösten ska börja (arbetaren saknas eller är sen) visas bara texten, utan röst.
// Talen (svar i den delade chatten och hennes egna repliker, alla till hela bordet) ligger efter varandra på bordets talspår.
// En Astrid för alla (Emil 5 nov): vilan följer bordets kedja från servern (server/roulette-kropp.mjs, rundans läge kropp),
// samma klipp i samma stund på varje skärm, och varje tal är lagt på just de klippen. (Utan den: talets egen kedja.)
const lips = DELAD ? createLipTracks({ base: "/api/roulette/lip", onIndex: (id, ix) => { const t = tal.get(id); if (ix.kedja && t) { t.kedja = ix.kedja; foljId = null; } } }) : null;
lips?.setClock(() => bordet.nu());
if (START_KBPS) { lips?.setBandbredd(START_KBPS); console.log(`nätet vid start: ${START_KBPS} kbit/s, munnens kvalitetsnivå ${lips?.niva()}`); }
// D (Emil 3 nov): var munnen sitter på varje kroppsruta (lapprutor.json ur hennes avatarpaket, metodik lapprutor.py), så att
// en ruta utan egen lapp lånar närmaste rutas lapp i samma klipp (upp till 2 s bort, samma ljud) och ritar den på sin egen
// plats: ett klipp som ligger några rutor fel får ändå munnen
if (lips && BORD.dealer.lapprutor) fetch(BORD.dealer.lapprutor).then((r) => (r.ok ? r.json() : null)).then((p) => lips.setPlaces(p)).catch(() => {});
let talNu = null, varmVid = 0, foljId = null;
const tal = new Map();                                                  // id -> talk (de kända, tills de är över)
// "No more bets" vid stängningen (Emil 3 nov), med munnen inbakad i förväg (js/utrop.mjs)
const utrop = DELAD && !INSPELNING ? skapaUtrop({ cfg: BORD.dealer.utrop, niva: () => lips?.niva() ?? 0, volym: () => (ljud?.pa === false ? 0 : Math.min(1, ljud?.volym ?? 0.7)), horbar }) : null;
let utropU = null, utropOk = false;                                     // rundan vars stängning utropet hör till; dess klipp visas
const varm = () => { if (!DELAD || performance.now() - varmVid < 60000) return; varmVid = performance.now(); fetch("/api/roulette/lip/warm", { method: "POST" }).catch(() => {}); };
const foljKedja = (k) => vila.folj(k.map((x) => ({ fil: x.fil, start: bordet.lokalt(x.startAt), slut: bordet.lokalt(x.endAt) })));
// varje bildruta (styr): kedjan för det tal som pågår eller kommer härnäst
function foljTal() {
  if (!tal.size) return;
  const sn = bordet.nu();
  let nasta = null;
  for (const [id, t] of tal) {
    if (sn > t.endAt + 1500) { tal.delete(id); continue; }
    // en replik som sagts klart släpper kedjan till nästa direkt (Emil 3 nov: ett svar som kom under välkomsthälsningen fick
    // fel klipp i början, sidan följde hälsningens kedja 1,5 s in i svaret); munnens svans efter rösten är tyst ändå
    if (t.lapp !== false && t.kedja && sn < t.endAt + 200 && (!nasta || t.startAt < nasta.startAt)) nasta = t;
  }
  if (bordet.lage?.kropp) return;                                      // bordets kedja styr kroppen (styr)
  if (!nasta) { if (foljId) { foljId = null; vila.folj(null); } return; }
  if (nasta.id !== foljId) { foljId = nasta.id; foljKedja(nasta.kedja); }
}
// bordets kedja (Emil 5 nov): varje nytt läge från servern, i den här sidans tid
let sistKropp = null;
function foljKropp() {
  const k = bordet.lage?.kropp;
  if (!k || k === sistKropp) return;
  sistKropp = k;
  if (k.length) foljKedja(k);
}
// hennes repliker till hela bordet (rundans läge): texten i chatten när rösten börjar, för alla vid bordet
const sedda = new Set(), bordKanda = new Map();
function bordetsTal(lista) {
  // ett småprat som servern tagit bort (ett svar gick före, Emil 3 nov) och som inte börjat: sidan släpper det, tyst
  const sn = bordet.nu(), ids = new Set((lista ?? []).map((t) => t.id));
  for (const [id, t] of bordKanda) {
    if (ids.has(id)) continue;
    bordKanda.delete(id);
    if (t.startAt > sn + 200) { t.avbruten = true; tal.delete(id); lips?.drop(id); if (foljId === id) { foljId = null; foljTal(); } }
  }
  for (const t of lista ?? []) {
    if (sedda.has(t.id)) continue;
    sedda.add(t.id); bordKanda.set(t.id, t);
    if (t.endAt < bordet.nu()) continue;
    const visa = () => chatt?.dealerRad(t.text, t.id);
    if (t.lapp && t.ljud) medTal({ talk: t }, visa);
    else setTimeout(visa, Math.max(0, bordet.lokalt(t.startAt) - performance.now()));   // utan läppsynk: bara texten
  }
}
// A (Emil 3 nov: "ljud ska aldrig spelas utan att munnen rör sig"): rösten börjar bara när munnen för HELA repliken redan
// finns här, eller bevisligen hinner fram: minst 0,5 s mun före rösten, och munnen kommer i en takt (uppmätt under
// repliken) som håller den före rösten till sista ordet. Annars visas bara texten, utan röst. Rösten väntas aldrig in
// (då klipps början av repliken eller hamnar munnen ur synk): försprånget som gör att den hinner sätter servern (B).
function hinner(t) {
  const redo = lips.ready(t.id), behov = Math.ceil(((t.endAt - t.kartaStart) * 24) / 1000), st = lips.state(t.id);
  // takten under repliken, annars den här sidans uppmätta tid per bit (12 rutor)
  const nuK = ((bordet.nu() - t.kartaStart) * 24) / 1000, s = lips.styck(), takt = lips.rate(t.id) ?? (s ? 12000 / s : null);
  const ut = { redo, behov, fore: +((redo - nuK) / 24).toFixed(2), takt: takt === null ? null : Math.round(takt) };
  if (redo >= behov) return { ok: true, ...ut };                                                        // hela munnen är här
  if (st?.fel) return { ok: false, orsak: "arbetaren", ...ut };
  if (redo < nuK + 12) return { ok: false, orsak: redo > 0 ? "for-lite-mun" : "ingen-mun", ...ut };
  if (takt === null) return { ok: false, orsak: "okand-takt", ...ut };
  // takten räcker: snabbare än rösten (24 rutor/s), eller så når resten fram före sista rutan behövs (med 0,25 s marginal)
  if (takt >= 24 || redo + (takt * (behov - nuK)) / 24 >= behov + 6) return { ok: true, ...ut };
  return { ok: false, orsak: "for-langsam", ...ut };
}
// E (Emil 3 nov): vad varje replik blev hos den här spelaren, till servern när den är slut (GET /api/roulette/lip/rapporter)
let rapNu = null;
const rapportera = (r) => fetch("/api/roulette/lip/rapport", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
  body: JSON.stringify({ table: Q.get("table") ?? "", ...r, mobil: matchMedia("(pointer: coarse)").matches, natet: navigator.connection?.effectiveType ?? null,
    downlink: navigator.connection?.downlink ?? null }) }).catch(() => {});
async function medTal(j, visa) {
  const t = j.talk, vanta = (ms) => new Promise((ok) => setTimeout(ok, Math.max(0, ms)));
  if (!lips?.supported) { rapportera({ kind: t.kind, dur: t.dur, rost: false, orsak: "webcodecs-saknas" }); await vanta(bordet.lokalt(t.startAt) - performance.now()); visa(); return; }
  talNu = t; lips.talk(t); tal.set(t.id, t); foljTal();
  // på lägsta nivån (mycket segt internet) rösten i 32 kb/s, så att den inte tar munnens bandbredd
  const rost = new Audio(lips.niva() >= 2 ? `${t.ljud}?q=2` : t.ljud); rost.preload = "auto"; rost.volume = ljud_pa() ? Math.min(1, ljud?.volym ?? 1) : 0;
  await vanta(bordet.lokalt(t.startAt) - performance.now() - 30);
  if (t.avbruten) { if (talNu === t) talNu = null; return; }          // ett småprat som vek för ett svar: inget alls
  // en bit som håller på att landa får 150 ms; mer väntan än så klipper början av rösten
  let h = hinner(t);
  const grans = performance.now() + 150;
  // Emil 27 nov (4G): rösten måste också vara här (nedladdad så att den kan spela), annars börjar den sent och munnen, som går
  // på klockan, hamnar före den; röst och mun alltid ihop, annars bara texten (som blackjacken)
  const rostKlar = () => rost.readyState >= 3 && !rost.error;
  while ((!h.ok || !rostKlar()) && h.orsak !== "arbetaren" && performance.now() < grans) { await vanta(30); h = hinner(t); }
  if (h.ok && !rostKlar()) h = { ...h, ok: false, orsak: "rosten-ej-nere" };
  // "No more bets" går före (Emil 3 nov): en replik vars röst skulle höras medan hon säger det blir text
  const uR = utropU ? bordet.runda(utropU.nr) ?? utropU : null;
  // (Emil 3 nov kväll: bara där utropets mun rör sig, som servern; en replik får höras i tystnaden före och direkt efter)
  const uSp = uR ? talSpann(utrop?.aktiv?.nr === uR.nr ? utrop.aktiv.meta : null) : null, uGlid = uR ? (KS[uR.kast]?.k.durationMs ?? 3750) - 350 : 0;
  const [uFran, uTill] = uSp ? [uGlid + uSp[0] - 150, uGlid + uSp[1] + 50] : [3000, 7200];
  if (uR && t.startAt < uR.kastAt + uTill && t.endAt > uR.kastAt + uFran) h = { ok: false, orsak: "no-more-bets", redo: h.redo, behov: h.behov };
  const rap = { kind: t.kind, dur: +(t.dur ?? 0).toFixed(2), styck: lips.styck(), niva: lips.niva(), bw: lips.bw(), startKbps: START_KBPS, ...h, rost: h.ok, sen: 0, rutor: 0, mun: 0, lant: 0, kroppSen: 0, tyst: 0, ingaBitar: 0, falKlipp: 0 };
  rap.nivaer = lips.nivaer(t.id);
  if (!h.ok) {                                                         // munnen hinner inte: bara texten (Emil)
    lips.drop(t.id); tal.delete(t.id); if (talNu === t) talNu = null; foljId = null; foljTal();
    // hennes egen replik som skulle falla på "No more bets": ingenting, den kommer inte som text; ett svar i
    // chatten visas som text. (Ett svar läggs inte om för en enda sida längre: det sägs till hela bordet, Emil 5 nov.)
    if (t.bord && t.kind !== "answer" && h.orsak === "no-more-bets") { rapportera(rap); return; }
    console.warn(`läppsynken hinner inte (${h.orsak}, ${h.redo}/${h.behov} rutor, takt ${h.takt}): repliken visas som text`);
    rapportera(rap); visa(); return;
  }
  console.log(`läppsynk: ${h.redo}/${h.behov} rutor mun klara när rösten börjar (${h.fore} s före, takt ${h.takt ?? "-"})`);
  const sen = (bordet.nu() - t.startAt) / 1000;
  if (sen > 0.05) rost.currentTime = sen;
  rap.sen = Math.round(sen * 1000);
  if (j.skickad) rap.svarstid = Math.round(performance.now() - j.skickad);   // från frågan till rösten
  rost.addEventListener("playing", () => { rap.rostVid ??= Math.round(bordet.nu() - t.startAt); }, { once: true });   // ms efter startAt (ljudfilen sen?)
  horbar(rost).play().catch((e) => { rap.rostFel = e.name; console.warn("rösten spelas inte:", e.message); });
  // Emil 27 nov: rösten följer bordets klocka som munnen gör: drar den iväg (en stund av buffring, en sen start) justeras
  // farten ±5 % tills den är ikapp, så att den aldrig glider från munnen (hörs inte; tonhöjden behålls)
  const folj = setInterval(() => {
    if (rost.paused || rost.ended) return;
    const glid = rost.currentTime - (bordet.nu() - t.startAt) / 1000;
    rost.playbackRate = glid > 0.06 ? 0.95 : glid < -0.06 ? 1.05 : 1;
  }, 250);
  rost.addEventListener("ended", () => clearInterval(folj), { once: true });
  rapNu = { t, rap };
  visa();
  await vanta(bordet.lokalt(t.endAt) - performance.now() + 1500);
  clearInterval(folj);
  if (talNu === t) talNu = null;
  if (rapNu?.t === t) rapNu = null;
  rap.nivaer = lips.nivaer(t.id);
  rapportera(rap);
}
// E: varje bildruta med dealern i bild medan rösten hörs: munlapp (egen eller lånad), tyst med flit, eller saknad och varför
function rakna(l) {
  const r = rapNu; if (!r) return;
  const n = bordet.nu(); if (n < r.t.startAt || n >= r.t.endAt) return;
  const R2 = r.rap; R2.rutor++;
  if (l) { R2.mun++; if (l.lant) R2.lant++; if (l.lant && l.avstand > 3) R2.kroppSen++; return; }
  if (lips.silentNow()) { R2.tyst++; return; }
  if (lips.ready(r.t.id) <= Math.floor(((n - r.t.kartaStart) * 24) / 1000)) R2.ingaBitar++; else R2.falKlipp++;
}
const ljud_pa = () => ljud?.pa !== false;
// munlappen för det som visas (källa A, eller B under en övertoning): tagningen och rutan på skärmen
function lappNu() {
  const medUtrop = Boolean(utrop?.aktiv?.klar), medLips = Boolean(lips?.active());
  if (!medUtrop && !medLips) { dealer.lapp(null); return; }
  for (const sida of ["A", "B"]) {
    const k = sida === "A" ? dealer.a : dealer.b;
    if (!k) continue;
    let take, ruta = 0, rest = false;
    if (k.typ === "bild") { take = "vila"; rest = true; }
    else {
      const i = kastKallor.indexOf(k), fil = i >= 0 ? kastCfgs[i].klipp : k.fil;
      if (!fil) continue;
      take = tagning(fil); ruta = Math.floor(k.video.currentTime * 24 + 0.01);
    }
    const u = medUtrop && utropOk && k === vila.cur ? utrop.at(take, ruta) : null;   // "No more bets": lappen för rutan
    if (u) { dealer.lapp(sida, u); return; }
    const l = medLips ? lips.at(take, ruta, rest) : null;
    if (l) { dealer.lapp(sida, l); rakna(l); return; }
  }
  dealer.lapp(null); rakna(null);
}
// GPU bara för aktiva spelare (Emil 2 nov): en insats eller ett chattmeddelande värmer arbetaren på servern; sidan värmer
// bara när man ställer sig i chattrutan, aldrig av sig själv (en flik som glömts öppen i dagar kostar ingenting)
if (DELAD) setInterval(() => lips?.prune(), 120000);
// en ny spelare (Emil 3 nov): EN gång när spelet öppnats värms en arbetare och Astrid hälsar välkommen (servern väntar in en
// kall arbetare och släpper den efter 5 min utan insats eller chatt); efter chatten, som äger namnet
const valkommen = () => { if (!DELAD) return; varmVid = performance.now();
  fetch("/api/roulette/lip/warm", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ table: Q.get("table") ?? "", namn: chatt?.namn() ?? "", valkommen: true }) }).catch(() => {}); };

if (!INSPELNING || MOBIL) chatt = (MOBIL ? skapaMobilChatt : skapaChatt)(ROT, { dealer: BORD.dealer.namn, bord: Q.get("table") ?? "", lang: BORD.lang, fas: () => ui.S.fas,
  lage: () => ({ phase: ui.S.fas, last: ui.S.historik.slice(0, 8), result: ui.S.utfall ?? "none" }),
  aktiv: () => { varmVid = 0; varm(); }, fraga: () => bordet?.fragaNu() });
await document.fonts.ready;
ui.passa();

// ---------- rundan ----------
let R = null;                                                          // aktiv runda
let vilaRotor = UPPHAMT - WHEEL.indexOf(START_HISTORIK[0]) * STEG;     // förra numret i fickan vid P
const vilaBoll = (() => { const [x, z] = polar(konst.R_FICKA, UPPHAMT); return [x, konst.Y_F + konst.BR * 0.98, z]; })();
// kulan i handen: skärmläget xy vid tiden inkast.t (sista rutan där klippets kula syns), och samma skärmfart som 3D-kulan
// har på banan vid släppet. Punkten läggs på höjden inkast.hojd i S1. Därifrån glider kulan över i fysikens bana.
const S1kam = cam.clone(); { const c = cam; stallKamera(H, KAM.S1); S1kam.copy(c); S1kam.projectionMatrix.copy(c.projectionMatrix); S1kam.projectionMatrixInverse.copy(c.projectionMatrixInverse); }
const tillSkarm = (v) => { const p = new THREE.Vector3(...v).project(S1kam); return [(p.x + 1) * 960, (1 - p.y) * 540]; };
function franSkarm(x, y, hojd, ut) {
  const p = new THREE.Vector3(x / 960 - 1, 1 - y / 540, 0.5).unproject(S1kam), o = S1kam.position;
  const d = p.sub(o).normalize(), s = (hojd - o.y) / d.y;
  return ut.copy(o).addScaledVector(d, s);
}
const handPunkt = new THREE.Vector3();
function handVid(R, t) {
  if (!R.handFart) {                                                   // 3D-kulans skärmfart de första 20 ms
    const a = tillSkarm(bollVid(R.plan, KONTRAKT.ballReleaseMs, [0, 0, 0])), b = tillSkarm(bollVid(R.plan, KONTRAKT.ballReleaseMs + 20, [0, 0, 0]));
    R.handFart = [(b[0] - a[0]) / 0.02, (b[1] - a[1]) / 0.02];
  }
  const dt = (t - (SP.inkast.t ?? KONTRAKT.ballReleaseMs)) / 1000;
  return franSkarm(SP.inkast.xy[0] + R.handFart[0] * dt, SP.inkast.xy[1] + R.handFart[1] * dt, SP.inkast.hojd, handPunkt);
}
if (!DELAD) forbered(K.START_HISTORIK[0]);

// ---------- det delade bordet ----------
// Rundan som spelas härnäst är serverns aktuella (den första vars satsning inte stängt). Den planeras när förra numret är
// känt (~25 s före kastet), mot en neutral ficka ur seed. Idle-klippen siktar på kastAt och vid kastAt börjar kastet: varje
// runda snurrar, med eller utan insatser (Emil 10 nov, som på ett riktigt kasino; förut hoppades en runda utan insatser över
// och en sen insats flyttade kastet till strax efter stängningen). Vid stängningen låses bordet; numret kommer med nästa svar.
let sistSpelad = -1;
const lokalt = (t) => bordet.lokalt(t);
function planeraDelad(r) {
  if (nasta?.runda === r.nr) return;
  const neutral = WHEEL[r.seed % 37];
  nasta = { runda: r.nr, mal: neutral, neutral, forra: r.forra, nr: r.kast, plan: planera(neutral, r.forra, r.kast, r.seed), klar: null };
  nasta.plan.then((p) => { if (nasta?.runda === r.nr) nasta.klar = p; console.log(`plan runda ${r.nr} (neutral ${neutral}): ${p.planMs} ms`); })
    .catch((e) => console.error("planera", e));
}
function nyttLage(s) {                                                 // serverns svar: historiken och rotorn när ingen runda visas
  if (!ui || R || !DELAD) return;
  ui.sattHistorik(s.historik);
  ui.saldoFranServer(s.saldo, s.rundor.at(-1)?.mina ?? []);         // serverns saldo, mellan rundorna
  const h0 = s.historik[0], v = UPPHAMT - WHEEL.indexOf(h0) * STEG;
  if (((vilaRotor - v) % 360 + 360) % 360 > 0.01 && ((vilaRotor - v) % 360 + 360) % 360 < 359.99) vilaRotor = v;   // t.ex. en runda man inte såg
}
let sistChatt = null;
function styr(nu) {
  chatt?.narvaro?.(bordet.lage?.vid);                                  // mobilens chattrubrik: vilka som är vid bordet
  foljKropp();                                                         // en Astrid för alla: bordets kedja
  if (bordet.lage?.tal) bordetsTal(bordet.lage.tal);                  // hennes nya repliker till bordet
  foljTal();
  if (bordet.lage?.chatt && bordet.lage.chatt !== sistChatt) { sistChatt = bordet.lage.chatt; chatt?.bord(sistChatt); }   // den delade chatten
  if (utropU) {
    // rösten på utropsklippets klocka, bara när det är just det klippet som kastet gled över i (utropOk)
    utropOk = Boolean(R && R.runda === utropU.nr && R.t0 !== null && vila.fil === utrop.klipp && vila.startTid !== null &&
      Math.abs(vila.startTid - (R.t0 + KONTRAKT.durationMs - 350)) < 900);
    utrop.styr(vila.fil, vila.cur?.video?.currentTime ?? null, utropOk);
    if (bordet.nu() > utropU.kastAt + 9000) { utrop.slapp(); utropU = null; utropOk = false; }
  }
  const sn = bordet.nu(), U = bordet.aktuell;
  if (!U) return;
  const egen = U.nr === R?.runda;
  // nedräkningen (Emil 3 nov): hela insatstiden, 20 s från att satsningen öppnar, alltid synlig
  const kvar = U.stangerAt - sn;
  const oppen = sn >= (U.oppnarAt ?? U.stangerAt - NEDRAKNING_MS) - 300;
  const visas = kvar > 0 ? kvar : 0;
  // (en låst runda räknar aldrig ner igen: klockans uppskattning kan backa några ms när ett nytt svar kommer)
  ui.nedrakning(visas > 0 && oppen && (egen ? !R.stangd : U.nr > sistSpelad) ? Math.min(visas, NEDRAKNING_MS) : null);
  ui.takt?.({ oppnarOm: (U.oppnarAt ?? U.stangerAt - NEDRAKNING_MS) - sn });   // mobilens band: "BETS OPEN IN n S"
  // "No more bets" (Emil 3 nov): rundans variant (lappar och röst) laddas i god tid före kastet; hon säger det varje runda
  if (utrop && !R && U.nr > sistSpelad && kvar > 0 && kvar < 14000 && utropU?.nr !== U.nr) { utropU = U; utrop.forbered(U.nr, U.seed); }
  if (R && R.delad) {
    const r = bordet.runda(R.runda);
    // stängt: insatserna låses (servern bekräftar strax); har servern inte sidans senaste lista gäller serverns (SV2-902)
    if (!R.stangd && sn >= R.stangerAt) { R.stangd = true; ui.las(bordet.bekraftad ? null : (r?.mina ?? [])); chatt?.system?.(ui.S.fas === "las" ? sprak(Q.get("lang") ?? "en").t.noMoreBetsChat : null); }
    if (r && R.stangd && !R.bekraftad && bordet.lage.nu >= R.stangerAt) { R.bekraftad = true; ui.bekrafta(r.mina); }
    if (R.mal === null && r?.mal != null) sattMal(r.mal, r);
    // Emil 27 nov (4G): servern publicerar bara de två senaste rundorna (en period är 39 s); en sida som var borta längre än så
    // under ett snurr fick aldrig numret, R lämnades aldrig och bordet stod still tills sidan laddades om. Rundan avslutas
    // stilla och nästa tas som vanligt.
    if (R.mal === null && !r && bordet.lage?.nu > R.stangerAt + 30_000) {
      console.warn("runda", R.runda, "finns inte längre hos servern: hoppas över");
      ui.klar(); vilaRotor = rotorVid(R.plan, 1e9) + vrid(1e9); bollVid(R.plan, 1e9, vilaBoll);
      R = null; if (bordet.lage) nyttLage(bordet.lage);
    }
    return;
  }
  if (R || U.nr <= sistSpelad) return;
  if (U.forra !== null) planeraDelad(U);
  vila.kastVid(lokalt(U.kastAt));
  if (sn < U.kastAt) return;
  if (!nasta?.klar || nasta.runda !== U.nr) return;                  // planen är inte här än
  startaDelad(U, sn, nu);
}
function startaDelad(U, sn, nu) {
  sistSpelad = U.nr;
  const k = KS[U.kast].k, sen = sn - U.kastAt;
  konn.late(sen);
  if (sen > k.durationMs - 400) { console.log("runda", U.nr, "pågår redan: väntar på nästa"); vila.kastVid(null); return; }
  ui.nyRunda();
  valjKast(U.kast);
  const plan = nasta.klar;
  // "No more bets": Astrid i bild tills hon sagt det (utropsklippet börjar där kastklippet glider över, rösten slutar dur in)
  if (utrop) { utrop.forbered(U.nr, U.seed); utropU = U; }
  const ua = utrop?.aktiv?.nr === U.nr ? utrop.aktiv.meta ?? { ljudFore: 0.22, dur: 3.1 } : null;
  const minS3 = ua ? k.durationMs - 350 + ((ua.ljudFore ?? 0.22) + ua.dur) * 1000 + 250 : 0;
  R = { mal: null, runda: U.nr, delad: true, neutral: nasta.neutral, stangerAt: U.stangerAt, plan, T: tider(plan, minS3), gjort: new Set(), t0: null, t: 0,
    studsar: studsar(plan), korn: kornPlan(plan), ljudT: -1, vrid: null };
  nasta = null;
  ljud.spela("stopp");
  vila.kastVid(null);
  R.lugn = vila.kanBrytas();
  R.sen = sen > 1500 ? sen : 0;                                        // kom sent (fliken, nätet): klippet spolas fram
  R.startVid = R.lugn || R.sen ? nu : nu + Math.max(0, vila.kvarMs(nu) - 20);
  console.log("runda", U.nr, "kast", kastCfg.namn, R.sen ? `sent ${Math.round(sen)} ms` : R.lugn ? "startar direkt" : `väntar ${Math.round(R.startVid - nu)} ms på klippets slut`);
}
// numret är dragget: rotorn vrids k fickor (|k| ≤ 18) mjukt medan kulan är på banan, klart före den lämnar banan
function sattMal(mal, r) {
  R.mal = mal; R.vinnare = r.vinnare ?? []; R.rop = forladdaRop(mal);
  let k = (WHEEL.indexOf(R.neutral) - WHEEL.indexOf(mal)) % 37; if (k < 0) k += 37; if (k > 18) k -= 37;
  const a = Math.max(R.t, KONTRAKT.ballReleaseMs + 100), b = Math.max(a + 800, R.plan.info.lamnaBanaMs - 400);
  R.vrid = { d: k * STEG, a, b };
  console.log("numret", mal, `rotorn vrids ${k} fickor under ${Math.round(b - a)} ms`);
}
const vrid = (t) => { const v = R?.vrid; return !v ? 0 : t <= v.a ? 0 : t >= v.b ? v.d : v.d * ease((t - v.a) / (v.b - v.a)); };
// Astrid ropar numret (Emil 2 nov): "6, black." med hennes röst (Cartesia Freja) när numret visas i helbild över hjulet,
// där dealern inte syns (ingen läppsynk). Laddas när numret är känt (delade bordet: vid stängningen, ~9 s före brickan).
const NUMMER = BORD.dealer.nummer;
function forladdaRop(n) {
  if (!NUMMER || INSPELNING || n == null) return null;
  const lang = NUMMER.sprak.includes(BORD.lang) ? BORD.lang : NUMMER.sprak[0];
  // decoded ahead and played through the sound engine (ljud.rost), not an audio element: an iPhone refuses an element that
  // a timer starts, and the call was never heard there (Emil 23 Nov)
  return fetch(`${NUMMER.mapp}${lang}/${n}.mp3`).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); })
    .then((b) => new OfflineAudioContext(1, 48000, 48000).decodeAudioData(b)).catch((e) => { console.warn("numret ropas inte:", e.message); return null; });
}
function ropa(a) {
  if (!a || ljud.pa === false) return;
  const vid = performance.now();
  a.then((buf) => { if (buf && performance.now() - vid < 600 && !ljud.rost(buf)) console.warn("numret ropas inte: ljudmotorn är tyst"); });
}

async function starta(insatser) {
  const runda = nasta;
  let plan;
  try { plan = await runda.plan; } catch (e) {                         // ytterst ovanligt: planera om samma utfall
    console.error(e); runda.plan = planera(runda.mal, runda.forra, runda.nr); plan = await runda.plan;
  }
  valjKast(runda.nr);                                                  // rundans klipp: källa, kontrakt och övertagning
  console.log("kastklipp", kastCfg.namn);
  R = { mal: runda.mal, plan, insatser, T: tider(plan), gjort: new Set(), t0: null, t: 0, studsar: studsar(plan), korn: kornPlan(plan), ljudT: -1, rop: forladdaRop(runda.mal) };
  ljud.spela("stopp");
  // Astrid avslutar en pågående gest (klippet slutar i vilan) innan hon kastar; väntar/lugn bryts med en kort övertoning
  const nu = klocka();
  R.lugn = vila.kanBrytas();
  R.startVid = R.lugn ? nu : nu + Math.max(0, vila.kvarMs(nu) - 20);
  console.log("runda", R.mal, R.T, R.lugn ? "startar direkt" : `väntar ${Math.round(R.startVid - nu)} ms på gestens slut`);
}
async function borjaKast() {
  vila.pausa(); vila.lugn(true);

  kast.video.currentTime = R.sen ? Math.min(R.sen, KONTRAKT.durationMs - 400) / 1000 : 0;
  if (INSPELNING) { await sokKast(0); R.t0 = virt; }
  else {                                                                // avvisas play() går rundan ändå (tidslinjen på egen klocka)
    try { await kast.video.play(); } catch (e) { console.error("kastklippet startar inte:", e.name, e.message); }
    R.t0 = klocka() - kast.video.currentTime * 1000;
  }
  if (R.lugn && !R.sen) { dealer.tonaTill(kast); R.dealerTon = { t0: 0, ms: 160 }; } else dealer.visa(kast);
}
// den inspelade landningen (Emil 4 nov, Evian; "klicken ska ju komma när kulan studsar på något"): varje stöt i fysiken
// (avvisare, rotor, fackvägg, över en fackkant, även i fickan efter vilan) spelar ett riktigt klick ur inspelningen, så
// hårt som kulan slår i. Klicken roteras (aldrig samma två i rad) och kortas när nästa stöt kommer.
// [ms, korn, längd s, styrka]; null utan inspelad landning (då låter stötarna med bankens enskilda ljud)
const KORN_SAMMA = 18, KORN_MAX = 0.13;                             // ms: stötar närmare än så blir ett klick; s: klickets längd
function kornPlan(P) {
  const K = ljud.landning;
  if (!K?.length || !P.stotar) return null;
  const I = P.info, S = P.stotar, val = K.map((_, i) => i).filter((i) => K[i].db > -12);
  const ev = [];
  for (let i = 0; i < S.t.length; i++) {
    if (S.t[i] < I.lamnaBanaMs - 400) continue;
    const { g } = styrka(S.typ[i], S.v[i]);
    if (g < 0.02) continue;
    const f = ev[ev.length - 1];
    if (f && S.t[i] - f[0] < KORN_SAMMA) { f[1] = Math.max(f[1], g); continue; }
    ev.push([S.t[i], g]);
  }
  return ev.map(([t, g], n) => {
    const i = val[(n * 5) % val.length], k = K[i], nasta = ev[n + 1]?.[0];
    const dur = Math.min(k.slut - k.t, KORN_MAX, nasta ? (nasta - t) / 1000 + 0.004 : KORN_MAX);
    return [t - 4, i, dur, +(g * 10 ** (-k.db / 20)).toFixed(3)];    // kornet börjar 4 ms före klicket
  });
}
// studsarna för ljudet: där kulans fart ändras tvärt (avvisare, fackkanter), ur fysikens bana (vid(t) samplad var 1 ms)
function studsar(P) {
  if (P.stotar) {                                                    // fysikens egna stötar (Emil 4 nov): [ms, typ, normalfart]
    const S = P.stotar, ut = [];
    for (let i = 0; i < S.t.length; i++) if (S.t[i] >= P.b0) ut.push([S.t[i], S.typ[i], S.v[i]]);
    return ut;
  }
  const I = P.info, v = (t) => { const a = bollVid(P, t - 2, [0, 0, 0]), b = bollVid(P, t + 2, [0, 0, 0]); return [(b[0] - a[0]) / 0.004, (b[1] - a[1]) / 0.004, (b[2] - a[2]) / 0.004]; };
  const d = [];
  for (let t = I.lamnaBanaMs - 300; t < I.vilaMs; t++) { const a = v(t - 3), b = v(t + 3); d.push([t, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])]); }
  const ut = []; let sist = -1e9;
  for (let i = 1; i < d.length - 1; i++) {
    const [t, x] = d[i];
    if (x > 0.35 && x >= d[i - 1][1] && x >= d[i + 1][1] && t - sist > 30) { ut.push([t, -1, Math.min(1, x / 3)]); sist = t; }
  }
  return ut;
}
// händelser på rundans tidslinje
function handelser(t) {
  const T = R.T, en = (namn, vid, f) => { if (t >= vid && !R.gjort.has(namn)) { R.gjort.add(namn); f(); } };
  en("vilaIgen", KONTRAKT.durationMs - 350, () => {                  // klippets sista rutor glider mot vilan: tona över 350 ms
    // "No more bets" (Emil 3 nov): kastklippet glider över i utropets lugna klipp från ruta 0, där rösten ligger så att den
    // hörs vid stängningen (5 s efter kastet) och lappen gjord för varje ruta ritas (js/utrop.mjs); det går före en replik
    if (R.delad && utrop?.aktiv?.nr === R.runda && utrop.aktiv.klar && !R.sen) vila.nastaBlir(utrop.klipp);
    const k = vila.borja(klocka());
    const tona = () => { dealer.tonaTill(vila.kalla); R.dealerTon = { t0: R.t, ms: Math.max(80, KONTRAKT.durationMs - R.t) }; };
    k?.then ? k.then(tona) : tona();
  });
  if (R.mal === null) { if (t >= T.tBricka - 500) konn.late(1000); return; }   // det delade bordet: numret har inte kommit än (nätet): skylten
  en("bricka", T.tBricka, () => { ui.bricka(R.mal); ropa(R.rop); });   // numret i helbild: Astrid ropar det (rösten utan bild)
  en("brickaBort", T.tTillbaka + 500, () => ui.brickaBort());
  en("sager", T.tTillbaka, () => ui.sagNummer(R.mal));                 // tillbaka hos Astrid: hon säger numret
  en("pjas", T.tPjas, () => ui.landat(R.mal));
  if (!R.plan.stotar) en("klonk", R.plan.info.vilaMs, () => ljud.spela("klonk"));   // med fysikens stötar hörs landningen i dem
  en("vinst", T.tVinst, () => {
    const r = ui.vinst(R.mal, R.delad ? R.vinnare : null); console.log("avräkning", r); vila.lugn(false);
    // vinstljudet (Emil 5 nov): plinget, eller myntet strax före den första stapeln (staplarna börjar 450 ms in, js/ui.mjs
    // utbetala); markervarianten spelas av utbetala, en gång per stapel. Reaktion: vila.reagera(...) när Emil valt vilken
    if (r.vinst > 0 && ljud.vinstljud === "pling") ljud.spela("vinst");
    else if (r.vinst > 0 && ljud.vinstljud === "mynt") ljud.spela("vinstljud", { om: 0.2 });
  });
  en("klar", T.tKlar, () => {
    ui.klar();
    vilaRotor = rotorVid(R.plan, 1e9) + vrid(1e9); bollVid(R.plan, 1e9, vilaBoll);
    if (R.delad) { R = null; if (bordet.lage) nyttLage(bordet.lage); } else { forbered(R.mal); R = null; }
  });
}

// ---------- varje bildruta ----------
const bollTmp = [0, 0, 0];
// SV2-879 (Antonio, Betsson 18 Nov: "the way the dealer launches the ball feels completely unnatural"): the hand-off from
// the filmed hand to the rendered ball. Before: the 3D ball popped in at full brightness and glided into the physics' path
// in 150 ms. Now: it glides over 380 ms (or the clip's own value if longer; ?inkastMs= still wins), fades in over its
// first 110 ms (the clip's ball is in her fingers there) and carries a short motion-blur trail while it is fast, so the
// launch reads as one movement out of her hand instead of a cut between film and graphics.
const INKAST_MS = Q.has("inkastMs") ? +Q.get("inkastMs") : Math.max(380, KS.reduce((a, k) => Math.max(a, k.s?.inkast?.ms ?? 0), 0));
const TONA_IN_MS = 110;
// window 2 (SV2-879): the ball shows 80 ms before the release, in her fingers, following the hand's own motion (FORE_MS), and
// it starts in the hand's shade: dimmer and without the lacquer's gloss, reaching full light and gloss 300 ms after the
// release (LJUS_MS), so it does not light up as a bright, glossy dot the moment it leaves her hand.
const FORE_MS = 80, LJUS_MS = 300;
const BAS = { cc: boll.material.clearcoat ?? 0, col: boll.material.color.clone() }, ljusTmp = new THREE.Color();
function bollTon(t, sl) {
  const m = boll.material, a = t < sl - FORE_MS ? 0 : Math.min(1, (t - sl + FORE_MS) / (TONA_IN_MS + FORE_MS));
  if (a < 1 && !m.transparent) { m.transparent = true; m.needsUpdate = true; }
  m.opacity = a;
  if (a >= 1 && m.transparent) { m.transparent = false; m.opacity = 1; m.needsUpdate = true; }
  const l = t < sl - FORE_MS ? 0 : ease(Math.min(1, (t - sl + FORE_MS) / (LJUS_MS + FORE_MS)));
  if ("clearcoat" in m) m.clearcoat = BAS.cc * lerp(0.25, 1, l);
  m.color.copy(ljusTmp.copy(BAS.col).multiplyScalar(lerp(0.82, 1, l)));
}
// the trail: four fainter copies of the ball a few ms behind it on its own path, shown only while it moves fast
const SLADD = [8, 16, 24, 32].map((d, i) => {
  const s = new THREE.Mesh(boll.geometry, new THREE.MeshBasicMaterial({ color: "#f3efe4", transparent: true, opacity: 0, depthWrite: false }));
  s.renderOrder = 2; s.visible = false; boll.parent.add(s);
  return { d, s, a: [0.28, 0.18, 0.11, 0.06][i] };
});
const sladdTmp = [0, 0, 0];
function sladd(t, sl) {
  const P = R?.plan, pa = P && t >= sl + 40;
  let fart = 0;
  if (pa) { const a = bollVid(P, t - 10, [0, 0, 0]), b = bollVid(P, t + 10, [0, 0, 0]); fart = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.02; }
  const styrka = Math.max(0, Math.min(1, (fart - 0.6) / 1.4));       // m/s: nothing on a slow ball, full on the track
  for (const g of SLADD) {
    if (!pa || styrka <= 0) { g.s.visible = false; continue; }
    bollVid(P, t - g.d, sladdTmp);
    const u = Math.min(1, (t - sl) / INKAST_MS), h = u < 1 ? handVid(R, t - g.d) : null, e = ease(u);
    g.s.position.set(h ? lerp(h.x, sladdTmp[0], e) : sladdTmp[0], h ? lerp(h.y, sladdTmp[1], e) : sladdTmp[1], h ? lerp(h.z, sladdTmp[2], e) : sladdTmp[2]);
    g.s.scale.setScalar(0.96);
    g.s.material.opacity = g.a * styrka * Math.min(1, (t - sl) / TONA_IN_MS);
    g.s.visible = true;
  }
}
let forraBild = { id: "S1", k: KAM.S1 };
function satt(t) {
  if (!R || R.t0 === null) {                                          // mellan rundorna (och medan en gest avslutas)
    ljud.ram(0, 0, 0);
    rotor.rotation.y = -rad(vilaRotor);
    boll.visible = true; boll.position.set(...vilaBoll); bollTon(1, 0);
    for (const g of SLADD) g.s.visible = false;
    return bild(-1, null);
  }
  const P = R.plan;
  rotor.rotation.y = -rad(rotorVid(P, t) + vrid(t));
  const sl = KONTRAKT.ballReleaseMs;
  if (t < sl - FORE_MS) boll.visible = false;
  else if (t < sl) { boll.visible = true; boll.position.copy(handVid(R, t)); }   // (window 2: in her fingers, just before the release)
  else {
    boll.visible = true;
    bollVid(P, t, bollTmp);
    const u = (t - sl) / INKAST_MS;
    if (u < 1) { const e = ease(u), h = handVid(R, t); boll.position.set(lerp(h.x, bollTmp[0], e), lerp(h.y, bollTmp[1], e), lerp(h.z, bollTmp[2], e)); }
    else boll.position.set(...bollTmp);
  }
  bollTon(t, sl);
  sladd(t, sl);
  // ljudet: rotorns fart, kulans fart och om den rullar (banan, lutningen) eller studsar
  const rf = (rotorVid(P, t + 20) + vrid(t + 20) - rotorVid(P, t - 20) - vrid(t - 20)) / 0.04;
  let kf = 0, rull = 0;
  if (t >= sl) {
    const a = bollVid(P, t - 8, [0, 0, 0]), b = bollVid(P, t + 8, [0, 0, 0]);
    kf = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.016;
    const fas = P.fas[Math.min(P.fas.length - 1, Math.max(0, Math.round(t - P.b0)))];
    rull = [0, 0, 1, 0.8, 0.3, 0, 0][fas] ?? 0;
  }
  ljud.ram(rf, kf, rull);
  if (R.korn) {                                                       // den inspelade landningen: 40 ms framförhållning, exakt schemalagd
    for (const [ts, i, dur, g] of R.korn) if (ts > R.ljudT + 40 && ts <= t + 40 && t - ts < 120) {
      bollVid(P, ts, bollTmp); ljud.spela("korn", { i, dur, g, om: (ts - t) / 1000, pan: +(bollTmp[0] / 0.9 * 0.5).toFixed(2) });
    }
  } else for (const [ts, typ, v] of R.studsar) if (ts > R.ljudT && ts <= t && t - ts < 120) {
    bollVid(P, ts, bollTmp); ljud.spela("stot", { typ, v, pan: +(bollTmp[0] / 0.9 * 0.5).toFixed(2) });   // vänster–höger efter kulans x
  }
  R.ljudT = t;
  if (R.dealerTon && R.t0 !== null) { const d = R.dealerTon, u = Math.min(1, (t - d.t0) / d.ms); dealer.mix(Math.max(0, u)); if (u >= 1) R.dealerTon = null; }
  return bild(t, R);
}
// mobilen ritar bara utsnittet som syns i bildfönstret (resten av scenen ligger utanför det)
let klippt = "";
function klipp() {
  const [x0, w] = utsnitt(), n = `${x0},${w}`;
  if (n === klippt) return;
  klippt = n; renderer.setScissor(x0, 0, w, 1080); renderer.setScissorTest(true);
}
function rita(b) {
  if (MOBIL) klipp();
  stallRum(H, b.id === "S1" ? "S1" : "hjul", b.k.sudd ?? 0);
  stallKamera(H, b.k);
  renderer.render(scene, cam);
  if (b.id === "S1") { lappNu(); dealer.rita(renderer); }
}
// fliken dold mitt i kastet eller snurret: klipp, fysik och kamera hoppar fram till resultatet i S1 (inget hinner ur synk)
function hoppaTillResultat(nu) {
  if (!R || R.t0 === null || R.gjort.has("sager")) return;           // resultatet visas redan: inget att hoppa över
  kast.video.pause();
  R.t0 = nu - (R.T.tTillbaka - 100); R.t = R.T.tTillbaka - 100; R.ljudT = R.t;
  if (R.dealerTon) { dealer.mix(1); R.dealerTon = null; }
  console.log("fliken var dold: hoppar till resultatet");
}
let doldSedan = null;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { doldSedan = performance.now(); ljud.tyst(true); return; }
  ljud.tyst(false);
  if (!INSPELNING && doldSedan !== null && performance.now() - doldSedan > 600) hoppaTillResultat(performance.now());
  doldSedan = null;
});
function ruta(nu) {
  if (DELAD) styr(nu);
  if (R && R.t0 === null && !R.startar && nu >= R.startVid) { R.startar = true; borjaKast(); }
  if (vila.uppdatera(nu) && (!R || (R.t0 !== null && R.gjort.has("vilaIgen") && !R.dealerTon))) dealer.visa(vila.kalla);
  if (R && R.t0 !== null) {
    if (!INSPELNING && !kast.video.paused && !kast.video.ended && R.t < KONTRAKT.durationMs) {   // följ videons klocka (mjukt) medan klippet spelar
      const mal = nu - kast.video.currentTime * 1000; R.t0 += (mal - R.t0) * 0.15;
    }
    R.t = nu - R.t0;
  }
  const t = R && R.t0 !== null ? R.t : -1;
  const b = satt(t);
  if (b.id !== forraBild.id) {                                         // klipp: rakt klipp (med ?ton=ms tonas förra bilden ut över den nya)
    if (TON_MS > 0) { rita(forraBild); renderer.copyFramebufferToTexture(snap); ton = { t0: nu }; }
    ui.vy(b.id === "S1" ? "S1" : "hjul");
  }
  rita(b);
  if (ton) {
    const u = (nu - ton.t0) / TON_MS;
    if (u >= 1) ton = null;
    else { tonU.uA.value = 1 - ease(u); tonU.uZ.value = 1 + 0.035 * u; const ac = renderer.autoClear; renderer.autoClear = false; renderer.render(tonScen, tonKam); renderer.autoClear = ac; }
  }
  forraBild = b;
  if (R && R.t0 !== null) handelser(R.t);
  for (const f of uppgifter) if (f(nu)) uppgifter.delete(f);
}

// bildkvalitet (inställningarna): hög = skuggor (karta 1024), låg = utan skuggor för svagare datorer
function satKvalitet(niva) {
  const pa = niva !== "lag";
  if (renderer.shadowMap.enabled === pa) return;
  renderer.shadowMap.enabled = pa;
  scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
}
// ---------- uppvärmning: alla shaders kompileras före första bilden ----------
laddText.textContent = LADD.studio;
for (const b of [bild(-1, null), { id: "S3", k: KAM.S3 }, { id: "S3", k: { ...NARA, az: UPPHAMT - 180, mal: P205 } }]) { satt(-1); rita(b); }
dealer.tonaTill(kast); dealer.mix(0.5); rita({ id: "S1", k: KAM.S1 }); dealer.visa(vila.kalla);
renderer.copyFramebufferToTexture(snap); tonU.uA.value = 0.01; renderer.autoClear = false; renderer.render(tonScen, tonKam); renderer.autoClear = true;

// ---------- inspelningsläget: klippet spolas till rätt ruta innan bilden ritas ----------
function sokRuta(kalla, f, fps) {
  if (f === kalla.ruta) return Promise.resolve();
  kalla.ruta = f;
  return new Promise((ok) => {
    const v = kalla.video;
    v.addEventListener("seeked", () => { kalla.tex.needsUpdate = true; v.requestVideoFrameCallback ? v.requestVideoFrameCallback(() => ok()) : ok(); }, { once: true });
    setTimeout(ok, 400);                                               // aldrig hänga om spolningen uteblir
    v.currentTime = (f + 0.5) / fps;
  });
}
const sokKast = (tMs) => sokRuta(kast, Math.max(0, Math.min(kastCfg.rutor - 1, Math.floor((tMs / 1000) * kastCfg.fps))), kastCfg.fps);
const sokVila = (nu) => (vila.cur && !vila.pausad ? sokRuta(vila.cur, vila.ruta(nu), 24) : Promise.resolve());

const fpsEl = Q.get("fps") === "1" ? Object.assign(document.createElement("div"), { id: "fps" }) : null;
if (fpsEl) scen.append(fpsEl);
const ftid = [];
window.__spel = {
  ritaVy(b) { rita(b); },   // prov: en vy ritad direkt (stillbilder av hjulet utan runda)
  H, ui, dealer, vila, KAM, BORD, handPunkt, bild, ljud, hoppaTillResultat, satKvalitet, pjasBild, kastCfgs, kastKallor, FORMAT,
  get kast() { return kast; }, get kastCfg() { return kastCfg; }, get KONTRAKT() { return KONTRAKT; }, get SP() { return SP; }, get kastNr() { return kastNr; },
  provSlump(n) { const s = sistaKast, ut = Array.from({ length: n }, slumpaKast); sistaKast = s; return ut; },   // prov av klippslumpen (påverkar inte spelet)
  // kulbanan i skärmkoordinater för en kamera (prov av att bordet inte skymmer kulan)
  banaPaSkarm(k, r = 0.866, yy = -0.038) { stallKamera(H, k); cam.updateMatrixWorld(); const ut = []; for (let th = 0; th < 360; th += 5) { const [x, z] = polar(r, th), p = new THREE.Vector3(x, yy, z).project(cam); ut.push([th, (p.x + 1) * 960, (1 - p.y) * 540]); } return ut; },
  get runda() { return R; }, get nasta() { return nasta; }, ftid, bordet, DELAD, get sistSpelad() { return sistSpelad; },
  lips, get talNu() { return talNu; }, utrop, get utropU() { return utropU; },
  // läppsynken just nu (prov): vad som visas och varför en lapp väljs eller inte
  lappLage() {
    const k = dealer.a, i = kastKallor.indexOf(k), fil = k?.typ === "bild" ? "vila" : i >= 0 ? kastCfgs[i].klipp : k?.fil;
    const take = fil ? tagning(fil) : null, ruta = k?.video ? Math.floor(k.video.currentTime * 24 + 0.01) : 0;
    return { take, ruta, aktiv: lips?.active() ?? null, har: talNu ? lips?.has(talNu.id) : null, varfor: take && lips ? lips.why(take, ruta) : null,
      sida: dealer.uniforms.uLappSida.value, foljer: vila.foljer, nu: bordet?.nu(), talStart: talNu?.kartaStart };
  },
  // rotorns vinkel och kulans ficka just nu (prov av att kulan landar i serverns nummer)
  fickaNu() { const t = R && R.t0 !== null ? R.t : -1; if (t < 0) return null; const b = bollVid(R.plan, t, [0, 0, 0]), th = ((Math.atan2(-b[0], b[2]) * 180) / Math.PI + 360) % 360, rg = rotorVid(R.plan, t) + vrid(t); return WHEEL[(((Math.round((th - rg) / STEG)) % 37) + 37) % 37]; },
  // prov av nyckeln: kastklippets ruta n nycklad över svart och över vitt (verktyg/jamfor-nyckel.mjs jämför med Python)
  async provNyckel(n) {
    await sokKast((n + 0.01) * 1000 / kastCfg.fps); dealer.visa(kast);
    const ut = [];
    for (const f of [0x000000, 0xffffff]) { renderer.setClearColor(f, 1); renderer.clear(); dealer.rita(renderer); ut.push(renderer.domElement.toDataURL("image/png")); }
    renderer.setClearColor(0x000000, 0); dealer.visa(vila.kalla);
    return ut;
  },
  // kostnad per bild utan vsync: rita n gånger och vänta in GPU:n (readPixels av 1 px) efter varje
  provKostnad(id, n = 240) {
    const gl = renderer.getContext(), px = new Uint8Array(4), b = id === "S1" ? { id, k: KAM.S1 } : id === "S3" ? { id, k: KAM.S3 } : { id, k: { ...NARA, az: UPPHAMT - 180, mal: P205 } };
    const tid = [];
    for (let i = 0; i < n + 20; i++) {
      const t = performance.now(); rotor.rotation.y = -rad(i * 3); rita(b); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (i >= 20) tid.push(performance.now() - t);
    }
    tid.sort((a, b) => a - b);
    return { median: +tid[n >> 1].toFixed(2), p95: +tid[Math.floor(n * 0.95)].toFixed(2) };
  },
  // inspelning: sätt klockan och rita (await före skärmdump)
  async steg(nu) {
    virt = nu;
    if (R && R.t0 !== null && R.t0 + 0 <= nu && nu - R.t0 < KONTRAKT.durationMs + 200) await sokKast(nu - R.t0);
    if (R && R.t0 === null && !R.startar && nu >= R.startVid) { R.startar = true; await borjaKast(); }
    vila.uppdatera(nu) && (!R || (R.t0 !== null && R.gjort.has("vilaIgen") && !R.dealerTon)) && dealer.visa(vila.kalla);
    await sokVila(nu);
    await H.topp?.dealer?.sok?.(nu);                                      // Astrids idle-klipp i hjulvyn (hjul.mjs)
    ruta(nu);
    for (const a of document.getAnimations()) {                          // CSS-animationer följer den egna klockan
      if (a.__v0 === undefined) { a.__v0 = nu; a.pause(); }
      a.currentTime = nu - a.__v0;
    }
  },
};
laddText.textContent = LADD.valkommen;
grind.klart();                                                          // öppnas nu, eller när GPU:n är godkänd (js/grind.mjs)
document.body.dataset.spel = "klar";
if (!INSPELNING) {
  let forr = performance.now(), n = 0, acc = 0;
  // Emil 27 nov (svag dator): bildtiden över 28 ms i median under 180 bildrutor vid bordet (under ~35 bilder/s) ger det låga
  // läget (utan skuggor, inställningarnas "låg") för resten av besöket; en spelare som själv valt "hög" behåller det
  const auto = { fonster: [], gjord: false, vald: (() => { try { return localStorage.getItem("roulette.kvalitet") !== null; } catch { return false; } })() };
  const autoKval = (dt) => {
    if (auto.gjord || auto.vald || grind.uppe || document.hidden || dt > 1000 || !renderer.shadowMap.enabled) return;
    auto.fonster.push(dt); if (auto.fonster.length > 180) auto.fonster.shift();
    if (auto.fonster.length < 180) return;
    const med = [...auto.fonster].sort((x, y) => x - y)[90];
    if (med > 28) { auto.gjord = true; satKvalitet("lag"); console.warn(`bildtiden ${med.toFixed(0)} ms i median: låg bildkvalitet (utan skuggor)`); }
  };
  // Emil 27 nov ("skylten ska visas när det är bildstopp och hack, så att spelaren förstår att det är anslutningen"): en
  // bildruta över 0,25 s, eller dealerns klipp som söker eller väntar på data i mer än 0,3 s, tänder skylten ("så fort det är hackigt"), när linjen
  // visat sig svag (munnen på en lägre nivå, laddningen under 3 Mbit/s, eller skylten redan uppe); på en snabb linje är
  // ett hack datorns, inte anslutningens
  let hackVid = 0;
  const svagLinje = () => (lips?.niva?.() ?? 0) >= 1 || (START_KBPS != null && START_KBPS < 3000) || konn.visible;
  const hack = (nu, dt) => {
    const v = dealer.a?.video, star = v && !v.paused && (v.seeking || v.readyState < 3);
    hackVid = star ? hackVid || nu : 0;
    if ((dt > 250 && dt <= 1500) || (hackVid && nu - hackVid > 300)) { if (svagLinje()) konn.stutter(); }
  };
  const loop = (nu) => {
    const dt = nu - forr; forr = nu;
    autoKval(dt); hack(nu, dt);
    if (dt > 1500) hoppaTillResultat(nu);                              // datorn sov eller fliken frystes
    ftid.push([dt, forraBild.namn ?? forraBild.id, R && R.t0 !== null ? Math.round(R.t) : -1]); if (ftid.length > 20000) ftid.shift();
    if (fpsEl) { acc += dt; n++; if (acc > 500) { fpsEl.textContent = `${(1000 * n / acc).toFixed(1)} fps`; acc = 0; n = 0; } }
    ruta(nu);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
