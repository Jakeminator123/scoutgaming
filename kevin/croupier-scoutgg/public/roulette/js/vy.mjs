// Vyn: desktop (scenen 1920×1080 skalad till fönstret) eller mobil (Emil 10–12 nov, designen R4 i
// croupier-consult/roulette/mockups/34_2026-11-10_mobil-design/BESLUT.md). Samma spel, samma bord och samma rundor: mobilen
// ritar exakt samma scen (rum, 3D-hjul, nycklad dealer, läppsynk) och visar ett utsnitt av den i ett fönster överst, med
// ett stående satsbord under. Mobil och desktop sitter vid samma bord (server/roulette-rounds.mjs vet ingen skillnad).
//   mobil     fönstret är stående (höjd > 1,15 × bredd) eller smalt (högst 820 px brett, som blackjackens gräns, och inte
//             utpräglat liggande): telefoner, och ett smalt webbläsarfönster på en dator
//   desktop   allt annat (även en telefon på tvären: samma bild som desktop)
//   ?vy=mobil | ?vy=desktop tvingar; inspelningen (?inspelning=1) är desktop om inget annat sägs
// Vyn byggs när sidan laddas. Ändras fönstret så att vyn skulle bli en annan (en telefon vrids, ett fönster dras smalt
// eller brett på en dator) laddas sidan om (insatserna för den öppna rundan ligger kvar på servern).
//
// Mobilens mått (designen är 390 px bred; allt skalas med fönstrets bredd):
//   bildfönster (överst, ingen topprad) · band 54 över dess nederkant · bordet i sin ram (nolla 32 + 13 rader + 20) · sidfot 32
// Bilden har alltid samma inzoomning (hela scenens höjd = HEL designpixlar). Under satsningen visas bara dess övre del
// (bildfönstret kapas nedifrån, Emil 12 nov), så att bordet får höga fält; vid "No more bets" krymper bordet (hela syns, med insatserna) och
// fönstret växer till hela bilden (ui-mobil.mjs sätter klassen nere på #mob).
// Höjden 750–930 designpixlar tas upp av bildfönstret (200–HEL) och bordets rader (22–30); ett lägre fönster skalas efter
// höjden och ställs i mitten, ett högre får luft under sidfoten.
const SIDA = typeof location !== "undefined";                          // (måtten räknas även i serverns tester, utan sida)
const Q = new URLSearchParams(SIDA ? location.search : "");
const TVINGA = Q.get("vy");
const SMAL = 820;                                                      // blackjackens gräns (app.js: max-width 820px)
const staende = () => innerHeight > innerWidth * 1.15 || (innerWidth <= SMAL && innerHeight >= innerWidth * 0.8);
export const MOBIL = !SIDA ? false : TVINGA === "mobil" ? true : TVINGA === "desktop" ? false : Q.get("inspelning") === "1" ? false : staende();

export const B = 390, H_MIN = 750, H_MAX = 930, NOLLA = 32;            // NOLLA: nollans höjd på bordet
export const HEL = 360;                                                // hela bildens höjd (scenens 1080): utsnittet är 1170 brett
export const FAST = 6 + (NOLLA + 20) + 10 + 32;                  // (bandet 54 ligger genomskinligt över bildens nederkant)              // allt utom bildfönstret och bordets 13 rader
// utsnittet ur scenen: mitt på Astrid och hjulet (som mockupens bilder: x 300–1539 av 1920 vid 340 px höjd)
export const UTSNITT_CX = 920;

/** måtten för ett fönster b × h (CSS-px): skalan k, designhöjden H, bildfönstrets höjd och bordets radhöjd */
export function matt(b = SIDA ? innerWidth : B, h = SIDA ? innerHeight : 844) {
  let k = b / B, H = h / k;
  if (H < H_MIN) { k = h / H_MIN; H = H_MIN; }
  const hojd = Math.min(H, H_MAX), rest = hojd - FAST;
  const rad = Math.max(22, Math.min(34, Math.round((rest - 325) / 13 * 2) / 2));   // höga fält, som desktopens
  const video = Math.max(200, Math.min(HEL, Math.floor(rest - 13 * rad)));
  return { k, H: hojd, video, rad, hel: HEL, x: (b - B * k) / 2, y: Math.max(0, (h - hojd * k) / 2) * (H > H_MAX ? 0.35 : 1) };
}

let M = null;
/** bygger mobilens stomme runt scenen: #mob > .m-fonster > #scen, #mui (gränssnittet) och laddningsskärmen */
export function byggMobil() {
  document.documentElement.classList.add("mobil");
  const scen = document.getElementById("scen"), laddar = document.getElementById("laddar");
  const mob = Object.assign(document.createElement("div"), { id: "mob" });
  const fonster = Object.assign(document.createElement("div"), { className: "m-fonster" });
  const mui = Object.assign(document.createElement("div"), { id: "mui" });
  document.body.prepend(mob);
  fonster.append(scen); mob.append(fonster, mui);
  if (laddar) mob.append(laddar);
  document.getElementById("ui")?.remove();                           // desktopens gränssnittsrot används inte
  // sidan får aldrig rulla eller zooma (tangentbordet, dubbeltryck): spelet fyller fönstret
  const meta = document.querySelector('meta[name="viewport"]');
  if (meta) meta.content = "width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover,interactive-widget=resizes-visual";
  return { mob, fonster, mui, scen };
}
/** ställer skalan och utsnittet efter fönstret; kallas vid start och när fönstret ändras */
export function skalaMobil() {
  const mob = document.getElementById("mob"), scen = document.getElementById("scen");
  if (!mob) return null;
  M = matt();
  mob.style.transform = `translate(${M.x.toFixed(2)}px, ${M.y.toFixed(2)}px) scale(${M.k.toFixed(5)})`;
  mob.style.height = `${M.H}px`;
  mob.style.setProperty("--video", `${M.video}px`);
  mob.style.setProperty("--rad", `${M.rad}px`);
  mob.style.setProperty("--hel", `${M.hel}px`);
  mob.style.setProperty("--ned", `${M.hel - M.video}px`);
  const bordh = NOLLA + 20 + 13 * M.rad;                             // vid No more bets krymper bordet så att hela ryms under bilden
  mob.style.setProperty("--kn", ((bordh - (M.hel - M.video)) / bordh).toFixed(4));
  const s = M.hel / 1080, x0 = UTSNITT_CX - B / s / 2;
  scen.style.transform = `translate(${(-x0 * s).toFixed(2)}px, 0) scale(${s.toFixed(5)})`;
  return M;
}
/** de senaste måtten (skalaMobil) */
export const mobilMatt = () => M ?? matt();
/** utsnittet i scenens pixlar [x0, bredd]: det som syns i bildfönstret (resten behöver inte ritas) */
export function utsnitt() {
  const m = mobilMatt(), s = m.hel / 1080, b = B / s;
  return [Math.max(0, Math.floor(UTSNITT_CX - b / 2) - 2), Math.min(1920, Math.ceil(b) + 4)];
}

// fönstret ändras så att vyn skulle bli en annan: sidan laddas om (inte medan man skriver: tangentbordet ändrar höjden)
if (SIDA && !TVINGA && Q.get("inspelning") !== "1") {
  let timer = null;
  const kolla = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const skriver = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "");
      if (!skriver && staende() !== MOBIL) location.reload();
    }, 400);
  };
  addEventListener("resize", kolla);
  screen.orientation?.addEventListener?.("change", kolla);
  addEventListener("orientationchange", kolla);
}
