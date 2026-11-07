// Helfigur-ankaret för till och från bord (tillbord.mjs; Jakob 2026-11-07: "Dealern går ut och dealern går in ska båda
// vara med … vi där behöver hela hennes figur"). Filmbanken och VILA-bilden visar dealern avskuren vid relingen, så wan3
// skulle annars få hitta på hela den stående kroppen själv. Ankaret är en stående helkroppsbild av samma person, och
// båda riktningarna låses i den (VILA ↔ helfigur ↔ tom).
//
//   bild           gpt_image_2_5_flare (1088:1920, 8 credits) med VILA-bilden (@vila: kläder, hår, glasögon) och fotot
//                  eller porträttet (@identity: ansiktet) som referenser: samma person stående, hela figuren med skor,
//                  på plant grönt utan golv, bord eller sko (HELFIGUR_PROMPT)
//   mått           figurProfil: hjässa, fötter, huvudets bredd och avståndet hjässa → axlar på siluetten (nyckelAlfa).
//                  Skalan mot VILA är medel av de två kvoterna (huvudbredd och hjässa → axlar); de får skilja högst
//                  HELFIGUR.krav.skalaAvvik. Hel figur: hjässa och fötter minst HELFIGUR.marginal från bildens kant och
//                  högst HELFIGUR.krav.kantPct dealerpixlar i bildens yttre ram (nycklingsbart grönt runt om). Likhet:
//                  tröjans färg (ΔE mellan bålens medelfärg i VILA och i bilden), lägst vinner bland godkända
//   16:9           helfigurBild: bilden nycklas (nyckelAlfa, grönt tvättas ur kanten) och läggs på tom.png (samma gröna och
//                  samma sko som den tomma änden), skalad till VILA:s storlek i dealerplanet (planet 1080×1920 är
//                  608×1080 i 16:9) med hjässan på VILA:s hjässrad och mitten på x (tillbord.mjs: VILA:s plats, där hon
//                  står upp innan hon går). Fötterna ska rymmas i bilden
import { decode, deltaE, nyckelAlfa, siluett } from './matning.mjs';
import { r3, run } from './util.mjs';

export const HELFIGUR = Object.freeze({
  // Förval för figurens mitt i 16:9-bilden när ingen ges (tillbord.mjs ger VILA:s plats i dealerplanet, x 656–1264).
  x: 960,
  // Hjässa och fötter minst 1 % av bildens höjd från kanten.
  marginal: 0.01,
  // Dealerplanets skala i 16:9-bilden (1920 rader blir 1080).
  plan16: 1080 / 1920,
  krav: Object.freeze({ kantPct: 0.2, skalaAvvik: 0.15, deltaE: 18 }),
});
export const HELFIGUR_PROMPT = 'Full-body photograph of the same person as in @vila, standing upright on their own, seen straight from the front at eye level by a static camera. @vila shows them at a blackjack table cut at the waist; @identity shows the same person: keep the face, glasses if any, hair, skin tone, build and exactly the same top as in @vila. Below the top they wear plain dark trousers and simple dark flat shoes that suit the outfit. The whole figure is visible from the top of the head to the soles of the shoes, with green space above the head and below the feet; the figure fills about 85 % of the image height and stands in the middle. Arms hang relaxed at the sides, hands open and natural with five fingers each, feet together, a calm friendly expression looking at the camera. Plain flat bright chroma-key green background everywhere (the same green as in @vila), no floor line, no shadow on the floor, no table, no chair, no card shoe, no props, no text, no logos. Photorealistic, even soft studio lighting, sharp focus. One single full-frame image.';
export const HELFIGUR_REGEL = 'Helfigur-ankaret: hela figuren i bild (hjässa och fötter minst 1 % från kanten, högst 0,2 % dealerpixlar i bildens yttre ram), skalan mot VILA ur huvudets bredd och hjässa → axlar (kvoterna högst 15 % isär), tröjans färg högst ΔE 18 från VILA; lägst ΔE vinner. '
  + 'Bilden läggs skalad på tom.png med hjässan på VILA:s rad, vänster om dealerplanet, och fötterna ska rymmas i 16:9-bilden.';

/**
 * Siluettens profil (bitmask w×h): hjässa (första rad med minst 3 pixlar), mitten (medel-x i hjässans 16 första rader) och,
 * rad för rad, den sammanhängande sträcka som ligger närmast mitten (så att lösa bitar vid sidorna, som bankens
 * relingsstumpar i VILA, inte räknas). Huvudets bredd är den bredaste sträckan ovanför halsen, axlarna den första rad
 * under halsen som är 1,6 gånger så bred, fötterna den sista rad med en sträcka och bålen rutan från axlarna lika långt ner som
 * hjässa → axlar, huvudets bredd åt var sida. utom: [x0, y0, x1, y1] som inte räknas (kortskon i VILA). Ren funktion;
 * null utan figur.
 */
export function figurProfil(mask, w, h, { utom = null } = {}) {
  const pa = (x, y) => mask[y * w + x] && !(utom && x >= utom[0] && x < utom[2] && y >= utom[1] && y < utom[3]);
  const antal = y => { let n = 0; for (let x = 0; x < w; x++) n += pa(x, y) ? 1 : 0; return n; };
  let krona = -1; for (let y = 0; y < h; y++) if (antal(y) >= 3) { krona = y; break; }
  if (krona < 0) return null;
  let sx = 0, sn = 0;
  for (let y = krona; y < Math.min(h, krona + 16); y++) for (let x = 0; x < w; x++) if (pa(x, y)) { sx += x; sn++; }
  const c = Math.round(sx / sn);
  // Sträckan närmast mitten på rad y: [x0, x1] eller null.
  const stracka = y => {
    let n = -1;
    for (let d = 0; d < w && n < 0; d++) { if (c - d >= 0 && pa(c - d, y)) n = c - d; else if (c + d < w && pa(c + d, y)) n = c + d; }
    if (n < 0) return null;
    let x0 = n, x1 = n; while (x0 > 0 && pa(x0 - 1, y)) x0--; while (x1 < w - 1 && pa(x1 + 1, y)) x1++;
    return x1 - x0 + 1 >= 3 ? [x0, x1] : null;
  };
  // Huvudets bredd växer till öronen och smalnar av mot halsen (under 75 % av huvudets bredd); efter halsen är axlarna
  // den första rad som är 1,6 gånger huvudets bredd (huvudets bredd ändras inte längre).
  let bred = 0, hals = false, axlar = null;
  for (let y = krona; y < h; y++) {
    const s = stracka(y); if (!s) continue;
    const width = s[1] - s[0] + 1;
    if (!hals) { if (width > bred) bred = width; else if (y > krona + 10 && width < 0.75 * bred) hals = true; }
    else if (width > 1.6 * bred) { axlar = y; break; }
  }
  if (axlar === null) return null;
  let fotter = axlar; for (let y = h - 1; y > axlar; y--) if (stracka(y)) { fotter = y; break; }
  const d = axlar - krona;
  return { krona, fotter, huvudBredd: bred, axlar, mitt: c, hojd: fotter - krona + 1,
    bal: [Math.max(0, c - bred), axlar, Math.min(w, c + bred), Math.min(h, axlar + d)] };
}

/** Medelfärgen av siluettens pixlar i en ruta (RGBA-bild och mask). */
function siluettFarg(img, mask, [x0, y0, x1, y1]) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const k = y * img.w + x; if (!mask[k]) continue; const i = k * 4; r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++; }
  return n ? [r / n, g / n, b / n] : null;
}

/** VILA-bildens profil i dealerplanets mått (1080×1920), utan kortskon. */
export async function vilaProfil(ctx, vilaPlan, { sko = [800, 705, 920, 830] } = {}) {
  const img = await decode(ctx, vilaPlan, { width: 1080, height: 1920 }), m = siluett(img);
  const p = figurProfil(m, img.w, img.h, { utom: sko });
  if (!p) throw new Error(`${vilaPlan}: ingen figur med huvud och axlar i VILA-bilden`);
  return { ...p, farg: siluettFarg(img, m, p.bal) };
}

/**
 * Mått på en helfigurskandidat (bild i valfri storlek) mot VILA:s profil: hel figur, grönt runt om, skalan (bildens
 * pixlar → dealerplanets) och tröjans färg. Ren funktion på en avkodad bild; godkand enligt HELFIGUR.krav.
 */
export function helfigurMatt(img, vila) {
  const { w, h } = img, m = siluett(img), p = figurProfil(m, w, h);
  if (!p) return { godkand: false, fel: ['ingen figur med huvud och axlar'] };
  const ram = Math.max(2, Math.round(0.02 * Math.min(w, h)));
  let kant = 0, kantN = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < ram || y < ram || x >= w - ram || y >= h - ram) { kantN++; kant += m[y * w + x]; }
  const kvotBredd = vila.huvudBredd / p.huvudBredd, kvotAxlar = (vila.axlar - vila.krona) / (p.axlar - p.krona);
  const farg = siluettFarg(img, m, p.bal), K = HELFIGUR.krav, marg = HELFIGUR.marginal * h;
  const rad = { bild: `${w}×${h}`, krona: p.krona, fotter: p.fotter, huvudBredd: p.huvudBredd, axlar: p.axlar, mitt: p.mitt,
    kantPct: r3(kant / kantN * 100), skala: r3((kvotBredd + kvotAxlar) / 2), kvoter: [r3(kvotBredd), r3(kvotAxlar)],
    deltaE: farg && vila.farg ? r3(deltaE(farg, vila.farg)) : null };
  const fel = [];
  if (p.krona < marg || p.fotter > h - 1 - marg) fel.push(`figuren når bildens kant (hjässa ${p.krona}, fötter ${p.fotter} av ${h})`);
  if (rad.kantPct > K.kantPct) fel.push(`${rad.kantPct} % dealerpixlar i bildens ram (högst ${K.kantPct})`);
  if (Math.abs(kvotBredd / kvotAxlar - 1) > K.skalaAvvik) fel.push(`skalan går inte ihop: huvudbredd ${rad.kvoter[0]}, hjässa → axlar ${rad.kvoter[1]}`);
  if (rad.deltaE === null || rad.deltaE > K.deltaE) fel.push(`tröjans färg ΔE ${rad.deltaE} mot VILA (högst ${K.deltaE})`);
  return { ...rad, godkand: fel.length === 0, fel };
}

/** Bland godkända kandidater: lägst ΔE (tröjans färg mot VILA), sedan minst skillnad mellan skalkvoterna. */
export function valjHelfigur(rader) {
  const avvik = r => Math.abs(r.kvoter[0] / r.kvoter[1] - 1);
  return rader.filter(r => r.status === 'done' && r.godkand).sort((a, b) => a.deltaE - b.deltaE || avvik(a) - avvik(b))[0] ?? null;
}

/**
 * Lägger kandidaten (RGBA, nycklad med nyckelAlfa och grönt tvättat ur kanten) på tom (RGBA 1920×1080): skala s
 * (kandidatens pixlar → 16:9), överkant top och vänsterkant left i 16:9. Ren funktion; svarar med RGBA-bytes.
 */
export function laggPa(tom, kandidat, { left, top }) {
  const out = Buffer.from(tom.data);
  for (let y = 0; y < kandidat.h; y++) {
    const ty = top + y; if (ty < 0 || ty >= tom.h) continue;
    for (let x = 0; x < kandidat.w; x++) {
      const tx = left + x; if (tx < 0 || tx >= tom.w) continue;
      const i = (y * kandidat.w + x) * 4, [r, g0, b] = [kandidat.data[i], kandidat.data[i + 1], kandidat.data[i + 2]];
      const a = nyckelAlfa([r, g0, b]); if (a <= 0) continue;
      const g = a < 1 ? Math.min(g0, Math.max(r, b)) : g0, o = (ty * tom.w + tx) * 4;
      out[o] = Math.round(r * a + out[o] * (1 - a)); out[o + 1] = Math.round(g * a + out[o + 1] * (1 - a)); out[o + 2] = Math.round(b * a + out[o + 2] * (1 - a)); out[o + 3] = 255;
    }
  }
  return out;
}

/**
 * helfigur-16x9.png (gratis): kandidaten skalad till VILA:s storlek och lagd på tom.png, med hjässan på VILA:s hjässrad och
 * mitten på HELFIGUR.x. Svarar {fil, ruta: [x0, y0, x1, y1] i 16:9, fotter, ryms}. ryms = fötterna inom bilden med marginal.
 */
export async function helfigurBild(ctx, kandidatPng, tomPng, vila, matt, ut, { x = HELFIGUR.x } = {}) {
  const s16 = matt.skala * HELFIGUR.plan16, [kw, kh] = matt.bild.split('×').map(Number);
  const w = Math.max(1, Math.round(kw * s16)), h = Math.max(1, Math.round(kh * s16));
  const kandidat = await decode(ctx, kandidatPng, { width: w, height: h }), tom = await decode(ctx, tomPng, { width: 1920, height: 1080 });
  const top = Math.round(vila.krona * HELFIGUR.plan16 - matt.krona * s16), left = Math.round(x - matt.mitt * s16);
  const data = laggPa(tom, kandidat, { left, top });
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '1920x1080', '-i', '-', '-frames:v', '1', ut], { input: data });
  const fotter = Math.round(top + matt.fotter * s16);
  return { fil: ut, ruta: [left, top, left + w, top + h], krona: Math.round(top + matt.krona * s16), fotter, ryms: fotter <= 1080 * (1 - HELFIGUR.marginal) };
}
