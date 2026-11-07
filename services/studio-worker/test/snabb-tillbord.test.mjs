// Till bord och från bord (tillbord.mjs): planens jobb och kostnad, den tomma bilden, urvalet och ankaret. Inga betalda
// anrop: klippen är syntetiska (ffmpeg lavfi), och provet med ffmpeg hoppas över där ffmpeg saknas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normaliseraIndata, planera } from '../pipelines/snabblage/lib/planera.mjs';
import { TILLBORD, andbilder, ankra, breddaRgba, tillBordJobb, tillBordMatt, tillBordPrompt, tomRgba, valjTillBord, vidga } from '../pipelines/snabblage/lib/tillbord.mjs';
import { decode, image, probe } from '../pipelines/snabblage/lib/matning.mjs';
import { dealerFrameRect } from '../../../packages/presentation/contracts/dealer-framing.mjs';
import { run } from '../pipelines/snabblage/lib/util.mjs';
import { frivilligaTillBord } from '../pipelines/snabblage/lib/dealer.mjs';

const indata = { rum: 'ljus nordisk sommarstuga med ribbvägg i ljus ek, två fönster mot granskog och sjö', bord: 'ask och salvia, bricka',
  stol: 'rostfärgad ull', dealer: 'man 40 år, ljust kort hår, ljusblå randig skjorta, leende' };
const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
const ctx = { tools: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' } };

test('the dealer step plans till bord and från bord as wan3 green-screen clips, two candidates each, within the cap', () => {
  const plan = planera(normaliseraIndata({ namn: 'arga-clownen', ...indata, foto: 'foto.jpg' }));
  const dealer = plan.steg.find(s => s.id === 'dealer');
  const tb = dealer.jobb.filter(j => /^dealer-(tillbord|franbord)-/.test(j.id));
  assert.deepEqual(tb.map(j => [j.id, j.modell, j.endpoint, j.ovre, j.forvantat]), [
    ['dealer-tillbord-a', 'wan3 (auto_1080p)', '/v1/image_to_video', 100, 100], ['dealer-tillbord-b', 'wan3 (auto_1080p)', '/v1/image_to_video', 100, 100],
    ['dealer-franbord-a', 'wan3 (auto_1080p)', '/v1/image_to_video', 100, 100], ['dealer-franbord-b', 'wan3 (auto_1080p)', '/v1/image_to_video', 100, 100]]);
  // Med tal-kroppen (två wan3-kandidater à 200, talkropp.mjs) är dealerstegets högsta 2 770.
  assert.deepEqual([dealer.ovre, dealer.forvantat], [3124, 3082]);
  // Kedjans betalda steg (porträtt med foto är gratis): högst 2 770, över SNABB_TAK_MINST 2 500, så taket blir planens
  // högsta (snabb-api.mjs: max(2 500, planens högsta)) och rymmer paret när inget har betalats om.
  assert.equal(plan.steg.filter(s => ['portratt', 'dealer'].includes(s.id)).reduce((sum, s) => sum + s.ovre, 0), 3124);
  assert.ok(plan.antaganden.some(text => /grön skärm/.test(text)));
  // En indata från före ändringarna (utan fälten) behåller sin plan och sin kostnad.
  const { tillBord: _bort, talkropp: _tal, vantbitar: _vb, ...gammal } = normaliseraIndata({ namn: 'arga-clownen', ...indata, foto: 'foto.jpg' });
  const old = planera(gammal).steg.find(s => s.id === 'dealer');
  assert.equal(old.jobb.some(j => /tillbord|franbord|talkropp|vantbit/.test(j.id)), false);
  assert.equal(old.ovre, 2024);
  assert.equal(planera(normaliseraIndata({ namn: 'arga-clownen', ...indata, foto: 'foto.jpg', tillBord: false, talkropp: false, vantbitar: 0 })).steg.find(s => s.id === 'dealer').ovre, 2024);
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

test('each direction locks the VILA end and the empty green end, and the prompt keeps the green background', () => {
  const jobb = tillBordJobb(['a', 'b']);
  assert.deepEqual(jobb.map(j => [j.id, j.riktning.forsta, j.riktning.sista]), [
    ['dealer-tillbord-a', 'tom', 'vila'], ['dealer-tillbord-b', 'tom', 'vila'], ['dealer-franbord-a', 'vila', 'tom'], ['dealer-franbord-b', 'vila', 'tom']]);
  for (const situation of ['enter', 'exit']) {
    const text = tillBordPrompt(situation, 'a calm dealer');
    assert.match(text, /green chroma-key background/); assert.match(text, /left edge/); assert.match(text, /a calm dealer/);
    assert.doesNotMatch(text, /room|scene|window/i, 'no environment is baked in');
  }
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

test('the choice takes the approved candidate with the closest VILA end, and none when none is approved', () => {
  const rader = [{ kandidat: 'a', status: 'done', godkand: true, iouVila: 0.95, tomPct: 0.1 }, { kandidat: 'b', status: 'done', godkand: true, iouVila: 0.97, tomPct: 0.3 },
    { kandidat: 'c', status: 'failed' }];
  assert.equal(valjTillBord(rader).kandidat, 'b');
  assert.equal(valjTillBord([{ kandidat: 'a', status: 'done', godkand: false, iouVila: 0.99 }]), null, 'an unapproved clip never fills the slot');
});

// Dealerplanet (1080×1920) i 16:9-bilden: x' = 656 + x · 608/1080, y' = y · 1080/1920.
const X = x => Math.round(TILLBORD.plan.x + x * TILLBORD.plan.w / 1080), Y = y => Math.round(y * 1080 / 1920);
const box = ([x0, y0, x1, y1]) => ({ x: X(x0), y: Y(y0), w: X(x1) - X(x0), h: Y(y1) - Y(y0) });
const DEALER = box([340, 300, 700, 1000]), KORT = box([820, 720, 880, 800]);
const green16 = 'color=c=0x14D228:s=1920x1080:r=24:d=5';
const kort16 = `drawbox=x=${KORT.x}:y=${KORT.y}:w=${KORT.w}:h=${KORT.h}:color=black:t=fill`;
const dealerKlipp = async (file, x) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-filter_complex',
  `${green16},${kort16}[bg];color=c=0x3C281E:s=${DEALER.w}x${DEALER.h}:r=24:d=5[d];[bg][d]overlay=x='${x}':y=${DEALER.y}:eof_action=pass[v]`,
  '-map', '[v]', '-frames:v', '120', '-pix_fmt', 'yuv420p', '-bf', '0', file]);

test('a synthetic 16:9 entry is measured, approved and anchored to exactly VILA, also where the plane is drawn', { skip: !hasFfmpeg && 'ffmpeg saknas' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tillbord-'));
  const vilaPlan = join(dir, 'vila.png'), clip = join(dir, 'enter.mp4');
  // VILA i dealerplanets mått: en mörk "dealer" mitt i planet och kortet i skon.
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=1080x1920,drawbox=x=340:y=300:w=360:h=700:color=0x3C281E:t=fill,drawbox=x=820:y=720:w=60:h=80:color=black:t=fill', '-frames:v', '1', vilaPlan]);
  const { vila, tom, tomInfo } = await andbilder(ctx, vilaPlan, dir);
  assert.ok(tomInfo.borttagetPct > 12, String(tomInfo.borttagetPct));
  for (const f of [vila, tom]) assert.deepEqual((({ width, height }) => [width, height])(await probe(ctx, f)), [1920, 1080], f);
  assert.equal((await andbilder(ctx, vilaPlan, dir)).tomInfo, null, 'the end frames are made once');
  // Dealern går in från bildens vänsterkant och stannar i VILA.
  await dealerKlipp(clip, `-${DEALER.w}+${DEALER.x + DEALER.w}*min(1\\,t/3.5)`);
  const raw = await tillBordMatt(ctx, clip, { situation: 'enter', vilaPng: vila, tomPng: tom });
  assert.equal(raw.rutor, 120);
  assert.ok(raw.iouVila >= 0.94, JSON.stringify(raw)); assert.ok(raw.tomPct <= TILLBORD.krav.tomPct, JSON.stringify(raw)); assert.ok(raw.kantRutor > 0, JSON.stringify(raw));
  assert.equal(raw.godkand, true);
  // Utgången åt fel håll (in i stället för ut) underkänns: den tomma änden har dealern kvar.
  assert.equal((await tillBordMatt(ctx, clip, { situation: 'exit', vilaPng: vila, tomPng: tom })).godkand, false);
  // En utgång som lämnar dealerplanet men stannar i bildens gröna kant: når aldrig bildens kant, och den tomma änden är
  // inte tom över hela 16:9-bilden.
  const kvar = join(dir, 'kvar.mp4');
  await dealerKlipp(kvar, `${DEALER.x}-${DEALER.x - 120}*min(1\\,t/3.5)`);
  const k = await tillBordMatt(ctx, kvar, { situation: 'exit', vilaPng: vila, tomPng: tom });
  assert.equal(k.kantRutor, 0, JSON.stringify(k)); assert.ok(k.tomPct > TILLBORD.krav.tomPct, JSON.stringify(k)); assert.equal(k.godkand, false);
  // Ankaret: ett klipp som slutar fel möter ändå VILA exakt i sista rutan, och bara de 8 sista tonas.
  const fel = join(dir, 'fel.mp4');
  await dealerKlipp(fel, String(DEALER.x + 25));
  const ankrad = await ankra(ctx, fel, vila, join(dir, 'enter-ankrad.mp4'), 'enter');
  const V = await decode(ctx, vila, { width: 480, height: 270 });
  const diff = async (file, frame) => { const F = await decode(ctx, file, { width: 480, height: 270, frame }); let s = 0; for (let i = 0; i < V.data.length; i += 4) s += Math.abs(V.data[i] - F.data[i]); return s / (V.data.length / 4); };
  assert.ok(await diff(fel, 119) > 1, 'the clip itself misses VILA');
  assert.ok(await diff(ankrad, 119) < 1, 'the anchored last frame is VILA');
  const [a100, f100] = [await diff(ankrad, 100), await diff(fel, 100)];
  assert.ok(Math.abs(a100 - f100) < 0.5, `frames before the anchor are untouched (${a100} vs ${f100})`);
  // I planet: sista rutans mittdel (dealerplanet, x 656–1264) är grundloopens VILA i 608×1080.
  const { plan, bild } = TILLBORD;
  const F = await decode(ctx, ankrad, { width: bild.w, height: bild.h, frame: 119 }), P = await decode(ctx, vilaPlan, { width: plan.w, height: bild.h });
  let s = 0;
  for (let y = 0; y < bild.h; y++) for (let x = 0; x < plan.w; x++) { const i = (y * plan.w + x) * 4, j = (y * bild.w + plan.x + x) * 4; for (let c = 0; c < 3; c++) s += Math.abs(P.data[i + c] - F.data[j + c]); }
  assert.ok(s / (plan.w * bild.h * 3) < 2, `the plane part of the last frame is VILA (${s / (plan.w * bild.h * 3)})`);
  const slut = await tillBordMatt(ctx, ankrad, { situation: 'enter', vilaPng: vila, tomPng: tom });
  assert.equal(slut.rutor, TILLBORD.rutor);
  assert.ok(slut.iouVila >= 0.99, JSON.stringify(slut));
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

test('omgor tillbord plans one candidate pair (200 credits) for a dealer that already exists, also with a plan from before till bord', { skip: !hasFfmpeg && 'ffmpeg saknas' }, async () => {
  const { omgor, omgorKostnad, OMGOR_KLIPP } = await import('../pipelines/snabblage/lib/dealer.mjs');
  const { defaultRoots } = await import('../kinds/snabblage.mjs');
  const { validateStudioJobRequest } = await import('../../../packages/studio-registry/server/studio-jobs-contract.mjs');
  assert.ok(OMGOR_KLIPP.test('tillbord'));
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload: { namn: 'arga-clownen', steg: 'omgor', send: true, klipp: ['tillbord'] } }).payload.klipp, ['tillbord']);
  assert.deepEqual(omgorKostnad({ klipp: ['tillbord'], kandidater: 2 }).map(r => [r.klipp, r.modell, r.ovre, r.forvantat]), [['tillbord', 'wan3', 200, 200]]);
  const state = await mkdtemp(join(tmpdir(), 'tillbord-omgor-')), roots = defaultRoots({ state }), namn = 'arga-clownen';
  const dealer = join(roots.nyDealer, namn);
  await mkdir(join(dealer, 'generated', 'pose'), { recursive: true }); await mkdir(join(dealer, 'admin_export'), { recursive: true });
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=1080x1920,drawbox=x=340:y=300:w=360:h=700:color=0x3C281E:t=fill', '-frames:v', '1', join(dealer, 'generated', 'pose', `${namn}_vila.png`)]);
  await writeFile(join(dealer, 'admin_export', 'filmed_profile.json'), '{}');
  const { tillBord: _bort, ...gammal } = normaliseraIndata({ namn, ...indata, foto: 'foto.jpg' });
  const plan = planera(gammal), logs = [];
  const status = await omgor({ namn, roots, tools: ctx.tools, send: false, klipp: ['tillbord'], log: text => logs.push(text) }, { plan });
  assert.equal(status.status, 'planerad'); assert.deepEqual(status.kostnad.map(r => r.ovre), [200]);
  const { readFile } = await import('node:fs/promises');
  for (const [id, first, last] of [['omgor1-tillbord-a', 'tom', 'vila'], ['omgor1-franbord-a', 'vila', 'tom']]) {
    const dir = join(dealer, 'snabblage', 'jobb', id), request = JSON.parse(await readFile(join(dir, 'request.json'), 'utf8'));
    assert.equal(JSON.parse(await readFile(join(dir, 'status.json'), 'utf8')).status, 'planned', id);
    assert.deepEqual([request.model, request.body.ratio, request.body.duration, request.body.audio], ['wan3', 'auto_1080p', 5, false]);
    assert.deepEqual(request.body.promptImage.map(row => [row.uri.$ref, row.position]), [[first, 'first'], [last, 'last']]);
    assert.deepEqual([request.refs.vila.file, request.refs.tom.file], ['vila-16x9.png', 'tom.png'], 'the 16:9 end frames, not the portrait VILA');
    for (const ref of ['vila', 'tom']) assert.deepEqual((({ width, height }) => [width, height])(await probe(ctx, request.refs[ref].path)), [1920, 1080], ref);
    assert.deepEqual(request.credits, { ovre: 100, forvantat: 100 });
  }
});

// Klippkontrollen på det färdiga 16:9-klippet (klippkontroll.mjs kontrolleraScenklipp, given av dealer.mjs): ett klipp som
// klarar urvalet men underkänns där läggs inte i facket, och paret är fortfarande frivilligt (status delvis, inget kastas).
test('a finished till/från bord clip that the clip check fails is not delivered; the approved direction is', { skip: !hasFfmpeg && 'ffmpeg saknas', timeout: 180_000 }, async () => {
  const { tillBord } = await import('../pipelines/snabblage/lib/tillbord.mjs');
  const { kontrolleraScenklipp } = await import('../pipelines/snabblage/lib/klippkontroll.mjs');
  const { defaultRoots } = await import('../kinds/snabblage.mjs');
  const { copyFile } = await import('node:fs/promises');
  const { existsSync } = await import('node:fs');
  const state = await mkdtemp(join(tmpdir(), 'tillbord-kontroll-')), roots = defaultRoots({ state }), namn = 'kalle', dir = await mkdtemp(join(tmpdir(), 'tillbord-kontroll-klipp-'));
  const vilaPlan = join(dir, 'kalle_vila.png');
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=1080x1920,drawbox=x=340:y=300:w=360:h=700:color=0x3C281E:t=fill,drawbox=x=820:y=720:w=60:h=80:color=black:t=fill', '-frames:v', '1', vilaPlan]);
  // Rå klipp: in från vänster till VILA, och ut från VILA genom vänsterkanten.
  const raa = { enter: join(dir, 'enter.mp4'), exit: join(dir, 'exit.mp4') };
  await dealerKlipp(raa.enter, `-${DEALER.w}+${DEALER.x + DEALER.w}*min(1\,t/3.5)`);
  await dealerKlipp(raa.exit, `${DEALER.x}-${DEALER.x + DEALER.w}*min(1\,t/3.5)`);
  const kor = async (_ctx, id) => ({ status: 'done', output: /tillbord/.test(id) ? raa.enter : raa.exit });
  const till24 = async (_ctx, src, ut) => { await copyFile(src, ut); return ut; };
  const provade = [];
  const kontroll = async (fil, situation) => { provade.push(situation); return situation === 'exit' ? { godkand: false, fel: ['bakgrunden är inte grön: 70 % av kantremsorna i ruta 40'] } : kontrolleraScenklipp(ctx, fil, { situation }); };
  const plan = planera(normaliseraIndata({ namn, ...indata, foto: 'foto.jpg' }));
  const tb = await tillBord({ namn, roots, tools: ctx.tools, send: true, log: () => {} }, { plan, vila: vilaPlan, bokst: ['a'], till24, kor, kontroll });
  assert.deepEqual(provade, ['enter', 'exit'], 'both directions passed the choice and reached the clip check');
  assert.equal(tb.riktningar.enter.klippkontroll.godkand, true, tb.riktningar.enter.klippkontroll.fel?.join('; '));
  assert.equal(tb.riktningar.enter.klippkontroll.scen, true);
  assert.match(tb.riktningar.exit.fel, /^klippkontrollen: bakgrunden är inte grön/);
  assert.deepEqual([tb.status, tb.klara], ['delvis', ['enter']]);
  const scen = join(roots.nyDealer, namn, 'scen');
  assert.equal(existsSync(join(scen, 'kalle_scen_enter_01.mp4')), true);
  assert.equal(existsSync(join(scen, 'kalle_scen_exit_01.mp4')), false, 'the failed clip is not in the slot');
});
