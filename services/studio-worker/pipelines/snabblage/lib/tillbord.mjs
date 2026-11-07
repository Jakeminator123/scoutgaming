// Till bord och från bord (facken transition.scene/enter och /exit, "Dealer kommer in / går ut"): dealerklipp på grön
// skärm i filmbankens inramning, som gesterna. Jakob 2026-11-06: klippen ska inte ha bakgrund eller bord inbakade, utan
// läggas över scenen i dealerlagret, så att samma klipp fungerar i alla scener.
//
//   format         16:9, 1920×1080. Kompositorns aktörsplan är 16:9 och dealerFrameRect ritar källan centrerad efter sin
//                  egen bredd (packages/presentation/contracts/dealer-framing.mjs): ett stående klipp fyller bara mitten
//                  av planet och dealern skulle försvinna tvärt vid dess kant, ett 16:9-klipp fyller hela planet. Därför
//                  får VILA och tom.png grön kant åt båda sidor: dealerplanet (1080×1920) skalas till bildens höjd
//                  (608×1080) och centreras (x 656–1264), så att dealern har exakt samma storlek och läge som i de
//                  stående klippen när klippet ritas i planet.
//   vila-16x9.png  VILA-bilden med grön kant (radens bakgrundsgrönt)
//   tom.png        samma med dealern bortnycklad (grönt där siluetten var); kortskon står kvar (SKO)
//   till bord      wan3 auto_1080p (16:9-ändbilder ger 1920×1080, 20 credits/s), 5 s, utan ljud: första = tom, sista = VILA
//   från bord      samma med ändarna omvända: första = VILA, sista = tom
//   urval          per riktning k kandidater; godkänd = siluett-IoU ≥ 0,94 mot VILA i VILA-änden, ≤ 0,16 % dealerpixlar
//                  i den tomma änden över hela bilden (samma yta som 0,5 % av dealerplanet), golvet i dealerplanets
//                  bredd ≤ 1 % och dealern går ut genom bildens vänsterkant; bland godkända högst IoU. Det färdiga
//                  (ankrade) klippet prövas sedan av klippkontrollen (klippkontroll.mjs kontrolleraScenklipp)
//   ankare         de 8 sista (till) respektive första (från) rutorna tonas mot VILA-bilden, så att VILA-änden är exakt
//                  VILA och möter grundloopen utan skarv
//   utdata         scen/<namn>_scen_enter_01.mp4 och _exit_01.mp4 (1920×1080, 24 fps, 120 rutor, -bf 0, utan ljud) + V3
//
// Klippen är frivilliga: ett underkänt eller misslyckat par stoppar aldrig dealern (steget dealer blir klart ändå), och
// importen lägger in och binder dem i ett eget steg efter resten, som aldrig stoppar dealern (capability v54,
// snabb-import-plan.mjs plan.scene).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { decode, image, iou, probe, siluett } from './matning.mjs';
import { felText, planeraJobb } from './jobb.mjs';
import { wan3 } from './kostnad.mjs';
import { skrivV3 } from './v3.mjs';
import { copyInto, ensureDir, layout, r3, run, sha256File, writeJson } from './util.mjs';

export const TILLBORD = Object.freeze({
  riktningar: Object.freeze([
    Object.freeze({ id: 'tillbord', situation: 'enter', rubrik: 'Till bord', forsta: 'tom', sista: 'vila', start: 'TOM', slut: 'VILA' }),
    Object.freeze({ id: 'franbord', situation: 'exit', rubrik: 'Från bord', forsta: 'vila', sista: 'tom', start: 'VILA', slut: 'TOM' }),
  ]),
  // Kortskon i dealerplanets pixlar (1080×1920), som entre-utgang/prep.py --keep: den står kvar i den tomma bilden.
  sko: Object.freeze([800, 705, 920, 830]),
  // Klippets bild (16:9) och dealerplanet i den: 1080×1920 skalat till höjden 1080 är 607,5 px brett; 608 px vid x 656
  // håller mitten exakt (960) och avviker 0,25 px per sida.
  bild: Object.freeze({ w: 1920, h: 1080 }),
  plan: Object.freeze({ x: 656, w: 608 }),
  // Dealern går in och ut genom bildens vänstra kant (bort från skon till höger).
  kant: 'left',
  vidga: 8, ankareRutor: 8, rutor: 120,
  // tomPct räknas över hela 16:9-bilden: 0,16 % av 1920×1080 är samma yta som 0,5 % av dealerplanet (608×1080).
  krav: Object.freeze({ iouVila: 0.94, tomPct: 0.16, golvPct: 1 }),
});
export const TILLBORD_REGEL = 'IoU ≥ 0,94 mot VILA i VILA-änden, ≤ 0,16 % dealerpixlar i den tomma änden över hela 16:9-bilden, golv ≤ 1 % i dealerplanets bredd, och dealern går ut genom bildens vänsterkant; högst IoU vinner. '
  + 'Klarar ingen kraven läggs inget klipp i facket (klippen är frivilliga) och kandidaterna sparas för omtag.';
export const tillBordFil = (n, situation) => `${n}_scen_${situation}_01.mp4`;

export function tillBordPrompt(situation, dealerEn) {
  const who = `The blackjack dealer${dealerEn ? ` (${dealerEn})` : ''}`;
  const lock = 'Static locked-off camera, no camera movement, no zoom. Plain bright green chroma-key background.';
  const keep = 'The green background, the green table edge and the card shoe stay exactly as they are; nothing else moves. The dealer stays behind the table the whole time. Smooth natural walking motion, photorealistic, no speech, no text.';
  return situation === 'enter'
    ? `${lock} The wide frame starts empty. ${who} walks into the frame from the far left edge, crosses behind the table, sits down, rests both hands on the table edge in exactly the resting pose of the last frame and holds completely still for the final second. ${keep}`
    : `${lock} ${who} sits still with both hands resting on the table edge, then stands up, turns to the left and walks behind the table and on out of the wide frame through the far left edge. The frame ends empty. ${keep}`;
}

/** Jobben som planen (planera.mjs) och steget planerar: k kandidater per riktning, wan3 5 s. prefix omgor<nr> i steget omgor. */
export function tillBordJobb(bokst, prefix = 'dealer') {
  return TILLBORD.riktningar.flatMap(r => bokst.map(c => ({ id: `${prefix}-${r.id}-${c}`, riktning: r, kandidat: c, credits: wan3(5) })));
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
 * Mätning av en kandidat (16:9 på grönt, i 480×270): IoU mot VILA i VILA-änden, dealerpixlar i den tomma änden utöver
 * tom.png:s egna (kortet i skon) över hela bilden, golvets största andel (y ≥ 1450 av dealerplanets 1920, i planets
 * bredd: utanför den finns inget bord i ändbilderna) och hur många rutor där dealern rör bildens kant (x < 2 ovanför
 * golvet). godkand enligt TILLBORD.krav.
 */
export async function tillBordMatt(ctx, mp4, { situation, vilaPng, tomPng }) {
  const { bild, plan } = TILLBORD, W = 480, H = 270, sx = W / bild.w;
  const vila = siluett(await decode(ctx, vilaPng, { width: W, height: H }));
  const tom = siluett(await decode(ctx, tomPng, { width: W, height: H }));
  const { stdout: raw } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', mp4, '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { binary: true, maxBuffer: 1 << 30 });
  const n = Math.floor(raw.length / (W * H * 4));
  if (n < 2) throw new Error(`${mp4}: för få rutor (${n})`);
  const masks = Array.from({ length: n }, (_, i) => siluett(image(raw.subarray(i * W * H * 4, (i + 1) * W * H * 4), W, H)));
  const floorY = Math.round(1450 / 1920 * H), gx0 = Math.round(plan.x * sx), gx1 = Math.round((plan.x + plan.w) * sx);
  const golv = m => { let s = 0; for (let y = floorY; y < H; y++) for (let x = gx0; x < gx1; x++) s += m[y * W + x]; return s / ((H - floorY) * (gx1 - gx0)); };
  const extra = m => { let s = 0; for (let k = 0; k < m.length; k++) s += m[k] & (tom[k] ^ 1); return s / m.length; };
  const kantX = TILLBORD.kant === 'left' ? [0, 1] : [W - 2, W - 1];
  const vidKant = m => { let s = 0; for (let y = 0; y < floorY; y++) for (const x of kantX) s += m[y * W + x]; return s >= 3; };
  const [vilaRuta, tomRuta] = situation === 'enter' ? [n - 1, 0] : [0, n - 1];
  const rad = { rutor: n, iouVila: r3(iou(masks[vilaRuta], vila)), tomPct: r3(extra(masks[tomRuta]) * 100), golvMaxPct: r3(Math.max(...masks.map(golv)) * 100),
    kantRutor: masks.filter(vidKant).length };
  const K = TILLBORD.krav;
  rad.godkand = rad.iouVila >= K.iouVila && rad.tomPct <= K.tomPct && rad.golvMaxPct <= K.golvPct && rad.kantRutor > 0;
  return rad;
}

/** Välj per riktning: högst IoU i VILA-änden bland de godkända, annars ingen (klippen är frivilliga). */
export function valjTillBord(rader) {
  return rader.filter(r => r.status === 'done' && r.godkand).sort((a, b) => b.iouVila - a.iouVila || a.tomPct - b.tomPct)[0] ?? null;
}

/**
 * Tonar VILA-änden mot VILA-bilden (16:9, vila-16x9.png): de ankareRutor sista (enter) eller första (exit) rutorna,
 * sista/första exakt VILA.
 */
export async function ankra(ctx, src, vilaPng, ut, situation) {
  const { ankareRutor: a, rutor, bild } = TILLBORD;
  const fade = situation === 'enter' ? `fade=t=in:st=${(rutor - 1 - a) / 24}:d=${a / 24}:alpha=1` : `fade=t=out:st=0:d=${a / 24}:alpha=1`;
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-framerate', '24', '-loop', '1', '-i', vilaPng,
    '-filter_complex', `[0:v]scale=${bild.w}:${bild.h}:flags=lanczos,setsar=1[k];[1:v]scale=${bild.w}:${bild.h}:flags=lanczos,setsar=1,format=rgba,${fade}[a];[k][a]overlay=shortest=1:format=yuv420,format=yuv420p[v]`,
    '-map', '[v]', '-frames:v', String(rutor), '-r', '24', '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', '-movflags', '+faststart', ut]);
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

/** Planerar kandidaterna (gratis, idempotent). vila och tom är 16:9-ändbilderna (andbilder). */
export async function planeraTillBord(ctx, { vila, tom, bokst, dealerEn, prefix = 'dealer' }) {
  for (const j of tillBordJobb(bokst, prefix)) {
    const r = j.riktning, refs = { vila, tom };
    await planeraJobb(ctx, { id: j.id, steg: 'dealer', endpoint: '/v1/image_to_video', model: 'wan3', credits: j.credits, text: `${r.rubrik.toLowerCase()} kandidat ${j.kandidat}`,
      refs, body: { model: 'wan3', promptText: tillBordPrompt(r.situation, dealerEn), ratio: 'auto_1080p', duration: 5, audio: false,
        promptImage: [{ uri: { $ref: r.forsta }, position: 'first' }, { uri: { $ref: r.sista }, position: 'last' }] } });
  }
}

/**
 * Till bord och från bord för dealern: planerar, skickar (bara från planned), mäter, väljer och färdigställer. Svarar
 * {riktningar: {enter, exit}} med rader, vald och fil per riktning. Kastar aldrig för ett enskilt jobb: ett misslyckat
 * eller underkänt par blir en rad. till24 och kor kommer från dealer.mjs (samma omkodning och sändning som gesterna).
 * Steget omgor ger prefix omgor<nr> (egna jobb-id) och byt(ny, fil): ett godkänt klipp ersätter då ett befintligt (det
 * gamla sparas av omgor); utan byt hoppas en riktning vars klipp redan finns över. kontroll(fil, situation) är
 * klippkontrollen för 16:9-klippet ({godkand, fel}); ett färdigt klipp som den underkänner läggs inte i facket.
 */
export async function tillBord(ctx, { plan, vila: vilaPlan, bokst, till24, kor, prefix = 'dealer', byt = null, kontroll = null }) {
  const L = layout(ctx), n = ctx.namn, dir = await ensureDir(join(L.dealerSteg, 'tillbord'));
  const namn = prefix === 'dealer' ? '' : `${prefix}-`, { bild } = TILLBORD;
  const { vila, tom, tomInfo } = await andbilder(ctx, vilaPlan, dir);
  await planeraTillBord(ctx, { vila, tom, bokst, dealerEn: plan.tolkning?.dealer?.en ?? null, prefix });
  if (!ctx.send) return { status: 'planerad', tom: tomInfo };
  const ut = await ensureDir(join(L.dealer, 'scen'));
  const riktningar = {};
  for (const r of TILLBORD.riktningar) {
    const fil = join(ut, tillBordFil(n, r.situation));
    if (existsSync(fil) && !byt) { riktningar[r.situation] = { fil, klar: true }; continue; }
    const rader = [];
    for (const c of bokst) {
      const id = `${prefix}-${r.id}-${c}`;
      const j = await kor(ctx, id);
      if (j.status !== 'done') {
        const svar = felText(j.senasteAvvisning ?? j.fel) || (j.failure ? String(j.failure).slice(0, 300) : '');
        rader.push({ kandidat: c, status: j.status, ...(svar ? { svar } : {}) });
        continue;
      }
      const raa = await till24(ctx, j.output, join(dir, `${namn}${r.id}-${c}.mp4`), { w: bild.w, h: bild.h });
      rader.push({ kandidat: c, status: 'done', fil: raa, ...(await tillBordMatt(ctx, raa, { situation: r.situation, vilaPng: vila, tomPng: tom })) });
    }
    const vald = valjTillBord(rader);
    riktningar[r.situation] = { rader, vald: vald?.kandidat ?? null, regel: TILLBORD_REGEL };
    if (!vald) continue;
    const ankrad = await ankra(ctx, vald.fil, vila, join(dir, `${namn}${r.id}-${vald.kandidat}-ankrad.mp4`), r.situation);
    const slut = await tillBordMatt(ctx, ankrad, { situation: r.situation, vilaPng: vila, tomPng: tom });
    const info = await probe(ctx, ankrad);
    if (info.audioStreams || info.width !== bild.w || info.height !== bild.h) { riktningar[r.situation].fel = `det färdiga klippet är inte ${bild.w}×${bild.h} utan ljud`; continue; }
    // Klippkontrollen (klippkontroll.mjs kontrolleraScenklipp, given av dealer.mjs) på det färdiga klippet: underkänt läggs inget i facket.
    if (kontroll) {
      const kk = await kontroll(ankrad, r.situation);
      riktningar[r.situation].klippkontroll = kk;
      if (!kk.godkand) { riktningar[r.situation].fel = `klippkontrollen: ${kk.fel.join('; ')}`; continue; }
    }
    if (byt) await byt(ankrad, fil); else await copyInto(ankrad, fil);
    await skrivV3(ctx, { kind: 'dealer-video', file: fil, recipeId: 'dealer-clip-i2v', sourceSha256: sha256File(vilaPlan), requireSilent: true });
    Object.assign(riktningar[r.situation], { fil, slut, sha256: sha256File(fil) });
  }
  await writeJson(join(dir, `${namn}val.json`), { riktningar, tom: tomInfo, at: new Date().toISOString() });
  const klara = TILLBORD.riktningar.filter(r => (byt ? riktningar[r.situation]?.sha256 : existsSync(join(ut, tillBordFil(n, r.situation))))).map(r => r.situation);
  return { status: klara.length === 2 ? 'klar' : klara.length ? 'delvis' : 'utan', klara, riktningar };
}
