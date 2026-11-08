// Till bord och från bord (facken transition.scene/enter och /exit, "Dealer kommer in / går ut"): dealerklipp på grön
// skärm i filmbankens inramning, som gesterna. Jakob 2026-11-06: klippen ska inte ha bakgrund eller bord inbakade, utan
// läggas över scenen i dealerlagret, så att samma klipp fungerar i alla scener. Jakob 2026-11-07: båda ska alltid vara
// med, och de skiljer sig från resten av klippen genom att visa hela hennes figur, ben och fötter (bordet i scenen döljer
// underkroppen där det står; bredvid bordet syns den på dator).
//
//   format         16:9, 1920×1080. Kompositorns aktörsplan är 16:9 och dealerFrameRect ritar källan centrerad efter sin
//                  egen bredd (packages/presentation/contracts/dealer-framing.mjs): ett stående klipp fyller bara mitten
//                  av planet och dealern skulle försvinna tvärt vid dess kant, ett 16:9-klipp fyller hela planet. Därför
//                  får VILA och tom.png grön kant åt båda sidor: dealerplanet (1080×1920) skalas till bildens höjd
//                  (608×1080) och centreras (x 656–1264), så att dealern har exakt samma storlek och läge som i de
//                  stående klippen när klippet ritas i planet.
//   vila-16x9.png  VILA-bilden med grön kant (radens bakgrundsgrönt)
//   tom.png        samma med dealern bortnycklad (grönt där siluetten var); kortskon står kvar (SKO)
//   helfigur       helfigur-ankaret (helfigur.mjs): en stående helkroppsbild av dealern (gpt_image_2_5_flare med VILA och
//                  fotot som referenser, k = TILLBORD.helfigurKandidater bilder à 8 credits), nycklad och lagd på tom.png
//                  i VILA:s storlek med hjässan på VILA:s rad, mitt på VILA:s plats: helfigur-16x9.png. Samma bild med
//                  dealerplanet under relingen tomt (doldBild) är helfigur-dold-16x9.png
//   två delar      varje riktning är två delar låsta i det gemensamma ankaret: en syntetisk tonad övergång mellan VILA och
//                  den dolda ankarbilden (syntetiskRutor rutor, gratis) och ett wan3-klipp (auto_1080p, 5 s, 100 credits)
//                  mellan ankaret och den tomma bilden: från bord = VILA tonas till dold + helfigur → går ut genom
//                  vänsterkanten (sista = tom); till bord = tom → går in och ställer sig (sista = helfigur) + dold tonas
//                  till VILA. Ledarens beslut 2026-11-08 (val A): wan3-delen mellan VILA och den dolda bilden zoomade ~2,2×
//                  och klippte till en helfigur med synliga ben i båda Mauds omgörningar (3 och 4): båda ändarna är
//                  halvfigurer skurna i midjan i en stor grön bild, och prompten bad om hela figuren ned till skorna fast
//                  den dolda bilden saknar ben. I spelet täcker bordet allt under relingen i planet, så det enda som syns
//                  i övergången är att armarna lyfts eller sänks. Prov på Maud
//                  2026-11-07 (scoutgaming-recovery/2026-11-07/helfigur-inut/README.md): ett enda 10 s-klipp VILA ↔ tom
//                  ritade ett eget bord och zoomade, och en del mellan VILA och en helfigur med synliga ben zoomade eller
//                  klippte (benen ska dyka upp ur VILA:s gröna underdel), både bredvid planet och på hennes plats. Med den
//                  dolda bilden i delen mot VILA och hela figuren där hon går blev alla fyra delarna lugna och godkända
//   kontroll       den syntetiska delen visar VILA och ankaret samtidigt, så den används bara när de ligger på samma plats
//                  ovanför relingen (syntetiskMatt: siluett-IoU ≥ krav.iouSyntetisk i huvud, hals, axlar och bålens mitt;
//                  armarna skiljer sig med avsikt och räknas inte). Klarar ankaret inte det läggs inget klipp i facket,
//                  som när en wan3-del inte klarar sina krav
//   urval          per wan3-del k kandidater (k = planens entre; den syntetiska delen har varken kandidat eller urval):
//                  godkänd = siluett-IoU ≥ 0,94 mot VILA i VILA-änden, ≥ 0,90 mot ankaret i ankaränden, ≤ 0,16 % dealerpixlar
//                  i den tomma änden över hela bilden, och i varje ruta grön enhet: högst 0,5 % förgrund utanför dealerns
//                  största sammanhängande figur (inga påhittade bord, stolar eller lösa föremål) och förgrunden högst 1,35
//                  gånger den största av VILA och ankaret (ingen zoom). Delen med den tomma änden ska dessutom gå ut genom
//                  bildens vänsterkant. Ben och fötter under relingen är tillåtna; den gamla golvregeln gäller inte här
//   sammansättning sammanfoga: del 1 och del 2 (var och en med sitt rutantal, delRutor) möts i den delade rutan (del 2:s
//                  första ruta, som är ankaret, tas bort). wan3-delen tonas 8 rutor mot ankaret vid skarven, i dealerplanet
//                  (x 656–1264) är allt under relingen (rad 415 i 16:9) tom.png (bordet står alltid där, och kompositorn
//                  lägger bara händerna i planet framför bordet, compositor.js contourInSpan), och klippets tomma ände tonas
//                  mot tom.png (ankareRutor rutor). Den syntetiska delen lämnas som den är: den är redan en linjär toning
//                  som börjar exakt i VILA och slutar exakt i den dolda ankarbilden (där planet under relingen redan är
//                  tom.png), och fler toningar ovanpå skulle göra den olinjär
//   utdata         scen/<namn>_scen_enter_01.mp4 och _exit_01.mp4 (1920×1080, 24 fps, TILLBORD.rutor rutor: delRutor +
//                  syntetiskRutor − 1, -bf 0, utan ljud) + V3.
//                  Det färdiga klippet prövas av tillBordMatt och klippkontrollen (klippkontroll.mjs kontrolleraScenklipp)
//
// Klippen planeras för alla nya dealrar (planera.mjs), men ett underkänt eller misslyckat par stoppar aldrig dealern
// (steget dealer blir klart ändå), och importen lägger in och binder dem i ett eget steg efter resten, som aldrig stoppar
// dealern (capability v54, snabb-import-plan.mjs plan.scene). Saknas ett klipp visar /snabb och Admin det och erbjuder
// omgörning (omgor tillbord).
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { decode, image, iou, probe, siluett } from './matning.mjs';
import { felText, planeraJobb } from './jobb.mjs';
import { PRIS, wan3 } from './kostnad.mjs';
import { HELFIGUR, HELFIGUR_PROMPT, HELFIGUR_REGEL, figurProfil, helfigurBild, helfigurMatt, valjHelfigur, vilaProfil } from './helfigur.mjs';
import { skrivV3 } from './v3.mjs';
import { noteraAnkrad } from './ankare.mjs';
import { copyInto, ensureDir, layout, r3, readJsonSync, run, sha256File, writeJson } from './util.mjs';

const RIKTNINGAR = Object.freeze([
  Object.freeze({ id: 'tillbord', situation: 'enter', rubrik: 'Till bord', forsta: 'tom', sista: 'vila', start: 'TOM', slut: 'VILA',
    delar: Object.freeze([Object.freeze({ forsta: 'tom', sista: 'helfigur' }), Object.freeze({ forsta: 'dold', sista: 'vila', syntetisk: true })]) }),
  Object.freeze({ id: 'franbord', situation: 'exit', rubrik: 'Från bord', forsta: 'vila', sista: 'tom', start: 'VILA', slut: 'TOM',
    delar: Object.freeze([Object.freeze({ forsta: 'vila', sista: 'dold', syntetisk: true }), Object.freeze({ forsta: 'helfigur', sista: 'tom' })]) }),
]);
// En wan3-del är 5 s = 120 rutor; den syntetiska övergången VILA ↔ dold är 12 rutor (0,5 s).
const DEL_RUTOR = 120, SYNTETISK_RUTOR = 12;
// Riktningens rutor: delarnas rutantal minus de delade ankarrutorna (en per skarv). Alla riktningar har samma längd.
const RIKTNING_RUTOR = [...new Set(RIKTNINGAR.map(r => r.delar.reduce((s, d) => s + (d.syntetisk ? SYNTETISK_RUTOR : DEL_RUTOR), 0) - (r.delar.length - 1)))];
if (RIKTNING_RUTOR.length !== 1) throw new Error(`tillbord.mjs: riktningarna har olika längd (${RIKTNING_RUTOR.join(', ')} rutor)`);

export const TILLBORD = Object.freeze({
  riktningar: RIKTNINGAR,
  // Kortskon i dealerplanets pixlar (1080×1920), som entre-utgang/prep.py --keep: den står kvar i den tomma bilden.
  sko: Object.freeze([800, 705, 920, 830]),
  // Klippets bild (16:9) och dealerplanet i den: 1080×1920 skalat till höjden 1080 är 607,5 px brett; 608 px vid x 656
  // håller mitten exakt (960) och avviker 0,25 px per sida.
  bild: Object.freeze({ w: 1920, h: 1080 }),
  plan: Object.freeze({ x: 656, w: 608 }),
  // Filmbankens reling (rad 737 av dealerplanets 1920) i 16:9-bildens rader.
  reling: Math.round(737 * 1080 / 1920),
  // Dealern går in och ut genom bildens vänstra kant (bort från skon till höger).
  kant: 'left',
  vidga: 8, ankareRutor: 8,
  // Planmaskens mjuka kant utanför dealerplanet (16:9-pixlar): benen tonas in när hon går ut ur planet i stället för att
  // dyka upp vid en lodrät linje under bordet.
  maskKant: 48,
  // Delarnas rutantal (DEL_RUTOR, SYNTETISK_RUTOR) och riktningens: delarna delar ankarrutan, 120 + 12 − 1.
  delRutor: DEL_RUTOR, syntetiskRutor: SYNTETISK_RUTOR, rutor: RIKTNING_RUTOR[0],
  // Helfigur-ankarets kandidater (gpt_image_2_5_flare à 8 credits) i steget dealer.
  helfigurKandidater: 2,
  // tomPct räknas över hela 16:9-bilden: 0,16 % av 1920×1080 är samma yta som 0,5 % av dealerplanet (608×1080).
  // iouSyntetisk (syntetiskMatt): samma nivå som ankaränden i en wan3-del (iouHelfigur), men mellan VILA och ankaret självt i
  // det som syns i båda bilderna. Ankaret läggs med hjässan på VILA:s rad och mitt på VILA:s mitt (helfigurBild), så kvar
  // att fånga är ett ankare vars kropp ligger fel under huvudet eller vars skala är fel. Skalan får skilja upp till 15 %
  // mellan huvudets och axlarnas kvot (HELFIGUR.krav.skalaAvvik), alltså cirka 7,5 % från VILA, vilket i zonen ger ungefär
  // 0,91 och klarar sig. En förskjutning med en åttondel av huvudets bredd sidledes eller av dess höjd i höjdled (cirka
  // 15 px i 1080p), eller en bål som lutar, hamnar under 0,90 och syns som en dubbel dealer under den halva sekund som
  // toningen visar båda (uppmätt på provets figurer, snabb-tillbord.test.mjs).
  krav: Object.freeze({ iouVila: 0.94, iouHelfigur: 0.9, iouSyntetisk: 0.9, tomPct: 0.16, framandePct: 1, storlek: 1.35, hopp: 0.15 }),
  // Zonen för syntetiskMatt i VILA:s profil: axelbandet går axelband × (hjässa → axlar) under axlarna (överarmarna hänger
  // där i båda poserna; armbågarna sitter längre ner), och bålens mitt är ± bal huvudbredder från VILA:s mitt (bål i båda
  // poserna, också där händerna vilar framför den; midjan är minst två huvudbredder).
  syntetiskZon: Object.freeze({ axelband: 0.5, bal: 0.8 }),
});
const tal = v => String(v).replace('.', ','), iouTal = v => v.toFixed(2).replace('.', ',');
/** Det som kontrolleras i till och från bord (planens autoVal och val.json), ur TILLBORD.krav. */
export const TILLBORD_REGEL = ((K = TILLBORD.krav) => `Per riktning en wan3-del mellan helfigur-ankaret och den tomma bilden och en syntetisk toning (${SYNTETISK_RUTOR} rutor, 0,5 s, gratis) mellan VILA och ankaret med benen dolda, låsta i ankaret. `
  + `Toningen används bara när VILA och ankaret ligger på samma plats ovanför relingen: siluett-IoU ≥ ${iouTal(K.iouSyntetisk)} i huvud, hals, axlar och bålens mitt (armarna skiljer sig med avsikt och räknas inte). `
  + `wan3-delen: IoU ≥ ${iouTal(K.iouHelfigur)} mot ankaret i ankaränden, ≤ ${tal(K.tomPct)} % dealerpixlar i den tomma änden över hela 16:9-bilden, grön enhet i varje ruta (högst ${tal(K.framandePct)} % förgrund utanför dealerns figur, `
  + `förgrunden högst ${tal(K.storlek)} gånger VILA:s eller ankarets), figurens nedre kant hoppar högst ${Math.round(K.hopp * 100)} % av bildens höjd mellan två rutor, och dealern går ut genom bildens vänsterkant; högst IoU vinner. `
  + `Det färdiga klippet: IoU ≥ ${iouTal(K.iouVila)} mot VILA i VILA-änden, ≤ ${tal(K.tomPct)} % dealerpixlar i den tomma änden, grön enhet och klippkontrollen. Ben och fötter får synas. `
  + 'Klarar ingen wan3-kandidat, toningens kontroll eller det färdiga klippet kraven läggs inget klipp i facket (dealern blir klar ändå), och klippet görs om med omgor tillbord.')();
export const tillBordFil = (n, situation) => `${n}_scen_${situation}_01.mp4`;
export { HELFIGUR_REGEL };

const LAS = 'Static locked-off camera, no camera movement and no zoom: the framing and the size of the person stay exactly as in the first and last frame. Plain flat bright green chroma-key background.';
const INGET = 'Do not add any furniture, table, cards, chips or other objects: only the plain green background and the small black card shoe, which stays where it is. Smooth natural motion, photorealistic, no speech, no text.';
/** Prompten för en wan3-del av en riktning (till bord del 0, från bord del 1; de syntetiska delarna har ingen prompt).
 * Ordet "table" väcker ett påhittat bord i wan3 (Maud 2026-11-07) och används inte. */
export function tillBordPrompt(situation, del, dealerEn) {
  const who = `The dealer${dealerEn ? ` (${dealerEn})` : ''}`, hel = 'whole figure visible from the top of the head to the shoes';
  const text = situation === 'enter'
    ? [`The frame starts empty. ${who} walks into the wide frame from the far left edge with natural steps, ${hel}, and stops in the middle, standing upright facing the camera with the arms relaxed at the sides, exactly in the pose and place of the last frame.`,
      `${who} stands upright facing the camera with the ${hel}, then raises the forearms forward and rests the hands at waist height exactly as in the last frame, and holds completely still for the final second. The dealer does not walk.`]
    : [`${who} stands with the forearms resting forward at waist height, exactly as in the first frame, then lifts the hands, straightens up and lowers the arms to the sides, standing upright on the same spot facing the camera with the ${hel}, exactly as in the last frame. The dealer does not walk away.`,
      `${who} stands upright facing the camera with the ${hel}, then turns to the left and walks with natural steps out of the wide frame through the far left edge; the whole figure stays visible while walking. The frame ends empty.`];
  return `${LAS} ${text[del]} ${INGET}`;
}

const delId = (prefix, r, c, del) => `${prefix}-${r.id}-${c}-${del + 1}`;
/**
 * Jobben som planen (planera.mjs) och steget planerar: helfigur-ankarets kandidater (hbokst, gpt_image_2_5_flare) och
 * per riktning, kandidat och wan3-del ett klipp på 5 s (den syntetiska delen är gratis och har inget jobb). prefix omgor<nr> i steget omgor. Svarar rader med id, typ
 * ('helfigur' | 'klipp'), modell, endpoint, credits ({ovre, forvantat}) och, för klippen, riktning, del och kandidat.
 */
export function tillBordJobb(bokst, prefix = 'dealer', hbokst = bokst.slice(0, TILLBORD.helfigurKandidater)) {
  const bild = { ovre: PRIS.gpt_image_2_5_flare.credits, forvantat: PRIS.gpt_image_2_5_flare.forvantat };
  return [
    ...hbokst.map(c => ({ id: `${prefix}-helfigur-${c}`, typ: 'helfigur', kandidat: c, modell: 'gpt_image_2_5_flare', endpoint: '/v1/text_to_image', credits: bild })),
    ...TILLBORD.riktningar.flatMap(r => r.delar.flatMap((d, del) => (d.syntetisk ? [] : bokst).map(c => ({ id: delId(prefix, r, c, del), typ: 'klipp', riktning: r, del, kandidat: c,
      modell: 'wan3 (auto_1080p)', endpoint: '/v1/image_to_video', credits: wan3(5) })))),
  ];
}
/** Vad jobben (tillBordJobb) kostar sammanlagt: {ovre, forvantat}. */
export const tillBordKostnad = jobb => ({ ovre: jobb.reduce((s, j) => s + j.credits.ovre, 0), forvantat: jobb.reduce((s, j) => s + j.credits.forvantat, 0) });
/**
 * Kandidaterna ur planens dealerjobb (planera.mjs), som steget dealer och kostnadstaket (kinds/snabb-cap.mjs) läser dem:
 * bokst ur dealer-tillbord-<c>-1 (helfigur, 2026-11-07) eller dealer-tillbord-<c> (från före), hbokst ur dealer-helfigur-<c>
 * (en äldre plan har inga och får förvalet). Svarar {bokst, hbokst}; bokst är tom när planen inte har till och från bord.
 * Vad som sedan planeras och skickas är alltid tillBordJobb(bokst, 'dealer', hbokst), aldrig planens äldre jobb-id.
 */
export function tillBordKandidater(planJobb) {
  const ids = (planJobb ?? []).map(j => String(j?.id ?? ''));
  const bokst = [...new Set(ids.map(id => /^dealer-tillbord-([a-z])(?:-1)?$/.exec(id)?.[1]).filter(Boolean))];
  const hbokst = ids.map(id => /^dealer-helfigur-([a-z])$/.exec(id)?.[1]).filter(Boolean);
  return { bokst, hbokst: hbokst.length ? hbokst : bokst.slice(0, TILLBORD.helfigurKandidater) };
}

/** Utvidgar en bitmask med en kvadrat med radien r (två genomgångar med löpande summor). */
export function vidga(m, w, h, r) {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x < w; x++) {
      if (x + r < w) s += m[y * w + x + r];
      if (x - r - 1 >= 0) s -= m[y * w + x - r - 1];
      if (x >= 0) tmp[y * w + x] = s > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y < h; y++) {
      if (y + r < h) s += tmp[(y + r) * w + x];
      if (y - r - 1 >= 0) s -= tmp[(y - r - 1) * w + x];
      if (y >= 0) out[y * w + x] = s > 0 ? 1 : 0;
    }
  }
  return out;
}

/**
 * Den tomma bilden ur VILA (RGBA 1080×1920): dealerns siluett (standardnyckeln, vidgad) fylls med radens bakgrundsgrönt,
 * kortskon står kvar. Ren funktion; svarar med {data, borttagetPct}.
 */
export function tomRgba(img, { sko = TILLBORD.sko, r = TILLBORD.vidga } = {}) {
  const { w, h, data } = img;
  const m = siluett(img);
  const [kx0, ky0, kx1, ky1] = sko;
  for (let y = Math.max(0, ky0); y < Math.min(h, ky1); y++) for (let x = Math.max(0, kx0); x < Math.min(w, kx1); x++) m[y * w + x] = 0;
  const d = vidga(m, w, h, r);
  const out = Buffer.from(data);
  let fyll = [0, 255, 0], borta = 0;
  for (let y = 0; y < h; y++) {
    let rs = 0, gs = 0, bs = 0, n = 0;
    for (let x = 0; x < w; x++) { const k = y * w + x; if (d[k]) continue; const i = k * 4; rs += data[i]; gs += data[i + 1]; bs += data[i + 2]; n++; }
    if (n) fyll = [Math.round(rs / n), Math.round(gs / n), Math.round(bs / n)];
    for (let x = 0; x < w; x++) { const k = y * w + x; if (!d[k]) continue; const i = k * 4; out[i] = fyll[0]; out[i + 1] = fyll[1]; out[i + 2] = fyll[2]; out[i + 3] = 255; borta++; }
  }
  return { data: out, borttagetPct: r3(borta / (w * h) * 100) };
}

const skrivPng = (ctx, data, w, h, ut) => run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-i', '-', '-frames:v', '1', ut], { input: data });

/** Skriver den tomma bilden i dealerplanets mått (1080×1920) ur VILA-bilden (gratis). */
export async function tomBild(ctx, vilaPng, ut) {
  const W = 1080, H = 1920;
  const { data, borttagetPct } = tomRgba(await decode(ctx, vilaPng, { width: W, height: H }));
  await skrivPng(ctx, data, W, H, ut);
  return { fil: ut, borttagetPct, sko: TILLBORD.sko };
}

/**
 * Dealerplanet (RGBA, redan skalat till TILLBORD.plan.w × bild.h) mitt i en 16:9-bild, med radens bakgrundsgrönt (medel
 * av radens bortnycklade pixlar) åt båda sidor. Ren funktion; svarar med RGBA-bytes i bild.w × bild.h.
 */
export function breddaRgba(img, { bild = TILLBORD.bild, plan = TILLBORD.plan } = {}) {
  const { w, h, data } = img;
  if (w !== plan.w || h !== bild.h) throw new Error(`breddaRgba: väntade ${plan.w}×${bild.h}, fick ${w}×${h}`);
  const m = siluett(img), out = Buffer.alloc(bild.w * bild.h * 4);
  let fyll = [0, 255, 0];
  for (let y = 0; y < h; y++) {
    let rs = 0, gs = 0, bs = 0, n = 0;
    for (let x = 0; x < w; x++) { const k = y * w + x; if (m[k]) continue; const i = k * 4; rs += data[i]; gs += data[i + 1]; bs += data[i + 2]; n++; }
    if (n) fyll = [Math.round(rs / n), Math.round(gs / n), Math.round(bs / n)];
    for (let x = 0; x < bild.w; x++) {
      const o = (y * bild.w + x) * 4, px = x - plan.x;
      if (px >= 0 && px < w) data.copy(out, o, (y * w + px) * 4, (y * w + px) * 4 + 4);
      else { out[o] = fyll[0]; out[o + 1] = fyll[1]; out[o + 2] = fyll[2]; out[o + 3] = 255; }
    }
  }
  return out;
}

/** Skriver en bild i dealerplanets mått som 16:9 med grön kant (gratis); dealern får samma storlek och läge i planet. */
export async function bredBild(ctx, planPng, ut) {
  const { bild, plan } = TILLBORD;
  await skrivPng(ctx, breddaRgba(await decode(ctx, planPng, { width: plan.w, height: bild.h })), bild.w, bild.h, ut);
  return ut;
}

/**
 * Förgrund utanför dealerns största sammanhängande figur (4-grannar), i en bitmask w×h: antalet pixlar. Ren funktion.
 * Ett påhittat bord som hänger ihop med dealern räknas inte här, men fångas av storleken (tillBordMatt).
 */
export function utanforFigur(m, w, h) {
  const lab = new Int32Array(w * h), stack = [];
  let basta = 0, total = 0, nr = 0;
  for (let k = 0; k < m.length; k++) {
    if (!m[k] || lab[k]) continue;
    nr++; let n = 0; lab[k] = nr; stack.push(k);
    while (stack.length) {
      const p = stack.pop(); n++;
      const x = p % w;
      for (const q of [p - w, p + w, x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1]) if (q >= 0 && q < m.length && m[q] && !lab[q]) { lab[q] = nr; stack.push(q); }
    }
    total += n; if (n > basta) basta = n;
  }
  return total - basta;
}

/**
 * Mätning av ett klipp (en del eller det färdiga, 16:9 på grönt, i 480×270): siluett-IoU i ändarna mot sina bilder
 * (vila, helfigur) eller dealerpixlar i en tom ände utöver tom.png:s egna (kortet i skon), och i varje ruta förgrunden
 * utöver tom.png:s: utanför dealerns största figur (framandePct, av hela bilden) och dess storlek mot den största av
 * VILA:s och ankarets (storlekMax). kantRutor: rutor där dealern rör bildens vänsterkant (x < 2); benRutor: rutor med
* dealerpixlar under relingen utanför dealerplanet (ben och fötter, bara för journalen); hoppMax: figurens nedre kants
 * största språng mellan två rutor (andel av höjden; ett klipp i klippet, som när wan3 zoomar eller byter bild; hoppKrav
 * false i det färdiga klippet). andar = {forsta, sista}
 * ('vila' | 'helfigur' | 'dold' | 'tom'); bilder = {vila, tom, helfigur, dold} (png). godkand enligt TILLBORD.krav.
 */
export async function tillBordMatt(ctx, mp4, { andar, bilder, hoppKrav = true }) {
  const { bild, plan, reling } = TILLBORD, W = 480, H = 270, sx = W / bild.w;
  const mask = async png => (png && existsSync(png) ? siluett(await decode(ctx, png, { width: W, height: H })) : null);
  const tom = await mask(bilder.tom), ref = { vila: await mask(bilder.vila), helfigur: await mask(bilder.helfigur), dold: await mask(bilder.dold) };
  const { stdout: raw } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', mp4, '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { binary: true, maxBuffer: 1 << 30 });
  const n = Math.floor(raw.length / (W * H * 4));
  if (n < 2) throw new Error(`${mp4}: för få rutor (${n})`);
  const egen = m => { const e = new Uint8Array(m.length); for (let k = 0; k < m.length; k++) e[k] = m[k] & (tom[k] ^ 1); return e; };
  const yta = m => m.reduce((a, b) => a + b, 0);
  const masks = Array.from({ length: n }, (_, i) => siluett(image(raw.subarray(i * W * H * 4, (i + 1) * W * H * 4), W, H)));
  const storst = Math.max(...Object.values(ref).filter(Boolean).map(m => yta(egen(m))), 1);
  const relingY = Math.round(reling * H / bild.h), px0 = Math.round(plan.x * sx), px1 = Math.round((plan.x + plan.w) * sx);
  const ben = m => { for (let y = relingY; y < H; y++) for (let x = 0; x < W; x++) if ((x < px0 || x >= px1) && m[y * W + x] && !tom[y * W + x]) return true; return false; };
  const vidKant = m => { let s = 0; for (let y = 0; y < H; y++) for (const x of [0, 1]) s += m[y * W + x]; return s >= 3; };
  const ande = (namn, m) => (namn === 'tom' ? { tomPct: r3(yta(egen(m)) / m.length * 100) } : { [`iou${namn === 'vila' ? 'Vila' : 'Helfigur'}`]: r3(iou(m, ref[namn])) });
  // Figurens nedersta rad per ruta: ett klipp som klipper (står → VILA på en ruta) hoppar. En figur under en fjärdedel av
  // den största (på väg ut genom kanten, där en arm kan vara det sista som syns) räknas inte.
  const botten = e => { if (yta(e) < Math.max(50, storst / 4)) return null; for (let y = H - 1; y >= 0; y--) for (let x = 0; x < W; x++) if (e[y * W + x]) return y; return null; };
  let framande = 0, storlek = 0, hopp = 0, forra = null;
  for (const m of masks) {
    const e = egen(m), b = botten(e); framande = Math.max(framande, utanforFigur(e, W, H)); storlek = Math.max(storlek, yta(e) / storst);
    if (b !== null && forra !== null) hopp = Math.max(hopp, Math.abs(b - forra) / H);
    forra = b;
  }
  const forsta = ande(andar.forsta, masks[0]), sista = ande(andar.sista, masks[n - 1]);
  const rad = { rutor: n, forsta, sista, framandePct: r3(framande / (W * H) * 100), storlekMax: r3(storlek), hoppMax: r3(hopp), kantRutor: masks.filter(vidKant).length, benRutor: masks.filter(ben).length };
  const K = TILLBORD.krav, fel = [];
  for (const [vilken, a] of [['första', forsta], ['sista', sista]]) {
    if (a.iouVila !== undefined && a.iouVila < K.iouVila) fel.push(`${vilken} rutan IoU ${a.iouVila} mot VILA (minst ${K.iouVila})`);
    if (a.iouHelfigur !== undefined && a.iouHelfigur < K.iouHelfigur) fel.push(`${vilken} rutan IoU ${a.iouHelfigur} mot helfigur-ankaret (minst ${K.iouHelfigur})`);
    if (a.tomPct !== undefined && a.tomPct > K.tomPct) fel.push(`${vilken} rutan har ${a.tomPct} % dealerpixlar (högst ${K.tomPct})`);
  }
  if (rad.framandePct > K.framandePct) fel.push(`${rad.framandePct} % förgrund utanför dealerns figur (högst ${K.framandePct}): ett påhittat föremål`);
  if (rad.storlekMax > K.storlek) fel.push(`förgrunden är ${rad.storlekMax} gånger dealerns (högst ${K.storlek}): zoom eller påhittat bord`);
  if (hoppKrav && rad.hoppMax > K.hopp) fel.push(`figurens nedre kant hoppar ${r3(rad.hoppMax * 100)} % av bildens höjd mellan två rutor (högst ${K.hopp * 100}): ett klipp i klippet`);
  if ((andar.forsta === 'tom' || andar.sista === 'tom') && rad.kantRutor === 0) fel.push('dealern går inte ut genom bildens vänsterkant');
  return { ...rad, godkand: fel.length === 0, fel };
}

/** IoU i ändarna för urvalet: VILA- eller ankaränden (den tomma änden har ingen IoU). */
const andIou = r => Math.min(...[r.forsta, r.sista].flatMap(a => [a?.iouVila, a?.iouHelfigur]).filter(v => v !== undefined));
/** Välj per del: högst IoU i ändarna bland de godkända, sedan minst tomPct; annars ingen. */
export function valjTillBord(rader) {
  const tomPct = r => r.forsta?.tomPct ?? r.sista?.tomPct ?? 0;
  return rader.filter(r => r.status === 'done' && r.godkand).sort((a, b) => andIou(b) - andIou(a) || tomPct(a) - tomPct(b))[0] ?? null;
}

/**
 * Kontrollen av den syntetiska delen (ren funktion på siluetterna w×h av 16:9-bilderna vila, dold och tom): toningen visar
 * VILA och ankaret med dolda ben samtidigt, så de ska ligga på samma plats ovanför relingen, annars syns en dubbel dealer.
 * Zonen är allt ovanför relingen utom armzonen, ur VILA:s profil (figurProfil): under axelbandet (axlarna och
 * syntetiskZon.axelband × hjässa → axlar nedåt) räknas bara bålens mitt (± syntetiskZon.bal huvudbredder från VILA:s mitt).
 * Där utanför skiljer armarna med avsikt (underarmarna framåt mot relingen i VILA, längs sidorna när hon står); i
 * axelbandet hänger överarmarna i båda, och i bålens mitt är det bål i båda (händerna framför den ändrar inte siluetten).
 * Förgrund i tom.png (kortskon) räknas inte. Svarar {iou, zon, godkand, fel} enligt TILLBORD.krav.iouSyntetisk.
 */
export function syntetiskMattMask({ vila, dold, tom = null }, w, h, { bild = TILLBORD.bild, reling = TILLBORD.reling, zon: Z = TILLBORD.syntetiskZon, krav = TILLBORD.krav.iouSyntetisk } = {}) {
  const egen = m => { const e = new Uint8Array(m.length); for (let k = 0; k < m.length; k++) e[k] = m[k] & ((tom?.[k] ?? 0) ^ 1); return e; };
  const a = egen(vila), b = egen(dold), relingY = Math.min(h, Math.round(reling * h / bild.h));
  // Profilen bara ovanför relingen (masken är radvis, så de första relingY raderna är bilden ovanför den).
  const p = figurProfil(a, w, relingY);
  if (!p) return { iou: null, godkand: false, fel: ['VILA har inget huvud och inga axlar ovanför relingen'] };
  const band = Math.min(relingY, p.axlar + Math.round(Z.axelband * (p.axlar - p.krona))), halv = Math.round(Z.bal * p.huvudBredd);
  let snitt = 0, union = 0;
  for (let y = 0; y < relingY; y++) {
    const [x0, x1] = y < band ? [0, w] : [Math.max(0, p.mitt - halv), Math.min(w, p.mitt + halv + 1)];
    for (let x = x0; x < x1; x++) { const k = y * w + x; snitt += a[k] & b[k]; union += a[k] | b[k]; }
  }
  const iou = r3(union ? snitt / union : 0), zon = { relingY, axelband: band, mitt: p.mitt, halvBal: halv, w, h };
  const fel = iou >= krav ? [] : [`VILA och ankaret ligger inte på samma plats ovanför relingen: siluett-IoU ${iou} i huvud, axlar och bålens mitt (minst ${krav})`];
  return { iou, zon, godkand: fel.length === 0, fel };
}
/** syntetiskMattMask på 16:9-bilderna (png) i full upplösning (gratis, tre avkodningar). */
export async function syntetiskMatt(ctx, { vila, dold, tom = null }) {
  const { w, h } = TILLBORD.bild, mask = async png => siluett(await decode(ctx, png, { width: w, height: h }));
  return syntetiskMattMask({ vila: await mask(vila), dold: await mask(dold), tom: tom ? await mask(tom) : null }, w, h);
}

const sek = rutor => (rutor / 24).toFixed(6);
/** En dels rutantal: syntetiskRutor för den tonade övergången, annars delRutor (wan3, 5 s). */
export const delRutor = d => (d.syntetisk ? TILLBORD.syntetiskRutor : TILLBORD.delRutor);

/**
 * Den syntetiska delen (gratis, en ffmpeg-körning): rutor rutor som tonar linjärt från forsta till sista (16:9-bilderna,
 * t.ex. vila-16x9.png → helfigur-dold-16x9.png). Första rutan är forsta och sista rutan sista. Finns ut redan och är
 * indata oförändrade (bildernas sha256, rutantalet och toningens uttryck i <ut>.json, som skrivs när filen är klar)
 * återanvänds den. Toningen räknas på rutans tid (T × 24 = rutans nummer från 0), inte på blend-filtrets N, som börjar på
 * 1 i ffmpeg 9: med N började delen en tolftedel in i toningen och slutade med två lika rutor.
 */
export async function syntetiskDel(ctx, { forsta, sista, ut, rutor = TILLBORD.syntetiskRutor }) {
  const { bild } = TILLBORD, sc = `scale=${bild.w}:${bild.h}:flags=lanczos,setsar=1,format=gbrp`, kvitto = `${ut}.json`;
  const uttryck = `A+(B-A)*min(1\\,T*24/${Math.max(1, rutor - 1)})`;
  const indata = { forsta: sha256File(forsta), sista: sha256File(sista), rutor, bild: `${bild.w}×${bild.h}`, uttryck };
  if (existsSync(ut) && JSON.stringify(readJsonSync(kvitto, null)) === JSON.stringify(indata)) return ut;
  // Kvittot tas bort före kodningen: en avbruten kodning lämnar aldrig en halv fil med ett giltigt kvitto.
  await rm(kvitto, { force: true });
  const loop = png => ['-framerate', '24', '-loop', '1', '-i', png];
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...loop(forsta), ...loop(sista), '-filter_complex',
    `[0:v]${sc}[a];[1:v]${sc}[b];[a][b]blend=all_expr='${uttryck}',format=yuv420p[v]`,
    '-map', '[v]', '-frames:v', String(rutor), '-r', '24', '-c:v', 'libx264', '-crf', '12', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', ut]);
  await writeJson(kvitto, indata);
  return ut;
}
const tona = (slut, rutor, a) => (slut === 'borjan' ? `fade=t=out:st=0:d=${sek(a)}:alpha=1` : `fade=t=in:st=${sek(rutor - 1 - a)}:d=${sek(a)}:alpha=1`);

/**
 * Sätter ihop en riktnings två delar (gratis, en ffmpeg-körning). En wan3-del tonas ankareRutor rutor mot ankaret vid
 * skarven, får dealerplanet under relingen som tom.png i varje ruta (bilder.mask, planMask) och tonas i klippets ände mot
 * sin bild (tom.png). En syntetisk del lämnas som den är: den är redan den linjära toningen mellan VILA och den dolda
 * ankarbilden, börjar och slutar exakt i dem, och den dolda bilden har redan planet under relingen tomt; en toning ovanpå
 * skulle göra övergången olinjär. Del 2:s första ruta (ankaret, samma som del 1:s sista) tas bort. Svarar ut
 * (TILLBORD.rutor rutor: delarnas rutantal, delRutor, minus den delade).
 */
export async function sammanfoga(ctx, { del1, del2, situation, bilder, ut }) {
  const { ankareRutor: a, bild } = TILLBORD;
  const r = TILLBORD.riktningar.find(x => x.situation === situation), sc = `scale=${bild.w}:${bild.h}:flags=lanczos,setsar=1`;
  const [n1, n2] = r.delar.map(delRutor), R = n1 + n2 - 1;
  const inn = [], graf = [];
  let kallor = 0;
  const kalla = args => { inn.push(...args); return kallor++; };
  // Bilden png över etiketten fran (tonad med tona(slut, …) när slut ges); svarar den nya etiketten.
  const over = (fran, png, slut, rutor, namn) => {
    const k = kalla(['-framerate', '24', '-loop', '1', '-i', png]);
    graf.push(`[${k}:v]${sc},format=rgba${slut ? `,${tona(slut, rutor, a)}` : ''}[${namn}x]`, `[${fran}][${namn}x]overlay=shortest=1[${namn}]`);
    return namn;
  };
  const delar = [del1, del2].map((fil, i) => {
    const d = r.delar[i], n = [n1, n2][i], p = `d${i + 1}`;
    graf.push(`[${kalla(['-i', fil])}:v]${sc},trim=end_frame=${n},setpts=PTS-STARTPTS[${p}]`);
    let e = p;
    if (!d.syntetisk) {
      e = over(e, bilder[i === 0 ? d.sista : d.forsta], i === 0 ? 'slut' : 'borjan', n, `${p}a`);
      e = over(e, bilder.mask, null, n, `${p}m`);
      e = over(e, bilder[i === 0 ? r.forsta : r.sista], i === 0 ? 'borjan' : 'slut', n, `${p}e`);
    }
    graf.push(`[${e}]${i === 1 ? 'trim=start_frame=1,setpts=PTS-STARTPTS,' : ''}format=yuv420p[${p}k]`);
    return `${p}k`;
  });
  graf.push(`[${delar[0]}][${delar[1]}]concat=n=2:v=1:a=0,format=yuv420p[v]`);
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...inn, '-filter_complex', graf.join(';'),
    '-map', '[v]', '-frames:v', String(R), '-r', '24', '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', '-movflags', '+faststart', ut]);
  return ut;
}

/**
 * Planmasken (RGBA 1920×1080, ren funktion på tom.png:s RGBA): tom.png i dealerplanet under relingen (alfa 1), med en mjuk
 * kant på maskKant pixlar utanför planet åt båda sidor, och genomskinlig i övrigt. Bordet står alltid där i spelet, och
 * kompositorn lägger händerna framför bordet bara i planet (compositor.js contourInSpan); utan masken skulle låren hamna
 * framför bordet när hon står upp. Svarar RGBA-bytes.
 */
export function planMaskRgba(tom, { plan = TILLBORD.plan, reling = TILLBORD.reling, kant = TILLBORD.maskKant } = {}) {
  const out = Buffer.alloc(tom.w * tom.h * 4);
  for (let y = reling; y < tom.h; y++) for (let x = Math.max(0, plan.x - kant); x < Math.min(tom.w, plan.x + plan.w + kant); x++) {
    const ut = Math.max(plan.x - x, x - (plan.x + plan.w - 1), 0), a = ut ? Math.max(0, 1 - ut / (kant + 1)) : 1, i = (y * tom.w + x) * 4;
    tom.data.copy(out, i, i, i + 3); out[i + 3] = Math.round(a * 255);
  }
  return out;
}
/** Skriver planmasken (planMaskRgba) ur tom.png (gratis). */
export async function planMask(ctx, tomPng, ut) {
  const { bild } = TILLBORD;
  await skrivPng(ctx, planMaskRgba(await decode(ctx, tomPng, { width: bild.w, height: bild.h })), bild.w, bild.h, ut);
  return ut;
}

/**
 * Ankaret med benen dolda (gratis): helfigur-16x9.png där dealerplanet under relingen är tom.png, som i VILA (bankens
 * bilder slutar vid relingen). Delen mot VILA görs mot den bilden: en övergång där benen ska dyka upp ur VILA:s gröna
 * underdel fick wan3 att zooma eller klippa (Maud 2026-11-07), medan en dold underdel ger en lugn uppresning.
 * Sammansättningen döljer samma yta i varje ruta, så de två ankarbilderna är lika i det färdiga klippet.
 */
export async function doldBild(ctx, helfigur, tom, ut) {
  const { plan, bild, reling } = TILLBORD;
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', helfigur, '-i', tom, '-filter_complex',
    `[1:v]crop=${plan.w}:${bild.h - reling}:${plan.x}:${reling}[m];[0:v][m]overlay=${plan.x}:${reling}`, '-frames:v', '1', ut]);
  return ut;
}

/**
 * Ändbilderna i 16:9 (gratis): vila-16x9.png och tom.png i dir, ur VILA-bilden i dealerplanets mått. Görs om när en
 * saknas eller inte är 1920×1080 (en stående tom.png från före 16:9). Svarar {vila, tom, tomInfo}.
 */
export async function andbilder(ctx, vilaPlan, dir) {
  const vila = join(dir, 'vila-16x9.png'), tom = join(dir, 'tom.png'), { bild } = TILLBORD;
  const bred = async f => existsSync(f) && (({ width, height }) => width === bild.w && height === bild.h)(await probe(ctx, f));
  if (await bred(vila) && await bred(tom)) return { vila, tom, tomInfo: null };
  const tomPlan = join(dir, 'tom-plan.png'), tomInfo = await tomBild(ctx, vilaPlan, tomPlan);
  await bredBild(ctx, vilaPlan, vila);
  await bredBild(ctx, tomPlan, tom);
  return { vila, tom, tomInfo: { ...tomInfo, fil: tom, plan: tomPlan, bild: `${bild.w}×${bild.h}` } };
}

/** Porträttet eller fotot (steget portratt) som helfigur-ankarets @identity, eller null. */
export function identitetsbild(ctx) {
  const dir = layout(ctx).portratt;
  return ['portratt.png', 'portratt.jpg'].map(f => join(dir, f)).find(existsSync) ?? null;
}

/**
 * Planerar kandidaterna (gratis, idempotent): ankarets bilder och delarnas klipp. vila och tom är 16:9-ändbilderna
 * (andbilder), vilaPlan VILA i dealerplanets mått, helfigur och dold ankarets 16:9-bilder (dold: benen under relingen
 * dolda, doldBild): finns de inte än väntar klippen på dem (planeraJobb: väntar-på-indata) och planeras om när ankaret är valt.
 */
export async function planeraTillBord(ctx, { vila, tom, vilaPlan, helfigur, dold, identitet, bokst, hbokst, dealerEn, prefix = 'dealer' }) {
  for (const j of tillBordJobb(bokst, prefix, hbokst)) {
    if (j.typ === 'helfigur') {
      await planeraJobb(ctx, { id: j.id, steg: 'dealer', endpoint: j.endpoint, model: 'gpt_image_2_5_flare', credits: j.credits, text: `helfigur-ankare kandidat ${j.kandidat}`,
        refs: { vila: vilaPlan, ...(identitet ? { identitet } : {}) }, body: { model: 'gpt_image_2_5_flare', promptText: HELFIGUR_PROMPT, ratio: '1088:1920', quality: 'high', background: 'opaque', outputCount: 1,
          referenceImages: [{ uri: { $ref: 'vila' }, tag: 'vila' }, ...(identitet ? [{ uri: { $ref: 'identitet' }, tag: 'identity' }] : [])] } });
      continue;
    }
    const r = j.riktning, d = r.delar[j.del], refs = { vila, tom, helfigur, dold };
    await planeraJobb(ctx, { id: j.id, steg: 'dealer', endpoint: j.endpoint, model: 'wan3', credits: j.credits, text: `${r.rubrik.toLowerCase()} del ${j.del + 1} kandidat ${j.kandidat}`,
      refs: { [d.forsta]: refs[d.forsta], [d.sista]: refs[d.sista] }, body: { model: 'wan3', promptText: tillBordPrompt(r.situation, j.del, dealerEn), ratio: 'auto_1080p', duration: 5, audio: false,
        promptImage: [{ uri: { $ref: d.forsta }, position: 'first' }, { uri: { $ref: d.sista }, position: 'last' }] } });
  }
}

/**
 * Helfigur-ankaret: mäter kandidaterna (kor hämtar dem) och lägger den valda på tom.png (helfigur-16x9.png i dir), och
 * samma med benen dolda (helfigur-dold-16x9.png). Finns bilderna redan återanvänds de. Svarar {fil, dold, rader, vald}
 * eller {fil: null, rader} när ingen klarar kraven.
 */
async function helfigurAnkare(ctx, { dir, vilaPlan, tom, hbokst, kor, prefix }) {
  const fil = join(dir, 'helfigur-16x9.png'), dold = join(dir, 'helfigur-dold-16x9.png');
  if (existsSync(fil) && existsSync(dold)) return { fil, dold, rader: [], vald: null, aterbrukad: true };
  const profil = await vilaProfil(ctx, vilaPlan), rader = [];
  for (const c of hbokst) {
    const j = await kor(ctx, `${prefix}-helfigur-${c}`);
    if (j.status !== 'done') { rader.push({ kandidat: c, status: j.status }); continue; }
    rader.push({ kandidat: c, status: 'done', fil: j.output, ...helfigurMatt(await decode(ctx, j.output), profil) });
  }
  const vald = valjHelfigur(rader);
  if (!vald) return { fil: null, rader, regel: HELFIGUR_REGEL };
  // Mitt på VILA:s plats (planets mitt + VILA:s mitt i planet): hon står upp där hon stod.
  const bild16 = await helfigurBild(ctx, vald.fil, tom, profil, vald, fil, { x: TILLBORD.plan.x + profil.mitt * TILLBORD.plan.w / 1080 });
  if (!bild16.ryms) return { fil: null, rader, vald: vald.kandidat, fel: `fötterna hamnar på rad ${bild16.fotter} av 1080` };
  await doldBild(ctx, fil, tom, dold);
  return { fil, dold, rader, vald: vald.kandidat, bild16, regel: HELFIGUR_REGEL };
}

/**
 * Till bord och från bord för dealern: planerar, skickar (bara från planned), mäter, väljer och färdigställer. Svarar
 * {riktningar: {enter, exit}} med rader, vald och fil per riktning. Kastar aldrig för ett enskilt jobb: ett misslyckat
 * eller underkänt par blir en rad. till24 och kor kommer från dealer.mjs (samma omkodning och sändning som gesterna).
 * Steget omgor ger prefix omgor<nr> (egna jobb-id) och byt(ny, fil): ett godkänt klipp ersätter då ett befintligt (det
 * gamla sparas av omgor); utan byt hoppas en riktning vars klipp redan finns över. kontroll(fil, situation) är
 * klippkontrollen för 16:9-klippet ({godkand, fel}); ett färdigt klipp som den underkänner läggs inte i facket.
 */
export async function tillBord(ctx, { plan, vila: vilaPlan, bokst, hbokst = bokst.slice(0, TILLBORD.helfigurKandidater), till24, kor, prefix = 'dealer', byt = null, kontroll = null }) {
  const L = layout(ctx), n = ctx.namn, dir = await ensureDir(join(L.dealerSteg, 'tillbord', prefix === 'dealer' ? '' : prefix));
  const { bild } = TILLBORD, ut = join(L.dealer, 'scen');
  const { vila, tom, tomInfo } = await andbilder(ctx, vilaPlan, dir);
  const fardiga = TILLBORD.riktningar.filter(r => existsSync(join(ut, tillBordFil(n, r.situation))) && !byt).map(r => r.situation);
  const planeraAlla = (helfigur, dold) => planeraTillBord(ctx, { vila, tom, vilaPlan, helfigur, dold, identitet: identitetsbild(ctx), bokst, hbokst, dealerEn: plan.tolkning?.dealer?.en ?? null, prefix });
  await planeraAlla(join(dir, 'helfigur-16x9.png'), join(dir, 'helfigur-dold-16x9.png'));
  if (!ctx.send) return { status: 'planerad', tom: tomInfo };
  if (fardiga.length === 2) return { status: 'klar', klara: fardiga, riktningar: Object.fromEntries(fardiga.map(s => [s, { fil: join(ut, tillBordFil(n, s)), klar: true }])) };
  await ensureDir(ut);
  const ankare = await helfigurAnkare(ctx, { dir, vilaPlan, tom, hbokst, kor, prefix });
  const riktningar = {};
  if (!ankare.fil) {
    for (const r of TILLBORD.riktningar) riktningar[r.situation] = fardiga.includes(r.situation) ? { fil: join(ut, tillBordFil(n, r.situation)), klar: true } : { fel: `inget helfigur-ankare klarade kraven${ankare.fel ? ` (${ankare.fel})` : ''}`, ankare: ankare.rader };
  } else {
    // Ankaret finns: klippen som väntade på det planeras nu (samma payload för redan skickade jobb).
    await planeraAlla(ankare.fil, ankare.dold);
    const bilder = { vila, tom, helfigur: ankare.fil, dold: ankare.dold, mask: await planMask(ctx, tom, join(dir, 'planmask.png')) };
    // Den syntetiska delen används bara när VILA och ankaret ligger på samma plats ovanför relingen (syntetiskMatt; samma
    // bilder i båda riktningarna, så en kontroll). Klarar den inte kravet blir det som en wan3-del utan godkänd kandidat:
    // inget klipp i facket. wan3-delarna körs ändå, så att alla jobb blir avslutade och omgor tillbord gör ett nytt ankare.
    const syntKontroll = await syntetiskMatt(ctx, { vila, dold: ankare.dold, tom });
    for (const r of TILLBORD.riktningar) {
      const fil = join(ut, tillBordFil(n, r.situation));
      if (fardiga.includes(r.situation)) { riktningar[r.situation] = { fil, klar: true }; continue; }
      const delar = [];
      for (const [del, d] of r.delar.entries()) {
        if (d.syntetisk) {
          const rad = { kandidat: 'syntetisk', status: 'done', syntetisk: true, ...syntKontroll };
          if (!syntKontroll.godkand) { delar.push({ rader: [rad], vald: null, fel: `den syntetiska övergången: ${syntKontroll.fel.join('; ')}` }); continue; }
          const fil = await syntetiskDel(ctx, { forsta: bilder[d.forsta], sista: bilder[d.sista], ut: join(dir, `${r.id}-syntetisk-${del + 1}.mp4`) });
          delar.push({ rader: [{ ...rad, fil }], vald: { kandidat: 'syntetisk', fil } });
          continue;
        }
        const rader = [];
        for (const c of bokst) {
          const id = delId(prefix, r, c, del), j = await kor(ctx, id);
          if (j.status !== 'done') {
            const svar = felText(j.senasteAvvisning ?? j.fel) || (j.failure ? String(j.failure).slice(0, 300) : '');
            rader.push({ kandidat: c, status: j.status, ...(svar ? { svar } : {}) });
            continue;
          }
          const raa = await till24(ctx, j.output, join(dir, `${r.id}-${c}-${del + 1}.mp4`), { w: bild.w, h: bild.h });
          rader.push({ kandidat: c, status: 'done', fil: raa, ...(await tillBordMatt(ctx, raa, { andar: d, bilder })) });
        }
        delar.push({ rader, vald: valjTillBord(rader) });
      }
      riktningar[r.situation] = { delar: delar.map(d => ({ rader: d.rader, vald: d.vald?.kandidat ?? null })), regel: TILLBORD_REGEL };
      if (delar.some(d => !d.vald)) {
        riktningar[r.situation].fel = delar.map((d, i) => (d.vald ? null : d.fel ? `del ${i + 1}, ${d.fel}` : `ingen kandidat klarade del ${i + 1}`)).filter(Boolean).join('; ');
        continue;
      }
      const klart = await sammanfoga(ctx, { del1: delar[0].vald.fil, del2: delar[1].vald.fil, situation: r.situation, bilder, ut: join(dir, `${r.id}-${delar.map(d => d.vald.kandidat).join('')}-klar.mp4`) });
      // Hoppet prövas bara på wan3-delen: i det färdiga klippet är dealerplanet under relingen tomt, så den nedre kanten hoppar
      // med flit när benen går ut ur planet.
      const slut = await tillBordMatt(ctx, klart, { andar: { forsta: r.forsta, sista: r.sista }, bilder, hoppKrav: false });
      riktningar[r.situation].slut = slut;
      const info = await probe(ctx, klart);
      if (info.audioStreams || info.width !== bild.w || info.height !== bild.h) { riktningar[r.situation].fel = `det färdiga klippet är inte ${bild.w}×${bild.h} utan ljud`; continue; }
      if (!slut.godkand) { riktningar[r.situation].fel = `det färdiga klippet: ${slut.fel.join('; ')}`; continue; }
      // Klippkontrollen (klippkontroll.mjs kontrolleraScenklipp, given av dealer.mjs) på det färdiga klippet: underkänt läggs inget i facket.
      if (kontroll) {
        const kk = await kontroll(klart, r.situation);
        riktningar[r.situation].klippkontroll = kk;
        if (!kk.godkand) { riktningar[r.situation].fel = `klippkontrollen: ${kk.fel.join('; ')}`; continue; }
      }
      if (byt) await byt(klart, fil); else await copyInto(klart, fil);
      await skrivV3(ctx, { kind: 'dealer-video', file: fil, recipeId: 'dealer-clip-i2v', sourceSha256: sha256File(vilaPlan), requireSilent: true });
      Object.assign(riktningar[r.situation], { fil, sha256: sha256File(fil) });
      // Klippkartans ankrad (ankare.mjs markeraAnkrade): bara de bytes som gick genom sammanfoga.
      await noteraAnkrad(ctx, `scen/${tillBordFil(n, r.situation)}`, riktningar[r.situation].sha256, 'tillbord sammanfoga (VILA-änden)');
    }
  }
  await writeJson(join(dir, 'val.json'), { riktningar, ankare, tom: tomInfo, at: new Date().toISOString() });
  const klara = TILLBORD.riktningar.filter(r => (byt ? riktningar[r.situation]?.sha256 : existsSync(join(ut, tillBordFil(n, r.situation))))).map(r => r.situation);
  return { status: klara.length === 2 ? 'klar' : klara.length ? 'delvis' : 'utan', klara, riktningar, ankare: { vald: ankare.vald ?? null, fil: ankare.fil } };
}

export { HELFIGUR };
