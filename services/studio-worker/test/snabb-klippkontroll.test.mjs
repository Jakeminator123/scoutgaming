// Klippkontrollen i snabbläget: varje levererat dealerklipp prövas för en påhittad bakgrund (Arga Clownens röda draperier
// i pos5 och pos6) och för en bordskant som glider i klippet (pos3-i 801→777, pos7-iv 800→785) eller ligger fel mot VILA.
// Klippen är syntetiska (ffmpeg kodar rutor som provet ritar); inget betalt, ingen Dealer Factory, inga klipp i repot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BAKGRUND_GRANS, GLID_GRANS, KLIPPKONTROLL_VERSION, SCEN_REMSA, bakgrundAndel, bedomKlipp, klippNamn, klippPoser, kontrolleraKlipp, kontrolleraLeverans, kontrolleraScenklipp, korrigeraFiler, korrigeraKlipp, korrigeringText, scenSituation, skalaIAndar, vilaReferens, vilaReling } from '../pipelines/snabblage/lib/klippkontroll.mjs';
import { TILLBORD } from '../pipelines/snabblage/lib/tillbord.mjs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { delaUnderkanda, klippkontrollNote } from '../pipelines/snabblage/lib/dealer.mjs';
import { validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
const skip = !hasFfmpeg && 'ffmpeg saknas';
const ctx = { tools: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' } };
const W = 1080, H = 1920;
const GRON = [40, 200, 70], RELING = [90, 235, 110], TOPP = [100, 250, 120], ROD = [170, 30, 40], HUD = [200, 150, 120], MORK = [30, 30, 30];

/**
 * En ruta i filmbankens pose på grönskärm: ett relingsband (18 rader från `rail`) med en ljusaste rad som kan ligga var som
 * helst i bandet (`topp`, rader från överkanten), en mörk kropp i mitten som når 590 · `kropp` rader över relingen (hela
 * bilden flyttar sig med relingen, som i en aleph2-glidning; kropp > 1 är en dealer som vuxit), och valfritt röda fält i
 * vänster kantremsa (draperier) eller en arm som når vänster kant under bordskanten.
 */
function ruta({ rail = 740, topp = 3, draperi = false, arm = false, kropp = 1 } = {}) {
  const rgb = Buffer.alloc(W * H * 3);
  const fill = (x0, y0, x1, y1, c) => { const rad = Buffer.alloc((x1 - x0) * 3); for (let x = 0; x < x1 - x0; x++) rad.set(c, x * 3); for (let y = y0; y < y1; y++) rad.copy(rgb, (y * W + x0) * 3); };
  fill(0, 0, W, H, GRON);
  fill(0, rail, W, rail + 18, RELING);
  fill(0, rail + topp, W, rail + topp + 3, TOPP);
  fill(300, rail - Math.round(590 * kropp), 780, rail, MORK);
  // Draperierna: vänster remsa utom relingens rader (cirka 56 % av kantremsorna, som clownens 53–57 %).
  if (draperi) { fill(0, 0, 200, 560, ROD); fill(0, 1040, 200, H, ROD); }
  // Armen vid utdelningen till plats 1: från kroppen ut till kanten under relingen (cirka 6 % av kantremsorna).
  if (arm) fill(0, 1000, 300, 1150, HUD);
  return rgb;
}
/** Kodar rutorna som en mp4 (24 fps, H.264 yuv420p, som fabrikens klipp). */
function klipp(file, rutor) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', '24', '-i', '-', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-pix_fmt', 'yuv420p', '-bf', '0', file],
    { input: Buffer.concat(rutor.map(o => ruta(o))), maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, String(r.stderr));
  return file;
}
/**
 * En ruta i till/från bord (16:9, 1920×1080, tillbord.mjs): grön kant, dealerplanet (ruta() nedskalad till 608×1080 vid
 * x 656) när dealern sitter i VILA, en gående dealer (mörk) med vänsterkanten vid `gaende`, och valfritt draperier i
 * bildens högra kant.
 */
const SW = 1920, SH = 1080;
function scenRuta({ vila = false, gaende = null, draperi = false } = {}) {
  const rgb = Buffer.alloc(SW * SH * 3);
  const fill = (x0, y0, x1, y1, c) => { const rad = Buffer.alloc((x1 - x0) * 3); for (let x = 0; x < x1 - x0; x++) rad.set(c, x * 3); for (let y = y0; y < y1; y++) rad.copy(rgb, (y * SW + x0) * 3); };
  fill(0, 0, SW, SH, GRON);
  if (vila) {
    const src = ruta({ rail: 740 }), { x: px, w: pw } = TILLBORD.plan;
    for (let y = 0; y < SH; y++) { const sy = Math.floor(y * H / SH); for (let x = 0; x < pw; x++) { const sx = Math.floor(x * W / pw), o = (sy * W + sx) * 3; src.copy(rgb, (y * SW + px + x) * 3, o, o + 3); } }
  }
  if (gaende !== null) fill(gaende, 120, gaende + 260, 900, MORK);
  if (draperi) fill(1400, 0, SW, SH, ROD);
  return rgb;
}
function scenKlipp(file, rutor) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${SW}x${SH}`, '-r', '24', '-i', '-', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-pix_fmt', 'yuv420p', '-bf', '0', file],
    { input: Buffer.concat(rutor.map(o => scenRuta(o))), maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, String(r.stderr));
  return file;
}
function bild(file, opts) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', '-', '-frames:v', '1', file], { input: ruta(opts) });
  assert.equal(r.status, 0, String(r.stderr));
  return file;
}

test('bakgrunden: draperier i kanten faller, en arm som når kanten (cirka 6 %) klarar sig, och gränsen ligger mellan dem', { skip }, () => {
  const liten = opts => { const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', '-', '-vf', 'scale=270:480:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { input: ruta(opts), maxBuffer: 1 << 24 }); return r.stdout; };
  const gron = bakgrundAndel(liten()), arm = bakgrundAndel(liten({ arm: true })), draperi = bakgrundAndel(liten({ draperi: true }));
  assert.ok(gron < 0.005, `grönt ${gron}`);
  assert.ok(arm > 0.04 && arm < 0.08, `armen ${arm}`);
  assert.ok(draperi > 0.5 && draperi < 0.6, `draperierna ${draperi}`);
  assert.ok(arm < BAKGRUND_GRANS && draperi > BAKGRUND_GRANS);
  // Clownens mätta värden: pos1 5,8 %, draperierna 53–57 %, Vera och Orbit under 5 %.
  for (const [pct, ok] of [[5.8, true], [4.3, true], [53, false], [57, false]]) {
    assert.equal(bedomKlipp({ bakgrund: [0.001, pct / 100, 0.002], reling: [{ ruta: 0, y: 801 }] }).godkand, ok, `${pct} %`);
  }
});

test('glidningen: spännvidden inom klippet och avståndet till VILA, högst 4 px', () => {
  const rel = ys => ys.map((y, i) => ({ ruta: i * 4, y }));
  assert.equal(GLID_GRANS, 4);
  // Clownens ror-handerna: 800–801 i alla rutor, VILA 801.
  assert.equal(bedomKlipp({ bakgrund: [0], reling: rel([801, 800, 801, 801]), vila: 801 }).godkand, true);
  // pos3-i: 802 → 778 (24 px), pos7-iv: 800 → 786.
  const pos3 = bedomKlipp({ bakgrund: [0], reling: rel([802, 801, 790, 778, 778]), vila: 801 });
  assert.equal(pos3.godkand, false); assert.equal(pos3.reling.spann, 24);
  assert.match(pos3.fel.join('; '), /glider 24 px i klippet \(802 i ruta 0 → 778 i ruta 12/);
  // pos4-i: stilla på 778 men 23 px från VILA: hoppar vid klippbytet.
  const pos4 = bedomKlipp({ bakgrund: [0], reling: rel([778, 778, 778]), vila: 801 });
  assert.equal(pos4.godkand, false); assert.equal(pos4.reling.spann, 0); assert.match(pos4.fel[0], /23 px från VILA/);
  // Exakt på gränsen klarar sig (Orbits kliar-huvud: 738–742 mot VILA 738).
  assert.equal(bedomKlipp({ bakgrund: [0], reling: rel([738, 742, 740]), vila: 738 }).godkand, true);
  // En ruta utan bordskant i klippets sista mätpunkt underkänns (ingen granne efter den).
  assert.match(bedomKlipp({ bakgrund: [0], reling: [{ ruta: 0, y: 801 }, { ruta: 4, y: null }], vila: 801 }).fel[0], /ingen bordskant i ruta 4/);
});

// Empas omgjorda pos6-iv (2026-11-07): "ingen bordskant i ruta 12" när armen täckte mätkolumnen i en enda punkt, med 738
// i ruta 8 och 16. En sådan punkt fylls mellan grannarna; två i rad, en ände utan band eller grannar som skiljer sig mer
// än glidgränsen fäller fortfarande klippet.
test('en enstaka mätpunkt utan bordskant mellan två mätta fylls, annars fäller den klippet', () => {
  const rel = ys => ys.map((y, i) => ({ ruta: i * 4, y }));
  const pos6iv = bedomKlipp({ bakgrund: [0], reling: rel([739, 738, 738, null, 738, 738]), vila: 739 });
  assert.equal(pos6iv.godkand, true, pos6iv.fel.join('; '));
  assert.deepEqual(pos6iv.reling.fyllda, [12]); assert.equal(pos6iv.reling.saknas, 0);
  assert.match(bedomKlipp({ bakgrund: [0], reling: rel([738, null, null, 738]), vila: 738 }).fel[0], /^ingen bordskant i ruta 4, 8$/);
  assert.match(bedomKlipp({ bakgrund: [0], reling: rel([null, 738, 738]), vila: 738 }).fel[0], /^ingen bordskant i ruta 0$/);
  assert.match(bedomKlipp({ bakgrund: [0], reling: rel([738, null, 746]), vila: 738 }).fel.join('; '), /ingen bordskant i ruta 4/);
  // En fylld punkt döljer ingen glidning: grannarna mäts som förut (Clownens pos3-i 802 → 778 med ett hål).
  assert.match(bedomKlipp({ bakgrund: [0], reling: rel([802, 801, null, 790, 778]), vila: 801 }).fel.join('; '), /glider 24 px/);
});

test('syntetiska klipp: en dealer som växt 5 % i sista rutan fälls, en lutning mitt i klippet mäts inte', { skip, timeout: 120_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-klippkontroll-skala-'));
  const ref = await vilaReferens(ctx, bild(join(dir, 'kalle_vila.png'), { rail: 740 }));
  // Som Empas pos5-iv: ruta 0 är VILA (nyckelbilden), sedan växer dealern. Version 2 tog ruta 0 och godkände.
  const vaxer = await kontrolleraKlipp(ctx, klipp(join(dir, 'vaxer.mp4'), [{ rail: 740 }, { rail: 740, kropp: 1.03 }, { rail: 740, kropp: 1.05 }]), ref);
  assert.equal(vaxer.godkand, false);
  assert.equal(vaxer.skala.ruta, 2); assert.equal(vaxer.skala.rutor, 2);
  assert.match(vaxer.fel.join('; '), /skalan avviker [45](\.\d)? % från VILA i ruta 2/);
  // En lutning mitt i klippet mäts inte: bara ändarna avgör.
  const lutar = await kontrolleraKlipp(ctx, klipp(join(dir, 'lutar.mp4'), [{ rail: 740 }, { rail: 740, kropp: 0.94 }, { rail: 740 }]), ref);
  assert.equal(lutar.godkand, true, lutar.fel?.join('; '));
});

test('syntetiska klipp: draperier faller på bakgrunden, en bordskant som vandrar 15 px faller på glidningen, en stabil och en arm i kanten klarar sig', { skip, timeout: 120_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-klippkontroll-'));
  const vila = await vilaReling(ctx, bild(join(dir, 'vila.png'), { rail: 740 }));
  assert.ok(Math.abs(vila - 740) <= 1, `VILA ${vila}`);
  const fem = o => Array.from({ length: 5 }, (_, i) => ({ rail: 740, ...o(i) }));
  // Stabil: den ljusaste raden flyttar sig 10 rader inom bandet (clownens 804/814), överkanten ligger stilla.
  const stabil = await kontrolleraKlipp(ctx, klipp(join(dir, 'stabil.mp4'), fem(i => ({ topp: i % 2 ? 13 : 2 }))), { vila });
  assert.equal(stabil.godkand, true, stabil.fel?.join('; '));
  assert.ok(stabil.reling.spann <= 1, JSON.stringify(stabil.reling));
  const arm = await kontrolleraKlipp(ctx, klipp(join(dir, 'arm.mp4'), fem(i => ({ arm: i >= 2 }))), { vila });
  assert.equal(arm.godkand, true, arm.fel?.join('; '));
  assert.ok(arm.bakgrundMaxPct > 4 && arm.bakgrundMaxPct < 8, String(arm.bakgrundMaxPct));
  const draperi = await kontrolleraKlipp(ctx, klipp(join(dir, 'draperi.mp4'), fem(() => ({ draperi: true }))), { vila });
  assert.equal(draperi.godkand, false);
  assert.match(draperi.fel.join('; '), /bakgrunden är inte grön: 5\d(\.\d)? % av kantremsorna/);
  assert.equal(draperi.bakgrundRutorOver, 5);
  // 13 rutor: bordskanten 740 → 755 (var 4:e ruta mäts: 0, 4, 8, 12).
  const glider = await kontrolleraKlipp(ctx, klipp(join(dir, 'glider.mp4'), Array.from({ length: 13 }, (_, i) => ({ rail: 740 + Math.round(i * 15 / 12) }))), { vila });
  assert.equal(glider.godkand, false);
  assert.ok(Math.abs(glider.reling.spann - 15) <= 1, JSON.stringify(glider.reling));
  assert.match(glider.fel.join('; '), /bordskanten glider 1[456] px i klippet/);
  assert.equal(glider.bakgrundMaxPct < 1, true);
});

test('leveransen: varje klipp mäts en gång per innehåll, och ett underkänt klipp ger en rad som säger vad som ska göras', { skip, timeout: 120_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-leverans-kontroll-'));
  const dealer = join(dir, 'kalle');
  for (const d of ['admin_export/klipp', 'vila', 'gest', 'scen', 'generated/pose']) await mkdir(join(dealer, ...d.split('/')), { recursive: true });
  const vilaPng = bild(join(dealer, 'generated', 'pose', 'kalle_vila.png'), { rail: 740 });
  const fem = o => Array.from({ length: 5 }, () => ({ rail: 740, ...o }));
  klipp(join(dealer, 'admin_export', 'klipp', 'kalle_pos2.mp4'), fem({}));
  klipp(join(dealer, 'admin_export', 'klipp', 'kalle_pos5.mp4'), fem({ draperi: true }));
  klipp(join(dealer, 'vila', 'kalle_vila_andning_01.mp4'), fem({ rail: 752 }));
  klipp(join(dealer, 'gest', 'kalle_gest_mun_01.mp4'), fem({}));
  // Till bord (scen/, 16:9) importeras sedan v54 och mäts med sin egen kontroll (kontrolleraScenklipp).
  scenKlipp(join(dealer, 'scen', 'kalle_scen_enter_01.mp4'), [{ gaende: 40 }, { gaende: 300 }, { vila: true }]);
  const a = await kontrolleraLeverans(ctx, { dealerDir: dealer, vilaPng });
  assert.deepEqual(Object.keys(a.klipp).sort(), ['admin_export/klipp/kalle_pos2.mp4', 'admin_export/klipp/kalle_pos5.mp4', 'gest/kalle_gest_mun_01.mp4', 'scen/kalle_scen_enter_01.mp4', 'vila/kalle_vila_andning_01.mp4']);
  assert.equal(a.klipp['scen/kalle_scen_enter_01.mp4'].scen, true);
  assert.equal(a.klipp['scen/kalle_scen_enter_01.mp4'].godkand, true, a.klipp['scen/kalle_scen_enter_01.mp4'].fel?.join('; '));
  assert.deepEqual(a.underkanda.sort(), ['admin_export/klipp/kalle_pos5.mp4', 'vila/kalle_vila_andning_01.mp4']);
  assert.match(a.rader.join('\n'), /^pos5: bakgrunden är inte grön/m);
  assert.match(a.rader.join('\n'), /^grundloop: bordskanten ligger 1[123] px från VILA/m);
  // Ett nytt försök (efter omgor) mäter bara klipp som ändrats: pos5 görs om och klarar sig, resten återanvänds.
  klipp(join(dealer, 'admin_export', 'klipp', 'kalle_pos5.mp4'), fem({}));
  const b = await kontrolleraLeverans(ctx, { dealerDir: dealer, vilaPng, tidigare: a });
  assert.equal(b.klipp['admin_export/klipp/kalle_pos2.mp4'], a.klipp['admin_export/klipp/kalle_pos2.mp4'], 'oförändrat klipp återanvänds');
  assert.notEqual(b.klipp['admin_export/klipp/kalle_pos5.mp4'], a.klipp['admin_export/klipp/kalle_pos5.mp4']);
  assert.deepEqual(b.underkanda, ['vila/kalle_vila_andning_01.mp4']);
  const note = klippkontrollNote(a);
  assert.match(note, /^klippkontrollen underkände 2 klipp; gör om pos5, grundloop med steget omgor, och tryck sedan Försök igen\./);
});

test('tvinga klippkontroll är ett uttryckligt undantag som jobbkontraktet tar emot', () => {
  const payload = { namn: 'kalle', steg: 'dealer', send: true, val: {}, tvinga: ['klippkontroll'] };
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload }).payload, payload);
});

test('klippens namn som omgor tar dem', () => {
  assert.equal(klippNamn('admin_export/klipp/arga-clownen_pos5-iv.mp4'), 'pos5-iv');
  assert.equal(klippNamn('admin_export/klipp/arga-clownen_posdealer.mp4'), 'posdealer');
  assert.equal(klippNamn('admin_export/klipp/arga-clownen_vila_till_redo.mp4'), 'vila_till_redo');
  assert.equal(klippNamn('admin_export/klipp/arga-clownen_idle.mp4'), 'idle');
  assert.equal(klippNamn('vila/arga-clownen_vila_andning_01.mp4'), 'grundloop');
  // Till och från bord görs om som ett par med omgor tillbord.
  assert.equal(klippNamn('scen/arga-clownen_scen_enter_01.mp4'), 'tillbord');
  assert.equal(klippNamn('scen/arga-clownen_scen_exit_01.mp4'), 'tillbord');
  // En vilovariant görs om som beteende:<namn>; fabrikens ror-handerna kan inte göras om.
  assert.equal(klippNamn('vila/arga-clownen_vila_blinkar_01.mp4'), 'beteende:blinkar');
  assert.equal(klippNamn('vila/arga-clownen_vila_ror-handerna_01.mp4'), 'arga-clownen_vila_ror-handerna_01');
  const note = klippkontrollNote({ underkanda: ['admin_export/klipp/a_idle.mp4', 'vila/a_vila_blinkar_01.mp4', 'vila/a_vila_ror-handerna_01.mp4'], rader: ['idle: x', 'beteende:blinkar: y', 'a_vila_ror-handerna_01: z'] });
  assert.match(note, /gör om beteende:blinkar med steget omgor; idle, a_vila_ror-handerna_01 kan inte göras om med omgor/);
});

// Korrigera före neka (Jakob 7 nov 2026): en lång aleph2-tagning ska ge godkända klipp. Glidningen och förskjutningen mot
// VILA flyttas bort ruta för ruta upp till 24 px; en smutsig kant, glid över taket och fel skala nekas som förut.
test('korrigera före neka: 9 px förskjutning och 20 px glidning blir godkända, 30 px och en smutsig kant nekas och lämnas orörda', { skip, timeout: 180_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-korrigering-'));
  const ref = await vilaReferens(ctx, bild(join(dir, 'kalle_vila.png'), { rail: 740 }));
  assert.ok(Math.abs(ref.vila - 740) <= 1, `VILA ${ref.vila}`); assert.equal(ref.kroppar.length, 1);
  const glid = (n, fran, till, o = {}) => Array.from({ length: n }, (_, i) => ({ rail: fran + Math.round(i * (till - fran) / (n - 1)), ...o }));
  const sha = f => createHash('sha256').update(readFileSync(f)).digest('hex');

  // 9 px: hela klippet ligger 9 px under VILA. Före: underkänt; efter: flyttat 9 px upp och godkänt, samma rutantal.
  const nio = klipp(join(dir, 'kalle_pos2.mp4'), glid(9, 749, 749));
  assert.match((await kontrolleraKlipp(ctx, nio, ref)).fel.join('; '), /ligger 9 px från VILA/);
  const original = join(dir, 'original', 'kalle_pos2.mp4'), fore = sha(nio);
  const a = await korrigeraKlipp(ctx, nio, { ...ref, original });
  assert.equal(a.status, 'korrigerad', a.orsak);
  assert.equal(a.px.max, ref.vila - 749); assert.equal(a.px.min, a.px.max);
  assert.equal(a.kontroll.godkand, true); assert.equal(a.kontroll.rutor, 9);
  // pos2 är REDO→REDO: korrigeringen prövar inte skalan (spelet lånar passningen av pos2-v; leveranskontrollen gör det).
  assert.equal(a.kontroll.skala, null);
  assert.ok(a.kontroll.reling.motVila <= 1, JSON.stringify(a.kontroll.reling));
  assert.equal(sha(original), fore); assert.notEqual(sha(nio), fore); assert.equal(a.sha256, sha(nio));
  assert.equal((await kontrolleraKlipp(ctx, nio, ref)).godkand, true);
  assert.match(korrigeringText('admin_export/klipp/kalle_pos2.mp4', a), /^pos2: korrigerad -\d px lodrätt \(bordskanten 749 → VILA:s 7[34]\d\)$/);

  // 20 px glidning inom klippet (som pos7-iv 800→785): varje ruta flyttas så långt den gled.
  const glider = klipp(join(dir, 'kalle_pos7-iv.mp4'), glid(13, 740, 760));
  const b = await korrigeraKlipp(ctx, glider, ref);
  assert.equal(b.status, 'korrigerad', b.orsak);
  assert.ok(b.px.min <= -19 && b.px.max >= -1, JSON.stringify(b.px));
  assert.ok(b.kontroll.godkand && b.kontroll.reling.spann <= 2, JSON.stringify(b.kontroll.reling));

  // 30 px: över taket. Nekad med orsaken, filen orörd.
  const lang = klipp(join(dir, 'kalle_pos3-i.mp4'), glid(13, 740, 770)), langFore = sha(lang);
  const c = await korrigeraKlipp(ctx, lang, ref);
  assert.equal(c.status, 'nekad'); assert.match(c.orsak, /upp till 3\d px från VILA:s 7[34]\d \(högst 24 korrigeras\)/);
  assert.equal(sha(lang), langFore);
  assert.match(korrigeringText('admin_export/klipp/kalle_pos3-i.mp4', c), /^pos3-i: nekad, bordskanten ligger upp till/);

  // En smutsig grön kant (draperier) och 9 px: nekas på kanten utan att flyttas.
  const smutsig = klipp(join(dir, 'kalle_pos5.mp4'), glid(5, 749, 749, { draperi: true })), smutsigFore = sha(smutsig);
  const d = await korrigeraKlipp(ctx, smutsig, ref);
  assert.equal(d.status, 'nekad'); assert.match(d.orsak, /^bakgrunden är inte grön: 5\d/);
  assert.equal(sha(smutsig), smutsigFore);

  // Över filer: varje klipp en gång per innehåll; ett nytt försök återanvänder raderna (också det korrigerade klippet).
  const filer = ['kalle_pos2.mp4', 'kalle_pos3-i.mp4'].map(f => ({ rel: `generated/assets/${f}`, fil: join(dir, f) }));
  const e = await korrigeraFiler(ctx, filer, ref);
  assert.deepEqual(e.korrigerade, []); assert.deepEqual(e.nekade, ['generated/assets/kalle_pos3-i.mp4']);
  assert.equal(e.klipp['generated/assets/kalle_pos2.mp4'].status, 'oforandrad');
  const f = await korrigeraFiler(ctx, filer, { ...ref, tidigare: e });
  for (const { rel } of filer) assert.equal(f.klipp[rel], e.klipp[rel], rel);
  assert.deepEqual(f.rader, ['pos3-i: nekad, ' + c.orsak]);
});

test('skalan: mer än 2,5 % från VILA nekas hårt, inom dödzonen godkänns, och en omätt skala prövas inte', () => {
  const bas = { bakgrund: [0], reling: [{ ruta: 0, y: 740 }], vila: 740 };
  assert.equal(bedomKlipp({ ...bas, skala: { skala: 1.02, avvikelse: 0.02 } }).godkand, true);
  assert.equal(bedomKlipp({ ...bas, skala: { skala: 1.025, avvikelse: 0.025 } }).godkand, true);
  const fel = bedomKlipp({ ...bas, skala: { skala: 0.968, avvikelse: 0.032 } });
  assert.equal(fel.godkand, false); assert.match(fel.fel[0], /^skalan avviker 3\.2 % från VILA \(0\.968; högst 2\.5 %\)$/);
  assert.equal(bedomKlipp({ ...bas, skala: null }).godkand, true);
  // Version 2:s fyra Empa-tal (bästa av första, mittersta och sista rutan) fäller fortfarande.
  for (const [skala, pct] of [[0.9658, '3\\.4'], [0.9658, '3\\.4'], [0.9549, '4\\.5'], [0.9534, '4\\.7']]) {
    const r = bedomKlipp({ ...bas, skala: { skala, avvikelse: Math.round(Math.abs(1 - skala) * 10000) / 10000 } });
    assert.equal(r.godkand, false); assert.match(r.fel[0], new RegExp(`^skalan avviker ${pct} % från VILA \\(${skala}; högst 2\\.5 %\\)$`));
  }
});

// Empas skarpa körning 2026-11-07 (kedja 7749d831, dealersteget b801ba68): version 2 underkände pos5-v, pos5, pos6-iv och
// pos6-v ur aleph2-block_03 (0,9658, 0,9658, 0,9549, 0,9534) men släppte igenom pos5-iv, pos5-i, pos6-i och pos6. Måtten
// nedan är kroppAv på Runways egna utdata (block_03, och block_01 ruta 0 och 60 för VILA och REDO) och på filmbankens
// block_03 (PAOW, VILA.png och block_01 ruta 60), mätta 2026-11-07. Filmbanken ligger på 1,000 i varje VILA- och
// REDO-ruta i block_03: givens lutning är inte orsaken. Empas block_03 har vuxit 4–7 % från ruta 21 (hjässa→reling 614–635
// mot VILA:s 595) och fälls nu i båda ändarna, i alla åtta klipp; hennes övriga block och Vera och Robot håller sig under
// 2,2 % (prövat på alla 38 segment per dealer med kontrolleraKlipp).
test('skalan i ändarna: Empas åtta block_03-klipp fälls, filmbankens samma segment och de omgjorda klippen klarar sig', () => {
  assert.equal(KLIPPKONTROLL_VERSION, 4);
  const m = (crownToRail, headWidth, headHeight) => ({ crownToRail, headWidth, headHeight });
  const empaRef = [m(595, 205, 202), m(594, 201, 210)];
  const empa = { 0: m(595, 207, 204), 21: m(614, 195, 216), 59: m(626, 189, 212), 71: m(624, 194.6, 216), 72: m(626, 195, 222),
    93: m(629, 197, 223), 131: m(631, 191, 214), 144: m(621, 194.6, 224) };
  const paowRef = [m(585, 217.8, 256), m(583, 215, 246)];
  const paow = { 0: m(585, 217.8, 256), 21: m(583, 215, 246), 59: m(583, 215, 245), 71: m(586, 217, 256), 72: m(586, 217.4, 256),
    93: m(584, 215, 246), 131: m(583, 215, 245), 144: m(586, 217, 256) };
  const segment = { 'pos5-iv': [0, 71], 'pos5-i': [0, 59], pos5: [21, 59], 'pos5-v': [21, 71], 'pos6-iv': [72, 144], 'pos6-i': [72, 131], pos6: [93, 131], 'pos6-v': [93, 144] };
  const bas = { bakgrund: [0], reling: [{ ruta: 0, y: 738 }], vila: 738 };
  for (const [namn, [a, z]] of Object.entries(segment)) {
    const e = skalaIAndar(empaRef, [a, z].map(ruta => ({ ruta, kropp: empa[ruta] })));
    assert.ok(e.avvikelse > 0.04, `${namn} ${JSON.stringify(e)}`);
    assert.match(bedomKlipp({ ...bas, skala: e }).fel[0], /^skalan avviker [45](\.\d)? % från VILA i ruta \d+ \(0\.9\d+, hjässa→reling 0\.9\d+; högst 2\.5 %\)$/);
    const p = skalaIAndar(paowRef, [a, z].map(ruta => ({ ruta, kropp: paow[ruta] })));
    assert.ok(p.avvikelse <= 0.015, `filmbanken ${namn} ${JSON.stringify(p)}`);
    assert.equal(bedomKlipp({ ...bas, skala: p }).godkand, true);
  }
  // Varför version 2 släppte igenom: pos5-i:s ruta 59 (REDO, huvudet vridet mot skon) ger spelets median 0,991 mot REDO,
  // men hjässa→reling 0,949; och ruta 0 är blockets nyckelbild, alltså VILA.
  const pos5i = skalaIAndar(empaRef, [{ ruta: 0, kropp: empa[0] }, { ruta: 59, kropp: empa[59] }]);
  assert.equal(pos5i.ruta, 59); assert.ok(pos5i.hjassaReling < 0.952, JSON.stringify(pos5i)); assert.deepEqual(pos5i.andar.map(a => a.ruta), [0, 59]);
  // De omgjorda klippen (omgor 5d0bbdac, aleph2 per segment med Empas posebild vid 0 s) ligger rätt: hjässa→reling 586–598.
  const omgjord = { 'pos5-v': [m(592, 205, 204), m(588, 187, 215)], pos5: [m(592, 204.2, 207), m(592, 187, 212)], 'pos6-iv': [m(595, 209, 202), m(594, 195, 210)], 'pos6-v': [m(592, 203, 204), m(594, 179, 213)] };
  for (const [namn, [a, z]] of Object.entries(omgjord)) {
    const o = skalaIAndar(empaRef, [{ ruta: 0, kropp: a }, { ruta: 1, kropp: z }]);
    assert.ok(o.avvikelse <= 0.025, `omgjord ${namn} ${JSON.stringify(o)}`);
  }
  assert.equal(skalaIAndar(empaRef, [{ ruta: 0, kropp: null }]), null);
});

// Till och från bord (scen/, 16:9): högra kanten utanför dealerplanet ska vara grön, den vänstra bär den gående dealern och
// prövas inte; relingen prövas inte, och skalan bara i VILA-änden (dealerplanet utskuret). Ett underkänt par stoppar
// aldrig dealern (delaUnderkanda).
test('till och från bord: högra kanten prövas, den gående dealern i vänster kant klarar sig, skalan mäts i VILA-änden', { skip, timeout: 180_000 }, async () => {
  assert.deepEqual(SCEN_REMSA, [TILLBORD.plan.x + TILLBORD.plan.w, TILLBORD.bild.w]);
  assert.equal(scenSituation('scen/kalle_scen_enter_01.mp4'), 'enter'); assert.equal(scenSituation('x/kalle_scen_exit_01.mp4'), 'exit'); assert.equal(scenSituation('kalle_pos2.mp4'), null);
  const dir = await mkdtemp(join(tmpdir(), 'snabb-scen-kontroll-'));
  const ref = await vilaReferens(ctx, bild(join(dir, 'kalle_vila.png'), { rail: 740 }));
  assert.equal(ref.kroppar.length, 1);
  // Till bord: dealern går in från vänster och sätter sig (sista rutan = VILA i planet).
  const enter = await kontrolleraScenklipp(ctx, scenKlipp(join(dir, 'kalle_scen_enter_01.mp4'), [{ gaende: 0 }, { gaende: 200 }, { gaende: 420 }, { vila: true }]), ref);
  assert.equal(enter.godkand, true, enter.fel?.join('; '));
  assert.equal(enter.scen, true); assert.equal(enter.rutor, 4); assert.equal(enter.reling.matt, 0, 'relingen mäts inte');
  assert.ok(enter.bakgrundMaxPct < 1, String(enter.bakgrundMaxPct));
  assert.ok(enter.skala && enter.skala.avvikelse <= 0.025, JSON.stringify(enter.skala));
  // Från bord med draperier i högra kanten: underkänt på bakgrunden.
  const exit = await kontrolleraScenklipp(ctx, scenKlipp(join(dir, 'kalle_scen_exit_01.mp4'), [{ vila: true, draperi: true }, { gaende: 300, draperi: true }, { draperi: true }]), ref);
  assert.equal(exit.godkand, false);
  assert.match(exit.fel.join('; '), /bakgrunden är inte grön: [78]\d(\.\d)? % av kantremsorna/);
  // Ett omätbart klipp underkänns som mätfel.
  await writeFile(join(dir, 'trasig_scen_enter_01.mp4'), 'inget klipp');
  assert.equal((await kontrolleraScenklipp(ctx, join(dir, 'trasig_scen_enter_01.mp4'), ref)).matfel, true);
  // I leveransen: ett underkänt till/från bord-klipp stoppar inte dealern (frivilligt), ett underkänt blockklipp gör det.
  const k = { underkanda: ['scen/kalle_scen_exit_01.mp4', 'admin_export/klipp/kalle_pos5.mp4'], klipp: { 'scen/kalle_scen_exit_01.mp4': exit, 'admin_export/klipp/kalle_pos5.mp4': { fel: ['bakgrunden är inte grön: 55 %'] } } };
  const delad = delaUnderkanda(k);
  assert.deepEqual(delad.kontroll.underkanda, ['admin_export/klipp/kalle_pos5.mp4']);
  assert.deepEqual(delad.kontroll.rader, ['pos5: bakgrunden är inte grön: 55 %']);
  assert.deepEqual(delad.scen.map(r => r.rel), ['scen/kalle_scen_exit_01.mp4']);
  assert.equal(delaUnderkanda({ underkanda: ['scen/kalle_scen_enter_01.mp4'], klipp: { 'scen/kalle_scen_enter_01.mp4': exit } }).kontroll.underkanda.length, 0);
});

// Version 4 (Empa 2026-11-07): varje ände mot den pose klippet ska ha där, efter spelets passning (mätt i klippets
// första VILA-ände, konstant i klippet, identitet inom dödzonen 2,5 %, omätt utanför 0,95–1,05). Måtten är kroppAv på
// Empas klipp: [hjässa, hjässa→reling, huvudbredd, huvudhöjd, axlar]. Empas levererade klipp ser rätt ut i spelet
// (scoutgaming-recovery/2026-11-07/ny-dealer/empa/spel/README.md) och v4 friar alla 45, Veras 37 och Robots 70; i hennes
// första block_03 (som växte 4–7 %) fäller v4 pos5-iv och pos5-i, där passningen mäts i nyckelbilden och slutet blir 5 %
// för stort, medan passningen rättar pos5-v, pos5 och pos6-klippen.
test('klippkontroll v4: each end against its own pose after the game\'s clip fit (Empa\'s measurements)', () => {
  assert.equal(KLIPPKONTROLL_VERSION, 4);
  const k = ([crown, crownToRail, headWidth, headHeight, axlar = null]) => ({ crown, crownToRail, headWidth, headHeight, axlar });
  const posRef = { VILA: k([144, 595, 205, 202, 494.4]), REDO: k([144, 594, 201, 210, 560.3]) }, kroppar = [posRef.VILA, posRef.REDO];
  const pruva = (poser, start, slut, rutor = 60, lanad = null) => skalaIAndar(kroppar, [{ ruta: 0, pose: poser[0], kropp: k(start) }, { ruta: rutor - 1, pose: poser[1], kropp: k(slut) }], { posRef, lanad });
  const bas = { bakgrund: [0], reling: [{ ruta: 0, y: 738 }], vila: 738 };
  // Empas levererade klipp, också de med smalare axlar i VILA-änden (armbågarna; upplysning): godkända.
  const levererade = {
    'pos5-iv': [['VILA', 'VILA'], [144, 596, 207, 203, 493], [150, 588, 184.6, 210, 450.8], 72],
    'pos6-iv': [['VILA', 'VILA'], [150, 588, 185, 210, 450.8], [152, 586, 183, 207, 455.7], 73],
    'pos6-v': [['REDO', 'VILA'], [148, 590, 194.6, 207, 490.6], [152, 586, 183, 207, 455.7], 52],
    'pos1-iv': [['VILA', 'VILA'], [146, 593, 199, 201, 493.9], [140, 598, 193, 207, 465.7], 81],
    'pos2-i': [['VILA', 'REDO'], [140, 598, 193, 207, 466.5], [142, 596, 199, 202, 531.4], 60],
    hole: [['REDO', 'VILA'], [150, 587, 213, 206, 550.1], [134, 603, 197, 226, 473.7], 39],
    flip: [['VILA', 'VILA'], [134, 604, 197, 224, 473.7], [136, 601, 191.8, 216, 470.1], 56],
    vila_andning_01: [['VILA', 'VILA'], [146, 594, 203, 203, 493.5], [146, 594, 203, 203, 493.7], 120],
    gest_mun_01: [['VILA', 'VILA'], [146, 594, 203, 203, 493.2], [146, 594, 201, 203, 493], 120],
    'pos5-i': [['VILA', 'REDO'], [144, 596, 207, 203, 493], [152, 586, 191, 202, 489], 60],
  };
  for (const [namn, [poser, start, slut, rutor]] of Object.entries(levererade)) {
    const fil = namn.startsWith('vila') ? `vila/empa_${namn}.mp4` : namn.startsWith('gest') ? `gest/empa_${namn}.mp4` : `admin_export/klipp/empa_${namn}.mp4`;
    assert.deepEqual(klippPoser(fil), poser, namn);
    const s = pruva(poser, start, slut, rutor), r = bedomKlipp({ ...bas, skala: s });
    assert.equal(r.godkand, true, `${namn}: ${r.fel.join('; ')}`);
    assert.ok(Math.abs(s.passning.skala - 1) < 1e-9 && s.andar.every(a => Math.abs(a.hjassaPx) <= 9), namn);
  }
  // Empas pos5-iv:s smala slut står som upplysning (axlarna 0,9118), inte som fel.
  assert.equal(pruva(['VILA', 'VILA'], [144, 596, 207, 203, 493], [150, 588, 184.6, 210, 450.8], 72).andar[1].axlar, 0.9118);
  // Hennes första block_03 (Runways svar, före omgörningen): ruta 0 är nyckelbilden (VILA), sedan växer dealern.
  const b03 = { 0: [144, 595, 207, 204], 21: [124, 614, 195, 216], 59: [112, 626, 189, 212], 71: [114, 624, 194.6, 216], 72: [112, 626, 195, 222], 93: [108, 629, 197, 223], 131: [106, 631, 191, 214], 144: [116, 621, 194.6, 224] };
  const gammal = (poser, a, z) => pruva(poser, b03[a], b03[z], z - a + 1);
  // pos5-iv och pos5-i: passningen mäts i nyckelbilden (identitet), och slutet är 5 % för stort: fälls.
  const iv = bedomKlipp({ ...bas, skala: gammal(['VILA', 'VILA'], 0, 71) });
  assert.equal(iv.godkand, false);
  assert.match(iv.fel.join('; '), /VILA-änden i ruta 71 avviker från VILA: hjässa→reling 0\.9535 efter passningen .*hjässan 29 px högre efter passningen \(högst 10\)/);
  assert.match(bedomKlipp({ ...bas, skala: gammal(['VILA', 'REDO'], 0, 59) }).fel.join('; '), /REDO-änden i ruta 59 avviker från REDO: hjässa→reling 0\.9489/);
  // pos5-v, pos6-iv, pos6-i, pos6-v: passningen (0,9535 … 0,9581) rättar dem; pos5 och pos6 lånar -v-syskonets.
  for (const [poser, a, z] of [[['REDO', 'VILA'], 21, 71], [['VILA', 'VILA'], 72, 144], [['VILA', 'REDO'], 72, 131], [['REDO', 'VILA'], 93, 144]]) {
    const s = gammal(poser, a, z);
    assert.ok(s.passning.skala < 0.96 && !s.passning.omatt, JSON.stringify(s.passning));
    assert.equal(bedomKlipp({ ...bas, skala: s }).godkand, true, `${a}–${z}: ${s.fel.join('; ')}`);
  }
  const pos5v = gammal(['REDO', 'VILA'], 21, 71);
  assert.equal(bedomKlipp({ ...bas, skala: pruva(['REDO', 'REDO'], b03[21], b03[59], 39, pos5v.passning) }).godkand, true, 'pos5 med pos5-v:s passning');
  assert.equal(bedomKlipp({ ...bas, skala: pruva(['REDO', 'REDO'], b03[21], b03[59], 39) }).godkand, false, 'pos5 utan syskon: identitet');
  // En passning som spelet inte tar (skalan under 0,95 i VILA-änden): klippet spelas opassat, fälls.
  const omatt = pruva(['VILA', 'VILA'], [104, 640, 215, 220], [104, 640, 215, 220]);
  assert.equal(omatt.passning.omatt, true);
  assert.match(bedomKlipp({ ...bas, skala: omatt }).fel[0], /^passningen mäter skalan 0\.9297 i VILA-änden i ruta 0, utanför 0\.95–1\.05: spelet passar inte klippet$/);
  // Till och från bord: bara VILA-änden (den tomma änden mäts inte).
  assert.deepEqual(klippPoser('scen/empa_scen_enter_01.mp4'), ['tom', 'VILA']);
  assert.deepEqual(klippPoser('scen/empa_scen_exit_01.mp4'), ['VILA', 'tom']);
  const enter = skalaIAndar(kroppar, [{ ruta: 0, pose: 'tom', kropp: null }, { ruta: 119, pose: 'VILA', kropp: k([145, 594, 205, 202, 495.1]) }], { posRef });
  assert.deepEqual([enter.rutor, enter.fel], [1, []]);
  // Posen ur namnet, också kandidaternas (omgörning, grundloop, varianter, talkropp); okänt namn: mäts som i version 3.
  for (const [fil, poser] of [['omgor2-pos5-iv.mp4', ['VILA', 'VILA']], ['empa_pos5.mp4', ['REDO', 'REDO']], ['empa_pos5-v.mp4', ['REDO', 'VILA']], ['empa_hole-i.mp4', ['VILA', 'VILA']],
    ['empa_vila_till_redo.mp4', ['VILA', 'REDO']], ['empa_redo_till_vila.mp4', ['REDO', 'VILA']], ['empa_idle.mp4', ['VILA', 'VILA']], ['dealer-andning-a.mp4', ['VILA', 'VILA']],
    ['kliar-huvud-b.mp4', ['VILA', 'VILA']], ['gest-a.mp4', ['VILA', 'VILA']], ['talkropp-a.mp4', ['VILA', 'VILA']], ['omgor1-beteende-ler.mp4', ['VILA', 'VILA']],
    ['vila/empa_vila_ror-handerna_01.mp4', ['VILA', 'VILA']], ['vaxer.mp4', null], ['empa_flip-i.mp4', null]]) assert.deepEqual(klippPoser(fil), poser, fil);
  // Utan referens för posen (ingen REDO-bild): den änden mäts som i version 3, och fälls på skalan som förut.
  const blandat = skalaIAndar(kroppar, [{ ruta: 0, pose: 'VILA', kropp: k([146, 594, 203, 203, 493.5]) }, { ruta: 59, pose: 'REDO', kropp: k([114, 624, 195, 216, 490]) }], { posRef: { VILA: posRef.VILA } });
  assert.match(bedomKlipp({ ...bas, skala: blandat }).fel.join('; '), /^skalan avviker [45](\.\d)? % från VILA i ruta 59/);
});
