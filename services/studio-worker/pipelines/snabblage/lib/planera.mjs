// Plansteget: alla jobb, modeller, uppskattade credits och vad som väljs automatiskt, innan något betalt körs.
// Skriver ingenting själv; snabblage.mjs skriver plan.json och plan.md (och journalens planöversikt).
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { bakgrundPrompt, portrattPrompt, stolPrompt, tolkaBord, tolkaDealer, tolkaRum, tolkaStol } from './beskrivning.mjs';
import { PRIS, aleph2, filmbankAv, usd, wan3 } from './kostnad.mjs';
import { BORDSKANT_TOLERANS, REFERENS_FORSOK, SKO_TOLERANS } from './inramning.mjs';
import { BAKGRUND_GRANS, GLID_GRANS, GLID_STEG } from './klippkontroll.mjs';
import { HELFIGUR_REGEL, TILLBORD, tillBordJobb, TILLBORD_REGEL } from './tillbord.mjs';
import { TALKROPP_REGEL, TALKROPP_SEKUNDER, talkroppJobb } from './talkropp.mjs';
import { VANTBITAR, VANTBIT_RUTOR, VANTBIT_UT, vantbitJobb } from './dealer.mjs';
import { OMGOR_VANTBITAR } from '../../../../../packages/studio-registry/server/snabb-omgor.mjs';
import { CLIP_TIERS, CLIP_TIER_DEFAULT, CLIP_TIER_LABELS, CLIP_TIER_PLAN, clipTier, clipTierFill, clipTierSlots } from '../../../../../packages/presentation/contracts/clip-tiers.mjs';
import { sha256, sha256File } from './util.mjs';

export const STEG = ['portratt', 'bakgrund', 'bord', 'stol', 'dealer', 'placering', 'scen', 'entre', 'loopar', 'lobbymedia', 'paket', 'publicera'];
/** Vad varje steg kräver utöver Node och nätet (underlag för webbversionen: Vercel kan inget av detta utom Node + nät). */
export const KRAVER = Object.freeze({
  portratt: { verktyg: ['Runway (RUNWAY_API_KEY)', 'ffmpeg (mätning)'], vercel: 'nej (ffmpeg för auto-valet; själva anropet går)' },
  bakgrund: { verktyg: ['Runway', 'videostudions lib/runway (jobbjournal, passning 1920×1088→1080, V3)', 'ffmpeg/ffprobe'], vercel: 'delvis: studions webbläge gör jobbet med sharp, men auto-valets mätning och zonförslaget använder ffmpeg' },
  bord: { verktyg: ['förval: bara filkopia', 'ny stil: Python (numpy, Pillow, scipy) + headless Chrome + three.js + Meshy-GLB'], vercel: 'förval ja; ny stil nej' },
  stol: { verktyg: ['Runway', 'videostudions lib/runway', 'Python (numpy, Pillow, scipy) för friläggningen', 'ffmpeg'], vercel: 'nej (Python)' },
  dealer: { verktyg: ['Dealer Factory v1.7.0 (Python-venv: requests, python-dotenv, imageio-ffmpeg)', 'filmbanken (PAOW-banken 47 MB eller Standard 2 astrid2-v1 44 MB)', 'Python med numpy (scan_key, patch_floor)', 'ffmpeg', 'repot (verify-admin-import, MP4-läsaren)'], vercel: 'nej' },
  placering: { verktyg: ['repots kontrakt (geometry.js, composition-settings, media-standard-v3)', 'ffmpeg (avkodning för kontrollen)'], vercel: 'nej (ffmpeg); utan kontrollen ja' },
  scen: { verktyg: ['git (worktree)', 'npm ci + media:import i apps/studio', 'studions validate/timeline'], vercel: 'nej (git, filsystem)' },
  entre: { verktyg: ['studion (next start) + headless Chromium (stills.mjs)', 'Python (numpy, Pillow, scipy: prep.py, finish.py)', 'ffmpeg', 'Runway'], vercel: 'nej' },
  loopar: { verktyg: ['Runway', 'videostudions lib/runway', 'ffmpeg (utsnitt och mätning)', 'repots kontrakt'], vercel: 'delvis: anropen ja, utsnitt/mätning nej' },
  lobbymedia: { verktyg: ['studions export: next start + headless Chromium + ffmpeg'], vercel: 'nej (studions export svarar 503 på webben)' },
  paket: { verktyg: ['filsystem', 'repots robot/skript (klippkarta) och robot-import.mjs --validate', 'ffprobe'], vercel: 'nej (filsystem)' },
  publicera: { verktyg: ['Admins HTTP-API (robot-import.mjs)'], vercel: 'ja i princip (bara HTTP), men körs av produktionsagenten' },
});
export const BETALDA = new Set(['portratt', 'bakgrund', 'stol', 'dealer', 'entre', 'loopar']);

export const FORVAL = Object.freeze({
  // vantbit: kandidater per väntbit (en wan3-kandidat à 100 credits; Jakob 2026-11-07: tre väntbitar à 100).
  kandidater: { portratt: 2, bakgrund: 2, stol: 2, entre: 2, loop: 2, beteende: 2, vantbit: 1 },
  zonerMax: 4, zonerMin: 2,
  // Vilovarianterna och väntbitarna är klippnivån Utökads (clip-tiers.mjs CLIP_TIER_PLAN), förvalet för en kedja utan nivå;
  // kandidaterna för entre, beteende och vantbit ovan är också Utökads (provet håller dem lika).
  beteenden: [...CLIP_TIER_PLAN.utokad.beteenden],   // + ror-handerna (fabrikens vila, gratis) och den tysta gesten
  // Importens förkontroll (snabb-import-plan.mjs snabbImportPreflight) läser fältet som "planen har en standardvila".
  // Grundloopen görs sedan 2026-11-06 med wan3 (kandidater.beteende kandidater), inte längre ur paow_andas med aleph2.
  vilaCykler: 3,
  // Väntbitarna (dealer.mjs VANTBITAR): korta vilor medan spelaren bestämmer sig, 0–3 stycken.
  vantbitar: CLIP_TIER_PLAN.utokad.vantbitar,
});

const ID = /^[a-z][a-z0-9-]{1,38}$/;
/** Antalet väntbitar i indata: förvalet när fältet saknas, annars ett heltal 0 … OMGOR_VANTBITAR.length. */
function vantbitarAv(value) {
  if (value === undefined) return FORVAL.vantbitar;
  if (!Number.isInteger(value) || value < 0 || value > OMGOR_VANTBITAR.length) throw new Error(`vantbitar ska vara 0–${OMGOR_VANTBITAR.length}`);
  return value;
}
/**
 * Klippnivån (omfattning) ur indata: grund eller utokad (clip-tiers.mjs), utokad när fältet saknas (en kedja från före
 * nivåerna). Kastar vid ett okänt värde.
 */
export function omfattningAv(value) {
  const niva = clipTier(value);
  if (!niva) throw new Error(`omfattning ska vara ${CLIP_TIERS.join(' eller ')}`);
  return niva;
}
/**
 * Indata med en annan nivås förval för det som nivån styr (vilovarianter, väntbitar, tal-kroppen och kandidater): underlaget
 * för planens kostnad per nivå. Ett värde som inte är planens egen nivås förval är uttryckligt i indata och står kvar, så att
 * raden för planens nivå är planen själv. Fältet omfattning finns bara för en annan nivå än förvalet, som i normaliseraIndata.
 */
export function nivaIndata(indata, niva) {
  const mal = omfattningAv(niva), egen = omfattningAv(indata.omfattning), N = CLIP_TIER_PLAN[mal], E = CLIP_TIER_PLAN[egen];
  const { omfattning: _bort, ...rest } = indata;
  const lika = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const forval = (key, value) => (lika(value, E[key]) ? N[key] : value);
  const beteenden = forval('beteenden', indata.beteenden);
  const kandidater = Object.fromEntries(Object.entries(indata.kandidater ?? {}).map(([key, value]) => [key, key in E.kandidater && value === E.kandidater[key] ? N.kandidater[key] : value]));
  return { ...rest, kandidater, beteenden: Array.isArray(beteenden) ? [...beteenden] : beteenden, talkropp: forval('talkropp', indata.talkropp), vantbitar: forval('vantbitar', indata.vantbitar),
    ...(mal !== CLIP_TIER_DEFAULT ? { omfattning: mal } : {}) };
}
/** Väntbitarnas jobb i planen: en indata utan fältet (från före 2026-11-07) har inga. */
export const vantbitPlan = indata => (Number.isInteger(indata.vantbitar) ? OMGOR_VANTBITAR.slice(0, indata.vantbitar) : [])
  .flatMap(nr => letters(indata.kandidater.vantbit ?? 1).map(c => ({ id: vantbitJobb(nr, c), nr, c })));
/** Indata från CLI:t (eller workern) → kanonisk form. Kastar vid fel. */
export function normaliseraIndata(raw) {
  const namn = String(raw.namn ?? '').trim();
  if (!ID.test(namn)) throw new Error(`--namn ska vara gemener, siffror och bindestreck (fick "${namn}")`);
  for (const k of ['rum', 'bord', 'stol', 'dealer']) if (!String(raw[k] ?? '').trim()) throw new Error(`--${k} saknas (beskrivning på svenska)`);
  // Klippnivån (clip-tiers.mjs) ger förvalen för vilovarianter, väntbitar, tal-kroppen och kandidaterna; ett uttryckligt fält
  // i indata går före nivån.
  const omfattning = omfattningAv(raw.omfattning), N = CLIP_TIER_PLAN[omfattning];
  const kandidater = { ...FORVAL.kandidater, ...N.kandidater, ...(raw.kandidater ?? {}) };
  for (const [k, v] of Object.entries(kandidater)) if (!Number.isInteger(v) || v < 1 || v > 4) throw new Error(`kandidater.${k} ska vara 1–4`);
  return {
    schemaVersion: 1, namn,
    rum: String(raw.rum).trim(), bord: String(raw.bord).trim(), stol: String(raw.stol).trim(), dealer: String(raw.dealer).trim(),
    foto: raw.foto ? String(raw.foto) : null, fotoSha256: raw.fotoSha256 ?? null,
    rumEn: raw.rumEn ?? null, dealerEn: raw.dealerEn ?? null, stolEn: raw.stolEn ?? null,
    bakgrundFil: raw.bakgrundFil ?? null, stolFil: raw.stolFil ?? null, bordFil: raw.bordFil ?? null,
    adminId: raw.adminId ?? namn, etikett: raw.etikett ?? namn.split('-').map(s => s.charAt(0).toUpperCase() + s.slice(1)).join(' '),
    rumsnamn: raw.rumsnamn ?? null,
    kandidater, zonerMax: raw.zonerMax ?? FORVAL.zonerMax, beteenden: raw.beteenden ?? [...N.beteenden], gest: raw.gest !== false, vilaCykler: raw.vilaCykler ?? FORVAL.vilaCykler,
    // Till och från bord är alltid med (Jakob 2026-11-07): tillBord: false i indata räknas inte längre.
    tillBord: true,
    // Tal-kroppen (talkropp.mjs, 2026-11-07): underlaget för de bakade talklippen. En indata från före ändringen saknar
    // fältet och planeras som förut (planens indata-sha ändras inte).
    talkropp: raw.talkropp === undefined || raw.talkropp === null ? N.talkropp : raw.talkropp !== false,
    // Väntbitarna (2026-11-07): en indata från före ändringen saknar fältet och planeras utan dem.
    vantbitar: raw.vantbitar === undefined ? N.vantbitar : vantbitarAv(raw.vantbitar),
    // Grön enhets skydd (gronenhet.mjs) är på som standard; gronSkydd: false stänger av det för en dealer (till exempel ett
    // grönt plagg som skyddet annars gör grått). Fältet finns bara när det är avstängt, så att planens indata-sha är oförändrad.
    ...(raw.gronSkydd === false ? { gronSkydd: false } : {}),
    // Filmbanken som dealern görs ur (kostnad.mjs FILMBANKER, 2026-11-07): workern skriver standardbanken i nya planer. Fältet
    // finns bara för en annan bank än PAOW, så att en plan från före Standard 2 behåller sin indata-sha och sin bank.
    ...(raw.filmbank !== undefined && raw.filmbank !== 'paow' ? { filmbank: filmbankAv({ filmbank: raw.filmbank }).bank } : {}),
    // Klippnivån (2026-11-08): fältet finns bara för en annan nivå än Utökad, så att en plan från före nivåerna behåller sin
    // indata-sha och sitt innehåll.
    ...(omfattning !== CLIP_TIER_DEFAULT ? { omfattning } : {}),
  };
}
export const indataSha = indata => sha256(Buffer.from(JSON.stringify({ ...indata, skapad: undefined })));

/**
 * Planens text för ett jobb i till och från bord (tillBordJobb). En wan3-del säger också vad riktningens andra del är: en
 * syntetisk övergång har inget jobb och syns annars inte i planen.
 */
const tillBordVad = t => {
  if (t.typ === 'helfigur') return `helfigur-ankare kandidat ${t.kandidat}: dealern stående med hela figuren, på grönt (VILA och fotot som referenser)`;
  const r = t.riktning, d = r.delar[t.del];
  const andra = r.delar.flatMap((x, i) => (i !== t.del && x.syntetisk ? [`; del ${i + 1} (${x.forsta} → ${x.sista}) är en syntetisk övergång, ${TILLBORD.syntetiskRutor} rutor (${String(TILLBORD.syntetiskRutor / 24).replace('.', ',')} s), gratis och utan jobb`] : [])).join('');
  return `${r.situation === 'enter' ? 'till bord (Dealer kommer in)' : 'från bord (Dealer går ut)'} del ${t.del + 1} av ${r.delar.length}, wan3, 16:9: första = ${d.forsta}, sista = ${d.sista}${andra}`;
};
const job = (id, modell, endpoint, credits, vad) => ({ id, modell, endpoint, ovre: credits.ovre ?? credits, forvantat: credits.forvantat ?? credits.ovre ?? credits, vad });
const letters = n => Array.from({ length: n }, (_, i) => String.fromCharCode(97 + i));

/**
 * Bygger planen. roots behövs bara för att kontrollera att återanvända filer finns. Planen har kostnaden per klippnivå
 * (nivaer: dealersteget och totalen om samma dealer gjordes med varje nivå); nivaer: false hoppar över den.
 */
export function planera(indata, { roots = {}, nivaer: medNivaer = true } = {}) {
  const D = tolkaDealer(indata.dealer), R = tolkaRum(indata.rum), B = tolkaBord(indata.bord), S = tolkaStol(indata.stol);
  const dealerEn = indata.dealerEn ?? D.en, rumEn = indata.rumEn ?? R.en, stolEn = indata.stolEn ?? S.en;
  const k = indata.kandidater, n = indata.namn, FB = filmbankAv(indata);
  const antaganden = [], varningar = [...D.varningar];
  const okanda = { dealer: indata.dealerEn ? [] : D.okanda, rum: indata.rumEn ? [] : R.okanda, stol: indata.stolEn ? [] : S.okanda };
  for (const [f, w] of Object.entries(okanda)) if (w.length) varningar.push(`Oöversatta ord i --${f}: ${w.join(', ')} (skickas som de är; ange --${f}-en "<engelsk text>" för att styra prompten).`);
  const steg = [];

  // 1 porträtt
  const foto = indata.foto;
  steg.push({ nr: 1, id: 'portratt', rubrik: 'Porträtt (identitetsreferens)', betalt: !foto,
    jobb: foto ? [] : letters(k.portratt).map(c => job(`portratt-${c}`, 'gen4_image', '/v1/text_to_image', PRIS.gen4_image.credits, `porträtt 1080:1440 ur beskrivningen, seed ${7000 + c.charCodeAt(0)}`)),
    indata: foto ? { foto, sha256: indata.fotoSha256 } : { prompt: portrattPrompt(dealerEn) },
    autoVal: foto ? 'Fotot används direkt som @identity (inget val).' : 'Mätt per kandidat: ren bakgrund (luma-spridning i kanten), centrerad person (omskrivande ruta), och plaggets färg mot beskrivningen (ΔE mot den tolkade skjortfärgen). Lägst poäng vinner; alla kandidater sparas.',
    utdata: ['01-portratt/portratt.png', '01-portratt/val.json'] });
  if (!foto) antaganden.push('Inget foto: porträttet genereras med gen4_image (1080:1440, ingen referens) och blir Dealer Factorys identitetsbild. Fotot kan läggas till senare med --foto; då görs dealern om från början (alla block binds till referensbildens sha256).');

  // 2 bakgrund
  const bgReuse = indata.bakgrundFil;
  steg.push({ nr: 2, id: 'bakgrund', rubrik: 'Bakgrund 1920×1080', betalt: !bgReuse,
    jobb: bgReuse ? [] : letters(k.bakgrund).map((c, i) => job(`bakgrund-${c}`, 'gen4_image', '/v1/text_to_image', PRIS.gen4_image.credits, `layout ${R.layout.id}, seed ${9300 + i}`)),
    indata: bgReuse ? { fil: bgReuse } : { layout: `${R.layout.id} (${R.layout.skal})`, prompt: bakgrundPrompt(rumEn) },
    autoVal: 'Kontrast bakom dealern (WCAG-kvot mellan väggens medelfärg i x 760–1160, y 60–415 och hår- respektive plaggfärg; högst minsta kvot vinner) med krav på tomt golv (kanttäthet i x 480–1440, y 640–1080 ≤ 1,6 × bildens median). Ligger två inom 5 % av bästa kontrast vinner den med mest rörliga motiv (zonpoäng = synlighet × kanttäthet i layoutens föremål). Alla sparas; byt med --val bakgrund=<b>.',
    utdata: ['02-bakgrund/bakgrund.png (+ .v3.json)', '02-bakgrund/val.json', '02-bakgrund/zoner-forslag.json'] });

  // 3 bord: filmbankens Standardbord ur registret (filmed-profiles/registry.mjs), ingen Runway och inget eget bord.
  steg.push({ nr: 3, id: 'bord', rubrik: 'Bord (filmbankens Standardbord ur registret)', betalt: false, jobb: [],
    indata: { kalla: indata.bordFil ? `--bord-fil ${indata.bordFil} (standardbordet, på exakt sha256)` : 'registeredTableStandard(standardbanken) i materialbanken, på exakt sha256' },
    autoVal: 'Inget val: registrets Standardbord för standardbanken (bord A sedan PR #1094). Placeringen (bord- och dealerplan, landningsrader, kontaktrad) läses ur bildens V3-manifest.',
    utdata: ['03-bord/bord.png (+ .v3.json)', '03-bord/val.json'] });

  // 4 stol
  const chairReuse = indata.stolFil;
  steg.push({ nr: 4, id: 'stol', rubrik: 'Stol (frilagd, S1-vinkeln)', betalt: !chairReuse,
    jobb: chairReuse ? [] : letters(k.stol).map((c, i) => job(`stol-${c}`, 'gen4_image', '/v1/text_to_image', PRIS.gen4_image.credits, `chair-image 1080:1440 med S1:s suddiga siluett, seed ${9400 + i}`)),
    indata: chairReuse ? { fil: chairReuse } : { prompt: stolPrompt({ ...S, en: stolEn }), referens: 'material/38-nordisk-stol/skript/s1-siluett-gra-pa-gront.png' },
    autoVal: 'Friläggs med dealernyckeln + despill (som 38-nordisk-stol), speglas så att ryggen står till höger. Mätt: gröna opaka pixlar (krav 0), siluettens geometri mot S1 (RMS av den omskrivande rutans kanter, krav ≤ 0,12) och färgavstånd ΔE mot plagg och hår (högst minsta ΔE vinner).',
    utdata: ['04-stol/stol-alfa.png (+ .v3.json)', '04-stol/val.json'] });

  // 5 dealer
  const dealerJobs = [
    // Spärren före blocken (inramning.mjs): en bild som hamnar fel mot filmbankens bord görs om, högst REFERENS_FORSOK
    // bilder. Omförsöken kostar bara när de behövs: förväntat 0 för dem.
    ...Array.from({ length: REFERENS_FORSOK }, (_, i) => job(i ? `dealer-referensbild-${i + 1}` : 'dealer-referensbild', 'gpt_image_2_5_flare', '/v1/text_to_image (Dealer Factory cli.py keyframe --identity)',
      { ovre: PRIS.gpt_image_2_5_flare.credits, forvantat: i ? 0 : PRIS.gpt_image_2_5_flare.forvantat }, i ? `ny referensbild ${i + 1} om bild ${i} hamnar fel mot filmbankens bord (bara vid behov)` : `VILA-bild i ${FB.bank === 'paow' ? 'PAOW-posen' : `posen ur ${FB.namn}`} med porträttet/fotot som @identity`)),
    ...FB.block.map(b => job(`dealer-${b.block}`, 'aleph2', '/v1/video_to_video (Dealer Factory cli.py generate)', b, `${b.block} ur ${FB.namn} → fabrikens klipp`)),
    ...letters(k.beteende).map(c => job(`dealer-andning-${c}`, 'wan3 (auto_1080p)', '/v1/image_to_video', wan3(5), 'standardvilan (grundloopen, bara andas), första = sista ruta = VILA')),
    ...indata.beteenden.flatMap(b => letters(k.beteende).map(c => job(`dealer-${b}-${c}`, 'wan3 (auto_1080p)', '/v1/image_to_video', wan3(5), `beteendevariant "${b}", första = sista ruta = VILA`))),
    ...(indata.gest ? letters(k.beteende).map(c => job(`dealer-gest-${c}`, 'wan3 (auto_1080p)', '/v1/image_to_video', wan3(5), 'tyst gest (en liten handrörelse vid bordet, aldrig mot munnen) för de tio talfacken, första = sista ruta = VILA')) : []),
    // Till bord och från bord (transition.scene/enter, /exit): helfigur-ankaret och en wan3-del per riktning och kandidat (delen
    // mellan VILA och ankaret är en syntetisk övergång, gratis och utan jobb; tillbord.mjs), dealerklipp på grön skärm. Alltid
    // med i nya planer (normaliseraIndata); en indata från före 2026-11-06 saknar fältet (undefined) och får dem inte, så att
    // en redan godkänd plan behåller sin kostnad.
    ...(indata.tillBord === true ? tillBordJobb(letters(k.entre)).map(t => job(t.id, t.modell, t.endpoint, t.credits, tillBordVad(t))) : []),
    // Tal-kroppen: underlaget som MuseTalk lägger munnen på i de bakade talklippen (wan3 10 s, läpparna stängda).
    ...(indata.talkropp === true ? talkroppJobb(letters(k.beteende)).map(t => job(t.id, 'wan3 (auto_1080p)', '/v1/image_to_video', t.credits,
      `tal-kropp ${TALKROPP_SEKUNDER} s (underlag för bakat tal: lugn dealer, läpparna stängda, blick i kameran), första = sista ruta = VILA`)) : []),
    // Väntbitarna: korta vilor (rutorna 0–12 och tillbaka ur kandidaten) medan spelaren bestämmer sig.
    ...vantbitPlan(indata).map(v => job(v.id, 'wan3 (auto_1080p)', '/v1/image_to_video', wan3(5), `väntbit ${v.nr} (${VANTBITAR[v.nr].beskrivning}), första = sista ruta = VILA; biten är rutorna 0–${VANTBIT_UT - 1} och tillbaka (${VANTBIT_RUTOR} rutor)`)),
  ];
  const vantbitNr = [...new Set(vantbitPlan(indata).map(v => v.nr))];
  steg.push({ nr: 5, id: 'dealer', rubrik: 'Dealer (Dealer Factory v1.7.0 + vila, varianter, gest)', betalt: true, jobb: dealerJobs,
    indata: { beskrivning: dealerEn, klader: D.kladerEn, harfarg: D.harfarg, kladfarg: D.kladfarg, bank: `bank/${FB.dir} (${FB.block.length} block, VILA.png, plan.json, ${FB.bank === 'paow' ? 'Kevins profil' : `profilen ${FB.profil}`})`, filmbank: FB.bank, filmbankProfil: FB.profil, vilaKalla: '<namn>_vila.png (ruta 0 ur block_01) som första och sista ruta' },
    autoVal: [
      `Spärr på referensbilden FÖRE blocken: nyckelprovet (torson ≥ 95 % opak, bakgrunden ≥ 98 % bortnycklad med standardnyckeln 0,23/0,15) och inramningen mot filmbanken (relingsbandets överkant på bankens rad ${FB.reling} ± ${BORDSKANT_TOLERANS} px, skons ände ± ${SKO_TOLERANS} px). Underkänd bild = en ny bild, högst ${REFERENS_FORSOK}; underkänns alla stoppas dealern utan block.`,
      `Klippkontrollen efter split och Admin-exporten och på varje kandidat (gratis, ffmpeg och pixelmätning): kantremsorna högst ${BAKGRUND_GRANS * 100} % icke-grönt i varje bildruta, och bordskanten var ${GLID_STEG}:e ruta högst ${GLID_GRANS} px spännvidd och högst ${GLID_GRANS} px från VILA. Ett underkänt levererat klipp ger status delvis; kedjan stannar före importen och klippet görs om med omgor.`,
      `Golvet under y 1450 efter blocken: > 0,5 % kvar → patch_floor.py ur ${FB.bank === 'paow' ? 'PAOW-blocket' : `blocket i ${FB.namn}`} (gratis, som Vera), sedan cli.py split igen.`,
      'MP4-läsaren (timing_check.mjs): underkända klipp kodas om med -bf 0 (reencode_bf0.py). verify-admin-import ska ge OK i alla tre stegen.',
      `Grundloopen: av ${k.beteende} wan3-kandidater väljs den med minst rest mot filmbankens bordskant och sedan lägst söm (MAD sista→första) bland dem som börjar och slutar i VILA (siluett-IoU ≥ 0,94), har golvet ≤ 0,5 %, står still med händerna (siluettändring < 1 % och luma < 1,5 % mot ruta 0, vila-matning.md) och vars reling inte vandrar (± ${BORDSKANT_TOLERANS} px). En kvarvarande lodrät rest mot filmbanken bärs av dealerns ram i leveransen (grundloopens passning).`,
      'Varianter och gest: siluett-IoU mot VILA ≥ 0,94 i första och sista rutan, golvet ≤ 0,5 %, och rörelse i målregionen (ögon för blinkar, huvud/hand för kliar-huvud, hand vid munnen för gesten). Högst rörelse bland godkända vinner.',
      'Fabrikens vila (fingrar) blir varianten ror-handerna (gratis).',
      ...(indata.tillBord === true ? [`Till bord och från bord (alltid med, ${k.entre} kandidater per wan3-del; ett underkänt par stoppar inte dealern): ${HELFIGUR_REGEL} ${TILLBORD_REGEL}`] : []),
      ...(indata.talkropp === true ? [`Tal-kroppen (${k.beteende} kandidater): ${TALKROPP_REGEL}`] : []),
      ...(vantbitNr.length ? [`Väntbitarna (frivilliga, ${k.vantbit ?? 1} kandidat per väntbit): siluett-IoU mot VILA ≥ 0,94 i bitens första och sista ruta, golvet ≤ 0,5 % och klippkontrollen; mest rörelse i målregionen vinner. En väntbit som ingen kandidat klarar levereras inte, och dealern blir klar ändå.`] : []),
    ],
    utdata: ['admin_export/klipp/ (38)', 'admin_export/filmed_profile.json', `vila/${n}_vila_andning_01.mp4 (standard)`, `vila/${n}_vila_${indata.beteenden.length ? `{ror-handerna,${indata.beteenden.join(',')}}` : 'ror-handerna'}_01.mp4 (variant)`, `gest/${n}_gest_mun_01.mp4`, ...(indata.talkropp === true ? [`vila/${n}_vila_talkropp_01.mp4 (tal-kropp, manuell variant)`] : []), ...(vantbitNr.length ? [`vila/${n}_vila_vantbit-{${vantbitNr.join(',')}}_01.mp4 (väntbitar, fas decide)`] : []), ...(indata.tillBord === true ? [`scen/${n}_scen_{enter,exit}_01.mp4 (grön skärm, helfigur, ${TILLBORD.rutor} rutor)`] : []), 'klippkarta.json', 'vila.json'] });
  const omfattning = omfattningAv(indata.omfattning);
  if (omfattning !== CLIP_TIER_DEFAULT) antaganden.push(`Omfattning ${CLIP_TIER_LABELS[omfattning]}: bara det spelet behöver (grundloopen, blocken, gesten och till och från bord${indata.kandidater.entre === 1 ? ' med en kandidat per del' : ''}). Det som Utökad har utöver (${clipTierFill(omfattning, 'utokad').join(', ')}) fylls på i efterhand med omgörningen niva:utokad, som bara gör det dealern saknar.`);
  antaganden.push('Beteendevarianter och gest görs med wan3 auto_1080p (20 credits/s) med låst första och sista ruta = VILA i stället för gen4_turbo (720p, bara första rutan): klippen börjar och slutar då garanterat i vilan och behöver ingen fram-och-tillbaka-klippning. Det är klientens högsta kvalitet för bild till video (skript/entre-utgang/README.md).');
  antaganden.push('Standardvilan (grundloopen) görs som gesterna: wan3 auto_1080p, 5 s, med VILA som första och sista ruta. Då får den samma inramning som varianterna, gesten och blockens VILA-rutor och en sömlös skarv. Med aleph2 på paow_andas och bara referensbilden vid sekund 0 placerade modellen dealern fritt (Arga Clownen 2026-11-06: cirka 65 px högre och mindre än VILA).');
  if (indata.tillBord === true) antaganden.push('Till bord och från bord görs som dealerklipp på grön skärm (Jakob 2026-11-06: ingen inbakad bakgrund) och visar hela dealerns figur (Jakob 2026-11-07): ett helfigur-ankare (gpt_image_2_5_flare, dealern stående med fötter, på hennes plats) och per riktning en wan3-del i 16:9 (1920×1080) mellan ankaret och en tom grön ruta (VILA-bilden utan dealern, kortskon kvar) samt en syntetisk tonad övergång (0,5 s, gratis) mellan VILA och ankaret med benen dolda. Dealerplanet står centrerat i bildens höjd med grön kant åt båda sidor, så att klippet fyller dealerns 16:9-plan och dealern går ut genom bildens vänsterkant; i spelet döljer bordet benen där det står. De planeras alltid; ett underkänt par stoppar inte dealern och görs om med omgor tillbord.');
  antaganden.push(indata.talkropp === true
    ? `Fabrikens 38 klipp görs exakt som Vera/Orbit (alla fem block, ${FB.namn}). De tio talfacken får den tysta gesten (capability v45). Talklippen ingår inte i kedjan: tal-kroppen görs här, och replikerna (ElevenLabs) bakas sedan med MuseTalk på en GPU av talkedjan (services/studio-worker/tools/tal-korare.mjs) och läggs i Admin som godkända tagningar och standard i talfacken.`
    : `Fabrikens 38 klipp görs exakt som Vera/Orbit (alla fem block, ${FB.namn}). Talklipp, ElevenLabs och läppsynk ingår inte: de tio talfacken får den tysta gesten (capability v45).`);

  // 6 placering
  steg.push({ nr: 6, id: 'placering', rubrik: 'Placering (Standardbordets placering ur dess V3-manifest)', betalt: false, jobb: [],
    indata: { geometri: 'Standardbordets placering för standardbanken (table-standard.mjs applyTableStandard, med kontaktraden)', kalla: 'robot/placering-v3.json (v2-format)' },
    autoVal: 'Inget val: placeringen är Standardbordets. Kontrollen räknar landningsavvikelse, vilokort på filten och andel handpixlar på filten med dealerns egen VILA-bild, kontaktraden mot dealerns uppmätta midja, och visar vilken placering grundloopens lodräta rest skulle ge (när dealerns ram inte bär den).',
    utdata: ['placering-v3.json', '06-placering/kontroll.json'] });

  // 7 scen
  const today = new Date(), wt = `${n}-koordinater-${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`;
  steg.push({ nr: 7, id: 'scen', rubrik: 'Studioscen + koordinatfiler (worktree)', betalt: false, jobb: [],
    indata: { worktree: `.worktrees/${wt}`, branch: `jakob/claude-${wt}` },
    autoVal: 'Inget val. Dealerfilen byggs ur klippkartan; scenen får dealerFit identitet och kontrolleras med studions validateCoordinate och buildTimeline (0 varningar, RMS ≈ 0 px).',
    utdata: [`coordinates/{backgrounds,tables,chairs}/${n}-*-v1.json`, `coordinates/dealers/${n}.json`, `coordinates/scenes/${n}-snabblage.json`] });

  // 8 entré/utgång
  steg.push({ nr: 8, id: 'entre', rubrik: 'Helscens-entré och -utgång (v46)', betalt: true,
    jobb: ['enter', 'exit'].flatMap(r => letters(k.entre).map(c => job(`entre-${r}-${c}`, 'wan3 (auto_1080p)', '/v1/image_to_video', wan3(5), r === 'enter' ? 'in genom högra bildkanten, första ruta = tom scen, sista = VILA' : 'ut genom högra bildkanten, första ruta = VILA, sista = tom scen'))),
    indata: { metod: 'skript/entre-utgang (stills.mjs → prep.py → wan3 → finish.py)' },
    autoVal: 'Per riktning: lägst andel ändrade pixlar i VILA-änden (robotrutan, mål < 1 %), tomma änden ≈ 0 utanför skon och otherMax < 0,5 % (finish.py --measure-only). Klarar ingen kraven väljs den bästa ändå och planen flaggar omtag.',
    utdata: [`scen/${n}_scen_enter_full_01.mp4`, `scen/${n}_scen_exit_full_01.mp4`, '*.v3.json, *.measure.json, kontaktark'] });

  // 9 loopar
  const zMax = indata.zonerMax;
  steg.push({ nr: 9, id: 'loopar', rubrik: `Zonloopar (${FORVAL.zonerMin}–${zMax} zoner)`, betalt: true,
    jobb: Array.from({ length: zMax }, (_, z) => letters(k.loop).map(c => job(`loop-zon${z + 1}-${c}`, 'kling3.0_standard', '/v1/image_to_video', PRIS['kling3.0_standard'].credits, `zon ${z + 1} (ur bakgrundens zonförslag), kandidat ${c}`))).flat(),
    indata: { zoner: 'ur layoutens föremål (fönster, gardiner, växt, kamin), i klingformat 720:1280, 960:960 eller 1280:720; bara zoner som syns ovanför bordet (≥ 60 %)', dagsljus: 'daylight 600 s på fönsterzonen (gratis)' },
    autoVal: 'Per zon: rörelse ≥ 1,2 och söm ≤ 1,0 (39-nordisk-miljo/finish.mjs), högst rörelse vinner. Zonerna rangordnas på synlighet och textur; antalet zoner (2–4) är så många som klarar synligheten. Credits ovan är högsta antalet.',
    utdata: ['09-loopar/zoner-final.json', 'material/…/bakgrundsupplevelse-mall.json', 'loopar/<zon>/<sha>.mp4 (+ .v3.json)'] });

  // 10 lobbymedia
  steg.push({ nr: 10, id: 'lobbymedia', rubrik: 'Lobbymedia (v47) och demovideo', betalt: false, jobb: [],
    indata: { kommando: `node scripts/export-video.mjs --scene ${n}-snabblage --start --lobby-media (worktreens apps/studio)` },
    autoVal: 'Inget val: lobbybild 720² och lobbyloop 540² härleds ur standardvilan.', utdata: ['10-lobby/lobbybild.jpg', '10-lobby/lobbyloop.mp4', '10-lobby/lobbymedia.json', 'studio-export/<scen>-<tid>.mp4'] });

  // 11 paket, 12 publicera
  steg.push({ nr: 11, id: 'paket', rubrik: 'Paket i Orbit-format (PAKET.md)', betalt: false, jobb: [],
    indata: { format: 'som ny-dealer/robot: admin_export, klippkarta.json, vila/, gest/, scen/, material.json, placering-v3.json, vila.json + material/snabblage-<namn>/' },
    autoVal: 'Inget val. Kontroll: robot-import.mjs --source <namn> --validate (offline) ska ge 0 problem.', utdata: ['PAKET.md', 'material.json', `material/snabblage-${n}/`] });
  steg.push({ nr: 12, id: 'publicera', rubrik: 'Importera & publicera (produktionsagenten)', betalt: false, jobb: [],
    indata: { kommando: `node robot-import.mjs --source ${n} --dealer-id ${indata.adminId} --dealer-label "${indata.etikett}" --lane ${n}-prov --no-motion --validate | --dry-run --prod --session-cache | --apply --all --session-cache` },
    autoVal: 'Körs inte av snabbläget. Kommandot skrivs i PAKET.md.', utdata: ['(produktionen)'] });

  for (const s of steg) s.kraver = KRAVER[s.id];
  for (const s of steg) { s.ovre = s.jobb.reduce((a, j) => a + j.ovre, 0); s.forvantat = s.jobb.reduce((a, j) => a + j.forvantat, 0); s.kommando = s.id === 'publicera' ? '(produktionsagenten)' : `node snabblage.mjs --namn ${n} --steg ${s.id}${s.betalt ? ' --send' : ''}`; }
  const total = { ovre: steg.reduce((a, s) => a + s.ovre, 0), forvantat: steg.reduce((a, s) => a + s.forvantat, 0) };
  const loopMin = FORVAL.zonerMin * k.loop * PRIS['kling3.0_standard'].credits, loopMax = zMax * k.loop * PRIS['kling3.0_standard'].credits;
  total.lagst = total.forvantat - loopMax + loopMin;
  return {
    schema: 'snabblage-plan/1', namn: n, skapad: new Date().toISOString(), indataSha256: indataSha(indata), indata,
    tolkning: { dealer: { en: dealerEn, klader: D.kladerEn, harfarg: D.harfarg, harfargKalla: D.harfargKalla, kladfarg: D.kladfarg, kladfargKalla: D.kladfargKalla },
      rum: { en: rumEn, layout: R.layout }, bord: B, stol: { en: stolEn, typ: S.typ }, okanda },
    antaganden, varningar, steg, total: { ...total, usdOvre: usd(total.ovre), usdForvantat: usd(total.forvantat) },
    omfattning, ...(medNivaer ? { nivaer: nivaKostnad(indata, roots) } : {}),
  };
}

/**
 * Planens kostnad per klippnivå för samma dealer (nivaIndata): facken, dealerstegets jobb och credits och totalen. Bara
 * dealersteget skiljer mellan nivåerna; kedjan (kinds/snabb.mjs) lägger porträttet till.
 */
export function nivaKostnad(indata, roots = {}) {
  return Object.fromEntries(CLIP_TIERS.map(niva => {
    const p = planera(nivaIndata(indata, niva), { roots, nivaer: false }), d = p.steg.find(s => s.id === 'dealer');
    return [niva, { rubrik: CLIP_TIER_LABELS[niva], fack: clipTierSlots(niva).length, dealer: { jobb: d.jobb.length, ovre: d.ovre, forvantat: d.forvantat },
      total: { ovre: p.total.ovre, forvantat: p.total.forvantat } }];
  }));
}

const nf = v => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
export function planMarkdown(plan) {
  const L = [];
  const t = plan.tolkning;
  L.push(`# Snabbläge: plan för \`${plan.namn}\``, '');
  L.push(`- **Skapad:** ${plan.skapad} (indata-sha256 \`${plan.indataSha256.slice(0, 16)}…\`). Inget är skickat; varje betalt steg körs med sitt eget kommando.`);
  L.push(`- **Totalt:** högst **${nf(plan.total.ovre)} credits = ${plan.total.usdOvre} USD**; förväntat ${nf(plan.total.forvantat)} credits (${plan.total.usdForvantat} USD) med alla zonloopar, ${nf(plan.total.lagst)} med två zoner.`);
  L.push(`- **Inget kredittak** (Jakob). Varje jobb får en PLAN-rad i \`${plan.namn}/JOURNAL.md\` före anropet och en BETALT-rad efter.`, '');
  L.push('## Indata och tolkning', '');
  L.push('| | Jakobs text | Skickas som (engelska) |', '| --- | --- | --- |');
  L.push(`| Dealer | ${plan.indata.dealer} | ${t.dealer.en} |`, `| Rum | ${plan.indata.rum} | ${t.rum.en} (layout ${t.rum.layout.id}: ${t.rum.layout.skal}) |`);
  L.push(`| Bord | ${plan.indata.bord} | trä ${t.bord.tra}, filt ${t.bord.filt} (${t.bord.yta}), bakkant ${t.bord.back}${t.bord.ateranvand ? ` = 37-nordiskt-bord ${t.bord.ateranvand}` : ''} |`);
  L.push(`| Stol | ${plan.indata.stol} | ${t.stol.typ}, ${t.stol.en} |`);
  L.push(`| Foto | ${plan.indata.foto ?? '(inget)'} | ${plan.indata.foto ? 'identitetsbild direkt' : 'porträtt genereras (steg 1)'} |`, '');
  L.push(`Färger för kontrastmåtten: hår ${JSON.stringify(t.dealer.harfarg)} (${t.dealer.harfargKalla}), plagg ${JSON.stringify(t.dealer.kladfarg)} (${t.dealer.kladfargKalla}). Mäts om ur porträttet/fotot när det finns.`, '');
  if (plan.varningar.length) { L.push('## Varningar', ''); for (const v of plan.varningar) L.push(`- ${v}`); L.push(''); }
  L.push('## Steg och kostnad', '');
  L.push('| Nr | Steg | Betalt | Jobb | Modell | Högst | Förväntat | Kommando |', '| ---: | --- | --- | ---: | --- | ---: | ---: | --- |');
  for (const s of plan.steg) L.push(`| ${s.nr} | ${s.rubrik} | ${s.betalt ? 'ja' : 'nej'} | ${s.jobb.length} | ${[...new Set(s.jobb.map(j => j.modell))].join(', ') || '–'} | ${nf(s.ovre)} | ${nf(s.forvantat)} | \`${s.kommando}\` |`);
  L.push(`| | **Summa** | | **${plan.steg.reduce((a, s) => a + s.jobb.length, 0)}** | | **${nf(plan.total.ovre)}** | **${nf(plan.total.forvantat)}** | |`, '');
  L.push('Allt i ordning (med återupptagning, färdiga utdata hoppas över): `node snabblage.mjs --namn ' + plan.namn + ' --kör`.', '');
  if (plan.nivaer) {
    L.push('## Kostnad per nivå', '', `Planen gör nivån **${CLIP_TIER_LABELS[plan.omfattning ?? CLIP_TIER_DEFAULT]}**. Samma dealer med varje nivå (bara dealersteget skiljer):`, '');
    L.push('| Nivå | Fack | Dealerns jobb | Dealersteget högst | Förväntat | Totalt högst | Förväntat |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const [niva, r] of Object.entries(plan.nivaer)) L.push(`| ${r.rubrik}${niva === plan.omfattning ? ' (vald)' : ''} | ${r.fack} | ${r.dealer.jobb} | ${nf(r.dealer.ovre)} | ${nf(r.dealer.forvantat)} | ${nf(r.total.ovre)} | ${nf(r.total.forvantat)} |`);
    L.push('');
  }
  L.push('## Jobb för jobb', '');
  for (const s of plan.steg.filter(s => s.jobb.length)) {
    L.push(`### ${s.nr}. ${s.rubrik}`, '', '| Jobb | Modell | Endpoint | Högst | Förväntat | Vad |', '| --- | --- | --- | ---: | ---: | --- |');
    for (const j of s.jobb) L.push(`| \`${j.id}\` | ${j.modell} | ${j.endpoint} | ${j.ovre} | ${j.forvantat} | ${j.vad} |`);
    L.push('');
  }
  L.push('## Vad som väljs automatiskt och hur', '');
  for (const s of plan.steg) L.push(`- **${s.nr}. ${s.rubrik}:** ${Array.isArray(s.autoVal) ? s.autoVal.join(' ') : s.autoVal}`);
  L.push('', 'Alla kandidater sparas. Ett val byts i efterhand med `--val <steg>=<kandidat>` (t.ex. `--val bakgrund=b`); stegen efter det markeras inaktuella och görs om utan nya betalda jobb där det går (placering, scen, paket).', '');
  L.push('## Prompter', '');
  for (const s of plan.steg) if (s.indata?.prompt) L.push(`- **${s.rubrik}:** ${s.indata.prompt}`);
  L.push('');
  L.push('## Var stegen kan köras', '', '| Steg | Kräver | Vercel |', '| --- | --- | --- |');
  for (const s of plan.steg) L.push(`| ${s.nr}. ${s.id} | ${s.kraver.verktyg.join('; ')} | ${s.kraver.vercel} |`);
  L.push('');
  L.push('## Antaganden (Jakob svarar inte på frågor; det försiktigaste är valt)', '');
  for (const a of plan.antaganden) L.push(`- ${a}`);
  L.push('');
  return `${L.join('\n')}\n`;
}

/** Kontrollerar att en fil som ska återanvändas finns, och ger dess sha (för indata.json). */
export function filInfo(file) { return file && existsSync(file) ? { fil: file, namn: basename(file), sha256: sha256File(file) } : null; }
export { join };
