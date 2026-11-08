// Till bord och från bord (tillbord.mjs, helfigur.mjs): planens jobb och kostnad, helfigur-ankaret, den tomma bilden, urvalet,
// sammansättningen och ankaret. Inga betalda
// anrop: klippen är syntetiska (ffmpeg lavfi), och provet med ffmpeg hoppas över där ffmpeg saknas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normaliseraIndata, planera } from '../pipelines/snabblage/lib/planera.mjs';
import { TILLBORD, andbilder, breddaRgba, doldBild, planMask, planMaskRgba, sammanfoga, syntetiskDel, tillBordJobb, tillBordMatt, tillBordPrompt, tomRgba, utanforFigur, valjTillBord, vidga } from '../pipelines/snabblage/lib/tillbord.mjs';
import { HELFIGUR, figurProfil, helfigurBild, helfigurMatt, valjHelfigur, vilaProfil } from '../pipelines/snabblage/lib/helfigur.mjs';
import { decode, image, probe } from '../pipelines/snabblage/lib/matning.mjs';
import { dealerFrameRect } from '../../../packages/presentation/contracts/dealer-framing.mjs';
import { run } from '../pipelines/snabblage/lib/util.mjs';
import { frivilligaTillBord } from '../pipelines/snabblage/lib/dealer.mjs';

const indata = { rum: 'ljus nordisk sommarstuga med ribbvägg i ljus ek, två fönster mot granskog och sjö', bord: 'ask och salvia, bricka',
  stol: 'rostfärgad ull', dealer: 'man 40 år, ljust kort hår, ljusblå randig skjorta, leende' };
const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
const ctx = { tools: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' } };

test('every new plan has till bord and från bord: the helfigur anchor and one wan3 part per direction and candidate', () => {
  const plan = planera(normaliseraIndata({ namn: 'arga-clownen', ...indata, foto: 'foto.jpg' }));
  const dealer = plan.steg.find(s => s.id === 'dealer');
  const tb = dealer.jobb.filter(j => /^dealer-(tillbord|franbord|helfigur)-/.test(j.id));
  assert.deepEqual(tb.map(j => [j.id, j.modell, j.ovre, j.forvantat]), [
    ['dealer-helfigur-a', 'gpt_image_2_5_flare', 8, 6], ['dealer-helfigur-b', 'gpt_image_2_5_flare', 8, 6],
    ...[['tillbord', '1'], ['franbord', '2']].flatMap(([r, del]) => ['a', 'b'].map(c => [`dealer-${r}-${c}-${del}`, 'wan3 (auto_1080p)', 100, 100]))]);
  // Två riktningar × en wan3-del × två kandidater à 100 och två ankarbilder: 416 (förväntat 412) av dealerstegets högsta;
  // delen mellan VILA och ankaret är syntetisk och gratis (2026-11-08).
  assert.deepEqual([dealer.ovre, dealer.forvantat], [3140, 3094]);
  assert.ok(plan.antaganden.some(text => /hela dealerns figur/.test(text)));
  assert.ok(dealer.autoVal.some(text => /Helfigur-ankaret/.test(text) && /alltid med/.test(text)));
  // Alltid med (Jakob 2026-11-07): tillBord: false räknas inte längre.
  const utan = planera(normaliseraIndata({ namn: 'arga-clownen', ...indata, foto: 'foto.jpg', tillBord: false })).steg.find(s => s.id === 'dealer');
  assert.equal(utan.jobb.filter(j => /^dealer-(tillbord|franbord|helfigur)-/.test(j.id)).length, 6);
  // En indata från före ändringarna (utan fälten) behåller sin plan och sin kostnad.
  const { tillBord: _bort, talkropp: _tal, vantbitar: _vb, ...gammal } = normaliseraIndata({ namn: 'arga-clownen', ...indata, foto: 'foto.jpg' });
  const old = planera(gammal).steg.find(s => s.id === 'dealer');
  assert.equal(old.jobb.some(j => /tillbord|franbord|helfigur|talkropp|vantbit/.test(j.id)), false);
  assert.equal(old.ovre, 2024);
});

test('the dealer step skips till bord and från bord when the cap has no room for them, and runs them otherwise', async () => {
  // Rött före rättelsen: steget körde alltid paret (och taket stoppade i stället hela dealersteget).
  const tidigare = { riktningar: { enter: { slut: { iouVila: 0.97 } } }, status: 'delvis', klara: ['enter'] };
  const never = async () => { throw new Error('paret får inte köras när taket inte rymmer det'); };
  assert.deepEqual(await frivilligaTillBord({ hoppa: ['tillbord'] }, { tidigare, kor: never }),
    { ...tidigare, status: 'overhoppad', klara: [], orsak: 'kostnadstaket rymmer inte till och från bord efter det som redan betalats och resten av dealersteget' });
  // Grönt: med utrymme körs paret, och ett fel där blir en rad i stället för att fälla dealern.
  let calls = 0;
  assert.deepEqual(await frivilligaTillBord({ hoppa: [] }, { kor: async () => { calls += 1; return { status: 'klar', klara: ['enter', 'exit'] }; } }), { status: 'klar', klara: ['enter', 'exit'] });
  assert.deepEqual(await frivilligaTillBord({}, { kor: async () => { calls += 1; throw new Error('okänt utfall'); } }), { status: 'fel', fel: 'okänt utfall' });
  assert.equal(calls, 2);
});

test('each direction is two parts locked in the shared anchor: a synthetic fade between VILA and the hidden anchor and one wan3 part, whose prompt keeps the camera still and the whole figure', () => {
  const jobb = tillBordJobb(['a'], 'dealer', ['a']);
  // Rött före 2026-11-08: fyra wan3-delar, också VILA ↔ dold (som zoomade ~2,2× i Mauds omgörningar 3 och 4).
  assert.deepEqual(jobb.map(j => (j.typ === 'helfigur' ? [j.id] : [j.id, j.riktning.delar[j.del].forsta, j.riktning.delar[j.del].sista])), [
    ['dealer-helfigur-a'], ['dealer-tillbord-a-1', 'tom', 'helfigur'], ['dealer-franbord-a-2', 'helfigur', 'tom']]);
  assert.deepEqual(TILLBORD.riktningar.map(r => r.delar.map(d => Boolean(d.syntetisk))), [[false, true], [true, false]]);
  assert.equal(TILLBORD.rutor, TILLBORD.delRutor + TILLBORD.syntetiskRutor - 1);
  // Ändarna: VILA och tom som förut, och delarna möts i ankaret (dold och helfigur är samma bild där klippet visar dem).
  for (const r of TILLBORD.riktningar) {
    assert.deepEqual([r.delar[0].forsta, r.delar[1].sista], [r.forsta, r.sista]);
    assert.deepEqual([r.delar[0].sista, r.delar[1].forsta].sort(), ['dold', 'helfigur']);
  }
  for (const [situation, del] of [['enter', 0], ['exit', 1]]) {
    const text = tillBordPrompt(situation, del, 'a calm dealer');
    assert.match(text, /green chroma-key background/); assert.match(text, /no zoom/); assert.match(text, /a calm dealer/); assert.match(text, /head to the shoes/);
    assert.doesNotMatch(text.replace('Do not add any furniture, table', ''), /table/i, 'the word table makes wan3 draw one');
    assert.doesNotMatch(text, /room|scene|window/i, 'no environment is baked in');
  }
  assert.match(tillBordPrompt('exit', 1), /far left edge/); assert.match(tillBordPrompt('enter', 0), /far left edge/);
});

test('the empty frame removes the dealer and keeps the card in the shoe; dilation covers the fringe', () => {
  const w = 1080, h = 1920, data = Buffer.alloc(w * h * 4);
  for (let k = 0; k < w * h; k++) data.set([20, 210, 40, 255], k * 4);
  const fill = ([x0, y0, x1, y1], rgb) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([...rgb, 255], (y * w + x) * 4); };
  fill([300, 200, 700, 900], [60, 40, 30]);   // dealern
  fill([820, 720, 880, 800], [10, 10, 10]);   // kortet i skon
  const out = tomRgba(image(data, w, h));
  const at = (x, y) => [...out.data.subarray((y * w + x) * 4, (y * w + x) * 4 + 3)];
  assert.deepEqual(at(500, 500), [20, 210, 40], 'the dealer is green');
  assert.deepEqual(at(300 - 4, 500), [20, 210, 40], 'the fringe too');
  assert.deepEqual(at(850, 760), [10, 10, 10], 'the card stays');
  assert.ok(out.borttagetPct > 13 && out.borttagetPct < 15, String(out.borttagetPct));
  const m = new Uint8Array(25); m[12] = 1;
  assert.equal(vidga(m, 5, 5, 1).reduce((a, b) => a + b, 0), 9);
});

test('the 16:9 end frames keep the dealer plane centred at the frame height, with the row green on both sides', () => {
  const { bild, plan } = TILLBORD, w = plan.w, h = bild.h, data = Buffer.alloc(w * h * 4);
  for (let k = 0; k < w * h; k++) data.set([20, 210, 40, 255], k * 4);
  for (let y = 100; y < 600; y++) for (let x = 200; x < 400; x++) data.set([60, 40, 30, 255], (y * w + x) * 4);
  const out = breddaRgba(image(data, w, h));
  assert.equal(out.length, bild.w * bild.h * 4);
  const at = (x, y) => [...out.subarray((y * bild.w + x) * 4, (y * bild.w + x) * 4 + 4)];
  assert.deepEqual(at(plan.x + 300, 300), [60, 40, 30, 255], 'the dealer is copied 1:1 into the plane');
  assert.deepEqual(at(plan.x + 199, 300), [20, 210, 40, 255]);
  for (const x of [0, plan.x - 1, plan.x + plan.w, bild.w - 1]) assert.deepEqual(at(x, 300), [20, 210, 40, 255], `the side at x ${x} is the row green`);
  assert.equal(plan.x * 2 + plan.w, bild.w, 'the plane is centred');
  assert.throws(() => breddaRgba(image(Buffer.alloc(1080 * 1920 * 4), 1080, 1920)), /608×1080/);
});

test('drawn in the 16:9 actor plane, the 16:9 clip fills the plane and its dealer plane lands where the portrait clips are drawn', () => {
  const { bild, plan } = TILLBORD;
  for (const framing of [{ scale: 1, x: 0, y: 0 }, { scale: 1.1, x: 0, y: 0 }, { scale: 0.9, x: 0.05, y: -0.03 }]) {
    const portrait = dealerFrameRect(1080, 1920, 1920, 1080, framing), wide = dealerFrameRect(bild.w, bild.h, 1920, 1080, framing);
    const k = wide[2] / bild.w, x0 = wide[0] + plan.x * k, x1 = wide[0] + (plan.x + plan.w) * k;
    assert.ok(Math.abs(x0 - portrait[0]) <= 0.5 && Math.abs(x1 - (portrait[0] + portrait[2])) <= 0.5, JSON.stringify({ framing, portrait, x0, x1 }));
    assert.deepEqual([wide[1], wide[3]], [portrait[1], portrait[3]], 'same height and top');
  }
  // Standardinramningen: det stående klippet täcker bara mitten, 16:9-klippet hela planet (dealern går ut ur bilden utan snitt).
  const portrait = dealerFrameRect(1080, 1920, 1920, 1080), wide = dealerFrameRect(bild.w, bild.h, 1920, 1080);
  assert.ok(portrait[0] > 600 && portrait[0] + portrait[2] < 1320, String(portrait));
  assert.deepEqual(wide, [0, 0, 1920, 1080]);
  const stor = dealerFrameRect(bild.w, bild.h, 1920, 1080, { scale: 1.1, x: 0, y: 0 });
  assert.ok(stor[0] <= 0 && stor[0] + stor[2] >= 1920, String(stor));
});

test('the choice takes the approved part with the closest anchored ends, and none when none is approved', () => {
  const rader = [{ kandidat: 'a', status: 'done', godkand: true, forsta: { iouVila: 0.97 }, sista: { iouHelfigur: 0.93 } },
    { kandidat: 'b', status: 'done', godkand: true, forsta: { iouVila: 0.95 }, sista: { iouHelfigur: 0.96 } }, { kandidat: 'c', status: 'failed' }];
  assert.equal(valjTillBord(rader).kandidat, 'b', 'the weaker end decides');
  const tomma = [{ kandidat: 'a', status: 'done', godkand: true, forsta: { iouHelfigur: 0.95 }, sista: { tomPct: 0.1 } }, { kandidat: 'b', status: 'done', godkand: true, forsta: { iouHelfigur: 0.95 }, sista: { tomPct: 0.01 } }];
  assert.equal(valjTillBord(tomma).kandidat, 'b');
  assert.equal(valjTillBord([{ kandidat: 'a', status: 'done', godkand: false, forsta: { iouVila: 0.99 }, sista: { iouHelfigur: 0.99 } }]), null, 'an unapproved clip never fills the slot');
});

test('outside the dealer figure: a separate object counts, the figure itself does not', () => {
  const w = 40, h = 30, m = new Uint8Array(w * h), fill = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = 1; };
  fill(5, 5, 15, 25); assert.equal(utanforFigur(m, w, h), 0);
  fill(30, 20, 34, 23); assert.equal(utanforFigur(m, w, h), 12);
});

test('the plane mask covers the dealer plane below the rail with tom.png and fades out beside it', () => {
  const { bild, plan, reling, maskKant } = TILLBORD, data = Buffer.alloc(bild.w * bild.h * 4);
  for (let k = 0; k < bild.w * bild.h; k++) data.set([20, 210, 40, 255], k * 4);
  const out = planMaskRgba(image(data, bild.w, bild.h)), a = (x, y) => out[(y * bild.w + x) * 4 + 3];
  assert.equal(a(plan.x + 10, reling), 255); assert.equal(a(plan.x + plan.w - 1, bild.h - 1), 255);
  assert.equal(a(plan.x + 10, reling - 1), 0, 'above the rail nothing is masked');
  assert.ok(a(plan.x - maskKant / 2, 600) > 0 && a(plan.x - maskKant / 2, 600) < 255, 'a soft edge outside the plane');
  assert.equal(a(plan.x - maskKant - 1, 600), 0); assert.equal(a(100, 900), 0, 'her legs beside the plane stay');
  const i = (600 * bild.w + plan.x + 5) * 4;
  assert.deepEqual([...out.subarray(i, i + 3)], [20, 210, 40]);
});

// Syntetiska bilder i dealerplanets mått (1080×1920): VILA med huvud, hals och bål (avskuren vid relingen) och kortet i
// skon, och en helfigurskandidat (1088×1920) med samma huvud och bål och ben, så att skalan mot VILA blir 1.
const BRUN = '0x3C281E', GRON = '0x14D228';
const ruta = (x, y, w, h, c = BRUN) => `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=${c}:t=fill`;
const VILA_FIGUR = [ruta(440, 160, 200, 220), ruta(480, 380, 120, 50), ruta(320, 430, 440, 410), ruta(820, 720, 60, 80, 'black')];
const HEL_FIGUR = [ruta(444, 100, 200, 220), ruta(484, 320, 120, 50), ruta(324, 370, 440, 730), ruta(384, 1100, 320, 700, '0x202020')];
const bildAv = (ut, w, h, delar) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${GRON}:s=${w}x${h},${delar.join(',')}`, '-frames:v', '1', ut]);
const lopa = (png, sek = 5) => ['-loop', '1', '-framerate', '24', '-t', String(sek), '-i', png];
/** Ett klipp som tonar från en bild till en annan över fyra sekunder (120 rutor). */
const tona = (ut, fran, till) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...lopa(fran), ...lopa(till), '-filter_complex', "[0:v][1:v]blend=all_expr='A*(1-min(1\\,T/4))+B*min(1\\,T/4)',format=yuv420p[v]",
  '-map', '[v]', '-frames:v', '120', '-bf', '0', ut]);
/** Ett klipp där figuren (kandidatens bål, x 324–764, i ankarets ruta i 16:9) går mellan sin plats och bildens vänsterkant över tom. */
const ga = (ut, fig, tom, [r0], ut2in) => {
  const x0 = Math.floor(r0 + 320 * HELFIGUR.plan16), w = Math.ceil(r0 + 768 * HELFIGUR.plan16) - x0, uttryck = ut2in ? `${x0}-${x0 + w}*min(1\\,max(0\\,(t-1)/3))` : `-${w}+${x0 + w}*min(1\\,t/3.5)`;
  return run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...lopa(tom), ...lopa(fig), '-filter_complex', `[1:v]crop=${w}:1080:${x0}:0[f];[0:v][f]overlay=x='${uttryck}':y=0,format=yuv420p[v]`,
    '-map', '[v]', '-frames:v', '120', '-bf', '0', ut]);
};
/** Ankaret för en VILA (dealerplanets mått) i dir: mått, 16:9-bild och samma med benen dolda. */
async function ankareAv(dir, vilaPlan, tom) {
  const kandidat = join(dir, 'kandidat.png');
  await bildAv(kandidat, 1088, 1920, HEL_FIGUR);
  const profil = await vilaProfil(ctx, vilaPlan), matt = helfigurMatt(await decode(ctx, kandidat), profil);
  const helfigur = join(dir, 'helfigur-16x9.png'), dold = join(dir, 'helfigur-dold-16x9.png');
  const bild16 = await helfigurBild(ctx, kandidat, tom, profil, matt, helfigur, { x: TILLBORD.plan.x + profil.mitt * TILLBORD.plan.w / 1080 });
  await doldBild(ctx, helfigur, tom, dold);
  return { kandidat, profil, matt, bild16, helfigur, dold };
}

test('the helfigur anchor: a whole figure on green at VILA scale is approved; one cut by the frame, or of another scale, is not', { skip: !hasFfmpeg && 'ffmpeg saknas' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'helfigur-')), vilaPlan = join(dir, 'vila.png');
  await bildAv(vilaPlan, 1080, 1920, VILA_FIGUR);
  const { vila: _v, tom } = await andbilder(ctx, vilaPlan, dir);
  const { profil, matt, bild16 } = await ankareAv(dir, vilaPlan, tom);
  assert.deepEqual([profil.krona, profil.huvudBredd, profil.axlar, profil.mitt], [160, 200, 430, 540], 'the shoe and the plane sides do not count');
  assert.equal(matt.godkand, true, matt.fel.join('; ')); assert.equal(matt.skala, 1); assert.ok(matt.deltaE < 1, String(matt.deltaE));
  assert.deepEqual([bild16.krona, bild16.ryms], [90, true], 'the crown on VILA\'s row, the feet inside the frame');
  assert.ok(bild16.ruta[0] < TILLBORD.plan.x + 540 * TILLBORD.plan.w / 1080 && bild16.ruta[2] > TILLBORD.plan.x + 540 * TILLBORD.plan.w / 1080, 'standing on her own place');
  const avskuren = join(dir, 'avskuren.png'), annan = join(dir, 'annan.png');
  await bildAv(avskuren, 1088, 1920, [...HEL_FIGUR.slice(0, 3), ruta(384, 1100, 320, 820, '0x202020')]);
  await bildAv(annan, 1088, 1920, [ruta(394, 100, 300, 150), ruta(484, 250, 120, 50), ruta(294, 300, 500, 800), ruta(384, 1100, 320, 700, '0x202020')]);
  const a = helfigurMatt(await decode(ctx, avskuren), profil), b = helfigurMatt(await decode(ctx, annan), profil);
  assert.equal(a.godkand, false); assert.match(a.fel.join(' '), /kant/);
  assert.equal(b.godkand, false); assert.match(b.fel.join(' '), /skalan/);
  assert.equal(valjHelfigur([{ kandidat: 'a', status: 'done', ...a }, { kandidat: 'b', status: 'done', ...matt }]).kandidat, 'b');
  assert.equal(figurProfil(new Uint8Array(100), 10, 10), null);
  assert.ok(HELFIGUR.krav.skalaAvvik > 0);
});

test('a part is measured at both ends and frame by frame: a cut, a foreign object or the wrong end is refused', { skip: !hasFfmpeg && 'ffmpeg saknas', timeout: 120_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tillbord-delar-')), vilaPlan = join(dir, 'vila.png');
  await bildAv(vilaPlan, 1080, 1920, VILA_FIGUR);
  const { vila, tom } = await andbilder(ctx, vilaPlan, dir);
  const { helfigur, dold, bild16 } = await ankareAv(dir, vilaPlan, tom), bilder = { vila, tom, helfigur, dold };
  // Från bord del 1: VILA → rätar på sig (benen dolda i planet).
  const del1 = join(dir, 'del1.mp4'); await tona(del1, vila, dold);
  const m1 = await tillBordMatt(ctx, del1, { andar: { forsta: 'vila', sista: 'dold' }, bilder });
  assert.equal(m1.godkand, true, m1.fel.join('; ')); assert.ok(m1.forsta.iouVila > 0.97 && m1.sista.iouHelfigur > 0.97, JSON.stringify(m1));
  // Del 2: ankaret → ut genom vänsterkanten, med benen bredvid planet.
  const del2 = join(dir, 'del2.mp4'); await ga(del2, helfigur, tom, bild16.ruta, true);
  const m2 = await tillBordMatt(ctx, del2, { andar: { forsta: 'helfigur', sista: 'tom' }, bilder });
  assert.equal(m2.godkand, true, m2.fel.join('; ')); assert.ok(m2.kantRutor > 0 && m2.benRutor > 0, JSON.stringify(m2));
  // Ett klipp i klippet (VILA, sedan står hon på en ruta) hoppar.
  const klipp = join(dir, 'klipp.mp4');
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...lopa(vila, 2.5), ...lopa(helfigur, 2.5), '-filter_complex', '[0:v][1:v]concat=n=2:v=1,format=yuv420p[v]', '-map', '[v]', '-frames:v', '120', '-bf', '0', klipp]);
  const m3 = await tillBordMatt(ctx, klipp, { andar: { forsta: 'vila', sista: 'helfigur' }, bilder });
  assert.equal(m3.godkand, false); assert.match(m3.fel.join(' '), /hoppar/);
  // Ett påhittat föremål vid sidan om dealern.
  const sak = join(dir, 'sak.mp4');
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...lopa(vila), ...lopa(dold), '-filter_complex', `[0:v][1:v]blend=all_expr='A*(1-min(1\\,T/4))+B*min(1\\,T/4)',${ruta(1500, 600, 200, 200, 'black')},format=yuv420p[v]`, '-map', '[v]', '-frames:v', '120', '-bf', '0', sak]);
  const m4 = await tillBordMatt(ctx, sak, { andar: { forsta: 'vila', sista: 'dold' }, bilder });
  assert.equal(m4.godkand, false); assert.match(m4.fel.join(' '), /utanför dealerns figur/);
  // Fel håll: delen som ska sluta tom har dealern kvar och når aldrig kanten.
  const m5 = await tillBordMatt(ctx, del1, { andar: { forsta: 'vila', sista: 'tom' }, bilder });
  assert.equal(m5.godkand, false); assert.match(m5.fel.join(' '), /dealerpixlar/); assert.match(m5.fel.join(' '), /vänsterkant/);
});

test('the synthetic fade and the wan3 part are put together at the shared frame: from exactly VILA to exactly the empty scene, the plane empty below the rail', { skip: !hasFfmpeg && 'ffmpeg saknas', timeout: 120_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tillbord-sammanfoga-')), vilaPlan = join(dir, 'vila.png');
  await bildAv(vilaPlan, 1080, 1920, VILA_FIGUR);
  const { vila, tom } = await andbilder(ctx, vilaPlan, dir);
  const { helfigur, dold, bild16 } = await ankareAv(dir, vilaPlan, tom), mask = await planMask(ctx, tom, join(dir, 'planmask.png'));
  const del1 = join(dir, 'del1.mp4'), del2 = join(dir, 'del2.mp4');
  await syntetiskDel(ctx, { forsta: vila, sista: dold, ut: del1 }); await ga(del2, helfigur, tom, bild16.ruta, true);
  assert.equal((await probe(ctx, del1)).frames, TILLBORD.syntetiskRutor);
  const ut = await sammanfoga(ctx, { del1, del2, situation: 'exit', bilder: { vila, tom, helfigur, dold, mask }, ut: join(dir, 'exit.mp4') });
  assert.equal((await probe(ctx, ut)).frames, TILLBORD.rutor);
  const W = 480, H = 270, skillnad = async (png, frame, [x0, y0, x1, y1] = [0, 0, W, H]) => {
    const B = await decode(ctx, png, { width: W, height: H }), F = await decode(ctx, ut, { width: W, height: H, frame });
    let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * W + x) * 4; for (let c = 0; c < 3; c++) s += Math.abs(B.data[i + c] - F.data[i + c]); n += 3; }
    return s / n;
  };
  assert.ok(await skillnad(vila, 0) < 2, 'starts at exactly VILA');
  assert.ok(await skillnad(tom, TILLBORD.rutor - 1) < 2, 'ends in exactly the empty scene');
  assert.ok(await skillnad(dold, TILLBORD.syntetiskRutor - 1) < 2, 'the shared frame is the anchor');
  assert.ok(await skillnad(vila, TILLBORD.syntetiskRutor >> 1) > 0.5 && await skillnad(dold, TILLBORD.syntetiskRutor >> 1) > 0.5, 'the fade is between the two');
  // I planet under relingen är det färdiga klippet tom.png även när hon står där med ben (del 2:s början).
  const { plan, reling } = TILLBORD, k = W / 1920, planRuta = [Math.round(plan.x * k), Math.ceil(reling * k), Math.round((plan.x + plan.w) * k), H];
  assert.ok(await skillnad(tom, TILLBORD.syntetiskRutor + 10, planRuta) < 2, 'the plane is empty below the rail');
  assert.ok(await skillnad(helfigur, TILLBORD.syntetiskRutor + 10, planRuta) > 5, 'where the anchor has her legs');
  const slut = await tillBordMatt(ctx, ut, { andar: { forsta: 'vila', sista: 'tom' }, bilder: { vila, tom, helfigur, dold }, hoppKrav: false });
  assert.equal(slut.godkand, true, slut.fel.join('; ')); assert.ok(slut.benRutor > 0, 'her legs show beside the plane');
});

test('the klippkarta lists till and från bord as optional dealer-plane clips in their slots, once', { skip: !hasFfmpeg && 'ffmpeg saknas' }, async () => {
  const { laggTillBord } = await import('../pipelines/snabblage/lib/paket.mjs');
  const { defaultRoots } = await import('../kinds/snabblage.mjs');
  const state = await mkdtemp(join(tmpdir(), 'tillbord-kk-')), roots = { ...defaultRoots({ state }), repo: fileURLToPath(new URL('../../../', import.meta.url)) }, namn = 'snabb';
  const scen = join(roots.nyDealer, namn, 'scen');
  await mkdir(scen, { recursive: true });
  for (const situation of ['enter', 'exit']) {
    const file = join(scen, `${namn}_scen_${situation}_01.mp4`);
    await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=1920x1080:r=24:d=5', '-frames:v', '120', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', file]);
    await writeFile(`${file}.v3.json`, '{}');
  }
  const k = { clips: [{ file: 'snabb_idle.mp4', kind: 'idle', eventId: 'idle.ready' }], bySlot: { 'idle.ready/': [{ file: 'snabb_idle.mp4' }] }, counts: { clips: 1 } };
  await laggTillBord({ namn, roots }, k);
  const rows = k.clips.filter(c => c.eventId === 'transition.scene');
  assert.deepEqual(rows.map(c => [c.slotId, c.folder, c.startPose, c.endPose, c.plane, c.width, c.height, c.fullScene, c.frivillig, c.frames, c.fps]), [
    ['transition.scene/enter', 'scen', 'TOM', 'VILA', 'dealer', 1920, 1080, false, true, 120, 24], ['transition.scene/exit', 'scen', 'VILA', 'TOM', 'dealer', 1920, 1080, false, true, 120, 24]]);
  assert.deepEqual(Object.keys(k.bySlot).sort(), ['idle.ready/', 'transition.scene/enter', 'transition.scene/exit']);
  assert.equal(k.counts.clips, 3); assert.equal(k.counts.sceneTransitions, 2);
  assert.equal(k.sceneTransitions.frivillig, true);
  // Igen: samma rader ersätts, inga dubbletter.
  await laggTillBord({ namn, roots }, k);
  assert.equal(k.clips.length, 3);
});

test('omgor tillbord plans one anchor and one candidate per wan3 part (208 credits) for a dealer that already exists, also with a plan from before till bord', { skip: !hasFfmpeg && 'ffmpeg saknas' }, async () => {
  const { omgor, omgorKostnad, OMGOR_KLIPP } = await import('../pipelines/snabblage/lib/dealer.mjs');
  const { defaultRoots } = await import('../kinds/snabblage.mjs');
  const { validateStudioJobRequest } = await import('../../../packages/studio-registry/server/studio-jobs-contract.mjs');
  const { omgorKostnad: sidansKostnad } = await import('../../../packages/studio-registry/server/snabb-omgor.mjs');
  assert.ok(OMGOR_KLIPP.test('tillbord'));
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload: { namn: 'arga-clownen', steg: 'omgor', send: true, klipp: ['tillbord'] } }).payload.klipp, ['tillbord']);
  assert.deepEqual(omgorKostnad({ klipp: ['tillbord'], kandidater: 2 }).map(r => [r.klipp, r.ovre, r.forvantat]), [['tillbord', 208, 206]]);
  assert.deepEqual([sidansKostnad(['tillbord']).hogst, sidansKostnad(['tillbord']).forvantat], [208, 206], 'the page prices it the same');
  const state = await mkdtemp(join(tmpdir(), 'tillbord-omgor-')), roots = defaultRoots({ state }), namn = 'arga-clownen';
  const dealer = join(roots.nyDealer, namn);
  await mkdir(join(dealer, 'generated', 'pose'), { recursive: true }); await mkdir(join(dealer, 'admin_export'), { recursive: true });
  await bildAv(join(dealer, 'generated', 'pose', `${namn}_vila.png`), 1080, 1920, VILA_FIGUR);
  await writeFile(join(dealer, 'admin_export', 'filmed_profile.json'), '{}');
  const { tillBord: _bort, ...gammal } = normaliseraIndata({ namn, ...indata, foto: 'foto.jpg' });
  const plan = planera(gammal), logs = [];
  const status = await omgor({ namn, roots, tools: ctx.tools, send: false, klipp: ['tillbord'], log: text => logs.push(text) }, { plan });
  assert.equal(status.status, 'planerad'); assert.deepEqual(status.kostnad.map(r => r.ovre), [208]);
  const { readFile } = await import('node:fs/promises');
  const las = async id => { const dir = join(dealer, 'snabblage', 'jobb', id); return { request: JSON.parse(await readFile(join(dir, 'request.json'), 'utf8')), status: JSON.parse(await readFile(join(dir, 'status.json'), 'utf8')).status }; };
  const ankare = await las('omgor1-helfigur-a');
  assert.equal(ankare.status, 'planned');
  assert.deepEqual([ankare.request.model, ankare.request.body.ratio, ankare.request.body.referenceImages.map(r => r.tag)], ['gpt_image_2_5_flare', '1088:1920', ['vila']], 'VILA as reference (no portrait in this state)');
  const { existsSync } = await import('node:fs');
  for (const id of ['omgor1-tillbord-a-2', 'omgor1-franbord-a-1']) assert.equal(existsSync(join(dealer, 'snabblage', 'jobb', id)), false, `${id} is synthetic, not a paid job`);
  for (const [id, first, last] of [['omgor1-tillbord-a-1', 'tom', 'helfigur'], ['omgor1-franbord-a-2', 'helfigur', 'tom']]) {
    const { request, status: st } = await las(id);
    // Delarna väntar på ankaret, som väljs när bilderna är hämtade.
    assert.equal(st, 'väntar-på-indata', id);
    assert.deepEqual([request.model, request.body.ratio, request.body.duration, request.body.audio], ['wan3', 'auto_1080p', 5, false]);
    assert.deepEqual(request.body.promptImage.map(row => [row.uri.$ref, row.position]), [[first, 'first'], [last, 'last']]);
    assert.deepEqual(request.credits, { ovre: 100, forvantat: 100 });
  }
  const { request } = await las('omgor1-franbord-a-2');
  assert.equal(request.refs.tom.file, 'tom.png', 'the 16:9 empty frame');
  assert.deepEqual((({ width, height }) => [width, height])(await probe(ctx, request.refs.tom.path)), [1920, 1080]);
});

// Hela flödet med syntetiska svar (kor ger ankarbilden och delarna): ankaret väljs, delarna mäts och sätts ihop, och
// klippkontrollen prövar det färdiga 16:9-klippet. Ett klipp som klarar urvalet men underkänns där läggs inte i facket,
// och paret stoppar aldrig dealern (status delvis, inget kastas).
test('till and från bord end to end: anchor, parts, put together and checked; a direction the clip check fails is not delivered', { skip: !hasFfmpeg && 'ffmpeg saknas', timeout: 300_000 }, async () => {
  const { tillBord } = await import('../pipelines/snabblage/lib/tillbord.mjs');
  const { kontrolleraScenklipp } = await import('../pipelines/snabblage/lib/klippkontroll.mjs');
  const { defaultRoots } = await import('../kinds/snabblage.mjs');
  const { copyFile } = await import('node:fs/promises');
  const { existsSync } = await import('node:fs');
  const state = await mkdtemp(join(tmpdir(), 'tillbord-flode-')), roots = defaultRoots({ state }), namn = 'kalle', dir = await mkdtemp(join(tmpdir(), 'tillbord-flode-klipp-'));
  const vilaPlan = join(dir, 'kalle_vila.png');
  await bildAv(vilaPlan, 1080, 1920, VILA_FIGUR);
  // Svaren byggs på samma ändbilder som steget gör (andbilder är deterministiskt).
  const { vila, tom } = await andbilder(ctx, vilaPlan, dir), { kandidat, helfigur, dold, bild16 } = await ankareAv(dir, vilaPlan, tom);
  // Bara wan3-delarna är jobb; delen mellan VILA och ankaret görs av steget själv (syntetiskDel).
  const svar = { 'tillbord-a-1': join(dir, 'in1.mp4'), 'franbord-a-2': join(dir, 'ut2.mp4') };
  await ga(svar['tillbord-a-1'], helfigur, tom, bild16.ruta, false); await ga(svar['franbord-a-2'], helfigur, tom, bild16.ruta, true);
  const kor = async (_ctx, id) => {
    if (id.endsWith('helfigur-a')) return { status: 'done', output: kandidat };
    const fil = svar[id.replace(/^dealer-/, '')]; if (!fil) throw new Error(`${id} är ingen wan3-del`);
    return { status: 'done', output: fil };
  };
  const till24 = async (_ctx, src, ut) => { await copyFile(src, ut); return ut; };
  const provade = [];
  const kontroll = async (fil, situation) => { provade.push(situation); return situation === 'exit' ? { godkand: false, fel: ['bakgrunden är inte grön: 70 % av kantremsorna i ruta 40'] } : kontrolleraScenklipp(ctx, fil, { situation }); };
  const plan = planera(normaliseraIndata({ namn, ...indata, foto: 'foto.jpg' }));
  const tb = await tillBord({ namn, roots, tools: ctx.tools, send: true, log: () => {} }, { plan, vila: vilaPlan, bokst: ['a'], hbokst: ['a'], till24, kor, kontroll });
  assert.equal(tb.ankare.vald, 'a');
  assert.deepEqual(provade, ['enter', 'exit'], 'both directions passed the choice and reached the clip check');
  assert.equal(tb.riktningar.enter.klippkontroll.godkand, true, tb.riktningar.enter.klippkontroll.fel?.join('; '));
  assert.equal(tb.riktningar.enter.slut.rutor, TILLBORD.rutor);
  assert.match(tb.riktningar.exit.fel, /^klippkontrollen: bakgrunden är inte grön/);
  assert.deepEqual([tb.status, tb.klara], ['delvis', ['enter']]);
  const scen = join(roots.nyDealer, namn, 'scen');
  assert.equal(existsSync(join(scen, 'kalle_scen_enter_01.mp4')), true);
  assert.equal(existsSync(join(scen, 'kalle_scen_exit_01.mp4')), false, 'the failed clip is not in the slot');
  // Utan ankare: inget klipp, och dealern påverkas inte (ett svar utan figur).
  const tom2 = await mkdtemp(join(tmpdir(), 'tillbord-utan-')), roots2 = defaultRoots({ state: tom2 });
  const ingen = await tillBord({ namn, roots: roots2, tools: ctx.tools, send: true, log: () => {} }, { plan, vila: vilaPlan, bokst: ['a'], hbokst: ['a'], till24, kor: async (_c, id) => (id.endsWith('helfigur-a') ? { status: 'done', output: tom } : kor(_c, id)) });
  assert.equal(ingen.status, 'utan'); assert.match(ingen.riktningar.enter.fel, /helfigur-ankare/);
});
