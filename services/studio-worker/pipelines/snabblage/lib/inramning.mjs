// Inramningen mot filmbanken: var bordskanten (relingen) och skon hamnar i en dealers bild eller klipp, mätt med spelets
// egen mätning (measureFrame i packages/presentation/contracts/clip-fit-measure.mjs, samma som Admins Mät passning).
//
// Varför: referensbilden (dealer_keyframe.png) styr inramningen, inte bara utseendet. Fabrikens fem block, VILA-bilden
// och allt som görs ur VILA ärver referensbildens bordskant. Filmbanken (Kevins PAOW) har bordskanten på rad 740 (737–739
// i klippen) och skons nedre ände kring rad 768. Vera, Orbit och Gul kavaj fick 740 i bilden och 740 i alla fem block;
// Palma Man fick 823 och blocken gled isär (778–836), Arga Clownen cirka 804 och blocken 789–815
// (klippgranskningen 2026-11-06). Därför mäts referensbilden INNAN blocken beställs (cirka 1 100 credits): en ny bild
// kostar 6–8 credits. Grundloopen och omgjorda klipp mäts sedan mot filmbanken (inte mot blocken, som bär bildens fel),
// och en kvarvarande lodrät rest bärs av dealerns ram (grundloopens passning) i leveransen.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { keyAlpha, measureFrame } from '../../../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { run } from './util.mjs';

/** Filmbankens bordskant (rad i 1080×1920) när bankens VILA-bild inte går att mäta: PAOW, uppmätt i alla fem block. */
export const FILMBANK_BORDSKANT = 740;
/**
 * Toleransen för bordskanten mot filmbanken, i källpixlar. Granskningen föreslog ± 4: dealrar med rätt bild ligger på
 * 740 i alla block, och fyra pixlar är under passningens dödzon (FIT_DEAD_ZONE 6 px). En vidare tolerans släpper igenom
 * en bild som blocken sedan förstärker; en ny bild kostar bara 6–8 credits, så hellre fler omförsök.
 */
export const BORDSKANT_TOLERANS = 4;
/** Skons nedre ände mäts grövre (en mörk fläck, inte en rad): tolerans 8 px. Går den inte att mäta prövas bara relingen. */
export const SKO_TOLERANS = 8;
/** Referensbilder per dealer: den första och fem omförsök (högst 6 × 8 = 48 credits, förväntat 6 per bild). */
export const REFERENS_FORSOK = 6;
/** Större rest än så här är inte en förskjuten dealer utan en felmätning: ingen ram läggs då på. */
export const REST_MAX = 120;

const W = 1080, H = 1920;
const SKO = { x0: 840, x1: 1000, y0: 600, y1: 1000 };

/** Rader och kolumner där skon (bordets mörka kortsko till höger om dealern) slutar: lägsta rad med minst tre mörka pixlar. */
export function skoAnde(rgb, w = W, h = H) {
  let n = 0, low = null, sx = 0;
  for (let y = SKO.y0; y < Math.min(h, SKO.y1); y++) {
    let row = 0;
    for (let x = SKO.x0; x < Math.min(w, SKO.x1); x++) {
      const p = (y * w + x) * 3, r = rgb[p], g = rgb[p + 1], b = rgb[p + 2];
      if (Math.max(r, g, b) < 110 && keyAlpha(r, g, b) > 0.5) { row++; n++; sx += x; }
    }
    if (row >= 3) low = y;
  }
  return n >= 150 && low !== null ? { y: low, x: Math.round(sx / n), pixlar: n } : null;
}

/** En bild eller en videoruta → RGB 1080×1920. */
async function rgbOf(ctx, file, frame = null) {
  const vf = [...(frame === null ? [] : [`select=eq(n\\,${frame})`]), `scale=${W}:${H}:flags=area`];
  const { stdout } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', vf.join(','), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { binary: true, maxBuffer: 64 << 20 });
  if (stdout.length !== W * H * 3) throw new Error(`${file}: väntade ${W}x${H} RGB, fick ${stdout.length} byte`);
  return stdout;
}

/** Mått i en ruta: bordskant (null utan tydlig reling), hjässa, kroppens snitt och skons ände. */
export function inramningAv(rgb) {
  const m = measureFrame(rgb, W, H);
  return { bordskant: m.rail, relingStyrka: m.railStrength, hjassa: m.crown, snitt: m.ok ? m.cut : null, sko: skoAnde(rgb) };
}

/** Filmbankens läge: bankens VILA-bild (pose_references/VILA.png) när den går att mäta, annars FILMBANK_BORDSKANT. */
export async function filmbankensLage(ctx) {
  const file = join(ctx.roots.bank, 'pose_references', 'VILA.png');
  if (!existsSync(file)) return { bordskant: FILMBANK_BORDSKANT, sko: null, kalla: 'FILMBANK_BORDSKANT (bankens VILA.png saknas)' };
  const m = inramningAv(await rgbOf(ctx, file));
  const ok = m.bordskant !== null && Math.abs(m.bordskant - FILMBANK_BORDSKANT) <= BORDSKANT_TOLERANS;
  return { bordskant: ok ? m.bordskant : FILMBANK_BORDSKANT, sko: m.sko, kalla: ok ? 'pose_references/VILA.png' : `FILMBANK_BORDSKANT (bankens VILA.png mätte ${m.bordskant ?? 'ingen reling'})` };
}

/**
 * Jämför uppmätta rutor med filmbanken. rutor: [{ruta, ...inramningAv}]. Rest = bordskant − bankens (positiv: dealern
 * ligger lägre än filmbanken). Underkänt när en ruta saknar reling, när någon ruta ligger utanför toleransen, när
 * relingen vandrar mer än toleransen mellan rutorna, eller när skon (mätt i både banken och rutan) ligger utanför sin.
 */
export function bedomInramning(rutor, bank, { tolerans = BORDSKANT_TOLERANS, skoTolerans = SKO_TOLERANS } = {}) {
  const fel = [];
  const rails = rutor.map(r => r.bordskant);
  if (rails.some(v => v === null)) fel.push('ingen tydlig reling i någon ruta');
  const matta = rails.filter(v => v !== null);
  const rester = matta.map(v => v - bank.bordskant);
  const rest = rester.length ? Math.round(rester.sort((a, b) => a - b)[Math.floor((rester.length - 1) / 2)]) : null;
  if (rester.some(v => Math.abs(v) > tolerans)) fel.push(`bordskanten ${matta.join('/')} mot filmbankens ${bank.bordskant} ± ${tolerans}`);
  const vandring = matta.length ? Math.max(...matta) - Math.min(...matta) : 0;
  if (vandring > tolerans) fel.push(`relingen vandrar ${vandring} px mellan rutorna (högst ${tolerans})`);
  const skor = bank.sko ? rutor.map(r => r.sko).filter(Boolean) : [];
  const skoRest = skor.length ? Math.round(Math.max(...skor.map(s => Math.abs(s.y - bank.sko.y)))) : null;
  if (skoRest !== null && skoRest > skoTolerans) fel.push(`skons ände ${skor.map(s => s.y).join('/')} mot filmbankens ${bank.sko.y} ± ${skoTolerans}`);
  return { godkand: fel.length === 0, rest, vandring, skoRest, fel, bank: { bordskant: bank.bordskant, sko: bank.sko?.y ?? null },
    rutor: rutor.map(({ ruta, bordskant, relingStyrka, hjassa, snitt, sko }) => ({ ...(ruta === undefined ? {} : { ruta }), bordskant, relingStyrka, hjassa, snitt, sko: sko?.y ?? null })) };
}

/** Referensbilden mot filmbanken (en bild). */
export async function matBild(ctx, file, bank) {
  return bedomInramning([inramningAv(await rgbOf(ctx, file))], bank);
}

/** Ett klipp mot filmbanken: första, mittersta och sista rutan (relingen får inte vandra mellan dem). */
export async function matKlipp(ctx, file, frames, bank, opts) {
  const at = [...new Set([0, Math.floor((frames - 1) / 2), frames - 1])];
  const rutor = [];
  for (const ruta of at) rutor.push({ ruta, ...inramningAv(await rgbOf(ctx, file, ruta)) });
  return bedomInramning(rutor, bank, opts);
}

/**
 * Dealerns ram för leveransen: den lodräta rest som grundloopen har mot filmbanken (källpixlar, positiv = lägre).
 * Inom toleransen eller orimligt stor: identitet. Annars R = C + (0, −rest), så att grundloopens bordskant hamnar på
 * filmbankens rad och varje klipp som mäts mot grundloopen följer med (clipFitFromSegments komponerar med ramen).
 */
export function ramForRest(rest, { tolerans = BORDSKANT_TOLERANS, max = REST_MAX } = {}) {
  if (!Number.isFinite(rest) || Math.abs(rest) <= tolerans || Math.abs(rest) > max) return { s: 1, tx: 0, ty: 0 };
  return { s: 1, tx: 0, ty: -Math.round(rest) };
}

/**
 * Samma rest som en placering i miljön i stället för i ramen (för en dealer vars ram inte kan bära den): dealern flyttas
 * upp rest källpixlar i båda layouterna och kontaktraden (dealerSplit, andel av dealerns 1920 rader) flyttas ned lika
 * mycket. placement är bordets placering för banken ({desktop, mobile: {dealer:{scale,x,y}}, dealerSplit?}).
 * Dator: dealerplanet har skalan 0,5625 · scale per källpixel i en scen på 1080 rader; mobil: scale per källpixel på 1920.
 */
export function placeringMedRest(placement, rest) {
  const r6 = v => Math.round(v * 1e6) / 1e6;
  const d = placement.desktop.dealer, m = placement.mobile.dealer;
  const split = placement.dealerSplit?.y;
  return {
    desktop: { dealer: { ...d, y: r6(d.y - rest * 0.5625 * d.scale / 1080) } },
    mobile: { dealer: { ...m, y: r6(m.y - rest * m.scale / 1920) } },
    ...(Number.isFinite(split) ? { dealerSplit: { y: r6(split + rest / 1920) } } : {}),
  };
}

export const _intern = { rgbOf };
