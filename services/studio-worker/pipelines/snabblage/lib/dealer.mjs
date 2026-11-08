// Steg 5: dealern. Dealer Factory v1.7.0 (Python, venv) gör referensbilden och de fem aleph2-blocken på PAOW-banken
// (38 klipp + filmad profil), sedan efterarbetet som Vera/Orbit (golvfix, -bf 0, Admin-export, verify-admin-import).
// Spärren före blocken (inramning.mjs): referensbilden styr inramningen, så den mäts mot filmbankens VILA (bordskant
// 737 ± 4, relingsbandets överkant; skons ände ± 16). En underkänd bild korrigeras först (skala och flytt lodrätt till
// bankens inramning, inramning.mjs korrigeraReferensbild; gratis) och görs om bara när det inte går, högst sex bilder,
// innan blocken beställs; när alla sex är beställda korrigeras den som låg närmast. Grundloopen
// mäts mot filmbanken (slutkontrollen) och dess rest blir dealerns ram i leveransen, utom när VILA eller referensbilden
// klarade spärren (då är ramen identitet). Klippkontrollen (klippkontroll.mjs) prövar varje levererat klipp för en
// påhittad bakgrund, en bordskant som glider och fel skala; en glidning upp till 24 px korrigeras först på pixlarna
// (korrigera före neka), och ett klipp som ändå underkänns ger status delvis, och kedjan stannar före importen.
// Grön enhet (gronenhet.mjs) gör skärmens och bordets gröna till exakt nyckelgrönt i blocken före split och i vilans,
// gestens och omgörningarnas kandidater före mätningarna, för nya dealers; spärrar lämnar ett klipp oförändrat.
// Därefter tre saker utanför fabriken, direkt mot Runway (jobb.mjs):
//   - standardvilan (grundloopen, bara andas) med wan3, första = sista ruta = VILA, som gesterna,
//   - beteendevarianterna (blinkar, kliar-huvud) och den tysta gesten med wan3, första = sista ruta = VILA,
//   - fabrikens vila (fingrar, rör händerna) blir varianten ror-handerna (gratis),
//   - väntbitarna (frivilliga, kedjans förval tre) med wan3 som vilovarianterna; av en godkänd kandidat blir rutorna 0–12
//     och tillbaka en vila på 25 rutor (1,04 s) som spelas medan spelaren bestämmer sig (Kevin/Emil, dealers.js:95-103),
//   - till bord och från bord (alltid planerade, frivilliga) i helfigur: ett helfigur-ankare (gpt_image_2_5_flare) och per
//     riktning en wan3-del (ankaret ↔ tom grön ruta) och en syntetisk övergång (VILA ↔ ankaret med dolda ben), tillbord.mjs.
// Grundloopen gjordes tidigare med aleph2 på Kevins paow_andas och bara referensbilden vid sekund 0. Det låste
// utseendet men inte inramningen: Arga Clownens grundloop (2026-11-06) hamnade cirka 65 px högre och mindre än VILA,
// och eftersom grundloopen är referensen för allt såg dealern ut att byta storlek vid varje klippbyte. Med VILA som
// första och sista ruta får grundloopen samma inramning som gesterna och en sömlös skarv.
// Steget omgor (längst ned) gör om enskilda klipp för en dealer som redan finns: grundloopen, ett givklipp, till och från
// bord eller en vilovariant (som också kan läggas till).
// Varje delsteg är idempotent och har sin status i 05-dealer/delsteg.json. Fabriken anropas som underprocess med
// RUNWAY_API_KEY i miljön (aldrig som argument) och RUNWAY_API_KEY_DESKTOP tom, så att fabrikens .env aldrig används.
import { existsSync, readdirSync } from 'node:fs';
import { cp, readFile, rename, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode, dealerklipp, probe, rorelse, siluett } from './matning.mjs';
import { aleph2, FILMBANKER, filmbankAv, PRIS, wan3 } from './kostnad.mjs';
import { blockNyckelbilder, nyckelbildText, nyckelbilder } from './nyckelbilder.mjs';
import { ANKARE_REGEL, ANKARE_VERSION, POS_GOLV, andeIou, ankarVagar, ankraKlipp, dealerSeed, kortskydd, sakraAnkare, skarv } from './ankare.mjs';
import { OMGOR_KLIPP, OMGOR_PAFYLLNING, OMGOR_VANTBITAR, omgorBlockKrock, omgorLeveransFil, omgorNiva, omgorVantbit, omgorVantbitTyp, omgorVilaFil } from '../../../../../packages/studio-registry/server/snabb-omgor.mjs';
import { BORDSKANT_TOLERANS, REFERENS_FORSOK, SKO_TOLERANS, filmbankensLage, korrigeraReferensbild, korrigeringsOrdning, matBild, matKlipp, ramForRest, ramIdentitetSkal, referensKorrigeringText } from './inramning.mjs';
import { BAKGRUND_GRANS, GLID_GRANS, klippNamn, klippPoser, kontrolleraKlipp, kontrolleraLeverans, kontrolleraScenklipp, korrigeraFiler, korrigeraKlipp, korrigeringText, leveransKlipp, vilaReferens } from './klippkontroll.mjs';
import { KORRIGERING_TAK, SKALA_GRANS } from './inramning.mjs';
import { felText, hamtaJobb, jobbStatus, planeraJobb, skickaJobb } from './jobb.mjs';
import { GRON_ENHET_REGEL, GRON_ENHET_VERSION, gronEnhet, gronLage, noteraGronEnhet } from './gronenhet.mjs';
import { skrivV3 } from './v3.mjs';
import { tillBord, tillBordJobb } from './tillbord.mjs';
import { TALKROPP_JOBB, TALKROPP_VILA, planeraTalkropp, talkropp, talkroppFil } from './talkropp.mjs';
import { CLIP_TIER_DEFAULT, clipTier, nextClipTier } from '../../../../../packages/presentation/contracts/clip-tiers.mjs';
import { copyInto, ensureDir, layout, need, r3, readJson, run, setStep, sha256File, writeJson } from './util.mjs';

const ANDNING_PROMPT = 'the dealer sits completely still with both hands resting on the table edge and breathes calmly: only the chest rises and falls gently, the head and both hands stay completely still, no blinking sequence, no gestures, no speech, locked camera, plain bright green background';
// Dealer Factorys VIDEO_PROMPT_TEMPLATE (pipeline.py) ordagrant: ett omgjort givklipp ska göras som blocket gjorde det.
const KLIPP_PROMPT = 'Replace only the dealer with the exact fictional dealer shown in the keyframe image, and keep that identity, '
  + 'face, hair, clothing and accessories identical in every frame. Preserve the original two-handed card dealing '
  + 'motion, card positions, hand contact timing, pauses, table, card shoe, bright green chroma-key background, fixed '
  + 'camera and portrait framing exactly. Do not add speech, gestures, extra cards, chips, text or logos.';
const BETEENDE = {
  blinkar: { prompt: 'the dealer sits still with both hands resting on the table edge and blinks naturally twice, otherwise completely still, locked camera, plain bright green background', beskrivning: 'Blinkar lugnt' },
  'kliar-huvud': { prompt: 'the dealer lifts the right hand, briefly scratches the side of the head, and returns the hand to exactly the resting pose on the table edge, locked camera, plain bright green background', beskrivning: 'Kliar sig i huvudet' },
  blick: { prompt: 'the dealer glances to the side and back with a calm expression, both hands resting still on the table edge, locked camera, plain bright green background', beskrivning: 'Blickar åt sidan och tillbaka' },
  nickar: { prompt: 'the dealer gives one small friendly nod and returns the head to exactly the resting pose, both hands resting still on the table edge, locked camera, plain bright green background', beskrivning: 'Nickar vänligt' },
  ler: { prompt: 'the dealer smiles briefly and warmly with closed lips and returns to a calm expression, head and both hands completely still on the table edge, locked camera, plain bright green background', beskrivning: 'Ler kort' },
  // Den tysta gesten spelas i alla tio talfack (blackjack, grattis …). Förut pekade dealern på munnen, och ett finger mot
  // läpparna läses som "sch, tyst" (Empa 2026-11-07). Nu en lugn liten handrörelse vid bordet som passar varje replik.
  gest: { prompt: 'the dealer makes one small, calm open-palm gesture with the right hand just above the table, as if welcoming the players while talking, then returns the hand to exactly the resting pose on the table edge; the hand never comes near the face, no finger to the lips, no pointing, lips closed, locked camera, plain bright green background', beskrivning: 'Tyst gest: liten handrörelse vid bordet' },
};
/**
 * Väntbitarna (Emil 2026-11-06, Kevin dealers.js:95-103): medan spelaren bestämmer sig spelar dealern korta vilor i stället
 * för att stå i en femsekundersloop, så att en giv kan starta inom en sekund. En wan3-kandidat från VILA till VILA per
 * väntbit (som vilovarianterna, 100 credits); av den godkända blir rutorna 0–12 och tillbaka (vantbitKlipp, Emils
 * vantbitar.sh) en vila på 25 rutor som börjar och slutar i samma ruta. Rörelsen ska därför börja direkt.
 */
export const VANTBITAR = Object.freeze({
  1: Object.freeze({ prompt: 'right from the first moment the dealer takes one slow, slightly deeper calm breath, the chest and shoulders rise gently and settle again, both hands stay resting on the table edge, the head stays still, patiently waiting for a player, no blinking sequence, no gestures, no speech, locked camera, plain bright green background', beskrivning: 'Väntar: andas djupt', region: 'huvud' }),
  2: Object.freeze({ prompt: 'right from the first moment the dealer tilts the head very slightly to one side and back with a calm, attentive expression, patiently waiting for a player, both hands stay completely still on the table edge, no speech, locked camera, plain bright green background', beskrivning: 'Väntar: lutar huvudet lätt', region: 'huvud' }),
  3: Object.freeze({ prompt: 'right from the first moment the dealer lightly moves the fingers of both hands on the table edge, patiently waiting for a player, the hands stay on the table edge, the head and body stay still, no speech, locked camera, plain bright green background', beskrivning: 'Väntar: rör fingrarna', region: 'hander' }),
});
/** Väntbitens rutor åt ena hållet (rutorna 0–12) och hela biten (fram och tillbaka, 25 rutor = 1,04 s vid 24 fps). */
export const VANTBIT_UT = 13;
export const VANTBIT_RUTOR = 2 * VANTBIT_UT - 1;
/** Väntbitens namn som vilovariant (vila/<namn>_vila_vantbit-<nr>_01.mp4) och dess jobb i steget dealer. */
export const vantbitTyp = omgorVantbitTyp;
export const VANTBIT_JOBB = /^dealer-vantbit-([1-9])-([a-z])$/;
export const vantbitJobb = (nr, c) => `dealer-vantbit-${nr}-${c}`;
const SCHEMA = { 'ror-handerna': [45000, 15000, 30000, 1, 'Lyfter händerna lätt från bordet'], blinkar: [30000, 10000, 20000, 2], 'kliar-huvud': [90000, 30000, 60000, 1], blick: [45000, 15000, 30000, 1], nickar: [60000, 20000, 40000, 1], ler: [60000, 20000, 40000, 1],
  ...Object.fromEntries(OMGOR_VANTBITAR.map(nr => [vantbitTyp(nr), [30000, 10000, 20000, 2, VANTBITAR[nr].beskrivning]])) };
/**
 * Vilosekvensen (Kevins och Emils viktade urval, packages/presentation/runtime/idle-rotation.mjs): varje vilovariants rad i
 * vila.json bär sin vikt, fas, om den rör huvudet och om den är lugn (spelas medan spelaren bestämmer sig). Importen gör
 * vilopolicyns rotation av dem; grundloopen (andning) har vikten under rotation.base. Andning och blink spelas mest, blick
 * och nick (huvudrörelser, minst fyra andra klipp emellan) ibland, kliar-huvud och ler sällan (Emils README för
 * astrid1-emil-crf12), väntbitarna bara medan spelaren bestämmer sig och då till 70 %. Data per beteende, aldrig per dealer.
 */
export const VILA_SEKVENS = Object.freeze({
  andning: Object.freeze({ weight: 30, phase: 'any', head: false, calm: true }),
  blinkar: Object.freeze({ weight: 25, phase: 'any', head: false, calm: true }),
  'ror-handerna': Object.freeze({ weight: 10, phase: 'any', head: false, calm: true }),
  blick: Object.freeze({ weight: 8, phase: 'any', head: true, calm: false }),
  nickar: Object.freeze({ weight: 6, phase: 'any', head: true, calm: false }),
  ler: Object.freeze({ weight: 3, phase: 'any', head: false, calm: false }),
  'kliar-huvud': Object.freeze({ weight: 2, phase: 'any', head: false, calm: false }),
  ...Object.fromEntries(OMGOR_VANTBITAR.map(nr => [vantbitTyp(nr), Object.freeze({ weight: 10, phase: 'decide', head: false, calm: true })])),
});
/** vila.json:s rotation: grundloopens vikt i sekvensen (varianternas står på deras egna rader). */
export const VILA_ROTATION = Object.freeze({ base: Object.freeze({ weight: VILA_SEKVENS.andning.weight }) });
/** Målregionen per vilovariant och gest: där rörelsen ska synas (kroppsmatt regioner). */
const REGION = { blinkar: 'ogon', 'kliar-huvud': 'huvud', blick: 'huvud', nickar: 'huvud', ler: 'mun', gest: 'hander',
  ...Object.fromEntries(OMGOR_VANTBITAR.map(nr => [vantbitTyp(nr), VANTBITAR[nr].region])) };

const sub =async (ctx, patch) => { const f = join(layout(ctx).dealerSteg, 'delsteg.json'); const all = await readJson(f, {}); Object.assign(all, patch); await writeJson(f, all); return all; };
const subState = async ctx => readJson(join(layout(ctx).dealerSteg, 'delsteg.json'), {});

function df(ctx) {
  const root = ctx.roots.dealerFactory;
  const py = ctx.tools.dealerFactoryPython ?? ctx.tools.python;
  // Kedjans filmbank (ctx.roots.bank, hämtad av workern): fabriken och dess skript läser den ur DEALER_FACTORY_BANK, även
  // anrop utan --bank (Admin-exporten), så att allt i en dealer görs på samma bank.
  const bank = { DEALER_FACTORY_BANK: ctx.roots.bank };
  const env = () => ({ RUNWAY_API_KEY: ctx.runway.keyProvider(), RUNWAY_API_KEY_DESKTOP: '', PYTHONIOENCODING: 'utf-8', ...bank });
  return {
    root, out: join(root, 'dealer_outputs', ctx.namn),
    // --bank: kedjans bank uttryckligen (fabrikens förval är bank/paow-v1); alla tre underkommandon som används tar den.
    cli: (args, { paid = false } = {}) => run(py, ['cli.py', ...args, '--bank', ctx.roots.bank], { cwd: root, env: paid ? env() : { RUNWAY_API_KEY: '', RUNWAY_API_KEY_DESKTOP: '', PYTHONIOENCODING: 'utf-8', ...bank }, log: ctx.log }),
    script: (file, args) => run(py, [file, ...args], { cwd: root, env: { PYTHONIOENCODING: 'utf-8', ...bank }, log: ctx.log }),
    state: () => readJson(join(root, 'dealer_outputs', ctx.namn, 'state.json'), null),
  };
}

/** Nyckelprov på referensbilden (Vera-lärdomen): torson opak och bakgrunden bortnycklad med standardnyckeln. */
export async function nyckelprov(ctx, png) {
  const img = await decode(ctx, png, { width: 1080, height: 1920 });
  const m = siluett(img);
  const frac = ([x0, y0, x1, y1], v) => { let s = 0, n = 0; for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { s += m[y * 1080 + x] === v ? 1 : 0; n++; } return s / n; };
  const torso = frac([440, 460, 640, 700], 1), bakgrund = (frac([20, 300, 240, 700], 0) + frac([860, 100, 1060, 600], 0)) / 2;
  return { torsoOpakPct: r3(torso * 100), bakgrundBortPct: r3(bakgrund * 100), godkand: torso >= 0.95 && bakgrund >= 0.98, krav: 'torso ≥ 95 % opak (x 440–640, y 460–700), bakgrund ≥ 98 % bortnycklad (x 20–240 och 860–1060)' };
}

/** Kroppens mått i VILA (som studions dealerfiler): översta/nedersta icke-gröna rad i x < 756, y < 1400. */
export async function kroppsmatt(ctx, png) {
  const img = await decode(ctx, png, { width: 1080, height: 1920 }), m = siluett(img);
  let crown = null, hand = null;
  for (let y = 0; y < 1400; y++) { let c = 0; for (let x = 0; x < 756; x++) c += m[y * 1080 + x]; if (c >= 3) { if (crown === null) crown = y; hand = y; } }
  let x0 = 1080, x1 = 0; const row = crown + 60; for (let x = 0; x < 756; x++) if (m[row * 1080 + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  const cx = Math.round((x0 + x1) / 2);
  return { crownY: crown, handY: hand, waistY: hand - 100, cropHeight: hand + 75, huvudMittX: cx,
    regioner: { ogon: [cx - 90, crown + 85, cx + 90, crown + 160], huvud: [cx - 220, Math.max(0, crown - 40), cx + 220, crown + 260], mun: [cx - 160, crown + 120, cx + 160, crown + 340], hander: [286, hand - 160, 769, hand + 40] } };
}

/**
 * wan3 30 fps (150 rutor) → 24 fps 120 rutor med första och sista rutan kvar, 1080×1920 (dealerplanet; till och från
 * bord ger w/h 1920×1080), H.264 yuv420p, -bf 0, utan ljud.
 */
// kalla = källans längd i rutor när den är längre än klippet (omgor: ett blockklipp förlängt till Runways minsta
// längd): klippet är då källans första `frames` rutor, och resten av svaret skärs bort.
async function till24(ctx, raw, out, { frames = 120, kalla = frames, w = 1080, h = 1920 } = {}) {
  const fsp = await import('node:fs/promises');
  const tmp = await ensureDir(`${out}.rutor`);
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-vf', `scale=${w}:${h}:flags=lanczos,setsar=1`, join(tmp, 'r%04d.png')]);
  const all = readdirSync(tmp).filter(f => /^r\d{4}\.png$/.test(f)).sort();
  for (let i = 0; i < frames; i++) await fsp.copyFile(join(tmp, all[Math.round(i * (all.length - 1) / (Math.max(kalla, frames) - 1))]), join(tmp, `s${String(i + 1).padStart(4, '0')}.png`));
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', '24', '-i', join(tmp, 's%04d.png'), '-frames:v', String(frames),
    '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', '-movflags', '+faststart', out]);
  await fsp.rm(tmp, { recursive: true, force: true });
  return out;
}

/** Klipper rutorna [a, b) ur en video till ett nytt klipp (24 fps, -bf 0, crf 16). */
async function klipp(ctx, src, out, a, n) {
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vf', `select=between(n\\,${a}\\,${a + n - 1}),setpts=N/24/TB,scale=1080:1920:flags=lanczos,setsar=1`,
    '-frames:v', String(n), '-r', '24', '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', '-movflags', '+faststart', out]);
  return out;
}
/** Förlänger en video på plats med `extra` kopior av sista rutan (nyckelbilderna: hela sekunder), kodad som klipp(). */
async function forlang(ctx, fil, extra) {
  const tmp = `${fil}.forlangd.mp4`;
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', fil, '-vf', `tpad=stop_mode=clone:stop=${extra},setpts=N/24/TB,scale=1080:1920:flags=lanczos,setsar=1`,
    '-r', '24', '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', '-movflags', '+faststart', tmp]);
  await rename(tmp, fil);
  return fil;
}
/** Ett jobb som kan planeras (om): inte skickat ännu. Ett skickat jobb behåller sin payload och återupptas bara. */
const PLANERBAR = new Set(['saknas', 'planned', 'väntar-på-indata', 'rejected']);
/** Nyckelbildernas referenser (en per bild: vila, redo, keyframe för en egen startbild) och body-listan [{uri: {$ref}, seconds}]. */
function nyckelbildNamn(nb) {
  const namn = new Map();
  for (const k of nb.keyframes) if (!namn.has(k.bild)) namn.set(k.bild, k.egen ? 'keyframe' : k.pose.toLowerCase());
  return namn;
}
const nyckelbildRefs = nb => Object.fromEntries([...nyckelbildNamn(nb)].map(([bild, ref]) => [ref, bild]));
const nyckelbildBody = nb => { const namn = nyckelbildNamn(nb); return nb.keyframes.map(k => ({ uri: { $ref: namn.get(k.bild) }, seconds: k.sekunder })); };

/** ny-dealers efterarbetesskript (speglade till tillståndets rot). */
const skriptVagar = ctx => { const nyD = ctx.roots.nyDealer; return { scanKey: join(nyD, 'robot', 'skript', 'scan_key.py'), patchFloor: join(nyD, 'vera-stopp2', 'patch_floor.py'), timing: join(nyD, 'robot', 'skript', 'timing_check.mjs'),
  reencode: join(nyD, 'robot', 'skript', 'reencode_bf0.py'), exportAdmin: join(nyD, 'robot', 'skript', 'export_admin.py'), verify: join(nyD, 'robot', 'skript', 'verify-admin-import.scratch.mjs') }; };

// En kandidat är uppgiven när den inte kan bli klar av en ny körning: Runway avvisade den två gånger (4xx, inget
// debiterat), eller jobbet misslyckades eller avbröts hos Runway (skickas aldrig om). Okänt utfall är inte uppgivet.
const uppgiven = j => ['failed', 'cancelled'].includes(j.status) || (j.status === 'rejected' && (j.avvisningar ?? 0) >= 2);
/** Skicka ett planerat jobb (en gång) och vänta in det; ett skickat jobb hämtas bara. */
async function kor(ctx, id) {
  let j = await jobbStatus(ctx, id);
  if (j.status === 'planned') j = await skickaJobb(ctx, id);
  if (['submitted', 'sending'].includes(j.status) && j.taskId) j = await hamtaJobb(ctx, id);
  return j;
}

/** Klippkontrollens regel i en mening (bakgrunden, glidningen och skalan, klippkontroll.mjs). */
const KONTROLL_REGEL = `klippkontrollen (kantremsorna högst ${BAKGRUND_GRANS * 100} % icke-grönt i varje ruta; bordskanten var 4:e ruta högst ${GLID_GRANS} px spännvidd och högst ${GLID_GRANS} px från VILA, efter korrigeringen som flyttar en glidning upp till ${KORRIGERING_TAK} px ruta för ruta; skalan i första och sista rutan högst ${SKALA_GRANS * 100} % från VILA eller REDO, spelets mått och hjässa→reling)`;
const GRUNDLOOP_REGEL = `IoU ≥ 0,94 mot VILA i första och sista rutan, golv ≤ 0,5 %, händerna stilla (siluettändring < 1 %, luma < 1,5 % mot ruta 0), relingen mätbar och vandrar högst 4 px (första, mittersta, sista rutan), ${KONTROLL_REGEL}; minst rest mot filmbankens bordskant, sedan lägst söm (MAD sista→första, hela bilden), vinner`;
/** Varför en grundloopskandidat underkändes: kraven den inte klarar, i ord (tom lista för en godkänd). */
export function grundloopFel(r) {
  if (r.status !== 'done') return [r.svar ?? r.status];
  const inr = r.inramning ?? {};
  return [r.iouForsta < 0.94 || r.iouSista < 0.94 ? `IoU ${r.iouForsta}/${r.iouSista} mot VILA (minst 0,94)` : null,
    r.golvMaxPct > 0.5 ? `golv ${r.golvMaxPct} % (högst 0,5)` : null,
    r.handSiluettPct >= 1 || r.handLumaMaxPct >= 1.5 ? `händerna rör sig (siluett ${r.handSiluettPct} %, luma ${r.handLumaMaxPct} %)` : null,
    inr.rest == null || (inr.rutor ?? []).some(x => x.bordskant === null) ? 'relingen går inte att mäta' : null,
    inr.vandring > BORDSKANT_TOLERANS ? `relingen vandrar ${inr.vandring} px (högst ${BORDSKANT_TOLERANS})` : null,
    r.klippkontroll && !r.klippkontroll.godkand ? `klippkontrollen: ${(r.klippkontroll.fel ?? []).join('; ')}` : null].filter(Boolean);
}
/**
 * Journalraden när ingen grundloopskandidat klarar kraven. Standardvilan levereras aldrig underkänd (ledarens beslut
 * 2026-11-07: den är vilan som alla ser), så dealersteget blir delvis och åtgärden är en omgörning.
 */
export function grundloopSvar(rader) {
  const varfor = rader.map(r => `${r.kandidat}: ${grundloopFel(r).join(', ') || 'okänt'}`).join('; ');
  return `grundloop: ingen kandidat klarar kraven (${varfor || 'inga kandidater'}); standardvilan levereras aldrig underkänd. Gör om den med steget omgor (klipp grundloop) och tryck Försök igen`;
}
/** En variants eller gestens krav: IoU ≥ 0,94 mot VILA i båda ändar, golv ≤ 0,5 % och klippkontrollen. */
export const beteendeGodkand = r => r.status === 'done' && r.iouForsta >= 0.94 && r.iouSista >= 0.94 && r.golvMaxPct <= 0.5 && Boolean(r.klippkontroll?.godkand);
/** Varför en variant- eller gestkandidat underkändes, i ord (tom lista för en godkänd). */
export function beteendeFel(r) {
  if (r.status !== 'done') return [r.svar ?? r.status];
  return [r.iouForsta < 0.94 || r.iouSista < 0.94 ? `IoU ${r.iouForsta}/${r.iouSista} mot VILA (minst 0,94)` : null,
    r.golvMaxPct > 0.5 ? `golv ${r.golvMaxPct} % (högst 0,5)` : null,
    !r.klippkontroll?.godkand ? `klippkontrollen: ${(r.klippkontroll?.fel ?? ['omätt']).join('; ')}` : null].filter(Boolean);
}
/**
 * Valet bland en vilovariants eller gestens kandidater: de godkända (beteendeGodkand) med mest rörelse i målregionen.
 * Klarar ingen kraven (ledarens beslut 2026-11-07):
 * - en vilovariant levereras som kandidat: den bästa underkända (klippkontrollen godkänd först, sedan mest rörelse) med
 *   use manual i vila.json, så att den aldrig spelas av sig själv (importens markering för ett klipp som inte startar
 *   automatiskt; kontraktet har ingen egen use för en kandidat). Journalen säger att den är underkänd.
 * - gesten levereras inte: talfacken spelar den, och kontraktet har ingen markering som håller den borta från dem.
 * Svarar { vald (raden eller null), godkand, leverans: 'godkand' | 'kandidat' | null }.
 */
export function valjBeteende(typ, rader) {
  const klar = rader.filter(r => r.status === 'done'), ok = klar.filter(beteendeGodkand);
  const mest = a => [...a].sort((x, y) => y.regionLuma - x.regionLuma)[0] ?? null;
  if (ok.length) return { vald: mest(ok), godkand: true, leverans: 'godkand' };
  if (typ === 'gest' || !klar.length) return { vald: null, godkand: false, leverans: null };
  const rena = klar.filter(r => r.klippkontroll?.godkand);
  return { vald: mest(rena.length ? rena : klar), godkand: false, leverans: 'kandidat' };
}
/**
 * En vilovariants rad i vila.json. En godkänd variant bär sin plats i vilosekvensen (rotation, VILA_SEKVENS), som importen
 * gör vilopolicyns rotation av; use automatic och schemat enligt SCHEMA är för en läsare utan sekvensen (robot-import.mjs).
 * En underkänd kandidat (valjBeteende leverans 'kandidat') får use manual, ingen automatik och ingen plats i sekvensen:
 * importen registrerar den men spelar den aldrig av sig själv.
 */
export function vilaVariantRad(typ, file, { kandidat = false } = {}) {
  const [avg, jit, cool, max, text] = SCHEMA[typ] ?? SCHEMA.blick;
  const beskrivning = text ?? BETEENDE[typ]?.beskrivning ?? typ;
  if (kandidat) return { file, description: `${beskrivning} (underkänd kandidat, spelas inte av sig själv)`.slice(0, 80), use: 'manual' };
  return { file, description: beskrivning, use: 'automatic', automatic: { averageEveryMs: avg, jitterMs: jit, cooldownMs: cool, maxPerMinute: max },
    rotation: { ...(VILA_SEKVENS[typ] ?? VILA_SEKVENS.blick) } };
}
/** Typen i en vilovariants filnamn (<namn>_vila_<typ>_01.mp4), annars null. */
const vilaTyp = (n, file) => (file.startsWith(`${n}_vila_`) && file.endsWith('_01.mp4') ? file.slice(n.length + 6, -7) : null);
/**
 * vila.json med vilosekvensen: rotation (grundloopens vikt) överst och en plats i sekvensen på varje automatisk rad som
 * saknar den (en dealer från före sekvensen får den vid sin första omgörning). Manuella rader lämnas utanför sekvensen.
 */
export function vilaMedSekvens(doc, n) {
  const variants = (doc.variants ?? []).map(row => (row.use !== 'automatic' || row.rotation ? row
    : { ...row, rotation: { ...(VILA_SEKVENS[vilaTyp(n, row.file)] ?? VILA_SEKVENS.blick) } }));
  return { ...doc, rotation: doc.rotation ?? { base: { ...VILA_ROTATION.base } }, variants };
}
/**
 * Väntbiten ur en kandidat (Emils vantbitar.sh, Kevin dealers.js:95-99): kandidatens rutor 0 … VANTBIT_UT-1 och tillbaka
 * till ruta 0, så att biten börjar och slutar i samma ruta (kandidatens VILA). 24 fps, crf 16, -bf 0, utan ljud.
 */
async function vantbitKlipp(ctx, src, out, { w = 1080, h = 1920 } = {}) {
  const fsp = await import('node:fs/promises');
  const tmp = await ensureDir(`${out}.rutor`);
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-frames:v', String(VANTBIT_UT), '-vf', `scale=${w}:${h}:flags=lanczos,setsar=1`, join(tmp, 'r%04d.png')]);
  const ordning = [...Array(VANTBIT_UT).keys(), ...Array.from({ length: VANTBIT_UT - 1 }, (_, i) => VANTBIT_UT - 2 - i)];
  for (const [i, r] of ordning.entries()) await fsp.copyFile(join(tmp, `r${String(r + 1).padStart(4, '0')}.png`), join(tmp, `s${String(i + 1).padStart(4, '0')}.png`));
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', '24', '-i', join(tmp, 's%04d.png'), '-frames:v', String(ordning.length),
    '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', '-movflags', '+faststart', out]);
  await fsp.rm(tmp, { recursive: true, force: true });
  return out;
}
/** Planerar en väntbitskandidat: wan3 auto_1080p, 5 s, utan ljud, första = sista ruta = VILA (gratis, idempotent). */
async function planeraVantbit(ctx, { id, nr, vila, text }) {
  if (!PLANERBAR.has((await jobbStatus(ctx, id)).status)) return;
  await planeraJobb(ctx, { id, steg: 'dealer', endpoint: '/v1/image_to_video', model: 'wan3', credits: wan3(5), text,
    refs: { vila }, body: { model: 'wan3', promptText: VANTBITAR[nr].prompt, ratio: 'auto_1080p', duration: 5, audio: false, promptImage: [{ uri: { $ref: 'vila' }, position: 'first' }, { uri: { $ref: 'vila' }, position: 'last' }] } });
}
/**
 * Hämtar och mäter en väntbitskandidat: grön enhet och korrigering på kandidaten, sedan biten (vantbitKlipp) och samma krav
 * som vilovarianterna på biten (IoU ≥ 0,94 mot VILA i båda ändar, golv ≤ 0,5 %, klippkontrollen; beteendeGodkand).
 */
async function matVantbit(ctx, { id, kandidat, nr, vila, ref, kropp, gron }) {
  const L = layout(ctx), j = await kor(ctx, id);
  if (j.status !== 'done') {
    const svar = felText(j.senasteAvvisning ?? j.fel) || (j.failure ? String(j.failure).slice(0, 300) : '');
    return { kandidat, status: j.status, ...(svar ? { svar } : {}), uppgiven: uppgiven(j) };
  }
  const hel = await till24(ctx, j.output, join(L.dealerSteg, `${id}-hel.mp4`));
  const gronRad = await gronKandidat(ctx, hel, gron);
  const korr = await korrigeraKandidat(ctx, hel, ref);
  const fil = await vantbitKlipp(ctx, hel, join(L.dealerSteg, `${id}.mp4`));
  const region = VANTBITAR[nr].region, reg = kropp.regioner[region];
  const matt = await dealerklipp(ctx, fil, vila, { regions: { [region]: reg } });
  const r = await rorelse(ctx, fil, { crop: [reg[0], reg[1], reg[2] - reg[0], reg[3] - reg[1]] });
  const kk = await kontrolleraKlipp(ctx, fil, ref);
  const rad = { kandidat, fil, status: 'done', rutor: VANTBIT_RUTOR, iouForsta: matt.iouForstaVila, iouSista: matt.iouSistaVila, golvMaxPct: matt.golvMaxPct, regionLuma: r.motion,
    // Biten är skuren ur den korrigerade kandidaten: korrigeringen står på bitens bytes, så att slutkontrollen inte gör om den.
    regionSiluettPct: matt.siluettAndringPct[region], klippkontroll: kk, korrigering: { ...korrRad(korr), sha256: sha256File(fil) }, ...(gronRad ? { gronEnhet: gronRad } : {}) };
  return { ...rad, godkand: beteendeGodkand(rad) };
}
/** Väntbitens krav i en mening (journalen). */
const VANTBIT_REGEL = `rutorna 0–${VANTBIT_UT - 1} och tillbaka (${VANTBIT_RUTOR} rutor); på biten IoU ≥ 0,94 mot VILA i första och sista rutan, golv ≤ 0,5 %, ${KONTROLL_REGEL}; mest rörelse (luma) i målregionen vinner. Klarar ingen kraven levereras ingen väntbit (dealern blir klar ändå)`;
/** Planerar grundloopens kandidater: wan3 auto_1080p, 5 s, utan ljud, första = sista ruta = VILA (gratis, idempotent). */
async function planeraGrundloop(ctx, { prefix, vila, bokst }) {
  for (const c of bokst) {
    await planeraJobb(ctx, { id: `${prefix}-${c}`, steg: 'dealer', endpoint: '/v1/image_to_video', model: 'wan3', credits: wan3(5), text: `grundloop (bara andas) kandidat ${c}`,
      refs: { vila }, body: { model: 'wan3', promptText: ANDNING_PROMPT, ratio: 'auto_1080p', duration: 5, audio: false, promptImage: [{ uri: { $ref: 'vila' }, position: 'first' }, { uri: { $ref: 'vila' }, position: 'last' }] } });
  }
}
/** Skickar (om planerat), hämtar och mäter grundloopens kandidater. Svarar { rader, vald, regel }; vald är den bästa godkända eller null. */
async function valjGrundloop(ctx, { prefix, vila, bokst, kropp, bank, gron = null }) {
  const L = layout(ctx), h = kropp.regioner.hander, crop = [h[0], h[1], h[2] - h[0], h[3] - h[1]];
  const ref = await vilaReferens(ctx, vila, { nara: bank.bordskant });
  const rader = [];
  for (const c of bokst) {
    const j = await kor(ctx, `${prefix}-${c}`);
    if (j.status !== 'done') {
      const svar = felText(j.senasteAvvisning ?? j.fel) || (j.failure ? String(j.failure).slice(0, 300) : '');
      rader.push({ kandidat: c, status: j.status, ...(svar ? { svar } : {}), uppgiven: uppgiven(j) });
      continue;
    }
    const fil = await till24(ctx, j.output, join(L.dealerSteg, `${prefix}-${c}.mp4`));
    // Grön enhet före mätningarna (förarbetade dealers): allt nedan mäter de bytes som levereras.
    const gronRad = await gronKandidat(ctx, fil, gron);
    // Korrigera före neka: en glidande bordskant flyttas till VILA:s rad innan något mäts.
    const korr = await korrigeraKandidat(ctx, fil, ref);
    const m = await dealerklipp(ctx, fil, vila, { regions: { hander: h } });
    const hand = await rorelse(ctx, fil, { crop }), hel = await rorelse(ctx, fil);
    // Slutkontrollen mot filmbanken (inte mot blocken eller VILA, som bär referensbildens fel): relingen i första, mittersta
    // och sista rutan. Vandrar den mer än toleransen underkänns kandidaten; en jämn rest bärs av dealerns ram.
    const inr = await matKlipp(ctx, fil, 120, bank);
    const kk = korr.kontroll ?? await kontrolleraKlipp(ctx, fil, ref);
    const rad = { kandidat: c, fil, status: 'done', iouForsta: m.iouForstaVila, iouSista: m.iouSistaVila, golvMaxPct: m.golvMaxPct,
      handSiluettPct: m.siluettAndringPct.hander, handLumaMaxPct: r3(hand.motion / 2.55), somMad: hel.seam, inramning: inr, klippkontroll: kk, korrigering: korrRad(korr), ...(gronRad ? { gronEnhet: gronRad } : {}) };
    rad.godkand = rad.iouForsta >= 0.94 && rad.iouSista >= 0.94 && rad.golvMaxPct <= 0.5 && rad.handSiluettPct < 1 && rad.handLumaMaxPct < 1.5
      && inr.rest !== null && inr.vandring <= BORDSKANT_TOLERANS && !inr.rutor.some(r => r.bordskant === null) && kk.godkand;
    rader.push(rad);
  }
  return { rader, vald: rader.filter(r => r.godkand).sort((a, b) => Math.abs(a.inramning.rest) - Math.abs(b.inramning.rest) || a.somMad - b.somMad)[0] ?? null, regel: GRUNDLOOP_REGEL };
}
/**
 * Grundloopens inramning för leveransen (steget klippkarta läser den): resten mot filmbanken och dealerns ram. Har VILA
 * eller referensbilden klarat spärren är ramen identitet (ramIdentitetSkal): grundloopen är låst mot VILA, så en rest är
 * då ett mätfel, och en ram efter den skulle flytta hela dealern och varje klipp utan passning (omätta, bakat tal).
 */
async function sparaGrundloop(ctx, fil, rad, { vila, bank }) {
  const rest = rad?.inramning?.rest ?? null;
  const vilaInramning = existsSync(vila) ? await matBild(ctx, vila, bank) : null;
  const ramIdentitet = ramIdentitetSkal(await subState(ctx), vilaInramning);
  const ram = ramIdentitet ? { s: 1, tx: 0, ty: 0 } : ramForRest(rest);
  await sub(ctx, { grundloop: { sha256: sha256File(fil), rest, ram, ramIdentitet, vilaInramning, inramning: rad?.inramning ?? null, at: new Date().toISOString() } });
  if (Math.abs(rest ?? 0) > BORDSKANT_TOLERANS) ctx.log(ramIdentitet ? `dealer: grundloopens bordskant mäts ${rest} px från filmbankens, men ${ramIdentitet}; dealerns ram är identitet.`
    : `dealer: grundloopens bordskant ligger ${rest} px från filmbankens; dealerns ram i leveransen flyttar den ${ram.ty} px.`);
}

/** Jobb-id för referensbild nummer nr (1 = den första, som tidigare). */
export const referensJobb = nr => (nr === 1 ? 'dealer-referensbild' : `dealer-referensbild-${nr}`);
const SPARR_REGEL = `nyckelprovet (torso ≥ 95 % opak, bakgrund ≥ 98 % bortnycklad) och inramningen mot filmbanken (bordskant ± ${BORDSKANT_TOLERANS} px, skons ände ± ${SKO_TOLERANS} px); högst ${REFERENS_FORSOK} bilder`;

/**
 * Referensbilden med spärren. Svarar {stopp} (stegets status när inget mer ska göras nu) eller {sha256}. Varje bild sparas
 * i 05-dealer/referensbilder/ och mäts i delsteg.json (referensbild.forsok). Idempotent: en redan bedömd bild bedöms inte
 * om, och en avbruten beställning (sending utan fil) beställs aldrig om automatiskt.
 */
async function referensbild(ctx, { F, n, portratt, plan }) {
  const L = layout(ctx);
  let st = await subState(ctx), s = await F.state();
  const forsok = () => st.referensbild?.forsok ?? [];
  const blocksStartade = Object.values(s?.blocks ?? {}).some(b => b?.taskId);
  const bank = await filmbankensLage(ctx);
  for (;;) {
    if (!s?.keyframe?.sha256) {
      const nr = forsok().length + 1;
      if (s?.keyframe?.taskId || st.referensbild?.status === 'sending') throw new Error(`dealer: referensbilden har ett skickat jobb (${s?.keyframe?.taskId ?? 'okänt task-id'}) utan fil. Kontrollera Runway-portalen; hämta bilden och kör "python cli.py split --name ${n} --keyframe <bild>" i Dealer Factory. Ingen ny beställning görs automatiskt.`);
      if (!ctx.send) { ctx.log(`dealer: referensbild ${nr} är planerad (inget skickat). Kör med --send.`); return { stopp: await setStep(ctx, 'dealer', { status: 'planerad' }) }; }
      await bestallReferensbild(ctx, { F, n, portratt, plan, nr });
      s = await F.state(); st = await subState(ctx);
    }
    const sha = s.keyframe.sha256;
    // En korrigerad bild som redan är installerad (state.keyframe) är godkänd och korrigeras inte om.
    const korrigerad = forsok().find(r => arInstallerad(r.korrigering, s.keyframe));
    if (korrigerad) {
      // Avbrott mellan fabrikens installation och bokföringen: bokför bildens sha256 nu.
      if (korrigerad.korrigering.sha256 !== sha) await bokforKorrigering(ctx, korrigerad.nr, { ...korrigerad.korrigering, sha256: sha }, { status: 'korrigerad', sha256: sha, korrigerad: korrigerad.nr });
      return { sha256: sha };
    }
    // Ett försök är bilden och dess beställning (två beställningar kan i princip ge samma bytes).
    let rad = forsok().find(r => r.sha256 === sha && (r.taskId ?? null) === (s.keyframe.taskId ?? null));
    if (!rad) {
      const keyframe = join(F.out, 'generated', 'dealer_keyframe.png');
      const nr = forsok().length + 1;
      const kopia = await copyInto(keyframe, join(L.dealerSteg, 'referensbilder', `${nr}-${sha.slice(0, 12)}.png`));
      const nyckel = await nyckelprov(ctx, keyframe), inr = await matBild(ctx, keyframe, bank);
      rad = { nr, jobb: referensJobb(nr), sha256: sha, taskId: s.keyframe.taskId ?? null, fil: basename(kopia), nyckelprov: nyckel, inramning: inr,
        godkand: nyckel.godkand && inr.godkand, at: new Date().toISOString() };
      st = await sub(ctx, { referensbild: { ...(st.referensbild ?? {}), status: 'bedömd', forsok: [...forsok(), rad], regel: SPARR_REGEL },
        nyckelprov: { ...nyckel, sha256: sha } });
      ctx.log(`dealer: referensbild ${nr}: bordskant ${inr.rutor[0].bordskant ?? '–'} (filmbanken ${bank.bordskant}), sko ${inr.rutor[0].sko ?? '–'}, hjässa ${inr.rutor[0].hjassa ?? '–'}, fingrar ${inr.rutor[0].fingrar ?? '–'}, nyckelprov ${nyckel.godkand ? 'ok' : 'underkänt'} → ${rad.godkand ? 'godkänd' : 'underkänd'}`);
    }
    const tvingad = (!rad.nyckelprov.godkand ? ['nyckelprov'] : []).concat(!rad.inramning.godkand ? ['inramning'] : []).every(t => ctx.tvinga?.includes(t));
    if (rad.godkand || tvingad) return { sha256: sha };
    // Blocken finns redan med en bild: ingen ny bild (det skulle göra blocken inaktuella). Bara nyckelprovet stoppar då.
    if (blocksStartade) {
      if (!rad.nyckelprov.godkand && !ctx.tvinga?.includes('nyckelprov')) return { stopp: await setStep(ctx, 'dealer', { status: 'stoppad', note: 'nyckelprov underkänt (--tvinga nyckelprov för att ändå köra)' }) };
      ctx.log(`dealer: referensbilden ligger utanför filmbankens inramning (${rad.inramning.fel.join('; ')}), men blocken är redan beställda; resten bärs av dealerns ram.`);
      return { sha256: sha };
    }
    // Korrigera före nästa beställning (Jakob 7 nov: korrigera i stället för att neka). Bilden som just underkändes, eller,
    // när alla bilder är beställda, försöken som klarat nyckelprovet med minst |rest| först. Lyckas det installeras den
    // korrigerade bilden i fabriken och blocken beställs på den, utan ny bild.
    const kandidater = forsok().length >= REFERENS_FORSOK ? korrigeringsOrdning(forsok()) : rad.nyckelprov.godkand ? [rad] : [];
    const nekade = [];
    for (const kandidat of kandidater) {
      const k = await korrigeraReferens(ctx, { F, n, rad: kandidat, bank });
      if (k.sha256) return { sha256: k.sha256 };
      nekade.push(`${kandidat.nr}: ${k.orsak}`);
    }
    st = await subState(ctx);
    if (forsok().length >= REFERENS_FORSOK) {
      const lista = forsok().map(r => `${r.nr}: ${r.inramning.rutor[0].bordskant ?? 'ingen reling'}${r.nyckelprov.godkand ? '' : ' (nyckelprov)'}`).join(', ');
      const varfor = nekade.length ? nekade.join('; ') : 'ingen bild klarade nyckelprovet';
      const note = `Referensbilden hamnade fel mot bordet i alla ${forsok().length} försök (bordskant ${lista}; filmbanken ${bank.bordskant} ± ${BORDSKANT_TOLERANS}). Inga block är beställda. Korrigeringen gick inte (${varfor}). Prova ett annat foto: rakt framifrån, hela överkroppen, armarna synliga.`;
      ctx.log(`dealer: ${note}`);
      return { stopp: await setStep(ctx, 'dealer', { status: 'stoppad', note, inramning: { forsok: forsok().length, bank: bank.bordskant } }) };
    }
    if (!ctx.send) { ctx.log(`dealer: referensbild ${rad.nr} underkänd (${[...rad.inramning.fel, ...(rad.nyckelprov.godkand ? [] : ['nyckelprov'])].join('; ')}); bild ${forsok().length + 1} är planerad (inget skickat).`); return { stopp: await setStep(ctx, 'dealer', { status: 'planerad', note: `referensbild ${rad.nr} underkänd` }) }; }
    await bestallReferensbild(ctx, { F, n, portratt, plan, nr: forsok().length + 1 });
    s = await F.state(); st = await subState(ctx);
  }
}

/**
 * Om fabrikens referensbild (state.keyframe) är försökets korrigerade bild: samma sha256, eller (avbrott mellan
 * installationen och bokföringen) inläst ur den korrigerade filen.
 */
export function arInstallerad(korrigering, keyframe) {
  if (!korrigering?.godkand || !keyframe?.sha256) return false;
  if (korrigering.sha256) return korrigering.sha256 === keyframe.sha256;
  return keyframe.source === 'provided' && !!keyframe.providedFrom && basename(String(keyframe.providedFrom).replaceAll('\\', '/')) === korrigering.fil;
}

/** Skriver försök nr:s korrigering i delsteg.json (och, när den är installerad, referensbildens status och nyckelprov). */
async function bokforKorrigering(ctx, nr, korrigering, referens = {}, extra = {}) {
  const rb = (await subState(ctx)).referensbild ?? {};
  return sub(ctx, { referensbild: { ...rb, ...referens, forsok: (rb.forsok ?? []).map(r => (r.nr === nr ? { ...r, korrigering } : r)) }, ...extra });
}

/**
 * Korrigerar försök rad (05-dealer/referensbilder/<rad.fil>) till filmbankens inramning (inramning.mjs
 * korrigeraReferensbild), prövar nyckelprovet på resultatet och installerar det i fabriken som referensbild
 * (cli.py split --keyframe: use_keyframe läser in bilden utan beställning, och split hoppar över block som inte finns;
 * "keyframe --keyframe" skulle också beställa en ny bild). Den korrigerade bilden sparas som <nr>-korrigerad-<sha12>.png
 * bredvid originalet, och raden får korrigering: {godkand, ankare, skala, flytt, fran, fil, sha256 (fabrikens
 * dealer_keyframe.png), …}. Svarar { sha256 } eller { orsak }. Gratis: inget skickas till Runway.
 */
async function korrigeraReferens(ctx, { F, n, rad, bank }) {
  const dir = join(layout(ctx).dealerSteg, 'referensbilder'), kalla = join(dir, rad.fil ?? '');
  const at = () => new Date().toISOString();
  const neka = async (orsak, extra = {}) => {
    await bokforKorrigering(ctx, rad.nr, { godkand: false, fran: rad.nr, orsak, ...extra, at: at() });
    ctx.log(`dealer: referensbild ${rad.nr} kunde inte korrigeras: ${orsak}`);
    return { orsak };
  };
  if (!rad.fil || !existsSync(kalla)) return neka('bilden saknas i 05-dealer/referensbilder');
  const tmp = join(dir, `${rad.nr}-korrigerad.tmp.png`);
  const k = await korrigeraReferensbild(ctx, kalla, tmp, bank);
  const tal = k.ankare ? { ankare: k.ankare, skala: k.skala, flytt: k.flytt } : {};
  if (!k.godkand) return neka(k.orsak, tal);
  const nyckel = await nyckelprov(ctx, tmp);
  if (!nyckel.godkand) { await rm(tmp, { force: true }); return neka(`nyckelprovet efter korrigeringen (torso ${nyckel.torsoOpakPct} % opak, bakgrund ${nyckel.bakgrundBortPct} % bortnycklad)`, tal); }
  const filSha = sha256File(tmp), fil = `${rad.nr}-korrigerad-${filSha.slice(0, 12)}.png`;
  await rename(tmp, join(dir, fil));
  const korrigering = { godkand: true, fran: rad.nr, ...tal, relingsSkala: k.relingsSkala, fingerSkala: k.fingerSkala, fil, filSha256: filSha, sha256: null,
    fore: k.fore, inramning: k.inramning, nyckelprov: nyckel, ...(k.provade?.length ? { provade: k.provade } : {}), at: at() };
  // Bokförd före installationen: ett avbrott däremellan känns igen på fabrikens providedFrom (arInstallerad).
  await bokforKorrigering(ctx, rad.nr, korrigering);
  await F.cli(['split', '--name', n, '--keyframe', join(dir, fil)]);
  const sha = (await F.state())?.keyframe?.sha256;
  need(sha, `dealer: fabriken läste inte in den korrigerade referensbilden (${fil})`);
  const text = `referensbild ${rad.nr} korrigerad: ${referensKorrigeringText(k)}`;
  await bokforKorrigering(ctx, rad.nr, { ...korrigering, sha256: sha }, { status: 'korrigerad', sha256: sha, korrigerad: rad.nr }, { nyckelprov: { ...nyckel, sha256: sha } });
  await setStep(ctx, 'dealer', { referenskorrigering: text });
  ctx.log(`dealer: ${text}`);
  return { sha256: sha };
}

async function bestallReferensbild(ctx, { F, n, portratt, plan, nr }) {
  const jobb = referensJobb(nr);
  const st = await subState(ctx);
  await sub(ctx, { referensbild: { ...(st.referensbild ?? {}), status: 'sending', nr, at: new Date().toISOString() } });
  await ctx.journal.plan({ steg: 'dealer', jobb, modell: 'gpt_image_2_5_flare', endpoint: '/v1/text_to_image (Dealer Factory)', planerat: PRIS.gpt_image_2_5_flare.credits, forvantat: PRIS.gpt_image_2_5_flare.forvantat, text: `cli.py keyframe --identity ${basename(portratt)} (bild ${nr} av högst ${REFERENS_FORSOK})` });
  const desc = `Dress the person as a calm professional blackjack dealer in a ${plan.tolkning.dealer.klader}.`;
  let s;
  try { await F.cli(['keyframe', '--name', n, '--identity', portratt, '--description', desc, '--yes'], { paid: true }); }
  catch (error) { s = await F.state(); await sub(ctx, { referensbild: { ...(await subState(ctx)).referensbild, status: s?.keyframe?.taskId ? 'submitted' : 'unknown', fel: error.message.slice(0, 400) } }); await ctx.journal.betalt({ steg: 'dealer', jobb, modell: 'gpt_image_2_5_flare', planerat: 8, utfall: 'OKÄNT UTFALL (fabriken avbröt; skickas inte om)', taskId: s?.keyframe?.taskId ?? null }); throw error; }
  s = await F.state();
  await sub(ctx, { referensbild: { ...(await subState(ctx)).referensbild, status: 'done', taskId: s.keyframe.taskId, credits: s.keyframe.credits, sha256: s.keyframe.sha256 } });
  await ctx.journal.betalt({ steg: 'dealer', jobb, modell: 'gpt_image_2_5_flare', planerat: 8, faktiskt: s.keyframe.credits, taskId: s.keyframe.taskId, utfall: 'BETALT', fil: s.keyframe.file });
}

/**
 * Kedjans filmbank (planens indata, kostnad.mjs filmbankAv) mot den hämtade banken och fabrikens dealer: en dealer görs på
 * en enda bank. Fabriken sparar bankens bankId i state.json när dealern skapas, så en påbörjad dealer byter aldrig bank
 * (en kedja från före Standard 2 har ingen filmbank i indata och är PAOW). Kastar innan något skickas.
 */
export async function kedjansFilmbank(ctx, F, ind) {
  const FB = filmbankAv(ind), bankPlan = await readJson(join(ctx.roots.bank, 'plan.json'), null);
  need(bankPlan?.bankId === FB.bankId, `dealer: kedjans filmbank är ${FB.namn} (${FB.bankId}), men banken i ${ctx.roots.bank} är ${bankPlan?.bankId ?? 'tom'}. Inget skickas.`);
  const s = await F.state();
  need(!s?.bankId || s.bankId === FB.bankId, `dealer: ${ctx.namn} är påbörjad på filmbanken ${s?.bankId} i Dealer Factory, men kedjan har ${FB.bankId}. En dealer byter aldrig bank; inget skickas.`);
  return FB;
}

export async function dealer(ctx, { plan }) {
  const L = layout(ctx), F = df(ctx), n = ctx.namn, ind = plan.indata;
  // Blocken ur kedjans filmbank (PAOW block_01–05, Standard 2 block_01–10; längd och pris är bankens).
  const BLOCK = (await kedjansFilmbank(ctx, F, ind)).block;
  await ensureDir(L.dealerSteg);
  let st = await subState(ctx);
  const portratt = join(L.portratt, existsSync(join(L.portratt, 'portratt.png')) ? 'portratt.png' : 'portratt.jpg');
  if (!existsSync(portratt)) throw new Error('dealer: porträttet saknas (kör steg 1 först)');

  // a–b. Referensbilden och spärren före blocken. Fabriken beställer ALLTID en ny bild vid "keyframe". Varje bild prövas
  // gratis: nyckelprovet (färg) och inramningen mot filmbanken (bordskant 737 ± 4 och skons ände, inramning.mjs).
  // Underkänd bild = en ny bild (högst REFERENS_FORSOK bilder, 6–8 credits styck) i stället för fem block på en bild som
  // blocken sedan förstärker (cirka 1 100 credits). Är blocken redan beställda görs ingen ny bild: spärren mäter bara,
  // och resten bärs av dealerns ram i leveransen (grundloopens slutkontroll nedan).
  const kf = await referensbild(ctx, { F, n, portratt, plan });
  if (kf.stopp) return kf.stopp;
  let s = await F.state();
  st = await subState(ctx);

  // c. Blocken (betalt, PAOW 1 176, Standard 2 högst 1 150 cr). Fabriken återupptar väntande jobb ur state.json utan ny debitering.
  const blocks = s.blocks ?? {};
  const kfSha = s.keyframe.sha256;
  const stale = Object.entries(blocks).filter(([, b]) => b.keyframeSha256 && b.keyframeSha256 !== kfSha).map(([k]) => k);
  if (stale.length && !ctx.tvinga?.includes('block')) throw new Error(`dealer: blocken ${stale.join(', ')} är gjorda med en annan referensbild och skulle köras om (dyrt). Stoppar; --tvinga block för att tillåta.`);
  const klara = b => blocks[b]?.status === 'SUCCEEDED' && blocks[b]?.keyframeSha256 === kfSha && existsSync(join(F.out, 'generated', 'blocks', `${b}.mp4`));
  const kvar = BLOCK.filter(b => !klara(b.block));
  if (kvar.length) {
    const utanTask = kvar.filter(b => !blocks[b.block]?.taskId).map(b => b.block);
    if (st.block?.status === 'sending' && utanTask.length && !ctx.tvinga?.includes('df-omstart')) throw new Error(`dealer: en tidigare fabrikskörning avbröts och ${utanTask.join(', ')} saknar task-id. Kontrollera Runway-portalen innan något skickas igen (--tvinga df-omstart).`);
    if (!ctx.send) { ctx.log(`dealer: ${kvar.length} block väntar (inget skickat). Kör med --send.`); return setStep(ctx, 'dealer', { status: 'planerad' }); }
    // Ankarbilderna (ankare.mjs) binder blocken: blocket med REDO-posen (bankens redoPose.block, block_01) görs först med
    // referensbilden vid varje VILA-gräns, som förut. Ur det tas dealerns två ankarbilder (VILA = ruta 0, REDO = den bästa
    // REDO-rutan), och övriga block får VILA-ankaret vid varje VILA-gräns och REDO-ankaret vid varje REDO-gräns
    // (nyckelbilder i par, nyckelbilder.mjs; högst fem per anrop). Alla aleph2-anrop i dealern har samma seed (dealerSeed,
    // ur namnet), så att blocken inte får var sin slumpad tolkning. Planen skrivs till fabrikens mapp och följer med
    // anropet; journalen säger vilka nyckelbilder och vilket seed varje block fick.
    const bankPlan = await readJson(join(ctx.roots.bank, 'plan.json'), null), seed = dealerSeed(n), V = ankarVagar(ctx);
    const korBlock = async (lista, bilder) => {
      const nbPlan = blockNyckelbilder(bankPlan, bilder), nbFil = join(F.out, 'nyckelbilder.json');
      await writeJson(nbFil, nbPlan);
      const utan = lista.filter(x => !blocks[x.block]?.taskId).map(x => x.block);
      for (const b of lista.filter(x => !blocks[x.block]?.taskId)) {
        const nb = nbPlan.block[b.block];
        await ctx.journal.plan({ steg: 'dealer', jobb: `dealer-${b.block}`, modell: 'aleph2', endpoint: '/v1/video_to_video (Dealer Factory)', ...(nb ? { planerat: aleph2(nb.kallaRutor / 24).ovre, forvantat: aleph2(nb.kallaRutor / 24).forvantat } : { planerat: b.ovre, forvantat: b.forvantat }),
          text: `cli.py generate --keyframes --seed ${seed}${nb ? `; nyckelbilder ${nyckelbildText(nb)}` : ''}` });
      }
      await sub(ctx, { block: { status: 'sending', utanTask: utan, nyckelbilder: nbPlan, seed, at: new Date().toISOString() } });
      try { await F.cli(['generate', '--name', n, '--yes', '--keyframes', nbFil, '--seed', String(seed), '--blocks', ...lista.map(x => x.block)], { paid: true }); }
      catch (error) {
        const after = (await F.state()).blocks ?? {};
        for (const b of utan) if (!after[b]?.taskId) await ctx.journal.betalt({ steg: 'dealer', jobb: `dealer-${b}`, modell: 'aleph2', planerat: BLOCK.find(x => x.block === b).ovre, utfall: 'OKÄNT UTFALL (fabriken avbröt utan task-id; skickas inte om automatiskt)' });
        throw error;
      }
      const after = (await F.state()).blocks;
      for (const b of lista) await ctx.journal.betalt({ steg: 'dealer', jobb: `dealer-${b.block}`, modell: 'aleph2', planerat: b.ovre, faktiskt: after[b.block]?.credits ?? null, taskId: after[b.block]?.taskId ?? null, utfall: after[b.block]?.status === 'SUCCEEDED' ? 'BETALT' : `BETALT? (${after[b.block]?.status})` });
    };
    const redoBlock = bankPlan?.redoPose?.block ?? 'block_01';
    const forst = kvar.filter(b => b.block === redoBlock), sedan = kvar.filter(b => b.block !== redoBlock);
    if (forst.length) await korBlock(forst, { VILA: 'referensbild' });
    if (sedan.length) {
      const ank = await sakraAnkare(ctx, { vilaPose: join(F.out, 'generated', 'pose', `${n}_vila.png`), blockDir: join(F.out, 'generated', 'blocks'), bankPlan, bankRoot: ctx.roots.bank, tidigare: await readJson(V.json, null) });
      if (ank) await skrivAnkare(ctx, ank);
      else ctx.log(`dealer: ankarbilderna saknas (${redoBlock} gav ingen VILA-posebild); blocken får referensbilden vid VILA-gränserna som förut`);
      await korBlock(sedan, ank ? { VILA: V.VILA, ...(ank.redo ? { REDO: V.REDO } : {}) } : { VILA: 'referensbild' });
    }
    await sub(ctx, { block: { status: 'done', seed, at: new Date().toISOString() } });
  }

  // d–g. Efterarbete (gratis), en gång per blockuppsättning. blockSigUt är blocken efter golvfixen och grön enhet, så att
  // ett nytt försök på samma (redan efterarbetade) block inte gör om efterarbetet.
  st = await subState(ctx);
  const blockSig = BLOCK.map(b => sha256File(join(F.out, 'generated', 'blocks', `${b.block}.mp4`)).slice(0, 12)).join(',');
  if (st.efterarbete?.blockSig !== blockSig && st.efterarbete?.blockSigUt !== blockSig) {
    const skr = skriptVagar(ctx);
    const golv = {};
    for (const b of BLOCK) {
      const file = join(F.out, 'generated', 'blocks', `${b.block}.mp4`);
      const { stdout } = await run(ctx.tools.python, ['-I', skr.scanKey, ctx.tools.ffmpeg, file], { env: { SCAN_Y: '1450' } });
      golv[b.block] = Number((/kvar max ([\d.]+) %/.exec(stdout) ?? [])[1] ?? NaN);
    }
    const lagas = Object.entries(golv).filter(([, v]) => !(v <= 0.5)).map(([k]) => k);
    if (lagas.length) {
      const orig = await ensureDir(join(L.dealerSteg, 'original_fore_golvfix'));
      for (const b of lagas) {
        const file = join(F.out, 'generated', 'blocks', `${b}.mp4`);
        if (!existsSync(join(orig, `${b}.mp4`))) await copyInto(file, join(orig, `${b}.mp4`));
        await run(ctx.tools.python, ['-I', skr.patchFloor, ctx.tools.ffmpeg, join(orig, `${b}.mp4`), join(ctx.roots.bank, 'motion_blocks', `${b}.mp4`), file, '1450'], { log: ctx.log });
      }
    }
    // Grön enhet (gronenhet.mjs) på blocken efter golvfixen och före split: fabrikens klipp, VILA och REDO klipps sedan ur
    // de förarbetade blocken, så att klippkontrollen, inramningen och passningen mäter de bytes som levereras. Originalen
    // sparas i 05-dealer/original_fore_gronenhet/. Ett block där en spärr slår till lämnas oförändrat (loggrad).
    const gronSkydd = ind.gronSkydd !== false, gron = {};
    for (const b of BLOCK) {
      gron[b.block] = await gronEnhet(ctx, join(F.out, 'generated', 'blocks', `${b.block}.mp4`), { skydd: gronSkydd,
        original: join(L.dealerSteg, 'original_fore_gronenhet', `${b.block}.mp4`), tidigare: st.efterarbete?.gronEnhet?.block?.[b.block] });
    }
    const gronNya = Object.values(gron).some(r => r.status === 'forarbetad');
    if (lagas.length || gronNya) await F.cli(['split', '--name', n]);
    // MP4-läsaren (repots inspectMp4Timing) och omkodning utan B-rutor för underkända klipp.
    const tc = await run('node', [skr.timing, ctx.roots.repo, join(F.out, 'generated', 'assets')], { allowFail: true });
    const fel = [...tc.stdout.matchAll(/^FEL (\S+)\.mp4:/gm)].map(m => m[1].replace(new RegExp(`^${n}_`), ''));
    if (fel.length) await F.script(skr.reencode, [n, ...fel]);
    await F.script(skr.exportAdmin, [n, ind.adminId]);
    const ver = await run('node', [skr.verify, ctx.roots.repo, F.out, ind.adminId], { allowFail: true });
    const verifyOk = ver.code === 0 && !/^FEL /m.test(ver.stdout + ver.stderr);
    // Blockens inramning mot filmbanken (gratis, bara mätning: blocken är betalda). Ett block vars reling vandrar eller
    // ligger fel står i delsteg.json och loggen; dess klipp görs om med steget omgor.
    const bank = await filmbankensLage(ctx), blockInramning = {};
    for (const b of BLOCK) {
      const file = join(F.out, 'generated', 'blocks', `${b.block}.mp4`);
      try { const info = await probe(ctx, file); blockInramning[b.block] = await matKlipp(ctx, file, info.frames ?? 2, bank); }
      catch (error) { blockInramning[b.block] = { godkand: false, fel: [`omätbar: ${String(error.message).slice(0, 120)}`] }; }
    }
    const fela = Object.entries(blockInramning).filter(([, v]) => !v.godkand);
    if (fela.length) ctx.log(`dealer: blockens inramning mot filmbanken: ${fela.map(([k, v]) => `${k} ${v.fel.join(', ')}`).join('; ')}. Gör om klippen med steget omgor.`);
    const blockSigUt = BLOCK.map(b => sha256File(join(F.out, 'generated', 'blocks', `${b.block}.mp4`)).slice(0, 12)).join(',');
    const gronEnhetRad = { version: GRON_ENHET_VERSION, skydd: gronSkydd, regel: GRON_ENHET_REGEL, block: gron,
      forarbetade: Object.keys(gron).filter(b => gron[b].status === 'forarbetad'), msPerRuta: Math.max(0, ...Object.values(gron).map(r => r.msPerRuta ?? 0)) };
    await sub(ctx, { efterarbete: { blockSig, blockSigUt, golv, golvLagade: lagas, gronEnhet: gronEnhetRad, bf0: fel, verifyAdminImport: verifyOk ? 'OK' : 'FEL', verifyUtdrag: (ver.stdout + ver.stderr).slice(-1200), blockInramning, at: new Date().toISOString() } });
    if (!verifyOk) { ctx.log('dealer: verify-admin-import underkände exporten; se 05-dealer/delsteg.json'); return setStep(ctx, 'dealer', { status: 'stoppad', note: 'verify-admin-import FEL' }); }
    // Leveransen i Orbit-format: hela verktygsmappen till ny-dealer/<namn>/.
    for (const d of ['admin_export', 'generated', 'qa']) if (existsSync(join(F.out, d))) await cp(join(F.out, d), join(L.dealer, d), { recursive: true, force: true });
    for (const f of ['state.json', 'dealer_manifest.json']) if (existsSync(join(F.out, f))) await copyInto(join(F.out, f), join(L.dealer, f));
    await copyInto(join(L.dealer, 'admin_export', 'filmed_profile.json'), join(L.dealer, 'filmed_profile.json'));
    // Fabrikens klipp i förteckningen: ett klipp är förarbetat när dess block är det (bankens plan.json, segment → block).
    await noteraGronEnhet(ctx, await fabrikensGronRader(ctx, gron), { skydd: gronSkydd });
  }
  const gronDealer = gronLage(await subState(ctx));

  const vila = join(L.dealer, 'generated', 'pose', `${n}_vila.png`);
  // Ankarbilderna (ankare.mjs, gratis): VILA och REDO ur de efterarbetade blocken, ny-dealer/<namn>/ankare/. Klippen
  // snäpps mot dem i slutet av steget (ankraLeverans), när klippkontrollen har godkänt dem.
  await ankarna(ctx, F, vila);
  // Klippkontrollen (gratis) på fabrikens klipp efter split och Admin-exporten: bakgrunden, glidningen och skalan i varje
  // klipp. Först korrigeras en glidning inom taket på pixlarna (korrigeraFabriken: generated/assets, sedan ny Admin-export
  // och verify-admin-import). Kontrollen görs om (för nya eller ändrade klipp) i slutet av steget, och ett underkänt klipp
  // ger status delvis där.
  const bank = await filmbankensLage(ctx), ref = await vilaReferens(ctx, vila, { nara: bank.bordskant });
  await korrigeraFabriken(ctx, { F, ind, ref });
  const fabrikKontroll = await klippkontroll(ctx, { vila, bank, ref });
  if (fabrikKontroll.underkanda.length) ctx.log(`dealer: klippkontrollen underkände ${fabrikKontroll.underkanda.length} klipp: ${fabrikKontroll.rader.join('; ')}`);
  const kropp = await kroppsmatt(ctx, vila);
  await sub(ctx, { kropp });
  await ensureDir(join(L.dealer, 'vila')); await ensureDir(join(L.dealer, 'gest'));

  // h. Fabrikens vila (rör händerna) blir varianten ror-handerna (gratis).
  const ror = join(L.dealer, 'vila', `${n}_vila_ror-handerna_01.mp4`);
  if (!existsSync(ror)) { await copyInto(join(L.dealer, 'admin_export', 'klipp', `${n}_idle.mp4`), ror); await skrivV3(ctx, { kind: 'dealer-video', file: ror, recipeId: 'dealer-factory-split', sourceSha256: sha256File(vila), requireSilent: true }); }

  // i. Standardvilan (grundloopen): wan3 auto_1080p, 5 s, första = sista = VILA, som gesterna (betald).
  const bokst = Array.from({ length: ind.kandidater.beteende }, (_, i) => String.fromCharCode(97 + i));
  await planeraGrundloop(ctx, { prefix: 'dealer-andning', vila, bokst });

  // j. Beteenden och gest (betalda, wan3 auto_1080p, första = sista = VILA).
  const typer = [...ind.beteenden, ...(ind.gest ? ['gest'] : [])];
  for (const typ of typer) for (const c of bokst) {
    // Ett jobb som redan skickats behåller sin payload (en ändrad prompt, som gestens 2026-11-07, gäller nya jobb).
    if (!PLANERBAR.has((await jobbStatus(ctx, `dealer-${typ}-${c}`)).status)) continue;
    await planeraJobb(ctx, { id: `dealer-${typ}-${c}`, steg: 'dealer', endpoint: '/v1/image_to_video', model: 'wan3', credits: { ovre: 100, forvantat: 100 }, text: `${typ} kandidat ${c}`,
      refs: { vila }, body: { model: 'wan3', promptText: BETEENDE[typ].prompt, ratio: 'auto_1080p', duration: 5, audio: false, promptImage: [{ uri: { $ref: 'vila' }, position: 'first' }, { uri: { $ref: 'vila' }, position: 'last' }] } });
  }
  // Tal-kroppen (betald, wan3 auto_1080p 10 s, första = sista = VILA, läpparna stängda; talkropp.mjs): underlaget för de
  // bakade talklippen. Bara när planen har jobben (en plan från före 2026-11-07 har dem inte).
  const tkBokst = (plan.steg.find(s => s.id === 'dealer')?.jobb ?? []).filter(j => TALKROPP_JOBB.test(j.id)).map(j => j.id.slice(-1));
  if (tkBokst.length) await planeraTalkropp(ctx, { vila, bokst: tkBokst });
  // Väntbitarna (betalda, frivilliga): bara när planen har jobben (en plan från före 2026-11-07 har dem inte).
  const vbJobb = (plan.steg.find(s => s.id === 'dealer')?.jobb ?? []).map(j => VANTBIT_JOBB.exec(j.id)).filter(Boolean)
    .map(([id, nr, c]) => ({ id, nr: Number(nr), c })).filter(j => VANTBITAR[j.nr]);
  for (const j of vbJobb) await planeraVantbit(ctx, { id: j.id, nr: j.nr, vila, text: `väntbit ${j.nr} (${VANTBITAR[j.nr].beskrivning}) kandidat ${j.c}` });
  // k. Till bord och från bord (betalda, frivilliga): bara när planen har jobben (en plan från före 2026-11-06 har dem inte).
  // Kandidaterna ur planens jobb: dealer-tillbord-a-1 (helfigur, 2026-11-07) eller dealer-tillbord-a (från före); ankarets
  // ur dealer-helfigur-a (en äldre plan har inga, och tillbord.mjs tar då förvalet).
  const planJobb = plan.steg.find(s => s.id === 'dealer')?.jobb ?? [];
  const tbBokst = [...new Set(planJobb.map(j => /^dealer-tillbord-([a-z])(?:-1)?$/.exec(j.id)?.[1]).filter(Boolean))];
  const hfBokst = planJobb.map(j => /^dealer-helfigur-([a-z])$/.exec(j.id)?.[1]).filter(Boolean);
  const tbHf = hfBokst.length ? { hbokst: hfBokst } : {};
  if (!ctx.send) {
    if (tbBokst.length) await tillBord(ctx, { plan, vila, bokst: tbBokst, ...tbHf, till24, kor });
    ctx.log(`dealer: vila, beteenden, gest${tkBokst.length ? ', tal-kropp' : ''}${vbJobb.length ? ', väntbitar' : ''} och till/från bord är planerade (inget skickat). Kör med --send.`);
    return setStep(ctx, 'dealer', { status: 'delvis', note: 'fabriken klar; vila/beteenden planerade' });
  }
  // Grundloopen: lägst söm bland de godkända (VILA i båda ändar, händerna stilla). Klarar ingen kraven levereras ingen
  // (standardvilan levereras aldrig underkänd): steget blir delvis med en journalrad, och den görs om med steget omgor.
  const andasStd = join(L.dealer, 'vila', `${n}_vila_andning_01.mp4`);
  let vilaSvar = null;
  if (!existsSync(andasStd)) {
    const g = await valjGrundloop(ctx, { prefix: 'dealer-andning', vila, bokst, kropp, bank, gron: gronDealer });
    const vald = g.vald;
    if (vald) {
      await copyInto(vald.fil, andasStd);
      await noteraLevererad(ctx, `vila/${basename(andasStd)}`, vald);
      await skrivV3(ctx, { kind: 'dealer-video', file: andasStd, recipeId: 'dealer-clip-i2v', sourceSha256: sha256File(vila), requireSilent: true });
      await sparaGrundloop(ctx, andasStd, vald, { vila, bank });
    } else {
      vilaSvar = grundloopSvar(g.rader);
      ctx.log(`dealer: ${vilaSvar}`);
    }
    await sub(ctx, { vila: { rader: g.rader, vald: vald?.kandidat ?? null, godkand: Boolean(vald), regel: g.regel } });
  }

  // Beteenden och gest: godkända (IoU ≥ 0,94 mot VILA i båda ändar, golv ≤ 0,5 %, klippkontrollen) med mest rörelse i
  // målregionen. Klarar ingen kraven levereras en vilovariant som kandidat (use manual) och gesten inte alls (valjBeteende).
  const region = REGION;
  const resultat = {};
  const kandidatRader = [];
  for (const typ of typer) {
    const ut = typ === 'gest' ? join(L.dealer, 'gest', `${n}_gest_mun_01.mp4`) : join(L.dealer, 'vila', `${n}_vila_${typ}_01.mp4`);
    if (existsSync(ut)) continue;
    const rader = [];
    for (const c of bokst) {
      const j = await kor(ctx, `dealer-${typ}-${c}`);
      if (j.status !== 'done') {
        const svar = felText(j.senasteAvvisning ?? j.fel) || (j.failure ? String(j.failure).slice(0, 300) : '');
        rader.push({ kandidat: c, status: j.status, ...(j.avvisningar ? { avvisningar: j.avvisningar } : {}), ...(svar ? { svar } : {}), uppgiven: uppgiven(j) });
        continue;
      }
      const fil = await till24(ctx, j.output, join(L.dealerSteg, `${typ}-${c}.mp4`));
      const gronRad = await gronKandidat(ctx, fil, gronDealer);
      const korr = await korrigeraKandidat(ctx, fil, ref);
      const reg = kropp.regioner[region[typ]];
      const m = await dealerklipp(ctx, fil, vila, { regions: { [region[typ]]: reg } });
      const r = await rorelse(ctx, fil, { crop: [reg[0], reg[1], reg[2] - reg[0], reg[3] - reg[1]] });
      const kk = korr.kontroll ?? await kontrolleraKlipp(ctx, fil, ref);
      rader.push({ kandidat: c, fil, status: 'done', iouForsta: m.iouForstaVila, iouSista: m.iouSistaVila, golvMaxPct: m.golvMaxPct, regionLuma: r.motion, regionSiluettPct: m.siluettAndringPct[region[typ]], klippkontroll: kk, korrigering: korrRad(korr), ...(gronRad ? { gronEnhet: gronRad } : {}) });
    }
    const v = valjBeteende(typ, rader), vald = v.vald;
    resultat[typ] = { rader, vald: vald?.kandidat ?? null, godkand: v.godkand, leverans: v.leverans, regel: `IoU ≥ 0,94 mot VILA i första och sista rutan, golv ≤ 0,5 %, ${KONTROLL_REGEL}; mest rörelse (luma) i målregionen vinner. `
      + 'Klarar ingen kraven levereras en vilovariant som underkänd kandidat (use manual, spelas inte av sig själv) och gesten inte alls',
      ...(vald ? {} : { uppgiven: rader.length > 0 && rader.every(r => r.uppgiven) }) };
    const fel = rader.map(r => `${r.kandidat}: ${beteendeFel(r).join(', ') || 'godkänd'}`).join('; ');
    if (!vald) {
      if (typ === 'gest' && rader.some(r => r.status === 'done')) ctx.log(`dealer: gesten levereras inte, ingen kandidat klarar kraven (${fel}); talfacken spelar gesten, så den levereras aldrig underkänd`);
      continue;
    }
    await copyInto(vald.fil, ut);
    await noteraLevererad(ctx, `${typ === 'gest' ? 'gest' : 'vila'}/${basename(ut)}`, vald);
    await skrivV3(ctx, { kind: 'dealer-video', file: ut, recipeId: 'dealer-clip-i2v', sourceSha256: sha256File(vila), requireSilent: true });
    if (v.leverans === 'kandidat') {
      const rad = `${typ} levereras som underkänd kandidat ${vald.kandidat} (use manual i vila.json, spelas inte av sig själv; ${fel}); gör om med steget omgor (klipp beteende:${typ})`;
      kandidatRader.push(rad);
      ctx.log(`dealer: ${rad}`);
    }
  }
  await sub(ctx, { beteenden: { ...(st.beteenden ?? {}), ...resultat } });
  const beteendeLage = (await subState(ctx)).beteenden ?? {};

  // Tal-kroppen efter gesten: frivillig för dealern (talfacken har den tysta gesten), så ett underkänt par stoppar inget.
  let tk = null;
  if (tkBokst.length) {
    tk = await talkropp(ctx, { vila, ref, kropp, bokst: tkBokst, till24, kor, uppgiven, gron: fil => gronKandidat(ctx, fil, gronDealer), korrigera: fil => korrigeraKandidat(ctx, fil, ref) });
    const tkVald = tk.vald ? tk.rader?.find(r => r.kandidat === tk.vald) : null;
    if (tkVald && tk.fil) await noteraLevererad(ctx, tk.fil, tkVald);
    await sub(ctx, { talkropp: tk });
    if (tk.status !== 'klar') ctx.log(`dealer: tal-kroppen ${tk.status === 'underkand' ? 'underkändes' : 'saknas'} (${(tk.rader ?? []).map(r => `${r.kandidat}: ${r.svar ?? r.status}${r.status === 'done' ? ` IoU ${r.iouForsta}/${r.iouSista}, mun ${r.munLuma}` : ''}`).join('; ')}); dealern blir klar ändå, men talen kan inte bakas förrän den görs om`);
  }

  // Väntbitarna efter gesten: frivilliga, så en väntbit som ingen kandidat klarar stoppar inget (den levereras inte).
  const vantbitRader = [];
  if (vbJobb.length) {
    const vb = { ...(st.vantbitar ?? {}) };
    for (const nr of [...new Set(vbJobb.map(j => j.nr))]) {
      const ut = join(L.dealer, 'vila', `${n}_vila_${vantbitTyp(nr)}_01.mp4`);
      if (existsSync(ut)) continue;
      const rader = [];
      for (const j of vbJobb.filter(row => row.nr === nr)) rader.push(await matVantbit(ctx, { id: j.id, kandidat: j.c, nr, vila, ref, kropp, gron: gronDealer }));
      const vald = [...rader.filter(r => r.godkand)].sort((a, b) => b.regionLuma - a.regionLuma)[0] ?? null;
      vb[nr] = { rader, vald: vald?.kandidat ?? null, godkand: Boolean(vald), regel: VANTBIT_REGEL,
        ...(vald ? {} : { uppgiven: rader.length > 0 && rader.every(r => r.uppgiven || r.status === 'done') }) };
      if (!vald) {
        if (rader.some(r => r.status === 'done')) vantbitRader.push(`väntbit ${nr} levereras inte (${rader.map(r => `${r.kandidat}: ${beteendeFel(r).join(', ') || r.status}`).join('; ')}); gör om med steget omgor (klipp vantbit:${nr})`);
        continue;
      }
      await copyInto(vald.fil, ut);
      await noteraLevererad(ctx, `vila/${basename(ut)}`, vald);
      await skrivV3(ctx, { kind: 'dealer-video', file: ut, recipeId: 'dealer-clip-i2v', sourceSha256: sha256File(vila), requireSilent: true });
    }
    await sub(ctx, { vantbitar: vb });
    for (const rad of vantbitRader) ctx.log(`dealer: ${rad}`);
  }

  // Till bord och från bord efter gesterna: de är frivilliga och påverkar aldrig om dealern är klar.
  let tb = null;
  if (tbBokst.length) {
    tb = await frivilligaTillBord(ctx, { tidigare: st.tillbord ?? null, kor: () => tillBord(ctx, { plan, vila, bokst: tbBokst, ...tbHf, till24, kor, kontroll: (fil, situation) => kontrolleraScenklipp(ctx, fil, { ...ref, situation }) }) });
    await sub(ctx, { tillbord: tb });
    if (tb.status !== 'klar') ctx.log(`dealer: till/från bord ${tb.status}${tb.fel ? `: ${tb.fel}` : tb.orsak ? `: ${tb.orsak}` : ''} (frivilliga; dealern påverkas inte)`);
  }

  // vila.json (importens schema per variant och vilosekvensen: rotation och varje rads plats i den, VILA_SEKVENS).
  const varianter = [['ror-handerna', `${n}_vila_ror-handerna_01.mp4`], ...ind.beteenden.map(b => [b, `${n}_vila_${b}_01.mp4`]),
    ...OMGOR_VANTBITAR.map(nr => [vantbitTyp(nr), `${n}_vila_${vantbitTyp(nr)}_01.mp4`])].filter(([, f]) => existsSync(join(L.dealer, 'vila', f)));
  // Tal-kroppen ligger i vila/ (klippkartan gör varje vila/-klipp till en variant) och står här som manuell variant, så att
  // importen ger den ett eget video-id utan att den någonsin spelas automatiskt.
  const talkroppRad = existsSync(join(L.dealer, 'vila', talkroppFil(n))) ? [{ file: talkroppFil(n), ...TALKROPP_VILA }] : [];
  await writeJson(join(L.dealer, 'vila.json'), { schemaVersion: 1, dealer: n,
    note: `Snabbläget: standardvilan är vila/${n}_vila_andning_01.mp4 (wan3, bara andas, första = sista ruta = VILA; klippkartans vila[0]) och står därför inte här. Varianterna nedan är role variant. rotation och varje rads rotation är vilosekvensen (vikt, fas, huvud, lugn) som importen gör vilopolicyn av; use och automatic är för en läsare utan sekvensen (robot/vila.json). Väntbitarna (vantbit-<n>) spelas bara medan spelaren bestämmer sig. En variant med use manual och "underkänd kandidat" i beskrivningen klarade inte kraven och spelas inte av sig själv.${talkroppRad.length ? ` ${talkroppFil(n)} är tal-kroppen (underlag för bakat tal), use manual.` : ''}`,
    rotation: { base: { ...VILA_ROTATION.base } },
    variants: [...varianter.map(([b, file]) => vilaVariantRad(b, file, { kandidat: beteendeLage[b]?.leverans === 'kandidat' })), ...talkroppRad] });
  // Klart = standardvilan och gesten finns (importen kräver båda: klippkartans vila[0] och talfacken). En beteendevariant
  // (blinkar, kliar-huvud) som inte gick att göra (alla kandidater avvisade två gånger, eller misslyckade hos Runway)
  // utelämnas med en rad om vad som saknas; importen tar dealern utan den (vila.json och klippkartan listar bara filer
  // som finns).
  const fil = t => (t === 'gest' ? join(L.dealer, 'gest', `${n}_gest_mun_01.mp4`) : join(L.dealer, 'vila', `${n}_vila_${t}_01.mp4`));
  const saknas = typer.filter(t => !existsSync(fil(t)));
  const utan = saknas.filter(t => t !== 'gest' && resultat[t]?.uppgiven);
  const varfor = t => resultat[t]?.rader?.find(r => r.svar)?.svar ?? resultat[t]?.rader?.map(r => `${r.kandidat}: ${beteendeFel(r).join(', ') || r.status}`).join('; ') ?? 'ej körd';
  const klart = existsSync(andasStd) && saknas.every(t => utan.includes(t));
  const kroppMatt = { crownY: kropp.crownY, handY: kropp.handY, waistY: kropp.waistY };
  const tillbordKlara = () => (tb?.klara ?? []).filter(sit => !scenBorta.some(r => r.situation === sit));
  const talkroppSteg = tk ? { status: tk.status, ...(tk.fil ? { fil: tk.fil, sha256: tk.sha256 } : {}) } : null;
  // Klippkontrollen över alla levererade klipp (fabrikens, vilan, gesten och till/från bord; bara nya eller ändrade mäts om). Ett underkänt
  // klipp ger delvis: kedjan stannar före klippkarta och import, och klippen görs om med steget omgor och Försök igen.
  // --tvinga klippkontroll släpper igenom dem (med raden kvar i noten). Före kontrollen korrigeras de levererade vilo- och
  // gestklippen som inte redan gått genom korrigeringen (ett nytt försök på en dealer från före korrigeringen).
  await korrigeraLevererade(ctx, { vila, ref });
  // Till och från bord (scen/) prövas också, men är frivilliga: ett underkänt klipp flyttas ur leveransen (till
  // 05-dealer/underkand-scen/) med en journalrad och stoppar aldrig dealern; paret görs om med omgor tillbord.
  const { kontroll, scen: scenUnderkanda } = delaUnderkanda(await klippkontroll(ctx, { vila, bank, ref }));
  const scenBorta = await flyttaUnderkandaScen(ctx, scenUnderkanda);
  // Ankarsnäppningen (ankare.mjs) på de godkända klippen: ruta 0 och sista rutan blir ankarbilden för klippets pose. Ett
  // klipp vars ände inte ligger i ankarets pose snäpps inte och stoppar dealern som klippkontrollen (gör om det med omgor).
  const ankring = await ankraLeverans(ctx, { F, ind, rels: leveransKlipp(L.dealer, ['admin_export/klipp', 'vila', 'gest']).map(f => f.rel).filter(rel => !kontroll.underkanda.includes(rel)) });
  if (ankring.felPose.length) { kontroll.underkanda.push(...ankring.felPose); kontroll.rader.push(...ankring.felRader); }
  const tillbord = tb ? { status: scenBorta.length && tillbordKlara().length < (tb.klara ?? []).length ? (tillbordKlara().length ? 'delvis' : 'utan') : tb.status, klara: tillbordKlara() } : null;
  const korrigering = korrigeringRader(await subState(ctx));
  const kontrollNote = kontroll.underkanda.length ? klippkontrollNote(kontroll) : null;
  const kontrollStoppar = Boolean(kontrollNote) && !ctx.tvinga?.includes('klippkontroll');
  if (kontrollNote) ctx.log(`dealer: ${kontrollNote}`);
  if (klart && !kontrollStoppar) {
    const rad = [utan.length ? `dealern är klar utan ${utan.join(' och ')} (${utan.map(t => `${t}: ${varfor(t)}`).join('; ')})` : null,
      ...kandidatRader, ...vantbitRader, kontrollNote ? `${kontrollNote} (släppt med --tvinga klippkontroll)` : null].filter(Boolean).join('; ') || null;
    if (rad) ctx.log(`dealer: ${rad}`);
    return setStep(ctx, 'dealer', { status: 'klar', kropp: kroppMatt, utan, note: rad, tillbord, talkropp: talkroppSteg, klippkontroll: kontroll.rader, korrigering, ankring: { ankrade: ankring.ankrade.length, felPose: ankring.felPose } });
  }
  const saknasNote = [vilaSvar, ...saknas.filter(t => !utan.includes(t)).map(t => `${t}: ${varfor(t)}`)].filter(Boolean).join('; ');
  if (saknasNote) ctx.log(`dealer: saknas ${saknasNote}`);
  const note = [kontrollStoppar ? kontrollNote : null, saknasNote ? `saknas ${saknasNote}` : null].filter(Boolean).join('. ');
  return setStep(ctx, 'dealer', { status: 'delvis', kropp: kroppMatt, utan, note: note || null, tillbord, talkropp: talkroppSteg, klippkontroll: kontroll.rader, korrigering, ankring: { ankrade: ankring.ankrade.length, felPose: ankring.felPose } });
}

// --- Ankarbilderna och ankarsnäppningen (ankare.mjs) ------------------------------------------------------------------
// ny-dealer/<namn>/ankare/: <namn>_vila.png, <namn>_redo.png och ankare.json (källa, sha256 och varje snäppt klipp:
// {status ankrad | oforandrad | fel-pose | nekad, start, slut, shaFore, sha256, ankare (ankarnas sha256), fore och efter
// (siluett-IoU och bildskillnad i ändarna), original}). Originalen före snäppningen sparas i 05-dealer/original_fore_ankring/.

/** Skriver ankare.json: ankarna ur sakraAnkare och de snäppta klippen (behålls; ett klipp med andra ankare snäpps om). */
async function skrivAnkare(ctx, doc, klipp = undefined) {
  const V = ankarVagar(ctx), gammal = await readJson(V.json, null);
  const ut = { ...doc, klipp: klipp ?? gammal?.klipp ?? {}, at: new Date().toISOString() };
  await writeJson(V.json, ut);
  return ut;
}
/** Ankarna (gratis) ur fabrikens efterarbetade block och VILA-posebilden; journalförs i delsteg.json ankare. */
async function ankarna(ctx, F, vila) {
  const V = ankarVagar(ctx);
  const doc = await sakraAnkare(ctx, { vilaPose: vila, blockDir: join(F.out, 'generated', 'blocks'), bankPlan: await readJson(join(ctx.roots.bank, 'plan.json'), null), bankRoot: ctx.roots.bank, tidigare: await readJson(V.json, null) });
  if (!doc) return null;
  const ut = await skrivAnkare(ctx, doc);
  await sub(ctx, { ankare: { vila: ut.vila, redo: ut.redo, regel: ut.regel, at: ut.at } });
  return ut;
}
/** Ankarnas signatur: ett klipp snäppt mot andra ankare (eller en annan version) snäpps om ur sitt original. */
const ankarSignatur = doc => `${ANKARE_VERSION}:${doc.vila?.sha256 ?? '-'}:${doc.redo?.sha256 ?? '-'}`;
/** Originalets plats för ett levererat klipp (rel som i klippkontrollen: admin_export/klipp/…, vila/…, gest/…). */
const ankarOriginal = (L, rel) => join(L.dealerSteg, 'original_fore_ankring', ...rel.split('/'));

/**
 * Ankarsnäppningen (gratis) över de godkända levererade klippen `rels` (fabrikens admin_export/klipp, vila/ och gest/;
 * till och från bord är redan ankrade i VILA-änden av tillbord.mjs). Varje ände med en känd pose (klippPoser) tonas mot
 * ankaret för posen (ankraKlipp), kortens landningsrutor ur dealerns filmade profil skyddas. En ände vars siluett-IoU mot
 * ankaret är under POS_GOLV snäpps inte (fel pose; svaret felPose stoppar dealern som klippkontrollen). Fabrikens klipp
 * snäpps i Dealer Factorys generated/assets och går sedan genom Admin-exporten och verify-admin-import (underkänt =
 * originalen tillbaka). Ett snäppt klipp ärver klippkontrollens rad, korrigeringens rad och grön enhet på sin nya sha256,
 * och vilo- och gestklippen får nya V3-manifest. Svarar { ankrade, felPose, nekade, rader }.
 */
async function ankraLeverans(ctx, { F, ind, rels }) {
  const L = layout(ctx), V = ankarVagar(ctx), doc = await readJson(V.json, null);
  if (!doc?.vila || !existsSync(V.VILA)) return { ankrade: [], felPose: [], nekade: [], rader: [], status: 'utan ankare' };
  const bild = { VILA: V.VILA, REDO: doc.redo && existsSync(V.REDO) ? V.REDO : null };
  const profil = await readJson(join(L.dealer, 'admin_export', 'filmed_profile.json'), null);
  const skydd = kortskydd(1080, 1920, profil?.positions && profil?.card ? { profil } : {});
  const sig = ankarSignatur(doc), klipp = { ...(doc.klipp ?? {}) }, nya = [], felPose = [];
  for (const rel of rels) {
    const fabrik = rel.startsWith('admin_export/klipp/');
    const fil = fabrik ? join(F.out, 'generated', 'assets', basename(rel)) : join(L.dealer, ...rel.split('/'));
    if (!existsSync(fil)) continue;
    const poser = klippPoser(rel) ?? [null, null], start = bild[poser[0]] ?? null, slut = bild[poser[1]] ?? null;
    const sha = sha256File(fil), gammal = klipp[rel], original = ankarOriginal(L, rel);
    if (gammal?.status === 'ankrad' && gammal.sha256 === sha && gammal.ankare === sig) continue;
    if (!start && !slut) { klipp[rel] = { status: 'oforandrad', orsak: `ingen ankarbild för klippets poser (${poser.join('→')})`, sha256: sha }; continue; }
    // Ett klipp snäppt mot andra ankare snäpps om ur sitt original; ett nytt (omgjort) klipp är sitt eget original.
    const omSnapp = gammal?.status === 'ankrad' && gammal.sha256 === sha && existsSync(original) && sha256File(original) === gammal.shaFore;
    const kalla = omSnapp ? original : fil;
    const shaFore = sha256File(kalla), n = (await probe(ctx, kalla)).frames;
    const andar = async f => ({ iouForsta: start ? await andeIou(ctx, f, 0, start) : null, iouSista: slut ? await andeIou(ctx, f, n - 1, slut) : null,
      skarvForsta: start ? await skarv(ctx, f, 0, start) : null, skarvSista: slut ? await skarv(ctx, f, n - 1, slut) : null });
    const fore = await andar(kalla);
    const rad = { start: poser[0], slut: poser[1], ankare: sig, shaFore, rutor: n, fore };
    if ((start && fore.iouForsta < POS_GOLV) || (slut && fore.iouSista < POS_GOLV)) {
      if (omSnapp) await copyInto(original, fil);
      klipp[rel] = { ...rad, status: 'fel-pose', sha256: sha256File(fil), orsak: `siluett-IoU ${fore.iouForsta ?? '–'}/${fore.iouSista ?? '–'} mot ankaret (golv ${POS_GOLV}): inte klippets pose, snäpps inte` };
      felPose.push(rel);
      continue;
    }
    if (!omSnapp) await copyInto(fil, original);
    try { await ankraKlipp(ctx, original, fil, { start, slut, skydd }); }
    catch (error) { await copyInto(original, fil); klipp[rel] = { ...rad, status: 'nekad', sha256: shaFore, orsak: `snäppningen misslyckades: ${String(error?.message ?? error).slice(0, 200)}` }; continue; }
    klipp[rel] = { ...rad, status: 'ankrad', sha256: sha256File(fil), efter: await andar(fil), original: `snabblage/05-dealer/original_fore_ankring/${rel}` };
    nya.push(rel);
  }
  const fabrikNya = nya.filter(rel => rel.startsWith('admin_export/klipp/')), nekade = [];
  if (fabrikNya.length) {
    const skr = skriptVagar(ctx);
    let fel = null;
    try {
      await F.script(skr.exportAdmin, [ctx.namn, ind.adminId]);
      const ver = await run('node', [skr.verify, ctx.roots.repo, F.out, ind.adminId], { allowFail: true });
      if (ver.code !== 0 || /^FEL /m.test(ver.stdout + ver.stderr)) fel = `verify-admin-import: ${(ver.stdout + ver.stderr).slice(-300)}`;
    } catch (error) { fel = `Admin-exporten: ${String(error?.message ?? error).slice(0, 300)}`; }
    if (fel) {
      for (const rel of fabrikNya) {
        await copyInto(ankarOriginal(L, rel), join(F.out, 'generated', 'assets', basename(rel)));
        klipp[rel] = { ...klipp[rel], status: 'nekad', sha256: klipp[rel].shaFore, orsak: `de snäppta klippen underkändes av ${fel}; originalen är återställda` };
        nekade.push(rel);
      }
      await F.script(skr.exportAdmin, [ctx.namn, ind.adminId]);
      ctx.log(`dealer: ankarsnäppningen av fabrikens klipp återställd (${fel})`);
    }
    await cp(join(F.out, 'admin_export'), join(L.dealer, 'admin_export'), { recursive: true, force: true });
    await cp(join(F.out, 'generated', 'assets'), join(L.dealer, 'generated', 'assets'), { recursive: true, force: true });
    await copyInto(join(L.dealer, 'admin_export', 'filmed_profile.json'), join(L.dealer, 'filmed_profile.json'));
    // Leveransens fil (admin_export/klipp) bär klippets sha256 i klippkartan.
    for (const rel of fabrikNya.filter(r => !nekade.includes(r))) { const lev = join(L.dealer, ...rel.split('/')); if (existsSync(lev)) klipp[rel].sha256 = sha256File(lev); }
  }
  const ankrade = nya.filter(rel => !nekade.includes(rel));
  for (const rel of ankrade.filter(r => !r.startsWith('admin_export/klipp/'))) {
    const fil = join(L.dealer, ...rel.split('/')), gammalV3 = await readJson(`${fil}.v3.json`, null);
    await skrivV3(ctx, { kind: 'dealer-video', file: fil, recipeId: gammalV3?.provenance?.recipeId ?? 'dealer-clip-i2v', sourceSha256: sha256File(V.VILA), requireSilent: true });
  }
  // Klippkontrollens, korrigeringens och grön enhets rader följer klippet till dess nya bytes (mätt före snäppningen).
  if (ankrade.length) {
    const st = await subState(ctx), kk = st.klippkontroll, korr = st.korrigering ?? {};
    for (const rel of ankrade) {
      const r = klipp[rel], fabrik = rel.startsWith('admin_export/klipp/');
      if (kk?.klipp?.[rel]?.sha256 === r.shaFore) kk.klipp[rel] = { ...kk.klipp[rel], sha256: r.sha256, ankrad: true };
      const [del, nyckel] = fabrik ? ['fabrik', `generated/assets/${basename(rel)}`] : ['leverans', rel];
      const k = korr[del]?.klipp?.[nyckel];
      if (k) korr[del].klipp[nyckel] = { ...k, ankradSha: fabrik ? sha256File(join(F.out, 'generated', 'assets', basename(rel))) : r.sha256 };
    }
    await sub(ctx, { ...(kk ? { klippkontroll: kk } : {}), korrigering: korr });
    await gronForKorrigerade(ctx, ankrade.map(rel => [klipp[rel].shaFore, klipp[rel].sha256, rel]));
  }
  await skrivAnkare(ctx, doc, klipp);
  const tal = (a, b) => `${a ?? '–'}/${b ?? '–'}`;
  const rader = [...ankrade.map(rel => { const r = klipp[rel]; return `${klippNamn(rel)}: ankrad (IoU ${tal(r.fore.iouForsta, r.fore.iouSista)} → ${tal(r.efter.iouForsta, r.efter.iouSista)}, skarv ${tal(r.fore.skarvForsta, r.fore.skarvSista)} → ${tal(r.efter.skarvForsta, r.efter.skarvSista)})`; }),
    ...felPose.map(rel => `${klippNamn(rel)}: ${klipp[rel].orsak}`), ...nekade.map(rel => `${klippNamn(rel)}: ${klipp[rel].orsak}`)];
  await sub(ctx, { ankring: { version: ANKARE_VERSION, regel: ANKARE_REGEL, ankrade: ankrade.length, felPose, nekade, at: new Date().toISOString() } });
  if (rader.length) ctx.log(`dealer: ankarsnäppningen: ${rader.join('; ')}`);
  return { ankrade, felPose, nekade, rader, felRader: felPose.map(rel => `${klippNamn(rel)}: ${klipp[rel].orsak}`) };
}

// --- Korrigera före neka (klippkontroll.mjs korrigeraKlipp) -----------------------------------------------------------
// delsteg.json korrigering: { fabrik: {klipp: {'generated/assets/<fil>': rad}}, leverans: {klipp: {'vila/<fil>' | 'gest/<fil>': rad}} }.
// En rad är klippets korrigering (status oforandrad | korrigerad | nekad, px, orsak, sha256 före och efter); den
// återanvänds så länge filen har radens bytes, så ett nytt försök mäter bara nya eller ändrade klipp.

/** Korrigera före neka på en kandidat (grundloopen, varianterna, gesten, tal-kroppen, omgor): på plats, före mätningarna. */
async function korrigeraKandidat(ctx, fil, ref) {
  const rad = await korrigeraKlipp(ctx, fil, ref);
  if (rad.status !== 'oforandrad') ctx.log(`dealer: ${korrigeringText(basename(fil), rad)}`);
  return rad;
}
/** Kandidatradens korrigering (delsteg.json): utan kontrollen, som står i klippkontroll. */
const korrRad = ({ kontroll, ...rad }) => rad;

/** En levererad kandidat: dess korrigering sparas under leveransens sökväg, så att journalen säger vad som flyttades. */
async function noteraLevererad(ctx, rel, kandidat, del = 'leverans') {
  if (!kandidat?.korrigering) return;
  const st = await subState(ctx), korr = st.korrigering ?? {};
  const rad = { ...kandidat.korrigering, fil: basename(rel), kontroll: kandidat.klippkontroll ?? null };
  await sub(ctx, { korrigering: { ...korr, [del]: { ...(korr[del] ?? {}), klipp: { ...(korr[del]?.klipp ?? {}), [rel]: rad } } } });
}

/** Journalens rader: vad som korrigerades (px) och vad som nekades (orsak), fabrikens klipp först. */
function korrigeringRader(st) {
  const rader = [];
  for (const del of ['fabrik', 'leverans']) for (const [rel, rad] of Object.entries(st.korrigering?.[del]?.klipp ?? {})) { const t = korrigeringText(rel, rad); if (t) rader.push(t); }
  return rader;
}

/** gron-enhet.json: ett korrigerat klipp ärver sitt originals rad (förarbetat eller inte) under sin nya sha256. */
async function gronForKorrigerade(ctx, par) {
  const doc = await readJson(join(layout(ctx).dealer, 'gron-enhet.json'), null);
  const rader = par.map(([fore, efter, fil]) => (doc?.klipp?.[fore] ? { fil, sha256: efter, status: doc.klipp[fore].status, ...(doc.klipp[fore].orsak ? { orsak: doc.klipp[fore].orsak } : {}) } : null)).filter(Boolean);
  if (rader.length) await noteraGronEnhet(ctx, rader);
}

/**
 * Fabrikens klipp (Dealer Factorys generated/assets): korrigeras på plats före Admin-exporten (fabrikens profil räknar
 * sha256 ur filerna), originalen i 05-dealer/original_fore_korrigering/generated/assets/. När något flyttats exporteras
 * klippen igen och prövas med verify-admin-import, som omgor; underkänns exporten återställs originalen och klippen
 * står som nekade. Därefter kopieras exporten till leveransen.
 */
async function korrigeraFabriken(ctx, { F, ind, ref }) {
  const L = layout(ctx), n = ctx.namn, st = await subState(ctx);
  const filer = leveransKlipp(F.out, ['generated/assets']).filter(({ rel }) => basename(rel).startsWith(`${n}_`));
  if (!filer.length) return null;
  const originalDir = join(L.dealerSteg, 'original_fore_korrigering');
  const k = await korrigeraFiler(ctx, filer, { ...ref, tidigare: st.korrigering?.fabrik ?? null, originalDir });
  if (k.nya.length) {
    const skr = skriptVagar(ctx);
    const aterstall = async () => { for (const rel of k.nya) await copyInto(join(originalDir, ...rel.split('/')), join(F.out, ...rel.split('/'))); };
    let fel = null;
    try {
      await F.script(skr.exportAdmin, [n, ind.adminId]);
      const ver = await run('node', [skr.verify, ctx.roots.repo, F.out, ind.adminId], { allowFail: true });
      if (ver.code !== 0 || /^FEL /m.test(ver.stdout + ver.stderr)) fel = `verify-admin-import: ${(ver.stdout + ver.stderr).slice(-300)}`;
    } catch (error) { fel = `Admin-exporten: ${String(error?.message ?? error).slice(0, 300)}`; }
    if (fel) {
      await aterstall(); await F.script(skr.exportAdmin, [n, ind.adminId]);
      for (const rel of k.nya) k.klipp[rel] = { ...k.klipp[rel], status: 'nekad', orsak: `den korrigerade filen underkändes av ${fel}; originalet är återställt`, sha256: k.klipp[rel].sha256Fore };
      ctx.log(`dealer: korrigeringen av fabrikens klipp återställd (${fel})`);
    } else {
      await cp(join(F.out, 'admin_export'), join(L.dealer, 'admin_export'), { recursive: true, force: true });
      await cp(join(F.out, 'generated', 'assets'), join(L.dealer, 'generated', 'assets'), { recursive: true, force: true });
      await copyInto(join(L.dealer, 'admin_export', 'filmed_profile.json'), join(L.dealer, 'filmed_profile.json'));
      await gronForKorrigerade(ctx, k.nya.map(rel => [k.klipp[rel].sha256Fore, k.klipp[rel].sha256, `admin_export/klipp/${basename(rel)}`]));
    }
  }
  const { nya, ...spara } = k;
  await sub(ctx, { korrigering: { ...((await subState(ctx)).korrigering ?? {}), fabrik: { ...spara, korrigerade: Object.keys(k.klipp).filter(rel => k.klipp[rel].status === 'korrigerad'), nekade: Object.keys(k.klipp).filter(rel => k.klipp[rel].status === 'nekad') } } });
  return k;
}

/**
 * De levererade vilo- och gestklippen (vila/, gest/): en kandidat är redan korrigerad före urvalet, så här flyttas bara
 * klipp som inte gått den vägen (fabrikens ror-handerna, en dealer från före korrigeringen). Ett korrigerat klipp får nytt
 * V3-manifest med originalets recept och sin rad i gron-enhet.json.
 */
async function korrigeraLevererade(ctx, { vila, ref }) {
  const L = layout(ctx), st = await subState(ctx);
  const k = await korrigeraFiler(ctx, leveransKlipp(L.dealer, ['vila', 'gest']), { ...ref, tidigare: st.korrigering?.leverans ?? null, originalDir: join(L.dealerSteg, 'original_fore_korrigering') });
  for (const rel of k.nya) {
    const fil = join(L.dealer, ...rel.split('/'));
    const gammal = await readJson(`${fil}.v3.json`, null);
    await skrivV3(ctx, { kind: 'dealer-video', file: fil, recipeId: gammal?.provenance?.recipeId ?? 'dealer-clip-i2v', sourceSha256: sha256File(vila), requireSilent: true });
  }
  if (k.nya.length) await gronForKorrigerade(ctx, k.nya.map(rel => [k.klipp[rel].sha256Fore, k.klipp[rel].sha256, rel]));
  const { nya, ...spara } = k;
  await sub(ctx, { korrigering: { ...((await subState(ctx)).korrigering ?? {}), leverans: spara } });
  return k;
}

/** Fabrikens levererade klipp (admin_export/klipp) med sitt blocks status i grön enhet: rader för gron-enhet.json. */
async function fabrikensGronRader(ctx, gron) {
  const L = layout(ctx), n = ctx.namn, dir = join(L.dealer, 'admin_export', 'klipp');
  const bankPlan = await readJson(join(ctx.roots.bank, 'plan.json'), null);
  const blockAv = {};
  for (const b of bankPlan?.blocks ?? []) for (const s of b.segments ?? []) blockAv[s.name] = b.block;
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => f.endsWith('.mp4')).map(f => {
    const b = blockAv[basename(f, '.mp4').slice(n.length + 1)], g = b ? gron[b] : null;
    return { fil: `admin_export/klipp/${f}`, sha256: sha256File(join(dir, f)), status: g?.status ?? 'okänt block', ...(g?.orsak ? { orsak: g.orsak } : {}) };
  });
}

/** Grön enhet på en kandidat eller ett omgjort klipp när dealern är förarbetad (gronLage); raden noteras i gron-enhet.json. */
async function gronKandidat(ctx, fil, gron) {
  if (!gron) return null;
  const rad = await gronEnhet(ctx, fil, { skydd: gron.skydd });
  await noteraGronEnhet(ctx, [rad]);
  return { status: rad.status, ...(rad.orsak ? { orsak: rad.orsak } : {}), msPerRuta: rad.msPerRuta ?? null };
}

/**
 * Klippkontrollen över dealerns levererade klipp (gratis; sparad i delsteg.json klippkontroll, och bara nya klipp mäts).
 * Korrigeringens egna slutkontroller (samma kontroll på samma bytes) räknas som tidigare mätningar, så ett klipp som
 * korrigeringen just mätt mäts inte en gång till; sha256 avgör vilken rad som gäller filen.
 */
async function klippkontroll(ctx, { vila, bank, ref }) {
  const L = layout(ctx), st = await subState(ctx);
  const tidigare = { vila: ref.vila, klipp: { ...(st.klippkontroll?.vila === ref.vila ? st.klippkontroll.klipp : {}) } };
  const korr = [...Object.entries(st.korrigering?.fabrik?.klipp ?? {}).map(([rel, r]) => [`admin_export/klipp/${basename(rel)}`, r]), ...Object.entries(st.korrigering?.leverans?.klipp ?? {})];
  for (const [rel, r] of korr) {
    const fil = join(L.dealer, ...rel.split('/'));
    if (!r?.kontroll || r.kontroll.matfel || r.vila !== ref.vila || !existsSync(fil) || tidigare.klipp[rel]?.sha256 === r.sha256) continue;
    if (sha256File(fil) === r.sha256) tidigare.klipp[rel] = { sha256: r.sha256, ...r.kontroll };
  }
  const k = await kontrolleraLeverans(ctx, { dealerDir: L.dealer, vilaPng: vila, tidigare, nara: bank.bordskant, referens: ref });
  await sub(ctx, { klippkontroll: { ...k, regel: KONTROLL_REGEL } });
  return k;
}

/**
 * Klippkontrollens resultat delat: { kontroll (utan till/från bord: de underkända som stoppar dealern), scen: [{rel, fel}] }.
 * Till och från bord (scen/) är frivilliga och stoppar aldrig dealern.
 */
export function delaUnderkanda(k) {
  const scen = k.underkanda.filter(rel => rel.startsWith('scen/')), ovriga = k.underkanda.filter(rel => !rel.startsWith('scen/'));
  return { kontroll: { ...k, underkanda: ovriga, rader: ovriga.map(rel => `${klippNamn(rel)}: ${k.klipp[rel].fel.join('; ')}`) },
    scen: scen.map(rel => ({ rel, fel: k.klipp[rel].fel })) };
}

/** Flyttar underkända till/från bord-klipp (och deras V3-manifest) ur leveransen till 05-dealer/underkand-scen/. */
async function flyttaUnderkandaScen(ctx, rader) {
  const L = layout(ctx), ut = [];
  for (const { rel, fel } of rader) {
    const fil = join(L.dealer, ...rel.split('/')), dir = await ensureDir(join(L.dealerSteg, 'underkand-scen'));
    for (const f of [fil, `${fil}.v3.json`]) if (existsSync(f)) { await rm(join(dir, basename(f)), { force: true }); await rename(f, join(dir, basename(f))); }
    const situation = /_scen_(enter|exit)_/.exec(rel)?.[1] ?? null;
    ctx.log(`dealer: till/från bord ${basename(rel)} underkänd av klippkontrollen (${fel.join('; ')}); flyttad ur leveransen till 05-dealer/underkand-scen/ (frivillig, dealern påverkas inte). Gör om paret med steget omgor (klipp tillbord)`);
    ut.push({ rel, situation });
  }
  return ut;
}

/** Stegets rad när klippkontrollen underkänner klipp: vad som ska göras först (noten kortas i /snabb), sedan klipp för klipp. */
export function klippkontrollNote(k) {
  const namn = [...new Set(k.underkanda.map(klippNamn))];
  const omgorbara = namn.filter(x => OMGOR_KLIPP.test(x)), andra = namn.filter(x => !OMGOR_KLIPP.test(x));
  const gor = [omgorbara.length ? `gör om ${omgorbara.join(', ')} med steget omgor` : null, andra.length ? `${andra.join(', ')} kan inte göras om med omgor` : null].filter(Boolean).join('; ');
  return `klippkontrollen underkände ${k.underkanda.length} klipp; ${gor}, och tryck sedan Försök igen. ${k.rader.join('; ')}`;
}

/**
 * Till bord och från bord i steget dealer (frivilliga). Med ctx.hoppa ['tillbord'] (snabbjobbets kostnadstak rymmer inte
 * paret efter det som redan betalats och resten av steget, kinds/snabb.mjs) skickas inget och paret blir overhoppad;
 * det som en tidigare körning mätt står kvar. Annars körs kor(); ett fel där (ett jobb med okänt utfall, en ändrad
 * payload) blir status fel, och jobbens status står kvar så att kostnadstaket räknar dem.
 */
export async function frivilligaTillBord(ctx, { tidigare = null, kor: korPar }) {
  if ((ctx.hoppa ?? []).includes('tillbord')) {
    return { ...(tidigare ?? {}), status: 'overhoppad', klara: [], orsak: 'kostnadstaket rymmer inte till och från bord efter det som redan betalats och resten av dealersteget' };
  }
  try { return await korPar(); }
  catch (error) { return { status: 'fel', fel: String(error?.message ?? error).slice(0, 300) }; }
}

// ---- omgor: gör om enskilda klipp för en dealer som redan finns ------------------------------------------------
// ctx.klipp = ['grundloop', 'pos5', …]. Grundloopen görs som i steget dealer (wan3, VILA först och sist). Ett blockklipp
// görs om med aleph2 på just sitt segment ur PAOW-banken, med dealerns posebild för segmentets startpose vid sekund 0
// (VILA = <namn>_vila.png, REDO = <namn>_redo.png, som videostudions dealerKeyframes), i stället för hela blocket.
// Ett segment under 2 s (Runways minsta aleph2-källa) skickas med blockets följande rutor till 49 rutor, och klippet
// skärs ur svarets början (omgorKalla, till24 kalla).
// Ett nytt klipp ersätter det gamla bara när det är godkänt; det gamla sparas i 05-dealer/ersatt/omgor<nr>/.
// Fabrikens klipp går sedan genom Admin-exporten och verify-admin-import igen (ny sha256 i den filmade profilen).
// Varje omgörning har ett nummer och egna jobb-id (omgor<nr>-…): en avbruten omgörning återupptas utan nytt anrop.
// tillbord gör om till och från bord (tillbord.mjs: ett helfigur-ankare och per riktning en wan3-del, en kandidat av varje,
// och en syntetisk övergång, 208 credits) för en dealer som redan finns, också en dealer vars plan är från före 2026-11-06; ett godkänt klipp
// ersätter det som finns.
//
// Hela blocket (block:block_01 … block:block_05, Empa 2026-11-07): aleph2 kan låta dealern växa i ett helt block (Empas
// block_03, 4–7 % från ruta 21), och då är alla blockets klipp fel. Blocket görs om som Dealer Factory gör det
// (pipeline.py _run_block, runway_dev.py create_video_edit: samma källa ur filmbanken, samma prompt, dealerns
// referensbild dealer_keyframe.png vid 0 s, outputFormat mp4) med ett nytt seed per omgörning, men som ett eget jobb
// (omgor<nr>-block_0N): request.json före anropet, ett anrop per jobb, och en avbruten omgörning hämtar bara. Fabrikens
// `generate --regenerate` skulle i stället flytta det gamla blocket och dess klipp åt sidan innan det nya finns och
// beställa igen vid varje ny körning. Det nya blocket får samma efterarbete som i steget dealer (golvfix, grön enhet),
// fabriken klipper blockets segment ur det (`split --blocks`), och varje klipp korrigeras och prövas med klippkontrollen
// som fabrikens klipp i steget dealer. Ett godkänt klipp ersätter det gamla, ett underkänt får tillbaka det gamla (de gamla
// sparas i ersatt/omgor<nr>/). Blockfilen är den nya när minst ett klipp ersattes, annars den gamla.

/**
 * Klippnamn som omgor tar: grundloopen, till och från bord, ett av fabrikens blockklipp (config.py FINAL_ASSET_ORDER utom
 * idle), ett helt block (block:block_01 … block:block_05) eller en vilovariant beteende:<namn> (wan3, VILA först och
 * sist, en kandidat, 100 credits), som också kan vara ny. Definitionen är packages/studio-registry/server/snabb-omgor.mjs,
 * som Studio-kontraktet också läser (omgorKlipp: dessutom inget helt block tillsammans med ett av dess egna klipp).
 */
export { OMGOR_KLIPP };
/** Vilovarianten i ett klippnamn beteende:<namn>, annars null. */
export const omgorBeteende = k => (typeof k === 'string' && k.startsWith('beteende:') ? k.slice('beteende:'.length) : null);
/** Blocket i ett klippnamn block:<block>, annars null. */
export const omgorBlock = k => (typeof k === 'string' ? /^block:(block_(?:0[1-9]|[1-9][0-9]))$/.exec(k)?.[1] ?? null : null);
/** Seedet för ett omgjort block: nytt för varje omgörning, samma när samma omgörning återupptas (request.json ändras inte). */
export const blockSeed = nr => 7000 + nr;
const blockklipp = k => k !== 'grundloop' && k !== 'tillbord' && k !== 'gest' && k !== 'talkropp' && !omgorNiva(k) && !omgorBeteende(k) && !omgorVantbit(k) && !omgorBlock(k);
/** Jobb-id för en omgjord vilovariant (omgor<nr>-beteende-<namn>) eller den tysta gesten (omgor<nr>-gest). */
const omgorBeteendeJobb = (pfx, k) => (k === 'gest' ? `${pfx}-gest` : `${pfx}-beteende-${omgorBeteende(k)}`);
/** Jobb-id för en omgjord väntbit (omgor<nr>-vantbit-<n>). */
const omgorVantbitJobb = (pfx, k) => `${pfx}-vantbit-${omgorVantbit(k)}`;
/** Kandidater per riktning när omgor gör till och från bord: ett par åt gången. */
export const OMGOR_TILLBORD_KANDIDATER = 1;
const POSE = /VILA|REDO/g;
/** Segmentets start- och slutpose ur bankens plan.json (lista, {start, end} eller text). */
export function segmentPoser(seg) {
  const p = seg?.poses;
  const ord = Array.isArray(p) ? p.map(String) : p && typeof p === 'object' ? [p.start ?? p.from, p.end ?? p.to].map(String) : typeof p === 'string' ? [p] : [];
  const hit = ord.join(' ').toUpperCase().match(POSE) ?? [];
  return hit.length ? [hit[0], hit[hit.length - 1]] : [null, null];
}
// Runway tar ingen aleph2-källa under 2 s: "Asset duration must be at least 2 seconds" (HTTP 400, inget debiterat;
// Arga Clownens pos5 och pos6, 39 rutor = 1,625 s, 2026-11-06). Ett blockklipp som är kortare skickas därför med
// blockets egna följande rutor till minst 2 s och en ruta (marginal mot avrundning i längden). Klippets rutor är
// källans första och oförändrade, startposen ligger kvar vid sekund 0, och resten av svaret skärs bort (till24 kalla).
/** Runways minsta källängd för aleph2 (/v1/video_to_video) i sekunder. */
export const ALEPH2_MIN_SEKUNDER = 2;
/** Minsta källa i rutor (24 fps): 2 s och en ruta. */
export const ALEPH2_MIN_RUTOR = ALEPH2_MIN_SEKUNDER * 24 + 1;
/**
 * Källan som omgor skickar för ett blockklipp ur bankens plan.json: { start, rutor (det som skickas), klipp (segmentets
 * rutor) } eller { fel } när blocket inte har rutor nog efter segmentet (då planeras inget och inget skickas).
 */
export function omgorKalla(block, seg) {
  const klipp = seg.endFrameExclusive - seg.startFrame, rutor = Math.max(klipp, ALEPH2_MIN_RUTOR);
  const blockRutor = Number(block?.frames) || null;
  if (blockRutor !== null && seg.startFrame + rutor > blockRutor) {
    return { fel: `${seg.name} (${klipp} rutor = ${r3(klipp / 24)} s) är kortare än Runways minsta längd ${ALEPH2_MIN_SEKUNDER} s för aleph2, och ${block.block} har bara ${blockRutor - seg.startFrame} rutor från segmentets start (behöver ${rutor}); inget planerat, inget skickat` };
  }
  return { start: seg.startFrame, rutor, klipp };
}
/**
 * Vad en omgörning kostar enligt prislistan: grundloopen k wan3-kandidater, ett blockklipp ett aleph2-jobb på källan som
 * skickas (minst 2 s), ett helt block aleph2 på källan som skickas när den är känd (`rutor`), annars blockets pris i kedjans
 * filmbank (kostnad.mjs FILMBANKER, det steget dealer räknar med; utan block PAOW:s).
 */
export function omgorKostnad({ klipp, kandidater, rutor = {}, block: tabell = FILMBANKER.paow.block }) {
  const block = k => tabell.find(b => b.block === omgorBlock(k));
  return klipp.map(k => (k === 'grundloop' ? { klipp: k, modell: 'wan3', ovre: kandidater * wan3(5).ovre, forvantat: kandidater * wan3(5).forvantat }
    // Till och från bord: helfigur-ankaret (en bild) och en wan3-del per riktning (tillbord.mjs; den andra delen är syntetisk
    // och gratis), OMGOR_TILLBORD_KANDIDATER av varje.
    : k === 'tillbord' ? { klipp: k, modell: 'wan3 + gpt_image_2_5_flare', ovre: OMGOR_TILLBORD_KANDIDATER * (2 * wan3(5).ovre + PRIS.gpt_image_2_5_flare.credits), forvantat: OMGOR_TILLBORD_KANDIDATER * (2 * wan3(5).forvantat + PRIS.gpt_image_2_5_flare.forvantat) }
      : omgorBeteende(k) || omgorVantbit(k) || k === 'gest' ? { klipp: k, modell: 'wan3', ovre: wan3(5).ovre, forvantat: wan3(5).forvantat }
        // Tal-kroppen: kandidaterna som grundloopen (kandidater.beteende), wan3 10 s var.
        : k === 'talkropp' ? { klipp: k, modell: 'wan3', ovre: kandidater * wan3(10).ovre, forvantat: kandidater * wan3(10).forvantat }
        : omgorBlock(k) ? { klipp: k, modell: 'aleph2', ...(rutor[k] ? aleph2(rutor[k] / 24) : { ovre: block(k).ovre, forvantat: block(k).forvantat }) }
          : { klipp: k, modell: 'aleph2', ...aleph2(Math.max(rutor[k] ?? 39, ALEPH2_MIN_RUTOR) / 24) }));
}
const AVSLUTAD = j => ['done', 'failed', 'cancelled'].includes(j.status) || (j.status === 'rejected' && (j.avvisningar ?? 0) >= 2);
// Ett jobb som kan vara skickat och ännu inte hämtat: en ny körning måste återuppta det, aldrig lämna det.
const I_FLYKT = j => ['sending', 'submitted', 'unknown'].includes(j.status);
/** Jobb-id för en omgörning (grundloopens kandidater, blockklippen, till och från bord, vilovarianterna, hela block, gesten). */
const omgorJobb = (pfx, klipp, bokst, tbBokst) => [...(klipp.includes('grundloop') ? bokst.map(c => `${pfx}-andning-${c}`) : []),
  ...klipp.filter(blockklipp).map(k => `${pfx}-${k}`), ...(klipp.includes('tillbord') ? tillBordJobb(tbBokst, pfx).map(j => j.id) : []),
  ...klipp.filter(omgorBeteende).map(k => `${pfx}-beteende-${omgorBeteende(k)}`), ...klipp.filter(omgorVantbit).map(k => omgorVantbitJobb(pfx, k)),
  ...klipp.filter(omgorBlock).map(k => `${pfx}-${omgorBlock(k)}`),
  ...(klipp.includes('gest') ? [`${pfx}-gest`] : []), ...(klipp.includes('talkropp') ? bokst.map(c => `${pfx}-talkropp-${c}`) : [])];
/**
 * Påfyllningen till en klippnivå (niva:<nivå>): de av nivåns klipp (snabb-omgor.mjs OMGOR_PAFYLLNING) som dealern inte har
 * levererade i tillståndet. En vilovariant som levererats som underkänd kandidat finns och görs inte om här.
 */
export function pafyllningKlipp(ctx, niva) {
  const L = layout(ctx);
  return (OMGOR_PAFYLLNING[niva] ?? []).filter(k => { const rel = omgorLeveransFil(k, ctx.namn); return !rel || !existsSync(join(L.dealer, ...rel.split('/'))); });
}
/**
 * Dealerns aktuella läge mot nästa klippnivå (steget klippkarta skriver det som artifacts/pafyllning.json, kinds/snabb.mjs):
 * planens nivå, nästa nivå och de av dess klipp som dealern saknar i tillståndet just nu. Admin läser bara det.
 */
export function pafyllningLage(ctx, omfattning) {
  const niva = clipTier(omfattning ?? undefined) ?? CLIP_TIER_DEFAULT, till = nextClipTier(niva);
  return { schema: 'snabb-pafyllning/1', omfattning: niva, till, saknas: till ? pafyllningKlipp(ctx, till) : [] };
}

// ---- omgörningens slutposkrav: relativt dealerns egna levererade klipp -----------------------------------------------
// Ett omgjort blockklipp prövades mot posebilden med IoU ≥ 0,94 i första och sista rutan. Det kravet nådde inte ens
// dealerns egna godkända fabriksklipp: aleph2 återvänder till filmbankens VILA och REDO, inte exakt till dealerns
// posebild (Empas VILA har armarna brett isär). Mätt 2026-11-07 (dealerklipp-IoU i klippets ändar mot posebilden):
// Empas levererade klipp i block 1, 2, 4 och 5 ligger på 0,888–0,954 i VILA-ändarna och 0,851–0,941 i REDO-ändarna, Robot
// (godkänd) ner till 0,891 i VILA och 0,835 i REDO, Vera 0,903 och 0,92. Empas omgjorda klipp (omgor 5d0bbdac) slutade på
// 0,79/0,88/0,92/0,78 och underkändes alla fyra. En fel pose (VILA mot REDO, mitt i en giv) ger 0,59–0,80.
// Kravet per pose är därför det lägsta som dealerns egna godkända fabriksklipp har i den posen, minus POS_IOU_MARGINAL,
// högst POS_IOU_TAK (det gamla kravet) och lägst POS_IOU_GOLV (under det är posen en annan). Utan levererade klipp i
// posen gäller POS_IOU_TAK som förut. Fabriksvägen (steget dealer och hela block) har inget sådant krav: där avgör
// klippkontrollen ensam.
/** Det gamla kravet och kravets tak. */
export const POS_IOU_TAK = 0.94;
/** Under detta är det inte samma pose (en fel pose ger 0,59–0,80 mot posebilden). */
export const POS_IOU_GOLV = 0.82;
/** Marginal under dealerns lägsta godkända klippände (mätbrus i siluetten mellan två tagningar av samma pose). */
export const POS_IOU_MARGINAL = 0.02;
/**
 * Kravet per pose ur dealerns levererade klippändar: rader [{pose: 'VILA' | 'REDO', iou}] → { VILA, REDO, underlag:
 * {VILA: {min, antal}, REDO: …} }.
 */
export function posKrav(rader, { tak = POS_IOU_TAK, golv = POS_IOU_GOLV, marginal = POS_IOU_MARGINAL } = {}) {
  const ut = { underlag: {} };
  for (const pose of ['VILA', 'REDO']) {
    const v = rader.filter(r => r.pose === pose && Number.isFinite(r.iou)).map(r => r.iou);
    const min = v.length ? Math.min(...v) : null;
    ut[pose] = min === null ? tak : r3(Math.min(tak, Math.max(golv, min - marginal)));
    ut.underlag[pose] = { min, antal: v.length };
  }
  return ut;
}
/**
 * Klippnamnen (fabrikens segment) som en tidigare omgörning har ersatt: delsteg.json omgor (klara och senaste, ersatt är
 * filnamn <namn>_<segment>.mp4) och efterarbete.omgjordaBlock (hela block). De är inte fabrikens egna klipp.
 */
export function omgjordaKlipp(st, n) {
  const filer = [...(st?.omgor?.klara ?? []), ...(st?.omgor?.senaste ? [st.omgor.senaste] : [])].flatMap(r => r.ersatt ?? []);
  const ur = filer.map(f => (f.startsWith(`${n}_`) && f.endsWith('.mp4') ? f.slice(n.length + 1, -4) : null)).filter(Boolean);
  return [...new Set([...ur, ...Object.values(st?.efterarbete?.omgjordaBlock ?? {}).flatMap(r => r.ersatta ?? [])])];
}
/**
 * Dealerns egna fabriksklipp (admin_export/klipp) som underlag för posKrav: varje klipp vars segment står i bankens
 * plan.json, utom de som görs om nu, de som klippkontrollen underkänt och de som en tidigare omgörning ersatt (annars
 * sänker varje omgörning kravet med marginalen igen, mot golvet), med IoU i första rutan mot startposens bild och i sista
 * rutan mot slutposens (samma mätning som omgörningens krav, dealerklipp). Mätningen sparas per klipp i delsteg.json
 * posIou ({sha256, bilder, andar}) och återanvänds när klippets och posebildernas sha256 är desamma, som klippkontrollen.
 */
async function levereradePosIou(ctx, { bankPlan, bild, utom = [], underkanda = [] }) {
  const L = layout(ctx), n = ctx.namn, st = await subState(ctx), cache = st.posIou ?? {}, nya = {}, rader = [];
  const omgjorda = omgjordaKlipp(st, n), ankrade = (await readJson(ankarVagar(ctx).json, null))?.klipp ?? {};
  const bildSha = Object.fromEntries(Object.entries(bild).map(([pose, f]) => [pose, existsSync(f) ? sha256File(f) : null]));
  for (const b of bankPlan?.blocks ?? []) for (const seg of b.segments ?? []) {
    if (seg.write === false || utom.includes(seg.name) || omgjorda.includes(seg.name)) continue;
    const rel = `admin_export/klipp/${n}_${seg.name}.mp4`, lev = join(L.dealer, ...rel.split('/'));
    if (underkanda.includes(rel) || !existsSync(lev)) continue;
    // Ett snäppt klipp mäts i sitt original: ändarna är annars ankaret självt (IoU 1) och kravet skulle hamna på taket.
    const a = ankrade[rel], orig = ankarOriginal(L, rel);
    const fil = a?.status === 'ankrad' && a.sha256 === sha256File(lev) && existsSync(orig) ? orig : lev;
    const [start, slut] = segmentPoser(seg);
    if (!bildSha[start] || !bildSha[slut]) continue;
    const sha256 = sha256File(fil), bilder = `${bildSha[start]}:${bildSha[slut]}`, gammal = cache[rel];
    let andar = gammal?.sha256 === sha256 && gammal.bilder === bilder ? gammal.andar : null;
    if (!andar) {
      try {
        const a = await dealerklipp(ctx, fil, bild[start]), z = slut === start ? a : await dealerklipp(ctx, fil, bild[slut]);
        andar = [{ pose: start, iou: a.iouForstaVila }, { pose: slut, iou: z.iouSistaVila }];
        nya[rel] = { sha256, bilder, andar };
      } catch { continue; /* ett omätbart klipp är inget underlag */ }
    }
    rader.push(...andar.map(a => ({ klipp: seg.name, ...a })));
  }
  if (Object.keys(nya).length) await sub(ctx, { posIou: { ...cache, ...nya } });
  return rader;
}
/** En vilovariants fil (vila/<namn>_vila_<beteende>_01.mp4). */
const variantFil = (L, n, typ) => join(L.dealer, 'vila', omgorVilaFil(n, typ));
/**
 * vila.json efter en godkänd omgjord vilovariant eller väntbit: en ny variant får en rad (svarar true), en underkänd
 * kandidat (use manual) blir automatisk och delsteg.json beteenden säger att varianten nu är godkänd; en automatisk rad
 * lämnas. Filen får vilosekvensen (vilaMedSekvens), så att en dealer från före sekvensen får den vid sin första omgörning.
 */
async function vilaJsonMedVariant(ctx, typ) {
  const L = layout(ctx), n = ctx.namn, f = join(L.dealer, 'vila.json'), file = `${n}_vila_${typ}_01.mp4`;
  const doc = vilaMedSekvens(await readJson(f, { schemaVersion: 1, dealer: n, variants: [] }), n);
  const st = await subState(ctx);
  if (st.beteenden?.[typ]?.leverans === 'kandidat') await sub(ctx, { beteenden: { ...st.beteenden, [typ]: { ...st.beteenden[typ], godkand: true, leverans: 'godkand', omgjord: true } } });
  const rader = doc.variants ?? [], i = rader.findIndex(row => row.file === file);
  if (i < 0 || rader[i].use !== 'automatic') doc.variants = i >= 0 ? rader.map((row, j) => (j === i ? vilaVariantRad(typ, file) : row)) : [...rader, vilaVariantRad(typ, file)];
  await writeJson(f, doc);
  return i < 0;
}

/** vila.json efter en godkänd tal-kropp i omgörningen: raden som manuell variant (TALKROPP_VILA) när den saknas (svarar true). */
async function vilaJsonMedTalkropp(ctx) {
  const L = layout(ctx), n = ctx.namn, f = join(L.dealer, 'vila.json'), file = talkroppFil(n);
  const doc = vilaMedSekvens(await readJson(f, { schemaVersion: 1, dealer: n, variants: [] }), n);
  if ((doc.variants ?? []).some(row => row.file === file)) return false;
  doc.variants = [...(doc.variants ?? []), { file, ...TALKROPP_VILA }];
  await writeJson(f, doc);
  return true;
}

/**
 * Efterarbetet på ett nytt block som i steget dealer (på plats): golvet under rad 1450 ur filmbankens block (kalla) när mer
 * än 0,5 % syns där (originalet i fore), sedan grön enhet för en förarbetad dealer. Svarar { golv (andel i procent), gronRad }.
 */
async function efterarbetaBlock(ctx, { ny, kalla, fore, gron }) {
  const skr = skriptVagar(ctx);
  const { stdout } = await run(ctx.tools.python, ['-I', skr.scanKey, ctx.tools.ffmpeg, ny], { env: { SCAN_Y: '1450' } });
  const golv = Number((/kvar max ([\d.]+) %/.exec(stdout) ?? [])[1] ?? NaN);
  if (!(golv <= 0.5)) {
    await copyInto(ny, fore);
    await run(ctx.tools.python, ['-I', skr.patchFloor, ctx.tools.ffmpeg, fore, kalla, ny, '1450'], { log: ctx.log });
  }
  return { golv, gronRad: gron ? await gronEnhet(ctx, ny, { skydd: gron.skydd }) : null };
}

/**
 * Ett omgjort helt block in i dealern (gratis; jobbet är hämtat). Runways svar oförändrat (som fabrikens nedladdning),
 * prövat mot källan (samma rutantal och 1080×1920; annars ersätts inget), golvfixen och grön enhet som i steget dealer,
 * säkerhetskopior av blocket och dess klipp i ersatt (första gången), fabrikens `split --blocks`, och varje klipp
 * korrigerat och prövat med klippkontrollen. Ett underkänt klipp får tillbaka det gamla; ersattes inget får blocket
 * tillbaka det gamla. Svarar { block, status, godkand (alla klipp ersatta), ersatta, nekade, klipp: {segment: rad}, … }.
 */
async function bytBlock(ctx, { F, s, j, pfx, ersatt, ref, gron, iRam = null, efterarbeta = efterarbetaBlock }) {
  const L = layout(ctx), n = ctx.namn, blockFil = join(F.out, 'generated', 'blocks', `${s.block}.mp4`);
  const klippFil = seg => join(F.out, 'generated', 'assets', `${n}_${seg}.mp4`);
  const bas = { block: s.block, status: 'done', taskId: j.taskId ?? null, seed: s.seed, ersatta: [], nekade: [...s.segment], klipp: {} };
  // Varje körning börjar om från Runways svar, så att en avbruten bearbetning aldrig bygger på en halvgjord fil.
  const ny = join(L.dealerSteg, `${pfx}-${s.block}.mp4`);
  await copyInto(j.output, ny);
  // Ett block som skickades förlängt (nyckelbilderna i hela sekunder) skärs tillbaka till blockets rutor.
  if (s.nb?.padRutor > 0) {
    const kort = `${ny}.kort.mp4`;
    await klipp(ctx, ny, kort, 0, (await probe(ctx, s.kalla)).frames);
    await rename(kort, ny);
  }
  const [kalla, info] = [await probe(ctx, s.kalla), await probe(ctx, ny)];
  if (info.frames !== kalla.frames || info.width !== 1080 || info.height !== 1920) {
    return { ...bas, godkand: false, orsak: `det nya blocket har ${info.frames} rutor ${info.width}×${info.height}, filmbankens ${kalla.frames} rutor 1080×1920; inget ersatt` };
  }
  const { golv, gronRad } = await efterarbeta(ctx, { ny, kalla: s.kalla, fore: join(L.dealerSteg, `${pfx}-${s.block}-fore-golvfix.mp4`), gron });
  // Säkerhetskopior (bara första gången: de är dealerns klipp före omgörningen), sedan fabrikens split på det nya blocket.
  for (const f of [blockFil, ...s.segment.map(klippFil)]) if (existsSync(f) && !existsSync(join(ersatt, basename(f)))) await copyInto(f, join(ersatt, basename(f)));
  await copyInto(ny, blockFil);
  await F.cli(['split', '--name', n, '--blocks', s.block]);
  const dfState = await F.state(), blockSha = sha256File(blockFil);
  const ersatta = [], nekade = [], klippRader = {};
  // Ett underkänt klipp får tillbaka det gamla; fanns inget gammalt (segmentet saknades förut) tas det nya bort, så att
  // det inte exporteras med de godkända.
  const behall = async (seg, rad) => {
    nekade.push(seg); klippRader[seg] = rad;
    const gammal = join(ersatt, basename(klippFil(seg)));
    if (existsSync(gammal)) await copyInto(gammal, klippFil(seg)); else await rm(klippFil(seg), { force: true });
  };
  for (const seg of s.segment) {
    const fil = klippFil(seg);
    // Ett segment som fabriken inte klippte ur det nya blocket (en grupp som dealern inte har) lämnas som det var.
    if (!existsSync(fil) || dfState?.assets?.[seg]?.sourceBlockSha256 !== blockSha) { await behall(seg, { status: 'inte klippt ur det nya blocket' }); continue; }
    const korr = await korrigeraKandidat(ctx, fil, ref);
    const kk = korr.kontroll ?? await kontrolleraKlipp(ctx, fil, ref);
    // Inramningen som en enskild omgörning: relingen och skon mot filmbankens läge i dealerns ram (iRam), skon i ändarna.
    const inr = iRam ? await matKlipp(ctx, fil, (await probe(ctx, fil)).frames ?? 2, iRam, { skoBaraAndar: true }) : null;
    const rad = { status: 'done', godkand: kk.godkand && (inr?.godkand ?? true), klippkontroll: kk, korrigering: korrRad(korr), ...(inr ? { inramning: inr } : {}) };
    if (!rad.godkand) { await behall(seg, rad); continue; }
    ersatta.push(seg); klippRader[seg] = rad;
    await noteraLevererad(ctx, `generated/assets/${basename(fil)}`, rad, 'fabrik');
  }
  if (!ersatta.length && existsSync(join(ersatt, basename(blockFil)))) await copyInto(join(ersatt, basename(blockFil)), blockFil);
  return { ...bas, godkand: ersatta.length > 0 && !nekade.length, ersatta, nekade, klipp: klippRader, golvMaxPct: Number.isFinite(golv) ? golv : null, golvLagat: !(golv <= 0.5),
    ...(gronRad ? { gronEnhet: { status: gronRad.status, ...(gronRad.orsak ? { orsak: gronRad.orsak } : {}) } } : {}), sha256: blockSha, gronRad,
    regel: `samma rutantal som filmbankens block; varje klipp: ${KONTROLL_REGEL}, och relingen ± ${BORDSKANT_TOLERANS} px (första, mittersta, sista rutan) och skon ± ${SKO_TOLERANS} px (första och sista rutan) mot filmbanken i dealerns ram; ett underkänt klipp behåller det gamla` };
}

/**
 * Efter en godkänd Admin-export med ett nytt block: steget dealers efterarbete ska inte göras om (blockSig och blockSigUt
 * är de nuvarande blocken, grön enhet-raden är det nya blockets), och gron-enhet.json får de nya klippens rader.
 */
async function noteraNyaBlock(ctx, { F, block, tabell = FILMBANKER.paow.block }) {
  const L = layout(ctx), n = ctx.namn, st = await subState(ctx), ea = st.efterarbete ?? {};
  const sig = tabell.map(b => { const f = join(F.out, 'generated', 'blocks', `${b.block}.mp4`); return existsSync(f) ? sha256File(f).slice(0, 12) : '-'; }).join(',');
  const gronBlock = { ...(ea.gronEnhet?.block ?? {}) };
  for (const r of block) if (r.gronRad) gronBlock[r.block] = r.gronRad;
  // forarbetade räknas om ur den sammanslagna blockkartan, så att gronLage och fabrikens rader följer samma block.
  const forarbetade = Object.keys(gronBlock).filter(b => gronBlock[b]?.status === 'forarbetad');
  await sub(ctx, { efterarbete: { ...ea, blockSig: sig, blockSigUt: sig, ...(ea.gronEnhet ? { gronEnhet: { ...ea.gronEnhet, block: gronBlock, forarbetade } } : {}),
    omgjordaBlock: { ...(ea.omgjordaBlock ?? {}), ...Object.fromEntries(block.map(r => [r.block, { taskId: r.taskId, seed: r.seed, sha256: r.sha256, ersatta: r.ersatta, nekade: r.nekade, at: new Date().toISOString() }])) } } });
  const rader = [];
  for (const r of block) {
    if (!r.gronRad) continue;
    for (const seg of r.ersatta) {
      const fil = join(L.dealer, 'admin_export', 'klipp', `${n}_${seg}.mp4`);
      if (existsSync(fil)) rader.push({ fil: `admin_export/klipp/${n}_${seg}.mp4`, sha256: sha256File(fil), status: r.gronRad.status, ...(r.gronRad.orsak ? { orsak: r.gronRad.orsak } : {}) });
    }
  }
  if (rader.length) await noteraGronEnhet(ctx, rader);
}

export async function omgor(ctx, { plan }) {
  const L = layout(ctx), F = df(ctx), n = ctx.namn, ind = plan.indata;
  // begard är det som köades; en påfyllning (niva:<nivå>, ensam) blir klippen som dealern saknar. En påbörjad påfyllning
  // återupptas med sina klipp (de som saknades när den började), även när några av dem redan levererats.
  const begard = [...new Set(ctx.klipp ?? [])];
  const niva = begard.map(omgorNiva).find(Boolean) ?? null;
  need(!niva || begard.length === 1, `omgor: niva:${niva} står ensam (påfyllningen gör själv det som saknas); fick ${begard.join(', ')}`);
  const pagaendeNu = (await subState(ctx)).omgor?.pagaende;
  const sammaBegaran = pagaendeNu && JSON.stringify(pagaendeNu.begard ?? pagaendeNu.klipp) === JSON.stringify(begard);
  const klippLista = !niva ? begard : sammaBegaran ? [...pagaendeNu.klipp] : pafyllningKlipp(ctx, niva);
  if (niva && klippLista.length) ctx.log(`omgor: påfyllningen till ${niva} gör ${klippLista.join(', ')}`);
  // En påfyllning utan något att göra är klar först efter kontrollerna nedan (dealern finns, ingen omgörning i flykt).
  need((niva || klippLista.length > 0) && klippLista.every(k => OMGOR_KLIPP.test(k) && !omgorNiva(k)), `omgor: ange klipp (grundloop, tillbord, pos1 … pos7, posdealer med -i/-v/-iv, hole, hole-i, flip, vila_till_redo, redo_till_vila, beteende:<${Object.keys(BETEENDE).filter(b => b !== 'gest').join('|')}>, vantbit:<${OMGOR_VANTBITAR.join('|')}>, block:block_01 … block:block_05); fick ${JSON.stringify(ctx.klipp ?? [])}`);
  for (const k of klippLista) if (omgorBeteende(k)) need(BETEENDE[omgorBeteende(k)] && omgorBeteende(k) !== 'gest', `omgor: ${k} är ingen vilovariant`);
  // Kontraktet nekar redan ett helt block tillsammans med ett av dess egna klipp (snabb-omgor.mjs omgorBlockKrock).
  // Blockens innehåll är kedjans filmbanks (Standard 2:s block_02 är pos2, PAOW:s pos3–4), och bara bankens block finns.
  const FB = filmbankAv(ind), krock = omgorBlockKrock(klippLista, FB.bank);
  const okanda = klippLista.filter(k => omgorBlock(k) && !FB.block.some(b => b.block === omgorBlock(k)));
  need(!okanda.length, `omgor: ${okanda.join(', ')} finns inte i ${FB.namn} (block_01–${FB.block.at(-1).block.slice(-2)}); inget planerat`);
  need(!krock.length, `omgor: ${krock.map(([b, k]) => `${k} ingår i ${b}`).join(', ')}; ange antingen hela blocket eller klippen; inget planerat`);
  // REDO-posebilden är dealerns REDO-ankare när det finns (ankare.mjs), annars fabrikens REDO-ruta; VILA-ankaret är en kopia
  // av fabrikens VILA-posebild.
  const vila = join(L.dealer, 'generated', 'pose', `${n}_vila.png`), redoAnkare = ankarVagar(ctx).REDO;
  const redo = existsSync(redoAnkare) ? redoAnkare : join(L.dealer, 'generated', 'pose', `${n}_redo.png`);
  need(existsSync(vila) && existsSync(join(L.dealer, 'admin_export', 'filmed_profile.json')), `omgor: dealern ${n} finns inte färdig i tillståndet (steget dealer först)`);
  // Blockklippen skärs ur bankens block: banken måste vara kedjans (vila, gester och till/från bord görs ur VILA).
  if (klippLista.some(k => blockklipp(k) || omgorBlock(k))) await kedjansFilmbank(ctx, F, ind);
  const bokst = Array.from({ length: ind.kandidater.beteende }, (_, i) => String.fromCharCode(97 + i));
  const tbBokst = Array.from({ length: OMGOR_TILLBORD_KANDIDATER }, (_, i) => String.fromCharCode(97 + i));
  let st = await subState(ctx);
  let korning = st.omgor?.pagaende;
  // En påbörjad omgörning med andra klipp spärrar bara medan något av dess jobb kan vara skickat och inte hämtat.
  // Annars (allt klart, avvisat, misslyckat eller bara planerat, eller stoppad av verify-admin-import) avslutas den
  // här, och den nya får nästa nummer och egna jobb-id. Förut spärrade en avvisad omgörning tills delsteg.json rensades.
  if (korning && JSON.stringify(korning.begard ?? korning.klipp) !== JSON.stringify(begard)) {
    const ids = omgorJobb(`omgor${korning.nr}`, korning.klipp, bokst, tbBokst);
    const iFlykt = (await Promise.all(ids.map(async id => [id, await jobbStatus(ctx, id)]))).filter(([, j]) => I_FLYKT(j)).map(([id, j]) => `${id} ${j.status}`);
    need(!iFlykt.length, `omgor: omgörning ${korning.nr} (${korning.klipp.join(', ')}) har jobb som kan vara skickade (${iFlykt.join(', ')}); kör den med samma klipp först`);
    const avslutad = { ...korning, ...(st.omgor?.senaste?.nr === korning.nr ? { resultat: st.omgor.senaste.resultat, kostnad: st.omgor.senaste.kostnad, ersatt: st.omgor.senaste.ersatt } : {}),
      klarAt: new Date().toISOString(), avslutad: `lämnad för en ny omgörning (${begard.join(', ')}); inget jobb var skickat och ohämtat` };
    await sub(ctx, { omgor: { ...(st.omgor ?? {}), pagaende: null, klara: [...(st.omgor?.klara ?? []), avslutad] } });
    ctx.log(`omgor: omgörning ${korning.nr} (${korning.klipp.join(', ')}) avslutad utan fler anrop; ny omgörning med ${klippLista.join(', ')}`);
    st = await subState(ctx); korning = null;
  }
  // En påfyllning där dealern redan har allt: klar utan jobb. Stegets nr och klipp står kvar från förra omgörningen.
  if (niva && !klippLista.length) {
    ctx.log(`omgor: påfyllningen till ${niva} har inget att göra; dealern har redan ${OMGOR_PAFYLLNING[niva].join(', ')}`);
    return setStep(ctx, 'omgor', { status: 'klar', begard, nya: [], note: `inget saknas för ${niva}` });
  }
  // Numret sparas som pågående först när hela planeringen gick igenom: en planering som stoppas spärrar ingenting.
  const ny = !korning;
  if (ny) korning = { nr: (st.omgor?.klara?.length ?? 0) + 1, klipp: klippLista, ...(niva ? { begard } : {}), at: new Date().toISOString() };
  const pfx = `omgor${korning.nr}`, kropp = await kroppsmatt(ctx, vila);

  // Planera (gratis). Blockklippen: segmentet ur bankens block (förlängt med blockets följande rutor till minst 2 s),
  // posebilden för startposen vid sekund 0.
  const bankPlan = await readJson(join(ctx.roots.bank, 'plan.json'), null);
  const segment = name => { for (const b of bankPlan?.blocks ?? []) for (const s of b.segments ?? []) if (s.name === name && s.write !== false) return { block: b, seg: s }; return null; };
  // Först varje blockklipps källa, skuren och mätt (gratis), så att en källa som Runway inte tar stoppar här innan
  // något jobb planeras.
  const spec = {};
  for (const k of klippLista.filter(blockklipp)) {
    const hit = segment(k);
    need(hit, `omgor: ${k} finns inte som segment i filmbankens plan.json (${join(ctx.roots.bank, 'plan.json')})`);
    const { block, seg } = hit, [start, slut] = segmentPoser(seg);
    need(start && slut, `omgor: ${k} har ingen läsbar pose i plan.json (${JSON.stringify(seg.poses ?? null)}); inget planerat`);
    const bild = { VILA: vila, REDO: redo };
    need(existsSync(bild[start]) && existsSync(bild[slut]), `omgor: posebilden för ${start}/${slut} saknas (${n}_${start.toLowerCase()}.png)`);
    const fonster = omgorKalla(block, seg);
    need(!fonster.fel, `omgor: ${fonster.fel}`);
    // Poserna låses med nyckelbilder i par (nyckelbilder.mjs): startposens bild vid 0 s och varje posgräns i klippet, VILA
    // med ett par före gränsen. Ryms inte klippets sista nyckelbild inom källans hela sekunder förlängs källan: med blockets
    // egna följande rutor så långt de räcker, sedan med källans sista ruta.
    const nb = nyckelbilder({ block, fran: seg.startFrame, till: seg.endFrameExclusive - 1, kallaRutor: fonster.rutor, bilder: bild, start });
    const tillgang = (Number(block.frames) || Infinity) - fonster.start, skuret = Math.min(nb.kallaRutor, tillgang);
    // En källa från en tidigare planering med annan längd (före 2 s-gränsen eller nyckelbilderna) skärs om.
    const kalla = join(await ensureDir(L.dealerSteg), `${pfx}-${k}-kalla.mp4`);
    if (!existsSync(kalla) || (await probe(ctx, kalla)).frames !== nb.kallaRutor) {
      await klipp(ctx, join(ctx.roots.bank, block.sourcePath), kalla, fonster.start, skuret);
      if (skuret < nb.kallaRutor) await forlang(ctx, kalla, nb.kallaRutor - skuret);
    }
    const info = await probe(ctx, kalla), sek = (info.durationMs ?? 0) / 1000;
    need(info.frames === nb.kallaRutor && sek >= ALEPH2_MIN_SEKUNDER, `omgor: källan för ${k} blev ${info.frames ?? '?'} rutor (${r3(sek)} s), under Runways minsta längd ${ALEPH2_MIN_SEKUNDER} s för aleph2 eller inte de ${nb.kallaRutor} rutor som planerades (${block.block} ${block.sourcePath}); inget planerat, inget skickat`);
    spec[k] = { rutor: fonster.klipp, kallaRutor: nb.kallaRutor, kalla, start, slut, startBild: bild[start], slutBild: bild[slut], block: block.block, seg, nb };
  }
  // Hela block: blocket ur bankens plan.json, dealerns referensbild (fabrikens dealer_keyframe.png), och inget av blockets
  // egna klipp i samma omgörning (blocket gör om dem alla).
  const blockSpec = {};
  for (const k of klippLista.filter(omgorBlock)) {
    const namnB = omgorBlock(k), block = (bankPlan?.blocks ?? []).find(b => b.block === namnB);
    need(block, `omgor: ${namnB} finns inte i filmbankens plan.json (${join(ctx.roots.bank, 'plan.json')})`);
    const segs = (block.segments ?? []).filter(s => s.write !== false).map(s => s.name);
    const krock = klippLista.filter(x => segs.includes(x));
    need(!krock.length, `omgor: ${krock.join(', ')} ingår i ${k}; ange antingen hela blocket eller klippen; inget planerat`);
    const keyframe = join(F.out, 'generated', 'dealer_keyframe.png'), kalla = join(ctx.roots.bank, block.sourcePath);
    need(existsSync(keyframe), `omgor: dealerns referensbild saknas (${keyframe}); inget planerat`);
    need(existsSync(kalla), `omgor: filmbankens ${namnB} saknas (${kalla}); inget planerat`);
    // Nyckelbilderna i par som i steget dealer: referensbilden vid 0 s, dealerns VILA och REDO vid blockets posgränser.
    // Ryms inte den sista inom blockets hela sekunder skickas blocket förlängt med sin sista ruta (svaret skärs tillbaka).
    // En dealer utan REDO-bild (fabriken tar den ur block_01 och kan sakna den) får inga REDO-nyckelbilder: ett jobb med en
    // saknad referens skulle stå i väntar-på-indata för alltid.
    const nb = nyckelbilder({ block, bilder: { VILA: vila, ...(existsSync(redo) ? { REDO: redo } : {}) }, startBild: keyframe });
    let skickad = kalla;
    if (nb.padRutor > 0) {
      skickad = join(await ensureDir(L.dealerSteg), `${pfx}-${namnB}-kalla.mp4`);
      if (!existsSync(skickad) || (await probe(ctx, skickad)).frames !== nb.kallaRutor) { await copyInto(kalla, skickad); await forlang(ctx, skickad, nb.padRutor); }
    }
    blockSpec[k] = { block: namnB, plan: block, segment: segs, keyframe, kalla, skickad, nb, seed: blockSeed(korning.nr), pris: FB.block.find(b => b.block === namnB) };
  }
  for (const k of klippLista) {
    if (omgorBlock(k)) {
      const s = blockSpec[k];
      if (!PLANERBAR.has((await jobbStatus(ctx, `${pfx}-${s.block}`)).status)) continue;
      await planeraJobb(ctx, { id: `${pfx}-${s.block}`, steg: 'dealer', endpoint: '/v1/video_to_video', model: 'aleph2', credits: aleph2(s.nb.kallaRutor / 24),
        text: `omgörning ${korning.nr}: hela ${s.block} (${s.segment.join(', ')}) som Dealer Factory, seed ${s.seed}; nyckelbilder ${nyckelbildText(s.nb)}`,
        refs: { video: s.skickad, ...nyckelbildRefs(s.nb) }, body: { model: 'aleph2', videoUri: { $ref: 'video' }, promptText: KLIPP_PROMPT, keyframes: nyckelbildBody(s.nb), outputFormat: 'mp4', seed: s.seed } });
      continue;
    }
    if (k === 'grundloop') { await planeraGrundloop(ctx, { prefix: `${pfx}-andning`, vila, bokst }); continue; }
    if (k === 'tillbord') { if (!ctx.send) await tillBord(ctx, { plan, vila, bokst: tbBokst, till24, kor, prefix: pfx }); continue; }
    // Tal-kroppen: kandidaterna som i steget dealer (wan3 10 s, VILA först och sist, läpparna stängda), egna jobb-id.
    if (k === 'talkropp') { await planeraTalkropp(ctx, { vila, bokst, prefix: `${pfx}-talkropp` }); continue; }
    if (omgorVantbit(k)) {
      // En väntbit: en wan3-kandidat från VILA till VILA, som i steget dealer (biten skärs ur den när den hämtats).
      const nr = omgorVantbit(k);
      await planeraVantbit(ctx, { id: omgorVantbitJobb(pfx, k), nr, vila, text: `omgörning ${korning.nr}: väntbit ${nr} (${VANTBITAR[nr].beskrivning})` });
      continue;
    }
    if (omgorBeteende(k) || k === 'gest') {
      // En vilovariant eller den tysta gesten: wan3 auto_1080p, 5 s, utan ljud, första = sista ruta = VILA, en kandidat (som i steget dealer).
      const typ = k === 'gest' ? 'gest' : omgorBeteende(k);
      await planeraJobb(ctx, { id: omgorBeteendeJobb(pfx, k), steg: 'dealer', endpoint: '/v1/image_to_video', model: 'wan3', credits: { ovre: 100, forvantat: 100 }, text: `omgörning ${korning.nr}: ${typ === 'gest' ? 'gesten' : `vilovarianten ${typ}`}`,
        refs: { vila }, body: { model: 'wan3', promptText: BETEENDE[typ].prompt, ratio: 'auto_1080p', duration: 5, audio: false, promptImage: [{ uri: { $ref: 'vila' }, position: 'first' }, { uri: { $ref: 'vila' }, position: 'last' }] } });
      continue;
    }
    const s = spec[k], seg = s.seg, a = seg.startFrame, b = a + s.kallaRutor - 1;
    const text = `omgörning ${korning.nr}: ${k} (${s.block} rutor ${a}–${seg.endFrameExclusive - 1}${s.kallaRutor > s.rutor ? `; källa ${s.kallaRutor} rutor = ${r3(s.kallaRutor / 24)} s (Runways minsta ${ALEPH2_MIN_SEKUNDER} s och nyckelbildernas hela sekunder), klippet är dess första ${s.rutor}` : ''}; nyckelbilder ${nyckelbildText(s.nb)})`;
    // Ett redan skickat jobb behåller sin payload (det återupptas bara).
    if (!PLANERBAR.has((await jobbStatus(ctx, `${pfx}-${k}`)).status)) continue;
    await planeraJobb(ctx, { id: `${pfx}-${k}`, steg: 'dealer', endpoint: '/v1/video_to_video', model: 'aleph2', credits: aleph2(s.kallaRutor / 24), text,
      refs: { video: s.kalla, ...nyckelbildRefs(s.nb) }, body: { model: 'aleph2', videoUri: { $ref: 'video' }, promptText: KLIPP_PROMPT, keyframes: nyckelbildBody(s.nb), outputFormat: 'mp4', seed: 4242 } });
  }
  // Priset på källan som verkligen skickas (klipp och hela block); bankens tabell är samma tal för de riktiga bankerna (prov).
  const kostnad = omgorKostnad({ klipp: klippLista, kandidater: bokst.length, block: FB.block,
    rutor: Object.fromEntries([...Object.entries(spec), ...Object.entries(blockSpec).map(([k, s]) => [k, s.nb])].map(([k, s]) => [k, s.kallaRutor])) });
  if (ny && ctx.send) await sub(ctx, { omgor: { ...((await subState(ctx)).omgor ?? {}), pagaende: korning } });
  if (!ctx.send) { ctx.log(`omgor ${korning.nr}: ${klippLista.join(', ')} planerade (inget skickat), högst ${kostnad.reduce((a, r) => a + r.ovre, 0)} credits. Kör med send.`); return setStep(ctx, 'omgor', { status: 'planerad', nr: korning.nr, klipp: klippLista, kostnad }); }

  const resultat = {}, nya = [], ersatt = await ensureDir(join(L.dealerSteg, 'ersatt', pfx));
  const bank = await filmbankensLage(ctx);
  // Grön enhet bara för en dealer vars block är förarbetade (en befintlig dealer får inga förarbetade klipp inblandade).
  const gron = gronLage(st);
  const byt = async (ny, gammal) => { if (existsSync(gammal) && !existsSync(join(ersatt, basename(gammal)))) await rename(gammal, join(ersatt, basename(gammal))); await copyInto(ny, gammal); nya.push(gammal); };
  if (klippLista.includes('grundloop')) {
    const g = await valjGrundloop(ctx, { prefix: `${pfx}-andning`, vila, bokst, kropp, bank, gron });
    resultat.grundloop = { rader: g.rader, vald: g.vald?.kandidat ?? null, godkand: Boolean(g.vald), regel: g.regel };
    if (g.vald) {
      const ut = join(L.dealer, 'vila', `${n}_vila_andning_01.mp4`);
      if (existsSync(`${ut}.v3.json`)) await rename(`${ut}.v3.json`, join(ersatt, `${basename(ut)}.v3.json`));
      await byt(g.vald.fil, ut);
      await noteraLevererad(ctx, `vila/${basename(ut)}`, g.vald);
      await skrivV3(ctx, { kind: 'dealer-video', file: ut, recipeId: 'dealer-clip-i2v', sourceSha256: sha256File(vila), requireSilent: true });
      await sparaGrundloop(ctx, ut, g.vald, { vila, bank });
    }
  }
  if (klippLista.includes('tillbord')) {
    // Ett godkänt klipp ersätter det som finns (det gamla och dess V3-manifest sparas i ersatt/omgor<nr>/).
    const bytTb = async (ny, fil) => { if (existsSync(`${fil}.v3.json`) && !existsSync(join(ersatt, `${basename(fil)}.v3.json`))) await rename(`${fil}.v3.json`, join(ersatt, `${basename(fil)}.v3.json`)); await byt(ny, fil); };
    const refT = await vilaReferens(ctx, vila, { nara: bank.bordskant });
    const tb = await tillBord(ctx, { plan, vila, bokst: tbBokst, till24, kor, prefix: pfx, byt: bytTb, kontroll: (fil, situation) => kontrolleraScenklipp(ctx, fil, { ...refT, situation }) });
    resultat.tillbord = { ...tb, godkand: tb.klara.length === 2 };
    if (tb.klara.length) { const tidigare = (await subState(ctx)).tillbord ?? {}; await sub(ctx, { tillbord: { ...tidigare, riktningar: { ...(tidigare.riktningar ?? {}), ...Object.fromEntries(tb.klara.map(s => [s, tb.riktningar[s]])) } } }); }
  }
  // Vilovarianter och gesten: godkända som i steget dealer (IoU ≥ 0,94 mot VILA i båda ändar, golv ≤ 0,5 %,
  // klippkontrollen); en ny variant får en rad i vila.json, och klippkartan och importen lägger in den som variant i vilan.
  // Gesten ersätter gest/<namn>_gest_mun_01.mp4 (filnamnet är leveransens; talfacken spelar den).
  const beteenden = klippLista.filter(k => omgorBeteende(k) || k === 'gest');
  if (beteenden.length) {
    const refB = await vilaReferens(ctx, vila, { nara: bank.bordskant });
    for (const k of beteenden) {
      const typ = k === 'gest' ? 'gest' : omgorBeteende(k), j = await kor(ctx, omgorBeteendeJobb(pfx, k));
      if (j.status !== 'done') { resultat[k] = { status: j.status, svar: felText(j.senasteAvvisning ?? j.fel) || (j.failure ? String(j.failure).slice(0, 300) : null) }; continue; }
      const fil = await till24(ctx, j.output, join(L.dealerSteg, `${omgorBeteendeJobb(pfx, k)}.mp4`));
      const gronRad = await gronKandidat(ctx, fil, gron);
      const korr = await korrigeraKandidat(ctx, fil, refB);
      const reg = kropp.regioner[REGION[typ]];
      const m = await dealerklipp(ctx, fil, vila, { regions: { [REGION[typ]]: reg } });
      const kk = korr.kontroll ?? await kontrolleraKlipp(ctx, fil, refB);
      const rad = { status: 'done', fil, iouForsta: m.iouForstaVila, iouSista: m.iouSistaVila, golvMaxPct: m.golvMaxPct, regionSiluettPct: m.siluettAndringPct[REGION[typ]], klippkontroll: kk, korrigering: korrRad(korr), ...(gronRad ? { gronEnhet: gronRad } : {}) };
      rad.godkand = rad.iouForsta >= 0.94 && rad.iouSista >= 0.94 && rad.golvMaxPct <= 0.5 && kk.godkand;
      rad.regel = `IoU ≥ 0,94 mot VILA i första och sista rutan, golv ≤ 0,5 %, ${KONTROLL_REGEL}`;
      resultat[k] = rad;
      if (!rad.godkand) continue;
      const ut = typ === 'gest' ? join(L.dealer, 'gest', `${n}_gest_mun_01.mp4`) : variantFil(L, n, typ), mapp = typ === 'gest' ? 'gest' : 'vila';
      await ensureDir(join(L.dealer, mapp));
      if (existsSync(`${ut}.v3.json`) && !existsSync(join(ersatt, `${basename(ut)}.v3.json`))) await rename(`${ut}.v3.json`, join(ersatt, `${basename(ut)}.v3.json`));
      await byt(fil, ut);
      await noteraLevererad(ctx, `${mapp}/${basename(ut)}`, rad);
      await skrivV3(ctx, { kind: 'dealer-video', file: ut, recipeId: 'dealer-clip-i2v', sourceSha256: sha256File(vila), requireSilent: true });
      if (typ !== 'gest') rad.ny = await vilaJsonMedVariant(ctx, typ);
    }
  }
  // Tal-kroppen: samma urval som i steget dealer (talkropp.mjs); den godkända ersätter vila/<namn>_vila_talkropp_01.mp4 och
  // får sin rad i vila.json (manuell variant, spelas aldrig av sig själv), så att klippkartan och importen lägger in den.
  if (klippLista.includes('talkropp')) {
    const refT = await vilaReferens(ctx, vila, { nara: bank.bordskant });
    const tk = await talkropp(ctx, { vila, ref: refT, kropp, bokst, till24, kor, uppgiven, prefix: `${pfx}-talkropp`, leverera: false,
      gron: fil => gronKandidat(ctx, fil, gron), korrigera: fil => korrigeraKandidat(ctx, fil, refT) });
    const { valdFil, ...visa } = tk;
    resultat.talkropp = { ...visa, godkand: tk.status === 'klar' };
    if (valdFil) {
      const ut = join(L.dealer, 'vila', talkroppFil(n));
      await ensureDir(join(L.dealer, 'vila'));
      if (existsSync(`${ut}.v3.json`) && !existsSync(join(ersatt, `${basename(ut)}.v3.json`))) await rename(`${ut}.v3.json`, join(ersatt, `${basename(ut)}.v3.json`));
      await byt(valdFil, ut);
      await noteraLevererad(ctx, `vila/${basename(ut)}`, tk.rader.find(r => r.kandidat === tk.vald));
      await skrivV3(ctx, { kind: 'dealer-video', file: ut, recipeId: 'dealer-clip-i2v', sourceSha256: sha256File(vila), requireSilent: true });
      resultat.talkropp.ny = await vilaJsonMedTalkropp(ctx);
      await sub(ctx, { talkropp: { status: 'klar', fil: `vila/${talkroppFil(n)}`, sha256: sha256File(ut), vald: tk.vald, regel: tk.regel, omgjord: korning.nr } });
    }
  }
  // Väntbitar: samma krav som i steget dealer, mätta på biten; en godkänd ersätter vila/<namn>_vila_vantbit-<n>_01.mp4 och
  // får sin rad i vila.json (med vilosekvensen), så att klippkartan och importen lägger in den i vilan.
  const vantbitarna = klippLista.filter(omgorVantbit);
  if (vantbitarna.length) {
    const refV = await vilaReferens(ctx, vila, { nara: bank.bordskant });
    for (const k of vantbitarna) {
      const nr = omgorVantbit(k), rad = await matVantbit(ctx, { id: omgorVantbitJobb(pfx, k), kandidat: 'a', nr, vila, ref: refV, kropp, gron });
      resultat[k] = { ...rad, regel: VANTBIT_REGEL };
      if (!rad.godkand) continue;
      const ut = variantFil(L, n, vantbitTyp(nr));
      await ensureDir(join(L.dealer, 'vila'));
      if (existsSync(`${ut}.v3.json`) && !existsSync(join(ersatt, `${basename(ut)}.v3.json`))) await rename(`${ut}.v3.json`, join(ersatt, `${basename(ut)}.v3.json`));
      await byt(rad.fil, ut);
      await noteraLevererad(ctx, `vila/${basename(ut)}`, rad);
      await skrivV3(ctx, { kind: 'dealer-video', file: ut, recipeId: 'dealer-clip-i2v', sourceSha256: sha256File(vila), requireSilent: true });
      resultat[k].ny = await vilaJsonMedVariant(ctx, vantbitTyp(nr));
    }
  }
  // Ett omgjort blockklipp (ett segment eller ett helt blocks klipp) ska ligga i dealerns ram: relingen och skon på
  // filmbankens läge plus grundloopens rest (som ramen flyttar bort), och relingen får inte vandra i klippet. Utan sparad
  // rest mäts den nuvarande grundloopen. Skon prövas bara i klippets ändar (VILA och REDO): mitt i en giv når ärmen
  // skons ruta och läses som skons ände (Empas godkända pos7-iv och pos7 ur block_04: 835 och 861 i mittrutan mot
  // filmbankens 794 ± 16, 793–808 i ändarna).
  let dealerRest = null;
  if (Object.keys(spec).length || Object.keys(blockSpec).length) {
    const g = (await subState(ctx)).grundloop, andas = join(L.dealer, 'vila', `${n}_vila_andning_01.mp4`);
    dealerRest = existsSync(andas) && g?.sha256 === sha256File(andas) ? g.rest : existsSync(andas) ? (await matKlipp(ctx, andas, 120, bank)).rest : null;
  }
  const iRam = dealerRest === null ? bank : { bordskant: bank.bordskant + dealerRest, sko: bank.sko ? { ...bank.sko, y: bank.sko.y + dealerRest } : null };
  const refK = Object.keys(spec).length || Object.keys(blockSpec).length ? await vilaReferens(ctx, vila, { nara: bank.bordskant }) : null;
  // Slutposkravet relativt dealerns egna godkända fabriksklipp (posKrav ovan), mätt en gång per körning.
  const krav = Object.keys(spec).length ? posKrav(await levereradePosIou(ctx, { bankPlan, bild: { VILA: vila, REDO: redo }, utom: klippLista, underkanda: st.klippkontroll?.underkanda ?? [] })) : null;
  if (krav) ctx.log(`omgor: posekravet (IoU mot posebilden) VILA ${krav.VILA}, REDO ${krav.REDO} (dealerns lägsta godkända klippände ${krav.underlag.VILA.min ?? '–'} / ${krav.underlag.REDO.min ?? '–'} minus ${POS_IOU_MARGINAL}, mellan ${POS_IOU_GOLV} och ${POS_IOU_TAK})`);
  const fabrik = [];
  for (const [k, s] of Object.entries(spec)) {
    const j = await kor(ctx, `${pfx}-${k}`);
    if (j.status !== 'done') { resultat[k] = { status: j.status, svar: felText(j.senasteAvvisning ?? j.fel) || (j.failure ? String(j.failure).slice(0, 300) : null) }; continue; }
    const fil = await till24(ctx, j.output, join(L.dealerSteg, `${pfx}-${k}.mp4`), { frames: s.rutor, kalla: s.kallaRutor });
    const gronRad = await gronKandidat(ctx, fil, gron);
    // Samma väg som dealersteget: en glidning inom taket flyttas till VILA:s rad innan inramningen och kontrollen mäter.
    const korr = await korrigeraKandidat(ctx, fil, refK);
    const a = await dealerklipp(ctx, fil, s.startBild), b = s.slutBild === s.startBild ? a : await dealerklipp(ctx, fil, s.slutBild);
    const inr = await matKlipp(ctx, fil, s.rutor, iRam, { skoBaraAndar: true });
    const kk = korr.kontroll ?? await kontrolleraKlipp(ctx, fil, refK);
    const rad = { status: 'done', fil, rutor: s.rutor, start: s.start, slut: s.slut, iouForsta: a.iouForstaVila, iouSista: b.iouSistaVila, golvMaxPct: a.golvMaxPct, inramning: { ...inr, dealerRest }, klippkontroll: kk, korrigering: korrRad(korr), ...(gronRad ? { gronEnhet: gronRad } : {}) };
    rad.posKrav = { [s.start]: krav[s.start], [s.slut]: krav[s.slut] };
    rad.godkand = rad.iouForsta >= krav[s.start] && rad.iouSista >= krav[s.slut] && rad.golvMaxPct <= 0.5 && inr.godkand && kk.godkand;
    rad.regel = `IoU mot posebilden i första rutan ≥ ${krav[s.start]} (${s.start}) och i sista ≥ ${krav[s.slut]} (${s.slut}), dealerns lägsta godkända klippände i posen minus ${POS_IOU_MARGINAL} (${POS_IOU_GOLV}–${POS_IOU_TAK}), golv ≤ 0,5 % (grönskärmen kvar), relingen ± ${BORDSKANT_TOLERANS} px (första, mittersta och sista rutan) och skon ± ${SKO_TOLERANS} px (första och sista rutan) mot filmbanken i dealerns ram (grundloopens rest ${dealerRest ?? 'okänd'}), ${KONTROLL_REGEL}`;
    resultat[k] = rad;
    if (rad.godkand) { const ut = join(F.out, 'generated', 'assets', `${n}_${k}.mp4`); await byt(fil, ut); await noteraLevererad(ctx, `generated/assets/${basename(ut)}`, rad, 'fabrik'); fabrik.push(k); }
  }
  // Hela block: det nya blocket ersätter det gamla klipp för klipp (omgorBlock ovan, bytBlock).
  const nyaBlock = [];
  for (const [k, s] of Object.entries(blockSpec)) {
    const j = await kor(ctx, `${pfx}-${s.block}`);
    if (j.status !== 'done') { resultat[k] = { status: j.status, svar: felText(j.senasteAvvisning ?? j.fel) || (j.failure ? String(j.failure).slice(0, 300) : null) }; continue; }
    const r = await bytBlock(ctx, { F, s, j, pfx, ersatt, ref: refK, gron, iRam }), { gronRad: _rad, ...visa } = r;
    resultat[k] = visa;
    if (r.ersatta.length) { fabrik.push(...r.ersatta); nyaBlock.push(r); }
  }
  // Fabrikens klipp: ny Admin-export (filmade profilen räknar sha256 ur filerna) och verify-admin-import; underkänd = återställ.
  if (fabrik.length) {
    const skr = skriptVagar(ctx);
    // Bara det som har en säkerhetskopia återställs (ett klipp som saknades förut tas bort), så att en saknad kopia aldrig
    // döljer exportens fel eller stoppar återställningen av resten.
    const aterstall = async () => {
      for (const k of fabrik) {
        const f = join(F.out, 'generated', 'assets', `${n}_${k}.mp4`), gammal = join(ersatt, basename(f));
        if (existsSync(gammal)) await copyInto(gammal, f); else await rm(f, { force: true });
      }
      for (const r of nyaBlock) { const gammal = join(ersatt, `${r.block}.mp4`); if (existsSync(gammal)) await copyInto(gammal, join(F.out, 'generated', 'blocks', `${r.block}.mp4`)); }
    };
    try { await F.script(skr.exportAdmin, [n, ind.adminId]); }
    catch (error) { await aterstall(); throw new Error(`omgor: Admin-exporten underkände de nya klippen (${String(error.message).slice(0, 300)}); de gamla är återställda`); }
    const ver = await run('node', [skr.verify, ctx.roots.repo, F.out, ind.adminId], { allowFail: true });
    if (ver.code !== 0 || /^FEL /m.test(ver.stdout + ver.stderr)) {
      await aterstall(); await F.script(skr.exportAdmin, [n, ind.adminId]);
      await sub(ctx, { omgor: { ...(await subState(ctx)).omgor, senasteFel: (ver.stdout + ver.stderr).slice(-1200) } });
      return setStep(ctx, 'omgor', { status: 'stoppad', nr: korning.nr, note: 'verify-admin-import FEL; de gamla klippen är återställda' });
    }
    for (const d of ['admin_export', 'generated', 'qa']) if (existsSync(join(F.out, d))) await cp(join(F.out, d), join(L.dealer, d), { recursive: true, force: true });
    await copyInto(join(L.dealer, 'admin_export', 'filmed_profile.json'), join(L.dealer, 'filmed_profile.json'));
    nya.push(...fabrik.map(k => join(L.dealer, 'admin_export', 'klipp', `${n}_${k}.mp4`)));
    if (nyaBlock.length) await noteraNyaBlock(ctx, { F, block: nyaBlock, tabell: FB.block });
  }
  // De nya klippen (godkända) snäpps mot ankarbilderna som i steget dealer; fabrikens går genom exporten igen.
  const nyaRel = nya.map(f => f.slice(L.dealer.length + 1).replace(/\\/g, '/')).filter(rel => /^(admin_export\/klipp|vila|gest)\//.test(rel));
  if (nyaRel.length && existsSync(ankarVagar(ctx).json)) {
    const a = await ankraLeverans(ctx, { F, ind, rels: nyaRel });
    resultat.ankring = { ankrade: a.ankrade, felPose: a.felPose, nekade: a.nekade };
  }
  // Avslutad när inget jobb kan bli klart av en ny körning; annars återupptas samma omgörning nästa gång (med samma
  // klipp; en ny omgörning med andra klipp avslutar den, när inget av dess jobb är skickat och ohämtat).
  const klar = (await Promise.all(omgorJobb(pfx, klippLista, bokst, tbBokst).map(id => jobbStatus(ctx, id)))).every(AVSLUTAD);
  st = await subState(ctx);
  const rad = { ...korning, resultat, kostnad, ersatt: nya.map(f => basename(f)), klarAt: klar ? new Date().toISOString() : null };
  await sub(ctx, { omgor: { ...(st.omgor ?? {}), pagaende: klar ? null : korning, klara: [...(st.omgor?.klara ?? []), ...(klar ? [rad] : [])], senaste: rad } });
  const underkanda = klippLista.filter(k => !(resultat[k]?.godkand));
  const varfor = k => (resultat[k]?.block ? (resultat[k].orsak ?? `${resultat[k].ersatta.length} av ${resultat[k].ersatta.length + resultat[k].nekade.length} klipp ersatta; kvar som förut: ${resultat[k].nekade.join(', ')}`)
    : resultat[k]?.status === 'done' || resultat[k]?.rader ? 'underkänd' : resultat[k]?.status ?? 'okänt');
  const note = underkanda.length ? `inte ersatta: ${underkanda.map(k => `${k} (${varfor(k)})`).join(', ')}` : null;
  // Vad dealern sedan saknar skriver steget klippkarta (pafyllningLage), som köas efter varje omgörning.
  return setStep(ctx, 'omgor', { status: underkanda.length ? 'delvis' : 'klar', nr: korning.nr, klipp: klippLista, nya: nya.map(f => f.slice(L.dealer.length + 1).replace(/\\/g, '/')), note,
    ...(niva ? { begard } : {}) });
}

export const _intern = { till24, klipp, readFile, referensbild, omgorJobb, bytBlock, levereradePosIou, noteraNyaBlock, vantbitKlipp, ankarna, ankraLeverans };
