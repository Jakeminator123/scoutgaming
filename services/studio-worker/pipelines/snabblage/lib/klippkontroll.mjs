// Klippkontrollen: varje levererat dealerklipp prövas för två fel som ingen annan kontroll i kedjan ser (snabb-redo
// 2026-11-06, Arga Clownens 41 klipp):
//   - bakgrunden: modellen har hittat på något annat än grönskärmen (röda draperier i alla åtta pos5- och pos6-klipp),
//   - glidningen: bildens bordskant vandrar inom klippet eller ligger fel mot VILA (pos3-i 801→777, pos7-iv 800→785),
//     så att dealern flyttar sig mot bordet och hoppar vid klippbyten.
// Gratis: ffmpeg avkodar och resten är ren pixelmätning (ingen modell, inget anrop). Ett klipp som faller ger dealersteget
// status delvis med en rad per klipp; kedjan stannar före klippkarta och import, och klippen görs om med steget omgor.
// Samma prov underkänner kandidater där kedjan väljer bland flera (grundloopen, varianterna, gesten och omgor).
import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { keyAlpha } from '../../../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { FILMBANK_BORDSKANT, RELING_FONSTER, relingAv } from './inramning.mjs';
import { r1, run, sha256File } from './util.mjs';

export const KLIPPKONTROLL_VERSION = 1;
const W = 1080, H = 1920;
/** Bakgrunden mäts i 270×480 (en fjärdedel per led): varje bildruta, inga detaljer behövs. */
const BW = 270, BH = 480, SKALA = W / BW;
/**
 * Kantremsorna där bara grönskärm ska synas (källpixlar): vänster x 0–200 och höger x 1000–1080, utom skon (y 640–960
 * i höger remsa). Dealern sitter i mitten (axlarna cirka x 270–810) och når remsorna bara med armen vid en utdelning.
 */
export const KANTREMSOR = Object.freeze({ vanster: [0, 200], hoger: [1000, W], skoRader: [640, 960] });
/**
 * Högsta andel icke-nyckelgrön yta i kantremsorna i någon bildruta. Mätt på Arga Clownens 41 levererade klipp: draperierna
 * i pos5 och pos6 gav 53–57 %, armen vid utdelningen till plats 1 5,8 % och alla andra högst 1,0 %. Vera och Orbit
 * (godkända) ligger under 1 %. 15 % ger armen (och ett kort vid kanten) god marginal och fäller en påhittad bakgrund.
 */
export const BAKGRUND_GRANS = 0.15;
/** Glidningen: bordskantens band (överkanten) var 4:e ruta, högst 4 px spännvidd inom klippet och högst 4 px från VILA. */
export const GLID_STEG = 4;
export const GLID_GRANS = 4;
/** Relingens utsnitt i källpixlar: täcker sökfönstret (RELING_FONSTER) med två rader marginal. */
const UTSNITT = { y: RELING_FONSTER.y0 - 35, h: 480 };

/** Andelen icke-nyckelgröna pixlar (spelets nyckel, alfa > 0,5) i kantremsorna i en ruta i 270×480. */
export function bakgrundAndel(rgb, offset = 0) {
  const [va, vb] = KANTREMSOR.vanster.map(v => Math.round(v / SKALA)), [ha, hb] = KANTREMSOR.hoger.map(v => Math.round(v / SKALA));
  const [sa, sb] = KANTREMSOR.skoRader.map(v => Math.round(v / SKALA));
  let o = 0, t = 0;
  for (let y = 0; y < BH; y++) {
    for (const [a, b] of [[va, vb], ...(y >= sa && y < sb ? [] : [[ha, hb]])]) {
      for (let x = a; x < b; x++) { const p = offset + (y * BW + x) * 3; t++; if (keyAlpha(rgb[p], rgb[p + 1], rgb[p + 2]) > 0.5) o++; }
    }
  }
  return t ? o / t : 0;
}

/**
 * Bedömningen ur mätningarna. bakgrund: andel per bildruta; reling: [{ruta, y}] (y null utan band); vila: VILA:s
 * bordskant (null = prövas bara inom klippet). Svarar { godkand, fel: [text], bakgrundMaxPct, bakgrundRuta,
 * bakgrundRutorOver, reling: {min, max, spann, motVila, saknas}, rutor }.
 */
export function bedomKlipp({ bakgrund = [], reling = [], vila = null }, { bakgrundGrans = BAKGRUND_GRANS, glidGrans = GLID_GRANS } = {}) {
  const fel = [];
  let max = 0, maxRuta = null, over = 0;
  bakgrund.forEach((v, i) => { if (v > max) { max = v; maxRuta = i; } if (v > bakgrundGrans) over++; });
  if (max > bakgrundGrans) fel.push(`bakgrunden är inte grön: ${r1(max * 100)} % av kantremsorna i ruta ${maxRuta} (${over} av ${bakgrund.length} rutor över ${r1(bakgrundGrans * 100)} %)`);
  const matta = reling.filter(r => r.y !== null), saknas = reling.filter(r => r.y === null).map(r => r.ruta);
  if (saknas.length) fel.push(`ingen bordskant i ruta ${saknas.slice(0, 6).join(', ')}${saknas.length > 6 ? ' …' : ''}`);
  const ys = matta.map(r => r.y);
  const min = ys.length ? Math.min(...ys) : null, mx = ys.length ? Math.max(...ys) : null, spann = ys.length ? mx - min : null;
  if (spann !== null && spann > glidGrans) {
    const a = matta.find(r => r.y === min), b = matta.find(r => r.y === mx);
    fel.push(`bordskanten glider ${spann} px i klippet (${a.ruta < b.ruta ? `${min} i ruta ${a.ruta} → ${mx} i ruta ${b.ruta}` : `${mx} i ruta ${b.ruta} → ${min} i ruta ${a.ruta}`}; högst ${glidGrans})`);
  }
  const motVila = vila === null || !ys.length ? null : Math.max(...ys.map(y => Math.abs(y - vila)));
  if (motVila !== null && motVila > glidGrans) fel.push(`bordskanten ligger ${motVila} px från VILA:s ${vila} (${min === mx ? min : `${min}–${mx}`}; högst ${glidGrans})`);
  return { godkand: fel.length === 0, fel, bakgrundMaxPct: r1(max * 100), bakgrundRuta: maxRuta, bakgrundRutorOver: over, rutor: bakgrund.length,
    reling: { min, max: mx, spann, motVila, vila, saknas: saknas.length, matt: reling.length } };
}

/** Avkodar hela klippet (eller bilden) i 270×480: en andel per bildruta. */
async function bakgrundPerRuta(ctx, file) {
  const ruta = BW * BH * 3;
  const { stdout } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `scale=${BW}:${BH}:flags=area`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { binary: true, maxBuffer: 1 << 30 });
  if (!stdout.length || stdout.length % ruta) throw new Error(`${basename(file)}: avkodningen gav ${stdout.length} byte, inte hela rutor`);
  return Array.from({ length: stdout.length / ruta }, (_, i) => bakgrundAndel(stdout, i * ruta));
}

/** Bordskanten var steg:e ruta (ruta 0, steg, 2·steg …), ur ett utsnitt i full upplösning som täcker relingens fönster. */
async function relingPerRuta(ctx, file, { steg = GLID_STEG, nara = FILMBANK_BORDSKANT } = {}) {
  const ruta = W * UTSNITT.h * 3;
  const { stdout } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `select=not(mod(n\\,${steg})),scale=${W}:${H}:flags=area,crop=${W}:${UTSNITT.h}:0:${UTSNITT.y}`,
    '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { binary: true, maxBuffer: 1 << 30 });
  if (!stdout.length || stdout.length % ruta) throw new Error(`${basename(file)}: avkodningen gav ${stdout.length} byte, inte hela rutor`);
  return Array.from({ length: stdout.length / ruta }, (_, i) => ({ ruta: i * steg, y: relingAv(stdout.subarray(i * ruta, (i + 1) * ruta), { forsta: UTSNITT.y, nara }).y }));
}

/** VILA:s bordskant (bandets överkant), sökt närmast filmbankens rad: referensen för glidningen mot VILA. */
export async function vilaReling(ctx, vilaPng, { nara = FILMBANK_BORDSKANT } = {}) {
  return (await relingPerRuta(ctx, vilaPng, { steg: 1, nara }))[0]?.y ?? null;
}

/** Ett klipp (mp4) eller en bild (png): mätt och bedömt. vila = VILA:s bordskant (null = bara inom klippet). */
export async function kontrolleraKlipp(ctx, file, { vila = null, ...opts } = {}) {
  try {
    const bakgrund = await bakgrundPerRuta(ctx, file);
    const reling = await relingPerRuta(ctx, file, { nara: vila ?? FILMBANK_BORDSKANT });
    return { version: KLIPPKONTROLL_VERSION, ...bedomKlipp({ bakgrund, reling, vila }, opts) };
  } catch (error) {
    return { version: KLIPPKONTROLL_VERSION, godkand: false, fel: [`gick inte att mäta: ${String(error?.message ?? error).slice(0, 160)}`] };
  }
}

/** Dealerns levererade klipp (Orbit-formatet under ny-dealer/<namn>/): fabriksklippen, vilan och gesten. Till och från bord (scen/) importeras inte. */
export function leveransKlipp(dealerDir) {
  const ut = [];
  for (const dir of ['admin_export/klipp', 'vila', 'gest']) {
    const abs = join(dealerDir, ...dir.split('/'));
    if (existsSync(abs)) for (const f of readdirSync(abs).filter(f => f.endsWith('.mp4')).sort()) ut.push({ rel: `${dir}/${f}`, fil: join(abs, f) });
  }
  return ut;
}

/**
 * Kontrollen över dealerns levererade klipp. Ett klipp mäts en gång per innehåll (sha256) och VILA-rad: tidigare
 * (delsteg.json klippkontroll.klipp) återanvänds, så ett nytt försök efter omgor mäter bara de omgjorda klippen.
 * Svarar { vila, klipp: {rel: {sha256, …bedömning}}, underkanda: [rel], rader: [text] }.
 */
export async function kontrolleraLeverans(ctx, { dealerDir, vilaPng, tidigare = null, nara = FILMBANK_BORDSKANT }) {
  const vila = existsSync(vilaPng) ? await vilaReling(ctx, vilaPng, { nara }) : null;
  const klipp = {};
  for (const { rel, fil } of leveransKlipp(dealerDir)) {
    const sha256 = sha256File(fil), gammal = tidigare?.klipp?.[rel];
    klipp[rel] = gammal && gammal.sha256 === sha256 && gammal.version === KLIPPKONTROLL_VERSION && tidigare.vila === vila ? gammal : { sha256, ...await kontrolleraKlipp(ctx, fil, { vila }) };
  }
  const underkanda = Object.keys(klipp).filter(rel => !klipp[rel].godkand);
  return { vila, klipp, underkanda, rader: underkanda.map(rel => `${klippNamn(rel)}: ${klipp[rel].fel.join('; ')}`), at: new Date().toISOString() };
}

/** Klippets namn som omgor tar det (pos5, grundloop …) ur leveransens sökväg, eller filnamnet. */
export function klippNamn(rel) {
  const f = basename(rel, '.mp4');
  if (/_vila_andning_\d+$/.test(f)) return 'grundloop';
  // En vilovariant görs om med omgor som beteende:<namn> (fabrikens ror-handerna kan inte göras om).
  const variant = /_vila_(blinkar|kliar-huvud|blick|nickar|ler)_\d+$/.exec(f);
  if (variant) return `beteende:${variant[1]}`;
  const m = /_(pos[1-7](?:-(?:i|v|iv))?|posdealer(?:-(?:i|v|iv))?|hole(?:-i)?|flip|vila_till_redo|redo_till_vila|idle)$/.exec(f);
  return m ? m[1] : f;
}
