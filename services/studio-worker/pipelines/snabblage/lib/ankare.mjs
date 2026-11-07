// Ankarbilder (Jakob 7 nov 2026, kväll: "allting ska utgå från en keystone … det är bara att göra allting stelt"). Emils
// och Kevins klipp börjar och slutar i samma startbild, så de kan spelas i valfri ordning utan passning eller skarv
// (docs/findings/2026-11-07-sa-arbetar-kevin-och-emil.md). Snabbkedjan får samma disciplin med två ankarbilder per dealer:
//
//   VILA  ankare/<namn>_vila.png  dealerns VILA-pose: ruta 0 ur block_01 (fabrikens generated/pose/<namn>_vila.png), alltså
//                                 referensbilden som aleph2 själv ritar den där nyckelbilden låser den. wan3 har den redan
//                                 som första och sista ruta i alla vilor, gesten, tal-kroppen, väntbitarna och till/från bord.
//   REDO  ankare/<namn>_redo.png  dealerns REDO-pose (handen vid skon): den av dealerns egna rutor vid REDO-gränserna i
//                                 REDO-blocket (bankens redoPose.block) som har högst siluett-IoU mot bankens REDO.png. Gratis.
//
// Ankarna binder på två ställen:
//   1. Nyckelbilderna (nyckelbilder.mjs): blocket med REDO-posen görs först, ankarna tas ur det, och övriga block får VILA-
//      ankaret vid varje VILA-gräns och REDO-ankaret vid varje REDO-gräns (dealer.mjs blocken).
//   2. Ankarsnäppningen i efterarbetet (ankraKlipp): klippets första och sista ANKARE_RUTOR rutor tonas mot ankaret för
//      klippets start- respektive slutpose, så att ruta 0 och sista rutan är ankarets pixlar. Bara klipp som klippkontrollen
//      godkänt och vars ände ligger i rätt pose (siluett-IoU mot ankaret minst POS_GOLV) snäpps: snäppningen döljer aldrig en
//      fel pose. Kortens landningsrutor (dealerns filmade profil, med marginal) tonas aldrig, så det givna kortet står kvar.
//
// Toningen sker i nyckelns rum: spelets nyckel (clip-fit-measure keyAlpha) ger varje pixels täckning i båda bilderna, och
// täckningen och dealerns färg tonas tillsammans. En pixel som är dealer i den ena bilden och grönt i den andra blir en
// blandning av dealerns färg och bildens nyckelgröna som nyckeln läser som den tonade täckningen (som rörelseoskärpa mot
// grönskärm), så att armen tonar ut genomskinligt i stället för att bli grönaktig eller försvinna tvärt. Grönt mot grönt
// tonas rakt och förblir nyckelgrönt. En kodning (H.264 yuv420p crf 16, -preset medium, -bf 0, 24 fps, utan ljud), samma
// mått och rutantal som klippet.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { keyAlpha } from '../../../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { decode, image, iou, probe, siluett } from './matning.mjs';
import { posgranser } from './nyckelbilder.mjs';
import { copyInto, ensureDir, ffmpegTradar, layout, r3, readJson, run, sha256File, writeJson } from './util.mjs';

export const ANKARE_VERSION = 1;
export const ANKARE_SCHEMA = 'snabb-ankare/1';
/** Rutor som tonas mot ankaret i varje ände (ruta 0 respektive sista rutan är ankaret). */
export const ANKARE_RUTOR = 8;
/** Marginal runt kortets landningsruta (px i dealerplanet): täcker kortets vridning i spåren (hålkortet når 72 px från mitten). */
export const KORT_MARGINAL = 24;
/** Mjuk kant runt kortskyddet (px): toningen går från 0 i rutan till full 12 px utanför. */
export const KORT_KANT = 12;
/** Under detta är klippets ände inte ankarets pose (en fel pose ger 0,59–0,80, dealer.mjs POS_IOU_GOLV). */
export const POS_GOLV = 0.82;
/** REDO-ankarets kandidater: rutor kring varje REDO-gräns i REDO-blocket. */
export const REDO_SOK = 2;
export const ANKARE_REGEL = `de ${ANKARE_RUTOR} första och sista rutorna tonas mot ankaret för klippets start- och slutpose (täckning och färg i spelets nyckel tillsammans), ruta 0 och sista rutan är ankarets; `
  + `kortens landningsrutor (+ ${KORT_MARGINAL} px) tonas aldrig; bara klipp som klippkontrollen godkänt och vars ände har siluett-IoU ≥ ${POS_GOLV} mot ankaret`;

/** Landningsrutorna i dealerplanet om profilen saknas (Standard 2 och PAOW har samma, kortet 78 × 106). */
export const STANDARD_LANDNINGAR = Object.freeze({ card: { width: 78, height: 106 },
  positions: { 1: { cx: 110, cy: 1025 }, 2: { cx: 253, cy: 1075 }, 3: { cx: 396, cy: 1105 }, 4: { cx: 540, cy: 1115 }, 5: { cx: 684, cy: 1105 }, 6: { cx: 827, cy: 1075 }, 7: { cx: 970, cy: 1025 }, dealer: { cx: 540, cy: 895 } } });

/** Ett fast seed per dealer för aleph2 (0 … 2^32 − 1, Runways gräns): ur sha256 av dealerns namn, samma vid varje körning. */
export function dealerSeed(namn) {
  return createHash('sha256').update(`scoutgaming-dealer:${String(namn)}`).digest().readUInt32BE(0);
}

/** Ankarets vikt i ruta i av n (0 … 1): start tonar från 1 i ruta 0 till 0 i ruta `rutor`, slut speglat. Cosinuskurva. */
export function ankarVikt(i, n, { start = false, slut = false, rutor = ANKARE_RUTOR } = {}) {
  const kurva = d => (d >= rutor ? 0 : 0.5 * (1 + Math.cos(Math.PI * d / rutor)));
  return Math.max(start ? kurva(i) : 0, slut ? kurva(n - 1 - i) : 0);
}

/** Spelets nyckel som tabell över (G, max(R, B)) 0–255: täckning 0–1 (keyAlpha beror bara på de två). */
let LUT = null;
export function nyckelTabell() {
  if (LUT) return LUT;
  LUT = new Float32Array(256 * 256);
  for (let g = 0; g < 256; g++) for (let m = 0; m < 256; m++) LUT[g * 256 + m] = keyAlpha(m, g, m);
  return LUT;
}
const tackning = (L, r, g, b) => L[g * 256 + (r > b ? r : b)];

/**
 * Kortskyddet: en mask (Float32, w × h) som är 0 i kortens landningsrutor (profilens positions och card, med marginal),
 * stiger till 1 över `kant` px utanför och är 1 överallt annars. sx/sy skalar dealerplanets pixlar till bildens.
 */
export function kortskydd(w, h, { profil = STANDARD_LANDNINGAR, marginal = KORT_MARGINAL, kant = KORT_KANT, sx = 1, sy = 1 } = {}) {
  const m = new Float32Array(w * h).fill(1);
  const card = profil?.card ?? STANDARD_LANDNINGAR.card, pos = Object.values(profil?.positions ?? {});
  const hw = (card.width / 2 + marginal) * sx, hh = (card.height / 2 + marginal) * sy;
  for (const p of pos) {
    if (!Number.isFinite(p?.cx) || !Number.isFinite(p?.cy)) continue;
    const cx = p.cx * sx, cy = p.cy * sy;
    const x0 = Math.max(0, Math.floor(cx - hw - kant)), x1 = Math.min(w, Math.ceil(cx + hw + kant)), y0 = Math.max(0, Math.floor(cy - hh - kant)), y1 = Math.min(h, Math.ceil(cy + hh + kant));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const dx = Math.max(0, Math.abs(x + 0.5 - cx) - hw), dy = Math.max(0, Math.abs(y + 0.5 - cy) - hh);
      const v = kant > 0 ? Math.min(1, Math.hypot(dx, dy) / kant) : (dx > 0 || dy > 0 ? 1 : 0);
      const k = y * w + x; if (v < m[k]) m[k] = v;
    }
  }
  return m;
}

/**
 * Tonar en ruta mot ankaret (RGB24, samma mått): ut = ruta där vikten är 0, ankaret där den är 1. vikt är rutans
 * ankarvikt, skydd (valfri Float32-mask) sänker den per pixel. Täckning och färg tonas tillsammans i spelets nyckel (se
 * filens huvud). Ren funktion; skriver i `ut` (förval en ny buffert) och svarar med den.
 */
export function tonaRuta(ruta, ankare, vikt, { skydd = null, ut = Buffer.allocUnsafe(ruta.length) } = {}) {
  const L = nyckelTabell(), n = ruta.length / 3;
  if (vikt <= 0) { ruta.copy(ut); return ut; }
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const w = skydd ? vikt * skydd[i] : vikt;
    const fr = ruta[p], fg = ruta[p + 1], fb = ruta[p + 2], ar = ankare[p], ag = ankare[p + 1], ab = ankare[p + 2];
    if (w <= 0) { ut[p] = fr; ut[p + 1] = fg; ut[p + 2] = fb; continue; }
    if (w >= 1) { ut[p] = ar; ut[p + 1] = ag; ut[p + 2] = ab; continue; }
    const aF = tackning(L, fr, fg, fb), aA = tackning(L, ar, ag, ab);
    // Samma täckning i båda (dealer mot dealer, grönt mot grönt): rak toning.
    if (Math.abs(aA - aF) < 0.02) {
      ut[p] = Math.round(fr + (ar - fr) * w); ut[p + 1] = Math.round(fg + (ag - fg) * w); ut[p + 2] = Math.round(fb + (ab - fb) * w);
      continue;
    }
    const ao = w * aA + (1 - w) * aF;
    // Dealerns färg vägd med täckningen, och bildens gröna där den mer genomskinliga pixeln står.
    const ka = w * aA, kf = (1 - w) * aF, s = ka + kf;
    const cr = (ka * ar + kf * fr) / s, cg = (ka * ag + kf * fg) / s, cb = (ka * ab + kf * fb) / s;
    const [gr, gg, gb] = aA < aF ? [ar, ag, ab] : [fr, fg, fb];
    // Andelen t av dealerns färg som nyckeln läser som täckningen ao (bisektion; täckningen växer med t).
    let lo = 0, hi = 1;
    if (tackning(L, Math.round(cr), Math.round(cg), Math.round(cb)) <= ao) lo = 1;
    else {
      for (let k = 0; k < 12; k++) {
        const t = (lo + hi) / 2;
        const a = tackning(L, Math.round(gr + (cr - gr) * t), Math.round(gg + (cg - gg) * t), Math.round(gb + (cb - gb) * t));
        if (a < ao) lo = t; else hi = t;
      }
    }
    const t = lo === 1 ? 1 : (lo + hi) / 2;
    ut[p] = Math.round(gr + (cr - gr) * t); ut[p + 1] = Math.round(gg + (cg - gg) * t); ut[p + 2] = Math.round(gb + (cb - gb) * t);
  }
  return ut;
}

/** En bild som RGB24 i w × h (ankaret). */
export async function rgbBild(ctx, png, w, h) {
  const { stdout } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', png, '-vf', `scale=${w}:${h}:flags=lanczos,setsar=1`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { binary: true, maxBuffer: w * h * 3 + 1024 });
  if (stdout.length !== w * h * 3) throw new Error(`${png}: väntade ${w}×${h} RGB, fick ${stdout.length} byte`);
  return stdout;
}

/**
 * Färgomvandlingen YUV → RGB → YUV med exakt avrundning: ffmpegs förval (utan accurate_rnd) mörkar luman med cirka 1,8
 * steg per varv (uppmätt på Empas pos2-iv 2026-11-07: −1,84 i Y; med flaggorna 0,01), så att hela klippet, också de
 * orörda inre rutorna, skulle bli mörkare än ankaret och grannklippen.
 */
export const SWS = 'accurate_rnd+full_chroma_int';
/** Längsta tid utan framsteg (avkodade data eller en tömd kodarkö) innan strömningen avbryts med ett fel i stället för att hänga. */
export const STROMMA_VAKT_MS = 180_000;
/** Avkodar src ruta för ruta (RGB24), låter behandla(ruta, i) ge ut-rutan och kodar en gång. Strömmar; svarar med antal rutor. */
async function stromma(ctx, src, ut, { w, h, behandla, vakt = STROMMA_VAKT_MS }) {
  const size = w * h * 3, ff = ctx.tools.ffmpeg;
  const dec = spawn(ff, ffmpegTradar(['-hide_banner', '-loglevel', 'error', '-i', src, '-sws_flags', SWS, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']), { windowsHide: true });
  const enc = spawn(ff, ffmpegTradar(['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-framerate', '24', '-i', '-',
    '-sws_flags', SWS, '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-bf', '0', '-r', '24', '-an', '-movflags', '+faststart', ut]), { windowsHide: true });
  const fel = { dec: [], enc: [] };
  dec.stderr.on('data', c => fel.dec.push(c)); enc.stderr.on('data', c => fel.enc.push(c));
  const klar = p => new Promise((resolve, reject) => { p.on('error', reject); p.on('close', resolve); });
  const decKlar = klar(dec), encKlar = klar(enc);
  let buf = Buffer.allocUnsafe(size), fyllt = 0, i = 0, behandlingsfel = null, avbrott = null, decSlut = false, timer = null;
  // En kodare som dött tömmer aldrig sin kö ('drain'): avkodaren, pausad i väntan på den, skulle hänga för evigt. Avbrottet
  // släpper och dödar båda, och felet säger varför.
  const avbryt = error => { avbrott ??= error; clearTimeout(timer); dec.stdout.resume(); dec.kill(); enc.kill(); };
  const vaka = () => { clearTimeout(timer); timer = setTimeout(() => avbryt(new Error(`ankare: strömningen av ${src} stod still i ${Math.round(vakt / 1000)} s`)), vakt); };
  vaka();
  dec.on('error', avbryt); enc.on('error', avbryt);
  enc.on('close', code => { if (!decSlut) avbryt(new Error(`ankare: kodningen av ${ut} slutade med kod ${code} innan klippet var avkodat: ${Buffer.concat(fel.enc).toString().slice(-400)}`)); });
  enc.stdin.on('error', error => { behandlingsfel ??= error; });
  dec.stdout.on('data', chunk => {
    if (avbrott) return;
    vaka();
    let off = 0;
    while (off < chunk.length) {
      const k = Math.min(chunk.length - off, size - fyllt);
      chunk.copy(buf, fyllt, off, off + k); fyllt += k; off += k;
      if (fyllt === size) {
        let ruta;
        try { ruta = behandla(buf, i++); } catch (error) { behandlingsfel ??= error; dec.kill(); return; }
        if (!enc.stdin.write(ruta)) { dec.stdout.pause(); enc.stdin.once('drain', () => { vaka(); if (!avbrott) dec.stdout.resume(); }); }
        buf = Buffer.allocUnsafe(size); fyllt = 0;
      }
    }
  });
  dec.stdout.on('end', () => { decSlut = true; enc.stdin.end(); });
  const [dk, ek] = await Promise.all([decKlar, encKlar]).finally(() => clearTimeout(timer));
  if (avbrott) throw avbrott;
  if (behandlingsfel) throw behandlingsfel;
  if (dk !== 0) throw new Error(`ankare: avkodningen av ${src} slutade med kod ${dk}: ${Buffer.concat(fel.dec).toString().slice(-400)}`);
  if (ek !== 0) throw new Error(`ankare: kodningen av ${ut} slutade med kod ${ek}: ${Buffer.concat(fel.enc).toString().slice(-400)}`);
  if (fyllt) throw new Error(`ankare: ${src} slutade mitt i en ruta`);
  return i;
}

/**
 * Snäpper ett klipp mot sina ankarbilder: start (bild för ruta 0) och/eller slut (bild för sista rutan), de `rutor` första
 * respektive sista rutorna tonade (tonaRuta), kortskyddet `skydd` (kortskydd, eller null = hela bilden) orört. Skriver ut
 * (samma mått och rutantal, en kodning) och svarar { rutor, w, h }. Kastar när rutantalet inte blir klippets.
 */
export async function ankraKlipp(ctx, src, ut, { start = null, slut = null, rutor = ANKARE_RUTOR, skydd = null } = {}) {
  const info = await probe(ctx, src), w = info.width, h = info.height, n = info.frames;
  if (!n || n < 2) throw new Error(`ankare: ${src} har ${n ?? 0} rutor`);
  const A = start ? await rgbBild(ctx, start, w, h) : null, B = slut ? (slut === start ? A : await rgbBild(ctx, slut, w, h)) : null;
  const tmp = `${ut}.ankrad.mp4`;
  const antal = await stromma(ctx, src, tmp, { w, h, behandla: (ruta, i) => {
    const vs = A ? ankarVikt(i, n, { start: true, rutor }) : 0, ve = B ? ankarVikt(i, n, { slut: true, rutor }) : 0;
    if (vs <= 0 && ve <= 0) return ruta;
    // Ett klipp kortare än två toningar: den närmaste änden tonar.
    return vs >= ve ? tonaRuta(ruta, A, vs, { skydd }) : tonaRuta(ruta, B, ve, { skydd });
  } });
  if (antal !== n) { await rm(tmp, { force: true }); throw new Error(`ankare: ${src} gav ${antal} rutor, väntade ${n}`); }
  const efter = await probe(ctx, tmp);
  if (efter.frames !== n || efter.width !== w || efter.height !== h || efter.audioStreams) { await rm(tmp, { force: true }); throw new Error(`ankare: det snäppta klippet blev ${efter.width}×${efter.height}, ${efter.frames} rutor`); }
  await rename(tmp, ut);
  return { rutor: n, w, h };
}

/** En ruta i ett klipp (eller en bild, ruta null) som RGB24 i full upplösning med exakt färgomvandling (SWS). */
async function rgbRuta(ctx, fil, ruta) {
  const { stdout } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', fil, ...(ruta === null ? [] : ['-vf', `select=eq(n\\,${ruta})`, '-fps_mode', 'passthrough']),
    '-frames:v', '1', '-sws_flags', SWS, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { binary: true, maxBuffer: 64 << 20 });
  return stdout;
}
/**
 * Bildskillnad (medel-|Δ| i luma 0–255, full upplösning) mellan en ruta i ett klipp och en bild: skarvens mått. Avkodad
 * med exakt färgomvandling, så att måttet inte får ffmpegs förvalda luma-fel (cirka 1,8 steg).
 */
export async function skarv(ctx, mp4, ruta, png) {
  const a = await rgbRuta(ctx, mp4, ruta), b = await rgbRuta(ctx, png, null);
  if (!a.length || a.length !== b.length) throw new Error(`skarv: ${mp4} ruta ${ruta} och ${png} har olika mått`);
  const L = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  let s = 0;
  for (let i = 0; i < a.length; i += 3) s += Math.abs(L(a, i) - L(b, i));
  return Math.round(s / (a.length / 3) * 100) / 100;
}

/** Siluett-IoU (270 × 480) mellan en ruta i ett klipp och en bild. */
export async function andeIou(ctx, mp4, ruta, png) {
  const W = 270, H = 480;
  return r3(iou(siluett(await decode(ctx, mp4, { width: W, height: H, frame: ruta })), siluett(await decode(ctx, png, { width: W, height: H }))));
}

/**
 * REDO-ankarets ruta: bland rutorna kring varje REDO-gräns i blocket (bankens plan.json, ± REDO_SOK) den med högst
 * siluett-IoU mot bankens REDO.png. Svarar { ruta, iou, kandidater: [{ruta, iou}] } eller null när blocket saknar REDO.
 */
export async function valjRedoRuta(ctx, blockMp4, blockPlan, bankRedoPng, { sok = REDO_SOK } = {}) {
  const granser = posgranser(blockPlan).filter(g => g.pose === 'REDO').map(g => g.ruta);
  if (!granser.length) return null;
  const n = (await probe(ctx, blockMp4)).frames ?? Infinity;
  const rutor = [...new Set(granser.flatMap(g => Array.from({ length: 2 * sok + 1 }, (_, k) => g - sok + k)))].filter(r => r >= 0 && r < n).sort((a, b) => a - b);
  const W = 270, H = 480, bank = siluett(await decode(ctx, bankRedoPng, { width: W, height: H }));
  const { stdout } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', blockMp4, '-vf', `select=${rutor.map(r => `eq(n\\,${r})`).join('+')},scale=${W}:${H}:flags=area`,
    '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { binary: true, maxBuffer: W * H * 4 * rutor.length + 1024 });
  const kandidater = rutor.slice(0, Math.floor(stdout.length / (W * H * 4))).map((ruta, i) => ({ ruta, iou: r3(iou(siluett(image(stdout.subarray(i * W * H * 4, (i + 1) * W * H * 4), W, H)), bank)) }));
  if (!kandidater.length) return null;
  const bast = kandidater.reduce((a, b) => (b.iou > a.iou ? b : a));
  return { ruta: bast.ruta, iou: bast.iou, kandidater };
}

/** En ruta ur ett klipp som PNG i full upplösning. */
export async function rutaPng(ctx, mp4, ruta, ut) {
  await ensureDir(join(ut, '..'));
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', mp4, '-vf', `select=eq(n\\,${ruta})`, '-fps_mode', 'passthrough', '-frames:v', '1', ut]);
  return ut;
}

/** Ankarfilerna i leveransen: ny-dealer/<namn>/ankare/<namn>_vila.png, _redo.png och ankare.json. */
export function ankarVagar(ctx) {
  const dir = join(layout(ctx).dealer, 'ankare'), n = ctx.namn;
  return { dir, VILA: join(dir, `${n}_vila.png`), REDO: join(dir, `${n}_redo.png`), json: join(dir, 'ankare.json') };
}

/**
 * Gör (eller håller) ankarfilerna ur dealerns block (gratis): VILA = fabrikens VILA-posebild (block_01 ruta 0), REDO = den
 * bästa REDO-rutan i REDO-blocket (valjRedoRuta). Görs om när blockets bytes ändrats (efterarbetet), men REDO behåller
 * sin ruta när den redan är vald, så att ankaret är samma pose före och efter grön enhet. Svarar dokumentet (ankare.json
 * utan klipp) eller null när VILA-posebilden saknas.
 */
export async function sakraAnkare(ctx, { vilaPose, blockDir, bankPlan, bankRoot, tidigare = null }) {
  const V = ankarVagar(ctx);
  if (!vilaPose || !existsSync(vilaPose)) return null;
  await ensureDir(V.dir);
  const vSha = sha256File(vilaPose);
  if (!existsSync(V.VILA) || sha256File(V.VILA) !== vSha) await copyInto(vilaPose, V.VILA);
  const redoSpec = bankPlan?.redoPose ?? {}, blockNamn = redoSpec.block ?? 'block_01';
  const blockMp4 = join(blockDir, `${blockNamn}.mp4`), blockPlan = (bankPlan?.blocks ?? []).find(b => b.block === blockNamn);
  const bankRedo = join(bankRoot, 'pose_references', 'REDO.png');
  let redo = tidigare?.redo ?? null;
  if (existsSync(blockMp4) && blockPlan) {
    const bSha = sha256File(blockMp4);
    if (!redo || redo.blockSha256 !== bSha || !existsSync(V.REDO)) {
      const val = redo?.ruta !== undefined && redo?.block === blockNamn ? { ruta: redo.ruta, iou: redo.iouBank, kandidater: redo.kandidater ?? [] }
        : existsSync(bankRedo) ? await valjRedoRuta(ctx, blockMp4, blockPlan, bankRedo) : null;
      const ruta = val?.ruta ?? (Number.isInteger(redoSpec.frame) ? redoSpec.frame : null);
      if (ruta !== null) {
        await rutaPng(ctx, blockMp4, ruta, V.REDO);
        redo = { fil: `ankare/${ctx.namn}_redo.png`, sha256: sha256File(V.REDO), kalla: 'dealerns egen ruta', block: blockNamn, ruta, blockSha256: bSha,
          iouBank: val?.iou ?? null, kandidater: val?.kandidater ?? [], fast: Number.isInteger(redoSpec.frame) ? redoSpec.frame : null,
          varfor: val ? `högst siluett-IoU mot bankens REDO.png bland rutorna kring REDO-gränserna i ${blockNamn} (gratis)` : `bankens redoPose.frame (${blockNamn} ruta ${ruta})` };
      }
    }
  }
  return { schema: ANKARE_SCHEMA, version: ANKARE_VERSION, rutor: ANKARE_RUTOR, regel: ANKARE_REGEL,
    vila: { fil: `ankare/${ctx.namn}_vila.png`, sha256: sha256File(V.VILA), kalla: 'fabrikens VILA-posebild (block_01 ruta 0, referensbilden som aleph2 ritar den)' },
    redo: redo && existsSync(V.REDO) ? { ...redo, sha256: sha256File(V.REDO) } : null };
}

/**
 * Ett klipp som ankrats utanför ankarsnäppningen: till och från bord, som helfigurens sammanfoga i tillbord.mjs ankrar i
 * VILA-änden. Noteras i ankare.json på de levererade bytesens sha256 (rel som i klippkartan, scen/<fil>), så att
 * markeraAnkrade bara markerar de bytes som faktiskt gått genom sammansättningen.
 */
export async function noteraAnkrad(ctx, rel, sha256, kalla) {
  const V = ankarVagar(ctx), doc = (await readJson(V.json, null)) ?? {};
  await writeJson(V.json, { ...doc, klipp: { ...(doc.klipp ?? {}), [rel]: { status: 'ankrad', kalla, sha256, at: new Date().toISOString() } } });
}

/**
 * Klippkartan: ankrad: true på klipp, slotrader och gesten vars bytes är snäppta mot ankarbilderna eller sammanfogade i
 * VILA-änden (till och från bord, noteraAnkrad), båda i ankare.json på sha256, och k.ankare med hänvisning till
 * ankarfilerna. Ändrar k på plats. Upplysning för importen och Admin; spelet styrs inte av flaggan.
 */
export function markeraAnkrade(k, doc) {
  if (!doc?.vila) return k;
  const rad = (folder, file) => doc.klipp?.[folder ? `${folder}/${file}` : `admin_export/klipp/${file}`];
  const ankrad = (folder, file, sha256) => rad(folder, file)?.status === 'ankrad' && rad(folder, file)?.sha256 === sha256;
  let antal = 0;
  for (const c of k.clips ?? []) { c.ankrad = ankrad(c.folder, c.file, c.sha256); if (c.ankrad) antal++; }
  for (const rows of Object.values(k.bySlot ?? {})) for (const r of rows) r.ankrad = ankrad(r.folder, r.file, r.sha256);
  if (k.gesture?.file) k.gesture.ankrad = ankrad('gest', String(k.gesture.file).split('/').pop(), k.gesture.sha256);
  k.ankare = { schema: doc.schema, version: doc.version, rutor: doc.rutor, regel: doc.regel, ankrade: antal,
    vila: { fil: doc.vila.fil, sha256: doc.vila.sha256 }, redo: doc.redo ? { fil: doc.redo.fil, sha256: doc.redo.sha256 } : null,
    note: 'Ankarbilder: klipp med ankrad: true börjar och slutar i dealerns ankarbild för sin pose (ankare/<namn>_vila.png, _redo.png; studio-worker lib/ankare.mjs). Till och från bord med ankrad: true är sammanfogade i VILA-änden.' };
  return k;
}
