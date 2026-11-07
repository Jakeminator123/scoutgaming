// Klippkontrollen: varje levererat dealerklipp prövas för två fel som ingen annan kontroll i kedjan ser (snabb-redo
// 2026-11-06, Arga Clownens 41 klipp):
//   - bakgrunden: modellen har hittat på något annat än grönskärmen (röda draperier i alla åtta pos5- och pos6-klipp),
//   - glidningen: bildens bordskant vandrar inom klippet eller ligger fel mot VILA (pos3-i 801→777, pos7-iv 800→785),
//     så att dealern flyttar sig mot bordet och hoppar vid klippbyten.
// Gratis: ffmpeg avkodar och resten är ren pixelmätning (ingen modell, inget anrop). Ett klipp som faller ger dealersteget
// status delvis med en rad per klipp; kedjan stannar före klippkarta och import, och klippen görs om med steget omgor.
// Samma prov underkänner kandidater där kedjan väljer bland flera (grundloopen, varianterna, gesten och omgor).
// Till och från bord (scen/, 16:9) prövas anpassat (kontrolleraScenklipp: högra kantremsan och skalan i VILA-änden,
// ingen reling) och är frivilliga: ett underkänt par stoppar aldrig dealern (dealer.mjs).
//
// Korrigera före neka (Jakob 7 nov 2026: en lång tagning ska ge godkända klipp, inga byten av modell). korrigeraKlipp
// flyttar ett klipp vars bordskant glider eller ligger fel mot VILA, högst KORRIGERING_TAK (24) px, ruta för ruta på
// pixlarna så att relingen hamnar på VILA:s rad (inramning.mjs relingsKorrigering, flyttaRutor), och prövar det flyttade
// klippet med samma kontroll. Hårt nekade blir fortfarande: en smutsig grön kant (över 15 % icke-grönt), en skala mer än
// ± 2,5 % från VILA (passningens dödzon), en ruta utan bordskant och glid över taket. Passningen (passning.mjs) mäter
// sedan de flyttade bytes mot grundloopen, så hela serien får samma referens: VILA:s reling, som dealerns ram lägger på
// bordsstandardens rad.
//
// Skalan (version 3, Empa 2026-11-07) mäts i klippets första och sista ruta, där klippet skarvas mot nästa och dealern
// sitter i VILA eller REDO, och båda ändarna ska ligga inom 2,5 % (inramning.mjs skalaMot: spelets scaleBetween och
// hjässa→reling, mot VILA eller REDO). Version 2 tog den bästa av första, mittersta och sista rutan, och det släppte
// igenom ett block som växt: Empas block_03 (aleph2) har dealern 4–7 % större än VILA från ruta 21 (hjässa→reling
// 614–635 mot 595, relingen stilla på 737–739, huvudet 224 mot 202 px högt), men pos5-iv och pos5-i klarade sig på ruta 0
// (blockets nyckelbild, som är VILA) och pos6-i och pos6 på en huvudbredd som vridningen mot skon gjorde smalare. Givens
// lutning är inte orsaken: filmbankens egen block_03 mäter 1,000 i alla VILA- och REDO-rutor (hjässa→reling 583–587), och
// mittrutorna mäts inte längre (där vrids huvudet och huvudmåtten avviker upp till 5 % också hos Vera och Robot).
import { existsSync, readdirSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { keyAlpha } from '../../../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { FILMBANK_BORDSKANT, KORRIGERING_TAK, RELING_FONSTER, SKALA_GRANS, flyttaRutor, fyllReling, kroppAv, kroppIBild, relingAv, relingsKorrigering, skalaMot } from './inramning.mjs';
import { TILLBORD } from './tillbord.mjs';
import { copyInto, r1, run, sha256File } from './util.mjs';

/**
 * 2: skalan mot VILA (och REDO) prövas också. 3: skalan i båda ändarna (första och sista rutan) med hjässa→reling, inte den
 * bästa av tre rutor; en enstaka mätpunkt utan bordskant mellan två mätta fylls (fyllReling).
 */
export const KLIPPKONTROLL_VERSION = 3;
/** Korrigeringens version (relingsKorrigering och flyttaRutor). */
export const KORRIGERING_VERSION = 1;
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

/** Skalfelets text: avvikelsen, rutan (när den är känd), spelets skala och hjässa→reling. */
const skalaText = (skala, grans) => `skalan avviker ${r1(skala.avvikelse * 100)} % från VILA${Number.isInteger(skala.ruta) ? ` i ruta ${skala.ruta}` : ''} (${skala.skala}`
  + `${Number.isFinite(skala.hjassaReling) ? `, hjässa→reling ${skala.hjassaReling}` : ''}; högst ${r1(grans * 100)} %)`;

/**
 * Bedömningen ur mätningarna. bakgrund: andel per bildruta; reling: [{ruta, y}] (y null utan band; en enstaka punkt
 * mellan två mätta fylls, fyllReling); vila: VILA:s bordskant (null = prövas bara inom klippet); skala: den sämsta
 * änden ur skalaIKlipp, eller skalaMot (null = omätt, prövas inte). Svarar { godkand, fel: [text], bakgrundMaxPct,
 * bakgrundRuta, bakgrundRutorOver, reling: {min, max, spann, motVila, saknas, fyllda}, skala, rutor }.
 */
export function bedomKlipp({ bakgrund = [], reling: relingRa = [], vila = null, skala = null }, { bakgrundGrans = BAKGRUND_GRANS, glidGrans = GLID_GRANS, skalaGrans = SKALA_GRANS } = {}) {
  const fel = [];
  if (skala && skala.avvikelse > skalaGrans) fel.push(skalaText(skala, skalaGrans));
  let max = 0, maxRuta = null, over = 0;
  bakgrund.forEach((v, i) => { if (v > max) { max = v; maxRuta = i; } if (v > bakgrundGrans) over++; });
  if (max > bakgrundGrans) fel.push(`bakgrunden är inte grön: ${r1(max * 100)} % av kantremsorna i ruta ${maxRuta} (${over} av ${bakgrund.length} rutor över ${r1(bakgrundGrans * 100)} %)`);
  const { reling, fyllda, saknas } = fyllReling(relingRa, { tolerans: glidGrans });
  const matta = reling.filter(r => r.y !== null);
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
    reling: { min, max: mx, spann, motVila, vila, saknas: saknas.length, ...(fyllda.length ? { fyllda } : {}), matt: reling.length }, skala };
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

/**
 * Referensen för kontrollen och korrigeringen: { vila (VILA:s bordskant eller null), kroppar ([VILA, REDO] kroppAv för
 * skalan) }. REDO (dealern vid skon, <namn>_redo.png bredvid VILA) räknas när den finns, så att ett klipp som börjar och
 * slutar vid skon inte mäts mot VILA:s hållning. Sprids rakt in i kontrolleraKlipp och korrigeraKlipp.
 */
export async function vilaReferens(ctx, vilaPng, { nara = FILMBANK_BORDSKANT, redoPng = null } = {}) {
  if (!vilaPng || !existsSync(vilaPng)) return { vila: null, kroppar: [] };
  const vila = await vilaReling(ctx, vilaPng, { nara });
  const kropp = async file => { try { return await kroppIBild(ctx, file, { nara: vila ?? nara }); } catch { return null; } };
  const redo = redoPng ?? vilaPng.replace(/_vila\.png$/, '_redo.png');
  return { vila, kroppar: [await kropp(vilaPng), redo !== vilaPng && existsSync(redo) ? await kropp(redo) : null].filter(Boolean) };
}

/**
 * Skalan i ändarna ur kroppsmåtten i första och sista rutan ([{ruta, kropp}]): varje ände mot referenserna (skalaMot), och
 * den sämsta änden avgör. Svarar { skala, avvikelse, hjassaReling?, ruta (den sämsta änden), rutor (mätta ändar),
 * andar: [{ruta, skala, avvikelse, hjassaReling?}] } eller null när ingen ände gick att mäta.
 */
export function skalaIAndar(kroppar, andar) {
  const matta = andar.map(({ ruta, kropp }) => ({ ruta, s: skalaMot(kroppar, [kropp]) })).filter(a => a.s)
    .map(({ ruta, s: { rutor: _, ...s } }) => ({ ruta, ...s }));
  if (!matta.length) return null;
  const varst = matta.reduce((a, b) => (b.avvikelse > a.avvikelse ? b : a));
  return { ...varst, rutor: matta.length, andar: matta };
}

/** Skalan i klippets första och sista ruta mot referenserna (null utan referenser eller utan mätbar dealer). */
async function skalaIKlipp(ctx, file, rutor, kroppar, nara) {
  if (!kroppar?.length || !rutor) return null;
  if (rutor === 1) return skalaIAndar(kroppar, [{ ruta: 0, kropp: await kroppIBild(ctx, file, { nara }).catch(() => null) }]);
  // Ändarna i ett avkodningspass (full upplösning, som spelets mätning).
  const at = [0, rutor - 1], ruta = W * H * 3;
  const { stdout } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `select=${at.map(n => `eq(n\\,${n})`).join('+')},scale=${W}:${H}:flags=area`,
    '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { binary: true, maxBuffer: ruta * at.length + 1024 });
  return skalaIAndar(kroppar, at.slice(0, Math.floor(stdout.length / ruta)).map((n, i) => ({ ruta: n, kropp: kroppAv(stdout.subarray(i * ruta, (i + 1) * ruta), { nara }) })));
}

/** Mätningarna i ett klipp: bakgrunden per ruta, bordskanten var GLID_STEG:e ruta och skalan mot referenserna. */
async function matKlippet(ctx, file, { vila = null, kroppar = [] } = {}) {
  const nara = vila ?? FILMBANK_BORDSKANT;
  const bakgrund = await bakgrundPerRuta(ctx, file);
  const reling = await relingPerRuta(ctx, file, { nara });
  // Skalan är ett tillägg: går den inte att avkoda prövas den inte (bakgrunden och bordskanten avgör då ensamma).
  const skala = await skalaIKlipp(ctx, file, bakgrund.length, kroppar, nara).catch(() => null);
  return { bakgrund, reling, skala };
}

/** Ett klipp (mp4) eller en bild (png): mätt och bedömt. vila = VILA:s bordskant (null = bara inom klippet), kroppar = skalans referenser. */
export async function kontrolleraKlipp(ctx, file, { vila = null, kroppar = [], ...opts } = {}) {
  try {
    return { version: KLIPPKONTROLL_VERSION, ...bedomKlipp({ ...(await matKlippet(ctx, file, { vila, kroppar })), vila }, opts) };
  } catch (error) {
    return { version: KLIPPKONTROLL_VERSION, godkand: false, matfel: true, fel: [`gick inte att mäta: ${String(error?.message ?? error).slice(0, 160)}`] };
  }
}

/**
 * Korrigera före neka: mäter klippet, och när bordskanten glider eller ligger fel mot VILA (och inget annat fel finns)
 * flyttas det ruta för ruta på pixlarna så att relingen hamnar på VILA:s rad (utan VILA: bordsstandardens), högst `tak`
 * px. Det flyttade klippet prövas med samma kontroll och ersätter filen bara när det klarar den; originalet sparas då i
 * `original` (första gången). Svarar raden { fil, status: oforandrad | korrigerad | nekad, px?: {min, max}, orsak?,
 * fore?: relingen före, kontroll (efter), sha256Fore, sha256, vila, version }. Ett fel i omkodningen ger nekad, aldrig ett stopp.
 */
export async function korrigeraKlipp(ctx, fil, { vila = null, kroppar = [], original = null, tak = KORRIGERING_TAK } = {}) {
  const sha256Fore = sha256File(fil), bas = { fil: basename(fil), version: KORRIGERING_VERSION, vila, sha256Fore };
  let matt;
  try { matt = await matKlippet(ctx, fil, { vila, kroppar }); }
  catch (error) { return { ...bas, status: 'nekad', orsak: `gick inte att mäta: ${String(error?.message ?? error).slice(0, 160)}`, kontroll: null, sha256: sha256Fore }; }
  const fore = bedomKlipp({ ...matt, vila });
  const kontroll = { version: KLIPPKONTROLL_VERSION, ...fore };
  if (fore.godkand) return { ...bas, status: 'oforandrad', kontroll, sha256: sha256Fore };
  const nekad = orsak => ({ ...bas, status: 'nekad', orsak, fore: fore.reling, kontroll, sha256: sha256Fore });
  // Bara bordskanten rättas: en smutsig kant eller fel skala nekas direkt (en lodrät flytt ändrar ingen av dem).
  const annat = bedomKlipp({ ...matt, reling: [], vila: null });
  if (!annat.godkand) return nekad(annat.fel.join('; '));
  const k = relingsKorrigering(matt.reling, vila ?? FILMBANK_BORDSKANT, matt.bakgrund.length, { tak });
  if (k.atgard !== 'flytta') return nekad(k.orsak ?? fore.fel.join('; '));
  const tmp = `${fil}.korr.mp4`;
  try {
    await flyttaRutor(ctx, fil, tmp, k.ty);
    const efter = await kontrolleraKlipp(ctx, tmp, { vila, kroppar });
    if (!efter.matfel && efter.rutor !== matt.bakgrund.length) throw new Error(`omkodningen gav ${efter.rutor} rutor, inte ${matt.bakgrund.length}`);
    if (!efter.godkand) { await rm(tmp, { force: true }); return nekad(`flyttad ${k.min}…${k.max} px men underkänd ändå: ${efter.fel.join('; ')}`); }
    if (original && !existsSync(original)) await copyInto(fil, original);
    await rename(tmp, fil);
    return { ...bas, status: 'korrigerad', px: { min: k.min, max: k.max }, fore: fore.reling, kontroll: efter, sha256: sha256File(fil) };
  } catch (error) {
    await rm(tmp, { force: true });
    return nekad(`korrigeringen misslyckades: ${String(error?.message ?? error).slice(0, 160)}`);
  }
}

/** En korrigeringsrad som text för journalen: vad som korrigerades (px) eller nekades (orsak); null när klippet var godkänt. */
export function korrigeringText(rel, rad) {
  if (rad.status === 'korrigerad') {
    const px = rad.px.min === rad.px.max ? `${rad.px.max > 0 ? '+' : ''}${rad.px.max}` : `${rad.px.min}…${rad.px.max}`;
    return `${klippNamn(rel)}: korrigerad ${px} px lodrätt (bordskanten ${rad.fore?.min === rad.fore?.max ? rad.fore?.min : `${rad.fore?.min}–${rad.fore?.max}`} → VILA:s ${rad.vila ?? FILMBANK_BORDSKANT})`;
  }
  if (rad.status === 'nekad') return `${klippNamn(rel)}: nekad, ${rad.orsak}`;
  return null;
}

/**
 * Korrigeringen över en mängd klipp ([{rel, fil}]): varje klipp en gång per innehåll och VILA-rad (en tidigare rad
 * återanvänds när filen har radens sha256 efter, eller före för ett klipp som inte flyttades), korrigerade på plats med
 * originalen i originalDir/<rel>. Svarar { vila, klipp: {rel: rad}, korrigerade, nekade, nya (korrigerade nu), rader }.
 */
export async function korrigeraFiler(ctx, filer, { vila = null, kroppar = [], tidigare = null, originalDir = null } = {}) {
  const klipp = {}, nya = [];
  for (const { rel, fil } of filer) {
    const sha = sha256File(fil), gammal = tidigare?.klipp?.[rel];
    const samma = gammal && gammal.version === KORRIGERING_VERSION && gammal.vila === vila && gammal.kontroll?.version === KLIPPKONTROLL_VERSION
      && (gammal.sha256 === sha || (gammal.status !== 'korrigerad' && gammal.sha256Fore === sha));
    klipp[rel] = samma ? gammal : await korrigeraKlipp(ctx, fil, { vila, kroppar, original: originalDir ? join(originalDir, ...rel.split('/')) : null });
    if (!samma && klipp[rel].status === 'korrigerad') nya.push(rel);
    if (!samma && klipp[rel].status !== 'oforandrad') ctx.log?.(`klippkontrollen: ${korrigeringText(rel, klipp[rel])}`);
  }
  const korrigerade = Object.keys(klipp).filter(rel => klipp[rel].status === 'korrigerad'), nekade = Object.keys(klipp).filter(rel => klipp[rel].status === 'nekad');
  return { vila, klipp, korrigerade, nekade, nya, rader: [...korrigerade, ...nekade].map(rel => korrigeringText(rel, klipp[rel])), at: new Date().toISOString() };
}

// ---- Till och från bord (scen/, 16:9) ------------------------------------------------------------------------------
// Klippen är 1920×1080 med dealerplanet (1080×1920 skalat till 608×1080) centrerat vid x 656 och grön kant åt båda
// sidor (tillbord.mjs TILLBORD). Sedan v54 (#1153) importeras de, så klippkontrollen prövar dem också, anpassat:
//   - bakgrunden: bildens högra kant utanför dealerplanet (x 1264–1920, alla rader) får ha högst BAKGRUND_GRANS
//     icke-nyckelgrönt i varje ruta. Den vänstra kanten prövas inte: dealern går in och ut genom den (TILLBORD.kant),
//     så den bär dealern i varje gångruta. Skon står inne i planet (x 1106–1174) och ligger utanför remsan.
//   - relingen prövas inte: relingsmätningen läser dealerplanets vänstra kolumn (RELING_FONSTER, x 668–741 i 16:9),
//     som dealern passerar i gångrutorna, och utanför planet är 16:9-bildens kant en fyllning (radens bakgrundsgrönt),
//     inte bordets reling. VILA-änden är dessutom tonad mot VILA-bilden (tillbord.mjs ankra), så skarven mot
//     grundloopen ligger på VILA:s reling per konstruktion.
//   - skalan prövas bara i VILA-änden (sista rutan i enter, första i exit), med dealerplanet utskuret och uppskalat till
//     1080×1920: i gångrutorna står eller går dealern, och en stående dealer går inte att jämföra med VILA.
/** Remsan som ska vara grön i ett 16:9-klipp: dealerplanets högra kant till bildens (källpixlar). */
export const SCEN_REMSA = Object.freeze([TILLBORD.plan.x + TILLBORD.plan.w, TILLBORD.bild.w]);
const SW = TILLBORD.bild.w / 4, SH = TILLBORD.bild.h / 4;

/** Andelen icke-nyckelgröna pixlar i ett 16:9-klipps högra remsa (SCEN_REMSA), i en ruta i 480×270. */
export function scenBakgrundAndel(rgb, offset = 0) {
  const [a, b] = SCEN_REMSA.map(v => Math.round(v / 4));
  let o = 0, t = 0;
  for (let y = 0; y < SH; y++) for (let x = a; x < b; x++) { const p = offset + (y * SW + x) * 3; t++; if (keyAlpha(rgb[p], rgb[p + 1], rgb[p + 2]) > 0.5) o++; }
  return t ? o / t : 0;
}

/** Riktningen ur filnamnet (<namn>_scen_enter_01.mp4 / _exit_01.mp4), annars null. */
export const scenSituation = file => /_scen_(enter|exit)_\d+\.mp4$/.exec(basename(file))?.[1] ?? null;

/**
 * Ett till- eller från bord-klipp (16:9) mätt och bedömt: bakgrunden i högra remsan per ruta och skalan i VILA-änden
 * (se ovan). situation enter | exit (annars ur filnamnet). Svarar som kontrolleraKlipp, med scen: true och ingen reling.
 */
export async function kontrolleraScenklipp(ctx, file, { vila = null, kroppar = [], situation = null, ...opts } = {}) {
  try {
    const ruta = SW * SH * 3, sit = situation ?? scenSituation(file);
    const { stdout } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `scale=${SW}:${SH}:flags=area`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
      { binary: true, maxBuffer: 1 << 30 });
    if (!stdout.length || stdout.length % ruta) throw new Error(`${basename(file)}: avkodningen gav ${stdout.length} byte, inte hela rutor`);
    const bakgrund = Array.from({ length: stdout.length / ruta }, (_, i) => scenBakgrundAndel(stdout, i * ruta));
    let skala = null;
    if (kroppar?.length && sit) {
      const n = sit === 'enter' ? bakgrund.length - 1 : 0, { plan, bild } = TILLBORD, hel = W * H * 3;
      const { stdout: rgb } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),crop=${plan.w}:${bild.h}:${plan.x}:0,scale=${W}:${H}:flags=area`,
        '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { binary: true, maxBuffer: hel + 1024 }).catch(() => ({ stdout: Buffer.alloc(0) }));
      if (rgb.length === hel) skala = skalaIAndar(kroppar, [{ ruta: n, kropp: kroppAv(rgb, { nara: vila ?? FILMBANK_BORDSKANT }) }]);
    }
    return { version: KLIPPKONTROLL_VERSION, scen: true, remsa: [...SCEN_REMSA], ...bedomKlipp({ bakgrund, reling: [], vila: null, skala }, opts) };
  } catch (error) {
    return { version: KLIPPKONTROLL_VERSION, scen: true, godkand: false, matfel: true, fel: [`gick inte att mäta: ${String(error?.message ?? error).slice(0, 160)}`] };
  }
}

/** Dealerns levererade klipp (Orbit-formatet under ny-dealer/<namn>/): fabriksklippen, vilan, gesten och till och från bord (scen/). */
export function leveransKlipp(dealerDir, dirs = ['admin_export/klipp', 'vila', 'gest', 'scen']) {
  const ut = [];
  for (const dir of dirs) {
    const abs = join(dealerDir, ...dir.split('/'));
    if (existsSync(abs)) for (const f of readdirSync(abs).filter(f => f.endsWith('.mp4') && !f.endsWith('.korr.mp4')).sort()) ut.push({ rel: `${dir}/${f}`, fil: join(abs, f) });
  }
  return ut;
}

/**
 * Kontrollen över dealerns levererade klipp. Ett klipp mäts en gång per innehåll (sha256) och VILA-rad: tidigare
 * (delsteg.json klippkontroll.klipp) återanvänds, så ett nytt försök efter omgor mäter bara de omgjorda klippen. Ett
 * mätfel (ffmpeg) sparas inte som resultat utan mäts om nästa gång. referens: vilaReferens (annars mäts VILA här).
 * Svarar { vila, klipp: {rel: {sha256, …bedömning}}, underkanda: [rel], rader: [text] }.
 */
export async function kontrolleraLeverans(ctx, { dealerDir, vilaPng, tidigare = null, nara = FILMBANK_BORDSKANT, referens = null }) {
  const ref = referens ?? await vilaReferens(ctx, vilaPng, { nara });
  const vila = ref.vila;
  const klipp = {};
  for (const { rel, fil } of leveransKlipp(dealerDir)) {
    const sha256 = sha256File(fil), gammal = tidigare?.klipp?.[rel];
    const scen = rel.startsWith('scen/');
    klipp[rel] = gammal && !gammal.matfel && gammal.sha256 === sha256 && gammal.version === KLIPPKONTROLL_VERSION && tidigare.vila === vila && Boolean(gammal.scen) === scen ? gammal
      : { sha256, ...await (scen ? kontrolleraScenklipp(ctx, fil, ref) : kontrolleraKlipp(ctx, fil, ref)) };
  }
  const underkanda = Object.keys(klipp).filter(rel => !klipp[rel].godkand);
  return { vila, klipp, underkanda, rader: underkanda.map(rel => `${klippNamn(rel)}: ${klipp[rel].fel.join('; ')}`), at: new Date().toISOString() };
}

/** Klippets namn som omgor tar det (pos5, grundloop …) ur leveransens sökväg, eller filnamnet. */
export function klippNamn(rel) {
  const f = basename(rel, '.mp4');
  if (/_vila_andning_\d+$/.test(f)) return 'grundloop';
  // Till och från bord görs om som ett par med omgor tillbord.
  if (/_scen_(enter|exit)_\d+$/.test(f)) return 'tillbord';
  // En vilovariant görs om med omgor som beteende:<namn> (fabrikens ror-handerna kan inte göras om).
  const variant = /_vila_(blinkar|kliar-huvud|blick|nickar|ler)_\d+$/.exec(f);
  if (variant) return `beteende:${variant[1]}`;
  const m = /_(pos[1-7](?:-(?:i|v|iv))?|posdealer(?:-(?:i|v|iv))?|hole(?:-i)?|flip|vila_till_redo|redo_till_vila|idle)$/.exec(f);
  return m ? m[1] : f;
}
