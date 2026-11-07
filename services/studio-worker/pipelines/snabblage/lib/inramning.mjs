// Inramningen mot filmbanken: var bordskanten (relingen) och skon hamnar i en dealers bild eller klipp. Relingen mäts här
// med bandets överkant (relingAv), hjässan och kroppen med spelets egen mätning (measureFrame i
// packages/presentation/contracts/clip-fit-measure.mjs, samma som Admins Mät passning).
//
// Varför: referensbilden (dealer_keyframe.png) styr inramningen, inte bara utseendet. Fabrikens fem block, VILA-bilden
// och allt som görs ur VILA ärver referensbildens bordskant. Filmbanken (Kevins PAOW) har bordskanten på rad 740 (737–739
// i klippen) och skons nedre ände kring rad 768. Vera, Orbit och Gul kavaj fick 740 i bilden och 740 i alla fem block;
// Palma Man fick 823 och blocken gled isär (778–836), Arga Clownen cirka 804 och blocken 789–815
// (klippgranskningen 2026-11-06). Därför mäts referensbilden INNAN blocken beställs (cirka 1 100 credits): en ny bild
// kostar 6–8 credits. Grundloopen och omgjorda klipp mäts sedan mot filmbanken (inte mot blocken, som bär bildens fel),
// och en kvarvarande lodrät rest bärs av dealerns ram (grundloopens passning) i leveransen.
//
// Korrigeringen (Jakob 7 nov 2026): aleph2 låter bordskanten glida några pixlar inom en tagning (Arga Clownens pos3-i
// 801→777). Passningen är konstant per segment och kan inte ta en glidning inom ett klipp, så klippet flyttas lodrätt
// ruta för ruta på pixlarna (relingsKorrigering + flyttaRutor) innan det levereras: relingen hamnar på VILA:s rad, som
// dealerns ram lägger på bordsstandardens (TABLE_STANDARD.rail.row). Klippkontrollen (klippkontroll.mjs korrigeraKlipp)
// och omgor använder samma väg.
//
// Referensbilden korrigeras också innan en ny beställs (Jakob 7 nov 2026, Maud: sex bilder med relingen 27–98 px för
// lågt): bilden skalas lodrätt kring hjässan och flyttas lodrätt tills ankaret (relingen, eller fingertopparna när
// relingen saknas eller ligger fel mot kroppen) hamnar på bankens rad, och mäts sedan om med samma spärr
// (referensKorrigering, korrigeraReferensbild; dealer.mjs referensbild installerar den i fabriken).
import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { FIT_DEAD_ZONE, keyAlpha, measureFrame, median, scaleBetween } from '../../../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { TABLE_STANDARD } from '../../../../../packages/presentation/contracts/table-standard.mjs';
import { run } from './util.mjs';

/**
 * Filmbankens bordskant (rad i 1080×1920) när bankens VILA-bild inte går att mäta: PAOW, relingsbandets överkant i
 * bankens VILA.png och i ruta 0 i block_01 (737; den ljusaste raden i bandet är 740). Vera mäter 737 och Orbit 738.
 * Värdet hör till bordsstandarden (table-standard.mjs TABLE_STANDARD.rail).
 */
export const FILMBANK_BORDSKANT = TABLE_STANDARD.rail.row;
/**
 * Toleransen för bordskanten mot filmbanken, i källpixlar. Granskningen föreslog ± 4: dealrar med rätt bild ligger på
 * 740 i alla block, och fyra pixlar är under passningens dödzon (FIT_DEAD_ZONE 6 px). En vidare tolerans släpper igenom
 * en bild som blocken sedan förstärker; en ny bild kostar bara 6–8 credits, så hellre fler omförsök.
 */
export const BORDSKANT_TOLERANS = 4;
/**
 * Skons nedre ände mäts grövre (en mörk fläck, inte en rad): tolerans 16 px. Går den inte att mäta prövas bara relingen.
 * Godkända dealrar ligger 7 px (Vera) och 10 px (Orbit) från filmbankens 794 (snabb-redo 2026-11-06), så 8 px stoppade
 * en bra dealer; de felaktiga ligger långt utanför (Arga Clownen +96, Kevin V3 +40).
 * 794 är skoAnde (lägsta raden med minst tre mörka pixlar i x 840–1000) i bankens pose_references/VILA.png (sha256
 * 2c33b85c…, mätt igen 2026-11-07), och kedjan mäter den ur bilden vid varje körning (filmbankensLage), så talet här är
 * bara en upplysning. Registrets rad 768 (filmed-profiles/registry.mjs SHOE) är en annan punkt på skon: ändplattan,
 * inte skons nedre ände.
 */
export const SKO_TOLERANS = 16;
/** En reling finns när kolumnens ljusaste rad (glidande medel över 3 rader) är minst så här mycket ljusare (G, 0–255) än dess median. */
export const RELING_MIN = 12;
/**
 * Två relingsband vars toppar skiljer sig högst så här mycket (G) är lika starka, och då väljs det vars överkant ligger
 * närmast den väntade raden. measureFrame tar den ljusaste raden, som slog om mellan två nästan lika starka band av
 * kodningen ensam (filmbankens VILA.png 740, ruta 0 i block_01 707, toppar 211,5 och 210,5).
 */
export const RELING_LIKA = 3;
/** Referensbilder per dealer: den första och fem omförsök (högst 6 × 8 = 48 credits, förväntat 6 per bild). */
export const REFERENS_FORSOK = 6;
/** Större rest än så här är inte en förskjuten dealer utan en felmätning: ingen ram läggs då på. */
export const REST_MAX = 120;

const W = 1080, H = 1920;
const SKO = { x0: 840, x1: 1000, y0: 600, y1: 1000 };
const HAND = { x0: 300, x1: 780, y1: 1400 };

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

/**
 * Fingertopparna: lägsta raden (y < 1400) med minst tre nycklade pixlar (spelets nyckel, alfa > 0,5) i handkolumnerna
 * x 300–780. Kroppens koordinat för inramningen när relingen saknas eller ligger fel mot kroppen (referensbildens
 * korrigering): bankens VILA 842, Mauds bilder 877–941 (2026-11-07). null utan förgrund i kolumnerna.
 */
export function fingrarAv(rgb, w = W, h = H) {
  for (let y = Math.min(h, HAND.y1) - 1; y >= 0; y--) {
    let n = 0;
    for (let x = HAND.x0; x < Math.min(w, HAND.x1); x++) {
      const p = (y * w + x) * 3;
      if (keyAlpha(rgb[p], rgb[p + 1], rgb[p + 2]) > 0.5 && ++n >= 3) return y;
    }
  }
  return null;
}

/** En bild eller en videoruta → RGB 1080×1920. */
async function rgbOf(ctx, file, frame = null) {
  const vf = [...(frame === null ? [] : [`select=eq(n\\,${frame})`]), `scale=${W}:${H}:flags=area`];
  const { stdout } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', vf.join(','), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { binary: true, maxBuffer: 64 << 20 });
  if (stdout.length !== W * H * 3) throw new Error(`${file}: väntade ${W}x${H} RGB, fick ${stdout.length} byte`);
  return stdout;
}

/** Relingens sökfönster i källpixlar (samma som measureFrame: 31–52 % av höjden; kolumnen 1,9 % in och 12 % bred). */
export const RELING_FONSTER = Object.freeze({ y0: Math.round(H * 0.31), y1: Math.round(H * 0.52), sx: Math.round(W * 0.019), sw: Math.round(W * 0.12) });

/**
 * Bordskanten (relingen) i en ruta, mätt med bandets överkant i stället för den ljusaste raden. Vänster sidokolumns medel-G
 * per rad (bara grönskärmens pixlar). Ett band är rader vars glidande medel (3 rader) ligger över halva den starkaste
 * toppens höjd över medianen, och bandets överkant är dess första rad som själv når halva bandets topp. Bland band vars
 * topp ligger högst RELING_LIKA under den starkaste väljs det vars överkant ligger närmast `nara` (filmbankens rad, eller
 * VILA:s). Så ger samma bild alltid samma rad: den ljusaste raden slog om inom ett brett band (Arga Clownen 804 och 814 i
 * samma läge) och mellan två nästan lika starka band (filmbankens 707 och 740), medan överkanten ligger stilla (737 i
 * filmbankens VILA och i ruta 0 i block_01, 801 i clownens VILA).
 * rgb är rader forsta … forsta + (rgb.length / 3w) − 1 ur en bild som är w bred (hela rutan, eller ett utsnitt som täcker
 * fönstret). Svarar { y (null utan band), styrka, band: [första, sista] | null, lika (antal lika starka band) }.
 */
export function relingAv(rgb, { w = W, forsta = 0, nara = FILMBANK_BORDSKANT } = {}) {
  const { y0, y1 } = RELING_FONSTER;
  const sx = Math.round(w * 0.019), sw = Math.round(w * 0.12), rader = rgb.length / (3 * w);
  if (forsta > y0 - 2 || forsta + rader < y1 + 2) throw new Error(`relingAv: rader ${forsta}–${forsta + rader - 1} täcker inte fönstret ${y0 - 2}–${y1 + 1}`);
  // Bara vänster sidokolumn: i den högra ligger kortskon (genomskinlig, alltså grön i nyckeln) och relingens perspektiv,
  // som gav filmbankens andra band kring 707 och Arga Clownens pos7 ett band på 763 i stället för 789. Och bara
  // grönskärmens pixlar (spelets nyckel tar bort dem): ett vitt kort eller en hand i kolumnen ger annars ett ljust band där
  // ingen reling finns (Arga Clownens pos1). En rad med under hälften grönt är okänd.
  const side = new Float64Array(y1 + 2).fill(NaN);
  for (let y = y0 - 2; y < y1 + 2; y++) {
    let sum = 0, n = 0; const rad = (y - forsta) * w;
    for (let x = sx; x < sx + sw; x++) {
      const p = (rad + x) * 3;
      if (keyAlpha(rgb[p], rgb[p + 1], rgb[p + 2]) <= 0.5) { sum += rgb[p + 1]; n++; }
    }
    if (n >= sw / 2) side[y] = sum / n;
  }
  const med = median(Array.from(side.subarray(y0, y1)));
  const v = new Float64Array(y1).fill(NaN);
  let basta = -Infinity;
  for (let y = y0; y < y1; y++) { v[y] = (side[y - 1] + side[y] + side[y + 1]) / 3; if (Number.isFinite(v[y])) basta = Math.max(basta, v[y]); }
  if (!(basta - med >= RELING_MIN)) return { y: null, styrka: Number.isFinite(basta - med) ? Math.round(basta - med) : null, band: null, lika: 0 };
  // Ett band är rader över halva den starkaste toppens höjd; dess överkant är första raden som själv når halva bandets topp.
  const halv = (basta - med) / 2, band = [];
  let cur = null;
  for (let y = y0; y < y1; y++) {
    if (v[y] - med >= halv) { if (!cur) { cur = { start: y, slut: y, topp: v[y] }; band.push(cur); } cur.slut = y; cur.topp = Math.max(cur.topp, v[y]); }
    else cur = null;
  }
  const lika = band.filter(b => b.topp >= basta - RELING_LIKA).map(b => {
    let overkant = b.start;
    for (let y = b.start - 1; y <= b.slut; y++) if (side[y] - med >= (b.topp - med) / 2) { overkant = y; break; }
    return { ...b, overkant };
  });
  const vald = lika.sort((a, b) => Math.abs(a.overkant - nara) - Math.abs(b.overkant - nara) || b.topp - a.topp)[0];
  return { y: vald.overkant, styrka: Math.round(vald.topp - med), band: [vald.start, vald.slut], lika: lika.length };
}

/** Mått i en ruta: bordskant (relingsbandets överkant, null utan tydlig reling), hjässa, kroppens snitt, fingertopparna och skons ände. */
export function inramningAv(rgb, { nara = FILMBANK_BORDSKANT } = {}) {
  const m = measureFrame(rgb, W, H), r = relingAv(rgb, { nara });
  return { bordskant: r.y, relingStyrka: r.styrka, hjassa: m.crown, snitt: m.ok ? m.cut : null, fingrar: fingrarAv(rgb), sko: skoAnde(rgb) };
}

/**
 * Bankens relingsrad (bankparameter): plan.json reling.rad när banken anger den, annars FILMBANK_BORDSKANT (paow-v1 saknar
 * fältet). Standard 2 (astrid2-v1, 2026-11-07) har en grön reling som nycklas bort i spelet; relingAv mäter den ändå,
 * eftersom bandet är ljusare grönt än duken (styrka 16–20 mot RELING_MIN 12): överkant 737 i VILA och 737–738 i varje
 * 4:e ruta i alla fem block, samma rad som PAOW. Raden är alltså densamma, men en framtida bank (helkroppsinspelningen)
 * kan ange sin egen här utan att PAOW:s beteende ändras.
 */
export async function bankensRelingsrad(ctx) {
  const plan = await readFile(join(ctx.roots.bank, 'plan.json'), 'utf8').then(JSON.parse, () => null);
  const rad = plan?.reling?.rad;
  return Number.isInteger(rad) && rad > RELING_FONSTER.y0 && rad < RELING_FONSTER.y1 ? rad : FILMBANK_BORDSKANT;
}

/** Filmbankens läge: bankens VILA-bild (pose_references/VILA.png) när den går att mäta, annars bankens relingsrad. */
export async function filmbankensLage(ctx) {
  const file = join(ctx.roots.bank, 'pose_references', 'VILA.png'), rad = await bankensRelingsrad(ctx);
  const namn = rad === FILMBANK_BORDSKANT ? 'FILMBANK_BORDSKANT' : 'bankens plan.json reling.rad';
  if (!existsSync(file)) return { bordskant: rad, sko: null, kalla: `${namn} (bankens VILA.png saknas)` };
  const m = inramningAv(await rgbOf(ctx, file), { nara: rad });
  const ok = m.bordskant !== null && Math.abs(m.bordskant - rad) <= BORDSKANT_TOLERANS;
  return { bordskant: ok ? m.bordskant : rad, sko: m.sko, hjassa: ok ? m.hjassa ?? null : null, fingrar: ok ? m.fingrar : null, kalla: ok ? 'pose_references/VILA.png' : `${namn} (bankens VILA.png mätte ${m.bordskant ?? 'ingen reling'})` };
}

/**
 * Jämför uppmätta rutor med filmbanken. rutor: [{ruta, ...inramningAv}]. Rest = bordskant − bankens (positiv: dealern
 * ligger lägre än filmbanken). Underkänt när en ruta saknar reling, när någon ruta ligger utanför toleransen, när
 * relingen vandrar mer än toleransen mellan rutorna, eller när skon (mätt i både banken och rutan) ligger utanför sin.
 * skoBaraAndar: skon prövas bara i första och sista rutan (ett klipp med en giv: mitt i given når ärmen skons ruta och läses
 * som skons ände, Empas godkända pos7-iv och pos7 835 och 861 mot 794 ± 16; i ändarna sitter dealern i VILA eller REDO).
 */
export function bedomInramning(rutor, bank, { tolerans = BORDSKANT_TOLERANS, skoTolerans = SKO_TOLERANS, skoBaraAndar = false } = {}) {
  const fel = [];
  const rails = rutor.map(r => r.bordskant);
  if (rails.some(v => v === null)) fel.push('ingen tydlig reling i någon ruta');
  const matta = rails.filter(v => v !== null);
  const rester = matta.map(v => v - bank.bordskant);
  const rest = rester.length ? Math.round(rester.sort((a, b) => a - b)[Math.floor((rester.length - 1) / 2)]) : null;
  if (rester.some(v => Math.abs(v) > tolerans)) fel.push(`bordskanten ${matta.join('/')} mot filmbankens ${bank.bordskant} ± ${tolerans}`);
  const vandring = matta.length ? Math.max(...matta) - Math.min(...matta) : 0;
  if (vandring > tolerans) fel.push(`relingen vandrar ${vandring} px mellan rutorna (högst ${tolerans})`);
  const skor = bank.sko ? (skoBaraAndar ? [...new Set([rutor[0], rutor.at(-1)])] : rutor).map(r => r?.sko).filter(Boolean) : [];
  const skoRest = skor.length ? Math.round(Math.max(...skor.map(s => Math.abs(s.y - bank.sko.y)))) : null;
  if (skoRest !== null && skoRest > skoTolerans) fel.push(`skons ände ${skor.map(s => s.y).join('/')} mot filmbankens ${bank.sko.y} ± ${skoTolerans}`);
  return { godkand: fel.length === 0, rest, vandring, skoRest, fel, bank: { bordskant: bank.bordskant, sko: bank.sko?.y ?? null },
    rutor: rutor.map(({ ruta, bordskant, relingStyrka, hjassa, snitt, fingrar, sko }) => ({ ...(ruta === undefined ? {} : { ruta }), bordskant, relingStyrka, hjassa, snitt, fingrar: fingrar ?? null, sko: sko?.y ?? null })) };
}

/** Referensbilden mot filmbanken (en bild). Relingen söks närmast filmbankens rad. */
export async function matBild(ctx, file, bank) {
  return bedomInramning([inramningAv(await rgbOf(ctx, file), { nara: bank.bordskant })], bank);
}

/** Ett klipp mot filmbanken: första, mittersta och sista rutan (relingen får inte vandra mellan dem). */
export async function matKlipp(ctx, file, frames, bank, opts) {
  const at = [...new Set([0, Math.floor((frames - 1) / 2), frames - 1])];
  const rutor = [];
  for (const ruta of at) rutor.push({ ruta, ...inramningAv(await rgbOf(ctx, file, ruta), { nara: bank.bordskant }) });
  return bedomInramning(rutor, bank, opts);
}

/**
 * Om dealerns ram ska vara identitet: när VILA eller referensbilden har klarat spärren mot filmbanken. Grundloopen är
 * låst mot VILA (första och sista ruta), så en uppmätt rest är då ett mätfel (ett relingsomslag), och en ram efter den
 * skulle flytta hela dealern (33 px och mer). delsteg är 05-dealer/delsteg.json; referensbildens sista försök är den
 * bild som blocken gjordes på. Svarar med skälet (text) eller null.
 */
export function ramIdentitetSkal(delsteg, vilaInramning = null) {
  if (vilaInramning?.godkand) return 'VILA klarar spärren mot filmbanken';
  if (delsteg?.referensbild?.forsok?.some(r => r?.korrigering?.godkand && r.korrigering.sha256)) return 'den korrigerade referensbilden klarade spärren mot filmbanken';
  if (delsteg?.referensbild?.forsok?.at(-1)?.inramning?.godkand) return 'referensbilden klarade spärren mot filmbanken';
  return null;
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

// --- Korrigeringen: glidning och förskjutning inom taket flyttas bort på pixlarna --------------------------------------

/**
 * Högsta lodräta korrigering i källpixlar (i 1920 rader). Clownens glidande klipp låg 15–24 px från VILA (pos7-iv 800→785,
 * pos3-i 801→777, pos4-i 777 mot 801). Längre än så är inte en glidning utan en annan inramning, och det nekas som förut.
 */
export const KORRIGERING_TAK = 24;
/** Skalan mot VILA får avvika högst så här mycket (passningens dödzon, FIT_DEAD_ZONE.scale, #974/#997); mer nekas. */
export const SKALA_GRANS = FIT_DEAD_ZONE.scale;

/**
 * Kroppens mått i en ruta (spelets measureFrame) med relingen ur relingAv, så att hjässa→reling mäts mot bandets överkant
 * och inte mot den ljusaste raden som slår om. null när ingen dealer syns.
 */
export function kroppAv(rgb, { nara = FILMBANK_BORDSKANT } = {}) {
  const m = measureFrame(rgb, W, H);
  if (!m.ok || !(m.headWidth > 0)) return null;
  const rail = relingAv(rgb, { nara }).y;
  return { ...m, rail, crownToRail: rail === null ? null : rail - m.crown, axlar: kroppsbredd(rgb, m.crown + AXEL_RAD) };
}

// ---- Klippens ändar mot sin pose, efter spelets passning (klippkontroll v4, Empa 2026-11-07) ------------------------
// Spelet passar varje klipp mot grundloopen (passning.mjs, packages/presentation clip-fit-measure.mjs): skalan
// (scaleBetween) och förskjutningen mäts i klippets VILA-ände (VILA först: i starten, annars i slutet), är konstanta i
// klippet och blir identitet inom dödzonen (FIT_DEAD_ZONE, 2,5 %); utanför PASSNING_SKALA (0,95–1,05) blir klippet omätt
// och spelas utan passning. Kontrollen räknar därför med den passningen och mäter det den inte kan rätta: avvikelsen som
// blir kvar i klippets ändar (restavvikelsen) mot den pose klippet ska ha där, och en passning som spelet inte tar.
// Empas klipp i spelet (scoutgaming-recovery/2026-11-07/ny-dealer/empa/spel/README.md): inga storleks- eller lägeshopp
// vid klippbytena, huvudet på samma plats ± 5 px (i en scen på 1080 rader, 9 källpixlar). Axelbredden mäter armarnas och
// armbågarnas läge (Empas VILA har armbågarna utåt; kroppens bredd 200–330 px under hjässan avviker 2–20 % i ändar som
// ser rätt ut i spelet) och står bara som upplysning.
/** Axlarnas rad, i källpixlar under hjässan (Empas granskning: huvudet 130 px under, axlarna 330 px under). Upplysning. */
export const AXEL_RAD = 330;
/** Skalan som spelets passning godtar (passning.mjs PASSNING_GRANS.skala); utanför blir klippet omätt i spelet. */
export const PASSNING_SKALA = Object.freeze([0.95, 1.05]);
/**
 * Hjässans rad över relingen efter passningen, i källpixlar: högst 10. Empas klipp som ser rätt ut i spelet har högst 9
 * (pos6-iv och pos6-v slut, flip start), vilket är 5 px i spelets scen på 1080 rader.
 */
export const HJASSA_GRANS = 10;
/**
 * Kroppens bredd vid en rad: dealerns längsta förgrundssträcka (spelets nyckel, alfa > 0,5; glapp högst 3 px) i bildens
 * mitt (18,5–81,5 % av bredden, som measureFrame), i medel över raden ± 5. null utanför bilden.
 */
export function kroppsbredd(rgb, rad, { w = W, h = H } = {}) {
  if (!Number.isFinite(rad) || rad - 5 < 0 || rad + 5 >= h) return null;
  const xa = Math.round(w * 0.185), xb = Math.round(w * 0.815);
  let summa = 0;
  for (let y = rad - 5; y <= rad + 5; y++) {
    let basta = 0, a = -1, glapp = 0;
    for (let x = xa; x <= xb; x++) {
      const p = (y * w + x) * 3;
      if (keyAlpha(rgb[p], rgb[p + 1], rgb[p + 2]) > 0.5) { if (a < 0) a = x; glapp = 0; basta = Math.max(basta, x - a); } else if (a >= 0 && ++glapp > 3) { a = -1; glapp = 0; }
    }
    summa += basta;
  }
  return Math.round(summa / 11 * 10) / 10;
}
/**
 * Spelets passning för ett klipp, ur kroppsmåtten i dess VILA-ände mot VILA (grundloopens första ruta): { matt (scaleBetween),
 * skala (den som spelet sätter: 1 inom dödzonen), omatt (utanför PASSNING_SKALA: spelet passar inte klippet) }, eller
 * identitet när ingen VILA-ände är mätt (REDO→REDO: spelet lånar ett syskons, som kontrollen inte ser).
 */
export function passningSkala(vila, k, { dodzon = FIT_DEAD_ZONE.scale, grans = PASSNING_SKALA } = {}) {
  const s = vila && k ? scaleBetween(vila, k).scale : NaN;
  if (!Number.isFinite(s)) return { matt: null, skala: 1, omatt: false };
  const omatt = s < grans[0] || s > grans[1];
  return { matt: Math.round(s * 10000) / 10000, skala: omatt || Math.abs(s - 1) < dodzon ? 1 : Math.round(s * 10000) / 10000, omatt };
}
/**
 * En klippände mot den pose klippet ska ha där (VILA eller REDO; ref = posens kroppAv, k = ändens), efter spelets passning
 * med skalan `skala` (passningSkala; ankaret är relingen, så hjässans rad mäts över relingen). Fälls när hjässa→reling
 * avviker mer än 2,5 % eller (i VILA) hjässans rad mer än HJASSA_GRANS px. Svarar { pose, skala (scaleBetween före
 * passningen), passning, hjassaReling, axlar (upplysning), hjassaPx (positiv = lägre), avvikelse, fel: [text] } eller null.
 */
export function andeMot(ref, k, pose, { skala: passning = 1, skalaGrans = SKALA_GRANS, hjassaGrans = HJASSA_GRANS } = {}) {
  if (!ref || !k) return null;
  const r4 = v => Math.round(v * 10000) / 10000;
  const s = scaleBetween(ref, k).scale, c2r = k.crownToRail > 0 ? k.crownToRail * passning : null;
  const h = ref.crownToRail > 0 && c2r ? ref.crownToRail / c2r : null;
  const ax = ref.axlar > 0 && k.axlar > 0 ? (k.axlar * passning) / ref.axlar : null;
  const dy = ref.crownToRail > 0 && c2r ? Math.round(ref.crownToRail - c2r) : Number.isFinite(k.crown) && Number.isFinite(ref.crown) ? k.crown - ref.crown : null;
  const vila = pose === 'VILA', fel = [];
  if (h !== null && Math.abs(h - 1) > skalaGrans) fel.push(`hjässa→reling ${r4(h)} efter passningen (högst ± ${r1p(skalaGrans)} %)`);
  if (vila && dy !== null && Math.abs(dy) > hjassaGrans) fel.push(`hjässan ${Math.abs(dy)} px ${dy > 0 ? 'lägre' : 'högre'} efter passningen (högst ${hjassaGrans})`);
  return { pose, skala: Number.isFinite(s) ? r4(s) : null, passning: r4(passning), ...(h === null ? {} : { hjassaReling: r4(h) }), ...(ax === null ? {} : { axlar: r4(ax) }),
    ...(dy === null ? {} : { hjassaPx: dy }), avvikelse: r4(h === null ? 0 : Math.abs(h - 1)), fel };
}
const r1p = v => String(Math.round(v * 1000) / 10).replace('.', ',');
/** En bild (eller en videoruta) → kroppAv. */
export async function kroppIBild(ctx, file, { frame = null, nara = FILMBANK_BORDSKANT } = {}) {
  return kroppAv(await rgbOf(ctx, file, frame), { nara });
}

/**
 * Skalan mellan rutor och referenserna (VILA och REDO). Per ruta och referens två mått: spelets scaleBetween (median av
 * hjässa→reling, huvudbredd och huvudhöjd, det passningen ser) och hjässa→reling ensamt (hur högt dealern når över
 * bordet, det ögat ser vid ett klippbyte). Avvikelsen är den större av de två; den referens och ruta som ligger närmast
 * räknas. Hjässa→reling är med eftersom huvudmåtten ensamma bär brus: ett huvud som vrids mot skon gör huvudbredden smalare
 * (kvoten 1,05–1,07) och kan dra medianen till 1 trots att hela dealern är 5 % för stor (Empas block_03 ruta 59 och
 * 131, hjässa→reling 626 och 631 mot VILA:s 595). I VILA och REDO ligger hjässa→reling stilla: filmbankens PAOW 583–587,
 * Vera, Robot och Empas övriga block högst 1,8 % från sina referenser. Svarar { skala (scaleBetween), avvikelse,
 * hjassaReling (referensens hjässa→reling / rutans, när båda har en reling), rutor } eller null när inget gick att mäta.
 */
export function skalaMot(referenser, kroppar) {
  const r4 = v => Math.round(v * 10000) / 10000;
  let basta = null, rutor = 0;
  for (const k of kroppar) {
    if (!k) continue;
    rutor++;
    for (const ref of referenser) {
      if (!ref) continue;
      const s = scaleBetween(ref, k).scale;
      if (!Number.isFinite(s)) continue;
      const h = ref.crownToRail > 0 && k.crownToRail > 0 ? ref.crownToRail / k.crownToRail : null;
      const avvikelse = Math.max(Math.abs(s - 1), h === null ? 0 : Math.abs(h - 1));
      if (!basta || avvikelse < basta.avvikelse) basta = { s, h, avvikelse };
    }
  }
  return basta ? { skala: r4(basta.s), avvikelse: r4(basta.avvikelse), ...(basta.h === null ? {} : { hjassaReling: r4(basta.h) }), rutor } : null;
}

/**
 * En mätpunkt utan bordskant mitt i klippet fylls linjärt mellan grannpunkterna, när båda grannarna är mätta och ligger
 * högst `tolerans` px isär: en hand eller arm över vänster sidokolumn under en giv döljer bandet i en enstaka punkt (Empas
 * omgjorda pos6-iv ruta 12, grannarna 8 och 16 på 738). Två punkter i rad utan band, en första eller sista punkt utan band
 * och grannar som skiljer sig mer fylls inte: där vet ingen var bordskanten låg. reling: [{ruta, y}] (y null utan band).
 * Svarar { reling (fyllda punkter med fylld: true), fyllda: [ruta], saknas: [ruta] }.
 */
export function fyllReling(reling, { tolerans = BORDSKANT_TOLERANS } = {}) {
  const fyllda = [], saknas = [];
  const ut = reling.map((r, i) => {
    if (r.y !== null) return r;
    const a = reling[i - 1], b = reling[i + 1];
    if (a && b && a.y !== null && b.y !== null && Math.abs(a.y - b.y) <= tolerans) {
      fyllda.push(r.ruta);
      return { ruta: r.ruta, y: Math.round(a.y + (b.y - a.y) * (r.ruta - a.ruta) / (b.ruta - a.ruta)), fylld: true };
    }
    saknas.push(r.ruta);
    return r;
  });
  return { reling: ut, fyllda, saknas };
}

/**
 * Den lodräta korrigeringen ruta för ruta ur relingsmätningen. reling: [{ruta, y}] (var GLID_STEG:e ruta, y null utan
 * band), mal: raden relingen ska ligga på (VILA:s), rutor: klippets antal rutor. Förskjutningen d = mal − y (positiv:
 * flytta ned) jämnas med median över tre mätpunkter (en felläst punkt flyttar inga pixlar) och interpoleras linjärt
 * mellan punkterna. Svarar:
 *   { atgard: 'ingen' }                   alla punkter inom toleransen mot mal och spännvidden inom toleransen,
 *   { atgard: 'nekad', orsak }            en punkt utan reling som inte går att fylla (fyllReling), eller någon punkt
 *                                         längre från mal än taket,
 *   { atgard: 'flytta', ty, min, max }    ty: heltal per ruta (källpixlar, positiv = nedåt).
 */
export function relingsKorrigering(rad, mal, rutor, { tolerans = BORDSKANT_TOLERANS, tak = KORRIGERING_TAK } = {}) {
  if (!Number.isFinite(mal) || !rad.length) return { atgard: 'nekad', orsak: 'ingen reling att korrigera mot' };
  const { reling, saknas } = fyllReling(rad, { tolerans });
  if (saknas.length) return { atgard: 'nekad', orsak: `ingen bordskant i ruta ${saknas.slice(0, 6).join(', ')}${saknas.length > 6 ? ' …' : ''}` };
  const d = reling.map(r => mal - r.y), ys = reling.map(r => r.y);
  const langst = Math.max(...d.map(Math.abs)), spann = Math.max(...ys) - Math.min(...ys);
  if (langst <= tolerans && spann <= tolerans) return { atgard: 'ingen' };
  if (langst > tak) return { atgard: 'nekad', orsak: `bordskanten ligger upp till ${langst} px från VILA:s ${mal} (högst ${tak} korrigeras)` };
  const jamn = d.map((v, i) => (i === 0 || i === d.length - 1 ? v : median([d[i - 1], v, d[i + 1]])));
  const punkter = reling.map((r, i) => [r.ruta, jamn[i]]);
  const ty = new Array(rutor);
  for (let f = 0; f < rutor; f++) {
    let j = 0;
    while (j < punkter.length - 1 && punkter[j + 1][0] <= f) j++;
    const [a, va] = punkter[j], [b, vb] = punkter[Math.min(j + 1, punkter.length - 1)];
    ty[f] = Math.round(b > a && f > a ? va + (vb - va) * Math.min(1, (f - a) / (b - a)) : va);
  }
  return { atgard: 'flytta', ty, min: Math.min(...ty), max: Math.max(...ty) };
}

/**
 * ffmpeg-uttrycket för crop:s y (utvärderas per ruta, n = rutans nummer) i en bild som fått `marg` rader på båda sidor:
 * marg − ty(n), skrivet som ty(0) och ett steg per ruta där förskjutningen ändras.
 */
export function cropUttryck(ty, marg) {
  const delar = [String(ty[0])];
  for (let f = 1; f < ty.length; f++) {
    const steg = ty[f] - ty[f - 1];
    if (steg) delar.push(`${steg > 0 ? '+' : '-'}gte(n,${f})*${Math.abs(steg)}`);
  }
  return `${marg}-(${delar.join('')})`;
}

/**
 * Flyttar varje ruta ty[n] rader (positiv = nedåt) och kodar som kedjans övriga klipp (samma rutantal och fps, H.264
 * yuv420p crf 16, -bf 0, utan ljud). Raderna som blir över fylls med kantens egna rader (grönskärmen ovanför huvudet,
 * bordets gröna nedtill), så ingen ny färg kommer in. Bara lodrätt: relingen ger ingen vågrät referens.
 */
export async function flyttaRutor(ctx, fil, ut, ty) {
  const marg = 2 * Math.ceil((Math.max(...ty.map(Math.abs)) + 2) / 2);
  const vf = [`format=gbrp`, `pad=${W}:${H + 2 * marg}:0:${marg}`, `fillborders=top=${marg}:bottom=${marg}:mode=smear`,
    `crop=${W}:${H}:0:'${cropUttryck(ty, marg)}':exact=1`, `format=yuv420p`].join(',');
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', fil, '-vf', vf, '-frames:v', String(ty.length),
    '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', '-movflags', '+faststart', ut]);
  return ut;
}

// --- Referensbildens korrigering: skala och flytt till bankens inramning (korrigera i stället för att neka) -------------
// Mauds sex bilder (Standard 2, 2026-11-07) hade huvudet nära bankens rad (hjässa 136–180 mot 166) men relingen och skon
// 27–98 px för lågt: modellen ritade figuren 4–11 % för lång. En ny bild kostar 7 credits och träffar inte bättre, så bilden
// skalas om lodrätt kring hjässan tills hjässa→ankare blir bankens och flyttas lodrätt tills ankaret ligger på bankens rad.
// Ankaret är relingen, eller fingertopparna (kroppens koordinat, Jakob 7 nov) när relingen saknas eller när relingens
// skala avviker mer än 2 % från fingertopparnas (då ligger relingen fel mot kroppen och mäts inte som ankare).
// Bara lodrätt, även skalan: bordet ritas vågrätt på bankens plats (relingens vänstra ände x 100–112 mot VILA:s 108, skons
// x 852–869 mot 852 i alla sex), och en likformig skala drog relingen ut ur relingAv:s sidokolumn (x 21–150; bordskanten
// försvann i tre av fem bilder) och skon in mot mitten (skons ände 765–776 mot 794 ± 16). Dealern blir 0–15 % lägre i
// förhållande till sin bredd; Mauds bästa bild (nr 3) 4,7 %.

/** Skalan som referensbildens korrigering tar (bankens hjässa→ankare / bildens); utanför: ingen korrigering. */
export const REFERENS_SKALA = Object.freeze([0.85, 1.15]);
/** Längsta lodräta flytt i referensbildens korrigering, i källpixlar; längre: ingen korrigering. */
export const REFERENS_FLYTT_MAX = 120;
/** Relingens skala får avvika så här mycket från fingertopparnas; mer: fingertopparna styr. */
export const ANKARE_AVVIKELSE = 0.02;
/** Fingertopparnas tolerans mot banken efter en korrigering utan mätbar reling (hjässan prövas med HJASSA_GRANS, 10 px). */
export const FINGER_TOLERANS = 6;

const dec = (v, n = 3) => String(Math.round(v * 10 ** n) / 10 ** n).replace('.', ',');
const tecken = v => `${v > 0 ? '+' : ''}${v}`;
const fin = Number.isFinite;

/**
 * Referensbildens korrigering ur mätvärdena (ren matematik). matt: bildens { bordskant, hjassa, fingrar } (inramningAv),
 * bank: filmbankens { bordskant, hjassa, fingrar } (filmbankensLage). Ankaret är relingen, utom när den saknas eller när
 * relingens skala (bankens hjässa→reling / bildens) avviker mer än ANKARE_AVVIKELSE från fingertopparnas (hjässa→fingrar):
 * då styr fingertopparna. Skalan görs lodrätt kring bildens hjässa och flytten lägger ankaret på bankens rad; utan hjässa
 * bara flytt (skala 1). Bara lodrätt (skalan också): bordet står redan vågrätt på bankens plats. Svarar
 *   { atgard: 'korrigera', ankare ('relingen' | 'fingertopparna'), skala, flytt (px, positiv = nedåt), kring (raden
 *     skalan görs kring), relingsSkala, fingerSkala (null när de inte går att räkna) }
 *   { atgard: 'nekad', orsak }   varken reling eller fingertoppar, skalan utanför REFERENS_SKALA, flytten över
 *                                REFERENS_FLYTT_MAX, eller inget att korrigera.
 * opts.ankare tvingar ankaret ('relingen' | 'fingertopparna'; nekad när det inte går att mäta): korrigeraReferensbild
 * prövar det andra ankaret när det första inte klarar efterkontrollen.
 */
export function referensKorrigering(matt, bank, { skalaGrans = REFERENS_SKALA, flyttMax = REFERENS_FLYTT_MAX, avvikelse = ANKARE_AVVIKELSE, ankare: tvingat = null } = {}) {
  const hj = fin(matt?.hjassa) && fin(bank?.hjassa);
  const reling = fin(matt?.bordskant) && fin(bank?.bordskant), fingrar = fin(matt?.fingrar) && fin(bank?.fingrar);
  const skalaMot = nyckel => (hj && matt[nyckel] > matt.hjassa && bank[nyckel] > bank.hjassa ? (bank[nyckel] - bank.hjassa) / (matt[nyckel] - matt.hjassa) : null);
  const sR = reling ? skalaMot('bordskant') : null, sF = fingrar ? skalaMot('fingrar') : null;
  const r4 = v => (v === null ? null : Math.round(v * 10000) / 10000);
  const ankare = tvingat ? ({ relingen: reling, fingertopparna: fingrar }[tvingat] ? tvingat : null)
    : reling && !(sR !== null && sF !== null && Math.abs(sR / sF - 1) > avvikelse) ? 'relingen' : fingrar ? 'fingertopparna' : null;
  if (!ankare) return { atgard: 'nekad', orsak: tvingat ? `${tvingat} går inte att mäta` : 'varken reling eller fingertoppar i bilden' };
  const nyckel = ankare === 'relingen' ? 'bordskant' : 'fingrar', namn = ankare === 'relingen' ? 'reling' : 'fingertoppar';
  const s = ankare === 'relingen' ? sR : sF, skala = s ?? 1;
  if (skala < skalaGrans[0] || skala > skalaGrans[1]) {
    return { atgard: 'nekad', ankare, orsak: `skalan ${dec(skala)} ligger utanför ${dec(skalaGrans[0], 2)}–${dec(skalaGrans[1], 2)} (hjässa→${namn} ${matt[nyckel] - matt.hjassa} px mot filmbankens ${bank[nyckel] - bank.hjassa})` };
  }
  const kring = s === null ? matt[nyckel] : matt.hjassa;
  const flytt = Math.round(bank[nyckel] - (kring + (matt[nyckel] - kring) * skala));
  if (Math.abs(flytt) > flyttMax) return { atgard: 'nekad', ankare, orsak: `flytten ${tecken(flytt)} px är längre än ${flyttMax} (ankare ${ankare})` };
  if (flytt === 0 && Math.abs(skala - 1) < 0.001) return { atgard: 'nekad', ankare, orsak: `hjässan och ${ankare} ligger redan på filmbankens rader (inget att korrigera)` };
  return { atgard: 'korrigera', ankare, skala: r4(skala), flytt, kring, relingsSkala: r4(sR), fingerSkala: r4(sF) };
}

/**
 * Bildens geometri efter korrigeringen i en ruta w × h: bilden skalas lodrätt till sh rader (bredden w behålls) och läggs
 * med översta raden på oy, så att raden `kring` (hjässan) flyttas `flytt` rader. topp/botten: tomma rader som fylls.
 */
export function korrigeringsGeometri({ skala, flytt, kring }, { w = W, h = H } = {}) {
  const sh = Math.round(h * skala), oy = Math.round(kring * (1 - sh / h) + flytt);
  return { w, h, sh, oy, topp: Math.max(0, oy), botten: Math.max(0, h - oy - sh) };
}

/** Bildens bakgrundsgrönt: medianen per kanal av kantpixlarna (översta och nedersta raden, vänstra och högra kolumnen). */
export function kantGront(rgb, w = W, h = H) {
  const k = [[], [], []], ta = p => { for (let c = 0; c < 3; c++) k[c].push(rgb[p * 3 + c]); };
  for (let x = 0; x < w; x++) { ta(x); ta((h - 1) * w + x); }
  for (let y = 1; y < h - 1; y++) { ta(y * w); ta(y * w + w - 1); }
  return k.map(v => Math.round(median(v)));
}

/**
 * ffmpeg-filtret för korrigeringen: skala lodrätt, lägg på en duk i bakgrundsgrönt (bg, [r, g, b]) och skär ut w × h.
 * Tomma rader ovanför och under bilden får bakgrundsgrönt.
 */
export function korrigeringsFilter(g, bg) {
  const M = 2 + Math.max(0, -g.oy, g.oy + g.sh - g.h);
  const farg = '0x' + bg.map(v => v.toString(16).padStart(2, '0')).join('');
  return [`scale=${g.w}:${g.sh}:flags=lanczos`, 'format=gbrp', `pad=${g.w}:${g.h + 2 * M}:0:${M + g.oy}:color=${farg}`, `crop=${g.w}:${g.h}:0:${M}`, 'format=rgb24'].join(',');
}

/**
 * Efterkontrollen av en korrigerad bild (en ruta ur inramningAv): bordskant ± 4 och sko ± 16 som spärren
 * (bedomInramning) när relingen går att mäta; annars hjässa ± HJASSA_GRANS och fingertoppar ± FINGER_TOLERANS mot banken
 * (och skon ± 16 när den går att mäta). Svarar bedomInramning:s svar med prov: 'relingen' | 'hjässan och fingertopparna'.
 */
export function bedomKorrigerad(rut, bank) {
  const b = bedomInramning([rut], bank);
  if (rut.bordskant !== null) return { ...b, prov: 'relingen' };
  const fel = b.fel.filter(t => !t.startsWith('ingen tydlig reling'));
  const prova = (namn, v, mal, tol) => {
    if (!fin(v) || !fin(mal)) fel.push(`ingen reling och ${namn} går inte att mäta`);
    else if (Math.abs(v - mal) > tol) fel.push(`${namn} ${v} mot filmbankens ${mal} ± ${tol}`);
  };
  prova('hjässan', rut.hjassa, bank.hjassa, HJASSA_GRANS);
  prova('fingertopparna', rut.fingrar, bank.fingrar, FINGER_TOLERANS);
  return { ...b, godkand: fel.length === 0, fel, prov: 'hjässan och fingertopparna' };
}

/**
 * Korrigerar en referensbild till filmbankens inramning: mäter (bordskant, hjässa, fingertoppar, sko), räknar ankare,
 * skala och flytt (referensKorrigering), skriver `ut` (PNG 1080 × 1920, måtten på fabrikens dealer_keyframe.png) och mäter
 * om (bedomKorrigerad). Klarar det valda ankaret inte efterkontrollen prövas det andra (korrigera i stället för att neka:
 * Mauds bild 5 styrdes av fingertopparna, relingens skala 0,868 mot fingertopparnas 0,888, och fick bordskant 750; med
 * relingen som ankare 737). Nyckelprovet görs av anroparen (dealer.mjs nyckelprov). Svarar { godkand, ankare, skala, flytt,
 * relingsSkala, fingerSkala, fore: {bordskant, hjassa, fingrar, sko}, inramning (efter), orsak (när inte godkänd),
 * provade: [{ankare, orsak}] (ankare som inte gick) }. Utan någon korrigering att pröva skrivs ingen fil.
 */
export async function korrigeraReferensbild(ctx, fil, ut, bank, opts = {}) {
  const rgb = await rgbOf(ctx, fil), m = inramningAv(rgb, { nara: bank.bordskant });
  const fore = { bordskant: m.bordskant, hjassa: m.hjassa ?? null, fingrar: m.fingrar, sko: m.sko?.y ?? null };
  const forsta = referensKorrigering(m, bank, opts), provade = [];
  const andra = forsta.ankare ? referensKorrigering(m, bank, { ...opts, ankare: forsta.ankare === 'relingen' ? 'fingertopparna' : 'relingen' }) : null;
  let svar = null;
  for (const plan of [forsta, andra].filter(Boolean)) {
    // Det andra ankaret som inte går att mäta är inget försök.
    if (plan.atgard !== 'korrigera') { if (plan === forsta || plan.ankare) provade.push({ ankare: plan.ankare ?? null, orsak: plan.orsak }); continue; }
    const vf = korrigeringsFilter(korrigeringsGeometri(plan), kantGront(rgb));
    await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', fil, '-vf', vf, '-frames:v', '1', '-pix_fmt', 'rgb24', ut]);
    const inramning = bedomKorrigerad(inramningAv(await rgbOf(ctx, ut), { nara: bank.bordskant }), bank);
    const { ankare, skala, flytt, relingsSkala, fingerSkala } = plan;
    svar = { godkand: inramning.godkand, ankare, skala, flytt, relingsSkala, fingerSkala, fore, inramning };
    if (inramning.godkand) return { ...svar, provade };
    provade.push({ ankare, orsak: `efter skala ${dec(skala)} och flytt ${tecken(flytt)} px (ankare ${ankare}): ${inramning.fel.join('; ')}` });
  }
  if (svar) await rm(ut, { force: true });
  return { ...(svar ?? {}), godkand: false, fore, orsak: provade.map(p => p.orsak).join('; ') || forsta.orsak, provade };
}

/** Referensbildens korrigering i en mening: "ankare relingen, skala 0,953, flytt +1 px → bordskant 737, sko 782, fingrar 845". */
export function referensKorrigeringText(k) {
  const r = k.inramning?.rutor?.[0] ?? {};
  return `ankare ${k.ankare}, skala ${dec(k.skala)}, flytt ${tecken(k.flytt)} px → bordskant ${r.bordskant ?? '–'}, sko ${r.sko ?? '–'}, fingrar ${r.fingrar ?? '–'}`;
}

/**
 * Försöken som prövas för korrigering när alla bilder är beställda: de som klarat nyckelprovet, minst |rest| (bordskanten
 * mot banken) först, försök utan uppmätt reling sist; lika: lägst nummer. forsok: delsteg.json referensbild.forsok.
 */
export function korrigeringsOrdning(forsok) {
  const rest = r => (fin(r?.inramning?.rest) ? Math.abs(r.inramning.rest) : Infinity);
  return (forsok ?? []).filter(r => r?.nyckelprov?.godkand).sort((a, b) => rest(a) - rest(b) || a.nr - b.nr);
}

export const _intern = { rgbOf };
